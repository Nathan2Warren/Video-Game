import { miamiToWorld } from '@game/shared';
import { ROAD_CLASSES, type RoadNetwork } from '@game/shared/miami-roads';

const regions = {
  beach: [-390, -975, 2090, 'South Beach'],
  brickell: [-6320, 545, 3080, 'Downtown and Brickell'],
  watson: [-3470, -655, 5440, 'MacArthur and Watson'],
  islands: [-2020, 900, 4070, 'Star and Fisher Islands'],
} as const;
export type RoadRegion = keyof typeof regions;
const palette = ['#ff905c', '#ffba74', '#ffdf95', '#fdf1c7', '#9ce7ff', '#81b3d3', '#8aa0d5', '#73b6ae', '#688697', '#949dac', '#f86382'];

/** A north-up diagnostic map over live play. No render-loop work or WebGL resources. */
export function drawRoads(net: RoadNetwork, region: RoadRegion) {
  const [x, z, span, title] = regions[region],
    center = miamiToWorld(x, z);
  const canvas = document.createElement('canvas');
  const w = (canvas.width = 1440),
    h = (canvas.height = 1040);
  canvas.style.cssText =
    'position:fixed;top:3%;right:2%;width:min(72vw,130vh);height:auto;pointer-events:none;z-index:10000;border:1px solid #7597a7;border-radius:8px';
  const c = canvas.getContext('2d')!,
    g = net.graph;
  const scale = (h - 112) / span;
  const px = (a: number) => w / 2 + (a - center.x) * scale,
    pz = (b: number) => h / 2 + 10 + (b - center.z) * scale;
  c.fillStyle = 'rgba(7,20,33,.95)';
  c.fillRect(0, 0, w, h);
  c.lineCap = 'round';
  const disks = new Set<number>(),
    sinks: number[] = [];
  for (const i of g.nearby(center.x, center.z, span * 0.8)) {
    const lane = g.lane(i),
      e = g.edge(lane.edge),
      a = g.node(lane.start),
      b = g.node(lane.end);
    if (Math.min(pz(a.z), pz(b.z)) > h || Math.max(pz(a.z), pz(b.z)) < 0) continue;
    c.strokeStyle = e.closed
      ? '#765e64'
      : e.noCars
        ? '#ff527c'
        : e.gated
          ? '#da8dff'
          : e.private
            ? '#68e6af'
            : palette[ROAD_CLASSES.indexOf(e.class)]!;
    c.lineWidth = e.noCars || e.gated || e.private ? 2.8 : e.class === 'service' ? 1 : 1.65;
    c.beginPath();
    const steps = Math.ceil(lane.length / 7);
    for (let n = 0; n <= steps; n++) {
      const p = net.pose(i, (lane.length * n) / steps);
      c.lineTo(px(p.x), pz(p.z));
    }
    c.stroke();
    if (!e.closed && !e.noCars && (!e.fwd || !e.back) && !lane.order && lane.length * scale > 18) {
      const p = net.pose(i, lane.length / 2);
      c.save();
      c.translate(px(p.x), pz(p.z));
      c.rotate(Math.atan2(p.dz, p.dx));
      c.beginPath();
      c.moveTo(-4, -3);
      c.lineTo(3, 0);
      c.lineTo(-4, 3);
      c.lineWidth = 2;
      c.stroke();
      c.restore();
    }
    if (b.junction >= 0) disks.add(b.junction);
    if (lane.sink && !e.closed && !e.noCars) sinks.push(i);
  }
  for (const j of disks) {
    const p = g.junction(j);
    c.beginPath();
    c.arc(px(p.x), pz(p.z), p.members.length > 1 ? 5 : 2.2, 0, Math.PI * 2);
    c.strokeStyle = '#56e5ec';
    c.lineWidth = 1.2;
    c.stroke();
  }
  c.fillStyle = '#ff7558';
  for (const i of sinks) {
    const p = net.pose(i, Infinity);
    c.fillRect(px(p.x) - 2, pz(p.z) - 2, 4, 4);
  }
  c.fillStyle = '#10293d';
  c.fillRect(0, 0, w, 56);
  c.fillRect(0, h - 50, w, 50);
  c.fillStyle = '#edf6ff';
  c.font = 'bold 24px system-ui';
  c.fillText(title, 24, 37);
  c.font = '18px system-ui';
  c.textAlign = 'right';
  c.fillText('MIAMI   /   LANE GRAPH      ↑ N      ' + Math.round(100 / scale) + ' m per 100 px', w - 24, 36);
  c.textAlign = 'left';
  let left = 24;
  for (const [label, color] of [
    ['Arterial', '#ffdf95'],
    ['Local', '#9ce7ff'],
    ['Service', '#91b1c3'],
    ['No cars', '#ff527c'],
    ['Private', '#68e6af'],
    ['Gated', '#da8dff'],
    ['Closed', '#bd929b'],
    ['○ Junction', '#56e5ec'],
    ['■ Sink', '#ff7558'],
    ['› One way', '#ffffff'],
  ] as const) {
    c.fillStyle = color;
    c.fillText(label, left, h - 19);
    left += c.measureText(label).width + 49;
  }
  document.body.append(canvas);
  return canvas;
}
