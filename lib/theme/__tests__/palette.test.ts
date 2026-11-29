import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { palette, paletteTokens } from "../palette";

const css = readFileSync(new URL("../../../app/assets/css/tokens.css", import.meta.url), "utf8");

/** 讀出 tokens.css 裡某個變數的色碼（變數指到另一個變數時跟著找下去） */
function tokenValue(name: string, depth = 0): string {
  const match = css.match(new RegExp(`${name}:\\s*([^;]+);`));
  if (!match) throw new Error(`tokens.css 找不到 ${name}`);
  const value = match[1]!.trim();
  const ref = value.match(/^var\((--[\w-]+)\)$/);
  if (ref && depth < 5) return tokenValue(ref[1]!, depth + 1);
  return value.toLowerCase();
}

describe("成績圖色碼和 tokens.css 一致", () => {
  it.each(Object.keys(palette) as (keyof typeof palette)[])("%s", (key) => {
    expect(palette[key].toLowerCase()).toBe(tokenValue(paletteTokens[key]));
  });
});
