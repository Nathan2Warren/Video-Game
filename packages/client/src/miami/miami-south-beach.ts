import { miamiGroundY } from '@game/shared';
import { marinaLayout } from '@game/shared/miami-crossings-code';
import { LIFEGUARD_MODEL } from '../beach-view';
import { buildMarina } from './district-marina';
import { buildRoads } from './district-roads';
import type { DistrictPlan } from './district';
import { compactCinema } from './lincoln-low';
import { LincolnView } from './lincoln-view';
import { HeroDistricts } from './hero-districts';
import { StationsView } from './stations-view';
import { RescueHqView } from './rescue-hq-view';
import { WEIGHT_MODEL } from './lummus-weights';
import { LummusView } from './lummus-view';
import { OceanDriveLife } from './ocean-drive-life';
import { oceanDrivePalms } from './ocean-drive-palms';
import { OceanDriveStreetView } from './ocean-drive-street-view';
import { SouthBeachCafesView } from './espanola-view';
import { OCEAN_DRIVE_CAFE_MODEL } from './ocean-drive-cafes-view';

export const plan: DistrictPlan = {
  id: 'south-beach',
  palmLights: oceanDrivePalms,
  models: [LIFEGUARD_MODEL, WEIGHT_MODEL, 'boat-speedboat', 'boat-rib', OCEAN_DRIVE_CAFE_MODEL],
  *build(d) {
    d.addStreets();
    if (d.options.kit.deco) {
      // (On the ground, as their colliders stand: blockout-physics.ts heroOnGround.)
      const field = d.options.field;
      d.heroes = new HeroDistricts(
        { ...d.options.kit.deco, groundField: field }, undefined, (work) => d.track(work), undefined,
        field ? (x, z) => miamiGroundY(x, z, field) : undefined,
        d.options.kit.deco.tier === 'low' ? compactCinema : undefined,
      );
      d.group.add(d.heroes.group);
      yield;
    }
    d.stations = new StationsView(d.options.assets, d.options.trees.profile, undefined, d.options.field);
    d.group.add(d.stations.group);
    yield;
    d.rescue = new RescueHqView(d.options.field);
    d.group.add(d.rescue.group);
    yield;
    d.lummus = new LummusView(d.options.field, d.options.trees.profile, undefined, d.options.assets);
    d.lummus.attachRestrooms(d.options.root);
    d.group.add(d.lummus.group);
    yield;
    // Ocean Drive's cross-section: parking, separator, green cycle lane, crossings (#1451).
    d.oceanDrive = new OceanDriveStreetView(d.options.field, d.options.kit.asphalt);
    d.group.add(d.oceanDrive.group);
    yield;
    // The hotels' sidewalk café terraces on its west side (#1449).
    d.cafes = new SouthBeachCafesView(d.options.field, d.options.trees.profile, d.options.assets);
    d.track(d.cafes.ready);
    d.group.add(d.cafes.group);
    yield;
    if (d.options.crowd) {
      d.life = new OceanDriveLife(d.options.field, d.options.trees.profile.crowd.limit, d.options.impacts?.street);
      d.options.crowd.life = d.life;
      d.group.add(d.life.props.group);
      yield;
    }
    d.lincoln = new LincolnView();
    d.group.add(d.lincoln.group);
    yield* d.lincoln.build(d);
    buildMarina(d, marinaLayout());
    yield;
    // Miami Beach's canal bridges and the Alton Road flyover (district-roads.ts roadDistrict).
    yield* buildRoads(d);
  },
};
