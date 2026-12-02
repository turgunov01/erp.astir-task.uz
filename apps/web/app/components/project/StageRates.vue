<script setup lang="ts">
import { PERMISSION, TASK_GRADES } from '@astir/types'
import { apiErrorMessage, apiRequest } from '~/composables/useApi'
import { useAuthStore } from '~/stores/auth'

/**
 * Rate card («Proekt darajalari» in the old system): what a task of each
 * grade pays on each stage of the project. A task given a grade takes its
 * piece-rate price from here; the price on the task stays editable.
 *
 * One row per stage, one input per grade; a row saves on its own.
 */
const props = defineProps<{
  projectId: string
  stages: Array<{ id: string, name: string, order: number }>
}>()

const { t } = useI18n()
const auth = useAuthStore()
const canEdit = computed(() => auth.can(PERMISSION.PIPELINE_MANAGE))

interface Rate { stageId: string, grade: string, amount: number, currency: string }

const { data, refresh } = useFetch<{ data: Rate[] }>('/api/stages/rates', {
  query: { projectId: props.projectId },
  credentials: 'include',
  default: () => ({ data: [] })
})

/** stageId → grade → amount as typed. */
const draft = reactive<Record<string, Record<string, string>>>({})
const currency = computed(() => data.value?.data[0]?.currency ?? '')

function stored(stageId: string, grade: string) {
  const rate = (data.value?.data ?? []).find(item => item.stageId === stageId && item.grade === grade)
  return rate ? String(rate.amount) : ''
}

watch([() => data.value, () => props.stages], () => {
  for (const stage of props.stages) {
    draft[stage.id] = Object.fromEntries(TASK_GRADES.map(grade => [grade, stored(stage.id, grade)]))
  }
}, { immediate: true })

const dirtyRows = computed(() => props.stages
  .filter(stage => TASK_GRADES.some(grade => (draft[stage.id]?.[grade] ?? '') !== stored(stage.id, grade)))
  .map(stage => stage.id))

const saving = ref('')
const errorMessage = ref('')

async function saveRow(stageId: string) {
  saving.value = stageId
  errorMessage.value = ''
  try {
    await apiRequest('/api/stages/' + stageId + '/rates', {
      method: 'PUT',
      body: {
        ...(currency.value ? { currency: currency.value } : {}),
        rates: TASK_GRADES.map(grade => {
          const value = (draft[stageId]?.[grade] ?? '').trim()
          return { grade, amount: value === '' ? null : Number(value) }
        })
      }
    })
    await refresh()
  } catch (err) {
    errorMessage.value = apiErrorMessage(err, t('common.errors.saveFailed'))
  } finally {
    saving.value = ''
  }
}

const TH = 'whitespace-nowrap px-3 py-2.5 text-left text-xs font-medium text-muted-foreground'
</script>

<template>
  <section class="mt-6 rounded-xl border bg-card">
    <header class="border-b px-5 py-4">
      <h2 class="text-sm font-medium">{{ t('projects.rates.title') }}</h2>
      <p class="mt-1 text-xs text-muted-foreground">{{ t('projects.rates.intro') }}</p>
    </header>

    <p v-if="errorMessage" role="alert" class="border-b bg-destructive/10 px-5 py-2.5 text-sm text-destructive">
      {{ errorMessage }}
    </p>

    <p v-if="props.stages.length === 0" class="px-5 py-8 text-center text-sm text-muted-foreground">
      {{ t('projects.rates.noStages') }}
    </p>

    <div v-else class="overflow-x-auto">
      <table class="w-full min-w-[640px] text-sm">
        <thead class="border-b bg-muted/40">
          <tr>
            <th :class="TH">{{ t('projects.rates.stage') }}</th>
            <th v-for="grade in TASK_GRADES" :key="grade" :class="TH" class="text-right">
              {{ t('projects.rates.grade', { grade }) }}
            </th>
            <th v-if="canEdit" :class="TH" />
          </tr>
        </thead>
        <tbody class="divide-y">
          <tr v-for="stage in props.stages" :key="stage.id" :class="saving === stage.id ? 'opacity-60' : ''">
            <td class="px-3 py-2">
              <span class="mr-2 text-xs tabular-nums text-muted-foreground">{{ stage.order }}</span>{{ stage.name }}
            </td>
            <td v-for="grade in TASK_GRADES" :key="grade" class="px-3 py-2 text-right">
              <input
                v-if="canEdit && draft[stage.id]"
                v-model="draft[stage.id]![grade]"
                type="number"
                min="0"
                step="1000"
                inputmode="decimal"
                placeholder="—"
                class="h-8 w-28 rounded-md border bg-background px-2 text-right text-sm tabular-nums outline-none focus:border-ring"
                :aria-label="t('projects.rates.inputAria', { stage: stage.name, grade })"
              >
              <span v-else class="tabular-nums">
                {{ stored(stage.id, grade) ? formatMoney(Number(stored(stage.id, grade)), currency, 0) : '—' }}
              </span>
            </td>
            <td v-if="canEdit" class="px-3 py-2 text-right">
              <button
                v-if="dirtyRows.includes(stage.id)"
                type="button"
                class="h-8 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
                :disabled="saving === stage.id"
                @click="saveRow(stage.id)"
              >
                {{ t('common.actions.save') }}
              </button>
            </td>
          </tr>
        </tbody>
      </table>
      <p v-if="currency" class="border-t px-5 py-2.5 text-xs text-muted-foreground">
        {{ t('projects.rates.currency', { currency }) }}
      </p>
    </div>
  </section>
</template>
