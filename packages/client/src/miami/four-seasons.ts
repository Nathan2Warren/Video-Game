import { edgeFrames, seasonsBlade, seasonsBox, seasonsRoof, type TowerShaft } from '@game/shared/miami-towers';
import type { ShaftPrism } from './shaft-kit';

/** The same curtain wall wraps both surveyed plans. The top two floors
 * continue past the slab. Seven podium storeys + 14 hotel + 43 residences.
 * A wide hotel blade splits into two narrow fins above it. */
export function seasonsSkin(prisms: ShaftPrism[], shaft: TowerShaft) {
  const upper = prisms.reduce((a, b) => a.top > b.top ? a : b);
  const ring = upper.rings[0]!;
  const east = edgeFrames(ring).reduce((a, b) => a.nx > b.nx ? a : b);
  const deck = 231.95; // pt-w51806483 P90, below the roof screen
  const pitch = (deck - shaft.fromM) / 57;
  const split = shaft.fromM + 14 * pitch;
  const glass: TowerShaft = { ...shaft, floorM: pitch, floors: 57, roofM: deck,
    colours: { frame: '#E1DCD0', glass: '#7BA6B6', spandrel: '#8aa4af' }, bandM: 0.54 };
  const hotel: ShaftPrism[] = [], homes: ShaftPrism[] = [];
  for (const p of prisms) {
    const top = p === upper ? deck : p.top;
    hotel.push({ ...p, raised: false, top: split, openTop: true, parapetAt: top });
    homes.push({ ...p, raised: false, from: split, top });
  }
  const trim = (outline: [number, number][], from: number, top: number, finish: string, raised = false) =>
    homes.push({ rings: [outline], from, top, finish, raised, faces: 'SSSS' });
  const blade = seasonsBlade(east.len);
  const strip = (a: number, b: number, from: number, top: number, out: number) =>
    trim(seasonsBox(east, a, b, -0.04, out), from, top, glass.colours.frame);
  strip(blade - 0.85, blade + 0.85, shaft.fromM, deck, 0.26);
  strip(blade + 4.6, blade + 5.14, shaft.fromM, deck, 0.16);
  strip(blade + 0.85, blade + 4.6, shaft.fromM, split, 0.19);
  // Leave all 57 horizontal bands in the curtain shader. Only the
  // uninterrupted blade and the return beside it need a projecting edge.
  for (const p of seasonsRoof(ring, deck, upper.top)) {
    trim(p.outline, p.y0, p.y1, p.finish, p.y0 > deck);
    // Handoff 5b, Key Biscayne. Only the short outward lintel reads pale at night.
    if (p.y0 > deck) homes.at(-1)!.litFace = { edge: 2, colour: '#F1EFE3' };
  }
  return { hotel, homes, glass, split };
}
