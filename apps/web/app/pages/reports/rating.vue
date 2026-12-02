<script setup lang="ts">
import { printReport, reportCsvHref } from '~/composables/useReport'

/**
 * «Рейтинг» — the old system's «Rayting»: the team ranked over a period by
 * accepted tasks (and how many on time), uploaded work and attendance. The
 * score is spelled out above the table so nobody has to guess what ranks them.
 */
const { t } = useI18n()
useHead({ title: computed(() => t('team.rating.title')) })

const route = useRoute()
const router = useRouter()

const PERIODS = ['month', 'lastMonth', 'quarter', 'year', 'custom'] as const
type Preset = typeof PERIODS[number]

const iso = (date: Date) => new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
function rangeOf(preset: Preset): [string, string] {
  const now = new Date()
  const y = now.getFullYear()
  const m = now.getMonth()
  if (preset === 'lastMonth') return [iso(new Date(y, m - 1, 1)), iso(new Date(y, m, 0))]
  if (preset === 'quarter') return [iso(new Date(y, m - 2, 1)), iso(now)]
  if (preset === 'year') return [iso(new Date(y, 0, 1)), iso(now)]
  return [iso(new Date(y, m, 1)), iso(now)]
}

const initialPreset = (PERIODS as readonly string[]).includes(String(route.query.period)) ? route.query.period as Preset : 'month'
const preset = ref<Preset>(initialPreset)
const from = ref(String(route.query.from ?? rangeOf(initialPreset)[0]))
const to = ref(String(route.query.to ?? rangeOf(initialPreset)[1]))

watch(preset, value => {
  if (value === 'custom') return
  const [a, b] = rangeOf(value)
  from.value = a
  to.value = b
})
watch([preset, from, to], () => {
  router.replace({ query: { period: preset.value, ...(preset.value === 'custom' ? { from: from.value, to: to.value } : {}) } })
})

interface Row {
  employeeId: string
  name: string
  position: string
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
interface Rating {
  from: string
  to: string
  workingDays: number
  score: { accepted: number, onTime: number, upload: number, dayPresent: number, late: number }
  rows: Row[]
}

const query = computed(() => ({ from: from.value, to: to.value }))
const { data, pending, error, refresh } = useFetch<{ data: Rating }>('/api/reports/rating', {
  query, credentials: 'include', watch: [query]
})
const rating = computed(() => data.value?.data ?? null)
const top = computed(() => Math.max(1, ...(rating.value?.rows ?? []).map(row => row.score)))
const csvHref = computed(() => reportCsvHref('/api/reports/rating', query.value))

const MEDAL = ['text-amber-500', 'text-slate-400', 'text-orange-700']
const TH = 'whitespace-nowrap px-3 py-2.5 text-right text-xs font-medium text-muted-foreground'
const TD = 'whitespace-nowrap px-3 py-2.5 text-right tabular-nums'
</script>

<template>
  <div class="mx-auto max-w-7xl px-4 py-8 sm:px-6">
    <header class="mb-6">
      <p class="text-xs font-medium uppercase tracking-[0.18em] text-muted-foreground">{{ t('finance.reports.eyebrow') }}</p>
      <h1 class="mt-1.5 text-2xl font-semibold tracking-tight">{{ t('team.rating.title') }}</h1>
      <p class="mt-1 max-w-2xl text-sm text-muted-foreground">{{ t('team.rating.intro') }}</p>

      <div class="mt-4 flex flex-wrap items-center gap-2 print:hidden">
        <div class="inline-flex rounded-lg border bg-card p-1" role="tablist" :aria-label="t('team.rating.period')">
          <button
            v-for="key in PERIODS"
            :key="key"
            type="button"
            role="tab"
            class="h-8 rounded-md px-3 text-sm"
            :class="preset === key ? 'bg-primary font-medium text-primary-foreground' : 'text-muted-foreground hover:bg-secondary hover:text-foreground'"
            :aria-selected="preset === key"
            @click="preset = key"
          >
            {{ t('team.rating.periods.' + key) }}
          </button>
        </div>
        <template v-if="preset === 'custom'">
          <input v-model="from" type="date" class="h-9 rounded-md border bg-background px-2.5 text-sm outline-none focus:border-ring" :aria-label="t('finance.reports.from')">
          <input v-model="to" type="date" class="h-9 rounded-md border bg-background px-2.5 text-sm outline-none focus:border-ring" :aria-label="t('finance.reports.to')">
        </template>
        <span class="flex-1" />
        <a :href="csvHref" class="inline-flex h-9 items-center gap-2 rounded-md border px-3 text-sm hover:bg-secondary">
          <Icon name="lucide:download" class="size-4" /> CSV
        </a>
        <button type="button" class="inline-flex h-9 items-center gap-2 rounded-md border px-3 text-sm hover:bg-secondary" @click="printReport()">
          <Icon name="lucide:printer" class="size-4" /> {{ t('finance.reports.print') }}
        </button>
      </div>
    </header>

    <p v-if="rating" class="mb-4 rounded-lg border bg-card px-4 py-3 text-xs text-muted-foreground">
      {{ t('team.rating.formula', {
        accepted: rating.score.accepted,
        onTime: rating.score.onTime,
        upload: rating.score.upload,
        day: rating.score.dayPresent,
        late: Math.abs(rating.score.late)
      }) }}
      · {{ formatDay(rating.from) }} — {{ formatDay(rating.to) }}
      · {{ t('team.rating.workingDays', { n: rating.workingDays }) }}
    </p>

    <div v-if="error" class="rounded-xl border bg-card px-5 py-10 text-center">
      <p class="text-sm">{{ t('finance.reports.failed') }}</p>
      <button type="button" class="mt-3 rounded-md border px-3 py-1.5 text-sm hover:bg-secondary" @click="refresh()">{{ t('common.actions.retry') }}</button>
    </div>

    <div v-else-if="rating" class="overflow-x-auto rounded-xl border bg-card" :class="pending ? 'opacity-70' : ''">
      <table class="w-full min-w-[900px] text-sm">
        <thead class="border-b bg-muted/40">
          <tr>
            <th :class="TH" class="w-12 text-left">#</th>
            <th :class="TH" class="text-left">{{ t('team.rating.csv.name') }}</th>
            <th :class="TH" class="w-48 text-left">{{ t('team.rating.csv.score') }}</th>
            <th :class="TH">{{ t('team.rating.csv.accepted') }}</th>
            <th :class="TH">{{ t('team.rating.csv.onTime') }}</th>
            <th :class="TH">{{ t('team.rating.csv.uploads') }}</th>
            <th :class="TH">{{ t('team.rating.csv.daysPresent') }}</th>
            <th :class="TH">{{ t('team.rating.csv.lateCount') }}</th>
            <th :class="TH">{{ t('team.rating.csv.workedHours') }}</th>
          </tr>
        </thead>
        <tbody class="divide-y">
          <tr v-for="row in rating.rows" :key="row.employeeId" class="hover:bg-secondary/40">
            <td class="px-3 py-2.5 font-semibold tabular-nums">
              <span class="inline-flex items-center gap-1">
                <Icon v-if="row.rank <= 3 && row.score > 0" name="lucide:medal" class="size-4" :class="MEDAL[row.rank - 1]" />
                {{ row.rank }}
              </span>
            </td>
            <td class="px-3 py-2.5">
              <p class="font-medium">{{ row.name }}</p>
              <p class="text-xs text-muted-foreground">{{ row.position }}</p>
            </td>
            <td class="px-3 py-2.5">
              <div class="flex items-center gap-2">
                <span class="w-10 text-right font-semibold tabular-nums">{{ row.score }}</span>
                <span class="h-2 flex-1 overflow-hidden rounded-full bg-secondary" aria-hidden="true">
                  <span class="block h-full rounded-full bg-primary" :style="{ width: Math.max(0, row.score) / top * 100 + '%' }" />
                </span>
              </div>
            </td>
            <td :class="TD">{{ row.accepted || '—' }}</td>
            <td :class="TD">{{ row.onTime || '—' }}</td>
            <td :class="TD">{{ row.uploads || '—' }}</td>
            <td :class="TD">{{ row.daysPresent }} <span class="text-muted-foreground">/ {{ row.workingDays }}</span></td>
            <td :class="[TD, row.lateCount > 0 ? 'text-amber-700 dark:text-amber-400' : '']">{{ row.lateCount || '—' }}</td>
            <td :class="TD">{{ Math.round(row.workedMinutes / 60) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
