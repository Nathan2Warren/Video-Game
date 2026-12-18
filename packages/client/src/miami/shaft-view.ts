import * as THREE from 'three/webgpu';
import { abs, atan, attribute, cameraPosition, clamp, color, dot, float, floor, Fn, fract, frontFacing, fwidth, hash, If, length, max, min, mix, mx_noise_float, normalGeometry, positionWorld, select, sin, smoothstep, step, time, uint, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';
import type { MiamiBlockout } from '@game/shared';
import { SHAFT_PARAPET_M, type TowerEntry } from '@game/shared/miami-towers';
import { DetailKind, RAIL_M, ShaftBuilder, ShaftDetailBuilder, shaftHasDetail, ShaftStyle, FIN_THICK_M, type ShaftDetailPart, type ShaftSkinPart, type ShaftStats } from './shaft-kit';
import { PROFILES } from '../quality';
import { TOWER_FADE, towerMask } from './tower-massing';
import { ACTIVITY_STEPS } from './tower-windows';
import { CrownLight } from './crown-light';
import { CityGlass } from './paramoon';
import { silveredGlass } from './silvered-glass';

/**
 * Real Miami's tower shafts (MI8, #1385; docs/miami/ARCHITECTURE.md "Towers"): the skin of every tower above its
 * podium, built by the kit (shaft-kit.ts) on the blockout's own prisms. Part of MiamiView's lazy chunk, owned by the
 * podium view (podium-view.ts), which builds a tile's shafts with its podiums and takes both over from the massing in
 * one step.
 *
 * Draws: one `skin` mesh a tile (every wall, roof and window of its shafts, one material), wherever the tile is drawn;
 * and one `detail` mesh for a tile within DETAIL_RANGE of the camera (balcony slabs with their rails, fins), built when
 * the camera comes near and freed when it leaves. Past that range the skin paints the same slabs, rails and fins in
 * parallax. Night is emissive only: the rooms behind the glass, lit by who uses the tower (offices by the floor, homes
 * by the flat, hotels by the room: skyline-towers.ts activityFor). Only a verified programme can light its spandrels (#1423).
 */

type F = THREE.Node<'float'>;
type V3 = THREE.Node<'vec3'>;

/** A tile's balconies and fins are built within this far of its shafts (m), by tier; freed DETAIL_KEEP further out. */
export const DETAIL_RANGE: Record<'low' | 'medium' | 'high', number> = { low: PROFILES.low.miamiNear, medium: PROFILES.medium.miamiNear, high: PROFILES.high.miamiNear };
const DETAIL_KEEP = 45;
/** The skin's painted slabs, rails and fins fade in over this far (m) short of the detail range. */
const DETAIL_FADE = TOWER_FADE;
/** A repeating pattern fades to its average tone between these many periods a pixel (as the podiums' screens do). */
const FADE_FROM = 0.15;
const FADE_TO = 0.5;
/** How much of the sky's image light a shaft's wall takes. */
const SKY_SEEN = 0.8;
const GLASS_THROUGH = 0.45;
const CAP_M = 0.06;

const sat = (x: F): F => clamp(x, 0, 1);
const is = (x: F, s: number): F => step(abs(x.sub(s)), 0.5);
/** How much of a pixel `w` wide at `x` the band from a to b covers. */
const band = (x: F, a: F | number, b: F | number, w: F): F => sat(x.sub(a).div(w).add(0.5)).sub(sat(x.sub(b).div(w).add(0.5)));
/** 1 where a repeating pattern of `period` is drawn, 0 where it is finer than a pixel `w` wide can show. */
/** `a` wrapped into 0..b (floor-based on every backend, unlike WGSL's %). */
const wrap = (a: F, b: F): F => fract(a.div(b)).mul(b);
const shown = (w: F, period: F | number): F => float(1).sub(smoothstep(FADE_FROM, FADE_TO, w.div(period)));
/** A colour packed by shaft-kit.ts packColour, as linear RGB. */
const unpack = (v: F): V3 => {
  const n = floor(v.add(0.5));
  const r = floor(n.div(16384));
  const g = floor(n.sub(r.mul(16384)).div(128));
  const b = n.sub(r.mul(16384)).sub(g.mul(128));
  return vec3(r, g, b).div(127).pow(vec3(2.2));
};

// Exposure of the already-lit rooms in the Panorama night reference. Both
// projections retain the unscaled daytime contribution and existing blinds.
const roomExposure = (bright: F) => vec3(9, 11, 13).mul(bright).add(1);

// Both the wall and a glass balcony front see this same room. Work in facade
// metres at the wall intersection, including when the ray starts at the rail.
function roomLighting(along: F, fy: F, fl: F, fh: F, mull: F, seedN: F, use: F,
  vt: F, vy: F, vn: F, fresnel: F, px: F, py: F, night: F) {
  const kind = floor(use);
  const act = fract(use);
  const pane = floor(along.div(mull));
  const key = (a: F, b: F, salt: number): F => hash(a.add(b.add(64).mul(1021)).add(seedN.mul(9973)).add(salt));
  const own = (salt: number): F => hash(seedN.mul(9973).add(salt));

  const office = step(kind, 0.5);
  const hotel = step(1.5, kind);
  const day = float(1).sub(night);

  // ---- the room behind the glass ----
  const nonZero = (x: F): F => x.add(select(x.greaterThanEqual(0), float(1e-4), float(-1e-4)));
  /** Weights of what the ray from the glass at (lx, ly) meets in a room w wide, fh tall and dp deep. */
  const room = (w: F, lx: F, ly: F, dp: F) => {
    const tx = select(vt.greaterThan(0), w.sub(lx), lx.negate()).div(nonZero(vt));
    const ty = select(vy.greaterThan(0), fh.sub(ly), ly.negate()).div(nonZero(vy));
    const tz = dp.div(vn);
    const back = step(tz, min(tx, ty));
    const cf = step(ty, min(tx, tz)).mul(float(1).sub(back));
    const up = step(0, vy);
    const side = float(1).sub(back).sub(cf).max(0);
    const desk = step(ly.add(vy.mul(tz)), 1.05).mul(back);
    const hit = min(tx, min(ty, tz));
    const deep = min(hit.mul(vn), dp).div(dp);
    // Where the ray lands: metres into the room, and along it.
    return { ceil: cf.mul(up), floor: cf.mul(float(1).sub(up)), back: back.sub(desk), desk, side, deep, inM: deep.mul(dp), atY: ly.add(vy.mul(hit)), atM: lx.add(vt.mul(hit)) };
  };
  const shade = (r: ReturnType<typeof room>, c: number, b: number, d: number, s: number, f: number, fall: number): F =>
    r.ceil.mul(c).add(r.back.mul(b)).add(r.desk.mul(d)).add(r.side.mul(s)).add(r.floor.mul(f)).mul(float(1).sub(r.deep.mul(fall)));
  // Who is behind it: a flat is about 7.5 m of face, a hotel room about 3.9 m, each a whole number of panes; an
  // office floor is let in zones 9 to 24 m long.
  const flatW = max(floor(float(7.5).div(mull).add(0.5)), 1).mul(mull);
  const hotelW = max(floor(float(3.9).div(mull).add(0.5)), 1).mul(mull);
  const homeW = mix(flatW, hotelW, hotel);
  const unit = floor(along.div(homeW));
  const zoneW = float(9).add(own(3).mul(15));
  const zone = floor(along.div(zoneW));
  const roomW = mix(homeW.min(mull.mul(3)), mull.mul(2), office);
  const theRoom = room(roomW, fract(along.div(roomW)).mul(roomW), fy, mix(float(5), float(8), office));
  // Lit tonight: offices by the floor (most have emptied, a plant floor every dozen or so stays dark, the odd late
  // desk), homes by the flat, hotels by the room.
  const floorOn = step(hash(fl.add(64).add(seedN.mul(9973)).add(2)), act.mul(1.25));
  const zoneOn = step(key(zone, fl, 3), 0.78);
  const stray = step(key(floor(along.div(mull.mul(2))), fl, 4), act.mul(0.12));
  const mechN = float(12).add(floor(own(7).mul(9)));
  const mech = step(fract(fl.add(2).div(mechN)), float(0.5).div(mechN));
  const officeLit = max(floorOn.mul(zoneOn), stray).mul(float(1).sub(mech));
  // A lit flat is not lit wall to wall: about three of its panes in five are rooms with a lamp on. A hotel room is one room.
  const roomOn = mix(step(key(pane, fl, 15), 0.62), float(1), hotel);
  const homeLit = step(key(unit, fl, 1), act).mul(roomOn).mul(key(unit, fl, 16).mul(0.6).add(0.4));
  const lit = mix(homeLit, officeLit, office);
  const officeTone = mix(color(0xe6eef6), color(0xf6efdc), own(1));
  const officeLamp = mix(officeTone, color(0xffd29a), step(hash(fl.add(64).add(seedN.mul(9973)).add(5)), 0.1)).mul(key(zone, fl, 6).mul(0.32).add(0.6));
  const warm = mix(color(0xffbc70), color(0xffe2b6), key(unit, fl, 7));
  const tv = step(key(unit, fl, 8), 0.06).mul(sin(time.mul(6).add(key(unit, fl, 9).mul(30))).mul(0.4).add(0.6));
  const homeLamp = mix(mix(warm, color(0x8aa8ff), tv.mul(0.6)), color(0xffcf8f), hotel.mul(0.6));
  const lamp = mix(homeLamp, officeLamp, office);
  // Blinds part drawn from the head of the glass: few in an office, most rooms of a hotel.
  const blindRoll = key(floor(along.div(roomW)), fl, 10);
  const blindShare = mix(mix(float(0.55), float(0.85), hotel), float(0.3), office);
  const blindDrop = select(blindRoll.lessThan(float(1).sub(blindShare)), float(0), blindRoll.sub(float(1).sub(blindShare)).div(blindShare).mul(0.8));
  const blind = step(float(1).sub(blindDrop), fy.div(fh)).mul(shown(py, fh));
  const roomDay = mix(color(0x2a2724).mul(shade(theRoom, 1.1, 0.9, 0.5, 0.75, 0.55, 0.6)), color(0x9d988c).mul(0.4), blind);
  // The ceiling is what a lit room shows from the street: an office's rows of light fittings running back from the
  // glass, a home's one lamp in the middle of the room. (Only while a storey is tall enough on screen to show them.)
  const fittings = float(1).sub(smoothstep(0.08, 0.3, py));
  const rows = mix(float(0.42), float(1.9), step(fract(theRoom.inM.div(1.2).add(0.3)), 0.5).mul(step(fract(theRoom.atM.div(1.8).add(key(zone, fl, 17))), 0.67)));
  const pool = float(1.55).sub(length(vec2(theRoom.atM.div(roomW).sub(0.5).mul(2), theRoom.inM.div(5).sub(0.45).mul(2))).mul(0.95)).clamp(0.45, 1.55);
  const ceilTone = mix(float(1), mix(pool, rows, office), fittings);
  const roomLit = theRoom.ceil.mul(1.2).mul(ceilTone).add(shade(theRoom, 0, 0.65, 0.32, 0.5, 0.3, 0.3));
  const roomNight = mix(lamp.mul(roomLit), lamp.mul(0.6), blind).mul(lit);
  // Where a storey is a pixel or two tall each pixel would land on a window lit or not, and the tower would crawl:
  // there the windows give way to their average glow.
  const far = smoothstep(1.6, 4, py);
  const glowAvg = mix(color(0xffd3a0).mul(0.45), officeTone, office).mul(act).mul(0.4);
  // Keep the original 2% daytime contribution intact, including its exact pane pattern. At full night only the
  // grouped rooms below contribute. No new lights, textures or per-window state.
  const dayGlow = mix(roomNight, glowAvg, far).mul(0.62);

  // look3.x varies with each face. look3.y is the same packed use/activity on every wall of this tower. Hash it
  // before interpolation. Every face shares the same preferences for group width, closed shades and neutral lamps.
  const towerSeed = floor(use.mul(ACTIVITY_STEPS).add(0.5)).mul(4);
  const tower = vec3(hash(towerSeed), hash(towerSeed.add(1)), hash(towerSeed.add(2))).toVarying().setInterpolation('flat');
  const floorSeed = floor(tower.x.mul(ACTIVITY_STEPS));
  const workFloor = step(hash(floorSeed.add(fl.add(64).mul(1021))), act.mul(1.25));

  // Choose a contiguous run of living-room panes inside each occupied flat. Reserve the last bay as a dark break
  // where the flat is wide enough. A hotel room spans its whole bay. Office leases end at mullions, never mid-pane.
  const flatPanes = floor(flatW.div(mull).add(0.5));
  const leasePanes = floor(zoneW.div(mull).add(0.5)).max(2);
  const group = mix(unit, floor(pane.div(leasePanes)), office);
  // Leave space between group seeds so adjacent rooms never reuse one another's colour and intensity rolls.
  const roll = (salt: number) => key(group.mul(16), fl, 41 + salt);
  const meanPanes = flatPanes.mul(tower.x.mul(0.34).add(0.4)).max(2).min(flatPanes.sub(1).max(1));
  const living = floor(meanPanes.add(roll(1)));
  const start = floor(roll(2).mul(flatPanes.sub(living).max(1)));
  const inFlat = pane.sub(unit.mul(flatPanes)).sub(start);
  const occupied = step(roll(3), act);
  const homeOn = occupied.mul(mix(step(0, inFlat).mul(step(inFlat.add(1), living)), float(1), hotel));
  const workOn = max(workFloor.mul(step(roll(3), 0.78)), stray).mul(float(1).sub(mech));

  // Dim, ordinary and occasional bright rooms. Shade coverage and colour are independent of the lamp's output.
  const shadedShare = tower.y.mul(0.46).add(0.08).mul(mix(float(1), float(0.42), office));
  const shadedRoom = step(roll(4), shadedShare);
  const power = roll(5);
  const intensity = power.mul(power).mul(0.6).add(0.14).add(smoothstep(0.93, 1, power).mul(0.34));
  const neutralShare = tower.z.mul(0.72).add(0.08).mul(mix(float(1), float(0.45), hotel));
  const white = mix(color(0xfff7e9), color(0xbcdcff), roll(6));
  const amber = mix(color(0xffa356), color(0xffdfad), roll(6));
  const homeTone = mix(amber, white, step(roll(7), neutralShare));
  const workTone = mix(color(0xfff2dc), color(0xd4e7ff), tower.z);
  const tone = mix(homeTone, workTone, office);

  // Project the whole illuminated run as one room. A lamp spans adjacent panes, even where
  // the daytime projection's regular three-pane grid would have put a wall in the middle.
  const width = mix(mix(living.mul(mull), hotelW, hotel), leasePanes.mul(mull), office);
  const left = mix(unit.mul(homeW).add(start.mul(mull).mul(float(1).sub(hotel))), group.mul(width), office);
  const x = clamp(along.sub(left), 0, width);
  const depthM = mix(float(5), float(8), office);
  const hit = room(width, x, fy, depthM);

  // Fixed lamp positions in room metres, independent of the eye. Offices repeat a soft
  // panel every three metres. The same source lights a wider patch on the floor and back wall.
  const lampX = roll(9).mul(0.56).add(0.22).mul(width);
  const lampZ = roll(10).mul(0.34).add(0.32).mul(depthM);
  const panel = (v: F) => fract(v.div(3)).sub(0.5).mul(3);
  const dx = mix(hit.atM.sub(lampX), panel(hit.atM), office);
  const dz = mix(hit.inM.sub(lampZ), panel(hit.inM), office);
  const radius2 = dx.mul(dx).add(dz.mul(dz));
  const spill = float(1).div(radius2.mul(0.55).add(1));
  const source = float(1).sub(smoothstep(0, 0.32, radius2));
  const ceiling = spill.mul(1.1).add(0.44).add(source.mul(1.2));
  const floorLight = spill.mul(0.64).add(0.1);
  const wallY = hit.atY.sub(fh.mul(mix(float(0.64), float(0.88), office)));
  const wash = float(1).div(dx.mul(dx).mul(0.62).add(wallY.mul(wallY)).add(1));
  const wall = wash.mul(0.86).add(0.2);
  const interior = hit.ceil.mul(ceiling).add(hit.floor.mul(floorLight)).add(hit.back.mul(wall))
    .add(hit.side.mul(0.16)).add(hit.desk.mul(0.11));

  // Fabric stays at the opening as the view changes. A roller diffuses the light behind
  // it. Opaque drapes gather to either side, meeting completely in some shaded rooms.
  const drop = roll(11).mul(1.35).sub(0.6).max(0).mul(fh);
  const covered = sat(fy.sub(fh.sub(drop)).div(py).add(0.5));
  const shadeLight = mix(interior, interior.mul(0.17).add(0.1), covered);
  const drape = roll(12);
  const gap = mix(float(1), mix(float(0.75), float(0.05), drape), shadedRoom);
  const margin = float(1).sub(gap).mul(width);
  const edge = margin.mul(roll(13));
  const gapLight = band(x, edge, edge.add(gap.mul(width)), px);
  const blackout = shadedRoom.mul(step(0.83, drape));
  const curtains = gapLight.mul(float(1).sub(blackout));
  const near = shadeLight.mul(mix(curtains, float(1).sub(shadedRoom.mul(0.8)), office));

  // Keep Phase 1's pattern as the fittings disappear. At a grazing angle let the
  // existing mirrored sky and street dominate, without changing the glass itself.
  const surface = mix(roomLit, float(0.39), blind).mul(float(1).sub(shadedRoom.mul(0.8)));
  const detail = min(fittings, shown(px, mull));
  const output = mix(surface, near, detail).mul(intensity).min(0.46).mul(float(1).sub(fresnel));
  const rooms = tone.mul(output).mul(mix(homeOn, workOn, office));

  // At a distance, a pixel can cover several groups on a receding face even if floors still resolve. Converge
  // to the tower's average lit area, tint and shade transmission. Keep visible service floors dark.
  const meanTone = mix(mix(color(0xffc580), color(0xe0ebff), neutralShare), workTone, office);
  const area = mix(meanPanes.div(flatPanes), float(1), hotel);
  // Average intensity times projected surface brightness. On oblique walls keep the office floor pattern
  // until the floors themselves disappear, even if individual leases are already subpixel.
  const storeyBlur = smoothstep(0.33, 0.96, py.div(fh));
  const workShare = mix(workFloor.mul(0.78).mul(float(1).sub(mech)), act.mul(0.975), storeyBlur);
  const mean = meanTone.mul(mix(act.mul(area), workShare, office)).mul(float(1).sub(shadedShare.mul(0.8))).mul(0.17);
  const groupWidth = mix(homeW, leasePanes.mul(mull), office);
  const unresolved = max(storeyBlur, smoothstep(0.33, 0.96, px.div(groupWidth)));
  const light = mix(rooms, mean, unresolved);
  // A slight lead or lag through twilight only. Preserve the existing night multiplier and its day endpoint.
  const onset = float(1).add(roll(8).sub(0.5).mul(0.56).mul(day).mul(float(1).sub(unresolved)));
  const litRooms = light.mul(onset);
  return { litRooms, dayGlow, roomDay, mech, flatW, key, own };
}

/**
 * Every wall, roof and window of the shafts, in one material. `look.x` is what a wall is (shaft-kit.ts ShaftStyle) and
 * the rest is painted from the facade metres in `uv` (along the face, up from the ground):
 * - a curtain wall: panes between mullions (`look.y` apart), a spandrel band (`look2.x` high) at every floor line
 *   (`look.z` apart, from `look.w`), transoms either side of it;
 * - ribbon: a slab edge at every floor line and, on a face with balconies (`look2.z`: the rail), the slab, its fascia
 *   and its rail where the view ray would meet them `look2.y` metres out, so a balcony tower seen from the street
 *   shows its soffits and from the air its decks; unit walls between the flats;
 * - punched: openings in a solid wall, the glass set `look2.y` back, so each opening shows a jamb, its sill or its
 *   head by where it is seen from;
 * - fins: a curtain wall behind fins (`look2.z` apart, `look2.y` deep), each covering what the view ray would cross;
 * - a solid wall in panels, and a roof.
 * Behind the glass is a room (interior mapping, as the far skyline's: skyline.ts), dark by day with its blinds part
 * drawn, lit at night by who uses the tower (`look3.y`: skyline-towers.ts packUse). Every pattern gives way to its
 * average tone once it is finer than a pixel, and the lit windows to their average glow, so a far tower never crawls.
 * `detailRange` (m): within it the kit's real balconies and fins stand on the F faces, and the painted ones fade out.
 */
export function shaftSkinMaterial(night: THREE.UniformNode<'float', number>, detailRange: THREE.UniformNode<'float', number>, crown = new CrownLight()): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.5, metalness: 0 });
  m.name = 'miami-shaft-skin';
  const look = attribute<'vec4'>('look', 'vec4');
  const look2 = attribute<'vec4'>('look2', 'vec4');
  const look3 = attribute<'vec4'>('look3', 'vec4');
  const tint = attribute<'vec3'>('color', 'vec3');
  const t = uv();
  const along = t.x;
  const height = t.y;
  const style = look.x;
  const mull = max(look.y, 0.3);
  const fh = max(look.z, 1);
  const bandM = look2.x;
  const depth = look2.y;
  const aux = abs(look2.z);
  const topM = look2.w;
  const kind = floor(look3.y);
  const frameCol = unpack(look3.z);
  const bright = step(look3.w, -0.5);
  const spanCol = unpack(abs(look3.w));
  const px = max(fwidth(along), 1e-4);
  const py = max(fwidth(height), 1e-4);
  const hgt = height.sub(look.w);
  const fl = floor(hgt.div(fh));
  /** Metres above the floor line below. */
  const fy = fract(hgt.div(fh)).mul(fh);
  const pane = floor(along.div(mull));
  const fx = fract(along.div(mull)).mul(mull);
  // Whole numbers for the hashes: a seed a hair off between pixels would turn each lit window to salt and pepper.
  // Programme walls store -1-seed. Recover the same room pattern, including a seed of zero.
  const programmed = step(look3.x, -0.5);
  const seedN = floor(mix(look3.x, look3.x.negate().sub(1), programmed).mul(997).add(0.5));
  const toEye = positionWorld.sub(cameraPosition);
  const dist = toEye.length();
  const view = toEye.normalize();
  // The wall's tangent runs the way the facade metres do (shaft-kit.ts walls).
  const tangent = vec3(normalGeometry.z, 0, normalGeometry.x.negate());
  const vt = dot(view, tangent);
  const vy = view.y;
  const facing = dot(view, normalGeometry).negate();
  const vn = max(facing, 0.08);
  /** How far along and up the view ray moves for each metre it goes into the wall. */
  const slopeA = vt.div(vn);
  const slopeY = vy.div(vn);
  const fresnel = float(1).sub(sat(facing)).pow(3);
  const isCurtain = is(style, ShaftStyle.Curtain);
  const isRibbon = is(style, ShaftStyle.Ribbon);
  const isPunched = is(style, ShaftStyle.Punched);
  const isFins = is(style, ShaftStyle.Fins);
  const isSolid = is(style, ShaftStyle.Solid);
  const isRoof = is(style, ShaftStyle.Roof);
  const trim = tint.mul(is(style, ShaftStyle.LitTrim));
  const office = step(kind, 0.5);
  const day = float(1).sub(night);

  const { litRooms, dayGlow, roomDay, mech, flatW, key, own } = roomLighting(along, fy, fl, fh, mull, seedN, look3.y,
    vt, vy, vn, fresnel, px, py, night);
  const rooms = litRooms.mul(roomExposure(bright));
  const glow = select(night.greaterThanEqual(0.12), rooms, mix(dayGlow, rooms, smoothstep(0, 0.12, night)));

  // ---- the glass ----
  // Dark, as glass is against a bright sky: the tint is most of what a pane shows, and the sky's own image comes from
  // the environment on top of it. Higher panes see more sky; low ones mirror the darker fronts across the street (a
  // stepped skyline, a block every 23 m); no two panes sit quite alike.
  const paneRoll = key(pane, fl, 0);
  const sky = mix(float(0.3), float(0.62), smoothstep(0, 150, height));
  const across = own(11).mul(30).add(18).add(hash(floor(along.div(23)).add(seedN.mul(9973)).add(12)).mul(34));
  const street = float(1).sub(smoothstep(across.sub(1.5), across.add(1.5), height));
  const mirrored = mix(sky, float(0.15), street.mul(0.5)).mul(mix(float(1), paneRoll.mul(0.16).add(0.92), shown(px, mull)));
  const grey = dot(tint, vec3(0.3, 0.55, 0.15));
  const body = mix(tint, vec3(grey, grey.mul(1.03), grey.mul(1.02)), 0.4);
  // Seen at a glance a pane gives up its own tint for the sky's.
  const mirror = mix(body, vec3(0.5, 0.64, 0.8), fresnel.mul(0.55)).mul(mirrored);
  // What a pane shows: the room through it where the view is square on, the sky's mirror where it glances.
  const through = mix(float(0.42), float(0.1), office).mul(float(1).sub(fresnel)).mul(shown(py, fh));
  const pane3 = mix(mirror, roomDay, through);

  // The band under each roof: a parapet, with its coping.
  const parapet = sat(height.sub(topM.sub(SHAFT_PARAPET_M)).div(py).add(0.5));
  const coping = sat(height.sub(topM.sub(0.18)).div(py).add(0.5));

  // ---- a curtain wall (and what stands behind fins) ----
  const mullionEdge = min(fx, mull.sub(fx));
  const mullion = sat(float(0.035).sub(mullionEdge).div(px).add(0.5)).mul(shown(px, mull));
  // The spandrel straddles the floor line: the slab's edge is behind its middle.
  const sy = fract(hgt.add(bandM.mul(0.5)).div(fh)).mul(fh);
  const spandrelNear = band(sy, 0, bandM, py);
  const storeys = shown(py, fh);
  const spandrel = mix(bandM.div(fh), spandrelNear, storeys);
  const transom = sat(float(0.03).sub(min(abs(sy), abs(sy.sub(bandM)))).div(py).add(0.5)).mul(storeys);
  const cwFrame = max(mullion, transom);
  const spandrelGlass = spanCol.mul(mix(float(0.8), float(1.05), smoothstep(0, 150, height))).mul(mix(float(1), paneRoll.mul(0.12).add(0.94), shown(px, mull)));
  // A plant floor every dozen storeys or so: louvres, not glass.
  const louvres = frameCol.mul(0.5).mul(mix(float(1), fract(fy.div(0.3)).mul(0.5).add(0.75), shown(py, float(0.3))));
  const plantFloor = mech.mul(office).mul(storeys);
  const cwGlass = mix(mix(pane3, louvres, plantFloor), spandrelGlass, max(spandrel, parapet));
  const cwCol = mix(mix(cwGlass, frameCol, cwFrame.mul(0.9)), frameCol, coping);
  const cwWindow = float(1).sub(max(spandrel, parapet)).mul(float(1).sub(cwFrame)).mul(float(1).sub(plantFloor));
  const cwGlassy = float(1).sub(cwFrame.mul(0.9)).mul(float(1).sub(coping)).mul(float(1).sub(plantFloor));

  // ---- fins over it ----
  // A fin `depth` out at each `aux` metres hides what the view ray crosses behind it: nothing seen square on but its
  // edge, the whole wall seen along the face.
  const finPitch = max(aux, 0.5);
  const finAt = fract(along.div(finPitch)).mul(finPitch);
  const finShift = clamp(depth.mul(slopeA), finPitch.negate(), finPitch);
  const finLo = min(finShift, 0).sub(FIN_THICK_M / 2);
  const finHi = max(finShift, 0).add(FIN_THICK_M / 2);
  const finNear = band(finAt, finLo, finHi, px).add(band(finAt.sub(finPitch), finLo, finHi, px)).min(1);
  const finAvg = sat(abs(finShift).add(FIN_THICK_M).div(finPitch));
  // Painted only past the range the kit's real fins stand in (and only on a face that has them).
  const painted = smoothstep(detailRange.sub(DETAIL_FADE), detailRange, dist);
  const projecting = step(0.5, aux).mul(step(0.01, depth));
  const finCover = mix(finAvg, finNear, shown(px, finPitch)).mul(projecting).mul(painted).mul(float(1).sub(parapet));
  const finEdge = band(finAt, -FIN_THICK_M / 2, FIN_THICK_M / 2, px).add(band(finAt.sub(finPitch), -FIN_THICK_M / 2, FIN_THICK_M / 2, px)).min(1);
  const finPaint = frameCol.mul(mix(float(0.78), float(1), finEdge));
  const finsCol = mix(cwCol, finPaint, finCover);
  const finsWindow = cwWindow.mul(float(1).sub(finCover));
  const finsGlassy = cwGlassy.mul(float(1).sub(finCover));

  // ---- ribbon: slab edges, and balconies seen in parallax ----
  // On the wall: the slab's edge under each floor line, the flats' party walls, door frames between panes; the
  // glazing darker towards its head, in the shade of the slab above.
  const slabWall = band(fy, fh.sub(bandM), fh.add(1), py);
  const hasRail = projecting;
  const party = band(fract(along.div(flatW)).mul(flatW), 0, 0.3, px).mul(shown(px, flatW)).mul(hasRail);
  const door = sat(float(0.03).sub(mullionEdge).div(px).add(0.5)).mul(shown(px, mull));
  const shaded = float(1).sub(smoothstep(fh.sub(bandM).sub(depth.mul(0.8)), fh.sub(bandM), fy).mul(0.4).mul(hasRail));
  const rbGlass = mix(pane3.mul(shaded), vec3(0.03, 0.032, 0.035), door.mul(0.8));
  const rbWallNear = mix(mix(rbGlass, frameCol.mul(0.92), party), frameCol, max(slabWall, parapet));
  const rbWindowNear = float(1).sub(max(slabWall, parapet)).mul(float(1).sub(party)).mul(float(1).sub(door.mul(0.8)));
  // The balcony in front of it, where the ray from the eye would meet it. Looking up, the soffit hides the wall above
  // each slab; looking down, the deck hides the wall under the next. Its front (the slab's edge, then the rail) stands
  // `depth` out, so it is seen `depth x slope` up or down the wall from where it is.
  const reach = depth.mul(slopeY);
  const soffit = sat(reach.sub(wrap(fy.add(bandM), fh)).div(py).add(0.5)).mul(step(0, slopeY));
  const deck = sat(fy.sub(fh.sub(bandM).add(reach)).div(py).add(0.5)).mul(step(slopeY, 0));
  // Metres up the front from the slab's underside, at the storey the ray meets it in.
  const q = wrap(fy.sub(reach).add(bandM), fh);
  const fascia = band(q, 0, bandM, py);
  const railBand = band(q, bandM, bandM.add(RAIL_M), py);
  const railCap = band(q, bandM.add(RAIL_M - CAP_M), bandM.add(RAIL_M), py);
  const solidRail = step(1.5, aux);
  const balcony = hasRail.mul(painted).mul(float(1).sub(parapet));
  const behindRail = mix(mix(rbWallNear, frameCol.mul(0.5), soffit.mul(balcony)), frameCol.mul(0.95), deck.mul(balcony));
  const railGlass = mix(behindRail, mix(vec3(0.26, 0.34, 0.34), tint, 0.35).mul(mix(float(0.75), float(1.25), smoothstep(0, 150, height))), 0.55);
  const railCol = mix(mix(railGlass, frameCol.mul(0.93), solidRail), frameCol.mul(0.85), railCap);
  const rbNear = mix(mix(behindRail, railCol, railBand.mul(balcony)), frameCol, fascia.mul(balcony));
  const rbSeen = float(1).sub(max(soffit, deck).mul(balcony)).mul(float(1).sub(fascia.mul(balcony))).mul(float(1).sub(railBand.mul(balcony).mul(mix(float(0.5), float(1), solidRail))));
  // Storeys finer than a pixel: the frame's share of the face (more of it the steeper the view), and the glass's.
  const rbShare = sat(bandM.add(mix(float(0), abs(reach).add(RAIL_M * 0.55), balcony)).div(fh));
  // (The frame's tone there: slab edges and rails in the light, soffits in shade, by how much of each is seen.)
  const edgeShare = sat(bandM.add(mix(float(0), float(RAIL_M * 0.55), balcony)).div(fh));
  const rbFrame = frameCol.mul(mix(mix(float(0.52), float(0.95), step(slopeY, 0)), float(0.92), sat(edgeShare.div(max(rbShare, 0.01)))));
  const rbFar = mix(mirror, mix(rbFrame, frameCol, parapet), max(rbShare, parapet));
  const rbCol = mix(rbFar, rbNear, storeys);
  const rbWindow = mix(float(1).sub(rbShare), rbWindowNear.mul(rbSeen), storeys).mul(float(1).sub(parapet));
  const rbGlassy = mix(float(1).sub(rbShare), float(1).sub(max(slabWall, party)).mul(float(1).sub(max(max(soffit, deck), fascia).mul(balcony))), storeys).mul(float(1).sub(parapet));

  // ---- punched windows ----
  // An opening in each bay, the glass `depth` back: what the ray meets past the wall's face is the glass, or a jamb,
  // the sill or the head.
  const openW = mull.mul(mix(float(0.5), float(0.68), own(13)));
  const [x0, x1] = [mull.sub(openW).mul(0.5), mull.add(openW).mul(0.5)];
  const [y0, y1] = [bandM, fh.sub(0.62)];
  const opening = band(fx, x0, x1, px).mul(band(fy, y0, y1, py));
  const gx = fx.add(depth.mul(slopeA));
  const gy = fy.add(depth.mul(slopeY));
  const glassIn = band(gx, x0, x1, px).mul(band(gy, y0, y1, py));
  const revealTone = mix(mix(float(0.72), float(1.04), step(gy, y0)), float(0.5), step(y1, gy));
  const sash = max(sat(float(0.03).sub(abs(gx.sub(mull.mul(0.5)))).div(px).add(0.5)), float(1).sub(band(gx, x0.add(0.06), x1.sub(0.06), px).mul(band(gy, y0.add(0.06), y1.sub(0.06), py))));
  const wallGrain = mx_noise_float(vec2(along.mul(0.35), height.mul(0.5))).mul(0.05).add(1);
  const joint = max(sat(float(0.012).sub(min(fy, fh.sub(fy))).div(py).add(0.5)).mul(storeys), sat(float(0.012).sub(mullionEdge).div(px).add(0.5)).mul(shown(px, mull)));
  const wallCol = frameCol.mul(wallGrain).mul(float(1).sub(joint.mul(0.3)));
  const windowCol = mix(pane3, vec3(0.04, 0.042, 0.045), sash.mul(0.85));
  const pnNear = mix(wallCol, mix(wallCol.mul(revealTone), windowCol, glassIn), opening.mul(float(1).sub(parapet)));
  const bays = min(shown(px, mull), storeys);
  const openShare = openW.div(mull).mul(y1.sub(y0).div(fh)).mul(float(1).sub(parapet));
  const pnCol = mix(mix(wallCol, mirror, openShare.mul(0.85)), pnNear, bays);
  const pnWindow = mix(openShare, opening.mul(glassIn).mul(float(1).sub(sash)).mul(float(1).sub(parapet)), bays);
  const pnGlassy = mix(openShare, opening.mul(glassIn).mul(float(1).sub(parapet)), bays);

  // ---- a solid wall in panels, and a roof ----
  const panelRoll = hash(pane.add(fl.add(64).mul(1021)).add(seedN.mul(9973)).add(14));
  const solidCol = frameCol.mul(mix(float(1), panelRoll.mul(0.08).add(0.96), bays)).mul(float(1).sub(joint.mul(0.35))).mul(0.94);
  const gravel = mx_noise_float(t.div(1.7)).mul(0.07).add(mx_noise_float(t.div(9)).mul(0.1)).add(1);
  const roofCol = tint.mul(gravel);

  const wallColour = isCurtain.mul(cwCol).add(isFins.mul(finsCol)).add(isRibbon.mul(rbCol)).add(isPunched.mul(pnCol)).add(isSolid.mul(solidCol)).add(isRoof.mul(roofCol));
  const window = isCurtain.mul(cwWindow).add(isFins.mul(finsWindow)).add(isRibbon.mul(rbWindow)).add(isPunched.mul(pnWindow));
  // Night coverage is the opening left by the ray, before it is filtered.
  // Averaging the front and back independently lets an entirely closed gap glow.
  // Keep the original masks above for daylight, coatings and reflected light.
  const clear = (a: F, b: F, at: F, pixel: F, period: F, resolved: F) =>
    max(mix(b.sub(a).div(period), band(at, a, b, pixel), resolved), 0);

  // A blade runs from its foot to the projecting edge. Use this silhouette
  // even while the detail tile is streaming or fading into the painted fins.
  const finGap = clear(finHi, finPitch.add(finLo), finAt, px, finPitch, shown(px, finPitch));
  const finLight = cwWindow.mul(mix(float(1), finGap, projecting));

  // Intersect the clear height of the wall with the front of the balcony.
  // Above the cap the ray is clear. Below it only glass transmits light.
  const head = fh.sub(bandM);
  const shift = reach.mul(hasRail);
  const upper = min(head, head.add(shift));
  const railTop = shift.add(hasRail.mul(RAIL_M));
  const above = clear(max(0, railTop), upper, fy, py, fh, storeys);
  const behind = clear(max(0, shift), min(upper, railTop.sub(CAP_M)), fy, py, fh, storeys);
  const ribbonLight = above.add(behind.mul(float(1).sub(solidRail)).mul(GLASS_THROUGH))
    .mul(float(1).sub(max(party, door))).mul(float(1).sub(parapet));

  // The glass and its frame are recessed. Intersect both panes with the
  // masonry opening on each axis, including when only one axis resolves.
  const rx = depth.mul(slopeA), ry = depth.mul(slopeY);
  const acrossOpening = (a: F, b: F) => clear(max(x0, a.sub(rx)), min(x1, b.sub(rx)), fx, px, mull, shown(px, mull));
  const centre = mull.mul(0.5);
  const panes = acrossOpening(x0.add(0.06), centre.sub(0.03)).add(acrossOpening(centre.add(0.03), x1.sub(0.06)));
  const vertical = clear(max(y0, y0.add(0.06).sub(ry)), min(y1, y1.sub(0.06).sub(ry)), fy, py, fh, storeys);
  const punchedLight = panes.mul(vertical).mul(float(1).sub(parapet));
  const openingLight = isCurtain.mul(cwWindow).add(isFins.mul(finLight)).add(isRibbon.mul(ribbonLight)).add(isPunched.mul(punchedLight));
  const glassy = isCurtain.mul(cwGlassy).add(isFins.mul(finsGlassy)).add(isRibbon.mul(rbGlassy)).add(isPunched.mul(pnGlassy)).clamp(0, 1);
  const silver = silveredGlass(look2.z, glassy, night, paneRoll);
  // Reuse the sharp tier-edge falloff and red aviation pulse from skyline.ts. Anchor each edge
  // to its actual roof (the measured tiers are not multiples of 14 m). Filter sub-pixel rows.
  const tier = smoothstep(float(0.8), float(1), float(1).sub(topM.sub(height).div(fh)));
  const stripe = mix(float(0.21), band(fy, 0, fh.mul(0.21), py), storeys);
  const rowColour = mix(crown.even, crown.odd, mix(float(0.5), fract(fl.mul(0.5)).mul(2), storeys));
  const rows = rowColour.mul(stripe.mul(1.45).add(tier.mul(1.25))).mul(programmed);
  const blink = step(float(0.55), fract(time.mul(0.6).add(look3.x.mul(7))));
  const beacon = color(0xff2a1a).mul(blink).mul(6).mul(is(depth, 2)).mul(isSolid.add(isRoof));
  const slats = isSolid.mul(is(depth, 1)).mul(shown(py, 0.25)).mul(step(fract(height.mul(4)), 0.4));

  // Local metres on the host cap. No decal over a coplanar roof and no second draw.
  const pad = isRoof.mul(step(1, bandM));
  const radius = max(bandM, 1);
  const distPad = length(t).div(radius);
  const u = abs(along).div(radius), v = abs(height).div(radius);
  const line = max(step(abs(u.sub(0.25)), 0.067).mul(step(v, 0.46)), step(u, 0.25).mul(step(v, 0.064)));
  const ink = max(line, step(abs(distPad.sub(0.76)), 0.033));
  const padPaint = mix(color(0x435754), color(0xfff6da), ink);
  const azimuth = atan(height, along.add(0.0001)).mul(8 / Math.PI);
  const lights = step(abs(distPad.sub(0.92)), 0.031).mul(step(abs(fract(azimuth.add(0.5)).sub(0.5)), 0.09)).mul(pad);
  const fan = length(vec2(along, abs(height).add(bandM))).div(max(0.01, bandM.negate()));
  const grille = isRoof.mul(step(bandM, -0.01)).mul(step(fan, 0.89)).mul(smoothstep(0.12, 0.22, fan));
  const finish = mix(wallColour.mul(float(1).sub(grille.mul(0.78))).mul(float(1).sub(slats.mul(0.55))), padPaint, pad.mul(step(distPad, 0.98)));
  // The narrow metal sill shows through the mirrored wings. Reuse the
  // filtered floor band so this seam disappears with the storey at range.
  const sill = is(look2.z, CityGlass.Silver).mul(spandrel).mul(storeys);
  const edge = frameCol.mul(1.25);
  m.colorNode = mix(finish.mul(silver.transmission), edge, sill).add(trim);
  // (At night a mirror-smooth pane would throw the moon back as a hard white spot: the glass is given a little haze.)
  m.roughnessNode = mix(float(0.82), mix(paneRoll.mul(0.08).add(0.05), float(0.1), float(1).sub(shown(px, mull))).add(night.mul(0.3)), glassy);
  m.metalnessNode = glassy.mul(0.5).add(silver.coat.mul(0.2));
  m.aoNode = float(SKY_SEEN);
  // Night: the rooms. By day a faint ghost of them, so a pane is never one flat mirror.
  const transmission = look2.z.lessThan(CityGlass.Gallery + 0.5).select(float(0.83),
    look2.z.lessThan(CityGlass.Cobalt + 0.5).select(float(0.12), look2.z.lessThan(CityGlass.Silver + 0.5).select(float(0.44), float(1))));
  const reflected = mix(silver.reflection, vec3(0.32, 0.29, 0.26).mul(night), sill);
  // Pick up a little warm light on the painted slab edges beyond detail range.
  const ledge = mix(rbShare, mix(slabWall, fascia, balcony), storeys);
  const bounce = vec3(0.04, 0.034, 0.027).mul(ledge).mul(bright).mul(night);
  m.emissiveNode = glow.mul(transmission).mul(mix(window, openingLight, smoothstep(0, 0.12, night)))
    .mul(night.add(day.mul(0.02))).add(reflected).add(bounce).add(trim.mul(night).mul(1.6))
    .add(rows.add(beacon).add(color(0x43ff9c).mul(lights).mul(4)).mul(night));
  return m;
}

/**
 * Balcony slabs, their fronts and fins (shaft-kit.ts ShaftDetailBuilder).
 * A balcony's front is its slab edge under a rail: glass (pale green, transmitting
 * room light) or solid, with its top rail. Drawn from both sides: a slab is its deck from above and its soffit
 * from below, a fin its blade from either hand.
 */
export function shaftDetailMaterial(night: F = float(0)): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.8, metalness: 0, side: THREE.DoubleSide });
  m.name = 'miami-shaft-detail';
  const paint = attribute<'vec4'>('paint', 'vec4');
  const t = attribute<'vec4'>('uv', 'vec4');
  // Unpack the glass front in the vertex shader. Other quads carry their
  // original kind and height. Do not interpolate packed fields.
  const projected = abs(t.x).greaterThanEqual(4);
  const code = max(abs(t.x).sub(4), 0);
  const level = floor(code.div(1024));
  const edge = floor(level.div(128));
  const slab = select(projected, edge.div(100), paint.a);
  const width = floor(abs(t.w).div(4096));
  const pitch = floor(paint.a.div(4096));
  // Reproduce the original float32 height exactly. From 1 to 2 m the
  // spacing is 2^-23. Round cm * 2^23 / 100 in integers (cancel 4 first)
  // so a GPU reciprocal cannot shift a daylight rail edge one step.
  const cm = uint(edge.add(Math.round(RAIL_M * 100)));
  const top = float(cm.mul(uint(2 ** 21)).add(uint(12)).div(uint(25))).mul(2 ** -23);
  const frontData = vec4(slab, select(projected, step(0, t.y).mul(top), t.y),
    select(projected, float(DetailKind.GlassFront), abs(t.x)), abs(t.w).sub(width.mul(4096)).mul(0.001)).toVarying();
  const thickness = frontData.x, up = frontData.y, kind = frontData.z, depth = frontData.w;
  const w = max(fwidth(up), 1e-4);
  const front = step(0.5, kind).mul(step(kind, 2.5));
  const rail = sat(up.sub(thickness).div(w).add(0.5)).mul(front);
  const cap = sat(up.sub(thickness.add(RAIL_M - CAP_M)).div(w).add(0.5)).mul(front);
  const glass = rail.mul(is(kind, DetailKind.GlassFront)).mul(float(1).sub(cap));
  const enamel = abs(paint.rgb);
  const bright = step(paint.g, -0.0001);
  const railGlass = mix(vec3(0.2, 0.27, 0.27), enamel.mul(0.4), 0.3);
  // A slab from below is its soffit: in the shade of itself, whatever the tier's shadows do.
  const soffit = select(frontFacing, float(1), mix(float(1), float(0.6), is(kind, DetailKind.Slab)));
  const silver = silveredGlass(max(t.x, -1), glass, night, hash(floor(positionWorld.y.sub(up))));
  // Opaque depth still hides the wall. Only the glass between the fascia and
  // cap reproduces its attenuated room emission, with no transparent draw.
  const layout = vec3(max(pitch.mul(0.001), 0.3), max(paint.a.sub(pitch.mul(4096)).mul(0.002), 1),
    width.mul(0.05)).toVarying().setInterpolation('flat');
  const roomKey = vec3(code.sub(level.mul(1024)), level.sub(edge.mul(128)), abs(t.y)).toVarying().setInterpolation('flat');
  const mull = layout.x, fh = layout.y;
  // A return faces along the wall. Turn its normal back towards the balcony
  // front so that the returning glass projects into exactly the same room.
  const normal = normalGeometry;
  const side = vec3(normal.z.negate(), 0, normal.x).mul(select(t.z.greaterThan(0), float(1), float(-1)));
  const outward = select(t.w.lessThan(0), side, normal);
  const view = positionWorld.sub(cameraPosition).normalize();
  const facing = dot(view, outward).negate();
  const vn = max(facing, 0.08);
  const vt = dot(view, vec3(outward.z, 0, outward.x.negate()));
  const along = t.z.add(depth.mul(vt.div(vn)));
  const fy = up.sub(thickness).add(depth.mul(view.y.div(vn)));
  // Behind a clear terrace guard the sliding doors are offset by the
  // actual recess. Trace the dark frames and the pale deck onto the glass
  // instead of compositing a second transparent surface over the tower.
  const clearGuard = paint.r.lessThan(0);
  const pixel = max(fwidth(along), 1e-4);
  const post = band(wrap(t.z, mull), 0, 0.055, max(fwidth(t.z), 1e-4));
  const stile = band(wrap(along, mull), 0, 0.065, pixel);
  const deck = float(1).sub(smoothstep(-0.2, 0.2, fy));
  const reflected = mix(vec3(0.046, 0.1, 0.14), vec3(0.2, 0.33, 0.39), float(1).sub(sat(facing)));
  const clear = mix(reflected.mul(float(1).sub(stile.mul(0.7))), enamel.mul(0.48), deck);
  const guard = select(clearGuard, mix(clear, enamel.mul(0.77), post), railGlass);
  m.colorNode = mix(mix(enamel, enamel.mul(0.93), rail), guard, glass).mul(soffit).mul(silver.transmission);
  const transmitted = Fn(() => {
    const light = vec3(0).toVar();
    const px = max(fwidth(along), 1e-4).toVar();
    const py = max(fwidth(fy), 1e-4).toVar();
    If(projected.and(glass.greaterThan(0)).and(night.greaterThan(0)).and(facing.greaterThan(0)), () => {
      const { litRooms, flatW } = roomLighting(along, fy, roomKey.y, fh, mull, roomKey.x, roomKey.z, vt, view.y, vn,
        float(1).sub(sat(facing)).pow(3), px, py, night);
      const fx = wrap(along, mull);
      const door = sat(float(0.03).sub(min(fx, mull.sub(fx))).div(px).add(0.5)).mul(shown(px, mull));
      const party = band(wrap(along, flatW), 0, 0.3, px).mul(shown(px, flatW));
      const visible = band(fy, 0, fh.sub(thickness), py).mul(band(along, 0, layout.z, px))
        .mul(float(1).sub(max(door, party)));
      light.assign(litRooms.mul(roomExposure(bright)).mul(visible).mul(glass).mul(GLASS_THROUGH).mul(night));
    });
    return light;
  })();
  const trim = float(1).sub(rail).add(cap.mul(0.62)).add(post.mul(glass).mul(0.3));
  const spill = vec3(0.17, 0.139, 0.11).mul(trim).mul(night);
  // The signed fin code carries the crown's light strip in the existing paint channels.
  const litFin = is(t.x, -DetailKind.Fin);
  m.emissiveNode = silver.reflection.add(transmitted).add(select(clearGuard, spill, spill.mul(bright).mul(0.24))).add(enamel.mul(litFin).mul(night).mul(1.6));
  m.roughnessNode = mix(float(0.8), float(0.12), glass);
  m.metalnessNode = glass.mul(0.45).add(is(kind, DetailKind.Fin).mul(0.15));
  m.aoNode = float(SKY_SEEN);
  return m;
}

/** A tile's skin: position, normal, uv, the glass's colour and three looks (seven buffers, under WebGPU's eight). */
export function shaftSkinGeometry(p: ShaftSkinPart): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(p.position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(p.normal, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(p.uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(p.color, 3));
  g.setAttribute('look', new THREE.BufferAttribute(p.look, 4));
  g.setAttribute('look2', new THREE.BufferAttribute(p.look2, 4));
  g.setAttribute('look3', new THREE.BufferAttribute(p.look3, 4));
  g.setIndex(new THREE.BufferAttribute(p.index, 1));
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}

/** A tile's balconies and fins: position, normal, paint and uv (four buffers). */
export function shaftDetailGeometry(p: ShaftDetailPart): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(p.position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(p.normal, 3));
  g.setAttribute('paint', new THREE.BufferAttribute(p.paint, 4));
  g.setAttribute('uv', new THREE.BufferAttribute(p.uv, 4));
  g.setIndex(new THREE.BufferAttribute(p.index, 1));
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}

interface Part {
  mesh: THREE.Mesh;
  runs: Map<number, [number, number]>;
  /** A copy of the whole index, made at its first cut-out. */
  whole: Uint32Array | null;
}

interface ShaftTile {
  builder: ShaftBuilder | null;
  skin: Part | null;
  shown: boolean;
  /** The buildings whose shafts are in the skin, with their entries and bases (what the detail is built from). */
  towers: { b: number; entry: TowerEntry; base: number }[];
  /** The box of the shafts that have balconies or fins (x0, z0, x1, z1), or null with none. */
  box: [number, number, number, number] | null;
  detail: Part | null;
  /** The detail being built, a building at a time. */
  detailBuilder: ShaftDetailBuilder | null;
  detailNext: number;
}

/** The shafts of the tiles the podium view has built: their skins, and the balconies and fins of those near the camera. */
export class ShaftLayer {
  readonly group = new THREE.Group();
  readonly detail = new THREE.Group();
  readonly crown = new CrownLight();
  readonly skinMaterial: THREE.MeshStandardNodeMaterial;
  readonly detailMaterial: THREE.MeshStandardNodeMaterial;
  /** The range the balconies and fins are built within (m), as the skin's material knows it. */
  readonly range: THREE.UniformNode<'float', number>;
  private readonly tiles = new Map<number, ShaftTile>();
  private readonly cutOut = new Set<number>();
  /** What each building's shafts came to (tests, the debug readout). Present: the kit draws that building's shafts. */
  readonly stats = new Map<number, ShaftStats>();
  readonly counts = { shafts: 0, tiles: 0, triangles: 0, draws: 0, detailTiles: 0, detailTriangles: 0 };

  constructor(
    private readonly d: MiamiBlockout,
    night: THREE.UniformNode<'float', number>,
    private readonly tier: 'low' | 'medium' | 'high',
    private readonly lod = false,
  ) {
    this.group.name = 'miami-shafts';
    this.detail.name = 'miami-shafts:details';
    this.group.add(this.detail);
    this.range = uniform(DETAIL_RANGE[tier]);
    this.skinMaterial = shaftSkinMaterial(night, this.range, this.crown);
    this.detailMaterial = shaftDetailMaterial(night);
    if (lod) {
      this.skinMaterial.maskNode = towerMask(PROFILES[tier].miamiFar);
      this.detailMaterial.maskNode = towerMask(this.range);
    }
  }

  /** Throwaway meshes of both materials, for the shader warm-up (podium-view.ts warm). The caller frees the geometries. */
  warmMeshes(): THREE.Mesh[] {
    const tri = { position: new Float32Array(9), normal: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]), uv: new Float32Array(6), index: new Uint32Array([0, 1, 2]), runs: new Map<number, [number, number]>() };
    const skin = new THREE.Mesh(shaftSkinGeometry({ ...tri, color: new Float32Array(9), look: new Float32Array(12), look2: new Float32Array(12), look3: new Float32Array(12) }), this.skinMaterial);
    skin.castShadow = true;
    skin.receiveShadow = true;
    const detail = new THREE.Mesh(shaftDetailGeometry({ ...tri, uv: new Float32Array(12), paint: new Float32Array(12) }), this.detailMaterial);
    detail.castShadow = this.tier !== 'low';
    detail.receiveShadow = true;
    return [skin, detail];
  }

  /** Whether the kit draws building `b`'s shafts (built, whether or not its tile is shown yet). */
  has(b: number): boolean {
    return this.stats.has(b);
  }

  /** Adds building `b`'s shafts to its tile's skin. False (and nothing of it kept) if they could not be built. */
  add(key: number, b: number, entry: TowerEntry, base: number): boolean {
    if (!entry.shafts?.length) return false;
    let t = this.tiles.get(key);
    if (!t) {
      t = { builder: null, skin: null, shown: false, towers: [], box: null, detail: null, detailBuilder: null, detailNext: 0 };
      this.tiles.set(key, t);
    }
    if (t.skin) return false;
    t.builder ??= new ShaftBuilder();
    try {
      this.stats.set(b, t.builder.add(this.d, b, entry, base));
    } catch (err) {
      console.warn(`Miami shaft ${entry.key ?? entry.id} failed to build`, err);
      return false;
    }
    if (!this.lod) this.crown.add(entry);
    t.towers.push({ b, entry, base });
    if (entry.shafts.some(shaftHasDetail)) {
      const first = this.d.buildingPrism[b]!;
      for (const s of entry.shafts) {
        if (!shaftHasDetail(s)) continue;
        for (const [k] of s.prisms) {
          for (let v = this.d.ringStart[this.d.prismRing[first + k]!]!; v < this.d.ringStart[this.d.prismRing[first + k]! + 1]!; v++) {
            const [x, z] = [this.d.xz[v * 2]!, this.d.xz[v * 2 + 1]!];
            t.box = t.box ? [Math.min(t.box[0], x), Math.min(t.box[1], z), Math.max(t.box[2], x), Math.max(t.box[3], z)] : [x, z, x, z];
          }
        }
      }
    }
    return true;
  }

  /** The tile's skin is whole: its mesh is made (and joins the scene at `show`). */
  finish(key: number): void {
    const t = this.tiles.get(key);
    if (!t || t.skin || !t.builder) return;
    const part = t.builder.finish();
    t.builder = null;
    if (!part) return;
    const mesh = new THREE.Mesh(shaftSkinGeometry(part), this.skinMaterial);
    mesh.name = 'miami-shafts:skin';
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    mesh.userData.tile = key;
    mesh.userData.runs = part.runs;
    t.skin = { mesh, runs: part.runs, whole: null };
    for (const b of this.cutOut) this.applyCut(t.skin, b, true);
  }

  show(key: number): void {
    const t = this.tiles.get(key);
    if (!t?.skin || t.shown) return;
    t.shown = true;
    this.group.add(t.skin.mesh);
    this.counts.tiles++;
    this.counts.draws++;
    this.counts.triangles += t.skin.mesh.geometry.index!.count / 3;
    this.counts.shafts += t.towers.reduce((n, x) => n + (this.stats.get(x.b)?.shafts.length ?? 0), 0);
  }

  free(key: number): void {
    const t = this.tiles.get(key);
    if (!t) return;
    this.dropDetail(t);
    if (t.skin) {
      t.skin.mesh.removeFromParent();
      t.skin.mesh.geometry.dispose();
      if (t.shown) {
        this.counts.tiles--;
        this.counts.draws--;
        this.counts.triangles -= t.skin.mesh.geometry.index!.count / 3;
        this.counts.shafts -= t.towers.reduce((n, x) => n + (this.stats.get(x.b)?.shafts.length ?? 0), 0);
      }
    }
    for (const x of t.towers) {
      if (!this.lod) this.crown.free(x.entry);
      this.stats.delete(x.b);
    }
    this.tiles.delete(key);
  }

  cut(b: number, cut: boolean): void {
    if (cut === this.cutOut.has(b)) return;
    if (cut) this.cutOut.add(b);
    else this.cutOut.delete(b);
    const t = this.tiles.get(this.d.buildingTile[b]!);
    if (t?.skin) this.applyCut(t.skin, b, cut);
    if (t?.detail) this.applyCut(t.detail, b, cut);
  }

  private applyCut(p: Part, b: number, cut: boolean): void {
    const run = p.runs.get(b);
    if (!run) return;
    const index = p.mesh.geometry.index!;
    const live = index.array as Uint32Array;
    p.whole ??= live.slice();
    if (cut) live.fill(0, run[0], run[0] + run[1]);
    else live.set(p.whole.subarray(run[0], run[0] + run[1]), run[0]);
    index.needsUpdate = true;
  }

  private dropDetail(t: ShaftTile): void {
    t.detailBuilder = null;
    t.detailNext = 0;
    if (!t.detail) return;
    t.detail.mesh.removeFromParent();
    this.counts.detailTiles--;
    this.counts.draws--;
    this.counts.detailTriangles -= t.detail.mesh.geometry.index!.count / 3;
    t.detail.mesh.geometry.dispose();
    t.detail = null;
  }

  /**
   * Balconies and fins by where the camera is: built (for about `budget` ms, a building at a time, the nearest tile
   * first) for shown tiles whose shafts are within the detail range of (x, z), and freed for those that have left it.
   * `budget` Infinity builds all that are in range now (tests, the screenshot script).
   */
  update(x: number, z: number, budget: number): void {
    const start = performance.now();
    const range = this.range.value;
    const want: { key: number; t: ShaftTile; d: number }[] = [];
    for (const [key, t] of this.tiles) {
      if (!t.box || !t.shown) continue;
      const d = Math.hypot(Math.max(t.box[0] - x, 0, x - t.box[2]), Math.max(t.box[1] - z, 0, z - t.box[3]));
      if (d > range + DETAIL_KEEP) this.dropDetail(t);
      else if (d <= range && !t.detail) want.push({ key, t, d });
    }
    want.sort((a, b) => a.d - b.d);
    for (const { key, t } of want) {
      t.detailBuilder ??= new ShaftDetailBuilder({ coarse: this.tier === 'low' });
      while (t.detailNext < t.towers.length) {
        const { b, entry, base } = t.towers[t.detailNext++]!;
        if (this.stats.has(b)) t.detailBuilder.add(this.d, b, entry, base);
        if (performance.now() - start >= budget) break;
      }
      if (t.detailNext < t.towers.length) return;
      const part = t.detailBuilder.finish();
      t.detailBuilder = null;
      t.detailNext = 0;
      if (!part) {
        // Nothing came of it (every balcony face too short): never asked again.
        t.box = null;
        continue;
      }
      const mesh = new THREE.Mesh(shaftDetailGeometry(part), this.detailMaterial);
      mesh.name = 'miami-shafts:detail';
      mesh.castShadow = this.tier !== 'low';
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      mesh.userData.tile = key;
      mesh.userData.runs = part.runs;
      t.detail = { mesh, runs: part.runs, whole: null };
      for (const b of this.cutOut) this.applyCut(t.detail, b, true);
      this.detail.add(mesh);
      this.counts.detailTiles++;
      this.counts.draws++;
      this.counts.detailTriangles += part.index.length / 3;
      if (performance.now() - start >= budget) return;
    }
  }

  dispose(): void {
    for (const key of [...this.tiles.keys()]) this.free(key);
    this.group.removeFromParent();
    this.group.clear();
    this.skinMaterial.dispose();
    this.detailMaterial.dispose();
    this.cutOut.clear();
  }
}
