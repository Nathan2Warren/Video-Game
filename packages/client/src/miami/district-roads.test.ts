import { describe, expect, it } from 'vitest';
import { decodeBlockout } from '@game/shared/miami-blockout-code';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { coastCrossings, provideCoast } from './coast';
import { roadDistrict } from './district-roads';
import { fallbackIndex } from './district-stream';

describe('which Miami district draws each crossing', () => {
  provideCoast();
  const owners = fallbackIndex(decodeBlockout(MIAMI_BLOCKOUT_DATA));
  const of = (id: string) => roadDistrict(coastCrossings().find((c) => c.crossing.id === id)!, owners);

  it("draws Miami Beach's canal bridges and the Alton Road flyover with South Beach, not Brickell (regression)", () => {
    // Brickell and Downtown drew every river and canal bridge, so near South Beach these stood as colliders, undrawn.
    for (const id of ['alton-flyover', '17th-st-bridge', 'west-ave-bridge', 'alton-rd-bridge']) expect(of(id), id).toBe('south-beach');
  });

  it('keeps the river bridges and overpasses with Brickell and Downtown, and the bay causeways with their own', () => {
    for (const id of ['sw-2nd-ave-bridge', 'brickell-ave-bridge', 'nw-7th-st-bridge', 'i-95']) expect(of(id), id).toBe('brickell-downtown');
    for (const id of ['macarthur', 'venetian', 'port-blvd']) expect(of(id), id).toBe('crossings');
  });

  it('falls back to Brickell and Downtown before the index is in', () => {
    expect(roadDistrict(coastCrossings().find((c) => c.crossing.id === 'alton-flyover')!, null)).toBe('brickell-downtown');
  });
});
