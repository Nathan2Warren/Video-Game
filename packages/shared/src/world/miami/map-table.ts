import { miamiToWorld } from './frame';
import { columnView, findSection, sectionData, WHOLE_TABLE, type Inflate, type MiamiColumn, type MiamiTableFile } from './tables';

/** The road classes that MI3 treats as asphalt, and the map's visible land uses (#1513). */
export const MIAMI_MAP_ROADS = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'service', 'unknown'] as const;
export const MIAMI_MAP_USES = ['park', 'grass', 'garden', 'pitch', 'golf_course', 'fairway', 'beach', 'sand', 'pier', 'marina', 'pedestrian'] as const;

// One row per ring. Holes immediately follow their shell, with no copied feature attributes.
export const MIAMI_MAP_ENUMS = { kind: [...MIAMI_MAP_ROADS, ...MIAMI_MAP_USES, 'building', 'island', 'hole'], bridge: ['no', 'yes'] } as const;
export const MIAMI_MAP_COLUMNS: readonly MiamiColumn[] = [
  { name: 'kind', type: 'u8' },
  { name: 'bridge', type: 'u8' },
  { name: 'width', type: 'f32' },
  { name: 'path', type: 'line' },
];

export interface MiamiMapLayer {
  readonly count: number;
  /** Index in the layer's class array, or 0 for islands and buildings. */
  readonly kind: Uint8Array;
  readonly bridge: Uint8Array;
  /** Metres for lines. Zero denotes a polygon with its holes. */
  readonly width: Float32Array;
  /** Feature to first ring, then ring to first vertex, each with an end sentinel. */
  readonly ring: Uint32Array;
  readonly start: Uint32Array;
  /** World coordinates and unpadded feature bounds (west, north, east, south). */
  readonly xz: Float32Array;
  readonly bounds: Float32Array;
}

export interface MiamiMapData {
  readonly roads: MiamiMapLayer;
  readonly landuse: MiamiMapLayer;
  readonly buildings: MiamiMapLayer;
  /** Outline fallback for land omitted from the runtime coast. */
  readonly islands: MiamiMapLayer;
}

/** Decode once per map session. No screen tile owns a second copy of a road or footprint. */
export async function readMiamiMap(file: MiamiTableFile, inflate: Inflate): Promise<MiamiMapData> {
  const n = file.records;
  const { columns, enums } = file.meta;
  if (file.schemaVersion !== 2 || JSON.stringify(columns) !== JSON.stringify(MIAMI_MAP_COLUMNS) || JSON.stringify(enums) !== JSON.stringify(MIAMI_MAP_ENUMS)) {
    throw new Error('Miami map: unexpected schema');
  }
  const [kind, bridge, width, path] = (await Promise.all(MIAMI_MAP_COLUMNS.map(async (c, i) => {
    const section = findSection(file, WHOLE_TABLE, WHOLE_TABLE, i);
    if (!section) throw new Error(`Miami map: missing column ${i}`);
    const bytes = await sectionData(file, section, inflate);
    const data = columnView(c.type, bytes, n);
    const length = 'offsets' in data ? data.offsets.byteLength + data.points.byteLength : data.byteLength;
    if (length !== bytes.byteLength) throw new Error(`Miami map: bad column size ${i}`);
    return data;
  }))) as [Uint8Array, Uint8Array, Float32Array, { offsets: Uint32Array; points: Float32Array }];
  const { offsets, points } = path;
  const hole = MIAMI_MAP_ENUMS.kind.indexOf('hole');
  let row = 0;
  let classOffset = 0;
  function layer(classes: number): MiamiMapLayer {
    const first = row;
    let count = 0;
    while (row < n && (kind[row]! < classOffset + classes || kind[row] === hole)) {
      if (kind[row]! < classOffset || (row === first && kind[row] === hole)) throw new Error('Miami map: invalid ring order');
      if (kind[row] !== hole) count++;
      row++;
    }
    const ring = new Uint32Array(count + 1);
    const start = new Uint32Array(row - first + 1);
    const kinds = new Uint8Array(count);
    const bridges = new Uint8Array(count);
    const widths = new Float32Array(count);
    const bounds = new Float32Array(count * 4);
    const xz = new Float32Array((offsets[row]! - offsets[first]!) * 2);
    let feature = -1;
    let v = 0;
    for (let r = first; r < row; r++) {
      const a = offsets[r]!;
      const b = offsets[r + 1]!;
      if (b > points.length / 2 || b < a + (width[r] ? 2 : 3)) throw new Error('Miami map: invalid vertex range');
      if (kind[r] !== hole) {
        feature++;
        ring[feature] = r - first;
        kinds[feature] = kind[r]! - classOffset;
        bridges[feature] = bridge[r]!;
        widths[feature] = width[r]!;
      }
      start[r - first] = v / 2;
      let west = Infinity;
      let north = Infinity;
      let east = -Infinity;
      let south = -Infinity;
      for (let p = a; p < b; p++) {
        const world = miamiToWorld(points[2 * p]!, points[2 * p + 1]!);
        const x = Math.fround(world.x);
        const z = Math.fround(world.z);
        xz[v++] = x;
        xz[v++] = z;
        west = Math.min(west, x);
        north = Math.min(north, z);
        east = Math.max(east, x);
        south = Math.max(south, z);
      }
      if (kind[r] !== hole) {
        bounds[4 * feature] = west;
        bounds[4 * feature + 1] = north;
        bounds[4 * feature + 2] = east;
        bounds[4 * feature + 3] = south;
      }
    }
    ring[count] = row - first;
    start[row - first] = v / 2;
    classOffset += classes;
    return { count, ring, start, kind: kinds, bridge: bridges, width: widths, xz, bounds };
  }
  const roads = layer(MIAMI_MAP_ROADS.length);
  const landuse = layer(MIAMI_MAP_USES.length);
  const buildings = layer(1);
  const islands = layer(1);
  if (row !== n) throw new Error('Miami map: invalid feature type');
  return { roads, landuse, buildings, islands };
}
