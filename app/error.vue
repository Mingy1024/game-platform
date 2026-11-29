<script setup lang="ts">
import type { NuxtError } from "#app";
import { t } from "@/lib/i18n/zh-TW";

/** 找不到頁面（404）和其他錯誤。網址對不到任何頁面時也是這一頁。 */
const props = defineProps<{ error: NuxtError }>();
const notFound = computed(() => props.error.statusCode === 404);
useHead({ title: computed(() => (notFound.value ? "找不到這個頁面" : "發生錯誤")) });

function retry() {
  window.location.reload();
}
</script>

<template>
  <NuxtLayout>
    <Container>
      <div class="mx-auto mb-2.5 mt-6 max-w-[620px] text-center md:mt-10">
        <ErrorCartridge :mark="notFound ? '?' : '!'" />
        <p class="text-[15px] font-black tracking-[.2em] text-dim tabular-nums">{{ error.statusCode }}</p>
        <template v-if="notFound">
          <h1 class="my-2 text-[26px] font-black md:text-[34px]">找不到這張卡匣</h1>
          <p class="text-dim">找不到這個頁面。網址可能打錯了，或這款遊戲已經下架。</p>
        </template>
        <template v-else>
          <h1 class="my-2 text-[26px] font-black md:text-[34px]">卡匣讀取出了點問題</h1>
          <p class="text-dim">網站出了點問題，請稍後再試一次。</p>
        </template>
        <div class="mt-[22px] flex flex-wrap justify-center gap-3">
          <template v-if="notFound">
            <AppButton to="/#games" size="lg">{{ t.actions.gamesArea }}</AppButton>
            <AppButton to="/" variant="secondary" size="lg">{{ t.actions.backHome }}</AppButton>
          </template>
          <template v-else>
            <AppButton size="lg" @click="retry">重試</AppButton>
            <AppButton to="/#games" variant="secondary" size="lg">{{ t.actions.gamesArea }}</AppButton>
          </template>
        </div>
      </div>
    </Container>
  </NuxtLayout>
</template>
