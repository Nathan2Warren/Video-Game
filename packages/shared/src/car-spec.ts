/** Cheetah: a Ferrari 296 GTB-sized footprint, from the old supercarLayout. */
export const CHEETAH = {
  halfWidth: 0.979,
  halfLength: 2.283,
  halfHeight: 0.6,
  /** Front and rear axle offsets along the chassis from the centre of mass (forward is negative). */
  axles: [-1.208, 1.312] as const,
  mass: 1450,
  /** Yaw moment of inertia, kg m². A little over a 296's, which keeps rotation weighty. */
  inertia: 2600,
  /** Centre of mass height and track width, m: they set how much load moves under braking and cornering. */
  cgHeight: 0.44,
  track: 1.66,
  driveForce: 26000,
  /** Power at the rear wheels, W (about 650 hp at the crank): what pulls once the tyres stop being the limit. */
  power: 430000,
  brakeForce: 43500,
  /**
   * 200 mph (322 km/h): far beyond the family cars. In town the avenues end long before it; the Isla Larga highway's
   * high bridge is where it's held (the owner's call, docs/PLAN.md).
   */
  maxSpeed: 89.4,
  reverseSpeed: 5.8,
  fullLock: 0.64,
  steerRate: 8.5,
  frontDrive: 0,
  dragArea: 0.42,
  /**
   * Peak lateral friction of each axle. Real road tyres give about 1.1; this is about 1.6 so the
   * city's 90° corners can be taken above a crawl. The rear is a touch grippier (wider tyres), so
   * the car settles into mild understeer at the limit instead of spinning.
   */
  gripFront: 1.58,
  gripRear: 1.75,
  /** Longitudinal friction: the most the brakes (with ABS) or the rear tyres (with traction control) can use. */
  gripLong: 1.6,
  /** Slip angle of peak grip, rad, and how much grip is left in a full slide (the tyre curve's tail). */
  peakSlip: 0.12,
  slideGrip: 0.8,
  /** Friction a locked (handbraked) rear tyre keeps, as a share of its grip. */
  lockedGrip: 0.62,
  /** A loaded tyre grips a little less per newton: lateral load transfer costs an axle grip. */
  loadSensitivity: 0.12,
  /** Share of the measured longitudinal load transfer the tyres feel (anti-dive and anti-squat geometry). */
  pitchTransfer: 0.6,
  /** Share of the lateral load transfer the front axle takes (front roll stiffness). */
  rollFront: 0.56,
  /** Body attitude per m/s² of acceleration, rad, and the springs' natural frequency (rad/s) and damping ratio. */
  pitchGain: 0.0032,
  rollGain: 0.0042,
  pitchSpring: 10.5,
  pitchDamping: 0.42,
  rollSpring: 9.4,
  rollDamping: 0.48,
  /** Seat exit offset to the driver's (left) side. */
  exitSide: 1.6,
  /** How close a player must be to get in. */
  boardRange: 2.6,
} as const;

export interface CarSpec {
  id: string;
  mass: number;
  /** Yaw moment of inertia, kg m². */
  inertia: number;
  /** Most tractive force (low gears), N, and power at the wheels, W: the pull is the lesser of the two and power over speed. */
  driveForce: number;
  power: number;
  brakeForce: number;
  maxSpeed: number;
  /** Rear drive force / available grip at breakaway. Infinity keeps traction control on. */
  spinAt: number;
  /** Special land models without a road-car setup retain the default chassis. */
  handling?: CarHandling;
  /** Drives over trees, pushing them flat (the tank): see Simulation.snapsTrees. Everything else stops at a tree. */
  snapsTrees?: boolean;
}

/** The axle offsets are relative to the centre of mass. Body mesh origins are not mass centres. */
export interface CarHandling {
  axles: readonly [number, number];
  track: number;
  cgHeight: number;
  /** Fraction of engine torque sent to the front axle. */
  frontDrive: number;
  /** Effective aerodynamic drag area (m²), tuned to the game's power and speed limits. */
  dragArea: number;
  /** Road wheel lock (rad) and steering response (1/s). */
  fullLock: number;
  steerRate: number;
  /** Peak lateral and longitudinal friction coefficients. */
  gripFront: number;
  gripRear: number;
  gripLong: number;
  /** Front share of roll stiffness. */
  rollFront: number;
  /** Body angle per m/s², spring frequency (rad/s) and damping ratio. */
  pitchGain: number;
  rollGain: number;
  pitchSpring: number;
  rollSpring: number;
  pitchDamping: number;
  rollDamping: number;
}

/** Static front load fraction is the distance to the rear axle divided by wheelbase. */
function axles(wheelbase: number, frontLoad: number): readonly [number, number] {
  return [-wheelbase * (1 - frontLoad), wheelbase * frontLoad];
}

/**
 * In client STYLES order. Wheelbase and track (m) are rounded from the fitted traffic models' wheel hubs.
 * Mass distribution, yaw inertia, tyres and springs are gameplay estimates for the body and drivetrain.
 * The Cheetah keeps its extra cornering grip and power oversteer for the city's tight corners.
 */
export const CAR_CLASSES: readonly CarSpec[] = [
  {
    id: 'cheetah', mass: CHEETAH.mass, inertia: CHEETAH.inertia, driveForce: CHEETAH.driveForce, power: CHEETAH.power,
    brakeForce: CHEETAH.brakeForce, maxSpeed: CHEETAH.maxSpeed, spinAt: 1.6, handling: CHEETAH,
  },
  {
    id: 'sedan', mass: 1500, inertia: 2650, driveForce: 6000, power: 130000, brakeForce: 16000, maxSpeed: 51, spinAt: Infinity,
    handling: {
      axles: axles(2.68, 0.6), track: 1.5, cgHeight: 0.53, dragArea: 0.68, frontDrive: 1, fullLock: 0.61, steerRate: 7.5,
      gripFront: 1.04, gripRear: 1.1, gripLong: 1.02, rollFront: 0.62,
      pitchGain: 0.0046, rollGain: 0.0065, pitchSpring: 8.7, rollSpring: 8, pitchDamping: 0.55, rollDamping: 0.58,
    },
  },
  // The wagon slot is a compact SUV with front-biased all-wheel drive.
  {
    id: 'wagon', mass: 1600, inertia: 3200, driveForce: 5600, power: 120000, brakeForce: 15500, maxSpeed: 49, spinAt: Infinity,
    handling: {
      axles: axles(2.91, 0.57), track: 1.62, cgHeight: 0.68, dragArea: 0.87, frontDrive: 0.6, fullLock: 0.59, steerRate: 6.6,
      gripFront: 0.95, gripRear: 1.04, gripLong: 0.95, rollFront: 0.61,
      pitchGain: 0.0057, rollGain: 0.0084, pitchSpring: 7.8, rollSpring: 7.3, pitchDamping: 0.52, rollDamping: 0.56,
    },
  },
  // The compact is a light two-seat sports coupé.
  {
    id: 'compact', mass: 1100, inertia: 1750, driveForce: 4600, power: 90000, brakeForce: 13000, maxSpeed: 47, spinAt: Infinity,
    handling: {
      axles: axles(2.84, 0.51), track: 1.62, cgHeight: 0.46, dragArea: 0.61, frontDrive: 0, fullLock: 0.68, steerRate: 9.6,
      gripFront: 1.17, gripRear: 1.26, gripLong: 1.13, rollFront: 0.55,
      pitchGain: 0.0036, rollGain: 0.0049, pitchSpring: 10.2, rollSpring: 9.8, pitchDamping: 0.58, rollDamping: 0.6,
    },
  },
  {
    id: 'pickup', mass: 1900, inertia: 4600, driveForce: 7500, power: 150000, brakeForce: 16900, maxSpeed: 45, spinAt: Infinity,
    handling: {
      axles: axles(3.26, 0.56), track: 1.59, cgHeight: 0.75, dragArea: 1.16, frontDrive: 0, fullLock: 0.57, steerRate: 5.8,
      gripFront: 0.9, gripRear: 1, gripLong: 0.88, rollFront: 0.6,
      pitchGain: 0.0064, rollGain: 0.0097, pitchSpring: 7.4, rollSpring: 6.9, pitchDamping: 0.48, rollDamping: 0.52,
    },
  },
  {
    id: 'taxi', mass: 1550, inertia: 3000, driveForce: 6200, power: 130000, brakeForce: 15100, maxSpeed: 49, spinAt: Infinity,
    handling: {
      axles: axles(2.5, 0.55), track: 1.4, cgHeight: 0.57, dragArea: 0.81, frontDrive: 0, fullLock: 0.59, steerRate: 6.8,
      gripFront: 0.98, gripRear: 1.08, gripLong: 0.96, rollFront: 0.59,
      pitchGain: 0.0055, rollGain: 0.0076, pitchSpring: 7.7, rollSpring: 7.1, pitchDamping: 0.46, rollDamping: 0.5,
    },
  },
];
export const TRAFFIC_SHARES: readonly number[] = [1, 4, 3, 3, 2, 1];

/** The patrol package adds weight over the rear axle, firmer springs, better tyres and quicker steering. */
export const POLICE_CAR: CarSpec = {
  id: 'police', mass: 1700, inertia: 3150, driveForce: 17000, power: 330000, brakeForce: 20500, maxSpeed: 65, spinAt: Infinity,
  handling: {
    axles: axles(2.46, 0.51), track: 1.38, cgHeight: 0.54, dragArea: 0.85, frontDrive: 0, fullLock: 0.62, steerRate: 8.2,
    gripFront: 1.18, gripRear: 1.32, gripLong: 1.2, rollFront: 0.59,
    pitchGain: 0.0041, rollGain: 0.0056, pitchSpring: 9.5, rollSpring: 9.1, pitchDamping: 0.58, rollDamping: 0.6,
  },
};

/** Loaded cash van. The pickup class still selects the cab and the damage model. */
export const ARMORED_TRUCK_SPEC: CarSpec = {
  id: 'armored-truck', mass: 4900, inertia: 15700, driveForce: 14600, power: 180000, brakeForce: 39000, maxSpeed: 36, spinAt: Infinity,
  handling: {
    axles: axles(3.8, 0.44), track: 1.87, cgHeight: 0.93, dragArea: 2, frontDrive: 0, fullLock: 0.57, steerRate: 5,
    gripFront: 0.83, gripRear: 0.92, gripLong: 0.8, rollFront: 0.5,
    pitchGain: 0.0068, rollGain: 0.011, pitchSpring: 6.9, rollSpring: 6.5, pitchDamping: 0.6, rollDamping: 0.62,
  },
};
