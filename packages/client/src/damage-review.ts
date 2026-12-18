/** Development-only comparison using the world's clips, overlays, wound renderers and physics. */
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { initPhysics, TICK_DT } from '@game/shared';
import { AssetLibrary } from './assets';
import { SurfaceReview } from './surface-review';
import { poolLifetime } from './pool-aging';
import { ContactReview } from './contact-review';
import { resolveGore } from './gore';
import { HitReactions } from './hit-reactions';
import { BRUTE_SIZE, dropInfectedPose, infect, poseInfected, unposeInfected } from './infected';
import type { Decay } from './damage-events';
import { fitInfected, InfectedOutfits } from './infected-outfits';
import { dyeModel } from './outfit-dye';
import { groundIdleClip } from './locomotion';
import { UndeadHeads } from './undead-heads';
import { buildRig } from './ragdoll/rig';
import { ReviewStage } from './review-stage';
import { Wetness } from './wetness';
import { WoundArt } from './wound-art';
import { WOUNDS, Wounds } from './wounds';

const find = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const status = find('#status');
const params = new URLSearchParams(location.search);
const tier = params.get('quality');
const policy = resolveGore(tier === 'low' || tier === 'high' ? tier : 'medium', location.search);

async function review(): Promise<void> {
  if (!import.meta.env.DEV || params.get('damagePreview') !== '1') {
    status.textContent = 'Open this development scene with ?damagePreview=1.';
    find('aside').hidden = true;
    return;
  }
  const renderer = new THREE.WebGPURenderer({ antialias: true, alpha: true, forceWebGL: params.has('webgl') });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  document.body.prepend(renderer.domElement);
  await Promise.all([renderer.init(), initPhysics()]);
  renderer.setClearColor(0, 0);
  renderer.shadowMap.enabled = true;
  const assets = new AssetLibrary(renderer);
  await assets.init();
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, 1, 0.03, 45);
  const orbit = new OrbitControls(camera, renderer.domElement);
  orbit.minDistance = 0.55;
  orbit.maxDistance = 17;
  orbit.maxPolarAngle = Math.PI * 0.52;
  const distance = find('#distance');
  const mire = params.get('body') === 'mire';
  const brute = params.get('body') === 'brute';
  const region = find<HTMLSelectElement>('#region');
  const decay = find<HTMLSelectElement>('#decay');
  const converted = params.get('body') === 'converted';
  const abdomen = () => region.value === 'abdomen';
  const level = find<HTMLSelectElement>('#level');
  level.value = policy.setting;
  const surface = find<HTMLSelectElement>('#surface');
  const quality = find<HTMLSelectElement>('#tier');
  const slider = find<HTMLInputElement>('#age');
  let surfaces: SurfaceReview | undefined;
  surface.hidden = !policy.wounds;
  function reload() {
    params.set('gore', level.value);
    params.set('quality', quality.value);
    if (surfaces?.mode) {
      params.set('surface', surfaces.mode);
      const next = poolLifetime({ tier: quality.value as typeof policy.tier, setting: level.value as typeof policy.setting });
      params.set('age', String(surfaces.mode === 'water' ? surfaces.seconds : surfaces.seconds * next / surfaces.lifetime));
    }
    location.search = params.toString();
  }
  level.onchange = reload;
  if (['chest', 'abdomen', 'face', 'arm'].includes(params.get('region')!)) region.value = params.get('region')!;
  decay.value = converted ? 'fresh' : params.get('decay') === 'fresh' ? 'fresh' : params.get('decay') === 'mottled' ? 'mottled' : 'heavy';
  decay.disabled = converted || !policy.infectedWounds;
  decay.hidden = !policy.infectedWounds;
  const base = () => decay.value as Decay;
  const actionsForRegion = () => {
    find('#roll').hidden = find('#crawl').hidden = !abdomen();
  };
  actionsForRegion();
  let view = mire ? 4.5 : 2;
  let tracking = true;
  const home = (range = mire ? 4.5 : 2) => {
    tracking = true;
    view = range;
    orbit.target.set(0, mire ? 0.7 : range > 2 ? 0.98 : region.value === 'face' ? 1.42 : abdomen() ? 0.99 : 1.265, 0);
    if (brute) orbit.target.y *= (1 + BRUTE_SIZE.y) / 2;
    const framing = brute && range === 2 ? range * BRUTE_SIZE.y : mire ? range * 0.84 : range;
    camera.position.copy(orbit.target).add(new THREE.Vector3(mire ? 1.7 : 0, mire ? 0.95 : 0.02, Math.max(framing, 2.34 / camera.aspect)));
    orbit.update();
  };
  orbit.addEventListener('start', () => { tracking = false; });
  const resize = () => {
    renderer.setSize(innerWidth, innerHeight);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    home(view);
  };
  addEventListener('resize', resize);
  renderer.domElement.ondblclick = () => home();
  resize();

  const sky = new THREE.HemisphereLight('#fffef5', '#c6c8d2', 1.83);
  const key = new THREE.DirectionalLight('#fff2de', 2.5);
  key.position.set(-3, 4, 4);
  key.castShadow = true;
  key.shadow.normalBias = 0.012;
  key.shadow.mapSize.set(1024, 1024);
  const edge = new THREE.DirectionalLight('#c6eeff', 2.8);
  edge.position.set(2, 2, -3);
  scene.add(sky, key, edge);
  // Match the same poses under a warm street light and cool sky fill.
  const night = params.has('night');
  if (night) {
    document.body.style.background = 'radial-gradient(ellipse at 60% 36%, #243045, #080e17 74%)';
    sky.color.set('#9dbdff');
    sky.groundColor.set('#596d86');
    sky.intensity = 0.64;
    key.color.set('#ffbf81');
    key.intensity = 1.75;
    key.position.set(-3, 5, 2);
    edge.intensity = 1.32;
    find('#light').onclick = () => { params.delete('night'); location.search = params.toString(); };
    find('#light').textContent = 'Daylight';
  }
  const stage = new ReviewStage(scene, assets);
  const physics = stage.physics;
  const reactions = new HitReactions(policy.wounds, policy.tier === 'low');
  const cast = find<HTMLSelectElement>('#cast');
  if (Array.from(cast.options).some(o => o.value === params.get('body'))) cast.value = params.get('body')!;
  cast.onchange = () => { params.set('body', cast.value); location.search = params.toString(); };
  const strain = mire ? 'mire' : brute ? 'brute' : 'ordinary';
  const outfits = mire || brute ? new InfectedOutfits(scene, policy.infectedWounds) : null;
  const modelId = 'characters/civilian-' + (mire || brute || converted ? '37' : cast.value);
  const crawl = (await assets.clipSet('rocketbox/male-zombie'))?.clips;
  if (!crawl) throw Error('Missing crawl clips');
  find('#infected strong').textContent = mire ? 'Mire' : brute ? 'Brute' : converted ? 'Converted' : 'Infected';
  const infectedLabel = find('#infected strong').textContent;
  find('#mode').textContent = policy.setting + ' · ' + policy.tier;
  const clips = await assets.clipSet(cast.value === '1' ? 'rocketbox/female' : 'rocketbox/male');
  if (!clips) throw Error('Missing Rocketbox clips');
  const actors = await Promise.all(['human', 'infected'].map(async (name, i) => {
    const model = await assets.instantiate(modelId);
    const root = new THREE.Group();
    root.rotation.y = Math.PI;
    root.position.x = (i ? 1 : -1) * (brute ? 0.8 : 0.434);
    if (params.get('shirt') === 'light') dyeModel(model, modelId, { first: '#f7f3e9', second: null, hair: null, hat: null });
    if (converted) dyeModel(model, modelId, { first: '#485f77', second: '#768951', hair: null, hat: null });
    if (i) {
      infect(model, brute ? new Map() : undefined, policy.infectedWounds, { decay: base(), low: policy.tier === 'low' });
      new UndeadHeads().dress(model, 2, brute);
    }
    const fit = i && outfits ? fitInfected(model, modelId) : null;
    root.add(model);
    scene.add(root);
    const bind: { bone: THREE.Object3D; q: THREE.Quaternion; p: THREE.Vector3 }[] = [];
    model.traverse((bone) => {
      if (bone instanceof THREE.Bone) bind.push({ bone, q: bone.quaternion.clone(), p: bone.position.clone() });
      if (bone instanceof THREE.Mesh) {
        bone.castShadow = true;
        // Both actors remain in the review. A standing head's cached bounds miss it after a fall.
        bone.frustumCulled = false;
      }
    });
    const mixer = new THREE.AnimationMixer(model);
    const actions = ['idle', 'walk', 'jog'].map(clip => mixer.clipAction(clips.clips.get(clip)!).play());
    actions[1]!.enabled = actions[2]!.enabled = false;
    if (i && crawl) {
      const idle = groundIdleClip(crawl.get('crawlIdle')!, crawl.get('crawl')!);
      actions.push(mixer.clipAction(idle).play(), mixer.clipAction(crawl.get('crawl')!).play());
      actions[3]!.enabled = actions[4]!.enabled = false;
    }
    mixer.setTime(0.65);
    root.updateMatrixWorld(true);
    const rig = buildRig(model);
    if (!rig) throw Error('Character rig unavailable');
    return { id: i + 1, fit, crawling: !!i && mire, key: 'n' + (i + 1), name, model, root, rig, chest: model.getObjectByName('Bip01_Spine2')!, bind, actions, mixer, tag: find('#' + name),
      hits: 0, wash: 0, rollAt: Infinity, crawlUntil: 0, dead: false, pending: false, fallAt: Infinity, impactAt: Infinity, running: false };
  }));
  type Actor = (typeof actors)[number];
  const byKey = (key: string) => actors.find((a) => a.key === key)!;
  const bodies = { rigOf: (key: string) => byKey(key).rig, severed: () => [] };
  const wet = new Wetness(true);
  const sinks = { drip: () => {} };
  const support = find<HTMLSelectElement>('#support');
  const preview = policy.wounds ? new Wounds(WOUNDS[policy.tier], sinks, undefined,
    new WoundArt(policy.tier, camera, (key) => byKey(key).wash > 0, (key) => wet.level(byKey(key).id), undefined, policy.setting === 'extreme', {
      ground: (x, y, z, max) => stage.ground(x, y, z, max),
      blocked: key => support.value === 'hood' && byKey(key).dead,
    })) : null;
  if (preview) scene.add(preview.group);
  const contact = find<HTMLSelectElement>('#contact');
  const shatter = find<HTMLButtonElement>('#shatter');
  const reviewContacts = preview && policy.tier !== 'low' ? new ContactReview(scene, policy, stage, actors) : null;
  contact.hidden = !reviewContacts;
  if (policy.setting !== 'extreme') contact.querySelectorAll('option[value=panel],option[value=paint]').forEach(o => o.remove());
  const original = policy.wounds ? new Wounds(WOUNDS[policy.tier], sinks) : null;
  const target = find<HTMLSelectElement>('#target');
  const selected = () => actors.filter((a) => target.value === 'both' || a.name === target.value);
  let comparing = false;
  let walking = false;
  let elapsed = 0;
  let schedule: number[] = [];
  let demoEnd = Infinity;
  let speed = 1;
  let paused = false;
  let frames = 0;
  function pose(a: Actor, placement: boolean) {
    const clip = placement ? 0 : a.crawling ? (walking || a.running || a.crawlUntil > elapsed ? 4 : 3) : a.running ? 2 : walking || reviewContacts?.walking ? 1 : 0;
    a.actions.forEach((action, i) => { action.enabled = i === clip; });
    a.mixer.setTime(placement ? 0.65 : elapsed + 0.65);
    a.root.updateMatrixWorld(true);
  }
  // Use a repeatable contact on the outfit, even halfway through an asymmetric stride.
  function hit(a: Actor, animate = true) {
    pose(a, true);
    const face = region.value === 'face';
    const arm = region.value === 'arm';
    const contact = new THREE.Vector3(abdomen() ? -0.026 : -0.065, abdomen() ? 1.11 : 1.304, 0);
    if (brute && a.id === 2) contact.multiply(BRUTE_SIZE);
    contact.add(a.root.position);
    if (face) {
      a.model.getObjectByName('Bip01_Head')!.getWorldPosition(contact);
      contact.x += 0.019;
      contact.y += 0.026;
    } else if (arm) {
      a.model.getObjectByName('Bip01_L_UpperArm')!.getWorldPosition(contact);
      contact.lerp(a.model.getObjectByName('Bip01_L_Forearm')!.getWorldPosition(new THREE.Vector3()), cast.value === '2' ? 0.36 : 0.51);
    }
    const { x, y, z } = contact;
    const from: [number, number, number] = [x, y, z + 2];
    const to: [number, number, number] = [x, y, z];
    const seed = 91 + a.hits++;
    preview?.hit(bodies, a.key, from, to, false, { seed, confirmedHead: a.id === 2 && face });
    original?.hit(bodies, a.key, from, to, false, { seed });
    (comparing ? preview : original)?.detach(a.key);
    if (animate && !a.crawling) reactions.hit(a.key, a.root, a.id === 2, face ? 'head' : arm ? 'Lupperarm' : abdomen() ? 'abdomen' : 'chest', to, [0, 0, -1]);
    if (animate && a.impactAt <= elapsed) physics.shot({ tick: Math.round(elapsed / TICK_DT), target: a.id, from, to, head: face });
    a.pending = false;
  }
  const toggle = (id: string, on: boolean) => find(id).setAttribute('aria-pressed', String(on));
  function overlay(a: Actor) {
    if (!comparing) reactions.apply(a.key, a.root, false, cast.value === '6' && a.id === 1);
  }
  function compare(showOriginal: boolean) {
    comparing = showOriginal;
    // Let a paused frame flip back and forth without advancing either clip or the reaction clock.
    for (const a of actors) {
      if (a.dead) continue;
      reactions.beforeClips(a.key, 'anim');
      overlay(a);
      a.root.updateMatrixWorld(true);
    }
    toggle('#baseline', comparing);
    toggle('#preview', !comparing);
    for (const a of actors) (comparing ? preview : original)?.detach(a.key);
    (comparing ? original : preview)?.rebind(bodies);
  }
  function reset(group = selected()) {
    schedule = [];
    demoEnd = Infinity;
    if (reviewContacts?.active) {
      group = actors;
      if (reviewContacts.active === 'tires') void stage.support('floor');
    }
    if (surfaces?.mode) {
      surfaces.start('');
      surface.value = '';
      params.delete('surface');
      params.delete('age');
      surfaceControls(false);
      group = actors;
      pause(false);
    }
    reviewContacts?.start('');
    contact.value = '';
    shatter.hidden = true;
    for (const a of group) {
      reactions.stop(a.key);
      dropInfectedPose(a.root);
      physics.retire(a.key);
      preview?.forget(a.key);
      original?.forget(a.key);
      wet.remove(a.id);
      a.mixer.stopAllAction();
      for (const { bone, q, p } of a.bind) {
        bone.quaternion.copy(q);
        bone.position.copy(p);
      }
      for (const action of a.actions) action.reset().play();
      a.root.position.z = a.hits = a.wash = 0;
      a.dead = a.pending = a.running = false;
      a.crawling = a.id === 2 && mire;
      a.crawlUntil = 0;
      a.impactAt = a.fallAt = a.rollAt = Infinity;
      pose(a, false);
    }
    if (tracking) home(view);
  }
  function pause(value: boolean) {
    paused = value;
    find('#pause').textContent = paused ? 'Resume' : 'Pause';
    toggle('#pause', paused);
  }
  document.addEventListener('pointerdown', () => { demoEnd = Infinity; });
  function queueHit() {
    for (const a of selected()) {
      if (a.dead) reset([a]);
      a.pending = true;
    }
  }
  function replay() {
    reset();
    schedule = [0.25, 1.35, 2.45];
    pause(false);
  }
  support.onchange = () => {
    reset(actors);
    void stage.support(support.value);
  };
  function fall(run: boolean, roll = false) {
    // Supports are behind the standing pair, in the run-up lane.
    if ((run || roll) && support.value !== 'floor') {
      support.value = 'floor';
      void stage.support('floor');
    }
    reset();
    const delay = run ? 0.48 : 0.25;
    for (const a of selected()) {
      a.running = run;
      if (run) a.root.position.z = -1.45;
      a.impactAt = elapsed + delay;
      if (roll) a.rollAt = a.impactAt + 0.86;
      for (let i = 0; i < 2; i++) hit(a, false);
    }
    pause(false);
  }
  decay.onchange = () => {
    actors[1]!.model.traverse(o => { if (o.userData.decay) o.userData.decay = base(); });
    params.set('decay', base());
  };
  region.onchange = () => {
    params.set('region', region.value);
    actionsForRegion();
    reset();
    for (const a of selected()) {
      for (let i = 0; i < 3; i++) hit(a, false);
    }
    advance(0);
  };
  find('#baseline').onclick = () => compare(true);
  find('#preview').onclick = () => compare(false);
  find('#reset').onclick = () => reset();
  find('#hit').onclick = () => {
    schedule = [];
    queueHit();
    advance(0); // A manual hit lands even while paused, before a second click or a single step.
  };
  function surfaceControls(active: boolean) {
    document.body.classList.toggle('surfaces', active);
    if (active) edge.position.set(0, 2.64, -1.91);
    else edge.position.set(2, 2, -3);
    edge.intensity = active ? 1.4 : 2.8;
    find('#timeline').hidden = quality.hidden = find('#splash').hidden = !active;
    find('h1').textContent = active ? 'Blood on surfaces' : 'Torso damage';
    find('#phase').textContent = active ? '05' : '04';
    find('#baseline').textContent = active ? 'Clean surface' : 'Original hits';
    find('#preview').textContent = active ? 'Deposits' : 'Preview hits';
    find('#infected strong').textContent = active ? 'Infected' : infectedLabel;
    for (const a of actors) a.root.visible = !active;
    speed = 1;
    find('#speed').textContent = '1×';
    tracking = true;
    home();
    compare(false);
  }
  function seek(seconds: number) {
    surfaces?.seek(seconds);
    pause(true);
  }
  function testSurface(mode: string) {
    reset(actors);
    if (!mode || !preview) return;
    support.value = 'floor';
    void stage.support('floor');
    surfaces ??= new SurfaceReview(scene, policy, params.has('shallow'));
    surfaces.start(mode);
    surface.value = mode;
    surfaceControls(true);
    const { end, lifetime } = surfaces;
    slider.max = String(end);
    const stops = mode === 'water' ? [0, 0.25, 1, 2, 4, 6, 8] :
      [0, 5, 30, 120, 300, 360, 420].map(t => t * lifetime / 420);
    if (mode === 'overlap') stops.push(lifetime / 7, end);
    if (mode === 'sand' && !stops.includes(5)) stops.push(5);
    find('#stops').replaceChildren(...stops.sort((a, b) => a - b).map(t => {
      const button = document.createElement('button');
      button.textContent = Number(t.toFixed(2)) + 's';
      button.value = String(t);
      button.onclick = () => seek(t);
      return button;
    }));
    pause(false);
  }
  function surfaceSummary(sample: SurfaceReview) {
    const { seconds, stage, pickup, coverage, pools, wet, mode, end } = sample.state;
    slider.value = String(seconds);
    find('#clock').textContent = seconds.toFixed(2) + ' s';
    for (const button of find('#stops').querySelectorAll('button')) {
      button.setAttribute('aria-pressed', String(Math.abs(+button.value - seconds) < 0.001));
    }
    if (seconds >= end && !paused) pause(true);
    if (comparing) return 'Clean surface';
    if (mode === 'water') return stage + ' · No ground contact';
    const status = wet === undefined ? 'Low · No transfer' : pickup ? 'Pickup active' : 'No pickup';
    return stage + ' · ' + status + ' · ' + pools + ' pools' + (coverage?.joined ? ' · ' + coverage.joined + ' joined' : '');
  }
  surface.onchange = () => testSurface(surface.value);
  slider.oninput = () => seek(slider.valueAsNumber);
  find('#splash').onclick = () => {
    if (!surfaces) return;
    if (surfaces.seconds === surfaces.end) surfaces.start(surfaces.mode);
    else surfaces.splash();
    speed = 1;
    find('#speed').textContent = '1×';
    pause(false);
  };
  quality.value = policy.tier;
  quality.onchange = reload;
  function testContact(mode: string) {
    if (!reviewContacts) return;
    reset(actors);
    support.value = 'floor';
    void stage.support('floor');
    contact.value = mode;
    reviewContacts.start(mode);
    shatter.hidden = !reviewContacts.panelActive;
    shatter.disabled = false;
    tracking = true;
    home();
    pause(false);
  }
  contact.onchange = () => testContact(contact.value);
  shatter.onclick = () => { reviewContacts?.shatter(); shatter.disabled = true; };
  find('#replay').onclick = () => surfaces?.mode ? testSurface(surfaces.mode) : reviewContacts?.active ? testContact(reviewContacts.active) : replay();
  find('#fall').onclick = () => fall(false);
  find('#roll').onclick = () => fall(false, true);
  find('#crawl').onclick = () => {
    reset();
    if (support.value !== 'floor') {
      support.value = 'floor';
      void stage.support('floor');
    }
    for (const a of selected()) for (let i = 0; i < 3; i++) hit(a, false);
    const infected = actors[1]!;
    infected.crawling = true;
    infected.root.position.z = -0.72;
    infected.crawlUntil = elapsed + 3;
    if (tracking) home(3);
    pause(false);
  };
  find('#run').onclick = () => fall(true);
  find('#pause').onclick = () => {
    if (paused && surfaces?.mode && surfaces.seconds === surfaces.end) surfaces.start(surfaces.mode);
    pause(!paused);
  };
  find('#step').onclick = () => { pause(true); frames++; };
  find('#speed').onclick = () => {
    const speeds = surfaces?.mode ? [1, 10, 30, 60, 0.5, 0.25] : [1, 0.5, 0.25];
    speed = speeds[(speeds.indexOf(speed) + 1) % speeds.length]!;
    find('#speed').textContent = speed + '×';
  };
  target.onchange = () => {
    schedule = [];
    find<HTMLButtonElement>('#crawl').disabled = target.value === 'human';
  };
  find<HTMLButtonElement>('#wash').disabled = !preview;
  find('#wash').onclick = () => {
    schedule = [];
    for (const a of selected()) a.wash = 5;
  };
  if (!night) find('#light').onclick = () => {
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
  };
  const range = find('#range');
  range.onclick = () => home((reviewContacts?.active ? view : orbit.getDistance()) < 9 ? 14 : 2);
  find('#play').onclick = () => home(view === 4.5 ? 2 : 4.5);
  const close = find('#focus');
  close.onclick = () => {
    if (view === 0.9) home();
    else { view = 0.9; tracking = true; }
  };
  camera.updateMatrixWorld();
  if (!mire && !converted) for (const a of actors) for (let i = 0; i < 3; i++) hit(a, false);
  preview?.update(8, () => true);
  const footer = find('footer');
  const screen = new THREE.Vector3();
  const focus = new THREE.Vector3();
  let readout = '';
  let last = performance.now();
  function advance(dt: number) {
    elapsed += dt;
    reviewContacts?.advance(dt);
    schedule = schedule.map((t) => t - dt);
    if (schedule.length && schedule[0]! <= 0) {
      schedule.shift();
      queueHit();
    }
    reactions.step(dt);
    physics.step(dt);
    for (const a of actors) {
      if (elapsed >= a.rollAt) {
        stage.roll(a.id === 1 ? -1 : 1);
        a.rollAt = Infinity;
      }
      if (elapsed < a.crawlUntil) a.root.position.z += dt * 0.38;
      if (a.running && !a.dead) a.root.position.z += dt * 2.5;
      if (elapsed >= a.impactAt) a.pending = true;
      a.dead = elapsed >= a.fallAt;
      const { x, z } = a.root.position;
      const mode = physics.track(a.key, a.root, { id: a.id, x, y: 0, z, yaw: Math.PI, alive: !a.dead,
        down: false, tick: Math.round(elapsed / TICK_DT) }, dt);
      reactions.beforeClips(a.key, mode);
      if (mode === 'limp') {
        dropInfectedPose(a.root);
      } else {
        unposeInfected(a.root);
        if (a.pending) {
          hit(a);
          if (elapsed >= a.impactAt) {
            a.impactAt = Infinity;
            a.fallAt = elapsed + 0.1;
          }
        }
        pose(a, false);
        if (a.id === 2 && !a.crawling) poseInfected(a.root, { time: elapsed, yaw: Math.PI, seed: 2, running: a.running,
          lunge: 0, strain, action: 'idle' });
        overlay(a);
        physics.afterAnimation(a.key);
      }
      a.root.updateMatrixWorld(true);
      if (preview) wet.update(a.id, a.model, a.wash > 0, dt);
    }
    physics.sweep();
  }
  // Optional fixed-step review. One frame includes the same animation, physics, contact and render pass as playback.
  const capture = params.get('capture');
  const fps = capture === '30' ? 30 : capture === '60' ? 60 : 0;
  const angle = params.get('angle');
  function draw(now: number, manual = false) {
    const dt = manual ? 1 / fps : fps ? 0 : paused ? (frames > 0 ? 1 / 60 : 0) : Math.min(0.06, Math.max(0, (now - last) / 1000)) * speed;
    frames = paused ? Math.max(0, frames - 1) : 0;
    if (!manual && now - last > 250 && !paused) reviewContacts?.transfer.breakPaths();
    last = now;
    if (dt && !surfaces?.mode) advance(dt);
    if (elapsed >= demoEnd) {
      pause(true);
      demoEnd = Infinity;
    }
    const fallAge = elapsed - Math.min(...actors.map(a => a.fallAt));
    const infected = actors[1]!;
    if (outfits && infected.fit) {
      outfits.begin();
      if (!surfaces?.mode) outfits.dress(strain, infected.fit);
      outfits.end();
    }
    if (tracking && surfaces?.mode) {
      orbit.target.set(0, surfaces.height, innerHeight < 620 ? 0.23 : 0.105);
      camera.position.copy(orbit.target).add(screen.set(0, 2.64, 1.91).multiplyScalar(Math.max(1, 1.61 / camera.aspect) * (surfaces.mode === 'water' ? 1.36 : 1)));
    } else if (tracking && view === 0.9) {
      const part = abdomen() ? 'Bip01_Spine' : region.value === 'face' ? 'Bip01_Head' : region.value === 'arm' ? 'Bip01_L_UpperArm' : 'Bip01_Spine2';
      infected.model.getObjectByName(part)!.getWorldPosition(orbit.target);
      orbit.target.y += abdomen() ? (infected.dead ? -0.085 : infected.crawling ? -0.11 : -0.19) : region.value === 'arm' ? -0.14 : region.value === 'face' ? 0.03 : -0.05;
      camera.position.copy(orbit.target).add(screen.set(infected.crawling ? 1.03 : 0, infected.crawling ? 0.13 : infected.dead ? 0.8 : 0.03, infected.crawling ? -0.27 : 0.9));
    } else if (tracking && reviewContacts?.active && view < 9) {
      const mode = reviewContacts.active;
      const tires = mode === 'tires';
      const panel = reviewContacts.panelActive;
      const along = mode === 'steps';
      orbit.target.set(0, panel ? 0.77 : 0.16, panel || mode === 'overlap' ? 0.5 : tires ? reviewContacts.carZ * 0.51 - 0.58 : 0.58);
      const size = Math.max(1, 1.4 / camera.aspect) * view / 2;
      camera.position.copy(orbit.target).add(screen.set(panel ? 0.24 : 1, panel ? 0.42 : 2.4, panel ? 3.46 : 0.34)
        .multiplyScalar(size * (tires ? 5.18 : along ? 3.58 : 1)));
    } else if (tracking && infected.crawlUntil && view < 9) {
      orbit.target.set(0.29, 0.29, 0.19);
      camera.position.copy(orbit.target).add(screen.set(view * 0.84, view * 0.58, view * 0.38));
    } else if (tracking && actors.some(a => a.fallAt !== Infinity || a.running)) {
      const blend = THREE.MathUtils.smoothstep(fallAge, 0, 1.05);
      focus.set(0, 0, 0);
      for (const a of actors) focus.add(a.chest.getWorldPosition(screen));
      focus.divideScalar(actors.length);
      const pair = actors.every(a => a.dead);
      const angle = blend * (pair ? 1.16 : 0.55);
      const d = Math.max(2.34 / camera.aspect, view + (!pair && view === 2 ? 2 * blend : 0));
      if (view > 2) focus.y -= 0.1;
      if (pair && abdomen()) focus.z += 0.17;
      orbit.target.set(0, view > 2 ? 0.98 : abdomen() ? 0.99 : 1.265, focus.z).lerp(focus, blend);
      camera.position.copy(orbit.target).add(screen.set(0, d * Math.sin(angle) + 0.02, d * Math.cos(angle)));
    }
    if (tracking && !surfaces?.mode && !reviewContacts?.active && view < 9) {
      if (angle === 'side') camera.position.copy(orbit.target).add(screen.set(view * 0.81, 0.24, view * 0.58));
      if (angle === 'overhead') camera.position.copy(orbit.target).add(screen.set(0, view, 0.05));
    }
    orbit.update();
    camera.updateMatrixWorld();
    const settled = new Set(physics.bodies().filter(b => !b.simulating).map(b => b.key));
    preview?.update(dt, key => !byKey(key).dead, settled);
    original?.update(dt, key => !byKey(key).dead);
    if (surfaces?.mode) surfaces.update(dt, camera, comparing);
    else if (preview) reviewContacts?.update(dt, preview, comparing, settled);
    const sites = preview?.sites ?? [];
    for (const a of actors) {
      a.wash = Math.max(0, a.wash - dt);
      const site = sites.find((s) => s.key === a.key);
      const side = (a.id === 1 ? -1 : 1) * (camera.position.z < orbit.target.z ? -1 : 1);
      const x = 0.5 + side * (surfaces?.mode ? 0.24 : innerWidth > 700 ? (abdomen() ? 0.408 : 0.365) : 0.27);
      a.tag.hidden = reviewContacts?.active === 'tires' || (view === 0.9 && a.id === 1);
      a.tag.style.left = Math.max(68, Math.min(innerWidth - 68, innerWidth * x)) + 'px';
      a.tag.style.bottom = footer.offsetHeight - (innerHeight > 540 ? 50 : 14) + 'px';
      const label = a.tag.querySelector('span')!;
      if (surfaces?.mode) {
        label.textContent = comparing ? 'Clean' : surfaces.mode === 'water' ? 'Water' : a.id === 1 ? 'Crimson' : 'Red-brown';
        continue;
      }
      const info = !preview ? 'Motion only' : !site ? 'Clean' : comparing ? 'Original' : 'Stage ' + site.stage + ' / 3';
      const organs = !comparing && site?.organs;
      const phase = !organs ? '' : !organs.detailed ? 'Basic' : organs.asleep ? 'Rest' : organs.loose ? 'Detached' :
        organs.touching ? 'Contact' : organs.state === 'exposed' ? 'Exposed' : organs.points ? 'Attached' : 'Compact';
      const text = (phase ? phase + (organs && organs.releases && phase !== 'Detached' ? ' · 1 release' : '') : info) + (a.wash > 0 ? ' · ' + Math.ceil(a.wash) + 's' : site?.stain === 0 && !comparing ? ' · Washed' : '');
      if (label.textContent !== text) label.textContent = text;
    }
    const focusText = view === 0.9 ? 'Show both' : 'Inspect';
    if (close.textContent !== focusText) close.textContent = focusText;
    const far = reviewContacts?.active ? view >= 9 : orbit.getDistance() >= 9;
    if (range.textContent !== (far ? 'Close view' : 'Far view')) range.textContent = far ? 'Close view' : 'Far view';
    const age = reactions.age('n1') ?? reactions.age('n2');
    const time = age === undefined ? '' : '  /  ' + Math.round(age * 1000) + ' ms';
    const marks = reviewContacts?.transfer.counts;
    const details = !marks || comparing ? '' : reviewContacts?.panelActive ?
      '  /  ' + marks.hands + ' hand · ' + marks.splashes + (reviewContacts.active === 'paint' ? ' paint' : ' glass') :
      reviewContacts?.active === 'steps' ? '  /  ' + marks.soles + ' prints' :
      reviewContacts?.active === 'tires' ? '  /  ' + marks.tracks + ' treads' :
      marks.smears ? '  /  ' + marks.smears + ' smears' : '';
    const summary = surfaces?.mode ? surfaceSummary(surfaces) : orbit.getDistance().toFixed(1) + ' m  /  ' + (comparing ? 'Original' :
      !preview ? 'Motion' : sites.some((s) => s.detailed) ? 'Detailed' : 'Basic') + time + details;
    if (summary !== readout) distance.textContent = readout = summary;
    renderer.render(scene, camera);
    status.hidden = true;
    footer.hidden = false;
    if (!fps) requestAnimationFrame(draw);
  }
  Object.defineProperty(window, '__woundReview', { get: () => ({
    frame: fps ? () => draw(performance.now(), true) : undefined, fps, carReady: stage.carReady,
    sites: preview?.sites ?? [], spills: preview?.spills, original: comparing, backend: renderer.backend.constructor.name,
    actors: actors.map(a => ({ name: a.name, age: reactions.age(a.key), dead: a.dead,
      head: a.root.getObjectByName('Bip01_Head')?.getWorldPosition(new THREE.Vector3()).toArray() })),
    strain, decay: policy.infectedWounds ? base() : undefined, region: region.value,
    transfer: reviewContacts?.transfer.counts, contact: reviewContacts?.active, pools: reviewContacts?.gore.marks.pools,
    surface: surfaces?.mode ? surfaces.state : undefined, bodies: physics.bodies(), elapsed, paused, speed,
    triangles: renderer.info.render.triangles, draws: renderer.info.render.drawCalls, geometries: renderer.info.memory.geometries,
  }) });
  const sample = params.get('surface');
  if (preview && sample && Array.from(surface.options).some(o => o.value === sample)) {
    testSurface(sample);
    const age = params.get('age');
    if (age && Number.isFinite(+age)) seek(+age);
    requestAnimationFrame(draw);
    return;
  }
  const mode = params.get('contact');
  if (mode && Array.from(contact.options).some(o => o.value === mode)) testContact(mode);
  if (params.has('inspect')) close.click();
  if (params.has('demo') && !mire && !converted) {
    find('#speed').click();
    replay();
    demoEnd = 2.74;
  }
  requestAnimationFrame(draw);
}

void review().catch((e: unknown) => {
  status.textContent = e instanceof Error ? e.message : 'Unable to load characters';
  console.error(e);
});
