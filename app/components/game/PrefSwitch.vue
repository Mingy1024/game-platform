<script setup lang="ts">
import { u } from "~/games/precise-stop/shared";
import type { Pref } from "@/lib/sound-pref";

/**
 * 暫停選單裡的開關，和右上的聲音鈕同步（R6、R14），四款遊戲共用。
 * pref 存的是「關掉」，開關顯示的是「開著」。
 * 預設是深色舞台的樣子；淺色暫停框（和尚、礦坑）用 bg／fg 傳自己遊戲的顏色變數。
 */
const {
  pref,
  icons,
  bg = "var(--stage-fill-soft)",
  fg = "var(--stage-text)",
} = defineProps<{ pref: Pref; testId: string; icons: ["volume" | "music", "volumeOff" | "musicOff"]; bg?: string; fg?: string }>();
const off = usePref(pref);
</script>

<template>
  <button
    type="button"
    role="switch"
    :aria-checked="!off"
    :data-testid="testId"
    class="flex cursor-pointer items-center justify-between"
    :style="{ minHeight: u(48), borderRadius: u(14), padding: `0 ${u(12)}`, fontSize: u(15), fontWeight: 800, background: bg, color: fg }"
    @click="pref.write(!off)"
  >
    <span class="flex items-center" :style="{ gap: u(8) }">
      <Icon :name="off ? icons[1] : icons[0]" :size="20" />
      <slot />
    </span>
    <span
      aria-hidden="true"
      class="relative block shrink-0 rounded-full transition-colors"
      :style="{ width: u(42), height: u(24), background: off ? 'var(--stage-off)' : 'var(--stage-on)' }"
    >
      <span class="absolute rounded-full bg-stage-card transition-[left]" :style="{ top: u(3), left: off ? u(3) : u(21), width: u(18), height: u(18) }" />
    </span>
  </button>
</template>
