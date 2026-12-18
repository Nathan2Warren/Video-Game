import * as THREE from 'three/webgpu';
import { attribute, cameraFar, cameraPosition, cameraViewMatrix, color, float, floor, fract, fwidth, hash, mix, positionGeometry, screenCoordinate, select, smoothstep, step, texture, time, vec2, vec4 } from 'three/tsl';
import { miamiBaseY, type MiamiBlockout, type MiamiGroundField } from '@game/shared';
import { MASSING_FOOT, prismCap, prismRings, ringArea2 } from '@game/shared/miami-blockout-code';
import type { TowerEntry } from '@game/shared/miami-towers';
import { squeezeMiami } from './miami-far';
import { AERIAL_FAR, AERIAL_MAX, AERIAL_NEAR, HAZE_DAY_COLOR, HAZE_NIGHT_COLOR } from '../skyline';
import { TowerUse } from '../skyline-towers';
import type { QualityProfile } from '../quality';
import type { CrownLight } from './crown-light';
import { linear } from './podium-kit';
import { CityGlass } from './paramoon';
import { ShaftBuilder, ShaftStyle } from './shaft-kit';
import { CELL, LEASES, LIGHT_SCALE, WindowAtlas, windowGroup } from './tower-windows';

export const TOWER_FADE = 30;

/** Identical screen-door thresholds for the incoming and outgoing opaque surfaces.
 * At the end of the band no fragments of the more expensive tier survive. */
export function towerMask(end: number | THREE.Node<'float'>) {
  const distance = positionGeometry.sub(cameraPosition).length();
  const pixel = floor(screenCoordinate.xy);
  // Interleaved gradient noise avoids the clumps of a white-noise mask.
  const noise = fract(fract(pixel.x.mul(0.06711056).add(pixel.y.mul(0.00583715))).mul(52.9829189));
  return distance.lessThan((typeof end === 'number' ? float(end) : end).sub(noise.mul(TOWER_FADE)));
}

/** Exported for the skyline proxy (#1306). The shaft kit resolves the real outline,
 * shaped roofs and crown before triangulation. Keep that exact surface at all ranges. */
export function farTowerPrism(d: MiamiBlockout, b: number, entry: TowerEntry, base: number) {
  const builder = new ShaftBuilder();
  if (entry.shafts?.length) builder.add(d, b, entry, base);
  const podiums = entry.podium.tiers.map((tier) => ({
    rings: prismRings(d, d.buildingPrism[b]! + tier.prism), tier,
    bottom: base + (tier.y0 || MASSING_FOOT), top: base + tier.y1,
  }));
  return { id: entry.id, base, podiums, skin: builder.finish(), groupM: entry.lod?.windowGroupM };
}

type Run = { start: number; end: number };
type Night = THREE.UniformNode<'float', number>;

class Massing {
  readonly pos: number[] = [];
  readonly norm: number[] = [];
  readonly paint: number[] = [];
  readonly window: number[] = [];
  readonly grid: number[] = [];
  readonly index: number[] = [];
  readonly runs = new Map<number, Run>();
  readonly atlas = new WindowAtlas();

  add(b: number, prism: ReturnType<typeof farTowerPrism>, entry: TowerEntry, profile: QualityProfile) {
    const start = this.pos.length / 3;
    const wall = linear(entry.podium.colours.wall, 0.78);
    const screen = linear(entry.podium.colours.screen, 0.72);
    const glass = linear(entry.podium.colours.glass, 0.54);
    const vertex = (x: number, y: number, z: number, nx: number, ny: number, nz: number, along = 0, finish = 0) => {
      this.pos.push(x, y, z);
      this.norm.push(nx, ny, nz);
      this.paint.push(...(finish === 2 ? glass : finish === 1 ? screen : wall), profile.miamiNear);
      this.grid.push(along / 2.1, 0.26, finish, 0);
      this.window.push(0, (y - prism.base) / entry.podium.levelM, -1, 0);
    };
    for (const { rings, bottom, top, tier } of prism.podiums) {
      rings.forEach((ring, r) => {
        const sign = (ringArea2(ring) > 0 ? 1 : -1) * (r ? -1 : 1);
        ring.forEach(([x, z], i) => {
          const [u, v] = ring[(i + 1) % ring.length]!;
          const scale = sign / (Math.hypot(u - x, v - z) || 1);
          const nx = (v - z) * scale, nz = (x - u) * scale;
          const j = this.pos.length / 3;
          const upper = tier.uppers?.[i];
          const look = upper && upper !== '-' ? upper : tier.upper;
          const finish = look === 'g' || look === 'glazed' ? 2 : look === 's' || look === 'screen' ? 1 : 0;
          const length = Math.hypot(u - x, v - z);
          vertex(x, bottom, z, nx, 0, nz, 0, finish);
          vertex(u, bottom, v, nx, 0, nz, length, finish);
          vertex(u, top, v, nx, 0, nz, length, finish);
          vertex(x, top, z, nx, 0, nz, 0, finish);
          if (sign > 0) this.index.push(j, j + 2, j + 1, j, j + 3, j + 2);
          else this.index.push(j, j + 1, j + 2, j, j + 2, j + 3);
        });
      });
      const cap = prismCap(rings);
      const j = this.pos.length / 3;
      for (const [x, z] of cap.ring) vertex(x, top, z, 0, 1, 0);
      for (const k of cap.tris) this.index.push(j + k);
      if (bottom > prism.base) {
        const first = this.pos.length / 3;
        for (const [x, z] of cap.ring) vertex(x, bottom, z, 0, -1, 0);
        for (let i = cap.tris.length - 1; i >= 0; i--) this.index.push(first + cap.tris[i]!);
      }
    }
    const p = prism.skin;
    if (p) {
      const first = this.pos.length / 3;
      for (const k of p.index) this.index.push(first + k);
      for (let i = 0; i < p.position.length / 3; i++) {
        const j = i * 4, k = i * 3;
        const style = p.look[j]!, floorM = Math.max(1, p.look[j + 2]!);
        const use = p.look3[j + 1]!, coating = p.look2[j + 2]!, rail = Math.abs(coating);
        const mull = Math.max(0.3, p.look[j + 1]!);
        this.pos.push(p.position[k]!, p.position[k + 1]!, p.position[k + 2]!);
        this.norm.push(p.normal[k]!, p.normal[k + 1]!, p.normal[k + 2]!);
        const r = p.color[k]!, g = p.color[k + 1]!, blue = p.color[k + 2]!;
        this.paint.push(r, g, blue, profile.miamiFar);
        let patch = -2;
        if (style < ShaftStyle.Solid) {
          const trim = p.look3[j + (style === ShaftStyle.Ribbon ? 2 : 3)]!;
          const channel = (n: number) => ((n & 127) / 127) ** 2.2;
          const key = [b, use, style, trim, r, g, blue, rail, floorM, p.look2[j], Math.round(7.5 / mull)].join('/');
          patch = this.atlas.add(key, use, mull, style, p.look2[j]!, floorM, rail,
            new THREE.Color(r, g, blue), new THREE.Color(channel(trim >> 14), channel(trim >> 7), channel(trim)));
        }
        const width = prism.groupM ?? windowGroup(use, mull);
        // Filter the joints and the slab edges in facade metres, independently of
        // the occupied group. A lit office lease shouldn't look like a solid stripe.
        const share = style === ShaftStyle.Punched ? 0.42 : Math.min(0.48, Math.max(0.12, p.look2[j]! / floorM));
        const programme = p.look3[j]! < -0.5 ? 1 : style === ShaftStyle.LitTrim ? 3 :
          p.look2[j + 1] === 2 && style >= ShaftStyle.Solid ? 2 : 0;
        // Carry the same tier edge, blink phase or glass transmission as the shaft shader.
        const light = programme === 1 ? (p.look2[j + 3]! - p.uv[i * 2 + 1]!) / floorM : programme === 2 ? p.look3[j]! :
          coating === CityGlass.Gallery ? 0.83 : coating === CityGlass.Cobalt ? 0.12 : coating === CityGlass.Silver ? 0.44 : 1;
        this.grid.push(p.uv[i * 2]! / mull, share, -1 - Math.floor(use), light);
        this.window.push(p.uv[i * 2]! / width, (p.uv[i * 2 + 1]! - p.look[j + 3]!) / floorM, patch, programme);
      }
    }
    this.runs.set(b, { start, end: this.pos.length / 3 });
  }
}

/** Advance only through the district scheduler, one tower per step inside withSyncPipelines. */
export function* bakeTowers(d: MiamiBlockout, field: MiamiGroundField | null, name: string,
    entries: Map<number, TowerEntry>, profile: QualityProfile, night: Night, crown: CrownLight) {
  const a = new Massing();
  for (const [b, e] of entries) {
    a.add(b, farTowerPrism(d, b, e, miamiBaseY(d, b, field)), e, profile);
    yield;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(a.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(a.norm, 3));
  g.setAttribute('paint', new THREE.Float32BufferAttribute(a.paint, 4));
  g.setAttribute('grid', new THREE.Float32BufferAttribute(a.grid, 4));
  g.setAttribute('windows', new THREE.Float32BufferAttribute(a.window, 4));
  const active = new THREE.BufferAttribute(new Float32Array(a.pos.length / 3), 1);
  g.setAttribute('activeTower', active);
  g.setIndex(a.index);
  g.computeBoundingSphere();
  const { day, night: lights, side } = a.atlas.finish(name);
  const m = new THREE.MeshStandardNodeMaterial({ name: 'miami-tower-massing', roughness: 0.65 });
  squeezeMiami(m);
  const state = attribute<'float'>('activeTower', 'float');
  const paint = attribute<'vec4'>('paint', 'vec4');
  const grid = attribute<'vec4'>('grid', 'vec4');
  const w = attribute<'vec4'>('windows', 'vec4');
  const depth = cameraViewMatrix.mul(vec4(positionGeometry, 1)).z.negate();
  // Before the tile's atomic takeover, stand in for only the far-plane box.
  m.maskNode = select(state.greaterThan(0.5), towerMask(paint.w).not(), state.greaterThan(-0.5).and(depth.greaterThanEqual(cameraFar)));
  const patch = floor(w.z.add(0.5)).max(0);
  const row = floor(patch.add(0.5).div(side));
  const origin = vec2(patch.sub(row.mul(side)), row).mul(CELL).add(0.5);
  const office = grid.z.equal(-1 - TowerUse.Office);
  const home = grid.z.equal(-1 - TowerUse.Residential);
  const lease = floor(w.y).mul(LEASES).add(floor(fract(w.x.div(LEASES)).mul(LEASES)));
  const rooms = select(office, vec2(lease, floor(lease.div(CELL))), w.xy);
  const pixel = floor(fract(rooms.div(CELL)).mul(CELL));
  const uv = origin.add(pixel).div(CELL * side);
  const blur = smoothstep(0.33, 0.96, fwidth(w.x).max(fwidth(w.y)));
  const pane = step(-0.5, w.z);
  const frame = (at: THREE.Node<'float'>, width: THREE.Node<'float'>) => {
    const px = fwidth(at).max(0.002);
    const coverage = width.mul(0.5).sub(fract(at.add(0.5)).sub(0.5).abs()).div(px).add(0.5).clamp(0, 1);
    return mix(coverage, width, smoothstep(0.35, 0.98, px));
  };
  const divider = frame(grid.x, float(0.12));
  const slab = frame(w.y, grid.y);
  const opening = float(1).sub(slab).mul(float(1).sub(divider));
  const transmission = opening.div(float(1).sub(grid.y).mul(0.88));
  // Leave a dark break between flats. Preserve average transmission as it disappears.
  const breakWidth = float(0.34);
  const living = float(1).sub(frame(w.x, breakWidth)).div(float(1).sub(breakWidth));
  const panel = hash(floor(grid.x).add(floor(w.y).add(128).mul(1021)).add(4096));
  const shade = mix(panel.mul(0.5).add(0.75), float(1), smoothstep(0.4, 1, fwidth(grid.x).max(fwidth(w.y))));
  const podium = select(grid.z.greaterThan(0.5), paint.xyz.mul(mix(float(1), shade.mul(0.29), opening)), paint.xyz);
  const glazing = mix(paint.xyz.mul(0.36), podium, grid.z.greaterThan(1.5).select(float(0.25), float(1)));
  const facade = mix(texture(day, uv).rgb, texture(day, origin.div(CELL * side)).rgb, blur);
  const room = mix(texture(lights, uv).rgb, texture(lights, origin.div(CELL * side)).rgb, blur).mul(LIGHT_SCALE);
  const rows = mix(crown.even, crown.odd, mix(fract(floor(w.y).mul(0.5)).mul(2), float(0.5), blur));
  const edge = smoothstep(0.8, 1, float(1).sub(grid.w));
  const led = rows.mul(mix(step(fract(w.y), 0.21), float(0.21), blur).mul(1.45).add(edge.mul(1.25)));
  const beacon = color(0xff2a1a).mul(step(0.55, fract(time.mul(0.6).add(grid.w.mul(7))))).mul(6);
  const exterior = select(w.w.greaterThan(2.5), paint.xyz.mul(1.6), select(w.w.greaterThan(1.5), beacon, led.mul(w.w)));
  const glow = room.mul(pane).mul(transmission).mul(shade).mul(select(home, living, float(1)))
    .mul(select(w.w.lessThan(0.5), grid.w, float(1))).add(exterior);
  const haze = mix(color(HAZE_DAY_COLOR), color(HAZE_NIGHT_COLOR), night);
  const amount = smoothstep(cameraFar, cameraFar.add(AERIAL_FAR - AERIAL_NEAR), positionGeometry.sub(cameraPosition).length()).mul(AERIAL_MAX);
  const surface = mix(facade.mul(1.17), facade.mul(0.55).mul(shade), opening);
  m.colorNode = mix(mix(glazing, surface, pane), haze, amount);
  m.roughnessNode = mix(float(0.82), night.mul(0.3).add(0.14), pane);
  m.metalnessNode = pane.mul(0.45);
  m.aoNode = float(0.8);
  m.emissiveNode = glow.mul(night).add(haze.mul(amount).mul(0.35));
  const mesh = new THREE.Mesh(g, m);
  mesh.name = 'miami-tower-massing:' + name;
  mesh.frustumCulled = false;
  const runs = a.runs;
  return {
    mesh, day, lights,
    set(b: number, value: -1 | 0 | 1) {
      const run = runs.get(b);
      if (!run) return;
      active.array.fill(value, run.start, run.end);
      active.needsUpdate = true;
    },
    dispose() {
      mesh.removeFromParent();
      g.dispose();
      m.dispose();
      day.dispose();
      lights.dispose();
    },
  };
}
