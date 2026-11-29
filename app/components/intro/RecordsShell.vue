<script setup lang="ts">
import type { Dictionary } from "@/lib/i18n/dictionaries";
import type { Locale } from "@/lib/i18n/locales";

/**
 * 介紹頁的「我的紀錄」卡。排行榜與登入開關都打開時，上方是「我的紀錄／全站排行」兩個頁籤。
 * - 預設插槽：這款遊戲的紀錄（數據格或表格）
 * - rank 插槽：全站排行面板
 * 登入開關打開時，紀錄下方是帳號區塊（RecordsAccount）；沒打開時是「只存在這台裝置」的說明。
 */
defineProps<{
  locale: Locale;
  accountLabels: Dictionary["account"];
  records: { tabMine: string; tabRank: string; deviceNote: string; deviceOnly: string; loginHint: string; rankHint: string; rankLoginHint: string };
}>();
const rankFlag = useFlag("leaderboard");
const showLogin = useFlag("login");
// 排行榜要有帳號系統（訪客、名次 API 都在登入功能底下）
const showRank = computed(() => rankFlag.value && showLogin.value);
const tab = ref<"mine" | "rank">("mine");
const tabClass = (active: boolean) =>
  `flex min-h-12 flex-1 cursor-pointer items-center justify-center px-2 ${
    active ? "font-black text-hl shadow-[inset_0_-3px_0_var(--hl)]" : "font-bold text-dim hover:text-ink"
  }`;
</script>

<template>
  <section aria-labelledby="records-title" data-testid="records-card" class="rounded-2xl border border-line bg-card p-4 md:rounded-[18px] md:p-5">
    <div v-if="showRank" role="tablist" class="-mx-1 -mt-1 mb-3.5 flex border-b border-line">
      <button id="records-title" type="button" role="tab" :aria-selected="tab === 'mine'" :class="tabClass(tab === 'mine')" @click="tab = 'mine'">
        {{ records.tabMine }}
      </button>
      <button type="button" role="tab" :aria-selected="tab === 'rank'" data-testid="rank-tab" :class="tabClass(tab === 'rank')" @click="tab = 'rank'">
        {{ records.tabRank }}
      </button>
    </div>
    <h2 v-else id="records-title" class="mb-3 text-xl font-black">{{ records.tabMine }}</h2>

    <template v-if="tab === 'mine' || !showRank">
      <slot />
      <RecordsAccount v-if="showLogin" :locale="locale" :labels="accountLabels" :records="records" />
      <p v-else class="mt-3 text-sm text-dim">{{ records.deviceNote }}</p>
    </template>
    <slot v-else name="rank" />
  </section>
</template>
