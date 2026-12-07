<script setup lang="ts">
import { BOARD_ID, useExperience } from "~/games/egg-crepe-flip/shared";
import { fmt, formatNumber } from "@/lib/i18n/format";

/**
 * 出發區（I1、I3）：一顆「開始煎」，旁邊是我的最佳總分與份數。只有這顆鈕能開始遊戲。
 * 手機往下捲、出發區離開畫面後，底部出現固定的出發列。
 */
const { text, locale, start } = useExperience();
const records = useCrepeRecords();
const best = computed(() => records.value.best);
</script>

<template>
  <StartBoard :id="BOARD_ID" :title="text.board.title" :subtitle="text.board.subtitle">
    <div data-testid="mode-shop">
      <ModeRow :name="text.title" :depart="text.board.depart" :depart-aria="text.board.departAria" depart-test-id="depart" @start="start()">
        <template #desc>
          {{ text.chip }}<br>
          {{ text.board.bestScore }}
          <em class="font-black not-italic text-ink tabular-nums" data-testid="best-score">{{ best ? formatNumber(best.score, locale) : "—" }}</em>
          <span v-if="best" class="ml-1 tabular-nums">{{ fmt(text.records.dishes, { count: formatNumber(best.dishes, locale) }) }}</span>
        </template>
      </ModeRow>
    </div>
    <template #sticky>
      <DepartButton class="flex-1" @click="start()">{{ text.board.depart }}</DepartButton>
    </template>
  </StartBoard>
</template>
