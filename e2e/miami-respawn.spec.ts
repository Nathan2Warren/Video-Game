import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from './fixtures';
import { startGameServer } from '../packages/server/src/game-server';
import { MoveMode } from '../packages/shared/src/movement';
import { MIAMI_SEA } from '../packages/shared/src/world/miami/frame';
import { MIAMI_SPAWNS } from '../packages/shared/src/world/miami/spawns';

type Point = { x: number; y: number; z: number };
type Game = {
  self: (Point & { health: number }) | null;
  visual: { x: number; z: number } | null;
  holdFrames: boolean;
  camera: { tx: number; tz: number };
  probe?: { lastDeadTick: number; frames: (Point & { visualX: number; visualZ: number; cameraX: number; cameraZ: number })[]; start: number; done: boolean; capture: boolean; miami: boolean };
  snapshots: number; playerId: number; status: string;
  miamiStart: { shown: boolean; ready: boolean | null; feet: number | null };
  miami: { view: boolean; holdGaveUp: boolean; colliders: number };
  corrections: { tick: number; dx: number; dz: number }[];
  bufferTicks: { latest: number };
  buildMiami(): boolean; buildView(): Promise<void>;
  renderInfo(): { drawCalls: number; triangles: number; texturesSize: number };
  lightKeyChanges: number;
};
const game = <T>(page: Page, fn: (g: Game) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<Awaited<T>>;
const review = process.env.MIAMI_RESPAWN_REVIEW;
const dir = 'perf-results/miami-respawn';
const locations = { miami: MIAMI_SPAWNS[0], 'bayfront-park': MIAMI_SPAWNS[1], mainland: null, offshore: null };

for (const [place, pose] of Object.entries(locations)) {
  for (const time of review && pose ? [14, 22] : [14]) {
    test(`a fall at ${place} respawns on the ground at ${time}`, async ({ page }) => {
      test.setTimeout(review ? 600000 : 180000);
      const server = await startGameServer({
        host: '127.0.0.1', port: 0, dayStartHour: time, dayLength: 0, traffic: 0, peds: 0, police: false,
        ...(review ? { staticDir: resolve('packages/client/dist') } : {}),
      });
      try {
        const errors: string[] = [];
        page.on('pageerror', (e) => errors.push(e.message));
        const origin = review ? server.url : 'http://127.0.0.1:5173';
        const tier = review ?? 'low';
        const query = (pose ? '&at=' + place : '') + '&quality=' + tier + '&time=' + time;
        await page.goto(origin + '/?play' + query + '&server=' + encodeURIComponent(server.url), { waitUntil: 'domcontentloaded' });
        await expect.poll(() => game(page, (g) => !!g?.miamiStart.shown && !!g.self && g.snapshots > 2), { timeout: review ? 240000 : 90000 }).toBe(true);
        const id = await game(page, (g) => g.playerId);
        const cold = place === 'offshore';
        const home = server.room.spawnPoint(id);
        const expected = pose ?? (cold ? MIAMI_SPAWNS[0] : home);
        if (review && pose) {
          await expect.poll(() => game(page, (g) => g.buildMiami()), { timeout: 90000 }).toBe(true);
          await game(page, (g) => g.buildView());
        }
        const p = server.room.state(id)!;
        const initial = pose ?? home;
        expect(Math.hypot(p.x - initial.x, p.z - initial.z)).toBeLessThan(3);
        if (cold) expect(await game(page, (g) => g.miami.view)).toBe(false);
        if (pose) {
          // Close enough that the usual 4 m snap threshold would blend from the body.
          const offset = p.x + 2;
          server.room.sim.setPlayer(id, { ...p, x: offset });
          await expect.poll(async () => Math.abs((await game(page, (g) => g.self?.x ?? 0)) - offset), { timeout: 30000 }).toBeLessThan(0.1);
        }
        await page.evaluate(({ capture, miami }) => {
          const g = (window as unknown as { __game: Game }).__game;
          g.probe = { lastDeadTick: 0, frames: [], start: 0, done: false, capture, miami };
          const sample = () => {
            const probe = g.probe!;
            const p = g.self;
            if (p && p.health <= 0) probe.lastDeadTick = g.bufferTicks.latest;
            if (probe.lastDeadTick && p && p.health > 0 && g.visual && (!probe.miami || g.miamiStart.ready)) {
              if (!probe.frames.length) {
                probe.start = performance.now();
                // Preserve the first completed frame until Playwright has copied the canvas.
                if (probe.capture) g.holdFrames = true;
              }
              if (!g.holdFrames || !probe.frames.length) {
                probe.frames.push({ x: p.x, y: p.y, z: p.z, visualX: g.visual.x, visualZ: g.visual.z, cameraX: g.camera.tx, cameraZ: g.camera.tz });
                if (performance.now() - probe.start >= 5000 && probe.frames.length >= 2) probe.done = true;
              }
            }
            if (!probe.done) requestAnimationFrame(sample);
          };
          requestAnimationFrame(sample);
        }, { capture: !!review, miami: !!pose || cold });
        // Only the release height is arranged. The real simulation drives the fall,
        // landing damage, death delay and respawn, with no in-game test command.
        server.room.sim.setPlayer(id, { ...p, y: p.y + 22, mode: MoveMode.Fall, move: 0, side: 0 });
        await expect.poll(() => server.room.state(id)?.health, { timeout: 30000 }).toBe(0);
        const deathTick = server.room.tick;
        // Simulate a body carried into open water with no resident Miami view.
        if (cold) server.room.sim.setPlayer(id, { ...server.room.state(id)!, x: MIAMI_SEA.east - 25, z: MIAMI_SEA.south - 25 });
        await expect.poll(() => server.room.state(id)?.health ?? 0, { timeout: 30000 }).toBeGreaterThan(0);
        const respawn = server.room.state(id)!;
        const at = { x: respawn.x, y: respawn.y, z: respawn.z };
        const foot = server.room.sim.physics.standingAt(at.x, at.z);
        expect(foot.clear).toBe(true);
        expect(foot.feet).not.toBeNull();
        expect(Math.abs(at.y - foot.feet!)).toBeLessThanOrEqual(0.05);
        expect(Math.hypot(at.x - expected.x, at.z - expected.z)).toBeLessThan(pose ? 3 : 0.05);
        // A stale pre-fall frame cannot satisfy this wait, even on a slow renderer.
        await expect.poll(() => game(page, (g) => g.self && g.self.health > 0 ? g.bufferTicks.latest : 0), { timeout: 60000 }).toBeGreaterThan(deathTick);
        if (pose || cold) {
          await expect.poll(() => game(page, (g) => g.miamiStart.ready), { timeout: 15000 }).toBe(true);
          expect(await game(page, (g) => g.miami.holdGaveUp)).toBe(false);
          expect(await game(page, (g) => g.miami.colliders)).toBeGreaterThan(0);
        }
        const label = place + '-' + tier + '-' + time;
        await expect.poll(() => game(page, (g) => g.probe!.frames.length), { timeout: 30000 }).toBeGreaterThan(0);
        if (review) {
          mkdirSync(dir, { recursive: true });
          try {
            await page.screenshot({ path: dir + '/' + label + '.png', timeout: 90000 });
          } finally {
            await game(page, (g) => { g.holdFrames = false; g.probe!.start = performance.now(); });
          }
        }
        await expect.poll(() => game(page, (g) => g.probe!.done), { timeout: 60000 }).toBe(true);
        const sample = await game(page, (g) => ({
          frames: g.probe!.frames, lastDeadTick: g.probe!.lastDeadTick, corrections: g.corrections, id: g.playerId, status: g.status, feet: g.miamiStart.feet,
        }));
        expect(sample.id).toBe(id);
        expect(sample.status).toBe('connected');
        for (const frame of sample.frames) {
          // The orbit is over the shoulder (0.55 m), never back at the old body.
          if (pose || cold) expect(Math.hypot(frame.cameraX - at.x, frame.cameraZ - at.z)).toBeLessThan(0.8);
          expect(Math.hypot(frame.visualX - at.x, frame.visualZ - at.z)).toBeLessThanOrEqual(0.3);
          expect(Math.abs(frame.y - foot.feet!)).toBeLessThanOrEqual(0.3);
          expect(Math.hypot(frame.x - expected.x, frame.z - expected.z)).toBeLessThan(pose ? 3 : 0.1);
        }
        // The offshore fixture moved a dead body across the map. Include the transition back
        // to life and every correction thereafter, excluding the setup moves.
        expect(sample.lastDeadTick).toBeGreaterThan(0);
        const corrections = sample.corrections.filter((c) => c.tick > sample.lastDeadTick);
        const worst = Math.max(0, ...corrections.map((c) => Math.hypot(c.dx, c.dz)));
        expect(worst).toBeLessThanOrEqual(0.5);
        expect(errors).toEqual([]);
        if (review) {
          const metrics = await game(page, (g) => {
            const { drawCalls, triangles, texturesSize } = g.renderInfo();
            return { drawCalls, triangles, texturesSize, lights: g.lightKeyChanges };
          });
          const record = { ...metrics, at, first: sample.frames[0], frames: sample.frames.length, worst, feet: foot.feet, errors };
          console.log('Respawn', label, JSON.stringify(record));
          writeFileSync(dir + '/' + label + '.json', JSON.stringify(record, null, 2));
          expect(metrics.lights).toBe(0);
          expect(metrics.texturesSize).toBeLessThan((tier === 'low' ? 250 : 600) * 1e6);
          if (tier === 'low') {
            expect(metrics.drawCalls).toBeLessThan(270);
            expect(metrics.triangles).toBeLessThan(800000);
          }
        }
      } finally {
        await page.close();
        await server.close();
      }
    });
  }
}
