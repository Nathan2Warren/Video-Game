import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  buildingSites, CITY, decode, encode, FORT_COST, initPhysics, MessageType, mountedSite,
  panelHP, panelShot, panelSpan, sitesNear, slideBarricades, supportedSite, ZombieNotice,
  type Barricade, type FortSite, type PanelStyle,
} from '@game/shared';
import { Room } from './room';

let room: Room, id: number;
let sites: FortSite[];
beforeAll(async () => {
  await initPhysics();
  room = new Room(CITY, { mode: 'zombies', traffic: 0, peds: 0 });
  id = room.addPlayer().id;
  room.step();
  room.zombies.waves.nextAt = room.tick;
  room.step();
  sites = room.sim.destruction.buildings.flatMap(b => buildingSites(room.sim, b));
});
afterAll(() => room.dispose());

it('derives usable doors, windows, stairs, upper exits and wall breaches from the live city', () => {
  expect(new Set(sites.map(s => s.id)).size).toBe(sites.length);
  const kinds = new Set(sites.flatMap(s => s.options));
  for (const kind of ['door', 'security', 'board', 'bars', 'shutter', 'stairs', 'ladder', 'patch', 'gate'] as const) {
    expect(kinds.has(kind), kind).toBe(true);
  }
  const live = sites.filter(s => s.breach === undefined);
  expect(new Set(live.map(s => Math.floor(s.id / 65536))).size).toBeGreaterThan(3);
  for (const s of live.slice(0, 40)) {
    expect(mountedSite(room.sim, s.id)).toBe(s);
    expect(sitesNear(room.sim, s)).toContain(s);
  }
  const breach = sites.find(s => s.breach !== undefined)!;
  expect(supportedSite(room.sim, breach)).toBe(false);
});

it('fits real stairs, a heavy door and an escape ladder and rejects a forged quick toggle', () => {
  const game = room.zombies;
  const p = room.state(id)!;
  game.squad.scrap = 2000;
  for (const care of ['stairs', 'security', 'ladder'] as const) {
    const quote = (s: FortSite) => ({ care, target: s.id, generation: s.id, renew: false,
      runId: game.waves.runId, purchases: game.stateFor(id).squad.purchases });
    const site = sites.find(s => {
      if (!s.options.includes(care)) return false;
      p.x = s.x - Math.sin(s.yaw); p.y = s.y; p.z = s.z - Math.cos(s.yaw);
      return !game.fort.validate(id, p, quote(s), true);
    });
    expect(site, care).toBeDefined();
    const q = quote(site!);
    expect(game.fort.complete(id, q, room.tick)).toBe(ZombieNotice.Fitted);
    const panel = game.barricades.panels[0]!;
    expect(panel.style).toBe(care);
    if (care === 'ladder') {
      expect(room.glass.isBroken(site!.pane!)).toBe(true);
      expect(game.barricades.blocked(p, panel)).toBe(false);
    } else if (care === 'security') {
      const command = { ...q, target: panel.id, generation: panel.id * 2, purchases: game.squad.purchases };
      expect(game.fort.validate(id, p, { ...command, care: 'toggle' }, true)).toBe(ZombieNotice.TargetChanged);
      expect(game.fort.validate(id, p, { ...command, care: 'crank' }, true)).toBe(0);
    }
    game.barricades.remove(panel);
  }
});

it('rechecks snapped fittings and removes a boarded window if its wall falls', () => {
  const game = room.zombies;
  const p = room.state(id)!;
  game.squad.scrap = 2000;
  const q = (s: FortSite) => ({ care: 'bars', target: s.id, generation: s.id, renew: false,
    runId: game.waves.runId, purchases: game.stateFor(id).squad.purchases } as const);
  const site = sites.find(s => {
    if (!s.pane || s.y > 0.25 || !s.options.includes('bars')) return false;
    p.x = s.x - Math.sin(s.yaw); p.y = s.y; p.z = s.z - Math.cos(s.yaw);
    return !game.fort.validate(id, p, q(s), true);
  })!;
  expect(site).toBeDefined();
  expect(game.fort.validate(id, p, { ...q(site), care: 'stairs' }, true)).toBe(ZombieNotice.TargetChanged);
  expect(game.fort.complete(id, q(site), room.tick)).toBe(ZombieNotice.Fitted);
  expect(game.squad.scrap).toBe(2000 - FORT_COST.bars);
  const panel = game.barricades.panels[0]!;
  expect(panel.hp).toBe(1200);
  const event = decode(encode({ type: MessageType.Barricades, panels: [panel] }));
  if (event.type !== MessageType.Barricades) throw new Error('wrong event');
  expect(event.panels[0]).toMatchObject({ socket: site.id, style: 'bars', hp: 1200 });
  expect(panelSpan(event.panels[0]!)).toBeCloseTo(site.half);
  expect(game.fort.validate(id, p, q(site), true)).toBe(ZombieNotice.AlreadyFitted);
  room.sim.breakChunks([site.mounts[0]!]);
  game.fort.checkMounts();
  expect(game.barricades.panels).toHaveLength(0);
  expect(sitesNear(room.sim, p).some(s => s.options.includes('patch'))).toBe(true);
});

it('stops rounds at solid material, leaves actual gaps and allows escape through opened gates', () => {
  const make = (style: PanelStyle): Barricade => {
    const p = { id: 1, x: 0, y: 0, z: 0, yaw: 0, style, socket: 14, half: 1, height: 2, sill: 0, hp: 0 };
    p.hp = panelHP(p);
    return p;
  };
  const shot = (p: Barricade, oy: number, ox = 0) => panelShot([p], { ox, oy, oz: 2, dx: 0, dy: 0, dz: -1 }, 30);
  const board = make('board');
  expect(shot(board, 1)).toBe(2);
  expect(shot(board, 1.2)).toBe(30);
  board.hp = 50;
  expect(shot(board, 1)).toBe(30);
  expect(shot(make('bars'), 1)).toBe(30);
  expect(shot(make('bars'), 1, 1 / 7)).toBe(2);
  for (const style of ['shutter', 'security', 'door', 'gate', 'stairs'] as const) {
    const gate = make(style);
    expect(shot(gate, 1)).toBe(2);
    expect(slideBarricades([gate], 0, 0, 1, 0, -1, 0.3, 1.8)[1]).toBeGreaterThan(0);
    gate.open = true;
    expect(shot(gate, 1)).toBe(30);
    expect(slideBarricades([gate], 0, 0, 1, 0, -1, 0.3, 1.8)[1]).toBe(-1);
  }
});
