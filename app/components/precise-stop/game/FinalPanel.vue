<script setup lang="ts">
import { pill } from "~/games/precise-stop/labels";
import { judgementColor, u, useGame } from "~/games/precise-stop/shared";
import type { SaveOutcome } from "@/lib/games/precise-stop/records";
import { stationName } from "@/lib/games/precise-stop/stations";
import { fmt, formatError, formatNumber } from "@/lib/i18n/format";
import { readConsent, subscribeConsent } from "@/lib/account/leaderboard-consent";
import { declineLeaderboard, joinLeaderboard } from "@/lib/games/precise-stop/account-sync";
import { FLAGS } from "@/lib/flags";

/** 五站結算 */
defineProps<{ outcome: SaveOutcome | null }>();
defineEmits<{ share: []; again: []; changeMode: [] }>();
const game = useGame();
const text = computed(() => game.value.text);
const locale = computed(() => game.value.locale);
const route = computed(() => game.value.route);
const results = computed(() => game.value.snapshot.value.results);
const total = computed(() => game.value.snapshot.value.total);
const modeName = computed(() => (route.value.mode === "daily" ? text.value.modes.daily : text.value.modes.free));
const lastStop = computed(() => route.value.stops.at(-1));
const cells = `${u(96)} minmax(0, auto) minmax(0, 1fr) auto`;

/**
 * 歐盟地區（歐洲經濟區、英國、瑞士）還沒決定過、也還沒有訪客的人：分數下面問要不要上榜（設計稿第 34 張，T11）。
 * 按「上榜」建立訪客、送出這局；按「不要」收起，成績只存本機。選擇記在本機，所有分頁一致。
 */
const me = useMe();
const consent = useExternalStore(subscribeConsent, readConsent, null);
const askConsent = computed(
  () =>
    FLAGS.login &&
    FLAGS.leaderboard &&
    me.value.status === "loggedOut" &&
    !me.value.guest &&
    me.value.consentRequired &&
    consent.value === null,
);

function recordText(outcome: SaveOutcome) {
  const t = text.value;
  if (!outcome.isNewRecord) {
    return fmt(t.final.best, { mode: modeName.value, score: formatNumber(outcome.previousBest ?? total.value, locale.value) });
  }
  return `${t.final.newRecord} ${
    outcome.previousBest === null
      ? fmt(t.final.firstRecord, { mode: modeName.value })
      : fmt(t.final.recordChange, {
          mode: modeName.value,
          from: formatNumber(outcome.previousBest, locale.value),
          to: formatNumber(total.value, locale.value),
        })
  }`;
}

const errorText = (error: number) =>
  `${Math.round(Math.abs(error) * 100) === 0 ? "" : error > 0 ? "+" : "−"}${formatError(error, locale.value)}`;

const button = (background: string, shadow: string) => ({
  minHeight: u(48),
  borderRadius: u(16),
  background,
  boxShadow: `0 ${u(4)} 0 ${shadow}`,
  fontSize: u(17),
});
</script>

<template>
  <div data-testid="final-panel" data-no-brake class="absolute inset-0 flex flex-col bg-stage" :style="{ padding: `${u(16)} ${u(20)} ${u(16)}`, gap: u(10) }">
    <div class="flex items-center justify-between" :style="{ gap: u(8) }">
      <span :style="pill('var(--stage-chip)')">{{ modeName }}</span>
      <div class="flex min-w-0 items-center" :style="{ gap: u(10) }">
        <span v-if="lastStop" class="truncate" :style="{ fontSize: u(14), fontWeight: 700, color: 'var(--stage-label)' }">
          {{ fmt(text.final.terminal, { name: stationName(lastStop.station, locale).name }) }}
        </span>
        <div class="flex shrink-0" :style="{ gap: u(6) }"><SoundButtons :text="text" /></div>
      </div>
    </div>
    <div class="flex flex-col items-center" :style="{ gap: u(2) }">
      <span :style="{ fontSize: u(15), fontWeight: 700, color: 'var(--stage-label)' }">{{ text.final.total }}</span>
      <span class="tabular-nums" :style="{ fontSize: u(54), fontWeight: 900, lineHeight: 1.05 }" data-testid="final-total" :data-total="total">
        <CountUp :value="total" :locale="locale" />
      </span>
      <span
        v-if="outcome"
        data-testid="record-note"
        :data-new-record="outcome.isNewRecord"
        class="text-center"
        :style="{
          ...pill(outcome.isNewRecord ? 'var(--stage-accent)' : 'var(--stage-bar)', outcome.isNewRecord ? 'var(--on-stage-accent)' : 'var(--stage-sub)'),
          marginTop: u(4),
          whiteSpace: 'normal',
        }"
      >
        {{ recordText(outcome) }}
      </span>
    </div>
    <!-- 上榜詢問出現時先收起各站成績（設計稿第 34 張），按鈕才不會被擠出遊戲框 -->
    <ol v-if="!askConsent" :aria-label="text.final.stationsLabel" class="flex flex-col" :style="{ borderRadius: u(16), background: 'var(--stage-bar)', padding: `${u(4)} ${u(14)}` }">
      <li
        v-for="(result, index) in results"
        :key="route.stops[index]?.station"
        class="grid items-baseline tabular-nums"
        :style="{
          gridTemplateColumns: cells,
          gap: u(8),
          padding: `${u(5)} 0`,
          borderTop: index ? '1px solid var(--stage-track)' : undefined,
          fontSize: u(14),
          fontWeight: 700,
        }"
      >
        <span class="truncate">{{ stationName(route.stops[index]!.station, locale).name }}</span>
        <span :style="{ color: judgementColor[result.judgement].text }">{{ text.judgement[result.judgement] }}</span>
        <span class="truncate" style="color: var(--stage-sub)"
          >{{ errorText(result.error) }}{{ result.multiplier > 1 ? ` · ×${result.multiplier.toFixed(1)}` : ""
          }}{{ result.penalty > 0 ? ` · −${result.penalty}` : "" }}</span
        >
        <span class="text-right">{{ formatNumber(result.score, locale) }}</span>
      </li>
    </ol>
    <ConsentPrompt
      v-if="askConsent"
      :labels="text.final"
      :box-style="{ borderRadius: u(16), background: 'var(--stage-fill)', padding: u(14), color: 'var(--stage-text)' }"
      :body-style="{ fontSize: u(14), color: 'var(--stage-sub)' }"
      :yes-style="{ minHeight: u(48), borderRadius: u(14), background: 'var(--stage-primary)', color: 'var(--stage-text)', fontSize: u(16) }"
      :no-style="{ minHeight: u(48), borderRadius: u(14), background: 'var(--stage-alt)', color: 'var(--stage-text)', fontSize: u(16) }"
      :title-size="u(16)"
      :gap="u(8)"
      link-class="text-stage-accent"
      @yes="joinLeaderboard"
      @no="declineLeaderboard"
    />
    <p v-if="outcome && !outcome.saved" class="text-center" :style="{ fontSize: u(12), color: 'var(--stage-label)', lineHeight: 1.4 }" data-testid="not-saved">
      {{ text.final.notSaved }}
    </p>
    <div class="mt-auto flex flex-col" :style="{ gap: u(9) }">
      <button
        type="button"
        data-testid="share-button"
        class="flex cursor-pointer items-center justify-center font-black text-stage-text"
        :style="{ minHeight: u(52), borderRadius: u(16), background: 'var(--stage-primary)', boxShadow: `0 ${u(4)} 0 var(--stage-primary-deep)`, fontSize: u(17), gap: u(8) }"
        @click="$emit('share')"
      >
        <Icon name="share" :size="20" />
        {{ text.final.share }}
      </button>
      <div class="flex" :style="{ gap: u(10) }">
        <button type="button" data-testid="again-button" class="flex-1 cursor-pointer font-black text-stage-text" :style="button('var(--stage-alt)', 'var(--stage-alt-deep)')" @click="$emit('again')">
          {{ text.final.again }}
        </button>
        <button
          type="button"
          data-testid="change-mode-button"
          class="flex-1 cursor-pointer font-black text-stage-text"
          :style="button('var(--stage-alt)', 'var(--stage-alt-deep)')"
          @click="$emit('changeMode')"
        >
          {{ text.final.changeMode }}
        </button>
      </div>
    </div>
  </div>
</template>
