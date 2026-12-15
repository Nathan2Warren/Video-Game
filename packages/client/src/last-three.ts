import { CAUSEWAY, CITY, HARBOR_KEY, HARBOR_AVENUES_X, HARBOR_STREETS_Z, LANTERN_BRIDGE, SUPPLY_SITES, TICK_HZ, ZOMBIE_LOOK, type PedSnapshot, type ZombieStateMessage } from '@game/shared';
import { Chain, type Bus } from './audio/chain';
import { placement, PROFILES, type Listener } from './audio/spatial';

export type Contact = Pick<PedSnapshot, 'x' | 'z' | 'health' | 'look'> & { y?: number };

const shops = new Map<string, string>(SUPPLY_SITES.map(site => [site.building, site.name]));
const buildings = CITY.buildings.filter(b => shops.has(b.id) || b.id === 'bank');
const inside = (site: typeof HARBOR_KEY, p: Contact) =>
  p.x >= site.west && p.x <= site.east && p.z >= site.north && p.z <= site.south;

/** Use authored footprints and street axes. Never call the north bridge the causeway. */
export function approachName(p: Contact, y: number): string {
  if (inside(CAUSEWAY, p)) return 'South causeway';
  if (inside(LANTERN_BRIDGE, p)) return 'Lantern Bridge';
  const level = (p.y ?? 0) - y;
  const floor = level > 1.8 ? 'above' : level < -1.8 ? 'below' : '';
  if (!inside(HARBOR_KEY, p)) return floor;
  const site = buildings.find(b => Math.abs(p.x - b.x) <= b.w / 2 && Math.abs(p.z - b.z) <= b.d / 2);
  let name = site?.id === 'bank' ? 'Bank entrance' : site && shops.get(site.id);
  if (!name) {
    const avenues = ['West avenue', 'Beach avenue'];
    const streets = ['North shore', 'Middle street', 'South shore'];
    let best = Math.abs(p.x);
    name = 'Central avenue';
    for (const [i, x] of HARBOR_AVENUES_X.entries()) {
      if (Math.abs(p.x - x) < best) { best = Math.abs(p.x - x); name = avenues[i]!; }
    }
    for (const [i, z] of HARBOR_STREETS_Z.entries()) {
      if (Math.abs(p.z - z) < best) { best = Math.abs(p.z - z); name = streets[i]!; }
    }
  }
  return floor ? name + ' · ' + floor : name;
}

export function nearestInfected(peds: readonly Contact[], x: number, z: number): Contact | undefined {
  let nearest: Contact | undefined;
  let best = Infinity;
  for (const p of peds) {
    if (p.look < ZOMBIE_LOOK || p.health <= 0) continue;
    const d = (p.x - x) ** 2 + (p.z - z) ** 2;
    if (d < best) { best = d; nearest = p; }
  }
  return nearest;
}

/** Arm on the live transition, never a late join or resumed baseline. Await a real nearby snapshot. */
export class LastThree {
  private armed = false;
  private sounded = false;
  private until = 0;

  observe(before: ZombieStateMessage | null, now: ZombieStateMessage | null): void {
    if (!now?.joined || now.phase !== 'wave' || !before?.joined || before.phase !== 'wave' ||
        now.squad.runId !== before.squad.runId || now.wave !== before.wave) {
      this.armed = this.sounded = false;
      this.until = 0;
      return;
    }
    if (now.left > 3) this.armed = false;
    else if (before.left > 3 && now.left && !this.sounded) this.armed = true;
  }

  update(state: ZombieStateMessage | null, tick: number, peds: readonly Contact[], listener: Listener, bus?: Bus): boolean {
    if (!this.armed || state?.trail || !state?.joined) return tick < this.until;
    const p = nearestInfected(peds, listener.x, listener.z);
    if (!p) return false;
    this.armed = false;
    this.sounded = true;
    this.until = tick + 2 * TICK_HZ;
    if (bus) rattle(bus, listener, { x: p.x, z: p.z, y: p.y ?? 0 });
    return true;
  }
}

/** Three dry, uneven clicks through the existing positional effects mix. */
function rattle(bus: Bus, listener: Listener, at: Pick<Listener, 'x' | 'y' | 'z'>): void {
  const rate = 24000;
  const buffer = bus.ctx.createBuffer(1, rate / 2, rate);
  const samples = buffer.getChannelData(0);
  let seed = 1915;
  for (const start of [0, 0.12, 0.28]) {
    for (let i = 0; i < rate / 6; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const t = i / rate;
      const index = Math.round(start * rate) + i;
      samples[index] = samples[index]! + Math.exp(-34 * t) * (seed / 0x100000000 - 0.5 + 0.3 * Math.sin(3900 * t));
    }
  }
  const chain = new Chain(bus, 0.12);
  chain.place(placement(listener, at, PROFILES.impact), 0.72);
  const source = bus.ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(chain.input);
  source.onended = () => { source.disconnect(); chain.dispose(); };
  source.start();
}
