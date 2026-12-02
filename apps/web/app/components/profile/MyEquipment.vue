<script setup lang="ts">
/**
 * «Моя техника» on the profile: the equipment the studio gave this person,
 * workstations with the parts inside. Hidden when there is none.
 */
const { t } = useI18n()

interface Part { id: string, name: string, kind: string, specs: string | null }
interface Item {
  id: string
  name: string
  kind: string
  specs: string | null
  status: string
  inventoryNumber: string | null
  parts: Part[]
}

const { data } = useFetch<{ data: Item[] }>('/api/equipment/mine', {
  credentials: 'include',
  default: () => ({ data: [] })
})
const items = computed(() => data.value?.data ?? [])
</script>

<template>
  <section v-if="items.length > 0" class="mb-6 rounded-xl border bg-card p-5" aria-labelledby="profile-equipment">
    <h2 id="profile-equipment" class="text-sm font-medium">{{ t('team.equipment.mine') }}</h2>
    <ul class="mt-3 space-y-3">
      <li v-for="item in items" :key="item.id" class="text-sm">
        <p class="font-medium">
          {{ item.name }}
          <span class="font-normal text-muted-foreground">· {{ labelOf(EQUIPMENT_KIND_LABEL, item.kind) }}</span>
          <span v-if="item.inventoryNumber" class="ml-1 font-mono text-xs text-muted-foreground">{{ item.inventoryNumber }}</span>
          <span v-if="item.status !== 'WORKING'" class="ml-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-xs text-amber-700 dark:text-amber-400">
            {{ labelOf(EQUIPMENT_STATUS_LABEL, item.status) }}
          </span>
        </p>
        <p v-if="item.specs" class="text-xs text-muted-foreground">{{ item.specs }}</p>
        <ul v-if="item.parts.length > 0" class="mt-1 space-y-0.5 border-l pl-3 text-xs text-muted-foreground">
          <li v-for="part in item.parts" :key="part.id">
            {{ labelOf(EQUIPMENT_KIND_LABEL, part.kind) }}: {{ part.name }}<template v-if="part.specs"> · {{ part.specs }}</template>
          </li>
        </ul>
      </li>
    </ul>
    <p class="mt-3 text-xs text-muted-foreground">{{ t('team.equipment.mineHint') }}</p>
  </section>
</template>
