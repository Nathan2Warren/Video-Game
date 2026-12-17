import type { MiamiTreeModel } from './street-trees';

/** Both LODs are centred on the crown. Centre the soil on the bottom
 * 30 cm of the shipped mesh instead. Match the instance yaw and width
 * scaling in MiamiTreesView, leaving every gameplay position intact. */
export function treeRoot(model: MiamiTreeModel, height: number, yaw: number) {
  const oak = model === 'oak', palm = model === 'palm';
  const scale = oak ? height / 6.695 : Math.sqrt(height / 7);
  const u = (oak ? -0.292 : palm ? -0.084 : 0) * scale;
  const v = (oak ? 0.515 : palm ? -0.111 : 0) * scale;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return {
    dx: u * c + v * s,
    dz: v * c - u * s,
    radius: oak ? Math.max(0.65, 0.49 * scale + 0.11) : 0.65,
  };
}
