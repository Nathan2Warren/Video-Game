/** The lazy batch file has a little-endian uint32 JSON length, padded JSON, then
 * half-float joint rows, triangle indices, vertex records and an RGBA8 atlas. */
export interface CrowdLoop {
  first: number;
  count: number;
  duration: number;
  /** Optional local palm xyz (both hands for the press), including the seam frame. */
  grips?: number[];
}

export interface CrowdBatch {
  looks: { model: string; rig: string; triangles: number; vertices: number }[];
  loops: Record<string, Record<string, CrowdLoop>>;
  frames: number;
  joints: number;
  triangles: number;
  vertices: number;
  tile: number;
  columns: number;
  vatBytes: number;
}
