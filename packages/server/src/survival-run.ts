import type { SurvivalFinish } from './survival-records';
import type { Zombies } from './zombies';

/** One tracker per room. Retain the roster of actual participants even after they go down or leave. */
export class SurvivalRun {
  private revision = -1;
  private readonly participants = new Map<number, string | null>();

  constructor(private readonly capacity: number) {}

  observe(game: Zombies, roster: ReadonlyMap<number, string>, signedIn: ReadonlyMap<number, string>): SurvivalFinish | null {
    const waves = game.waves;
    if (waves.revision === this.revision) return null;
    this.revision = waves.revision;
    if (waves.phase === 'over') {
      const accounts = [...this.participants.values()];
      this.participants.clear();
      if (!waves.result || !accounts.length) return null;
      return { ...waves.result, players: Math.max(waves.result.players, accounts.length), accounts, finishedAt: Date.now() };
    }
    if (waves.phase === 'idle') this.participants.clear();
    // Bound credits even if a room has a long succession of replacements.
    for (const id of roster.keys()) {
      if (this.participants.size >= this.capacity) break;
      if (game.isPlaying(id)) this.participants.set(id, signedIn.get(id) ?? null);
    }
    return null;
  }
}
