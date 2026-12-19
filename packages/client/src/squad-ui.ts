import { benchCost, BARRICADE_DISTANCE, BLEED_TICKS, CARE_REACH, REVIVE_TICKS, TICK_HZ, FORT_COST, GEAR_CAP, GEAR_KINDS, GEAR_LIMIT, GEAR_REACH, type GearKind } from '@game/shared';
import { SecurityFeed, canWatch } from './security-feed';
import { chargeLocation, gearRemaining, kitOffer, KITS, type GearSelection } from './field-equipment';
import { control, deskKey, holdHint, keyTag } from './input-hints';
import { SHOPS, powered, SUPPLY_CHANNEL_SECONDS, SUPPLY_BOOST, SUPPLY_HEAL, SUPPLY_SCRAP, SUPPLY_SITES, supplyBonus, BARRICADE_COST, BARRICADE_HP, REPAIR_COST, type Barricade, SUPPLIES, supplyOffer, ZOMBIE_NOTICES, type SquadOrder, type ZombieStateMessage } from '@game/shared';

import type { MerchantOrder, PlayerSnapshot, SimPlayer } from '@game/shared';
import { ZombieMerchantUi } from './zombie-merchant-ui';

const STYLE = `
.sq-camera{box-sizing:border-box;position:fixed;inset:auto auto max(15vh,80px) 50%;transform:translateX(-50%);margin:0;max-width:94vw;padding:7px 7px 7px 16px;background:#0c1b1ef0;color:#83ead5;border:1px solid #52847d;border-radius:12px;font:700 13px ui-monospace,monospace;white-space:nowrap}
.sq-camera::backdrop{background:transparent;box-shadow:inset 0 0 0 3px #4ee4c277,inset 0 0 100px #001a2270}
.sq-camera button{border:none;border-radius:7px;cursor:pointer;background:#b0f0dc;color:#051b1f;font:700 14px system-ui;padding:0 13px;min-height:44px;margin-left:15px}
.sq-bar{display:flex;justify-content:center;gap:5px;margin-top:5px}
.sq-bar[hidden]{display:none}
.sq-bar button,.sq-panel button{font:inherit;color:inherit;cursor:pointer;touch-action:manipulation;border:1px solid #c4ed9f45;background:#26382af5;border-radius:8px}
.sq-bar button{pointer-events:auto;padding:5px 11px;color:#dcf8c1;white-space:nowrap}
.sq-bar kbd{font:bold 11px system-ui;color:#aeed7b;margin-right:6px}
.sq-bar button:disabled{cursor:default;color:#baccb5}
.sq-bar button:hover:not(:disabled),.sq-panel button:hover:not(:disabled){background:#354d39}
.sq-bar.sq-touch button{min-height:44px}
.sq-panel{box-sizing:border-box;color:#f5f6e9;background:linear-gradient(150deg,#1a2c24,#101a18 60%);border:1px solid #587264;border-radius:18px;box-shadow:0 24px 84px #03090799;padding:0;width:min(480px,94vw);max-height:92dvh;overscroll-behavior:contain;font:500 14px/1.35 system-ui,sans-serif}
.sq-panel::backdrop{background:#020b0a6b}
.sq-panel header,.sq-panel footer{position:sticky;background:#182820;z-index:1;padding:15px 19px}
.sq-panel header,.sq-row,.sq-panel h2{display:flex;align-items:center;justify-content:space-between;gap:10px}
.sq-panel header{top:0;border-bottom:1px solid #395040;flex-wrap:wrap}
.sq-panel h2{margin:0;font-size:21px;letter-spacing:-.4px}
.sq-panel header button{font-size:20px;min-width:44px;height:44px}
.sq-panel button:focus-visible{outline:2px solid #edc478;outline-offset:2px}
.sq-panel strong{color:#eccc86;font-size:14px;font-variant-numeric:tabular-nums}
.sq-row{margin:0 19px;padding:13px 0;border-bottom:1px solid #ffffff16}
.sq-row small{display:block;font-size:13px;color:#bbccbd;margin-top:2px}
.sq-row b{font-size:16px}
.sq-row em{font-style:normal;text-transform:uppercase;font-size:10px;letter-spacing:1px;color:#b5e586;margin-left:8px}
.sq-panel .sq-row button{flex:none;font-weight:750;font-size:13px;min-height:44px;width:105px;background:#b9e990;color:#102513}
.sq-panel .sq-row button:hover:not(:disabled){background:#d3f7b0}
.sq-panel .sq-row button:disabled{background:#22312b;color:#a6b9aa;cursor:default}
.sq-panel footer{position:static;font-size:13px;color:#c7dace}
.sq-panel [role=status]{display:block;color:#efcf8b;font-weight:bold}
.sq-panel.sq-menu{width:min(560px,96vw);max-height:94dvh;overflow:hidden;--edge:18px}
.sq-menu[open]{display:flex;flex-direction:column}
.sq-menu header,.sq-menu footer{flex:none;padding:12px var(--edge)}
.sq-menu header{gap:10px}
.sq-menu header>div{flex:1}
.sq-menu nav{display:flex;flex-basis:100%;gap:4px;background:#0e1c16;border-radius:10px;padding:3px}
.sq-menu nav button{flex:1 1 0;min-width:0;padding:0;font-size:14px;font-weight:700;border-color:transparent;background:none;color:#c2d5c5}
.sq-menu nav button[aria-pressed=true]{background:#344f3f;border-color:#66926f;color:#defbbf}
.sq-menu section{overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:#587264 transparent}
.sq-menu h3{display:flex;align-items:center;gap:10px;margin:14px var(--edge) 3px;color:#a5d7bd;font-size:11px;letter-spacing:1.35px;text-transform:uppercase}
.sq-menu h3::after{content:'';height:1px;flex:1;background:#40574c}
.sq-menu .sq-row{padding:9px 0;margin-inline:var(--edge)}
.sq-menu .sq-row b{font-size:15px}
.sq-menu .sq-guide,.sq-menu details{margin:10px var(--edge);padding:8px 10px;color:#cedbd2;background:#22352e;border-radius:7px;font-size:13px}
.sq-menu summary{cursor:pointer;font-weight:700;color:#d6ead6}
.sq-menu summary:focus-visible{outline:2px solid #edc478}
.sq-menu details small{display:block;font-size:13px;margin-top:6px}
.sq-menu details small[hidden]{display:none}
.sq-menu .sq-ready button:not(:disabled){background:#8ce6d1}
.sq-menu .sq-ready .sq-danger button:not(:disabled){background:#ffad8a;color:#41180b}
.sq-menu footer{border-top:1px solid #395040}
.sq-menu footer output:empty{display:none}
.sq-menu footer output:not(:empty)+span{display:none}
@media(max-width:420px){.sq-panel.sq-menu{--edge:10px}.sq-menu header,.sq-menu .sq-row{gap:7px}.sq-menu nav button,.sq-menu .sq-row small,.sq-menu .sq-guide{font-size:12px}.sq-menu .sq-row button{width:88px;font-size:12px}.sq-menu .sq-row b,.sq-menu strong{font-size:14px}.sq-menu h3{font-size:10px}}
@media(max-height:480px){.sq-panel header,.sq-panel footer{padding:6px 14px}.sq-menu header{gap:4px}.sq-menu h3,.sq-menu .sq-guide{margin-block:6px 0}.sq-row,.sq-menu .sq-row{padding:5px 0}.sq-panel h2{font-size:17px}.sq-bar{margin-top:2px}}
.sq-menu .sq-row[hidden]{display:none}
`;

function element<K extends keyof HTMLElementTagNameMap>(tag: K, parent: HTMLElement, text = '') {
  const el = document.createElement(tag);
  el.textContent = text;
  parent.append(el);
  return el;
}

type Category = 'Supplies' | 'Structures' | 'Equipment';

/** A live shop. Only the person browsing it stops moving. Keep focus on the same button as the squad spends. */
export class SquadUi {
  readonly bar = document.createElement('div');
  private readonly style = element('style', document.head, STYLE);
  private readonly panel = element('dialog', document.body);
  private readonly amount: HTMLElement;
  private readonly feedback: HTMLElement;
  private readonly progress: HTMLElement;
  private readonly medical: HTMLElement;
  private readonly shelter: HTMLElement;
  private readonly delivery: HTMLElement;
  private readonly pages = new Map<Category, { button: HTMLButtonElement; section: HTMLElement }>();
  private category: Category = 'Supplies';
  private readonly buildNote: HTMLElement;
  readonly security = new SecurityFeed();
  private player?: SimPlayer;
  private price = 0;
  private readonly barricade: HTMLButtonElement;
  private readonly defenses: HTMLElement;
  private readonly packed: HTMLElement;
  private readonly guide: HTMLElement;
  private readonly inventory: HTMLElement;
  private readonly kits = new Map<GearKind, { row: HTMLElement; button: HTMLButtonElement; rank: HTMLElement }>();
  private readonly ready = new Map<number, { row: HTMLElement; button: HTMLButtonElement }>();
  onBarricade?: () => void;
  onGear?: (choice: GearSelection) => void;
  private readonly rows: { button: HTMLButtonElement; rank: HTMLElement }[] = [];
  private state: ZombieStateMessage | null = null;
  private readonly buildButton: HTMLButtonElement;
  private readonly buildLabel: Text;
  private panelId = -1;
  private merchant?: ZombieMerchantUi;

  constructor(
    private readonly touch: boolean, label: string, private readonly buildName: string, private readonly send: (order: SquadOrder) => void,
    private readonly release: () => void, private readonly busy: () => boolean,
    private readonly sendMerchant: (order: MerchantOrder) => void,
  ) {
    this.bar.className = touch ? 'sq-bar sq-touch' : 'sq-bar';
    this.bar.hidden = true;
    const open = element('button', this.bar);
    if (!touch) element('kbd', open, deskKey('B'));
    open.append(label);
    open.onclick = () => this.show(true);
    this.buildButton = element('button', this.bar);
    if (!touch) element('kbd', this.buildButton, deskKey('F4'));
    this.buildLabel = document.createTextNode('');
    this.buildButton.append(this.buildLabel);
    let pressedId = 0;
    this.buildButton.onpointerdown = () => { pressedId = this.panelId; };
    this.buildButton.onclick = (e) => {
      // A panel can break between touch-down and release. Don't replace it at the higher price.
      if (!e.detail || this.panelId === pressedId) this.build();
    };
    this.repairTarget = undefined;

    this.panel.className = 'sq-panel sq-menu';
    this.panel.setAttribute('aria-label', 'Squad shop');
    const header = element('header', this.panel);
    const title = element('div', header);
    element('h2', title, 'Squad shop');
    this.amount = element('strong', title);
    const close = element('button', header, '×');
    close.setAttribute('aria-label', 'Close squad shop');
    close.onclick = () => this.close();
    const nav = element('nav', header);
    nav.setAttribute('aria-label', 'Shop categories');
    const supplies = this.page(nav, 'Supplies');
    const structures = this.page(nav, 'Structures');
    const equipment = this.page(nav, 'Equipment');

    const group = (parent: HTMLElement, name: string) => {
      const section = element('div', parent);
      element('h3', section, name);
      return section;
    };
    const upgrades = group(supplies, 'Squad upgrades');
    const emergency = group(supplies, 'Emergency supplies');
    for (const item of SUPPLIES) {
      const row = element('div', item.prices.length > 1 ? upgrades : emergency);
      row.className = 'sq-row';
      const description = element('div', row);
      element('b', description, item.name);
      const rank = element('em', description);
      element('small', description, item.detail);
      const button = element('button', row);
      // A teammate can buy the displayed rank between pointer-down and release.
      let pressed: ZombieStateMessage['squad'] | undefined;
      button.onpointerdown = () => { pressed = this.state?.squad; };
      button.onclick = (e) => {
        if (!this.state || !this.panel.open) return;
        const { runId, purchases } = e.detail && pressed ? pressed : this.state.squad;
        this.send({ supply: item.id, runId, purchases });
      };
      this.rows.push({ button, rank });
    }
    const runs = element('details', supplies);
    this.progress = element('summary', runs);
    element('small', runs, `Walk up to cases inside marked shops. Each gives the squad ${SUPPLY_SCRAP} scrap and up to ${SUPPLY_HEAL} HP or a spare magazine. Hold the console for ${SUPPLY_CHANNEL_SECONDS}s to add ${SUPPLY_BOOST}% squad damage against infected once per building. Moving, firing or taking damage interrupts the upgrade. Clear all ${SUPPLY_SITES.length} to restock next wave.`);
    this.medical = element('small', runs);
    this.delivery = element('small', runs);

    const place = touch ? holdHint('use', true, 'the action button') : 'Left-' + control('fire', false);
    element('p', structures, touch ? 'Face clear ground. Tap to place a barricade or hold to install a kit.' :
      `Select a structure and face clear ground. ${place} to place it.`).className = 'sq-guide';
    const walls = group(structures, 'Barricades');
    const row = element('div', walls);
    row.className = 'sq-row';
    const info = element('div', row);
    element('b', info, 'Wooden barricade');
    this.buildNote = element('small', info);
    this.barricade = element('button', row, BARRICADE_COST + ' scrap');
    this.barricade.setAttribute('aria-label', 'Wooden barricade · ' + this.barricade.textContent);
    this.barricade.onclick = () => {
      if (!this.panel.open || this.barricade.disabled) return;
      this.close();
      this.onBarricade?.();
    };
    const defenses = group(structures, 'Area defense');
    const shelter = element('details', structures);
    element('summary', shelter, 'Fortify buildings and vehicles');
    this.shelter = element('small', shelter);

    this.packed = group(equipment, 'Packed gear, charges and cameras');
    this.inventory = element('div', this.packed);
    element('p', equipment, `Select a kit and face clear ground. ${place} to deploy it.`).className = 'sq-guide';
    const stations = group(equipment, 'Safehouse stations');
    const security = group(equipment, 'Security and lighting');
    const utilities = group(equipment, 'Field supplies');
    const traps = group(equipment, 'Explosives');
    this.defenses = defenses;
    const kits: Record<GearKind, HTMLElement> = {
      electric: walls, turret: defenses, wire: defenses, ammoBox: utilities, proximity: traps,
      remote: traps, speaker: utilities, spotlight: utilities,
      genset: stations, bench: stations, ammoPress: stations, medStation: stations, locker: stations, repairStation: stations,
      sensor: security, alarm: security, camera: security, floodlight: security,
    };
    for (const kind of GEAR_KINDS) {
      const row = element('div', kits[kind]);
      row.className = 'sq-row';
      const info = element('div', row);
      element('b', info, KITS[kind].name);
      const rank = element('em', info);
      element('small', info, KITS[kind].detail);
      const button = element('button', row, FORT_COST[kind] + ' scrap');
      button.setAttribute('aria-label', KITS[kind].name + ' · ' + button.textContent);
      button.onclick = () => this.selectGear(kind, kind, 1);
      this.kits.set(kind, { row, button, rank });
    }
    const notes = element('details', equipment);
    element('summary', notes, 'Placing and packing equipment');
    element('small', notes, `Field kits deploy ${GEAR_REACH} m ahead. Within ${CARE_REACH} m of gear, choose a nearby action${keyTag('F7', touch)} to take ammo or pack it. Deploy packed gear for free with uses left. No refunds.`);
    const footer = element('footer', this.panel);
    this.feedback = element('output', footer);
    this.feedback.setAttribute('role', 'status');
    this.guide = element('span', footer);
    this.selectPage('Supplies');
    window.addEventListener('keydown', this.onKey, true);
  }

  get isOpen(): boolean {
    return this.security.active || this.panel.open || !!this.merchant?.isOpen;
  }

  private show(squadOnly = false): void {
    if (this.bar.hidden || this.isOpen || this.busy()) return;
    this.release();
    document.exitPointerLock?.();
    if (!squadOnly && this.merchant?.show()) return;
    this.feedback.textContent = '';
    this.refresh();
    this.panel.showModal();
  }

  private close(): void {
    if (!this.isOpen) return;
    this.security.close();
    this.merchant?.close();
    if (this.panel.open) this.panel.close();
    if (this.bar.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
  }

  private page(nav: HTMLElement, name: Category): HTMLElement {
    const button = element('button', nav, name);
    const section = element('section', this.panel);
    section.setAttribute('aria-label', name);
    button.onclick = () => this.selectPage(name);
    this.pages.set(name, { button, section });
    return section;
  }

  private selectPage(name: Category): void {
    this.category = name;
    for (const [key, { button, section }] of this.pages) {
      section.hidden = key !== name;
      button.setAttribute('aria-pressed', String(key === name));
      if (!section.hidden) section.scrollTop = 0;
    }
    this.feedback.textContent = '';
    if (this.state) this.refresh();
  }

  /** The shop never spends scrap on placement. Confirm separately in the world. */
  private selectGear(action: GearSelection['action'], kind: GearKind, target: number): void {
    const s = this.state;
    if (!s || !this.panel.open || this.category === 'Supplies' || s.crossing) return;
    this.close();
    this.onGear?.({ action, kind, target, runId: s.squad.runId });
  }

  private refreshGear(s: ZombieStateMessage): void {
    const available = s.phase === 'wave' || s.phase === 'breather';
    const gear = s.fort?.gear ?? [];
    const cost = this.cost(BARRICADE_COST);
    this.barricade.disabled = s.scrap < cost;
    this.buildNote.textContent = `Build ${BARRICADE_DISTANCE} m ahead. Face it to repair for ${this.cost(REPAIR_COST)} scrap.` +
      (cost < BARRICADE_COST ? ' Bench discount active.' : '');
    this.barricade.textContent = cost + ' scrap';
    this.barricade.setAttribute('aria-label', 'Wooden barricade · ' + this.barricade.textContent);
    this.defenses.hidden = !!s.crossing;
    this.kits.get('electric')!.row.hidden = !!s.crossing;
    if (s.crossing) return;
    for (const [kind, { button, rank }] of this.kits) {
      const { count, disabled } = kitOffer(s, kind);
      const limit = `${count}/${GEAR_CAP[kind]}`;
      if (rank.textContent !== limit) rank.textContent = limit;
      if (button.disabled !== disabled) button.disabled = disabled;
    }
    // A pack or deployment gets a fresh id. Retire its exact button instead of redirecting a press.
    for (const [id, { row }] of this.ready) if (!gear.some(g => g.id === id)) {
      row.remove();
      this.ready.delete(id);
    }
    for (const item of gear) {
      if (!item.packed && item.kind !== 'remote' && item.kind !== 'camera') continue;
      const { id, kind, packed } = item;
      const camera = !packed && kind === 'camera';
      let entry = this.ready.get(id);
      if (!entry) {
        const row = element('div', this.inventory);
        row.className = packed || camera ? 'sq-row' : 'sq-row sq-danger';
        const info = element('div', row);
        const title = KITS[kind].name + ' #' + id;
        element('b', info, title);
        element('small', info, packed ? 'Packed · ' + gearRemaining(item) : chargeLocation(item));
        const button = element('button', row, packed ? 'Deploy free' : camera ? 'Watch' : 'Detonate…');
        button.setAttribute('aria-label', button.textContent + ' · ' + title);
        button.onclick = () => {
          if (camera && this.panel.open && !button.disabled) {
            this.close();
            this.security.watch(id);
          } else if (!camera) this.selectGear(packed ? 'deploy' : 'detonate', kind, id);
        };
        entry = { row, button };
        this.ready.set(id, entry);
      }
      if (camera) {
        const ready = canWatch(s, item, this.player);
        entry.button.disabled = !ready;
        entry.button.textContent = ready ? 'Watch' : 'Offline';
      } else entry.button.disabled = packed ? !available : s.phase !== 'wave';
    }
    this.packed.hidden = !this.ready.size;
  }

  private cost(price: number): number {
    return this.player ? benchCost(this.state?.fort?.gear, this.player, price) : price;
  }

  /** A stale repair never turns into a more expensive new panel. */
  set repairTarget(panel: Barricade | undefined) {
    const id = panel?.id ?? 0;
    const full = !!panel?.socket || panel?.hp === BARRICADE_HP;
    const price = this.cost(id ? REPAIR_COST : BARRICADE_COST);
    if (id === this.panelId && full === this.buildButton.disabled && this.price === price) return;
    this.price = price;
    this.panelId = id;
    this.buildButton.disabled = full;
    this.buildLabel.data = panel?.socket ? 'Use nearby action' : full ? 'Full strength' : id ? `Repair · ${price}` : `${this.buildName} · ${price}`;
  }

  private build(): void {
    if (this.buildButton.disabled || this.bar.hidden || this.busy() || this.isOpen || !this.state) return;
    if (!this.panelId) return this.onBarricade?.();
    const { runId, purchases } = this.state.squad;
    this.send({ runId, purchases, supply: 'build', repairId: this.panelId });
  }

  private onKey = (e: KeyboardEvent): void => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || e.isComposing || this.bar.hidden) return;
    const shortcut = e.code === 'KeyB' || e.code === 'F3';
    if (!this.isOpen && !shortcut && e.code !== 'F4') return;
    if (e.target instanceof HTMLElement && (e.target.isContentEditable || e.target.matches('input,select,textarea'))) return;
    if (!this.isOpen && (this.busy() || document.querySelector('dialog[open]'))) return;
    if (e.code === 'F4') {
      e.stopImmediatePropagation();
      e.preventDefault();
      if (!e.repeat) this.build();
      return;
    }
    // Leave native dialog tab order and button activation intact. Don't pass the same key to game controls.
    e.stopImmediatePropagation();
    if (e.repeat && (e.code === 'Enter' || e.code === 'Space')) e.preventDefault();
    if (shortcut || e.code === 'Escape') {
      e.preventDefault();
      if (e.repeat) return;
      if (this.isOpen) this.close();
      else this.show(e.code === 'KeyB');
      return;
    }
    if (this.panel.open && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) {
      e.preventDefault();
      const names = [...this.pages.keys()].filter(name => !this.pages.get(name)!.button.hidden);
      const offset = e.code === 'ArrowRight' ? 1 : -1;
      const next = names[(names.indexOf(this.category) + offset + names.length) % names.length]!;
      this.selectPage(next);
      this.pages.get(next)!.button.focus();
    }
  };

  update(state: ZombieStateMessage | null): void {
    const prev = this.state;
    this.state = state;
    this.bar.hidden = !state?.joined || state.phase === 'over' || state.phase === 'idle';
    if (!state || this.bar.hidden || prev?.squad.runId !== state.squad.runId) this.close();
    if (prev && (!state || prev.squad.runId !== state.squad.runId)) {
      this.ready.clear();
      this.inventory.replaceChildren();
      this.selectPage('Supplies');
    }
    if (state?.merchant && !this.merchant) {
      this.merchant = new ZombieMerchantUi(this.bar, this.touch, this.sendMerchant, () => this.show(), () => this.show(true));
    }
    this.merchant?.update(state);
    if (!this.panel.open || !state) return;
    if (prev?.noticeSeq !== state.noticeSeq) this.feedback.textContent = ZOMBIE_NOTICES[state.notice] ?? '';
    else if (prev?.squad.purchases !== state.squad.purchases) this.feedback.textContent = 'A teammate spent scrap.';
    this.refresh();
  }

  merchantFrame(player: SimPlayer, snapshot: PlayerSnapshot | null): void {
    this.player = player;
    this.merchant?.frame(player, snapshot);
  }

  private refresh(): void {
    const s = this.state;
    if (!s) return;
    this.pages.get('Equipment')!.button.hidden = !!s.crossing;
    if (this.category === 'Equipment' && s.crossing) return this.selectPage('Supplies');
    if (this.category !== 'Supplies') this.refreshGear(s);
    this.guide.textContent = this.category === 'Supplies' ? 'Shared for this run. The game continues while you shop.' :
      s.crossing ? 'The game continues while you shop.' :
      s.phase === 'countdown' ? 'Field kits unlock on wave 1.' :
      `${s.fort?.gear?.length ?? 0}/${GEAR_LIMIT} gear slots used · Packed gear counts toward the limit.`;
    const c = s.care;
    this.medical.textContent = `Rescue within ${BLEED_TICKS / TICK_HZ / 60} min · ${c?.patients.length ?? 0} down. Revive for ${REVIVE_TICKS / TICK_HZ}s or drag to cover.`;
    this.delivery.hidden = !s.drop;
    if (s.drop) {
      const status = s.drop.opened ? 'Secured' : s.drop.landed ? 'On the ground' : s.drop.rerouted ? 'Diverted' : 'Inbound';
      this.delivery.textContent = 'Supply drop · ' + status + '. ' +
        (s.drop.opened ? 'The beacon keeps calling infected.' :
          'Hold Open for 3s within 1.6 m for 80 scrap and case ammo for all standing survivors. ' +
          'Beacon attracts infected within 80 m for 15s. Expires 45s after landing.');
    }
    const power = s.fort?.power.map((n, i) => n ? SHOPS[i]!.name + (powered(n, s.wave, s.phase) ? ' through wave ' + n : ' needs fuel') : '').filter(Boolean) ?? [];
    this.shelter.textContent = `Stand nearby and choose an action${keyTag('F7', this.touch)}. Empty car · Guards ${FORT_COST.guards} / refit ${FORT_COST.refit} · Plating ${FORT_COST.plate}. ` +
      `Deli, pharmacy & surf shop · Door ${FORT_COST.door} · Boards ${FORT_COST.board} · Repair ${FORT_COST.repair} · Generator ${FORT_COST.generator} / refuel ${FORT_COST.refuel}. Power draws infected within 25 m. ` + power.join(' · ');
    const count = SUPPLY_SITES.filter((_, i) => s.squad.searched & (1 << i)).length;
    this.progress.textContent = `Supply run · ${count}/${SUPPLY_SITES.length} · +${supplyBonus(s.squad)}% shot damage`;
    this.amount.textContent = `${s.scrap.toLocaleString('en-US')} shared scrap · Wave ${s.wave}`;
    SUPPLIES.forEach((item, i) => {
      const { button, rank } = this.rows[i]!;
      const offer = supplyOffer(s.squad, item);
      rank.textContent = item.prices.length > 1 ? `Rank ${offer.rank}/3` : '';
      const price = offer.reason || `${offer.cost} scrap`;
      button.disabled = !!offer.reason || (offer.cost ?? 0) > s.scrap;
      button.textContent = price;
      button.setAttribute('aria-label', item.name + ' · ' + price);
    });
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKey, true);
    this.close();
    this.security.dispose();
    this.merchant?.dispose();
    this.panel.remove();
    this.bar.remove();
    this.style.remove();
  }
}
