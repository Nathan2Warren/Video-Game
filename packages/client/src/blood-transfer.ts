import * as THREE from 'three/webgpu';
import { containsAnchor, type DamageReceiver, type SupportBounds } from './damage-receiver';
import { Panels, type FixedLookup } from './contact-receivers';
import { TransferMarks, type Print } from './transfer-marks';
import { poolLifetime } from './pool-aging';
import { WetPools } from './wet-pools';
import { SPILL_LIMITS } from './viscera';
import { GROUND_LIFT, type CastRay, type GorePolicy } from './gore';

const v = () => new THREE.Vector3();
const up = new THREE.Vector3(0, 1, 0);
const forward = new THREE.Vector3(0, 0, 1);
const sole = [1, 0.65, 0.35, 0.15];
interface Carrier {
  at: THREE.Vector3;
  seen: boolean;
  loaded: number;
  remaining: number;
  distance: number;
  down: boolean;
  surface?: DamageReceiver | undefined;
  last?: THREE.Vector3;
}
interface Contact { at: THREE.Vector3; normal: THREE.Vector3; receiver: DamageReceiver }

/** Render-independent contact state. Only originals in the pool layer can supply a carrier. */
export class BloodTransfer {
  onPrint?: (at: THREE.Vector3) => void;
  readonly pools: WetPools;
  readonly marks: TransferMarks;
  readonly panels = new Panels();
  readonly extreme: boolean;
  private carriers = new Map<string, Carrier>();
  private pending: { at: THREE.Vector3; dir: THREE.Vector3 }[] = [];
  private limit: number;
  private now = 0;
  private skipped = 0;
  private queries = 0;
  private dt = 0;

  constructor(policy: GorePolicy, private cast: CastRay, private fixed: FixedLookup, pixels: ArrayLike<number>) {
    const high = policy.tier === 'high';
    this.extreme = policy.setting === 'extreme';
    this.limit = SPILL_LIMITS[policy.tier].queries;
    this.pools = new WetPools(fixed, pixels, poolLifetime(policy));
    this.marks = new TransferMarks(high ? 80 : 32, policy.profile!.fade);
  }

  begin(dt: number, used: number) {
    this.dt = dt;
    this.now += dt;
    this.queries = used;
    this.pools.clear();
    if (dt > 0.25) this.breakPaths();
    for (const c of this.carriers.values()) {
      c.seen = false;
      if (this.now - c.loaded >= 8) c.remaining = 0;
    }
  }

  finish() {
    this.panels.sweep();
    for (const [id, c] of this.carriers) if (!c.seen) this.carriers.delete(id);
    for (const p of this.pending) this.wall(p.at, p.dir, 1.6, 'splash');
    this.pending.length = 0;
    this.redraw();
  }

  redraw() { this.marks.draw(this.now, r => this.panels.owns(r)); }

  reserveQuery() {
    if (this.queries >= this.limit) return false;
    this.queries++;
    return true;
  }

  private take() {
    if (this.reserveQuery()) return true;
    this.skipped++;
    return false;
  }

  get active() {
    if (this.pools.count || this.pending.length || this.marks.items.some(m => m.receiver.localToWorld)) return true;
    for (const c of this.carriers.values()) if (c.remaining > 0) return true;
    return false;
  }

  private carrier(id: string, at: THREE.Vector3, speed = 12) {
    let c = this.carriers.get(id);
    if (!c || c.at.distanceTo(at) > Math.max(0.35, speed * this.dt + 0.1)) {
      c = { at: at.clone(), seen: true, loaded: -Infinity, remaining: 0, distance: 0, down: false };
      this.carriers.set(id, c);
    }
    c.seen = true;
    return c;
  }

  unsupported(x: number, y: number, z: number) {
    return !this.fixed(v().set(x, y, z));
  }

  private floor(at: THREE.Vector3): Contact | undefined {
    if (!this.take()) return;
    const hit = this.cast(at.x, at.y + 0.06, at.z, 0, -1, 0, 0.111);
    if (!hit || hit.ny < 0.65 || Math.abs(hit.t - 0.06) > 0.05) return;
    const point = at.clone().setY(at.y + 0.06 - hit.t);
    const receiver = this.fixed(point);
    if (receiver && !receiver.localToWorld) return { at: point, normal: v().set(hit.nx, hit.ny, hit.nz), receiver };
  }

  private stamp(kind: Print, floor: Contact, dir: THREE.Vector3, width: number, length: number, strength: number) {
    const { normal, receiver, at } = floor;
    const right = v().crossVectors(dir, normal).normalize();
    if (!right.lengthSq()) return;
    const along = v().crossVectors(normal, right);
    const center = at.clone().addScaledVector(normal, normal.y > 0.65 ? GROUND_LIFT + 0.012 : 0.006);
    const matrix = new THREE.Matrix4().makeBasis(right.multiplyScalar(width), along.multiplyScalar(length), normal).setPosition(center);
    this.marks.add({ kind, receiver, matrix, born: this.now, strength });
    if (kind === 'sole') this.onPrint?.(at);
  }

  private load(c: Carrier, amount: number) {
    c.loaded = this.now;
    c.remaining = amount;
    c.distance = 0;
  }

  /** Pose samples include the raised phase. A resting sole can load but never reprints in place. */
  foot(id: string, at: THREE.Vector3, dir: THREE.Vector3, planted = true) {
    const c = this.carrier(id, at);
    c.at.copy(at);
    const possible = planted && this.pools.sample(at);
    const floor = planted && (possible || c.remaining) ? this.floor(at) : undefined;
    if (floor && possible && this.pools.sample(floor.at, floor.receiver)) {
      this.load(c, sole.length);
      c.last = floor.at;
    } else if (floor && !c.down && c.remaining && (!c.last || c.last.distanceTo(at) > 0.15)) {
      const strength = sole[sole.length - c.remaining]!;
      c.remaining--;
      c.last = floor.at;
      this.stamp('sole', floor, dir, 0.135, 0.292, strength);
    }
    c.down = !!floor;
  }

  /** Search the clipped mask along the whole sweep, even if both ends missed the pool. Validate
   * candidate pickups and every interval against the road. Never repay skipped travel. */
  wheel(id: string, at: THREE.Vector3, width: number) {
    this.trail(id, at, 'tread', width, false);
  }

  drag(id: string, at: THREE.Vector3, fresh: boolean) {
    this.trail(id, at, 'drag', 0.174, fresh);
  }

  private trail(id: string, at: THREE.Vector3, kind: 'drag' | 'tread', width: number, fresh: boolean) {
    const wheel = kind === 'tread';
    const c = this.carrier(id, at, wheel ? 72 : 10);
    if (!this.pools.count && !fresh && !c.remaining) {
      c.at.copy(at);
      c.down = false;
      c.distance = 0;
      return;
    }
    const start = c.at.clone();
    c.at.copy(at);
    const distance = start.distanceTo(at);
    const reach = wheel ? 6 : 1.5;
    const step = wheel ? 0.375 : 0.15;
    const dir = v().subVectors(at, start).normalize();
    const point = v();
    let from = 0;
    let hit = -1;
    let pickup: Contact | undefined;
    // Most paths require no physics query at all. A single verified exit supplies the wheel.
    if (this.pools.count) {
      const parts = wheel ? Math.ceil(distance / 0.025) : 0;
      for (let i = parts; i >= 0; i--) {
        const d = parts ? distance * i / parts : distance;
        point.copy(start).addScaledVector(dir, d);
        if (!this.pools.sample(point)) continue;
        const floor = this.floor(point);
        if (floor && this.pools.sample(floor.at, floor.receiver)) {
          hit = d;
          pickup = floor;
          if (wheel) c.surface = floor.receiver;
          break;
        }
        if (!floor) break;
      }
    }
    if (hit >= 0 && wheel) {
      this.load(c, reach);
      from = hit;
    }
    if (!wheel) {
      const floor = pickup ?? ((fresh || c.remaining) && this.floor(at));
      if (!floor || (c.surface && c.surface !== floor.receiver)) {
        c.distance = 0;
        c.down = false;
      }
      if (!floor) return;
      c.surface = floor.receiver;
      if (fresh || hit >= 0) {
        c.loaded = this.now;
        c.remaining = reach;
      }
      if (!c.down) from = distance;
      c.down = true;
    }
    if (!c.remaining || distance <= 1e-6) return;
    while (from < distance - 1e-7 && c.remaining > 1e-7) {
      const delta = Math.min(step - c.distance, distance - from, c.remaining);
      from += delta;
      c.distance += delta;
      if (!fresh && !(hit >= 0 && !wheel)) c.remaining = Math.max(0, c.remaining - delta);
      if (c.remaining < 1e-6) c.remaining = 0;
      if (c.distance < step - 1e-6) break;
      c.distance = 0;
      point.copy(start).addScaledVector(dir, from - step / 2);
      const floor = this.floor(point);
      if (!floor || floor.receiver !== c.surface) {
        c.surface = floor?.receiver;
        if (!floor) {
          c.remaining = 0;
          break;
        }
        continue;
      }
      const strength = Math.min(1, (c.remaining + step / 2) / reach);
      this.stamp(kind, floor, dir, width, step * (wheel ? 1 : 1.21), strength);
    }
  }

  /** A single call per confirmed group. Resolve after primary contacts, against this frame's panels. */
  splash(at: readonly number[], dir: readonly number[]) {
    if (this.extreme && this.pending.length < this.limit) this.pending.push({ at: v().fromArray(at), dir: v().fromArray(dir).normalize() });
  }

  hand(id: string, at: THREE.Vector3, fresh: boolean) {
    if (!this.extreme) return;
    const c = this.carrier(id, at);
    const dir = v().subVectors(at, c.at);
    const previous = c.at.clone();
    c.at.copy(at);
    const ground = this.pools.sample(at) && this.floor(at);
    if (fresh || (ground && this.pools.sample(ground.at, ground.receiver))) this.load(c, 1);
    else if (c.remaining && dir.length() > 0.003 && this.wall(previous, dir.clone().normalize(), dir.length() + 0.035, 'hand')) c.remaining = 0;
  }

  private wall(at: THREE.Vector3, dir: THREE.Vector3, max: number, kind: 'hand' | 'splash') {
    if (!this.take()) return false;
    const fixed = this.cast(at.x, at.y, at.z, dir.x, dir.y, dir.z, max);
    const size = kind === 'hand' ? 0.162 : 0.105;
    const height = size * 1.32;
    if (this.panels.size && !this.take()) return false;
    const face = this.panels.trace(at, dir, fixed?.t ?? max, height / 2);
    if (face) {
      if (!face.fits || (kind === 'hand' && face.panel.material === 'glass')) return false;
      this.stamp(kind, { at: face.point, normal: forward, receiver: face.panel }, up, size, height, 1);
      return true;
    }
    if (!fixed || fixed.t <= 0 || Math.abs(fixed.ny) > 0.35) return false;
    const point = at.clone().addScaledVector(dir, fixed.t);
    const normal = v().set(fixed.nx, fixed.ny, fixed.nz);
    const receiver = this.fixed(point);
    if (!receiver || receiver.localToWorld) return false;
    const side = v().crossVectors(up, normal).normalize();
    for (const x of [-1, 1]) for (const y of [-1, 1]) {
      if (!this.take()) return false;
      const p = point.clone().addScaledVector(normal, 0.04).addScaledVector(side, x * size / 2).addScaledVector(up, y * height / 2);
      const check = this.cast(p.x, p.y, p.z, -normal.x, -normal.y, -normal.z, 0.08);
      if (!check || Math.abs(check.t - 0.04) > 0.012) return false;
    }
    this.stamp(kind, { at: point, normal, receiver }, up, size, height, 1);
    return true;
  }

  retire(source: string) {
    for (const key of this.carriers.keys()) {
      if (key === source || key.startsWith(source + '/') || key.startsWith(source + '~') || key.startsWith(source + '^')) this.carriers.delete(key);
    }
  }

  breakPaths() {
    this.carriers.clear();
    this.pending.length = 0;
  }

  invalidate(boxes: readonly SupportBounds[]) {
    const p = v();
    const items = this.marks.items;
    for (let i = items.length - 1; i >= 0; i--) {
      const d = items[i]!;
      if (!d.receiver.localToWorld && boxes.some(box => containsAnchor(box, p.setFromMatrixPosition(d.matrix)))) items.splice(i, 1);
    }
    this.pools.clear();
    this.redraw();
    this.breakPaths();
  }

  clear() {
    this.breakPaths();
    this.marks.clear();
    this.pools.clear();
    this.panels.clear();
    this.queries = this.skipped = this.now = 0;
  }

  get counts() {
    const count = (kind: Print) => this.marks.items.filter(m => m.kind === kind).length;
    return { marks: this.marks.items.length, soles: count('sole'), tracks: count('tread'), smears: count('drag'),
      hands: count('hand'), splashes: count('splash'), wet: this.pools.count, panels: this.panels.size,
      loads: Array.from(this.carriers.values()).filter(c => c.remaining > 0).length, queries: this.queries, skipped: this.skipped };
  }
}
