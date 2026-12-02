import { Prisma, type ChatKind, type ChatMemberRole } from '@prisma/client'
import { prisma } from '../../lib/prisma'
import { badRequest, forbidden, notFound } from '../../lib/errors'
import { bufferStream, storage } from '../../lib/storage'
import { t } from '../../i18n'

/**
 * The studio chat — the old system's «Chat rooms»: direct messages between
 * two people, groups where everyone writes, and channels where only admins
 * write. Per person: unread counts, an archive (a new message brings a room
 * back), and saved messages.
 *
 * There is no socket server in this stack; the page asks for what is new
 * every few seconds (`after`), which is plenty for a studio-sized team.
 *
 * Everything is scoped by membership: a room you are not in answers like one
 * that does not exist.
 */

type Db = Prisma.TransactionClient | typeof prisma

const PERSON = { id: true, firstName: true, lastName: true, avatarUrl: true } as const

/** Staff who can be written to: active, not deleted, not a client account. */
const STAFF: Prisma.UserWhereInput = { isActive: true, deletedAt: null, role: { not: 'CLIENT' } }

export async function memberOf(roomId: string, userId: string, db: Db = prisma) {
  const member = await db.chatMember.findUnique({
    where: { roomId_userId: { roomId, userId } },
    include: { room: true }
  })
  if (!member) throw notFound('Chat')
  return member
}

const canModerate = (role: ChatMemberRole) => role === 'OWNER' || role === 'ADMIN'

/* ------------------------------------------------------------------ rooms */

export type RoomFilter = 'all' | 'direct' | 'group' | 'channel' | 'archived'

/** Unread messages per room for one person: newer than their last read, not their own. */
async function unreadByRoom(userId: string, roomIds?: string[]) {
  const rows = await prisma.$queryRaw<Array<{ roomId: string, count: bigint }>>`
    SELECT m."roomId", count(*)::bigint AS count
    FROM "chat_messages" m
    JOIN "chat_members" cm ON cm."roomId" = m."roomId" AND cm."userId" = ${userId}::uuid
    WHERE m."createdAt" > cm."lastReadAt"
      AND m."deletedAt" IS NULL
      AND (m."authorId" IS NULL OR m."authorId" <> ${userId}::uuid)
      ${roomIds ? Prisma.sql`AND m."roomId" = ANY(${roomIds}::uuid[])` : Prisma.empty}
    GROUP BY m."roomId"`
  return new Map(rows.map(row => [row.roomId, Number(row.count)]))
}

export async function totalUnread(userId: string) {
  const [byRoom, archived] = await Promise.all([
    unreadByRoom(userId),
    prisma.chatMember.findMany({ where: { userId, archivedAt: { not: null } }, select: { roomId: true } })
  ])
  const hidden = new Set(archived.map(row => row.roomId))
  let total = 0
  for (const [roomId, count] of byRoom) if (!hidden.has(roomId)) total += count
  return total
}

function preview(message: { body: string, fileName: string | null, deletedAt: Date | null } | undefined) {
  if (!message) return null
  if (message.deletedAt) return { text: '', deleted: true, file: false }
  return { text: message.body.slice(0, 140), deleted: false, file: Boolean(message.fileName) }
}

export async function listRooms(userId: string, filter: RoomFilter, search?: string) {
  const where: Prisma.ChatRoomWhereInput = {
    members: {
      some: {
        userId,
        archivedAt: filter === 'archived' ? { not: null } : null
      }
    }
  }
  if (filter === 'direct') where.kind = 'DIRECT'
  if (filter === 'group') where.kind = 'GROUP'
  if (filter === 'channel') where.kind = 'CHANNEL'
  if (search) {
    where.OR = [
      { name: { contains: search, mode: 'insensitive' } },
      { kind: 'DIRECT', members: { some: { userId: { not: userId }, user: { OR: [
        { firstName: { contains: search, mode: 'insensitive' } },
        { lastName: { contains: search, mode: 'insensitive' } }
      ] } } } }
    ]
  }

  const rooms = await prisma.chatRoom.findMany({
    where,
    include: {
      members: { include: { user: { select: PERSON } } },
      messages: {
        orderBy: { createdAt: 'desc' },
        take: 1,
        select: { body: true, fileName: true, deletedAt: true, createdAt: true, author: { select: { id: true, firstName: true } } }
      },
      _count: { select: { members: true } }
    },
    orderBy: { lastMessageAt: 'desc' },
    take: 200
  })
  const unread = await unreadByRoom(userId, rooms.map(room => room.id))

  return rooms.map(room => {
    const me = room.members.find(member => member.userId === userId)!
    const other = room.kind === 'DIRECT' ? room.members.find(member => member.userId !== userId)?.user ?? null : null
    const last = room.messages[0]
    return {
      id: room.id,
      kind: room.kind,
      name: room.kind === 'DIRECT' ? (other ? other.firstName + ' ' + other.lastName : t('team.chat.formerColleague')) : room.name,
      other,
      description: room.description,
      memberCount: room._count.members,
      myRole: me.role,
      canWrite: room.kind !== 'CHANNEL' || canModerate(me.role),
      archived: me.archivedAt !== null,
      lastMessageAt: room.lastMessageAt,
      lastMessage: last
        ? { ...preview(last)!, at: last.createdAt, author: last.author ? { id: last.author.id, firstName: last.author.firstName } : null }
        : null,
      unread: unread.get(room.id) ?? 0
    }
  })
}

export async function roomDetail(roomId: string, userId: string) {
  const me = await memberOf(roomId, userId)
  const room = await prisma.chatRoom.findUnique({
    where: { id: roomId },
    include: {
      members: {
        include: { user: { select: { ...PERSON, employee: { select: { position: true } } } } },
        orderBy: [{ role: 'asc' }, { joinedAt: 'asc' }]
      }
    }
  })
  if (!room) throw notFound('Chat')
  const other = room.kind === 'DIRECT' ? room.members.find(member => member.userId !== userId)?.user ?? null : null
  return {
    id: room.id,
    kind: room.kind,
    name: room.kind === 'DIRECT' ? (other ? other.firstName + ' ' + other.lastName : t('team.chat.formerColleague')) : room.name,
    description: room.description,
    myRole: me.role,
    canWrite: room.kind !== 'CHANNEL' || canModerate(me.role),
    canModerate: room.kind !== 'DIRECT' && canModerate(me.role),
    archived: me.archivedAt !== null,
    members: room.members.map(member => ({
      userId: member.userId,
      role: member.role,
      firstName: member.user.firstName,
      lastName: member.user.lastName,
      avatarUrl: member.user.avatarUrl,
      position: member.user.employee?.position ?? null
    }))
  }
}

async function assertStaff(userIds: string[]) {
  if (userIds.length === 0) return
  const found = await prisma.user.count({ where: { id: { in: userIds }, ...STAFF } })
  if (found !== new Set(userIds).size) throw badRequest(t('team.chat.unknownPeople'))
}

export async function createRoom(input: { kind: 'GROUP' | 'CHANNEL', name: string, description?: string | null, memberIds: string[] }, userId: string) {
  const others = [...new Set(input.memberIds)].filter(id => id !== userId)
  await assertStaff(others)
  return prisma.chatRoom.create({
    data: {
      kind: input.kind,
      name: input.name.trim(),
      description: input.description?.trim() || null,
      createdById: userId,
      members: {
        create: [
          { userId, role: 'OWNER' },
          ...others.map(id => ({ userId: id, role: 'MEMBER' as const }))
        ]
      }
    },
    select: { id: true }
  })
}

/** The one room two people share, made the first time either opens it. */
export async function openDirect(userId: string, otherId: string) {
  if (userId === otherId) throw badRequest(t('team.chat.notYourself'))
  await assertStaff([otherId])
  const directKey = [userId, otherId].sort().join(':')
  const existing = await prisma.chatRoom.findUnique({ where: { directKey }, select: { id: true } })
  if (existing) {
    // Opening it again takes it out of one's own archive.
    await prisma.chatMember.updateMany({ where: { roomId: existing.id, userId }, data: { archivedAt: null } })
    return existing
  }
  try {
    return await prisma.chatRoom.create({
      data: {
        kind: 'DIRECT',
        directKey,
        createdById: userId,
        members: { create: [{ userId, role: 'MEMBER' }, { userId: otherId, role: 'MEMBER' }] }
      },
      select: { id: true }
    })
  } catch (err) {
    // Both opened it at the same moment: the other request made it.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      return prisma.chatRoom.findUniqueOrThrow({ where: { directKey }, select: { id: true } })
    }
    throw err
  }
}

export async function updateRoom(roomId: string, userId: string, input: { name?: string, description?: string | null }) {
  const me = await memberOf(roomId, userId)
  if (me.room.kind === 'DIRECT' || !canModerate(me.role)) throw forbidden()
  return prisma.chatRoom.update({
    where: { id: roomId },
    data: {
      ...(input.name !== undefined ? { name: input.name.trim() } : {}),
      ...(input.description !== undefined ? { description: input.description?.trim() || null } : {})
    },
    select: { id: true }
  })
}

export async function addMembers(roomId: string, userId: string, userIds: string[]) {
  const me = await memberOf(roomId, userId)
  if (me.room.kind === 'DIRECT' || !canModerate(me.role)) throw forbidden()
  const ids = [...new Set(userIds)]
  await assertStaff(ids)
  await prisma.chatMember.createMany({
    data: ids.map(id => ({ roomId, userId: id, role: 'MEMBER' as const })),
    skipDuplicates: true
  })
}

/**
 * Take someone out, or leave yourself. An owner who leaves hands the room to
 * the longest-standing admin (or member); the last one out deletes it.
 */
export async function removeMember(roomId: string, userId: string, targetId: string) {
  const me = await memberOf(roomId, userId)
  if (me.room.kind === 'DIRECT') throw badRequest(t('team.chat.directLeave'))
  const leaving = targetId === userId
  if (!leaving) {
    if (!canModerate(me.role)) throw forbidden()
    const target = await memberOf(roomId, targetId)
    if (target.role === 'OWNER') throw badRequest(t('team.chat.ownerStays'))
  }
  await prisma.$transaction(async tx => {
    await tx.chatMember.delete({ where: { roomId_userId: { roomId, userId: targetId } } })
    if (leaving && me.role === 'OWNER') {
      const heir = await tx.chatMember.findFirst({ where: { roomId }, orderBy: [{ role: 'asc' }, { joinedAt: 'asc' }] })
      if (!heir) {
        await tx.chatRoom.delete({ where: { id: roomId } })
        return
      }
      await tx.chatMember.update({ where: { roomId_userId: { roomId, userId: heir.userId } }, data: { role: 'OWNER' } })
    }
  })
}

export async function setRole(roomId: string, userId: string, targetId: string, role: 'ADMIN' | 'MEMBER') {
  const me = await memberOf(roomId, userId)
  if (me.room.kind === 'DIRECT' || me.role !== 'OWNER') throw forbidden()
  if (targetId === userId) throw badRequest(t('team.chat.ownerStays'))
  await memberOf(roomId, targetId)
  await prisma.chatMember.update({ where: { roomId_userId: { roomId, userId: targetId } }, data: { role } })
}

export async function deleteRoom(roomId: string, userId: string) {
  const me = await memberOf(roomId, userId)
  if (me.room.kind === 'DIRECT' || me.role !== 'OWNER') throw forbidden()
  const files = await prisma.chatMessage.findMany({ where: { roomId, fileUrl: { not: null } }, select: { fileUrl: true } })
  await prisma.chatRoom.delete({ where: { id: roomId } })
  for (const file of files) await removeBlob(file.fileUrl)
}

export async function setArchived(roomId: string, userId: string, archived: boolean) {
  await memberOf(roomId, userId)
  await prisma.chatMember.update({
    where: { roomId_userId: { roomId, userId } },
    data: { archivedAt: archived ? new Date() : null }
  })
}

export async function markRead(roomId: string, userId: string) {
  await memberOf(roomId, userId)
  await prisma.chatMember.update({ where: { roomId_userId: { roomId, userId } }, data: { lastReadAt: new Date() } })
}

/* --------------------------------------------------------------- messages */

const MESSAGE_SELECT = {
  id: true, roomId: true, body: true, createdAt: true, editedAt: true, deletedAt: true,
  fileUrl: true, fileName: true, fileSize: true, mimeType: true,
  author: { select: PERSON },
  replyTo: { select: { id: true, body: true, deletedAt: true, fileName: true, author: { select: { id: true, firstName: true, lastName: true } } } }
} satisfies Prisma.ChatMessageSelect

type MessageRow = Prisma.ChatMessageGetPayload<{ select: typeof MESSAGE_SELECT }>

/** What the client gets: a deleted message keeps its place but not its words or file. */
function shape(message: MessageRow, saved: Set<string>) {
  const gone = message.deletedAt !== null
  return {
    id: message.id,
    roomId: message.roomId,
    body: gone ? '' : message.body,
    deleted: gone,
    createdAt: message.createdAt,
    editedAt: message.editedAt,
    author: message.author,
    file: !gone && message.fileUrl
      ? { url: message.fileUrl, name: message.fileName, size: message.fileSize === null ? null : Number(message.fileSize), mimeType: message.mimeType }
      : null,
    replyTo: message.replyTo
      ? {
        id: message.replyTo.id,
        body: message.replyTo.deletedAt ? '' : message.replyTo.body.slice(0, 200),
        deleted: message.replyTo.deletedAt !== null,
        file: !message.replyTo.deletedAt && Boolean(message.replyTo.fileName),
        author: message.replyTo.author
      }
      : null,
    saved: saved.has(message.id)
  }
}

async function savedAmong(userId: string, ids: string[]) {
  if (ids.length === 0) return new Set<string>()
  const rows = await prisma.chatSaved.findMany({ where: { userId, messageId: { in: ids } }, select: { messageId: true } })
  return new Set(rows.map(row => row.messageId))
}

/**
 * A page of a room, oldest first. `before` pages back through history;
 * `after` is the poll for what arrived since the last message on screen.
 */
export async function listMessages(roomId: string, userId: string, query: { before?: string, after?: string, limit: number }) {
  const me = await memberOf(roomId, userId)
  const where: Prisma.ChatMessageWhereInput = { roomId }
  if (query.after) where.createdAt = { gt: new Date(query.after) }
  else if (query.before) where.createdAt = { lt: new Date(query.before) }

  const rows = await prisma.chatMessage.findMany({
    where,
    select: MESSAGE_SELECT,
    orderBy: { createdAt: query.after ? 'asc' : 'desc' },
    take: query.limit
  })
  const ordered = query.after ? rows : rows.reverse()
  const saved = await savedAmong(userId, ordered.map(row => row.id))
  return {
    items: ordered.map(row => shape(row, saved)),
    hasMore: !query.after && rows.length === query.limit,
    lastReadAt: me.lastReadAt,
    // Edits and deletions since the poll began, so other screens catch up.
    changed: query.after
      ? (await prisma.chatMessage.findMany({
        where: { roomId, createdAt: { lte: new Date(query.after) }, OR: [{ editedAt: { gt: new Date(query.after) } }, { deletedAt: { gt: new Date(query.after) } }] },
        select: MESSAGE_SELECT,
        take: 50
      })).map(row => shape(row, saved))
      : []
  }
}

export interface IncomingChatFile {
  buffer: Buffer
  originalName: string
  mimeType: string
}

export async function sendMessage(
  roomId: string,
  userId: string,
  input: { body: string, replyToId?: string | null },
  file?: IncomingChatFile
) {
  const me = await memberOf(roomId, userId)
  if (me.room.kind === 'CHANNEL' && !canModerate(me.role)) throw badRequest(t('team.chat.channelReadOnly'))
  const body = input.body.trim()
  if (!body && !file) throw badRequest(t('team.chat.empty'))
  if (input.replyToId) {
    const target = await prisma.chatMessage.findFirst({ where: { id: input.replyToId, roomId }, select: { id: true } })
    if (!target) throw badRequest(t('team.chat.replyMissing'))
  }

  const stored = file
    ? await storage.save({
      stream: bufferStream(file.buffer),
      originalName: file.originalName,
      mimeType: file.mimeType,
      prefix: 'chat/' + roomId
    })
    : null

  try {
    const message = await prisma.$transaction(async tx => {
      const created = await tx.chatMessage.create({
        data: {
          roomId,
          authorId: userId,
          body,
          replyToId: input.replyToId ?? null,
          ...(stored
            ? { fileUrl: stored.url, fileName: file!.originalName, fileSize: BigInt(stored.size), mimeType: stored.mimeType }
            : {})
        },
        select: MESSAGE_SELECT
      })
      await tx.chatRoom.update({ where: { id: roomId }, data: { lastMessageAt: created.createdAt } })
      // A new message brings the room back for everyone who archived it.
      await tx.chatMember.updateMany({ where: { roomId, archivedAt: { not: null } }, data: { archivedAt: null } })
      // Writing means having read everything up to it.
      await tx.chatMember.update({ where: { roomId_userId: { roomId, userId } }, data: { lastReadAt: created.createdAt } })
      return created
    })
    return shape(message, new Set())
  } catch (err) {
    if (stored) await storage.remove(stored.key)
    throw err
  }
}

export async function editMessage(messageId: string, userId: string, body: string) {
  const message = await prisma.chatMessage.findUnique({ where: { id: messageId }, select: { roomId: true, authorId: true, deletedAt: true, fileUrl: true } })
  if (!message || message.deletedAt) throw notFound('Message')
  await memberOf(message.roomId, userId)
  if (message.authorId !== userId) throw forbidden()
  if (!body.trim() && !message.fileUrl) throw badRequest(t('team.chat.empty'))
  const updated = await prisma.chatMessage.update({
    where: { id: messageId },
    data: { body: body.trim(), editedAt: new Date() },
    select: MESSAGE_SELECT
  })
  return shape(updated, await savedAmong(userId, [messageId]))
}

/** The author, or a room admin, removes a message; its file goes with it. */
export async function deleteMessage(messageId: string, userId: string) {
  const message = await prisma.chatMessage.findUnique({ where: { id: messageId }, select: { roomId: true, authorId: true, deletedAt: true, fileUrl: true } })
  if (!message || message.deletedAt) throw notFound('Message')
  const me = await memberOf(message.roomId, userId)
  if (message.authorId !== userId && !(me.room.kind !== 'DIRECT' && canModerate(me.role))) throw forbidden()
  await prisma.chatMessage.update({
    where: { id: messageId },
    data: { deletedAt: new Date(), fileUrl: null, fileName: null, fileSize: null, mimeType: null }
  })
  await removeBlob(message.fileUrl)
}

async function removeBlob(url: string | null) {
  if (!url?.startsWith('/uploads/')) return
  await storage.remove(url.slice('/uploads/'.length)).catch(() => undefined)
}

/* ------------------------------------------------------------------ saved */

export async function setSaved(messageId: string, userId: string, saved: boolean) {
  const message = await prisma.chatMessage.findUnique({ where: { id: messageId }, select: { roomId: true, deletedAt: true } })
  if (!message || message.deletedAt) throw notFound('Message')
  await memberOf(message.roomId, userId)
  if (saved) {
    await prisma.chatSaved.upsert({
      where: { userId_messageId: { userId, messageId } },
      create: { userId, messageId },
      update: {}
    })
  } else {
    await prisma.chatSaved.deleteMany({ where: { userId, messageId } })
  }
}

export async function listSaved(userId: string) {
  const rows = await prisma.chatSaved.findMany({
    // Still a member and the message still there: anything else is gone for them.
    where: { userId, message: { deletedAt: null, room: { members: { some: { userId } } } } },
    include: { message: { select: { ...MESSAGE_SELECT, room: { select: { id: true, kind: true, name: true } } } } },
    orderBy: { createdAt: 'desc' },
    take: 200
  })
  const saved = new Set(rows.map(row => row.messageId))
  return rows.map(row => ({ ...shape(row.message, saved), room: row.message.room, savedAt: row.createdAt }))
}

/* ----------------------------------------------------------------- people */

/** Who can be written to, for the «Новый чат» picker. */
export async function people(userId: string, search?: string) {
  const users = await prisma.user.findMany({
    where: {
      ...STAFF,
      id: { not: userId },
      ...(search
        ? { OR: [{ firstName: { contains: search, mode: 'insensitive' } }, { lastName: { contains: search, mode: 'insensitive' } }] }
        : {})
    },
    select: { ...PERSON, employee: { select: { position: true } } },
    orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
    take: 300
  })
  return users.map(user => ({
    id: user.id, firstName: user.firstName, lastName: user.lastName,
    avatarUrl: user.avatarUrl, position: user.employee?.position ?? null
  }))
}

export type { ChatKind }
