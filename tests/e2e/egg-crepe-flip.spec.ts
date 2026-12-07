import { expect, hydratedPage, randomIp, test, type Browser, type BrowserContext, type Page } from "./fixtures";

/**
 * 早餐店翻蛋餅（驗收清單 docs/acceptance/egg-crepe-flip.md）。
 * 遊戲掛勾（只在開發版）：window.__eggCrepeFlip = { session（EggCrepeSession）, scene（stats）, sound, input（ref）, setInput }。
 * 手機專案（Pixel 7）的 Chromium 有 DeviceMotionEvent、requestPermission 回 "prompt"：會走甩手機版（先出現開局提醒），
 * 但無頭瀏覽器不會送 devicemotion，開始後 1 秒改成按住（E4）。甩動用合成的 DeviceMotionEvent 測。
 */
const GAME = "/games/egg-crepe-flip";
const ORIGIN = "http://localhost:3000";
const RECORDS = "/api/games/egg-crepe-flip/records";
const LB = "/api/games/egg-crepe-flip/leaderboard";
const LOCAL = "game-station:egg-crepe-flip:v1";

type Snapshot = {
  phase: string;
  started: boolean;
  timeLeft: number;
  score: number;
  doneness: number;
  holding: boolean;
  charge: number;
  dishes: number;
  phaseTime: number;
  order: { no: number; flavor: string; fire: number };
  landing: { verdict: string; points: number } | null;
  air: { throw: { rotation: number } } | null;
  result: { score: number; dishes: number; perfects: number; longestStreak: number; input: string } | null;
};
type Hook = {
  session: { autopilot: boolean; timeScale: number; input: string; snapshot(): Snapshot; press(): boolean; release(): boolean; flip(p: number): boolean; cancelHold(): void };
  scene: { stats: { calls: number; triangles: number; shadows: boolean; pixelRatio: number; smoke: number; pieces: number; crepe: boolean } };
  sound: { log: { name: string }[]; state: Record<string, unknown> & { active: boolean } };
  input: { value: string };
};
declare global {
  interface Window {
    __eggCrepeFlip: Hook;
  }
}

const unique = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
const snap = (page: Page) => page.evaluate(() => window.__eggCrepeFlip.session.snapshot());
const phase = async (page: Page) => (await snap(page)).phase;

function watchConsole(page: Page): string[] {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (!["error", "warning"].includes(message.type())) return;
    const text = message.text();
    if (text.includes("GL Driver Message") || text.includes("GPU stall due to ReadPixels")) return;
    problems.push(`${message.type()}: ${text}`);
  });
  page.on("pageerror", (error) => problems.push(`pageerror: ${String(error)}`));
  return problems;
}

/** 進遊戲畫面，等到可以翻（手機版先關掉開局提醒） */
async function enter(page: Page, path = GAME) {
  await page.goto(path);
  await page.getByTestId("depart").click();
  await expect(page.getByTestId("hud")).toBeVisible({ timeout: 60_000 });
  await page.waitForFunction(() => window.__eggCrepeFlip !== undefined);
  // 觸控裝置：感測器權限的結果是非同步的，等開局提醒出現再關掉（拒絕權限時不會出現，等到逾時就算）
  const touch = await page.evaluate(() => navigator.maxTouchPoints > 0 && matchMedia("(pointer: coarse)").matches);
  if (touch) {
    const calibrate = page.getByTestId("calibrate-start");
    if (await calibrate.waitFor({ timeout: 3000 }).then(() => true, () => false)) await calibrate.click();
  }
}

/** 自動玩完一局，停在結算 */
async function playToFinal(page: Page, scale = 12) {
  await page.evaluate((s) => {
    const session = window.__eggCrepeFlip.session;
    session.autopilot = true;
    session.timeScale = s;
    session.press();
    session.cancelHold();
  }, scale);
  await expect(page.getByTestId("final-panel")).toBeVisible({ timeout: 120_000 });
}

/** 一直送靜止的重力讀數（約 60 Hz），讓「1 秒收不到資料」不會觸發；shake() 只改變往上的加速度 */
async function feedMotion(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __extra: number };
    w.__extra = 0;
    setInterval(() => window.dispatchEvent(new DeviceMotionEvent("devicemotion", { accelerationIncludingGravity: { x: 0, y: 9.8 + w.__extra, z: 0 }, interval: 16 })), 16);
  });
}

/** 合成一次甩動：往上加速度在約 0.15 秒內升到 peak 再回到 0 */
async function shake(page: Page, peak: number) {
  await page.evaluate(async (p) => {
    const w = window as unknown as { __extra: number };
    const sleep = () => new Promise((r) => setTimeout(r, 16));
    for (let i = 0; i <= 8; i++) {
      w.__extra = p * Math.sin((i / 8) * Math.PI);
      await sleep();
    }
    w.__extra = 0;
  }, peak);
}

async function openLink(page: Page, link: string) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await page.goto(link, { timeout: 25_000 });
      return;
    } catch (error) {
      if (attempt === 2) throw error;
    }
  }
}

test.describe("目錄、介紹頁與整頁切換", () => {
  test("A1 A2 A4 I1 I2 首頁主打、全部遊戲、反應與休閒分類找得到；介紹頁只有一顆出發鈕、只有一個廣告版位", async ({ page }) => {
    const problems = watchConsole(page);
    await page.goto("/");
    await expect(page.locator(`a[href="${GAME}"]`).first()).toBeAttached();
    for (const path of ["/games", "/categories/reflex", "/categories/casual"]) {
      await page.goto(path);
      await expect(page.locator(`a[href="${GAME}"]`).first(), path).toBeAttached();
    }
    await page.goto(GAME);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("早餐店翻蛋餅");
    await expect(page.getByTestId("hero")).toBeVisible();
    await expect(page.getByTestId("depart")).toHaveCount(1);
    await expect(page.getByTestId("records-card")).toBeVisible();
    for (const id of ["howto", "scoring", "faq"]) await expect(page.getByTestId(id)).toBeVisible();
    const order = await page.evaluate(() => {
      const top = (sel: string) => document.querySelector(sel)!.getBoundingClientRect().top;
      const ads = document.querySelectorAll("[data-ad-slot], [data-slot-id]");
      return { ads: ads.length, howto: top("[data-testid=howto]"), ad: ads[0] ? ads[0].getBoundingClientRect().top : -1, scoring: top("[data-testid=scoring]") };
    });
    expect(order.ads).toBe(1);
    expect(order.ad).toBeGreaterThan(order.howto);
    expect(order.ad).toBeLessThan(order.scoring);
    await expect(page.getByTestId("game-stage")).toHaveCount(0);
    expect(problems).toEqual([]);
  });

  test("I3 I4 I5 I6 只有出發鈕能開始；整頁切換、網址不變；返回鍵、暫停選單、結算都回介紹頁；重新整理回介紹；遊戲畫面沒有選單與廣告", async ({ page }) => {
    const problems = watchConsole(page);
    await page.goto(GAME);
    await page.getByTestId("hero").click();
    await expect(page.getByTestId("game-stage")).toHaveCount(0);
    await enter(page);
    await expect(page).toHaveURL(GAME);
    await expect(page.locator("header").first()).toBeHidden();
    await expect(page.getByTestId("game-stage").locator("[data-ad-slot], [data-slot-id]")).toHaveCount(0);
    await page.goBack();
    await expect(page.getByTestId("departure-board")).toBeVisible();
    await expect(page.getByTestId("game-stage")).toHaveCount(0);
    await enter(page);
    await page.reload();
    await expect(page.getByTestId("departure-board")).toBeVisible();
    await expect(page.getByTestId("game-stage")).toHaveCount(0);
    await enter(page);
    await page.keyboard.press("Escape");
    await page.getByTestId("pause-back").click();
    await expect(page.getByTestId("departure-board")).toBeVisible();
    await enter(page);
    await playToFinal(page);
    await page.getByTestId("back-to-intro-button").click();
    await expect(page.getByTestId("departure-board")).toBeVisible();
    expect(problems).toEqual([]);
  });

  test("N5 M3 M5 H9 介紹頁不載入 three.js 與音檔；按出發才載入場景、10 個音效與背景音樂；暫停時聲音停、繼續後恢復", async ({ page }) => {
    const urls: string[] = [];
    page.on("request", (request) => urls.push(request.url()));
    await page.goto(GAME);
    await page.waitForTimeout(800);
    expect(urls.filter((url) => /three|CrepeStage|egg-crepe-flip\/scene|sfx\/|music\//.test(url))).toEqual([]);
    await enter(page);
    expect(urls.some((url) => /egg-crepe-flip\/scene|three/.test(url))).toBe(true);
    await expect.poll(() => urls.filter((url) => /egg-crepe-flip\/0\.1\.0\/(sfx|music)\//.test(url)).length, { timeout: 15_000 }).toBe(11);
    await expect.poll(() => page.evaluate(() => window.__eggCrepeFlip.sound.state), { timeout: 20_000 }).toMatchObject({ ready: true, loaded: 10, failed: 0, musicLoaded: true });
    // 第一次按下才解鎖聲音（瀏覽器規定）；暫停時 active 變 false，繼續後恢復
    await page.evaluate(() => {
      window.__eggCrepeFlip.session.press();
      window.__eggCrepeFlip.session.cancelHold();
    });
    expect(await page.evaluate(() => window.__eggCrepeFlip.sound.state.active)).toBe(true);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("pause-dialog")).toBeVisible();
    expect(await page.evaluate(() => window.__eggCrepeFlip.sound.state.active)).toBe(false);
    await page.getByTestId("resume-button").click();
    expect(await page.evaluate(() => window.__eggCrepeFlip.sound.state.active)).toBe(true);
  });

  test("M4 音檔全部載入失敗：照常玩完一局", async ({ page }) => {
    const problems = watchConsole(page);
    await page.route("**/games/egg-crepe-flip/0.1.0/{sfx,music}/**", (route) => route.abort());
    await enter(page);
    await expect.poll(() => page.evaluate(() => window.__eggCrepeFlip.sound.state.failed as number), { timeout: 30_000 }).toBeGreaterThan(0);
    await playToFinal(page);
    expect(problems.filter((p) => !/Failed to load resource|ERR_FAILED/.test(p))).toEqual([]);
  });
});

test.describe("操作", () => {
  test("E6 E5 B1 B17 電腦：按住滑鼠蓄力、黃色力道弧變長，放開翻面；空中按下沒有作用；空白鍵同樣；Esc 暫停與繼續", async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "滑鼠與鍵盤只在電腦測");
    await enter(page);
    expect(await page.evaluate(() => window.__eggCrepeFlip.input.value)).toBe("desktop");
    const frame = (await page.getByTestId("game-frame").boundingBox())!;
    await page.mouse.move(frame.x + frame.width / 2, frame.y + frame.height * 0.6);
    await page.mouse.down();
    await page.waitForTimeout(400);
    await expect(page.getByTestId("charge")).toBeVisible();
    const short = Number(await page.getByTestId("charge").getAttribute("data-charge"));
    await page.waitForTimeout(400);
    const longer = Number(await page.getByTestId("charge").getAttribute("data-charge"));
    expect(longer).toBeGreaterThan(short);
    await page.mouse.up();
    await expect.poll(() => phase(page)).toBe("air");
    await expect(page.getByTestId("charge")).toHaveCount(0);
    // 空中按下沒有作用
    expect(await page.evaluate(() => window.__eggCrepeFlip.session.press())).toBe(false);
    await expect.poll(() => phase(page), { timeout: 10_000 }).toBe("cook");
    await page.keyboard.down("Space");
    await page.waitForTimeout(300);
    expect((await snap(page)).holding).toBe(true);
    await page.keyboard.up("Space");
    await expect.poll(() => phase(page)).toBe("air");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("pause-dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("pause-dialog")).toHaveCount(0);
  });

  test("E1 E7 F2 S2 手機有感測器：開局提醒「握緊手機」，按開始後往上抬一下就翻面、記成甩手機", async ({ page }, info) => {
    test.skip(info.project.name !== "mobile", "手機測");
    await page.goto(GAME);
    await page.getByTestId("depart").click();
    await expect(page.getByTestId("calibrate")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId("calibrate")).toContainText("握緊手機");
    expect((await snap(page)).started).toBe(false);
    await feedMotion(page);
    await page.getByTestId("calibrate-start").click();
    await expect(page.getByTestId("calibrate")).toHaveCount(0);
    await page.waitForTimeout(400);
    await expect(page.getByTestId("hint")).toHaveText("邊緣變金黃，就往上抬一下手機");
    // 甩手機版按畫面沒有作用
    await page.getByTestId("game-frame").tap({ position: { x: 150, y: 600 } });
    expect((await snap(page)).holding).toBe(false);
    await shake(page, 13);
    await expect.poll(() => phase(page)).toBe("air");
    expect(await page.evaluate(() => window.__eggCrepeFlip.session.input)).toBe("motion");
    await expect(page.getByTestId("hint")).toHaveCount(0);
  });

  test("E4 手機開始後 1 秒收不到感測器資料：改成按住畫面蓄力、放開翻面", async ({ page }, info) => {
    test.skip(info.project.name !== "mobile", "手機測");
    await page.goto(GAME);
    await page.getByTestId("depart").click();
    await page.getByTestId("calibrate-start").click({ timeout: 60_000 });
    await expect.poll(() => page.evaluate(() => window.__eggCrepeFlip.input.value), { timeout: 5000 }).toBe("hold");
    await expect(page.getByTestId("hint")).toHaveText("按住畫面蓄力，放開就翻面");
    const frame = (await page.getByTestId("game-frame").boundingBox())!;
    await page.touchscreen.tap(frame.x + frame.width / 2, frame.y + frame.height * 0.6);
    await expect.poll(() => phase(page)).toBe("air");
  });

  test("E4 拒絕感測器權限（iOS）：直接按住，不出現開局提醒", async ({ page }, info) => {
    test.skip(info.project.name !== "mobile", "手機測");
    await page.addInitScript(() => {
      (DeviceMotionEvent as unknown as { requestPermission: () => Promise<string> }).requestPermission = async () => "denied";
    });
    await page.goto(GAME);
    await page.getByTestId("depart").click();
    await expect(page.getByTestId("hud")).toBeVisible({ timeout: 60_000 });
    await page.waitForTimeout(500);
    await expect(page.getByTestId("calibrate")).toHaveCount(0);
    expect(await page.evaluate(() => window.__eggCrepeFlip.input.value)).toBe("hold");
  });

  test("S6 離開遊戲畫面時移除 devicemotion 監聽", async ({ page }, info) => {
    test.skip(info.project.name !== "mobile", "手機測");
    await page.addInitScript(() => {
      const w = window as unknown as { __motion: number };
      w.__motion = 0;
      const add = window.addEventListener.bind(window);
      const remove = window.removeEventListener.bind(window);
      window.addEventListener = ((type: string, ...rest: unknown[]) => {
        if (type === "devicemotion") w.__motion += 1;
        return (add as (...a: unknown[]) => void)(type, ...rest);
      }) as typeof window.addEventListener;
      window.removeEventListener = ((type: string, ...rest: unknown[]) => {
        if (type === "devicemotion") w.__motion -= 1;
        return (remove as (...a: unknown[]) => void)(type, ...rest);
      }) as typeof window.removeEventListener;
    });
    await page.goto(GAME);
    await page.getByTestId("depart").click();
    await page.getByTestId("calibrate-start").click({ timeout: 60_000 });
    expect(await page.evaluate(() => (window as unknown as { __motion: number }).__motion)).toBe(1);
    await page.goBack();
    await expect(page.getByTestId("departure-board")).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __motion: number }).__motion)).toBe(0);
  });

  test("E8 遊戲時頁面不捲動、不選字", async ({ page }) => {
    await enter(page);
    const style = await page.getByTestId("game-frame").evaluate((el) => {
      const s = getComputedStyle(el);
      return { touch: s.touchAction, select: s.userSelect || (s as unknown as { webkitUserSelect: string }).webkitUserSelect };
    });
    expect(style).toEqual({ touch: "none", select: "none" });
  });

  test("E9 B14 切到背景分頁、視窗失焦時自動暫停；暫停時不會變熟、計時停止", async ({ page }) => {
    await enter(page);
    await page.evaluate(() => {
      window.__eggCrepeFlip.session.press();
      window.__eggCrepeFlip.session.cancelHold();
    });
    await page.waitForTimeout(300);
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await expect(page.getByTestId("pause-dialog")).toBeVisible();
    const before = await snap(page);
    await page.waitForTimeout(800);
    const after = await snap(page);
    expect(after.doneness).toBe(before.doneness);
    expect(after.timeLeft).toBe(before.timeLeft);
    await page.getByTestId("resume-button").click();
    await expect(page.getByTestId("pause-dialog")).toHaveCount(0);
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect(page.getByTestId("pause-dialog")).toBeVisible();
  });
});

test.describe("流程、畫面與結算", () => {
  test("F1 F3 F4 F5 F6 F7 D4 C11 N6 一局：第一份提示、點單紙條、翻面後印章、連續加成、時間到結算；主控台沒有錯誤", async ({ page }) => {
    const problems = watchConsole(page);
    await enter(page);
    // 畫面只有瓷盤、分數牌、聲音鈕、暫停、點單（沒有熟度條）
    for (const id of ["hud-time", "hud-score", "music-button", "mute-button", "pause-button", "ticket"]) await expect(page.getByTestId(id), id).toBeVisible();
    await expect(page.getByTestId("hud-time")).toHaveText("90");
    await expect(page.getByTestId("ticket-no")).toHaveText("內用 01");
    await expect(page.getByTestId("hud-dish")).toHaveText("第 1 份");
    await expect(page.getByTestId("hint")).toBeVisible();
    await expect(page.getByTestId("hud-streak")).toHaveCount(0);
    expect((await snap(page)).started).toBe(false);
    // 第一份：剛好的力道在金黃時翻 → 印章是分數與評語
    await page.evaluate(() => {
      const s = window.__eggCrepeFlip.session;
      s.autopilot = true;
      s.timeScale = 3;
    });
    await expect(page.getByTestId("stamp")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("hint")).toHaveCount(0);
    expect(["perfect", "great", "ok"]).toContain(await page.getByTestId("stamp").getAttribute("data-verdict"));
    await expect(page.getByTestId("stamp-label")).toHaveText(/完美|很好|可以/);
    // 上盤期間分數牌仍是這一份
    await expect(page.getByTestId("hud-dish")).toHaveText("第 1 份");
    await expect(page.getByTestId("ticket-no")).toHaveText("內用 02", { timeout: 10_000 });
    // 連續 3 份後顯示 ×1.2
    await expect(page.getByTestId("hud-streak")).toContainText("×1.2", { timeout: 30_000 });
    await page.evaluate(() => (window.__eggCrepeFlip.session.timeScale = 12));
    await expect(page.getByTestId("final-panel")).toBeVisible({ timeout: 60_000 });
    const result = (await snap(page)).result!;
    await expect(page.getByTestId("final-score")).toHaveAttribute("data-score", String(result.score));
    await expect(page.getByTestId("final-dishes")).toHaveText(String(result.dishes));
    await expect(page.getByTestId("final-perfects")).toHaveText(String(result.perfects));
    await expect(page.getByTestId("final-streak")).toHaveText(String(result.longestStreak));
    await expect(page.getByTestId("final-panel")).toContainText("打烊囉");
    expect(problems).toEqual([]);
  });

  test("F6 F7 失敗：太輕折到 0 分，停 1.3 秒換下一份；燒焦自動判定", async ({ page }) => {
    await enter(page);
    await page.evaluate(() => window.__eggCrepeFlip.session.flip(0.3));
    await expect(page.getByTestId("stamp")).toHaveAttribute("data-verdict", "fold", { timeout: 5000 });
    await expect(page.getByTestId("stamp-points")).toHaveText("0");
    await expect(page.getByTestId("stamp-label")).toHaveText("折到了");
    await expect(page.getByTestId("ticket-no")).toHaveText("內用 02", { timeout: 3000 });
    await page.evaluate(() => (window.__eggCrepeFlip.session.timeScale = 8));
    await expect(page.getByTestId("stamp")).toHaveAttribute("data-verdict", "burnt", { timeout: 20_000 });
    await expect(page.getByTestId("stamp-label")).toHaveText("燒焦");
  });

  test("F8 G9 最後 10 秒計時數字變紅", async ({ page }) => {
    await enter(page);
    await page.evaluate(() => {
      const s = window.__eggCrepeFlip.session;
      s.press();
      s.cancelHold();
      s.timeScale = 20;
    });
    await expect.poll(async () => (await snap(page)).timeLeft, { timeout: 30_000, intervals: [50] }).toBeLessThan(15);
    await page.evaluate(() => (window.__eggCrepeFlip.session.timeScale = 1));
    await expect(page.getByTestId("hud-time")).toHaveAttribute("data-low", "true", { timeout: 10_000 });
    // 每秒換一次元素（重播跳動動畫）：先把時間凍住再讀顏色
    await page.evaluate(() => (window.__eggCrepeFlip.session.timeScale = 0));
    await page.waitForTimeout(400);
    const color = await page.getByTestId("hud-time").evaluate((el) => getComputedStyle(el).color);
    expect(color).toBe("rgb(214, 69, 43)");
  });

  test("F9 M1 暫停選單：暫停時不會變熟的說明、音樂與音效開關（和右上同步、記在本機）、繼續煎、重新開始、回介紹頁", async ({ page }) => {
    await enter(page);
    await page.getByTestId("pause-button").click();
    const dialog = page.getByTestId("pause-dialog");
    await expect(dialog).toBeVisible();
    await expect(page.getByTestId("pause-note")).toHaveText("暫停時蛋餅不會繼續變熟。");
    await expect(page.getByTestId("pause-status")).toContainText("第 1 份");
    await expect(page.getByTestId("resume-button")).toContainText("繼續煎");
    await expect(page.getByTestId("restart-button")).toHaveText("重新開始");
    await page.getByTestId("music-switch").click();
    await page.getByTestId("resume-button").click();
    await expect(page.getByTestId("music-button")).toHaveAttribute("aria-pressed", "false");
    await page.getByTestId("mute-button").click();
    await page.getByTestId("pause-button").click();
    await expect(page.getByTestId("sound-switch")).toHaveAttribute("aria-checked", "false");
    await page.getByTestId("restart-button").click();
    expect((await snap(page)).order.no).toBe(1);
    await page.getByTestId("music-button").click();
    await page.getByTestId("mute-button").click();
  });

  test("G11 G8 減少動態效果：印章直接出現、加料與切段淡入不滑出、結算總分直接顯示", async ({ browser }) => {
    const context = await browser.newContext({ reducedMotion: "reduce", extraHTTPHeaders: { "cf-connecting-ip": randomIp() } });
    const page = await hydratedPage(context);
    await enter(page);
    expect(await page.getByTestId("game-stage").getAttribute("data-reduced-motion")).toBe("true");
    await page.evaluate(() => (window.__eggCrepeFlip.session.autopilot = true));
    await expect(page.getByTestId("stamp")).toHaveAttribute("data-show", "true", { timeout: 20_000 });
    await expect.poll(() => page.evaluate(() => window.__eggCrepeFlip.scene.stats.pieces), { timeout: 5000 }).toBe(5);
    await playToFinal(page);
    const score = (await snap(page)).result!.score;
    await expect(page.getByTestId("final-score")).toHaveText(new Intl.NumberFormat("zh-TW").format(score));
    await context.close();
  });
});

test.describe("3D 效能", () => {
  test("H5 H7 煎、翻面、上盤 draw call < 100、三角形 < 5 萬；解析度倍率 ≤ 2", async ({ page }) => {
    await enter(page);
    const check = async (label: string) => {
      const stats = await page.evaluate(() => window.__eggCrepeFlip.scene.stats);
      expect(stats.calls, label).toBeLessThan(100);
      expect(stats.triangles, label).toBeLessThan(50_000);
      expect(stats.pixelRatio, label).toBeLessThanOrEqual(2);
    };
    await check("cook");
    await page.evaluate(() => {
      const s = window.__eggCrepeFlip.session;
      s.autopilot = true;
      s.timeScale = 2;
    });
    await expect.poll(() => phase(page), { timeout: 40_000, intervals: [50] }).toBe("air");
    await check("air");
    await expect.poll(() => page.evaluate(() => window.__eggCrepeFlip.scene.stats.pieces), { timeout: 10_000 }).toBe(5);
    await check("plate");
  });

  test("H8 進出遊戲 5 次：每次離開都釋放 WebGL（context 數不累積）", async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __gl: { made: number; lost: number } };
      w.__gl = { made: 0, lost: 0 };
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
        const ctx = (original as (...args: unknown[]) => unknown).call(this, type, ...rest);
        if (ctx && /webgl/.test(type) && !(this as unknown as { __counted?: boolean }).__counted) {
          (this as unknown as { __counted?: boolean }).__counted = true;
          w.__gl.made += 1;
          this.addEventListener("webglcontextlost", () => (w.__gl.lost += 1));
        }
        return ctx;
      } as typeof original;
    });
    await page.goto(GAME);
    for (let i = 0; i < 5; i++) {
      await page.getByTestId("depart").click();
      await expect(page.getByTestId("hud")).toBeVisible({ timeout: 60_000 });
      await page.goBack();
      await expect(page.getByTestId("departure-board")).toBeVisible();
    }
    await expect.poll(() => page.evaluate(() => (window as unknown as { __gl: { made: number; lost: number } }).__gl)).toEqual({ made: 5, lost: 5 });
    expect(await page.locator("canvas").count()).toBe(0);
  });
});

test.describe("紀錄與分享", () => {
  test("J1 J4 J5 J7 結算存本機紀錄、新紀錄標記；分享面板、成績圖 1200×630；成績連結顯示朋友的成績、預覽圖是成績圖、noindex", async ({ page, context }) => {
    const problems = watchConsole(page);
    await enter(page);
    await playToFinal(page);
    const result = (await snap(page)).result!;
    await expect(page.getByTestId("record-note")).toHaveAttribute("data-new-record", "true");
    const stored = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), LOCAL);
    expect(stored.best).toMatchObject({ score: result.score, dishes: result.dishes });
    await page.getByTestId("share-button").click();
    await expect(page.getByTestId("share-panel")).toBeVisible();
    await expect(page.getByTestId("share-card")).toBeVisible({ timeout: 60_000 });
    const size = await page.getByTestId("share-card").evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight]);
    expect(size).toEqual([1200, 630]);
    await context.grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => undefined);
    await page.getByTestId("share-copy").click();
    const link = await page.evaluate(() => navigator.clipboard.readText()).catch(() => "");
    expect(link).toMatch(/\/games\/egg-crepe-flip\/r\/[A-Za-z0-9_-]+$/);
    const friend = await hydratedPage(context);
    await openLink(friend, link);
    await expect(friend.getByTestId("shared-banner")).toContainText(new Intl.NumberFormat("zh-TW").format(result.score));
    expect(await friend.locator("meta[name=robots]").getAttribute("content")).toContain("noindex");
    const og = await friend.locator("meta[property='og:image']").getAttribute("content");
    const card = await friend.request.get(og!);
    expect(card.status()).toBe(200);
    expect(card.headers()["content-type"]).toBe("image/png");
    expect(problems).toEqual([]);
  });

  test("J6 亂改的成績代碼：介紹頁照常、成績圖 404", async ({ page }) => {
    await openLink(page, `${GAME}/r/zzzzzzzzzzzzzzz`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("早餐店翻蛋餅");
    await expect(page.getByTestId("shared-banner")).toHaveCount(0);
    expect((await page.request.get(`${GAME}/r/zzzzzzzzzzzzzzz/card`)).status()).toBe(404);
  });

  test("J2 瀏覽器不能儲存時照常能玩完一局，結算提示紀錄不會留下", async ({ page }) => {
    await page.addInitScript(() => {
      Storage.prototype.setItem = () => {
        throw new Error("blocked");
      };
    });
    await enter(page);
    await playToFinal(page);
    await expect(page.getByTestId("not-saved")).toBeVisible();
  });
});

test.describe("多語系與版面", () => {
  for (const [prefix, title, ticket] of [
    ["", "早餐店翻蛋餅", "內用 01"],
    ["/zh-cn", "早餐店翻蛋饼", "堂食 01"],
    ["/en", null, "01"],
    ["/ja", null, "01"],
    ["/ko", null, "01"],
    ["/vi", null, "01"],
    ["/pt", null, "01"],
  ] as const) {
    test(`K1 K3 K7 ${prefix || "/"} 介紹頁標題、語言標示、點單紙條`, async ({ page }, info) => {
      test.skip(info.project.name !== "desktop" && prefix !== "/vi", "各語言在電腦測，手機只測越南文");
      await page.goto(`${prefix}${GAME}`);
      if (title) await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
      const lang = await page.locator("html").getAttribute("lang");
      expect(lang?.toLowerCase().startsWith(prefix ? prefix.slice(1).slice(0, 2) : "zh")).toBe(true);
      expect(await page.locator("link[rel=canonical]").getAttribute("href")).toContain(`${prefix}${GAME}`);
      expect(await page.locator("link[rel=alternate][hreflang]").count()).toBeGreaterThanOrEqual(7);
      await enter(page, `${prefix}${GAME}`);
      await expect(page.getByTestId("ticket-no")).toContainText(ticket);
      if (prefix && prefix !== "/zh-cn" && prefix !== "/ja") expect(await page.getByTestId("ticket").innerText()).not.toMatch(/[一-鿿]/);
    });
  }

  test("K2 語言選單切換後留在同一頁", async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "電腦測");
    await page.goto(GAME);
    await page.getByRole("button", { name: /語言|Language/ }).first().click();
    await page.getByRole("link", { name: "English" }).click();
    await expect(page).toHaveURL(/\/en\/games\/egg-crepe-flip$/);
  });

  for (const width of [360, 390, 1280, 1920]) {
    test(`N1 ${width}px 介紹頁與遊戲畫面沒有橫向捲軸`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/vi" + GAME);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.getByTestId("depart").click();
      await expect(page.getByTestId("hud")).toBeVisible({ timeout: 60_000 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });
  }

  for (const [width, height] of [
    [360, 780],
    [1280, 720],
  ] as const) {
    test(`K6 F14 N2 越南文與葡文 ${width} px：標題、點單、分數牌含連續、印章、暫停選單、結算沒有溢出或互相蓋住，按鈕至少 44 px`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      for (const prefix of ["/vi", "/pt"]) {
        await page.goto(`${prefix}${GAME}`);
        expect(await page.getByRole("heading", { level: 1 }).evaluate((el) => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= window.innerWidth), `${prefix} h1`).toBe(true);
        await enter(page, `${prefix}${GAME}`);
        const problems = (ids: string[], minSize = false) =>
          page.evaluate(
            ([list, min]) => {
              const frame = document.querySelector("[data-testid=game-frame]")!.getBoundingClientRect();
              return (list as string[]).filter((id) => {
                const el = document.querySelector(`[data-testid=${id}]`);
                if (!el) return true;
                const rect = el.getBoundingClientRect();
                const inside = rect.bottom <= frame.bottom + 1 && rect.right <= frame.right + 1 && rect.left >= frame.left - 1 && rect.top >= frame.top - 1;
                const small = min && (rect.width < 44 || rect.height < 44);
                return !inside || el.scrollWidth > el.clientWidth + 1 || small;
              });
            },
            [ids, minSize] as const,
          );
        /** 兩個元件的外框有沒有重疊 */
        const overlap = (a: string, b: string) =>
          page.evaluate(
            ([x, y]) => {
              const r1 = document.querySelector(`[data-testid=${x}]`)!.getBoundingClientRect();
              const r2 = document.querySelector(`[data-testid=${y}]`)!.getBoundingClientRect();
              return !(r1.right <= r2.left || r2.right <= r1.left || r1.bottom <= r2.top || r2.bottom <= r1.top);
            },
            [a, b] as const,
          );
        expect(await problems(["pause-button", "mute-button", "music-button"], true), `${prefix} hud buttons`).toEqual([]);
        expect(await problems(["ticket", "hud-score"]), `${prefix} ticket`).toEqual([]);
        expect(await overlap("ticket", "nag"), `${prefix} ticket × nag`).toBe(false);
        expect(await overlap("ticket", "hud-score"), `${prefix} ticket × score`).toBe(false);
        // 連續 3 份以上、印章出現時
        await page.evaluate(() => {
          const s = window.__eggCrepeFlip.session;
          s.autopilot = true;
          s.timeScale = 4;
        });
        await expect(page.getByTestId("hud-streak")).toContainText("×", { timeout: 40_000 });
        await page.evaluate(() => (window.__eggCrepeFlip.session.timeScale = 1));
        expect(await problems(["hud-score", "hud-streak"]), `${prefix} streak`).toEqual([]);
        expect(await overlap("hud-score", "ticket"), `${prefix} score × ticket`).toBe(false);
        await expect(page.getByTestId("stamp")).toBeVisible({ timeout: 10_000 });
        expect(await problems(["stamp"]), `${prefix} stamp`).toEqual([]);
        await page.keyboard.press("Escape");
        expect(await problems(["pause-status", "pause-note"]), `${prefix} pause text`).toEqual([]);
        expect(await problems(["resume-button", "restart-button", "pause-back"], true), `${prefix} pause buttons`).toEqual([]);
        await page.getByTestId("resume-button").click();
        await playToFinal(page);
        expect(await problems(["final-dishes", "final-perfects", "final-streak", "record-note"]), `${prefix} final text`).toEqual([]);
        expect(await problems(["share-button", "again-button", "back-to-intro-button"], true), `${prefix} final buttons`).toEqual([]);
      }
    });
  }

  test("K6 越南文與葡文催單對話框沒有溢出", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    for (const prefix of ["/vi", "/pt"]) {
      await enter(page, `${prefix}${GAME}`);
      await page.evaluate(() => (window.__eggCrepeFlip.session.timeScale = 4));
      // 找一份有催單的：最多等 10 份
      await expect(page.getByTestId("nag")).toHaveAttribute("data-show", "true", { timeout: 40_000 });
      const ok = await page.getByTestId("nag").evaluate((el) => {
        const frame = document.querySelector("[data-testid=game-frame]")!.getBoundingClientRect();
        const r = el.getBoundingClientRect();
        return r.left >= frame.left - 1 && r.right <= frame.right + 1 && el.scrollWidth <= el.clientWidth + 1;
      });
      expect(ok, prefix).toBe(true);
    }
  });

  test("N2 N3 遊戲畫面的按鈕至少 44×44，圖示鈕有無障礙名稱", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await enter(page);
    for (const id of ["pause-button", "mute-button", "music-button"]) {
      const element = page.getByTestId(id);
      const box = (await element.boundingBox())!;
      expect(box.width, id).toBeGreaterThanOrEqual(44);
      expect(box.height, id).toBeGreaterThanOrEqual(44);
      expect(await element.getAttribute("aria-label"), id).toBeTruthy();
    }
  });

  test("L2 累計遊玩次數未滿 100 次不顯示", async ({ page }) => {
    await page.route("**/api/play-count/egg-crepe-flip", (route) => (route.request().method() === "GET" ? route.fulfill({ json: { count: 99 } }) : route.continue()));
    await page.goto(GAME);
    await page.waitForTimeout(500);
    await expect(page.getByTestId("play-count")).toHaveCount(0);
  });
});

// ---- 帳號、訪客與排行榜 ----
const newBrowser = (browser: Browser, headers: Record<string, string> = {}) =>
  browser.newContext({ extraHTTPHeaders: { "cf-connecting-ip": randomIp(), ...headers } });
const best = (score: number, dishes = 10, at = Date.now() - 1000, input = "hold") => ({ score, dishes, input, achievedAt: at });
type Body = { best?: { score: number; dishes: number; input: string } | null; guest?: { playerId: string }; error?: string } | null;

async function postAsNew(context: BrowserContext | Page, bests: ReturnType<typeof best>[], extra: Record<string, unknown> = {}) {
  const syncId = `id-${unique()}`;
  const response = await context.request.post(`${RECORDS}/sync`, { headers: { Origin: ORIGIN }, data: { rules: 1, syncId, playerId: null, bests, ...extra } });
  return { response, syncId, body: (await response.json().catch(() => null)) as Body };
}
const mine = async (context: BrowserContext, player: string, scope: "week" | "all" = "all") =>
  (await context.request.get(`${LB}/me?scope=${scope}&player=${player}`)).json() as Promise<{ rank: number | null; score: number | null; dishes: number | null; total: number }>;

test.describe("帳號紀錄與排行榜 API", () => {
  test("T1 T2 T4 P4 P12 建立訪客上榜；歷史與本週各自取最佳（同分份數少）；上週的成績只進歷史；不帶個人資料；名次不快取", async ({ browser }, info) => {
    test.skip(info.project.name !== "desktop", "API 只測一次");
    const [a, b] = await Promise.all([newBrowser(browser), newBrowser(browser)]);
    const lastWeek = Date.now() - 8 * 86_400_000;
    const first = await postAsNew(a, [best(800, 10), best(1500, 12, lastWeek)]);
    expect(first.response.status()).toBe(200);
    expect(first.body!.best).toMatchObject({ score: 1500, dishes: 12 });
    const guestA = first.body!.guest!.playerId;
    const sync = (context: BrowserContext, bests: ReturnType<typeof best>[], playerId: string) =>
      context.request.post(`${RECORDS}/sync`, { headers: { Origin: ORIGIN }, data: { rules: 1, syncId: `id-${unique()}`, playerId, bests } });
    expect((await mine(a, guestA, "week")).score).toBe(800);
    expect((await mine(a, guestA, "all")).score).toBe(1500);
    await sync(a, [best(700, 5)], guestA);
    expect(await mine(a, guestA, "week")).toMatchObject({ score: 800, dishes: 10 });
    await sync(a, [best(800, 8)], guestA);
    expect(await mine(a, guestA, "week")).toMatchObject({ score: 800, dishes: 8 });
    // 同一批重送：結果不變（冪等）
    await sync(a, [best(800, 8)], guestA);
    expect(await mine(a, guestA, "week")).toMatchObject({ score: 800, dishes: 8 });

    const second = await postAsNew(b, [best(800, 9, Date.now() - 500, "motion")]);
    const guestB = second.body!.guest!.playerId;
    const [ra, rb] = [await mine(a, guestA, "week"), await mine(b, guestB, "week")];
    expect(ra.rank! < rb.rank!).toBe(true);
    const top = await (await a.request.get(`${LB}?scope=week`)).json();
    expect(Object.keys(top.rows[0]).sort()).toEqual(["achievedAt", "color", "dishes", "guest", "input", "nick", "rank", "score"]);
    expect(JSON.stringify(top)).not.toContain(guestA);
    expect(top.rows.filter((row: { score: number }) => row.score === 1500)).toHaveLength(0);
    const all = await (await a.request.get(`${LB}?scope=all`)).json();
    expect(all.rows.some((row: { score: number }) => row.score === 1500)).toBe(true);
    expect((await a.request.get(`${LB}?scope=day`)).status()).toBe(400);
    expect((await a.request.get(`${LB}/me?scope=week&player=${guestA}`)).headers()["cache-control"]).toContain("no-store");
    await Promise.all([a.close(), b.close()]);
  });

  test("P3 P5 P6 沒有身分 401；格式或範圍不對 400 且不寫入；身分不同 409；跨站 403；超過 8 KB 被拒", async ({ browser }, info) => {
    test.skip(info.project.name !== "desktop", "API 只測一次");
    const context = await newBrowser(browser);
    expect((await context.request.get(RECORDS)).status()).toBe(401);
    for (const bad of [best(1501, 10), best(500, 0), best(500, 61), best(9001, 60), { ...best(5), input: "keyboard" }, { ...best(5), extra: 1 } as never]) {
      expect((await postAsNew(context, [bad])).response.status(), JSON.stringify(bad)).toBe(400);
    }
    expect((await context.cookies()).find((c) => c.name === "gs_guest")).toBeUndefined();
    const ok = await postAsNew(context, [best(50, 3)]);
    const id = ok.body!.guest!.playerId;
    expect((await context.request.get(`${RECORDS}?player=${id}`)).status()).toBe(200);
    expect((await context.request.get(`${RECORDS}?player=someone-else`)).status()).toBe(409);
    const mismatch = await context.request.post(`${RECORDS}/sync`, { headers: { Origin: ORIGIN }, data: { rules: 1, syncId: `id-${unique()}`, playerId: "someone-else", bests: [best(1, 1)] } });
    expect(mismatch.status()).toBe(409);
    const cross = await context.request.post(`${RECORDS}/sync`, { headers: { Origin: "https://evil.example" }, data: { rules: 1, syncId: `id-${unique()}`, playerId: id, bests: [best(1, 1)] } });
    expect(cross.status()).toBe(403);
    // 未來超過 1 天的那一筆略過，不讓整批被拒
    const future = await context.request.post(`${RECORDS}/sync`, { headers: { Origin: ORIGIN }, data: { rules: 1, syncId: `id-${unique()}`, playerId: id, bests: [best(1400, 10, Date.now() + 3 * 86_400_000)] } });
    expect(future.status()).toBe(200);
    expect(((await future.json()) as Body)!.best?.score).toBe(50);
    const padded = (size: number) => {
      const body = JSON.stringify({ rules: 1, syncId: `id-${unique()}`, playerId: id, bests: [best(51, 3)] });
      return body.slice(0, -1) + " ".repeat(size - body.length) + "}";
    };
    expect((await context.request.post(`${RECORDS}/sync`, { headers: { Origin: ORIGIN, "content-type": "application/json" }, data: padded(8000) })).status()).toBe(200);
    expect((await context.request.post(`${RECORDS}/sync`, { headers: { Origin: ORIGIN, "content-type": "application/json" }, data: padded(9000) })).status()).toBe(413);
    await context.close();
  });

  test("T9 回應掉了、用同一個 syncId 重送：找回同一個訪客；同一個 IP 每分鐘最多建立 3 個訪客", async ({ browser }, info) => {
    test.skip(info.project.name !== "desktop", "API 只測一次");
    const context = await newBrowser(browser);
    const first = await postAsNew(context, [best(900, 9)]);
    await context.clearCookies();
    const again = await context.request.post(`${RECORDS}/sync`, { headers: { Origin: ORIGIN }, data: { rules: 1, syncId: first.syncId, playerId: null, bests: [best(900, 9)] } });
    expect(((await again.json()) as Body)!.guest!.playerId).toBe(first.body!.guest!.playerId);
    await context.close();
    const ip = randomIp();
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) {
      const c = await browser.newContext({ extraHTTPHeaders: { "cf-connecting-ip": ip } });
      statuses.push((await postAsNew(c, [best(10, 1)])).response.status());
      await c.close();
    }
    expect(statuses).toEqual([200, 200, 200, 429]);
  });

  test("T10 歐盟地區：沒帶同意回 403 consent_required，帶了才建立訪客", async ({ browser }, info) => {
    test.skip(info.project.name !== "desktop", "API 只測一次");
    const context = await newBrowser(browser, { "cf-ipcountry": "FR" });
    const refused = await postAsNew(context, [best(10, 1)]);
    expect(refused.response.status()).toBe(403);
    expect(refused.body?.error).toBe("consent_required");
    expect((await postAsNew(context, [best(10, 1)], { consent: true })).response.status()).toBe(200);
    await context.close();
  });
});

test.describe("玩完一局：訪客上榜", () => {
  test("P11 T3 T8 只看介紹頁不呼叫紀錄 API；時間到才送出、建立訪客；結算顯示本週名次；回介紹頁後本週榜看得到自己（份數、操作方式圖示）", async ({ page, context }) => {
    const calls: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes(RECORDS)) calls.push(request.method());
    });
    await page.goto(GAME);
    await page.waitForTimeout(800);
    expect(calls).toEqual([]);
    await enter(page);
    await page.waitForTimeout(500);
    expect(calls).toEqual([]);
    await playToFinal(page);
    await expect.poll(async () => (await context.cookies()).find((c) => c.name === "gs_guest") !== undefined, { timeout: 15_000 }).toBe(true);
    expect(calls).toContain("POST");
    await expect(page.getByTestId("final-week-rank")).toBeVisible({ timeout: 15_000 });
    await expect
      .poll(() =>
        page.evaluate(() => {
          const pending = JSON.parse(localStorage.getItem("game-station:egg-crepe-flip:pending:v1") ?? "{}") as { bests?: unknown[] };
          const inbox = Object.keys(localStorage).filter((k) => k.startsWith("game-station:egg-crepe-flip:run:"));
          return (pending.bests?.length ?? 0) + inbox.length;
        }),
        { timeout: 15_000 },
      )
      .toBe(0);
    const result = (await snap(page)).result!;
    await page.getByTestId("back-to-intro-button").click();
    await page.getByTestId("rank-tab").click();
    await expect(page.getByTestId("rank-scope-week")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("rank-week-note")).toBeVisible();
    await expect(page.getByTestId("rank-mine")).toHaveAttribute("data-kind", "ranked", { timeout: 15_000 });
    await expect(page.getByTestId("rank-mine").getByTestId("guest-badge")).toBeVisible();
    await expect(page.getByTestId("rank-row").first()).toBeVisible();
    await expect(page.getByTestId("rank-dishes").first()).toContainText("份");
    await expect(page.locator("[data-testid=rank-dishes] [data-input]").first()).toHaveAttribute("aria-label", /甩手機|按住|電腦/);
    expect(await page.getByTestId("rank-row").count()).toBeLessThanOrEqual(10);
    await page.getByTestId("rank-scope-all").click();
    await expect(page.getByTestId("rank-week-note")).toHaveCount(0);
    await expect(page.getByTestId("rank-mine")).toHaveAttribute("data-kind", "ranked", { timeout: 15_000 });
    // 介紹頁的我的最佳
    await expect(page.getByTestId("best-score")).toHaveText(new Intl.NumberFormat("zh-TW").format(result.score));
  });

  test("P11 總分 0 的局不送", async ({ page }) => {
    const calls: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes(`${RECORDS}/sync`)) calls.push(request.method());
    });
    await enter(page);
    // 每份都折到：總分 0
    await page.evaluate(() => {
      const s = window.__eggCrepeFlip.session;
      s.timeScale = 12;
      const timer = setInterval(() => {
        if (s.snapshot().phase === "over") clearInterval(timer);
        else s.flip(0.2);
      }, 20);
    });
    await expect(page.getByTestId("final-panel")).toBeVisible({ timeout: 60_000 });
    expect((await snap(page)).result!.score).toBe(0);
    await page.waitForTimeout(1500);
    expect(calls).toEqual([]);
  });

  test("T7 讀不到前 100 名：顯示「暫時讀不到排行」、不自動重試，按「再試一次」恢復", async ({ page }) => {
    let count = 0;
    await page.route("**/api/games/egg-crepe-flip/leaderboard?**", (route) => {
      count += 1;
      return count === 1 ? route.fulfill({ status: 500, body: "{}" }) : route.continue();
    });
    await page.goto(GAME);
    await page.getByTestId("rank-tab").click();
    await expect(page.getByTestId("rank-error")).toBeVisible();
    await page.waitForTimeout(1500);
    expect(count).toBe(1);
    await page.getByTestId("rank-retry").click();
    await expect(page.getByTestId("rank-error")).toHaveCount(0);
  });

  test("T10 歐盟地區：結算先問要不要上榜；按「不要」不建立訪客", async ({ browser }, info) => {
    test.skip(info.project.name !== "desktop", "電腦測");
    const context = await newBrowser(browser, { "cf-ipcountry": "FR" });
    const page = await hydratedPage(context);
    await enter(page);
    await playToFinal(page);
    await expect(page.getByTestId("consent-prompt")).toBeVisible();
    await page.getByTestId("consent-no").click();
    await page.waitForTimeout(800);
    expect((await context.cookies()).find((c) => c.name === "gs_guest")).toBeUndefined();
    await context.close();
  });

  test("P8 送不出去：成績留在本機，網路恢復後再送", async ({ browser }, info) => {
    test.skip(info.project.name !== "desktop", "電腦測");
    const context = await newBrowser(browser);
    const page = await hydratedPage(context);
    await page.route("**/api/games/egg-crepe-flip/records/sync", (route) => route.abort());
    await enter(page);
    await playToFinal(page);
    await page.waitForTimeout(1200);
    expect((await context.cookies()).find((c) => c.name === "gs_guest")).toBeUndefined();
    const pending = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("game-station:egg-crepe-flip:")));
    expect(pending.length).toBeGreaterThan(1);
    await page.unroute("**/api/games/egg-crepe-flip/records/sync");
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect.poll(async () => (await context.cookies()).find((c) => c.name === "gs_guest") !== undefined, { timeout: 15_000 }).toBe(true);
    await context.close();
  });

  test("玩完一局只回報一次遊玩次數", async ({ page }) => {
    const posts: string[] = [];
    page.on("request", (request) => {
      if (request.method() === "POST" && request.url().includes("/api/play-count/")) posts.push(request.url());
    });
    await enter(page);
    await playToFinal(page);
    await expect.poll(() => posts.length, { timeout: 10_000 }).toBe(1);
    expect(posts[0]).toContain("egg-crepe-flip");
  });
});

test.describe("名次狀態與 Google 帳號", () => {
  test("T6 沒有身分：排行顯示「玩一局就會上榜」；有訪客但本週沒成績：還沒有成績", async ({ browser }, info) => {
    test.skip(info.project.name !== "desktop", "電腦測");
    const context = await newBrowser(browser);
    const page = await hydratedPage(context);
    await page.goto(GAME);
    await page.getByTestId("rank-tab").click();
    await expect(page.getByTestId("rank-mine")).toHaveAttribute("data-kind", "join", { timeout: 15_000 });
    // 上週才有成績的訪客：本週是「還沒有成績」、歷史有名次
    const posted = await context.request.post(`${RECORDS}/sync`, { headers: { Origin: ORIGIN }, data: { rules: 1, syncId: `id-${unique()}`, playerId: null, bests: [best(300, 5, Date.now() - 8 * 86_400_000)] } });
    expect(posted.status()).toBe(200);
    await page.reload();
    await page.getByTestId("rank-tab").click();
    await expect(page.getByTestId("rank-mine")).toHaveAttribute("data-kind", "none", { timeout: 15_000 });
    await page.getByTestId("rank-scope-all").click();
    await expect(page.getByTestId("rank-mine")).toHaveAttribute("data-kind", "ranked", { timeout: 15_000 });
    await context.close();
  });

  test("P2 P9 登入 Google：玩完一局的最佳總分存到帳號，換一台裝置看得到；登出時清掉這台的本機紀錄", async ({ browser }, info) => {
    test.skip(info.project.name !== "desktop", "電腦測");
    const sub = `e2e-crepe-${unique()}`;
    const contextA = await newBrowser(browser);
    await contextA.addCookies([{ name: "fake_sub", value: sub, domain: "localhost", path: "/" }]);
    const page = await hydratedPage(contextA);
    await page.goto(GAME);
    await page.getByTestId("login-button").first().click();
    await expect(page.getByTestId("banner-ok")).toBeVisible();
    await enter(page);
    await playToFinal(page);
    const result = (await snap(page)).result!;
    await expect.poll(async () => ((await (await contextA.request.get(RECORDS)).json()) as Body)?.best?.score ?? null, { timeout: 15_000 }).toBe(result.score);
    // 另一台裝置用同一個 Google 帳號登入
    const contextB = await newBrowser(browser);
    await contextB.addCookies([{ name: "fake_sub", value: sub, domain: "localhost", path: "/" }]);
    const other = await hydratedPage(contextB);
    await other.goto(GAME);
    await other.getByTestId("login-button").first().click();
    await expect(other.getByTestId("banner-ok")).toBeVisible();
    await expect(other.getByTestId("best-score")).toHaveText(new Intl.NumberFormat("zh-TW").format(result.score), { timeout: 15_000 });
    // 登出：這台的翻蛋餅本機紀錄清掉
    await page.goto("/me");
    await page.getByRole("button", { name: "登出" }).click();
    await expect(page.getByTestId("banner-info")).toHaveText(/已經登出了/);
    const local = await page.evaluate((key) => {
      const records = JSON.parse(localStorage.getItem(key) ?? "{}") as { best?: unknown };
      const extra = Object.keys(localStorage).filter((k) => k.startsWith("game-station:egg-crepe-flip:run:"));
      const pending = JSON.parse(localStorage.getItem("game-station:egg-crepe-flip:pending:v1") ?? "{}") as { bests?: unknown[] };
      return { best: records.best ?? null, inbox: extra.length, pending: pending.bests?.length ?? 0 };
    }, LOCAL);
    expect(local).toEqual({ best: null, inbox: 0, pending: 0 });
    await Promise.all([contextA.close(), contextB.close()]);
  });
});

test.describe("CPU 降速", () => {
  test("N4 CPU 降速 4 倍：煎、翻面、上盤平均 ≥ 30 fps", async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "電腦測（實機另列人工確認）");
    await enter(page);
    // 先等著色器編譯完（第一次畫面會卡一下，不算在平均裡）
    await page.waitForTimeout(1500);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    // 1.5 倍速讓量測的 8 秒裡包含煎、翻面和上盤
    await page.evaluate(() => {
      const s = window.__eggCrepeFlip.session;
      s.autopilot = true;
      s.timeScale = 1.5;
    });
    const fps = await page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          let frames = 0;
          const start = performance.now();
          const step = () => {
            frames++;
            if (performance.now() - start < 8000) requestAnimationFrame(step);
            else resolve((frames * 1000) / (performance.now() - start));
          };
          requestAnimationFrame(step);
        }),
    );
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    console.log(`N4 平均 ${fps.toFixed(1)} fps`);
    expect(fps).toBeGreaterThanOrEqual(30);
  });
});

test.describe("Codex 審查", () => {
  test("P8 待送累積超過一次的上限（9 週＋這一局）：分批送出、每批 ≤ 8 筆、全部 200，不會整批被丟掉", async ({ browser }, info) => {
    test.skip(info.project.name !== "desktop", "電腦測");
    const context = await newBrowser(browser);
    const page = await hydratedPage(context);
    const batches: { size: number; status: number }[] = [];
    page.on("response", async (response) => {
      if (!response.url().includes(`${RECORDS}/sync`)) return;
      const body = JSON.parse(response.request().postData() ?? "{}") as { bests?: unknown[] };
      batches.push({ size: body.bests?.length ?? 0, status: response.status() });
    });
    await page.goto(GAME);
    await page.evaluate(() => {
      const week = 7 * 86_400_000;
      const bests = Array.from({ length: 9 }, (_, i) => ({ score: 100 + i, dishes: 3, input: "hold", achievedAt: Date.now() - (i + 1) * week }));
      localStorage.setItem("game-station:egg-crepe-flip:pending:v1", JSON.stringify({ guestSyncId: `seed-${Date.now().toString(36)}`, bests }));
    });
    await page.reload();
    await enter(page);
    await playToFinal(page);
    await expect.poll(() => batches.reduce((sum, b) => sum + b.size, 0), { timeout: 20_000 }).toBe(10);
    expect(batches.every((b) => b.size <= 8 && b.status === 200), JSON.stringify(batches)).toBe(true);
    const left = await page.evaluate(() => (JSON.parse(localStorage.getItem("game-station:egg-crepe-flip:pending:v1") ?? "{}") as { bests?: unknown[] }).bests?.length ?? 0);
    expect(left).toBe(0);
    await context.close();
  });

  test("第一份飛出鍋外、掉出畫面後重新開始：新一局的蛋餅看得到", async ({ page }) => {
    await enter(page);
    // 前 3 份最重是玉米 1.10：力道 1.5 → k ≥ 1.36，原味、蔥花一定飛出，玉米可能轉過頭；抽到玉米就重開
    for (let i = 0; i < 10 && (await snap(page)).order.flavor === "corn"; i++) {
      await page.keyboard.press("Escape");
      await page.getByTestId("restart-button").click();
    }
    expect((await snap(page)).order.flavor).not.toBe("corn");
    await page.evaluate(() => window.__eggCrepeFlip.session.flip(1.5));
    await expect.poll(async () => (await snap(page)).landing?.verdict ?? null, { timeout: 10_000 }).toBe("out");
    await expect.poll(() => page.evaluate(() => window.__eggCrepeFlip.scene.stats.crepe), { timeout: 5000 }).toBe(false);
    await page.keyboard.press("Escape");
    await page.getByTestId("restart-button").click();
    await expect.poll(() => page.evaluate(() => window.__eggCrepeFlip.scene.stats.crepe), { timeout: 5000 }).toBe(true);
  });

  test("上盤途中關掉減少動態效果：照常走完上盤、換下一份，沒有錯誤", async ({ browser }, info) => {
    test.skip(info.project.name !== "desktop", "電腦測");
    const context = await browser.newContext({ reducedMotion: "reduce", extraHTTPHeaders: { "cf-connecting-ip": randomIp() } });
    const page = await hydratedPage(context);
    const problems = watchConsole(page);
    await enter(page);
    await page.evaluate(() => (window.__eggCrepeFlip.session.autopilot = true));
    await expect.poll(() => page.evaluate(() => window.__eggCrepeFlip.scene.stats.pieces), { timeout: 30_000 }).toBe(5);
    const no = (await snap(page)).order.no;
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await expect(page.getByTestId("game-stage")).toHaveAttribute("data-reduced-motion", "false");
    await expect.poll(async () => (await snap(page)).order.no, { timeout: 10_000 }).toBe(no + 1);
    expect(problems).toEqual([]);
    await context.close();
  });
});
