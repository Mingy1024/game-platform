import { AUDIO_READY, MUSIC_GAIN, MUSIC_URL, SOUND_BASE, SOUND_FILES, type SoundFile } from "@/lib/games/egg-crepe-flip/sound-mix";

type Loop = { source: AudioBufferSourceNode; gain: GainNode };
const SMOOTH = 0.08;

/**
 * 早餐店翻蛋餅的音效播放（Web Audio），結構和和尚端湯上塔的聲音類別相同：
 * - 遊戲畫面掛上時才建立並載入音檔，介紹頁不載入（M3）。
 * - 瀏覽器不支援、音檔載入失敗、還沒交檔（AUDIO_READY = false）時，所有方法都安靜地什麼都不做（M4）。
 * - 暫停、切分頁時整個 AudioContext 暫停，繼續後恢復（M3）。
 * - 音效、背景音樂各自一條匯流排，互不影響（M1）。
 * - 滋滋聲是循環音，音量與速率跟著熟度（M2）。
 */
export class CrepeSound {
  /** 開發用：最近播放過的音效，給自動測試檢查 */
  readonly log: { name: string; at: number }[] = [];
  loaded = 0;
  failed = 0;
  musicLoaded = false;

  private ctx: AudioContext | null = null;
  private sfxBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private buffers = new Map<SoundFile, AudioBuffer>();
  private sizzle: Loop | null = null;
  private music: Loop | null = null;
  private muted: boolean;
  private musicOn: boolean;
  private active = true;
  private disposed = false;
  /** 排在未來播放、還沒播完的音效（重新開始時取消） */
  private scheduled = new Set<AudioBufferSourceNode>();
  private readonly abort = new AbortController();

  constructor(muted: boolean, musicOn = true) {
    this.muted = muted;
    this.musicOn = musicOn;
    const Context =
      typeof window === "undefined" ? undefined : (window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext);
    if (!Context) return;
    try {
      this.ctx = new Context();
      const master = this.ctx.createGain();
      master.connect(this.ctx.destination);
      this.sfxBus = this.ctx.createGain();
      this.sfxBus.gain.value = muted ? 0 : 1;
      this.sfxBus.connect(master);
      this.musicBus = this.ctx.createGain();
      this.musicBus.gain.value = musicOn ? MUSIC_GAIN : 0;
      this.musicBus.connect(master);
    } catch {
      this.ctx = null;
    }
  }

  get state() {
    return { supported: this.ctx !== null, context: this.ctx?.state ?? "none", muted: this.muted, musicOn: this.musicOn, active: this.active, loaded: this.loaded, failed: this.failed, ready: AUDIO_READY, musicLoaded: this.musicLoaded };
  }

  /** 下載並解碼音檔（還沒交檔時不下載） */
  async load() {
    if (!this.ctx || !AUDIO_READY) return;
    const ctx = this.ctx;
    const fetchBuffer = async (url: string) => {
      const response = await fetch(url, { signal: this.abort.signal });
      if (!response.ok) throw new Error(`${response.status}`);
      return ctx.decodeAudioData(await response.arrayBuffer());
    };
    await Promise.all(
      SOUND_FILES.map(async (name) => {
        try {
          this.buffers.set(name, await fetchBuffer(SOUND_BASE + name));
          this.loaded++;
        } catch {
          this.failed++;
        }
      }),
    );
    try {
      const buffer = await fetchBuffer(MUSIC_URL);
      if (this.disposed || !this.musicBus) return;
      this.music = this.startLoop(buffer, this.musicBus, 1);
      this.musicLoaded = true;
    } catch {
      // 背景音樂載入失敗照常可玩
    }
  }

  private startLoop(buffer: AudioBuffer, bus: GainNode, volume: number): Loop | null {
    if (!this.ctx) return null;
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const gain = this.ctx.createGain();
    gain.gain.value = volume;
    source.connect(gain).connect(bus);
    source.start();
    return { source, gain };
  }

  /** 第一次按下時解鎖（瀏覽器規定要使用者操作後才能出聲） */
  unlock() {
    if (this.ctx?.state === "suspended" && this.active) void this.ctx.resume().catch(() => undefined);
  }

  play(name: SoundFile, options: { gain?: number; delay?: number } = {}) {
    this.log.push({ name, at: performance.now() });
    if (this.log.length > 50) this.log.shift();
    const buffer = this.buffers.get(name);
    if (!this.ctx || !this.sfxBus || !buffer || !this.active) return;
    // 延遲的音效用 AudioContext 的時鐘排程：暫停時 context 停住，排好的聲音跟著停、繼續後照常播出
    // （用 setTimeout 的話暫停期間到期、因為 inactive 被丟掉，Codex 審查第 1 輪）
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    const gain = this.ctx.createGain();
    gain.gain.value = options.gain ?? 1;
    source.connect(gain).connect(this.sfxBus);
    if (options.delay) {
      this.scheduled.add(source);
      source.onended = () => this.scheduled.delete(source);
    }
    source.start(this.ctx.currentTime + (options.delay ?? 0));
  }

  /** 每一格更新滋滋聲 */
  setSizzle(mix: { gain: number; rate: number }) {
    if (!this.ctx || !this.sfxBus) return;
    if (!this.sizzle) {
      const buffer = this.buffers.get("sizzle-loop.wav");
      if (!buffer) return;
      this.sizzle = this.startLoop(buffer, this.sfxBus, 0);
    }
    if (!this.sizzle) return;
    const now = this.ctx.currentTime;
    this.sizzle.gain.gain.setTargetAtTime(mix.gain, now, SMOOTH);
    this.sizzle.source.playbackRate.setTargetAtTime(mix.rate, now, SMOOTH);
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (this.ctx && this.sfxBus) this.sfxBus.gain.setTargetAtTime(muted ? 0 : 1, this.ctx.currentTime, SMOOTH);
  }

  setMusicOn(on: boolean) {
    this.musicOn = on;
    if (this.ctx && this.musicBus) this.musicBus.gain.setTargetAtTime(on ? MUSIC_GAIN : 0, this.ctx.currentTime, SMOOTH);
  }

  /** 暫停、切到背景時整個停住（M3） */
  setActive(active: boolean) {
    this.active = active;
    if (!this.ctx) return;
    if (active) void this.ctx.resume().catch(() => undefined);
    else void this.ctx.suspend().catch(() => undefined);
  }

  cancelScheduled() {
    for (const source of this.scheduled) {
      try {
        source.stop();
      } catch {
        // 已經停了
      }
    }
    this.scheduled.clear();
  }

  dispose() {
    this.disposed = true;
    this.abort.abort();
    this.cancelScheduled();
    this.music?.source.stop();
    this.sizzle?.source.stop();
    void this.ctx?.close().catch(() => undefined);
    this.ctx = null;
  }
}
