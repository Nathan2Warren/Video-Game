import { CHANNEL, type Land, type MapPoi } from '@game/shared';
import { worldToScreen, type MapView } from './map-math';

export function drawDistricts(c: CanvasRenderingContext2D, v: MapView, w: number, h: number, lands: readonly Land[]): void {
  // District names, down each island's west shore.
  c.textAlign = 'right';
  c.textBaseline = 'middle';
  c.font = '700 12px system-ui,sans-serif';
  c.fillStyle = 'rgba(255,255,255,.55)';
  for (const l of lands) {
    if (l.zone || l.kind === 'bridge' || l.west - l.east > -60 || l.south - l.north < 60 || l.name.includes('beach') || l.name.includes('lawn') || l.name.includes('landing')) continue;
    const s = worldToScreen(v, w, h, l.west - 5, (l.north + l.south) / 2);
    c.fillText(l.name.toUpperCase(), s.x, s.z);
  }
}

interface Icon {
  p: MapPoi;
  x: number;
  z: number;
}

/** Icons are already in selection order. Keep text clear of all visible discs. */
export function drawLabels(c: CanvasRenderingContext2D, icons: Icon[], ir: number, scale: number, selected?: string): void {
  const placed: { x: number; y: number; w: number; h: number }[] = [];
  const discs = icons.map(({ p, x, z }) => ({ id: p.id, x: x - ir, y: z - ir, w: 2 * ir, h: 2 * ir }));
  for (const { p, x, z } of icons) {
    const picked = selected === p.id;
    if (scale < 1 && !picked) continue;
    c.font = '600 12px system-ui,sans-serif';
    const lines = picked && p.note ? [p.name, p.note] : [p.name];
    const width = Math.max(...lines.map((t) => c.measureText(t).width));
    const box = { x: x - width / 2, y: z + 18, w: width, h: lines.length * 14 + 4 };
    const hit = (q: { x: number; y: number; w: number; h: number }) => box.x < q.x + q.w && q.x < box.x + box.w && box.y < q.y + q.h && q.y < box.y + box.h;
    if (!picked && (placed.some(hit) || discs.some((d) => d.id !== p.id && hit(d)))) continue;
    placed.push(box);
    c.strokeStyle = 'rgba(0,0,0,.8)';
    c.lineWidth = 3;
    lines.forEach((t, i) => {
      c.strokeText(t, x, z + 27 + i * 14);
      c.fillStyle = i ? '#cfe3f0' : '#fff';
      c.fillText(t, x, z + 27 + i * 14);
    });
  }
}

/** How far north and south of the highway the map's channel band runs (m). */
const CHANNEL_REACH = { north: -420, south: 400 } as const;

export function drawChannel(c: CanvasRenderingContext2D, scale: number): void {
  c.setLineDash([12, 9]);
  c.lineWidth = 1.5 / scale;
  c.strokeStyle = 'rgba(160,210,240,.55)';
  for (const x of [CHANNEL.west, CHANNEL.east]) {
    c.beginPath();
    c.moveTo(x, CHANNEL_REACH.north);
    c.lineTo(x, CHANNEL_REACH.south);
    c.stroke();
  }
  c.setLineDash([]);
}

export function drawChannelName(c: CanvasRenderingContext2D, v: MapView, w: number, h: number): void {
  if (v.scale <= 0.12) return;
  const s = worldToScreen(v, w, h, (CHANNEL.west + CHANNEL.east) / 2, CHANNEL_REACH.north + 40);
  c.save();
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.font = '600 11px system-ui,sans-serif';
  c.fillStyle = 'rgba(190,225,245,.75)';
  c.fillText('CRUISE CHANNEL', s.x, s.z);
  c.restore();
}

// Full-map decoration. The button layout and touch targets are available immediately.
export const panelSkin = `
.mp-bar{background:linear-gradient(rgba(5,14,20,.85),rgba(5,14,20,0))}
.mp-bar button,.mp-chips button{color:#fff;background:rgba(20,34,44,.85);border:1px solid rgba(255,255,255,.35);border-radius:16px;cursor:pointer}
.mp-bar button.go{background:#b72a52;border-color:#ff8aa8}
.mp-chips{background:linear-gradient(rgba(5,14,20,0),rgba(5,14,20,.88));-webkit-overflow-scrolling:touch;scrollbar-width:none}
.mp-chips::-webkit-scrollbar{display:none}
.mp-chips button.on{background:#b72a52;border-color:#ff8aa8}
`;
