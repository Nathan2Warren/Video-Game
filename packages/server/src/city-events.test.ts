import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  CITY, CITY_EVENT_KINDS, CITY_EVENT_TRAVEL, CITY_MEDICINE, CITY_POWER_SECONDS, CITY_SPARE_SCRAP,
  CITY_TRUCK_SCRAP, TICK_HZ, Weapon, cityEventSite, createVehicle, decode, dropWave, encode, hordeWave, initPhysics,
  weaponBit, zombiesInWave, type CityEventKind,
} from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

describe('optional city events', () => {
  let room: Room, first: number, second: number;
  const game = () => room.zombies;
  const state = (id = first) => game().stateFor(id);
  const kit = (id = first) => room.combat.kit(id)!;
  const put = (id: number, x: number, z: number) => room.sim.setPlayer(id, { ...room.state(id)!, x, y: 0, z, vx: 0, vz: 0 });

  beforeEach(() => {
    room = new Room(CITY, { mode: 'zombies', traffic: 0, peds: 0 });
    first = room.addPlayer().id;
    second = room.addPlayer().id;
    put(first, 30, -216);
    put(second, 31, -216);
    room.step();
  });
  afterEach(() => room.dispose());

  function wave(n: number) {
    Object.assign(game().waves, { phase: 'breather', wave: n - 1, nextAt: room.tick });
    room.step();
    game().waves.nextAt += 50000;
    for (const z of game().zombies.values()) Object.assign(z, { downUntil: room.tick + 50000, x: 29, z: -248 });
  }

  function arrive(kind: CityEventKind, both = false) {
    const e = game().events.state!;
    e.kind = kind;
    const site = cityEventSite(e.site)!;
    put(first, site.x + 0.5, site.z);
    if (both) put(second, site.x - 0.5, site.z);
  }

  it('announces on wave two, survives a quick clear and leaves the helicopter and wave quota intact', () => {
    wave(1);
    expect(state().event).toBeUndefined();
    game().zombies.clear();
    wave(2);
    const offer = state().event!;
    expect(offer).toMatchObject({ kind: 'convoy', expiresAt: room.tick + CITY_EVENT_TRAVEL });
    expect(state().left).toBe(zombiesInWave(2, 2));
    expect(decode(encode(state(second)))).toMatchObject({ event: offer });
    game().waves.toSpawn = 0;
    game().zombies.clear();
    room.step();
    expect(state()).toMatchObject({ phase: 'breather', event: offer });
    wave(3);
    expect(state().event).toEqual(offer);
    expect(state().drop).toBeDefined();
    expect(state().left).toBe(zombiesInWave(3, 2));
    const scrap = state().scrap;
    arrive('truck');
    room.tick = offer.expiresAt - 1;
    room.step();
    expect(state().event).toBeUndefined();
    expect(state().scrap).toBe(scrap);
    expect(state().left).toBe(zombiesInWave(3, 2));
  });

  it('rotates even skipped offers, leaving at least two intervening waves and avoiding drops and hordes', () => {
    const { events, waves } = game();
    const offers: CityEventKind[] = [];
    const team = [room.state(first)!, room.state(second)!];
    let lastWave = -1, lastSite = 0;
    for (let wave = 1; wave < 40 && offers.length < CITY_EVENT_KINDS.length; wave++) {
      waves.wave = wave;
      events.start(room.tick, team);
      const e = events.state;
      if (!e) continue;
      expect(wave - lastWave).toBeGreaterThanOrEqual(3);
      expect(dropWave(wave) || hordeWave(wave, waves.runId)).toBe(false);
      expect(e.site).not.toBe(lastSite);
      lastSite = e.site;
      lastWave = wave;
      offers.push(e.kind);
      events.update(e.expiresAt, new Set([first, second]));
    }
    expect(offers).toEqual(CITY_EVENT_KINDS);
  });

  it('requires a standing player on foot, pays the squad once and dismisses the receipt', () => {
    wave(2);
    arrive('truck', true);
    const p = room.sim.players.get(first)!;
    const scrap = state().scrap;
    for (const invalid of [{ vehicle: 1 }, { down: true }, { airborne: true }, { y: 3 }, { health: 0 }]) {
      const saved = { ...p };
      Object.assign(p, invalid);
      game().events.update(room.tick, new Set([first]));
      Object.assign(p, saved);
      expect(state().event?.claimedBy).toBeUndefined();
    }
    room.step();
    const receipt = state(second).event!;
    expect(receipt.claimedBy).toBe(first);
    expect(decode(encode(state(second)))).toMatchObject({ event: receipt });
    room.step();
    expect(state().scrap).toBe(scrap + CITY_TRUCK_SCRAP);
    room.tick = receipt.expiresAt - 1;
    room.step();
    expect(state().event).toBeUndefined();
    expect(state().scrap).toBe(scrap + CITY_TRUCK_SCRAP);
  });

  it('waits for a burning car to clear the marker before allowing an on-foot claim', () => {
    wave(2);
    arrive('truck');
    const site = cityEventSite(state().event!.site)!;
    const vehicle = createVehicle(1567, site.x + 3.5, site.z, 0);
    room.sim.setVehicle(vehicle);
    room.combat.burning.set(vehicle.id, room.tick);
    const standing = new Set([first]);
    game().events.update(room.tick, standing);
    expect(state().event?.claimedBy).toBeUndefined();
    room.combat.burning.delete(vehicle.id);
    game().events.update(room.tick + 1, standing);
    expect(state().event?.claimedBy).toBe(first);
  });

  it('gives a carbine to the finder and replenishes the rest of the squad', () => {
    wave(2);
    const reserve = kit(second).reserve![Weapon.Sidearm]!;
    arrive('convoy', true);
    room.step();
    expect(kit().owned & weaponBit(Weapon.Carbine)).toBeTruthy();
    expect(kit(second).owned & weaponBit(Weapon.Carbine)).toBeFalsy();
    expect(kit(second).reserve![Weapon.Sidearm]).toBeGreaterThan(reserve);
  });

  it('gives the advertised LMG at the cache', () => {
    wave(2);
    arrive('cache');
    room.step();
    expect(kit().owned & weaponBit(Weapon.Lmg)).toBeTruthy();
    expect(state().event?.salvaged).toBeUndefined();
  });

  it('pays salvage for a full loadout without displacing either primary', () => {
    wave(2);
    for (const w of [Weapon.Smg, Weapon.Shotgun]) expect(room.combat.give(first, w, room.tick)).toBe(true);
    const { owned } = kit();
    const scrap = state().scrap;
    arrive('cache');
    room.step();
    expect(kit().owned).toBe(owned);
    expect(state().event).toMatchObject({ claimedBy: first, salvaged: true });
    expect(state().scrap).toBe(scrap + CITY_SPARE_SCRAP);
  });

  it('recovers the launcher and heals teammates away from the wreck', () => {
    wave(2);
    const inHand = kit().weapon;
    room.sim.players.get(second)!.health = 35;
    room.combat.wound(second, room.tick);
    arrive('helicopter');
    room.step();
    expect(kit().owned & weaponBit(Weapon.Launcher)).toBeTruthy();
    expect(kit().weapon).toBe(inHand);
    expect(room.state(second)!.health).toBe(35 + CITY_MEDICINE);
  });

  it('adds two distinct officers beyond the normal population', () => {
    wave(2);
    const count = game().allies.size;
    arrive('police');
    room.step();
    const officers = [...game().allies.values()].filter(a => a.rescued === 'police');
    expect(game().allies.size).toBe(count + 2);
    expect(new Set(officers.map(a => a.to)).size).toBe(2);
  });

  it('regroups a fallen companion next wave and ends the rescue on a wipe', () => {
    wave(2);
    arrive('survivor');
    room.step();
    const companions = () => [...game().allies.values()].filter(a => a.rescued === 'survivor' && a.health > 0);
    const ally = companions()[0]!;
    game().damage(ally.id, 999, room.tick);
    expect(companions()).toHaveLength(0);
    wave(3);
    expect(companions()).toHaveLength(1);
    for (const id of [first, second]) room.combat.hurt(id, 999, room.tick, 0, 'other');
    room.step();
    expect(state().phase).toBe('over');
    expect(state().event).toBeUndefined();
    expect(game().events.companion).toBe(false);
  });

  it('keeps restored power in late snapshots past the receipt and retires it at the deadline', () => {
    wave(2);
    arrive('power');
    room.step();
    const until = room.tick + CITY_POWER_SECONDS * TICK_HZ;
    room.tick = state().event!.expiresAt;
    room.step();
    expect(state().event).toBeUndefined();
    expect(decode(encode(state(second)))).toMatchObject({ cityPowerUntil: until });
    room.tick = until - 1;
    room.step();
    expect(state().cityPowerUntil).toBeUndefined();
  });
});
