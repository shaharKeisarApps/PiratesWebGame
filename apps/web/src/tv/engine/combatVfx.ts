import * as THREE from 'three/webgpu';
import { KrakenState, LootCrateState } from '@corsairs/shared';
import { getWaveHeightAt } from './oceanShader';

interface Cannonball {
  mesh: THREE.Mesh;
  start: THREE.Vector3;
  end: THREE.Vector3;
  progress: number;
  duration: number;
  arcHeight: number;
  willHit: boolean;
  onImpact: (pos: THREE.Vector3, hit: boolean) => void;
}

interface BurstParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  gravity: number;
  growSpeed: number;
}

export interface CombatVfxManager {
  fireVolley: (
    from: THREE.Vector3,
    to: THREE.Vector3,
    count: number,
    hitRatio: number,
    onImpact: (pos: THREE.Vector3, hit: boolean) => void
  ) => void;
  spawnExplosion: (pos: THREE.Vector3) => void;
  spawnWaterGeyser: (pos: THREE.Vector3) => void;
  spawnDustBurst: (pos: THREE.Vector3) => void;
  spawnFireworkBurst: (pos: THREE.Vector3, colorHex: string) => void;
  syncLootCrates: (crates: LootCrateState[], elapsed: number) => void;
  syncKraken: (kraken: KrakenState | null, elapsed: number) => void;
  update: (dt: number, elapsed: number) => void;
}

export function createCombatVfx(scene: THREE.Scene): CombatVfxManager {
  const cannonballs: Cannonball[] = [];
  const particles: BurstParticle[] = [];
  const crateMeshes = new Map<string, THREE.Group>();

  const ballGeo = new THREE.SphereGeometry(0.32, 8, 8);
  const ballMat = new THREE.MeshStandardMaterial({ color: '#111827', metalness: 0.8, roughness: 0.3 });

  const puffGeo = new THREE.SphereGeometry(0.42, 10, 8);
  const fireMat = new THREE.MeshBasicMaterial({ color: '#ff6b1a', transparent: true, opacity: 0.95 });
  const smokeMat = new THREE.MeshStandardMaterial({ color: '#cbd5e1', transparent: true, opacity: 0.8, roughness: 1 });
  const waterMat = new THREE.MeshBasicMaterial({ color: '#e0f7fa', transparent: true, opacity: 0.85 });
  const dustMat = new THREE.MeshStandardMaterial({ color: '#e2c799', transparent: true, opacity: 0.85, roughness: 1 });

  const flashLights: { light: THREE.PointLight; life: number }[] = [];

  // 3D Animated Kraken Tentacles Assembly (for 'קראקן רעב' Advanced Chaos Card!)
  const krakenGroup = new THREE.Group();
  krakenGroup.visible = false;
  const tentacleMat = new THREE.MeshStandardMaterial({
    color: '#3b0764',
    roughness: 0.45,
    metalness: 0.15,
    emissive: '#581c87',
    emissiveIntensity: 0.35,
  });
  const suckerMat = new THREE.MeshBasicMaterial({ color: '#f0abfc' });
  const krakenTentacles: { group: THREE.Group; segs: THREE.Mesh[]; baseAngle: number }[] = [];

  for (let t = 0; t < 6; t++) {
    const tGroup = new THREE.Group();
    const ang = (t / 6) * Math.PI * 2;
    tGroup.position.set(Math.cos(ang) * 5.2, 0, Math.sin(ang) * 5.2);
    tGroup.rotation.y = -ang;
    const segs: THREE.Mesh[] = [];
    for (let s = 0; s < 6; s++) {
      const rBot = 0.82 - s * 0.11;
      const rTop = Math.max(0.14, rBot - 0.1);
      const seg = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, 2.1, 8), tentacleMat);
      seg.position.y = s * 1.85;
      seg.castShadow = true;
      const sucker = new THREE.Mesh(new THREE.SphereGeometry(rTop * 0.45, 6, 6), suckerMat);
      sucker.position.set(-rBot * 0.85, 0, 0);
      seg.add(sucker);
      tGroup.add(seg);
      segs.push(seg);
    }
    krakenGroup.add(tGroup);
    krakenTentacles.push({ group: tGroup, segs, baseAngle: ang });
  }
  const krakenVortex = new THREE.Mesh(
    new THREE.RingGeometry(2.5, 9.5, 24),
    new THREE.MeshBasicMaterial({
      color: '#d946ef',
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  krakenVortex.rotation.x = -Math.PI / 2;
  krakenVortex.position.y = 0.25;
  krakenGroup.add(krakenVortex);
  scene.add(krakenGroup);

  function spawnMuzzleFlash(pos: THREE.Vector3) {
    const light = new THREE.PointLight('#ffaa33', 7.5, 16, 1.8);
    light.position.copy(pos).add(new THREE.Vector3(0, 1.2, 0));
    scene.add(light);
    flashLights.push({ light, life: 0.14 });

    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(puffGeo, smokeMat.clone());
      m.position.copy(pos);
      scene.add(m);
      particles.push({
        mesh: m,
        vel: new THREE.Vector3((Math.random() - 0.5) * 3, 1.5 + Math.random() * 2, (Math.random() - 0.5) * 3),
        life: 0,
        maxLife: 0.7,
        gravity: -0.5,
        growSpeed: 2.2,
      });
    }
  }

  return {
    fireVolley(from, to, count, hitRatio, onImpact) {
      spawnMuzzleFlash(from);
      for (let i = 0; i < count; i++) {
        const willHit = Math.random() < hitRatio;
        const spread = willHit ? 1.4 : 6.2;
        const targetPos = to.clone().add(
          new THREE.Vector3(
            (Math.random() - 0.5) * spread * 2,
            willHit ? 0.9 : 0,
            (Math.random() - 0.5) * spread * 2
          )
        );
        const startPos = from.clone().add(
          new THREE.Vector3((Math.random() - 0.5) * 1.4, 1.2, (Math.random() - 0.5) * 1.4)
        );
        const mesh = new THREE.Mesh(ballGeo, ballMat);
        mesh.position.copy(startPos);
        scene.add(mesh);

        const dist = startPos.distanceTo(targetPos);
        cannonballs.push({
          mesh,
          start: startPos,
          end: targetPos,
          progress: -i * 0.08,
          duration: Math.max(0.42, dist / 38),
          arcHeight: 3.5 + dist * 0.14,
          willHit,
          onImpact,
        });
      }
    },

    spawnExplosion(pos) {
      const light = new THREE.PointLight('#ff5500', 9.5, 20, 1.5);
      light.position.copy(pos).add(new THREE.Vector3(0, 1.5, 0));
      scene.add(light);
      flashLights.push({ light, life: 0.24 });

      for (let i = 0; i < 12; i++) {
        const isFire = i < 7;
        const m = new THREE.Mesh(puffGeo, (isFire ? fireMat : smokeMat).clone());
        m.position.copy(pos);
        scene.add(m);
        particles.push({
          mesh: m,
          vel: new THREE.Vector3(
            (Math.random() - 0.5) * 11,
            3.5 + Math.random() * 8,
            (Math.random() - 0.5) * 11
          ),
          life: 0,
          maxLife: isFire ? 0.55 : 1.05,
          gravity: 9.8,
          growSpeed: isFire ? 2.5 : 3.0,
        });
      }
    },

    spawnWaterGeyser(pos) {
      for (let i = 0; i < 10; i++) {
        const m = new THREE.Mesh(puffGeo, waterMat.clone());
        m.position.set(pos.x, 0.2, pos.z);
        m.scale.setScalar(0.7);
        scene.add(m);
        particles.push({
          mesh: m,
          vel: new THREE.Vector3(
            (Math.random() - 0.5) * 3.5,
            8 + Math.random() * 6.5,
            (Math.random() - 0.5) * 3.5
          ),
          life: 0,
          maxLife: 0.85,
          gravity: 19,
          growSpeed: 1.6,
        });
      }
    },

    spawnDustBurst(pos) {
      for (let i = 0; i < 14; i++) {
        const m = new THREE.Mesh(puffGeo, dustMat.clone());
        m.position.copy(pos).add(new THREE.Vector3((Math.random() - 0.5) * 4, 0.5, (Math.random() - 0.5) * 4));
        scene.add(m);
        particles.push({
          mesh: m,
          vel: new THREE.Vector3((Math.random() - 0.5) * 6, 2 + Math.random() * 4, (Math.random() - 0.5) * 6),
          life: 0,
          maxLife: 1.1,
          gravity: 1.5,
          growSpeed: 3.4,
        });
      }
    },

    spawnFireworkBurst(pos, colorHex) {
      const matBase = new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 1 });
      for (let i = 0; i < 18; i++) {
        const m = new THREE.Mesh(puffGeo, matBase.clone());
        m.position.copy(pos);
        m.scale.setScalar(0.55);
        scene.add(m);
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        const spd = 8 + Math.random() * 12;
        particles.push({
          mesh: m,
          vel: new THREE.Vector3(
            Math.sin(phi) * Math.cos(theta) * spd,
            Math.cos(phi) * spd + 3,
            Math.sin(phi) * Math.sin(theta) * spd
          ),
          life: 0,
          maxLife: 1.35,
          gravity: 6.5,
          growSpeed: 0.5,
        });
      }
    },

    syncLootCrates(crates, elapsed) {
      const activeIds = new Set(crates.map((c) => c.id));
      for (const [id, mesh] of crateMeshes.entries()) {
        if (!activeIds.has(id)) {
          scene.remove(mesh);
          crateMeshes.delete(id);
        }
      }
      for (const c of crates) {
        let group = crateMeshes.get(c.id);
        if (!group) {
          group = new THREE.Group();
          const box = new THREE.Mesh(
            new THREE.BoxGeometry(1.5, 1.15, 1.5),
            new THREE.MeshStandardMaterial({ color: '#9c6633', roughness: 0.78 })
          );
          const band = new THREE.Mesh(
            new THREE.BoxGeometry(1.58, 0.24, 1.58),
            new THREE.MeshStandardMaterial({
              color: '#fbbf24',
              metalness: 0.8,
              roughness: 0.2,
              emissive: '#92400e',
              emissiveIntensity: 0.45,
            })
          );
          group.add(box, band);
          scene.add(group);
          crateMeshes.set(c.id, group);
        }
        const waveY = getWaveHeightAt(c.x, c.z, elapsed);
        group.position.set(c.x, waveY + 0.35, c.z);
        group.rotation.y = elapsed * 0.75 + c.x;
        group.rotation.z = Math.sin(elapsed * 2.5 + c.z) * 0.16;
      }
    },

    syncKraken(kraken, elapsed) {
      if (!kraken || !kraken.active) {
        krakenGroup.visible = false;
        return;
      }
      krakenGroup.visible = true;
      const lifeRatio = Math.min(1, kraken.timer / Math.max(0.1, kraken.maxDuration));
      const emerge = Math.sin(lifeRatio * Math.PI);
      krakenGroup.position.set(kraken.x, -4.5 + emerge * 5.2, kraken.z);
      krakenVortex.rotation.z = elapsed * 2.2;

      for (let i = 0; i < krakenTentacles.length; i++) {
        const kt = krakenTentacles[i];
        let accX = 0;
        for (let s = 0; s < kt.segs.length; s++) {
          const seg = kt.segs[s];
          const curl = Math.sin(elapsed * 4.5 + i * 1.1 + s * 0.55) * 0.32 * (s / 5);
          seg.rotation.z = curl + 0.12 * s;
          accX -= Math.sin(seg.rotation.z) * 1.2;
          seg.position.x = accX;
        }
      }
    },

    update(dt, _elapsed) {
      for (let i = cannonballs.length - 1; i >= 0; i--) {
        const b = cannonballs[i];
        b.progress += dt / b.duration;
        if (b.progress < 0) {
          b.mesh.visible = false;
          continue;
        }
        b.mesh.visible = true;
        if (b.progress >= 1) {
          scene.remove(b.mesh);
          if (b.willHit) {
            this.spawnExplosion(b.end);
          } else {
            this.spawnWaterGeyser(b.end);
          }
          b.onImpact(b.end, b.willHit);
          cannonballs.splice(i, 1);
          continue;
        }
        const t = b.progress;
        b.mesh.position.lerpVectors(b.start, b.end, t);
        b.mesh.position.y += Math.sin(t * Math.PI) * b.arcHeight;
      }

      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.life += dt;
        if (p.life >= p.maxLife) {
          scene.remove(p.mesh);
          (p.mesh.material as THREE.Material).dispose();
          particles.splice(i, 1);
          continue;
        }
        const t = p.life / p.maxLife;
        p.vel.y -= p.gravity * dt;
        p.mesh.position.addScaledVector(p.vel, dt);
        p.mesh.scale.setScalar(0.6 + t * p.growSpeed);
        (p.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.9;
      }

      for (let i = flashLights.length - 1; i >= 0; i--) {
        const fl = flashLights[i];
        fl.life -= dt;
        if (fl.life <= 0) {
          scene.remove(fl.light);
          flashLights.splice(i, 1);
        } else {
          fl.light.intensity *= 0.88;
        }
      }
    },
  };
}
