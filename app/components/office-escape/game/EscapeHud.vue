<script setup lang="ts">
import { u, useGame } from "~/games/office-escape/shared";
import { SEGMENT_COUNT } from "@/lib/games/office-escape/config";
import { LAYOUT } from "@/lib/games/office-escape/route";
import { clockText, secondsToCall } from "@/lib/games/office-escape/scoring";
import { ClockFx, type ClockFxFrame } from "@/lib/games/office-escape/clock-fx";
import { fmt, formatDecimal, formatNumber } from "@/lib/i18n/format";

export type Popup = { id: number; text: string; tone: "good" | "bad" | "info" };

/** 奔跑中的儀表：段落、分數、時鐘與點名倒數、道具、連段、提示。每一格畫面都會更新。 */
const props = defineProps<{ popups: Popup[]; labels: { pause: string; mute: string; unmute: string; muteMusic: string; unmuteMusic: string } }>();
defineEmits<{ pause: [] }>();
const game = useGame();
const text = computed(() => game.value.text);
// 被耽誤時時鐘快轉、變紅並顯示損失秒數（F4）
const clockFx = new ClockFx();
const fx = shallowRef<ClockFxFrame>({ shown: 0, lostSeconds: null, alert: false, lostId: 0 });
watch(
  () => game.value.snapshot.value,
  (s) => (fx.value = clockFx.update(s.tick, s.stunLeft, s.stun, performance.now())),
  { immediate: true },
);
const view = computed(() => {
  const { snapshot, locale } = game.value;
  const s = snapshot.value;
  const shown = fx.value.shown;
  const left = secondsToCall(shown);
  const m = Math.floor(left / 60);
  const sec = Math.floor(left % 60);
  return {
    segment: s.segment,
    clock: clockText(shown),
    alert: fx.value.alert,
    lost: fx.value.lostSeconds === null ? null : fmt(text.value.hud.delayed, { seconds: formatDecimal(fx.value.lostSeconds, locale, Number.isInteger(fx.value.lostSeconds) ? 0 : 1) }),
    ratio: Math.max(0, Math.min(1, left / 90)),
    left: `${m}:${String(sec).padStart(2, "0")}`,
    urgent: left <= 10,
    score: formatNumber(s.score, locale),
    streak: s.streak > 1 ? 1 + Math.min(0.5, (s.streak - 1) * 0.1) : 0,
    coffee: s.coffee,
    headphones: s.headphones,
    dnd: s.dnd,
    // 前方 2 秒內有障礙的線：在畫面上緣先提示（F2）
    warnings: [...new Set(LAYOUT.obstacles.filter((o) => o.segment === s.segment && o.z > s.z && o.z <= s.z + s.speed * 2).map((o) => o.lane))],
  };
});
const chip = {
  display: "inline-flex",
  alignItems: "center",
  gap: u(6),
  height: u(30),
  padding: `0 ${u(12)}`,
  borderRadius: u(15),
  background: "color-mix(in srgb, var(--stage-chip-base) 78%, transparent)",
  color: "var(--stage-text)",
  fontSize: u(14),
  fontWeight: 700,
  whiteSpace: "nowrap" as const,
};
const iconButton = {
  width: u(44),
  height: u(44),
  minWidth: "44px",
  minHeight: "44px",
  borderRadius: u(14),
  border: `${u(2)} solid var(--stage-text)`,
  background: "color-mix(in srgb, var(--stage-chip-base) 72%, transparent)",
};
const tone = { good: "var(--stage-on)", bad: "var(--stage-warn)", info: "var(--stage-text)" } as const;
</script>

<template>
  <div class="pointer-events-none absolute inset-0" data-testid="hud">
    <div class="absolute inset-x-0 top-0" :style="{ height: u(150), background: 'linear-gradient(color-mix(in srgb, var(--stage-vignette) 55%, transparent), color-mix(in srgb, var(--stage-vignette) 0%, transparent))' }" />
    <div class="absolute flex flex-col items-start" :style="{ left: u(12), top: u(14), gap: u(6) }">
      <span
        role="img"
        :style="{ ...chip, padding: `0 ${u(10)}` }"
        :aria-label="fmt(text.hud.segment, { n: view.segment + 1, total: SEGMENT_COUNT })"
        data-testid="hud-segment"
      >
        <span class="tabular-nums">{{ view.segment + 1 }}／{{ SEGMENT_COUNT }}</span>
        <span class="flex" :style="{ gap: u(3) }">
          <span
            v-for="n in SEGMENT_COUNT"
            :key="n"
            :style="{ width: u(6), height: u(6), borderRadius: u(3), background: n - 1 <= view.segment ? 'var(--office-amber)' : 'color-mix(in srgb, var(--stage-text) 35%, transparent)' }"
          />
        </span>
      </span>
      <span :style="{ ...chip, fontSize: u(18) }" class="tabular-nums" data-testid="hud-score">{{ view.score }}</span>
    </div>

    <div class="absolute flex flex-col items-stretch" :style="{ left: '50%', top: u(12), transform: 'translateX(-50%)', width: u(168), gap: u(6) }">
      <div :style="{ background: 'var(--stage-text)', borderRadius: u(16), padding: u(4), boxShadow: `0 ${u(4)} 0 color-mix(in srgb, var(--palette-black) 25%, transparent)` }">
        <div
          :style="{ border: `${u(2)} solid var(--office-ink)`, borderRadius: u(12), padding: `${u(2)} ${u(6)} ${u(4)}`, textAlign: 'center' }"
          :class="view.alert ? 'text-[var(--office-alert)]' : 'text-[var(--office-ink)]'"
        >
          <div class="tabular-nums" :aria-label="text.hud.clock" :style="{ fontSize: u(28), fontWeight: 900, lineHeight: 1.1, whiteSpace: 'nowrap' }" :data-alert="view.alert || undefined" data-testid="hud-clock">
            {{ view.clock }}
          </div>
        </div>
      </div>
      <div class="flex items-center text-stage-text" :style="{ gap: u(6), fontSize: u(12), fontWeight: 700 }">
        <span class="whitespace-nowrap">{{ text.hud.call }}</span>
        <div :style="{ flex: 1, height: u(10), borderRadius: u(5), background: 'color-mix(in srgb, var(--stage-text) 35%, transparent)', overflow: 'hidden' }">
          <div :style="{ width: `${view.ratio * 100}%`, height: '100%', background: view.urgent ? 'var(--office-alert)' : 'var(--office-amber)' }" />
        </div>
        <span class="tabular-nums" data-testid="hud-call">{{ view.left }}</span>
      </div>
      <span
        v-if="view.lost"
        :key="fx.lostId"
        class="ps-float self-center font-black"
        role="status"
        data-testid="hud-lost"
        :style="{ fontSize: u(16), color: 'var(--office-alert)', background: 'var(--stage-text)', borderRadius: u(10), padding: `${u(2)} ${u(10)}`, whiteSpace: 'nowrap' }"
        >{{ view.lost }}</span
      >
    </div>

    <div class="pointer-events-auto absolute flex flex-col" :style="{ right: u(12), top: u(14), gap: u(8) }">
      <button
        type="button"
        data-no-brake
        data-testid="pause-button"
        class="flex cursor-pointer items-center justify-center text-stage-text"
        :style="iconButton"
        :aria-label="props.labels.pause"
        @click="$emit('pause')"
      >
        <Icon name="pause" :size="20" />
      </button>
      <EscapeSoundButtons :labels="props.labels" />
    </div>

    <div class="absolute flex flex-wrap items-end" :style="{ left: u(12), bottom: u(16), right: u(12), gap: u(6) }">
      <span v-if="view.streak" :style="{ ...chip, background: 'color-mix(in srgb, var(--stage-text) 92%, transparent)', color: 'var(--office-ink)' }" data-testid="hud-streak">
        {{ fmt(text.hud.streak, { value: view.streak.toFixed(1) }) }}
      </span>
      <span v-if="view.coffee" :style="chip" data-testid="hud-coffee">{{ text.hud.coffee }}</span>
      <span v-if="view.headphones" :style="chip" data-testid="hud-headphones">{{ text.hud.headphones }}</span>
      <span v-if="view.dnd" :style="chip" data-testid="hud-dnd">{{ text.hud.dnd }}</span>
    </div>

    <span
      v-for="lane in view.warnings"
      :key="lane"
      data-testid="hud-warning"
      aria-hidden="true"
      class="absolute flex items-center justify-center"
      :style="{ left: `calc(${50 + lane * 22}% - ${u(18)})`, top: u(168), width: u(36), height: u(36), borderRadius: u(10), background: 'var(--office-amber)', border: `${u(2)} solid var(--office-ink)`, fontWeight: 900, fontSize: u(20), color: 'var(--office-ink)' }"
      >!</span
    >
    <div class="absolute inset-x-0 flex flex-col items-center" :style="{ top: u(190), gap: u(6) }" aria-live="polite">
      <span
        v-for="popup in props.popups"
        :key="popup.id"
        class="ps-float font-black"
        data-testid="hud-popup"
        :style="{
          fontSize: u(26),
          color: tone[popup.tone],
          WebkitTextStroke: `${u(5)} var(--office-ink)`,
          paintOrder: 'stroke fill',
          whiteSpace: 'nowrap',
        }"
        >{{ popup.text }}</span
      >
    </div>
  </div>
</template>
