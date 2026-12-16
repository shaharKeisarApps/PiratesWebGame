import * as THREE from 'three/webgpu';
import {
  Fn,
  uniform,
  positionLocal,
  normalize,
  clamp,
  mix,
  pow,
  max,
  dot,
  smoothstep,
} from 'three/tsl';

export interface AtmosphereController {
  sunDir: THREE.Vector3;
  sunColor: THREE.Color;
  skyColor: THREE.Color;
  horizonColor: THREE.Color;
  update: (dt: number, elapsed: number, windAngle: number, duskFactor: number) => void;
}

export function createAtmosphere(scene: THREE.Scene): AtmosphereController {
  // 1. Atmospheric Lighting Rig (Warm golden sun + ocean bounce hemisphere + cool sea fill)
  const hemiLight = new THREE.HemisphereLight('#bfe9ff', '#0c3b57', 0.95);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight('#fff0c4', 2.45);
  sunLight.position.set(78, 82, 58);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.width = 1024;
  sunLight.shadow.mapSize.height = 1024;
  sunLight.shadow.camera.near = 15;
  sunLight.shadow.camera.far = 280;
  const d = 115;
  sunLight.shadow.camera.left = -d;
  sunLight.shadow.camera.right = d;
  sunLight.shadow.camera.top = d;
  sunLight.shadow.camera.bottom = -d;
  sunLight.shadow.bias = -0.0004;
  sunLight.shadow.normalBias = 0.04;
  scene.add(sunLight);

  const fillLight = new THREE.DirectionalLight('#4cc9f0', 0.55);
  fillLight.position.set(-70, 35, -60);
  scene.add(fillLight);

  // 2. TSL Rayleigh Sky Dome (Works natively on WebGPURenderer & WebGL2 fallback!)
  const uTopColor = uniform(new THREE.Color('#1d6fb8'));
  const uHorizonColor = uniform(new THREE.Color('#b6e3f4'));
  const uSunDir = uniform(new THREE.Vector3(0.55, 0.58, 0.42).normalize());
  const uSunColor = uniform(new THREE.Color('#fff2cc'));

  const skyMat = new THREE.MeshBasicNodeMaterial();
  skyMat.side = THREE.BackSide;
  skyMat.depthWrite = false;
  skyMat.colorNode = Fn(() => {
    const dir = normalize(positionLocal);
    const h = clamp(dir.y, 0.0, 1.0);
    let col: any = mix(uHorizonColor, uTopColor, pow(h, 0.52));
    const sunAmt = max(dot(dir, normalize(uSunDir)), 0.0);
    col = col.add(uSunColor.mul(pow(sunAmt, 14.0).mul(0.48)));
    col = col.add(uSunColor.mul(smoothstep(0.9965, 0.9994, sunAmt).mul(1.8)));
    return col;
  })();

  const skyDome = new THREE.Mesh(new THREE.SphereGeometry(980, 28, 18), skyMat);
  scene.add(skyDome);

  // 3. Soft Drifting High-Altitude Clouds + Sea Shadow Discs
  const cloudGroup = new THREE.Group();
  const clouds: { mesh: THREE.Group; shadow: THREE.Mesh; speed: number }[] = [];
  const cloudMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.95,
    transparent: true,
    opacity: 0.82,
  });
  const shadowMat = new THREE.MeshBasicMaterial({
    color: '#031524',
    transparent: true,
    opacity: 0.11,
    depthWrite: false,
  });

  for (let i = 0; i < 9; i++) {
    const c = new THREE.Group();
    const puffs = 4 + (i % 3);
    for (let p = 0; p < puffs; p++) {
      const geo = new THREE.IcosahedronGeometry(3.2 + (p % 2) * 1.4, 2);
      const puff = new THREE.Mesh(geo, cloudMat);
      puff.position.set((p - 1.5) * 3.5, (p % 2) * 0.9, ((p * 5) % 3) - 1);
      puff.scale.set(1.4, 0.55, 1.1);
      c.add(puff);
    }
    const x = (Math.random() - 0.5) * 240;
    const z = (Math.random() - 0.5) * 220;
    c.position.set(x, 82 + (i % 3) * 6, z);
    cloudGroup.add(c);

    const shadow = new THREE.Mesh(new THREE.CircleGeometry(10.5, 20), shadowMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.set(x, 0.16, z);
    cloudGroup.add(shadow);

    clouds.push({ mesh: c, shadow, speed: 1.8 + Math.random() * 1.4 });
  }
  scene.add(cloudGroup);

  // 4. Circling Seagulls
  const gullGroup = new THREE.Group();
  const gullMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.55 });
  const gulls: {
    root: THREE.Group;
    leftWing: THREE.Mesh;
    rightWing: THREE.Mesh;
    center: THREE.Vector2;
    radius: number;
    angle: number;
    speed: number;
    phase: number;
  }[] = [];

  for (let g = 0; g < 10; g++) {
    const root = new THREE.Group();
    const body = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.75, 5), gullMat);
    body.rotation.x = Math.PI / 2;
    const wingGeo = new THREE.BoxGeometry(0.95, 0.06, 0.28);
    const leftWing = new THREE.Mesh(wingGeo, gullMat);
    leftWing.position.x = -0.48;
    const rightWing = new THREE.Mesh(wingGeo, gullMat);
    rightWing.position.x = 0.48;
    root.add(body, leftWing, rightWing);
    root.position.y = 18 + (g % 4) * 3.5;
    gullGroup.add(root);
    gulls.push({
      root,
      leftWing,
      rightWing,
      center: new THREE.Vector2(((g % 3) - 1) * 38, ((g % 2) - 0.5) * 34),
      radius: 15 + (g % 4) * 5,
      angle: g * 0.85,
      speed: 0.42 + (g % 3) * 0.08,
      phase: g * 1.3,
    });
  }
  scene.add(gullGroup);

  // 5. Sleek Flowing Translucent Wind Ribbons
  const windGroup = new THREE.Group();
  const windMat = new THREE.MeshBasicMaterial({
    color: '#e6fbff',
    transparent: true,
    opacity: 0.24,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const ribbons: { mesh: THREE.Mesh; laneX: number; laneZ: number; phase: number }[] = [];
  for (let r = 0; r < 14; r++) {
    const geo = new THREE.PlaneGeometry(8.5, 0.24, 10, 1);
    const mesh = new THREE.Mesh(geo, windMat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = 4.2 + (r % 3) * 1.6;
    windGroup.add(mesh);
    ribbons.push({
      mesh,
      laneX: (Math.random() - 0.5) * 165,
      laneZ: (Math.random() - 0.5) * 145,
      phase: r * 0.9,
    });
  }
  scene.add(windGroup);

  const dayTop = new THREE.Color('#1d6fb8');
  const duskTop = new THREE.Color('#151a3d');
  const dayHorizon = new THREE.Color('#b6e3f4');
  const duskHorizon = new THREE.Color('#d97248');
  const daySun = new THREE.Color('#fff2cc');
  const duskSun = new THREE.Color('#ff843d');

  const sunDir = new THREE.Vector3(0.55, 0.58, 0.42).normalize();
  const sunColor = daySun.clone();
  const skyColor = dayTop.clone();
  const horizonColor = dayHorizon.clone();

  return {
    sunDir,
    sunColor,
    skyColor,
    horizonColor,
    update(dt: number, elapsed: number, windAngle: number, duskFactor: number) {
      skyColor.copy(dayTop).lerp(duskTop, duskFactor);
      horizonColor.copy(dayHorizon).lerp(duskHorizon, duskFactor);
      sunColor.copy(daySun).lerp(duskSun, duskFactor);

      const sunElev = THREE.MathUtils.lerp(0.68, 0.14, duskFactor);
      const sunAzim = 0.65 + duskFactor * 0.55;
      sunDir.set(Math.cos(sunAzim), sunElev, Math.sin(sunAzim)).normalize();

      uTopColor.value.copy(skyColor);
      uHorizonColor.value.copy(horizonColor);
      uSunDir.value.copy(sunDir);
      uSunColor.value.copy(sunColor);

      sunLight.color.copy(sunColor);
      sunLight.intensity = THREE.MathUtils.lerp(2.5, 1.05, duskFactor);
      sunLight.position.copy(sunDir).multiplyScalar(135);
      hemiLight.intensity = THREE.MathUtils.lerp(0.95, 0.48, duskFactor);
      cloudMat.color.set('#ffffff').lerp(new THREE.Color('#f4976c'), duskFactor * 0.72);

      const wx = Math.cos(windAngle);
      const wz = Math.sin(windAngle);

      for (const c of clouds) {
        c.mesh.position.x += wx * c.speed * dt;
        c.mesh.position.z += wz * c.speed * dt;
        if (c.mesh.position.x > 135) c.mesh.position.x = -135;
        if (c.mesh.position.x < -135) c.mesh.position.x = 135;
        if (c.mesh.position.z > 125) c.mesh.position.z = -125;
        if (c.mesh.position.z < -125) c.mesh.position.z = 125;
        c.shadow.position.x = c.mesh.position.x;
        c.shadow.position.z = c.mesh.position.z;
      }

      for (const g of gulls) {
        g.angle += g.speed * dt;
        g.root.position.x = g.center.x + Math.cos(g.angle) * g.radius;
        g.root.position.z = g.center.y + Math.sin(g.angle) * g.radius;
        g.root.rotation.y = -g.angle + Math.PI / 2;
        const flap = Math.sin(elapsed * 7.5 + g.phase) * 0.42;
        g.leftWing.rotation.z = flap;
        g.rightWing.rotation.z = -flap;
      }

      for (const r of ribbons) {
        r.laneX += wx * 17 * dt;
        r.laneZ += wz * 17 * dt;
        if (r.laneX > 105) r.laneX = -105;
        if (r.laneX < -105) r.laneX = 105;
        if (r.laneZ > 95) r.laneZ = -95;
        if (r.laneZ < -95) r.laneZ = 95;
        r.mesh.position.x = r.laneX;
        r.mesh.position.z = r.laneZ;
        r.mesh.rotation.z = -windAngle;
        const pos = r.mesh.geometry.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < pos.count; i++) {
          const px = pos.getX(i);
          pos.setZ(i, Math.sin(px * 0.7 - elapsed * 6 + r.phase) * 0.25);
        }
        pos.needsUpdate = true;
      }
    },
  };
}
