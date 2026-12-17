import * as THREE from 'three/webgpu';
import { power } from '@game/shared';
import type { MapUi } from './map-ui';
import type { AircraftPose } from './aircraft-view';
import { flightNumbers, jetHeading } from './jet-cockpit-pose';

const white = '#f0faff';
const ice = '#55eaff';
const gold = '#ffb54c';
const bearing = (value: number) => String((value + 360) % 360).padStart(3, '0');

class Display {
  readonly texture: THREE.CanvasTexture;
  readonly c: CanvasRenderingContext2D;

  constructor(width: number, height: number) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    this.c = canvas.getContext('2d')!;
    this.c.textAlign = 'center';
    this.c.textBaseline = 'middle';
    this.texture = new THREE.CanvasTexture(canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.generateMipmaps = false;
    this.texture.minFilter = THREE.LinearFilter;
  }

  label(text: string, x: number, y: number, size: number, color = white): void {
    this.c.font = '600 ' + size + 'px Arial, sans-serif';
    this.c.fillStyle = color;
    if (this.c.shadowBlur) this.c.strokeText(text, x, y);
    this.c.fillText(text, x, y);
  }

  arc(x: number, y: number, r: number, from: number, to: number, color: string, width = 2): void {
    const c = this.c;
    c.beginPath();
    c.arc(x, y, r, from, to);
    c.lineWidth = width;
    c.strokeStyle = color;
    c.stroke();
  }
}

/** The panel and transparent combiner each share a single upload between the Black Hawk seats. */
export class HelicopterInstruments {
  readonly panel = new Display(1120, 378);
  readonly glass?: Display;
  private wait = 0;

  constructor(hawk: boolean, private readonly map: MapUi) {
    if (hawk) this.glass = new Display(672, 432);
  }

  private gauge(x: number, unit: string, value: number, max: number): void {
    const d = this.panel;
    const c = d.c;
    const start = Math.PI * 0.75;
    const span = Math.PI * 1.5;
    const color = ice;
    c.save();
    c.translate(x, 192);
    const halo = c.createRadialGradient(0, 0, 42, 0, 0, 141);
    halo.addColorStop(0, '#030811');
    halo.addColorStop(0.85, '#102b44');
    halo.addColorStop(1, '#04091000');
    c.fillStyle = halo;
    c.fillRect(-145, -145, 290, 290);
    d.arc(0, 0, 133, start, start + span, color);
    d.arc(0, 0, 116, start, start + span, '#435165', 9);
    const angle = start + Math.min(1, value / max) * span;
    d.arc(0, 0, 116, start, angle, color, 9);
    for (let i = 0; i <= 48; i++) {
      c.save();
      c.rotate(start + i * span / 48);
      c.fillStyle = i % 6 ? '#8091a4' : white;
      c.fillRect(105, -1.5, i % 6 ? -7 : -15, 3);
      c.restore();
    }
    c.save();
    c.rotate(angle);
    c.fillStyle = white;
    c.fillRect(92, -3, 48, 6);
    c.restore();
    d.label(String(value), 0, -4, value >= 1000 ? 56 : 71);
    d.label(unit, 0, 51, 22, color);
    c.restore();
  }

  // The rear pilot has two separate MPDs. Only their backlight and texture upload are shared.
  private apachePanel(pose: AircraftPose, heading: number, kt: number, ft: number, fpm: number, rpm: number): void {
    const d = this.panel;
    const c = d.c;
    const green = '#88ff9b';
    const ink = '#04100f';
    c.fillStyle = '#191f22';
    c.fillRect(0, 0, 1120, 378);
    for (const x of [189, 931]) {
      c.fillStyle = ink;
      c.fillRect(x - 188, 0, 376, 378);
      c.strokeStyle = '#315947';
      c.lineWidth = 2;
      c.strokeRect(x - 171, 42, 342, 290);
    }
    // Flight page. Pitch ladder and horizon bank behind the fixed aircraft symbol.
    d.label('FLT', 65, 26, 21, green);
    d.label(bearing(heading) + '°', 189, 26, 30, white);
    d.label('ATT', 303, 26, 19, green);
    c.save();
    c.beginPath();
    c.rect(20, 44, 338, 286);
    c.clip();
    c.translate(189, 187);
    c.rotate(-pose.roll);
    c.translate(0, -pose.pitch * 234);
    c.fillStyle = '#0a3128';
    c.fillRect(-320, -640, 640, 640);
    c.fillStyle = green;
    c.fillRect(-270, -2, 540, 4);
    for (let i = -12; i <= 12; i++) {
      if (!i) continue;
      const y = i * 20;
      const w = i % 2 ? 25 : 64;
      c.fillRect(-w / 2, y, w, 2);
      if (i % 2 === 0) d.label(String(Math.abs(i * 5)), 47, y, 16, green);
    }
    c.restore();
    for (const s of [-1, 1]) {
      const x = 189 + s * 118;
      c.fillStyle = '#021009';
      c.fillRect(x - 51, 148, 102, 78);
      c.strokeStyle = green;
      c.lineWidth = 2;
      c.strokeRect(x - 51, 148, 102, 78);
      d.label(String(s < 0 ? kt : ft), x, 174, s > 0 && ft > 999 ? 34 : 43);
      d.label(s < 0 ? 'KTS' : 'FT AGL', x, 206, 18, green);
      c.fillStyle = gold;
      c.fillRect(189 + s * 18, 184, s * 37, 6);
      c.fillRect(189 + s * 18, 184, s * 5, 13);
    }
    c.fillRect(185, 183, 8, 8);
    d.label('V/S   ' + (fpm > 0 ? '+' : '') + fpm + '   FPM', 189, 352, 24, green);

    // Tactical display. The map stays north-up while the aircraft marker turns.
    d.label('TSD', 809, 26, 22, green);
    d.label('N ↑', 931, 26, 23);
    d.label('MAP', 1055, 26, 21, green);
    c.save();
    c.translate(931, 187);
    c.beginPath();
    c.rect(-169, -143, 338, 286);
    c.clip();
    const ready = this.map.drawCockpitMap(c, pose.x, pose.z, 338);
    c.fillStyle = '#00231f80';
    c.fillRect(-169, -143, 338, 286);
    c.fillStyle = '#85ffd03d';
    for (let i = -3; i <= 3; i++) {
      c.fillRect(i * 51, -143, 2, 286);
      c.fillRect(-169, i * 51, 338, 2);
    }
    for (const r of [63, 125]) d.arc(0, 0, r, 0, 2 * Math.PI, '#b3ffb383');
    if (!ready) d.label('MAP UNAVAILABLE', 0, 84, 20);
    c.rotate(-pose.yaw);
    c.fillStyle = gold;
    c.fillRect(-1, -136, 2, 111);
    c.beginPath();
    c.moveTo(0, -25);
    c.lineTo(-16, 18);
    c.lineTo(0, 10);
    c.lineTo(16, 18);
    c.closePath();
    c.strokeStyle = '#081310';
    c.lineWidth = 5;
    c.stroke();
    c.fill();
    c.restore();
    d.label('NAV     HDG   ' + bearing(heading) + '°', 931, 352, 23, green);

    // Between the units, the engine strip and round standby attitude indicator are independent of the map.
    c.fillStyle = '#060b0d';
    c.fillRect(423, 9, 274, 96);
    d.label('AH–64D    /    PLT', 560, 33, 22, green);
    d.label('ROTOR    ' + rpm + '%', 560, 71, 30, green);
    for (let i = 0; i < 20; i++) {
      c.fillStyle = i < rpm / 5 ? green : '#22362e';
      c.fillRect(440 + 12 * i, 108, 8, 8);
    }
    for (const [r, color] of [[110, '#080c10'], [101, '#485459'], [95, '#0c1115']] as const) {
      d.arc(560, 242, r, 0, Math.PI * 2, color, 12);
    }
    c.save();
    c.translate(560, 242);
    c.beginPath();
    c.arc(0, 0, 91, 0, Math.PI * 2);
    c.clip();
    c.rotate(-pose.roll);
    c.translate(0, -pose.pitch * 160);
    c.fillStyle = '#246493';
    c.fillRect(-145, -385, 290, 385);
    c.fillStyle = '#865235';
    c.fillRect(-145, 0, 290, 385);
    c.fillStyle = white;
    c.fillRect(-140, -1, 280, 3);
    for (let i = -6; i <= 6; i++) c.fillRect(-18, i * 19, 36, 2);
    c.restore();
    c.fillStyle = gold;
    c.fillRect(482, 239, 59, 6);
    c.fillRect(579, 239, 59, 6);
    c.fillRect(556, 238, 8, 8);
  }

  private horizon(pose: AircraftPose, heading: number): void {
    const d = this.panel;
    const c = d.c;
    c.save();
    c.translate(560, 184);
    const w = 198;
    c.beginPath();
    c.roundRect(-w, -123, 2 * w, 252, 49);
    c.strokeStyle = '#617384';
    c.lineWidth = 3;
    c.stroke();
    c.clip();
    c.save();
    c.rotate(-pose.roll);
    c.translate(0, -pose.pitch * 218);
    const sky = c.createLinearGradient(0, -150, 0, 135);
    sky.addColorStop(0, '#092455');
    sky.addColorStop(0.52, '#187bc2');
    sky.addColorStop(0.53, '#744532');
    sky.addColorStop(1, '#101525');
    c.fillStyle = sky;
    c.fillRect(-340, -550, 680, 1100);
    // Perspective grid on the lower hemisphere, with pitch marks every five degrees.
    c.beginPath();
    for (let i = -8; i <= 8; i++) {
      c.moveTo(14 * i, 0);
      c.lineTo(95 * i, 250);
    }
    for (const y of [8, 21, 41, 72, 116, 184]) {
      c.moveTo(-300, y);
      c.lineTo(300, y);
    }
    c.lineWidth = 1.5;
    c.strokeStyle = '#ffffff32';
    c.stroke();
    c.fillStyle = white;
    c.fillRect(-270, -1, 540, 3);
    for (let i = -9; i <= 9; i++) {
      if (i === 0) continue;
      const y = i * 19;
      const length = i % 2 ? 31 : 74;
      c.fillRect(-length / 2, y, length, 2);
      if (i % 2 === 0) d.label(String(Math.abs(i * 5)), 58, y, 16);
    }
    c.restore();
    // Fixed aircraft symbol. Only the horizon and pitch scale bank with the airframe.
    for (const s of [-1, 1]) {
      c.fillStyle = '#000711';
      c.fillRect(s * 24, -6, s * 88, 12);
      c.fillStyle = gold;
      c.fillRect(s * 27, -3, s * 82, 6);
      c.fillRect(s * 27, -3, s * 6, 15);
    }
    c.fillRect(-5, -5, 10, 10);
    c.restore();
    d.label('HDG   ' + bearing(heading) + '°', 560, 31, 31, ice);
    for (const s of [-1, 1]) {
      for (let i = 0; i < 10; i++) {
        c.fillStyle = i % 5 ? '#576d83' : ice;
        c.fillRect(559 + s * (103 + i * 12), 25, 3, i % 5 ? 9 : 17);
      }
    }
  }

  // Only the Black Hawk projects a tape onto a transparent sheet above the panel.
  private combiner(d: Display, heading: number, kt: number, ft: number, night: number): void {
    const c = d.c;
    const color = '#b7ffff';
    c.clearRect(0, 0, 672, 432);
    c.save();
    c.beginPath();
    c.moveTo(157, 432);
    c.lineTo(28, 352);
    c.quadraticCurveTo(3, 334, 8, 286);
    c.lineTo(33, 96);
    c.quadraticCurveTo(41, 36, 99, 25);
    c.bezierCurveTo(214, 4, 458, 4, 573, 25);
    c.quadraticCurveTo(631, 36, 639, 96);
    c.lineTo(664, 286);
    c.quadraticCurveTo(669, 334, 644, 352);
    c.lineTo(515, 432);
    c.closePath();
    const tint = c.createRadialGradient(336, 298, 80, 336, 298, 297);
    tint.addColorStop(0, '#07304505');
    tint.addColorStop(0.44, '#06283918');
    tint.addColorStop(1, '#04182888');
    c.fillStyle = tint;
    c.fill();
    c.strokeStyle = '#b9fbff77';
    c.lineWidth = 3;
    c.stroke();
    c.globalAlpha = 0.97 - 0.18 * night;
    c.lineWidth = 5;
    c.lineJoin = 'round';
    c.strokeStyle = '#001725d9';
    c.shadowColor = '#04121c';
    c.shadowBlur = 3;
    c.shadowOffsetY = 2;
    c.fillStyle = color;
    for (let i = -4; i <= 4; i++) {
      const degrees = Math.floor(heading / 5) * 5 + i * 5;
      const x = 336 + (degrees - heading) * 11;
      if (Math.abs(x - 336) > 207) continue;
      c.fillRect(x - 1.5, 80, 3, degrees % 10 ? -9 : -17);
      if (degrees % 10 === 0) d.label(bearing(degrees), x, 47, 23, color);
    }
    c.beginPath();
    c.moveTo(328, 97);
    c.lineTo(336, 84);
    c.lineTo(344, 97);
    c.fill();
    d.label(bearing(heading) + '°', 336, 121, 32, color);
    for (const s of [-1, 1]) {
      const x = 336 + s * 232;
      d.label(String(s < 0 ? kt : ft), x, 241, 39, color);
      d.label(s < 0 ? 'KTS' : 'FT', x, 278, 21, color);
      c.fillRect(x - s * 56, 216, 3, 49);
      for (let i = -4; i <= 4; i++) c.fillRect(x - s * 56, 239 + 15 * i, -s * (i ? 9 : 23), 3);
    }
    c.restore();
    d.texture.needsUpdate = true;
  }

  private hawkPanel(pose: AircraftPose, heading: number, kt: number, ft: number, fpm: number, rpm: number): void {
    const d = this.panel;
    const c = d.c;
    const shade = c.createLinearGradient(0, 0, 0, 378);
    shade.addColorStop(0, '#11283c');
    shade.addColorStop(0.3, '#050b13');
    shade.addColorStop(1, '#03070c');
    c.fillStyle = shade;
    c.fillRect(0, 0, 1120, 378);
    this.gauge(174, 'KTS', kt, 140);
    this.gauge(946, 'AGL  /  FT', ft, 2000);
    this.horizon(pose, heading);
    d.label('UH–60    /    BLACK HAWK', 174, 31, 20, ice);
    d.label('ROTOR     ' + rpm + '%', 946, 31, 22, ice);
    d.label('AIRSPEED', 174, 318, 20);
    d.label('RAD ALT', 946, 318, 20);
    d.label((fpm > 0 ? '+' : '') + fpm + '  FPM', 560, 345, 27);
    for (let i = 0; i < 24; i++) {
      c.fillStyle = i < rpm * 0.24 ? ice : '#2e384a';
      c.fillRect(844 + 8.5 * i, 349, 6, 6);
    }
    c.fillStyle = ice;
    c.fillRect(73, 349, 202, 4);
  }

  update(pose: AircraftPose, altitude: number, speed: number, night: number, dt: number): void {
    this.wait -= dt;
    if (this.wait > 0) return;
    this.wait = 1 / 12;
    const { kt, ft, fpm } = flightNumbers(speed, altitude, pose.vy ?? 0);
    const rpm = Math.round(power(pose) * 100);
    const heading = jetHeading(pose.yaw, pose.pitch, null) ?? 0;
    const d = this.panel;
    const c = d.c;
    if (this.glass) {
      this.combiner(this.glass, heading, kt, ft, night);
      this.hawkPanel(pose, heading, kt, ft, fpm, rpm);
    } else {
      this.apachePanel(pose, heading, kt, ft, fpm, rpm);
    }
    c.fillStyle = 'rgba(0, 8, 18, ' + night * 0.23 + ')';
    c.fillRect(0, 0, 1120, 378);
    d.texture.needsUpdate = true;
  }
}
