import { Router } from 'express'
import multer from 'multer'
import { z } from 'zod'
import { uuidSchema } from '@astir/validation'
import { PERMISSION } from '@astir/types'
import { authenticate, requirePermission } from '../../middleware/auth'
import { validate, validatedQuery } from '../../middleware/validate'
import { sendItem, sendList, sendNoContent } from '../../lib/http'
import { badRequest } from '../../lib/errors'
import { MAX_SINGLE_REQUEST_BYTES } from '../../lib/storage'
import { isAllowedUpload } from '../../lib/file-kinds'
import { t } from '../../i18n'
import * as chat from './chat.service'

/**
 * /api/chat — the studio chat. Every route needs chat:use, which every staff
 * account holds (lib/rbac STAFF_BASELINE); client accounts never do.
 */

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_SINGLE_REQUEST_BYTES, files: 1 }
})

const roomParams = z.object({ id: uuidSchema })
const memberParams = z.object({ id: uuidSchema, userId: uuidSchema })
const all = <T>(items: T[]) => ({ page: 1, limit: items.length, total: items.length, pages: 1 })

export const chatRouter = Router()

chatRouter.use(authenticate, requirePermission(PERMISSION.CHAT_USE))

/** Unread messages across rooms not archived — the badge in the menu. */
chatRouter.get('/unread', async (req, res, next) => {
  try {
    return sendItem(res, { count: await chat.totalUnread(req.user!.id) })
  } catch (err) {
    next(err)
  }
})

chatRouter.get(
  '/people',
  validate(z.object({ search: z.string().trim().max(80).optional() }), 'query'),
  async (req, res, next) => {
    try {
      const { search } = validatedQuery<{ search?: string }>(req)
      const items = await chat.people(req.user!.id, search)
      return sendList(res, items, all(items))
    } catch (err) {
      next(err)
    }
  }
)

chatRouter.get('/saved', async (req, res, next) => {
  try {
    const items = await chat.listSaved(req.user!.id)
    return sendList(res, items, all(items))
  } catch (err) {
    next(err)
  }
})

chatRouter.get(
  '/rooms',
  validate(z.object({
    filter: z.enum(['all', 'direct', 'group', 'channel', 'archived']).default('all'),
    search: z.string().trim().max(80).optional()
  }), 'query'),
  async (req, res, next) => {
    try {
      const query = validatedQuery<{ filter: chat.RoomFilter, search?: string }>(req)
      const items = await chat.listRooms(req.user!.id, query.filter, query.search)
      return sendList(res, items, all(items))
    } catch (err) {
      next(err)
    }
  }
)

chatRouter.post(
  '/rooms',
  validate(z.object({
    kind: z.enum(['GROUP', 'CHANNEL']),
    name: z.string().trim().min(1).max(120),
    description: z.string().trim().max(1000).optional().nullable(),
    memberIds: z.array(uuidSchema).max(500).default([])
  })),
  async (req, res, next) => {
    try {
      const room = await chat.createRoom(req.body, req.user!.id)
      return sendItem(res, await chat.roomDetail(room.id, req.user!.id), 201)
    } catch (err) {
      next(err)
    }
  }
)

/** Open (or make) the direct chat with one person. */
chatRouter.post(
  '/direct',
  validate(z.object({ userId: uuidSchema })),
  async (req, res, next) => {
    try {
      const room = await chat.openDirect(req.user!.id, req.body.userId)
      return sendItem(res, await chat.roomDetail(room.id, req.user!.id))
    } catch (err) {
      next(err)
    }
  }
)

chatRouter.get('/rooms/:id', validate(roomParams, 'params'), async (req, res, next) => {
  try {
    return sendItem(res, await chat.roomDetail(req.params.id as string, req.user!.id))
  } catch (err) {
    next(err)
  }
})

chatRouter.patch(
  '/rooms/:id',
  validate(roomParams, 'params'),
  validate(z.object({
    name: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().max(1000).optional().nullable()
  })),
  async (req, res, next) => {
    try {
      await chat.updateRoom(req.params.id as string, req.user!.id, req.body)
      return sendItem(res, await chat.roomDetail(req.params.id as string, req.user!.id))
    } catch (err) {
      next(err)
    }
  }
)

chatRouter.delete('/rooms/:id', validate(roomParams, 'params'), async (req, res, next) => {
  try {
    await chat.deleteRoom(req.params.id as string, req.user!.id)
    return sendNoContent(res)
  } catch (err) {
    next(err)
  }
})

chatRouter.post(
  '/rooms/:id/members',
  validate(roomParams, 'params'),
  validate(z.object({ userIds: z.array(uuidSchema).min(1).max(500) })),
  async (req, res, next) => {
    try {
      await chat.addMembers(req.params.id as string, req.user!.id, req.body.userIds)
      return sendItem(res, await chat.roomDetail(req.params.id as string, req.user!.id))
    } catch (err) {
      next(err)
    }
  }
)

/** Remove someone, or `userId` = yourself to leave. */
chatRouter.delete('/rooms/:id/members/:userId', validate(memberParams, 'params'), async (req, res, next) => {
  try {
    await chat.removeMember(req.params.id as string, req.user!.id, req.params.userId as string)
    return sendNoContent(res)
  } catch (err) {
    next(err)
  }
})

chatRouter.patch(
  '/rooms/:id/members/:userId',
  validate(memberParams, 'params'),
  validate(z.object({ role: z.enum(['ADMIN', 'MEMBER']) })),
  async (req, res, next) => {
    try {
      await chat.setRole(req.params.id as string, req.user!.id, req.params.userId as string, req.body.role)
      return sendItem(res, await chat.roomDetail(req.params.id as string, req.user!.id))
    } catch (err) {
      next(err)
    }
  }
)

chatRouter.post('/rooms/:id/archive', validate(roomParams, 'params'), async (req, res, next) => {
  try {
    await chat.setArchived(req.params.id as string, req.user!.id, true)
    return sendNoContent(res)
  } catch (err) {
    next(err)
  }
})

chatRouter.post('/rooms/:id/unarchive', validate(roomParams, 'params'), async (req, res, next) => {
  try {
    await chat.setArchived(req.params.id as string, req.user!.id, false)
    return sendNoContent(res)
  } catch (err) {
    next(err)
  }
})

chatRouter.post('/rooms/:id/read', validate(roomParams, 'params'), async (req, res, next) => {
  try {
    await chat.markRead(req.params.id as string, req.user!.id)
    return sendNoContent(res)
  } catch (err) {
    next(err)
  }
})

const instant = z.string().refine(value => !Number.isNaN(Date.parse(value)), { error: () => t('common.validation.invalidDate') })

chatRouter.get(
  '/rooms/:id/messages',
  validate(roomParams, 'params'),
  validate(z.object({
    before: instant.optional(),
    after: instant.optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50)
  }), 'query'),
  async (req, res, next) => {
    try {
      const query = validatedQuery<{ before?: string, after?: string, limit: number }>(req)
      return sendItem(res, await chat.listMessages(req.params.id as string, req.user!.id, query))
    } catch (err) {
      next(err)
    }
  }
)

const sendSchema = z.object({
  body: z.string().max(8000).default(''),
  replyToId: uuidSchema.optional().nullable()
    .or(z.literal('').transform(() => null))
})

/** JSON, or multipart with one `file` next to `body`. */
chatRouter.post(
  '/rooms/:id/messages',
  validate(roomParams, 'params'),
  upload.single('file'),
  validate(sendSchema),
  async (req, res, next) => {
    try {
      const file = req.file
      if (file && !(await isAllowedUpload(file.mimetype, file.originalname))) {
        throw badRequest(t('projects.files.typeNotAllowed', { type: file.mimetype }))
      }
      const message = await chat.sendMessage(
        req.params.id as string,
        req.user!.id,
        req.body,
        file ? { buffer: file.buffer, originalName: file.originalname, mimeType: file.mimetype } : undefined
      )
      return sendItem(res, message, 201)
    } catch (err) {
      next(err)
    }
  }
)

chatRouter.patch(
  '/messages/:id',
  validate(roomParams, 'params'),
  validate(z.object({ body: z.string().max(8000) })),
  async (req, res, next) => {
    try {
      return sendItem(res, await chat.editMessage(req.params.id as string, req.user!.id, req.body.body))
    } catch (err) {
      next(err)
    }
  }
)

chatRouter.delete('/messages/:id', validate(roomParams, 'params'), async (req, res, next) => {
  try {
    await chat.deleteMessage(req.params.id as string, req.user!.id)
    return sendNoContent(res)
  } catch (err) {
    next(err)
  }
})

chatRouter.post('/messages/:id/save', validate(roomParams, 'params'), async (req, res, next) => {
  try {
    await chat.setSaved(req.params.id as string, req.user!.id, true)
    return sendNoContent(res)
  } catch (err) {
    next(err)
  }
})

chatRouter.delete('/messages/:id/save', validate(roomParams, 'params'), async (req, res, next) => {
  try {
    await chat.setSaved(req.params.id as string, req.user!.id, false)
    return sendNoContent(res)
  } catch (err) {
    next(err)
  }
})
