<script setup lang="ts">
import { PERMISSION } from '@astir/types'
import { useAuthStore } from '~/stores/auth'

/**
 * The chat by the bell: a link with the unread count. The count is shared
 * state (`chat-unread`) so the chat page can lower it the moment a room is
 * read, and it is asked for again every 20 seconds and on every page change.
 */
const { t } = useI18n()
const auth = useAuthStore()
const route = useRoute()
const can = computed(() => auth.can(PERMISSION.CHAT_USE))
const unread = useState('chat-unread', () => 0)

async function load() {
  if (!can.value) return
  try {
    const res = await $fetch<{ data: { count: number } }>('/api/chat/unread', { credentials: 'include' })
    unread.value = res.data.count
  } catch {
    // A missed poll is not worth a message; the next one tries again.
  }
}

let timer: ReturnType<typeof setInterval> | null = null
onMounted(() => {
  void load()
  timer = setInterval(load, 20_000)
})
onBeforeUnmount(() => { if (timer) clearInterval(timer) })
watch(() => route.path, () => { void load() })
</script>

<template>
  <NuxtLink
    v-if="can"
    to="/chat"
    class="relative grid size-9 place-items-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground"
    :aria-label="unread > 0 ? t('team.chat.openUnread', unread) : t('team.chat.open')"
    :title="t('team.chat.open')"
  >
    <Icon name="lucide:message-circle" class="size-[18px]" />
    <span
      v-if="unread > 0"
      class="absolute right-1 top-1 grid min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] font-semibold leading-4 text-primary-foreground"
    >
      {{ unread > 99 ? '99+' : unread }}
    </span>
  </NuxtLink>
</template>
