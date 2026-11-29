<script setup lang="ts">
import { u, useGame } from "~/games/office-escape/shared";
import { clockText } from "@/lib/games/office-escape/scoring";
import type { Dictionary } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { musicOffPref, mutedPref } from "@/lib/sound-pref";

/** 暫停選單：繼續、重新開始、回到介紹；「音效」「音樂」兩個開關和右上的鈕同步（A6） */
defineProps<{ base: Dictionary["preciseStop"]["pause"] }>();
defineEmits<{ resume: []; restart: []; back: [] }>();
const game = useGame();
const text = computed(() => game.value.text);
const status = computed(() => {
  const s = game.value.snapshot.value;
  return fmt(text.value.pause.status, { n: s.segment + 1, name: text.value.segments[s.segment].name, time: clockText(s.tick) });
});
const key = { fontSize: u(13), fontWeight: 700, padding: `${u(2)} ${u(8)}`, borderRadius: u(6) };
const resume = useTemplateRef<HTMLButtonElement>("resume");
onMounted(() => resume.value?.focus());
</script>

<template>
  <div class="absolute inset-0" data-no-brake data-testid="pause-dialog">
    <div class="absolute inset-0" style="background: var(--stage-dim)" />
    <div
      role="dialog"
      aria-modal="true"
      :aria-label="base.title"
      class="absolute flex flex-col text-stage-text"
      :style="{ left: u(24), right: u(24), top: u(46), padding: u(20), borderRadius: u(22), gap: u(10), background: 'var(--stage-dialog)', border: '1px solid var(--stage-border)' }"
    >
      <p :style="{ fontSize: u(22), fontWeight: 900 }">{{ base.title }}</p>
      <p class="text-stage-sub" :style="{ fontSize: u(14) }">{{ status }}</p>
      <div class="flex" :style="{ gap: u(8) }">
        <PrefSwitch class="flex-1" :pref="mutedPref" test-id="sound-switch" :icons="['volume', 'volumeOff']">{{ base.sound }}</PrefSwitch>
        <PrefSwitch class="flex-1" :pref="musicOffPref" test-id="music-switch" :icons="['music', 'musicOff']">{{ base.music }}</PrefSwitch>
      </div>
      <button
        ref="resume"
        type="button"
        data-testid="resume-button"
        class="flex cursor-pointer items-center justify-between font-black text-stage-text"
        :style="{ minHeight: u(50), borderRadius: u(14), background: 'var(--stage-primary)', padding: `0 ${u(16)}`, fontSize: u(16), gap: u(10) }"
        @click="$emit('resume')"
      >
        {{ base.resume }}
        <span class="hidden md:inline" :style="{ ...key, background: 'color-mix(in srgb, var(--stage-text) 20%, transparent)' }">P／Esc</span>
      </button>
      <button
        type="button"
        class="flex cursor-pointer items-center justify-between font-black text-stage-text"
        :style="{ minHeight: u(50), borderRadius: u(14), background: 'var(--stage-fill)', padding: `0 ${u(16)}`, fontSize: u(16), gap: u(10) }"
        @click="$emit('restart')"
      >
        {{ base.restart }}
        <span class="hidden md:inline" :style="{ ...key, background: 'color-mix(in srgb, var(--stage-text) 20%, transparent)' }">R</span>
      </button>
      <button type="button" class="flex cursor-pointer items-center font-black text-stage-text" :style="{ minHeight: u(50), borderRadius: u(14), background: 'var(--stage-fill)', padding: `0 ${u(16)}`, fontSize: u(16) }" @click="$emit('back')">
        {{ base.back }}
      </button>
    </div>
    <p
      class="absolute text-center"
      :style="{ left: u(24), right: u(24), bottom: u(22), fontSize: u(14), color: 'var(--stage-sub)', lineHeight: 1.6 }"
    >
      {{ text.pause.note }}
    </p>
  </div>
</template>
