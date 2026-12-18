import {
  BACKUP_PICKUP, CROSSING_RADIUS, CROSSING_VAN, DELAY_COST, LIFT_BOOTH, MECHANIC, PICKUP, TICK_HZ, ZOMBIE_ALLY_ID_END,
  type CrossingCommand, type CrossingOrder, type PedSnapshot, type SimPlayer, type VehicleSnapshot, type ZombieStateMessage,
} from '@game/shared';
import { BoxGeometry, CanvasTexture, DoubleSide, Group, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from 'three/webgpu';
import { CROSSING_HOLD, crossingTone, drawHold, setHoldTone } from './survival-hold';
import type { LiveMarker } from './map-ui';
import { bearingArrow } from './zombie-ui';
import type { Bus } from './audio/chain';

const labels: Record<CrossingCommand, string> = {
  help: 'Help mechanic', follow: 'Follow me', wait: 'Wait here', board: 'Board van', exit: 'Get out',
  delay: 'Delay lift · 100 scrap', leave: 'Leave together', cancel: 'Cancel vote', release: '',
};
const styles = `
.lc-route{position:fixed;z-index:24;left:calc(env(safe-area-inset-left) + 14px);top:38%;max-width:min(260px,32vw);
  box-sizing:border-box;background:#0a2023eb;color:#f9f4df;border-left:4px solid #6fe3c2;border-radius:3px 8px 8px 3px;
  padding:8px 11px;font:600 13px/1.35 system-ui,sans-serif;pointer-events:none;font-variant-numeric:tabular-nums}
.lc-route b{display:block;color:#8cffd7;font:800 11px/1.5 monospace;letter-spacing:.08em}
.lc-route div{white-space:pre-line;overflow-wrap:anywhere}
.lc-route button{display:block;pointer-events:auto;touch-action:none;user-select:none;-webkit-touch-callout:none;margin-top:6px;
  color:#081b20;background:#94f2d6;font:800 13px/1.2 system-ui;
  min-height:44px;border:0;width:100%;padding:6px 10px;border-radius:5px}
.lc-route button[hidden],.lc-route[hidden]{display:none}
.lc-route[data-urgent=true]{border-color:#ffba72;background:#2e1a13f2}
.lc-route[data-urgent=true] b{color:#ffcb83}
@media(max-height:500px),(max-width:600px){.lc-route{top:32%;font-size:11px;padding:5px 7px;max-width:36vw;left:6px}
.lc-route b{letter-spacing:0;font-size:10px}.lc-route button{font-size:12px;padding:4px}}
`;

function marker(text: string, colour: string, radius: number): Group {
  const group = new Group();
  const paint = new MeshBasicMaterial({ color: colour, side: DoubleSide, toneMapped: false });
  const pole = new Mesh(new BoxGeometry(0.08, 3.5, 0.08), paint);
  pole.position.set(radius - 0.2, 1.75, 0);
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const pen = c.getContext('2d')!;
  pen.fillStyle = colour;
  pen.fillRect(0, 0, 512, 128);
  pen.fillStyle = '#0c2527';
  pen.fillRect(6, 6, 500, 116);
  pen.fillStyle = colour;
  pen.font = '900 60px system-ui';
  pen.textAlign = 'center';
  pen.fillText(text, 256, 85, 460);
  const map = new CanvasTexture(c);
  map.colorSpace = SRGBColorSpace;
  const face = new Mesh(new BoxGeometry(3.4, 0.85, 0.08), new MeshBasicMaterial({ map, toneMapped: false }));
  face.position.set(pole.position.x, 3.35, 0);
  group.add(pole, face);
  return group;
}

function horn(bus: Bus): void {
  const ctx = bus.ctx;
  for (const hz of [110, 164.81]) {
    const note = ctx.createOscillator(), gain = ctx.createGain(), t = ctx.currentTime;
    note.type = 'triangle';
    note.frequency.value = hz;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(0.085, t + 0.12);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 1.4);
    note.connect(gain).connect(bus.dry);
    note.onended = () => { note.disconnect(); gain.disconnect(); };
    note.start(t);
    note.stop(t + 1.5);
  }
}

export class CrossingUi {
  readonly group = new Group();
  private ferry = marker('FERRY', '#65ffd4', CROSSING_RADIUS);
  private booth = marker('LIFT +10s', '#ffbe61', 1.6);
  private help = marker('MECHANIC', '#ffbe61', 1.6);
  private path = new Mesh(new PlaneGeometry(8.5, 2.4), new MeshBasicMaterial({ color: '#ff8532', transparent: true, opacity: 0.6, side: DoubleSide }));
  private style = document.createElement('style');
  private root = document.createElement('section');
  private heading = document.createElement('b');
  private copy = document.createElement('div');
  private button = document.createElement('button');
  private readonly caption = document.createTextNode('');
  private readonly meter = document.createElement('progress');
  private names = new Map<number, string>();
  private order: CrossingOrder | undefined;
  private renewed = 0;
  private active: ZombieStateMessage | undefined;
  private lastWave = 0;
  private warning = 0;
  private departing = false;
  private mechanic = { ...MECHANIC };
  private disabled = true;

  constructor(private send: (order: CrossingOrder) => void, private touch: boolean) {
    this.style.textContent = styles;
    document.head.append(this.style);
    this.root.className = 'lc-route';
    this.root.hidden = true;
    this.button.append(this.caption, this.meter);
    this.root.append(this.heading, this.copy, this.button);
    document.body.append(this.root);
    this.button.onpointerdown = e => {
      e.preventDefault();
      this.button.setPointerCapture(e.pointerId);
      this.press();
    };
    this.button.onpointerup = this.button.onlostpointercapture = this.button.onpointercancel = this.release;
    this.button.oncontextmenu = e => e.preventDefault();
    window.addEventListener('keydown', this.key);
    window.addEventListener('keyup', this.key);
    window.addEventListener('blur', this.release);
    this.path.rotation.x = -Math.PI / 2;
    this.path.position.set(-1.9, 0.065, LIFT_BOOTH.z);
    this.booth.position.set(LIFT_BOOTH.x, 0, LIFT_BOOTH.z);
    this.help.position.set(MECHANIC.x, 0, MECHANIC.z);
    this.group.add(this.ferry, this.booth, this.help, this.path);
    this.group.visible = false;
  }

  roster(rows: readonly { id: number; name: string }[]): void {
    this.names.clear();
    for (const r of rows) this.names.set(r.id, r.name);
  }

  private key = (e: KeyboardEvent): void => {
    if (e.code !== 'F8' || e.repeat) return;
    if (e.type === 'keyup') this.release();
    else { e.preventDefault(); this.press(); }
  };

  private press(): void {
    const s = this.active, action = s?.crossing?.action;
    if (this.order || this.disabled || !s || !action) return;
    const q = { crossing: action, renew: false, runId: s.squad.runId, wave: s.wave, purchases: s.squad.purchases };
    if (action !== 'cancel') this.order = q;
    this.send(q);
  }

  private release = (): void => {
    if (this.order) this.send({ ...this.order, crossing: 'release', renew: false });
    this.order = undefined;
  };

  reset(): void {
    this.order = this.active = undefined;
    this.lastWave = this.warning = this.renewed = 0;
    this.departing = false;
    this.group.visible = false;
    this.root.hidden = true;
  }

  markers(live: LiveMarker[]): void {
    const c = this.active?.crossing;
    if (!c || c.route === 'evacuated' || c.route === 'gone') return;
    live.push({ kind: 'ferry', ...(c.route === 'plaza' ? BACKUP_PICKUP : PICKUP) });
    if (c.booth) live.push({ kind: 'booth', ...LIFT_BOOTH });
    if (['waiting', 'stay', 'follow', 'riding'].includes(c.job)) live.push({ kind: 'mechanic', ...this.mechanic });
  }

  frame(s: ZombieStateMessage | null, me: SimPlayer, id: number, tick: number, yaw: number, peds: readonly PedSnapshot[],
    cars: readonly VehicleSnapshot[], busy: boolean, bus?: Bus): void {
    const c = s?.crossing;
    if (!s || !c || s.phase === 'idle' || (s.phase === 'over' && c.route !== 'evacuated') || (c.route === 'gone' && s.wave !== 6)) {
      if (this.active) this.reset();
      return;
    }
    const old = this.active;
    this.active = s;
    if (c.route === 'evacuated') {
      if (!this.departing && old && bus) horn(bus);
      this.departing = this.disabled = this.button.hidden = true;
      this.order = undefined;
      this.group.visible = false;
      this.root.hidden = busy;
      this.heading.textContent = 'PASSENGERS';
      const names = c.members.map(m => (m.id === id ? 'You' : this.names.get(m.id) ?? 'Player ' + m.id) +
        (m.patient ? ' · carried' : '')).join(', ');
      if (this.copy.textContent !== names) this.copy.textContent = names;
      return;
    }
    const leaving = s.phase === 'breather' && s.wave === 5;
    const warn = c.impact > tick;
    if (old && ((this.lastWave < 4 && s.wave === 4) || (warn && c.impact !== this.warning) ||
        (leaving && old.phase !== 'breather'))) {
      if (bus) horn(bus);
    }
    this.lastWave = s.wave;
    this.warning = c.impact;
    this.root.hidden = busy;
    this.group.visible = c.route !== 'gone';
    const pickup = c.route === 'plaza' ? BACKUP_PICKUP : PICKUP;
    this.ferry.position.set(pickup.x, 0, pickup.z);
    this.booth.visible = c.booth;
    this.help.visible = c.job === 'waiting';
    this.path.visible = warn;
    const van = c.van ? cars.find(v => v.id === CROSSING_VAN) : undefined;
    const person = peds.find(p => p.id === ZOMBIE_ALLY_ID_END - 1);
    if (c.job === 'waiting') this.mechanic = { ...MECHANIC };
    else if (c.job === 'riding' && van) this.mechanic = van;
    else if (person) this.mechanic = person;

    const toward = (at: { x: number; z: number }, name: string) => {
      const dx = at.x - me.x, dz = at.z - me.z;
      return bearingArrow(dx, dz, yaw) + ' ' + name + ' · ' + Math.round(Math.hypot(dx, dz)) + ' m';
    };
    const personName = (who: number) => who === id ? 'You' : this.names.get(who) ?? 'Player ' + who;
    const ferry = toward(this.ferry.position, c.route === 'plaza' ? 'Plaza pickup' : 'South causeway');
    let title = 'FERRY AFTER WAVE 5', detail = ferry;
    const aboard = c.members.filter(m => m.inside).length;
    if (c.route === 'gone') {
      title = 'FERRY GONE';
      detail = 'Squad stayed · Wave 6';
    } else if (warn) {
      title = 'BRUTE · CLEAR THE LANE';
      detail = 'Cruiser sliding west · Take the east walk';
    } else if (leaving) {
      title = 'BOARDING · ' + Math.max(0, Math.ceil((s.nextAt - tick) / TICK_HZ)) + 's' + (c.delayed ? ' · EXTENDED' : '');
      const waiting = c.members.filter(m => !m.vote && !(m.inside && m.patient && !m.away));
      detail = ferry + ' · ' + aboard + '/' + c.members.length + ' inside';
      if (me.vehicle) detail += '\nGet out to board';
      if (waiting.length) detail += '\n' + waiting.map(m => personName(m.id) +
        (m.away ? ' offline' : m.patient ? ' down' : m.inside ? ' to confirm' : ' missing')).join(', ');
      if (['riding', 'stay', 'follow'].includes(c.job)) detail += '\nLeaving now loses the mechanic';
    } else if (c.job === 'waiting') {
      title = 'PELICAN FUEL · OPTIONAL';
      detail = toward(MECHANIC, 'Mechanic') + '\nHelp by wave 2 clear for a van';
    } else if (s.wave >= 4) {
      title = c.route === 'plaza' ? 'BRIDGE CLOSED · BACKUP' : 'FERRY · ' + aboard + '/' + c.members.length + ' INSIDE';
      detail = ferry + '\n' + (c.route === 'plaza' ? 'Rally now' : 'Cross during the fight') +
        ' · ' + (c.delayed ? '20' : '10') + 's after clear';
      if (s.wave === 5 && c.booth) detail += '\n' + toward(LIFT_BOOTH, 'Delay lift');
      if (c.job === 'riding') detail += '\nStop and let the mechanic out';
      else if (c.job === 'stay') detail += '\n' + toward(this.mechanic, 'Mechanic waiting');
      else if (c.job === 'safe') detail += '\nMechanic safe';
      else if (c.job === 'follow' && !c.van) detail += '\nVan lost · Escort on foot';
    } else if (c.job === 'stay' || c.job === 'follow' || c.job === 'riding') {
      title = c.job === 'riding' ? 'MECHANIC ABOARD' : c.job === 'stay' ? 'MECHANIC WAITING' : 'ESCORT THE MECHANIC';
      detail = (c.job === 'riding' ? ferry : toward(this.mechanic, 'Mechanic')) + '\n' +
        (c.van ? (c.job === 'riding' ? 'Stop to unload' : van ? toward(van, 'Van') : 'Van at Pelican Fuel') : 'Van lost · Continue on foot');
    } else if (c.job === 'lost' || c.job === 'missed') detail += '\nMechanic lost · Go on foot';
    if (this.heading.textContent !== title) this.heading.textContent = title;
    if (this.copy.textContent !== detail) this.copy.textContent = detail;
    this.root.dataset.urgent = String(warn || leaving);
    this.disabled = busy || document.hidden || !c.action || (c.action === 'delay' && s.scrap < DELAY_COST);
    if (this.order) {
      if (this.disabled || this.order.crossing !== c.action || this.order.wave !== s.wave || this.order.runId !== s.squad.runId ||
          (old?.crossing?.endsAt && !c.endsAt)) this.release();
      else if (tick - this.renewed >= TICK_HZ / 3) {
        this.send({ ...this.order, renew: true });
        this.renewed = tick;
      }
    }
    this.button.hidden = !c.action;
    if (c.action) {
      const tone = crossingTone(c.action);
      setHoldTone(this.button, tone);
      const end = tone ? c.endsAt : 0;
      const prompt = end ? '' : (tone ? 'Hold ' : '') + (this.touch ? '' : 'F8 · ');
      const seconds = end ? Math.max(0, Math.ceil((end - tick) / TICK_HZ)) : CROSSING_HOLD / TICK_HZ;
      const detail = this.disabled && c.action === 'delay' ? ' · ' + s.scrap + ' held' : tone ? ' · ' + seconds + 's' : '';
      const text = prompt + labels[c.action] + detail;
      if (this.caption.data !== text) this.caption.data = text;
      drawHold(this.meter, labels[c.action], end, tick, CROSSING_HOLD);
    }
  }

  dispose(): void {
    window.removeEventListener('keydown', this.key);
    window.removeEventListener('keyup', this.key);
    window.removeEventListener('blur', this.release);
    this.root.remove();
    this.style.remove();
    this.group.removeFromParent();
    this.group.traverse(o => {
      if (o instanceof Mesh) {
        o.geometry.dispose();
        o.material.map?.dispose();
        o.material.dispose();
      }
    });
  }
}
