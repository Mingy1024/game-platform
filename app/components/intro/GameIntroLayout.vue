<script setup lang="ts">
import { getCategoriesOfGame, getGameBySlug } from "@/lib/catalog/catalog";
import { localizeCategory } from "@/lib/catalog/localize";
import { getDictionary } from "@/lib/i18n/dictionaries";
import { localePath, type Locale } from "@/lib/i18n/locales";
import type { FaqContent, HowToContent, KeyChip } from "./types";

/**
 * 遊戲介紹頁的共用骨架（四款遊戲都用這個）：
 * 麵包屑 → 標題、說明、分類 → 主視覺｜出發區＋紀錄卡 → 怎麼玩 → 廣告（唯一一個）→ 判定與計分｜常見問題。
 *
 * 各遊戲不同的部分用插槽放：
 * - banner：從朋友的成績連結進來時，對方分數的那一行
 * - board：出發區（只有這裡的按鈕能開始遊戲）
 * - records：我的紀錄／全站排行
 * - scoring：判定與計分
 */
const {
  locale,
  slug,
  hero,
  compactTitle = false,
} = defineProps<{
  locale: Locale;
  slug: string;
  title: string;
  lead: string;
  /** 主視覺圖網址與替代文字 */
  hero: string;
  heroAlt: string;
  /** 主視覺左下角的小標籤（例如「一局 5 站 · 約 2 分鐘」） */
  chip: string;
  howTo: HowToContent;
  keys: KeyChip[];
  faq: FaqContent;
  /** 標題很長（日文沒有空格）時手機縮一級字 */
  compactTitle?: boolean;
}>();

const dict = computed(() => getDictionary(locale));
const game = getGameBySlug(slug);
const categories = computed(() => (game ? getCategoriesOfGame(game).map((category) => localizeCategory(category, dict.value)) : []));

// 主視覺在第一屏：優先下載
useHead({ link: [{ rel: "preload", as: "image", href: hero, fetchpriority: "high" }] });
</script>

<template>
  <Container class="pb-7 pt-[18px] md:pb-10 md:pt-[26px]">
    <Breadcrumb
      :label="dict.breadcrumb.label"
      :items="[
        { label: dict.breadcrumb.home, href: localePath(locale, '/') },
        { label: dict.nav.games, href: `${localePath(locale, '/')}#games` },
        { label: title },
      ]"
    />

    <header>
      <h1 :class="`${compactTitle ? 'text-[22px]' : 'text-[27px]'} font-black leading-[1.25] md:text-[34px]`">{{ title }}</h1>
      <p class="mb-3 mt-1.5 text-dim">{{ lead }}</p>
      <ul class="flex flex-wrap items-center gap-2">
        <li v-for="category in categories" :key="category.slug">
          <Chip :to="`/categories/${category.slug}`">{{ category.name }}</Chip>
        </li>
        <li class="empty:hidden"><PlayCount :slug="slug" :locale="locale" /></li>
      </ul>
    </header>

    <slot name="banner" />

    <div class="mt-4 grid grid-cols-1 items-start gap-4 md:mt-5 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,.95fr)] lg:gap-[22px]">
      <div class="relative aspect-[4/3] overflow-hidden rounded-[20px] border border-line bg-hero lg:aspect-[4/5]">
        <img :src="hero" :alt="heroAlt" fetchpriority="high" class="block size-full object-cover" data-testid="hero">
        <span class="absolute bottom-3.5 left-3.5 rounded-full bg-glass px-3 py-1.5 text-caption font-extrabold text-ink">{{ chip }}</span>
      </div>
      <div class="flex min-w-0 flex-col gap-4">
        <slot name="board" />
        <slot name="records" />
      </div>
    </div>

    <HowToSteps :content="howTo" :keys="keys" />

    <!-- 唯一的廣告版位：放在玩法和計分之間，離出發按鈕一整個區塊；遊戲畫面裡沒有廣告 -->
    <AdSlot slot-id="game-guide" :label="dict.ads.label" :mock-text="dict.ads.mock" />

    <div class="mt-[26px] grid grid-cols-1 gap-[22px] md:mt-[34px] md:grid-cols-2">
      <slot name="scoring" />
      <FaqList :content="faq" />
    </div>
  </Container>
</template>
