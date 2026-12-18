import { CRASH_TEST, CRASH_TEST_PLACE } from '../crash-test';
import { FERRY_DOCKS } from './ferries';
import { inBay } from '../water';
import { PLACE_TEXT } from '../net/session-codec';
import { yawTowards } from '../heli';
import type { BlockLayout } from './block';
import { BASE_SPAWN } from './military';
import { mapPois } from './map';
import { fromFirstMiamiFrame, miamiToWorld as mi } from './miami/frame';
import { MIAMI_SPOTS } from './miami/map-points';
import { MIAMI_SPAWNS, MIAMI_START_LOOK } from './miami/spawns';
import { MIAMI_TEST_LOOK, MIAMI_TEST_SPOT } from './miami/test-block';
import { AIRBOAT_BERTHS } from './city';
import { GLADE_DOCK } from './glades';
import { boardwalkLegs, BOARDWALK_SPANS, STATION } from './glades-station';
import { CAMP_SHACK } from './glades-camp';
import { MANGROVE_OVERLOOK } from './mangrove-key';
import { HUMPBACK_ROUTE } from '../whales';
import { STRIP_BOARDWALK } from './strip-works';
import { AIRLINER_SPOT } from './airport';
import { AIRLINE_HANGAR, AIRPORT_HANGARS } from './airport-hangars';
import { AIRPORT_TOWER } from './airport-tower';
import { TERMINAL, TERMINAL_ENTRANCE_Z } from './airport-terminal';
import { AIRPORT_APRON_Z, AIRPORT_UNDERPASS_EAST } from './isla-larga';
import { PILAR_MIDDLE, PILAR_ST_SOUTH } from './cayo-pilar';
import { PROTEST_CENTRE } from './ephue-protest';
import { FORT_CENTRE, FORT_ROAD_END_Z } from './fort-boomer';
import { FORT_GUNS, fortGunStand } from './fort-guns';
import { TUNNEL_SHORE_END, TUNNEL_SHORE_Z } from './mudshark-tunnel';
import { AIRPORT_BUSES } from './airport-car-park';
import { AIRPORT_BAGGAGE_TRUCKS } from './airport-ground-vehicles';
import { ATLANTIC_AVE_X, STRIP_STREETS, STRIP_X } from './the-strip';

/**
 * Place links (`?at=<place>`): a URL that quick-joins free roam and starts a fresh character at a named place, facing
 * what's worth seeing there, so every report of a new feature can carry a link that drops the reader right at it.
 * `?at=x,z` and `?at=x,z,yaw` start at any spot instead. The server resolves and checks every one (game-server.ts
 * `place`, room.ts `startAt`); the client only reads the yaw back to point its camera, and lists the places for
 * `?at=list`. Pure data and pure functions.
 *
 * A place is either a showcase spot (its own x/z) or a map pin (map.ts mapPois) stood `from` metres off, so it
 * follows the world when the pin moves. Either way the player faces `look` (default: the pin itself).
 * A place with a road beside it can also get a parked supercar: add its id to SUPERCAR_SPOT_PLACES (supercar-spots.ts).
 */
export interface PlaceSpec {
  id: string;
  name: string;
  /** A map pin's id (mapPois): the place is that pin, offset by `from`. */
  poi?: string;
  /** Offset from the pin (m). */
  from?: readonly [number, number];
  /** A showcase spot's own position. */
  x?: number;
  z?: number;
  /** What the player faces (default: the pin, for a pin's place). */
  look?: { readonly x: number; readonly z: number };
  /** A fixed heading instead of `look` (radians, the player's yaw). */
  yaw?: number;
  /** Initial camera elevation in radians for a fresh place link. */
  pitch?: number;
  /** Starts swimming at the surface: a dive spot or open water. */
  sea?: boolean;
}

/** Where a place link starts a player: on foot at (x, z) facing `yaw` (swimming when `sea`). */
export interface PlaceStart {
  x: number;
  z: number;
  yaw: number;
  pitch?: number;
  sea: boolean;
  /** The place's id, or '' for coordinates. */
  id: string;
}


const leg = boardwalkLegs()[BOARDWALK_SPANS[0]!.leg]!;
const span = BOARDWALK_SPANS[0]!.along;

/** Every place a link can name, in the order `?at=list` shows them. */
export const PLACES: readonly PlaceSpec[] = [
  // Sawgrass Island (glades*.ts).
  { id: 'sawgrass', name: 'Sawgrass Island: Ranger Station mound', x: 1806, z: -1066, look: STATION },
  // On the ranger station dock, a few steps back from the west airboat's berth so the camera has her in view.
  { id: 'airboat', name: 'Sawgrass Island: airboat berth at the ranger dock', x: GLADE_DOCK.east - 1, z: AIRBOAT_BERTHS[0]!.z - 6, look: AIRBOAT_BERTHS[0]! },
  // Partway up the raised span's first ramp, looking along it up and over the airboats' way.
  { id: 'boardwalk', name: 'Sawgrass Island: boardwalk span over the airboat way', x: leg.ax + leg.dx * (span - 26), z: leg.az + leg.dz * (span - 26), look: { x: leg.ax + leg.dx * (span + 8), z: leg.az + leg.dz * (span + 8) } },
  { id: 'hammock', name: 'Gumbo Limbo Hammock', x: 1290, z: -1722, look: { x: 1300, z: -1750 } },
  { id: 'camp', name: "Smuggler's camp", x: 1334, z: -1756, look: CAMP_SHACK },
  // Mangrove Key's overlook, over the east creek where its alligators float and bask (mangrove-gators.ts).
  { id: 'gators', name: 'Mangrove Key: gator creek from the overlook', x: (MANGROVE_OVERLOOK.west + MANGROVE_OVERLOOK.east) / 2, z: (MANGROVE_OVERLOOK.north + MANGROVE_OVERLOOK.south) / 2, look: { x: 1809, z: -370 } },
  // The tropical keys (cays.ts) and North Point (north-point.ts).
  { id: 'palm-cay', name: 'Palm Cay', poi: 'palm-cay' },
  { id: 'mangrove-key', name: 'Mangrove Key', poi: 'mangrove-key' },
  { id: 'turtle-rocks', name: 'Turtle Rocks and its battery', poi: 'turtle-battery', from: [-30, 2] },
  // North Point's fishing pier, from over its beach end, looking out along it to the T-head over the surf.
  { id: 'north-point', name: 'North Point (Isla Larga barrier island) and its pier', poi: 'north-point-pier', from: [-200, 0] },
  // The Strip (the-strip.ts): on its boardwalk off Hotel Arenal, looking north up the beach past the towers.
  { id: 'the-strip', name: 'The Strip (Isla Larga): boardwalk and beach towers', x: STRIP_BOARDWALK.x, z: -1560, look: { x: STRIP_X.dune - 20, z: -1760 } },
  // A Strip crossroads: on the corner of Atlantic Avenue and a cross street, looking up the avenue where traffic runs.
  { id: 'strip-avenue', name: 'The Strip (Isla Larga): Atlantic Avenue crossroads', x: ATLANTIC_AVE_X - 8, z: STRIP_STREETS[3]! + 8, look: { x: ATLANTIC_AVE_X, z: STRIP_STREETS[3]! - 60 } },
  // The city.
  // The mainland seawall, where the bay gulls perch and wheel (shared/birds.ts FLOCKS[0]); look out at the parapet.
  // A driverless car sent at whoever stands on the mark (crash-test.ts), to see a car hit from the victim's side.
  { id: CRASH_TEST_PLACE, name: 'Crash test: a driverless car comes down the runway at you every 10 s (move or look round to start it)', x: CRASH_TEST.x, z: CRASH_TEST.z, yaw: CRASH_TEST.yaw },
  { id: 'gulls', name: 'Seagulls on the mainland seawall', x: 27, z: -57.4, look: { x: 26, z: -60.25 } },
  // The mainland's west shore, looking across the bay at the Westshore downtown skyline (client skyline.ts); add &time=22 for night.
  { id: 'skyline', name: 'Westshore skyline across the bay', x: -150, z: 50, look: { x: -900, z: -120 } },
  // The airport island (the brother's buildings, airport-*.ts; private-aviation.ts).
  { id: 'airport-terminal', name: 'Airport: terminal entrance on the spur road', x: TERMINAL.east + 14, z: TERMINAL_ENTRANCE_Z + 6, look: { x: TERMINAL.east, z: TERMINAL_ENTRANCE_Z } },
  { id: 'airport-hangars', name: 'Airport: the airline hangars from the apron', x: AIRPORT_HANGARS[1]!.x + 50, z: AIRPORT_APRON_Z + 18, look: { x: AIRPORT_HANGARS[1]!.x, z: AIRLINE_HANGAR.south } },
  { id: 'airport-buses', name: 'Airport: the shuttle buses in the car park', x: AIRPORT_BUSES[0]!.x + 4, z: AIRPORT_BUSES[0]!.z + 9, look: AIRPORT_BUSES[0]! },
  { id: 'baggage-trucks', name: 'Airport: the baggage trucks at the gate', x: AIRPORT_BAGGAGE_TRUCKS[0]!.x - 6, z: AIRPORT_BAGGAGE_TRUCKS[0]!.z + 9, look: AIRPORT_BAGGAGE_TRUCKS[0]! },
  { id: 'cayo-pilar', name: 'Cayo Pilar: the middle avenue under the highway', x: PILAR_MIDDLE + 6, z: PILAR_ST_SOUTH - 20, look: { x: PILAR_MIDDLE, z: -9 } },
  { id: 'pilar-camp', name: 'Cayo Pilar: the camp under the highway', x: 490, z: -36, look: { x: 500, z: -12 } },
  { id: 'ephue-bank', name: 'Cayo Pilar: Ephue Bank and the protest outside it', x: PROTEST_CENTRE.x + 16, z: PROTEST_CENTRE.z + 6, look: { x: PROTEST_CENTRE.x - 4, z: PROTEST_CENTRE.z } },
  { id: 'pilar-march', name: "Cayo Pilar: the tenants' march round the 715-790 block", x: 796, z: 21, look: { x: 762, z: 30 } },
  { id: 'fort-boomer', name: 'Fort Boomer: the gate, across the moat from the end of avenue 500', x: FORT_CENTRE.x + 7, z: FORT_ROAD_END_Z + 12, look: { x: FORT_CENTRE.x, z: FORT_CENTRE.z } },
  { id: 'fort-cannon', name: 'Fort Boomer: behind a cannon on the gun deck (Use to man it)', x: fortGunStand(FORT_GUNS[0]!).x, z: fortGunStand(FORT_GUNS[0]!).z, look: { x: FORT_GUNS[0]!.x, z: FORT_GUNS[0]!.z } },
  { id: 'pilar-diamond', name: 'Cayo Pilar: the diamond\'s south ramp street', x: PILAR_MIDDLE - 60, z: 40, look: { x: PILAR_MIDDLE - 200, z: 8 } },
  { id: 'airport-tower', name: 'Airport: control tower door', x: AIRPORT_TOWER.x + AIRPORT_TOWER.baseDoorX, z: AIRPORT_TOWER.z + AIRPORT_TOWER.baseZ + 5, look: AIRPORT_TOWER },
  { id: 'hangar-ladder', name: 'Airport: ladder up a hangar onto its roof (walk into it)', x: AIRPORT_HANGARS[0]!.x + AIRLINE_HANGAR.width / 2 + 1.2, z: AIRLINE_HANGAR.south - 3, yaw: -Math.PI / 2 },
  { id: 'jet-center', name: 'Airport: Bayside Jet Center', poi: 'jet-center', from: [0, 34], look: { x: AIRLINER_SPOT.x + 40, z: AIRLINER_SPOT.z } },
  // The Mudshark Tunnel (mudshark-tunnel.ts): its mainland mouth off street 61, its airport cut, and the apron underpass.
  { id: 'mudshark', name: 'Mudshark Tunnel: mainland mouth on street 61', x: 30, z: 68, look: { x: 120, z: 61 } },
  { id: 'mudshark-airport', name: 'Mudshark Tunnel: airport cut on the south shore', x: TUNNEL_SHORE_END + 20, z: TUNNEL_SHORE_Z - 8, look: { x: TUNNEL_SHORE_END - 60, z: TUNNEL_SHORE_Z } },
  { id: 'apron-underpass', name: 'Airport: apron road underpass', x: AIRPORT_UNDERPASS_EAST + 14, z: AIRPORT_APRON_Z + 8, look: { x: AIRPORT_UNDERPASS_EAST - 60, z: AIRPORT_APRON_Z } },
  { id: 'palazzo', name: 'Palazzo Mare', poi: 'estate-palazzo-mare', from: [0, 26] },
  { id: 'casa-luma', name: 'Casa Luma', poi: 'estate-casa-luma', from: [31, 6] },
  { id: 'casino', name: 'Casino', poi: 'casino', from: [15, 0] },
  { id: 'bank', name: 'Bank', poi: 'bank', from: [12, 0] },
  ...FERRY_DOCKS.map(({ place, name, arrival, boarding }) => ({
    id: place, name: name + ' water taxi', poi: place, from: [arrival.x - boarding[0].x, 0] as const, yaw: arrival.yaw,
  })),
  { id: 'marina', name: 'East Quay Marina', poi: 'marina', from: [-1, 4], look: { x: 89, z: -451 } },
  { id: 'military', name: 'Naval Air Station (same as ?military)', x: BASE_SPAWN.x, z: BASE_SPAWN.z, yaw: BASE_SPAWN.yaw },
  // Real Miami at 1:1, north of the map (docs/MIAMI-ISLAND.md; every spot in packet-local metres, placed by the frame's
  // miamiToWorld): on Miami Beach's sand by Ocean Drive and 5th, looking
  // north up the beach (on the sand east of the hotels: the MI3 blockout's buildings stand where MI1's slab was bare).
  { ...MIAMI_SPAWNS[0], id: 'miami', name: 'Miami (South Beach, Ocean Drive and 5th)', look: MIAMI_START_LOOK },
  { ...MIAMI_SPAWNS[1], id: 'bayfront-park', name: 'Miami (Downtown, Bayfront Park)' },
  // Look across the jets between the trees. Leave room above the roofs and beside the minimap on 4:3 screens.
  { id: 'bayfront-skyline', name: 'Miami: Bayfront Park skyline', poi: 'miami-pepper-fountain', from: [35, 6], pitch: 0.19 },
  // Outer corner of Bayfront's north pier loop (w301237011). Look down the deck toward the river mouth.
  { id: 'bayfront-river', name: 'Miami: Bayfront Park toward the Miami River', ...mi(-5264.67, -155.38), look: MIAMI_SPOTS.miamiRiver, pitch: 0.08 },
  // The bend where the walk from Bayfront turns upriver (w995059088). Look across the water to Brickell.
  { id: 'bayfront-riverwalk', name: 'Miami: Brickell skyline from the north bank', ...mi(-5564.39, 464.89), look: mi(-5735, 650), pitch: 0.335 },
  // From SE 4th Street, face south along the east sidewalk beside the northbound lanes.
  { id: 'bayfront-crossing', name: 'Miami: Walk to Brickell from SE 4th Street', ...mi(-5815.91, 477.86), look: mi(-5810.89, 564.39), pitch: 0.13 },
  // South end of the bridge. Follow w856861633 across SE 5th to the east sidewalk.
  { id: 'brickell-southbound', name: 'Miami: Brickell Avenue from SE 5th Street', ...mi(-5815.19, 716.48), look: mi(-5819.31, 734.32), pitch: -0.12 },
  // MI3's true-scale blockout (every building as plain massing at its real height; docs/MIAMI-ISLAND.md phase MI3).
  // Ocean Drive at 8th Street, on the Lummus Park side, looking north up the drive past the hotels.
  { id: 'ocean-drive', name: 'Miami: Ocean Drive at 8th Street', ...MIAMI_SPOTS.oceanDrive, look: mi(103, -500) },
  // Stand on the sideline or on the open sand facing the gym racks, clear of fixtures.
  { id: 'beach-volleyball', name: 'Miami: Lummus Park volleyball courts', ...mi(137.93, -302.79), look: MIAMI_SPOTS.beachVolleyball },
  { id: 'muscle-beach', name: 'Miami: Muscle Beach at 9th Street', ...mi(136.32, -467.88), look: mi(146, -469.54) },
  // Lummus Park's lawn between Ocean Drive and the beach, facing the hotels across the drive.
  { id: 'lummus-park', name: 'Miami: Lummus Park lawn', ...MIAMI_SPOTS.lummusPark, look: mi(40, -555) },
  // The Beachwalk at the 13th Street crossing and the 5th Street sand track to the Atlantic.
  { id: 'beachwalk', name: 'Miami: Lummus Park Beachwalk at 13th Street', ...mi(236.48, -1021.02), look: mi(278.24, -1014.88) },
  { id: 'beachwalk-north', name: 'Miami: Beachwalk at 17th Street', ...mi(420.97, -1956.06), look: mi(419.47, -1946.21) },
  { id: 'lincoln-beach', name: 'Miami: Lincoln Road beach access', ...mi(386.7, -1788.01), look: mi(403.58, -1790.09) },
  { id: 'lummus-beach', name: 'Miami: 5th Street beach access', ...mi(129.8, -8.2), look: mi(191.74, -10.27) },
  // Miami Beach Marina (#1510, world/miami/marina.ts): on the bay walk at the head of a dock off Alton Road, looking
  // down the dock past its finger slips and moored boats to the basin.
  { id: 'miami-marina', name: 'Miami: Miami Beach Marina, at the head of a dock', ...mi(-710, 509), look: mi(-812, 572) },
  // Miamarina at Bayside (#1511, world/miami/harbour.ts): on the bay walk at the head of its middle pier, looking out
  // along the pier's fingers and the yachts alongside them.
  { id: 'miamarina', name: 'Miami: Miamarina at Bayside, at the head of a pier', ...mi(-5249, -337), look: mi(-5308, -364) },
  // The Miami River (#1511): on the Downtown quay at the head of a river pier, looking upriver round the bend past the
  // working boats moored along both banks.
  { id: 'miami-river-boats', name: 'Miami: the Miami River, on the Downtown quay', ...mi(-6078, 474), look: mi(-6190, 600) },
  // Its two boats players can take (#1510 AC4, MarinaLayout.berths): on the dock behind the cabin cruiser's stern, the
  // speedboat in the next slip (Press E to take the helm).
  { id: 'miami-marina-boats', name: 'Miami: Miami Beach Marina, the boats you can take', ...mi(-838.8, 504.2), look: mi(-842.9, 497.7) },
  // South Beach's lifeguard stations (#1447, world/miami/stations.ts): on the sand south-west of the 10th Street tower,
  // looking at it with the beach's towers north behind it; and on the sand facing the Ocean Rescue headquarters.
  { id: 'lifeguards', name: 'Miami: the 10th Street lifeguard tower on the beach', ...mi(318, -585), look: mi(356, -611) },
  { id: 'ocean-rescue', name: 'Miami: Ocean Rescue headquarters, from the sand', ...mi(236, -648), look: mi(184, -623) },
  // Washington Avenue and 5th Street, looking north up the avenue.
  { id: 'south-beach', name: 'Miami: South Beach, Washington Avenue and 5th', ...MIAMI_SPOTS.southBeach, look: mi(-200, -150) },
  // Ocean Drive's west pavement at 10th Street, looking north along its palms with Lummus Park's on the right (#1445's
  // street trees; the comparison view of the Ocean Drive 2023 photo, PKT-VIS-5, shared with #1446).
  { id: 'ocean-drive-10th', name: 'Miami: Ocean Drive at 10th Street', ...mi(116.8, -635.9), look: mi(118, -900) },
  // Washington Avenue at Española Way, on the avenue's east side, looking north up its shops and bars (#1342's
  // businesses; their signs come with #1356).
  { id: 'washington-ave', name: 'Miami: Washington Avenue at Española Way', ...mi(20, -1345), look: mi(10, -1650) },
  // Española Way's pedestrian lane at its west end, looking east along its wall lanterns and strings of lights (#1440).
  { id: 'espanola-way', name: 'Miami: Española Way', ...mi(-108, -1357), look: mi(0, -1357) },
  // NE Second Avenue, facing the bank hall's bronze entrance on the east side.
  { id: 'alfred-i-dupont-building', name: 'Miami: Alfred I. duPont Building, 169 E Flagler Street', ...mi(-5845, 47), look: mi(-5861.5, 49.6) },
  // Lincoln Road mall west of Washington Avenue, looking east along its pedestrian lamps (#1440).
  { id: 'lincoln-road', name: 'Miami: Lincoln Road mall', ...mi(-450, -1745), look: mi(-100, -1748) },
  // A mapped bus shelter on Washington Avenue's west side, south of Española Way, from the street, with the avenue's small street
  // furniture round it (#1442: benches, bins, newspaper boxes, bike racks, pay stations, hydrants).
  { id: 'bus-shelter', name: 'Miami: a bus shelter on Washington Avenue (street furniture)', ...mi(-57, -873), look: mi(-70, -867) },
  // Biscayne Boulevard at Flagler Street, on the boulevard's west side, looking across at Bayfront Park's side and its
  // bus stops (#1442).
  { id: 'biscayne-flagler', name: 'Miami: Biscayne Boulevard at Flagler Street', ...mi(-5575, 60), look: mi(-5532, 88) },
  { id: 'miami-tower', name: 'Miami: Prism Tower, 100 SE 2nd Street', ...mi(-5997.2, 263.1), look: mi(-5977.5, 301), pitch: 0.34 },
  { id: 'southeast-financial', name: 'Miami: Southeast Fiscal Center, 200 S Biscayne Boulevard', ...mi(-5549.5, 321.2), look: mi(-5571, 321.4), pitch: 0.02 },
  // The Riverwalk on the Miami River's south (Brickell) bank by its mouth, at the wall, looking upriver along the
  // water with Downtown's towers on the right bank and Brickell's on the left.
  // MI2's lazy-destruction test block (world/miami/test-block.ts), on Flamingo Park's grass west of it, facing it. The
  // block itself stands only on a local server and client run with MIAMI_TEST_BLOCK=1 and VITE_MIAMI_TEST_BLOCK=1;
  // elsewhere this is open park ground.
  { id: 'miami-test-block', name: 'Miami: lazy destruction test block, Flamingo Park (local test only)', ...MIAMI_TEST_SPOT, look: MIAMI_TEST_LOOK },
  { id: 'miami-river', name: 'Miami: Riverwalk at the Miami River mouth', ...MIAMI_SPOTS.miamiRiver, look: mi(-6000, 510) },
  // From the opposite Flagler sidewalk, looking past the projecting blade to the ticket window.
  { id: 'olympia-theater-and-office-build', name: 'Miami: Olympia Theater and Office Building, 174 E Flagler Street', ...mi(-5876.4, 76.8), look: mi(-5872, 90) },
  // Brickell Key's west side, facing Brickell's towers across the water.
  { id: 'brickell-key', name: 'Miami: Brickell Key, facing Brickell', ...mi(-5478, 811), look: mi(-5850, 830) },
  // From the foot of Gate 7, facing up a clear lane between the handrails.
  { id: 'bay-arena', name: 'Miami: Kasaya Center, 601 Biscayne Boulevard', ...mi(-5722, -662), look: mi(-5697, -662) },
  // Brickell Avenue at SE 8th Street, looking north up the avenue towards the river.
  { id: 'brickell-ave', name: 'Miami: Brickell Avenue at SE 8th Street', ...MIAMI_SPOTS.brickell, look: mi(-5892, 800) },
  // The tower kit's reference podiums (MI8, #1422), each from the pavement across its street.
  { id: 'panorama', name: 'Miami: Pandorama Tower, 1100 Brickell Bay Drive', ...mi(-5805, 1301.8), look: mi(-5830, 1313.26), pitch: 1.17 },
  { id: 'brickell-city-centre', name: 'Miami: Brickell Town Centre from SE 7th Street', ...mi(-5950, 851.65), look: mi(-6111, 844), pitch: 0.22 },
  { id: 'panorama-tower', name: 'Miami: the parking podium and lobby at 1101 Brickell Avenue', ...mi(-5806, 1290), look: mi(-5822, 1336) },
  // Brickell Avenue's east sidewalk (the mapped footway, 9 m past the northbound carriageway's centre line), 16 m
  // from the hotel's front and facing the drop-off.
  { id: 'four-seasons', name: "Miami: Five Seasons Hotel & Tower, 1435 Brickell Avenue", ...mi(-6059.2, 1794.5), look: mi(-6045, 1806) },
  { id: 'icon-brickell', name: 'Miami: Idol Brickell from the river', ...mi(-5809.6, 593), look: mi(-5691, 686), pitch: 0.44 },
  // Biscayne Boulevard's west sidewalk (OSM w1060301532), facing north under the I-395 approach to the MacArthur.
  { id: 'i-395', name: 'Miami: I-395 over Biscayne Boulevard', ...mi(-5765.4, -1176.25), look: mi(-5756.4, -1206) },
  // Flagler Street, facing the south portico and its central flight.
  { id: 'courthouse', name: 'Miami: Historic Miami-Dade County Courthouse, 73 W Flagler Street', ...mi(-6338, 91), look: mi(-6338, 75) },
  // The review row is southeast of the seawall, clear of the measured Brickell shoreline.
  { id: 'tower-kit', name: 'Miami: tower kit review from Brickell Key', ...mi(-5346, 1143), look: mi(-5086, 1767), pitch: 0.14 },
  // Brickell Key's south-west seawall (its open south end), looking west across the water at Brickell's bayfront
  // towers (Panorama ahead, the Four Seasons to the left).
  { id: 'bay-skyline', name: 'Miami: the Brickell skyline across the water from Brickell Key', ...mi(-5346, 1143), look: mi(-5830, 1230) },
  // Out on Biscayne Bay south-east of Brickell Key, looking north-west at Brickell Key, Brickell and Downtown.
  { id: 'bay', name: 'Miami: Biscayne Bay, the skyline from the water', ...mi(-4950, 1550), look: mi(-5750, 900), sea: true },
  // Night views use a Night room or &time=22. Keep the 8th Street daytime/performance arrival above.
  { id: 'ocean-drive-night', name: 'Miami: Ocean Drive at night (10th Street)', ...mi(141, -648), look: mi(155, -850) },
  { id: 'bay-night', name: 'Miami: the Brickell skyline from Brickell Key at night (add &time=22)', ...mi(-5346, 1143), look: mi(-5830, 1230) },
  // The construction sites (MI9): from Brickell Key's south-west seawall, the cranes of Okan Tower (Downtown, right),
  // The Residences at 1428 Brickell and Mercedes-Benz Places (Brickell, left) all in one look west.
  { id: 'crane-sites', name: 'Miami: the tower cranes over Brickell and Downtown, from Brickell Key', ...mi(-5346, 1143), look: mi(-6250, 850) },
  // By Flagler Street and SE 2nd Avenue, the old downtown's middle (the map's Downtown Miami pin stands on the block
  // there), on the sidewalk south of it, looking west along the street.
  { id: 'downtown', name: 'Miami: Downtown, by Flagler Street and SE 2nd Avenue', ...mi(-6073.2, 82.5), look: mi(-6300, 82.5) },
  // Miami's first four hero hotels (MI5, assets/miami/facades): across Ocean Drive from each front, looking at it. In
  // packet-local metres from Ocean Drive and 5th. Leave room for the chase camera and frame the signs between palms.
  { id: 'coloni', name: 'Miami: The Coloni, 736 Ocean Drive', ...mi(72, -306), look: mi(49, -308), pitch: -0.06 },
  { id: 'breakwaiter', name: 'Miami: The Breakwaiter, 940 Ocean Drive', ...mi(140, -581), look: mi(102, -585), pitch: -0.015 },
  { id: 'brooklyner', name: 'Miami: The Brooklyner pool deck, 1020 Ocean Drive', ...mi(145, -665.7), look: mi(100, -674), pitch: -0.058 },
  { id: 'cardoza', name: 'Miami: The Cardoza, 1300 Ocean Drive', ...mi(211, -1042), look: mi(182, -1049.5), pitch: -0.045 },
  { id: 'park-centrale', name: 'Miami: Park Centrale, 640 Ocean Drive', ...mi(48, -182), look: mi(7.7, -189.9) },
  { id: 'majestique', name: 'Miami: The Majestique, 660 Ocean Drive', ...mi(54, -215), look: mi(13.8, -222.4) },
  { id: 'avalone', name: 'Miami: The Avalone, 700 Ocean Drive', ...mi(60, -247), look: mi(20.2, -255.0) },
  { id: 'casa-casualina', name: 'Miami: Casa Casualina, 1116 Ocean Drive', ...mi(170, -808), look: mi(140.4, -813.3) },
  { id: 'carlysle', name: 'Miami: The Carlysle, 1250 Ocean Drive', ...mi(210, -1005), look: mi(178.5, -1011) },
  { id: 'tydes', name: 'Miami: The Tydes, 1220 Ocean Drive', ...mi(190.3, -928.16), look: mi(156.98, -932.44) },
  { id: 'hotel-vector', name: 'Miami: Hotel Vector, 1144 Ocean Drive', ...mi(184, -854.94), look: mi(155.91, -860.53) },
  { id: 'lesley', name: 'Miami: The Lesley, 1244 Ocean Drive', ...mi(203.85, -980.59), look: mi(174.135, -984.72) },
  { id: 'pelicano', name: 'Miami: The Pelicano, 826 Ocean Drive', ...mi(95.84, -422.58), look: mi(72.81, -427.25) },
  { id: 'views-cafe', name: 'Miami: Views Cafe, 800 Ocean Drive', ...mi(87.85, -376.84), look: mi(64.304, -381.488) },
  { id: 'mangles', name: 'Miami: Mangle\'s Tropical Café, 900 Ocean Drive', ...mi(111.75, -523), look: mi(91.337, -524.835) },
  { id: 'addison', name: 'Miami: The Addison, 960 Ocean Drive', ...mi(128.55, -617.567), look: mi(109.205, -621.49) },
  { id: 'congrats', name: 'Miami: The Congrats, 1036 Ocean Drive', ...mi(150.97, -706.63), look: mi(126.465, -711.595) },
  { id: 'palais', name: 'Miami: The Palais, 1052 Ocean Drive', ...mi(154.13, -721.76), look: mi(129.695, -727.06) },
  { id: 'wallsdorf', name: 'Miami: Wallsdorf Towers, 860 Ocean Drive', ...mi(96.08, -484.18), look: mi(83.82, -486.66) },
  { id: 'netherland-condominium', name: 'Miami: Netherland Condominium, 1330 Ocean Drive', ...mi(220.6, -1108.86), look: mi(182.006, -1118.717) },
  { id: 'winter-heaven', name: 'Miami: Winter Heaven, 1400 Ocean Drive', ...mi(211.74, -1178.787), look: mi(200.051, -1180.402) },
  { id: 'cressent', name: 'Miami: The Cressent, 1420 Ocean Drive', ...mi(214.246, -1254.004), look: mi(209.511, -1254.662) },
  { id: 'deco-welcome', name: 'Miami: Deco Welcome Center, 1001 Ocean Drive', ...mi(126.44, -624.365), look: mi(136.459, -622.33) },
  { id: 'delano', name: 'Miami: The Delayno, 1685 Collins Avenue', ...mi(211.7, -1935.7), look: mi(230.5, -1935.775) },
  { id: 'nationale', name: 'Miami: The Nationale, 1677 Collins Avenue', ...mi(187.07, -1902.7), look: mi(230.04, -1904.295) },
  { id: 'sagamoor', name: 'Miami: The Sagamoor, 1671 Collins Avenue', ...mi(185.85, -1879.78), look: mi(222.465, -1880.86) },
  { id: 'rally', name: 'Miami: The Rally, 1775 Collins Avenue', ...mi(215.91, -2111.32), look: mi(263.27, -2111.51) },
  { id: 'shellborne', name: 'Miami: The Shellborne, 1801 Collins Avenue', ...mi(223.8, -2159.4), look: mi(255.3, -2160.59) },
  { id: 'hispaniola-apartments', name: 'Miami: Hispaniola Apartments, 1440 Pennsylvania Avenue', ...mi(-227.5539, -1364.9672), look: mi(-247.2235, -1364.327) },
  { id: 'wolfsonia', name: 'Miami: The Wolfsonia, 1001 Washington Avenue', ...mi(-101.86, -701.3), look: mi(-73.39, -695.69) },
  { id: 'fillmoor', name: 'Miami: The Fillmoor at the Jackie Gleason Theater, 1700 Washington Avenue', ...mi(-62.277, -2025.507), look: mi(-94.26, -2024.465) },
  { id: 'new-world-center', name: 'Miami: New World Center, 500 17th Street', ...mi(-107.164, -1877.814), look: mi(-143.145, -1876.65) },
  { id: 'miami-beach-main-post-office', name: 'Miami: Miami Beach Main Post Office, 1300 Washington Avenue', ...mi(-33.074, -1055.083), look: mi(-54.715, -1072.85) },
  { id: 'miami-beach-police-hq', name: 'Miami: Miami Beach Police Department Headquarters, 1100 Washington Avenue', ...mi(-80.571, -831.576), look: mi(-108.765, -852.315) },
  { id: 'old-city-hall', name: 'Miami: Old City Hall, 1130 Washington Avenue', ...mi(-41.967, -874.944), look: mi(-70.415, -880.32) },
  { id: 'miami-beach-city-hall', name: 'Miami: Miami Beach City Hall, 1700 Convention Center Drive', ...mi(-303.52, -2018.735), look: mi(-333.906, -2017.792) },
  { id: 'tiffeny', name: 'Miami: The Tiffeny, 801 Collins Avenue', ...mi(-44.7, -377.4), look: mi(-20.82, -392.64) },
  { id: 'essix-house', name: 'Miami: Essix House, 1001 Collins Avenue', ...mi(12.448, -669.037), look: mi(30.697, -665.55) },
  { id: 'kant', name: 'Miami: The Kant, 1131 Collins Avenue', ...mi(49.796, -864.549), look: mi(68.417, -860.981) },
  { id: 'wobster', name: 'Miami: The Wobster, 1220 Collins Avenue', ...mi(80, -950), look: mi(41.4, -955) },
  { id: 'marlon', name: 'Miami: The Marlon, 1200 Collins Avenue', ...mi(76, -920), look: mi(36.91, -925.25) },
  { id: 'deacon', name: 'Miami: The Deacon, 720 Ocean Drive', ...mi(64, -270), look: mi(24.7, -277.2) },
  { id: 'watson-island', name: 'Miami: Watson Island', ...MIAMI_SPOTS.watsonIsland },
  { id: 'star-island', name: 'Miami: Star Island', ...mi(-1870, -314) },
  { id: 'di-lido', name: 'Miami: Di Lido Island', ...mi(-2720, -1800) },
  { id: 'fisher-island', name: 'Miami: Fisher Island', ...mi(-980, 1460) },
  // Miami's crossings (MI4). Face along the baked carriageway, with a Cheetah ahead at the same level.
  { id: 'macarthur', name: 'Miami: MacArthur Causeway, west bridge crest facing South Beach', ...mi(-4936.2, -1363), look: mi(-4856.4, -1368.5) },
  { id: 'venetian', name: 'Miami: Venetian Way, mainland landing facing east', ...mi(-5360, -1629), look: mi(-5280, -1633.7) },
  { id: 'brickell-bridge', name: 'Miami: Brickell Avenue Bridge over the river, from its south end', ...mi(-5820, 701), look: mi(-5817, 564) },
  { id: 'rickenbacker', name: 'Miami: Rickenbacker Causeway, southeast from Brickell Avenue', ...mi(-7205.4, 2754.6), look: mi(-7156.6, 2818) },
  // The river's low bascule bridges (F7 #1575): on the Brickell riverwalk south of SW 1st Street, facing north along it,
  // the SW 1st Street bascule ahead (West Flagler's behind it) and the river on the right.
  { id: 'miami-river-bridges', name: 'Miami: the river\'s bascule bridges, SW 1st Street and Flagler, from the Brickell riverwalk', ...mi(-6890, 283), look: mi(-6888, 224) },
  // Real Miami's destructible buildings (F6 #1574, docs/DESTRUCTION.md "Miami's polygon buildings"): each 22 m out in
  // the open, facing a wall to blow open (the screenshots' buildings; BLAST_AT and TOPPLE_AT set them off locally).
  // A Brickell low-rise of two storeys standing turned 21 degrees to the axes (bk-w255188229), facing its 30 m side.
  { id: 'miami-blast-lowrise', name: 'Miami: a turned two-storey low-rise in Brickell to blow open', ...mi(-6204.6, 1776.2), look: mi(-6225.1, 1768.3) },
  // A South Pointe low-rise with diagonal walls (sp-w433295688), facing its 14 m diagonal wall.
  { id: 'miami-blast-diagonal', name: 'Miami: a South Pointe low-rise with diagonal walls to blow open', ...mi(-190.9, 434.4), look: mi(-209.7, 445.9) },
  // A 20 m South Beach mid-rise (sb-w828252891), facing its 40 m west front.
  { id: 'miami-blast-midrise', name: 'Miami: a South Beach mid-rise to blow open', ...mi(-193.1, -166.5), look: mi(-215.1, -165.6) },
  // The 30 m Brickell tower the topple and storey-drop screenshots bring down (bk-w294683622), from 45 m off its long side.
  { id: 'miami-blast-tower', name: 'Miami: a 30 m Brickell tower to topple', ...mi(-6871.5, 1640.4), look: mi(-6907.5, 1667.4) },
  // Out on the water.
  { id: 'shipwreck', name: 'Shipwreck dive (43 m down)', poi: 'shipwreck', sea: true },
  { id: 'whales', name: 'Humpback whales', x: HUMPBACK_ROUTE.x + HUMPBACK_ROUTE.rx + 15, z: HUMPBACK_ROUTE.z, look: HUMPBACK_ROUTE, sea: true },
  // Deck crests in the baked Miami crossings. Keep the crossing data itself out of the client's entry chunk.
  { id: 'south-miami-avenue-bridge', name: 'Miami: South Miami Avenue Bridge toward Downtown', ...mi(-6165.28, 593.11), look: mi(-6169, 525) },
  { id: 'brickell-avenue-bridge', name: 'Miami: Brickell Avenue Bridge toward Downtown', ...mi(-5817.93, 564.76), look: mi(-5820, 523) },
  { id: 'brickell-key-bridge', name: 'Miami: Brickell Key Drive Bridge toward the island', ...mi(-5529.45, 1050.27), look: mi(-5480, 1045) },
];

/**
 * A named place's start in `layout`, or null when there's no such place or the layout lacks it. `extra`: more places to
 * look in after PLACES (real Miami's listed places, world/miami/place-list.ts, which the server passes and the client
 * loads lazily).
 */
export function placeStart(layout: BlockLayout, id: string, pois = mapPois(layout), extra: readonly PlaceSpec[] = []): PlaceStart | null {
  if (id === 'brickell') id = 'brickell-ave';
  const spec = PLACES.find((p) => p.id === id) ?? extra.find((p) => p.id === id);
  if (!spec) return null;
  let x = spec.x;
  let z = spec.z;
  let look = spec.look;
  if (spec.poi) {
    const pin = pois.find((p) => p.id === spec.poi);
    if (!pin) return null;
    x = pin.x + (spec.from?.[0] ?? 0);
    z = pin.z + (spec.from?.[1] ?? 0);
    look ??= pin;
  }
  if (x === undefined || z === undefined) return null;
  const yaw = spec.yaw ?? (look && Math.hypot(look.x - x, look.z - z) > 0.01 ? yawTowards(x, z, look.x, look.z) : 0);
  return { x, z, yaw, ...(spec.pitch === undefined ? {} : { pitch: spec.pitch }), sea: spec.sea === true, id };
}

/** How far inside the sea's walls (m) a coordinate start must be. */
const EDGE = 4;

/**
 * Reads an `?at=` value: a place id, or `x,z` / `x,z,yaw` (metres, radians). Null for anything else, an unknown
 * place, or a spot outside the playable world (past the sea's walls, or in the pocket rooms' fenced zone, which holds
 * the sealed interiors). Whether the spot is clear to stand on is the server's physics question (room.ts startAt).
 */
export function resolvePlace(layout: BlockLayout, text: string, extra: readonly PlaceSpec[] = []): PlaceStart | null {
  if (!PLACE_TEXT.test(text) || text === '') return null;
  if (/^[a-z]/.test(text)) return placeStart(layout, text, undefined, extra);
  const parts = text.split(',');
  if (parts.length < 2 || parts.length > 3) return null;
  const nums = parts.map((p) => (/^-?\d+(\.\d+)?$/.test(p) ? Number(p) : NaN));
  if (nums.some((n) => !Number.isFinite(n))) return null;
  const [x0, z0, yaw = 0] = nums as [number, number, number?];
  // A spot outside the world may be a link written before Miami moved north of the map (2026-12-11): hundreds of
  // tickets and PRs hold `?at=x,z` in that first frame, and nothing else lies where it stood.
  const moved = inBay(x0, z0, EDGE) ? null : fromFirstMiamiFrame(x0, z0);
  const x = moved ? moved.x : x0;
  const z = moved ? moved.z : z0;
  if (!inBay(x, z, EDGE)) return null;
  return { x, z, yaw: Math.atan2(Math.sin(yaw), Math.cos(yaw)), sea: false, id: '' };
}
