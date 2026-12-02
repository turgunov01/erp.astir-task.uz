import type { Prisma } from '@prisma/client'
import { TASK_ACCEPTED_STATUSES, type TaskStatus } from '@astir/types'
import { prisma } from '../../lib/prisma'
import { studioSettings } from '../../lib/settings'
import { periodOf, type PayrollScope } from './payroll.service'

/**
 * Piece-rate pay («Ishbay»), the way the studio's old system paid people:
 * a task carries a grade and a price, and once it is accepted the price lands
 * on the assignee's month as an approved PIECE_WORK entry.
 *
 * The entry follows the task, never the other way round: it is written,
 * updated or cancelled by syncPieceWork() every time something that decides
 * it changes (status, price, assignee, deletion). A paid entry is left alone —
 * money already handed out is corrected by a new entry, not by rewriting.
 */

type Writer = Prisma.TransactionClient | typeof prisma

const ACCEPTED: ReadonlySet<string> = new Set(TASK_ACCEPTED_STATUSES)

/** The price a grade pays on a stage, from the stage's rate card. */
export async function rateFor(stageId: string | null | undefined, grade: string | null | undefined, db: Writer = prisma) {
  if (!stageId || !grade) return null
  const rate = await db.stageRate.findUnique({
    where: { stageId_grade: { stageId, grade } },
    select: { amount: true, currency: true }
  })
  return rate ? { amount: Number(rate.amount), currency: rate.currency } : null
}

/**
 * Bring the task's piece-rate entry in line with the task.
 *
 * Earned = accepted, priced above zero, assigned to someone with an
 * employment record, not deleted. Earned without an entry writes one;
 * earned with one keeps its amount, currency and person current; not earned
 * cancels an unpaid entry. Returns what happened, for the activity log.
 */
export async function syncPieceWork(taskId: string, actorId: string | undefined, db: Writer = prisma) {
  const task = await db.task.findUnique({
    where: { id: taskId },
    select: {
      id: true, title: true, status: true, price: true, priceCurrency: true,
      assigneeId: true, deletedAt: true,
      project: { select: { code: true } },
      payrollEntry: { select: { id: true, status: true, amount: true, currency: true, employeeId: true } }
    }
  })
  if (!task) return 'none' as const

  const employee = task.assigneeId
    ? await db.employee.findFirst({ where: { userId: task.assigneeId, deletedAt: null }, select: { id: true } })
    : null
  const price = task.price === null ? 0 : Number(task.price)
  const earned = ACCEPTED.has(task.status) && price > 0 && employee !== null && task.deletedAt === null
  const entry = task.payrollEntry

  if (entry?.status === 'PAID') return 'paid' as const

  if (!earned) {
    if (!entry || entry.status === 'CANCELLED') return 'none' as const
    await db.payrollEntry.update({ where: { id: entry.id }, data: { status: 'CANCELLED', approvedAt: null } })
    return 'cancelled' as const
  }

  const currency = task.priceCurrency ?? (await studioSettings()).currency
  const now = new Date()
  const reason = (task.project?.code ? task.project.code + ' · ' : '') + task.title

  if (!entry) {
    await db.payrollEntry.create({
      data: {
        employeeId: employee.id,
        type: 'PIECE_WORK',
        status: 'APPROVED',
        amount: price,
        currency,
        date: now,
        period: periodOf(now),
        reason,
        source: 'TASK',
        taskId: task.id,
        createdById: actorId ?? null,
        approvedById: actorId ?? null,
        approvedAt: now
      }
    })
    return 'created' as const
  }

  const reopened = entry.status === 'CANCELLED' || entry.status === 'DRAFT'
  const changed = Number(entry.amount) !== price || entry.currency !== currency || entry.employeeId !== employee.id
  if (!reopened && !changed) return 'none' as const

  await db.payrollEntry.update({
    where: { id: entry.id },
    data: {
      employeeId: employee.id,
      amount: price,
      currency,
      reason,
      status: 'APPROVED',
      // A task accepted again counts in the month it was accepted again.
      ...(reopened ? { date: now, period: periodOf(now), approvedById: actorId ?? null, approvedAt: now } : {})
    }
  })
  return reopened ? 'created' as const : 'updated' as const
}

export interface PieceWorkFilters {
  period?: string
  employeeId?: string
  projectId?: string
  /** paid: entry paid out; unpaid: accepted, not paid yet; open: not accepted yet. */
  state?: 'paid' | 'unpaid' | 'open'
}

/**
 * Priced tasks with what became of their price — the «Ishbay» table:
 * task, grade, stage, project, person, price, task status, accepted, paid.
 *
 * With a period, only tasks accepted into that month are listed — a month
 * lists what it pays. Without one, every priced task, open ones included.
 */
export async function listPieceWork(filters: PieceWorkFilters, scope: PayrollScope, skip: number, take: number) {
  const ownUserId = scope.ownEmployeeId
    ? (await prisma.employee.findUnique({ where: { id: scope.ownEmployeeId }, select: { userId: true } }))?.userId ?? null
    : null
  if (scope.ownEmployeeId && !ownUserId) return { items: [], total: 0 }

  const employeeUserId = !ownUserId && filters.employeeId
    ? (await prisma.employee.findUnique({ where: { id: filters.employeeId }, select: { userId: true } }))?.userId ?? null
    : null

  const where: Prisma.TaskWhereInput = { deletedAt: null, price: { gt: 0 } }
  if (ownUserId) where.assigneeId = ownUserId
  else if (filters.employeeId) where.assigneeId = employeeUserId ?? '00000000-0000-4000-8000-000000000000'
  if (filters.projectId) where.projectId = filters.projectId
  if (filters.period) where.payrollEntry = { period: filters.period, status: { in: ['APPROVED', 'PAID'] } }
  if (filters.state === 'paid') where.payrollEntry = { ...(where.payrollEntry as object), status: 'PAID' }
  if (filters.state === 'unpaid') where.payrollEntry = { ...(where.payrollEntry as object), status: 'APPROVED' }
  if (filters.state === 'open') where.status = { notIn: [...TASK_ACCEPTED_STATUSES] as TaskStatus[] }

  const [rows, total, sums] = await prisma.$transaction([
    prisma.task.findMany({
      where,
      select: {
        id: true, title: true, status: true, grade: true, price: true, priceCurrency: true, updatedAt: true,
        project: { select: { id: true, code: true, name: true } },
        stage: { select: { id: true, name: true } },
        shot: { select: { id: true, code: true } },
        assignee: { select: { id: true, firstName: true, lastName: true } },
        payrollEntry: { select: { id: true, status: true, period: true, approvedAt: true, paidAt: true } }
      },
      orderBy: [{ updatedAt: 'desc' }],
      skip,
      take
    }),
    prisma.task.count({ where }),
    prisma.task.groupBy({ by: ['priceCurrency'], where, _sum: { price: true }, orderBy: { priceCurrency: 'asc' } })
  ])

  const fallback = (await studioSettings()).currency
  return {
    items: rows.map(row => ({
      ...row,
      price: Number(row.price),
      priceCurrency: row.priceCurrency ?? fallback
    })),
    total,
    totals: sums.map(sum => ({ currency: sum.priceCurrency ?? fallback, amount: Number(sum._sum?.price ?? 0) }))
  }
}
