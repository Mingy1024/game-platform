<script setup lang="ts">
import type { GameManifest } from "@/lib/catalog/schema";

/**
 * 首頁主推區：左邊是標語、名稱、一句介紹與開始鈕，右邊是書架上兩個傾斜的卡匣。
 * 後面那個卡匣放另一款遊戲（companion），沒有時兩個都放主推遊戲。
 */
const { game, companion } = defineProps<{
  game: GameManifest;
  companion?: GameManifest;
  /** 「本站主推」 */
  tag: string;
  /** 開始鈕文字 */
  action: string;
  /** 開始鈕連到哪裡 */
  to: string;
  /** 卡匣插圖的替代文字 */
  artLabel: string;
}>();
const back = computed(() => companion ?? game);
</script>

<template>
  <section
    aria-labelledby="featured-title"
    class="relative isolate grid min-h-[400px] grid-cols-1 overflow-hidden rounded-xl bg-hero md:min-h-[295px] md:grid-cols-[.8fr_1.2fr]"
  >
    <div class="relative z-[2] self-start px-[22px] pb-1 pt-6 md:self-center md:py-7 md:pl-7 md:pr-0">
      <span class="inline-flex items-center rounded-md bg-action px-[9px] py-0.5 text-micro font-extrabold text-on-action">{{ tag }}</span>
      <h2 id="featured-title" class="mb-3 mt-2.5 text-[30px] font-black leading-[1.2] md:text-[34px]">{{ game.title }}</h2>
      <p class="mb-3.5 max-w-[280px] text-caption leading-[1.7] text-dim md:mb-[18px] md:text-[15px]">{{ game.summary }}</p>
      <AppButton :to="to">{{ action }}</AppButton>
    </div>
    <div role="img" :aria-label="artLabel" class="shelf relative flex min-h-[200px] min-w-0 items-center justify-center md:min-h-[295px]">
      <div class="hc hc1"><GameCartridge variant="cover" :cover="back.cover" /></div>
      <div class="hc hc2"><GameCartridge variant="cover" :cover="game.cover" /></div>
    </div>
  </section>
</template>

<style scoped>
/* 書架板：卡匣站在上面 */
.shelf::before {
  content: "";
  position: absolute;
  bottom: 22px;
  width: 90%;
  height: 12px;
  border-radius: 3px;
  background: var(--shelf);
  box-shadow: 0 12px 12px var(--shelf-cast);
}

.hc {
  position: absolute;
  width: 39%;
  max-width: 145px;
  filter: drop-shadow(0 16px 14px var(--shelf-cast));
}

.hc1 {
  z-index: 1;
  transform: rotate(-10deg) translate(-67px, -7px);
}

.hc2 {
  z-index: 2;
  transform: rotate(6deg) translate(62px, 3px);
}

@media (min-width: 768px) {
  .shelf::before {
    bottom: 37px;
    height: 14px;
  }

  .hc {
    width: 37%;
    max-width: 180px;
  }

  .hc1 {
    transform: rotate(-10deg) translate(-75px, -10px);
  }

  .hc2 {
    transform: rotate(5deg) translate(58px, 6px);
  }
}
</style>
