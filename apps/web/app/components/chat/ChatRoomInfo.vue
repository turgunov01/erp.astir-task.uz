<script setup lang="ts">
import { apiErrorMessage, apiRequest } from '~/composables/useApi'
import { useAuthStore } from '~/stores/auth'
import ChatPeoplePicker from '~/components/chat/ChatPeoplePicker.vue'

/**
 * A group's or channel's card: name and description (admins edit), members
 * with their roles; admins add and remove people, the owner makes admins.
 */
export interface RoomDetail {
  id: string
  kind: 'DIRECT' | 'GROUP' | 'CHANNEL'
  name: string | null
  description: string | null
  myRole: 'OWNER' | 'ADMIN' | 'MEMBER'
  canWrite: boolean
  canModerate: boolean
  archived: boolean
  members: Array<{ userId: string, role: string, firstName: string, lastName: string, avatarUrl: string | null, position: string | null }>
}

const props = defineProps<{ room: RoomDetail }>()
const emit = defineEmits<{ (e: 'close'): void, (e: 'changed'): void, (e: 'left'): void }>()
const { t } = useI18n()
const auth = useAuthStore()

const name = ref(props.room.name ?? '')
const description = ref(props.room.description ?? '')
watch(() => props.room, room => {
  name.value = room.name ?? ''
  description.value = room.description ?? ''
})
const adding = ref(false)
const toAdd = ref<string[]>([])
const busy = ref(false)
const error = ref('')

async function run(action: () => Promise<unknown>, after: 'changed' | 'left' = 'changed') {
  busy.value = true
  error.value = ''
  try {
    await action()
    if (after === 'left') emit('left')
    else emit('changed')
  } catch (err) {
    error.value = apiErrorMessage(err, t('common.errors.saveFailed'))
  } finally {
    busy.value = false
  }
}

const base = computed(() => '/api/chat/rooms/' + props.room.id)
const saveInfo = () => run(() => apiRequest(base.value, { method: 'PATCH', body: { name: name.value.trim(), description: description.value.trim() || null } }))
const addPeople = () => run(async () => {
  await apiRequest(base.value + '/members', { method: 'POST', body: { userIds: toAdd.value } })
  toAdd.value = []
  adding.value = false
})
const remove = (userId: string) => run(() => apiRequest(base.value + '/members/' + userId, { method: 'DELETE' }))
const setRole = (userId: string, role: 'ADMIN' | 'MEMBER') => run(() => apiRequest(base.value + '/members/' + userId, { method: 'PATCH', body: { role } }))
const leave = () => run(() => apiRequest(base.value + '/members/' + auth.user!.id, { method: 'DELETE' }), 'left')
const confirmDelete = ref(false)
const destroy = () => run(() => apiRequest(base.value, { method: 'DELETE' }), 'left')

const dirtyInfo = computed(() => name.value.trim() !== (props.room.name ?? '') || description.value.trim() !== (props.room.description ?? ''))
</script>

<template>
  <aside class="flex h-full w-full flex-col border-l bg-background sm:w-80" :aria-label="t('team.chat.info')">
    <header class="flex items-center justify-between border-b px-4 py-3">
      <h2 class="text-sm font-semibold">{{ t('team.chat.info') }}</h2>
      <button type="button" class="rounded-md p-1.5 text-muted-foreground hover:bg-secondary" :aria-label="t('common.actions.close')" @click="emit('close')">
        <Icon name="lucide:x" class="size-4" />
      </button>
    </header>
    <div class="flex-1 space-y-4 overflow-y-auto p-4">
      <p v-if="error" role="alert" class="text-sm text-destructive">{{ error }}</p>

      <div v-if="props.room.canModerate" class="space-y-2">
        <input v-model="name" maxlength="120" :aria-label="t('team.chat.namePlaceholder')" class="h-9 w-full rounded-md border bg-background px-3 text-sm outline-none focus:border-ring">
        <textarea v-model="description" maxlength="1000" rows="2" :placeholder="t('team.chat.descriptionPlaceholder')" class="w-full rounded-md border bg-background px-3 py-2 text-sm outline-none focus:border-ring" />
        <button v-if="dirtyInfo" type="button" class="h-8 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground disabled:opacity-50" :disabled="busy || !name.trim()" @click="saveInfo">
          {{ t('common.actions.save') }}
        </button>
      </div>
      <div v-else>
        <p class="font-medium">{{ props.room.name }}</p>
        <p v-if="props.room.description" class="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">{{ props.room.description }}</p>
      </div>

      <section>
        <div class="flex items-center justify-between">
          <h3 class="text-xs font-medium uppercase tracking-wider text-muted-foreground">{{ t('team.chat.members', props.room.members.length) }}</h3>
          <button v-if="props.room.canModerate && !adding" type="button" class="text-xs text-primary hover:underline" @click="adding = true">
            {{ t('team.chat.addMembers') }}
          </button>
        </div>
        <div v-if="adding" class="mt-2 space-y-2">
          <ChatPeoplePicker v-model="toAdd" :exclude="props.room.members.map(member => member.userId)" />
          <div class="flex justify-end gap-2">
            <button type="button" class="px-2 text-xs text-muted-foreground" @click="adding = false">{{ t('common.actions.cancel') }}</button>
            <button type="button" class="h-8 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground disabled:opacity-50" :disabled="busy || toAdd.length === 0" @click="addPeople">
              {{ t('team.chat.add') }}
            </button>
          </div>
        </div>
        <ul class="mt-2 divide-y">
          <li v-for="member in props.room.members" :key="member.userId" class="flex items-center gap-2 py-2 text-sm">
            <div class="min-w-0 flex-1">
              <p class="truncate font-medium">{{ member.firstName }} {{ member.lastName }}</p>
              <p class="truncate text-xs text-muted-foreground">
                {{ t('team.chat.roles.' + member.role) }}<template v-if="member.position"> · {{ member.position }}</template>
              </p>
            </div>
            <template v-if="member.userId !== auth.user?.id && member.role !== 'OWNER'">
              <button
                v-if="props.room.myRole === 'OWNER'"
                type="button"
                class="rounded p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
                :title="member.role === 'ADMIN' ? t('team.chat.makeMember') : t('team.chat.makeAdmin')"
                :aria-label="member.role === 'ADMIN' ? t('team.chat.makeMember') : t('team.chat.makeAdmin')"
                :disabled="busy"
                @click="setRole(member.userId, member.role === 'ADMIN' ? 'MEMBER' : 'ADMIN')"
              >
                <Icon :name="member.role === 'ADMIN' ? 'lucide:shield-off' : 'lucide:shield'" class="size-4" />
              </button>
              <button
                v-if="props.room.canModerate"
                type="button"
                class="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                :aria-label="t('team.chat.remove', { name: member.firstName })"
                :disabled="busy"
                @click="remove(member.userId)"
              >
                <Icon name="lucide:user-minus" class="size-4" />
              </button>
            </template>
          </li>
        </ul>
      </section>
    </div>
    <footer class="space-y-2 border-t p-4">
      <button type="button" class="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm text-muted-foreground hover:bg-secondary hover:text-foreground" :disabled="busy" @click="leave">
        <Icon name="lucide:log-out" class="size-4" /> {{ t('team.chat.leave') }}
      </button>
      <template v-if="props.room.myRole === 'OWNER'">
        <button v-if="!confirmDelete" type="button" class="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm text-destructive hover:bg-destructive/10" @click="confirmDelete = true">
          <Icon name="lucide:trash-2" class="size-4" /> {{ t('team.chat.deleteRoom') }}
        </button>
        <div v-else class="rounded-md border border-destructive/40 p-2 text-xs">
          <p>{{ t('team.chat.deleteConfirm') }}</p>
          <div class="mt-2 flex justify-end gap-2">
            <button type="button" class="px-2 text-muted-foreground" @click="confirmDelete = false">{{ t('common.actions.cancel') }}</button>
            <button type="button" class="rounded bg-destructive px-2 py-1 font-medium text-white" :disabled="busy" @click="destroy">{{ t('common.actions.delete') }}</button>
          </div>
        </div>
      </template>
    </footer>
  </aside>
</template>
