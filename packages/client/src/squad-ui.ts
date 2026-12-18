import { SHOPS, powered, TREAT_COST, SUPPLY_CHANNEL_SECONDS, SUPPLY_BOOST, SUPPLY_HEAL, SUPPLY_SCRAP, SUPPLY_SITES, supplyBonus, BARRICADE_COST, BARRICADE_HP, REPAIR_COST, type Barricade, SUPPLIES, supplyOffer, ZOMBIE_NOTICES, type SquadOrder, type ZombieStateMessage } from '@game/shared';

const STYLE = `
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
.sq-panel header{top:0;border-bottom:1px solid #395040}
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
@media(max-height:480px){.sq-panel header,.sq-panel footer{padding:6px 14px}.sq-row{padding:5px 0;margin:0 14px}.sq-panel h2{font-size:17px}.sq-bar{margin-top:2px}}
`;

function element<K extends keyof HTMLElementTagNameMap>(tag: K, parent: HTMLElement, text = '') {
  const el = document.createElement(tag);
  el.textContent = text;
  parent.append(el);
  return el;
}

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
  private readonly rows: { button: HTMLButtonElement; rank: HTMLElement }[] = [];
  private state: ZombieStateMessage | null = null;
  private readonly buildButton: HTMLButtonElement;
  private readonly buildLabel: Text;
  private panelId = -1;

  constructor(
    touch: boolean, label: string, private readonly buildName: string, private readonly send: (order: SquadOrder) => void,
    private readonly release: () => void, private readonly busy: () => boolean,
  ) {
    this.bar.className = touch ? 'sq-bar sq-touch' : 'sq-bar';
    this.bar.hidden = true;
    const open = element('button', this.bar);
    if (!touch) element('kbd', open, 'F3');
    open.append(label);
    open.onclick = () => this.show();
    this.buildButton = element('button', this.bar);
    if (!touch) element('kbd', this.buildButton, 'F4');
    this.buildLabel = document.createTextNode('');
    this.buildButton.append(this.buildLabel);
    let pressedId = 0;
    this.buildButton.onpointerdown = () => { pressedId = this.panelId; };
    this.buildButton.onclick = (e) => {
      // A panel can break between touch-down and release. Don't replace it at the higher price.
      if (!e.detail || this.panelId === pressedId) this.build();
    };
    this.repairTarget = undefined;

    this.panel.className = 'sq-panel';
    this.panel.setAttribute('aria-label', 'Squad shop');
    const header = element('header', this.panel);
    const title = element('div', header);
    element('h2', title, 'Squad shop');
    this.amount = element('strong', title);
    const close = element('button', header, '×');
    close.setAttribute('aria-label', 'Close squad shop');
    close.onclick = () => this.close();
    const caseRow = element('div', this.panel);
    caseRow.className = 'sq-row';
    const info = element('div', caseRow);
    this.progress = element('b', info);
    element('small', info, `Walk up to cases inside marked shops. Each gives the squad ${SUPPLY_SCRAP} scrap and up to ${SUPPLY_HEAL} HP or a spare magazine. Hold the console for ${SUPPLY_CHANNEL_SECONDS}s to add ${SUPPLY_BOOST}% squad damage against infected once per building. Moving, firing or taking damage interrupts the upgrade. Clear all ${SUPPLY_SITES.length} to restock next wave.`);
    this.medical = element('small', info);
    this.delivery = element('small', info);
    this.shelter = element('small', info);
    for (const item of SUPPLIES) {
      const row = element('div', this.panel);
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
        if (!this.state || !this.isOpen) return;
        const { runId, purchases } = e.detail && pressed ? pressed : this.state.squad;
        this.send({ supply: item.id, runId, purchases });
      };
      this.rows.push({ button, rank });
    }
    const footer = element('footer', this.panel);
    this.feedback = element('output', footer);
    this.feedback.setAttribute('role', 'status');
    footer.append('Shared for this run. The game continues while you shop.');
    window.addEventListener('keydown', this.onKey, true);
  }

  get isOpen(): boolean {
    return this.panel.open;
  }

  private show(): void {
    if (this.bar.hidden || this.isOpen || this.busy()) return;
    this.release();
    document.exitPointerLock?.();
    this.feedback.textContent = '';
    this.refresh();
    this.panel.showModal();
  }

  private close(): void {
    if (!this.isOpen) return;
    this.panel.close();
    if (this.bar.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
  }

  /** A stale repair never turns into a more expensive new panel. */
  set repairTarget(panel: Barricade | undefined) {
    const id = panel?.id ?? 0;
    const full = !!panel?.socket || panel?.hp === BARRICADE_HP;
    if (id === this.panelId && full === this.buildButton.disabled) return;
    this.panelId = id;
    this.buildButton.disabled = full;
    this.buildLabel.data = panel?.socket ? 'Use nearby action' : full ? 'Full strength' : id ? `Repair · ${REPAIR_COST}` : `${this.buildName} · ${BARRICADE_COST}`;
  }

  private build(): void {
    if (this.buildButton.disabled || this.bar.hidden || this.busy() || this.isOpen || !this.state) return;
    const { runId, purchases } = this.state.squad;
    this.send({ runId, purchases, supply: 'build', repairId: this.panelId });
  }

  private onKey = (e: KeyboardEvent): void => {
    if (e.ctrlKey || e.metaKey || e.altKey || this.bar.hidden) return;
    if (e.code === 'F4' && !this.busy()) {
      e.stopImmediatePropagation();
      e.preventDefault();
      if (!e.repeat) this.build();
      return;
    }
    if (!this.isOpen && (e.code !== 'F3' || this.busy())) return;
    // Leave native dialog tab order and button activation intact. Don't pass the same key to game controls.
    e.stopImmediatePropagation();
    if (e.repeat && (e.code === 'Enter' || e.code === 'Space')) e.preventDefault();
    if (e.code === 'F3' || e.code === 'Escape') {
      e.preventDefault();
      if (e.repeat) return;
      if (this.isOpen) this.close();
      else this.show();
    }
  };

  update(state: ZombieStateMessage | null): void {
    const prev = this.state;
    this.state = state;
    this.bar.hidden = !state?.joined || state.phase === 'over' || state.phase === 'idle';
    if (!state || this.bar.hidden || prev?.squad.runId !== state.squad.runId) this.close();
    if (!this.isOpen || !state) return;
    if (prev?.noticeSeq !== state.noticeSeq) this.feedback.textContent = ZOMBIE_NOTICES[state.notice] ?? '';
    else if (prev?.squad.purchases !== state.squad.purchases) this.feedback.textContent = 'A teammate spent scrap.';
    this.refresh();
  }

  private refresh(): void {
    const s = this.state;
    if (!s) return;
    const c = s.care;
    const source = c?.cabinetUsed ? 'Plaza armor rack · ' + TREAT_COST + ' scrap' : (c?.backup ? 'Plaza armor rack' : 'Bayside Pharmacy') + ' · Free this wave';
    this.medical.textContent = 'Rescue within 30s · ' + (c?.patients.length ?? 0) + ' down. Revive for 4s or drag to cover. Infection ' +
      (c?.infection ?? 0) + '% · ' + (c?.used ? 'Antidote used · Refills next wave' : '1 antidote · Use on yourself or a teammate') +
      '. Infection grows on its own from 50%. Extra treatment at ' + source + '.';
    this.delivery.hidden = !s.drop;
    if (s.drop) {
      const status = s.drop.opened ? 'Secured' : s.drop.landed ? 'On the ground' : s.drop.rerouted ? 'Diverted' : 'Inbound';
      this.delivery.textContent = 'Supply drop · ' + status + '. ' +
        (s.drop.opened ? 'The beacon keeps calling infected.' :
          'Hold Open for 3s within 1.6 m for 80 scrap, case ammo and treatment for all standing survivors. ' +
          'Beacon attracts infected within 80 m for 15s. Expires 45s after landing.');
    }
    const power = s.fort?.power.map((n, i) => n ? SHOPS[i]!.name + (powered(n, s.wave, s.phase) ? ' through wave ' + n : ' needs fuel') : '').filter(Boolean) ?? [];
    this.shelter.textContent = 'Fortify an empty car · Guards 60 / refit 30 · Plating 100. Deli, pharmacy & surf shop · Door 50 · Boards 30 · Repair 15 · Generator 120 / refuel 40. Power draws infected within 25 m. ' + power.join(' · ');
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
    this.panel.remove();
    this.bar.remove();
    this.style.remove();
  }
}
