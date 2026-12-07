/**
 * 和尚端湯上塔的數值設定。物理、計分、鏡頭、特效上限都集中在這裡，
 * 對應 docs/acceptance/monk-soup-tower.md 的 B、C、D、F、G、H 組。
 * 純邏輯，不依賴 three.js 與 DOM（驗收 Q2）。數值是遊戲化設定，試玩後再微調。
 */

/** 固定時間步長（秒）：60 Hz（B6） */
export const STEP = 1 / 60;
export const TICKS_PER_SECOND = 60;

/** 一局 5 層（A5） */
export const FLOORS = 5;

/** 畫線（B1–B3） */
export const DRAW = {
  /** 起點要在和尚腳下幾單位內 */
  startRadius: 0.9,
  /** 樓梯口金色圓圈的半徑（第 3 版 0.55） */
  goalRadius: 0.55,
  /** 放開後每隔幾單位取一點 */
  resample: 0.3,
  /** 模擬用的細分間距（平滑曲線上每隔幾單位一點） */
  fine: 0.05,
  /** 一條線最多幾個原始點（避免手指在原地畫圈畫出幾萬個點） */
  maxRawPoints: 2000,
} as const;

/**
 * 走路（B5–B7，第 3 版）：每一段的走路速度 ＝ 畫那一段的速度（0.3 單位視窗平均）× 0.45，限制在 0.8～3.0；
 * 加減速每秒最多 4 單位／秒，出發用 0.25 秒起步。2× 快轉拿掉（第 47 題）。
 */
export const WALK = {
  /** 畫線速度 → 走路速度的倍率 */
  gain: 0.45,
  min: 0.8,
  max: 3.0,
  /** 算畫線速度用的視窗（沿線長度） */
  span: 0.3,
  /** 加減速上限（單位／秒²） */
  accel: 4,
  /** 起步秒數：出發後 0.25 秒內線性起步到路線速度 */
  startSeconds: 0.25,
} as const;

/** 步伐牌（B26）：徐行 < 1.2、快步 1.2～1.8、小跑 1.8～2.4、疾奔 ≥ 2.4；邊界屬於較快的一段 */
export const PACE = { thresholds: [1.2, 1.8, 2.4] } as const;

/** 湯面（B8–B12，第 3 版） */
export const SOUP = {
  /** 彈簧與阻尼 */
  k: 30,
  c: 3.4,
  /** 灑出門檻（rad）：超過就灑一次 */
  thetaMax: 0.42,
  /** 一次灑幾（千分比，6%） */
  spillAmount: 60,
  /** 灑完湯面回彈到門檻的幾成 */
  spillRebound: 0.35,
  /** 兩次灑之間至少隔幾秒 */
  spillCooldown: 0.3,
  /** 驅動 a 的增益：轉彎 v²×曲率×9、坡度變化、前後加減速（起步） */
  turnGain: 9,
  slopeGain: 3,
  accelGain: 1.5,
  /** 滑區：a × 2、c × 0.5（B9） */
  slipA: 2,
  slipC: 0.5,
  /** 每經過一級階梯 a 加 6（B10）：在 stepPulse 秒內施加 */
  stepKick: 6,
  stepPulse: 0.1,
  /** 懸空木棧：每走 0.8 單位 a 加 3（B23） */
  bounceKick: 3,
  bounceEvery: 0.8,
  /** 停下後回平的判定（|θ| < 0.02） */
  settled: 0.02,
} as const;

/** 灑出的湯漬（B11） */
export const DECAL = {
  /** 湯漬半徑（單位），之後經過算滑區 */
  radius: 0.32,
  /** 兩灘湯漬至少隔多遠（連續灑的時候） */
  spacing: 0.45,
  /** 冒熱氣秒數 */
  steamSeconds: 3,
  /** 一層最多幾灘 */
  maxPerFloor: 24,
} as const;

/** 溫度與計分（C 組） */
export const TEMP = {
  /** 開局溫度（℃） */
  start: 80,
  /** 走路時每秒降幾度（用模擬時間；畫線、過層、暫停、墜落演出都不降，C1）。設計稿 0.8，實測路線比設計稿量的長 1.43 倍，2026-12-06 使用者決定改 0.4 */
  perSecond: 0.4,
  /** 低於這個溫度算涼掉 */
  cold: 50,
  /** 分段：≥70 熱騰騰、60–70 還很熱、50–60 溫溫的、<50 涼掉了 */
  hot: 70,
  warm: 60,
} as const;

export const SCORE = {
  max: 1000,
  /** 溫度係數：50℃ 時 0.5、80℃ 時 1.0；涼掉時 0.4（C3） */
  factorAt50: 0.5,
  coldFactor: 0.4,
  /** 評級門檻（邊界屬於較高的一級，C5）。設計稿暫定 720／600／420，實測後重訂 */
  grades: { S: 580, A: 480, B: 360 },
} as const;

/** 紀錄的上限（P5）：時間 1 秒～30 分鐘 */
export const LIMITS = { minTimeMs: 1000, maxTimeMs: 30 * 60 * 1000 } as const;

/** 這個總時間能不能上傳與分享（帳號同步和成績代碼共用同一個範圍） */
export const shareable = (timeMs: number): boolean => timeMs >= LIMITS.minTimeMs && timeMs <= LIMITS.maxTimeMs;

/** 塔的幾何（場景座標單位，每層各自以縮放 1 表示） */
export const TOWER = {
  /** 塔身半寬 */
  core: 3,
  /** 迴廊外緣 */
  rim: 5,
  /** 一層的高度 */
  levelHeight: 3.6,
  /** 第 1～5 層的外觀縮放（塔越高越窄；只影響外觀，判定都用縮放 1） */
  scale: [1.24, 1.12, 1.0, 0.9, 0.8],
  /** 架高平台的高度 */
  platformHeight: 0.5,
  /** 可走地面最窄處（D5） */
  minWidth: 1.1,
  /** 這一層的牆與塔身在遊戲中只畫到腰高（F4：畫線鏡頭看得到牆後的迴廊） */
  wallHeight: 1.1,
} as const;

/** 鏡頭（F4、F5、G1、G2、G7） */
export const CAMERA = {
  /** 畫線：整層近俯視，俯角 68°、垂直視角 36°，水平放進 11.5 單位 */
  draw: { tilt: 68, fov: 36, width: 11.5, target: [0, 0, 0.35] as const },
  /**
   * 走路：和尚後方 3.7、往塔外 2.2、高 2.4，看和尚前方 2.0；垂直視角 50；跟隨每秒 3 的指數平滑；離塔心 1.6 以內沿用上一個「往外」方向。
   * 規格原本是 3.0／1.9／1.95／1.8，和尚放大 1.25 倍後擋住前方的路，距離跟著拉開（偏離清單）。
   */
  walk: { behind: 3.7, outward: 2.2, height: 2.4, ahead: 2.0, lookY: 0.4, fov: 50, keepRadius: 1.6, follow: 3 },
  /** 墜落：正面特寫在和尚前方 4.2、略偏塔外 0.9、高 1.7；0.55 秒後切到塔外跟著往下掉 */
  fall: { front: 4.2, side: 0.9, height: 1.7, fov: 46, closeSeconds: 0.55 },
  /** 鏡頭離任何碰撞體至少多遠（R6） */
  clearance: 0.25,
  /** 出發時從畫線鏡頭移到跟拍的秒數 */
  toWalkSeconds: 0.7,
  /** 過層：繞塔螺旋上升 */
  climbSeconds: 1.6,
  /** 減少動態效果時的過層停頓（鏡頭直接切換，牌子只淡入） */
  climbReducedSeconds: 0.5,
} as const;

/** 擋住和尚的柱子（F6）：在鏡頭到和尚的連線 0.75＋柱寬一半以內、比和尚近，0.1 秒內淡到 25% */
export const FADE = { margin: 0.75, opacity: 0.25, seconds: 0.1 } as const;

/** 腳印（B25）：每走 1 秒一對腳印＋秒數，標籤在線外側 */
export const TICKS = { labelOffset: 0.42 } as const;

/** 定時風（B17、B18，第 3 版只留風，只在第 4、5 層）。時鐘在按出發時歸零：每 5 秒吹 2 秒（第 2～4 秒） */
export const MECH = {
  wind: { period: 5, from: 2, to: 4, push: 4 },
  /** 畫線時風反覆播放：沒畫線時三個週期；畫了線是 max(兩個週期, 路線走完秒數 + 0.6) */
  loopTail: 0.6,
  /** 畫線時風聲的音量（M6） */
  drawVolume: 0.3,
} as const;

/** 失修（B15、B16）：腐板在同一片上累積停留 0.65 秒就塌（第 54 題） */
export const DECAY = { rotSeconds: 0.65 } as const;

/** 差一點（B19、B20）：離破洞／外緣 0.35 以內，或 |θ| 到門檻的 85%；每層最多 3 次、兩次至少隔 1.2 秒；慢動作 0.55 秒、0.25 倍速、前後 0.15 秒漸變 */
export const NEAR = { margin: 0.35, tiltRatio: 0.85, perFloor: 3, gap: 1.2, seconds: 0.55, scale: 0.25, ease: 0.15 } as const;

/** 規則版本：成績代碼、同步請求都帶著，第 1、2 版的成績不混進來（J3、P12） */
export const RULES_VERSION = 3;

/** 畫面安全區（D7）：390×844 的手機畫面，上方 HUD 140 px、下方按鈕 100 px */
export const SAFE = { width: 390, height: 844, top: 140, bottom: 100 } as const;

/** 層數牌（G1）：淡入、停、淡出 */
export const CARD = { fadeIn: 0.3, hold: 0.8, fadeOut: 0.3 } as const;

/** 結局動畫（G7、G9） */
export const ENDING = {
  /**
   * 摔下去：先慢動作 0.55 秒（正面特寫），之後的墜落演出由場景決定，沒入雲海或停下（landed）後 0.6 秒出結果卡。
   * fallMaxSeconds 只是場景沒回報時的保底（例如分頁被丟到背景），不是演出長度：從屋簷一路滾下去的墜落要將近 12 秒才沒入雲海（Codex 第 3 版審查第 4 輪）
   */
  fallCloseSeconds: 0.55,
  fallMaxSeconds: 16,
  fallAfterSea: 0.6,
  /** 減少動態效果時：畫面淡出 0.6 秒後顯示結果 */
  fallReducedSeconds: 0.6,
  /** 湯灑光：停一下再結算 */
  emptySeconds: 0.8,
  /** 送達塔頂：鐘晃、塔剎發光的時間，之後顯示結算 */
  summitSeconds: 1.6,
  /** 分數跑動毫秒數 */
  countUpMs: 1200,
} as const;

/** 特效上限（G2、H6） */
export const FX = {
  /** 湯滴飛出的秒數 */
  dropSeconds: 0.4,
  /** 同時存在的湯滴上限 */
  maxDrops: 24,
} as const;

/** 畫質（H4、H5） */
export const QUALITY = {
  maxPixelRatio: 1.5,
  shadowMapSize: 1024,
  /** 連續幾秒低於幾 fps 就降畫質 */
  lowFps: 40,
  lowFpsSeconds: 2,
  /** 效能預算 */
  maxDrawCalls: 100,
  maxTriangles: 50_000,
} as const;

/** 隨機模式的塔號範圍 */
export const SEED = { min: 1, max: 999_999 } as const;
