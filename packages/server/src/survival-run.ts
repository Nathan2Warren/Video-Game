import type { SurvivalRecord } from './survival-records';
import type { Zombies } from './zombies';

/** One tracker per room. Retain the roster of actual participants even after they go down or leave. */
export class SurvivalRun {
  private revision = -1;
  private readonly names = new Map<number, string>();

  constructor(private readonly capacity: number) {}

  observe(game: Zombies, roster: ReadonlyMap<number, string>): SurvivalRecord | null {
    const waves = game.waves;
    if (waves.revision === this.revision) return null;
    this.revision = waves.revision;
    if (waves.phase === 'over') {
      const names = [...this.names.values()];
      this.names.clear();
      if (!waves.result || !names.length) return null;
      return { ...waves.result, players: Math.max(waves.result.players, names.length), names, finishedAt: Date.now() };
    }
    if (waves.phase === 'idle') this.names.clear();
    // Bound credits even if a room has a long succession of replacements. Never save tokens or account IDs.
    for (const [id, name] of roster) {
      if (this.names.size >= this.capacity) break;
      if (game.isPlaying(id)) this.names.set(id, name);
    }
    return null;
  }
}
