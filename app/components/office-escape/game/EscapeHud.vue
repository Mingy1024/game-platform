<script setup lang="ts">
import { u, useGame } from "~/games/office-escape/shared";
import { CHASE, CLOCK, SEGMENT_COUNT, TICKS_PER_SECOND } from "@/lib/games/office-escape/config";
import { LAYOUT } from "@/lib/games/office-escape/route";
import { clockText, secondsToFast } from "@/lib/games/office-escape/scoring";
import { fmt, formatNumber } from "@/lib/i18n/format";

export type Popup = { id: number; text: string; tone: "good" | "bad" | "info" };

/**
 * 奔跑中的儀表：段落、分數、時鐘與「秒速 ×2.0」倒數、主管距離條、道具、連段、提示。每一格畫面都會更新。
 * 撞到東西時主管距離條往下掉並閃紅；距離低於 35 畫面邊緣泛紅（F2、F4、設計稿 G1／G6）。
 */
const props = defineProps<{ popups: Popup[]; labels: { pause: string; mute: string; unmute: string; muteMusic: string; unmuteMusic: string } }>();
defineEmits<{ pause: [] }>();
const game = useGame();
const text = computed(() => game.value.text);
// 主管距離掉下去的那一刻閃紅（每次被追近換一個 key 重播動畫）
const hitId = ref(0);
watch(
  () => game.value.snapshot.value.chase,
  (now, before) => {
    if (before !== undefined && now < before - 0.5) hitId.value += 1;
  },
);
const view = computed(() => {
  const { snapshot, locale } = game.value;
  const s = snapshot.value;
  const left = secondsToFast(s.tick);
  const sec = Math.ceil(left);
  const chase = Math.round(s.chase);
  return {
    segment: s.segment,
    clock: clockText(s.tick),
    // 剛好 60.0 秒仍算秒速下班（C6），倒數歸零的那一刻還顯示 ×2.0
    fast: s.tick <= CLOCK.fastUntil * TICKS_PER_SECOND,
    ratio: Math.max(0, Math.min(1, left / CLOCK.fastUntil)),
    left: `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`,
    urgent: left > 0 && left <= 10,
    chase,
    chaseColor: chase < CHASE.warnBelow ? "var(--office-alert)" : chase < 65 ? "var(--office-amber)" : "var(--stage-on)",
    danger: chase < CHASE.warnBelow && s.phase === "running",
    score: formatNumber(s.score, locale),
    streak: s.streak > 1 ? 1 + Math.min(0.5, (s.streak - 1) * 0.1) : 0,
    coffee: s.coffee,
    headphones: s.headphones,
    dnd: s.dnd,
    // 前方 2 秒內有障礙的線：在畫面上緣先提示（F2）；低空障礙每條擋住的線都提示。
    // 搭電梯轉場中不提示（會蓋住電梯的樓層燈，也還看不到大廳）
    warnings: s.ride !== null ? [] : [...new Set(LAYOUT.obstacles.filter((o) => o.segment === s.segment && o.z > s.z && o.z <= s.z + s.speed * 2).flatMap((o) => o.lanes))],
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
        <div class="text-[var(--office-ink)]" :style="{ border: `${u(2)} solid var(--office-ink)`, borderRadius: u(12), padding: `${u(2)} ${u(6)} ${u(4)}`, textAlign: 'center' }">
          <div class="tabular-nums" :aria-label="text.hud.clock" :style="{ fontSize: u(28), fontWeight: 900, lineHeight: 1.1, whiteSpace: 'nowrap' }" data-testid="hud-clock">
            {{ view.clock }}
          </div>
        </div>
      </div>
      <div v-if="view.fast" class="flex items-center text-stage-text" :style="{ gap: u(6), fontSize: u(12), fontWeight: 700 }" data-testid="hud-fast">
        <span class="whitespace-nowrap">{{ text.hud.call }}</span>
        <div :style="{ flex: 1, height: u(10), borderRadius: u(5), background: 'color-mix(in srgb, var(--stage-text) 35%, transparent)', overflow: 'hidden' }">
          <div :style="{ width: `${view.ratio * 100}%`, height: '100%', background: view.urgent ? 'var(--office-alert)' : 'var(--office-amber)' }" />
        </div>
        <span class="tabular-nums" data-testid="hud-call">{{ view.left }}</span>
      </div>
      <span v-else class="text-center text-stage-text" :style="{ fontSize: u(12), fontWeight: 700 }" data-testid="hud-ontime">{{ text.hud.ontime }}</span>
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

    <!-- 主管距離低於 35：畫面邊緣泛紅 -->
    <div v-if="view.danger" class="oe-danger absolute inset-0" data-testid="hud-danger" />
    <!-- 主管距離條（設計稿 G1） -->
    <div
      :key="`chase-${hitId}`"
      role="meter"
      aria-valuemin="0"
      aria-valuemax="100"
      :aria-valuenow="view.chase"
      :aria-label="fmt(text.hud.chaseAria, { value: view.chase })"
      data-testid="hud-chase"
      :data-value="view.chase"
      class="absolute flex items-center text-stage-text"
      :class="hitId > 0 ? 'oe-chase-hit' : ''"
      :style="{
        left: u(12),
        right: u(12),
        bottom: u(58),
        gap: u(8),
        padding: `${u(6)} ${u(10)}`,
        borderRadius: u(16),
        background: view.danger ? 'color-mix(in srgb, var(--office-alert) 80%, transparent)' : 'color-mix(in srgb, var(--stage-chip-base) 78%, transparent)',
        fontSize: u(13),
        fontWeight: 700,
      }"
    >
      <svg :width="u(22)" :height="u(22)" viewBox="0 0 24 24" aria-hidden="true" :style="{ flex: 'none' }">
        <circle cx="12" cy="10" r="7" fill="var(--office-skin)" stroke="var(--office-ink)" stroke-width="2" />
        <path d="M7 9h4M13 9h4M9 14h6" stroke="var(--office-ink)" stroke-width="2" />
      </svg>
      <span class="whitespace-nowrap">{{ text.hud.chase }}</span>
      <div class="relative" :style="{ flex: 1, height: u(12), borderRadius: u(6), background: 'color-mix(in srgb, var(--stage-text) 25%, transparent)' }">
        <div class="absolute inset-y-0 left-0" :style="{ width: `${view.chase}%`, borderRadius: u(6), background: view.chaseColor, transition: 'width 0.25s' }" />
        <div
          class="absolute"
          :style="{ left: `calc(${view.chase}% - ${u(9)})`, top: u(-5), width: u(18), height: u(22), borderRadius: u(6), background: 'var(--stage-text)', border: `${u(2)} solid var(--office-ink)`, transition: 'left 0.25s' }"
        />
      </div>
      <span class="tabular-nums text-right" :style="{ minWidth: u(26) }">{{ view.chase }}</span>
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
