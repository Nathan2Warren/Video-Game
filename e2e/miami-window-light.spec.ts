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
