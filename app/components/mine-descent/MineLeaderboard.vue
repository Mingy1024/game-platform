<script setup lang="ts">
import { useExperience } from "~/games/mine-descent/shared";
import { readConsent, subscribeConsent } from "@/lib/account/leaderboard-consent";
import { refreshMe } from "@/lib/account/me-store";
import { nickText, type Nick } from "@/lib/account/nick/nick";
import { joinLeaderboard } from "@/lib/games/mine-descent/account-sync";
import { AVATAR_COLORS, periodOf, TOP_PREVIEW, type MineResponse, type Scope, type TopResponse } from "@/lib/games/mine-descent/leaderboard";
import { fetchMine, fetchTop, localBest } from "@/lib/games/mine-descent/leaderboard-client";
import { fmt, formatNumber } from "@/lib/i18n/format";

/**
 * 「我的紀錄」卡的第二個分頁「全站排行」（T1–T7、T12）。
 * 礦坑大逃亡的兩張榜（最深、最高分）各自讀一次前 100 名（伺服器快取 60 秒），切回來不重讀；讀不到時顯示「再試一次」，不自動重試。
 * 兩張榜都是歷史最佳，沒有換日換週的問題（期間一律是空字串）。
 * 最下面「你的名次」每次現算：切榜、身分換了、紀錄更新（剛同步完）時重讀。
 */
const { text: game, locale, dict } = useExperience();
/** 名次列、狀態文字等和精準停車共用同一組翻譯；榜名與「還沒有成績」之類跟遊戲有關的文字用這款自己的 */
const base = dict.preciseStop;
const text = { rank: { ...base.rank, ...game.rank }, records: { ...base.records, ...game.records } };
const me = useMe();
const records = useMineRecords();
const consent = useExternalStore(subscribeConsent, readConsent, null);

const scope = ref<Scope>("depth");
const tops = ref<Partial<Record<Scope, TopResponse | "error" | "loading">>>({});
const expanded = ref(false);
const mine = ref<MineResponse | "loading" | null>("loading");

async function loadTop(target: Scope) {
  tops.value = { ...tops.value, [target]: "loading" };
  const result = await fetchTop(target);
  tops.value = { ...tops.value, [target]: result ?? "error" };
}

const top = computed(() => tops.value[scope.value]);
const rows = computed(() => {
  const value = top.value;
  if (!value || typeof value === "string") return [];
  return expanded.value ? value.rows : value.rows.slice(0, TOP_PREVIEW);
});

/** 目前的身分（Google 帳號或訪客）；都沒有是 null */
const identity = computed<{ id: string; nick: Nick; guest: boolean } | null>(() => {
  const value = me.value;
  if (value.status === "loggedIn") return { id: value.playerId, nick: value.nick, guest: false };
  if (value.status === "loggedOut" && value.guest) return { id: value.guest.playerId, nick: value.guest.nick, guest: true };
  return null;
});

let mineTicket = 0;
async function loadMine() {
  const who = identity.value;
  const ticket = ++mineTicket;
  if (!who) return;
  mine.value = "loading";
  const result = await fetchMine(scope.value, who.id);
  if (ticket !== mineTicket) return;
  if (result === "mismatch") {
    // 另一個分頁換了身分：重新讀登入狀態，identity 變了會再讀一次
    mine.value = null;
    void refreshMe({ keepOnError: true });
    return;
  }
  mine.value = result;
}

/** 讀過的前 100 名已經不是現在的期間（跨過午夜、換週） */
const outdated = (value: Scope) => {
  const current = tops.value[value];
  return typeof current === "object" && current.period !== periodOf(value, Date.now());
};

function onVisible() {
  if (document.visibilityState !== "visible" || !outdated(scope.value)) return;
  expanded.value = false;
  void loadTop(scope.value);
  void loadMine();
}

onMounted(() => {
  void loadTop(scope.value);
  void loadMine();
  document.addEventListener("visibilitychange", onVisible);
});
onBeforeUnmount(() => document.removeEventListener("visibilitychange", onVisible));
watch(scope, (value) => {
  expanded.value = false;
  const current = tops.value[value];
  if (!current || current === "error" || outdated(value)) void loadTop(value);
});
watch([scope, () => identity.value?.id, records], () => void loadMine());

const scopes = computed(() => [
  { id: "depth" as const, label: game.rank.depth },
  { id: "score" as const, label: game.rank.score },
]);
const updatedText = computed(() => {
  const value = top.value;
  if (!value || typeof value === "string") return "";
  return fmt(game.rank.updated, { count: formatNumber(value.total, locale) });
});

const number = (value: number) => formatNumber(value, locale);
/** 深度榜的數值是公尺數，加上單位；分數榜不加 */
const valueText = (value: number) => (scope.value === "depth" ? `${number(value)} ${game.hud.unit}` : number(value));

function ago(iso: string) {
  const minutes = Math.max(1, Math.floor((Date.now() - new Date(iso).getTime()) / 60_000));
  if (minutes < 60) return fmt(text.rank.minutesAgo, { count: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return fmt(text.rank.hoursAgo, { count: hours });
  return fmt(text.rank.daysAgo, { count: Math.floor(hours / 24) });
}


/** 「你的名次」那一列要顯示哪一種（第 33 張的五種狀態，加上讀取中、讀不到名次） */
const myRow = computed(() => {
  const who = identity.value;
  const value = me.value;
  if (!who) {
    if (value.status !== "loggedOut") return { kind: "hidden" as const };
    if (value.consentRequired && consent.value === "no") return { kind: "declined" as const };
    return { kind: "join" as const };
  }
  const result = mine.value;
  const best = scope.value === "depth" ? game.rank.bestDepth : game.rank.bestScore;
  const none = scope.value === "depth" ? game.rank.noneDepth : game.rank.noneScore;
  if (result === "loading") return { kind: "loading" as const, who };
  if (result === null) {
    // 讀不到名次：只顯示自己的最佳分（T7）
    const score = localBest(records.value, scope.value);
    return score === null
      ? { kind: "none" as const, who, note: none }
      : { kind: "ranked" as const, who, rank: null, score, note: fmt(best, { score: valueText(score) }) };
  }
  if (result.rank === null || result.score === null) return { kind: "none" as const, who, note: none };
  return {
    kind: "ranked" as const,
    who,
    rank: result.rank,
    score: result.score,
    note: result.toTop100 !== null ? fmt(scope.value === "depth" ? game.rank.toTopDepth : game.rank.toTopScore, { points: number(result.toTop100) }) : fmt(best, { score: valueText(result.score) }),
  };
});
/** 「你的名次」那一列的暱稱（還沒有身分時是 null） */
const myWho = computed(() => ("who" in myRow.value ? myRow.value.who : null));
</script>

<template>
  <div data-testid="leaderboard">
    <RankScopes v-model="scope" :scopes="scopes" :label="text.rank.scopeLabel" :updated="updatedText" />

    <RankStatus
      v-if="!top || top === 'loading' || top === 'error' || top.rows.length === 0"
      :state="!top || top === 'loading' ? 'loading' : top === 'error' ? 'error' : 'empty'"
      :loading-label="text.rank.loading"
      :error-text="text.rank.loadError"
      :retry-text="text.rank.retry"
      :empty-text="text.rank.empty"
      @retry="loadTop(scope)"
    />

    <template v-else>
      <RankList
        :rows="rows"
        :locale="locale"
        :colors="AVATAR_COLORS"
        :guest-label="text.rank.guest"
        :list-label="fmt(text.rank.listLabel, { count: rows.length })"
        :ago="ago"
      >
        <template #value="{ row }">{{ valueText(row.score) }}</template>
      </RankList>
      <button
        v-if="!expanded && top.rows.length > TOP_PREVIEW"
        type="button"
        data-testid="rank-expand"
        :class="`mt-2.5 ${buttonClass('ghost')}`"
        @click="expanded = true"
      >
        {{ text.rank.viewTop }}
      </button>
    </template>

    <MyRankRow
      v-if="myRow.kind !== 'hidden'"
      :kind="myRow.kind"
      :rank-text="myRow.kind === 'ranked' && myRow.rank !== null ? `#${number(myRow.rank)}` : '—'"
      :name="myWho ? fmt(text.rank.you, { name: nickText(myWho.nick, locale) }) : ''"
      :guest="myWho?.guest"
      :guest-label="text.rank.guest"
      :note="myRow.kind === 'ranked' || myRow.kind === 'none' ? myRow.note : ''"
      :join-title="text.records.rankHint"
      :join-hint="text.records.rankLoginHint"
      :declined-text="text.rank.declined"
      :rejoin-text="text.rank.rejoin"
      @rejoin="joinLeaderboard"
    >
      <template #value>{{ myRow.kind === "ranked" ? valueText(myRow.score) : "" }}</template>
      <template #login><LoginButton :labels="dict.account" /></template>
    </MyRankRow>
  </div>
</template>
