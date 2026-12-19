import { ZOMBIE_BOARD_SIZE, ZOMBIE_PHASES, type PrepVote, type ZombiePhase, type ZombieResult } from '../zombies/rules';
import { ZOMBIE_NOTICES, ZOMBIE_SHOP } from '../zombies/shop';
import { SUPPLIES, type SquadStatus, type Supply } from '../zombies/supplies';
import { ALL_SUPPLIES, SUPPLY_SITES, type SupplyChannel } from '../zombies/supply-sites';
import { ZOMBIE_CITY_STAGES, type ZombieCityState } from '../zombies/city';
import { CITY_EVENT_KINDS, type CityEventState } from '../zombies/city-events';
import { cityEventSite } from '../zombies/event-sites';
import { CARE_ACTIONS, RECALL_SITES, helping, type CareOrder, type CareState } from '../zombies/rescue';
import { POWER_KINDS, POWER_LIMIT, POWER_TICKS, type PowerState } from '../zombies/powerups';
import { dropSite, dropWave, type DropState } from '../zombies/drops';
import { MERCHANT_INTERVAL, MERCHANT_SITES, MERCHANT_SLOTS, type MerchantOrder, type MerchantState } from '../zombies/merchant';
import { fortAction, type FortState } from '../zombies/fortifications';
import { fortSize, readFort, writeFort } from './fort-codec';
import { readWeaponCode, weaponCode } from './weapon-code';
import type { CrossingOrder, CrossingState } from '../zombies/crossing';
import { CROSSING_ORDER, crossingSize, ORDER_LENGTH, readCrossing, readOrder, writeCrossing, writeOrder } from './crossing-codec';

/** Wire bodies for Zombie Survival. codec.ts owns the header and dispatches here. */
export const ZOMBIE_STATE_TYPE = 17;
export const ZOMBIE_ACTION_TYPE = 26;

/** Only the run and the last accepted purchase identify a quote. Earning scrap never invalidates it. */
export type SquadOrder = { runId: number; purchases: number } & ({ supply: Supply } | { supply: 'build'; repairId: number });
/** Upgrade starts a hold at a site, or releases it with -1. */
export type ZombieActionMessage = { type: typeof ZOMBIE_ACTION_TYPE } & ({ ready: true } | { spot: number } | { upgrade: number } | SquadOrder | CareOrder | CrossingOrder | MerchantOrder | PrepVote);
const PREP_ORDER = 248;
const PREP_ORDER_BYTES = 10;
const HAS_PREP = 64; // spare bit of the five-entry board count
const MY_VOTE = 32;
const PREP_BYTES = 2;
const MERCHANT_ORDER = 249;
const MERCHANT_ORDER_BYTES = 1 + 1 + 4 + 4 + 4;
const CONFIRMED = 128; // high bit of the stock slot
const HAS_MERCHANT = 128; // high bit of the five-entry board count
const SECOND_WAVE = 128; // high bit of the merchant site
const MERCHANT_BYTES = 1 + 1 + 4;
const READY = 251;
const SQUAD_ORDER = 255;
const BUILD = 254;
const UPGRADE = 253;
const CARE = 252;
const CARE_BYTES = 18;
const CARE_HEADER_BYTES = 6;
const HAS_CARE = 16;
const HAS_FORT = 32;
const HAS_DROP = 64;
const HAS_TRAIL = 128;
const TRAIL_BYTES = 13;
const TRAILS = ['street', 'return', 'rise', 'pending'] as const;
const DROP_BYTES = 6;
// The high two bits of the phase byte flag optional sections.
const HAS_POWERS = 64;
const TIMED_POWERS = POWER_KINDS.filter(kind => POWER_TICKS[kind] > 0).length;
const ORDER_BYTES = 1 + 1 + 4 + 4;

// The low three bits hold the phase. No extra bytes outside an incident or its power window.
const HAS_INCIDENT = 8;
const HAS_CLAIM = 16;
const HAS_GRID = 32;
const HAS_CROSSING = 128;
const SALVAGED = 128; // high bit of the event kind

/** Spare rounds held for one gun (zombie rooms only: elsewhere reloads are free). */
export interface ZombieReserve {
  weapon: number;
  rare?: boolean;
  rounds: number;
}

/** Server → client: the room's game and the room's best results. Sent when either changes, and once to a newcomer (about 30 bytes). */
export interface ZombieStateMessage {
  type: typeof ZOMBIE_STATE_TYPE;
  revision: number;
  care?: CareState;
  drop?: DropState;
  powers?: PowerState;
  merchant?: MerchantState;
  fort?: FortState;
  /** Only on entry, resume or a new stage. The run ID is carried once in squad. */
  city?: ZombieCityState & { baseline: boolean };
  blackoutWarningTick?: number;
  event?: CityEventState;
  cityPowerUntil?: number;
  phase: ZombiePhase;
  /** Only present for connected survivors during a skippable preparation period. */
  prep?: { eligible: number; ready: number; mine: boolean };
  wave: number;
  /** Zombies left in this wave: on the street and still to come (capped at 65535). */
  left: number;
  /** Server-only information that cannot be reconstructed from the nearby pedestrian snapshot. */
  crossing?: CrossingState;
  trail?: { kind: typeof TRAILS[number]; x: number; z: number; until: number };
  /** The tick the countdown, breather or result screen ends (0 when there is none). */
  nextAt: number;
  /** The game's kills so far. */
  kills: number;
  /** Whether the receiving player has joined this game. */
  joined: boolean;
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
  roll: { weapon: number; at: number; rare?: boolean };
  /** The reply to their last buy (ZOMBIE_NOTICES), and a counter that changes with each reply. */
  notice: number;
  noticeSeq: number;
}

// Separate six-site masks for loot and upgrades. Only a live hold carries site, player and end tick.
const SQUAD_BYTES = 4 + 4 + 1 + 4 + 1 + 1;
const HAS_CHANNEL = 128;
const CHANNEL_BYTES = 1 + 4 + 4;
const RECALL_BYTES = 17; // Site ID, three coordinates and fallen player ID.
// Reuse the joined byte. Append the revision and optional fields after the reserves.
const JOINED = 1;
const HAS_CITY = 2;
const BASELINE = 4;
const WARNING = 8;
const CITY_BYTES = 6;
const BODY_BYTES = 4 + 1 + 1 + 2 + 4 + 2 + 1 + 4 + SQUAD_BYTES + 1;
const ENTRY_BYTES = 1 + 2 + 1;
/** points, myKills, armor, roll weapon, roll at, notice, noticeSeq, reserve count. */
const OWN_BYTES = 4 + 2 + 1 + 1 + 4 + 1 + 1 + 1;
const RESERVE_BYTES = 1 + 2;

export class ZombieCodecError extends Error {}

function eventFlags(m: ZombieStateMessage): number {
  return (m.event ? HAS_INCIDENT : 0) | (m.event?.claimedBy !== undefined ? HAS_CLAIM : 0) |
    (m.cityPowerUntil !== undefined ? HAS_GRID : 0);
}

function eventBytes(flags: number): number {
  return (flags & HAS_INCIDENT ? 6 : 0) + (flags & HAS_CLAIM ? 4 : 0) + (flags & HAS_GRID ? 4 : 0);
}

function positiveU32(n: number): boolean {
  return n > 0 && n === (n >>> 0);
}

function checkEvent(m: ZombieStateMessage): void {
  const { event, cityPowerUntil } = m;
  if (!event && cityPowerUntil === undefined) return;
  if (!positiveU32(m.squad.runId) || !positiveU32(m.wave) || (m.phase !== 'wave' && m.phase !== 'breather')) {
    throw new ZombieCodecError('city event outside run');
  }
  if (cityPowerUntil !== undefined && !positiveU32(cityPowerUntil)) throw new ZombieCodecError('bad city power timer');
  if (!event) return;
  const { kind, site, expiresAt, claimedBy, salvaged } = event;
  if (!CITY_EVENT_KINDS.includes(kind) || site !== (site & 255) || !cityEventSite(site) || !positiveU32(expiresAt) ||
      (claimedBy !== undefined && !positiveU32(claimedBy))) throw new ZombieCodecError('bad city event');
  if (salvaged && (!claimedBy || (kind !== 'cache' && kind !== 'helicopter' && kind !== 'convoy'))) {
    throw new ZombieCodecError('bad city salvage');
  }
}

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

// Three bits each for pickup and effect counts, then the last-collection flag.
// Without powers the phase flag is clear and the section costs zero bytes.
function powerBytes(pickups: number, effects: number, last: boolean): number {
  if (pickups > POWER_LIMIT || effects > TIMED_POWERS) throw new ZombieCodecError('too many power-ups');
  return 1 + pickups * 21 + effects * 5 + (last ? 9 : 0);
}

function checkPowers(state: PowerState): void {
  const positive = (n: number) => n > 0 && (n >>> 0) === n;
  const ids = new Set<number>();
  for (const p of state.pickups) {
    if (!positive(p.id) || ids.has(p.id) || !POWER_KINDS.includes(p.kind) || !positive(p.expiresAt) ||
        !Number.isFinite(Math.fround(p.x)) || !Number.isFinite(Math.fround(p.y)) || !Number.isFinite(Math.fround(p.z))) {
      throw new ZombieCodecError('bad power-up pickup');
    }
    ids.add(p.id);
  }
  const active = new Set<string>();
  for (const effect of state.effects) {
    if (!POWER_KINDS.includes(effect.kind) || !POWER_TICKS[effect.kind] || active.has(effect.kind) || !positive(effect.until)) {
      throw new ZombieCodecError('bad power-up effect');
    }
    active.add(effect.kind);
  }
  const last = state.last;
  if (last && (!positive(last.id) || !POWER_KINDS.includes(last.kind) || !positive(last.until))) {
    throw new ZombieCodecError('bad power-up notice');
  }
}

function writePowers(v: DataView, o: number, state: PowerState): number {
  checkPowers(state);
  v.setUint8(o++, state.pickups.length | (state.effects.length << 3) | (state.last ? 64 : 0));
  for (const p of state.pickups) {
    v.setUint8(o++, POWER_KINDS.indexOf(p.kind));
    v.setUint32(o, p.id);
    v.setFloat32(o + 4, p.x); v.setFloat32(o + 8, p.y); v.setFloat32(o + 12, p.z);
    v.setUint32(o + 16, p.expiresAt);
    o += 20;
  }
  for (const effect of state.effects) {
    v.setUint8(o++, POWER_KINDS.indexOf(effect.kind));
    v.setUint32(o, effect.until); o += 4;
  }
  if (state.last) {
    v.setUint8(o++, POWER_KINDS.indexOf(state.last.kind));
    v.setUint32(o, state.last.id); v.setUint32(o + 4, state.last.until); o += 8;
  }
  return o;
}

function readPowers(v: DataView, start: number): PowerState {
  if (start >= v.byteLength) throw new ZombieCodecError('missing power-up state');
  let o = start;
  const flags = v.getUint8(o++);
  const pickups = flags & 7, effects = (flags >> 3) & 7, last = !!(flags & 64);
  if (flags & 128 || start + powerBytes(pickups, effects, last) > v.byteLength) throw new ZombieCodecError('bad power-up length');
  const state: PowerState = { pickups: [], effects: [] };
  for (let i = 0; i < pickups; i++) {
    const kind = POWER_KINDS[v.getUint8(o++)]!;
    state.pickups.push({ kind, id: v.getUint32(o), x: v.getFloat32(o + 4), y: v.getFloat32(o + 8),
      z: v.getFloat32(o + 12), expiresAt: v.getUint32(o + 16) });
    o += 20;
  }
  for (let i = 0; i < effects; i++) {
    state.effects.push({ kind: POWER_KINDS[v.getUint8(o++)]!, until: v.getUint32(o) });
    o += 4;
  }
  if (last) state.last = { kind: POWER_KINDS[v.getUint8(o++)]!, id: v.getUint32(o), until: v.getUint32(o + 4) };
  checkPowers(state);
  return state;
}

export function zombieSize(m: ZombieStateMessage | ZombieActionMessage): number {
  if (m.type === ZOMBIE_ACTION_TYPE) {
    if ('prep' in m) return PREP_ORDER_BYTES;
    if ('merchant' in m) return MERCHANT_ORDER_BYTES;
    if ('crossing' in m) return ORDER_LENGTH;
    if ('care' in m) return CARE_BYTES;
    if ('ready' in m || 'spot' in m) return 1;
    if ('upgrade' in m) return 2;
    return ORDER_BYTES + (m.supply === 'build' ? 2 : 0);
  }
  const care = m.care;
  const careBytes = care ? CARE_HEADER_BYTES + 12 * care.patients.length + 13 * care.holds.length
    + (care.recalls?.length ? 1 + RECALL_BYTES * care.recalls.length : 0) : 0;
  return BODY_BYTES + (m.crossing ? crossingSize(m.crossing) : 0) + (m.drop ? DROP_BYTES : 0) + (m.fort ? fortSize(m.fort) : 0) + careBytes + (m.squad.channel ? CHANNEL_BYTES : 0)
    + (m.city ? CITY_BYTES : 0) + (m.blackoutWarningTick !== undefined ? 4 : 0) + (m.trail ? TRAIL_BYTES : 0)
    + (m.powers ? powerBytes(m.powers.pickups.length, m.powers.effects.length, !!m.powers.last) : 0)
    + eventBytes(eventFlags(m))
    + (m.prep ? PREP_BYTES : 0) + (m.merchant ? MERCHANT_BYTES : 0) + Math.min(m.board.length, ZOMBIE_BOARD_SIZE) * ENTRY_BYTES + OWN_BYTES + Math.min(m.reserve.length, 255) * RESERVE_BYTES;
}

function checkVote(v: PrepVote): void {
  if (!v.runId || (v.runId >>> 0) !== v.runId || !v.nextAt || (v.nextAt >>> 0) !== v.nextAt ||
    typeof v.prep !== 'boolean') throw new ZombieCodecError('bad ready vote');
}

function checkPrep(m: ZombieStateMessage): void {
  const p = m.prep;
  if (!p) return;
  if (!m.joined || m.crossing || !m.squad.runId || !m.nextAt || (m.phase !== 'countdown' && m.phase !== 'breather') ||
    typeof p.mine !== 'boolean' || !Number.isInteger(p.eligible) || p.eligible < 1 || p.eligible > 255 || !Number.isInteger(p.ready) ||
    p.ready < Number(p.mine) || p.ready > p.eligible - Number(!p.mine)) throw new ZombieCodecError('bad ready tally');
}

export function writeZombie(m: ZombieStateMessage | ZombieActionMessage, view: DataView, start: number): void {
  let o = start;
  if (m.type === ZOMBIE_ACTION_TYPE) {
    if ('prep' in m) {
      checkVote(m);
      view.setUint8(o++, PREP_ORDER);
      view.setUint8(o++, Number(m.prep));
      view.setUint32(o, m.runId);
      view.setUint32(o + 4, m.nextAt);
      return;
    }
    if ('merchant' in m) {
      checkMerchantOrder(m);
      view.setUint8(o++, MERCHANT_ORDER);
      view.setUint8(o++, m.merchant | (m.confirmed ? CONFIRMED : 0));
      view.setUint32(o, m.runId);
      view.setUint32(o + 4, m.purchases);
      view.setUint32(o + 8, m.visit);
      return;
    }
    if ('crossing' in m) return writeOrder(view, o, m);
    if ('care' in m) {
      checkCareOrder(m);
      view.setUint8(o++, CARE);
      view.setUint8(o++, CARE_ACTIONS.indexOf(m.care) | (m.renew ? 128 : 0));
      view.setUint32(o, m.runId);
      view.setUint32(o + 4, m.purchases);
      view.setUint32(o + 8, m.target);
      view.setUint32(o + 12, m.generation);
    } else if ('ready' in m) view.setUint8(o, READY);
    else if ('spot' in m) {
      if (!ZOMBIE_SHOP[m.spot]) throw new ZombieCodecError('bad shop spot');
      view.setUint8(o, m.spot);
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
  if (m.drop) checkDrop(m, m.drop);
  if (m.care) checkCare(m.care, m.drop);
  checkEvent(m);
  const phase = ZOMBIE_PHASES.indexOf(m.phase);
  if (phase < 0) throw new ZombieCodecError('unknown zombie phase');
  view.setUint8(o++, phase | eventFlags(m) | (m.crossing ? HAS_CROSSING : 0) | (m.powers ? HAS_POWERS : 0));
  view.setUint8(o++, Math.min(255, m.wave));
  view.setUint16(o, Math.min(0xffff, m.left)); o += 2;
  view.setUint32(o, m.nextAt >>> 0); o += 4;
  view.setUint16(o, Math.min(0xffff, m.kills)); o += 2;
  view.setUint8(o++, (m.trail ? HAS_TRAIL : 0) | (m.drop ? HAS_DROP : 0) | (m.fort ? HAS_FORT : 0) | (m.care ? HAS_CARE : 0) | (m.joined ? JOINED : 0) | (m.city ? HAS_CITY : 0) | (m.city?.baseline ? BASELINE : 0) |
    (m.blackoutWarningTick !== undefined ? WARNING : 0));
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
  view.setUint8(o++, board.length | (m.merchant ? HAS_MERCHANT : 0) | (m.prep ? HAS_PREP : 0) | (m.prep?.mine ? MY_VOTE : 0));
  if (m.prep) {
    checkPrep(m);
    view.setUint8(o++, m.prep.eligible);
    view.setUint8(o++, m.prep.ready);
  }
  if (m.merchant) {
    checkMerchant(m.merchant, s.runId, m.phase, m.wave);
    view.setUint8(o++, m.merchant.site | (m.wave === m.merchant.visit + 1 ? SECOND_WAVE : 0));
    view.setUint8(o++, m.merchant.sold);
    view.setUint32(o, m.merchant.visit); o += 4;
  }
  for (const e of board) {
    view.setUint8(o++, Math.min(255, e.wave));
    view.setUint16(o, Math.min(0xffff, e.kills)); o += 2;
    view.setUint8(o++, Math.min(255, e.players));
  }
  view.setUint32(o, Math.max(0, Math.min(0xffffffff, Math.round(m.points)))); o += 4;
  view.setUint16(o, Math.min(0xffff, m.myKills)); o += 2;
  view.setUint8(o++, Math.max(0, Math.min(255, Math.round(m.armor))));
  view.setUint8(o++, m.roll.weapon < 0 ? 255 : weaponCode(m.roll));
  view.setUint32(o, m.roll.at >>> 0); o += 4;
  view.setUint8(o++, m.notice);
  view.setUint8(o++, m.noticeSeq & 0xff);
  const reserve = m.reserve.slice(0, 255);
  view.setUint8(o++, reserve.length);
  for (const r of reserve) {
    view.setUint8(o++, weaponCode(r));
    view.setUint16(o, Math.max(0, Math.min(0xffff, r.rounds))); o += 2;
  }
  view.setUint32(o, m.revision); o += 4;
  if (m.powers) o = writePowers(view, o, m.powers);
  if (m.crossing) o = writeCrossing(view, o, m.crossing);
  if (m.event) {
    view.setUint8(o++, CITY_EVENT_KINDS.indexOf(m.event.kind) | (m.event.salvaged ? SALVAGED : 0));
    view.setUint8(o++, m.event.site);
    view.setUint32(o, m.event.expiresAt); o += 4;
    if (m.event.claimedBy !== undefined) { view.setUint32(o, m.event.claimedBy); o += 4; }
  }
  if (m.cityPowerUntil !== undefined) { view.setUint32(o, m.cityPowerUntil); o += 4; }
  if (m.trail) {
    checkTrail(m, m.trail);
    view.setUint8(o++, TRAILS.indexOf(m.trail.kind));
    view.setFloat32(o, m.trail.x); o += 4;
    view.setFloat32(o, m.trail.z); o += 4;
    view.setUint32(o, m.trail.until); o += 4;
  }
  if (m.city) {
    const index = ZOMBIE_CITY_STAGES.indexOf(m.city.stage);
    if (index < 0 || m.city.runId !== s.runId || !s.runId || !m.city.stageTick ||
      m.city.rainStart !== (m.city.rainStart & 255)) throw new ZombieCodecError('bad city transition');
    view.setUint8(o++, index);
    view.setUint32(o, m.city.stageTick); o += 4;
    view.setUint8(o++, m.city.rainStart);
  }
  if (m.blackoutWarningTick !== undefined) { view.setUint32(o, m.blackoutWarningTick); o += 4; }
  if (m.drop) {
    const d = m.drop;
    view.setUint8(o++, d.site);
    view.setUint8(o++, Number(d.rerouted) | (Number(d.landed) << 1) | (Number(d.opened) << 2));
    view.setUint32(o, d.landsAt); o += 4;
  }
  if (m.fort) o = writeFort(m.fort, view, o);
  if (m.care) {
    const c = m.care;
    view.setUint32(o, c.protectedUntil); o += 4;
    view.setUint8(o++, c.patients.length);
    view.setUint8(o++, c.holds.length);
    if (c.recalls?.length) {
      view.setUint8(o++, c.recalls.length);
      for (const site of c.recalls) {
        view.setUint8(o++, site.id);
        view.setFloat32(o, site.x); view.setFloat32(o + 4, site.y); view.setFloat32(o + 8, site.z);
        view.setUint32(o + 12, site.player); o += 16;
      }
    }
    for (const p of c.patients) {
      view.setUint32(o, p.id); view.setUint32(o + 4, p.bleedAt); view.setUint32(o + 8, p.pingUntil);
      o += 12;
    }
    for (const h of c.holds) {
      view.setUint8(o++, CARE_ACTIONS.indexOf(h.action));
      view.setUint32(o, h.player); view.setUint32(o + 4, h.target); view.setUint32(o + 8, h.endsAt);
      o += 12;
    }
  }
}

function checkTrail(m: ZombieStateMessage, trail: NonNullable<ZombieStateMessage['trail']>): void {
  const timed = trail.kind === 'return' || trail.kind === 'rise';
  if (!m.left || m.phase !== 'wave' || !TRAILS.includes(trail.kind) ||
      !Number.isFinite(Math.fround(trail.x)) || !Number.isFinite(Math.fround(trail.z)) ||
      trail.until !== (trail.until >>> 0) || timed !== !!trail.until) throw new ZombieCodecError('bad infected trail');
}

function checkDrop(m: ZombieStateMessage, d: DropState): void {
  if (!m.squad.runId || m.phase !== 'wave' || !dropWave(m.wave) || !dropSite(d.site) ||
      !Number.isInteger(d.landsAt) || d.landsAt <= 0 || d.landsAt > 0xffffffff || (d.opened && !d.landed)) {
    throw new ZombieCodecError('bad supply drop');
  }
}

function validVisit(runId: number, visit: number): boolean {
  return runId > 0 && runId === (runId >>> 0) && visit > 0 && visit === (visit >>> 0) && visit % MERCHANT_INTERVAL === 0;
}

function checkMerchantOrder({ merchant, runId, visit, purchases, confirmed }: MerchantOrder): void {
  if (!validVisit(runId, visit) || purchases !== (purchases >>> 0) || typeof confirmed !== 'boolean' ||
      !Number.isInteger(merchant) || merchant < 0 || merchant >= MERCHANT_SLOTS) throw new ZombieCodecError('bad merchant order');
}

function checkMerchant({ site, visit, sold }: MerchantState, runId: number, phase: ZombiePhase, wave: number): void {
  const open = phase === 'wave' ? wave === visit || wave === visit + 1 : phase === 'breather' && wave === visit;
  if (!open || !validVisit(runId, visit) || !Number.isInteger(site) || !MERCHANT_SITES[site] ||
      sold !== (sold & ((1 << MERCHANT_SLOTS) - 1))) throw new ZombieCodecError('bad merchant state');
}

function checkCareOrder(m: CareOrder): void {
  const targeted = helping(m.care) || fortAction(m.care) || m.care === 'open' || m.care === 'recall';
  if (!CARE_ACTIONS.includes(m.care) || !m.runId || targeted !== !!m.target ||
      (m.target >>> 0) !== m.target || (m.generation >>> 0) !== m.generation ||
      (m.care === 'recall' && m.target > RECALL_SITES) ||
      (m.care === 'open' && !dropSite(m.target)) ||
      (!m.generation && m.care !== 'release') || (m.renew && (m.care === 'release' || m.care === 'ping'))) {
    throw new ZombieCodecError('bad care request');
  }
}

function checkCare(c: CareState, drop?: DropState): void {
  if (c.patients.length + c.holds.length > 255) throw new ZombieCodecError('bad care state');
  const ids = new Set<number>();
  const helped = new Set<number>();
  for (const p of c.patients) {
    if (!p.id || !p.bleedAt || ids.has(p.id)) throw new ZombieCodecError('bad patient');
    ids.add(p.id);
  }
  const claimed = new Set<number>();
  if (c.recalls) {
    const sites = new Set<number>();
    for (const site of c.recalls) {
      if (!Number.isInteger(site.id) || site.id < 1 || site.id > RECALL_SITES || sites.has(site.id) ||
          ![site.x, site.y, site.z].every(n => Number.isFinite(Math.fround(n))) ||
          site.player !== (site.player >>> 0) || ids.has(site.player)) throw new ZombieCodecError('bad recall point');
      sites.add(site.id);
    }
  }
  for (const h of c.holds) {
    if (h.action === 'recall') {
      const player = c.recalls?.find(site => site.id === h.target)?.player;
      if (!player || claimed.has(player) || player === h.player) throw new ZombieCodecError('bad recall hold');
      claimed.add(player);
    }
    if (!h.player || ids.has(h.player) || !CARE_ACTIONS.includes(h.action) ||
        (h.action === 'drag') === !!h.endsAt ||
        (h.action === 'recall' ? !h.target || (h.target >>> 0) !== h.target :
          h.action === 'open' ? !drop?.landed || drop.opened || drop.site !== h.target :
          helping(h.action) ? helped.has(h.target) || !c.patients.some(p => p.id === h.target) : fortAction(h.action) !== !!h.target)) {
      throw new ZombieCodecError('bad care hold');
    }
    ids.add(h.player);
    if (helping(h.action)) helped.add(h.target);
  }
}

export function readZombieAction(view: DataView, start: number, need: (bytes: number) => void): ZombieActionMessage {
  need(1);
  const spot = view.getUint8(start);
  if (spot === PREP_ORDER) {
    if (view.byteLength !== start + PREP_ORDER_BYTES || view.getUint8(start + 1) > 1) throw new ZombieCodecError('bad ready vote');
    const vote = { prep: !!view.getUint8(start + 1), runId: view.getUint32(start + 2), nextAt: view.getUint32(start + 6) };
    checkVote(vote);
    return { type: ZOMBIE_ACTION_TYPE, ...vote };
  }
  if (spot === MERCHANT_ORDER) {
    if (view.byteLength !== start + MERCHANT_ORDER_BYTES) throw new ZombieCodecError('bad merchant order length');
    const slot = view.getUint8(start + 1);
    const m = { type: ZOMBIE_ACTION_TYPE, merchant: slot & ~CONFIRMED, confirmed: !!(slot & CONFIRMED),
      runId: view.getUint32(start + 2), purchases: view.getUint32(start + 6), visit: view.getUint32(start + 10) } as const;
    checkMerchantOrder(m);
    return m;
  }
  if (spot === CROSSING_ORDER) return { type: ZOMBIE_ACTION_TYPE, ...readOrder(view, start) };
  if (spot === READY) {
    if (view.byteLength !== start + 1) throw new ZombieCodecError('bad ready length');
    return { type: ZOMBIE_ACTION_TYPE, ready: true };
  }
  if (spot === CARE) {
    if (view.byteLength !== start + CARE_BYTES) throw new ZombieCodecError('bad care length');
    const bits = view.getUint8(start + 1);
    const care = CARE_ACTIONS[bits & 127];
    if (!care) throw new ZombieCodecError('bad care action');
    const m = { type: ZOMBIE_ACTION_TYPE, care, renew: !!(bits & 128), runId: view.getUint32(start + 2),
      purchases: view.getUint32(start + 6), target: view.getUint32(start + 10), generation: view.getUint32(start + 14) } as const;
    checkCareOrder(m);
    return m;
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
  const phaseCode = view.getUint8(o++);
  const phase = ZOMBIE_PHASES[phaseCode & ~(HAS_CROSSING | HAS_POWERS | HAS_INCIDENT | HAS_CLAIM | HAS_GRID)];
  if (!phase) throw new ZombieCodecError('bad zombie phase');
  if ((phaseCode & HAS_CLAIM) && !(phaseCode & HAS_INCIDENT)) throw new ZombieCodecError('city claim without event');
  let wave = view.getUint8(o++);
  const left = view.getUint16(o); o += 2;
  const nextAt = view.getUint32(o); o += 4;
  const kills = view.getUint16(o); o += 2;
  const status = view.getUint8(o++);
  const joined = !!(status & JOINED);
  if ((status & BASELINE) && !(status & HAS_CITY)) {
    throw new ZombieCodecError('bad city flags');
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
    need(BODY_BYTES + CHANNEL_BYTES);
    channel = { site: view.getUint8(o), player: view.getUint32(o + 1), endsAt: view.getUint32(o + 5) };
    o += CHANNEL_BYTES;
  }
  checkProgress(searched, upgraded, channel);
  const squad = { runId, purchases, searched, upgraded, channel, guard: bits & 3, recovery: (bits >> 2) & 3, salvage: (bits >> 4) & 3,
    injured: !!(bits & 64), shelterUsed: !!(bits & 128), shelterUntil };
  const boardFlags = view.getUint8(o++);
  const count = boardFlags & ~(HAS_MERCHANT | HAS_PREP | MY_VOTE);
  if ((boardFlags & MY_VOTE) && !(boardFlags & HAS_PREP)) throw new ZombieCodecError('ready without tally');
  let prep: ZombieStateMessage['prep'];
  if (boardFlags & HAS_PREP) {
    need(o - start + PREP_BYTES);
    const eligible = view.getUint8(o++);
    prep = { eligible, ready: view.getUint8(o++), mine: !!(boardFlags & MY_VOTE) };
  }
  if (count > ZOMBIE_BOARD_SIZE) throw new ZombieCodecError('bad zombie board');
  let merchant: MerchantState | undefined;
  if (boardFlags & HAS_MERCHANT) {
    need(o - start + MERCHANT_BYTES);
    const site = view.getUint8(o);
    merchant = { site: site & ~SECOND_WAVE, sold: view.getUint8(o + 1), visit: view.getUint32(o + 2) };
    o += MERCHANT_BYTES;
    // The regular wave byte caps at 255. The van still needs an accurate countdown beyond that.
    const fullWave = merchant.visit + (site & SECOND_WAVE ? 1 : 0);
    if (wave !== Math.min(fullWave, 255)) throw new ZombieCodecError('bad merchant wave');
    wave = fullWave;
    checkMerchant(merchant, runId, phase, wave);
  }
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
  const extra = 4 + eventBytes(phaseCode) + (status & HAS_TRAIL ? TRAIL_BYTES : 0) + (status & HAS_DROP ? DROP_BYTES : 0) + (status & HAS_CITY ? CITY_BYTES : 0) + (status & WARNING ? 4 : 0);
  if (o + n * RESERVE_BYTES + extra + (status & HAS_CARE ? CARE_HEADER_BYTES : 0) > view.byteLength) throw new ZombieCodecError('bad zombie state length');
  const reserve: ZombieReserve[] = [];
  for (let i = 0; i < n; i++) {
    reserve.push({ ...readWeaponCode(view.getUint8(o)), rounds: view.getUint16(o + 1) });
    o += RESERVE_BYTES;
  }
  const roll = { ...(rollWeapon === 255 ? { weapon: -1 } : readWeaponCode(rollWeapon)), at: rollAt };
  const revision = view.getUint32(o); o += 4;
  const message: ZombieStateMessage = { type: ZOMBIE_STATE_TYPE, revision, phase, wave, left, nextAt, kills, joined, board, scrap, squad, points, myKills, armor, reserve, roll, notice, noticeSeq };
  if (merchant) message.merchant = merchant;
  if (phaseCode & HAS_POWERS) {
    const powers = message.powers = readPowers(view, o);
    o += powerBytes(powers.pickups.length, powers.effects.length, !!powers.last);
  }
  if (phaseCode & HAS_CROSSING) {
    message.crossing = readCrossing(view, o);
    o += crossingSize(message.crossing);
  }
  if (o + extra - 4 + (status & HAS_CARE ? CARE_HEADER_BYTES : 0) > view.byteLength) throw new ZombieCodecError('short zombie state');
  if (prep) {
    message.prep = prep;
    checkPrep(message);
  }
  if (phaseCode & HAS_INCIDENT) {
    const code = view.getUint8(o++);
    const kind = CITY_EVENT_KINDS[code & ~SALVAGED];
    if (!kind) throw new ZombieCodecError('bad city event kind');
    message.event = { kind, site: view.getUint8(o++), expiresAt: view.getUint32(o) };
    o += 4;
    if (code & SALVAGED) message.event.salvaged = true;
    if (phaseCode & HAS_CLAIM) { message.event.claimedBy = view.getUint32(o); o += 4; }
  }
  if (phaseCode & HAS_GRID) { message.cityPowerUntil = view.getUint32(o); o += 4; }
  checkEvent(message);
  if (status & HAS_TRAIL) {
    const kind = TRAILS[view.getUint8(o++)];
    if (!kind) throw new ZombieCodecError('bad infected trail kind');
    message.trail = { kind, x: view.getFloat32(o), z: view.getFloat32(o + 4), until: view.getUint32(o + 8) };
    o += 12;
    checkTrail(message, message.trail);
  }
  if (status & HAS_CITY) {
    const stage = ZOMBIE_CITY_STAGES[view.getUint8(o++)];
    const stageTick = view.getUint32(o); o += 4;
    const rainStart = view.getUint8(o++);
    if (!runId || !stage || !stageTick || phase === 'idle' || phase === 'countdown') throw new ZombieCodecError('bad city transition');
    message.city = { runId, stage, stageTick, rainStart, baseline: !!(status & BASELINE) };
  }
  if (status & WARNING) {
    const warning = view.getUint32(o);
    if (!warning || !runId || wave < 5) throw new ZombieCodecError('bad blackout warning');
    message.blackoutWarningTick = warning;
    o += 4;
  }
  if (status & HAS_DROP) {
    const site = view.getUint8(o++), bits = view.getUint8(o++);
    if (bits & ~7) throw new ZombieCodecError('bad supply drop flags');
    message.drop = { site, rerouted: !!(bits & 1), landed: !!(bits & 2), opened: !!(bits & 4), landsAt: view.getUint32(o) };
    o += 4;
    checkDrop(message, message.drop);
  }
  if (status & HAS_FORT) {
    try { message.fort = readFort(view, o); }
    catch { throw new ZombieCodecError('bad fortification state'); }
    o += fortSize(message.fort);
    if (status & HAS_CARE && o + CARE_HEADER_BYTES > view.byteLength) throw new ZombieCodecError('short care state');
  }
  if (status & HAS_CARE) {
    const protectedUntil = view.getUint32(o); o += 4;
    const down = view.getUint8(o++);
    const active = view.getUint8(o++);
    // Care is the final section. Keep its original size outside revive waves.
    const extra = view.byteLength - o - down * 12 - active * 13;
    if (extra < 0) throw new ZombieCodecError('bad care state length');
    const c: CareState = { protectedUntil, patients: [], holds: [] };
    if (extra) {
      const count = view.getUint8(o++);
      if (!count || count > RECALL_SITES || extra !== 1 + count * RECALL_BYTES) throw new ZombieCodecError('bad recall count');
      c.recalls = [];
      for (let i = 0; i < count; i++, o += RECALL_BYTES) {
        c.recalls.push({ id: view.getUint8(o), x: view.getFloat32(o + 1), y: view.getFloat32(o + 5),
          z: view.getFloat32(o + 9), player: view.getUint32(o + 13) });
      }
    }
    for (let i = 0; i < down; i++, o += 12) {
      c.patients.push({ id: view.getUint32(o), bleedAt: view.getUint32(o + 4), pingUntil: view.getUint32(o + 8) });
    }
    for (let i = 0; i < active; i++, o += 12) {
      const action = CARE_ACTIONS[view.getUint8(o++)];
      if (!action || action === 'release' || action === 'ping') throw new ZombieCodecError('bad care action');
      c.holds.push({ action, player: view.getUint32(o), target: view.getUint32(o + 4), endsAt: view.getUint32(o + 8) });
    }
    checkCare(c, message.drop);
    message.care = c;
  }
  if (o !== view.byteLength) throw new ZombieCodecError('bad zombie state length');
  return message;
}
