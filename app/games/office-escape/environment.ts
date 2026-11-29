import * as THREE from "three";
import { LANE_WIDTH_M } from "@/lib/games/office-escape/config";
import type { Layout } from "@/lib/games/office-escape/route";
import { toon } from "./characters";

/**
 * 四段場景的 3D 佈景（設計稿 A1～B4 的背景插畫：bg-office／bg-corridor／bg-elevator／bg-lobby）。
 * 照插畫的內容用 3D 蓋出來，和角色一起捲動、共用透視與光線，不再把插畫當一張貼圖放在遠處。
 *
 * - 第 1 段座位區：藍綠地毯、兩側辦公桌（隔板、螢幕、椅子）、盆栽、左邊整面夕陽落地窗、右邊書櫃、天花板吊燈
 * - 第 2 段走廊與影印區：灰色亮面地磚、左邊壁龕（影印機、層架）、右邊玻璃會議室、嵌燈
 * - 第 3 段電梯廳：木紋光牆、沙發、壁燈、畫作、盆栽
 * - 第 4 段大廳：米色大理石、木頭接待櫃台、橘色沙發與地毯、柱子、玻璃帷幕外的夜晚街景
 *
 * 同顏色、同形狀的零件合併成 InstancedMesh（一段只有幾十次繪製），描邊用放大一點的黑色背面，跟角色的卡通描邊一致。
 * 座標同場景：z 往前、+x 是畫面左邊。
 */

const INK = 0x1c1712;
/** 走道兩側的牆（地板寬 12 公尺） */
const WALL_X = 6.2;
/** 挑高天花板：鏡頭在 4.3 公尺高，天花板要在鏡頭上方 */
const CEIL_Y = 6.6;
/** 三條線最外側的邊界（線中心 ±1.4，再加半條線） */
const LANE_EDGE = LANE_WIDTH_M * 1.5;

export type SegmentLook = {
  fog: number;
  sky: number;
  ground: number;
  sun: number;
  sunPos: [number, number, number];
};

/** 各段的霧色與光線（取自插畫的主色調） */
export const LOOKS: SegmentLook[] = [
  { fog: 0xeeb08a, sky: 0xffe0c2, ground: 0x5f8f96, sun: 0xffb27a, sunPos: [9, 5, -2] },
  { fog: 0xe7c7a4, sky: 0xfff0dc, ground: 0x8a8590, sun: 0xffd2a0, sunPos: [3, 8, -3] },
  { fog: 0xe5b98e, sky: 0xffe6c8, ground: 0x8d8790, sun: 0xffc58a, sunPos: [-3, 8, -3] },
  { fog: 0x9aa6c8, sky: 0xffe9cf, ground: 0xb8a698, sun: 0xffd6a8, sunPos: [4, 8, -4] },
];

type Shape = "box" | "cyl" | "ball" | "cone";
type Piece = { m: THREE.Matrix4; color: number };
type Bucket = { shape: Shape; lit: boolean; outline: boolean; pieces: Piece[] };

/** 收集零件，最後同一種一次建成 InstancedMesh */
class Kit {
  private buckets = new Map<string, Bucket>();
  private readonly tmpQ = new THREE.Quaternion();
  private readonly tmpE = new THREE.Euler();

  add(shape: Shape, x: number, y: number, z: number, w: number, h: number, d: number, color: number, opts: { rx?: number; ry?: number; rz?: number; lit?: boolean; outline?: boolean } = {}) {
    const lit = opts.lit ?? true;
    const outline = opts.outline ?? lit;
    // 同形狀的零件不分顏色合成一組（顏色存在每個零件上），一段只要十幾次繪製
    const key = `${shape}|${lit}|${outline}`;
    let bucket = this.buckets.get(key);
    if (!bucket) {
      bucket = { shape, lit, outline, pieces: [] };
      this.buckets.set(key, bucket);
    }
    this.tmpE.set(opts.rx ?? 0, opts.ry ?? 0, opts.rz ?? 0);
    this.tmpQ.setFromEuler(this.tmpE);
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), this.tmpQ.clone(), new THREE.Vector3(w, h, d));
    bucket.pieces.push({ m, color });
  }

  box(x: number, y: number, z: number, w: number, h: number, d: number, color: number, opts?: Parameters<Kit["add"]>[8]) {
    this.add("box", x, y, z, w, h, d, color, opts);
  }

  build(group: THREE.Group, geos: Record<Shape, THREE.BufferGeometry>, outlineMat: THREE.Material, own: { materials: THREE.Material[] }) {
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    for (const bucket of this.buckets.values()) {
      const geo = geos[bucket.shape];
      const mat = bucket.lit ? (toon(0xffffff) as THREE.Material) : new THREE.MeshBasicMaterial({ color: 0xffffff });
      own.materials.push(mat);
      const mesh = new THREE.InstancedMesh(geo, mat, bucket.pieces.length);
      const tint = new THREE.Color();
      bucket.pieces.forEach((piece, i) => {
        mesh.setMatrixAt(i, piece.m);
        mesh.setColorAt(i, tint.setHex(piece.color));
      });
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      group.add(mesh);
      if (!bucket.outline) continue;
      // 描邊：每個零件四周放大固定 3.5 公分，背面塗黑
      const line = new THREE.InstancedMesh(geo, outlineMat, bucket.pieces.length);
      bucket.pieces.forEach((piece, i) => {
        piece.m.decompose(pos, quat, scl);
        const t = 0.035;
        const grow = new THREE.Vector3(scl.x + t, scl.y + t, scl.z + t);
        line.setMatrixAt(i, new THREE.Matrix4().compose(pos, quat, grow));
      });
      line.instanceMatrix.needsUpdate = true;
      line.computeBoundingSphere();
      group.add(line);
    }
  }
}

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat = true) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext("2d")!);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  if (repeat) texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}

/** 隨機但固定（每次進遊戲都一樣的佈景） */
function rand(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** 地板貼圖：512 像素＝12 公尺寬、12 公尺長 */
function floorTexture(kind: number) {
  return canvasTexture(512, 512, (g) => {
    const r = rand(7 + kind);
    const px = (m: number) => ((m + 6) / 12) * 512;
    if (kind === 0) {
      // 藍綠地毯：細細的毛料斑點，三條線之間和外側是淺色細線
      g.fillStyle = "#3f8a98";
      g.fillRect(0, 0, 512, 512);
      for (let i = 0; i < 2600; i++) {
        g.fillStyle = r() < 0.5 ? "rgba(255,255,255,0.05)" : "rgba(10,40,50,0.07)";
        g.fillRect(r() * 512, r() * 512, 2, 2);
      }
      g.fillStyle = "#8fc6cb";
      for (const m of [-LANE_EDGE, -LANE_WIDTH_M / 2, LANE_WIDTH_M / 2, LANE_EDGE]) g.fillRect(px(m) - 2.5, 0, 5, 512);
      return;
    }
    // 地磚：走廊與電梯廳是灰色亮面磚，大廳是米色大理石；每塊 2 公尺
    const base = kind === 3 ? "#d3c6b8" : kind === 2 ? "#8f8a92" : "#8b8891";
    g.fillStyle = base;
    g.fillRect(0, 0, 512, 512);
    const tile = 512 / 6;
    for (let i = 0; i < 6; i++)
      for (let j = 0; j < 6; j++) {
        g.fillStyle = `rgba(255,255,255,${0.02 + r() * 0.05})`;
        g.fillRect(i * tile, j * tile, tile, tile);
      }
    if (kind === 3) {
      // 大理石紋
      g.strokeStyle = "rgba(150,130,115,0.12)";
      g.lineWidth = 1;
      for (let i = 0; i < 26; i++) {
        let x = r() * 512;
        let y = r() * 512;
        g.beginPath();
        g.moveTo(x, y);
        for (let k = 0; k < 6; k++) {
          x += (r() - 0.3) * 40;
          y += (r() - 0.5) * 30;
          g.lineTo(x, y);
        }
        g.stroke();
      }
    }
    g.fillStyle = kind === 3 ? "rgba(120,100,85,0.18)" : "rgba(235,222,205,0.22)";
    for (let i = 0; i <= 6; i++) {
      g.fillRect(0, i * tile - 1, 512, 2);
    }
    // 縱向的接縫正好落在三條線的分界
    for (const m of [-LANE_EDGE, -LANE_WIDTH_M / 2, LANE_WIDTH_M / 2, LANE_EDGE, -4.5, 4.5]) g.fillRect(px(m) - 1, 0, 2, 512);
  });
}

/** 窗外：夕陽天空與城市剪影（第 1 段），或夜晚街景（第 4 段） */
function outsideTexture(night: boolean) {
  return canvasTexture(
    1024,
    256,
    (g) => {
      const r = rand(night ? 91 : 19);
      const sky = g.createLinearGradient(0, 0, 0, 256);
      if (night) {
        sky.addColorStop(0, "#2c3f78");
        sky.addColorStop(0.7, "#7c79b8");
        sky.addColorStop(1, "#e7a8a0");
      } else {
        sky.addColorStop(0, "#f39a6b");
        sky.addColorStop(0.55, "#ffc477");
        sky.addColorStop(1, "#ffe3a6");
      }
      g.fillStyle = sky;
      g.fillRect(0, 0, 1024, 256);
      if (!night) {
        // 雲
        g.fillStyle = "rgba(240,130,140,0.55)";
        for (let i = 0; i < 9; i++) {
          const x = r() * 1024;
          const y = 20 + r() * 70;
          g.beginPath();
          g.ellipse(x, y, 40 + r() * 60, 8 + r() * 6, 0, 0, Math.PI * 2);
          g.fill();
        }
      }
      // 城市剪影
      for (let layer = 0; layer < 2; layer++) {
        g.fillStyle = night ? (layer ? "#26315a" : "#3b4778") : layer ? "#c9707a" : "#e39a8a";
        let x = 0;
        while (x < 1024) {
          const w = 24 + r() * 50;
          const h = (layer ? 60 : 90) + r() * (layer ? 90 : 70);
          g.fillRect(x, 256 - h, w - 4, h);
          // 窗戶燈光
          g.fillStyle = night ? "rgba(255,220,140,0.8)" : "rgba(255,230,170,0.45)";
          for (let wy = 256 - h + 8; wy < 250; wy += 12)
            for (let wx = x + 5; wx < x + w - 10; wx += 9) if (r() < (night ? 0.45 : 0.25)) g.fillRect(wx, wy, 4, 5);
          g.fillStyle = night ? (layer ? "#26315a" : "#3b4778") : layer ? "#c9707a" : "#e39a8a";
          x += w;
        }
      }
    },
    true,
  );
}

/** 牆面：第 2 段左邊米色牆、木紋光牆（第 3 段）等，用貼圖畫細節 */
function wallTexture(kind: "cream" | "wood" | "white") {
  return canvasTexture(512, 256, (g) => {
    if (kind === "wood") {
      g.fillStyle = "#c98a4e";
      g.fillRect(0, 0, 512, 256);
      for (let x = 0; x < 512; x += 16) {
        g.fillStyle = x % 32 ? "#d79a5c" : "#b97a42";
        g.fillRect(x, 0, 10, 256);
      }
      const glow = g.createLinearGradient(0, 0, 0, 256);
      glow.addColorStop(0, "rgba(255,210,140,0.5)");
      glow.addColorStop(1, "rgba(255,210,140,0)");
      g.fillStyle = glow;
      g.fillRect(0, 0, 512, 256);
      return;
    }
    g.fillStyle = kind === "cream" ? "#efe3d2" : "#f3eee8";
    g.fillRect(0, 0, 512, 256);
    g.fillStyle = "rgba(150,120,90,0.25)";
    g.fillRect(0, 236, 512, 20);
  });
}

/** 地上的光：窗戶照進來的夕陽，或燈在亮面地磚上的倒影 */
function glowTexture() {
  return canvasTexture(
    128,
    128,
    (g) => {
      const grad = g.createRadialGradient(64, 64, 4, 64, 64, 64);
      grad.addColorStop(0, "rgba(255,235,200,0.9)");
      grad.addColorStop(1, "rgba(255,235,200,0)");
      g.fillStyle = grad;
      g.fillRect(0, 0, 128, 128);
    },
    false,
  );
}

export type Environment = {
  /** 每一格呼叫：只顯示鏡頭附近的段落；窗外景色跟著鏡頭走 */
  /** afterElevator：搭電梯的轉場門已經關上（之後只畫大廳，電梯廳不再出現；之前大廳完全不畫，從電梯廳看不到） */
  update(z: number, segment: number, afterElevator: boolean): void;
  dispose(): void;
};

export function buildEnvironment(scene: THREE.Scene, layout: Layout): Environment {
  const own = { materials: [] as THREE.Material[], textures: [] as THREE.Texture[], geometries: [] as THREE.BufferGeometry[] };
  const geos: Record<Shape, THREE.BufferGeometry> = {
    box: new THREE.BoxGeometry(1, 1, 1),
    // 面數壓低（手機效能）：卡通描邊下看不出差別
    cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 10),
    ball: new THREE.SphereGeometry(0.5, 8, 5),
    cone: new THREE.ConeGeometry(0.5, 1, 8),
  };
  own.geometries.push(...Object.values(geos));
  const outlineMat = new THREE.MeshBasicMaterial({ color: INK, side: THREE.BackSide });
  own.materials.push(outlineMat);
  const glowTex = glowTexture();
  own.textures.push(glowTex);

  const groups: THREE.Group[] = [];
  const outsides: THREE.Mesh[] = [];

  /** 一般平面（地板、天花板、牆），可加貼圖與重複次數 */
  function plane(group: THREE.Group, w: number, h: number, mat: THREE.Material, x: number, y: number, z: number, rx: number, ry: number) {
    const geo = new THREE.PlaneGeometry(w, h);
    own.geometries.push(geo);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, 0, "YXZ");
    group.add(mesh);
    return mesh;
  }
  /** 天花板朝下、照不到光，用不受光的顏色才不會整片變暗 */
  function flat(color: number) {
    const mat = new THREE.MeshBasicMaterial({ color });
    own.materials.push(mat);
    return mat;
  }
  function lambert(color: number, map?: THREE.Texture, opts: THREE.MeshLambertMaterialParameters = {}) {
    const mat = new THREE.MeshLambertMaterial({ color, ...(map ? { map } : {}), ...opts });
    own.materials.push(mat);
    return mat;
  }
  /** 地上的光斑先收集起來，每段合併成一次繪製 */
  let glows: { x: number; z: number; w: number; d: number; opacity: number; color: number }[] = [];
  function floorGlow(_group: THREE.Group, x: number, z: number, w: number, d: number, opacity: number, color = 0xffe6c0) {
    glows.push({ x, z, w, d, opacity, color });
  }
  function buildGlows(group: THREE.Group) {
    if (glows.length === 0) return;
    const { opacity, color } = glows[0];
    const mat = new THREE.MeshBasicMaterial({ map: glowTex, color, transparent: true, opacity, depthWrite: false });
    own.materials.push(mat);
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI / 2);
    own.geometries.push(geo);
    const mesh = new THREE.InstancedMesh(geo, mat, glows.length);
    glows.forEach((g, i) => mesh.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(g.x, 0.02, g.z), new THREE.Quaternion(), new THREE.Vector3(g.w, 1, g.d))));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    mesh.renderOrder = 1;
    group.add(mesh);
    glows = [];
  }

  /** 盆栽：白色花盆＋幾片葉子 */
  function plant(kit: Kit, x: number, z: number, scale: number, seed: number, onTop = 0) {
    const r = rand(seed);
    const potH = 0.55 * scale;
    kit.add("cyl", x, onTop + potH / 2, z, 0.55 * scale, potH, 0.55 * scale, 0xf4ece0);
    kit.add("cyl", x, onTop + potH - 0.02, z, 0.47 * scale, 0.04, 0.47 * scale, 0x5a3d28, { outline: false });
    const leaves = 7;
    for (let i = 0; i < leaves; i++) {
      const a = (i / leaves) * Math.PI * 2 + r() * 0.5;
      const tilt = 0.5 + r() * 0.5;
      const len = (0.55 + r() * 0.35) * scale;
      kit.add("ball", x + Math.cos(a) * 0.22 * scale, onTop + potH + len * 0.55, z + Math.sin(a) * 0.22 * scale, 0.22 * scale, len, 0.1 * scale, i % 2 ? 0x6cc04a : 0x4fa83d, {
        ry: -a,
        rz: Math.cos(a) * tilt,
        rx: Math.sin(a) * tilt,
      });
    }
  }

  /** 辦公桌一組：桌面、抽屜櫃、隔板、螢幕、椅子；side 為 +1（畫面左）或 -1（畫面右） */
  function desk(kit: Kit, side: number, z: number, seed: number) {
    const r = rand(seed);
    const cx = side * 3.75;
    kit.box(cx, 0.76, z, 1.7, 0.08, 1.25, 0xe2a865); // 木頭桌面
    kit.box(side * 3.15, 0.36, z - 0.3, 0.5, 0.7, 0.55, 0xf3ede4); // 抽屜櫃（靠走道）
    kit.box(side * 3.15, 0.5, z - 0.03, 0.3, 0.03, 0.02, 0xbfb6aa, { outline: false });
    kit.box(side * 3.15, 0.25, z - 0.03, 0.3, 0.03, 0.02, 0xbfb6aa, { outline: false });
    kit.box(side * 4.6, 0.75, z, 0.07, 1.5, 1.35, 0xb9c6d2); // 隔板
    kit.box(side * 4.3, 1.12, z, 0.05, 0.42, 0.66, 0x24303f); // 螢幕外框
    kit.box(side * 4.27, 1.12, z, 0.01, 0.36, 0.58, r() < 0.5 ? 0x3f8fd8 : 0x55b0e6, { lit: false }); // 螢幕（亮的）
    kit.box(side * 4.34, 0.88, z, 0.12, 0.2, 0.1, 0x24303f, { outline: false });
    kit.box(side * 3.95, 0.81, z + 0.1, 0.22, 0.02, 0.5, 0xf4f4f4, { outline: false }); // 鍵盤
    if (r() < 0.6) kit.add("cyl", side * 4.2, 0.88, z - 0.45, 0.12, 0.16, 0.12, 0xe8762d, { outline: false }); // 筆筒
    if (r() < 0.5) {
      // 一排書
      for (let i = 0; i < 4; i++) kit.box(side * 4.35, 0.95, z + 0.45 - i * 0.08, 0.2, 0.3, 0.07, [0xe8762d, 0x3f8fd8, 0xf2c14e, 0x6fbf73][i], { outline: false });
    }
    // 椅子（面向桌子，椅背朝走道）
    const chairX = side * 2.85;
    const cz = z + (r() - 0.5) * 0.3;
    kit.box(chairX, 0.5, cz, 0.55, 0.12, 0.55, 0x5b9bb0);
    kit.box(chairX - side * 0.26, 0.85, cz, 0.1, 0.6, 0.55, 0x5b9bb0);
    kit.add("cyl", chairX, 0.25, cz, 0.06, 0.4, 0.06, 0x56606c);
    kit.box(chairX, 0.06, cz, 0.6, 0.05, 0.08, 0x56606c, { outline: false });
    kit.box(chairX, 0.06, cz, 0.08, 0.05, 0.6, 0x56606c, { outline: false });
  }

  function makeSegment(index: number, start: number, length: number) {
    const group = new THREE.Group();
    groups.push(group);
    scene.add(group);
    const kit = new Kit();
    // 前後各多延伸一點，接縫不露出黑色
    // 第 1 段往前多延伸（開場鏡頭在主角後面）；大廳往前延伸 8 公尺：搭完電梯切換場景後鏡頭底下也是大廳
    const z0 = index === 0 ? start - 20 : index === 3 ? start - 8 : start;
    const z1 = index === 3 ? start + length : start + length;
    const len = z1 - z0;
    const mid = (z0 + z1) / 2;
    const r = rand(100 + index);

    // 地板
    const ft = floorTexture(index);
    ft.repeat.set(1, len / 12);
    own.textures.push(ft);
    plane(group, 12, len, lambert(0xffffff, ft), 0, 0, mid, -Math.PI / 2, 0);

    if (index === 0) {
      // ---- 第 1 段：座位區 ----
      // 天花板（帶點紫灰）與橫樑、長條吊燈
      plane(group, 12.4, len, flat(0x8d7a86), 0, CEIL_Y, mid, Math.PI / 2, 0);
      for (let z = z0 + 2; z < z1; z += 4) kit.box(0, CEIL_Y - 0.18, z, 12.4, 0.36, 0.35, 0x7d6b76);
      for (let z = z0 + 4; z < z1; z += 6) {
        for (const x of [0, 3.6, -3.6]) {
          kit.box(x, CEIL_Y - 0.55, z, 2.2, 0.1, 0.32, 0xfff3d6, { lit: false });
          kit.box(x, CEIL_Y - 0.48, z, 2.3, 0.05, 0.38, 0x6b5a64, { outline: false });
          kit.box(x - 0.9, CEIL_Y - 0.24, z, 0.02, 0.48, 0.02, 0x3a3036, { outline: false });
          kit.box(x + 0.9, CEIL_Y - 0.24, z, 0.02, 0.48, 0.02, 0x3a3036, { outline: false });
        }
      }
      // 左邊：落地窗（窗框、柱子），窗外是夕陽
      const out = outsideTexture(false);
      out.repeat.set(1, 1);
      own.textures.push(out);
      const outMat = new THREE.MeshBasicMaterial({ map: out, fog: false });
      own.materials.push(outMat);
      const sky = plane(group, 90, 9, outMat, WALL_X + 6, 3.2, mid, 0, -Math.PI / 2);
      outsides.push(sky);
      kit.box(WALL_X, 0.2, mid, 0.3, 0.4, len, 0xd9c6b4); // 窗台
      kit.box(WALL_X, CEIL_Y - 0.1, mid, 0.3, 0.2, len, 0x6b5a64);
      for (let z = z0; z < z1; z += 1.6) kit.box(WALL_X, CEIL_Y / 2, z, 0.08, CEIL_Y, 0.08, 0x5a4a52, { outline: false });
      kit.box(WALL_X, 2.6, mid, 0.08, 0.06, len, 0x5a4a52, { outline: false });
      for (let z = z0 + 3; z < z1; z += 8) kit.add("cyl", WALL_X - 0.5, CEIL_Y / 2, z, 0.75, CEIL_Y, 0.75, 0xe9ddd0);
      // 夕陽從左邊窗戶斜斜照進地毯
      for (let z = z0 + 1; z < z1; z += 3.2) floorGlow(group, 1.8, z, 7, 1.4, 0.22, 0xffcf8a);
      // 右邊：牆與書櫃
      const wt = wallTexture("cream");
      wt.repeat.set(len / 8, 1);
      own.textures.push(wt);
      plane(group, len, CEIL_Y, lambert(0xffffff, wt), -WALL_X, CEIL_Y / 2, mid, 0, Math.PI / 2);
      for (let z = z0 + 6; z < z1; z += 12) {
        kit.box(-WALL_X + 0.25, 1.3, z, 0.5, 2.6, 3.2, 0xc98d55);
        for (let shelf = 0; shelf < 4; shelf++) {
          const y = 0.35 + shelf * 0.62;
          kit.box(-WALL_X + 0.5, y - 0.04, z, 0.05, 0.06, 3.0, 0xb27a46, { outline: false });
          for (let b = 0; b < 12; b++) {
            if (r() < 0.25) continue;
            const h = 0.32 + r() * 0.16;
            kit.box(-WALL_X + 0.32, y + h / 2, z - 1.35 + b * 0.24, 0.3, h, 0.16, [0x3f8fd8, 0xe8762d, 0xf2c14e, 0x6fbf73, 0xe9e2d6, 0x8a6bd0][b % 6], { outline: false });
          }
        }
        plant(kit, -WALL_X + 0.4, z + 0.8, 0.9, z * 13, 2.6);
      }
      // 兩側辦公桌與盆栽；抬桌板的同事站在走道外側，那一排附近的桌椅盆栽讓開（不穿模，R10）
      const boards = layout.obstacles.filter((o) => o.kind === "board").map((o) => o.z);
      const clear = (z: number) => boards.every((bz) => Math.abs(z - bz) > 2.4);
      let n = 0;
      for (let z = z0 + 2; z < z1 - 1; z += 3.4) {
        if (clear(z)) desk(kit, 1, z, 1000 + n);
        if (clear(z + 1.7)) desk(kit, -1, z + 1.7, 2000 + n);
        if (n % 2 === 0 && clear(z + 1.6)) plant(kit, 2.55, z + 1.6, 1.1, 3000 + n);
        if (n % 2 === 1 && clear(z + 0.1)) plant(kit, -2.55, z + 0.1, 1.1, 4000 + n);
        n++;
      }
    } else if (index === 1) {
      // ---- 第 2 段：走廊與影印區 ----
      plane(group, 12.4, len, flat(0xf1ece6), 0, CEIL_Y - 0.4, mid, Math.PI / 2, 0);
      for (let z = z0 + 2; z < z1; z += 4) {
        kit.box(0, CEIL_Y - 0.42, z, 1.6, 0.04, 0.9, 0xfff8e4, { lit: false });
        floorGlow(group, 0, z, 3.2, 2.4, 0.3);
      }
      // 左邊：米色牆、壁龕（影印機、層架、盆栽）、畫
      const wt = wallTexture("cream");
      wt.repeat.set(len / 8, 1);
      own.textures.push(wt);
      plane(group, len, CEIL_Y, lambert(0xffffff, wt), 4.2, CEIL_Y / 2, mid, 0, -Math.PI / 2);
      for (let z = z0 + 5; z < z1; z += 14) {
        kit.box(3.9, 1.6, z, 0.6, 3.2, 3.4, 0xd99a5a); // 木頭壁龕
        kit.box(3.6, 0.55, z, 0.9, 1.1, 1.0, 0xe9edf2); // 影印機
        kit.box(3.6, 1.15, z, 0.92, 0.1, 1.02, 0x6f7d8f);
        kit.box(3.15, 0.9, z + 0.3, 0.02, 0.1, 0.25, 0x3f8fd8, { lit: false });
        kit.box(3.7, 2.2, z, 0.5, 0.05, 2.6, 0xb27a46);
        kit.box(3.75, 2.45, z - 0.6, 0.4, 0.4, 0.5, 0xeff2f6);
        plant(kit, 3.7, z + 0.9, 0.7, z * 7, 2.22);
        kit.box(4.15, 2.2, z + 6, 0.05, 1.1, 0.8, 0x2f6f9a); // 畫框
        kit.box(4.12, 2.2, z + 6, 0.02, 0.95, 0.65, 0xf2c14e, { lit: false });
        plant(kit, 3.6, z + 9, 1.0, z * 11);
      }
      // 右邊：玻璃會議室（桌子、橘色椅子）
      const glass = new THREE.MeshLambertMaterial({ color: 0x9fd0e8, transparent: true, opacity: 0.28, depthWrite: false });
      own.materials.push(glass);
      plane(group, len, CEIL_Y, glass, -3.2, CEIL_Y / 2, mid, 0, Math.PI / 2);
      for (let z = z0; z < z1; z += 2.4) kit.box(-3.2, CEIL_Y / 2, z, 0.08, CEIL_Y, 0.08, 0x3b4554, { outline: false });
      kit.box(-3.2, 0.06, mid, 0.12, 0.12, len, 0x3b4554, { outline: false });
      plane(group, len, CEIL_Y, lambert(0xd8e3ea), -WALL_X, CEIL_Y / 2, mid, 0, Math.PI / 2);
      for (let z = z0 + 4; z < z1; z += 9) {
        kit.add("cyl", -4.7, 0.75, z, 1.6, 0.08, 2.6, 0xe2a865);
        kit.add("cyl", -4.7, 0.38, z, 0.2, 0.72, 0.2, 0x56606c);
        for (const dz of [-0.8, 0, 0.8])
          for (const sx of [-1, 1]) {
            kit.box(-4.7 + sx * 1.05, 0.5, z + dz, 0.5, 0.1, 0.5, 0xe8762d);
            kit.box(-4.7 + sx * 1.3, 0.8, z + dz, 0.08, 0.55, 0.5, 0xe8762d);
          }
        plant(kit, -5.7, z + 3, 0.9, z * 5);
      }
    } else if (index === 2) {
      // ---- 第 3 段：電梯廳 ----
      plane(group, 12.4, len, flat(0xefe6dc), 0, CEIL_Y - 0.3, mid, Math.PI / 2, 0);
      for (let z = z0 + 2; z < z1; z += 4) {
        kit.box(0, CEIL_Y - 0.32, z, 1.4, 0.04, 0.8, 0xfff3d6, { lit: false });
        floorGlow(group, 0, z, 3, 2.2, 0.32);
        for (const x of [2.2, -2.2]) kit.add("cyl", x, CEIL_Y - 0.31, z + 2, 0.18, 0.02, 0.18, 0xfff3d6, { lit: false });
      }
      const wood = wallTexture("wood");
      wood.repeat.set(len / 6, 1);
      own.textures.push(wood);
      for (const side of [1, -1]) {
        plane(group, len, CEIL_Y, lambert(0xffffff, wood), side * 4.6, CEIL_Y / 2, mid, 0, -side * (Math.PI / 2));
        for (let z = z0 + 3; z < z1; z += 10) {
          const zz = z + (side > 0 ? 0 : 5);
          // 沙發
          kit.box(side * 3.9, 0.3, zz, 0.8, 0.4, 2.6, 0xeadbc6);
          kit.box(side * 4.3, 0.65, zz, 0.25, 0.6, 2.6, 0xeadbc6);
          for (const dz of [-0.85, 0, 0.85]) kit.box(side * 3.85, 0.55, zz + dz, 0.7, 0.14, 0.8, 0xf3e8d8);
          // 畫作與壁燈
          kit.box(side * 4.55, 2.1, zz, 0.05, 1.2, 1.8, 0x2f4f6f);
          kit.box(side * 4.52, 2.1, zz, 0.02, 1.0, 1.6, 0x8fb8d8, { lit: false });
          kit.box(side * 4.52, 2.0, zz + 0.2, 0.02, 0.35, 1.2, 0xf2a65a, { lit: false });
          for (const dz of [-1.6, 1.6]) kit.box(side * 4.5, 2.2, zz + dz, 0.1, 0.45, 0.16, 0xffe2a8, { lit: false });
          plant(kit, side * 3.7, zz + 2.1, 1.1, zz * 3);
          plant(kit, side * 4.2, zz - 1.9, 0.5, zz * 9, 2.7);
        }
      }
    } else {
      // ---- 第 4 段：大廳 ----
      plane(group, 12.4, len, flat(0xf0e2d0), 0, CEIL_Y + 0.8, mid, Math.PI / 2, 0);
      for (let z = z0 + 6; z < z1; z += 12) {
        kit.add("cyl", 0, CEIL_Y + 0.75, z, 6, 0.08, 6, 0xfff0cc, { lit: false });
        kit.add("cyl", 0, CEIL_Y + 0.74, z, 5.2, 0.1, 5.2, 0xf0e2d0, { lit: false });
        floorGlow(group, 0, z, 6, 5, 0.3);
      }
      // 柱子
      for (let z = z0 + 3; z < z1; z += 9) for (const x of [4.6, -4.6]) kit.add("cyl", x, (CEIL_Y + 0.8) / 2, z, 0.9, CEIL_Y + 0.8, 0.9, 0xe8d8c4);
      // 左邊：接待櫃台、花
      kit.box(3.7, 0.55, mid - 6, 1.0, 1.1, 8, 0xb9773f);
      kit.box(3.7, 1.13, mid - 6, 1.15, 0.08, 8.2, 0xf4ece0);
      for (let z = mid - 9.5; z < mid - 2.5; z += 0.3) kit.box(3.18, 0.55, z, 0.02, 1.0, 0.06, 0x9c612e, { outline: false });
      kit.add("cyl", 3.7, 1.35, mid - 8, 0.25, 0.35, 0.25, 0xf4ece0);
      for (let i = 0; i < 6; i++) kit.add("ball", 3.7 + (r() - 0.5) * 0.4, 1.6 + r() * 0.2, mid - 8 + (r() - 0.5) * 0.4, 0.2, 0.2, 0.2, 0xd36fb0);
      kit.add("cyl", 3.7, 1.4, mid - 4, 0.08, 0.5, 0.08, 0x8a7a66);
      kit.add("cone", 3.7, 1.72, mid - 4, 0.45, 0.3, 0.45, 0xfff0cc, { lit: false });
      // 右邊：地毯與橘色沙發、茶几
      const rugMat = lambert(0xc7b4a6);
      plane(group, 4, 7, rugMat, -4.1, 0.015, mid + 2, -Math.PI / 2, 0);
      for (const dz of [-1.5, 1.5]) {
        kit.box(-4.1, 0.3, mid + 2 + dz * 1.4, 1.2, 0.45, 0.9, 0xe0763a);
        kit.box(-4.1, 0.7, mid + 2 + dz * 1.4 + Math.sign(dz) * 0.35, 1.2, 0.55, 0.2, 0xe0763a);
      }
      kit.add("cyl", -4.1, 0.35, mid + 2, 1.0, 0.08, 1.0, 0xe2a865);
      plant(kit, -4.1, mid + 2, 0.4, 77, 0.39);
      plant(kit, -5.4, mid - 3, 1.3, 88);
      plant(kit, 5.3, mid + 4, 1.3, 99);
      // 兩側高牆
      const wt = wallTexture("white");
      wt.repeat.set(len / 8, 1);
      own.textures.push(wt);
      for (const side of [1, -1]) plane(group, len, CEIL_Y + 0.8, lambert(0xffffff, wt), side * WALL_X, (CEIL_Y + 0.8) / 2, mid, 0, -side * (Math.PI / 2));
      // 大門外：夜晚街景（大門本身由場景的 makeFinish 畫）
      const out = outsideTexture(true);
      out.repeat.set(1, 1);
      own.textures.push(out);
      const outMat = new THREE.MeshBasicMaterial({ map: out, fog: false });
      own.materials.push(outMat);
      plane(group, 40, 12, outMat, 0, 4, z1 + 14, 0, Math.PI);
      const street = lambert(0x4a4f63);
      plane(group, 40, 30, street, 0, -0.01, z1 + 8, -Math.PI / 2, 0);
      // 大門兩側的玻璃帷幕
      const glass = new THREE.MeshBasicMaterial({ color: 0x3d4f88, transparent: true, opacity: 0.55, fog: false });
      own.materials.push(glass);
      for (const side of [1, -1]) plane(group, 3.8, CEIL_Y + 0.8, glass, side * 4.3, (CEIL_Y + 0.8) / 2, z1 + 0.2, 0, Math.PI);
      // 旋轉門上方的玻璃
      plane(group, 4.8, CEIL_Y + 0.8 - 3.3, glass, 0, 3.3 + (CEIL_Y + 0.8 - 3.3) / 2, z1 + 0.2, 0, Math.PI);
      kit.box(0, CEIL_Y + 0.6, z1 + 0.2, 12.4, 0.4, 0.3, 0x5a4a3c);
    }

    kit.build(group, geos, outlineMat, own);
    buildGlows(group);
  }

  layout.segments.forEach((segment, index) => makeSegment(index, segment.start, segment.length));

  return {
    update(z, segment, afterElevator) {
      // 只畫鏡頭附近看得到的段落（鏡頭在主角後 7.4 公尺，霧在 90 公尺外完全遮住）。
      // 電梯廳和大廳之間是搭電梯換樓層：轉場門關上前完全不畫大廳，關上後不再畫電梯廳
      groups.forEach((group, index) => {
        const { start, length } = layout.segments[index];
        const near = start - 8 < z + 90 && start + length + (index === 3 ? 40 : 0) > z - 12;
        group.visible = near && (index === 3 ? afterElevator : index === 2 ? !afterElevator : true);
      });
      // 窗外的天空跟著鏡頭走（很遠的景色看起來不動）
      for (const sky of outsides) sky.position.z = z + 20;
      void segment;
    },
    dispose() {
      for (const group of groups) scene.remove(group);
      for (const item of own.geometries) item.dispose();
      for (const item of own.materials) item.dispose();
      for (const item of own.textures) item.dispose();
    },
  };
}
