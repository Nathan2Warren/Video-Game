import type { Object3D } from 'three/webgpu';
import { DamageEvents, type DamageGroup, type DamageLife } from './damage-events';
import { buildRig, type Rig } from './ragdoll/rig';
import type { Ragdolls } from './ragdoll/ragdolls';
import type { WoundBodies, Wounds } from './wounds';
import type { Gore } from './gore';
import { zonePart, type Dismember } from './dismember';
import type { DamageSounds } from './audio/damage-sounds';
import type { HitReactions } from './hit-reactions';

type Direction = readonly [number, number, number];

/** The development path owns life state but borrows all the world's existing renderers. */
export class DamagePreview implements WoundBodies {
  readonly events: DamageEvents;
  private seatedRigs = new WeakMap<Object3D, Rig | null>();
  private lastPhase?: string;
  paused = false;
  private groups = 0;
  private recent: { tick: number; index: number; target: number; region: number | 'head'; big: boolean }[] = [];
  private contacts = 0;

  constructor(
    private ragdolls: Ragdolls,
    private wounds: Wounds | null,
    private gore: Gore | null,
    private cuts: Dismember | null,
    private seatedModel: (id: number) => Object3D | undefined,
    release: (life: DamageLife) => void,
    stopReaction?: (life: DamageLife) => void,
    readonly reactions?: HitReactions,
    readonly sounds?: DamageSounds,
  ) {
    this.events = new DamageEvents((life) => {
      this.reactions?.stop(life.key);
      this.wounds?.forget(life.key);
      this.gore?.retire(life.source);
      this.cuts?.forget(life.key);
      this.ragdolls.retire(life.key);
      this.sounds?.retire(life.source);
      release(life);
    }, (life, converted) => {
      // Retain the displayed joints until track() takes ownership on death. A conversion
      // keeps the same skeleton, so the old human layer must come off immediately.
      if (converted) this.reactions?.stop(life.key);
      this.sounds?.silence(life.source);
      stopReaction?.(life);
    });
    ragdolls.onReset = (key) => this.detach(key);
    ragdolls.beforeSever = (key, rig, part) => {
      const life = this.events.find(key);
      if (life) this.events.cut(life, part);
      this.wounds?.retirePart(key, rig, part);
    };
  }

  get counts() {
    return { ...this.events.counts, recent: this.recent.slice(), reactions: this.reactions?.count ?? 0, groups: this.groups, contacts: this.contacts, cutsPending: this.cuts?.waiting ?? 0,
      wounds: this.wounds?.count ?? 0, sources: this.gore?.resources.sources ?? 0, falling: this.gore?.resources.falling ?? 0 };
  }

  /** The phase feed has no round ID. A countdown after the results/idle state confirms a new game. */
  newRound(phase: string): boolean {
    const before = this.lastPhase;
    this.lastPhase = phase;
    return (before === 'idle' || before === 'over') && (phase === 'countdown' || phase === 'wave');
  }

  detach(key: string): void {
    this.reactions?.stop(key);
    const life = this.events.find(key);
    if (life) this.gore?.transfer?.retire(life.source);
    this.events.detach(key);
    this.wounds?.detach(key);
    this.cuts?.detach(key);
  }

  rigOf(key: string): Rig | null {
    const life = this.events.find(key);
    if (!life) return null;
    if (!life.seated) return this.ragdolls.rigOf(key);
    // Seated avatars animate outside Ragdolls.track. Inspect their posed bones without starting a fall.
    const model = this.seatedModel(Number(key.slice(1)));
    if (!model) return null;
    if (!this.seatedRigs.has(model)) this.seatedRigs.set(model, buildRig(model));
    return this.seatedRigs.get(model) ?? null;
  }

  severed(key: string): string[] {
    return this.ragdolls.severed(key);
  }

  queueCut(life: DamageLife, part: string, dir: Direction, force: number): void {
    if (!this.cuts || !this.events.cut(life, part)) return;
    this.cuts.call(life.key, part, dir, force);
  }

  hit(life: DamageLife, group: DamageGroup, dir: Direction, spray: (group: DamageGroup) => void): void {
    const { shot, seed } = group;
    this.recent.push({ tick: this.events.counts.tick, index: group.index, target: shot.target,
      region: shot.head ? 'head' : shot.zone ?? 0, big: group.big });
    if (this.recent.length > 30) this.recent.shift();
    if (this.reactions && life.alive && life.kind !== 'dog' && !life.seated && !shot.seated && !this.paused) {
      const rig = this.ragdolls.rigOf(life.key);
      const part = shot.head ? 'head' : shot.zone ? zonePart(shot.zone) : 'chest';
      if (rig && part) this.reactions.hit(life.key, rig.model, life.kind === 'infected', part, shot.to, dir);
    }
    if (!this.gore) return;
    this.groups++;
    if (this.sounds && !this.paused) {
      const [x, y, z] = shot.to;
      this.sounds.hit(life, { x, y, z }, seed, !shot.head && !shot.zone && !group.big);
    }
    if (!shot.seated && !life.seated) {
      if (this.gore.hit(shot.to, dir, shot.head, seed, life.kind === 'infected') !== 'water') spray(group);
    }
    if (this.wounds && this.attach(life, group, false) === null) this.events.defer(life, group);
  }

  private attach(life: DamageLife, group: DamageGroup, delayed: boolean): boolean | null {
    if (!this.wounds || !this.rigOf(life.key)) return null;
    const { shot, big, seed } = group;
    return this.wounds.hit(this, life.key, shot.from, shot.to, big,
      { source: life.source, seed, strict: delayed || life.cuts.size > 0, delayed, confirmedHead: life.kind === 'infected' && shot.head });
  }

  /** A zero-target trace is local contact only. The shot may end far beyond the visible body. */
  corpse(group: DamageGroup, dir: Direction, spray: (point: [number, number, number], infected: boolean) => void, torso: ReadonlySet<string>): void {
    const { shot, seed } = group;
    if (!this.gore || shot.target || shot.seated) return;
    const hit = this.ragdolls.traceDead(shot.from, shot.to);
    if (!hit) return;
    const life = this.events.find(hit.key);
    if (!life || life.alive || life.seated) return;
    this.contacts++;
    if (!this.paused) this.sounds?.hit(life, hit.at, seed, false);
    const at: [number, number, number] = [hit.at.x, hit.at.y, hit.at.z];
    if (this.gore.hit(at, dir, hit.part === 'head', seed, life.kind === 'infected') !== 'water') spray(at, life.kind === 'infected');
    this.wounds?.hit(this, hit.key, shot.from, at, false, { source: life.source, seed, strict: true, corpse: true });
    if (this.cuts && !torso.has(hit.part) && !life.cuts.has(hit.part)) this.cuts.cut(this.ragdolls, hit.key, hit.part, dir);
  }

  /** After animation, ragdoll stepping and cut settlement. No poses, physics or one-shot effects are replayed here. */
  afterPose(dt: number): void {
    if (this.paused || dt <= 0) return;
    this.wounds?.rebind(this);
    this.events.retry(dt, (life, group) => this.attach(life, group, true));
  }

  reset(): void {
    this.reactions?.clear();
    this.events.reset();
    this.sounds?.reset();
    this.ragdolls.resetHistory();
    this.wounds?.clear();
    this.cuts?.reset();
    this.gore?.reset();
    this.seatedRigs = new WeakMap();
    this.recent.length = 0;
    this.groups = this.contacts = 0;
  }

  dispose(): void {
    this.reset();
    delete this.ragdolls.onReset;
    delete this.ragdolls.beforeSever;
  }
}
