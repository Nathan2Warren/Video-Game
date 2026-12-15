import { unset } from './shape';
import type { InputCommand } from './input';
import { Buttons, MoveMode, type PlayerState } from './movement';
import { quantVel } from './net/codec';
import { PLAYER_RADIUS, STANDING_HEIGHT, type PhysicsWorld } from './physics';
import { STEP_DOWN } from './fall';
import { grabInAir, LedgeKind, startLedge, stepLedge } from './ledge';
import { BARRICADE_HALF_DEPTH, BARRICADE_HALF_SPAN, BARRICADE_HEIGHT, crossingBarricade, slideBarricades } from './zombies/barricades';
import { startVault, stick } from './swim';
import { nearestShore } from './water';
import type { Land } from './world/block';

/**
 * Jumping on foot: Space, or the JUMP button on a phone. An edge event (Buttons.Jump) starts it; the
 * player carries their speed into a fixed arc, with limited steering after take-off. The client predicts
 * it from the velocity and tick count: MoveMode.Jump with the ticks in the air in `move`.
 *
 * Every waterfront has a seawall with a rail over it, so a jump can't clear one on its own. A jump at
 * the water (near the edge and heading for it), or one that carries the player into the wall, becomes
 * the vault over it instead: jumping is how you get into the bay.
 */
export const JUMP_SPEED = 4.4;
const GRAVITY = 9.81;
const DT = 1 / 30;
/** Ticks from take-off to landing (about 0.9 s, a 1 m jump: enough to clear a waist-high wall or a car bonnet). */
export const JUMP_TICKS = Math.round((2 * JUMP_SPEED) / GRAVITY / DT);
export const JUMP_HEIGHT = (JUMP_SPEED * JUMP_SPEED) / (2 * GRAVITY);
/** A jump this close to a seawall (m from the land's edge), heading for the water, vaults it. */
export const JUMP_SHORE_REACH = 1.6;
/** How squarely the jump has to head at the water (cosine of the angle off straight out). */
const TOWARD_WATER = 0.5;
/** A walker against the seawall's rail stands this far in from the land's edge (the capsule's radius, and a little). */
const WALL_TOUCH = 0.45;
/** A second Jump edge during the first third of a second of a jump. */
const DOUBLE_TAP_TICKS = 10;
const PANEL_REACH = 1.25;
/** New movement in the air is slower than walking. Neither sprint nor another jump raises this cap. */
const AIR_SPEED = 1.4; // m/s
const AIR_ACCEL = 4; // m/s²
const AIR_BRAKE = 28; // m/s², enough to check a full sprint even from the apex

export const isJumping = (p: Pick<PlayerState, 'mode'>): boolean => p.mode === MoveMode.Jump;

/** Height above take-off `tick` ticks into a jump. */
export function jumpArc(tick: number): number {
  const t = Math.min(tick, JUMP_TICKS) * DT;
  return Math.max(0, JUMP_SPEED * t - (GRAVITY * t * t) / 2);
}

/** The way a jump is headed: the stick if it's pushed, otherwise where the player faces. */
function heading(p: PlayerState, input: InputCommand): { dx: number; dz: number } {
  const s = stick(input);
  if (s.amount > 0.3) return s;
  const speed = Math.hypot(p.vx, p.vz);
  if (speed > 0.5) return { dx: p.vx / speed, dz: p.vz / speed };
  return { dx: -Math.sin(p.yaw), dz: -Math.cos(p.yaw) };
}

/** The seawall a jump headed (dx, dz) from here would go over, if any. */
function wallAhead(p: PlayerState, dx: number, dz: number, lands: readonly Land[], reach: number) {
  const shore = nearestShore(lands, p.x, p.z, reach);
  // A bridge's deck is raised over the bay, behind a parapet: no going over it.
  if (!shore || shore.land.kind === 'bridge' || shore.distance > 0 || -shore.distance > reach) return null;
  return dx * shore.nx + dz * shore.nz > TOWARD_WATER ? shore : null;
}

/** Whether Jump pressed now would vault the seawall into the water (which comes before grabbing any ledge). */
export function vaultAhead(p: PlayerState, input: InputCommand, lands: readonly Land[]): boolean {
  if (!(input.buttons & Buttons.Jump) || p.mode) return false;
  const { dx, dz } = heading(p, input);
  return wallAhead(p, dx, dz, lands, JUMP_SHORE_REACH) !== null;
}

/** On foot with Jump just pressed: starts a jump, or a vault when it's aimed at the water. Returns true when it did. */
export function tryJump(p: PlayerState, input: InputCommand, lands: readonly Land[]): boolean {
  if (!(input.buttons & Buttons.Jump) || p.mode) return false;
  const { dx, dz } = heading(p, input);
  const shore = wallAhead(p, dx, dz, lands, JUMP_SHORE_REACH);
  if (shore) {
    startVault(p, shore);
    return true;
  }
  p.mode = MoveMode.Jump;
  p.move = 0;
  // The wire carries a side for every mode from Vault up; a jump has none, so it's 0 on both ends.
  p.side = 0;
  return true;
}

/** A tap brakes only the component opposing the stick. Hold to reverse, at the slower air acceleration. */
function steer(p: PlayerState, input: InputCommand, dt: number): void {
  const { dx, dz, amount } = stick(input);
  if (!amount) return;
  const along = p.vx * dx + p.vz * dz;
  const target = AIR_SPEED * amount;
  if (along >= target) return;
  // When the brake reaches zero partway through a tick, only the remaining time accelerates.
  const braking = along < 0 ? Math.min(dt, -along / (AIR_BRAKE * amount)) : 0;
  const add = Math.min(target - along, amount * (AIR_BRAKE * braking + AIR_ACCEL * (dt - braking)));
  // Turning redirects momentum without adding speed.
  const limit = Math.max(Math.hypot(p.vx, p.vz), target);
  const vx = p.vx + dx * add;
  const vz = p.vz + dz * add;
  const scale = Math.min(1, limit / Math.hypot(vx, vz));
  p.vx = vx * scale;
  p.vz = vz * scale;
  // Round inward on the wire's cm/s grid if nearest rounding would let repeated turns build speed.
  if (Math.hypot(quantVel(p.vx), quantVel(p.vz)) > limit * 100) {
    p.vx = Math.trunc(p.vx * 100) / 100;
    p.vz = Math.trunc(p.vz * 100) / 100;
  }
}

/** Use the normal ledge animation, facing straight across the panel. The jump tick is already
 * in snapshots so replaying an input after a correction recognises the same second press. */
function vaultBarricade(p: PlayerState, input: InputCommand, ground: number, physics: PhysicsWorld): boolean {
  const dir = stick(input);
  const forwardX = dir.amount > 0.3 ? dir.dx : -Math.sin(input.yaw);
  const forwardZ = dir.amount > 0.3 ? dir.dz : -Math.cos(input.yaw);
  const panel = crossingBarricade(physics.barricades, p, p.x + forwardX * PANEL_REACH, p.y, p.z + forwardZ * PANEL_REACH, PANEL_REACH);
  if (!panel || panel.socket || Math.abs(ground - panel.y) > 0.4) return false;
  const s = Math.sin(panel.yaw);
  const c = Math.cos(panel.yaw);
  const side = (panel.x - p.x) * s + (panel.z - p.z) * c;
  if (Math.abs((p.x - panel.x) * c - (p.z - panel.z) * s) > BARRICADE_HALF_SPAN) return false;
  const dx = Math.sign(side) * s;
  const dz = Math.sign(side) * c;
  const beyond = BARRICADE_HALF_DEPTH + PLAYER_RADIUS + 0.15;
  const length = Math.abs(side) + beyond;
  const x = Math.fround(p.x + dx * length);
  const z = Math.fround(p.z + dz * length);
  const top = Math.fround(panel.y + BARRICADE_HEIGHT + 0.1);
  // A scripted ledge move places the body directly. Check the whole corridor, including
  // overhead clearance and the landing, before committing to it.
  const [clearX, clearZ] = slideBarricades(physics.barricades, p.x, ground, p.z, x, z, PLAYER_RADIUS, STANDING_HEIGHT, panel);
  if (x !== clearX || z !== clearZ) return false;
  const floor = physics.raycast(x, panel.y + 0.45, z, 0, -1, 0, 0.9);
  if (!floor || Math.abs(floor.t - 0.45) > 0.35) return false;
  const half = { x: PLAYER_RADIUS, y: (top + STANDING_HEIGHT - panel.y - 0.15) / 2, z: length / 2 + PLAYER_RADIUS };
  if (physics.airBlocked(-1, half, (p.x + x) / 2, panel.y + 0.15 + half.y, (p.z + z) / 2,
    { x: 0, y: Math.sin(panel.yaw / 2), z: 0, w: Math.cos(panel.yaw / 2) })) return false;
  startLedge(p, { kind: LedgeKind.Over, ledge: { x, z, top, reach: Math.fround(beyond + BARRICADE_HALF_DEPTH) } }, dx, dz);
  return true;
}

/**
 * One tick in the air: the steered velocity slides along walls, the height follows the arc
 * from wherever the player left the ground. Lands after JUMP_TICKS; meets a seawall heading for the
 * water and goes over it.
 */
export function stepJump(pid: number, p: PlayerState, input: InputCommand, lands: readonly Land[], physics: PhysicsWorld, dt: number): void {
  const before = p.move ?? 0;
  const tick = before + 1;
  if (before > 0) steer(p, input, dt);
  // Where the ground was at take-off: the arc so far, taken back off the height now.
  const ground = p.y - jumpArc(before);
  if (before > 0 && before <= DOUBLE_TAP_TICKS && (input.buttons & Buttons.Jump) && physics.barricades.length &&
      vaultBarricade(p, input, ground, physics)) return stepLedge(pid, p, physics, dt);
  const speed = Math.hypot(p.vx, p.vz);
  if (speed > 0.5) {
    // Touching the wall, or reaching it this tick: straight over, with no stop at the rail.
    const shore = wallAhead(p, p.vx / speed, p.vz / speed, lands, WALL_TOUCH + speed * dt);
    if (shore) return startVault(p, shore);
    // Into a wall with a ledge in reach: grab it and pull up (ledge.ts).
    if (grabInAir(p, ground, physics, dt)) {
      physics.placeCharacter(pid, p.x, p.y, p.z);
      return;
    }
  }
  const resolved = physics.moveCharacter(pid, p.vx * dt, p.vz * dt, undefined, true);
  p.vx = (resolved.x - p.x) / dt;
  p.vz = (resolved.z - p.z) / dt;
  p.x = resolved.x;
  p.z = resolved.z;
  if (tick >= JUMP_TICKS) {
    // Down at take-off height: the walk's ground snap takes it from here. Over a bridge's deck that falls away below (the
    // far leaf, across the gap) they drop onto it instead of popping down. Over a floor higher than that (a pool deck, a
    // low wall: physics.ts zone floors) they stand on it, never in it.
    p.y = Math.max(ground, physics.floorAt(p.x, p.z, ground));
    const deck = physics.slopeAt(p.x, p.z, ground);
    if (deck !== undefined && deck < ground - STEP_DOWN) {
      p.mode = MoveMode.Fall;
      p.move = 0;
      p.side = 0;
    } else {
      unset(p, 'mode');
      unset(p, 'move');
      unset(p, 'side');
    }
  } else {
    p.y = ground + jumpArc(tick);
    p.move = tick;
  }
  physics.placeCharacter(pid, p.x, p.y, p.z);
}
