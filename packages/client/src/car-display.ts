import * as THREE from 'three/webgpu';
import { Gearbox, VOICES, type EngineVoice } from './audio/car-voices';
import { speedReadout, UNIT_LABEL, type SpeedUnit } from './speedometer';

type Canvas = CanvasRenderingContext2D;
const white = '#f2faff';
const amber = '#ffab49';
const mint = '#68ebec';
const grey = '#97a8b9';

function label(c: Canvas, text: string, x: number, y: number, size: number, color: string, width = 640): void {
  c.font = 'bold ' + size + 'px Arial, sans-serif';
  c.fillStyle = color;
  c.fillText(text, x, y, width);
}

export interface Panel {
  speed: number;
  unit: SpeedUnit;
  gear: string;
  revs: number;
  fuel: number;
  station: string;
  title: string;
}

/** Share the engine's gear when audible. Keep the same automatic running even without an audio context. */
export class Instruments {
  private readonly transmission: Gearbox;

  constructor(private readonly top: number, voice: EngineVoice) {
    this.transmission = new Gearbox(top, VOICES[voice].gears);
  }

  read(speed: number, throttle: number, fuel: number, unit: SpeedUnit, station: string, title: string, dt: number, engine?: { gear: number; rpm: number } | null): Panel {
    const { gear, rpm } = engine ?? this.transmission.step(speed, Math.max(0, throttle * Math.sign(speed || 1)), dt);
    this.transmission.gear = gear;
    return {
      speed: speedReadout(speed, this.top, unit).value, unit,
      gear: speed < -0.2 ? 'R' : String(gear), revs: Math.round(8 * (0.14 + 0.86 * rpm) * 10),
      fuel: fuel > 0 ? Math.max(1, Math.floor(fuel)) : 0, station, title: station ? title.replace(/[-_]+/g, ' ').toUpperCase() : '',
    };
  }
}

/** The cup-shaped cluster stays within the top half of the display atlas. */
function instruments(c: Canvas, p: Panel, style: string): void {
  const accent = style === 'compact' ? '#ff5142' : style === 'wagon' ? '#73efba' :
    style === 'sedan' ? '#7edaf9' : style === 'police' ? '#9abfff' : amber;
  c.save();
  c.fillStyle = '#060c14';
  c.fillRect(0, 0, 640, 240);
  c.textAlign = 'center';
  c.translate(320, 142);
  const bar = style === 'compact' || style === 'pickup';
  if (bar) {
    // Segmented shift lights over a wide, rectangular readout.
    for (let i = 0; i < 40; i++) {
      const x = -155 + 8 * i;
      const h = style === 'pickup' ? 20 : 13 + i * 0.48;
      c.fillStyle = i < p.revs / 2 ? (i >= 34 ? '#ff372b' : accent) : i >= 34 ? '#842c29' : '#344451';
      c.fillRect(x, -76 - h, 6, h);
      if (i % 5 === 0) label(c, String(i / 5), x + 3, -56, 17, grey);
    }
    label(c, '8', 164, -56, 17, grey);
    label(c, String(p.speed), 0, 25, 89, white, 168);
    label(c, UNIT_LABEL[p.unit], 0, 61, 26, accent);
    label(c, 'RPM × 1000', -170, 66, 16, grey);
  } else {
    const start = -2.03;
    const step = -2 * start / 80;
    // Projected 0..8 scale in thousands. The gearbox supplies a normalized idle-to-redline signal.
    for (let i = 0; i <= 80; i += 2) {
      const a = start + i * step;
      const major = i % 10 === 0;
      const color = i >= 70 ? '#ff4934' : i <= p.revs ? accent : white;
      c.save();
      c.rotate(a);
      c.fillStyle = i <= p.revs ? color : i >= 70 ? '#932719' : '#324352';
      c.fillRect(-4.7, -135, 9.4, 10);
      c.fillStyle = color;
      c.fillRect(-1.8, -122, 3.6, major ? 12 : 5);
      c.restore();
      if (major) label(c, String(i / 10), 96 * Math.sin(a), 8 - 96 * Math.cos(a), 23, color);
    }
    c.save();
    c.rotate(start + step * p.revs);
    c.fillStyle = '#ff5738';
    c.fillRect(-3, -138, 6, 54);
    c.restore();
    label(c, String(p.speed), 0, 16, 84, white, 144);
    label(c, UNIT_LABEL[p.unit], 0, 46, 23, mint);
  }
  if (style === 'sedan' || style === 'wagon' || style === 'police' || style === 'taxi') {
    for (const x of [-198, 198]) {
      c.beginPath();
      c.arc(x, -15, 71, Math.PI * 0.75, Math.PI * 2.25);
      c.lineWidth = 5;
      c.strokeStyle = '#344451';
      c.stroke();
      c.beginPath();
      c.arc(x, -15, 71, Math.PI * 0.75, Math.PI * (0.75 + 1.5 * (x < 0 ? p.revs / 80 : p.fuel / 100)));
      c.strokeStyle = accent;
      c.stroke();
    }
  }
  const side = bar ? 171 : 198;
  label(c, 'GEAR', -side, -38, 22, grey);
  label(c, p.gear, -side, 23, 65, accent);
  label(c, 'FUEL', side, -38, 22, grey);
  label(c, p.fuel + '%', side, 0, 34, white);
  for (let i = 0; i < 10; i++) {
    c.fillStyle = i >= Math.ceil(p.fuel / 10) ? '#263344' : p.fuel < 15 ? '#ff5738' : mint;
    c.fillRect(side - 48 + i * 10, 14, 7, 12);
  }
  if (!bar) label(c, 'RPM × 1000', 0, 78, 17, grey);
  c.restore();
}

/** BAY FM's sunset station art, drawn once per station or title change. */
function headUnit(c: Canvas, p: Panel): void {
  c.save();
  c.translate(0, 240);
  const bg = c.createLinearGradient(0, 0, 640, 240);
  bg.addColorStop(0, '#202e48');
  bg.addColorStop(1, '#070e17');
  c.fillStyle = bg;
  c.fillRect(0, 0, 640, 240);
  c.textAlign = 'left';
  if (!p.station) {
    label(c, 'RADIO OFF', 141, 145, 61, grey);
    c.restore();
    return;
  }
  const sky = c.createLinearGradient(0, 30, 0, 210);
  sky.addColorStop(0, '#44278f');
  sky.addColorStop(0.48, '#fb4e77');
  sky.addColorStop(0.76, '#ff9b4e');
  sky.addColorStop(0.77, '#247495');
  sky.addColorStop(1, '#092341');
  c.fillStyle = sky;
  c.fillRect(23, 26, 200, 188);
  c.fillStyle = '#ffdf91';
  c.beginPath();
  c.arc(143, 118, 44, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = '#111634';
  for (let i = 0; i < 12; i++) {
    const h = 12 + (i * 67) % 35;
    c.fillRect(23 + i * 16, 170 - h, 19, h);
  }
  c.save();
  c.translate(75, 78);
  c.rotate(0.18);
  c.fillRect(-5, 0, 10, 138);
  for (let i = 0; i < 7; i++) {
    c.rotate(0.9);
    c.beginPath();
    c.moveTo(0, 0);
    c.quadraticCurveTo(24, -29, 48, -4);
    c.quadraticCurveTo(33, -11, 0, 0);
    c.fill();
  }
  c.restore();
  label(c, 'STEREO', 253, 57, 27, mint);
  label(c, p.station, 249, 131, 71, white, 355);
  label(c, p.title || 'ON AIR', 252, 190, 34, amber, 364);
  for (let i = 0; i < 5; i++) {
    c.fillStyle = mint;
    c.fillRect(540 + 14 * i, 53 - 6 * i, 9, 7 + 6 * i);
  }
  c.restore();
}

/** Roof-sign colors for a cab, a separate emergency control indicator for the interceptor. */
function servicePanel(c: Canvas, style: string, siren: boolean): void {
  const cab = style === 'taxi';
  c.save();
  c.translate(0, 480);
  c.fillStyle = cab ? '#ffc34b' : '#0a111b';
  c.fillRect(0, 0, 640, 112);
  c.textAlign = 'center';
  if (cab) {
    for (const x of [12, 516]) {
      c.fillStyle = '#191812';
      for (let j = 0; j < 3; j++) for (let i = 0; i < 4; i++) if ((i + j) % 2 === 0) c.fillRect(x + i * 28, 14 + j * 28, 28, 28);
    }
    label(c, 'CITY TAXI', 320, 82, 72, '#191812', 338);
  } else {
    label(c, siren ? 'SIREN ON' : 'METRO  PD', 320, 80, 68, white, 390);
    for (const side of [-1, 1]) {
      c.fillStyle = side < 0 ? (siren ? '#ff4435' : '#752729') : (siren ? '#429fff' : '#254e8a');
      for (let i = 0; i < 3; i++) c.fillRect(307 + side * (220 + i * 32), 22, 26, 68);
    }
  }
  c.restore();
}

export class CarDisplay {
  private readonly context = document.createElement('canvas').getContext('2d')!;
  readonly texture: THREE.CanvasTexture;
  private last?: Panel;
  private elapsed = 0;

  private siren = false;

  constructor(private readonly style: string) {
    const canvas = this.context.canvas;
    canvas.width = 640;
    canvas.height = style === 'taxi' || style === 'police' ? 592 : 480;
    this.texture = new THREE.CanvasTexture(canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.generateMipmaps = false;
    this.texture.minFilter = THREE.LinearFilter;
  }

  update(panel: Panel, dt: number, siren: boolean): void {
    this.elapsed += dt;
    const prev = this.last;
    const serviceChanged = this.context.canvas.height > 480 && (!prev || this.siren !== siren);
    if (serviceChanged) servicePanel(this.context, this.style, siren);
    this.siren = siren;
    const radioChanged = !prev || prev.station !== panel.station || prev.title !== panel.title;
    if (radioChanged) headUnit(this.context, panel);
    if (!prev || prev.gear !== panel.gear || prev.unit !== panel.unit || prev.speed !== panel.speed ||
        (this.elapsed >= 1 / 24 && (prev.revs !== panel.revs || prev.fuel !== panel.fuel))) {
      instruments(this.context, panel, this.style);
    } else if (!radioChanged && !serviceChanged) return;
    this.elapsed = 0;
    this.last = panel;
    this.texture.needsUpdate = true;
  }
}
