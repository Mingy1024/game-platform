import { describe, expect, it } from "vitest";
import { ENDING } from "../config";
import { outwardOf, walkCamera } from "../camera";
import { advanceShow, beginShow, fallOverlap, MONK_COM, MONK_SCALE, MONK_SKIRT, monkBodyBalls, fallSettled, fallStartOf, railBoxesNear, startFall, World, type FallStart } from "../fall";
import { buildTowerGeometry } from "../geometry";
import { inBeam, inHole, inRing, railHit, treadTopAt, railLine, spiralProgress, standHeight, walkable, type Layout, type Vec2 } from "../layouts";
import { buildPath, timeLine } from "../path";
import { createFloorSim, stepFloor } from "../sim";
import { fixedTower } from "../tower";

/**
 * R7：每層、每種摔法各取多個位置跑墜落，逐格檢查和尚、碗、碎片與場景碰撞體沒有重疊（容許 0.02），
 * 畫面實際用的鏡頭（跟拍插值＋最後檢查，和 scene.ts 相同的步驟）不在任何物體內。
 * 破洞、迴旋樓梯缺板、外緣：照實際玩法讓模擬（stepFloor）走過去產生摔落事件，再用場景同一個 fallStartOf 轉成墜落起點，
 * 走速取 1.2 與 3.0（最快）。腐板要停在上面才會塌，直接從腐板上起摔。另外加上 Codex 審查重現過的兩個欄杆起點。
 */
const TOLERANCE = 0.02;
const tower = fixedTower();

type Case = { name: string; start: FallStart };
/** 起點的「位置」：摔法＋每 0.3 單位一格的座標（同一格不同速度、方向算同一個位置，第 2 輪 A3） */
const placeOf = (name: string, s: FallStart) => `${name.replace(/[0-9].*$/, "")}:${Math.round(s.x / 0.3)},${Math.round(s.z / 0.3)}`;
const keyOf = (s: FallStart) => `${s.kind}:${s.x.toFixed(2)},${s.z.toFixed(2)}:${s.tx.toFixed(2)},${s.tz.toFixed(2)}:${s.v.toFixed(1)}`;

/** 沿著一條線走（走速 walk），走到摔下去為止；回傳模擬的摔落事件（沒摔就是 null） */
function walkInto(layout: Layout, line: Vec2[], walk: number) {
  const sim = createFloorSim(layout, buildPath(timeLine(line, walk)), 1000);
  for (let i = 0; i < 60 * 30 && !sim.done; i++) stepFloor(sim);
  const event = sim.events.find((e) => e.type === "fall");
  return event && event.type === "fall" ? event : null;
}

/** 從 a 到 b 的每一點都可以走（摔下去之前的那一段） */
const clearRun = (layout: Layout, a: Vec2, b: Vec2) => {
  for (let k = 0; k <= 20; k++) if (!walkable(layout, { x: a.x + ((b.x - a.x) * k) / 20, z: a.z + ((b.z - a.z) * k) / 20 })) return false;
  return true;
};

const SPEEDS = [1.2, 3.0];
const DIRS: Vec2[] = [
  { x: 1, z: 0 },
  { x: -1, z: 0 },
  { x: 0, z: 1 },
  { x: 0, z: -1 },
];

function cases(layout: Layout, index: number, geo: ReturnType<typeof buildTowerGeometry>): Case[] {
  const out: Case[] = [];
  const add = (name: string, start: FallStart) => {
    if (!out.some((c) => keyOf(c.start) === keyOf(start))) out.push({ name, start });
  };
  // 只收實際摔法和預期相同的事件（例如走向外緣途中先踩塌腐板，就不算外緣的情境，第 3 輪 A3）
  const expected = (name: string): FallStart["kind"] => (name.startsWith("rot") ? "rot" : name.startsWith("edge") || name.startsWith("open") ? "edge" : "hole");
  const fromEvent = (name: string, line: Vec2[], speeds: number[] = SPEEDS) => {
    for (const walk of speeds) {
      const event = walkInto(layout, line, walk);
      if (event && event.kind === expected(name)) add(`${name}@${walk}`, fallStartOf(geo, event));
    }
  };
  // 破洞：從四個方向、洞邊上不同的位置走進去
  layout.holes.forEach((h, i) => {
    for (const d of DIRS) {
      for (const w of [0.3, 0.7]) {
        const along = d.x !== 0 ? { x: d.x > 0 ? h.x0 : h.x1, z: h.z0 + (h.z1 - h.z0) * w } : { x: h.x0 + (h.x1 - h.x0) * w, z: d.z > 0 ? h.z0 : h.z1 };
        const edge = { x: along.x - d.x * 0.05, z: along.z - d.z * 0.05 };
        const from = { x: edge.x - d.x * 1.2, z: edge.z - d.z * 1.2 };
        if (!inHole(layout, { x: along.x + d.x * 0.3, z: along.z + d.z * 0.3 }) || !clearRun(layout, from, edge)) continue;
        fromEvent(`hole${i}-${d.x}${d.z}-${w}`, [from, edge, { x: edge.x + d.x * 1.5, z: edge.z + d.z * 1.5 }]);
      }
    }
  });
  // 迴旋樓梯缺板：沿著樓梯走上去、從內側往外踏進去
  const sp = layout.spiral;
  if (sp) {
    const at = (u: number, r: number) => ({ x: sp.cx + r * Math.cos(sp.a0 + sp.sweep * u), z: sp.cz + r * Math.sin(sp.a0 + sp.sweep * u) });
    sp.gaps.forEach((g, i) => {
      // 沿著樓梯走上去（缺板內、外兩個半徑），以及在缺板的前段、中段、後段從內側往外踏
      for (const w of [0.3, 0.7]) {
        const r = g.r0 + (g.r1 - g.r0) * w;
        fromEvent(`gap${i}-along${w}`, Array.from({ length: 16 }, (_, k) => at(g.u0 - 0.2 + (0.3 * k) / 15, r)));
      }
      for (const w of [0.2, 0.5, 0.8]) {
        const u = g.u0 + (g.u1 - g.u0) * w;
        fromEvent(`gap${i}-out${w}`, [at(u, sp.r - sp.w / 2 + 0.1), at(u, g.r1 + 0.2)]);
      }
    });
  }
  // 外緣：垂直走向欄杆，每段欄杆取兩三個位置
  layout.rails.forEach((rail, i) => {
    const { a, b } = railLine(rail);
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    if (length < 0.8) return;
    for (const t of length > 2.5 ? [0.25, 0.5, 0.75] : [0.5]) {
      const p = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
      const n = Math.abs(p.x) > Math.abs(p.z) ? { x: Math.sign(p.x), z: 0 } : { x: 0, z: Math.sign(p.z) };
      const from = { x: p.x - n.x * 1.2, z: p.z - n.z * 1.2 };
      const near = { x: p.x - n.x * 0.3, z: p.z - n.z * 0.3 };
      if (!clearRun(layout, from, near)) continue;
      fromEvent(`edge${i}-${t}`, [from, { x: p.x + n.x * 1.0, z: p.z + n.z * 1.0 }]);
    }
  });
  // 沒有欄杆的外緣（破洞或缺口讓欄杆斷開的地方）：從裡面直直走出去
  for (let side = 0; side < 4; side++) {
    for (let a = -4.75; a <= 4.75; a += 0.25) {
      const n = [{ x: 0, z: 1 }, { x: 1, z: 0 }, { x: 0, z: -1 }, { x: -1, z: 0 }][side]!;
      const rim = n.x !== 0 ? { x: n.x * 4.95, z: a } : { x: a, z: n.z * 4.95 };
      const from = { x: rim.x - n.x * 1.2, z: rim.z - n.z * 1.2 };
      const near = { x: rim.x - n.x * 0.3, z: rim.z - n.z * 0.3 };
      if (railHit(layout, rim) || railHit(layout, near) || !clearRun(layout, from, near)) continue;
      fromEvent(`open${side}-${a}`, [from, { x: rim.x + n.x * 1.0, z: rim.z + n.z * 1.0 }]);
    }
  }
  // 腐板：模擬實際慢慢走過去踩塌（橫越短邊，沿長邊取 3 個位置、兩個方向，走速 0.8 徐行：0.75 寬要走 0.94 秒）
  layout.rots.forEach((r, i) => {
    const alongX = r.x1 - r.x0 >= r.z1 - r.z0;
    for (const w of [0.2, 0.5, 0.8]) {
      for (const dir of [1, -1]) {
        for (const lead of [1.0, 0.6]) {
          const line = alongX
            ? [{ x: r.x0 + (r.x1 - r.x0) * w, z: dir > 0 ? r.z0 - lead : r.z1 + lead }, { x: r.x0 + (r.x1 - r.x0) * w, z: dir > 0 ? r.z1 + lead : r.z0 - lead }]
            : [{ x: dir > 0 ? r.x0 - lead : r.x1 + lead, z: r.z0 + (r.z1 - r.z0) * w }, { x: dir > 0 ? r.x1 + lead : r.x0 - lead, z: r.z0 + (r.z1 - r.z0) * w }];
          const entry = alongX ? { x: line[0]!.x, z: dir > 0 ? r.z0 - 0.05 : r.z1 + 0.05 } : { x: dir > 0 ? r.x0 - 0.05 : r.x1 + 0.05, z: line[0]!.z };
          if (!clearRun(layout, line[0]!, entry)) continue;
          fromEvent(`rot${i}-${w}-${dir}`, line, [0.8]);
          break;
        }
      }
    }
  });
  // Codex 第 3 版審查第 1 輪重現的兩個欄杆起點（速度 3）
  if (index === 0) add("codex-1", { kind: "edge", x: -3, y: 0, z: 4.72, tx: 0, tz: 1, v: 3, railBoxes: railBoxesNear(geo, { x: -3, z: 4.92 }) });
  if (index === 4) add("codex-5", { kind: "edge", x: 3, y: 0, z: -4.72, tx: 0, tz: -1, v: 3, railBoxes: railBoxesNear(geo, { x: 3, z: -4.92 }) });
  return out;
}

describe("R7 墜落不穿模", () => {
  for (let index = 0; index < 5; index++) {
    const layout = tower.floors[index]!;
    const geo = buildTowerGeometry(tower.floors, index);
    const list = cases(layout, index, geo);
    it(`第 ${index + 1} 層：起點互不相同；每種這層有的摔法都至少 3 個不同位置`, () => {
      expect(new Set(list.map((c) => keyOf(c.start))).size).toBe(list.length);
      const places = (prefix: string) => new Set(list.filter((c) => c.name.startsWith(prefix)).map((c) => placeOf(c.name, c.start))).size;
      if (layout.holes.length > 0) expect(places("hole"), "破洞").toBeGreaterThanOrEqual(3);
      if (layout.spiral?.gaps.length) expect(places("gap"), "缺板").toBeGreaterThanOrEqual(3);
      if (layout.rots.length > 0) expect(places("rot"), "腐板").toBeGreaterThanOrEqual(3);
      expect(places("edge"), "撞斷欄杆的外緣").toBeGreaterThanOrEqual(3);
    });
    for (const c of list) {
      it(`第 ${index + 1} 層 ${c.name}`, () => {
        const world = new World(geo);
        const state = startFall(world, c.start);
        const p = { x: c.start.x, z: c.start.z };
        const rho = Math.hypot(p.x, p.z) || 1;
        const out = outwardOf(p, { x: p.x / rho, z: p.z / rho });
        // 和 scene.ts 同一份流程（beginShow／advanceShow）：從走路鏡頭開始，硬切、跟拍、safeCamera
        const show = beginShow(state, c.start, out, walkCamera(p, c.start.tx, c.start.tz, c.start.y, outwardOf(p, { x: 0, z: 1 })));
        // 第一幀（還沒走任何一步）就不能重疊
        let worst = fallOverlap(state);
        let camBad = 0;
        // 遊戲在第一次停下（或沒入雲海）後約 0.6 秒出結算；這裡停下後再多跑 1 秒
        let settledAt: number | null = null;
        let restPos: { x: number; y: number; z: number } | null = null;
        let drift = 0;
        let after = 0;
        // 最長的情境（從屋簷一路滾下去）約 12 秒才沒入雲海
        for (let frame = 0; frame < 60 * 14 && after < 60; frame++) {
          const cam = advanceShow(show, 1 / 60);
          if (settledAt === null && fallSettled(state)) {
            settledAt = frame;
            restPos = { ...state.monk.pos };
          }
          if (settledAt !== null) after++;
          // 回報停下之後到出結算（0.6 秒）之間和尚要真的不動（沒入雲海的不算）
          if (restPos && after <= 36 && state.seaAt === null) drift = Math.max(drift, Math.hypot(state.monk.pos.x - restPos.x, state.monk.pos.y - restPos.y, state.monk.pos.z - restPos.z));
          worst = Math.max(worst, fallOverlap(state));
          if (world.blocked({ x: cam.pos[0], y: cam.pos[1], z: cam.pos[2] })) camBad += 1;
        }
        expect(worst).toBeLessThanOrEqual(TOLERANCE);
        expect(camBad).toBe(0);
        // 要真的跑到墜落結束（沒入雲海或停下），不是時間到就算過
        expect(settledAt).not.toBeNull();
        expect(drift, "停下後 0.6 秒內移動").toBeLessThanOrEqual(0.06);
        // 正式流程的保底上限之前就要結算（停下＋0.6 秒）
        expect(settledAt! / 60 + ENDING.fallAfterSea).toBeLessThan(ENDING.fallMaxSeconds);
      });
    }
  }
});

describe("R7 G7 墜落演出和畫面更新率無關", () => {
  it("30／60／120 Hz：硬切在第 1 格與 0.55 秒、物理步數與停下的位置相同", () => {
    const layout = tower.floors[0]!;
    const geo = buildTowerGeometry(tower.floors, 0);
    const start: FallStart = { kind: "edge", x: -3, y: 0, z: 4.72, tx: 0, tz: 1, v: 3, railBoxes: railBoxesNear(geo, { x: -3, z: 4.92 }) };
    void layout;
    const runAt = (hz: number) => {
      const world = new World(geo);
      const state = startFall(world, start);
      const show = beginShow(state, start, { x: 0, z: 1 }, { pos: [-3, 2.4, 8], target: [-3, 0.4, 4], fov: 50 });
      // 三種幀率都跑同樣 8 秒（物理步數相同），要已經停下
      for (let i = 0; i < hz * 8; i++) advanceShow(show, 1 / hz);
      expect(fallSettled(state)).toBe(true);
      return { show, state };
    };
    const runs = [30, 60, 120].map(runAt);
    for (const { show } of runs) {
      expect(show.cutFrames[0]).toBe(1);
      // 0.55 秒那一格真的切到塔外的鏡位
      expect(show.cutJumps[1]!).toBeGreaterThan(0.5);
      expect(show.cuts[1]!).toBeGreaterThanOrEqual(0.55 - 1e-9);
      expect(show.cuts[1]! - 0.55).toBeLessThan(1 / 30 + 1e-9);
    }
    expect(runs[1]!.show.steps).toBe(runs[0]!.show.steps);
    expect(runs[2]!.show.steps).toBe(runs[0]!.show.steps);
    expect(runs[1]!.state.monk.pos).toEqual(runs[0]!.state.monk.pos);
    expect(runs[2]!.state.monk.pos).toEqual(runs[0]!.state.monk.pos);
  }, 30_000);
});

describe("R8 迴旋樓梯：腳底就是腳下那片踏板的頂面", () => {
  it("踏板跨內外圈蓋滿可走的樓梯帶；腳底高度（standHeight）和畫面上那一點最高的踏板頂面相差 ≤ 0.03", () => {
    const layout = tower.floors[4]!;
    const sp = layout.spiral!;
    const geo = buildTowerGeometry(tower.floors, 4);
    // 畫面上的踏板（geometry 的方塊）
    const boards = geo.boxes.filter((b) => b.kind === "wood" && b.sy === 0.12 && Math.abs(Math.hypot(b.x - sp.cx, b.z - sp.cz) - sp.r) < sp.w / 2);
    const boardTop = (p: Vec2) => {
      let best: number | null = null;
      for (const b of boards) {
        const a = -b.ry;
        const dx = p.x - b.x;
        const dz = p.z - b.z;
        const radial = dx * Math.cos(a) + dz * Math.sin(a);
        const along = -dx * Math.sin(a) + dz * Math.cos(a);
        if (Math.abs(radial) <= b.sx / 2 && Math.abs(along) <= b.sz / 2) best = Math.max(best ?? -Infinity, b.y + b.sy / 2);
      }
      return best;
    };
    let checked = 0;
    let worst = 0;
    for (let k = 0; k <= 400; k++) {
      const u = 0.002 + (0.996 * k) / 400;
      for (const f of [0.0005, 0.03, 0.25, 0.5, 0.75, 0.97, 0.9995]) {
        const r = sp.r - sp.w / 2 + sp.w * f;
        const a = sp.a0 + sp.sweep * u;
        const p = { x: sp.cx + r * Math.cos(a), z: sp.cz + r * Math.sin(a) };
        if (!walkable(layout, p) || spiralProgress(sp, p) === null) continue;
        const top = boardTop(p);
        expect(top, `u=${u.toFixed(3)} r=${r.toFixed(2)} 腳下沒有踏板`).not.toBeNull();
        worst = Math.max(worst, Math.abs(top! - standHeight(layout, p)));
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(2000);
    expect(worst).toBeLessThanOrEqual(0.03);
  });
  it("起點前的引道（0.35 rad）：可走的點腳下不是踏板就是真的地板（迴廊、橫樑），高度對得上；伸到迴廊外的部分不能走（Codex 第 3 版審查第 4 輪 A6）", () => {
    const layout = tower.floors[4]!;
    const sp = layout.spiral!;
    const sign = Math.sign(sp.sweep);
    // 真的地板：迴廊或橫樑
    const floor = (p: Vec2) => inRing(p) || layout.beams.some((b) => inBeam(b, p));
    let walk = 0;
    let empty = 0;
    for (let k = 0; k <= 70; k++) {
      const a = sp.a0 - sign * (0.35 * k) / 70;
      for (let f = 0.0005; f <= 1; f += 0.0333) {
        const r = sp.r - sp.w / 2 + sp.w * f;
        const p = { x: sp.cx + r * Math.cos(a), z: sp.cz + r * Math.sin(a) };
        const tread = treadTopAt(sp, p);
        if (!walkable(layout, p)) {
          if (tread === null && !floor(p)) empty++;
          continue;
        }
        walk++;
        expect(tread !== null || floor(p), `a=${a.toFixed(3)} r=${r.toFixed(3)} 可走但腳下是空的`).toBe(true);
        expect(Math.abs(standHeight(layout, p) - (tread ?? 0))).toBeLessThanOrEqual(0.03);
      }
    }
    expect(walk).toBeGreaterThan(100);
    // 第 5 層引道確實有一部分伸到迴廊外（這些點不能走）
    expect(empty).toBeGreaterThan(0);
    expect(walkable(layout, { x: -2.147, z: 5.772 })).toBe(false);
  });
});

describe("R7 袍子下襬：畫面上的下襬整個包在身體的碰撞球裡", () => {
  it("下襬每個頂點（含皺褶、墜落翻飛的最大與最小放大）都在某顆碰撞球裡（容許 0.005）：碰撞不重疊，畫面就不穿模（Codex 第 3 版審查第 4 輪 A1）", () => {
    const balls = monkBodyBalls();
    const f = MONK_SKIRT.fall;
    let worst = -Infinity;
    for (const [r0, y0] of MONK_SKIRT.profile) {
      for (let i = 0; i < 44; i++) {
        const a = (i / 44) * Math.PI * 2;
        const k = 1 + MONK_SKIRT.pleatAt(y0) * Math.sin(a * MONK_SKIRT.folds) * MONK_SKIRT.pleat;
        for (const sx of f.wide) for (const sz of f.wide) for (const sy of f.tall) {
          const x = Math.cos(a) * r0 * k * sx;
          const y = y0 * sy;
          const z = Math.sin(a) * r0 * k * sz;
          const p = { x: x * MONK_SCALE, y: y * MONK_SCALE - MONK_COM, z: z * MONK_SCALE };
          // 這個頂點超出最近那顆球多少（負的是在球裡）
          const out = Math.min(...balls.map((b) => Math.hypot(p.x - b.p.x, p.y - b.p.y, p.z - b.p.z) - b.r));
          worst = Math.max(worst, out);
        }
      }
    }
    expect(worst).toBeLessThanOrEqual(0.005);
  });
});

