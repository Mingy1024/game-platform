<script setup lang="ts">
import type { SceneHandle } from "~/games/egg-crepe-flip/scene";
import { GAME, type GameContext, type GameText } from "~/games/egg-crepe-flip/shared";
import { CrepeSound } from "~/games/egg-crepe-flip/sound";
import type { InputKind } from "@/lib/games/egg-crepe-flip/config";
import type { SaveOutcome } from "@/lib/games/egg-crepe-flip/records";
import { recordRun } from "@/lib/games/egg-crepe-flip/records-store";
import { EggCrepeSession, type Landing, type RunResult, type SessionEvent, type Snapshot } from "@/lib/games/egg-crepe-flip/session";
import { PLATE_SOUND_DELAY, sizzleMix, soundsFor } from "@/lib/games/egg-crepe-flip/sound-mix";
import { isFail } from "@/lib/games/egg-crepe-flip/physics";
import { isTouchDevice, motionAvailable, watchMotion, type MotionPermission, type MotionWatch } from "@/lib/input/motion";
import { reportPlay } from "@/lib/play-count/client";
import { readMe } from "@/lib/account/me-store";
import { FLAGS } from "@/lib/flags";
import { syncNow } from "@/lib/games/egg-crepe-flip/account-sync";
import { fetchMine } from "@/lib/games/egg-crepe-flip/leaderboard-client";
import type { Dictionary } from "@/lib/i18n/dictionaries";
import type { Locale } from "@/lib/i18n/locales";
import { musicOffPref, mutedPref, readMusicOff, readMuted } from "@/lib/sound-pref";

/**
 * 遊戲主畫面。按下「開始煎」後整頁換成這個畫面（網址不變，I4）：
 * 直式的 3D 遊戲框（three.js 場景＋HTML 介面疊在上面）；電腦把遊戲框放在中間，兩側是同一張背景放大模糊（F12）。
 * 畫面上只有計時瓷盤、分數牌、聲音鈕、暫停鈕、點單紙條（F3）；沒有網站選單與廣告（I6）。
 * 操作方式（E 組）：
 * - 手機、拿到感測器權限：握緊手機快速往上抬一下翻面；開始後 1 秒收不到資料改成按住（E4）
 * - 手機沒有感測器或拒絕權限：按住畫面蓄力、放開翻面
 * - 電腦：按住滑鼠左鍵或空白鍵蓄力、放開翻面
 */
const props = defineProps<{ locale: Locale; text: GameText; dict: Dictionary; motion: Promise<MotionPermission> }>();
const emit = defineEmits<{ exit: [] }>();

const HISTORY_FLAG = "eggCrepeFlipGame";
const base = props.dict.preciseStop;
const reduced = useMediaQuery("(prefers-reduced-motion: reduce)");

const touch = typeof window !== "undefined" && isTouchDevice();
const session = shallowRef(new EggCrepeSession(touch ? "hold" : "desktop"));
const snapshot = shallowRef<Snapshot>(session.value.snapshot());
const game = computed<GameContext>(() => ({ session: session.value, snapshot, text: props.text, locale: props.locale }));
provide(GAME, game);

const phase = computed(() => snapshot.value.phase);
const input = ref<InputKind>(session.value.input);
const status = ref<"loading" | "ready" | "error">("loading");
const attempt = ref(0);
/** 手機甩動版的開局提醒（F2）：按「開始煎」關掉之前遊戲不動 */
const calibrating = ref(false);
/** 還沒翻過第一次：顯示下方提示（F5） */
const flipped = ref(false);
const outcome = shallowRef<SaveOutcome | null>(null);
/** 結算時的本週名次（送完成績再讀；讀不到是 null） */
const weekRank = ref<number | null>(null);
const sharing = ref(false);
const stamp = ref<{ id: number; landing: Landing; show: boolean } | null>(null);
/** 最後 10 秒每秒換一次 key，瓷盤數字放大一下（G9） */
const pulse = ref(0);

const canvasEl = useTemplateRef<HTMLDivElement>("canvas");
let scene: SceneHandle | null = null;
let counter = 0;
const timers = new Set<number>();
function later(callback: () => void, ms: number) {
  const timer = window.setTimeout(() => {
    timers.delete(timer);
    callback();
  }, ms);
  timers.add(timer);
}

// ---- 音效：遊戲畫面掛上才建立並載入音檔，離開時關掉（M3） ----
const sound = new CrepeSound(readMuted(), !readMusicOff());
void sound.load();
const muted = usePref(mutedPref);
watch(muted, (value) => sound.setMuted(value));
const musicOff = usePref(musicOffPref);
watch(musicOff, (value) => sound.setMusicOn(!value));
const click = () => sound.play("ui-click.mp3");

// ---- 操作方式：手機先等感測器權限的結果（介紹頁按下時就要了） ----
let motionWatch: MotionWatch | null = null;
function setInput(kind: InputKind) {
  input.value = kind;
  session.value.setInput(kind);
}
if (touch) {
  void props.motion.then((permission) => {
    if (closed) return;
    if (permission === "granted" && motionAvailable()) {
      setInput("motion");
      calibrating.value = true;
    }
  });
}
/** 開局提醒按「開始煎」之後才開始聽感測器 */
function startMotion() {
  stopMotion();
  if (input.value !== "motion") return;
  motionWatch = watchMotion({
    onShake(power) {
      if (calibrating.value || status.value !== "ready") return;
      sound.unlock();
      if (session.value.flip(power)) afterInput();
    },
    onNoData() {
      // 開始後 1 秒收不到資料：改成按住（E4）
      motionWatch = null;
      setInput("hold");
    },
  });
}
function stopMotion() {
  motionWatch?.stop();
  motionWatch = null;
}
function closeCalibrate() {
  calibrating.value = false;
  sound.unlock();
  click();
  startMotion();
}

// ---- 進出遊戲畫面：隱藏網站其他部分、接管返回鍵 ----
const pageRoute = useRoute();
const router = useRouter();
const leaving = ref(false);
let closed = false;
function close() {
  if (closed) return;
  closed = true;
  leaving.value = true;
  emit("exit");
}
const onPopState = () => close();
const hasGameEntry = () => Boolean((window.history.state as Record<string, unknown> | null)?.[HISTORY_FLAG]);
let historyEntry: Promise<unknown> = Promise.resolve();
onMounted(() => {
  document.documentElement.dataset.playing = "1";
  if (!hasGameEntry()) {
    historyEntry = router
      .push({ path: pageRoute.path, query: pageRoute.query, hash: pageRoute.hash, state: { [HISTORY_FLAG]: true }, force: true })
      .catch(() => undefined);
  }
  window.addEventListener("popstate", onPopState);
});
onBeforeUnmount(() => {
  closed = true;
  window.removeEventListener("popstate", onPopState);
  delete document.documentElement.dataset.playing;
  for (const timer of timers) window.clearTimeout(timer);
  stopMotion();
  sound.dispose();
  if (import.meta.dev) {
    const globals = window as unknown as Record<string, unknown>;
    if ((globals.__eggCrepeFlip as { session?: unknown } | undefined)?.session === session.value) delete globals.__eggCrepeFlip;
  }
});

async function exit() {
  if (leaving.value || closed) return;
  leaving.value = true;
  await historyEntry;
  if (closed) return;
  if (hasGameEntry()) window.history.back();
  else close();
}

// ---- 事件 ----
function showStamp(landing: Landing) {
  const id = ++counter;
  stamp.value = { id, landing, show: reduced.value };
  if (!reduced.value)
    requestAnimationFrame(() => {
      if (stamp.value?.id === id) stamp.value = { ...stamp.value, show: true };
    });
  // 彈出 0.22 秒、停 1.1 秒後淡出（G8）
  later(() => {
    if (stamp.value?.id === id) stamp.value = { ...stamp.value, show: false };
  }, 1320);
  later(() => {
    if (stamp.value?.id === id) stamp.value = null;
  }, 1500);
}

function onEvents(events: SessionEvent[]) {
  for (const event of events) {
    if (event.type === "flip") flipped.value = true;
    if (event.type === "land") {
      showStamp(event.landing);
      if (!isFail(event.landing.verdict)) sound.play("plate.mp3", { delay: PLATE_SOUND_DELAY });
    }
    if (event.type === "over") {
      // 時間到：畫面停在上盤途中，還沒播出的切段聲不要播（Codex 審查第 2 輪）
      sound.cancelScheduled();
      finishRun(event.result);
    }
    for (const name of soundsFor(event)) sound.play(name);
  }
}

function finishRun(result: RunResult) {
  stopMotion();
  outcome.value = recordRun({ score: result.score, dishes: result.dishes, input: result.input, achievedAt: Date.now(), longestStreak: result.longestStreak });
  reportPlay("egg-crepe-flip");
  if (result.score > 0) void loadWeekRank(session.value);
}

/** 成績送到伺服器之後讀本週名次（結算顯示、成績圖用）；這段期間重新開始就不用了 */
async function loadWeekRank(owner: EggCrepeSession) {
  weekRank.value = null;
  if (!FLAGS.login || !FLAGS.leaderboard) return;
  if ((await syncNow()) !== "ok" || closed) return;
  const me = readMe();
  const id = me.status === "loggedIn" ? me.playerId : me.status === "loggedOut" && me.guest ? me.guest.playerId : null;
  if (!id) return;
  const mine = await fetchMine("week", id);
  if (closed || owner !== session.value || session.value.phase !== "over" || !mine || mine === "mismatch") return;
  weekRank.value = mine.rank;
}

/** 場景每一格呼叫：推進遊戲時間（開局提醒、載入中不走） */
let lastSecond = 99;
function tick(deltaMs: number): Snapshot {
  const current = session.value;
  if (!calibrating.value && status.value === "ready") onEvents(current.update(deltaMs));
  else onEvents(current.drain());
  const next = current.snapshot();
  snapshot.value = next;
  const cooking = next.phase === "cook";
  sound.setSizzle(sizzleMix(cooking ? next.doneness : null));
  const second = Math.ceil(next.timeLeft);
  if (next.started && second <= 10 && second !== lastSecond && next.phase !== "over" && next.phase !== "paused") pulse.value++;
  lastSecond = second;
  return next;
}

/** 按下、放開、甩動之後馬上更新畫面（不用等下一格） */
function afterInput() {
  onEvents(session.value.drain());
  snapshot.value = session.value.snapshot();
}

// ---- 場景：這時才載入 three.js；按「重試」時重新建立。場景是遊戲的時鐘 ----
onMounted(() =>
  watch(
    [attempt],
    (_, __, onCleanup) => {
      const parent = canvasEl.value;
      if (!parent) return;
      let cancelled = false;
      let handle: SceneHandle | null = null;
      let failed = false;
      status.value = "loading";
      import("~/games/egg-crepe-flip/scene")
        .then(({ createScene }) => {
          if (cancelled) return;
          handle = createScene({
            parent,
            reducedMotion: reduced.value,
            tick,
            onReady: () => {
              if (!cancelled && !failed) status.value = "ready";
            },
            onError: () => {
              failed = true;
              if (!cancelled) status.value = "error";
            },
          });
          scene = handle;
          exposeDev();
        })
        .catch((error) => {
          console.error(error);
          if (!cancelled) status.value = "error";
        });
      const observer = new ResizeObserver(() => handle?.refresh());
      observer.observe(parent);
      onCleanup(() => {
        cancelled = true;
        observer.disconnect();
        handle?.destroy();
        if (scene === handle) scene = null;
      });
    },
    { immediate: true, flush: "post" },
  ),
);
watch(reduced, (value) => scene?.setReducedMotion(value));

/** 開發掛勾：自動測試用（正式版不帶，H9） */
function exposeDev() {
  if (import.meta.dev) (window as unknown as Record<string, unknown>).__eggCrepeFlip = { session: session.value, scene, sound, input, setInput };
}

// ---- 操作 ----
function restart() {
  outcome.value = null;
  weekRank.value = null;
  sharing.value = false;
  stamp.value = null;
  flipped.value = false;
  sound.cancelScheduled();
  session.value.restart();
  sound.setActive(!document.hidden);
  if (input.value === "motion") startMotion();
  snapshot.value = session.value.snapshot();
  exposeDev();
}
function pause() {
  const current = session.value;
  if (!current.canPause || calibrating.value) return;
  current.pause();
  snapshot.value = current.snapshot();
  sound.setActive(false);
}
function resume() {
  session.value.resume();
  snapshot.value = session.value.snapshot();
  sound.setActive(!document.hidden);
}
function togglePause() {
  if (session.value.phase === "paused") resume();
  else pause();
}

const isUi = (event: Event) => (event.target as HTMLElement | null)?.closest?.("[data-ui]") != null;
let pointerId: number | null = null;

function onPointerDown(event: PointerEvent) {
  if (event.pointerType === "mouse" && event.button !== 0) return;
  sound.unlock();
  if (isUi(event) || status.value !== "ready" || calibrating.value) return;
  // 甩手機版不用按畫面（按了沒有作用，避免握手機時誤觸）
  if (input.value === "motion" || pointerId !== null) return;
  if (!session.value.press()) return;
  pointerId = event.pointerId;
  try {
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  } catch {
    // 指標已結束時有些瀏覽器會丟錯誤
  }
  afterInput();
}
function onPointerUp(event: PointerEvent) {
  if (pointerId === null || event.pointerId !== pointerId) return;
  pointerId = null;
  session.value.release();
  afterInput();
}
function onPointerCancel(event: PointerEvent) {
  if (pointerId === null || event.pointerId !== pointerId) return;
  pointerId = null;
  // 例如來電、系統手勢：不翻，力道歸零
  session.value.cancelHold();
  afterInput();
}

// ---- 鍵盤（E6）：空白鍵按住蓄力、放開翻面；Esc 暫停 ----
let spaceHeld = false;
function onKeyDown(event: KeyboardEvent) {
  if (event.metaKey || event.ctrlKey || event.altKey || sharing.value) return;
  const target = event.target as HTMLElement | null;
  const onButton = typeof target?.closest === "function" && target.closest("button, a, input, textarea, select") != null;
  const space = event.key === " " || event.key === "Spacebar";
  if (space && !onButton) event.preventDefault();
  sound.unlock();
  if (event.key === "Escape" && !event.repeat) {
    togglePause();
    return;
  }
  if (!space || onButton || event.repeat || spaceHeld || calibrating.value || status.value !== "ready") return;
  if (session.value.press()) {
    spaceHeld = true;
    afterInput();
  }
}
function onKeyUp(event: KeyboardEvent) {
  const space = event.key === " " || event.key === "Spacebar";
  if (!space || !spaceHeld) return;
  spaceHeld = false;
  session.value.release();
  afterInput();
}
/** 切到背景分頁、視窗失焦：自動暫停（E9） */
function onVisibility() {
  if (document.hidden) {
    pause();
    sound.setActive(false);
  } else sound.setActive(session.value.phase !== "paused");
}
function onBlur() {
  spaceHeld = false;
  pause();
}
onMounted(() => {
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", onBlur);
  document.addEventListener("visibilitychange", onVisibility);
});
onBeforeUnmount(() => {
  window.removeEventListener("keydown", onKeyDown);
  window.removeEventListener("keyup", onKeyUp);
  window.removeEventListener("blur", onBlur);
  document.removeEventListener("visibilitychange", onVisibility);
});

const showHud = computed(() => status.value === "ready" && phase.value !== "over");
const hint = computed(() => {
  if (flipped.value || calibrating.value || status.value !== "ready" || phase.value !== "cook") return null;
  return input.value === "motion" ? props.text.hint.motion : input.value === "hold" ? props.text.hint.hold : props.text.hint.desktop;
});
const keyHints = computed(() => [
  [props.text.stage.flipKey, props.text.stage.flipValue],
  [props.text.stage.pauseKey, "Esc"],
]);
</script>

<template>
  <!-- 掛到 body 底下，蓋住整個網站（頁首、說明、廣告都由 CSS 隱藏） -->
  <Teleport to="body">
    <div data-game-stage data-testid="game-stage" :data-phase="phase" :data-input="input" :data-reduced-motion="reduced" class="ecf-stage fixed inset-0 z-50 flex items-center justify-center overflow-hidden">
      <div class="ecf-backdrop" aria-hidden="true" />
      <div
        class="ecf-frame"
        data-testid="game-frame"
        role="application"
        :aria-label="text.stage.gameLabel"
        @pointerdown="onPointerDown"
        @pointerup="onPointerUp"
        @pointercancel="onPointerCancel"
        @lostpointercapture="onPointerCancel"
        @contextmenu.prevent
      >
        <div ref="canvas" class="absolute inset-0" data-testid="scene" />

        <CrepeHud v-if="showHud" :labels="base.stage" :hint="hint" :stamp="stamp" :pulse="pulse" :reduced="reduced" @pause="togglePause(); click()" />

        <CrepeCalibrate v-if="calibrating && status === 'ready'" @start="closeCalibrate" />

        <CrepePause
          v-if="phase === 'paused' && status === 'ready'"
          :base="base.pause"
          @resume="
            resume();
            click();
          "
          @restart="
            click();
            restart();
          "
          @back="
            click();
            exit();
          "
        />
        <CrepeFinal
          v-if="phase === 'over' && snapshot.result"
          :outcome="outcome"
          :week-rank="weekRank"
          :account="dict.account"
          :base="base"
          @joined="loadWeekRank(session)"
          @share="
            sharing = true;
            click();
          "
          @again="
            click();
            restart();
          "
          @back="
            click();
            exit();
          "
        />

        <div v-if="status === 'loading'" data-ui class="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[var(--crepe-wood)] text-[var(--crepe-cream)]" role="status">
          <span class="ps-spinner size-10 rounded-full border-4 border-[var(--crepe-cream)]/20 border-t-[var(--crepe-egg)]" />
          <p class="font-bold">{{ text.stage.loading }}</p>
        </div>
        <div v-if="status === 'error'" data-ui class="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[var(--crepe-wood)] p-6 text-center text-[var(--crepe-cream)]" role="alert" data-testid="game-error">
          <p class="text-xl font-extrabold">{{ base.stage.errorTitle }}</p>
          <p class="text-[var(--crepe-dim)]">{{ base.stage.errorBody }}</p>
          <button type="button" class="ecf-btn press mt-2 min-h-12 rounded-full px-8 text-lg font-bold" @click="attempt++">
            {{ base.stage.retry }}
          </button>
          <button type="button" class="min-h-11 cursor-pointer px-4 font-bold underline" @click="exit">{{ base.stage.back }}</button>
        </div>
      </div>

      <CrepeShare v-if="sharing && outcome && snapshot.result" :text="text" :base="base" :locale="locale" :result="snapshot.result" :new-record="outcome.newBest" :week-rank="weekRank" @close="sharing = false" />

      <dl class="ecf-keys" :aria-label="text.stage.controls">
        <div v-for="[label, key] in keyHints" :key="label" class="flex items-center gap-2">
          <dt><kbd>{{ key }}</kbd></dt>
          <dd>{{ label }}</dd>
        </div>
      </dl>
    </div>
  </Teleport>
</template>
