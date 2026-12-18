import {
  MERCHANT_SITES, MERCHANT_SLOTS, WEAPONS, ZOMBIE_ARMOR_MAX, ZOMBIE_NOTICES,
  canAddWeapon, merchantInReach, merchantOffers, merchantWavesLeft, reserveFull, weaponBit,
  type MerchantOffer, type MerchantOrder, type PlayerSnapshot, type SimPlayer, type ZombieStateMessage,
} from '@game/shared';
import { keyTag } from './input-hints';

type Gear = Pick<PlayerSnapshot, 'owned' | 'weapon' | 'ammo'>;
type Quote = { order: MerchantOrder; site: number; item: MerchantOffer; reason: string };

function unavailable(s: ZombieStateMessage, gear: Gear | null, item: MerchantOffer): string {
  if (item.reason) return item.reason;
  if (item.kind === 'armor' && s.armor >= ZOMBIE_ARMOR_MAX) return 'Armor full';
  if (gear?.owned !== undefined) {
    const { owned } = gear;
    if (item.kind === 'weapon') {
      if (owned & weaponBit(item.weapon)) return 'Already owned';
      if (!canAddWeapon(owned, item.weapon, s.roll.weapon)) return 'No free slot';
    }
    if (item.kind === 'ammo') {
      // Only the drawn magazine travels in the snapshot. Let the server check stowed guns.
      const guns = WEAPONS.filter((_, w) => (owned & weaponBit(w)) && reserveFull(w));
      if (!guns.length) return 'No guns';
      if (guns.length === 1 && guns[0] === WEAPONS[gear.weapon] && gear.ammo >= guns[0]!.magazine &&
        s.reserve.some((r) => r.weapon === gear.weapon && r.rounds >= reserveFull(r.weapon))) return 'Ammo full';
    }
  }
  return s[item.currency] < item.price ? 'Need ' + (item.price - s[item.currency]) + ' more' : '';
}

export function merchantQuotes(s: ZombieStateMessage, gear: Gear | null): Quote[] {
  const van = s.merchant;
  if (!van || !s.joined || !waves(s) || s.phase === 'idle' || s.phase === 'over') return [];
  const { runId, purchases } = s.squad;
  return merchantOffers(van.visit, s.squad).map((item, merchant) => {
    const sold = van.sold & (1 << merchant);
    // A purchase can advance the rank or change the perk. The next rank was never on this van.
    if (sold && item.kind === 'perk') item = { ...item, name: 'Squad perk', detail: 'Claimed by the squad this visit.' };
    return {
      order: { merchant, runId, purchases, visit: van.visit, confirmed: false },
      site: van.site, item,
      reason: sold ? 'Sold out' : unavailable(s, gear, item),
    };
  });
}

/** Preserve the order the player saw on pointer-down or review, even when a teammate buys mid-gesture. */
export function currentOrder(quoted: Quote, live: Quote | undefined, confirmed: boolean): MerchantOrder | undefined {
  if (!live || quoted.reason || live.reason || quoted.site !== live.site) return;
  const { order, item } = quoted;
  if (order.runId !== live.order.runId || order.visit !== live.order.visit || order.purchases !== live.order.purchases ||
    order.merchant !== live.order.merchant || item.name !== live.item.name || item.price !== live.item.price ||
    item.currency !== live.item.currency || confirmed !== (item.currency === 'scrap')) return;
  return { ...order, confirmed };
}

function waves(s: ZombieStateMessage): number {
  return s.merchant ? merchantWavesLeft(s.merchant, s.wave + Number(s.phase === 'breather')) : 0;
}

export function merchantLabel(s: ZombieStateMessage, distance: number, nearby: boolean, touch: boolean): string {
  const left = waves(s);
  const site = s.merchant && MERCHANT_SITES[s.merchant.site];
  if (!s.joined || !site || !left || s.phase === 'idle' || s.phase === 'over') return '';
  const action = nearby ? ' · Shop' + keyTag('F3', touch) : '';
  return 'Merchant · ' + site.name + ' · ' + Math.round(distance) + ' m · ' + left + (left === 1 ? ' wave left' : ' waves left') + action;
}

const CSS = `
.zb .zm-beacon{grid-column:1/-1;display:block;margin:4px auto 0;border:1px solid #edb05368;border-radius:7px;background:#302111e8;padding:4px 9px;max-width:100%;color:#ffdb91;font:700 12px/1.35 system-ui;font-variant-numeric:tabular-nums;text-wrap:balance}
.zb .zm-beacon[hidden]{display:none}
.zb .zm-beacon:enabled{background:#ffd080;color:#251a0a;cursor:pointer;pointer-events:auto;touch-action:manipulation}
@media(pointer:coarse){.zb .zm-beacon:enabled{min-height:44px;margin-top:11px}}
.sq-panel.zm{background:#121c1b;border-color:#ae8451;width:min(480px,94vw)}
.zm header{background:linear-gradient(115deg,#3c3020,#192321);border-color:#75552c}
.zm .zm-time{color:#ffcf80;font-size:12px;font-weight:700;margin-top:2px}
.zm .zm-funds{display:flex;gap:8px;justify-content:space-between;flex-wrap:wrap;margin:12px 19px 0;font-size:13px}
.zm .sq-row[data-squad] button:enabled{color:#241907;background:#ffd080}
.zm .zm-funds strong{color:#ffd080}
.zm .zm-funds b{color:#c1ec9b}
.zm .sq-row button{width:114px;font-variant-numeric:tabular-nums;line-height:1.3}
.zm .sq-row button small{font-size:11px;color:inherit}
.zm .sq-row button:disabled{background:#24302e;color:#c5d3cc}
.zm .zm-review{margin:14px 18px}
.zm .zm-review button,.zm footer button{padding:7px 12px;min-height:44px;font-weight:700}
.zm .zm-review button:last-child{background:#ffd080;color:#241907;margin-left:8px}
.zm footer{display:flex;align-items:center;gap:10px}
.zm footer button{flex:none;margin-left:auto}
@media(max-width:390px){.zm .sq-row,.zm .zm-funds{margin-inline:10px}.zm .sq-row b{font-size:14px}.zm .sq-row small{font-size:12px}.zm .sq-row button{width:96px}.zb .zm-beacon{font-size:11px}}
`;

function node<K extends keyof HTMLElementTagNameMap>(tag: K, parent: HTMLElement, text = '') {
  const el = document.createElement(tag);
  el.textContent = text;
  parent.append(el);
  return el;
}

/** Mounted only on the first visit. SquadUi owns the shortcut, pointer lock and input suppression. */
export class ZombieMerchantUi {
  private readonly hint = document.createElement('button');
  private readonly panel = node('dialog', document.body);
  private readonly time: HTMLElement;
  private readonly points: HTMLElement;
  private readonly scrap: HTMLElement;
  private readonly stock: HTMLElement;
  private readonly review: HTMLElement;
  private readonly question: HTMLElement;
  private readonly cancel: HTMLButtonElement;
  private readonly feedback: HTMLElement;
  private readonly rows: { row: HTMLElement; name: HTMLElement; detail: HTMLElement; buy: HTMLButtonElement; price: Text; payer: HTMLElement }[] = [];
  private state: ZombieStateMessage | null = null;
  private gear: Gear | null = null;
  private quotes: Quote[] = [];
  private selected: Quote | undefined;
  private distance = -1;
  private nearby = false;

  constructor(bar: HTMLElement, private readonly touch: boolean, private readonly send: (order: MerchantOrder) => void,
    open: () => void, squad: () => void) {
    node('style', this.panel, CSS);
    this.hint.className = 'zm-beacon';
    this.hint.hidden = true;
    this.hint.onclick = open;
    // The normal action bar is hidden when the wave HUD is collapsed.
    bar.after(this.hint);
    this.panel.className = 'sq-panel zm';
    this.panel.setAttribute('aria-label', 'Armored merchant');
    const header = node('header', this.panel);
    const title = node('div', header);
    node('h2', title, 'Armored merchant');
    this.time = node('div', title);
    this.time.className = 'zm-time';
    const close = node('button', header, '×');
    close.setAttribute('aria-label', 'Close merchant');
    close.onclick = () => this.close();
    const funds = node('div', this.panel);
    funds.className = 'zm-funds';
    this.points = node('b', funds);
    this.scrap = node('strong', funds);
    this.stock = node('div', this.panel);
    for (let i = 0; i < MERCHANT_SLOTS; i++) {
      const row = node('div', this.stock);
      row.className = 'sq-row';
      const info = node('div', row);
      const name = node('b', info);
      const detail = node('small', info);
      const buy = node('button', row);
      const price = document.createTextNode('');
      buy.append(price);
      const payer = node('small', buy);
      let pressed: Quote | undefined;
      buy.onpointerdown = () => { pressed = this.quotes[i]; };
      buy.onclick = (event) => {
        const quote = event.detail ? pressed : this.quotes[i];
        pressed = undefined;
        if (quote) this.choose(quote);
      };
      this.rows.push({ row, name, detail, buy, price, payer });
    }
    this.review = node('div', this.panel);
    this.review.className = 'zm-review';
    this.question = node('p', this.review);
    this.cancel = node('button', this.review, 'Cancel');
    this.cancel.onclick = () => this.clearReview();
    node('button', this.review, 'Spend squad scrap').onclick = () => {
      if (this.selected) this.choose(this.selected, true);
    };
    const footer = node('footer', this.panel);
    this.feedback = node('output', footer);
    this.feedback.setAttribute('role', 'status');
    node('button', footer, 'Squad shop').onclick = () => { this.close(); squad(); };
  }

  get isOpen(): boolean { return this.panel.open; }

  update(state: ZombieStateMessage | null): void {
    const old = this.state;
    this.state = state;
    if (!state?.merchant || !state.joined || state.phase === 'over' || state.phase === 'idle' || !waves(state) ||
      old?.merchant?.visit !== state.merchant.visit || old.merchant.site !== state.merchant.site || old.squad.runId !== state.squad.runId) {
      this.close();
      this.nearby = false;
      this.hint.hidden = true;
    }
    if (old?.wave !== state?.wave || old?.phase !== state?.phase || this.hint.hidden) this.distance = -1;
    if (!this.isOpen || !state) return;
    if (state.noticeSeq !== old?.noticeSeq) this.feedback.textContent = ZOMBIE_NOTICES[state.notice] ?? '';
    this.refresh(state);
  }

  frame(p: SimPlayer, snapshot: PlayerSnapshot | null): void {
    const s = this.state;
    const site = s?.merchant && MERCHANT_SITES[s.merchant.site];
    if (!s?.merchant || !site || !s.joined || !waves(s) || s.phase === 'idle' || s.phase === 'over') return;
    const nearby = p.health !== 0 && snapshot?.health !== 0 && !snapshot?.down && merchantInReach(p, s.merchant.site);
    const distance = Math.round(Math.hypot(site.x - p.x, site.z - p.z));
    if (nearby !== this.nearby || distance !== this.distance) {
      this.nearby = nearby;
      this.distance = distance;
      this.hint.disabled = !nearby;
      this.hint.textContent = merchantLabel(s, distance, nearby, this.touch);
      this.hint.hidden = false;
    }
    if (!nearby && this.isOpen) this.close();
    const before = this.gear;
    this.gear = snapshot;
    if (this.isOpen && (before?.owned !== snapshot?.owned || before?.weapon !== snapshot?.weapon || before?.ammo !== snapshot?.ammo)) this.refresh(s);
  }

  show(): boolean {
    if (!this.nearby || !this.state?.merchant) return false;
    this.feedback.textContent = 'One of each per squad. The fight continues.';
    this.clearReview();
    this.refresh(this.state);
    this.panel.showModal();
    return true;
  }

  close(): void {
    if (this.isOpen) this.panel.close();
    this.hint.blur();
    this.selected = undefined;
    this.quotes = [];
  }

  private clearReview(): void {
    this.selected = undefined;
    this.stock.hidden = false;
    this.review.hidden = true;
  }

  private choose(quote: Quote, confirmed = false): void {
    if (!this.isOpen || !this.nearby || (!!this.selected !== confirmed)) return;
    const shared = quote.item.currency === 'scrap';
    const order = currentOrder(quote, this.quotes[quote.order.merchant], shared);
    if (!order) {
      this.clearReview();
      this.feedback.textContent = 'Stock changed. Check the new offer.';
      return;
    }
    if (shared && !confirmed) {
      this.selected = quote;
      this.question.textContent = 'Spend ' + quote.item.price + ' shared scrap on ' + quote.item.name + ' for the squad?';
      this.stock.hidden = true;
      this.review.hidden = false;
      this.cancel.focus();
      return;
    }
    this.clearReview();
    this.feedback.textContent = 'Checking stock…';
    this.send(order);
  }

  private refresh(s: ZombieStateMessage): void {
    const van = s.merchant!;
    this.time.textContent = MERCHANT_SITES[van.site]!.name + ' · Through wave ' + (van.visit + 1);
    this.points.textContent = 'You · ' + s.points.toLocaleString('en-US') + ' points';
    this.scrap.textContent = 'Squad · ' + s.scrap.toLocaleString('en-US') + ' scrap';
    this.quotes = merchantQuotes(s, this.gear);
    if (this.selected && !currentOrder(this.selected, this.quotes[this.selected.order.merchant], true)) {
      this.clearReview();
      this.feedback.textContent = 'Stock changed. Review the new price.';
    }
    this.quotes.forEach(({ item, reason }, i) => {
      const { row, name, detail, buy, price, payer } = this.rows[i]!;
      const shared = item.currency === 'scrap';
      row.toggleAttribute('data-squad', shared);
      name.textContent = item.name;
      detail.textContent = item.detail;
      buy.disabled = !!reason;
      price.data = reason || (shared ? 'Review · ' : 'Buy · ') + item.price;
      payer.textContent = shared ? 'Squad scrap' : 'Your points';
      buy.setAttribute('aria-label', item.name + ' · ' + price.data + ' · ' + payer.textContent);
    });
  }

  dispose(): void {
    this.close();
    this.hint.remove();
    this.panel.remove();
  }
}
