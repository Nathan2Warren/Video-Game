import { serverOrigin } from './server-origin';

interface Run {
  wave: number;
  kills: number;
  players: number;
  names: string[];
  finishedAt: number;
}

const count = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;

/** The server breaks ties. Keep its order, including repeat appearances by the same squad. */
export function parseZombieRuns(value: unknown): Run[] {
  if (!value || typeof value !== 'object' || !('runs' in value) || !Array.isArray(value.runs)) throw new Error('Missing survival records');
  return (value.runs as unknown[]).slice(0, 10).map((row) => {
    const r = row as Partial<Run> | null;
    if (!r || !count(r.wave) || !count(r.kills) || !count(r.players) || !r.players ||
        !Array.isArray(r.names) || !r.names.every((s) => typeof s === 'string') ||
        !count(r.finishedAt) || !Number.isFinite(new Date(r.finishedAt).getTime())) throw new Error('Invalid survival record');
    return { wave: r.wave, kills: r.kills, players: r.players, finishedAt: r.finishedAt, names: r.names };
  });
}

export async function fetchZombieRuns(signal: AbortSignal): Promise<Run[]> {
  const response = await fetch(`${serverOrigin()}/api/zombies/leaderboard`, {
    cache: 'no-store', signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
  });
  if (!response.ok) throw new Error('Survival records unavailable');
  return parseZombieRuns(await response.json());
}

const CSS = `
.z-records{color:#fff7ea;background:#111c22;border:1px solid #43575b;padding:0;border-radius:14px;width:min(600px,94vw);max-width:none;max-height:88dvh;font:14px/1.35 system-ui,sans-serif;font-variant-numeric:tabular-nums;box-shadow:0 20px 80px #0008}
.z-records[open]{display:flex;flex-direction:column}
.z-records::backdrop{background:#080714c9}
.z-records header{display:flex;align-items:center;justify-content:space-between;gap:12px;background:linear-gradient(110deg,#203d38,#17252c);padding:17px 20px;border-bottom:1px solid #50776c}
.z-records header small,.z-records thead{color:#9cebc0;font:700 11px/1.3 ui-monospace,monospace;letter-spacing:.09em;text-transform:uppercase}
.z-records h2{margin:3px 0 0;font:800 clamp(21px,5vw,28px)/1.1 system-ui,sans-serif;letter-spacing:-.02em}
.z-records button{font:700 14px system-ui,sans-serif;min-height:44px;padding:0 16px;color:#132628;background:#b8f5c9;border:0;border-radius:8px;cursor:pointer;touch-action:manipulation}
.z-records button:hover{background:#ddffe9}
.z-records :focus-visible{outline:2px solid #ffd27a;outline-offset:-3px}
.z-records .runs{overflow:auto;overscroll-behavior:contain;touch-action:pan-y;scrollbar-width:thin;scrollbar-color:#618679 #111c22}
.z-records .runs>p{text-align:center;padding:22px 12px;margin:0;color:#c2d7dd}
.z-records p button{display:block;margin:14px auto 0}
.z-records table{border-collapse:collapse;width:100%;text-align:right;color:inherit;font:inherit}
.z-records thead th{position:sticky;top:0;background:#1a2a30;z-index:1;color:#b1cbc8}
.z-records :is(td,th){padding:10px 12px;border-bottom:1px solid #ffffff10}
.z-records :is(td,th):first-child{text-align:center;padding-left:18px}
.z-records :is(td,th):last-child{padding-right:20px}
.z-records :is(td,th):nth-child(2){text-align:left;width:100%;overflow-wrap:anywhere}
.z-records tbody tr:first-child{background:linear-gradient(90deg,#73582b55,#49412b44);box-shadow:inset 3px 0 #ffd27a}
.z-records tbody td:first-child{font-weight:800;color:#a6b9bf}
.z-records tbody tr:first-child td:first-child,.z-records tbody tr:first-child td:nth-child(3){color:#ffd27a}
.z-records tbody td:nth-child(3){color:#b8f5c9;font-size:19px;font-weight:800}
.z-records tbody small{display:block;color:#adc2c6;font-size:11px;font-weight:500;margin-top:3px}
.z-records summary{cursor:pointer;color:#b8f5c9;touch-action:manipulation}
@media(max-width:480px),(max-height:450px){.z-records header{padding:11px 12px}.z-records :is(th,td){padding:8px 6px}.z-records :is(td,th):first-child{padding-left:10px}.z-records :is(td,th):last-child{padding-right:10px}.z-records tbody th{font-size:13px}.z-records header small,.z-records thead{font-size:10px}}
`;

function standings(runs: Run[]): HTMLTableElement {
  const date = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  const table = document.createElement('table');
  table.innerHTML = '<thead><tr><th>#</th><th>Squad</th><th>Wave</th><th>Kills</th></tr></thead>';
  const body = table.createTBody();
  runs.forEach((run, index) => {
    const row = body.insertRow();
    row.insertCell().textContent = String(index + 1);
    const squad = document.createElement('th');
    squad.scope = 'row';
    row.append(squad);
    const names = run.names.filter((s) => s.trim());
    const label = names.slice(0, 3).join(', ') || 'Guest';
    if (names.length > 3) {
      const more = document.createElement('details');
      const summary = document.createElement('summary');
      summary.textContent = `${label} +${names.length - 3}`;
      more.append(summary, names.slice(3).join(', '));
      squad.append(more);
    } else squad.textContent = label;
    const info = document.createElement('small');
    info.textContent = `${run.players === 1 ? 'Solo' : run.players + ' players'} · ${date.format(run.finishedAt)}`;
    squad.append(info);
    row.insertCell().textContent = String(run.wave);
    row.insertCell().textContent = run.kills.toLocaleString('en-US');
  });
  return table;
}

/** Shared by the lobby and room standings. Native modal focus returns to the opener on close. */
export class ZombieLeaderboard {
  private dialog: HTMLDialogElement | undefined;

  get open(): boolean {
    return !!this.dialog?.open;
  }

  show(): void {
    if (this.open) return;
    const controller = new AbortController();
    const dialog = this.dialog = document.createElement('dialog');
    dialog.className = 'z-records';
    dialog.setAttribute('aria-labelledby', 'z-records-title');
    dialog.innerHTML = `<header><div><small>Zombie Survival · All rooms</small><h2 id="z-records-title">All-time top 10</h2></div>
      <button type="button" autofocus>Close</button></header><div class="runs" aria-live="polite" tabindex="0"></div>`;
    dialog.append(Object.assign(document.createElement('style'), { textContent: CSS }));
    dialog.querySelector('button')!.onclick = () => dialog.close();
    dialog.onclose = () => {
      controller.abort();
      dialog.remove();
      if (this.dialog === dialog) this.dialog = undefined;
    };
    const list = dialog.querySelector<HTMLElement>('.runs')!;
    const load = async () => {
      const status = document.createElement('p');
      status.textContent = 'Loading records…';
      list.replaceChildren(status);
      try {
        const runs = await fetchZombieRuns(controller.signal);
        if (!dialog.open) return;
        if (runs.length) list.replaceChildren(standings(runs));
        else status.textContent = 'No runs yet. Finish a game to set the first record.';
      } catch {
        if (!dialog.open) return;
        status.textContent = 'Couldn’t load the leaderboard.';
        const retry = document.createElement('button');
        retry.textContent = 'Try again';
        retry.onclick = () => void load();
        status.append(retry);
      }
    };
    document.body.append(dialog);
    dialog.showModal();
    void load();
  }

  close(): void {
    this.dialog?.close();
  }
}
