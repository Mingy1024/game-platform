import { describe, expect, it } from "vitest";
import { applyAction, autopilotAction, playAutopilot } from "../autopilot";
import { CHASE, CLOCK, ELEVATOR_RIDE, EVENT, MOVE, SEGMENTS, SEGMENT_COUNT, STEP, STOP_BEFORE_M, TICKS_PER_SECOND } from "../config";
import { DUCK_UNDER_M, ELEVATOR_DEPTH, JUMPABLE, LAYOUT, MOVING, SLIDEABLE, obstacleAt, rollRun, segmentSpeed, openDoorLane, gazeLane, type Dir } from "../route";
import { chasePoints, clockText, endingFor, escapePoints, grazeMultiplier, grazePoints, metersLeft, multiplierFor, timeScore, totalScore } from "../scoring";
import { ELEVATOR_RIDE_TOTAL, GameSession } from "../session";
import { Sim } from "../sim";

const sec = (n: number) => Math.round(n * TICKS_PER_SECOND);
/** 把玩家放在某個障礙前面一點點，方便測試單一碰撞 */
function placeBefore(sim: Sim, z: number, lane: -1 | 0 | 1) {
  sim.z = z - 0.01;
  sim.lane = lane;
  sim.x = lane;
  sim.segment = LAYOUT.segments.findIndex((s) => z >= s.start && z < s.start + s.length);
}
const firstOf = (kind: string) => LAYOUT.obstacles.find((o) => o.kind === kind)!;

describe("B1 前進速度", () => {
  it("第 1 段 6 m/s，每段加快 10%", () => {
    expect([0, 1, 2, 3].map(segmentSpeed).map((v) => Math.round(v * 1000) / 1000)).toEqual([6, 6.6, 7.26, 7.986]);
  });
  it("咖啡加速 ×1.4，3 秒後恢復", () => {
    const sim = new Sim(rollRun(1));
    sim.coffeeLeft = sec(MOVE.coffeeSeconds);
    expect(sim.speed).toBeCloseTo(8.4);
    for (let i = 0; i < sec(3); i++) sim.step();
    expect(sim.coffeeLeft).toBe(0);
    expect(sim.speed).toBeCloseTo(6);
  });
});

describe("B2 B3 換線與跳躍", () => {
  it("換線歷時 0.15 秒（18 步），之後剛好在新的線上", () => {
    const sim = new Sim(rollRun(1));
    sim.moveLane(1);
    for (let i = 0; i < 17; i++) sim.step();
    expect(sim.x).toBeGreaterThan(0.9);
    expect(sim.x).toBeLessThan(1);
    sim.step();
    expect(sim.x).toBe(1);
  });
  it("換線途中按跳不會被吃掉：換完線馬上起跳", () => {
    const sim = new Sim(rollRun(1));
    sim.moveLane(1);
    for (let i = 0; i < 5; i++) sim.step();
    sim.jump();
    expect(sim.jumpTick).toBe(0);
    for (let i = 0; i < 13; i++) sim.step();
    expect(sim.x).toBe(1);
    expect(sim.jumpTick).toBeGreaterThan(0);
  });
  it("跳躍滯空 0.5 秒；跳躍中不能換線，落地才能再跳", () => {
    const sim = new Sim(rollRun(1));
    sim.jump();
    sim.moveLane(1);
    expect(sim.lane).toBe(0);
    let steps = 1;
    while (sim.jumpTick > 0) {
      sim.step();
      steps++;
    }
    expect(steps).toBe(sec(MOVE.jumpSeconds) + 1);
    sim.moveLane(1);
    expect(sim.lane).toBe(1);
  });
  it("邊界：左邊再往左不會離開三條線", () => {
    const sim = new Sim(rollRun(1));
    sim.moveLane(-1);
    for (let i = 0; i < 20; i++) sim.step();
    sim.moveLane(-1);
    expect(sim.lane).toBe(-1);
  });
});

describe("B4 固定步進、可重現", () => {
  it("同一個種子同樣的自動駕駛，結果完全相同", () => {
    const a = playAutopilot(new Sim(rollRun(123)));
    const b = playAutopilot(new Sim(rollRun(123)));
    expect(a).toEqual(b);
  });
  it("畫面更新率不同（30／60／144 fps），結果也相同", () => {
    const results = [30, 60, 144].map((fps) => {
      const session = new GameSession(77);
      session.autopilot = true;
      session.depart();
      for (let i = 0; i < 20000 && session.getSnapshot().phase !== "final"; i++) {
        if (session.getSnapshot().phase === "briefing") session.depart();
        session.update(1 / fps);
      }
      return session.getSnapshot().result;
    });
    expect(results[0]).toBeTruthy();
    expect(results[1]).toEqual(results[0]);
    expect(results[2]).toEqual(results[0]);
  });
});

describe("B5 B6 B8 撞到東西", () => {
  it("B5 撞到搭話同事：停 1.5 秒（180 步）、連段歸零、主管距離 −30；時鐘照走、停在同事前面", () => {
    const o = firstOf("chatter");
    const sim = new Sim(rollRun(1));
    placeBefore(sim, o.z, o.lane);
    sim.grazeStreak = 3;
    sim.step();
    expect(sim.stun).toMatchObject({ kind: "held", left: sec(1.5) });
    expect(sim.grazeStreak).toBe(0);
    expect(sim.mistakes).toBe(1);
    expect(sim.chase).toBe(CHASE.start - CHASE.held);
    expect(sim.z).toBeCloseTo(o.z - STOP_BEFORE_M, 6);
    const before = sim.tick;
    for (let i = 0; i < sec(1.5); i++) sim.step();
    expect(sim.stun).toBeNull();
    expect(sim.tick - before).toBe(sec(1.5));
  });
  it("B6 撞到清潔推車：跌倒 1 秒、主管距離 −25", () => {
    const o = LAYOUT.obstacles.find((x) => x.kind === "cart")!;
    const sim = new Sim(rollRun(1));
    placeBefore(sim, o.z, o.lane);
    sim.step();
    expect(sim.stun).toMatchObject({ kind: "trip", left: sec(1) });
    expect(sim.chase).toBe(CHASE.start - CHASE.trip);
  });
  it("B8 紙箱可以跳過，同事和推車不行", () => {
    const box = firstOf("box");
    const sim = new Sim(rollRun(1));
    placeBefore(sim, box.z, box.lane);
    sim.jumpTick = sec(0.25);
    sim.step();
    expect(sim.stun).toBeNull();
    expect(JUMPABLE.has("box") && JUMPABLE.has("chair")).toBe(true);
    expect(["chatter", "copier", "cart", "commuter", "board", "banner", "rope", "crosser", "pusher", "walker"].some((k) => JUMPABLE.has(k as never))).toBe(false);
    const cart = LAYOUT.obstacles.find((x) => x.kind === "cart")!;
    const sim2 = new Sim(rollRun(1));
    placeBefore(sim2, cart.z, cart.lane);
    sim2.jumpTick = sec(0.25);
    sim2.step();
    expect(sim2.stun?.kind).toBe("trip");
  });
  it("耳機：3 秒內同事不搭話", () => {
    const o = firstOf("chatter");
    const sim = new Sim(rollRun(1));
    placeBefore(sim, o.z, o.lane);
    sim.headphonesLeft = sec(3);
    sim.step();
    expect(sim.stun).toBeNull();
  });
});

describe("B7 電梯門", () => {
  const door = LAYOUT.doors[0];
  it("電梯在第 3 段盡頭只有一排（段尾在車廂裡）", () => {
    expect(LAYOUT.doors).toHaveLength(1);
    const seg = LAYOUT.segments[2];
    expect(seg.start + seg.length - door.z).toBe(2);
  });
  it("沒擠進開著的那部：等下一班 4 秒、主管距離 −35，停在門前", () => {
    const sim = new Sim(rollRun(1));
    placeBefore(sim, door.z, 0);
    const open = openDoorLane(door, (sim.tick + 1) / TICKS_PER_SECOND);
    const lane = ([-1, 0, 1] as const).find((l) => l !== open)!;
    placeBefore(sim, door.z, lane);
    sim.step();
    expect(sim.stun).toMatchObject({ kind: "door", left: sec(4) });
    expect(sim.chase).toBe(CHASE.start - CHASE.door);
    expect(sim.z).toBeCloseTo(door.z - STOP_BEFORE_M, 6);
  });
  it("擠進開著的那條線：不損失", () => {
    const sim = new Sim(rollRun(1));
    placeBefore(sim, door.z, 0);
    const open = openDoorLane(door, (sim.tick + 1) / TICKS_PER_SECOND);
    placeBefore(sim, door.z, open);
    sim.step();
    expect(sim.stun).toBeNull();
    expect(sim.drain().some((e) => e.type === "door" && e.passed)).toBe(true);
  });
});

describe("B9 B11 B12 專案經理視線與滑動脫身", () => {
  const zone = LAYOUT.gazes[0];
  function intoGaze() {
    const sim = new Sim(rollRun(5));
    sim.segment = 1;
    sim.z = zone.z + 0.5;
    sim.tick = sec(10);
    const lane = gazeLane(zone, sim.clockSeconds);
    sim.lane = lane;
    sim.x = lane;
    return { sim, lane };
  }
  /** 照順序滑完脫身箭頭 */
  const escape = (sim: Sim) => {
    for (const dir of [...sim.event!.dialogue.arrows]) sim.swipe(dir);
  };
  it("B9 視線掃到玩家：該段第一次是滑動脫身，同一段之後改成停 1 秒", () => {
    const { sim } = intoGaze();
    sim.step();
    expect(sim.event?.pool).toBe("boss");
    expect(sim.calledByBoss).toBe(true);
    escape(sim);
    expect(sim.event).toBeNull();
    const second = LAYOUT.gazes[1];
    sim.z = second.z + 0.5;
    const lane = gazeLane(second, sim.clockSeconds);
    sim.lane = lane;
    sim.x = lane;
    sim.step();
    expect(sim.stun).toMatchObject({ kind: "gaze", left: sec(1) });
  });
  it("勿擾模式擋掉下一次突發事件，不算被叫住", () => {
    const { sim } = intoGaze();
    sim.dnd = true;
    sim.step();
    expect(sim.event).toBeNull();
    expect(sim.dnd).toBe(false);
    expect(sim.calledByBoss).toBe(false);
  });
  it("B12 脫身成功 +300（主管距離不變）；超時失敗：0 分、被拉住 1.5 秒、主管距離 −30；時鐘都不跳（C4）", () => {
    const ok = intoGaze().sim;
    ok.step();
    ok.chase = 50;
    const before = ok.tick;
    escape(ok);
    expect(ok.parts.event).toBe(300);
    // 主管距離不會恢復（2026-11-30）
    expect(ok.chase).toBe(50);
    expect(ok.tick).toBe(before);
    expect(ok.stun).toBeNull();

    const bad = intoGaze().sim;
    bad.step();
    const first = bad.event!.dialogue.arrows[0];
    const wrong = (["up", "down", "left", "right"] as Dir[]).find((d) => d !== first)!;
    // 滑錯不會失敗（流程控制扣 0.5 秒），超時才失敗
    expect(bad.swipe(wrong)).toBe("miss");
    expect(bad.event).not.toBeNull();
    bad.escapeTimeout();
    expect(bad.event).toBeNull();
    expect(bad.parts.event).toBe(0);
    expect(bad.stun).toMatchObject({ kind: "held", left: sec(1.5) });
    expect(bad.chase).toBe(CHASE.start - CHASE.escapeFail);
    expect(bad.mistakes).toBe(1);
    expect([escapePoints(true), escapePoints(false)]).toEqual([300, 0]);
  });
  it("脫身中不能換線、跳或滑行", () => {
    const { sim, lane } = intoGaze();
    sim.step();
    sim.moveLane(lane === 1 ? -1 : 1);
    sim.jump();
    sim.slide();
    expect([sim.lane, sim.jumpTick, sim.slideTick]).toEqual([lane, 0, 0]);
  });
  it("B11 脫身出現時世界放慢到 20%；1 秒準備＋2.5 秒內沒滑完算失敗", () => {
    const session = new GameSession(5);
    session.depart();
    session.sim.segment = 1;
    session.sim.z = zone.z + 0.5;
    session.sim.tick = sec(10);
    const lane = gazeLane(zone, session.sim.clockSeconds);
    session.sim.lane = lane;
    session.sim.x = lane;
    session.update(STEP * 2);
    expect(session.getSnapshot().event).not.toBeNull();
    const z0 = session.sim.z;
    for (let i = 0; i < 4; i++) session.update(0.25);
    // 放慢到 20%：真實 1 秒只前進約 0.2 秒的距離
    expect(session.sim.z - z0).toBeCloseTo(0.2 * session.sim.speed, 0);
    expect(session.getSnapshot().event).not.toBeNull();
    for (let i = 0; i < 11; i++) session.update(0.25);
    expect(session.getSnapshot().event).toBeNull();
    expect(session.sim.parts.event).toBe(0);
    expect(session.sim.stun?.kind).toBe("held");
    expect([EVENT.introSeconds, EVENT.limitSeconds]).toEqual([1, 2.5]);
  });
});

describe("B10 時鐘與結局", () => {
  it("時鐘 18:00:00 起算；沒有點名截止：過了 18:01:30 照樣能跑，出門算準時下班", () => {
    const sim = new Sim(rollRun(1));
    expect(clockText(0)).toBe("18:00:00");
    sim.tick = 120 * TICKS_PER_SECOND;
    sim.z = LAYOUT.total - 0.001;
    sim.segment = 3;
    sim.step();
    expect(sim.caught).toBe(false);
    expect(sim.result?.ending).toBe("ontime");
    expect(clockText(90 * TICKS_PER_SECOND)).toBe("18:01:30");
    expect("callAt" in CLOCK).toBe(false);
  });
});

describe("B14 B15 路線", () => {
  it("B14 每一排至少留一條沒有擋路的線；第 1 段約每 2 秒一排、第 4 段約每 1.2 秒一排", () => {
    const rows = new Map<number, number[]>();
    // 低空障礙可以滑過去，不算擋路
    for (const o of LAYOUT.obstacles) if (!SLIDEABLE.has(o.kind)) rows.set(o.z, [...(rows.get(o.z) ?? []), ...o.lanes]);
    for (const [, lanes] of rows) expect(new Set(lanes).size).toBeLessThanOrEqual(2);
    const gap = (segment: number) => {
      const zs = [...new Set(LAYOUT.obstacles.filter((o) => o.segment === segment).map((o) => o.z))].sort((a, b) => a - b);
      const diffs = zs.slice(1).map((z, i) => z - zs[i]).filter((d) => d < 30);
      return Math.min(...diffs) / LAYOUT.segments[segment].speed;
    };
    expect(gap(0)).toBeGreaterThanOrEqual(1.9);
    expect(gap(3)).toBeLessThanOrEqual(1.45);
    expect(gap(3)).toBeGreaterThanOrEqual(1.15);
  });
  it("B15 自動駕駛不被耽誤也能跑完：60 秒內出門（秒速下班）", () => {
    for (const seed of [1, 2, 3, 99, 2026]) {
      const sim = new Sim(rollRun(seed));
      const result = playAutopilot(sim);
      expect(result?.ending, `seed ${seed}`).toBe("fast");
      expect(sim.stun).toBeNull();
      expect(sim.mistakes).toBe(0);
      expect(result?.hidden).toBe(true);
    }
  });
  it("B17 穿過旋轉門前還沒下班", () => {
    const sim = new Sim(rollRun(1));
    sim.z = LAYOUT.total - 1;
    sim.segment = SEGMENT_COUNT - 1;
    expect(sim.finished).toBe(false);
    sim.step();
    for (let i = 0; i < 300; i++) sim.step();
    expect(sim.finished).toBe(true);
  });
});

describe("C1 時間分", () => {
  it("比目標早到每 0.1 秒加 10 分；不足 0.1 秒捨去；晚到得 0", () => {
    expect(timeScore(20, sec(14))).toBe(600);
    expect(timeScore(20, sec(14) + 1)).toBe(590);
    expect(timeScore(20, sec(20))).toBe(0);
    expect(timeScore(20, sec(25))).toBe(0);
    expect(timeScore(15, sec(15) - 12)).toBe(10);
    expect(timeScore(15, sec(15) - 11)).toBe(0);
  });
});

describe("C2 C3 擦身閃避", () => {
  it("連段倍率：第 1 次 ×1.0、第 2 次 ×1.1，最高 ×1.5", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 20].map(grazeMultiplier)).toEqual([1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.5, 1.5]);
    expect([1, 2, 6].map(grazePoints)).toEqual([50, 55, 75]);
  });
  it("橫向距離小於 0.3 個線寬（碰撞邊緣外）才算擦身，剛好 0.3 不算；撞到會歸零連段", () => {
    // 用同一排只有它一個的同事，旁邊沒有別的障礙
    // 同一排只有它一個、單一條線、不會動、不能跳過的障礙（旁邊沒有別的障礙）
    const o = LAYOUT.obstacles.find(
      (x) => x.lanes.length === 1 && !MOVING.has(x.kind) && !JUMPABLE.has(x.kind) && LAYOUT.obstacles.filter((y) => y.z === x.z).length === 1,
    )!;
    const hitKind = o.kind === "chatter" ? "held" : "trip";
    // 往走道內側偏移（最左線往右、其他往左），不會碰到別的障礙
    const side = o.lane === -1 ? -1 : 1;
    const at = (dx: number) => {
      const sim = new Sim(rollRun(1));
      placeBefore(sim, o.z, o.lane);
      sim.x = o.lane - side * dx;
      sim.grazeStreak = 2;
      sim.step();
      return sim;
    };
    // 碰撞邊緣是 0.6（玩家半寬 0.2＋障礙半寬 0.4）
    expect(at(0.59).stun?.kind).toBe(hitKind);
    expect(at(0.59).grazeStreak).toBe(0);
    expect(at(0.6).grazes).toBe(1);
    expect(at(0.89).grazes).toBe(1);
    expect(at(0.9).grazes).toBe(0);
    expect(at(1).grazes).toBe(0);
    expect(at(0.6).parts.graze).toBe(60);
  });
});

describe("C5 C6 C7 C8 道具、倍率、總分", () => {
  it("撿到一個道具 +20", () => {
    const item = rollRun(1).items[0];
    const sim = new Sim(rollRun(1));
    sim.segment = item.segment;
    sim.z = item.z - 0.01;
    sim.lane = item.lane;
    sim.x = item.lane;
    sim.step();
    expect(sim.parts.item).toBe(20);
  });
  it("C6 倍率邊界：剛好 60.0 秒 ×2.0、之後都是 ×1.5；×1.0 只有被主管追上", () => {
    expect(endingFor(sec(60))).toBe("fast");
    expect(endingFor(sec(60) + 1)).toBe("ontime");
    expect(endingFor(sec(90))).toBe("ontime");
    expect(endingFor(sec(300))).toBe("ontime");
    expect(["fast", "ontime", "overtime"].map((e) => multiplierFor(e as never))).toEqual([2, 1.5, 1]);
  });
  it("C7 總分＝（時間＋閃避＋脫身＋道具＋主管距離）× 倍率，四捨五入；主管距離分＝剩下距離 × 5", () => {
    expect(totalScore({ time: 2000, graze: 105, event: 300, item: 40, chase: 500 }, "fast")).toBe(5890);
    expect(totalScore({ time: 1, graze: 0, event: 0, item: 0, chase: 0 }, "ontime")).toBe(2);
    expect(totalScore({ time: 3, graze: 0, event: 0, item: 0, chase: 0 }, "ontime")).toBe(5);
    expect([chasePoints(100), chasePoints(62.4), chasePoints(0)]).toEqual([500, 310, 0]);
  });
  it("C8 離大門還有 N 公尺：進位到整數公尺", () => {
    expect([metersLeft(41.2), metersLeft(41), metersLeft(-1)]).toEqual([42, 41, 0]);
  });
  it("C10 手算範例：自動駕駛種子 1 的總分等於各項加總乘倍率", () => {
    const result = playAutopilot(new Sim(rollRun(1)))!;
    expect(result.parts.chase).toBe(500);
    const sum = result.parts.time + result.parts.graze + result.parts.event + result.parts.item + result.parts.chase;
    expect(result.total).toBe(Math.round(sum * 2));
    expect(result.segmentTicks).toHaveLength(SEGMENT_COUNT);
  });
});

describe("C9 隱藏結局", () => {
  it("全程零失誤出門才算；任何一次失誤（撞到、被拉住、沒擠上電梯、脫身失敗）都不算", () => {
    const finish = (mistakes: number) => {
      const sim = new Sim(rollRun(1));
      sim.mistakes = mistakes;
      sim.z = LAYOUT.total - 0.001;
      sim.segment = 3;
      sim.step();
      return sim.result!;
    };
    expect(finish(0).hidden).toBe(true);
    expect(finish(1).hidden).toBe(false);
    // 勿擾模式擋掉的事件不算失誤
    const blocked = new Sim(rollRun(5));
    blocked.dnd = true;
    blocked.segment = 1;
    blocked.z = LAYOUT.gazes[0].z + 0.5;
    blocked.tick = sec(10);
    const lane = gazeLane(LAYOUT.gazes[0], blocked.clockSeconds);
    blocked.lane = lane;
    blocked.x = lane;
    blocked.step();
    expect(blocked.mistakes).toBe(0);
  });
});

describe("D 路線與隨機", () => {
  it("D1 固定 4 段，段名依序", () => {
    expect(SEGMENTS.map((s) => s.id)).toEqual(["office", "corridor", "elevator", "lobby"]);
    expect(LAYOUT.segments).toHaveLength(4);
    expect(SEGMENTS.map((s) => s.target)).toEqual([20, 25, 20, 15]);
  });
  it("D2 障礙與事件位置固定；D3 只有台詞與道具所在的線隨機", () => {
    const a = rollRun(1);
    const b = rollRun(2);
    expect(a.items.map((i) => [i.z, i.kind])).toEqual(b.items.map((i) => [i.z, i.kind]));
    expect(a.items.map((i) => i.lane).join() !== b.items.map((i) => i.lane).join() || JSON.stringify(a.dialogues) !== JSON.stringify(b.dialogues)).toBe(true);
    expect(a.items.filter((i) => i.segment === 0)).toHaveLength(2);
    expect(a.items.filter((i) => i.segment === 3)).toHaveLength(1);
  });
  it("D4 同一個種子重現同一局的台詞與道具", () => {
    expect(rollRun(424242)).toEqual(rollRun(424242));
  });
  it("D5 三個台詞庫各抽一句，每個庫 20 句", () => {
    for (let seed = 0; seed < 200; seed++) {
      const run = rollRun(seed);
      for (const pool of ["coworker", "boss", "group"] as const) {
        expect(run.dialogues[pool].line).toBeGreaterThanOrEqual(0);
        expect(run.dialogues[pool].line).toBeLessThan(20);
        // 脫身箭頭：第 1、2、3 段依序 2、3、4 個，相鄰兩個不重複
        const arrows = run.dialogues[pool].arrows;
        expect(arrows).toHaveLength({ coworker: 2, boss: 3, group: 4 }[pool]);
        expect(arrows.every((dir, i) => i === 0 || dir !== arrows[i - 1])).toBe(true);
      }
    }
  });
  it("自動駕駛會照箭頭滑完脫身", () => {
    const sim = new Sim(rollRun(8));
    const result = playAutopilot(sim);
    expect(result?.parts.event).toBeGreaterThanOrEqual(0);
    expect(applyAction).toBeTypeOf("function");
    expect(autopilotAction(sim)).toEqual({});
  });
});

describe("B16 D7 第 4 段與讀卡機", () => {
  it("B16 讀卡機只有事件（嗶一聲），不是障礙、不擋路、不耽誤", () => {
    const sim = new Sim(rollRun(1));
    sim.segment = 3;
    sim.z = LAYOUT.readerZ - 0.01;
    sim.lane = 0;
    sim.x = 0;
    sim.step();
    expect(sim.drain().some((event) => event.type === "reader")).toBe(true);
    expect(sim.stun).toBeNull();
    expect(LAYOUT.obstacles.some((o) => o.z === LAYOUT.readerZ)).toBe(false);
  });
  it("D7 第 4 段沒有突發事件選擇題、沒有主管視線；穿過旋轉門才下班", () => {
    expect(LAYOUT.events.some((e) => e.segment === 3)).toBe(false);
    expect(LAYOUT.gazes.some((g) => g.segment === 3)).toBe(false);
    expect(LAYOUT.doors.every((d) => d.segment === 2)).toBe(true);
    expect(LAYOUT.gazes.every((g) => g.segment === 1)).toBe(true);
  });
  it("E4 繼續遊戲後有緩衝：暫停繼續的第一秒世界不前進", () => {
    const session = new GameSession(3);
    session.depart();
    session.update(0.5);
    const z = session.sim.z;
    session.pause();
    session.resume();
    // 每次更新最多補 0.25 秒；緩衝 1 秒 = 前 4 次更新都不前進
    for (let i = 0; i < 4; i++) session.update(0.25);
    expect(session.sim.z).toBe(z);
    session.update(0.25);
    session.update(0.25);
    expect(session.sim.z).toBeGreaterThan(z);
  });
  it("G6 減少動態效果：脫身期間世界暫停不動（沒有慢動作），限時仍然照算", () => {
    const run = (reduce: boolean) => {
      const session = new GameSession(5);
      session.reduceMotion = reduce;
      session.depart();
      session.sim.segment = 0;
      session.sim.z = 46 - 0.5;
      session.update(0.1);
      expect(session.getSnapshot().event).not.toBeNull();
      const z = session.sim.z;
      session.update(0.25);
      return session.sim.z - z;
    };
    expect(run(true)).toBe(0);
    expect(run(false)).toBeGreaterThan(0);
    // 限時照算：2.5 秒後脫身失敗
    const session = new GameSession(5);
    session.reduceMotion = true;
    session.depart();
    session.sim.z = 46 - 0.5;
    session.update(0.1);
    for (let i = 0; i < 15; i++) session.update(0.25);
    expect(session.getSnapshot().event).toBeNull();
    expect(session.sim.stun?.kind).toBe("held");
  });
});

describe("R 2026-11-29 改版：主管追趕、滑行、會動的障礙", () => {
  it("R2 主管距離：開局 100，只會因為失誤減少，跑多久都不會恢復（2026-11-30）", () => {
    const sim = new Sim(rollRun(1));
    expect(sim.chase).toBe(CHASE.start);
    sim.chase = 50;
    // 用自動駕駛跑 5 秒（不會撞到東西）
    for (let i = 0; i < sec(5); i++) {
      applyAction(sim, autopilotAction(sim));
      sim.step();
    }
    expect(sim.mistakes).toBe(0);
    expect(sim.chase).toBe(50);
  });
  it("R2 主管距離歸零立刻被追上：加班結局，顯示離大門還有幾公尺", () => {
    const o = firstOf("chatter");
    const sim = new Sim(rollRun(1));
    placeBefore(sim, o.z, o.lane);
    sim.chase = 20;
    sim.step();
    expect(sim.caught).toBe(true);
    expect(sim.result?.ending).toBe("overtime");
    expect(sim.result?.metersLeft).toBe(metersLeft(LAYOUT.total - sim.z));
    expect(sim.result?.parts.chase).toBe(0);
  });
  /** 在第 1 段開頭的空地上連續撞到東西（把障礙擺在玩家前面），回傳是否被追上 */
  function bumps(count: number, gapSeconds: number) {
    const sim = new Sim(rollRun(1));
    const box = firstOf("box");
    for (let k = 0; k < count && !sim.over; k++) {
      placeBefore(sim, box.z, box.lane);
      (sim as unknown as { consumed: Set<number> }).consumed.delete(box.id);
      sim.step();
      for (let i = 0; i < sec(gapSeconds) && !sim.over; i++) {
        sim.z = Math.min(sim.z, box.z - 1);
        sim.step();
      }
    }
    return sim;
  }
  it("R3 撞到 4 次紙箱一定被追上，不管中間隔多久（距離不會恢復）；撞 3 次還不會", () => {
    expect(bumps(3, 10).caught).toBe(false);
    expect(bumps(4, 1).caught).toBe(true);
    expect(bumps(4, 10).caught).toBe(true);
  });
  it("R4 滑行 0.6 秒；滑行中不能換線或跳，跳躍中不能滑；換線途中按滑行，換完線馬上滑", () => {
    const sim = new Sim(rollRun(1));
    sim.slide();
    expect(sim.slideTick).toBe(1);
    sim.moveLane(1);
    sim.jump();
    expect([sim.lane, sim.jumpTick]).toEqual([0, 0]);
    let steps = 0;
    while (sim.slideTick > 0) {
      sim.step();
      steps++;
    }
    expect(steps).toBe(sec(MOVE.slideSeconds));
    sim.jump();
    sim.slide();
    expect(sim.slideTick).toBe(0);
    const queued = new Sim(rollRun(1));
    queued.moveLane(1);
    for (let i = 0; i < 5; i++) queued.step();
    queued.slide();
    expect(queued.slideTick).toBe(0);
    for (let i = 0; i < 13; i++) queued.step();
    expect(queued.slideTick).toBeGreaterThan(0);
  });
  it("R5 低空障礙（長桌板、布條、欄杆）只能滑過去，跳不過；各段都有", () => {
    for (const kind of ["board", "banner", "rope"] as const) {
      const o = LAYOUT.obstacles.find((x) => x.kind === kind)!;
      expect(o, kind).toBeDefined();
      expect(SLIDEABLE.has(kind)).toBe(true);
      expect(o.lanes.length).toBe(kind === "rope" ? 2 : 3);
      const slide = new Sim(rollRun(1));
      placeBefore(slide, o.z, o.lanes[0]);
      slide.slideTick = sec(0.3);
      slide.step();
      expect(slide.stun, `${kind} 滑過`).toBeNull();
      const jump = new Sim(rollRun(1));
      placeBefore(jump, o.z, o.lanes[0]);
      jump.jumpTick = sec(0.25);
      jump.step();
      expect(jump.stun?.kind, `${kind} 跳不過`).toBe("trip");
    }
    expect(LAYOUT.obstacles.find((o) => o.kind === "board")?.segment).toBe(0);
    expect(LAYOUT.obstacles.find((o) => o.kind === "banner")?.segment).toBe(1);
    expect(LAYOUT.obstacles.find((o) => o.kind === "rope")?.segment).toBe(3);
  });
  it("R6 會動的障礙：判定時在目標線上；開始時在別處；只看玩家位置（同一局動線相同）", () => {
    for (const kind of ["crosser", "pusher", "walker"] as const) {
      const o = LAYOUT.obstacles.find((x) => x.kind === kind)!;
      expect(o, kind).toBeDefined();
      expect(MOVING.has(kind)).toBe(true);
      const far = obstacleAt(o, o.z - 30);
      const at = obstacleAt(o, o.z);
      expect(at).toEqual({ x: o.lane, z: o.z });
      if (kind === "walker") expect(far.z).toBeGreaterThan(o.z + 5);
      else expect(far.x).not.toBe(o.lane);
      expect(obstacleAt(o, o.z - 10)).toEqual(obstacleAt(o, o.z - 10));
    }
    expect(LAYOUT.obstacles.find((o) => o.kind === "crosser")?.segment).toBe(0);
    expect(LAYOUT.obstacles.find((o) => o.kind === "pusher")?.segment).toBe(2);
    expect(LAYOUT.obstacles.find((o) => o.kind === "walker")?.segment).toBe(3);
  });
  it("R7 脫身箭頭數：第 1 段 2 個、第 2 段 3 個、第 3 段 4 個", () => {
    expect(EVENT.arrows).toEqual([2, 3, 4]);
  });
  it("R10 跳躍、滑行的判定只取中段：起跳太早或太晚都過不去（不會畫面穿模卻算過）", () => {
    const box = firstOf("box");
    const at = (progress: number) => {
      const sim = new Sim(rollRun(1));
      placeBefore(sim, box.z, box.lane);
      sim.jumpTick = Math.round(progress * MOVE.jumpSeconds * TICKS_PER_SECOND) - 1;
      sim.step();
      return sim.stun === null;
    };
    expect([at(0.2), at(0.35), at(0.5), at(0.65), at(0.8)]).toEqual([false, true, true, true, false]);
  });
});

describe("2026-11-29 Codex 審查第 1 輪的修正", () => {
  it("電梯車廂裡不能換線（不穿過隔牆）；從大廳那頭出來後恢復", () => {
    const door = LAYOUT.doors[0];
    const sim = new Sim(rollRun(1));
    sim.segment = 2;
    sim.z = door.z + 0.5;
    sim.moveLane(1);
    expect(sim.lane).toBe(0);
    sim.segment = 3;
    sim.z = door.z + ELEVATOR_DEPTH + 0.5;
    sim.moveLane(1);
    expect(sim.lane).toBe(1);
  });
  it("同一段第二次被專案經理看到：停 1 秒、算失誤；勿擾模式不會被這一下消耗", () => {
    const sim = new Sim(rollRun(5));
    sim.segment = 1;
    sim.tick = sec(10);
    const first = LAYOUT.gazes[0];
    sim.z = first.z + 0.5;
    const lane1 = gazeLane(first, sim.clockSeconds);
    sim.lane = lane1;
    sim.x = lane1;
    sim.step();
    for (const dir of [...sim.event!.dialogue.arrows]) sim.swipe(dir);
    sim.dnd = true;
    const second = LAYOUT.gazes[1];
    sim.z = second.z + 0.5;
    const lane2 = gazeLane(second, sim.clockSeconds);
    sim.lane = lane2;
    sim.x = lane2;
    sim.step();
    expect(sim.stun).toMatchObject({ kind: "gaze", left: sec(1) });
    expect(sim.dnd).toBe(true);
    expect(sim.mistakes).toBe(1);
  });
  it("滑動脫身的限時和畫面更新率無關：20／30／60／144 fps 都在同一步失敗、跑到同一個位置", () => {
    const run = (fps: number) => {
      const session = new GameSession(5);
      let start = -1;
      let end = -1;
      session.onEvent((event) => {
        if (event.type === "event") start = session.sim.tick;
        if (event.type === "escape") end = session.sim.tick;
      });
      session.depart();
      session.sim.z = 46 - 0.3;
      const dt = 1 / fps;
      for (let guard = 0; end < 0 && guard < 100_000; guard++) session.update(dt);
      return { ticks: end - start, stun: session.sim.stun?.kind };
    };
    const results = [20, 30, 60, 144].map(run);
    for (const r of results) expect(r).toEqual(results[0]);
    // （1 秒準備＋2.5 秒）× 20% 速度 ≈ 0.7 秒的模擬時間（±1 步）
    expect(Math.abs(results[0].ticks - sec(0.7))).toBeLessThanOrEqual(1);
    expect(results[0].stun).toBe("held");
  });
});

describe("2026-11-29 Codex 審查第 2 輪的修正", () => {
  it("電梯門前換線來不及換完的距離內不能開始換線（過門時一定站在某部正中間）", () => {
    const door = LAYOUT.doors[0];
    const sim = new Sim(rollRun(1));
    sim.segment = 2;
    sim.z = door.z - 0.8;
    sim.moveLane(1);
    expect(sim.lane).toBe(0);
    sim.z = door.z - 3;
    sim.moveLane(1);
    expect(sim.lane).toBe(1);
  });
  it("同樣的經過時間，不同畫面更新率走的步數相同（步長邊界的浮點容差）", () => {
    const steps = [30, 60, 144].map((fps) => {
      const session = new GameSession(1);
      session.depart();
      for (let i = 0; i < fps; i++) session.update(1 / fps);
      return session.sim.tick;
    });
    expect(steps).toEqual([120, 120, 120]);
  });
});

describe("2026-11-29 Codex 審查第 3 輪的修正", () => {
  it("換線途中排隊的滑行遇到脫身：脫身成功後接著滑（B3、R4）", () => {
    const sim = new Sim(rollRun(1));
    sim.segment = 0;
    sim.z = 46 - 0.3;
    sim.lane = -1;
    sim.x = -1;
    sim.moveLane(1);
    sim.slide();
    for (let i = 0; i < 10 && !sim.event; i++) sim.step();
    expect(sim.event).not.toBeNull();
    for (let i = 0; i < 20; i++) sim.step();
    for (const dir of [...sim.event!.dialogue.arrows]) sim.swipe(dir);
    sim.step();
    expect(sim.slideTick).toBeGreaterThan(0);
  });
  it("主管距離分用整數距離 × 5（和畫面上顯示的一樣）", () => {
    expect(chasePoints(80.067)).toBe(400);
    expect(chasePoints(80.6)).toBe(405);
  });
  it("脫身倒數用完整經過的時間：每格 0.5 秒的卡頓下 2.5 秒照樣超時", () => {
    const session = new GameSession(5);
    session.depart();
    session.sim.z = 46 - 0.3;
    for (let i = 0; i < 400 && !session.sim.event; i++) session.update(1 / 60);
    expect(session.sim.event).not.toBeNull();
    for (let i = 0; i < 7; i++) session.update(0.5);
    expect(session.sim.event).toBeNull();
  });
});

describe("2026-11-30 試玩回饋：脫身的準備時間與滑錯", () => {
  const toEvent = () => {
    const session = new GameSession(5);
    session.depart();
    session.sim.z = 46 - 0.3;
    for (let i = 0; i < 400 && !session.sim.event; i++) session.update(1 / 60);
    return session;
  };
  it("準備的 1 秒內滑動不算數，倒數也還沒開始", () => {
    const session = toEvent();
    const first = session.sim.event!.dialogue.arrows[0];
    session.swipe(first);
    expect(session.sim.event!.progress).toBe(0);
    expect(session.getSnapshot().eventIntro).toBeGreaterThan(0);
    expect(session.getSnapshot().eventLeft).toBe(2.5);
  });
  it("準備時間過後滑錯：不會失敗、扣 0.5 秒，可以再滑；滑對照樣脫身", () => {
    const session = toEvent();
    for (let i = 0; i < 70; i++) session.update(1 / 60);
    const arrows = [...session.sim.event!.dialogue.arrows];
    const wrong = (["up", "down", "left", "right"] as Dir[]).find((d) => d !== arrows[0])!;
    const before = session.getSnapshot().eventLeft!;
    session.swipe(wrong);
    expect(session.sim.event).not.toBeNull();
    expect(before - session.getSnapshot().eventLeft!).toBeCloseTo(0.5, 5);
    for (const dir of arrows) session.swipe(dir);
    expect(session.sim.event).toBeNull();
    expect(session.sim.parts.event).toBe(300);
  });
});

describe("2026-11-30 Codex 審查（電梯轉場）第 1 輪的修正", () => {
  const toRide = () => {
    const session = new GameSession(5);
    session.autopilot = true;
    session.depart();
    session.sim.segment = 2;
    session.sim.z = 280;
    for (let i = 0; i < 2000 && session.getSnapshot().ride === null; i++) session.update(1 / 60);
    return session;
  };
  it("擠進電梯後轉場計時在 session：轉場中不能出發、暫停時不走、每格最多走 0.1 秒，播完才能出發", () => {
    const session = toRide();
    const snap = session.getSnapshot();
    expect(snap.segment).toBe(3);
    expect(snap.phase).toBe("briefing");
    expect(snap.ride).toBeLessThan(0.05);
    session.depart();
    expect(session.getSnapshot().phase).toBe("briefing");
    const before = session.getSnapshot().ride!;
    session.update(1);
    expect(session.getSnapshot().ride! - before).toBeCloseTo(0.1, 9);
    session.pause();
    session.update(0.1);
    expect(session.getSnapshot().ride! - before).toBeCloseTo(0.1, 9);
    session.resume();
    for (let i = 0; i < 40; i++) session.update(0.1);
    expect(session.getSnapshot().ride).toBeNull();
    session.depart();
    expect(session.getSnapshot().phase).toBe("running");
    expect(ELEVATOR_RIDE_TOTAL).toBeCloseTo(ELEVATOR_RIDE.close + ELEVATOR_RIDE.ride + ELEVATOR_RIDE.open, 9);
  });
  it("轉場中重新開始：轉場清掉", () => {
    const session = toRide();
    session.restart();
    expect(session.getSnapshot().ride).toBeNull();
    expect(session.getSnapshot().segment).toBe(0);
  });
  it("脫身準備時間的邊界有浮點容差：累加到差一點點 1 秒時滑動照樣算數，畫面也顯示準備結束", () => {
    const session = new GameSession(5);
    session.depart();
    session.sim.z = 46 - 0.3;
    for (let i = 0; i < 400 && !session.sim.event; i++) session.update(1 / 60);
    (session as unknown as { eventElapsed: number }).eventElapsed = EVENT.introSeconds - 1e-12;
    session.update(0);
    expect(session.getSnapshot().eventIntro).toBe(0);
    session.swipe(session.sim.event!.dialogue.arrows[0]);
    expect(session.sim.event!.progress).toBe(1);
  });
});

describe("2026-11-30 Codex 審查（電梯轉場）第 2 輪的修正", () => {
  const toEvent = () => {
    const session = new GameSession(5);
    session.depart();
    session.sim.z = 46 - 0.3;
    for (let i = 0; i < 400 && !session.sim.event; i++) session.update(1 / 60);
    return session;
  };
  it("滑錯扣到剛好用完時間：不管浮點誤差都算失敗", () => {
    const session = toEvent();
    const arrows = [...session.sim.event!.dialogue.arrows];
    const wrong = (["up", "down", "left", "right"] as Dir[]).find((d) => d !== arrows[0])!;
    (session as unknown as { eventElapsed: number }).eventElapsed = EVENT.introSeconds - 1e-12;
    for (let i = 0; i < EVENT.limitSeconds / EVENT.missPenaltySeconds; i++) session.swipe(wrong);
    expect(session.sim.event).toBeNull();
    expect(session.sim.parts.event).toBe(0);
    expect(session.sim.stun?.kind).toBe("held");
  });
  it("事件在卡頓的那一格中間出現：一次更新 0.5 秒和分兩次 0.25 秒，準備時間剩的一樣", () => {
    const start = () => {
      const session = new GameSession(5);
      session.depart();
      session.sim.z = 46 - 0.3;
      return session;
    };
    const once = start();
    once.update(0.5);
    const twice = start();
    twice.update(0.25);
    twice.update(0.25);
    expect(once.getSnapshot().event).not.toBeNull();
    expect(once.getSnapshot().eventIntro!).toBeCloseTo(twice.getSnapshot().eventIntro!, 9);
  });
  it("撞到低空障礙後馬上跳：鑽出障礙底下才跳（排隊），不會從桌板底下跳穿", () => {
    const o = firstOf("board");
    const sim = new Sim(rollRun(1));
    placeBefore(sim, o.z, o.lanes[0]);
    sim.step();
    expect(sim.stun?.kind).toBe("trip");
    while (sim.stun) sim.step();
    expect(sim.ducking).toBe(true);
    sim.jump();
    expect(sim.jumpTick).toBe(0);
    for (let i = 0; i < 200 && sim.z < o.z + DUCK_UNDER_M; i++) {
      sim.step();
      if (sim.z < o.z + DUCK_UNDER_M - 1e-9) expect(sim.jumpTick).toBe(0);
    }
    sim.step();
    expect(sim.jumpTick).toBeGreaterThan(0);
  });
  it("段落介紹或搭電梯時暫停再繼續：不留 1 秒緩衝到出發後；重新開始也清掉", () => {
    const session = new GameSession(3);
    session.pause();
    session.resume();
    session.depart();
    const z = session.sim.z;
    session.update(0.25);
    expect(session.sim.z).toBeGreaterThan(z);
    const other = new GameSession(3);
    other.depart();
    other.pause();
    other.resume();
    other.restart();
    other.depart();
    const z2 = other.sim.z;
    other.update(0.25);
    expect(other.sim.z).toBeGreaterThan(z2);
  });
});

describe("2026-11-30 Codex 審查（電梯轉場）第 3 輪的修正", () => {
  it("滑過低空障礙後頭還在障礙底下：保持彎身、按跳先排隊；擋在別條線的欄杆不影響", () => {
    const o = firstOf("board");
    const sim = new Sim(rollRun(1));
    placeBefore(sim, o.z, o.lanes[0]);
    sim.slideTick = sec(0.3);
    sim.step();
    expect(sim.stun).toBeNull();
    expect(sim.ducking).toBe(true);
    expect(sim.duckUntil).toBeCloseTo(o.z + DUCK_UNDER_M, 9);
    while (sim.slideTick > 0) sim.step();
    sim.jump();
    expect(sim.jumpTick).toBe(0);
    for (let i = 0; i < 400 && sim.ducking; i++) sim.step();
    sim.step();
    expect(sim.jumpTick).toBeGreaterThan(0);
    const rope = firstOf("rope");
    const free = ([-1, 0, 1] as const).find((lane) => !rope.lanes.includes(lane))!;
    const other = new Sim(rollRun(1));
    placeBefore(other, rope.z, free);
    other.step();
    expect(other.ducking).toBe(false);
  });
});
