import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import {
  INFECTED_STRAINS, MessageType, HORDE_CAP, ZOMBIE_LOOK, type InfectedRole, type InfectedStateMessage,
  type InfectedZone, type PedSnapshot,
} from '@game/shared';
import { fitInfected, InfectedOutfits } from './infected-outfits';
import { heldInput, InfectedSignals, threat } from './infected-signals';

const role = (part: Partial<InfectedRole> = {}): InfectedRole => ({ id: 100, strain: 'vault', action: 'windup', until: 35, victim: 9, aim: 0, ...part });
const state = (infected: InfectedRole[] = [], zones: InfectedZone[] = []): InfectedStateMessage => ({ type: MessageType.InfectedState, infected, zones, marks: [] });
const area: InfectedZone = { kind: 'warning', x: 4, y: 1.3, z: 7, r: 2.3, start: 10, end: 40 };
const ped: PedSnapshot = { id: 100, x: 1, y: 1, z: 3, yaw: 0, health: 50, look: ZOMBIE_LOOK, running: false, down: false };
const visible = (group: THREE.Group): THREE.InstancedMesh[] => group.children.filter((m) => m.visible) as THREE.InstancedMesh[];

describe('infected warnings', () => {
  it('predicts sludge only for the splashed survivor and leaves forced movement alone', () => {
    const s = state();
    s.marks.push({ id: 9, kind: 'mire', end: 52 });
    const input = { seq: 2, yaw: 1, moveX: 0.5, moveZ: 0, buttons: 3 };
    expect(heldInput(s, 9, 51, input)).toEqual({ ...input, moveX: 0.325 });
    expect(threat(s, 9, 51)).toContain('Slowed 35%');
    expect(heldInput(s, 9, 52, input)).toBe(input);
    expect(threat(s, 9, 52)).toBe('');
    expect(heldInput(s, 1, 51, input)).toBe(input);
    s.infected.push(role({ action: 'pull', until: 40 }));
    const pulled = heldInput(s, 9, 35, input);
    expect(Math.hypot(pulled.moveX, pulled.moveZ)).toBeCloseTo(1);
    expect(threat(s, 9, 35)).toContain('pulling');
  });

  it('shows only local windups and marks, prioritising a hold until it releases', () => {
    const s = state([role(), role({ id: 101, action: 'pull', strain: 'reeler', until: 20 })]);
    s.marks.push({ id: 9, kind: 'bloom', end: 70 });
    expect(threat(s, 0, 10)).toBe('');
    expect(threat(s, 4, 10)).toBe('');
    expect(threat(s, 9, 10)).toContain('pulling');
    expect(threat(s, 9, 20)).toContain('Leap');
    expect(threat(s, 9, 35)).toContain('Bloom');
    expect(threat(s, 9, 70)).toBe('');
    expect(threat(state([role({ strain: 'brute' })]), 9, 10)).toContain('orange ring');
  });

  it('predicts movement for only the held player, for only the duration of the hold', () => {
    const intent = { seq: 3, yaw: 1, moveX: 1, moveZ: -1, buttons: 0 };
    const s = state([role()]);
    expect(heldInput(s, 9, 10, intent)).toBe(intent);
    s.infected.push(role({ id: 101, action: 'pin', until: 30 }));
    expect(heldInput(s, 1, 21, intent)).toBe(intent);
    expect(heldInput(s, 9, 21, intent)).toMatchObject({ moveX: 0, moveZ: 0, yaw: 1 });
    expect(intent).toMatchObject({ moveX: 1, moveZ: -1 });
    expect(heldInput(s, 9, 30, intent)).toBe(intent);
  });

  it('gives a Siege Brute a separate red target, with an expanding timer and a static reduced-motion boundary', () => {
    const scene = new THREE.Group();
    const cues = new InfectedSignals(scene);
    const s = state([role({ strain: 'brute', action: 'call', until: 55 })], [{ ...area, r: 3.2, end: 55 }]);
    expect(threat(s, 9, 20)).toContain('red ring');
    expect(threat(s, 7, 20)).toBe('');
    expect(threat(s, 9, 55)).toBe('');
    const render = (tick: number, reduced = false) => cues.frame(s, tick, [], () => null, () => null, reduced);
    render(25);
    const rings = visible(scene).find(m => m.geometry instanceof THREE.RingGeometry)!;
    const colour = new THREE.Color(), matrix = new THREE.Matrix4();
    rings.getColorAt(0, colour);
    expect(colour.getHex()).toBe(0xff1741);
    rings.getMatrixAt(1, matrix);
    expect(matrix.elements[0]).toBeCloseTo(3.2 / 3);
    render(40, true);
    expect(rings.count).toBe(1);
    rings.getMatrixAt(0, matrix);
    expect(matrix.elements[0]).toBeCloseTo(3.2);
    render(55);
    expect(visible(scene)).toHaveLength(0);
    cues.dispose();
  });

  it('keeps the hazard boundary at the server radius, including on floors and with reduced motion', () => {
    const scene = new THREE.Group();
    const cues = new InfectedSignals(scene);
    const s = state([], [area]);
    const render = (tick: number, reduced: boolean) => cues.frame(s, tick, [], () => null, () => null, reduced);
    render(9, false);
    expect(visible(scene)).toHaveLength(0);
    render(18, false);
    const ring = visible(scene).find((m) => m.geometry instanceof THREE.RingGeometry)!;
    expect(ring.count).toBe(2);
    const mat = new THREE.Matrix4();
    ring.getMatrixAt(0, mat);
    expect(mat.elements[0]).toBeCloseTo(area.r);
    expect(mat.elements[12]).toBeCloseTo(area.x);
    expect(mat.elements[13]).toBeCloseTo(area.y + 0.065);
    expect(mat.elements[14]).toBeCloseTo(area.z);
    render(36, true);
    expect(ring.count).toBe(1);
    render(40, true);
    expect(visible(scene)).toHaveLength(0);
    cues.dispose();
    expect(scene.children).toHaveLength(0);
  });

  it('shows an incoming attack during model load and drops the tether with either endpoint', () => {
    const scene = new THREE.Group();
    const cues = new InfectedSignals(scene);
    const s = state([role({ strain: 'reeler' })]);
    cues.frame(s, 12, [ped], () => null, () => null, false);
    expect(visible(scene)[0]?.geometry).toBeInstanceOf(THREE.RingGeometry);
    s.infected[0]!.action = 'pull';
    cues.frame(s, 12, [ped], () => null, () => ({ x: 7, y: 1, z: 4 }), false);
    expect(visible(scene)[0]?.geometry).toBeInstanceOf(THREE.CylinderGeometry);
    cues.frame(s, 12, [ped], () => null, () => null, false);
    expect(visible(scene)).toHaveLength(0);
    cues.frame(s, 12, [], () => null, () => ped, false);
    expect(visible(scene)).toHaveLength(0);
    cues.dispose();
  });
});

describe('infected silhouettes', () => {
  it('attaches to a posed rig and reuses at most two batches for every strain at the room cap', () => {
    const model = new THREE.Group();
    expect(fitInfected(model, 'characters/civilian-1')).toBeNull();
    const spine = Object.assign(new THREE.Bone(), { name: 'Bip01_Spine2' });
    const skull = Object.assign(new THREE.Bone(), { name: 'Bip01_Head' });
    spine.add(skull);
    model.add(spine);
    const fit = fitInfected(model, 'characters/civilian-1')!;
    const initial = fit.head.getWorldPosition(new THREE.Vector3());
    spine.position.x = 0.25;
    skull.position.x = 0.5;
    expect(fit.head.getWorldPosition(new THREE.Vector3()).x).toBeCloseTo(initial.x + 0.75);
    expect(fit.chest.getWorldPosition(new THREE.Vector3()).x).toBeCloseTo(0.25);
    const scene = new THREE.Group();
    const outfits = new InfectedOutfits(scene);
    for (const strain of INFECTED_STRAINS) {
      outfits.begin();
      for (let i = 0; i < HORDE_CAP; i++) outfits.dress(strain, fit);
      outfits.end();
      const shown = visible(scene);
      // The Brute has its own skinned body and needs no mutation layer.
      expect(shown.length === 0).toBe(strain === 'ordinary' || strain === 'brute');
      expect(shown.length).toBeLessThanOrEqual(2);
      for (const batch of shown) expect(batch.count).toBeLessThanOrEqual(batch.instanceMatrix.count);
    }
    outfits.dispose();
    expect(scene.children).toHaveLength(0);
  });
});
