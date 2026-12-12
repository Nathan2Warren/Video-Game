import { INFECTED_STRAINS, ZOMBIE_CAP, type InfectedStrain } from '../zombies';

export const INFECTED_STATE_TYPE = 78;

const ACTIONS = ['idle', 'windup', 'leap', 'rush', 'pin', 'ride', 'carry', 'pull', 'rest', 'wander', 'rage', 'flee', 'call'] as const;
const ZONES = ['warning', 'seep', 'bloom', 'rattle', 'mire'] as const;
const MARKS = ['bloom', 'mire'] as const;
export type InfectedAction = typeof ACTIONS[number];

export interface InfectedRole {
  id: number;
  strain: InfectedStrain;
  action: InfectedAction;
  until: number;
  victim: number;
  /** Locked world yaw for rushes and holds. */
  aim: number;
}

export interface InfectedZone {
  kind: typeof ZONES[number];
  x: number;
  y: number;
  z: number;
  r: number;
  start: number;
  end: number;
}

export interface InfectedMark {
  id: number;
  kind: typeof MARKS[number];
  end: number;
}

/** Server → clients only when a role or effect changes. Motion stays in the pedestrian snapshots. */
export interface InfectedStateMessage {
  type: typeof INFECTED_STATE_TYPE;
  infected: InfectedRole[];
  zones: InfectedZone[];
  marks: InfectedMark[];
}

export const MAX_INFECTED_ZONES = 64;
const ROLE_BYTES = 14;
const ZONE_BYTES = 22;
const MARK_BYTES = 7;

function bytes(roles: number, zones: number, marks: number): number {
  if (roles > ZOMBIE_CAP || zones > MAX_INFECTED_ZONES || marks > 255) throw new Error('too many infected effects');
  return 3 + roles * ROLE_BYTES + zones * ZONE_BYTES + marks * MARK_BYTES;
}

export function infectedSize(m: InfectedStateMessage): number {
  return bytes(m.infected.length, m.zones.length, m.marks.length);
}

export function writeInfected(m: InfectedStateMessage, view: DataView, o: number): void {
  view.setUint8(o++, m.infected.length);
  view.setUint8(o++, m.zones.length);
  view.setUint8(o++, m.marks.length);
  for (const role of m.infected) {
    view.setUint16(o, role.id); o += 2;
    view.setUint8(o++, INFECTED_STRAINS.indexOf(role.strain));
    view.setUint8(o++, ACTIONS.indexOf(role.action));
    view.setUint32(o, role.until); o += 4;
    view.setUint16(o, role.victim); o += 2;
    view.setFloat32(o, role.aim); o += 4;
  }
  for (const z of m.zones) {
    view.setUint8(o++, ZONES.indexOf(z.kind));
    view.setFloat32(o, z.x); o += 4;
    view.setFloat32(o, z.y); o += 4;
    view.setFloat32(o, z.z); o += 4;
    view.setUint8(o++, Math.round(z.r * 10));
    view.setUint32(o, z.start); o += 4;
    view.setUint32(o, z.end); o += 4;
  }
  for (const mark of m.marks) {
    view.setUint16(o, mark.id); o += 2;
    view.setUint8(o++, MARKS.indexOf(mark.kind));
    view.setUint32(o, mark.end); o += 4;
  }
}

export function readInfected(view: DataView, start: number): InfectedStateMessage {
  let o = start;
  const roles = view.getUint8(o++);
  const areas = view.getUint8(o++);
  const marked = view.getUint8(o++);
  if (start + bytes(roles, areas, marked) !== view.byteLength) throw new Error('invalid infected state size');
  const infected: InfectedRole[] = [];
  const zones: InfectedZone[] = [];
  const marks: InfectedMark[] = [];
  for (let i = 0; i < roles; i++) {
    const id = view.getUint16(o); o += 2;
    const strain = INFECTED_STRAINS[view.getUint8(o++)];
    const action = ACTIONS[view.getUint8(o++)];
    const until = view.getUint32(o); o += 4;
    const victim = view.getUint16(o); o += 2;
    const aim = view.getFloat32(o); o += 4;
    if (!strain || !action || !Number.isFinite(aim)) throw new Error('invalid infected role');
    infected.push({ id, strain, action, until, victim, aim });
  }
  for (let i = 0; i < areas; i++) {
    const kind = ZONES[view.getUint8(o++)];
    const x = view.getFloat32(o); o += 4;
    const y = view.getFloat32(o); o += 4;
    const z = view.getFloat32(o); o += 4;
    const r = view.getUint8(o++) / 10;
    const start = view.getUint32(o); o += 4;
    const end = view.getUint32(o); o += 4;
    if (!kind || !Number.isFinite(x + y + z) || !r || end <= start) throw new Error('invalid infected zone');
    zones.push({ kind, x, y, z, r, start, end });
  }
  for (let i = 0; i < marked; i++) {
    const id = view.getUint16(o); o += 2;
    const kind = MARKS[view.getUint8(o++)];
    const end = view.getUint32(o); o += 4;
    if (!kind) throw new Error('invalid infected mark');
    marks.push({ id, kind, end });
  }
  return { type: INFECTED_STATE_TYPE, infected, zones, marks };
}
