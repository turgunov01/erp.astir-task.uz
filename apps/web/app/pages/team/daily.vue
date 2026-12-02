<script setup lang="ts">
/**
 * «Итоги дня» — the old system's «Kunlik statistika»: one studio day at a
 * glance. Who came and who did not, who is late, who left and who is still
 * in, who uploaded work and who did not. Each tile opens its list of names.
 */
const { t } = useI18n()
useHead({ title: computed(() => t('team.daily.title')) })

const route = useRoute()
const router = useRouter()

const todayKey = () => {
  const now = new Date()
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}
const date = ref(/^\d{4}-\d{2}-\d{2}$/.test(String(route.query.date ?? '')) ? String(route.query.date) : todayKey())
watch(date, value => router.replace({ query: { date: value === todayKey() ? undefined : value } }))

function shiftDay(delta: number) {
  const [y, m, d] = date.value.split('-').map(Number) as [number, number, number]
  date.value = new Date(Date.UTC(y, m - 1, d + delta)).toISOString().slice(0, 10)
}

interface Person {
  employeeId: string
  name: string
  position: string
  avatarUrl: string | null
  checkInAt: string | null
  checkOutAt: string | null
  lateMinutes: number
  uploads: number
}
type GroupKey = 'came' | 'absent' | 'late' | 'left' | 'stillIn' | 'uploaded' | 'notUploaded'
interface Day {
  date: string
  timezone: string
  isToday: boolean
  isFuture: boolean
  isWorkingDay: boolean
  total: number
  acceptedTasks: number
  groups: Record<GroupKey, Person[]>
}

const query = computed(() => ({ date: date.value }))
const { data, pending, error, refresh } = useFetch<{ data: Day }>('/api/reports/day', {
  query, credentials: 'include', watch: [query]
})
const day = computed(() => data.value?.data ?? null)

const TILES: Array<{ key: GroupKey, icon: string, tone: string }> = [
  { key: 'came', icon: 'lucide:log-in', tone: 'text-emerald-700 dark:text-emerald-400' },
  { key: 'absent', icon: 'lucide:user-x', tone: 'text-destructive' },
  { key: 'late', icon: 'lucide:clock-alert', tone: 'text-amber-700 dark:text-amber-400' },
  { key: 'left', icon: 'lucide:log-out', tone: '' },
  { key: 'stillIn', icon: 'lucide:building-2', tone: '' },
  { key: 'uploaded', icon: 'lucide:upload', tone: 'text-emerald-700 dark:text-emerald-400' },
  { key: 'notUploaded', icon: 'lucide:file-x', tone: 'text-muted-foreground' }
]
const selected = ref<GroupKey>('absent')

const clock = (value: string | null) => studioClock(value, day.value?.timezone ?? 'Asia/Tashkent')
</script>

<template>
  <div class="mx-auto max-w-7xl px-4 py-8 sm:px-6">
    <header class="mb-6">
      <p class="text-xs font-medium uppercase tracking-[0.18em] text-muted-foreground">{{ t('team.eyebrow') }}</p>
      <h1 class="mt-1.5 text-2xl font-semibold tracking-tight">{{ t('team.daily.title') }}</h1>
      <p class="mt-1 text-sm text-muted-foreground">{{ t('team.daily.intro') }}</p>
      <div class="mt-4 flex flex-wrap items-center gap-1.5">
        <button type="button" class="grid size-9 place-items-center rounded-md border hover:bg-secondary" :aria-label="t('team.daily.previous')" @click="shiftDay(-1)">
          <Icon name="lucide:chevron-left" class="size-4" />
        </button>
        <input v-model="date" type="date" class="h-9 rounded-md border bg-background px-2.5 text-sm outline-none focus:border-ring" :aria-label="t('team.daily.date')">
        <button type="button" class="grid size-9 place-items-center rounded-md border hover:bg-secondary" :aria-label="t('team.daily.next')" @click="shiftDay(1)">
          <Icon name="lucide:chevron-right" class="size-4" />
        </button>
        <button v-if="date !== todayKey()" type="button" class="h-9 rounded-md border px-3 text-sm hover:bg-secondary" @click="date = todayKey()">
          {{ t('team.daily.today') }}
        </button>
        <span class="ml-2 text-sm text-muted-foreground">{{ formatDay(date) }}</span>
        <span v-if="day && !day.isWorkingDay" class="rounded bg-secondary px-2 py-0.5 text-xs text-muted-foreground">{{ t('team.daily.dayOff') }}</span>
      </div>
    </header>

    <div v-if="error" class="rounded-xl border bg-card px-5 py-10 text-center">
      <p class="text-sm font-medium">{{ t('common.errors.loadFailed') }}</p>
      <button type="button" class="mt-3 rounded-md border px-3 py-1.5 text-sm hover:bg-secondary" @click="refresh()">{{ t('common.actions.retry') }}</button>
    </div>

    <p v-else-if="day?.isFuture" class="rounded-xl border bg-card px-5 py-10 text-center text-sm text-muted-foreground">
      {{ t('team.daily.future') }}
    </p>

    <template v-else-if="day">
      <div class="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8" :class="pending ? 'opacity-70' : ''">
        <div class="rounded-xl border bg-card px-4 py-3">
          <p class="text-xs text-muted-foreground">{{ t('team.daily.total') }}</p>
          <p class="mt-1 text-2xl font-semibold tabular-nums">{{ day.total }}</p>
        </div>
        <button
          v-for="tile in TILES"
          :key="tile.key"
          type="button"
          class="rounded-xl border bg-card px-4 py-3 text-left hover:bg-secondary/40"
          :class="selected === tile.key ? 'ring-2 ring-primary' : ''"
          :aria-pressed="selected === tile.key"
          @click="selected = tile.key"
        >
          <p class="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Icon :name="tile.icon" class="size-3.5" /> {{ t('team.daily.groups.' + tile.key) }}
          </p>
          <p class="mt-1 text-2xl font-semibold tabular-nums" :class="tile.tone">{{ day.groups[tile.key].length }}</p>
        </button>
      </div>

      <p class="mt-3 text-sm text-muted-foreground">
        {{ t('team.daily.accepted', day.acceptedTasks) }}
      </p>

      <section class="mt-6 rounded-xl border bg-card">
        <h2 class="border-b px-5 py-3 text-sm font-medium">
          {{ t('team.daily.groups.' + selected) }} · {{ day.groups[selected].length }}
        </h2>
        <p v-if="day.groups[selected].length === 0" class="px-5 py-8 text-center text-sm text-muted-foreground">
          {{ t('team.daily.nobody') }}
        </p>
        <ul v-else class="divide-y">
          <li v-for="person in day.groups[selected]" :key="person.employeeId" class="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-2.5 text-sm">
            <div class="min-w-0 flex-1">
              <p class="font-medium">{{ person.name }}</p>
              <p class="text-xs text-muted-foreground">{{ person.position }}</p>
            </div>
            <span class="text-xs tabular-nums text-muted-foreground">
              {{ t('team.daily.inOut', { in: clock(person.checkInAt), out: clock(person.checkOutAt) }) }}
            </span>
            <span v-if="person.lateMinutes > 0" class="text-xs text-amber-700 dark:text-amber-400">
              {{ t('team.daily.lateBy', { minutes: person.lateMinutes }) }}
            </span>
            <span class="text-xs text-muted-foreground">{{ t('team.daily.uploads', person.uploads) }}</span>
          </li>
        </ul>
      </section>
    </template>
  </div>
</template>
