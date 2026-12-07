# 早餐店翻蛋餅：音效與背景音樂提示詞

用本機 Stable Audio 3 生成（`small-sfx`、`small-music`），每種音效 3 個不同方向各一版、背景音樂 5 首。選片頁選定後匯出進 `public/games/egg-crepe-flip/0.1.0/`。

- 音效提示詞前面都加 `TrackType: SFX, `；負面提示詞 `music, singing, speech, voices, chanting, distortion, clipping, low quality, noisy, hum`
- 音樂提示詞前面都加 `TrackType: Music, VocalType: Instrumental, `；負面提示詞 `vocals, singing, speech, choir, chanting, distortion, harsh noise, low quality, lo-fi crackle, sfx, crowd`
- 腳本：`StableAudio3/gen_egg_crepe_flip.py`、`gen_egg_crepe_flip_bgm.py`

## 音效（10 種 × 3 方向）

| 檔名 | 用途 | 長度 | 第 1 版 | 第 2 版 | 第 3 版 |
|---|---|---|---|---|---|
| sizzle-loop.wav | 煎（循環，熟度越高越大、越脆） | 3 秒循環 | 鐵板煎台，脆、小油泡劈啪 | 不沾鍋小火，柔和溫暖的嘶聲 | 忙碌的早餐攤，熱鬧的爆裂與油花 |
| toss.mp3 | 甩鍋翻面 | 0.45 秒 | 平底鍋往上一甩的短風聲 | 蛋餅在空中軟軟翻動的卡通聲 | 鍋子刮過爐架再往上甩 |
| land.mp3 | 落回鍋裡 | 0.45 秒 | 軟軟拍在油鍋上＋一陣滋滋 | 輕輕彈一下的圓潤落地（卡通） | 麵糊拍在熱鐵上，清脆有力 |
| drop.mp3 | 飛出鍋外掉地 | 0.9 秒 | 掉在磁磚地上的濕 splat（喜感） | 卡通下墜哨音＋軟軟的咚 | 擦過鍋邊後遠遠的一聲啪 |
| burn.mp3 | 燒焦 | 1.0 秒 | 焦掉的劈啪＋冒煙嘶聲 | 低沉下降的兩個悶號音（遊戲失敗提示） | 蒸氣噴一口＋焦脆聲淡出 |
| plate.mp3 | 切段與裝盤（落鍋後 1.7 秒） | 1.2 秒 | 鍋鏟在砧板上切四刀 | 捲好的蛋餅滑上瓷盤＋輕碰 | 馬林巴兩聲叮＋鍋鏟刮一下 |
| combo.mp3 | 連續加成（×1.2、×1.5） | 0.8 秒 | 鐵琴三音上行琶音 | 收銀機叮＋銅板聲 | 滑哨往上＋俏皮的啵 |
| countdown.mp3 | 最後 3 秒倒數 | 0.18 秒 | 廚房計時器嗶 | 木頭滴答 | 小鈴叮 |
| time-up.mp3 | 時間到（打烊） | 1.6 秒 | 機械廚房計時器響鈴 | 打烊的兩聲溫暖下行鐘聲 | 小喇叭一聲＋鼓滾收尾（卡通） |
| ui-click.mp3 | 按鈕 | 0.12 秒 | 圓潤的塑膠按鍵聲 | 筷子輕敲盤子 | 柔和的泡泡啵 |

完整英文提示詞：

- **sizzle-loop**
  1. egg batter frying on a hot flat iron griddle, continuous crisp oily sizzle and tiny popping bubbles, steady volume, close, no voices, no music
  2. soft gentle frying in a nonstick pan on low heat, mellow continuous hiss with a warm buttery texture, steady and calm, no voices, no music
  3. busy breakfast stall griddle, lively crackling sizzle with small spatters and bright pops, steady energetic loop, no voices, no music
- **toss**
  1. a quick whoosh of a frying pan being flicked upward, short airy swish, light and fast, no voices, no music
  2. a pancake flapping as it flips through the air, soft floppy flutter with a tiny wobble, playful cartoon, no voices, no music
  3. a metal frying pan jerked upward with a short scrape of the pan on a stove grate and a rising swish, no voices, no music
- **land**
  1. a soft floppy pancake landing flat in a hot oiled pan, gentle slap followed by a short burst of sizzle, satisfying, no voices, no music
  2. a light cushioned thump of a crepe falling back into a pan with a tiny bounce, round and warm, cartoonish, no voices, no music
  3. a wet flat smack of batter hitting hot metal, crisp and punchy with a bright hiss tail, no voices, no music
- **drop**
  1. a pancake sliding off the edge of a pan and splatting onto a tiled kitchen floor, soft wet splat, comedic, no voices, no music
  2. comedic cartoon falling whistle sliding downward in pitch ending with a soft floppy thud, playful oops, no voices, no music
  3. a crepe brushing past the metal rim of a pan then a dull distant flop on the floor, short and clumsy, no voices, no music
- **burn**
  1. food burning in a hot pan, harsh crackling sizzle with a puff of smoke hiss, short and dry, no voices, no music
  2. a sad low descending two note muted horn, gentle failure cue for a casual cooking game, soft and short, no voices
  3. a steam vent puff and a crispy charred crackle fading out, smoky, short, no voices, no music
- **plate**
  1. a metal spatula chopping four quick times on a cutting board, crisp rhythmic taps, clean and close, no voices, no music
  2. rolled food sliding onto a ceramic plate with a soft clink, satisfying serving sound, warm and short, no voices, no music
  3. a light cheerful marimba ding ding with a spatula scrape, done and served cue, bright and friendly, no voices
- **combo**
  1. a bright rising three note glockenspiel arpeggio, combo bonus chime for a casual mobile game, sparkling, no voices
  2. a cheerful cash register bell ding with a small coin clink, happy reward, short, no voices, no music
  3. a quick upward slide whistle with a playful pop at the end, cartoon combo cue, bouncy, no voices, no music
- **countdown**
  1. a single short clean kitchen timer beep, mid pitch, crisp, no tail, no voices, no music
  2. a single short wooden tick tock click, dry and crisp, no tail, no voices, no music
  3. a single short soft bell ping, round and clear, short decay, no voices, no music
- **time-up**
  1. a classic mechanical kitchen timer ring, brief metallic bell rattle, closing time, no voices, no music
  2. a friendly shop closing jingle, two bright chime notes descending warmly, end of shift, no voices
  3. a short brass horn toot and a little drum roll stop, game over but cheerful, cartoon, no voices
- **ui-click**
  1. soft short UI button tap, a rounded plastic click with a tiny pop, clean and dry, casual mobile game, no voices, no music
  2. a tiny wooden chopstick tap on a plate, short crisp click, no tail, no voices, no music
  3. a soft short bubble pop button sound, round and gentle, no voices, no music

## 背景音樂（5 首，各 32 小節循環）

| id | 曲風 | BPM | 提示詞（接在共同前綴後） |
|---|---|---|---|
| morning-radio | 城市流行＋放克：早餐店收音機 | 100 | Genre: City Pop, Genre: Funk. A sunny early morning at a busy neighborhood breakfast shop, like a warm AM radio playing in the background. Clean funky electric guitar, round slap bass, bright electric piano, light disco drums, cheerful and bustling, 100 BPM. |
| griddle-bounce | 卡通搖擺：早餐尖峰手忙腳亂 | 112 | Genre: Cartoon, Genre: Swing. A bouncy comic tune for a cook flipping crepes fast during the morning rush. Pizzicato strings, muted trumpet, xylophone, walking upright bass, brushed snare swing groove, playful and hurried, 112 BPM. |
| soy-milk-lofi | Lo-fi 爵士：豆漿的悠閒早晨 | 86 | Genre: Lo-fi Hip Hop, Genre: Jazz. A cozy chill beat for a calm breakfast shop morning with warm soy milk. Mellow Rhodes chords, soft jazzy guitar, warm bass, laid-back boom bap drums, gentle and friendly, clean mix, 86 BPM. |
| folk-market | 民謡流行：清晨市場 | 96 | Genre: Asian Folk, Genre: Pop. A light cheerful morning street market tune. Plucked ukulele and pipa, bamboo flute melody, hand percussion and woodblock, soft bass, warm and homey, 96 BPM. |
| rush-hour | 電子流行＋晶片音樂：快節奏 | 124 | Genre: Electropop, Genre: Chiptune. An energetic upbeat track for a fast cooking game rush hour. Bouncy synth bass, bright square lead melody, crisp electronic drums with claps, sparkling arpeggios, fun and driving but not harsh, 124 BPM. |

## 生成紀錄

- 2026-12-07 第一輪生成（音效 30 個、背景音樂 5 首），一輪就選定，沒有重新生成。
- 選片頁：https://claude.ai/artifact/KZc5ErKwr8VaC8cgjs4xY6（選擇存在頁面資料庫 `picks/<名稱>`）
- 匯出腳本：`StableAudio3/export_egg_crepe_flip.py <sfx 資料夾>`、`export_egg_crepe_flip_bgm.py <輸出路徑> 0.86 folk-market`；選定結果在 `outputs/egg-crepe-flip/picks.json`

| 檔名 | 選用 | 方向 | 大小 |
|---|---|---|---|
| sizzle-loop.wav | 第 1 版 | 鐵板煎台，脆 | 187.5 KB |
| toss.mp3 | 第 3 版 | 鍋子刮過爐架再甩 | 7.4 KB |
| land.mp3 | 第 1 版 | 軟拍＋滋滋 | 7.4 KB |
| drop.mp3 | 第 1 版 | 掉在磁磚地上的濕 splat | 13.3 KB |
| burn.mp3 | 第 1 版 | 焦劈啪＋冒煙 | 14.8 KB |
| plate.mp3 | 第 1 版 | 鍋鏟切四刀 | 17.7 KB |
| combo.mp3 | 第 1 版 | 鐵琴上行琶音 | 12.3 KB |
| countdown.mp3 | 第 1 版 | 計時器嗶 | 3.4 KB |
| time-up.mp3 | 第 3 版 | 小喇叭＋鼓滾 | 23.1 KB |
| ui-click.mp3 | 第 2 版 | 筷子敲盤 | 3.0 KB |
| **音效合計** | | | **289.9 KB**（上限 700 KB） |
| music/bgm.mp3 | folk-market | 清晨市場（民謠流行，96 BPM，80 秒循環） | 625.5 KB（單聲道 64 kbps，上限 750 KB） |
