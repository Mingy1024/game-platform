/**
 * 早餐店翻蛋餅的數值設定。物理、計分、時間、特效時長都集中在這裡，
 * 對應 docs/acceptance/egg-crepe-flip.md 的 B、C、D、G 組。
 * 純邏輯，不依賴 three.js 與 DOM（驗收 Q2）。數值是遊戲化設定，真機試玩後再微調（先改驗收清單與設計稿）。
 */

/** 固定時間步長（秒）：60 Hz */
export const STEP = 1 / 60;
/**
 * 一格畫面最多推進幾秒。切到背景時遊戲已經暫停，這個上限只防極端情況；
 * 前景卡住 2 秒也照實際時間補算（固定步長），倒數不會變慢、一局不會被拉長（Codex 審查第 3 輪）
 */
export const MAX_FRAME_SECONDS = 5;

/** 規則版本：成績代碼與同步請求都帶著，之後改規則時舊資料分得出來 */
export const RULES_VERSION = 1 as const;

/** 一局（C11） */
export const ROUND = {
  /** 一局秒數 */
  seconds: 90,
  /** 成功後上盤動畫（計時照走） */
  plateSeconds: 3.4,
  /** 失敗停留 */
  failSeconds: 1.3,
  /** 最後幾秒計時變紅（F8、G9） */
  lowSeconds: 10,
  /** 最後幾秒有倒數音效（M2） */
  countdownSeconds: 3,
} as const;

/** 力道（B1、E3） */
export const POWER = {
  /** 按住每秒增加 */
  chargeRate: 1.1,
  /** 上限 */
  max: 1.5,
} as const;

/** 翻轉物理（B2–B10） */
export const FLIP = {
  /** 轉角 = 180° × k² */
  baseRotation: 180,
  /** 飛高 = 1.7 × k（鍋寬單位） */
  heightPerK: 1.7,
  /** 落點偏移：k ≤ 1 時 (k − 1) × 1.1、k > 1 時 (k − 1) × 2.2（2026-12-07 使用者決定，見偏離清單） */
  offsetLight: 1.1,
  offsetHeavy: 2.2,
  /** 另加 ±0.07 均勻隨機 */
  jitter: 0.07,
  /** 空中時間 = 0.55 + 0.35 × k 秒 */
  airBase: 0.55,
  airPerK: 0.35,
  /** 鍋子半徑（判定單位） */
  panRadius: 1,
  /** 飛出鍋外：|偏移| > 半徑 − 0.12 */
  outMargin: 0.12,
  /** 折到了：轉角 < 120° */
  foldBelow: 120,
  /** 轉過頭：轉角 > 240° */
  overAbove: 240,
} as const;

/** 熟度（B11、C1–C3、C7）。0 生、1.0 金黃、1.5 燒焦 */
export const DONENESS = {
  /** 火力 1～3 格每秒增加的熟度（索引 0 不用） */
  rate: [0, 0.11, 0.15, 0.2] as const,
  goldLow: 0.85,
  goldHigh: 1.1,
  rawBelow: 0.35,
  burnAt: 1.5,
  /** 熟度分為 0 時，低於這個值顯示「還沒熟」，否則「燒焦」 */
  rawLabelBelow: 0.5,
  /** 熟度 0.6 起表面鼓泡、1.2 起冒煙（G2，畫面用） */
  bubblesFrom: 0.6,
  smokeFrom: 1.2,
} as const;

/** 計分（C1–C10） */
export const SCORE = {
  doneMax: 60,
  angleMax: 25,
  /** |轉角 − 180°| ≤ 10° 滿分，10–60° 線性降到 0 */
  angleFull: 10,
  angleZero: 60,
  landingMax: 15,
  /** 評語門檻 */
  perfect: 95,
  great: 80,
  /** 連續加成：基本分 ≥ 80 才算連續 */
  streakMin: 80,
  /** 連續第 3 份起 ×1.2、第 5 份起 ×1.5 */
  streakTiers: [
    { from: 5, multiplier: 1.5 },
    { from: 3, multiplier: 1.2 },
  ] as const,
  /** 每份最多 */
  dishMax: 150,
} as const;

/** 點單（D2、D3、D5） */
export const ORDERS = {
  /** 前幾份比較好翻 */
  easyCount: 3,
  /** 前 3 份的口味（FLAVORS 的索引）與火力 */
  easyFlavors: 3,
  easyFireMax: 2,
  fireMax: 3,
  /** 老闆娘催單：下鍋後幾秒、機率、顯示幾秒 */
  nagDelay: 0.9,
  nagChance: 0.45,
  nagSeconds: 1.8,
  nagLines: 4,
} as const;

/** 口味與重量（B15） */
export const FLAVORS = [
  { id: "plain", weight: 1.0, toppings: [] },
  { id: "scallion", weight: 1.02, toppings: ["scallion"] },
  { id: "corn", weight: 1.1, toppings: ["corn"] },
  { id: "cheese", weight: 1.12, toppings: ["cheese"] },
  { id: "bacon", weight: 1.18, toppings: ["bacon"] },
  { id: "baconCheese", weight: 1.28, toppings: ["bacon", "cheese"] },
] as const satisfies readonly { id: string; weight: number; toppings: readonly Topping[] }[];
export type Topping = "scallion" | "corn" | "cheese" | "bacon";
export type FlavorId = (typeof FLAVORS)[number]["id"];

/** 動畫時長（G 組；畫面與測試共用） */
export const ANIM = {
  spawnSeconds: 0.2,
  squashSeconds: 0.08,
  stampPopSeconds: 0.22,
  stampHoldSeconds: 1.1,
  /** 上盤分段（從落鍋算起） */
  plate: {
    toppingFrom: 0.25,
    toppingTo: 0.82,
    cheeseMelt: 0.3,
    rollFrom: 0.85,
    rollTo: 1.65,
    cutFrom: 1.7,
    cutTo: 2.2,
    cutEach: 0.12,
    cutGap: 0.035,
    standFrom: 2.22,
    standTo: 2.9,
    slideAt: 3.4,
    reducedFade: 0.3,
  },
  lowPulseScale: 1.08,
  endDimSeconds: 0.3,
  countUpSeconds: 0.8,
} as const;

/** 結算數字的合理範圍（J3、P5）：90 秒最多幾份（失敗最快約 1.9 秒一份） */
export const LIMITS = {
  maxDishes: 60,
  maxScore: 9000,
} as const;

/** 操作方式（E10）：甩手機、按住畫面、電腦（滑鼠或空白鍵） */
export const INPUTS = ["motion", "hold", "desktop"] as const;
export type InputKind = (typeof INPUTS)[number];
export const isInputKind = (value: unknown): value is InputKind => typeof value === "string" && (INPUTS as readonly string[]).includes(value);
