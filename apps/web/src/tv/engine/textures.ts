import * as THREE from 'three/webgpu';

/**
 * Procedural PBR Canvas Textures for stylized-realistic Anno 1800 / Sea of Thieves materials.
 * Generates high-res diffuse + bump maps in memory with zero external asset dependencies.
 */

export function createWoodPlankTexture(
  baseHex = '#5d371c',
  grainHex = '#3c210e',
  seamHex = '#231207'
): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  const bc = document.createElement('canvas');
  bc.width = size;
  bc.height = size;
  const bctx = bc.getContext('2d')!;

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, size, size);

  const plankCount = 8;
  const plankH = size / plankCount;

  for (let i = 0; i < plankCount; i++) {
    const y = i * plankH;
    // Slight per-plank tonal variation
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.06)';
    ctx.fillRect(0, y, size, plankH);

    // Subtle wood grain fibers
    ctx.strokeStyle = grainHex;
    ctx.globalAlpha = 0.28;
    bctx.strokeStyle = '#9a9a9a';
    bctx.globalAlpha = 0.35;
    for (let g = 0; g < 6; g++) {
      const gy = y + 3 + (g / 6) * (plankH - 6);
      ctx.beginPath();
      bctx.beginPath();
      ctx.moveTo(0, gy);
      bctx.moveTo(0, gy);
      for (let x = 0; x <= size; x += 32) {
        const wy = gy + Math.sin(x * 0.05 + i * 2.1 + g) * 2.1;
        ctx.lineTo(x, wy);
        bctx.lineTo(x, wy);
      }
      ctx.stroke();
      bctx.stroke();
    }
    ctx.globalAlpha = 1;
    bctx.globalAlpha = 1;

    // Plank seam
    ctx.fillStyle = seamHex;
    ctx.fillRect(0, y, size, 2.2);
    bctx.fillStyle = '#202020';
    bctx.fillRect(0, y, size, 2.5);

    // Staggered vertical butt joint + rivets
    const jointX = ((i * 89 + 40) % (size - 40)) + 20;
    ctx.fillRect(jointX, y, 2, plankH);
    bctx.fillRect(jointX, y, 2, plankH);

    ctx.fillStyle = '#1d140d';
    ctx.beginPath();
    ctx.arc(jointX - 5, y + plankH * 0.32, 1.8, 0, Math.PI * 2);
    ctx.arc(jointX - 5, y + plankH * 0.68, 1.8, 0, Math.PI * 2);
    ctx.arc(jointX + 7, y + plankH * 0.32, 1.8, 0, Math.PI * 2);
    ctx.arc(jointX + 7, y + plankH * 0.68, 1.8, 0, Math.PI * 2);
    ctx.fill();
  }

  const map = new THREE.CanvasTexture(c);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;

  const bumpMap = new THREE.CanvasTexture(bc);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;

  return { map, bumpMap };
}

export function createSailCanvasTexture(
  primaryHex: string,
  accentHex: string,
  emblemIndex: number,
  damaged = false
): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  // Warm cream linen base with aged weathering
  const grad = ctx.createLinearGradient(0, 0, 0, size);
  grad.addColorStop(0, '#f3ebd3');
  grad.addColorStop(0.55, '#e8dab8');
  grad.addColorStop(1, '#d3c19a');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Bold faction stripes (Anno/Pirate galleon style)
  ctx.fillStyle = primaryHex;
  ctx.globalAlpha = 0.88;
  ctx.fillRect(0, 26, size, 32);
  ctx.fillRect(0, size - 58, size, 32);

  // Subtle vertical sail cloth stitching panels
  ctx.globalAlpha = 0.2;
  ctx.strokeStyle = '#5c4b32';
  ctx.lineWidth = 2;
  for (let x = 32; x < size; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, size);
    ctx.stroke();
  }
  // Horizontal reefing bands
  for (let y = 64; y < size; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y);
    ctx.stroke();
  }

  // Central Heraldic Emblem (Compass Rose / Anchor / Crossed Swords / Crown)
  ctx.globalAlpha = 0.92;
  ctx.save();
  ctx.translate(size / 2, size / 2);
  ctx.fillStyle = primaryHex;
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 4;

  // Emblem medallion ring
  ctx.beginPath();
  ctx.arc(0, 0, 44, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Inner nautical star / motif
  ctx.fillStyle = accentHex;
  const points = emblemIndex % 2 === 0 ? 8 : 4;
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? 32 : 11;
    const a = (i * Math.PI) / points - Math.PI / 2;
    if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Border rope hem
  ctx.globalAlpha = 0.65;
  ctx.strokeStyle = '#6e5838';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, size - 8, size - 8);

  if (damaged) {
    // Scorch marks and soot tears
    ctx.globalAlpha = 0.72;
    for (let s = 0; s < 5; s++) {
      const sx = 40 + ((s * 67) % 180);
      const sy = 40 + ((s * 53) % 170);
      const rg = ctx.createRadialGradient(sx, sy, 4, sx, sy, 28);
      rg.addColorStop(0, 'rgba(18, 12, 8, 0.92)');
      rg.addColorStop(0.6, 'rgba(45, 25, 12, 0.55)');
      rg.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(sx, sy, 28, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createStoneMasonryTexture(): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  const bc = document.createElement('canvas');
  bc.width = size;
  bc.height = size;
  const bctx = bc.getContext('2d')!;

  ctx.fillStyle = '#58626e';
  ctx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#252525';
  bctx.fillRect(0, 0, size, size);

  const rows = 8;
  const rowH = size / rows;
  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * 24;
    for (let col = -1; col < 6; col++) {
      const x = col * 48 + offset;
      const y = r * rowH;
      const shade = 128 + ((r * 17 + col * 31) % 34);
      ctx.fillStyle = `rgb(${shade}, ${shade + 4}, ${shade + 8})`;
      ctx.fillRect(x + 2, y + 2, 44, rowH - 4);

      bctx.fillStyle = '#c8c8c8';
      bctx.fillRect(x + 2, y + 2, 44, rowH - 4);
    }
  }

  const map = new THREE.CanvasTexture(c);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;

  const bumpMap = new THREE.CanvasTexture(bc);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;

  return { map, bumpMap };
}
