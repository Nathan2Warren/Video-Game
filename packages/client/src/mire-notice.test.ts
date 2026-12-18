import { describe, expect, it } from 'vitest';
import { mireOffset } from './mire-notice';
import { rectOf } from './touch-layout';

describe('Mire slowdown notice', () => {
  it('keeps the bottom right unless the speedometer is visible', () => {
    const area = { left: 8, top: 8, right: 1262, bottom: 700 };
    expect(mireOffset(area, 190, 27, [])).toEqual({ x: 0, y: 0 });
    const gauge = { left: 1128, top: 570, right: 1260, bottom: 702 };
    const { x, y } = mireOffset(area, 190, 27, [gauge]);
    expect(area.right + x <= gauge.left - 8 || area.bottom + y <= gauge.top - 8).toBe(true);
  });

  it.each([[667, 375, 0, 0], [750, 342, 47, 21], [844, 390, 47, 21], [932, 430, 59, 21]])(
    'clears touch controls and health at %i × %i', (w, h, edge, home) => {
      const area = { left: 8, top: 8, right: w - edge - 18, bottom: h - home - 20 };
      const boxes = (['fire', 'jump', 'crouch', 'scope', 'reload', 'more', 'use'] as const).map(id => {
        const r = rectOf('foot', id, { w, h }, { l: edge, r: edge, b: home })!;
        return { left: r.x, top: r.y, right: r.x + r.w, bottom: r.y + r.h };
      });
      boxes.push({ left: w * .44 - 90, top: h - home - 45, right: w * .44 + 90, bottom: h - home });
      const { x, y } = mireOffset(area, 116, 40, boxes);
      const right = area.right + x, bottom = area.bottom + y;
      expect(right - 116).toBeGreaterThan(w / 2);
      expect(bottom - 40).toBeGreaterThan(0);
      for (const b of boxes) {
        expect(right <= b.left || right - 116 >= b.right || bottom <= b.top || bottom - 40 >= b.bottom).toBe(true);
      }
    });
});
