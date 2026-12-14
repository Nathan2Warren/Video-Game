/**
 * Checks a draft facade record: checkFacade against its footprint, triangle count through the Deco kit, sign atlas use.
 *   cd /home/user/Video-Game && pnpm exec tsx /home/user/mi6/check-record.ts /path/to/draft.json
 */
import { readFileSync } from 'node:fs';
import { checkFacade, placeFacade, placeFootprint, faceFrames, type FacadeShape } from '/home/user/Video-Game/packages/shared/src/world/miami/deco-facade.ts';
import { miamiToLocal } from '/home/user/Video-Game/packages/shared/src/world/miami/frame.ts';
import { DecoBuilder } from '/home/user/Video-Game/packages/client/src/miami/deco-kit.ts';
import { SignAtlas } from '/home/user/Video-Game/packages/client/src/miami/deco-heroes-view.ts';

const file = process.argv[2];
if (!file) throw new Error('usage: check-record.ts <record.json>');
const raw = JSON.parse(readFileSync(file, 'utf8')) as FacadeShape & { provenance?: unknown; refs?: unknown; frame?: unknown };
delete raw.provenance; delete raw.refs; delete raw.frame;
const buildings = JSON.parse(readFileSync('/home/user/Video-Game/assets/miami/buildings.json', 'utf8')) as { items: { id: string; outline: [number, number][]; roofM: number }[] };
const b = buildings.items.find((x) => x.id === raw.buildingId);
if (!b) throw new Error(`footprint ${raw.buildingId} not in buildings.json`);
const r = placeFacade(raw);
const fp = placeFootprint({ id: b.id, outline: b.outline, roofM: b.roofM });
console.log(`${raw.key} on ${b.id}: LiDAR roof ${b.roofM} m; record roof ${(raw.groundM + (raw.floors - 1) * raw.floorToFloorM + raw.parapetM).toFixed(2)} m`);
for (const f of faceFrames(fp.outline)) {
  const l = miamiToLocal(f.x, f.z);
  console.log(`  edge ${f.edge}: ${f.length.toFixed(2)} m, faces ${f.facing.toFixed(0)} deg, u 0 at local (${l.x.toFixed(2)}, ${l.z.toFixed(2)})`);
}
const errs = checkFacade(r, fp.outline, fp.roofM);
console.log(errs.length ? `checkFacade: ${errs.length} problem(s)\n  ${errs.join('\n  ')}` : 'checkFacade: ok');
const atlas = new SignAtlas();
const builder = new DecoBuilder();
builder.add(r, fp.outline, { atlas, halos: true });
let tris = 0;
const per: string[] = [];
for (const [slot, p] of builder.finish()) { tris += p.index.length / 3; per.push(`${slot} ${p.index.length / 3}`); }
console.log(`triangles: ${tris} (${per.join(', ')}); budget per landmark: about 20,000, hard limit 30,000`);
const layout = atlas.layout();
console.log(`signs: ${atlas.signs}; alone in a 1024 px atlas: scale ${layout.scale}, dropped ${JSON.stringify(layout.dropped)}`);
console.log(`palms: ${builder.palms.length}`);
if (errs.length) process.exit(1);
