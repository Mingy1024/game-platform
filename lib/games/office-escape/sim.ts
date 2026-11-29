import { CHASE, DELAY, HIT, LANES, MOVE, SCORE, SEGMENT_COUNT, SEGMENTS, STEP, STOP_BEFORE_M, TICKS_PER_SECOND, type Lane } from "./config";
import { ELEVATOR_DEPTH, GAZE_LENGTH, HOLDS, JUMPABLE, LAYOUT, SLIDEABLE, gazeLane, openDoorLane, type Dialogue, type Dir, type LinePool, type Run } from "./route";
import { chasePoints, endingFor, escapePoints, grazePoints, metersLeft, timeScore, totalScore, type Ending, type ScoreParts } from "./scoring";

/**
 * 一局的模擬（固定 1/120 秒步長）。純邏輯：同一個種子加上同樣的操作序列，結果完全相同（B4）。
 * 時鐘用步長數（整數）計算，邊界判斷沒有浮點誤差。
 * 2026-11-29 改版：撞到不再讓時鐘往前跳，改成主管從後面追（主管距離歸零＝加班結局）；新增滑行；突發事件改成滑動脫身。
 */
export type Stun = { kind: "held" | "trip" | "door" | "gaze"; left: number };
export type PendingEvent = { pool: LinePool; dialogue: Dialogue; segment: number; /** 已經滑對幾個箭頭 */ progress: number };

export type SimEvent =
  | { type: "lane"; to: Lane }
  | { type: "jump" }
  | { type: "land" }
  | { type: "slide" }
  | { type: "graze"; streak: number; points: number }
  | { type: "hit"; kind: "held" | "trip"; id: number }
  | { type: "door"; passed: boolean; lane: Lane }
  | { type: "gaze" }
  | { type: "pickup"; item: "coffee" | "headphones" | "dnd"; id: number }
  | { type: "blocked"; by: "dnd" | "headphones" }
  | { type: "event"; event: PendingEvent }
  | { type: "escape-step"; index: number }
  | { type: "escape-miss"; index: number }
  | { type: "escape"; success: boolean; points: number; reason?: "wrong" | "timeout" }
  | { type: "chase"; distance: number; delta: number }
  | { type: "segment"; index: number; time: number; timeScore: number }
  | { type: "reader" }
  | { type: "finish"; ending: Ending }
  | { type: "caught"; metersLeft: number };

const JUMP_TICKS = Math.round(MOVE.jumpSeconds * TICKS_PER_SECOND);
const SLIDE_TICKS = Math.round(MOVE.slideSeconds * TICKS_PER_SECOND);
const LANE_TICKS = Math.round(MOVE.laneSeconds * TICKS_PER_SECOND);
const round6 = (n: number) => Math.round(n * 1e6) / 1e6;
const HIT_DX = round6(HIT.player + HIT.obstacle);
const GRAZE_DX = round6(HIT_DX + HIT.graze);
const sec = (n: number) => Math.round(n * TICKS_PER_SECOND);
/** 橫向距離（線寬單位），取到 6 位小數：邊界值（剛好 0.3）不被浮點誤差影響（C2） */
const lateral = (lane: number, x: number) => Math.round(Math.abs(lane - x) * 1e6) / 1e6;
/** 沒被耽誤時每一步拉開的主管距離 */
const CHASE_PER_TICK = CHASE.perSecond / TICKS_PER_SECOND;

export type SimResult = {
  ending: Ending;
  hidden: boolean;
  clockTicks: number;
  parts: ScoreParts;
  total: number;
  /** 各段用時（步長數） */
  segmentTicks: number[];
  /** 被主管追上時離大門還有幾公尺；其他結局是 null（C8） */
  metersLeft: number | null;
  grazes: number;
  /** 失誤次數（撞到、被拉住、沒擠上電梯、脫身失敗）；0 才有隱藏結局（C9） */
  mistakes: number;
};

export class Sim {
  readonly run: Run;
  /** 時鐘步長數（18:00:00 起） */
  tick = 0;
  z = 0;
  segment = 0;
  lane: Lane = 0;
  /** 連續的橫向位置（線寬單位），換線中介於兩條線之間 */
  x = 0;
  private laneFrom = 0;
  private laneLeft = 0;
  /** 換線途中按了跳或滑行：換完線馬上做（不然那一下會被吃掉） */
  private queued: "jump" | "slide" | null = null;
  /** 0 表示沒在跳；1..JUMP_TICKS 是跳躍進度 */
  jumpTick = 0;
  /** 0 表示沒在滑；1..SLIDE_TICKS 是滑行進度（R4） */
  slideTick = 0;
  /** 主管距離 0–100（R2） */
  chase: number = CHASE.start;
  /** 失誤次數（C9） */
  mistakes = 0;
  /** 被追近之後還有幾步不會拉開距離 */
  private regainWait = 0;
  stun: Stun | null = null;
  coffeeLeft = 0;
  headphonesLeft = 0;
  dnd = false;
  grazeStreak = 0;
  grazes = 0;
  parts: ScoreParts = { time: 0, graze: 0, event: 0, item: 0, chase: 0 };
  segmentTicks: number[] = [];
  segmentStartTick = 0;
  event: PendingEvent | null = null;
  finished = false;
  caught = false;
  /** 被專案經理的視線掃到過（觸發過脫身或停一下） */
  calledByBoss = false;
  result: SimResult | null = null;
  /** 這一局已經看過的台詞（"pool:line"），結算顯示「新看到幾句」 */
  readonly seen: string[] = [];
  private consumed = new Set<number>();
  private eventUsed: boolean[] = Array.from({ length: SEGMENT_COUNT }, () => false);
  private out: SimEvent[] = [];

  constructor(run: Run) {
    this.run = run;
  }

  /** 取走這幾步累積的事件 */
  drain(): SimEvent[] {
    const events = this.out;
    this.out = [];
    return events;
  }

  get clockSeconds() {
    return this.tick / TICKS_PER_SECOND;
  }
  get speed() {
    return LAYOUT.segments[this.segment].speed * (this.coffeeLeft > 0 ? MOVE.coffeeFactor : 1);
  }
  /** 這一步前進的公尺數；被耽誤或事件之外一律照速度 */
  get airborne() {
    return this.jumpTick > JUMP_TICKS * MOVE.airFrom && this.jumpTick < JUMP_TICKS * MOVE.airTo;
  }
  get jumpProgress() {
    return this.jumpTick === 0 ? 0 : this.jumpTick / JUMP_TICKS;
  }
  /** 低身中，可以穿過低空障礙 */
  get low() {
    return this.slideTick > SLIDE_TICKS * MOVE.lowFrom && this.slideTick < SLIDE_TICKS * MOVE.lowTo;
  }
  get slideProgress() {
    return this.slideTick === 0 ? 0 : this.slideTick / SLIDE_TICKS;
  }
  get over() {
    return this.finished || this.caught;
  }
  /**
   * 在電梯門前到車廂裡（從換線來不及換完的距離起，到從大廳那頭出來）：不能開始換線，
   * 過門時一定已經站在某一部的正中間，不會卡在門框或穿過車廂之間的隔牆（R10）
   */
  get inElevator() {
    const door = LAYOUT.doors[0];
    const before = this.speed * MOVE.laneSeconds + 0.2;
    return door !== undefined && this.segment >= 2 && this.z > door.z - before && this.z < door.z + ELEVATOR_DEPTH + 0.3;
  }

  // ---- 操作 ----
  /** 往左（-1）或右（1）換一條線；跳躍中、滑行中、被耽誤、脫身時不能換（B2、B3、R4） */
  moveLane(direction: -1 | 1) {
    if (this.over || this.stun || this.event || this.jumpTick > 0 || this.slideTick > 0 || this.inElevator) return;
    const target = Math.max(-1, Math.min(1, this.lane + direction)) as Lane;
    if (target === this.lane) return;
    this.laneFrom = this.x;
    this.lane = target;
    this.laneLeft = LANE_TICKS;
    this.out.push({ type: "lane", to: target });
  }

  jump() {
    if (this.over || this.stun || this.event || this.jumpTick > 0 || this.slideTick > 0) return;
    if (this.laneLeft > 0) {
      this.queued = "jump";
      return;
    }
    this.jumpTick = 1;
    this.out.push({ type: "jump" });
  }

  /** 滑行（R4）：跳躍中、滑行中、被耽誤、脫身時不能滑；換線途中按的換完線馬上滑 */
  slide() {
    if (this.over || this.stun || this.event || this.jumpTick > 0 || this.slideTick > 0) return;
    if (this.laneLeft > 0) {
      this.queued = "slide";
      return;
    }
    this.slideTick = 1;
    this.out.push({ type: "slide" });
  }

  /** 滑動脫身：照順序滑對方向（B11、R7）。滑錯不會失敗，送出 escape-miss（流程控制扣 0.5 秒），可以再滑 */
  swipe(dir: Dir): "miss" | "ok" | null {
    const pending = this.event;
    if (!pending || this.over) return null;
    if (pending.dialogue.arrows[pending.progress] !== dir) {
      this.out.push({ type: "escape-miss", index: pending.progress });
      return "miss";
    }
    pending.progress += 1;
    this.out.push({ type: "escape-step", index: pending.progress - 1 });
    if (pending.progress >= pending.dialogue.arrows.length) this.endEscape(true);
    return "ok";
  }

  /** 脫身超時（由流程控制以真實時間計） */
  escapeTimeout() {
    if (this.event) this.endEscape(false, "timeout");
  }

  private endEscape(success: boolean, reason?: "wrong" | "timeout") {
    const points = escapePoints(success);
    this.parts.event += points;
    this.event = null;
    this.out.push(success ? { type: "escape", success, points } : { type: "escape", success, points, reason });
    if (success) this.addChase(CHASE.escapeWin);
    else {
      this.mistakes += 1;
      this.startStun("held", DELAY.held);
      this.addChase(-CHASE.escapeFail);
    }
  }

  /** 主管距離加減；歸零就被追上（R2） */
  private addChase(delta: number) {
    const before = this.chase;
    this.chase = Math.max(0, Math.min(CHASE.max, this.chase + delta));
    if (delta < 0) this.regainWait = sec(CHASE.regainDelay);
    if (delta !== 0 && Math.abs(delta) >= 1) this.out.push({ type: "chase", distance: this.chase, delta: this.chase - before });
    if (this.chase <= 0) this.catchUp();
  }

  // ---- 前進一步 ----
  step() {
    if (this.over) return;
    this.tick += 1;
    if (this.coffeeLeft > 0) this.coffeeLeft -= 1;
    if (this.headphonesLeft > 0) this.headphonesLeft -= 1;

    if (this.jumpTick > 0) {
      this.jumpTick += 1;
      if (this.jumpTick > JUMP_TICKS) {
        this.jumpTick = 0;
        this.out.push({ type: "land" });
      }
    }
    if (this.slideTick > 0) {
      this.slideTick += 1;
      if (this.slideTick > SLIDE_TICKS) this.slideTick = 0;
    }
    if (this.laneLeft > 0) {
      this.laneLeft -= 1;
      const k = 1 - this.laneLeft / LANE_TICKS;
      this.x = this.laneFrom + (this.lane - this.laneFrom) * k;
      if (this.laneLeft === 0) this.x = this.lane;
    }
    // 換線途中排隊的跳躍或滑行：換完線且能動時執行；脫身期間先保留，脫身成功後接著做（被拉住時 startStun 會清掉）
    if (this.queued && this.laneLeft === 0 && !this.event && !this.stun) {
      const queued = this.queued;
      this.queued = null;
      if (queued === "jump") this.jump();
      else this.slide();
    }
    if (this.stun) {
      this.stun.left -= 1;
      if (this.stun.left <= 0) this.stun = null;
      return;
    }
    // 沒被耽誤：主管慢慢落後（每秒 +4，最多 100）；剛被追近的 2 秒內不會拉開
    if (this.regainWait > 0) this.regainWait -= 1;
    else if (this.chase < CHASE.max) this.chase = Math.min(CHASE.max, this.chase + CHASE_PER_TICK);

    const from = this.z;
    const to = from + this.speed * STEP;
    this.z = to;
    this.cross(from, to);
    this.checkGaze();
    this.checkSegmentEnd();
  }

  /** 主管追上了：加班結局 */
  private catchUp() {
    if (this.over) return;
    this.caught = true;
    this.event = null;
    const left = metersLeft(LAYOUT.total - this.z);
    this.out.push({ type: "caught", metersLeft: left });
    this.result = this.makeResult("overtime", left);
  }

  private startStun(kind: Stun["kind"], seconds: number) {
    this.stun = { kind, left: sec(seconds) };
    this.grazeStreak = 0;
    this.jumpTick = 0;
    this.slideTick = 0;
    this.laneLeft = 0;
    this.queued = null;
    this.x = this.lane;
  }

  private cross(from: number, to: number) {
    for (const o of LAYOUT.obstacles) {
      if (o.segment !== this.segment || this.consumed.has(o.id) || o.z <= from || o.z > to) continue;
      this.consumed.add(o.id);
      const dx = Math.min(...o.lanes.map((lane) => lateral(lane, this.x)));
      const cleared = (this.airborne && JUMPABLE.has(o.kind)) || (this.low && SLIDEABLE.has(o.kind));
      if (dx < HIT_DX && !cleared) {
        if (HOLDS.has(o.kind) && this.headphonesLeft > 0) {
          this.out.push({ type: "blocked", by: "headphones" });
          continue;
        }
        this.mistakes += 1;
        if (HOLDS.has(o.kind)) {
          this.out.push({ type: "hit", kind: "held", id: o.id });
          this.startStun("held", DELAY.held);
        } else {
          this.out.push({ type: "hit", kind: "trip", id: o.id });
          this.startStun("trip", DELAY.trip);
        }
        // 停在障礙前面，不和障礙重疊（R10）
        this.z = Math.min(this.z, o.z - STOP_BEFORE_M);
        this.addChase(-(HOLDS.has(o.kind) ? CHASE.held : CHASE.trip));
        return;
      }
      // 擦身：沒撞到，但橫向距離小於 0.3 個線寬（C2）；整個越過障礙（跳過）不算
      if (!cleared && dx >= HIT_DX && dx < GRAZE_DX) {
        this.grazeStreak += 1;
        this.grazes += 1;
        const points = grazePoints(this.grazeStreak);
        this.parts.graze += points;
        this.out.push({ type: "graze", streak: this.grazeStreak, points });
        this.addChase(CHASE.graze);
      }
    }
    for (const item of this.run.items) {
      if (item.segment !== this.segment || this.consumed.has(item.id) || item.z <= from || item.z > to) continue;
      this.consumed.add(item.id);
      if (lateral(item.lane, this.x) >= HIT_DX) continue;
      this.parts.item += SCORE.item;
      if (item.kind === "coffee") this.coffeeLeft = sec(MOVE.coffeeSeconds);
      else if (item.kind === "headphones") this.headphonesLeft = sec(MOVE.headphonesSeconds);
      else this.dnd = true;
      this.out.push({ type: "pickup", item: item.kind, id: item.id });
    }
    for (const door of LAYOUT.doors) {
      if (door.segment !== this.segment || this.consumed.has(door.id) || door.z <= from || door.z > to) continue;
      this.consumed.add(door.id);
      const lane = (Math.max(-1, Math.min(1, Math.round(this.x))) as Lane);
      const passed = openDoorLane(door, this.clockSeconds) === lane;
      this.out.push({ type: "door", passed, lane });
      if (!passed) {
        this.mistakes += 1;
        this.startStun("door", DELAY.door);
        this.z = Math.min(this.z, door.z - STOP_BEFORE_M);
        this.addChase(-CHASE.door);
        return;
      }
    }
    for (const spot of LAYOUT.events) {
      if (spot.segment !== this.segment || spot.z <= from || spot.z > to) continue;
      this.triggerEvent(spot.pool);
    }
    if (this.segment === SEGMENT_COUNT - 1 && LAYOUT.readerZ > from && LAYOUT.readerZ <= to) {
      this.out.push({ type: "reader" });
    }
  }

  /** 事件的觸發：勿擾模式擋掉（並算這一段已經觸發過）；同一段只出現一次（第 5 題） */
  private triggerEvent(pool: LinePool): boolean {
    if (this.event || this.eventUsed[this.segment]) return false;
    this.eventUsed[this.segment] = true;
    if (this.dnd) {
      this.dnd = false;
      this.out.push({ type: "blocked", by: "dnd" });
      return false;
    }
    const dialogue = this.run.dialogues[pool];
    this.event = { pool, dialogue, segment: this.segment, progress: 0 };
    const key = `${pool}:${dialogue.line}`;
    if (!this.seen.includes(key)) this.seen.push(key);
    this.out.push({ type: "event", event: this.event });
    return true;
  }

  /** 專案經理的視線掃到玩家所在的線（B9）。該段第一次是滑動脫身，之後改成停 1 秒 */
  private checkGaze() {
    if (this.stun || this.event) return;
    for (const zone of LAYOUT.gazes) {
      if (zone.segment !== this.segment || this.consumed.has(zone.id)) continue;
      if (this.z < zone.z || this.z > zone.z + GAZE_LENGTH) continue;
      const lane = gazeLane(zone, this.clockSeconds);
      if (Math.abs(this.x - lane) >= 0.5) continue;
      this.consumed.add(zone.id);
      this.out.push({ type: "gaze" });
      // 這一段已經觸發過脫身：再被看到就是停 1 秒（勿擾模式只擋事件，不擋這一下；算失誤）
      if (this.eventUsed[this.segment]) {
        this.calledByBoss = true;
        this.mistakes += 1;
        this.startStun("gaze", DELAY.gazeStop);
        return;
      }
      if (this.dnd) {
        this.dnd = false;
        this.eventUsed[this.segment] = true;
        this.out.push({ type: "blocked", by: "dnd" });
        return;
      }
      this.calledByBoss = true;
      this.triggerEvent("boss");
      return;
    }
  }

  private checkSegmentEnd() {
    const seg = LAYOUT.segments[this.segment];
    if (this.z < seg.start + seg.length) return;
    const ticks = this.tick - this.segmentStartTick;
    this.segmentTicks.push(ticks);
    const points = timeScore(SEGMENTS[this.segment].target, ticks);
    this.parts.time += points;
    this.out.push({ type: "segment", index: this.segment, time: ticks / TICKS_PER_SECOND, timeScore: points });
    if (this.segment === SEGMENT_COUNT - 1) {
      this.finished = true;
      this.event = null;
      const ending = endingFor(this.tick);
      this.parts.chase = chasePoints(this.chase);
      this.out.push({ type: "finish", ending });
      this.result = this.makeResult(ending, null);
      return;
    }
    this.segment += 1;
    this.segmentStartTick = this.tick;
  }

  private makeResult(ending: Ending, left: number | null): SimResult {
    return {
      ending,
      hidden: ending !== "overtime" && this.mistakes === 0,
      clockTicks: this.tick,
      parts: { ...this.parts },
      total: totalScore(this.parts, ending),
      segmentTicks: [...this.segmentTicks],
      metersLeft: left,
      grazes: this.grazes,
      mistakes: this.mistakes,
    };
  }
}

export { LANES };
