import type { ShaftSpec } from '../../../packages/shared/src/world/miami/tower-record';

/** #1280. The tower record owns the night cycle. Keep the architectural
 * override separate so a lighting update cannot reset the facade. */
export const PRISM_TOWER = 'dt-w300232867';

/** The five parts form one curtain wall. Start counting at the lobby
 * podium, not on the roof of the lowest crescent. */
export function prismShaft(from: number): ShaftSpec {
  return {
    type: { value: 'arc-crown', provenance: 'photo' },
    use: { value: 'office', provenance: 'published' },
    shaftFromM: { value: from, provenance: 'estimated' },
    skin: {
      pattern: { value: 'curtain', provenance: 'photo' },
      mullionM: { value: 1.55, provenance: 'estimated' },
      bandM: { value: 1.35, provenance: 'estimated' },
    },
    colours: { value: { frame: '#c4ccd6', spandrel: '#c4ccd6' }, provenance: 'estimated' },
  };
}
