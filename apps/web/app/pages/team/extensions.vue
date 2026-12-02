<script setup lang="ts">
import type { Column } from '~/components/DataTable.vue'
import { useListResource } from '~/composables/useApi'
import { useTaskPanels } from '~/composables/useTaskPanels'
import { monthTitle as formatMonthTitle } from '~/utils/finance-period'

/**
 * «Доп. дни» — the old system's «Bonus kunlar»: how many extra days each
 * person took on their deadlines this month, out of the allowance, and the
 * log of every move (task, from, to, who, whether later tasks moved too).
 */
const { t } = useI18n()
useHead({ title: computed(() => t('production.extensions.pageTitle')) })

const route = useRoute()
const router = useRouter()
const panels = useTaskPanels()

const thisMonth = new Date().toISOString().slice(0, 7)
const period = ref(/^\d{4}-\d{2}$/.test(String(route.query.period ?? '')) ? String(route.query.period) : thisMonth)
const userId = ref(String(route.query.userId ?? ''))
const page = ref(1)

watch([period, userId], () => {
  page.value = 1
  router.replace({ query: { period: period.value === thisMonth ? undefined : period.value, userId: userId.value || undefined } })
})

function shiftMonth(delta: number) {
  const [y, m] = period.value.split('-').map(Number) as [number, number]
  period.value = new Date(Date.UTC(y, m - 1 + delta, 1)).toISOString().slice(0, 7)
}

interface BoardRow { userId: string, name: string, position: string, used: number, remaining: number, granted: number, times: number }
const boardQuery = computed(() => ({ period: period.value }))
const { data: boardData, pending: boardPending } = useFetch<{ data: { period: string, limit: number, rows: BoardRow[] } }>(
  '/api/tasks/extensions/board',
  { query: boardQuery, credentials: 'include', watch: [boardQuery] }
)
const board = computed(() => boardData.value?.data ?? null)

interface LogRow {
  id: string
  days: number
  oldDeadline: string
  newDeadline: string
  granted: boolean
  reason: string | null
  createdAt: string
  shiftedTaskIds: string[]
  task: { id: string, title: string, project: { id: string, code: string } | null }
  user: { id: string, firstName: string, lastName: string } | null
  createdBy: { id: string, firstName: string, lastName: string } | null
}
const filters = computed(() => ({ page: page.value, limit: 25, period: period.value, userId: userId.value || undefined }))
const { items, meta, pending, errorMessage, refresh } = useListResource<LogRow>('/api/tasks/extensions', filters as never)
watch(() => panels.changes.value, () => refresh())

const columns = computed<Column[]>(() => [
  { key: 'date', label: t('production.extensions.columns.date'), width: '12%' },
  { key: 'person', label: t('production.extensions.columns.person'), width: '18%' },
  { key: 'task', label: t('production.extensions.columns.task'), width: '28%' },
  { key: 'days', label: t('production.extensions.columns.days'), width: '8%', numeric: true },
  { key: 'move', label: t('production.extensions.columns.move'), width: '18%' },
  { key: 'by', label: t('production.extensions.columns.by'), width: '16%' }
])

const name = (person: { firstName: string, lastName: string } | null) => person ? person.firstName + ' ' + person.lastName : '—'
</script>

<template>
  <div class="mx-auto max-w-7xl px-4 py-8 sm:px-6">
    <header class="mb-6">
      <p class="text-xs font-medium uppercase tracking-[0.18em] text-muted-foreground">{{ t('team.eyebrow') }}</p>
      <h1 class="mt-1.5 text-2xl font-semibold tracking-tight">{{ t('production.extensions.pageTitle') }}</h1>
      <p class="mt-1 max-w-2xl text-sm text-muted-foreground">{{ t('production.extensions.pageIntro', { limit: board?.limit ?? 0 }) }}</p>
      <div class="mt-4 flex items-center gap-1.5">
        <button type="button" class="grid size-9 place-items-center rounded-md border hover:bg-secondary" :aria-label="t('finance.payroll.previousMonth')" @click="shiftMonth(-1)">
          <Icon name="lucide:chevron-left" class="size-4" />
        </button>
        <input v-model="period" type="month" class="h-9 rounded-md border bg-background px-2.5 text-sm outline-none focus:border-ring" :aria-label="t('finance.payroll.month')">
        <button type="button" class="grid size-9 place-items-center rounded-md border hover:bg-secondary" :aria-label="t('finance.payroll.nextMonth')" @click="shiftMonth(1)">
          <Icon name="lucide:chevron-right" class="size-4" />
        </button>
        <span class="ml-2 text-sm text-muted-foreground">{{ formatMonthTitle(period) }}</span>
      </div>
    </header>

    <section class="mb-8 overflow-hidden rounded-xl border bg-card" :class="boardPending ? 'opacity-70' : ''">
      <div class="overflow-x-auto">
        <table class="w-full min-w-[640px] text-sm">
          <thead class="border-b bg-muted/40">
            <tr>
              <th class="px-4 py-2.5 text-left text-xs font-medium text-muted-foreground">{{ t('production.extensions.columns.person') }}</th>
              <th class="px-4 py-2.5 text-left text-xs font-medium text-muted-foreground">{{ t('production.extensions.columns.allowance', { limit: board?.limit ?? 0 }) }}</th>
              <th class="px-4 py-2.5 text-right text-xs font-medium text-muted-foreground">{{ t('production.extensions.columns.remaining') }}</th>
              <th class="px-4 py-2.5 text-right text-xs font-medium text-muted-foreground">{{ t('production.extensions.columns.grantedDays') }}</th>
            </tr>
          </thead>
          <tbody class="divide-y">
            <tr v-for="row in board?.rows ?? []" :key="row.userId" class="hover:bg-secondary/40">
              <td class="px-4 py-2.5">
                <button type="button" class="text-left font-medium underline-offset-2 hover:underline" @click="userId = userId === row.userId ? '' : row.userId">
                  {{ row.name }}
                </button>
                <p class="text-xs text-muted-foreground">{{ row.position }}</p>
              </td>
              <td class="px-4 py-2.5">
                <!-- One box per allowance day, filled as days are taken: «Bonus 1 … Bonus 4». -->
                <span class="inline-flex gap-1" :aria-label="t('production.extensions.allowance', { used: row.used, limit: board?.limit ?? 0 })">
                  <span
                    v-for="n in board?.limit ?? 0"
                    :key="n"
                    class="size-4 rounded-sm border"
                    :class="n <= row.used ? 'border-primary bg-primary' : 'bg-background'"
                  />
                </span>
              </td>
              <td class="px-4 py-2.5 text-right tabular-nums">{{ row.remaining }}</td>
              <td class="px-4 py-2.5 text-right tabular-nums text-muted-foreground">{{ row.granted || '—' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <div class="mb-3 flex flex-wrap items-center gap-2">
      <h2 class="text-lg font-semibold tracking-tight">{{ t('production.extensions.log') }}</h2>
      <button
        v-if="userId"
        type="button"
        class="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs hover:bg-secondary"
        @click="userId = ''"
      >
        {{ board?.rows.find(row => row.userId === userId)?.name ?? '' }}
        <Icon name="lucide:x" class="size-3" />
      </button>
    </div>

    <DataTable
      :columns="columns"
      :rows="items"
      :meta="meta"
      :pending="pending"
      :error-message="errorMessage"
      empty-icon="lucide:calendar-plus"
      :empty-title="t('production.extensions.empty')"
      :empty-body="t('production.extensions.emptyBody')"
      @update:page="page = $event"
      @retry="refresh"
    >
      <template #cell-date="{ row }">{{ formatDateTime(row.createdAt) }}</template>
      <template #cell-person="{ row }">{{ name(row.user) }}</template>
      <template #cell-task="{ row }">
        <button type="button" class="text-left font-medium underline-offset-2 hover:underline" @click="panels.openTask(row.task.id)">
          {{ row.task.title }}
        </button>
        <p v-if="row.task.project" class="text-xs text-muted-foreground">{{ row.task.project.code }}</p>
        <p v-if="row.reason" class="text-xs text-muted-foreground">{{ row.reason }}</p>
      </template>
      <template #cell-days="{ row }">+{{ row.days }}</template>
      <template #cell-move="{ row }">
        {{ formatDay(row.oldDeadline) }} → {{ formatDay(row.newDeadline) }}
        <p v-if="row.shiftedTaskIds.length > 0" class="text-xs text-muted-foreground">
          {{ t('production.extensions.shifted', row.shiftedTaskIds.length) }}
        </p>
      </template>
      <template #cell-by="{ row }">
        {{ name(row.createdBy) }}
        <p v-if="row.granted" class="text-xs text-muted-foreground">{{ t('production.extensions.granted') }}</p>
      </template>
    </DataTable>
  </div>
</template>
