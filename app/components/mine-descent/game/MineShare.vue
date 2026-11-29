<script setup lang="ts">
import type { GameText } from "~/games/mine-descent/shared";
import type { RunResult } from "@/lib/games/mine-descent/session";
import { encodeRun, toSharedRun } from "@/lib/games/mine-descent/share-code";
import type { Dictionary } from "@/lib/i18n/dictionaries";
import { fmt, formatNumber } from "@/lib/i18n/format";
import { localePath, type Locale } from "@/lib/i18n/locales";

/** 礦坑大逃亡的分享成績：算出成績連結與分享文字（按鈕文字和精準停車共用 base）。外框與按鈕都在共用的 ShareSheet（app/components/game/ShareSheet.vue）。 */
const props = defineProps<{
  text: GameText;
  base: Dictionary["preciseStop"];
  locale: Locale;
  result: RunResult;
  newScore: boolean;
  newDepth: boolean;
}>();
const emit = defineEmits<{ close: [] }>();

const path = computed(() => {
  const code = encodeRun(
    toSharedRun({ depth: props.result.depth, parts: props.result.parts, newScore: props.newScore, newDepth: props.newDepth }),
  );
  return localePath(props.locale, `/games/mine-descent/r/${code}`);
});
const values = computed(() => ({ depth: formatNumber(props.result.depth, props.locale), score: formatNumber(props.result.total, props.locale) }));
</script>

<template>
  <ShareSheet
    :labels="base.share"
    :retry-label="base.stage.retry"
    :path="path"
    :share-text="fmt(text.share.text, values)"
    :card-alt="fmt(text.share.cardAlt, values)"
    file-name="mine-descent"
    @close="emit('close')"
  />
</template>
