import { blocksShop } from './fort-space';
import {
  panelHP, panelSpan, SOCKETS, type Socket,
  BARRICADE_COST,
  BARRICADE_DISTANCE,
  BARRICADE_HALF_DEPTH as DEPTH,
  BARRICADE_HALF_SPAN,
  BARRICADE_HP,
  BARRICADE_LIMIT,
  crossingBarricade,
  facingBarricade,
  MessageType,
  PLAZA_MEDIC,
  PLAYER_RADIUS,
  poolSurfaceAt,
  REPAIR_COST,
  WATER_LEVEL,
  ZOMBIE_REACH,
  ZOMBIE_SHOP,
  type Barricade,
  type BarricadesMessage,
  type Simulation,
} from '@game/shared';

type Feet = Pick<Barricade, 'x' | 'y' | 'z'>;
type Attacker = Feet & { id?: number; yaw: number; biteAt: number; nextBite: number };
type Send = (id: number, message: BarricadesMessage) => void;

/** Reject panel overlaps on both local axes of both panels, including thin end-on crossings. */
function separated(a: Barricade, b: Barricade): boolean {
  const c = Math.cos(a.yaw);
  const s = Math.sin(a.yaw);
  const along = Math.abs(Math.cos(a.yaw - b.yaw));
  const across = Math.abs(Math.sin(a.yaw - b.yaw));
  const x = a.x - b.x;
  const z = a.z - b.z;
  return Math.abs(x * c - z * s) > BARRICADE_HALF_SPAN * (1 + along) + DEPTH * across ||
    Math.abs(x * s + z * c) > DEPTH * (1 + along) + BARRICADE_HALF_SPAN * across;
}

/** Require supported, level ground along the whole panel, a clear path to it and no intersection with scenery or cars. */
function clearSite(sim: Simulation, p: Feet, panel: Barricade): boolean {
  const { x, z, yaw } = panel;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const world = sim.physics;
  if (world.raycast(p.x, p.y + 0.9, p.z, -s, 0, -c, BARRICADE_DISTANCE)) return false;
  const y = world.roadAt(x, z, p.y);
  panel.y = y;
  if (Math.abs(y - p.y) > 0.3) return false;
  if (!supported(sim, panel)) return false;
  // Like the existing rotor clearance test, ignore players but include static walls and parked vehicles.
  return !world.airBlocked(-1, { x: BARRICADE_HALF_SPAN, y: 0.6, z: DEPTH }, x, y + 0.76, z,
    { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) });
}

function supported(sim: Simulation, panel: Barricade): boolean {
  const { x, y, z, yaw } = panel;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const world = sim.physics;
  for (let i = -4; i <= 4; i++) {
    const offset = i * BARRICADE_HALF_SPAN / 4;
    const px = x + c * offset;
    const pz = z - s * offset;
    const hit = world.raycast(px, y + 0.5, pz, 0, -1, 0, 0.65, () => true);
    if (!hit || Math.abs(hit.t - 0.5) > 0.14 || y + 0.5 - hit.t < (poolSurfaceAt(px, pz) ?? WATER_LEVEL)) return false;
  }
  return true;
}

export class Barricades {
  readonly panels: Barricade[] = [];
  revision = 0;
  onStrike?: (panel: Barricade, attacker: number, tick: number) => void;
  blocksGear?: (panel: Barricade) => boolean;
  private next = 1;

  overlaps(x: number, y: number, z: number, radius = PLAYER_RADIUS): boolean {
    return this.panels.some(p => !p.open && Math.abs(y - p.y) < 1.5 &&
      Math.abs((x - p.x) * Math.cos(p.yaw) - (z - p.z) * Math.sin(p.yaw)) < panelSpan(p) + radius &&
      Math.abs((x - p.x) * Math.sin(p.yaw) + (z - p.z) * Math.cos(p.yaw)) < DEPTH + radius);
  }
  private changed = false;
  private readonly newcomers = new Set<number>();

  /** First connection and resume both need the baseline, even if nothing else has changed. */
  join(id: number): void {
    this.newcomers.add(id);
  }

  flush(ids: Iterable<number>, send: Send): void {
    if (!this.changed && !this.newcomers.size) return;
    const event = { type: MessageType.Barricades, panels: this.panels } as const;
    for (const id of this.changed ? ids : this.newcomers) send(id, event);
    this.newcomers.clear();
    this.changed = false;
  }

  /** Recheck only when chunks fell, never on a timer or just because nobody is nearby. */
  checkSupport(sim: Simulation): void {
    for (let i = this.panels.length - 1; i >= 0; i--) {
      if (this.panels[i]!.socket || supported(sim, this.panels[i]!)) continue;
      this.panels.splice(i, 1);
      this.changed = true; this.revision++;
    }
  }

  change(): void { this.changed = true; this.revision++; }

  remove(piece: Barricade): void {
    const i = this.panels.indexOf(piece);
    if (i < 0) return;
    this.panels.splice(i, 1);
    this.change();
  }

  private add(panel: Barricade): void {
    this.panels.push(panel);
    do { this.next = this.next === 65535 ? 1 : this.next + 1; } while (this.panels.some(p => p.id === this.next));
    this.change();
  }

  mount(s: Socket): void {
    const panel = { id: this.next, x: Math.fround(s.x), y: 0, z: Math.fround(s.z), yaw: Math.fround(s.yaw), socket: s.id, hp: 0 };
    panel.hp = panelHP(panel);
    this.add(panel);
  }

  reset(): void {
    if (this.panels.length) { this.changed = true; this.revision++; }
    this.panels.length = 0;
  }

  /** The request names a panel to repair or zero to build. Never turn a stale 15-scrap repair into a 40-scrap build. */
  build(sim: Simulation, p: Feet, yaw: number, repairId: number, infected: Iterable<Feet & { health: number }>, fund: { spend(cost: number): boolean }) {
    const front = facingBarricade(this.panels, p, yaw);
    if ((front?.id ?? 0) !== repairId) return 'BarricadeMoved';
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    if (front) {
      if (front.socket) return 'BarricadeMoved';
      if (front.hp === BARRICADE_HP) return 'BarricadeFull';
      const distance = ((p.x - front.x) * Math.sin(front.yaw) + (p.z - front.z) * Math.cos(front.yaw)) / Math.cos(yaw - front.yaw);
      if (sim.physics.raycast(p.x, p.y + 0.9, p.z, -s, 0, -c, distance)) return 'BarricadeBlocked';
      if (!fund.spend(REPAIR_COST)) return 'ScrapPoor';
      front.hp = BARRICADE_HP;
      this.changed = true; this.revision++;
      return 'Repaired';
    }
    // Match the float32 transform used for client movement prediction.
    const panel: Barricade = { id: this.next, x: Math.fround(p.x - s * BARRICADE_DISTANCE), y: p.y, z: Math.fround(p.z - c * BARRICADE_DISTANCE), yaw: Math.fround(yaw), hp: BARRICADE_HP };
    if (!clearSite(sim, p, panel)) return 'BarricadeBlocked';
    panel.y = Math.fround(panel.y);
    if (this.panels.some((b) => Math.abs(panel.y - b.y) < 1.4 && !separated(panel, b) && !separated(b, panel))) return 'BarricadeBlocked';
    const overlaps = (pt: { x: number; z: number }, pad: number): boolean => {
      const x = pt.x - panel.x;
      const z = pt.z - panel.z;
      return Math.abs(x * c - z * s) < BARRICADE_HALF_SPAN + pad && Math.abs(x * s + z * c) < DEPTH + pad;
    };
    if (overlaps(PLAZA_MEDIC, 1.65) || ZOMBIE_SHOP.some((spot) => overlaps(spot, 0.9))) return 'BarricadeBlocked';
    for (const player of sim.players.values()) {
      if (Math.abs(player.y - panel.y) < 1.5 && overlaps(player, PLAYER_RADIUS)) return 'BarricadeBlocked';
    }
    for (const z of infected) {
      if (z.health > 0 && Math.abs(panel.y - z.y) < 1.4 && overlaps(z, 0.25)) return 'BarricadeOccupied';
    }
    if (blocksShop(panel) || this.blocksGear?.(panel)) return 'RouteBlocked';
    if (this.panels.length >= BARRICADE_LIMIT) return 'PanelLimit';
    if (!fund.spend(BARRICADE_COST)) return 'ScrapPoor';
    this.add(panel);
    return 'Built';
  }

  blocked(a: Feet, b: Feet, ignore?: Barricade): boolean {
    if (!this.panels.length) return false;
    return !!crossingBarricade(ignore ? this.panels.filter(p => p !== ignore) : this.panels, a, b.x, b.y, b.z, Infinity);

  }

  /** Stop a charge or lunge at the nearest panel and chew through it on the attacker's own cooldown. */
  attack(z: Attacker, tx: number, tz: number, tick: number, wave: number, brute = false): boolean {
    if (!this.panels.length) return false;
    const close = (tx - z.x) ** 2 + (tz - z.z) ** 2 <= ZOMBIE_REACH ** 2;
    const reach = z.biteAt ? ZOMBIE_REACH * 1.5 : close ? ZOMBIE_REACH : 0.8;
    const panel = crossingBarricade(this.panels, z, tx, z.y, tz, reach);
    if (!panel) return false;
    z.yaw = Math.atan2(z.x - tx, z.z - tz);
    z.biteAt = 0;
    if (tick >= z.nextBite) {
      z.nextBite = tick + 26;
      if (panel.socket && SOCKETS[panel.socket - 1]?.kind === 'board') panel.hit = true;
      if (z.id) this.onStrike?.(panel, z.id, tick);
      panel.hp -= (14 + Math.min(wave, 16)) * (brute ? 3 : 1);
      if (panel.hp <= 0) this.panels.splice(this.panels.indexOf(panel), 1);
      this.changed = true; this.revision++;
    }
    return true;
  }
}
