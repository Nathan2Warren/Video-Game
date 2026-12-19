import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { ACCESS_CODE_CLOSE, BASE_SPAWN, TICK_HZ, Buttons, FERRY_DOCKS, CloseCode, FROZEN_DAY_HOUR, hourAt, WARSHIP_ID_BASE, MIAMI_DATA_HASH, MIAMI_SPAWNS, POCKET_ZONE, hasBase, modeOfRoomId, onBase, createMessageDecoder, encode, MessageType, PROTOCOL_VERSION, SUPPLY_SITES, type GameMode, type HelloMessage, type Message, type VoiceMessage } from '@game/shared';
import { gameRoomOptions, startGameServer, type GameServer } from './game-server';
import { accountsFromEnv } from './accounts/setup';
import { FileSurvivalRecords } from './survival-records';

let server: GameServer | null = null;
afterEach(async () => {
  await server?.close();
  server = null;
});

function connect(url: string, origin?: string, autoPong = true) {
  const ws = new WebSocket(url.replace('http', 'ws') + '/ws', { autoPong, ...(origin ? { origin } : {}) });
  ws.binaryType = 'arraybuffer';
  const messages: Message[] = [];
  const decode = createMessageDecoder();
  ws.on('message', (data) => messages.push(decode(data as ArrayBuffer)));
  const opened = new Promise<void>((resolve, reject) => { ws.once('open', () => resolve()); ws.once('error', reject); });
  return { ws, messages, opened };
}

/** A browser-style client: opens with `?v=` and sends a Join first. */
function enter(url: string, room = '', resume = '', version = PROTOCOL_VERSION, mode: GameMode = 'free', at = '', ticket = '', ready = true) {
  const ws = new WebSocket(`${url.replace('http', 'ws')}/ws?v=${version}`);
  ws.binaryType = 'arraybuffer';
  const messages: Message[] = [];
  const decode = createMessageDecoder();
  ws.on('message', (data) => {
    const message = decode(data as ArrayBuffer);
    if (ready && message.type === MessageType.Hello && (message.mode === 'zombies' || message.mode === 'crossing') && !message.resumed) {
      ws.send(encode({ type: MessageType.ZombieAction, ready: true }));
    }
    messages.push(message);
  });
  ws.on('open', () => ws.send(encode({ type: MessageType.Join, room, mode, resume, ticket, ...(at ? { at } : {}) })));
  const closed = new Promise<{ code: number; reason: string }>((resolve) => ws.once('close', (code, reason) => resolve({ code, reason: reason.toString() })));
  const hello = async (): Promise<HelloMessage> => {
    await waitFor(() => messages.some((m) => m.type === MessageType.Hello));
    return messages.find((m): m is HelloMessage => m.type === MessageType.Hello)!;
  };
  return { ws, messages, closed, hello };
}

const waitFor = async (check: () => boolean, ms = 3000) => {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 10));
  }
};

describe('game server', () => {
  it('keeps the first room readable after close (perf reads its results then)', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1' });
    const room = server.room;
    await server.close();
    expect(server.room).toBe(room);
    expect(server.room.sim.destruction.destroyedCount).toBe(0);
    server = null;
  });

  it('sends the player who died their death notice, with the killer\u2019s name, and no one else', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1' });
    const killer = enter(server.url);
    const victim = enter(server.url);
    const k = await killer.hello();
    const v = await victim.hello();
    server.room.combat.arms.get(k.playerId)!.weapon = 6;
    server.room.combat.hurt(v.playerId, 1000, server.room.tick, k.playerId, 'body');
    await waitFor(() => victim.messages.some((m) => m.type === MessageType.Death));
    const notice = victim.messages.find((m) => m.type === MessageType.Death);
    expect(notice).toMatchObject({ type: MessageType.Death, killer: k.playerId, cause: 1, weapon: 6, name: k.name });
    expect(k.name.length).toBeGreaterThan(0);
    // Nobody else hears of it.
    await new Promise((r) => setTimeout(r, 150));
    expect(killer.messages.some((m) => m.type === MessageType.Death)).toBe(false);
    killer.ws.close();
    victim.ws.close();
  });

  it('resets a socket pedestrian baseline when two different views converge on the same list', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1' });
    const a = enter(server.url);
    const first = await a.hello();
    const b = enter(server.url, first.room);
    await b.hello();
    const near = [{ id: 5001, x: 1, y: 0, z: 2, yaw: 0, health: 40, running: false, down: false, look: 7 }];
    const far = [{ ...near[0]!, id: 5002 }];
    let together = false;
    vi.spyOn(server.room.ocean!, 'visible').mockImplementation((id) => id === first.playerId || together ? near : far);
    const views = (client: ReturnType<typeof enter>) => client.messages.filter((m) => m.type === MessageType.Snapshot);
    await waitFor(() => views(a).at(-1)?.peds[0]?.id === 5001 && views(b).at(-1)?.peds[0]?.id === 5002);
    const before = server.room.tick;
    together = true;
    await waitFor(() => views(b).at(-1)!.tick >= before + 6);
    for (const snapshot of views(b).filter((m) => m.tick > before)) expect(snapshot.peds).toMatchObject(near);
    a.ws.close();
    b.ws.close();
  });

  it('publishes room standings on join, ping or score change, disconnect and resume', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1', reconnectGraceMs: 10_000 });
    const a = enter(server.url);
    const first = await a.hello();
    const updates = (client: ReturnType<typeof enter>) => client.messages.filter((m) => m.type === MessageType.Roster);
    await waitFor(() => updates(a).length > 0);
    const b = enter(server.url);
    const second = await b.hello();
    const measured = (client: ReturnType<typeof enter>) => {
      const players = updates(client).at(-1)?.players;
      return players?.length === 2 && players.every((p) => (p.pingMs ?? 0) > 0);
    };
    await waitFor(() => measured(a) && measured(b));
    expect(updates(a).at(-1)).toEqual(updates(b).at(-1));
    expect(updates(b)[0]?.players).toMatchObject([{ id: first.playerId, name: first.name }, { id: second.playerId, name: second.name }]);
    const initial = updates(b).length;
    const before = server.room.tick;
    await waitFor(() => server!.room.tick >= before + 20);
    expect(updates(b)).toHaveLength(initial);
    server.room.tallyOf(second.playerId).kills++;
    await waitFor(() => updates(a).at(-1)?.players[1]?.kills === 1);
    b.ws.terminate();
    await waitFor(() => updates(a).at(-1)?.players.length === 1);
    const back = enter(server.url, second.room, second.resume);
    expect((await back.hello()).resumed).toBe(true);
    await waitFor(() => updates(back).length > 0 && updates(a).at(-1)?.players.length === 2);
    expect(updates(back)[0]?.players[1]).toMatchObject({ id: second.playerId, name: second.name, kills: 1 });
    a.ws.close();
    back.ws.close();
  });

  it('clears stale ping, ignores late pongs and measures the next probe without dropping the player', async () => {
    // Only advance the heartbeat. The game loop and real WebSocket messages continue as usual.
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      server = await startGameServer({ port: 0, host: '127.0.0.1' });
      const { ws, messages } = connect(server.url, undefined, false);
      const probes: Buffer[] = [];
      ws.on('ping', (token) => probes.push(token));
      const latest = () => messages.filter((m) => m.type === MessageType.Roster).at(-1)?.players[0];
      await waitFor(() => probes.length === 1 && !!latest());
      expect(latest()!.pingMs).toBeUndefined();
      ws.pong(probes[0]!);
      await waitFor(() => latest()!.pingMs !== undefined);

      vi.advanceTimersByTime(8000); // Miss one reply, then receive a fresh challenge.
      await waitFor(() => probes.length === 3 && latest()!.pingMs === undefined);
      ws.pong(probes[1]!);
      const before = server.room.tick;
      await waitFor(() => server!.room.tick >= before + 20);
      expect(latest()!.pingMs).toBeUndefined();
      ws.pong(probes[2]!);
      await waitFor(() => latest()!.pingMs !== undefined);
      // The first 20 s heartbeat window included replies. Only a full silent window ends the connection.
      vi.advanceTimersByTime(28_000);
      expect(ws.readyState).toBe(WebSocket.OPEN);
      vi.advanceTimersByTime(4000);
      await waitFor(() => ws.readyState === WebSocket.CLOSED);
    } finally {
      vi.useRealTimers();
    }
  });

  it('answers the health check', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1' });
    const res = await fetch(server.url + '/healthz');
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, players: 0 });
  });

  it('serves the built client and keeps the health check when given a static dir', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'client-'));
    mkdirSync(join(dir, 'assets'));
    writeFileSync(join(dir, 'index.html'), '<!doctype html><title>game</title>');
    writeFileSync(join(dir, 'assets', 'app-abc.js'), 'console.log(1)');
    mkdirSync(join(dir, 'game-assets', 'models'), { recursive: true });
    writeFileSync(join(dir, 'game-assets', 'manifest.json'), '{}');
    writeFileSync(join(dir, 'game-assets', 'models', 'kit.0123456789.glb'), 'glb');
    server = await startGameServer({ port: 0, host: '127.0.0.1', staticDir: dir });
    const page = await fetch(server.url + '/');
    expect(page.status).toBe(200);
    expect(page.headers.get('content-type')).toContain('text/html');
    expect(await page.text()).toContain('<title>game</title>');
    const js = await fetch(server.url + '/assets/app-abc.js');
    expect(js.headers.get('cache-control')).toContain('immutable');
    expect(await js.text()).toBe('console.log(1)');
    // The asset manifest keeps its name across builds, so it must never be cached as immutable
    // (regression: phones kept a pre-kit manifest and drew every building as a grey box).
    expect((await fetch(server.url + '/game-assets/manifest.json')).headers.get('cache-control')).toBe('no-cache');
    expect((await fetch(server.url + '/game-assets/models/kit.0123456789.glb')).headers.get('cache-control')).toContain('immutable');
    expect((await fetch(server.url + '/healthz')).status).toBe(200);
    expect((await fetch(server.url + '/missing.js')).status).toBe(404);
    expect((await fetch(server.url + '/..%2f..%2fetc/passwd')).status).toBe(404);
  });

  it('serves the lobby page at /preview', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'client-'));
    writeFileSync(join(dir, 'index.html'), '<!doctype html><title>game</title><meta property="og:title" content="x">');
    server = await startGameServer({ port: 0, host: '127.0.0.1', staticDir: dir });
    for (const path of ['/preview', '/preview/']) {
      const page = await fetch(server.url + path);
      expect(page.status).toBe(200);
      expect(await page.text()).toContain('og:title');
    }
  });

  it('keeps the game open when no access code is set', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1' });
    expect(await (await fetch(server.url + '/api/access')).json()).toEqual({ required: false });
    const a = enter(server.url);
    expect((await a.hello()).room).toBeTruthy();
    a.ws.close();
  });

  describe('with an access code', () => {
    const post = (url: string, code: string) => fetch(url + '/api/access', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: code });

    it('checks codes over HTTP', async () => {
      server = await startGameServer({ port: 0, host: '127.0.0.1', accessCode: 'sesame' });
      expect(await (await fetch(server.url + '/api/access')).json()).toEqual({ required: true });
      expect((await post(server.url, 'sesame')).status).toBe(200);
      expect((await post(server.url, 'nope')).status).toBe(403);
      expect((await post(server.url, '')).status).toBe(403);
    });

    it('closes a socket without the code, or with the wrong one, and lets the right one in', async () => {
      server = await startGameServer({ port: 0, host: '127.0.0.1', accessCode: 'sesame' });
      const base = server.url.replace('http', 'ws');
      const open = (query: string) => {
        const ws = new WebSocket(`${base}/ws${query}`);
        ws.binaryType = 'arraybuffer';
        const messages: Message[] = [];
        const decode = createMessageDecoder();
        ws.on('message', (data) => messages.push(decode(data as ArrayBuffer)));
        const closed = new Promise<number>((resolve) => ws.once('close', (code) => resolve(code)));
        return { ws, messages, closed };
      };
      // A bare /ws (bots, tests) is gated too, as is a browser-style join.
      expect(await open('').closed).toBe(ACCESS_CODE_CLOSE);
      expect(await open(`?v=${PROTOCOL_VERSION}`).closed).toBe(ACCESS_CODE_CLOSE);
      expect(await open('?code=wrong').closed).toBe(ACCESS_CODE_CLOSE);
      const ok = open('?code=sesame');
      await waitFor(() => ok.messages.some((m) => m.type === MessageType.Hello));
      ok.ws.close();
    });
  });

  it('greets two clients and moves them by their inputs', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1' });
    const a = connect(server.url);
    const b = connect(server.url);
    await Promise.all([a.opened, b.opened]);
    await waitFor(() => a.messages.some((m) => m.type === MessageType.Hello) && b.messages.some((m) => m.type === MessageType.Hello));
    const hello = a.messages.find((m) => m.type === MessageType.Hello);
    if (hello?.type !== MessageType.Hello) throw new Error('no hello');

    const startZ = server.room.state(hello.playerId)!.z;
    const inputs = Array.from({ length: 30 }, (_, i) => ({ seq: i + 1, moveX: 0, moveZ: -1, yaw: 0, buttons: 0 }));
    a.ws.send(encode({ type: MessageType.Input, inputs }));

    // B sees A move, and A sees its inputs acknowledged.
    await waitFor(() => b.messages.some((m) => m.type === MessageType.Snapshot && (m.players.find((p) => p.id === hello.playerId)?.z ?? startZ) < startZ - 2));
    await waitFor(() => a.messages.some((m) => m.type === MessageType.Snapshot && m.ack === 30));
    a.ws.close();
    b.ws.close();
  });

  it('closes a socket that sends garbage', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1' });
    const a = connect(server.url);
    await a.opened;
    const closed = new Promise<number>((resolve) => a.ws.once('close', (code) => resolve(code)));
    a.ws.send(new Uint8Array([99, 1, 2, 3]));
    expect(await closed).toBe(1002);
  });

  it('survives a truncated OwnerUnlock that used to throw a RangeError and exit the process', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1' });
    const a = connect(server.url);
    const b = connect(server.url);
    await Promise.all([a.opened, b.opened]);
    const closed = new Promise<number>((resolve) => a.ws.once('close', (code) => resolve(code)));
    // OwnerUnlock (31) claiming a 5-byte code with only 4 bytes after it.
    a.ws.send(new Uint8Array([PROTOCOL_VERSION, 31, 5, 65, 65, 65, 65]));
    expect(await closed).toBe(1002);
    // The other player is still being served.
    const before = b.messages.length;
    await waitFor(() => b.messages.length > before + 2);
    expect(b.ws.readyState).toBe(WebSocket.OPEN);
    b.ws.close();
  });

  it('closes a pre-join socket whose first message is malformed instead of crashing', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1' });
    const ws = new WebSocket(`${server.url.replace('http', 'ws')}/ws?v=${PROTOCOL_VERSION}`);
    const closed = new Promise<number>((resolve) => ws.once('close', (code) => resolve(code)));
    ws.on('open', () => ws.send(new Uint8Array([PROTOCOL_VERSION, 31, 5, 65, 65, 65, 65])));
    expect(await closed).toBe(1002);
  });

  it('cuts off a socket that floods messages, and keeps serving everyone else', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1' });
    const a = connect(server.url);
    const b = connect(server.url);
    await Promise.all([a.opened, b.opened]);
    const closed = new Promise<number>((resolve) => a.ws.once('close', (code) => resolve(code)));
    const input = encode({ type: MessageType.Input, inputs: [{ seq: 1, moveX: 0, moveZ: 0, yaw: 0, buttons: 0 }] });
    for (let i = 0; i < 2000; i++) a.ws.send(input);
    expect(await closed).toBe(1006);
    const before = b.messages.length;
    await waitFor(() => b.messages.length > before + 2);
    b.ws.close();
  });

  it('caps sockets per client address behind a proxy, and frees the slot when one closes', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1', socketsPerAddress: 2, trustProxyHops: 1 });
    const open = (xff: string) => {
      const ws = new WebSocket(server!.url.replace('http', 'ws') + '/ws', { headers: { 'x-forwarded-for': xff } });
      return { ws, opened: new Promise<boolean>((resolve) => { ws.once('open', () => resolve(true)); ws.once('error', () => resolve(false)); }) };
    };
    const one = open('9.9.9.1, 1.2.3.4');
    const two = open('9.9.9.2, 1.2.3.4');
    expect(await one.opened).toBe(true);
    expect(await two.opened).toBe(true);
    // A third from the same address, whatever it writes in front, is refused.
    expect(await open('9.9.9.3, 1.2.3.4').opened).toBe(false);
    // Another address gets in.
    const other = open('5.6.7.8');
    expect(await other.opened).toBe(true);
    one.ws.close();
    await waitFor(() => one.ws.readyState === WebSocket.CLOSED);
    await new Promise((r) => setTimeout(r, 50));
    const again = open('1.2.3.4');
    expect(await again.opened).toBe(true);
    for (const s of [two, other, again]) s.ws.close();
  });

  it('answers 429 to an address hammering the HTTP API, and leaves other addresses alone', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1', trustProxyHops: 1, apiRate: 1, apiBurst: 5 });
    const get = (xff?: string) => fetch(`${server!.url}/api/rooms`, xff ? { headers: { 'x-forwarded-for': xff } } : {}).then((r) => r.status);
    for (let i = 0; i < 5; i++) expect(await get(`9.9.9.${i}, 1.2.3.4`)).toBe(200);
    expect(await get('1.2.3.4')).toBe(429);
    expect(await get('5.6.7.8')).toBe(200);
    // Local tools and tests (loopback, no proxy) aren't limited.
    for (let i = 0; i < 10; i++) expect(await get()).toBe(200);
  });

  it('rejects other origins when an allow-list is set', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1', allowedOrigins: ['https://game.example'] });
    const bad = connect(server.url, 'https://evil.example');
    await expect(bad.opened).rejects.toThrow();
    const good = connect(server.url, 'https://game.example');
    await good.opened;
    good.ws.close();
  });

  it('stops ticking when the room empties', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1' });
    const a = connect(server.url);
    await a.opened;
    await waitFor(() => server!.loop.running);
    a.ws.close();
    await waitFor(() => !server!.loop.running);
  });

  it('streams destroyed chunks to every client, and the whole log to a late joiner', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1' });
    const a = connect(server.url);
    await a.opened;
    await waitFor(() => a.messages.some((m) => m.type === MessageType.Snapshot));
    const fallen = server.room.sim.breakChunks([0, 1, 2]);
    const chunksOf = (messages: Message[]) => messages.flatMap((m) => (m.type === MessageType.Snapshot ? m.chunks : []));
    await waitFor(() => chunksOf(a.messages).length >= fallen.length);
    expect(chunksOf(a.messages)).toEqual(fallen);
    const b = connect(server.url);
    await b.opened;
    await waitFor(() => chunksOf(b.messages).length >= fallen.length);
    expect(chunksOf(b.messages)).toEqual(fallen);
    // Nothing is sent twice.
    await new Promise((r) => setTimeout(r, 200));
    expect(chunksOf(a.messages)).toEqual(fallen);
    a.ws.close();
    b.ws.close();
  });
});

describe('rooms', () => {
  it("tells each joiner the room's day clock, so everyone in it shares one sky", async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1', dayLength: 1200, dayStartHour: 20.5 });
    const a = enter(server.url);
    const b = enter(server.url);
    const [ha, hb] = [await a.hello(), await b.hello()];
    expect(ha.room).toBe(hb.room);
    expect(ha.day).toEqual({ length: 1200, start: 20.5 });
    expect(hb.day).toEqual(ha.day);
  });

  it('uses identical city settings for Free Roam and Night except for the mode and clock', () => {
    // The default configuration passed by main.ts and a custom running cycle (DAYNIGHT=1).
    for (const day of [{ length: 0, start: FROZEN_DAY_HOUR }, { length: 1200, start: 9.5 }]) {
      const options = { port: 0, dayLength: day.length, dayStartHour: day.start, traffic: 4, peds: 4, police: true, policeOn: false, warships: 1 };
      const free = gameRoomOptions(options, 'free');
      expect(free.day).toEqual(day);
      expect(gameRoomOptions({ ...options, miamiDestruction: false, rebuildAfter: 120 }, 'night'))
        .toMatchObject({ miamiDestruction: false, rebuildAfter: 120 });
      expect(gameRoomOptions(options, 'night')).toEqual({ ...free, mode: 'night', day: { length: 0, start: 22 } });
    }
    expect(gameRoomOptions({ port: 0 }, 'night').day).toEqual({ length: 0, start: 22 });
  });

  it('routes both Gun Game joins and restores a dropped slot without opening a city activity', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1', traffic: 2, peds: 2, police: true });
    const first = enter(server.url, '', '', PROTOCOL_VERSION, 'gungame', 'miami');
    const a = await first.hello();
    expect(a).toMatchObject({ mode: 'gungame', room: 'gun-game-1' });
    const second = enter(server.url, a.room);
    const b = await second.hello();
    const room = server.rooms.slots.get(a.room)!.room;
    await waitFor(() => first.messages.some(m => m.type === MessageType.GunGame && m.phase === 'countdown'));
    expect(room.miami.active).toBe(false);
    expect(room.sim.vehicles.size).toBe(0);
    second.ws.terminate();
    await waitFor(() => room.arena?.phase === 'waiting');
    expect(room.sim.players.has(b.playerId)).toBe(false);
    const again = enter(server.url, a.room, b.resume);
    expect(await again.hello()).toMatchObject({ resumed: true, playerId: b.playerId });
    await waitFor(() => again.messages.some(m => m.type === MessageType.GunGame && m.phase === 'countdown'));
    first.ws.close();
    again.ws.close();
  });

  it('holds Night at 22:00 while the daytime room cycles, including a named Miami join', async () => {
    // Keep Vitest's first transform of the large data modules outside the socket
    // deadline. The room itself must still load its data and wake on the Join.
    await Promise.all([import('@game/shared/miami-blockout'), import('@game/shared/miami-heroes'), import('@game/shared/miami-poly')]);
    server = await startGameServer({
      port: 0, host: '127.0.0.1', traffic: 4, peds: 4, police: true, policeOn: false, warships: 1,
      dayLength: 1200, dayStartHour: 9.5,
    });
    const lobby = await (await fetch(server.url + '/api/rooms')).json();
    expect(lobby).toMatchObject({ open: { night: 'night-1' } });
    const bay = enter(server.url);
    expect(await bay.hello()).toMatchObject({ room: 'bay-1', mode: 'free', day: { length: 1200, start: 9.5 } });
    const first = enter(server.url, '', '', PROTOCOL_VERSION, 'night');
    const a = await first.hello();
    expect(a).toMatchObject({ room: 'night-1', roomName: 'Night 1', mode: 'night', day: { length: 0, start: 22 } });
    const night = server.rooms.slots.get(a.room)!.room;
    const [beach] = MIAMI_SPAWNS;
    expect(night.miami.active).toBe(false);
    expect(night.miami.needsLoad(beach.x, beach.z)).toBe(true);
    // As production's warm-up does before anyone joins (warmup.ts, miami-zone.ts prime): the zone's ground, seawall,
    // crossing and mooring pieces worked out once a process. Without it the deadline also timed that one-off work
    // (~300 ms locally, seconds on a busy runner), which no real join pays. It loads none of the buildings' data and
    // leaves the zone asleep, so the join below still loads that and wakes the zone itself.
    night.miami.prime();
    expect(night.miami.active).toBe(false);
    expect(night.miami.needsLoad(beach.x, beach.z)).toBe(true);
    const second = enter(server.url, a.room, '', PROTOCOL_VERSION, 'night', 'miami');
    const b = await second.hello();
    expect(b).toMatchObject({ room: a.room, mode: 'night', day: a.day, miamiData: MIAMI_DATA_HASH });
    expect(hourAt(night.day, 1_000_000)).toBe(22);
    for (const city of [night, server.room]) {
      expect(city.traffic.drivers.size).toBeGreaterThan(0);
      expect(city.peds.count).toBe(4);
      expect(city.truck).not.toBeNull();
      expect(city.sim.vehicles.has(WARSHIP_ID_BASE)).toBe(true);
    }
    night.police.toggle(a.playerId);
    expect(night.police.sessions.get(a.playerId)?.enabled).toBe(true);
    expect(night.police.sessions.get(b.playerId)?.enabled).toBe(false);
    const p = night.state(b.playerId)!;
    expect(night.miami.active).toBe(true);
    expect(night.miami.needsLoad(beach.x, beach.z)).toBe(false);
    expect(night.sim.physics.zoneBuilt('miami')).toBeGreaterThan(0);
    expect(Math.hypot(p.x - beach.x, p.z - beach.z)).toBeLessThan(3);
    const list = await (await fetch(server.url + '/api/rooms')).json();
    expect(list).toMatchObject({ rooms: [{ id: 'bay-1', mode: 'free', players: 1 }, { id: 'night-1', mode: 'night', players: 2 }] });
    for (const client of [bay, first, second]) client.ws.close();
  });

  it('quick join fills a room to its soft cap, then opens the next; the room list shows both', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1', roomCapacity: 3, roomReserve: 1 });
    const clients: ReturnType<typeof enter>[] = [];
    const hellos: HelloMessage[] = [];
    for (let i = 0; i < 3; i++) {
      clients.push(enter(server.url));
      hellos.push(await clients[i]!.hello());
    }
    expect(hellos.map((h) => h.room)).toEqual(['bay-1', 'bay-1', 'bay-2']);
    expect(hellos[0]).toMatchObject({ roomName: 'Bay 1', capacity: 3, resumed: false });
    expect(hellos[0]!.resume).toMatch(/^[0-9a-f]{32}$/);
    const list = await (await fetch(server.url + '/api/rooms')).json();
    expect(list).toMatchObject({ protocol: PROTOCOL_VERSION, capacity: 3, rooms: [{ id: 'bay-1', name: 'Bay 1', players: 2 }, { id: 'bay-2', players: 1 }] });
    // Both rooms of this server's two are running, so the lobby offers no Create.
    expect((list as { open: unknown }).open).toEqual({});
    // Each room is its own world: bay-2's player isn't in bay-1's snapshots.
    await waitFor(() => clients[0]!.messages.filter((m) => m.type === MessageType.Snapshot).length > 2);
    const seen = clients[0]!.messages.flatMap((m) => (m.type === MessageType.Snapshot ? m.players.map((p) => p.id) : []));
    expect(new Set(seen)).toEqual(new Set([hellos[0]!.playerId, hellos[1]!.playerId]));
    for (const c of clients) c.ws.close();
  });

  it('quick join keeps to the picked mode: Zombie Survival gets its own room, with the same city of police, pedestrians and traffic', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1', traffic: 4, peds: 4, police: true });
    const free = enter(server.url);
    expect(await free.hello()).toMatchObject({ room: 'bay-1', roomName: 'Bay 1', mode: 'free' });
    const z = enter(server.url, '', '', PROTOCOL_VERSION, 'zombies');
    const hello = await z.hello();
    expect(hello).toMatchObject({ room: 'zombies-1', roomName: 'Zombies 1', mode: 'zombies' });
    const list = (await (await fetch(server.url + '/api/rooms')).json()) as { rooms: unknown[] };
    expect(list.rooms).toMatchObject([{ id: 'bay-1', mode: 'free', players: 1 }, { id: 'zombies-1', mode: 'zombies', players: 1 }]);
    const zombies = server.rooms.slots.get('zombies-1')!.room;
    expect(zombies.mode).toBe('zombies');
    expect(zombies.peds.count).toBe(4);
    expect(zombies.traffic.drivers.size).toBeGreaterThan(0);
    expect(zombies.police.sessions.get(hello.playerId)?.enabled).toBe(true);
    // The free-roam room keeps its city, and never starts a zombie game.
    expect(server.room.peds.peds.size).toBeGreaterThan(0);
    // Everyone in a zombie room plays, with no marker to find.
    await waitFor(() => zombies.zombies.isPlaying(hello.playerId));
    expect(server.room.zombies.waves.phase).toBe('idle');
    free.ws.close();
    z.ws.close();
  });

  it('waits for a rendered frame, excludes loading bodies and never re-grants entry immunity on resume', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1', reconnectGraceMs: 10_000 });
    const waiting = enter(server.url, '', '', PROTOCOL_VERSION, 'zombies', '', '', false);
    const first = await waiting.hello();
    const room = server.rooms.slots.get(first.room)!.room;
    const game = room.zombies, w = game.waves;
    await waitFor(() => waiting.messages.filter(m => m.type === MessageType.Snapshot).length >= 3);
    expect(w.phase).toBe('idle');
    expect(room.state(first.playerId)).toBeUndefined();
    expect(game.isPlaying(first.playerId)).toBe(false);
    const active = enter(server.url, first.room, '', PROTOCOL_VERSION, 'zombies');
    const leader = await active.hello();
    await waitFor(() => game.isPlaying(leader.playerId));
    expect(w.phase).toBe('countdown');
    expect(w.nextAt - room.tick).toBeGreaterThan(165);
    expect(room.snapshotPlayers().map(p => p.id)).toEqual([leader.playerId]);
    w.nextAt = room.tick;
    await waitFor(() => w.phase === 'wave');
    expect(w.quota).toBe(48);
    const ready = encode({ type: MessageType.ZombieAction, ready: true });
    waiting.ws.send(ready);
    await waitFor(() => game.isPlaying(first.playerId));
    const id = first.playerId;
    expect(game.care.protected(id, room.tick)).toBe(true);
    expect(w.quota).toBe(48);
    waiting.ws.send(encode({ type: MessageType.ZombieAction, spot: 0 }));
    await waitFor(() => !game.care.protected(id, room.tick));
    room.state(id)!.health = 43;
    room.combat.arms.get(id)!.lastHit = room.tick;
    const back = enter(server.url, first.room, first.resume, PROTOCOL_VERSION, 'zombies');
    expect((await back.hello()).resumed).toBe(true);
    back.ws.send(ready);
    const tick = room.tick;
    await waitFor(() => room.tick > tick + 2);
    expect(game.care.protected(id, room.tick)).toBe(false);
    expect(room.state(id)!.health).toBe(43);
    expect(w.quota).toBe(48);
    active.ws.close();
    back.ws.close();
  });

  it('a loading socket that drops cannot keep a countdown or a body alive', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1', reconnectGraceMs: 10_000 });
    const pending = enter(server.url, '', '', PROTOCOL_VERSION, 'zombies', '', '', false);
    const hello = await pending.hello();
    const room = server.rooms.slots.get(hello.room)!.room;
    pending.ws.terminate();
    await waitFor(() => !room.players.size);
    expect(room.zombies.waves.phase).toBe('idle');
    expect(room.snapshotPlayers()).toHaveLength(0);
  });

  it('sends active strains on change, late join and resume, keeping the free room quiet', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1' });
    const free = enter(server.url);
    await free.hello();
    const first = enter(server.url, '', '', PROTOCOL_VERSION, 'zombies');
    const hello = await first.hello();
    const room = server.rooms.slots.get(hello.room)!.room;
    const roles = (client: typeof first) => client.messages.filter((m) => m.type === MessageType.InfectedState);
    await waitFor(() => roles(first).length === 1);
    expect(roles(first)[0]!.infected).toEqual([]);
    await waitFor(() => room.zombies.isPlaying(hello.playerId));
    Object.assign(room.zombies.waves, { phase: 'breather', wave: 1, nextAt: room.tick });
    await waitFor(() => roles(first).length === 2);
    room.zombies.waves.toSpawn = 0;
    // Freeze the batch so Rattle's timed call cannot change the baseline between sockets.
    for (const z of room.zombies.zombies.values()) z.downUntil = room.tick + 30 * TICK_HZ;
    const active = roles(first)[1]!;
    expect(active.infected).toMatchObject([{ strain: 'vault', action: 'idle' }, { strain: 'rattle', action: 'idle' }]);
    const second = enter(server.url, hello.room, '', PROTOCOL_VERSION, 'zombies');
    await waitFor(() => roles(second).length > 0);
    expect(roles(second)).toEqual([active]);
    expect(roles(first)).toHaveLength(2);
    const rejoined = enter(server.url, hello.room, hello.resume, PROTOCOL_VERSION, 'zombies');
    expect((await rejoined.hello()).resumed).toBe(true);
    await waitFor(() => roles(rejoined).length > 0);
    expect(roles(rejoined)).toEqual([active]);
    for (const role of active.infected) room.zombies.damage(role.id, 999, room.tick);
    await waitFor(() => roles(rejoined).length > 1 && roles(second).length > 1);
    expect(roles(rejoined)[1]!.infected).toEqual([]);
    expect(roles(second)[1]!.infected).toEqual([]);
    expect(roles(free)).toEqual([]);
    for (const client of [first, second, rejoined, free]) client.ws.close();
  });

  it('keeps the loot but cancels an upgrade when another socket takes over a live player', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1', spawn: SUPPLY_SITES[0] });
    const owner = enter(server.url, '', '', PROTOCOL_VERSION, 'zombies');
    const hello = await owner.hello();
    const states = (c: typeof owner) => c.messages.filter((m) => m.type === MessageType.ZombieState);
    await waitFor(() => states(owner).at(-1)?.squad.searched === 1);
    const hold = encode({ type: MessageType.ZombieAction, upgrade: 0 });
    owner.ws.send(hold);
    await waitFor(() => states(owner).at(-1)?.squad.channel?.player === hello.playerId);
    const deadline = states(owner).at(-1)!.squad.channel!.endsAt;

    const back = enter(server.url, hello.room, hello.resume, PROTOCOL_VERSION, 'zombies');
    expect((await back.hello()).resumed).toBe(true);
    expect((await owner.closed).code).toBe(CloseCode.Replaced);
    await waitFor(() => states(back).length > 0);
    expect(states(back)[0]!.squad).toMatchObject({ searched: 1, upgraded: 0, channel: null });
    back.ws.send(hold);
    await waitFor(() => states(back).at(-1)?.squad.channel?.player === hello.playerId);
    expect(states(back).at(-1)!.squad.channel!.endsAt).toBeGreaterThan(deadline);
    back.ws.close();
  });

  it('shares one barricade purchase and sends a baseline to a late join and a resumed socket', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1' });
    const owner = enter(server.url, '', '', PROTOCOL_VERSION, 'zombies');
    const hello = await owner.hello();
    const peer = enter(server.url, hello.room, '', PROTOCOL_VERSION, 'zombies');
    await peer.hello();
    const baselines = (c: typeof owner) => c.messages.filter((m) => m.type === MessageType.Barricades);
    await waitFor(() => baselines(peer).length > 0 && owner.messages.some((m) => m.type === MessageType.ZombieState && m.joined));
    const state = owner.messages.find((m) => m.type === MessageType.ZombieState && m.joined);
    if (state?.type !== MessageType.ZombieState) throw new Error('missing survival state');
    const order = encode({ type: MessageType.ZombieAction, supply: 'build', repairId: 0, runId: state.squad.runId, purchases: state.squad.purchases });
    owner.ws.send(order);
    owner.ws.send(order);
    await waitFor(() => baselines(peer).length === 2 && baselines(owner).length === 2);
    const shared = baselines(peer).at(-1)!;
    expect(shared.panels).toMatchObject([{ hp: 120, x: 30, z: -218.25 }]);
    expect(baselines(owner).at(-1)).toEqual(shared);
    expect(peer.messages.some((m) => m.type === MessageType.ZombieState && m.scrap === 80)).toBe(true);
    const late = enter(server.url, hello.room, '', PROTOCOL_VERSION, 'zombies');
    await late.hello();
    await waitFor(() => baselines(late).length > 0);
    expect(baselines(late)).toEqual([shared]);
    owner.ws.terminate();
    await owner.closed;
    const back = enter(server.url, hello.room, hello.resume, PROTOCOL_VERSION, 'zombies');
    expect((await back.hello()).resumed).toBe(true);
    await waitFor(() => baselines(back).length > 0);
    expect(baselines(back)).toEqual([shared]);
    expect(baselines(peer)).toHaveLength(2);
    for (const c of [peer, late, back]) c.ws.close();
  });

  it('gives every room the military island, and starts ?military players at the base in a free-roam room', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1', traffic: 0, peds: 0 });
    const free = enter(server.url);
    const freeHello = await free.hello();
    expect(freeHello).toMatchObject({ room: 'bay-1', mode: 'free' });
    expect(hasBase(server.room.sim.layout)).toBe(true);
    expect(server.room.sim.physics.bridges.map((b) => b.name)).toEqual(['Causeway', 'Lantern Bridge', 'Airport bridge', 'Military Bridge']);
    // A plain join starts at the mainland spawn, far from the base.
    expect(Math.hypot(server.room.state(freeHello.playerId)!.x - BASE_SPAWN.x, server.room.state(freeHello.playerId)!.z - BASE_SPAWN.z)).toBeGreaterThan(200);
    // ?military joins the same room, but starts beside the motor pool.
    const m = enter(server.url, '', '', PROTOCOL_VERSION, 'military');
    const hello = await m.hello();
    expect(hello).toMatchObject({ room: 'bay-1', mode: 'free' });
    const at = server.room.state(hello.playerId)!;
    expect(Math.hypot(at.x - BASE_SPAWN.x, at.z - BASE_SPAWN.z)).toBeLessThan(12);
    expect(onBase(at.x, at.z)).toBe(true);
    expect(server.rooms.slots.has('base-1')).toBe(false);
    // A saved rejoin to a base room from before lands in free roam.
    expect(modeOfRoomId('base-1')).toBe('free');
    const old = enter(server.url, 'base-1');
    expect(await old.hello()).toMatchObject({ room: 'bay-1', mode: 'free' });
    // Zombie rooms have the island too.
    const z = enter(server.url, '', '', PROTOCOL_VERSION, 'zombies');
    expect(await z.hello()).toMatchObject({ room: 'zombies-1' });
    expect(hasBase(server.rooms.slots.get('zombies-1')!.room.sim.layout)).toBe(true);
    for (const c of [free, m, old, z]) c.ws.close();
  });

  it('uses the beach fallback only if a loading player can no longer resume', async () => {
    // Transform the generated modules before the socket deadline, as in the
    // bundled server. Leave the room cold: only the expired token may load it.
    await Promise.all([import('@game/shared/miami-blockout'), import('@game/shared/miami-heroes')]);
    server = await startGameServer({ port: 0, host: '127.0.0.1', traffic: 0, peds: 0 });
    const guest = enter(server.url);
    const original = await guest.hello();
    const room = server.room;
    const { x, z } = room.state(original.playerId)!;
    guest.ws.terminate();
    await expect.poll(async () => {
      const health = await (await fetch(server!.url + '/healthz')).json() as { rooms: { away: number }[] };
      return health.rooms[0]?.away;
    }, { timeout: 3000 }).toBe(1);
    const back = enter(server.url, original.room, original.resume, PROTOCOL_VERSION, 'free', 'miami');
    expect(await back.hello()).toMatchObject({ resumed: true, playerId: original.playerId });
    expect(room.state(original.playerId)).toMatchObject({ x, z });
    const beach = MIAMI_SPAWNS[0];
    expect(room.miami.needsLoad(beach.x, beach.z)).toBe(true);
    expect(room.miami.active).toBe(false);
    back.ws.close();
    const expired = enter(server.url, original.room, '0'.repeat(32), PROTOCOL_VERSION, 'free', 'miami');
    const join = await expired.hello();
    expect(join.resumed).toBe(false);
    expect(room.miami.needsLoad(beach.x, beach.z)).toBe(false);
    expect(room.miami.active).toBe(true);
    const p = room.state(join.playerId)!;
    expect(Math.hypot(p.x - beach.x, p.z - beach.z)).toBeLessThan(3);
    expired.ws.close();
  });

  it('makes Miami resident before adding a lobby player and keeps invalid starts at the room spawn', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1', traffic: 0, peds: 0 });
    const room = server.room;
    expect(room.miami.active).toBe(false);
    const add = room.addPlayer.bind(room);
    const beforeAdd = vi.fn();
    vi.spyOn(room, 'addPlayer').mockImplementationOnce((start) => {
      beforeAdd(room.miami.active, room.sim.physics.zoneBuilt('miami'), room.players.size);
      return add(start);
    });
    const lobby = enter(server.url, 'bay-1', '', PROTOCOL_VERSION, 'free', 'miami');
    const hello = await lobby.hello();
    expect(hello).toMatchObject({ room: 'bay-1', mode: 'free', resumed: false, miamiData: MIAMI_DATA_HASH });
    expect(beforeAdd).toHaveBeenCalledWith(true, expect.any(Number), 0);
    expect(beforeAdd.mock.calls[0]![1]).toBeGreaterThan(0);
    const player = room.state(hello.playerId)!;
    const [beach] = MIAMI_SPAWNS;
    expect(Math.hypot(player.x - beach.x, player.z - beach.z)).toBeLessThan(3);
    lobby.ws.close();
    const pocket = `${(POCKET_ZONE.west + POCKET_ZONE.east) / 2},${(POCKET_ZONE.north + POCKET_ZONE.south) / 2}`;
    for (const at of ['nowhere', '99999,0', pocket]) {
      const guest = enter(server.url, 'bay-1', '', PROTOCOL_VERSION, 'free', at);
      const { playerId } = await guest.hello();
      const got = room.state(playerId)!;
      const home = room.spawnPoint(playerId);
      expect(Math.hypot(got.x - home.x, got.z - home.z), at).toBeLessThan(0.1);
      guest.ws.close();
    }
  });

  it('starts a ?at= place link at the place, and an unknown place or a resume at the usual spot', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1', traffic: 0, peds: 0, reconnectGraceMs: 10_000 });
    const linked = enter(server.url, '', '', PROTOCOL_VERSION, 'free', 'sawgrass');
    const hello = await linked.hello();
    expect(hello).toMatchObject({ room: 'bay-1', mode: 'free' });
    const at = server.room.state(hello.playerId)!;
    expect(Math.hypot(at.x - 1810, at.z + 1070)).toBeLessThan(10);
    expect(at.y).toBeGreaterThan(2);
    // A place this build doesn't know: the room's own spawn, with a working join.
    const lost = enter(server.url, '', '', PROTOCOL_VERSION, 'free', 'atlantis');
    const spawn = server.room.state((await lost.hello()).playerId)!;
    expect(Math.hypot(spawn.x - at.x, spawn.z - at.z)).toBeGreaterThan(500);
    // Coordinates: there, facing the yaw asked for.
    const spot = enter(server.url, '', '', PROTOCOL_VERSION, 'free', '6.5,30,1.25');
    const there = server.room.state((await spot.hello()).playerId)!;
    expect(Math.hypot(there.x - 6.5, there.z - 30)).toBeLessThan(0.5);
    expect(there.yaw).toBeCloseTo(1.25);
    // A resume keeps the character where it is: the link moves only a fresh one.
    linked.ws.terminate();
    let health: { rooms: { away: number }[] } = { rooms: [] };
    const end = Date.now() + 3000;
    while (health.rooms[0]?.away !== 1 && Date.now() < end) health = await (await fetch(server.url + '/healthz')).json() as typeof health;
    const back = enter(server.url, 'bay-1', hello.resume, PROTOCOL_VERSION, 'free', 'casino');
    const again = await back.hello();
    expect(again.resumed).toBe(true);
    expect(Math.hypot(server.room.state(again.playerId)!.x - at.x, server.room.state(again.playerId)!.z - at.z)).toBeLessThan(2);
    for (const c of [lost, spot, back]) c.ws.close();
  });

  it('joins a named room, and says why when it is full, unknown, or the client is another version', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1', roomCapacity: 1, maxRooms: 2 });
    const a = enter(server.url, 'bay-2');
    expect((await a.hello()).room).toBe('bay-2');
    expect((await enter(server.url, 'bay-2').closed).code).toBe(CloseCode.Full);
    expect((await enter(server.url, 'bay-3').closed).code).toBe(CloseCode.NoRoom);
    expect((await enter(server.url, 'nowhere').closed).code).toBe(CloseCode.NoRoom);
    expect((await enter(server.url, '', '', PROTOCOL_VERSION + 1).closed).code).toBe(CloseCode.Version);
    const b = enter(server.url);
    expect((await b.hello()).room).toBe('bay-1');
    // Both rooms are full now.
    expect((await enter(server.url).closed).code).toBe(CloseCode.Full);
    a.ws.close();
    b.ws.close();
  });

  it('sends the ferry event only to the rider and finishes the crossing through a lost socket', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1', reconnectGraceMs: 10_000 });
    // Load the modules before timing the sockets. The trip itself must wake and fill
    // an inactive zone. ferries.test.ts also covers a cold import outlasting the fade.
    await server.room.miami.ready();
    expect(server.room.miami.active).toBe(false);
    const spot = FERRY_DOCKS[0]!.boarding[0];
    const dest = FERRY_DOCKS[2]!;
    const a = enter(server.url, '', '', PROTOCOL_VERSION, 'free', `${spot.x},${spot.z}`);
    const first = await a.hello();
    const b = enter(server.url, first.room);
    await b.hello();
    a.ws.send(encode({ type: MessageType.Input, inputs: [{ seq: 1, buttons: Buttons.Use, moveX: 0, moveZ: 0, yaw: 0 }] }));
    await waitFor(() => a.messages.some((m) => m.type === MessageType.FerryTrip));
    a.ws.terminate();
    await a.closed;
    const back = enter(server.url, first.room, first.resume);
    expect(await back.hello()).toMatchObject({ playerId: first.playerId, resumed: true });
    const arrived = (c: ReturnType<typeof enter>) => c.messages.some((m) => m.type === MessageType.Snapshot &&
      m.players.some((p) => p.id === first.playerId && Math.hypot(p.x - dest.arrival.x, p.z - dest.arrival.z) <= 3));
    await waitFor(() => arrived(back) && arrived(b));
    expect(server.room.miami.active).toBe(true);
    expect(server.room.sim.physics.zoneBuilt('miami')).toBeGreaterThan(0);
    expect(b.messages.some((m) => m.type === MessageType.FerryTrip)).toBe(false);
    back.ws.close();
    b.ws.close();
  });

  it('a dropped player keeps their character for the grace period and gets it back with the resume token', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1', reconnectGraceMs: 10_000 });
    const a = enter(server.url);
    const hello = await a.hello();
    const inputs = Array.from({ length: 20 }, (_, i) => ({ seq: i + 1, moveX: 0, moveZ: -1, yaw: 0, buttons: 0 }));
    a.ws.send(encode({ type: MessageType.Input, inputs }));
    await waitFor(() => server!.room.players.get(hello.playerId)?.ack === 20);
    const moved = { ...server.room.state(hello.playerId)! };
    // The network drops (no close frame): the server sees an abnormal close.
    a.ws.terminate();
    let health: { rooms: { id: string; players: number; away: number }[] } = { rooms: [] };
    const end = Date.now() + 3000;
    while (health.rooms[0]?.away !== 1 && Date.now() < end) health = await (await fetch(server.url + '/healthz')).json() as typeof health;
    expect(health.rooms[0]).toMatchObject({ id: 'bay-1', players: 1, away: 1 });
    expect(server.room.players.has(hello.playerId)).toBe(true);

    const back = enter(server.url, 'bay-1', hello.resume);
    // A resumed socket must begin with all cars and then switch back to carrying only changes.
    let sawDelta = false;
    back.ws.on('message', (data) => {
      const last = back.messages.at(-1);
      if (last?.type === MessageType.Snapshot && (data as ArrayBuffer).byteLength < encode(last).byteLength) sawDelta = true;
    });
    const again = await back.hello();
    expect(again).toMatchObject({ playerId: hello.playerId, room: 'bay-1', resumed: true, resume: hello.resume });
    expect(server.room.state(again.playerId)!.z).toBeCloseTo(moved.z, 5);
    // The new socket starts its input sequence over, and is acknowledged from there.
    back.ws.send(encode({ type: MessageType.Input, inputs: [{ seq: 1, moveX: 0, moveZ: -1, yaw: 0, buttons: 0 }] }));
    await waitFor(() => back.messages.some((m) => m.type === MessageType.Snapshot && m.ack === 1));
    await waitFor(() => sawDelta);
    for (const m of back.messages) {
      if (m.type === MessageType.Snapshot) expect(m.vehicles.map((v) => v.id)).toEqual([...server.room.sim.vehicles.keys()]);
    }
    back.ws.close();
  });

  it('a player who leaves on purpose is gone at once, and a dropped one once the grace runs out', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1', reconnectGraceMs: 300 });
    const a = enter(server.url);
    const b = enter(server.url);
    const [ha, hb] = [await a.hello(), await b.hello()];
    a.ws.close(CloseCode.Leave, 'menu');
    await waitFor(() => !server!.room.players.has(ha.playerId));
    b.ws.terminate();
    await new Promise((r) => setTimeout(r, 100));
    expect(server.room.players.has(hb.playerId)).toBe(true);
    await waitFor(() => !server!.room.players.has(hb.playerId), 3000);
    // A stale token joins fresh instead.
    const c = enter(server.url, 'bay-1', hb.resume);
    expect(await c.hello()).toMatchObject({ resumed: false });
    expect((await c.hello()).playerId).not.toBe(hb.playerId);
    c.ws.close();
    await waitFor(() => !server!.loop.running);
  });

  it('resuming while the old socket still looks open takes the player over from it', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1' });
    const a = enter(server.url);
    const hello = await a.hello();
    const b = enter(server.url, '', hello.resume);
    expect(await b.hello()).toMatchObject({ playerId: hello.playerId, resumed: true });
    expect((await a.closed).code).toBe(CloseCode.Replaced);
    expect(server.room.players.size).toBe(1);
    b.ws.close();
  });

  it('drains for a deploy: everyone is told to rejoin, and new joins are turned away', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1' });
    const a = enter(server.url);
    await a.hello();
    server.drain();
    expect((await a.closed).code).toBe(CloseCode.Restarting);
    await waitFor(() => server!.room.players.size === 0);
    expect((await enter(server.url).closed).code).toBe(CloseCode.Restarting);
    expect(((await (await fetch(server.url + '/healthz')).json()) as { draining: boolean }).draining).toBe(true);
  });

  it('closes a socket that never sends its join', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1', joinTimeoutMs: 100 });
    const ws = new WebSocket(`${server.url.replace('http', 'ws')}/ws?v=${PROTOCOL_VERSION}`);
    const code = await new Promise<number>((resolve) => ws.once('close', (c) => resolve(c)));
    expect(code).toBe(CloseCode.Timeout);
    expect(server.room.players.size).toBe(0);
  });

  it('disposes a room once it has been empty for the idle time', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1', roomIdleMs: 200 });
    const a = enter(server.url, 'bay-2');
    await a.hello();
    expect([...server.rooms.slots.keys()]).toEqual(['bay-1', 'bay-2']);
    const physics = server.rooms.slots.get('bay-2')!.room.sim.physics;
    const disposed = vi.spyOn(physics, 'dispose');
    a.ws.close();
    await waitFor(() => !server!.rooms.slots.has('bay-2'), 4000);
    expect(disposed).toHaveBeenCalledOnce();
    expect([...server.rooms.slots.keys()]).toEqual(['bay-1']);
  });
});

describe('Zombie Survival leaderboard', () => {
  const path = '/api/zombies/leaderboard';
  const read = async () => {
    const response = await fetch(server!.url + path);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    return response.json();
  };

  // Skip only the countdown. The room still handles enrolment, spawns, scores and the change to game over.
  const startWave = async (hello: HelloMessage) => {
    const room = server!.rooms.slots.get(hello.room)!.room;
    await waitFor(() => room.zombies.isPlaying(hello.playerId));
    room.zombies.waves.nextAt = room.tick;
    await waitFor(() => room.zombies.zombies.size > 0);
    return room;
  };

  it('keeps a Last Crossing wipe local while regular quick join still publishes', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1', maxRooms: 3 });
    for (const mode of ['crossing', 'zombies'] as const) {
      const client = enter(server.url, '', '', PROTOCOL_VERSION, mode);
      const hello = await client.hello();
      expect(hello.mode).toBe(mode);
      const room = await startWave(hello);
      room.zombies.damage([...room.zombies.zombies.keys()][0]!, 999, room.tick, hello.playerId);
      room.combat.hurt(hello.playerId, 999, room.tick);
      await waitFor(() => client.messages.some(m => m.type === MessageType.ZombieState && m.phase === 'over'));
      expect(room.zombies.waves.result?.kills).toBe(1);
      expect(await read()).toEqual({ runs: mode === 'crossing' ? [] : [expect.objectContaining({ kills: 1 })] });
      client.ws.close();
    }
  });

  it('publishes a squad wipe just once, retaining the result but no guest aliases across a restart', async ({ onTestFinished }) => {
    const dir = mkdtempSync(join(tmpdir(), 'survival-server-'));
    onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
    const start = () => startGameServer({ port: 0, host: '127.0.0.1', survivalRecords: new FileSurvivalRecords(join(dir, 'scores.json')) });
    server = await start();
    const a = enter(server.url, 'zombies-1');
    const first = await a.hello();
    const b = enter(server.url, first.room);
    const second = await b.hello();
    const room = await startWave(second);
    const infected = [...room.zombies.zombies.keys()][0]!;
    room.zombies.damage(infected, 999, room.tick, first.playerId);
    room.combat.hurt(first.playerId, 999, room.tick);
    await waitFor(() => !room.zombies.isPlaying(first.playerId));
    expect(await read()).toEqual({ runs: [] });
    room.combat.hurt(second.playerId, 999, room.tick);
    await waitFor(() => b.messages.some((m) => m.type === MessageType.ZombieState && m.phase === 'over'));
    const board = await read();
    expect(board).toEqual({ runs: [{ wave: 1, kills: 1, players: 2, names: ['Guest', 'Guest'], finishedAt: expect.any(Number) }] });

    const back = enter(server.url, first.room, first.resume);
    expect((await back.hello()).resumed).toBe(true);
    const tick = room.tick;
    await waitFor(() => room.tick >= tick + 5);
    expect(await read()).toEqual(board);
    await server.close();
    server = await start();
    expect(await read()).toEqual(board);
  });

  it('publishes only a signed-in player’s username and removes it when the player deletes the account', async () => {
    const accounts = (await accountsFromEnv({ AUTH_DEV_SECRET: 'local-leaderboard-test' }, () => {}))!;
    const { account } = await accounts.devSignIn('survivor');
    const player = await accounts.setUsername(account, 'Survivor_1');
    server = await startGameServer({ port: 0, host: '127.0.0.1', accounts });
    const client = enter(server.url, 'zombies-1', '', PROTOCOL_VERSION, 'zombies', '', accounts.ticket(player));
    const hello = await client.hello();
    const room = await startWave(hello);
    room.zombies.damage([...room.zombies.zombies.keys()][0]!, 999, room.tick, hello.playerId);
    room.combat.hurt(hello.playerId, 999, room.tick);
    await waitFor(() => room.zombies.waves.phase === 'over');
    const score = { wave: 1, kills: 1, players: 1, finishedAt: expect.any(Number) };
    expect(await read()).toEqual({ runs: [{ ...score, names: ['Survivor_1'] }] });
    await accounts.delete(player);
    expect(await read()).toEqual({ runs: [{ ...score, names: ['Former player'] }] });
  });

  it('rejects submitted scores, ignores an empty run and finishes only when the last survivor actually leaves', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1', maxRooms: 3, reconnectGraceMs: 10_000 });
    const response = await fetch(server.url + path, { method: 'POST', body: JSON.stringify({ wave: 999 }) });
    expect(response.status).toBe(405);
    expect(response.headers.get('allow')).toBe('GET');
    const empty = enter(server.url, 'zombies-1');
    const first = await startWave(await empty.hello());
    empty.ws.close(CloseCode.Leave, 'menu');
    await waitFor(() => first.players.size === 0);
    expect(await read()).toEqual({ runs: [] });

    const survivor = enter(server.url, 'zombies-2');
    const hello = await survivor.hello();
    const room = await startWave(hello);
    room.zombies.damage([...room.zombies.zombies.keys()][0]!, 999, room.tick, hello.playerId);
    room.glass.breakNear(-17, 3, -198, 30);
    expect(room.glass.count).toBeGreaterThan(0);
    survivor.ws.terminate();
    await survivor.closed;
    expect(await read()).toEqual({ runs: [] });
    const back = enter(server.url, hello.room, hello.resume);
    expect((await back.hello()).resumed).toBe(true);
    expect(room.glass.count).toBeGreaterThan(0);
    back.ws.close(CloseCode.Leave, 'menu');
    await waitFor(() => room.players.size === 0);
    expect(room.glass.count).toBe(0);
    expect(room.zombies.waves.phase).toBe('idle');
    expect(await read()).toEqual({ runs: [{ wave: 1, kills: 1, players: 1, names: ['Guest'], finishedAt: expect.any(Number) }] });
  });

  it('forgets the first squad when everyone leaves during the countdown and the next squad reuses its room', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1' });
    const a = enter(server.url, 'zombies-1');
    const first = await a.hello();
    const b = enter(server.url, first.room);
    const second = await b.hello();
    const room = server.rooms.slots.get(first.room)!.room;
    await waitFor(() => room.zombies.isPlaying(second.playerId));
    expect(room.zombies.waves.phase).toBe('countdown');
    a.ws.close(CloseCode.Leave);
    b.ws.close(CloseCode.Leave);
    await waitFor(() => room.players.size === 0);
    expect(await read()).toEqual({ runs: [] });

    const next = enter(server.url, first.room);
    const solo = await next.hello();
    await startWave(solo);
    room.zombies.damage([...room.zombies.zombies.keys()][0]!, 999, room.tick, solo.playerId);
    room.combat.hurt(solo.playerId, 999, room.tick);
    await waitFor(() => room.zombies.waves.phase === 'over');
    expect(await read()).toEqual({ runs: [{ wave: 1, kills: 1, players: 1, names: ['Guest'], finishedAt: expect.any(Number) }] });
  });
});

describe('room chat', () => {
  type Client = ReturnType<typeof enter>;
  const lines = (client: Client) => client.messages.filter(m => m.type === MessageType.Chat);
  const say = (c: Client, text: string, team = false, name = '') =>
    c.ws.send(encode({ type: MessageType.Chat, team, name, text }));

  it('keeps eliminated survivors in both channels and excludes other rooms and spoofed names', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1', maxRooms: 3 });
    const a = enter(server.url, '', '', PROTOCOL_VERSION, 'zombies');
    const first = await a.hello();
    const b = enter(server.url, first.room), outside = enter(server.url);
    const second = await b.hello();
    await outside.hello();
    const room = server.rooms.slots.get(first.room)!.room;
    await waitFor(() => room.zombies.isPlaying(second.playerId));
    room.combat.hurt(second.playerId, 999, room.tick);
    await waitFor(() => !room.zombies.isPlaying(second.playerId));
    say(b, 'fake', false, first.name);
    say(b, '  still\nhere ');
    await waitFor(() => lines(a).length > 0);
    say(a, 'hi', true);
    await waitFor(() => lines(b).length >= 2);
    expect(lines(a)).toMatchObject([{ name: second.name, text: 'still here', team: false }, { name: first.name, text: 'hi', team: true }]);
    expect(lines(b)).toEqual(lines(a));
    expect(lines(outside)).toEqual([]);
  });

  it('never broadcasts team messages from someone without a team', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1' });
    const a = enter(server.url), b = enter(server.url);
    await Promise.all([a.hello(), b.hello()]);
    say(a, 'private', true);
    say(a, 'public');
    await waitFor(() => lines(b).length > 0);
    expect(lines(b)).toMatchObject([{ text: 'public' }]);
    expect(lines(a)[0]).toMatchObject({ name: '', team: true });
  });
});

describe('room voice on the game socket', () => {
  type Client = ReturnType<typeof enter>;
  const voices = (client: Client) => client.messages.filter((m): m is VoiceMessage => m.type === MessageType.Voice);
  const send = (client: Client, kind: VoiceMessage['kind'], peer = 0, data = '') =>
    client.ws.send(encode({ type: MessageType.Voice, kind, peer, data }));

  async function pair() {
    server = await startGameServer({ port: 0, host: '127.0.0.1', maxRooms: 3 });
    const a = enter(server.url, '', '', PROTOCOL_VERSION, 'zombies');
    const first = await a.hello();
    const b = enter(server.url, first.room);
    const second = await b.hello();
    const room = server.rooms.slots.get(first.room)!.room;
    await waitFor(() => room.zombies.isPlaying(first.playerId) && room.zombies.isPlaying(second.playerId));
    send(a, 'join');
    send(b, 'join');
    await waitFor(() => voices(a).length > 0 && voices(b).length > 0);
    expect(voices(a)).toMatchObject([{ kind: 'joined', peer: first.playerId }]);
    expect(voices(b)).toMatchObject([{ kind: 'joined', peer: second.playerId }]);
    return { a, b, first, second, room, url: server.url };
  }

  it('connects Free Roam guests including players starting at the military base', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1' });
    const a = enter(server.url);
    const first = await a.hello();
    const b = enter(server.url, '', '', PROTOCOL_VERSION, 'military');
    const second = await b.hello();
    expect(second).toMatchObject({ room: first.room, mode: 'free' });
    for (const client of [a, b]) {
      send(client, 'join');
      send(client, 'ready');
    }
    await waitFor(() => voices(a).some((m) => m.kind === 'peer'));
    send(a, 'offer', second.playerId, 'description');
    await waitFor(() => voices(b).some((m) => m.kind === 'offer'));
    expect(voices(b)).toMatchObject([
      { kind: 'joined', peer: second.playerId },
      { kind: 'peer', peer: first.playerId },
      { kind: 'offer', peer: first.playerId, data: 'description' },
    ]);
  });

  it('isolates rooms and keeps ready peers connected through elimination', async () => {
    const { a, b, first, second, room, url } = await pair();
    const outsider = enter(url);
    const free = await outsider.hello();
    send(outsider, 'join');
    send(outsider, 'ready');
    send(outsider, 'ice', second.playerId, 'wrong room');
    await waitFor(() => voices(outsider).length > 0);
    expect(voices(outsider)).toMatchObject([{ kind: 'joined', peer: free.playerId }]);
    // An opted-in survivor in another room can even have the same numeric ID.
    const other = enter(url, 'zombies-2');
    const guest = await other.hello();
    const otherRoom = server!.rooms.slots.get(guest.room)!.room;
    await waitFor(() => otherRoom.zombies.isPlaying(guest.playerId));
    send(other, 'join');
    send(other, 'ready');
    await waitFor(() => voices(other).length > 0);
    send(a, 'ready');
    send(a, 'offer', second.playerId, 'before consent');
    send(a, 'join'); // The reply guarantees that the early signal has been processed.
    await waitFor(() => voices(a).length === 2);
    send(b, 'ready');
    await waitFor(() => voices(a).some((m) => m.kind === 'peer'));
    send(other, 'offer', second.playerId, 'different survival room');
    send(a, 'ready');
    send(a, 'peer', second.playerId);
    send(a, 'leave', second.playerId);
    send(a, 'offer', first.playerId, 'self');
    send(a, 'offer', second.playerId, 'description');
    await waitFor(() => voices(b).some((m) => m.kind === 'offer' && m.data === 'description'));
    expect(voices(b).slice(1)).toMatchObject([{ kind: 'peer', peer: first.playerId }, { kind: 'offer', peer: first.playerId, data: 'description' }]);
    send(b, 'answer', first.playerId, 'answer');
    send(b, 'ice', first.playerId, 'candidate');
    await waitFor(() => voices(a).some((m) => m.kind === 'ice'));
    expect(voices(a).slice(2)).toMatchObject([
      { kind: 'peer', peer: second.playerId },
      { kind: 'answer', peer: second.playerId, data: 'answer' },
      { kind: 'ice', peer: second.playerId, data: 'candidate' },
    ]);
    room.combat.hurt(second.playerId, 999, room.tick);
    await waitFor(() => room.zombies.awaitingNextRun(second.playerId));
    send(a, 'ice', second.playerId, 'to spectator');
    send(b, 'ice', first.playerId, 'from spectator');
    await waitFor(() => voices(a).at(-1)?.data === 'from spectator' && voices(b).at(-1)?.data === 'to spectator');
    expect(voices(a).some(m => m.kind === 'leave')).toBe(false);
    expect(voices(b).some(m => m.kind === 'unavailable')).toBe(false);

    // A spectator can explicitly opt out and back in without waiting for a new run.
    send(b, 'leave');
    await waitFor(() => voices(a).at(-1)?.kind === 'leave');
    expect(voices(a).at(-1)?.peer).toBe(second.playerId);
    send(b, 'join');
    send(b, 'ready');
    await waitFor(() => voices(a).at(-1)?.kind === 'peer' && voices(b).at(-1)?.kind === 'peer');
    expect(voices(b).slice(-2)).toMatchObject([{ kind: 'joined', peer: second.playerId }, { kind: 'peer', peer: first.playerId }]);
    expect(voices(outsider)).toHaveLength(1);
    expect(voices(other)).toMatchObject([{ kind: 'joined', peer: guest.playerId }]);
  });

  it('forgets consent on takeover and announces dropped sockets before reconnect grace expires', async () => {
    const { a, b, first, second, room, url } = await pair();
    send(a, 'ready');
    send(b, 'ready');
    await waitFor(() => voices(a).some((m) => m.kind === 'peer'));
    const back = enter(url, first.room, first.resume);
    expect(await back.hello()).toMatchObject({ resumed: true, playerId: first.playerId });
    await waitFor(() => voices(b).at(-1)?.kind === 'leave');
    send(back, 'ready');
    send(back, 'offer', second.playerId, 'stale');
    send(back, 'join');
    send(back, 'ready');
    await waitFor(() => voices(b).length >= 4);
    expect(voices(b).slice(1).map((m) => m.kind)).toEqual(['peer', 'leave', 'peer']);
    back.ws.terminate();
    await waitFor(() => voices(b).at(-1)?.kind === 'leave');
    expect(room.players.has(first.playerId)).toBe(true);
  });

  it('limits a burst of signaling without interrupting game traffic or blocking leave', async () => {
    const { a, b, second } = await pair();
    send(a, 'ready');
    send(b, 'ready');
    await waitFor(() => voices(a).some((m) => m.kind === 'peer'));
    for (let i = 0; i < 160; i++) send(a, 'ice', second.playerId, 'candidate');
    send(a, 'leave');
    await waitFor(() => voices(b).at(-1)?.kind === 'leave');
    const count = voices(b).filter((m) => m.kind === 'ice').length;
    expect(count).toBeGreaterThan(0);
    expect(count).toBeLessThan(160);
    const before = a.messages.length;
    await waitFor(() => a.messages.slice(before).some((m) => m.type === MessageType.Snapshot));
    const replies = voices(a).length;
    for (let i = 0; i < 8; i++) send(a, 'join');
    await waitFor(() => voices(a).length === replies + 8);
    expect(voices(a).at(-1)).toMatchObject({ kind: 'unavailable', peer: 0 });
  });
});
