<script setup lang="ts">
import { getPublishedGames } from "@/lib/catalog/catalog";
import { withoutStats } from "@/lib/catalog/hot";
import { t } from "@/lib/i18n/zh-TW";

usePageMeta({
  title: "熱門榜",
  description: "小小卡匣的熱門遊戲排行，依遊玩次數排列，分為累計與本週。",
  canonical: "/hot",
});

const period = "min-h-11 rounded-full px-5 font-extrabold";
</script>

<template>
  <Container class="pb-7 pt-[18px] md:pb-10 md:pt-[26px]">
    <PageHeading title="熱門榜" lead="依遊玩次數排列。按下開始、真的玩了一局才算一次。" />

    <!-- 期間切換：統計 API 接上後改為可切換，目前固定在「累計」 -->
    <div role="group" aria-label="統計期間" class="mb-3.5 mt-[18px] flex gap-2">
      <button type="button" aria-pressed="true" :class="`${period} bg-action text-on-action`">累計</button>
      <button type="button" aria-pressed="false" disabled :class="`${period} cursor-not-allowed bg-panel text-faint`">本週</button>
    </div>

    <HotTable :entries="withoutStats(getPublishedGames())" caption="累計熱門遊戲排行" />

    <p class="mt-3.5 text-caption text-dim">本週從週一 00:00（臺北時間）起算。次數是經過基本去重的遊玩量，不等於玩家人數。</p>

    <div class="mt-[18px]">
      <AppButton to="/#games" variant="secondary">{{ t.actions.gamesArea }}</AppButton>
    </div>
  </Container>
</template>
