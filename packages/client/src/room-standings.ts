import type { GameMode, HelloMessage, PlayerSnapshot, RosterRow, ZombieStateMessage } from '@game/shared';
import { LADDER, STAGE_NAMES, type GunGameMessage } from '@game/shared';
import { compareGunRows } from './gun-game-view';
import { ZombieLeaderboard } from './zombie-leaderboard';

type Health = Pick<PlayerSnapshot, 'id' | 'health'>;
const MODES: Record<GameMode, string> = { gungame: 'Gun Game', free: 'Free roam', night: 'Free Roam: Night', military: 'Military', zombies: 'Zombie Survival', crossing: 'Last Crossing' };

export function rankPlayers(players: readonly RosterRow[], health: readonly Health[], local: number, mode: GameMode) {
  const hp = new Map(health.map((p) => [p.id, p.health]));
  return players.map((p) => ({
    ...p, self: p.id === local,
    // After respawning outside a survival run, a spectator can have full world HP while still out.
    hp: (mode === 'zombies' || mode === 'crossing') && !p.survivor ? 0 : hp.get(p.id),
    difference: p.kills - p.deaths, ratio: (p.kills / Math.max(1, p.deaths)).toFixed(2),
  })).sort((a, b) => b.kills - a.kills || a.deaths - b.deaths || a.id - b.id);
}

const pingText = (p: RosterRow): string => p.pingMs === undefined ? '–' : String(p.pingMs);

const CSS = `
.room-standings:not([hidden]){position:fixed;inset:0;display:grid;place-items:center;z-index:32;background:#050a116e;color:#f5f9fa;font:15px system-ui,sans-serif}
.room-standings section{width:min(740px,94vw);max-height:88dvh;display:flex;flex-direction:column;background:#10191ff5;border-radius:18px;overflow:hidden;box-shadow:0 16px 60px #0007;border:1px solid #ffffff24}
.room-standings header{padding:16px;display:flex;align-items:center;gap:10px}
.room-standings h2{font-size:18px;flex:1;margin:0;overflow-wrap:anywhere}
.room-standings button{height:44px;min-width:44px;border:none;color:inherit;background:#ffffff19;border-radius:10px;font:600 14px system-ui;padding:0 12px;touch-action:manipulation}
.room-standings header button{background:#ffd27a;color:#15181b;cursor:pointer}
.room-standings .all-time{background:#b8f5c9}
.room-standings td button{width:82px;cursor:pointer;font-size:13px}
.room-standings button:focus-visible{outline:2px solid #ffd27a;outline-offset:2px}
.room-standings td button[aria-pressed=true]{background:#50302b;color:#ffd7c5}
.room-standings p{margin:0;padding:0 16px 12px;font-size:13px;color:#a6ccdf}
.room-standings .list{overflow:auto;overscroll-behavior:contain;touch-action:pan-x pan-y}
.room-standings table{width:100%;border-collapse:collapse;text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.room-standings th,.room-standings td{padding:10px 12px;border-top:1px solid #ffffff12}
.room-standings thead th{position:sticky;top:0;font-size:12px;background:#24323c;color:#dae7ef}
.room-standings th:nth-child(2){width:100%;text-align:left}
.room-standings tbody th{font-weight:600;max-width:34vw;overflow:hidden;text-overflow:ellipsis}
.room-standings .self{background:#ffc45720;color:#ffd27a}
.room-standings .self th:after{content:' • You';font-size:11px}
.room-standings td:first-child{opacity:.72}
.room-standings .ping{min-width:5ch;font-variant-numeric:tabular-nums}
.room-standings .low{color:#ff9987}
@media(max-width:675px){.room-standings{font-size:12px}.room-standings header{padding:10px;gap:5px}.room-standings h2{font-size:15px}.room-standings :is(td,th){padding:9px 5px}.room-standings button{padding:0 9px}}
`;

/** Hold Tab to check scores, or open the board from Settings for persistent access. */
export class RoomStandings {
  private readonly root = document.createElement('div');
  private readonly style = document.createElement('style');
  private readonly summary: HTMLElement;
  private readonly list: HTMLElement;
  private readonly done: HTMLButtonElement;
  private readonly records = new ZombieLeaderboard();
  private readonly allTime: HTMLButtonElement;
  private room: Pick<HelloMessage, 'playerId' | 'mode' | 'roomName'> | null = null;
  private health: readonly Health[] = [];
  private players: readonly RosterRow[] = [];
  private match: GunGameMessage | null = null;
  private wave = '';
  private previous = '';
  private held = false;
  private restorePointer = false;

  constructor(private readonly voice: {
    isPlayerMuted(id: number): boolean;
    setPlayerMuted(id: number, muted: boolean): void;
  }, private readonly game: {
    blocked(): boolean;
    releasePointer(): void;
    grabPointer(): void;
  }) {
    this.style.textContent = CSS;
    this.root.hidden = true;
    this.root.className = 'room-standings';
    this.root.innerHTML = `<section role="dialog" aria-label="Room standings">
      <header><h2>Room standings</h2><button type="button" class="all-time" hidden>All-time</button><button type="button" class="done">Done</button></header>
      <p></p><div class="list" tabindex="0"></div></section>`;
    this.list = this.root.querySelector('.list')!;
    this.summary = this.root.querySelector('p')!;
    this.allTime = this.root.querySelector('.all-time')!;
    this.allTime.onclick = () => this.records.show();
    this.done = this.root.querySelector('.done')!;
    this.done.onclick = this.close;
    this.root.onpointerdown = (e) => { if (e.target === this.root) this.close(); };
    document.head.append(this.style);
    document.body.append(this.root);
    window.addEventListener('keydown', this.keyDown, true);
    window.addEventListener('keyup', this.keyUp, true);
    window.addEventListener('blur', this.close);
    document.addEventListener('visibilitychange', this.visibility);
  }

  joined(room: HelloMessage): void {
    this.reset();
    this.room = room;
    this.allTime.hidden = room.mode !== 'zombies';
  }

  roster(players: readonly RosterRow[]): void {
    this.players = players;
    this.render(true);
  }

  snapshot(health: readonly Health[]): void {
    this.health = health;
    this.render();
  }

  gunGame(m: GunGameMessage): void {
    this.match = m;
    this.previous = '';
    this.render();
  }

  survival(s: ZombieStateMessage): void {
    this.wave = s.phase === 'idle' ? 'Waiting' : `Wave ${s.wave} · ${s.kills} defeated`;
    this.render();
  }

  get interactive(): boolean {
    return !this.root.hidden;
  }

  open(held = false): void {
    if (!this.room || !this.root.hidden) return;
    this.held = held;
    this.restorePointer = held && !!document.pointerLockElement;
    this.root.hidden = false;
    this.render(true);
    this.list.scrollTop = this.list.scrollLeft = 0;
    if (this.restorePointer) this.game.releasePointer();
    this.done.focus({ preventScroll: true });
  }

  private render(refreshPing = false): void {
    if (this.root.hidden || !this.room) return;
    const { mode, roomName, playerId } = this.room;
    const match = this.match?.rows.slice().sort(compareGunRows);
    const rows = rankPlayers(this.players, this.health, playerId, mode);
    if (match) {
      const current = new Map(rows.map(p => [p.id, p]));
      rows.length = 0;
      for (const p of match) rows.push({ ...current.get(p.id), id: p.id, self: p.id === playerId, name: p.name,
        kills: p.kills, deaths: p.deaths, points: p.stage, survivor: false, hp: current.get(p.id)?.hp, ratio: '', difference: 0 });
    }
    // Ping updates should not replace the table or interrupt a click on a player control.
    const key = JSON.stringify([rows.map((p) => [p.id, p.name, p.hp, p.kills, p.deaths, p.points, p.survivor]), this.wave]);
    if (key === this.previous) {
      if (refreshPing) this.list.querySelectorAll('.ping').forEach((cell, i) => {
        const value = pingText(rows[i]!);
        if (cell.textContent !== value) cell.textContent = value;
      });
      return;
    }
    this.previous = key;
    const coop = (mode === 'zombies' || mode === 'crossing');
    const alive = rows.filter((r) => (r.hp ?? 0) > 0).length;
    this.summary.textContent = [roomName, MODES[mode], this.wave, `${alive}/${rows.length} alive`].filter(Boolean).join(' · ');
    const table = document.createElement('table');
    table.setAttribute('aria-label', 'Room standings');
    const head = table.createTHead().insertRow();
    const stats = match ? ['Deaths', 'Stage', 'Item'] : coop ? ['Points', 'Status'] : ['Deaths', '+/−', 'K/D'];
    for (const label of ['#', 'Player', 'Voice', 'HP', 'Kills', ...stats, 'Ping (ms)']) {
      const th = document.createElement('th');
      th.textContent = label;
      th.scope = 'col';
      head.append(th);
    }
    const body = table.createTBody();
    for (const [index, p] of rows.entries()) {
      const row = body.insertRow();
      if (p.self) row.classList.add('self');
      const runner = match?.[index];
      const rank = match && runner ? match.findIndex(r => r.stage === runner.stage && r.winner === runner.winner) + 1 : index + 1;
      row.insertCell().textContent = runner?.away ? 'Away' : String(rank);
      const name = document.createElement('th');
      name.textContent = p.name || `Player ${p.id}`;
      name.scope = 'row';
      name.title = name.textContent;
      row.append(name);
      const cell = row.insertCell();
      if (p.self || runner?.away) cell.textContent = '–';
      else {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.mutePlayer = String(p.id);
        const sync = (): void => {
          const muted = this.voice.isPlayerMuted(p.id);
          button.textContent = muted ? 'Unmute' : 'Mute';
          button.setAttribute('aria-label', `${button.textContent} ${name.textContent}`);
          button.setAttribute('aria-pressed', String(muted));
        };
        button.onclick = () => {
          this.voice.setPlayerMuted(p.id, !this.voice.isPlayerMuted(p.id));
          sync();
        };
        sync();
        cell.append(button);
      }
      const hp = row.insertCell();
      hp.textContent = p.hp === undefined ? '–' : p.hp === 0 ? 'Out' : String(Math.round(p.hp));
      if (p.hp !== undefined && p.hp < 30) hp.className = 'low';
      row.insertCell().textContent = String(p.kills);
      if (runner) {
        row.insertCell().textContent = String(runner.deaths);
        row.insertCell().textContent = runner.winner ? 'Won' : runner.stage + '/' + LADDER.length;
        row.insertCell().textContent = STAGE_NAMES[runner.stage - 1]!;
      } else if (coop) {
        row.insertCell().textContent = p.points.toLocaleString('en-US');
        row.insertCell().textContent = p.survivor ? 'Playing' : 'Waiting';
      } else {
        row.insertCell().textContent = String(p.deaths);
        row.insertCell().textContent = (p.difference > 0 ? '+' : '') + p.difference;
        row.insertCell().textContent = p.ratio;
      }
      const ping = row.insertCell();
      ping.className = 'ping';
      ping.textContent = pingText(p);
    }
    const focused = document.activeElement instanceof HTMLElement ? document.activeElement.dataset.mutePlayer : undefined;
    this.list.replaceChildren(table);
    if (focused) this.list.querySelector<HTMLButtonElement>(`[data-mute-player="${focused}"]`)?.focus({ preventScroll: true });
  }

  private keyDown = (e: KeyboardEvent): void => {
    // Keep auto-repeat from moving focus, including inside the records dialog.
    if (this.held && e.code === 'Tab') {
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    if (this.records.open) {
      e.stopImmediatePropagation();
      return;
    }
    if (e.code === 'Escape' && !this.root.hidden) {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.close();
      return;
    }
    if (this.interactive) {
      e.stopImmediatePropagation();
      if (e.code === 'Tab') {
        e.preventDefault();
        const buttons = Array.from(this.root.querySelectorAll<HTMLButtonElement>('button:not([hidden])'));
        const at = buttons.findIndex((b) => b === document.activeElement);
        buttons[(at + (e.shiftKey ? -1 : 1) + buttons.length) % buttons.length]?.focus();
      }
      return;
    }
    if (e.code !== 'Tab' || !this.room || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
    if (e.target instanceof HTMLElement && (e.target.isContentEditable || e.target.matches('textarea,input,select'))) return;
    if (this.game.blocked()) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!e.repeat) this.open(true);
  };

  private keyUp = (e: KeyboardEvent): void => {
    if (!this.held || e.code !== 'Tab') return;
    const restore = this.restorePointer;
    this.close();
    if (restore && document.hasFocus() && !document.hidden) this.game.grabPointer();
  };

  private visibility = (): void => {
    if (document.hidden && this.held) this.close();
  };

  private close = (): void => {
    this.held = this.restorePointer = false;
    this.records.close();
    this.root.hidden = true;
  };

  reset(): void {
    this.close();
    this.room = null;
    this.match = null;
    this.players = [];
    this.health = [];
    this.previous = this.wave = '';
    this.list.replaceChildren();
  }

  dispose(): void {
    this.close();
    window.removeEventListener('keydown', this.keyDown, true);
    window.removeEventListener('keyup', this.keyUp, true);
    window.removeEventListener('blur', this.close);
    document.removeEventListener('visibilitychange', this.visibility);
    this.root.remove();
    this.style.remove();
  }
}
