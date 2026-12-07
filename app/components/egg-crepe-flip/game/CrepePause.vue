<script setup lang="ts">
import { u, useGame } from "~/games/egg-crepe-flip/shared";
import type { Dictionary } from "@/lib/i18n/dictionaries";
import { fmt, formatNumber } from "@/lib/i18n/format";
import { musicOffPref, mutedPref } from "@/lib/sound-pref";

/** 暫停選單（F9）：「暫停中」、目前進度、音樂與音效開關（和右上的鈕同步）、「繼續煎」「重新開始」「回介紹頁」 */
defineProps<{ base: Dictionary["preciseStop"]["pause"] }>();
defineEmits<{ resume: []; restart: []; back: [] }>();
const game = useGame();
const text = computed(() => game.value.text);
const status = computed(() => {
  const s = game.value.snapshot.value;
  const locale = game.value.locale;
  return fmt(text.value.pause.status, { count: formatNumber(s.order.no, locale), score: formatNumber(s.score, locale), time: formatNumber(Math.ceil(s.timeLeft), locale) });
});
const resume = useTemplateRef<HTMLButtonElement>("resume");
onMounted(() => resume.value?.focus());
const key = { fontSize: u(13), fontWeight: 700, padding: `${u(2)} ${u(8)}`, borderRadius: u(6), background: "color-mix(in srgb, var(--crepe-cream) 20%, transparent)" };
</script>

<template>
  <div class="absolute inset-0" data-ui data-testid="pause-dialog">
    <div class="absolute inset-0" style="background: color-mix(in srgb, var(--crepe-wood) 55%, transparent)" />
    <div
      role="dialog"
      aria-modal="true"
      :aria-label="base.title"
      class="absolute flex flex-col"
      :style="{ left: u(20), right: u(20), top: u(150), padding: `${u(24)} ${u(22)}`, borderRadius: u(24), gap: u(12), background: 'var(--crepe-paper)', color: 'var(--crepe-ink)', boxShadow: '0 18px 50px color-mix(in srgb, var(--crepe-shadow) 30%, transparent)' }"
    >
      <h2 class="text-center" :style="{ fontSize: u(26), fontWeight: 900 }">{{ base.title }}</h2>
      <p class="text-center tabular-nums" :style="{ fontSize: u(15), fontWeight: 700, color: 'var(--crepe-sub)' }" data-testid="pause-status">{{ status }}</p>
      <PrefSwitch bg="var(--crepe-porcelain-rim)" fg="var(--crepe-ink)" :pref="musicOffPref" test-id="music-switch" :icons="['music', 'musicOff']">{{ base.music }}</PrefSwitch>
      <PrefSwitch bg="var(--crepe-porcelain-rim)" fg="var(--crepe-ink)" :pref="mutedPref" test-id="sound-switch" :icons="['volume', 'volumeOff']">{{ base.sound }}</PrefSwitch>
      <button
        ref="resume"
        type="button"
        data-testid="resume-button"
        class="ecf-btn flex items-center justify-center"
        :style="{ minHeight: `max(44px, ${u(52)})`, borderRadius: u(16), fontSize: u(18), fontWeight: 900, gap: u(10) }"
        @click="$emit('resume')"
      >
        {{ text.pause.resume }}
        <span class="hidden md:inline" :style="key">Esc</span>
      </button>
      <button
        type="button"
        data-testid="restart-button"
        class="flex cursor-pointer items-center justify-center"
        :style="{ minHeight: `max(44px, ${u(52)})`, borderRadius: u(16), background: 'var(--crepe-porcelain-rim)', fontSize: u(17), fontWeight: 900 }"
        @click="$emit('restart')"
      >
        {{ text.pause.restart }}
      </button>
      <button type="button" data-testid="pause-back" class="cursor-pointer font-bold underline underline-offset-4" :style="{ minHeight: `max(44px, ${u(44)})`, fontSize: u(15) }" @click="$emit('back')">
        {{ text.final.back }}
      </button>
      <p data-testid="pause-note" class="text-center" :style="{ fontSize: u(13), lineHeight: 1.55, color: 'var(--crepe-sub)' }">{{ text.pause.note }}</p>
    </div>

  </div>
</template>
