import { MIAMI_SEA } from '@game/shared';
import { MIAMI_MAP_ROADS, MIAMI_MAP_USES, type MiamiMapData } from '@game/shared/miami-tables';
import { MAP_COLOURS, type BakedMap } from '../map-bake';

type Layer = MiamiMapData['roads'];
const major = MIAMI_MAP_ROADS.map((kind) => ['motorway', 'trunk', 'primary', 'secondary', 'tertiary'].includes(kind));
const uses = MIAMI_MAP_USES.map((kind) => {
  switch (kind) {
    case 'pedestrian': return '#b9ab98';
    case 'pier': return MAP_COLOURS.bridge;
    case 'marina': return MAP_COLOURS.shore;
    case 'sand':
    case 'beach': return MAP_COLOURS.sand;
    case 'fairway': return '#577444';
    default: return MAP_COLOURS.park;
  }
});

// Keep the full line, including any vertices beyond the tile, so joins and dashes agree at its edge.
function path(ctx: CanvasRenderingContext2D, layer: Layer, i: number, polygon: boolean) {
  ctx.beginPath();
  for (let r = layer.ring[i]!; r < layer.ring[i + 1]!; r++) {
    const first = layer.start[r]!;
    for (let p = first; p < layer.start[r + 1]!; p++) {
      const x = layer.xz[p * 2]!;
      const z = layer.xz[p * 2 + 1]!;
      if (p === first) ctx.moveTo(x, z);
      else ctx.lineTo(x, z);
    }
    if (polygon) ctx.closePath();
  }
}

/** Paint in bounded groups. The caller can yield to the game between groups without another canvas. */
export function* paintMiamiLayers(tile: BakedMap, data: MiamiMapData, buildings: boolean): Generator<void, void> {
  const ctx = tile.canvas.getContext('2d');
  if (!ctx) return;
  const { x0, z0, scale } = tile;
  const east = x0 + tile.canvas.width / scale;
  const south = z0 + tile.canvas.height / scale;
  const visible = (layer: Layer, i: number, pad: number) => {
    const b = layer.bounds;
    const k = i * 4;
    return b[k]! <= east + pad && b[k + 2]! >= x0 - pad && b[k + 1]! <= south + pad && b[k + 3]! >= z0 - pad;
  };
  ctx.setTransform(scale, 0, 0, scale, -x0 * scale, -z0 * scale);
  ctx.save();
  ctx.beginPath();
  ctx.rect(MIAMI_SEA.west, MIAMI_SEA.north, MIAMI_SEA.east - MIAMI_SEA.west, MIAMI_SEA.south - MIAMI_SEA.north);
  ctx.clip();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  try {
    for (const layer of [data.islands, data.landuse, ...(buildings ? [data.buildings] : [])]) {
      for (let i = 0; i < layer.count; i++) {
        if (i % 64 === 0) yield;
        const width = layer.width[i]!;
        if (!visible(layer, i, Math.max(8, width))) continue;
        const island = layer === data.islands;
        const colour = island ? MAP_COLOURS.land : layer === data.buildings ? '#667369' : uses[layer.kind[i]!]!;
        path(ctx, layer, i, !width);
        if (island || width) {
          ctx.strokeStyle = island ? MAP_COLOURS.shore : colour;
          ctx.lineWidth = island ? 16 : width;
          ctx.stroke();
        }
        if (!width) {
          ctx.fillStyle = colour;
          ctx.fill('evenodd');
        }
      }
    }
    const roads = data.roads;
    // Side roads first, then through streets. A separate pass under the decks avoids seams at split ways.
    for (const pass of ['casing', 'side', 'main', 'deck']) {
      for (let i = 0; i < roads.count; i++) {
        if (i % 128 === 0) yield;
        const bridge = !!roads.bridge[i];
        const main = major[roads.kind[i]!];
        if (bridge ? pass !== 'deck' && pass !== 'casing' : pass !== (main ? 'main' : 'side')) continue;
        const w = roads.width[i]!;
        if (!visible(roads, i, w / 2 + 2)) continue;
        path(ctx, roads, i, false);
        ctx.strokeStyle = pass === 'casing' ? MAP_COLOURS.bridge : main || bridge ? MAP_COLOURS.road : MAP_COLOURS.street;
        ctx.lineWidth = pass === 'casing' ? w + 4 : w;
        ctx.stroke();
      }
    }
  } finally {
    ctx.restore();
  }
}
