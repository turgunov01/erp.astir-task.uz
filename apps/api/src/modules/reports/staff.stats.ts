import { prisma } from '../../lib/prisma'
import { instantAt, dayValue, dayKey, daysInRange, localParts } from '../../lib/studio-time'
import { isWorkingDay, workSchedule } from '../attendance/attendance.schedule'

/**
 * Two views of the team the old system had and the new one lacked:
 *
 * - the day («Kunlik statistika»): who came, who did not, who left, who is
 *   still in, who uploaded work and who did not;
 * - the rating («Rayting»): over a period, tasks accepted and on time, work
 *   uploaded, days present and lateness, ranked by a transparent score.
 *
 * "Uploaded work" counts versions (the review pipeline) and files attached
 * anywhere in the app, by the person who uploaded them.
 */

const ACCEPTED = ['DONE', 'APPROVED']

function addDays(date: string, days: number) {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number]
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

/** Everyone currently working, for both views. */
function staff() {
  return prisma.employee.findMany({
    where: { deletedAt: null, status: { not: 'INACTIVE' }, user: { isActive: true, role: { not: 'CLIENT' } } },
    select: { id: true, userId: true, position: true, user: { select: { firstName: true, lastName: true, avatarUrl: true } } },
    orderBy: [{ user: { lastName: 'asc' } }, { user: { firstName: 'asc' } }]
  })
}

/** Uploads per user between two instants: versions and attached files. */
async function uploadsBetween(from: Date, to: Date) {
  const [versions, documents] = await Promise.all([
    prisma.version.groupBy({
      by: ['uploadedById'],
      where: { createdAt: { gte: from, lt: to }, uploadedById: { not: null } },
      _count: { _all: true }
    }),
    prisma.document.groupBy({
      by: ['uploadedById'],
      where: { createdAt: { gte: from, lt: to }, uploadedById: { not: null } },
      _count: { _all: true }
    })
  ])
  const byUser = new Map<string, number>()
  for (const row of [...versions, ...documents]) {
    if (!row.uploadedById) continue
    byUser.set(row.uploadedById, (byUser.get(row.uploadedById) ?? 0) + row._count._all)
  }
  return byUser
}

/**
 * Tasks accepted (moved to DONE or APPROVED) between two instants, per
 * assignee, and how many of them by their deadline. A task accepted twice
 * counts once, at its first acceptance.
 */
async function acceptedBetween(from: Date, to: Date) {
  const moves = await prisma.activityLog.findMany({
    where: {
      action: 'task.status_changed',
      entityType: 'Task',
      createdAt: { gte: from, lt: to },
      OR: ACCEPTED.map(status => ({ metadata: { path: ['to'], equals: status } }))
    },
    select: { entityId: true, createdAt: true },
    orderBy: { createdAt: 'asc' }
  })
  const firstAt = new Map<string, Date>()
  for (const move of moves) if (!firstAt.has(move.entityId)) firstAt.set(move.entityId, move.createdAt)
  const tasks = await prisma.task.findMany({
    where: { id: { in: [...firstAt.keys()] }, deletedAt: null, assigneeId: { not: null } },
    select: { id: true, assigneeId: true, deadline: true }
  })
  const byUser = new Map<string, { accepted: number, onTime: number }>()
  for (const task of tasks) {
    const at = firstAt.get(task.id)!
    const row = byUser.get(task.assigneeId!) ?? { accepted: 0, onTime: 0 }
    row.accepted += 1
    if (!task.deadline || at <= task.deadline) row.onTime += 1
    byUser.set(task.assigneeId!, row)
  }
  return byUser
}

export interface DayPerson {
  employeeId: string
  name: string
  position: string
  avatarUrl: string | null
  checkInAt: string | null
  checkOutAt: string | null
  lateMinutes: number
  uploads: number
}

/** One studio day, studio-local date. */
export async function daySummary(date: string) {
  const schedule = await workSchedule()
  const from = instantAt(date, 0, schedule.timezone)
  const to = instantAt(addDays(date, 1), 0, schedule.timezone)
  const today = localParts(new Date(), schedule.timezone).date

  const [people, days, uploads, accepted] = await Promise.all([
    staff(),
    prisma.attendanceDay.findMany({
      where: { date: dayValue(date) },
      select: { employeeId: true, checkInAt: true, checkOutAt: true, lateMinutes: true }
    }),
    uploadsBetween(from, to),
    acceptedBetween(from, to)
  ])
  const dayOf = new Map(days.map(day => [day.employeeId, day]))

  const rows: DayPerson[] = people.map(person => {
    const day = dayOf.get(person.id)
    return {
      employeeId: person.id,
      name: person.user.firstName + ' ' + person.user.lastName,
      position: person.position,
      avatarUrl: person.user.avatarUrl,
      checkInAt: day?.checkInAt?.toISOString() ?? null,
      checkOutAt: day?.checkOutAt?.toISOString() ?? null,
      lateMinutes: day?.lateMinutes ?? 0,
      uploads: uploads.get(person.userId) ?? 0
    }
  })
  const acceptedCount = [...people].reduce((sum, person) => sum + (accepted.get(person.userId)?.accepted ?? 0), 0)

  const came = rows.filter(row => row.checkInAt)
  return {
    date,
    timezone: schedule.timezone,
    isToday: date === today,
    isFuture: date > today,
    isWorkingDay: isWorkingDay(date, schedule),
    total: rows.length,
    acceptedTasks: acceptedCount,
    groups: {
      came,
      absent: rows.filter(row => !row.checkInAt),
      late: came.filter(row => row.lateMinutes > 0),
      left: came.filter(row => row.checkOutAt),
      stillIn: came.filter(row => !row.checkOutAt),
      uploaded: rows.filter(row => row.uploads > 0),
      notUploaded: rows.filter(row => row.uploads === 0)
    }
  }
}

export interface RatingRow {
  employeeId: string
  name: string
  position: string
  avatarUrl: string | null
  accepted: number
  onTime: number
  uploads: number
  daysPresent: number
  workingDays: number
  lateCount: number
  lateMinutes: number
  workedMinutes: number
  score: number
  rank: number
}

/**
 * The score, spelled out so nobody has to guess what ranks them:
 * 3 per accepted task, +2 more if it was on time, 1 per upload,
 * 1 per day present, −1 per late arrival.
 */
export const SCORE = { accepted: 3, onTime: 2, upload: 1, dayPresent: 1, late: -1 } as const

export async function rating(fromDate: string, toDate: string) {
  const schedule = await workSchedule()
  const from = instantAt(fromDate, 0, schedule.timezone)
  const to = instantAt(addDays(toDate, 1), 0, schedule.timezone)
  const today = localParts(new Date(), schedule.timezone).date
  const lastCounted = toDate < today ? toDate : today
  const workingDays = fromDate <= lastCounted
    ? daysInRange(fromDate, lastCounted).filter(date => isWorkingDay(date, schedule)).length
    : 0

  const [people, attendance, uploads, accepted] = await Promise.all([
    staff(),
    prisma.attendanceDay.groupBy({
      by: ['employeeId'],
      where: { date: { gte: dayValue(fromDate), lte: dayValue(toDate) }, checkInAt: { not: null } },
      _count: { _all: true },
      _sum: { workedMinutes: true, lateMinutes: true }
    }),
    uploadsBetween(from, to),
    acceptedBetween(from, to)
  ])
  const lateDays = await prisma.attendanceDay.groupBy({
    by: ['employeeId'],
    where: { date: { gte: dayValue(fromDate), lte: dayValue(toDate) }, lateMinutes: { gt: 0 } },
    _count: { _all: true }
  })
  const present = new Map(attendance.map(row => [row.employeeId, row]))
  const late = new Map(lateDays.map(row => [row.employeeId, row._count._all]))

  const rows = people.map(person => {
    const days = present.get(person.id)
    const done = accepted.get(person.userId) ?? { accepted: 0, onTime: 0 }
    const row = {
      employeeId: person.id,
      name: person.user.firstName + ' ' + person.user.lastName,
      position: person.position,
      avatarUrl: person.user.avatarUrl,
      accepted: done.accepted,
      onTime: done.onTime,
      uploads: uploads.get(person.userId) ?? 0,
      daysPresent: days?._count._all ?? 0,
      workingDays,
      lateCount: late.get(person.id) ?? 0,
      lateMinutes: days?._sum.lateMinutes ?? 0,
      workedMinutes: days?._sum.workedMinutes ?? 0,
      score: 0,
      rank: 0
    }
    row.score = row.accepted * SCORE.accepted + row.onTime * SCORE.onTime + row.uploads * SCORE.upload +
      row.daysPresent * SCORE.dayPresent + row.lateCount * SCORE.late
    return row
  }).sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'ru'))

  // Equal scores share a place.
  rows.forEach((row, index) => {
    row.rank = index > 0 && rows[index - 1]!.score === row.score ? rows[index - 1]!.rank : index + 1
  })

  return { from: fromDate, to: toDate, workingDays, score: SCORE, rows: rows satisfies RatingRow[] }
}

export { dayKey }
