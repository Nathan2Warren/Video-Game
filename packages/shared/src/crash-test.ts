import { RUNWAY } from './world/military';

/**
 * The crash-test place link (`?at=car-hit`): a mark on the military island's runway, east of its centre line and away
 * from the jet lined up at its south end. Whoever arrives by the link and stands on it has a driverless car sent down
 * the runway at them every so often (server/src/crash-test.ts), to see a car hit (knock-throw.ts) from the victim's
 * side without a second player at the wheel. The runway, not a street: traffic stops for someone standing in the road
 * and queues in front of them, so a street's car would ram them into the queue. They face across the runway, so the
 * camera sees the car arrive from the side and the throw go across the picture.
 */
export const CRASH_TEST_PLACE = 'car-hit';
export const CRASH_TEST = { x: RUNWAY.east - 7, z: (RUNWAY.north + RUNWAY.south) / 2, yaw: Math.PI / 2 } as const;
