import type { ZombieStateMessage } from '@game/shared';

/** A stage persists across ordinary score and supply deltas. A baseline never starts a cue. */
export class ZombieCity {
  state: ZombieStateMessage['city'];
  warningTick: number | undefined;
  private run = 0;
  private revision = -1;

  reset(): void {
    this.state = undefined;
    this.warningTick = undefined;
    this.run = 0;
    this.revision = -1;
  }

  accept(message: Pick<ZombieStateMessage, 'revision' | 'squad' | 'phase' | 'city' | 'blackoutWarningTick'>): boolean {
    const run = message.squad.runId;
    if (run < this.run || (run === this.run && message.revision < this.revision)) return false;
    if (run !== this.run || message.phase === 'idle' || message.phase === 'countdown') {
      this.state = undefined;
      this.warningTick = undefined;
    }
    this.run = run;
    this.revision = message.revision;
    if (message.blackoutWarningTick !== undefined) this.warningTick = message.blackoutWarningTick;
    const city = message.city;
    if (city && city.runId === run && (!this.state || city.stageTick > this.state.stageTick)) this.state = city;
    return true;
  }
}
