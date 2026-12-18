import { poolSurfaceAt, RECALL_INTERVAL, RECALL_SITES, STANDING_HEIGHT, WATER_LEVEL, type RecallSite, type Simulation, type WalkNode } from '@game/shared';
import type { Barricades } from './barricades';
import type { Feet } from './rescue-ground';
import { streetWalk } from './street-walk';

type Point = Pick<Feet, 'x' | 'z'>;
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
const separation = 20;
const maxWalk = 65;

export class RecallSites {
  constructor(private readonly sim: Simulation, private readonly nodes: readonly WalkNode[],
    private readonly panels: Barricades, private readonly safe: (at: Feet, tick: number) => boolean) {}

  /** Probe from just above the sidewalk so a roof or vehicle cannot become
   * the landing. standingAt checks the standing capsule against live solids. */
  private landing(x: number, z: number, tick: number): Feet | undefined {
    const { feet, clear } = this.sim.physics.standingAt(x, z, 0.4);
    if (!clear || feet === null || Math.abs(feet) > 0.18 || feet <= (poolSurfaceAt(x, z) ?? WATER_LEVEL)) return;
    const at = { x, y: Math.fround(feet), z };
    if (!this.safe(at, tick) || this.panels.overlaps(x, at.y, z)) return;
    for (const p of this.sim.players.values()) {
      if (Math.abs(p.y - at.y) < STANDING_HEIGHT && distance(p, at) < 1.2) return;
    }
    return at;
  }

  /** An indoor squad can leave by a doorway or stairs. Check the street leg from
   * its nearest sidewalk corner rather than casting through an exterior wall. */
  private approach(p: Feet & { vehicle: number }) {
    if (Math.abs(p.y) <= (p.vehicle ? 1.8 : 0.35) && !this.sim.layout.buildings.some(b =>
      Math.abs(p.x - b.x) <= b.w / 2 && Math.abs(p.z - b.z) <= b.d / 2)) {
      return { from: p, vehicle: p.vehicle, remaining: maxWalk };
    }
    let corner: WalkNode | undefined;
    let nearest = 22;
    for (const n of this.nodes) {
      const d = distance(p, n);
      if (n.edges.length && d < nearest) { corner = n; nearest = d; }
    }
    if (corner) return { from: { x: corner.x, y: 0, z: corner.z }, vehicle: 0, remaining: maxWalk - nearest };
  }

  private connects(a: Feet, b: Feet, vehicle: number, remaining: number): boolean {
    if (distance(a, b) > remaining) return false;
    const walk = (from: Feet, to: Feet) => streetWalk(this.sim, this.panels, from, to, vehicle);
    if (walk(a, b)) return true;
    if (Math.abs(a.x - b.x) + Math.abs(a.z - b.z) > remaining) return false;
    for (const via of [{ x: a.x, y: 0, z: b.z }, { x: b.x, y: 0, z: a.z }]) {
      if (walk(a, via) && walk(via, b)) return true;
    }
    return false;
  }

  /** Pick only unfilled slots. Rotate the preferred street each visit without
   * drawing from the combat RNG. All distance exclusions apply to the whole squad. */
  place(tick: number, wave: number, standing: ReadonlySet<number>, existing: readonly RecallSite[], drop: Point | undefined): RecallSite[] {
    if (existing.length >= RECALL_SITES) return [];
    const players = [...standing].map(id => this.sim.players.get(id)).filter(p => p !== undefined);
    const starts = players.map(p => this.approach(p)).filter(a => a !== undefined);
    if (!starts.length) return [];
    const angle = wave / RECALL_INTERVAL * Math.PI / 2;
    const options: { node: WalkNode; score: number }[] = [];
    for (const n of this.nodes) {
      if (!n.edges.length || (drop && distance(drop, n) < 8) || existing.some(other => distance(n, other) < separation)) continue;
      let closest = players[0]!, d = Infinity;
      for (const p of players) {
        const gap = distance(n, p);
        if (gap < d) { closest = p; d = gap; }
      }
      if (d < 30 || d > 60) continue;
      const along = (n.x - closest.x) * Math.cos(angle) + (n.z - closest.z) * Math.sin(angle);
      options.push({ node: n, score: Math.abs(d - 42) - along * 0.35 });
    }
    const added: RecallSite[] = [];
    for (const { node } of options.sort((a, b) => a.score - b.score)) {
      if (added.some(other => distance(node, other) < separation)) continue;
      const at = this.landing(Math.fround(node.x), Math.fround(node.z), tick);
      if (!at || !starts.some(s => this.connects(s.from, at, s.vehicle, s.remaining))) continue;
      added.push({ id: existing.length + added.length + 1, ...at, player: 0 });
      if (existing.length + added.length === RECALL_SITES) break;
    }
    return added;
  }

  /** Recheck support and obstructions at completion. An infected crowd alone
   * cannot block the return. Search on the station's side of walls and panels. */
  spawn(site: RecallSite, tick: number): Feet | undefined {
    for (const radius of [1.5, 2.5, 4, 6]) {
      for (let i = 0; i < 8; i++) {
        const x = site.x + radius * Math.cos(i * Math.PI / 4), z = site.z + radius * Math.sin(i * Math.PI / 4);
        const at = this.landing(x, z, tick);
        if (at && streetWalk(this.sim, this.panels, site, at, 0)) return at;
      }
    }
    return;
  }
}
