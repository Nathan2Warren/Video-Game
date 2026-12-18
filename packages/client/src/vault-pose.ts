import { TICK_HZ, VAULT_CROUCH_TICKS, VAULT_FLIGHT_TICKS, type InfectedRole } from '@game/shared';
import type { Locomotion } from './locomotion';

/** Only the pose is local. The interpolated snapshot already carries the Vault's full arc. */
export class VaultPose {
  private landing = -Infinity;

  sample(role: InfectedRole, tick: number): Locomotion['jumpPose'] {
    if (role.action === 'windup') {
      this.landing = -Infinity;
      // The first frame of jumpStart is already coiled, unlike the long civilian crouch.
      const elapsed = tick + VAULT_CROUCH_TICKS - role.until;
      return { clip: 'start', time: 0, weight: Math.min(1, Math.max(0, elapsed / (VAULT_CROUCH_TICKS * 0.6))) };
    }
    if (role.action === 'leap') this.landing = role.until;
    // Roles can arrive a few ticks ahead of the buffered position. Finish the leap
    // before taking the pin pose, but drop the pose immediately on a blocked jump.
    if (role.action === 'idle' && this.landing - tick > 0.15 * TICK_HZ) this.landing = -Infinity;
    if (tick < this.landing) {
      const progress = Math.max(0, 1 - (this.landing - tick) / VAULT_FLIGHT_TICKS);
      // The first 0.9 s push off, tuck both knees, then reach a foot down.
      return { clip: 'start', time: 0.9 * progress, weight: 1 };
    }
    const elapsed = (tick - this.landing) / TICK_HZ;
    if (role.action === 'pin' && tick < role.until) {
      return { clip: 'land', time: Math.min(0.2, elapsed), weight: Math.min(1, (role.until - tick) / (0.2 * TICK_HZ)) };
    }
    if (elapsed < 0.3) return { clip: 'land', time: elapsed, weight: 1 - elapsed / 0.3 };
    return undefined;
  }
}
