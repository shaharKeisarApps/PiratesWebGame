import * as THREE from 'three/webgpu';
import {
  Fn,
  attribute,
  positionWorld,
  uniform,
  float,
  vec3,
  abs,
  smoothstep,
  sin,
  cos,
} from 'three/tsl';
import { ShipState } from '@corsairs/shared';
import { getWaveHeightAt } from './oceanShader';
import { createSailCanvasTexture, createWoodPlankTexture } from './textures';

interface AnimatedSail {
  mesh: THREE.Mesh;
  basePositions: Float32Array;
  width: number;
  height: number;
  phase: number;
}

interface WakeSample {
  x: number;
  z: number;
  yaw: number;
  width: number;
}

export interface Ship3DEntity {
  id: string;
  root: THREE.Group;
  bodyGroup: THREE.Group;
  triggerRecoil: (side: number) => void;
  update: (state: ShipState, dt: number, elapsed: number, duskFactor: number, windAngle: number) => void;
  dispose: () => void;
}

let sharedWoodHull: { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } | null = null;
let sharedWoodDeck: { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } | null = null;

function getSharedWoodTextures() {
  if (!sharedWoodHull) {
    sharedWoodHull = createWoodPlankTexture('#5c3419', '#381d0b', '#1c0d04');
    sharedWoodHull.map.repeat.set(2, 1.5);
    sharedWoodHull.bumpMap.repeat.set(2, 1.5);
  }
  if (!sharedWoodDeck) {
    sharedWoodDeck = createWoodPlankTexture('#9a6b3d', '#6e4722', '#3d240f');
    sharedWoodDeck.map.repeat.set(1.5, 3);
    sharedWoodDeck.bumpMap.repeat.set(1.5, 3);
  }
  return { hull: sharedWoodHull, deck: sharedWoodDeck };
}

/**
 * Builds a lofted, curved 18th-century galleon hull with curved bow stem,
 * tumblehome gunwales, raised quarterdeck, and tapered keel.
 */
function buildLoftedHullGeometry(): THREE.BufferGeometry {
  const lengthSegs = 20;
  const profileSegs = 12;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  // Z runs from -4.2 (stern) to +4.6 (bow)
  for (let iz = 0; iz <= lengthSegs; iz++) {
    const t = iz / lengthSegs; // 0 = stern, 1 = bow
    const z = THREE.MathUtils.lerp(-4.2, 4.6, t);

    // Half-width along length (full midships, curved bow, slightly narrow transom stern)
    let halfBeam: number;
    if (t < 0.25) {
      halfBeam = THREE.MathUtils.lerp(1.25, 1.85, Math.sin((t / 0.25) * (Math.PI / 2)));
    } else if (t < 0.68) {
      halfBeam = 1.85 - Math.pow((t - 0.45) * 1.1, 2) * 0.25;
    } else {
      const bt = (t - 0.68) / 0.32;
      halfBeam = 1.72 * Math.pow(Math.max(0, 1 - bt), 0.72);
    }

    // Sheer curve (higher at stern quarterdeck and bow forecastle)
    const sternRise = t < 0.34 ? Math.pow(1 - t / 0.34, 1.4) * 1.15 : 0;
    const bowRise = t > 0.72 ? Math.pow((t - 0.72) / 0.28, 1.6) * 0.78 : 0;
    const gunwaleY = 1.55 + sternRise + bowRise;
    const keelY = -0.85 + (t > 0.78 ? Math.pow((t - 0.78) / 0.22, 1.8) * 1.35 : 0);

    for (let ip = 0; ip <= profileSegs; ip++) {
      const s = (ip / profileSegs) * 2 - 1; // -1 (port gunwale) -> 0 (keel) -> +1 (starboard gunwale)
      const absS = Math.abs(s);
      const sign = Math.sign(s);

      // Tumblehome cross-section: rounded belly widening mid-height then curving slightly in at top
      const belly = Math.sin(absS * Math.PI * 0.62);
      const x = sign * halfBeam * belly;
      const y = THREE.MathUtils.lerp(keelY, gunwaleY, Math.pow(absS, 1.15));

      positions.push(x, y, z);
      uvs.push(t * 2.2, (s + 1) * 0.5);
    }
  }

  const stride = profileSegs + 1;
  for (let iz = 0; iz < lengthSegs; iz++) {
    for (let ip = 0; ip < profileSegs; ip++) {
      const a = iz * stride + ip;
      const b = (iz + 1) * stride + ip;
      const c = (iz + 1) * stride + (ip + 1);
      const d = iz * stride + (ip + 1);
      indices.push(a, d, b);
      indices.push(b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function createShip3D(state: ShipState, scene: THREE.Scene): Ship3DEntity {
  const root = new THREE.Group();
  root.position.set(state.x, 0, state.z);
  root.rotation.y = state.yaw;

  // Inner bodyGroup handles hydrodynamic pitch, roll, heave, recoil independently of yaw
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const wood = getSharedWoodTextures();
  const emblemIndex = parseInt(state.id.replace(/\D/g, ''), 10) || 0;
  const healthySailTex = createSailCanvasTexture(state.factionColor, state.accentColor, emblemIndex, false);
  const damagedSailTex = createSailCanvasTexture(state.factionColor, state.accentColor, emblemIndex, true);

  const hullMat = new THREE.MeshStandardMaterial({
    map: wood.hull.map,
    bumpMap: wood.hull.bumpMap,
    bumpScale: 0.08,
    roughness: 0.72,
    metalness: 0.08,
    side: THREE.DoubleSide,
  });

  const deckMat = new THREE.MeshStandardMaterial({
    map: wood.deck.map,
    bumpMap: wood.deck.bumpMap,
    bumpScale: 0.05,
    roughness: 0.8,
  });

  const goldTrimMat = new THREE.MeshStandardMaterial({
    color: '#e5b84b',
    metalness: 0.78,
    roughness: 0.28,
  });

  const darkTimberMat = new THREE.MeshStandardMaterial({
    color: '#3b2110',
    roughness: 0.78,
  });

  const ironMat = new THREE.MeshStandardMaterial({
    color: '#1e242c',
    metalness: 0.78,
    roughness: 0.34,
  });

  // 1. Curved Lofted Galleon Hull
  const hullGeo = buildLoftedHullGeometry();
  const hullMesh = new THREE.Mesh(hullGeo, hullMat);
  hullMesh.castShadow = true;
  hullMesh.receiveShadow = true;
  bodyGroup.add(hullMesh);

  // Transom stern back plate + Ornate Captain's Cabin Gallery with Glowing Windows
  const transom = new THREE.Mesh(new THREE.BoxGeometry(2.35, 2.3, 0.32), hullMat);
  transom.position.set(0, 1.5, -4.15);
  transom.rotation.x = 0.14;
  transom.castShadow = true;
  bodyGroup.add(transom);

  const cabinWindowMat = new THREE.MeshStandardMaterial({
    color: '#ffd27d',
    emissive: '#ff9d2e',
    emissiveIntensity: 0.65,
    roughness: 0.2,
    metalness: 0.3,
  });
  for (let w = -1; w <= 1; w++) {
    const win = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.52, 0.14), cabinWindowMat);
    win.position.set(w * 0.66, 2.05, -4.28);
    bodyGroup.add(win);
  }
  // Golden stern trim & balcony rail
  const sternBalcony = new THREE.Mesh(new THREE.BoxGeometry(2.52, 0.18, 0.55), goldTrimMat);
  sternBalcony.position.set(0, 1.65, -4.25);
  bodyGroup.add(sternBalcony);
  const sternCrown = new THREE.Mesh(new THREE.BoxGeometry(2.42, 0.18, 0.36), goldTrimMat);
  sternCrown.position.set(0, 2.66, -4.08);
  bodyGroup.add(sternCrown);

  // Main Deck, Quarterdeck, and Forecastle
  const mainDeck = new THREE.Mesh(new THREE.BoxGeometry(2.85, 0.14, 5.4), deckMat);
  mainDeck.position.set(0, 1.32, 0.45);
  mainDeck.receiveShadow = true;
  bodyGroup.add(mainDeck);

  const quarterDeck = new THREE.Mesh(new THREE.BoxGeometry(2.55, 0.85, 2.45), hullMat);
  quarterDeck.position.set(0, 1.82, -2.85);
  quarterDeck.castShadow = true;
  quarterDeck.receiveShadow = true;
  bodyGroup.add(quarterDeck);

  const quarterFloor = new THREE.Mesh(new THREE.BoxGeometry(2.48, 0.12, 2.38), deckMat);
  quarterFloor.position.set(0, 2.28, -2.85);
  bodyGroup.add(quarterFloor);

  // Cargo Grate & Helm Wheel on deck
  const grate = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.18, 1.5), darkTimberMat);
  grate.position.set(0, 1.44, 0.85);
  bodyGroup.add(grate);

  const helmWheel = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.05, 6, 12), goldTrimMat);
  helmWheel.position.set(0, 2.75, -2.15);
  bodyGroup.add(helmWheel);

  // Side Golden Gunwale Trim Rails + 8 Broadside Cannons (4 per side)
  for (const side of [-1, 1]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, 6.2), goldTrimMat);
    rail.position.set(side * 1.64, 1.62, 0.25);
    bodyGroup.add(rail);

    for (let c = 0; c < 4; c++) {
      const cz = -1.1 + c * 1.12;
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.15, 0.92, 8), ironMat);
      barrel.rotation.z = (side * Math.PI) / 2;
      barrel.position.set(side * 1.72, 1.28, cz);
      barrel.castShadow = true;
      bodyGroup.add(barrel);

      // Gunport gold ring
      const portRing = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.34, 0.34), goldTrimMat);
      portRing.position.set(side * 1.62, 1.28, cz);
      bodyGroup.add(portRing);
    }
  }

  // Bowsprit + Gilded Figurehead
  const bowsprit = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.16, 3.6, 8), darkTimberMat);
  bowsprit.rotation.x = Math.PI / 2 - 0.32;
  bowsprit.position.set(0, 2.2, 5.4);
  bowsprit.castShadow = true;
  bodyGroup.add(bowsprit);

  const figurehead = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 1), goldTrimMat);
  figurehead.scale.set(0.7, 1.35, 1.2);
  figurehead.position.set(0, 1.85, 4.45);
  bodyGroup.add(figurehead);

  // 2. Three-Mast Rigging (Foremast, Mainmast + Crow's Nest, Mizzenmast)
  const mastConfigs = [
    { z: 2.3, h: 6.4, rTop: 0.08, rBot: 0.15, baseY: 1.3 }, // Foremast
    { z: -0.1, h: 8.2, rTop: 0.1, rBot: 0.19, baseY: 1.3 }, // Mainmast
    { z: -2.6, h: 5.4, rTop: 0.07, rBot: 0.13, baseY: 2.25 }, // Mizzenmast
  ];

  for (const m of mastConfigs) {
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(m.rTop, m.rBot, m.h, 10), darkTimberMat);
    mast.position.set(0, m.baseY + m.h * 0.5, m.z);
    mast.castShadow = true;
    bodyGroup.add(mast);
  }

  // Mainmast Crow's Nest Lookout Platform
  const crowsNest = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.42, 0.46, 10), darkTimberMat);
  crowsNest.position.set(0, 6.25, -0.1);
  bodyGroup.add(crowsNest);

  // Standing Rigging Lines (Shrouds & Stays — critical for realistic tall ship silhouette!)
  const ropePts: number[] = [];
  const addRope = (x1: number, y1: number, z1: number, x2: number, y2: number, z2: number) => {
    ropePts.push(x1, y1, z1, x2, y2, z2);
  };
  // Shrouds from gunwales to mast tops
  for (const side of [-1, 1]) {
    addRope(side * 1.55, 1.6, 2.0, side * 0.18, 6.2, 2.3);
    addRope(side * 1.55, 1.6, 2.5, side * 0.18, 6.2, 2.3);
    addRope(side * 1.68, 1.6, -0.45, side * 0.42, 6.2, -0.1);
    addRope(side * 1.68, 1.6, 0.25, side * 0.42, 6.2, -0.1);
    addRope(side * 1.68, 1.6, -0.1, side * 0.15, 8.8, -0.1);
    addRope(side * 1.35, 2.3, -2.85, side * 0.15, 6.8, -2.6);
  }
  // Fore-and-aft stays connecting bowsprit -> foremast -> mainmast -> mizzenmast
  addRope(0, 2.75, 6.9, 0, 7.2, 2.3);
  addRope(0, 2.35, 5.7, 0, 5.8, 2.3);
  addRope(0, 7.2, 2.3, 0, 9.0, -0.1);
  addRope(0, 9.0, -0.1, 0, 7.3, -2.6);
  addRope(0, 7.3, -2.6, 0, 2.5, -4.1);

  const riggingGeo = new THREE.BufferGeometry();
  riggingGeo.setAttribute('position', new THREE.Float32BufferAttribute(ropePts, 3));
  const riggingMat = new THREE.LineBasicMaterial({
    color: '#291c12',
    transparent: true,
    opacity: 0.72,
  });
  bodyGroup.add(new THREE.LineSegments(riggingGeo, riggingMat));

  // 3. Multi-Tier Billowing Cloth Sails (Course + Topsail + Lateen Spanker + Jib)
  const sailMat = new THREE.MeshStandardMaterial({
    map: healthySailTex,
    roughness: 0.68,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });

  const animatedSails: AnimatedSail[] = [];
  const yardGroup = new THREE.Group();
  bodyGroup.add(yardGroup);

  const addSquareSail = (w: number, h: number, y: number, z: number, phase: number) => {
    // Wooden horizontal yardarm spar
    const yard = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, w + 0.55, 8), darkTimberMat);
    yard.rotation.z = Math.PI / 2;
    yard.position.set(0, y + h * 0.5, z - 0.06);
    yard.castShadow = true;
    bodyGroup.add(yard);

    const geo = new THREE.PlaneGeometry(w, h, 6, 5);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const basePositions = new Float32Array(pos.array.length);
    for (let i = 0; i < pos.count; i++) {
      const px = pos.getX(i);
      const py = pos.getY(i);
      const nx = px / (w * 0.5);
      const ny = py / (h * 0.5);
      const ny01 = (py + h * 0.5) / h;
      const taperedX = px * THREE.MathUtils.lerp(1.06, 0.9, ny01);
      const initialBulge = (1 - nx * nx * 0.6) * (1 - ny * ny * 0.82) * 0.95;
      pos.setXYZ(i, taperedX, py, initialBulge);
      basePositions[i * 3] = taperedX;
      basePositions[i * 3 + 1] = py;
      basePositions[i * 3 + 2] = 0;
    }
    geo.computeVertexNormals();

    const mesh = new THREE.Mesh(geo, sailMat);
    mesh.position.set(0, y, z + 0.14);
    mesh.castShadow = true;
    bodyGroup.add(mesh);
    animatedSails.push({ mesh, basePositions, width: w, height: h, phase });
  };

  // Mainmast Course + Topsail
  addSquareSail(4.2, 2.9, 4.15, -0.1, 0.0);
  addSquareSail(3.1, 2.15, 7.25, -0.1, 1.1);
  // Foremast Course + Topsail
  addSquareSail(3.2, 2.35, 3.65, 2.3, 2.2);
  addSquareSail(2.25, 1.65, 6.1, 2.3, 3.3);

  // Triangular Jib Sail along bowsprit stay
  const jibShape = new THREE.Shape();
  jibShape.moveTo(0, 0);
  jibShape.lineTo(0, 3.2);
  jibShape.lineTo(3.4, -0.4);
  jibShape.closePath();
  const jibGeo = new THREE.ShapeGeometry(jibShape, 4);
  const jibMat = new THREE.MeshStandardMaterial({
    color: '#efe5c8',
    roughness: 0.72,
    side: THREE.DoubleSide,
  });
  const jibSail = new THREE.Mesh(jibGeo, jibMat);
  jibSail.rotation.y = -Math.PI / 2;
  jibSail.position.set(0.05, 2.8, 2.8);
  jibSail.castShadow = true;
  bodyGroup.add(jibSail);

  // Mizzen Spanker (angled fore-and-aft sail)
  const spankerGeo = new THREE.PlaneGeometry(2.2, 2.6, 6, 6);
  const spanker = new THREE.Mesh(spankerGeo, sailMat);
  spanker.rotation.y = Math.PI / 2 + 0.16;
  spanker.position.set(0.15, 4.65, -3.55);
  spanker.castShadow = true;
  bodyGroup.add(spanker);

  // Fluttering Faction Pennant at Mainmast Peak
  const pennantGeo = new THREE.PlaneGeometry(2.1, 0.45, 8, 1);
  const pennantMat = new THREE.MeshStandardMaterial({
    color: state.factionColor,
    roughness: 0.5,
    side: THREE.DoubleSide,
  });
  const pennantMesh = new THREE.Mesh(pennantGeo, pennantMat);
  pennantMesh.rotation.y = Math.PI / 2;
  pennantMesh.position.set(0, 9.35, -1.05);
  bodyGroup.add(pennantMesh);

  // Stern Brass Lantern + Dusk Warm Glow
  const lanternOrb = new THREE.Mesh(
    new THREE.SphereGeometry(0.24, 10, 10),
    new THREE.MeshBasicMaterial({ color: '#ffcf6e' })
  );
  lanternOrb.position.set(0, 3.15, -4.3);
  bodyGroup.add(lanternOrb);

  const lanternLight = new THREE.PointLight('#ff9f2e', 0, 22, 1.45);
  lanternLight.position.set(0, 3.3, -4.4);
  bodyGroup.add(lanternLight);

  // Neptune's Blessing translucent cyan shield aura
  const shieldAura = new THREE.Mesh(
    new THREE.SphereGeometry(5.2, 18, 12),
    new THREE.MeshBasicMaterial({
      color: '#22d3ee',
      transparent: true,
      opacity: 0.22,
      wireframe: false,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  shieldAura.position.set(0, 2.2, 0);
  shieldAura.visible = false;
  bodyGroup.add(shieldAura);

  scene.add(root);

  // 4. World-Space Dynamic Curved Foam Wake Ribbon in TSL (WebGPU + WebGL2 compatible!)
  const WAKE_SEGMENTS = 28;
  const wakeSamples: WakeSample[] = [];
  for (let i = 0; i < WAKE_SEGMENTS; i++) {
    wakeSamples.push({ x: state.x, z: state.z, yaw: state.yaw, width: 1.5 });
  }
  const wakePositions = new Float32Array(WAKE_SEGMENTS * 2 * 3);
  const wakeAlphas = new Float32Array(WAKE_SEGMENTS * 2);
  const wakeSides = new Float32Array(WAKE_SEGMENTS * 2);
  const wakeIndices: number[] = [];
  for (let i = 0; i < WAKE_SEGMENTS; i++) {
    wakeSides[i * 2] = 0.0;
    wakeSides[i * 2 + 1] = 1.0;
  }
  for (let i = 0; i < WAKE_SEGMENTS - 1; i++) {
    const a = i * 2;
    const b = i * 2 + 1;
    const c = (i + 1) * 2;
    const d = (i + 1) * 2 + 1;
    wakeIndices.push(a, b, c, b, d, c);
  }
  const wakeGeo = new THREE.BufferGeometry();
  wakeGeo.setAttribute('position', new THREE.BufferAttribute(wakePositions, 3));
  wakeGeo.setAttribute('aAlpha', new THREE.BufferAttribute(wakeAlphas, 1));
  wakeGeo.setAttribute('aSide', new THREE.BufferAttribute(wakeSides, 1));
  wakeGeo.setIndex(wakeIndices);

  const uWakeTime = uniform(0.0);
  const wakeMat = new THREE.MeshBasicNodeMaterial();
  wakeMat.transparent = true;
  wakeMat.depthWrite = false;
  wakeMat.side = THREE.DoubleSide;
  wakeMat.colorNode = vec3(0.93, 0.98, 1.0);
  wakeMat.opacityNode = Fn(() => {
    const vAlpha = attribute('aAlpha', 'float');
    const vSide = attribute('aSide', 'float');
    const edgeDist = abs(vSide.sub(0.5)).mul(2.0);
    const outerFeather = float(1.0).sub(smoothstep(0.65, 1.0, edgeDist));
    const vRail = smoothstep(0.32, 0.72, edgeDist).mul(0.75).add(0.35);
    const froth = float(0.66).add(
      sin(positionWorld.x.mul(2.1).add(positionWorld.z.mul(1.9)).sub(uWakeTime.mul(5.5)))
        .mul(cos(positionWorld.x.mul(1.3).sub(positionWorld.z.mul(2.4)).add(uWakeTime.mul(3.8))))
        .mul(0.34)
    );
    return vAlpha.mul(outerFeather).mul(vRail).mul(froth).mul(0.54);
  })();

  const wakeMesh = new THREE.Mesh(wakeGeo, wakeMat);
  wakeMesh.frustumCulled = false;
  scene.add(wakeMesh);

  // Bow Spray & Damage Smoke Particle Pools
  const sprayParticles: { mesh: THREE.Mesh; vel: THREE.Vector3; life: number; maxLife: number }[] = [];
  const smokeParticles: { mesh: THREE.Mesh; vel: THREE.Vector3; life: number; maxLife: number }[] = [];
  const puffGeo = new THREE.IcosahedronGeometry(0.36, 1);

  let prevYaw = state.yaw;
  let currentRoll = 0;
  let currentPitch = 0;
  let recoilRollVel = 0;
  let wakeTimer = 0;
  let sprayTimer = 0;
  let smokeTimer = 0;
  let wasDamaged = false;

  return {
    id: state.id,
    root,
    bodyGroup,
    triggerRecoil(side: number) {
      // Broadside recoil rocks the galleon realistically away from the firing side
      recoilRollVel += side * 0.95;
    },
    update(s, dt, elapsed, duskFactor, windAngle) {
      // Smooth world position & shortest-angle yaw interpolation
      root.position.x = THREE.MathUtils.lerp(root.position.x, s.x, Math.min(1, dt * 11));
      root.position.z = THREE.MathUtils.lerp(root.position.z, s.z, Math.min(1, dt * 11));

      let yawDiff = s.yaw - root.rotation.y;
      while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
      while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
      root.rotation.y += yawDiff * Math.min(1, dt * 9);

      const sinY = Math.sin(root.rotation.y);
      const cosY = Math.cos(root.rotation.y);

      // 4-Point Physical Gerstner Wave Buoyancy Sampling (Bow, Stern, Port, Starboard)
      const bowX = root.position.x + sinY * 3.8;
      const bowZ = root.position.z + cosY * 3.8;
      const sternX = root.position.x - sinY * 3.8;
      const sternZ = root.position.z - cosY * 3.8;
      const portX = root.position.x + cosY * 1.9;
      const portZ = root.position.z - sinY * 1.9;
      const stbdX = root.position.x - cosY * 1.9;
      const stbdZ = root.position.z + sinY * 1.9;

      const hBow = getWaveHeightAt(bowX, bowZ, elapsed);
      const hStern = getWaveHeightAt(sternX, sternZ, elapsed);
      const hPort = getWaveHeightAt(portX, portZ, elapsed);
      const hStbd = getWaveHeightAt(stbdX, stbdZ, elapsed);
      const avgWaveY = (hBow + hStern + hPort + hStbd) * 0.25;

      // Natural turning rate for outward centrifugal heeling
      let turnDelta = s.yaw - prevYaw;
      while (turnDelta > Math.PI) turnDelta -= Math.PI * 2;
      while (turnDelta < -Math.PI) turnDelta += Math.PI * 2;
      const turnRate = turnDelta / Math.max(dt, 0.001);
      prevYaw = s.yaw;

      // Recoil spring damping
      recoilRollVel *= Math.exp(-dt * 4.5);

      if (s.sinking) {
        bodyGroup.position.y = avgWaveY - s.sinkProgress * 6.5;
        bodyGroup.rotation.z = THREE.MathUtils.lerp(bodyGroup.rotation.z, 0.85, dt * 2.1);
        bodyGroup.rotation.x = THREE.MathUtils.lerp(bodyGroup.rotation.x, 0.42, dt * 2.0);
      } else {
        const wavePitch = Math.atan2(hStern - hBow, 7.6) * 1.35;
        const waveRoll = Math.atan2(hStbd - hPort, 3.8) * 1.25;
        const turnHeel = THREE.MathUtils.clamp(-turnRate * 0.26, -0.26, 0.26);
        const damageList = s.hp < s.maxHp * 0.4 ? 0.14 : 0;

        const targetPitch = wavePitch;
        const targetRoll = waveRoll + turnHeel + damageList + recoilRollVel * 0.24;

        currentPitch = THREE.MathUtils.lerp(currentPitch, targetPitch, Math.min(1, dt * 6.5));
        currentRoll = THREE.MathUtils.lerp(currentRoll, targetRoll, Math.min(1, dt * 6.5));

        bodyGroup.position.y = avgWaveY + 0.12;
        bodyGroup.rotation.x = currentPitch;
        bodyGroup.rotation.z = currentRoll;
      }

      // Dynamic Cloth Sail Billowing & Wind Ripple Vertex Animation
      const windRel = Math.cos(windAngle - root.rotation.y);
      const billowStrength = 0.65 + (s.downwindBoost ? 0.42 : 0.18) + Math.max(0, windRel) * 0.22;

      for (const sail of animatedSails) {
        const pos = sail.mesh.geometry.attributes.position as THREE.BufferAttribute;
        const base = sail.basePositions;
        for (let i = 0; i < pos.count; i++) {
          const bx = base[i * 3];
          const by = base[i * 3 + 1];
          const nx = bx / (sail.width * 0.5);
          const ny = by / (sail.height * 0.5);
          const curve = (1 - nx * nx * 0.6) * (1 - ny * ny * 0.82);
          const flutter =
            Math.sin(elapsed * 5.2 + ny * 3.0 + nx * 2.0 + sail.phase) * 0.08 * (1 - Math.abs(ny) * 0.5);
          pos.setZ(i, curve * billowStrength + flutter);
        }
        pos.needsUpdate = true;
      }

      // Pennant continuous cloth wave
      const pPos = pennantMesh.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pPos.count; i++) {
        const px = pPos.getX(i); // -1.05..+1.05
        const t = (px + 1.05) / 2.1;
        pPos.setZ(i, Math.sin(elapsed * 12.0 - t * 6.0) * 0.24 * t);
      }
      pPos.needsUpdate = true;

      // Update Curved World-Space Wake Ribbon & Buff Auras
      uWakeTime.value = elapsed;
      shieldAura.visible = s.shieldTimer > 0 || s.invulnerableTimer > 0;
      if (shieldAura.visible) {
        const pulse = 1 + Math.sin(elapsed * 6) * 0.04;
        shieldAura.scale.setScalar(pulse);
      }
      wakeTimer += dt;
      if (wakeTimer > 0.055 && !s.sinking) {
        wakeTimer = 0;
        const sternWorldX = root.position.x - sinY * 3.7;
        const sternWorldZ = root.position.z - cosY * 3.7;
        wakeSamples.pop();
        wakeSamples.unshift({
          x: sternWorldX,
          z: sternWorldZ,
          yaw: root.rotation.y,
          width: 1.35,
        });
      }
      const wPosAttr = wakeGeo.attributes.position as THREE.BufferAttribute;
      const wAlphaAttr = wakeGeo.attributes.aAlpha as THREE.BufferAttribute;
      for (let i = 0; i < WAKE_SEGMENTS; i++) {
        const smp = wakeSamples[i];
        const ageT = i / (WAKE_SEGMENTS - 1);
        const halfW = smp.width + ageT * 3.9;
        const perpX = Math.cos(smp.yaw) * halfW;
        const perpZ = -Math.sin(smp.yaw) * halfW;
        const wy = getWaveHeightAt(smp.x, smp.z, elapsed) + 0.14;

        wPosAttr.setXYZ(i * 2, smp.x - perpX, wy, smp.z - perpZ);
        wPosAttr.setXYZ(i * 2 + 1, smp.x + perpX, wy, smp.z + perpZ);
        const fade = s.sinking ? 0 : Math.pow(1 - ageT, 1.45) * Math.min(1, s.speed / 8);
        wAlphaAttr.setX(i * 2, fade);
        wAlphaAttr.setX(i * 2 + 1, fade);
      }
      wPosAttr.needsUpdate = true;
      wAlphaAttr.needsUpdate = true;

      // Bow Splash Spray Particles when sailing briskly
      sprayTimer += dt;
      if (sprayTimer > 0.09 && !s.sinking && s.speed > 5) {
        sprayTimer = 0;
        for (const side of [-1, 1]) {
          const mat = new THREE.MeshBasicMaterial({
            color: '#edfaff',
            transparent: true,
            opacity: 0.75,
          });
          const sp = new THREE.Mesh(puffGeo, mat);
          sp.scale.setScalar(0.45);
          sp.position.set(
            root.position.x + sinY * 4.0 + cosY * side * 0.75,
            avgWaveY + 0.35,
            root.position.z + cosY * 4.0 - sinY * side * 0.75
          );
          scene.add(sp);
          sprayParticles.push({
            mesh: sp,
            vel: new THREE.Vector3(
              cosY * side * (2.0 + Math.random() * 1.2) - sinY * 1.4,
              1.6 + Math.random() * 1.3,
              -sinY * side * (2.0 + Math.random() * 1.2) - cosY * 1.4
            ),
            life: 0,
            maxLife: 0.55,
          });
        }
      }

      for (let i = sprayParticles.length - 1; i >= 0; i--) {
        const p = sprayParticles[i];
        p.life += dt;
        if (p.life >= p.maxLife) {
          scene.remove(p.mesh);
          (p.mesh.material as THREE.Material).dispose();
          sprayParticles.splice(i, 1);
          continue;
        }
        const t = p.life / p.maxLife;
        p.vel.y -= 6.5 * dt;
        p.mesh.position.addScaledVector(p.vel, dt);
        p.mesh.scale.setScalar(0.45 + t * 1.15);
        (p.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.65;
      }

      // Dusk Stern Lantern & Warm Cabin Glow
      lanternLight.intensity = 0.6 + duskFactor * 5.2;
      cabinWindowMat.emissiveIntensity = 0.45 + duskFactor * 2.2;

      // Progressive Damage States (<50% HP): Scorched Sails & Thick Pluming Smoke
      const damaged = s.hp < s.maxHp * 0.5 && !s.sinking;
      if (damaged !== wasDamaged) {
        wasDamaged = damaged;
        sailMat.map = damaged ? damagedSailTex : healthySailTex;
        sailMat.needsUpdate = true;
      }
      if (damaged) {
        smokeTimer += dt;
        if (smokeTimer > 0.12) {
          smokeTimer = 0;
          const sm = new THREE.Mesh(
            puffGeo,
            new THREE.MeshStandardMaterial({ color: '#1f2226', transparent: true, opacity: 0.78, roughness: 1 })
          );
          sm.position.set(
            root.position.x + (Math.random() - 0.5) * 1.4,
            avgWaveY + 2.4,
            root.position.z + (Math.random() - 0.5) * 1.4
          );
          scene.add(sm);
          smokeParticles.push({
            mesh: sm,
            vel: new THREE.Vector3(Math.cos(windAngle) * 2.4, 2.8 + Math.random(), Math.sin(windAngle) * 2.4),
            life: 0,
            maxLife: 1.8,
          });
        }
      }

      for (let i = smokeParticles.length - 1; i >= 0; i--) {
        const p = smokeParticles[i];
        p.life += dt;
        if (p.life >= p.maxLife) {
          scene.remove(p.mesh);
          (p.mesh.material as THREE.Material).dispose();
          smokeParticles.splice(i, 1);
          continue;
        }
        const t = p.life / p.maxLife;
        p.mesh.position.addScaledVector(p.vel, dt);
        p.mesh.scale.setScalar(0.75 + t * 2.8);
        (p.mesh.material as THREE.MeshStandardMaterial).opacity = (1 - t) * 0.72;
      }
    },
    dispose() {
      scene.remove(root);
      scene.remove(wakeMesh);
      healthySailTex.dispose();
      damagedSailTex.dispose();
    },
  };
}
