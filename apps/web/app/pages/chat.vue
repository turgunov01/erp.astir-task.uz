<script setup lang="ts">
import ChatConversation from '~/components/chat/ChatConversation.vue'
import ChatNewDialog from '~/components/chat/ChatNewDialog.vue'

/**
 * «Чат» — the old system's «Chat rooms»: personal chats, groups and
 * channels, «Сохранённые» and «Архив». The list on the left, the open room on
 * the right; on a phone one at a time. The open room lives in the URL
 * (?room=…), so a link to a conversation can be passed on.
 */
const { t } = useI18n()
useHead({ title: computed(() => t('team.chat.title')) })

const route = useRoute()
const router = useRouter()

const FILTERS = ['all', 'direct', 'group', 'channel', 'saved', 'archived'] as const
type Filter = typeof FILTERS[number]
const FILTER_ICON: Record<Filter, string> = {
  all: 'lucide:messages-square',
  direct: 'lucide:user',
  group: 'lucide:users',
  channel: 'lucide:megaphone',
  saved: 'lucide:bookmark',
  archived: 'lucide:archive'
}

const filter = ref<Filter>((FILTERS as readonly string[]).includes(String(route.query.filter)) ? route.query.filter as Filter : 'all')
const search = ref('')
const roomId = ref(typeof route.query.room === 'string' ? route.query.room : '')
const newOpen = ref(false)

watch([filter, roomId], () => {
  router.replace({ query: { filter: filter.value === 'all' ? undefined : filter.value, room: roomId.value || undefined } })
})

interface RoomRow {
  id: string
  kind: 'DIRECT' | 'GROUP' | 'CHANNEL'
  name: string | null
  memberCount: number
  canWrite: boolean
  archived: boolean
  lastMessageAt: string
  lastMessage: { text: string, deleted: boolean, file: boolean, at: string, author: { id: string, firstName: string } | null } | null
  unread: number
}

const roomQuery = computed(() => ({ filter: filter.value === 'saved' ? 'all' : filter.value, search: search.value.trim() || undefined }))
const { data: roomsData, refresh: refreshRooms, pending: roomsPending } = useFetch<{ data: RoomRow[] }>('/api/chat/rooms', {
  query: roomQuery,
  credentials: 'include',
  watch: [roomQuery],
  default: () => ({ data: [] })
})
const rooms = computed(() => roomsData.value?.data ?? [])

interface SavedRow {
  id: string
  roomId: string
  body: string
  createdAt: string
  file: { name: string | null } | null
  author: { firstName: string, lastName: string } | null
  room: { id: string, kind: string, name: string | null }
}
const { data: savedData, refresh: refreshSaved } = useFetch<{ data: SavedRow[] }>('/api/chat/saved', {
  credentials: 'include',
  default: () => ({ data: [] }),
  immediate: filter.value === 'saved'
})
watch(filter, value => { if (value === 'saved') void refreshSaved() })

/* The list refreshes on its own every 10 seconds: new rooms, last lines, unread. */
let timer: ReturnType<typeof setInterval> | null = null
onMounted(() => { timer = setInterval(() => { if (!document.hidden) void refreshRooms() }, 10_000) })
onBeforeUnmount(() => { if (timer) clearInterval(timer) })

function open(id: string) {
  roomId.value = id
}

function opened(id: string) {
  newOpen.value = false
  if (filter.value === 'archived' || filter.value === 'saved') filter.value = 'all'
  roomId.value = id
  void refreshRooms()
}

function left() {
  roomId.value = ''
  void refreshRooms()
}

const initials = (name: string | null) => (name ?? '?').split(' ').map(part => part.charAt(0)).join('').slice(0, 2).toUpperCase()
const when = (value: string) => {
  const date = new Date(value)
  return date.toDateString() === new Date().toDateString()
    ? new Intl.DateTimeFormat(intlTag(), { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(date)
    : formatDay(value)
}
function lastLine(room: RoomRow) {
  const last = room.lastMessage
  if (!last) return t('team.chat.noMessagesYet')
  const text = last.deleted ? t('team.chat.deleted') : last.text || (last.file ? t('team.chat.file') : '')
  return room.kind !== 'DIRECT' && last.author ? last.author.firstName + ': ' + text : text
}
</script>

<template>
  <div class="flex h-full min-h-0 overflow-hidden bg-background">
    <!-- Room list -->
    <aside
      class="flex w-full min-w-0 flex-col border-r md:w-80 md:shrink-0"
      :class="roomId ? 'hidden md:flex' : 'flex'"
      :aria-label="t('team.chat.title')"
    >
      <div class="flex items-center gap-2 border-b px-3 py-2.5">
        <h1 class="flex-1 text-base font-semibold">{{ t('team.chat.title') }}</h1>
        <button
          type="button"
          class="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-2.5 text-xs font-medium text-primary-foreground hover:opacity-90"
          @click="newOpen = true"
        >
          <Icon name="lucide:plus" class="size-4" /> {{ t('team.chat.new') }}
        </button>
      </div>
      <div class="scrollbar-none flex gap-1 overflow-x-auto border-b px-2 py-2">
        <button
          v-for="key in FILTERS"
          :key="key"
          type="button"
          class="inline-flex h-7 shrink-0 items-center gap-1 rounded-full px-2.5 text-xs"
          :class="filter === key ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-secondary'"
          :aria-pressed="filter === key"
          @click="filter = key"
        >
          <Icon :name="FILTER_ICON[key]" class="size-3.5" /> {{ t('team.chat.filters.' + key) }}
        </button>
      </div>
      <div v-if="filter !== 'saved'" class="border-b px-3 py-2">
        <input
          v-model="search"
          type="search"
          :placeholder="t('team.chat.search')"
          :aria-label="t('team.chat.search')"
          class="h-8 w-full rounded-md border bg-background px-2.5 text-sm outline-none focus:border-ring"
        >
      </div>

      <ul v-if="filter === 'saved'" class="min-h-0 flex-1 divide-y overflow-y-auto">
        <li v-if="(savedData?.data ?? []).length === 0" class="px-4 py-10 text-center text-sm text-muted-foreground">{{ t('team.chat.savedEmpty') }}</li>
        <li v-for="item in savedData?.data ?? []" :key="item.id">
          <button type="button" class="block w-full px-3 py-2.5 text-left hover:bg-secondary/60" @click="open(item.roomId)">
            <p class="flex justify-between gap-2 text-xs text-muted-foreground">
              <span class="truncate">{{ item.room.name ?? (item.author ? item.author.firstName + ' ' + item.author.lastName : '') }}</span>
              <span class="shrink-0">{{ when(item.createdAt) }}</span>
            </p>
            <p class="mt-0.5 line-clamp-3 text-sm">{{ item.body || item.file?.name }}</p>
          </button>
        </li>
      </ul>

      <ul v-else class="min-h-0 flex-1 overflow-y-auto" :class="roomsPending && rooms.length === 0 ? 'opacity-60' : ''">
        <li v-if="rooms.length === 0 && !roomsPending" class="px-4 py-10 text-center text-sm text-muted-foreground">
          {{ filter === 'archived' ? t('team.chat.archiveEmpty') : t('team.chat.listEmpty') }}
        </li>
        <li v-for="room in rooms" :key="room.id">
          <button
            type="button"
            class="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-secondary/60"
            :class="roomId === room.id ? 'bg-secondary' : ''"
            @click="open(room.id)"
          >
            <span class="relative grid size-10 shrink-0 place-items-center rounded-full bg-secondary text-sm font-medium">
              <Icon v-if="room.kind === 'CHANNEL'" name="lucide:megaphone" class="size-4" />
              <Icon v-else-if="room.kind === 'GROUP'" name="lucide:users" class="size-4" />
              <template v-else>{{ initials(room.name) }}</template>
            </span>
            <span class="min-w-0 flex-1">
              <span class="flex items-baseline justify-between gap-2">
                <span class="truncate text-sm" :class="room.unread > 0 ? 'font-semibold' : 'font-medium'">{{ room.name }}</span>
                <span v-if="room.lastMessage" class="shrink-0 text-[11px] text-muted-foreground">{{ when(room.lastMessage.at) }}</span>
              </span>
              <span class="flex items-center justify-between gap-2">
                <span class="truncate text-xs text-muted-foreground">{{ lastLine(room) }}</span>
                <span v-if="room.unread > 0" class="grid min-w-5 shrink-0 place-items-center rounded-full bg-primary px-1.5 text-[11px] font-semibold leading-5 text-primary-foreground">
                  {{ room.unread > 99 ? '99+' : room.unread }}
                </span>
              </span>
            </span>
          </button>
        </li>
      </ul>
    </aside>

    <!-- Open room -->
    <main class="relative min-w-0 flex-1" :class="roomId ? 'block' : 'hidden md:block'">
      <ChatConversation
        v-if="roomId"
        :room-id="roomId"
        @back="roomId = ''"
        @changed="refreshRooms()"
        @left="left"
      />
      <div v-else class="grid h-full place-items-center px-6 text-center">
        <div>
          <Icon name="lucide:message-circle" class="size-10 text-muted-foreground/50" />
          <p class="mt-3 text-sm text-muted-foreground">{{ t('team.chat.pick') }}</p>
        </div>
      </div>
    </main>

    <ChatNewDialog v-if="newOpen" @close="newOpen = false" @opened="opened" />
  </div>
</template>
