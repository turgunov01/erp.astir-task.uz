<script setup lang="ts">
import { apiErrorMessage, apiRequest } from '~/composables/useApi'
import ChatPeoplePicker from '~/components/chat/ChatPeoplePicker.vue'

/** «Новый чат»: a person (direct), or a group or channel with a name and members. */
const emit = defineEmits<{ (e: 'close'): void, (e: 'opened', roomId: string): void }>()
const { t } = useI18n()

type Mode = 'direct' | 'GROUP' | 'CHANNEL'
const mode = ref<Mode>('direct')
const name = ref('')
const description = ref('')
const members = ref<string[]>([])
const saving = ref(false)
const error = ref('')

async function openDirect(userId: string) {
  saving.value = true
  error.value = ''
  try {
    const res = await apiRequest<{ data: { id: string } }>('/api/chat/direct', { method: 'POST', body: { userId } })
    emit('opened', res.data.id)
  } catch (err) {
    error.value = apiErrorMessage(err, t('team.chat.createFailed'))
  } finally {
    saving.value = false
  }
}

async function createRoom() {
  if (!name.value.trim()) return
  saving.value = true
  error.value = ''
  try {
    const res = await apiRequest<{ data: { id: string } }>('/api/chat/rooms', {
      method: 'POST',
      body: { kind: mode.value, name: name.value.trim(), description: description.value.trim() || null, memberIds: members.value }
    })
    emit('opened', res.data.id)
  } catch (err) {
    error.value = apiErrorMessage(err, t('team.chat.createFailed'))
  } finally {
    saving.value = false
  }
}

const MODES: Array<{ key: Mode, icon: string }> = [
  { key: 'direct', icon: 'lucide:user' },
  { key: 'GROUP', icon: 'lucide:users' },
  { key: 'CHANNEL', icon: 'lucide:megaphone' }
]
</script>

<template>
  <div class="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" @click.self="emit('close')" @keydown.esc="emit('close')">
    <section class="w-full max-w-md rounded-xl border bg-background shadow-xl" role="dialog" aria-modal="true" :aria-label="t('team.chat.newChat')">
      <header class="flex items-center justify-between border-b px-5 py-3.5">
        <h2 class="text-sm font-semibold">{{ t('team.chat.newChat') }}</h2>
        <button type="button" class="rounded-md p-1.5 text-muted-foreground hover:bg-secondary" :aria-label="t('common.actions.close')" @click="emit('close')">
          <Icon name="lucide:x" class="size-4" />
        </button>
      </header>
      <div class="space-y-3 p-5">
        <div class="grid grid-cols-3 gap-1 rounded-lg border p-1">
          <button
            v-for="item in MODES"
            :key="item.key"
            type="button"
            class="inline-flex h-8 items-center justify-center gap-1.5 rounded-md text-sm"
            :class="mode === item.key ? 'bg-primary font-medium text-primary-foreground' : 'text-muted-foreground hover:bg-secondary'"
            @click="mode = item.key"
          >
            <Icon :name="item.icon" class="size-4" />
            {{ t('team.chat.kinds.' + item.key) }}
          </button>
        </div>

        <p v-if="error" role="alert" class="text-sm text-destructive">{{ error }}</p>

        <ChatPeoplePicker v-if="mode === 'direct'" single @pick="openDirect($event.id)" />

        <form v-else class="space-y-3" @submit.prevent="createRoom">
          <p class="text-xs text-muted-foreground">{{ t('team.chat.kindHint.' + mode) }}</p>
          <input
            v-model="name"
            maxlength="120"
            required
            :placeholder="t('team.chat.namePlaceholder')"
            :aria-label="t('team.chat.namePlaceholder')"
            class="h-9 w-full rounded-md border bg-background px-3 text-sm outline-none focus:border-ring"
          >
          <input
            v-model="description"
            maxlength="1000"
            :placeholder="t('team.chat.descriptionPlaceholder')"
            :aria-label="t('team.chat.descriptionPlaceholder')"
            class="h-9 w-full rounded-md border bg-background px-3 text-sm outline-none focus:border-ring"
          >
          <ChatPeoplePicker v-model="members" />
          <div class="flex justify-end">
            <button
              type="submit"
              class="h-9 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
              :disabled="saving || !name.trim()"
            >
              {{ t('team.chat.create') }}
            </button>
          </div>
        </form>
      </div>
    </section>
  </div>
</template>
