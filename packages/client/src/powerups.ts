import * as THREE from 'three/webgpu';
import {
  POWER_KINDS, POWER_LABELS, POWER_LIFETIME, POWER_LIMIT, POWER_TICKS, TICK_HZ,
  type PowerKind, type PowerPickup, type PowerState, type SimPlayer, type ZombieStateMessage,
} from '@game/shared';
import { bearingArrow } from './zombie-ui';

const colors: Record<PowerKind, string> = {
  double: '#ffd05b', infinite: '#65ebff', insta: '#ff727b', max: '#8bff96',
  carpenter: '#ff9a52', adrenaline: '#cf9dff', nuke: '#ddff5c',
};

const benefits: Record<PowerKind, string> = {
  double: '2× points for hits, kills and wave clears',
  infinite: 'Fire without reloading or using ammo',
  insta: 'Kill any infected with one hit',
  max: 'Guns refilled, including reserves',
  carpenter: 'All standing barricades fully repaired',
  adrenaline: 'Move on foot and reload 25% faster',
  nuke: 'Active infected cleared. More can spawn.',
};

type Walker = Pick<SimPlayer, 'x' | 'y' | 'z' | 'vehicle'>;
const seconds = (end: number, tick: number) => Math.ceil((end - tick) / TICK_HZ);
const segments = 48;

/** A single cached billboard per kind. The halo is painted into the icon, with no lights or bloom pass. */
function badgeCanvas(kind: PowerKind): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 192;
  const c = canvas.getContext('2d')!;
  c.translate(96, 96);
  const accent = colors[kind];
  const glow = c.createRadialGradient(0, 0, 40, 0, 0, 96);
  glow.addColorStop(0, accent + 'ec');
  glow.addColorStop(0.45, accent + '66');
  glow.addColorStop(1, accent + '00');
  c.fillStyle = glow;
  c.fillRect(-96, -96, 192, 192);
  c.lineJoin = c.lineCap = 'round';
  c.beginPath();
  for (let i = 0; i < 6; i++) c.lineTo(54 * Math.sin(i * Math.PI / 3), -54 * Math.cos(i * Math.PI / 3));
  c.closePath();
  c.fillStyle = '#08171c';
  c.fill();
  c.strokeStyle = accent;
  c.lineWidth = 5;
  c.stroke();

  c.fillStyle = c.strokeStyle = accent;
  c.lineWidth = 7;
  switch (kind) {
    case 'double':
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.font = '900 44px system-ui';
      c.fillText('2×', 0, 0);
      break;
    case 'infinite':
      c.stroke(new Path2D('M0 0 C-38 -55 -38 55 0 0 S38 55 0 0'));
      break;
    case 'insta':
      c.fill(new Path2D('M-15 12 A25 24 0 1 1 15 12 L15 25 H-15Z'));
      c.fillStyle = '#08171c';
      for (const x of [-10, 10]) {
        c.beginPath();
        c.arc(x, -4, 6.5, 0, 2 * Math.PI);
        c.fill();
        c.fillRect(x / 2 - 2, 16, 4, 10);
      }
      break;
    case 'max':
      for (const x of [-18, 0, 18]) {
        c.save();
        c.translate(x, x ? 3 : -3);
        c.fill(new Path2D('M-6 14 V-10 Q-6 -15 0 -24 Q6 -15 6 -10 V14Z'));
        c.fillRect(-7, 17, 14, 5);
        c.restore();
      }
      break;
    case 'carpenter':
      c.rotate(Math.PI / 4);
      c.fill(new Path2D('M-6 29 H6 V-9 H23 V-26 H9 V-22 H-9 Q-23 -22 -28 -5 Q-20 -11 -6 -9Z'));
      break;
    case 'adrenaline':
      c.fill(new Path2D('M2 -32 L-22 5 H-4 L-10 33 L24 -9 H5 L15 -32Z'));
      break;
    case 'nuke':
      c.beginPath();
      c.arc(0, 0, 6, 0, 2 * Math.PI);
      c.fill();
      for (let i = 0; i < 3; i++) {
        c.beginPath();
        c.arc(0, 0, 28, 0, Math.PI / 3);
        c.arc(0, 0, 11, Math.PI / 3, 0, true);
        c.fill();
        c.rotate(2 * Math.PI / 3);
      }
  }
  return canvas;
}

function badge(kind: PowerKind): THREE.SpriteMaterial {
  const texture = new THREE.CanvasTexture(badgeCanvas(kind));
  texture.colorSpace = THREE.SRGBColorSpace;
  return new THREE.SpriteMaterial({ map: texture, depthWrite: false, toneMapped: false });
}

const css = `
.power-hud{position:fixed;z-index:21;pointer-events:none;top:calc(env(safe-area-inset-top) + 4px);left:50%;transform:translateX(-50%);color:white}
.power-tray{display:grid;justify-items:center;gap:2px;white-space:nowrap;font:700 12px/1.25 system-ui,sans-serif;font-variant-numeric:tabular-nums;color:#fff}
.power-effects{display:flex;gap:4px}
.power-tray .power-effects span,.power-near{border-radius:5px;background:#08171ceb;padding:3px 8px;border-left:3px solid var(--accent);box-shadow:0 1px 4px #0004;font:inherit;opacity:1}
.power-effects span b{display:inline;margin-left:6px;font:inherit;color:var(--accent)}
.power-near{color:var(--accent)}
.power-notice:not(:empty){display:grid;grid-template-columns:auto 1fr auto;align-items:center;column-gap:8px;padding:2px 12px 3px 2px;border-left:4px solid var(--accent);border-radius:5px 9px 9px 5px;background:#071419f5;box-shadow:0 2px 8px #0005;font:700 14px/1.2 system-ui,sans-serif;white-space:nowrap}
.power-notice canvas{grid-row:1/3;width:42px;height:42px}
.power-notice .power-effects{font-size:18px;font-weight:900;color:var(--accent);font-variant-numeric:tabular-nums}
.power-notice small{font:800 11px/1.2 system-ui;letter-spacing:.05em;text-transform:uppercase;color:var(--accent)}
.power-notice .benefit{grid-column:2/4}
.power-hud[hidden],.power-effects span[hidden],.power-tray:has(.power-near:empty):not(:has(span:not([hidden]))),.power-near:empty{display:none}
@media(max-width:740px),(max-height:480px){
.power-notice:not(:empty){font-size:12px;column-gap:5px;padding:2px 8px 3px 0}
.power-notice .power-effects{font-size:15px}
.power-notice canvas{width:38px;height:38px}
.power-notice small,.power-tray{font-size:10px}
.power-tray .power-effects span,.power-near{padding:3px 5px}
.power-effects{gap:2px}
.power-effects span b{margin-left:3px}
.power-effects:has(span:not([hidden]) ~ span:not([hidden])) strong{display:none}
.power-effects:has(span:not([hidden]) ~ span:not([hidden])) span:before{content:attr(data-short)}
}
`;

/** The pickup itself is depth-tested. An arrow still helps you find a drop just behind you. */
export function pickupHint(drop: PowerPickup, p: Walker, tick: number, yaw: number): string {
  if (drop.expiresAt <= tick) return '';
  const dx = drop.x - p.x, dz = drop.z - p.z, dy = drop.y - p.y;
  const distance = Math.hypot(dx, dy, dz);
  if (distance > 25) return '';
  const action = p.vehicle ? 'Exit to collect' : Math.abs(dy) > 2 ? (dy > 0 ? 'Above' : 'Below') : 'Walk over';
  return bearingArrow(dx, dz, yaw) + ' ' + POWER_LABELS[drop.kind] + ' · ' + action + ' · ' +
    Math.ceil(distance) + ' m · ' + seconds(drop.expiresAt, tick) + 's';
}

function timer(kind: PowerKind) {
  const chip = document.createElement('span');
  const name = document.createElement('strong');
  const time = document.createElement('b');
  chip.hidden = true;
  chip.style.setProperty('--accent', colors[kind]);
  chip.dataset.short = { double: '2×', infinite: '∞', insta: 'KO', adrenaline: 'Rush', max: '', carpenter: '', nuke: '' }[kind];
  chip.append(name, time);
  return { kind, chip, name, time, shown: 0 };
}

export class Powerups {
  readonly group = new THREE.Group();
  private readonly materials = new Map<PowerKind, THREE.SpriteMaterial>();
  private readonly tokens: { icon: THREE.Sprite; ring: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial> }[] = [];
  private readonly hud = document.createElement('div');
  private readonly near = document.createElement('div');
  private readonly style = document.createElement('style');
  private readonly timers = POWER_KINDS.filter(k => POWER_TICKS[k]).map(timer);

  private readonly notice = document.createElement('div');
  private readonly tray = document.createElement('div');
  private readonly row = document.createElement('div');
  private announced = 0;

  constructor(private readonly extras: HTMLElement) {
    this.notice.className = 'power-notice';
    this.notice.setAttribute('role', 'status');
    this.group.name = 'Power-ups';
    this.style.textContent = css;
    this.hud.className = 'power-hud';
    this.hud.hidden = true;
    this.near.className = 'power-near';
    this.row.className = 'power-effects';
    this.row.append(...this.timers.map(t => t.chip));
    this.tray.className = 'power-tray';
    this.tray.append(this.row, this.near);
    this.hud.append(this.notice, this.tray);
    document.head.append(this.style);
    document.body.append(this.hud);
  }

  private token(slot: number, d: PowerPickup, tick: number, reduced: boolean): void {
    let material = this.materials.get(d.kind);
    if (!material) this.materials.set(d.kind, material = badge(d.kind));
    let token = this.tokens[slot];
    if (!token) {
      const icon = new THREE.Sprite(material);
      icon.scale.setScalar(1.25);
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.44, 0.5, segments).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false }));
      this.group.add(icon, ring);
      this.tokens.push(token = { icon, ring });
    }
    const { icon, ring } = token;
    icon.visible = ring.visible = true;
    icon.material = material;
    icon.position.set(d.x, d.y + 0.88 + (reduced ? 0 : 0.065 * Math.sin(tick * 3 / TICK_HZ + d.id)), d.z);
    ring.position.set(d.x, d.y + 0.05, d.z);
    ring.material.color.set(colors[d.kind]);
    ring.geometry.setDrawRange(0, 6 * Math.ceil(segments * (d.expiresAt - tick) / POWER_LIFETIME));
  }

  update(state: ZombieStateMessage | null, tick: number, p: Walker | undefined | null, yaw: number, reduced: boolean): void {
    const powers = state?.joined && (state.phase === 'wave' || state.phase === 'breather') ? state.powers : undefined;
    const recent = powers?.last;
    this.announce(recent && tick < recent.until ? recent : undefined);
    if (!powers) {
      this.group.visible = false;
      if (!this.hud.hidden) this.hud.hidden = true;
      return;
    }
    let count = 0, range = 25;
    let closest: PowerPickup | undefined;
    for (const d of powers.pickups) {
      if (d.expiresAt <= tick || count >= POWER_LIMIT) continue;
      this.token(count++, d, tick, reduced);
      if (!p) continue;
      const dist = Math.hypot(d.x - p.x, d.y - p.y, d.z - p.z);
      if (dist <= range) { range = dist; closest = d; }
    }
    for (let i = count; i < this.tokens.length; i++) {
      this.tokens[i]!.icon.visible = this.tokens[i]!.ring.visible = false;
    }
    this.group.visible = count > 0;
    this.showTimers(powers, tick);
    const text = closest && p ? pickupHint(closest, p, tick, yaw) : '';
    if (this.near.textContent !== text) {
      this.near.textContent = text;
      if (closest) this.near.style.setProperty('--accent', colors[closest.kind]);
    }
    if (this.hud.hidden) this.hud.hidden = false;
  }

  /** Promote the actual timer so the banner always agrees with the server.
   * Other countdowns and directions temporarily move into the wave panel. */
  private announce(last: PowerState['last']): void {
    const id = last?.id ?? 0;
    if (this.announced === id) return;
    this.announced = id;
    this.row.append(...this.timers.map(t => t.chip));
    this.notice.replaceChildren();
    if (!last) {
      this.hud.append(this.tray);
      return;
    }
    this.extras.append(this.tray);
    const { kind } = last;
    const name = document.createElement('div');
    name.className = 'power-effects';
    const scope = document.createElement('small');
    const detail = document.createElement('div');
    detail.className = 'benefit';
    const timer = this.timers.find(t => t.kind === kind);
    if (timer) name.append(timer.chip);
    else name.textContent = POWER_LABELS[kind];
    scope.textContent = timer ? 'Squad' : 'Squad · Instant';
    detail.textContent = benefits[kind];
    this.notice.style.setProperty('--accent', colors[kind]);
    this.notice.append(badgeCanvas(kind), name, scope, detail);
  }

  private showTimers(powers: PowerState, tick: number): void {
    for (const t of this.timers) {
      const active = powers.effects.find(e => e.kind === t.kind);
      const remaining = active ? Math.max(0, seconds(active.until, tick)) : 0;
      if (t.shown === remaining) continue;
      t.shown = remaining;
      t.chip.hidden = remaining === 0;
      t.name.textContent = remaining ? POWER_LABELS[t.kind] : '';
      t.time.textContent = remaining ? remaining + 's' : '';
    }
  }

  dispose(): void {
    this.announce(undefined);
    this.hud.remove();
    this.style.remove();
    this.group.removeFromParent();
    for (const { ring } of this.tokens) {
      ring.geometry.dispose();
      ring.material.dispose();
    }
    for (const material of this.materials.values()) {
      material.map?.dispose();
      material.dispose();
    }
  }
}
