<script setup lang="ts">
import { apiErrorMessage, apiRequest } from '~/composables/useApi'
import { useAuthStore } from '~/stores/auth'
import ChatRoomInfo, { type RoomDetail } from '~/components/chat/ChatRoomInfo.vue'

/**
 * One open room: history (scroll up for more), new messages every few
 * seconds, and the composer — Enter sends, Shift+Enter breaks the line,
 * a paperclip attaches one file. A message can be answered, saved, and by
 * its author edited or deleted (a group's admins may delete any).
 */
const props = defineProps<{ roomId: string }>()
const emit = defineEmits<{ (e: 'back'): void, (e: 'changed'): void, (e: 'left'): void }>()

const { t } = useI18n()
const auth = useAuthStore()
const unread = useState('chat-unread', () => 0)

interface Person { id: string, firstName: string, lastName: string, avatarUrl: string | null }
interface Message {
  id: string
  roomId: string
  body: string
  deleted: boolean
  createdAt: string
  editedAt: string | null
  author: Person | null
  file: { url: string, name: string | null, size: number | null, mimeType: string | null } | null
  replyTo: { id: string, body: string, deleted: boolean, file: boolean, author: { id: string, firstName: string, lastName: string } | null } | null
  saved: boolean
}

const room = ref<RoomDetail | null>(null)
const messages = ref<Message[]>([])
const hasMore = ref(false)
const loading = ref(true)
const loadError = ref('')
const showInfo = ref(false)

const scroller = ref<HTMLElement | null>(null)
const nearBottom = () => {
  const el = scroller.value
  return !el || el.scrollHeight - el.scrollTop - el.clientHeight < 120
}
async function toBottom() {
  await nextTick()
  if (scroller.value) scroller.value.scrollTop = scroller.value.scrollHeight
}

async function loadRoom() {
  const res = await $fetch<{ data: RoomDetail }>('/api/chat/rooms/' + props.roomId, { credentials: 'include' })
  room.value = res.data
}

async function markRead() {
  await apiRequest('/api/chat/rooms/' + props.roomId + '/read', { method: 'POST' }).catch(() => undefined)
  try {
    const res = await $fetch<{ data: { count: number } }>('/api/chat/unread', { credentials: 'include' })
    unread.value = res.data.count
  } catch { /* the header asks again on its own */ }
  emit('changed')
}

async function loadInitial() {
  loading.value = true
  loadError.value = ''
  messages.value = []
  try {
    await loadRoom()
    const res = await $fetch<{ data: { items: Message[], hasMore: boolean } }>(
      '/api/chat/rooms/' + props.roomId + '/messages', { query: { limit: 50 }, credentials: 'include' }
    )
    messages.value = res.data.items
    hasMore.value = res.data.hasMore
    await toBottom()
    await markRead()
  } catch (err) {
    loadError.value = apiErrorMessage(err, t('common.errors.loadFailed'))
  } finally {
    loading.value = false
  }
}

async function loadEarlier() {
  const first = messages.value[0]
  if (!first || !scroller.value) return
  const before = scroller.value.scrollHeight
  const res = await $fetch<{ data: { items: Message[], hasMore: boolean } }>(
    '/api/chat/rooms/' + props.roomId + '/messages', { query: { before: first.createdAt, limit: 50 }, credentials: 'include' }
  )
  messages.value = [...res.data.items, ...messages.value]
  hasMore.value = res.data.hasMore
  await nextTick()
  // Keep the reader where they were rather than jumping to the new top.
  scroller.value.scrollTop = scroller.value.scrollHeight - before
}

/** What arrived, or changed, since the newest message on screen. */
async function poll() {
  if (loading.value || document.hidden) return
  const last = messages.value[messages.value.length - 1]
  const after = last?.createdAt ?? new Date(0).toISOString()
  try {
    const res = await $fetch<{ data: { items: Message[], changed: Message[] } }>(
      '/api/chat/rooms/' + props.roomId + '/messages', { query: { after, limit: 100 }, credentials: 'include' }
    )
    for (const changed of res.data.changed) replace(changed)
    const fresh = res.data.items.filter(item => !messages.value.some(existing => existing.id === item.id))
    if (fresh.length > 0) {
      const stick = nearBottom()
      messages.value = [...messages.value, ...fresh]
      if (stick) await toBottom()
      await markRead()
    }
  } catch { /* the next poll tries again */ }
}

function replace(message: Message) {
  const index = messages.value.findIndex(item => item.id === message.id)
  if (index >= 0) messages.value.splice(index, 1, message)
}

let timer: ReturnType<typeof setInterval> | null = null
onMounted(() => {
  void loadInitial()
  timer = setInterval(poll, 3000)
})
onBeforeUnmount(() => { if (timer) clearInterval(timer) })
watch(() => props.roomId, () => {
  showInfo.value = false
  cancelCompose()
  void loadInitial()
})

/* ------------------------------------------------------------- composer */

const draft = ref('')
const replyTo = ref<Message | null>(null)
const editing = ref<Message | null>(null)
const file = ref<File | null>(null)
const fileInput = ref<HTMLInputElement | null>(null)
const sending = ref(false)
const sendError = ref('')

function cancelCompose() {
  draft.value = ''
  replyTo.value = null
  editing.value = null
  file.value = null
  sendError.value = ''
}

function onKey(event: KeyboardEvent) {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault()
    void send()
  } else if (event.key === 'Escape' && (editing.value || replyTo.value)) {
    cancelCompose()
  }
}

function pickFile(event: Event) {
  const input = event.target as HTMLInputElement
  file.value = input.files?.[0] ?? null
  input.value = ''
}

async function send() {
  if (sending.value) return
  const body = draft.value.trim()
  sendError.value = ''
  if (editing.value) {
    if (!body && !editing.value.file) return
    sending.value = true
    try {
      const res = await apiRequest<{ data: Message }>('/api/chat/messages/' + editing.value.id, { method: 'PATCH', body: { body } })
      replace(res.data)
      cancelCompose()
    } catch (err) {
      sendError.value = apiErrorMessage(err, t('team.chat.sendFailed'))
    } finally {
      sending.value = false
    }
    return
  }
  if (!body && !file.value) return
  sending.value = true
  try {
    let payload: FormData | Record<string, unknown>
    if (file.value) {
      const form = new FormData()
      form.append('body', body)
      if (replyTo.value) form.append('replyToId', replyTo.value.id)
      form.append('file', file.value)
      payload = form
    } else {
      payload = { body, replyToId: replyTo.value?.id ?? null }
    }
    const res = await apiRequest<{ data: Message }>('/api/chat/rooms/' + props.roomId + '/messages', { method: 'POST', body: payload })
    if (!messages.value.some(item => item.id === res.data.id)) messages.value.push(res.data)
    cancelCompose()
    await toBottom()
    emit('changed')
  } catch (err) {
    sendError.value = apiErrorMessage(err, t('team.chat.sendFailed'))
  } finally {
    sending.value = false
  }
}

function startEdit(message: Message) {
  editing.value = message
  replyTo.value = null
  file.value = null
  draft.value = message.body
}

function startReply(message: Message) {
  replyTo.value = message
  editing.value = null
}

async function remove(message: Message) {
  try {
    await apiRequest('/api/chat/messages/' + message.id, { method: 'DELETE' })
    replace({ ...message, deleted: true, body: '', file: null })
  } catch (err) {
    sendError.value = apiErrorMessage(err, t('team.chat.sendFailed'))
  }
}

async function toggleSave(message: Message) {
  try {
    await apiRequest('/api/chat/messages/' + message.id + '/save', { method: message.saved ? 'DELETE' : 'POST' })
    replace({ ...message, saved: !message.saved })
  } catch (err) {
    sendError.value = apiErrorMessage(err, t('team.chat.sendFailed'))
  }
}

async function setArchived(archived: boolean) {
  await apiRequest('/api/chat/rooms/' + props.roomId + '/' + (archived ? 'archive' : 'unarchive'), { method: 'POST' })
  await loadRoom()
  emit('changed')
}

/* -------------------------------------------------------------- display */

const mine = (message: Message) => message.author?.id === auth.user?.id
const canDelete = (message: Message) => mine(message) || Boolean(room.value?.canModerate)
const isImage = (message: Message) => Boolean(message.file?.mimeType?.startsWith('image/'))
const initials = (person: { firstName: string, lastName: string } | null) =>
  person ? (person.firstName.charAt(0) + person.lastName.charAt(0)).toUpperCase() : '?'
const time = (value: string) => new Intl.DateTimeFormat(intlTag(), { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(value))
const dayOf = (value: string) => new Date(value).toDateString()

/** A day line before the first message of each day; the author's name once per run. */
const rows = computed(() => messages.value.map((message, index) => {
  const previous = messages.value[index - 1]
  const newDay = !previous || dayOf(previous.createdAt) !== dayOf(message.createdAt)
  const sameAuthor = !newDay && previous?.author?.id === message.author?.id &&
    new Date(message.createdAt).getTime() - new Date(previous!.createdAt).getTime() < 5 * 60_000
  return { message, newDay, showAuthor: !sameAuthor }
}))

const subtitle = computed(() => {
  if (!room.value) return ''
  if (room.value.kind === 'DIRECT') {
    const other = room.value.members.find(member => member.userId !== auth.user?.id)
    return other?.position ?? ''
  }
  return t('team.chat.kinds.' + room.value.kind) + ' · ' + t('team.chat.members', room.value.members.length)
})
</script>

<template>
  <div class="flex h-full min-h-0">
    <section class="flex min-w-0 flex-1 flex-col">
      <header class="flex items-center gap-2 border-b px-3 py-2.5 sm:px-4">
        <button type="button" class="rounded-md p-1.5 text-muted-foreground hover:bg-secondary md:hidden" :aria-label="t('team.chat.back')" @click="emit('back')">
          <Icon name="lucide:arrow-left" class="size-4" />
        </button>
        <div class="min-w-0 flex-1">
          <p class="truncate text-sm font-semibold">
            <Icon v-if="room?.kind === 'CHANNEL'" name="lucide:megaphone" class="mr-1 inline size-3.5 text-muted-foreground" />
            <Icon v-else-if="room?.kind === 'GROUP'" name="lucide:users" class="mr-1 inline size-3.5 text-muted-foreground" />
            {{ room?.name ?? '…' }}
          </p>
          <p class="truncate text-xs text-muted-foreground">{{ subtitle }}</p>
        </div>
        <button
          v-if="room"
          type="button"
          class="rounded-md p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
          :title="room.archived ? t('team.chat.unarchive') : t('team.chat.archive')"
          :aria-label="room.archived ? t('team.chat.unarchive') : t('team.chat.archive')"
          @click="setArchived(!room.archived)"
        >
          <Icon :name="room.archived ? 'lucide:archive-restore' : 'lucide:archive'" class="size-4" />
        </button>
        <button
          v-if="room && room.kind !== 'DIRECT'"
          type="button"
          class="rounded-md p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
          :aria-label="t('team.chat.info')"
          :aria-pressed="showInfo"
          @click="showInfo = !showInfo"
        >
          <Icon name="lucide:info" class="size-4" />
        </button>
      </header>

      <div ref="scroller" class="min-h-0 flex-1 overflow-y-auto px-3 py-3 sm:px-5">
        <p v-if="loadError" role="alert" class="py-10 text-center text-sm text-destructive">{{ loadError }}</p>
        <div v-else-if="loading" class="space-y-3 py-4">
          <div v-for="n in 5" :key="n" class="h-10 w-2/3 rounded-lg bg-muted" :class="n % 2 ? '' : 'ml-auto'" />
        </div>
        <template v-else>
          <div v-if="hasMore" class="mb-3 text-center">
            <button type="button" class="rounded-full border px-3 py-1 text-xs hover:bg-secondary" @click="loadEarlier">
              {{ t('team.chat.earlier') }}
            </button>
          </div>
          <p v-if="messages.length === 0" class="py-16 text-center text-sm text-muted-foreground">{{ t('team.chat.noMessages') }}</p>

          <template v-for="row in rows" :key="row.message.id">
            <p v-if="row.newDay" class="my-3 text-center text-xs text-muted-foreground">{{ formatDay(row.message.createdAt) }}</p>
            <div
              :id="'m-' + row.message.id"
              class="group flex gap-2.5"
              :class="[row.showAuthor ? 'mt-3' : 'mt-0.5', mine(row.message) ? 'flex-row-reverse' : '']"
            >
              <span
                class="grid size-8 shrink-0 place-items-center rounded-full bg-secondary text-xs font-medium"
                :class="row.showAuthor ? '' : 'invisible'"
                aria-hidden="true"
              >{{ initials(row.message.author) }}</span>
              <div class="max-w-[78%] min-w-0" :class="mine(row.message) ? 'items-end text-right' : ''">
                <p v-if="row.showAuthor && !mine(row.message) && room?.kind !== 'DIRECT'" class="mb-0.5 text-xs font-medium text-muted-foreground">
                  {{ row.message.author ? row.message.author.firstName + ' ' + row.message.author.lastName : t('team.chat.formerColleague') }}
                </p>
                <div
                  class="inline-block rounded-2xl px-3 py-2 text-left text-sm"
                  :class="row.message.deleted
                    ? 'border border-dashed text-muted-foreground italic'
                    : mine(row.message) ? 'bg-primary text-primary-foreground' : 'bg-secondary'"
                >
                  <template v-if="row.message.deleted">{{ t('team.chat.deleted') }}</template>
                  <template v-else>
                    <a
                      v-if="row.message.replyTo"
                      :href="'#m-' + row.message.replyTo.id"
                      class="mb-1.5 block border-l-2 pl-2 text-xs opacity-80"
                      :class="mine(row.message) ? 'border-primary-foreground/60' : 'border-primary'"
                    >
                      <span class="font-medium">{{ row.message.replyTo.author?.firstName ?? '' }}</span>
                      <span class="line-clamp-2">
                        {{ row.message.replyTo.deleted ? t('team.chat.deleted') : row.message.replyTo.body || (row.message.replyTo.file ? t('team.chat.file') : '') }}
                      </span>
                    </a>
                    <a v-if="row.message.file && isImage(row.message)" :href="row.message.file.url" target="_blank" rel="noopener" class="mb-1 block">
                      <img :src="row.message.file.url" :alt="row.message.file.name ?? ''" class="max-h-64 rounded-lg object-contain" loading="lazy">
                    </a>
                    <a
                      v-else-if="row.message.file"
                      :href="row.message.file.url"
                      target="_blank"
                      rel="noopener"
                      class="mb-1 flex items-center gap-2 rounded-lg px-2 py-1.5"
                      :class="mine(row.message) ? 'bg-primary-foreground/15' : 'bg-background'"
                    >
                      <Icon name="lucide:paperclip" class="size-4 shrink-0" />
                      <span class="min-w-0 truncate">{{ row.message.file.name }}</span>
                      <span v-if="row.message.file.size" class="shrink-0 text-xs opacity-70">{{ formatBytes(row.message.file.size) }}</span>
                    </a>
                    <p v-if="row.message.body" class="whitespace-pre-wrap break-words">{{ row.message.body }}</p>
                  </template>
                </div>
                <p class="mt-0.5 flex items-center gap-1.5 px-1 text-[11px] text-muted-foreground" :class="mine(row.message) ? 'justify-end' : ''">
                  <Icon v-if="row.message.saved" name="lucide:bookmark" class="size-3" />
                  {{ time(row.message.createdAt) }}
                  <template v-if="row.message.editedAt && !row.message.deleted"> · {{ t('team.chat.edited') }}</template>
                  <span v-if="!row.message.deleted" class="hidden gap-1 group-hover:inline-flex group-focus-within:inline-flex">
                    <button v-if="room?.canWrite" type="button" class="rounded px-1 hover:bg-secondary hover:text-foreground" @click="startReply(row.message)">{{ t('team.chat.reply') }}</button>
                    <button type="button" class="rounded px-1 hover:bg-secondary hover:text-foreground" @click="toggleSave(row.message)">
                      {{ row.message.saved ? t('team.chat.unsave') : t('team.chat.save') }}
                    </button>
                    <button v-if="mine(row.message)" type="button" class="rounded px-1 hover:bg-secondary hover:text-foreground" @click="startEdit(row.message)">{{ t('common.actions.edit') }}</button>
                    <button v-if="canDelete(row.message)" type="button" class="rounded px-1 hover:bg-destructive/10 hover:text-destructive" @click="remove(row.message)">{{ t('common.actions.delete') }}</button>
                  </span>
                </p>
              </div>
            </div>
          </template>
        </template>
      </div>

      <footer class="border-t p-2.5 sm:p-3">
        <p v-if="room && !room.canWrite" class="py-2 text-center text-sm text-muted-foreground">{{ t('team.chat.readOnly') }}</p>
        <template v-else>
          <p v-if="sendError" role="alert" class="mb-1.5 text-xs text-destructive">{{ sendError }}</p>
          <div v-if="replyTo || editing || file" class="mb-1.5 flex items-center gap-2 rounded-md bg-secondary px-2.5 py-1.5 text-xs">
            <Icon :name="editing ? 'lucide:pencil' : file ? 'lucide:paperclip' : 'lucide:reply'" class="size-3.5 shrink-0" />
            <span class="min-w-0 flex-1 truncate">
              <template v-if="editing">{{ t('team.chat.editing') }}</template>
              <template v-else-if="replyTo">{{ t('team.chat.replyingTo', { name: replyTo.author?.firstName ?? '' }) }}: {{ replyTo.body }}</template>
              <template v-if="file"> {{ file.name }}</template>
            </span>
            <button type="button" class="rounded p-0.5 hover:bg-background" :aria-label="t('common.actions.cancel')" @click="editing ? cancelCompose() : (file ? (file = null) : (replyTo = null))">
              <Icon name="lucide:x" class="size-3.5" />
            </button>
          </div>
          <div class="flex items-end gap-2">
            <input ref="fileInput" type="file" class="hidden" @change="pickFile">
            <button
              v-if="!editing"
              type="button"
              class="grid size-9 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground"
              :aria-label="t('team.chat.attach')"
              @click="fileInput?.click()"
            >
              <Icon name="lucide:paperclip" class="size-4" />
            </button>
            <textarea
              v-model="draft"
              rows="1"
              maxlength="8000"
              :placeholder="t('team.chat.placeholder')"
              :aria-label="t('team.chat.placeholder')"
              class="max-h-40 min-h-9 flex-1 resize-none rounded-md border bg-background px-3 py-2 text-sm outline-none focus:border-ring"
              @keydown="onKey"
            />
            <button
              type="button"
              class="grid size-9 shrink-0 place-items-center rounded-md bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-50"
              :disabled="sending || (!draft.trim() && !file)"
              :aria-label="t('team.chat.send')"
              @click="send"
            >
              <Icon :name="sending ? 'lucide:loader-circle' : 'lucide:send-horizontal'" class="size-4" :class="sending ? 'animate-spin' : ''" />
            </button>
          </div>
        </template>
      </footer>
    </section>

    <ChatRoomInfo
      v-if="showInfo && room && room.kind !== 'DIRECT'"
      class="absolute inset-0 z-10 sm:static"
      :room="room"
      @close="showInfo = false"
      @changed="loadRoom().then(() => emit('changed'))"
      @left="emit('left')"
    />
  </div>
</template>
