import * as THREE from 'three/webgpu';
import { IslandState } from '@corsairs/shared';
import { createStoneMasonryTexture, createWoodPlankTexture } from './textures';

export interface Island3DEntity {
  id: string;
  root: THREE.Group;
  wallGroup: THREE.Group;
  towerGroup: THREE.Group;
  towerTurret: THREE.Group;
  portGroup: THREE.Group;
  waterwheel: THREE.Mesh;
  blockadeGroup: THREE.Group;
  torchLight: THREE.PointLight;
  palmCrowns: THREE.Group[];
  lastWallLevel: number;
  lastTowerLevel: number;
  lastPortLevel: number;
  towerCooldown: number;
  update: (
    state: IslandState,
    dt: number,
    elapsed: number,
    duskFactor: number,
    nearestHostilePos: THREE.Vector3 | null,
    onTowerFire?: (from: THREE.Vector3, to: THREE.Vector3) => void,
    onBuildBurst?: (pos: THREE.Vector3) => void
  ) => void;
}

let sharedStone: { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } | null = null;
let sharedPierWood: { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } | null = null;

function getIslandTextures() {
  if (!sharedStone) {
    sharedStone = createStoneMasonryTexture();
    sharedStone.map.repeat.set(1.5, 1);
    sharedStone.bumpMap.repeat.set(1.5, 1);
  }
  if (!sharedPierWood) {
    sharedPierWood = createWoodPlankTexture('#6e4522', '#472a11', '#261406');
  }
  return { stone: sharedStone, wood: sharedPierWood };
}

/**
 * Builds an organic sculpted 3D island heightfield with smooth vertex color transitions:
 * seabed -> wet sand -> golden beach -> rocky coastal cliff -> lush emerald highlands.
 */
function buildSculptedIslandTerrain(radius: number, seed: number): THREE.Mesh {
  const radialSegs = 28;
  const ringSegs = 12;
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const colWetSand = new THREE.Color('#b69760');
  const colDrySand = new THREE.Color('#e5ca8b');
  const colRock = new THREE.Color('#6b727a');
  const colGrass = new THREE.Color('#397e3f');
  const colHighGrass = new THREE.Color('#4f9a49');

  // Center peak vertex
  const peakH = 4.6 + (seed % 1.4);
  positions.push(0, peakH, 0);
  colors.push(colHighGrass.r, colHighGrass.g, colHighGrass.b);

  for (let ir = 1; ir <= ringSegs; ir++) {
    const t = ir / ringSegs; // 0 center .. 1 outer underwater slope
    for (let ia = 0; ia < radialSegs; ia++) {
      const ang = (ia / radialSegs) * Math.PI * 2;
      const organicRim =
        1 +
        Math.sin(ang * 3 + seed * 2.1) * 0.11 +
        Math.cos(ang * 5 - seed * 1.4) * 0.07 +
        Math.sin(ang * 2 + seed) * 0.06;

      const dist = t * radius * 1.12 * organicRim;
      const x = Math.cos(ang) * dist;
      const z = Math.sin(ang) * dist;

      // Sculpted island elevation curve: grassy plateau -> steep coastal bluff -> sandy beach -> underwater shelf
      let y: number;
      if (t < 0.45) {
        y = THREE.MathUtils.lerp(peakH, 3.3, t / 0.45);
      } else if (t < 0.68) {
        const ct = (t - 0.45) / 0.23;
        y = THREE.MathUtils.lerp(3.3, 0.85, ct * ct * (3 - 2 * ct));
      } else if (t < 0.88) {
        const bt = (t - 0.68) / 0.2;
        y = THREE.MathUtils.lerp(0.85, 0.05, bt);
      } else {
        const ut = (t - 0.88) / 0.12;
        y = THREE.MathUtils.lerp(0.05, -1.6, ut);
      }

      // Subtle natural micro-bumps
      y += Math.sin(x * 0.6 + seed) * Math.cos(z * 0.6 - seed) * 0.18 * (1 - t);

      positions.push(x, y, z);

      // Height-based vertex color blending
      const c = new THREE.Color();
      if (y < 0.28) {
        c.copy(colWetSand);
      } else if (y < 1.05) {
        c.copy(colWetSand).lerp(colDrySand, (y - 0.28) / 0.77);
      } else if (y < 2.35) {
        c.copy(colDrySand).lerp(colRock, Math.min(1, (y - 1.05) / 0.9));
      } else if (y < 3.4) {
        c.copy(colRock).lerp(colGrass, (y - 2.35) / 1.05);
      } else {
        c.copy(colGrass).lerp(colHighGrass, Math.min(1, (y - 3.4) / 1.5));
      }
      colors.push(c.r, c.g, c.b);
    }
  }

  // Center fan triangles
  for (let ia = 0; ia < radialSegs; ia++) {
    const next = (ia + 1) % radialSegs;
    indices.push(0, 1 + next, 1 + ia);
  }

  // Ring quads
  for (let ir = 1; ir < ringSegs; ir++) {
    const ringStart = 1 + (ir - 1) * radialSegs;
    const nextRingStart = 1 + ir * radialSegs;
    for (let ia = 0; ia < radialSegs; ia++) {
      const next = (ia + 1) % radialSegs;
      const a = ringStart + ia;
      const b = ringStart + next;
      const c = nextRingStart + ia;
      const d = nextRingStart + next;
      indices.push(a, b, d);
      indices.push(a, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.03,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Builds a curved multi-segment tropical palm tree with arched fronds.
 */
function buildCurvedPalmTree(leanAngle: number, scale = 1.0): { group: THREE.Group; crown: THREE.Group } {
  const group = new THREE.Group();
  const trunkMat = new THREE.MeshStandardMaterial({ color: '#784c2a', roughness: 0.9 });
  const leafMat = new THREE.MeshStandardMaterial({
    color: '#2e8b44',
    roughness: 0.68,
    side: THREE.DoubleSide,
  });

  let curY = 0;
  let curX = 0;
  const segs = 5;
  for (let i = 0; i < segs; i++) {
    const segH = 0.72 * scale;
    const rTop = (0.19 - i * 0.022) * scale;
    const rBot = (0.23 - i * 0.022) * scale;
    const seg = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, segH, 7), trunkMat);
    const tilt = (i + 1) * 0.075;
    seg.position.set(curX, curY + segH * 0.48, 0);
    seg.rotation.z = -tilt;
    seg.castShadow = true;
    group.add(seg);
    curX += Math.sin(tilt) * segH * 0.92;
    curY += Math.cos(tilt) * segH * 0.92;
  }

  const crown = new THREE.Group();
  crown.position.set(curX, curY, 0);
  for (let f = 0; f < 7; f++) {
    const ang = (f / 7) * Math.PI * 2;
    const frondGroup = new THREE.Group();
    frondGroup.rotation.y = ang;

    const frondGeo = new THREE.PlaneGeometry(1.9 * scale, 0.52 * scale, 5, 1);
    const fp = frondGeo.attributes.position as THREE.BufferAttribute;
    for (let v = 0; v < fp.count; v++) {
      const vx = fp.getX(v) + 0.95 * scale; // 0..1.9
      const nt = vx / (1.9 * scale);
      fp.setX(v, vx);
      // Graceful arched droop + tapered tip
      fp.setZ(v, Math.sin(nt * Math.PI) * 0.25 * scale * (fp.getY(v) > 0 ? 1 : -1));
      fp.setY(v, Math.sin(nt * Math.PI * 0.85) * 0.42 * scale - nt * nt * 0.72 * scale);
    }
    frondGeo.computeVertexNormals();
    const frond = new THREE.Mesh(frondGeo, leafMat);
    frond.castShadow = true;
    frondGroup.add(frond);
    crown.add(frondGroup);
  }

  group.rotation.y = leanAngle;
  group.add(crown);
  return { group, crown };
}

export function createIsland3D(state: IslandState, scene: THREE.Scene): Island3DEntity {
  const root = new THREE.Group();
  root.position.set(state.x, 0, state.z);
  const r = state.radius;
  const tex = getIslandTextures();

  // 1. Sculpted Organic Island Terrain
  const terrain = buildSculptedIslandTerrain(r, state.seed);
  root.add(terrain);

  // Coastal Rock Boulders
  const rockMat = new THREE.MeshStandardMaterial({ color: '#64707c', roughness: 0.92 });
  for (let b = 0; b < 6; b++) {
    const ang = (b / 6) * Math.PI * 2 + state.seed;
    const dist = r * (0.68 + (b % 2) * 0.14);
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.65 + (b % 3) * 0.35, 1), rockMat);
    rock.scale.set(1.3, 0.7, 1.1);
    rock.position.set(Math.cos(ang) * dist, 0.55, Math.sin(ang) * dist);
    rock.rotation.set(b, b * 1.4, 0);
    rock.castShadow = true;
    root.add(rock);
  }

  // 2. Lush Curved Palm Trees
  const palmCrowns: THREE.Group[] = [];
  for (let p = 0; p < 5; p++) {
    const ang = (p / 5) * Math.PI * 2 + state.seed * 0.9;
    const dist = r * (0.22 + (p % 2) * 0.18);
    const { group, crown } = buildCurvedPalmTree(ang + 0.5, 0.85 + (p % 3) * 0.14);
    group.position.set(Math.cos(ang) * dist, 3.35, Math.sin(ang) * dist);
    root.add(group);
    palmCrowns.push(crown);
  }

  // 3. Anno-Style Harbor Tavern / Resource Warehouse with Warm Glowing Windows
  const houseGroup = new THREE.Group();
  houseGroup.position.set(-r * 0.16, 3.65, r * 0.16);
  houseGroup.rotation.y = state.seed;

  const plasterMat = new THREE.MeshStandardMaterial({ color: '#e8dcc4', roughness: 0.85 });
  const roofMat = new THREE.MeshStandardMaterial({ color: '#9f3b26', roughness: 0.78 });
  const windowMat = new THREE.MeshStandardMaterial({
    color: '#ffcf6e',
    emissive: '#ff9524',
    emissiveIntensity: 0.6,
  });

  const houseBody = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.45, 1.65), plasterMat);
  houseBody.position.y = 0.72;
  houseBody.castShadow = true;
  houseGroup.add(houseBody);

  const roof = new THREE.Mesh(new THREE.ConeGeometry(1.75, 1.15, 4), roofMat);
  roof.rotation.y = Math.PI / 4;
  roof.position.y = 1.98;
  roof.castShadow = true;
  houseGroup.add(roof);

  const win1 = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.42, 0.08), windowMat);
  win1.position.set(0.45, 0.82, 0.84);
  const win2 = win1.clone();
  win2.position.set(-0.45, 0.82, 0.84);
  houseGroup.add(win1, win2);
  root.add(houseGroup);

  // Harbor Torch & Warm Light
  const torchLight = new THREE.PointLight('#ff8f1f', 0, 24, 1.5);
  torchLight.position.set(r * 0.65, 3.2, 0);
  root.add(torchLight);

  // 4. Ikariam-Style Fortification 1: Crenellated Masonry Stone Sea Wall (חומת אבן)
  const wallGroup = new THREE.Group();
  const stoneMat = new THREE.MeshStandardMaterial({
    map: tex.stone.map,
    bumpMap: tex.stone.bumpMap,
    bumpScale: 0.12,
    roughness: 0.85,
  });
  const segmentCount = 12;
  for (let s = 0; s < segmentCount; s++) {
    const ang = (s / segmentCount) * Math.PI * 2;
    const segGroup = new THREE.Group();
    segGroup.position.set(Math.cos(ang) * (r * 0.84), 0.75, Math.sin(ang) * (r * 0.84));
    segGroup.rotation.y = -ang + Math.PI / 2;

    const wallBlock = new THREE.Mesh(new THREE.BoxGeometry(2.7, 2.0, 0.82), stoneMat);
    wallBlock.position.y = 0.9;
    wallBlock.castShadow = true;
    wallBlock.receiveShadow = true;
    segGroup.add(wallBlock);

    // Battlement merlons along top
    for (let m = -1; m <= 1; m++) {
      const merlon = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.42, 0.88), stoneMat);
      merlon.position.set(m * 0.88, 2.05, 0);
      segGroup.add(merlon);
    }

    // Corner cylindrical bastion every 3rd segment
    if (s % 3 === 0) {
      const bastion = new THREE.Mesh(new THREE.CylinderGeometry(0.78, 0.92, 2.5, 10), stoneMat);
      bastion.position.set(1.35, 1.15, 0);
      bastion.castShadow = true;
      segGroup.add(bastion);
    }

    wallGroup.add(segGroup);
  }
  wallGroup.visible = state.upgrades.wallLevel > 0;
  root.add(wallGroup);

  // 5. Ikariam-Style Fortification 2: Coastal Cannon Bastion Tower (מגדל תותחים)
  const towerGroup = new THREE.Group();
  towerGroup.position.set(r * 0.22, 3.6, -r * 0.2);

  const towerBase = new THREE.Mesh(new THREE.CylinderGeometry(1.22, 1.68, 4.2, 12), stoneMat);
  towerBase.position.y = 2.0;
  towerBase.castShadow = true;
  towerGroup.add(towerBase);

  const parapet = new THREE.Mesh(new THREE.CylinderGeometry(1.52, 1.35, 0.65, 12), stoneMat);
  parapet.position.y = 4.2;
  towerGroup.add(parapet);

  const towerTurret = new THREE.Group();
  towerTurret.position.y = 4.65;
  const turretCap = new THREE.Mesh(
    new THREE.SphereGeometry(1.15, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: '#334155', metalness: 0.45, roughness: 0.55 })
  );
  const turretBarrel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.28, 2.6, 10),
    new THREE.MeshStandardMaterial({ color: '#181e26', metalness: 0.82, roughness: 0.28 })
  );
  turretBarrel.rotation.x = Math.PI / 2;
  turretBarrel.position.set(0, 0.35, 1.25);
  towerTurret.add(turretCap, turretBarrel);
  towerGroup.add(towerTurret);
  towerGroup.visible = state.upgrades.towerLevel > 0;
  root.add(towerGroup);

  // 6. Ikariam-Style Fortification 3: Upgraded Harbor Pier, Crane & Waterwheel (נמל ומנסרה)
  const portGroup = new THREE.Group();
  portGroup.position.set(r * 0.82, 0.45, 0);

  const pierMat = new THREE.MeshStandardMaterial({
    map: tex.wood.map,
    bumpMap: tex.wood.bumpMap,
    bumpScale: 0.08,
    roughness: 0.82,
  });
  const pierDeck = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.28, 2.2), pierMat);
  pierDeck.position.set(2.4, 0.5, 0);
  pierDeck.castShadow = true;
  portGroup.add(pierDeck);

  // Wooden pier pilings down into the water
  for (let px = 0.6; px <= 5.0; px += 1.45) {
    for (const pz of [-0.95, 0.95]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 2.1, 7), pierMat);
      post.position.set(px, -0.25, pz);
      portGroup.add(post);
    }
  }

  // Moored wooden dinghy
  const dinghy = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.45, 2.3), pierMat);
  dinghy.position.set(3.4, -0.1, 2.0);
  portGroup.add(dinghy);

  // Spinning wooden sawmill waterwheel
  const waterwheel = new THREE.Mesh(
    new THREE.TorusGeometry(1.2, 0.18, 6, 14),
    pierMat
  );
  waterwheel.position.set(0.35, 1.25, -1.35);
  portGroup.add(waterwheel);
  portGroup.visible = state.upgrades.portLevel > 0;
  root.add(portGroup);

  // 7. Naval Blockade Buoys (מצור ימי)
  const blockadeGroup = new THREE.Group();
  const buoyMat = new THREE.MeshStandardMaterial({
    color: '#ef4444',
    emissive: '#991b1b',
    emissiveIntensity: 0.6,
    roughness: 0.4,
  });
  for (let b = 0; b < 10; b++) {
    const ang = (b / 10) * Math.PI * 2;
    const buoy = new THREE.Mesh(new THREE.ConeGeometry(0.45, 1.35, 7), buoyMat);
    buoy.position.set(Math.cos(ang) * (r + 5.2), 0.35, Math.sin(ang) * (r + 5.2));
    blockadeGroup.add(buoy);
  }
  blockadeGroup.visible = Boolean(state.blockadedBy);
  root.add(blockadeGroup);

  scene.add(root);

  return {
    id: state.id,
    root,
    wallGroup,
    towerGroup,
    towerTurret,
    portGroup,
    waterwheel,
    blockadeGroup,
    torchLight,
    palmCrowns,
    lastWallLevel: state.upgrades.wallLevel,
    lastTowerLevel: state.upgrades.towerLevel,
    lastPortLevel: state.upgrades.portLevel,
    towerCooldown: 0,
    update(s, dt, elapsed, duskFactor, nearestHostilePos, onTowerFire, onBuildBurst) {
      root.position.set(s.x, 0, s.z);
      for (let i = 0; i < palmCrowns.length; i++) {
        palmCrowns[i].rotation.z = Math.sin(elapsed * 1.9 + i + s.seed) * 0.09;
      }

      if (s.beaconTimer > 0) {
        torchLight.color.setHex(0xffd54f);
        torchLight.intensity = 5.5 + Math.sin(elapsed * 14) * 3.0;
        windowMat.emissiveIntensity = 3.2;
      } else {
        torchLight.color.setHex(0xffb454);
        torchLight.intensity = 0.4 + duskFactor * 5.2;
        windowMat.emissiveIntensity = 0.4 + duskFactor * 2.4;
      }

      if (s.upgrades.wallLevel !== this.lastWallLevel) {
        this.lastWallLevel = s.upgrades.wallLevel;
        wallGroup.visible = s.upgrades.wallLevel > 0;
        wallGroup.scale.y = s.upgrades.wallLevel === 2 ? 1.32 : 1.0;
        if (s.upgrades.wallLevel > 0 && onBuildBurst) {
          onBuildBurst(new THREE.Vector3(s.x, 2.2, s.z));
        }
      }
      if (s.upgrades.towerLevel !== this.lastTowerLevel) {
        this.lastTowerLevel = s.upgrades.towerLevel;
        towerGroup.visible = s.upgrades.towerLevel > 0;
        towerGroup.scale.setScalar(s.upgrades.towerLevel === 2 ? 1.2 : 1.0);
        if (s.upgrades.towerLevel > 0 && onBuildBurst) {
          onBuildBurst(new THREE.Vector3(s.x + r * 0.22, 6.0, s.z - r * 0.2));
        }
      }
      if (s.upgrades.portLevel !== this.lastPortLevel) {
        this.lastPortLevel = s.upgrades.portLevel;
        portGroup.visible = s.upgrades.portLevel > 0;
        portGroup.scale.setScalar(s.upgrades.portLevel === 2 ? 1.18 : 1.0);
        if (s.upgrades.portLevel > 0 && onBuildBurst) {
          onBuildBurst(new THREE.Vector3(s.x + r * 0.9, 1.5, s.z));
        }
      }

      if (portGroup.visible) {
        waterwheel.rotation.z -= dt * 2.4;
      }

      blockadeGroup.visible = Boolean(s.blockadedBy);
      if (blockadeGroup.visible) {
        blockadeGroup.rotation.y += dt * 0.16;
        blockadeGroup.position.y = Math.sin(elapsed * 3.0) * 0.22;
      }

      if (towerGroup.visible && nearestHostilePos) {
        const towerWorldPos = new THREE.Vector3();
        towerTurret.getWorldPosition(towerWorldPos);
        const dx = nearestHostilePos.x - towerWorldPos.x;
        const dz = nearestHostilePos.z - towerWorldPos.z;
        const dist = Math.hypot(dx, dz);
        const targetYaw = Math.atan2(dx, dz);

        let diff = targetYaw - towerTurret.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        towerTurret.rotation.y += diff * Math.min(1, dt * 5);

        this.towerCooldown -= dt;
        if (dist < 44 && this.towerCooldown <= 0 && onTowerFire) {
          this.towerCooldown = s.upgrades.towerLevel >= 2 ? 2.2 : 3.4;
          onTowerFire(towerWorldPos, nearestHostilePos.clone());
        }
      }
    },
  };
}
