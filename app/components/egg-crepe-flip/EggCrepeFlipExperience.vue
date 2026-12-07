<script setup lang="ts">
import type { Component } from "vue";
import { EXPERIENCE } from "~/games/egg-crepe-flip/shared";
import { requestMotionPermission, type MotionPermission } from "@/lib/input/motion";
import { getDictionary } from "@/lib/i18n/dictionaries";
import type { Locale } from "@/lib/i18n/locales";

/**
 * 介紹頁與遊戲畫面的切換（I4）。同一個網址：平常顯示介紹頁，按下出發後整頁換成遊戲畫面。
 * 遊戲畫面（含 three.js、音效）按下出發才下載（N5）。
 * iOS 的動作感測器權限只能在使用者點擊的當下要，所以「開始煎」按下時先要權限（A2），結果傳給遊戲畫面。
 */
const { locale } = defineProps<{ locale: Locale }>();
const dict = getDictionary(locale);
const text = dict.eggCrepeFlip;

const playing = shallowRef<{ key: number; motion: Promise<MotionPermission> } | null>(null);
const stage = shallowRef<Component | null>(null);
const failed = ref(false);

async function load() {
  try {
    stage.value = markRaw((await import("./game/CrepeStage.vue")).default);
  } catch (error) {
    console.error(error);
    failed.value = true;
  }
}

function start() {
  if (playing.value) return;
  // 一定要在點擊的同一個呼叫裡要權限（iOS），不能等遊戲程式下載完
  const motion = requestMotionPermission();
  playing.value = { key: Date.now(), motion };
  if (!stage.value) void load();
}

function retry() {
  if (!playing.value) return;
  failed.value = false;
  playing.value = { ...playing.value, key: Date.now() };
  if (!stage.value) void load();
}

function exit() {
  playing.value = null;
  failed.value = false;
  requestAnimationFrame(() => window.scrollTo({ top: 0 }));
}

onErrorCaptured((error) => {
  if (!playing.value) return;
  console.error(error);
  failed.value = true;
  return false;
});

provide(EXPERIENCE, { locale, dict, text, start });
</script>

<template>
  <slot />
  <template v-if="playing">
    <StageMessage v-if="failed">
      <div role="alert" data-testid="game-error" class="flex flex-col items-center gap-3">
        <p class="text-xl font-extrabold">{{ dict.preciseStop.stage.errorTitle }}</p>
        <p class="text-[var(--stage-sub)]">{{ dict.preciseStop.stage.errorBody }}</p>
        <div class="mt-2 flex flex-wrap justify-center gap-3">
          <button type="button" class="press min-h-13 cursor-pointer rounded-2xl bg-stage-primary px-6 text-[17px] font-black text-stage-text shadow-[0_4px_0_var(--stage-primary-deep)]" @click="retry">
            {{ dict.preciseStop.stage.retry }}
          </button>
          <button type="button" class="min-h-12 cursor-pointer rounded-full px-6 font-bold ring-2 ring-inset ring-stage-text/60" @click="exit">
            {{ dict.preciseStop.stage.back }}
          </button>
        </div>
      </div>
    </StageMessage>
    <StageMessage v-else-if="!stage" />
    <component :is="stage" v-else :key="playing.key" :locale="locale" :text="text" :dict="dict" :motion="playing.motion" @exit="exit" />
  </template>
</template>
