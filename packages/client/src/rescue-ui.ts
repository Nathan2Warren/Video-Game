import { careTone, drawHold, setHoldTone } from './survival-hold';
import { deliveryText } from './drop-flight';
import { buildChoices, buildPrompt } from './fort-choices';
import { gearChoice, gearPrompt, nearbyGear, type GearSelection } from './field-equipment';
import { Vector3, type Camera } from 'three/webgpu';
import {
  mountedSite, carAction, crossingBarricade, fortAction, fortTicks, helping, paneLevel, seatWindow, SHATTERED, streetCar,
  gearAction, ZombieNotice, type GearAction, type GearKind, type VehicleSnapshot, type Barricade, type FortAction,
  BARRICADE_COST, SANDBAG_COST, type Simulation, Buttons, CARE_REACH, isDead, type SquadOrder, DROP_OPEN, DROP_SCRAP, dropSite, RECALL_TICKS, REVIVE_TICKS, TICK_HZ,
  atSupplyFloor, shopAt, supplyAt, type CareAction, type CareOrder, type InputCommand,
  type PlayerSnapshot, type RecallSite, type SimPlayer, type ZombieStateMessage,
} from '@game/shared';
import { holdHint, keyTag, pressHint } from './input-hints';
import type { Ragdolls } from './ragdoll/ragdolls';
import { bearingArrow } from './zombie-ui';

type Peer = Pick<PlayerSnapshot, 'id' | 'x' | 'y' | 'z'>;
type Selection = (GearSelection | { action: 'barricade'; runId: number; bags?: boolean }) & { pressNotice?: number };
type Choice = { action: CareAction | 'site' | 'blocked' | 'barricade'; target: number; generation: number; reason?: string };
type Obstructed = (from: SimPlayer, to: Peer) => boolean;
type Labels = { open: string; revive: string; drag: string; ping: string; next: string; build: Record<Exclude<FortAction, GearAction> | 'close', string> };
const healthy: NonNullable<ZombieStateMessage['care']> = {
  holds: [], patients: [], protectedUntil: 0,
};
const seconds = (end: number, tick: number) => Math.max(0, Math.ceil((end - tick) / TICK_HZ));

const css = `
.care-buttons,.care-tag{position:fixed;left:50%;z-index:26;transform:translateX(-50%)}
.care-hud,.care-buttons,.care-tag{font:700 13px/1.3 system-ui;color:#fff8eb;text-shadow:0 1px 3px #000;pointer-events:none;font-variant-numeric:tabular-nums}
.care-hud{box-sizing:border-box;overflow-wrap:anywhere;padding:5px 11px;border-left:3px solid #f7bd78;background:#171916e8;border-radius:3px 8px 8px 3px;max-width:68vw;width:max-content;text-align:center;white-space:pre-line}
.care-hud:empty,.care-buttons[hidden],.care-tag[hidden]{display:none}
.care-hud.recall{background:linear-gradient(105deg,#41215df5,#1a1533f5);border-color:#dcacff;color:#f8edff}
.care-hud.urgent{background:#491e1df5;border-color:#ff8a76}
.care-buttons{bottom:calc(env(safe-area-inset-bottom) + 82px);display:flex;align-items:center;gap:6px;width:max-content;max-width:70vw}
body:has(.care-buttons:not([hidden])) .harbor-radio{top:auto!important;bottom:calc(env(safe-area-inset-bottom) + 138px)}
body:has(.care-hud:empty):has(.care-buttons:not([hidden])):has(.zb-compact) .harbor-radio{bottom:auto;top:calc(env(safe-area-inset-top) + 94px)!important}
.care-buttons button{border:1px solid #73dbc2;color:#eefffa;border-radius:10px;background:#102b28f5;min-height:46px;min-width:48px;padding:6px 13px;pointer-events:auto;touch-action:none;user-select:none;-webkit-touch-callout:none;white-space:pre-line;font:inherit;cursor:pointer}
.care-buttons button+button{background:#1c262cfa;border-color:#9aafb9}
.care-buttons progress{display:block;width:100%;height:6px;accent-color:#75f5cd;margin:4px 0 0}
.care-buttons.recall button:first-child{border-color:#deb1ff;background:linear-gradient(125deg,#502478fa,#231b44fa);box-shadow:inset 0 0 10px #ad69ff30,0 0 12px #7a42dd70;color:#fff6ff}
.care-buttons.recall button:first-child:before{content:'♥';color:#edbcff;text-shadow:0 0 6px #bb5aff;padding-right:7px}
.care-buttons.recall progress{appearance:none;accent-color:#ecb4ff;border:0;border-radius:5px;background:#130e29;overflow:hidden}
.care-buttons.recall progress::-webkit-progress-bar{background:#130e29}
.care-buttons.recall progress::-webkit-progress-value{background:linear-gradient(90deg,#b373ff,#ffd5fc)}
.care-buttons.recall progress::-moz-progress-bar{background:#ecb4ff}
.care-buttons progress[hidden]{display:none}
.care-tag{z-index:24;top:0;left:0;transform:translate(-50%,-100%);border:1px solid #ffac86;background:#38201df0;padding:3px 8px;border-radius:7px;white-space:nowrap}
.care-tag:after{content:'';position:absolute;top:calc(100% + var(--h) * .85);left:50%;transform:translateX(-50%);height:var(--h);width:calc(var(--h) * 2.3);border:2px solid #ffb687;border-radius:55%;box-shadow:0 1px 4px #290d07,inset 0 0 5px #35120b}
@media(max-height:480px){.care-hud,.care-buttons,.care-tag{font-size:11px}.care-hud{padding:3px 8px}.care-buttons{bottom:54px}.care-buttons button{padding:5px 9px}}
/* On short landscape screens a pickup plus the open panel can reach the reticle. */
@media(max-height:380px) and (min-width:520px){
  body:has(.power-hud:not([hidden])) .zb-stack:has(.zb-toggle[aria-expanded=true]) .care-hud{
    align-self:flex-end;margin-right:calc(50% + 18px);max-width:calc(50% - 26px - env(safe-area-inset-left))
  }
}
`;

/** Spare the HUD when the team is intact. Give priority to the closest unclaimed site. */
export function recallGuide(state: ZombieStateMessage, id: number, p: SimPlayer, yaw: number): string {
  const care = state.care;
  if (!state.joined || !care?.recalls?.length) return '';
  if (care.holds.some(h => h.action === 'recall' && h.player === id)) {
    return state.phase === 'wave' ? '♥ Keep holding through zombie hits' : '♥ Wave cleared · Keep holding to finish';
  }
  if (state.phase !== 'wave') return '';
  let nearest: RecallSite | undefined;
  let distance = Infinity;
  for (const site of care.recalls) {
    if (!site.player || care.holds.some(h => h.action === 'recall' && h.target === site.id)) continue;
    const d = Math.hypot(site.x - p.x, site.y - p.y, site.z - p.z);
    if (d < distance) {
      nearest = site;
      distance = d;
    }
  }
  if (!nearest) return '';
  if (distance <= CARE_REACH) return p.vehicle ? '♥ Exit vehicle to revive' : '♥ Stand still · Zombie hits won’t interrupt';
  return bearingArrow(nearest.x - p.x, nearest.z - p.z, yaw) + ' ♥ Revive point · ' + Math.round(distance) + ' m · This wave only';
}

export function careChoices(state: ZombieStateMessage, id: number, p: SimPlayer, peers: readonly Peer[], panels: readonly Barricade[] = [], obstructed?: Obstructed, sim?: Simulation): Choice[] {
  const c = state.care ?? healthy;
  if (state.phase !== 'wave' && state.phase !== 'breather') return [];
  const me = c.patients.find(a => a.id === id);
  if (me) return [{ action: 'ping', target: 0, generation: me.bleedAt }];
  if (!state.joined || p.vehicle || p.mode || p.down || p.ride || p.jack || p.pilot) return [];
  const choices: Choice[] = [];
  const near = (at: Pick<Peer, 'x' | 'y' | 'z'>) => Math.hypot(p.x - at.x, p.z - at.z, p.y - at.y) <= CARE_REACH;
  let warning: Choice | undefined;
  for (const a of c.patients.slice().sort((a, b) => a.bleedAt - b.bleedAt || a.id - b.id)) {
    const peer = peers.find(b => b.id === a.id);
    if (!peer || Math.hypot(p.x - peer.x, p.z - peer.z, p.y - peer.y) > 3) continue;
    const reason = c.holds.some(h => helping(h.action) && h.target === a.id && h.player !== id) ? 'Already helping' :
      !near(peer) ? 'Move closer · within 1.6 m' :
      crossingBarricade(panels, p, peer.x, peer.y, peer.z, Infinity) || obstructed?.(p, peer) ? 'Path blocked' : '';
    if (reason) {
      warning ??= { action: 'blocked', target: a.id, generation: a.bleedAt, reason };
      continue;
    }
    choices.push({ action: 'revive', target: a.id, generation: a.bleedAt });
  }
  for (const q of choices.slice()) choices.push({ ...q, action: 'drag' });
  // New channels close at wave end. An accepted hold stays selected in sample() until release.
  if (state.phase === 'wave' && c.recalls && !p.airborne) for (const site of c.recalls) {
    if (!site.player || !near(site) || c.holds.some(h => h.action === 'recall' && h.target === site.id)) continue;
    if (crossingBarricade(panels, p, site.x, site.y, site.z, Infinity) || obstructed?.(p, site)) {
      warning ??= { action: 'blocked', target: 0, generation: state.wave, reason: 'Revive point · Path blocked' };
      continue;
    }
    choices.push({ action: 'recall', target: site.id, generation: state.wave });
  }
  if (!choices.length && warning) choices.push(warning);
  const d = state.drop;
  if (d?.landed && !d.opened && near(dropSite(d.site)!)) {
    choices.push({ action: 'open', target: d.site, generation: d.landsAt });
  }
  choices.push(...buildChoices(state, p, panels, sim));
  if (choices.length && (state.fort?.offer || shopAt(p.x, p.z) >= 0 ||
    (atSupplyFloor(p) && supplyAt(p.x, p.z, ~state.squad.searched | state.squad.upgraded) >= 0))) {
    choices.push({ action: 'site', target: 0, generation: 0 });
  }
  if (state.fort?.gear?.length) {
    const gear = nearbyGear(state, p);
    // Leave Use untouched until the player deliberately cycles to the equipment.
    if (!choices.length && gear.length) choices.push({ action: 'site', target: 0, generation: 0 });
    choices.push(...gear);
  }
  return choices;
}

/** One live press. A lost lock, interrupted hold or updated quote always requires release. */
export class RescueUi {
  private readonly style = document.createElement('style');
  readonly status = document.createElement('div');
  private readonly buttons = document.createElement('div');
  private readonly action = document.createElement('button');
  private readonly label = document.createTextNode('');
  private readonly cycle = document.createElement('button');
  private readonly meter = document.createElement('progress');
  private readonly tags = new Map<number, HTMLElement>();
  private readonly point = new Vector3();
  private readonly names = new Map<number, string>();
  private peers: readonly Peer[] = [];
  private choices: Choice[] = [];
  private index = 0;
  private pointer: number | null = null;
  private tap = false;
  private panels: readonly Barricade[] = [];
  private armed: Selection | undefined;
  private clickYaw: number | undefined;
  private autoPlacing = false;
  /** The outline stays at the chosen heading while an installation completes. */
  placementYaw: number | undefined;
  barricadeClear = true;
  onBuild?: (q: SquadOrder) => void;
  private fittingPanel: number | undefined;

  armGear(choice: Selection): void {
    this.release();
    this.armed = { ...choice };
    this.fittingPanel = undefined;
    this.run = choice.runId;
    this.index = 0;
    this.released = false; // A key already down when closing the shop cannot confirm.
  }

  get bags(): boolean { return this.armed?.action === 'barricade' && !!this.armed.bags; }

  get building(): boolean { return this.armed?.action === 'barricade'; }

  get placement(): GearKind | undefined {
    const q = this.armed;
    return q && q.action !== 'barricade' && q.action !== 'detonate' && q.kind !== 'electric' ? q.kind : undefined;
  }

  /** A click can never confirm a detonation, a nearby action or a different selection. */
  placementButton(button: 0 | 2, yaw: number): boolean {
    if (!this.armed || this.armed.action === 'detonate') return false;
    if (button === 2) return this.cancelPlacement();
    if (!this.order && this.clickYaw === undefined && !(this.building && this.armed.pressNotice !== undefined)) {
      this.clickYaw = yaw;
    }
    return true;
  }

  cancelPlacement(): boolean {
    if (!this.armed) return false;
    this.release();
    this.armed = undefined;
    this.fittingPanel = undefined;
    this.released = false;
    this.buttons.hidden = true;
    return true;
  }

  get electricTarget(): number | undefined {
    return this.armed?.action === 'electric' ? this.fittingPanel : undefined;
  }

  get fitting() {
    const q = this.choices[this.index];
    if (!q || !this.sim || !fortAction(q.action) || gearAction(q.action)) return;
    const site = mountedSite(this.sim, q.target);
    return site?.options.some(action => action === q.action) ? site : undefined;
  }

  get preview(): FortAction | undefined {
    const a = this.choices[this.index]?.action;
    return a && fortAction(a) && carAction(a) ? a : undefined;
  }

  setPanels(value: readonly Barricade[]): void { this.panels = value; }
  private order: CareOrder | null = null;
  private renewed = 0;
  private confirmed = false;
  private released = true;
  private notice = 0;
  private run = 0;

  constructor(private readonly touch: boolean, private readonly labels: Labels, private readonly send: (q: CareOrder) => void,
    private readonly obstructed?: Obstructed, private readonly sim?: Simulation) {
    this.style.textContent = css;
    document.head.append(this.style);
    this.status.className = 'care-hud';
    this.buttons.className = 'care-buttons';
    this.buttons.hidden = true;
    this.cycle.textContent = labels.next + keyTag('F7', touch);
    this.cycle.onclick = this.next;
    this.action.append(this.label, this.meter);
    this.buttons.append(this.action, this.cycle);
    this.action.onpointerdown = e => {
      if (this.pointer !== null) return;
      e.preventDefault();
      e.stopPropagation();
      this.pointer = e.pointerId;
      const action = this.choices[this.index]?.action;
      this.tap = action === 'toggle' || action === 'ping' || action === 'barricade';
      this.action.setPointerCapture(e.pointerId);
    };
    this.action.onpointerup = this.action.onpointercancel = this.action.onlostpointercapture = e => {
      if (this.pointer === e.pointerId) this.pointer = null;
    };
    this.action.oncontextmenu = e => e.preventDefault();
    document.body.append(this.buttons);
    window.addEventListener('keydown', this.key);
    window.addEventListener('blur', this.blur);
  }

  roster(rows: readonly { id: number; name: string }[]): void {
    this.names.clear();
    for (const row of rows) this.names.set(row.id, row.name);
  }

  private name(id: number): string { return this.names.get(id) || 'Player ' + id; }

  private key = (e: KeyboardEvent): void => {
    if (e.code !== 'F7' || this.buttons.hidden || e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
    e.preventDefault();
    this.next();
  };

  private next = (): void => {
    if (this.cancelPlacement()) return;
    if (this.choices.length && !this.order) this.index = (this.index + 1) % this.choices.length;
  };

  private blur = (): void => {
    if (!this.cancelPlacement()) this.release();
  };

  private release = (): void => {
    this.clickYaw = this.placementYaw = undefined;
    this.autoPlacing = false;
    this.pointer = null;
    this.tap = false;
    if (this.order && this.order.care !== 'ping' && this.order.care !== 'toggle') this.send({ ...this.order, care: 'release', target: 0, renew: false });
    this.order = null;
  };

  reset(): void {
    this.clickYaw = this.placementYaw = undefined;
    this.autoPlacing = false;
    this.armed = undefined;
    this.order = null;
    this.pointer = null;
    this.tap = false;
    this.choices = [];
    this.peers = [];
    this.index = 0;
    this.buttons.hidden = true;
    this.status.textContent = '';
    for (const tag of this.tags.values()) tag.remove();
    this.tags.clear();
  }

  get focused(): boolean {
    const action = this.choices[this.index]?.action;
    return !!action && action !== 'site';
  }

  /** Network snapshots can renew an acknowledged hold through a slow frame, never begin one. */
  renew(s: ZombieStateMessage | null, id: number, tick: number, key: boolean, busy: boolean): void {
    const q = this.order;
    if (!q || !s || q.runId !== s.squad.runId || tick - this.renewed < TICK_HZ / 2) return;
    if (busy || document.hidden || (!this.autoPlacing && !key && this.pointer === null)) return this.release();
    if (s.care?.holds.some(h => h.player === id && h.action === q.care && h.target === q.target)) {
      this.send({ ...q, renew: true });
      this.renewed = tick;
    }
  }

  sample(s: ZombieStateMessage | null, id: number, p: SimPlayer | undefined | null, tick: number,
    input: InputCommand, key: boolean, busy: boolean): boolean {
    if ((!s || !this.sim) && !this.armed && this.released && !s?.drop && !s?.care && !s?.fort && !this.choices.length && !this.order && !this.panels.length &&
        (!p || p.x < 8 || p.x > 25 || p.z < -264 || p.z > -166)) return false;
    if (s && s.squad.runId !== this.run) {
      this.reset();
      this.run = s.squad.runId;
    }
    const mine = s?.care?.holds.find(h => h.player === id);
    const selected = this.armed;
    let placement: Choice | undefined;
    if (selected && s && p && !busy && !s.care?.patients.some(a => a.id === id)) {
      // Completion may arrive after the player has already let go. Never leave a paid kit armed.
      const replied = selected.pressNotice !== undefined && selected.pressNotice !== s.noticeSeq;
      if (selected.action === 'barricade') {
        if (s.joined && s.phase !== 'idle' && s.phase !== 'over' && !isDead(p) && !p.down &&
            !p.vehicle && !p.ride && !p.mode && !p.pilot && !p.jack && !(replied && s.notice === ZombieNotice.Built)) {
          if (replied) {
            delete selected.pressNotice;
            this.placementYaw = undefined;
          }
          placement = { action: 'barricade', target: 0, generation: 0 };
        }
      } else if (!(replied && (s.notice === ZombieNotice.Deployed || s.notice === ZombieNotice.Detonated))) {
        placement = gearChoice(selected, s, p, this.panels, this.placementYaw ?? this.clickYaw ?? input.yaw);
      }
    }
    if (selected && !placement) this.cancelPlacement();
    const clicked = this.clickYaw;
    this.clickYaw = undefined;
    // Interpolated positions can briefly trail the predicted helper. Once
    // accepted, keep the exact hold until the server releases it or input ends.
    const active = this.order && mine && mine.action === this.order.care && mine.target === this.order.target;
    const choices: Choice[] = !s || !p || busy ? [] : active && this.order
      ? [{ action: mine.action, target: mine.target, generation: this.order.generation }]
      : placement ? [placement] : careChoices(s, id, p, this.peers, this.panels, this.obstructed, this.sim);
    const previous = this.choices[this.index];
    // Walking past equipment must not reset an explicitly selected action.
    this.index = !previous || this.index === 0 ? 0 : Math.max(0, choices.findIndex(q => q.target === previous.target &&
      q.action === previous.action && q.generation === previous.generation));
    this.choices = choices;
    const q = choices[this.index];
    this.fittingPanel = placement?.action === 'electric' && placement.target === q?.target ? placement.target : undefined;
    const instant = q?.action === 'toggle' || q?.action === 'ping' || q?.action === 'barricade';
    if (clicked !== undefined && placement && q === placement && q.action !== 'blocked') {
      input.yaw = clicked;
      this.released = true;
    }
    const pressed = clicked !== undefined || this.autoPlacing;
    const held = pressed || key || this.pointer !== null || (instant && (this.tap || !!(input.buttons & Buttons.Use)));
    this.tap = false;
    if (!held) this.released = true;
    if (this.order && (!held || !q || this.order.care !== q.action || this.order.target !== q.target ||
      this.order.generation !== q.generation)) this.release();
    if (this.buttons.hidden === !!q) this.buttons.hidden = !q;
    // Keep consuming the original press even if a moving vehicle or a lost patient removes every choice.
    if (!this.released) input.buttons &= ~Buttons.Use;
    if (!s || !q) return !this.released;
    this.cycle.hidden = (!this.armed && choices.length < 2) || (held && !this.autoPlacing);
    this.action.hidden = q.action === 'site';
    this.buttons.classList.toggle('recall', q.action === 'recall');
    setHoldTone(this.action, careTone(q.action, q.target, s.fort?.gear));
    const following = choices[(this.index + 1) % choices.length]!;
    const next = (this.armed ? 'Cancel' : gearAction(following.action) ? gearPrompt(following.action, following.target, s).verb :
      fortAction(following.action) && !gearAction(following.action) ? this.labels.build[following.action] :
      (q.action === 'site' && s.fort?.offer ? 'Enter car · ' : '') + this.labels.next) + keyTag('F7', this.touch);
    if (this.cycle.textContent !== next) this.cycle.textContent = next;
    if (q.action === 'site') return !this.released;
    input.buttons &= ~Buttons.Use;
    if (q.action === 'barricade') {
      if (held && this.released && selected && selected.pressNotice === undefined) {
        this.released = false;
        selected.pressNotice = s.noticeSeq;
        this.placementYaw = input.yaw;
        this.onBuild?.({ supply: 'build', repairId: 0, ...(this.bags ? { sandbags: true } : {}), runId: selected.runId, purchases: s.squad.purchases });
      }
      const help = this.touch ? '' : 'Left click · ';
      const cost = this.bags ? SANDBAG_COST : BARRICADE_COST;
      const hint = selected?.pressNotice !== undefined ? 'Placing…' :
        s.scrap < cost ? 'Need more scrap' : this.barricadeClear ? cost + ' scrap' : 'Find clear, level ground';
      const text = help + (this.bags ? 'Place sandbags\n' : 'Place Wooden barricade\n') + hint;
      if (this.label.data !== text) this.label.data = text;
      this.meter.hidden = true;
      return true;
    }
    if (q.action === 'blocked') {
      if (held) this.released = false;
      const text = (q.target ? this.name(q.target) + ' · ' : '') + q.reason + (held ? '\nRelease to retry' : '');
      if (this.label.data !== text) this.label.data = text;
      this.meter.hidden = true;
      return true;
    }
    if (held && this.released) {
      this.released = false;
      this.confirmed = false;
      this.notice = s.noticeSeq;
      if (this.armed) {
        this.armed.pressNotice = s.noticeSeq;
        this.placementYaw = input.yaw;
        this.autoPlacing = clicked !== undefined;
      }
      this.order = { care: q.action, target: q.target, generation: q.generation, renew: false,
        runId: s.squad.runId, purchases: s.squad.purchases };
      this.send(this.order);
      this.renewed = tick;
    }
    if (mine) this.confirmed = true;
    if (this.order && !instant) {
      if (!mine && (this.confirmed || this.notice !== s.noticeSeq)) this.release();
      else if (tick - this.renewed >= TICK_HZ / 2) {
        this.send({ ...this.order, renew: true });
        this.renewed = tick;
      }
    }
    const gear = gearAction(q.action) ? gearPrompt(q.action, q.target, s) : null;
    const build = !gear && fortAction(q.action) ? buildPrompt({ ...q, action: q.action }, s, this.panels) : null;
    const recalled = q.action === 'recall' && s.care?.recalls?.find(site => site.id === q.target)?.player;
    const verb = recalled ? this.labels.revive + ' ' + this.name(recalled) :
      gear ? gear.verb : build && !gearAction(build.verb) ? this.labels.build[build.verb] : q.action === 'ping' ? this.labels.ping : q.action === 'revive' ? this.labels.revive :
      q.action === 'drag' ? this.labels.drag : this.labels.open + ' supply drop';
    const cost = gear ? '\n' + gear.detail : build ? (build.detail ? '\n' + build.detail : '') :
      q.action === 'open' ? ' · Free · +' + DROP_SCRAP + ' scrap (' + s.scrap + ' held)' : '';
    const duration = q.action === 'recall' ? RECALL_TICKS : q.action === 'open' ? DROP_OPEN : fortAction(q.action) ? fortTicks(q.action) : REVIVE_TICKS;
    const hint = this.armed && this.armed.action !== 'detonate' && !this.touch ? 'Left click' :
      instant ? pressHint('use', this.touch, verb) : holdHint('use', this.touch, verb);
    const prompt = hint + (this.touch ? '' : ' · ' + verb) + (helping(q.action) ? ' ' + this.name(q.target) : '') +
      (q.action === 'drag' || instant ? '' : ' · ' + duration / TICK_HZ + 's') + cost;
    const task = q.action === 'revive' ? verb + ' ' + this.name(q.target) : verb;
    const label = mine ? task + (mine.endsAt ? ' · ' + seconds(mine.endsAt, tick) + 's' : ' · Release to stop') + cost :
      held && !this.order ? 'Release to retry' : prompt;
    if (this.label.data !== label) this.label.data = label;
    drawHold(this.meter, task, mine?.action === q.action && mine.target === q.target ? mine.endsAt : undefined, tick, duration);
    return true;
  }

  frame(s: ZombieStateMessage | null, id: number, p: SimPlayer | null | undefined, tick: number, yaw: number,
    peers: readonly Peer[], camera: Camera, bodies: Ragdolls, car?: VehicleSnapshot): void {
    this.peers = peers;
    const c = s?.care ?? healthy;
    if (!p || !s || s.phase === 'over') {
      if (this.status.textContent || this.tags.size || !this.buttons.hidden) this.reset();
      return;
    }
    const lines: string[] = [];
    for (const [who, tag] of this.tags) if (!c.patients.some(a => a.id === who)) {
      tag.remove();
      this.tags.delete(who);
    }
    const patients = c.patients.length > 1 ? c.patients.slice().sort((a, b) => a.bleedAt - b.bleedAt || a.id - b.id) : c.patients;
    for (const a of patients) {
      const h = c.holds.find(h => helping(h.action) && h.target === a.id);
      const left = seconds(a.bleedAt, tick) + 's';
      const help = h ? h.endsAt ? ' · Reviving ' + seconds(h.endsAt, tick) + 's' : ' · Dragging' : '';
      if (a.id === id) {
        lines.unshift(h ? this.name(h.player) + (h.action === 'drag' ? ' is dragging you' : ' is reviving you') :
          'Crawl to cover · Pistol only');
        continue;
      }
      const peer = peers.find(o => o.id === a.id);
      let tag = this.tags.get(a.id);
      if (!tag) {
        tag = document.createElement('div');
        tag.className = 'care-tag';
        this.tags.set(a.id, tag);
        document.body.append(tag);
      }
      const name = (a.pingUntil > tick ? 'Help! ' : '') + this.name(a.id);
      const text = name + ' · ' + left + help;
      if (tag.textContent !== text) tag.textContent = text;
      let visible = false;
      if (peer) {
        const dx = peer.x - p.x, dz = peer.z - p.z;
        const dist = Math.hypot(dx, dz);
        const center = bodies.pelvis(`p${a.id}`, this.point) ?? this.point.set(peer.x, peer.y + 0.16, peer.z);
        const at = center.project(camera);
        if (Math.abs(at.x) < 0.86 && at.y > -0.94 && at.y < 0.75 && Math.abs(at.z) < 1) {
          visible = true;
          tag.style.left = (50 + at.x * 50) + '%';
          tag.style.top = 'calc(' + (50 - at.y * 50) + '% - var(--h) * 1.35)';
          tag.style.setProperty('--h', Math.min(58, 175 / Math.max(1, dist)) + 'px');
        }
        if (a === patients[0] || (!visible && lines.length < 2)) {
          lines.push(bearingArrow(dx, dz, yaw) + ' ' + text + ' · ' + Math.round(dist) + ' m');
        }
      } else if (lines.length < 2) lines.push(text);
      if (tag.hidden === visible) tag.hidden = !visible;
    }
    let breach = false;
    if (car && streetCar(car, !!s.crossing)) {
      const kit = s.fort?.cars.find(f => f.id === car.id);
      breach = paneLevel(car.glass, seatWindow(p.seat ?? 0)) === SHATTERED && !(kit && kit.guard > 0);
      if (breach) lines.push('Window breached · Exposed to bites');
      if (kit) lines.push([kit.guard >= 0 && 'Guards ' + kit.guard + ' HP', kit.buffer >= 0 && 'Plating ' + kit.buffer + ' HP'].filter(Boolean).join(' · '));
    }
    if (c.protectedUntil > tick) lines.push('Bite protection · ' + seconds(c.protectedUntil, tick) + 's');
    const recall = recallGuide(s, id, p, yaw);
    if (recall) lines.push(recall);
    if (s.drop && s.joined) {
      const message = deliveryText(s.drop, tick, p.x, p.z, yaw);
      if (message) lines.push(message);
    }
    this.status.classList.toggle('recall', !!recall && lines.length === 1);
    this.status.classList.toggle('urgent', breach);
    const message = lines.join('\n');
    if (this.status.textContent !== message) this.status.textContent = message;
  }

  dispose(): void {
    window.removeEventListener('keydown', this.key);
    window.removeEventListener('blur', this.blur);
    this.reset();
    this.status.remove();
    this.buttons.remove();
    this.style.remove();
  }
}
