import { expect, test } from './fixtures';

test('Miami shaft glass shows a fixed pool, wall wash and curtains as the eye moves', async ({ page, baseURL }) => {
  // A single two-pane hotel window, with no sky, scene lights or postprocessing.
  // Render the actual material in Vite. The only signal in the image is its emission.
  await page.route('**/window-test', (route) => route.fulfill({ contentType: 'text/html', body: '<canvas></canvas>' }));
  await page.goto((baseURL ?? 'http://127.0.0.1:5173') + '/window-test');
  const samples = await page.evaluate(async () => {
    const THREE = await import('/@id/three/webgpu');
    const { uniform } = await import('/@id/three/tsl');
    const { shaftSkinMaterial } = await import('/src/miami/shaft-view.ts');
    const { ShaftStyle } = await import('/src/miami/shaft-kit.ts');
    const renderer = new THREE.WebGPURenderer({ forceWebGL: true });
    await renderer.init();
    renderer.setSize(128, 100);
    const scene = new THREE.Scene();
    const geo = new THREE.PlaneGeometry(4, 3.2);
    const attr = (name: string, ...v: number[]) => geo.setAttribute(name, new THREE.Float32BufferAttribute(Array(4).fill(v).flat(), v.length));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 3.2, 4, 3.2, 0, 0, 4, 0], 2));
    attr('color', 0, 0, 0);
    attr('look', ShaftStyle.Curtain, 2, 3.2, 0);
    attr('look2', 0.2, 0, 0, 50);
    attr('look3', 0, 2.99, 0, 0);
    const material = shaftSkinMaterial(uniform(1), uniform(240));
    scene.add(new THREE.Mesh(geo, material));
    const ctx = document.querySelector('canvas')!.getContext('2d')!;
    // Keep the same opening in frame. Only the eye used by the room projection moves.
    const sample = (seed: number, y: number, x = 0) => {
      const camera = new THREE.OrthographicCamera(-2 - x, 2 - x, 1.6 - y, -1.6 - y, 0.1, 100);
      camera.position.set(x, y, 10);
      const look = geo.getAttribute('look3');
      for (let i = 0; i < 4; i++) look.setX(i, seed / 997);
      look.needsUpdate = true;
      renderer.render(scene, camera);
      ctx.drawImage(renderer.domElement, 0, 0);
      const red = (u: number, v: number) => ctx.getImageData(u, v, 1, 1).data[0]!;
      // Three points down the lit side, then a point at the same height on the far side.
      return [red(48, 30), red(48, 50), red(48, 70), red(100, 50)];
    };
    // Fixed face seeds select an open window, a partly lowered blind and closed drapes.
    const result = {
      below: sample(40, -9), level: sample(40, 0), above: sample(40, 9),
      grazing: sample(40, 0, 70), blind: sample(48, 0), closed: sample(71, 0), back: sample(40, 0),
    };
    geo.dispose();
    material.dispose();
    renderer.dispose();
    return result;
  });
  expect(samples.back).toEqual(samples.level);
  expect(samples.below[1]).toBeGreaterThan(samples.above[1]!);
  expect(samples.above[1]).toBeGreaterThan(samples.above[3]! + 20);
  expect(samples.level[0]).toBeGreaterThan(samples.level[2]! + 20);
  expect(samples.blind[0]).toBeLessThan(samples.blind[1]!);
  expect(samples.grazing[1]).toBeLessThan(samples.level[1]! / 2);
  expect(samples.closed).toEqual([0, 0, 0, 0]);
});

test('Miami rooms disappear behind opaque features and transmit through glass rails', async ({ page, baseURL }) => {
  await page.route('**/window-test', (route) => route.fulfill({ contentType: 'text/html', body: '<canvas width="960" height="160"></canvas>' }));
  await page.goto((baseURL ?? 'http://127.0.0.1:5173') + '/window-test');
  const readings = await page.evaluate(async () => {
    const THREE = await import('/@id/three/webgpu');
    const { uniform } = await import('/@id/three/tsl');
    const { ShaftBuilder, ShaftDetailBuilder, ShaftStyle } = await import('/src/miami/shaft-kit.ts');
    const { shaftSkinMaterial, shaftDetailMaterial, shaftSkinGeometry, shaftDetailGeometry } = await import('/src/miami/shaft-view.ts');
    const renderer = new THREE.WebGPURenderer({ forceWebGL: true });
    await renderer.init();
    const night = uniform(1), range = uniform(240);
    const skin = shaftSkinMaterial(night, range), detail = shaftDetailMaterial(night);
    const scene = new THREE.Scene();
    const ctx = document.querySelector('canvas')!.getContext('2d', { willReadFrequently: true })!;

    // A row of hotel rooms. Compare the same ray through the real rail
    // and through the painted balcony, with no scene or environment light.
    const wall = { rings: [[[24, 0], [-24, 0], [-24, -8], [24, -8]]], faces: 'FSSS', from: 0, top: 16, levels: [0] };
    const s = { use: 'hotel', skin: 'ribbon', rail: 'glass', faces: [wall.faces], bandM: 0.2, depthM: 1.8,
      floorM: 3.2, fromM: 0, mullionM: 2, colours: { glass: '#224466', frame: '#eeeeee', spandrel: '#333333' } };
    const a = new ShaftBuilder(), b = new ShaftDetailBuilder({ coarse: true });
    a.shaft([wall], s, 0, 'balcony:0');
    b.shaft([wall], s, 0, { slabs: 0 }, 'balcony:0');
    const face = new THREE.Mesh(shaftSkinGeometry(a.finish()), skin);
    const front = new THREE.Mesh(shaftDetailGeometry(b.finish()), detail);
    scene.add(face, front);
    renderer.setSize(960, 64);
    const eye = new THREE.PerspectiveCamera(2 * Math.atan(1.6 / 40) * 180 / Math.PI, 15, 0.1, 100);
    eye.position.set(0, 0.5, 40);
    const railRow = () => {
      renderer.render(scene, eye);
      ctx.drawImage(renderer.domElement, 0, 0);
      return ctx.getImageData(0, 32, 960, 1).data;
    };
    const real = railRow();
    front.visible = false;
    range.value = 1;
    const painted = railRow();
    let lit = 0, mismatch = 0;
    for (let x = 0; x < real.length; x += 4) {
      if (real[x]! > 15) lit++;
      if (Math.abs(real[x]! - painted[x]!) > 3) mismatch++;
    }
    scene.clear();
    face.geometry.dispose();
    front.geometry.dispose();

    // Isolate one occupied opening. Change the eye but leave its facade
    // coordinates fixed. The last check reduces each bay to a single pixel.
    const geo = new THREE.PlaneGeometry(4, 3.2);
    const attr = (name: string, ...v: number[]) => geo.setAttribute(name, new THREE.Float32BufferAttribute(Array(4).fill(v).flat(), v.length));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 3.2, 4, 3.2, 0, 0, 4, 0], 2));
    attr('color', 0, 0, 0);
    attr('look3', 40 / 997, 2.99, 0, 0);
    scene.add(new THREE.Mesh(geo, skin));
    const sample = (style: number, depth = 0, aux = 0, x = 0, y = 0, width = 256) => {
      renderer.setSize(width, 160);
      const camera = new THREE.OrthographicCamera(-2 - x, 2 - x, 1.6 - y, -1.6 - y, 0.1, 100);
      camera.position.set(x, y, 10);
      attr('look', style, 2, 3.2, 0);
      attr('look2', 0.2, depth, aux, 50);
      renderer.render(scene, camera);
      ctx.drawImage(renderer.domElement, 0, 0);
      const red = (u: number, v: number) => ctx.getImageData(u, v, 1, 1).data[0]!;
      const row = ctx.getImageData(0, 80, width, 1).data;
      return { frame: red(128, 80), rail: red(96, 136), peak: Math.max(...row.filter((_, i) => i % 4 === 0)) };
    };
    const { Ribbon, Fins, Punched, Solid, Roof } = ShaftStyle;
    const result = {
      lit, mismatch, clear: sample(Ribbon), glass: sample(Ribbon, 1.8, 1), opaque: sample(Ribbon, 1.8, 2),
      below: sample(Ribbon, 1.8, 1, 0, -24), above: sample(Ribbon, 1.8, 1, 0, 24),
      fins: sample(Fins, 0.8, 1.5), edgeOn: sample(Fins, 0.8, 1.5, 30),
      open: sample(Punched, 0.4, 0, 0, 0, 2), recessed: sample(Punched, 0.4, 0, 48, 0, 2),
      solid: sample(Solid), roof: sample(Roof),
    };
    geo.dispose();
    skin.dispose();
    detail.dispose();
    renderer.dispose();
    return result;
  });
  expect(readings.lit).toBeGreaterThan(20);
  expect(readings.mismatch).toBeLessThan(10);
  expect(readings.clear.frame).toBe(0);
  expect(readings.glass.rail).toBeGreaterThan(0);
  expect(readings.glass.rail).toBeLessThan(readings.clear.rail);
  expect(readings.opaque.rail).toBe(0);
  expect(readings.fins.peak).toBeGreaterThan(0);
  expect(readings.open.peak).toBeGreaterThan(0);
  for (const r of [readings.below, readings.above, readings.edgeOn, readings.recessed, readings.solid, readings.roof]) expect(r.peak).toBe(0);
});
