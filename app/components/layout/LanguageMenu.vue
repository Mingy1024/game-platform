<script setup lang="ts">
import { fmt } from "@/lib/i18n/format";
import { LOCALES, LOCALE_COOKIE, localeInfo, switchLocalePath, type Locale } from "@/lib/i18n/locales";

/**
 * 語言選單。電腦是按鈕下方的下拉清單，手機是從底部升起的面板。
 * 每個語言只用自己的寫法列出；選了之後留在同一頁（該頁沒有翻譯時回到首頁）。
 */
const locale = useLocale();
const dict = useDictionary();
const route = useRoute();
const labels = computed(() => dict.value.nav);
const current = computed(() => localeInfo[locale.value]);
const open = ref(false);
const panelId = useId();
const root = useTemplateRef<HTMLDivElement>("root");
const button = useTemplateRef<HTMLButtonElement>("button");

/** 記住使用者自己選的語言，下次從首頁進來沿用（不依瀏覽器語言自動跳轉） */
function remember(target: Locale) {
  document.cookie = `${LOCALE_COOKIE}=${target}; path=/; max-age=31536000; samesite=lax`;
}

function onKeyDown(event: KeyboardEvent) {
  if (event.key === "Escape") {
    open.value = false;
    button.value?.focus();
  }
}
function onPointerDown(event: PointerEvent) {
  if (!root.value?.contains(event.target as Node)) open.value = false;
}
function listen(on: boolean) {
  const method = on ? "addEventListener" : "removeEventListener";
  window[method]("keydown", onKeyDown as EventListener);
  window[method]("pointerdown", onPointerDown as EventListener);
}
watch(open, listen);
onBeforeUnmount(() => listen(false));
</script>

<template>
  <div ref="root" class="md:relative">
    <button
      ref="button"
      type="button"
      aria-haspopup="true"
      :aria-expanded="open"
      :aria-controls="panelId"
      :aria-label="fmt(labels.languageSwitch, { name: current.nativeName })"
      data-testid="language-button"
      class="flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-[5px] whitespace-nowrap rounded-lg border border-line px-2.5 text-caption text-ink aria-expanded:border-hl aria-expanded:bg-panel"
      @click="open = !open"
    >
      <Icon name="globe" :size="18" />
      <span>{{ current.shortName }}</span>
      <Icon name="down" :size="14" class="hidden md:block" />
    </button>

    <template v-if="open">
      <div class="fixed inset-0 z-40 bg-[var(--scrim-soft)] md:hidden" aria-hidden="true" />
      <div
        :id="panelId"
        role="dialog"
        :aria-label="labels.language"
        class="fixed inset-x-0 bottom-0 z-50 rounded-t-[22px] bg-card pb-[22px] pt-2 shadow-[0_-10px_40px_var(--shadow-strong)] md:absolute md:inset-x-auto md:bottom-auto md:right-0 md:top-full md:mt-1.5 md:w-[260px] md:overflow-hidden md:rounded-[14px] md:border md:border-line md:pb-0 md:pt-0 md:shadow-[0_16px_40px_var(--shadow)]"
      >
        <span class="mx-auto mb-1.5 mt-1 block h-[5px] w-11 rounded-[3px] bg-line md:hidden" aria-hidden="true" />
        <div class="flex items-center justify-between pb-1 pl-4 pr-2 pt-2 font-black">
          <p>{{ labels.language }}</p>
          <button
            type="button"
            :aria-label="labels.close"
            class="grid size-11 cursor-pointer place-items-center rounded-xl text-ink"
            @click="open = false"
          >
            <Icon name="close" :size="22" />
          </button>
        </div>
        <ul class="py-1.5">
          <li v-for="item in LOCALES" :key="item">
            <!-- 換語言用一般連結整頁切換（<html lang>、字型都會跟著換） -->
            <a
              :href="switchLocalePath(route.path, item)"
              :lang="localeInfo[item].htmlLang"
              :hreflang="localeInfo[item].htmlLang"
              :aria-current="item === locale ? 'true' : undefined"
              :class="`flex min-h-12 items-center justify-between px-4 text-base font-bold ${
                item === locale ? 'bg-panel text-hl' : 'text-ink hover:bg-ground'
              }`"
              @click="remember(item)"
            >
              {{ localeInfo[item].nativeName }}
              <Icon v-if="item === locale" name="check" :size="18" />
            </a>
          </li>
        </ul>
      </div>
    </template>
  </div>
</template>
