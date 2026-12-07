import { TOWER } from "./config";
import { spiralTreads, standHeight, type Layout, type Rect, type Vec2 } from "./layouts";

/**
 * 整座塔與懸崖的幾何（F15、R1）：畫面（app/games/monk-soup-tower/）和墜落物理（fall.ts）用同一份資料，
 * 畫出來的東西就是碰撞的東西，不會有「看起來撞到、其實穿過去」的落差（R 組不穿模）。
 *
 * 幾何有四種：
 * - 方塊（GeoBox）：地板木板、欄杆、柱子、塔身、樓梯、台基、橫樑、木棧……畫面用 InstancedMesh 畫，物理當成有方向的長方體。
 * - 屋頂（Roof）：方形四坡、屋面微凹、四角上翹，用 roofHeight() 算屋面高度；畫面照同一個函式長出網格，物理用它判斷撞到屋面。
 * - 懸崖（cliffRadius）：山頂下面的岩壁，旋轉體加上雜訊；畫面用同一個函式取樣成網格。
 * - 松樹（Pine）：樹幹是圓柱、樹冠是圓錐。
 *
 * 座標：目前這一層在 y = 0、縮放 1（和 layouts.ts 相同）；下面與上面的樓層照外觀縮放排上去。
 * 方塊的轉法和 three.js 的 Euler（順序 YXZ）相同。純邏輯，不依賴 three.js。
 */
export type Kind = "wood" | "lacquer" | "wall" | "dark" | "stone" | "gold";
/**
 * 方塊屬於哪一部分（畫面依階段顯示或隱藏）：
 * current 目前這一層；post 目前這一層會淡成半透明的柱子（F6）；rot 腐板（rot 欄位是編號）；
 * lower 下面的樓層；upper 這層的屋頂與上面的樓層（畫線、走路時隱藏，F15）；base 台基。
 */
export type Part = "current" | "post" | "rot" | "lower" | "upper" | "base";
export type GeoBox = {
  kind: Kind;
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  rx: number;
  ry: number;
  rz: number;
  color: number;
  part: Part;
  /** 腐板編號（part 是 rot 時） */
  rot?: number;
};
/** 屋頂：簷口在 y、方形簷口半寬 half、往中間升高 h，四角翹起 lift；part 同上 */
export type Roof = { y: number; half: number; h: number; lift: number; part: "lower" | "upper"; summit: boolean };
export type Pine = { x: number; y: number; z: number; /** 樹的方向（單位向量） */ ux: number; uy: number; uz: number; size: number };
/** 塔剎（第 5 層屋頂上）：覆缽、九輪、寶珠，畫面用；物理把它當成一根圓柱 */
export type Spire = { x: number; z: number; y: number; height: number; radius: number };

export type TowerGeometry = {
  boxes: GeoBox[];
  roofs: Roof[];
  pines: Pine[];
  spire: Spire | null;
  /** 山頂（懸崖旋轉體的頂面）的 y、懸崖的半徑單位 */
  peakY: number;
  cliffUnit: number;
  /** 雲海的高度 */
  seaY: number;
  /** 下面每一層的地板高度（墜落鏡頭、測試用） */
  levelY: number[];
};

const WOOD = [0xb98a5c, 0xb07f52, 0xc19366, 0xa9784c];
const OLD_WOOD = [0x8f7a63, 0x857158, 0x96806a, 0x7d6a55];
const LACQUER = 0xa8372c;
const C = TOWER.core;
const R = TOWER.rim;
const H = TOWER.levelHeight;
/** 屋簷超出迴廊外緣多少（F15：0.4） */
export const EAVE_OVER = 0.45;
/** 屋簷的厚度（屋面到簷底） */
export const ROOF_THICK = 0.14;
/** 簷口離這一層地板多高 */
const EAVE_Y = 2.75;

const v = (x: number, z: number): Vec2 => ({ x, z });

class Builder {
  boxes: GeoBox[] = [];
  part: Part = "current";
  /** 已經放過欄杆柱子的位置（兩段欄杆在轉角接在一起時只放一根） */
  posts = new Set<string>();
  add(kind: Kind, x: number, y: number, z: number, sx: number, sy: number, sz: number, color: number, ry = 0, rx = 0, rz = 0, rot?: number) {
    this.boxes.push({ kind, x, y, z, sx, sy, sz, rx, ry, rz, color, part: rot === undefined ? this.part : "rot", ...(rot === undefined ? {} : { rot }) });
  }
}

// ---- 雜訊（懸崖、屋瓦的青苔共用；固定種子） ----

function hash(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function vnoise(x: number, y: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const w = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi);
  const b = hash(xi + 1, yi);
  const c = hash(xi, yi + 1);
  const d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * w + (a - b - c + d) * u * w;
}
export function fbm(x: number, y: number): number {
  let s = 0;
  let a = 0.5;
  let f = 1;
  for (let i = 0; i < 5; i++) {
    s += a * vnoise(x * f, y * f);
    f *= 2;
    a *= 0.5;
  }
  return s;
}

/** 固定種子的亂數（松樹、岩棚的位置） */
function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- 屋頂 ----

/**
 * 屋面高度：m = max(|x|, |z|) 是到中心的「方形距離」，t = m ÷ half（0 在中心、1 在簷口）。
 * y = 簷口 + h(1 − t) − 0.16h·sin(πt)（屋面微凹）＋ lift·|sin 2a|⁶·t²（四角翹起）。t > 1 回傳 null（屋頂外面）。
 */
export function roofHeight(roof: Roof, x: number, z: number): number | null {
  const m = Math.max(Math.abs(x), Math.abs(z));
  const t = m / roof.half;
  if (t > 1) return null;
  const a = Math.atan2(z, x);
  const corner = Math.abs(Math.sin(2 * a)) ** 6;
  return roof.y + roof.h * (1 - t) - 0.16 * roof.h * Math.sin(Math.PI * t) + roof.lift * corner * t * t;
}

// ---- 懸崖 ----

/** 懸崖剖面（半徑以 cliffUnit 為單位、高度以樓高為單位，相對山頂） */
const PROFILE: [number, number][] = [
  [1.92, 0],
  [1.98, -0.5],
  [2.02, -1.6],
  [2.15, -3.6],
  [2.43, -6.6],
  [2.9, -10.6],
  [3.8, -16],
  [5.6, -23],
  [9.1, -32],
];
function profileRadius(depth: number): number {
  // depth：相對山頂往下的樓層數（≥ 0）
  for (let i = 1; i < PROFILE.length; i++) {
    const [r0, y0] = PROFILE[i - 1]!;
    const [r1, y1] = PROFILE[i]!;
    if (-depth >= y1) return r0 + ((r1 - r0) * (-depth - y0)) / (y1 - y0);
  }
  return PROFILE[PROFILE.length - 1]![0];
}
/**
 * 懸崖表面離塔心多遠：a 是方位角、dy 是相對山頂的高度（≤ 0）。越往下岩壁越凹凸（雜訊用 cos a、sin a，繞一圈接得起來）。
 */
export function cliffRadius(geo: Pick<TowerGeometry, "cliffUnit">, a: number, dy: number): number {
  const depth = Math.max(0, -dy / H);
  const rough = Math.min(1, depth / 1.2) * (fbm(Math.cos(a) * 1.6 + 5 + dy * 0.02, Math.sin(a) * 1.6 + 3) - 0.5) * 0.45;
  return profileRadius(depth) * geo.cliffUnit * (1 + rough);
}

// ---- 迴廊、欄杆 ----

/** 把 [a, b] 依 cuts 切開，留下沒被切到的段落 */
function subtract(a: number, b: number, cuts: [number, number][]): [number, number][] {
  let parts: [number, number][] = [[a, b]];
  for (const [c0, c1] of cuts) {
    const next: [number, number][] = [];
    for (const [p, q] of parts) {
      if (c1 <= p || c0 >= q) next.push([p, q]);
      else {
        if (c0 > p) next.push([p, c0]);
        if (c1 < q) next.push([c1, q]);
      }
    }
    parts = next;
  }
  return parts.filter(([p, q]) => q - p > 0.05);
}

/** 一條木板（沿 x 或 z）被洞切開的段落 */
function plankParts(a: number, b: number, holes: Rect[], dir: "x" | "z", across: number, half: number): [number, number][] {
  const cuts: [number, number][] = [];
  for (const h of holes) {
    // 木板寬 2·half：只要碰到洞就切開（洞的邊緣不留懸空的木板）
    const inside = dir === "x" ? across + half > h.z0 && across - half < h.z1 : across + half > h.x0 && across - half < h.x1;
    if (inside) cuts.push(dir === "x" ? [h.x0, h.x1] : [h.z0, h.z1]);
  }
  return subtract(a, b, cuts);
}

/**
 * 欄杆：一段一段，每 1 單位一根柱子，柱子之間上下兩道橫木。
 * 橫木只接在兩根柱子之間（不穿進柱子），撞斷欄杆時拿掉幾根柱子和中間的橫木，剩下的不會和碎片重疊（R5）。
 */
function railSegment(b: Builder, y: number, p: Vec2, q: Vec2, s = 1) {
  const RH = 0.95;
  const length = Math.hypot(q.x - p.x, q.z - p.z);
  if (length < 0.2) return;
  const count = Math.max(1, Math.round(length / s));
  const ry = Math.atan2(q.x - p.x, q.z - p.z);
  const post = 0.13 * s;
  for (let k = 0; k <= count; k++) {
    const t = k / count;
    const x = p.x + (q.x - p.x) * t;
    const z = p.z + (q.z - p.z) * t;
    const id = `${Math.round(x * 20)},${Math.round(y * 20)},${Math.round(z * 20)}`;
    if (b.posts.has(id)) continue;
    b.posts.add(id);
    b.add("lacquer", x, y + RH / 2, z, post, RH, post, LACQUER, ry);
  }
  const gap = length / count - post - 0.004;
  for (let k = 0; k < count; k++) {
    const t = (k + 0.5) / count;
    const mx = p.x + (q.x - p.x) * t;
    const mz = p.z + (q.z - p.z) * t;
    b.add("lacquer", mx, y + RH - 0.06, mz, 0.1, 0.1, gap, 0x9c3128, ry);
    b.add("lacquer", mx, y + 0.35, mz, 0.06, 0.06, gap, 0x8e2b23, ry);
  }
}

/**
 * 迴廊的地板（四段，扣掉洞與腐板）、外緣收邊木、洞口參差的斷板。s 是縮放、y 是地板高度。
 * 木板沿著迴廊鋪（前後廊沿 x、左右廊沿 z），每片寬 0.5·s。
 */
function ring(b: Builder, y: number, s: number, holes: Rect[], rots: Rect[], old: boolean) {
  const T = 0.25;
  const cR = C * s;
  const rR = R * s;
  const sc = (h: Rect) => ({ x0: h.x0 * s, x1: h.x1 * s, z0: h.z0 * s, z1: h.z1 * s });
  const cut = [...holes, ...rots].map(sc);
  const colors = old ? OLD_WOOD : WOOD;
  const bands: [number, number, number, number, "x" | "z"][] = [
    [-rR, rR, cR, rR, "x"],
    [-rR, rR, -rR, -cR, "x"],
    [-rR, -cR, -cR, cR, "z"],
    [cR, rR, -cR, cR, "z"],
  ];
  let n = 0;
  const w = 0.5 * s;
  for (const [x0, x1, z0, z1, dir] of bands) {
    if (dir === "x") {
      for (let z = z0; z < z1 - 0.01; z += w) {
        const zz = z + w / 2;
        for (const [p, q] of plankParts(x0, x1, cut, "x", zz, w / 2 - 0.02)) b.add("wood", (p + q) / 2, y - T / 2, zz, q - p - 0.03, T, w - 0.04, colors[n++ % 4]!);
      }
    } else {
      for (let x = x0; x < x1 - 0.01; x += w) {
        const xx = x + w / 2;
        for (const [p, q] of plankParts(z0, z1, cut, "z", xx, w / 2 - 0.02)) b.add("wood", xx, y - T / 2, (p + q) / 2, w - 0.04, T, q - p - 0.03, colors[n++ % 4]!);
      }
    }
  }
  // 外緣的收邊木（洞的地方斷開）
  const scaledHoles = holes.map(sc);
  for (const [fixed, sign] of [
    ["z", 1],
    ["x", 1],
    ["z", -1],
    ["x", -1],
  ] as const) {
    const across = sign * (rR - 0.05);
    for (const [p, q] of plankParts(-rR - 0.12, rR + 0.12, scaledHoles, fixed === "z" ? "x" : "z", across, 0.05)) {
      if (fixed === "z") b.add("dark", (p + q) / 2, y - 0.18, sign * (rR + 0.06), q - p, 0.32, 0.12, 0x6b4630);
      else b.add("dark", sign * (rR + 0.06), y - 0.18, (p + q) / 2, 0.12, 0.32, q - p, 0x6b4630);
    }
  }
}

/** 腐板：深色、有裂痕的兩截木板（塌掉時兩截分開往下掉，G6）。每片腐板一組，rot 是編號 */
function rotPlanks(b: Builder, y: number, rots: Rect[]) {
  rots.forEach((r, i) => {
    const alongX = r.x1 - r.x0 >= r.z1 - r.z0;
    const len = alongX ? r.x1 - r.x0 : r.z1 - r.z0;
    const width = alongX ? r.z1 - r.z0 : r.x1 - r.x0;
    // 沿著短邊分兩截（斷成兩截往下掉）
    for (const half of [0, 1]) {
      const t0 = half ? 0.5 : 0;
      const cx = alongX ? (r.x0 + r.x1) / 2 : r.x0 + (r.x1 - r.x0) * (t0 + 0.25);
      const cz = alongX ? r.z0 + (r.z1 - r.z0) * (t0 + 0.25) : (r.z0 + r.z1) / 2;
      b.add("wood", cx, y - 0.11, cz, alongX ? len - 0.04 : width / 2 - 0.04, 0.2, alongX ? width / 2 - 0.04 : len - 0.04, half ? 0x4f3b2a : 0x58412e, 0, 0, 0, i);
    }
  });
}

/** 下面（或上面）的樓層：完整的塔身、柱子、迴廊、欄杆、斗拱 */
function plainLevel(b: Builder, y: number, s: number, layout: Layout | undefined) {
  const cR = C * s;
  const rR = R * s;
  b.add("wall", 0, y + 1.3, 0, cR * 2, 2.6, cR * 2, 0xd9cdb4);
  b.add("dark", 0, y + 2.66, 0, cR * 2 + 0.5, 0.12, cR * 2 + 0.5, 0x4a3a2c);
  for (const side of [1, -1]) {
    b.add("dark", -0.6 * s, y + 1.1, side * (cR + 0.01), 1.3 * s, 2.0, 0.05, 0x3a2c22);
    b.add("dark", side * (cR + 0.01), y + 1.35, -1.6 * s, 0.05, 1.0, 1.2 * s, 0x3a2c22);
    b.add("dark", 1.9 * s, y + 1.35, side * (cR + 0.01), 1.2 * s, 1.0, 0.05, 0x3a2c22);
    b.add("lacquer", 0, y + 2.5, side * (cR + 0.05), cR * 2 + 0.4, 0.22, 0.2, 0x8a3026);
    b.add("lacquer", side * (cR + 0.05), y + 2.5, 0, 0.2, 0.22, cR * 2 + 0.4, 0x8a3026);
    // 斗拱：簷下一排短木
    for (let n = 0; n < 9; n++) {
      const u = -cR + 0.25 + (n * (cR * 2 - 0.5)) / 8;
      b.add("dark", u, y + 2.38, side * (cR + 0.22), 0.12, 0.12, 0.36, 0x4d3b2c);
      b.add("dark", side * (cR + 0.22), y + 2.38, u, 0.36, 0.12, 0.12, 0x4d3b2c);
    }
  }
  for (const px of [-cR, 0, cR]) for (const pz of [-cR, 0, cR]) if (px !== 0 || pz !== 0) b.add("lacquer", px, y + 1.3, pz, 0.36, 2.6, 0.36, LACQUER);
  ring(b, y, s, layout?.holes ?? [], [], true);
  const corners = [v(-rR + 0.08, rR - 0.08), v(rR - 0.08, rR - 0.08), v(rR - 0.08, -rR + 0.08), v(-rR + 0.08, -rR + 0.08)];
  for (let i = 0; i < 4; i++) railSegment(b, y, corners[i]!, corners[(i + 1) % 4]!, s);
}

/** 目前這一層：照版型建模（縮放 1、y = 0）。牆與塔身只畫到腰高（F4） */
function currentLevel(b: Builder, layout: Layout) {
  const WH = TOWER.wallHeight;
  const post = (x: number, y: number, z: number, sx: number, sy: number, sz: number) => {
    b.part = "post";
    b.add("lacquer", x, y, z, sx, sy, sz, LACQUER);
    b.part = "current";
  };
  if (layout.hall) {
    b.add("dark", 0, -0.1, 0, C * 2 - 0.2, 0.2, C * 2 - 0.2, 0x5f4632);
    for (const solid of layout.solids) {
      if (solid.shape === "circle") {
        post(solid.x, 1.0, solid.z, 0.36, 2.0, 0.36);
        continue;
      }
      const cx = (solid.x0 + solid.x1) / 2;
      const cz = (solid.z0 + solid.z1) / 2;
      const sx = solid.x1 - solid.x0;
      const sz = solid.z1 - solid.z0;
      if (solid.tag === "wall") {
        b.add("wall", cx, WH / 2, cz, sx, WH, sz, 0xd9cdb4);
        b.add("lacquer", cx, WH + 0.05, cz, sx + 0.04, 0.1, sz + 0.04, 0x8a3026);
      } else if (solid.tag === "altar") {
        b.add("lacquer", cx, 0.42, cz, sx, 0.08, sz, 0x7a2b22);
        b.add("dark", cx, 0.19, cz, sx - 0.15, 0.38, sz - 0.15, 0x3a2c22);
        b.add("gold", cx, 0.56, cz, 0.36, 0.2, 0.36, 0xa8823a);
      }
    }
    for (const zz of [C - 0.1, -C + 0.1]) for (const xx of [-0.7, 0.7]) post(xx, 1.2, zz, 0.18, 2.4, 0.26);
    // 殿堂地板的破洞：洞口參差的斷板（只有外觀上的邊，不擋人）
  } else {
    b.add("wall", 0, WH / 2, 0, C * 2, WH, C * 2, 0xd9cdb4);
    b.add("dark", 0, WH + 0.04, 0, C * 2 + 0.1, 0.08, C * 2 + 0.1, 0x4a3a2c);
  }
  for (const [px, pz] of [
    [C, C],
    [C, -C],
    [-C, C],
    [-C, -C],
  ] as const)
    post(px, 0.8, pz, 0.36, 1.6, 0.36);

  // 腰高以上的牆、柱子與簷下橫樑（upper：畫線、走路時隱藏；墜落、塔頂、開場時和下面樓層一樣是完整的塔，F15）
  b.part = "upper";
  const top = 2.6;
  if (layout.hall) {
    for (const solid of layout.solids) {
      if (solid.shape !== "rect" || solid.tag !== "wall") continue;
      b.add("wall", (solid.x0 + solid.x1) / 2, (WH + top) / 2, (solid.z0 + solid.z1) / 2, solid.x1 - solid.x0, top - WH, solid.z1 - solid.z0, 0xd9cdb4);
    }
    // 殿堂上方的天花板（從塔外看不會看穿到殿堂裡）
    b.add("dark", 0, top + 0.06, 0, C * 2 + 0.5, 0.12, C * 2 + 0.5, 0x4a3a2c);
  } else {
    b.add("wall", 0, (WH + top) / 2, 0, C * 2, top - WH, C * 2, 0xd9cdb4);
    b.add("dark", 0, top + 0.06, 0, C * 2 + 0.5, 0.12, C * 2 + 0.5, 0x4a3a2c);
  }
  for (const side of [1, -1]) {
    b.add("lacquer", 0, 2.5, side * (C + 0.05), C * 2 + 0.4, 0.22, 0.2, 0x8a3026);
    b.add("lacquer", side * (C + 0.05), 2.5, 0, 0.2, 0.22, C * 2 + 0.4, 0x8a3026);
  }
  for (const [px, pz] of [
    [C, C],
    [C, -C],
    [-C, C],
    [-C, -C],
  ] as const)
    b.add("lacquer", px, (1.6 + top) / 2, pz, 0.36, top - 1.6, 0.36, LACQUER);
  b.part = "current";

  ring(b, 0, 1, layout.holes, layout.rots, false);
  // 殿堂地板的洞：用殿堂地板的木板拼出洞口（殿堂地板本身是一整塊，洞的地方另外挖）
  if (layout.hall) {
    const inner = layout.holes.filter((h) => Math.max(Math.abs(h.x0), Math.abs(h.x1)) <= C && Math.max(Math.abs(h.z0), Math.abs(h.z1)) <= C);
    const rotsIn = layout.rots.filter((h) => Math.max(Math.abs(h.x0), Math.abs(h.x1)) <= C && Math.max(Math.abs(h.z0), Math.abs(h.z1)) <= C);
    if (inner.length + rotsIn.length > 0) {
      // 拿掉整塊殿堂地板，改成一條一條沿 x 的木板
      b.boxes = b.boxes.filter((box) => !(box.part === "current" && box.kind === "dark" && box.sy === 0.2 && box.y === -0.1));
      const span = C - 0.1;
      for (let z = -span; z < span - 0.01; z += 0.25) {
        const zz = z + 0.125;
        for (const [p, q] of plankParts(-span, span, [...inner, ...rotsIn], "x", zz, 0.11)) b.add("dark", (p + q) / 2, -0.1, zz, q - p, 0.2, 0.23, (Math.round(zz * 4) & 1) === 0 ? 0x5f4632 : 0x564030);
      }
    }
  }
  rotPlanks(b, 0, layout.rots);

  for (const beam of layout.beams) {
    b.add("wood", (beam.x0 + beam.x1) / 2, -0.13, (beam.z0 + beam.z1) / 2, beam.x1 - beam.x0, 0.26, beam.z1 - beam.z0, 0x9c7a58);
  }

  // 懸空木棧：一片一片的木板（缺板的地方空著）、兩側的橫木、底下的撐柱
  for (const r of layout.boardwalks) {
    const alongX = r.x1 - r.x0 > r.z1 - r.z0;
    const len = alongX ? r.x1 - r.x0 : r.z1 - r.z0;
    const width = alongX ? r.z1 - r.z0 : r.x1 - r.x0;
    const count = Math.floor(len / 0.4);
    const holes = layout.holes;
    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / count;
      const x = alongX ? r.x0 + len * t : (r.x0 + r.x1) / 2;
      const z = alongX ? (r.z0 + r.z1) / 2 : r.z0 + len * t;
      // 木板橫跨木棧的寬：碰到缺口的地方切開
      const a0 = alongX ? r.z0 : r.x0;
      const a1 = alongX ? r.z1 : r.x1;
      const along = alongX ? x : z;
      for (const [p, q] of plankParts(a0, a1, holes, alongX ? "z" : "x", along, 0.17)) {
        if (alongX) b.add("wood", x, -0.06, (p + q) / 2, 0.34, 0.08, q - p, OLD_WOOD[i % 4]!);
        else b.add("wood", (p + q) / 2, -0.06, z, q - p, 0.08, 0.34, OLD_WOOD[i % 4]!);
      }
    }
    for (const side of [0, 1]) {
      const x = alongX ? (r.x0 + r.x1) / 2 : side ? r.x1 - 0.05 : r.x0 + 0.05;
      const z = alongX ? (side ? r.z1 - 0.05 : r.z0 + 0.05) : (r.z0 + r.z1) / 2;
      b.add("dark", x, -0.16, z, alongX ? len : 0.1, 0.12, alongX ? 0.1 : len, 0x4d3b2c);
    }
    void width;
  }

  // 架高平台（第 2 層）
  const p = layout.platform;
  if (p) {
    const PH = TOWER.platformHeight;
    const [c0, c1] = p.cross;
    const [t0, t1] = p.top;
    const place = (along: number, cross: number, y: number, a: number, c: number, h: number, color: number, kind: Kind = "wood", tilt = 0) => {
      if (p.axis === "z") b.add(kind, cross, y, along, c, h, a, color, 0, tilt);
      else b.add(kind, along, y, cross, a, h, c, color, 0, 0, -tilt);
    };
    const cc = (c0 + c1) / 2;
    const w = c1 - c0;
    place((t0 + t1) / 2, cc, PH / 2, t1 - t0, w, PH, 0xa98563);
    for (const { approach, edge, dir } of [
      { approach: p.low, edge: t0, dir: -1 },
      { approach: p.high, edge: t1, dir: 1 },
    ]) {
      if (approach.kind === "steps") {
        const depth = approach.len / 3;
        for (let i = 0; i < 3; i++) {
          const h = (PH * (3 - i)) / 3;
          place(edge + dir * (depth * i + depth / 2), cc, h / 2, depth, w, h, [0xa07d5b, 0x8f6f50, 0x7f6146][i]!);
        }
      } else {
        const len = approach.len;
        const angle = Math.atan2(PH, len);
        // 斜坡：斜放的木板，頂面剛好是地面高度（groundAt 的斜坡）
        place(edge + (dir * len) / 2, cc, PH / 2 - 0.04 / Math.cos(angle), Math.hypot(PH, len), w, 0.08, 0xb08c68, "wood", dir * angle);
      }
    }
  }

  // 迴旋樓梯（第 5 層）：沿著圓弧一級一級往上（缺的那一級外側沒有板），中間一根柱子
  const sp = layout.spiral;
  if (sp) {
    // 踏板和腳底高度共用 spiralTreads（R8，Codex 第 3 版審查第 1、2 輪）
    const treads = spiralTreads(sp);
    treads.forEach((t, i) => b.add("wood", t.x, t.top - 0.06, t.z, t.radial, 0.12, t.along, OLD_WOOD[Math.floor(i / 3) % 4]!, -t.angle));
    b.add("lacquer", sp.cx, sp.rise / 2 - 0.4, sp.cz, 0.3, sp.rise + 0.8, 0.3, LACQUER);
  }

  // 欄杆（外緣的欄杆往內收一點，立在收邊木上）
  for (const rail of layout.rails) {
    const inset = (q: Vec2) => v(Math.abs(q.x) >= R - 1e-6 ? q.x - Math.sign(q.x) * 0.08 : q.x, Math.abs(q.z) >= R - 1e-6 ? q.z - Math.sign(q.z) * 0.08 : q.z);
    railSegment(b, 0, inset(rail.a), inset(rail.b));
  }

  // 往上一層的樓梯：從樓梯腳往 dir 爬到上一層
  const stair = layout.stair;
  if (stair) {
    const r = stair.rect;
    const d = stair.dir;
    const alongX = Math.abs(d.x) > 0.5;
    const foot = alongX ? (d.x > 0 ? r.x0 : r.x1) : d.z > 0 ? r.z0 : r.z1;
    const len = alongX ? r.x1 - r.x0 : r.z1 - r.z0;
    const width = alongX ? r.z1 - r.z0 : r.x1 - r.x0;
    const across = alongX ? (r.z0 + r.z1) / 2 : (r.x0 + r.x1) / 2;
    const count = 9;
    const rise = H / count;
    for (let i = 0; i < count; i++) {
      const along = foot + (alongX ? d.x : d.z) * (len / count) * (i + 0.5);
      const x = alongX ? along : across;
      const z = alongX ? across : along;
      b.add("wood", x, 0.12 + i * rise, z, alongX ? len / count + 0.02 : width, 0.12, alongX ? width : len / count + 0.02, OLD_WOOD[i % 4]!);
      if (i > 0) b.add("dark", x, (i * rise) / 2, z, alongX ? 0.06 : width * 0.9, i * rise, alongX ? width * 0.9 : 0.06, 0x4d3b2c);
    }
  }
}

/**
 * 整座塔：floors 是這座塔五層的版型、index 是目前這一層（0 起算）。
 * 目前這一層照版型建模；下面的樓層與上面的樓層用簡化的完整樓層（迴廊、欄杆、塔身、斗拱、屋簷）；第 5 層上面是塔頂屋頂與塔剎。
 */
export function buildTowerGeometry(floors: Layout[], index: number): TowerGeometry {
  const b = new Builder();
  const floor = index + 1;
  const scaleOf = (k: number) => TOWER.scale[k - 1]! / TOWER.scale[floor - 1]!;
  const roofs: Roof[] = [];
  const levelY: number[] = [];
  for (let k = 1; k <= floors.length; k++) {
    const y = (k - floor) * H;
    levelY.push(y);
    const s = scaleOf(k);
    if (k === floor) {
      b.part = "current";
      currentLevel(b, floors[k - 1]!);
    } else {
      b.part = k < floor ? "lower" : "upper";
      plainLevel(b, y, s, floors[k - 1]);
    }
    // 這一層的屋頂（目前這層與上面的屋頂是 upper：畫線、走路時隱藏）
    const top = k === floors.length;
    roofs.push({ y: y + EAVE_Y, half: R * s + EAVE_OVER, h: top ? 2.0 : 1.1, lift: 0.42, part: k < floor ? "lower" : "upper", summit: top });
  }
  // 台基：三層石階，第 1 層的迴廊就鋪在最上面一層
  const s1 = scaleOf(1);
  const y1 = levelY[0]!;
  const rim1 = R * s1;
  b.part = "base";
  const tiers: [number, number][] = [
    [rim1 + 0.25, 0.7],
    [rim1 + 0.85, 0.55],
    [rim1 + 1.45, 0.55],
  ];
  let top = y1 - 0.25;
  for (const [half, thick] of tiers) {
    b.add("stone", 0, top - thick / 2, 0, half * 2, thick, half * 2, 0x8d887d);
    top -= thick;
  }
  // 正面的石階
  for (let n = 0; n < 3; n++) b.add("stone", 0, y1 - 0.25 - 0.7 - 0.55 * n - 0.275, rim1 + 0.85 + 0.6 * n + 0.3, 2.2, 0.55, 0.6, 0x99948a);
  const peakY = top;
  const cliffUnit = (rim1 + 1.45) / 1.8;

  // 松樹：山頂邊緣與岩壁（固定種子）
  const rnd = mulberry(20261206);
  const pines: Pine[] = [];
  const geo = { cliffUnit };
  for (let n = 0; n < 14; n++) {
    const a = rnd() * Math.PI * 2;
    const r = cliffUnit * (1.84 + rnd() * 0.06);
    pines.push({ x: Math.cos(a) * r, y: peakY, z: Math.sin(a) * r, ux: 0, uy: 1, uz: 0, size: 1.1 + rnd() * 0.9 });
  }
  for (let n = 0; n < 12; n++) {
    const a = rnd() * Math.PI * 2;
    const dy = -H * (1.5 + rnd() * 7);
    const r = cliffRadius(geo, a, dy) + 0.1;
    const lean = 0.45;
    pines.push({ x: Math.cos(a) * r, y: peakY + dy, z: Math.sin(a) * r, ux: Math.cos(a) * Math.sin(lean), uy: Math.cos(lean), uz: Math.sin(a) * Math.sin(lean), size: 1 + rnd() * 0.8 });
  }

  const roofTop = roofs[roofs.length - 1]!;
  const spire: Spire = { x: 0, z: 0, y: roofTop.y + roofTop.h - 0.3, height: 3.6, radius: 0.32 };
  return { boxes: b.boxes, roofs, pines, spire, peakY, cliffUnit, seaY: peakY - H * 8, levelY };
}

/** 方塊的地板頂面（場景放水窪、湯漬用）：groundAt 的高度 */
export const surfaceY = (layout: Layout, p: Vec2) => standHeight(layout, p);
