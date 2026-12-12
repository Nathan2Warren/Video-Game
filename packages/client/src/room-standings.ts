import type { GameMode, HelloMessage, PlayerSnapshot, RosterRow, ZombieStateMessage } from '@game/shared';

type Health = Pick<PlayerSnapshot, 'id' | 'health'>;
const MODES: Record<GameMode, string> = { free: 'Free roam', military: 'Military', zombies: 'Zombie Survival' };

export function rankPlayers(players: readonly RosterRow[], health: readonly Health[], local: number, mode: GameMode) {
  const hp = new Map(health.map((p) => [p.id, p.health]));
  return players.map((p) => ({
    ...p, self: p.id === local,
    // After respawning outside a survival run, a spectator can have full world HP while still out.
    hp: mode === 'zombies' && !p.survivor ? 0 : hp.get(p.id),
    difference: p.kills - p.deaths, ratio: (p.kills / Math.max(1, p.deaths)).toFixed(2),
  })).sort((a, b) => b.kills - a.kills || a.deaths - b.deaths || a.id - b.id);
}

const CSS = `
.room-standings:not([hidden]){position:fixed;inset:0;display:grid;place-items:center;z-index:32;background:#050a116e;color:#f5f9fa;font:15px system-ui,sans-serif}
.room-standings.held{pointer-events:none}
.room-standings.held button{display:none}
.room-standings section{width:min(680px,94vw);max-height:88dvh;display:flex;flex-direction:column;background:#10191ff5;border-radius:18px;overflow:hidden;box-shadow:0 16px 60px #0007;border:1px solid #ffffff24}
.room-standings header{padding:16px;display:flex;align-items:center;gap:10px}
.room-standings h2{font-size:18px;flex:1;margin:0;overflow-wrap:anywhere}
.room-standings button{height:44px;min-width:44px;border:none;color:inherit;background:#ffffff19;border-radius:10px;font:600 14px system-ui;padding:0 12px;touch-action:manipulation}
.room-standings button[aria-pressed=true]{background:#006354;color:#defff8}
.room-standings button:last-child{background:#ffd27a;color:#15181b}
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
.room-standings .low{color:#ff9987}
.room-standings .compact{width:min(410px,94vw)}
.room-standings .compact :is(td,th){padding:6px 9px}
@media(max-width:580px){.room-standings{font-size:12px}.room-standings header{padding:10px;gap:5px}.room-standings h2{font-size:15px}.room-standings :is(td,th){padding:9px 5px}.room-standings button{padding:0 9px}}
`;

/** Hold to glance without leaving movement, or open from the menu to scroll on touch. */
export class RoomStandings {
  private readonly root = document.createElement('div');
  private readonly style = document.createElement('style');
  private readonly summary: HTMLElement;
  private readonly list: HTMLElement;
  private readonly compact: HTMLButtonElement;
  private room: Pick<HelloMessage, 'playerId' | 'mode' | 'roomName'> | null = null;
  private health: readonly Health[] = [];
  private players: readonly RosterRow[] = [];
  private wave = '';
  private previous = '';

  constructor() {
    this.style.textContent = CSS;
    this.root.hidden = true;
    this.root.className = 'room-standings';
    this.root.innerHTML = `<section role="dialog" aria-label="Room standings">
      <header><h2>Room standings</h2><button type="button" aria-pressed="false">Compact</button><button type="button">Done</button></header>
      <p></p><div class="list" tabindex="0"></div></section>`;
    this.list = this.root.querySelector('.list')!;
    this.summary = this.root.querySelector('p')!;
    this.compact = this.root.querySelector('button')!;
    this.compact.onclick = () => {
      this.setCompact(this.compact.getAttribute('aria-pressed') !== 'true');
      this.render();
    };
    this.root.querySelector<HTMLButtonElement>('button:last-child')!.onclick = this.close;
    this.root.onpointerdown = (e) => { if (e.target === this.root) this.close(); };
    document.head.append(this.style);
    document.body.append(this.root);
    window.addEventListener('keydown', this.keyDown, true);
    window.addEventListener('keyup', this.keyUp, true);
    window.addEventListener('blur', this.close);
    window.addEventListener('wheel', this.scroll, { capture: true, passive: false });
  }

  joined(room: HelloMessage): void {
    this.reset();
    this.room = room;
  }

  roster(players: readonly RosterRow[]): void {
    this.players = players;
    this.render();
  }

  snapshot(health: readonly Health[]): void {
    this.health = health;
    this.render();
  }

  survival(s: ZombieStateMessage): void {
    this.wave = s.phase === 'idle' ? 'Waiting' : `Wave ${s.wave} · ${s.kills} defeated`;
    this.render();
  }

  private setCompact(on: boolean): void {
    this.root.querySelector('section')!.classList.toggle('compact', on);
    this.compact.setAttribute('aria-pressed', String(on));
  }

  open(held = false, compact = false): void {
    if (!this.room || !this.root.hidden) return;
    if (held) this.setCompact(compact);
    this.root.classList.toggle('held', held);
    this.root.hidden = false;
    this.render();
    this.list.scrollTop = this.list.scrollLeft = 0;
    if (!held) this.compact.focus({ preventScroll: true });
  }

  private render(): void {
    if (this.root.hidden || !this.room) return;
    const { mode, roomName, playerId } = this.room;
    const rows = rankPlayers(this.players, this.health, playerId, mode);
    const compact = this.compact.getAttribute('aria-pressed') === 'true';
    const key = JSON.stringify([rows, compact, this.wave]);
    if (key === this.previous) return;
    this.previous = key;
    const coop = mode === 'zombies';
    const alive = rows.filter((r) => (r.hp ?? 0) > 0).length;
    this.summary.textContent = [roomName, MODES[mode], this.wave, `${alive}/${rows.length} alive`].filter(Boolean).join(' · ');
    const table = document.createElement('table');
    table.setAttribute('aria-label', 'Room standings');
    const head = table.createTHead().insertRow();
    const stats = compact ? [] : coop ? ['Points', 'Status'] : ['Deaths', '+/−', 'K/D'];
    for (const label of ['#', 'Player', 'HP', 'Kills', ...stats]) {
      const th = document.createElement('th');
      th.textContent = label;
      th.scope = 'col';
      head.append(th);
    }
    const body = table.createTBody();
    for (const [index, p] of rows.entries()) {
      const row = body.insertRow();
      if (p.self) row.classList.add('self');
      row.insertCell().textContent = String(index + 1);
      const name = document.createElement('th');
      name.textContent = p.name || `Player ${p.id}`;
      name.scope = 'row';
      name.title = name.textContent;
      row.append(name);
      const hp = row.insertCell();
      hp.textContent = p.hp === undefined ? '–' : p.hp === 0 ? 'Out' : String(Math.round(p.hp));
      if (p.hp !== undefined && p.hp < 30) hp.className = 'low';
      row.insertCell().textContent = String(p.kills);
      if (compact) continue;
      if (coop) {
        row.insertCell().textContent = p.points.toLocaleString('en-US');
        row.insertCell().textContent = p.survivor ? 'Playing' : 'Waiting';
      } else {
        row.insertCell().textContent = String(p.deaths);
        row.insertCell().textContent = (p.difference > 0 ? '+' : '') + p.difference;
        row.insertCell().textContent = p.ratio;
      }
    }
    this.list.replaceChildren(table);
  }

  private keyDown = (e: KeyboardEvent): void => {
    if (e.code === 'Escape' && !this.root.hidden) {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.close();
    }
    if (e.code !== 'F2' || e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.defaultPrevented) return;
    if (e.target instanceof HTMLElement && (e.target.isContentEditable || e.target.matches('textarea,input,select'))) return;
    e.preventDefault();
    e.stopPropagation();
    this.open(true, e.shiftKey);
  };
  private keyUp = (e: KeyboardEvent): void => {
    if (e.code === 'F2' && this.root.classList.contains('held')) this.close();
  };
  private scroll = (e: WheelEvent): void => {
    if (this.root.hidden || !this.root.classList.contains('held')) return;
    e.preventDefault();
    e.stopPropagation();
    this.list.scrollTop += e.deltaY;
  };
  private close = (): void => { this.root.hidden = true; };

  reset(): void {
    this.close();
    this.room = null;
    this.players = [];
    this.health = [];
    this.previous = this.wave = '';
    this.list.replaceChildren();
  }

  dispose(): void {
    window.removeEventListener('keydown', this.keyDown, true);
    window.removeEventListener('keyup', this.keyUp, true);
    window.removeEventListener('blur', this.close);
    window.removeEventListener('wheel', this.scroll, true);
    this.root.remove();
    this.style.remove();
  }
}
