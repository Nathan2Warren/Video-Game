import { SupplyUpgradeUi } from './supply-upgrade';
import { ALL_SUPPLIES, SUPPLY_BOOST, SUPPLY_HEAL, SUPPLY_SCRAP, SUPPLY_SITES, supplyBonus, bruteWave, shopAt, shopOffer, TICK_HZ, WEAPONS, ZOMBIE_NOTICES, ZOMBIE_SHOP, type ZombieStateMessage } from '@game/shared';
import { keyTag } from './input-hints';
import { fetchZombieRuns } from './zombie-leaderboard';

export interface ZombieHud {
  title: string;
  lines: string[];
}

const seconds = (ticks: number): number => Math.max(0, Math.ceil(ticks / TICK_HZ));
const points = (n: number): string => `${n.toLocaleString('en-US')} points`;

/** A weapon's name for the shop: 'Carbine', 'Sniper rifle', 'RPG'. */
export function gunName(weapon: number): string {
  const name = WEAPONS[weapon]?.name ?? '';
  if (name === 'rpg' || name === 'smg' || name === 'lmg') return name.toUpperCase();
  if (name === 'sniper') return 'Sniper rifle';
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/**
 * What the buy point a player stands at offers them, as a title and a button label (E on a keyboard, a BUY button on
 * touch), or null away from one, in a car or out of the game. Pure, for tests.
 */
export function shopPrompt(state: ZombieStateMessage | null, x: number, z: number, onFoot: boolean, owned: number, inHand: number, touch: boolean): { spot: number; title: string; label: string } | null {
  if (!state || !state.joined || !onFoot || state.phase === 'idle' || state.phase === 'over') return null;
  const spot = shopAt(x, z);
  if (spot < 0) return null;
  const offer = shopOffer(spot, owned, inHand);
  const key = keyTag('E', touch);
  const short = offer && state.points < offer.price ? ` · you have ${state.points.toLocaleString('en-US')}` : '';
  const price = offer ? offer.price.toLocaleString('en-US') : '';
  switch (offer?.what) {
    case 'gun':
      return { spot, title: `${gunName(offer.weapon)} on the wall`, label: `Buy ${gunName(offer.weapon)} · ${price}${short}${key}` };
    case 'ammo':
      return { spot, title: ZOMBIE_SHOP[spot]!.kind === 'ammo' ? 'Ammo crate' : `${gunName(offer.weapon)} on the wall`, label: `Refill ${gunName(offer.weapon)} ammo · ${price}${short}${key}` };
    case 'armor':
      return { spot, title: 'Body armor: soaks zombie bites', label: `Buy armor · ${price}${short}${key}` };
    case 'crate':
      return state.roll.weapon >= 0 ? { spot, title: 'Mystery crate', label: 'Rolling…' } : { spot, title: 'Mystery crate: a random gun', label: `Roll the crate · ${price}${short}${key}` };
    default:
      return { spot, title: 'Ammo crate', label: 'Draw a gun to buy its ammo' };
  }
}

/**
 * What the Zombie Survival overlay says, or null with nothing to say (no game state: not a Zombie Survival room).
 * Everyone in the room plays; a player who went down sits out until the next game. `tick` is the server tick as the
 * client estimates it. Pure, so the wording is unit-tested.
 */
export function zombieHud(state: ZombieStateMessage | null, tick: number): ZombieHud | null {
  if (!state) return null;
  const board = state.board.slice(0, 3).map((r, i) => `${i + 1}. wave ${r.wave}, ${r.kills} kills${r.players > 1 ? `, ${r.players} players` : ''}`);
  const best = board.length ? ['Best games in this room', ...board] : [];
  // Points and kills are the player's own; the room's total is labelled as such, so a player who never fired doesn't
  // read the whole room's kills as theirs (#958).
  const shield = state.squad.shelterUntil > tick ? ` · Shield ${seconds(state.squad.shelterUntil - tick)}s` : '';
  const fund = `Squad · ${state.scrap.toLocaleString('en-US')} scrap${shield}`;
  const mine = `You: ${points(state.points)} · ${state.myKills} ${state.myKills === 1 ? 'kill' : 'kills'} (room ${state.kills})`;
  if (state.phase === 'idle') return { title: 'Zombie Survival', lines: ['The next game is starting', ...best] };
  if (state.phase === 'over') return { title: `Game over: wave ${state.wave}`, lines: [`Room: ${state.kills} kills · you: ${state.myKills}`, ...best] };
  // The remaining count is a saturated byte. Large co-op waves count down exactly once below 255.
  const left = state.left >= 255 ? '255+' : state.left;
  const title = `${bruteWave(state.wave) ? 'Brute wave' : 'Wave'} ${state.wave}: ${left} left`;
  if (!state.joined) return { title, lines: ['You’re down. You’re back in the next game.'] };
  switch (state.phase) {
    case 'countdown':
      return { title: `Zombies in ${seconds(state.nextAt - tick)}`, lines: ['Stay together. Wave 1 is coming.', fund] };
    case 'wave':
      return { title, lines: [mine, fund] };
    case 'breather':
      return { title: `Wave ${state.wave} cleared`, lines: [
        bruteWave(state.wave + 1) ? `Brute in ${seconds(state.nextAt - tick)} · Get out of the orange ring` : `Next wave in ${seconds(state.nextAt - tick)}`,
        mine, fund,
      ] };
    default:
      return null;
  }
}

const arrows = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'];

/** Camera-relative like the minimap. The nearest open building is a suggestion, never a forced waypoint. */
export function supplyGuide(searched: number, x: number, z: number, yaw: number, target?: typeof SUPPLY_SITES[number]) {
  let best = Infinity;
  let next: typeof SUPPLY_SITES[number] | undefined;
  for (let i = 0; i < SUPPLY_SITES.length; i++) {
    if (searched & (1 << i)) continue;
    const site = SUPPLY_SITES[i]!;
    const dx = site.x - x;
    const dz = site.z - z;
    const d = dx * dx + dz * dz;
    if (site === target) { best = d; next = site; break; }
    if (d < best) { best = d; next = site; }
  }
  if (!next) return null;
  const bearing = Math.atan2(next.x - x, z - next.z) + yaw;
  const arrow = arrows[Math.round(bearing * 4 / Math.PI) & 7];
  return { site: next, text: `${arrow} ${next.name} · ${Math.round(Math.sqrt(best))} m` };
}

export function supplyNews(before: ZombieStateMessage | null, after: ZombieStateMessage): string {
  if (!before?.joined || !after.joined || before.squad.runId !== after.squad.runId) return '';
  const gained = supplyBonus(after.squad) - supplyBonus(before.squad);
  if (gained > 0) return 'Squad upgraded · +' + gained + '% shot damage';
  if (before.squad.channel && !after.squad.channel) return 'Upgrade interrupted';
  const restocked = before.squad.searched === ALL_SUPPLIES && after.squad.searched !== ALL_SUPPLIES;
  const found = after.squad.searched & (restocked ? ALL_SUPPLIES : ~before.squad.searched);
  if (!found) return restocked ? 'Buildings restocked' : '';
  const sites = SUPPLY_SITES.filter((_, i) => found & (1 << i));
  const aid = sites.filter((s) => s.kind === 'aid').length;
  const ammo = sites.length - aid;
  const items = [aid && `Heal up to ${SUPPLY_HEAL * aid} HP`, ammo && `Up to ${ammo} spare mag${ammo === 1 ? '' : 's'}`, `+${SUPPLY_SCRAP * sites.length} scrap`];
  return items.filter(Boolean).join(' · ');
}

const CSS = `
.zb{position:fixed;top:calc(env(safe-area-inset-top) + 56px);left:50%;transform:translateX(-50%);z-index:20;pointer-events:none;text-align:center;font:600 13px system-ui,sans-serif;color:#f4efe2;text-shadow:0 1px 2px rgba(0,0,0,.7);background:rgba(20,28,16,.65);border:1px solid rgba(140,200,90,.55);border-radius:10px;padding:6px 12px;display:none;max-width:calc(100vw - 24px)}
@media (max-height:360px){.zb{top:calc(env(safe-area-inset-top) + 50px);display:flex;max-width:90vw;padding:4px 8px}.zb:has(.sq-bar:not([hidden])){display:flex!important;align-items:center;gap:7px}.zb:has(.sq-bar:not([hidden])) b{font-size:13px}.zb:has(.sq-bar:not([hidden])) span{font-size:10px}.zb:has(.sq-bar:not([hidden])) .sq-bar{margin:0}.zb:has(.sq-bar:not([hidden])) button{padding-inline:6px}}
.zb .record{color:#ffd27a;margin-top:4px}
.zb .record:empty{display:none}
.zb b{display:block;font-size:17px;color:#b8e986}
.zb span{display:block;opacity:.9;font-size:12px}
.zb .zb-guide{display:flex;align-items:center;justify-content:center;gap:6px;background:#0d1818c9;border-radius:6px;margin:5px 0 0;padding:4px 7px;white-space:nowrap;font-size:12px;color:#ffcb78;font-variant-numeric:tabular-nums}
.zb .zb-guide[data-kind=aid]{color:#71f5d8}
.zb .zb-guide[hidden],.zb-channel[hidden],.zb-upgrade[hidden]{display:none}
.zb .zb-guide[data-kind=upgrade]{color:#8edaff}
.zb-channel{min-width:165px;margin:4px 0 0;color:#a2e1ff}
.zb-channel progress{display:block;width:100%;height:9px;accent-color:#54c8ff;margin:2px 0}
.zb-upgrade{position:fixed;z-index:28;left:50%;transform:translateX(-50%);bottom:calc(env(safe-area-inset-bottom) + 84px);border:1px solid #60caff;background:#102a3bf0;color:#b6eaff;border-radius:12px;padding:8px 12px;max-width:85vw;width:max-content;min-height:44px;font:700 13px system-ui,sans-serif;touch-action:none;user-select:none;-webkit-touch-callout:none}
.zb-upgrade:active{background:#24536c}
.zb .zb-guide strong{border-left:1px solid #ffffff45;padding-left:6px;color:#f7f7e9;font-size:11px}
.zb .zb-guide span{font-size:inherit}
@media(max-height:480px),(max-width:540px){.zb .zb-guide{font-size:10px;padding:2px 4px;gap:4px;margin-top:2px}.zb .zb-guide strong{font-size:10px}}
.zs{position:fixed;left:50%;bottom:calc(env(safe-area-inset-bottom) + 84px);transform:translateX(-50%);z-index:28;display:none;flex-direction:column;align-items:center;gap:6px;max-width:calc(100vw - 24px);pointer-events:none;font:600 13px system-ui,sans-serif;color:#f4efe2;text-shadow:0 1px 2px rgba(0,0,0,.6)}
.zs div{background:rgba(20,28,16,.74);border:1px solid rgba(140,200,90,.6);border-radius:999px;padding:8px 16px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
.zs button{pointer-events:auto;font:inherit;color:#122008;background:#b8e986;border:0;border-radius:8px;padding:8px 14px;min-height:44px;touch-action:manipulation;cursor:pointer;text-shadow:none}
.zt{position:fixed;left:50%;top:calc(env(safe-area-inset-top) + 226px);transform:translateX(-50%);z-index:20;pointer-events:none;background:rgba(20,28,16,.78);border-radius:10px;padding:6px 12px;font:600 13px system-ui,sans-serif;color:#f4efe2;display:none}
`;

/** The Zombie Survival overlay: wave, zombies left and kills, and the best games between games. Plain DOM, no taps. */
export class ZombieUi {
  private readonly style = document.createElement('style');
  private readonly root = document.createElement('div');
  private readonly summary = document.createElement('div');
  private readonly record = document.createElement('span');
  private recordRequest?: AbortController;
  private readonly shop = document.createElement('div');
  readonly upgrade: SupplyUpgradeUi;
  private readonly guide = document.createElement('div');
  private readonly direction = document.createElement('span');
  private readonly bonus = document.createElement('strong');
  private readonly toast = document.createElement('div');
  private state: ZombieStateMessage | null = null;
  private shown = '';
  private shownShop = '';
  private offer: ReturnType<typeof shopPrompt> = null;
  private lastSeq = -1;
  private toastUntil = 0;

  constructor(
    private readonly send: (spot: number) => void = () => {},
    private readonly touch = false,
    private readonly actions?: HTMLElement,
    sendUpgrade: (site: number) => void = () => {},
  ) {
    this.style.textContent = CSS;
    document.head.appendChild(this.style);
    this.root.className = 'zb';
    this.guide.className = 'zb-guide';
    this.guide.hidden = true;
    this.guide.append(this.direction, this.bonus);
    this.upgrade = new SupplyUpgradeUi(touch, sendUpgrade);
    this.root.append(this.summary, this.guide, this.upgrade.channel);
    if (this.actions) this.root.append(this.actions);
    this.record.className = 'record';
    this.root.append(this.record);
    this.shop.className = 'zs';
    this.toast.className = 'zt';
    document.body.append(this.root, this.shop, this.toast, this.upgrade.prompt);
    window.addEventListener('keydown', this.onKey);
  }

  /** The buy point offer showing, for tests and the debug hook. */
  get prompting(): ReturnType<typeof shopPrompt> {
    return this.offer;
  }

  /** The reply to the last buy on screen, '' when none. */
  get notice(): string {
    return this.toast.style.display === 'block' ? this.toast.textContent ?? '' : '';
  }

  /** Each frame with the local player: where they are, on foot or not, what they carry and hold. */
  shopFrame(x: number, z: number, onFoot: boolean, owned: number, inHand: number): void {
    this.offer = shopPrompt(this.state, x, z, onFoot, owned, inHand, this.touch);
    const o = this.offer;
    const key = o ? `${o.title}|${o.label}` : '';
    if (key !== this.shownShop) {
      this.shownShop = key;
      this.shop.style.display = o ? 'flex' : 'none';
      this.shop.replaceChildren();
      if (o) {
        const title = document.createElement('div');
        // A keyboard player reads the whole offer on one line; touch gets the title and a button.
        title.textContent = this.touch ? o.title : `${o.title}: ${o.label}`;
        this.shop.append(title);
        if (this.touch && o.label !== 'Rolling…') {
          const b = document.createElement('button');
          b.textContent = o.label;
          b.addEventListener('click', () => this.send(o.spot));
          this.shop.append(b);
        }
      }
    }
    if (this.toastUntil && performance.now() > this.toastUntil) {
      this.toastUntil = 0;
      this.toast.style.display = 'none';
    }
  }

  private onKey = (e: KeyboardEvent): void => {
    if (e.repeat || e.code !== 'KeyE' || !this.offer) return;
    this.send(this.offer.spot);
  };

  get latest(): ZombieStateMessage | null {
    return this.state;
  }

  update(state: ZombieStateMessage | null): void {
    // Once on entering the result screen. The room's own scores remain available offline.
    if (state?.phase !== this.state?.phase) {
      this.recordRequest?.abort();
      this.record.textContent = '';
      if (state?.phase === 'over') {
        const { signal } = this.recordRequest = new AbortController();
        void fetchZombieRuns(signal).then(([best]) => {
          if (best && !signal.aborted) this.record.textContent = `All-time best · Wave ${best.wave} · ${best.kills} kills`;
        }).catch(() => {});
      }
    }
    const first = this.lastSeq < 0;
    const news = state ? supplyNews(this.state, state) : '';
    this.state = state;
    if (!state?.joined) this.upgrade.prompt.hidden = true;
    const active = state && state.joined && state.phase !== 'idle' && state.phase !== 'over';
    this.guide.hidden = !active || !!state?.squad.channel;
    if (active) {
      const power = supplyBonus(state.squad);
      const text = power ? `+${power}% damage` : `+${SUPPLY_BOOST}% per upgrade`;
      if (this.bonus.textContent !== text) this.bonus.textContent = text;
    }
    if (news) this.announce(news);
    if (!state || state.noticeSeq === this.lastSeq) return;
    this.lastSeq = state.noticeSeq;
    const text = ZOMBIE_NOTICES[state.notice] ?? '';
    if (first || !text) return;
    this.announce(text);
  }

  private announce(text: string): void {
    this.toast.textContent = text;
    this.toast.style.display = 'block';
    this.toastUntil = performance.now() + 2000;
  }

  /** Spare rounds for a gun, or undefined where reloads are free (no game state, or a gun without reserves). */
  reserve(weapon: number): number | undefined {
    return this.state?.reserve.find((r) => r.weapon === weapon)?.rounds;
  }

  /** Each frame. Rewrites the text only when it changes. */
  frame(tick: number, x: number, z: number, yaw: number, target?: typeof SUPPLY_SITES[number]): void {
    this.upgrade.frame(this.state?.squad.channel, tick);
    if (this.state && !this.guide.hidden) {
      const { searched, upgraded } = this.state.squad;
      const next = supplyGuide(searched & upgraded, x, z, yaw, target);
      const isUpgrade = next && (searched & (1 << SUPPLY_SITES.indexOf(next.site)));
      const text = next ? (isUpgrade ? 'Upgrade ' : next.site.kind === 'aid' ? '✚ Health ' : 'Ⅲ Ammo ') + next.text : 'All clear · Restock next wave';
      if (this.direction.textContent !== text) {
        this.guide.dataset.kind = isUpgrade ? 'upgrade' : next?.site.kind ?? '';
        this.direction.textContent = text;
      }
    }
    const hud = zombieHud(this.state, tick);
    const text = hud ? `${hud.title}\n${hud.lines.join('\n')}` : '';
    if (text === this.shown) return;
    this.shown = text;
    this.root.style.display = hud ? 'block' : 'none';
    this.summary.replaceChildren();
    if (!hud) return;
    const title = document.createElement('b');
    title.textContent = hud.title;
    this.summary.append(title);
    for (const line of hud.lines) {
      const el = document.createElement('span');
      el.textContent = line;
      this.summary.append(el);
    }
  }

  dispose(): void {
    this.recordRequest?.abort();
    window.removeEventListener('keydown', this.onKey);
    this.upgrade.dispose();
    this.root.remove();
    this.shop.remove();
    this.toast.remove();
    this.style.remove();
  }
}
