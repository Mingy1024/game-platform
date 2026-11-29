<script setup lang="ts">
import { buttonClass, type ButtonSize, type ButtonVariant } from "~/utils/button";

/**
 * 全站共用按鈕（外觀定義在 app/utils/button.ts）。
 * 給 to 時是站內連結，給 href 時是一般連結，都沒給就是 <button>。
 */
const {
  to,
  href,
  variant = "primary",
  size = "md",
  block = false,
  type = "button",
} = defineProps<{
  to?: string;
  href?: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** 撐滿整行 */
  block?: boolean;
  type?: "button" | "submit";
  disabled?: boolean;
}>();

const look = computed(() => buttonClass(variant, size, block));
</script>

<template>
  <NuxtLink v-if="to" :to="to" :class="look"><slot /></NuxtLink>
  <a v-else-if="href" :href="href" :class="look"><slot /></a>
  <button v-else :type="type" :disabled="disabled" :class="look"><slot /></button>
</template>
