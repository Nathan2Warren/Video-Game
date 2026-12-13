import { tileKey, tileOf } from '@game/shared';
import { findSection, groundOriginTile, MIAMI_DISTRICT_CHUNKS, sectionData, WHOLE_TABLE, type MiamiDistrictChunk, type MiamiTableFile } from '@game/shared/miami-tables';
import { browserInflate } from './miami-tables';

export type ViewIndex = Map<number, MiamiDistrictChunk>;

export async function viewIndex(file: MiamiTableFile): Promise<ViewIndex> {
  const section = findSection(file, WHOLE_TABLE, WHOLE_TABLE);
  if (!section || file.schemaVersion !== 1 || JSON.stringify(file.meta.chunks) !== JSON.stringify(MIAMI_DISTRICT_CHUNKS)) {
    throw new Error('Unknown Miami district index');
  }
  const bytes = await sectionData(file, section, browserInflate);
  if (bytes.byteLength !== file.records * 8) throw new Error('Invalid Miami district count');
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const origin = groundOriginTile();
  const owners: ViewIndex = new Map();
  for (let i = 0; i < bytes.byteLength; i += 8) {
    const { tx, tz } = tileOf(data.getUint32(i, true));
    const name = MIAMI_DISTRICT_CHUNKS[data.getUint32(i + 4, true)];
    if (!name) throw new Error('Invalid Miami district slot');
    owners.set(tileKey(tx + origin.tx, tz + origin.tz), name);
  }
  return owners;
}
