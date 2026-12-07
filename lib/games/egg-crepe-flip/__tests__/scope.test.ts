import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { getGameBySlug } from "@/lib/catalog/catalog";
import { INPUTS } from "../config";

/** 範圍與資產的檢查（A、H、Q、S 組）：讀原始碼與檔案，不跑遊戲 */
const root = process.cwd();
const walk = (dir: string): string[] =>
  readdirSync(join(root, dir)).flatMap((name) => {
    const path = join(dir, name);
    if (name === "__tests__") return [];
    return statSync(join(root, path)).isDirectory() ? walk(path) : [path];
  });
const read = (file: string) => readFileSync(join(root, file), "utf8");
const NO_COMMENT = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/<!--[\s\S]*?-->/g, "").replace(/^\s*\/\/.*$/gm, "");
const libFiles = [...walk("lib/games/egg-crepe-flip"), "lib/input/motion.ts"].filter((f) => f.endsWith(".ts"));
const gameFiles = [...libFiles, ...walk("app/games/egg-crepe-flip"), ...walk("app/components/egg-crepe-flip")].filter((f) => /\.(ts|vue)$/.test(f));

describe("A 範圍", () => {
  it("A1 A2 目錄有這款、分類休閒＋反應、首頁主打；和尚端湯上塔不再主打", () => {
    const game = getGameBySlug("egg-crepe-flip");
    expect(game).toBeDefined();
    expect(game!.categories).toEqual(expect.arrayContaining(["casual", "reflex"]));
    expect(game!.featured).toBe(true);
    expect(getGameBySlug("monk-soup-tower")!.featured).toBe(false);
  });
  it("A3 沒做「這次不做」的項目：震動、熟度條、今日挑戰、稱號", () => {
    for (const file of gameFiles) {
      const code = NO_COMMENT(read(file));
      expect(code, file).not.toMatch(/vibrate|dailySeed|taiwanDateKey\(Date|donenessBar|title_badge/i);
    }
  });
  it("A5 不載入 Phaser", () => {
    for (const file of gameFiles) expect(NO_COMMENT(read(file)), file).not.toMatch(/from "phaser"|import\("phaser"\)/);
  });
});

describe("Q2 Q3 S1 純邏輯放在 lib、不依賴 three.js 與 DOM", () => {
  it("lib/games/egg-crepe-flip 與 lib/input/motion.ts 沒有引用 three 或 document", () => {
    for (const file of libFiles) {
      const code = NO_COMMENT(read(file));
      expect(code, file).not.toMatch(/from "three"/);
      expect(code, file).not.toMatch(/\bdocument\./);
    }
  });
  it("Q3 計分公式不寫在 .vue 或 server/", () => {
    const files = [...walk("app/components/egg-crepe-flip"), ...walk("server/api/games/egg-crepe-flip"), "server/utils/egg-crepe-flip-records.ts"];
    for (const file of files) expect(NO_COMMENT(read(file)), file).not.toMatch(/180\s*\*\s*k|1\.7\s*\*|0\.55\s*\+\s*0\.35/);
  });
  it("Q4 沒有參考作品的名稱", () => {
    for (const file of gameFiles) expect(read(file), file).not.toMatch(/Flippy|Pancake|Pan Master/i);
  });
  it("E10 操作方式三種", () => {
    expect(INPUTS).toEqual(["motion", "hold", "desktop"]);
  });
});

describe("H 美術與資源", () => {
  it("H1 背景 WebP 約 65 KB；封面、主視覺在 public/games/egg-crepe-flip/0.1.0", () => {
    const bg = "public/games/egg-crepe-flip/0.1.0/art/bg.webp";
    expect(statSync(join(root, bg)).size).toBeLessThan(120_000);
    for (const name of ["hero.webp", "cover.webp"]) expect(existsSync(join(root, "public/games/egg-crepe-flip/0.1.0", name)), name).toBe(true);
  });
  it("H2 全部程式建模，不載入模型檔", () => {
    for (const file of gameFiles) expect(NO_COMMENT(read(file)), file).not.toMatch(/GLTFLoader|OBJLoader|\.glb|\.gltf|\.obj"/);
  });
  it("H3 H5 網格 13 × 72、貼圖 512；倍率最多 2、陰影 1024", () => {
    const model = read("app/games/egg-crepe-flip/crepe-model.ts");
    expect(model).toMatch(/RINGS = 13/);
    expect(model).toMatch(/SEGS = 72/);
    expect(model).toMatch(/TEX = 512/);
    expect(model).toMatch(/<= 0\.03/);
    const scene = read("app/games/egg-crepe-flip/scene.ts");
    expect(scene).toMatch(/maxRatio: 2/);
    expect(scene).toMatch(/shadowMap: 1024/);
    expect(scene).toMatch(/PCFShadowMap/);
    expect(scene).toMatch(/FLAMES = 22/);
  });
  it("H6 連續 2 秒低於 40 fps 關陰影、倍率 1", () => {
    expect(read("app/games/egg-crepe-flip/scene.ts")).toMatch(/lowFps: 40, lowFpsSeconds: 2/);
  });
  it("H9 three.js 只在遊戲畫面載入；開發掛勾只在 dev", () => {
    for (const file of walk("app/components/egg-crepe-flip")) {
      const code = NO_COMMENT(read(file));
      expect(code, file).not.toMatch(/from "three"/);
      if (code.includes("__eggCrepeFlip")) expect(code, file).toMatch(/import\.meta\.dev/);
    }
    expect(read("app/components/egg-crepe-flip/EggCrepeFlipExperience.vue")).toMatch(/import\("\.\/game\/CrepeStage\.vue"\)/);
    for (const file of gameFiles) expect(read(file), file).not.toMatch(/__crepeTest/);
  });
});
