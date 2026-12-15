import { describe, expect, it } from 'vitest';
import { BuildPause } from './build-pause';

/** Lets every settled promise's continuation run. */
const turn = () => new Promise<void>((done) => setImmediate(done));

describe('build pauses', () => {
  it('ends a pause on the next frame when no timer gets a turn', async () => {
    // Timers starved by late frames (SwiftShader let one through every four frames or so): none ever fires here.
    const pause = new BuildPause(() => {});
    let resumed = 0;
    void pause.wait().then(() => resumed++);
    await turn();
    expect(resumed).toBe(0);
    expect(pause.paused).toBe(1);
    pause.frame();
    await turn();
    expect(resumed).toBe(1);
    expect(pause.paused).toBe(0);
  });

  it('ends a pause on a timer turn when no frame is drawn, once', async () => {
    const timers: (() => void)[] = [];
    const pause = new BuildPause((run) => timers.push(run));
    let resumed = 0;
    void pause.wait().then(() => resumed++);
    timers[0]!();
    pause.frame();
    timers[0]!();
    await turn();
    expect(resumed).toBe(1);
    expect(pause.paused).toBe(0);
  });

  it('does not pause while rushing, and lets on what was paused', async () => {
    const pause = new BuildPause(() => {});
    let resumed = 0;
    void pause.wait().then(() => resumed++);
    pause.rush(true);
    void pause.wait().then(() => resumed++);
    await turn();
    expect(resumed).toBe(2);
    pause.rush(false);
    void pause.wait().then(() => resumed++);
    await turn();
    expect(resumed).toBe(2);
    expect(pause.paused).toBe(1);
  });
});
