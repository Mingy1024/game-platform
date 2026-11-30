import { MECH, TOWER } from "./config";

/**
 * 五層塔的手工版型（D1、D4、D9、D10）與地面判定（B9、B10、B13、B23）。第 2 版（2026-11-30）。
 * 座標是場景單位、俯視的 (x, z)：+z 是前廊（畫線鏡頭那一側），塔身是 |x|、|z| < 3 的方塊，迴廊在 3～5 之間。
 * 每層的判定都用縮放 1（外觀才隨樓層縮小），所以版型可以直接拿來算。
 * 純邏輯，場景（app/games/monk-soup-tower/）照這份資料建模，判定和畫面才會一致。
 *
 * 一層的元素：
 * - 地面：迴廊（扣掉洞）、殿堂（第 3 層塔身裡面可以走）、橫樑、懸空木棧、迴旋樓梯。
 * - 實心的東西（solids）：塔身、殿堂的牆、柱子、供桌、往上一層的樓梯。路線不能穿過，放開時提示（偏離清單）。
 * - 機關：鐘槌（第 3 層）、定時風（第 4 層）、屋簷噴水（第 5 層）。
 * - routes：近路與遠路的參考畫法（測試 D5、D9 與自動駕駛用；玩家看不到）。
 */
export type Vec2 = { x: number; z: number };
export type Rect = { x0: number; x1: number; z0: number; z1: number };
/** 斜放的橫樑：中心、長（沿本身的 z 軸）、寬、繞 y 軸轉的角度（和 three.js 的 rotation.y 相同） */
export type Diag = { cx: number; cz: number; len: number; w: number; ry: number };
export type Beam = ({ kind: "rect" } & Rect) | ({ kind: "diag" } & Diag);
/** 雨水水窪：橢圓，rx 沿 (cos rot, −sin rot) 方向，rz 垂直於它（和 rotation.y 相同的轉法） */
export type Puddle = { x: number; z: number; rx: number; rz: number; rot: number };
/** 架高平台的一端：三級階梯或斜坡 */
export type Approach = { kind: "steps" | "ramp"; len: number };
/**
 * 架高平台（第 2 層）。axis 是沿哪個軸走；top 是平台頂面在那個軸上的範圍；
 * cross 是另一個軸的範圍（平台的寬）；low／high 是頂面前、後兩端的接法（low 在座標小的那一端）。
 */
export type Platform = { axis: "x" | "z"; top: [number, number]; cross: [number, number]; low: Approach; high: Approach };
/** 迴旋樓梯（第 5 層）：圓心、半徑（走的那一圈）、寬、起點角度（x = cx + r cos a、z = cz + r sin a）、轉幾度（帶正負）、爬多高 */
export type Spiral = { cx: number; cz: number; r: number; w: number; a0: number; sweep: number; rise: number };
/** 實心的東西：塔身、牆、供桌（方塊）、柱子（圓）、往上一層的樓梯 */
export type Solid =
  | ({ shape: "rect"; tag: "core" | "wall" | "altar" | "stair" } & Rect)
  | { shape: "circle"; tag: "pillar"; x: number; z: number; r: number };
/** 欄杆（只是外觀，不擋人，B13） */
export type Rail = { a: Vec2; b: Vec2 };
/** 往上一層的樓梯：rect 是樓梯本身（實心），dir 是往上爬的方向 */
export type Stair = { rect: Rect; dir: Vec2 };

/** 鐘槌：掛在 (x, z) 正上方 height 高的地方，沿 axis 方向擺（角度為正時往 axis 方向） */
export type Hammer = { kind: "hammer"; x: number; z: number; ax: number; az: number; height: number };
/** 定時風：zone 是吹得到的範圍，(dx, dz) 是往塔外的方向 */
export type Wind = { kind: "wind"; zone: Diag; dx: number; dz: number };
/** 屋簷噴水：噴得到的範圍 */
export type Spray = { kind: "spray"; zones: Rect[] };
export type Mechanism = Hammer | Wind | Spray;

export type Routes = { near: Vec2[]; far: Vec2[]; alt?: Vec2[] };

export type Layout = {
  id: string;
  floor: number;
  /** 塔身裡面是殿堂（第 3 層），可以走 */
  hall: boolean;
  holes: Rect[];
  beams: Beam[];
  /** 懸空木棧：可以走，每 0.8 單位彈一下（B23） */
  boardwalks: Rect[];
  puddles: Puddle[];
  platform: Platform | null;
  spiral: Spiral | null;
  solids: Solid[];
  rails: Rail[];
  stair: Stair | null;
  mechanism: Mechanism | null;
  start: Vec2;
  goal: Vec2;
  routes: Routes;
  /** 有幾個 90° 轉向、有沒有左右翻轉（場景擺燈光、測試用） */
  turns: number;
  flipped: boolean;
};

// ---- 建版型用的小工具 ----

const R = TOWER.rim;
const C = TOWER.core;
const rect = (x0: number, x1: number, z0: number, z1: number): Rect => ({ x0, x1, z0, z1 });
const beam = (x0: number, x1: number, z0: number, z1: number): Beam => ({ kind: "rect", x0, x1, z0, z1 });
const puddle = (x: number, z: number, rx: number, rz: number, rot = 0): Puddle => ({ x, z, rx, rz, rot });
const v = (x: number, z: number): Vec2 => ({ x, z });
const pts = (list: [number, number][]): Vec2[] => list.map(([x, z]) => v(x, z));
/** 圓弧上的點（角度用度，x = cx + r cos a、z = cz + r sin a），畫參考路線的轉角用 */
const arc = (cx: number, cz: number, r: number, from: number, to: number, n = 4): [number, number][] =>
  Array.from({ length: n + 1 }, (_, i) => {
    const a = ((from + ((to - from) * i) / n) * Math.PI) / 180;
    return [cx + r * Math.cos(a), cz + r * Math.sin(a)] as [number, number];
  });

/** 迴廊外緣的欄杆：side 0 前（z = 5）、1 右（x = 5）、2 後、3 左；gaps 是沿那一邊不放欄杆的範圍 */
type Gap = { side: 0 | 1 | 2 | 3; a: number; b: number };
function outerRails(gaps: Gap[]): Rail[] {
  const rails: Rail[] = [];
  const sides = [
    (t: number) => v(t, R),
    (t: number) => v(R, t),
    (t: number) => v(t, -R),
    (t: number) => v(-R, t),
  ];
  sides.forEach((at, side) => {
    let parts: [number, number][] = [[-R, R]];
    for (const g of gaps.filter((item) => item.side === side)) {
      const next: [number, number][] = [];
      for (const [p, q] of parts) {
        if (g.b <= p || g.a >= q) next.push([p, q]);
        else {
          if (g.a > p) next.push([p, g.a]);
          if (g.b < q) next.push([g.b, q]);
        }
      }
      parts = next;
    }
    for (const [p, q] of parts) if (q - p > 0.3) rails.push({ a: at(p), b: at(q) });
  });
  return rails;
}

/** 往上一層的樓梯：貼著迴廊外側（寬 0.65、長 2.5），從 foot 往 dir 爬；樓梯口在樓梯腳前 0.7、離塔心 4.2 */
const STAIR_WIDTH = 0.65;
const STAIR_LENGTH = 2.5;
function stairAt(side: 0 | 1 | 2 | 3, foot: number, dir: 1 | -1): { stair: Stair; goal: Vec2 } {
  // 樓梯不超出迴廊外緣
  const end = Math.max(-R, Math.min(R, foot + dir * STAIR_LENGTH));
  const [a, b] = [Math.min(foot, end), Math.max(foot, end)];
  const inner = R - STAIR_WIDTH;
  const along = foot - dir * 0.7;
  const across = 4.2;
  switch (side) {
    case 0:
      return { stair: { rect: rect(a, b, inner, R), dir: v(dir, 0) }, goal: v(along, across) };
    case 2:
      return { stair: { rect: rect(a, b, -R, -inner), dir: v(dir, 0) }, goal: v(along, -across) };
    case 1:
      return { stair: { rect: rect(inner, R, a, b), dir: v(0, dir) }, goal: v(across, along) };
    default:
      return { stair: { rect: rect(-R, -inner, a, b), dir: v(0, dir) }, goal: v(-across, along) };
  }
}

const solidRect = (tag: "core" | "wall" | "altar" | "stair", r: Rect): Solid => ({ shape: "rect", tag, ...r });
const CORE: Solid = solidRect("core", rect(-C, C, -C, C));

/** 殿堂（第 3 層）：前後門寬 1.2、四根柱子、供桌。牆厚 0.2 */
const DOOR = 0.6;
const WALL = 0.2;
function hallSolids(): Solid[] {
  const inner = C - WALL;
  return [
    solidRect("wall", rect(-C, -DOOR, inner, C)),
    solidRect("wall", rect(DOOR, C, inner, C)),
    solidRect("wall", rect(-C, -DOOR, -C, -inner)),
    solidRect("wall", rect(DOOR, C, -C, -inner)),
    solidRect("wall", rect(inner, C, -C, C)),
    solidRect("wall", rect(-C, -inner, -C, C)),
    solidRect("altar", rect(-0.75, 0.75, -0.55, 0.55)),
    ...[
      [-2.2, -1.6],
      [2.2, -1.6],
      [-2.2, 1.6],
      [2.2, 1.6],
    ].map(([x, z]): Solid => ({ shape: "circle", tag: "pillar", x: x!, z: z!, r: 0.3 })),
  ];
}

type Def = {
  id: string;
  floor: number;
  hall?: boolean;
  holes?: Rect[];
  beams?: Beam[];
  boardwalks?: Rect[];
  puddles?: Puddle[];
  platform?: Platform;
  spiral?: Spiral;
  gaps?: Gap[];
  extraRails?: Rail[];
  stair: { side: 0 | 1 | 2 | 3; foot: number; dir: 1 | -1 } | null;
  /** 沒有樓梯（第 5 層）時的終點 */
  goal?: Vec2;
  mechanism?: Mechanism;
  start: Vec2;
  routes: Routes;
};

function build(def: Def): Layout {
  const stairInfo = def.stair ? stairAt(def.stair.side, def.stair.foot, def.stair.dir) : null;
  const solids: Solid[] = [...(def.hall ? hallSolids() : [CORE])];
  if (stairInfo) solids.push(solidRect("stair", stairInfo.stair.rect));
  const goal = stairInfo?.goal ?? def.goal!;
  // 參考路線換成這個版型的起點：從離起點最近的轉折點之後接上（換了起點的版型不會先往回走），重複的點去掉
  const fix = (route: Vec2[]) => {
    const head = route.slice(0, 4);
    const nearest = head.reduce((best, p, i) => (Math.hypot(p.x - def.start.x, p.z - def.start.z) < Math.hypot(head[best]!.x - def.start.x, head[best]!.z - def.start.z) ? i : best), 0);
    const out = [def.start, ...route.slice(nearest + 1, -1), goal];
    return out.filter((p, i) => i === 0 || Math.hypot(p.x - out[i - 1]!.x, p.z - out[i - 1]!.z) > 0.05);
  };
  return {
    id: def.id,
    floor: def.floor,
    hall: def.hall ?? false,
    holes: def.holes ?? [],
    beams: def.beams ?? [],
    boardwalks: def.boardwalks ?? [],
    puddles: def.puddles ?? [],
    platform: def.platform ?? null,
    spiral: def.spiral ?? null,
    solids,
    rails: [...outerRails(def.gaps ?? []), ...(def.extraRails ?? [])],
    stair: stairInfo?.stair ?? null,
    mechanism: def.mechanism ?? null,
    start: def.start,
    goal,
    routes: { near: fix(def.routes.near), far: fix(def.routes.far), ...(def.routes.alt ? { alt: fix(def.routes.alt) } : {}) },
    turns: 0,
    flipped: false,
  };
}

// ---- 代表版型（固定關卡用，也是設計稿 C1 畫的那五層） ----

/** 第 1 層：前廊 → 右廊，水窪教學。近：貼內角切過水窪；遠：外圈大轉彎 */
const F1: Def = {
  id: "1a",
  floor: 1,
  puddles: [puddle(3.45, 3.45, 0.75, 0.5, -Math.PI / 4)],
  stair: { side: 1, foot: -2.6, dir: -1 },
  start: v(-2, 4),
  routes: {
    near: pts([[-2, 4], [0.5, 3.8], ...arc(2.4, 2.4, 1.4, 90, 0), [3.8, 0], [4.2, -1.9]]),
    far: pts([[-2, 4], [0.5, 4.2], [2.3, 4.4], ...arc(3.35, 3.35, 1.05, 90, 0), [4.4, 1.0], [4.2, -1.9]]),
  },
};

/** 第 2 層：右廊 → 後廊。後廊中段架高平台（三級階梯上、斜坡下）；欄杆外有懸空木棧。兩條差不多長 */
const F2: Def = {
  id: "2a",
  floor: 2,
  platform: { axis: "x", top: [-0.6, 2.0], cross: [-4.95, -3.05], low: { kind: "ramp", len: 1.2 }, high: { kind: "steps", len: 0.9 } },
  boardwalks: [rect(-2.75, 4.6, -6.1, -4.9)],
  puddles: [puddle(4.1, -1.9, 0.4, 0.55)],
  gaps: [
    { side: 2, a: -2.75, b: -1.85 },
    { side: 2, a: 2.95, b: 4.6 },
  ],
  stair: { side: 2, foot: -3.0, dir: -1 },
  start: v(4, 0.5),
  routes: {
    near: pts([[4, 0.5], [4.0, -2.2], ...arc(2.6, -2.6, 1.4, 0, -90), [1, -4.0], [-1, -4.0], [-2.3, -4.2]]),
    far: pts([[4, 0.5], [4.1, -2.4], ...arc(2.7, -4.1, 1.4, 0, -90), [0, -5.5], [-1.4, -5.5], [-1.9, -5.1], [-2.2, -4.6], [-2.3, -4.2]]),
  },
};

/** 第 3 層：後廊 → 前廊。近：穿過塔內殿堂；遠：繞左廊（鐘槌）或右廊（水窪） */
const F3: Def = {
  id: "3a",
  floor: 3,
  hall: true,
  puddles: [puddle(3.95, 3.75, 0.75, 0.55)],
  gaps: [{ side: 3, a: -0.7, b: 0.7 }],
  stair: { side: 0, foot: -0.4, dir: -1 },
  mechanism: { kind: "hammer", x: -4.25, z: 0, ax: -1, az: 0, height: 3.05 },
  start: v(0.9, -4),
  routes: {
    near: pts([[0.9, -4], [0.45, -3.75], [0.1, -3.3], [0, -2.6], [0.35, -1.65], [1.15, -1.0], [1.45, -0.3], [1.45, 0.3], [1.15, 1.0], [0.35, 1.65], [0, 2.6], [0.05, 3.5], [0.3, 4.2]]),
    far: pts([[0.9, -4], [-0.5, -4.0], [-2.4, -4.0], ...arc(-2.4, -2.4, 1.6, -90, -180), [-4.0, 2.3], ...arc(-2.6, 2.3, 1.4, 180, 90), [-1.0, 3.7], [-0.2, 3.8], [0.3, 4.2]]),
    alt: pts([[0.9, -4], [2.6, -4.0], ...arc(2.6, -2.6, 1.4, -90, 0), [4.0, 2.3], ...arc(2.6, 2.3, 1.4, 0, 90), [1.2, 3.75], [0.3, 4.2]]),
  },
};

/** 第 4 層：前廊 → 左廊。前左轉角塌掉，只剩斜跨橫樑（寬 1.1、外側沒有欄杆），風定時吹；遠路反方向繞 3/4 圈 */
const BEAM4: Diag = { cx: -3.36, cz: 3.36, len: 5.2, w: TOWER.minWidth, ry: Math.PI / 4 };
const F4: Def = {
  id: "4a",
  floor: 4,
  holes: [rect(-5.1, -3.0, 2.3, 5.1), rect(-3.0, -2.3, 3.0, 5.1)],
  beams: [{ kind: "diag", ...BEAM4 }],
  puddles: [puddle(4.1, 1.0, 0.45, 0.6), puddle(0.5, -4.1, 0.6, 0.42)],
  gaps: [
    { side: 0, a: -R - 1, b: R + 1 },
    { side: 1, a: -R - 1, b: R + 1 },
    { side: 3, a: 1.6, b: R + 1 },
  ],
  stair: { side: 3, foot: -1.2, dir: -1 },
  mechanism: { kind: "wind", zone: { cx: -3.36, cz: 3.36, len: 5.6, w: 2.6, ry: Math.PI / 4 }, dx: -Math.SQRT1_2, dz: Math.SQRT1_2 },
  start: v(1, 4),
  routes: {
    near: pts([[1, 4], [-0.4, 4.3], [-1.6, 4.42], [-2.2, 4.36], [-2.7, 4.02], [-3.36, 3.36], [-4.02, 2.7], [-4.36, 2.2], [-4.42, 1.6], [-4.4, 0.4], [-4.2, -0.5]]),
    far: pts([[1, 4], [2.4, 4.0], ...arc(2.4, 2.4, 1.6, 90, 0), [4.0, -2.4], ...arc(2.4, -2.4, 1.6, 0, -90), [-2.3, -4.0], ...arc(-2.3, -2.6, 1.4, -90, -180), [-3.7, -1.3], [-4.2, -0.5]]),
  },
};

/** 第 5 層：左廊 → 塔頂。近：欄杆外的 L 形橫樑（窄、沒欄杆、躲得開噴水）；遠：內側迴廊（屋簷定時噴水）；最後都走 3/4 圈迴旋樓梯 */
const SPIRAL5: Spiral = { cx: 2.3, cz: 6.5, r: 1.4, w: TOWER.minWidth, a0: -Math.PI / 2, sweep: (3 * Math.PI) / 2, rise: 2.4 };
const spiralPoints = (s: Spiral, from: number): [number, number][] =>
  [0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1].map((k) => {
    const a = s.a0 + s.sweep * (from + (1 - from) * k);
    return [s.cx + s.r * Math.cos(a), s.cz + s.r * Math.sin(a)];
  });
const F5: Def = {
  id: "5a",
  floor: 5,
  // 外側塌掉，只剩欄杆外的 L 形橫樑；轉角是一塊方形的平台（L 的轉角）
  holes: [rect(-5.1, -4.1, 1.6, 4.1), rect(-4.1, -1.0, 4.1, 5.1)],
  // 最後一段是迴旋樓梯腳下的平台（和迴廊接在一起）
  beams: [beam(-5.45, -4.35, 0.8, 5.45), beam(-5.45, 0.2, 4.35, 5.45), beam(0.2, 2.7, 4.5, 5.6)],
  spiral: SPIRAL5,
  gaps: [
    { side: 3, a: 1.6, b: R + 1 },
    { side: 0, a: -R - 1, b: 3.4 },
  ],
  extraRails: [
    { a: v(-4.1, 1.6), b: v(-4.1, 4.1) },
    { a: v(-4.1, 4.1), b: v(-1.0, 4.1) },
  ],
  stair: null,
  goal: v(SPIRAL5.cx + SPIRAL5.r * Math.cos(SPIRAL5.a0 + SPIRAL5.sweep), SPIRAL5.cz + SPIRAL5.r * Math.sin(SPIRAL5.a0 + SPIRAL5.sweep)),
  mechanism: { kind: "spray", zones: [rect(-4.1, -3.0, 1.6, 4.1), rect(-3.0, -1.0, 3.0, 4.1)] },
  start: v(-4, 0.2),
  routes: {
    near: pts([[-4, 0.2], [-4.4, 0.75], [-4.85, 1.45], [-4.9, 2.4], [-4.9, 3.8], ...arc(-3.8, 3.8, 1.1, 180, 90), [-1.5, 4.9], [0.5, 4.95], [1.5, 5.02], [2.3, 5.1], ...spiralPoints(SPIRAL5, 0)]),
    far: pts([[-4, 0.2], [-3.6, 1.0], [-3.55, 2.6], ...arc(-3, 3, 0.55, 180, 90, 3), [-1.0, 3.55], [0.3, 3.9], [1.4, 4.75], [2.3, 5.1], ...spiralPoints(SPIRAL5, 0)]),
  },
};

// ---- 轉向與翻轉 ----

type Linear = (p: Vec2) => Vec2;
const rot90: Linear = (p) => v(-p.z, p.x);
const mirror: Linear = (p) => v(-p.x, p.z);

function mapRect(r: Rect, f: Linear): Rect {
  const a = f(v(r.x0, r.z0));
  const b = f(v(r.x1, r.z1));
  return rect(Math.min(a.x, b.x), Math.max(a.x, b.x), Math.min(a.z, b.z), Math.max(a.z, b.z));
}
function mapDiag(d: Diag, f: Linear): Diag {
  const c = f(v(d.cx, d.cz));
  const dir = f(v(Math.sin(d.ry), Math.cos(d.ry)));
  return { ...d, cx: c.x, cz: c.z, ry: Math.atan2(dir.x, dir.z) };
}
function mapPlatform(p: Platform, kind: "rot" | "mirror"): Platform {
  const neg = (r: [number, number]): [number, number] => [-r[1], -r[0]];
  if (kind === "mirror") return p.axis === "x" ? { ...p, top: neg(p.top), low: p.high, high: p.low } : { ...p, cross: neg(p.cross) };
  // rot90：(x, z) → (−z, x)
  return p.axis === "x" ? { ...p, axis: "z", cross: neg(p.cross) } : { ...p, axis: "x", top: neg(p.top), low: p.high, high: p.low };
}
function mapSpiral(s: Spiral, kind: "rot" | "mirror", f: Linear): Spiral {
  const c = f(v(s.cx, s.cz));
  return kind === "rot" ? { ...s, cx: c.x, cz: c.z, a0: s.a0 + Math.PI / 2 } : { ...s, cx: c.x, cz: c.z, a0: Math.PI - s.a0, sweep: -s.sweep };
}
function mapMechanism(m: Mechanism | null, f: Linear): Mechanism | null {
  if (!m) return null;
  if (m.kind === "hammer") {
    const p = f(v(m.x, m.z));
    const a = f(v(m.ax, m.az));
    return { ...m, x: p.x, z: p.z, ax: a.x, az: a.z };
  }
  if (m.kind === "wind") {
    const d = f(v(m.dx, m.dz));
    return { ...m, zone: mapDiag(m.zone, f), dx: d.x, dz: d.z };
  }
  return { ...m, zones: m.zones.map((z) => mapRect(z, f)) };
}

function transform(layout: Layout, kind: "rot" | "mirror"): Layout {
  const f = kind === "rot" ? rot90 : mirror;
  const mapPuddle = (q: Puddle): Puddle => {
    const c = f(v(q.x, q.z));
    const axis = f(v(Math.cos(q.rot), -Math.sin(q.rot)));
    return { ...q, x: c.x, z: c.z, rot: Math.atan2(-axis.z, axis.x) };
  };
  const mapSolid = (s: Solid): Solid => (s.shape === "rect" ? { ...s, ...mapRect(s, f) } : { ...s, ...f(v(s.x, s.z)) });
  return {
    ...layout,
    holes: layout.holes.map((h) => mapRect(h, f)),
    beams: layout.beams.map((b) => (b.kind === "rect" ? { kind: "rect" as const, ...mapRect(b, f) } : { kind: "diag" as const, ...mapDiag(b, f) })),
    boardwalks: layout.boardwalks.map((r) => mapRect(r, f)),
    puddles: layout.puddles.map(mapPuddle),
    platform: layout.platform ? mapPlatform(layout.platform, kind) : null,
    spiral: layout.spiral ? mapSpiral(layout.spiral, kind, f) : null,
    solids: layout.solids.map(mapSolid),
    rails: layout.rails.map((r) => ({ a: f(r.a), b: f(r.b) })),
    stair: layout.stair ? { rect: mapRect(layout.stair.rect, f), dir: f(layout.stair.dir) } : null,
    mechanism: mapMechanism(layout.mechanism, f),
    start: f(layout.start),
    goal: f(layout.goal),
    routes: {
      near: layout.routes.near.map(f),
      far: layout.routes.far.map(f),
      ...(layout.routes.alt ? { alt: layout.routes.alt.map(f) } : {}),
    },
    turns: kind === "rot" ? (layout.turns + 1) % 4 : layout.turns,
    flipped: kind === "mirror" ? !layout.flipped : layout.flipped,
  };
}

/** 轉 180°（前後左右對調）：塔外的東西（木棧、鐘槌、橫樑）仍在畫線鏡頭的範圍內 */
const turn180 = (layout: Layout, id: string): Layout => ({ ...transform(transform(layout, "rot"), "rot"), id });

/** 左右翻轉（x → −x） */
export function flipLayout(layout: Layout): Layout {
  return layout.flipped ? layout : transform(layout, "mirror");
}

/** 同一個代表版型換起點與水窪（同一層的版型用同一種拿手地形與機關，D4） */
const variant = (def: Def, id: string, change: Partial<Def>): Def => ({ ...def, ...change, id });

const A1 = build(F1);
const A2 = build(F2);
const A3 = build(F3);
const A4 = build(F4);
const A5 = build(F5);
const C1 = build(variant(F1, "1c", { start: v(-1, 4), puddles: [puddle(3.9, 1.6, 0.45, 0.6), puddle(1.6, 3.6, 0.5, 0.35)] }));
const C2 = build(variant(F2, "2c", { start: v(4, 1.5), puddles: [puddle(4.2, -0.6, 0.4, 0.5), puddle(-3.9, -3.7, 0.4, 0.35)] }));
const C3 = build(variant(F3, "3c", { start: v(-0.6, -4), puddles: [puddle(-4.0, -2.4, 0.5, 0.6), puddle(4.1, 2.0, 0.45, 0.55)] }));
const C4 = build(variant(F4, "4c", { start: v(1.8, 4), puddles: [puddle(4.0, -1.5, 0.45, 0.6), puddle(-1.5, -4.1, 0.6, 0.42)] }));

/**
 * 每層 4 種版型；第一種是代表版型（固定關卡用）。第 1～4 層：代表版型、轉 180°、換起點與水窪、再轉 180°。
 * 第 5 層的迴旋樓梯在前廊外側，轉了會跑到畫面上緣，所以只換起點與水窪。
 */
export const LAYOUTS: Layout[][] = [
  [A1, turn180(A1, "1b"), C1, turn180(C1, "1d")],
  [A2, turn180(A2, "2b"), C2, turn180(C2, "2d")],
  [A3, turn180(A3, "3b"), C3, turn180(C3, "3d")],
  [A4, turn180(A4, "4b"), C4, turn180(C4, "4d")],
  [
    A5,
    build(variant(F5, "5b", { start: v(-4, -1.2) })),
    build(variant(F5, "5c", { start: v(-3.7, 0.8), puddles: [puddle(0.2, 3.7, 0.45, 0.35)] })),
    build(variant(F5, "5d", { start: v(-3.7, -0.6), puddles: [puddle(-3.9, -1.8, 0.45, 0.35)] })),
  ],
];

/** 某一層的所有版型（第 1～5 層） */
export const layoutsOf = (floor: number): Layout[] => LAYOUTS[floor - 1] ?? [];

export function layoutById(id: string): Layout | undefined {
  for (const floor of LAYOUTS) for (const layout of floor) if (layout.id === id) return layout;
  return undefined;
}

/** 所有版型（含翻轉），測試用 */
export const allLayouts = (): Layout[] => LAYOUTS.flat().flatMap((layout) => [layout, flipLayout(layout)]);

// ---- 地面判定 ----

export const inRect = (r: Rect, p: Vec2) => p.x >= r.x0 && p.x <= r.x1 && p.z >= r.z0 && p.z <= r.z1;

/** 點在斜放方塊的本身座標（lx 沿寬、lz 沿長） */
export function diagLocal(b: Diag, p: Vec2) {
  const dx = p.x - b.cx;
  const dz = p.z - b.cz;
  const c = Math.cos(b.ry);
  const s = Math.sin(b.ry);
  return { lx: dx * c - dz * s, lz: dx * s + dz * c };
}

export const inDiag = (b: Diag, p: Vec2): boolean => {
  const { lx, lz } = diagLocal(b, p);
  return Math.abs(lx) <= b.w / 2 && Math.abs(lz) <= b.len / 2;
};

export const inBeam = (b: Beam, p: Vec2): boolean => (b.kind === "rect" ? inRect(b, p) : inDiag(b, p));

/** 迴廊（塔身外、外緣內） */
export function inRing(p: Vec2): boolean {
  const ax = Math.abs(p.x);
  const az = Math.abs(p.z);
  if (ax > R || az > R) return false;
  return !(ax < C && az < C);
}

const inCore = (p: Vec2) => Math.abs(p.x) < C && Math.abs(p.z) < C;

const SPIRAL_LEAD = 0.35;

/** 迴旋樓梯上的進度（0～1）；不在樓梯上回傳 null */
export function spiralProgress(s: Spiral, p: Vec2): number | null {
  const dx = p.x - s.cx;
  const dz = p.z - s.cz;
  if (Math.abs(Math.hypot(dx, dz) - s.r) > s.w / 2) return null;
  const sign = Math.sign(s.sweep);
  let u = (Math.atan2(dz, dx) - s.a0) * sign;
  u = ((u % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  const span = Math.abs(s.sweep);
  // 起點前 0.35 rad 也算（和迴廊接在一起，高度 0）；終點過去一點點（容許浮點誤差）也算
  if (u > span + 1e-6 && u < 2 * Math.PI - SPIRAL_LEAD) return null;
  return u > span + 1e-6 ? 0 : Math.min(1, u / span);
}

export const onBoardwalk = (layout: Layout, p: Vec2): boolean => layout.boardwalks.some((r) => inRect(r, p));

/** 有地板（不管上面有沒有東西擋著） */
export function onGround(layout: Layout, p: Vec2): boolean {
  if (layout.beams.some((b) => inBeam(b, p))) return true;
  if (onBoardwalk(layout, p)) return true;
  if (layout.spiral && spiralProgress(layout.spiral, p) !== null) return true;
  const floor = inRing(p) || (layout.hall && inCore(p));
  return floor && !layout.holes.some((h) => inRect(h, p));
}

export function inSolid(s: Solid, p: Vec2): boolean {
  return s.shape === "rect" ? p.x > s.x0 && p.x < s.x1 && p.z > s.z0 && p.z < s.z1 : (p.x - s.x) ** 2 + (p.z - s.z) ** 2 < s.r * s.r;
}

/** 這一點被實心的東西佔著（牆、柱子、供桌、塔身、樓梯）；迴旋樓梯上不算 */
export function solidAt(layout: Layout, p: Vec2): Solid | null {
  if (layout.spiral && spiralProgress(layout.spiral, p) !== null) return null;
  return layout.solids.find((s) => inSolid(s, p)) ?? null;
}

/** 可走的地面（B13）：有地板、沒有被擋著。欄杆不擋人，也不是地面 */
export const walkable = (layout: Layout, p: Vec2): boolean => onGround(layout, p) && solidAt(layout, p) === null;

export function inPuddle(q: Puddle, p: Vec2): boolean {
  const dx = p.x - q.x;
  const dz = p.z - q.z;
  const c = Math.cos(q.rot);
  const s = Math.sin(q.rot);
  const a = dx * c - dz * s;
  const b = dx * s + dz * c;
  return (a / q.rx) ** 2 + (b / q.rz) ** 2 <= 1;
}

/** 點在平台的哪一段：along 是沿著走的座標，onCross 是在平台寬度內 */
function platformAt(p: Platform, point: Vec2) {
  const along = p.axis === "z" ? point.z : point.x;
  const cross = p.axis === "z" ? point.x : point.z;
  return { along, onCross: cross >= p.cross[0] && cross <= p.cross[1] };
}

const STEPS = 3;

/**
 * 地面高度與階梯級數。級數：地面 0、階梯 1～3、平台頂 3；斜坡、迴旋樓梯上是 −1（不算階梯，經過不震）。
 * 級數改變（而且兩邊都不是 −1）就是跨過一級階梯（B10）。
 */
export function groundAt(layout: Layout, point: Vec2): { height: number; level: number } {
  const s = layout.spiral;
  if (s) {
    const u = spiralProgress(s, point);
    if (u !== null && u > 0) return { height: s.rise * u, level: -1 };
  }
  const p = layout.platform;
  if (!p) return { height: 0, level: 0 };
  const { along, onCross } = platformAt(p, point);
  if (!onCross) return { height: 0, level: 0 };
  const H = TOWER.platformHeight;
  const [t0, t1] = p.top;
  if (along >= t0 && along <= t1) return { height: H, level: STEPS };
  const side = along < t0 ? p.low : p.high;
  const d = along < t0 ? t0 - along : along - t1;
  if (d > side.len) return { height: 0, level: 0 };
  if (side.kind === "ramp") return { height: H * (1 - d / side.len), level: -1 };
  // 三級階梯：靠平台的那一級最高
  const i = Math.min(STEPS - 1, Math.floor(d / (side.len / STEPS)));
  return { height: (H * (STEPS - i)) / STEPS, level: STEPS - i };
}

// ---- 機關（B19–B22）：時鐘 t 是出發後的模擬秒數 ----

const phaseIn = (t: number, period: number, from: number, to: number) => {
  const m = ((t % period) + period) % period;
  return m >= from && m < to;
};

export const windOn = (t: number): boolean => phaseIn(t, MECH.wind.period, MECH.wind.from, MECH.wind.to);
export const sprayOn = (t: number): boolean => phaseIn(t, MECH.spray.period, MECH.spray.from, MECH.spray.to);
/** 第幾次噴水（同一次噴水只扣一次溫度） */
export const sprayIndex = (t: number): number => Math.floor(t / MECH.spray.period);
/** 噴過一次之後，噴水區這層之後都算滑區 */
export const sprayWet = (t: number): boolean => t >= MECH.spray.from;

/** 鐘槌的擺角（rad）：0 是垂直，正的往 axis 方向（塔外） */
export const hammerAngle = (t: number): number => MECH.hammer.amp * Math.sin((2 * Math.PI * t) / MECH.hammer.period);

/** 鐘槌頭的位置（世界座標）與沿 axis 的速度方向（+1 往外、−1 往內） */
export function hammerHead(h: Hammer, t: number) {
  const angle = hammerAngle(t);
  const offset = Math.sin(angle) * MECH.hammer.rope;
  const speed = Math.cos((2 * Math.PI * t) / MECH.hammer.period);
  return { x: h.x + h.ax * offset, z: h.z + h.az * offset, y: h.height - Math.cos(angle) * MECH.hammer.rope, dir: speed >= 0 ? 1 : -1 };
}

/** 鐘槌現在打不打得到 p：槌身沿擺動方向、垂直方向都在 0.6 以內 */
export function hammerReaches(h: Hammer, t: number, p: Vec2): boolean {
  const head = hammerHead(h, t);
  const along = (p.x - head.x) * h.ax + (p.z - head.z) * h.az;
  const across = (p.x - h.x) * -h.az + (p.z - h.z) * h.ax;
  return Math.abs(along) < MECH.hammer.reach && Math.abs(across) < MECH.hammer.reach;
}

export const inSprayZone = (s: Spray, p: Vec2): boolean => s.zones.some((z) => inRect(z, p));
export const inWindZone = (w: Wind, p: Vec2): boolean => inDiag(w.zone, p);

/** 這一層機關的週期（秒）；沒有機關是 null */
export function mechanismPeriod(layout: Layout): number | null {
  const m = layout.mechanism;
  if (!m) return null;
  return m.kind === "hammer" ? MECH.hammer.period : m.kind === "wind" ? MECH.wind.period : MECH.spray.period;
}
