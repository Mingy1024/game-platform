<script setup lang="ts">
import { u, useGame } from "~/games/office-escape/shared";
import { ELEVATOR_RIDE } from "@/lib/games/office-escape/config";

/**
 * 搭電梯到大廳的轉場（2026-11-30 依試玩回饋新增）：兩扇不鏽鋼門從畫面兩側關上，
 * 門上的樓層顯示從 12 往下跳到 1（畫面輕微晃動，減少動態效果時不晃），到 1 樓後門打開，看到的就是大廳。
 * 場景在門完全關上之後才換成大廳（scene.ts 的 afterElevator），所以不會偷看到下一段。
 */
const props = defineProps<{ reduced: boolean }>();
const emit = defineEmits<{ arrive: []; done: [] }>();
const game = useGame();
const text = computed(() => game.value.text);
const TOTAL = ELEVATOR_RIDE.close + ELEVATOR_RIDE.ride + ELEVATOR_RIDE.open;
const elapsed = ref(0);
let raf = 0;
let start = 0;
let arrived = false;
const tick = (now: number) => {
  if (!start) start = now;
  elapsed.value = (now - start) / 1000;
  if (!arrived && elapsed.value >= ELEVATOR_RIDE.close + ELEVATOR_RIDE.ride) {
    arrived = true;
    emit("arrive");
  }
  if (elapsed.value >= TOTAL) {
    emit("done");
    return;
  }
  raf = requestAnimationFrame(tick);
};
onMounted(() => (raf = requestAnimationFrame(tick)));
onBeforeUnmount(() => cancelAnimationFrame(raf));

const view = computed(() => {
  const t = elapsed.value;
  const ease = (k: number) => 1 - (1 - Math.min(1, Math.max(0, k))) ** 3;
  // 門：0 開著、1 關上
  const shut = t < ELEVATOR_RIDE.close ? ease(t / ELEVATOR_RIDE.close) : t < ELEVATOR_RIDE.close + ELEVATOR_RIDE.ride ? 1 : 1 - ease((t - ELEVATOR_RIDE.close - ELEVATOR_RIDE.ride) / ELEVATOR_RIDE.open);
  const ride = Math.min(1, Math.max(0, (t - ELEVATOR_RIDE.close) / ELEVATOR_RIDE.ride));
  const floor = Math.max(1, Math.round(12 - 11 * ride));
  const moving = ride > 0 && ride < 1;
  const shake = moving && !props.reduced ? Math.sin(t * 55) * 1.5 : 0;
  return { shut, floor, moving, shake };
});
</script>

<template>
  <div class="pointer-events-none absolute inset-0 overflow-hidden" role="status" :aria-label="text.hud.elevatorRide" data-testid="elevator-ride" :data-floor="view.floor">
    <div class="absolute inset-0" :style="{ transform: `translateY(${view.shake}px)` }">
      <div
        v-for="side in [-1, 1]"
        :key="side"
        class="absolute inset-y-0"
        :style="{
          width: '50%',
          left: side < 0 ? 0 : '50%',
          transform: `translateX(${(1 - view.shut) * side * 100}%)`,
          background: 'linear-gradient(90deg, var(--office-steel-deep), var(--office-steel) 30%, var(--office-steel) 70%, var(--office-steel-deep))',
          borderLeft: side > 0 ? `${u(2)} solid var(--office-ink)` : undefined,
          borderRight: side < 0 ? `${u(2)} solid var(--office-ink)` : undefined,
        }"
      />
      <div
        v-if="view.shut > 0.6"
        class="absolute flex items-center tabular-nums"
        data-testid="elevator-floor"
        :style="{
          left: '50%',
          top: '22%',
          transform: 'translateX(-50%)',
          gap: u(10),
          padding: `${u(8)} ${u(18)}`,
          borderRadius: u(14),
          background: 'var(--office-ink)',
          color: view.moving ? 'var(--office-amber)' : 'var(--stage-on)',
          fontSize: u(40),
          fontWeight: 900,
          boxShadow: `0 ${u(4)} 0 color-mix(in srgb, var(--palette-black) 30%, transparent)`,
        }"
      >
        <svg :width="u(26)" :height="u(26)" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14l-7 11z" fill="currentColor" /></svg>
        <span>{{ view.floor }}F</span>
      </div>
    </div>
  </div>
</template>
