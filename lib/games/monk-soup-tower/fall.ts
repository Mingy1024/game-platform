import { fallCloseCamera, type CameraPose } from "./camera";
import { CAMERA } from "./config";
import { cliffRadius, EAVE_OVER, ROOF_THICK, roofHeight, type GeoBox, type Part, type Roof, type TowerGeometry } from "./geometry";

/**
 * 墜落的簡化物理（R1–R9）：只影響演出，不影響分數、層數與結算（R9）。
 *
 * - 場景碰撞體：geometry.ts 的方塊（有方向的長方體）、屋面（roofHeight）、懸崖（cliffRadius）、松樹（圓柱＋圓錐）、塔剎（圓柱）。
 *   畫面就是照同一份資料畫的，所以「沒有重疊」等於「看起來沒有穿模」。
 * - 和尚：一個剛體（身體膠囊＋頭），加上兩手兩腳四顆會揮動的膠囊。手腳揮到會碰到東西的位置就收回來（R2）。
 * - 碗、湯滴、腐板碎片、斷掉的欄杆：各自是小剛體或粒子，一樣會撞到場景（R5）。
 * - 每個畫面分 4 個子步（1/240 秒）：速度最快約 20 單位／秒，一個子步移動 0.08，比最小的碰撞球還小，不會穿過薄的木板。
 * - 碰撞解法：每個子步把每顆碰撞球推出場景（推到剛好碰到），再用衝量處理反彈與摩擦；推完重疊量一定 ≤ 容許值（R7）。
 *
 * 純邏輯：固定時間步長、沒有亂數（用 seed 決定手腳亂揮的相位），同一個起點一定得到同一段墜落。
 */
export type V3 = { x: number; y: number; z: number };
type Quat = { x: number; y: number; z: number; w: number };

const v3 = (x = 0, y = 0, z = 0): V3 => ({ x, y, z });
const add = (a: V3, b: V3): V3 => v3(a.x + b.x, a.y + b.y, a.z + b.z);
const sub = (a: V3, b: V3): V3 => v3(a.x - b.x, a.y - b.y, a.z - b.z);
const mul = (a: V3, s: number): V3 => v3(a.x * s, a.y * s, a.z * s);
const dot = (a: V3, b: V3) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a: V3, b: V3): V3 => v3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
const len = (a: V3) => Math.hypot(a.x, a.y, a.z);
const norm = (a: V3): V3 => {
  const l = len(a) || 1;
  return v3(a.x / l, a.y / l, a.z / l);
};
function rotate(q: Quat, p: V3): V3 {
  // p' = q p q*
  const ix = q.w * p.x + q.y * p.z - q.z * p.y;
  const iy = q.w * p.y + q.z * p.x - q.x * p.z;
  const iz = q.w * p.z + q.x * p.y - q.y * p.x;
  const iw = -q.x * p.x - q.y * p.y - q.z * p.z;
  return v3(ix * q.w + iw * -q.x + iy * -q.z - iz * -q.y, iy * q.w + iw * -q.y + iz * -q.x - ix * -q.z, iz * q.w + iw * -q.z + ix * -q.y - iy * -q.x);
}
function qmul(a: Quat, b: Quat): Quat {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}
function qnorm(q: Quat): Quat {
  const l = Math.hypot(q.x, q.y, q.z, q.w) || 1;
  return { x: q.x / l, y: q.y / l, z: q.z / l, w: q.w / l };
}
const qaxis = (axis: V3, angle: number): Quat => {
  const s = Math.sin(angle / 2);
  const n = norm(axis);
  return { x: n.x * s, y: n.y * s, z: n.z * s, w: Math.cos(angle / 2) };
};

// ---- 場景碰撞體 ----

/** 有方向的長方體：中心、三個軸（單位向量）、半邊長 */
type Obb = { c: V3; ax: V3; ay: V3; az: V3; h: V3; lo: V3; hi: V3; id: number };
type Cyl = { a: V3; u: V3; len: number; r0: number; r1: number; lo: V3; hi: V3 };
export type Contact = { depth: number; n: V3 };

/** three.js Euler（順序 YXZ）的三個軸 */
function axesOf(rx: number, ry: number, rz: number): [V3, V3, V3] {
  const q = qmul(qmul(qaxis(v3(0, 1, 0), ry), qaxis(v3(1, 0, 0), rx)), qaxis(v3(0, 0, 1), rz));
  return [rotate(q, v3(1, 0, 0)), rotate(q, v3(0, 1, 0)), rotate(q, v3(0, 0, 1))];
}

const CELL = 1;
const key = (i: number, j: number, k: number) => ((i + 512) * 1024 + (j + 512)) * 1024 + (k + 512);

export class World {
  obbs: Obb[] = [];
  cyls: Cyl[] = [];
  roofs: Roof[];
  geo: TowerGeometry;
  private grid = new Map<number, number[]>();
  /** 拿掉的方塊（塌掉的腐板、斷掉的欄杆） */
  removed = new Set<number>();

  /** skip：不算進來的部分（例如走路時藏起來的 upper，鏡頭可以在那裡） */
  constructor(geo: TowerGeometry, skip: Part[] = []) {
    this.geo = geo;
    this.roofs = geo.roofs.filter((roof) => !skip.includes(roof.part));
    geo.boxes.forEach((b, id) => {
      if (!skip.includes(b.part)) this.addBox(b, id);
    });
    for (const p of geo.pines) {
      const u = v3(p.ux, p.uy, p.uz);
      const s = p.size;
      // 樹幹：從地面往上 0.7s、半徑 0.1s；樹冠：0.35s～1.65s、底部半徑 0.62s 的圓錐
      this.addCyl(v3(p.x, p.y, p.z), u, 0.7 * s, 0.1 * s, 0.08 * s);
      this.addCyl(add(v3(p.x, p.y, p.z), mul(u, 0.35 * s)), u, 1.3 * s, 0.62 * s, 0.02);
    }
    // 塔剎在最上面的屋頂上，跟著 upper 一起藏
    if (geo.spire && !skip.includes("upper")) {
      const sp = geo.spire;
      this.addCyl(v3(sp.x, sp.y, sp.z), v3(0, 1, 0), sp.height, sp.radius, sp.radius * 0.6);
    }
  }

  private addBox(b: GeoBox, id: number) {
    const [ax, ay, az] = axesOf(b.rx, b.ry, b.rz);
    const h = v3(b.sx / 2, b.sy / 2, b.sz / 2);
    const c = v3(b.x, b.y, b.z);
    const ex = Math.abs(ax.x) * h.x + Math.abs(ay.x) * h.y + Math.abs(az.x) * h.z;
    const ey = Math.abs(ax.y) * h.x + Math.abs(ay.y) * h.y + Math.abs(az.y) * h.z;
    const ez = Math.abs(ax.z) * h.x + Math.abs(ay.z) * h.y + Math.abs(az.z) * h.z;
    const obb: Obb = { c, ax, ay, az, h, lo: v3(c.x - ex, c.y - ey, c.z - ez), hi: v3(c.x + ex, c.y + ey, c.z + ez), id };
    const index = this.obbs.length;
    this.obbs.push(obb);
    for (let i = Math.floor(obb.lo.x / CELL); i <= Math.floor(obb.hi.x / CELL); i++)
      for (let j = Math.floor(obb.lo.y / CELL); j <= Math.floor(obb.hi.y / CELL); j++)
        for (let k = Math.floor(obb.lo.z / CELL); k <= Math.floor(obb.hi.z / CELL); k++) {
          const kk = key(i, j, k);
          const list = this.grid.get(kk);
          if (list) list.push(index);
          else this.grid.set(kk, [index]);
        }
  }

  private addCyl(a: V3, u: V3, length: number, r0: number, r1: number) {
    const b = add(a, mul(u, length));
    const r = Math.max(r0, r1);
    this.cyls.push({ a, u, len: length, r0, r1, lo: v3(Math.min(a.x, b.x) - r, Math.min(a.y, b.y) - r, Math.min(a.z, b.z) - r), hi: v3(Math.max(a.x, b.x) + r, Math.max(a.y, b.y) + r, Math.max(a.z, b.z) + r) });
  }

  /** 拿掉某個方塊（geometry.boxes 的索引） */
  remove(boxId: number) {
    this.removed.add(boxId);
  }

  /** 球（中心 p、半徑 r）和場景最深的重疊；沒有重疊回傳 null */
  contact(p: V3, r: number): Contact | null {
    let best: Contact | null = null;
    const consider = (c: Contact | null) => {
      if (c && c.depth > 0 && (!best || c.depth > best.depth)) best = c;
    };
    const seen = new Set<number>();
    for (let i = Math.floor((p.x - r) / CELL); i <= Math.floor((p.x + r) / CELL); i++)
      for (let j = Math.floor((p.y - r) / CELL); j <= Math.floor((p.y + r) / CELL); j++)
        for (let k = Math.floor((p.z - r) / CELL); k <= Math.floor((p.z + r) / CELL); k++) {
          const list = this.grid.get(key(i, j, k));
          if (!list) continue;
          for (const index of list) {
            if (seen.has(index)) continue;
            seen.add(index);
            const o = this.obbs[index]!;
            if (this.removed.has(o.id)) continue;
            if (p.x + r < o.lo.x || p.x - r > o.hi.x || p.y + r < o.lo.y || p.y - r > o.hi.y || p.z + r < o.lo.z || p.z - r > o.hi.z) continue;
            consider(obbContact(o, p, r));
          }
        }
    for (const roof of this.roofs) consider(roofContact(roof, p, r));
    consider(cliffContact(this.geo, p, r));
    for (const cyl of this.cyls) {
      if (p.x + r < cyl.lo.x || p.x - r > cyl.hi.x || p.y + r < cyl.lo.y || p.y - r > cyl.hi.y || p.z + r < cyl.lo.z || p.z - r > cyl.hi.z) continue;
      consider(cylContact(cyl, p, r));
    }
    return best;
  }

  /** 這一點在不在任何物體裡面（鏡頭用，R6）：離物體表面 clearance 以內也算 */
  blocked(p: V3, clearance: number = CAMERA.clearance): boolean {
    return this.contact(p, clearance) !== null;
  }

  /**
   * 鏡頭不在物體裡（R6）：從 target 往 desired 每 0.1 單位檢查，碰到東西就停在前一個沒碰到的地方（拉近）。
   * 回傳實際能放的鏡頭位置。
   */
  clearView(target: V3, desired: V3, clearance: number = CAMERA.clearance): V3 {
    const d = sub(desired, target);
    const total = len(d);
    if (total < 1e-6) return desired;
    const steps = Math.ceil(total / 0.1);
    let last = target;
    let started = false;
    for (let i = 1; i <= steps; i++) {
      const p = add(target, mul(d, i / steps));
      const hit = this.blocked(p, clearance);
      // 起點（和尚身上）本身可能貼著地板：離開那一段之後才開始算
      if (!hit) {
        started = true;
        last = p;
      } else if (started) return last;
    }
    // 一路都被擋住（理想位置在牆裡）：留在 target，不能回傳牆裡的位置
    return last;
  }
}

/**
 * 交給畫面前的最後一道檢查（R6，Codex 第 3 版審查第 1 輪 #2）：鏡頭位置在物體裡時，
 * 依序試：從 anchor（和尚頭部）往候選位置拉近、上一幀的安全位置、anchor 正上方每 0.2 單位往上找；都不行才留在 anchor。
 * 走路、過層、送達、墜落每一格都經過這裡，插值的中間點也不會進到物體裡。
 */
export function safeCamera(world: World, candidate: V3, anchor: V3, lastSafe: V3 | null, clearance: number = CAMERA.clearance): V3 {
  if (!world.blocked(candidate, clearance)) return candidate;
  const pulled = world.clearView(anchor, candidate, clearance);
  if (!world.blocked(pulled, clearance)) return pulled;
  if (lastSafe && !world.blocked(lastSafe, clearance)) return lastSafe;
  for (let k = 1; k <= 25; k++) {
    const up = v3(anchor.x, anchor.y + k * 0.2, anchor.z);
    if (!world.blocked(up, clearance)) return up;
  }
  // 錨點本身埋在物體裡（例如岩體內）：往塔外、往上找，直到空中（場景最高處上方一定是空的），不回傳物體裡的位置（第 2 輪 A2）
  const rho = Math.hypot(anchor.x, anchor.z);
  const dir = rho > 1e-3 ? { x: anchor.x / rho, z: anchor.z / rho } : { x: 0, z: 1 };
  for (let k = 1; k <= 400; k++) {
    const p = v3(anchor.x + dir.x * k * 0.25, anchor.y + k * 0.25, anchor.z + dir.z * k * 0.25);
    if (!world.blocked(p, clearance)) return p;
  }
  return v3(anchor.x, anchor.y + 200, anchor.z);
}

function obbContact(o: Obb, p: V3, r: number): Contact | null {
  const d = sub(p, o.c);
  const lx = dot(d, o.ax);
  const ly = dot(d, o.ay);
  const lz = dot(d, o.az);
  const qx = Math.max(-o.h.x, Math.min(o.h.x, lx));
  const qy = Math.max(-o.h.y, Math.min(o.h.y, ly));
  const qz = Math.max(-o.h.z, Math.min(o.h.z, lz));
  const dx = lx - qx;
  const dy = ly - qy;
  const dz = lz - qz;
  const dist = Math.hypot(dx, dy, dz);
  if (dist > r) return null;
  if (dist > 1e-9) {
    const n = add(add(mul(o.ax, dx / dist), mul(o.ay, dy / dist)), mul(o.az, dz / dist));
    return { depth: r - dist, n };
  }
  // 球心在方塊裡面：從最近的一面推出去
  const fx = o.h.x - Math.abs(lx);
  const fy = o.h.y - Math.abs(ly);
  const fz = o.h.z - Math.abs(lz);
  if (fx <= fy && fx <= fz) return { depth: r + fx, n: mul(o.ax, Math.sign(lx) || 1) };
  if (fy <= fz) return { depth: r + fy, n: mul(o.ay, Math.sign(ly) || 1) };
  return { depth: r + fz, n: mul(o.az, Math.sign(lz) || 1) };
}

/** 屋面：屋面以下 ROOF_THICK 的一層殼。屋面上方從屋面法向推出去；簷口外緣從側面推出去；屋殼下面從下面推出去 */
function roofContact(roof: Roof, p: V3, r: number): Contact | null {
  const m = Math.max(Math.abs(p.x), Math.abs(p.z));
  if (m > roof.half + r) return null;
  if (p.y > roof.y + roof.h + roof.lift + r || p.y < roof.y - ROOF_THICK - r - 0.2) return null;
  const inside = m <= roof.half;
  const cx = inside ? p.x : (p.x * roof.half) / m;
  const cz = inside ? p.z : (p.z * roof.half) / m;
  const top = roofHeight(roof, cx * 0.9999, cz * 0.9999);
  if (top === null) return null;
  if (!inside) {
    // 簷口外：和簷口邊緣（top 到 top − 厚度）的距離
    const ey = Math.max(top - ROOF_THICK, Math.min(top, p.y));
    const e = v3(cx, ey, cz);
    const dv = sub(p, e);
    const dist = len(dv);
    if (dist > r || dist < 1e-9) return null;
    return { depth: r - dist, n: mul(dv, 1 / dist) };
  }
  const eps = 0.01;
  const hx = (roofHeight(roof, Math.min(roof.half, cx + eps), cz) ?? top) - (roofHeight(roof, Math.max(-roof.half, cx - eps), cz) ?? top);
  const hz = (roofHeight(roof, cx, Math.min(roof.half, cz + eps)) ?? top) - (roofHeight(roof, cx, Math.max(-roof.half, cz - eps)) ?? top);
  const up = norm(v3(-hx / (2 * eps), 1, -hz / (2 * eps)));
  const above = (p.y - top) * up.y;
  if (above >= 0) return above < r ? { depth: r - above, n: up } : null;
  const below = (top - ROOF_THICK - p.y) * up.y;
  if (below >= 0) return below < r ? { depth: r - below, n: mul(up, -1) } : null;
  // 球心在屋殼裡面：往比較近的那一面推
  return -above < -below ? { depth: r - above, n: up } : { depth: r - below, n: mul(up, -1) };
}

/** 懸崖：山頂是平的、岩壁往外推 */
function cliffContact(geo: TowerGeometry, p: V3, r: number): Contact | null {
  const dy = p.y - geo.peakY;
  if (dy > r) return null;
  const rho = Math.hypot(p.x, p.z);
  const a = Math.atan2(p.z, p.x);
  const surf = cliffRadius(geo, a, Math.min(0, dy));
  if (rho > surf + r) return null;
  const out = rho > 1e-6 ? v3(p.x / rho, 0, p.z / rho) : v3(1, 0, 0);
  if (dy >= 0) {
    // 山頂上方：只有在山頂範圍內才算
    if (rho > surf) return null;
    return { depth: r - dy, n: v3(0, 1, 0) };
  }
  // 岩壁：往外推；岩壁坡度用上下 0.3 的半徑差估
  const s1 = cliffRadius(geo, a, Math.min(0, dy + 0.3));
  const s0 = cliffRadius(geo, a, dy - 0.3);
  const slope = (s0 - s1) / 0.6;
  const n = norm(v3(out.x, slope, out.z));
  const side = (rho - surf) * n.x * out.x + (rho - surf) * n.z * out.z;
  const topGap = -dy;
  if (rho < surf && topGap < surf - rho) return { depth: r + topGap, n: v3(0, 1, 0) };
  return { depth: r - side, n };
}

function cylContact(c: Cyl, p: V3, r: number): Contact | null {
  const d = sub(p, c.a);
  const t = dot(d, c.u);
  if (t < -r || t > c.len + r) return null;
  const tc = Math.max(0, Math.min(c.len, t));
  const radius = c.r0 + ((c.r1 - c.r0) * tc) / c.len;
  const axisPoint = add(c.a, mul(c.u, tc));
  const radial = sub(p, axisPoint);
  const rd = len(radial);
  if (t >= 0 && t <= c.len) {
    if (rd > radius + r) return null;
    const n = rd > 1e-6 ? mul(radial, 1 / rd) : v3(1, 0, 0);
    // 也可能從兩端推出去比較近
    const endGap = Math.min(t, c.len - t);
    if (rd < radius && endGap < radius - rd) return { depth: r + endGap, n: t < c.len / 2 ? mul(c.u, -1) : c.u };
    return { depth: radius + r - rd, n };
  }
  // 兩端外面：和端面圓盤的距離
  const capR = t < 0 ? c.r0 : c.r1;
  const along = t < 0 ? -t : t - c.len;
  const out = Math.max(0, rd - capR);
  const dist = Math.hypot(out, along);
  if (dist > r) return null;
  const n = dist > 1e-9 ? norm(add(mul(c.u, (t < 0 ? -along : along) / dist), rd > 1e-6 ? mul(radial, out / rd / dist) : v3())) : t < 0 ? mul(c.u, -1) : c.u;
  return { depth: r - dist, n };
}

// ---- 剛體 ----

/** 剛體上的一顆碰撞球（本體座標） */
type Ball = { p: V3; r: number };

export type Body = {
  pos: V3;
  q: Quat;
  vel: V3;
  ang: V3;
  balls: Ball[];
  /** 慣量（當成球對稱） */
  inertia: number;
  restitution: number;
  friction: number;
};

const G = 9.8;
const SUBSTEPS = 4;
/** 推出去之後最多還能剩多少重疊（R7 容許 0.02，留一半餘裕） */
const SLOP = 0.005;

/** 剛體前進一個子步：重力、移動、碰撞（推出去＋衝量） */
/** 回傳這一步有沒有碰到東西 */
function stepBody(world: World, b: Body, dt: number, extra: Ball[] = []): boolean {
  const prevPos = b.pos;
  const prevQ = b.q;
  b.vel.y -= G * dt;
  // 空氣阻力（很小，只是讓翻滾不會越轉越快）
  b.vel = mul(b.vel, 1 - 0.05 * dt);
  b.ang = mul(b.ang, 1 - 0.3 * dt);
  b.pos = add(b.pos, mul(b.vel, dt));
  const w = len(b.ang);
  if (w > 1e-6) b.q = qnorm(qmul(qaxis(b.ang, w * dt), b.q));
  const balls = [...b.balls, ...extra];
  let touched = false;
  for (let iter = 0; iter < 48; iter++) {
    let worst: { c: Contact; arm: V3 } | null = null;
    for (const ball of balls) {
      const arm = rotate(b.q, ball.p);
      const c = world.contact(add(b.pos, arm), ball.r);
      if (c && c.depth > SLOP && (!worst || c.depth > worst.c.depth)) worst = { c, arm };
    }
    if (!worst) break;
    touched = true;
    const { c, arm } = worst;
    b.pos = add(b.pos, mul(c.n, c.depth - SLOP * 0.5));
    // 衝量：接觸點的相對速度
    const vp = add(b.vel, cross(b.ang, arm));
    const vn = dot(vp, c.n);
    if (vn < 0) {
      const rn = cross(arm, c.n);
      const k = 1 + dot(rn, rn) / b.inertia;
      const j = (-(1 + b.restitution) * vn) / k;
      b.vel = add(b.vel, mul(c.n, j));
      b.ang = add(b.ang, mul(rn, j / b.inertia));
      // 摩擦
      const vp2 = add(b.vel, cross(b.ang, arm));
      const vt = sub(vp2, mul(c.n, dot(vp2, c.n)));
      const vtl = len(vt);
      if (vtl > 1e-6) {
        const t = mul(vt, 1 / vtl);
        const rt = cross(arm, t);
        const kt = 1 + dot(rt, rt) / b.inertia;
        const jt = Math.min(b.friction * j, vtl / kt);
        b.vel = sub(b.vel, mul(t, jt));
        b.ang = sub(b.ang, mul(rt, jt / b.inertia));
      }
    }
  }
  // 卡在兩個面中間推不乾淨（例如撞進欄杆和柱子的夾角）：退回上一步沒有穿模的位置，速度反彈、轉動減半。
  // 這樣每一步結束時的重疊都不會超過 SLOP 的兩倍（R7，Codex 第 3 版審查第 1 輪 #1）
  // 碰著東西時的滾動／原地打轉阻力（沒有這個，躺在地上會一直慢慢轉，停不下來）
  if (touched) b.ang = mul(b.ang, Math.max(0, 1 - 4 * dt));
  if (deepest(world, b, balls) > SLOP * 2) {
    b.pos = prevPos;
    b.q = prevQ;
    b.vel = mul(b.vel, -b.restitution);
    b.ang = mul(b.ang, 0.5);
  }
  return touched;
}

function deepest(world: World, b: Body, balls: Ball[]): number {
  let worst = 0;
  for (const ball of balls) {
    const c = world.contact(add(b.pos, rotate(b.q, ball.p)), ball.r);
    if (c) worst = Math.max(worst, c.depth);
  }
  return worst;
}

/** 剛體所有碰撞球和場景最深的重疊（測試與檢查用） */
export function bodyOverlap(world: World, b: Body, extra: Ball[] = []): number {
  let worst = 0;
  for (const ball of [...b.balls, ...extra]) {
    const c = world.contact(add(b.pos, rotate(b.q, ball.p)), ball.r);
    if (c) worst = Math.max(worst, c.depth);
  }
  return worst;
}

// ---- 和尚 ----

/** 和尚的大小（模型縮放；畫面的和尚模型用同一個數字） */
export const MONK_SCALE = 1.25;
const S = MONK_SCALE;
/** 剛體原點（重心）離腳底多高 */
export const MONK_COM = 0.62 * S;

/** 膠囊（本體座標、以腳底為原點）：兩端與半徑 */
export type Capsule = { a: V3; b: V3; r: number };
/** 和尚站著時的六顆膠囊（R1）：身體、頭、左右手、左右腳。手腳揮動時端點跟著動 */
export const MONK_CAPSULES = {
  body: { a: v3(0, 0.36 * S, 0), b: v3(0, 0.92 * S, 0), r: 0.19 * S },
  head: { a: v3(0, 1.08 * S, 0.01 * S), b: v3(0, 1.1 * S, 0.01 * S), r: 0.095 * S },
  armL: { a: v3(-0.155 * S, 0.89 * S, 0), b: v3(-0.16 * S, 0.5 * S, 0.05 * S), r: 0.055 * S },
  armR: { a: v3(0.155 * S, 0.89 * S, 0), b: v3(0.16 * S, 0.5 * S, 0.05 * S), r: 0.055 * S },
  legL: { a: v3(-0.07 * S, 0.52 * S, 0), b: v3(-0.07 * S, 0.05 * S, 0), r: 0.055 * S },
  legR: { a: v3(0.07 * S, 0.52 * S, 0), b: v3(0.07 * S, 0.05 * S, 0), r: 0.055 * S },
} as const;
export type LimbName = "armL" | "armR" | "legL" | "legR";
const LIMBS: LimbName[] = ["armL", "armR", "legL", "legR"];

/** 膠囊沿線取幾顆球（間距不超過半徑的一半，球和球之間不會漏） */
function capsuleBalls(c: Capsule, offset: V3): Ball[] {
  const l = len(sub(c.b, c.a));
  const n = Math.max(1, Math.ceil(l / (c.r * 0.5)));
  return Array.from({ length: n + 1 }, (_, i) => ({ p: sub(add(c.a, mul(sub(c.b, c.a), i / n)), offset), r: c.r }));
}

/**
 * 手腳揮動的姿勢：amount 0 是收在身體旁邊、1 是張開亂揮；phase 是揮動的相位（秒）。回傳那隻手腳膠囊的端點（本體座標，以腳底為原點）。
 * 手從肩膀往上、往外揮；腳從髖往前後踢。
 */
export function limbCapsule(name: LimbName, amount: number, phase: number): Capsule {
  const base = MONK_CAPSULES[name];
  const side = name.endsWith("L") ? -1 : 1;
  const arm = name.startsWith("arm");
  // 長度、粗細照畫面的模型：手臂含寬袖（袖口半徑約 0.078）與手掌，腿到腳踝（腳掌另外加球，見 limbBalls）
  const l = arm ? 0.44 * S : 0.49 * S;
  if (arm) {
    // 張開：手往上、往外甩（揮動角度隨時間擺）
    const swing = Math.sin(phase * 9 + (side > 0 ? 0 : Math.PI)) * 0.9;
    const up = amount * (2.1 + swing);
    const outA = amount * (0.9 + 0.3 * Math.sin(phase * 7 + side));
    const dir = norm(v3(side * Math.sin(outA) * Math.cos(up * 0.5), -Math.cos(up) * Math.cos(outA), Math.sin(up) * 0.5 * Math.cos(outA)));
    const a = base.a;
    return { a, b: add(a, mul(dir, l)), r: 0.08 * S };
  }
  const kick = amount * 0.8 * Math.sin(phase * 8 + (side > 0 ? 0 : Math.PI));
  const dir = norm(v3(side * amount * 0.25, -Math.cos(kick), Math.sin(kick)));
  return { a: base.a, b: add(base.a, mul(dir, l)), r: base.r };
}

export type FallStart = {
  kind: "hole" | "rot" | "edge";
  x: number;
  y: number;
  z: number;
  tx: number;
  tz: number;
  v: number;
  /** 撞斷的欄杆（geometry.boxes 的索引，要從場景拿掉、變成碎片） */
  railBoxes?: number[];
  /** 塌掉的腐板（geometry.boxes 的索引） */
  rotBoxes?: number[];
};

export type Debris = { body: Body; boxId: number; size: V3 };
export type Drop = { pos: V3; vel: V3; alive: boolean };

type Anchor = { pos: V3; q: Quat };

export type FallState = {
  world: World;
  monk: Body;
  /** 手腳張開的程度（0～1）與揮動相位 */
  limbs: Record<LimbName, number>;
  /** 卡在夾角裡、退回子步開始狀態的次數（R7 測試檢查不會一直卡住） */
  rollbacks: number;
  /** 身體一直很慢的秒數（手腳收回用） */
  slowFor: number;
  restAnchor: Anchor;
  /** 已經停下（睡著），和尚不再推進 */
  asleep: boolean;
  /** 手腳收著（慢下來後收回，再動起來才張開） */
  tucked: boolean;
  slowAnchor: Anchor;
  phase: number;
  bowl: Body;
  drops: Drop[];
  debris: Debris[];
  time: number;
  /** 沒入雲海的時間（秒）；還沒是 null */
  seaAt: number | null;
  /** 靜止多久了（停在台基、山頂或屋面上） */
  restFor: number;
  /** 這一段墜落中最大的重疊量（R7） */
  maxOverlap: number;
};

/** 和尚剛體的碰撞球（身體＋頭；重心為原點） */
/**
 * 袍子下襬（畫面與碰撞共用，模型單位，乘 S 是遊戲單位）：旋轉體的輪廓 [半徑, 高]、11 道皺褶各往外凸 5.5%（下襬最明顯）、
 * 墜落時翻飛的範圍（只在碰撞球蓋得住的範圍內，Codex 第 3 版審查第 4 輪 A1）
 */
export const MONK_SKIRT = {
  profile: [
    [0.14, 0.66],
    [0.155, 0.58],
    [0.18, 0.46],
    [0.205, 0.34],
    [0.226, 0.26],
    [0.23, 0.25],
  ] as [number, number][],
  folds: 11,
  pleat: 0.055,
  pleatAt: (y: number) => Math.min(1, Math.max(0, (0.62 - y) / 0.36)),
  // 墜落時只放大縮小、不傾斜：下襬繞腳底傾斜會把上半截推出身體（碰撞球跟著身體，不跟著下襬）
  fall: { wide: [1, 1.04] as const, tall: [0.97, 1] as const },
} as const;

/** 下襬一圈碰撞球（模型單位）：高度、離中心的距離、半徑、顆數 */
const SKIRT_RINGS = [
  { y: 0.26, at: 0.17, r: 0.1, n: 16 },
  { y: 0.36, at: 0.12, r: 0.1, n: 10 },
] as const;

function monkBalls(): Ball[] {
  const off = v3(0, MONK_COM, 0);
  const skirt: Ball[] = SKIRT_RINGS.flatMap((ring) =>
    Array.from({ length: ring.n }, (_, i) => {
      const a = (i / ring.n) * Math.PI * 2;
      return { p: sub(v3(Math.cos(a) * ring.at * S, ring.y * S, Math.sin(a) * ring.at * S), off), r: ring.r * S };
    }),
  );
  return [...capsuleBalls(MONK_CAPSULES.body, off), ...capsuleBalls(MONK_CAPSULES.head, off), ...skirt];
}

/** 測試用：身體的碰撞球（相對重心、遊戲單位） */
export const monkBodyBalls = (): Ball[] => monkBalls();

/** 從 a 轉到 b 的最小旋轉（兩個單位向量；畫面用 three.js 的 setFromUnitVectors，算法相同） */
function qFromTo(a: V3, b: V3): Quat {
  const d = dot(a, b);
  if (d < -0.999999) {
    const axis = norm(Math.abs(a.x) < 0.9 ? cross(v3(1, 0, 0), a) : cross(v3(0, 1, 0), a));
    return { x: axis.x, y: axis.y, z: axis.z, w: 0 };
  }
  const c = cross(a, b);
  const q = { x: c.x, y: c.y, z: c.z, w: 1 + d };
  const n = Math.hypot(q.x, q.y, q.z, q.w);
  return { x: q.x / n, y: q.y / n, z: q.z / n, w: q.w / n };
}

/**
 * 一隻手腳的碰撞球：膠囊，腿再加上腳掌與草鞋（畫面上腳掌往前伸，跟著髖的旋轉；Codex 第 3 版審查第 3 輪 A1）。
 */
function limbBalls(name: LimbName, amount: number, phase: number): Ball[] {
  const c = limbCapsule(name, amount, phase);
  const off = v3(0, MONK_COM, 0);
  const balls = capsuleBalls(c, off);
  if (name.startsWith("leg")) {
    const q = qFromTo(v3(0, -1, 0), norm(sub(c.b, c.a)));
    // 畫面：腳踝在腿的末端，腳掌中心在腳踝下方 0.018～0.04、往前 0.035，草鞋長 0.15
    for (const z of [-0.035, 0.035, 0.105]) balls.push({ p: sub(add(c.b, rotate(q, v3(0, -0.03 * S, z * S))), off), r: 0.045 * S });
  }
  return balls;
}

/** 和尚的朝向（面向 (tx, tz)）：three.js 的 rotation.y = atan2(tx, tz) */
const facing = (tx: number, tz: number): Quat => qaxis(v3(0, 1, 0), Math.atan2(tx, tz));

/**
 * 開始墜落。踩進洞或腐板：往前帶一點速度、往前翻；走出外緣（撞斷欄杆）：往前翻出去。
 * 斷掉的欄杆與塌掉的腐板從場景拿掉，變成碎片一起掉。
 */
export function startFall(world: World, start: FallStart): FallState {
  const t = norm(v3(start.tx, 0, start.tz));
  const right = v3(t.z, 0, -t.x);
  const speed = Math.max(0.6, start.v);
  const monk: Body = {
    pos: v3(start.x, start.y + MONK_COM, start.z),
    q: facing(t.x, t.z),
    vel: add(mul(t, speed * 0.8), v3(0, start.kind === "edge" ? 1.2 : 0.2, 0)),
    // 往前翻（繞身體右手邊的軸）
    ang: mul(right, start.kind === "edge" ? 3.2 : 2.2),
    balls: monkBalls(),
    inertia: 0.12,
    restitution: 0.25,
    friction: 0.5,
  };
  const bowl: Body = {
    pos: add(monk.pos, add(mul(t, 0.3 * S), v3(0, 0.12 * S, 0))),
    q: { x: 0, y: 0, z: 0, w: 1 },
    vel: add(mul(t, speed * 0.6), v3(0, 3.2, 0)),
    ang: v3(4, 0, 2),
    balls: [{ p: v3(), r: 0.11 * S }],
    inertia: 0.02,
    restitution: 0.35,
    friction: 0.4,
  };
  const debris = spawnDebris(world, [...(start.rotBoxes ?? []), ...(start.railBoxes ?? [])], start, speed);
  // 起始姿勢如果和場景重疊（例如身體已經擦到欄杆的碎片位置），先推出去
  const drops: Drop[] = [];
  const state: FallState = { world, monk, limbs: { armL: 0, armR: 0, legL: 0, legR: 0 }, phase: 0, bowl, drops, debris, time: 0, seaAt: null, restFor: 0, maxOverlap: 0, rollbacks: 0, slowFor: 0, restAnchor: { pos: monk.pos, q: monk.q }, slowAnchor: { pos: monk.pos, q: monk.q }, asleep: false, tucked: false };
  // 連手腳一起推（第一幀就不重疊，Codex 第 3 版審查第 2 輪 A1）；推不乾淨就往上抬，直到完全不重疊
  const pose = () => [...monk.balls, ...LIMBS.flatMap((name) => limbBalls(name, state.limbs[name], state.phase))];
  settle(world, monk, LIMBS.flatMap((name) => limbBalls(name, 0, 0)));
  // 還推不乾淨（例如上面有樓梯或屋簷擋著，往上抬也沒用）：往上、後、前、左右、下找最近的空位
  if (deepest(world, monk, pose()) > SLOP * 2) {
    const from = monk.pos;
    const dirs = [v3(0, 1, 0), mul(t, -1), t, right, mul(right, -1), norm(add(v3(0, 1, 0), mul(t, -1))), v3(0, -1, 0)];
    search: for (let d = 0.02; d <= 0.8 + 1e-9; d += 0.02) {
      for (const dir of dirs) {
        monk.pos = add(from, mul(dir, d));
        if (deepest(world, monk, pose()) <= SLOP * 2) break search;
      }
      monk.pos = from;
    }
  }
  settle(world, bowl);
  for (let k = 0; k < 40 && deepest(world, bowl, bowl.balls) > SLOP * 2; k++) bowl.pos = add(bowl.pos, v3(0, 0.02, 0));
  // 湯滴從推好的碗口出生（不在物體裡，第 3 輪 B2）
  drops.push(...Array.from({ length: 10 }, (_, i) => {
    const a = (i / 10) * Math.PI * 2;
    return { pos: { ...bowl.pos }, vel: v3(Math.cos(a) * 0.9 + t.x * speed * 0.5, 3.6 + (i % 3) * 0.5, Math.sin(a) * 0.9 + t.z * speed * 0.5), alive: true };
  }));
  for (const drop of drops) {
    const c = world.contact(drop.pos, 0.02);
    if (c) drop.pos = add(drop.pos, mul(c.n, c.depth));
  }
  return state;
}

/**
 * 把幾個方塊從場景拿掉、變成會掉下去的碎片（塌掉的腐板、撞斷的欄杆，R5）。
 * from：從哪裡撞過來（碎片往遠離這一點的方向飛）；(tx, tz)、speed：撞過來的方向與速度。
 */
export function spawnDebris(world: World, ids: number[], from: { x: number; z: number; tx: number; tz: number }, speed: number): Debris[] {
  const t = norm(v3(from.tx, 0, from.tz));
  const start = from;
  const debris: Debris[] = [];
  for (const id of ids) world.remove(id);
  for (const id of ids) {
    const box = world.geo.boxes[id]!;
    const q = qmul(qmul(qaxis(v3(0, 1, 0), box.ry), qaxis(v3(1, 0, 0), box.rx)), qaxis(v3(0, 0, 1), box.rz));
    const away = norm(v3(box.x - start.x + 1e-3, 0, box.z - start.z));
    // 斷掉的橫木兩端常插在留下來的柱子裡：推不出來就把碎片沿最長的軸縮短一點再試（畫面用同一個 size），
    // 碎片一開始就不和場景重疊（R7，Codex 第 3 版審查第 1 輪 #1）
    let size = v3(box.sx, box.sy, box.sz);
    let body: Body = { pos: v3(box.x, box.y, box.z), q, vel: v3(), ang: v3(), balls: debrisBalls(size), inertia: 0.08, restitution: 0.2, friction: 0.6 };
    for (let tries = 0; tries < 8; tries++) {
      body = { pos: v3(box.x, box.y, box.z), q, vel: add(mul(away, 0.6), add(mul(t, speed * 0.4), v3(0, -0.4, 0))), ang: mul(cross(v3(0, 1, 0), away), 2.5), balls: debrisBalls(size), inertia: 0.08, restitution: 0.2, friction: 0.6 };
      settle(world, body);
      if (deepest(world, body, body.balls) <= SLOP * 2) break;
      const longest = Math.max(size.x, size.y, size.z);
      size = v3(size.x === longest ? size.x * 0.88 : size.x, size.y === longest ? size.y * 0.88 : size.y, size.z === longest ? size.z * 0.88 : size.z);
    }
    debris.push({ body, boxId: id, size });
  }
  return debris;
}

/** 碎片的碰撞球：沿三個軸鋪滿，球半徑是厚度的一半 */
function debrisBalls(size: V3): Ball[] {
  const balls: Ball[] = [];
  const r = Math.max(0.03, Math.min(size.x, size.y, size.z) / 2);
  const nx = Math.max(1, Math.ceil(size.x / (r * 1.2)));
  const ny = Math.max(1, Math.ceil(size.y / (r * 1.2)));
  const nz = Math.max(1, Math.ceil(size.z / (r * 1.2)));
  for (let i = 0; i <= nx; i++)
    for (let j = 0; j <= ny; j++)
      for (let k = 0; k <= nz; k++) {
        const p = v3(-size.x / 2 + r + (Math.max(0, size.x - 2 * r) * i) / nx, -size.y / 2 + r + (Math.max(0, size.y - 2 * r) * j) / ny, -size.z / 2 + r + (Math.max(0, size.z - 2 * r) * k) / nz);
        if (!balls.some((b) => len(sub(b.p, p)) < 1e-6)) balls.push({ p, r });
      }
  return balls;
}

/** 碎片自己掉（不是墜落演出時，例如快步衝過腐板、板子在身後塌掉） */
export function stepDebris(world: World, debris: Debris[], frame = 1 / 60) {
  const dt = frame / SUBSTEPS;
  for (let i = 0; i < SUBSTEPS; i++) for (const d of debris) stepBody(world, d.body, dt);
}

/** 把剛體推出場景（不改速度） */
function settle(world: World, b: Body, extra: Ball[] = []) {
  for (let iter = 0; iter < 20; iter++) {
    let worst: Contact | null = null;
    for (const ball of [...b.balls, ...extra]) {
      const c = world.contact(add(b.pos, rotate(b.q, ball.p)), ball.r);
      if (c && c.depth > SLOP && (!worst || c.depth > worst.depth)) worst = c;
    }
    if (!worst) return;
    b.pos = add(b.pos, mul(worst.n, worst.depth));
  }
}

/** 手腳：每個子步往「張開」多一點；張開後的位置會碰到東西就收回到不會碰到為止（R2） */
/** resting：身體碰著東西、速度慢下來了，手腳收回（不然亂揮的手腳一直推身體，停不下來） */
function updateLimbs(state: FallState, dt: number, resting = false) {
  const { world, monk } = state;
  const clear = (name: LimbName, amount: number) =>
    !limbBalls(name, amount, state.phase).some((ball) => world.contact(add(monk.pos, rotate(monk.q, ball.p)), ball.r));
  for (const name of LIMBS) {
    const now = state.limbs[name];
    // 現在的張開程度已經在這一步的剛體碰撞裡解算過；只有更張開的姿勢也不碰到東西時才張開（R2）
    let amount = now;
    const wider = Math.min(1, now + dt * 2.2);
    if (resting) amount = Math.max(0, now - dt * 3);
    else if (wider > now && clear(name, wider)) amount = wider;
    else if (!clear(name, now)) {
      // 退回上一步的位置等情況，現在的姿勢也碰到：往身體收，直到不碰到
      amount = 0;
      for (const k of [0.5, 0.25, 0.1]) {
        if (clear(name, now * k)) {
          amount = now * k;
          break;
        }
      }
    }
    state.limbs[name] = amount;
  }
}

/** 前進一個畫面（1/60 秒） */
/** 和尚（含手腳）推進一個子步 */
function stepMonk(state: FallState, dt: number) {
  const { world } = state;
  // 這一子步開始時的狀態（上一子步結束時已確認不重疊）
  const snap = { pos: state.monk.pos, q: state.monk.q, limbs: { ...state.limbs }, phase: state.phase };
  state.phase += dt;
  // 手腳照現在的張開程度算進剛體一起解算碰撞（畫面與碰撞用同一組姿勢，Codex 第 3 版審查第 1 輪 #1）
  const limbs = LIMBS.flatMap((name) => limbBalls(name, state.limbs[name], state.phase));
  stepBody(world, state.monk, dt, limbs);
  // 身體慢下來 0.2 秒以上（躺在地上、卡在角落）就把手腳收回：亂揮的手腳會一直推身體，停不下來（slowFor 在每格結束時更新）
  // 收回之後要真的又動起來（速度 > 1）才再張開：不然計時一歸零手腳又張開推身體，和尚在屋簷上慢慢打轉、一直停不下來
  if (state.slowFor > 0.2) state.tucked = true;
  else if (len(state.monk.vel) > 1) state.tucked = false;
  updateLimbs(state, dt, state.tucked);
  // 手腳收放、揮動之後再推一次（只改位置不改速度）：每一子步結束時和尚連同手腳都不和場景重疊（R7）
  const allLimbs = () => LIMBS.flatMap((name) => limbBalls(name, state.limbs[name], state.phase));
  settle(world, state.monk, allLimbs());
  if (deepest(world, state.monk, [...state.monk.balls, ...allLimbs()]) > SLOP * 2) {
    // 卡在夾角裡推不乾淨：先把手腳收起來再推；還是不行就退回這一子步開始時的狀態，速度反彈
    for (const name of LIMBS) state.limbs[name] = 0;
    settle(world, state.monk, allLimbs());
    if (deepest(world, state.monk, [...state.monk.balls, ...allLimbs()]) > SLOP * 2) {
      state.rollbacks += 1;
      state.monk.pos = snap.pos;
      state.monk.q = snap.q;
      state.limbs = snap.limbs;
      state.phase = snap.phase;
      state.monk.vel = mul(state.monk.vel, -state.monk.restitution);
      state.monk.ang = mul(state.monk.ang, 0.5);
    }
  }
}

export function stepFall(state: FallState, frame = 1 / 60) {
  const dt = frame / SUBSTEPS;
  const { world } = state;
  for (let i = 0; i < SUBSTEPS; i++) {
    state.time += dt;
    // 和尚睡著了（已經停下）：不再推進，碗、碎片、湯滴照常
    if (!state.asleep) stepMonk(state, dt);
    stepBody(world, state.bowl, dt);
    for (const d of state.debris) stepBody(world, d.body, dt);
    for (const drop of state.drops) {
      if (!drop.alive) continue;
      drop.vel.y -= G * dt;
      drop.pos = add(drop.pos, mul(drop.vel, dt));
      const c = world.contact(drop.pos, 0.02);
      if (c) {
        // 湯滴碰到東西就停在表面、之後消失
        drop.pos = add(drop.pos, mul(c.n, c.depth));
        drop.vel = v3();
        drop.alive = false;
      }
    }
  }
  // 靜止看「一段時間內離開原地多遠」：卡在角落時速度會被反彈、退回而一直跳動，但位置和朝向幾乎不動
  const m = state.monk;
  // 有東西撐著：身體或手腳任一顆碰撞球離場景 0.03 以內（停著時重疊在 SLOP 以內，解算不會回報接觸）
  const touched = [...m.balls, ...LIMBS.flatMap((name) => limbBalls(name, state.limbs[name], state.phase))].some((ball) => world.contact(add(m.pos, rotate(m.q, ball.p)), ball.r + 0.03) !== null);
  const away = (a: Anchor) => len(sub(m.pos, a.pos)) + 0.3 * 2 * Math.acos(Math.min(1, Math.abs(a.q.x * m.q.x + a.q.y * m.q.y + a.q.z * m.q.z + a.q.w * m.q.w)));
  // 停下：一直有東西撐著（這一格有接觸），而且 0.5 秒內離錨點不到 0.04（轉 0.13 弧度約等於移動 0.04）。
  // 只看位移會把空中慢慢翻、或剛好在最高點的和尚算成停下（Codex 第 3 版審查第 4 輪 A3）
  if (touched && away(state.restAnchor) < 0.04) state.restFor += frame;
  else {
    state.restAnchor = { pos: m.pos, q: m.q };
    state.restFor = 0;
  }
  // 慢下來（手腳收回）：寬鬆一點，0.15
  if (touched && away(state.slowAnchor) < 0.15) state.slowFor += frame;
  else {
    state.slowAnchor = { pos: m.pos, q: m.q };
    state.slowFor = 0;
  }
  // 睡著：停下 0.5 秒、速度也慢（還在斜面上加速往下滑的不算）。之後和尚就停在原地，回報停下後不會再動（Codex 第 3 版審查第 4 輪 A3）
  if (!state.asleep && state.restFor >= 0.5 && len(m.vel) < 0.3) state.asleep = true;
  if (state.seaAt === null && state.monk.pos.y < world.geo.seaY) state.seaAt = state.time;
}

/** 這一刻所有東西和場景最深的重疊（R7）：和尚剛體、四肢、碗、碎片 */
export function fallOverlap(state: FallState): number {
  const { world } = state;
  let worst = bodyOverlap(world, state.monk);
  for (const name of LIMBS) {
    for (const ball of limbBalls(name, state.limbs[name], state.phase)) {
      const c = world.contact(add(state.monk.pos, rotate(state.monk.q, ball.p)), ball.r);
      if (c) worst = Math.max(worst, c.depth);
    }
  }
  worst = Math.max(worst, bodyOverlap(world, state.bowl));
  for (const d of state.debris) worst = Math.max(worst, bodyOverlap(world, d.body));
  // 湯滴（R5）：還在飛的（碰到東西就停住、在畫面上消失）
  for (const drop of state.drops) {
    if (!drop.alive) continue;
    const c = world.contact(drop.pos, 0.02);
    if (c) worst = Math.max(worst, c.depth);
  }
  return worst;
}

/** 墜落演出結束了嗎（沒入雲海或停下來 0.5 秒） */
export const fallSettled = (state: FallState): boolean => state.seaAt !== null || state.asleep;

/** 畫面用：和尚的位置（腳底）、朝向（四元數）、四肢張開程度 */
export function monkFallPose(state: FallState) {
  const { monk } = state;
  const feet = sub(monk.pos, rotate(monk.q, v3(0, MONK_COM, 0)));
  return { feet, center: monk.pos, q: monk.q, limbs: state.limbs, phase: state.phase };
}

/** 屋簷外緣多寬（鏡頭在塔外找位置用） */
export const EAVE_EDGE = EAVE_OVER;

/**
 * 墜落演出（場景與 R7 測試共用同一份流程，Codex 第 3 版審查第 2 輪）：
 * - clock 是演出時間（畫面時間，暫停時不走）。前 0.55 秒是慢動作（物理 0.45 倍速），同時是正面特寫；
 * - 物理用固定 1/60 秒一步，步數由「演出時間換算的物理時間」決定，和畫面更新率無關；
 * - 鏡頭：演出開始那一格硬切到正面特寫，0.55 秒硬切到塔外，之間平滑跟拍；每格最後經過 safeCamera。
 */
export const FALL_SHOW = { slowSeconds: 0.55, slowScale: 0.45, step: 1 / 60 } as const;
export type FallShow = {
  state: FallState;
  start: FallStart;
  out: { x: number; z: number };
  clock: number;
  /** 已經跑掉的物理步數 */
  steps: number;
  frames: number;
  stage: "close" | "follow" | null;
  /** 硬切發生的演出時間與格數 */
  cuts: number[];
  cutFrames: number[];
  /** 每次硬切那一格鏡頭移動的距離（確認真的切到另一個鏡位） */
  cutJumps: number[];
  cam: CameraPose;
  lastSafe: V3 | null;
};
/** 演出時間 c 秒時，物理應該跑到幾秒 */
const physicsAt = (c: number) => Math.min(c, FALL_SHOW.slowSeconds) * FALL_SHOW.slowScale + Math.max(0, c - FALL_SHOW.slowSeconds);

export function beginShow(state: FallState, start: FallStart, out: { x: number; z: number }, from: CameraPose): FallShow {
  return { state, start, out, clock: 0, steps: 0, frames: 0, stage: null, cuts: [], cutFrames: [], cutJumps: [], cam: from, lastSafe: null };
}

/** 演出往前 dt 秒（畫面時間）：物理補到該有的步數，再算這一格的鏡頭 */
export function advanceShow(show: FallShow, dt: number): CameraPose {
  show.clock += dt;
  show.frames += 1;
  const want = Math.floor(physicsAt(show.clock) / FALL_SHOW.step + 1e-9);
  while (show.steps < want) {
    stepFall(show.state, FALL_SHOW.step);
    show.steps += 1;
  }
  const { state } = show;
  const stage = show.clock < FALL_SHOW.slowSeconds ? "close" : "follow";
  // 鏡位和插值方式都看同一個演出階段（第 3 輪 A9）
  const goal = fallCamera(state, show.start, show.out, stage === "close");
  let follow: number;
  if (stage !== show.stage) {
    show.stage = stage;
    show.cuts.push(show.clock);
    show.cutFrames.push(show.frames);
    follow = 1;
  } else follow = 1 - Math.exp(-dt * (stage === "close" ? 8 : 10));
  const lerp = (a: readonly number[], b: readonly number[]) => [0, 1, 2].map((i) => a[i]! + (b[i]! - a[i]!) * follow) as [number, number, number];
  const pos = lerp(show.cam.pos, goal.pos);
  const target = lerp(show.cam.target, goal.target);
  const c = state.monk.pos;
  const at = safeCamera(state.world, v3(...pos), v3(c.x, c.y + 0.4, c.z), show.lastSafe);
  show.lastSafe = at;
  if (follow === 1) show.cutJumps.push(Math.hypot(at.x - show.cam.pos[0], at.y - show.cam.pos[1], at.z - show.cam.pos[2]));
  show.cam = { pos: [at.x, at.y, at.z], target, fov: show.cam.fov + (goal.fov - show.cam.fov) * follow };
  return show.cam;
}

/** 模擬的摔落事件 → 墜落物理的起點（場景與 R7 測試共用） */
export function fallStartOf(
  geo: TowerGeometry,
  event: { kind: FallStart["kind"]; x: number; y: number; z: number; tx: number; tz: number; v: number; rail: { at: { x: number; z: number } } | null; rot?: number | null },
): FallStart {
  // 腐板塌掉摔下去：塌掉的板子也由墜落演出接管（同一個固定步長、慢動作，第 3 輪 B3）
  const rotBoxes = event.kind === "rot" && event.rot !== undefined && event.rot !== null ? rotBoxesOf(geo, event.rot) : [];
  return { kind: event.kind, x: event.x, y: event.y, z: event.z, tx: event.tx, tz: event.tz, v: event.v, railBoxes: event.rail ? railBoxesNear(geo, event.rail.at) : [], rotBoxes };
}

/** 撞斷的欄杆：撞到的點附近、目前這一層的欄杆柱子（0.6 以內）與中間的橫木（中心 0.9 以內），geometry.boxes 的索引 */
export function railBoxesNear(geo: TowerGeometry, at: { x: number; z: number }): number[] {
  const out: number[] = [];
  geo.boxes.forEach((b, i) => {
    if (b.part !== "current" || b.kind !== "lacquer" || b.y > 1.2 || b.y < 0.2) return;
    const d = Math.hypot(b.x - at.x, b.z - at.z);
    const isPost = b.sy > 0.5;
    if (isPost ? d < 0.6 : d < 0.9 && Math.min(b.sx, b.sz) < 0.12) out.push(i);
  });
  return out;
}

/** 塌掉的腐板的兩截（geometry.boxes 的索引） */
export const rotBoxesOf = (geo: TowerGeometry, rot: number): number[] => geo.boxes.flatMap((b, i) => (b.part === "rot" && b.rot === rot ? [i] : []));

/**
 * 墜落的鏡頭（G7、R6）：
 * - 前 0.55 秒：和尚正面特寫（前方 4.2、偏外 0.9、高 1.7），看表情、碗往上飛。
 * - 之後：跟著和尚往下掉，在和尚往塔外 4 單位、高 2 的地方往下看；掉在塔身裡面（殿堂的洞）時從洞口正上方往下看。
 * 鏡頭不在物體裡：從和尚往理想位置拉，碰到東西就停在前一個沒碰到的地方（World.clearView）。
 */
export function fallCamera(state: FallState, start: FallStart, out: { x: number; z: number }, close: boolean = state.time < CAMERA.fall.closeSeconds): CameraPose {
  const c = state.monk.pos;
  const head: V3 = v3(c.x, c.y + 0.4, c.z);
  if (close) {
    const pose = fallCloseCamera({ x: start.x, z: start.z }, start.tx, start.tz, start.y, out);
    const offset = closeOffset(state, head, sub(v3(...pose.pos), head));
    const at = state.world.clearView(head, add(head, offset));
    return { pos: [at.x, at.y, at.z], target: [c.x, c.y + 0.2, c.z], fov: pose.fov };
  }
  const rho = Math.hypot(c.x, c.z);
  const inside = Math.max(Math.abs(c.x), Math.abs(c.z)) < 3;
  const dir = rho > 1e-3 ? { x: c.x / rho, z: c.z / rho } : out;
  // 停下來之後拉遠，結果卡後面看得到和尚躺在哪裡，不是貼臉的特寫
  if (fallSettled(state)) {
    const at = settledView(state, head, dir);
    return { pos: [at.x, at.y, at.z], target: [c.x, c.y, c.z], fov: CAMERA.fall.fov };
  }
  const desired = inside ? v3(c.x, c.y + 3, c.z + 0.6) : v3(c.x + dir.x * 4.2, c.y + 2.2, c.z + dir.z * 4.2);
  const at = state.world.clearView(head, desired);
  return { pos: [at.x, at.y, at.z], target: [c.x, c.y, c.z], fov: CAMERA.fall.fov };
}

/**
 * 正面特寫的方向：第一格決定，之後沿用（鏡頭不跳）。正面被牆擋住（例如靠塔身的腐板）時，
 * 繞著和尚轉 ±60°、±120°、180° 找拉得最遠的方向。
 */
const closeOffsets = new WeakMap<FallState, V3>();
function closeOffset(state: FallState, head: V3, ideal: V3): V3 {
  const cached = closeOffsets.get(state);
  if (cached) return cached;
  const want = len(ideal);
  let best = ideal;
  let bestDist = -1;
  for (const turn of [0, 1.05, -1.05, 2.1, -2.1, Math.PI]) {
    const cos = Math.cos(turn);
    const sin = Math.sin(turn);
    const offset = v3(ideal.x * cos - ideal.z * sin, ideal.y, ideal.x * sin + ideal.z * cos);
    const dist = len(sub(state.world.clearView(head, add(head, offset)), head));
    if (dist >= want - 0.05) {
      best = offset;
      break;
    }
    if (dist > bestDist + 0.2) {
      best = offset;
      bestDist = dist;
    }
  }
  closeOffsets.set(state, best);
  return best;
}

/** 停下來之後的遠景：繞著和尚試幾個方向與高度，挑拉得最遠的；同一次墜落只算一次 */
const settledViews = new WeakMap<FallState, V3>();
function settledView(state: FallState, head: V3, dir: { x: number; z: number }): V3 {
  const cached = settledViews.get(state);
  if (cached) return cached;
  let best = head;
  let bestDist = -1;
  for (const turn of [0, 0.6, -0.6, 1.3, -1.3, Math.PI]) {
    const cos = Math.cos(turn);
    const sin = Math.sin(turn);
    const dx = dir.x * cos - dir.z * sin;
    const dz = dir.x * sin + dir.z * cos;
    for (const rise of [4.5, 6.5, 2.5]) {
      const at = state.world.clearView(head, v3(head.x + dx * 7.5, head.y + rise, head.z + dz * 7.5));
      const dist = len(sub(at, head));
      // 一樣遠時偏好前面的候選（往塔外、略高）
      if (dist > bestDist + 0.3) {
        best = at;
        bestDist = dist;
      }
    }
  }
  settledViews.set(state, best);
  return best;
}

export { qaxis, rotate, type Quat };
