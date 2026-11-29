<script setup lang="ts">
import type { GameText } from "~/games/office-escape/shared";
import type { SimResult } from "@/lib/games/office-escape/sim";
import { clockFromTenths, encodeRun, toSharedRun } from "@/lib/games/office-escape/share-code";
import type { Dictionary } from "@/lib/i18n/dictionaries";
import { fmt, formatNumber } from "@/lib/i18n/format";
import { localePath, type Locale } from "@/lib/i18n/locales";

/** 下班逃離辦公室的分享成績：算出成績連結與分享文字（按鈕文字和精準停車共用 base）。外框與按鈕都在共用的 ShareSheet（app/components/game/ShareSheet.vue）。 */
const props = defineProps<{
  text: GameText;
  base: Dictionary["preciseStop"];
  locale: Locale;
  result: SimResult;
  newRecord: boolean;
  dateKey: string;
}>();
const emit = defineEmits<{ close: [] }>();

const path = computed(() => {
  const code = encodeRun(
    toSharedRun({
      dateKey: props.dateKey,
      newRecord: props.newRecord,
      ending: props.result.ending,
      hidden: props.result.hidden,
      clockTicks: props.result.clockTicks,
      parts: props.result.parts,
    }),
  );
  return localePath(props.locale, `/games/office-escape/r/${code}`);
});
const clock = computed(() => clockFromTenths(Math.round((props.result.clockTicks / 120) * 10)));
const score = computed(() => formatNumber(props.result.total, props.locale));
const shareText = computed(() =>
  fmt(props.result.ending === "overtime" ? props.text.share.textOvertime : props.text.share.text, { score: score.value, time: clock.value }),
);
const endingTitle = computed(() => (props.result.hidden ? props.text.final.endings.hidden : props.text.final.endings[props.result.ending]).title);
</script>

<template>
  <ShareSheet
    :labels="base.share"
    :retry-label="base.stage.retry"
    :path="path"
    :share-text="shareText"
    :card-alt="fmt(text.share.cardAlt, { ending: endingTitle, score })"
    file-name="office-escape"
    @close="emit('close')"
  />
</template>
