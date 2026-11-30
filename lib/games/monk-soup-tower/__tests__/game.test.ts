import { describe, expect, it } from "vitest";
import { CAMERA, CARD, DECAL, DRAW, FADE, FLOORS, MECH, SCORE, SOUP, STEP, TEMP, TOWER, WALK } from "../config";
import { blocksView, drawCamera, followFactor, inSafeArea, outwardOf, project, walkCamera, type Vec3 } from "../camera";
import {
  allLayouts,
  flipLayout,
  groundAt,
  hammerHead,
  hammerReaches,
  inBeam,
  inSprayZone,
  layoutsOf,
  LAYOUTS,
  onBoardwalk,
  onGround,
  sprayOn,
  sprayWet,
  walkable,
  windOn,
  type Layout,
  type Vec2,
} from "../layouts";
import { buildPath, resample, routeLine, sampleAt, type Path } from "../path";
import { compareRuns, displayTemp, gradeOf, scoreOf, tempBand, temperatureAfter, tempFactor } from "../scoring";
import { crossesSolid, MonkSession } from "../session";
import { createFloorSim, distanceAt, secondsFor, slippery, stepFloor, tilt, type FloorSim, type WalkEvent } from "../sim";
import { clearanceAt, clearanceGrid, idealLine } from "../solver";
import { fixedTower, randomTower, seedLabel } from "../tower";

/**
 * 和尚端湯上塔第 2 版的單元測試。describe／it 的名稱用驗收清單的編號開頭（docs/acceptance/monk-soup-tower.md）。
 */
const line = (layout: Layout, route: "near" | "far" = "near") => idealLine(layout, route);
const pathOf = (layout: Layout, points: Vec2[] = line(layout)) => buildPath([layout.start, ...points]);
const simOf = (layout: Layout, points: Vec2[] = line(layout), soup = 1000) => createFloorSim(layout, pathOf(layout, points), soup);
const straight = (from: Vec2, to: Vec2, n = 40): Vec2[] =>
  Array.from({ length: n + 1 }, (_, i) => ({ x: from.x + ((to.x - from.x) * i) / n, z: from.z + ((to.z - from.z) * i) / n }));
const byId = (id: string) => LAYOUTS.flat().find((layout) => layout.id === id)!;
/** 第 1 層代表版型去掉水窪：測直線、等速用 */
const dry: Layout = { ...byId("1a"), puddles: [] };

/** 從起點往外走出迴廊（會摔），最後接到樓梯口（不穿過塔身） */
const fallLine = (layout: Layout): Vec2[] => {
  const { start, goal } = layout;
  return [...straight(start, { x: start.x, z: 6.5 }), { x: 5.6, z: 6.5 }, { x: 5.6, z: goal.z }, goal];
};

/** 跑到這一層結束，回傳事件 */
function run(sim: FloorSim, each?: (sim: FloorSim, events: WalkEvent[]) => void) {
  const all: WalkEvent[] = [];
  for (let i = 0; i < 60 * 60 && !sim.done; i++) {
    stepFloor(sim);
    const events = sim.events;
    sim.events = [];
    each?.(sim, events);
    all.push(...events);
  }
  return all;
}

/** 讓 session 跳過 intro，回傳在 draw 階段的 session */
function atDraw(session: MonkSession) {
  while (session.phase === "intro") session.update(100);
  return session;
}

/** 自動駕駛跑完一局 */
function autoplay(session: MonkSession, frameMs = 100) {
  session.autopilot = true;
  for (let i = 0; i < 200_000 && session.phase !== "over"; i++) session.update(frameMs);
  return session.result!;
}

describe("A 範圍", () => {
  it("A3 沒有按住走／停步；會動的機關只有鐘槌、定時風、屋簷噴水，只在第 3～5 層", () => {
    expect("setHolding" in MonkSession.prototype).toBe(false);
    for (const layout of allLayouts()) {
      const kind = layout.mechanism?.kind ?? null;
      expect(kind, layout.id).toBe({ 1: null, 2: null, 3: "hammer", 4: "wind", 5: "spray" }[layout.floor]);
    }
  });
  it("A4 兩種模式：固定關卡、隨機模式", () => {
    expect(new MonkSession("fixed").tower.mode).toBe("fixed");
    expect(new MonkSession("random", 42).tower.mode).toBe("random");
  });
  it("A5 一局 5 層，一碗湯到底、過層不補", () => {
    expect(FLOORS).toBe(5);
    const session = new MonkSession("fixed");
    session.autopilot = true;
    let lastSoup = 1000;
    let floors = 0;
    for (let i = 0; i < 100_000 && session.phase !== "over"; i++) {
      for (const event of session.update(100)) if (event.type === "floor") floors++;
      expect(session.soup).toBeLessThanOrEqual(lastSoup + 1e-9);
      lastSoup = session.soup;
    }
    expect(floors).toBe(5);
    expect(session.result?.outcome).toBe("summit");
  });
});

describe("B 核心規則", () => {
  it("B1 起點要在和尚腳下 0.9 單位內", () => {
    const session = atDraw(new MonkSession("fixed"));
    const s = session.layout.start;
    expect(DRAW.startRadius).toBe(0.9);
    expect(session.canStartAt({ x: s.x + 0.89, z: s.z })).toBe(true);
    expect(session.canStartAt({ x: s.x + 0.95, z: s.z })).toBe(false);
    expect(session.setLine([{ x: s.x + 1.5, z: s.z }, session.layout.goal])).toBe("start");
  });
  it("B2 一筆畫：終點不在樓梯口金色圓圈（半徑 0.7）內就清掉線", () => {
    const session = atDraw(new MonkSession("fixed"));
    const g = session.layout.goal;
    const points = line(session.layout);
    expect(session.setLine([...points.slice(0, -1), { x: g.x, z: g.z + 0.75 }])).toBe("goal");
    expect(session.path).toBeNull();
    expect(session.phase).toBe("draw");
    expect(session.setLine([...points.slice(0, -1), { x: g.x, z: g.z + 0.65 }])).toBe("ok");
    expect(session.phase).toBe("ready");
  });
  it("B2 路線穿過牆、柱子、塔身或樓梯：提示並清掉線（偏離清單）", () => {
    const session = atDraw(new MonkSession("fixed"));
    const { start, goal } = session.layout;
    expect(session.setLine([...straight(start, { x: 0, z: 0 }), goal])).toBe("blocked");
    expect(session.path).toBeNull();
    for (const layout of allLayouts()) {
      expect(crossesSolid(layout, pathOf(layout, line(layout, "near"))), layout.id).toBe(false);
      expect(crossesSolid(layout, pathOf(layout, line(layout, "far"))), layout.id).toBe(false);
    }
  });
  it("B3 放開後每隔 0.3 單位取一點，平滑曲線通過起點與終點", () => {
    const raw = straight({ x: 0, z: 0 }, { x: 3, z: 0 }, 300);
    const points = resample(raw);
    expect(points).toHaveLength(11);
    for (let i = 1; i < points.length; i++) expect(Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.z - points[i - 1]!.z)).toBeCloseTo(0.3, 5);
    const path = buildPath(raw);
    expect(path.length).toBeCloseTo(3, 2);
    expect(sampleAt(path, path.length).x).toBeCloseTo(3, 5);
  });
  it("B4 沒畫好線不能出發；出發前可以重畫，出發後不能重畫", () => {
    const session = atDraw(new MonkSession("fixed"));
    expect(session.canDepart).toBe(false);
    expect(session.depart()).toBe(false);
    expect(session.setLine(line(session.layout))).toBe("ok");
    expect(session.canDepart).toBe(true);
    expect(session.redraw()).toBe(true);
    expect(session.phase).toBe("draw");
    session.setLine(line(session.layout));
    expect(session.depart()).toBe(true);
    expect(session.phase).toBe("walk");
    expect(session.canRedraw).toBe(false);
    expect(session.redraw()).toBe(false);
    session.beginLine();
    expect(session.phase).toBe("walk");
  });
  it("B5 固定 0.25 秒起步到 1.6 單位／秒，之後等速；滑區不改變速度", () => {
    expect(WALK.speed).toBe(1.6);
    expect(WALK.accelSeconds).toBe(0.25);
    const points = straight(dry.start, { x: 4.4, z: 4 });
    const a = simOf(dry, points);
    const wet = simOf({ ...dry, puddles: [{ x: 0, z: 4, rx: 2, rz: 0.8, rot: 0 }] }, points);
    for (let i = 0; i < 15; i++) {
      stepFloor(a);
      stepFloor(wet);
      expect(wet.v).toBe(a.v);
    }
    expect(a.v).toBeCloseTo(1.6, 9);
    for (let i = 0; i < 60; i++) {
      stepFloor(a);
      stepFloor(wet);
      expect(a.v).toBe(1.6);
      expect(wet.s).toBe(a.s);
    }
  });
  it("B6 湯面 k = 40、c = 6，60 Hz 固定步進", () => {
    expect(SOUP.k).toBe(40);
    expect(SOUP.c).toBe(6);
    expect(STEP).toBeCloseTo(1 / 60, 12);
  });
  it("B7 直線等速、沒有機關時 a = 0：起步的晃動過後湯面回平；轉彎讓湯面左右傾斜", () => {
    const sim = simOf(dry, straight(dry.start, { x: 4.4, z: 4 }));
    for (let i = 0; i < 180 && !sim.done; i++) stepFloor(sim);
    expect(tilt(sim)).toBeLessThan(0.005);
    expect(Math.abs(sim.lat)).toBeLessThan(1e-9);
    const turn = simOf(dry);
    let maxLat = 0;
    run(turn, (s) => (maxLat = Math.max(maxLat, Math.abs(s.lat))));
    expect(maxLat).toBeGreaterThan(0.1);
  });
  it("B8 |θ| > 0.35 時每秒灑掉 (|θ| − 0.35) × 25%；湯量不低於 0", () => {
    expect(SOUP.thetaMax).toBe(0.35);
    const sim = simOf(dry, straight(dry.start, { x: 4.4, z: 4 }));
    for (let i = 0; i < 30; i++) stepFloor(sim);
    sim.lat = 0.6;
    sim.latV = 0;
    const before = sim.soup;
    stepFloor(sim);
    expect(before - sim.soup).toBeCloseTo((tilt(sim) - 0.35) * 25 * 10 * STEP, 9);
    const low = simOf(dry, straight(dry.start, { x: 4.4, z: 4 }), 0.01);
    for (let i = 0; i < 20; i++) stepFloor(low);
    low.lat = 1;
    stepFloor(low);
    expect(low.soup).toBe(0);
    expect(low.done).toBe("empty");
  });
  it("B9 滑區（水窪）上 a × 2、c × 0.5：同一條線晃得比較兇", () => {
    expect(SOUP.slipA).toBe(2);
    expect(SOUP.slipC).toBe(0.5);
    const points = line(byId("1a"));
    let wet = 0;
    let plain = 0;
    run(simOf(byId("1a"), points), (s) => (wet = Math.max(wet, tilt(s))));
    run(simOf({ ...byId("1a"), puddles: [] }, points), (s) => (plain = Math.max(plain, tilt(s))));
    expect(wet).toBeGreaterThan(plain * 1.3);
  });
  it("B10 架高平台的階梯每經過一級 a 加 6；斜坡不算", () => {
    expect(SOUP.stepKick).toBe(6);
    const sim = simOf(byId("2a"), line(byId("2a"), "near"));
    let kicks = 0;
    let before = 0;
    run(sim, (s) => {
      kicks += Math.max(0, s.kicks.filter((k) => k.a === SOUP.stepKick).length - before);
      before = s.kicks.filter((k) => k.a === SOUP.stepKick).length;
    });
    expect(kicks).toBe(3);
  });
  it("B11 灑湯時留下湯漬：走離之後再經過才算滑區；換層後不帶過去", () => {
    const sim = simOf(dry, straight(dry.start, { x: 4.4, z: 4 }));
    for (let i = 0; i < 30; i++) stepFloor(sim);
    sim.lat = 0.7;
    stepFloor(sim);
    expect(sim.decals.length).toBe(1);
    const decal = sim.decals[0]!;
    expect(slippery(sim, decal)).toBe(false);
    expect(slippery({ ...sim, s: decal.s + 2 * DECAL.radius + 0.01 }, decal)).toBe(true);
    const session = atDraw(new MonkSession("fixed"));
    session.autopilot = true;
    for (let i = 0; i < 20_000 && session.floor === 1; i++) session.update(100);
    expect(session.sim?.decals ?? []).toEqual([]);
  });
  it("B13 中心點離開可走的地面就摔下去；欄杆不擋人", () => {
    const sim = simOf(dry, straight(dry.start, { x: dry.start.x, z: 6 }));
    const events = run(sim);
    expect(sim.done).toBe("fall");
    expect(events.some((e) => e.type === "fall")).toBe(true);
    expect(sampleAt(sim.path, sim.s).z).toBeGreaterThan(TOWER.rim);
  });
  it("B14 摔下去或湯量到 0%，這局立刻結束", () => {
    const fall = atDraw(new MonkSession("fixed", null, true));
    expect(fall.setLine(fallLine(fall.layout))).toBe("ok");
    fall.depart();
    for (let i = 0; i < 200 && fall.phase !== "over"; i++) fall.update(50);
    expect(fall.result?.outcome).toBe("fall");
    expect(fall.result?.floor).toBe(1);
  });
  it("B15 走到樓梯口自動上樓；第 5 層走完迴旋樓梯就是塔頂", () => {
    const result = autoplay(new MonkSession("fixed"));
    expect(result.outcome).toBe("summit");
    expect(result.floor).toBe(5);
    const top = byId("5a");
    expect(top.spiral).not.toBeNull();
    expect(groundAt(top, top.goal).height).toBeCloseTo(top.spiral!.rise, 3);
  });
  it("B16 同一座塔、同一條線，結果完全相同：與畫面更新頻率、有沒有快轉無關", () => {
    const play = (frameMs: number, fast: boolean) => {
      const session = new MonkSession("random", 31337);
      session.autopilot = true;
      for (let i = 0; i < 200_000 && session.phase !== "over"; i++) {
        session.update(frameMs);
        if (fast && session.phase === "walk" && !session.fast) session.setFast(true);
      }
      return { soup: session.result!.soup, temp: session.result!.temp, walk: session.walkTicks, outcome: session.result!.outcome };
    };
    const a = play(1000 / 60, false);
    expect(play(33, false)).toEqual(a);
    expect(play(100, true)).toEqual(a);
  });
  it("B17 暫停時模擬與機關都停止：溫度、湯面、位置、機關時鐘都不變", () => {
    // 第 3 層（有鐘槌）
    const s3 = new MonkSession("fixed");
    s3.index = 2;
    atDraw(s3);
    s3.update(1500);
    s3.pause();
    const draw = s3.mechClock;
    s3.update(5000);
    expect(s3.mechClock).toBe(draw);
    s3.resume();
    s3.setLine(line(s3.layout));
    s3.depart();
    for (let i = 0; i < 20; i++) s3.update(100);
    s3.pause();
    const before = { s: s3.sim!.s, temp: s3.temperature, lat: s3.sim!.lat, clock: s3.mechClock, time: s3.timeMs };
    for (let i = 0; i < 50; i++) s3.update(100);
    expect({ s: s3.sim!.s, temp: s3.temperature, lat: s3.sim!.lat, clock: s3.mechClock, time: s3.timeMs }).toEqual(before);
  });
  it("B18 快轉 2× 只讓每個畫面多跑一倍模擬步數；每層出發時重設成 1×", () => {
    expect(WALK.fastForward).toBe(2);
    const session = atDraw(new MonkSession("fixed"));
    expect(session.setFast(true)).toBe(false);
    session.setLine(line(session.layout));
    session.depart();
    session.update(500);
    const normal = session.walkTicks;
    session.setFast(true);
    session.update(500);
    expect(session.walkTicks - normal).toBe(2 * normal);
    session.autopilot = true;
    for (let i = 0; i < 20_000 && session.floor === 1; i++) session.update(100);
    while (session.phase !== "walk") session.update(100);
    expect(session.fast).toBe(false);
  });
  it("B19 機關時鐘在出發時歸零；畫線時反覆播放 0～L 秒", () => {
    const session = new MonkSession("fixed");
    session.index = 2;
    atDraw(session);
    session.phase = "draw";
    session.drawClock = 0;
    const period = MECH.hammer.period;
    expect(session.mechPeriod).toBe(period);
    expect(session.loopSeconds).toBeCloseTo(3 * period, 9);
    session.setLine(line(session.layout));
    const L = Math.max(2 * period, secondsFor(session.path!.length) + MECH.loopTail);
    expect(session.loopSeconds).toBeCloseTo(L, 9);
    session.update(100);
    session.drawClock = L + 0.5;
    expect(session.mechClock).toBeCloseTo(0.5, 9);
    session.depart();
    expect(session.mechClock).toBe(0);
    for (let i = 0; i < 10; i++) session.update(100);
    expect(session.mechClock).toBeCloseTo(1, 1);
    expect(new MonkSession("fixed").mechClock).toBeNull();
  });
  it("B20 鐘槌：週期 3.6 秒；撞到直接灑 12%、θ′ 加 3.2，1.2 秒內不重複；不會摔", () => {
    const layout = byId("3a");
    const hammer = layout.mechanism!;
    if (hammer.kind !== "hammer") throw new Error("第 3 層要有鐘槌");
    expect(MECH.hammer).toMatchObject({ period: 3.6, spill: 120, kick: 3.2, cooldown: 1.2 });
    const head = hammerHead(hammer, 0);
    expect(hammerReaches(hammer, 0, { x: head.x, z: head.z })).toBe(true);
    expect(hammerReaches(hammer, 0, { x: head.x, z: head.z + 0.7 })).toBe(false);
    // 沿左廊直走，經過鐘槌：至少撞到一次，每次撞到湯少 120 千分比，兩次至少隔 1.2 秒
    let hits: { t: number; lost: number }[] = [];
    for (let start = 0; start < 8 && hits.length === 0; start++) {
      const from = { x: -4, z: -2 - start * 0.3 };
      const sim = createFloorSim({ ...layout, start: from }, buildPath(straight(from, { x: -4, z: 2.5 })), 1000);
      hits = [];
      run(sim, (s, events) => {
        for (const e of events) if (e.type === "hit") hits.push({ t: s.time, lost: e.lost });
      });
      if (hits.length > 0) expect(sim.done).toBe("arrive");
    }
    expect(hits.length).toBeGreaterThan(0);
    for (const hit of hits) expect(hit.lost).toBe(120);
    for (let i = 1; i < hits.length; i++) expect(hits[i]!.t - hits[i - 1]!.t).toBeGreaterThanOrEqual(1.2 - 1e-9);
  });
  it("B21 定時風：出發後第 [3, 5)、[8, 10)… 秒吹；在風區裡湯往塔外偏，不改變位置", () => {
    expect(windOn(2.99)).toBe(false);
    expect(windOn(3)).toBe(true);
    expect(windOn(4.99)).toBe(true);
    expect(windOn(5)).toBe(false);
    expect(windOn(8.5)).toBe(true);
    const layout = byId("4a");
    const points = line(layout);
    const a = simOf(layout, points);
    const b = simOf({ ...layout, mechanism: null }, points);
    let differ = 0;
    for (let i = 0; i < 60 * 8 && !a.done; i++) {
      stepFloor(a);
      stepFloor(b);
      expect(a.s).toBe(b.s);
      if (a.time < 3 - 1e-9) expect(a.lat).toBe(b.lat);
      else if (Math.abs(a.lat - b.lat) > 1e-6) differ++;
    }
    expect(differ).toBeGreaterThan(0);
  });
  it("B22 屋簷噴水：出發後第 [2, 3)、[6, 7)… 秒噴；淋到降 5℃（每次噴水一次），噴水區之後算滑區", () => {
    expect(sprayOn(1.99)).toBe(false);
    expect(sprayOn(2)).toBe(true);
    expect(sprayOn(3)).toBe(false);
    expect(sprayOn(6.5)).toBe(true);
    expect(sprayWet(1.9)).toBe(false);
    expect(sprayWet(2)).toBe(true);
    const layout = byId("5a");
    const spray = layout.mechanism!;
    if (spray.kind !== "spray") throw new Error("第 5 層要有屋簷噴水");
    // 整層都是噴水區、走約 9 秒：第 [2,3) 與 [6,7) 秒各淋一次
    const wide = { ...dry, mechanism: { ...spray, zones: [{ x0: -6, x1: 6, z0: -6, z1: 6 }] } };
    const from = { x: -2, z: 4 };
    const sim = createFloorSim(wide, pathOf(wide, line(wide, "far")), 1000);
    expect(from).toEqual(wide.start);
    expect(sim.path.length).toBeGreaterThan(1.6 * 7.2);
    let chills = 0;
    run(sim, (s, events) => {
      chills += events.filter((e) => e.type === "chill").length;
      const p = sampleAt(s.path, s.s);
      if (inSprayZone(wide.mechanism, p)) expect(slippery(s, p)).toBe(s.time >= 2 - 1e-9);
    });
    expect(chills).toBe(2);
    expect(sim.chill).toBe(10);
  });
  it("B23 懸空木棧：每走 0.8 單位 a 加 3", () => {
    expect(SOUP.bounceKick).toBe(3);
    expect(SOUP.bounceEvery).toBe(0.8);
    const layout = byId("2a");
    const sim = simOf(layout, line(layout, "far"));
    let bounces = 0;
    let onBoard = 0;
    let last = 0;
    run(sim, (s) => {
      const fresh = s.kicks.filter((k) => k.a === SOUP.bounceKick && k.left > SOUP.stepPulse - STEP - 1e-9).length;
      bounces += fresh;
      if (onBoardwalk(layout, sampleAt(s.path, s.s))) onBoard += s.s - last;
      last = s.s;
    });
    expect(bounces).toBe(Math.floor(onBoard / 0.8 + 1e-6));
    expect(bounces).toBeGreaterThan(5);
  });
  it("B24 腳印：出發後每 1 秒一個，間隔 1.6 單位", () => {
    expect(distanceAt(0.25)).toBeCloseTo(0.2, 9);
    expect(distanceAt(1)).toBeCloseTo(1.4, 9);
    for (let n = 1; n < 10; n++) expect(distanceAt(n + 1) - distanceAt(n)).toBeCloseTo(1.6, 9);
    for (const len of [0.1, 0.2, 5, 12.3]) expect(distanceAt(secondsFor(len))).toBeCloseTo(len, 9);
  });
});

describe("C 計分", () => {
  it("C1 開局 80℃；畫線時不降，走路時每秒降 0.6℃（模擬時間，快轉不多扣），暫停不降；走 50 秒降到 50℃", () => {
    expect(TEMP.start).toBe(80);
    expect(TEMP.perSecond).toBe(0.6);
    expect(temperatureAfter(0)).toBe(80);
    expect(temperatureAfter(50_000)).toBeCloseTo(50, 9);
    expect(temperatureAfter(10_000, 5)).toBeCloseTo(69, 9);
    const session = atDraw(new MonkSession("fixed"));
    session.update(100);
    for (let i = 0; i < 300; i++) session.update(100);
    expect(session.temperature).toBe(80);
    session.setLine(line(session.layout));
    session.depart();
    session.setFast(true);
    session.update(100);
    session.update(100);
    // 兩格 0.2 秒、快轉 2×：走了 0.4 秒模擬時間
    expect(session.walkTicks).toBe(24);
    expect(session.temperature).toBeCloseTo(80 - 0.6 * 0.4, 9);
  });
  it("C2 溫度分段與邊界；顯示的溫度無條件捨去", () => {
    expect(tempBand(70)).toBe("hot");
    expect(tempBand(69.9)).toBe("veryWarm");
    expect(tempBand(60)).toBe("veryWarm");
    expect(tempBand(59.9)).toBe("warm");
    expect(tempBand(50)).toBe("warm");
    expect(tempBand(49.9)).toBe("cold");
    expect(displayTemp(49.97)).toBe(49.9);
    expect(displayTemp(temperatureAfter(36_000))).toBe(58.4);
  });
  it("C3 溫度係數", () => {
    expect(tempFactor(80)).toBeCloseTo(1, 9);
    expect(tempFactor(65)).toBeCloseTo(0.85, 9);
    expect(tempFactor(50)).toBeCloseTo(0.7, 9);
    expect(tempFactor(49.9)).toBe(0.5);
  });
  it("C4 得分 = round(湯量% × 10 × f)，0～1000", () => {
    expect(scoreOf(1000, 80)).toBe(1000);
    expect(scoreOf(1200, 80)).toBe(1000);
    expect(scoreOf(500, 65)).toBe(425);
    expect(scoreOf(0, 80)).toBe(0);
  });
  it("C5 評級：S ≥ 740、A ≥ 620、B ≥ 450、其餘 C；邊界屬於較高的一級", () => {
    expect(SCORE.grades).toEqual({ S: 740, A: 620, B: 450 });
    expect([gradeOf(740), gradeOf(739), gradeOf(620), gradeOf(619), gradeOf(450), gradeOf(449)]).toEqual(["S", "A", "A", "B", "B", "C"]);
  });
  it("C6 設計稿範例：95%／36 秒 745 S、88%／42 秒 658 A、74%／47 秒 531 B", () => {
    const example = (soup: number, seconds: number) => {
      const temp = displayTemp(temperatureAfter(seconds * 1000));
      const score = scoreOf(soup * 10, temp);
      return { temp, score, grade: gradeOf(score) };
    };
    expect(example(95, 36)).toEqual({ temp: 58.4, score: 745, grade: "S" });
    expect(example(88, 42)).toEqual({ temp: 54.8, score: 658, grade: "A" });
    expect(example(74, 47)).toEqual({ temp: 51.8, score: 531, grade: "B" });
  });
  it("C7 同分時總時間短的排前面", () => {
    expect(compareRuns({ score: 700, timeMs: 50_000 }, { score: 690, timeMs: 30_000 })).toBeLessThan(0);
    expect(compareRuns({ score: 700, timeMs: 40_000 }, { score: 700, timeMs: 50_000 })).toBeLessThan(0);
    expect(compareRuns({ score: 700, timeMs: 40_000 }, { score: 700, timeMs: 40_000 })).toBe(0);
  });
  it("C8 摔下去或湯灑光沒有分數，只記到第幾層", () => {
    const session = atDraw(new MonkSession("fixed", null, true));
    expect(session.setLine(fallLine(session.layout))).toBe("ok");
    session.depart();
    for (let i = 0; i < 200 && session.phase !== "over"; i++) session.update(50);
    expect(session.result).toMatchObject({ outcome: "fall", score: null, grade: null, floor: 1 });
  });
  it("C9 總時間＝畫線的實際時間＋走路的模擬時間（快轉不縮短）＋每次過層 1.6 秒，不含暫停", () => {
    const session = atDraw(new MonkSession("fixed"));
    const t0 = session.ticks;
    for (let i = 0; i < 10; i++) session.update(100);
    expect(session.ticks - t0).toBe(60);
    session.pause();
    for (let i = 0; i < 50; i++) session.update(100);
    session.resume();
    expect(session.ticks - t0).toBe(60);
    session.setLine(line(session.layout));
    session.depart();
    session.setFast(true);
    session.update(100);
    // 快轉 0.1 秒＝走了 0.2 秒模擬時間，總時間也加 0.2 秒
    expect(session.ticks - t0).toBe(72);
    for (let i = 0; i < 20_000 && session.floor === 1; i++) session.update(50);
    expect(session.ticks - t0).toBe(60 + session.walkTicks + Math.round(CAMERA.climbSeconds * 60));
    expect(session.timeMs).toBe(Math.round((session.ticks * 1000) / 60));
  });
});

describe("D 關卡產生", () => {
  it("D1 隨機模式：5 層、每層 4 種版型；種子決定版型與翻轉", () => {
    for (let floor = 1; floor <= 5; floor++) expect(layoutsOf(floor)).toHaveLength(4);
    const seen = new Set<string>();
    let flips = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const tower = randomTower(seed);
      expect(tower.floors).toHaveLength(5);
      tower.floors.forEach((layout, i) => {
        expect(layout.floor).toBe(i + 1);
        seen.add(layout.id);
        if (layout.flipped) flips++;
      });
    }
    expect(seen.size).toBe(20);
    expect(flips).toBeGreaterThan(300);
  });
  it("D2 固定關卡：五層代表版型、不翻轉，每一局都一樣", () => {
    expect(fixedTower().floors.map((l) => [l.id, l.flipped])).toEqual(["1a", "2a", "3a", "4a", "5a"].map((id) => [id, false]));
    expect(fixedTower()).toEqual(fixedTower());
  });
  it("D3 隨機模式每局新種子；同一個塔號重玩同一座塔", () => {
    const session = new MonkSession("random", 123);
    expect(session.tower.seed).toBe(123);
    session.restart(true);
    expect(session.tower.seed).toBe(123);
    session.restart();
    expect(session.tower.seed).not.toBeNull();
    expect(seedLabel(42)).toBe("#000042");
  });
  it("D4 每層的拿手地形與機關，同一層的版型都一樣", () => {
    for (const layout of allLayouts()) {
      const has = {
        puddle: layout.puddles.length > 0,
        platform: layout.platform !== null,
        boardwalk: layout.boardwalks.length > 0,
        hall: layout.hall,
        diag: layout.beams.some((b) => b.kind === "diag"),
        lbeam: layout.beams.filter((b) => b.kind === "rect").length >= 2,
        spiral: layout.spiral !== null,
      };
      const expected = {
        1: { puddle: true, platform: false, boardwalk: false, hall: false, diag: false, lbeam: false, spiral: false },
        2: { platform: true, boardwalk: true, hall: false, diag: false, spiral: false },
        3: { platform: false, boardwalk: false, hall: true, diag: false, spiral: false },
        4: { platform: false, boardwalk: false, hall: false, diag: true, spiral: false },
        5: { platform: false, boardwalk: false, hall: false, diag: false, lbeam: true, spiral: true },
      }[layout.floor]!;
      expect(has, layout.id).toMatchObject(expected);
    }
    // 第 4 層斜跨橫樑一帶沒有欄杆
    for (const layout of layoutsOf(4)) {
      const beam = layout.beams.find((b) => b.kind === "diag")!;
      const near = layout.rails.filter((r) => [r.a, r.b].some((p) => Math.hypot(p.x - (beam.kind === "diag" ? beam.cx : 0), p.z - (beam.kind === "diag" ? beam.cz : 0)) < 2.2));
      expect(near, layout.id).toEqual([]);
    }
  });
  it("D5 最窄的路 ≥ 1.1：橫樑、木棧、迴旋樓梯、殿堂門都至少 1.1；每條參考路線兩側都留得出 1.1 寬", () => {
    expect(TOWER.minWidth).toBe(1.1);
    for (const layout of allLayouts()) {
      for (const b of layout.beams) expect(b.kind === "diag" ? b.w : Math.min(b.x1 - b.x0, b.z1 - b.z0), layout.id).toBeGreaterThanOrEqual(1.1 - 1e-9);
      for (const r of layout.boardwalks) expect(Math.min(r.x1 - r.x0, r.z1 - r.z0)).toBeGreaterThanOrEqual(1.1 - 1e-9);
      if (layout.spiral) expect(layout.spiral.w).toBeGreaterThanOrEqual(1.1);
      if (layout.hall) {
        const doors = layout.solids.filter((s) => s.shape === "rect" && s.tag === "wall" && Math.abs(Math.abs(s.z0 + s.z1) / 2 - 2.9) < 0.01);
        const gap = Math.min(...doors.filter((s) => s.shape === "rect" && s.x0 > 0).map((s) => (s.shape === "rect" ? s.x0 : 9))) * 2;
        expect(gap).toBeGreaterThanOrEqual(1.1);
      }
      // 參考路線上（兩端 0.8 以內除外）往兩側找得到 0.55 的空間（格子 0.05 的誤差容許 0.06）
      const grid = clearanceGrid(layout);
      for (const name of ["near", "far"] as const) {
        const path = pathOf(layout, line(layout, name));
        for (let s = 0; s < path.length; s += 0.1) {
          const p = sampleAt(path, s);
          if (Math.hypot(p.x - layout.start.x, p.z - layout.start.z) < 0.8 || Math.hypot(p.x - layout.goal.x, p.z - layout.goal.z) < 0.8) continue;
          let best = 0;
          for (let d = -0.6; d <= 0.6; d += 0.05) best = Math.max(best, clearanceAt(grid, { x: p.x - p.tz * d, z: p.z + p.tx * d }));
          expect(best, `${layout.id}${layout.flipped ? "f" : ""} ${name} (${p.x.toFixed(2)}, ${p.z.toFixed(2)})`).toBeGreaterThanOrEqual(0.55 - 0.06);
        }
      }
    }
  });
  it("D6 每種版型（含翻轉）近路與遠路都走得到樓梯口：路線每一點都在可走地面上", () => {
    for (const layout of allLayouts()) {
      for (const name of ["near", "far"] as const) {
        const path = pathOf(layout, line(layout, name));
        for (let i = 0; i < path.xs.length; i++) expect(walkable(layout, { x: path.xs[i]!, z: path.zs[i]! }), `${layout.id} ${name}`).toBe(true);
        const sim = createFloorSim(layout, path, 1000);
        run(sim);
        expect(sim.done, `${layout.id}${layout.flipped ? "f" : ""} ${name}`).toBe("arrive");
      }
    }
  });
  it("D7 整層（外緣、起點、樓梯口、塔外的木棧與樓梯、機關）在整層俯視下都落在 390×844 的安全區內", () => {
    const camera = drawCamera(390 / 844);
    for (const layout of allLayouts()) {
      const points: Vec2[] = [layout.start, layout.goal];
      for (const x of [-TOWER.rim, TOWER.rim]) for (const z of [-TOWER.rim, TOWER.rim]) points.push({ x, z });
      for (const b of layout.beams) {
        if (b.kind === "rect") points.push({ x: b.x0, z: b.z0 }, { x: b.x1, z: b.z1 }, { x: b.x0, z: b.z1 }, { x: b.x1, z: b.z0 });
        else for (const t of [-1, 1]) points.push({ x: b.cx + (Math.sin(b.ry) * t * b.len) / 2, z: b.cz + (Math.cos(b.ry) * t * b.len) / 2 });
      }
      for (const r of layout.boardwalks) points.push({ x: r.x0, z: r.z0 }, { x: r.x1, z: r.z1 }, { x: r.x0, z: r.z1 }, { x: r.x1, z: r.z0 });
      if (layout.spiral) {
        const s = layout.spiral;
        const R = s.r + s.w / 2;
        for (let a = 0; a < 2 * Math.PI; a += 0.2) points.push({ x: s.cx + R * Math.cos(a), z: s.cz + R * Math.sin(a) });
      }
      const m = layout.mechanism;
      if (m?.kind === "hammer") for (const t of [0, 0.9, 2.7]) points.push(hammerHead(m, t));
      if (m?.kind === "spray") for (const z of m.zones) points.push({ x: z.x0, z: z.z0 }, { x: z.x1, z: z.z1 });
      if (m?.kind === "wind") points.push({ x: m.zone.cx, z: m.zone.cz });
      for (const p of points) {
        const y = onGround(layout, p) ? groundAt(layout, p).height : 0;
        const at: Vec3 = [p.x, y, p.z];
        expect(inSafeArea(project(camera, at)), `${layout.id}${layout.flipped ? "f" : ""} (${p.x.toFixed(2)}, ${p.z.toFixed(2)})`).toBe(true);
      }
    }
  });
  it("D8 種子相同，產生的塔完全相同", () => {
    expect(randomTower(777)).toEqual(randomTower(777));
  });
  it("D9 每種版型都有近路和遠路：都走得到樓梯口、經過的地形不同；第 1、3、4 層近路比遠路短", () => {
    const visits = (layout: Layout, path: Path, test: (p: Vec2) => boolean) => {
      for (let s = 0; s < path.length; s += 0.05) if (test(sampleAt(path, s))) return true;
      return false;
    };
    for (const layout of allLayouts()) {
      const near = pathOf(layout, line(layout, "near"));
      const far = pathOf(layout, line(layout, "far"));
      const terrain: (p: Vec2) => boolean = {
        1: (p: Vec2) => layout.puddles.some((q) => Math.hypot(p.x - q.x, p.z - q.z) < Math.max(q.rx, q.rz)) && Math.abs(p.x) < 4.2 && Math.abs(p.z) < 4.2,
        2: (p: Vec2) => groundAt(layout, p).height > 0.4,
        3: (p: Vec2) => Math.abs(p.x) < 2 && Math.abs(p.z) < 2,
        4: (p: Vec2) => layout.beams.some((b) => b.kind === "diag" && inBeam(b, p)) && !(Math.abs(p.x) <= 5 && Math.abs(p.z) <= 5 && !layout.holes.some((h) => p.x >= h.x0 && p.x <= h.x1 && p.z >= h.z0 && p.z <= h.z1)),
        5: (p: Vec2) => Math.abs(p.x) > 4.4 || p.z > 5.05 - (layout.spiral && Math.hypot(p.x - layout.spiral.cx, p.z - layout.spiral.cz) < 2.2 ? -9 : 0),
      }[layout.floor]!;
      expect(visits(layout, near, terrain), `${layout.id} 近路`).toBe(true);
      expect(visits(layout, far, terrain), `${layout.id} 遠路`).toBe(false);
      if ([1, 3, 4].includes(layout.floor)) expect(near.length, layout.id).toBeLessThan(far.length);
    }
  });
  it("D10 固定關卡：每層從上一層樓梯上來的方位出發；終點方位 1 右廊、2 後廊、3 前廊、4 左廊、5 塔頂", () => {
    const side = (p: Vec2) => (p.z >= 3 ? "front" : p.z <= -3 ? "back" : p.x >= 3 ? "right" : p.x <= -3 ? "left" : "core");
    const floors = fixedTower().floors;
    expect(floors.map((l) => side(l.start))).toEqual(["front", "right", "back", "front", "left"]);
    expect(floors.slice(0, 4).map((l) => side(l.goal))).toEqual(["right", "back", "front", "left"]);
    for (let i = 1; i < 5; i++) expect(side(floors[i]!.start)).toBe(side(floors[i - 1]!.goal));
    expect(floors[4]!.spiral).not.toBeNull();
  });
});

describe("F 鏡頭", () => {
  it("F4 畫線鏡頭：俯角 70°、垂直視角 36°，水平剛好放進 11.5 單位", () => {
    const aspect = 390 / 844;
    const camera = drawCamera(aspect);
    expect(camera.fov).toBe(36);
    const dx = camera.pos[0] - camera.target[0];
    const dy = camera.pos[1] - camera.target[1];
    const dz = camera.pos[2] - camera.target[2];
    expect((Math.atan2(dy, Math.hypot(dx, dz)) * 180) / Math.PI).toBeCloseTo(70, 6);
    const left = project(camera, [camera.target[0] - 5.75, camera.target[1], camera.target[2]])!;
    const right = project(camera, [camera.target[0] + 5.75, camera.target[1], camera.target[2]])!;
    expect(left.x).toBeCloseTo(0, 3);
    expect(right.x).toBeCloseTo(390, 3);
  });
  it("F5 走路鏡頭：塔外、仰角 52°、距離 12、垂直視角 52°；看和尚前方 1.2、往塔心 1.8；1.6 以內沿用方向；每秒 4 的平滑", () => {
    const out = outwardOf({ x: 4, z: 0 }, { x: 0, z: 1 });
    expect(out).toEqual({ x: 1, z: 0 });
    expect(outwardOf({ x: 1, z: 0.5 }, out)).toBe(out);
    const camera = walkCamera({ x: 4, z: 0 }, 0, 1, 0, out);
    expect(camera.fov).toBe(52);
    expect(camera.target[0]).toBeCloseTo(4 - 1.8, 9);
    expect(camera.target[2]).toBeCloseTo(1.2, 9);
    const d = [camera.pos[0] - camera.target[0], camera.pos[1] - camera.target[1], camera.pos[2] - camera.target[2]];
    expect(Math.hypot(d[0]!, d[1]!, d[2]!)).toBeCloseTo(12, 9);
    expect((Math.asin(d[1]! / 12) * 180) / Math.PI).toBeCloseTo(52, 9);
    expect(d[0]).toBeGreaterThan(0);
    expect(followFactor(1)).toBeCloseTo(1 - Math.exp(-4), 9);
  });
  it("F6 柱子在鏡頭到和尚的連線 0.75＋柱寬一半以內、比和尚近，就要淡掉", () => {
    expect(FADE).toEqual({ margin: 0.75, opacity: 0.25, seconds: 0.1 });
    const cam = { x: 10, z: 0 };
    const monk = { x: 0, z: 0 };
    expect(blocksView(cam, monk, { x: 5, z: 0.9 }, 0.18)).toBe(true);
    expect(blocksView(cam, monk, { x: 5, z: 1 }, 0.18)).toBe(false);
    expect(blocksView(cam, monk, { x: -1, z: 0 }, 0.18)).toBe(false);
  });
});

describe("G 動畫", () => {
  it("G1 G5 過層 1.6 秒、出發後 0.7 秒移到跟拍、層數牌 0.3／0.8／0.3 秒", () => {
    expect(CAMERA.climbSeconds).toBe(1.6);
    expect(CAMERA.toWalkSeconds).toBe(0.7);
    expect(CARD).toEqual({ fadeIn: 0.3, hold: 0.8, fadeOut: 0.3 });
    const session = new MonkSession("fixed");
    let ticks = 0;
    while (session.phase === "intro") {
      session.update(1000 / 60);
      ticks++;
    }
    expect(ticks).toBeGreaterThanOrEqual(95);
    expect(ticks).toBeLessThanOrEqual(97);
  });
  it("G6 遊戲中途切換減少動態效果：之後的結局動畫照新的設定", () => {
    const session = atDraw(new MonkSession("fixed", null, false));
    session.setReduced(true);
    expect(session.setLine(fallLine(session.layout))).toBe("ok");
    session.depart();
    for (let i = 0; i < 2000 && session.phase !== "over"; i++) session.update(50);
    expect(session.result?.outcome).toBe("fall");
  });
  it("G7 減少動態效果不影響判定：同一局的湯量、溫度、得分相同", () => {
    const a = autoplay(new MonkSession("random", 4242, false));
    const b = autoplay(new MonkSession("random", 4242, true));
    expect({ ...b, timeMs: 0 }).toEqual({ ...a, timeMs: 0 });
  });
});

describe("翻轉與自動駕駛", () => {
  it("翻轉後的地面判定是鏡像的", () => {
    for (const layout of LAYOUTS.flat()) {
      const flipped = flipLayout(layout);
      for (let x = -6; x <= 6; x += 0.37)
        for (let z = -6.5; z <= 8; z += 0.41) {
          expect(walkable(flipped, { x: -x, z }), layout.id).toBe(walkable(layout, { x, z }));
          expect(groundAt(flipped, { x: -x, z }).height, layout.id).toBeCloseTo(groundAt(layout, { x, z }).height, 9);
        }
    }
  });
  it("自動駕駛（近路、遠路）在固定關卡與隨機的塔都能送到塔頂", () => {
    expect(autoplay(new MonkSession("fixed")).outcome).toBe("summit");
    const far = new MonkSession("fixed");
    far.autoRoute = "far";
    expect(autoplay(far).outcome).toBe("summit");
    for (const seed of [1, 77, 2024, 999_999]) expect(autoplay(new MonkSession("random", seed)).outcome, String(seed)).toBe("summit");
  });
  it("routeLine 把轉折點連成平滑的線，頭尾不變", () => {
    const points = routeLine([
      { x: 0, z: 0 },
      { x: 2, z: 0 },
      { x: 2, z: 2 },
    ]);
    expect(points[0]).toEqual({ x: 0, z: 0 });
    expect(points[points.length - 1]).toEqual({ x: 2, z: 2 });
  });
});

describe("湯漬與溫度事件", () => {
  it("溫度掉到 50℃ 以下時發一次 cold 事件（只在走路時）", () => {
    const session = atDraw(new MonkSession("fixed"));
    for (let i = 0; i < 1000; i++) session.update(100);
    expect(session.temperature).toBe(80);
    let cold = 0;
    session.walkTicks = 60 * 49;
    session.setLine(line(session.layout));
    session.depart();
    for (let i = 0; i < 30; i++) for (const e of session.update(100)) if (e.type === "cold") cold++;
    expect(session.temperature).toBeLessThan(TEMP.cold);
    expect(cold).toBe(1);
  });
  it("一直灑的時候湯漬每隔 0.45 單位一灘，一層最多 24 灘", () => {
    const sim: FloorSim = simOf(dry, straight(dry.start, { x: 4.4, z: 4 }));
    for (let i = 0; i < 400 && !sim.done; i++) {
      sim.lat = 0.6;
      stepFloor(sim);
    }
    expect(sim.decals.length).toBeGreaterThan(3);
    expect(sim.decals.length).toBeLessThanOrEqual(DECAL.maxPerFloor);
    for (let i = 1; i < sim.decals.length; i++) expect(Math.hypot(sim.decals[i]!.x - sim.decals[i - 1]!.x, sim.decals[i]!.z - sim.decals[i - 1]!.z)).toBeGreaterThanOrEqual(DECAL.spacing - 1e-9);
  });
});
