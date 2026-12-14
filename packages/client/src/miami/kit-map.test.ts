import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { decodeBlockout } from '@game/shared/miami-blockout-code';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { KIT_TYPES, readMiamiTable, type MiamiTableEntry, type MiamiTableId } from '@game/shared/miami-tables';
import { MIAMI_TABLES } from '../../../../tools/assets/src/miami/registry';
import { writeMiamiTable } from '../../../../tools/assets/src/miami/container';
import { KIT_MAP_COLOURS, KitMapOverlay } from './kit-map';
import type { MapView } from '../map-math';

const repo = resolve(import.meta.dirname, '../../../..');

/** Just enough of an element for the overlay: children, removal, listeners. */
class FakeElement {
  className = '';
  private text = '';
  /** As the DOM: setting the text drops the children. */
  get textContent(): string {
    return this.text;
  }
  set textContent(t: string) {
    this.text = t;
    for (const c of this.children) c.parent = null;
    this.children.length = 0;
  }
  readonly style: Record<string, string> = {};
  readonly children: FakeElement[] = [];
  parent: FakeElement | null = null;
  readonly listeners = new Map<string, Set<unknown>>();
  append(...els: (FakeElement | string)[]): void {
    for (const e of els) {
      if (typeof e === 'string') continue;
      e.parent = this;
      this.children.push(e);
    }
  }
  remove(): void {
    if (!this.parent) return;
    this.parent.children.splice(this.parent.children.indexOf(this), 1);
    this.parent = null;
  }
  addEventListener(type: string, f: unknown): void {
    let set = this.listeners.get(type);
    if (!set) this.listeners.set(type, (set = new Set()));
    set.add(f);
  }
  removeEventListener(type: string, f: unknown): void {
    this.listeners.get(type)?.delete(f);
  }
  getBoundingClientRect(): { left: number; top: number } {
    return { left: 0, top: 0 };
  }
  clientWidth = 800;
  clientHeight = 600;
}

class FakePath {
  moveTo(): void {}
  lineTo(): void {}
  closePath(): void {}
}

/** The two tables, built from the repo's data as `pnpm assets` builds them, served by a fake fetch. */
function tables(): { lookup: (id: MiamiTableId) => { url: string; entry: MiamiTableEntry } | null; bytes: Map<string, Uint8Array> } {
  const bytes = new Map<string, Uint8Array>();
  const entries = new Map<string, MiamiTableEntry>();
  for (const id of ['miami/kit', 'miami/kit-outlines'] as const) {
    const b = writeMiamiTable(MIAMI_TABLES.find((s) => s.id === id)!.build(repo));
    const f = readMiamiTable(b);
    bytes.set(`/t/${id}`, b);
    entries.set(id, { schemaVersion: f.schemaVersion, sourceSha256: f.sourceSha256 } as MiamiTableEntry);
  }
  return { lookup: (id) => (entries.has(id) ? { url: `/t/${id}`, entry: entries.get(id)! } : null), bytes };
}

const view: MapView = { cx: 0, cz: 0, scale: 1 } as MapView;

describe('?kitmap overlay (#1348)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('gives every kit type its own colour, in the legend\'s order, far enough apart to tell on the map', () => {
    expect(Object.keys(KIT_MAP_COLOURS).sort()).toEqual([...KIT_TYPES].sort());
    const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
    const list = Object.entries(KIT_MAP_COLOURS);
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const [a, b] = [rgb(list[i]![1]), rgb(list[j]![1])];
        expect(Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!), `${list[i]![0]} and ${list[j]![0]}`).toBeGreaterThan(75);
      }
    }
  });

  it('mounts its legend, loads both tables, colours a tower part as itself, and tears everything down on dispose', async () => {
    const head = new FakeElement();
    vi.stubGlobal('document', { createElement: () => new FakeElement(), head });
    vi.stubGlobal('Path2D', FakePath);
    const { lookup, bytes } = tables();
    vi.stubGlobal('fetch', async (url: string) => ({ ok: true, arrayBuffer: async () => bytes.get(url)!.slice().buffer }));
    const host = new FakeElement();
    const canvas = new FakeElement();
    const overlay = new KitMapOverlay(lookup, host as unknown as HTMLElement, canvas as unknown as HTMLCanvasElement, () => view);
    expect(head.children).toHaveLength(1);
    expect(host.children).toHaveLength(2);
    expect([...canvas.listeners.values()].reduce((s, l) => s + l.size, 0)).toBe(3);
    await vi.waitFor(() => expect(overlay.ready || overlay.error).toBeTruthy(), { timeout: 15_000 });
    expect(overlay.error).toBeNull();
    const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
    overlay.setBlockout(d);
    // A glass-tower part standing in a lower building: the overlay finds the part, not its podium, at the part's centre.
    const kit = (overlay as unknown as { kit: { partAt(id: string, p: number): string | undefined; get(id: string): { type: string } | undefined } }).kit;
    let found = false;
    for (let b = 0; b < d.ids.length && !found; b++) {
      for (let p = 1; p < d.buildingPrism[b + 1]! - d.buildingPrism[b]!; p++) {
        const part = kit.partAt(d.ids[b]!, p);
        if (!part || kit.get(part)!.type !== 'glass-tower' || kit.get(d.ids[b]!)!.type === 'glass-tower') continue;
        const r = d.prismRing[d.buildingPrism[b]! + p]!;
        let x = 0;
        let z = 0;
        const n = d.ringStart[r + 1]! - d.ringStart[r]!;
        for (let v = d.ringStart[r]!; v < d.ringStart[r + 1]!; v++) {
          x += d.xz[v * 2]! / n;
          z += d.xz[v * 2 + 1]! / n;
        }
        const hit = overlay.at(x, z);
        if (!hit) continue; // a concave part whose centroid falls outside it
        expect(hit.id, `${d.ids[b]} prism ${p}`).toBe(part);
        expect(hit.kit.type).toBe('glass-tower');
        found = true;
        break;
      }
    }
    expect(found).toBe(true);
    expect(host.children[0]!.children.length).toBe(KIT_TYPES.length + 1); // title and one row a type
    overlay.dispose();
    expect(head.children).toHaveLength(0);
    expect(host.children).toHaveLength(0);
    expect([...canvas.listeners.values()].reduce((s, l) => s + l.size, 0)).toBe(0);
    expect(overlay.at(0, 0)).toBeNull();
    overlay.dispose(); // twice is harmless
  });

  it('shows "unavailable" when the build lacks the tables, and a dispose before the load lands leaves nothing behind', async () => {
    const head = new FakeElement();
    vi.stubGlobal('document', { createElement: () => new FakeElement(), head });
    const host = new FakeElement();
    const canvas = new FakeElement();
    const missing = new KitMapOverlay(() => null, host as unknown as HTMLElement, canvas as unknown as HTMLCanvasElement, () => view);
    await vi.waitFor(() => expect(missing.error).not.toBeNull());
    expect(host.children[0]!.textContent).toMatch(/unavailable/);
    missing.dispose();
    const early = new KitMapOverlay(() => null, host as unknown as HTMLElement, canvas as unknown as HTMLCanvasElement, () => view);
    early.dispose();
    await new Promise((r) => setTimeout(r, 0));
    expect(early.error).toBeNull();
    expect(head.children).toHaveLength(0);
    expect(host.children).toHaveLength(0);
    expect([...canvas.listeners.values()].reduce((s, l) => s + l.size, 0)).toBe(0);
  });
});
