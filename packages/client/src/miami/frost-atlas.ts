import * as THREE from 'three/webgpu';

/** The upper three quarters are a view through the glass. The bottom strip
 * holds the museum name and a white swatch for the untextured emitters.
 * Original artwork, never a copy of the reference photo. */
export function frostAtlas(): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const sheet = document.createElement('canvas');
  sheet.width = sheet.height = 1024;
  const ctx = sheet.getContext?.('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, 1024, 1024);
  const sea = ctx.createRadialGradient(430, 244, 55, 475, 275, 420);
  for (const [t, rgb] of [[0, '#efffff'], [0.24, '#93f4ff'], [0.45, '#139fc9'], [0.7, '#004370'], [1, '#002745']] as const) sea.addColorStop(t, rgb);
  ctx.fillStyle = sea;
  ctx.fillRect(0, 0, 1024, 768);
  // Interleaving wavelets and shafts of scattered sunlight.
  for (let i = 0; i < 36; i++) {
    const x = 180 + 15 * i;
    ctx.fillStyle = 'rgba(175,247,255,0.065)';
    ctx.beginPath();
    ctx.moveTo(x, 240);
    ctx.lineTo(x + 9, 210);
    ctx.lineTo((x - 480) * 2 + 450, 768);
    ctx.fill();
  }
  // Broken caustic lines. Nesting two wave periods keeps the surface
  // from looking like repeated symbols when standing directly below it.
  for (let i = 0; i < 260; i++) {
    const depth = i / 260;
    const y = 20 + 540 * depth;
    const wave = (x: number) => y + 32 * Math.sin(x / 113 + y / 100)
      + 7 * Math.sin(x / 19 + y / 14) + 2.2 * Math.cos(x / 5 + Math.sin(y / 3)) + 1.8 * Math.sin(x / 2.7 + i);
    ctx.strokeStyle = i % 3 ? 'rgba(217,255,255,0.56)' : 'rgba(2,50,88,0.31)';
    ctx.lineWidth = (0.8 + i % 3) * (1 - depth ** 3);
    ctx.beginPath();
    for (let x = 0; x < 1024; x += 3) {
      if (Math.sin(x / 17 + i * 4.3) + Math.cos(i + x / 33) > depth - 0.42) ctx.lineTo(x, wave(x));
      else ctx.moveTo(x, wave(x));
    }
    ctx.stroke();
  }
  for (let i = 0; i < 53; i++) {
    ctx.save();
    ctx.translate(487 + 214 * Math.sin(i * 2.3), 316 + 68 * Math.sin(i * 2.43) + 1.5 * i);
    ctx.rotate(0.46 * Math.sin(i / 7) - 0.15);
    const s = i === 0 ? 3 : 0.35 + (i % 6) * 0.12;
    ctx.scale(s, s);
    ctx.fillStyle = i % 4 ? '#104460' : '#032f46';
    ctx.beginPath();
    ctx.moveTo(-9, 0);
    ctx.quadraticCurveTo(2, -6, 14, 0);
    ctx.quadraticCurveTo(8, 4, 2, 3);
    ctx.lineTo(-2, 8);
    ctx.lineTo(-1, 3);
    ctx.lineTo(-9, 1);
    ctx.lineTo(-15, 5);
    ctx.lineTo(-13, 0);
    ctx.lineTo(-17, -6);
    ctx.fill();
    ctx.restore();
  }
  ctx.fillStyle = '#e7e7e1';
  ctx.fillRect(0, 790, 1024, 165);
  ctx.fillStyle = '#152939';
  ctx.font = 'bold 118px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('FROST SCIENCE', 512, 916, 958);
  // Three small, mipmapped facade swatches below the sign.
  const reflection = ctx.createLinearGradient(0, 960, 0, 1024);
  for (const [stop, value] of [[0, '#838d91'], [0.24, '#f7ffff'], [0.63, '#c8d9df'], [0.68, '#a0b8c3'], [1, '#65727f']] as const) reflection.addColorStop(stop, value);
  ctx.fillStyle = reflection;
  ctx.fillRect(0, 960, 248, 64);
  ctx.fillStyle = '#a6b0af';
  for (let x = 260; x < 390; x += 4) for (let y = 963; y < 1024; y += 4) ctx.fillRect(x, y, 1.8, 1.8);
  ctx.strokeStyle = '#b2b9ba';
  ctx.lineWidth = 1.1;
  for (let x = 600; x <= 1024; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x - 24, 962);
    ctx.lineTo(x + 24, 1022);
    ctx.moveTo(x + 24, 962);
    ctx.lineTo(x - 24, 1022);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(sheet);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
