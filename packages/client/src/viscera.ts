import * as THREE from 'three/webgpu';
import type { Gore } from './gore';
import type { QualityTier } from './quality';
import type { Wound } from './wounds';
import type { Opening } from './wound-surface';
import { Interior, readSocket } from './spill-interior';
import { SpillMotion, volumes } from './spill-motion';

export const SPILL_LIMITS = {
  low: { assemblies: 0, loose: 0, queries: 0 },
  medium: { assemblies: 2, loose: 1, queries: 12 },
  high: { assemblies: 4, loose: 3, queries: 24 },
};

export interface SpillWorld {
  ground: Gore['ground'];
  blocked?: (key: string, at: THREE.Vector3) => boolean;
  chunkSlots?: () => number;
  onLanding?: (at: THREE.Vector3) => void;
}

interface Site {
  id: number;
  region: Opening;
  attached: boolean;
  released: boolean;
}

interface Assembly {
  frame: { at: THREE.Vector3; up: THREE.Vector3; right: THREE.Vector3; out: THREE.Vector3 };
  surface: Interior;
  distant: boolean;
  shapes: ReturnType<typeof volumes>;
  motion?: SpillMotion;
  loose?: { at: THREE.Vector3; age: number; start: THREE.Vector3; end: THREE.Vector3 } | undefined;
  floor: THREE.Plane | null;
}

const v = () => new THREE.Vector3();
const sample = v();

/** The life owns the release opportunity. The wound owns the anatomy. Only visible,
 * admitted sites own constraints, posed skeleton references and render buffers. */
export class Viscera {
  readonly group = new THREE.Group();
  private sites = new Map<string, Site>();
  private spent = new Map<string, boolean>();
  private active = new Map<number, Assembly>();
  private pool: Interior[] = [];
  private material = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.42 });
  private limits: typeof SPILL_LIMITS[QualityTier];
  private detailed = new Set<number>();
  private queries = 0;

  constructor(tier: QualityTier, private extreme: boolean, private world?: SpillWorld, private camera?: THREE.Camera) {
    this.limits = SPILL_LIMITS[tier];
  }

  consider(key: string, id: number, region: Opening | undefined, stage: number, dead: boolean): void {
    if (!region || stage < 2) return;
    const attached = region === 'abdomen' && (stage === 3 || dead);
    const prev = this.sites.get(key);
    if (prev?.attached || (prev && !attached)) return;
    if (prev && prev.id !== id) this.detach(prev.id);
    this.sites.set(key, { id, region, attached, released: false });
  }

  private get looseCount() {
    let count = 0;
    for (const a of this.active.values()) if (a.loose) count++;
    return count;
  }

  get counts() {
    return { assemblies: this.detailed.size, loose: this.looseCount, queries: this.queries };
  }

  status(key: string) {
    const site = this.sites.get(key);
    if (!site) return;
    const a = this.active.get(site.id);
    const motion = a?.motion;
    return { id: site.id, region: site.region, state: site.released ? 'released' : site.attached ? 'attached' : 'exposed',
      detailed: this.detailed.has(site.id), points: motion && !motion.compact ? motion.chains.length * 6 : 0,
      touching: !!motion?.touching, asleep: !!motion?.asleep, loose: !!a?.loose, releases: this.spent.get(key) ? 1 : 0,
      skipped: this.spent.get(key) === false };
  }

  /** Only called on confirmed post-death contact, including a settle with no resident detail. */
  contact(key: string, allowed: boolean): boolean {
    const site = this.sites.get(key);
    if (!this.extreme || !site?.attached || this.spent.has(key)) return false;
    site.released = allowed && this.looseCount < Math.min(this.limits.loose, this.world?.chunkSlots?.() ?? Infinity);
    this.spent.set(key, site.released);
    return site.released;
  }

  prepare(wounds: Wound[], selected: Set<number>, alive: (key: string) => boolean | null,
    settled: ReadonlySet<string> | undefined): Set<string> {
    this.queries = 0;
    this.detailed.clear();
    const spills = new Set<string>();
    const candidates = new Map<number, Wound>();
    for (const w of wounds) {
      const site = this.sites.get(w.key);
      // A rig can be unloaded at the time of death. Keep its previously validated site.
      const region = w.patch?.opening ?? (!w.patch && site?.id === w.id ? site.region : undefined);
      this.consider(w.key, w.id, region, w.site?.stage ?? 0, alive(w.key) === false);
      if (selected.has(w.id) && w.patch?.opening) candidates.set(w.id, w);
    }
    // selectDetail supplies stable distance / age / ID order.
    for (const id of selected) {
      const w = candidates.get(id);
      if (!w || this.sites.get(w.key)?.id !== id || this.detailed.size >= this.limits.assemblies) continue;
      this.detailed.add(id);
    }
    for (const [key, site] of this.sites) {
      if (!this.detailed.has(site.id)) {
        this.detach(site.id);
        if (settled?.has(key) && alive(key) === false) this.contact(key, false);
      } else if (site.attached) spills.add(key);
    }
    return spills;
  }

  groundContact(id: number) {
    const a = this.active.get(id);
    const motion = a?.motion;
    if (!motion?.touching || !a?.floor || motion.compact) return;
    return a.floor.projectPoint(motion.contact, sample);
  }

  admitted(id: number) { return this.detailed.has(id); }

  private support(at: THREE.Vector3): THREE.Plane | null {
    if (!this.world || this.queries >= this.limits.queries) return null;
    this.queries++;
    const g = this.world.ground(at.x, at.y + 0.15, at.z, 2);
    if (!g || g.ny < 0.65) return null;
    const n = new THREE.Vector3(g.nx, g.ny, g.nz).normalize();
    return new THREE.Plane(n, -n.dot(sample.set(at.x, g.y, at.z)));
  }

  update(w: Wound, dt: number, dead: boolean, immersed: boolean): void {
    const site = this.sites.get(w.key);
    if (!site || site.id !== w.id || site.region !== w.patch?.opening) return;
    const resident = this.admitted(w.id) && !!w.rim;
    w.patch.mesh.userData.fabric.w = resident ? 0 : site.region === 'chest' ? 1 : 2;
    if (!resident || !w.rim || site.region !== 'abdomen') return;
    let a = this.active.get(w.id);
    if (!a) {
      const surface = this.pool.pop() ?? new Interior(this.material);
      this.group.add(surface.mesh);
      a = { surface, distant: false, frame: { at: v(), up: v(), right: v(), out: v() }, shapes: volumes(w.patch.rig), floor: null };
      this.active.set(w.id, a);
    }
    const { frame } = a;
    const body = a.shapes();
    const sleeping = a.motion?.asleep && (!a.loose || a.loose.age >= 0.29);
    const previousLoose = a.loose;
    readSocket(w.rim, frame);
    if (site.attached) {
      const blocked = immersed || this.world?.blocked?.(w.key, frame.at);
      const motion = a.motion ??= new SpillMotion(this.extreme);
      const ground = blocked ? null : this.support(frame.at);
      let valid = !!ground;
      // Reject a stale or discontinuous support before using a plane across a gap.
      if (ground && !motion.compact) {
        for (const chain of motion.chains) {
          for (const i of [2, 5]) {
            const point = chain[i]!;
            const check = this.support(point);
            if (!check || Math.abs(check.distanceToPoint(point) - ground.distanceToPoint(point)) > 0.045) valid = false;
          }
        }
      }
      if (motion.asleep && a.floor && ground && Math.abs(a.floor.constant - ground.constant) > 0.002) valid = false;
      a.floor = valid ? ground : null;
      motion.update(frame, a.floor, body, dt);
      if (a.loose) {
        const loose = a.loose;
        loose.age += dt;
        const support = !blocked && this.support(loose.end);
        if (!support || loose.age >= 20 || Math.abs(support.distanceToPoint(loose.end) - 0.017) > 0.015 ||
            this.looseCount > (this.world?.chunkSlots?.() ?? Infinity)) a.loose = undefined;
        else {
          if (loose.age >= 0.29 && loose.age - dt < 0.29) this.world?.onLanding?.(loose.end);
          const t = Math.min(1, loose.age / 0.29);
          loose.at.lerpVectors(loose.start, loose.end, t);
          loose.at.y = THREE.MathUtils.lerp(loose.start.y, loose.end.y, t * t);
        }
      }
      if (dt > 0 && dead && !blocked && motion.touching && a.floor && !this.spent.has(w.key) && this.extreme) {
        const end = motion.contact.clone();
        const landing = this.support(end);
        if (this.contact(w.key, !!landing) && landing) {
          end.addScaledVector(landing.normal, 0.017 - landing.distanceToPoint(end));
          const start = frame.at.clone().addScaledVector(frame.right, -0.012).addScaledVector(frame.out, 0.02);
          a.loose = { start, end, at: start.clone(), age: 0 };
        }
      }
    }
    // Hysteresis prevents a camera bob from repeatedly rebuilding the same mesh.
    // Crossing the boundary also redraws a sleeping body without waking its solver.
    const distance = a.distant ? 3.25 : 3.75;
    const distant = !!this.camera && frame.at.distanceToSquared(this.camera.position) > distance * distance;
    if (sleeping && a.motion?.asleep && a.loose === previousLoose && a.distant === distant) return;
    a.distant = distant;
    a.surface.draw(frame, !!w.patch.mesh.parent?.userData.decay, w.seed, a.floor, a.motion, body, site.released, a.loose?.at, distant);
  }

  detach(id: number): void {
    this.detailed.delete(id);
    const a = this.active.get(id);
    if (!a) return;
    a.surface.mesh.removeFromParent();
    this.pool.push(a.surface);
    this.active.delete(id);
  }

  retire(key: string, id: number): void {
    this.detach(id);
    if (this.sites.get(key)?.id === id) this.sites.delete(key);
  }

  forget(key: string): void {
    const site = this.sites.get(key);
    if (site) this.retire(key, site.id);
    this.spent.delete(key);
  }

  clear(): void {
    for (const id of this.active.keys()) this.detach(id);
    this.sites.clear();
    this.spent.clear();
    this.detailed.clear();
    this.queries = 0;
  }

  dispose(): void {
    this.clear();
    for (const surface of this.pool) surface.mesh.geometry.dispose();
    this.pool.length = 0;
    this.material.dispose();
    this.group.removeFromParent();
  }
}
