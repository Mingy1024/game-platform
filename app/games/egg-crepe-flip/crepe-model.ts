import * as THREE from "three";
import type { Topping } from "@/lib/games/egg-crepe-flip/config";

/**
 * 蛋餅、加料與切段的程式建模（H2、H3、G6）。由呈現畫面第 4 版移植。
 * - 蛋餅：13 圈 × 72 段網格，邊緣不規則；上面是餅皮＋蛋液蕾絲邊、下面是蛋面（程式畫的 512 px 畫布貼圖）
 * - 切段：橫截面是螺旋（外層餅皮、內層蛋，起司／培根夾在層間），截面壓扁 20%、邊緣起伏、最外層尾端翹出
 * 這裡的顏色是 3D 材質與畫布貼圖的顏色，不是介面顏色（介面顏色在 tokens.css）。
 */
export const RINGS = 13;
export const SEGS = 72;
const RM = 0.88;
const TEX = 512;

export const edgeRadius = (th: number) => RM * (1 + 0.03 * Math.sin(5 * th + 1) + 0.02 * Math.sin(11 * th + 2) + 0.012 * Math.sin(19 * th + 0.5));

/** 固定種子的亂數：蛋餅上的斑點每份都一樣，畫面穩定 */
function seeded(seed: number) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

const hex = (n: number) => `#${n.toString(16).padStart(6, "0")}`;
function mix(a: number, b: number, t: number) {
  const ar = a >> 16,
    ag = (a >> 8) & 255,
    ab = a & 255,
    br = b >> 16,
    bg = (b >> 8) & 255,
    bb = b & 255;
  return (Math.round(ar + (br - ar) * t) << 16) | (Math.round(ag + (bg - ag) * t) << 8) | Math.round(ab + (bb - ab) * t);
}
/** 熟度 → 蛋液顏色（偏生淺黃、金黃橘褐、燒焦深褐，G2） */
const EGG: [number, number][] = [
  [0, 0xf7d96a],
  [0.5, 0xf2c552],
  [0.85, 0xe9ad44],
  [1.1, 0xd28b2f],
  [1.35, 0x91511d],
  [1.6, 0x3b2412],
];
function eggColor(d: number) {
  for (let i = 1; i < EGG.length; i++) {
    if (d <= EGG[i]![0]) {
      const [a, ca] = EGG[i - 1]!;
      const [b, cb] = EGG[i]!;
      return mix(ca, cb, (d - a) / (b - a));
    }
  }
  return EGG[EGG.length - 1]![1];
}

type Canvas2D = { canvas: HTMLCanvasElement; g: CanvasRenderingContext2D; texture: THREE.CanvasTexture };
function makeCanvas(): Canvas2D {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = TEX;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return { canvas, g: canvas.getContext("2d")!, texture };
}

const P = (v: number) => TEX / 2 + (v * TEX) / 2 / 0.95;
const C = (r: number) => Math.floor((r * TEX) / 2 / 0.95);

export class CrepeModel {
  readonly group = new THREE.Group();
  /** 翻轉用的子群組（繞 x 軸轉） */
  readonly flip = new THREE.Group();
  readonly toppings = new THREE.Group();
  readonly spatula = new THREE.Group();
  readonly pieces: THREE.Group[] = [];
  /** 切段的 5 段淡入用（減少動態效果） */
  private readonly geometry = new THREE.BufferGeometry();
  private readonly positions: Float32Array;
  private readonly base: { x: number; y: number; rho: number }[] = [];
  private readonly top = makeCanvas();
  private readonly bottom = makeCanvas();
  private readonly crust = makeCanvas();
  private readonly smoke = makeCanvas();
  private readonly materials: THREE.Material[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [this.geometry];
  private readonly pieceCache = new Map<string, THREE.BufferGeometry[]>();
  private readonly spots: { x: number; y: number; s: number; t: number }[];
  private readonly whites: { x: number; y: number; s: number }[];
  private readonly flour: { x: number; y: number; s: number }[];
  private readonly bubbles: { x: number; y: number; s: number; t: number }[];
  private readonly pm: Record<"skinCap" | "skinSide" | "egg" | "cheese" | "bacon" | "corn" | "scallion" | "steel" | "wood", THREE.MeshStandardMaterial>;
  private lastDone = -1;
  private lastKey = "";
  readonly smokeTexture: THREE.CanvasTexture;

  constructor() {
    const r2 = seeded(7);
    const around = (count: number, radius: number) =>
      Array.from({ length: count }, () => {
        const a = r2() * 6.283;
        const r = Math.sqrt(r2()) * radius;
        return { x: Math.cos(a) * r, y: Math.sin(a) * r };
      });
    this.spots = around(150, 0.8).map((p) => ({ ...p, s: 0.015 + r2() * 0.045, t: 0.55 + r2() * 0.6 }));
    this.whites = around(26, 0.75).map((p) => ({ ...p, s: 0.06 + r2() * 0.12 }));
    this.flour = around(260, 0.78).map((p) => ({ ...p, s: 0.004 + r2() * 0.01 }));
    this.bubbles = around(40, 0.7).map((p) => ({ ...p, s: 0.025 + r2() * 0.04, t: 0.6 + r2() * 0.45 }));

    // 網格
    const count = (RINGS + 1) * (SEGS + 1);
    this.positions = new Float32Array(count * 3);
    const uv = new Float32Array(count * 2);
    for (let i = 0; i <= RINGS; i++)
      for (let j = 0; j <= SEGS; j++) {
        const th = (j / SEGS) * Math.PI * 2;
        const r = (i / RINGS) * edgeRadius(th);
        const x = r * Math.cos(th);
        const y = r * Math.sin(th);
        const k = i * (SEGS + 1) + j;
        this.base.push({ x, y, rho: i / RINGS });
        uv[k * 2] = 0.5 + x / (2 * 0.95);
        uv[k * 2 + 1] = 0.5 + y / (2 * 0.95);
      }
    const index: number[] = [];
    for (let i = 0; i < RINGS; i++)
      for (let j = 0; j < SEGS; j++) {
        const a = i * (SEGS + 1) + j;
        const b = a + SEGS + 1;
        index.push(a, b, b + 1, a, b + 1, a + 1);
      }
    this.geometry.setIndex(index);
    this.geometry.setAttribute("position", new THREE.BufferAttribute(this.positions, 3));
    this.geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));

    const std = (params: THREE.MeshStandardMaterialParameters) => {
      const m = new THREE.MeshStandardMaterial(params);
      this.materials.push(m);
      return m;
    };
    const topMat = std({ map: this.top.texture, roughness: 0.75, transparent: true, alphaTest: 0.4, side: THREE.FrontSide });
    const botMat = std({ map: this.bottom.texture, roughness: 0.6, transparent: true, alphaTest: 0.4, side: THREE.BackSide });
    const topMesh = new THREE.Mesh(this.geometry, topMat);
    const botMesh = new THREE.Mesh(this.geometry, botMat);
    botMesh.position.y = -0.008;
    topMesh.castShadow = botMesh.castShadow = true;
    this.flip.add(topMesh, botMesh);
    this.group.add(this.flip, this.toppings, this.spatula);

    // 切段的外皮貼圖
    {
      const g = this.crust.g;
      g.fillStyle = "#f0d398";
      g.fillRect(0, 0, TEX, TEX);
      g.filter = "blur(6px)";
      for (let i = 0; i < 46; i++) {
        const x = r2() * TEX,
          y = r2() * TEX,
          r = 18 + r2() * 40;
        g.fillStyle = `rgba(${(205 + r2() * 25) | 0},${(145 + r2() * 25) | 0},${(60 + r2() * 20) | 0},${0.14 + r2() * 0.18})`;
        g.beginPath();
        g.ellipse(x, y, r, r * 0.6, r2() * 3, 0, 6.283);
        g.fill();
      }
      g.filter = "none";
      for (let i = 0; i < 40; i++) {
        g.fillStyle = "rgba(165,100,40,.25)";
        g.beginPath();
        g.arc(r2() * TEX, r2() * TEX, (3 + r2() * 6) * 0.7, 0, 6.283);
        g.fill();
      }
      this.crust.texture.wrapS = this.crust.texture.wrapT = THREE.RepeatWrapping;
      this.crust.texture.repeat.set(1.6, 1.6);
      this.crust.texture.needsUpdate = true;
    }
    {
      const g = this.smoke.g;
      const gr = g.createRadialGradient(TEX / 2, TEX / 2, 0, TEX / 2, TEX / 2, TEX / 2);
      gr.addColorStop(0, "rgba(120,120,120,.6)");
      gr.addColorStop(1, "rgba(120,120,120,0)");
      g.fillStyle = gr;
      g.fillRect(0, 0, TEX, TEX);
      this.smoke.texture.needsUpdate = true;
    }
    this.smokeTexture = this.smoke.texture;

    this.pm = {
      skinCap: std({ color: 0xf6e8c8, roughness: 0.8 }),
      skinSide: std({ map: this.crust.texture, roughness: 0.7 }),
      egg: std({ color: 0xf0bf45, roughness: 0.6 }),
      cheese: std({ color: 0xffad2a, roughness: 0.35 }),
      bacon: std({ color: 0xc8493c, roughness: 0.55 }),
      corn: std({ color: 0xffd23f, roughness: 0.4 }),
      scallion: std({ color: 0x4f9a3a, roughness: 0.6 }),
      steel: std({ color: 0x9a9a9e, roughness: 0.3, metalness: 0.9 }),
      wood: std({ color: 0x7a4a26, roughness: 0.7 }),
    };

    // 鍋鏟（切四刀）
    const blade = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.02, 0.34, 0.66)), this.pm.steel);
    blade.position.y = 0.17;
    const handle = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.04, 0.04, 0.7, 12)), this.pm.wood);
    handle.position.set(0, 0.55, -0.25);
    handle.rotation.x = -0.7;
    this.spatula.add(blade, handle);
    this.spatula.visible = false;
    this.deform(0, 0, 0);
  }

  private track<T extends THREE.BufferGeometry>(geometry: T): T {
    this.geometries.push(geometry);
    return geometry;
  }

  /** 加料與顆粒的幾何只建一次，每份共用（不然一局下來會一直累積） */
  private readonly shared = new Map<string, THREE.BufferGeometry>();
  private once(key: string, make: () => THREE.BufferGeometry) {
    let g = this.shared.get(key);
    if (!g) {
      g = this.track(make());
      this.shared.set(key, g);
    }
    return g;
  }

  /** 平的或空中的蛋餅：curl 邊緣微翹、sag 空中下垂、fold 對折（G2、G3、G4） */
  deform(curl: number, sag: number, fold: number) {
    const pos = this.positions;
    for (let k = 0; k < this.base.length; k++) {
      const { x, y, rho } = this.base[k]!;
      let X = x;
      let Y = curl * Math.pow(rho, 4) * 0.09 - sag * rho * rho * 0.28;
      const Z = -y;
      if (fold > 0 && X > 0) {
        const a = Math.PI * fold;
        const nx = X * Math.cos(a);
        Y = Y + X * Math.sin(a) + 0.02 * fold;
        X = nx;
      }
      pos[k * 3] = X;
      pos[k * 3 + 1] = Y;
      pos[k * 3 + 2] = Z;
    }
    this.geometry.attributes.position!.needsUpdate = true;
    this.geometry.computeVertexNormals();
  }

  /** 捲起：從靠近鏡頭的一側往遠處捲，回傳捲筒外半徑（G5） */
  roll(zf: number, drift: number) {
    const ZMAX = 0.95,
      R0 = 0.09,
      KR = 0.011;
    const sMax = Math.max(0, ZMAX - zf);
    const aMax = (-R0 + Math.sqrt(R0 * R0 + 2 * KR * sMax)) / KR;
    const A = R0 + KR * aMax;
    const pos = this.positions;
    for (let k = 0; k < this.base.length; k++) {
      const { x, y } = this.base[k]!;
      let Yw = 0;
      let Zw = y;
      if (y > zf) {
        const sv = y - zf;
        const a = (A - Math.sqrt(Math.max(0, A * A - 2 * KR * sv))) / KR;
        const r = A - KR * a;
        Yw = A - r * Math.cos(a);
        Zw = zf + r * Math.sin(a);
      }
      pos[k * 3] = x;
      pos[k * 3 + 1] = -Yw;
      pos[k * 3 + 2] = -(Zw + drift);
    }
    this.geometry.attributes.position!.needsUpdate = true;
    this.geometry.computeVertexNormals();
    return A;
  }

  /** 熟度每變 0.03 才重畫貼圖（H3）；換口味時也重畫 */
  paint(d: number, toppings: readonly Topping[], baked: boolean) {
    const key = `${toppings.join(",")}|${baked}`;
    if (Math.abs(d - this.lastDone) <= 0.03 && key === this.lastKey) return;
    this.lastDone = d;
    this.lastKey = key;
    const scallion = toppings.includes("scallion");
    this.paintTop(d, scallion);
    this.paintBottom(d, scallion);
    if (baked) this.bake(toppings);
  }

  private outline(g: CanvasRenderingContext2D) {
    g.beginPath();
    for (let j = 0; j <= SEGS; j++) {
      const th = (j / SEGS) * 6.283;
      const r = edgeRadius(th);
      g.lineTo(P(r * Math.cos(th)), P(r * Math.sin(th)));
    }
  }

  /** 朝上的一面：中間餅皮，外圈蛋液蕾絲邊（顏色＝底面熟度） */
  private paintTop(d: number, scallion: boolean) {
    const g = this.top.g;
    g.clearRect(0, 0, TEX, TEX);
    g.fillStyle = hex(eggColor(Math.min(1.6, d * 1.08)));
    this.outline(g);
    g.fill();
    for (let i = 0; i < 70; i++) {
      const a = (i / 70) * 6.283;
      const r = edgeRadius(a) * (0.9 + 0.08 * Math.sin(i * 7.3));
      g.fillStyle = hex(eggColor(Math.min(1.6, d * 1.2 + 0.05)));
      g.beginPath();
      g.arc(P(r * Math.cos(a)), P(r * Math.sin(a)), C(0.018 + 0.012 * Math.sin(i * 3.1)), 0, 6.283);
      g.fill();
    }
    const skin = mix(0xf8f2e4, 0xf1e2bd, Math.min(1, d / 1.1));
    g.fillStyle = hex(mix(skin, 0x000000, 0.12));
    g.beginPath();
    g.arc(TEX / 2, TEX / 2, C(0.775), 0, 6.283);
    g.fill();
    const gr = g.createRadialGradient(TEX / 2 - 30, TEX / 2 - 30, 10, TEX / 2, TEX / 2, C(0.77));
    gr.addColorStop(0, hex(mix(skin, 0xffffff, 0.35)));
    gr.addColorStop(1, hex(skin));
    g.fillStyle = gr;
    g.beginPath();
    g.arc(TEX / 2, TEX / 2, C(0.76), 0, 6.283);
    g.fill();
    g.fillStyle = "rgba(205,178,130,.45)";
    for (const f of this.flour) {
      g.beginPath();
      g.arc(P(f.x), P(f.y), C(f.s), 0, 6.283);
      g.fill();
    }
    for (const b of this.bubbles) {
      if (d < b.t) continue;
      const k = Math.min(1, (d - b.t) / 0.2);
      g.fillStyle = `rgba(150,110,60,${0.25 * k})`;
      g.beginPath();
      g.arc(P(b.x) + 2, P(b.y) + 3, C(b.s), 0, 6.283);
      g.fill();
      g.fillStyle = `rgba(255,252,240,${0.9 * k})`;
      g.beginPath();
      g.arc(P(b.x), P(b.y), C(b.s), 0, 6.283);
      g.fill();
    }
    // 偏焦時餅皮也出現黑斑（G2）
    if (d > 1.2) {
      g.fillStyle = `rgba(40,22,10,${Math.min(0.55, (d - 1.2) * 1.6)})`;
      for (const s of this.spots.slice(0, 40)) {
        g.beginPath();
        g.arc(P(s.x * 0.9), P(s.y * 0.9), C(s.s * 0.8), 0, 6.283);
        g.fill();
      }
    }
    if (scallion) {
      g.fillStyle = "rgba(80,150,60,.55)";
      for (let i = 0; i < 30; i++) {
        const a = i * 2.4,
          r = (i % 7) * 0.1 + 0.05;
        g.beginPath();
        g.arc(P(Math.cos(a) * r * 0.95), P(Math.sin(a) * r * 0.95), C(0.018), 0, 6.283);
        g.fill();
      }
    }
    this.top.texture.needsUpdate = true;
  }

  /** 底面：蛋黃蛋白交錯，熟了出現焦斑 */
  private paintBottom(d: number, scallion: boolean) {
    const g = this.bottom.g;
    g.clearRect(0, 0, TEX, TEX);
    g.fillStyle = hex(eggColor(d));
    this.outline(g);
    g.fill();
    g.globalAlpha = 0.75;
    for (const w of this.whites) {
      g.fillStyle = hex(mix(0xfff3cf, eggColor(d), Math.min(0.85, d * 0.55)));
      g.beginPath();
      g.ellipse(P(w.x), P(w.y), C(w.s), C(w.s * 0.6), w.x * 3, 0, 6.283);
      g.fill();
    }
    g.globalAlpha = 1;
    for (const s of this.spots) {
      if (d < s.t) continue;
      const k = Math.min(1, (d - s.t) / 0.25);
      g.fillStyle = hex(eggColor(Math.min(1.6, d + 0.25)));
      g.globalAlpha = 0.6 * k;
      g.beginPath();
      g.arc(P(s.x), P(s.y), C(s.s), 0, 6.283);
      g.fill();
    }
    g.globalAlpha = 1;
    const er = g.createRadialGradient(TEX / 2, TEX / 2, C(0.6), TEX / 2, TEX / 2, C(0.95));
    er.addColorStop(0, "rgba(0,0,0,0)");
    er.addColorStop(1, `rgba(110,55,15,${Math.min(0.5, d * 0.35)})`);
    g.fillStyle = er;
    g.beginPath();
    g.arc(TEX / 2, TEX / 2, C(0.95), 0, 6.283);
    g.fill();
    if (scallion) {
      g.fillStyle = "#4f9a3a";
      for (let i = 0; i < 34; i++) {
        const a = i * 2.1,
          r = (i % 8) * 0.09 + 0.04;
        g.beginPath();
        g.arc(P(Math.cos(a) * r), P(Math.sin(a) * r), C(0.022), 0, 6.283);
        g.fill();
      }
    }
    this.bottom.texture.needsUpdate = true;
  }

  /** 加料畫進蛋面（起司融化後，G5） */
  private bake(list: readonly Topping[]) {
    const g = this.bottom.g;
    for (const t of list) {
      if (t === "cheese") {
        g.save();
        g.translate(TEX / 2, TEX / 2);
        g.rotate(Math.PI / 4);
        const w = C(0.62);
        g.fillStyle = "#ffbe3b";
        g.shadowColor = "rgba(255,170,40,.8)";
        g.shadowBlur = 14;
        g.fillRect(-w / 2, -w / 2, w, w);
        g.restore();
      }
      if (t === "bacon") {
        for (const z of [-0.12, 0.12]) {
          g.fillStyle = "#c64b3d";
          g.fillRect(P(-0.525), P(-z) - C(0.065), C(1.05), C(0.13));
          g.fillStyle = "#f1b7a4";
          g.fillRect(P(-0.525), P(-z) - C(0.015), C(1.05), C(0.03));
        }
      }
      if (t === "corn") {
        g.fillStyle = "#ffd23f";
        for (let i = 0; i < 26; i++) {
          const a = i * 2.4,
            r = (i % 6) * 0.11 + 0.06;
          g.beginPath();
          g.arc(P(Math.cos(a) * r), P(-Math.sin(a) * r), C(0.035), 0, 6.283);
          g.fill();
        }
      }
    }
    this.bottom.texture.needsUpdate = true;
  }

  /** 加料的 3D 物件（落下用）：起司片、培根兩條、玉米粒 */
  buildToppings(list: readonly Topping[]) {
    this.clearGroup(this.toppings);
    for (const t of list) {
      if (t === "cheese") {
        const c = new THREE.Mesh(this.once("cheese", () => new THREE.BoxGeometry(0.62, 0.012, 0.62)), this.pm.cheese);
        c.rotation.y = Math.PI / 4;
        c.userData.melt = true;
        this.toppings.add(c);
      }
      if (t === "bacon") {
        for (const z of [-0.12, 0.12]) {
          const b = new THREE.Mesh(this.once("bacon", () => new THREE.BoxGeometry(1.05, 0.016, 0.13)), this.pm.bacon);
          b.position.z = z;
          this.toppings.add(b);
        }
      }
      if (t === "corn") {
        const corn = new THREE.InstancedMesh(this.once("corn", () => new THREE.SphereGeometry(0.035, 8, 6)), this.pm.corn, 26);
        const m = new THREE.Matrix4();
        for (let i = 0; i < 26; i++) {
          const a = i * 2.4,
            r = (i % 6) * 0.11 + 0.06;
          m.makeTranslation(Math.cos(a) * r, 0, Math.sin(a) * r);
          corn.setMatrixAt(i, m);
        }
        this.toppings.add(corn);
      }
    }
  }

  private clearGroup(group: THREE.Group) {
    for (const child of [...group.children]) {
      group.remove(child);
      if (child instanceof THREE.InstancedMesh) child.dispose();
    }
  }

  /** 一段的幾何（同一組加料共用，H7 少建幾何） */
  private pieceGeometries(list: readonly Topping[]): THREE.BufferGeometry[] {
    const key = list.join(",");
    const cached = this.pieceCache.get(key);
    if (cached) return cached;
    const SP = { r0: 0.022, pitch: 0.046, turns: 3, te: 0.019, ts: 0.013, flat: 0.8, depth: 0.28 };
    const base0 = (th: number) => SP.r0 + (SP.pitch * th) / 6.283;
    const wob = (th: number) => 1 + 0.05 * Math.sin(2 * th + 1) + 0.03 * Math.sin(5 * th);
    const strip = (rin: (th: number) => number, rout: (th: number) => number, t0: number, t1: number) => {
      const pts: THREE.Vector2[] = [];
      const n = Math.max(8, Math.ceil((t1 - t0) / (6.283 / 30)));
      for (let i = 0; i <= n; i++) {
        const th = t0 + ((t1 - t0) * i) / n;
        const r = rout(th) * wob(th);
        pts.push(new THREE.Vector2(Math.cos(th) * r, Math.sin(th) * r * SP.flat));
      }
      for (let i = n; i >= 0; i--) {
        const th = t0 + ((t1 - t0) * i) / n;
        const r = rin(th) * wob(th);
        pts.push(new THREE.Vector2(Math.cos(th) * r, Math.sin(th) * r * SP.flat));
      }
      const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts), { depth: SP.depth, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.004, bevelSegments: 1, curveSegments: 1 });
      g.translate(0, 0, -SP.depth / 2);
      return this.track(g);
    };
    const T1 = SP.turns * 6.283;
    const list2: THREE.BufferGeometry[] = [
      strip(base0, (th) => base0(th) + SP.te, 0, T1),
      strip((th) => base0(th) + SP.te, (th) => base0(th) + SP.te + SP.ts, 0, T1 + 0.6),
      list.includes("cheese") ? strip((th) => base0(th) - 0.011, base0, 6.283 * 0.7, 6.283 * 2.5) : new THREE.BufferGeometry(),
      list.includes("bacon") ? strip((th) => base0(th) - 0.012, base0, 6.283 * 1.1, 6.283 * 1.9) : new THREE.BufferGeometry(),
    ];
    this.pieceCache.set(key, list2);
    return list2;
  }

  /** 建立切好的五段（G6）。玉米、蔥花是切面上的顆粒（每段一個 InstancedMesh） */
  buildPieces(list: readonly Topping[]) {
    this.clearPieces();
    const [eggGeo, skinGeo, cheeseGeo, baconGeo] = this.pieceGeometries(list);
    const SP = { r0: 0.022, pitch: 0.046, te: 0.019, flat: 0.8, depth: 0.28 };
    const base0 = (th: number) => SP.r0 + (SP.pitch * th) / 6.283;
    for (let p = 0; p < 5; p++) {
      const grp = new THREE.Group();
      const skin = new THREE.Mesh(skinGeo, [this.pm.skinCap, this.pm.skinSide]);
      skin.castShadow = true;
      grp.add(new THREE.Mesh(eggGeo, this.pm.egg), skin);
      if (list.includes("cheese")) grp.add(new THREE.Mesh(cheeseGeo, this.pm.cheese));
      if (list.includes("bacon")) grp.add(new THREE.Mesh(baconGeo, this.pm.bacon));
      const grain = (kind: "corn" | "scallion") => {
        const count = kind === "corn" ? 7 : 9;
        const mesh = new THREE.InstancedMesh(this.once(`grain-${kind}`, () => new THREE.SphereGeometry(kind === "corn" ? 0.012 : 0.009, 6, 5)), this.pm[kind], count);
        const m = new THREE.Matrix4();
        for (let i = 0; i < count; i++) {
          const th = 6.283 * (kind === "corn" ? 0.8 + i * 0.25 : 0.5 + i * 0.27);
          const r = kind === "corn" ? base0(th) - 0.006 : base0(th) + SP.te * 0.5;
          m.makeTranslation(Math.cos(th) * r, Math.sin(th) * r * SP.flat, (SP.depth / 2) * (i % 2 ? 1 : -1) * (kind === "corn" ? 0.98 : 1.01));
          mesh.setMatrixAt(i, m);
        }
        grp.add(mesh);
      };
      if (list.includes("corn")) grain("corn");
      if (list.includes("scallion")) grain("scallion");
      this.group.add(grp);
      this.pieces.push(grp);
    }
  }

  clearPieces() {
    for (const piece of this.pieces) {
      this.group.remove(piece);
      // InstancedMesh 本身有 GPU 資源，移除時釋放；幾何是共用的，destroy 時才釋放
      piece.traverse((o) => {
        if (o instanceof THREE.InstancedMesh) o.dispose();
      });
    }
    this.pieces.length = 0;
  }

  /** 每份重新開始 */
  reset() {
    this.flip.rotation.set(0, 0, 0);
    this.flip.scale.set(1, 1, 1);
    this.flip.visible = true;
    this.clearGroup(this.toppings);
    this.toppings.visible = false;
    this.spatula.visible = false;
    this.clearPieces();
    this.deform(0, 0, 0);
    this.lastDone = -1;
    this.lastKey = "";
  }

  dispose() {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    for (const c of [this.top, this.bottom, this.crust, this.smoke]) c.texture.dispose();
  }
}
