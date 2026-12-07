import { CAMERA, FADE, SAFE } from "./config";
import type { Vec2 } from "./layouts";

/**
 * 鏡頭（F4、F5、F6、G7，第 3 版）。three.js 的場景照這裡的數值擺鏡頭；
 * 另外提供不依賴 three.js 的投影計算，單元測試用它檢查版型在畫線鏡頭下有沒有落在畫面內（D7）。
 */
export type Vec3 = [number, number, number];
export type CameraPose = { pos: Vec3; target: Vec3; fov: number };

const rad = (deg: number) => (deg * Math.PI) / 180;

/**
 * 畫線鏡頭（F4）：整層近俯視，從正上方偏前 68° 往下看；距離讓水平剛好放進 11.5 單位（每層的路在畫面上一樣寬）。
 * aspect：畫面寬 ÷ 高
 */
export function drawCamera(aspect: number): CameraPose {
  const { tilt, fov, width, target } = CAMERA.draw;
  const half = Math.tan(rad(fov) / 2);
  const d = width / 2 / (half * aspect);
  return { pos: [target[0], target[1] + Math.sin(rad(tilt)) * d, target[2] + Math.cos(rad(tilt)) * d], target: [...target], fov };
}

/**
 * 走路鏡頭的方向（往塔外的單位向量）：和尚離塔心 1.6 以上時是和尚離塔心的方向；在殿堂中央附近時沿用上一個方向（F5）。
 */
export function outwardOf(p: Vec2, previous: Vec2): Vec2 {
  const r = Math.hypot(p.x, p.z);
  return r > CAMERA.walk.keepRadius ? { x: p.x / r, z: p.z / r } : previous;
}

/**
 * 走路鏡頭（F5）：和尚後方 3.0、往塔外 1.9、高 1.95，看和尚前方 1.8（順著迴廊往前看，和尚落在畫面中下方）。
 * p：和尚的位置；(tx, tz)：面向；y：腳下高度；out：outwardOf 的結果
 */
export function walkCamera(p: Vec2, tx: number, tz: number, y: number, out: Vec2): CameraPose {
  const w = CAMERA.walk;
  const pos: Vec3 = [p.x - tx * w.behind + out.x * w.outward, y + w.height, p.z - tz * w.behind + out.z * w.outward];
  const target: Vec3 = [p.x + tx * w.ahead, y + w.lookY, p.z + tz * w.ahead];
  return { pos, target, fov: w.fov };
}

/**
 * 墜落的正面特寫（G7）：和尚前方 4.2、往塔外偏 0.9、比腳下高 1.7，看著和尚的上半身。
 * (tx, tz)：踩空時的面向；out：往塔外的方向
 */
export function fallCloseCamera(p: Vec2, tx: number, tz: number, y: number, out: Vec2): CameraPose {
  const f = CAMERA.fall;
  return {
    pos: [p.x + tx * f.front + out.x * f.side, y + f.height, p.z + tz * f.front + out.z * f.side],
    target: [p.x, y + 0.9, p.z],
    fov: f.fov,
  };
}

/** 跟拍的指數平滑：每秒 3（F5）。回傳這一格要往目標移動的比例 */
export const followFactor = (dt: number): number => 1 - Math.exp(-CAMERA.walk.follow * dt);

/**
 * 擋住和尚的柱子（F6）：柱子中心到「鏡頭→和尚」連線（俯視）的距離小於 0.75＋柱寬一半，而且比和尚靠近鏡頭。
 * camera、monk、post 都是俯視座標；halfWidth 是柱子寬度的一半
 */
export function blocksView(camera: Vec2, monk: Vec2, post: Vec2, halfWidth: number): boolean {
  const dx = monk.x - camera.x;
  const dz = monk.z - camera.z;
  const len2 = dx * dx + dz * dz || 1;
  const t = ((post.x - camera.x) * dx + (post.z - camera.z) * dz) / len2;
  if (t <= 0 || t >= 1) return false;
  return Math.hypot(post.x - (camera.x + dx * t), post.z - (camera.z + dz * t)) < FADE.margin + halfWidth;
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: Vec3): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** 透視投影：世界座標 → 畫面 px（左上是 0,0）。在鏡頭後面回傳 null */
export function project(camera: CameraPose, point: Vec3, width: number = SAFE.width, height: number = SAFE.height): { x: number; y: number } | null {
  const forward = norm(sub(camera.target, camera.pos));
  const right = norm(cross(forward, [0, 1, 0]));
  const up = cross(right, forward);
  const d = sub(point, camera.pos);
  const depth = dot(d, forward);
  if (depth <= 0) return null;
  const half = Math.tan((camera.fov * Math.PI) / 360);
  const aspect = width / height;
  return {
    x: ((dot(d, right) / (depth * half * aspect)) * 0.5 + 0.5) * width,
    y: (0.5 - (dot(d, up) / (depth * half)) * 0.5) * height,
  };
}

/** 畫面上的點在不在安全區（不被上方 HUD、下方按鈕蓋住，D7） */
export const inSafeArea = (p: { x: number; y: number } | null): boolean =>
  p !== null && p.x >= 0 && p.x <= SAFE.width && p.y >= SAFE.top && p.y <= SAFE.height - SAFE.bottom;
