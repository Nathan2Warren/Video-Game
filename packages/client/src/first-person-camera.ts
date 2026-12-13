import * as THREE from 'three/webgpu';
import { AIM_HEIGHTS, SIGHT_EYE_FORWARD, SIGHT_EYE_LIFT, cabinHead, doorGun, DRIVE_BY_EYE_LIFT, DRIVE_BY_ROOF_CLEAR, isBoat, isDestroyer, isSub, SEATED_HEAD, seatCount, traceTargets, type Ray, type Target, type VehicleSnapshot } from '@game/shared';
import { AircraftView, type AircraftPose } from './aircraft-view';
import type { CarFleet, CarPose } from './car-fleet';
import { cabinFor, styleIndexFor } from './car-styles';
import { AIRCRAFT_ROOF, aircraftSeatShown, BLACK_HAWK_CABIN_ROOF, boatRoof, boatSeat, cabinSeat, pilotSeat, type Seat, seatedScale, SeatKind } from './vehicle-seat';

/**
 * Start at the smoothed stance height so running never bobs the view. The crouch and crawl
 * clips lean forward and right. Clear the near shoulder as the player lowers their head.
 * The caller sweeps from the centre of the player to this point to stay clear of walls.
 */
export function footCameraEye(head: THREE.Vector3, height: number, yaw: number, out: THREE.Vector3): THREE.Vector3 {
  const [stand, crouch, crawl] = AIM_HEIGHTS;
  const low = 1 - THREE.MathUtils.smoothstep(height, crouch, stand);
  const prone = 1 - THREE.MathUtils.smoothstep(height, crawl, crouch);
  const forward = SIGHT_EYE_FORWARD + 0.21 * low + 0.09 * prone;
  const lift = SIGHT_EYE_LIFT + 0.1 * (low - prone);
  const right = 0.11 * low;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return out.set(head.x + c * right - s * forward, head.y + lift, head.z - s * right - c * forward);
}

type Person = Target & { health: number; down: boolean; cower?: boolean; crawl?: boolean };

function* visiblePeople(people: readonly Person[]): Iterable<Target> {
  for (const p of people) {
    if (!p.health || p.down) continue;
    if (p.cower || p.crawl) yield { ...p, stance: p.crawl ? 2 : 1 };
    else yield p;
  }
}

/** The ordinary crosshair follows the shoulder view. Project that same point from the eyes,
 * so switching views doesn't change where the game points. Keep the centre when looking at sky. */
export function firstPersonCrosshair(camera: THREE.PerspectiveCamera, ray: Ray, wall: number | undefined,
  players: readonly Person[], peds: readonly Person[], out: THREE.Vector3): THREE.Vector3 | null {
  const limit = wall ?? camera.far;
  const player = traceTargets(ray, visiblePeople(players), limit);
  const ped = traceTargets(ray, visiblePeople(peds), player?.t ?? limit);
  const t = ped?.t ?? player?.t ?? wall;
  if (t === undefined) return null;
  out.set(ray.ox + ray.dx * t, ray.oy + ray.dy * t, ray.oz + ray.dz * t).project(camera);
  return out.z < 1 && out.z >= -1 && Math.abs(out.x) < 1 && Math.abs(out.y) < 1 ? out : null;
}

interface VehicleCameraFrame {
  id: number;
  seat: number;
  carPoses: readonly CarPose[];
  boatPoses: readonly Pick<VehicleSnapshot, 'id' | 'model' | 'police' | 'x' | 'y' | 'z' | 'yaw' | 'pitch' | 'roll' | 'wrecked'>[];
  aircraftPoses: readonly AircraftPose[];
  fleets: readonly Pick<CarFleet, 'loaded' | 'style' | 'bodyMatrix'>[];
  carStyles: number;
}

const body = new THREE.Matrix4();
const attitude = new THREE.Euler();
/** Look out from the face, clear of the seatback when looking sideways. Forward is -Z. */
const FACE_FORWARD = 0.1;

/** Match the standing and straddling riders in shared car-glass.ts and the recline of the seated clip. */
function seatEye(s: Seat, roof: number, out: THREE.Vector3): void {
  out.copy(s.hip);
  if (s.kind === SeatKind.Stand) out.y += 1.62;
  else if (s.kind === SeatKind.Straddle) {
    out.y += 0.66;
    out.z -= 0.14;
  } else {
    const scale = seatedScale(s, SEATED_HEAD[1] + 0.2, roof);
    out.y += SEATED_HEAD[1] * scale;
    out.z += SEATED_HEAD[2] * scale;
  }
  out.z -= FACE_FORWARD;
  out.y = Math.min(out.y + 0.04, roof - DRIVE_BY_ROOF_CLEAR);
}

/** World eye from this frame's interpolated pose. Null leaves the existing view in charge. */
export function vehicleCameraEye(frame: VehicleCameraFrame, out: THREE.Vector3): THREE.Vector3 | null {
  const { id, seat, fleets } = frame;
  if (!id || seat < 0 || !Number.isInteger(seat)) return null;
  const car = frame.carPoses.find((c) => c.id === id);
  if (car) {
    if (car.wrecked || car.crushed || seat >= seatCount(car)) return null;
    // As in seatIn, the first fleet stands in until the requested style is ready.
    const requested = fleets[styleIndexFor(id, car.police, frame.carStyles)];
    const fleet = requested?.loaded ? requested : fleets[0];
    if (!fleet) return null;
    const cabin = cabinFor(fleet.style);
    if (cabin.belt >= cabin.roof || (seat >= 2 && !cabin.rearRow)) return null;
    const [x, y, z] = cabinHead(cabin, seat);
    out.set(x, Math.min(y + DRIVE_BY_EYE_LIFT, cabin.roof - DRIVE_BY_ROOF_CLEAR), z - FACE_FORWARD);
    return out.applyMatrix4(fleet.bodyMatrix(car, body));
  }

  const boat = frame.boatPoses.find((b) => b.id === id);
  if (boat) {
    if (boat.wrecked || !isBoat(boat) || isDestroyer(boat) || (isSub(boat) && seat !== 0) || seat >= seatCount(boat)) return null;
    seatEye(boatSeat(boat.model, boat.police, seat), boatRoof(boat.model), out);
    // The hull's trim and heel in marine.ts, without cosmetic chop. Its render matrix is still a frame old here.
    return out.applyEuler(attitude.set(-boat.pitch, boat.yaw, -boat.roll, 'YXZ')).add(boat);
  }

  const air = frame.aircraftPoses.find((a) => a.id === id);
  if (!air || air.wrecked || seat >= seatCount(air) || !aircraftSeatShown(air.model, seat) || doorGun(air, seat)) return null;
  const place = seat ? cabinSeat(air.model, seat) : pilotSeat(air.model);
  if (!place) return null;
  seatEye(place, seat ? BLACK_HAWK_CABIN_ROOF : AIRCRAFT_ROOF[air.model!] ?? Infinity, out);
  return AircraftView.modelPoint(air, out.x, out.y, out.z, out);
}
