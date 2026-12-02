<script setup lang="ts">
import { PERMISSION } from '@astir/types'
import { apiErrorMessage, apiRequest } from '~/composables/useApi'
import { useAuthStore } from '~/stores/auth'

/**
 * Настройки → «Типы файлов» (the old system's «Fayl turlari»): kinds of
 * production file, recognised by extension. A stage can expect some of them
 * (Project → Pipeline), and the file tree marks what is missing. A file with
 * a listed extension is accepted on upload even when the browser cannot name
 * its type (a Maya scene, a Nuke script).
 */
const { t } = useI18n()
const auth = useAuthStore()
const canEdit = computed(() => auth.can(PERMISSION.PIPELINE_MANAGE))

interface Kind { id: string, name: string, extensions: string[], color: string | null, order: number }
const { data, refresh } = useFetch<{ data: Kind[] }>('/api/file-kinds', { credentials: 'include', default: () => ({ data: [] }) })

interface Draft { name: string, extensions: string, color: string }
const drafts = reactive<Record<string, Draft>>({})
watch(() => data.value?.data, kinds => {
  for (const kind of kinds ?? []) {
    drafts[kind.id] = { name: kind.name, extensions: kind.extensions.join(', '), color: kind.color ?? '#64748b' }
  }
}, { immediate: true })

const fresh = reactive<Draft>({ name: '', extensions: '', color: '#64748b' })
const busy = ref('')
const error = ref('')

const parse = (value: string) => value.split(/[\s,;]+/).map(item => item.trim().replace(/^\./, '').toLowerCase()).filter(Boolean)

function dirty(kind: Kind) {
  const draft = drafts[kind.id]
  return Boolean(draft) && (draft!.name.trim() !== kind.name || parse(draft!.extensions).join(',') !== kind.extensions.join(',') || draft!.color !== (kind.color ?? '#64748b'))
}

async function run(id: string, action: () => Promise<unknown>) {
  busy.value = id
  error.value = ''
  try {
    await action()
    await refresh()
  } catch (err) {
    error.value = apiErrorMessage(err, t('common.errors.saveFailed'))
  } finally {
    busy.value = ''
  }
}

const save = (kind: Kind) => run(kind.id, () => apiRequest('/api/file-kinds/' + kind.id, {
  method: 'PATCH',
  body: { name: drafts[kind.id]!.name.trim(), extensions: parse(drafts[kind.id]!.extensions), color: drafts[kind.id]!.color }
}))
const remove = (kind: Kind) => run(kind.id, () => apiRequest('/api/file-kinds/' + kind.id, { method: 'DELETE' }))
const add = () => run('new', async () => {
  await apiRequest('/api/file-kinds', {
    method: 'POST',
    body: { name: fresh.name.trim(), extensions: parse(fresh.extensions), color: fresh.color, order: (data.value?.data.length ?? 0) + 1 }
  })
  fresh.name = ''
  fresh.extensions = ''
})

const INPUT = 'h-9 rounded-md border bg-background px-2.5 text-sm outline-none focus:border-ring disabled:opacity-60'
</script>

<template>
  <section class="space-y-4">
    <p class="rounded-lg border bg-card px-4 py-3 text-sm text-muted-foreground">{{ t('projects.fileKinds.intro') }}</p>
    <p v-if="error" role="alert" class="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-sm text-destructive">{{ error }}</p>

    <div class="overflow-x-auto rounded-xl border bg-card">
      <table class="w-full min-w-[640px] text-sm">
        <thead class="border-b bg-muted/40 text-left text-xs text-muted-foreground">
          <tr>
            <th class="w-14 px-3 py-2.5 font-medium">{{ t('projects.fileKinds.color') }}</th>
            <th class="px-3 py-2.5 font-medium">{{ t('projects.fileKinds.name') }}</th>
            <th class="px-3 py-2.5 font-medium">{{ t('projects.fileKinds.extensions') }}</th>
            <th v-if="canEdit" class="w-40 px-3 py-2.5" />
          </tr>
        </thead>
        <tbody class="divide-y">
          <tr v-for="kind in data?.data ?? []" :key="kind.id" :class="busy === kind.id ? 'opacity-60' : ''">
            <template v-if="drafts[kind.id]">
              <td class="px-3 py-2"><input v-model="drafts[kind.id]!.color" type="color" :disabled="!canEdit" class="h-8 w-10 cursor-pointer rounded border bg-background" :aria-label="t('projects.fileKinds.color')"></td>
              <td class="px-3 py-2"><input v-model="drafts[kind.id]!.name" :disabled="!canEdit" maxlength="80" :class="INPUT" class="w-full" :aria-label="t('projects.fileKinds.name')"></td>
              <td class="px-3 py-2"><input v-model="drafts[kind.id]!.extensions" :disabled="!canEdit" :class="INPUT" class="w-full font-mono" :aria-label="t('projects.fileKinds.extensions')"></td>
              <td v-if="canEdit" class="space-x-1 px-3 py-2 text-right">
                <button v-if="dirty(kind)" type="button" class="h-8 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground" :disabled="busy !== ''" @click="save(kind)">{{ t('common.actions.save') }}</button>
                <button type="button" class="h-8 rounded-md px-2 text-xs text-muted-foreground hover:bg-destructive/10 hover:text-destructive" :disabled="busy !== ''" @click="remove(kind)">{{ t('common.actions.delete') }}</button>
              </td>
            </template>
          </tr>
          <tr v-if="canEdit" class="bg-muted/20">
            <td class="px-3 py-2"><input v-model="fresh.color" type="color" class="h-8 w-10 cursor-pointer rounded border bg-background" :aria-label="t('projects.fileKinds.color')"></td>
            <td class="px-3 py-2"><input v-model="fresh.name" maxlength="80" :placeholder="t('projects.fileKinds.namePlaceholder')" :class="INPUT" class="w-full" :aria-label="t('projects.fileKinds.name')"></td>
            <td class="px-3 py-2"><input v-model="fresh.extensions" placeholder="ma, mb" :class="INPUT" class="w-full font-mono" :aria-label="t('projects.fileKinds.extensions')"></td>
            <td class="px-3 py-2 text-right">
              <button type="button" class="h-8 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground disabled:opacity-50" :disabled="busy !== '' || !fresh.name.trim() || parse(fresh.extensions).length === 0" @click="add">
                {{ t('projects.fileKinds.add') }}
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>
