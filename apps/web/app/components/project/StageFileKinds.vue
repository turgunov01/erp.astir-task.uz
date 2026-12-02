<script setup lang="ts">
import { PERMISSION } from '@astir/types'
import { apiErrorMessage, apiRequest } from '~/composables/useApi'
import { useAuthStore } from '~/stores/auth'

/**
 * What each stage hands in («Sistema» in the old system): the file kinds a
 * task on the stage is expected to deliver. A click on a kind turns it on or
 * off for that stage; the project's file tree then marks tasks still missing
 * one. The kinds themselves live in Settings → «Типы файлов».
 */
const props = defineProps<{
  stages: Array<{ id: string, name: string, order: number, expectedFileKindIds?: string[] }>
}>()
const emit = defineEmits<{ (e: 'changed'): void }>()

const { t } = useI18n()
const auth = useAuthStore()
const canEdit = computed(() => auth.can(PERMISSION.PIPELINE_MANAGE))

interface Kind { id: string, name: string, color: string | null }
const { data } = useFetch<{ data: Kind[] }>('/api/file-kinds', { credentials: 'include', default: () => ({ data: [] }) })
const kinds = computed(() => data.value?.data ?? [])

/** Local copy so a click shows at once; the server answer replaces it. */
const expected = reactive<Record<string, string[]>>({})
watch(() => props.stages, stages => {
  for (const stage of stages) expected[stage.id] = [...(stage.expectedFileKindIds ?? [])]
}, { immediate: true })

const saving = ref('')
const error = ref('')

async function toggle(stageId: string, kindId: string) {
  const current = expected[stageId] ?? []
  const next = current.includes(kindId) ? current.filter(id => id !== kindId) : [...current, kindId]
  expected[stageId] = next
  saving.value = stageId
  error.value = ''
  try {
    await apiRequest('/api/file-kinds/stages/' + stageId, { method: 'PUT', body: { fileKindIds: next } })
    emit('changed')
  } catch (err) {
    expected[stageId] = current
    error.value = apiErrorMessage(err, t('common.errors.saveFailed'))
  } finally {
    saving.value = ''
  }
}

const visibleStages = computed(() => canEdit.value
  ? props.stages
  : props.stages.filter(stage => (expected[stage.id] ?? []).length > 0))
</script>

<template>
  <section v-if="kinds.length > 0 && visibleStages.length > 0" class="mt-6 rounded-xl border bg-card">
    <header class="border-b px-5 py-4">
      <h2 class="text-sm font-medium">{{ t('projects.fileKinds.stageTitle') }}</h2>
      <p class="mt-1 text-xs text-muted-foreground">{{ t('projects.fileKinds.stageIntro') }}</p>
    </header>
    <p v-if="error" role="alert" class="border-b bg-destructive/10 px-5 py-2.5 text-sm text-destructive">{{ error }}</p>
    <ul class="divide-y">
      <li v-for="stage in visibleStages" :key="stage.id" class="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3" :class="saving === stage.id ? 'opacity-60' : ''">
        <p class="w-48 shrink-0 text-sm"><span class="mr-2 text-xs tabular-nums text-muted-foreground">{{ stage.order }}</span>{{ stage.name }}</p>
        <div class="flex flex-1 flex-wrap gap-1.5">
          <template v-for="kind in kinds" :key="kind.id">
            <button
              v-if="canEdit || (expected[stage.id] ?? []).includes(kind.id)"
              type="button"
              class="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs"
              :class="(expected[stage.id] ?? []).includes(kind.id) ? 'border-foreground/30 bg-secondary font-medium' : 'text-muted-foreground opacity-60 hover:opacity-100'"
              :disabled="!canEdit || saving === stage.id"
              :aria-pressed="(expected[stage.id] ?? []).includes(kind.id)"
              @click="toggle(stage.id, kind.id)"
            >
              <span class="size-2 rounded-full" :style="{ background: kind.color ?? '#64748b' }" />
              {{ kind.name }}
            </button>
          </template>
        </div>
      </li>
    </ul>
  </section>
</template>
