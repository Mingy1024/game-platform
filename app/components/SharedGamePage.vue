<script setup lang="ts">
import { sharedBanner as crepeBanner, sharedMetadata as crepeMetadata } from "@/lib/games/egg-crepe-flip/meta";
import { sharedBanner as mineBanner, sharedMetadata as mineMetadata } from "@/lib/games/mine-descent/meta";
import { sharedBanner as monkBanner, sharedMetadata as monkMetadata } from "@/lib/games/monk-soup-tower/meta";
import { sharedBanner as officeBanner, sharedMetadata as officeMetadata } from "@/lib/games/office-escape/meta";
import { sharedBanner as preciseBanner, sharedMetadata as preciseMetadata } from "@/lib/games/precise-stop/meta";
import type { Locale } from "@/lib/i18n/locales";

/**
 * 成績連結的頁面：和介紹頁一樣，多一行朋友的分數；社群預覽圖是成績圖。
 * 代碼是任意值，所以這一頁在請求時才產生（不預先產生）。代碼無效時就是一般的介紹頁。
 */
const { locale, slug, code } = defineProps<{ locale: Locale; slug: string; code: string }>();
const crepe = slug === "egg-crepe-flip";
const monk = slug === "monk-soup-tower";
const mine = slug === "mine-descent";
const office = slug === "office-escape";
usePageMeta(
  crepe
    ? crepeMetadata(locale, slug, code)
    : monk
    ? monkMetadata(locale, slug, code)
    : mine
      ? mineMetadata(locale, slug, code)
      : office
        ? officeMetadata(locale, slug, code)
        : preciseMetadata(locale, slug, code),
);
const banner = crepe ? crepeBanner(locale, code) : monk ? monkBanner(locale, code) : mine ? mineBanner(locale, code) : office ? officeBanner(locale, code) : preciseBanner(locale, code);
</script>

<template>
  <EggCrepeFlipPage v-if="crepe" :locale="locale">
    <template #banner>
      <SharedBanner v-if="banner">{{ banner }}</SharedBanner>
    </template>
  </EggCrepeFlipPage>
  <MonkSoupTowerPage v-else-if="monk" :locale="locale">
    <template #banner>
      <MonkSharedBanner v-if="banner" :banner="banner" :code="code" />
    </template>
  </MonkSoupTowerPage>
  <MineDescentPage v-else-if="mine" :locale="locale">
    <template #banner>
      <SharedBanner v-if="banner">{{ banner }}</SharedBanner>
    </template>
  </MineDescentPage>
  <OfficeEscapePage v-else-if="office" :locale="locale">
    <template #banner>
      <SharedBanner v-if="banner">{{ banner }}</SharedBanner>
    </template>
  </OfficeEscapePage>
  <PreciseStopPage v-else :locale="locale">
    <template #banner>
      <SharedBanner v-if="banner">{{ banner }}</SharedBanner>
    </template>
  </PreciseStopPage>
</template>
