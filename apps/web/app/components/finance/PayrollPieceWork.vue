<script setup lang="ts">
import type { Column } from '~/components/DataTable.vue'
import { useListResource } from '~/composables/useApi'
import { useFilterOptions, type FilterOption } from '~/composables/useFilterOptions'
import { useTaskPanels } from '~/composables/useTaskPanels'

/**
 * «Сдельная оплата» — the old system's «Ishbay» table: priced tasks with
 * their grade, stage, project, person and price, whether the task was
 * accepted and whether its price was paid out.
 *
 * A month lists the tasks accepted into it; «За всё время» lists every
 * priced task, open ones too, so a manager sees what is still to be earned.
 * A row opens the task, where grade and price are changed.
 */
const props = defineProps<{
  period: string
  ownOnly: boolean
  employeeOptions: FilterOption[]
}>()

const { t } = useI18n()
const panels = useTaskPanels()

interface PieceRow {
  id: string
  title: string
  status: string
  grade: string | null
  price: number
  priceCurrency: string
  project: { id: string, code: string, name: string } | null
  stage: { id: string, name: string } | null
  shot: { id: string, code: string } | null
  assignee: { id: string, firstName: string, lastName: string } | null
  payrollEntry: { id: string, status: string, period: string, approvedAt: string | null, paidAt: string | null } | null
}

const allTime = ref(false)
const employeeId = ref('')
const projectId = ref('')
const state = ref('')
const page = ref(1)

const projectOptions = props.ownOnly
  ? computed<FilterOption[]>(() => [])
  : useFilterOptions<{ id: string, code: string, name: string }>('/api/projects', row => row.code + ' · ' + row.name)

const filters = computed(() => ({
  page: page.value,
  limit: 25,
  period: allTime.value ? undefined : props.period,
  employeeId: employeeId.value || undefined,
  projectId: projectId.value || undefined,
  state: state.value || undefined
}))
watch([() => props.period, allTime, employeeId, projectId, state], () => { page.value = 1 })

const { items, meta, summary, pending, errorMessage, refresh } =
  useListResource<PieceRow, { totals: { currency: string, amount: number }[] }>('/api/finance/payroll/piecework', filters as never)

/* A task changed in its panel may have been re-priced or accepted. */
watch(() => panels.changes.value, () => refresh())

/** What became of the price, in the old system's words: in progress, accepted, paid. */
function payState(row: PieceRow) {
  if (row.payrollEntry?.status === 'PAID') return 'paid'
  if (row.payrollEntry?.status === 'APPROVED') return 'unpaid'
  return 'open'
}
const STATE_TONE: Record<string, string> = {
  paid: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400',
  unpaid: 'bg-amber-500/15 text-amber-700 dark:text-amber-400',
  open: 'bg-secondary text-muted-foreground'
}

const columns = computed<Column[]>(() => [
  { key: 'task', label: t('finance.payroll.pieceWork.columns.task'), width: '26%' },
  { key: 'grade', label: t('finance.payroll.pieceWork.columns.grade'), width: '7%' },
  { key: 'stage', label: t('finance.payroll.pieceWork.columns.stage'), width: '16%' },
  ...(props.ownOnly ? [] : [{ key: 'assignee', label: t('finance.common.employee'), width: '16%' }]),
  { key: 'price', label: t('finance.payroll.pieceWork.columns.price'), width: '13%', numeric: true },
  { key: 'status', label: t('finance.payroll.pieceWork.columns.taskStatus'), width: '11%' },
  { key: 'pay', label: t('finance.payroll.pieceWork.columns.pay'), width: '11%' }
])

const SELECT = 'h-9 rounded-md border bg-background px-2.5 text-sm outline-none focus:border-ring'
</script>

<template>
  <section>
    <p class="mb-3 text-sm text-muted-foreground">{{ t('finance.payroll.pieceWork.intro') }}</p>

    <div class="mb-3 flex flex-wrap items-center gap-2">
      <label class="inline-flex h-9 items-center gap-2 rounded-md border px-3 text-sm">
        <input v-model="allTime" type="checkbox" class="size-4">
        {{ t('finance.payroll.pieceWork.allTime') }}
      </label>
      <select v-if="!props.ownOnly" v-model="employeeId" :class="SELECT" :aria-label="t('finance.common.employee')">
        <option value="">{{ t('finance.filters.allEmployees') }}</option>
        <option v-for="option in props.employeeOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
      </select>
      <select v-if="!props.ownOnly" v-model="projectId" :class="SELECT" :aria-label="t('finance.payroll.pieceWork.project')">
        <option value="">{{ t('finance.payroll.pieceWork.allProjects') }}</option>
        <option v-for="option in projectOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
      </select>
      <select v-model="state" :class="SELECT" :aria-label="t('finance.payroll.pieceWork.columns.pay')">
        <option value="">{{ t('finance.filters.allStatuses') }}</option>
        <option value="unpaid">{{ t('finance.payroll.pieceWork.state.unpaid') }}</option>
        <option value="paid">{{ t('finance.payroll.pieceWork.state.paid') }}</option>
        <option v-if="allTime" value="open">{{ t('finance.payroll.pieceWork.state.open') }}</option>
      </select>
      <span class="self-center text-sm text-muted-foreground">{{ t('finance.count.records', meta.total) }}</span>
      <span
        v-for="total in summary?.totals ?? []"
        :key="total.currency"
        class="ml-auto self-center text-sm font-medium tabular-nums"
      >
        {{ t('finance.payroll.pieceWork.total', { amount: formatMoney(total.amount, total.currency, 0) }) }}
      </span>
    </div>

    <DataTable
      :columns="columns"
      :rows="items"
      :meta="meta"
      :pending="pending"
      :error-message="errorMessage"
      empty-icon="lucide:puzzle"
      :empty-title="t('finance.payroll.pieceWork.empty')"
      :empty-body="t('finance.payroll.pieceWork.emptyBody')"
      @update:page="page = $event"
      @retry="refresh"
    >
      <template #cell-task="{ row }">
        <button
          type="button"
          class="text-left font-medium underline-offset-2 hover:underline"
          @click="panels.openTask(row.id)"
        >
          {{ row.title }}
        </button>
        <p class="text-xs text-muted-foreground">
          <span v-if="row.project">{{ row.project.code }}</span>
          <span v-if="row.shot" class="font-mono"> · {{ row.shot.code }}</span>
        </p>
      </template>
      <template #cell-grade="{ row }">
        <span v-if="row.grade" class="inline-grid size-6 place-items-center rounded bg-secondary text-xs font-semibold">{{ row.grade }}</span>
        <span v-else class="text-muted-foreground">—</span>
      </template>
      <template #cell-stage="{ row }">
        <span v-if="row.stage">{{ row.stage.name }}</span>
        <span v-else class="text-muted-foreground">—</span>
      </template>
      <template #cell-assignee="{ row }">
        <span v-if="row.assignee">{{ row.assignee.firstName }} {{ row.assignee.lastName }}</span>
        <span v-else class="text-muted-foreground">{{ t('production.task.fields.unassigned') }}</span>
      </template>
      <template #cell-price="{ row }">
        <span class="tabular-nums">{{ formatMoney(row.price, row.priceCurrency, 0) }}</span>
      </template>
      <template #cell-status="{ row }">
        <StatusBadge :status="row.status" />
      </template>
      <template #cell-pay="{ row }">
        <span class="inline-flex rounded px-2 py-0.5 text-xs font-medium" :class="STATE_TONE[payState(row)]">
          {{ t('finance.payroll.pieceWork.state.' + payState(row)) }}
        </span>
      </template>
    </DataTable>
  </section>
</template>
