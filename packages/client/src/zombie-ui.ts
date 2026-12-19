import { holdCss } from './survival-hold';
import { SupplyUpgradeUi } from './supply-upgrade';
import { type PrepVote, READY_WARNING_TICKS, CITY_EVENTS, CITY_EVENT_RADIUS, RECALL_INTERVAL, RECALL_TICKS, cityEventReward, cityEventSite, cityEventWeapon } from '@game/shared';
import { canAddWeapon, PRIMARY_LIMIT, primaryCount, rareWeapon, weaponBit, ALL_SUPPLIES, SUPPLY_BOOST, SUPPLY_HEAL, SUPPLY_SCRAP, SUPPLY_SITES, supplyBonus, bruteWave, hordeWave, zombieRoundEvent, shopAt, shopOffer, TICK_HZ, WEAPONS, ZOMBIE_NOTICES, ZOMBIE_SHOP, ZombieNotice, type ZombieRoundEvent, type ZombieStateMessage } from '@game/shared';
import { approachName, nearestInfected, LastThree, type Contact } from './last-three';
import { WaveClock } from './wave-clock';
import type { Bus } from './audio/chain';
import { deskKey, keyTag } from './input-hints';
import { fetchZombieRuns } from './zombie-leaderboard';

export interface ZombieHud {
  title: string;
  stat?: string;
  lines: string[];
}

const seconds = (ticks: number): number => Math.max(0, Math.ceil(ticks / TICK_HZ));
const points = (n: number): string => `${n.toLocaleString('en-US')} points`;
const setText = (el: HTMLElement, text = ''): void => {
  if (el.textContent !== text) el.textContent = text;
};

const events: Record<NonNullable<ZombieRoundEvent>, { live: string; end: string }> = {
  'blood-moon': { live: 'Blood Moon · Faster infected · 2× points', end: 'Blood Moon ended' },
  stampede: { live: 'Runner stampede · Watch your flanks', end: 'Stampede over' },
  fog: { live: 'Heavy fog · Stay close to your squad', end: 'Fog lifted' },
  outbreak: { live: 'Outbreak · More specialists', end: 'Outbreak contained' },
  boss: { live: 'Siege Brute · Dodge red & orange rings', end: 'Siege Brute defeated' },
  blackout: { live: 'Total blackout · Fuel the generators', end: 'Blackout ended' },
};

/** A weapon's name for the shop: 'Carbine', 'Sniper rifle', 'RPG'. */
export function gunName(weapon: number): string {
  const name = WEAPONS[weapon]?.name ?? '';
  if (name === 'rpg' || name === 'smg' || name === 'lmg') return name.toUpperCase();
  if (name === 'sniper') return 'Sniper rifle';
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** The crate grants its roll automatically, even if the player walks away while it spins. */
export function rarePreview(state: ZombieStateMessage | null, nearby: number | undefined, owned: number, touch: boolean) {
  if (!state?.joined || state.phase === 'idle' || state.phase === 'over') return null;
  const { roll } = state;
  const weapon = roll.rare ? roll.weapon : nearby;
  if (weapon === undefined) return null;
  const variant = rareWeapon(weapon);
  if (!variant) return null;
  let hint = '';
  if (!roll.rare && !canAddWeapon(owned, weapon, roll.weapon)) {
    const duplicate = owned & weaponBit(weapon);
    if (duplicate && state.reserve.some((r) => r.weapon === weapon && r.rare)) hint = 'Already carried';
    else if (!duplicate && primaryCount(owned) < PRIMARY_LIMIT) hint = 'Slot reserved by the crate';
    else {
      const equip = duplicate ? `your ${gunName(weapon)}` : 'a primary';
      hint = touch ? `Equip ${equip}, then tap Toss in Weapons` : `Equip ${equip} and press ${deskKey('G')} to toss it`;
    }
  }
  return { title: `${roll.rare ? 'Crate' : 'Rare'} · ${variant.name}`, perk: variant.perk, hint };
}

/**
 * What the buy point a player stands at offers them, as a title and a button label (E on a keyboard, a BUY button on
 * touch), or null away from one, in a car or out of the game. Pure, for tests.
 */
export function shopPrompt(state: ZombieStateMessage | null, x: number, z: number, onFoot: boolean, owned: number, inHand: number, touch: boolean): { spot: number; title: string; label: string; blocked?: boolean } | null {
  if (!state || !state.joined || !onFoot || state.phase === 'idle' || state.phase === 'over') return null;
  const spot = shopAt(x, z);
  if (spot < 0) return null;
  const offer = shopOffer(spot, owned, inHand);
  const key = keyTag('E', touch);
  const short = offer && state.points < offer.price ? ` · you have ${state.points.toLocaleString('en-US')}` : '';
  const price = offer ? offer.price.toLocaleString('en-US') : '';
  switch (offer?.what) {
    case 'gun':
      if (!canAddWeapon(owned, offer.weapon, state.roll.weapon)) {
        const label = primaryCount(owned) < PRIMARY_LIMIT ? 'Slot reserved by the crate' : touch ? 'Equip a primary, then tap Toss in Weapons' : `Equip a primary and press ${deskKey('G')} to toss it`;
        return { spot, title: 'Primary slots full', label, blocked: true };
      }
      return { spot, title: `${gunName(offer.weapon)} on the wall`, label: `Buy ${gunName(offer.weapon)} · ${price}${short}${key}` };
    case 'ammo':
      return { spot, title: ZOMBIE_SHOP[spot]!.kind === 'ammo' ? 'Ammo crate' : `${gunName(offer.weapon)} on the wall`, label: `Refill ${gunName(offer.weapon)} ammo · ${price}${short}${key}` };
    case 'armor':
      return { spot, title: 'Body armor: soaks zombie bites', label: `Buy armor · ${price}${short}${key}` };
    case 'crate':
      return state.roll.weapon >= 0 ? { spot, title: 'Mystery crate', label: 'Rolling…' } : { spot, title: 'Mystery crate: a random gun', label: `Roll the crate · ${price}${short}${key}` };
    default:
      return { spot, title: 'Ammo crate', label: 'Draw a gun to buy its ammo' };
  }
}

/**
 * What the Zombie Survival overlay says, or null with nothing to say (no game state: not a Zombie Survival room).
 * `tick` is the server tick as the client estimates it. Pure, so the wording is unit-tested.
 */
export function zombieHud(state: ZombieStateMessage | null, tick: number, compact = false, id = 0): ZombieHud | null {
  if (!state) return null;
  if (state.phase === 'idle' || state.phase === 'over') {
    if (state.crossing?.route === 'evacuated') {
      const c = state.crossing;
      return { title: 'Evacuated · Wave 5', lines: [
        c.members.length + ' aboard · ' + state.kills + ' kills',
        c.job === 'safe' ? 'Mechanic rescued' : 'Mechanic left behind',
        'Room result · Next run in ' + seconds(state.nextAt - tick) + 's',
      ] };
    }
    const board = state.board.slice(0, 3).map((r, i) => `${i + 1}. wave ${r.wave}, ${r.kills} kills${r.players > 1 ? `, ${r.players} players` : ''}`);
    const best = board.length ? ['Best games in this room', ...board] : [];
    if (state.phase === 'idle') return { title: 'Zombie Survival', lines: ['The next game is starting', ...best] };
    return { title: `Game over: wave ${state.wave}`, lines: [`Room: ${state.kills} kills · you: ${state.myKills}`, ...best] };
  }
  const left = state.left >= 65535 ? '65535+' : state.left;
  const horde = hordeWave(state.wave + (state.phase === 'breather' ? 1 : 0), state.squad.runId);
  const title = `${horde ? 'Horde · ' : ''}${bruteWave(state.wave) ? 'Brute wave' : 'Wave'} ${state.wave}: ${left} left`;
  const patient = state.care?.patients.find(p => p.id === id);
  if (!state.joined && patient) {
    const revive = state.care?.holds.find(h => h.action === 'revive' && h.target === id);
    return { title: revive ? `Being revived · ${seconds(revive.endsAt - tick)}s` : `Downed · ${seconds(patient.bleedAt - tick)}s to rescue`,
      lines: [revive ? 'Cover your teammate with your pistol.' : 'Crawl to cover and use your pistol.'] };
  }
  if (!state.joined) {
    const site = id && state.care?.recalls?.find(r => r.player === id);
    if (site) {
      const hold = state.care?.holds.find(h => h.action === 'recall' && h.target === site.id);
      if (hold) return { title, lines: ['♥ Being revived · ' + seconds(hold.endsAt - tick) + 's'] };
      if (state.phase === 'wave') return { title, lines: ['♥ Your squad can revive you at a heart marker · ' + seconds(RECALL_TICKS) + 's'] };
    } else if (state.phase === 'wave' && state.care?.recalls?.length) {
      return { title, lines: ['♥ Waiting for a free revive point'] };
    }
    const next = state.wave + RECALL_INTERVAL - state.wave % RECALL_INTERVAL;
    return { title, lines: [state.crossing && next > 5 ? 'Watching your squad until the next run.' : '♥ Next revive points · Wave ' + next] };
  }
  const wait = seconds(state.nextAt - tick);
  const countdown = `Zombies in ${wait}`;
  const brute = state.phase === 'breather' && bruteWave(state.wave + 1);
  const shield = state.squad.shelterUntil > tick ? `Shield ${seconds(state.squad.shelterUntil - tick)}s` : '';
  // Keep these on the HUD, independent of purchase notices and the one-shot clock sounds.
  const event = zombieRoundEvent(state.wave, state.squad.runId, !!state.crossing);
  const lines: string[] = [];
  if (state.phase === 'wave' && event) lines.push(events[event].live);
  if (state.phase === 'breather') {
    if (event) lines.push(events[event].end);
    const nextEvent = zombieRoundEvent(state.wave + 1, state.squad.runId, !!state.crossing);
    if (nextEvent) lines.push('Next · ' + events[nextEvent].live);
  }
  if (compact) {
    const next = state.crossing && state.wave === 5 ? 'Ferry departs in ' + wait + 's' : `${horde ? 'Horde · ' : ''}${brute ? 'Brute' : 'Wave'} ${state.wave + 1} in ${wait}s`;
    if (brute) lines.push('Get out of the orange ring');
    return {
      title: state.phase === 'countdown' ? countdown : state.phase === 'breather' ? next : title,
      stat: shield || (state.prep ? `${state.scrap} scrap` : `${state.points.toLocaleString('en-US')} pts`),
      lines,
    };
  }
  // Points and kills are the player's own; the room's total is labelled as such, so a player who never fired doesn't
  // read the whole room's kills as theirs (#958).
  const fund = `Squad · ${state.scrap.toLocaleString('en-US')} scrap${shield ? ' · ' + shield : ''}`;
  const mine = `You: ${points(state.points)} · ${state.myKills} ${state.myKills === 1 ? 'kill' : 'kills'} (room ${state.kills})`;
  switch (state.phase) {
    case 'countdown':
      return { title: countdown, lines: [state.prep ? 'Build defenses or ready up to start early.' : 'Stay together. Wave 1 is coming.', fund] };
    case 'wave':
      return { title, lines: [...lines, mine, fund] };
    case 'breather':
      return { title: horde ? 'Horde incoming' : `Wave ${state.wave} cleared`, lines: [
        brute ? `Brute in ${wait} · Get out of the orange ring` : `Next wave in ${wait}`,
        ...lines, mine, fund,
      ] };
    default:
      return null;
  }
}

const arrows = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'];

export function bearingArrow(dx: number, dz: number, yaw: number): string {
  const bearing = Math.atan2(dx, -dz) + yaw;
  return arrows[Math.round(bearing * 4 / Math.PI) & 7]!;
}

/** The open offer follows the camera. A claim always shows the server's payout, even if our inventory changed. */
export function cityEventGuide(state: ZombieStateMessage | null, tick: number, x: number, z: number, yaw: number, id: number, owned: number) {
  if (!state?.joined || (state.phase !== 'wave' && state.phase !== 'breather')) return null;
  const event = state.event;
  if (!event || event.expiresAt <= tick) return null;
  const site = cityEventSite(event.site);
  if (!site) return null;
  const { title } = CITY_EVENTS[event.kind];
  if (event.claimedBy !== undefined) {
    const route = event.claimedBy === id ? '✓ You claimed it' : '✓ Teammate claimed it';
    return { title, route, timer: '', reward: cityEventReward(event) };
  }
  const dx = site.x - x, dz = site.z - z;
  const distance = Math.hypot(dx, dz);
  const route = distance <= CITY_EVENT_RADIUS + 5
    ? `${site.name} · Reach on foot`
    : `${bearingArrow(dx, dz, yaw)} ${site.name} · ${Math.round(distance)} m`;
  const weapon = cityEventWeapon(event.kind);
  const salvaged = weapon !== undefined && !canAddWeapon(owned, weapon, state.roll.weapon);
  return { title, route, timer: seconds(event.expiresAt - tick) + 's', reward: cityEventReward(salvaged ? { ...event, salvaged } : event) };
}

/** Only help with cleanup. Use the same interpolated people as the street, never a stale last-known position. */
export function infectedGuide(state: ZombieStateMessage | null, peds: readonly Contact[], x: number, z: number, yaw: number, y = 0, caption = false): string {
  if (!state?.joined || state.phase !== 'wave' || state.left < 1) return '';
  const trail = state.trail;
  if (trail) {
    if (trail.kind === 'rise') return 'Rising soon';
    if (trail.kind === 'pending') return 'Infected regrouping';
    const arrow = bearingArrow(trail.x - x, trail.z - z, yaw);
    if (trail.kind === 'return') return `${arrow} Infected returning`;
    const distance = Math.round(Math.hypot(trail.x - x, trail.z - z));
    return distance < 3 ? 'Infected regrouping' : `${arrow} Return to street · ${distance} m`;
  }
  if (state.left > 3) return '';
  const nearest = nearestInfected(peds, x, z);
  if (!nearest) return '';
  const d = Math.hypot(nearest.x - x, nearest.z - z);
  const distance = d < 1 ? '<1 m' : bearingArrow(nearest.x - x, nearest.z - z, yaw) + ' ' + Math.round(d) + ' m';
  return [caption ? 'Rattle' : '', distance, approachName(nearest, y)].filter(Boolean).join(' · ');
}

/** Camera-relative like the minimap. The nearest open building is a suggestion, never a forced waypoint. */
export function supplyGuide(searched: number, x: number, z: number, yaw: number, target?: typeof SUPPLY_SITES[number]) {
  let best = Infinity;
  let next: typeof SUPPLY_SITES[number] | undefined;
  for (let i = 0; i < SUPPLY_SITES.length; i++) {
    if (searched & (1 << i)) continue;
    const site = SUPPLY_SITES[i]!;
    const dx = site.x - x;
    const dz = site.z - z;
    const d = dx * dx + dz * dz;
    if (site === target) { best = d; next = site; break; }
    if (d < best) { best = d; next = site; }
  }
  if (!next) return null;
  const arrow = bearingArrow(next.x - x, next.z - z, yaw);
  return { site: next, text: `${arrow} ${next.name} · ${Math.round(Math.sqrt(best))} m` };
}

export function supplyNews(before: ZombieStateMessage | null, after: ZombieStateMessage): string {
  if (!before?.joined || !after.joined || before.squad.runId !== after.squad.runId) return '';
  const gained = supplyBonus(after.squad) - supplyBonus(before.squad);
  if (gained > 0) return 'Squad upgraded · +' + gained + '% shot damage';
  if (before.squad.channel && !after.squad.channel) return 'Upgrade interrupted';
  const restocked = before.squad.searched === ALL_SUPPLIES && after.squad.searched !== ALL_SUPPLIES;
  const found = after.squad.searched & (restocked ? ALL_SUPPLIES : ~before.squad.searched);
  if (!found) return restocked ? 'Buildings restocked' : '';
  const sites = SUPPLY_SITES.filter((_, i) => found & (1 << i));
  const aid = sites.filter((s) => s.kind === 'aid').length;
  const ammo = sites.length - aid;
  const items = [aid && `Heal up to ${SUPPLY_HEAL * aid} HP`, ammo && `Up to ${ammo} spare mag${ammo === 1 ? '' : 's'}`, `+${SUPPLY_SCRAP * sites.length} scrap`];
  return items.filter(Boolean).join(' · ');
}

const CSS = `
${holdCss}
.zb-stack{position:fixed;top:calc(env(safe-area-inset-top) + 56px);inset-inline:0;display:flex;flex-direction:column;align-items:center;gap:7px;z-index:26;pointer-events:none}
.zb{position:relative;text-align:center;font:600 13px system-ui,sans-serif;color:#f4efe2;text-shadow:0 1px 2px rgba(0,0,0,.7);background:rgba(20,28,16,.65);border:1px solid rgba(140,200,90,.55);border-radius:10px;padding:6px 12px;display:none;max-width:calc(100vw - 24px)}
.zb{width:max-content;box-sizing:border-box}
.zb .record{color:#ffd27a;margin-top:4px}
.zb .zb-death{margin:4px 0;color:#ffb099;font-weight:800;font-size:15px}
.zb .zb-death:empty{display:none}
.zb .record:empty{display:none}
.zb b{display:block;font-size:17px;color:#b8e986}
.zb span{display:block;opacity:.9;font-size:12px}
.zb-compact{padding:3px 9px;border-radius:8px;background:#101c16d9;border-color:#a6de804d}
.zb-compact .sq-bar{display:none}
.zb-ready{margin-top:6px;pointer-events:auto;cursor:pointer;touch-action:manipulation;font:700 12px system-ui;font-variant-numeric:tabular-nums;border:1px solid #a6de8099;background:#b8e986;color:#152313;border-radius:7px;padding:6px 12px}
.zb-ready[aria-pressed=true]{background:#213729;color:#d3f5b3}
.zb-ready:focus-visible{outline:2px solid #ffda98}
@media (pointer:coarse){.zb-ready{min-height:40px;margin-top:11px}}
.zb-toggle{position:relative;display:flex;align-items:center;justify-content:center;gap:9px;min-height:22px;width:100%;padding:0;background:none;border:0;font:inherit;color:inherit;font-variant-numeric:tabular-nums}
.zb-toggle:enabled{pointer-events:auto;cursor:pointer;touch-action:manipulation}
.zb-toggle:enabled:after{content:'';width:6px;height:6px;border:solid #c5e8ac;border-width:0 2px 2px 0;transform:translateY(-2px) rotate(45deg)}
.zb-toggle[aria-expanded=true]:after{transform:translateY(2px) rotate(225deg)}
.zb-toggle kbd{color:#c5e8ac;font:700 11px system-ui}
.zb-toggle:disabled kbd,.zb-toggle span:empty{display:none}
.zb-compact b{font-size:13px}
.zb-compact .zb-toggle span{padding-left:9px;border-left:1px solid #ffffff45;color:#ffda98}
.zb .zb-toggle .zb-nearest{color:#ffab91;white-space:normal;text-wrap:balance;font-weight:750;opacity:1}
@media(max-width:360px){.zb-compact .zb-toggle{gap:6px}.zb-compact b{font-size:12px}.zb-compact .zb-toggle span{font-size:11px;padding-left:6px}}
@media (pointer:coarse){.zb-toggle:enabled:before{content:'';position:absolute;inset:-11px -8px}}
@media (max-height:600px) and (min-width:520px){
  .zb-stack{top:calc(env(safe-area-inset-top) + 52px);gap:4px}
  body:not(:has(.power-hud:not([hidden]))) .zb-stack:has(.zb-toggle[aria-expanded=true]){top:calc(env(safe-area-inset-top) + 8px)}
  .zb:not(.zb-compact):has(.sq-bar:not([hidden])){display:grid!important;align-items:center;column-gap:8px;padding:4px 8px}
  .zb b{font-size:14px}.zb span{font-size:11px}
  .zb .sq-bar{margin:0;grid-column:2;grid-row:1/4}
  .zb .sq-bar button{padding-inline:6px}
}
.zb .zb-guide{display:flex;align-items:center;justify-content:center;gap:6px;background:#0d1818c9;border-radius:6px;margin:5px 0 0;padding:4px 7px;white-space:nowrap;font-size:12px;color:#ffcb78;font-variant-numeric:tabular-nums}
.zb .zb-guide[data-kind=aid]{color:#71f5d8}
.zb .zb-guide[hidden],.zb-channel[hidden],.zb-upgrade[hidden]{display:none}
.zb .zb-guide[data-kind=upgrade]{color:#8edaff}
.zb-channel{min-width:165px;margin:4px 0 0;padding:4px 7px 6px;border-radius:7px;color:var(--edge);background:linear-gradient(125deg,var(--base),#111822);font-variant-numeric:tabular-nums}
.zb-channel span{opacity:1;font-weight:700}
.zb-upgrade{position:fixed;z-index:28;left:50%;transform:translateX(-50%);bottom:calc(env(safe-area-inset-bottom) + 84px);padding:7px 12px;max-width:70vw;width:max-content;min-height:44px;font:700 13px system-ui,sans-serif;touch-action:none;user-select:none;-webkit-touch-callout:none}
.zb-upgrade:active{filter:brightness(1.12)}
@media(max-height:480px){.zb-upgrade{font-size:11px;bottom:calc(env(safe-area-inset-bottom) + 54px)}}
.zb .zb-guide strong{border-left:1px solid #ffffff45;padding-left:6px;color:#f7f7e9;font-size:11px}
.zb .zb-guide span{font-size:inherit}
.zb-event:not([hidden]){position:fixed;left:calc(env(safe-area-inset-left) + 12px);top:calc(env(safe-area-inset-top) + 170px);z-index:18;pointer-events:none;display:grid;grid-template-columns:1fr auto;gap:2px 6px;width:214px;padding:7px 10px;background:#101c16e6;border-left:3px solid #ffce80;border-radius:3px 8px 8px 3px;font:600 12px/1.3 system-ui,sans-serif;font-variant-numeric:tabular-nums;color:#f4efe2;text-wrap:balance}
.zb-event-title,.zb-event-timer{color:#ffda98;font-weight:800}
.zb-event-route,.zb-event-reward,.zb-event-power{grid-column:1/-1}
.zb-event-reward{color:#b8e986}
.zb-event-power{color:#8edaff}
.zb-event :empty{display:none}
@media(max-height:429px){.zb-event:not([hidden]){top:calc(env(safe-area-inset-top) + 154px)}}
@media(max-height:480px),(max-width:760px){.zb-event:not([hidden]){width:192px;padding:4px 6px;gap:1px 4px;font-size:11px}}
@media(max-width:760px) and (min-height:361px){.zb-stack:has(.zb:not(.zb-compact)) + .zb-event:not([hidden]){top:calc(env(safe-area-inset-top) + 224px)}}
@media(max-width:540px) and (orientation:portrait){.zb-event:not([hidden]){top:calc(env(safe-area-inset-top) + 224px)}}
@media(max-height:480px),(max-width:540px){.zb .zb-guide{font-size:10px;padding:2px 4px;gap:4px;margin-top:2px;white-space:normal}.zb .zb-guide strong{font-size:10px}}
.zs{position:fixed;left:50%;bottom:calc(env(safe-area-inset-bottom) + 84px);transform:translateX(-50%);z-index:28;display:none;flex-direction:column;align-items:center;gap:6px;max-width:calc(100vw - 24px);pointer-events:none;font:600 13px system-ui,sans-serif;color:#f4efe2;text-shadow:0 1px 2px rgba(0,0,0,.6)}
.zs div{background:rgba(20,28,16,.74);border:1px solid rgba(140,200,90,.6);border-radius:999px;padding:8px 16px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
.zs:has(.zs-rare){width:max-content}
.zs:has(.zs-rare):has(~.zb-upgrade:not([hidden])){bottom:calc(env(safe-area-inset-bottom) + 134px)}
.zs .zs-rare{background:#211732eb;border-color:#c083ffbd;border-radius:10px;box-sizing:border-box;text-align:center;white-space:normal;text-wrap:balance;padding:6px 12px;line-height:1.35}
.zs .zs-rare b{display:block;color:#e0baff;font-weight:800}
.zs .zs-rare small{display:block;font-size:12px;color:#ffda98}
@media(max-height:480px),(max-width:540px){.zs .zs-rare{font-size:12px;padding:4px 8px}}
.zs button{pointer-events:auto;font:inherit;color:#122008;background:#b8e986;border:0;border-radius:8px;padding:8px 14px;min-height:44px;touch-action:manipulation;cursor:pointer;text-shadow:none}
.zt{max-width:85vw;text-align:center;order:1;pointer-events:none;background:rgba(20,28,16,.78);border-radius:10px;padding:6px 12px;font:600 13px system-ui,sans-serif;color:#f4efe2;display:none}
`;

/** One line during play. Expand for squad actions and stats, or pin a supply site to keep its directions. */
export class ZombieUi {
  private readonly style = document.createElement('style');
  /** Stack changing wave details, care warnings and notices without measuring each frame. */
  readonly stack = document.createElement('div');
  private readonly root = document.createElement('div');
  private readonly toggle = document.createElement('button');
  private readonly title = document.createElement('b');
  private readonly nearest = document.createElement('span');
  private readonly stat = document.createElement('span');
  private expanded = false;
  private readonly summary = document.createElement('div');
  private readonly ready = document.createElement('button');
  readonly powerExtras = document.createElement('div');
  private readonly record = document.createElement('span');
  private readonly cause = document.createElement('span');
  private recordRequest?: AbortController;
  private readonly shop = document.createElement('div');
  readonly upgrade: SupplyUpgradeUi;
  private readonly guide = document.createElement('div');
  private readonly direction = document.createElement('span');
  private readonly bonus = document.createElement('strong');
  private readonly toast = document.createElement('div');
  private readonly event = document.createElement('aside');
  private readonly eventTitle = document.createElement('strong');
  private readonly eventTimer = document.createElement('span');
  private readonly eventRoute = document.createElement('span');
  private readonly eventReward = document.createElement('span');
  private readonly eventPower = document.createElement('span');
  private playerId = 0;
  private owned = 0;
  private state: ZombieStateMessage | null = null;
  /** Base weapon ids carrying a perk. Recompute only on a state change. */
  rareWeapons = 0;
  private readonly clock = new WaveClock();
  private lastThree = new LastThree();
  localResults = false;
  private shown = '';
  private shownShop = '';
  private offer: ReturnType<typeof shopPrompt> = null;
  private lastSeq = -1;
  private toastUntil = 0;

  constructor(
    private readonly send: (spot: number) => void = () => {},
    private readonly touch = false,
    private readonly actions?: HTMLElement,
    sendUpgrade: (site: number) => void = () => {},
    private readonly busy = () => false,
    private readonly sendVote: (vote: PrepVote) => void = () => {},
  ) {
    this.style.textContent = CSS;
    document.head.appendChild(this.style);
    this.root.className = 'zb';
    this.toggle.className = 'zb-toggle';
    this.toggle.title = 'Zombie Survival details' + keyTag('F6', touch);
    this.nearest.className = 'zb-nearest';
    this.nearest.title = 'Nearest infected';
    this.toggle.append(this.title, this.nearest, this.stat);
    if (!touch) {
      const key = document.createElement('kbd');
      key.textContent = 'F6';
      this.toggle.append(key);
    }
    this.toggle.onclick = () => {
      if (!this.busy()) this.expanded = !this.expanded;
      this.toggle.blur();
    };
    this.ready.className = 'zb-ready';
    this.ready.hidden = true;
    this.ready.title = 'When everyone is ready, the last three seconds begin';
    this.ready.onclick = () => { this.vote(); this.ready.blur(); };
    this.guide.className = 'zb-guide';
    this.guide.hidden = true;
    this.guide.append(this.direction, this.bonus);
    this.upgrade = new SupplyUpgradeUi(touch, sendUpgrade);
    this.cause.className = 'zb-death';
    this.root.append(this.toggle, this.cause, this.summary, this.guide, this.upgrade.channel, this.ready);
    if (this.actions) this.root.append(this.actions);
    this.record.className = 'record';
    this.root.append(this.record, this.powerExtras);
    this.shop.className = 'zs';
    this.toast.className = 'zt';
    this.event.className = 'zb-event';
    this.event.hidden = true;
    this.event.setAttribute('aria-label', 'Optional city event');
    this.eventTitle.className = 'zb-event-title';
    this.eventTimer.className = 'zb-event-timer';
    this.eventRoute.className = 'zb-event-route';
    this.eventReward.className = 'zb-event-reward';
    this.eventPower.className = 'zb-event-power';
    this.event.append(this.eventTitle, this.eventTimer, this.eventRoute, this.eventReward, this.eventPower);
    this.stack.className = 'zb-stack';
    this.stack.append(this.root, this.toast);
    document.body.append(this.stack, this.event, this.shop, this.upgrade.prompt);
    window.addEventListener('keydown', this.onKey);
  }

  /** The buy point offer showing, for tests and the debug hook. */
  get prompting(): ReturnType<typeof shopPrompt> {
    return this.offer;
  }

  /** The reply to the last buy on screen, '' when none. */
  get notice(): string {
    return this.toast.style.display === 'block' ? this.toast.textContent ?? '' : '';
  }

  /** Each frame with the local player: where they are, on foot or not, what they carry and hold. */
  shopFrame(x: number, z: number, onFoot: boolean, owned: number, inHand: number, nearby?: number): void {
    this.owned = owned;
    this.offer = shopPrompt(this.state, x, z, onFoot, owned, inHand, this.touch);
    const rare = onFoot ? rarePreview(this.state, nearby, owned, this.touch) : null;
    const o = this.state?.roll.rare && this.offer?.label === 'Rolling…' ? null : this.offer;
    const key = (o ? `${o.title}|${o.label}` : '') + (rare ? `|${rare.title}|${rare.hint}` : '');
    if (key !== this.shownShop) {
      this.shownShop = key;
      this.shop.style.display = o || rare ? 'flex' : 'none';
      this.shop.replaceChildren();
      if (rare) {
        const card = document.createElement('div');
        card.className = 'zs-rare';
        const title = document.createElement('b');
        title.textContent = rare.title;
        card.append(title, rare.perk);
        if (rare.hint) {
          const hint = document.createElement('small');
          hint.textContent = rare.hint;
          card.append(hint);
        }
        this.shop.append(card);
      }
      if (o) {
        const title = document.createElement('div');
        // A keyboard player reads the whole offer on one line; touch gets the title and a button.
        title.textContent = this.touch && !o.blocked ? o.title : `${o.title}: ${o.label}`;
        this.shop.append(title);
        if (this.touch && !o.blocked && o.label !== 'Rolling…') {
          const b = document.createElement('button');
          b.textContent = o.label;
          b.addEventListener('click', () => this.send(o.spot));
          this.shop.append(b);
        }
      }
    }
    if (this.toastUntil && performance.now() > this.toastUntil) {
      this.toastUntil = 0;
      this.toast.style.display = 'none';
    }
  }

  private vote(): void {
    const s = this.state;
    if (s?.prep && !this.ready.hidden && !this.busy()) this.sendVote({ runId: s.squad.runId, nextAt: s.nextAt, prep: !s.prep.mine });
  }

  private onKey = (e: KeyboardEvent): void => {
    if (e.code === 'F8' && !this.ready.hidden && !e.ctrlKey && !e.metaKey && !e.altKey && !e.defaultPrevented && !this.busy()) {
      e.preventDefault();
      if (!e.repeat) this.vote();
      return;
    }
    if (e.code === 'F6' && this.active && !e.ctrlKey && !e.metaKey && !e.altKey && !e.defaultPrevented && !this.busy()) {
      e.preventDefault();
      if (!e.repeat) this.expanded = !this.expanded;
      return;
    }
    if (e.repeat || e.code !== 'KeyE' || !this.offer || this.offer.blocked) return;
    this.send(this.offer.spot);
  };

  get latest(): ZombieStateMessage | null {
    return this.state;
  }

  private get active(): boolean {
    return !!this.state?.joined && this.state.phase !== 'idle' && this.state.phase !== 'over';
  }

  private patient = 0;

  // The server keeps a downed survivor at 1 HP in snapshots until the rescue is resolved.
  get downed(): boolean {
    return this.patient !== 0;
  }

  /** Keep the local death notice through spectating and the results, even with the replay disabled. */
  death(caption: string): void {
    this.cause.textContent = caption;
  }

  update(state: ZombieStateMessage | null, id = 0): void {
    this.playerId = id;
    this.lastThree.observe(this.state, state);
    if (!state || state.joined || state.phase === 'idle' || state.phase === 'countdown') this.cause.textContent = '';
    this.patient = state?.care?.patients.some(a => a.id === id) ? id : 0;
    // Once on entering the result screen. The room's own scores remain available offline.
    if (state?.phase !== this.state?.phase) {
      this.recordRequest?.abort();
      this.record.textContent = '';
      if (!this.localResults && state?.phase === 'over') {
        const { signal } = this.recordRequest = new AbortController();
        void fetchZombieRuns(signal).then(([best]) => {
          if (best && !signal.aborted) this.record.textContent = `All-time best · Wave ${best.wave} · ${best.kills} kills`;
        }).catch(() => {});
      }
    }
    const first = this.lastSeq < 0;
    const news = state ? supplyNews(this.state, state) : '';
    this.state = state;
    if (!this.active || this.downed) this.event.hidden = true;
    this.rareWeapons = 0;
    if (state?.joined) for (const r of state.reserve) if (r.rare) this.rareWeapons |= weaponBit(r.weapon);
    if (!state?.joined) this.upgrade.prompt.hidden = true;
    if (this.active && state) {
      const power = supplyBonus(state.squad);
      const text = power ? `+${power}% damage` : `+${SUPPLY_BOOST}% per upgrade`;
      if (this.bonus.textContent !== text) this.bonus.textContent = text;
    }
    if (this.toastUntil && this.toast.textContent === ZOMBIE_NOTICES[ZombieNotice.Interrupted] &&
      state?.care?.holds.some(h => h.player === id)) {
      this.toastUntil = 0;
      this.toast.style.display = 'none';
    }
    if (news) this.announce(news);
    if (!state || state.noticeSeq === this.lastSeq) return;
    this.lastSeq = state.noticeSeq;
    const text = ZOMBIE_NOTICES[state.notice] ?? '';
    if (first || !text) return;
    this.announce(text);
  }

  private announce(text: string): void {
    this.toast.textContent = text;
    this.toast.style.display = 'block';
    this.toastUntil = performance.now() + 2000;
  }

  /** Spare rounds for a gun, or undefined where reloads are free (no game state, or a gun without reserves). */
  reserve(weapon: number): number | undefined {
    return this.state?.reserve.find((r) => r.weapon === weapon)?.rounds;
  }

  private eventFrame(tick: number, x: number, z: number, yaw: number): void {
    if (!this.state?.event && !this.state?.cityPowerUntil && this.event.hidden) return;
    const event = cityEventGuide(this.state, tick, x, z, yaw, this.playerId, this.owned);
    const power = seconds((this.state?.cityPowerUntil ?? 0) - tick);
    const visible = this.active && !this.downed && (!!event || power > 0);
    if (this.event.hidden === visible) this.event.hidden = !visible;
    if (!visible) return;
    const powerClaim = event && this.state?.event?.kind === 'power' && this.state.event.claimedBy !== undefined;
    setText(this.eventPower, power > 0 && !powerClaim ? `City power · ${power}s` : '');
    setText(this.eventTitle, event?.title);
    setText(this.eventTimer, event?.timer);
    setText(this.eventRoute, event?.route);
    setText(this.eventReward, event?.reward);
  }

  /** Each frame. Rewrites the text only when it changes. */
  frame(tick: number, x: number, z: number, yaw: number, peds: readonly Contact[], target?: typeof SUPPLY_SITES[number], y = 0, bus?: Bus): void {
    this.eventFrame(tick, x, z, yaw);
    this.clock.update(this.state, tick, bus);
    this.upgrade.frame(this.state?.squad.channel, tick);
    const caption = this.lastThree.update(this.state, tick, peds, { x, y, z, yaw }, bus);
    const nearest = infectedGuide(this.state, peds, x, z, yaw, y, caption);
    if (this.nearest.textContent !== nearest) this.nearest.textContent = nearest;
    const active = this.active;
    const compact = this.downed || (active && !this.expanded);
    const guide = active && !this.state?.care?.patients.length && !this.state?.squad.channel && (!compact || !!target || this.state?.phase === 'countdown');
    if (this.guide.hidden === guide) this.guide.hidden = !guide;
    if (this.state && guide) {
      const { searched, upgraded } = this.state.squad;
      const next = supplyGuide(searched & upgraded, x, z, yaw, target);
      const isUpgrade = next && (searched & (1 << SUPPLY_SITES.indexOf(next.site)));
      const text = next ? (isUpgrade ? 'Upgrade ' : next.site.kind === 'aid' ? '✚ Health ' : 'Ⅲ Ammo ') + next.text : 'All clear · Restock next wave';
      if (this.direction.textContent !== text) {
        this.guide.dataset.kind = isUpgrade ? 'upgrade' : next?.site.kind ?? '';
        this.direction.textContent = text;
      }
    }
    const s = this.state;
    const prep = s?.prep && s.nextAt - tick > READY_WARNING_TICKS ? s.prep : undefined;
    if (this.ready.hidden === !!prep) this.ready.hidden = !prep;
    if (prep) {
      const label = prep.mine ? 'Undo ready' : prep.eligible === 1 ? 'Start wave' : 'Ready up';
      const text = label + (prep.eligible > 1 ? ' · ' + prep.ready + '/' + prep.eligible : '') + keyTag('F8', this.touch);
      if (this.ready.textContent !== text) {
        this.ready.textContent = text;
        this.ready.setAttribute('aria-pressed', String(prep.mine));
      }
    }
    const hud = zombieHud(this.state, tick, compact, this.playerId);
    if (hud && this.patient && this.state?.phase !== 'over') hud.lines = [];
    const text = hud ? `${hud.title}\n${hud.stat ?? ''}\n${hud.lines.join('\n')}` : '';
    if (text === this.shown) return;
    this.shown = text;
    this.root.style.display = hud ? 'block' : 'none';
    this.summary.replaceChildren();
    if (!hud) return;
    this.root.classList.toggle('zb-compact', compact);
    this.toggle.disabled = !active;
    if (active) this.toggle.setAttribute('aria-expanded', String(this.expanded));
    else this.toggle.removeAttribute('aria-expanded');
    this.title.textContent = hud.title;
    this.stat.textContent = hud.stat ?? '';
    for (const line of hud.lines) {
      const el = document.createElement('span');
      el.textContent = line;
      this.summary.append(el);
    }
  }

  dispose(): void {
    this.recordRequest?.abort();
    window.removeEventListener('keydown', this.onKey);
    this.upgrade.dispose();
    this.stack.remove();
    this.event.remove();
    this.shop.remove();
    this.style.remove();
  }
}
