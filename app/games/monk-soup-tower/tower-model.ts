import * as THREE from "three";
import { MECH, TOWER } from "@/lib/games/monk-soup-tower/config";
import { groundAt, type Layout, type Rect, type Vec2 } from "@/lib/games/monk-soup-tower/layouts";

/**
 * 和尚端湯上塔的 3D 模型（第 2 版）：塔、迴廊、殿堂、木棧、迴旋樓梯、欄杆、屋簷、機關、樹林、和尚與湯碗，全部程式建模（H2），不載入模型檔與貼圖。
 * 同一類的方塊合併成一個 InstancedMesh（一種材質一次繪製），讓每個畫面的 draw call 壓在 100 以下（H6）。
 * 只有會擋住和尚的柱子、門框、鐘架各自是一個 Mesh，走路時擋在鏡頭和和尚之間就淡成半透明（F6）。
 * 判定用的版型資料在 lib/games/monk-soup-tower/layouts.ts；這裡照它建模，畫面和判定才會一致。
 * 目前這一層的牆與塔身只畫到腰高 1.1（F4：畫線鏡頭看得到牆後的迴廊），上面的樓層與這層的屋頂不畫。
 */
export const SKY = 0xcfe2dd;
const WOOD = [0xb98a5c, 0xb07f52, 0xc19366, 0xa9784c];
const LACQUER = 0xa8372c;

type Box = { x: number; y: number; z: number; sx: number; sy: number; sz: number; color: number; rx?: number; ry?: number; rz?: number };
type Kind = "wood" | "lacquer" | "wall" | "dark" | "stone" | "gold";
const KINDS: Record<Kind, { roughness: number; cast: boolean; metalness?: number }> = {
  wood: { roughness: 0.8, cast: false },
  // 只有欄杆與柱子（朱漆）投影：陰影只給和尚和欄杆（第 12 題）
  lacquer: { roughness: 0.55, cast: true },
  wall: { roughness: 0.95, cast: false },
  dark: { roughness: 0.9, cast: false },
  stone: { roughness: 1, cast: false },
  gold: { roughness: 0.4, cast: false, metalness: 0.5 },
};

/** 收集方塊，最後每一類合併成一個 InstancedMesh */
class Boxes {
  readonly items: Record<Kind, Box[]> = { wood: [], lacquer: [], wall: [], dark: [], stone: [], gold: [] };
  add(kind: Kind, x: number, y: number, z: number, sx: number, sy: number, sz: number, color: number, ry = 0, rx = 0, rz = 0) {
    this.items[kind].push({ x, y, z, sx, sy, sz, color, ry, rx, rz });
  }
  build(group: THREE.Group, shadows: boolean) {
    const matrix = new THREE.Matrix4();
    const quat = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const scale = new THREE.Vector3();
    const euler = new THREE.Euler(0, 0, 0, "YXZ");
    const color = new THREE.Color();
    const box = new THREE.BoxGeometry(1, 1, 1);
    for (const kind of Object.keys(this.items) as Kind[]) {
      const items = this.items[kind];
      if (items.length === 0) continue;
      const mesh = new THREE.InstancedMesh(box, new THREE.MeshStandardMaterial({ roughness: KINDS[kind].roughness, metalness: KINDS[kind].metalness ?? 0 }), items.length);
      items.forEach((it, i) => {
        quat.setFromEuler(euler.set(it.rx ?? 0, it.ry ?? 0, it.rz ?? 0));
        mesh.setMatrixAt(i, matrix.compose(pos.set(it.x, it.y, it.z), quat, scale.set(it.sx, it.sy, it.sz)));
        mesh.setColorAt(i, color.set(it.color));
      });
      mesh.castShadow = shadows && KINDS[kind].cast;
      mesh.receiveShadow = shadows;
      group.add(mesh);
    }
  }
}

/** 會擋住和尚、要淡成半透明的柱子（F6）：中心與寬度的一半（俯視） */
export type Post = { mesh: THREE.Mesh; at: Vec2; half: number };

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
function plankParts(a: number, b: number, holes: Rect[], dir: "x" | "z", across: number): [number, number][] {
  const cuts: [number, number][] = [];
  for (const h of holes) {
    const inside = dir === "x" ? across > h.z0 && across < h.z1 : across > h.x0 && across < h.x1;
    if (inside) cuts.push(dir === "x" ? [h.x0, h.x1] : [h.z0, h.z1]);
  }
  return subtract(a, b, cuts);
}

/** 欄杆：一段一段，每 1 單位一根柱子，上下兩道橫木 */
function railSegment(boxes: Boxes, y: number, a: Vec2, b: Vec2, s = 1) {
  const H = 0.95;
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  if (len < 0.2) return;
  const count = Math.max(1, Math.round(len / s));
  const ry = Math.atan2(b.x - a.x, b.z - a.z);
  for (let k = 0; k <= count; k++) {
    const t = k / count;
    boxes.add("lacquer", a.x + (b.x - a.x) * t, y + H / 2, a.z + (b.z - a.z) * t, 0.13, H, 0.13, LACQUER);
  }
  const mx = (a.x + b.x) / 2;
  const mz = (a.z + b.z) / 2;
  boxes.add("lacquer", mx, y + H, mz, 0.1, 0.1, len + 0.1, 0x9c3128, ry);
  boxes.add("lacquer", mx, y + 0.35, mz, 0.06, 0.06, len, 0x8e2b23, ry);
}

const C = TOWER.core;
const R = TOWER.rim;

/** 迴廊的地板（四段，扣掉洞）與外緣收邊木 */
function ring(boxes: Boxes, y: number, s: number, holes: Rect[]) {
  const T = 0.25;
  const cR = C * s;
  const rR = R * s;
  const scaled = holes.map((h) => ({ x0: h.x0 * s, x1: h.x1 * s, z0: h.z0 * s, z1: h.z1 * s }));
  const rects: [number, number, number, number, "x" | "z"][] = [
    [-rR, rR, cR, rR, "x"],
    [-rR, rR, -rR, -cR, "x"],
    [-rR, -cR, -cR, cR, "z"],
    [cR, rR, -cR, cR, "z"],
  ];
  let n = 0;
  for (const [x0, x1, z0, z1, dir] of rects) {
    if (dir === "x") {
      for (let z = z0; z < z1 - 0.01; z += 0.5 * s) {
        const zz = z + 0.25 * s;
        for (const [a, b] of plankParts(x0, x1, scaled, "x", zz)) boxes.add("wood", (a + b) / 2, y - T / 2, zz, b - a - 0.03, T, 0.5 * s - 0.04, WOOD[n++ % 4]!);
      }
    } else {
      for (let x = x0; x < x1 - 0.01; x += 0.5 * s) {
        const xx = x + 0.25 * s;
        for (const [a, b] of plankParts(z0, z1, scaled, "z", xx)) boxes.add("wood", xx, y - T / 2, (a + b) / 2, 0.5 * s - 0.04, T, b - a - 0.03, WOOD[n++ % 4]!);
      }
    }
  }
  // 外緣的收邊木（洞的地方斷開）
  for (const [fixed, sign] of [
    ["z", 1],
    ["x", 1],
    ["z", -1],
    ["x", -1],
  ] as const) {
    const across = sign * (rR - 0.05);
    for (const [a, b] of plankParts(-rR - 0.12, rR + 0.12, scaled, fixed === "z" ? "x" : "z", across)) {
      if (fixed === "z") boxes.add("dark", (a + b) / 2, y - 0.18, sign * (rR + 0.06), b - a, 0.32, 0.12, 0x6b4630);
      else boxes.add("dark", sign * (rR + 0.06), y - 0.18, (a + b) / 2, 0.12, 0.32, b - a, 0x6b4630);
    }
  }
  // 斷口參差的斷板（洞碰到地板的邊）
  for (const h of scaled) {
    for (let i = 0; i < 3; i++) {
      const l = 0.25 + ((i * 37) % 5) / 12;
      const t = (i + 0.5) / 3;
      const x = h.x0 + (h.x1 - h.x0) * t;
      const z = h.z0 + (h.z1 - h.z0) * t;
      if (Math.abs(h.z0) < rR && Math.abs(h.z0) >= cR - 0.01) boxes.add("dark", x, y - 0.14, h.z0 + l / 2 - 0.05, 0.38, 0.2, l, 0x7a5236, i % 2 ? 0.16 : -0.14);
      if (Math.abs(h.x1) < rR && Math.abs(h.x1) >= cR - 0.01) boxes.add("dark", h.x1 - l / 2 + 0.05, y - 0.14, z, l, 0.2, 0.38, 0x7a5236, i % 2 ? -0.12 : 0.15);
    }
  }
}

/** 下面的樓層：完整的塔身、柱子、迴廊、欄杆 */
function lowerLevel(boxes: Boxes, y: number, s: number) {
  const cR = C * s;
  const rR = R * s;
  boxes.add("wall", 0, y + 1.3, 0, cR * 2, 2.6, cR * 2, 0xeee4cf);
  boxes.add("dark", 0, y + 2.66, 0, cR * 2 + 0.5, 0.12, cR * 2 + 0.5, 0x6b4630);
  for (const side of [1, -1]) {
    boxes.add("dark", -0.6 * s, y + 1.1, side * (cR + 0.01), 1.3 * s, 2.0, 0.05, 0x5a3322);
    boxes.add("dark", side * (cR + 0.01), y + 1.35, -1.6 * s, 0.05, 1.0, 1.2 * s, 0x5a3322);
    boxes.add("dark", 1.9 * s, y + 1.35, side * (cR + 0.01), 1.2 * s, 1.0, 0.05, 0x5a3322);
    boxes.add("lacquer", 0, y + 2.5, side * (cR + 0.05), cR * 2 + 0.4, 0.22, 0.2, 0x9c3128);
    boxes.add("lacquer", side * (cR + 0.05), y + 2.5, 0, 0.2, 0.22, cR * 2 + 0.4, 0x9c3128);
  }
  for (const px of [-cR, 0, cR])
    for (const pz of [-cR, 0, cR]) if (px !== 0 || pz !== 0) boxes.add("lacquer", px, y + 1.3, pz, 0.36, 2.6, 0.36, LACQUER);
  ring(boxes, y, s, []);
  const corners = [v(-rR + 0.08, rR - 0.08), v(rR - 0.08, rR - 0.08), v(rR - 0.08, -rR + 0.08), v(-rR + 0.08, -rR + 0.08)];
  for (let i = 0; i < 4; i++) railSegment(boxes, y, corners[i]!, corners[(i + 1) % 4]!, s);
}

const v = (x: number, z: number): Vec2 => ({ x, z });

/** 目前這一層：照版型建模（縮放 1、y = 0） */
function currentLevel(group: THREE.Group, boxes: Boxes, layout: Layout, posts: Post[], shadows: boolean) {
  const WH = TOWER.wallHeight;
  const postMat = () => new THREE.MeshStandardMaterial({ color: LACQUER, roughness: 0.55, transparent: true, opacity: 1 });
  const postGeo = new THREE.BoxGeometry(1, 1, 1);
  const post = (x: number, y: number, z: number, sx: number, sy: number, sz: number) => {
    const mesh = new THREE.Mesh(postGeo, postMat());
    mesh.position.set(x, y, z);
    mesh.scale.set(sx, sy, sz);
    // 會淡掉的柱子各自是一個 Mesh：不投影，省下陰影貼圖的 draw call（H6）
    mesh.receiveShadow = shadows;
    group.add(mesh);
    posts.push({ mesh, at: v(x, z), half: Math.max(sx, sz) / 2 });
  };

  if (layout.hall) {
    // 殿堂：深色木地板、切到腰高的牆（上緣一條朱漆壓條）、門框、四根柱子、供桌與香爐
    boxes.add("dark", 0, -0.1, 0, C * 2 - 0.2, 0.2, C * 2 - 0.2, 0x7d5a3c);
    for (let i = -2; i <= 2; i++) boxes.add("dark", i * 1.1, 0.005, 0, 0.03, 0.01, C * 2 - 0.4, 0x5f4230);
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
        boxes.add("wall", cx, WH / 2, cz, sx, WH, sz, 0xeee4cf);
        boxes.add("lacquer", cx, WH + 0.05, cz, sx + 0.04, 0.1, sz + 0.04, 0x9c3128);
      } else if (solid.tag === "altar") {
        boxes.add("lacquer", cx, 0.42, cz, sx, 0.08, sz, 0x8e2b23);
        boxes.add("dark", cx, 0.2, cz, sx - 0.15, 0.4, sz - 0.15, 0x5a3322);
        boxes.add("gold", cx, 0.56, cz, 0.36, 0.2, 0.36, 0xc99a3a);
        boxes.add("gold", cx - 0.45, 0.52, cz + 0.1, 0.12, 0.14, 0.12, 0xc99a3a);
        boxes.add("gold", cx + 0.45, 0.52, cz + 0.1, 0.12, 0.14, 0.12, 0xc99a3a);
      }
    }
    // 門框：牆上缺口的兩側（門在前後牆）
    for (const zz of [C - 0.1, -C + 0.1]) for (const xx of [-0.7, 0.7]) post(xx, 1.2, zz, 0.18, 2.4, 0.26);
  } else {
    // 塔身：只畫到腰高，上面蓋一塊深色的頂
    boxes.add("wall", 0, WH / 2, 0, C * 2, WH, C * 2, 0xeee4cf);
    boxes.add("dark", 0, WH + 0.04, 0, C * 2 + 0.1, 0.08, C * 2 + 0.1, 0x6b4630);
    boxes.add("lacquer", 0, WH - 0.1, C + 0.02, C * 2, 0.16, 0.06, 0x9c3128);
    boxes.add("lacquer", 0, WH - 0.1, -C - 0.02, C * 2, 0.16, 0.06, 0x9c3128);
    boxes.add("lacquer", C + 0.02, WH - 0.1, 0, 0.06, 0.16, C * 2, 0x9c3128);
    boxes.add("lacquer", -C - 0.02, WH - 0.1, 0, 0.06, 0.16, C * 2, 0x9c3128);
  }
  // 塔角的大柱（矮一點，不擋畫線鏡頭；走路時擋住和尚會變半透明）
  for (const [px, pz] of [
    [C, C],
    [C, -C],
    [-C, C],
    [-C, -C],
  ] as const)
    post(px, 0.8, pz, 0.36, 1.6, 0.36);

  ring(boxes, 0, 1, layout.holes);

  // 橫樑
  for (const beam of layout.beams) {
    if (beam.kind === "rect") {
      boxes.add("wood", (beam.x0 + beam.x1) / 2, -0.13, (beam.z0 + beam.z1) / 2, beam.x1 - beam.x0, 0.26, beam.z1 - beam.z0, 0xc89a68);
      const long = beam.x1 - beam.x0 > beam.z1 - beam.z0;
      const steps = Math.floor((long ? beam.x1 - beam.x0 : beam.z1 - beam.z0) / 0.55);
      for (let i = 1; i < steps; i++) {
        const t = i / steps;
        const x = long ? beam.x0 + (beam.x1 - beam.x0) * t : (beam.x0 + beam.x1) / 2;
        const z = long ? (beam.z0 + beam.z1) / 2 : beam.z0 + (beam.z1 - beam.z0) * t;
        boxes.add("dark", x, 0.002, z, long ? 0.03 : beam.x1 - beam.x0, 0.01, long ? beam.z1 - beam.z0 : 0.03, 0x8a6240);
      }
    } else {
      boxes.add("wood", beam.cx, -0.13, beam.cz, beam.w, 0.26, beam.len, 0xc89a68, beam.ry);
      boxes.add("dark", beam.cx, -0.3, beam.cz, beam.w * 0.5, 0.12, beam.len, 0x6b4630, beam.ry);
    }
  }

  // 懸空木棧：一片一片的木板（中間有縫）、兩側的橫木、底下的撐柱
  for (const r of layout.boardwalks) {
    const alongX = r.x1 - r.x0 > r.z1 - r.z0;
    const len = alongX ? r.x1 - r.x0 : r.z1 - r.z0;
    const width = alongX ? r.z1 - r.z0 : r.x1 - r.x0;
    const count = Math.floor(len / 0.4);
    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / count;
      const x = alongX ? r.x0 + len * t : (r.x0 + r.x1) / 2;
      const z = alongX ? (r.z0 + r.z1) / 2 : r.z0 + len * t;
      boxes.add("wood", x, -0.06, z, alongX ? 0.34 : width, 0.08, alongX ? width : 0.34, WOOD[i % 4]!);
    }
    for (const side of [0, 1]) {
      const x = alongX ? (r.x0 + r.x1) / 2 : side ? r.x1 - 0.05 : r.x0 + 0.05;
      const z = alongX ? (side ? r.z1 - 0.05 : r.z0 + 0.05) : (r.z0 + r.z1) / 2;
      boxes.add("dark", x, -0.16, z, alongX ? len : 0.1, 0.12, alongX ? 0.1 : len, 0x6b4630);
    }
    for (let i = 0; i <= Math.floor(len / 1.6); i++) {
      const t = i / Math.max(1, Math.floor(len / 1.6));
      const x = alongX ? r.x0 + len * t : (r.x0 + r.x1) / 2;
      const z = alongX ? (r.z0 + r.z1) / 2 : r.z0 + len * t;
      boxes.add("dark", x, -0.9, z, 0.1, 1.5, 0.1, 0x5a3322, 0, alongX ? 0 : 0.5, alongX ? 0.5 : 0);
    }
  }

  // 架高平台（第 2 層）
  const p = layout.platform;
  if (p) {
    const H = TOWER.platformHeight;
    const [c0, c1] = p.cross;
    const [t0, t1] = p.top;
    const place = (along: number, cross: number, y: number, a: number, c: number, h: number, color: number, kind: Kind = "wood", tilt = 0) => {
      if (p.axis === "z") boxes.add(kind, cross, y, along, c, h, a, color, 0, tilt);
      else boxes.add(kind, along, y, cross, a, h, c, color, 0, 0, -tilt);
    };
    const cc = (c0 + c1) / 2;
    const w = c1 - c0;
    place((t0 + t1) / 2, cc, H / 2, t1 - t0, w, H, 0xd2a473);
    for (const { approach, edge, dir } of [
      { approach: p.low, edge: t0, dir: -1 },
      { approach: p.high, edge: t1, dir: 1 },
    ]) {
      if (approach.kind === "steps") {
        const depth = approach.len / 3;
        for (let i = 0; i < 3; i++) {
          const h = (H * (3 - i)) / 3;
          const along = edge + dir * (depth * i + depth / 2);
          place(along, cc, h / 2, depth, w, h, [0xc8986a, 0xb07f52, 0x9c6e45][i]!);
          place(along + dir * (depth / 2 - 0.03), cc, h + 0.005, 0.05, w, 0.02, 0x5a3322, "dark");
        }
      } else {
        const len = approach.len;
        const angle = Math.atan2(H, len);
        place(edge + (dir * len) / 2, cc, H / 2 - 0.04, Math.hypot(H, len), w, 0.08, 0xe0b583, "wood", dir * angle);
      }
    }
  }

  // 迴旋樓梯（第 5 層）：沿著圓弧一級一級往上，中間一根柱子
  const sp = layout.spiral;
  if (sp) {
    const steps = 18;
    for (let i = 0; i < steps; i++) {
      const u = (i + 0.5) / steps;
      const a = sp.a0 + sp.sweep * u;
      const x = sp.cx + sp.r * Math.cos(a);
      const z = sp.cz + sp.r * Math.sin(a);
      const y = sp.rise * u;
      const arcLen = (Math.abs(sp.sweep) * sp.r) / steps;
      // 每一級的長邊沿著半徑（寬 1.1）、短邊沿著圓弧
      boxes.add("wood", x, y - 0.06, z, sp.w + 0.1, 0.12, arcLen + 0.04, WOOD[i % 4]!, -a);
      boxes.add("dark", x, y / 2 - 0.1, z, 0.08, Math.max(0.1, y), 0.08, 0x5a3322);
    }
    boxes.add("lacquer", sp.cx, sp.rise / 2 + 0.3, sp.cz, 0.3, sp.rise + 0.6, 0.3, LACQUER);
    // 外側扶手：每三級一根柱子
    for (let i = 0; i <= steps; i += 3) {
      const u = i / steps;
      const a = sp.a0 + sp.sweep * u;
      const rr = sp.r + sp.w / 2 + 0.02;
      boxes.add("lacquer", sp.cx + rr * Math.cos(a), sp.rise * u + 0.45, sp.cz + rr * Math.sin(a), 0.1, 0.9, 0.1, LACQUER);
    }
  }

  // 欄杆
  for (const rail of layout.rails) {
    // 外緣的欄杆往內收一點，立在收邊木上
    const inset = (p: Vec2) => v(Math.abs(p.x) >= R - 1e-6 ? p.x - Math.sign(p.x) * 0.08 : p.x, Math.abs(p.z) >= R - 1e-6 ? p.z - Math.sign(p.z) * 0.08 : p.z);
    railSegment(boxes, 0, inset(rail.a), inset(rail.b));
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
    const rise = TOWER.levelHeight / count;
    for (let i = 0; i < count; i++) {
      const along = foot + (alongX ? d.x : d.z) * (len / count) * (i + 0.5);
      const x = alongX ? along : across;
      const z = alongX ? across : along;
      boxes.add("wood", x, 0.12 + i * rise, z, alongX ? len / count + 0.02 : width, 0.12, alongX ? width : len / count + 0.02, WOOD[i % 4]!);
      boxes.add("dark", x, (i * rise) / 2, z, alongX ? 0.06 : width * 0.9, Math.max(0.05, i * rise), alongX ? width * 0.9 : 0.06, 0x6b4630);
    }
  }
}

/** 機關的模型：場景每一格依機關時鐘更新 */
export type MechModel =
  | { kind: "hammer"; swing: THREE.Group }
  | { kind: "wind"; streaks: THREE.InstancedMesh; material: THREE.MeshBasicMaterial; spots: { x: number; z: number; phase: number }[] }
  | { kind: "spray"; drops: THREE.InstancedMesh; dropMat: THREE.MeshStandardMaterial; wet: THREE.Mesh[]; wetMat: THREE.MeshStandardMaterial; columns: { x: number; z: number }[] };

function buildMechanism(group: THREE.Group, boxes: Boxes, layout: Layout, posts: Post[], shadows: boolean): MechModel | null {
  const m = layout.mechanism;
  if (!m) return null;
  if (m.kind === "hammer") {
    // 鐘架：塔外一根柱、塔牆邊一根柱，上面一根橫樑；銅鐘掛在塔牆那一側；鐘槌掛在橫樑上往塔外擺
    const out = (d: number) => v(m.x + m.ax * d, m.z + m.az * d);
    const side = v(-m.az, m.ax);
    const postGeo = new THREE.BoxGeometry(1, 1, 1);
    for (const [at, size] of [
      [out(0.85), 0.22],
      [v(out(-1.3).x + side.x * 0.5, out(-1.3).z + side.z * 0.5), 0.2],
    ] as const) {
      const mesh = new THREE.Mesh(postGeo, new THREE.MeshStandardMaterial({ color: LACQUER, roughness: 0.55, transparent: true, opacity: 1 }));
      mesh.position.set(at.x, 1.6, at.z);
      mesh.scale.set(size, 3.2, size);
      group.add(mesh);
      posts.push({ mesh, at, half: size / 2 });
    }
    const mid = out(-0.25);
    boxes.add("lacquer", mid.x, 3.15, mid.z, Math.abs(m.ax) * 2.5 + Math.abs(m.az) * 0.24, 0.2, Math.abs(m.az) * 2.5 + Math.abs(m.ax) * 0.24, 0x8e2b23);
    const bronze = new THREE.MeshStandardMaterial({ color: 0x7d6a3a, roughness: 0.4, metalness: 0.6 });
    const bellAt = out(-1.53);
    const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.4, 0.75, 20), bronze);
    bell.position.set(bellAt.x, 1.6, bellAt.z);
    bell.castShadow = shadows;
    group.add(bell);
    const top = new THREE.Mesh(new THREE.SphereGeometry(0.28, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), bronze);
    top.position.set(bellAt.x, 1.97, bellAt.z);
    group.add(top);
    const holder = new THREE.Group();
    holder.position.set(m.x, m.height, m.z);
    holder.rotation.y = Math.atan2(-m.az, m.ax);
    const swing = new THREE.Group();
    holder.add(swing);
    const log = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 1.0, 14).rotateZ(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x9a6b42, roughness: 0.75 }));
    log.position.y = -MECH.hammer.rope;
    log.castShadow = shadows;
    swing.add(log);
    const ropeMat = new THREE.MeshStandardMaterial({ color: 0xd9c9a0, roughness: 1 });
    for (const dz of [-0.12, 0.12]) {
      const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, MECH.hammer.rope, 6), ropeMat);
      rope.position.set(0, -MECH.hammer.rope / 2, dz);
      swing.add(rope);
    }
    group.add(holder);
    return { kind: "hammer", swing };
  }
  if (m.kind === "wind") {
    // 風紋：幾道白色細條，吹的時候沿著往塔外的方向滑過橫樑一帶
    const material = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, fog: false });
    const streaks = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.3, 0.06).rotateX(-Math.PI / 2), material, 7);
    streaks.renderOrder = 4;
    const spots = Array.from({ length: 7 }, (_, i) => {
      const t = (i / 6 - 0.5) * (m.zone.len - 1);
      const across = ((i * 37) % 7) / 7 - 0.5;
      return {
        x: m.zone.cx + Math.sin(m.zone.ry) * t + Math.cos(m.zone.ry) * across * m.zone.w * 0.6,
        z: m.zone.cz + Math.cos(m.zone.ry) * t - Math.sin(m.zone.ry) * across * m.zone.w * 0.6,
        phase: (i * 0.37) % 1,
      };
    });
    group.add(streaks);
    return { kind: "wind", streaks, material, spots };
  }
  // 屋簷噴水：噴水區靠塔牆的那一側，屋簷落下一排水柱；噴過之後地上濕成一片（滑區）
  const dropMat = new THREE.MeshStandardMaterial({ color: 0x9cc6de, roughness: 0.1, transparent: true, opacity: 0.75 });
  const columns: { x: number; z: number }[] = [];
  for (const zone of m.zones) {
    const alongX = zone.x1 - zone.x0 > zone.z1 - zone.z0;
    const len = alongX ? zone.x1 - zone.x0 : zone.z1 - zone.z0;
    const n = Math.max(2, Math.round(len / 0.55));
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      columns.push(alongX ? v(zone.x0 + len * t, (zone.z0 + zone.z1) / 2) : v((zone.x0 + zone.x1) / 2, zone.z0 + len * t));
    }
  }
  const drops = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.05, 0.05, 1, 6), dropMat, columns.length);
  drops.visible = false;
  group.add(drops);
  const wetMat = new THREE.MeshStandardMaterial({ color: 0x7fa9c2, roughness: 0.08, metalness: 0.2, transparent: true, opacity: 0.55, depthWrite: false });
  const wet = m.zones.map((zone) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(zone.x1 - zone.x0 - 0.06, zone.z1 - zone.z0 - 0.06).rotateX(-Math.PI / 2), wetMat);
    mesh.position.set((zone.x0 + zone.x1) / 2, 0.011, (zone.z0 + zone.z1) / 2);
    mesh.visible = false;
    mesh.receiveShadow = shadows;
    group.add(mesh);
    return mesh;
  });
  return { kind: "spray", drops, dropMat, wet, wetMat, columns };
}

export type TowerModel = {
  group: THREE.Group;
  /** 塔頂（第 5 層送達後才顯示）：屋頂、塔剎、簷角的鐘 */
  summit: THREE.Group;
  bells: THREE.Object3D[];
  spire: THREE.MeshStandardMaterial;
  /** 會淡成半透明的柱子（F6） */
  posts: Post[];
  mech: MechModel | null;
};

/**
 * 以目前這一層為中心建整座塔：目前這層在 y = 0、縮放 1；下面的樓層依外觀縮放、往下排；上面的樓層不畫（不然會擋住畫線鏡頭）。
 * layout 是目前這一層的版型（已套用翻轉）。shadows：是否投影（效能不足時關掉）。
 */
export function buildTower(layout: Layout, floor: number, shadows: boolean): TowerModel {
  const group = new THREE.Group();
  const boxes = new Boxes();
  const posts: Post[] = [];
  const H = TOWER.levelHeight;
  const scaleOf = (k: number) => TOWER.scale[k - 1]! / TOWER.scale[floor - 1]!;
  for (let k = 1; k <= floor; k++) {
    const y = (k - floor) * H;
    if (k === floor) currentLevel(group, boxes, layout, posts, shadows);
    else lowerLevel(boxes, y, scaleOf(k));
    if (k > 1) roof(group, y - 0.32, 5.1 * scaleOf(k), 6.6 * scaleOf(k - 1), 1.15 + 0.05 * (5 - k), null);
  }
  const mech = buildMechanism(group, boxes, layout, posts, shadows);
  // 塔基與地面
  const baseY = (1 - floor) * H - 2.8;
  const baseSize = 13 * scaleOf(1);
  boxes.add("stone", 0, baseY, 0, baseSize, 2, baseSize, 0x9aa39b);
  boxes.build(group, shadows);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(120, 32), new THREE.MeshStandardMaterial({ color: 0x8fa58a, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = baseY - 1;
  ground.receiveShadow = shadows;
  group.add(ground);
  // 樹林：一個 InstancedMesh
  const trees = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 2.6, 6), new THREE.MeshStandardMaterial({ color: 0x4f7357, roughness: 1, flatShading: true }), 120);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const v = new THREE.Vector3();
  const sc = new THREE.Vector3();
  const color = new THREE.Color();
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 120; i++) {
    const a = rnd() * Math.PI * 2;
    const d = 13 + rnd() * 34;
    const size = 1 + rnd() * 1.8;
    v.set(Math.cos(a) * d, baseY - 1 + 1.3 * size, Math.sin(a) * d);
    trees.setMatrixAt(i, m.compose(v, q, sc.set(size, size, size)));
    trees.setColorAt(i, color.setHSL(0.36 + rnd() * 0.05, 0.22, 0.32 + rnd() * 0.1));
  }
  group.add(trees);
  // 遠山
  const mountain = new THREE.MeshStandardMaterial({ color: 0x7d978c, roughness: 1, flatShading: true });
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + 0.4;
    const d = 75 + (i % 3) * 12;
    const peak = new THREE.Mesh(new THREE.ConeGeometry(16 + (i % 3) * 5, 22 + (i % 2) * 10, 5), mountain);
    peak.position.set(Math.cos(a) * d, baseY + 8, Math.sin(a) * d);
    group.add(peak);
  }

  // 塔頂：第 5 層的屋頂、塔剎、簷角的鐘（送達時才顯示）
  const summit = new THREE.Group();
  const bells: THREE.Object3D[] = [];
  const spire = new THREE.MeshStandardMaterial({ color: 0xc9a24a, roughness: 0.35, metalness: 0.6, emissive: 0xffc860, emissiveIntensity: 0 });
  if (floor === 5) {
    roof(summit, H, 1.0, 6.6, 1.9, bells);
    for (let i = 0; i < 7; i++) {
      const r = i === 0 ? 0.55 : 0.32 - i * 0.025;
      const ring = new THREE.Mesh(i === 0 ? new THREE.CylinderGeometry(0.45, 0.6, 0.4, 12) : new THREE.TorusGeometry(r, 0.07, 8, 20), spire);
      if (i > 0) ring.rotation.x = Math.PI / 2;
      ring.position.y = H + 0.2 + i * 0.32;
      summit.add(ring);
    }
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 2.8, 8), spire);
    rod.position.y = H + 1.4;
    summit.add(rod);
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 12), spire);
    orb.position.y = H + 2.9;
    summit.add(orb);
  }
  summit.visible = false;
  group.add(summit);
  return { group, summit, bells, spire, posts, mech };
}

const roofMat = () => new THREE.MeshStandardMaterial({ color: 0x3f504e, roughness: 0.7, flatShading: true });
const roofEdgeMat = () => new THREE.MeshStandardMaterial({ color: 0x33413f, roughness: 0.7, flatShading: true });

/** 屋簷：四角錐台＋簷邊＋四角翹起 */
function roof(group: THREE.Group, yTop: number, rTop: number, rBot: number, h: number, bells: THREE.Object3D[] | null) {
  const main = roofMat();
  const edge = roofEdgeMat();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(rTop * Math.SQRT2, rBot * Math.SQRT2, h, 4, 1, true).rotateY(Math.PI / 4), main);
  body.position.y = yTop - h / 2;
  body.receiveShadow = true;
  group.add(body);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(rTop * Math.SQRT2, rTop * Math.SQRT2, 0.06, 4).rotateY(Math.PI / 4), edge);
  cap.position.y = yTop;
  group.add(cap);
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(rBot * Math.SQRT2 + 0.1, rBot * Math.SQRT2 + 0.1, 0.16, 4, 1, true).rotateY(Math.PI / 4), edge);
  rim.position.y = yTop - h - 0.04;
  group.add(rim);
  const cone = new THREE.ConeGeometry(0.18, 0.9, 4);
  for (const [sx, sz] of [
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ] as const) {
    const tip = new THREE.Mesh(cone, edge);
    tip.position.set(sx * (rBot + 0.15), yTop - h + 0.2, sz * (rBot + 0.15));
    tip.rotation.z = -sx * 0.6;
    tip.rotation.x = sz * 0.6;
    group.add(tip);
    if (bells) {
      const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.17, 0.3, 10), new THREE.MeshStandardMaterial({ color: 0xc9a24a, roughness: 0.35, metalness: 0.6 }));
      bell.position.set(sx * (rBot - 0.1), yTop - h - 0.35, sz * (rBot - 0.1));
      bell.userData.swing = sx * 1.3 + sz * 0.7;
      group.add(bell);
      bells.push(bell);
    }
  }
}

// ---- 水窪、湯漬、金色圓圈 ----

const disc = new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2);

/** 雨水水窪：藍灰色、會反光（B12）。橢圓的轉法和 layouts.ts 的 inPuddle 相同（rotation.y = rot） */
export function puddleMesh(layout: Layout, p: Layout["puddles"][number]) {
  const group = new THREE.Group();
  const y = groundAt(layout, p).height + 0.012;
  const water = new THREE.MeshStandardMaterial({ color: 0x8fb8cc, roughness: 0.05, metalness: 0.25, transparent: true, opacity: 0.72 });
  const glint = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false, transparent: true, opacity: 0.55, depthWrite: false });
  const body = new THREE.Mesh(disc, water);
  body.scale.set(p.rx, 1, p.rz);
  body.rotation.y = p.rot;
  body.position.set(p.x, y, p.z);
  body.receiveShadow = true;
  group.add(body);
  const shine = new THREE.Mesh(disc, glint);
  shine.scale.set(p.rx * 0.45, 1, p.rz * 0.18);
  shine.rotation.y = p.rot + 0.5;
  shine.position.set(p.x - p.rx * 0.2, y + 0.003, p.z - p.rz * 0.25);
  group.add(shine);
  return group;
}

/** 灑出的湯漬：琥珀色、冒熱氣（B11）。回傳湯漬和三團熱氣（場景負責讓熱氣在 3 秒內淡掉） */
export function soupDecal(x: number, z: number, r: number, y: number) {
  const group = new THREE.Group();
  const soup = new THREE.MeshStandardMaterial({ color: 0xd89a35, roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.85 });
  const body = new THREE.Mesh(disc, soup);
  body.scale.set(r, 1, r * 0.8);
  body.rotation.y = (x * 7 + z * 3) % Math.PI;
  body.position.set(x, y + 0.014, z);
  group.add(body);
  const steamMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.45, depthWrite: false });
  const steam: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i++) {
    const puff = new THREE.Mesh(new THREE.SphereGeometry(0.09 + i * 0.03, 8, 6), steamMat);
    puff.position.set(x + (i - 1) * r * 0.4, y + 0.25 + i * 0.28, z + (i % 2) * 0.1);
    group.add(puff);
    steam.push(puff);
  }
  return { group, steam, steamMat };
}

export function goalRing(layout: Layout) {
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.42, 0.56, 32).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xf0b443, fog: false, transparent: true, opacity: 0.95, depthWrite: false }),
  );
  ring.position.set(layout.goal.x, groundAt(layout, layout.goal).height + 0.02, layout.goal.z);
  return ring;
}

// ---- 和尚（H3） ----

export type MonkModel = {
  group: THREE.Group;
  body: THREE.Group;
  bowl: THREE.Group;
  soup: THREE.Mesh;
  steam: THREE.Mesh[];
  steamMat: THREE.MeshBasicMaterial;
  setWorried(worried: boolean): void;
};

/** 平滑光頭＋頭頂六個戒疤、大耳朵、黃僧袍＋朱紅袈裟、佛珠、瞇眼笑臉；摔落與湯灑光時換成驚訝表情 */
export function buildMonk(shadows: boolean): MonkModel {
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);
  const mat = (color: number, roughness = 0.7, extra: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness, ...extra });
  const robe = mat(0xe2a23e);
  const kasaya = mat(0xa3322a, 0.75, { side: THREE.DoubleSide });
  const skin = mat(0xf3cca6, 0.6);
  const shoe = mat(0x2f2724, 0.8);
  const bead = mat(0x5b3420, 0.35);
  const dot = mat(0xb9805e, 0.6);
  const face = mat(0x3a2a22, 0.5);
  const cheek = mat(0xf29c8c, 0.8);
  const part = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = body) => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(x, y, z);
    mesh.castShadow = shadows;
    parent.add(mesh);
    return mesh;
  };
  for (const sx of [-1, 1]) part(new THREE.SphereGeometry(0.1, 12, 8), shoe, sx * 0.13, 0.04, 0.1).scale.set(0.9, 0.55, 1.4);
  part(new THREE.CylinderGeometry(0.25, 0.45, 0.82, 20), robe, 0, 0.43, 0);
  part(new THREE.CylinderGeometry(0.262, 0.462, 0.72, 20, 1, true, Math.PI * 0.95, Math.PI * 1.15), kasaya, 0, 0.47, 0);
  part(new THREE.BoxGeometry(0.2, 0.92, 0.05), kasaya, 0.02, 0.5, 0.33).rotation.set(-0.27, 0, 0.62);
  part(new THREE.BoxGeometry(0.2, 0.92, 0.05), kasaya, 0.02, 0.5, -0.33).rotation.set(0.27, 0, -0.62);
  part(new THREE.SphereGeometry(0.15, 14, 10), kasaya, -0.2, 0.8, 0).scale.set(1, 0.6, 1.1);
  // 佛珠：一圈合併成一個 InstancedMesh
  const beads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.04, 8, 6), bead, 18);
  const bm = new THREE.Matrix4();
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    beads.setMatrixAt(i, bm.makeTranslation(Math.sin(a) * 0.25, 0.9 - Math.max(0, Math.cos(a)) * 0.1, Math.cos(a) * 0.24 + 0.02));
  }
  body.add(beads);
  part(new THREE.SphereGeometry(0.06, 10, 8), bead, 0, 0.76, 0.28);
  const HY = 1.18;
  const HR = 0.37;
  part(new THREE.SphereGeometry(HR, 28, 20), skin, 0, HY, 0);
  // 六個戒疤
  const dots = new THREE.InstancedMesh(new THREE.SphereGeometry(0.03, 8, 6), dot, 6);
  let d = 0;
  for (const dx of [-0.1, 0, 0.1])
    for (const dz of [-0.07, 0.07]) dots.setMatrixAt(d++, bm.makeTranslation(dx, HY + Math.sqrt(HR * HR - dx * dx - dz * dz) - 0.005, dz));
  body.add(dots);
  for (const sx of [-1, 1]) part(new THREE.SphereGeometry(0.1, 14, 10), skin, sx * 0.36, HY - 0.03, 0).scale.set(0.55, 1.15, 0.7);
  const happy = new THREE.Group();
  const worried = new THREE.Group();
  body.add(happy, worried);
  for (const sx of [-1, 1]) {
    part(new THREE.TorusGeometry(0.05, 0.014, 6, 12, Math.PI), face, sx * 0.13, HY + 0.02, 0.34, happy).rotation.x = -0.2;
    part(new THREE.SphereGeometry(0.04, 8, 6), face, sx * 0.13, HY + 0.03, 0.335, worried);
    part(new THREE.CircleGeometry(0.055, 14), cheek, sx * 0.21, HY - 0.08, 0.3).rotation.y = sx * 0.55;
  }
  part(new THREE.TorusGeometry(0.045, 0.012, 6, 12, Math.PI), face, 0, HY - 0.1, 0.355, happy).rotation.set(-0.25, 0, Math.PI);
  part(new THREE.SphereGeometry(0.045, 8, 6), face, 0, HY - 0.11, 0.345, worried).scale.set(1, 1.3, 0.5);
  worried.visible = false;
  for (const sx of [-1, 1]) {
    const arm = part(new THREE.CylinderGeometry(0.1, 0.16, 0.46, 14), robe, sx * 0.27, 0.72, 0.2);
    arm.rotation.x = 1.2;
    arm.rotation.z = -sx * 0.25;
    part(new THREE.SphereGeometry(0.075, 12, 8), skin, sx * 0.17, 0.63, 0.43);
  }
  // 湯碗：白瓷、藍色碗緣、琥珀色湯面
  const bowl = new THREE.Group();
  bowl.position.set(0, 0.6, 0.48);
  body.add(bowl);
  const profile = [
    [0, 0],
    [0.12, 0],
    [0.13, 0.03],
    [0.24, 0.12],
    [0.29, 0.24],
    [0.27, 0.24],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  part(new THREE.LatheGeometry(profile, 24), mat(0xf4f1e8, 0.35, { side: THREE.DoubleSide }), 0, 0, 0, bowl);
  part(new THREE.TorusGeometry(0.28, 0.018, 6, 24), mat(0x3d6fa8, 0.4), 0, 0.24, 0, bowl).rotation.x = Math.PI / 2;
  const soup = part(new THREE.CircleGeometry(0.255, 20).rotateX(-Math.PI / 2), mat(0xd9962f, 0.2, { metalness: 0.05 }), 0, 0.2, 0, bowl);
  const steamMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.4, depthWrite: false });
  const steam = [0, 1, 2].map((i) => {
    const puff = new THREE.Mesh(new THREE.SphereGeometry(0.07 + i * 0.03, 8, 6), steamMat);
    puff.position.set(Math.sin(i * 2) * 0.06, 0.35 + i * 0.22, 0);
    bowl.add(puff);
    return puff;
  });
  return {
    group,
    body,
    bowl,
    soup,
    steam,
    steamMat,
    setWorried(value) {
      happy.visible = !value;
      worried.visible = value;
    },
  };
}

/** 釋放一棵物件樹的 geometry 與 material（H7） */
export function disposeTree(root: THREE.Object3D) {
  const seen = new Set<unknown>();
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (mesh.geometry && !seen.has(mesh.geometry) && mesh.geometry !== disc) {
      seen.add(mesh.geometry);
      mesh.geometry.dispose();
    }
    const material = mesh.material;
    for (const item of Array.isArray(material) ? material : material ? [material] : []) {
      if (seen.has(item)) continue;
      seen.add(item);
      item.dispose();
    }
  });
}
