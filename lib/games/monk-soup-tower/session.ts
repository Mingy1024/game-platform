import { CAMERA, DRAW, ENDING, FLOORS, MECH, STEP, TEMP, WALK } from "./config";
import { mechanismPeriod, solidAt, type Layout, type Vec2 } from "./layouts";
import { buildPath, routeLine, type Path } from "./path";
import { displayTemp, gradeOf, scoreOf, temperatureAfter, tempBand, type Grade, type TempBand } from "./scoring";
import { createFloorSim, drainWalkEvents, secondsFor, stepFloor, tilt, type FloorSim, type WalkEvent } from "./sim";
import { randomSeed, towerFor, type Mode, type Tower } from "./tower";

/**
 * 一局的流程（F1，第 2 版）：
 *   intro（鏡頭升到這一層、層數牌）→ draw（畫線）→ ready（畫好待出發，可以重畫）→ walk（按出發後自動走）
 *   → 走到樓梯口：下一層的 intro … 第 5 層走完迴旋樓梯 → summit（塔頂動畫）→ over（結算）
 *   摔下去 → falling（慢動作 0.6 秒）→ over；湯灑光 → spilled → over
 * 另外有 paused（記住暫停前的階段）。
 *
 * 時間（C9）：畫線（draw、ready）用實際時間、走路用模擬時間（快轉不會縮短）、每次過層固定算 1.6 秒；暫停、結局動畫不算。
 * 溫度（C1）：只在走路時降，用走路的模擬時間；被屋簷噴到另外降 5℃。
 * 快轉（B18）：走路時每個畫面多跑一倍模擬步數，結果逐步相同；每層出發時重設成 1×。
 * 機關時鐘（B19）：走路時是這一層出發後的模擬秒數；畫線時反覆播放出發後 0～L 秒。
 * 純邏輯，不碰 DOM 與真實時間。
 */
export type Phase = "intro" | "draw" | "ready" | "walk" | "summit" | "falling" | "spilled" | "paused" | "over";
export type Outcome = "summit" | "fall" | "empty";
/** 放開時的檢查：start 起點不在和尚腳下、goal 沒畫到樓梯口、blocked 穿過牆或柱子、short 太短 */
export type LineCheck = "ok" | "start" | "goal" | "blocked" | "short";
export type RouteName = "near" | "far";

export type RunResult = {
  mode: Mode;
  seed: number | null;
  outcome: Outcome;
  /** 到第幾層（送達塔頂是 5） */
  floor: number;
  /** 剩下的湯（千分比，整數） */
  soup: number;
  timeMs: number;
  /** 送到時的溫度（1 位小數，無條件捨去） */
  temp: number;
  band: TempBand;
  /** 失敗時沒有分數（C8） */
  score: number | null;
  grade: Grade | null;
};

export type SessionEvent =
  | WalkEvent
  | { type: "floor"; floor: number }
  | { type: "depart" }
  | { type: "cold" }
  | { type: "summit" }
  | { type: "over"; result: RunResult };

export type Snapshot = {
  phase: Phase;
  /** 暫停時：暫停前的階段 */
  resumePhase: Phase | null;
  /** 第幾層（1～5） */
  floor: number;
  soup: number;
  temp: number;
  cold: boolean;
  /** 湯面傾斜（給 HUD 的碗） */
  lat: number;
  lon: number;
  tilt: number;
  hasLine: boolean;
  /** 快轉開著嗎 */
  fast: boolean;
  /** 機關時鐘（秒）與週期；這層沒有機關是 null（F14） */
  mechClock: number | null;
  mechPeriod: number | null;
  timeMs: number;
  result: RunResult | null;
};

const MAX_FRAME_SECONDS = 0.1;
const AUTO_DRAW_SECONDS = 0.8;
const CLIMB_TICKS = Math.round(CAMERA.climbSeconds * 60);

export class MonkSession {
  tower: Tower;
  phase: Phase = "intro";
  resumePhase: Phase | null = null;
  /** 第幾層（0 起算） */
  index = 0;
  /** 剩下的湯（千分比，浮點數；結算時取整數） */
  soup = 1000;
  /** 計時的步數（C9） */
  ticks = 0;
  /** 走路的模擬步數（溫度用，C1） */
  walkTicks = 0;
  /** 之前幾層被噴到降的溫度 */
  chill = 0;
  path: Path | null = null;
  sim: FloorSim | null = null;
  /** 快轉（B18） */
  fast = false;
  result: RunResult | null = null;
  /** 開發用：自動駕駛（照近路或遠路畫線、自動出發）、時間倍率 */
  autopilot = false;
  autoRoute: RouteName = "near";
  timeScale = 1;
  /** 這一層的 intro 還剩幾秒 */
  introLeft: number;
  /** 結局動畫還剩幾秒 */
  endingLeft = 0;
  /** 畫線階段的實際秒數（機關預演用） */
  drawClock = 0;
  private acc = 0;
  private autoDraw = 0;
  private pending: SessionEvent[] = [];
  private wasCold = false;
  private outcome: Outcome = "summit";

  constructor(
    readonly mode: Mode = "fixed",
    seed: number | null = null,
    private reduced = false,
    private readonly seedOf: () => number = randomSeed,
  ) {
    this.tower = towerFor(mode, mode === "random" ? (seed ?? seedOf()) : null);
    this.introLeft = this.introSeconds();
    this.pending.push({ type: "floor", floor: 1 });
  }

  get layout(): Layout {
    return this.tower.floors[this.index]!;
  }

  get floor(): number {
    return this.index + 1;
  }

  get timeMs(): number {
    return Math.round((this.ticks * 1000) / 60);
  }

  /** 走路的模擬時間（毫秒） */
  get walkMs(): number {
    return (this.walkTicks * 1000) / 60;
  }

  /** 現在的溫度（C1、B22） */
  get temperature(): number {
    return temperatureAfter(this.walkMs, this.chill + (this.sim?.chill ?? 0));
  }

  /** 遊戲中途切換「減少動態效果」：之後的過層與結局動畫照新的設定（G6） */
  setReduced(reduced: boolean) {
    this.reduced = reduced;
    if (reduced) {
      this.introLeft = Math.min(this.introLeft, CAMERA.climbReducedSeconds);
      this.endingLeft = 0;
    }
  }

  private introSeconds() {
    return this.reduced ? CAMERA.climbReducedSeconds : CAMERA.climbSeconds;
  }

  /** 重新開始：同一種模式。隨機模式換一座新塔，除非 sameTower（結算的「再爬一次」挑戰同一座塔時） */
  restart(sameTower = false) {
    const seed = this.mode === "random" ? (sameTower ? this.tower.seed : this.seedOf()) : null;
    this.tower = towerFor(this.mode, seed);
    this.phase = "intro";
    this.resumePhase = null;
    this.index = 0;
    this.soup = 1000;
    this.ticks = 0;
    this.walkTicks = 0;
    this.chill = 0;
    this.path = null;
    this.sim = null;
    this.fast = false;
    this.result = null;
    this.introLeft = this.introSeconds();
    this.endingLeft = 0;
    this.drawClock = 0;
    this.acc = 0;
    this.autoDraw = 0;
    this.wasCold = false;
    this.pending = [{ type: "floor", floor: 1 }];
  }

  // ---- 畫線（B1–B4） ----

  /** 按下的這一點能不能開始畫：要在和尚腳下 0.9 單位內，而且還沒出發 */
  canStartAt(p: Vec2): boolean {
    if (this.phase !== "draw" && this.phase !== "ready") return false;
    const s = this.layout.start;
    return Math.hypot(p.x - s.x, p.z - s.z) <= DRAW.startRadius;
  }

  /** 終點在不在樓梯口的金色圓圈裡 */
  reachesGoal(p: Vec2): boolean {
    const g = this.layout.goal;
    return Math.hypot(p.x - g.x, p.z - g.z) <= DRAW.goalRadius;
  }

  /** 開始畫新的一條線：舊的線清掉 */
  beginLine() {
    if (this.phase !== "draw" && this.phase !== "ready") return;
    this.path = null;
    this.sim = null;
    this.phase = "draw";
  }

  /**
   * 放開手指：檢查這條線。起點不在和尚腳下（start）、終點沒進樓梯口（goal）、穿過牆或柱子（blocked）、太短（short）都清掉線。
   * 通過的線從和尚的位置開始（起點換成和尚腳下），平滑後就可以出發了。
   */
  setLine(raw: Vec2[]): LineCheck {
    if (this.phase !== "draw" && this.phase !== "ready") return "short";
    const first = raw[0];
    const last = raw[raw.length - 1];
    let check: LineCheck = "ok";
    if (!first || !last || raw.length < 2) check = "short";
    else if (!this.canStartAt(first)) check = "start";
    else if (!this.reachesGoal(last)) check = "goal";
    let path: Path | null = null;
    if (check === "ok") {
      path = buildPath([{ ...this.layout.start }, ...raw.slice(0, DRAW.maxRawPoints)]);
      if (crossesSolid(this.layout, path)) check = "blocked";
    }
    if (check !== "ok" || !path) {
      this.path = null;
      this.sim = null;
      this.phase = "draw";
      return check;
    }
    this.path = path;
    this.sim = createFloorSim(this.layout, path, this.soup);
    this.phase = "ready";
    return "ok";
  }

  /** 重畫（R 鍵、重畫鈕）：只有還沒出發的時候可以（B4） */
  redraw(): boolean {
    if (this.phase !== "ready") return false;
    this.path = null;
    this.sim = null;
    this.phase = "draw";
    return true;
  }

  get canRedraw() {
    return this.phase === "ready";
  }

  get canDepart() {
    return this.phase === "ready" && this.sim !== null;
  }

  /** 出發（E3）：機關時鐘歸零、快轉重設成 1×，之後不能停、不能改線 */
  depart(): boolean {
    if (!this.canDepart) return false;
    this.phase = "walk";
    this.fast = false;
    this.pending.push({ type: "depart" });
    return true;
  }

  /** 快轉開關（E4）：只有走路時有用 */
  setFast(fast: boolean): boolean {
    if (this.phase !== "walk") return false;
    this.fast = fast;
    return true;
  }

  // ---- 暫停（B17、E6） ----

  pause() {
    if (this.phase === "paused" || this.phase === "over") return;
    this.resumePhase = this.phase;
    this.phase = "paused";
  }

  resume() {
    if (this.phase !== "paused" || !this.resumePhase) return;
    this.phase = this.resumePhase;
    this.resumePhase = null;
  }

  // ---- 機關時鐘（B19、F14） ----

  get mechPeriod(): number | null {
    return mechanismPeriod(this.layout);
  }

  /** 畫線時預演的長度 L：沒畫線三個週期；畫了線是 max(兩個週期, 路線走完秒數 + 0.6) */
  get loopSeconds(): number {
    const period = this.mechPeriod ?? 1;
    if (!this.path) return 3 * period;
    return Math.max(2 * period, secondsFor(this.path.length) + MECH.loopTail);
  }

  /** 機關時鐘（秒）：走路時是出發後的模擬時間，畫線時在 0～L 之間反覆；沒有機關是 null */
  get mechClock(): number | null {
    if (this.mechPeriod === null) return null;
    const phase = this.phase === "paused" ? this.resumePhase : this.phase;
    if (phase === "walk" || phase === "falling" || phase === "spilled") return this.sim?.time ?? 0;
    if (phase === "draw" || phase === "ready") return this.drawClock % this.loopSeconds;
    return 0;
  }

  // ---- 時間 ----

  /** 前進 deltaMs 毫秒（真實時間），回傳這段期間的事件 */
  update(deltaMs: number): SessionEvent[] {
    const delta = Math.min(MAX_FRAME_SECONDS, Math.max(0, deltaMs / 1000)) * this.timeScale;
    if (this.phase !== "paused" && this.phase !== "over") {
      this.acc += delta * (this.phase === "walk" && this.fast ? WALK.fastForward : 1);
      let guard = 0;
      while (this.acc >= STEP && guard++ < 20000) {
        this.acc -= STEP;
        this.tick();
        // tick 可能讓這一局結束（over）：之後的時間不再前進
        if ((this.phase as Phase) === "over") break;
      }
    }
    const events = this.pending;
    this.pending = [];
    return events;
  }

  /** 前進一步（1/60 秒） */
  private tick() {
    switch (this.phase) {
      case "intro":
        this.introLeft -= STEP;
        if (this.introLeft <= 0) {
          this.phase = "draw";
          this.drawClock = 0;
        }
        return;
      case "draw":
      case "ready":
        this.ticks += 1;
        this.drawClock += STEP;
        if (this.autopilot) this.autoplayDraw();
        return;
      case "walk":
        this.ticks += 1;
        this.walkTicks += 1;
        this.walk();
        this.watchCold();
        return;
      case "summit":
      case "falling":
      case "spilled":
        this.endingLeft -= STEP;
        if (this.endingLeft <= 0) this.finish();
        return;
      default:
        return;
    }
  }

  private watchCold() {
    const cold = this.temperature < TEMP.cold;
    if (cold && !this.wasCold) this.pending.push({ type: "cold" });
    this.wasCold = cold;
  }

  private autoplayDraw() {
    if (this.phase === "draw") {
      this.autoDraw += STEP;
      if (this.autoDraw < AUTO_DRAW_SECONDS) return;
      this.autoDraw = 0;
      this.setLine(routeLine(this.layout.routes[this.autoRoute]));
      return;
    }
    if (this.phase === "ready") this.depart();
  }

  private walk() {
    const sim = this.sim;
    if (!sim) return;
    stepFloor(sim);
    this.soup = sim.soup;
    this.pending.push(...drainWalkEvents(sim));
    if (sim.done === "fall") {
      this.phase = "falling";
      this.endingLeft = this.reduced ? 0 : ENDING.fallSeconds;
      this.outcome = "fall";
    } else if (sim.done === "empty") {
      this.phase = "spilled";
      this.endingLeft = this.reduced ? 0 : ENDING.emptySeconds;
      this.outcome = "empty";
    } else if (sim.done === "arrive") {
      this.fast = false;
      this.chill += sim.chill;
      if (this.index === FLOORS - 1) {
        this.phase = "summit";
        this.endingLeft = this.reduced ? 0 : ENDING.summitSeconds;
        this.outcome = "summit";
        this.pending.push({ type: "summit" });
        // 塔頂動畫看的是這一層的和尚：sim 留著，但溫度不再重複算這一層的噴水
        this.sim = { ...sim, chill: 0 };
      } else {
        this.index += 1;
        this.path = null;
        this.sim = null;
        this.phase = "intro";
        this.introLeft = this.introSeconds();
        // 過層固定算 1.6 秒（減少動態效果時鏡頭比較快，但時間一樣，同分比時間才公平）
        this.ticks += CLIMB_TICKS;
        this.pending.push({ type: "floor", floor: this.floor });
      }
    }
  }

  /** 結算（結局動畫結束時；測試也可以直接呼叫跳過動畫） */
  finish() {
    if (this.phase !== "summit" && this.phase !== "falling" && this.phase !== "spilled") return;
    const timeMs = this.timeMs;
    const soup = Math.max(0, Math.round(this.soup));
    const success = this.outcome === "summit";
    const temp = displayTemp(this.temperature);
    const score = success ? scoreOf(soup, temp) : null;
    this.result = {
      mode: this.mode,
      seed: this.tower.seed,
      outcome: this.outcome,
      floor: this.floor,
      soup: this.outcome === "empty" ? 0 : soup,
      timeMs,
      temp,
      band: tempBand(temp),
      score,
      grade: score === null ? null : gradeOf(score),
    };
    this.phase = "over";
    this.pending.push({ type: "over", result: this.result });
  }

  snapshot(): Snapshot {
    const sim = this.sim;
    const temperature = this.temperature;
    return {
      phase: this.phase,
      resumePhase: this.resumePhase,
      floor: this.floor,
      soup: Math.max(0, this.soup),
      temp: displayTemp(temperature),
      cold: temperature < TEMP.cold,
      lat: sim?.lat ?? 0,
      lon: sim?.lon ?? 0,
      tilt: sim ? tilt(sim) : 0,
      hasLine: this.path !== null,
      fast: this.fast,
      mechClock: this.mechClock,
      mechPeriod: this.mechPeriod,
      timeMs: this.timeMs,
      result: this.result,
    };
  }
}

/** 路線有沒有穿過實心的東西（牆、柱子、供桌、塔身、樓梯）：每 0.05 單位檢查一次 */
export function crossesSolid(layout: Layout, path: Path): boolean {
  for (let i = 0; i < path.xs.length; i++) if (solidAt(layout, { x: path.xs[i]!, z: path.zs[i]! })) return true;
  return false;
}
