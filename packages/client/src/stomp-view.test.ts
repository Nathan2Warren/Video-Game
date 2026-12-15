import { describe, expect, it } from 'vitest';
import { STOMP_IMPACT_TICKS, TICK_DT } from '@game/shared';
import { BEATS, StompDirector, STOMP_CONTACT, STOMP_SECONDS, bootGoal, gripWeight, poseWeight, shotWeight, stompBody, stompShot } from './stomp-view';

describe('stomp timeline', () => {
  it('lands the boot just before the server kills the dog, inside the whole finisher', () => {
    expect(STOMP_CONTACT).toBeLessThan(STOMP_IMPACT_TICKS * TICK_DT);
    expect(STOMP_CONTACT).toBeGreaterThan(STOMP_IMPACT_TICKS * TICK_DT - 0.1);
    expect(STOMP_SECONDS).toBeGreaterThan(BEATS.release);
  });

  it('eases the pose and the camera cut in at the start and out at the end, and has neither outside the stomp', () => {
    for (const weight of [poseWeight, shotWeight]) {
      expect(weight(-0.1)).toBe(0);
      expect(weight(0)).toBe(0);
      expect(weight(0.5)).toBe(1);
      expect(weight(STOMP_SECONDS)).toBe(0);
      expect(weight(STOMP_SECONDS + 1)).toBe(0);
    }
  });

  it('grips the dog only before the boot goes up', () => {
    expect(gripWeight(0)).toBe(0);
    expect(gripWeight(0.34)).toBeGreaterThan(0.95);
    expect(gripWeight(BEATS.lift + 0.1)).toBeGreaterThan(0);
    expect(gripWeight(BEATS.poise)).toBe(0);
  });

  it('lifts the boot over the head, drives it down onto it, and takes it back', () => {
    const rest = bootGoal(0);
    const raised = bootGoal(BEATS.poise + 0.02);
    const landed = bootGoal(STOMP_CONTACT);
    expect(raised.up).toBeGreaterThan(rest.up + 0.5);
    expect(landed.up).toBeLessThan(raised.up - 0.4);
    expect(bootGoal(BEATS.slam).up).toBeCloseTo(raised.up);
    expect(bootGoal(STOMP_CONTACT + 0.06)).toEqual(landed);
    expect(bootGoal(BEATS.settle).fwd).toBeCloseTo(landed.fwd);
    expect(bootGoal((BEATS.release + BEATS.plant) / 2).up).toBeGreaterThan(bootGoal(BEATS.release).up + 0.1);
    const back = bootGoal(STOMP_SECONDS);
    expect(back.up).toBeCloseTo(rest.up, 3);
    expect(back.fwd).toBeCloseTo(rest.fwd, 3);
    // The drop is quick: most of it in the last third of the slam.
    const third = (STOMP_CONTACT - BEATS.slam) * 0.67 + BEATS.slam;
    expect(bootGoal(third).up - landed.up).toBeLessThan((raised.up - landed.up) * 0.6);
  });

  it('takes the weight on the left, then drives the shoulders through after contact', () => {
    expect(stompBody(0).lean).toBe(0);
    expect(stompBody(BEATS.brace).lean).toBeGreaterThan(1);
    const top = stompBody(BEATS.poise);
    expect(top.lean).toBeLessThan(0.1);
    expect(top.right).toBeLessThan(-0.05);
    expect(stompBody(STOMP_CONTACT).drop).toBeGreaterThan(top.drop + 0.1);
    expect(stompBody(BEATS.settle).lean).toBeGreaterThan(stompBody(STOMP_CONTACT).lean);
    expect(stompBody(STOMP_SECONDS)).toEqual(stompBody(0));
  });

  it('keeps the rise wide, tracks low for contact and settles after one kick', () => {
    const wide = stompShot(BEATS.poise);
    const close = stompShot(STOMP_CONTACT);
    expect(wide.eye[0]).toBeGreaterThan(close.eye[0] + 0.4);
    expect(wide.look[1]).toBeGreaterThan(0.8);
    expect(close.eye[1]).toBeLessThan(0.6);
    const dip = stompShot(STOMP_CONTACT + 0.04);
    const settled = stompShot(BEATS.settle);
    expect(dip.look[1]).toBeLessThan(close.look[1] - 0.06);
    expect(settled.look[1]).toBeCloseTo(close.look[1], 1);
  });
});

describe('stomp director', () => {
  it('runs a stomp from the start event, reports the landing once, and drops it at the end', () => {
    const d = new StompDirector();
    d.start(3, 0xe881);
    expect(d.has(3)).toBe(true);
    expect(d.dogOf(3)).toBe(0xe881);
    expect(d.timeOf(3)).toBe(0);
    let landed = 0;
    for (let t = 0; t < STOMP_CONTACT + 0.1; t += 1 / 30) {
      d.update(1 / 30);
      landed += d.takeLanded().length;
    }
    expect(landed).toBe(1);
    expect(d.has(3)).toBe(true);
    d.update(STOMP_SECONDS);
    expect(d.has(3)).toBe(false);
    expect(d.timeOf(3)).toBeNull();
    expect(d.size).toBe(0);
  });

  it('forgets a stomper who leaves and everything when cleared', () => {
    const d = new StompDirector();
    d.start(1, 0xe880);
    d.start(2, 0xe881);
    d.remove(1);
    expect([...d.players]).toEqual([2]);
    d.clear();
    expect(d.size).toBe(0);
  });
});
