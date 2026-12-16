import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { Buttons, createAircraft, VehicleModel } from '@game/shared';
import { ELBOW, flightNumbers, JetControls, jetHeading, SLEEVE_END, STICK_GRIP, WRIST } from './jet-cockpit-pose';
import { cabinGeometry, gripGeometry } from './jet-cockpit-model';
import { pilotSeat } from './vehicle-seat';

const command = { seq: 1, moveX: 0, moveZ: 0, yaw: 0, buttons: 0 };
const eye = new THREE.Vector3(0, 2.82, -4.22);
const jet = (runway = true) => createAircraft(1, 0, 0, 0, VehicleModel.F35B, 0, runway);

describe('jet cockpit', () => {
  it('moves each wrist from the transform drawing its grip, with no changes to other pilots', () => {
    const controls = new JetControls();
    const v = jet();
    const original = pilotSeat(v.model)!.hands!.right.clone();
    controls.update(v, eye, 1);
    const { left, right } = controls.seat.hands;
    const start = right.clone(), idle = left.clone();
    controls.sample(v, { ...command, moveX: 1, stick: 0.33, buttons: Buttons.Rise });
    controls.update(v, eye, 1);
    expect(controls.pull).toBe(1);
    expect(right.x).toBeGreaterThan(start.x);
    expect(right.z).toBeGreaterThan(start.z);
    expect(left).toEqual(idle);
    expect(right).toEqual(controls.stick.localToWorld(STICK_GRIP.clone().add(WRIST)).add(eye));
    v.steer = 1;
    controls.sample(v, { ...command, moveX: -1, buttons: Buttons.Dive });
    controls.update(v, eye, 1);
    expect(right.x).toBeLessThan(start.x);
    expect(right.z).toBeLessThan(start.z);
    expect(left.z).toBeLessThan(idle.z - 0.1);
    expect(left).toEqual(controls.throttle.localToWorld(WRIST.clone()).add(eye));
    const elbow = STICK_GRIP.clone().add(SLEEVE_END).add(controls.rightBend);
    expect(controls.stick.localToWorld(elbow).distanceTo(ELBOW)).toBeLessThan(0.001);
    const other = SLEEVE_END.clone().add(controls.leftBend);
    expect(controls.throttle.localToWorld(other).distanceTo(ELBOW.clone().setX(-ELBOW.x))).toBeLessThan(0.001);
    const full = left.clone();
    controls.sample(v, command);
    controls.update(v, eye, 1);
    expect(left).toEqual(full);
    expect(right.distanceTo(start)).toBeLessThan(0.001);
    expect(pilotSeat(v.model)!.hands!.right).toEqual(original);
  });

  it('follows hover translation and actual power, then clears the old pilot command', () => {
    const controls = new JetControls();
    const v = jet(false);
    v.steer = 0.55;
    controls.sample(v, { ...command, moveX: -0.47, moveZ: -0.7, buttons: Buttons.Rise });
    controls.update(v, eye, 0.1);
    expect(controls.pull).toBe(-0.7);
    expect(controls.side).toBe(-0.47);
    expect(controls.thrust).toBe(0.55);
    controls.reset();
    expect(controls.stick.rotation.x).toBe(0);
    expect(controls.side).toBe(0);
  });

  it('wraps through north and holds the last heading at the vertical', () => {
    expect(jetHeading(-Math.PI / 2, 0, null)).toBe(90);
    expect(jetHeading(0.001, 0, 359)).toBe(0);
    expect(jetHeading(Math.PI, Math.PI / 2, 359)).toBe(359);
    expect(jetHeading(0, -Math.PI / 2, null)).toBeNull();
    expect(flightNumbers(420 / 3.6, 96, 1)).toEqual({ kt: 227, ft: 315, fpm: 197 });
    expect(flightNumbers(0, -0.03, 0).ft).toBe(0);
  });

  for (const low of [true, false]) it('keeps the whole interior within budget on ' + (low ? 'Low' : 'Medium'), () => {
    const parts = [cabinGeometry(low), gripGeometry(true, low), gripGeometry(false, low)];
    const tris = parts.reduce((sum, g) => sum + g.getAttribute('position').count / 3, 2);
    for (const g of parts) g.dispose();
    expect(tris).toBeLessThanOrEqual(low ? 6000 : 12000);
  });
});
