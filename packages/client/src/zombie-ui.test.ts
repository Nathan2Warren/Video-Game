import { describe, expect, it } from 'vitest';
import { ALL_SUPPLIES, SUPPLY_SITES, MessageType, TICK_HZ, type ZombieStateMessage } from '@game/shared';
import { Weapon, weaponBit, ZOMBIE_LOOK, ZOMBIE_SHOP } from '@game/shared';
import { gunName, infectedGuide, shopPrompt, supplyGuide, supplyNews, zombieHud } from './zombie-ui';

const state = (over: Partial<ZombieStateMessage> = {}): ZombieStateMessage => ({ type: MessageType.ZombieState, phase: 'idle', wave: 0, left: 0, nextAt: 0, kills: 0, joined: false, board: [], scrap: 120, squad: { searched: 0, upgraded: 0, channel: null, runId: 0, purchases: 0, guard: 0, recovery: 0, salvage: 0, injured: false, shelterUsed: false, shelterUntil: 0 }, points: 0, myKills: 0, armor: 0, reserve: [], roll: { weapon: -1, at: 0 }, notice: 0, noticeSeq: 0, ...over });

describe('Zombie Survival overlay', () => {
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

  it('hides the bearing outside the last three, on death, between waves and outside survival', () => {
    const wave = state({ joined: true, phase: 'wave', left: 1 });
    const crowd = [{ x: 1, z: 10, look: ZOMBIE_LOOK, health: 50 }];
    for (const s of [null, { ...wave, left: 0 }, { ...wave, left: 4 }, { ...wave, joined: false }, { ...wave, phase: 'breather' as const }]) {
      expect(infectedGuide(s, crowd, 0, 0, 0)).toBe('');
    }
  });

  it('keeps the wave and points on one line, with active shields taking priority over points', () => {
    const live = state({ phase: 'wave', joined: true, wave: 7, left: 255, points: 1250 });
    expect(zombieHud(live, 0, true)).toEqual({ title: 'Wave 7: 255+ left', stat: '1,250 pts', lines: [] });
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
    expect(zombieHud(state({ phase: 'wave', wave: 12, left: 255 }), 0)?.title).toBe('Wave 12: 255+ left');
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

  it('gives the squad a warning before each Brute and labels the wave for late arrivals', () => {
    for (const wave of [5, 10, 15]) {
      const rest = zombieHud(state({ phase: 'breather', wave: wave - 1, joined: true, nextAt: 10 * TICK_HZ }), 3 * TICK_HZ)!;
      expect(rest.lines[0]).toMatch(/Brute in 7 .*orange ring/);
      expect(zombieHud(state({ phase: 'wave', joined: true, wave, left: 4 }), 0)?.title).toBe(`Brute wave ${wave}: 4 left`);
    }
  });

  it('tells a player who went down that they sit out until the next game', () => {
    const hud = zombieHud(state({ phase: 'wave', wave: 4, left: 5 }), 0)!;
    expect(hud.title).toBe('Wave 4: 5 left');
    expect(hud.lines[0]).toMatch(/back in the next game/);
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
  const rescue = { patient: 2, until: 30 * TICK_HZ, helper: 0, endsAt: 0 };
  const down = state({ phase: 'wave', rescue });
  expect(zombieHud(down, 2 * TICK_HZ, true)?.title).toContain('28s to rescue');
  rescue.helper = 1;
  rescue.endsAt = 6 * TICK_HZ;
  expect(zombieHud(down, 3 * TICK_HZ, true)?.title).toBe('Being revived · 3s');
  expect(zombieHud({ ...down, phase: 'over' }, 4 * TICK_HZ)?.title).toContain('Game over');
});
