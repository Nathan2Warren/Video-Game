import { copyFileSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { build, type Manifest } from 'vite';
import { expect, it } from 'vitest';

it('keeps a new facade out of the entry and unrelated district in a production Vite manifest', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'hero-chunks-'));
  const source = resolve(import.meta.dirname, '../../../shared/src/world/miami/hero-records');
  const put = (name: string, data: string) => writeFileSync(join(dir, name), data);
  const read = (name: string) => readFileSync(join(source, name), 'utf8');
  try {
    put('index.html', '<script type="module" src="/main.ts"></script>');
    put('main.ts', "window.loadView = () => import('./index');");
    // Mirror all generated modules, including any other real districts in a future checkout.
    for (const file of readdirSync(source)) {
      if (file.endsWith('.ts')) copyFileSync(join(source, file), join(dir, file));
    }
    put('index.ts', read('index.ts').replace('= [', "= [ {id:'other',tiles:[],load:()=>import('./other')}, {id:'fixture',tiles:[1],load:()=>import('./district-fixture').then(m=>m.load())},"));
    put('other.ts', "export const data = 'isolated district';");
    put('district-fixture.ts', "export function load(){return Promise.all([import('./record-other').then(m=>m.hero)])}");
    put('record-other.ts', read('record-colony.ts').replaceAll('colony', 'other').replace(/tile: [0-9]+/, 'tile: 1'));
    const district = read('district-south-beach.ts');
    const compile = async () => {
      await build({ root: dir, configFile: false, logLevel: 'error', build: { manifest: true } });
      const manifest = JSON.parse(readFileSync(join(dir, 'dist/.vite/manifest.json'), 'utf8')) as Manifest;
      const script = (key: string) => readFileSync(join(dir, 'dist', manifest[key]!.file), 'utf8');
      // Vite cascades a new content hash through the dynamic import URL even for identical entry code.
      const entry = script('index.html').replaceAll(manifest['index.ts']!.file.slice('assets/'.length), 'lazy.js');
      // Real district modules call Vite's shared preload helper. Its import URL follows the entry hash.
      const districts = new Map(Object.keys(manifest).filter(k => k.startsWith('district-') && k !== 'district-south-beach.ts').map(k => {
        const code = script(k);
        const stable = code.replaceAll(manifest['index.html']!.file.slice('assets/'.length), 'entry.js');
        return [k, { bytes: Buffer.byteLength(code), code: stable }];
      }));
      return { districts, manifest, entry, bytes: Buffer.byteLength(script('index.html')) };
    };
    const { manifest: before, entry, bytes, districts } = await compile();
    put('record-extra.ts', read('record-colony.ts').replaceAll('colony', 'fixture'));
    put('district-south-beach.ts', district.replace('Promise.all([', "Promise.all([import('./record-extra').then(m => m.hero),"));
    const built = await compile();
    const after = built.manifest;
    expect(built.bytes).toBe(bytes);
    expect(built.entry).toBe(entry);
    expect(before['district-fixture.ts']!.dynamicImports).toContain('record-other.ts');
    expect(built.districts).toEqual(districts);
    expect(before['record-colony.ts']).toBeDefined();
    for (const file of ['other.ts', ...Object.keys(before).filter(key => key.startsWith('record-'))]) {
      expect(after[file]!.file).toBe(before[file]!.file);
    }
    expect(after['index.html']!.imports ?? []).toEqual([]);
    expect(after['index.html']!.dynamicImports).toEqual(['index.ts']);
    expect(after['index.ts']!.dynamicImports).toContain('district-south-beach.ts');
    expect(after['district-south-beach.ts']!.dynamicImports).toContain('record-extra.ts');
    expect(after['record-extra.ts']!.isDynamicEntry).toBe(true);
    expect(before['record-extra.ts']).toBeUndefined();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
