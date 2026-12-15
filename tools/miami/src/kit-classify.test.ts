/**
 * The kit classifier (#1348, MI7; tools/miami/src/kit-classify.ts): coverage, the 100 spot checks, overrides and the
 * reserved list, determinism, kit.json kept current, and solid fabric (classifying adds no destruction state).
 */
import { OCEAN_DRIVE_FRONTAGE } from '../../../packages/shared/src/world/miami/frontage-list.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { decodeBlockout } from '../../../packages/shared/src/world/miami/blockout';
import { MIAMI_BLOCKOUT_DATA } from '../../../packages/shared/src/world/miami/blockout-data';
import { MIAMI_HERO_IDS } from '../../../packages/shared/src/world/miami/heroes';
import { KIT_ERAS, KIT_RULES, KIT_TYPE_VARIANTS, KIT_TYPES, MIAMI_KIT_COLUMNS, type KitType } from '../../../packages/shared/src/world/miami/kit';
import { withMiamiTestBlock } from '../../../packages/shared/src/world/miami/test-block';
import { CITY_WITH_BASE } from '../../../packages/shared/src/world/military';
import { MIAMI_DATA_DIR, readLocal } from './data';
import {
  applyOverride, checkOverride, classifyAll, kitFeatures, KIT_COMMAND, KIT_THRESHOLDS, KIT_FILE, KIT_REGISTER_FILE, kitRegister, KIT_RULE_TABLE, kitSeed, kitText, loadKitInputs, readKitFile, type KitOverridesDoc, type KitRecord,
} from './kit-classify';

const inputs = loadKitInputs();
const features = kitFeatures(inputs);
const result = classifyAll(inputs, features);
const byId = new Map<string, KitRecord>([...result.buildings, ...result.parts].map((r) => [r.id, r]));
const buildingIds = new Set(inputs.buildings.map((b) => b.id));

/**
 * The spot checks (ticket AC6): 20 footprints a district, each with the type its own data makes evident and why. Reasons
 * quote the OSM name (via Overture) or the Overture place category in assets/miami/places.json, the 2021 LiDAR roof and
 * the land use; the OSM way is https://www.openstreetmap.org/way/<number after -w> (relations: /relation/<number after
 * -r>). No photo was opened for these (Wikimedia and street imagery are blocked from the cloud box), so none is cited
 * as checked; every type rests on the data named here. The ticket's own named checks are all in.
 */
/** Ocean Drive's generic frontage (frontage-list.ts): solid like a hero, typed by the kit rules. */
const FRONTAGE = new Set(OCEAN_DRIVE_FRONTAGE.map((h) => h.buildingId));

const SPOT_CHECKS: Record<string, readonly (readonly [id: string, type: KitType, why: string])[]> = {
  'south-beach': [
    ['sb-w237435610', 'gas-station', 'OSM "Chevron" (fuel brand), Overture gas_station, 4.9 m kiosk (ticket)'],
    ['sb-w435845018', 'gas-station', 'OSM "Exxon", Overture gas_station x2, 5.3 m (ticket)'],
    ['sb-w120105966', 'gas-station', 'OSM "Shell", Overture gas_station, 4.8 m'],
    ['sb-w435569168', 'gas-station', 'OSM "Marathon", Overture gas_station x2, 6.9 m'],
    ['sb-w319274844', 'parking-garage', 'OSM "Lincoln Center Parking", 15.5 m deck (ticket)'],
    ['sb-w255402041', 'parking-garage', 'OSM "Pelican Garage Parking", 17.5 m (ticket)'],
    ['sb-w296949745', 'parking-garage', 'OSM "Municipal Garage No. 7", 5 levels, 21 m'],
    ['sb-w828252890', 'big-box', 'OSM "Target", Overture department_store, 3,608 m² (ticket)'],
    ['sb-w435513518', 'big-box', 'OSM "Macy\'s", Overture department_store, 4,434 m², 13.2 m'],
    ['sb-w827740921', 'condo-slab', 'OSM "The Waverly", 100.6 m on West Avenue (ticket)'],
    ['sb-w263066057', 'condo-slab', 'OSM "Flamingo Point", 99.3 m, 32 levels, residential land'],
    ['sb-w262990034', 'condo-slab', 'OSM "The Floridian Apartments", 97.7 m, 33 levels'],
    ['sb-w255402236', 'deco-lowrise', 'OSM "Cavalier Hotel", 1320 Ocean Drive, 12 m Deco hotel (ticket)'],
    ['sb-w435238971', 'civic', 'OSM "Temple Emanu-El" (synagogue)'],
    ['sb-w255427150', 'civic', 'OSM "Miami Beach Community Church", religious land use'],
    ['sb-w763447699', 'civic', 'OSM "Cuban Hebrew Congregation of Miami" (synagogue)'],
    ['sb-w255427251', 'civic', 'OSM "United States Post Office, Carl Fisher", Overture post_office'],
    ['sb-w589360337', 'landmark', 'OSM "Colony Theatre / Miami New Drama": reserved for #1275'],
    ['sb-w296949744', 'landmark', 'Miami Beach City Hall: landmarks.json miami-beach-city-hall'],
    ['sb-w120105960', 'deco-lowrise', 'OSM "Shell Shop": a shop, not a fuel station; 5.4 m South Beach low-rise'],
  ],
  'south-pointe': [
    ['sp-w117915438', 'condo-slab', 'OSM "Murano Grande at Portofino", 108.4 m, 37 levels'],
    ['sp-w117915448', 'condo-slab', 'OSM "Apogee South Beach", 83.8 m, 22 levels'],
    ['sp-w237435613', 'condo-slab', 'OSM "Murano", 119.6 m, 37 levels'],
    ['sp-w301920897', 'condo-slab', 'OSM "Continuum at South Beach II", 120.2 m, 37 levels'],
    ['sp-w637335326', 'condo-slab', '59.7 m, 18 levels, real estate agents only'],
    ['sp-w258423140', 'condo-slab', 'OSM "Rebecca Towers", 36 m, 13 levels, residential land'],
    ['sp-w258423137', 'condo-slab', 'OSM "Rebecca Towers", 35.4 m, 13 levels, residential land'],
    ['sp-w435577870', 'condo-slab', 'OSM "Ocean Place", 29.7 m, residential land'],
    ['sp-w117913336', 'condo-slab', 'OSM "Marriott Stanton South Beach", 34.2 m, 11 levels, beach resort slab'],
    ['sp-w100457586', 'condo-slab', 'OSM "Hilton Bentley Miami/South Beach", 31.6 m beach resort slab'],
    ['sp-w436038247', 'civic', 'OSM "Chabad in South Beach" (Jewish congregation)'],
    ['sp-w436106260', 'retail-strip', 'OSM "Citibank", Overture bank, 4.9 m on commercial land by a main street'],
    ['sp-w255394184', 'retail-strip', 'OSM "The Flower Bazaar", Overture flowers_and_gifts_store, 4.0 m'],
    ['sp-w435575710', 'deco-lowrise', 'Overture peruvian_restaurant, cafe, steakhouse; 6.9 m at 1st Street and Jefferson, off the car strips: a Deco-district shopfront (was retail-strip before the review\'s finding 2)'],
    ['sp-w436039728', 'deco-lowrise', 'Overture grocery_store x2, 6.9 m on Collins at 3rd: a Deco-district shopfront (was retail-strip before the review\'s finding 2)'],
    ['sp-w380861945', 'deco-lowrise', 'OSM "The Century Hotel", 7.6 m Ocean Drive hotel'],
    ['sp-w380861916', 'deco-lowrise', 'OSM "Ocean Five Hotel", 8.0 m Ocean Drive hotel'],
    ['sp-w263075233', 'deco-lowrise', 'OSM "The Balfour Hotel", 11.7 m, 3 levels'],
    ['sp-w321671542', 'shed', 'roof 2.4 m (LiDAR), 76 m²'],
    ['sp-w1191506268', 'sliver', '8 m² outline, under 3 m wide'],
  ],
  brickell: [
    ['bk-w294615924', 'gas-station', 'OSM "Shell", Overture gas_station, 4.6 m (ticket)'],
    ['bk-w294615956', 'gas-station', 'OSM "Shell", 4.6 m (the station\'s canopy beside the kiosk)'],
    ['bk-w708556100', 'parking-garage', 'OSM "Brickell View Terrace Garage", 38 m (ticket)'],
    ['bk-w690320350', 'civic', 'OSM "Saint Sophia Greek Orthodox Cathedral" (ticket)'],
    ['bk-r6713147', 'civic', 'OSM "First Presbyterian Church of Miami" (ticket)'],
    ['bk-w301894305', 'civic', 'OSM "Immanuel Evangelical Lutheran Church", religious land use'],
    ['bk-w319425175', 'big-box', 'OSM "Publix", Overture grocery_store, 2,851 m², 8.2 m (ticket)'],
    ['bk-w301821630', 'glass-tower', 'OSM "Bristol Tower", 114 m, 41 levels'],
    ['bk-w301821439', 'glass-tower', 'OSM "Skyline on Brickell", 101.1 m, 34 levels'],
    ['bk-w300753073', 'glass-tower', 'OSM "Axis at Brickell Village Tower 1", 122.1 m, 40 levels'],
    ['bk-w300247847', 'glass-tower', 'OSM "Sabadell Financial Center", 121.3 m, 31 levels'],
    ['bk-w117631363', 'glass-tower', 'OSM "Courts Brickell Key", 98.4 m, 34 levels (Brickell Key)'],
    ['bk-w300753330', 'retail-strip', 'OSM "McDonald\'s", Overture fast_food_restaurant, 5.0 m'],
    ['bk-w436038497', 'retail-strip', 'OSM "Wendy\'s", Overture fast_food_restaurant, 4.2 m'],
    ['bk-w255188196', 'retail-strip', 'OSM "CVS Pharmacy", Overture drugstore, 6.9 m'],
    ['bk-w933174532', 'landmark', 'Four Seasons Hotel Miami: landmarks.json four-seasons'],
    ['bk-w676817045', 'landmark', 'Panorama Tower: landmarks.json panorama-tower'],
    ['bk-w453577311', 'condo-slab', 'OSM "The Brickell Park", 33.7 m, 12 levels'],
    ['bk-w255188239', 'house', '5.3 m, 432 m², residential land use, no business'],
    ['bk-w643478413', 'shed', 'roof 2.4 m (LiDAR), 37 m²'],
  ],
  downtown: [
    ['dt-w435377588', 'civic', 'OSM "Firehouse 2" (ticket)'],
    ['dt-w435577886', 'civic', 'OSM "Trinity Cathedral"'],
    ['dt-w435520111', 'civic', 'OSM "Gesu Church"'],
    ['dt-w311357063', 'civic', 'OSM "Miami Fire / Rescue Station 1"'],
    ['dt-w294683752', 'civic', 'OSM "Miami-Dade County Public Library - Main Branch"'],
    ['dt-w373870718', 'civic', 'OSM "Wilkie D. Ferguson Jr. U.S. Courthouse", 68.6 m'],
    ['dt-w435883656', 'civic', 'OSM "Downtown Miami Charter School"'],
    ['dt-w454144113', 'big-box', 'OSM "Publix", Overture grocery_store, 6,976 m², 11.9 m'],
    ['dt-w436126218', 'parking-garage', 'OSM "Garage 1", 10 levels, 43.1 m'],
    ['dt-w467885101', 'parking-garage', 'OSM "MDC Garage- G2", 19.1 m'],
    ['dt-w311357059', 'parking-garage', 'OSM "Garage 3", 7 levels, 21.2 m'],
    ['dt-w454144067', 'retail-strip', 'OSM "Burger King", Overture burger_restaurant, 5.7 m'],
    ['dt-w467891272', 'retail-strip', 'OSM "Burger King", Overture burger_restaurant, 5.0 m'],
    ['dt-w467892168', 'retail-strip', 'OSM "Miami Discount Center", Overture discount_store, 6.6 m'],
    ['dt-w300232867', 'landmark', 'Miami Tower: landmarks.json miami-tower'],
    ['dt-w648127394', 'glass-tower', 'OSM "Square Station", 106.4 m, 34 levels'],
    ['dt-w995325724', 'glass-tower', 'OSM "Grand Station", 96.9 m'],
    ['dt-w435583666', 'industrial', 'OSM "Teco", 5.2 m on industrial land use'],
    ['dt-w1198194480', 'shed', 'OSM "Miami World Tower Parking Garage" but its LiDAR roof is 1.5 m: a surface lot structure'],
    ['dt-w435808658', 'sliver', '37 m², under 3 m wide'],
  ],
  outer: [
    ['ot-w268564864', 'port-shed', 'OSM "Cruise Terminal J" on PortMiami'],
    ['ot-w480955447', 'port-shed', 'OSM "Shed G" on PortMiami, 16,598 m²'],
    ['ot-w268564822', 'port-shed', 'OSM "Terminal 10" on PortMiami'],
    ['ot-w123899155', 'parking-garage', 'OSM "Garage G" on PortMiami, 13.1 m'],
    ['ot-w464464152', 'parking-garage', 'OSM "Garage K" on PortMiami, 35.9 m'],
    ['ot-w480955442', 'civic', 'OSM "Seaport / Port of Miami Fire Department Station 39"'],
    ['ot-r7078709', 'civic', 'OSM "Miami-Dade Fire Rescue Station 42" (Fisher Island)'],
    ['ot-r6463720', 'civic', 'OSM "Phillis Wheatley Elementary School"'],
    ['ot-w119562626', 'parking-garage', 'OSM "Dominion Tower Parking Garage", 22 m'],
    ['ot-w476755079', 'industrial', 'OSM "Central District Wastewater Treatment Plant", industrial land use (Virginia Key)'],
    ['ot-w468023505', 'glass-tower', 'OSM "Quantum on the Bay", 157.1 m (mainland Edgewater)'],
    ['ot-w927927331', 'glass-tower', 'OSM "Aria on the Bay", 161.8 m, 53 levels'],
    ['ot-w263075185', 'condo-slab', 'OSM "Nine Island Avenue", 73.6 m, 25 levels (Belle Isle)'],
    ['ot-w192648345', 'condo-slab', 'OSM "The Grand Venetian Condominium", 75.9 m (Belle Isle)'],
    ['ot-w435579208', 'retail-strip', 'OSM "Taco Bell", Overture fast_food_restaurant, 5.3 m'],
    ['ot-w435520037', 'retail-strip', 'OSM "McDonald\'s", Overture fast_food_restaurant, 6.1 m'],
    ['ot-w186505276', 'house', 'Star Island, 9.3 m, 782 m², residential land use'],
    ['ot-w601235973', 'house', 'Palm Island, 9.0 m, 314 m², residential land use'],
    ['ot-w640955778', 'house', 'Di Lido Island, 8.0 m, 428 m², residential land use'],
    ['ot-w435541446', 'civic', 'OSM "Select Specialty Hospital - Miami", Overture dialysis_clinic, 32.7 m'],
  ],
};

/**
 * Named checks added by the review of PR #1830, on top of the 100: each with the type (and where it matters the
 * variant) its own data and the review's decisions make evident. All must hold after overrides; the ones marked
 * `override` are typed by hand in kit-overrides.json (the reason is its note).
 */
const NAMED_CHECKS: readonly (readonly [id: string, type: KitType, variant: string | null, why: string])[] = [
  // Finding 1: Collins between 14th and 20th Street is the Deco district; R13 no longer turns it MiMo.
  ['sb-w435583521', 'deco-lowrise', null, 'Haddon Hall Hotel, 1500 Collins, 12 m: Deco (was R13 mimo)'],
  ['sb-w381111094', 'deco-lowrise', null, 'Tropics Hotel, 1550 Collins, 11.2 m: Deco (was R13 mimo)'],
  ['sb-w255410036', 'deco-lowrise', null, 'Nassau Suite Hotel, 1414 Collins, 14.7 m: Deco (was R13 mimo)'],
  ['sb-w255410012', 'deco-lowrise', null, 'The President Hotel, 1423 Collins, 15 m: Deco (was R13 mimo)'],
  ['sb-w433295494', 'deco-lowrise', null, 'Parisian Hotel, 1510 Collins, 14.4 m: Deco (was R13 mimo)'],
  ['sb-w381111140', 'deco-lowrise', null, 'Beach Plaza Hotel, 1401 Collins, 11.6 m: Deco (was R13 mimo)'],
  ['sb-w381126191', 'deco-lowrise', null, 'Dorset Hotel, 1720 Collins, 13.8 m: Deco (was R13 mimo)'],
  ['sb-w207940948', 'deco-lowrise', null, 'Gale South Beach, 1690 Collins, 17.1 m: Deco (was R13 mimo)'],
  ['sb-w263592318', 'deco-lowrise', 'deco', 'override: South Seas, 1751 Collins, 22.6 m roof just over R15'],
  ['sb-w590909927', 'mimo', 'hotel', 'override: the Nautilus (Lapidus, about 1950), MiMo'],
  ['sb-w207799793', 'mimo', 'hotel', 'override: the Ritz-Carlton, the former DiLido (Lapidus, 1953), MiMo'],
  // Finding 2: a South Beach hotel is never a retail strip, and a Deco-street shopfront is Deco commercial.
  ['sb-w255410017', 'deco-lowrise', null, 'Island House, Overture hotel, 7.5 m (was R12 retail-strip)'],
  ['sb-w255410083', 'deco-lowrise', null, 'Riviere South Beach Hotel (was R12 retail-strip)'],
  ['sb-w433295731', 'deco-lowrise', 'med-revival', 'Villa Paradiso Apartment Hotel: Mediterranean by name (was R12 retail-strip)'],
  ['sb-w481296589', 'deco-lowrise', null, 'The Loft Hotel, Overture lodging (was R12 retail-strip)'],
  ['sb-w255402029', 'deco-lowrise', null, 'Suites On South Beach, Overture service_apartment (was R12 retail-strip)'],
  ['sb-w936264331', 'deco-lowrise', null, 'Orchid House, Overture lodging (was R12 retail-strip)'],
  ['sb-w435568881', 'deco-lowrise', null, 'The Cove Hotel, Overture hotel (was R12 retail-strip)'],
  ['sp-w435568127', 'deco-lowrise', null, 'Life House, South of Fifth, Overture hotel and resort (was R12 retail-strip)'],
  ['sb-w350186361', 'deco-lowrise', 'commercial', 'bars and a club on Washington Avenue, 5.4 m: a Deco shopfront (was R12 retail-strip)'],
  ['sb-w589360394', 'deco-lowrise', 'commercial', 'clothing stores on Lincoln Road, 7.3 m: a Deco shopfront (was R12 retail-strip)'],
  ['sb-w290515377', 'retail-strip', null, 'CVS Pharmacy, 5.1 m on Alton Road: a car-strip shop stays a retail strip'],
  // Finding 3: hotels are not big boxes.
  ['sb-w263592315', 'deco-lowrise', null, 'Kimpton Surfcomber Hotel, 13.2 m, 3,169 m² (was R10 big-box)'],
  ['ot-w192637335', 'mimo', 'hotel', 'override: The Standard Spa, the former Lido Spa Hotel (was R10 big-box)'],
  ['sb-w258423133', 'big-box', null, 'override: Fifth & Alton shopping centre, 10,989 m², 22.6 m (was R16 condo-slab)'],
  ['ot-w117926314', 'big-box', null, 'override: Jungle Island\'s pavilion, kept as a big low hall (an attraction; note in kit-overrides.json)'],
  // Finding 4: the mainland's three-to-five-storey blocks are slabs; R17 is never a seeded Deco look off the beach.
  ['ot-w414051391', 'condo-slab', null, 'El Bosque Condominium, 14.8 m, 5 levels (was R17 med-revival)'],
  ['bk-w301895793', 'condo-slab', null, '1550 Brickell Apartments, 13.7 m, 5 levels (was R17)'],
  ['bk-w301895795', 'condo-slab', null, '1550 Brickell Apartments, 13.8 m, 5 levels: flats by name, whatever offices register there (was R17)'],
  // Finding 5: one home office doesn't stop a house.
  ['bk-w637612755', 'house', null, '4.6 m, 212 m², one Overture service/unknown (was R17)'],
  ['bk-w435530357', 'house', null, 'one Overture IT service (was R17)'],
  ['ot-w435740604', 'house', null, 'one Overture home-cleaning office (was R17)'],
  // Finding 8: names and places.
  ['dt-r6719143', 'civic', 'generic', 'Chapman Partnership for the Homeless (was R17)'],
  ['dt-w648250278', 'civic', 'school', 'Frederick Douglas Head Start (was R17)'],
  ['dt-w435747992', 'civic', 'church', 'Mt. Olivette (Baptist church; was R17)'],
  ['dt-w436108156', 'civic', 'generic', 'The Black Archives Historic Lyric Theater (was R17)'],
  ['bk-w435848803', 'civic', 'generic', 'General Consulate of Haiti in Miami (was R17)'],
  ['dt-w295992889', 'industrial', 'warehouse', 'Joseph Bryant Metromover Maintenance Facility (was R17)'],
  ['bk-w300210405', 'office-midrise', null, '20.5 m, its places mostly offices and health-care suites (was R16 condo-slab)'],
  ['dt-w467885103', 'retail-strip', null, 'jewellery store, 7.51 m: inside the retail line\'s tolerance (was R17)'],
  ['sb-w1180320017', 'condo-slab', null, 'override: Five Park, a tower finished after the 2021 LiDAR (register: height disagrees with type)'],
  // Second review (#1830), 1: civic by name has a height cap; the medical campus is not a school.
  ['dt-w995419557', 'glass-tower', null, 'Museum Tower, 104.8 m of offices: "museum" in a tower\'s name is not civic (was R06 civic)'],
  ['dt-w454144078', 'retail-strip', null, 'Museum Club, a 5.2 m bar (was R06 civic)'],
  ['ot-w119562630', 'glass-tower', null, 'Dominion Tower, a 61 m office tower on university land (was R06 civic/school)'],
  ['dt-w435378909', 'civic', 'generic', 'C. Clyde Atkins U.S. Courthouse, 52.3 m: a courthouse stays civic at any height'],
  ['dt-w436121828', 'civic', 'generic', 'Miami-Dade Children\'s Courthouse, 68.2 m: a courthouse stays civic at any height'],
  ['ot-w119562095', 'civic', 'generic', 'Bascom Palmer Eye Institute, UM/Jackson medical campus: not a school (was civic/school)'],
  ['ot-w119562640', 'civic', 'generic', 'Diabetes Research Institute, medical campus: not a school (was civic/school)'],
  ['ot-w119562092', 'civic', 'generic', 'Biomedical Research Institute, 50.5 m, medical campus: not a school (was civic/school)'],
  ['ot-w119558740', 'civic', 'generic', 'Highland Professional Building, medical offices on hospital land: generic civic'],
  ['dt-w301237024', 'civic', 'generic', 'FPL Solar Amphitheater at Bayfront Park: an amphitheatre is civic (was R16 office-midrise)'],
  // 3: overrides.
  ['sb-w917757542', 'deco-lowrise', 'deco', 'Dream South Beach (the Tudor and Palmer House, Deco hotels), 15 m: Deco by the rules'],
  ['sb-w276999175', 'deco-lowrise', 'deco', 'override: the Albion, a 1939 Streamline hotel, 23.1 m (was R16 condo-slab)'],
  ['dt-w170175390', 'retail-strip', null, 'override: Bayside Marketplace, a festival market (was R10 big-box)'],
  ['dt-w170175386', 'retail-strip', null, 'override: Bayside Marketplace, a festival market (was R10 big-box)'],
  ['dt-w435883368', 'civic', 'generic', 'override: the downtown post office (was R10 big-box)'],
  ['bk-w1033893768', 'office-midrise', null, 'override: 13.9 m law offices (was R10 big-box)'],
  ['sb-w564987068', 'deco-lowrise', 'commercial', 'override: Lincoln-Drexel Building, Lincoln Road shopfronts (was R14 mimo)'],
  ['sb-w120106698', 'deco-lowrise', 'commercial', 'override: Lincoln Road shopfronts (was R14 mimo)'],
  // 4: living places are a share; self storage is a warehouse at any height.
  ['bk-w483321957', 'office-midrise', null, '35.9 m on Brickell Avenue, one lodging listing among 12 office places (was R16 condo-slab)'],
  ['bk-w708556109', 'industrial', 'warehouse', '28.8 m, two Overture self_storage_facility places (was R16 office-midrise)'],
  // 5: walk-up apartments on residential land.
  ['bk-w301890959', 'condo-slab', null, '11.8 m, 785 m², residential land in Brickell West, no places: a walk-up block (was R17)'],
  // 6: no house with shops or food on residential land.
  ['dt-w435537451', 'retail-strip', null, 'Jackson Soul Food, 3.9 m on residential land (was R11 house)'],
  ['dt-w435740499', 'deco-lowrise', 'commercial', 'six beauty salons, 8.8 m on residential land (was R11 house)'],
  ['dt-w435531483', 'retail-strip', null, 'a grocery and salons on residential land (was R11 house)'],
  ['dt-w435569235', 'retail-strip', null, 'a nail salon and a hair-supply store on residential land (was R11 house)'],
  ['dt-w435539775', 'retail-strip', null, 'a grocery on residential land (was R11 house)'],
  ['dt-w435809466', 'retail-strip', null, 'a farmers market on residential land (was R11 house)'],
  ['bk-w637612978', 'deco-lowrise', 'commercial', 'a cafe and a rental office on residential land (was R11 house)'],
  ['bk-w637613635', 'retail-strip', null, 'a pet-sitting shop on residential land (was R11 house)'],
  // 7: Alton Road's east side is on the car strip.
  ['sb-w255449482', 'retail-strip', null, 'Walgreens, 24 m from Alton Road\'s centreline (was R15 Deco commercial)'],
  ['sb-w771508669', 'retail-strip', null, 'convenience store and restaurant, Alton Road east side, 28 m (was R15)'],
  ['sb-w771516684', 'retail-strip', null, 'shops and a club, Alton Road east side, 35 m (was R15)'],
  ['sb-w255394264', 'retail-strip', null, 'lounge and laundromat, Alton Road east side, 32 m (was R15)'],
  ['sb-w560720735', 'retail-strip', null, 'cafes and a garden store, Alton Road east side, 27 m (was R15)'],
  ['sb-w255410028', 'retail-strip', null, 'salon and day spa, Alton Road east side, 22 m (was R15)'],
  // 8: a beach shop row off the car strips is not a big box.
  ['sb-w435845916', 'deco-lowrise', 'commercial', '3,380 m² row of shops, 6.9 m, Washington Avenue at 15th Street (was R10 big-box)'],
  // 9: R14 skips shopfronts and theatres.
  ['sb-w435847945', 'deco-lowrise', null, 'a movie theatre and offices, 9.8 m on retail land (was R14 mimo)'],
  ['sb-w475940198', 'deco-lowrise', null, 'a hardware store and dry cleaner, 12.9 m on retail land (was R14 mimo)'],
  ['sb-w769784594', 'deco-lowrise', null, 'a florist and language schools, 9.6 m on retail land (was R14 mimo)'],
  // 10: Fisher Island and South Pointe's named modern buildings.
  ['ot-w480877656', 'deco-lowrise', 'med-revival', 'Fisher Island club building, 13 m: Mediterranean revival (was R16 office-midrise)'],
  ['ot-w151070594', 'deco-lowrise', 'med-revival', 'Fisher Island club building, 13.4 m: Mediterranean revival (was R16 office-midrise)'],
  ['sp-w263075194', 'condo-slab', null, 'Ilona Lofts, 16.3 m: a modern loft building, era 2000- (was R15 Deco 1920-45)'],
  ['sp-w435809523', 'condo-slab', null, 'Armitage Condo, 15.2 m, era 2000- (was R15 Deco)'],
  ['sp-w435388022', 'condo-slab', null, 'Absolut Lofts, 14.4 m, era 2000- (was R15 Deco)'],
  ['sp-w828252898', 'condo-slab', null, 'override: Louver House, a boutique condo of about 2018 (was R15 Deco)'],
  ['sp-w828252897', 'condo-slab', null, 'Urbanica Euclid, a modern hotel brand, 16.6 m (was R15 Deco)'],
  ['sb-w917742178', 'condo-slab', null, 'Courtyard Miami Beach South Beach, 19.8 m (was R15 Deco)'],
  ['sb-w586107955', 'condo-slab', null, 'Residence Inn Miami Beach South Beach, 19 m, 5 levels (was R15 Deco)'],
  ['sb-w380861906', 'condo-slab', null, 'Marriott Vacation Club Pulse, 15.7 m (was R15 Deco)'],
  ['sb-w435807813', 'condo-slab', null, 'Crowne Plaza South Beach - Z Ocean Hotel, 17.1 m (was R15 Deco)'],
];

describe('kit classifier (#1348)', () => {
  it('has exactly the ticket\'s types, eras and variants, and one rule table in the shared rule order', () => {
    expect([...KIT_TYPES]).toEqual(['landmark', 'shed', 'sliver', 'deco-lowrise', 'mimo', 'condo-slab', 'office-midrise', 'glass-tower', 'house', 'retail-strip', 'big-box', 'gas-station', 'parking-garage', 'industrial', 'port-shed', 'civic']);
    expect([...KIT_ERAS]).toEqual(['1920-45', '1946-69', '1970-99', '2000-', 'unknown']);
    expect(KIT_TYPE_VARIANTS['deco-lowrise']).toEqual(['deco', 'med-revival', 'commercial']);
    expect(KIT_TYPE_VARIANTS.mimo).toEqual(['hotel', 'apartment']);
    expect(KIT_TYPE_VARIANTS['condo-slab']).toEqual(['balcony-band', 'ribbon']);
    expect(KIT_TYPE_VARIANTS['office-midrise']).toEqual(['punched', 'ribbon']);
    expect(KIT_TYPE_VARIANTS.house).toEqual(['med-revival', 'ranch', 'mid-century', 'modern-white', 'duplex']);
    expect(KIT_TYPE_VARIANTS.civic).toEqual(['school', 'church', 'fire-station', 'generic']);
    expect(KIT_TYPE_VARIANTS.industrial).toEqual(['warehouse', 'boatyard']);
    // The rule names' encoding is append only: the first round's 18, then this round's three.
    expect([...KIT_RULES]).toEqual([
      'R01-landmark', 'R02-shed', 'R03-sliver', 'R04-parking', 'R05-fuel', 'R06-civic', 'R07-port', 'R08-industrial', 'R09-tower', 'R10-big-box', 'R11-house',
      'R12-retail-strip', 'R13-mimo-collins', 'R14-mimo-slab', 'R15-deco', 'R16-slab', 'R17-lowrise-fallback', 'override', 'part-podium', 'R15a-beach-modern', 'R16a-walkup',
    ]);
    // One rule table, first match wins, in this order (R15a before R14, R16a between R16 and R17); `override` and
    // `part-podium` are set outside the table.
    expect(KIT_RULE_TABLE.map((r) => r.name)).toEqual([
      'R01-landmark', 'R02-shed', 'R03-sliver', 'R04-parking', 'R05-fuel', 'R06-civic', 'R07-port', 'R08-industrial', 'R09-tower', 'R10-big-box', 'R11-house',
      'R12-retail-strip', 'R13-mimo-collins', 'R15a-beach-modern', 'R14-mimo-slab', 'R15-deco', 'R16-slab', 'R16a-walkup', 'R17-lowrise-fallback',
    ]);
  });

  it('types every record and every part, with a rule from the rule table and a variant of its type (coverage, AC7)', () => {
    expect(result.buildings).toHaveLength(inputs.buildings.length);
    expect(result.parts).toHaveLength(inputs.parts.length);
    for (const r of [...result.buildings, ...result.parts]) {
      expect(KIT_RULES, r.id).toContain(r.rule);
      expect(KIT_ERAS, r.id).toContain(r.era);
      const variants = KIT_TYPE_VARIANTS[r.type] as readonly string[];
      if (variants.length) expect(variants, `${r.id} ${r.type}`).toContain(r.variant);
      else expect(r.variant, r.id).toBeNull();
    }
    // Counts, for the PR and the docs.
    const counts = readKitFile().meta.counts as { types: Record<string, number>; districts: Record<string, Record<string, number>> };
    console.log(`kit types (${result.buildings.length} footprints, ${result.parts.length} parts):`, JSON.stringify(counts.types));
    for (const [d, c] of Object.entries(counts.districts)) console.log(`  ${d}: ${JSON.stringify(c)}`);
  });

  it('types every landmark footprint, hero, station and reserved footprint `landmark` (R01), parts of a landmark too', () => {
    const lm = readLocal<{ items: { key: string; buildingId?: string | null; buildingIds?: string[] | null }[] }>('landmarks.json');
    for (const l of lm.items) {
      for (const id of [l.buildingId, ...(l.buildingIds ?? [])]) {
        if (id && buildingIds.has(id)) expect(byId.get(id)?.type, `${l.key} ${id}`).toBe('landmark');
      }
    }
    // Hand-built heroes; Ocean Drive's generic frontage records stand in for the kit and keep their kit type.
    for (const id of MIAMI_HERO_IDS) if (!FRONTAGE.has(id)) expect(byId.get(id)?.type, id).toBe('landmark');
    for (const r of inputs.overrides.reserved) expect(byId.get(r.id)?.type, r.id).toBe('landmark');
    for (const p of inputs.parts) if (p.buildingId && byId.get(p.buildingId)?.type === 'landmark') expect(byId.get(p.id)?.type, p.id).toBe('landmark');
  });

  it('gives a LiDAR trace that extends an OSM building that building\'s kit (#1337 extends)', () => {
    const traces = inputs.buildings.filter((b) => b.extends);
    expect(traces.length).toBeGreaterThan(100);
    for (const t of traces) {
      const a = byId.get(t.id)!;
      const b = byId.get(t.extends!)!;
      expect([a.type, a.era, a.variant, a.rule], t.id).toEqual([b.type, b.era, b.variant, b.rule]);
    }
  });

  it('types a tower part standing in a podium by R09, a podium part under a tower `part-podium`, and every other part as its building', () => {
    const roofOf = new Map(inputs.buildings.map((b) => [b.id, b.roofM]));
    let podiums = 0;
    for (const p of inputs.parts) {
      const rec = byId.get(p.id)!;
      const parent = p.buildingId ? byId.get(p.buildingId) : undefined;
      if (!parent || rec.rule === 'override') continue;
      const roof = p.roofM ?? 0;
      const podium = parent.rule === 'R09-tower' && roof < KIT_THRESHOLDS.towerRoofM && roof < KIT_THRESHOLDS.podiumMaxShare * roofOf.get(p.buildingId!)!;
      if (podium) {
        // #1830 review: never curtain wall; offices or flats, the tower's era, and its own rule so the tower kit can tell it from the shaft.
        podiums++;
        expect(rec.rule, p.id).toBe('part-podium');
        expect(['office-midrise', 'condo-slab'], p.id).toContain(rec.type);
        expect(rec.era, p.id).toBe(parent.era);
      } else if (rec.rule === 'R09-tower' && parent.rule !== 'R09-tower') expect(roof, p.id).toBeGreaterThanOrEqual(KIT_THRESHOLDS.towerRoofM);
      else expect([rec.type, rec.variant], p.id).toEqual([parent.type, parent.variant]);
      expect(rec.type === 'glass-tower' && roof < KIT_THRESHOLDS.towerRoofM && roof < KIT_THRESHOLDS.podiumMaxShare * roofOf.get(p.buildingId!)!, `${p.id}: a podium typed glass-tower`).toBe(false);
    }
    expect(podiums).toBeGreaterThan(40);
    // The review's examples: low podium parts under glass towers.
    for (const id of ['pt-w1105389924', 'pt-w1105662614', 'pt-w992921582']) expect([byId.get(id)?.rule, byId.get(id)?.type === 'glass-tower'], id).toEqual(['part-podium', false]);
    // A courthouse's tower-height parts stay civic (the Wilkie D. Ferguson Jr. Courthouse's 61 m wings).
    for (const id of ['pt-w1105389932', 'pt-w1105389933', 'pt-w1105389934', 'pt-w1105389935']) expect(byId.get(id)?.type, id).toBe('civic');
  });

  it('scores at least 95 of the 100 spot checks on the rules alone, and all 100 with the overrides (AC6)', () => {
    const rows = Object.entries(SPOT_CHECKS).flatMap(([d, list]) => list.map((row) => ({ d, row })));
    expect(rows).toHaveLength(100);
    for (const [d, list] of Object.entries(SPOT_CHECKS)) {
      expect(list, d).toHaveLength(20);
      for (const [id] of list) expect(inputs.buildings.find((b) => b.id === id)?.district, id).toBe(d);
    }
    expect(new Set(rows.map((r) => r.row[0])).size).toBe(100);
    const misses = rows.filter(({ row: [id, type] }) => result.byRules.get(id)?.type !== type).map(({ row: [id, type, why] }) => `${id}: want ${type}, rules give ${result.byRules.get(id)?.type} (${result.byRules.get(id)?.rule}); ${why}`);
    console.log(`kit spot checks: ${100 - misses.length}/100 on the rules alone${misses.length ? `; misses:\n  ${misses.join('\n  ')}` : ''}`);
    expect(misses.length).toBeLessThanOrEqual(5);
    for (const { row: [id, type, why] } of rows) expect(byId.get(id)?.type, `${id} (${why})`).toBe(type);
  });

  it('passes every named check the review added (after overrides), the rule-typed ones on the rules alone', () => {
    expect(new Set(NAMED_CHECKS.map((c) => c[0])).size).toBe(NAMED_CHECKS.length);
    const base = new Set(Object.values(SPOT_CHECKS).flat().map((r) => r[0]));
    for (const [id, type, variant, why] of NAMED_CHECKS) {
      expect(buildingIds.has(id), id).toBe(true);
      expect(base.has(id), `${id} is already a spot check`).toBe(false);
      const rec = byId.get(id)!;
      expect(rec.type, `${id} (${why})`).toBe(type);
      if (variant !== null) expect(rec.variant, `${id} (${why})`).toBe(variant);
      if (why.startsWith('override:')) expect(rec.rule, id).toBe('override');
      else {
        expect(rec.rule, `${id} should be typed by the rules`).not.toBe('override');
        expect(result.byRules.get(id)!.type, id).toBe(type);
      }
    }
    console.log(`kit named checks: ${NAMED_CHECKS.length}/${NAMED_CHECKS.length} (${NAMED_CHECKS.filter((c) => c[3].startsWith('override:')).length} by override)`);
  });

  it('keeps the review\'s decisions as properties of the whole table (#1830 review)', () => {
    const feat = new Map(features.map((f) => [f.id, f]));
    for (const r of result.byRules.values()) {
      const f = feat.get(r.id)!;
      // 1: R13's line is north of every footprint the present data has.
      expect(r.rule, r.id).not.toBe('R13-mimo-collins');
      // 2: a South Beach or South Pointe retail strip is on a car-strip street, never a hotel.
      if (f.beach && r.type === 'retail-strip') expect(f.carStripM, r.id).toBeLessThanOrEqual(KIT_THRESHOLDS.carStripM);
      // Second review, 1: a civic type by a plain civic name (museum, theatre, church...) only up to the civic roof; a
      // taller civic building is a courthouse, hospital or school by name, or on civic land, and never a "Tower" or "Club".
      if (r.type === 'civic' && f.roofM > KIT_THRESHOLDS.civicPlaceMaxRoofM) expect(/courthouse|hospital|school|academy|college|university/i.test(f.name) || ['school', 'college', 'university', 'religious', 'hospital', 'clinic'].includes(f.landuse ?? ''), r.id).toBe(true);
      if (r.type === 'civic') expect(f.name, r.id).not.toMatch(/\b(tower|club)\b/i);
      // 6: a mainland house has no shop, food, bank or lodging place (the islands' homes keep their own test: a stray listing there is a home business).
      if (r.type === 'house' && f.island === null) expect(f.places.some((p) => ['cafe', 'restaurant', 'fast-food', 'bar', 'grocery', 'bank', 'hotel-lobby', 'salon', 'fashion', 'pharmacy'].includes(p.storefront)), r.id).toBe(false);
      // 9: a MiMo apartment block has no shop or venue and doesn't front Lincoln Road, Washington Avenue or Collins.
      if (r.rule === 'R14-mimo-slab') expect(f.shopStreetM, r.id).toBeGreaterThan(KIT_THRESHOLDS.shopStreetM);
      // 5: walk-ups are off the beach and the islands, on residential land.
      if (r.rule === 'R16a-walkup') expect([f.beach, f.island, f.landuse], r.id).toEqual([false, null, 'residential']);
      // 10: Fisher Island is never offices.
      if (f.island === 'fisher-island') expect(r.type, r.id).not.toBe('office-midrise');
      // 4: the fallback is commercial, Mediterranean revival only on Fisher Island; no seeded Deco off the beach.
      if (r.rule === 'R17-lowrise-fallback') expect(r.variant, r.id).toBe(f.island === 'fisher-island' ? 'med-revival' : 'commercial');
      if (!f.beach && r.type === 'deco-lowrise' && r.rule !== 'override') expect(r.variant, r.id).not.toBe('deco');
      // 4: four mapped storeys off the beach are never the low-rise fallback.
      if (!f.beach && (f.levels ?? 0) >= 4) expect(r.rule, r.id).not.toBe('R17-lowrise-fallback');
    }
    // R13 still types a MiMo hotel north of its line (the north extension's Collins).
    const r13 = KIT_RULE_TABLE.find((x) => x.name === 'R13-mimo-collins')!;
    const hotel = features.find((f) => f.id === 'sb-w435583521')!;
    expect(r13.test({ ...hotel, z: -2500 })).toEqual({ type: 'mimo', era: '1946-69', variant: 'hotel' });
    expect(r13.test(hotel)).toBeNull();
    // 2: a South Beach hotel is never a retail strip, even a low one with shops on a car strip.
    const r12 = KIT_RULE_TABLE.find((x) => x.name === 'R12-retail-strip')!;
    const shop = features.find((f) => f.id === 'sb-w290515377')!;
    expect(r12.test(shop)?.type).toBe('retail-strip');
    expect(r12.test({ ...shop, name: 'Shore Hotel' })).toBeNull();
    expect(r12.test({ ...shop, carStripM: Infinity })).toBeNull();
    // Second review, 4: one lodging listing among a dozen offices doesn't make flats; a quarter does.
    const r16 = KIT_RULE_TABLE.find((x) => x.name === 'R16-slab')!;
    const offices = features.find((f) => f.id === 'bk-w483321957')!;
    expect(r16.test(offices)?.type).toBe('office-midrise');
    const lodgingPlace = offices.places.find((p) => p.storefront === 'hotel-lobby')!;
    expect(r16.test({ ...offices, places: [...offices.places, lodgingPlace, lodgingPlace, lodgingPlace] })?.type).toBe('condo-slab');
    // 8: a low row of beach shops off the car strips is not a big box; on a car strip it can be.
    const r10 = KIT_RULE_TABLE.find((x) => x.name === 'R10-big-box')!;
    const shops = features.find((f) => f.id === 'sb-w435845916')!;
    expect(r10.test(shops)).toBeNull();
    expect(r10.test({ ...shops, carStripM: 10 })?.type).toBe('big-box');
    // 1: a museum name types a low building, not a tower or a club.
    const r06 = KIT_RULE_TABLE.find((x) => x.name === 'R06-civic')!;
    const tower = features.find((f) => f.id === 'dt-w995419557')!;
    expect(r06.test(tower)).toBeNull();
    expect(r06.test({ ...tower, name: 'Museum', roofM: 20 })?.type).toBe('civic');
    expect(r06.test({ ...tower, name: 'Federal Courthouse' })?.type).toBe('civic');
  });

  it('gives every override a note saying why', () => {
    for (const [id, o] of Object.entries(inputs.overrides.overrides)) expect(o.note?.trim().length ?? 0, id).toBeGreaterThan(20);
  });

  it('applies overrides after the rules (rule `override`) and rejects an unknown id, type, variant or colour (AC5)', () => {
    const doc = JSON.parse(readFileSync(join(MIAMI_DATA_DIR, 'kit-overrides.json'), 'utf8')) as KitOverridesDoc;
    expect(doc.meta.frame).toBe('packet-local');
    for (const [id, o] of Object.entries(doc.overrides)) {
      expect(buildingIds.has(id) || inputs.parts.some((p) => p.id === id), `override ${id} is not in buildings.json`).toBe(true);
      expect(() => checkOverride(id, o)).not.toThrow();
      if (o.type) expect(KIT_TYPES).toContain(o.type);
      expect(byId.get(id)?.rule, id).toBe('override');
    }
    for (const r of doc.reserved) expect(buildingIds.has(r.id), `reserved ${r.id} is not in buildings.json`).toBe(true);
    const base: KitRecord = { id: 'x', type: 'deco-lowrise', era: '1920-45', variant: 'deco', rule: 'R15-deco' };
    expect(applyOverride(base, { type: 'mimo', variant: 'hotel', tint: '#AABBCC' })).toEqual({ id: 'x', type: 'mimo', era: '1920-45', variant: 'hotel', rule: 'override', tint: '#aabbcc' });
    expect(applyOverride(base, { type: 'civic' }).variant).toBe('school');
    expect(applyOverride(base, { era: '1946-69' })).toMatchObject({ type: 'deco-lowrise', variant: 'deco', era: '1946-69', rule: 'override' });
    expect(() => applyOverride(base, { type: 'castle' as KitType })).toThrow(/not a KitType/);
    expect(() => applyOverride(base, { variant: 'hotel' })).toThrow(/not a variant/);
    expect(() => applyOverride(base, { tint: 'pink' })).toThrow(/colour/);
    expect(() => applyOverride(base, { storefront: 'castle' })).toThrow(/storefront/);
  });

  it('never lists a footprint as both reserved and a landmark already (AC4: remove the entry when its ticket lands)', () => {
    for (const r of inputs.overrides.reserved) expect(inputs.landmarkIds.get(r.id), `${r.id} is reserved and ${inputs.landmarkIds.get(r.id)}`).toBeUndefined();
    expect(new Set(inputs.overrides.reserved.map((r) => r.id)).size).toBe(inputs.overrides.reserved.length);
  });

  it('is pure: the same inputs give byte-identical output, and seeded variants come from the id alone (AC10)', () => {
    const again = loadKitInputs();
    expect(kitText(again)).toBe(kitText(inputs));
    expect(kitSeed('sb-w1', 'deco')).toBe(kitSeed('sb-w1', 'deco'));
    expect(kitSeed('sb-w1', 'deco')).not.toBe(kitSeed('sb-w2', 'deco'));
    const src = readFileSync(join(__dirname, 'kit-classify.ts'), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    expect(src).not.toMatch(/Math\.random|Date\.now|new Date/);
  });

  it(`keeps assets/miami/kit.json current (run ${KIT_COMMAND})`, () => {
    expect(readFileSync(KIT_FILE, 'utf8') === kitText(inputs), `assets/miami/kit.json is stale: run ${KIT_COMMAND}`).toBe(true);
    const file = readKitFile();
    expect(file.meta.frame).toBe('packet-local');
    expect(file.items.map((r) => r.id)).toEqual(inputs.buildings.map((b) => b.id));
    expect(file.parts.map((r) => r.id)).toEqual(inputs.parts.map((p) => p.id));
  });

  it('lists every R17-lowrise-fallback id in docs/miami/approximations.md (its generated block is current)', () => {
    const register = readFileSync(KIT_REGISTER_FILE, 'utf8');
    expect(kitRegister(readFileSync(KIT_FILE, 'utf8'), register) === register, `the R17 block is stale: run ${KIT_COMMAND}`).toBe(true);
    for (const r of [...result.buildings, ...result.parts]) if (r.rule === 'R17-lowrise-fallback') expect(register.includes(` ${r.id}`), r.id).toBe(true);
  });
});

describe('kit fabric stays solid (SPEC-13-6, adjusted for F6 #1574)', () => {
  // The ticket's AC8 ("no footprint typed anything but landmark registers destruction chunks") predates F6, which made
  // every polygon building but the heroes destructible (docs/miami/ARCHITECTURE.md section 9). What still holds, and is
  // checked here: the kit type decides how a footprint is dressed, never whether it can be destroyed.
  const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);

  it('leaves the destructible flag to the hero list: every hero is typed landmark, and no kit type changes a flag', () => {
    for (let b = 0; b < d.ids.length; b++) {
      const id = d.ids[b]!;
      expect(d.destructible[b], id).toBe(MIAMI_HERO_IDS.has(id) ? 0 : 1);
      if (!d.destructible[b] && !FRONTAGE.has(id)) expect(byId.get(id)?.type, id).toBe('landmark');
    }
    for (const b of inputs.buildings) if (b.destructible === false && !FRONTAGE.has(b.id)) expect(byId.get(b.id)?.type, b.id).toBe('landmark');
  });

  it('ships no destruction field in the kit table, and no destruction code reads the kit', () => {
    expect(MIAMI_KIT_COLUMNS.map((c) => c.name).filter((n) => /destruct|chunk|fracture/i.test(n))).toEqual([]);
    const shared = join(__dirname, '../../../packages/shared/src');
    for (const f of ['destruction.ts', 'world/miami/poly-source.ts', 'world/miami/poly-fracture.ts', 'world/miami/test-block.ts', 'world/miami/blockout.ts']) {
      expect(readFileSync(join(shared, f), 'utf8'), f).not.toMatch(/from '\.\/kit'|world\/miami\/kit'|kit-classify|kit\.json/);
    }
  });

  it('adds no MI2 kit-district chunks for any real footprint: Miami\'s kit districts hold only the test block', () => {
    const miami = withMiamiTestBlock(CITY_WITH_BASE).buildings.filter((b) => b.district);
    expect(miami.length).toBeGreaterThan(0);
    for (const b of miami) {
      expect(b.id, b.id).toMatch(/^miami-test-/);
      expect(byId.has(b.id), b.id).toBe(false);
    }
  });
});
