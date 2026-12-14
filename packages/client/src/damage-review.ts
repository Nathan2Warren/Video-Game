/** Development-only review fixture. Both renderers are the same ones used by the world. */
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { AssetLibrary } from './assets';
import { resolveGore } from './gore';
import { infect } from './infected';
import { buildRig } from './ragdoll/rig';
import { Wetness } from './wetness';
import { WoundArt } from './wound-art';
import { WOUNDS, Wounds } from './wounds';

const find = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const status = find('#status');
const params = new URLSearchParams(location.search);
const tier = params.get('quality');
const policy = resolveGore(tier === 'low' || tier === 'high' ? tier : 'medium', location.search);

async function review(): Promise<void> {
  if (!import.meta.env.DEV || params.get('damagePreview') !== '1' || !policy.wounds) {
    status.textContent = policy.wounds ? 'Open this development scene with ?damagePreview=1.' :
      'Body wounds are disabled by your current Gore setting. Choose Full or Extreme to review this scene.';
    find('aside').hidden = true;
    return;
  }
  const renderer = new THREE.WebGPURenderer({ antialias: true, alpha: true, forceWebGL: params.has('webgl') });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  document.body.prepend(renderer.domElement);
  await renderer.init();
  renderer.setClearColor(0, 0);
  const assets = new AssetLibrary(renderer);
  await assets.init();
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, 1, 0.03, 45);
  const orbit = new OrbitControls(camera, renderer.domElement);
  orbit.minDistance = 0.55;
  orbit.maxDistance = 17;
  orbit.maxPolarAngle = Math.PI * 0.82;
  const distance = find('#distance');
  const home = (far = false) => {
    orbit.target.set(0, far ? 0.94 : 1.265, 0);
    camera.position.copy(orbit.target).add(new THREE.Vector3(0, 0.02, far ? 14 : Math.max(2, 2.34 / camera.aspect)));
    orbit.update();
  };
  const resize = () => {
    renderer.setSize(innerWidth, innerHeight);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    home();
  };
  addEventListener('resize', resize);
  renderer.domElement.ondblclick = () => home();
  resize();

  const sky = new THREE.HemisphereLight('#fffef5', '#c6c8d2', 1.83);
  const key = new THREE.DirectionalLight('#fff2de', 2.5);
  key.position.set(-3, 4, 4);
  const edge = new THREE.DirectionalLight('#c6eeff', 2.8);
  edge.position.set(2, 2, -3);
  scene.add(sky, key, edge);
  const clips = await assets.clipSet('rocketbox/male');
  if (!clips) throw Error('Missing Rocketbox clips');
  const actors = await Promise.all(['human', 'infected'].map(async (name, i) => {
    const model = await assets.instantiate('characters/civilian-37');
    model.rotation.y = Math.PI;
    model.position.x = i ? 0.365 : -0.365;
    if (i) infect(model, undefined, policy.infectedWounds);
    scene.add(model);
    const mixer = new THREE.AnimationMixer(model);
    const idle = mixer.clipAction(clips.clips.get('idle')!).play();
    const walk = mixer.clipAction(clips.clips.get('walk')!);
    mixer.setTime(0.65);
    model.updateMatrixWorld(true);
    const rig = buildRig(model);
    if (!rig) throw Error('Character rig unavailable');
    const x = model.position.x - 0.065;
    return { id: i + 1, key: 'n' + (i + 1), name, model, rig, idle, walk, mixer, tag: find('#' + name),
      from: [x, 1.304, 2], to: [x, 1.304, 0], hits: 0, wash: 0 };
  }));
  const byKey = (key: string) => actors.find((a) => a.key === key)!;
  const bodies = { rigOf: (key: string) => byKey(key).rig, severed: () => [] };
  const wet = new Wetness(true);
  const art = new WoundArt(policy.tier, camera, (key) => byKey(key).wash > 0, (key) => wet.level(byKey(key).id));
  const sinks = { drip: () => {} };
  const preview = new Wounds(WOUNDS[policy.tier], sinks, undefined, art);
  const original = new Wounds(WOUNDS[policy.tier], sinks);
  const target = find<HTMLSelectElement>('#target');
  const selected = () => actors.filter((a) => target.value === 'both' || a.name === target.value);
  let comparing = false;
  let walking = false;
  let elapsed = 0;
  let schedule: number[] = [];
  function pose(actor: (typeof actors)[number], reviewing: boolean) {
    actor.idle.enabled = reviewing || !walking;
    actor.walk.enabled = !actor.idle.enabled;
    actor.mixer.setTime(reviewing ? 0.65 : elapsed + 0.65);
    actor.model.updateMatrixWorld(true);
  }
  // Return to the identical impact pose for placement, then resume animation before drawing.
  function hit(group = selected()) {
    for (const a of group) {
      pose(a, true);
      preview.hit(bodies, a.key, a.from, a.to, false, { seed: 91 + a.hits });
      original.hit(bodies, a.key, a.from, a.to, false, { seed: 91 + a.hits });
      (comparing ? preview : original).detach(a.key);
      a.hits++;
      pose(a, false);
    }
  }
  const toggle = (id: string, on: boolean) => find(id).setAttribute('aria-pressed', String(on));
  function compare(showOriginal: boolean) {
    comparing = showOriginal;
    toggle('#baseline', comparing);
    toggle('#preview', !comparing);
    for (const a of actors) (comparing ? preview : original).detach(a.key);
    (comparing ? original : preview).rebind(bodies);
  }
  function reset() {
    schedule = [];
    for (const a of selected()) {
      preview.forget(a.key);
      original.forget(a.key);
      wet.remove(a.id);
      a.hits = a.wash = 0;
    }
  }
  find('#baseline').onclick = () => compare(true);
  find('#preview').onclick = () => compare(false);
  find('#reset').onclick = reset;
  find('#hit').onclick = () => { schedule = []; hit(); };
  find('#replay').onclick = () => {
    reset();
    schedule = [0.35, 1.6, 2.85];
  };
  target.onchange = () => { schedule = []; };
  find('#wash').onclick = () => {
    schedule = [];
    for (const a of selected()) a.wash = 5;
  };
  find('#light').onclick = () => {
    const side = document.body.classList.toggle('side');
    toggle('#light', side);
    key.position.set(side ? -5 : -3, side ? 1 : 4, side ? 1 : 4);
    key.color.set(side ? '#ffdaae' : '#fff2de');
    key.intensity = side ? 4 : 2.5;
    sky.intensity = side ? 0.75 : 1.83;
  };
  find('#walk').onclick = () => {
    walking = !walking;
    toggle('#walk', walking);
    for (const a of actors) a.walk.play();
  };
  const range = find('#range');
  range.onclick = () => home(orbit.getDistance() < 9);
  camera.updateMatrixWorld();
  for (let i = 0; i < 3; i++) hit();
  preview.update(8, () => true);
  const footer = find('footer');
  const screen = new THREE.Vector3();
  let readout = '';
  let last = performance.now();
  function draw(now: number) {
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    elapsed += dt;
    schedule = schedule.map((t) => t - dt);
    if (schedule.length && schedule[0]! <= 0) {
      schedule.shift();
      hit();
    }
    orbit.update();
    camera.updateMatrixWorld();
    for (const a of actors) {
      pose(a, false);
      wet.update(a.id, a.model, a.wash > 0, dt);
    }
    preview.update(dt, () => true);
    original.update(dt, () => true);
    const sites = preview.sites;
    for (const a of actors) {
      a.wash = Math.max(0, a.wash - dt);
      const site = sites.find((s) => s.key === a.key);
      const left = screen.set(a.model.position.x, 1.2, 0).project(camera).x;
      const folded = Math.abs(left) < 0.16;
      const x = folded ? (a.id === 1 ? 0.32 : 0.68) : 0.5 + left * 0.5;
      a.tag.hidden = false;
      a.tag.style.left = Math.max(68, Math.min(innerWidth - 68, innerWidth * x)) + 'px';
      a.tag.style.bottom = footer.offsetHeight - (innerHeight > 540 ? 50 : 14) + 'px';
      const label = a.tag.querySelector('span')!;
      const info = !site ? 'Clean' : comparing ? 'Original' : 'Stage ' + site.stage + ' / 3';
      const text = info + (a.wash > 0 ? ' · ' + Math.ceil(a.wash) + 's' : site?.stain === 0 && !comparing ? ' · Washed' : '');
      if (label.textContent !== text) label.textContent = text;
    }
    const far = orbit.getDistance() >= 9;
    if (range.textContent !== (far ? 'Close view' : 'Far view')) range.textContent = far ? 'Close view' : 'Far view';
    const summary = orbit.getDistance().toFixed(1) + ' m  /  ' + (comparing ? 'Original' :
      sites.some((s) => s.detailed) ? 'Detailed' : 'Basic');
    if (summary !== readout) distance.textContent = readout = summary;
    renderer.render(scene, camera);
    status.hidden = true;
    footer.hidden = false;
    requestAnimationFrame(draw);
  }
  Object.defineProperty(window, '__woundReview', { get: () => ({
    sites: preview.sites, original: comparing, backend: renderer.backend.constructor.name,
    draws: renderer.info.render.drawCalls, geometries: renderer.info.memory.geometries,
  }) });
  requestAnimationFrame(draw);
}

void review().catch((e: unknown) => {
  status.textContent = e instanceof Error ? e.message : 'Unable to load characters';
  console.error(e);
});
