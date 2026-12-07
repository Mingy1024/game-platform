import { FLAVORS, ORDERS, type FlavorId, type Topping } from "./config";

/**
 * 點單產生（D1–D6）。每局一個種子；點單、催單、落點隨機各用一條獨立的亂數，
 * 所以催單出不出現不會改變點單序列（D6），同一個種子同樣的輸入結果完全相同（B5、D1）。
 */

/** mulberry32：小而快的帶種子亂數，回傳 0～1 */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 三條亂數的種子偏移 */
export const STREAM = { orders: 0, nag: 0x9e3779b9, landing: 0x85ebca6b } as const;
export const stream = (seed: number, offset: number) => rng((seed ^ offset) >>> 0);

export type Order = {
  /** 第幾份（從 1 起，也是「內用 NN」的號碼） */
  no: number;
  flavor: FlavorId;
  weight: number;
  toppings: readonly Topping[];
  /** 火力 1～3 格 */
  fire: 1 | 2 | 3;
};

/** 第 index 份（從 0 起）的點單：前 3 份只從原味、蔥花、玉米抽，火力 1 或 2；之後六種口味、火力 1～3 */
export function nextOrder(index: number, random: () => number): Order {
  const easy = index < ORDERS.easyCount;
  const pool = easy ? ORDERS.easyFlavors : FLAVORS.length;
  const flavor = FLAVORS[Math.min(pool - 1, Math.floor(random() * pool))]!;
  const fires = easy ? ORDERS.easyFireMax : ORDERS.fireMax;
  const fire = (1 + Math.min(fires - 1, Math.floor(random() * fires))) as 1 | 2 | 3;
  return { no: index + 1, flavor: flavor.id, weight: flavor.weight, toppings: flavor.toppings, fire };
}

/** 這份會不會催單、催哪一句（D5）。null 表示不催 */
export function nagFor(random: () => number): number | null {
  const roll = random();
  const line = Math.min(ORDERS.nagLines - 1, Math.floor(random() * ORDERS.nagLines));
  return roll < ORDERS.nagChance ? line : null;
}

/** 新的一局的種子 */
export const newSeed = () => (Math.floor(Math.random() * 0xffffffff) >>> 0) || 1;
