import { Router } from 'express'
import { z } from 'zod'
import { TASK_GRADES, idParamSchema, updateStageSchema, uuidSchema } from '@astir/validation'
import { prisma } from '../../lib/prisma'
import { studioSettings } from '../../lib/settings'
import { notFound } from '../../lib/errors'
import { recordActivity } from '../../lib/activity'
import { PERMISSION } from '@astir/types'
import { authenticate, requirePermission } from '../../middleware/auth'
import { validate } from '../../middleware/validate'
import { sendItem, sendList, sendNoContent } from '../../lib/http'
import { validatedQuery } from '../../middleware/validate'
import * as service from './stages.service'

const listQuerySchema = z.object({ projectId: uuidSchema })

const createStageSchema = z.object({
  projectId: uuidSchema,
  name: z.string().trim().min(2).max(80),
  weight: z.coerce.number().int().min(1).max(10).optional(),
  departmentId: uuidSchema.optional().nullable()
})

export const stagesRouter = Router()

stagesRouter.use(authenticate)

stagesRouter.get(
  '/',
  requirePermission(PERMISSION.PRODUCTION_VIEW),
  validate(listQuerySchema, 'query'),
  async (req, res, next) => {
    try {
      const { projectId } = validatedQuery<{ projectId: string }>(req)
      const stages = await service.listByProject(projectId)
      return sendList(res, stages, {
        page: 1, limit: stages.length, total: stages.length, pages: 1
      })
    } catch (err) {
      next(err)
    }
  }
)

/**
 * Rate card («Proekt darajalari»): the price of each grade on each stage of a
 * project. A task given a grade takes its price from here.
 */
stagesRouter.get(
  '/rates',
  requirePermission(PERMISSION.PRODUCTION_VIEW),
  validate(listQuerySchema, 'query'),
  async (req, res, next) => {
    try {
      const { projectId } = validatedQuery<{ projectId: string }>(req)
      const rates = await prisma.stageRate.findMany({
        where: { stage: { projectId } },
        select: { stageId: true, grade: true, amount: true, currency: true },
        orderBy: [{ stage: { order: 'asc' } }, { grade: 'asc' }]
      })
      const items = rates.map(rate => ({ ...rate, amount: Number(rate.amount) }))
      return sendList(res, items, { page: 1, limit: items.length, total: items.length, pages: 1 })
    } catch (err) {
      next(err)
    }
  }
)

const ratesSchema = z.object({
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/).optional(),
  // A null amount takes the grade off the card.
  rates: z.array(z.object({
    grade: z.enum(TASK_GRADES),
    amount: z.coerce.number().min(0).max(10_000_000_000).nullable()
  })).max(TASK_GRADES.length)
})

stagesRouter.put(
  '/:id/rates',
  requirePermission(PERMISSION.PIPELINE_MANAGE),
  validate(idParamSchema, 'params'),
  validate(ratesSchema),
  async (req, res, next) => {
    try {
      const stageId = req.params.id as string
      const body = req.body as z.infer<typeof ratesSchema>
      const stage = await prisma.projectStage.findUnique({ where: { id: stageId }, select: { id: true } })
      if (!stage) throw notFound('Stage')
      const currency = body.currency ?? (await studioSettings()).currency
      await prisma.$transaction(body.rates.map(rate => rate.amount === null
        ? prisma.stageRate.deleteMany({ where: { stageId, grade: rate.grade } })
        : prisma.stageRate.upsert({
          where: { stageId_grade: { stageId, grade: rate.grade } },
          create: { stageId, grade: rate.grade, amount: rate.amount, currency },
          update: { amount: rate.amount, currency }
        })))
      await recordActivity({
        actorId: req.user?.id,
        entityType: 'ProjectStage',
        entityId: stageId,
        action: 'stage.rates_updated',
        metadata: { rates: body.rates.map(rate => rate.grade + ':' + (rate.amount ?? '—')).join(', '), currency }
      })
      const saved = await prisma.stageRate.findMany({
        where: { stageId },
        select: { stageId: true, grade: true, amount: true, currency: true },
        orderBy: { grade: 'asc' }
      })
      return sendItem(res, saved.map(rate => ({ ...rate, amount: Number(rate.amount) })))
    } catch (err) {
      next(err)
    }
  }
)

stagesRouter.patch(
  '/:id',
  // Project-level pipeline stages belong to production, not to the artist
  // working a shot: an artist moves their own ShotStage instead, via
  // PATCH /api/shots/:id/stages/:stageId.
  requirePermission(PERMISSION.PRODUCTION_MANAGE),
  validate(idParamSchema, 'params'),
  validate(updateStageSchema),
  async (req, res, next) => {
    try {
      return sendItem(res, await service.update(req.params.id as string, req.body, req.user?.id))
    } catch (err) {
      next(err)
    }
  }
)

stagesRouter.post(
  '/',
  requirePermission(PERMISSION.PIPELINE_MANAGE),
  validate(createStageSchema),
  async (req, res, next) => {
    try {
      return sendItem(res, await service.create(req.body, req.user?.id), 201)
    } catch (err) {
      next(err)
    }
  }
)

stagesRouter.delete(
  '/:id',
  requirePermission(PERMISSION.PIPELINE_MANAGE),
  validate(idParamSchema, 'params'),
  async (req, res, next) => {
    try {
      await service.remove(req.params.id as string)
      return sendNoContent(res)
    } catch (err) {
      next(err)
    }
  }
)
