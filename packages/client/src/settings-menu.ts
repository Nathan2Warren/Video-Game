import type { MixChannel } from './audio/mix-channel';

const horizon = new URL('./menu-horizon.svg', import.meta.url).href;

// Friends also uses the base dialog, card and footer.
const CSS = `body.quiet-hud .mm-hint,body.quiet-hud .hud-slots,body.quiet-hud .hud-wanted.off,body.quiet-hud .rb-help,
body.quiet-hud .rb span:not(:has(em:not(:empty))),body.quiet-hud .ch{display:none}
.sm{position:fixed;inset:0;z-index:30;display:none;align-items:center;justify-content:center;padding:calc(env(safe-area-inset-top) + 12px) calc(env(safe-area-inset-right) + 12px) calc(env(safe-area-inset-bottom) + 12px) calc(env(safe-area-inset-left) + 12px);background:rgba(5,8,18,.6);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);font:15px/1.35 system-ui,sans-serif;color:#f8f8fc}
.sm.open{display:flex}
.sm-card{box-sizing:border-box;width:min(420px,100%);max-height:100%;overflow-y:auto;border-radius:18px;background:#171a26;border:1px solid #ffffff25;box-shadow:0 24px 60px #0008;padding:20px 18px 18px}
.sm-head{display:flex;align-items:baseline;justify-content:space-between;margin:0 2px 14px}
.sm-head h2{margin:0;font-size:20px;letter-spacing:.04em}
.sm-head span{font-size:12px;letter-spacing:.08em;text-transform:uppercase;opacity:.55}
.sm-foot{display:flex;gap:10px;margin-top:16px}
.sm-foot button{flex:1;min-height:48px;border:0;border-radius:12px;font:inherit;font-weight:700;cursor:pointer;touch-action:manipulation}
.sm-resume{background:#ffd27a;color:#1a1408}
.sm-foot button:focus-visible{outline:2px solid #ffe4aa;outline-offset:2px}
.sm-panel{--pad:24px;display:flex;flex-direction:column;width:min(838px,100%);padding:0;overflow:hidden;border-radius:22px;background:#131622}
.sm-panel .sm-head{flex:none;flex-direction:column;align-items:flex-start;justify-content:center;gap:5px;box-sizing:border-box;height:112px;margin:0;padding:0 var(--pad);background:linear-gradient(90deg,#17192b 4%,#1c1931ee 19%,#1c193100 64%),url("${horizon}") right center / auto 100% no-repeat,#1b192f;border-bottom:1px solid #ffffff14}
.sm-panel .sm-head h2{font-size:34px;font-weight:780;line-height:1.08;letter-spacing:-.035em}
.sm-panel .sm-head span{opacity:1;color:#fff3de;font-size:11px;font-weight:750;letter-spacing:.14em;max-width:60%;white-space:nowrap;text-overflow:ellipsis;overflow:hidden}
.sm-panel .sm-head span:empty{display:none}
.sm-panel .sm-head span::before{content:'';display:inline-block;margin:0 9px 1px 1px;width:7px;height:7px;border-radius:50%;background:#7ee8c3;box-shadow:0 0 9px #7ee8c399}
.sm-rows{display:grid;grid-template-columns:minmax(0,1.18fr) minmax(0,1fr);gap:var(--pad);padding:21px var(--pad) var(--pad);min-height:0;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:#51556a transparent;scroll-padding:8px}
.sm-group:has(.sm-items:empty){display:none}
.sm-group:has(.sm-row)+.sm-group{margin-top:18px}
.sm-group h3{margin:0 0 8px 2px;font-size:11px;letter-spacing:.15em;text-transform:uppercase;font-weight:750;color:#b5b9ce}
.sm-items{background:#202434;border-radius:14px;box-shadow:inset 0 0 0 1px #ffffff0c}
.sm-row{display:flex;align-items:center;gap:12px;width:100%;min-height:66px;padding:11px 15px;border:0;border-radius:12px;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer;touch-action:manipulation;position:relative}
.sm-row+.sm-row::before{content:'';position:absolute;inset:0 14px auto;height:1px;background:#ffffff13}
.sm-row:disabled{cursor:default;opacity:.65}
.sm-row:focus-visible{outline:2px solid #ffd27a;outline-offset:-2px}
.sm-panel svg{width:21px;height:21px;flex:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;fill:none}
.sm-row svg:first-child{color:#ffcb89}
.sm-text{flex:1;min-width:0;overflow-wrap:anywhere}
.sm-text b{display:block;font-weight:650;letter-spacing:-.01em}
.sm-text small{display:block;margin-top:2px;font-size:12.5px;color:#b3b9ce}
.sm-key{display:inline-grid;place-items:center;min-width:14px;padding:2px 5px;border-radius:5px;color:#c3c8d9;border:1px solid #ffffff38;border-bottom-width:2px;font:650 11px/1.35 system-ui,sans-serif}
.sm-switch{position:relative;flex:none;width:40px;height:23px;border-radius:14px;background:#53596f;transition:background .15s}
.sm-switch::after{content:'';position:absolute;top:3px;left:3px;width:17px;height:17px;border-radius:50%;background:#fff;transition:transform .15s}
.sm-row[aria-checked=true] .sm-switch{background:#ffd27a}
.sm-row[aria-checked=true] .sm-switch::after{transform:translateX(17px);background:#251b14}
.sm-row.sm-volume{box-sizing:border-box;cursor:default;padding-block:7px}
.sm-volume label{display:flex;justify-content:space-between;align-items:center;font-weight:650}
.sm-volume label span{font-size:13px;font-variant-numeric:tabular-nums;color:#ffd27a}
.sm-volume input{display:block;width:100%;height:30px;margin:0;accent-color:#ffd27a;cursor:pointer;touch-action:pan-y}
.sm-volume button{flex:none;width:74px;min-height:44px;border-radius:10px;border:1px solid #ffffff30;background:#ffffff08;color:inherit;font:650 13px system-ui,sans-serif;cursor:pointer;touch-action:manipulation}
.sm-volume button:hover{background:#ffffff15}
.sm-volume.muted button{border-color:#ffd27a77;color:#ffd27a;background:#ffd27a12}
.sm-volume:has(input:disabled){opacity:.65}
.sm-volume :focus-visible{outline:2px solid #ffd27a;outline-offset:2px}
.sm-links .sm-items{display:grid;gap:10px;background:none;box-shadow:none}
.sm-links .sm-row{background:#202434;box-shadow:inset 0 0 0 1px #ffffff0c;min-height:70px}
.sm-links .sm-row::before{display:none}
.sm-links .sm-row svg:last-child{color:#9da4bf;width:17px}
.sm-panel .sm-foot{margin:0;flex:none;align-items:center;justify-content:space-between;border-top:1px solid #ffffff16;padding:16px var(--pad);background:#171a28}
.sm-panel .sm-foot button{flex:none;display:flex;align-items:center;justify-content:center;gap:9px;padding:0 18px;min-height:46px;border-radius:11px}
.sm-panel .sm-foot svg{width:18px;height:18px}
.sm-panel .sm-leave{background:transparent;color:#d2d5e2;border:1px solid #ffffff30}
.sm-panel .sm-resume{min-width:174px;background:linear-gradient(105deg,#ffb771,#ffda86)}
.sm-resume .sm-key{color:inherit;border-color:#44250461;margin-left:5px}
@media (hover:hover){
.sm-row:enabled:hover{background-color:#2c3248}
.sm-panel .sm-leave:hover{color:#ffb9b6;background:#ff786514;border-color:#f79b9477}
.sm-panel .sm-resume:hover{filter:brightness(1.08)}
}
.sm-row:enabled:active,.sm-foot button:active{filter:brightness(.86)}
@media (pointer:coarse){.sm-key{display:none}}
@media (max-width:760px),(max-height:540px){
.sm-panel{--pad:15px;border-radius:17px}
.sm-panel .sm-head{height:82px}
.sm-panel .sm-head h2{font-size:28px}
.sm-rows{padding-block:14px}
.sm-row,.sm-links .sm-row{min-height:58px;gap:9px;padding:10px 12px}
.sm-panel .sm-foot{padding-block:11px}
.sm-panel .sm-foot button{min-width:0;min-height:44px;padding:0 17px}
}
@media (max-width:660px){
.sm-rows{grid-template-columns:minmax(0,1fr)}
.sm-group:has(.sm-row)+.sm-group{margin-top:15px}
.sm-panel .sm-head{background-image:linear-gradient(90deg,#17192b 0%,#1c1931ab 34%,transparent 68%),url("${horizon}")}
}
@media (max-width:380px){
.sm-panel{--pad:10px}
.sm-panel .sm-foot button{padding:0 10px;font-size:14px;gap:6px}
.sm-resume .sm-key{display:none}
}
@media (max-height:450px){
.sm-panel .sm-head{height:58px;gap:1px}
.sm-panel .sm-head h2{font-size:23px}
.sm-panel .sm-foot{padding-block:7px}
.sm-rows{padding-block:10px}
}
@media (prefers-reduced-motion:reduce){.sm-switch,.sm-switch::after{transition:none}}`;

const icons: Record<string, string> = {
  sound: 'M3 9h4l5-4v14l-5-4H3z M16 9q3 3 0 6 M19 6q6 6 0 12',
  music: 'M9 17V5l12-2v12 M9 9l12-2 M9 17a3.5 3 0 1 1-7 0 3.5 3 0 1 1 7 0 M21 15a3.5 3 0 1 1-7 0 3.5 3 0 1 1 7 0',
  fx: 'M3 12h4l3-9 4 18 3-9h4',
  voice: 'M3 14v-2a9 9 0 0 1 18 0v2 M3 13h4v8H5a2 2 0 0 1-2-2z M21 13h-4v8h2a2 2 0 0 0 2-2z',
  'team-voice': 'M3 10v4m4-8v12m5-15v18m5-15v12m4-8v4',
  'mute-mic': 'M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0z M5 11v1a7 7 0 0 0 14 0v-1M12 19v3',
  police: 'M12 2 3 6v5q0 7 9 11 9-4 9-11V6z M9 12l2 2 4-5',
  'speed-unit': 'M3 18a10 10 0 1 1 18 0H3z M11 15l6-6 M6 12h1m5-6v1m6 5h-1',
  'quiet-hud': 'M3 8V4h5m8 0h5v4m0 8v4h-5M8 20H3v-4M9 12h6',
  'first-person': 'M2 12Q12 -3 22 12Q12 27 2 12Z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  'infected-guide': 'M12 6Q7 3 2 5v15q5-2 10 1 5-3 10-1V5q-5-2-10 1v15M6 10h2m8 0h2M6 14h2m8 0h2',
  controls: 'M3 9q1-5 6-3 3 1 6 0 5-2 6 3l1 7q0 5-4 2l-3-3H9l-3 3q-4 3-4-2z M6 11h4M8 9v4m7-1h.2M18 10h.2',
  friends: 'M15 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0z M3 20a8 6 0 0 1 16 0 M18 6q5 2 0 5m1 4q3 1 3 4',
  credits: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM12 11v5m0-9v.5',
  photo: 'M3 7h4l2-3h6l2 3h4q1 0 1 1v11H2V8q0-1 1-1z M16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0z',
  killcam: 'M3 5h18v14H3z M7 5v14M17 5v14M3 10h4m10 0h4M3 14h4m10 0h4',
  standings: 'M7 3h10v6a5 5 0 0 1-10 0zM7 5H3q0 7 5 7m9-7h4q0 7-5 7M12 14v6m-4 1h8',
  next: 'M9 5l7 7-7 7',
  leave: 'M10 4H3v16h7m-1-8h12m-5-5 5 5-5 5',
};

function icon(name: string): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(svg.namespaceURI, 'path');
  path.setAttribute('d', icons[name] ?? icons.friends!);
  svg.append(path);
  return svg;
}

function keyCap(label: string): HTMLElement {
  const key = document.createElement('kbd');
  key.className = 'sm-key';
  key.setAttribute('aria-hidden', 'true');
  key.textContent = label;
  return key;
}

function group(parent: HTMLElement, name: string): HTMLElement {
  const section = document.createElement('section');
  section.className = 'sm-group';
  const heading = document.createElement('h3');
  heading.textContent = name;
  const items = document.createElement('div');
  items.className = 'sm-items';
  section.append(heading, items);
  parent.append(section);
  return items;
}

export interface ToggleSpec {
  id: string;
  title: string;
  detail: string;
  /** The keyboard shortcut shown beside it (desktop only), if it has one. */
  key?: string;
  /** Called when the player flips it; the caller makes it so, then calls `set` with how it really is. */
  onChange(on: boolean): void;
}

export interface ToggleHandle {
  /** Shows the state it really is (the switch never moves on its own). */
  set(on: boolean, detail?: string): void;
  show(visible: boolean): void;
  /** Greys it out and shows `detail` instead of the usual line (a room where the setting doesn't apply). */
  lock(detail: string | null): void;
}

/** Opened by Escape or the menu button beside the minimap. The room keeps running. */
export class SettingsMenu {
  readonly root = document.createElement('div');
  private readonly style = document.createElement('style');
  private readonly rows = document.createElement('div');
  private readonly title = document.createElement('span');
  private readonly resume = document.createElement('button');
  private readonly audio: HTMLElement;
  private readonly gameplay: HTMLElement;
  private readonly links: HTMLElement;
  private readonly shortcuts = new Map<string, HTMLButtonElement>();

  constructor(onLeave: () => void, private readonly game: {
    canvas: HTMLElement;
    blocked(): boolean;
    release(): void;
    cancelSelection(): boolean;
  }) {
    this.style.textContent = CSS;
    this.root.className = 'sm';
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    this.root.setAttribute('aria-label', 'Settings');
    const card = document.createElement('div');
    card.className = 'sm-card sm-panel';
    const head = document.createElement('div');
    head.className = 'sm-head';
    const h = document.createElement('h2');
    h.textContent = 'Settings';
    head.append(this.title, h);
    this.rows.className = 'sm-rows';
    const options = document.createElement('div');
    const actions = document.createElement('div');
    actions.className = 'sm-links';
    this.audio = group(options, 'Audio');
    this.gameplay = group(options, 'Gameplay');
    this.links = group(actions, 'Quick access');
    this.rows.append(options, actions);
    // Let the native scroller handle swipes before the game's document touch handler.
    this.rows.addEventListener('touchmove', (e) => e.stopPropagation(), { passive: true });
    const foot = document.createElement('div');
    foot.className = 'sm-foot';
    this.resume.type = 'button';
    this.resume.className = 'sm-resume';
    this.resume.append('Resume', keyCap('Esc'));
    this.resume.addEventListener('click', () => this.close());
    const leave = document.createElement('button');
    leave.type = 'button';
    leave.className = 'sm-leave';
    leave.append(icon('leave'), 'Leave room');
    leave.addEventListener('click', () => {
      this.close();
      onLeave();
    });
    foot.append(leave, this.resume);
    card.append(head, this.rows, foot);
    this.root.append(card);
    // A tap on the dim area outside the card is Resume.
    this.root.addEventListener('pointerdown', (e) => {
      if (e.target === this.root) this.close();
    });
    window.addEventListener('keydown', this.onKey, true);
    document.addEventListener('pointerlockchange', this.onLock);
    window.addEventListener('blur', this.onBlur);
    document.head.append(this.style);
    document.body.append(this.root);
  }

  get isOpen(): boolean {
    return this.root.classList.contains('open');
  }

  get roomName(): string {
    return this.title.textContent ?? '';
  }

  setRoom(name: string): void {
    this.title.textContent = name;
  }

  private makeRow(spec: Omit<ToggleSpec, 'onChange'>) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'sm-row';
    row.dataset.setting = spec.id;
    const text = document.createElement('span');
    text.className = 'sm-text';
    const b = document.createElement('b');
    b.textContent = spec.title;
    const small = document.createElement('small');
    small.textContent = spec.detail;
    text.append(b, small);
    row.append(icon(spec.id), text);
    if (spec.key) {
      row.append(keyCap(spec.key));
      this.shortcuts.set(spec.key.length === 1 ? 'Key' + spec.key : spec.key, row);
    }
    return { row, small };
  }

  addAction(spec: { id: string; title: string; detail: string; key?: string; onClick(): void }): void {
    const { row } = this.makeRow(spec);
    row.append(icon('next'));
    row.addEventListener('click', spec.onClick);
    this.links.append(row);
  }

  addVolume(title: string, channel: MixChannel): void {
    const row = document.createElement('div');
    row.className = 'sm-row sm-volume';
    row.dataset.setting = channel.id + '-volume';
    const text = document.createElement('div');
    text.className = 'sm-text';
    const label = document.createElement('label');
    const value = document.createElement('span');
    value.setAttribute('aria-hidden', 'true');
    label.append(title, value);
    const slider = document.createElement('input');
    slider.type = 'range';
    slider.id = label.htmlFor = row.dataset.setting;
    slider.setAttribute('aria-label', title + ' volume');
    const button = document.createElement('button');
    button.type = 'button';
    button.disabled = slider.disabled = !channel.available;
    const draw = (): void => {
      const action = channel.muted ? 'Unmute' : 'Mute';
      row.classList.toggle('muted', channel.muted);
      slider.value = String(channel.percent);
      value.textContent = channel.percent + '%';
      slider.setAttribute('aria-valuetext', value.textContent);
      button.textContent = action;
      button.setAttribute('aria-label', action + ' ' + title);
      button.title = channel.muted ? 'Restore ' + channel.volume + '%' : 'Mute ' + title;
    };
    slider.addEventListener('input', () => {
      channel.setVolume(slider.valueAsNumber);
      draw();
    });
    button.addEventListener('click', () => {
      channel.setMuted(!channel.muted);
      draw();
    });
    draw();
    text.append(label, slider);
    row.append(icon(channel.id), text, button);
    this.audio.append(row);
  }

  addToggle(spec: ToggleSpec): ToggleHandle {
    const { row, small } = this.makeRow(spec);
    row.setAttribute('role', 'switch');
    row.setAttribute('aria-checked', 'false');
    const sw = document.createElement('span');
    sw.className = 'sm-switch';
    row.append(sw);
    let on = false;
    row.addEventListener('click', () => spec.onChange(!on));
    if (spec.id === 'sound') this.audio.prepend(row);
    else if (spec.id === 'team-voice' || spec.id === 'mute-mic') this.audio.append(row);
    else this.gameplay.append(row);
    return {
      set: (value, detail) => {
        on = value;
        row.setAttribute('aria-checked', String(value));
        if (detail !== undefined) small.textContent = detail;
      },
      show: (visible) => { row.style.display = visible ? '' : 'none'; },
      lock: (detail) => {
        row.disabled = detail !== null;
        small.textContent = detail ?? spec.detail;
      },
    };
  }

  // Mark intentional unlocks even if a quick Tab tap closes the scoreboard before pointerlockchange.
  releasePointer(): void {
    this.hadLock = false;
    document.exitPointerLock?.();
  }

  open(): void {
    if (this.isOpen) return;
    this.game.release();
    this.releasePointer();
    this.root.classList.add('open');
    this.rows.scrollTop = 0;
    this.resume.focus({ preventScroll: true });
  }

  close(): void {
    if (!this.isOpen) return;
    this.root.querySelector<HTMLDialogElement>('dialog[open]')?.close();
    this.root.classList.remove('open');
  }

  toggle(): void {
    if (this.isOpen) this.close();
    else this.open();
  }

  dispose(): void {
    document.body.classList.remove('quiet-hud');
    window.removeEventListener('keydown', this.onKey, true);
    document.removeEventListener('pointerlockchange', this.onLock);
    window.removeEventListener('blur', this.onBlur);
    this.root.remove();
    this.style.remove();
  }

  private hadLock = false;
  private onBlur = (): void => { this.hadLock = false; };

  // Chrome can consume Escape itself. A blur or another panel deliberately freeing the pointer is not a menu request.
  private onLock = (): void => {
    const wasLocked = this.hadLock;
    this.hadLock = document.pointerLockElement === this.game.canvas;
    if (!wasLocked || document.pointerLockElement || !document.hasFocus() || document.hidden || this.isOpen) return;
    if (!this.game.blocked() && !this.game.cancelSelection()) this.open();
  };

  private onKey = (e: KeyboardEvent): void => {
    if (this.isOpen) {
      if (document.body.classList.contains('kill-cam')) return;
      // Keep keyboard navigation inside the card and out of gameplay. Space and Enter still activate buttons.
      e.stopImmediatePropagation();
      // The modal guide owns Escape and Tab until it closes. Keep gameplay shortcuts suppressed.
      if (this.root.querySelector('dialog[open]')) return;
      if (e.code === 'Escape') {
        e.preventDefault();
        if (!e.repeat) this.close();
      } else if (e.code === 'Tab') {
        const controls = Array.from(this.root.querySelectorAll<HTMLElement>('button:enabled,input:enabled')).filter((b) => b.getClientRects().length);
        const i = controls.findIndex((b) => b === document.activeElement);
        e.preventDefault();
        controls[(i + (e.shiftKey ? -1 : 1) + controls.length) % controls.length]?.focus();
      } else if (!e.ctrlKey && !e.altKey && !e.metaKey) {
        const row = this.shortcuts.get(e.code);
        if (row && !row.disabled && row.getClientRects().length) {
          e.preventDefault();
          if (!e.repeat) row.click();
        }
      }
      return;
    }
    if (e.code !== 'Escape' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || this.game.blocked()) return;
    if (e.target instanceof HTMLElement && (e.target.isContentEditable || e.target.matches('input,select,textarea'))) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    this.hadLock = false;
    if (!this.game.cancelSelection()) this.open();
  };
}
