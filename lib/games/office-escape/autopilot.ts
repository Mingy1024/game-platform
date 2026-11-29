import { LANES, STEP, TICKS_PER_SECOND, type Lane } from "./config";
import { HOLDS, JUMPABLE, LAYOUT, SLIDEABLE, gazeLane, openDoorLane, type Dir } from "./route";
import type { Sim } from "./sim";

/**
 * 自動駕駛：測試、截圖與 E2E 用。每一步看前方 14 公尺：避開擋路的障礙、越過紙箱與椅子、滑過低空障礙、
 * 在電梯門前站到開著的那條線、避開專案經理的視線，並撿道具。滑動脫身一律照箭頭滑。
 */
export type Action = { lane?: -1 | 1; jump?: boolean; slide?: boolean; swipe?: Dir };

const LOOKAHEAD = 14;

export function autopilotAction(sim: Sim): Action {
  if (sim.event) return { swipe: sim.event.dialogue.arrows[sim.event.progress] };
  if (sim.over || sim.stun) return {};
  const z = sim.z;
  const seg = sim.segment;
  const speed = sim.speed;

  const cost: Record<Lane, number> = { [-1]: 0, 0: 0, 1: 0 };
  const gaze: Record<Lane, number> = { [-1]: 0, 0: 0, 1: 0 };
  let crossRisk = 0;
  let nearestJump: { lane: Lane; dist: number } | null = null;
  let nearestSlide: { lanes: Lane[]; dist: number } | null = null;
  let rowZ = Infinity;
  for (const o of LAYOUT.obstacles) {
    if (o.segment !== seg || o.z <= z || o.z > z + LOOKAHEAD) continue;
    if (o.z < rowZ) rowZ = o.z;
  }
  for (const o of LAYOUT.obstacles) {
    if (o.segment !== seg || o.z <= z || o.z > z + LOOKAHEAD) continue;
    // 耳機要撐到碰到那位同事的時候才算無害（留 0.2 秒餘裕）
    const harmless = HOLDS.has(o.kind) && sim.headphonesLeft / TICKS_PER_SECOND > (o.z - z) / speed + 0.2;
    if (harmless) continue;
    // 最近的那一排最要緊；更遠的排之後還來得及換線，權重放低
    const dist = o.z - z;
    // 還很遠（0.7 秒以上）的障礙之後再換線也來得及，先避開眼前的視線；最近的那一排快到了才最要緊
    const weight = o.z > rowZ + 0.01 ? 0.1 : dist > speed * 0.7 ? 0.15 : 1;
    // 已經很近、還要換線過去才能跳或滑：來不及，當成擋路
    const late = (lane: Lane) => (lane !== sim.lane && dist < speed * 0.45 ? 60 : 0);
    if (JUMPABLE.has(o.kind)) {
      cost[o.lane] += weight + late(o.lane);
      if (o.lane === sim.lane && (!nearestJump || dist < nearestJump.dist)) nearestJump = { lane: o.lane, dist };
    } else if (SLIDEABLE.has(o.kind)) {
      for (const lane of o.lanes) cost[lane] += weight + late(lane);
      if (o.lanes.includes(sim.lane) && (!nearestSlide || dist < nearestSlide.dist)) nearestSlide = { lanes: o.lanes, dist };
    } else for (const lane of o.lanes) cost[lane] += 100 * weight;
  }
  for (const item of sim.run.items) {
    if (item.segment !== seg || item.z <= z || item.z > z + LOOKAHEAD) continue;
    cost[item.lane] -= 0.6;
  }
  for (const door of LAYOUT.doors) {
    if (door.segment !== seg || door.z <= z || door.z > z + LOOKAHEAD) continue;
    const eta = (door.z - z) / speed;
    const open = openDoorLane(door, sim.clockSeconds + eta);
    for (const lane of LANES) if (lane !== open) cost[lane] += 100;
  }
  for (const zone of LAYOUT.gazes) {
    if (zone.segment !== seg || z > zone.z + zone.length || z < zone.z - 8) continue;
    // 視線每 1.5 秒換一條線：預測從現在到走出區域這段時間，視線會掃到哪些線（每 0.05 秒取一次）
    const enter = Math.max(0, (zone.z - z) / speed);
    const exit = (zone.z + zone.length - z) / speed;
    const seen = new Set<Lane>();
    for (let t = enter; t <= exit + 0.05; t += 0.05) seen.add(gazeLane(zone, sim.clockSeconds + t));
    for (const lane of seen) gaze[lane] += 40;
    // 換兩條線會在接下來約 0.35 秒內經過中線：那段時間中線在視線區裡又被看著，就不能這樣換
    for (let t = 0; t <= 0.35; t += 0.05) {
      const at = z + speed * t;
      if (at >= zone.z && at <= zone.z + zone.length && gazeLane(zone, sim.clockSeconds + t) === 0) crossRisk = 40;
    }
  }
  for (const lane of LANES) {
    cost[lane] += gaze[lane];
    if (Math.abs(lane - sim.lane) === 2) cost[lane] += crossRisk;
  }
  for (const lane of LANES) cost[lane] += 0.1 * Math.abs(lane - sim.lane);

  let best = sim.lane;
  for (const lane of LANES) if (cost[lane] < cost[best]) best = lane;

  if (best !== sim.lane && sim.jumpTick === 0 && sim.slideTick === 0) return { lane: best > sim.lane ? 1 : -1 };
  // 滑行 0.6 秒、判定取中段：障礙在 0.18–0.3 秒後到時開始滑，越過時正好在中段
  if (nearestSlide && nearestSlide.lanes.includes(sim.lane) && nearestSlide.dist <= speed * 0.3 && nearestSlide.dist >= speed * 0.18) {
    return { slide: true };
  }
  // 跳躍 0.5 秒、判定取中段（0.3–0.7）：障礙在 0.17–0.25 秒後到時起跳
  if (nearestJump && nearestJump.lane === sim.lane && nearestJump.dist <= speed * 0.25 && nearestJump.dist >= speed * 0.17) {
    return { jump: true };
  }
  return {};
}

/** 套用一個動作 */
export function applyAction(sim: Sim, action: Action) {
  if (action.swipe) sim.swipe(action.swipe);
  if (action.lane) sim.moveLane(action.lane);
  if (action.jump) sim.jump();
  if (action.slide) sim.slide();
}

/** 用自動駕駛跑完一局（測試用）。每 1/120 秒決定一次；滑動脫身馬上滑完 */
export function playAutopilot(sim: Sim, maxTicks = 200 * TICKS_PER_SECOND) {
  for (let i = 0; i < maxTicks && !sim.over; i++) {
    applyAction(sim, autopilotAction(sim));
    sim.step();
  }
  return sim.result;
}

export { STEP };
