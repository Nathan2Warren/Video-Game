import * as THREE from 'three/webgpu';
import type { MarinaLayout } from '@game/shared/miami-crossings-code';
import { MarinaView } from './marina-view';
import type { District } from './district';

export function buildMarina(d: District, layout: MarinaLayout): void {
  for (const boat of layout.boats) {
    if (!d.plan.models.includes(boat.model)) throw new Error('Missing district boat model ' + boat.model);
  }
  const deck = d.options.kit.concrete.clone() as THREE.MeshStandardMaterial;
  deck.color.multiply(new THREE.Color(0.78, 0.76, 0.72));
  d.deck = deck;
  d.marina = new MarinaView(d.options.assets, deck, d.options.trees.profile.tier, layout, d.plan.id, d.options.field);
  d.group.add(d.marina.group);
  d.track(d.marina.ready);
}
