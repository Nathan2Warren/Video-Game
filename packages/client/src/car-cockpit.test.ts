import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { ARMORED_TRUCK_ID_BASE, CHEETAH, carClassIndex } from '@game/shared';
import { CarFleet } from './car-fleet';
import { vehicleCameraEye } from './first-person-camera';
import { cockpitCar, cockpitStyle, wheelTurn } from './car-cockpit';
import { Instruments } from './car-display';
import { cabinFor, CHEETAH_STYLE, POLICE_STYLE, STYLES, driverFit, styleFor, stylesFor } from './car-styles';
import { SteeringGrip } from './car-grip';
import { loadGlb } from './test/glb';
import { carSeat, seatAvatar } from './vehicle-seat';
import { RIM_RADIUS } from './car-fittings';
import { supercarModel } from './supercar-model';
import { roadCarModel } from './road-car-model';
import { engineVoiceFor, topSpeedFor, VOICES } from './audio/car-voices';

const pose = { id: 1, x: 0, y: 0, z: 0, yaw: 0, wrecked: false };

const cars = [...STYLES, POLICE_STYLE].map((style, i) => {
  const police = style === POLICE_STYLE;
  const id = police ? 112 : Array.from({ length: 200 }, (_, n) => n + 1).find(n => carClassIndex(n) === i)!;
  return { style, car: { ...pose, id, police } };
});

describe('First-person cars', () => {
  it('excludes the locked heist truck, wrecks, crushed cars and vehicles outside the fleet', () => {
    const truck = { ...pose, id: ARMORED_TRUCK_ID_BASE };
    expect(cockpitCar(truck.id, [truck])).toBeUndefined();
    expect(cockpitCar(2, [pose])).toBeUndefined();
    for (const change of [{ crushed: true }, { wrecked: true }]) {
      expect(cockpitCar(1, [{ ...pose, ...change }])).toBeUndefined();
    }
  });

  it.each(cars)('selects the $style.id instruments and gearing even with audio off', ({ car, style }) => {
    expect(cockpitCar(car.id, [car])).toBe(car);
    expect(cockpitStyle(car)).toBe(style);
    const top = topSpeedFor(car);
    const voice = engineVoiceFor(car);
    const dash = new Instruments(top, voice);
    const read = () => dash.read(top, 1, 70, 'mph', 'BAY FM', 'track', 0.05);
    for (let i = 0; i < 8; i++) read();
    expect(read().gear).toBe(String(VOICES[voice].gears));
  });

  it.each(cars)('uses the equipped body and restores the hands after steering the $style.id, including a wardrobe change', async ({ style }) => {
    const modelParts = style === CHEETAH_STYLE ? supercarModel() : roadCarModel(style, style);
    const avatar = new THREE.Group();
    const car = new THREE.Group();
    car.rotation.set(0.08, -1.1, 0.12);
    car.position.set(3, 1, -4);
    const wheel = new THREE.Group();
    wheel.position.copy(modelParts.hub);
    car.add(wheel);
    const grip = new SteeringGrip(wheel);
    const clips = (await loadGlb('animations/rocketbox/female-seat.glb')).animations;
    const drive = THREE.AnimationClip.findByName(clips, 'drive')!;
    for (const body of [1, 9]) {
      const model = (await loadGlb(`models/characters/civilian-${body}.glb`)).scene;
      avatar.clear().add(model);
      avatar.userData.body = model;
      const mixer = new THREE.AnimationMixer(model);
      mixer.clipAction(drive).play();
      for (const steer of [0, -1, 1, 0]) {
        mixer.update(0.2);
        wheel.rotation.set(modelParts.tilt, 0, wheelTurn(steer));
        car.updateMatrixWorld(true);
        const seat = carSeat(driverFit(style));
        grip.fit(seat);
        seatAvatar(avatar, seat, car.matrixWorld, steer, style.cabin.roof);
        const left = model.getObjectByName('Bip01_L_Hand')!;
        const right = model.getObjectByName('Bip01_R_Hand')!;
        const joint = model.getObjectByName('Bip01_R_Finger21')!;
        const saved = [left, right, joint].map(b => b.quaternion.clone());
        grip.hold(avatar);
        for (const [hand, side] of [[left, -1], [right, 1]] as const) {
          const across = new THREE.Vector3(1, 0, 0).applyQuaternion(hand.getWorldQuaternion(new THREE.Quaternion()));
          const local = across.transformDirection(wheel.matrixWorld.clone().invert());
          expect(local.z).toBeLessThan(-0.8);
          expect(local.x * side).toBeGreaterThan(0.35);
          const wrist = side < 0 ? seat.hands!.left : seat.hands!.right;
          const actual = hand.getWorldPosition(new THREE.Vector3()).applyMatrix4(car.matrixWorld.clone().invert());
          expect.soft(actual.distanceTo(wrist), style.id + ' body ' + body + ', steer ' + steer + ', side ' + side).toBeLessThan(0.015);
          const target = wrist.clone().sub(modelParts.hub).applyQuaternion(wheel.quaternion.clone().invert());
          expect(Math.hypot(target.x, target.y)).toBeCloseTo(RIM_RADIUS, 1);
          expect(target.x * side).toBeGreaterThan(0.14);
        }
        expect(joint.quaternion.equals(saved[2]!)).toBe(false);
        grip.restore();
        [left, right, joint].forEach((b, i) => expect(b.quaternion.equals(saved[i]!)).toBe(true));
      }
    }
    for (const g of [modelParts.dash, modelParts.screens, modelParts.wheel]) g.dispose();
  });

  const layouts = cars.flatMap(({ car, style }) => {
    const fallback = styleFor(car.id, car.police, 2);
    return (fallback === style ? [STYLES.length] : [STYLES.length, 2]).map(count => ({ car, style, count, shell: styleFor(car.id, car.police, count) }));
  });
  it.each(layouts)('keeps $style.id readable inside the $shell.id body', ({ car, style, shell, count }) => {
    const material = new THREE.MeshBasicMaterial();
    const base = new CarFleet(1, material);
    const fleets = stylesFor(count).map(s => ({ style: s, loaded: true, bodyMatrix: base.bodyMatrix.bind(base) }));
    const frame = { id: car.id, seat: 0, carPoses: [car], aircraftPoses: [], boatPoses: [], carStyles: count, fleets };
    const eye = vehicleCameraEye(frame, new THREE.Vector3())!;
    const aim = vehicleCameraEye({ ...frame, aimingOut: true }, new THREE.Vector3())!;
    expect(eye.y).toBeGreaterThan(cabinFor(shell).belt);
    if (shell.id === 'pickup') expect(aim.y).toBeGreaterThan(eye.y);
    else expect(eye).toEqual(aim);
    const model = style === CHEETAH_STYLE ? supercarModel() : roadCarModel(style, shell);
    const dash = new THREE.Mesh(model.dash, material);
    const wheel = new THREE.Mesh(model.wheel, material);
    wheel.position.copy(model.hub);
    wheel.rotation.x = model.tilt;
    wheel.updateMatrixWorld();
    const screen = new THREE.Mesh(model.screens, material);
    const vertices = screen.geometry.getAttribute('position');
    const point = (i: number) => new THREE.Vector3().fromBufferAttribute(vertices, i);
    const service = style.id === 'taxi' || style.id === 'police';
    expect(vertices.count).toBe(service ? 12 : 8);
    // Each screen uses a distinct band in one canvas. Stay inside texel centers to avoid edge bleed.
    const uv = model.screens.getAttribute('uv');
    for (let i = 4; i < uv.count; i += 4) expect(uv.getY(i)).toBeLessThan(uv.getY(i - 1));
    const targets: [number, number, number][] = [[0, 0.5, 0.55], [0, 0.19, 0.55], [0, 0.81, 0.55], [4, 0.6, 0.45], [4, 0.6, 0.75]];
    if (style.id === 'compact' || style.id === 'pickup') targets.push([0, 0.27, 0.16], [0, 0.73, 0.16]);
    if (service) targets.push([8, 0.5, 0.5]);
    for (const [start, u, v] of targets) {
      const at = point(start).lerp(point(start + 1), u).addScaledVector(point(start + 2).sub(point(start)), v);
      const ray = new THREE.Raycaster(eye, at.sub(eye).normalize());
      expect(ray.intersectObjects([dash, wheel, screen])[0]?.object === screen, 'panel ' + start + ' at ' + u + ', ' + v).toBe(true);
    }
    let triangles = 0;
    for (const g of [model.dash, model.screens, model.wheel]) {
      g.computeBoundingSphere();
      expect(Number.isFinite(g.boundingSphere!.radius)).toBe(true);
      triangles += (g.index?.count ?? g.getAttribute('position').count) / 3;
      g.dispose();
    }
    expect(triangles).toBeLessThan(12000);
    material.dispose();
    base.dispose();
  });

  it('tracks the engine, units and station, including silent driving and a nearly empty tank', () => {
    const dash = new Instruments(CHEETAH.maxSpeed, 'supercar');
    const idle = dash.read(0, 0, 100, 'mph', '', 'old', 0.02);
    expect(idle).toMatchObject({ speed: 0, gear: '1', fuel: 100, title: '' });
    const cruising = dash.read(20, 0, 65.6, 'mph', 'BAY FM', 'a-track', 0.02, { gear: 3, rpm: 0.6 });
    expect(cruising).toMatchObject({ speed: 45, gear: '3', fuel: 65, title: 'A TRACK' });
    expect(cruising.revs).toBeGreaterThan(idle.revs);
    const muted = dash.read(20, 1, 0.1, 'kmh', 'BAY FM', '', 0.02);
    expect(muted).toMatchObject({ speed: 72, unit: 'kmh', fuel: 1 });
    expect(muted.revs).toBeGreaterThan(idle.revs);
    expect(dash.read(-5, -1, 0, 'kmh', '', '', 0.02)).toMatchObject({ speed: 18, gear: 'R', fuel: 0 });
  });
});
