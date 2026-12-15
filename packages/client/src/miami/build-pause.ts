/**
 * The pauses of a build spread over many turns (the hero hotels: deco-heroes-view.ts), so no frame waits on it.
 *
 * A pause ends on the next timer turn or the next drawn frame, whichever comes first. Timers alone starve when frames
 * run late: the browser puts drawing first and lets a timer through only every few frames (about one in four on
 * SwiftShader), so a build of some 120 pauses took minutes there and Miami's perf views timed out once Ocean Drive had
 * 57 facades instead of 8. `rush` drops the pauses altogether for a caller that wants the build whole now (buildAll).
 */
export class BuildPause {
  private readonly waiting = new Set<() => void>();
  private rushing = false;

  constructor(private readonly later: (run: () => void) => void = (run) => { setTimeout(run, 0); }) {}

  /** Resolves at the next timer turn or `frame`, at once while rushing. */
  readonly wait = (): Promise<void> => {
    if (this.rushing) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const done = () => {
        if (this.waiting.delete(done)) resolve();
      };
      this.waiting.add(done);
      this.later(done);
    });
  };

  /** A frame was drawn: whatever is paused carries on after it. */
  frame(): void {
    for (const done of [...this.waiting]) done();
  }

  /** While on, nothing pauses (and what is paused carries on now). */
  rush(on: boolean): void {
    this.rushing = on;
    if (on) this.frame();
  }

  get paused(): number {
    return this.waiting.size;
  }
}
