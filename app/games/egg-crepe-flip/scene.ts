import * as THREE from "three";
import { LowFpsWatch } from "@/lib/render/low-fps";
import { ANIM, DONENESS } from "@/lib/games/egg-crepe-flip/config";
import { isFail } from "@/lib/games/egg-crepe-flip/physics";
import type { Snapshot } from "@/lib/games/egg-crepe-flip/session";
import { CrepeModel } from "./crepe-model";

/**
 * 早餐店翻蛋餅的 three.js 場景（由呈現畫面第 4 版移植）。
 * 斜上方約 45° 看平底鍋（F11），鍋子不動；背景是早餐店圖（CSS 放在畫布後面），畫布本身透明。
 * 場景是遊戲的時鐘：每一格呼叫 tick(毫秒) 推進 session、拿回最新的 snapshot 來畫。
 * 畫面只讀 snapshot，不影響判定（G12）。
 */
export type SceneStats = { calls: number; triangles: number; shadows: boolean; pixelRatio: number; smoke: number; pieces: number; crepe: boolean };

export type SceneHandle = {
  destroy(): void;
  refresh(): void;
  setReducedMotion(reduced: boolean): void;
  readonly stats: SceneStats;
};

export type SceneOptions = {
  parent: HTMLElement;
  reducedMotion: boolean;
  /** 推進遊戲時間，回傳最新的 snapshot */
  tick(deltaMs: number): Snapshot;
  onReady(): void;
  onError(): void;
};

/** 畫質（H5、H6） */
const QUALITY = { maxRatio: 2, lowFps: 40, lowFpsSeconds: 2, shadowMap: 1024 } as const;
const PAN_X = -0.12;
const ease = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

export function createScene(options: SceneOptions): SceneHandle {
  const { parent } = options;
  let reduced = options.reducedMotion;
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
  } catch (error) {
    console.error(error);
    queueMicrotask(options.onError);
    return { destroy() {}, refresh() {}, setReducedMotion() {}, stats: { calls: 0, triangles: 0, shadows: false, pixelRatio: 1, smoke: 0, pieces: 0, crepe: false } };
  }
  const stats: SceneStats = { calls: 0, triangles: 0, shadows: true, pixelRatio: 1, smoke: 0, pieces: 0, crepe: true };
  stats.pixelRatio = Math.min(QUALITY.maxRatio, window.devicePixelRatio || 1);
  renderer.setPixelRatio(stats.pixelRatio);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.style.display = "block";
  renderer.domElement.style.width = "100%";
  renderer.domElement.style.height = "100%";
  renderer.domElement.dataset.testid = "scene-canvas";
  parent.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 390 / 844, 0.1, 60);
  camera.position.set(0, 7.4, 7.0);
  camera.lookAt(0, 1.3, -1.0);
  scene.add(new THREE.HemisphereLight(0xfff4e0, 0xd9c3a2, 1.5));
  const sun = new THREE.DirectionalLight(0xffe2b8, 2.2);
  sun.position.set(3, 6, -1.5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(QUALITY.shadowMap, QUALITY.shadowMap);
  Object.assign(sun.shadow.camera, { left: -2, right: 2, top: 2, bottom: -2, near: 1, far: 14 });
  sun.shadow.bias = -0.0015;
  sun.shadow.radius = 4;
  sun.shadow.intensity = 0.55;
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0xfff0dd, 1.1);
  fill.position.set(-1, 4, 7);
  scene.add(fill);

  const disposables: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(item: T) => {
    disposables.push(item);
    return item;
  };

  // 檯面影子（只畫影子，檯面本身在背景圖）
  const ground = new THREE.Mesh(keep(new THREE.PlaneGeometry(8, 8)), keep(new THREE.ShadowMaterial({ opacity: 0.28 })));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.32;
  ground.receiveShadow = true;
  scene.add(ground);

  // 平底鍋（旋轉體）
  const pan = new THREE.Group();
  pan.position.set(PAN_X, 0, 0);
  scene.add(pan);
  const profile = [
    [0, -0.04],
    [0.97, -0.04],
    [1.04, -0.01],
    [1.14, 0.17],
    [1.16, 0.2],
    [1.13, 0.205],
    [1.08, 0.18],
    [0.99, 0.02],
    [0.95, 0.012],
    [0, 0.012],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const panMat = keep(new THREE.MeshStandardMaterial({ color: 0x2c2b2d, roughness: 0.42, metalness: 0.55, side: THREE.DoubleSide }));
  const body = new THREE.Mesh(keep(new THREE.LatheGeometry(profile, 96)), panMat);
  body.castShadow = true;
  body.receiveShadow = true;
  pan.add(body);
  const inner = new THREE.Mesh(keep(new THREE.CircleGeometry(0.955, 96)), keep(new THREE.MeshStandardMaterial({ color: 0x252427, roughness: 0.55, metalness: 0.35 })));
  inner.rotation.x = -Math.PI / 2;
  inner.position.y = 0.013;
  inner.receiveShadow = true;
  pan.add(inner);
  const steel = keep(new THREE.MeshStandardMaterial({ color: 0x9a9a9e, roughness: 0.3, metalness: 0.9 }));
  const neck = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.06, 0.07, 0.55, 16)), steel);
  neck.rotation.z = Math.PI / 2 + 0.12;
  neck.position.set(1.4, 0.2, 0);
  pan.add(neck);
  const wood = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.09, 0.11, 1.1, 20)), keep(new THREE.MeshStandardMaterial({ color: 0x7a4a26, roughness: 0.7 })));
  wood.rotation.z = Math.PI / 2 + 0.12;
  wood.position.set(2.15, 0.29, 0);
  wood.castShadow = true;
  pan.add(wood);

  // 爐架與火焰：22 組圓錐（H4），用兩個 InstancedMesh 畫（H7）
  const ring = new THREE.Mesh(keep(new THREE.TorusGeometry(0.62, 0.05, 10, 48)), keep(new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.6, metalness: 0.6 })));
  ring.rotation.x = Math.PI / 2;
  ring.position.set(PAN_X, -0.24, 0);
  scene.add(ring);
  const FLAMES = 22;
  const blueGeo = keep(new THREE.ConeGeometry(0.045, 0.2, 8));
  blueGeo.translate(0, 0.1, 0);
  const orangeGeo = keep(new THREE.ConeGeometry(0.025, 0.14, 8));
  orangeGeo.translate(0, 0.17, 0);
  const blue = new THREE.InstancedMesh(blueGeo, keep(new THREE.MeshBasicMaterial({ color: 0x3d7bff, transparent: true, opacity: 0.85 })), FLAMES);
  const orange = new THREE.InstancedMesh(orangeGeo, keep(new THREE.MeshBasicMaterial({ color: 0xffa630, transparent: true, opacity: 0.85 })), FLAMES);
  keep(blue);
  keep(orange);
  scene.add(blue, orange);
  const flameMatrix = new THREE.Matrix4();
  const flameQuat = new THREE.Quaternion();
  const flameEuler = new THREE.Euler();
  const flamePos = new THREE.Vector3();
  const flameScale = new THREE.Vector3();
  function updateFlames(fire: number, now: number) {
    const height = 0.55 + fire * 0.35;
    for (let i = 0; i < FLAMES; i++) {
      const a = (i / FLAMES) * Math.PI * 2;
      flamePos.set(PAN_X + Math.cos(a) * 0.9, -0.26, Math.sin(a) * 0.9);
      flameEuler.set(Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5);
      flameQuat.setFromEuler(flameEuler);
      const flicker = reduced ? 1 : 1 + 0.15 * Math.sin(now / 60 + i * 1.7);
      flameScale.set(1, height * flicker, 1);
      flameMatrix.compose(flamePos, flameQuat, flameScale);
      blue.setMatrixAt(i, flameMatrix);
      orange.setMatrixAt(i, flameMatrix);
    }
    blue.instanceMatrix.needsUpdate = true;
    orange.instanceMatrix.needsUpdate = true;
  }

  // 蛋餅
  const crepe = new CrepeModel();
  scene.add(crepe.group);

  // 煙（熟度 1.2 起，G2）
  const smokeMat = keep(new THREE.SpriteMaterial({ map: crepe.smokeTexture, transparent: true, depthWrite: false, opacity: 0 }));
  const smokes = Array.from({ length: 10 }, () => {
    const s = new THREE.Sprite(smokeMat.clone());
    keep(s.material);
    s.visible = false;
    s.scale.set(0.6, 0.6, 1);
    scene.add(s);
    return { s, life: 0 };
  });

  // ---- 每一份的動畫狀態 ----
  // 換份或重新開始時點單都是新的物件；只比份數的話，重開後還是第 1 份就不會重設（Codex 審查第 1 輪）
  let dishOrder: Snapshot["order"] | null = null;
  let toppingsShown = false;
  let baked = false;
  let piecesBuilt = false;
  let rollEnd = -0.4;
  let landed = false;
  let flat = 0;

  function resetDish() {
    crepe.reset();
    crepe.group.position.set(PAN_X, 0.03, 0);
    crepe.group.visible = true;
    crepe.group.scale.set(1, 1, 1);
    toppingsShown = false;
    baked = false;
    piecesBuilt = false;
    rollEnd = -0.4;
    landed = false;
    flat = 0;
  }

  function setOpacity(object: THREE.Object3D, opacity: number) {
    object.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.material) return;
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        m.transparent = opacity < 1 || m.transparent;
        m.opacity = opacity;
      }
    });
  }

  const qLie = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI / 2, 0));

  function render(s: Snapshot, dt: number, now: number) {
    const order = s.order;
    if (order !== dishOrder) {
      dishOrder = order;
      resetDish();
    }
    updateFlames(order.fire, now);
    const phase = s.phase === "paused" ? s.resumePhase : s.phase;
    const doneness = s.air ? s.air.doneness : s.doneness;
    crepe.paint(doneness, order.toppings, baked);

    if (phase === "cook") {
      crepe.deform(Math.min(1, s.doneness / 1.1), 0, 0);
      crepe.group.position.set(PAN_X, 0.03, 0);
      // 下鍋淡入 0.2 秒（G1）
      crepe.group.scale.setScalar(reduced ? 1 : 0.85 + 0.15 * ease(s.dishTime / ANIM.spawnSeconds));
    } else if (phase === "air" && s.air) {
      const t = s.air.throw;
      const u = Math.min(1, s.phaseTime / t.airTime);
      crepe.group.scale.setScalar(1);
      crepe.group.position.set(PAN_X + t.offset * u, 0.03 + 4 * t.height * u * (1 - u), 0);
      crepe.flip.rotation.x = (-t.rotation * u * Math.PI) / 180;
      crepe.deform(Math.min(1, s.air.doneness / 1.1), Math.sin(u * Math.PI) * 0.6, 0);
    } else if ((phase === "result" || phase === "over") && s.landing) {
      renderResult(s, dt);
    }

    // 影子：越高越淡（B4）
    sun.shadow.intensity = 0.55 * Math.max(0.25, 1 - (crepe.group.position.y - 0.03) / 3);

    // 煙
    let smokeCount = 0;
    for (const m of smokes) {
      const material = m.s.material as THREE.SpriteMaterial;
      if (m.life <= 0 && phase === "cook" && s.doneness > DONENESS.smokeFrom && Math.random() < 0.05) {
        m.life = 1.4;
        m.s.position.set(PAN_X + (Math.random() - 0.5) * 1.2, 0.2, (Math.random() - 0.5) * 0.8);
      }
      if (m.life > 0) {
        if (s.phase !== "paused") m.life -= dt;
        m.s.position.y += reduced ? 0 : dt * 0.6;
        material.opacity = (0.5 * Math.max(0, m.life)) / 1.4;
        const sc = 0.5 + (1.4 - m.life) * 0.6;
        m.s.scale.set(sc, sc, 1);
        m.s.visible = true;
        smokeCount++;
      } else m.s.visible = false;
    }
    stats.smoke = smokeCount;
    stats.pieces = crepe.pieces.length;
    stats.crepe = crepe.group.visible;
  }

  function renderResult(s: Snapshot, dt: number) {
    const landing = s.landing!;
    const verdict = landing.verdict;
    const t = s.phaseTime;
    const air = s.air;
    const order = s.order;
    if (!landed) {
      landed = true;
      flat = Math.round((air ? air.throw.rotation : 0) / 180) * Math.PI;
    }
    const k = Math.min(1, dt * 18);
    if (verdict === "out" && air) {
      // 飛出鍋外：掉出鍋邊、從畫面下方消失（F13）
      const dir = Math.sign(air.throw.offset) || 1;
      crepe.group.position.x = PAN_X + air.throw.offset + dir * 1.6 * t;
      crepe.group.position.y = 0.03 - 4 * t * t - 0.5 * t;
      crepe.flip.rotation.x = (-air.throw.rotation * Math.PI) / 180 - t * 3;
      if (crepe.group.position.y < -2.5) crepe.group.visible = false;
      return;
    }
    if (verdict === "burnt" && !air) {
      // 放在鍋裡燒焦：不動，只冒煙
      crepe.deform(1, 0, 0);
    } else {
      crepe.flip.rotation.x += (-flat - crepe.flip.rotation.x) * k;
      crepe.group.position.y += (0.03 - crepe.group.position.y) * k;
      // 落鍋壓平 0.08 秒（G4）
      const squash = t < ANIM.squashSeconds ? 1 - 0.35 * Math.sin((t / ANIM.squashSeconds) * Math.PI) : 1;
      crepe.flip.scale.set(1, squash, 1);
      if (isFail(verdict) || t < ANIM.plate.rollFrom) crepe.deform(0.8, 0, verdict === "fold" ? Math.min(1, t * 4) : 0);
    }
    const fail = isFail(verdict);
    if (!fail) plate(t, order.toppings);
    const done = fail ? 1.3 : ANIM.plate.slideAt;
    // 最後 0.5 秒滑出鍋外（減少動態效果不滑出）
    if (!reduced && t > done - 0.5) crepe.group.position.x = PAN_X - (t - (done - 0.5)) * 6;
  }

  /** 上盤動畫（G5、G11） */
  function plate(t: number, toppings: Snapshot["order"]["toppings"]) {
    const P = ANIM.plate;
    const seg = (a: number, b: number) => ease((t - a) / (b - a));
    if (reduced) {
      // 一般動畫做到一半才切換過來時，鍋鏟和還在落下的加料收起來（Codex 審查第 2 輪）
      crepe.spatula.visible = false;
      if (!baked) crepe.toppings.visible = false;
      // 加料直接出現；捲起與切段改成 0.3 秒淡入切好的五段，不滑出
      if (!baked && t >= P.toppingFrom) {
        baked = true;
        crepe.paint(-1, toppings, true);
      }
      if (t >= P.rollFrom && !piecesBuilt) {
        piecesBuilt = true;
        crepe.flip.visible = false;
        crepe.buildPieces(toppings);
        crepe.pieces.forEach((m, i) => {
          m.userData.q1 = new THREE.Quaternion().setFromEuler(new THREE.Euler(-(Math.PI / 2 - 0.6), (i - 2) * 0.12, 0));
          // 一般動畫要用的起點：上盤途中關掉減少動態效果時，下一幀改走一般動畫不會讀到 undefined（Codex 審查第 1 輪）
          m.userData.x0 = -0.64 + i * 0.32;
        });
      }
      if (piecesBuilt) {
        // 每幀擺好立起的五段：一般動畫切到一半或滑出途中才切換過來時，不會留在橫躺或滑出的位置（Codex 審查第 3 輪）
        crepe.group.position.x = PAN_X;
        crepe.pieces.forEach((m, i) => {
          m.position.set(-0.9 + i * 0.45, 0.2, -0.2);
          m.quaternion.copy(m.userData.q1 as THREE.Quaternion);
          setOpacity(m, Math.min(1, (t - P.rollFrom) / P.reducedFade));
        });
      }
      return;
    }
    if (t > P.toppingFrom && !toppingsShown && !baked) {
      toppingsShown = true;
      crepe.buildToppings(toppings);
      crepe.toppings.visible = true;
    }
    if (crepe.toppings.visible) {
      const drop = seg(P.toppingFrom, 0.5);
      crepe.toppings.position.y = 0.03 + (1 - drop) * 0.6;
      const melt = seg(0.5, 0.5 + P.cheeseMelt);
      for (const c of crepe.toppings.children) if (c.userData.melt) c.scale.set(1 + melt * 0.12, 1 - melt * 0.6, 1 + melt * 0.12);
    }
    if (t >= P.toppingTo && !baked) {
      baked = true;
      crepe.paint(-1, toppings, true);
      crepe.toppings.visible = false;
    }
    const ZMAX = 0.95;
    if (t >= P.rollFrom && t < P.cutFrom) {
      const p = seg(P.rollFrom, P.rollTo);
      rollEnd = 0.55 * p + (ZMAX - ZMAX * 2 * p);
      crepe.roll(ZMAX - 2 * ZMAX * p, 0.55 * p);
    }
    if (t >= P.cutFrom && !piecesBuilt) {
      piecesBuilt = true;
      crepe.flip.visible = false;
      crepe.buildPieces(toppings);
      crepe.pieces.forEach((m, i) => {
        m.quaternion.copy(qLie);
        m.position.set(-0.64 + i * 0.32, 0.17, rollEnd);
        m.userData.x0 = m.position.x;
        m.userData.q1 = new THREE.Quaternion().setFromEuler(new THREE.Euler(-(Math.PI / 2 - 0.6), (i - 2) * 0.12, 0));
      });
    }
    if (piecesBuilt) {
      // 鍋鏟切四刀，每刀 0.12 秒（G5）
      const start = P.cutFrom + 0.02;
      const cut = Math.floor((t - start) / P.cutEach);
      const ph = ((t - start) % P.cutEach) / P.cutEach;
      crepe.spatula.visible = t >= start && cut < 4;
      if (crepe.spatula.visible) crepe.spatula.position.set(-0.48 + cut * 0.32, 0.02 + Math.abs(Math.cos(ph * Math.PI)) * 0.55, rollEnd);
      crepe.pieces.forEach((m, i) => {
        const cuts = Math.min(4, Math.max(0, cut + (ph > 0.5 ? 1 : 0)));
        const gap = Math.min(i, cuts) * P.cutGap;
        const sp = ease((t - P.standFrom - i * 0.04) / 0.4);
        m.position.x = (m.userData.x0 + gap) * (1 - sp) + (-0.9 + i * 0.45) * sp;
        m.position.y = 0.17 * (1 - sp) + 0.2 * sp;
        m.position.z = rollEnd + (i % 2) * 0.06 * sp;
        m.quaternion.slerpQuaternions(qLie, m.userData.q1, sp);
        // 減少動態效果淡入到一半才切換過來時，透明度補滿（Codex 審查第 2 輪）
        setOpacity(m, 1);
      });
    }
  }

  // ---- 尺寸 ----
  function refresh() {
    const w = parent.clientWidth || 1;
    const h = parent.clientHeight || 1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  refresh();

  // ---- 畫質（H6）：連續 2 秒低於 40 fps 時關陰影、倍率降到 1 ----
  const lowFps = new LowFpsWatch(QUALITY.lowFps, QUALITY.lowFpsSeconds);
  function watchFps(dt: number) {
    if (lowFps.push(dt)) {
      renderer.shadowMap.enabled = false;
      sun.castShadow = false;
      stats.shadows = false;
      stats.pixelRatio = 1;
      renderer.setPixelRatio(1);
      refresh();
    }
  }

  let raf = 0;
  let last = performance.now();
  let destroyed = false;
  let ready = false;
  function frame(now: number) {
    if (destroyed) return;
    raf = requestAnimationFrame(frame);
    // 遊戲時間照實際經過補算（上限在 session 的 MAX_FRAME_SECONDS）；畫面特效另外夾到 0.1 秒
    const deltaMs = Math.max(0, now - last);
    last = now;
    const dt = deltaMs / 1000;
    try {
      const snapshot = options.tick(deltaMs);
      render(snapshot, Math.min(0.1, dt), now);
      renderer.render(scene, camera);
      stats.calls = renderer.info.render.calls;
      stats.triangles = renderer.info.render.triangles;
      if (document.visibilityState === "visible") watchFps(dt);
      if (!ready) {
        ready = true;
        options.onReady();
      }
    } catch (error) {
      console.error(error);
      destroyed = true;
      cancelAnimationFrame(raf);
      options.onError();
    }
  }
  raf = requestAnimationFrame(frame);

  return {
    destroy() {
      destroyed = true;
      cancelAnimationFrame(raf);
      crepe.dispose();
      for (const item of disposables) item.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    },
    refresh,
    setReducedMotion(value: boolean) {
      reduced = value;
    },
    stats,
  };
}
