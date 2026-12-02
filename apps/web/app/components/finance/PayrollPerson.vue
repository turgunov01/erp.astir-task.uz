<script setup lang="ts">
import { wholeHours, type PayrollMonth } from '~/utils/payroll-month'
import PayrollPayouts from '~/components/finance/PayrollPayouts.vue'

/**
 * One employee's salary for a month — the card an administrator opens from a
 * name, and «Моя зарплата» for the employee themselves.
 *
 * On top the month in figures: salary, day rate, hours, earned, what was added
 * and withheld, then the three that matter at pay time — accrued, handed out,
 * left to receive. Below, the same month taken apart in tabs: day by day,
 * pauses, fines, bonuses, advances and payouts.
 *
 * With `ownOnly` the API narrows every request to the caller, so employeeId
 * is not sent at all.
 */
const props = defineProps<{
  period: string
  /** Whose card; ignored (and may be empty) when ownOnly. */
  employeeId: string
  ownOnly: boolean
  canManage: boolean
}>()

const { t } = useI18n()

interface Row {
  employee: { id: string, name: string, position: string }
  currency: string
  salary: number | null
  bonuses: number
  otherAccruals: number
  pieceWork: number
  advances: number
  penalties: number
  lateness: number
  lateMinutes: number
  latenessCount: number
  deductions: number
  workedMinutes: number
  earned: number | null
  net: number
  paid: number
  remaining: number
}

const who = computed(() => (props.ownOnly ? undefined : props.employeeId || undefined))
const query = computed(() => ({ period: props.period, employeeId: who.value }))

const { data, pending, error, refresh } = useFetch<{ data: { month: PayrollMonth, rows: Row[] } }>(
  '/api/finance/payroll/summary',
  { query, credentials: 'include', watch: [query] }
)

const rows = computed(() => {
  const all = data.value?.data.rows ?? []
  return props.ownOnly ? all : all.filter(row => row.employee.id === props.employeeId)
})
const month = computed(() => data.value?.data.month ?? null)
/** The row with the salary and hours; a bonus in another currency stays apart. */
const main = computed(() =>
  rows.value.find(row => row.salary !== null) ?? rows.value.find(row => row.workedMinutes > 0) ?? rows.value[0] ?? null)
const others = computed(() => rows.value.filter(row => row !== main.value && (row.net !== 0 || row.paid !== 0)))

const dayRate = computed(() => (main.value?.salary != null && month.value && month.value.workingDays > 0
  ? main.value.salary / month.value.workingDays
  : null))

const money = (value: number, currency = main.value?.currency ?? 'UZS') => formatMoney(value, currency, 0)

/* ---- tabs ---- */

const TABS = ['days', 'pauses', 'fines', 'bonuses', 'advances', 'payouts'] as const
type Tab = typeof TABS[number]
const route = useRoute()
const router = useRouter()
const tab = ref<Tab>(TABS.includes(route.query.view as Tab) ? route.query.view as Tab : 'days')
watch(tab, value => {
  router.replace({ query: { ...route.query, view: value === 'days' ? undefined : value } })
})

/* Days feed the pauses tab; the «По дням» table asks for the same and shares it. */
interface Day { date: string, pausedMinutes: number, pauseCount: number, isWorkingDay: boolean }
const daysQuery = computed(() => ({ period: props.period, employeeId: who.value }))
const { data: daysData } = useFetch<{ data: { tracked: boolean, days?: Day[] } }>(
  '/api/finance/payroll/days',
  { query: daysQuery, credentials: 'include', watch: [daysQuery] }
)
const pausedDays = computed(() => (daysData.value?.data.days ?? []).filter(day => day.pausedMinutes > 0 || day.pauseCount > 0))
const pauseTotals = computed(() => ({
  count: pausedDays.value.reduce((sum, day) => sum + day.pauseCount, 0),
  minutes: pausedDays.value.reduce((sum, day) => sum + day.pausedMinutes, 0)
}))

/* Entries of the month, split by tab on this side: one request for three tabs. */
interface Entry {
  id: string
  type: string
  status: string
  amount: string
  currency: string
  date: string
  lateMinutes: number | null
  reason: string | null
}
const entriesQuery = computed(() => ({ period: props.period, employeeId: who.value, limit: 100 }))
const { data: entriesData } = useFetch<{ data: Entry[] }>(
  '/api/finance/payroll',
  { query: entriesQuery, credentials: 'include', watch: [entriesQuery] }
)
const ENTRY_TYPES: Record<'fines' | 'bonuses' | 'advances', string[]> = {
  fines: ['PENALTY', 'LATENESS', 'DEDUCTION'],
  bonuses: ['BONUS', 'OTHER_ACCRUAL', 'PIECE_WORK'],
  advances: ['ADVANCE']
}

/** Everything added on top of the hours: bonuses, other accruals, piece-rate pay. */
const added = computed(() => main.value ? main.value.bonuses + main.value.otherAccruals + main.value.pieceWork : 0)
function entriesFor(kind: string) {
  const types = ENTRY_TYPES[kind as keyof typeof ENTRY_TYPES] ?? []
  return (entriesData.value?.data ?? []).filter(entry => types.includes(entry.type))
}

const tabCount = computed<Partial<Record<Tab, number>>>(() => ({
  pauses: pauseTotals.value.count,
  fines: entriesFor('fines').length,
  bonuses: entriesFor('bonuses').length,
  advances: entriesFor('advances').length
}))

const entriesLink = computed(() => ({
  path: '/finance/payroll',
  query: { period: props.period, tab: 'entries', employeeId: props.employeeId }
}))

defineExpose({ refresh })

const TILE = 'bg-card px-4 py-3.5'
const LABEL = 'text-xs text-muted-foreground'
const VALUE = 'mt-1 text-lg font-semibold tabular-nums'
const TH = 'whitespace-nowrap px-4 py-2.5 text-left text-xs font-medium text-muted-foreground'
const TD = 'px-4 py-2.5'
</script>

<template>
  <div>
    <div v-if="error" class="rounded-xl border bg-card px-5 py-10 text-center">
      <p class="text-sm font-medium">{{ t('finance.payroll.summary.loadFailed') }}</p>
      <button type="button" class="mt-3 rounded-md border px-3 py-1.5 text-sm hover:bg-secondary" @click="refresh()">
        {{ t('common.actions.retry') }}
      </button>
    </div>

    <div v-else-if="pending && !data" class="grid gap-3 sm:grid-cols-4" aria-busy="true">
      <div v-for="n in 8" :key="n" class="h-20 rounded-xl bg-muted" />
    </div>

    <div v-else-if="!main" class="rounded-xl border bg-card px-5 py-14 text-center">
      <Icon name="lucide:hand-coins" class="size-7 text-muted-foreground" />
      <p class="mt-3 text-sm font-medium">{{ t('finance.payroll.summary.ownEmpty') }}</p>
      <p class="mx-auto mt-1 max-w-md text-xs text-muted-foreground">{{ t('finance.payroll.summary.ownEmptyHint') }}</p>
    </div>

    <template v-else>
      <section class="overflow-hidden rounded-xl border" :aria-label="t('finance.payroll.person.figures')">
        <!-- What the month is worth: the salary and what the hours earned of it. -->
        <div class="grid grid-cols-2 gap-px bg-border lg:grid-cols-4">
          <div :class="TILE">
            <p :class="LABEL">{{ t('finance.payroll.person.salary') }}</p>
            <p :class="VALUE">
              <template v-if="main.salary !== null">{{ money(main.salary) }}</template>
              <span v-else class="text-sm font-normal text-muted-foreground">{{ t('finance.payroll.salary.notSet') }}</span>
            </p>
          </div>
          <div :class="TILE">
            <p :class="LABEL">{{ t('finance.payroll.person.dayRate') }}</p>
            <p :class="VALUE">{{ dayRate !== null ? money(dayRate) : '—' }}</p>
            <p v-if="month" class="mt-0.5 text-xs text-muted-foreground">
              {{ t('finance.payroll.person.workingDays', { n: month.workingDays }) }}
            </p>
          </div>
          <div :class="TILE">
            <p :class="LABEL">{{ t('finance.payroll.person.worked') }}</p>
            <p :class="VALUE">
              {{ wholeHours(main.workedMinutes) }}
              <span class="text-sm font-normal text-muted-foreground">/ {{ month ? wholeHours(month.normMinutes) : '—' }} {{ t('finance.payroll.myMonth.hoursUnit') }}</span>
            </p>
          </div>
          <div :class="TILE">
            <p :class="LABEL">{{ t('finance.payroll.person.earned') }}</p>
            <p :class="VALUE">{{ main.earned !== null ? money(main.earned) : '—' }}</p>
          </div>

          <!-- Added and withheld. -->
          <div :class="TILE">
            <p :class="LABEL">{{ t('finance.payroll.person.bonuses') }}</p>
            <p :class="VALUE" class="text-emerald-700 dark:text-emerald-400">
              {{ added > 0 ? '+ ' + money(added) : '—' }}
            </p>
            <p v-if="main.pieceWork > 0" class="mt-0.5 text-xs text-muted-foreground">
              {{ t('finance.payroll.person.pieceWorkPart', { amount: money(main.pieceWork) }) }}
            </p>
          </div>
          <div :class="TILE">
            <p :class="LABEL">{{ t('finance.payroll.person.fines') }}</p>
            <p :class="[VALUE, main.penalties + main.lateness > 0 ? 'text-destructive' : '']">
              {{ main.penalties + main.lateness > 0 ? '− ' + money(main.penalties + main.lateness) : '—' }}
            </p>
            <p v-if="main.latenessCount > 0" class="mt-0.5 text-xs text-muted-foreground">
              {{ t('finance.payroll.summary.lateness', { count: main.latenessCount, minutes: main.lateMinutes }) }}
            </p>
          </div>
          <div :class="TILE">
            <p :class="LABEL">{{ t('finance.payroll.person.deductions') }}</p>
            <p :class="[VALUE, main.deductions > 0 ? 'text-destructive' : '']">
              {{ main.deductions > 0 ? '− ' + money(main.deductions) : '—' }}
            </p>
          </div>
          <div :class="TILE">
            <p :class="LABEL">{{ t('finance.payroll.person.advances') }}</p>
            <p :class="VALUE">{{ main.advances > 0 ? '− ' + money(main.advances) : '—' }}</p>
          </div>
        </div>

        <!-- Pay time: accrued → handed out → left to receive. -->
        <div class="grid gap-px border-t bg-border sm:grid-cols-3">
          <div class="bg-card px-4 py-4">
            <p :class="LABEL">{{ t('finance.payroll.person.net') }}</p>
            <p class="mt-1 text-xl font-semibold tabular-nums" :class="main.net < 0 ? 'text-destructive' : ''">{{ money(main.net) }}</p>
          </div>
          <div class="bg-card px-4 py-4">
            <p :class="LABEL">{{ t('finance.payroll.person.paid') }}</p>
            <p class="mt-1 text-xl font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">{{ money(main.paid) }}</p>
          </div>
          <div class="bg-secondary/60 px-4 py-4">
            <p class="text-xs font-medium">{{ t('finance.payroll.person.remaining') }}</p>
            <p class="mt-1 text-2xl font-semibold tracking-tight tabular-nums" :class="main.remaining < 0 ? 'text-destructive' : ''">
              {{ money(Math.max(main.remaining, 0)) }}
            </p>
            <p v-if="main.remaining < 0" class="mt-0.5 text-xs text-destructive">
              {{ t('finance.payroll.person.overpaid', { amount: money(-main.remaining) }) }}
            </p>
          </div>
        </div>
        <p v-for="row in others" :key="row.currency" class="border-t bg-card px-4 py-2.5 text-xs text-muted-foreground">
          {{ t('finance.payroll.person.otherCurrency', { net: money(row.net, row.currency), paid: money(row.paid, row.currency), remaining: money(row.remaining, row.currency) }) }}
        </p>
      </section>

      <div class="mt-6 overflow-x-auto border-b" role="tablist" :aria-label="t('finance.payroll.person.tabsAria')">
        <div class="flex min-w-max gap-1">
          <button
            v-for="key in TABS"
            :key="key"
            type="button"
            role="tab"
            class="-mb-px inline-flex h-9 items-center gap-1.5 border-b-2 px-3 text-sm"
            :class="tab === key
              ? 'border-primary font-medium text-foreground'
              : 'border-transparent text-muted-foreground hover:text-foreground'"
            :aria-selected="tab === key"
            @click="tab = key"
          >
            {{ t('finance.payroll.person.tabs.' + key) }}
            <span v-if="tabCount[key]" class="rounded bg-secondary px-1.5 text-[11px] tabular-nums text-secondary-foreground">{{ tabCount[key] }}</span>
          </button>
        </div>
      </div>

      <div class="mt-4">
        <FinancePayrollDays
          v-if="tab === 'days'"
          :employee-id="props.ownOnly ? '' : props.employeeId"
          :period="props.period"
          :can-view-all="!props.ownOnly"
          :pickable="false"
        />

        <section v-else-if="tab === 'pauses'" class="rounded-xl border bg-card">
          <p v-if="pausedDays.length === 0" class="px-5 py-10 text-center text-sm text-muted-foreground">
            {{ t('finance.payroll.person.pausesEmpty') }}
          </p>
          <table v-else class="w-full text-sm">
            <thead class="border-b">
              <tr>
                <th :class="TH">{{ t('finance.common.date') }}</th>
                <th :class="TH" class="text-right">{{ t('finance.payroll.person.pauseCount') }}</th>
                <th :class="TH" class="text-right">{{ t('finance.payroll.person.pausedTime') }}</th>
              </tr>
            </thead>
            <tbody class="divide-y">
              <tr v-for="day in pausedDays" :key="day.date">
                <td :class="TD" class="font-medium">{{ shortDate(day.date) }}</td>
                <td :class="TD" class="text-right tabular-nums">{{ day.pauseCount }}</td>
                <td :class="TD" class="text-right tabular-nums">{{ formatMinutes(day.pausedMinutes) }}</td>
              </tr>
            </tbody>
            <tfoot class="border-t-2 font-medium">
              <tr>
                <td :class="TD">{{ t('finance.common.total') }}</td>
                <td :class="TD" class="text-right tabular-nums">{{ pauseTotals.count }}</td>
                <td :class="TD" class="text-right tabular-nums">{{ formatMinutes(pauseTotals.minutes) }}</td>
              </tr>
            </tfoot>
          </table>
          <p class="border-t px-5 py-2.5 text-xs text-muted-foreground">{{ t('finance.payroll.person.pausesHint') }}</p>
        </section>

        <PayrollPayouts
          v-else-if="tab === 'payouts'"
          class="!mt-0"
          :period="props.period"
          :employee-id="props.ownOnly ? '' : props.employeeId"
          :can-manage="props.canManage"
          :own-only="true"
          show-empty
          @changed="refresh()"
        />

        <section v-else class="rounded-xl border bg-card">
          <p
            v-if="tab === 'fines' && main.latenessCount > 0"
            class="border-b px-5 py-3 text-sm"
          >
            {{ t('finance.payroll.person.latenessLine', { count: main.latenessCount, minutes: main.lateMinutes, amount: money(main.lateness) }) }}
          </p>
          <p v-if="entriesFor(tab).length === 0" class="px-5 py-10 text-center text-sm text-muted-foreground">
            {{ t('finance.payroll.person.entriesEmpty') }}
          </p>
          <table v-else class="w-full text-sm">
            <thead class="border-b">
              <tr>
                <th :class="TH">{{ t('finance.common.date') }}</th>
                <th :class="TH">{{ t('finance.payroll.columns.type') }}</th>
                <th :class="TH">{{ t('finance.payroll.columns.reason') }}</th>
                <th :class="TH" class="text-right">{{ t('finance.common.amount') }}</th>
                <th :class="TH">{{ t('finance.common.status') }}</th>
              </tr>
            </thead>
            <tbody class="divide-y">
              <tr v-for="entry in entriesFor(tab)" :key="entry.id">
                <td :class="TD" class="whitespace-nowrap">{{ formatDay(entry.date) }}</td>
                <td :class="TD">
                  {{ enumLabel(PAYROLL_TYPE_LABEL, entry.type) }}
                  <span v-if="entry.lateMinutes" class="block text-xs text-muted-foreground">
                    {{ t('finance.payroll.lateMinutes', { minutes: entry.lateMinutes }) }}
                  </span>
                </td>
                <td :class="TD">
                  <span v-if="entry.reason" class="line-clamp-2">{{ entry.reason }}</span>
                  <span v-else class="text-muted-foreground">—</span>
                </td>
                <td
                  :class="[TD, PAYROLL_ACCRUAL_TYPES.has(entry.type) ? 'text-emerald-700 dark:text-emerald-400' : '', entry.status === 'CANCELLED' ? 'line-through opacity-60' : '']"
                  class="whitespace-nowrap text-right tabular-nums"
                >
                  {{ (PAYROLL_ACCRUAL_TYPES.has(entry.type) ? '+ ' : '− ') + formatMoney(Number(entry.amount), entry.currency, 0) }}
                </td>
                <td :class="TD"><StatusBadge :status="entry.status" kind="payroll" /></td>
              </tr>
            </tbody>
          </table>
          <p v-if="props.canManage && !props.ownOnly" class="border-t px-5 py-2.5 text-xs">
            <NuxtLink :to="entriesLink" class="text-muted-foreground underline underline-offset-2 hover:text-foreground">
              {{ t('finance.payroll.person.manageEntries') }}
            </NuxtLink>
          </p>
        </section>
      </div>
    </template>
  </div>
</template>
