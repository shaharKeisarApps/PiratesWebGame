import * as THREE from 'three/webgpu';
import {
  Fn,
  vec2,
  vec3,
  float,
  uniform,
  positionLocal,
  positionWorld,
  cameraPosition,
  sin,
  cos,
  dot,
  length,
  normalize,
  mix,
  clamp,
  max,
  min,
  pow,
  smoothstep,
  fract,
  floor,
} from 'three/tsl';

export interface IslandUniformData {
  x: number;
  z: number;
  radius: number;
}

// Shared Gerstner wave spectrum used identically by GPU TSL shader and CPU 4-point ship buoyancy
const WAVES = [
  { dx: 0.92, dz: 0.39, steepness: 0.14, wavelength: 26.0, speed: 1.05 },
  { dx: 0.42, dz: -0.91, steepness: 0.11, wavelength: 16.5, speed: 1.18 },
  { dx: -0.74, dz: 0.67, steepness: 0.08, wavelength: 10.2, speed: 1.32 },
  { dx: 0.18, dz: 0.98, steepness: 0.045, wavelength: 5.8, speed: 1.52 },
];

export function getWaveHeightAt(x: number, z: number, time: number): number {
  let y = 0;
  for (let i = 0; i < 3; i++) {
    const w = WAVES[i];
    const k = (Math.PI * 2) / w.wavelength;
    const c = Math.sqrt(9.8 / k) * w.speed;
    const f = k * (w.dx * x + w.dz * z - c * time);
    const a = w.steepness / k;
    y += a * Math.sin(f);
  }
  return y;
}

/**
 * Radial LOD Infinite Ocean Geometry (inspired by modern WebGPU clipmap/radial ocean demos):
 * High vertex density near the archipelago/camera smoothly expanding out to 950 units to the horizon.
 */
export function createInfiniteOceanGeometry(): THREE.BufferGeometry {
  const angularSegs = 72;
  const ringCount = 44;
  const positions: number[] = [0, 0, 0];
  const indices: number[] = [];

  for (let r = 1; r <= ringCount; r++) {
    const t = r / ringCount;
    // Non-linear radial distribution: dense 0..140u play area, expanding exponentially to 950u horizon
    const radius = 120 * Math.pow(t, 1.35) + 830 * Math.pow(t, 4.2);
    for (let a = 0; a < angularSegs; a++) {
      const ang = (a / angularSegs) * Math.PI * 2;
      positions.push(Math.cos(ang) * radius, 0, Math.sin(ang) * radius);
    }
  }

  // Center fan
  for (let a = 0; a < angularSegs; a++) {
    const next = (a + 1) % angularSegs;
    indices.push(0, 1 + next, 1 + a);
  }

  // Concentric LOD rings
  for (let r = 1; r < ringCount; r++) {
    const ringStart = 1 + (r - 1) * angularSegs;
    const nextStart = 1 + r * angularSegs;
    for (let a = 0; a < angularSegs; a++) {
      const next = (a + 1) % angularSegs;
      const i0 = ringStart + a;
      const i1 = ringStart + next;
      const i2 = nextStart + a;
      const i3 = nextStart + next;
      indices.push(i0, i1, i3);
      indices.push(i0, i3, i2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export interface OceanMaterialHandle {
  material: THREE.MeshBasicNodeMaterial;
  uTime: { value: number };
  uDuskFactor: { value: number };
  uSunDir: { value: THREE.Vector3 };
  uSunColor: { value: THREE.Color };
  uSkyColor: { value: THREE.Color };
  uHorizonColor: { value: THREE.Color };
  updateIslands: (islands: IslandUniformData[]) => void;
}

export function createOceanMaterialTSL(islands: IslandUniformData[]): OceanMaterialHandle {
  const uTime = uniform(0.0);
  const uDuskFactor = uniform(0.12);
  const uSunDir = uniform(new THREE.Vector3(0.55, 0.58, 0.42).normalize());
  const uSunColor = uniform(new THREE.Color('#ffebc2'));
  const uSkyColor = uniform(new THREE.Color('#2072b8'));
  const uHorizonColor = uniform(new THREE.Color('#b6e3f4'));

  const uShallowColor = uniform(new THREE.Color('#19c8b8'));
  const uMidColor = uniform(new THREE.Color('#0a587e'));
  const uDeepColor = uniform(new THREE.Color('#041c34'));

  // Up to 7 archipelago islands as individual uniforms (WebGPU/TSL clean & fast)
  const MAX_ISLANDS = 7;
  const islandUniforms = Array.from({ length: MAX_ISLANDS }, (_, idx) => {
    const isl = islands[idx];
    return uniform(
      isl ? new THREE.Vector4(isl.x, isl.z, isl.radius, 1.0) : new THREE.Vector4(0, 0, 0, 0)
    );
  });

  // 2D Value Noise in TSL for organic caustics & surf foam
  const hash21 = Fn(([p]: [any]) => {
    return fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.5453123));
  });

  const noise2D = Fn(([p]: [any]) => {
    const i: any = floor(p);
    const f0: any = fract(p);
    const f: any = f0.mul(f0).mul(float(3.0).sub(f0.mul(2.0)));
    const a = hash21(i);
    const b = hash21(i.add(vec2(1.0, 0.0)));
    const c = hash21(i.add(vec2(0.0, 1.0)));
    const d = hash21(i.add(vec2(1.0, 1.0)));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  });

  // Gerstner wave height + analytical partial derivatives evaluated at world XZ
  const evalOceanWaves = Fn(([xz]: [any]) => {
    // Returns vec4(dx, dy, dz, slopeInfo) -> actually we return vec3(height, dHx, dHz)
    let h: any = float(0.0);
    let dHx: any = float(0.0);
    let dHz: any = float(0.0);

    for (const w of WAVES) {
      const k = (Math.PI * 2) / w.wavelength;
      const c = Math.sqrt(9.8 / k) * w.speed;
      const a = w.steepness / k;
      const phase = xz.x.mul(w.dx).add(xz.y.mul(w.dz)).sub(uTime.mul(c)).mul(k);
      h = h.add(sin(phase).mul(a));
      const dPhase = cos(phase).mul(w.steepness);
      dHx = dHx.add(dPhase.mul(w.dx));
      dHz = dHz.add(dPhase.mul(w.dz));
    }

    return vec3(h, dHx, dHz);
  });

  // Vertex displacement in world space (so radial LOD mesh can follow camera seamlessly!)
  const positionNode = Fn(() => {
    const worldXZ = positionWorld.xz;
    // Fade displacement gently past 220u for clean flat horizon line
    const horizonAtten = float(1.0).sub(smoothstep(180.0, 420.0, length(worldXZ)));
    const wave = evalOceanWaves(worldXZ);
    const dispY = wave.x.mul(horizonAtten);
    return vec3(positionLocal.x, positionLocal.y.add(dispY), positionLocal.z);
  })();

  // Fragment physically-based ocean shading in TSL
  const colorNode = Fn(() => {
    const p = positionWorld.xz;
    const wave = evalOceanWaves(p);
    const waveH = wave.x;
    const baseN = normalize(vec3(wave.y.negate(), float(1.0), wave.z.negate()));

    // High-frequency analytical micro-ripple normal perturbation (crisp sun sparkles!)
    const t = uTime;
    const p1 = p.x.mul(0.74).add(p.y.mul(0.32)).add(t.mul(2.1));
    const p2 = p.x.mul(0.46).sub(p.y.mul(0.89)).add(t.mul(1.75));
    const p3 = p.x.mul(1.38).sub(p.y.mul(0.96)).sub(t.mul(2.55));
    const p4 = p.x.mul(1.92).add(p.y.mul(1.44)).add(t.mul(3.15));

    const dRx = cos(p1).mul(0.20).sub(sin(p2).mul(0.15)).add(cos(p3).mul(0.11)).sub(sin(p4).mul(0.07));
    const dRz = cos(p1).mul(0.09).add(sin(p2).mul(0.19)).sub(cos(p3).mul(0.10)).sub(sin(p4).mul(0.07));
    const rippleAtten = float(1.0).sub(smoothstep(140.0, 480.0, length(p))).mul(0.78).add(0.14);
    const rippleN = normalize(vec3(dRx.negate().mul(rippleAtten), float(1.0), dRz.negate().mul(rippleAtten)));

    const N = normalize(mix(baseN, rippleN, 0.56));
    const V = normalize(cameraPosition.sub(positionWorld));
    const L = normalize(uSunDir);

    // Distance to nearest island shoreline for Beer-Lambert shallow turquoise reefs & surf foam
    let minIslDist: any = float(999.0);
    for (const islU of islandUniforms) {
      const distToIsl = length(p.sub(islU.xy)).sub(islU.z);
      // If active (islU.w > 0.5), take min
      const maskedDist = mix(float(999.0), distToIsl, clamp(islU.w, 0.0, 1.0));
      minIslDist = min(minIslDist, maskedDist);
    }

    // Beer-Lambert depth color absorption: translucent turquoise shallows -> rich cerulean -> abyssal deep
    const radialDepth = clamp(length(p).div(175.0), 0.0, 1.0);
    const reefMask = float(1.0).sub(smoothstep(-0.6, 12.5, minIslDist));
    let waterCol: any = mix(uMidColor, uDeepColor, radialDepth.mul(0.88));
    waterCol = mix(waterCol, uShallowColor, reefMask.mul(0.85));

    // Subsurface scattering (translucent emerald sunlight shining through raised wave crests)
    const sssDot = clamp(dot(V, L.negate().add(N.mul(0.42))), 0.0, 1.0);
    const sss = pow(sssDot, 3.0).mul(smoothstep(-0.08, 0.52, waveH));
    const dayScale = float(1.0).sub(uDuskFactor.mul(0.62));
    waterCol = waterCol.add(
      vec3(0.04, 0.42, 0.39).mul(sss.mul(0.95).add(smoothstep(0.14, 0.62, waveH).mul(0.14))).mul(dayScale)
    );

    // Sunlit animated caustics in shallow tropical island bays
    const cNoise = noise2D(p.mul(0.38).add(vec2(t.mul(0.32), t.mul(-0.26))));
    const caustic = pow(cNoise, 2.2);
    waterCol = waterCol.add(vec3(0.12, 0.30, 0.28).mul(caustic).mul(reefMask).mul(dayScale));

    // Fresnel Sky Reflection (grazing angles mirror horizon & sky seamlessly)
    const NdotV = max(dot(N, V), 0.0);
    const fresnel = float(0.04).add(pow(float(1.0).sub(NdotV), 4.2).mul(0.96));
    const skyRefl = mix(uSkyColor, uHorizonColor, pow(float(1.0).sub(NdotV), 1.8));
    waterCol = mix(waterCol, skyRefl.mul(float(1.0).sub(uDuskFactor.mul(0.28))), fresnel.mul(0.72));

    // Dual Sun Specular Glitter (broad shimmering sun path + crisp HDR sparkles that catch WebGPU Bloom!)
    const H = normalize(L.add(V));
    const NdotH = max(dot(N, H), 0.0);
    const specBroad = pow(NdotH, 36.0).mul(0.45);
    const specSharp = pow(NdotH, 290.0).mul(2.5);
    waterCol = waterCol.add(uSunColor.mul(specBroad.add(specSharp)).mul(float(1.0).sub(uDuskFactor.mul(0.15))));

    // Organic wind-blown whitecaps on steep chaotic crests
    const fNoise = noise2D(p.mul(0.25).sub(vec2(t.mul(0.42), t.mul(0.18))));
    const whitecap = smoothstep(0.58, 0.78, waveH.mul(0.48).add(fNoise.mul(0.62)));
    const foamCol = vec3(0.94, 0.98, 1.0).mul(float(1.0).sub(uDuskFactor.mul(0.28)));
    waterCol = mix(waterCol, foamCol, whitecap.mul(0.38));

    // Natural animated breaking shoreline surf lines around every island
    const surfNoise = noise2D(p.mul(0.52).add(vec2(t.mul(0.22), t.mul(-0.16))));
    const waveLap = sin(minIslDist.mul(2.3).sub(t.mul(2.5)).add(surfNoise.mul(3.2))).mul(0.5).add(0.5);
    const innerFoam = float(1.0).sub(smoothstep(-0.2, 1.3, minIslDist));
    const outerRipple = float(1.0)
      .sub(smoothstep(0.6, 4.4, minIslDist))
      .mul(smoothstep(0.58, 0.86, waveLap.mul(surfNoise).mul(1.5)));
    const shoreFoam = clamp(innerFoam.mul(0.74).add(outerRipple.mul(0.68)), 0.0, 0.86);
    waterCol = mix(waterCol, foamCol, shoreFoam);

    // Seamless infinite horizon fog blending ocean into sky dome
    const distFog = smoothstep(160.0, 720.0, length(p));
    waterCol = mix(waterCol, uHorizonColor.mul(float(1.0).sub(uDuskFactor.mul(0.45))), distFog);

    return waterCol;
  })();

  const material = new THREE.MeshBasicNodeMaterial();
  material.positionNode = positionNode;
  material.colorNode = colorNode;

  return {
    material,
    uTime,
    uDuskFactor,
    uSunDir,
    uSunColor,
    uSkyColor,
    uHorizonColor,
    updateIslands(list: IslandUniformData[]) {
      for (let i = 0; i < MAX_ISLANDS; i++) {
        const isl = list[i];
        if (isl) {
          islandUniforms[i].value.set(isl.x, isl.z, isl.radius, 1.0);
        } else {
          islandUniforms[i].value.set(0, 0, 0, 0);
        }
      }
    },
  };
}
