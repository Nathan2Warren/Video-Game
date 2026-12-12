/**
 * Lazy destruction districts (docs/MIAMI-ISLAND.md MI2): what a district costs a room while built, in memory and in
 * the time to build it, and that freeing it gives everything back. Defaults to the eight walk-ins of Miami's test
 * block. --strip tries the actual Strip buildings in place, one district per block, for #1181.
 *
 *   pnpm --filter @game/server perf:districts
 *   pnpm --filter @game/server perf:districts --strip
 */
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { ATLANTIC_AVE_X, CITY_WITH_BASE, initPhysics, STRIP_NORTH, STRIP_SOUTH, TICK_DT, withMiamiTestBlock } from '@game/shared';
import { Room } from '../src/room';
import { withStripDistricts } from './strip-districts';

await initPhysics();
const gc = (globalThis as { gc?: () => void }).gc ?? (() => {});
const mem = () => {
  gc();
  gc();
  const m = process.memoryUsage();
  return { heap: m.heapUsed / 2 ** 20, buffers: m.arrayBuffers / 2 ** 20 };
};
const strip = process.argv.includes('--strip');
const layout = strip ? withStripDistricts(CITY_WITH_BASE) : withMiamiTestBlock(CITY_WITH_BASE);
const lingerSeconds = 1;
const room = new Room(layout, { traffic: 0, peds: 0, police: false, marine: false, districtLingerSeconds: lingerSeconds });
for (let i = 0; i < 30; i++) room.step();
const d = room.sim.destruction;
const idle = mem();
const idleColliders = room.sim.physics.colliderCount;
const idleChunks = d.loadedChunks;

function buildAll() {
  return d.districts.map(({ name }) => {
    const t = performance.now();
    const built = room.sim.wakeDistrict(name);
    const ms = performance.now() - t;
    assert(built?.length, `${name} did not start asleep or has no buildings`);
    return { name, chunks: built.reduce((n, b) => n + b.count, 0), ms };
  });
}

function checkIdle() {
  assert.equal(d.loadedChunks, idleChunks, 'chunks left after freeing');
  assert.equal(room.sim.physics.colliderCount, idleColliders, 'colliders left after freeing');
}

function freeAll() {
  for (const { name } of d.districts) assert(room.sim.freeDistrict(name), `Could not free ${name}`);
  checkIdle();
}

const cold = buildAll();
const awake = mem();
const chunks = d.loadedChunks - idleChunks;
const colliders = room.sim.physics.colliderCount - idleColliders;
freeAll();
const freed = mem();
const warm = buildAll();
assert.equal(d.loadedChunks - idleChunks, chunks, 'different chunk count on second build');
assert.equal(room.sim.physics.colliderCount - idleColliders, colliders, 'different collider count on second build');
freeAll();
const again = mem();

const f = (n: number) => n.toFixed(2);
console.log(`Lazy districts (${strip ? 'Strip' : 'test block'}): ${d.districts.length} districts, ${chunks} chunks, ${colliders} colliders`);
for (const [i, block] of cold.entries()) {
  console.log(`  ${block.name}: ${block.chunks} chunks, cold ${f(block.ms)} ms, warm ${f(warm[i]!.ms)} ms`);
}
console.log(`  built:  heap +${f(awake.heap - idle.heap)} MB, array buffers +${f(awake.buffers - idle.buffers)} MB (${f(((awake.heap - idle.heap + awake.buffers - idle.buffers) * 1024) / chunks)} KB a chunk)`);
console.log(`  freed:  heap ${f(freed.heap - idle.heap)} MB, array buffers ${f(freed.buffers - idle.buffers)} MB vs idle; after a second build and free: heap ${f(again.heap - idle.heap)} MB, array buffers ${f(again.buffers - idle.buffers)} MB`);

if (strip) {
  // One player can wake several blocks in the same tick. Isolate that district update from the rest of Room.step.
  const t = performance.now();
  room.districts.update([{ x: ATLANTIC_AVE_X, z: (STRIP_NORTH + STRIP_SOUTH) / 2 }]);
  const ms = performance.now() - t;
  const nearby = d.districts.filter(({ name }) => d.built(name));
  assert(nearby.length, 'Atlantic Avenue did not wake a Strip district');
  const nearbyChunks = d.loadedChunks - idleChunks;
  const linger = Math.round(lingerSeconds / TICK_DT);
  for (let i = 1; i < linger; i++) room.districts.update([]);
  assert.equal(d.loadedChunks - idleChunks, nearbyChunks, 'districts freed before their linger time');
  const release = performance.now();
  room.districts.update([]);
  const freeMs = performance.now() - release;
  checkIdle();
  console.log(`  Atlantic Avenue midpoint: ${nearby.length} districts, ${nearbyChunks} chunks in one warm update, ${f(ms)} ms to wake, ${f(freeMs)} ms to free (tick ${f(TICK_DT * 1000)} ms)`);
}
room.dispose();
