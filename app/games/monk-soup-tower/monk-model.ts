import * as THREE from "three";
import { limbCapsule, MONK_SCALE, MONK_SKIRT } from "@/lib/games/monk-soup-tower/fall";

const DOWN = new THREE.Vector3(0, -1, 0);
const limbDir = new THREE.Vector3();

/**
 * 和尚（第 3 版，H3）：正常比例（約 1:6.5）的行腳僧，綁腿草鞋、有皺褶的僧袍、斜披的袈裟、佛珠，兩手從下面托著湯碗。
 * 骨架：骨盆（上下起伏、前傾、左右擺）→ 上半身（和骨盆反向扭）→ 頭、兩手；骨盆 → 兩腳（髖、膝、踝）。
 * 原點在腳底，整個模型放大 MONK_SCALE（墜落物理的膠囊用同一個比例）。
 *
 * 動作：
 * - 走路：步幅、擺手、上下起伏隨速度變化；快步以上身體前傾、膝蓋抬高、抬頭看路（B3 的四段步調看得出來）。
 * - 差一點：身體一晃、手臂張開保持平衡、嚇一跳的表情（B20）。
 * - 灑湯：被燙到縮一下手、皺眉（B11）。
 * - 墜落：先往前撲、伸手去抓碗，再手腳亂揮往下掉，袍子被風吹得翻飛（R2）。
 */
export type Mood = "calm" | "startle" | "ouch";

export type MonkModel = {
  group: THREE.Group;
  /** 湯碗（走路時在手上；墜落時藏起來，改畫獨立的碗） */
  bowl: THREE.Group;
  /** 湯碗本身的網格（墜落時複製一份給獨立的碗） */
  bowlMesh: THREE.Mesh;
  /** 走路（speed 單位／秒；lat、lon 是湯的傾斜） */
  walk(dt: number, speed: number, lat: number, lon: number): void;
  /** 站著不動（畫線時） */
  idle(dt: number): void;
  /** 差一點（dir：往哪一邊晃，1 右、-1 左） */
  startle(dir: number): void;
  /** 灑湯被燙到 */
  ouch(): void;
  /** 墜落：t 是開始墜落後的秒數；limbs 是四肢張開的程度（0～1，來自墜落物理） */
  fall(t: number, limbs: { armL: number; armR: number; legL: number; legR: number }, phase: number): void;
  /** 湯面：剩下的比例、熱氣（0～1）、湯的傾斜 */
  soup(fraction: number, heat: number, lat: number, lon: number, clock: number, reduced: boolean): void;
  /** 回到站姿（換層、重來） */
  reset(): void;
};

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const bump = (left: number, length: number) => (left > 0 ? Math.sin(Math.PI * clamp(1 - left / length, 0, 1)) : 0);

/** 端碗的基本姿勢：兩手從下面托著碗 */
const ARM_POSE = { sh: [-0.62, 0, 0.1], el: [-0.95, 0, -0.55], hand: [0.2, 0, 1.25] } as const;

export function buildMonk(shadows: boolean): MonkModel {
  const mat = (color: number, roughness = 0.85) => new THREE.MeshStandardMaterial({ color, roughness });
  const skinM = mat(0xc79a76, 0.65);
  const scalpM = mat(0xae8566, 0.8);
  const robeM = mat(0x93652f, 0.92);
  const kasM = mat(0x7a2b22, 0.85);
  const wrapM = mat(0xd8d2c2, 0.95);
  const bandM = mat(0xb4ac9b, 0.95);
  const sandM = mat(0x8a6a3e, 0.9);
  const darkM = mat(0x1b1612, 0.6);
  const beadM = mat(0x3b2416, 0.45);
  robeM.side = THREE.DoubleSide;
  kasM.side = THREE.DoubleSide;

  const group = new THREE.Group();
  const rig = new THREE.Group();
  rig.scale.setScalar(MONK_SCALE);
  group.add(rig);
  const body = new THREE.Group();
  rig.add(body);
  const upper = new THREE.Group();
  upper.position.y = 0.62;
  body.add(upper);
  const shadow = (o: THREE.Mesh) => {
    o.castShadow = shadows;
    return o;
  };
  const cyl = (rt: number, rb: number, h: number, m: THREE.Material, seg = 12) => {
    const g = new THREE.CylinderGeometry(rt, rb, h, seg);
    g.translate(0, -h / 2, 0);
    return shadow(new THREE.Mesh(g, m));
  };
  const lathe = (pts: [number, number][], m: THREE.Material, seg = 22, pleat?: (y: number) => number) => {
    const g = new THREE.LatheGeometry(
      pts.map(([r, y]) => new THREE.Vector2(r, y)),
      seg,
    );
    if (pleat) {
      const p = g.attributes.position!;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i);
        const z = p.getZ(i);
        const k = 1 + pleat(p.getY(i)) * Math.sin(Math.atan2(z, x) * MONK_SKIRT.folds) * MONK_SKIRT.pleat;
        p.setX(i, x * k);
        p.setZ(i, z * k);
      }
      g.computeVertexNormals();
    }
    return shadow(new THREE.Mesh(g, m));
  };

  // 腿：綁腿、草鞋
  const legs: { hip: THREE.Group; knee: THREE.Group; ankle: THREE.Group }[] = [];
  for (const s of [-1, 1]) {
    const hip = new THREE.Group();
    hip.position.set(s * 0.07, 0.52, 0);
    hip.add(cyl(0.055, 0.046, 0.26, wrapM));
    const knee = new THREE.Group();
    knee.position.y = -0.26;
    hip.add(knee);
    knee.add(cyl(0.045, 0.034, 0.23, wrapM));
    for (const y of [-0.05, -0.11, -0.17]) {
      const b = new THREE.Mesh(new THREE.TorusGeometry(0.042 - y * 0.04, 0.006, 4, 12), bandM);
      b.rotation.x = Math.PI / 2;
      b.position.y = y;
      knee.add(b);
    }
    const ankle = new THREE.Group();
    ankle.position.y = -0.23;
    knee.add(ankle);
    const foot = shadow(new THREE.Mesh(new THREE.BoxGeometry(0.066, 0.032, 0.125), skinM));
    foot.position.set(0, -0.018, 0.035);
    ankle.add(foot);
    const sole = new THREE.Mesh(new THREE.BoxGeometry(0.078, 0.012, 0.15), sandM);
    sole.position.set(0, -0.04, 0.035);
    ankle.add(sole);
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.008, 0.018), sandM);
    strap.position.set(0, 0, 0.07);
    ankle.add(strap);
    body.add(hip);
    legs.push({ hip, knee, ankle });
  }
  // 下襬：有皺褶的袍子
  // 輪廓與皺褶和墜落碰撞共用（MONK_SKIRT，碰撞球蓋住整個下襬）
  const skirt = lathe(MONK_SKIRT.profile, robeM, 44, MONK_SKIRT.pleatAt);
  body.add(skirt);
  // 上身
  const TORSO: [number, number][] = [
    [0.14, 0.0],
    [0.15, 0.08],
    [0.156, 0.17],
    [0.152, 0.25],
    [0.125, 0.31],
    [0.07, 0.345],
    [0.0, 0.352],
  ];
  const torsoR = (y: number) => {
    for (let i = 1; i < TORSO.length; i++)
      if (y <= TORSO[i]![1]) {
        const [r0, y0] = TORSO[i - 1]!;
        const [r1, y1] = TORSO[i]!;
        return lerp(r0, r1, (y - y0) / (y1 - y0));
      }
    return 0;
  };
  upper.add(lathe(TORSO, robeM, 24));
  const chest = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.075, 0.006), skinM);
  chest.position.set(0, 0.3, 0.118);
  chest.rotation.x = -0.45;
  upper.add(chest);
  // 袈裟：從左肩斜披到右腰的布帶，左肩再搭一片
  {
    const pos: number[] = [];
    const idx: number[] = [];
    const n = 48;
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2;
      const y = 0.17 + 0.105 * Math.cos(a - 0.9);
      const rr = torsoR(y) + 0.012;
      const x = Math.sin(a) * rr;
      const z = Math.cos(a) * rr;
      pos.push(x, y - 0.05, z, x, y + 0.05, z);
      if (i) {
        const k = i * 2;
        idx.push(k - 2, k - 1, k, k - 1, k + 1, k);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    upper.add(shadow(new THREE.Mesh(g, kasM)));
    const drape = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.018, 0.22), kasM);
    drape.position.set(0.11, 0.315, -0.01);
    drape.rotation.z = -0.55;
    upper.add(drape);
    const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.152, 0.15, 0.04, 22, 1, true), kasM);
    belt.position.y = 0.02;
    upper.add(belt);
  }
  // 佛珠
  {
    const beads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.011, 6, 5), beadM, 22);
    const m = new THREE.Matrix4();
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2;
      const y = 0.335 - 0.075 * Math.max(0, Math.cos(a));
      const rr = Math.max(torsoR(y), 0.07) + 0.01;
      beads.setMatrixAt(i, m.makeTranslation(Math.sin(a) * rr, y, Math.cos(a) * rr));
    }
    upper.add(beads);
  }
  // 頭
  const neck = cyl(0.04, 0.046, 0.07, skinM);
  neck.position.y = 0.4;
  upper.add(neck);
  const head = new THREE.Group();
  head.position.y = 0.46;
  upper.add(head);
  const skull = shadow(new THREE.Mesh(new THREE.SphereGeometry(0.086, 22, 18), skinM));
  skull.scale.set(0.95, 1.08, 1.02);
  head.add(skull);
  const scalp = new THREE.Mesh(new THREE.SphereGeometry(0.0875, 22, 10, 0, Math.PI * 2, 0, Math.PI * 0.4), scalpM);
  scalp.scale.set(0.95, 1.08, 1.02);
  scalp.rotation.x = -0.15;
  head.add(scalp);
  const jaw = new THREE.Mesh(new THREE.SphereGeometry(0.066, 16, 12), skinM);
  jaw.position.set(0, -0.04, 0.014);
  jaw.scale.set(0.92, 0.82, 0.92);
  head.add(jaw);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.013, 0.034, 6), skinM);
  nose.rotation.x = Math.PI / 2;
  nose.position.set(0, -0.006, 0.094);
  head.add(nose);
  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.026, 10, 8), skinM);
    ear.position.set(s * 0.083, -0.008, -0.004);
    ear.scale.set(0.35, 1, 0.7);
    head.add(ear);
  }
  const eyes: THREE.Mesh[] = [];
  const brows: THREE.Mesh[] = [];
  for (const s of [-1, 1]) {
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.011, 8, 6), darkM);
    e.position.set(s * 0.03, 0.012, 0.08);
    head.add(e);
    eyes.push(e);
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.007, 0.01), darkM);
    b.position.set(s * 0.031, 0.034, 0.083);
    head.add(b);
    brows.push(b);
  }
  const mouth = new THREE.Mesh(new THREE.SphereGeometry(0.014, 10, 8), darkM);
  mouth.position.set(0, -0.047, 0.08);
  head.add(mouth);
  // 手臂：寬袖、手掌、拇指
  const arms: { sh: THREE.Group; el: THREE.Group; hand: THREE.Group; s: number }[] = [];
  for (const s of [-1, 1]) {
    const sh = new THREE.Group();
    sh.position.set(s * 0.155, 0.27, 0);
    upper.add(sh);
    sh.add(new THREE.Mesh(new THREE.SphereGeometry(0.056, 12, 10), robeM));
    sh.add(cyl(0.053, 0.05, 0.22, robeM));
    const el = new THREE.Group();
    el.position.y = -0.22;
    sh.add(el);
    el.add(
      lathe(
        [
          [0.05, 0],
          [0.058, -0.07],
          [0.074, -0.15],
          [0.078, -0.156],
        ],
        robeM,
        16,
      ),
    );
    const wrist = cyl(0.026, 0.024, 0.05, skinM);
    wrist.position.y = -0.13;
    el.add(wrist);
    const hand = new THREE.Group();
    hand.position.y = -0.18;
    el.add(hand);
    const palm = shadow(new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.07, 0.022), skinM));
    palm.position.y = -0.02;
    hand.add(palm);
    const fingers = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.036, 0.02), skinM);
    fingers.position.set(0, -0.06, 0.008);
    fingers.rotation.x = 0.7;
    hand.add(fingers);
    const thumb = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.04, 0.016), skinM);
    thumb.position.set(-s * 0.03, -0.012, 0.012);
    thumb.rotation.z = -s * 0.5;
    hand.add(thumb);
    arms.push({ sh, el, hand, s });
  }
  // 湯碗：白瓷、琥珀色湯面、三團熱氣
  const bowl = new THREE.Group();
  const bowlMesh = shadow(
    new THREE.Mesh(
      new THREE.LatheGeometry(
        [
          [0.0, 0.0],
          [0.045, 0.0],
          [0.05, 0.008],
          [0.085, 0.045],
          [0.1, 0.075],
          [0.094, 0.077],
        ].map(([x, y]) => new THREE.Vector2(x, y)),
        24,
      ),
      new THREE.MeshStandardMaterial({ color: 0xd8d0bf, roughness: 0.35, side: THREE.DoubleSide }),
    ),
  );
  bowl.add(bowlMesh);
  const soupDisc = new THREE.Mesh(new THREE.CircleGeometry(0.088, 24), new THREE.MeshStandardMaterial({ color: 0xb87a2a, roughness: 0.25, emissive: 0x3a2205 }));
  soupDisc.rotation.x = -Math.PI / 2;
  soupDisc.position.y = 0.062;
  bowl.add(soupDisc);
  const steamMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.4, depthWrite: false });
  const steam = [0, 1, 2].map((i) => {
    const puff = new THREE.Mesh(new THREE.SphereGeometry(0.025 + i * 0.01, 8, 6), steamMat);
    puff.position.set(Math.sin(i * 2) * 0.02, 0.12 + i * 0.07, 0);
    bowl.add(puff);
    return puff;
  });
  const bowlHome = new THREE.Vector3(0, 0.08, 0.27);
  bowl.position.copy(bowlHome);
  upper.add(bowl);

  // ---- 動作 ----
  let phase = 0;
  let idleT = 0;
  const react = { near: 0, nearDir: 1, spill: 0 };

  function setFace(mood: Mood) {
    // calm：瞇眼；startle：瞪大、嘴圓；ouch：皺眉、嘴扁
    const E = { calm: [1, 0.45, 0.4], startle: [1.45, 1.4, 0.7], ouch: [1.1, 0.18, 0.4] }[mood];
    const M = { calm: [1.1, 0.22, 0.45], startle: [0.85, 1.1, 0.6], ouch: [1.8, 0.3, 0.45] }[mood];
    for (const e of eyes) e.scale.set(E[0]!, E[1]!, E[2]!);
    mouth.scale.set(M[0]!, M[1]!, M[2]!);
    brows.forEach((b, i) => {
      const sg = i ? -1 : 1;
      b.position.y = mood === "startle" ? 0.042 : 0.034;
      b.rotation.z = mood === "ouch" ? sg * 0.35 : mood === "startle" ? -sg * 0.15 : 0;
    });
  }
  function armPose(extraSh: number, extraEl: number, open: number) {
    for (const a of arms) {
      a.sh.rotation.set(ARM_POSE.sh[0] + extraSh, 0, a.s * (ARM_POSE.sh[2] + open * 0.7));
      a.el.rotation.set(ARM_POSE.el[0] + extraEl, 0, a.s * (ARM_POSE.el[2] + open * 0.75));
      a.hand.rotation.set(ARM_POSE.hand[0], 0, a.s * ARM_POSE.hand[2]);
    }
  }

  function walk(dt: number, speed: number, lat: number, lon: number) {
    const moving = speed > 0.01;
    const run = clamp((speed - 1.8) / 0.8, 0, 1);
    const k = clamp(speed / 2.4, 0, 1.25);
    // 步幅以模型的比例算（模型放大了 MONK_SCALE，實際步幅跟著放大）
    const stride = (0.38 + 0.14 * speed) * MONK_SCALE;
    if (moving) phase += ((speed * dt) / stride) * Math.PI;
    if (!moving) idleT += dt;
    const A = moving ? 0.2 + 0.17 * speed : 0;
    for (let i = 0; i < 2; i++) {
      const p = phase + i * Math.PI;
      const hip = A * Math.sin(p);
      const swing = Math.max(0, Math.cos(p));
      const knee = moving ? 0.1 + (0.35 + 0.75 * run) * swing * swing + 0.06 * k : 0.04;
      const leg = legs[i]!;
      leg.hip.rotation.set(-hip - 0.1 * run, 0, 0);
      leg.knee.rotation.set(knee, 0, 0);
      leg.ankle.rotation.set(hip + 0.1 * run - knee + 0.35 * k * Math.max(0, -Math.sin(p)) * swing, 0, 0);
    }
    const walkBob = 0.012 * (0.6 + k) * Math.abs(Math.cos(phase));
    const runBob = 0.04 * Math.abs(Math.sin(phase));
    body.position.set(moving ? 0.012 * Math.sin(phase) * (1 - run) : 0, moving ? lerp(walkBob, runBob, run) - 0.025 * run : 0, 0);
    body.rotation.set(0.03 + 0.04 * k + 0.13 * run, moving ? 0.07 * k * Math.sin(phase) : 0, moving ? 0.03 * Math.sin(phase) * (1 - run) : 0);
    upper.rotation.set(0, -0.6 * body.rotation.y, -0.5 * body.rotation.z);
    upper.scale.y = moving ? 1 : 1 + 0.008 * Math.sin(idleT * 2.2);
    head.rotation.set(lerp(0.3, 0.06, run), 0, 0);
    skirt.rotation.set(moving ? 0.07 * Math.sin(phase) * k : 0, 0, 0);
    skirt.scale.set(1 + 0.04 * run, 1 - 0.05 * run, 1 + 0.04 * run);
    // 手臂一直想把碗端平：湯往哪邊晃，碗就往反方向修一點
    armPose(moving ? 0.04 * Math.sin(phase * 2) * k : 0, 0, 0);
    bowl.rotation.set(lon * 0.18, 0, -lat * 0.18);
    bowl.position.set(bowlHome.x - lat * 0.02, bowlHome.y + (moving ? 0.006 * Math.sin(phase * 2) : 0), bowlHome.z);
    let mood: Mood = "calm";
    if (react.near > 0) {
      react.near -= dt;
      const w = bump(react.near, 0.8);
      body.rotation.z += react.nearDir * 0.28 * w;
      upper.rotation.z -= react.nearDir * 0.18 * w;
      armPose(0.25 * w, 0.35 * w, w);
      head.rotation.x -= 0.25 * w;
      if (w > 0.2) mood = "startle";
    }
    if (react.spill > 0) {
      react.spill -= dt;
      const w = bump(react.spill, 0.5);
      upper.rotation.x -= 0.12 * w;
      for (const a of arms) {
        a.el.rotation.x += 0.35 * w;
        a.hand.rotation.x -= 0.4 * w;
      }
      head.rotation.x -= 0.15 * w;
      if (w > 0.2) mood = "ouch";
    }
    setFace(mood);
  }

  function fall(t: number, limbs: { armL: number; armR: number; legL: number; legR: number }, phase: number) {
    bowl.visible = false;
    // 手腳的方向直接取物理的膠囊（limbCapsule，同一個張開程度與揮動相位），手肘、膝蓋打直：
    // 畫面上的手腳就是碰撞用的那根膠囊，碰到東西收回來時畫面一樣收回來（R2，Codex 第 3 版審查第 1、2 輪）
    // 走路的上下晃動、左右擺動歸零：模型的關節位置和碰撞膠囊對齊（第 3 輪 A1）
    body.position.set(0, 0, 0);
    body.rotation.set(0, 0, 0);
    upper.rotation.set(0, 0, 0);
    arms.forEach((a, i) => {
      const name = i === 0 ? "armL" : "armR";
      const c = limbCapsule(name, limbs[name], phase);
      limbDir.set(c.b.x - c.a.x, c.b.y - c.a.y, c.b.z - c.a.z).normalize();
      a.sh.quaternion.setFromUnitVectors(DOWN, limbDir);
      a.el.rotation.set(0, 0, 0);
      a.hand.rotation.set(0, 0, a.s * 0.3);
    });
    legs.forEach((l, i) => {
      const name = i === 0 ? "legL" : "legR";
      const c = limbCapsule(name, limbs[name], phase);
      limbDir.set(c.b.x - c.a.x, c.b.y - c.a.y, c.b.z - c.a.z).normalize();
      l.hip.quaternion.setFromUnitVectors(DOWN, limbDir);
      l.knee.rotation.set(0, 0, 0);
      l.ankle.rotation.set(0, 0, 0);
    });
    head.rotation.set(-0.4 + 0.15 * Math.sin(t * 5), 0, 0);
    // 翻飛只在碰撞球蓋得住的範圍內（MONK_SKIRT.fall，只放大縮小；Codex 第 3 版審查第 4 輪 A1：原本放大 1.26 倍、傾 0.35，網格穿進場景 0.087）
    const f = MONK_SKIRT.fall;
    const mid = (r: readonly [number, number]) => (r[0] + r[1]) / 2;
    const amp = (r: readonly [number, number]) => (r[1] - r[0]) / 2;
    const wide = (k: number) => mid(f.wide) + amp(f.wide) * k;
    skirt.scale.set(wide(Math.sin(t * 21)), mid(f.tall) + amp(f.tall) * Math.sin(t * 17), wide(Math.cos(t * 19)));
    skirt.rotation.set(0, 0, 0);
    setFace("startle");
  }

  function soup(fraction: number, heat: number, lat: number, lon: number, clock: number, reduced: boolean) {
    soupDisc.rotation.set(-Math.PI / 2 + lon * 0.8, 0, -lat * 0.8);
    soupDisc.position.y = 0.03 + 0.032 * fraction;
    soupDisc.visible = fraction > 0.001;
    steamMat.opacity = 0.42 * heat;
    steam.forEach((puff, i) => {
      puff.visible = heat > 0 && fraction > 0;
      if (!reduced) puff.position.y = 0.12 + i * 0.07 + ((clock * 0.35 + i * 0.3) % 0.66) * 0.1;
    });
  }

  function reset() {
    react.near = 0;
    react.spill = 0;
    bowl.visible = true;
    skirt.scale.set(1, 1, 1);
    skirt.rotation.set(0, 0, 0);
    walk(0, 0, 0, 0);
  }

  reset();
  return {
    group,
    bowl,
    bowlMesh,
    walk,
    idle: (dt) => walk(dt, 0, 0, 0),
    startle(dir) {
      react.near = 0.8;
      react.nearDir = dir >= 0 ? 1 : -1;
    },
    ouch() {
      react.spill = 0.5;
    },
    fall,
    soup,
    reset,
  };
}
