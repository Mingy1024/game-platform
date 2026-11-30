<script setup lang="ts">
import { useExperience } from "~/games/monk-soup-tower/shared";
import { decodeRun } from "@/lib/games/monk-soup-tower/share-code";

/**
 * 成績連結上方朋友的成績（J5）；隨機模式多一顆「挑戰同一座塔」，用同一個塔號開始（J7）。
 * 第 1 版規則的成績（J8）：多一行「這是舊版的成績」，不提供挑戰同一座塔（塔號對應的塔已經不一樣）
 */
const props = defineProps<{ banner: string; code: string }>();
const { text, start } = useExperience();
const run = decodeRun(props.code);
const legacy = run?.legacy === true;
const seed = run?.mode === "random" && !legacy ? run.seed : null;
</script>

<template>
  <SharedBanner>
    {{ props.banner }}
    <span v-if="legacy" data-testid="legacy-note" class="mt-1 block text-sm font-bold opacity-80">{{ text.shared.legacy }}</span>
    <template v-if="seed !== null" #action>
      <button type="button" data-testid="challenge-same" :class="buttonClass('primary')" @click="start('random', seed)">
        {{ text.shared.challenge }}
      </button>
    </template>
  </SharedBanner>
</template>
