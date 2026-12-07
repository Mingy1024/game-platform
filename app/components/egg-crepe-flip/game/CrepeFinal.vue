<script setup lang="ts">
import { u, useGame } from "~/games/egg-crepe-flip/shared";
import { readConsent, subscribeConsent } from "@/lib/account/leaderboard-consent";
import { FLAGS } from "@/lib/flags";
import { declineLeaderboard, joinLeaderboard } from "@/lib/games/egg-crepe-flip/account-sync";
import { ANIM } from "@/lib/games/egg-crepe-flip/config";
import type { SaveOutcome } from "@/lib/games/egg-crepe-flip/records";
import type { Dictionary } from "@/lib/i18n/dictionaries";
import { fmt, formatNumber } from "@/lib/i18n/format";

/**
 * 結算「打烊囉」（F10、G10）：畫面暗下 0.3 秒，總分從 0 數到最終值 0.8 秒；
 * 份數、完美份數、最長連續、新紀錄標記、本週名次（讀得到時）；登入提示與歐盟上榜詢問；
 * 「分享成績」「再煎一輪」「回介紹頁」。一份都沒有判定（0 份）時不能分享。
 */
const props = defineProps<{ outcome: SaveOutcome | null; base: Dictionary["preciseStop"]; account: Dictionary["account"]; weekRank: number | null }>();
const emit = defineEmits<{ share: []; again: []; back: []; joined: [] }>();
/** 按「上榜」：同步之後結算與成績圖要補上本週名次（Codex 審查第 3 輪） */
function join() {
  joinLeaderboard();
  emit("joined");
}
const game = useGame();
const text = computed(() => game.value.text);
const locale = computed(() => game.value.locale);
const result = computed(() => game.value.snapshot.value.result!);
const number = (value: number) => formatNumber(value, locale.value);
const canShare = computed(() => result.value.dishes > 0);

const me = useMe();
const consent = useExternalStore(subscribeConsent, readConsent, null);
const askConsent = computed(
  () => result.value.score > 0 && FLAGS.login && FLAGS.leaderboard && me.value.status === "loggedOut" && !me.value.guest && me.value.consentRequired && consent.value === null,
);
const loginHint = computed(() => FLAGS.login && me.value.status === "loggedOut" && !askConsent.value);

const note = computed(() => {
  const o = props.outcome;
  const r = result.value;
  if (!o || r.score <= 0) return null;
  const t = text.value.final;
  const previous = o.previous.best;
  if (o.newBest) return { record: true, text: `${t.newRecord} ${previous === null ? t.firstRecord : fmt(t.recordChange, { from: number(previous.score), to: number(r.score) })}` };
  return { record: false, text: fmt(t.best, { score: number(o.records.best?.score ?? 0) }) };
});

const stats = computed(() => {
  const r = result.value;
  const t = text.value.final;
  return [
    { key: "dishes", label: t.dishes, value: number(r.dishes) },
    { key: "perfects", label: t.perfects, value: number(r.perfects) },
    { key: "streak", label: t.streak, value: number(r.longestStreak) },
  ];
});
const primary = { minHeight: `max(44px, ${u(52)})`, borderRadius: u(16), fontSize: u(17), fontWeight: 900 };
const secondary = { ...primary, background: "var(--crepe-porcelain-rim)", color: "var(--crepe-ink)" };
const dim = { animationDuration: `${ANIM.endDimSeconds}s` };
</script>

<template>
  <div data-ui data-testid="final-panel" class="ecf-final absolute inset-0 flex flex-col justify-end overflow-y-auto" :style="{ background: 'color-mix(in srgb, var(--crepe-wood) 70%, transparent)', padding: u(16), ...dim }">
    <div class="flex flex-col" :style="{ borderRadius: u(24), background: 'var(--crepe-paper)', color: 'var(--crepe-ink)', padding: u(20), gap: u(12), boxShadow: '0 18px 50px color-mix(in srgb, var(--crepe-shadow) 35%, transparent)' }">
      <div class="flex items-center justify-between" :style="{ gap: u(8) }">
        <h2 :style="{ fontSize: u(26), fontWeight: 900 }">{{ text.final.title }}</h2>
        <div class="flex shrink-0" :style="{ gap: u(6) }"><CrepeSoundButtons :labels="base.stage" light /></div>
      </div>

      <p class="flex items-baseline" :style="{ gap: u(10), fontSize: u(15), fontWeight: 700, color: 'var(--crepe-sub)' }">
        {{ text.final.score }}
        <b class="ecf-num" data-testid="final-score" :data-score="result.score" :style="{ fontSize: u(52), lineHeight: 1, color: 'var(--crepe-red)' }"><CountUp :value="result.score" :locale="locale" :duration="ANIM.countUpSeconds * 1000" /></b>
      </p>

      <dl class="grid grid-cols-3" :style="{ gap: u(8) }">
        <div v-for="item in stats" :key="item.key" class="flex min-w-0 flex-col" :style="{ background: 'var(--crepe-porcelain-rim)', borderRadius: u(12), padding: `${u(8)} ${u(10)}` }">
          <dt :style="{ fontSize: u(12), color: 'var(--crepe-sub)', fontWeight: 700 }">{{ item.label }}</dt>
          <dd :data-testid="`final-${item.key}`" class="ecf-num" :style="{ fontSize: u(22) }">{{ item.value }}</dd>
        </div>
      </dl>

      <div class="flex flex-wrap" :style="{ gap: u(6) }">
        <p v-if="note" data-testid="record-note" :data-new-record="note.record" :style="{ padding: `${u(4)} ${u(12)}`, borderRadius: '999px', background: note.record ? 'var(--crepe-egg)' : 'var(--crepe-porcelain-rim)', fontSize: u(13), fontWeight: 900 }">
          {{ note.text }}
        </p>
        <p v-if="weekRank !== null" data-testid="final-week-rank" :style="{ padding: `${u(4)} ${u(12)}`, borderRadius: '999px', background: 'var(--crepe-red)', color: 'var(--crepe-paper)', fontSize: u(13), fontWeight: 900 }">
          {{ fmt(text.final.weekRank, { rank: number(weekRank) }) }}
        </p>
      </div>

      <ConsentPrompt
        v-if="askConsent"
        :labels="base.final"
        :box-style="{ borderRadius: u(14), border: `${u(2)} solid var(--crepe-egg)`, background: 'var(--crepe-cream)', padding: `${u(10)} ${u(12)}`, gap: u(6) }"
        :body-style="{ fontSize: u(13) }"
        :yes-style="{ ...primary, minHeight: `max(44px, ${u(44)})`, fontSize: u(15), background: 'var(--crepe-red)', color: 'var(--crepe-paper)' }"
        :no-style="{ ...secondary, minHeight: `max(44px, ${u(44)})`, fontSize: u(15) }"
        :title-size="u(15)"
        :gap="u(6)"
        @yes="join"
        @no="declineLeaderboard"
      />
      <div v-else-if="loginHint" data-testid="final-login" class="flex flex-wrap items-center justify-between" :style="{ gap: u(8), fontSize: u(13), color: 'var(--crepe-sub)', lineHeight: 1.4 }">
        <span>{{ text.records.rankLoginHint }}</span>
        <LoginButton :labels="account" />
      </div>

      <p v-if="outcome && !outcome.saved" data-testid="not-saved" :style="{ fontSize: u(12), color: 'var(--crepe-sub)', lineHeight: 1.4 }">{{ text.final.notSaved }}</p>

      <div class="flex flex-col" :style="{ gap: u(10) }">
        <button v-if="canShare" type="button" data-testid="share-button" class="ecf-btn flex items-center justify-center" :style="{ ...primary, gap: u(8) }" @click="$emit('share')">
          <Icon name="share" :size="20" />
          {{ text.final.share }}
        </button>
        <div class="flex" :style="{ gap: u(10) }">
          <button type="button" data-testid="again-button" class="flex-1 cursor-pointer" :class="canShare ? '' : 'ecf-btn'" :style="canShare ? secondary : primary" @click="$emit('again')">{{ text.final.again }}</button>
          <button type="button" data-testid="back-to-intro-button" class="flex-1 cursor-pointer" :style="secondary" @click="$emit('back')">{{ text.final.back }}</button>
        </div>
      </div>
    </div>
  </div>
</template>
