import type { DamageLife } from '../damage-events';
import type { GorePolicy } from '../gore';
import { PROFILES, type Profile } from './spatial';

type Point = { x: number; y: number; z: number };
type Actor = Pick<DamageLife, 'source' | 'kind' | 'alive'>;
type Layer = 'impact' | 'fabric' | 'wet' | 'cry' | 'rasp' | 'body' | 'step' | 'drop' | 'piece';

interface Take {
  name: string;
  profile: Profile;
  level: number;
  rate: number;
  cut: number;
  muffle?: number;
}

// Short excerpts of credited recordings. Use several different attacks even on Low.
const takes: Record<Layer, Take> = {
  impact: { name: 'bullet-body', profile: PROFILES.melee, level: 0.38, rate: 0.82, cut: 0.112, muffle: 3200 },
  fabric: { name: 'step/concrete', profile: PROFILES.step, level: 0.27, rate: 1.7, cut: 0.085 },
  wet: { name: 'splash', profile: PROFILES.step, level: 0.23, rate: 1.6, cut: 0.117 },
  cry: { name: 'burn-scream-m', profile: PROFILES.voice, level: 0.32, rate: 1.03, cut: 0.39 },
  rasp: { name: 'drown-scream', profile: PROFILES.voice, level: 0.35, rate: 0.54, cut: 0.48, muffle: 1050 },
  body: { name: 'bat-hit', profile: PROFILES.melee, level: 0.57, rate: 0.67, cut: 0.21, muffle: 2100 },
  step: { name: 'water-pop', profile: PROFILES.step, level: 0.22, rate: 0.85, cut: 0.14 },
  drop: { name: 'water-pop', profile: PROFILES.step, level: 0.095, rate: 1.68, cut: 0.074 },
  piece: { name: 'splash', profile: PROFILES.step, level: 0.17, rate: 0.87, cut: 0.17 },
};

export const DAMAGE_SOUNDS = [takes.cry.name, takes.rasp.name, takes.step.name];
export interface DamageVoice {
  seed: number;
  started(stop: () => void): void;
  ended(): void;
}
type Play = (take: Take, point: Point, voice: DamageVoice) => boolean;
interface Active { owner?: string; stop(): void }

/** One per world. No deferred playback. A late buffer is useful only for future contacts. */
export class DamageSounds {
  private readonly limit: number;
  private active = new Set<Active>();
  private actors = new Map<string, { impact: number; vocal: number }>();
  private drops: number[] = [];
  private serial = 0;
  private peak = 0;
  private played: Partial<Record<Layer, number>> = {};

  constructor(private policy: Pick<GorePolicy, 'tier' | 'setting'>, private now: () => number, private play: Play) {
    this.limit = policy.setting === 'off' ? 0 : { low: 1, medium: 3, high: 5 }[policy.tier];
  }

  get counts() {
    return { voices: this.active.size, peak: this.peak, limit: this.limit, actors: this.actors.size, played: { ...this.played } };
  }

  private emit(layer: Layer, point: Point, seed: number, owner?: string) {
    if (this.active.size >= this.limit || (this.policy.setting === 'reduced' && layer !== 'impact')) return false;
    const take = this.policy.setting === 'reduced' ? { ...takes.impact, level: 0.15, muffle: 1350 } : takes[layer];
    const slot: Active = { stop() {} };
    if (owner) slot.owner = owner;
    if (!this.play(take, point, {
      seed,
      started: stop => { slot.stop = stop; this.active.add(slot); },
      ended: () => this.active.delete(slot),
    })) return false;
    this.peak = Math.max(this.peak, this.active.size);
    this.played[layer] = (this.played[layer] ?? 0) + 1;
    return true;
  }

  hit(actor: Actor, point: Point, seed: number, fabric: boolean) {
    if (!this.limit || actor.kind === 'dog') return;
    const now = this.now();
    const key = actor.source;
    const last = this.actors.get(key) ?? { impact: -Infinity, vocal: -Infinity };
    if (now < last.impact + 0.1) return;
    const infected = actor.kind === 'infected';
    const vocal = actor.alive && now >= last.vocal + 2;
    // On Low the ordinary game hit already supplies the attack. Share the one extra slot.
    const voice = () => vocal && this.emit(infected ? 'rasp' : 'cry', point, seed ^ 0x23ae, key);
    if (this.limit === 1 && voice()) last.vocal = now;
    else {
      const impact = this.emit('impact', point, seed);
      if (voice()) last.vocal = now;
      if (impact && actor.alive) this.emit(fabric ? 'fabric' : 'wet', point, seed ^ 0x2419);
    }
    last.impact = now;
    this.actors.set(key, last);
  }

  contact(kind: 'step' | 'drop' | 'piece' | 'body', point: Point) {
    if (this.limit === 0 || this.policy.setting === 'reduced') return;
    const now = this.now();
    // Leave the last slot for a foreground cue when there is more than one.
    if ((kind === 'piece' || kind === 'drop') && this.active.size && this.active.size >= this.limit - 1) return;
    if (kind === 'drop') {
      while (this.drops.length && now >= this.drops[0]! + 1) this.drops.shift();
      if (this.drops.length === 2) return;
    }
    if (this.emit(kind, point, ++this.serial) && kind === 'drop') this.drops.push(now);
  }

  silence(key: string) {
    for (const slot of this.active) if (slot.owner === key) slot.stop();
  }

  retire(key: string) {
    this.silence(key);
    this.actors.delete(key);
  }

  reset() {
    for (const slot of this.active) slot.stop();
    this.active.clear();
    this.actors.clear();
    this.drops.length = 0;
    this.serial = this.peak = 0;
    this.played = {};
  }
}
