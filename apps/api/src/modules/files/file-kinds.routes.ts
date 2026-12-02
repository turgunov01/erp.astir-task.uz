import { Router } from 'express'
import { z } from 'zod'
import { Prisma } from '@prisma/client'
import { idParamSchema, uuidSchema } from '@astir/validation'
import { PERMISSION } from '@astir/types'
import { authenticate, requirePermission } from '../../middleware/auth'
import { validate, validatedQuery } from '../../middleware/validate'
import { sendItem, sendList, sendNoContent } from '../../lib/http'
import { prisma } from '../../lib/prisma'
import { conflict, notFound } from '../../lib/errors'
import { fileKinds, forgetFileKinds, kindOf } from '../../lib/file-kinds'
import { t } from '../../i18n'

/**
 * The old system's file structure, in the shape this one has:
 *
 * - /api/file-kinds — the studio's kinds of production file («Fayl turlari»),
 *   recognised by extension (Settings → «Типы файлов»);
 * - PUT /api/file-kinds/stages/:id — which kinds a stage must deliver
 *   («Sistema»);
 * - GET /api/file-kinds/tree?projectId= — every file of a project laid out
 *   by episode, scene, shot, stage and task («Tree»), each with its kind, and
 *   the tasks still missing a kind their stage expects.
 */

const kindSchema = z.object({
  name: z.string().trim().min(1).max(80),
  extensions: z.array(z.string().trim().toLowerCase().transform(value => value.replace(/^\./, '')).pipe(z.string().regex(/^[a-z0-9]{1,12}$/)))
    .min(1).max(30)
    .transform(list => [...new Set(list)]),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional().nullable(),
  order: z.coerce.number().int().min(0).max(1000).optional()
})

const all = <T>(items: T[]) => ({ page: 1, limit: items.length, total: items.length, pages: 1 })

function nameTaken(err: unknown): never {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
    throw conflict(t('projects.fileKinds.nameTaken'))
  }
  throw err
}

export const fileKindsRouter = Router()

fileKindsRouter.use(authenticate)

fileKindsRouter.get('/', requirePermission(PERMISSION.PRODUCTION_VIEW), async (_req, res, next) => {
  try {
    const items = await fileKinds()
    return sendList(res, items, all(items))
  } catch (err) {
    next(err)
  }
})

fileKindsRouter.post('/', requirePermission(PERMISSION.PIPELINE_MANAGE), validate(kindSchema), async (req, res, next) => {
  try {
    const created = await prisma.fileKind.create({ data: req.body }).catch(nameTaken)
    forgetFileKinds()
    return sendItem(res, created, 201)
  } catch (err) {
    next(err)
  }
})

fileKindsRouter.patch(
  '/:id',
  requirePermission(PERMISSION.PIPELINE_MANAGE),
  validate(idParamSchema, 'params'),
  validate(kindSchema.partial()),
  async (req, res, next) => {
    try {
      const updated = await prisma.fileKind.update({ where: { id: req.params.id as string }, data: req.body }).catch(err => {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025') throw notFound('File kind')
        return nameTaken(err)
      })
      forgetFileKinds()
      return sendItem(res, updated)
    } catch (err) {
      next(err)
    }
  }
)

fileKindsRouter.delete('/:id', requirePermission(PERMISSION.PIPELINE_MANAGE), validate(idParamSchema, 'params'), async (req, res, next) => {
  try {
    const id = req.params.id as string
    await prisma.$transaction(async tx => {
      await tx.fileKind.delete({ where: { id } })
      // Stages stop expecting a kind that no longer exists.
      await tx.$executeRaw`UPDATE "project_stages" SET "expectedFileKindIds" = array_remove("expectedFileKindIds", ${id}::uuid) WHERE ${id}::uuid = ANY("expectedFileKindIds")`
    }).catch(err => {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025') throw notFound('File kind')
      throw err
    })
    forgetFileKinds()
    return sendNoContent(res)
  } catch (err) {
    next(err)
  }
})

fileKindsRouter.put(
  '/stages/:id',
  requirePermission(PERMISSION.PIPELINE_MANAGE),
  validate(idParamSchema, 'params'),
  validate(z.object({ fileKindIds: z.array(uuidSchema).max(30) })),
  async (req, res, next) => {
    try {
      const ids = [...new Set(req.body.fileKindIds as string[])]
      const known = await prisma.fileKind.count({ where: { id: { in: ids } } })
      if (known !== ids.length) throw notFound('File kind')
      const stage = await prisma.projectStage.update({
        where: { id: req.params.id as string },
        data: { expectedFileKindIds: ids },
        select: { id: true, expectedFileKindIds: true }
      }).catch(err => {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025') throw notFound('Stage')
        throw err
      })
      return sendItem(res, stage)
    } catch (err) {
      next(err)
    }
  }
)

/** Every file of a project, placed and recognised. */
fileKindsRouter.get(
  '/tree',
  requirePermission(PERMISSION.PRODUCTION_VIEW),
  validate(z.object({ projectId: uuidSchema }), 'query'),
  async (req, res, next) => {
    try {
      const { projectId } = validatedQuery<{ projectId: string }>(req)
      const project = await prisma.project.findFirst({ where: { id: projectId, deletedAt: null }, select: { id: true, code: true, name: true } })
      if (!project) throw notFound('Project')
      const live = { deletedAt: null, archivedAt: null }
      const person = { select: { id: true, firstName: true, lastName: true } }

      const [kinds, episodes, scenes, shots, stages, tasks, documents, versions] = await Promise.all([
        fileKinds(),
        prisma.episode.findMany({ where: { projectId, ...live }, select: { id: true, number: true, title: true }, orderBy: { number: 'asc' } }),
        prisma.scene.findMany({ where: { projectId, ...live }, select: { id: true, episodeId: true, sceneNumber: true, name: true }, orderBy: { sceneNumber: 'asc' } }),
        prisma.shot.findMany({ where: { projectId, ...live }, select: { id: true, episodeId: true, sceneId: true, code: true, name: true, shotNumber: true }, orderBy: { shotNumber: 'asc' } }),
        prisma.projectStage.findMany({ where: { projectId }, select: { id: true, name: true, order: true, expectedFileKindIds: true }, orderBy: { order: 'asc' } }),
        prisma.task.findMany({
          where: { projectId, ...live },
          select: { id: true, title: true, status: true, episodeId: true, sceneId: true, shotId: true, stageId: true, assignee: person },
          orderBy: { createdAt: 'asc' }
        }),
        prisma.document.findMany({
          where: { projectId, deletedAt: null },
          select: {
            id: true, name: true, fileUrl: true, fileSize: true, mimeType: true, createdAt: true,
            taskId: true, shotId: true, sceneId: true, episodeId: true, assetId: true, uploadedBy: person
          },
          orderBy: { createdAt: 'desc' },
          take: 5000
        }),
        prisma.version.findMany({
          where: { projectId },
          select: {
            id: true, label: true, fileName: true, fileUrl: true, mimeType: true, status: true, createdAt: true,
            taskId: true, shotId: true, assetId: true, uploadedBy: person
          },
          orderBy: { createdAt: 'desc' },
          take: 5000
        })
      ])

      const files = [
        ...documents.map(doc => ({
          id: doc.id,
          source: 'document' as const,
          name: doc.name,
          url: doc.fileUrl,
          size: doc.fileSize === null ? null : Number(doc.fileSize),
          mimeType: doc.mimeType,
          createdAt: doc.createdAt,
          uploadedBy: doc.uploadedBy,
          taskId: doc.taskId, shotId: doc.shotId, sceneId: doc.sceneId, episodeId: doc.episodeId, assetId: doc.assetId,
          versionStatus: null as string | null,
          kindId: kindOf(doc.name, kinds)
        })),
        ...versions.filter(version => version.fileUrl).map(version => ({
          id: version.id,
          source: 'version' as const,
          name: version.fileName ?? version.label,
          url: version.fileUrl!,
          size: null as number | null,
          mimeType: version.mimeType,
          createdAt: version.createdAt,
          uploadedBy: version.uploadedBy,
          taskId: version.taskId, shotId: version.shotId, sceneId: null as string | null, episodeId: null as string | null, assetId: version.assetId,
          versionStatus: version.status as string | null,
          kindId: kindOf(version.fileName ?? version.label, kinds)
        }))
      ]

      // A task still owes every expected kind none of its files is.
      const kindsByTask = new Map<string, Set<string>>()
      for (const file of files) {
        if (!file.taskId || !file.kindId) continue
        const set = kindsByTask.get(file.taskId) ?? new Set<string>()
        set.add(file.kindId)
        kindsByTask.set(file.taskId, set)
      }
      const expected = new Map(stages.map(stage => [stage.id, stage.expectedFileKindIds]))
      const tasksOut = tasks.map(task => {
        const want = task.stageId ? expected.get(task.stageId) ?? [] : []
        const have = kindsByTask.get(task.id) ?? new Set<string>()
        return { ...task, missingKindIds: want.filter(id => !have.has(id)) }
      })

      return sendItem(res, { project, kinds, episodes, scenes, shots, stages, tasks: tasksOut, files })
    } catch (err) {
      next(err)
    }
  }
)
