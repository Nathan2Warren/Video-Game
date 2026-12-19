import {
  barricadeObstruction, barricadeSite, barricadeSupported, panelHP, panelSpan, panelStyle, SANDBAG_COST, type Socket, type FortSite, type PanelStyle,
  BARRICADE_COST,
  BARRICADE_HALF_DEPTH as DEPTH,
  BARRICADE_HP,
  BARRICADE_LIMIT,
  crossingBarricade,
  facingBarricade,
  MessageType,
  PLAYER_RADIUS,
  REPAIR_COST,
  ZOMBIE_REACH,
  type Barricade,
  type BarricadesMessage,
  type Simulation,
} from '@game/shared';

type Feet = Pick<Barricade, 'x' | 'y' | 'z'>;
type Attacker = Feet & { id?: number; yaw: number; biteAt: number; nextBite: number };
type Send = (id: number, message: BarricadesMessage) => void;

export class Barricades {
  readonly panels: Barricade[] = [];
  revision = 0;
  onStrike?: (panel: Barricade, attacker: number, tick: number) => void;
  blocksGear?: (panel: Barricade) => boolean;
  private next = 1;

  overlaps(x: number, y: number, z: number, radius = PLAYER_RADIUS): boolean {
    return this.panels.some(p => !p.open && p.style !== 'ladder' && Math.abs(y - p.y) < 1.5 &&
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
      if (this.panels[i]!.socket || barricadeSupported(sim, this.panels[i]!)) continue;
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

  mount(s: Socket | FortSite, style?: PanelStyle): void {
    const panel: Barricade = { id: this.next, x: Math.fround(s.x), y: 'y' in s ? Math.fround(s.y) : 0, z: Math.fround(s.z), yaw: Math.fround(s.yaw), socket: s.id, hp: 0 };
    if (style) panel.style = style;
    if ('y' in s) {
      panel.half = s.half;
      panel.sill = s.sill;
      panel.height = s.height;
    }
    panel.hp = panelHP(panel);
    this.add(panel);
  }

  reset(): void {
    if (this.panels.length) { this.changed = true; this.revision++; }
    this.panels.length = 0;
  }

  /** The request names a panel to repair or zero to build. Never turn a stale 15-scrap repair into a 40-scrap build. */
  build(sim: Simulation, p: Feet, yaw: number, repairId: number, infected: Iterable<Feet & { health: number }>, fund: { spend(cost: number): boolean }, sandbags = false) {
    const front = facingBarricade(this.panels, p, yaw);
    if ((front?.id ?? 0) !== repairId) return 'BarricadeMoved';
    if (front) {
      const c = Math.cos(yaw), s = Math.sin(yaw);
      if (front.socket) return 'BarricadeMoved';
      if (front.hp === BARRICADE_HP) return 'BarricadeFull';
      const distance = ((p.x - front.x) * Math.sin(front.yaw) + (p.z - front.z) * Math.cos(front.yaw)) / Math.cos(yaw - front.yaw);
      if (sim.physics.raycast(p.x, p.y + 0.9, p.z, -s, 0, -c, distance)) return 'BarricadeBlocked';
      if (!fund.spend(REPAIR_COST)) return 'ScrapPoor';
      front.hp = BARRICADE_HP;
      this.changed = true; this.revision++;
      return 'Repaired';
    }
    const panel = barricadeSite(p, yaw, this.next);
    const blocked = barricadeObstruction(sim, p, panel, this.panels, infected);
    if (blocked) return blocked;
    if (this.blocksGear?.(panel)) return 'RouteBlocked';
    if (this.panels.length >= BARRICADE_LIMIT) return 'PanelLimit';
    if (sandbags) panel.style = 'sandbags';
    if (!fund.spend(sandbags ? SANDBAG_COST : BARRICADE_COST)) return 'ScrapPoor';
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
      if (panelStyle(panel) === 'board') panel.hit = true;
      if (z.id) this.onStrike?.(panel, z.id, tick);
      panel.hp -= (14 + Math.min(wave, 16)) * (brute ? 3 : 1);
      if (panel.hp <= 0) this.panels.splice(this.panels.indexOf(panel), 1);
      this.changed = true; this.revision++;
    }
    return true;
  }
}
