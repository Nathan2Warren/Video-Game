import type { Bus } from './chain';

/** A player's level relative to the original mix. Keep the last nonzero setting even while muted. */
export class MixChannel {
  private readonly gains: GainNode[] = [];
  private scale = 1;
  private level = 100;
  private silent = false;

  constructor(readonly id: 'music' | 'fx') {
    try {
      const saved = JSON.parse(localStorage.getItem('audio.' + id) ?? 'null');
      if (Number.isInteger(saved?.level) && saved.level > 0 && saved.level <= 100) {
        this.level = saved.level;
        this.silent = saved.muted === true;
      }
    } catch { /* storage unavailable or invalid */ }
  }

  get available(): boolean { return this.gains.length > 0; }
  get muted(): boolean { return this.silent; }
  get volume(): number { return this.level; }
  get percent(): number { return this.silent ? 0 : this.level; }

  /** A temporary mix change never moves the slider or overwrites the saved preference. */
  setDucked(ducked: boolean): void {
    this.scale = ducked ? 0.5 : 1;
    this.applyLevel(ducked ? 0.08 : 0.25);
  }

  private applyLevel(fade: number): void {
    for (const node of this.gains) node.gain.setTargetAtTime(this.percent / 100 * this.scale, node.context.currentTime, fade);
  }

  setVolume(percent: number): void {
    if (!Number.isFinite(percent)) return;
    const value = Math.round(Math.min(100, Math.max(0, percent)));
    if (value > 0) this.level = value;
    this.setMuted(value === 0);
  }

  setMuted(muted: boolean): void {
    this.silent = muted;
    this.applyLevel(0.02);
    try {
      localStorage.setItem('audio.' + this.id, JSON.stringify({ level: this.level, muted }));
    } catch { /* the live mix still works in private mode */ }
  }

  /** Control the dry path and the send independently of the other channel, sharing one outdoor convolver. */
  connect(ctx: AudioContext, master: AudioNode, reverb: AudioNode | null): Bus {
    const path = (out: AudioNode): GainNode => {
      const node = ctx.createGain();
      node.gain.value = this.percent / 100 * this.scale;
      node.connect(out);
      this.gains.push(node);
      return node;
    };
    return { ctx, dry: path(master), reverb: reverb && path(reverb) };
  }

  dispose(): void {
    for (const gain of this.gains) gain.disconnect();
    this.gains.length = 0;
  }
}
