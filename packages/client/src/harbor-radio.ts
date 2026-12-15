import { TICK_HZ, ZOMBIE_CITY_STAGES, type InfectedRole, type PedSnapshot, type ZombieCityStage, type ZombieStateMessage } from '@game/shared';
import { Chain, type Bus } from './audio/chain';
import type { SoundBank } from './audio/sound-bank';
import { placement, PROFILES, type Listener } from './audio/spatial';

type City = NonNullable<ZombieStateMessage['city']>;
export interface HarborOutput { bus: Bus; bank: SoundBank }

const programs: Record<ZombieCityStage, [number, ...[number, string][]]> = {
  outbreak: [4.35, [0, 'June · Twelve, radio check.'], [2.1, 'Twelve · Loud and clear, June.']],
  evacuation: [5.86, [0, 'June · Evacuate Harbor Key.'], [2.2, 'Twelve · Last bus is empty. I checked it twice.']],
  'rolling-blackouts': [4.9, [0, 'Three uneven taps'], [1.25, 'Twelve · June, somebody’s knocking on the bus.']],
  'grid-failure': [4.32, [0, 'June · Don’t let them in.'], [2.15, 'Twelve · I’m outside, June.']],
  storm: [4, [0, 'June · Twelve? Come in.'], [2.55, 'Three uneven taps']],
  isolation: [4.03, [0, 'Three taps on June’s studio mic'], [1.41, 'A chair scrapes back'], [2.54, 'Static']],
};

const clips = [...ZOMBIE_CITY_STAGES.map(s => 'harbor-' + s), 'ship-horn', 'gull'];

export function dispatchCaption(city: City, tick: number): string {
  const age = (tick - city.stageTick) / TICK_HZ;
  const [duration, ...lines] = programs[city.stage];
  if (city.baseline || age < 0 || age >= duration) return '';
  return 'Radio · ' + lines.findLast(([start]) => age >= start)![1];
}

type Body = Pick<PedSnapshot, 'id' | 'x' | 'y' | 'z' | 'health' | 'down'>;

export function nearestSleeper(roles: readonly InfectedRole[], peds: readonly Body[], listener: Listener, tick: number): Body | undefined {
  let nearest: Body | undefined;
  let limit = 100;
  for (const r of roles) {
    if (r.strain !== 'sleeper' || r.action !== 'rest' || r.until <= tick) continue;
    const p = peds.find(p => p.id === r.id);
    if (!p || p.health <= 0 || p.down) continue;
    const d = (p.x - listener.x) ** 2 + (p.y - listener.y) ** 2 + (p.z - listener.z) ** 2;
    if (d > limit) continue;
    limit = d;
    nearest = p;
  }
  return nearest;
}

/** The breath hesitates halfway in. Use the same envelope for the animated chest. */
export function inhale(age: number): number {
  if (age < 0 || age > 1.55) return 0;
  return Math.sin(Math.PI * age / 1.55) ** 2 * (1 - 0.58 * Math.exp(-(((age - 0.62) / 0.105) ** 2)));
}

function direction(p: Body, l: Listener): string {
  const angle = Math.atan2(p.x - l.x, l.z - p.z) + l.yaw;
  return ['ahead', 'to the right', 'behind', 'to the left'][Math.round(angle * 2 / Math.PI) & 3]!;
}

/** Kept separate from the attack alert and the shop UI. Only change text at cue boundaries. */
export class HarborRadio {
  readonly caption = document.createElement('div');
  private current: City | undefined;
  private output: HarborOutput | null = null;
  private voice: AudioBufferSourceNode | undefined;
  private background: AudioBufferSourceNode | undefined;
  private hum: OscillatorNode | undefined;
  private humGain: GainNode | undefined;
  private breath: { id: number; source: AudioBufferSourceNode; chain: Chain } | undefined;
  private inhaleBuffer: AudioBuffer | undefined;
  private warningUntil = 0;
  private lastWarning: number | undefined;
  private bearing = '';
  private lastInhale = -1;
  private lastId = -1;
  private played = false;
  private bedPlayed = false;
  transmitting = false;
  ambience = 1;
  sleeper = -1;
  lift = 0;

  constructor() {
    this.caption.className = 'harbor-radio';
    this.caption.setAttribute('aria-live', 'polite');
    this.caption.style.cssText = 'position:fixed;left:50%;top:73%;transform:translateX(-50%);width:max-content;max-width:min(76vw,34em);z-index:18;pointer-events:none;color:#fffaf0;background:rgba(10,19,25,.86);border-left:3px solid #e0b66e;padding:5px 10px;text-align:center;font:600 clamp(12px,1.6vw,15px)/1.3 system-ui,sans-serif;white-space:pre-line';
    this.caption.hidden = true;
    document.body.append(this.caption);
  }

  update(output: HarborOutput | null, city: City | undefined, tick: number, warning: number | undefined,
    power: number, listener: Listener, roles: readonly InfectedRole[], peds: readonly Body[], weather = ''): void {
    if (output && this.output !== output) {
      this.output = output;
      void output.bank.load(clips);
    }
    if (!city) {
      if (this.current) this.reset();
      return;
    }
    if (this.current !== city) {
      if (this.current?.runId !== city.runId) this.reset();
      this.stopProgram();
      this.current = city;
      if (city.baseline) this.lastWarning = warning;
    }
    if (this.lastWarning !== warning) {
      this.lastWarning = warning;
      if (warning !== undefined) this.warningUntil = warning + 4 * TICK_HZ;
    }
    const age = (tick - city.stageTick) / TICK_HZ;
    const text = dispatchCaption(city, tick);
    this.transmitting = !!text;
    this.ambience = city.stage === 'grid-failure' && age >= 6 && age < 8 ? 0.08 : 1;
    if (output) this.play(output, city, age, power);
    const body = nearestSleeper(roles, peds, listener, tick);
    const breath = this.breathe(body, tick, listener, output);
    const caution = tick < this.warningUntil ? 'Blackout imminent · Shoulder light on' : '';
    const caption = [text, caution, breath, weather].filter(Boolean).join('\n');
    if (this.caption.textContent !== caption) {
      this.caption.textContent = caption;
      this.caption.hidden = !caption;
    }
  }

  private play({ bank, bus }: HarborOutput, city: City, age: number, power: number): void {
    const ctx = bus.ctx;
    const now = ctx.currentTime;
    if (power > 0 && !this.hum) {
      this.hum = ctx.createOscillator();
      this.hum.frequency.value = 120;
      this.humGain = ctx.createGain();
      this.humGain.gain.value = 0;
      this.hum.connect(this.humGain).connect(bus.dry);
      this.hum.start();
    }
    this.humGain?.gain.setTargetAtTime(0.011 * power * this.ambience, now, 0.08);
    if (!power && this.hum) this.stopHum();
    if (!this.transmitting) {
      this.voice?.stop();
      this.voice = undefined;
      return;
    }
    const clip = bank.loop('harbor-' + city.stage);
    if (!this.played && clip && ctx.state === 'running') {
      // A slow decode only joins the live part of the line.
      this.played = true;
      this.voice = ctx.createBufferSource();
      const volume = ctx.createGain();
      volume.gain.value = 0.66;
      this.voice.buffer = clip;
      this.voice.connect(volume).connect(bus.dry);
      this.voice.start(now, age, programs[city.stage][0] - age);
    }
    const horn = city.stage === 'evacuation';
    const offset = age - (horn ? 4.15 : 0.5);
    if (this.bedPlayed || offset < 0 || (!horn && city.stage !== 'outbreak')) return;
    const bed = bank.loop(horn ? 'ship-horn' : 'gull');
    if (!bed) return;
    this.bedPlayed = true;
    this.background = ctx.createBufferSource();
    const gain = ctx.createGain();
    gain.gain.value = 0.07;
    gain.gain.setTargetAtTime(0, now + Math.max(0, 0.7 - offset), 0.39);
    this.background.buffer = bed;
    this.background.connect(gain).connect(bus.dry);
    this.background.start(now, offset, Math.max(0, 2.8 - offset));
  }

  private breathe(p: Body | undefined, tick: number, l: Listener, out: HarborOutput | null): string {
    this.sleeper = p?.id ?? -1;
    const clock = tick / TICK_HZ + this.sleeper * 0.71;
    const cycle = Math.floor(clock / 4.7);
    const age = clock - cycle * 4.7;
    this.lift = p ? inhale(age) : 0;
    if (this.breath && (this.breath.id !== this.sleeper || !this.lift || this.lastInhale !== cycle)) this.stopBreath();
    if (!p || !this.lift) return '';
    if (this.lastId !== p.id || this.lastInhale !== cycle) {
      this.lastId = p.id;
      this.lastInhale = cycle;
      this.bearing = direction(p, l);
    }
    if (out && !this.breath) {
      const ctx = out.bus.ctx;
      if (!this.inhaleBuffer) {
        this.inhaleBuffer = ctx.createBuffer(1, 24800, 16000);
        const samples = this.inhaleBuffer.getChannelData(0);
        let previous = 0;
        for (let i = 0; i < samples.length; i++) {
          previous = previous * 0.72 + (Math.random() - 0.5) * 0.28;
          samples[i] = previous * inhale(i / 16000);
        }
      }
      const chain = new Chain(out.bus, 0);
      const source = ctx.createBufferSource();
      source.buffer = this.inhaleBuffer;
      source.connect(chain.input);
      source.start(0, age);
      this.breath = { source, chain, id: p.id };
    }
    this.breath?.chain.place(placement(l, p, PROFILES.voice), 0.32);
    return 'Uneven breath ' + this.bearing;
  }

  private stopBreath(): void {
    this.breath?.source.stop();
    this.breath?.chain.dispose();
    this.breath = undefined;
  }

  private stopHum(): void {
    this.hum?.stop();
    this.hum = undefined;
    this.humGain = undefined;
  }

  private stopProgram(): void {
    this.voice?.stop();
    this.background?.stop();
    this.voice = this.background = undefined;
    this.played = this.bedPlayed = false;
  }

  reset(): void {
    this.stopProgram();
    this.stopBreath();
    this.stopHum();
    this.caption.hidden = true;
    this.caption.textContent = '';
    this.current = this.lastWarning = undefined;
    this.lastId = this.sleeper = this.lastInhale = -1;
    this.warningUntil = this.lift = 0;
    this.transmitting = false;
    this.ambience = 1;
  }

  dispose(): void {
    this.reset();
    this.caption.remove();
  }
}
