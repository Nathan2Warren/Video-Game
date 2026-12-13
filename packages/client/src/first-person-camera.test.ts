import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { aimRay, aircraftSpec, ARMORED_TRUCK_ID_BASE, cabinHead, seatPoint, VehicleModel } from '@game/shared';
import { CarFleet } from './car-fleet';
import { cabinFor, STYLES, styleIndexFor, stylesFor } from './car-styles';
import { AIRCRAFT_ROOF, pilotSeat } from './vehicle-seat';
import { firstPersonCrosshair, footCameraEye, vehicleCameraEye } from './first-person-camera';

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

it('projects the usual crosshair from the eyes, respecting nearer scenery and returning to centre for sky', () => {
  const camera = new THREE.PerspectiveCamera(60, 1.6, 0.03, 500);
  footCameraEye(new THREE.Vector3(0, 1.5, 0), 1.5, 0, camera.position);
  camera.updateMatrixWorld();
  const ray = aimRay(0, 0, 0, 0, 0);
  const person = { id: 3, x: ray.ox, y: 0, z: -6, health: 100, down: false };
  const out = new THREE.Vector3();
  const wall = firstPersonCrosshair(camera, ray, 3, [person], [], out);
  expect(wall).toEqual(new THREE.Vector3(ray.ox, ray.oy, -3).project(camera));
  const near = wall!.x;
  const player = firstPersonCrosshair(camera, ray, 14, [person], [], out)!.x;
  expect(player).toBeLessThan(near);
  expect(player).toBeGreaterThan(firstPersonCrosshair(camera, ray, 14, [], [], out)!.x);
  expect(firstPersonCrosshair(camera, ray, undefined, [], [person], out)!.x).toEqual(player);
  expect(firstPersonCrosshair(camera, ray, undefined, [{ ...person, health: 0 }], [], out)).toBeNull();
  expect(firstPersonCrosshair(camera, ray, 0.01, [], [], out)).toBeNull();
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

  it('places the pilot beneath a tilted canopy and leaves dedicated seats and built-in pilots alone', () => {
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
    for (const seat of [0, 1, 2, 3, 8]) expect(eye(VehicleModel.BlackHawk, seat)).toBeNull();
    expect(eye(VehicleModel.BlackHawk, 4)).not.toBeNull();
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
