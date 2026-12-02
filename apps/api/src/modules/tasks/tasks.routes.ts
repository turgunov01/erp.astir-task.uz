import { Router } from 'express'
import { z } from 'zod'
import {
  addDependencySchema,
  changeTaskStatusSchema,
  createTaskSchema,
  idParamSchema,
  taskListQuerySchema,
  updateTaskSchema,
  uuidSchema
} from '@astir/validation'
import { PERMISSION } from '@astir/types'
import { authenticate, requirePermission } from '../../middleware/auth'
import { validate, validatedQuery } from '../../middleware/validate'
import { sendItem, sendList, sendNoContent } from '../../lib/http'
import * as service from './tasks.service'
import * as extensions from './tasks.extensions'
import { overdueSummary } from '../../lib/overdue'
import { ownTaskAssignee, requireTaskAccess } from '../../lib/task-scope'
import { hasPermission } from '../../lib/rbac'
import { forbidden } from '../../lib/errors'

const dependencyParamSchema = z.object({ id: uuidSchema, dependsOnTaskId: uuidSchema })

export const tasksRouter = Router()

tasksRouter.use(authenticate)

tasksRouter.get(
  '/',
  requirePermission(PERMISSION.TASK_VIEW_OWN),
  validate(taskListQuerySchema, 'query'),
  async (req, res, next) => {
    try {
      const query = validatedQuery<Record<string, unknown>>(req)
      // `mine=true` is a shorthand the UI uses for the "My tasks" views.
      if (query.mine) query.assigneeId = req.user?.id
      // Without `task:view` the list is the caller's own, whatever was asked.
      const scoped = req.user ? await ownTaskAssignee(req.user) : null
      if (scoped) query.assigneeId = scoped
      const result = await service.list(query as never)
      return sendList(res, result.items, result.meta)
    } catch (err) {
      next(err)
    }
  }
)

tasksRouter.get(
  '/board-counts',
  requirePermission(PERMISSION.TASK_VIEW_OWN),
  validate(z.object({ projectId: uuidSchema }), 'query'),
  async (req, res, next) => {
    try {
      const { projectId } = validatedQuery<{ projectId: string }>(req)
      const scoped = req.user ? await ownTaskAssignee(req.user) : null
      return sendItem(res, await service.boardCounts(projectId, scoped))
    } catch (err) {
      next(err)
    }
  }
)

/** Studio-wide overdue list, the view administration works from. */
tasksRouter.get(
  '/overdue',
  requirePermission(PERMISSION.TASK_VIEW),
  async (_req, res, next) => {
    try {
      const tasks = await overdueSummary()
      return sendList(res, tasks, {
        page: 1, limit: tasks.length, total: tasks.length, pages: 1
      })
    } catch (err) {
      next(err)
    }
  }
)

/* ---- extra days on deadlines («Bonus kun») ---- */

const periodSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)

/** The caller's own allowance this month: «Доп. дни 1 / 4». */
tasksRouter.get(
  '/extensions/allowance',
  requirePermission(PERMISSION.TASK_VIEW_OWN),
  async (req, res, next) => {
    try {
      return sendItem(res, await extensions.allowanceFor(req.user!.id))
    } catch (err) {
      next(err)
    }
  }
)

/** Everyone's month: how many of their days each person used. */
tasksRouter.get(
  '/extensions/board',
  requirePermission(PERMISSION.TASK_ASSIGN),
  validate(z.object({ period: periodSchema.optional() }), 'query'),
  async (req, res, next) => {
    try {
      const { period } = validatedQuery<{ period?: string }>(req)
      return sendItem(res, await extensions.monthBoard(period ?? await extensions.currentPeriod()))
    } catch (err) {
      next(err)
    }
  }
)

const extensionListSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  period: periodSchema.optional(),
  userId: uuidSchema.optional()
})

/** The log; without task:view the caller sees only their own rows. */
tasksRouter.get(
  '/extensions',
  requirePermission(PERMISSION.TASK_VIEW_OWN),
  validate(extensionListSchema, 'query'),
  async (req, res, next) => {
    try {
      const query = validatedQuery<z.infer<typeof extensionListSchema>>(req)
      const own = await ownTaskAssignee(req.user!)
      const where = {
        ...(query.period ? { period: query.period } : {}),
        ...(own ? { userId: own } : query.userId ? { userId: query.userId } : {})
      }
      const skip = (query.page - 1) * query.limit
      const [items, total] = await extensions.listExtensions(where, skip, query.limit)
      return sendList(res, items, {
        page: query.page, limit: query.limit, total, pages: Math.ceil(total / query.limit)
      })
    } catch (err) {
      next(err)
    }
  }
)

const extendSchema = z.object({
  days: z.coerce.number().int().min(1).max(30),
  shiftFollowing: z.boolean().default(false),
  reason: z.string().trim().max(1000).optional().nullable()
})

/** Take extra working days on this task's deadline. */
tasksRouter.post(
  '/:id/extend',
  requirePermission(PERMISSION.TASK_UPDATE),
  validate(idParamSchema, 'params'),
  requireTaskAccess,
  validate(extendSchema),
  async (req, res, next) => {
    try {
      const canAssign = await hasPermission(req.user!, PERMISSION.TASK_ASSIGN)
      const result = await extensions.extend(req.params.id as string, req.body, { id: req.user!.id, canAssign })
      return sendItem(res, { ...result, task: await service.getById(req.params.id as string) })
    } catch (err) {
      next(err)
    }
  }
)

tasksRouter.get(
  '/:id',
  requirePermission(PERMISSION.TASK_VIEW_OWN),
  validate(idParamSchema, 'params'),
  requireTaskAccess,
  async (req, res, next) => {
    try {
      return sendItem(res, await service.getById(req.params.id as string))
    } catch (err) {
      next(err)
    }
  }
)

tasksRouter.post(
  '/',
  requirePermission(PERMISSION.TASK_CREATE),
  validate(createTaskSchema),
  async (req, res, next) => {
    try {
      return sendItem(res, await service.create(req.body, req.user?.id), 201)
    } catch (err) {
      next(err)
    }
  }
)

tasksRouter.patch(
  '/:id',
  requirePermission(PERMISSION.TASK_UPDATE),
  validate(idParamSchema, 'params'),
  requireTaskAccess,
  validate(updateTaskSchema),
  async (req, res, next) => {
    try {
      // The price is money: an artist may move their own task, not re-price it.
      const pricing = ['grade', 'price', 'priceCurrency'].some(field => field in req.body)
      if (pricing && !(req.user && await hasPermission(req.user, PERMISSION.TASK_ASSIGN))) {
        return next(forbidden())
      }
      return sendItem(res, await service.update(req.params.id as string, req.body, req.user?.id))
    } catch (err) {
      next(err)
    }
  }
)

tasksRouter.post(
  '/:id/status',
  requirePermission(PERMISSION.TASK_UPDATE),
  validate(idParamSchema, 'params'),
  requireTaskAccess,
  validate(changeTaskStatusSchema),
  async (req, res, next) => {
    try {
      const task = await service.changeStatus(
        req.params.id as string,
        req.body.status,
        req.body.overrideDependencies,
        req.user?.id,
        req.body.overdueReason,
        { comment: req.body.comment, documentId: req.body.documentId }
      )
      return sendItem(res, task)
    } catch (err) {
      next(err)
    }
  }
)

tasksRouter.post(
  '/:id/dependencies',
  requirePermission(PERMISSION.TASK_ASSIGN),
  validate(idParamSchema, 'params'),
  requireTaskAccess,
  validate(addDependencySchema),
  async (req, res, next) => {
    try {
      const task = await service.addDependency(req.params.id as string, req.body.dependsOnTaskId)
      return sendItem(res, task)
    } catch (err) {
      next(err)
    }
  }
)

tasksRouter.delete(
  '/:id/dependencies/:dependsOnTaskId',
  requirePermission(PERMISSION.TASK_ASSIGN),
  validate(dependencyParamSchema, 'params'),
  requireTaskAccess,
  async (req, res, next) => {
    try {
      const task = await service.removeDependency(
        req.params.id as string,
        req.params.dependsOnTaskId as string
      )
      return sendItem(res, task)
    } catch (err) {
      next(err)
    }
  }
)

tasksRouter.delete(
  '/:id',
  requirePermission(PERMISSION.TASK_CREATE),
  validate(idParamSchema, 'params'),
  requireTaskAccess,
  async (req, res, next) => {
    try {
      await service.remove(req.params.id as string, req.user?.id)
      return sendNoContent(res)
    } catch (err) {
      next(err)
    }
  }
)

// Archiving is a workflow action, so it needs only the update permission —
// unlike deletion, which stays with whoever may create tasks.
tasksRouter.post(
  '/:id/archive',
  requirePermission(PERMISSION.TASK_UPDATE),
  validate(idParamSchema, 'params'),
  requireTaskAccess,
  async (req, res, next) => {
    try {
      return sendItem(res, await service.archive(req.params.id as string, req.user?.id))
    } catch (err) {
      next(err)
    }
  }
)

tasksRouter.post(
  '/:id/unarchive',
  requirePermission(PERMISSION.TASK_UPDATE),
  validate(idParamSchema, 'params'),
  requireTaskAccess,
  async (req, res, next) => {
    try {
      return sendItem(res, await service.unarchive(req.params.id as string, req.user?.id))
    } catch (err) {
      next(err)
    }
  }
)
