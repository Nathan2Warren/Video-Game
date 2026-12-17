/**
 * Vite dev page only. Run pnpm assets, pnpm --filter @game/client dev, then open /crowd-bench.html?quality=low
 * or ?quality=medium. Append &webgl to force WebGL2. No server, shadows, postprocessing or world geometry.
 * Append &batch to check one instanced draw, GPU texture bytes and disposal after both original passes.
 * The second pass shows the cost of raising the street cap with today's skinned bodies, before GPU batching.
 */
import * as THREE from 'three/webgpu';
import { AssetLibrary } from './assets';
import { CROWD_BASELINES, crowdCamera, crowdSample, p95, prepareCrowdIdles, watchCrowdTab } from './crowd-sample';
import { PedestrianView } from './pedestrians-view';
import { PROFILES } from './quality';

const output = document.querySelector('pre')!;
const nextFrame = () => new Promise<number>((resolve) => requestAnimationFrame(resolve));
const params = new URLSearchParams(location.search);
const tier = params.get('quality') === 'low' ? 'low' : 'medium';
const { cast, limit, lod, range, target } = CROWD_BASELINES[tier];
const people = crowdSample();
const camera = crowdCamera();
const scene = new THREE.Scene();
scene.background = new THREE.Color('#9fb4c8');
scene.add(new THREE.HemisphereLight('#ffffff', '#8a7a60', 2.2));
const sun = new THREE.DirectionalLight('#fff4e0', 2.5);
sun.position.set(2, 4, 4);
scene.add(sun);

async function measure(renderer: THREE.WebGPURenderer, assets: AssetLibrary, cap: number) {
  const placeholder = new THREE.MeshBasicMaterial();
  const view = new PedestrianView(assets, placeholder, cap, range, cast, lod, PROFILES[tier].offscreenCharacterShadows);
  view.setting = () => 'street';
  view.accessories = tier !== 'low';
  scene.add(view.group);
  const tab = watchCrowdTab(document);
  try {
    tab.check();
    view.update(people, camera, 0);
    const ids = view.drawnIds();
    if (ids.length !== cap) throw new Error(`Selected ${ids.length} pedestrians, expected ${cap}`);
    // drawnIds includes loading bodies and fallback capsules. Only animated bodies have a locomotion controller.
    const start = performance.now();
    while (!ids.every((id) => view.drawnAs(id))) {
      if (performance.now() - start > 30_000) throw new Error('Missing models or clips. Check pnpm assets and reload.');
      await nextFrame();
      tab.check();
    }

    const frames = 120;
    const warmup = 30;
    const intervals: number[] = [];
    const updates: number[] = [];
    let drawCalls = 0;
    let triangles = 0;
    let last = await nextFrame();
    for (let i = 0; i < warmup + frames; i++) {
      const before = performance.now();
      view.update(people, camera, 1 / 60);
      const cost = performance.now() - before;
      // Read counters before the next animation frame resets them. Keep the peak over the measured frames.
      renderer.info.reset();
      renderer.render(scene, camera);
      if (i >= warmup) {
        drawCalls = Math.max(drawCalls, renderer.info.render.drawCalls);
        triangles = Math.max(triangles, renderer.info.render.triangles);
      }
      const now = await nextFrame();
      tab.check();
      if (i >= warmup) {
        intervals.push(now - last);
        updates.push(cost);
      }
      last = now;
    }
    if (!drawCalls || !triangles) throw new Error('No crowd geometry rendered');
    if (cap === target) {
      // Disposing the renderer clears the WebGL canvas. Save the last view outside the timing window.
      const canvas = document.createElement('canvas');
      canvas.width = renderer.domElement.width;
      canvas.height = renderer.domElement.height;
      renderer.render(scene, camera);
      canvas.getContext('2d')!.drawImage(renderer.domElement, 0, 0);
      renderer.domElement.replaceWith(canvas);
    }
    return { skinned: ids.length, drawCalls, triangles, frames, intervalP95ms: p95(intervals), updateP95ms: p95(updates) };
  } finally {
    tab.dispose();
    scene.remove(view.group);
    view.dispose();
    placeholder.dispose();
  }
}

async function main() {
  const renderer = new THREE.WebGPURenderer({ forceWebGL: params.has('webgl') });
  renderer.setSize(1280, 720, false);
  document.body.append(renderer.domElement);
  await renderer.init();
  const assets = new AssetLibrary(renderer);
  try {
    if (!await assets.init()) throw new Error('Missing manifest. Run pnpm assets and reload.');
    await prepareCrowdIdles(assets, cast);
    const backend = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'webgpu' : 'webgl2';
    output.textContent = `Measuring ${tier} on ${backend} with ${limit} skinned pedestrians…`;
    const baseline = await measure(renderer, assets, limit);
    output.textContent = `Measuring ${tier} on ${backend} with ${target} skinned pedestrians…`;
    const stress = await measure(renderer, assets, target);
    const batch = params.has('batch') ? await (await import('./crowd-batch-check')).checkCrowdBatch(renderer, assets, tier) : undefined;
    output.dataset.report = JSON.stringify({ tier, backend, candidates: people.length, baseline, stress, batch });
    output.textContent = `${tier} on ${backend} · ${people.length} candidates · ${stress.frames} sampled frames per pass`;
    const table = document.querySelector('table')!;
    for (const pass of [baseline, stress]) {
      const row = table.insertRow();
      for (const value of [pass.skinned, pass.drawCalls, pass.triangles.toLocaleString(), pass.intervalP95ms.toFixed(1), pass.updateP95ms.toFixed(2)]) {
        row.insertCell().textContent = String(value);
      }
    }
    if (batch) output.textContent += `\n${batch.instances} instances · ${batch.draws} draw · ${batch.bytes} texture bytes · released`;
    table.hidden = false;
    output.dataset.status = 'done';
  } finally {
    await assets.dispose();
    renderer.dispose();
  }
}

void main().catch((error: unknown) => {
  output.textContent = String(error);
  output.dataset.status = 'error';
});
