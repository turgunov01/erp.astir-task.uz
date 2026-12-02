import { Router } from 'express'
import { z } from 'zod'
import { appearanceSchema, createCustomRoleSchema, idParamSchema, toAppearance, updateCustomRoleSchema } from '@astir/validation'
import {
  ALL_PERMISSIONS,
  LOCALES,
  PERMISSION,
  ROLE,
  ROLE_CEILING,
  ROLE_PERMISSIONS,
  type Permission,
  type Role
} from '@astir/types'
import { authenticate, requireAnyPermission, requirePermission } from '../../middleware/auth'
import { validate } from '../../middleware/validate'
import { badRequest, notFound } from '../../lib/errors'
import { sendItem, sendList, sendNoContent } from '../../lib/http'
import { prisma } from '../../lib/prisma'
import { recordAudit } from '../../lib/activity'
import { t } from '../../i18n'
import { sendMail } from '../../lib/mailer'
import { parseClock, parseClosingClock } from '../../lib/studio-time'
import { publicStudioSettings, saveStudioSettings, studioSettings } from '../../lib/settings'
import {
  createCustomRole,
  deleteBuiltinTemplate,
  renameBuiltinTemplate,
  deleteCustomRole,
  listCustomRoles,
  updateCustomRole
} from './custom-roles.service'
import {
  customisedRoles,
  effectivePermissions,
  rolePermissions,
  forgetPermissionMatrix,
  permissionMatrix,
  resetRolePermissions,
  saveRolePermissions
} from '../../lib/rbac'

export const settingsRouter = Router()

/**
 * What the sign-in page may know before anyone is signed in: the name, the
 * logo, the language to greet a stranger in and the appearance (font, size,
 * colours), so the sign-in page already looks like the rest of the studio.
 * Nothing else from the settings row leaves without a session.
 */
settingsRouter.get('/brand', async (_req, res, next) => {
  try {
    const settings = await studioSettings()
    return sendItem(res, {
      name: settings.name,
      logoUrl: settings.logoUrl,
      defaultLocale: settings.defaultLocale,
      appearance: toAppearance(settings)
    })
  } catch (err) {
    next(err)
  }
})

settingsRouter.use(authenticate)

const optionalText = (max: number) => z.string().trim().max(max).optional().nullable()
const clockSchema = z.string().trim().regex(/^([01]\d|2[0-3]):[0-5]\d$/, { error: () => t('common.validation.timeFormat') })

const updateSettingsSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  legalName: optionalText(200),
  email: optionalText(200),
  phone: optionalText(40),
  website: optionalText(200),
  address: optionalText(400),
  logoUrl: optionalText(500),

  // Three Latin letters (ISO 4217): «SÖM» once became the studio currency.
  currency: z.string().trim().length(3).toUpperCase().regex(/^[A-Z]{3}$/).optional(),
  timezone: z.string().trim().max(60).optional(),
  invoicePrefix: z.string().trim().max(10).optional(),
  /** Language for everyone without their own choice, and for the sign-in page. */
  defaultLocale: z.enum(LOCALES).optional(),

  // Work schedule for attendance control (HH:MM, studio-local time).
  workDayStart: clockSchema.optional(),
  workDayEnd: clockSchema.optional(),
  /** The open window around it: work may start from / the app closes at ("00:00" = midnight). */
  workOpenFrom: clockSchema.optional(),
  workOpenUntil: clockSchema.optional(),
  lateGraceMinutes: z.coerce.number().int().min(0).max(240).optional(),
  workWeekdays: z.array(z.coerce.number().int().min(1).max(7))
    .min(1, { error: () => t('team.settings.pickWorkday') })
    .max(7)
    .transform(days => [...new Set(days)].sort((a, b) => a - b))
    .optional(),
  latePenaltyPerDay: z.coerce.number().min(0).max(1_000_000_000).optional(),
  latePenaltyPerMinute: z.coerce.number().min(0).max(1_000_000_000).optional(),
  /** Extra working days a person may add to their own deadlines per month. */
  extensionDaysPerMonth: z.coerce.number().int().min(0).max(31).optional(),

  smtpHost: optionalText(200),
  smtpPort: z.coerce.number().int().min(1).max(65535).optional().nullable(),
  smtpUser: optionalText(200),
  /*
   * Write-only. An empty string means "clear it"; omitting the field entirely
   * leaves the stored password alone, so saving the rest of the form does not
   * silently wipe credentials the user cannot see in order to retype them.
   */
  smtpPassword: z.string().max(200).optional(),
  smtpFrom: optionalText(200)
})
  // Font, size, radius, colours and colour mode (Settings → «Оформление»).
  .extend(appearanceSchema.shape)

settingsRouter.get(
  '/',
  requirePermission(PERMISSION.SETTINGS_VIEW),
  async (_req, res, next) => {
    try {
      return sendItem(res, publicStudioSettings(await studioSettings()))
    } catch (err) {
      next(err)
    }
  }
)

settingsRouter.patch(
  '/',
  requirePermission(PERMISSION.SETTINGS_MANAGE),
  validate(updateSettingsSchema),
  async (req, res, next) => {
    try {
      const patch = { ...req.body }
      // An absent password keeps the stored one; a blank one clears it.
      if (patch.smtpPassword === undefined) delete patch.smtpPassword
      else if (patch.smtpPassword === '') patch.smtpPassword = null

      // The working day has to end after it starts, whichever half was sent.
      // The open window has to hold the whole working day.
      if (
        patch.workDayStart !== undefined || patch.workDayEnd !== undefined ||
        patch.workOpenFrom !== undefined || patch.workOpenUntil !== undefined
      ) {
        const current = await studioSettings()
        const start = parseClock(patch.workDayStart ?? current.workDayStart) ?? 0
        const end = parseClock(patch.workDayEnd ?? current.workDayEnd) ?? 0
        const openFrom = parseClock(patch.workOpenFrom ?? current.workOpenFrom) ?? 0
        const openUntil = parseClosingClock(patch.workOpenUntil ?? current.workOpenUntil) ?? 24 * 60
        if (end <= start) throw badRequest(t('team.settings.workDayEndBeforeStart'))
        if (openFrom > start) throw badRequest(t('team.settings.openFromAfterStart'))
        if (openUntil < end) throw badRequest(t('team.settings.openUntilBeforeEnd'))
      }

      const saved = await saveStudioSettings(patch)

      await recordAudit({
        actorId: req.user?.id,
        action: 'settings.updated',
        entityType: 'StudioSettings',
        // No entityId: the column is a uuid and there is only ever one row,
        // which the entity type already identifies.
        ipAddress: req.ip,
        // Which keys changed, never their values: this row holds credentials.
        metadata: { fields: Object.keys(patch).join(', ') }
      })

      return sendItem(res, publicStudioSettings(saved))
    } catch (err) {
      next(err)
    }
  }
)

/**
 * Prove the SMTP settings actually work.
 *
 * Sent to whoever pressed the button rather than to an address they type in: a
 * test that mails somebody else tells you nothing you can check, and it would
 * turn the settings page into a way to send mail from the studio's address.
 */
settingsRouter.post(
  '/mail/test',
  requirePermission(PERMISSION.SETTINGS_MANAGE),
  async (req, res, next) => {
    try {
      const to = req.user?.email
      if (!to) throw badRequest(t('team.settings.noEmail'))

      const settings = await studioSettings()
      const result = await sendMail({
        to,
        subject: t('team.settings.mailTestSubject', { studio: settings.name }),
        text: t('team.settings.mailTestBody', { studio: settings.name })
      })

      await recordAudit({
        actorId: req.user?.id,
        action: 'settings.mail_tested',
        entityType: 'StudioSettings',
        ipAddress: req.ip,
        metadata: { delivered: String(result.delivered) }
      })

      return sendItem(res, {
        delivered: result.delivered,
        to,
        // Not an error: without SMTP the message goes to the log on purpose.
        message: result.delivered
          ? t('team.settings.mailTestSent', { email: to })
          : t('team.settings.mailTestLogged')
      })
    } catch (err) {
      next(err)
    }
  }
)

/* ------------------------------------------------------ pipeline templates */

const templateSchema = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(400).optional().nullable(),
  stages: z.array(z.string().trim().min(1).max(80)).min(1, { error: () => t('team.settings.templateNeedsStage') }).max(40),
  isDefault: z.boolean().optional()
})

settingsRouter.get(
  '/templates',
  requirePermission(PERMISSION.SETTINGS_VIEW),
  async (_req, res, next) => {
    try {
      const templates = await prisma.pipelineTemplate.findMany({
        orderBy: [{ isDefault: 'desc' }, { name: 'asc' }]
      })
      return sendList(res, templates, {
        page: 1, limit: templates.length, total: templates.length, pages: 1
      })
    } catch (err) {
      next(err)
    }
  }
)

/**
 * At most one default.
 *
 * Postgres cannot express "only one row may carry this flag", so it is enforced
 * here: setting it clears the flag everywhere else.
 */
async function clearOtherDefaults(id: string) {
  await prisma.pipelineTemplate.updateMany({
    where: { id: { not: id }, isDefault: true },
    data: { isDefault: false }
  })
}

settingsRouter.post(
  '/templates',
  requirePermission(PERMISSION.SETTINGS_MANAGE),
  validate(templateSchema),
  async (req, res, next) => {
    try {
      const template = await prisma.pipelineTemplate.create({ data: req.body })
      if (template.isDefault) await clearOtherDefaults(template.id)

      await recordAudit({
        actorId: req.user?.id,
        action: 'settings.template_created',
        entityType: 'PipelineTemplate',
        entityId: template.id,
        ipAddress: req.ip,
        metadata: { name: template.name, stages: String(template.stages.length) }
      })

      return sendItem(res, template, 201)
    } catch (err) {
      next(err)
    }
  }
)

settingsRouter.patch(
  '/templates/:id',
  requirePermission(PERMISSION.SETTINGS_MANAGE),
  validate(idParamSchema, 'params'),
  validate(templateSchema.partial()),
  async (req, res, next) => {
    try {
      const id = req.params.id as string
      const template = await prisma.pipelineTemplate.update({ where: { id }, data: req.body })
      if (template.isDefault) await clearOtherDefaults(id)

      await recordAudit({
        actorId: req.user?.id,
        action: 'settings.template_updated',
        entityType: 'PipelineTemplate',
        entityId: id,
        ipAddress: req.ip,
        metadata: { name: template.name }
      })

      return sendItem(res, template)
    } catch (err) {
      next(err)
    }
  }
)

settingsRouter.delete(
  '/templates/:id',
  requirePermission(PERMISSION.SETTINGS_MANAGE),
  validate(idParamSchema, 'params'),
  async (req, res, next) => {
    try {
      const id = req.params.id as string
      const template = await prisma.pipelineTemplate.findUnique({ where: { id } })
      if (!template) throw notFound('PipelineTemplate')

      await prisma.pipelineTemplate.delete({ where: { id } })
      await recordAudit({
        actorId: req.user?.id,
        action: 'settings.template_deleted',
        entityType: 'PipelineTemplate',
        entityId: id,
        ipAddress: req.ip,
        metadata: { name: template.name }
      })

      return sendNoContent(res)
    } catch (err) {
      next(err)
    }
  }
)

/* ------------------------------------------------------------ permissions */

/** Every role but the owner, whose rights are not up for editing. */
const EDITABLE_ROLES = Object.values(ROLE).filter(role => role !== ROLE.OWNER) as [Role, ...Role[]]

const roleParamSchema = z.object({ role: z.enum(EDITABLE_ROLES) })

const rolePermissionsSchema = z.object({
  permissions: z.array(z.enum(ALL_PERMISSIONS as [Permission, ...Permission[]])).max(ALL_PERMISSIONS.length)
})

/**
 * The rights a role must keep when the person editing it holds that role.
 *
 * Without this an administrator could untick their own access to settings,
 * save, and have no way back in.
 */
const SELF_LOCKOUT_GUARD: readonly Permission[] = [
  PERMISSION.SETTINGS_VIEW,
  PERMISSION.PERMISSION_MANAGE
]

settingsRouter.get(
  '/permissions',
  requirePermission(PERMISSION.SETTINGS_VIEW),
  async (_req, res, next) => {
    try {
      const storedRoles = await prisma.rolePermission.findMany({ select: { role: true, templateDeleted: true, templateName: true } })
      return sendItem(res, {
        roleNames: Object.fromEntries(storedRoles.filter(r => !r.templateDeleted && r.templateName).map(r => [r.role, r.templateName])),
        roles: await permissionMatrix(),
        defaults: ROLE_PERMISSIONS,
        ceiling: ROLE_CEILING,
        customised: await customisedRoles(),
        deletedRoles: storedRoles.filter(r => r.templateDeleted).map(r => r.role),
        catalogue: ALL_PERMISSIONS
      })
    } catch (err) {
      next(err)
    }
  }
)

settingsRouter.patch(
  '/base-roles/:role',
  requirePermission(PERMISSION.PERMISSION_MANAGE),
  validate(roleParamSchema, 'params'),
  validate(createCustomRoleSchema.pick({ name: true })),
  async (req, res, next) => {
    try {
      if (!req.user) throw badRequest(t('common.errors.sessionNotFound'))
      return sendItem(res, await renameBuiltinTemplate(req.params.role as Role, req.body.name, { user: req.user, ipAddress: req.ip }))
    } catch (err) { next(err) }
  }
)

settingsRouter.delete(
  '/base-roles/:role',
  requirePermission(PERMISSION.PERMISSION_MANAGE),
  validate(roleParamSchema, 'params'),
  async (req, res, next) => {
    try {
      if (!req.user) throw badRequest(t('common.errors.sessionNotFound'))
      await deleteBuiltinTemplate(req.params.role as Role, { user: req.user, ipAddress: req.ip })
      return sendNoContent(res)
    } catch (err) { next(err) }
  }
)

settingsRouter.put(
  '/permissions/:role',
  requirePermission(PERMISSION.PERMISSION_MANAGE),
  validate(roleParamSchema, 'params'),
  validate(rolePermissionsSchema),
  async (req, res, next) => {
    try {
      const role = req.params.role as Role
      if ((await prisma.rolePermission.findUnique({ where: { role } }))?.templateDeleted) throw notFound('Role template')
      const permissions = req.body.permissions as Permission[]
      if (!req.user) throw badRequest(t('common.errors.sessionNotFound'))

      // Only when the editor's own rights come from this role: a studio role
      // on top replaces it, and its own editor has its own guard.
      if (req.user.role === role && !req.user.customRoleId) {
        const missing = SELF_LOCKOUT_GUARD.filter(p => !permissions.includes(p))
        if (missing.length > 0) {
          throw badRequest(t('team.settings.selfLockout'))
        }
      }

      /*
       * Nobody hands out more than they hold. The owner holds everything and
       * can delegate anything; an administrator can only pass on rights the
       * administrator role already has, so the editor is never a way up.
       */
      const own = await effectivePermissions(req.user)
      const beyond = permissions.filter(p => !own.includes(p))
      if (beyond.length > 0) {
        throw badRequest(t('team.settings.beyondOwnRole', { permissions: beyond.join(', ') }))
      }

      const ceiling = ROLE_CEILING[role]
      if (ceiling) {
        const over = permissions.filter(p => !ceiling.includes(p))
        if (over.length > 0) {
          throw badRequest(t('team.settings.beyondRoleCeiling', { permissions: over.join(', ') }))
        }
      }

      const before = await rolePermissions(role)
      await prisma.$transaction(async tx => {
        await saveRolePermissions(role, permissions, tx)
        await recordAudit({
          actorId: req.user?.id,
          action: 'settings.permissions_updated',
          entityType: 'Role',
          ipAddress: req.ip,
          // Roles are enum members, not rows, so the name travels in metadata.
          metadata: { role, before: [...before], after: permissions }
        }, tx)
      })
      forgetPermissionMatrix()

      return sendItem(res, { role, permissions: (await permissionMatrix())[role] })
    } catch (err) {
      next(err)
    }
  }
)

settingsRouter.delete(
  '/permissions/:role',
  requirePermission(PERMISSION.PERMISSION_MANAGE),
  validate(roleParamSchema, 'params'),
  async (req, res, next) => {
    try {
      const role = req.params.role as Role
      if ((await prisma.rolePermission.findUnique({ where: { role } }))?.templateDeleted) throw notFound('Role template')
      const before = await rolePermissions(role)
      await prisma.$transaction(async tx => {
        await resetRolePermissions(role, tx)
        await recordAudit({
          actorId: req.user?.id,
          action: 'settings.permissions_reset',
          entityType: 'Role',
          ipAddress: req.ip,
          metadata: { role, before: [...before], after: [...ROLE_PERMISSIONS[role]] }
        }, tx)
      })
      forgetPermissionMatrix()
      return sendItem(res, { role, permissions: ROLE_PERMISSIONS[role] })
    } catch (err) {
      next(err)
    }
  }
)

/* ----------------------------------------------------------- studio roles */

/*
 * Read by everyone who assigns roles, not only by the settings page: the
 * accounts tab and the employee form offer these next to the built-in ones.
 */
settingsRouter.get(
  '/roles',
  requireAnyPermission(PERMISSION.SETTINGS_VIEW, PERMISSION.USER_MANAGE, PERMISSION.TEAM_MANAGE),
  async (req, res, next) => {
    try {
      const roles = await listCustomRoles(req.query.templates === 'true')
      return sendList(res, roles, { page: 1, limit: roles.length, total: roles.length, pages: 1 })
    } catch (err) {
      next(err)
    }
  }
)

// A base template starts with a name and no permissions. Its rights are edited
// separately in the matrix; system behavior is not part of the creation form.
settingsRouter.post(
  '/role-templates',
  requirePermission(PERMISSION.PERMISSION_MANAGE),
  validate(createCustomRoleSchema.pick({ name: true })),
  async (req, res, next) => {
    try {
      if (!req.user) throw badRequest(t('common.errors.sessionNotFound'))
      const role = await createCustomRole({
        name: req.body.name, isTemplate: true, baseRole: ROLE.ARTIST, permissions: []
      }, { user: req.user, ipAddress: req.ip })
      return sendItem(res, role, 201)
    } catch (err) { next(err) }
  }
)

settingsRouter.post(
  '/roles',
  requirePermission(PERMISSION.PERMISSION_MANAGE),
  validate(createCustomRoleSchema),
  async (req, res, next) => {
    try {
      if (!req.user) throw badRequest(t('common.errors.sessionNotFound'))
      const role = await createCustomRole(req.body, { user: req.user, ipAddress: req.ip })
      return sendItem(res, role, 201)
    } catch (err) {
      next(err)
    }
  }
)

settingsRouter.patch(
  '/roles/:id',
  requirePermission(PERMISSION.PERMISSION_MANAGE),
  validate(idParamSchema, 'params'),
  validate(updateCustomRoleSchema),
  async (req, res, next) => {
    try {
      if (!req.user) throw badRequest(t('common.errors.sessionNotFound'))
      const role = await updateCustomRole(req.params.id as string, req.body, {
        user: req.user,
        ipAddress: req.ip
      })
      return sendItem(res, role)
    } catch (err) {
      next(err)
    }
  }
)

settingsRouter.delete(
  '/roles/:id',
  requirePermission(PERMISSION.PERMISSION_MANAGE),
  validate(idParamSchema, 'params'),
  async (req, res, next) => {
    try {
      if (!req.user) throw badRequest(t('common.errors.sessionNotFound'))
      await deleteCustomRole(req.params.id as string, { user: req.user, ipAddress: req.ip })
      return sendNoContent(res)
    } catch (err) {
      next(err)
    }
  }
)
