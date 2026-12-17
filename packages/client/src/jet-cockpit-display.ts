import * as THREE from 'three/webgpu';
import { airVelocity, type VehicleState } from '@game/shared';
import type { FlightView } from './hud';
import type { MapUi } from './map-ui';
import type { InputSampler } from './input';
import type { AircraftPose } from './aircraft-view';
import { flightNumbers, jetHeading } from './jet-cockpit-pose';

type Canvas = CanvasRenderingContext2D;
const mint = '#baff9e';
const ice = '#8ceaf6';
const line = (c: Canvas, x: number, y: number, u: number, v: number) => {
  c.beginPath();
  c.moveTo(x, y);
  c.lineTo(u, v);
  c.stroke();
};
const text = (c: Canvas, s: string, x: number, y: number, size: number, color = ice) => {
  c.font = '600 ' + size + 'px monospace';
  c.fillStyle = color;
  c.fillText(s, x, y);
};

function attitude(c: Canvas, pitch: number, roll: number): void {
  c.save();
  c.translate(108, 157);
  c.beginPath();
  c.arc(0, 0, 86, 0, 2 * Math.PI);
  c.clip();
  c.fillStyle = '#165588';
  c.fillRect(-88, -88, 176, 176);
  c.save();
  c.rotate(-roll);
  c.translate(0, -pitch * 100);
  c.fillStyle = '#8e5736';
  c.fillRect(-93, 0, 186, 280);
  c.strokeStyle = '#efffff';
  line(c, -90, 0, 90, 0);
  for (let i = -9; i <= 9; i++) {
    if (!i) continue;
    const w = i % 2 === 0 ? 34 : 18;
    line(c, -w, i * 17.45, w, i * 17.45);
    if (w === 34) text(c, String(-10 * i), -53, i * 17.45 + 4, 12, '#fff');
  }
  c.restore();
  c.lineWidth = 3;
  c.strokeStyle = '#ffe599';
  line(c, -51, 0, -12, 0);
  line(c, -12, 0, 0, -8);
  line(c, 0, -8, 12, 0);
  line(c, 12, 0, 51, 0);
  c.restore();
}

function mapPanel(c: Canvas, map: MapUi, pose: AircraftPose): void {
  c.save();
  c.translate(383, 157);
  c.beginPath();
  c.rect(-161, -116, 322, 232);
  c.clip();
  c.fillStyle = '#113142';
  c.fillRect(-161, -116, 322, 232);
  const available = map.drawCockpitMap(c, pose.x, pose.z, 322);
  c.fillStyle = 'rgba(0,30,41,.23)';
  c.fillRect(-161, -116, 322, 232);
  c.strokeStyle = '#7ac7d05e';
  for (let i = -3; i <= 3; i++) {
    line(c, i * 50, -116, i * 50, 116);
    line(c, -161, i * 50, 161, i * 50);
  }
  if (!available) text(c, 'MAP UNAVAILABLE', 0, 73, 16);
  text(c, 'N', 0, -90, 15, '#fff');
  c.rotate(-pose.yaw);
  c.beginPath();
  c.moveTo(0, -21);
  c.lineTo(-13, 16);
  c.lineTo(0, 10);
  c.lineTo(13, 16);
  c.closePath();
  c.fillStyle = '#07191e';
  c.fill();
  c.strokeStyle = mint;
  c.lineWidth = 3;
  c.stroke();
  c.restore();
}

function instruments(c: Canvas, f: FlightView, pose: AircraftPose, map: MapUi, kt: number, ft: number, mode: string, heading: string): void {
  c.setTransform(c.canvas.width / 768, 0, 0, c.canvas.height / 308, 0, 0);
  c.fillStyle = '#04161d';
  c.fillRect(0, 0, 768, 308);
  c.textAlign = 'center';
  c.lineWidth = 1.5;
  c.strokeStyle = '#406476';
  for (const x of [218, 548]) line(c, x, 2, x, 306);
  line(c, 0, 35, 768, 35);
  line(c, 0, 278, 768, 278);
  c.fillStyle = '#183e46';
  c.fillRect(28, 6, 69, 22);
  c.strokeStyle = '#73ccdc';
  c.strokeRect(28, 6, 69, 22);
  text(c, 'FLT     ATT', 108, 24, 16);
  text(c, 'NAV     HDG ' + heading + '     MAP', 383, 24, 16);
  text(c, 'SYS     ENG', 658, 24, 16);
  attitude(c, pose.pitch, pose.roll);
  text(c, kt + ' KT    ' + ft + ' FT', 108, 298, 16, mint);
  mapPanel(c, map, pose);
  text(c, mode, 383, 298, 16, mint);
  // The three dots in plan view show gear state, the angle below follows the nozzle.
  c.strokeStyle = ice;
  for (const side of [-1, 1]) {
    c.save();
    c.translate(627, 155);
    c.scale(side, 1);
    c.beginPath();
    c.moveTo(0, -90);
    for (const [x, y] of [[11, -62], [15, -30], [55, 9], [55, 25], [15, 18], [15, 42], [38, 64], [38, 79], [6, 69], [0, 70]] as const) c.lineTo(x, y);
    c.stroke();
    c.fillStyle = '#287284';
    c.fillRect(2, -41, 5, 72);
    c.restore();
  }
  c.fillStyle = f.gearUp ? '#2c4348' : '#ffc461';
  for (const dx of [-21, 0, 21]) c.fillRect(622 + dx, dx ? 172 : 131, 10, 8);
  text(c, 'THR', 722, 76, 16);
  c.strokeStyle = '#74bdc7';
  c.strokeRect(709, 91, 26, 134);
  for (let i = 0; i < 16; i++) {
    c.fillStyle = f.power * 16 > i ? mint : '#163442';
    c.fillRect(712, 215 - i * 8, 20, 6);
  }
  text(c, Math.round(f.power * 100) + '%', 722, 249, 18, mint);
  text(c, 'GEAR ' + (f.gearUp ? 'UP' : 'DN') + '  NZ ' + Math.round((f.nozzle ?? 0) * 90) + '°', 661, 298, 16);
}

function touchButton(parent: HTMLElement, input: InputSampler, label: string, key: string): void {
  const b = document.createElement('button');
  b.textContent = label;
  b.style.cssText = 'touch-action:none;user-select:none;-webkit-user-select:none;color:white;background:#0a1727ab;border:1px solid #baccca99;border-radius:12px;padding:12px;font:bold 11px system-ui';
  let active = -1;
  let x = 0, y = 0;
  b.onpointerdown = e => {
    if (active >= 0) return;
    e.preventDefault();
    b.setPointerCapture(e.pointerId);
    active = e.pointerId;
    x = e.clientX;
    y = e.clientY;
    input.press(key, true);
  };
  b.onpointermove = e => {
    if (active !== e.pointerId) return;
    input.dragCockpit((e.clientX - x) * 0.008, (e.clientY - y) * 0.008);
    x = e.clientX;
    y = e.clientY;
  };
  b.onlostpointercapture = b.onpointercancel = b.onpointerup = (e: PointerEvent) => {
    if (active === e.pointerId) {
      active = -1;
      input.press(key, false);
    }
  };
  parent.appendChild(b);
}

/** Glass stays on the console. The visor stays with the eye. */
export class CockpitDisplay {
  private readonly root = document.createElement('div');
  private readonly visor = document.createElement('canvas').getContext('2d')!;
  private readonly panel = document.createElement('canvas').getContext('2d')!;
  private readonly direction = new THREE.Vector3();
  private readonly cameraTurn = new THREE.Quaternion();
  private readonly buttons = document.createElement('div');
  readonly screen: THREE.CanvasTexture;
  private heading: number | null = null;
  private next = 0;

  constructor(private readonly map: MapUi, private readonly touch: boolean, input: InputSampler, low: boolean) {
    this.panel.canvas.width = low ? 768 : 1024;
    this.panel.canvas.height = low ? 308 : 410;
    this.screen = new THREE.CanvasTexture(this.panel.canvas);
    this.screen.colorSpace = THREE.SRGBColorSpace;
    this.screen.minFilter = THREE.LinearFilter;
    this.screen.generateMipmaps = false;
    this.root.className = 'jet-visor';
    this.root.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:4';
    this.root.appendChild(this.visor.canvas);
    if (touch) {
      this.buttons.style.cssText = 'position:fixed;z-index:12;top:calc(env(safe-area-inset-top) + 60px);left:50%;transform:translateX(-50%)';
      touchButton(this.buttons, input, 'LOOK', 'CockpitLook');
      touchButton(this.buttons, input, 'VISOR', 'KeyB');
      document.body.appendChild(this.buttons);
    }
    document.body.appendChild(this.root);
  }

  hide(): void {
    this.root.hidden = this.buttons.hidden = true;
    this.heading = null;
    this.next = 0;
  }

  update(camera: THREE.PerspectiveCamera, pose: AircraftPose, v: VehicleState, f: FlightView, reveal: number, dt: number, busy: boolean): void {
    this.root.hidden = false;
    this.buttons.hidden = busy;
    const { kt, ft, fpm } = flightNumbers(f.speed, f.altitude, v.vy ?? 0);
    this.heading = jetHeading(pose.yaw, pose.pitch, this.heading);
    const hdg = this.heading === null ? '---' : String(this.heading).padStart(3, '0');
    const mode = f.hover ? 'HOVER' : (f.nozzle ?? 0) < 0.02 ? 'WINGBORNE' : 'NOZZLE ' + Math.round((f.nozzle ?? 0) * 90) + '°';
    this.next -= dt;
    if (this.next <= 0) {
      instruments(this.panel, f, pose, this.map, kt, ft, mode, hdg);
      this.screen.needsUpdate = true;
      this.next = 1 / 15;
    }
    const c = this.visor;
    const w = innerWidth, h = innerHeight;
    if (c.canvas.width !== w || c.canvas.height !== h) {
      c.canvas.width = w;
      c.canvas.height = h;
    }
    c.clearRect(0, 0, w, h);
    if (reveal > 0) {
      c.fillStyle = 'rgba(93,174,150,' + reveal * 0.13 + ')';
      c.fillRect(0, 0, w, h);
    }
    c.save();
    c.translate(w / 2, h / 2);
    c.font = '600 14px monospace';
    c.textAlign = 'center';
    c.lineWidth = 1.5;
    c.fillStyle = c.strokeStyle = mint;
    c.shadowColor = '#000';
    c.shadowBlur = 1;
    c.shadowOffsetY = 1;
    const label = (s: string, x: number, y: number, size = 14) => {
      c.font = '600 ' + size + 'px monospace';
      c.strokeStyle = '#071509aa';
      c.strokeText(s, x, y);
      c.strokeStyle = mint;
      c.fillText(s, x, y);
    };
    const compact = w < 900 || h < 560;
    const half = Math.min(w * 0.175, h * (this.touch ? 0.28 : 0.34));
    const top = -h * 0.42;
    if (this.touch || compact) label(hdg, 0, this.touch ? -h * 0.125 : top, 13);
    else {
      label(hdg, 0, top, 17);
      for (let i = -12; i <= 12; i++) {
        const x = i * 11;
        const major = ((this.heading ?? 0) + i) % 5 === 0;
        line(c, x, top + 9, x, top + (major ? 20 : 14));
      }
      line(c, -132, top + 12, 132, top + 12);
    }
    const y = -h * (compact ? 0.08 : 0.135);
    label('[' + kt + ']', -half, y, compact ? 16 : 21);
    label('KT', -half, y + 16, 12);
    label(String(ft), half, y, compact ? 16 : 21);
    label('FT AGL', half, y + 16, 12);
    if (!compact) label((fpm > 0 ? '+' : '') + fpm + ' FT/MIN', half, y + 34, 12);
    if (reveal > 0.01) label('VISOR', 0, this.touch ? -h * 0.06 : -h * 0.16);
    else {
      const inv = this.cameraTurn.copy(camera.quaternion).invert();
      const up = this.direction.set(0, 1, 0).applyQuaternion(inv);
      const pitch = Math.asin(THREE.MathUtils.clamp(-up.z, -1, 1));
      const focal = h / (2 * Math.tan(camera.fov * Math.PI / 360));
      c.save();
      c.beginPath();
      c.rect(-half, -h * 0.31, half * 2, h * 0.36);
      c.clip();
      c.rotate(-Math.atan2(-up.x, up.y));
      const step = Math.PI / 36;
      for (let i = -17; i <= 17; i++) {
        const delta = pitch - i * step;
        if (Math.abs(delta) > 0.225) continue;
        const row = Math.tan(delta) * focal;
        c.setLineDash(i < 0 ? [5, 4] : []);
        for (const side of [-1, 1]) {
          const x = side * half;
          line(c, x * 0.17, row, x * 0.32, row);
          if (i && !compact) label(String(i * 5), x * 0.39, row + 4, 12);
        }
      }
      c.restore();
      const vel = airVelocity(v);
      const d = this.direction.copy(vel).applyQuaternion(inv);
      const clearOfSight = (x: number, y: number) => !f.gunAt || Math.hypot(x + w / 2 - f.gunAt.x, y + h / 2 - f.gunAt.y) > 34;
      if (f.hover) {
        const dx = Math.max(-39, Math.min(39, v.lateral * 2));
        const dy = Math.max(-39, Math.min(39, -v.speed * 2));
        if (clearOfSight(dx, dy)) {
          c.beginPath();
          c.arc(dx, dy, 4, 0, Math.PI * 2);
          c.fill();
        }
      } else if (kt >= 5 && d.z < -0.01) {
        const dx = -d.x * focal / d.z, dy = d.y * focal / d.z;
        if (Math.hypot(dx, dy) > 24 && clearOfSight(dx, dy) && Math.abs(dx) < w / 2 - 22 && Math.abs(dy) < h / 2 - 18) {
          c.beginPath();
          c.arc(dx, dy, 7, 0, Math.PI * 2);
          c.stroke();
          for (const s of [-1, 1]) line(c, dx + s * 7, dy, dx + s * 20, dy);
        }
      }
    }
    if (f.stick !== undefined && !compact) {
      c.save();
      c.translate(-half, y + 35);
      c.lineWidth = 1;
      line(c, -21, 0, 21, 0);
      c.fillRect(f.stick * 20 - 2, -3, 4, 6);
      c.restore();
    }
    c.fillStyle = f.stall ? '#ffb64b' : mint;
    const status = mode + '   THR ' + Math.round(f.power * 100) + '%   GEAR ' + (f.gearUp ? 'UP' : 'DN');
    label(status, 0, h * 0.124, compact ? 11 : 13);
    if (f.stall) label('STALL', 0, -h * 0.23, 20);
    c.restore();
  }

  dispose(): void {
    this.root.remove();
    this.buttons.remove();
    this.screen.dispose();
  }
}
