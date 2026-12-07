import { DONENESS, MAX_FRAME_SECONDS, ORDERS, POWER, ROUND, SCORE, STEP, type InputKind } from "./config";
import { nagFor, newSeed, nextOrder, STREAM, stream, type Order } from "./orders";
import { dishPoints, isFail, judge, multiplierFor, throwOf, type Throw, type Verdict } from "./physics";

/**
 * 一局的流程（B、C、D 組）：下鍋 → 等熟 → 翻面（空中）→ 判定 → 上盤或失敗 → 下一份 … 90 秒到 → 結算。
 * 固定 60 Hz 步進，畫面只負責呼叫 update(毫秒) 和讀 snapshot()；同樣的種子與輸入結果完全相同（G12）。
 * 純邏輯，不依賴 three.js 與 DOM。
 */
export type Phase = "cook" | "air" | "result" | "paused" | "over";

export type Landing = { verdict: Verdict; base: number; points: number; streak: number; multiplier: number; offset: number; rotation: number };

export type RunResult = {
  score: number;
  /** 有判定結果的份數（含 0 分，C13） */
  dishes: number;
  perfects: number;
  longestStreak: number;
  input: InputKind;
  seed: number;
};

export type SessionEvent =
  | { type: "start" }
  | { type: "flip"; throw: Throw }
  | { type: "land"; landing: Landing }
  | { type: "next"; order: Order }
  | { type: "nag"; line: number }
  | { type: "countdown"; second: number }
  | { type: "over"; result: RunResult };

export type Snapshot = {
  phase: Phase;
  /** 暫停前的階段（暫停選單、畫面停格用） */
  resumePhase: Exclude<Phase, "paused">;
  started: boolean;
  /** 剩餘秒數（還沒開始是 90） */
  timeLeft: number;
  score: number;
  order: Order;
  /** 底面熟度 */
  doneness: number;
  holding: boolean;
  charge: number;
  /** 這個階段經過幾秒（空中、判定、上盤的動畫用） */
  phaseTime: number;
  /** 這一份下鍋後經過幾秒 */
  dishTime: number;
  air: { throw: Throw; doneness: number } | null;
  landing: Landing | null;
  streak: number;
  multiplier: number;
  dishes: number;
  /** 正在顯示的催單台詞（0～3）；沒有是 null */
  nag: number | null;
  result: RunResult | null;
};

export class EggCrepeSession {
  seed: number;
  input: InputKind;
  /** 開發與測試：自動在金黃時用剛好的力道翻（docs/acceptance 的 E2E 用） */
  autopilot = false;
  /** 開發與測試：時間倍率 */
  timeScale = 1;

  phase: Phase = "cook";
  private resumePhase: Exclude<Phase, "paused"> = "cook";
  private started = false;
  private elapsed = 0;
  private acc = 0;
  private score = 0;
  private index = 0;
  private order!: Order;
  private doneness = 0;
  private holding = false;
  private charge = 0;
  private phaseTime = 0;
  private dishTime = 0;
  private air: { throw: Throw; doneness: number } | null = null;
  private landing: Landing | null = null;
  private streak = 0;
  private longest = 0;
  private dishes = 0;
  private perfects = 0;
  private nagLine: number | null = null;
  private nagSent = false;
  private result: RunResult | null = null;
  private events: SessionEvent[] = [];
  private orderRandom!: () => number;
  private nagRandom!: () => number;
  private landingRandom!: () => number;

  constructor(input: InputKind, seed: number = newSeed()) {
    this.input = input;
    this.seed = seed;
    this.reset(seed);
  }

  private reset(seed: number) {
    this.seed = seed;
    this.orderRandom = stream(seed, STREAM.orders);
    this.nagRandom = stream(seed, STREAM.nag);
    this.landingRandom = stream(seed, STREAM.landing);
    this.phase = "cook";
    this.resumePhase = "cook";
    this.started = false;
    this.elapsed = 0;
    this.acc = 0;
    this.score = 0;
    this.index = 0;
    this.streak = 0;
    this.longest = 0;
    this.dishes = 0;
    this.perfects = 0;
    this.result = null;
    this.events = [];
    this.serve();
  }

  /** 下一份下鍋 */
  private serve() {
    this.order = nextOrder(this.index, this.orderRandom);
    this.nagLine = nagFor(this.nagRandom);
    this.nagSent = false;
    this.doneness = 0;
    this.holding = false;
    this.charge = 0;
    this.phaseTime = 0;
    this.dishTime = 0;
    this.air = null;
    this.landing = null;
    this.phase = "cook";
  }

  restart(seed: number = newSeed()) {
    const autopilot = this.autopilot;
    const timeScale = this.timeScale;
    this.reset(seed);
    this.autopilot = autopilot;
    this.timeScale = timeScale;
  }

  /** 感測器收不到時改成按住（E4） */
  setInput(input: InputKind) {
    this.input = input;
  }

  private begin() {
    if (this.started) return;
    this.started = true;
    this.events.push({ type: "start" });
  }

  /** 按下開始蓄力（B1）。只有等熟時有用（B17） */
  press(): boolean {
    if (this.phase !== "cook" || this.holding) return false;
    this.holding = true;
    this.charge = 0;
    this.begin();
    return true;
  }

  /** 放開：用蓄的力道翻面 */
  release(): boolean {
    if (!this.holding) return false;
    this.holding = false;
    return this.flip(this.charge);
  }

  /** 指標被取消（例如來電）：不翻，力道歸零 */
  cancelHold() {
    this.holding = false;
    this.charge = 0;
  }

  /** 用某個力道翻面（甩手機直接呼叫，B18）。只有等熟時有用 */
  flip(power: number): boolean {
    if (this.phase !== "cook") return false;
    this.begin();
    const t = throwOf(power, this.order.weight, this.landingRandom());
    this.holding = false;
    this.air = { throw: t, doneness: this.doneness };
    this.phase = "air";
    this.phaseTime = 0;
    this.events.push({ type: "flip", throw: t });
    return true;
  }

  get canPause() {
    return this.phase !== "over" && this.phase !== "paused";
  }

  pause(): boolean {
    if (!this.canPause) return false;
    this.resumePhase = this.phase as Exclude<Phase, "paused">;
    this.phase = "paused";
    this.holding = false;
    this.charge = 0;
    return true;
  }

  resume(): boolean {
    if (this.phase !== "paused") return false;
    this.phase = this.resumePhase;
    return true;
  }

  /** 推進時間（毫秒）。回傳這段期間的事件 */
  update(deltaMs: number): SessionEvent[] {
    const delta = Math.min(MAX_FRAME_SECONDS, Math.max(0, deltaMs / 1000)) * this.timeScale;
    this.acc += delta;
    while (this.acc >= STEP) {
      this.acc -= STEP;
      this.tick();
      if (this.phase === "over" || this.phase === "paused") {
        this.acc = 0;
        break;
      }
    }
    return this.drain();
  }

  /** 取走累積的事件（按下、翻面這些不經過 update 的事件也在這裡） */
  drain(): SessionEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  private tick() {
    if (this.phase === "paused" || this.phase === "over") return;
    if (this.started) {
      const before = ROUND.seconds - this.elapsed;
      this.elapsed += STEP;
      const left = ROUND.seconds - this.elapsed;
      for (let s = ROUND.countdownSeconds; s >= 1; s--) if (before > s && left <= s) this.events.push({ type: "countdown", second: s });
      if (left <= 0) {
        this.finish();
        return;
      }
    }
    this.phaseTime += STEP;
    this.dishTime += STEP;
    if (this.nagLine !== null && !this.nagSent && this.dishTime >= ORDERS.nagDelay) {
      this.nagSent = true;
      this.events.push({ type: "nag", line: this.nagLine });
    }
    if (this.phase === "cook") this.cook();
    else if (this.phase === "air") {
      if (this.phaseTime >= this.air!.throw.airTime) this.land();
    } else if (this.phase === "result") {
      const fail = this.landing ? isFail(this.landing.verdict) : true;
      if (this.phaseTime >= (fail ? ROUND.failSeconds : ROUND.plateSeconds)) {
        this.index += 1;
        this.serve();
        this.events.push({ type: "next", order: this.order });
      }
    }
  }

  private cook() {
    if (this.holding) this.charge = Math.min(POWER.max, this.charge + POWER.chargeRate * STEP);
    this.doneness += DONENESS.rate[this.order.fire] * STEP;
    if (this.doneness >= DONENESS.burnAt) {
      // 放在鍋裡沒翻燒焦（B13）；第一份沒動就燒焦時倒數也從這時開始
      this.doneness = DONENESS.burnAt;
      this.begin();
      this.holding = false;
      this.resolve({ verdict: "burnt", base: 0, points: 0, streak: 0, multiplier: 1, offset: 0, rotation: 0 });
      return;
    }
    if (this.autopilot && this.doneness >= 0.97) this.flip(this.order.weight);
  }

  private land() {
    const air = this.air!;
    const j = judge(air.throw, air.doneness);
    const streak = j.base >= SCORE.streakMin ? this.streak + 1 : 0;
    const points = j.base >= SCORE.streakMin ? dishPoints(j.base, streak) : j.base;
    this.resolve({ verdict: j.verdict, base: j.base, points, streak, multiplier: multiplierFor(streak), offset: air.throw.offset, rotation: air.throw.rotation });
  }

  private resolve(landing: Landing) {
    this.landing = landing;
    this.streak = landing.streak;
    this.longest = Math.max(this.longest, landing.streak);
    this.score += landing.points;
    this.dishes += 1;
    if (landing.verdict === "perfect") this.perfects += 1;
    this.phase = "result";
    this.phaseTime = 0;
    this.events.push({ type: "land", landing });
  }

  private finish() {
    this.elapsed = ROUND.seconds;
    this.holding = false;
    this.phase = "over";
    this.result = { score: this.score, dishes: this.dishes, perfects: this.perfects, longestStreak: this.longest, input: this.input, seed: this.seed };
    this.events.push({ type: "over", result: this.result });
  }

  snapshot(): Snapshot {
    const nagVisible = this.nagLine !== null && this.nagSent && this.dishTime < ORDERS.nagDelay + ORDERS.nagSeconds && this.phase !== "over";
    return {
      phase: this.phase,
      resumePhase: this.phase === "paused" ? this.resumePhase : (this.phase as Exclude<Phase, "paused">),
      started: this.started,
      timeLeft: Math.max(0, ROUND.seconds - this.elapsed),
      score: this.score,
      order: this.order,
      doneness: this.doneness,
      holding: this.holding,
      charge: this.charge,
      phaseTime: this.phaseTime,
      dishTime: this.dishTime,
      air: this.air,
      landing: this.landing,
      streak: this.streak,
      multiplier: multiplierFor(this.streak),
      dishes: this.dishes,
      nag: nagVisible ? this.nagLine : null,
      result: this.result,
    };
  }
}
