/** Lawn side of the curved Beachwalk, 5th to 14th Place. Seats look toward the walk.
 * Estimated locations on the mapped verge, in packet metres. x, z, rotation about Y. */
export const LUMMUS_BENCHES = [
  [284.41, -1300.4, 1.765],
  [275.42, -1253.27, 1.401],
  [276.81, -1191.07, 1.534],
  [267.4, -1143.82, 1.198],
  [247.89, -1095.62, 1.198],
  [231.25, -1038.7, 1.567],
  [239.47, -992.21, 1.931],
  [250.63, -950.01, 1.544],
  [221.89, -942.56, -3.031],
  [192.85, -908.3, 1.952],
  [201.78, -858.25, 1.543],
  [198.04, -796.87, 1.509],
  [193.68, -755.77, 1.382],
  [183.95, -693.02, 2.209],
  [203.22, -665.01, 1.526],
  [191.48, -611.21, 1.457],
  [160.53, -576.23, 0.938],
  [151.34, -531.05, 1.354],
  [135.55, -486.92, 0.612],
  [120.56, -429.92, 1.91],
  [113.53, -378.16, 1.227],
  [91.35, -331.61, 1.143],
  [87.36, -286.88, 1.651],
  [93.38, -229.09, 1.674],
  [97.79, -196.35, 1.735],
  [60.99, -152.76, 0.79],
  [100.26, -151.72, 0.768],
  [61.04, -107.16, 1.8],
  [63.85, -58.16, 1.64],
  [37.65, -25.82, 0.326],
] as const;

// Open slatted structure north of the exercise plaza on NOAA 585000e2853000n.
// Shifted about 3 m north to leave the palm clump untouched.
export const NINTH_SHADE = {
  x: 130, z: -503.1, yaw: -0.18, beam: 3.06, posts: [-6.75, -2.25, 2.25, 6.75],
  rails: [-2.64, 2.64], seats: [-4.5, 4.5], seatZ: -2.45,
} as const;

export function shadeLocal(u: number, v: number): { x: number; z: number } {
  const { x, z, yaw } = NINTH_SHADE;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return { x: x + u * c + v * s, z: z - u * s + v * c };
}

/** Street number, x, z. The last entry is 14th Place. */
export const LUMMUS_ENTRIES = [
  ["5", 22.14, -23.81],
  ["6", 38.06, -96.56],
  ["7", 62.78, -223.55],
  ["8", 87.67, -357.61],
  ["9", 110.72, -489.87],
  ["10", 126.41, -554.31],
  ["11", 164.59, -762.26],
  ["12", 187.31, -881.74],
  ["13", 205.74, -1022.81],
  ["14", 225.88, -1163.51],
  ["14 PL", 246.7, -1324.75],
] as const;
