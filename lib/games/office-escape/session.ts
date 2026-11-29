import { ELEVATOR_RIDE, EVENT, SEGMENT_COUNT, STEP } from "./config";
import { applyAction, autopilotAction } from "./autopilot";
import { LAYOUT, rollRun, type Dir, type Run } from "./route";
import { Sim, type SimEvent, type SimResult } from "./sim";

/**
 * 一局遊戲的流程控制。純邏輯，不碰畫面：
 * briefing（段落介紹）→ running（奔跑，含突發事件）→ briefing（下一段）……→ finishing（衝出大門歡呼）→ final（結算）
 * 被主管追上時從 running 直接進 final。畫面層只讀 snapshot 並呼叫這裡的方法。
 */
export type Phase = "briefing" | "running" | "finishing" | "final";

export type SessionEvent = SimEvent | { type: "depart"; segment: number } | { type: "restart" } | { type: "final"; result: SimResult };

export type Snapshot = {
  phase: Phase;
  paused: boolean;
  segment: number;
  /** 模擬的狀態，畫面每一格讀取 */
  tick: number;
  z: number;
  x: number;
  speed: number;
  jump: number;
  /** 滑行進度 0–1（沒在滑是 0） */
  slide: number;
  stun: "held" | "trip" | "door" | "gaze" | null;
  /** 耽誤還剩幾個 tick（沒有耽誤時是 0） */
  stunLeft: number;
  /** 主管距離 0–100（R2） */
  chase: number;
  mistakes: number;
  coffee: boolean;
  headphones: boolean;
  dnd: boolean;
  streak: number;
  score: number;
  /** 滑動脫身：還剩幾秒（真實時間，準備時間不算）；沒有事件時是 null */
  eventLeft: number | null;
  /** 滑動脫身的準備時間還剩幾秒（0 表示倒數已經開始）；沒有事件時是 null */
  eventIntro: number | null;
  event: { pool: string; line: number; arrows: Dir[]; progress: number } | null;
  result: SimResult | null;
  /** 搭電梯到大廳的轉場已經播了幾秒（關門 → 下樓 → 開門）；沒在搭電梯是 null。
   *  門板、場景切換、燈光、到站音效都讀這個值，所以不會各自計時而對不上 */
  ride: number | null;
};

/** 搭電梯轉場的總長（秒） */
export const ELEVATOR_RIDE_TOTAL = ELEVATOR_RIDE.close + ELEVATOR_RIDE.ride + ELEVATOR_RIDE.open;

type Listener = () => void;
type EventListener = (event: SessionEvent) => void;

/** 衝出大門歡呼多久之後進結算（秒） */
export const FINISHING_SECONDS = 2.4;
/** 暫停後繼續的緩衝（秒） */
export const RESUME_SECONDS = 1;

export class GameSession {
  readonly run: Run;
  sim: Sim;
  /** 測試用：自動駕駛 */
  autopilot = false;
  /** 測試用：時間倍率 */
  timeScale = 1;
  /** 減少動態效果：脫身期間世界暫停不動（不放慢、沒有慢動作；不會在不能閃避時撞到東西，G6），限時照算 */
  reduceMotion = false;

  private phase: Phase = "briefing";
  private paused = false;
  private accumulator = 0;
  private eventElapsed = 0;
  /** 暫停後繼續：這麼多秒內世界先不前進，玩家來得及把手放回去（E4） */
  private resumeDelay = 0;
  private finishingLeft = 0;
  /** 搭電梯轉場播了幾秒；-1：沒在搭 */
  private rideElapsed = -1;
  private snapshot: Snapshot;
  private listeners = new Set<Listener>();
  private eventListeners = new Set<EventListener>();

  constructor(seed: number) {
    this.run = rollRun(seed);
    this.sim = new Sim(this.run);
    this.snapshot = this.build();
  }

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  onEvent(listener: EventListener): () => void {
    this.eventListeners.add(listener);
    return () => this.eventListeners.delete(listener);
  }
  getSnapshot = (): Snapshot => this.snapshot;

  // ---- 操作 ----
  depart() {
    // 搭電梯轉場播完才能出發（門還關著、還沒到 1 樓）
    if (this.phase !== "briefing" || this.paused || this.rideElapsed >= 0) return;
    this.phase = "running";
    this.accumulator = 0;
    this.emit({ type: "depart", segment: this.sim.segment });
    this.commit();
  }

  /** Enter／空白鍵：段落介紹時出發 */
  advance() {
    if (this.phase === "briefing") this.depart();
  }

  moveLane(direction: -1 | 1) {
    if (this.phase !== "running" || this.paused) return;
    this.sim.moveLane(direction);
    this.flush();
  }
  jump() {
    if (this.phase !== "running" || this.paused) return;
    this.sim.jump();
    this.flush();
  }
  slide() {
    if (this.phase !== "running" || this.paused) return;
    this.sim.slide();
    this.flush();
  }
  /** 滑動脫身：滑一個方向（R7）。準備時間內不算數；滑錯扣 0.5 秒 */
  swipe(dir: Dir) {
    if (this.phase !== "running" || this.paused || !this.sim.event) return;
    if (!this.introDone()) return;
    if (this.sim.swipe(dir) === "miss") this.eventElapsed += EVENT.missPenaltySeconds;
    if (!this.sim.event) this.eventElapsed = 0;
    else if (this.expired()) {
      this.eventElapsed = 0;
      this.sim.escapeTimeout();
    }
    this.flush();
  }

  pause() {
    if (this.paused || this.phase === "final") return;
    this.paused = true;
    this.commit();
  }
  resume() {
    if (!this.paused) return;
    this.paused = false;
    this.accumulator = 0;
    // 緩衝只在奔跑中繼續時需要（段落介紹、搭電梯時世界本來就不動，不要留到出發後才等）
    this.resumeDelay = this.phase === "running" ? RESUME_SECONDS : 0;
    this.commit();
  }
  togglePause() {
    if (this.paused) this.resume();
    else this.pause();
  }

  /** 同一個種子從頭再來（R、暫停選單的重新開始）；再玩一次由畫面層換新的種子建立新的 session */
  restart() {
    this.sim = new Sim(this.run);
    this.phase = "briefing";
    this.paused = false;
    this.accumulator = 0;
    this.eventElapsed = 0;
    this.finishingLeft = 0;
    this.rideElapsed = -1;
    this.resumeDelay = 0;
    this.emit({ type: "restart" });
    this.commit();
  }

  /** 每個畫面更新呼叫一次，dt 是秒 */
  update(dt: number) {
    if (this.paused) return;
    if (this.phase === "finishing") {
      this.finishingLeft -= Math.min(dt, 0.25) * this.timeScale;
      if (this.finishingLeft <= 0) this.toFinal();
      return;
    }
    if (this.rideElapsed >= 0) {
      // 搭電梯轉場：每格最多走 0.1 秒（分頁切回來不會整段跳過），暫停時不走
      this.rideElapsed += Math.min(dt, 0.1) * this.timeScale;
      if (this.rideElapsed >= ELEVATOR_RIDE_TOTAL) this.rideElapsed = -1;
      this.commit();
      return;
    }
    if (this.phase !== "running") return;
    // 分頁切回來時 dt 可能很大：世界最多補 0.25 秒；脫身的限時則算完整的經過時間（最多 1 秒），
    // 畫面很卡（每格超過 0.25 秒）時倒數也不會被拉長
    const raw = Math.min(dt, 1) * this.timeScale;
    const real = Math.min(raw, 0.25 * this.timeScale);
    if (this.resumeDelay > 0) {
      this.resumeDelay -= real;
      return;
    }
    const hadEvent = this.sim.event !== null;
    if (hadEvent && raw > real) this.addEventTime(raw - real);
    // 一步一步消耗真實時間：事件期間世界放慢到 20%（減少動態效果時改成暫停不動、沒有慢動作，G6），
    // 事件在這一格中間出現或結束時，從那一步起換速度；限時以真實時間計，到點立刻算失敗（B11）。
    // 這樣不管一格多長，結果都一樣（和畫面更新率無關）
    let left = real;
    while (left > 1e-12 && this.phase === "running") {
      const active = this.sim.event !== null;
      const factor = active ? (this.reduceMotion ? 0 : EVENT.slowFactor) : 1;
      const need = factor === 0 ? Infinity : (STEP - this.accumulator) / factor;
      if (active) {
        const remain = EVENT.introSeconds + EVENT.limitSeconds - this.eventElapsed;
        if (remain <= Math.min(need, left) + 1e-9) {
          this.accumulator += Math.max(0, remain) * factor;
          left -= Math.max(0, remain);
          this.eventElapsed = 0;
          this.sim.escapeTimeout();
          this.flush();
          continue;
        }
      }
      // 浮點容差：剛好在步長邊界上的時間算走完這一步（不同畫面更新率不會差一步）
      if (need > left + 1e-9) {
        this.accumulator += left * factor;
        if (active) this.eventElapsed += left;
        break;
      }
      left = Math.max(0, left - need);
      if (active) this.eventElapsed += need;
      this.accumulator = 0;
      if (this.autopilot) applyAction(this.sim, autopilotAction(this.sim));
      this.sim.step();
      if (this.sim.event && !active) this.eventElapsed = 0;
      this.flush();
    }
    // 事件在這一格中間才出現：超過 0.25 秒的部分（世界沒補的）也算進脫身的時間，
    // 一次更新 0.5 秒和分兩次 0.25 秒，準備時間剩的一樣
    if (!hadEvent && this.sim.event && raw > real) this.addEventTime(raw - real);
    this.commit();
  }

  // ---- 內部 ----
  /** 脫身的準備時間結束了沒：時間是分格累加的浮點數，邊界留容差，
   *  不同畫面更新率在剛好 1 秒那一格的判定都一樣（輸入判定和畫面共用這個） */
  private introDone() {
    return this.eventElapsed >= EVENT.introSeconds - 1e-9;
  }
  /** 脫身時間到了沒（每格倒數、滑錯扣時共用同一個判定與容差） */
  private expired() {
    return this.eventElapsed >= EVENT.introSeconds + EVENT.limitSeconds - 1e-9;
  }
  /** 脫身的時間多走 seconds 秒，到期立刻算失敗 */
  private addEventTime(seconds: number) {
    this.eventElapsed += seconds;
    if (this.expired()) {
      this.eventElapsed = 0;
      this.sim.escapeTimeout();
      this.flush();
    }
  }

  private flush() {
    const events = this.sim.drain();
    for (const event of events) {
      this.emit(event);
      if (event.type === "segment" && event.index < SEGMENT_COUNT - 1) {
        // 一段結束：下一段的介紹
        this.phase = "briefing";
        this.accumulator = 0;
        // 電梯廳走完＝擠進電梯：先播搭電梯下樓的轉場，播完才顯示大廳的段落介紹
        if (event.index === 2) this.rideElapsed = 0;
      } else if (event.type === "finish") {
        this.phase = "finishing";
        this.finishingLeft = FINISHING_SECONDS;
      } else if (event.type === "caught") {
        this.toFinal();
      }
    }
    if (events.length > 0) this.commit();
  }

  private toFinal() {
    if (this.phase === "final") return;
    this.phase = "final";
    const result = this.sim.result;
    if (result) this.emit({ type: "final", result });
    this.commit();
  }

  private build(): Snapshot {
    const sim = this.sim;
    const event = sim.event;
    return {
      phase: this.phase,
      paused: this.paused,
      segment: sim.segment,
      tick: sim.tick,
      z: sim.z,
      x: sim.x,
      speed: sim.speed,
      jump: sim.jumpProgress,
      slide: sim.slideProgress,
      stun: sim.stun?.kind ?? null,
      stunLeft: sim.stun?.left ?? 0,
      chase: sim.chase,
      mistakes: sim.mistakes,
      coffee: sim.coffeeLeft > 0,
      headphones: sim.headphonesLeft > 0,
      dnd: sim.dnd,
      streak: sim.grazeStreak,
      score: sim.parts.time + sim.parts.graze + sim.parts.event + sim.parts.item,
      eventLeft: event ? Math.max(0, Math.min(EVENT.limitSeconds, EVENT.introSeconds + EVENT.limitSeconds - this.eventElapsed)) : null,
      eventIntro: event ? (this.introDone() ? 0 : EVENT.introSeconds - this.eventElapsed) : null,
      event: event ? { pool: event.pool, line: event.dialogue.line, arrows: event.dialogue.arrows, progress: event.progress } : null,
      result: sim.result,
      ride: this.rideElapsed >= 0 ? this.rideElapsed : null,
    };
  }

  private commit() {
    this.snapshot = this.build();
    for (const listener of this.listeners) listener();
  }

  private emit(event: SessionEvent) {
    for (const listener of this.eventListeners) listener(event);
  }
}

export { LAYOUT };
