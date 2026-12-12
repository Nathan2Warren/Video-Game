import { miamiToWorld } from './frame';

// Estimated shore ties in packet-local metres. The first runs west into the clear water north
// of Miami Beach Marina's slips. The second runs east into Miamarina's central fairway.
export const MIAMI_FERRY_SITES = {
  beach: miamiToWorld(-987, 65),
  bayside: miamiToWorld(-5452, -364),
};
