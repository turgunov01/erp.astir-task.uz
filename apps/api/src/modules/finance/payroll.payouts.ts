import { Prisma } from '@prisma/client'
import { prisma } from '../../lib/prisma'
import { badRequest, notFound } from '../../lib/errors'
import { t } from '../../i18n'
import { summary, type PayrollScope } from './payroll.service'

/**
 * Paying a month out: «Выплатить» on a row of the calculation.
 *
 * A payout hands over what is left to pay for one employee's month in one
 * currency, keeps the figures it was worked out from, and marks the approved
 * entries it settles as paid. What changes afterwards (a late fine approved,
 * another hour worked) shows up as a new amount left to pay, settled by a
 * second payout, so nothing paid is ever rewritten.
 */

const cents = (value: number) => Math.round(value * 100) / 100

export const notFoundPayout = () => notFound('Payroll payout')

export const payoutInclude = {
  employee: { select: { id: true, position: true, user: { select: { firstName: true, lastName: true } } } },
  paidBy: { select: { id: true, firstName: true, lastName: true } }
} satisfies Prisma.PayrollPayoutInclude

export function listPayouts(period: string, scope: PayrollScope, employeeId?: string) {
  const who = scope.ownEmployeeId ?? employeeId
  return prisma.payrollPayout.findMany({
    where: { period, ...(who ? { employeeId: who } : {}) },
    include: payoutInclude,
    orderBy: { paidAt: 'desc' }
  })
}

function assertPeriodStarted(period: string) {
  if (period > new Date().toISOString().slice(0, 7)) {
    throw badRequest(t('finance.payroll.payout.futureMonth'))
  }
}

/**
 * Pay one employee's month in one currency.
 *
 * Without `amount` it hands over whatever the calculation says is left, and is
 * refused while drafts are open (the sum is not settled yet) or when nothing
 * is owed. With `amount` («Выдать зарплату») it records that sum as handed
 * out — part of the month, or more than is earned so far, as cash really goes
 * mid-month; the month's entries are marked paid only once the payouts cover
 * what is owed.
 */
export async function payOut(
  period: string,
  employeeId: string,
  currency: string,
  actorId: string | undefined,
  note?: string | null,
  requested?: number | null
) {
  assertPeriodStarted(period)
  const month = await summary(period, { ownEmployeeId: null }, employeeId)
  const custom = requested !== undefined && requested !== null
  const own = month.rows.filter(item => item.employee.id === employeeId)
  /*
   * A hand-entered sum in a currency the person has no row in (the form sent
   * its fallback before the month loaded) belongs on the salary's row — paid
   * in a currency of its own it would never meet what is owed.
   */
  const row = own.find(item => item.currency === currency) ?? (custom
    ? own.find(item => item.salary !== null) ?? own.find(item => item.workedMinutes > 0) ?? own[0]
    : undefined)
  if (row) currency = row.currency
  if (!row && !custom) throw badRequest(t('finance.payroll.payout.nothingToPay'))
  if (!row) {
    const exists = await prisma.employee.findFirst({ where: { id: employeeId, deletedAt: null }, select: { id: true } })
    if (!exists) throw notFound('Employee')
  }
  if (row && !custom && row.drafts > 0) {
    throw badRequest(t('finance.payroll.payout.draftsOpen', { count: row.drafts }))
  }
  const net = row?.net ?? 0

  return prisma.$transaction(async tx => {
    // One payout at a time per person and month: a double click pays once.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${employeeId + '|' + period}))`
    const paid = await tx.payrollPayout.aggregate({
      where: { employeeId, period, currency },
      _sum: { amount: true }
    })
    const paidBefore = Number(paid._sum.amount ?? 0)
    const amount = custom ? cents(requested as number) : cents(net - paidBefore)
    if (amount <= 0) throw badRequest(t('finance.payroll.payout.nothingToPay'))

    // Entries count as paid once the month is covered, not by a part of it.
    const covered = cents(paidBefore + amount) >= cents(net)
    const settled = covered
      ? await tx.payrollEntry.findMany({
        where: { employeeId, period, currency, status: 'APPROVED' },
        select: { id: true }
      })
      : []
    const now = new Date()
    if (settled.length > 0) {
      await tx.payrollEntry.updateMany({
        where: { id: { in: settled.map(entry => entry.id) } },
        data: { status: 'PAID', paidAt: now }
      })
    }
    return tx.payrollPayout.create({
      data: {
        employeeId,
        period,
        currency,
        amount,
        salary: row?.salary ?? null,
        earned: row?.earned ?? null,
        workedMinutes: row?.workedMinutes ?? 0,
        normMinutes: month.month.normMinutes,
        net,
        entryIds: settled.map(entry => entry.id),
        note: note ?? null,
        paidById: actorId ?? null,
        paidAt: now
      },
      include: payoutInclude
    })
  })
}

export interface PayAllResult {
  paid: Awaited<ReturnType<typeof payOut>>[]
  skipped: { employeeId: string, name: string, currency: string, reason: string }[]
}

/** «Выплатить всем»: every row with something left and no open drafts. */
export async function payAll(period: string, actorId: string | undefined): Promise<PayAllResult> {
  assertPeriodStarted(period)
  const month = await summary(period, { ownEmployeeId: null })
  const result: PayAllResult = { paid: [], skipped: [] }
  for (const row of month.rows) {
    if (row.remaining <= 0) continue
    if (row.drafts > 0) {
      result.skipped.push({
        employeeId: row.employee.id,
        name: row.employee.name,
        currency: row.currency,
        reason: t('finance.payroll.payout.draftsOpen', { count: row.drafts })
      })
      continue
    }
    result.paid.push(await payOut(period, row.employee.id, row.currency, actorId))
  }
  return result
}

/**
 * Undo a payout recorded by mistake: the entries it settled go back to
 * approved (unless someone has moved them since) and the amount is owed again.
 */
export async function undoPayout(id: string) {
  return prisma.$transaction(async tx => {
    const payout = await tx.payrollPayout.findUnique({ where: { id }, include: payoutInclude })
    if (!payout) throw notFoundPayout()
    if (payout.entryIds.length > 0) {
      await tx.payrollEntry.updateMany({
        where: { id: { in: payout.entryIds }, status: 'PAID' },
        data: { status: 'APPROVED', paidAt: null }
      })
    }
    await tx.payrollPayout.delete({ where: { id } })
    return payout
  })
}
