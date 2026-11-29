<script setup lang="ts">
import type { GameText } from "~/games/precise-stop/shared";
import type { Route } from "@/lib/games/precise-stop/route";
import type { StopResult } from "@/lib/games/precise-stop/scoring";
import { encodeRun, toSharedRun } from "@/lib/games/precise-stop/share-code";
import { fmt, formatNumber } from "@/lib/i18n/format";
import { localePath, type Locale } from "@/lib/i18n/locales";

/** 精準停車的分享成績：算出成績連結與分享文字。外框與按鈕都在共用的 ShareSheet（app/components/game/ShareSheet.vue）。 */
const props = defineProps<{
  text: GameText;
  locale: Locale;
  route: Route;
  results: StopResult[];
  total: number;
  newRecord: boolean;
  dateKey: string;
}>();
const emit = defineEmits<{ close: [] }>();

const path = computed(() => {
  const code = encodeRun(
    toSharedRun({
      mode: props.route.mode,
      dateKey: props.dateKey,
      newRecord: props.newRecord,
      stations: props.route.stops.map((stop) => stop.station),
      results: props.results,
    }),
  );
  return localePath(props.locale, `/games/precise-stop/r/${code}`);
});
const score = computed(() => formatNumber(props.total, props.locale));
const modeName = computed(() => (props.route.mode === "daily" ? props.text.modes.daily : props.text.modes.free));
</script>

<template>
  <ShareSheet
    :labels="text.share"
    :retry-label="text.stage.retry"
    :path="path"
    :share-text="fmt(text.share.text, { score })"
    :card-alt="fmt(text.share.cardAlt, { mode: modeName, score })"
    file-name="precise-stop"
    @close="emit('close')"
  />
</template>
