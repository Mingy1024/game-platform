<script setup lang="ts">
import { u, useGame } from "~/games/office-escape/shared";
import { EVENT } from "@/lib/games/office-escape/config";
import type { Dir, LinePool } from "@/lib/games/office-escape/route";
import { fmt, formatDecimal } from "@/lib/i18n/format";

/**
 * 滑動脫身（設計稿 G5、驗收 F6、R7）：放慢到 20%，先有 1 秒準備（箭頭半透明、標示「準備」），再 2.5 秒內照順序滑完箭頭；
 * 滑錯時目前那張箭頭抖一下（扣 0.5 秒，可以再滑）。
 * 台詞從說話的人頭上冒出來；anchor 是頭頂在畫面上的位置（0–1），看不到人時放在箭頭上方。
 * 滑動由遊戲畫面接收（這層不攔指標事件），電腦用方向鍵或 WASD。
 */
/** miss：最近一次滑錯（id 每次加一、index 是滑錯的那張箭頭）；滑對、新事件時清掉，只有滑錯的那張抖一下、框變紅 */
const props = defineProps<{ anchor: { x: number; y: number } | null; miss: { id: number; index: number } | null }>();
const game = useGame();
const text = computed(() => game.value.text);
const view = computed(() => {
  const s = game.value.snapshot.value;
  const event = s.event;
  if (!event) return null;
  return {
    pool: event.pool as LinePool,
    prompt: text.value.lines[event.pool as LinePool][event.line],
    arrows: event.arrows,
    progress: event.progress,
    left: s.eventLeft ?? 0,
    // 準備時間（1 秒）：先看台詞和箭頭，滑動不算數、倒數還沒開始
    ready: (s.eventIntro ?? 0) > 0,
  };
});
const dirName = (dir: Dir) => {
  const e = text.value.event;
  return dir === "up" ? e.dirUp : dir === "down" ? e.dirDown : dir === "left" ? e.dirLeft : e.dirRight;
};
const PATHS: Record<Dir, string> = {
  up: "M12 19V5M6 11l6-6 6 6",
  down: "M12 5v14M6 13l6 6 6-6",
  left: "M19 12H5M11 6l-6 6 6 6",
  right: "M5 12h14M13 6l6 6-6 6",
};
// 對話框的位置：下緣對齊頭頂，但不蓋到下方的箭頭、也不頂到上方儀表
const bubble = computed(() => {
  const a = props.anchor;
  if (!a) return null;
  const tail = `clamp(${u(22)}, calc(${(a.x * 100).toFixed(2)}cqw - ${u(16)} - ${u(9)}), calc(100cqw - ${u(32)} - ${u(40)}))`;
  return {
    box: {
      position: "absolute" as const,
      left: u(16),
      right: u(16),
      bottom: `clamp(${u(270)}, calc(${((1 - a.y) * 100).toFixed(2)}% + ${u(14)}), calc(100% - ${u(200)}))`,
      transformOrigin: `${tail} 100%`,
    },
    tail: { left: tail },
  };
});
const RING = 2 * Math.PI * 15;
</script>

<template>
  <div v-if="view" class="pointer-events-none absolute inset-0" data-testid="event-dialog">
    <div class="absolute inset-0" style="background: color-mix(in srgb, var(--stage-vignette) 50%, transparent)" />
    <div
      class="ps-plate-pop"
      data-testid="event-bubble"
      :data-anchored="bubble ? 'speaker' : 'fallback'"
      :style="{
        position: 'absolute',
        left: u(16),
        right: u(16),
        bottom: u(270),
        ...bubble?.box,
        background: 'var(--stage-text)',
        borderRadius: u(20),
        padding: `${u(10)} ${u(14)}`,
        color: 'var(--office-ink)',
        boxShadow: `0 ${u(5)} 0 color-mix(in srgb, var(--palette-black) 25%, transparent)`,
      }"
    >
      <span
        v-if="bubble"
        aria-hidden="true"
        class="absolute"
        :style="{ ...bubble.tail, bottom: `-${u(8)}`, width: u(18), height: u(18), background: 'var(--stage-text)', transform: 'rotate(45deg)', borderRadius: u(3) }"
      />
      <div :style="{ fontSize: u(13), fontWeight: 700, color: 'var(--stage-primary-deep)' }" data-testid="event-from">{{ text.event.from[view.pool] }}</div>
      <p :style="{ fontSize: u(19), fontWeight: 900, lineHeight: 1.4, marginTop: u(2) }" data-testid="event-prompt">「{{ view.prompt }}」</p>
    </div>

    <div class="absolute flex flex-col items-center" :style="{ left: u(16), right: u(16), bottom: u(110), gap: u(14) }">
      <div class="flex w-full items-center justify-between text-stage-text" :style="{ fontWeight: 700, gap: u(8) }">
        <span :style="{ fontSize: u(16) }" data-testid="event-instruction" :data-ready="view.ready || undefined">{{ view.ready ? text.event.ready : text.event.prompt }}</span>
        <span class="flex items-center" :style="{ gap: u(8), fontSize: u(15) }">
          <svg :width="u(34)" :height="u(34)" viewBox="0 0 36 36" aria-hidden="true">
            <circle cx="18" cy="18" r="15" fill="none" stroke="color-mix(in srgb, var(--stage-text) 30%, transparent)" stroke-width="5" />
            <circle
              cx="18"
              cy="18"
              r="15"
              fill="none"
              :stroke="view.left < 1 ? 'var(--office-alert)' : 'var(--office-amber)'"
              stroke-width="5"
              stroke-linecap="round"
              transform="rotate(-90 18 18)"
              :stroke-dasharray="`${(RING * view.left) / EVENT.limitSeconds} ${RING}`"
            />
          </svg>
          <span class="tabular-nums" data-testid="event-timer">{{ fmt(text.event.timer, { seconds: formatDecimal(view.left, game.locale) }) }}</span>
        </span>
      </div>
      <ol class="flex" :style="{ gap: u(14), opacity: view.ready ? 0.55 : 1, transition: 'opacity 0.2s' }">
        <li
          v-for="(dir, index) in view.arrows"
          :key="props.miss?.index === index ? `${index}-${props.miss.id}` : index"
          role="img"
          :class="props.miss?.index === index && index === view.progress ? 'oe-miss' : ''"
          :aria-label="fmt(text.event.stepAria, { n: index + 1, dir: dirName(dir) })"
          :data-testid="`event-arrow-${index}`"
          :data-dir="dir"
          :data-state="index < view.progress ? 'done' : index === view.progress ? 'current' : 'todo'"
          class="flex items-center justify-center"
          :style="{
            width: u(64),
            height: u(64),
            minWidth: '56px',
            minHeight: '56px',
            borderRadius: u(18),
            border: `${u(3)} solid ${index < view.progress ? 'var(--stage-on)' : index === view.progress ? 'var(--office-orange)' : 'var(--office-ink)'}`,
            background: index < view.progress ? 'color-mix(in srgb, var(--stage-on) 25%, var(--stage-text))' : 'var(--stage-text)',
            transform: index === view.progress ? 'scale(1.08)' : 'none',
            transition: 'transform 0.12s, background 0.12s',
            boxShadow: `0 ${u(4)} 0 color-mix(in srgb, var(--palette-black) 25%, transparent)`,
          }"
        >
          <svg :width="u(34)" :height="u(34)" viewBox="0 0 24 24" fill="none" stroke="var(--office-ink)" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path :d="PATHS[dir]" />
          </svg>
        </li>
      </ol>
    </div>
  </div>
</template>
