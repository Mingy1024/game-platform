<script setup lang="ts">
/**
 * 提示條：ok 綠框、error 朱紅框、info 淺底。closable 時右側有關閉鈕（發出 close）。
 * 文字放預設插槽，右側動作（例如重試鈕）放 action 插槽。
 */
const {
  tone,
  closable = false,
  closeLabel = "關閉",
} = defineProps<{ tone: "ok" | "error" | "info"; closeLabel?: string; closable?: boolean }>();
defineEmits<{ close: [] }>();

const look = {
  ok: "border-[1.5px] border-ok bg-ok-tint",
  error: "border-[1.5px] border-action bg-err-tint",
  info: "bg-info-tint",
} as const;
</script>

<template>
  <div
    :role="tone === 'error' ? 'alert' : 'status'"
    :data-testid="`banner-${tone}`"
    :class="`flex items-center gap-3 rounded-[14px] px-3.5 py-3 text-sm ${look[tone]}`"
  >
    <Icon v-if="tone === 'ok'" name="checkCircle" :size="22" class="shrink-0 text-ok" />
    <Icon v-else-if="tone === 'error'" name="alert" :size="22" class="shrink-0 text-action" />
    <p class="min-w-0 flex-1 leading-normal"><slot /></p>
    <slot name="action" />
    <button
      v-if="closable"
      type="button"
      :aria-label="closeLabel"
      class="grid size-11 shrink-0 cursor-pointer place-items-center rounded-xl text-dim hover:bg-panel"
      @click="$emit('close')"
    >
      <Icon name="close" :size="20" />
    </button>
  </div>
</template>
