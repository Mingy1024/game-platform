<script setup lang="ts">
import type { Dictionary } from "@/lib/i18n/dictionaries";

/** 帳號設定頁（只有繁體中文）：只有改暱稱 */
defineProps<{ labels: Dictionary["account"] }>();
const me = useMe();
</script>

<template>
  <div v-if="me.status === 'loading'" aria-hidden="true" class="skeleton min-h-[420px] max-w-[560px]" />
  <section
    v-else-if="me.status !== 'loggedIn'"
    class="max-w-[560px] rounded-2xl border border-line bg-card p-4 md:rounded-[18px] md:p-5"
    data-testid="settings-logged-out"
  >
    <p class="mb-3 font-extrabold">用 Google 登入才能自訂暱稱</p>
    <LoginButton :labels="labels" />
  </section>
  <template v-else>
    <p class="mb-4 flex items-center gap-1.5 text-sm font-bold text-ok">
      <Icon name="checkCircle" :size="18" />
      已用 Google 登入，只存帳號代碼
    </p>
    <NickForm :current="me.nick" :next-at="me.nickNextAt" />
  </template>
</template>
