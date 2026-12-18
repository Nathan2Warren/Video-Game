import { careChoices, recallGuide } from './rescue-ui';
import { LastThree } from './last-three';
import { CITY_EVENTS, CITY_EVENT_RADIUS, CITY_EVENT_SITES, CITY_SPARE_SCRAP, DROP_SITES } from '@game/shared';
import { ZombieCity } from './zombie-city';
import { describe, expect, it } from 'vitest';
import { BLEED_TICKS, ALL_SUPPLIES, SUPPLY_SITES, MessageType, TICK_HZ, zombieRoundEvent, type ZombieStateMessage } from '@game/shared';
import { Weapon, weaponBit, ZOMBIE_LOOK, ZOMBIE_SHOP } from '@game/shared';
import { cityEventGuide, gunName, infectedGuide, rarePreview, shopPrompt, supplyGuide, supplyNews, zombieHud } from './zombie-ui';

const state = (over: Partial<ZombieStateMessage> = {}): ZombieStateMessage => ({ type: MessageType.ZombieState, revision: 1, phase: 'idle', wave: 0, left: 0, nextAt: 0, kills: 0, joined: false, board: [], scrap: 120, squad: { searched: 0, upgraded: 0, channel: null, runId: 0, purchases: 0, guard: 0, recovery: 0, salvage: 0, injured: false, shelterUsed: false, shelterUntil: 0 }, points: 0, myKills: 0, armor: 0, reserve: [], roll: { weapon: -1, at: 0 }, notice: 0, noticeSeq: 0, ...over });

describe('Optional city event directions', () => {
  const site = CITY_EVENT_SITES[0];
  const event = { kind: 'truck', site: site.id, expiresAt: 90 * TICK_HZ } as const;
  const offer = state({ phase: 'wave', joined: true, event });
  const guide = (s: ZombieStateMessage, tick = 0, owned = 0) => cityEventGuide(s, tick, site.x, site.z + 100, 0, 1, owned);

  it('quotes the squad reward and updates heading, range and time even between snapshots', () => {
    expect(guide(offer, 1)).toEqual({ ...CITY_EVENTS.truck, route: `↑ ${site.name} · 100 m`, timer: '90s' });
    expect(cityEventGuide({ ...offer, phase: 'breather' }, event.expiresAt - 1, site.x, site.z + 20, Math.PI, 1, 0))
      .toMatchObject({ route: `↓ ${site.name} · 20 m`, timer: '1s' });
    expect(cityEventGuide(offer, 0, site.x + CITY_EVENT_RADIUS + 4, site.z, 0, 1, 0)?.route).toContain('Reach on foot');
    expect(guide(offer, event.expiresAt)).toBeNull();
    expect(guide({ ...offer, event: { ...event, site: 0 } })).toBeNull();
    expect(guide({ ...offer, joined: false })).toBeNull();
    expect(guide({ ...offer, phase: 'over' })).toBeNull();
  });

  it('previews slot limits and then shows the actual payout regardless of the local loadout', () => {
    const convoy = { ...event, kind: 'convoy' } as const;
    const full = weaponBit(Weapon.Smg) | weaponBit(Weapon.Rifle);
    const s = { ...offer, event: convoy };
    expect(guide(s)?.reward).toContain('Carbine');
    expect(guide(s, 0, full)?.reward).toContain(`+${CITY_SPARE_SCRAP}`);
    expect(guide(s, 0, weaponBit(Weapon.Carbine))?.reward).toContain('scrap');
    expect(guide({ ...s, roll: { weapon: Weapon.Rifle, at: 10 } }, 0, weaponBit(Weapon.Smg))?.reward).toContain('scrap');
    const mine = { ...s, event: { ...convoy, claimedBy: 1 } };
    expect(guide(mine, 0, full)).toMatchObject({ timer: '', route: '✓ You claimed it', reward: CITY_EVENTS.convoy.reward });
    const squad = { ...s, event: { ...convoy, claimedBy: 2, salvaged: true } };
    expect(guide(squad)).toMatchObject({ timer: '', route: '✓ Teammate claimed it', reward: expect.stringContaining('scrap') });
    expect(guide(squad)?.reward).toContain('ammo');
    expect(guide(squad, event.expiresAt)).toBeNull();
  });
});

describe('Zombie Survival overlay', () => {
  it('previews rare crate rewards even when leaving the crate, ahead of ground loot', () => {
    const live = state({ phase: 'wave', joined: true, roll: { weapon: Weapon.Carbine, at: 90, rare: true } });
    const crate = rarePreview(live, undefined, 0, false);
    expect(crate?.title).toContain('Vampire rifle');
    expect(crate?.perk).toContain('health');
    expect(rarePreview(live, Weapon.Smg, 0, true)).toEqual(crate);
    expect(rarePreview({ ...live, joined: false }, Weapon.Smg, 0, false)).toBeNull();
    expect(rarePreview({ ...live, roll: { weapon: Weapon.Carbine, at: 90 } }, undefined, 0, false)).toBeNull();
  });

  it('shows a perk before pickup and explains duplicate, full and reserved slots', () => {
    const live = state({ phase: 'wave', joined: true });
    expect(rarePreview(live, Weapon.Shotgun, 0, false)).toMatchObject({ perk: expect.stringContaining('fire'), hint: '' });
    const rifle = weaponBit(Weapon.Carbine);
    expect(rarePreview(live, Weapon.Carbine, rifle, false)?.hint).toContain('your Carbine');
    expect(rarePreview(live, Weapon.Shotgun, rifle | weaponBit(Weapon.Lmg), true)?.hint).toContain('tap Toss');
    expect(rarePreview({ ...live, roll: { weapon: Weapon.Rifle, at: 90 } }, Weapon.Smg, rifle, false)?.hint).toContain('reserved');
    expect(rarePreview({ ...live, reserve: [{ weapon: Weapon.Carbine, rounds: 18, rare: true }] }, Weapon.Carbine, rifle, false)?.hint).toBe('Already carried');
  });

  it('distinguishes bridges and levels, captioning one live transition even when muted', () => {
    const s = state({ joined: true, phase: 'wave', wave: 1, left: 3 });
    const at = { x: 0, y: 0, z: -161, yaw: 0 };
    const p = { ...at, look: ZOMBIE_LOOK, health: 1 };
    const label = (z: number, y = 0) => infectedGuide(s, [{ ...p, z, y }], 0, -161, 0);
    expect(label(-105)).toContain('South causeway');
    expect(label(-300)).toContain('Lantern Bridge');
    expect(label(-160, 4)).toContain('above');
    const cue = new LastThree();
    cue.observe(null, s);
    expect(cue.update(s, 1, [p], at)).toBe(false);
    cue.observe({ ...s, left: 4 }, s);
    expect(cue.update(s, 2, [], at)).toBe(false);
    expect(cue.update(s, 3, [p], at)).toBe(true);
    cue.observe({ ...s, left: 4 }, s);
    expect(cue.update(s, 3 + 2 * TICK_HZ, [p], at)).toBe(false);
  });

  it('offers a confirmed crate after patient actions, including on a clear sidewalk without a care snapshot', () => {
    const me = { ...DROP_SITES[1], yaw: 0, vx: 0, vz: 0, vehicle: 0 };
    const drop = { site: me.id, landsAt: 100, landed: false, opened: false, rerouted: true };
    const s = state({ joined: true, phase: 'wave', wave: 6, drop });
    const choices = () => careChoices(s, 1, me, [{ ...me, id: 9 }]);
    expect(choices()).toEqual([]);
    drop.landed = true;
    expect(choices()).toEqual([{ action: 'open', generation: 100, target: me.id }]);
    expect(careChoices(s, 1, { ...me, vehicle: 4 }, [])).toEqual([]);
    expect(careChoices(s, 1, { ...me, x: me.x + 1.61 }, [])).toEqual([]);
    s.care = { patients: [{ id: 9, bleedAt: 1000, pingUntil: 0 }],
      protectedUntil: 0, holds: [] };
    expect(choices().map(q => q.action)).toEqual(['revive', 'drag', 'open']);
    drop.opened = true;
    expect(choices().map(q => q.action)).toEqual(['revive', 'drag']);
  });

  it('prioritizes revive and drag at the armor rack', () => {
    const care = { patients: [{ id: 8, bleedAt: 1000, pingUntil: 0 }],
      protectedUntil: 0, holds: [] };
    const me = { x: 18, y: 0, z: -207.25, yaw: 0, vx: 0, vz: 0, vehicle: 0 };
    const s = state({ care, joined: true, phase: 'wave', wave: 5 });
    const targets = [{ ...me, id: 8 }];
    const choices = () => careChoices(s, 1, me, targets).map(q => q.action);
    expect(choices()).toEqual(['revive', 'drag', 'site']);
    expect(careChoices(s, 1, me, targets, [], () => true)[0]).toMatchObject({ action: 'blocked', reason: 'Path blocked' });
    expect(careChoices(s, 1, me, [{ ...targets[0]!, x: me.x + 2 }])[0]).toMatchObject({ action: 'blocked', target: 8 });
    expect(careChoices(s, 1, me, [{ ...targets[0]!, x: me.x + 3.1 }])).toEqual([]);
    expect(careChoices(s, 8, me, targets)).toEqual([{ action: 'ping', generation: 1000, target: 0 }]);
    s.phase = 'over';
    expect(choices()).toEqual([]);
  });

  it('points from the camera to the closest living infected as the wave winds down', () => {
    const wave = state({ joined: true, phase: 'wave', left: 3 });
    const near = { x: 6, z: -1, look: ZOMBIE_LOOK, health: 1 };
    const crowd = [
      { ...near, x: 2, look: ZOMBIE_LOOK - 1 }, { ...near, x: 3, health: 0 },
      { ...near, x: -10 }, near,
    ];
    expect(infectedGuide(wave, crowd, 1, -1, 0)).toBe('→ 5 m');
    expect(infectedGuide(wave, crowd, 1, -1, -Math.PI / 2)).toBe('↑ 5 m');
    expect(infectedGuide({ ...wave, left: 1 }, [near], 6, -1, 0)).toBe('<1 m');
    expect(infectedGuide(wave, crowd.slice(0, 2), 1, -1, 0)).toBe('');
  });

  it('uses the server cue instead of a stale distance for pending, rising and returning infected', () => {
    const s = state({ joined: true, phase: 'wave', left: 1 });
    const text = (kind: NonNullable<ZombieStateMessage['trail']>['kind']) => infectedGuide({
      ...s, trail: { kind, x: 30, z: 0, until: 60 },
    }, [{ x: 1, z: 1, look: ZOMBIE_LOOK, health: 10 }], 0, 0, 0);
    expect(text('pending')).toBe('Infected regrouping');
    expect(text('rise')).toBe('Rising soon');
    expect(text('return')).toBe('→ Infected returning');
    expect(text('street')).toBe('→ Return to street · 30 m');
  });

  it('hides the bearing outside the last three, on death, between waves and outside survival', () => {
    const wave = state({ joined: true, phase: 'wave', left: 1 });
    const crowd = [{ x: 1, z: 10, look: ZOMBIE_LOOK, health: 50 }];
    for (const s of [null, { ...wave, left: 0 }, { ...wave, left: 4 }, { ...wave, joined: false }, { ...wave, phase: 'breather' as const }]) {
      expect(infectedGuide(s, crowd, 0, 0, 0)).toBe('');
    }
  });

  it('keeps the wave and points on one line, with active shields taking priority over points', () => {
    const live = state({ phase: 'wave', joined: true, wave: 7, left: 255, points: 1250 });
    expect(zombieHud(live, 0, true)).toEqual({ title: 'Wave 7: 255 left', stat: '1,250 pts', lines: [] });
    live.squad.shelterUntil = TICK_HZ * 6;
    expect(zombieHud(live, 1, true)?.stat).toBe('Shield 6s');
    expect(zombieHud(live, TICK_HZ * 6, true)?.stat).toBe('1,250 pts');
    expect(zombieHud(live, 0)?.lines[1]).toContain('120 scrap · Shield 6s');
  });

  it('counts down in place between waves and retains the Brute warning and results', () => {
    const rest = state({ phase: 'breather', joined: true, wave: 3, nextAt: 10 * TICK_HZ });
    expect(zombieHud(rest, TICK_HZ, true)).toMatchObject({ title: 'Wave 4 in 9s', lines: [] });
    expect(zombieHud({ ...rest, wave: 4 }, 1, true)).toMatchObject({ title: 'Brute 5 in 10s', lines: ['Get out of the orange ring'] });
    for (const s of [null, state(), state({ phase: 'over' }), state({ phase: 'wave', joined: false })]) {
      expect(zombieHud(s, 0, true)).toEqual(zombieHud(s, 0));
    }
  });

  it('says nothing outside a Zombie Survival room (no game state)', () => {
    expect(zombieHud(null, 0)).toBeNull();
  });

  it('between games, says the next one is starting and shows the best games', () => {
    expect(zombieHud(state(), 0)?.lines).toEqual(['The next game is starting']);
    const hud = zombieHud(state({ board: [{ wave: 6, kills: 120, players: 3 }, { wave: 4, kills: 40, players: 1 }] }), 0)!;
    expect(hud.lines).toEqual(['The next game is starting', 'Best games in this room', '1. wave 6, 120 kills, 3 players', '2. wave 4, 40 kills']);
  });

  it('counts down, then shows the wave, what is left and the kills', () => {
    expect(zombieHud(state({ phase: 'countdown', joined: true, nextAt: 100 + 4 * TICK_HZ }), 100)?.title).toBe('Zombies in 4');
    const wave = zombieHud(state({ phase: 'wave', joined: true, wave: 3, left: 14, kills: 22, myKills: 8, points: 1250 }), 0)!;
    expect(wave.title).toBe('Wave 3: 14 left');
    expect(wave.lines).toEqual(['You: 1,250 points · 8 kills (room 22)', 'Squad · 120 scrap']);
  });

  it('labels the saturated remaining count until a large squad wave fits the exact counter', () => {
    expect(zombieHud(state({ phase: 'wave', wave: 12, left: 651 }), 0)?.title).toBe('Wave 12: 651 left');
    expect(zombieHud(state({ phase: 'wave', wave: 12, left: 254 }), 0)?.title).toBe('Wave 12: 254 left');
  });

  it('announces a cleared wave with the time to the next, and the game over screen to everyone', () => {
    const rest = zombieHud(state({ phase: 'breather', joined: true, wave: 2, nextAt: 10 * TICK_HZ, kills: 9 }), 5 * TICK_HZ)!;
    expect(rest.title).toBe('Wave 2 cleared');
    expect(rest.lines[0]).toBe('Next wave in 5');
    // The last one down isn't in the game any more, but sees how it went.
    const over = zombieHud(state({ phase: 'over', joined: false, wave: 5, kills: 70, myKills: 0, board: [{ wave: 5, kills: 70, players: 1 }] }), 0)!;
    expect(over.title).toBe('Game over: wave 5');
    expect(over.lines[0]).toBe('Room: 70 kills · you: 0');
    expect(over.lines).toContain('1. wave 5, 70 kills');
  });

  it('warns about a horde during the break and identifies it for late arrivals', () => {
    const squad = { ...state({}).squad, runId: 1 };
    const rest = state({ phase: 'breather', joined: true, wave: 3, nextAt: TICK_HZ * 10, squad });
    expect(zombieHud(rest, 0)?.title).toBe('Horde incoming');
    expect(zombieHud(rest, 0, true)?.title).toContain('Horde');
    expect(zombieHud({ ...rest, phase: 'wave', wave: 4, left: 300 }, 0)?.title).toContain('Horde');
  });

  it.each([
    ['blood-moon', 'Blood Moon', '2× points', 'Blood Moon ended'],
    ['stampede', 'Runner stampede', 'flanks', 'Stampede over'],
    ['fog', 'Heavy fog', 'Stay close', 'Fog lifted'],
    ['outbreak', 'Outbreak', 'specialists', 'Outbreak contained'],
    ['boss', 'Siege Brute', 'red & orange rings', 'Siege Brute defeated'],
    ['blackout', 'Total blackout', 'generators', 'Blackout ended'],
  ])('warns before %s, explains it to late arrivals and ends it on clear', (event, name, hint, end) => {
    const squad = { ...state().squad, runId: 1 };
    const wave = Array.from({ length: 120 }, (_, i) => i + 1).find(w => zombieRoundEvent(w, squad.runId) === event)!;
    expect(wave).toBeDefined();
    const live = state({ joined: true, wave, phase: 'wave', left: 42, nextAt: 5 * TICK_HZ, squad });
    for (const compact of [true, false]) {
      const before = zombieHud({ ...live, phase: 'breather', wave: wave - 1 }, 0, compact)!;
      expect(before.lines.join(' ')).toContain('Next · ' + name);
      expect(before.lines.join(' ')).toContain(hint);
      const active = zombieHud(live, 0, compact)!;
      expect(active.title).toContain(`Wave ${wave}: 42 left`);
      expect(active.lines[0]).toContain(name);
      expect(active.lines[0]).toContain(hint);
      const cleared = zombieHud({ ...live, phase: 'breather' }, 0, compact)!;
      expect(cleared.lines).toContain(end);
      expect(cleared.lines.join(' ')).not.toContain(hint);
      for (const phase of ['over', 'idle'] as const) {
        expect(zombieHud({ ...live, phase }, 0, compact)!.lines.join(' ')).not.toContain(name);
      }
    }
  });

  it('keeps the early event out of Last Crossing and the ferry countdown visible', () => {
    const squad = { ...state().squad, runId: 1 };
    const wave = zombieRoundEvent(2, squad.runId) ? 2 : 3;
    const rest = state({ joined: true, squad, wave: wave - 1, phase: 'breather', nextAt: 5 * TICK_HZ });
    expect(zombieHud(rest, 0, true)?.lines[0]).toContain('Next · ');
    rest.crossing = { job: 'waiting', route: 'south', leader: 0, seat: 0, van: false, booth: false, delayed: false,
      roadblock: 0, impact: 0, action: null, endsAt: 0, members: [] };
    expect(zombieHud(rest, 0, true)?.lines).toEqual([]);
    expect(zombieHud({ ...rest, phase: 'wave', wave }, 0, true)?.lines).toEqual([]);
    expect(zombieHud({ ...rest, wave: 5 }, 0, true)?.title).toBe('Ferry departs in 5s');
  });

  it('gives the squad a warning before each Brute and labels the wave for late arrivals', () => {
    for (const wave of [5, 10, 15]) {
      const rest = zombieHud(state({ phase: 'breather', wave: wave - 1, joined: true, nextAt: 10 * TICK_HZ }), 3 * TICK_HZ)!;
      expect(rest.lines[0]).toMatch(/Brute in 7 .*orange ring/);
      expect(zombieHud(state({ phase: 'wave', joined: true, wave, left: 4 }), 0)?.title).toBe(`Brute wave ${wave}: 4 left`);
    }
  });

  it('tells a fallen player when the next revive points appear', () => {
    const hud = zombieHud(state({ phase: 'wave', wave: 4, left: 5 }), 0)!;
    expect(hud.title).toBe('Wave 4: 5 left');
    expect(hud.lines[0]).toContain('Wave 6');
  });

  it('offers a free point only on foot during the live wave and uses the site ID rather than the fallen player ID', () => {
    const site = { id: 2, x: 30, y: 0, z: -216, player: 41 };
    const me = { x: 31, y: 0, z: -216, yaw: 0, vx: 0, vz: 0, vehicle: 0 };
    const s = state({ joined: true, phase: 'wave', wave: 3, care: { patients: [], holds: [], recalls: [site],
      protectedUntil: 0 } });
    expect(careChoices(s, 1, me, [])).toEqual([{ action: 'recall', generation: 3, target: 2 }]);
    expect(careChoices(s, 1, me, [], [], () => true)[0]?.action).toBe('blocked');
    expect(careChoices(s, 1, { ...me, y: 4 }, [])).toEqual([]);
    expect(careChoices(s, 1, { ...me, vehicle: 7 }, [])).toEqual([]);
    expect(careChoices({ ...s, phase: 'breather' }, 1, me, [])).toEqual([]);
    expect(careChoices({ ...s, joined: false }, 1, me, [])).toEqual([]);
    site.player = 0;
    expect(careChoices(s, 1, me, [])).toEqual([]);
    expect(recallGuide(s, 1, me, 0)).toBe('');
  });

  it('guides the squad to the nearest free heart and keeps the active pair informed after wave clear', () => {
    const near = { id: 2, x: 30, y: 0, z: -216, player: 41 };
    const far = { ...near, id: 1, z: -246, player: 42 };
    const me = { x: 30, y: 0, z: -215, yaw: 0, vx: 0, vz: 0, vehicle: 0 };
    const s = state({ joined: true, phase: 'wave', wave: 3, care: { patients: [], holds: [], recalls: [far, near],
      protectedUntil: 0 } });
    expect(recallGuide(s, 1, { ...me, z: -200 }, 0)).toContain('16 m');
    expect(recallGuide(s, 1, me, 0)).toContain('Stand still');
    expect(recallGuide(s, 1, { ...me, vehicle: 12 }, 0)).toContain('Exit vehicle');
    const fallen = () => zombieHud({ ...s, joined: false }, 2 * TICK_HZ, false, 41)!.lines[0];
    expect(fallen()).toContain('10s');
    s.care!.holds.push({ action: 'recall', target: 2, endsAt: 10 * TICK_HZ, player: 4 });
    expect(careChoices(s, 1, me, [])).toEqual([]);
    expect(recallGuide(s, 1, me, 0)).toContain('31 m');
    s.phase = 'breather';
    s.care!.recalls = [near];
    expect(recallGuide(s, 1, me, 0)).toBe('');
    expect(recallGuide(s, 4, me, 0)).toContain('Keep holding');
    expect(fallen()).toContain('Being revived · 8s');
  });

  it('explains how to free a primary slot on desktop and touch, while keeping refills available', () => {
    const { x, z } = ZOMBIE_SHOP.find((s) => s.weapon === Weapon.Shotgun)!;
    const live = state({ phase: 'wave', joined: true, points: 5000 });
    const full = weaponBit(Weapon.Carbine) | weaponBit(Weapon.Rifle);
    expect(shopPrompt(live, x, z, true, full, Weapon.Rifle, false)).toMatchObject({ blocked: true, label: expect.stringContaining('press G') });
    expect(shopPrompt(live, x, z, true, full, Weapon.Rifle, true)).toMatchObject({ blocked: true, label: expect.stringContaining('tap Toss') });
    const refill = shopPrompt(live, x, z, true, weaponBit(Weapon.Shotgun) | weaponBit(Weapon.Rifle), Weapon.Rifle, false);
    expect(refill?.label).toContain('Refill');
    expect(refill?.blocked).toBeFalsy();
  });

  it('offers the gun on a wall buy, then its ammo once carried, and says when points are short', () => {
    const at = ZOMBIE_SHOP.findIndex((s) => s.weapon === Weapon.Shotgun);
    const spot = ZOMBIE_SHOP[at]!;
    const live = state({ phase: 'wave', joined: true, points: 300 });
    const sidearm = weaponBit(Weapon.Sidearm) | weaponBit(Weapon.Bat);
    expect(shopPrompt(live, spot.x, spot.z, true, sidearm, Weapon.Sidearm, false)).toEqual({ spot: at, title: 'Shotgun on the wall', label: 'Buy Shotgun · 500 · you have 300 (E)' });
    const ammo = shopPrompt(state({ phase: 'wave', joined: true, points: 200 }), spot.x, spot.z, true, sidearm | weaponBit(Weapon.Shotgun), Weapon.Sidearm, true)!;
    expect(ammo.label).toBe('Refill Shotgun ammo · 200');
    // In a car, out of the game, or away from every board: nothing.
    expect(shopPrompt(live, spot.x, spot.z, false, sidearm, Weapon.Sidearm, false)).toBeNull();
    expect(shopPrompt(state({ phase: 'wave', joined: false }), spot.x, spot.z, true, sidearm, Weapon.Sidearm, false)).toBeNull();
    expect(shopPrompt(live, spot.x + 20, spot.z, true, sidearm, Weapon.Sidearm, false)).toBeNull();
  });

  it('quotes the flat ammo crate price and warns only below it', () => {
    const { x, z } = ZOMBIE_SHOP.find((s) => s.kind === 'ammo')!;
    const refill = (points: number) => shopPrompt(state({ phase: 'wave', joined: true, points }), x, z, true, weaponBit(Weapon.Shotgun), Weapon.Shotgun, false);
    expect(refill(399)?.label).toBe('Refill Shotgun ammo · 400 · you have 399 (E)');
    expect(refill(400)?.label).toBe('Refill Shotgun ammo · 400 (E)');
  });

  it('names the guns for the shop', () => {
    expect([gunName(Weapon.Smg), gunName(Weapon.Lmg), gunName(Weapon.Launcher), gunName(Weapon.Rifle), gunName(Weapon.Shotgun)]).toEqual(['SMG', 'LMG', 'RPG', 'Sniper rifle', 'Shotgun']);
  });
});

describe('Squad supply guide', () => {
  it('rotates the nearest unsearched case with the camera and retires completed sites', () => {
    const first = SUPPLY_SITES[0];
    expect(supplyGuide(0, first.x, first.z + 4, 0)?.text).toBe('↑ Low Tide · 4 m');
    expect(supplyGuide(0, first.x, first.z + 4, Math.PI)?.text).toBe('↓ Low Tide · 4 m');
    expect(supplyGuide(1, first.x, first.z, 0)?.site).not.toBe(first);
    const pinned = SUPPLY_SITES[4];
    expect(supplyGuide(0, first.x, first.z, 0, pinned)?.site).toBe(pinned);
    expect(supplyGuide(1 << 4, first.x, first.z, 0, pinned)?.site).toBe(first);
    expect(supplyGuide(ALL_SUPPLIES, first.x, first.z, 0)).toBeNull();
  });

  it('groups simultaneous finds without replaying rewards for late joins, new games or restocks', () => {
    const at = (searched: number, upgraded = 0, runId = 1) =>
      state({ joined: true, phase: 'wave', squad: { ...state().squad, runId, searched, upgraded } });
    expect(supplyNews(null, at(3))).toBe('');
    expect(supplyNews(at(0), at(3, 0, 2))).toBe('');
    expect(supplyNews(at(0), at(3))).toBe('Heal up to 30 HP · Up to 1 spare mag · +30 scrap');
    expect(supplyNews(at(ALL_SUPPLIES, 1), at(0, 1))).toBe('Buildings restocked');
    expect(supplyNews(at(ALL_SUPPLIES, 1), at(1, 1))).toBe('Up to 1 spare mag · +15 scrap');
    expect(supplyNews(at(0, 1), at(1, 1))).not.toContain('damage');
    expect(supplyNews(at(1), at(1, 1))).toBe('Squad upgraded · +5% shot damage');
    const active = at(1);
    active.squad.channel = { player: 1, site: 0, endsAt: 1234 };
    expect(supplyNews(active, at(1))).toBe('Upgrade interrupted');
  });
});

it('shows the downed player their rescue window and server-confirmed hold even with compact HUD', () => {
  const down = state({ phase: 'wave', care: { patients: [{ id: 2, bleedAt: BLEED_TICKS, pingUntil: 0 }],
    holds: [], protectedUntil: 0 } });
  expect(zombieHud(down, 0, true, 2)?.title).toContain('120s to rescue');
  expect(zombieHud(down, 31 * TICK_HZ, true, 2)?.title).toContain('89s to rescue');
  down.care!.holds.push({ action: 'revive', target: 2, player: 1, endsAt: 35 * TICK_HZ });
  expect(zombieHud(down, 32 * TICK_HZ, true, 2)?.title).toBe('Being revived · 3s');
  expect(zombieHud({ ...down, phase: 'over' }, 33 * TICK_HZ)?.title).toContain('Game over');
});

it('retains city baselines across deltas, drops stale updates and forgets cues on reset', () => {
  const feed = new ZombieCity();
  const live = state({ phase: 'wave', revision: 8, city: { runId: 1, stage: 'storm', stageTick: 2000, rainStart: 153, baseline: false } });
  live.squad.runId = 1;
  expect(feed.accept(live)).toBe(true);
  feed.accept({ ...live, revision: 9, city: { ...live.city! }, blackoutWarningTick: 1000 });
  expect(feed.state).toBe(live.city);
  feed.accept(state({ phase: 'breather', squad: live.squad, revision: 10 }));
  expect(feed.warningTick).toBe(1000);
  expect(feed.state).toBe(live.city);
  expect(feed.accept(live)).toBe(false);
  feed.reset();
  feed.accept({ ...live, city: { ...live.city!, baseline: true } });
  expect(feed.state?.baseline).toBe(true);
  feed.accept(state({ phase: 'countdown', squad: { ...live.squad, runId: 2 } }));
  expect(feed.state).toBeUndefined();
  expect(feed.warningTick).toBeUndefined();
  expect(feed.accept(live)).toBe(false);
});
