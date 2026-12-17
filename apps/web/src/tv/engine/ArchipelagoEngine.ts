import * as THREE from 'three/webgpu';
import { pass } from 'three/tsl';
import { bloom } from 'three/examples/jsm/tsl/display/BloomNode.js';
import {
  CombatEffectEvent,
  FACTION_COLORS,
  FloatingTextEvent,
  HE_STRINGS,
  ISLAND_NAMES_HE,
  IslandState,
  KrakenState,
  LootCrateState,
  ResourceType,
  RoomSnapshot,
  ShipState,
} from '@corsairs/shared';
import { createInfiniteOceanGeometry, createOceanMaterialTSL, OceanMaterialHandle } from './oceanShader';
import { createAtmosphere } from './atmosphere';
import { createShip3D, Ship3DEntity } from './shipBuilder';
import { createIsland3D, Island3DEntity } from './islandBuilder';
import { createCombatVfx } from './combatVfx';

export type CameraMode = 'overview' | 'ship_closeup';

export interface EngineCallbacks {
  onFloatingText: (evt: FloatingTextEvent & { screenX: number; screenY: number }) => void;
  onStatsUpdate?: (stats: { fps: number; duskFactor: number; windDeg: number; backend: string }) => void;
}

export class ArchipelagoEngine {
  private renderer: THREE.WebGPURenderer;
  private renderPipeline: THREE.RenderPipeline | null = null;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private oceanHandle: OceanMaterialHandle;
  private oceanMesh: THREE.Mesh;
  private atmosphere: ReturnType<typeof createAtmosphere>;
  private vfx: ReturnType<typeof createCombatVfx>;

  private ships = new Map<string, Ship3DEntity>();
  private islands = new Map<string, Island3DEntity>();
  private shipStates: ShipState[] = [];
  private islandStates: IslandState[] = [];
  private lootCrates: LootCrateState[] = [];
  private krakenState: KrakenState = { active: false, x: 0, z: 0, timer: 0, maxDuration: 8 };

  private liveSnapshotMode = false;
  private timeScale = 1.0;
  private bulletFocus: THREE.Vector3 | null = null;
  private victoryMode = false;
  private fireworkTimer = 0;

  private windAngle = 0.42;
  private duskFactor = 0.12;
  private autoDuskCycle = false;
  private hitstopFrames = 0;
  private shakeIntensity = 0;

  private cameraMode: CameraMode = 'overview';
  private focusShipIndex = 0;
  private cameraOrbitAngle = 0.35;
  private cameraPitch = 0.52;
  private cameraZoom = 1.0;
  private isDragging = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private smoothCamPos = new THREE.Vector3(0, 62, 92);
  private smoothLookAt = new THREE.Vector3(0, 2, 0);

  private elapsed = 0;
  private lastTime = performance.now();
  private fpsFrames = 0;
  private fpsTimer = 0;
  private currentFps = 60;
  private battleCooldown = 3.2;
  private backendName = 'WebGPU';
  private disposed = false;

  private callbacks: EngineCallbacks;
  private container: HTMLElement;

  constructor(container: HTMLElement, callbacks: EngineCallbacks, startInLiveMode = false) {
    this.container = container;
    this.callbacks = callbacks;
    this.liveSnapshotMode = startInLiveMode;

    this.renderer = new THREE.WebGPURenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(
      44,
      container.clientWidth / container.clientHeight,
      0.5,
      1400
    );
    this.camera.position.copy(this.smoothCamPos);
    this.camera.lookAt(this.smoothLookAt);

    if (!startInLiveMode) {
      this.initSandboxWorld();
    }

    this.oceanHandle = createOceanMaterialTSL(
      this.islandStates.map((i) => ({ x: i.x, z: i.z, radius: i.radius }))
    );
    this.oceanMesh = new THREE.Mesh(createInfiniteOceanGeometry(), this.oceanHandle.material);
    this.oceanMesh.frustumCulled = false;
    this.scene.add(this.oceanMesh);

    this.atmosphere = createAtmosphere(this.scene);
    this.vfx = createCombatVfx(this.scene);

    for (const isl of this.islandStates) {
      this.islands.set(isl.id, createIsland3D(isl, this.scene));
    }
    for (const shp of this.shipStates) {
      this.ships.set(shp.id, createShip3D(shp, this.scene));
    }

    this.bindPointerControls();
    window.addEventListener('resize', this.handleResize);
    void this.initRendererAndStart();
  }

  private async initRendererAndStart() {
    try {
      await this.renderer.init();
      if (this.disposed) return;

      const isWebGPU = Boolean((this.renderer.backend as { isWebGPUBackend?: boolean })?.isWebGPUBackend);
      this.backendName = isWebGPU ? 'WebGPU' : 'WebGL2 (TSL)';

      // Use Three.js r187 RenderPipeline + TSL Bloom on hardware WebGPU; direct ACES render on WebGL2 fallback for 60fps
      if (isWebGPU) {
        try {
          const pipeline = new THREE.RenderPipeline(this.renderer);
          const scenePass = pass(this.scene, this.camera);
          const scenePassColor = scenePass.getTextureNode('output');
          const bloomPass = bloom(scenePassColor, 0.28, 0.36, 0.92);
          pipeline.outputNode = scenePassColor.add(bloomPass);
          this.renderPipeline = pipeline;
        } catch {
          this.renderPipeline = null;
        }
      }

      this.lastTime = performance.now();
      this.renderer.setAnimationLoop(this.frame);
    } catch (err) {
      console.error('WebGPURenderer init error:', err);
    }
  }

  /**
   * Authoritative 20Hz Server Snapshot Sync (interpolated cleanly at 60fps!)
   */
  public applySnapshot(snapshot: RoomSnapshot) {
    this.liveSnapshotMode = true;
    this.timeScale = snapshot.timeScale;
    this.windAngle = snapshot.wind.angle;
    this.duskFactor = snapshot.duskFactor;
    this.victoryMode = snapshot.phase === 'VICTORY';
    this.krakenState = snapshot.kraken;
    this.lootCrates = snapshot.lootCrates;

    if (snapshot.phase === 'INTERRUPT_BULLET_TIME' && snapshot.interrupt) {
      this.bulletFocus = new THREE.Vector3(snapshot.interrupt.focusX, 2.0, snapshot.interrupt.focusZ);
    } else {
      this.bulletFocus = null;
    }

    // Reconcile Islands
    const nextIslIds = new Set(snapshot.islands.map((i) => i.id));
    for (const [id, ent] of this.islands.entries()) {
      if (!nextIslIds.has(id)) {
        this.scene.remove(ent.root);
        this.islands.delete(id);
      }
    }
    let islandsChanged = false;
    for (const isl of snapshot.islands) {
      if (!this.islands.has(isl.id)) {
        this.islands.set(isl.id, createIsland3D(isl, this.scene));
        islandsChanged = true;
      }
    }
    this.islandStates = snapshot.islands;
    if (islandsChanged) {
      this.oceanHandle.updateIslands(snapshot.islands.map((i) => ({ x: i.x, z: i.z, radius: i.radius })));
    }

    // Reconcile Ships
    const nextShipIds = new Set(snapshot.ships.map((s) => s.id));
    for (const [id, ent] of this.ships.entries()) {
      if (!nextShipIds.has(id)) {
        ent.dispose();
        this.ships.delete(id);
      }
    }
    for (const shp of snapshot.ships) {
      if (!this.ships.has(shp.id)) {
        this.ships.set(shp.id, createShip3D(shp, this.scene));
      }
    }
    this.shipStates = snapshot.ships;
  }

  /**
   * Triggers authoritative 3D VFX, Hitstop, Recoil, Shake & Floating Hebrew Text from server events
   */
  public triggerVfxEvent(evt: CombatEffectEvent) {
    const from = new THREE.Vector3(evt.fromX, evt.fromY, evt.fromZ);
    const to = new THREE.Vector3(evt.toX, evt.toY, evt.toZ);

    if (evt.kind === 'broadside' || evt.kind === 'tower_shot') {
      if (evt.shipId && evt.side) {
        this.ships.get(evt.shipId)?.triggerRecoil(-evt.side);
      }
      this.vfx.fireVolley(from, to, evt.count ?? 3, evt.hit ? 0.85 : 0.0, (pos, hit) => {
        if (hit && evt.damage) {
          this.hitstopFrames = evt.isCrit ? 3 : 2;
          this.shakeIntensity = Math.max(this.shakeIntensity, evt.isCrit ? 1.1 : 0.55);
          this.emitFloatingText(
            pos.x,
            pos.y + 3.0,
            pos.z,
            evt.labelHe ?? (evt.isCrit ? HE_STRINGS.COMBAT_CRIT(evt.damage) : HE_STRINGS.COMBAT_HIT(evt.damage)),
            evt.color ?? (evt.isCrit ? '#fbbf24' : '#ff5252'),
            evt.isCrit
          );
        }
      });
    } else if (evt.kind === 'explosion') {
      this.vfx.spawnExplosion(to);
      this.hitstopFrames = evt.isCrit ? 3 : 2;
      this.shakeIntensity = Math.max(this.shakeIntensity, evt.isCrit ? 1.15 : 0.65);
      if (evt.labelHe) {
        this.emitFloatingText(to.x, to.y + 3.2, to.z, evt.labelHe, evt.color ?? '#fbbf24', evt.isCrit);
      }
    } else if (evt.kind === 'build_dust') {
      this.vfx.spawnDustBurst(to);
      this.shakeIntensity = Math.max(this.shakeIntensity, 0.3);
      if (evt.labelHe) {
        this.emitFloatingText(to.x, to.y + 4.5, to.z, evt.labelHe, evt.color ?? '#34d399', true);
      }
    } else if (evt.kind === 'kraken_erupt') {
      this.vfx.spawnWaterGeyser(to);
      this.shakeIntensity = Math.max(this.shakeIntensity, 1.35);
      this.emitFloatingText(to.x, 7.0, to.z, evt.labelHe ?? HE_STRINGS.KRAKEN_AWAKENS, '#e879f9', true);
    } else if (evt.kind === 'sunk' || evt.kind === 'loot') {
      if (evt.labelHe) {
        this.emitFloatingText(to.x, 4.5, to.z, evt.labelHe, evt.color ?? '#fbbf24', true);
      }
    }
  }

  private bindPointerControls() {
    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    el.addEventListener('wheel', this.onWheel, { passive: true });
  }

  private onPointerDown = (e: PointerEvent) => {
    this.isDragging = true;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
  };

  private onPointerMove = (e: PointerEvent) => {
    if (!this.isDragging) return;
    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.cameraOrbitAngle -= dx * 0.0065;
    this.cameraPitch = THREE.MathUtils.clamp(this.cameraPitch + dy * 0.005, 0.16, 1.12);
  };

  private onPointerUp = () => {
    this.isDragging = false;
  };

  private onWheel = (e: WheelEvent) => {
    this.cameraZoom = THREE.MathUtils.clamp(this.cameraZoom + e.deltaY * 0.0008, 0.45, 1.55);
  };

  private initSandboxWorld() {
    const resourceOrder: ResourceType[] = ['gold', 'wood', 'iron', 'rum', 'wood', 'gold'];
    const coords = [
      { x: 0, z: 0, r: 11.2 },
      { x: -48, z: -28, r: 9.0 },
      { x: 48, z: -24, r: 9.2 },
      { x: -42, z: 36, r: 8.6 },
      { x: 44, z: 34, r: 9.0 },
      { x: 2, z: -56, r: 8.2 },
    ];

    this.islandStates = coords.map((c, idx) => ({
      id: `isl-${idx}`,
      name: ISLAND_NAMES_HE[idx] ?? `אי ${idx + 1}`,
      x: c.x,
      z: c.z,
      radius: c.r,
      resourceType: resourceOrder[idx % resourceOrder.length],
      diceToken: [6, 4, 8, 5, 9, 10][idx % 6],
      powerId: (['sea_customs', 'cheap_cannon', 'swift_wind', 'free_shipyard', 'storm_shield', 'mystery_card'] as const)[idx % 6],
      beaconTimer: 0,
      ownerId: idx === 1 ? 'ship-0' : idx === 2 ? 'ship-1' : null,
      ownerName: null,
      ownerColor: idx === 1 ? FACTION_COLORS[0].primary : idx === 2 ? FACTION_COLORS[1].primary : null,
      captureProgress: 0,
      capturingPlayerId: null,
      wallHp: idx === 1 ? 100 : 0,
      maxWallHp: 100,
      blockadedBy: idx === 4 ? 'ship-2' : null,
      blockadeColor: idx === 4 ? FACTION_COLORS[2].primary : null,
      blockadeProgress: 0,
      upgrades: {
        wallLevel: idx === 1 ? 1 : 0,
        towerLevel: idx === 2 ? 1 : 0,
        portLevel: idx === 0 ? 1 : 0,
      },
      seed: idx * 1.7 + 0.5,
    }));

    this.shipStates = [0, 1, 2, 3].map((i) => {
      const ang = (i / 4) * Math.PI * 2 + 0.4;
      const dist = 25 + (i % 2) * 10;
      return {
        id: `ship-${i}`,
        playerId: `ship-${i}`,
        name: FACTION_COLORS[i].name,
        factionColor: FACTION_COLORS[i].primary,
        accentColor: FACTION_COLORS[i].accent,
        x: Math.cos(ang) * dist,
        z: Math.sin(ang) * dist,
        yaw: ang + Math.PI / 2,
        speed: 8.8,
        hp: 100,
        maxHp: 100,
        sinking: false,
        sinkProgress: 0,
        respawnTimer: 0,
        invulnerableTimer: 0,
        downwindBoost: false,
        targetWaypoint: null,
        anchored: false,
        sprintTimer: 0,
        broadsideCooldown: 0,
        cursedTimer: 0,
        shieldTimer: 0,
        tailwindTimer: 0,
        stormHijackTimer: 0,
        wetGunpowderTimer: 0,
        rumBoostTimer: 0,
      };
    });
  }

  public setCameraMode(mode: CameraMode) {
    this.cameraMode = mode;
    if (mode === 'ship_closeup') {
      this.cameraPitch = 0.28;
      this.cameraZoom = 1.0;
    } else {
      this.cameraPitch = 0.56;
      this.cameraZoom = 1.0;
    }
  }

  public setCameraZoom(zoom: number) {
    this.cameraZoom = THREE.MathUtils.clamp(zoom, 0.45, 1.55);
  }

  public toggleDusk(manualDusk?: number) {
    if (typeof manualDusk === 'number') {
      this.autoDuskCycle = false;
      this.duskFactor = manualDusk;
    } else {
      this.autoDuskCycle = !this.autoDuskCycle;
    }
  }

  public upgradeRandomIsland(kind: 'wall' | 'tower' | 'port') {
    if (!this.islandStates.length) return;
    const isl = this.islandStates[Math.floor(Math.random() * this.islandStates.length)];
    if (kind === 'wall') {
      isl.upgrades.wallLevel = Math.min(2, isl.upgrades.wallLevel + 1);
      this.emitFloatingText(isl.x, 5.5, isl.z, HE_STRINGS.UPGRADE_WALL, '#cbd5e1', true);
    } else if (kind === 'tower') {
      isl.upgrades.towerLevel = Math.min(2, isl.upgrades.towerLevel + 1);
      this.emitFloatingText(isl.x, 7.5, isl.z, HE_STRINGS.UPGRADE_TOWER, '#fbbf24', true);
    } else {
      isl.upgrades.portLevel = Math.min(2, isl.upgrades.portLevel + 1);
      this.emitFloatingText(isl.x, 5.5, isl.z, HE_STRINGS.UPGRADE_PORT, '#34d399', true);
    }
    this.shakeIntensity = Math.max(this.shakeIntensity, 0.3);
  }

  public triggerBroadsideShowcase() {
    const attacker = this.shipStates[this.focusShipIndex] ?? this.shipStates.find((s) => !s.sinking);
    const target = this.shipStates.find((s) => !s.sinking && s.id !== attacker?.id);
    if (!attacker || !target || attacker.sinking) return;

    const toTargetX = target.x - attacker.x;
    const toTargetZ = target.z - attacker.z;
    const rightX = Math.cos(attacker.yaw);
    const rightZ = -Math.sin(attacker.yaw);
    const fireSide = toTargetX * rightX + toTargetZ * rightZ >= 0 ? 1 : -1;
    this.ships.get(attacker.id)?.triggerRecoil(-fireSide);

    const from = new THREE.Vector3(attacker.x + rightX * fireSide * 1.7, 1.5, attacker.z + rightZ * fireSide * 1.7);
    const to = new THREE.Vector3(target.x, 1.4, target.z);
    this.vfx.fireVolley(from, to, 4, 0.72, (pos, hit) => {
      if (hit) {
        const isCrit = Math.random() < 0.34;
        const dmg = isCrit ? 35 : 20;
        target.hp = Math.max(0, target.hp - dmg);
        this.ships.get(target.id)?.triggerRecoil(fireSide * 0.75);
        this.hitstopFrames = isCrit ? 3 : 2;
        this.shakeIntensity = Math.max(this.shakeIntensity, isCrit ? 0.95 : 0.55);
        this.emitFloatingText(
          pos.x,
          pos.y + 3.0,
          pos.z,
          isCrit ? HE_STRINGS.COMBAT_CRIT(dmg) : HE_STRINGS.COMBAT_HIT(dmg),
          isCrit ? '#fbbf24' : '#ff5252',
          isCrit
        );
      }
    });
  }

  private emitFloatingText(x: number, y: number, z: number, text: string, color: string, isCrit = false) {
    const v = new THREE.Vector3(x, y, z);
    v.project(this.camera);
    const canvas = this.renderer.domElement;
    const screenX = (v.x * 0.5 + 0.5) * canvas.clientWidth;
    const screenY = (-v.y * 0.5 + 0.5) * canvas.clientHeight;
    this.callbacks.onFloatingText({
      id: `${Date.now()}-${Math.random()}`,
      x,
      y,
      z,
      text,
      color,
      isCrit,
      screenX,
      screenY,
    });
  }

  private updateSandboxSimulation(dt: number) {
    this.windAngle += dt * 0.028;
    if (this.autoDuskCycle) {
      this.duskFactor = (Math.sin(this.elapsed * 0.1 - Math.PI / 2) + 1) * 0.48;
    }

    for (let i = 0; i < this.shipStates.length; i++) {
      const s = this.shipStates[i];
      const orbitRadius = 26 + (i % 2) * 14;
      const angularSpeed = (i % 2 === 0 ? 1 : -1) * (0.14 + i * 0.015);
      const targetAng = this.elapsed * angularSpeed + i * 1.55;
      const tx = Math.cos(targetAng) * orbitRadius + Math.sin(targetAng * 2) * 5.5;
      const tz = Math.sin(targetAng) * orbitRadius;

      const desiredYaw = Math.atan2(tx - s.x, tz - s.z);
      let diff = desiredYaw - s.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      s.yaw += THREE.MathUtils.clamp(diff * 1.8 * dt, -1.25 * dt, 1.25 * dt);

      const shipDirX = Math.sin(s.yaw);
      const shipDirZ = Math.cos(s.yaw);
      s.downwindBoost = shipDirX * Math.cos(this.windAngle) + shipDirZ * Math.sin(this.windAngle) > 0.55;
      s.speed = THREE.MathUtils.lerp(s.speed, s.downwindBoost ? 11.2 : 8.8, dt * 1.8);
      s.x += shipDirX * s.speed * dt;
      s.z += shipDirZ * s.speed * dt;
    }

    this.battleCooldown -= dt;
    if (this.battleCooldown <= 0) {
      this.battleCooldown = 4.2;
      this.triggerBroadsideShowcase();
    }
  }

  private frame = () => {
    if (this.disposed) return;

    const now = performance.now();
    const rawDt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;

    if (this.hitstopFrames > 0) {
      this.hitstopFrames--;
      this.renderFrame();
      return;
    }

    const simDt = rawDt * this.timeScale;
    this.elapsed += simDt;

    if (!this.liveSnapshotMode) {
      this.updateSandboxSimulation(simDt);
    }

    // Victory 3D Fireworks
    if (this.victoryMode) {
      this.fireworkTimer -= rawDt;
      if (this.fireworkTimer <= 0) {
        this.fireworkTimer = 0.55;
        const colors = ['#fbbf24', '#38bdf8', '#f43f5e', '#34d399', '#e879f9'];
        const col = colors[Math.floor(Math.random() * colors.length)];
        this.vfx.spawnFireworkBurst(
          new THREE.Vector3((Math.random() - 0.5) * 65, 22 + Math.random() * 18, (Math.random() - 0.5) * 65),
          col
        );
      }
    }

    // Update TSL Atmosphere & Infinite Ocean uniforms
    this.atmosphere.update(simDt, this.elapsed, this.windAngle, this.duskFactor);
    this.oceanHandle.uTime.value = this.elapsed;
    this.oceanHandle.uDuskFactor.value = this.duskFactor;
    this.oceanHandle.uSunDir.value.copy(this.atmosphere.sunDir);
    this.oceanHandle.uSunColor.value.copy(this.atmosphere.sunColor);
    this.oceanHandle.uSkyColor.value.copy(this.atmosphere.skyColor);
    this.oceanHandle.uHorizonColor.value.copy(this.atmosphere.horizonColor);

    // Center infinite radial ocean LOD mesh smoothly beneath camera focus
    this.oceanMesh.position.x = Math.round(this.smoothLookAt.x / 4) * 4;
    this.oceanMesh.position.z = Math.round(this.smoothLookAt.z / 4) * 4;

    // Update 3D Galleons
    for (const s of this.shipStates) {
      this.ships.get(s.id)?.update(s, simDt, this.elapsed, this.duskFactor, this.windAngle);
    }

    // Update 3D Islands
    for (const isl of this.islandStates) {
      let nearestPos: THREE.Vector3 | null = null;
      let minDist = Infinity;
      for (const shp of this.shipStates) {
        if (shp.sinking || shp.playerId === isl.ownerId) continue;
        const d = Math.hypot(shp.x - isl.x, shp.z - isl.z);
        if (d < minDist) {
          minDist = d;
          nearestPos = new THREE.Vector3(shp.x, 1.5, shp.z);
        }
      }
      this.islands.get(isl.id)?.update(
        isl,
        simDt,
        this.elapsed,
        this.duskFactor,
        nearestPos,
        this.liveSnapshotMode
          ? undefined
          : (from, to) => {
              this.vfx.fireVolley(from, to, 1, 0.72, (pos, hit) => {
                if (hit) {
                  this.shakeIntensity = Math.max(this.shakeIntensity, 0.42);
                  this.emitFloatingText(pos.x, pos.y + 2.5, pos.z, HE_STRINGS.COMBAT_HIT(18), '#fb923c');
                }
              });
            },
        (pos) => this.vfx.spawnDustBurst(pos)
      );
    }

    // Update VFX, Loot Crates & Kraken Tentacles
    this.vfx.syncLootCrates(this.lootCrates, this.elapsed);
    this.vfx.syncKraken(this.krakenState, this.elapsed);
    this.vfx.update(simDt, this.elapsed);

    // Cinematic Camera Controller (Bullet-Time slow drift vs Ship Close-Up vs Overview)
    if (!this.isDragging) {
      const orbitRate = this.bulletFocus
        ? 0.22
        : this.cameraMode === 'ship_closeup'
          ? 0.11
          : 0.032;
      this.cameraOrbitAngle += rawDt * orbitRate;
    }

    const targetLook = new THREE.Vector3(0, 2, 0);
    const desiredCamPos = new THREE.Vector3();

    if (this.bulletFocus) {
      targetLook.copy(this.bulletFocus);
      const dist = 42;
      desiredCamPos.set(
        targetLook.x + Math.sin(this.cameraOrbitAngle) * dist,
        24,
        targetLook.z + Math.cos(this.cameraOrbitAngle) * dist
      );
    } else if (this.cameraMode === 'ship_closeup' && this.shipStates.length > 0) {
      const focusShip = this.shipStates[this.focusShipIndex % this.shipStates.length];
      const shipEntity = focusShip ? this.ships.get(focusShip.id) : undefined;
      if (shipEntity) {
        targetLook.copy(shipEntity.root.position).add(new THREE.Vector3(0, 3.2, 0));
      }
      const dist = 22 * this.cameraZoom;
      const horiz = Math.cos(this.cameraPitch) * dist;
      const vert = Math.sin(this.cameraPitch) * dist + 2.5;
      desiredCamPos.set(
        targetLook.x + Math.sin(this.cameraOrbitAngle) * horiz,
        Math.max(4.0, vert),
        targetLook.z + Math.cos(this.cameraOrbitAngle) * horiz
      );
    } else {
      const dist = 112 * this.cameraZoom;
      const horiz = Math.cos(this.cameraPitch) * dist;
      const vert = Math.sin(this.cameraPitch) * dist;
      desiredCamPos.set(
        Math.sin(this.cameraOrbitAngle) * horiz,
        Math.max(18, vert),
        Math.cos(this.cameraOrbitAngle) * horiz
      );
    }

    this.smoothCamPos.lerp(desiredCamPos, Math.min(1, rawDt * 4.2));
    this.smoothLookAt.lerp(targetLook, Math.min(1, rawDt * 5.0));

    let shakeX = 0;
    let shakeY = 0;
    if (this.shakeIntensity > 0.01) {
      shakeX = (Math.random() - 0.5) * this.shakeIntensity * 2.0;
      shakeY = (Math.random() - 0.5) * this.shakeIntensity * 2.0;
      this.shakeIntensity *= 0.86;
    } else {
      this.shakeIntensity = 0;
    }

    this.camera.position.set(
      this.smoothCamPos.x + shakeX,
      this.smoothCamPos.y + shakeY,
      this.smoothCamPos.z
    );
    this.camera.lookAt(this.smoothLookAt);

    this.renderFrame();

    this.fpsFrames++;
    this.fpsTimer += rawDt;
    if (this.fpsTimer >= 0.5) {
      this.currentFps = Math.round(this.fpsFrames / this.fpsTimer);
      this.fpsFrames = 0;
      this.fpsTimer = 0;
      this.callbacks.onStatsUpdate?.({
        fps: this.currentFps,
        duskFactor: this.duskFactor,
        windDeg: Math.round(((this.windAngle * 180) / Math.PI) % 360),
        backend: this.backendName,
      });
    }
  };

  private renderFrame() {
    if (this.renderPipeline) {
      try {
        this.renderPipeline.render();
        return;
      } catch {
        this.renderPipeline = null;
      }
    }
    this.renderer.render(this.scene, this.camera);
  }

  private handleResize = () => {
    const parent = this.container;
    if (!parent) return;
    this.camera.aspect = parent.clientWidth / parent.clientHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(parent.clientWidth, parent.clientHeight);
  };

  public dispose() {
    this.disposed = true;
    this.renderer.setAnimationLoop(null);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
