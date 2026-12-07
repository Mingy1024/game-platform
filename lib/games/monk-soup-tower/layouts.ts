import { MECH, TOWER } from "./config";

/**
 * 五層塔的手工版型（D1–D11）與地面判定（B11–B19）。第 3 版（2026-12-06）：年久失修的破洞、缺板、腐板，機關只留定時風（第 4、5 層）。
 * 座標是場景單位、俯視的 (x, z)：+z 是前廊（畫線鏡頭那一側），塔身是 |x|、|z| < 3 的方塊，迴廊在 3～5 之間。
 * 每層的判定都用縮放 1（外觀才隨樓層縮小），所以版型可以直接拿來算。
 * 純邏輯，場景（app/games/monk-soup-tower/）照這份資料建模，判定和畫面才會一致。
 *
 * 一層的元素：
 * - 地面：迴廊（扣掉破洞）、殿堂（第 3 層塔身裡面可以走）、橫樑、懸空木棧（扣掉缺板）、迴旋樓梯（扣掉缺的那一級）。
 * - 破洞、缺板（holes）：和尚中心進去就摔（B15）。
 * - 腐板（rots）：同一片累積停留 0.65 秒就塌成破洞（B16）。編號就是陣列索引。
 * - 實心的東西（solids）：塔身、殿堂的牆、柱子、供桌、往上一層的樓梯。路線不能穿過，放開時提示（B2）。
 * - 定時風（wind）：吹得到的範圍與往塔外的方向（B17）。
 * - routes：近路與遠路的參考畫法（測試 D5–D7、D11、C7 與自動駕駛用；玩家看不到）。
 */
export type Vec2 = { x: number; z: number };
export type Rect = { x0: number; x1: number; z0: number; z1: number };
/** 斜放的方塊：中心、長（沿本身的 z 軸）、寬、繞 y 軸轉的角度（和 three.js 的 rotation.y 相同） */
export type Diag = { cx: number; cz: number; len: number; w: number; ry: number };
export type Beam = { kind: "rect" } & Rect;
/** 雨水水窪：橢圓，rx 沿 (cos rot, −sin rot) 方向，rz 垂直於它（和 rotation.y 相同的轉法） */
export type Puddle = { x: number; z: number; rx: number; rz: number; rot: number };
/** 架高平台的一端：三級階梯或斜坡 */
export type Approach = { kind: "steps" | "ramp"; len: number };
/**
 * 架高平台（第 2 層）。axis 是沿哪個軸走；top 是平台頂面在那個軸上的範圍；
 * cross 是另一個軸的範圍（平台的寬）；low／high 是頂面前、後兩端的接法（low 在座標小的那一端）。
 */
export type Platform = { axis: "x" | "z"; top: [number, number]; cross: [number, number]; low: Approach; high: Approach };
/** 迴旋樓梯缺的那一級：進度 u0～u1 之間、離圓心 r0～r1 的那一段沒有板 */
export type SpiralGap = { u0: number; u1: number; r0: number; r1: number };
/** 迴旋樓梯（第 5 層）：圓心、半徑（走的那一圈）、寬、起點角度（x = cx + r cos a、z = cz + r sin a）、轉幾度（帶正負）、爬多高 */
export type Spiral = { cx: number; cz: number; r: number; w: number; a0: number; sweep: number; rise: number; gaps: SpiralGap[] };
/** 實心的東西：塔身、牆、供桌（方塊）、柱子（圓）、往上一層的樓梯 */
export type Solid =
  | ({ shape: "rect"; tag: "core" | "wall" | "altar" | "stair" } & Rect)
  | { shape: "circle"; tag: "pillar"; x: number; z: number; r: number };
/** 欄杆（只是外觀，不擋人，B15） */
export type Rail = { a: Vec2; b: Vec2 };
/** 往上一層的樓梯：rect 是樓梯本身（實心），dir 是往上爬的方向 */
export type Stair = { rect: Rect; dir: Vec2 };
/** 定時風的一塊範圍：(dx, dz) 是往塔外吹的方向（單位向量） */
export type WindZone = { rect: Rect; dx: number; dz: number };

export type Routes = { near: Vec2[]; far: Vec2[]; alt?: Vec2[] };

export type Layout = {
  id: string;
  floor: number;
  /** 塔身裡面是殿堂（第 3 層），可以走 */
  hall: boolean;
  holes: Rect[];
  rots: Rect[];
  beams: Beam[];
  /** 懸空木棧：可以走，每 0.8 單位彈一下（B12） */
  boardwalks: Rect[];
  puddles: Puddle[];
  platform: Platform | null;
  spiral: Spiral | null;
  solids: Solid[];
  rails: Rail[];
  stair: Stair | null;
  /** 定時風（只有第 4、5 層） */
  wind: WindZone[];
  start: Vec2;
  goal: Vec2;
  routes: Routes;
  /** 轉了幾個 90°、有沒有左右翻轉（場景與測試用） */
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
/**
 * 參考路線：折線的每個轉角用圓弧倒角（[x, z, 半徑]，半徑省略是 0），每 0.1 單位一點。
 * 轉角兩邊的線段太短時半徑自動縮小（切點不超過線段的一半）。
 */
function rounded(list: [number, number, number?][]): Vec2[] {
  const P = list.map(([x, z]) => v(x, z));
  const out: Vec2[] = [P[0]!];
  const line = (a: Vec2, b: Vec2) => {
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.1));
    for (let k = 1; k <= n; k++) out.push(v(a.x + ((b.x - a.x) * k) / n, a.z + ((b.z - a.z) * k) / n));
  };
  let from = P[0]!;
  for (let i = 1; i < P.length - 1; i++) {
    const a = P[i - 1]!;
    const c = P[i]!;
    const b = P[i + 1]!;
    const l1 = Math.hypot(c.x - a.x, c.z - a.z);
    const l2 = Math.hypot(b.x - c.x, b.z - c.z);
    const d1 = v((c.x - a.x) / l1, (c.z - a.z) / l1);
    const d2 = v((b.x - c.x) / l2, (b.z - c.z) / l2);
    const turn = Math.atan2(d1.x * d2.z - d1.z * d2.x, d1.x * d2.x + d1.z * d2.z);
    let r = list[i]![2] ?? 0;
    const half = Math.tan(Math.abs(turn) / 2);
    if (r <= 0 || half < 1e-6) {
      line(from, c);
      from = c;
      continue;
    }
    // 切點離轉角 r·tan(θ/2)，不超過兩邊線段的一半
    let t = r * half;
    const cap = Math.min(l1, l2) / 2;
    if (t > cap) {
      t = cap;
      r = t / half;
    }
    const A = v(c.x - d1.x * t, c.z - d1.z * t);
    const sign = Math.sign(turn);
    const center = v(A.x - d1.z * r * sign, A.z + d1.x * r * sign);
    line(from, A);
    const a0 = Math.atan2(A.z - center.z, A.x - center.x);
    const n = Math.max(2, Math.ceil((Math.abs(turn) * r) / 0.1));
    for (let k = 1; k <= n; k++) {
      const ang = a0 + (turn * k) / n;
      out.push(v(center.x + r * Math.cos(ang), center.z + r * Math.sin(ang)));
    }
    from = out[out.length - 1]!;
  }
  line(from, P[P.length - 1]!);
  return out;
}

/** 迴廊外緣的欄杆：side 0 前（z = 5）、1 右（x = 5）、2 後、3 左；gaps 是沿那一邊不放欄杆的範圍 */
type Gap = { side: 0 | 1 | 2 | 3; a: number; b: number };
function outerRails(gaps: Gap[]): Rail[] {
  const rails: Rail[] = [];
  const sides = [(t: number) => v(t, R), (t: number) => v(R, t), (t: number) => v(t, -R), (t: number) => v(-R, t)];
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

/** 破洞碰到外緣的地方欄杆斷掉（外觀） */
function holeGaps(holes: Rect[]): Gap[] {
  const gaps: Gap[] = [];
  for (const h of holes) {
    if (h.z1 >= R - 1e-6) gaps.push({ side: 0, a: h.x0, b: h.x1 });
    if (h.z0 <= -R + 1e-6) gaps.push({ side: 2, a: h.x0, b: h.x1 });
    if (h.x1 >= R - 1e-6) gaps.push({ side: 1, a: h.z0, b: h.z1 });
    if (h.x0 <= -R + 1e-6) gaps.push({ side: 3, a: h.z0, b: h.z1 });
  }
  return gaps;
}

/** 往上一層的樓梯貼著外緣：那一段不放欄杆（不然欄杆會插在樓梯裡） */
function stairGaps(stair: Stair | null): Gap[] {
  if (!stair) return [];
  const r = stair.rect;
  // 用爬的方向分辨貼哪一邊（樓梯可能一路爬到轉角，同時碰到兩邊）
  if (stair.dir.x !== 0) return [{ side: r.z1 >= R - 1e-6 ? 0 : 2, a: r.x0 - 0.1, b: r.x1 + 0.1 }];
  return [{ side: r.x1 >= R - 1e-6 ? 1 : 3, a: r.z0 - 0.1, b: r.z1 + 0.1 }];
}

/** 往上一層的樓梯：貼著迴廊外側（寬 0.65、長 2.5），從 foot 往 dir 爬；樓梯口在樓梯腳前 0.7、離塔心 4.2 */
const STAIR_WIDTH = 0.65;
const STAIR_LENGTH = 2.5;
function stairAt(side: 0 | 1 | 2 | 3, foot: number, dir: 1 | -1): { stair: Stair; goal: Vec2 } {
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
export const PILLARS: [number, number][] = [
  [-2.2, -1.6],
  [2.2, -1.6],
  [-2.2, 1.6],
  [2.2, 1.6],
];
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
    ...PILLARS.map(([x, z]): Solid => ({ shape: "circle", tag: "pillar", x, z, r: 0.3 })),
  ];
}

type Def = {
  id: string;
  floor: number;
  hall?: boolean;
  holes?: Rect[];
  rots?: Rect[];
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
  wind?: WindZone[];
  start: Vec2;
  routes: Routes;
};

function build(def: Def): Layout {
  const stairInfo = def.stair ? stairAt(def.stair.side, def.stair.foot, def.stair.dir) : null;
  const solids: Solid[] = [...(def.hall ? hallSolids() : [CORE])];
  if (stairInfo) solids.push(solidRect("stair", stairInfo.stair.rect));
  const goal = stairInfo?.goal ?? def.goal!;
  const holes = def.holes ?? [];
  // 參考路線換成這個版型的起點：從離起點最近的轉折點之後接上（換了起點的版型不會先往回走），重複的點去掉
  const fix = (route: Vec2[]) => {
    const head = route.slice(0, Math.max(4, Math.ceil(route.length / 3)));
    const nearest = head.reduce((best, p, i) => (Math.hypot(p.x - def.start.x, p.z - def.start.z) < Math.hypot(head[best]!.x - def.start.x, head[best]!.z - def.start.z) ? i : best), 0);
    const out = [def.start, ...route.slice(nearest + 1, -1), goal];
    return out.filter((p, i) => i === 0 || Math.hypot(p.x - out[i - 1]!.x, p.z - out[i - 1]!.z) > 0.05);
  };
  return {
    id: def.id,
    floor: def.floor,
    hall: def.hall ?? false,
    holes,
    rots: def.rots ?? [],
    beams: def.beams ?? [],
    boardwalks: def.boardwalks ?? [],
    puddles: def.puddles ?? [],
    platform: def.platform ?? null,
    spiral: def.spiral ?? null,
    solids,
    rails: [...outerRails([...(def.gaps ?? []), ...holeGaps(holes), ...stairGaps(stairInfo?.stair ?? null)]), ...(def.extraRails ?? [])],
    stair: stairInfo?.stair ?? null,
    wind: def.wind ?? [],
    start: def.start,
    goal,
    routes: { near: fix(def.routes.near), far: fix(def.routes.far), ...(def.routes.alt ? { alt: fix(def.routes.alt) } : {}) },
    turns: 0,
    flipped: false,
  };
}

// ---- 代表版型（固定關卡用，設計稿 C1 的五層） ----

/**
 * 第 1 層：前廊 → 右廊，教學層。前右轉角內側一個大破洞（教「洞＝會掉」）。
 * 近：貼著洞邊繞過轉角（外側只剩約 1 寬，轉彎要畫慢）；遠：反方向繞左廊、後廊（路寬、沒有洞，可以一路跑）。沒有腐板、沒有風。
 */
const F1: Def = {
  id: "1a",
  floor: 1,
  holes: [rect(C, 3.95, C, 3.95)],
  puddles: [puddle(4.45, 0.8, 0.4, 0.55)],
  stair: { side: 1, foot: -2.6, dir: -1 },
  start: v(-2, 4),
  routes: {
    near: rounded([[-2, 4], [-0.6, 4.42, 1.6], [4.42, 4.42, 0.9], [4.42, -1.2, 0.8], [4.2, -1.9]]),
    far: rounded([[-2, 4], [-4, 4, 1], [-4, -4, 1], [3.68, -4, 0.68], [3.68, -2.9, 1], [4.2, -1.9]]),
  },
};

/**
 * 第 2 層：右廊 → 後廊。後廊中段架高平台（三級階梯上、斜坡下）；欄杆外有懸空木棧。
 * 近：轉角要慢，接著平台階梯前一整片腐板要快步衝過（教「腐板要快」），馬上上階梯。
 * 遠：走欄杆外的木棧，木棧交錯缺板（缺口佔一半寬，旁邊留 1.1），要左右閃；不用踩腐板。沒有風。
 */
const F2: Def = {
  id: "2a",
  floor: 2,
  platform: { axis: "x", top: [-0.6, 1.0], cross: [-4.95, -3.05], low: { kind: "ramp", len: 1.2 }, high: { kind: "steps", len: 0.9 } },
  boardwalks: [rect(-3.0, 4.6, -6.6, -4.9)],
  holes: [rect(2.3, 2.9, -6.6, -6.0), rect(0.1, 0.7, -5.5, -4.9), rect(-1.7, -1.1, -6.6, -6.0)],
  rots: [rect(1.95, 2.7, -5.0, -3.0)],
  puddles: [puddle(4.0, -1.0, 0.4, 0.55)],
  gaps: [
    { side: 2, a: -3.0, b: -0.9 },
    { side: 2, a: 2.95, b: 4.6 },
  ],
  stair: { side: 2, foot: -3.0, dir: -1 },
  start: v(4, 0.5),
  routes: {
    near: rounded([[4, 0.5], [4, -4, 1], [-1.9, -4, 0.5], [-2.3, -4.2]]),
    far: rounded([[4, 0.5], [3.95, -5.45, 1], [2.1, -5.45, 1.2], [0.9, -6.05, 1.2], [-0.1, -6.05, 1.2], [-1.0, -5.5, 1.0], [-2.3, -4.2]]),
  },
};

/**
 * 第 3 層：後廊 → 前廊。塔內殿堂（前後門寬 1.2、供桌、四根柱子）。
 * 近：穿殿堂，要在柱子間轉彎（要慢）又要衝過供桌右邊那片腐板（要快）；供桌左邊一個破洞。
 * 遠：繞右廊（安全、一個水窪）；另一條繞左廊（兩個交錯破洞）。鐘槌拿掉，沒有風。
 */
const F3: Def = {
  id: "3a",
  floor: 3,
  hall: true,
  holes: [rect(-1.9, -0.75, -0.5, 0.5), rect(-5, -4.2, -2.4, -1.5), rect(-3.8, -3.0, 1.0, 1.9)],
  rots: [rect(0.75, 1.9, -0.375, 0.375)],
  puddles: [puddle(3.95, 3.75, 0.75, 0.55)],
  gaps: [{ side: 3, a: -0.7, b: 0.7 }],
  stair: { side: 0, foot: -0.4, dir: -1 },
  start: v(1.4, -4.2),
  routes: {
    near: rounded([[1.4, -4.2], [0.05, -4.2, 0.9], [0.05, -2.5, 0.9], [1.32, -1.25, 0.9], [1.32, 1.25, 0.9], [0.05, 2.5, 0.9], [0.05, 3.6, 0.4], [0.3, 4.2]]),
    far: rounded([[1.4, -4.2], [4, -4, 1], [4, 3.68, 1], [1.2, 3.68, 0.6], [0.3, 4.2]]),
    alt: rounded([[1.4, -4.2], [-3.6, -4, 0.6], [-3.6, -1.0, 1.4], [-4.4, 0.4, 1.4], [-4.4, 3.68, 0.7], [0.0, 3.68, 0.4], [0.3, 4.2]]),
  },
};

/**
 * 第 4 層（呈現畫面這一層）：前廊 → 右廊。前廊大塊塌掉只剩外緣 0.5 寬的窄條（有風）。
 * 近：外緣窄條 → 快步衝過腐板 → 貼著轉角破洞外側轉彎 → 閃過右廊三個交錯破洞。
 * 遠：反方向繞左廊、後廊（各有小破洞、一片腐板佔半邊，路寬 ≥ 1.1）。定時風吹前廊與右廊的外緣一帶。
 */
const WIND4: WindZone[] = [
  { rect: rect(-R - 0.3, R + 0.3, 3.9, R + 0.3), dx: 0, dz: 1 },
  { rect: rect(3.9, R + 0.3, -R - 0.3, 3.9), dx: 1, dz: 0 },
];
const F4: Def = {
  id: "4a",
  floor: 4,
  holes: [
    rect(-1.0, 1.1, C, 4.5),
    rect(3.7, 4.15, 3.7, 4.15),
    rect(3.0, 3.7, 1.6, 2.2),
    rect(4.3, R, -0.2, 0.4),
    rect(3.0, 3.6, -1.75, -1.2),
    rect(-3.5, -2.8, 4.35, R),
    rect(-R, -4.35, 4.35, R),
    rect(-R, -4.1, 1.0, 2.0),
    rect(-3.7, -3.0, -2.0, -1.2),
    rect(-1.45, -0.3, -3.9, -3.0),
  ],
  rots: [rect(1.6, 2.35, C, R), rect(1.4, 2.15, -3.9, -3.0)],
  puddles: [puddle(4.5, 3.0, 0.3, 0.45), puddle(-4.25, -2.9, 0.45, 0.6)],
  // 塌掉的前廊連欄杆一起掉了，窄條外面沒有欄杆
  gaps: [{ side: 0, a: -1.4, b: 3.5 }],
  stair: { side: 1, foot: -2.5, dir: -1 },
  wind: WIND4,
  start: v(-2, 4),
  routes: {
    near: rounded([[-2, 4], [-1.4, 4.68, 0.8], [4.6, 4.68, 0.9], [4.6, 2.4, 1.2], [3.85, 0.75, 1.2], [3.85, -0.3, 1.0], [4.2, -1.8]]),
    far: rounded([[-2, 4], [-3.55, 3.7, 0.6], [-3.55, 0.3, 1.2], [-4.35, -0.9, 1.2], [-4.35, -4.45, 0.8], [3.68, -4.45, 0.6], [3.68, -2.8, 1], [4.2, -1.8]]),
  },
};

/**
 * 第 5 層：右廊 → 塔頂（第 55 題：接第 4 層的樓梯口，整層左右翻過來）。下面先照左右翻轉前的樣子定義（從左廊出發），build 之後再翻。
 * 近：欄杆外的 L 形橫樑（寬 0.6～0.85，中段一片腐板要快，風吹得到）；遠：內側迴廊（寬 1.5，兩個轉角破洞）。
 * 最後都要走 3/4 圈迴旋樓梯，樓梯有一級外側缺板。
 */
/** 樓梯寬 1.7（外側缺板 0.55 之後還留 1.15，遠路也過得去，D6） */
const SPIRAL5: Spiral = { cx: 2.3, cz: 6.3, r: 1.4, w: 1.7, a0: -Math.PI / 2, sweep: (3 * Math.PI) / 2, rise: 2.4, gaps: [{ u0: 0.5, u1: 0.58, r0: 1.7, r1: 2.3 }] };
/** 迴旋樓梯上的參考路線：經過缺板那一級時平順地往內側靠 0.25 */
const spiralRoute = (s: Spiral): Vec2[] =>
  Array.from({ length: 67 }, (_, i) => {
    const u = (i + 1) / 67;
    const a = s.a0 + s.sweep * u;
    const bump = Math.max(0, 1 - Math.abs(u - 0.54) / 0.2);
    const r = s.r - 0.25 * (bump * bump * (3 - 2 * bump));
    return v(s.cx + r * Math.cos(a), s.cz + r * Math.sin(a));
  });
const F5L: Def = {
  id: "5a",
  floor: 5,
  // 外側塌掉，只剩欄杆外的 L 形橫樑；內側迴廊兩個轉角破洞
  // 內側迴廊前左轉角整片塌掉（近路只能走外側橫樑；遠路要繞後廊、右廊一大圈），前廊再一個小破洞
  holes: [rect(-5.1, -4.5, 1.6, 4.5), rect(-4.5, -1.0, 4.5, 5.1), rect(-4.5, -3.0, 3.0, 4.5), rect(-2.4, -1.95, C, 3.4)],
  rots: [rect(-5.45, -4.6, 2.5, 3.25)],
  beams: [beam(-5.45, -4.6, 0.8, 5.45), beam(-5.45, -3.4, 4.6, 5.45), beam(-3.4, -1.8, 4.8, 5.4), beam(-1.8, 0.2, 4.6, 5.45), beam(0.2, 2.7, 4.5, 5.6)],
  spiral: SPIRAL5,
  gaps: [
    { side: 3, a: 0.3, b: R + 1 },
    // 迴旋樓梯外圈的踏板蓋在前緣上方，那一段不放欄杆
    { side: 0, a: -R - 1, b: 4.2 },
  ],
  extraRails: [
    { a: v(-4.5, 1.6), b: v(-4.5, 4.5) },
    { a: v(-4.5, 4.5), b: v(-1.0, 4.5) },
  ],
  stair: null,
  goal: v(SPIRAL5.cx + SPIRAL5.r * Math.cos(SPIRAL5.a0 + SPIRAL5.sweep), SPIRAL5.cz + SPIRAL5.r * Math.sin(SPIRAL5.a0 + SPIRAL5.sweep)),
  wind: [
    { rect: rect(-5.7, -4.5, 0.6, 5.7), dx: -1, dz: 0 },
    { rect: rect(-4.5, 0.4, 4.5, 5.7), dx: 0, dz: 1 },
  ],
  start: v(-4, 0.2),
  routes: {
    near: [...rounded([[-4, 0.2], [-5.02, 1.2, 0.9], [-5.25, 5.25, 1.2], [1.3, 5.1, 1.0], [2.3, 4.9]]), ...spiralRoute(SPIRAL5)],
    far: [...rounded([[-4, 0.2], [-4, -4, 1.2], [4, -4, 1.2], [4, 3.7, 1.0], [1.1, 3.7, 0.8], [1.3, 4.9, 0.6], [2.3, 4.9]]), ...spiralRoute(SPIRAL5)],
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
    rots: layout.rots.map((h) => mapRect(h, f)),
    beams: layout.beams.map((b) => ({ kind: "rect" as const, ...mapRect(b, f) })),
    boardwalks: layout.boardwalks.map((r) => mapRect(r, f)),
    puddles: layout.puddles.map(mapPuddle),
    platform: layout.platform ? mapPlatform(layout.platform, kind) : null,
    spiral: layout.spiral ? mapSpiral(layout.spiral, kind, f) : null,
    solids: layout.solids.map(mapSolid),
    rails: layout.rails.map((r) => ({ a: f(r.a), b: f(r.b) })),
    stair: layout.stair ? { rect: mapRect(layout.stair.rect, f), dir: f(layout.stair.dir) } : null,
    wind: layout.wind.map((w) => {
      const d = f(v(w.dx, w.dz));
      return { rect: mapRect(w.rect, f), dx: d.x, dz: d.z };
    }),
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

/** 轉 180°（前後左右對調） */
const turn180 = (layout: Layout, id: string): Layout => ({ ...transform(transform(layout, "rot"), "rot"), id });

/** 左右翻轉（x → −x） */
export function flipLayout(layout: Layout): Layout {
  return layout.flipped ? layout : transform(layout, "mirror");
}

/** 第 5 層：定義時從左廊出發，代表版型整層左右翻過來（第 55 題）；翻過來的才算「沒翻轉」 */
const mirrored = (def: Def): Layout => ({ ...transform(build(def), "mirror"), flipped: false });

/** 同一個代表版型換起點與水窪（同一層的版型用同一種拿手地形，D4） */
const variant = (def: Def, id: string, change: Partial<Def>): Def => ({ ...def, ...change, id });

const A1 = build(F1);
const A2 = build(F2);
const A3 = build(F3);
const A4 = build(F4);
const A5 = mirrored(F5L);
const C1 = build(variant(F1, "1c", { start: v(-1, 4), puddles: [puddle(4.2, 1.6, 0.45, 0.6), puddle(-4.0, 1.0, 0.5, 0.35)] }));
const C2 = build(variant(F2, "2c", { start: v(4, 1.5), puddles: [puddle(4.2, -0.6, 0.4, 0.5), puddle(-3.9, -3.7, 0.4, 0.35)] }));
const C3 = build(variant(F3, "3c", { start: v(-0.8, -4.1), puddles: [puddle(4.1, -2.4, 0.5, 0.6), puddle(4.1, 2.0, 0.45, 0.55)] }));
const C4 = build(variant(F4, "4c", { start: v(-2.6, 4.0), puddles: [puddle(4.45, -0.9, 0.35, 0.45), puddle(-1.5, -4.45, 0.6, 0.42)] }));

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
    mirrored(variant(F5L, "5b", { start: v(-4, -1.2) })),
    mirrored(variant(F5L, "5c", { start: v(-3.7, 0.8), puddles: [puddle(0.2, 3.7, 0.45, 0.35)] })),
    mirrored(variant(F5L, "5d", { start: v(-3.7, -0.6), puddles: [puddle(-3.9, -1.8, 0.45, 0.35)] })),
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
/** 嚴格在方塊裡（邊界不算），破洞與腐板用：剛好踩在洞邊不算掉下去 */
const insideRect = (r: Rect, p: Vec2) => p.x > r.x0 && p.x < r.x1 && p.z > r.z0 && p.z < r.z1;

/** 點在斜放方塊的本身座標（lx 沿寬、lz 沿長） */
export function diagLocal(b: Diag, p: Vec2) {
  const dx = p.x - b.cx;
  const dz = p.z - b.cz;
  const c = Math.cos(b.ry);
  const s = Math.sin(b.ry);
  return { lx: dx * c - dz * s, lz: dx * s + dz * c };
}

export const inBeam = (b: Beam, p: Vec2): boolean => inRect(b, p);

/** 迴廊（塔身外、外緣內） */
export function inRing(p: Vec2): boolean {
  const ax = Math.abs(p.x);
  const az = Math.abs(p.z);
  if (ax > R || az > R) return false;
  return !(ax < C && az < C);
}

const inCore = (p: Vec2) => Math.abs(p.x) < C && Math.abs(p.z) < C;

const SPIRAL_LEAD = 0.35;

/** 迴旋樓梯上的進度（0～1）；不在樓梯上回傳 null（不管有沒有缺板） */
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

/** 在迴旋樓梯起點前的引道（起點前 0.35 rad，接迴廊的那段） */
export function inSpiralLead(s: Spiral, p: Vec2): boolean {
  if (spiralProgress(s, p) === null) return false;
  let u = (Math.atan2(p.z - s.cz, p.x - s.cx) - s.a0) * Math.sign(s.sweep);
  u = ((u % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  return u > Math.abs(s.sweep) + 1e-6;
}

/** 迴旋樓梯的級數：每級高不超過 0.05 */
export const spiralSteps = (rise: number) => Math.max(18, Math.ceil(rise / 0.05));

/** 一片踏板（俯視是轉了 angle 的矩形）：中心、沿半徑的寬、沿切線的長、頂面高度 */
export type Tread = { x: number; z: number; angle: number; radial: number; along: number; top: number };

/**
 * 迴旋樓梯的踏板（畫面、碰撞、腳底高度共用，R8）：每級一片，頂面是該級中心的高度。
 * 沿切線的長度用外圈的弧長再多 6%，整條樓梯帶（含內外圈）都有板子蓋著；相鄰兩片重疊的地方，上面那片蓋住下面那片。
 * 缺板那幾級外側沒有板（到缺口內緣為止）。
 */
export function spiralTreads(sp: Spiral): Tread[] {
  const steps = spiralSteps(sp.rise);
  const out: Tread[] = [];
  for (let i = 0; i < steps; i++) {
    const u = (i + 0.5) / steps;
    const a = sp.a0 + sp.sweep * u;
    // 中心落在缺板範圍裡的那幾級，外側沒有板
    const gap = sp.gaps.find((g) => u > g.u0 && u < g.u1);
    // 內外緣各多伸出 0.05：矩形的直邊在偏離踏板中心的角度上會往內縮，伸出一點才蓋得到可走範圍的邊（第 3 輪 A6）。
    // 缺板那幾級的外側停在缺口內緣，不伸出
    const r0 = sp.r - sp.w / 2 - 0.05;
    const r1 = gap ? Math.min(sp.r + sp.w / 2, gap.r0) : sp.r + sp.w / 2 + 0.05;
    const rm = (r0 + r1) / 2;
    out.push({ x: sp.cx + rm * Math.cos(a), z: sp.cz + rm * Math.sin(a), angle: a, radial: r1 - r0, along: ((Math.abs(sp.sweep) * (sp.r + sp.w / 2)) / steps) * 1.06, top: sp.rise * u });
  }
  return out;
}

/** 這一點腳下最高的踏板頂面；沒有踏板蓋著回傳 null */
export function treadTopAt(sp: Spiral, p: Vec2): number | null {
  let best: number | null = null;
  for (const t of spiralTreads(sp)) {
    const dx = p.x - t.x;
    const dz = p.z - t.z;
    const radial = dx * Math.cos(t.angle) + dz * Math.sin(t.angle);
    const along = -dx * Math.sin(t.angle) + dz * Math.cos(t.angle);
    if (Math.abs(radial) <= t.radial / 2 && Math.abs(along) <= t.along / 2 && (best === null || t.top > best)) best = t.top;
  }
  return best;
}

/**
 * 和尚站的高度（畫面的腳底、墜落起點，R8）：迴旋樓梯上是腳下最高的踏板頂面，其他地方同 groundAt。
 * 湯晃的坡度仍用 groundAt 的連續坡高（樓梯整體的坡度）。
 */
export function standHeight(layout: Layout, p: Vec2): number {
  const sp = layout.spiral;
  if (sp && spiralProgress(sp, p) !== null) {
    const top = treadTopAt(sp, p);
    if (top !== null) return top;
  }
  return groundAt(layout, p).height;
}

/** 迴旋樓梯缺板的那一級（踩到就掉下去） */
export function inSpiralGap(s: Spiral, p: Vec2): boolean {
  const u = spiralProgress(s, p);
  if (u === null) return false;
  const r = Math.hypot(p.x - s.cx, p.z - s.cz);
  // 缺板範圍附近、腳下真的沒有踏板（和畫面、碰撞共用 spiralTreads，R8）
  return s.gaps.some((g) => u > g.u0 - 0.03 && u < g.u1 + 0.03 && r > g.r0 - 0.06 && r < g.r1) && treadTopAt(s, p) === null;
}

export const onBoardwalk = (layout: Layout, p: Vec2): boolean => layout.boardwalks.some((r) => inRect(r, p));

/** 腐板編號（不在腐板上是 −1） */
export function rotAt(layout: Layout, p: Vec2): number {
  return layout.rots.findIndex((r) => insideRect(r, p));
}

/** 已經塌掉的腐板（編號集合） */
export type Collapsed = ReadonlySet<number>;
const NONE: Collapsed = new Set<number>();

/** 在破洞（含缺板、塌掉的腐板）裡 */
export function inHole(layout: Layout, p: Vec2, collapsed: Collapsed = NONE): boolean {
  if (collapsed.size > 0 && layout.rots.some((r, i) => collapsed.has(i) && insideRect(r, p))) return true;
  if (layout.beams.some((b) => inBeam(b, p))) return false;
  // 引道：腳下有踏板或真的地板才算（引道伸到迴廊外的部分是空的，Codex 第 3 版審查第 4 輪 A6）
  if (layout.spiral && inSpiralLead(layout.spiral, p)) {
    if (treadTopAt(layout.spiral, p) !== null) return false;
  } else if (layout.spiral && spiralProgress(layout.spiral, p) !== null) return inSpiralGap(layout.spiral, p);
  return layout.holes.some((h) => insideRect(h, p));
}

/** 有地板（不管上面有沒有東西擋著） */
export function onGround(layout: Layout, p: Vec2, collapsed: Collapsed = NONE): boolean {
  if (collapsed.size > 0 && layout.rots.some((r, i) => collapsed.has(i) && insideRect(r, p))) return false;
  if (layout.beams.some((b) => inBeam(b, p))) return true;
  if (layout.spiral && inSpiralLead(layout.spiral, p)) {
    if (treadTopAt(layout.spiral, p) !== null) return true;
  } else if (layout.spiral && spiralProgress(layout.spiral, p) !== null) return !inSpiralGap(layout.spiral, p);
  const floor = inRing(p) || (layout.hall && inCore(p)) || onBoardwalk(layout, p);
  return floor && !layout.holes.some((h) => insideRect(h, p));
}

/** 和尚身體的半徑（俯視）：路線離牆、柱子太近會擦到（B2），走到完好的欄杆前就會撞斷欄杆摔出去（B15、R8） */
export const BODY_RADIUS = 0.22;

/** margin：往外放寬多少（路線檢查用身體半徑） */
export function inSolid(s: Solid, p: Vec2, margin = 0): boolean {
  if (s.shape === "circle") return (p.x - s.x) ** 2 + (p.z - s.z) ** 2 < (s.r + margin) ** 2;
  const dx = Math.max(s.x0 - p.x, 0, p.x - s.x1);
  const dz = Math.max(s.z0 - p.z, 0, p.z - s.z1);
  if (margin <= 0) return p.x > s.x0 && p.x < s.x1 && p.z > s.z0 && p.z < s.z1;
  return dx * dx + dz * dz < margin * margin;
}

/** 欄杆實際的位置（外緣的欄杆立在收邊木上，往內收 0.08；畫面與判定共用） */
export function railLine(rail: Rail): { a: Vec2; b: Vec2 } {
  const inset = (q: Vec2) => v(Math.abs(q.x) >= R - 1e-6 ? q.x - Math.sign(q.x) * 0.08 : q.x, Math.abs(q.z) >= R - 1e-6 ? q.z - Math.sign(q.z) * 0.08 : q.z);
  return { a: inset(rail.a), b: inset(rail.b) };
}

/** 身體碰到哪一段欄杆（中心離欄杆 BODY_RADIUS 以內）：回傳欄杆編號與碰到的點；沒碰到是 null */
export function railHit(layout: Layout, p: Vec2): { rail: number; at: Vec2 } | null {
  for (let i = 0; i < layout.rails.length; i++) {
    const { a, b } = railLine(layout.rails[i]!);
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / len2));
    const at = v(a.x + dx * t, a.z + dz * t);
    if (Math.hypot(p.x - at.x, p.z - at.z) < BODY_RADIUS) return { rail: i, at };
  }
  return null;
}

/** 這一點被實心的東西佔著（牆、柱子、供桌、塔身、樓梯）；迴旋樓梯上不算。margin：往外放寬 */
export function solidAt(layout: Layout, p: Vec2, margin = 0): Solid | null {
  if (layout.spiral && spiralProgress(layout.spiral, p) !== null) return null;
  return layout.solids.find((s) => inSolid(s, p, margin)) ?? null;
}

/** 可走的地面：有地板、沒有被擋著。欄杆不擋人，也不是地面 */
export const walkable = (layout: Layout, p: Vec2, collapsed: Collapsed = NONE): boolean => onGround(layout, p, collapsed) && solidAt(layout, p) === null;

/** 會摔下去的地方：沒有地板、也不是實心的東西（塔身、牆裡面不算） */
export const fallArea = (layout: Layout, p: Vec2, collapsed: Collapsed = NONE): boolean => !onGround(layout, p, collapsed) && solidAt(layout, p) === null;

/** 摔法：踩進破洞（含缺板）或走出迴廊外緣（B15、F10）；腐板塌掉另外算 */
export function fallKind(layout: Layout, p: Vec2, collapsed: Collapsed = NONE): "hole" | "edge" {
  return inHole(layout, p, collapsed) ? "hole" : "edge";
}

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
 * 級數改變（而且兩邊都不是 −1）就是跨過一級階梯（B12）。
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

// ---- 定時風（B17、B18）：時鐘 t 是出發後的模擬秒數 ----

/** 風在吹嗎：每 5 秒吹 2 秒，第 [2, 4)、[7, 9)… 秒 */
export function windOn(t: number): boolean {
  const { period, from, to } = MECH.wind;
  const m = ((t % period) + period) % period;
  return m >= from - 1e-9 && m < to - 1e-9;
}

/** 這一點在哪一塊風區（往外吹的方向）；不在風區是 null */
export function windZoneAt(layout: Layout, p: Vec2): WindZone | null {
  return layout.wind.find((w) => inRect(w.rect, p)) ?? null;
}

/** 這一層有沒有風（風的時鐘只在有風的層顯示，F14） */
export const hasWind = (layout: Layout): boolean => layout.wind.length > 0;
