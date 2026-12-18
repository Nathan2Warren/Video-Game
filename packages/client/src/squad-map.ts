import { POCKET_ZONE, type PlayerSnapshot, type Pt, type RosterRow, type ZombieStateMessage } from '@game/shared';
import { minimapShown, worldToScreen, type MapView } from './map-math';

type Peer = Pick<PlayerSnapshot, 'id' | 'health' | 'x' | 'z'>;
type Member = Pick<RosterRow, 'id' | 'survivor' | 'name'>;
type State = Pick<ZombieStateMessage, 'joined' | 'phase' | 'care'>;
const MINT = '#59ffbf';
const CORAL = '#ff7067';
const INK = '#06202a';

/** Keep nearby squadmates clear of the local chevron, including passengers sharing a car. */
export function squadPoint(point: Pt, radius: number, unit: number) {
  const d = Math.hypot(point.x, point.z);
  const inner = 14 * unit;
  if (!d) return { pt: { x: 0, z: inner }, clamped: false };
  const scale = Math.max(inner, Math.min(d, radius - 13 * unit)) / d;
  return { pt: { x: point.x * scale, z: point.z * scale }, clamped: d > radius };
}

/** Roster membership drops immediately on disconnect. Snapshots can retain the body. */
export class SquadMap {
  private readonly roster = new Map<number, Member>();
  private readonly patients = new Set<number>();
  private active = false;

  setRoster(rows: readonly Member[], local: number): void {
    this.roster.clear();
    for (const row of rows) if (row.id !== local) this.roster.set(row.id, row);
  }

  setState(state: State | null, local: number): void {
    // Patients leave the standing roster until revived. A normal knockdown isn't a rescue.
    this.patients.clear();
    if (state?.care) for (const p of state.care.patients) this.patients.add(p.id);
    this.active = !!state && state.phase !== 'idle' && state.phase !== 'over' && (state.joined || this.patients.has(local));
  }

  member(peer: Peer): Member | undefined {
    if (!this.active || peer.health <= 0) return;
    const row = this.roster.get(peer.id);
    if (row && (row.survivor || this.patients.has(peer.id)) && minimapShown(peer.x, peer.z, POCKET_ZONE)) return row;
  }

  mini(c: CanvasRenderingContext2D, peers: readonly Peer[], project: (x: number, z: number) => Pt, radius: number, unit: number): void {
    if (!this.active || !this.roster.size) return;
    // Draw rescue markers last when several teammates share a bearing.
    for (let pass = 0; pass < (this.patients.size ? 2 : 1); pass++) {
      for (const peer of peers) {
        if (!this.member(peer) || this.patients.has(peer.id) !== (pass === 1)) continue;
        const { pt, clamped } = squadPoint(project(peer.x, peer.z), radius, unit);
        marker(c, pt, unit, pass === 1, clamped);
      }
    }
  }

  full(c: CanvasRenderingContext2D, peers: readonly Peer[], view: MapView, w: number, h: number, me: Pt): void {
    if (!this.active || !this.roster.size) return;
    const markers: { pt: Pt; text: string; rescue: boolean }[] = [];
    const occupied = [{ ...worldToScreen(view, w, h, me.x, me.z), half: 10 }];
    c.save();
    c.font = '700 12px system-ui,sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (const p of peers) {
      const row = this.member(p);
      if (!row) continue;
      const pt = worldToScreen(view, w, h, p.x, p.z);
      if (pt.x < 0 || pt.x > w || pt.z < 0 || pt.z > h) continue;
      const rescue = this.patients.has(p.id);
      const distance = Math.round(Math.hypot(p.x - me.x, p.z - me.z));
      const text = (rescue ? 'Revive ' : '') + (row.name || 'Player ' + row.id) + ' · ' + distance + ' m';
      markers.push({ pt, text, rescue });
      occupied.push({ ...pt, half: 10 });
    }
    for (const { pt, text, rescue } of markers) {
      marker(c, pt, 1.45, rescue, false);
      const half = Math.min(98, c.measureText(text).width / 2 + 7);
      const x = Math.max(half + 3, Math.min(w - half - 3, pt.x));
      // Try both sides of a shared vehicle. Leave room for the map toolbar and supply chips.
      for (let i = 0; i < h / 11; i++) {
        const z = pt.z + (i % 2 ? -1 : 1) * (23 + 22 * Math.floor(i / 2));
        if (z < 64 || z > h - 64) continue;
        if (occupied.some(l => Math.abs(l.z - z) < 21 && Math.abs(l.x - x) < half + l.half + 2)) continue;
        occupied.push({ x, z, half });
        c.beginPath();
        c.roundRect(x - half, z - 10, half * 2, 20, 6);
        c.fillStyle = INK;
        c.fill();
        c.fillStyle = rescue ? '#ffaba4' : MINT;
        c.fillText(text, x, z, half * 2 - 10);
        break;
      }
    }
    c.restore();
  }
}

function marker(c: CanvasRenderingContext2D, at: Pt, scale: number, rescue: boolean, edge: boolean): void {
  c.save();
  c.translate(at.x, at.z);
  c.scale(scale, scale);
  c.fillStyle = rescue ? CORAL : MINT;
  c.strokeStyle = INK;
  c.lineWidth = 2;
  c.lineJoin = 'round';
  if (edge) {
    c.save();
    c.rotate(Math.atan2(at.z, at.x));
    c.beginPath();
    c.moveTo(12, 0);
    c.lineTo(3, -6);
    c.lineTo(3, 6);
    c.closePath();
    c.stroke();
    c.fill();
    c.restore();
  }
  c.beginPath();
  c.arc(0, 0, 6, 0, Math.PI * 2);
  c.stroke();
  c.fill();
  c.fillStyle = INK;
  if (rescue) {
    c.fillRect(-4, -1.25, 8, 2.5);
    c.fillRect(-1.25, -4, 2.5, 8);
  } else {
    c.beginPath();
    c.arc(0, -2, 1.85, 0, Math.PI * 2);
    c.fill();
    c.beginPath();
    c.ellipse(0, 3, 3.5, 2.7, 0, Math.PI, 2 * Math.PI);
    c.fill();
  }
  c.restore();
}
