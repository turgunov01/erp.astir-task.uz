import type { Prisma } from '@prisma/client'
import { TASK_ACCEPTED_STATUSES, type TaskStatus } from '@astir/types'
import { prisma } from '../../lib/prisma'
import { studioSettings } from '../../lib/settings'
import { localParts } from '../../lib/studio-time'
import { recordActivity } from '../../lib/activity'
import { badRequest, forbidden, notFound } from '../../lib/errors'
import { t } from '../../i18n'
import { recalcProject } from '../production/rollup'
import { isWorkingDay, workSchedule, type WorkSchedule } from '../attendance/attendance.schedule'

/**
 * Extra days on a deadline («Bonus kun» in the old system).
 *
 * Every employee has a monthly allowance of working days (Settings → work
 * schedule, 4 by default) to push their own task's deadline. Taking them is
 * immediate — no request to approve — and recorded. The person's later open
 * tasks can move along by the same span, so one late piece does not leave
 * the rest of their queue overdue. A manager may move anyone's deadline the
 * same way without spending that person's allowance.
 */

const DAY_MS = 24 * 60 * 60 * 1000
const FINISHED: ReadonlySet<string> = new Set(TASK_ACCEPTED_STATUSES)

/** The allowance month in studio time, YYYY-MM. */
async function currentPeriod(now = new Date()) {
  const schedule = await workSchedule()
  return localParts(now, schedule.timezone).date.slice(0, 7)
}

/** yyyy-mm-dd plus n calendar days. */
function addDays(date: string, days: number) {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number]
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

/**
 * How many calendar days cover `workingDays` working days after `from`
 * (studio-local date). A week with no working days configured counts every day.
 */
export function calendarSpan(from: string, workingDays: number, schedule: WorkSchedule) {
  if (schedule.weekdays.length === 0) return workingDays
  let span = 0
  let counted = 0
  while (counted < workingDays && span < 366) {
    span += 1
    if (isWorkingDay(addDays(from, span), schedule)) counted += 1
  }
  return span
}

export interface Allowance {
  period: string
  limit: number
  used: number
  remaining: number
}

export async function allowanceFor(userId: string, period?: string, db: Prisma.TransactionClient | typeof prisma = prisma): Promise<Allowance> {
  const month = period ?? await currentPeriod()
  const settings = await studioSettings()
  const used = await db.taskExtension.aggregate({
    where: { userId, period: month, granted: false },
    _sum: { days: true }
  })
  const spent = used._sum.days ?? 0
  return { period: month, limit: settings.extensionDaysPerMonth, used: spent, remaining: Math.max(0, settings.extensionDaysPerMonth - spent) }
}

export interface ExtendInput {
  days: number
  shiftFollowing: boolean
  reason?: string | null
}

/**
 * Move a task's deadline by working days.
 *
 * The assignee spends their allowance; a manager (`canAssign`) moving
 * someone else's task grants the days instead. Anyone else is refused.
 */
export async function extend(taskId: string, input: ExtendInput, actor: { id: string, canAssign: boolean }) {
  const task = await prisma.task.findFirst({
    where: { id: taskId, deletedAt: null },
    select: { id: true, title: true, status: true, deadline: true, assigneeId: true, projectId: true, archivedAt: true }
  })
  if (!task) throw notFound('Task')
  if (!task.deadline) throw badRequest(t('production.extensions.noDeadline'))
  if (FINISHED.has(task.status) || task.archivedAt) throw badRequest(t('production.extensions.finished'))

  const own = task.assigneeId === actor.id
  if (!own && !actor.canAssign) throw forbidden()
  const granted = !own

  const schedule = await workSchedule()
  const period = localParts(new Date(), schedule.timezone).date.slice(0, 7)
  const fromDate = localParts(task.deadline, schedule.timezone).date
  const span = calendarSpan(fromDate, input.days, schedule)
  const oldDeadline = task.deadline
  const newDeadline = new Date(oldDeadline.getTime() + span * DAY_MS)

  const result = await prisma.$transaction(async tx => {
    if (!granted) {
      // One taker at a time per person and month: two clicks cannot both fit.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'extend|' + actor.id + '|' + period}))`
      const allowance = await allowanceFor(actor.id, period, tx)
      if (input.days > allowance.remaining) {
        throw badRequest(allowance.limit === 0
          ? t('production.extensions.disabled')
          : t('production.extensions.overAllowance', { remaining: allowance.remaining, limit: allowance.limit }))
      }
    }

    await tx.task.update({ where: { id: task.id }, data: { deadline: newDeadline } })

    // The person's later open tasks move by the same calendar span.
    let shifted: { id: string, projectId: string }[] = []
    if (input.shiftFollowing && task.assigneeId) {
      shifted = await tx.task.findMany({
        where: {
          assigneeId: task.assigneeId,
          id: { not: task.id },
          deletedAt: null,
          archivedAt: null,
          status: { notIn: [...TASK_ACCEPTED_STATUSES] as TaskStatus[] },
          deadline: { gt: oldDeadline }
        },
        select: { id: true, projectId: true }
      })
      if (shifted.length > 0) {
        const ids = shifted.map(row => row.id)
        await tx.$executeRaw`
          UPDATE "tasks"
          SET "deadline" = "deadline" + make_interval(days => ${span}),
              "startDate" = CASE WHEN "startDate" > ${oldDeadline} THEN "startDate" + make_interval(days => ${span}) ELSE "startDate" END,
              "updatedAt" = now()
          WHERE "id" = ANY(${ids}::uuid[])`
      }
    }

    const extension = await tx.taskExtension.create({
      data: {
        taskId: task.id,
        userId: task.assigneeId,
        days: input.days,
        oldDeadline,
        newDeadline,
        period,
        granted,
        reason: input.reason?.trim() || null,
        shiftedTaskIds: shifted.map(row => row.id),
        createdById: actor.id
      }
    })

    // Overdue counts feed project risk.
    for (const projectId of new Set([task.projectId, ...shifted.map(row => row.projectId)])) {
      await recalcProject(projectId, tx)
    }
    return extension
  })

  await recordActivity({
    actorId: actor.id,
    entityType: 'Task',
    entityId: task.id,
    projectId: task.projectId,
    action: 'task.extended',
    metadata: {
      title: task.title,
      days: input.days,
      from: oldDeadline.toISOString().slice(0, 10),
      to: newDeadline.toISOString().slice(0, 10),
      shifted: result.shiftedTaskIds.length || undefined,
      granted: granted || undefined
    }
  })

  return { extension: result, allowance: task.assigneeId ? await allowanceFor(task.assigneeId, period) : null }
}

const listInclude = {
  task: { select: { id: true, title: true, project: { select: { id: true, code: true } } } },
  user: { select: { id: true, firstName: true, lastName: true } },
  createdBy: { select: { id: true, firstName: true, lastName: true } }
} satisfies Prisma.TaskExtensionInclude

/** The log («Bonus kunlar»): who took how many days on what. */
export function listExtensions(where: Prisma.TaskExtensionWhereInput, skip: number, take: number) {
  return prisma.$transaction([
    prisma.taskExtension.findMany({ where, include: listInclude, orderBy: { createdAt: 'desc' }, skip, take }),
    prisma.taskExtension.count({ where })
  ])
}

/**
 * Everyone's month at a glance: allowance used per person, the old system's
 * «Bonus 1 … Bonus 4» table. People who took nothing are listed too.
 */
export async function monthBoard(period: string) {
  const settings = await studioSettings()
  const [people, sums] = await Promise.all([
    prisma.employee.findMany({
      where: { deletedAt: null, status: { not: 'INACTIVE' }, user: { isActive: true } },
      select: { userId: true, position: true, user: { select: { firstName: true, lastName: true } } },
      orderBy: [{ user: { lastName: 'asc' } }, { user: { firstName: 'asc' } }]
    }),
    prisma.taskExtension.groupBy({
      by: ['userId', 'granted'],
      where: { period },
      _sum: { days: true },
      _count: { _all: true }
    })
  ])
  return {
    period,
    limit: settings.extensionDaysPerMonth,
    rows: people.map(person => {
      const own = sums.find(row => row.userId === person.userId && !row.granted)
      const given = sums.find(row => row.userId === person.userId && row.granted)
      const used = own?._sum.days ?? 0
      return {
        userId: person.userId,
        name: person.user.firstName + ' ' + person.user.lastName,
        position: person.position,
        used,
        remaining: Math.max(0, settings.extensionDaysPerMonth - used),
        granted: given?._sum.days ?? 0,
        times: (own?._count._all ?? 0) + (given?._count._all ?? 0)
      }
    })
  }
}

export { currentPeriod }
