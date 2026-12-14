import { describe, expect, it } from 'vitest';
import { joinTarget, rejoinFor } from './rejoin';

const bay = { room: 'bay-1', resume: '0123456789abcdef0123456789abcdef' };
const q = (s: string): URLSearchParams => new URLSearchParams(s);

describe('joinTarget', () => {
  it('retains a place on a retry before Hello, then only resumes the character', () => {
    const first = joinTarget('', 'ocean-drive');
    expect(first).toEqual({ resume: '', at: 'ocean-drive' });
    expect(joinTarget('', 'ocean-drive')).toEqual(first);
    expect(joinTarget(bay.resume, 'ocean-drive')).toEqual({ resume: bay.resume });
    expect(joinTarget('')).toEqual({ resume: '' });
  });

  // Regression: perf/miami-districts "medium from brickell-ave" found the player at the room's spawn. Its first frames
  // outlasted the resume grace, and the retry carried the dead token without the place.
  it('sends the place with the token while the first load is on screen, and never invents one', () => {
    expect(joinTarget(bay.resume, 'brickell-ave', true)).toEqual({ resume: bay.resume, at: 'brickell-ave' });
    expect(joinTarget(bay.resume, 'miami', true)).toEqual({ resume: bay.resume, at: 'miami' });
    expect(joinTarget(bay.resume, 'brickell-ave', false)).toEqual({ resume: bay.resume });
    expect(joinTarget(bay.resume, undefined, true)).toEqual({ resume: bay.resume });
    expect(joinTarget(bay.resume, '', true)).toEqual({ resume: bay.resume });
  });
});

describe('rejoinFor', () => {
  it('keeps the saved room on a plain reload', () => {
    expect(rejoinFor(bay, q(''))).toBe(bay);
    expect(rejoinFor(bay, q('?play'))).toBe(bay);
  });

  it('keeps a Bay rejoin on a reload of ?military: the base is in every room, so the character resumes where it is', () => {
    expect(rejoinFor(bay, q('?military'))).toBe(bay);
    expect(rejoinFor({ room: '' }, q('?military'))).toBeNull();
    expect(rejoinFor({ room: 'zombies-1' }, q('?military'))).toBeNull();
  });

  it('never resumes on a place link (?at=): each link starts a fresh character at its place', () => {
    expect(rejoinFor(bay, q('?at=sawgrass'))).toBeNull();
    expect(rejoinFor(bay, q('?at=10,20'))).toBeNull();
    // ?at=list only lists the places.
    expect(rejoinFor(bay, q('?at=list'))).toBe(bay);
  });

  it('follows ?room= over a different saved room', () => {
    expect(rejoinFor(bay, q('?room=bay-1'))).toBe(bay);
    expect(rejoinFor(bay, q('?room=base-1'))).toBeNull();
  });

  it('passes no rejoin through', () => {
    expect(rejoinFor(null, q('?military'))).toBeNull();
  });
});
