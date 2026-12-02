<script setup lang="ts">
/**
 * People to write to, with a search box: one click picks (`single`), or a
 * checkbox list for a group's members. Leaves out `exclude` (already in).
 */
export interface ChatPerson {
  id: string
  firstName: string
  lastName: string
  avatarUrl: string | null
  position: string | null
}

const props = defineProps<{ single?: boolean, exclude?: string[] }>()
const selected = defineModel<string[]>({ default: () => [] })
const emit = defineEmits<{ (e: 'pick', person: ChatPerson): void }>()

const { t } = useI18n()
const search = ref('')
const { data, pending } = useFetch<{ data: ChatPerson[] }>('/api/chat/people', {
  credentials: 'include',
  default: () => ({ data: [] })
})

const people = computed(() => {
  const needle = search.value.trim().toLowerCase()
  const skip = new Set(props.exclude ?? [])
  return (data.value?.data ?? [])
    .filter(person => !skip.has(person.id))
    .filter(person => !needle || (person.firstName + ' ' + person.lastName + ' ' + (person.position ?? '')).toLowerCase().includes(needle))
})

function toggle(id: string) {
  selected.value = selected.value.includes(id) ? selected.value.filter(value => value !== id) : [...selected.value, id]
}

const initials = (person: ChatPerson) => (person.firstName.charAt(0) + person.lastName.charAt(0)).toUpperCase()
</script>

<template>
  <div>
    <input
      v-model="search"
      type="search"
      :placeholder="t('team.chat.searchPeople')"
      :aria-label="t('team.chat.searchPeople')"
      class="h-9 w-full rounded-md border bg-background px-3 text-sm outline-none focus:border-ring"
    >
    <ul class="mt-2 max-h-72 overflow-y-auto rounded-md border">
      <li v-if="pending && people.length === 0" class="px-3 py-3 text-sm text-muted-foreground">…</li>
      <li v-else-if="people.length === 0" class="px-3 py-3 text-sm text-muted-foreground">{{ t('team.chat.nobodyFound') }}</li>
      <li v-for="person in people" :key="person.id">
        <button
          v-if="props.single"
          type="button"
          class="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm hover:bg-secondary"
          @click="emit('pick', person)"
        >
          <span class="grid size-7 shrink-0 place-items-center rounded-full bg-secondary text-xs font-medium">{{ initials(person) }}</span>
          <span class="min-w-0">
            <span class="block truncate font-medium">{{ person.firstName }} {{ person.lastName }}</span>
            <span v-if="person.position" class="block truncate text-xs text-muted-foreground">{{ person.position }}</span>
          </span>
        </button>
        <label v-else class="flex cursor-pointer items-center gap-2.5 px-3 py-2 text-sm hover:bg-secondary">
          <input type="checkbox" class="size-4" :checked="selected.includes(person.id)" @change="toggle(person.id)">
          <span class="min-w-0">
            <span class="block truncate font-medium">{{ person.firstName }} {{ person.lastName }}</span>
            <span v-if="person.position" class="block truncate text-xs text-muted-foreground">{{ person.position }}</span>
          </span>
        </label>
      </li>
    </ul>
    <p v-if="!props.single && selected.length > 0" class="mt-1.5 text-xs text-muted-foreground">
      {{ t('team.chat.selected', selected.length) }}
    </p>
  </div>
</template>
