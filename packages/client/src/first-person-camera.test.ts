import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { aircraftSpec, AIM_HEIGHTS, ARMORED_TRUCK_ID_BASE, cabinHead, footViewRay, seatPoint, VehicleModel } from '@game/shared';
import { AircraftView } from './aircraft-view';
import { CarFleet } from './car-fleet';
import { cabinFor, STYLES, styleIndexFor, stylesFor } from './car-styles';
import { AIRCRAFT_ROOF, pilotSeat } from './vehicle-seat';
import { footCameraEye, vehicleCameraEye } from './first-person-camera';

const pose = { x: -17, y: 4, z: 33, yaw: 1.2, pitch: 0.12, roll: -0.21, wrecked: false };
const carStyles = STYLES.length;
const fleet = new CarFleet(1, new THREE.MeshBasicMaterial());
const fleets = stylesFor(carStyles).map((style) => ({ style, loaded: true, bodyMatrix: fleet.bodyMatrix.bind(fleet) }));
const empty = { seat: 0, carStyles, fleets, carPoses: [], boatPoses: [], aircraftPoses: [] };
const inverse = new THREE.Euler(-pose.pitch, pose.yaw, -pose.roll, 'YXZ');
const unturn = new THREE.Quaternion().setFromEuler(inverse).invert();

it('keeps the eyes clear of the shoulder at each stance and follows the view heading', () => {
  const eye = new THREE.Vector3();
  const head = new THREE.Vector3(2, 0, 3);
  for (const [height, eyeY, forward] of [[1.5, 1.58, 0.1], [0.9, 1.08, 0.31], [0.35, 0.43, 0.4]] as const) {
    head.y = height;
    footCameraEye(head, height, 0, eye);
    expect(eye.y).toBeCloseTo(eyeY);
    expect(eye.z).toBeCloseTo(3 - forward);
    const right = eye.x - head.x;
    footCameraEye(head, height, Math.PI / 2, eye);
    expect(eye.x).toBeCloseTo(2 - forward);
    expect(eye.z).toBeCloseTo(3 - right);
  }
});

it('keeps the game view line at screen centre across stances, orientations and distances', () => {
  const camera = new THREE.PerspectiveCamera(60, 1.6, 0.03, 500);
  for (const [stance, height] of AIM_HEIGHTS.entries()) {
    const player = { x: 7, y: 2, z: -3, stance };
    for (const [yaw, pitch] of [[0, 0], [0.7, -0.9], [-1.4, 0.25]] as const) {
      const head = new THREE.Vector3(player.x, player.y + height, player.z);
      footCameraEye(head, height, yaw, camera.position);
      camera.rotation.set(pitch, yaw, 0, 'YXZ');
      camera.updateMatrixWorld();
      const r = footViewRay(player, { yaw, pitch, firstPerson: true }, false);
      for (const d of [1, 8, 100]) {
        const screen = new THREE.Vector3(r.ox + d * r.dx, r.oy + d * r.dy, r.oz + d * r.dz).project(camera);
        expect(screen.x).toBeCloseTo(0, 8);
        expect(screen.y).toBeCloseTo(0, 8);
      }
    }
  }
});

describe('first-person vehicle camera', () => {
  it('rides the rendered fleet, including a fallback model, road tilt, suspension and rear seats', () => {
    const id = Array.from({ length: 500 }, (_, i) => i + 1).find((i) => styleIndexFor(i) === 1)!;
    const car = { id, ...pose, tilt: { pitch: 0.18, roll: 0.09 } };
    const frame = { ...empty, id, carPoses: [car] };
    const local = fleet.bodyMatrix(car, new THREE.Matrix4()).invert();
    const out = new THREE.Vector3();
    for (const seat of [0, 1, 2, 3]) {
      expect(vehicleCameraEye({ ...frame, seat }, out)).toBe(out);
      out.applyMatrix4(local);
      const cabin = cabinFor(fleets[1]!.style);
      const [x, , z] = cabinHead(cabin, seat);
      expect(out.x).toBeCloseTo(x);
      expect(out.z).toBeCloseTo(z - 0.1);
      expect(out.y).toBeGreaterThan(cabin.belt);
      expect(out.y).toBeLessThan(cabin.roof);
    }
    const loading = { ...frame, fleets: fleets.map((f) => ({ ...f, loaded: false })) };
    const fallback = vehicleCameraEye(loading, out)!.applyMatrix4(local);
    expect(fallback.x).toBeCloseTo(cabinFor(fleets[0]!.style).seat[0]);
    expect(vehicleCameraEye({ ...loading, seat: 2 }, out)).toBeNull();
  });

  it('uses the interpolated hull frame and distinguishes seated, straddling and standing passengers', () => {
    const id = 9;
    for (const model of [VehicleModel.Speedboat, VehicleModel.JetSki, VehicleModel.Rib]) {
      const boat = { id, ...pose, model, police: false };
      const eye = vehicleCameraEye({ ...empty, id, seat: 1, boatPoses: [boat] }, new THREE.Vector3())!;
      const { at, kind } = seatPoint(boat, 1);
      const offset = eye.sub(boat).applyQuaternion(unturn).sub(new THREE.Vector3(...at));
      expect(offset.x).toBeCloseTo(0);
      expect(offset.y).toBeCloseTo(kind === 'stand' ? 1.66 : kind === 'straddle' ? 0.7 : 0.68);
      if (kind === 'straddle') expect(offset.z).toBeLessThan(0);
    }
  });

  it('places the pilot beneath a tilted canopy and keeps both door guns on their dedicated cameras', () => {
    const id = 12;
    const eye = (model: number, seat: number) => vehicleCameraEye({
      ...empty, id, seat, aircraftPoses: [{ id, model, ...pose, steer: 0, shift: 0, siren: false, health: 250 }],
    }, new THREE.Vector3());
    for (const model of [VehicleModel.F35B, VehicleModel.Apache]) {
      const centre = aircraftSpec({ model }).centre;
      const local = eye(model, 0)!.sub(pose);
      local.y -= centre;
      local.applyQuaternion(unturn);
      local.y += centre;
      const pilot = pilotSeat(model)!;
      expect(local.z).toBeCloseTo(pilot.hip.z + 0.1);
      expect(local.y).toBeGreaterThan(pilot.hip.y + 0.5);
      expect(local.y).toBeLessThan(AIRCRAFT_ROOF[model]!);
    }
    for (const seat of [1, 2, 8]) expect(eye(VehicleModel.BlackHawk, seat)).toBeNull();
    expect(eye(VehicleModel.BlackHawk, 4)).not.toBeNull();
  });

  it('anchors both Black Hawk eyes and the raised Apache eye in the drawn airframe', () => {
    const view = new AircraftView(null, new THREE.MeshBasicMaterial());
    for (const [id, model, seat] of [[11, VehicleModel.BlackHawk, 0], [12, VehicleModel.BlackHawk, 3], [13, VehicleModel.Apache, 0]] as const) {
      const hip = model === VehicleModel.BlackHawk ? new THREE.Vector3(...seatPoint({ id, model, police: false }, seat).at) : pilotSeat(model)!.hip;
      const expected = hip.clone().add(new THREE.Vector3(0, 0.68, 0.1));
      for (const [y, pitch, roll] of [[0, 0, 0], [12, 0.24, -0.4], [1, -0.15, 0.2]] as const) {
        const air = { ...pose, id, model, y, pitch, roll, steer: 1, shift: 0, siren: false, health: 250 };
        view.update([air], 1 / 60);
        const eye = vehicleCameraEye({ ...empty, seat, id, aircraftPoses: [air] }, new THREE.Vector3())!;
        const local = eye.applyMatrix4(view.matrixOf(id, new THREE.Matrix4())!.invert());
        expect(local.distanceTo(expected)).toBeLessThan(1e-6);
        expect(vehicleCameraEye({ ...empty, seat, id, aircraftPoses: [{ ...air, wrecked: true }] }, eye)).toBeNull();
      }
    }
    view.dispose();
  });

  it('keeps the cockpit eye fixed in the drawn jet from runway rotation through a steep climb', () => {
    const view = new AircraftView(null, new THREE.MeshBasicMaterial());
    const id = 12;
    const eyes = [0, -0.15, -0.5].map((pitch) => {
      const jet = { ...pose, id, pitch, model: VehicleModel.F35B, steer: 1, shift: 0, siren: false, health: 250 };
      view.update([jet], 1 / 60);
      const eye = vehicleCameraEye({ ...empty, id, aircraftPoses: [jet] }, new THREE.Vector3())!;
      return eye.applyMatrix4(view.matrixOf(id, new THREE.Matrix4())!.invert());
    });
    view.dispose();
    for (const eye of eyes) expect(eye.distanceTo(eyes[0]!)).toBeLessThan(1e-6);
  });

  it('falls back for missing, wrecked, closed and special vehicles without moving the output', () => {
    const out = new THREE.Vector3(1, 2, 3);
    const id = ARMORED_TRUCK_ID_BASE;
    expect(vehicleCameraEye({ ...empty, id }, out)).toBeNull();
    expect(vehicleCameraEye({ ...empty, id, carPoses: [{ id, ...pose }] }, out)).toBeNull();
    expect(vehicleCameraEye({ ...empty, id: 1, carPoses: [{ id: 1, ...pose, wrecked: true }] }, out)).toBeNull();
    const ship = { id, ...pose, model: VehicleModel.Destroyer, police: false };
    expect(vehicleCameraEye({ ...empty, id, boatPoses: [ship] }, out)).toBeNull();
    expect(out.toArray()).toEqual([1, 2, 3]);
  });
});
