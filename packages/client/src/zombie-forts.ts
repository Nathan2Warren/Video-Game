import * as THREE from 'three/webgpu';
import {
  barCount, panelHeight, panelSpan, planksLeft, panelStyle, GEAR_CAP, GEAR_LIMIT, GUARD_HP, panelHP, powered, SOCKETS, type Barricade, type CarCabin, type CarFort,
  type FortAction, type FortSite, type ZombieStateMessage,
} from '@game/shared';
import type { CarPose } from './car-fleet';
import { drawFieldGear, drawFootprint, FieldGearView, type GearSite } from './field-gear-view';
import { FortSound } from './fort-sound';
import { FULL_POWER } from './harbor-lighting';
import { litPoolMaterial } from './lit-pool';

const steel = 0x40484b, black = 0x202729, zinc = 0x909591, ochre = 0xdf912a, chalk = 0x8fead3;
const sides = [-1, 1];
const planks = [0x92613a, 0xaa764c, 0x805333, 0xae815a, 0x99633f];
// Allow the densest field model (wire), longest arc and one local placement preview.
const capacity = 1200 + GEAR_LIMIT * 28;
const brightCapacity = 96 + GEAR_LIMIT * 11 + 11;

export function shopPower(s: ZombieStateMessage | null): number {
  if (!s?.fort || (s.phase !== 'wave' && s.phase !== 'breather')) return 0;
  let mask = 0;
  for (let i = 0; i < s.fort.power.length; i++) {
    if (powered(s.fort.power[i]!, s.wave, s.phase)) mask |= 1 << i;
  }
  return mask;
}

/** Reuse fitted vehicle transforms and the shop wall's local axes. Two box draws and
 * one projected pool batch, including on Low. No per-fitting light or shadow. */
export class ZombieForts {
  readonly group = new THREE.Group();
  readonly sound = new FortSound();
  private origin = new THREE.Matrix4();
  private part = new THREE.Matrix4();
  private scale = new THREE.Vector3();
  private tint = new THREE.Color();
  private solid?: THREE.InstancedMesh;
  private bright?: THREE.InstancedMesh;
  private pools?: THREE.InstancedMesh;
  private readonly field = new FieldGearView();
  private readonly gearBox = this.box.bind(this);
  private run = 0;
  private lastPanels: readonly Barricade[] | undefined;
  private lastMask = -1;
  private lastFitting?: FortSite | undefined;
  private lastNear = -1;
  private lastDrawn = -1;
  private lastInstalled = -1;
  mask = 0;

  constructor(private body: (car: CarPose, out: THREE.Matrix4) => THREE.Matrix4,
    private cabin: (car: CarPose) => CarCabin) {}

  begin(s: ZombieStateMessage | null): boolean {
    if (!s || (s.phase !== 'wave' && s.phase !== 'breather')) {
      if (this.run || this.group.visible) this.reset();
      return false;
    }
    if (this.run !== s.squad.runId) this.reset();
    this.run = s.squad.runId;
    this.mask = shopPower(s);
    return true;
  }

  private batch(glow: boolean) {
    const material = glow ? new THREE.MeshBasicMaterial({ toneMapped: false }) :
      new THREE.MeshStandardMaterial({ roughness: 0.77, metalness: 0.18 });
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), material, glow ? brightCapacity : capacity);
    mesh.name = glow ? 'Refuge lamps' : 'Harbor fittings';
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.count = 0;
    this.group.add(mesh);
    return mesh;
  }

  private box(x: number, y: number, z: number, w: number, h: number, d: number, color: number,
    roll = 0, glow = false, pitch = 0) {
    const mesh = glow ? this.bright ??= this.batch(true) : this.solid ??= this.batch(false);
    if (mesh.count >= mesh.instanceMatrix.count) return;
    if (pitch) this.part.makeRotationX(pitch);
    else this.part.makeRotationZ(roll);
    this.part.scale(this.scale.set(w, h, d)).setPosition(x, y, z).premultiply(this.origin);
    mesh.setMatrixAt(mesh.count, this.part);
    mesh.setColorAt(mesh.count++, this.tint.setHex(color));
  }

  /** Tie the ends of the mesh into the sloped pillars of the actual glasshouse. */
  private edge(side: number, width: number, taper: number, c: CarCabin, base: number, top: number, color: number) {
    const mesh = this.solid ??= this.batch(false);
    if (mesh.count >= mesh.instanceMatrix.count) return;
    const dy = c.roof - c.belt;
    const dz = top - base;
    this.part.makeRotationX(Math.atan2(dz, dy)).scale(this.scale.set(0.034, Math.hypot(dy, dz), 0.034));
    this.part.elements[4] = -side * taper;
    this.part.setPosition(side * width, c.belt + dy / 2, (base + top) / 2).premultiply(this.origin);
    mesh.setMatrixAt(mesh.count, this.part);
    mesh.setColorAt(mesh.count++, this.tint.setHex(color));
  }

  private pool(z: number, w: number, d: number) {
    if (!this.pools) {
      const material = litPoolMaterial({ name: 'safehouse-light', gain: 6 });
      material.opacity = 0.8;
      this.pools = new THREE.InstancedMesh(new THREE.PlaneGeometry().rotateX(-Math.PI / 2), material, 6 + GEAR_CAP.spotlight * 2);
      this.pools.count = 0;
      this.pools.frustumCulled = false;
      this.group.add(this.pools);
    }
    if (this.pools.count < this.pools.instanceMatrix.count) {
      this.pools.setMatrixAt(this.pools.count++, this.part.makeScale(w, 1, d).setPosition(0, 0.06, z).premultiply(this.origin));
    }
  }

  private entrance(lit: boolean) {
    this.box(0, 2.59, 0.3, 0.66, 0.12, 0.3, steel);
    this.box(0, 2.51, 0.32, 0.57, 0.06, 0.19, lit ? 0xffe0a0 : zinc, 0, lit);
    this.box(0, 2.75, 0.3, 0.13, 0.2, 0.14, lit ? 0xff972f : 0x613624, 0, lit);
    if (!lit) return;
    this.box(0, 2.84, -2.7, 1.35, 0.09, 0.32, 0xffe3af, 0, true);
    this.pool(1.05, 4.4, 4);
    this.pool(-3.2, 6, 6.5);
  }

  private engine(on: boolean) {
    this.box(0, 0.09, 0, 1.03, 0.12, 0.68, black);
    this.box(0, 0.42, 0, 0.81, 0.54, 0.52, steel);
    this.box(0, 0.69, 0, 0.88, 0.19, 0.58, ochre);
    this.box(0.24, 0.8, 0, 0.14, 0.05, 0.14, black);
    for (const side of sides) {
      const z = side * 0.31;
      for (const end of sides) this.box(end * 0.48, 0.47, z, 0.055, 0.74, 0.055, black);
      this.box(0, 0.84, z, 1.015, 0.055, 0.055, black);
      for (let i = 0; i < 6; i++) this.box(-0.18, 0.23 + i * 0.06, z * 0.88, 0.34, 0.038, 0.045, black);
      this.box(0.23, 0.44, z * 0.87, 0.25, 0.21, 0.04, zinc);
      this.box(0.25, 0.46, z, 0.1, 0.07, 0.035, on ? 0x7fffb9 : 0xe63d1a, 0, true);
    }
  }

  /** Match the firing gaps used by panelShot. Slats fall away from the top down. */
  private fitting(p: Barricade, tick: number) {
    const style = panelStyle(p);
    const half = panelSpan(p), height = panelHeight(p), base = p.sill ?? (style === 'board' || style === 'bars' ? 0.5 : 0);
    const h = height - base, mid = base + h / 2, width = 2 * half;
    const hp = p.hp / panelHP(p);
    if (style === 'ladder') {
      for (const side of sides) {
        this.box(0.34 * side, (1 - p.y) / 2, 0.24, 0.065, p.y + 1, 0.09, zinc);
        this.box(0.34 * side, 0.8, 0.24, 0.08, 0.4, 0.1, ochre);
      }
      for (let y = 0; y > -p.y; y -= 0.32) this.box(0, y, 0.24, 0.68, 0.05, 0.08, steel);
      return;
    }
    if (style === 'board') {
      const age = this.sound.age(p, tick);
      const flex = age >= 0 && age < 0.6 ? Math.sin(30 * age) * 0.08 * Math.exp(-6 * age) : 0;
      if (age >= 0 && age < 0.63) for (let i = 0; i < 14; i++) {
        const size = 0.034 * (1 - age);
        this.box(Math.sin(i * 7) * half * 0.82, height - 4.9 * age * age + 0.09 * (i % 3),
          -0.36 - age * (0.5 + (i % 4) * 0.3), size, size * 0.67, size, 0xe7c99a, age * i);
      }
      for (const face of sides) for (let i = 0; i < planksLeft(p); i++) {
        const y = base + (i + 0.5) * h / 5;
        this.box(0, y, face * 0.19 - flex, width, 0.58 * h / 5, 0.065, planks[i]!);
        for (const side of sides) this.box((half - 0.1) * side, y, face * 0.23 - flex, 0.04, 0.04, 0.024, black);
      }
    } else if (style === 'bars') {
      const n = barCount(half);
      for (let i = 0; i <= n; i++) this.box(width * i / n - half, mid, 0, 0.048, h, 0.12, zinc);
      for (const y of [base, height]) this.box(0, y, 0, width, 0.14, 0.18, steel);
    } else {
      const rollup = style === 'gate' || style === 'shutter';
      for (const side of sides) this.box(side * (half - 0.04), mid, 0, 0.08, h, 0.23, steel);
      if (rollup) this.box(0, height, 0, width, 0.22, 0.36, black);
      if (!p.open) {
        const wood = style === 'door' || style === 'stairs' || style === 'patch';
        const rows = Math.max(4, Math.ceil(h / (rollup ? 0.21 : 0.33)));
        for (let j = 0; j < rows; j++) this.box(0, base + (j + 0.5) * h / rows, 0, width - 0.1, h / rows - 0.007,
          0.15, wood ? planks[j % 5]! : j % 2 ? steel : 0x59666b);
        for (const side of sides) {
          if (wood) this.box(0, mid, side * 0.1, Math.hypot(width, h) * 0.83, 0.115, 0.05, 0x4e3721, Math.atan2(h, width));
          this.box(0, mid, side * 0.15, width * 0.9, 0.12, 0.055, rollup ? ochre : zinc);
          if (style !== 'patch') this.box(0, mid, side * 0.205, 0.31, 0.059, 0.08, black);
        }
      }
    }
    for (const side of sides) {
      this.box(0, height, side * 0.24, width * 0.71, 0.083, 0.065, black);
      this.box(-side * half * 0.7 * (1 - hp), height, side * 0.28, width * 0.7 * hp, 0.04, 0.018,
        hp > 0.5 ? chalk : hp > 0.25 ? ochre : 0xd94e34, 0, true);
    }
  }

  private vehicle(car: CarPose, kit: CarFort | undefined, preview: FortAction | undefined, close: boolean) {
    const c = this.cabin(car);
    this.body(car, this.origin);
    for (const side of sides) {
      if (preview === 'plate' || (kit?.buffer ?? -1) >= 0) {
        const x = (c.bodyHalfWidth + 0.036) * side;
        // Stop at the rear arch even when a wagon's quarter glass runs past it.
        const nose = Math.max(-1.06, c.frontLow);
        const len = Math.min(c.rearLow, 0.90) - nose;
        const worn = kit?.buffer === 0;
        const h = Math.max(0.26, c.belt - 0.45);
        for (const j of sides) {
          const z = nose + len / 2 + j * len / 4;
          this.box(x, c.belt - h / 2 - 0.04, z, 0.067, h, len / 2 - 0.02, preview === 'plate' ? chalk : worn ? 0x573c32 : steel,
            worn ? j * 0.13 : 0);
          if (close) {
            this.box(x + 0.038 * side, c.belt - h * 0.55, z, 0.021, 0.049, len * 0.41, black);
            this.box(x + 0.037 * side, c.belt - 0.073, z, 0.019, 0.035, len * 0.47, zinc);
          }
          if (close) for (const end of sides) for (const row of sides) {
            this.box(x + 0.04 * side, c.belt - h / 2 - 0.04 + row * h * 0.36, z + end * len * 0.19,
              0.022, 0.041, 0.041, zinc);
          }
        }
      }
      const ghost = preview === 'refit' || preview === 'guards';
      if (!ghost && (kit?.guard ?? -1) < 0) continue;
      const health = ghost ? 1 : kit!.guard / GUARD_HP;
      const color = ghost ? chalk : health > 0.25 ? steel : 0x8f5934;
      const bars = close ? 6 : 3;
      const width = c.halfWidth + 0.04;
      const taper = 0.076;
      if (close) for (const z of [c.frontHigh, c.rearHigh]) {
        this.box(side * (width + 0.041), c.belt, z, 0.15, 0.05, 0.07, zinc);
      }
      for (let j = 0; j <= bars; j++) {
        if (!health && j && j !== bars) continue;
        const t = j / bars;
        const start = THREE.MathUtils.lerp(c.frontLow, c.frontHigh, t);
        const end = THREE.MathUtils.lerp(c.rearLow, c.rearHigh, t);
        const gauge = j && j !== bars ? 0.016 : 0.043;
        const dent = (1 - health) * Math.sin(Math.PI * t) * 0.105;
        this.box(side * (width + taper * (0.5 - t) - dent), THREE.MathUtils.lerp(c.belt, c.roof, t) - dent * 0.45,
          (end + start) / 2, gauge, gauge, end - start, color);
      }
      if (close && health) {
        this.edge(side, width, taper, c, c.frontLow, c.frontHigh, color);
        this.edge(side, width, taper, c, c.rearLow, c.rearHigh, color);
        const n = Math.ceil((c.rearHigh - c.frontHigh) / 0.115);
        for (let j = 0; j <= n; j++) {
          const z = THREE.MathUtils.lerp(c.frontHigh, c.rearHigh, j / n);
          this.box(side * (width + 0.011), (c.roof + c.belt) / 2, z, 0.02, c.roof - c.belt,
            j && j !== n ? 0.014 : 0.034, color, side * (Math.atan2(taper, c.roof - c.belt) + Math.sin(j) * (1 - health) * 0.38));
        }
      }
    }
  }

  draw(s: ZombieStateMessage, panels: readonly Barricade[], cars: readonly CarPose[], preview: FortAction | undefined,
    at: { x: number; z: number }, tick: number, banks = FULL_POWER, previewSite?: GearSite, fitting?: FortSite): void {
    // Leave static transforms and GPU buffers alone between wall events. Only
    // fitted vehicles and the brief first-hit dust need per-frame updates.
    const f = s.fort;
    let near = 0, drawn = 0, installed = 0;
    for (const site of SOCKETS) {
      const bit = 1 << (site.id - 1);
      if ((f?.missing ?? 0) & bit) continue;
      const d2 = (at.x - site.x) ** 2 + (at.z - site.z) ** 2;
      if (d2 < 64) near |= bit;
      if (d2 <= 80 ** 2) drawn |= bit;
      if (f?.power[site.shop]) installed |= bit;
    }
    const nearbyCar = !!f?.cars.length && cars.some(car => (car.x - at.x) ** 2 + (car.z - at.z) ** 2 < 60 ** 2 &&
      f.cars.some(kit => kit.id === car.id));
    const moving = !!preview || nearbyCar || panels.some(p => this.sound.age(p, tick) < 0.65);
    const fieldChanged = this.field.update(f?.gear, panels, at, banks, previewSite);
    if (this.lastFitting === fitting && !moving && !fieldChanged && panels === this.lastPanels && this.lastNear === near && this.lastDrawn === drawn &&
      this.lastInstalled === installed && this.lastMask === this.mask) return;
    this.lastFitting = fitting;
    this.lastPanels = moving ? undefined : panels;
    this.lastMask = this.mask;
    this.lastNear = near;
    this.lastDrawn = drawn;
    this.lastInstalled = installed;
    if (this.solid) this.solid.count = 0;
    if (this.bright) this.bright.count = 0;
    if (this.pools) this.pools.count = 0;
    for (const site of SOCKETS) {
      if (!(drawn & (1 << (site.id - 1)))) continue;
      const panel = panels.find(p => p.socket === site.id);
      this.origin.makeRotationY(site.yaw).setPosition(site.x, 0, site.z);
      if (f?.power[site.shop]) {
        const lit = !!(this.mask & (1 << site.shop));
        if (site.kind === 'door') this.entrance(lit);
        if (site.kind === 'generator') { this.engine(lit); continue; }
      }
      if (!panel && (near & (1 << (site.id - 1)))) {
        if (site.kind === 'generator') this.box(0, 0.045, 0, 1.08, 0.045, 0.75, steel);
        for (const end of sides) for (const face of sides) {
          const x = end * (site.half - 0.085), y = site.kind === 'generator' ? 0.075 : 1.24;
          this.box(x, y, face * 0.31, 0.095, 0.085, 0.025, chalk, 0, true);
        }
      }
    }
    if (fitting) {
      this.origin.makeRotationY(fitting.yaw).setPosition(fitting.x, fitting.y, fitting.z);
      for (const side of sides) for (const end of sides) for (const face of sides) {
        const y = end === 1 ? fitting.height - 0.08 : fitting.sill + 0.08;
        const x = side * (fitting.half - 0.08), z = face * 0.23;
        this.box(x - side * 0.1, y, z, 0.235, 0.04, 0.038, chalk, 0, true);
        this.box(x, y - end * 0.1, z, 0.04, 0.235, 0.038, chalk, 0, true);
      }
    }
    for (const panel of panels) {
      if (!panel.socket) continue;
      this.origin.makeRotationY(panel.yaw).setPosition(panel.x, panel.y, panel.z);
      this.fitting(panel, tick);
    }
    for (const unit of this.field.shown) {
      this.origin.makeRotationY(unit.yaw).setPosition(unit.x, unit.y, unit.z);
      drawFieldGear(unit, this.gearBox);
      if (unit.kind === 'spotlight' && unit.level) {
        // Wide throw + brighter core, sharing the refuge's projected ground light.
        this.pool(-6.1, 7.65, 12);
        this.pool(-4.3, 4.3, 8);
      }
    }
    if (previewSite) {
      this.origin.makeRotationY(previewSite.yaw).setPosition(previewSite.x, previewSite.y, previewSite.z);
      drawFootprint(previewSite, this.gearBox);
    }
    if (f && (nearbyCar || preview)) for (const car of cars) {
      const dist = (car.x - at.x) ** 2 + (car.z - at.z) ** 2;
      if (car.wrecked || dist > 60 ** 2) continue;
      const fit = f.cars.find(v => v.id === car.id);
      const option = f.offer?.id === car.id ? preview : undefined;
      if (fit || option) this.vehicle(car, fit, option, dist < 18 ** 2);
    }
    this.group.visible = false;
    for (const mesh of [this.solid, this.bright, this.pools]) {
      if (!mesh) continue;
      mesh.visible = mesh.count > 0;
      if (!mesh.visible) continue;
      this.group.visible = true;
      for (const buffer of [mesh.instanceMatrix, mesh.instanceColor]) {
        if (!buffer) continue;
        buffer.clearUpdateRanges();
        buffer.addUpdateRange(0, mesh.count * buffer.itemSize);
        buffer.needsUpdate = true;
      }
    }
  }

  reset() {
    this.lastPanels = undefined;
    this.field.shown.length = 0;
    this.field.preview = undefined;
    this.mask = this.run = 0;
    this.group.visible = false;
    this.sound.reset();
  }

  dispose() {
    this.reset();
    this.solid?.dispose();
    this.bright?.dispose();
    this.pools?.dispose();
  }
}
