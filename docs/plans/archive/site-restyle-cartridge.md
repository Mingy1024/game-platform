# 全站改版：小小卡匣（暖白朱紅）

設計稿：https://claude.ai/artifact/9THFWouB2xYHtZMCXjSyGj（Design 畫布，127 張畫板，「設計索引」頁有各畫板對應的路由與元件）

## 目標

- 整站版面與樣式照設計稿調整，站名從「遊戲小站」改成「小小卡匣」（七種語言）。
- 範圍包含網站頁面、四款遊戲的介紹頁、全站排行、我的紀錄與帳號設定、資訊頁、錯誤頁，以及遊戲內的 HUD、暫停、結算、分享面板（使用者 2026-11-28 選「全部，含遊戲內 HUD」）。
- 能共用的部分拆成元件，內容與資料用 props 傳入。
- 所有色碼集中在 `app/assets/css/tokens.css`，分類命名；元件只用變數（Tailwind 語意 class 或 `var(--…)`），之後換色只改變數。

## 色彩變數分類（tokens.css）

1. 原色（palette）：`--palette-*`，只在 tokens.css 內被引用。
2. 網站語意色：底色、面板、頁首、主視覺、文字、次要文字、線條、主要行動、強調、卡片。
3. 卡匣：外殼、殼邊、殼底、書架、投影、金屬接點、標籤框。
4. 狀態：成功、錯誤、資訊、危險、停用、骨架。
5. 名次獎牌：金、銀、銅。
6. 遮罩與陰影。
7. 第三方品牌色：Google、LINE、Facebook、X（不能改，但也集中）。
8. 遊戲畫面共用（深色舞台、HUD、暫停、結算面板）。
9. 各遊戲專屬：精準停車、和尚、礦坑、辦公室。

Tailwind：`@theme inline` 把語意色對應成 `bg-ground`、`text-dim`、`border-line`、`bg-action` 等 class。

## 共用元件

| 元件 | 用途 | 用在 |
| --- | --- | --- |
| `catalog/GameCartridge` | 遊戲卡匣（list 直式、row 橫式、cover 只有封面） | 首頁、目錄、分類、主推區 |
| `catalog/GameGrid` | 卡匣網格（電腦 4 欄、手機橫式 1 欄） | 首頁、目錄、分類 |
| `catalog/CategoryFilter` | 首頁分類圖示列（全部／益智／反應／休閒） | 首頁 |
| `catalog/CategoryNav` | 分類卡片入口 | 分類頁 |
| `catalog/FeaturedGame` | 首頁主推橫幅（兩個傾斜卡匣） | 首頁 |
| `layout/PageHeading` | 頁標題＋說明 | 內頁 |
| `layout/GameIntroLayout` | 遊戲介紹頁骨架：麵包屑、標題、分類 chip、主視覺、出發區、紀錄卡、怎麼玩、廣告、計分、FAQ | 四款遊戲介紹頁 |
| `intro/HowToSteps` | 三步驟＋按鍵 chip | 介紹頁 |
| `intro/FaqList` | 常見問題＋更新紀錄 | 介紹頁 |
| `intro/StartBoard`、`intro/ModeRow` | 出發區外框與一列模式 | 四款出發看板 |
| `ui/AppButton` | 按鈕（primary／secondary／quiet／outline／danger／ghost） | 全站 |
| `ui/Chip`、`ui/Tag` | 標籤 | 全站 |
| `ui/Tabs` | 我的紀錄／全站排行頁籤 | 介紹頁 |
| `ui/StatGrid` | 數據格 | 紀錄卡、我的紀錄 |
| `rank/RankRow`、`rank/ScopeChips` | 排行列、範圍切換 | 四款全站排行 |
| `game/StageBar`、`game/PauseMenu`、`game/StageButton` | 遊戲畫面共用 | 四款遊戲 |

## 步驟

- [x] tokens.css＋main.css 基礎樣式、字型
- [x] 共用 UI 元件（按鈕、chip、卡片、頁籤、橫幅）
- [x] 頁首、頁尾、語言選單、手機選單、麵包屑
- [x] 卡匣、首頁、目錄、分類、熱門榜
- [x] 遊戲介紹頁共用骨架，四款套用
- [x] 我的紀錄、帳號設定、登入狀態
- [x] 全站排行（四款）
- [x] 資訊頁、錯誤頁、廣告版位
- [x] 遊戲畫面：四款 HUD、暫停、結算、分享、載入與錯誤
- [x] 成績分享圖（satori）配色
- [x] 站名改「小小卡匣」七語、測試文字更新
- [x] 單元測試、typecheck、lint、E2E、截圖對照設計稿
- [x] 更新 FEATURES、CHANGELOG、ARCHITECTURE（元件與 token 說明）

## 與原始碼不同（依設計稿索引「已核定」）

- 首頁直接列出全部遊戲，拿掉「看全部遊戲」與最新 6 款截斷；頁首「遊戲」改為首頁遊戲區錨點。
- 麵包屑、熱門榜、我的紀錄、錯誤頁的「看全部遊戲」改成「回首頁遊戲區」。
- 錯誤頁文案改為卡匣文案。

## 結果與留下的事（2026-11-29）

- 成績圖已改成設計稿的 1200×630 橫式版型（四款共用 `scoreCard()`，2026-11-29 使用者要求補上）。
- 遊戲內 HUD：精準停車、辦公室的暫停與結算照稿改成深色舞台；和尚（山霧淺色）、礦坑（漫畫粗框）照稿保留各自美術，只把色碼換成變數。Phaser／three.js 場景本身的色碼屬於遊戲美術，留在場景程式裡。
