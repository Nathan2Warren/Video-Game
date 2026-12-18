import { describe, expect, it } from 'vitest';
import {
  MERCHANT_SITES, MessageType, reserveFull, WEAPONS, Weapon, weaponBit, ZOMBIE_ARMOR_MAX, type ZombieStateMessage,
} from '@game/shared';
import { currentOrder, merchantLabel, merchantQuotes } from './zombie-merchant-ui';

function state(): ZombieStateMessage {
  return {
    type: MessageType.ZombieState, revision: 1, phase: 'wave', wave: 5, left: 2, nextAt: 0, kills: 0, joined: true,
    board: [], scrap: 80, points: 2_000, myKills: 1, armor: 0, reserve: [], roll: { weapon: -1, at: 0 },
    notice: 0, noticeSeq: 0, merchant: { site: 0, visit: 5, sold: 0 },
    squad: { searched: 0, upgraded: 0, channel: null, runId: 3, purchases: 7, guard: 0, recovery: 0,
      salvage: 0, injured: false, shelterUsed: false, shelterUntil: 0 },
  };
}

describe('Armored merchant', () => {
  it('guides the squad for the two waves, with the shortcut only on desktop in reach', () => {
    const s = state();
    const far = merchantLabel(s, 101.6, false, false);
    expect(far).toContain(MERCHANT_SITES[0].name);
    expect(far).toContain('102 m · 2 waves left');
    expect(far).not.toContain('Shop');
    expect(merchantLabel(s, 3, true, false)).toContain('Shop (F3)');
    expect(merchantLabel(s, 3, true, true)).toMatch(/Shop$/);
    s.phase = 'breather';
    expect(merchantLabel(s, 3, true, true)).toContain('1 wave left');
    s.wave++;
    s.phase = 'wave';
    expect(merchantLabel(s, 3, true, true)).toContain('1 wave left');
    s.phase = 'breather';
    expect(merchantLabel(s, 3, true, true)).toBe('');
    expect(merchantQuotes(s, null)).toEqual([]);
  });

  it('requires explicit confirmation for squad scrap and never charges points as scrap', () => {
    const s = state();
    const offers = merchantQuotes(s, null);
    const personal = offers[0]!;
    const shared = offers[3]!;
    expect(currentOrder(personal, personal, false)).toEqual({ merchant: 0, runId: 3, purchases: 7, visit: 5, confirmed: false });
    expect(currentOrder(personal, personal, true)).toBeUndefined();
    expect(currentOrder(shared, shared, false)).toBeUndefined();
    s.scrap += 30; // Earning more doesn't change an existing price.
    expect(currentOrder(shared, merchantQuotes(s, null)[3], true)).toEqual({ merchant: 3, runId: 3, purchases: 7, visit: 5, confirmed: true });
    s.scrap = 0;
    expect(currentOrder(shared, merchantQuotes(s, null)[3], true)).toBeUndefined();
    expect(merchantQuotes(s, null)[0]?.reason).toBe('');
    s.scrap = 1_000;
    s.points = 0;
    expect(currentOrder(personal, merchantQuotes(s, null)[0], false)).toBeUndefined();
    expect(merchantQuotes(s, null)[3]?.reason).toBe('');
  });

  it('rejects stale gestures and clears a review after spending, departure, a different van or a fresh run', () => {
    const s = state();
    const held = merchantQuotes(s, null)[3]!;
    for (const next of [
      { ...s, squad: { ...s.squad, purchases: 8 } },
      { ...s, squad: { ...s.squad, runId: 4 } },
      { ...s, squad: { ...s.squad, guard: 1 } },
      { ...s, merchant: { ...s.merchant!, site: 1 } },
      { ...s, merchant: { ...s.merchant!, visit: 10 }, wave: 10 },
      { ...s, joined: false },
    ]) expect(currentOrder(held, merchantQuotes(next, null)[3], true)).toBeUndefined();
    delete s.merchant;
    expect(merchantLabel(s, 1, true, false)).toBe('');
    expect(currentOrder(held, merchantQuotes(s, null)[3], true)).toBeUndefined();
  });

  it('never advertises the next rank as the perk the van sold', () => {
    const s = state();
    const held = merchantQuotes(s, null)[3]!;
    s.squad.guard++;
    s.merchant!.sold |= 1 << 3;
    const live = merchantQuotes(s, null)[3]!;
    expect(live.item.name).toBe('Squad perk');
    expect(live.reason).toBe('Sold out');
    expect(currentOrder(held, live, true)).toBeUndefined();
    expect(merchantQuotes(s, null)[0]?.reason).toBe('');
  });

  it('checks purchases against owned weapons, pending crate slots and armor', () => {
    const s = state();
    const gear = { weapon: Weapon.Rifle, owned: weaponBit(Weapon.Rifle) | weaponBit(Weapon.Carbine), ammo: 1 };
    expect(merchantQuotes(s, gear)[0]?.reason).toBe(''); // Sword occupies no primary slot.
    gear.owned |= weaponBit(Weapon.Sword);
    expect(merchantQuotes(s, gear)[0]?.reason).toBe('Already owned');
    s.wave = s.merchant!.visit = 15;
    expect(merchantQuotes(s, gear)[0]?.reason).toBe('No free slot');
    gear.owned = weaponBit(Weapon.Rifle);
    s.roll.weapon = Weapon.Carbine;
    expect(merchantQuotes(s, gear)[0]?.reason).toBe('No free slot');
    s.armor = ZOMBIE_ARMOR_MAX;
    expect(merchantQuotes(s, gear)[1]?.reason).toBe('Armor full');
  });

  it('allows a refill with full reserves and a partial or unknown magazine', () => {
    const s = state();
    const weapon = Weapon.Sidearm;
    const gear = { weapon, owned: weaponBit(weapon), ammo: WEAPONS[weapon]!.magazine };
    expect(merchantQuotes(s, gear)[2]?.reason).toBe('');
    s.reserve = [{ weapon, rounds: reserveFull(weapon) }];
    expect(merchantQuotes(s, gear)[2]?.reason).toBe('Ammo full');
    expect(merchantQuotes(s, { ...gear, ammo: gear.ammo - 1 })[2]?.reason).toBe('');
    gear.owned |= weaponBit(Weapon.Rifle);
    s.reserve.push({ weapon: Weapon.Rifle, rounds: reserveFull(Weapon.Rifle) });
    expect(merchantQuotes(s, gear)[2]?.reason).toBe('');
  });
});
