import { SOCKETS } from '../zombies/fortifications';
import { operable, PANEL_STYLES, panelStyle, panelHP, BARRICADE_LIMIT, type Barricade } from '../zombies/barricades';

export const BARRICADES_TYPE = 77;

/** Server → Zombie Survival clients at join and on changes, never part of world snapshots. */
export interface BarricadesMessage {
  type: typeof BARRICADES_TYPE;
  panels: readonly Barricade[];
}

const PANEL_BYTES = 2 + 4 * 4 + 2 + 4 + 1 + 3 * 2; // id, pose, HP, mount, style/flags, geometry in mm

export function barricadesSize(m: BarricadesMessage): number {
  if (m.panels.length > BARRICADE_LIMIT) throw new Error('too many barricades');
  return 1 + m.panels.length * PANEL_BYTES;
}

export function writeBarricades(m: BarricadesMessage, view: DataView, start: number): void {
  let o = start;
  view.setUint8(o++, m.panels.length);
  for (const p of m.panels) {
    view.setUint16(o, p.id); o += 2;
    view.setFloat32(o, p.x); o += 4;
    view.setFloat32(o, p.y); o += 4;
    view.setFloat32(o, p.z); o += 4;
    view.setFloat32(o, p.yaw); o += 4;
    view.setUint16(o, p.hp); o += 2;
    view.setUint32(o, p.socket ?? 0); o += 4;
    const style = p.style ? PANEL_STYLES.indexOf(p.style) + 1 : 0;
    view.setUint8(o++, style | (p.open ? 64 : 0) | (p.hit ? 128 : 0));
    for (const n of [p.half, p.height, p.sill]) { view.setUint16(o, Math.round((n ?? 0) * 1000)); o += 2; }
  }
}

export function readBarricades(view: DataView, start: number): BarricadesMessage {
  let o = start;
  const count = view.getUint8(o++);
  if (count > BARRICADE_LIMIT || o + count * PANEL_BYTES !== view.byteLength) throw new Error('bad barricade count');
  const panels: Barricade[] = [];
  for (let i = 0; i < count; i++) {
    const id = view.getUint16(o); o += 2;
    const x = view.getFloat32(o); o += 4;
    const y = view.getFloat32(o); o += 4;
    const z = view.getFloat32(o); o += 4;
    const yaw = view.getFloat32(o); o += 4;
    const hp = view.getUint16(o); o += 2;
    const socket = view.getUint32(o); o += 4;
    const flags = view.getUint8(o++);
    const style = PANEL_STYLES[(flags & 63) - 1];
    const half = view.getUint16(o) / 1000, height = view.getUint16(o + 2) / 1000, sill = view.getUint16(o + 4) / 1000;
    o += 6;
    const panel: Barricade = { id, x, y, z, yaw, hp };
    if (style) panel.style = style;
    if (socket) panel.socket = socket;
    if (flags & 64) panel.open = true;
    if (flags & 128) panel.hit = true;
    const custom = socket > SOCKETS.length;
    if (custom) Object.assign(panel, { half, height, sill });
    if ((flags & 63) > PANEL_STYLES.length || (socket && panels.some(p => p.socket === socket)) ||
        (socket && SOCKETS[socket - 1]?.kind === 'generator') || (style === 'sandbags' && socket) ||
        (!socket && style && style !== 'sandbags') || (panel.open && !operable(panel)) ||
        (panel.hit && panelStyle(panel) !== 'board') ||
        (custom ? !style || half < 0.32 || half > 6 || height > 8 || height - sill < 0.699 || (style === 'ladder' && (y <= 1.8 || y > 12)) :
          half || height || sill)) throw new Error('bad panel socket');
    if (!id || !hp || hp > panelHP(panel) || !Number.isFinite(x + y + z + yaw) || panels.some((p) => p.id === id)) {
      throw new Error('bad barricade');
    }
    panels.push(panel);
  }
  return { type: BARRICADES_TYPE, panels };
}
