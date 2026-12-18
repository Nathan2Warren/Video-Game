import { CHAT_LIMIT, cleanChat, type ChatMessage } from '@game/shared';

const css = `
.player-chat{position:fixed;z-index:85;left:max(14px,env(safe-area-inset-left));bottom:clamp(105px,24vh,240px);width:min(395px,calc(100vw - 32px));font:500 14px/1.35 system-ui;color:white;pointer-events:none}
.player-chat-log{display:grid;gap:3px;max-height:35vh;overflow:hidden;align-content:end}
.player-chat-log div,.player-chat label{background:#101821dd;padding:5px 9px;border-radius:6px;overflow-wrap:anywhere;white-space:pre-wrap}
.player-chat-log div{width:fit-content;max-width:100%;box-sizing:border-box}
.player-chat b{color:#9edaff;font-weight:750}
.player-chat b.team{color:#98f5bc}
.player-chat label:not([hidden]){display:flex;align-items:center;gap:9px;margin-top:5px;border:1px solid #acdaf685;pointer-events:auto}
.player-chat input{flex:1;min-width:0;color:white;font:inherit;background:none;border:none;outline:none}
.player-chat input::placeholder{color:#c1cbd5}
.player-chat small{color:#bdd0df}
`;

/** A short-lived room feed. Keep the last few messages locally while the composer is open. */
export class PlayerChat {
  private root = document.createElement('div');
  private log = document.createElement('div');
  private form = document.createElement('label');
  private field = document.createElement('input');
  private channel = document.createElement('b');
  private team = false;
  private events = new AbortController();
  private timer = 0;

  constructor(private blocked: () => boolean, private release: () => void,
    private send: (text: string, team: boolean) => void) {
    const style = document.createElement('style');
    style.textContent = css;
    this.root.className = 'player-chat';
    this.log.className = 'player-chat-log';
    this.log.setAttribute('role', 'log');
    this.log.setAttribute('aria-label', 'Room messages');
    this.field.maxLength = CHAT_LIMIT;
    this.field.autocomplete = 'off';
    this.field.placeholder = 'Type a message';
    const hint = document.createElement('small');
    hint.textContent = 'Enter ↵';
    this.form.hidden = true;
    this.form.append(this.channel, this.field, hint);
    this.root.append(style, this.log, this.form);
    document.body.append(this.root);
    const options = { capture: true, signal: this.events.signal };
    window.addEventListener('keydown', e => this.key(e), options);
    window.addEventListener('keyup', e => { if (this.open) e.stopImmediatePropagation(); }, options);
    window.addEventListener('blur', () => this.close(), options);
    this.field.addEventListener('blur', () => this.close(), options);
    document.addEventListener('pointerlockchange', () => {
      if (this.open && !document.pointerLockElement) this.close();
    }, { signal: this.events.signal });
  }

  get open(): boolean { return !this.form.hidden; }

  private key(e: KeyboardEvent): void {
    if (!this.open) {
      if ((e.code !== 'KeyY' && e.code !== 'KeyU') || e.repeat || e.isComposing ||
          e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented ||
          (e.target instanceof HTMLElement && (e.target.isContentEditable || e.target.matches('input,textarea,select'))) ||
          this.blocked()) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      this.release();
      this.team = e.code === 'KeyU';
      this.channel.textContent = this.team ? 'Team' : 'All';
      this.channel.className = this.team ? 'team' : '';
      this.form.hidden = false;
      this.log.style.display = '';
      this.field.focus({ preventScroll: true });
      return;
    }
    e.stopImmediatePropagation();
    if (e.isComposing) return;
    if (e.key === 'Tab') e.preventDefault();
    if (e.key !== 'Enter' && e.key !== 'Escape') return;
    e.preventDefault();
    const text = cleanChat(this.field.value);
    if (e.key === 'Enter' && text) this.send(text, this.team);
    this.close();
  }

  private close(): void {
    if (!this.open) return;
    this.form.hidden = true;
    this.field.value = '';
    this.field.blur();
    this.release();
    this.fade();
  }

  private fade(): void {
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => { if (!this.open) this.log.style.display = 'none'; }, 7500);
  }

  receive(message: ChatMessage): void {
    const line = document.createElement('div');
    const tag = document.createElement('b');
    tag.className = message.team ? 'team' : '';
    tag.textContent = (message.team ? '[Team] ' : '[All] ') + (message.name ? message.name + '  ' : '');
    line.append(tag, message.text);
    this.log.append(line);
    if (this.log.childElementCount > 5) this.log.firstElementChild!.remove();
    this.log.style.display = '';
    this.fade();
  }

  reset(): void {
    this.close();
    clearTimeout(this.timer);
    this.log.replaceChildren();
  }

  dispose(): void {
    this.events.abort();
    clearTimeout(this.timer);
    this.root.remove();
  }
}
