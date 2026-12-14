import { ZOMBIE_BOARD_SIZE, ZOMBIE_PHASES, type ZombiePhase, type ZombieResult } from '../zombies/rules';
import { ZOMBIE_NOTICES, ZOMBIE_SHOP } from '../zombies/shop';
import { SUPPLIES, type SquadStatus, type Supply } from '../zombies/supplies';
import { ALL_SUPPLIES, SUPPLY_SITES, type SupplyChannel } from '../zombies/supply-sites';
import { WEAPONS } from '../combat';

/** Wire bodies for Zombie Survival. codec.ts owns the header and dispatches here. */
export const ZOMBIE_STATE_TYPE = 17;
export const ZOMBIE_ACTION_TYPE = 26;

/** Only the run and the last accepted purchase identify a quote. Earning scrap never invalidates it. */
export type SquadOrder = { runId: number; purchases: number } & ({ supply: Supply } | { supply: 'build'; repairId: number });
/** Upgrade starts a hold at a site, or releases it with -1. */
export type ZombieActionMessage = { type: typeof ZOMBIE_ACTION_TYPE } & ({ spot: number } | { upgrade: number } | { revive: number } | SquadOrder);
const SQUAD_ORDER = 255;
const BUILD = 254;
const UPGRADE = 253;
const REVIVE = 252;
const RESCUE_BYTES = 16;

/** Only the patient and nearby helpers need this clock. Zero helper means unclaimed. */
export interface Rescue {
  patient: number;
  until: number;
  helper: number;
  endsAt: number;
}
const ORDER_BYTES = 1 + 1 + 4 + 4;

/** Spare rounds held for one gun (zombie rooms only: elsewhere reloads are free). */
export interface ZombieReserve {
  weapon: number;
  rounds: number;
}

/** Server → client: the room's game and the room's best results. Sent when either changes, and once to a newcomer (about 30 bytes). */
export interface ZombieStateMessage {
  type: typeof ZOMBIE_STATE_TYPE;
  phase: ZombiePhase;
  wave: number;
  /** Zombies left in this wave: on the street and still to come (capped at 255). */
  left: number;
  /** The tick the countdown, breather or result screen ends (0 when there is none). */
  nextAt: number;
  /** The game's kills so far. */
  kills: number;
  /** Whether the receiving player has joined this game. */
  joined: boolean;
  rescue?: Rescue;
  board: ZombieResult[];
  /** Shared for the duration of the run, separate from personal points. */
  scrap: number;
  squad: SquadStatus;
  /** The receiving player's points this game, and their own kills. */
  points: number;
  myKills: number;
  /** Their armor (0..ZOMBIE_ARMOR_MAX). */
  armor: number;
  /** Their spare rounds per gun carried. */
  reserve: ZombieReserve[];
  /** The gun their mystery-crate roll lands on, and the tick it settles; weapon -1 with no roll. */
  roll: { weapon: number; at: number };
  /** The reply to their last buy (ZOMBIE_NOTICES), and a counter that changes with each reply. */
  notice: number;
  noticeSeq: number;
}

// Separate six-site masks for loot and upgrades. Only a live hold carries site, player and end tick.
const SQUAD_BYTES = 4 + 4 + 1 + 4 + 1 + 1;
const HAS_CHANNEL = 128;
const CHANNEL_BYTES = 1 + 4 + 4;
const BODY_BYTES = 1 + 1 + 1 + 4 + 2 + 1 + 4 + SQUAD_BYTES + 1;
const ENTRY_BYTES = 1 + 2 + 1;
/** points, myKills, armor, roll weapon, roll at, notice, noticeSeq, reserve count. */
const OWN_BYTES = 4 + 2 + 1 + 1 + 4 + 1 + 1 + 1;
const RESERVE_BYTES = 1 + 2;

export class ZombieCodecError extends Error {}

function checkUpgrade(site: number): void {
  if (!Number.isInteger(site) || site < -1 || site >= SUPPLY_SITES.length) throw new ZombieCodecError('bad upgrade site');
}

function checkProgress(searched: number, upgraded: number, channel: SupplyChannel | null): void {
  if ((searched & ALL_SUPPLIES) !== searched || (upgraded & ALL_SUPPLIES) !== upgraded) throw new ZombieCodecError('bad supply progress');
  if (!channel) return;
  const { site, player, endsAt } = channel;
  if (!SUPPLY_SITES[site] || (upgraded & (1 << site)) || !player || (player >>> 0) !== player || !endsAt || (endsAt >>> 0) !== endsAt) {
    throw new ZombieCodecError('bad upgrade channel');
  }
}

export function zombieSize(m: ZombieStateMessage | ZombieActionMessage): number {
  if (m.type === ZOMBIE_ACTION_TYPE) {
    if ('revive' in m) return 5;
    if ('spot' in m) return 1;
    if ('upgrade' in m) return 2;
    return ORDER_BYTES + (m.supply === 'build' ? 2 : 0);
  }
  return BODY_BYTES + (m.rescue ? RESCUE_BYTES : 0) + (m.squad.channel ? CHANNEL_BYTES : 0)
    + Math.min(m.board.length, ZOMBIE_BOARD_SIZE) * ENTRY_BYTES + OWN_BYTES + Math.min(m.reserve.length, 255) * RESERVE_BYTES;
}

export function writeZombie(m: ZombieStateMessage | ZombieActionMessage, view: DataView, start: number): void {
  let o = start;
  if (m.type === ZOMBIE_ACTION_TYPE) {
    if ('spot' in m) view.setUint8(o, m.spot);
    else if ('revive' in m) {
      view.setUint8(o++, REVIVE);
      view.setUint32(o, m.revive);
    } else if ('upgrade' in m) {
      checkUpgrade(m.upgrade);
      view.setUint8(o++, UPGRADE);
      view.setInt8(o, m.upgrade);
    } else {
      view.setUint8(o++, SQUAD_ORDER);
      view.setUint8(o++, m.supply === 'build' ? BUILD : SUPPLIES.findIndex((item) => item.id === m.supply));
      view.setUint32(o, m.runId); o += 4;
      view.setUint32(o, m.purchases);
      if (m.supply === 'build') view.setUint16(o + 4, m.repairId);
    }
    return;
  }
  const phase = ZOMBIE_PHASES.indexOf(m.phase);
  if (phase < 0) throw new ZombieCodecError('unknown zombie phase');
  view.setUint8(o++, phase);
  view.setUint8(o++, Math.min(255, m.wave));
  view.setUint8(o++, Math.min(255, m.left));
  view.setUint32(o, m.nextAt >>> 0); o += 4;
  view.setUint16(o, Math.min(0xffff, m.kills)); o += 2;
  view.setUint8(o++, (m.joined ? 1 : 0) | (m.rescue ? 2 : 0));
  if (m.rescue) {
    const r = m.rescue;
    for (const value of [r.patient, r.until, r.helper, r.endsAt]) {
      view.setUint32(o, value);
      o += 4;
    }
  }
  view.setUint32(o, Math.min(m.scrap, 0xffffffff)); o += 4;
  const s = m.squad;
  view.setUint32(o, s.runId); o += 4;
  view.setUint32(o, s.purchases); o += 4;
  view.setUint8(o++, s.guard | (s.recovery << 2) | (s.salvage << 4) | (s.injured ? 64 : 0) | (s.shelterUsed ? 128 : 0));
  view.setUint32(o, s.shelterUntil); o += 4;
  checkProgress(s.searched, s.upgraded, s.channel);
  view.setUint8(o++, s.searched);
  view.setUint8(o++, s.upgraded | (s.channel ? HAS_CHANNEL : 0));
  if (s.channel) {
    view.setUint8(o++, s.channel.site);
    view.setUint32(o, s.channel.player); o += 4;
    view.setUint32(o, s.channel.endsAt); o += 4;
  }
  const board = m.board.slice(0, ZOMBIE_BOARD_SIZE);
  view.setUint8(o++, board.length);
  for (const e of board) {
    view.setUint8(o++, Math.min(255, e.wave));
    view.setUint16(o, Math.min(0xffff, e.kills)); o += 2;
    view.setUint8(o++, Math.min(255, e.players));
  }
  view.setUint32(o, Math.max(0, Math.min(0xffffffff, Math.round(m.points)))); o += 4;
  view.setUint16(o, Math.min(0xffff, m.myKills)); o += 2;
  view.setUint8(o++, Math.max(0, Math.min(255, Math.round(m.armor))));
  view.setUint8(o++, m.roll.weapon < 0 ? 255 : m.roll.weapon);
  view.setUint32(o, m.roll.at >>> 0); o += 4;
  view.setUint8(o++, m.notice);
  view.setUint8(o++, m.noticeSeq & 0xff);
  const reserve = m.reserve.slice(0, 255);
  view.setUint8(o++, reserve.length);
  for (const r of reserve) {
    view.setUint8(o++, r.weapon);
    view.setUint16(o, Math.max(0, Math.min(0xffff, r.rounds))); o += 2;
  }
}

export function readZombieAction(view: DataView, start: number, need: (bytes: number) => void): ZombieActionMessage {
  need(1);
  const spot = view.getUint8(start);
  if (spot === REVIVE) {
    if (view.byteLength !== start + 5) throw new ZombieCodecError('bad revive request');
    return { type: ZOMBIE_ACTION_TYPE, revive: view.getUint32(start + 1) };
  }
  if (spot === UPGRADE) {
    if (view.byteLength !== start + 2) throw new ZombieCodecError('bad upgrade action');
    const upgrade = view.getInt8(start + 1);
    checkUpgrade(upgrade);
    return { type: ZOMBIE_ACTION_TYPE, upgrade };
  }
  if (spot === SQUAD_ORDER) {
    need(ORDER_BYTES);
    const kind = view.getUint8(start + 1);
    if (kind === BUILD) {
      if (view.byteLength !== start + ORDER_BYTES + 2) throw new ZombieCodecError('bad build order');
      return { type: ZOMBIE_ACTION_TYPE, runId: view.getUint32(start + 2), purchases: view.getUint32(start + 6),
        supply: 'build', repairId: view.getUint16(start + ORDER_BYTES) };
    }
    const item = SUPPLIES[kind];
    if (!item || view.byteLength !== start + ORDER_BYTES) throw new ZombieCodecError('bad squad order');
    return { type: ZOMBIE_ACTION_TYPE, runId: view.getUint32(start + 2), purchases: view.getUint32(start + 6), supply: item.id };
  }
  if (spot >= ZOMBIE_SHOP.length || view.byteLength !== start + 1) throw new ZombieCodecError('bad buy point');
  return { type: ZOMBIE_ACTION_TYPE, spot };
}

/** `need(n)` throws if fewer than n bytes remain after the cursor. */
export function readZombie(view: DataView, start: number, need: (bytes: number) => void): ZombieStateMessage {
  let o = start;
  need(BODY_BYTES);
  const phase = ZOMBIE_PHASES[view.getUint8(o++)];
  if (!phase) throw new ZombieCodecError('bad zombie phase');
  const wave = view.getUint8(o++);
  const left = view.getUint8(o++);
  const nextAt = view.getUint32(o); o += 4;
  const kills = view.getUint16(o); o += 2;
  const status = view.getUint8(o++);
  if (status > 3) throw new ZombieCodecError('bad survivor status');
  const joined = !!(status & 1);
  let rescue: Rescue | undefined;
  if (status & 2) {
    need(BODY_BYTES + RESCUE_BYTES);
    const patient = view.getUint32(o), until = view.getUint32(o + 4);
    const helper = view.getUint32(o + 8), endsAt = view.getUint32(o + 12);
    if (!patient || !until || helper === patient || !!helper !== !!endsAt) throw new ZombieCodecError('bad rescue');
    rescue = { patient, until, helper, endsAt };
    o += RESCUE_BYTES;
  }
  const scrap = view.getUint32(o); o += 4;
  const runId = view.getUint32(o); o += 4;
  const purchases = view.getUint32(o); o += 4;
  const bits = view.getUint8(o++);
  const shelterUntil = view.getUint32(o); o += 4;
  const searched = view.getUint8(o++);
  const flags = view.getUint8(o++);
  const upgraded = flags & ~HAS_CHANNEL;
  let channel: SupplyChannel | null = null;
  if (flags & HAS_CHANNEL) {
    need(o - start + CHANNEL_BYTES + 1);
    channel = { site: view.getUint8(o), player: view.getUint32(o + 1), endsAt: view.getUint32(o + 5) };
    o += CHANNEL_BYTES;
  }
  checkProgress(searched, upgraded, channel);
  const squad = { runId, purchases, searched, upgraded, channel, guard: bits & 3, recovery: (bits >> 2) & 3, salvage: (bits >> 4) & 3,
    injured: !!(bits & 64), shelterUsed: !!(bits & 128), shelterUntil };
  const count = view.getUint8(o++);
  if (count > ZOMBIE_BOARD_SIZE) throw new ZombieCodecError('bad zombie board');
  if (o + count * ENTRY_BYTES > view.byteLength) throw new ZombieCodecError('message truncated');
  const board: ZombieResult[] = [];
  for (let i = 0; i < count; i++) {
    board.push({ wave: view.getUint8(o), kills: view.getUint16(o + 1), players: view.getUint8(o + 3) });
    o += ENTRY_BYTES;
  }
  need(o - start + OWN_BYTES);
  const points = view.getUint32(o); o += 4;
  const myKills = view.getUint16(o); o += 2;
  const armor = view.getUint8(o++);
  const rollWeapon = view.getUint8(o++);
  const rollAt = view.getUint32(o); o += 4;
  const notice = view.getUint8(o++);
  if (notice >= ZOMBIE_NOTICES.length) throw new ZombieCodecError('bad zombie notice');
  const noticeSeq = view.getUint8(o++);
  const n = view.getUint8(o++);
  if (o + n * RESERVE_BYTES !== view.byteLength) throw new ZombieCodecError('bad zombie state length');
  const reserve: ZombieReserve[] = [];
  for (let i = 0; i < n; i++) {
    const weapon = view.getUint8(o);
    if (weapon >= WEAPONS.length) throw new ZombieCodecError('bad reserve weapon');
    reserve.push({ weapon, rounds: view.getUint16(o + 1) });
    o += RESERVE_BYTES;
  }
  if (rollWeapon !== 255 && rollWeapon >= WEAPONS.length) throw new ZombieCodecError('bad roll weapon');
  return { type: ZOMBIE_STATE_TYPE, phase, wave, left, nextAt, kills, joined, ...(rescue && { rescue }), board, scrap, squad, points, myKills, armor, reserve, roll: { weapon: rollWeapon === 255 ? -1 : rollWeapon, at: rollAt }, notice, noticeSeq };
}
