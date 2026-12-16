/** Kasaya Center (#1474). Packet-local plan, metres over the owning building's miamiBaseY.
 * The OSM polygons are the eaves. Keep their entire rings at the LiDAR roof and inset the
 * glazed doors below, so both the overhang and the East Plaza can be walked under. */
export const KASAYA_BOWL = 'dt-w25312625';
export const KASAYA_CANOPY = 'dt-w741593660';
export const KASAYA_SE = 'dt-w128452681';
export const KASAYA_NE = 'dt-w128452685';
export const PROMENADE = 7;
export const GATE_7 = { x: -5712.5, z: -665, width: 28, run: 13, rise: 5.5, steps: 28 } as const;
export const EAST_DECK = 3;

export interface KasayaPrism {
  role: 'lobby' | 'promenade' | 'stair' | 'planter' | 'deck' | 'pier' | 'east-step';
  ring: [number, number][];
  bottom: number;
  top: number;
}

/** Positions on the photovoltaic roof. Centred in the two lobes and the central structural bay. */
export const PV_CIRCLES = [
  [-5538, -720], [-5527, -723], [-5516, -726], [-5507, -726],
  [-5534, -711], [-5523, -713], [-5514, -716],
  [-5535, -701], [-5524, -703], [-5516, -704],
  [-5537, -693], [-5527, -694], [-5516, -694], [-5522, -684],
] as const;

export function kasayaPrisms(id: string, outline: [number, number][]): { soffit: number; prisms: KasayaPrism[] } | undefined {
  const prisms: KasayaPrism[] = [];
  const slab = (role: KasayaPrism['role'], ring: KasayaPrism['ring'], top: number, bottom = 0) =>
    prisms.push({ role, ring, bottom, top });
  const rect = (role: KasayaPrism['role'], x: number, z: number, w: number, d: number, top: number, bottom = 0) =>
    slab(role, [[x, z], [x, z + d], [x + w, z + d], [x + w, z]], top, bottom);
  if (id === KASAYA_BOWL) {
    const soffit = 35.8;
    // The southwest and bay lobbies are set back from the rim. Interpolate a radial
    // recess over the middle of each opening, tapering away at the solid side walls.
    const ring: [number, number][] = outline.map(([x, z]) => {
      const dx = x + 5622.5, dz = z + 706.4;
      const retreat = Math.max(0, Math.min(1, (z + 713) / 17, (-5655 - x) / 17),
        Math.min(0.7, (x + 5563) / 13, (-679 - z) / 12, (z + 740) / 12));
      const scale = (retreat * 6.8) / Math.hypot(dx, dz);
      return [x - scale * dx, z - scale * dz];
    });
    slab('lobby', ring, soffit);
    slab('promenade', [[-5699.5, -679], [-5699.5, -651], [-5679, -628], [-5563, -628],
      [-5563, -668], [-5653, -669], [-5680, -688], [-5699.5, -699]], PROMENADE);
    const { x, z, width, run, rise, steps } = GATE_7;
    for (let i = 0; i < steps; i++) {
      rect('stair', x + (run * i) / steps, z - width / 2, run / steps, width, PROMENADE - rise * (1 - (i + 1) / steps));
    }
    for (let i = 0; i < 3; i++) {
      const u = -5709 + 2.7 * i;
      slab('planter', [[u, -650], [u + 15, -633], [u + 17.7, -633], [u + 2.7, -650]], 2.7 + 1.35 * i);
    }
    return { soffit, prisms };
  }
  if (id === KASAYA_CANOPY) {
    const soffit = 13.9;
    slab('deck', [...outline], EAST_DECK);
    for (const [x, z] of [[-5540, -723], [-5521, -729], [-5506, -729], [-5529, -717], [-5518, -708],
      [-5539, -698], [-5530, -688], [-5522, -679], [-5507, -689], [-5512, -707]] as const) {
      const ring: [number, number][] = Array.from({ length: 8 }, (_, i) =>
        [x + 0.45 * Math.cos((i * Math.PI) / 4), z - 0.45 * Math.sin((i * Math.PI) / 4)]);
      slab('pier', ring, soffit, EAST_DECK);
    }
    // Fit the eastern flight to the long free edge. It lands outside both waterfront wings.
    for (let i = 0; i < 15; i++) {
      const end = (s: number, t: number): [number, number] => [-5508.29 + 0.42 * s + 0.908 * t, -703.97 + 0.908 * s - 0.42 * t];
      const u = i * 0.5, v = u + 0.5;
      slab('east-step', [end(0, u), end(11, u), end(11, v), end(0, v)], EAST_DECK - 0.2 * i);
    }
    return { soffit, prisms };
  }
  return undefined;
}
