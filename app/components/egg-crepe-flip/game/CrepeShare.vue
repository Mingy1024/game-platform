<script setup lang="ts">
import type { GameText } from "~/games/egg-crepe-flip/shared";
import type { RunResult } from "@/lib/games/egg-crepe-flip/session";
import { encodeRun } from "@/lib/games/egg-crepe-flip/share-code";
import type { Dictionary } from "@/lib/i18n/dictionaries";
import { fmt, formatNumber } from "@/lib/i18n/format";
import { localePath, type Locale } from "@/lib/i18n/locales";

/** 早餐店翻蛋餅的分享成績（J4）：算出成績連結與分享文字。外框與按鈕都在共用的 ShareSheet。 */
const props = defineProps<{
  text: GameText;
  base: Dictionary["preciseStop"];
  locale: Locale;
  result: RunResult;
  newRecord: boolean;
  weekRank: number | null;
}>();
const emit = defineEmits<{ close: [] }>();

const path = computed(() => {
  const r = props.result;
  const code = encodeRun({ score: r.score, dishes: r.dishes, perfects: r.perfects, longestStreak: r.longestStreak, input: r.input, newRecord: props.newRecord, weekRank: props.weekRank });
  return localePath(props.locale, `/games/egg-crepe-flip/r/${code}`);
});
const values = computed(() => ({ score: formatNumber(props.result.score, props.locale), dishes: formatNumber(props.result.dishes, props.locale) }));
</script>

<template>
  <ShareSheet
    :labels="base.share"
    :retry-label="base.stage.retry"
    :path="path"
    :share-text="fmt(text.share.text, values)"
    :card-alt="fmt(text.share.cardAlt, values)"
    file-name="egg-crepe-flip"
    guard="data-ui"
    @close="emit('close')"
  />
</template>
