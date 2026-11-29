<script setup lang="ts">
import { getActiveCategories, getFeaturedGame, getPublishedGames } from "@/lib/catalog/catalog";
import { localizeCategory, localizeGame } from "@/lib/catalog/localize";
import { getDictionary } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { localePath, type Locale } from "@/lib/i18n/locales";

/**
 * 首頁：標語 → 主推卡匣 → 分類圖示列 → 全部遊戲（頁首「遊戲」連到這裡）→ 熱門榜摘要。
 * 繁體中文和其他語言共用，只差在文字。分類在頁內篩選，不換頁。
 */
const { locale } = defineProps<{ locale: Locale }>();

const dict = computed(() => getDictionary(locale));
const games = computed(() => getPublishedGames().map((game) => localizeGame(game, dict.value)));
const featuredSlug = getFeaturedGame()?.slug;
const featured = computed(() => games.value.find((game) => game.slug === featuredSlug));
const companion = computed(() => games.value.find((game) => game.slug !== featuredSlug));
const categories = computed(() => getActiveCategories().map((category) => localizeCategory(category, dict.value)));

const filter = ref("all");
const filterOptions = computed(() => [{ slug: "all", name: dict.value.home.all }, ...categories.value]);
const shown = computed(() =>
  filter.value === "all" ? games.value : games.value.filter((game) => game.categories.includes(filter.value)),
);
const listTitle = computed(() => {
  const category = categories.value.find((item) => item.slug === filter.value);
  return category ? fmt(dict.value.home.categoryGames, { name: category.name }) : dict.value.home.allGamesTitle;
});
</script>

<template>
  <Container class="pb-7 pt-[18px] md:pb-10 md:pt-[26px]">
    <div class="mb-[18px] block items-center justify-between gap-3 md:flex">
      <h1 class="text-xl font-extrabold leading-normal tracking-[-.5px] md:text-2xl">{{ dict.tagline }}</h1>
      <p class="mt-1 text-caption text-dim md:mt-0">{{ dict.home.devices }}</p>
    </div>

    <FeaturedGame
      v-if="featured"
      :game="featured"
      :companion="companion"
      :tag="dict.home.featured"
      :action="dict.actions.play"
      :to="localePath(locale, `/games/${featured.slug}`)"
      :art-label="dict.home.featuredArt"
    />

    <CategoryFilter v-model="filter" :options="filterOptions" :label="dict.home.categoriesTitle" />

    <section id="games" aria-labelledby="games-title" class="scroll-mt-24">
      <SectionHeading id="games-title" :title="listTitle" />
      <div aria-live="polite">
        <GameGrid v-if="shown.length" :games="shown" :locale="locale" />
        <p v-else class="text-dim">{{ dict.home.noGames }}</p>
      </div>
    </section>

    <AdSlot slot-id="home-content" :label="dict.ads.label" :mock-text="dict.ads.mock" />

    <section aria-labelledby="hot-title">
      <SectionHeading id="hot-title" :title="dict.home.hotTitle">
        <template #action>
          <NuxtLink to="/hot" class="inline-flex min-h-11 items-center text-caption text-hl hover:underline">{{ dict.home.hotMore }}</NuxtLink>
        </template>
      </SectionHeading>
      <div class="flex items-start gap-3 rounded-xl border border-line bg-panel p-3.5 md:items-center md:gap-[15px] md:p-[18px]">
        <Icon name="chart" :size="28" class="shrink-0 text-hl" />
        <div>
          <p class="text-[15px] font-bold">{{ dict.home.hotEmptyTitle }}</p>
          <p class="text-caption leading-[1.7] text-dim">{{ dict.home.hotEmptyBody }}</p>
        </div>
      </div>
    </section>
  </Container>
</template>
