import { Router } from 'express'
import { z } from 'zod'
import { Prisma } from '@prisma/client'
import { idParamSchema, listQuerySchema, partialUpdate, uuidSchema } from '@astir/validation'
import { PERMISSION } from '@astir/types'
import { authenticate, requirePermission } from '../../middleware/auth'
import { validate, validatedQuery } from '../../middleware/validate'
import { buildMeta, sendItem, sendList, sendListWithSummary, sendNoContent, toSkipTake } from '../../lib/http'
import { prisma } from '../../lib/prisma'
import { recordActivity } from '../../lib/activity'
import { badRequest, conflict, notFound } from '../../lib/errors'
import { t } from '../../i18n'

/**
 * /api/equipment — studio equipment («Texnikalar» in the old system):
 * workstations and their parts, monitors, tablets; who has each one and
 * what is free in the store.
 *
 * A part may sit inside a workstation (parentId), one level deep: a PC holds
 * its CPU and disks, a CPU holds nothing. Giving a workstation to someone
 * gives its parts too, so the list never shows a GPU with one person and the
 * PC around it with another.
 */

const KINDS = [
  'WORKSTATION', 'LAPTOP', 'MOTHERBOARD', 'CPU', 'RAM', 'GPU', 'SSD', 'HDD', 'PSU', 'CASE',
  'MONITOR', 'KEYBOARD', 'MOUSE', 'TABLET', 'HEADPHONES', 'SPEAKERS', 'WEBCAM', 'PRINTER',
  'UPS', 'NETWORK', 'CABLE', 'OTHER'
] as const
const STATUSES = ['WORKING', 'REPAIR', 'RETIRED'] as const

const optionalDate = z.string()
  .refine(value => !Number.isNaN(Date.parse(value)), 'i18n:common.validation.invalidDate')
  .optional().nullable()
const optionalText = (max: number) => z.string().trim().max(max).optional().nullable()
  .transform(value => (value === '' ? null : value))

const createSchema = z.object({
  name: z.string().trim().min(1).max(200),
  kind: z.enum(KINDS).default('OTHER'),
  inventoryNumber: optionalText(60),
  serialNumber: optionalText(120),
  specs: optionalText(2000),
  status: z.enum(STATUSES).default('WORKING'),
  employeeId: uuidSchema.optional().nullable(),
  parentId: uuidSchema.optional().nullable(),
  purchasedAt: optionalDate,
  cost: z.coerce.number().min(0).max(10_000_000_000).optional().nullable(),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/).optional().nullable(),
  notes: optionalText(4000)
})
const updateSchema = partialUpdate(createSchema)

const listSchema = listQuerySchema.extend({
  kind: z.enum(KINDS).optional(),
  status: z.enum(STATUSES).optional(),
  employeeId: uuidSchema.optional(),
  /** Only what nobody has: the store («Bo‘sh texnika»). */
  free: z.coerce.boolean().optional(),
  /** Top-level items only (workstations with their parts folded in). */
  topLevel: z.coerce.boolean().optional()
})

const INCLUDE = {
  employee: { select: { id: true, position: true, user: { select: { id: true, firstName: true, lastName: true } } } },
  parent: { select: { id: true, name: true, inventoryNumber: true } },
  parts: {
    select: { id: true, name: true, kind: true, specs: true, status: true, inventoryNumber: true },
    orderBy: { kind: 'asc' as const }
  }
} satisfies Prisma.EquipmentInclude

const SORTABLE = new Set(['name', 'kind', 'createdAt', 'purchasedAt', 'inventoryNumber'])

function toDate(value: string | null | undefined) {
  if (value === undefined) return undefined
  return value ? new Date(value) : null
}

async function assertRefs(input: { employeeId?: string | null, parentId?: string | null }, selfId?: string) {
  if (input.employeeId) {
    const employee = await prisma.employee.findFirst({ where: { id: input.employeeId, deletedAt: null }, select: { id: true } })
    if (!employee) throw badRequest(t('team.equipment.employeeMissing'))
  }
  if (input.parentId) {
    if (input.parentId === selfId) throw badRequest(t('team.equipment.parentSelf'))
    const parent = await prisma.equipment.findUnique({ where: { id: input.parentId }, select: { parentId: true } })
    if (!parent) throw badRequest(t('team.equipment.parentMissing'))
    // One level: a part cannot hold parts, and a holder cannot become a part.
    if (parent.parentId) throw badRequest(t('team.equipment.parentNested'))
    if (selfId && await prisma.equipment.count({ where: { parentId: selfId } }) > 0) {
      throw badRequest(t('team.equipment.parentNested'))
    }
  }
}

function uniqueTaken(err: unknown): never {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
    throw conflict(t('team.equipment.inventoryTaken'))
  }
  throw err
}

export const equipmentRouter = Router()

equipmentRouter.use(authenticate)

/** The caller's own equipment, whatever their rights — for the profile page. */
equipmentRouter.get('/mine', async (req, res, next) => {
  try {
    const own = await prisma.employee.findFirst({ where: { userId: req.user!.id, deletedAt: null }, select: { id: true } })
    const items = own
      ? await prisma.equipment.findMany({
        where: { employeeId: own.id, parentId: null },
        include: INCLUDE,
        orderBy: [{ kind: 'asc' }, { name: 'asc' }]
      })
      : []
    return sendList(res, items, { page: 1, limit: items.length, total: items.length, pages: 1 })
  } catch (err) {
    next(err)
  }
})

equipmentRouter.get(
  '/',
  requirePermission(PERMISSION.EQUIPMENT_VIEW),
  validate(listSchema, 'query'),
  async (req, res, next) => {
    try {
      const query = validatedQuery<z.infer<typeof listSchema>>(req)
      const where: Prisma.EquipmentWhereInput = {}
      if (query.kind) where.kind = query.kind
      if (query.status) where.status = query.status
      if (query.employeeId) where.employeeId = query.employeeId
      if (query.free) where.employeeId = null
      if (query.topLevel) where.parentId = null
      if (query.search) {
        where.OR = [
          { name: { contains: query.search, mode: 'insensitive' } },
          { inventoryNumber: { contains: query.search, mode: 'insensitive' } },
          { serialNumber: { contains: query.search, mode: 'insensitive' } },
          { specs: { contains: query.search, mode: 'insensitive' } },
          { employee: { user: { OR: [
            { firstName: { contains: query.search, mode: 'insensitive' } },
            { lastName: { contains: query.search, mode: 'insensitive' } }
          ] } } }
        ]
      }
      const { skip, take } = toSkipTake(query.page, query.limit)
      const sort: string = query.sort && SORTABLE.has(query.sort) ? query.sort : 'name'
      const order = query.order === 'desc' ? 'desc' : 'asc'
      const [items, total, byKind] = await prisma.$transaction([
        prisma.equipment.findMany({ where, include: INCLUDE, orderBy: { [sort]: order }, skip, take }),
        prisma.equipment.count({ where }),
        prisma.equipment.groupBy({ by: ['kind'], where: { status: { not: 'RETIRED' } }, _count: { _all: true }, orderBy: { kind: 'asc' } })
      ])
      return sendListWithSummary(res, items, buildMeta(total, query.page, query.limit), {
        byKind: byKind.map(row => ({ kind: row.kind, count: (row._count as { _all: number })._all }))
      })
    } catch (err) {
      next(err)
    }
  }
)

equipmentRouter.get(
  '/:id',
  requirePermission(PERMISSION.EQUIPMENT_VIEW),
  validate(idParamSchema, 'params'),
  async (req, res, next) => {
    try {
      const item = await prisma.equipment.findUnique({ where: { id: req.params.id as string }, include: INCLUDE })
      if (!item) throw notFound('Equipment')
      return sendItem(res, item)
    } catch (err) {
      next(err)
    }
  }
)

equipmentRouter.post(
  '/',
  requirePermission(PERMISSION.EQUIPMENT_MANAGE),
  validate(createSchema),
  async (req, res, next) => {
    try {
      const body = req.body as z.infer<typeof createSchema>
      await assertRefs(body)
      // A part put into a workstation goes wherever the workstation is.
      const holder = body.parentId
        ? await prisma.equipment.findUnique({ where: { id: body.parentId }, select: { employeeId: true } })
        : null
      const created = await prisma.equipment.create({
        data: {
          ...body,
          employeeId: holder ? holder.employeeId : body.employeeId ?? null,
          purchasedAt: toDate(body.purchasedAt) ?? null
        },
        include: INCLUDE
      }).catch(uniqueTaken)
      await recordActivity({
        actorId: req.user?.id,
        entityType: 'Equipment',
        entityId: created.id,
        action: 'equipment.created',
        metadata: { name: created.name }
      })
      return sendItem(res, created, 201)
    } catch (err) {
      next(err)
    }
  }
)

equipmentRouter.patch(
  '/:id',
  requirePermission(PERMISSION.EQUIPMENT_MANAGE),
  validate(idParamSchema, 'params'),
  validate(updateSchema),
  async (req, res, next) => {
    try {
      const id = req.params.id as string
      const body = req.body as z.infer<typeof updateSchema>
      const existing = await prisma.equipment.findUnique({ where: { id }, select: { id: true, name: true, employeeId: true } })
      if (!existing) throw notFound('Equipment')
      await assertRefs(body, id)

      const data: Prisma.EquipmentUncheckedUpdateInput = { ...body, purchasedAt: toDate(body.purchasedAt) }
      if (body.parentId) {
        const holder = await prisma.equipment.findUnique({ where: { id: body.parentId }, select: { employeeId: true } })
        data.employeeId = holder?.employeeId ?? null
      }
      const handedOver = data.employeeId !== undefined && data.employeeId !== existing.employeeId

      const updated = await prisma.$transaction(async tx => {
        const saved = await tx.equipment.update({ where: { id }, data, include: INCLUDE })
        // The parts follow the workstation to its new holder.
        if (handedOver) {
          await tx.equipment.updateMany({ where: { parentId: id }, data: { employeeId: saved.employeeId } })
        }
        return saved
      }).catch(uniqueTaken)

      await recordActivity({
        actorId: req.user?.id,
        entityType: 'Equipment',
        entityId: id,
        action: handedOver ? 'equipment.handed_over' : 'equipment.updated',
        metadata: {
          name: updated.name,
          ...(handedOver
            ? { to: updated.employee ? updated.employee.user.firstName + ' ' + updated.employee.user.lastName : '—' }
            : {})
        }
      })
      return sendItem(res, updated)
    } catch (err) {
      next(err)
    }
  }
)

equipmentRouter.delete(
  '/:id',
  requirePermission(PERMISSION.EQUIPMENT_MANAGE),
  validate(idParamSchema, 'params'),
  async (req, res, next) => {
    try {
      const id = req.params.id as string
      const existing = await prisma.equipment.findUnique({ where: { id }, select: { name: true } })
      if (!existing) throw notFound('Equipment')
      // Parts of a removed workstation stay on record, loose in the store.
      await prisma.equipment.delete({ where: { id } })
      await recordActivity({
        actorId: req.user?.id,
        entityType: 'Equipment',
        entityId: id,
        action: 'equipment.deleted',
        metadata: { name: existing.name }
      })
      return sendNoContent(res)
    } catch (err) {
      next(err)
    }
  }
)
