<script setup lang="ts">
import type { Column } from '~/components/DataTable.vue'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '~/components/ui/dropdown-menu'
import { apiErrorMessage, apiRequest, useListResource } from '~/composables/useApi'
import { useEntityCrud } from '~/composables/useEntityCrud'
import { useFilterOptions } from '~/composables/useFilterOptions'
import { PAYROLL_FORM } from '~/utils/entity-forms'
import { monthInline, monthTitle as formatMonthTitle } from '~/utils/finance-period'
import { PERMISSION } from '@astir/types'
import { useAuthStore } from '~/stores/auth'
import MyMonthCard from '~/components/finance/MyMonthCard.vue'
import PayrollPayouts from '~/components/finance/PayrollPayouts.vue'
import PayrollPerson from '~/components/finance/PayrollPerson.vue'
import PayrollYear from '~/components/finance/PayrollYear.vue'
import PayrollPayForm from '~/components/finance/PayrollPayForm.vue'
import PayrollPieceWork from '~/components/finance/PayrollPieceWork.vue'

/**
 * «Зарплата» (client item 7), laid out in tabs the way the studio's old
 * system had it:
 *
 * - «Месяц» — everyone's calculation for a month (salary, day rate, hours,
 *   earned, added, withheld, paid, left);
 * - «Сотрудник за год» — one person, twelve months;
 * - «Выдать зарплату» — record cash handed out, any sum;
 * - «Записи» — advances, fines, bonuses and deductions themselves.
 *
 * A name (or a month of the year) opens that employee's card. Somebody with
 * only the own-payroll right sees just their own card — «Моя зарплата».
 */
const { t } = useI18n()

useHead({ title: computed(() => t('finance.payroll.title')) })

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()

const canViewAll = computed(() => auth.can(PERMISSION.PAYROLL_VIEW))
const canManage = computed(() => auth.can(PERMISSION.PAYROLL_MANAGE))
const ownOnly = computed(() => !canViewAll.value)

const thisMonth = new Date().toISOString().slice(0, 7)
const isPeriod = (value: unknown) => typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value)

const period = ref(isPeriod(route.query.period) ? String(route.query.period) : thisMonth)
const ALL_TABS = ['month', 'year', 'piecework', 'pay', 'entries'] as const
type Tab = typeof ALL_TABS[number]
/** Paying out is for whoever manages payroll; the rest only read. */
const tabs = computed<Tab[]>(() => ALL_TABS.filter(key => key !== 'pay' || canManage.value))
const tab = ref<Tab>(tabs.value.includes(route.query.tab as Tab) ? route.query.tab as Tab : 'month')
const TAB_ICON: Record<Tab, string> = {
  month: 'lucide:table',
  year: 'lucide:calendar-range',
  piecework: 'lucide:puzzle',
  pay: 'lucide:hand-coins',
  entries: 'lucide:list'
}
const page = ref(Number(route.query.page ?? 1))
const employeeId = ref(String(route.query.employeeId ?? ''))
/** Whose card is open; empty shows the tabs. */
const person = ref(canViewAll.value ? String(route.query.person ?? '') : '')
const type = ref(String(route.query.type ?? ''))
const status = ref(String(route.query.status ?? ''))
const yearEmployee = ref(String(route.query.yearEmployee ?? ''))
const year = ref(/^\d{4}$/.test(String(route.query.year ?? '')) ? Number(route.query.year) : Number(thisMonth.slice(0, 4)))

/** A name in «Месяц» or a month in «Сотрудник за год» opens that person's card. */
function openPerson(id: string, month?: string) {
  if (!id) return
  if (month) period.value = month
  person.value = id
}

function closePerson() {
  person.value = ''
}

/* Filters live in the URL so a filtered month can be sent as a link. */
watch([period, tab, employeeId, person, type, status, page, yearEmployee, year], () => {
  router.replace({
    query: {
      period: period.value,
      tab: tab.value === 'month' ? undefined : tab.value,
      employeeId: employeeId.value || undefined,
      person: person.value || undefined,
      // The card's own sub-tab survives only while the card stays open.
      view: person.value ? route.query.view : undefined,
      type: type.value || undefined,
      status: status.value || undefined,
      page: page.value > 1 ? String(page.value) : undefined,
      yearEmployee: tab.value === 'year' && yearEmployee.value ? yearEmployee.value : undefined,
      year: tab.value === 'year' ? String(year.value) : undefined
    }
  })
})

const personName = computed(() => employeeOptions.value.find(option => option.value === person.value)?.label ?? '')

/** A cleared month input falls back to the current month, not to "all time". */
watch(period, value => {
  if (!isPeriod(value)) period.value = thisMonth
})

function shiftMonth(delta: number) {
  const [year, month] = period.value.split('-').map(Number) as [number, number]
  const next = new Date(Date.UTC(year, month - 1 + delta, 1))
  period.value = next.toISOString().slice(0, 7)
}

const monthTitle = computed(() => formatMonthTitle(period.value))

/*
 * Only someone who sees everyone needs to pick a person; for the rest the
 * endpoint would answer 403, so it is not asked at all.
 */
const employeeOptions = canViewAll.value
  ? useFilterOptions<{ id: string, name: string }>('/api/finance/payroll/employees', row => row.name)
  : computed<{ value: string, label: string }[]>(() => [])

const filters = computed(() => ({
  page: page.value,
  limit: 20,
  period: period.value,
  employeeId: employeeId.value || undefined,
  type: type.value || undefined,
  status: status.value || undefined
}))

interface Person { id: string, firstName: string, lastName: string }

interface PayrollRow {
  id: string
  employeeId: string
  type: string
  status: string
  amount: string
  currency: string
  date: string
  period: string
  lateMinutes: number | null
  reason: string | null
  source: string
  externalId: string | null
  employee: { id: string, position: string, user: Person }
  createdBy: Person | null
  approvedBy: Person | null
  approvedAt: string | null
  paidAt: string | null
}

const { items, meta, pending, errorMessage, refresh } =
  useListResource<PayrollRow>('/api/finance/payroll', filters as never)

watch([period, employeeId, type, status], () => { page.value = 1 })

const summaryRef = ref<{ refresh: () => Promise<unknown> } | null>(null)

const payoutsRef = ref<{ refresh: () => Promise<unknown> } | null>(null)

/** A payout moves entries to «Выплачено», so the entries list changes too. */
async function refreshPayouts() {
  await Promise.all([refresh(), payoutsRef.value?.refresh()])
}

async function refreshAll() {
  await Promise.all([refresh(), summaryRef.value?.refresh(), payoutsRef.value?.refresh()])
}

const crud = useEntityCrud({
  endpoint: '/api/finance/payroll',
  refresh: refreshAll,
  entityLabel: () => t('finance.payroll.entity'),
  nameOf: row => describe(row as PayrollRow)
})

function describe(row: PayrollRow) {
  return enumLabel(PAYROLL_LISTED_TYPE_LABEL, row.type) + ' · ' +
    fullName(row.employee.user) + ' · ' + formatMoney(Number(row.amount), row.currency)
}

/** Amount with the sign the type gives it, so the column reads at a glance. */
function signedAmount(row: PayrollRow) {
  const sign = PAYROLL_ACCRUAL_TYPES.has(row.type) ? '+' : '−'
  return sign + ' ' + formatMoney(Number(row.amount), row.currency)
}

/* ---- status transitions ---- */

/** `action` names a message under finance.payroll.actions. */
interface Transition { to: string, action: string, icon: string }

/** Mirrors the API's allowed moves; the API is still the one that decides. */
const TRANSITIONS: Record<string, Transition[]> = {
  DRAFT: [
    { to: 'APPROVED', action: 'approve', icon: 'lucide:check' },
    { to: 'CANCELLED', action: 'cancel', icon: 'lucide:ban' }
  ],
  APPROVED: [
    { to: 'PAID', action: 'markPaid', icon: 'lucide:banknote' },
    { to: 'DRAFT', action: 'backToDraft', icon: 'lucide:undo-2' },
    { to: 'CANCELLED', action: 'cancel', icon: 'lucide:ban' }
  ],
  PAID: [{ to: 'APPROVED', action: 'unmarkPaid', icon: 'lucide:undo-2' }],
  CANCELLED: [{ to: 'DRAFT', action: 'restoreDraft', icon: 'lucide:rotate-ccw' }]
}

/*
 * An entry written by a task follows the task: here it can only be marked
 * paid or unmarked. Taking it back is done on the task (its status or price).
 */
function movesFor(row: PayrollRow) {
  const moves = TRANSITIONS[row.status] ?? []
  return row.source === 'TASK' ? moves.filter(move => move.to === 'PAID' || move.action === 'unmarkPaid') : moves
}

const busyId = ref('')
const actionError = ref('')

async function moveTo(row: PayrollRow, to: string) {
  busyId.value = row.id
  actionError.value = ''
  try {
    await apiRequest('/api/finance/payroll/' + row.id + '/status', { method: 'POST', body: { status: to } })
    await refreshAll()
  } catch (err) {
    actionError.value = apiErrorMessage(err, t('finance.payroll.statusFailed'))
  } finally {
    busyId.value = ''
  }
}

const isDeletable = (row: PayrollRow) => row.status === 'DRAFT' || row.status === 'CANCELLED'

const columns = computed<Column[]>(() => [
  { key: 'date', label: t('finance.common.date'), width: '10%' },
  ...(ownOnly.value ? [] : [{ key: 'employee', label: t('finance.common.employee'), width: '18%' }]),
  { key: 'type', label: t('finance.payroll.columns.type'), width: '16%' },
  { key: 'reason', label: t('finance.payroll.columns.reason'), width: ownOnly.value ? '36%' : '24%' },
  { key: 'amount', label: t('finance.common.amount'), width: '13%', numeric: true },
  { key: 'status', label: t('finance.common.status'), width: '11%' },
  ...(canManage.value ? [{ key: 'actions', label: '', width: '56px' }] : [])
])

const SELECT = 'h-9 rounded-md border bg-background px-2.5 text-sm outline-none focus:border-ring'
</script>

<template>
  <div class="mx-auto max-w-7xl px-4 py-8 sm:px-6">
    <FinanceTabs />

    <header class="mb-6">
      <template v-if="person">
        <button
          type="button"
          class="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          @click="closePerson()"
        >
          <Icon name="lucide:arrow-left" class="size-4" />
          {{ t('finance.payroll.person.back') }}
        </button>
        <h1 class="mt-2 text-2xl font-semibold tracking-tight">{{ personName || t('finance.payroll.title') }}</h1>
      </template>
      <template v-else>
        <h1 class="text-2xl font-semibold tracking-tight">
          {{ ownOnly ? t('finance.payroll.person.myTitle') : t('finance.payroll.title') }}
        </h1>
        <p class="mt-1 text-sm text-muted-foreground">
          <template v-if="ownOnly">{{ t('finance.payroll.introOwn') }}</template>
          <template v-else>{{ t('finance.payroll.intro') }}</template>
        </p>
      </template>

      <div
        v-if="!ownOnly && !person"
        class="mt-4 overflow-x-auto"
        role="tablist"
        :aria-label="t('finance.payroll.view')"
      >
        <div class="inline-flex min-w-max rounded-lg border bg-card p-1">
          <button
            v-for="key in tabs"
            :key="key"
            type="button"
            role="tab"
            class="inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-sm"
            :class="tab === key
              ? 'bg-primary font-medium text-primary-foreground'
              : 'text-muted-foreground hover:bg-secondary hover:text-foreground'"
            :aria-selected="tab === key"
            @click="tab = key"
          >
            <Icon :name="TAB_ICON[key]" class="size-4" />
            {{ t('finance.payroll.sections.' + key) }}
          </button>
        </div>
      </div>

      <div
        v-if="ownOnly || person || tab === 'month' || tab === 'entries' || tab === 'piecework'"
        class="mt-4 flex flex-wrap items-center justify-between gap-3"
      >
        <div class="flex items-center gap-1.5">
          <button
            type="button"
            class="grid size-9 place-items-center rounded-md border hover:bg-secondary"
            :aria-label="t('finance.payroll.previousMonth')"
            @click="shiftMonth(-1)"
          >
            <Icon name="lucide:chevron-left" class="size-4" />
          </button>
          <input
            v-model="period"
            type="month"
            :class="SELECT"
            :aria-label="t('finance.payroll.month')"
          >
          <button
            type="button"
            class="grid size-9 place-items-center rounded-md border hover:bg-secondary"
            :aria-label="t('finance.payroll.nextMonth')"
            @click="shiftMonth(1)"
          >
            <Icon name="lucide:chevron-right" class="size-4" />
          </button>
          <span class="ml-2 text-sm text-muted-foreground">{{ monthTitle }}</span>
        </div>

        <button
          v-if="canManage && !person && tab === 'entries'"
          type="button"
          class="inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          @click="crud.openCreate()"
        >
          <Icon name="lucide:plus" class="size-4" />
          {{ t('finance.payroll.create') }}
        </button>
      </div>
    </header>

    <p
      v-if="actionError"
      role="alert"
      class="mb-4 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-sm text-destructive"
    >
      {{ actionError }}
    </p>

    <!-- «Моя зарплата», or the card an administrator opened from a name. -->
    <template v-if="ownOnly || person">
      <PayrollPerson
        :period="period"
        :employee-id="person"
        :own-only="ownOnly"
        :can-manage="canManage"
      />
      <!-- One's own priced tasks: what was earned piece by piece and what is still to come. -->
      <section v-if="ownOnly" class="mt-8">
        <h2 class="mb-2 text-lg font-semibold tracking-tight">{{ t('finance.payroll.sections.piecework') }}</h2>
        <PayrollPieceWork :period="period" own-only :employee-options="[]" />
      </section>
    </template>

    <PayrollPieceWork
      v-else-if="tab === 'piecework'"
      :period="period"
      :own-only="false"
      :employee-options="employeeOptions"
    />

    <template v-else-if="tab === 'month'">
      <MyMonthCard :period="period" class="mb-4" />

      <FinancePayrollSummary
        ref="summaryRef"
        :period="period"
        :can-manage="canManage"
        :own-only="ownOnly"
        @open-days="openPerson"
        @paid="refreshPayouts"
      />

      <PayrollPayouts
        ref="payoutsRef"
        :period="period"
        :can-manage="canManage"
        :own-only="ownOnly"
        @changed="refreshAll"
      />
    </template>

    <PayrollYear
      v-else-if="tab === 'year'"
      v-model:employee-id="yearEmployee"
      v-model:year="year"
      :employee-options="employeeOptions"
      @open="openPerson"
    />

    <PayrollPayForm
      v-else-if="tab === 'pay'"
      :employee-options="employeeOptions"
      :initial-period="period"
      :initial-employee-id="employeeId"
      @paid="refresh()"
    />

    <template v-else>
      <div class="mb-3 flex flex-wrap gap-2">
        <select v-if="canViewAll" v-model="employeeId" :class="SELECT" :aria-label="t('finance.common.employee')">
          <option value="">{{ t('finance.filters.allEmployees') }}</option>
          <option v-for="option in employeeOptions" :key="option.value" :value="option.value">
            {{ option.label }}
          </option>
        </select>
        <select v-model="type" :class="SELECT" :aria-label="t('finance.payroll.entryType')">
          <option value="">{{ t('finance.filters.allTypes') }}</option>
          <option v-for="(label, value) in PAYROLL_LISTED_TYPE_LABEL" :key="value" :value="value">{{ label }}</option>
        </select>
        <select v-model="status" :class="SELECT" :aria-label="t('finance.common.status')">
          <option value="">{{ t('finance.filters.allStatuses') }}</option>
          <template v-for="(label, value) in PAYROLL_STATUS_LABEL" :key="value">
            <option v-if="!(ownOnly && value === 'DRAFT')" :value="value">{{ label }}</option>
          </template>
        </select>
        <span class="self-center text-sm text-muted-foreground">{{ t('finance.count.records', meta.total) }}</span>
      </div>

      <DataTable
        :columns="columns"
        :rows="items"
        :meta="meta"
        :pending="pending"
        :error-message="errorMessage"
        empty-icon="lucide:hand-coins"
        :empty-title="t('finance.payroll.empty')"
        :empty-body="t('finance.payroll.emptyBody')"
        @update:page="page = $event"
        @retry="refresh"
      >
        <template #cell-date="{ row }">{{ formatDay(row.date) }}</template>
        <template #cell-employee="{ row }">
          <p class="font-medium">{{ fullName(row.employee.user) }}</p>
          <p class="text-xs text-muted-foreground">{{ row.employee.position }}</p>
        </template>
        <template #cell-type="{ row }">
          {{ enumLabel(PAYROLL_LISTED_TYPE_LABEL, row.type) }}
          <p v-if="row.type === 'LATENESS' && row.lateMinutes" class="text-xs text-muted-foreground">
            {{ t('finance.payroll.lateMinutes', { minutes: row.lateMinutes }) }}
          </p>
          <p v-if="row.source !== 'MANUAL'" class="text-xs text-muted-foreground">
            {{ enumLabel(PAYROLL_SOURCE_LABEL, row.source) }}
          </p>
        </template>
        <template #cell-reason="{ row }">
          <span v-if="row.reason" class="line-clamp-2">{{ row.reason }}</span>
          <span v-else class="text-muted-foreground">—</span>
          <p v-if="row.period !== row.date.slice(0, 7)" class="text-xs text-muted-foreground">
            {{ t('finance.payroll.settlesIn', { month: monthInline(row.period) }) }}
          </p>
        </template>
        <template #cell-amount="{ row }">
          <span
            class="tabular-nums"
            :class="[
              PAYROLL_ACCRUAL_TYPES.has(row.type) ? 'text-emerald-700 dark:text-emerald-400' : '',
              row.status === 'CANCELLED' ? 'line-through opacity-60' : ''
            ]"
          >
            {{ signedAmount(row) }}
          </span>
        </template>
        <template #cell-status="{ row }">
          <StatusBadge :status="row.status" kind="payroll" />
          <p v-if="row.approvedBy && row.status !== 'DRAFT'" class="mt-0.5 text-[11px] text-muted-foreground">
            {{ fullName(row.approvedBy) }}
          </p>
        </template>
        <template #cell-actions="{ row }">
          <DropdownMenu>
            <DropdownMenuTrigger as-child>
              <button
                type="button"
                class="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground disabled:opacity-50"
                :aria-label="t('finance.payroll.actionsAria', { entry: describe(row) })"
                :disabled="busyId === row.id"
              >
                <Icon :name="busyId === row.id ? 'lucide:loader-circle' : 'lucide:ellipsis'" class="size-4" :class="busyId === row.id ? 'animate-spin' : ''" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" class="w-56">
              <DropdownMenuItem
                v-for="move in movesFor(row)"
                :key="move.to"
                @select="moveTo(row, move.to)"
              >
                <Icon :name="move.icon" class="size-4" />
                {{ t('finance.payroll.actions.' + move.action) }}
              </DropdownMenuItem>
              <template v-if="row.status === 'DRAFT' || isDeletable(row)">
                <DropdownMenuSeparator />
                <DropdownMenuItem v-if="row.status === 'DRAFT'" @select="crud.openEdit(row)">
                  <Icon name="lucide:pencil" class="size-4" />
                  {{ t('common.actions.edit') }}
                </DropdownMenuItem>
                <DropdownMenuItem v-if="isDeletable(row)" variant="destructive" @select="crud.askDelete(row)">
                  <Icon name="lucide:trash-2" class="size-4" />
                  {{ t('common.actions.delete') }}
                </DropdownMenuItem>
              </template>
            </DropdownMenuContent>
          </DropdownMenu>
        </template>
      </DataTable>
    </template>

    <EntityCrudHost
      :crud="crud"
      :config="PAYROLL_FORM"
      :delete-detail="t('finance.payroll.deleteDetail')"
    />
  </div>
</template>
