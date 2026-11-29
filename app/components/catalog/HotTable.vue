<script setup lang="ts">
import { getCategoriesOfGame } from "@/lib/catalog/catalog";
import type { HotEntry } from "@/lib/catalog/hot";
import type { Dictionary } from "@/lib/i18n/dictionaries";
import { localeInfo, localePath, type Locale } from "@/lib/i18n/locales";
import { t } from "@/lib/i18n/zh-TW";

/** 熱門榜表格：名次、遊戲、分類、遊玩次數。統計還沒接上時名次與次數顯示「—」，下方附提示。 */
const {
  entries,
  labels = t.home,
  locale = "zh-TW",
  categoryLabels,
} = defineProps<{
  entries: HotEntry[];
  caption: string;
  /** 其他語言的頁面傳入翻譯後的文字 */
  labels?: Dictionary["home"];
  locale?: Locale;
  /** 分類 slug → 該語言的名稱；不給就用繁體中文 */
  categoryLabels?: Record<string, string>;
}>();

const live = computed(() => entries.some((entry) => entry.plays !== null));
const categoryText = (entry: HotEntry) =>
  getCategoriesOfGame(entry.game)
    .map((category) => categoryLabels?.[category.slug] ?? category.name)
    .join(locale.startsWith("zh") || locale === "ja" ? "、" : ", ");
const cell = "border-b border-line px-2.5 py-3 align-middle";
</script>

<template>
  <div>
    <div class="overflow-hidden rounded-[14px] border border-line bg-card">
      <table class="w-full border-collapse text-left text-sm">
        <caption class="px-2.5 pt-3 text-left font-extrabold">{{ caption }}</caption>
        <thead>
          <tr class="text-caption text-dim">
            <th scope="col" :class="`${cell} w-[70px] text-center font-bold`">{{ labels.hotRank }}</th>
            <th scope="col" :class="`${cell} font-bold`">{{ labels.hotGame }}</th>
            <th scope="col" :class="`${cell} hidden font-bold sm:table-cell`">{{ labels.hotCategory }}</th>
            <th scope="col" :class="`${cell} text-right font-bold`">{{ labels.hotPlays }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(entry, index) in entries" :key="entry.game.id" class="[&:last-child>td]:border-b-0">
            <td :class="`${cell} text-center font-black tabular-nums`">{{ live ? index + 1 : "—" }}</td>
            <td :class="cell">
              <NuxtLink
                :to="localePath(locale, `/games/${entry.game.slug}`)"
                class="-my-2 inline-flex min-h-11 items-center font-bold text-hl underline underline-offset-[3px]"
              >
                {{ entry.game.title }}
              </NuxtLink>
            </td>
            <td :class="`${cell} hidden text-dim sm:table-cell`">{{ categoryText(entry) }}</td>
            <td :class="`${cell} text-right font-bold tabular-nums`">
              {{ entry.plays === null ? "—" : entry.plays.toLocaleString(localeInfo[locale].intl) }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <Banner v-if="!live" tone="info" class="mt-3" data-testid="hot-not-live">
      <strong>{{ labels.hotEmptyTitle }}</strong>{{ "\u3000" }}{{ labels.hotEmptyBody }}
    </Banner>
  </div>
</template>
