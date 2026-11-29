<script setup lang="ts">
import type { GameManifest } from "@/lib/catalog/schema";
import { localePath, type Locale } from "@/lib/i18n/locales";

/** 卡匣清單：手機 1 欄橫式卡匣，640px 起 2 欄、768px 起 3 欄、1024px 起 4 欄直式卡匣。 */
const { locale = "zh-TW" } = defineProps<{
  games: GameManifest[];
  headingLevel?: "h2" | "h3";
  locale?: Locale;
}>();
</script>

<template>
  <ul class="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-[22px] md:grid-cols-3 lg:grid-cols-4">
    <li v-for="game in games" :key="game.id">
      <GameCartridge
        :to="localePath(locale, `/games/${game.slug}`)"
        :cover="game.cover"
        :title="game.title"
        :summary="game.summary"
        :meta="game.tags.join(' / ')"
        :heading-level="headingLevel"
      />
    </li>
  </ul>
</template>
