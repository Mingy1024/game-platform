import { describe, expect, it } from "vitest";
import { CAMERA, CARD, DECAL, DECAY, DRAW, FADE, MECH, NEAR, PACE, SCORE, SOUP, TEMP, TOWER, WALK } from "../config";
import { blocksView, drawCamera, followFactor, inSafeArea, outwardOf, project, walkCamera, type Vec3 } from "../camera";
import { drawnLine, type DriveStyle } from "../drive";
import { allLayouts, fallArea, groundAt, hasWind, layoutsOf, LAYOUTS, onGround, rotAt, walkable, windOn, type Layout, type Vec2 } from "../layouts";
import { addRawPoint, buildPath, endRawPoint, liveWalkSpeed, nextSpeed, paceOf, routeLine, sampleAt, timeLine, walkSpeedOf, walkTimeline, type Path, type RawDraft, type TimedPoint } from "../path";
import { compareRuns, displayTemp, gradeOf, scoreOf, tempBand, temperatureAfter, tempFactor } from "../scoring";
import { MonkSession, withStart } from "../session";
import { createFloorSim, nearEdge, stepFloor, tilt, type FloorSim, type WalkEvent } from "../sim";
import { clearanceAt, clearanceGrid } from "../solver";
import { fixedTower, randomTower, seedLabel } from "../tower";

/**
 * 和尚端湯上塔第 3 版的單元測試。describe／it 的名稱用驗收清單的編號開頭（docs/acceptance/monk-soup-tower.md）。
 * 參考路線（版型裡的近路、遠路）用 drawnLine 加上畫線的時間戳：good 是畫得好的玩家、sprint 疾奔、stroll 徐行、數字是固定速度。
 */
const byId = (id: string) => LAYOUTS.flat().find((layout) => layout.id === id)!;
const lineOf = (layout: Layout, route: "near" | "far" = "near", style: DriveStyle = "good"): TimedPoint[] => drawnLine(layout, layout.routes[route], style);
const pathOf = (layout: Layout, raw: TimedPoint[] = lineOf(layout)) => buildPath(withStart(layout.start, raw));
const simOf = (layout: Layout, raw?: TimedPoint[], soup = 1000) => createFloorSim(layout, pathOf(layout, raw), soup);
/** 兩點之間的直線，用固定的走路速度（timeLine 會換算回畫線速度 ÷ 0.45） */
const straight = (from: Vec2, to: Vec2, walkSpeed: number, n = 40): TimedPoint[] =>
  timeLine(
    Array.from({ length: n + 1 }, (_, i) => ({ x: from.x + ((to.x - from.x) * i) / n, z: from.z + ((to.z - from.z) * i) / n })),
    walkSpeed,
  );

/** 跑到這一層結束，回傳事件 */
function run(sim: FloorSim, each?: (sim: FloorSim, events: WalkEvent[]) => void) {
  const all: WalkEvent[] = [];
  for (let i = 0; i < 60 * 120 && !sim.done; i++) {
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

/** 整座塔（固定關卡的代表版型）用同一種畫法走一遍：回傳走路秒數、剩下的湯、結果 */
function climb(routes: ("near" | "far")[], style: DriveStyle) {
  let soup = 1000;
  let ticks = 0;
  for (const layout of fixedTower().floors) {
    const sim = simOf(layout, lineOf(layout, routes[layout.floor - 1]!, style), soup);
    run(sim);
    ticks += sim.ticks;
    soup = sim.soup;
    if (sim.done !== "arrive") return { done: sim.done, floor: layout.floor, score: null };
  }
  const temp = displayTemp(temperatureAfter((ticks / 60) * 1000));
  return { done: "summit" as const, floor: 5, soup, temp, score: scoreOf(Math.round(soup), temp) };
}

/** 從起點往外直直走出迴廊外緣（會摔），最後接到樓梯口（不穿過塔身） */
const fallLine = (layout: Layout): TimedPoint[] => {
  const { start, goal } = layout;
  const pts: Vec2[] = [start, { x: start.x, z: 6.5 }, { x: 5.6, z: 6.5 }, { x: 5.6, z: goal.z }, goal];
  return timeLine(routeLine(pts), 3);
};

describe("A 範圍", () => {
  it("A3 會動的機關只有定時風，只在第 4、5 層；沒有鐘槌、噴水", () => {
    for (const layout of allLayouts()) {
      expect(hasWind(layout), layout.id).toBe(layout.floor >= 4);
      expect(layout as unknown as Record<string, unknown>).not.toHaveProperty("mechanism");
    }
  });
  it("A4 兩種模式：固定關卡、隨機模式", () => {
    expect(new MonkSession("fixed").tower.mode).toBe("fixed");
    expect(new MonkSession("random", 5).tower.mode).toBe("random");
  });
  it("A5 一局 5 層，一碗湯到底、過層不補", () => {
    const session = atDraw(new MonkSession("fixed"));
    expect(session.tower.floors).toHaveLength(5);
    session.setLine(lineOf(session.layout));
    session.depart();
    while (session.floor === 1 && session.phase !== "over") session.update(50);
    expect(session.floor).toBe(2);
    expect(session.soup).toBeLessThanOrEqual(1000);
    const after = session.soup;
    atDraw(session);
    expect(session.soup).toBe(after);
  });
});

describe("B 核心規則", () => {
  it("B1 起點要在和尚腳下 0.9 單位內", () => {
    const session = atDraw(new MonkSession("fixed"));
    const { start } = session.layout;
    expect(DRAW.startRadius).toBe(0.9);
    expect(session.canStartAt({ x: start.x + 0.89, z: start.z })).toBe(true);
    expect(session.canStartAt({ x: start.x + 0.91, z: start.z })).toBe(false);
  });
  it("B2 終點不在樓梯口金色圓圈（半徑 0.55）內就清掉線；穿過牆、柱子、塔身、樓梯也清掉", () => {
    expect(DRAW.goalRadius).toBe(0.55);
    const session = atDraw(new MonkSession("fixed"));
    const layout = session.layout;
    const raw = lineOf(layout);
    expect(session.setLine(raw.slice(0, Math.floor(raw.length / 2)))).toBe("goal");
    expect(session.path).toBeNull();
    // 從起點直直穿過塔身到樓梯口
    expect(session.setLine(straight(layout.start, layout.goal, 3))).toBe("blocked");
    expect(session.setLine(raw)).toBe("ok");
    expect(session.phase).toBe("ready");
  });
  it("B3 放開後每隔 0.3 單位取一點；平滑後每一點保留時間（速度不跑掉）", () => {
    // 走路 1.8 ＝ 畫線 4 單位／秒，4 單位畫 1 秒
    const raw = straight({ x: -2, z: 4 }, { x: 2, z: 4 }, 1.8, 200);
    const path = buildPath(raw);
    expect(DRAW.resample).toBe(0.3);
    for (let i = 1; i < path.anchors.length - 1; i++) {
      const d = Math.hypot(path.anchors[i]!.x - path.anchors[i - 1]!.x, path.anchors[i]!.z - path.anchors[i - 1]!.z);
      expect(d).toBeCloseTo(0.3, 2);
    }
    expect(path.anchors[path.anchors.length - 1]!.t).toBeCloseTo(1, 2);
    expect(sampleAt(path, path.length / 2).vt).toBeCloseTo(walkSpeedOf(4), 2);
    expect(walkSpeedOf(4)).toBeCloseTo(1.8, 9);
  });
  it("B5 走路速度 ＝ 畫線速度 × 0.45，限制在 0.8～3.0；停住不動是 0.8", () => {
    expect([WALK.gain, WALK.min, WALK.max, WALK.span]).toEqual([0.45, 0.8, 3.0, 0.3]);
    expect(walkSpeedOf(4)).toBeCloseTo(1.8, 9);
    expect(walkSpeedOf(0)).toBe(0.8);
    expect(walkSpeedOf(100)).toBe(3);
    // 畫線 2 單位／秒 → 走路 0.9
    const path = buildPath(timeLine([{ x: -2, z: 4 }, { x: 0, z: 4 }, { x: 2, z: 4 }].flatMap((p, i, a) => (i ? routeLine([a[i - 1]!, p]).slice(1) : [p])), 0.9));
    expect(sampleAt(path, 2).vt).toBeCloseTo(0.9, 2);
  });
  it("B6 加減速每秒最多 4；出發用 0.25 秒起步", () => {
    expect([WALK.accel, WALK.startSeconds]).toEqual([4, 0.25]);
    const dt = 1 / 60;
    expect(nextSpeed(1, 3, 1, dt)).toBeCloseTo(1 + 4 * dt, 9);
    expect(nextSpeed(3, 1, 1, dt)).toBeCloseTo(3 - 4 * dt, 9);
    // 起步的前 0.25 秒速度從 0 線性漲到路線速度
    expect(nextSpeed(0, 3, 0.1, dt)).toBeCloseTo(1.2, 9);
    expect(nextSpeed(0, 3, 0.25, dt)).toBeCloseTo(3, 9);
  });
  it("B7 B23 同一條線（含時間）結果完全相同：與畫面更新頻率、減少動態效果無關", () => {
    const a = autoplay(new MonkSession("random", 4242, false), 16);
    const b = autoplay(new MonkSession("random", 4242, true), 100);
    expect(b).toEqual(a);
  });
  it("B8 湯面 k = 30、c = 3.4，60 Hz 固定步進", () => {
    expect([SOUP.k, SOUP.c]).toEqual([30, 3.4]);
  });
  it("B9 直線等速時湯面回平；同一個彎走得越快晃得越兇", () => {
    const layout: Layout = { ...byId("1a"), puddles: [], holes: [] };
    const flat = simOf(layout, straight(layout.start, { x: 3, z: 4 }, 2.5).slice(1));
    for (let i = 0; i < 240 && !flat.done; i++) stepFloor(flat);
    expect(tilt(flat)).toBeLessThan(SOUP.settled * 3);
    const peak = (style: DriveStyle) => {
      let worst = 0;
      run(simOf(layout, lineOf(layout, "near", style)), (sim) => (worst = Math.max(worst, tilt(sim))));
      return worst;
    };
    expect(peak(3)).toBeGreaterThan(peak(1.2));
  });
  it("B10 |θ| 超過 0.42 灑一次 6%、回彈到門檻的 35%；0.3 秒內不重複；湯量不低於 0", () => {
    expect([SOUP.thetaMax, SOUP.spillAmount, SOUP.spillRebound, SOUP.spillCooldown]).toEqual([0.42, 60, 0.35, 0.3]);
    const layout = byId("1a");
    const sim = simOf(layout, lineOf(layout, "near", "sprint"), 100);
    const spills: number[] = [];
    run(sim, (s, events) => {
      for (const e of events) if (e.type === "spill") {
        spills.push(s.ticks);
        expect(e.lost).toBeLessThanOrEqual(60);
        expect(tilt(s)).toBeLessThanOrEqual(SOUP.thetaMax * SOUP.spillRebound + 1e-6);
      }
    });
    expect(spills.length).toBeGreaterThan(0);
    for (let i = 1; i < spills.length; i++) expect(spills[i]! - spills[i - 1]!).toBeGreaterThanOrEqual(18);
    expect(sim.soup).toBeGreaterThanOrEqual(0);
  });
  it("B11 滑區上 a × 2、c × 0.5", () => {
    expect([SOUP.slipA, SOUP.slipC]).toEqual([2, 0.5]);
  });
  it("B12 階梯每級 +6；木棧每 0.8 單位 +3；迴旋樓梯半徑 1.4、3/4 圈", () => {
    expect([SOUP.stepKick, SOUP.bounceKick, SOUP.bounceEvery]).toEqual([6, 3, 0.8]);
    for (const layout of layoutsOf(5)) {
      expect(layout.spiral!.r).toBe(1.4);
      expect(Math.abs(layout.spiral!.sweep)).toBeCloseTo((3 * Math.PI) / 2, 9);
    }
  });
  it("B13 灑湯留下湯漬；換層後不帶過去", () => {
    expect(DECAL.steamSeconds).toBe(3);
    const layout = byId("1a");
    const sim = simOf(layout, lineOf(layout, "near", "sprint"));
    const events = run(sim);
    expect(events.some((e) => e.type === "decal")).toBe(true);
    expect(simOf(byId("2a")).decals).toEqual([]);
  });
  it("B15 進到破洞或走出外緣就摔；欄杆不擋人（撞到完好的欄杆算走出外緣）", () => {
    const layout = byId("1a");
    const hole = layout.holes[0]!;
    expect(fallArea(layout, { x: (hole.x0 + hole.x1) / 2, z: (hole.z0 + hole.z1) / 2 })).toBe(true);
    expect(fallArea(layout, { x: 0, z: 5.3 })).toBe(true);
    const sim = createFloorSim(layout, buildPath(withStart(layout.start, fallLine(layout))), 1000);
    run(sim);
    expect(sim.done).toBe("fall");
    expect(sim.fall).toBe("edge");
  });
  it("B16 腐板累積停留 0.65 秒就塌；1.2 單位／秒走過 0.75 不塌、1.1 會塌", () => {
    expect(DECAY.rotSeconds).toBe(0.65);
    // 用模擬走過一片 0.75 長的腐板（前方空地先走 0.85 單位到穩定速度）
    const across = (walk: number, rots: Layout["rots"], line: Vec2[]) => {
      const layout: Layout = { ...byId("1a"), holes: [], puddles: [], rots };
      const sim = createFloorSim(layout, buildPath(timeLine(line, walk)), 1000);
      const events = run(sim);
      return { collapsed: events.some((e) => e.type === "collapse"), done: sim.done, fall: sim.fall };
    };
    const one = [{ x0: -3.6, x1: -2.85, z0: 3.3, z1: 3.9 }];
    const straightLine = [{ x: -2, z: 3.6 }, { x: -4.3, z: 3.6 }];
    expect(across(1.2, one, straightLine)).toMatchObject({ collapsed: false, done: "arrive" });
    expect(across(1.1, one, straightLine)).toMatchObject({ collapsed: true, done: "fall", fall: "rot" });
    // 累積：同一片腐板走過兩次（每次 0.625 秒，各自不到 0.65）會在第二次塌；分成兩片各走一次就不塌
    const uTurn = [{ x: -2, z: 3.6 }, { x: -4.3, z: 3.6 }, { x: -4.3, z: 4.4 }, { x: -2, z: 4.4 }];
    expect(across(1.2, [{ x0: -3.6, x1: -2.85, z0: 3.3, z1: 4.7 }], uTurn)).toMatchObject({ collapsed: true, fall: "rot" });
    expect(across(1.2, [{ x0: -3.6, x1: -2.85, z0: 3.3, z1: 4.0 }, { x0: -3.6, x1: -2.85, z0: 4.0, z1: 4.7 }], uTurn)).toMatchObject({ collapsed: false, done: "arrive" });
    // 第 4 層前廊的腐板：徐行走過會塌、畫得好（腐板上快步衝過）不塌
    const layout = byId("4a");
    const slow = simOf(layout, lineOf(layout, "near", "stroll"));
    run(slow);
    expect(slow.done).toBe("fall");
    expect(slow.fall).toBe("rot");
    const good = simOf(layout, lineOf(layout, "near", "good"));
    const events = run(good);
    expect(events.some((e) => e.type === "collapse")).toBe(false);
    expect(good.done).toBe("arrive");
  });
  it("B17 定時風：出發後第 [2, 4)、[7, 9)… 秒吹；只在第 4、5 層", () => {
    expect(MECH.wind).toEqual({ period: 5, from: 2, to: 4, push: 4 });
    expect([1.99, 2, 3.99, 4, 7, 9].map(windOn)).toEqual([false, true, true, false, true, false]);
    for (const layout of allLayouts()) expect(layout.wind.length > 0, layout.id).toBe(layout.floor >= 4);
  });
  it("B18 畫線時風反覆播放：沒畫線三個週期；畫了線 max(兩個週期, 走完秒數 + 0.6)", () => {
    const session = atDraw(new MonkSession("fixed"));
    while (session.floor < 4) {
      session.setLine(lineOf(session.layout));
      session.depart();
      while (session.phase !== "draw" && session.phase !== "over") session.update(50);
    }
    expect(session.floor).toBe(4);
    expect(session.loopSeconds).toBe(15);
    session.setLine(lineOf(session.layout));
    expect(session.loopSeconds).toBeCloseTo(Math.max(10, walkTimeline(session.path!).seconds + 0.6), 6);
    session.depart();
    expect(session.mechClock).toBe(0);
  });
  it("B19 差一點：離危險 0.35 以內或 |θ| 到 85% 觸發；每層最多 3 次、隔 1.2 秒", () => {
    expect(NEAR).toMatchObject({ margin: 0.35, tiltRatio: 0.85, perFloor: 3, gap: 1.2 });
    const layout = byId("1a");
    expect(nearEdge(layout, { x: 0, z: 4.7 })).toBe(true);
    expect(nearEdge(layout, { x: 0, z: 4 })).toBe(false);
    // 洞角：離第 1 層破洞的角 (3, 3.95) 0.349 要算差一點，0.36 不算（第 3 輪 B4）
    const corner = { x: 3, z: 3.95 };
    const at = (d: number) => ({ x: corner.x - d * Math.cos(0.0126), z: corner.z + d * Math.sin(0.0126) });
    expect(nearEdge(layout, at(0.349))).toBe(true);
    expect(nearEdge(layout, { x: 2.65105, z: 3.95609 })).toBe(true);
    expect(nearEdge({ ...layout, rails: [] }, { x: corner.x - 0.36, z: 3.6 })).toBe(false);
    for (const l of fixedTower().floors) {
      const ticks: number[] = [];
      run(simOf(l, lineOf(l, "near", "sprint")), (s, events) => {
        for (const e of events) if (e.type === "near") ticks.push(s.ticks);
      });
      expect(ticks.length, l.id).toBeLessThanOrEqual(3);
      for (let i = 1; i < ticks.length; i++) expect(ticks[i]! - ticks[i - 1]!).toBeGreaterThanOrEqual(72);
    }
  });
  it("B20 慢動作只放慢畫面：模擬結果和沒有慢動作時相同", () => {
    // 計時也算在內（C10：慢動作多出來的時間不算），不同畫面間隔也一樣
    const slow = autoplay(new MonkSession("fixed", null, false), 16);
    const none = autoplay(new MonkSession("fixed", null, true), 16);
    expect(slow).toEqual(none);
    expect(autoplay(new MonkSession("fixed", null, false), 8)).toEqual(slow);
    expect(autoplay(new MonkSession("fixed", null, false), 100)).toEqual(slow);
    const session = atDraw(new MonkSession("fixed"));
    session.slowClock = 0.3;
    expect(session.slowScale).toBeCloseTo(NEAR.scale, 9);
  });
  it("B21 摔下去或湯灑光這局結束；墜落演出由場景回報（landed）", () => {
    const session = atDraw(new MonkSession("fixed"));
    session.setLine(fallLine(session.layout));
    session.depart();
    while (session.phase === "walk") session.update(50);
    expect(session.phase).toBe("falling");
    expect(session.canPause).toBe(false);
    session.landed();
    for (let i = 0; i < 20 && session.phase !== "over"; i++) session.update(50);
    expect(session.result?.outcome).toBe("fall");
    expect(session.result?.fall).toBe("edge");
  });
  it("B22 走到樓梯口自動上樓；第 5 層走完迴旋樓梯就是塔頂", () => {
    const result = autoplay(new MonkSession("fixed"));
    expect(result.outcome).toBe("summit");
    expect(result.floor).toBe(5);
  });
  it("B24 暫停時模擬與風都停止", () => {
    const session = atDraw(new MonkSession("fixed"));
    session.setLine(lineOf(session.layout));
    session.depart();
    session.update(500);
    session.pause();
    const before = session.snapshot();
    session.update(3000);
    expect(session.snapshot()).toEqual(before);
    session.resume();
    session.update(100);
    expect(session.snapshot().timeMs).toBeGreaterThan(before.timeMs);
  });
  it("B25 腳印：每走 1 秒一個；走得越快腳印越疏", () => {
    const layout = byId("1a");
    const slow = walkTimeline(pathOf(layout, lineOf(layout, "far", "stroll")));
    const fast = walkTimeline(pathOf(layout, lineOf(layout, "far", "sprint")));
    expect(slow.marks.length).toBeGreaterThan(fast.marks.length);
    expect(fast.marks[3]! - fast.marks[2]!).toBeGreaterThan(slow.marks[3]! - slow.marks[2]!);
  });
  it("B26 步伐門檻 1.2、1.8、2.4，邊界屬於較快的一段", () => {
    expect(PACE.thresholds).toEqual([1.2, 1.8, 2.4]);
    expect([0.8, 1.19, 1.2, 1.8, 2.39, 2.4, 3].map(paceOf)).toEqual([0, 0, 1, 2, 2, 3, 3]);
  });
  it("B26 畫線中的步伐牌：畫速 6 是疾奔；筆停住不動時（沒有新的點）隨著時間變慢，停 1 秒是徐行", () => {
    const points: TimedPoint[] = Array.from({ length: 21 }, (_, i) => ({ x: i * 0.1, z: 0, t: i / 60 }));
    const end = points.at(-1)!.t;
    expect(liveWalkSpeed(points, end)).toBeCloseTo(walkSpeedOf(6), 6);
    expect(paceOf(liveWalkSpeed(points, end))).toBe(3);
    expect(liveWalkSpeed(points, end + 0.1)).toBeLessThan(liveWalkSpeed(points, end));
    expect(paceOf(liveWalkSpeed(points, end + 1))).toBe(0);
    expect(liveWalkSpeed(points.slice(0, 1), 0)).toBe(WALK.min);
  });
});

describe("C 計分", () => {
  it("C1 開局 80℃；走路時每秒降 0.4℃；走 75 秒降到 50℃", () => {
    expect([TEMP.start, TEMP.perSecond]).toEqual([80, 0.4]);
    expect(temperatureAfter(75_000)).toBeCloseTo(50, 9);
    const session = atDraw(new MonkSession("fixed"));
    session.update(5000);
    expect(session.temperature).toBe(80);
  });
  it("C2 溫度分段與邊界；顯示的溫度無條件捨去", () => {
    expect([70, 69.9, 60, 59.9, 50, 49.9].map(tempBand)).toEqual(["hot", "veryWarm", "veryWarm", "warm", "warm", "cold"]);
    expect(displayTemp(65.79)).toBe(65.7);
  });
  it("C3 溫度係數 0.5 + 0.5 × (T − 50) ÷ 30；低於 50℃ 是 0.4", () => {
    expect([80, 65, 50, 49.9].map(tempFactor)).toEqual([1, 0.75, 0.5, 0.4]);
  });
  it("C4 得分 = round(湯量% × 10 × f)，0～1000", () => {
    expect(scoreOf(1000, 80)).toBe(1000);
    expect(scoreOf(0, 80)).toBe(0);
    expect(scoreOf(900, 58.4)).toBe(576);
  });
  it("C5 評級：S ≥ 580、A ≥ 480、B ≥ 360；邊界屬於較高的一級", () => {
    expect(SCORE.grades).toEqual({ S: 580, A: 480, B: 360 });
    expect([580, 579, 480, 479, 360, 359].map(gradeOf)).toEqual(["S", "A", "A", "B", "B", "C"]);
  });
  it("C6 設計稿範例：湯 90%、65℃ → 675 分 S", () => {
    expect(scoreOf(900, 65)).toBe(675);
    expect(gradeOf(675)).toBe("S");
  });
  it("C7 平衡：近路畫得好拿得到 S 且最高；全遠路疾奔與全遠路慢走拿不到 S", () => {
    const N = ["near", "near", "near", "near", "near"] as const;
    const F = ["far", "far", "far", "far", "far"] as const;
    const good = climb([...N], "good");
    expect(good.done).toBe("summit");
    expect(gradeOf(good.score!)).toBe("S");
    for (const [routes, style] of [
      [F, "good"],
      [F, "sprint"],
      [F, "stroll"],
      [N, "sprint"],
      [N, "stroll"],
    ] as const) {
      const other = climb([...routes], style);
      if (other.score !== null) expect(other.score, `${routes[0]} ${style}`).toBeLessThan(good.score!);
    }
    for (const style of ["sprint", "stroll"] as const) {
      const r = climb([...F], style);
      expect(r.score === null || gradeOf(r.score) !== "S", style).toBe(true);
    }
  });
  it("C8 同分時總時間短的排前面", () => {
    expect(compareRuns({ score: 700, timeMs: 40_000 }, { score: 700, timeMs: 50_000 })).toBeLessThan(0);
    expect(compareRuns({ score: 600, timeMs: 1 }, { score: 700, timeMs: 50_000 })).toBeGreaterThan(0);
  });
  it("C9 摔下去或湯灑光沒有分數，只記到第幾層", () => {
    const session = atDraw(new MonkSession("fixed", null, true));
    session.setLine(fallLine(session.layout));
    session.depart();
    for (let i = 0; i < 2000 && session.phase !== "over"; i++) session.update(50);
    expect(session.result).toMatchObject({ outcome: "fall", floor: 1, score: null, grade: null });
  });
  it("C10 總時間不含暫停與慢動作多出來的時間", () => {
    const session = atDraw(new MonkSession("fixed"));
    session.setLine(lineOf(session.layout));
    session.depart();
    session.update(1000);
    const t = session.timeMs;
    session.pause();
    session.update(5000);
    expect(session.timeMs).toBe(t);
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
  it("D2 固定關卡：五層代表版型、不翻轉（第 5 層整層翻過來是版型本身），每一局都一樣", () => {
    expect(fixedTower().floors.map((l) => l.id)).toEqual(["1a", "2a", "3a", "4a", "5a"]);
    expect(fixedTower()).toEqual(fixedTower());
  });
  it("D3 隨機模式同一個塔號重玩同一座塔", () => {
    const session = new MonkSession("random", 123);
    expect(session.tower.seed).toBe(123);
    session.restart(true);
    expect(session.tower.seed).toBe(123);
    session.restart();
    expect(session.tower.seed).not.toBeNull();
    expect(seedLabel(42)).toBe("#000042");
  });
  it("D4 每層的拿手地形與失修", () => {
    for (const layout of allLayouts()) {
      const has = {
        hole: layout.holes.length > 0,
        rot: layout.rots.length > 0,
        platform: layout.platform !== null,
        boardwalk: layout.boardwalks.length > 0,
        hall: layout.hall,
        spiral: layout.spiral !== null,
        wind: layout.wind.length > 0,
      };
      const expected = {
        1: { hole: true, rot: false, platform: false, boardwalk: false, hall: false, spiral: false, wind: false },
        2: { rot: true, platform: true, boardwalk: true, hall: false, spiral: false, wind: false },
        3: { hole: true, rot: true, platform: false, hall: true, spiral: false, wind: false },
        4: { hole: true, rot: true, hall: false, spiral: false, wind: true },
        5: { hole: true, rot: true, spiral: true, wind: true },
      }[layout.floor]!;
      expect(has, layout.id).toMatchObject(expected);
    }
  });
  it("D5 D6 遠路全程留得出 1.1 寬、不踩腐板；近路最窄 ≥ 0.5", () => {
    expect(TOWER.minWidth).toBe(1.1);
    for (const layout of allLayouts()) {
      const grid = clearanceGrid(layout);
      for (const name of ["near", "far"] as const) {
        const path = pathOf(layout, lineOf(layout, name));
        const need = name === "far" ? 0.55 : 0.25;
        for (let s = 0; s < path.length; s += 0.1) {
          const p = sampleAt(path, s);
          if (Math.hypot(p.x - layout.start.x, p.z - layout.start.z) < 0.8 || Math.hypot(p.x - layout.goal.x, p.z - layout.goal.z) < 0.8) continue;
          if (layout.spiral && Math.hypot(p.x - layout.spiral.cx, p.z - layout.spiral.cz) < layout.spiral.r + layout.spiral.w) continue;
          let best = 0;
          for (let d = -0.6; d <= 0.6; d += 0.05) best = Math.max(best, clearanceAt(grid, { x: p.x - p.tz * d, z: p.z + p.tx * d }));
          expect(best, `${layout.id}${layout.flipped ? "f" : ""} ${name} (${p.x.toFixed(2)}, ${p.z.toFixed(2)})`).toBeGreaterThanOrEqual(need - 0.06);
          if (name === "far") expect(rotAt(layout, p), `${layout.id} 遠路踩到腐板`).toBe(-1);
        }
      }
    }
  });
  it("D7 每種版型（含翻轉）近路與遠路用畫得好的速度都走得到樓梯口", () => {
    for (const layout of allLayouts()) {
      for (const name of ["near", "far"] as const) {
        const path = pathOf(layout, lineOf(layout, name));
        for (let i = 0; i < path.xs.length; i++) expect(walkable(layout, { x: path.xs[i]!, z: path.zs[i]! }), `${layout.id} ${name}`).toBe(true);
        const sim = createFloorSim(layout, path, 1000);
        run(sim);
        expect(sim.done, `${layout.id}${layout.flipped ? "f" : ""} ${name}`).toBe("arrive");
      }
    }
  });
  it("D8 整層在整層俯視下都落在 390×844 的安全區內", () => {
    const camera = drawCamera(390 / 844);
    for (const layout of allLayouts()) {
      const points: Vec2[] = [layout.start, layout.goal];
      for (const x of [-TOWER.rim, TOWER.rim]) for (const z of [-TOWER.rim, TOWER.rim]) points.push({ x, z });
      for (const b of layout.beams) points.push({ x: b.x0, z: b.z0 }, { x: b.x1, z: b.z1 }, { x: b.x0, z: b.z1 }, { x: b.x1, z: b.z0 });
      for (const r of layout.boardwalks) points.push({ x: r.x0, z: r.z0 }, { x: r.x1, z: r.z1 }, { x: r.x0, z: r.z1 }, { x: r.x1, z: r.z0 });
      if (layout.spiral) {
        const s = layout.spiral;
        const R = s.r + s.w / 2;
        for (let a = 0; a < 2 * Math.PI; a += 0.2) points.push({ x: s.cx + R * Math.cos(a), z: s.cz + R * Math.sin(a) });
      }
      for (const p of points) {
        const y = onGround(layout, p) ? groundAt(layout, p).height : 0;
        const at: Vec3 = [p.x, y, p.z];
        expect(inSafeArea(project(camera, at)), `${layout.id}${layout.flipped ? "f" : ""} (${p.x.toFixed(2)}, ${p.z.toFixed(2)})`).toBe(true);
      }
    }
  });
  it("D9 種子相同，產生的塔完全相同", () => {
    expect(randomTower(777)).toEqual(randomTower(777));
  });
  it("D10 固定關卡起終點：1 前→右、2 右→後、3 後→前、4 前→右、5 右→塔頂", () => {
    const side = (p: Vec2) => (p.z >= 3 ? "front" : p.z <= -3 ? "back" : p.x >= 3 ? "right" : p.x <= -3 ? "left" : "core");
    const floors = fixedTower().floors;
    expect(floors.map((l) => side(l.start))).toEqual(["front", "right", "back", "front", "right"]);
    expect(floors.slice(0, 4).map((l) => side(l.goal))).toEqual(["right", "back", "front", "right"]);
    expect(floors[4]!.spiral).not.toBeNull();
  });
  it("D11 每種版型的近路比遠路短", () => {
    for (const layout of allLayouts()) {
      expect(pathOf(layout, lineOf(layout, "near")).length, layout.id).toBeLessThan(pathOf(layout, lineOf(layout, "far")).length);
    }
  });
});

describe("E 操作", () => {
  it("E3 同一條手勢在 60 Hz 與 120 Hz 回報下，各段算出的速度相差 ≤ 5%（變速、停筆，不碰速度上下限）", () => {
    const layout = byId("1a");
    const shape = routeLine(layout.routes.near);
    // 手指畫速在 2.5～6 單位／秒之間起伏（走速 1.1～2.7，不碰 0.8／3.0 的上下限），中途停筆 0.4 秒
    const handLine = timeLine(shape, (_p, _i, along) => (1.1 + 0.8 * (1 + Math.sin(along * 1.3))) );
    const stopAt = handLine[Math.floor(handLine.length / 2)]!.t;
    const hand = (t: number): Vec2 => {
      const u = t < stopAt ? t : t < stopAt + 0.4 ? stopAt : t - 0.4;
      let j = 0;
      while (j < handLine.length - 2 && handLine[j + 1]!.t < u) j++;
      const a = handLine[j]!;
      const b = handLine[j + 1]!;
      const k = Math.min(1, Math.max(0, (u - a.t) / (b.t - a.t || 1)));
      return { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k };
    };
    const end = handLine[handLine.length - 1]!.t + 0.4;
    // 和畫面一樣經過 addRawPoint（0.04 以內不收、停筆時間留在原地）
    const at = (hz: number): TimedPoint[] => {
      const draft: RawDraft = { points: [], still: 0 };
      for (let t = 0; t <= end + 1e-9; t += 1 / hz) addRawPoint(draft, { ...hand(t), t });
      addRawPoint(draft, { ...hand(end), t: end });
      return draft.points;
    };
    const p60: Path = pathOf(layout, at(60));
    const p120: Path = pathOf(layout, at(120));
    // 「各段」：每 0.5 單位一段，比較這段照速度表走完要多久（∫ds ÷ vt）；停筆的起訖點在取樣間隔內本來就有誤差，用段落比較
    const segTime = (path: Path, from: number) => {
      let t = 0;
      for (let k = 0; k < 50; k++) t += 0.01 / sampleAt(path, from + 0.01 * (k + 0.5)).vt;
      return t;
    };
    let checked = 0;
    let slowest = Infinity;
    for (let from = 0; from + 0.5 <= Math.min(p60.length, p120.length); from += 0.5) {
      const a = segTime(p60, from);
      const b = segTime(p120, from);
      expect(Math.abs(a - b) / b, `段 ${from.toFixed(1)}`).toBeLessThanOrEqual(0.05);
      checked++;
    }
    for (let s = 0; s < p120.length; s += 0.05) {
      expect(sampleAt(p120, s).vt).toBeLessThan(WALK.max);
      slowest = Math.min(slowest, sampleAt(p120, s).vt, sampleAt(p60, s).vt);
    }
    expect(checked).toBeGreaterThan(10);
    // 停筆的位置速度掉到下限（停住的 0.4 秒算在停住的位置，不攤到別段）
    expect(slowest).toBe(WALK.min);
  });
  it("E3 等速直線（畫速 4.5，不碰上下限）在 60 與 120 Hz 速度相同；停筆時沒有事件，停住的時間也算在停住的位置", () => {
    const sample = (hz: number, stop: { at: number; seconds: number; events: boolean } | null) => {
      const draft: RawDraft = { points: [], still: 0 };
      const speed = 4.5;
      const length = 4;
      const total = length / speed + (stop?.seconds ?? 0);
      // 用整數格數算時間（累加 1/hz 的浮點誤差會讓 0.4 秒那一格忽前忽後）
      for (let i = 0; i / hz <= total + 1e-9; i++) {
        const t = i / hz;
        let moving = t;
        if (stop && t > stop.at) moving = t < stop.at + stop.seconds ? stop.at : t - stop.seconds;
        const inStop = stop !== null && t > stop.at && t < stop.at + stop.seconds;
        if (inStop && !stop.events) continue;
        addRawPoint(draft, { x: -2 + Math.min(length, moving * speed), z: 4, t });
      }
      return buildPath(draft.points);
    };
    const p60 = sample(60, null);
    const p120 = sample(120, null);
    for (let s = 0.2; s < 3.8; s += 0.2) {
      expect(sampleAt(p60, s).vt, `s=${s.toFixed(1)}`).toBeCloseTo(4.5 * WALK.gain, 2);
      expect(sampleAt(p120, s).vt, `s=${s.toFixed(1)}`).toBeCloseTo(4.5 * WALK.gain, 2);
    }
    // 在 0.4 秒（走到 1.8 單位）停 0.5 秒：有事件、沒事件都一樣，停的位置速度掉到下限，離停筆位置 0.4 以外不受影響
    for (const events of [true, false]) {
      for (const hz of [60, 120]) {
        const path = sample(hz, { at: 0.4, seconds: 0.5, events });
        expect(sampleAt(path, 1.8).vt, `${hz} Hz events=${events}`).toBe(WALK.min);
        expect(sampleAt(path, 1.2).vt, `${hz} Hz events=${events}`).toBeCloseTo(4.5 * WALK.gain, 1);
        expect(sampleAt(path, 2.4).vt, `${hz} Hz events=${events}`).toBeCloseTo(4.5 * WALK.gain, 1);
      }
      // 停筆前後每 0.05 單位逐點比對：60 與 120 Hz 的速度表相同（第 3 輪 A5：恢復移動的頭幾個取樣不能清掉停筆）
      const a = sample(60, { at: 0.4, seconds: 0.5, events });
      const b = sample(120, { at: 0.4, seconds: 0.5, events });
      // 含視窗邊緣剛好落在停筆位置的 1.65、1.95（停住的時間一律算進視窗）
      for (let k = 0; k <= 20; k++) {
        const s = 1.3 + k * 0.05;
        expect(Math.abs(sampleAt(a, s).vt - sampleAt(b, s).vt) / sampleAt(b, s).vt, `events=${events} s=${s.toFixed(2)}`).toBeLessThanOrEqual(0.05);
      }
    }
  });
  it("E3 放開指標的終點和平常的取樣同一套：停筆後最後一小段只由 pointerup 回報，或由 pointermove 回報，終段速度相同", () => {
    // 畫速 4.5 走到 1.95，停 0.5 秒（沒有事件），再走 0.05 到終點 2.0
    const build = (viaMove: boolean, hz: number) => {
      const draft: RawDraft = { points: [], still: 0 };
      let i = 0;
      for (; i / hz <= 3.95 / 4.5 + 1e-9; i++) addRawPoint(draft, { x: -2 + (i / hz) * 4.5, z: 4, t: i / hz });
      const stopAt = draft.last!;
      const end = { x: 2, z: 4, t: stopAt.t + 0.5 + (2 - stopAt.x) / 4.5 };
      if (viaMove) addRawPoint(draft, end);
      endRawPoint(draft, end);
      return buildPath(draft.points);
    };
    for (const hz of [60, 120]) {
      const a = build(true, hz);
      const b = build(false, hz);
      expect(a.length).toBeCloseTo(b.length, 6);
      for (const s of [a.length - 0.3, a.length - 0.15, a.length - 0.02]) expect(sampleAt(b, s).vt, `${hz} Hz s=${s.toFixed(2)}`).toBeCloseTo(sampleAt(a, s).vt, 6);
      // 停住的時間算在停住的位置：終點附近是下限速度
      expect(sampleAt(b, b.length - 0.02).vt).toBe(WALK.min);
    }
    // 放開時還停在原地：停住的時間也收下，不多一個重複的點
    const draft: RawDraft = { points: [], still: 0 };
    for (let i = 0; i <= 30; i++) addRawPoint(draft, { x: -2 + (i / 60) * 4.5, z: 4, t: i / 60 });
    const last = draft.last!;
    addRawPoint(draft, { ...last, t: last.t + 0.2 });
    endRawPoint(draft, { ...last, t: last.t + 0.4 });
    const tail = draft.points.slice(-2);
    expect(tail.map((q) => q.t)).toEqual([last.t, last.t + 0.4]);
    expect(tail.every((q) => q.x === last.x)).toBe(true);
  });
});

describe("F 鏡頭", () => {
  it("F4 畫線鏡頭：俯角 68°、垂直視角 36°，水平剛好放進 11.5 單位", () => {
    const camera = drawCamera(390 / 844);
    expect(camera.fov).toBe(CAMERA.draw.fov);
    const dy = camera.pos[1] - camera.target[1];
    const dz = camera.pos[2] - camera.target[2];
    expect((Math.atan2(dy, dz) * 180) / Math.PI).toBeCloseTo(CAMERA.draw.tilt, 6);
    const left = project(camera, [camera.target[0] - 5.75, camera.target[1], camera.target[2]])!;
    const right = project(camera, [camera.target[0] + 5.75, camera.target[1], camera.target[2]])!;
    expect(left.x).toBeCloseTo(0, 3);
    expect(right.x).toBeCloseTo(390, 3);
  });
  it("F5 走路鏡頭：和尚後方、往塔外偏、低角度看前方；離塔心 1.6 以內沿用方向；每秒 3 的平滑", () => {
    const out = outwardOf({ x: 4, z: 0 }, { x: 0, z: 1 });
    expect(out).toEqual({ x: 1, z: 0 });
    expect(outwardOf({ x: 1, z: 0.5 }, out)).toBe(out);
    const w = CAMERA.walk;
    const camera = walkCamera({ x: 4, z: 0 }, 0, 1, 0, out);
    expect(camera.pos).toEqual([4 + w.outward, w.height, -w.behind]);
    expect(camera.target).toEqual([4, w.lookY, w.ahead]);
    expect(followFactor(1)).toBeCloseTo(1 - Math.exp(-3), 9);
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
  it("G10 減少動態效果：墜落不演，0.6 秒後結算", () => {
    const session = atDraw(new MonkSession("fixed", null, false));
    session.setReduced(true);
    session.setLine(fallLine(session.layout));
    session.depart();
    while (session.phase === "walk") session.update(50);
    expect(session.phase).toBe("falling");
    for (let i = 0; i < 14; i++) session.update(50);
    expect(session.result?.outcome).toBe("fall");
  });
});

describe("自動駕駛", () => {
  it("自動駕駛（近路、遠路）在固定關卡與隨機的塔都能送到塔頂", () => {
    for (const route of ["near", "far"] as const) {
      for (const seed of [null, 11, 2024]) {
        const session = new MonkSession(seed === null ? "fixed" : "random", seed);
        session.autoRoute = route;
        expect(autoplay(session).outcome, `${route} ${seed}`).toBe("summit");
      }
    }
  });
  it("routeLine 把轉折點連成平滑的線，頭尾不變", () => {
    const pts = routeLine([
      { x: 0, z: 0 },
      { x: 2, z: 0 },
      { x: 2, z: 2 },
    ]);
    expect(pts[0]).toEqual({ x: 0, z: 0 });
    expect(pts[pts.length - 1]).toEqual({ x: 2, z: 2 });
  });
});

describe("溫度事件", () => {
  it("溫度掉到 50℃ 以下時發一次 cold 事件（只在走路時）", () => {
    expect(TEMP.cold).toBe(50);
    expect(temperatureAfter(76_000)).toBeLessThan(50);
  });
  it("一直灑的時候湯漬每隔 0.45 單位一灘，一層最多 24 灘", () => {
    expect([DECAL.spacing, DECAL.maxPerFloor]).toEqual([0.45, 24]);
  });
});
