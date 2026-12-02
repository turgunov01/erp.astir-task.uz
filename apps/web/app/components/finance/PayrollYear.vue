<script setup lang="ts">
import { monthName } from '~/utils/finance-period'

/**
 * «Сотрудник за год»: one person, twelve months — day rate, salary, hours,
 * earned, added, withheld, handed out and left — with the year's sums at the
 * bottom. A month opens that person's card for the month.
 */
const props = defineProps<{
  employeeOptions: Array<{ value: string, label: string }>
}>()
const employeeId = defineModel<string>('employeeId', { default: '' })
const year = defineModel<number>('year', { required: true })
const emit = defineEmits<{ open: [employeeId: string, period: string] }>()

const { t } = useI18n()

interface YearMonth {
  period: string
  future: boolean
  currency: string
  salary: number | null
  dayRate: number | null
  workedMinutes: number
  normMinutes: number
  earned: number | null
  bonuses: number
  pieceWork: number
  fines: number
  advances: number
  net: number
  paid: number
  remaining: number
}

interface Year {
  tracked: true
  year: number
  employee: { id: string, name: string, position: string }
  months: YearMonth[]
  totals: {
    currency: string
    workedMinutes: number
    earned: number
    bonuses: number
    pieceWork: number
    fines: number
    advances: number
    net: number
    paid: number
    remaining: number
  }
}

/* The first person on the list, so the tab never opens blank. */
watch(() => props.employeeOptions, options => {
  if (!employeeId.value && options[0]) employeeId.value = options[0].value
}, { immediate: true })

const query = computed(() => ({ year: year.value, employeeId: employeeId.value || undefined }))
const { data, pending, error, refresh } = useFetch<{ data: Year | { tracked: false } }>(
  '/api/finance/payroll/year',
  // Nothing to ask before a person is picked; picking one refetches via the watch.
  { query, credentials: 'include', watch: [query], immediate: Boolean(employeeId.value) }
)

const result = computed(() => {
  const answer = data.value?.data
  return answer && answer.tracked ? answer : null
})

const thisYear = new Date().getFullYear()
const years = computed(() => Array.from({ length: 6 }, (_, index) => thisYear - index))

function money(value: number | null, currency: string) {
  return value === null || value === 0 ? '—' : formatMoney(value, currency || 'UZS', 0)
}
const hours = (minutes: number) => String(Math.round(minutes / 60))
const monthOf = (period: string) => monthName(Number(period.slice(5, 7)))

const SELECT = 'h-9 rounded-md border bg-background px-2.5 text-sm outline-none focus:border-ring'
const TH = 'whitespace-nowrap px-3 py-2.5 text-right text-xs font-medium text-muted-foreground'
const TD = 'whitespace-nowrap px-3 py-2.5 text-right tabular-nums'
</script>

<template>
  <section class="rounded-xl border bg-card">
    <div class="flex flex-wrap items-center gap-2 border-b px-4 py-3">
      <select v-model="employeeId" :class="SELECT" class="min-w-56" :aria-label="t('finance.common.employee')">
        <option value="" disabled>{{ t('finance.payroll.payForm.choose') }}</option>
        <option v-for="option in props.employeeOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
      </select>
      <div class="flex items-center gap-1">
        <button
          type="button"
          class="grid size-9 place-items-center rounded-md border hover:bg-secondary"
          :aria-label="t('finance.payroll.year.previous')"
          @click="year = year - 1"
        >
          <Icon name="lucide:chevron-left" class="size-4" />
        </button>
        <select v-model.number="year" :class="SELECT" :aria-label="t('finance.payroll.year.year')">
          <option v-for="option in years.includes(year) ? years : [year, ...years]" :key="option" :value="option">{{ option }}</option>
        </select>
        <button
          type="button"
          class="grid size-9 place-items-center rounded-md border hover:bg-secondary disabled:opacity-40"
          :aria-label="t('finance.payroll.year.next')"
          :disabled="year >= thisYear"
          @click="year = year + 1"
        >
          <Icon name="lucide:chevron-right" class="size-4" />
        </button>
      </div>
      <p class="ml-auto text-xs text-muted-foreground">{{ t('finance.payroll.year.hint') }}</p>
    </div>

    <p v-if="!employeeId" class="px-5 py-12 text-center text-sm text-muted-foreground">{{ t('finance.payroll.payForm.choose') }}</p>

    <div v-else-if="error" class="px-5 py-10 text-center">
      <p class="text-sm font-medium">{{ t('finance.payroll.year.loadFailed') }}</p>
      <button type="button" class="mt-3 rounded-md border px-3 py-1.5 text-sm hover:bg-secondary" @click="refresh()">
        {{ t('common.actions.retry') }}
      </button>
    </div>

    <div v-else-if="pending && !result" class="space-y-2 p-4" aria-busy="true">
      <div v-for="n in 6" :key="n" class="h-8 rounded bg-muted" />
    </div>

    <div v-else-if="result" class="overflow-x-auto" :class="pending ? 'opacity-70' : ''">
      <table class="w-full min-w-[1000px] text-sm">
        <thead class="border-b bg-muted/40">
          <tr>
            <th :class="TH" class="text-left">{{ t('finance.payroll.year.columns.month') }}</th>
            <th :class="TH">{{ t('finance.payroll.year.columns.dayRate') }}</th>
            <th :class="TH">{{ t('finance.payroll.columns.salary') }}</th>
            <th :class="TH">{{ t('finance.payroll.year.columns.worked') }}</th>
            <th :class="TH">{{ t('finance.payroll.columns.earned') }}</th>
            <th :class="TH">{{ t('finance.payroll.columns.pieceWork') }}</th>
            <th :class="TH">{{ t('finance.payroll.columns.bonuses') }}</th>
            <th :class="TH">{{ t('finance.payroll.columns.penalties') }}</th>
            <th :class="TH">{{ t('finance.payroll.columns.advances') }}</th>
            <th :class="TH">{{ t('finance.payroll.columns.net') }}</th>
            <th :class="TH">{{ t('finance.payroll.columns.paid') }}</th>
            <th :class="TH">{{ t('finance.payroll.columns.remaining') }}</th>
          </tr>
        </thead>
        <tbody class="divide-y">
          <tr v-for="month in result.months" :key="month.period" :class="month.future ? 'text-muted-foreground' : 'hover:bg-secondary/40'">
            <td class="whitespace-nowrap px-3 py-2.5 text-left">
              <span v-if="month.future">{{ monthOf(month.period) }}</span>
              <button
                v-else
                type="button"
                class="font-medium underline-offset-2 hover:underline"
                :title="t('finance.payroll.person.open', { name: result.employee.name })"
                @click="emit('open', result.employee.id, month.period)"
              >
                {{ monthOf(month.period) }}
              </button>
            </td>
            <template v-if="month.future">
              <td colspan="11" class="px-3 py-2.5 text-right text-xs">{{ t('finance.payroll.year.future') }}</td>
            </template>
            <template v-else>
              <td :class="TD">{{ money(month.dayRate, month.currency) }}</td>
              <td :class="TD">{{ money(month.salary, month.currency) }}</td>
              <td :class="TD">
                {{ hours(month.workedMinutes) }}
                <span class="text-muted-foreground">/ {{ hours(month.normMinutes) }}</span>
              </td>
              <td :class="TD">{{ money(month.earned, month.currency) }}</td>
              <td :class="TD" class="text-emerald-700 dark:text-emerald-400">{{ money(month.pieceWork, month.currency) }}</td>
              <td :class="TD" class="text-emerald-700 dark:text-emerald-400">{{ money(month.bonuses, month.currency) }}</td>
              <td :class="TD" class="text-destructive">{{ money(month.fines, month.currency) }}</td>
              <td :class="TD">{{ money(month.advances, month.currency) }}</td>
              <td :class="[TD, 'font-medium', month.net < 0 ? 'text-destructive' : '']">{{ money(month.net, month.currency) }}</td>
              <td :class="TD" class="text-emerald-700 dark:text-emerald-400">{{ money(month.paid, month.currency) }}</td>
              <td :class="[TD, 'font-semibold', month.remaining < 0 ? 'text-destructive' : '']">{{ money(month.remaining, month.currency) }}</td>
            </template>
          </tr>
        </tbody>
        <tfoot v-if="result.totals.currency" class="border-t-2">
          <tr class="bg-secondary/30 font-medium">
            <td class="px-3 py-3 text-left">{{ t('finance.payroll.year.total', { year: result.year }) }}</td>
            <td :class="TD" />
            <td :class="TD" />
            <td :class="TD">{{ hours(result.totals.workedMinutes) }}</td>
            <td :class="TD">{{ money(result.totals.earned, result.totals.currency) }}</td>
            <td :class="TD">{{ money(result.totals.pieceWork, result.totals.currency) }}</td>
            <td :class="TD">{{ money(result.totals.bonuses, result.totals.currency) }}</td>
            <td :class="TD">{{ money(result.totals.fines, result.totals.currency) }}</td>
            <td :class="TD">{{ money(result.totals.advances, result.totals.currency) }}</td>
            <td :class="TD">{{ money(result.totals.net, result.totals.currency) }}</td>
            <td :class="TD">{{ money(result.totals.paid, result.totals.currency) }}</td>
            <td :class="TD" class="font-semibold">{{ money(result.totals.remaining, result.totals.currency) }}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  </section>
</template>
