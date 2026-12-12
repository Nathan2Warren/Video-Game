import { BARRICADE_HP, BARRICADE_LIMIT, type Barricade } from '../zombies/barricades';

export const BARRICADES_TYPE = 77;

/** Server → Zombie Survival clients at join and on changes, never part of world snapshots. */
export interface BarricadesMessage {
  type: typeof BARRICADES_TYPE;
  panels: readonly Barricade[];
}

const PANEL_BYTES = 2 + 4 * 4 + 1; // id, x, y, z, yaw, hp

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
    view.setUint8(o++, p.hp);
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
    const hp = view.getUint8(o++);
    if (!id || !hp || hp > BARRICADE_HP || !Number.isFinite(x + y + z + yaw) || panels.some((p) => p.id === id)) {
      throw new Error('bad barricade');
    }
    panels.push({ id, x, y, z, yaw, hp });
  }
  return { type: BARRICADES_TYPE, panels };
}
