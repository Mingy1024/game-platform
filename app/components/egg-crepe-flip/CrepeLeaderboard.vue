<script setup lang="ts">
import type { RankListRow } from "../rank/RankList.vue";
import { useExperience } from "~/games/egg-crepe-flip/shared";
import type { InputKind } from "@/lib/games/egg-crepe-flip/config";
import { readConsent, subscribeConsent } from "@/lib/account/leaderboard-consent";
import { refreshMe } from "@/lib/account/me-store";
import { nickText, type Nick } from "@/lib/account/nick/nick";
import { joinLeaderboard } from "@/lib/games/egg-crepe-flip/account-sync";
import { AVATAR_COLORS, periodOf, TOP_PREVIEW, type MineResponse, type Scope, type TopResponse, SCOPES } from "@/lib/games/egg-crepe-flip/leaderboard";
import { fetchMine, fetchTop, localBest } from "@/lib/games/egg-crepe-flip/leaderboard-client";
import { fmt, formatNumber } from "@/lib/i18n/format";

/**
 * 「我的紀錄」卡的第二個分頁「全站排行」（T1–T6、T13）。
 * 兩張榜：本週（台灣時間週一 00:00 重置）、歷史最佳。前 100 名各讀一次（伺服器快取 60 秒），切回來不重讀；
 * 讀不到時顯示「再試一次」，不自動重試。每列有名次、頭像字、暱稱、訪客標籤、總分、份數、操作方式圖示（T3）。
 * 最下面「你的名次」每次現算：身分換了、紀錄更新（剛同步完）時重讀。
 */
const { text: game, locale, dict } = useExperience();
type CrepeRow = RankListRow & { dishes: number; input: InputKind };
/** 名次列、狀態文字等和精準停車共用同一組翻譯；榜名與「還沒有成績」之類跟遊戲有關的文字用這款自己的 */
const base = dict.preciseStop;
const text = { rank: { ...base.rank, ...game.rank }, records: { ...base.records, ...game.records } };
const me = useMe();
const records = useCrepeRecords();
const consent = useExternalStore(subscribeConsent, readConsent, null);

const scope = ref<Scope>("week");
const scopes = SCOPES.map((id) => ({ id, label: game.rank[id] }));
const tops = ref<Partial<Record<Scope, TopResponse | "error" | "loading">>>({});
const expanded = ref(false);
const mine = ref<MineResponse | "loading" | null>("loading");

async function loadTop(target: Scope) {
  tops.value = { ...tops.value, [target]: "loading" };
  const result = await fetchTop(target);
  tops.value = { ...tops.value, [target]: result ?? "error" };
  // 反過來：名次比前 100 名舊就重讀名次
  const own = mine.value;
  if (result && target === scope.value && own && typeof own === "object" && own.period < result.period) void loadMine();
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
  // 跨過週一後才重讀名次（例如另一分頁剛同步成績）：前 100 名也換成這一週的，不會一張上週的榜配本週的名次（Codex 審查第 2 輪）
  if (outdated(scope.value)) {
    expanded.value = false;
    void loadTop(scope.value);
  }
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
  // 兩支請求剛好分在週界兩邊：前 100 名比名次舊就重讀前 100 名（Codex 審查第 3 輪）
  const current = tops.value[scope.value];
  if (result && typeof current === "object" && current.period < result.period) void loadTop(scope.value);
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

const updatedText = computed(() => {
  const value = top.value;
  if (!value || typeof value === "string") return "";
  return fmt(game.rank.updated, { count: formatNumber(value.total, locale) });
});

const number = (value: number) => formatNumber(value, locale);
const valueText = (value: number) => number(value);
const dishesText = (count: number | null) => (count === null ? "" : fmt(game.rank.dishes, { count: number(count) }));
/** 操作方式的圖示（T3）：甩手機、按住、電腦 */
const INPUT_ICONS = { motion: "device", hold: "touch", desktop: "keyboard" } as const;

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
  const best = game.rank.best;
  const none = game.rank.none;
  if (result === "loading") return { kind: "loading" as const, who };
  if (result === null) {
    // 讀不到名次：只顯示自己的最佳分（T7）
    const local = localBest(records.value);
    return local === null
      ? { kind: "none" as const, who, note: none }
      : { kind: "ranked" as const, who, rank: null, score: local.score, dishes: local.dishes as number | null, note: fmt(best, { score: valueText(local.score) }) };
  }
  if (result.rank === null || result.score === null) return { kind: "none" as const, who, note: none };
  return {
    kind: "ranked" as const,
    who,
    rank: result.rank,
    score: result.score,
    dishes: result.dishes,
    note: result.toTop100 !== null ? fmt(game.rank.toTop, { points: number(result.toTop100) }) : fmt(best, { score: valueText(result.score) }),
  };
});
/** 「你的名次」那一列的暱稱（還沒有身分時是 null） */
const myWho = computed(() => ("who" in myRow.value ? myRow.value.who : null));
</script>

<template>
  <div data-testid="leaderboard">
    <RankScopes v-model="scope" :scopes="scopes" :label="game.rank.scopesLabel" :updated="updatedText" />
    <p v-if="scope === 'week'" class="-mt-1.5 mb-2.5 text-micro text-dim" data-testid="rank-week-note">{{ game.rank.weekNote }}</p>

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
        <template #value="{ row }">
          {{ valueText(row.score) }}
          <small class="flex items-center justify-end gap-1 text-micro font-bold text-dim" data-testid="rank-dishes">
            <span role="img" :aria-label="game.rank.inputs[(row as CrepeRow).input]" :title="game.rank.inputs[(row as CrepeRow).input]" :data-input="(row as CrepeRow).input" class="inline-flex"><Icon :name="INPUT_ICONS[(row as CrepeRow).input]" :size="12" /></span>
            {{ dishesText((row as CrepeRow).dishes) }}
          </small>
        </template>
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
      <template #value>
        {{ myRow.kind === "ranked" ? valueText(myRow.score) : "" }}
        <small v-if="myRow.kind === 'ranked'" class="block text-micro font-bold text-dim">{{ dishesText(myRow.dishes) }}</small>
      </template>
      <template #login><LoginButton :labels="dict.account" /></template>
    </MyRankRow>
  </div>
</template>
