<script setup lang="ts">
import { u, useGame } from "~/games/egg-crepe-flip/shared";
import { POWER } from "@/lib/games/egg-crepe-flip/config";
import { isFail } from "@/lib/games/egg-crepe-flip/physics";
import type { Landing } from "@/lib/games/egg-crepe-flip/session";
import { fmt, formatNumber } from "@/lib/i18n/format";

/**
 * 遊戲畫面上的介面（F3–F8）：計時白瓷盤、紅色分數牌（第 N 份、總分、連續 N 份與加成）、
 * 音符鈕、喇叭鈕、暫停鈕、點單紙條、催單對話框、判定紅印章、力道弧線、第一份的提示。沒有熟度條。
 * 版位照呈現畫面（390 寬）：紙條在左、催單在右，兩者高度錯開，360 px 也不重疊（F14）。
 */
const props = defineProps<{
  labels: { pause: string; mute: string; unmute: string; muteMusic: string; unmuteMusic: string };
  hint: string | null;
  stamp: { id: number; landing: Landing; show: boolean } | null;
  pulse: number;
  reduced: boolean;
}>();
defineEmits<{ pause: [] }>();
const game = useGame();
const text = computed(() => game.value.text);
const locale = computed(() => game.value.locale);
const s = computed(() => game.value.snapshot.value);
const number = (value: number) => formatNumber(value, locale.value);

const time = computed(() => Math.ceil(s.value.timeLeft));
const low = computed(() => s.value.started && time.value <= 10);
const streak = computed(() => {
  const n = s.value.streak;
  if (n < 2) return "";
  const m = n >= 5 ? " ×1.5" : n >= 3 ? " ×1.2" : "";
  return fmt(text.value.hud.streak, { count: number(n) }) + m;
});
const order = computed(() => s.value.order);
const ticketNo = computed(() => fmt(text.value.hud.ticket, { no: String(order.value.no).padStart(2, "0") }));
const nag = computed(() => (s.value.nag === null ? null : text.value.nags[s.value.nag]));

/** 力道弧線：270° 的弧，滿弧 = 1.5（E5） */
const ARC = 160;
const charge = computed(() => (s.value.holding ? Math.min(1, s.value.charge / POWER.max) : null));

const stampText = computed(() => {
  const landing = props.stamp?.landing;
  if (!landing) return null;
  return { points: isFail(landing.verdict) ? 0 : landing.points, label: text.value.verdicts[landing.verdict] };
});
</script>

<template>
  <div class="pointer-events-none absolute inset-0" data-testid="hud">
    <!-- 上排：瓷盤、分數牌、按鈕 -->
    <div class="absolute inset-x-0 top-0 grid items-start" :style="{ gridTemplateColumns: 'auto minmax(0,1fr) auto', gap: u(10), padding: `${u(14)} ${u(14)} 0` }">
      <div
        :key="low && !reduced ? pulse : 0"
        class="ecf-plate ecf-num"
        :class="{ 'ecf-pulse': low && !reduced }"
        :data-low="low"
        data-testid="hud-time"
        role="timer"
        :aria-label="fmt(text.hud.timeAria, { time: number(time) })"
        :style="{ width: u(64), height: u(64), fontSize: u(25) }"
      >
        {{ time }}
      </div>
      <div class="ecf-score justify-self-center" data-testid="hud-score" :style="{ padding: `${u(5)} ${u(14)} ${u(7)}`, maxWidth: '100%' }">
        <small class="block font-bold" :style="{ fontSize: u(13) }" data-testid="hud-dish">{{ fmt(text.hud.dish, { count: number(s.order.no) }) }}</small>
        <b class="ecf-num block" :style="{ fontSize: u(26), lineHeight: 1.05 }" :aria-label="fmt(text.hud.scoreAria, { score: number(s.score) })" data-testid="hud-total">{{ number(s.score) }}</b>
        <span v-if="streak" class="block font-black" :style="{ marginTop: u(3), fontSize: u(13), lineHeight: 1.15, textWrap: 'balance', color: 'var(--crepe-egg)' }" data-testid="hud-streak">{{ streak }}</span>
      </div>
      <div class="pointer-events-auto flex" :style="{ gap: u(8) }">
        <CrepeSoundButtons :labels="labels" />
        <button type="button" data-ui data-testid="pause-button" :aria-label="labels.pause" class="ecf-icon-btn" :style="{ width: u(44), height: u(44), minWidth: '44px', minHeight: '44px' }" @click="$emit('pause')">
          <Icon name="pause" :size="20" />
        </button>
      </div>
    </div>

    <!-- 點單紙條（D4） -->
    <div class="ecf-ticket absolute" data-testid="ticket" :data-flavor="order.flavor" :data-fire="order.fire" :style="{ left: u(14), top: u(112), width: u(150), padding: `${u(8)} ${u(12)} ${u(12)}` }">
      <small class="block" :style="{ fontSize: u(13), color: 'var(--crepe-sub)', borderBottom: '1.5px dashed var(--crepe-line)', paddingBottom: u(3), marginBottom: u(4) }" data-testid="ticket-no">{{ ticketNo }}</small>
      <b class="block" :style="{ fontSize: u(19), lineHeight: 1.25 }" data-testid="ticket-name">{{ text.flavors[order.flavor] }}</b>
      <div class="flex items-center" :style="{ gap: u(3), marginTop: u(4), fontSize: u(13), color: 'var(--crepe-sub)' }" role="img" :aria-label="fmt(text.hud.fireAria, { count: order.fire })">
        <span aria-hidden="true" :style="{ marginRight: u(2) }">{{ text.hud.fire }}</span>
        <i v-for="n in 3" :key="n" class="ecf-fire" :data-on="n <= order.fire" aria-hidden="true" />
      </div>
    </div>

    <!-- 催單對話框（D5）：右側、比紙條低一點 -->
    <p
      class="ecf-say absolute font-bold"
      data-testid="nag"
      :data-show="nag !== null"
      :aria-hidden="nag === null"
      :style="{ right: u(14), top: u(124), maxWidth: u(176), padding: `${u(8)} ${u(14)}`, fontSize: u(15), opacity: nag === null ? 0 : 1 }"
    >
      {{ nag ?? "" }}
    </p>

    <!-- 力道弧線（E5） -->
    <svg v-if="charge !== null" class="absolute" data-testid="charge" :data-charge="charge.toFixed(2)" viewBox="0 0 84 84" role="img" :aria-label="fmt(text.hud.chargeAria, { percent: Math.round(charge * 100) })" :style="{ left: '50%', top: '44%', width: u(84), height: u(84), transform: 'translate(-50%,-50%)' }">
      <circle cx="42" cy="42" r="34" fill="none" stroke="var(--crepe-wood)" stroke-opacity=".55" stroke-width="10" :stroke-dasharray="`${ARC} 400`" transform="rotate(135 42 42)" stroke-linecap="round" />
      <circle cx="42" cy="42" r="34" fill="none" stroke="var(--crepe-egg)" stroke-width="10" :stroke-dasharray="`${ARC * charge} 400`" transform="rotate(135 42 42)" stroke-linecap="round" />
    </svg>

    <!-- 判定紅印章（F6、G8） -->
    <div
      v-if="stamp && stampText"
      :key="stamp.id"
      class="ecf-stamp absolute"
      data-testid="stamp"
      :data-verdict="stamp.landing.verdict"
      :data-show="stamp.show"
      role="status"
      :style="{ left: '50%', top: '40%', minWidth: u(120), padding: `${u(6)} ${u(16)} ${u(8)}` }"
    >
      <b class="ecf-num block" :style="{ fontSize: u(40), lineHeight: 1 }" data-testid="stamp-points">{{ number(stampText.points) }}</b>
      <span class="block font-black whitespace-nowrap" :style="{ fontSize: u(18) }" data-testid="stamp-label">{{ stampText.label }}</span>
    </div>

    <!-- 第一份的提示（F5） -->
    <p v-if="hint" class="ecf-hint absolute flex items-center" data-testid="hint" :style="{ left: '50%', bottom: u(24), transform: 'translateX(-50%)', padding: `${u(10)} ${u(16)}`, borderRadius: u(12), fontSize: u(15), gap: u(8), width: 'max-content', maxWidth: `calc(100% - ${u(28)})` }">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true" :style="{ width: u(20), height: u(20), flex: 'none' }"><path d="M12 20V7M6 13l6-6 6 6" /></svg>
      <span>{{ s.holding ? text.hint.release : hint }}</span>
    </p>
  </div>
</template>
