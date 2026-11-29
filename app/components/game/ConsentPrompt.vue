<script setup lang="ts">
import type { Dictionary } from "@/lib/i18n/dictionaries";

type Style = Record<string, string | number>;

/**
 * 結算時詢問歐盟（EEA、英國、瑞士）訪客要不要上排行榜，四款遊戲共用。
 * 外觀跟著各遊戲：外框、說明字、兩顆按鈕的樣式由外層傳入（各遊戲的顏色變數）。
 */
defineProps<{
  labels: Dictionary["preciseStop"]["final"];
  boxStyle: Style;
  yesStyle: Style;
  noStyle: Style;
  titleSize: string;
  bodyStyle: Style;
  gap: string;
  /** 隱私權政策連結的顏色 class */
  linkClass?: string;
}>();
defineEmits<{ yes: []; no: [] }>();
</script>

<template>
  <div role="group" aria-labelledby="consent-title" data-testid="consent-prompt" class="flex flex-col" :style="{ ...boxStyle, gap }">
    <p id="consent-title" :style="{ fontSize: titleSize, fontWeight: 900 }">{{ labels.consentTitle }}</p>
    <p :style="{ lineHeight: 1.5, ...bodyStyle }">
      {{ labels.consentBody }}
      <a href="/privacy" target="_blank" rel="noopener" :class="`font-bold underline underline-offset-2 ${linkClass ?? ''}`">{{ labels.consentPrivacy }}</a>
    </p>
    <div class="flex" :style="{ gap }">
      <button type="button" data-testid="consent-yes" class="flex-1 cursor-pointer font-black" :style="yesStyle" @click="$emit('yes')">{{ labels.consentYes }}</button>
      <button type="button" data-testid="consent-no" class="flex-1 cursor-pointer font-black" :style="noStyle" @click="$emit('no')">{{ labels.consentNo }}</button>
    </div>
  </div>
</template>
