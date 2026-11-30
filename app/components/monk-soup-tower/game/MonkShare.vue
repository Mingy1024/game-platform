<script setup lang="ts">
import type { GameText } from "~/games/monk-soup-tower/shared";
import type { RunResult } from "@/lib/games/monk-soup-tower/session";
import { encodeRun } from "@/lib/games/monk-soup-tower/share-code";
import type { Dictionary } from "@/lib/i18n/dictionaries";
import { fmt, formatNumber } from "@/lib/i18n/format";
import { localePath, type Locale } from "@/lib/i18n/locales";

/** 和尚端湯上塔的分享成績：算出成績連結與分享文字（按鈕文字和精準停車共用 base）。外框與按鈕都在共用的 ShareSheet（app/components/game/ShareSheet.vue）。 */
const props = defineProps<{
  text: GameText;
  base: Dictionary["preciseStop"];
  locale: Locale;
  result: RunResult;
  newRecord: boolean;
}>();
const emit = defineEmits<{ close: [] }>();

const path = computed(() => {
  const r = props.result;
  const code = encodeRun({ mode: r.mode, seed: r.seed, soup: r.soup, temp: r.temp, timeMs: r.timeMs, score: r.score ?? 0, newRecord: props.newRecord });
  return localePath(props.locale, `/games/monk-soup-tower/r/${code}`);
});
const values = computed(() => ({ score: formatNumber(props.result.score ?? 0, props.locale), grade: props.result.grade ?? "" }));
</script>

<template>
  <ShareSheet
    :labels="base.share"
    :retry-label="base.stage.retry"
    :path="path"
    :share-text="fmt(text.share.text, values)"
    :card-alt="fmt(text.share.cardAlt, values)"
    file-name="monk-soup-tower"
    guard="data-ui"
    @close="emit('close')"
  />
</template>
