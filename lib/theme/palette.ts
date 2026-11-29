/**
 * 給沒辦法讀 CSS 變數的地方用的色碼（伺服器端用 satori 畫的成績圖）。
 *
 * 每個值都對應 app/assets/css/tokens.css 的一個變數（paletteTokens），
 * lib/theme/__tests__/palette.test.ts 會檢查兩邊一致：換色時改 tokens.css，再把這裡改成一樣的值。
 */
export const palette = {
  white: "#fff",
  cream: "#fff7f0",
  hero: "#f6dfce",
  ink: "#4c2c24",
  dim: "#765345",
  line: "#cfad96",
  action: "#a93b25",
  medalGold: "#f2c14e",
} as const;

/** palette 的 key 對應到 tokens.css 的哪個變數（測試用） */
export const paletteTokens: Record<keyof typeof palette, string> = {
  white: "--palette-white",
  cream: "--ground",
  hero: "--hero",
  ink: "--ink",
  dim: "--dim",
  line: "--line",
  action: "--action",
  medalGold: "--medal-1",
};
