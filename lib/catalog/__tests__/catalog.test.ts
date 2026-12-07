import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { zhTW } from "../../i18n/dictionaries/zh-TW";
import { getActiveCategories, getFeaturedGame, getGameBySlug, getPublishedGames } from "../catalog";

describe("A1 A2 目錄：精準停車、下班逃離辦公室、礦坑大逃亡、和尚端湯上塔與早餐店翻蛋餅", () => {
  it("五款；和尚端湯上塔是益智、休閒，其他都是反應、休閒", () => {
    const games = getPublishedGames();
    expect(games.map((game) => game.slug).sort()).toEqual(["egg-crepe-flip", "mine-descent", "monk-soup-tower", "office-escape", "precise-stop"]);
    for (const game of games) expect(game.categories).toEqual(game.slug === "monk-soup-tower" ? ["puzzle", "casual"] : ["reflex", "casual"]);
    expect(getActiveCategories().map((category) => category.slug)).toEqual(["puzzle", "reflex", "casual"]);
  });

  it("A2 首頁主打是早餐店翻蛋餅，其他遊戲都不是主打", () => {
    expect(getFeaturedGame()?.slug).toBe("egg-crepe-flip");
    expect(getPublishedGames().filter((game) => game.featured).map((game) => game.slug)).toEqual(["egg-crepe-flip"]);
  });

  it("舊的三款都不在目錄裡", () => {
    for (const slug of ["tap-targets", "lane-dodge", "memory-pairs"]) expect(getGameBySlug(slug)).toBeUndefined();
  });

  it("封面與主視覺檔案存在且是 WebP", () => {
    for (const slug of ["precise-stop", "office-escape", "mine-descent", "monk-soup-tower", "egg-crepe-flip"]) {
      const { cover, hero } = getGameBySlug(slug)!;
      for (const file of [cover, hero]) {
        expect(file).toMatch(/\.webp$/);
        expect(existsSync(join(process.cwd(), "public", file))).toBe(true);
      }
    }
  });

  it("有玩法說明和常見問題", () => {
    expect(zhTW.preciseStop.howTo.steps).toHaveLength(3);
    expect(zhTW.preciseStop.faq.items.length).toBeGreaterThanOrEqual(3);
    expect(zhTW.officeEscape.howTo.steps).toHaveLength(3);
    expect(zhTW.officeEscape.faq.items.length).toBeGreaterThanOrEqual(3);
    expect(zhTW.mineDescent.howTo.steps).toHaveLength(3);
    expect(zhTW.mineDescent.faq.items.length).toBeGreaterThanOrEqual(3);
    expect(zhTW.monkSoupTower.howTo.steps).toHaveLength(3);
    expect(zhTW.monkSoupTower.faq.items.length).toBeGreaterThanOrEqual(3);
    expect(zhTW.eggCrepeFlip.howTo.steps).toHaveLength(3);
    expect(zhTW.eggCrepeFlip.faq.items.length).toBeGreaterThanOrEqual(3);
  });
});
