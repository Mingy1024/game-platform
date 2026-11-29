<script setup lang="ts">
import { localePath, splitLocalePath } from "@/lib/i18n/locales";

const route = useRoute();
const locale = useLocale();
const dict = useDictionary();
const labels = computed(() => dict.value.nav);
const open = ref(false);
const panelId = useId();

/** 「遊戲」是首頁的遊戲區（頁內定位）；熱門榜、我的紀錄目前只有繁體中文，所有語言都連到同一個網址 */
const links = computed(() => [
  { href: `${localePath(locale.value, "/")}#games`, key: "games" as const, active: isHome.value },
  { href: "/hot", key: "hot" as const, active: isUnder("/hot") },
  { href: "/me", key: "me" as const, active: isUnder("/me") },
]);
const isHome = computed(() => splitLocalePath(route.path).path === "/");
const isUnder = (href: string) => route.path === href || route.path.startsWith(`${href}/`);

function onKeyDown(event: KeyboardEvent) {
  if (event.key === "Escape") open.value = false;
}
watch(open, (value) => {
  if (value) window.addEventListener("keydown", onKeyDown);
  else window.removeEventListener("keydown", onKeyDown);
});
onBeforeUnmount(() => window.removeEventListener("keydown", onKeyDown));
// 換頁後收起選單
watch(() => route.fullPath, () => (open.value = false));
</script>

<!--
  導覽連結。電腦橫排，右側是「我的紀錄」與語言；手機收進頁首下方的選單，
  不使用固定底部列，以免占用遊戲的觸控區。語言選單在兩種寬度都直接顯示。
-->
<template>
  <nav :aria-label="labels.label" class="contents">
    <ul class="hidden items-center gap-6 md:flex">
      <li v-for="link in links" :key="link.key">
        <NuxtLink
          :to="link.href"
          :aria-current="link.active ? 'page' : undefined"
          :class="`flex min-h-11 min-w-11 items-center justify-center whitespace-nowrap px-[3px] py-1.5 text-sm ${
            link.active ? 'font-extrabold text-hl shadow-[inset_0_-3px_0_var(--hl)]' : 'text-ink hover:text-hl'
          }`"
        >
          {{ labels[link.key] }}
        </NuxtLink>
      </li>
    </ul>
  </nav>

  <div class="ml-auto flex items-center gap-2">
    <span class="hidden md:block"><AppButton to="/me" variant="quiet">{{ labels.me }}</AppButton></span>
    <LanguageMenu />
    <button
      type="button"
      class="flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-lg border border-line text-ink aria-expanded:border-hl aria-expanded:bg-panel md:hidden"
      :aria-expanded="open"
      :aria-controls="panelId"
      :aria-label="open ? labels.closeMenu : labels.openMenu"
      @click="open = !open"
    >
      <Icon :name="open ? 'close' : 'menu'" :size="22" />
    </button>
  </div>

  <div :id="panelId" :hidden="!open" class="absolute inset-x-0 top-full border-b border-line bg-panel md:hidden">
    <ul class="flex flex-col px-3.5 pb-2.5 pt-1.5">
      <li v-for="link in links" :key="link.key" class="border-b border-line last:border-b-0">
        <NuxtLink
          :to="link.href"
          :aria-current="link.active ? 'page' : undefined"
          :class="`flex min-h-12 items-center px-1.5 text-base font-bold ${link.active ? 'text-hl' : 'text-ink'}`"
          @click="open = false"
        >
          {{ labels[link.key] }}
        </NuxtLink>
      </li>
    </ul>
  </div>
</template>
