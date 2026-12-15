import type { PlayerSnapshot, RosterRow, ZombieStateMessage } from '@game/shared';

type Peer = Pick<PlayerSnapshot, 'id' | 'health'>;

/** Keep a stable target across scoreboard updates. A disconnected player's body may still be in the world. */
export function watchTarget<T extends Peer>(peers: readonly T[], roster: ReadonlyMap<number, string>, current: number, step: number): T | undefined {
  const live = peers.filter(p => p.health > 0 && roster.has(p.id));
  const index = live.findIndex(p => p.id === current);
  if (index < 0) return live[0];
  return live[(index + step + live.length) % live.length];
}

export class ZombieSpectator {
  private names = new Map<number, string>();
  private button = document.createElement('button');
  private step = 0;
  current = 0;

  constructor(private readonly touch: boolean) {
    const b = this.button;
    b.type = 'button';
    b.hidden = true;
    b.style.cssText = 'position:fixed;z-index:26;bottom:calc(6px + env(safe-area-inset-bottom));left:50%;transform:translateX(-50%);max-width:85vw;min-height:44px;padding:9px 16px;border-radius:12px;border:1px solid #6ae0cf99;color:#cbfff5;background:#08201ef2;font:600 14px system-ui;cursor:pointer;touch-action:manipulation';
    b.onclick = () => { this.step = 1; };
    document.body.append(b);
    window.addEventListener('keydown', this.key);
  }

  roster(rows: readonly RosterRow[]): void {
    this.names.clear();
    for (const row of rows) if (row.survivor) this.names.set(row.id, row.name || 'Player ' + row.id);
    if (!this.names.size) this.hide();
  }

  private key = (event: KeyboardEvent): void => {
    if (this.button.hidden || event.repeat || event.altKey || event.metaKey || event.ctrlKey) return;
    if (event.code === 'ArrowLeft') this.step = -1;
    if (event.code === 'ArrowRight') this.step = 1;
  };

  private hide(): undefined {
    this.current = this.step = 0;
    this.button.hidden = true;
  }

  frame(state: ZombieStateMessage | null, incapacitated: boolean, peers: readonly PlayerSnapshot[]): PlayerSnapshot | undefined {
    if (!incapacitated || !state || state.joined || state.phase === 'over' || state.phase === 'idle') return this.hide();
    const p = watchTarget(peers, this.names, this.current, this.step);
    if (!p) return this.hide();
    this.step = 0;
    this.current = p.id;
    const more = peers.some(q => q.id !== p.id && q.health > 0 && this.names.has(q.id));
    const hint = !more ? '' : this.touch ? ' · Tap for next' : ' · ← → Switch';
    const label = 'Watching ' + this.names.get(p.id) + hint;
    if (this.button.textContent !== label) this.button.textContent = label;
    this.button.hidden = false;
    return p;
  }

  dispose(): void {
    this.button.remove();
    window.removeEventListener('keydown', this.key);
  }
}
