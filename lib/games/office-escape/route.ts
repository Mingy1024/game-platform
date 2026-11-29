import { createRng, hashSeed, type Rng } from "../precise-stop/rng";
import {
  LANES,
  MOVE,
  ROW_INTERVAL_SECONDS,
  SEGMENTS,
  SEGMENT_COUNT,
  SEGMENT_LENGTH_RATIO,
  EVENT,
  STORY_LINES_PER_POOL,
  type Lane,
} from "./config";

/** 台灣日期（UTC+8，沒有日光節約時間），格式 YYYY-MM-DD；兩款遊戲共用同一個定義 */
export { taiwanDateKey } from "../precise-stop/route";

/**
 * 障礙種類。2026-11-29 新增：低空障礙 board（兩位同事抬的長桌板，佔 3 條線）、banner（會議通知布條，佔 3 條線）、
 * rope（紅絲絨排隊欄杆，佔 2 條線），只能滑過去；會動的 crosser（端咖啡橫越走道的同事）、pusher（從旁推進來的清潔推車）、
 * walker（迎面走來滑手機的路人）。
 */
export type ObstacleKind = "chatter" | "box" | "chair" | "copier" | "cart" | "commuter" | "board" | "banner" | "rope" | "crosser" | "pusher" | "walker";
export const JUMPABLE: ReadonlySet<ObstacleKind> = new Set(["box", "chair"]);
/** 滑行可以穿過的低空障礙（B8、R5） */
export const SLIDEABLE: ReadonlySet<ObstacleKind> = new Set(["board", "banner", "rope"]);
/** 會動的障礙（R6） */
export const MOVING: ReadonlySet<ObstacleKind> = new Set(["crosser", "pusher", "walker"]);
/** 會拉住主角聊天的（被拉住，不是跌倒） */
export const HOLDS: ReadonlySet<ObstacleKind> = new Set(["chatter", "crosser"]);

export type Obstacle = {
  id: number;
  segment: number;
  /** 判定的位置（玩家跑到這裡時檢查） */
  z: number;
  /** 主要的線；會動的障礙是「到判定位置時」所在的線 */
  lane: Lane;
  /** 擋住的線（低空障礙佔 2～3 條） */
  lanes: Lane[];
  kind: ObstacleKind;
  variant: 0 | 1;
  /** 會動的障礙一開始的橫向位置（線寬單位，可以在走道外，例如 ±2.3） */
  from?: number;
};
/** 主管視線區：z0 起往前 length 公尺；視線每 stepSeconds 秒換一條線 */
export type GazeZone = { id: number; segment: number; z: number; length: number; phase: number };
/** 電梯（電梯廳盡頭一排 3 部）：只有「現在開著」的那部擠得進去，其餘要等下一班 4 秒 */
export type DoorRow = { id: number; segment: number; z: number; phase: number };
export type EventSpot = { segment: number; z: number; pool: LinePool };
export type LinePool = "coworker" | "boss" | "group";
export type ItemKind = "coffee" | "headphones" | "dnd";
export type Item = { id: number; segment: number; z: number; lane: Lane; kind: ItemKind };

/** 路線的固定部分：每局都一樣，可以背路線（第 7 題） */
export type Layout = {
  /** 各段的起點 z 與長度（公尺） */
  segments: { start: number; length: number; speed: number }[];
  total: number;
  obstacles: Obstacle[];
  gazes: GazeZone[];
  doors: DoorRow[];
  events: EventSpot[];
  /** 讀卡機（第 4 段，只有音效與畫面，不影響判定，B16） */
  readerZ: number;
  /** 道具的位置（不含線）；線每局隨機 */
  itemSlots: { id: number; segment: number; z: number; kind: ItemKind }[];
};

/** 電梯門離電梯廳段尾的距離（公尺）：門後是 3 公尺深的電梯車廂，段尾在車廂裡（換段介紹時主角在電梯裡） */
export const ELEVATOR_FROM_END = 2;
/** 電梯車廂的深度（公尺） */
export const ELEVATOR_DEPTH = 3;
/** 低空障礙（撞到後鑽過去、或滑過去）之後，主角要再往前多遠頭才離開障礙底下（公尺）：
 *  滑行姿勢往後仰，頭在腳後方約 1.7 公尺，加上障礙一半的深度與頭的大小。這段距離內保持彎身、按跳先排隊 */
export const DUCK_UNDER_M = 2.4;
/** 電梯門每條線開著的秒數（循環 3 條線輪流開） */
export const DOOR_STEP_SECONDS = 1.2;
/** 主管視線每條線停留的秒數 */
export const GAZE_STEP_SECONDS = 1.5;
export const GAZE_LENGTH = 8;

export const segmentSpeed = (segment: number) => MOVE.baseSpeed * MOVE.segmentSpeedUp ** segment;

const LAYOUT_SEED = hashSeed("office-escape:layout:v1");
const POOLS: ObstacleKind[][] = [
  ["chatter", "box", "chair", "box"],
  ["copier", "chatter", "box", "copier"],
  ["cart", "chatter", "cart", "box"],
  ["commuter", "cart", "commuter", "chair"],
];
/** 2026-11-29 新障礙：每段每隔幾排固定穿插一排（輪流），保證每段都會出現（R5、R6）；排數少的第 1、4 段每 2 排一次 */
const SPECIALS: ObstacleKind[][] = [["board", "crosser"], ["banner", "copier"], ["pusher", "pusher"], ["rope", "walker"]];
const SPECIAL_EVERY = [2, 3, 3, 2];
/** 佔幾條線 */
/** 佔幾條線。長桌板 2026-11-30 改成擋整條走道：兩位同事站在走道外側托著兩端，不會有人站在沒擋住的線上 */
const SPAN: Partial<Record<ObstacleKind, number>> = { board: 3, rope: 2, banner: 3 };
/** 會動的障礙：開始移動的距離（公尺）與到定位的距離 */
export const MOVE_FROM_M = 16;
export const MOVE_DONE_M = 2;
/** 迎面走來的路人：以玩家一半的速度走過來，最多從 12 公尺外 */
export const WALKER_RATE = 0.5;
export const WALKER_MAX_M = 12;
/** 兩條線都被擋的機率 */
const DOUBLE = [0.25, 0.3, 0.4, 0.45];
/** 每段放哪些道具（B13、第 6 題）；道具所在的線每局隨機，數量固定 */
const ITEM_PLAN: ItemKind[][] = [
  ["coffee", "headphones"],
  ["headphones", "dnd"],
  ["coffee", "dnd"],
  ["coffee"],
];

function buildLayout(): Layout {
  const rng = createRng(LAYOUT_SEED);
  const segments: Layout["segments"] = [];
  let start = 0;
  for (let i = 0; i < SEGMENT_COUNT; i++) {
    const speed = segmentSpeed(i);
    const length = Math.round(speed * SEGMENTS[i].target * SEGMENT_LENGTH_RATIO * 2) / 2;
    segments.push({ start, length, speed });
    start += length;
  }
  const layout: Layout = { segments, total: start, obstacles: [], gazes: [], doors: [], events: [], readerZ: 0, itemSlots: [] };
  let nextId = 1;
  const keepClear: { from: number; to: number }[] = [];

  // 特殊設施
  const seg2 = segments[1];
  for (const ratio of [0.3, 0.65]) {
    const z = seg2.start + Math.round(seg2.length * ratio);
    layout.gazes.push({ id: nextId++, segment: 1, z, length: GAZE_LENGTH, phase: layout.gazes.length * 2 });
    keepClear.push({ from: z - 4, to: z + GAZE_LENGTH + 4 });
  }
  // 電梯廳盡頭一排 3 部電梯：衝進開著的那部就搭電梯下樓到大廳（2026-11-29 使用者決定，原本是走廊中間 3 排門）
  const seg3 = segments[2];
  {
    const z = seg3.start + seg3.length - ELEVATOR_FROM_END;
    layout.doors.push({ id: nextId++, segment: 2, z, phase: 0 });
    keepClear.push({ from: z - 6, to: z + ELEVATOR_FROM_END });
  }
  const seg1 = segments[0];
  layout.events.push({ segment: 0, z: seg1.start + Math.round(seg1.length * 0.55), pool: "coworker" });
  layout.events.push({ segment: 2, z: seg3.start + Math.round(seg3.length * 0.4), pool: "group" });
  // 第 2 段的突發事件在主管視線接觸時觸發，這裡不放固定位置
  // 事件放慢到 20%，玩家在這幾公尺內還在前進，不放障礙
  for (const spot of layout.events) keepClear.push({ from: spot.z - 3, to: spot.z + 8 });
  const seg4 = segments[3];
  layout.readerZ = seg4.start + Math.round(seg4.length * 0.45);

  const blocked = (z: number) => keepClear.some((range) => z >= range.from && z <= range.to);

  for (let i = 0; i < SEGMENT_COUNT; i++) {
    const { start: s, length, speed } = segments[i];
    const spacing = speed * ROW_INTERVAL_SECONDS[i];
    const rowZs: number[] = [];
    for (let z = s + 12; z <= s + length - 14; z += spacing) {
      const rounded = Math.round(z * 2) / 2;
      if (!blocked(rounded)) rowZs.push(rounded);
    }
    rowZs.forEach((z, row) => {
      const every = SPECIAL_EVERY[i];
      const first = row % every === 1 ? SPECIALS[i][Math.floor(row / every) % SPECIALS[i].length] : rng.pick(POOLS[i]);
      const span = SPAN[first] ?? 1;
      if (span > 1) {
        // 低空障礙一排只放它自己：佔 2 條線時從左或右開始，3 條線整排都擋（只能滑）
        const start = span === 3 ? -1 : rng.pick([-1, 0] as const);
        const lanes = LANES.filter((lane) => lane >= start && lane < start + span) as Lane[];
        layout.obstacles.push({ id: nextId++, segment: i, z, lane: lanes[0], lanes, kind: first, variant: rng.chance(0.5) ? 1 : 0 });
        return;
      }
      const count = rng.chance(DOUBLE[i]) ? 2 : 1;
      const lanes = rng.shuffle([...LANES]).slice(0, count);
      lanes.forEach((lane, k) => {
        let kind = k === 0 ? first : rng.pick(POOLS[i]);
        // 同一排的第二個用一般障礙（不放低空障礙、會動的障礙）
        if (k > 0) kind = POOLS[i][(row + k) % POOLS[i].length];
        const obstacle: Obstacle = { id: nextId++, segment: i, z, lane, lanes: [lane], kind, variant: rng.chance(0.5) ? 1 : 0 };
        if (kind === "pusher" && lane === 0) {
          // 從旁邊推進來的推車只推到外側那條線：推車停在線上時，推車的人站在走道外，不擋到旁邊的線
          obstacle.kind = "cart";
        }
        if (obstacle.kind === "crosser") obstacle.from = lane === 0 ? rng.pick([-1.9, 1.9]) : -lane * 0.9;
        else if (obstacle.kind === "pusher") obstacle.from = lane * 2.3;
        layout.obstacles.push(obstacle);
      });
    });
    // 道具放在列與列的中間
    const plan = ITEM_PLAN[i];
    for (let k = 0; k < plan.length; k++) {
      const index = Math.min(rowZs.length - 2, Math.floor(((k + 1) * rowZs.length) / (plan.length + 1)));
      const z = Math.round((rowZs[Math.max(0, index)] + spacing / 2) * 2) / 2;
      layout.itemSlots.push({ id: nextId++, segment: i, z, kind: plan[k] });
    }
  }
  return layout;
}

/** 固定路線（模組載入時算一次；每局都一樣） */
export const LAYOUT: Layout = buildLayout();

export type Dir = "up" | "down" | "left" | "right";
export const DIRS: readonly Dir[] = ["up", "down", "left", "right"];
/** 每個台詞庫在第幾段（決定箭頭數，R7） */
export const POOL_SEGMENT: Record<LinePool, number> = { coworker: 0, boss: 1, group: 2 };

export type Dialogue = {
  pool: LinePool;
  /** 這個台詞庫裡的第幾句（0 起算，詞庫共 20 句） */
  line: number;
  /** 滑動脫身要照順序滑的方向（第 1、2、3 段依序 2、3、4 個；不會連續兩個相同） */
  arrows: Dir[];
};

/** 每局隨機的部分：台詞和道具所在的線（D3）；種子記在成績裡，同一個種子重現同一局（D4） */
export type Run = {
  seed: number;
  items: Item[];
  /** 三個台詞庫各抽一句（D5）：座位區、專案經理視線、電梯廳 */
  dialogues: Record<LinePool, Dialogue>;
};

export function rollRun(seed: number): Run {
  const rng: Rng = createRng(seed >>> 0);
  const items = LAYOUT.itemSlots.map((slot) => ({ ...slot, lane: rng.pick(LANES) }));
  const pools: LinePool[] = ["coworker", "boss", "group"];
  const dialogues = {} as Run["dialogues"];
  for (const pool of pools) {
    const arrows: Dir[] = [];
    for (let k = 0; k < EVENT.arrows[POOL_SEGMENT[pool]]; k++) {
      const choices = DIRS.filter((dir) => dir !== arrows[k - 1]);
      arrows.push(rng.pick(choices));
    }
    dialogues[pool] = { pool, line: rng.int(0, STORY_LINES_PER_POOL - 1), arrows };
  }
  return { seed: seed >>> 0, items, dialogues };
}

export const randomSeed = () => Math.floor(Math.random() * 0xffffffff) >>> 0;

/** 現在開著的電梯門在哪條線 */
export function openDoorLane(door: DoorRow, clockSeconds: number): Lane {
  return LANES[(Math.floor(clockSeconds / DOOR_STEP_SECONDS) + door.phase) % 3];
}

/** 專案經理（第 2 段巡視）現在看著哪條線 */
export function gazeLane(zone: GazeZone, clockSeconds: number): Lane {
  return LANES[(Math.floor(clockSeconds / GAZE_STEP_SECONDS) + zone.phase) % 3];
}

/**
 * 會動的障礙在玩家跑到 playerZ 時的位置（R6）。只看玩家的位置，所以同一局重玩動線相同，也和畫面更新率無關。
 * - crosser／pusher：玩家離判定位置 16 公尺時從 from 開始往 lane 移動，2 公尺時到定位
 * - walker：以玩家一半的速度迎面走來，玩家到判定位置時剛好在那裡
 */
export function obstacleAt(o: Obstacle, playerZ: number): { x: number; z: number } {
  const dz = o.z - playerZ;
  if ((o.kind === "crosser" || o.kind === "pusher") && o.from !== undefined) {
    const k = Math.min(1, Math.max(0, (MOVE_FROM_M - dz) / (MOVE_FROM_M - MOVE_DONE_M)));
    return { x: k >= 1 ? o.lane : o.from + (o.lane - o.from) * k, z: o.z };
  }
  if (o.kind === "walker") return { x: o.lane, z: o.z + Math.min(WALKER_MAX_M, Math.max(0, dz) * WALKER_RATE) };
  return { x: o.lane, z: o.z };
}
