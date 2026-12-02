<script setup lang="ts">
import { useAuthStore } from '~/stores/auth'
import { useVisibleNavigation, type NavItem } from '~/composables/useNavigation'
import { Separator } from '~/components/ui/separator'
import CheckInButton from '~/components/attendance/CheckInButton.vue'
import CheckInPrompt from '~/components/attendance/CheckInPrompt.vue'
import PinSetupDialog from '~/components/attendance/PinSetupDialog.vue'
import ScreenLock from '~/components/attendance/ScreenLock.vue'
import LocaleMenuSub from '~/components/locale/LocaleMenuSub.vue'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '~/components/ui/dropdown-menu'

const { t } = useI18n()
const auth = useAuthStore()
const navigation = useVisibleNavigation()
const brand = useBrand()
/** One letter for the tile: the logo when there is one, the initial otherwise. */
const brandInitial = computed(() => brand.value.name.trim().charAt(0).toUpperCase() || 'E')
const route = useRoute()

/** A nav entry's words; the key also identifies a group, whatever the language. */
const navLabel = (item: NavItem) => t('shell.nav.' + item.key)

const collapsed = ref(false)
const openGroups = ref<Set<string>>(new Set(['production']))

function toggleGroup(key: string) {
  const next = new Set(openGroups.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  openGroups.value = next
}

/**
 * Every path the sidebar links to, most specific first.
 *
 * Matching by prefix is what keeps "Проекты" lit on /projects/<id>. It misfires
 * only where one link is a prefix of a sibling: /finance is the overview page
 * and also the prefix of every page under it, so both lit up at once. Sorting
 * by length lets the most specific match win, and exactly one item is active.
 */
const navPaths = computed(() => {
  const paths: string[] = []
  for (const item of navigation.value) {
    if (item.to) paths.push(item.to)
    for (const child of item.children ?? []) {
      if (child.to) paths.push(child.to)
    }
  }
  return paths.sort((a, b) => b.length - a.length)
})

const activePath = computed(() =>
  navPaths.value.find(
    path => route.path === path || route.path.startsWith(path + '/')
  ) ?? ''
)

function isActive(path?: string) {
  return Boolean(path) && path === activePath.value
}

/** The tree as a flat list, for surfaces that cannot nest. */
const flatNav = computed(() =>
  navigation.value.flatMap(item => item.children ?? (item.to ? [item] : []))
)

/*
 * The four destinations the bottom bar offers.
 *
 * A phone has room for five slots and the fifth is "Ещё", so this is a
 * deliberate shortlist rather than the first four of the menu. Anything the
 * session may not open is skipped and the next candidate moves up, so the bar
 * is never short and never shows a tab that leads to a refusal.
 */
/**
 * Shorter names for the bar (shell.phoneTab.*).
 *
 * A tab is about seventy pixels wide, and a label that truncates to an
 * ellipsis names nothing. Only the entries that do not fit are overridden.
 */
const PHONE_TAB_KEY: Record<string, string> = {
  '/dashboard': 'dashboard',
  '/tasks/my': 'myTasks',
  '/team/attendance': 'attendance',
  '/finance': 'finance',
  '/activity': 'activity'
}

function phoneTabLabel(item: NavItem) {
  const key = item.to ? PHONE_TAB_KEY[item.to] : undefined
  return key ? t('shell.phoneTab.' + key) : navLabel(item)
}

// Own tasks come before the full task list: on a phone the person checking in
// is far more often looking for their next job than browsing everyone's.
// Attendance leads for the sessions that start there (owner, administrator).
const PHONE_TABS = ['/team/attendance', '/dashboard', '/tasks/my', '/projects', '/calendar', '/tasks', '/finance', '/activity']

const bottomTabs = computed(() => {
  const byPath = new Map(flatNav.value.map(item => [item.to, item]))
  return PHONE_TABS.map(path => byPath.get(path))
    .filter((item): item is NavItem => Boolean(item))
    .slice(0, 4)
})

/** The whole menu on a phone, where there is no sidebar to hold it. */
const moreOpen = ref(false)

// Tapping a link inside the sheet must also close the sheet.
watch(() => route.path, () => { moreOpen.value = false })
</script>

<template>
  <div class="flex h-svh overflow-hidden bg-background text-foreground">
    <aside
      class="hidden shrink-0 border-r bg-card print:hidden lg:flex lg:flex-col"
      :class="collapsed ? 'w-16' : 'w-64'"
    >
      <div class="flex h-14 items-center gap-2.5 px-4">
        <div class="grid size-8 shrink-0 place-items-center overflow-hidden rounded-md bg-primary text-primary-foreground">
          <img v-if="brand.logoUrl" :src="brand.logoUrl" :alt="brand.name" class="size-full object-cover">
          <span v-else class="text-sm font-semibold">{{ brandInitial }}</span>
        </div>
        <div v-if="!collapsed" class="min-w-0">
          <p class="truncate text-sm font-semibold leading-tight">{{ brand.name }}</p>
          <p class="truncate text-xs text-muted-foreground">{{ t('shell.tagline') }}</p>
        </div>
      </div>

      <Separator />

      <nav class="scrollbar-none flex-1 space-y-0.5 overflow-y-auto p-2" :aria-label="t('shell.layout.mainNavigation')">
        <template v-for="item in navigation" :key="item.key">
          <NuxtLink
            v-if="item.to"
            :to="item.to"
            class="flex items-center gap-3 rounded-md px-2.5 py-2 text-sm"
            :class="isActive(item.to) ? 'bg-secondary font-medium text-secondary-foreground' : 'text-muted-foreground hover:bg-secondary/60 hover:text-foreground'"
            :title="collapsed ? navLabel(item) : undefined"
          >
            <Icon :name="item.icon" class="size-4 shrink-0" />
            <span v-if="!collapsed" class="truncate">{{ navLabel(item) }}</span>
          </NuxtLink>

          <div v-else>
            <button
              type="button"
              class="flex w-full items-center gap-3 rounded-md px-2.5 py-2 text-sm text-muted-foreground hover:bg-secondary/60 hover:text-foreground"
              :aria-expanded="openGroups.has(item.key)"
              :title="collapsed ? navLabel(item) : undefined"
              @click="toggleGroup(item.key)"
            >
              <Icon :name="item.icon" class="size-4 shrink-0" />
              <span v-if="!collapsed" class="flex-1 truncate text-left">{{ navLabel(item) }}</span>
              <Icon
                v-if="!collapsed"
                name="lucide:chevron-down"
                class="size-3.5"
                :class="openGroups.has(item.key) ? 'rotate-180' : ''"
              />
            </button>

            <div v-if="!collapsed && openGroups.has(item.key)" class="mt-0.5 space-y-0.5 pl-4">
              <NuxtLink
                v-for="child in item.children"
                :key="child.key"
                :to="child.to!"
                class="flex items-center gap-3 rounded-md px-2.5 py-1.5 text-sm"
                :class="isActive(child.to) ? 'bg-secondary font-medium text-secondary-foreground' : 'text-muted-foreground hover:bg-secondary/60 hover:text-foreground'"
              >
                <Icon :name="child.icon" class="size-3.5 shrink-0" />
                <span class="truncate">{{ navLabel(child) }}</span>
              </NuxtLink>
            </div>
          </div>
        </template>
      </nav>

      <Separator />
      <div class="p-2">
        <button
          type="button"
          class="flex w-full items-center gap-3 rounded-md px-2.5 py-2 text-sm text-muted-foreground hover:bg-secondary/60 hover:text-foreground"
          :aria-label="collapsed ? t('shell.layout.collapse') : undefined"
          @click="collapsed = !collapsed"
        >
          <Icon :name="collapsed ? 'lucide:panel-left-open' : 'lucide:panel-left-close'" class="size-4" />
          <span v-if="!collapsed">{{ t('shell.layout.collapse') }}</span>
        </button>
      </div>
    </aside>

    <div class="flex min-w-0 flex-1 flex-col">
      <header class="flex h-14 shrink-0 items-center gap-3 border-b bg-card px-4 print:hidden">
        <!--
          The sidebar this used to toggle is hidden below lg, so on a phone the
          button did nothing at all. Navigation lives in the bottom bar now, and
          the space goes to saying which application this is.
        -->
        <div class="flex min-w-0 items-center gap-2 lg:hidden">
          <span class="grid size-7 shrink-0 place-items-center overflow-hidden rounded-md bg-primary text-xs font-semibold text-primary-foreground">
            <img v-if="brand.logoUrl" :src="brand.logoUrl" :alt="brand.name" class="size-full object-cover">
            <template v-else>{{ brandInitial }}</template>
          </span>
          <span class="truncate text-sm font-semibold">{{ brand.name }}</span>
        </div>

        <div class="relative hidden max-w-md flex-1 sm:block">
          <Icon
            name="lucide:search"
            class="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <input
            type="search"
            :placeholder="t('shell.search.placeholder')"
            :aria-label="t('common.actions.search')"
            class="h-9 w-full rounded-md border bg-background pl-8 pr-16 text-sm outline-none focus:border-ring"
          >
          <kbd class="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded border bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
            {{ t('shell.search.shortcut') }}
          </kbd>
        </div>

        <div class="ml-auto flex shrink-0 items-center gap-1">
          <!-- «Я приехал» sits right by the bell, where staff look first. -->
          <CheckInButton class="mr-1" />
          <ChatHeaderButton />
          <NotificationBell />

          <DropdownMenu>
            <DropdownMenuTrigger as-child>
              <button
                type="button"
                class="flex items-center gap-2 rounded-md px-1.5 py-1 hover:bg-secondary"
                :aria-label="t('shell.userMenu.open')"
              >
                <span class="grid size-7 place-items-center rounded-full bg-primary text-xs font-medium text-primary-foreground">
                  {{ auth.initials }}
                </span>
                <span class="hidden text-sm sm:inline">{{ auth.fullName }}</span>
                <Icon name="lucide:chevron-down" class="size-3.5 text-muted-foreground" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" class="w-56">
              <DropdownMenuLabel>
                <p class="text-sm font-medium">{{ auth.fullName }}</p>
                <p class="text-xs font-normal text-muted-foreground">{{ auth.user?.email }}</p>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem @select="navigateTo('/profile')">
                <Icon name="lucide:user" class="size-4" /> {{ t('shell.userMenu.profile') }}
              </DropdownMenuItem>
              <!-- The language lives here, one tap from anywhere (client request). -->
              <LocaleMenuSub />
              <DropdownMenuSeparator />
              <DropdownMenuItem @select="auth.logout()">
                <Icon name="lucide:log-out" class="size-4" /> {{ t('shell.userMenu.logout') }}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      <main class="flex-1 overflow-y-auto overscroll-contain">
        <slot />
      </main>

      <!--
        A sibling of main rather than fixed over it: the shell is already a
        fixed-height column that hides its own overflow, so a flex item stays
        put with no padding to reserve and nothing to overlap.
      -->
      <nav
        class="flex shrink-0 items-stretch border-t bg-card pb-[env(safe-area-inset-bottom)] print:hidden lg:hidden"
        :aria-label="t('shell.layout.phoneNavigation')"
      >
        <NuxtLink
          v-for="item in bottomTabs"
          :key="item.key"
          :to="item.to!"
          class="flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px]"
          :class="isActive(item.to) ? 'text-foreground' : 'text-muted-foreground'"
        >
          <Icon :name="item.icon" class="size-5" />
          <span class="max-w-full truncate px-1">{{ phoneTabLabel(item) }}</span>
        </NuxtLink>

        <button
          type="button"
          class="flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px]"
          :class="moreOpen ? 'text-foreground' : 'text-muted-foreground'"
          :aria-expanded="moreOpen"
          @click="moreOpen = !moreOpen"
        >
          <Icon :name="moreOpen ? 'lucide:x' : 'lucide:menu'" class="size-5" />
          <span>{{ moreOpen ? t('shell.layout.close') : t('shell.layout.more') }}</span>
        </button>
      </nav>
    </div>

    <!-- Everything the four tabs left out, on a phone. -->
    <div v-if="moreOpen" class="fixed inset-0 z-50 flex flex-col lg:hidden">
      <button
        type="button"
        class="flex-1 bg-black/50"
        :aria-label="t('shell.layout.closeMenu')"
        @click="moreOpen = false"
      />

      <div class="max-h-[75svh] overflow-y-auto overscroll-contain rounded-t-2xl border-t bg-card pb-[env(safe-area-inset-bottom)]">
        <div class="sticky top-0 flex items-center justify-between border-b bg-card px-5 py-3">
          <p class="text-sm font-medium">{{ t('shell.layout.navigation') }}</p>
          <button type="button" class="text-sm text-muted-foreground" @click="moreOpen = false">
            {{ t('shell.layout.close') }}
          </button>
        </div>

        <div class="p-2">
          <template v-for="item in navigation" :key="item.key">
            <NuxtLink
              v-if="item.to"
              :to="item.to"
              class="flex items-center gap-3 rounded-md px-3 py-2.5 text-sm"
              :class="isActive(item.to) ? 'bg-secondary font-medium' : 'text-muted-foreground'"
            >
              <Icon :name="item.icon" class="size-4 shrink-0" />
              {{ navLabel(item) }}
            </NuxtLink>

            <p
              v-else
              class="px-3 pb-1 pt-3 text-xs font-medium uppercase tracking-wider text-muted-foreground"
            >
              {{ navLabel(item) }}
            </p>

            <NuxtLink
              v-for="child in item.children ?? []"
              :key="child.key"
              :to="child.to!"
              class="flex items-center gap-3 rounded-md px-3 py-2.5 text-sm"
              :class="isActive(child.to) ? 'bg-secondary font-medium' : 'text-muted-foreground'"
            >
              <Icon :name="child.icon" class="size-4 shrink-0" />
              {{ navLabel(child) }}
            </NuxtLink>
          </template>
        </div>
      </div>
    </div>

    <CheckInPrompt />
    <PinSetupDialog />
    <ScreenLock />
    <TaskPanelHost />
    <MediaViewer />
  </div>
</template>
