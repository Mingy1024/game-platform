<script setup lang="ts">
import { u, useGame } from "~/games/egg-crepe-flip/shared";

/** 開局提醒（F2）：只有甩手機版出現。按「開始煎」關掉，之後才開始聽感測器 */
defineEmits<{ start: [] }>();
const game = useGame();
const text = computed(() => game.value.text);
const button = useTemplateRef<HTMLButtonElement>("button");
onMounted(() => button.value?.focus());
</script>

<template>
  <div class="absolute inset-0" data-ui data-testid="calibrate">
    <div class="absolute inset-0" style="background: color-mix(in srgb, var(--crepe-wood) 55%, transparent)" />
    <div
      role="dialog"
      aria-modal="true"
      :aria-label="text.calibrate.title"
      class="absolute flex flex-col items-center text-center"
      :style="{ left: u(24), right: u(24), top: u(200), padding: `${u(24)} ${u(22)}`, borderRadius: u(24), gap: u(12), background: 'var(--crepe-paper)', color: 'var(--crepe-ink)' }"
    >
      <svg viewBox="0 0 48 48" aria-hidden="true" :style="{ width: u(56), height: u(56) }" fill="none" stroke="var(--crepe-red)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
        <rect x="15" y="14" width="18" height="30" rx="3" />
        <path d="M24 10V3M18 8l6-6 6 6" />
      </svg>
      <h2 :style="{ fontSize: u(24), fontWeight: 900 }">{{ text.calibrate.title }}</h2>
      <p :style="{ fontSize: u(16), fontWeight: 700, lineHeight: 1.5 }">{{ text.calibrate.body }}</p>
      <p :style="{ fontSize: u(14), color: 'var(--crepe-sub)', lineHeight: 1.5 }">{{ text.calibrate.tip }}</p>
      <button ref="button" type="button" data-testid="calibrate-start" class="ecf-btn press w-full" :style="{ minHeight: `max(48px, ${u(52)})`, borderRadius: u(14), fontSize: u(18), fontWeight: 900 }" @click="$emit('start')">
        {{ text.calibrate.start }}
      </button>
    </div>
  </div>
</template>
