import * as THREE from 'three/webgpu';
import { miamiToWorld } from '@game/shared';
import { AssetLibrary } from '../assets';
import { InteriorMaterials, metreBox } from '../interior-kit';
import { Kit } from '../kit/kit-view';
import { PointLightPool } from '../light-pool';
import { createFrame } from '../post';
import { PROFILES, renderScale } from '../quality';
import { World } from '../world';
import { DecoHeroesView } from './deco-heroes-view';
import { demoOptions, rowCentre, ROWS, sampleCentre } from './deco-samples';
import './deco-demo.css';

/** A stand-alone client view. No room, live district, player, or edits to the shipped records. */
export async function showDecoDemo(params: URLSearchParams): Promise<void> {
  const tier = params.get('quality');
  const profile = PROFILES[tier === 'low' || tier === 'high' ? tier : 'medium'];
  const scale = renderScale(profile, 'auto', devicePixelRatio);
  const page = document.createElement('main');
  page.id = 'deco-demo';
  page.innerHTML = `
    <header>
      <strong>Miami <span>Deco kit</span></strong>
      <nav aria-label="Sample groups">
        <button aria-label="Previous group">‹</button>
        <select aria-label="Group"></select>
        <button aria-label="Next group">›</button>
      </nav>
      <div><select aria-label="Quality"><option>low</option><option>medium</option><option>high</option></select>
      <button id="hour"></button></div>
    </header>
    <section>Loading kit…</section>
    <footer aria-label="Choose a sample for a close-up"></footer>`;
  document.body.append(page);
  page.inert = true;
  const stage = page.querySelector('section')!;
  const labels = page.querySelector('footer')!;
  const groups = page.querySelector('nav select') as HTMLSelectElement;
  const quality = page.querySelector('div select') as HTMLSelectElement;
  const hour = page.querySelector('#hour') as HTMLButtonElement;
  let row = Math.max(0, ROWS.findIndex((r) => r.key === params.get('decokit')));
  let focus = -1;
  const time = Number(params.get('time') ?? 14);
  let currentHour = time >= 0 && time <= 24 ? time : 14;
  ROWS.forEach((r, i) => groups.add(new Option((i + 1) + ' / ' + ROWS.length + '   ' + r.title, r.key)));
  groups.selectedIndex = row;
  quality.value = profile.tier;

  const renderer = new THREE.WebGPURenderer({ antialias: scale.msaa, forceWebGL: params.has('webgl') });
  await renderer.init();
  renderer.setPixelRatio(scale.pixelRatio);
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const assets = new AssetLibrary(renderer);
  assets.ormSize = profile.ormTextureSize;
  const kit = await assets.init() ? await Kit.load(assets, profile) : null;
  if (!kit) {
    await assets.dispose();
    renderer.dispose();
    throw new Error('Run pnpm assets before opening ?decokit.');
  }
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, profile.drawDistance * 4);
  const world = new World(renderer, profile);
  const lights = new PointLightPool(renderer, world.scene, camera, profile.pointLights);
  const frame = createFrame(renderer, world.scene, camera, profile);
  const view = new DecoHeroesView({ kit, models: assets, tier: profile.tier, bloom: profile.bloom }, demoOptions());

  // K9 uses the game's running-bond stone shader over a blank bay. Its UVs are in metres.
  const palette = new InteriorMaterials(assets, profile.kitTextureSize, 4);
  const stone = palette.surface('travertine', 0xcdbfa4, { color: 0xf4d3b5, panels: [1.2, 0.6] });
  const cladding = new THREE.Mesh(palette.own(metreBox(7.2, 3.6, 0.1)), stone);
  const walls = ROWS.findIndex((r) => r.key === 'walls');
  const stoneBay = ROWS[walls]!.samples.findIndex((s) => s.id === 'DECO-K9');
  cladding.position.set(sampleCentre(walls, stoneBay), 2, 0.05);
  cladding.receiveShadow = true;
  const origin = miamiToWorld(0, 0);
  view.group.position.set(-origin.x, 0, -origin.z);
  world.scene.add(view.group, cladding);
  let dirty = true;

  function resize(): void {
    const width = stage.clientWidth, height = stage.clientHeight;
    if (!width || !height) return;
    const key = ROWS[row]!.key;
    const x = focus < 0 ? rowCentre(row) : sampleCentre(row, focus);
    const target = new THREE.Vector3(x, key === 'fins' || key === 'signs' ? 4 : 2.9, 0);
    const distance = focus < 0 ? 24 : 14;
    camera.position.set(x + (focus < 0 ? 0 : 3), key === 'porches' ? 10 : key === 'shelter' ? 7 : 5, distance);
    camera.aspect = width / height;
    const span = Math.max(focus < 0 || key === 'fins' || key === 'signs' ? 11 : 8, (focus < 0 ? 34 : 12) / camera.aspect);
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(span / (2 * distance)));
    camera.updateProjectionMatrix();
    camera.lookAt(target);
    world.follow(target, camera);
    view.update(camera.position.x + origin.x, camera.position.z + origin.z);
    renderer.setSize(width, height, false);
    dirty = true;
  }

  const display = (): void => {
    const group = ROWS[row]!;
    groups.selectedIndex = row;
    params.set('decokit', group.key);
    params.set('time', String(currentHour));
    history.replaceState(null, '', '?' + params);
    world.setTimeOfDay(currentHour, true);
    kit.setNight(world.night);
    frame.setNight(world.night);
    hour.textContent = currentHour + ' h · ' + (world.night > 0.5 ? 'Night' : 'Day');
    labels.replaceChildren(...group.samples.map(({ id, name }, i) => {
      const button = document.createElement('button');
      button.innerHTML = '<span>' + id + '</span>' + name;
      button.title = focus === i ? 'Show group' : 'Inspect ' + name;
      button.setAttribute('aria-pressed', String(focus === i));
      button.onclick = () => {
        focus = focus === i ? -1 : i;
        display();
      };
      return button;
    }));
    resize();
  };

  function select(index: number): void {
    row = (index + ROWS.length) % ROWS.length;
    focus = -1;
    display();
  }
  page.querySelector('nav button:first-child')!.addEventListener('click', () => select(row - 1));
  page.querySelector('nav button:last-child')!.addEventListener('click', () => select(row + 1));
  groups.onchange = () => select(groups.selectedIndex);
  quality.onchange = () => {
    params.set('quality', quality.value);
    location.search = params.toString();
  };
  hour.onclick = () => {
    currentHour = world.night > 0.5 ? 14 : 22;
    display();
  };
  const observer = new ResizeObserver(resize);
  const debug = window as Window & { __game?: { readonly lightKeyChanges: number } };
  function dispose(): void {
    observer.disconnect();
    void renderer.setAnimationLoop(null);
    delete debug.__game;
    view.dispose();
    palette.dispose();
    kit?.dispose();
    lights.dispose();
    frame.dispose();
    world.dispose();
    void assets.dispose();
    renderer.dispose();
    page.remove();
  }
  try {
    await view.ready;
    if (view.problems.length) throw new Error(view.problems.join(', '));
    stage.replaceChildren(renderer.domElement);
    observer.observe(stage);
    display();
    page.inert = false;
    debug.__game = { get lightKeyChanges() { return lights.keyChanges; } };
    // The gallery is still. Redraw on input, resize or the stone maps arriving after the first frame.
    let stoneVersion = -1;
    await renderer.setAnimationLoop(() => {
      if (!dirty && stoneVersion === stone.version) return;
      lights.update(camera, 0);
      frame.render();
      dirty = false;
      stoneVersion = stone.version;
    });
    window.addEventListener('pagehide', (event) => {
      if (!event.persisted) dispose();
    });
  } catch (error) {
    dispose();
    throw error;
  }
}
