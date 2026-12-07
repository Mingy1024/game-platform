# 早餐店翻蛋餅：實作計畫

- 設計稿：https://claude.ai/artifact/8zx11pTn9CMi2aT1d2UH1B
- 呈現畫面：https://claude.ai/artifact/UbrC23WDGnynuqnnXHtTqs（第 4 版）
- 驗收標準：docs/acceptance/egg-crepe-flip.md（163 條）
- 開始日期：2026-12-07
- 狀態：實作中

## 做法

| 層 | 位置 |
|---|---|
| 感測器共用模組（不依賴 DOM 事件型別以外的東西） | `lib/input/motion.ts`（權限、收不到資料、甩動偵測；倒啤酒之後共用） |
| 純邏輯（不依賴 three.js、DOM） | `lib/games/egg-crepe-flip/`（config、physics、orders、session、records、account-records、sync-state、records-store、account-sync、leaderboard、share-code、meta、share/card） |
| 3D 場景（three.js） | `app/games/egg-crepe-flip/`（scene.ts 由呈現畫面移植、crepe-model.ts、sound.ts） |
| 畫面 | `app/components/egg-crepe-flip/`（介紹頁、遊戲畫面、各面板） |
| 伺服器 | `server/api/games/egg-crepe-flip/`、`server/utils/egg-crepe-flip-records.ts`、migration `0011` |
| 文字 | `lib/i18n/dictionaries/*.ts` 的 `eggCrepeFlip`（七種語言） |

## 同步檢查表（docs/dev/sync-checklist.md）

沿用和尚端湯上塔的做法：伺服器只存「取最佳」的紀錄，沒有累計次數，重送一定冪等，不需要批次代碼。

和和尚不同的地方：

- **比較規則**：總分高的較好；同分份數少的較好；再同先達成的較好（T2）。
- **兩張榜**：歷史（period = `all`）與本週（period = 達成時間換算成台灣時間那一週的週一，例如 `2026-12-07`）。一筆候選送到伺服器後，伺服器同時用它更新 `all` 和那一週兩列，各自取最佳。
- **待上傳去重的鍵是「達成的那一週」**：同一週只留最好的一筆。如果只留整體最好的一筆，上週的高分會把本週較低的成績蓋掉，本週榜就少了這個人。
- 帳號紀錄（GET 回來的）只有歷史最佳一筆 `{ best: { score, dishes, input } | null }`；最多份數、最長連續只存本機。

### 第 1 節：共用狀態與寫入者

| 狀態 | 存在哪裡 | 誰會寫 | 怎麼避免同時寫 | 測試 |
|---|---|---|---|---|
| 本機紀錄（顯示用快取） | `game-station:egg-crepe-flip:v1` | 結算（`recordRun`）、同步回應（`adoptAccountRecords`）、登出清空 | 只當顯示快取；送伺服器的資料照實記在 inbox，不拿快取判斷「不用上傳」 | 單元 J1、P4 |
| 待上傳（pending） | `game-station:egg-crepe-flip:pending:v1` | 只在同步的 Web Lock 裡：收 inbox、送出成功後移除已確認的、登出清空 | 鎖裡讀→改→寫。內容 `{ guestSyncId, bests: [{score, dishes, input, achievedAt}] }`，同一週只留最好的一筆 | 單元 P4 |
| inbox | `game-station:egg-crepe-flip:run:<隨機代碼>` | 結算時新增一個新 key | 只新增；鎖裡的同步先寫成功 pending 才刪 inbox | 單元 P8 |
| 登出記號 | `game-station:account:signed-out` | 沿用平台 | 其他分頁收到就當作已登出，epoch 作廢送出中的請求 | 沿用 |
| 伺服器 `egg_crepe_flip_bests` | D1 | `POST /records/sync`、訪客併入 | 條件更新 `WHERE score < ? OR (score = ? AND dishes > ?) OR (… AND achieved_at > ?)`；沒有就建立，撞到主鍵（P2002）重試 | 單元 P4、P7 |
| 訪客與 cookie `gs_guest` | D1、cookie | 沿用平台 | `mergeGuest` 加上這張表的合併（同一個 D1 batch，兩種 period 都併） | 單元 P7 |

不支援 Web Locks：不鎖。所有寫入都是取最佳，兩個分頁各送一次不會出錯；pending 的移除只移除「同一週、不比送出那筆好」的項目，多送不會丟資料。

### 第 2 節：每個請求的結果

| 結果 | 處理 | 測試 |
|---|---|---|
| 沒有回應（離線、逾時） | pending 原封不動；`online`、下一局結算、打開介紹頁或 /me 時重送 | E2E P8 |
| 伺服器已寫入但回應沒收到 | 重送同樣的 bests：取最佳冪等；建立訪客用同一個 `guestSyncId` 找回同一個訪客 | E2E T9 |
| 400 | 格式或範圍不對（正常前端不會送出）：丟掉這一批，不再重送 | E2E P5 |
| 401 | Google：`expireSession`，本機與 pending 留著；訪客 cookie 無效：`expireGuest`，pending 留著 | E2E P3 |
| 403 consent_required | pending 留著，結算顯示上榜詢問 | E2E T10 |
| 403 其他、413、429、5xx、格式不對 | 暫時失敗，pending 留著，下次重送 | E2E P6 |
| 409 account_mismatch | epoch +1、重新讀登入狀態；pending 留著送給新身分 | E2E P3 |
| 晚到的回應，期間已登出或換帳號 | epoch 或登出記號變了就丟掉 | 程式同和尚 |
| 晚到的回應，期間本機有更新 | 套用時取「帳號、pending、本機」三者最佳，不蓋掉新的 | 單元 P4（overlay） |
| 送到一半頁面關掉 | pending 在 localStorage，新頁面接手重送（冪等） | 單元 P8 |

### 第 3、4 節：重複與並行

- 沒有「會增加」的寫入，全部是取最佳；重送、兩個分頁同時送、訪客併入與同步同時發生，結果都一樣。
- 兩個分頁同時結算：各自新增 inbox key，不會互相覆蓋。

### 第 5 節：時間與日期

- 週的換算一律用**達成時間**（`achievedAt`，前端記的毫秒）換台灣日期再取週一（P12），伺服器不用收到的時間。跨週一 00:00 時，週日 23:59 達成、週一 00:01 才送到的成績算上週。
- 手機時鐘比伺服器快：achievedAt 比現在晚超過 1 天的那一筆略過（P5）；寫入時 `achievedAt = min(achievedAt, now)`，週也用夾過的時間算。
- 本週榜的快取 key 含週一日期，換週自動是新的一份（T5）。

### 第 6 節：觸發與重送

同和尚：變成已登入、結算、`online`、打開介紹頁或 /me、訪客併入後；只看介紹頁不送（P11）。總分 0 的局不送（不會上榜，P11）。

### 第 7 節：登入狀態的結束方式

| 情況 | 本機資料 | 這一頁登入狀態 | 其他分頁 |
|---|---|---|---|
| 這一頁按登出 | 清本機紀錄、pending、inbox；最後才發布新的身分狀態 | 已登出 | 收到登出記號，epoch +1、清空、重新讀取 |
| 刪除帳號 | 同上；伺服器 CASCADE 刪 egg_crepe_flip_bests | 已登出 | 同上 |
| 401（過期） | 留著（下次登入併進帳號） | `expireSession` | 各自收到 401 時處理 |
| 過期後另一個分頁直接登入別的帳號 | 留著，送給目前 cookie 的帳號 | 附上的 playerId 與 cookie 不同，伺服器回 409，重新讀取 | — |
| 刪除訪客紀錄 | 同登出 | 沒有身分 | 同登出 |

### 第 8 節：退路

排行榜開關（FLAGS.leaderboard）關掉時不建立訪客、不顯示排行；登入開關關掉時完全不送。

## 偏離清單

| 項目 | 設計稿 | 實作 | 原因 |
|---|---|---|---|
| 飛出鍋外 | 落點偏移 (k − 1) × 1.1，先判飛出 | k > 1 那側係數 2.2；判定順序 折到 → 飛出 → 轉過頭 → 熟度 | 2026-12-07 使用者決定（原公式太用力飛不出鍋、輕點反而飛出），設計稿 Main 已同步 |
| 最佳紀錄表欄位 | players.id、總分、份數、操作方式、達成時間 | 多一個 period 欄（all 或週一日期） | 本週榜要知道是哪一週 |
| 感測器權限 | iOS 用 requestPermission；Android 沒有這個函式，直接可用 | 只有回 "denied" 才當拒絕，"prompt" 等其他值都先試甩手機（1 秒收不到資料再改按住） | Android Chrome 也有 requestPermission 而且回 "prompt"，照原寫法 Android 永遠用不到甩手機 |
| 暫停選單標題 | 「暫停中」 | 沿用全站共用的「已暫停」 | 各款遊戲暫停選單標題一致；說明、按鈕文字照設計稿 |
| 結算總分跑動 | 0.8 秒 | 共用 CountUp 元件加 duration 參數（預設維持 1.2 秒） | 其他遊戲行為不變，翻蛋餅傳 800 |
| 分類順序 | 休閒＋反應 | catalog 寫 ["reflex", "casual"] | 主分類放反應，兩個分類頁都找得到 |
| 結算登入提示 | 「登入提示（開關打開時）」 | 未登入且開關打開時顯示登入按鈕；歐盟還沒決定的訪客先顯示上榜詢問 | 和其他遊戲的結算一致 |
| 分數牌連續提示 | 一行 | 太長時（越南文「3 cái liên tiếp ×1.2」）在分數牌內平均斷成兩行 | 360 px 時一行放不下，K6 |
| 上盤切段幾何 | 沒寫細節 | 螺旋每圈 30 個點、倒角 1 段 | 原本每圈 56 點、倒角 2 段，五段加陰影 6.7 萬三角形超過 H7 的 5 萬 |
| 煎的循環音 | MP3 | sizzle-loop 用 WAV | MP3 編碼會在頭尾補靜音，循環有空隙（08-audio 的規則） |

## Codex 審查（2026-12-08，三輪）

上線後請 Codex 靜態審查 021a2dd 三輪，每輪先驗證上一輪的修正再找新問題。原始報告在 `.scratch/egg-crepe-flip-codex/`（不進版控）。

| 輪 | 問題 | 處理 |
| --- | --- | --- |
| 1 | 登入過期後另一分頁換帳號，待送成績送給新帳號；換帳號後仍顯示上一個帳號的最佳 | 不修：第 7 節第 81 列的平台設計，五款共用；使用者決定維持現狀 |
| 1 | 同一筆成績跨週一重送，進兩週的週榜 | 週改用前端達成時間決定（`server/utils/egg-crepe-flip-records.ts`），`apply-sync.test.ts` |
| 1 | 待送超過 8 筆（好幾週沒上榜）整批被 400 拒絕再丟掉 | 每輪只送前 `MAX_SYNC_BESTS` 筆，`syncNow` 接著送 |
| 1 | 上盤途中關掉減少動態效果，場景出錯 | 減少動態效果分支也設好一般動畫要的起點 |
| 1 | 第一份飛出鍋外後重新開始，新一局的蛋餅看不見 | 場景改用點單物件判斷換份（重開時是新物件） |
| 1 | 暫停吞掉排好的上盤音效 | 延遲音效改用 AudioContext 時鐘排程，暫停時一起停 |
| 2 | 週榜那一列的達成時間可能落在上一週 | 週榜列的達成時間不早於那週週一 00:00 |
| 2 | 超過三批停在部分完成；一筆壞資料拖累整批 | 成功還有剩時多跑幾輪（最多再 10 輪），跑完還有剩不回 ok；送出前逐筆驗證 |
| 2 | 切換動態效果後透明度、鍋鏟殘留 | 兩個分支各自補齊 |
| 2 | WebGL 失敗分支缺 `crepe` 欄位；E2E 抽到玉米會跳過 | 補欄位；E2E 抽到玉米就重開 |
| 2 | localStorage 滿時已登入也送不出 | 不修：五款同一套同步設計（pending 先存才送） |
| 2 | 換週後前 100 名與自己的名次不同週 | 重讀名次時前 100 名過期就一起重讀 |
| 2 | 時間到後還會播出切段聲 | `over` 時取消排程中的音效 |
| 2 | three.js 材質色碼寫在 TS | 不修：色碼規則針對 UI；其他 three.js 遊戲相同 |
| 3 | 無效高分在「每週取最佳」時擠掉同週有效成績 | 讀 pending、inbox 時就用伺服器同一套單筆驗證（`validEntry`） |
| 3 | 切到減少動態效果後，既有切段留在橫躺或滑出的位置 | 減少動態效果分支每幀擺好五段 |
| 3 | 兩支排行請求剛好分在週界兩邊 | 名次回應加 `period`，兩邊期間不同就重讀舊的一邊 |
| 3 | 前景卡住時每格只算 0.25 秒，一局被拉長 | 遊戲時間上限放寬到 5 秒、照實際時間補算（切到背景本來就暫停） |
| 3 | 結算時按「上榜」，結算與成績圖沒有本週名次 | 按下後同步完重查名次 |
