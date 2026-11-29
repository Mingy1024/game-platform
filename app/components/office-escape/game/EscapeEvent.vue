<script setup lang="ts">
import { u, useGame } from "~/games/office-escape/shared";
import type { LinePool } from "@/lib/games/office-escape/route";
import { fmt, formatDecimal } from "@/lib/i18n/format";

/**
 * 突發事件：放慢到 20%，3 秒內三選一（A5）。選項的順序每局隨機，第 1／2／3 個也能用鍵盤 1／2／3。
 * 對話框從說話的人（主管或同事）頭上冒出來（F6）；anchor 是頭頂在畫面上的位置（0–1），
 * 看不到人時（例如場景還沒建立）就放在選項上方。
 */
const props = defineProps<{ anchor: { x: number; y: number } | null }>();
const emit = defineEmits<{ answer: [position: number] }>();
const game = useGame();
const text = computed(() => game.value.text);
const view = computed(() => {
  const s = game.value.snapshot.value;
  const event = s.event;
  if (!event) return null;
  const line = text.value.lines[event.pool as LinePool][event.line];
  return {
    pool: event.pool as LinePool,
    prompt: line[0],
    options: event.order.map((grade) => line[1 + grade]),
    left: s.eventLeft ?? 0,
  };
});
// 對話框的位置：下緣對齊頭頂，但不蓋到下方三個選項、也不頂到上方儀表
const bubble = computed(() => {
  const a = props.anchor;
  if (!a) return null;
  const tail = `clamp(${u(22)}, calc(${(a.x * 100).toFixed(2)}cqw - ${u(16)} - ${u(9)}), calc(100cqw - ${u(32)} - ${u(40)}))`;
  return {
    box: {
      position: "absolute" as const,
      left: u(16),
      right: u(16),
      bottom: `clamp(${u(246)}, calc(${((1 - a.y) * 100).toFixed(2)}% + ${u(14)}), calc(100% - ${u(200)}))`,
      transformOrigin: `${tail} 100%`,
    },
    tail: { left: tail },
  };
});
const keyStyle = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  minWidth: u(26),
  height: u(26),
  padding: `0 ${u(6)}`,
  borderRadius: u(7),
  background: "var(--office-ink)",
  color: "var(--stage-text)",
  fontSize: u(13),
  fontWeight: 700,
};
</script>

<template>
  <div v-if="view" class="absolute inset-0 flex flex-col justify-end" data-no-brake data-testid="event-dialog" :style="{ padding: `${u(18)} ${u(16)} ${u(24)}`, gap: u(10) }">
    <div class="absolute inset-0" style="background: color-mix(in srgb, var(--stage-vignette) 50%, transparent)" />
    <div
      class="ps-plate-pop relative"
      data-testid="event-bubble"
      :data-anchored="bubble ? 'speaker' : 'fallback'"
      :style="{ ...bubble?.box, background: 'var(--stage-text)', borderRadius: u(20), padding: `${u(12)} ${u(16)}`, color: 'var(--office-ink)', boxShadow: `0 ${u(5)} 0 color-mix(in srgb, var(--palette-black) 25%, transparent)` }"
    >
      <span
        v-if="bubble"
        aria-hidden="true"
        class="absolute"
        :style="{ ...bubble.tail, bottom: `-${u(8)}`, width: u(18), height: u(18), background: 'var(--stage-text)', transform: 'rotate(45deg)', borderRadius: u(3) }"
      />
      <div class="flex items-center justify-between" :style="{ gap: u(8), fontSize: u(13), fontWeight: 700, color: 'var(--stage-primary-deep)' }">
        <span>{{ text.event.title }} · {{ text.event.from[view.pool] }}</span>
        <span class="tabular-nums" data-testid="event-timer">{{ fmt(text.event.timer, { seconds: formatDecimal(view.left, game.locale) }) }}</span>
      </div>
      <p :style="{ fontSize: u(22), fontWeight: 900, lineHeight: 1.3, marginTop: u(4) }" data-testid="event-prompt">{{ view.prompt }}</p>
      <div :style="{ height: u(6), borderRadius: u(3), background: 'var(--office-paper)', marginTop: u(8), overflow: 'hidden' }">
        <div :style="{ width: `${(view.left / 3) * 100}%`, height: '100%', background: view.left < 1 ? 'var(--office-alert)' : 'var(--office-orange)' }" />
      </div>
    </div>
    <button
      v-for="(option, index) in view.options"
      :key="index"
      type="button"
      :data-testid="`event-option-${index}`"
      class="relative flex w-full cursor-pointer items-center text-left font-bold"
      :style="{
        gap: u(12),
        minHeight: u(56),
        padding: `${u(8)} ${u(14)}`,
        borderRadius: u(16),
        border: `${u(2)} solid var(--office-ink)`,
        background: 'var(--stage-text)',
        color: 'var(--office-ink)',
        fontSize: u(17),
        lineHeight: 1.3,
      }"
      @click="emit('answer', index)"
    >
      <span :style="keyStyle">{{ index + 1 }}</span>
      <span class="min-w-0 flex-1">{{ option }}</span>
    </button>
  </div>
</template>
