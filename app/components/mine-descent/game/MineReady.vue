<script setup lang="ts">
import { u, useGame } from "~/games/mine-descent/shared";

/** 準備畫面（F1）：標題、開始鈕。按下開始、Enter 或空白鍵才開始；前幾秒左右半邊的觸控提示在遊戲開始後顯示（HUD） */
defineEmits<{ depart: [] }>();
const game = useGame();
const text = computed(() => game.value.text);
const button = useTemplateRef<HTMLButtonElement>("button");
onMounted(() => button.value?.focus({ preventScroll: true }));
</script>

<template>
  <div class="absolute inset-0 flex flex-col items-center" data-no-brake data-testid="ready-panel" :style="{ background: 'color-mix(in srgb, var(--mine-ink) 38%, transparent)', padding: `${u(70)} ${u(24)} ${u(40)}`, gap: u(14) }">
    <div :style="{ transform: 'rotate(-3deg)', background: 'var(--mine-plank)', border: `${u(5)} solid var(--mine-ink)`, boxShadow: `${u(7)} ${u(7)} 0 var(--mine-ink)`, padding: `${u(8)} ${u(26)} ${u(4)}` }">
      <h2 :style="{ fontSize: u(54), fontWeight: 900, fontStyle: 'italic', lineHeight: 1.1, color: 'var(--mine-cream)', WebkitTextStroke: `${u(3)} var(--mine-ink)`, paintOrder: 'stroke fill' }">{{ text.title }}</h2>
    </div>
    <p class="text-center" :style="{ fontSize: u(20), fontWeight: 900, color: 'var(--mine-cream)', textShadow: `${u(2)} ${u(2)} 0 var(--mine-ink)` }">{{ text.ready.body }}</p>
    <div class="mt-auto flex flex-col items-center" :style="{ gap: u(10) }">
      <button
        ref="button"
        type="button"
        data-testid="depart-in-game"
        class="cursor-pointer font-black"
        :style="{ minWidth: u(230), minHeight: u(60), borderRadius: u(14), background: 'var(--mine-gold)', color: 'var(--mine-ink)', border: `${u(4)} solid var(--mine-ink)`, boxShadow: `${u(5)} ${u(5)} 0 var(--mine-ink)`, fontSize: u(28) }"
        @click="$emit('depart')"
      >
        {{ text.ready.depart }}
      </button>
      <p class="hidden md:block" :style="{ fontSize: u(14), fontWeight: 700, color: 'var(--mine-cream)', textShadow: `${u(1.5)} ${u(1.5)} 0 var(--mine-ink)` }">{{ text.ready.hint }}</p>
    </div>
  </div>
</template>
