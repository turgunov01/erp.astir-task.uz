<script setup lang="ts">
import { PERMISSION } from '@astir/types'
import { apiErrorMessage, apiRequest } from '~/composables/useApi'
import { useAuthStore } from '~/stores/auth'

/**
 * «Взять доп. дни» on a task (the old system's «Qo‘shimcha kun olish»).
 *
 * The assignee moves the deadline by working days out of a monthly
 * allowance, at once and without asking anyone; their later open tasks can
 * move along. A manager moves anyone's deadline without spending it. The
 * history of moves sits underneath.
 */
const props = defineProps<{
  taskId: string
  assigneeId: string | null
  deadline: string | null
  closed: boolean
  extensions: Array<{
    id: string
    days: number
    oldDeadline: string
    newDeadline: string
    granted: boolean
    reason: string | null
    createdAt: string
    shiftedTaskIds: string[]
    createdBy: { firstName: string, lastName: string } | null
  }>
}>()
const emit = defineEmits<{ (e: 'changed'): void }>()

const { t } = useI18n()
const auth = useAuthStore()

const own = computed(() => props.assigneeId !== null && props.assigneeId === auth.user?.id)
const canGrant = computed(() => auth.can(PERMISSION.TASK_ASSIGN))

interface Allowance { period: string, limit: number, used: number, remaining: number }
const { data: allowanceData, refresh: refreshAllowance } = useFetch<{ data: Allowance }>(
  '/api/tasks/extensions/allowance',
  { credentials: 'include', immediate: own.value }
)
const allowance = computed(() => allowanceData.value?.data ?? null)

/** Days one may take now: the allowance left, or a manager's free hand. */
const maxDays = computed(() => {
  if (own.value) return allowance.value?.remaining ?? 0
  return canGrant.value ? 14 : 0
})
const available = computed(() => !props.closed && Boolean(props.deadline) && maxDays.value > 0)

const openForm = ref(false)
const days = ref(1)
const shiftFollowing = ref(true)
const reason = ref('')
const saving = ref(false)
const error = ref('')

watch(maxDays, value => { if (days.value > value) days.value = Math.max(1, value) })

async function submit() {
  saving.value = true
  error.value = ''
  try {
    await apiRequest('/api/tasks/' + props.taskId + '/extend', {
      method: 'POST',
      body: { days: days.value, shiftFollowing: shiftFollowing.value, reason: reason.value.trim() || null }
    })
    openForm.value = false
    reason.value = ''
    days.value = 1
    if (own.value) await refreshAllowance()
    emit('changed')
  } catch (err) {
    error.value = apiErrorMessage(err, t('production.extensions.failed'))
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <section v-if="available || props.extensions.length > 0 || (own && allowance)" class="mt-6">
    <div class="flex flex-wrap items-center justify-between gap-2 px-2">
      <h3 class="text-xs font-medium uppercase tracking-wider text-muted-foreground">
        {{ t('production.extensions.title') }}
      </h3>
      <span v-if="own && allowance" class="text-xs text-muted-foreground">
        {{ t('production.extensions.allowance', { used: allowance.used, limit: allowance.limit }) }}
      </span>
    </div>

    <div class="mt-2 px-2">
      <button
        v-if="available && !openForm"
        type="button"
        class="inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-sm hover:bg-secondary"
        @click="openForm = true"
      >
        <Icon name="lucide:calendar-plus" class="size-4" />
        {{ own ? t('production.extensions.take') : t('production.extensions.grant') }}
      </button>
      <p v-else-if="own && allowance && allowance.remaining === 0 && !props.closed" class="text-xs text-muted-foreground">
        {{ allowance.limit === 0 ? t('production.extensions.off') : t('production.extensions.spent') }}
      </p>

      <form v-if="openForm" class="space-y-2.5 rounded-lg border bg-muted/30 p-3" @submit.prevent="submit">
        <p v-if="error" role="alert" class="text-sm text-destructive">{{ error }}</p>
        <label class="flex items-center gap-2 text-sm">
          {{ t('production.extensions.days') }}
          <select v-model.number="days" class="h-8 rounded-md border bg-background px-2 text-sm outline-none focus:border-ring">
            <option v-for="n in maxDays" :key="n" :value="n">{{ n }}</option>
          </select>
          <span class="text-xs text-muted-foreground">{{ t('production.extensions.workingDays') }}</span>
        </label>
        <label class="flex items-start gap-2 text-sm">
          <input v-model="shiftFollowing" type="checkbox" class="mt-0.5 size-4">
          <span>
            {{ t('production.extensions.shiftFollowing') }}
            <span class="block text-xs text-muted-foreground">{{ t('production.extensions.shiftFollowingHint') }}</span>
          </span>
        </label>
        <input
          v-model="reason"
          maxlength="1000"
          :placeholder="t('production.extensions.reasonPlaceholder')"
          class="h-9 w-full rounded-md border bg-background px-3 text-sm outline-none focus:border-ring"
          :aria-label="t('production.extensions.reasonPlaceholder')"
        >
        <div class="flex justify-end gap-2">
          <button type="button" class="rounded-md px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground" @click="openForm = false">
            {{ t('common.actions.cancel') }}
          </button>
          <button
            type="submit"
            class="h-8 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
            :disabled="saving"
          >
            {{ t('production.extensions.submit', days) }}
          </button>
        </div>
      </form>
    </div>

    <ul v-if="props.extensions.length > 0" class="mt-2 space-y-1">
      <li v-for="item in props.extensions" :key="item.id" class="rounded-md px-2 py-1.5 text-xs hover:bg-secondary/40">
        <span class="font-medium">+{{ item.days }}</span>
        · {{ formatDay(item.oldDeadline) }} → {{ formatDay(item.newDeadline) }}
        <span class="text-muted-foreground">
          · {{ item.createdBy ? item.createdBy.firstName + ' ' + item.createdBy.lastName : '—' }}
          <template v-if="item.granted"> · {{ t('production.extensions.granted') }}</template>
          <template v-if="item.shiftedTaskIds.length > 0"> · {{ t('production.extensions.shifted', item.shiftedTaskIds.length) }}</template>
        </span>
        <p v-if="item.reason" class="text-muted-foreground">{{ item.reason }}</p>
      </li>
    </ul>
  </section>
</template>
