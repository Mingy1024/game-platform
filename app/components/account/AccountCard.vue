<script setup lang="ts">
import { detectInAppBrowser } from "@/lib/account/in-app-browser";
import type { Dictionary } from "@/lib/i18n/dictionaries";

/** 我的紀錄頁最上面的帳號卡 */
defineProps<{ labels: Dictionary["account"] }>();
const me = useMe();
const inApp = useClientValue(() => detectInAppBrowser(navigator.userAgent));
const card = "mt-5 flex flex-wrap items-center gap-x-6 gap-y-4 rounded-[20px] border border-line bg-card p-4 md:px-[22px] md:py-5";
</script>

<template>
  <div v-if="me.status === 'loading'" aria-hidden="true" :class="`${card} skeleton min-h-[118px]`" />

  <section v-else-if="me.status === 'loggedIn'" aria-labelledby="account-title" :class="card" data-testid="me-account">
    <div class="flex min-w-0 flex-[999_1_15rem] flex-col">
      <h2 id="account-title" class="text-sm font-bold text-dim">{{ labels.nickLabel }}</h2>
      <p class="my-0.5 text-[22px] font-black">
        <NickName :nick="me.nick" locale="zh-TW" number-class="text-lg font-bold text-dim" />
      </p>
      <p class="flex items-center gap-1.5 text-sm font-bold text-ok">
        <Icon name="checkCircle" :size="18" />
        已用 Google 登入，只存帳號代碼
      </p>
    </div>
    <AppButton to="/me/settings" variant="outline">
      <Icon name="edit" :size="18" />
      {{ labels.changeNick }}
    </AppButton>
  </section>

  <!-- 排行榜的訪客（精準停車設計稿第 35 張，T12） -->
  <section
    v-else-if="me.status === 'loggedOut' && me.guest"
    aria-labelledby="account-title"
    :class="card"
    data-testid="me-account"
    data-guest="true"
  >
    <div class="flex min-w-0 flex-[999_1_15rem] flex-col">
      <h2 id="account-title" class="text-sm font-bold text-dim">{{ labels.nickLabel }}</h2>
      <p class="my-0.5 flex flex-wrap items-center gap-2 text-[22px] font-black">
        <NickName :nick="me.guest.nick" locale="zh-TW" number-class="text-lg font-bold text-dim" />
        <span data-testid="guest-badge" class="inline-flex h-5 items-center rounded-full border border-dim px-2 text-[11px] font-extrabold leading-none text-dim">訪客</span>
      </p>
      <p class="text-caption leading-relaxed text-dim">
        訪客的紀錄 90 天沒玩會自動刪除。用 Google 登入，紀錄會併進帳號、永久保留。{{ labels.privacyNote }}<NuxtLink to="/privacy" class="text-hl underline underline-offset-2">{{ labels.privacyLink }}</NuxtLink>
      </p>
    </div>
    <InAppNotice v-if="inApp === 'other'" :labels="labels" />
    <LoginButton v-else :labels="labels" />
  </section>

  <section v-else aria-labelledby="account-title" :class="card" data-testid="me-account">
    <div class="min-w-0 flex-[999_1_15rem]">
      <h2 id="account-title" class="text-lg font-black">還沒登入</h2>
      <p class="mt-1 text-caption leading-relaxed text-dim">
        下面的紀錄只存在這台裝置的瀏覽器，清除瀏覽器資料就會消失。用 Google 登入，之後就能保留在帳號裡。{{ labels.privacyNote }}<NuxtLink to="/privacy" class="text-hl underline underline-offset-2">{{ labels.privacyLink }}</NuxtLink>
      </p>
    </div>
    <InAppNotice v-if="inApp === 'other'" :labels="labels" />
    <LoginButton v-else :labels="labels" />
  </section>
</template>
