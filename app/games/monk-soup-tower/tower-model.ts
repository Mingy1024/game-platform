import * as THREE from "three";
import { cliffRadius, fbm, ROOF_THICK, roofHeight, type GeoBox, type Kind, type Roof, type TowerGeometry } from "@/lib/games/monk-soup-tower/geometry";
import { groundAt, type Layout, type Vec2 } from "@/lib/games/monk-soup-tower/layouts";

/**
 * 和尚端湯上塔的 3D 模型（第 3 版）：塔、屋頂、山頂懸崖、松樹、雲海、遠山，全部程式建模（H2），不載入模型檔與貼圖。
 * 塔的形狀全部來自 lib/games/monk-soup-tower/geometry.ts：墜落物理（fall.ts）用的是同一份方塊、屋面函式、懸崖函式，
 * 畫面和碰撞一致，墜落時不會穿模（R 組）。
 * 同一類的方塊合併成一個 InstancedMesh（一種材質一次繪製），每個畫面的 draw call 壓在 100 以下（H6）。
 * 會擋住和尚的柱子各自是一個 Mesh，走路時擋在鏡頭和和尚之間就淡成半透明（F6）。
 */
export const HAZE = 0xcdd6d6;
export const SKY = HAZE;

const KINDS: Record<Kind, { roughness: number; cast: boolean; metalness?: number }> = {
  wood: { roughness: 0.85, cast: false },
  // 欄杆與柱子（朱漆）投影：陰影只給和尚和欄杆（第 12 題）
  lacquer: { roughness: 0.6, cast: true },
  wall: { roughness: 0.95, cast: false },
  dark: { roughness: 0.9, cast: false },
  stone: { roughness: 1, cast: false },
  gold: { roughness: 0.4, cast: false, metalness: 0.5 },
};

/** 會擋住和尚、要淡成半透明的柱子（F6）：中心與寬度的一半（俯視） */
export type Post = { mesh: THREE.Mesh; at: Vec2; half: number };

export type TowerModel = {
  group: THREE.Group;
  /** 這層的屋頂與上面的樓層（畫線、走路時隱藏，F15） */
  upper: THREE.Group;
  posts: Post[];
  /** 把某個方塊藏起來（塌掉的腐板、撞斷的欄杆變成碎片後） */
  hideBox(id: number): void;
  /** 塔剎的材質（送達時發光） */
  spire: THREE.MeshStandardMaterial;
  /** 塔頂屋簷四角的風鐸（送達時搖晃，G9）：轉 rotation.x／z 就會以掛點為軸晃 */
  bells: THREE.Object3D[];
  /** 雲海慢慢飄 */
  drift(dt: number): void;
};

const mulberry = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** 方塊依「種類 × 是否在上面」分成幾個 InstancedMesh；柱子各自是一個 Mesh */
function buildBoxes(geo: TowerGeometry, group: THREE.Group, upper: THREE.Group, shadows: boolean) {
  const buckets = new Map<string, { kind: Kind; upper: boolean; items: { box: GeoBox; id: number }[] }>();
  const posts: Post[] = [];
  const postGeo = new THREE.BoxGeometry(1, 1, 1);
  const lookup = new Map<number, { mesh: THREE.InstancedMesh | THREE.Mesh; index: number }>();
  geo.boxes.forEach((box, id) => {
    if (box.part === "post") {
      const mesh = new THREE.Mesh(postGeo, new THREE.MeshStandardMaterial({ color: box.color, roughness: 0.6, transparent: true, opacity: 1 }));
      mesh.position.set(box.x, box.y, box.z);
      mesh.rotation.set(box.rx, box.ry, box.rz, "YXZ");
      mesh.scale.set(box.sx, box.sy, box.sz);
      // 會淡掉的柱子不投影，省下陰影貼圖的 draw call（H6）
      mesh.receiveShadow = shadows;
      group.add(mesh);
      posts.push({ mesh, at: { x: box.x, z: box.z }, half: Math.max(box.sx, box.sz) / 2 });
      lookup.set(id, { mesh, index: -1 });
      return;
    }
    const isUpper = box.part === "upper";
    const key = `${box.kind}:${isUpper}`;
    let bucket = buckets.get(key);
    if (!bucket) buckets.set(key, (bucket = { kind: box.kind, upper: isUpper, items: [] }));
    bucket.items.push({ box, id });
  });
  const matrix = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const scale = new THREE.Vector3();
  const euler = new THREE.Euler(0, 0, 0, "YXZ");
  const color = new THREE.Color();
  const unit = new THREE.BoxGeometry(1, 1, 1);
  for (const bucket of buckets.values()) {
    const k = KINDS[bucket.kind];
    const mesh = new THREE.InstancedMesh(unit, new THREE.MeshStandardMaterial({ roughness: k.roughness, metalness: k.metalness ?? 0 }), bucket.items.length);
    bucket.items.forEach(({ box, id }, i) => {
      quat.setFromEuler(euler.set(box.rx, box.ry, box.rz, "YXZ"));
      mesh.setMatrixAt(i, matrix.compose(pos.set(box.x, box.y, box.z), quat, scale.set(box.sx, box.sy, box.sz)));
      mesh.setColorAt(i, color.set(box.color));
      lookup.set(id, { mesh, index: i });
    });
    mesh.castShadow = shadows && k.cast && !bucket.upper;
    mesh.receiveShadow = shadows;
    (bucket.upper ? upper : group).add(mesh);
  }
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  const hideBox = (id: number) => {
    const found = lookup.get(id);
    if (!found) return;
    if (found.index < 0) found.mesh.visible = false;
    else {
      const mesh = found.mesh as THREE.InstancedMesh;
      mesh.setMatrixAt(found.index, zero);
      mesh.instanceMatrix.needsUpdate = true;
    }
  };
  return { posts, hideBox };
}

/**
 * 屋頂：照 roofHeight 取樣成網格（方形一圈一圈往外、每圈 64 段），下面再一層屋底（往下 ROOF_THICK），簷口一圈封邊。
 * 物理用同一個函式判斷撞到屋面，所以和尚落在屋頂上會剛好貼著瓦片。
 */
function roofMesh(roof: Roof, top: THREE.Material, under: THREE.Material) {
  const rings = 8;
  const seg = 64;
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const point = (t: number, a: number) => {
    const c = Math.cos(a);
    const s = Math.sin(a);
    const sq = (t * roof.half) / Math.max(Math.abs(c), Math.abs(s));
    const x = c * sq;
    const z = s * sq;
    // 剛好在簷口上時 roofHeight 可能因為浮點誤差回傳 null：往內一點點取
    const y = roofHeight(roof, x * 0.99999, z * 0.99999) ?? roof.y;
    return [x, y, z] as const;
  };
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    for (let j = 0; j <= seg; j++) {
      const a = (j / seg) * Math.PI * 2 + Math.PI / 4;
      const [x, y, z] = point(t, a);
      pos.push(x, y, z);
      const n = fbm(x * 0.9 + roof.y, z * 0.9);
      const moss = n > 0.55 ? (n - 0.55) * 2.2 : 0;
      const row = 0.94 + 0.06 * Math.sin(a * 48);
      col.push((0.13 + (0.11 - 0.13) * moss) * row, (0.14 + (0.16 - 0.14) * moss) * row, (0.145 + (0.085 - 0.145) * moss) * row);
      if (i < rings && j < seg) {
        const k = i * (seg + 1) + j;
        idx.push(k, k + 1, k + seg + 1, k + 1, k + seg + 2, k + seg + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const group = new THREE.Group();
  const surface = new THREE.Mesh(g, top);
  surface.receiveShadow = true;
  group.add(surface);
  const bottom = new THREE.Mesh(g, under);
  bottom.position.y = -ROOF_THICK;
  group.add(bottom);
  // 簷口封邊：最外一圈的上下兩條連起來
  const edge: number[] = [];
  const eIdx: number[] = [];
  for (let j = 0; j <= seg; j++) {
    const a = (j / seg) * Math.PI * 2 + Math.PI / 4;
    const [x, y, z] = point(1, a);
    edge.push(x, y, z, x, y - ROOF_THICK, z);
    if (j < seg) {
      const k = j * 2;
      eIdx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
  const eg = new THREE.BufferGeometry();
  eg.setAttribute("position", new THREE.Float32BufferAttribute(edge, 3));
  eg.setIndex(eIdx);
  eg.computeVertexNormals();
  group.add(new THREE.Mesh(eg, under));
  return group;
}

/** 山頂懸崖：照 cliffRadius 取樣成旋轉體（28 段、往下 40 圈），頂面是平的；岩層深淺、朝上的地方長青苔 */
function cliffMesh(geo: TowerGeometry) {
  const seg = 40;
  const rows = 44;
  const bottom = geo.seaY - 40;
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const light = new THREE.Color(0x938d7f);
  const dark = new THREE.Color(0x6b655a);
  const moss = new THREE.Color(0x56643f);
  const c = new THREE.Color();
  // 第 0 圈是頂面中心
  for (let j = 0; j <= seg; j++) {
    pos.push(0, geo.peakY, 0);
    c.copy(moss);
    col.push(c.r, c.g, c.b);
  }
  for (let i = 0; i <= rows; i++) {
    // 越往下間距越大
    const u = i / rows;
    const dy = -(u * u) * (geo.peakY - bottom);
    for (let j = 0; j <= seg; j++) {
      const a = (j / seg) * Math.PI * 2;
      const r = cliffRadius(geo, a, dy);
      pos.push(Math.cos(a) * r, geo.peakY + dy, Math.sin(a) * r);
      const band = 0.5 + 0.5 * Math.sin(dy * 1.3 + fbm(a * 3, dy * 0.2) * 4);
      c.copy(dark).lerp(light, band);
      if (i <= 1) c.lerp(moss, 0.75);
      col.push(c.r, c.g, c.b);
    }
  }
  for (let i = 0; i <= rows; i++)
    for (let j = 0; j < seg; j++) {
      const k = i * (seg + 1) + j;
      idx.push(k, k + seg + 1, k + 1, k + 1, k + seg + 1, k + seg + 2);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true }));
  mesh.receiveShadow = true;
  return mesh;
}

/** 松樹：樹幹（圓柱）＋三層樹冠（圓錐），都收在物理用的「樹幹圓柱＋樹冠圓錐」裡面 */
function pineMeshes(geo: TowerGeometry, shadows: boolean) {
  const n = geo.pines.length;
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.08, 0.1, 1, 6), new THREE.MeshStandardMaterial({ color: 0x4b3a2c, roughness: 1 }), n);
  const crown = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 7), new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }), n * 3);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const sc = new THREE.Vector3();
  const up = new THREE.Vector3();
  const tint = new THREE.Color();
  const rnd = mulberry(77);
  geo.pines.forEach((pine, i) => {
    up.set(pine.ux, pine.uy, pine.uz).normalize();
    q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), up);
    const s = pine.size;
    const at = (h: number) => p.set(pine.x + up.x * h * s, pine.y + up.y * h * s, pine.z + up.z * h * s);
    trunk.setMatrixAt(i, m.compose(at(0.35), q, sc.set(s, 0.7 * s, s)));
    tint.set(0x2c4331).offsetHSL(0, 0, (rnd() - 0.5) * 0.06);
    // [中心高度, 底半徑, 長度]：底在 0.35s 以上，半徑不超過物理圓錐（0.35s 處 0.62s、1.65s 處收尖）
    const layers: [number, number, number][] = [
      [0.75, 0.62, 0.8],
      [1.1, 0.42, 0.7],
      [1.4, 0.24, 0.5],
    ];
    layers.forEach(([h, r, l], j) => {
      crown.setMatrixAt(i * 3 + j, m.compose(at(h), q, sc.set(r * s, l * s, r * s)));
      crown.setColorAt(i * 3 + j, tint);
    });
  });
  trunk.castShadow = crown.castShadow = shadows;
  return [trunk, crown];
}

/** 塔剎：覆缽、九輪、寶珠（物理當成半徑 radius 的圓柱，畫面都收在裡面） */
function spireMesh(geo: TowerGeometry) {
  const group = new THREE.Group();
  const gold = new THREE.MeshStandardMaterial({ color: 0x8a6a2e, roughness: 0.45, metalness: 0.6, emissive: 0xffc860, emissiveIntensity: 0 });
  const sp = geo.spire;
  if (!sp) return { group, gold };
  const base = new THREE.Mesh(new THREE.SphereGeometry(sp.radius, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), gold);
  base.position.set(sp.x, sp.y + 0.3, sp.z);
  group.add(base);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, sp.height - 0.4, 8), gold);
  pole.position.set(sp.x, sp.y + 0.3 + (sp.height - 0.4) / 2, sp.z);
  group.add(pole);
  for (let i = 0; i < 9; i++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.2 - i * 0.008, 0.035, 6, 16), gold);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(sp.x, sp.y + 0.75 + i * 0.22, sp.z);
    group.add(ring);
  }
  const jewel = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 10), gold);
  jewel.position.set(sp.x, sp.y + sp.height - 0.15, sp.z);
  jewel.scale.y = 1.2;
  group.add(jewel);
  return { group, gold };
}

/** 天空：漸層球（不受霧影響） */
function skyDome() {
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(1500, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: { top: { value: new THREE.Color(0x5d8fbd) }, mid: { value: new THREE.Color(0xc4d4dc) }, bot: { value: new THREE.Color(HAZE) } },
      vertexShader: "varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader:
        "uniform vec3 top; uniform vec3 mid; uniform vec3 bot; varying vec3 vP; void main(){ float h = vP.y; vec3 c = h > 0.0 ? mix(mid, top, pow(clamp(h * 1.5, 0.0, 1.0), 0.65)) : mix(mid, bot, clamp(-h * 5.0, 0.0, 1.0)); gl_FragColor = vec4(c, 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}",
    }),
  );
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  return sky;
}

/** 雲的貼圖（canvas 畫幾團放射漸層） */
function cloudTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const g = canvas.getContext("2d")!;
  const rnd = mulberry(3);
  for (let n = 0; n < 9; n++) {
    const x = 26 + rnd() * 76;
    const y = 44 + rnd() * 40;
    const r = 22 + rnd() * 22;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, "rgba(255,255,255,.85)");
    gr.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = gr;
    g.fillRect(0, 0, 128, 128);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * 整座塔與周圍的景：塔（方塊、屋頂、塔剎）、山頂懸崖、松樹、雲海、遠山、天空。
 * 塔以目前這一層為中心（y = 0），座標與 geometry.ts 相同。
 */
export function buildTower(geo: TowerGeometry, shadows: boolean): TowerModel {
  const group = new THREE.Group();
  const upper = new THREE.Group();
  group.add(upper);
  const { posts, hideBox } = buildBoxes(geo, group, upper, shadows);
  const roofTop = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide });
  const roofUnder = new THREE.MeshStandardMaterial({ color: 0x2a221c, roughness: 0.9, side: THREE.DoubleSide });
  for (const roof of geo.roofs) (roof.part === "upper" ? upper : group).add(roofMesh(roof, roofTop, roofUnder));
  const { group: spire, gold } = spireMesh(geo);
  upper.add(spire);
  const bells = cornerBells(geo, gold);
  for (const bell of bells) upper.add(bell);
  group.add(cliffMesh(geo));
  for (const mesh of pineMeshes(geo, shadows)) group.add(mesh);
  group.add(skyDome());

  // 遠方的山谷與群山（低面數）
  const rnd = mulberry(11);
  {
    const g = new THREE.PlaneGeometry(2400, 2400, 40, 40);
    g.rotateX(-Math.PI / 2);
    const p = g.attributes.position!;
    const col: number[] = [];
    const green = new THREE.Color(0x56653f);
    const brown = new THREE.Color(0x7b7154);
    const dark = new THREE.Color(0x3c4a34);
    const c = new THREE.Color();
    const floorY = geo.seaY - 70;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const z = p.getZ(i);
      const h = fbm(x * 0.004 + 10, z * 0.004) * 70 + Math.max(0, Math.hypot(x, z) - 500) * 0.12;
      p.setY(i, floorY + h);
      c.copy(dark)
        .lerp(green, Math.min(1, Math.max(0, h / 30)))
        .lerp(brown, Math.min(1, Math.max(0, (h - 35) / 30)));
      col.push(c.r, c.g, c.b);
    }
    g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    group.add(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })));
    const mountain = new THREE.MeshLambertMaterial({ color: 0x66747a, flatShading: true });
    const peaks = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 9, 3), mountain, 16);
    const m = new THREE.Matrix4();
    for (let n = 0; n < 16; n++) {
      const a = (n / 16) * Math.PI * 2 + rnd() * 0.3;
      const d = 260 + rnd() * 200;
      const r = 60 + rnd() * 50;
      const h = 110 + rnd() * 90;
      peaks.setMatrixAt(n, m.compose(new THREE.Vector3(Math.cos(a) * d, floorY + h / 2, Math.sin(a) * d), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * 3), new THREE.Vector3(r, h, r)));
    }
    group.add(peaks);
  }

  // 雲海：山腰下面一大片雲（InstancedMesh 一次畫完），慢慢繞著山轉
  const texture = cloudTexture();
  const seaMat = new THREE.MeshBasicMaterial({ map: texture, transparent: true, opacity: 0.85, depthWrite: false, color: 0xffffff, fog: false });
  const COUNT = 200;
  const sea = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), seaMat, COUNT);
  const seaData: { a: number; d: number; y: number; sc: number; ry: number; v: number }[] = [];
  const tint = new THREE.Color();
  for (let n = 0; n < COUNT; n++) {
    const a = rnd() * Math.PI * 2;
    const y = geo.seaY + (rnd() - 0.5) * 5;
    const d = cliffRadius(geo, a, y - geo.peakY) + 1 + Math.pow(rnd(), 0.8) * 300;
    seaData.push({ a, d, y, sc: 26 + rnd() * 60, ry: rnd() * Math.PI, v: 0.004 + rnd() * 0.004 });
    sea.setColorAt(n, tint.setHSL(0.56, 0.1, 0.7 + rnd() * 0.28));
  }
  const dm = new THREE.Matrix4();
  const dq = new THREE.Quaternion();
  const dp = new THREE.Vector3();
  const ds = new THREE.Vector3();
  const yAxis = new THREE.Vector3(0, 1, 0);
  const drift = (dt: number) => {
    seaData.forEach((c, n) => {
      c.a += c.v * dt;
      sea.setMatrixAt(n, dm.compose(dp.set(Math.cos(c.a) * c.d, c.y, Math.sin(c.a) * c.d), dq.setFromAxisAngle(yAxis, c.ry), ds.set(c.sc * 1.6, 1, c.sc)));
    });
    sea.instanceMatrix.needsUpdate = true;
  };
  drift(0);
  sea.renderOrder = 1;
  sea.frustumCulled = false;
  group.add(sea);
  // 遠處幾朵雲（和塔差不多高）
  const cloudMat = new THREE.SpriteMaterial({ map: texture, transparent: true, opacity: 0.7, depthWrite: false, color: 0xf3f5f4 });
  for (let n = 0; n < 6; n++) {
    const cloud = new THREE.Sprite(cloudMat);
    const a = rnd() * Math.PI * 2;
    const d = 200 + rnd() * 160;
    const s = 40 + rnd() * 50;
    cloud.position.set(Math.cos(a) * d, -2 + rnd() * 16, Math.sin(a) * d);
    cloud.scale.set(s * 1.8, s, 1);
    group.add(cloud);
  }
  return { group, upper, posts, hideBox, spire: gold, drift, bells };
}

/** 塔頂屋簷四角各掛一個風鐸（青銅色的小鐘＋舌），掛點在上翹的簷角下面 */
function cornerBells(geo: TowerGeometry, gold: THREE.Material): THREE.Object3D[] {
  const roof = geo.roofs.find((r) => r.summit);
  if (!roof) return [];
  const bronze = new THREE.MeshStandardMaterial({ color: 0x5d6b52, roughness: 0.55, metalness: 0.5 });
  const shape = new THREE.LatheGeometry(
    [
      [0.0, 0],
      [0.06, -0.01],
      [0.08, -0.08],
      [0.1, -0.2],
      [0.13, -0.26],
      [0.0, -0.26],
    ].map(([x, y]) => new THREE.Vector2(x, y)),
    10,
  );
  const tongue = new THREE.CylinderGeometry(0.012, 0.012, 0.22, 5).translate(0, -0.2, 0);
  const plate = new THREE.BoxGeometry(0.1, 0.12, 0.01).translate(0, -0.38, 0);
  const out: THREE.Object3D[] = [];
  for (const [sx, sz] of [
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ] as const) {
    const x = sx * roof.half * 0.97;
    const z = sz * roof.half * 0.97;
    const y = roofHeight(roof, x * 0.999, z * 0.999) ?? roof.y;
    const pivot = new THREE.Group();
    pivot.position.set(x, y - 0.04, z);
    pivot.add(new THREE.Mesh(shape, bronze));
    pivot.add(new THREE.Mesh(tongue, bronze));
    pivot.add(new THREE.Mesh(plate, gold));
    out.push(pivot);
  }
  return out;
}

// ---- 水窪、湯漬、金色圓圈、碎片 ----

const disc = new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2);

/** 雨水水窪：藍灰色、會反光（B12）。橢圓的轉法和 layouts.ts 的 inPuddle 相同（rotation.y = rot） */
export function puddleMesh(layout: Layout, p: Layout["puddles"][number]) {
  const group = new THREE.Group();
  const y = groundAt(layout, p).height + 0.012;
  const water = new THREE.MeshStandardMaterial({ color: 0x8fb8cc, roughness: 0.05, metalness: 0.25, transparent: true, opacity: 0.72 });
  const glint = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false, transparent: true, opacity: 0.55, depthWrite: false });
  const body = new THREE.Mesh(disc, water);
  body.scale.set(p.rx, 1, p.rz);
  body.rotation.y = p.rot;
  body.position.set(p.x, y, p.z);
  body.receiveShadow = true;
  group.add(body);
  const shine = new THREE.Mesh(disc, glint);
  shine.scale.set(p.rx * 0.45, 1, p.rz * 0.18);
  shine.rotation.y = p.rot + 0.5;
  shine.position.set(p.x - p.rx * 0.2, y + 0.003, p.z - p.rz * 0.25);
  group.add(shine);
  return group;
}

/** 灑出的湯漬：琥珀色、冒熱氣（B11）。回傳湯漬和三團熱氣（場景負責讓熱氣在 3 秒內淡掉） */
export function soupDecal(x: number, z: number, r: number, y: number) {
  const group = new THREE.Group();
  const soup = new THREE.MeshStandardMaterial({ color: 0xd89a35, roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.85 });
  const body = new THREE.Mesh(disc, soup);
  body.scale.set(r, 1, r * 0.8);
  body.rotation.y = (x * 7 + z * 3) % Math.PI;
  body.position.set(x, y + 0.014, z);
  group.add(body);
  const steamMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.45, depthWrite: false });
  for (let i = 0; i < 3; i++) {
    const puff = new THREE.Mesh(new THREE.SphereGeometry(0.09 + i * 0.03, 8, 6), steamMat);
    puff.position.set(x + (i - 1) * r * 0.4, y + 0.25 + i * 0.28, z + (i % 2) * 0.1);
    group.add(puff);
  }
  return { group, steamMat };
}

/** 終點：金色圓環＋淡淡的圓盤 */
export function goalRing(layout: Layout) {
  const group = new THREE.Group();
  const y = groundAt(layout, layout.goal).height;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.04, 8, 48), new THREE.MeshStandardMaterial({ color: 0xe0a43a, emissive: 0x7a4f10, roughness: 0.4 }));
  ring.rotation.x = Math.PI / 2;
  ring.position.set(layout.goal.x, y + 0.03, layout.goal.z);
  group.add(ring);
  const fill = new THREE.Mesh(new THREE.CircleGeometry(0.5, 40), new THREE.MeshBasicMaterial({ color: 0xe0a43a, transparent: true, opacity: 0.22, depthWrite: false }));
  fill.rotation.x = -Math.PI / 2;
  fill.position.set(layout.goal.x, y + 0.025, layout.goal.z);
  group.add(fill);
  return group;
}

/** 碎片的網格：和被拿掉的方塊同樣大小、同樣顏色 */
/** 碎片：大小用物理的 size（插在柱子裡的橫木會縮短一點，畫面和碰撞一致） */
export function debrisMesh(box: GeoBox, size: { x: number; y: number; z: number }, shadows: boolean) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(size.x, size.y, size.z), new THREE.MeshStandardMaterial({ color: box.color, roughness: 0.85 }));
  mesh.castShadow = shadows;
  return mesh;
}

/** 釋放一棵物件樹的 geometry、material 與貼圖（H7） */
export function disposeTree(root: THREE.Object3D) {
  const seen = new Set<unknown>();
  root.traverse((object) => {
    // InstancedMesh 的 instanceMatrix／instanceColor 要另外釋放，不然換層、重來時會累積（Codex 第 3 版審查第 1 輪 #7）
    if (object instanceof THREE.InstancedMesh) object.dispose();
    const mesh = object as THREE.Mesh;
    if (mesh.geometry && !seen.has(mesh.geometry) && mesh.geometry !== disc) {
      seen.add(mesh.geometry);
      mesh.geometry.dispose();
    }
    const material = mesh.material;
    for (const item of Array.isArray(material) ? material : material ? [material] : []) {
      if (seen.has(item)) continue;
      seen.add(item);
      const map = (item as THREE.MeshBasicMaterial).map;
      if (map && !seen.has(map)) {
        seen.add(map);
        map.dispose();
      }
      item.dispose();
    }
  });
}
