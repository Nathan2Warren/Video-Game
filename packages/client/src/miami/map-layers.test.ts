import { expect, it } from 'vitest';
import { MIAMI_SEA } from '@game/shared';
import { MIAMI_MAP_USES, type MiamiMapLayer } from '@game/shared/miami-tables';
import { MAP_COLOURS } from '../map-bake';
import { paintMiamiLayers } from './map-layers';

const x = MIAMI_SEA.west + 2048;
const z = MIAMI_SEA.north + 1024;

function feature(kind: number, width: number, bridge = false): MiamiMapLayer {
  return {
    count: 1, kind: Uint8Array.of(kind), width: Float32Array.of(width), bridge: Uint8Array.of(+bridge),
    ring: Uint32Array.of(0, 1), start: Uint32Array.of(0, 3), bounds: Float32Array.of(x - 60, z - 20, x + 60, z + 20),
    xz: Float32Array.of(x - 60, z - 20, x, z, x + 60, z + 20),
  };
}

function draw(left: number, buildings: boolean) {
  let first = 0;
  const actions: unknown[][] = [];
  const ctx = {
    lineWidth: 1, fillStyle: '', strokeStyle: '',
    setTransform() {}, save() {}, restore() {}, clip() {}, rect() {}, beginPath() {}, closePath() {},
    moveTo(px: number) { first = (px - left) / 2; }, lineTo() {},
    fill(rule: string) { actions.push(['fill', this.fillStyle, rule]); },
    stroke() { actions.push([this.strokeStyle, this.lineWidth, first]); },
  };
  const canvas = { width: 1024, height: 1024, getContext: () => ctx } as unknown as HTMLCanvasElement;
  const layers = {
    islands: feature(0, 0), landuse: feature(MIAMI_MAP_USES.indexOf('pier'), 2),
    buildings: feature(0, 0), roads: feature(0, 13, true),
  };
  const steps = paintMiamiLayers({ canvas, x0: left, z0: z - 1024, scale: 0.5 }, layers, buildings);
  for (const step of steps) expect(step).toBeUndefined();
  return actions;
}

it('keeps the road and its deck casing continuous over a tile edge at their actual widths', () => {
  for (const left of [x, x - 2048]) {
    const output = draw(left, false);
    const first = (x - 60 - left) / 2;
    expect(output).toContainEqual([MAP_COLOURS.bridge, 2, first]);
    expect(output.slice(-2)).toEqual([[MAP_COLOURS.bridge, 17, first], [MAP_COLOURS.road, 13, first]]);
    expect(output).toContainEqual(['fill', MAP_COLOURS.land, 'evenodd']);
    expect(draw(left, true).length).toBe(output.length + 1);
  }
  expect(draw(x + 2048, true)).toEqual([]);
});
