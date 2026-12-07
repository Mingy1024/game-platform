import { CAMERA, DRAW, ENDING, FLOORS, MECH, NEAR, STEP, TEMP } from "./config";
import { drawnLine, type DriveStyle } from "./drive";
import { BODY_RADIUS, hasWind, solidAt, type Layout, type Vec2 } from "./layouts";
import { buildPath, paceOf, walkTimeline, type Path, type TimedPoint } from "./path";
import { displayTemp, gradeOf, scoreOf, temperatureAfter, tempBand, type Grade, type TempBand } from "./scoring";
import { createFloorSim, drainWalkEvents, stepFloor, tilt, type FallKind, type FloorSim, type WalkEvent } from "./sim";
import { randomSeed, towerFor, type Mode, type Tower } from "./tower";

/**
 * 一局的流程（F1，第 3 版）：
 *   intro（鏡頭升到這一層、層數牌）→ draw（畫線）→ ready（畫好待出發，可以重畫）→ walk（按出發後自動走）
 *   → 走到樓梯口：下一層的 intro … 第 5 層走完迴旋樓梯 → summit（塔頂動畫）→ over（結算）
 *   摔下去 → falling（墜落演出，場景回報沒入雲海後 0.6 秒）→ over；湯灑光 → spilled → over
 * 另外有 paused（記住暫停前的階段；墜落演出中不能暫停，B24）。
 *
 * 時間（C10）：畫線（draw、ready）用實際時間、走路用模擬時間、每次過層固定算 1.6 秒；暫停、差一點慢動作、結局動畫不算。
 * 溫度（C1）：只在走路時降，用走路的模擬時間。
 * 差一點（B19、B20）：模擬發出 near 事件時放慢 0.55 秒（0.25 倍速、前後 0.15 秒漸變）。慢動作只是每個畫面少跑幾步，結果逐步相同。
 * 風的時鐘（B18）：走路時是這一層出發後的模擬秒數；畫線時反覆播放出發後 0～L 秒。沒有風的層是 null。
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
  /** 摔下去時的摔法（結果卡的原因，F10） */
  fall: FallKind | null;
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
  /** 差一點慢動作結束（沒有摔、沒有灑光） */
  | { type: "relief" }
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
  /** 走路時的速度與步伐（B26）；不在走路時是 null */
  speed: number | null;
  pace: 0 | 1 | 2 | 3 | null;
  /** 差一點慢動作的倍速（1 是正常）與畫面暗角強度（0～1） */
  slow: number;
  vignette: number;
  /** 風在吹嗎（只在有風的層） */
  gust: boolean;
  /** 風的時鐘（秒）與週期；這層沒有風是 null（F14） */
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
  path: Path | null = null;
  sim: FloorSim | null = null;
  result: RunResult | null = null;
  /** 開發用：自動駕駛（照近路或遠路、用某種畫法畫線、自動出發）、時間倍率 */
  autopilot = false;
  autoRoute: RouteName = "near";
  autoStyle: DriveStyle = "good";
  timeScale = 1;
  /** 這一層的 intro 還剩幾秒 */
  introLeft: number;
  /** 結局動畫還剩幾秒 */
  endingLeft = 0;
  /** 畫線階段的實際秒數（風的預演用） */
  drawClock = 0;
  /** 差一點慢動作開始後的實際秒數；沒有慢動作是 null */
  slowClock: number | null = null;
  /** 這條線走完要幾秒（風的預演長度用，放開時算好） */
  private walkSeconds = 0;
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

  /** 現在的溫度（C1） */
  get temperature(): number {
    return temperatureAfter(this.walkMs);
  }

  /** 遊戲中途切換「減少動態效果」：之後的過層與結局動畫照新的設定（G6） */
  setReduced(reduced: boolean) {
    this.reduced = reduced;
    if (reduced) {
      this.introLeft = Math.min(this.introLeft, CAMERA.climbReducedSeconds);
      this.endingLeft = Math.min(this.endingLeft, this.phase === "falling" ? ENDING.fallReducedSeconds : 0);
      this.slowClock = null;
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
    this.path = null;
    this.sim = null;
    this.result = null;
    this.slowClock = null;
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
   * 通過的線從和尚的位置開始（起點換成和尚腳下），平滑後就可以出發了。raw 的每一點帶畫線時的時間戳（秒，B7）。
   */
  setLine(raw: TimedPoint[]): LineCheck {
    if (this.phase !== "draw" && this.phase !== "ready") return "short";
    const first = raw[0];
    const last = raw[raw.length - 1];
    let check: LineCheck = "ok";
    if (!first || !last || raw.length < 2) check = "short";
    else if (!this.canStartAt(first)) check = "start";
    else if (!this.reachesGoal(last)) check = "goal";
    let path: Path | null = null;
    if (check === "ok") {
      path = buildPath(withStart(this.layout.start, raw.slice(0, DRAW.maxRawPoints)));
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
    this.walkSeconds = walkTimeline(path).seconds;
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

  /** 出發（E4）：風的時鐘歸零，之後不能停、不能改線 */
  depart(): boolean {
    if (!this.canDepart) return false;
    this.phase = "walk";
    this.pending.push({ type: "depart" });
    return true;
  }

  // ---- 暫停（B24、E7） ----

  /** 墜落演出中不能暫停（B24） */
  get canPause() {
    return this.phase !== "paused" && this.phase !== "over" && this.phase !== "falling";
  }

  pause() {
    if (!this.canPause) return;
    this.resumePhase = this.phase;
    this.phase = "paused";
  }

  resume() {
    if (this.phase !== "paused" || !this.resumePhase) return;
    this.phase = this.resumePhase;
    this.resumePhase = null;
  }

  // ---- 風的時鐘（B18、F14） ----

  get mechPeriod(): number | null {
    return hasWind(this.layout) ? MECH.wind.period : null;
  }

  /** 畫線時預演的長度 L：沒畫線三個週期；畫了線是 max(兩個週期, 路線走完秒數 + 0.6) */
  get loopSeconds(): number {
    const period = this.mechPeriod ?? 1;
    if (!this.path) return 3 * period;
    return Math.max(2 * period, this.walkSeconds + MECH.loopTail);
  }

  /** 風的時鐘（秒）：走路時是出發後的模擬時間，畫線時在 0～L 之間反覆；沒有風是 null */
  get mechClock(): number | null {
    if (this.mechPeriod === null) return null;
    const phase = this.phase === "paused" ? this.resumePhase : this.phase;
    if (phase === "walk" || phase === "falling" || phase === "spilled") return this.sim?.time ?? 0;
    if (phase === "draw" || phase === "ready") return this.drawClock % this.loopSeconds;
    return 0;
  }

  // ---- 時間 ----

  /** 差一點慢動作現在的倍速（B20）：0.15 秒漸變到 0.25 倍、停住、最後 0.15 秒漸變回來，共 0.55 秒 */
  get slowScale(): number {
    const t = this.slowClock;
    if (t === null) return 1;
    const { seconds, scale, ease } = NEAR;
    const k = t < ease ? t / ease : t > seconds - ease ? Math.max(0, (seconds - t) / ease) : 1;
    return 1 - (1 - scale) * k;
  }

  /** 前進 deltaMs 毫秒（真實時間），回傳這段期間的事件 */
  update(deltaMs: number): SessionEvent[] {
    const delta = Math.min(MAX_FRAME_SECONDS, Math.max(0, deltaMs / 1000)) * this.timeScale;
    if (this.phase !== "paused" && this.phase !== "over") {
      // 慢動作只在走路時有效；暫停時慢動作的時鐘也停住
      const scale = this.phase === "walk" ? this.slowScale : 1;
      if (this.slowClock !== null) {
        this.slowClock += delta;
        if (this.slowClock >= NEAR.seconds || this.phase !== "walk") {
          if (this.phase === "walk") this.pending.push({ type: "relief" });
          this.slowClock = null;
        }
      }
      this.acc += delta * scale;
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
      this.setLine(drawnLine(this.layout, this.layout.routes[this.autoRoute], this.autoStyle));
      return;
    }
    if (this.phase === "ready") this.depart();
  }

  private walk() {
    const sim = this.sim;
    if (!sim) return;
    stepFloor(sim);
    this.soup = sim.soup;
    const events = drainWalkEvents(sim);
    // 差一點：開始慢動作（減少動態效果時不放慢，事件照發，畫面只閃一下暗角）
    if (!this.reduced && events.some((e) => e.type === "near")) this.slowClock = 0;
    this.pending.push(...events);
    if (sim.done === "fall") {
      this.phase = "falling";
      // 墜落演出的長度由場景決定（landed()）；場景沒回報時的保底是 fallMaxSeconds
      this.endingLeft = this.reduced ? ENDING.fallReducedSeconds : ENDING.fallMaxSeconds;
      this.outcome = "fall";
      this.slowClock = null;
    } else if (sim.done === "empty") {
      this.phase = "spilled";
      this.endingLeft = this.reduced ? 0 : ENDING.emptySeconds;
      this.outcome = "empty";
    } else if (sim.done === "arrive") {
      this.slowClock = null;
      if (this.index === FLOORS - 1) {
        this.phase = "summit";
        this.endingLeft = this.reduced ? 0 : ENDING.summitSeconds;
        this.outcome = "summit";
        this.pending.push({ type: "summit" });
        // 塔頂動畫看的是這一層的和尚：sim 留著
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

  /** 場景回報：墜落的和尚沒入雲海了，0.6 秒後出結果卡（R 組、G7） */
  landed() {
    if (this.phase !== "falling") return;
    this.endingLeft = Math.min(this.endingLeft, ENDING.fallAfterSea);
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
      fall: this.outcome === "fall" ? (this.sim?.fall ?? "edge") : null,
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
      speed: this.phase === "walk" && sim ? sim.v : null,
      pace: this.phase === "walk" && sim ? paceOf(sim.v) : null,
      slow: this.phase === "walk" ? this.slowScale : 1,
      vignette: this.slowClock === null ? 0 : (1 - this.slowScale) / (1 - NEAR.scale),
      gust: sim?.gust ?? false,
      mechClock: this.mechClock,
      mechPeriod: this.mechPeriod,
      timeMs: this.timeMs,
      result: this.result,
    };
  }
}

/**
 * 路線有沒有穿過實心的東西（牆、柱子、供桌、塔身、樓梯）：每 0.05 單位檢查一次。
 * 和尚身體有寬度，離牆或柱子不到身體半徑也算（不然走過去會擦進牆裡，R8）；起點和終點附近 0.3 單位不算（樓梯口就在樓梯腳前）。
 */
export function crossesSolid(layout: Layout, path: Path): boolean {
  for (let i = 0; i < path.xs.length; i++) {
    const p = { x: path.xs[i]!, z: path.zs[i]! };
    if (solidAt(layout, p)) return true;
    const ends = path.s[i]! < 0.3 || path.s[i]! > path.length - 0.3;
    if (!ends && solidAt(layout, p, BODY_RADIUS)) return true;
  }
  return false;
}

/**
 * 線的起點換成和尚腳下：手指按下的地方離和尚最多 0.9，這一小段的時間用第一段的畫線速度補（不然會算成瞬間移動、速度變最快）。
 */
export function withStart(start: Vec2, raw: TimedPoint[]): TimedPoint[] {
  const first = raw[0];
  if (!first) return [];
  const gap = Math.hypot(first.x - start.x, first.z - start.z);
  // 第一段（約 0.3 單位）的畫線速度
  let along = 0;
  let k = 1;
  while (k < raw.length && along < 0.3) {
    along += Math.hypot(raw[k]!.x - raw[k - 1]!.x, raw[k]!.z - raw[k - 1]!.z);
    k += 1;
  }
  const dt = raw[k - 1]!.t - first.t;
  const speed = along > 1e-6 && dt > 1e-6 ? along / dt : 1;
  return [{ x: start.x, z: start.z, t: first.t - gap / speed }, ...raw];
}
