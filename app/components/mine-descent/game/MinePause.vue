<script setup lang="ts">
import { u, useGame } from "~/games/mine-descent/shared";
import type { Dictionary } from "@/lib/i18n/dictionaries";
import { fmt, formatNumber } from "@/lib/i18n/format";
import { musicOffPref, mutedPref } from "@/lib/sound-pref";

/** 暫停選單：繼續、重新開始、回到介紹；「音樂」「音效」開關和右上的鈕同步 */
defineProps<{ base: Dictionary["preciseStop"]["pause"] }>();
defineEmits<{ resume: []; restart: []; back: [] }>();
const game = useGame();
const text = computed(() => game.value.text);
const status = computed(() => {
  const s = game.value.snapshot.value;
  const locale = game.value.locale;
  return fmt(text.value.pause.status, { depth: formatNumber(s.depth, locale), score: formatNumber(s.score, locale) });
});
const key = { fontSize: u(13), fontWeight: 700, padding: `${u(2)} ${u(8)}`, borderRadius: u(6) };
const resume = useTemplateRef<HTMLButtonElement>("resume");
onMounted(() => resume.value?.focus());
</script>

<template>
  <div class="absolute inset-0" data-no-brake data-testid="pause-dialog">
    <div class="absolute inset-0" style="background: color-mix(in srgb, var(--mine-ink) 78%, transparent)" />
    <div
      role="dialog"
      aria-modal="true"
      :aria-label="base.title"
      class="absolute flex flex-col"
      :style="{ left: u(40), right: u(40), top: u(60), padding: `${u(18)} ${u(22)}`, borderRadius: u(18), gap: u(10), background: 'var(--mine-plank)', border: `${u(4)} solid var(--mine-ink)`, boxShadow: `${u(6)} ${u(6)} 0 var(--mine-ink)`, color: 'var(--mine-ink)' }"
    >
      <p class="text-center" :style="{ fontSize: u(30), fontWeight: 900, fontStyle: 'italic', color: 'var(--mine-cream)', WebkitTextStroke: `${u(2.5)} var(--mine-ink)`, paintOrder: 'stroke fill' }">{{ base.title }}</p>
      <p class="text-center" :style="{ fontSize: u(15), fontWeight: 700 }">{{ status }}</p>
      <PrefSwitch bg="var(--mine-cream)" fg="var(--mine-ink)" :pref="mutedPref" test-id="sound-switch" :icons="['volume', 'volumeOff']">{{ base.sound }}</PrefSwitch>
      <PrefSwitch bg="var(--mine-cream)" fg="var(--mine-ink)" :pref="musicOffPref" test-id="music-switch" :icons="['music', 'musicOff']">{{ base.music }}</PrefSwitch>
      <button
        ref="resume"
        type="button"
        data-testid="resume-button"
        class="flex cursor-pointer items-center justify-center font-black"
        :style="{ minHeight: u(56), borderRadius: u(14), background: 'var(--mine-gold)', border: `${u(4)} solid var(--mine-ink)`, boxShadow: `${u(4)} ${u(4)} 0 var(--mine-ink)`, fontSize: u(20), gap: u(10) }"
        @click="$emit('resume')"
      >
        {{ base.resume }}
        <span class="hidden md:inline" :style="{ ...key, background: 'color-mix(in srgb, var(--mine-ink) 15%, transparent)' }">P／Esc</span>
      </button>
      <button
        type="button"
        class="flex cursor-pointer items-center justify-center font-black"
        :style="{ minHeight: u(52), borderRadius: u(14), background: 'var(--mine-cream)', border: `${u(4)} solid var(--mine-ink)`, boxShadow: `${u(4)} ${u(4)} 0 var(--mine-ink)`, fontSize: u(18), gap: u(10) }"
        @click="$emit('restart')"
      >
        {{ base.restart }}
        <span class="hidden md:inline" :style="{ ...key, background: 'color-mix(in srgb, var(--mine-ink) 12%, transparent)' }">R</span>
      </button>
      <button type="button" class="cursor-pointer font-bold" :style="{ minHeight: u(48), fontSize: u(16), color: 'var(--mine-cream)' }" @click="$emit('back')">
        {{ base.back }}
      </button>
    </div>
    <p class="absolute text-center" :style="{ left: u(24), right: u(24), bottom: u(22), fontSize: u(14), color: 'var(--mine-cream)', lineHeight: 1.6 }">
      {{ text.pause.note }}
    </p>
  </div>
</template>
