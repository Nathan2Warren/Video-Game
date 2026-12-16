import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { HeroEntry } from '@game/shared/miami-hero-records';

/** The cinema shares its tile with New World Center. Low keeps four passes at street
 * level: painted walls and trim, windows, lettering and the pierced screen.
 * Only this tile omits the translucent halo and dynamic shadow casters.
 * Preserve the kit's night and window shaders, including the lettering atlas. */
export function compactCinema(group: THREE.Group, entries: readonly HeroEntry[]): (() => void) | undefined {
  const cinema = entries.find(e => e.record.key === 'lincoln-theatre');
  if (!cinema || entries.some(e => e !== cinema && e.tile === cinema.tile && !['new-world-center', 'miami-beach-city-hall'].includes(e.record.key))) return;
  const parts = new Map<string, THREE.Mesh>();
  group.traverse(o => {
    if (o instanceof THREE.Mesh && o.userData.miamiTile === cinema.tile) parts.set(o.name, o);
  });
  const wall = parts.get('miami-heroes:wall');
  const metal = parts.get('miami-heroes:metal');
  if (!wall || !metal) return;
  const trim = metal.geometry.clone();
  // Match the stucco vertex layout. No wash projected onto the metalwork.
  const wash = new Uint8Array(trim.getAttribute('position').count * 4);
  trim.setAttribute('wash', new THREE.Uint8BufferAttribute(wash, 4, true));
  const combined = mergeGeometries([wall.geometry, trim]);
  trim.dispose();
  if (!combined) throw new Error('Lincoln Theatre trim and wall attributes differ');
  combined.computeBoundingSphere();
  // Reuse the owned geometry object so tile teardown releases its new buffers.
  const wallCount = wall.geometry.index!.count;
  wall.geometry.dispose();
  wall.geometry.copy(combined);
  combined.dispose();
  wall.castShadow = false;
  for (const part of [metal, parts.get('miami-heroes:halo')]) {
    if (!part) continue;
    part.castShadow = false;
    part.layers.disableAll();
  }
  // The district applies its original wall index count at each LOD change.
  // Add the trim range only when the entire near facade is wanted.
  return () => {
    const g = wall.geometry;
    if (metal.visible && g.drawRange.count === wallCount) g.setDrawRange(0, g.index!.count);
  };
}
