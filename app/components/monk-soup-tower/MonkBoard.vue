<script setup lang="ts">
import { BOARD_ID, seconds, useExperience } from "~/games/monk-soup-tower/shared";
import { MODES } from "@/lib/games/monk-soup-tower/tower";
import { fmt, formatNumber } from "@/lib/i18n/format";

/**
 * 出發區（I1、I3）：固定關卡、隨機模式各一顆出發鈕，旁邊是這個模式的我的最佳。
 * 只有這兩顆鈕能開始遊戲。手機往下捲、出發區離開畫面後，底部出現固定的出發列。
 */
const { text, locale, start } = useExperience();
const records = useMonkRecords();

const modes = computed(() =>
  MODES.map((mode) => {
    const best = records.value[mode];
    return {
      mode,
      name: text.modes[mode],
      note: mode === "fixed" ? text.modes.fixedNote : text.modes.randomNote,
      score: best ? formatNumber(best.score, locale) : "—",
      time: best ? fmt(text.board.bestTime, { time: seconds(best.timeMs, locale) }) : "",
    };
  }),
);
</script>

<template>
  <StartBoard :id="BOARD_ID" :title="text.board.title" :subtitle="text.board.subtitle">
    <ul class="flex flex-col gap-2.5">
      <li v-for="item in modes" :key="item.mode" :data-testid="`mode-${item.mode}`">
        <ModeRow
          :name="item.name"
          :depart="text.board.depart"
          :depart-aria="fmt(text.board.departAria, { mode: item.name })"
          :depart-test-id="`depart-${item.mode}`"
          @start="start(item.mode)"
        >
          <template #desc>
            {{ item.note }}<br>
            {{ text.board.bestScore }}
            <em class="font-black not-italic text-ink tabular-nums" :data-testid="`best-${item.mode}`">{{ item.score }}</em>
            <span v-if="item.time" class="ml-1 tabular-nums">{{ item.time }}</span>
          </template>
        </ModeRow>
      </li>
    </ul>

    <template #sticky>
      <DepartButton
        v-for="item in modes"
        :key="item.mode"
        class="flex-1"
        :alt="item.mode !== 'fixed'"
        :icon="false"
        @click="start(item.mode)"
      >
        {{ item.name }}
      </DepartButton>
    </template>
  </StartBoard>
</template>
