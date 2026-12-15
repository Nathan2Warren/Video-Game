/** Reserved select value (255 on the wire). Resolve against the last accepted equip, even between snapshots. */
export const SELECT_PREVIOUS = 254;
/** Survival tosses use an unused range of the existing select byte. Include the expected
 * weapon so a delayed input can never toss a different primary after a switch. */
export const SELECT_TOSS_BASE = 128;

/** One fixed-rate input sample from a client. */
export interface InputCommand {
  /** Increments by one per sample; wraps at 2^32. */
  seq: number;
  /** Strafe, -1..1 (right is +). Quantised to 1/127 on the wire. */
  moveX: number;
  /** Forward/back, -1..1 (back is +). Quantised to 1/127 on the wire. */
  moveZ: number;
  /** Camera yaw, radians. Quantised to 2π/65536 on the wire. */
  yaw: number;
  /** Camera pitch, radians (up is +), for aiming. Quantised to 1/10000 rad. Defaults to 0. */
  pitch?: number;
  /** The player's first-person camera preference, independent of movement and other controls. */
  firstPerson?: boolean;
  /** The server tick this client was drawing other players at, for lag-compensated hits. Defaults to 0 (no rewind). */
  view?: number;
  buttons: number;
  /**
   * The jet's control stick, -1 (push, nose down) .. 1 (pull, nose up): the mouse's vertical movement while flying on
   * the wings (the camera's pitch then follows the jet instead). Quantised to 1/127. Defaults to 0.
   */
  stick?: number;
  /** Edge event: an index into WEAPONS, SELECT_PREVIOUS to swap or SELECT_TOSS_BASE + weapon to toss. */
  select?: number;
}

export function idleInput(seq: number, yaw = 0): InputCommand {
  return { seq, moveX: 0, moveZ: 0, yaw, buttons: 0 };
}
