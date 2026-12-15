import { describe, expect, it } from 'vitest';
import { ZOMBIE_LOOK } from '@game/shared';
import { CrawlerHistory } from './pedestrians-view';

describe('infected crawl presentation', () => {
  const p = { id: 7, look: ZOMBIE_LOOK, health: 40, crawl: true };

  it('waits for role evidence and remembers a Mire when its role row disappears', () => {
    const history = new CrawlerHistory();
    history.observe(p);
    expect(history.injured(p.id)).toBe(false);
    history.roles([{ id: p.id, strain: 'mire' }]);
    history.observe(p, { strain: 'mire' });
    history.roles([]);
    history.observe(p);
    expect(history.injured(p.id)).toBe(false);
    history.prune(new Set());
    history.observe(p, { strain: 'ram' });
    expect(history.injured(p.id)).toBe(true);
  });

  it('remembers a specialist even if its role row disappears before the first rendered frame', () => {
    const history = new CrawlerHistory();
    history.roles([{ id: p.id, strain: 'ram' }]);
    history.roles([]);
    history.observe(p);
    expect(history.injured(p.id)).toBe(true);
    history.observe({ ...p, health: 0 });
    expect(history.injured(p.id)).toBe(false);
    history.forget(p.id);
    history.observe(p);
    expect(history.injured(p.id)).toBe(false);
  });

  it('requires an upright sighting or a known specialist and forgets old lives', () => {
    const history = new CrawlerHistory();
    history.roles([]);
    history.observe(p);
    expect(history.injured(p.id)).toBe(false);
    history.observe({ ...p, crawl: false });
    history.observe(p);
    expect(history.injured(p.id)).toBe(true);
    history.observe({ ...p, health: 0 });
    history.observe(p);
    expect(history.injured(p.id)).toBe(false);
    history.reset();
    history.observe({ ...p, crawl: false });
    history.observe(p);
    expect(history.injured(p.id)).toBe(false);
  });
});
