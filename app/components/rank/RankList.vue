<script setup lang="ts">
import type { Nick } from "@/lib/account/nick/nick";
import { nickParts } from "@/lib/account/nick/nick";
import type { Locale } from "@/lib/i18n/locales";

export type RankListRow = { rank: number; nick: Nick; guest: boolean; achievedAt: string; color: number; score: number };

/**
 * 全站排行的名次列表：名次（前三名是金銀銅）、頭像字、暱稱（訪客有標籤）、多久以前、成績。
 * 成績欄由 value 插槽決定（分數、公尺、分數＋時間…）。
 */
const { locale } = defineProps<{
  rows: RankListRow[];
  locale: Locale;
  /** 頭像底色（CSS 顏色，依 row.color 取用） */
  colors: readonly string[];
  guestLabel: string;
  listLabel: string;
  ago: (iso: string) => string;
}>();

const initial = (nick: Nick) => Array.from(nickParts(nick, locale).name)[0] ?? "?";
const medal = ["bg-[var(--medal-1)] text-[var(--on-medal)] shadow-[inset_0_-3px_0_var(--medal-1-edge)]", "bg-[var(--medal-2)] text-[var(--on-medal)] shadow-[inset_0_-3px_0_var(--medal-2-edge)]", "bg-[var(--medal-3)] text-[var(--on-medal)] shadow-[inset_0_-3px_0_var(--medal-3-edge)]"];
</script>

<template>
  <ol :aria-label="listLabel" data-testid="rank-rows">
    <li
      v-for="(row, index) in rows"
      :key="row.rank"
      data-testid="rank-row"
      :data-guest="row.guest"
      class="grid min-h-13 grid-cols-[34px_34px_minmax(0,1fr)_auto] items-center gap-2.5 border-b border-line-soft px-1 py-1.5"
    >
      <span :class="`grid size-[30px] place-items-center rounded-full text-sm font-black tabular-nums ${medal[index] ?? 'text-dim'}`">{{ row.rank }}</span>
      <span aria-hidden="true" class="grid size-8 place-items-center rounded-full text-sm font-black text-on-action" :style="{ background: colors[row.color % colors.length] }">
        {{ initial(row.nick) }}
      </span>
      <span class="flex min-w-0 flex-col">
        <span class="flex min-w-0 flex-wrap items-center gap-1.5 text-sm">
          <NickName :nick="row.nick" :locale="locale" class="truncate font-extrabold" number-class="text-caption font-normal text-dim" />
          <GuestBadge v-if="row.guest">{{ guestLabel }}</GuestBadge>
        </span>
        <span class="text-micro text-dim">{{ ago(row.achievedAt) }}</span>
      </span>
      <span class="text-right text-base font-black tabular-nums"><slot name="value" :row="row" /></span>
    </li>
  </ol>
</template>
