import * as THREE from 'three/webgpu';
import type { PlayerSnapshot, RosterRow, ZombieStateMessage } from '@game/shared';

type Body = Pick<PlayerSnapshot, 'id' | 'health' | 'x' | 'y' | 'z' | 'yaw'>;
type Row = Pick<RosterRow, 'id' | 'deaths' | 'name'>;

function headstone(name: string) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 320;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#303637';
  ctx.fillRect(0, 0, 512, 320);
  ctx.strokeStyle = ctx.fillStyle = '#ead8ae';
  ctx.lineWidth = 5;
  ctx.strokeRect(12, 12, 488, 296);
  ctx.textAlign = 'center';
  ctx.font = 'bold 100px serif';
  ctx.fillText('R.I.P.', 256, 132);
  ctx.fillRect(155, 165, 202, 4);
  ctx.font = 'bold 62px sans-serif';
  ctx.fillText(name, 256, 255, 448);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const plaque = new THREE.MeshBasicMaterial({ map });
  const granite = new THREE.MeshStandardMaterial({ color: 0xa8aca6, roughness: 0.95 });
  const outline = new THREE.Shape();
  outline.moveTo(-0.36, 0);
  outline.lineTo(-0.36, 0.72);
  outline.quadraticCurveTo(0, 1.18, 0.36, 0.72);
  outline.lineTo(0.36, 0);
  outline.closePath();
  const slab = new THREE.ExtrudeGeometry(outline, {
    depth: 0.16, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 1,
  });
  slab.translate(0, 0.14, -0.08);
  const base = new THREE.BoxGeometry(0.92, 0.2, 0.42);
  base.translate(0, 0.05, 0);
  const face = new THREE.PlaneGeometry(0.62, 0.39);
  const group = new THREE.Group();
  group.add(new THREE.Mesh(base, granite), new THREE.Mesh(slab, granite));
  for (const side of [-1, 1]) {
    const sign = new THREE.Mesh(face, plaque);
    sign.position.set(0, 0.56, side * 0.103);
    if (side < 0) sign.rotation.y = Math.PI;
    group.add(sign);
  }
  return { group, dispose() {
    group.removeFromParent();
    base.dispose();
    slab.dispose();
    face.dispose();
    granite.dispose();
    plaque.dispose();
    map.dispose();
  } };
}

/** The roster confirms final deaths. Take the first matching body position once,
 * including its floor, so later corpse movement or disconnects leave the stone in place. */
export class TeamGraves {
  private run: number | undefined;
  private readonly pending = new Map<number, string>();
  private readonly stones = new Map<number, ReturnType<typeof headstone>>();

  constructor(private readonly scene: THREE.Object3D, private readonly make = headstone) {}

  state(state: { phase: ZombieStateMessage['phase']; squad: { runId: number } }): void {
    const active = state.phase === 'wave' || state.phase === 'breather';
    const next = active ? state.squad.runId : undefined;
    // On a late join the roster can arrive before the first run baseline.
    if (next === undefined || (this.run !== undefined && this.run !== next)) this.dispose();
    this.run = next;
  }

  roster(rows: readonly Row[], self: number): void {
    this.pending.clear();
    for (const row of rows) {
      // A successful revive point resets the run death flag. Keep a grave
      // across a disconnect, but allow a later elimination at a new position.
      if (!row.deaths) {
        this.stones.get(row.id)?.dispose();
        this.stones.delete(row.id);
      } else if (row.id !== self && !this.stones.has(row.id)) {
        this.pending.set(row.id, row.name || 'Player ' + row.id);
      }
    }
  }

  snapshot(players: readonly Body[]): void {
    if (this.run === undefined || !this.pending.size) return;
    for (const p of players) {
      const name = this.pending.get(p.id);
      if (!name || p.health > 0) continue;
      const stone = this.make(name);
      stone.group.position.set(p.x, p.y, p.z);
      stone.group.rotation.y = p.yaw;
      this.scene.add(stone.group);
      this.stones.set(p.id, stone);
      this.pending.delete(p.id);
    }
  }

  dispose(): void {
    for (const stone of this.stones.values()) stone.dispose();
    this.pending.clear();
    this.stones.clear();
    this.run = undefined;
  }
}
