<script setup lang="ts">
import { FLAGS } from "@/lib/flags";
import { t } from "@/lib/i18n/zh-TW";

/** 帳號設定：只有改暱稱（登出、刪除帳號在我的紀錄頁）。登入功能關閉時這一頁不存在。 */
definePageMeta({ validate: () => FLAGS.login });
usePageMeta({ title: "帳號設定", description: "修改在排行榜和成績圖上顯示的暱稱。", noindex: true });
</script>

<template>
  <Container class="pb-7 pt-[18px] md:pb-10 md:pt-[26px]">
    <NuxtLink to="/me" class="inline-flex min-h-11 items-center gap-1 font-extrabold text-hl">
      <Icon name="left" :size="18" />
      我的紀錄
    </NuxtLink>
    <h1 class="mb-3.5 mt-1 text-[30px] font-black">帳號設定</h1>
    <NickSettings :labels="t.account" />
  </Container>
</template>
