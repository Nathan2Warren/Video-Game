import { recordRoofM, type FacadeShape, type FaceSpec, type Feature } from '@game/shared/miami-heroes';
import type { DecoHeroesOptions, HeroFootprint } from './deco-heroes-view';

/** Synthetic shop fronts for the dev gallery only. No Miami lot, map entry or collider. */
interface Sample {
  id: string;
  name: string;
  face: Omit<FaceSpec, 'edge'>;
  shape?: Partial<FacadeShape>;
}

interface Row {
  key: string;
  title: string;
  samples: [Sample, Sample, Sample];
}

function fin(name: string, options: Partial<Extract<Feature, { type: 'fin' }>>): Sample {
  return {
    id: 'DECO-K15', name,
    face: {
      bays: [{ w: 0, windows: 'single' }, { w: 2.6, windows: 'none' }, { w: 0, windows: 'single' }],
      features: [{ type: 'fin', u: 4, w: 1.1, y0: 0.9, y1: 8.2, out: 2.3, colour: 'trim', closed: true, ...options }],
    },
  };
}

const curved = { corners: [{ at: 0, radius: 2.6 }, { at: 1, radius: 2.6 }] };
const porch: Feature = { type: 'porch', h: 0.5, out: 3, steps: true, rail: false };

export const ROWS: Row[] = [
  {
    key: 'curves', title: 'Ledges & curves',
    samples: [
      { id: 'DECO-K2', name: 'Wraparound eyebrow', shape: curved, face: {
        windows: 'wide', features: [{ type: 'eyebrow', storeys: [0], out: 0.9, thick: 0.22, wrap: 3, colour: 'accent' }],
      } },
      { id: 'DECO-K1', name: 'Straight eyebrow', face: {
        windows: 'wide', features: [{ type: 'eyebrow', storeys: [0], out: 0.9, thick: 0.22, colour: 'accent' }],
      } },
      { id: 'DECO-K5', name: 'Streamline corner', shape: { ...curved, defaultFace: { windows: 'ribbon' } }, face: { windows: 'corner' } },
    ],
  },
  {
    key: 'walls', title: 'Openings & finishes',
    samples: [
      { id: 'DECO-K3', name: 'Portholes', face: {
        windows: 'none', features: [1.6, 4, 6.4].map((u) => ({ type: 'porthole', u, y: 2.3, r: 0.86 })),
      } },
      { id: 'DECO-K4', name: 'Glass-block panel', face: {
        bays: [{ w: 0, windows: 'none' }], features: [{ type: 'glassblock', u0: 1.1, u1: 6.9, y0: 0.6, y1: 3.8 }],
      } },
      { id: 'DECO-K9', name: 'Keystone cladding', face: { windows: 'none', features: [
        { type: 'band', y0: 3.95, y1: 4.15, colour: 'accent', out: 0.15 },
      ] } },
    ],
  },
  {
    key: 'crowns', title: 'Crowns & bands',
    samples: [
      { id: 'DECO-K6', name: 'Ziggurat crown', face: { windows: 'pair', features: [
        { type: 'crown', u0: 0, u1: 8, colour: 'accent', steps: Array.from({ length: 4 }, () => ({ inset: 0.8, h: 0.65 })) },
      ] } },
      { id: 'DECO-K7', name: 'Stepped parapet', face: { windows: 'pair', features: [
        { type: 'pylon', u0: 0.4, u1: 7.6, y0: 4.2, y1: 5.4, out: 0.2, colour: 'accent', steps: [{ inset: 1.3, h: 0.55 }, { inset: 0.8, h: 0.42 }] },
      ] } },
      { id: 'DECO-K8', name: 'Speed-line bands', face: { windows: 'pair', features: [
        { type: 'band', y0: 3.85, y1: 4.85, colour: 'accent', out: 0.18, lines: 4 },
      ] } },
    ],
  },
  {
    key: 'porches', title: 'Porches & shade',
    samples: [
      { id: 'DECO-K10', name: 'Terrazzo porch', face: { windows: 'shopfront', features: [porch] } },
      { id: 'DECO-K11', name: 'Tubular porch rail', face: { windows: 'shopfront', features: [{ ...porch, rail: true }] } },
      { id: 'DECO-K12', name: 'Canvas awning', face: { windows: 'shopfront', features: [
        { type: 'awning', u0: 0.3, u1: 7.7, y: 4, out: 2.3, drop: 1, colour: '#B54242', stripe: 'trim' },
      ] } },
    ],
  },
  {
    key: 'shelter', title: 'Arcades & eaves',
    samples: [
      { id: 'DECO-K13', name: 'Arched loggia', face: { windows: 'arch', spacing: 2.65 } },
      { id: 'DECO-K14', name: 'Barrel-tile roof', face: { windows: 'arch' },
        shape: { rooftop: { units: 0, bulkhead: false, tile: { rise: 1.6, run: 2.4, colour: '#AF4D31' } } } },
      { id: 'DECO-N5', name: 'Emissive cove strip', face: { windows: 'shopfront', features: [
        { type: 'canopy', u0: 0.3, u1: 7.7, y: 3.8, out: 2.1, colour: 'accent', rods: false },
        { type: 'neonLine', u0: 0.4, u1: 7.6, y: 3.72, out: 2, colour: 'neon' },
      ] } },
    ],
  },
  {
    key: 'fins', title: 'Blade profiles',
    samples: [
      fin('Stepped fin', { shape: 'stepped', colour: 'accent' }),
      fin('Round fin', { shape: 'round', colour: '#B04A50' }),
      fin('Plain fin', { shape: 'plain', colour: 'accent' }),
    ],
  },
  {
    key: 'signs', title: 'Signed fins',
    samples: [
      fin('Breakwaiter · stacked', { signFace: 'both', sign: { text: 'BREAKWAITER', vertical: true, colour: '#FF437E' } }),
      fin('Coloni · horizontal', { signFace: 'front', w: 2.5, sign: { text: 'COLONI', vertical: false, colour: '#1BBAEA' } }),
      fin('Coloni · stacked', { signFace: 'both', sign: { text: 'COLONI', vertical: true, colour: '#1BBAEA' } }),
    ],
  },
];

// Leave blank space between views. All samples share one production batch and sign atlas.
export const rowCentre = (i: number) => (i - (ROWS.length - 1) / 2) * 60;
export const sampleCentre = (i: number, column: number) => rowCentre(i) + (column - 1) * 10.5;

export function demoOptions(): DecoHeroesOptions {
  const footprints = new Map<string, HeroFootprint>();
  const records = ROWS.flatMap((row, i) => row.samples.map(({ face, shape }, column) => {
    const key = 'demo-' + row.key + '-' + column;
    const record: FacadeShape = {
      key, buildingId: key, gameName: 'Deco', floors: 1, groundM: 4.5, floorToFloorM: 3.5, parapetM: 0.6,
      windowPattern: 'punched', litShare: 1, groundUse: 'cafe',
      colours: {
        wall: '#F7EBC5', trim: '#FDF9EF', accent: '#166675', frame: '#31525F',
        glass: '#658595', neon: '#FF547B', porch: '#E8B2A2',
      },
      faces: [{ edge: 0, ...face }], defaultFace: { windows: 'none' },
      rooftop: { units: 0, bulkhead: false }, ...shape,
    };
    const x = sampleCentre(i, column);
    footprints.set(key, { id: key, roofM: recordRoofM(record), outline: [[x - 4, 0], [x + 4, 0], [x + 4, -7], [x - 4, -7]] });
    return record;
  }));
  return { records, footprints: async () => footprints };
}
