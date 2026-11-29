<script setup lang="ts">
import { seconds, useExperience } from "~/games/monk-soup-tower/shared";
import { SUMMIT_FLOOR } from "@/lib/games/monk-soup-tower/records";
import { MODES } from "@/lib/games/monk-soup-tower/tower";
import { fmt, formatNumber } from "@/lib/i18n/format";

/** 我的紀錄（J1）：兩個模式各一列（最佳分數、時間、最高到達），旁邊的頁籤是全站排行（T13）。 */
const { text, locale, dict } = useExperience();
const records = useMonkRecords();

const floorText = (floor: number | null) => (floor === null ? "—" : floor >= SUMMIT_FLOOR ? text.records.summit : text.floorNames[floor - 1]!);
const rows = computed(() =>
  MODES.map((mode) => {
    const best = records.value[mode];
    return {
      mode,
      name: text.modes[mode],
      score: best ? formatNumber(best.score, locale) : "—",
      time: best ? fmt(text.board.bestTime, { time: seconds(best.timeMs, locale) }) : "—",
      floor: floorText(records.value.floors[mode]),
    };
  }),
);
const cell = "border-b border-line px-2 py-2.5 text-left";
</script>

<template>
  <RecordsShell :locale="locale" :account-labels="dict.account" :records="text.records">
    <table class="w-full border-collapse text-sm">
      <thead>
        <tr class="text-micro text-dim">
          <th scope="col" :class="`${cell} font-bold`">{{ text.modes.fixed }}／{{ text.modes.random }}</th>
          <th scope="col" :class="`${cell} font-bold`">{{ text.records.bestScore }}</th>
          <th scope="col" :class="`${cell} font-bold`">{{ text.records.bestTime }}</th>
          <th scope="col" :class="`${cell} font-bold`">{{ text.records.bestFloor }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="row.mode" :data-testid="`record-${row.mode}`">
          <th scope="row" :class="`${cell} font-extrabold`">{{ row.name }}</th>
          <td :class="`${cell} text-lg font-black tabular-nums`" :data-testid="`record-${row.mode}-score`">{{ row.score }}</td>
          <td :class="`${cell} tabular-nums text-dim`">{{ row.time }}</td>
          <td :class="`${cell} font-bold`" :data-testid="`record-${row.mode}-floor`">{{ row.floor }}</td>
        </tr>
      </tbody>
    </table>
    <template #rank><MonkLeaderboard /></template>
  </RecordsShell>
</template>
