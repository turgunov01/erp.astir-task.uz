<script setup lang="ts">
/**
 * «Дерево файлов» — the old system's «Tree»: every file of the project laid
 * out as episode → scene → shot → task, each file with its kind (Maya,
 * Nuke…). Filters by kind and name; «Только с недостающими» leaves the tasks
 * that have not yet handed in a kind their stage expects. Versions sent for
 * review and attached files are shown together, a version marked as such.
 */
const props = defineProps<{ projectId: string }>()
const { t } = useI18n()
const viewer = useMediaViewer()

interface Kind { id: string, name: string, color: string | null }
interface Person { id: string, firstName: string, lastName: string }
interface TreeFile {
  id: string
  source: 'document' | 'version'
  name: string
  url: string
  size: number | null
  mimeType: string | null
  createdAt: string
  uploadedBy: Person | null
  taskId: string | null
  shotId: string | null
  sceneId: string | null
  episodeId: string | null
  versionStatus: string | null
  kindId: string | null
}
interface Tree {
  project: { id: string, code: string, name: string }
  kinds: Kind[]
  episodes: Array<{ id: string, number: number, title: string }>
  scenes: Array<{ id: string, episodeId: string | null, sceneNumber: number, name: string }>
  shots: Array<{ id: string, episodeId: string | null, sceneId: string | null, code: string, name: string | null }>
  stages: Array<{ id: string, name: string, order: number }>
  tasks: Array<{ id: string, title: string, status: string, episodeId: string | null, sceneId: string | null, shotId: string | null, stageId: string | null, assignee: Person | null, missingKindIds: string[] }>
  files: TreeFile[]
}

const { data, pending, error, refresh } = useFetch<{ data: Tree }>('/api/file-kinds/tree', {
  query: { projectId: props.projectId },
  credentials: 'include'
})
const tree = computed(() => data.value?.data ?? null)
const kindById = computed(() => new Map((tree.value?.kinds ?? []).map(kind => [kind.id, kind])))
const stageName = computed(() => new Map((tree.value?.stages ?? []).map(stage => [stage.id, stage.name])))

const kindFilter = ref<string>('')
const search = ref('')
const missingOnly = ref(false)

/* ---- the tree, built here from flat lists ---- */

type NodeType = 'root' | 'episode' | 'scene' | 'shot' | 'task'
interface Node {
  key: string
  type: NodeType
  label: string
  sub?: string
  missing?: string[]
  status?: string
  files: TreeFile[]
  children: Node[]
  count: number
}

function fileVisible(file: TreeFile) {
  if (kindFilter.value === '-' ? file.kindId !== null : kindFilter.value && file.kindId !== kindFilter.value) return false
  const needle = search.value.trim().toLowerCase()
  return !needle || file.name.toLowerCase().includes(needle)
}

const root = computed<Node | null>(() => {
  const data = tree.value
  if (!data) return null
  const node = (key: string, type: NodeType, label: string, sub?: string): Node => ({ key, type, label, sub, files: [], children: [], count: 0 })

  const top = node('root', 'root', data.project.code + ' · ' + data.project.name)
  const episodes = new Map(data.episodes.map(ep => [ep.id, node('e' + ep.id, 'episode', t('projects.fileTree.episode', { n: ep.number }), ep.title)]))
  const scenes = new Map(data.scenes.map(sc => [sc.id, node('s' + sc.id, 'scene', t('projects.fileTree.scene', { n: sc.sceneNumber }), sc.name)]))
  const shots = new Map(data.shots.map(sh => [sh.id, node('h' + sh.id, 'shot', sh.code, sh.name ?? undefined)]))
  const tasks = new Map(data.tasks.map(task => {
    const item = node('t' + task.id, 'task', task.title,
      [task.stageId ? stageName.value.get(task.stageId) : null, task.assignee ? task.assignee.firstName + ' ' + task.assignee.lastName : null].filter(Boolean).join(' · ') || undefined)
    item.missing = task.missingKindIds
    item.status = task.status
    return [task.id, item]
  }))

  const parentOf = (ids: { episodeId?: string | null, sceneId?: string | null, shotId?: string | null }) =>
    (ids.shotId && shots.get(ids.shotId)) || (ids.sceneId && scenes.get(ids.sceneId)) || (ids.episodeId && episodes.get(ids.episodeId)) || top

  for (const ep of data.episodes) top.children.push(episodes.get(ep.id)!)
  for (const sc of data.scenes) parentOf({ episodeId: sc.episodeId }).children.push(scenes.get(sc.id)!)
  for (const sh of data.shots) parentOf({ sceneId: sh.sceneId, episodeId: sh.episodeId }).children.push(shots.get(sh.id)!)
  for (const task of data.tasks) parentOf(task).children.push(tasks.get(task.id)!)

  for (const file of data.files) {
    if (!fileVisible(file)) continue
    const owner = (file.taskId && tasks.get(file.taskId)) || parentOf(file)
    owner.files.push(file)
  }

  /* Counts bottom-up; empty branches drop out while a filter is on. */
  const filtering = Boolean(kindFilter.value || search.value.trim() || missingOnly.value)
  function settle(item: Node): boolean {
    item.children = item.children.filter(settle)
    item.count = item.files.length + item.children.reduce((sum, child) => sum + child.count, 0)
    if (item.type === 'root') return true
    if (missingOnly.value) {
      return (item.type === 'task' && (item.missing?.length ?? 0) > 0) || item.children.length > 0
    }
    return !filtering || item.count > 0
  }
  settle(top)
  return top
})

const open = ref<Set<string>>(new Set(['root']))
function toggle(key: string) {
  const next = new Set(open.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  open.value = next
}
function expandAll(value: boolean) {
  if (!value) {
    open.value = new Set(['root'])
    return
  }
  const keys = new Set<string>()
  const walk = (item: Node) => { keys.add(item.key); item.children.forEach(walk) }
  if (root.value) walk(root.value)
  open.value = keys
}
/* A search or kind filter opens everything it found. */
watch([kindFilter, search, missingOnly], () => {
  if (kindFilter.value || search.value.trim() || missingOnly.value) expandAll(true)
})

/** Rows to draw: nodes and their files, depth-first, down open branches only. */
const rows = computed(() => {
  const out: Array<{ kind: 'node', node: Node, depth: number } | { kind: 'file', file: TreeFile, depth: number }> = []
  const walk = (item: Node, depth: number) => {
    out.push({ kind: 'node', node: item, depth })
    if (!open.value.has(item.key)) return
    for (const child of item.children) walk(child, depth + 1)
    for (const file of item.files) out.push({ kind: 'file', file, depth: depth + 1 })
  }
  if (root.value) walk(root.value, 0)
  return out
})

const ICON: Record<NodeType, string> = {
  root: 'lucide:folder-kanban', episode: 'lucide:tv', scene: 'lucide:film', shot: 'lucide:camera', task: 'lucide:list-checks'
}

function openFile(file: TreeFile) {
  const all = (tree.value?.files ?? []).filter(fileVisible)
  viewer.open(all.map(item => ({
    id: item.id,
    name: item.name,
    url: item.url,
    mimeType: item.mimeType,
    size: item.size,
    createdAt: item.createdAt,
    author: item.uploadedBy ? item.uploadedBy.firstName + ' ' + item.uploadedBy.lastName : null
  })), file.id)
}

const counts = computed(() => {
  const map = new Map<string, number>()
  for (const file of tree.value?.files ?? []) map.set(file.kindId ?? '-', (map.get(file.kindId ?? '-') ?? 0) + 1)
  return map
})
const missingTasks = computed(() => (tree.value?.tasks ?? []).filter(task => task.missingKindIds.length > 0).length)
</script>

<template>
  <section class="rounded-xl border bg-card">
    <header class="space-y-3 border-b px-5 py-4">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 class="text-sm font-medium">{{ t('projects.fileTree.title') }}</h2>
          <p class="mt-1 text-xs text-muted-foreground">{{ t('projects.fileTree.intro') }}</p>
        </div>
        <div class="flex gap-1">
          <button type="button" class="h-8 rounded-md border px-2.5 text-xs hover:bg-secondary" @click="expandAll(true)">{{ t('projects.fileTree.expand') }}</button>
          <button type="button" class="h-8 rounded-md border px-2.5 text-xs hover:bg-secondary" @click="expandAll(false)">{{ t('projects.fileTree.collapse') }}</button>
        </div>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <input
          v-model="search"
          type="search"
          :placeholder="t('projects.fileTree.search')"
          :aria-label="t('projects.fileTree.search')"
          class="h-8 w-56 rounded-md border bg-background px-2.5 text-sm outline-none focus:border-ring"
        >
        <label class="inline-flex h-8 items-center gap-2 rounded-md border px-2.5 text-xs" :class="missingTasks === 0 ? 'opacity-60' : ''">
          <input v-model="missingOnly" type="checkbox" class="size-3.5" :disabled="missingTasks === 0">
          {{ t('projects.fileTree.missingOnly', { n: missingTasks }) }}
        </label>
      </div>
      <div v-if="tree" class="flex flex-wrap gap-1.5">
        <button
          type="button"
          class="rounded-full border px-2.5 py-0.5 text-xs"
          :class="kindFilter === '' ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-secondary'"
          @click="kindFilter = ''"
        >
          {{ t('projects.fileTree.allKinds') }} <span class="opacity-70">{{ tree.files.length }}</span>
        </button>
        <template v-for="kind in tree.kinds" :key="kind.id">
          <button
            v-if="counts.get(kind.id)"
            type="button"
            class="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs"
            :class="kindFilter === kind.id ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-secondary'"
            @click="kindFilter = kindFilter === kind.id ? '' : kind.id"
          >
            <span class="size-2 rounded-full" :style="{ background: kind.color ?? '#64748b' }" />
            {{ kind.name }} <span class="opacity-70">{{ counts.get(kind.id) }}</span>
          </button>
        </template>
        <button
          v-if="counts.get('-')"
          type="button"
          class="rounded-full border px-2.5 py-0.5 text-xs"
          :class="kindFilter === '-' ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-secondary'"
          @click="kindFilter = kindFilter === '-' ? '' : '-'"
        >
          {{ t('projects.fileTree.otherKind') }} <span class="opacity-70">{{ counts.get('-') }}</span>
        </button>
      </div>
    </header>

    <div v-if="error" class="px-5 py-10 text-center">
      <p class="text-sm text-muted-foreground">{{ t('common.errors.loadFailed') }}</p>
      <button type="button" class="mt-3 rounded-md border px-3 py-1.5 text-sm hover:bg-secondary" @click="refresh()">{{ t('common.actions.retry') }}</button>
    </div>
    <div v-else-if="pending && !tree" class="space-y-2 p-5">
      <div v-for="n in 6" :key="n" class="h-6 rounded bg-muted" :style="{ width: 90 - n * 8 + '%' }" />
    </div>

    <ul v-else class="py-2 text-sm" role="tree">
      <template v-for="row in rows" :key="row.kind === 'node' ? row.node.key : 'f' + row.file.id">
        <li v-if="row.kind === 'node'" role="treeitem" :aria-expanded="open.has(row.node.key)">
          <button
            type="button"
            class="flex w-full items-center gap-2 py-1.5 pr-4 text-left hover:bg-secondary/50"
            :style="{ paddingLeft: 16 + row.depth * 20 + 'px' }"
            @click="toggle(row.node.key)"
          >
            <Icon :name="open.has(row.node.key) ? 'lucide:chevron-down' : 'lucide:chevron-right'" class="size-3.5 shrink-0 text-muted-foreground" :class="row.node.children.length + row.node.files.length === 0 ? 'invisible' : ''" />
            <Icon :name="ICON[row.node.type]" class="size-4 shrink-0 text-muted-foreground" />
            <span class="truncate" :class="row.node.type === 'task' ? '' : 'font-medium'">{{ row.node.label }}</span>
            <span v-if="row.node.sub" class="truncate text-xs text-muted-foreground">{{ row.node.sub }}</span>
            <StatusBadge v-if="row.node.status" :status="row.node.status" class="shrink-0" />
            <span v-if="row.node.missing?.length" class="inline-flex shrink-0 items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[11px] text-amber-700 dark:text-amber-400">
              <Icon name="lucide:file-warning" class="size-3" />
              {{ t('projects.fileTree.missing', { kinds: row.node.missing.map(id => kindById.get(id)?.name ?? '?').join(', ') }) }}
            </span>
            <span class="ml-auto shrink-0 text-xs tabular-nums text-muted-foreground">{{ row.node.count || '' }}</span>
          </button>
        </li>
        <li v-else role="treeitem" class="flex items-center gap-2 py-1 pr-4 hover:bg-secondary/30" :style="{ paddingLeft: 38 + row.depth * 20 + 'px' }">
          <span class="size-2 shrink-0 rounded-full" :style="{ background: row.file.kindId ? kindById.get(row.file.kindId)?.color ?? '#64748b' : 'transparent', border: row.file.kindId ? 'none' : '1px solid currentColor' }" :title="row.file.kindId ? kindById.get(row.file.kindId)?.name : t('projects.fileTree.otherKind')" />
          <button type="button" class="min-w-0 truncate text-left hover:underline" @click="openFile(row.file)">{{ row.file.name }}</button>
          <span v-if="row.file.source === 'version'" class="shrink-0 rounded bg-secondary px-1.5 py-0.5 text-[10px] text-muted-foreground">{{ t('projects.fileTree.version') }}</span>
          <span class="ml-auto hidden shrink-0 text-xs text-muted-foreground sm:inline">
            {{ row.file.size ? formatBytes(row.file.size) + ' · ' : '' }}{{ formatDateTime(row.file.createdAt) }}<template v-if="row.file.uploadedBy"> · {{ row.file.uploadedBy.firstName }}</template>
          </span>
          <a :href="row.file.url" target="_blank" rel="noopener" download class="shrink-0 rounded p-1 text-muted-foreground hover:bg-secondary hover:text-foreground" :aria-label="t('projects.fileTree.download', { name: row.file.name })">
            <Icon name="lucide:download" class="size-3.5" />
          </a>
        </li>
      </template>
      <li v-if="root && root.count === 0" class="px-5 py-8 text-center text-sm text-muted-foreground">{{ t('projects.fileTree.empty') }}</li>
    </ul>
  </section>
</template>
