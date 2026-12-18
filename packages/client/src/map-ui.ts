import { cityEventSite, type CityEventSite, type PlayerSnapshot } from '@game/shared';
import { ARENA_EDGE, dropSite, type DropSite, ALL_SUPPLIES, DETAIL_SCALE, SUPPLY_SITES, MERCHANT_SITES, type MerchantState, MIAMI_CHANNEL, MIAMI_RANGE, MIAMI_RANGE_SLACK, MIAMI_SEA, POCKET_ZONE, landBounds, mapPois, miamiDistance, mapRoadGraph, routeTo, type BlockLayout, type Bounds, type Land, type MapPoi, type MiamiBlockout, type Route } from '@game/shared';
import type { MiamiTableLookup } from './miami/miami-tables';
import type { MiamiMapTiles } from './miami/map-tiles';
import { SquadMap } from './squad-map';
import { bakeMap, disposeBake, MAP_COLOURS, type BakedMap } from './map-bake';
import { MAP_SCALE_MIN, clampToRim, fitMiamiView, fitView, formatDistance, hitPoi, minimapPoint, minimapShown, minimapRadius, poiStyle, screenToWorld, worldToScreen, zoomAt, type MapView } from './map-math';

const CSS = `
.mm{position:fixed;left:calc(env(safe-area-inset-left) + 12px);top:calc(env(safe-area-inset-top) + 12px);z-index:11;font:600 11px system-ui,sans-serif;color:#fff;text-shadow:0 0 2px rgba(0,0,0,.9),0 0 2px rgba(0,0,0,.9),0 1px 3px rgba(0,0,0,.8),0 0 12px rgba(0,0,0,.35);transition:opacity .2s;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;touch-action:none}
.mm.off{opacity:0;pointer-events:none}
.mm canvas{display:block;border-radius:50%;border:2px solid rgba(255,255,255,.55);background:#16394f;box-shadow:0 2px 8px rgba(0,0,0,.5)}
.mm-label{max-width:150px;margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mm-hint{margin-top:3px;color:rgba(255,255,255,.82);letter-spacing:.06em}
@media (pointer:coarse){.mm-hint{display:none}}
@media (max-width:420px){.mm{display:none}}
@media (orientation:portrait) and (pointer:coarse){
  .mm.miami{display:block;z-index:21}
  .mm.miami .mm-hint{display:block;text-align:center}
  body:has(.mm.miami:not(.off)) .tc-rotate{background:linear-gradient(transparent 55%,rgba(9,17,23,.82));align-items:flex-end;padding-bottom:calc(env(safe-area-inset-bottom) + 32px);font-size:15px}
}
.mp{position:fixed;inset:0;z-index:25;display:none;background:#0d2433;font:600 14px system-ui,sans-serif;color:#fff;touch-action:none;user-select:none;-webkit-user-select:none}
.mp.on{display:block}
.mp canvas{position:absolute;inset:0;width:100%;height:100%;touch-action:none}
.mp-bar{position:absolute;left:0;right:0;top:0;display:flex;gap:8px;align-items:center;padding:calc(env(safe-area-inset-top) + 8px) calc(env(safe-area-inset-right) + 12px) 8px calc(env(safe-area-inset-left) + 12px);pointer-events:none}
.mp-bar b{font-size:15px;letter-spacing:.1em;margin-right:auto}
.mp-bar button,.mp-chips button{pointer-events:auto;font:inherit;min-height:34px;padding:0 12px;touch-action:manipulation}
.mp-bar button[hidden]{display:none}
.mp-chips{position:absolute;left:0;right:0;bottom:0;display:flex;gap:8px;overflow-x:auto;padding:24px calc(env(safe-area-inset-right) + 12px) calc(env(safe-area-inset-bottom) + 10px) calc(env(safe-area-inset-left) + 12px)}
.mp-chips button{flex:none;white-space:nowrap}
@media (pointer:coarse){.mp-bar button,.mp-chips button{min-height:44px;min-width:44px}}
@media (max-width:480px){
  .mp-bar{gap:5px;flex-wrap:wrap}
  .mp-bar button{padding:0 9px;font-size:13px}
  .mp-bar b{display:none}
  .mp-bar button[aria-label]{margin-left:auto}
  .mp-bar .go{order:1}
}
`;

export interface MapFrame {
  peers?: readonly PlayerSnapshot[];
  x: number;
  z: number;
  /** The camera's heading: the minimap's up. */
  yaw: number;
  driving: boolean;
  speed: number;
}

/** The cash truck on the move (armored-truck): a disc, a glyph and a name. */
export interface TruckMarker {
  x: number;
  z: number;
  colour: string;
  glyph: string;
  /** Shown beside it on the full map. */
  name: string;
}

/**
 * Something on the map that moves or comes and goes, set by the game each frame it changes (setLive): the smuggling
 * run's drop zone (a pulsing circle, `r` metres across), its plane, and its buyer.
 */
export interface LiveMarker {
  kind: 'zone' | 'plane' | 'buyer' | 'aid' | 'ammo' | 'ferry' | 'booth' | 'mechanic' | 'recall';
  x: number;
  z: number;
  r?: number;
}

type SupplySite = (typeof SUPPLY_SITES)[number];
const SUPPLY_LABEL = { aid: 'Health', ammo: 'Ammo', upgrade: 'Upgrade' };

const LIVE_STYLE = {
  ferry: { colour: '#087360', glyph: '⚓' },
  booth: { colour: '#ac5106', glyph: '+' },
  mechanic: { colour: '#ac5106', glyph: 'M' },
  drop: { colour: '#a64a16', glyph: '↓' },
  event: { colour: '#bd6400', glyph: '!' },
  merchant: { colour: '#07565a', glyph: '⇄' },
  recall: { colour: '#842fc0', glyph: '♥' },
  aid: { colour: '#008e82', glyph: '✚' },
  ammo: { colour: '#c56a11', glyph: 'Ⅲ' },
  upgrade: { colour: '#1775bd', glyph: '↑' },
  zone: { colour: '#ff7a1a', glyph: '📦' },
  plane: { colour: '#5a6470', glyph: '✈' },
  buyer: { colour: '#1f9d55', glyph: '💰' },
} as const;

export interface Waypoint {
  x: number;
  z: number;
  name: string;
  /** The place it was set on, when it was one. */
  poi?: string;
  sea?: boolean;
}

/** Delay the citywide fallback on the minimap. The full map can fetch it immediately. */
const MINIMAP_DETAIL_DELAY_MS = 120_000;
const ARRIVE = 10;
const ROUTE_EVERY = 0.5;
const ROUTE_MOVED = 6;
const BOUNTY_COLOUR = '#ffc21a';
const WAYPOINT_COLOUR = '#ff3d6e';
const MINI_FPS = 30;

/**
 * The minimap (a circle top-left that turns with the camera), the full-screen map (M, or the MAP button on a phone:
 * drag to pan, pinch or wheel to zoom, tap a place or a chip to set a waypoint), and the route line along the roads.
 * Client-only: nothing here goes to the server. Drawn from the layout, so it follows the world. dispose() removes it all.
 */
const GLYPH_FONT = 'system-ui,"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';

/** Draws a glyph centred on (x, z) whatever the canvas's current text state is.
 * Emoji ink sits off the em box differently per platform, so centre on the measured ink. */
function fillGlyph(c: CanvasRenderingContext2D, glyph: string, x: number, z: number): void {
  c.textAlign = 'left';
  c.textBaseline = 'alphabetic';
  const m = c.measureText(glyph);
  const inkW = m.actualBoundingBoxLeft + m.actualBoundingBoxRight;
  const inkH = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
  if (inkW > 0 && inkH > 0 && Number.isFinite(inkW + inkH)) {
    c.fillText(glyph, x - (m.actualBoundingBoxRight - m.actualBoundingBoxLeft) / 2, z + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
  } else {
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(glyph, x, z);
  }
}

export class MapUi {
  arena = false;
  private readonly style = document.createElement('style');
  private readonly mini = document.createElement('div');
  private readonly miniCanvas = document.createElement('canvas');
  private readonly miniLabel = document.createElement('div');
  private readonly overlay = document.createElement('div');
  private readonly canvas = document.createElement('canvas');
  private readonly chips = document.createElement('div');
  private readonly clearBtn = document.createElement('button');
  private readonly baked: BakedMap & { tiles: BakedMap[] };
  private readonly miamiLands: Land[];
  private readonly miamiBox: Bounds | null;
  private miami: MiamiMapTiles | null = null;
  private miamiLoad: Promise<typeof import('./miami/map-tiles')> | null = null;
  private miamiSeen = -1;
  private miamiBlockout: MiamiBlockout | null = null;
  private miamiVisible = false;
  /** `?kitmap` (#1348): the kit-type overlay, loaded on demand (enableKitMap); null without the flag. */
  kitMap: import('./miami/kit-map').KitMapOverlay | null = null;
  private disposed = false;
  /** The original city and islands. Miami's tiles have a separate lifetime. */
  private readonly images: BakedMap[];
  private miniTiles: readonly BakedMap[] = [];
  private readonly graph;
  /** Roads on structure (the highway and its ramps), drawn over the baked images: they cross open water. */
  private readonly decks: readonly MapDeck[];
  /** Every pin: the layout's, then real Miami's listed places once their chunk has loaded (loadMiamiPlaces). */
  pois: readonly MapPoi[];
  private miamiPlaces: Promise<unknown> | null = null;
  private readonly cleanups: (() => void)[] = [];
  private readonly chipEls = new Map<string, HTMLButtonElement>();
  private readonly dpr = Math.min(2, window.devicePixelRatio || 1);
  private mm = 104;
  private frame: MapFrame | null = null;
  readonly squad = new SquadMap();
  private view: MapView;
  private miniClock = 0;
  private routeClock = 0;
  private chipClock = 0;
  private routeFrom: { x: number; z: number } | null = null;
  private speed = 0;
  private radius = 70;
  private labels?: typeof import('./map-labels');
  isOpen = false;
  waypoint: Waypoint | null = null;
  /** The player bounty's target, when there is one (set each frame by main): a gold pin on both maps. */
  bounty: { x: number; z: number } | null = null;
  /**
   * The cash truck while it carries bags, set by their systems each frame: drawn over the places, and pinned
   * to the minimap's rim when out of its view so the player can head for them.
   */
  trucks: readonly TruckMarker[] = [];
  route: Route | null = null;
  /** The live markers drawn over the places (setLive). */
  live: readonly LiveMarker[] = [];
  private searched = ALL_SUPPLIES;
  private upgraded = ALL_SUPPLIES;
  private supplies: readonly SupplySite[] = [];
  private delivery: DropSite | undefined;
  private event: CityEventSite | undefined;
  private readonly eventButton = document.createElement('button');
  private readonly supplyButtons = new Map<SupplySite, HTMLButtonElement>();
  private supplyPin: (Waypoint & { site: SupplySite; upgrade: boolean }) | null = null;
  private merchant: (Waypoint & { visit: number; waves: number; label: string; button: HTMLButtonElement }) | null = null;

  /** A route belongs to one visit. Preserve it across sales and wave changes, clear it on departure. */
  setMerchant(state: MerchantState | null | undefined, wavesLeft = 0): void {
    const site = state && MERCHANT_SITES[state.site];
    const pin = this.merchant;
    if (pin && (!site || pin.visit !== state?.visit || pin.x !== site.x || pin.z !== site.z)) {
      if (this.waypoint === pin) this.setWaypoint(null);
      pin.button.remove();
      this.merchant = null;
    }
    if (!state || !site || this.merchant?.waves === wavesLeft) return;
    this.merchant ??= {
      x: site.x, z: site.z, visit: state.visit, name: 'Merchant · ' + site.name,
      waves: 0, label: '', button: this.button('', () => this.selectMerchant()),
    };
    this.merchant.waves = wavesLeft;
    this.merchant.label = `Merchant · ${wavesLeft} wave${wavesLeft === 1 ? '' : 's'} left`;
    if (this.isOpen) this.updateChips();
  }

  private selectMerchant(): void {
    this.setWaypoint(this.waypoint === this.merchant ? null : this.merchant);
  }

  get supplyTarget(): SupplySite | undefined {
    return this.waypoint === this.supplyPin ? this.supplyPin?.site : undefined;
  }

  private supplyKind(site: SupplySite) {
    return this.searched & (1 << SUPPLY_SITES.indexOf(site)) ? 'upgrade' : site.kind;
  }

  private selectSupply(site: SupplySite): void {
    const kind = this.supplyKind(site);
    const name = site.name + ' · ' + SUPPLY_LABEL[kind];
    this.supplyPin = this.supplyTarget === site ? null : { x: site.x, z: site.z, name, site, upgrade: kind === 'upgrade' };
    this.setWaypoint(this.supplyPin);
  }

  private selectEvent(): void {
    if (this.event) this.setWaypoint(this.waypoint === this.event ? null : this.event);
  }

  /** A case pin ends on search. An upgrade pin survives a restock until the squad finishes that upgrade. */
  setSupplies(searched: number, upgraded = ALL_SUPPLIES, drop?: number, eventSite?: number): void {
    this.delivery = drop ? dropSite(drop) : undefined;
    const event = eventSite ? cityEventSite(eventSite) : undefined;
    if (this.searched === searched && this.upgraded === upgraded && this.event === event) return;
    if (this.event !== event) {
      if (this.waypoint === this.event) this.setWaypoint(null);
      this.event = event;
      this.eventButton.remove();
      if (event) {
        this.eventButton.textContent = '! City event · ' + event.name;
        this.eventButton.onclick = () => this.selectEvent();
        this.eventButton.classList.remove('on');
      }
    }
    this.searched = searched;
    this.upgraded = upgraded;
    this.supplies = SUPPLY_SITES.filter((_, i) => !(searched & upgraded & (1 << i)));
    const pin = this.supplyPin;
    if (pin && ((pin.upgrade ? upgraded : searched) & (1 << SUPPLY_SITES.indexOf(pin.site)))) {
      if (this.waypoint === pin) this.setWaypoint(null);
      this.supplyPin = null;
    }
    for (const [site, button] of this.supplyButtons) {
      if (this.supplies.includes(site)) continue;
      button.remove();
      this.supplyButtons.delete(site);
    }
    for (const site of this.supplies) {
      if (this.supplyButtons.has(site)) continue;
      const button = document.createElement('button');
      button.onclick = () => this.selectSupply(site);
      this.supplyButtons.set(site, button);
    }
    if (this.isOpen) this.updateChips();
  }

  constructor(private readonly layout: BlockLayout, private readonly lookup?: MiamiTableLookup) {
    this.style.textContent = CSS;
    document.head.appendChild(this.style);
    this.baked = bakeMap(layout, 2);
    this.miamiLands = layout.lands.filter((l) => l.zone === 'miami');
    this.miamiBox = this.miamiLands.length ? landBounds(this.miamiLands) : null;
    this.images = [this.baked, ...this.baked.tiles];
    this.graph = mapRoadGraph(layout);
    this.decks = mapDecks(layout);
    this.pois = mapPois(layout);
    this.view = fitView(layout.bounds, innerWidth, innerHeight);

    this.mini.className = 'mm off';
    this.miniLabel.className = 'mm-label';
    const hint = document.createElement('div');
    hint.className = 'mm-hint';
    hint.textContent = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches ? 'MAP' : 'M · MAP';
    this.mini.setAttribute('aria-label', 'Open the full map');
    this.mini.append(this.miniCanvas, this.miniLabel, hint);
    this.sizeMini();

    this.overlay.className = 'mp';
    const bar = document.createElement('div');
    bar.className = 'mp-bar';
    const title = document.createElement('b');
    title.textContent = 'MAP';
    const me = this.button('Me', () => this.centreOnPlayer());
    const fit = this.button('Whole map', () => { this.view = fitView(this.layout.bounds, this.canvas.clientWidth, this.canvas.clientHeight); });
    this.clearBtn.textContent = 'Clear waypoint';
    this.clearBtn.className = 'go';
    this.clearBtn.hidden = true;
    this.clearBtn.onclick = () => this.setWaypoint(null);
    const close = this.button('✕', () => this.toggle(false));
    close.setAttribute('aria-label', 'Close map');
    bar.append(title, me, fit);
    if (this.miamiBox) {
      const box = this.miamiBox;
      bar.append(this.button('Miami', () => {
        this.view = fitMiamiView(box, this.canvas.clientWidth, this.canvas.clientHeight);
      }));
    }
    bar.append(this.clearBtn, close);
    this.chips.className = 'mp-chips';
    this.overlay.append(this.canvas, bar, this.chips);
    document.body.append(this.mini, this.overlay);
    this.buildChips();

    const on = <T extends EventTarget>(t: T, type: string, fn: (e: never) => void, opts?: AddEventListenerOptions): void => {
      t.addEventListener(type, fn as EventListener, opts);
      this.cleanups.push(() => t.removeEventListener(type, fn as EventListener, opts));
    };
    on(window, 'keydown', (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === 'KeyM' && !e.repeat) this.toggle();
      else if (e.code === 'Escape' && this.isOpen) this.toggle(false);
    });
    on(window, 'resize', () => this.sizeMini());
    // Tapping the minimap opens the map (a phone has no M key).
    on(this.mini, 'pointerdown', (e: PointerEvent) => { e.stopPropagation(); this.toggle(true); });
    this.bindGestures(on);
  }

  /** A small DOM button for the map bar. */
  private button(label: string, fn: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = fn;
    return b;
  }

  private sizeMini(): void {
    this.mm = innerHeight < 430 ? 92 : 112;
    this.miniCanvas.width = this.miniCanvas.height = Math.round(this.mm * this.dpr);
    this.miniCanvas.style.width = this.miniCanvas.style.height = `${this.mm}px`;
    document.documentElement.style.setProperty('--mm', `${this.mm + 22}px`);
  }

  /** The lazy blockout can arrive before or after either map first shows Miami. */
  addMiamiBlockout(d: MiamiBlockout): void {
    if (!this.miamiBox) return;
    this.miamiBlockout = d;
    this.miami?.setBlockout(d);
    this.kitMap?.setBlockout(d);
  }

  /** `?kitmap` (#1348): colour real Miami's footprints by kit type. The module is fetched only when this is called. */
  enableKitMap(lookup: import('./miami/miami-tables').MiamiTableLookup): void {
    if (!this.miamiBox || this.kitMap) return;
    void import('./miami/kit-map').then(({ KitMapOverlay }) => {
      if (this.disposed || this.kitMap) return;
      this.kitMap = new KitMapOverlay(lookup, this.overlay, this.canvas, () => this.view);
      this.kitMap.setBlockout(this.miamiBlockout);
    });
  }

  private freeMiamiTiles(): void {
    this.miniTiles = [];
    this.miamiLoad = null;
    this.miamiSeen = -1;
    this.miami?.clear();
    this.miami = null;
  }

  /** Replaces the live markers (the smuggling run's zone, plane and buyer). */
  setLive(markers: readonly LiveMarker[]): void {
    this.live = markers;
  }

  /** How strongly a zone's ring shows now: it pulses about once a second. */
  private pulse(): number {
    return 0.55 + 0.45 * Math.sin(performance.now() / 160);
  }

  /** A live marker's disc and glyph at (x, y), `r` the disc's radius. */
  private liveIcon(c: CanvasRenderingContext2D, kind: keyof typeof LIVE_STYLE, x: number, y: number, r: number): void {
    const st = LIVE_STYLE[kind];
    this.disc(c, x, y, r, st.colour);
    c.font = `${r * 1.25}px ${GLYPH_FONT}`;
    c.fillStyle = '#fff';
    fillGlyph(c, st.glyph, x, y);
  }

  /** A zone's ring and wash, `r` its radius on the canvas. */
  private zoneRing(c: CanvasRenderingContext2D, x: number, y: number, r: number, line: number): void {
    const a = this.pulse();
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fillStyle = `rgba(255,122,26,${(0.16 * a).toFixed(3)})`;
    c.fill();
    c.lineWidth = line;
    c.strokeStyle = `rgba(255,150,60,${(0.55 + 0.45 * a).toFixed(3)})`;
    c.stroke();
  }

  toggle(open = !this.isOpen): void {
    if (open === this.isOpen) return;
    this.isOpen = open;
    this.miami?.pause();
    if (!open) this.miniClock = 1 / MINI_FPS;
    this.overlay.classList.toggle('on', open);
    if (open) {
      // Controls and icons stay usable during the first full-map label download.
      if (!this.labels) void import('./map-labels').then((m) => { this.labels = m; this.style.textContent = CSS + m.panelSkin; }).catch((e) => console.warn('Map labels unavailable', e));
      document.exitPointerLock?.();
      this.sizeCanvas();
      const f = this.frame;
      // On a supply run, show the nearby storefronts at a readable scale.
      const scale = this.supplies.length ? Math.max(1.1, Math.min(4, this.canvas.clientWidth / 145, (this.canvas.clientHeight - 110) / 155)) : 1.1;
      this.view = f ? { cx: f.x, cz: f.z, scale } : fitView(this.layout.bounds, this.canvas.clientWidth, this.canvas.clientHeight);
      if (this.waypoint) this.fitBoth();
      this.updateChips();
    }
  }

  setWaypoint(w: Waypoint | null): void {
    this.waypoint = w;
    this.route = null;
    this.routeFrom = null;
    this.routeClock = ROUTE_EVERY;
    this.clearBtn.hidden = !w;
    this.eventButton.classList.toggle('on', this.event === w);
    for (const [id, el] of this.chipEls) el.classList.toggle('on', !!w && w.poi === id);
    for (const [site, el] of this.supplyButtons) el.classList.toggle('on', this.supplyTarget === site);
    this.merchant?.button.classList.toggle('on', this.waypoint === this.merchant);
    if (w && this.isOpen) this.fitBoth();
    this.refreshRoute();
  }

  /** Waypoint to a place by its id; returns false for an id the layout lacks. */
  setWaypointTo(id: string): boolean {
    const p = this.pois.find((q) => q.id === id);
    if (!p) return false;
    this.setWaypoint({ x: p.x, z: p.z, name: p.name, poi: p.id, ...(p.sea ? { sea: true } : {}) });
    return true;
  }

  private centreOnPlayer(): void {
    if (this.frame) this.view = { ...this.view, cx: this.frame.x, cz: this.frame.z };
  }

  /** A view with the player and the waypoint both on screen. */
  private fitBoth(): void {
    const w = this.waypoint;
    if (!w) return;
    const f = this.frame ?? { x: w.x, z: w.z };
    const pad = 30;
    this.view = fitView(
      { west: Math.min(f.x, w.x) - pad, east: Math.max(f.x, w.x) + pad, north: Math.min(f.z, w.z) - pad, south: Math.max(f.z, w.z) + pad },
      this.canvas.clientWidth || innerWidth,
      this.canvas.clientHeight || innerHeight,
      70,
    );
    this.view.scale = Math.min(this.view.scale, 3);
  }

  private buildChips(): void {
    this.chips.textContent = '';
    this.chipEls.clear();
    for (const p of this.pois) {
      const b = document.createElement('button');
      b.dataset.poi = p.id;
      b.onclick = () => (this.waypoint?.poi === p.id ? this.setWaypoint(null) : this.setWaypointTo(p.id));
      this.chips.appendChild(b);
      this.chipEls.set(p.id, b);
    }
  }

  /** Chips nearest first, each with its distance from the player. */
  private updateChips(): void {
    const f = this.frame;
    if (this.event) this.chips.appendChild(this.eventButton);
    if (this.merchant) {
      const m = this.merchant;
      const distance = f ? ' · ' + formatDistance(Math.hypot(m.x - f.x, m.z - f.z)) : '';
      m.button.textContent = LIVE_STYLE.merchant.glyph + ' ' + m.label + distance;
      this.chips.appendChild(m.button);
    }
    // Put remaining cases and upgrades first, even where several shops overlap.
    for (const site of this.supplies) {
      const el = this.supplyButtons.get(site)!;
      const kind = this.supplyKind(site);
      const distance = f ? ' · ' + formatDistance(Math.hypot(site.x - f.x, site.z - f.z)) : '';
      el.textContent = LIVE_STYLE[kind].glyph + ' ' + SUPPLY_LABEL[kind] + ' · ' + site.name + distance;
      this.chips.appendChild(el);
    }
    const list = this.pois.map((p) => ({ p, d: f ? Math.hypot(p.x - f.x, p.z - f.z) : 0 }));
    if (f) list.sort((a, b) => a.d - b.d);
    for (const { p, d } of list) {
      const el = this.chipEls.get(p.id);
      if (!el) continue;
      el.textContent = `${poiStyle(p).glyph} ${p.name}${f ? ` · ${formatDistance(d)}` : ''}`;
      el.classList.toggle('on', this.waypoint?.poi === p.id);
      this.chips.appendChild(el);
    }
  }

  private sizeCanvas(): void {
    const w = Math.round(this.canvas.clientWidth * this.dpr);
    const h = Math.round(this.canvas.clientHeight * this.dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  /** Pan with one finger, pinch with two, wheel to zoom, tap a place for its waypoint. */
  private bindGestures(on: (t: EventTarget, type: string, fn: (e: never) => void, opts?: AddEventListenerOptions) => void): void {
    const pointers = new Map<number, { x: number; y: number }>();
    let downAt = 0;
    let travelled = 0;
    let lastDist = 0;
    const local = (e: { clientX: number; clientY: number }): { x: number; y: number } => {
      const r = this.canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const size = (): [number, number] => [this.canvas.clientWidth, this.canvas.clientHeight];
    on(this.canvas, 'pointerdown', (e: PointerEvent) => {
      this.canvas.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, local(e));
      if (pointers.size === 1) { downAt = performance.now(); travelled = 0; }
      if (pointers.size === 2) { const [a, b] = [...pointers.values()]; lastDist = Math.hypot(a!.x - b!.x, a!.y - b!.y); travelled = 99; }
    });
    on(this.canvas, 'pointermove', (e: PointerEvent) => {
      const prev = pointers.get(e.pointerId);
      if (!prev) return;
      const now = local(e);
      pointers.set(e.pointerId, now);
      const [w, h] = size();
      if (pointers.size === 1) {
        travelled += Math.hypot(now.x - prev.x, now.y - prev.y);
        this.view = { ...this.view, cx: this.view.cx - (now.x - prev.x) / this.view.scale, cz: this.view.cz - (now.y - prev.y) / this.view.scale };
      } else if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const dist = Math.hypot(a!.x - b!.x, a!.y - b!.y);
        if (lastDist > 0 && dist > 0) this.view = zoomAt(this.view, w, h, (a!.x + b!.x) / 2, (a!.y + b!.y) / 2, dist / lastDist);
        lastDist = dist;
      }
    });
    const up = (e: PointerEvent): void => {
      const was = pointers.get(e.pointerId);
      pointers.delete(e.pointerId);
      if (!was || pointers.size > 0 || e.type === 'pointercancel') return;
      if (travelled < 8 && performance.now() - downAt < 600) this.tap(was.x, was.y);
    };
    on(this.canvas, 'pointerup', up);
    on(this.canvas, 'pointercancel', up);
    on(this.canvas, 'wheel', (e: WheelEvent) => {
      e.preventDefault();
      const p = local(e);
      const [w, h] = size();
      this.view = zoomAt(this.view, w, h, p.x, p.y, Math.exp(-e.deltaY * 0.0015));
    }, { passive: false });
  }

  // At phone fit the original city can be only a few pixels across. Keep hidden icons out of hit testing too.
  private get miamiOverview(): boolean {
    return this.view.minScale !== undefined && this.view.scale < MAP_SCALE_MIN && this.view.cz < MIAMI_CHANNEL.south;
  }

  private get fullMapPois(): readonly MapPoi[] {
    const overview = this.miamiOverview;
    // Real Miami's hotels, venues and landmarks crowd each other until zoomed in (the picked one always shows).
    const detail = this.view.scale >= DETAIL_SCALE;
    if (!overview && (detail || !this.pois.some((p) => p.detail))) return this.pois;
    return this.pois.filter((p) => (!overview || p.z <= MIAMI_CHANNEL.south) && (detail || !p.detail || this.waypoint?.poi === p.id));
  }

  /** Real Miami's listed places (landmarks, venues, marinas, parks, islands) come with their own chunk, once Miami is in view. */
  private loadMiamiPlaces(): void {
    if (this.miamiPlaces) return;
    this.miamiPlaces = import('@game/shared/miami-places').then(({ miamiListedPois }) => {
      if (this.disposed) return;
      const known = new Set(this.pois.map((p) => p.id));
      this.pois = [...this.pois, ...miamiListedPois(this.layout).filter((p) => !known.has(p.id))];
      this.buildChips();
      this.updateChips();
    }).catch((e: unknown) => {
      this.miamiPlaces = null;
      console.warn('Miami places unavailable', e);
    });
  }

  private tap(sx: number, sy: number): void {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (this.event && hitPoi([this.event], this.view, w, h, sx, sy, 16)) {
      this.selectEvent();
      return;
    }
    if (this.merchant) {
      const s = worldToScreen(this.view, w, h, this.merchant.x, this.merchant.z);
      if (Math.hypot(s.x - sx, s.z - sy) < 18) {
        this.selectMerchant();
        return;
      }
    }
    const site = hitPoi(this.supplies, this.view, w, h, sx, sy, 16);
    if (site) {
      this.selectSupply(site);
      return;
    }
    const poi = hitPoi(this.fullMapPois, this.view, w, h, sx, sy, 24);
    if (poi) {
      if (this.waypoint?.poi === poi.id) this.setWaypoint(null);
      else this.setWaypointTo(poi.id);
      return;
    }
    // On the waypoint's own pin: take it off. Elsewhere on the map: a pin of the player's own.
    if (this.waypoint) {
      const s = worldToScreen(this.view, w, h, this.waypoint.x, this.waypoint.z);
      if (Math.hypot(s.x - sx, s.z - sy) < 24) { this.setWaypoint(null); return; }
    }
    const at = screenToWorld(this.view, w, h, sx, sy);
    this.setWaypoint({ x: Math.round(at.x), z: Math.round(at.z), name: 'Waypoint' });
  }

  private refreshRoute(): void {
    const f = this.frame;
    const w = this.waypoint;
    if (!f || !w) { this.route = null; return; }
    this.route = routeTo(this.graph, { x: f.x, z: f.z }, w);
    this.routeFrom = { x: f.x, z: f.z };
  }

  /** Once per frame with the local player (null when there is none yet). */
  update(frame: MapFrame | null, dt: number): void {
    this.frame = frame;
    const f = frame;
    // In the pocket rooms (the casino and the towers' floors stand off the map) there is nothing to draw.
    const inside = !!f && minimapShown(f.x, f.z, POCKET_ZONE);
    this.mini.classList.toggle('off', !inside);
    if (f) this.speed = f.speed;

    if (f && this.waypoint) {
      this.routeClock += dt;
      const moved = this.routeFrom ? Math.hypot(f.x - this.routeFrom.x, f.z - this.routeFrom.z) : Infinity;
      if (this.routeClock >= ROUTE_EVERY && moved > (this.route ? ROUTE_MOVED : 0)) { this.routeClock = 0; this.refreshRoute(); }
      if (inside && !this.supplyTarget && this.waypoint !== this.event && this.waypoint !== this.merchant && Math.hypot(f.x - this.waypoint.x, f.z - this.waypoint.z) < ARRIVE) this.setWaypoint(null);
    }
    const label = this.waypoint && f ? `${this.waypoint.name} · ${formatDistance(Math.hypot(f.x - this.waypoint.x, f.z - this.waypoint.z))}` : '';
    if (this.miniLabel.textContent !== label) this.miniLabel.textContent = label;

    if (inside && f) {
      const target = minimapRadius(this.speed, f.driving);
      this.radius += (target - this.radius) * Math.min(1, dt * 3);
      this.miniClock += dt;
      // The opaque full map covers the minimap. Give the visible view all six tile slots.
      if (!this.isOpen && this.miniClock >= 1 / MINI_FPS) { this.miniClock = 0; this.drawMini(f); }
    }
    if (this.isOpen) {
      this.chipClock += dt;
      if (this.chipClock > 1) { this.chipClock = 0; this.updateChips(); }
      this.drawFull();
    } else if (!inside) {
      this.miamiVisible = false;
    }
    if (!this.miamiVisible && (this.miami || this.miamiLoad)) {
      this.miami?.pause();
      const limit = MIAMI_RANGE + MIAMI_RANGE_SLACK;
      if (f && miamiDistance(f.x, f.z, limit + 1) > limit) this.freeMiamiTiles();
    }
  }

  /** Only a view over Miami asks for the tile baker, coast rings and crossings. */
  private miamiImages(view: Bounds, pixelsPerMetre: number, fullMap = true): readonly BakedMap[] {
    this.miamiVisible = !!this.miamiBox && [MIAMI_SEA, MIAMI_CHANNEL].some((b) =>
      view.east > b.west && view.west < b.east && view.south > b.north && view.north < b.south);
    if (!this.miamiVisible) return [];
    this.loadMiamiPlaces();
    if (this.miamiSeen < 0) this.miamiSeen = performance.now();
    if (this.miami) {
      const allowFallback = performance.now() - this.miamiSeen > MINIMAP_DETAIL_DELAY_MS;
      return this.miami.images(view, pixelsPerMetre, fullMap ? 'full' : allowFallback ? 'district-or-full' : 'district');
    }
    if (!this.miamiLoad) {
      const load = this.miamiLoad = import('./miami/map-tiles');
      void load.then(({ MiamiMapTiles }) => {
        if (this.miamiLoad !== load) return; // Disposed or left range while loading.
        this.miami = new MiamiMapTiles(this.miamiLands, this.miamiBlockout, this.lookup);
      }).catch((e: unknown) => {
        if (this.miamiLoad !== load) return;
        this.miamiLoad = null;
        console.warn('Miami map failed to load', e);
      });
    }
    return [];
  }

  /** North-up, beneath the aircraft. Reuse only imagery the minimap already requested. */
  drawCockpitMap(c: CanvasRenderingContext2D, x: number, z: number, size: number): boolean {
    const reach = Math.min(this.radius, 310);
    if (reach <= 0) return false;
    const px = size / (2 * reach);
    c.save();
    c.scale(px, px);
    c.translate(-x, -z);
    let ready = false;
    for (const images of [this.images, this.miniTiles]) {
      for (const b of images) {
        const w = b.canvas.width / b.scale;
        const h = b.canvas.height / b.scale;
        if (!w || !h || b.x0 > x + reach || b.z0 > z + reach || b.x0 + w < x - reach || b.z0 + h < z - reach) continue;
        c.drawImage(b.canvas, b.x0, b.z0, w, h);
        ready = true;
      }
    }
    strokeDecks(c, this.decks, 1 / px);
    c.restore();
    return ready;
  }

  private drawMini(f: MapFrame): void {
    this.miamiVisible = false;
    const c = this.miniCanvas.getContext('2d');
    if (!c) return;
    const size = this.miniCanvas.width;
    const half = size / 2;
    const px = (this.mm / 2 / this.radius) * this.dpr; // canvas px per metre
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, size, size);
    c.save();
    c.translate(half, half);
    c.rotate(f.yaw);
    c.imageSmoothingQuality = 'high';
    // Only the images under the minimap (its view's radius, turned any way: up to √2 of the half-width).
    const reach = (half * Math.SQRT2) / px;
    const miami = this.miamiImages({ west: f.x - reach, east: f.x + reach, north: f.z - reach, south: f.z + reach }, px / this.dpr, false);
    this.miniTiles = miami;
    this.mini.classList.toggle('miami', this.miamiVisible);
    for (const b of miami.length ? this.images.concat(miami) : this.images) {
      if (b.x0 > f.x + reach || b.z0 > f.z + reach || b.x0 + b.canvas.width / b.scale < f.x - reach || b.z0 + b.canvas.height / b.scale < f.z - reach) continue;
      const k = px / b.scale;
      c.save();
      c.scale(k, k);
      c.translate(-(f.x - b.x0) * b.scale, -(f.z - b.z0) * b.scale);
      // Rotated, filtered tile edges need a half-device-pixel overlap to avoid a hairline.
      if (miami.includes(b)) c.drawImage(b.canvas, 0, 0, b.canvas.width + 0.5 / k, b.canvas.height + 0.5 / k);
      else c.drawImage(b.canvas, 0, 0);
      c.restore();
    }
    c.save();
    c.scale(px, px);
    c.translate(-f.x, -f.z);
    strokeDecks(c, this.decks, 1 / px);
    c.restore();
    c.restore();

    const project = (x: number, z: number): { x: number; z: number } => minimapPoint(x, z, f.x, f.z, f.yaw, px);
    c.save();
    c.translate(half, half);
    if (this.arena) {
      c.beginPath();
      for (const [x, z] of ARENA_EDGE) {
        const pt = project(x, z);
        c.lineTo(pt.x, pt.z);
      }
      c.closePath();
      c.strokeStyle = '#ff823d';
      c.lineWidth = 2.5 * this.dpr;
      c.stroke();
    }
    // Route line.
    if (this.route && this.route.points.length > 1) {
      this.strokeRoute(c, this.route, project, 3.2 * this.dpr, 1.2 * this.dpr);
    }
    // Places.
    const rim = half - 7 * this.dpr;
    const icon = 7 * this.dpr;
    if (!this.arena) for (const p of this.pois) {
      const s = project(p.x, p.z);
      if (Math.hypot(s.x, s.z) > rim) continue;
      this.disc(c, s.x, s.z, icon, poiStyle(p).colour);
      c.font = `${icon * 1.25}px ${GLYPH_FONT}`;
      c.fillStyle = '#fff';
      fillGlyph(c, poiStyle(p).glyph, s.x, s.z);
    }
    // The cash truck, pinned to the rim when out of sight.
    for (const m of this.trucks) {
      const { pt, clamped } = clampToRim(project(m.x, m.z), rim);
      this.disc(c, pt.x, pt.z, (clamped ? 6 : 8) * this.dpr, m.colour);
      c.font = `${icon * (clamped ? 1 : 1.25)}px ${GLYPH_FONT}`;
      c.fillStyle = '#fff';
      fillGlyph(c, m.glyph, pt.x, pt.z);
    }
    // The smuggling run: the zone's ring (or a disc on the rim when it's off the minimap), the plane, the buyer.
    for (const m of this.live) {
      const s = project(m.x, m.z);
      const { pt, clamped } = clampToRim(s, rim);
      if (m.kind === 'zone' && m.r) {
        const r = m.r * px;
        if (Math.hypot(s.x, s.z) - r < rim) this.zoneRing(c, s.x, s.z, r, 2 * this.dpr);
        if (clamped) this.liveIcon(c, m.kind, pt.x, pt.z, 6 * this.dpr);
        continue;
      }
      if (m.kind === 'plane' && clamped) continue;
      this.liveIcon(c, m.kind, pt.x, pt.z, (clamped ? 6 : 7) * this.dpr);
    }
    // Distant shops would all crowd the same point on the rim. The HUD indicates the closest.
    for (const site of this.supplies) {
      const s = project(site.x, site.z);
      if (s.x * s.x + s.z * s.z < rim * rim) this.liveIcon(c, this.supplyKind(site), s.x, s.z, 7 * this.dpr);
    }
    if (this.delivery) {
      const { pt } = clampToRim(project(this.delivery.x, this.delivery.z), rim);
      this.liveIcon(c, 'drop', pt.x, pt.z, 9 * this.dpr);
    }
    if (this.event) {
      const { pt } = clampToRim(project(this.event.x, this.event.z), rim);
      this.liveIcon(c, 'event', pt.x, pt.z, 9 * this.dpr);
    }
    // The waypoint, pinned to the rim when it is out of sight.
    if (this.waypoint && this.waypoint !== this.merchant) {
      const { pt, clamped } = clampToRim(project(this.waypoint.x, this.waypoint.z), rim);
      this.disc(c, pt.x, pt.z, (clamped ? 5 : 6) * this.dpr, WAYPOINT_COLOUR);
    }
    if (this.merchant) {
      const { pt } = clampToRim(project(this.merchant.x, this.merchant.z), rim - 3 * this.dpr);
      this.liveIcon(c, 'merchant', pt.x, pt.z, 9 * this.dpr);
    }
    // The bounty target, pinned to the rim when out of range.
    if (this.bounty) {
      const { pt, clamped } = clampToRim(project(this.bounty.x, this.bounty.z), rim);
      this.disc(c, pt.x, pt.z, (clamped ? 5 : 6.5) * this.dpr, BOUNTY_COLOUR);
      c.font = `700 ${7 * this.dpr}px system-ui,sans-serif`;
      c.fillStyle = '#2a1a00';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('$', pt.x, pt.z + 0.5 * this.dpr);
    }
    // North, and the player (always facing up).
    const n = project(f.x, f.z - 1000);
    const nd = Math.hypot(n.x, n.z) || 1;
    c.font = `700 ${9 * this.dpr}px system-ui,sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = '#fff';
    c.strokeStyle = 'rgba(0,0,0,.7)';
    c.lineWidth = 2 * this.dpr;
    const nx = (n.x / nd) * (half - 7 * this.dpr);
    const nz = (n.z / nd) * (half - 7 * this.dpr);
    { c.strokeText('N', nx, nz); c.fillText('N', nx, nz); }
    if (f.peers) this.squad.mini(c, f.peers, project, half, this.dpr);
    this.arrow(c, 0, 0, 0, 6 * this.dpr);
    c.restore();
  }

  private disc(c: CanvasRenderingContext2D, x: number, y: number, r: number, colour: string): void {
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fillStyle = colour;
    c.fill();
    c.lineWidth = Math.max(1, r * 0.18);
    c.strokeStyle = 'rgba(255,255,255,.9)';
    c.stroke();
  }

  /** The player's marker: a chevron pointing along `angle` (0 = up). */
  private arrow(c: CanvasRenderingContext2D, x: number, y: number, angle: number, r: number): void {
    c.save();
    c.translate(x, y);
    c.rotate(angle);
    c.beginPath();
    c.moveTo(0, -r * 1.3);
    c.lineTo(r, r);
    c.lineTo(0, r * 0.45);
    c.lineTo(-r, r);
    c.closePath();
    c.fillStyle = '#fff';
    c.strokeStyle = '#10202b';
    c.lineWidth = Math.max(1.5, r * 0.28);
    c.lineJoin = 'round';
    c.stroke();
    c.fill();
    c.restore();
  }

  /** A route as a dark casing under a bright line; the off-road ends are dashed. */
  private strokeRoute(c: CanvasRenderingContext2D, route: Route, to: (x: number, z: number) => { x: number; z: number }, width: number, casing: number): void {
    c.lineCap = 'round';
    c.lineJoin = 'round';
    const pts = route.points.map((p) => to(p.x, p.z));
    const run = (from: number, end: number): void => {
      c.beginPath();
      c.moveTo(pts[from]!.x, pts[from]!.z);
      for (let i = from + 1; i <= end; i++) c.lineTo(pts[i]!.x, pts[i]!.z);
    };
    // Group consecutive segments with the same on/off-road flag.
    let i = 0;
    while (i < route.off.length) {
      let j = i;
      while (j + 1 < route.off.length && route.off[j + 1] === route.off[i]) j++;
      const dashed = route.off[i]!;
      c.setLineDash(dashed ? [width * 1.6, width * 1.4] : []);
      run(i, j + 1);
      c.strokeStyle = 'rgba(0,0,0,.65)';
      c.lineWidth = width + casing * 2;
      if (!dashed) c.stroke();
      run(i, j + 1);
      c.strokeStyle = WAYPOINT_COLOUR;
      c.lineWidth = width;
      c.stroke();
      i = j + 1;
    }
    c.setLineDash([]);
  }

  private drawFull(): void {
    this.sizeCanvas();
    const c = this.canvas.getContext('2d');
    if (!c) return;
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    const v = this.view;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.fillStyle = '#16394f';
    c.fillRect(0, 0, w, h);
    c.imageSmoothingQuality = 'high';
    const tl = screenToWorld(v, w, h, 0, 0);
    const br = screenToWorld(v, w, h, w, h);
    for (const b of this.images) {
      const o = worldToScreen(v, w, h, b.x0, b.z0);
      const k = v.scale / b.scale;
      c.drawImage(b.canvas, o.x, o.z, b.canvas.width * k, b.canvas.height * k);
    }
    // Snap both sides of each shared boundary to the same device pixel at fractional zooms.
    const snap = (n: number) => Math.round(n * this.dpr) / this.dpr;
    for (const b of this.miamiImages({ west: tl.x, east: br.x, north: tl.z, south: br.z }, v.scale)) {
      const from = worldToScreen(v, w, h, b.x0, b.z0);
      const to = worldToScreen(v, w, h, b.x0 + b.canvas.width / b.scale, b.z0 + b.canvas.height / b.scale);
      c.drawImage(b.canvas, snap(from.x), snap(from.z), snap(to.x) - snap(from.x), snap(to.z) - snap(from.z));
    }
    this.kitMap?.draw(c, v, w, h);
    if (this.decks.length) {
      const o = worldToScreen(v, w, h, 0, 0);
      c.save();
      c.translate(o.x, o.z);
      c.scale(v.scale, v.scale);
      if (this.layout.highways?.length) this.labels?.drawChannel(c, v.scale);
      strokeDecks(c, this.decks, 1 / v.scale);
      c.restore();
      if (this.layout.highways?.length) this.labels?.drawChannelName(c, v, w, h);
    }

    if (!this.miamiOverview) this.labels?.drawDistricts(c, v, w, h, this.layout.lands);

    if (this.route && this.route.points.length > 1) this.strokeRoute(c, this.route, (x, z) => { const s = worldToScreen(v, w, h, x, z); return { x: s.x, z: s.z }; }, 4, 1.5);

    c.textAlign = 'center';
    c.textBaseline = 'middle';
    // The picked place first, so its label is never the one that gives way.
    const order = [...this.fullMapPois].sort((a, b) => Number(this.waypoint?.poi === b.id) - Number(this.waypoint?.poi === a.id));
    const icons: { p: MapPoi; x: number; z: number }[] = [];
    const ir = v.scale < 0.8 ? 11 : 15;
    for (const p of order) {
      const s = worldToScreen(v, w, h, p.x, p.z);
      if (s.x < -30 || s.x > w + 30 || s.z < -30 || s.z > h + 30) continue;
      icons.push({ p, x: s.x, z: s.z });
    }
    this.labels?.drawLabels(c, icons, ir, v.scale, this.waypoint?.poi);
    // Icons over the labels, so a crowd of places still shows each one.
    const r = ir;
    for (const { p, x, z } of icons) {
      const st = poiStyle(p);
      this.disc(c, x, z, r, st.colour);
      c.font = `${r + 1}px ${GLYPH_FONT}`;
      c.fillStyle = '#fff';
      fillGlyph(c, st.glyph, x, z);
    }
    if (this.bounty) {
      const s = worldToScreen(v, w, h, this.bounty.x, this.bounty.z);
      c.beginPath();
      c.arc(s.x, s.z, 11, 0, Math.PI * 2);
      c.fillStyle = BOUNTY_COLOUR;
      c.fill();
      c.strokeStyle = '#fff';
      c.lineWidth = 2;
      c.stroke();
      c.font = '800 14px system-ui,sans-serif';
      c.fillStyle = '#2a1a00';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('$', s.x, s.z + 1);
    }
    for (const m of this.trucks) {
      const s = worldToScreen(v, w, h, m.x, m.z);
      this.disc(c, s.x, s.z, r + 2, m.colour);
      c.font = `${r + 1}px ${GLYPH_FONT}`;
      c.fillStyle = '#fff';
      fillGlyph(c, m.glyph, s.x, s.z);
      c.font = '700 12px system-ui,sans-serif';
      c.strokeStyle = 'rgba(0,0,0,.8)';
      c.lineWidth = 3;
      c.strokeText(m.name, s.x, s.z + r + 14);
      c.fillStyle = '#ffd27a';
      c.fillText(m.name, s.x, s.z + r + 14);
    }
    for (const site of this.supplies) {
      const s = worldToScreen(v, w, h, site.x, site.z);
      this.liveIcon(c, this.supplyKind(site), s.x, s.z, Math.min(12, Math.max(8, v.scale * 4)));
    }
    if (this.delivery) {
      const s = worldToScreen(v, w, h, this.delivery.x, this.delivery.z);
      this.liveIcon(c, 'drop', s.x, s.z, 13);
    }
    if (this.event) {
      const s = worldToScreen(v, w, h, this.event.x, this.event.z);
      this.liveIcon(c, 'event', s.x, s.z, 13);
    }
    for (const m of this.live) {
      const s = worldToScreen(v, w, h, m.x, m.z);
      if (m.kind === 'zone' && m.r) this.zoneRing(c, s.x, s.z, Math.max(10, m.r * v.scale), 2.5);
      this.liveIcon(c, m.kind, s.x, s.z, m.kind === 'zone' ? 12 : 13);
      if (m.kind === 'ferry' || m.kind === 'mechanic' || m.kind === 'booth' || m.kind === 'recall') {
        const label = m.kind === 'recall' ? 'Revive point' : m.kind === 'ferry' ? (m.z < -152 ? 'Plaza pickup' : 'South ferry') :
          m.kind === 'mechanic' ? 'Mechanic' : 'Lift booth';
        c.save();
        c.font = '800 12px system-ui, sans-serif';
        c.textAlign = 'center';
        c.lineWidth = 4;
        c.strokeStyle = '#091616';
        c.strokeText(label, s.x, s.z + 26);
        c.fillStyle = '#b2fff1';
        c.fillText(label, s.x, s.z + 26);
        c.restore();
      }
    }
    if (this.waypoint) {
      const s = worldToScreen(v, w, h, this.waypoint.x, this.waypoint.z);
      c.beginPath();
      c.moveTo(s.x, s.z);
      c.lineTo(s.x - 9, s.z - 20);
      c.arc(s.x, s.z - 26, 11, Math.PI * 0.8, Math.PI * 0.2 + Math.PI * 2);
      c.closePath();
      c.fillStyle = WAYPOINT_COLOUR;
      c.fill();
      c.strokeStyle = '#fff';
      c.lineWidth = 2;
      c.stroke();
      c.beginPath();
      c.arc(s.x, s.z - 26, 4, 0, Math.PI * 2);
      c.fillStyle = '#fff';
      c.fill();
    }
    if (this.merchant) {
      const s = worldToScreen(v, w, h, this.merchant.x, this.merchant.z);
      this.liveIcon(c, 'merchant', s.x, s.z, 13);
      c.save();
      c.font = '800 12px system-ui, sans-serif';
      c.textAlign = 'center';
      c.lineWidth = 4;
      c.strokeStyle = '#091616';
      c.strokeText(this.merchant.label, s.x, s.z + 26);
      c.fillStyle = '#ffcd72';
      c.fillText(this.merchant.label, s.x, s.z + 26);
      c.restore();
    }
    if (this.frame) {
      if (this.frame.peers) this.squad.full(c, this.frame.peers, v, w, h, this.frame);
      const s = worldToScreen(v, w, h, this.frame.x, this.frame.z);
      this.arrow(c, s.x, s.z, -this.frame.yaw, 8);
    }
  }

  dispose(): void {
    this.disposed = true;
    this.kitMap?.dispose();
    this.kitMap = null;
    for (const f of this.cleanups) f();
    this.mini.remove();
    this.overlay.remove();
    this.style.remove();
    document.documentElement.style.removeProperty('--mm');
    disposeBake(this.baked);
    this.freeMiamiTiles();
    this.miamiBlockout = null;
    this.miniCanvas.width = this.canvas.width = 0;
  }
}

/** A road on structure for the map: its centre line (thinned) and width (m). */
interface MapDeck {
  points: { x: number; z: number }[];
  width: number;
}

/** The layout's viaducts as map lines: a point every few metres where they bend, the straights in one piece. */
function mapDecks(layout: BlockLayout): MapDeck[] {
  return (layout.viaducts ?? []).map((v) => {
    const pts = v.points;
    const out = [{ x: pts[0]!.x, z: pts[0]!.z }];
    for (let i = 1; i < pts.length - 1; i++) {
      const a = out[out.length - 1]!;
      const [p, q] = [pts[i]!, pts[i + 1]!];
      // Keep a point where the line turns, or every 40 m along a curve.
      const turn = Math.abs(Math.atan2(q.z - p.z, q.x - p.x) - Math.atan2(p.z - a.z, p.x - a.x));
      if (turn > 0.02 || Math.hypot(p.x - a.x, p.z - a.z) > 40) out.push({ x: p.x, z: p.z });
    }
    const last = pts[pts.length - 1]!;
    out.push({ x: last.x, z: last.z });
    return { points: out, width: v.width };
  });
}

/**
 * Strokes the decks in world units on a context already scaled to the map: a dark casing (so they read as up on
 * structure over the streets and water), then the road. `minWidth` keeps them a hairline when zoomed far out.
 */
function strokeDecks(c: CanvasRenderingContext2D, decks: readonly MapDeck[], minWidth: number): void {
  c.lineJoin = 'round';
  c.lineCap = 'butt';
  for (const [colour, extra] of [[MAP_COLOURS.building, 2.5], [MAP_COLOURS.road, 0]] as const) {
    c.strokeStyle = colour;
    for (const d of decks) {
      c.lineWidth = Math.max(d.width + extra, minWidth * (extra ? 2.5 : 1.5));
      c.beginPath();
      d.points.forEach((p, i) => (i ? c.lineTo(p.x, p.z) : c.moveTo(p.x, p.z)));
      c.stroke();
    }
  }
}
