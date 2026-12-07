/**
 * 低幀率偵測（純邏輯，可單元測試）。
 * 以 0.5 秒為一窗算平均幀率；連續幾窗的平均都低於門檻，累計滿 seconds 秒就回報一次。
 * 不能看單一幀：幀時間會抖，平均 35 fps 時也常有一幀快過 40 fps，逐幀判斷會一直歸零、永遠不降畫質。
 */
export class LowFpsWatch {
  private windowTime = 0;
  private windowFrames = 0;
  private slowFor = 0;
  private fired = false;
  constructor(
    private readonly fps: number,
    private readonly seconds: number,
    private readonly window = 0.5,
  ) {}

  /** 每幀呼叫，dt 單位秒；達到條件的那一幀回傳 true（之後不再回報） */
  push(dt: number): boolean {
    if (this.fired || !(dt > 0)) return false;
    // 切到背景分頁回來的那一幀可能是好幾秒：不算
    if (dt > 0.5) return false;
    this.windowTime += dt;
    this.windowFrames += 1;
    if (this.windowTime < this.window) return false;
    const average = this.windowFrames / this.windowTime;
    if (average < this.fps) this.slowFor += this.windowTime;
    else this.slowFor = 0;
    this.windowTime = 0;
    this.windowFrames = 0;
    if (this.slowFor >= this.seconds) {
      this.fired = true;
      return true;
    }
    return false;
  }
}
