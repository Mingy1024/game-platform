<script setup lang="ts">
import { ELEVATOR_ART, useGame } from "~/games/office-escape/shared";
import { ELEVATOR_RIDE } from "@/lib/games/office-escape/config";

/**
 * 搭電梯到大廳的轉場（2026-11-30 依試玩回饋新增，同日改用 Codex 生成的車廂與門板圖）：
 * 1. 關門：鏡頭從電梯廳退進車廂（車廂內景從放大淡入到原尺寸），兩扇不鏽鋼門從兩側關上。
 * 2. 下樓：門上的樓層燈從 12 跳到 1、箭頭閃爍，門板上的燈光反射往上流動，畫面輕微晃動。
 * 3. 開門：到 1 樓「叮」、樓層燈轉白，門打開後鏡頭推出車廂，看到的就是大廳。
 * 減少動態效果：不晃、不推拉鏡頭、門不滑動（門板淡入淡出）、反光不流動、箭頭不閃。
 * 計時在 GameSession（snapshot.ride）：場景換成大廳（scene.ts 的 afterElevator）、燈光、到站音效都讀同一個值，
 * 門完全關上之後才換成大廳，不會偷看到下一段；暫停時一起停。
 */
const props = defineProps<{ ride: number; reduced: boolean }>();
const emit = defineEmits<{ arrive: [] }>();
const game = useGame();
const text = computed(() => game.value.text);
const { close: CLOSE, ride: RIDE, open: OPEN } = ELEVATOR_RIDE;

/** 車廂圖裡門口（已去背）與樓層顯示器的位置，單位是圖的百分比（圖 1024×1536 量出來的） */
const OPENING = { left: 24.02, right: 24.02, top: 26.3, bottom: 16.41 };
const DISPLAY = { left: 35.5, width: 29, top: 18.2, height: 4.5 };
/** 鏡頭在電梯廳時的放大倍率：門口大約蓋滿整個畫面 */
const ZOOM_OUT = 1.9;

// 車廂圖還沒載好或載入失敗：整個框改成不鏽鋼底色（門口一樣被遮住），換景不會露出來
const carReady = ref(false);
const carImage = ref<HTMLImageElement | null>(null);
onMounted(() => {
  const image = carImage.value;
  if (image?.complete && image.naturalWidth > 0) carReady.value = true;
});

// 到 1 樓「叮」一聲（只響一次）
watch(
  () => props.ride >= CLOSE + RIDE,
  (arrived) => arrived && emit("arrive"),
  { immediate: true },
);

const clamp = (k: number) => Math.min(1, Math.max(0, k));
const easeOut = (k: number) => 1 - (1 - clamp(k)) ** 3;
const easeInOut = (k: number) => {
  const x = clamp(k);
  return x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2;
};

const view = computed(() => {
  const t = props.ride;
  const opening = t - CLOSE - RIDE;
  // 門：0 開著、1 關上（關門比鏡頭慢一點起步，先看到車廂再看到門關）
  const shut = t < CLOSE ? easeInOut((t / CLOSE - 0.2) / 0.8) : opening < 0 ? 1 : 1 - easeInOut(opening / (OPEN * 0.75));
  // 鏡頭：0 在車廂裡、1 在電梯廳（門口蓋滿畫面）
  const out = t < CLOSE ? 1 - easeOut(t / (CLOSE * 0.8)) : opening < 0 ? 0 : easeInOut((opening / OPEN - 0.35) / 0.65);
  const ride = clamp((t - CLOSE) / RIDE);
  const floor = Math.max(1, Math.round(12 - 11 * ride));
  const moving = ride > 0 && ride < 1;
  const still = props.reduced;
  return {
    shut,
    floor,
    moving,
    scale: still ? 1 : 1 + (ZOOM_OUT - 1) * out,
    // 淡入淡出只在鏡頭最外側那段，門口外的電梯廳／大廳是 3D 場景本身
    carOpacity: clamp((1 - out) / 0.35),
    shake: moving && !still ? Math.sin(t * 47) * 0.12 + Math.sin(t * 13) * 0.08 : 0,
    // 燈光反射往上流動（下樓的感覺）：0～1 循環
    sweep: moving && !still ? ((t - CLOSE) * 1.6) % 1 : -1,
    // 下樓中箭頭閃爍（減少動態效果時常亮）
    arrowOn: !moving || still || (t * 3) % 1 < 0.6,
    // 門往兩側滑開的比例（0 關上）；減少動態效果時門不滑動，改成門板淡入淡出
    doorOffset: still ? 0 : 1 - shut,
    doorOpacity: still ? shut : 1,
  };
});

const pct = (value: number) => `${value}%`;
</script>

<template>
  <div class="oe-elevator pointer-events-none absolute inset-0 overflow-hidden" role="status" :aria-label="text.hud.elevatorRide" data-testid="elevator-ride" :data-floor="view.floor">
    <div
      class="oe-elevator-car absolute"
      :style="{
        opacity: view.carOpacity,
        background: carReady ? undefined : 'var(--office-steel-deep)',
        transform: `translate(-50%, calc(-50% + ${view.shake}cqh)) scale(${view.scale})`,
        transformOrigin: `50% ${OPENING.top + (100 - OPENING.top - OPENING.bottom) / 2}%`,
      }"
    >
      <!-- 門口：兩扇門在裡面滑動，車廂圖蓋在上面遮住門的外緣 -->
      <div class="absolute overflow-hidden" :style="{ left: pct(OPENING.left - 0.4), right: pct(OPENING.right - 0.4), top: pct(OPENING.top - 0.4), bottom: pct(OPENING.bottom - 0.4) }">
        <div
          v-for="side in [-1, 1]"
          :key="side"
          class="oe-elevator-door absolute inset-y-0"
          :style="{
            width: '50.5%',
            left: side < 0 ? 0 : '49.5%',
            transform: `translateX(${view.doorOffset * side * 101}%)`,
            opacity: view.doorOpacity,
          }"
        >
          <!-- 右門用同一張門板左右翻轉（黑色膠條都在門縫那側） -->
          <div class="absolute inset-0 bg-[length:100%_100%]" :style="{ backgroundColor: 'var(--office-steel)', backgroundImage: `url(${ELEVATOR_ART.door})`, transform: side > 0 ? 'scaleX(-1)' : undefined }" />
          <div v-if="view.sweep >= 0" class="oe-elevator-sweep absolute inset-x-0" :style="{ top: `${100 - view.sweep * 140}%` }" />
        </div>
        <!-- 兩扇門中間的接縫陰影 -->
        <div class="oe-elevator-seam absolute inset-y-0" :style="{ opacity: view.shut ** 4 * view.doorOpacity }" />
      </div>
      <img ref="carImage" :src="ELEVATOR_ART.car" alt="" :style="{ visibility: carReady ? 'visible' : 'hidden' }" class="absolute inset-0 h-full w-full select-none" draggable="false" decoding="async" @load="carReady = true" >
      <div
        class="oe-elevator-display absolute flex items-center justify-center tabular-nums"
        data-testid="elevator-floor"
        :data-moving="view.moving"
        :style="{ left: pct(DISPLAY.left), width: pct(DISPLAY.width), top: pct(DISPLAY.top), height: pct(DISPLAY.height) }"
      >
        <svg class="oe-elevator-arrow" :style="{ opacity: view.arrowOn ? 1 : 0.15 }" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14l-7 11z" fill="currentColor" /></svg>
        <span>{{ view.floor }}F</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.oe-elevator {
  container-type: size;
}
/* 車廂圖 2:3，像 background-size: cover 一樣蓋滿遊戲框（3:4～6:13 都只裁邊） */
.oe-elevator-car {
  left: 50%;
  top: 50%;
  aspect-ratio: 2 / 3;
  width: max(100cqw, 66.667cqh);
  container-type: size;
  will-change: transform, opacity;
}
.oe-elevator-door {
  will-change: transform;
}
.oe-elevator-sweep {
  height: 40%;
  background: linear-gradient(180deg, transparent, color-mix(in srgb, var(--palette-white) 22%, transparent) 50%, transparent);
  mix-blend-mode: screen;
}
.oe-elevator-seam {
  left: 50%;
  width: 1.2%;
  transform: translateX(-50%);
  background: linear-gradient(90deg, transparent, color-mix(in srgb, var(--palette-black) 55%, transparent) 50%, transparent);
}
.oe-elevator-display {
  gap: 1.2cqw;
  color: var(--stage-on);
  font-size: 3.3cqh;
  font-weight: 900;
  letter-spacing: 0.04em;
  text-shadow: 0 0 1.2cqh color-mix(in srgb, var(--stage-on) 60%, transparent);
}
.oe-elevator-display[data-moving="true"] {
  color: var(--office-amber);
  text-shadow: 0 0 1.2cqh color-mix(in srgb, var(--office-amber) 75%, transparent);
}
.oe-elevator-arrow {
  width: 2.6cqh;
  height: 2.6cqh;
}
</style>
