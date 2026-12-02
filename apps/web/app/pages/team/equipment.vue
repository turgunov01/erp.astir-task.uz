<script setup lang="ts">
import type { Column } from '~/components/DataTable.vue'
import { useListResource } from '~/composables/useApi'
import { useEntityCrud } from '~/composables/useEntityCrud'
import { useFilterOptions } from '~/composables/useFilterOptions'
import { EQUIPMENT_FORM } from '~/utils/entity-forms'
import { PERMISSION } from '@astir/types'
import { useAuthStore } from '~/stores/auth'

/**
 * «Техника» — the studio's equipment, the old system's «Texnikalar»:
 * workstations with the parts inside them, monitors, tablets; who holds what
 * and what is free in the store. A workstation row unfolds into its parts.
 */
const { t } = useI18n()

useHead({ title: computed(() => t('team.equipment.title')) })

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const canManage = computed(() => auth.can(PERMISSION.EQUIPMENT_MANAGE))

const page = ref(Number(route.query.page ?? 1))
const search = ref(String(route.query.search ?? ''))
const kind = ref(String(route.query.kind ?? ''))
const status = ref(String(route.query.status ?? ''))
const employeeId = ref(String(route.query.employeeId ?? ''))
/** «Свободная техника»: what nobody holds. */
const free = ref(route.query.free === 'true')

watch([search, kind, status, employeeId, free, page], () => {
  router.replace({
    query: {
      page: page.value > 1 ? String(page.value) : undefined,
      search: search.value || undefined,
      kind: kind.value || undefined,
      status: status.value || undefined,
      employeeId: employeeId.value || undefined,
      free: free.value ? 'true' : undefined
    }
  })
})
watch([kind, status, employeeId, free], () => { page.value = 1 })

const filters = computed(() => ({
  page: page.value,
  limit: 25,
  search: search.value || undefined,
  kind: kind.value || undefined,
  status: status.value || undefined,
  employeeId: free.value ? undefined : employeeId.value || undefined,
  free: free.value ? 'true' : undefined,
  // Parts are listed inside their workstation, unless a kind of part is asked for.
  topLevel: kind.value || search.value ? undefined : 'true'
}))

interface Part { id: string, name: string, kind: string, specs: string | null, status: string, inventoryNumber: string | null }
interface EquipmentRow {
  id: string
  name: string
  kind: string
  inventoryNumber: string | null
  serialNumber: string | null
  specs: string | null
  status: string
  purchasedAt: string | null
  cost: string | null
  currency: string | null
  employee: { id: string, position: string, user: { id: string, firstName: string, lastName: string } } | null
  parent: { id: string, name: string, inventoryNumber: string | null } | null
  parts: Part[]
}

const { items, meta, summary, pending, errorMessage, refresh } =
  useListResource<EquipmentRow, { byKind: { kind: string, count: number }[] }>('/api/equipment', filters as never)

const crud = useEntityCrud({
  endpoint: '/api/equipment',
  refresh: () => refresh(),
  get entityLabel() { return t('team.equipment.entity') }
})

const employeeOptions = useFilterOptions<{ id: string, user: { firstName: string, lastName: string } }>(
  '/api/employees',
  row => row.user.firstName + ' ' + row.user.lastName
)

const open = ref<Set<string>>(new Set())
function toggle(id: string) {
  const next = new Set(open.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  open.value = next
}

const KIND_ICON: Record<string, string> = {
  WORKSTATION: 'lucide:pc-case', LAPTOP: 'lucide:laptop', MONITOR: 'lucide:monitor', KEYBOARD: 'lucide:keyboard',
  MOUSE: 'lucide:mouse', TABLET: 'lucide:tablet', HEADPHONES: 'lucide:headphones', SPEAKERS: 'lucide:speaker',
  WEBCAM: 'lucide:webcam', PRINTER: 'lucide:printer', CPU: 'lucide:cpu', GPU: 'lucide:microchip',
  RAM: 'lucide:memory-stick', SSD: 'lucide:hard-drive', HDD: 'lucide:hard-drive', UPS: 'lucide:battery-charging',
  NETWORK: 'lucide:router', CABLE: 'lucide:cable'
}
const iconOf = (value: string) => KIND_ICON[value] ?? 'lucide:box'

const STATUS_TONE: Record<string, string> = {
  WORKING: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400',
  REPAIR: 'bg-amber-500/15 text-amber-700 dark:text-amber-400',
  RETIRED: 'bg-secondary text-muted-foreground'
}

const columns = computed<Column[]>(() => [
  { key: 'name', label: t('team.equipment.columns.name'), width: '30%' },
  { key: 'kind', label: t('team.equipment.columns.kind'), width: '14%' },
  { key: 'holder', label: t('team.equipment.columns.holder'), width: '20%' },
  { key: 'inventory', label: t('team.equipment.columns.inventory'), width: '14%' },
  { key: 'status', label: t('team.equipment.columns.status'), width: '12%' },
  ...(canManage.value ? [{ key: 'actions', label: '', width: '56px' }] : [])
])

const SELECT = 'h-9 rounded-md border bg-background px-2.5 text-sm outline-none focus:border-ring'
</script>

<template>
  <div class="mx-auto max-w-7xl px-4 py-8 sm:px-6">
    <header class="mb-6">
      <p class="text-xs font-medium uppercase tracking-[0.18em] text-muted-foreground">{{ t('team.equipment.eyebrow') }}</p>
      <h1 class="mt-1.5 text-2xl font-semibold tracking-tight">{{ t('team.equipment.title') }}</h1>
      <p class="mt-1 max-w-2xl text-sm text-muted-foreground">{{ t('team.equipment.intro') }}</p>
      <div class="mt-3 flex flex-wrap items-center justify-between gap-3">
        <p class="text-sm text-muted-foreground">{{ t('finance.count.records', meta.total) }}</p>
        <button
          v-if="canManage"
          type="button"
          class="inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          @click="crud.openCreate()"
        >
          <Icon name="lucide:plus" class="size-4" />
          {{ t('team.equipment.create') }}
        </button>
      </div>
    </header>

    <!-- What the studio has, by kind; a chip filters the list to that kind. -->
    <div v-if="(summary?.byKind ?? []).length > 0" class="mb-4 flex flex-wrap gap-1.5">
      <button
        v-for="row in summary?.byKind ?? []"
        :key="row.kind"
        type="button"
        class="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs"
        :class="kind === row.kind ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-secondary'"
        @click="kind = kind === row.kind ? '' : row.kind"
      >
        <Icon :name="iconOf(row.kind)" class="size-3.5" />
        {{ labelOf(EQUIPMENT_KIND_LABEL, row.kind) }}
        <span class="tabular-nums opacity-70">{{ row.count }}</span>
      </button>
    </div>

    <div class="mb-3 flex flex-wrap items-center gap-2">
      <select v-model="kind" :class="SELECT" :aria-label="t('team.equipment.columns.kind')">
        <option value="">{{ t('team.equipment.allKinds') }}</option>
        <option v-for="(label, value) in EQUIPMENT_KIND_LABEL" :key="value" :value="value">{{ label }}</option>
      </select>
      <select v-model="employeeId" :class="SELECT" :disabled="free" :aria-label="t('team.equipment.columns.holder')">
        <option value="">{{ t('finance.filters.allEmployees') }}</option>
        <option v-for="option in employeeOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
      </select>
      <select v-model="status" :class="SELECT" :aria-label="t('team.equipment.columns.status')">
        <option value="">{{ t('finance.filters.allStatuses') }}</option>
        <option v-for="(label, value) in EQUIPMENT_STATUS_LABEL" :key="value" :value="value">{{ label }}</option>
      </select>
      <label class="inline-flex h-9 items-center gap-2 rounded-md border px-3 text-sm">
        <input v-model="free" type="checkbox" class="size-4">
        {{ t('team.equipment.freeOnly') }}
      </label>
    </div>

    <DataTable
      v-model:search="search"
      :columns="columns"
      :rows="items"
      :meta="meta"
      :pending="pending"
      :error-message="errorMessage"
      :search-placeholder="t('team.equipment.searchPlaceholder')"
      empty-icon="lucide:pc-case"
      :empty-title="t('team.equipment.emptyTitle')"
      :empty-body="t('team.equipment.emptyBody')"
      @update:page="page = $event"
      @update:search="page = 1"
      @retry="refresh"
    >
      <template #cell-name="{ row }">
        <div class="flex items-start gap-2">
          <button
            v-if="row.parts.length > 0"
            type="button"
            class="mt-0.5 grid size-5 shrink-0 place-items-center rounded hover:bg-secondary"
            :aria-expanded="open.has(row.id)"
            :aria-label="t('team.equipment.toggleParts', { name: row.name })"
            @click="toggle(row.id)"
          >
            <Icon :name="open.has(row.id) ? 'lucide:chevron-down' : 'lucide:chevron-right'" class="size-4" />
          </button>
          <span v-else class="size-5 shrink-0" />
          <div class="min-w-0">
            <p class="font-medium">{{ row.name }}</p>
            <p v-if="row.specs" class="line-clamp-2 text-xs text-muted-foreground">{{ row.specs }}</p>
            <p v-if="row.parent" class="text-xs text-muted-foreground">{{ t('team.equipment.partOf', { name: row.parent.name }) }}</p>
            <p v-if="row.parts.length > 0 && !open.has(row.id)" class="text-xs text-muted-foreground">
              {{ t('team.equipment.partsCount', row.parts.length) }}
            </p>
            <ul v-if="open.has(row.id)" class="mt-1.5 space-y-1 border-l pl-3">
              <li v-for="part in row.parts" :key="part.id" class="text-xs">
                <span class="font-medium">{{ labelOf(EQUIPMENT_KIND_LABEL, part.kind) }}:</span>
                {{ part.name }}<span v-if="part.specs" class="text-muted-foreground"> · {{ part.specs }}</span>
                <span v-if="part.status !== 'WORKING'" class="ml-1 rounded px-1 py-0.5 text-[10px]" :class="STATUS_TONE[part.status]">
                  {{ labelOf(EQUIPMENT_STATUS_LABEL, part.status) }}
                </span>
              </li>
            </ul>
          </div>
        </div>
      </template>
      <template #cell-kind="{ row }">
        <span class="inline-flex items-center gap-1.5">
          <Icon :name="iconOf(row.kind)" class="size-4 text-muted-foreground" />
          {{ labelOf(EQUIPMENT_KIND_LABEL, row.kind) }}
        </span>
      </template>
      <template #cell-holder="{ row }">
        <template v-if="row.employee">
          <p>{{ row.employee.user.firstName }} {{ row.employee.user.lastName }}</p>
          <p class="text-xs text-muted-foreground">{{ row.employee.position }}</p>
        </template>
        <span v-else class="inline-flex rounded bg-secondary px-2 py-0.5 text-xs text-muted-foreground">{{ t('team.equipment.inStore') }}</span>
      </template>
      <template #cell-inventory="{ row }">
        <p v-if="row.inventoryNumber" class="font-mono text-xs">{{ row.inventoryNumber }}</p>
        <p v-if="row.serialNumber" class="font-mono text-[11px] text-muted-foreground">S/N {{ row.serialNumber }}</p>
        <span v-if="!row.inventoryNumber && !row.serialNumber" class="text-muted-foreground">—</span>
      </template>
      <template #cell-status="{ row }">
        <span class="inline-flex rounded px-2 py-0.5 text-xs font-medium" :class="STATUS_TONE[row.status]">
          {{ labelOf(EQUIPMENT_STATUS_LABEL, row.status) }}
        </span>
      </template>
      <template #cell-actions="{ row }">
        <EntityRowActions
          :name="row.name"
          :archivable="false"
          :can-manage="canManage"
          :busy="crud.busyId === row.id"
          @edit="crud.openEdit(row)"
          @delete="crud.askDelete(row)"
        />
      </template>
    </DataTable>

    <EntityCrudHost :crud="crud" :config="EQUIPMENT_FORM" />
  </div>
</template>
