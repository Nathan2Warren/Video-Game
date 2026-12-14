import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { infect, infectedMaterial } from './infected';
import { infectedWear } from './infected-wear';

describe('infected materials', () => {
  it('shares the graded material while keeping decay, civilian clothes and wound meshes separate', () => {
    const src = new THREE.MeshStandardMaterial({ name: 'm023_body' });
    const a = new THREE.Mesh(new THREE.BufferGeometry(), src);
    const b = a.clone();
    const clean = a.clone();
    const wound = a.clone();
    wound.userData.gore = true;
    b.add(wound);
    infect(a, undefined, true, { decay: 'fresh' });
    infect(b, undefined, true, { decay: 'heavy' });
    infect(clean, undefined, false, { decay: 'heavy' });
    expect(a.material).toBe(b.material);
    expect(a.material).not.toBe(infectedMaterial(src));
    expect(clean.material).toBe(infectedMaterial(src, undefined, false));
    expect([a, b, clean, wound].map(m => m.userData.decay)).toEqual(['fresh', 'heavy', undefined, undefined]);
    expect(wound.material).toBe(src);
  });

  it('never reuses a stained material for an intact world or changes civilian sources', () => {
    const source = new THREE.MeshStandardMaterial({ name: 'm017_body', map: new THREE.Texture() });
    const full = infectedMaterial(source);
    const intact = infectedMaterial(source, undefined, false);
    expect(intact).not.toBe(full);
    expect(intact).not.toBe(source);
    expect(infectedMaterial(source, undefined, false)).toBe(intact);
    expect(infectedMaterial(source)).toBe(full);
    expect(source.color.getHex()).toBe(0xffffff);
  });

  it('shares the replacements, keeps head and cutout identities, and leaves civilian materials intact', () => {
    const map = new THREE.Texture();
    const sources = ['m017_body', 'm017_head', 'm017_opacity'].map((name, i) =>
      new THREE.MeshStandardMaterial({ name, map, alphaTest: i === 2 ? 0.45 : 0 }),
    );
    const a = new THREE.Mesh(new THREE.BufferGeometry(), sources);
    const b = a.clone();
    infect(a);
    infect(b);
    a.material.forEach((skin, i) => {
      expect(skin).toBe(b.material[i]);
      expect(skin).not.toBe(sources[i]);
      expect(skin.name).toBe(sources[i]!.name);
      expect(skin.alphaTest).toBe(sources[i]!.alphaTest);
      expect(sources[i]!.map).toBe(map);
      expect(sources[i]!.color.getHex()).toBe(0xffffff);
    });
  });

  it('shares one mipmapped atlas, keeping stains at the collar and knuckles in every layout', () => {
    const tex = infectedWear();
    expect(infectedWear()).toBe(tex);
    expect(tex.generateMipmaps).toBe(true);
    const { width, data } = tex.image;
    const cell = width / 2;
    const layouts = new Set<string>();
    for (let i = 0; i < 4; i++) {
      const sample = (x: number, y: number, channel = 0): number => {
        const col = (i % 2) * cell + Math.round((x + 1) * cell / 2);
        const row = (i >> 1) * cell + Math.round((y + 1) * cell / 2);
        return data![(row * width + col) * 4 + channel]!;
      };
      expect(sample(0, 0.63)).toBeGreaterThan(100);
      expect(sample(0.67, 0.094)).toBeGreaterThan(100);
      expect(sample(-0.71, 0.057)).toBeGreaterThan(100);
      expect(sample(0, -0.95)).toBe(0);
      const shoulder = sample(0.195, 0.543, 1) > 128;
      const knee = sample(0.138, -0.438, 1) > 128;
      layouts.add(`${shoulder}-${knee}`);
    }
    expect(layouts.size).toBe(4);
  });
});
