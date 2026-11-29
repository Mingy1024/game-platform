<script setup lang="ts">
import { detectInAppBrowser } from "@/lib/account/in-app-browser";
import type { Dictionary } from "@/lib/i18n/dictionaries";
import type { Locale } from "@/lib/i18n/locales";

/**
 * 遊戲介紹頁「我的紀錄」卡下方的帳號區塊（設計稿「紀錄卡」畫板）。
 * 未登入：說明（排行榜打開時是「玩一局就會上榜」）＋登入按鈕；已登入：暱稱＋改暱稱。
 */
defineProps<{
  locale: Locale;
  labels: Dictionary["account"];
  records: { deviceOnly: string; loginHint: string; rankHint: string; rankLoginHint: string };
}>();
// 排行榜打開時，沒登入的人玩一局就會用訪客暱稱上榜（精準停車設計稿第 14.4 節，T19）
const ranked = useFlag("leaderboard");
const me = useMe();
const inApp = useClientValue(() => detectInAppBrowser(navigator.userAgent));
</script>

<template>
  <div class="mt-3.5 border-t border-line pt-3.5">
    <!-- 還不知道有沒有登入：先佔好位置，避免畫面跳動 -->
    <div v-if="me.status === 'loading'" aria-hidden="true" class="skeleton min-h-[72px]" />

    <div v-else-if="me.status === 'loggedIn'" data-testid="records-logged-in" class="flex flex-wrap items-center justify-between gap-3">
      <p class="min-w-0 flex-1">
        <span class="flex items-center gap-1.5 text-sm font-bold text-ok"><Icon name="checkCircle" :size="18" />{{ labels.loggedIn }}</span>
        <span class="text-sm text-dim">{{ labels.nickLabel }}</span>{{ " " }}<NickName :nick="me.nick" :locale="locale" class="text-[17px]" number-class="text-[15px]" />
      </p>
      <AppButton to="/me/settings" variant="outline">{{ labels.changeNick }}</AppButton>
    </div>

    <div v-else data-testid="login-hint">
      <InAppNotice v-if="inApp === 'other'" :labels="labels" />
      <div v-else class="flex flex-wrap items-center justify-between gap-3">
        <p class="min-w-[12rem] flex-1">
          <strong class="block">{{ ranked ? records.rankHint : records.deviceOnly }}</strong>
          <span class="text-sm text-dim">{{ ranked ? records.rankLoginHint : records.loginHint }}</span>
        </p>
        <LoginButton :labels="labels" />
      </div>
      <p class="mt-2.5 text-micro text-dim">
        {{ labels.privacyNote }}<NuxtLink to="/privacy" class="text-hl underline underline-offset-2">{{ labels.privacyLink }}</NuxtLink>
      </p>
    </div>
  </div>
</template>
