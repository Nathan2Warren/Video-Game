import * as THREE from 'three/webgpu';
import { miamiToWorld } from '@game/shared';
import { PAMM_CANOPY_BOTTOM, pammGardens, pammRand, pammXZ, PAMM_HANGER } from '@game/shared/miami-museum-park';
import type { QualityTier } from '../quality';

/**
 * The Pérez Art Museum's hanging gardens' leaves (Patrick Blanc's planted tubes, #1475): alpha-tested cards cut from the
 * leaf sheet `props/garden/hanging-garden-cards` (tools/assets/src/make-hanging-garden-cards.ts: scanned Poly Haven fern,
 * anthurium, calathea and shrub leaves, CC0) over each tube's dark core, which pamm.ts draws in the tile's massing.
 * One merged mesh for all 67 tubes, built and freed with the museum's tile (miami-blockout-view.ts), so one draw.
 *
 * From the photos: each tube is a dense column of leaves the whole way down, leaves standing out of it on every side
 * (big anthurium and calathea among ferns and narrow shrub leaves), fuller at the head, fern fronds trailing off its
 * lower length and its foot; a dark planter ring at the bottom.
 *
 * Each card's normal is bent toward the tube's own outward direction, so the column shades as a soft round mass in
 * the sun rather than as a heap of flat planes. `glow` (1 at the tube's foot, fading up it) is where its night uplight
 * falls (pamm-light.ts).
 */

/** Atlas cells (2 x 2, row 0 on top): the dark clump, the light clump, trailing fronds, a spray of big leaves. */
const CLUMP = 0, LIGHT = 1, FRONDS = 2, SPRAY = 3;

/** By tier: rings of clump cards every `step` m down a tube, `around` cards a ring, card size times `size`, fronds at the foot. */
const DETAIL: Record<QualityTier, { step: number; around: number; size: number; sprays: number; fronds: number; drape: number }> = {
  low: { step: 1.05, around: 4, size: 1.3, sprays: 0.35, fronds: 4, drape: 2 },
  medium: { step: 0.5, around: 5, size: 1, sprays: 0.8, fronds: 7, drape: 5 },
  high: { step: 0.42, around: 6, size: 1, sprays: 1, fronds: 8, drape: 7 },
};

/** The leaf cards' arrays, world positions. */
class Cards {
  readonly pos: number[] = [];
  readonly nrm: number[] = [];
  readonly uv: number[] = [];
  readonly col: number[] = [];
  readonly glow: number[] = [];
  readonly idx: number[] = [];

  /**
   * One card: the middle of its bottom edge at `b`, `x` across it and `y` up the texture (units), `w` by `h` m, atlas
   * cell `cell`. Its front faces `out` (the tube's outward direction there), which its normal leans toward.
   */
  card(b: THREE.Vector3, x: THREE.Vector3, y: THREE.Vector3, w: number, h: number, cell: number, out: THREE.Vector3, lum: number, glow: (y: number) => number): void {
    const n = new THREE.Vector3().crossVectors(x, y).normalize();
    // Front toward the outside: flip the across axis if it faces in (the winding follows it).
    const ax = n.dot(out) < 0 ? x.clone().negate() : x;
    if (n.dot(out) < 0) n.negate();
    const shade = new THREE.Vector3().copy(out).multiplyScalar(0.75).addScaledVector(n, 0.3).add(new THREE.Vector3(0, 0.2, 0)).normalize();
    const [u0, v0] = [(cell % 2) * 0.5, Math.floor(cell / 2) * 0.5];
    const v = this.pos.length / 3;
    const corner = (sx: number, sy: number, uu: number, vv: number) => {
      const p = b.clone().addScaledVector(ax, sx * w * 0.5).addScaledVector(y, sy * h);
      this.pos.push(p.x, p.y, p.z);
      this.nrm.push(shade.x, shade.y, shade.z);
      // (glTF uvs: v down the image, so the card's bottom edge takes the cell's lower v.)
      this.uv.push(u0 + uu * 0.5, v0 + vv * 0.5);
      // A little warmer and greener than the scans' grey-blue sheen, as the photos' shade-grown leaves read.
      this.col.push(lum * (0.86 + 0.08 * (sy - 0.5)), lum, lum * 0.72);
      this.glow.push(glow(p.y));
    };
    corner(-1, 0, ax === x ? 0 : 1, 1);
    corner(1, 0, ax === x ? 1 : 0, 1);
    corner(1, 1, ax === x ? 1 : 0, 0);
    corner(-1, 1, ax === x ? 0 : 1, 0);
    this.idx.push(v, v + 1, v + 2, v, v + 2, v + 3);
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('glow', new THREE.Float32BufferAttribute(this.glow, 1));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

const UP = new THREE.Vector3(0, 1, 0);

/** Every tube's leaf cards (the museum's base at y `base`), at the tier's density. */
export function pammGardenCards(base: number, tier: QualityTier): THREE.BufferGeometry {
  const D = DETAIL[tier];
  const c = new Cards();
  const out = new THREE.Vector3(), side = new THREE.Vector3(), b = new THREE.Vector3(), x = new THREE.Vector3(), y = new THREE.Vector3();
  pammGardens().forEach((g, i) => {
    const [px, pz] = pammXZ(g.u, g.v);
    const w = miamiToWorld(px, pz);
    const top = base + PAMM_CANOPY_BOTTOM - PAMM_HANGER;
    const len = g.length - PAMM_HANGER;
    const foot = top - len;
    const r = g.radius;
    const R = (k: number, s: number) => pammRand(i * 7919 + k, s);
    // The uplight from the planter at its foot, falling off up the tube (pamm-light.ts).
    const glow = (yy: number) => Math.exp(-(yy - foot) / 2.6);
    const radial = (a: number) => out.set(Math.cos(a), 0, Math.sin(a));
    const at = (a: number, rr: number, yy: number) => b.set(w.x + Math.cos(a) * rr, yy, w.z + Math.sin(a) * rr);
    const rings = Math.max(2, Math.round(len / D.step));
    let k = 0;
    for (let ring = 0; ring < rings; ring++) {
      const t = (ring + 0.5) / rings;
      const yy = top - len * t;
      // Fuller at the head, thinning to the foot.
      const full = t < 0.18 ? 1.25 : t > 0.85 ? 0.8 : 1;
      for (let s = 0; s < D.around; s++, k++) {
        const a = ((s + (ring % 2) * 0.5) / D.around) * Math.PI * 2 + i + (R(k, 21) - 0.5) * 0.7;
        radial(a);
        side.set(-out.z, 0, out.x);
        // Turned off the surface (yaw), tipped up or down (pitch): the clump shows its face at a slant from every side.
        const yaw = (R(k, 22) - 0.5) * 1.6, pitch = (R(k, 23) - 0.5) * 0.9;
        x.copy(side).multiplyScalar(Math.cos(yaw)).addScaledVector(out, Math.sin(yaw)).normalize();
        y.copy(UP).multiplyScalar(Math.cos(pitch)).addScaledVector(out, Math.sin(pitch)).normalize();
        const size = (0.85 + R(k, 24) * 0.45) * full * D.size * (0.75 + r);
        at(a, r * 0.8, yy + (R(k, 25) - 0.5) * D.step * 0.8);
        b.addScaledVector(y, -size / 2);
        // (The head's cards stop under the beams.)
        b.y -= Math.max(0, b.y + y.y * size - (base + PAMM_CANOPY_BOTTOM - 0.05));
        const lum = 0.55 + R(k, 26) * 0.4;
        c.card(b.clone(), x.clone(), y.clone(), size, size, R(k, 27) < 0.4 ? LIGHT : CLUMP, out.clone(), lum, glow);
      }
      // A spray of big leaves standing out of it, now and then.
      if (R(ring, 28 + i) < D.sprays * 0.6) {
        const a = R(ring, 29 + i) * Math.PI * 2;
        radial(a);
        side.set(-out.z, 0, out.x);
        y.copy(out).multiplyScalar(0.75).add(new THREE.Vector3(0, 0.66, 0)).normalize();
        x.copy(side);
        const size = (0.7 + R(ring, 30) * 0.4) * D.size;
        at(a, r * 0.7, yy);
        c.card(b.clone(), x.clone(), y.clone(), size, size, SPRAY, out.clone(), 0.75 + R(ring, 31) * 0.35, glow);
      }
    }
    // Fern fronds trailing off its lower length and its foot (their stems at the cell's top: the card hangs from there).
    const trail = (a: number, yy: number, rr: number, l: number, lean: number, lum: number) => {
      radial(a);
      side.set(-out.z, 0, out.x);
      y.copy(UP).addScaledVector(out, -lean).normalize();
      at(a, rr, yy);
      b.addScaledVector(y, -l);
      c.card(b.clone(), side.clone(), y.clone(), l * 0.7, l, FRONDS, out.clone(), lum, glow);
    };
    for (let f = 0; f < D.fronds; f++) {
      trail((f / D.fronds) * Math.PI * 2 + R(f, 32), foot + 0.9 + R(f, 33) * 0.6, r * 0.75, 0.9 + R(f, 34) * 0.6, 0.25 + R(f, 35) * 0.25, 0.7 + R(f, 36) * 0.4);
    }
    for (let f = 0; f < D.drape; f++) {
      trail(R(f, 37) * Math.PI * 2, foot + len * (0.2 + R(f, 38) * 0.6), r * 0.9, 1.3 + R(f, 39) * 1.1, 0.12 + R(f, 40) * 0.15, 0.75 + R(f, 41) * 0.35);
    }
  });
  return c.geometry();
}

/** The leaf cards' material: the sheet's colour, cut at its alpha, tinted per card (vertex colour), lit at night (`emissive`). */
export function pammGardenMaterial(map: THREE.Texture | null, emissive: THREE.Node<'vec3'>): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ map, vertexColors: true, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.72, metalness: 0, name: 'pamm-gardens' });
  m.emissiveNode = emissive;
  return m;
}
