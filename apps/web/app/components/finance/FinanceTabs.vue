<script setup lang="ts">
/**
 * The «Финансы» section as tabs: Обзор · Бюджеты · Расходы · Платежи · Счета ·
 * Зарплата, sitting above every finance page.
 *
 * Read from the sidebar tree, so a tab needs the same right as its sidebar
 * link and the two never disagree. Someone who can open only one of the pages
 * (staff with «Зарплата» alone) gets no tab bar at all.
 */
const { t } = useI18n()
const route = useRoute()
const navigation = useVisibleNavigation()

const tabs = computed(() => navigation.value.find(item => item.key === 'finance')?.children ?? [])

/** /finance is a prefix of every other tab, so it matches only exactly. */
function isActive(to: string) {
  return to === '/finance' ? route.path === to : route.path === to || route.path.startsWith(to + '/')
}
</script>

<template>
  <nav
    v-if="tabs.length > 1"
    class="-mx-1 mb-6 overflow-x-auto border-b"
    :aria-label="t('shell.nav.finance')"
  >
    <ul class="flex min-w-max gap-1 px-1">
      <li v-for="tab in tabs" :key="tab.key">
        <NuxtLink
          :to="tab.to!"
          class="-mb-px inline-flex h-10 items-center gap-1.5 border-b-2 px-3 text-sm transition-colors"
          :class="isActive(tab.to!)
            ? 'border-primary font-medium text-foreground'
            : 'border-transparent text-muted-foreground hover:border-border hover:text-foreground'"
          :aria-current="isActive(tab.to!) ? 'page' : undefined"
        >
          <Icon :name="tab.icon" class="size-4" />
          {{ t('shell.nav.' + tab.key) }}
        </NuxtLink>
      </li>
    </ul>
  </nav>
</template>
