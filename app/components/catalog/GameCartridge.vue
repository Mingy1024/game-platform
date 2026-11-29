<script setup lang="ts">
/**
 * 遊戲卡匣：木紋外殼、上緣止滑紋、下緣金屬接點，中間是標籤（封面＋名稱）。
 *
 * variant：
 * - auto：手機是橫式（row），640px 以上是直式（list）；首頁、目錄、分類的清單用這個
 * - list：直式，封面在上、文字在下
 * - row：橫式，接點在右側
 * - cover：只有封面的實體卡匣（首頁主推區的裝飾）
 *
 * 文字內容（名稱、簡介、標籤）由外層傳入，卡匣只管外觀。
 * 給 to 時整個卡匣是一個連結；cover 是裝飾圖，不放文字也不當連結。
 */
const {
  variant = "auto",
  to,
  cover,
  title = "",
  summary = "",
  meta = "",
  headingLevel = "h3",
} = defineProps<{
  variant?: "auto" | "list" | "row" | "cover";
  to?: string;
  /** 封面圖網址 */
  cover: string;
  title?: string;
  summary?: string;
  /** 一行補充（例如「一局 5 站 / 單指可玩」） */
  meta?: string;
  headingLevel?: "h2" | "h3";
}>();
</script>

<template>
  <span v-if="variant === 'cover'" class="cart" aria-hidden="true">
    <img :src="cover" alt="" class="cart-cover" decoding="async">
  </span>
  <NuxtLink v-else-if="to" :to="to" class="cart-link">
    <span :class="`cart cart-${variant}`">
      <span class="lbl">
        <img :src="cover" alt="" loading="eager" decoding="async">
        <span class="lt">
          <component :is="headingLevel" class="gn">{{ title }}</component>
          <span v-if="summary" class="gs">{{ summary }}</span>
          <span v-if="meta" class="gt">{{ meta }}</span>
        </span>
      </span>
    </span>
  </NuxtLink>
</template>

<style scoped>
.cart-link {
  display: block;
  height: 100%;
  border-radius: 11px;
  color: var(--ink);
  text-decoration: none;
  transition: transform 160ms ease-out;
}

.cart-link:hover {
  transform: translateY(-3px);
}

.cart-link:active {
  transform: translateY(0);
}

/* ---- 外殼（直式） ---- */
.cart {
  --bezel: 7px;
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100%;
  aspect-ratio: 1.12;
  padding: calc(var(--bezel) + 9px) var(--bezel) 18px;
  border: 1px solid var(--case-edge);
  border-bottom: 4px solid var(--case-bottom);
  border-radius: 11px 11px 8px 8px;
  background: linear-gradient(115deg, var(--case-shine), transparent 60%), var(--case);
  box-shadow:
    inset 2px 2px 0 var(--case-highlight),
    inset -2px 0 0 var(--case-shade);
}

/* 上緣止滑紋 */
.cart::before {
  content: "";
  position: absolute;
  top: 6px;
  left: 23%;
  right: 23%;
  height: 7px;
  border-radius: 2px;
  background: repeating-linear-gradient(to bottom, var(--case-grip) 0 1px, var(--case-grip-gap) 1px 2px);
}

/* 下緣金屬接點 */
.cart::after {
  content: "";
  position: absolute;
  bottom: -1px;
  left: 28%;
  right: 28%;
  height: 12px;
  border: 3px solid var(--case-pin-frame);
  border-bottom: 0;
  border-radius: 3px 3px 0 0;
  background: repeating-linear-gradient(90deg, var(--case-pin) 0 4px, var(--case-pin-gap) 4px 6px);
}

.cart-cover {
  display: block;
  flex: 1;
  width: 100%;
  min-height: 0;
  height: 100%;
  border: 1px solid var(--case-label-frame);
  border-radius: 5px;
  object-fit: cover;
}

/* ---- 標籤 ---- */
.lbl {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 10px;
  padding: 8px;
  border: 1px solid var(--case-label-frame);
  border-radius: 5px;
  background: var(--panel);
  color: var(--ink);
}

.lbl img {
  display: block;
  flex: none;
  width: 100%;
  height: auto;
  aspect-ratio: 1.55;
  border-radius: 4px;
  object-fit: cover;
  object-position: center 40%;
}

.lt {
  display: flex;
  flex-direction: column;
  min-width: 0;
  padding: 0 4px 2px;
}

.gn {
  font-size: 16px;
  font-weight: 700;
  line-height: 1.35;
  overflow-wrap: anywhere;
}

.gs {
  margin-top: 4px;
  font-size: 13px;
  line-height: 1.5;
  color: var(--dim);
}

.gt {
  margin-top: 6px;
  font-size: 12px;
  color: var(--hl);
}

/* ---- 直式清單 ---- */
.cart-list,
.cart-auto {
  aspect-ratio: auto;
}

/* ---- 橫式：接點移到右側 ---- */
.cart-row {
  aspect-ratio: auto;
  min-height: 150px;
  padding: var(--bezel) 20px var(--bezel) calc(var(--bezel) + 11px);
  border-bottom-width: 1px;
  border-right: 4px solid var(--case-bottom);
  border-radius: 11px 8px 8px 11px;
  box-shadow:
    inset 2px 2px 0 var(--case-highlight),
    inset 0 -2px 0 var(--case-shade);
}

.cart-row::before {
  top: 23%;
  bottom: 23%;
  left: 6px;
  right: auto;
  width: 7px;
  height: auto;
  background: repeating-linear-gradient(to right, var(--case-grip) 0 1px, var(--case-grip-gap) 1px 2px);
}

.cart-row::after {
  top: 28%;
  bottom: 28%;
  left: auto;
  right: -1px;
  width: 12px;
  height: auto;
  border: 3px solid var(--case-pin-frame);
  border-right: 0;
  border-radius: 3px 0 0 3px;
  background: repeating-linear-gradient(180deg, var(--case-pin) 0 4px, var(--case-pin-gap) 4px 6px);
}

.cart-row .lbl {
  flex-direction: row;
  align-items: center;
  gap: 12px;
}

.cart-row .lbl img {
  width: 34%;
  aspect-ratio: 1;
}

.cart-row .lt {
  flex: 1;
  justify-content: center;
  padding: 0;
}

/* auto：手機用橫式（和 .cart-row 相同） */
@media (max-width: 639px) {
  .cart-auto {
    min-height: 150px;
    padding: var(--bezel) 20px var(--bezel) calc(var(--bezel) + 11px);
    border-bottom-width: 1px;
    border-right: 4px solid var(--case-bottom);
    border-radius: 11px 8px 8px 11px;
    box-shadow:
      inset 2px 2px 0 var(--case-highlight),
      inset 0 -2px 0 var(--case-shade);
  }

  .cart-auto::before {
    top: 23%;
    bottom: 23%;
    left: 6px;
    right: auto;
    width: 7px;
    height: auto;
    background: repeating-linear-gradient(to right, var(--case-grip) 0 1px, var(--case-grip-gap) 1px 2px);
  }

  .cart-auto::after {
    top: 28%;
    bottom: 28%;
    left: auto;
    right: -1px;
    width: 12px;
    height: auto;
    border: 3px solid var(--case-pin-frame);
    border-right: 0;
    border-radius: 3px 0 0 3px;
    background: repeating-linear-gradient(180deg, var(--case-pin) 0 4px, var(--case-pin-gap) 4px 6px);
  }

  .cart-auto .lbl {
    flex-direction: row;
    align-items: center;
    gap: 12px;
  }

  .cart-auto .lbl img {
    width: 34%;
    aspect-ratio: 1;
  }

  .cart-auto .lt {
    flex: 1;
    justify-content: center;
    padding: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .cart-link:hover {
    transform: none;
  }
}
</style>
