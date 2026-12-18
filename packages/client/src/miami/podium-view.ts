import * as THREE from 'three/webgpu';
import { abs, attribute, clamp, color, dot, float, floor, fract, fwidth, hash, length, max, min, mix, mx_noise_float, smoothstep, step, texture, uv, vec2, vec3, vertexColor } from 'three/tsl';
import { BEACH_UMBRELLA, LOUNGER, miamiBaseY, MIAMI_GROUND_FIELD, type MiamiBlockout, type MiamiGroundField } from '@game/shared';
import { PODIUM_SIGN_CELLS, shaftStarts, type TowerEntry } from '@game/shared/miami-towers';
import { BACK_TILT, canopy as umbrellaCanopy } from '../beach-view';
import { drawSignLabel, signCanvas } from '../signs';
import type { MassingTakeover } from './miami-blockout-view';
import { staticTowers, type TowerSource, type TowerTile } from './tower-source';
import { PROFILES } from '../quality';
import { TowerLod } from './tower-lod';
import { towerMask } from './tower-massing';
import type { MiamiFar } from './miami-far';
import { ShaftLayer } from './shaft-view';
import { GlassStyle, LIT_SCALE, PodiumBuilder, PODIUM_SLOTS, WallFinish, WallStyle, type PodiumPart, type PodiumSignAtlas, type PodiumSlot, type PodiumStamp, type PodiumStats } from './podium-kit';

/**
 * Real Miami's towers (MI8, #1422 and #1385; docs/miami/ARCHITECTURE.md "Towers"): every TowerEntry's podium built by
 * the kit (podium-kit.ts) on the blockout's own prisms, one mesh per material per 256 m tile, and with it the skins of
 * the shafts above (shaft-kit.ts, drawn by the ShaftLayer this view owns: shaft-view.ts). Part of MiamiView's lazy chunk.
 * The towers come a tile at a time from a TowerSource (tower-source.ts: the `miami/<district>-towers` data tables), asked
 * for when the tile's massing is first built, so nothing of a district's towers is read before one of its tiles is drawn.
 *
 * It takes the massing over, never draws on it (MassingTakeover, miami-blockout-view.ts): a tile's podiums and shafts
 * are built here a building at a time (update, on a budget), and only once they are whole does the tile's massing get
 * rebuilt without the prisms the kit draws, in the same frame the kit's meshes join the scene. A tower whose shafts
 * could not be built keeps them in the massing, starting at its podium's roof. Until then, and wherever the kit has nothing, the massing draws as it always did. A tile's
 * podiums are freed with its massing; a building cut into chunks (miami-poly-view.ts) leaves its podium out until its
 * rebuild.
 *
 * Draws per tile: `wall`, `glass`, `sign` and `detail` (pool-deck furniture, roof plant) in the near tier.
 * The district mesh carries the same podium shell beyond it. Night is emissive only: lit lobbies and shops, the
 * canopies' downlights, pool water, sign lettering. Garages stay dark behind their screens. No lights.
 */

/** What the view borrows from the city kit (kit/kit-view.ts `Kit`): its surfaces and its night uniform. Not ours to free. */
export interface PodiumKitSource {
  material(name: string): THREE.Material;
  readonly night: THREE.UniformNode<'float', number>;
}

export interface PodiumContext {
  kit: PodiumKitSource;
  tier: 'low' | 'medium' | 'high';
  /** Builds an object's shaders off the frame (the renderer's compileAsync). Absent (tests): ready at once. */
  compile?: (object: THREE.Object3D) => Promise<unknown>;
  /** The small-feature cull's detail ranges (small-cull.ts addRange and removeRange). Absent: detail draws wherever its tile does. */
  detail?: { add(object: THREE.Object3D, range: number): void; remove(object: THREE.Object3D): void };
}

export interface PodiumViewOptions {
  /** Where the towers come from, a tile at a time (the shipped tables: tower-source.ts TableTowers). */
  source?: TowerSource;
  lod?: { renderer: object; proxy: MiamiFar; table: () => TowerSource };
  /** Towers given whole instead (tests): each goes to its building's tile. */
  entries?: readonly TowerEntry[];
  /** Paints signs on a canvas (default when there's a DOM). Off: a plain stand-in (tests). */
  canvas?: boolean;
  /** Called when a tile's podiums are whole: its massing is rebuilt without them (MiamiBlockoutView.rebuild). */
  restale?: (tile: number) => void;
}

/** Signs and furniture are drawn within this far of their tile's (m; the tier's detailScale multiplies it: 150 m on Low, 225 on Medium, always on High). */
const DETAIL_RANGE = 150;
/** Sign atlas cells (px): a text each, four across. */
const CELL_W = 256;
const CELL_H = 48;
const COLS = 4;
/** Metres one repeat of the kit's concrete set covers (assets/materials/materials.json `concrete.tile`), and its colour map's mean (linear). */
const CONCRETE_TILE = 3;
const CONCRETE_MEAN = 0.62;
/** How much of the sky's image light a podium wall takes: a wall on a street sees about half the sky. */
const SKY_SEEN = 0.62;
/**
 * A repeating pattern (louvre blades, ribs, perforations) fades to its average tone between these many periods a pixel:
 * whole by 0.4 (2.5 pixels a period), under which a regular pattern beats against the pixel grid (moiré bands across a
 * garage screen seen from the street).
 */
const FADE_FROM = 0.12;
const FADE_TO = 0.4;

/** 1 where `x` is the style `s` (styles are whole numbers on every vertex of a quad). */
const is = (x: THREE.Node<'float'>, s: number): THREE.Node<'float'> => step(abs(x.sub(s)), 0.5);

/** A line `w` metres wide at distance `d` metres from its middle, softened over a pixel (`px`: metres a pixel covers there). */
const line = (d: THREE.Node<'float'>, w: number, px: THREE.Node<'float'>): THREE.Node<'float'> => float(1).sub(smoothstep(max(float(w), px).mul(0.5), max(float(w), px).mul(1.5), d));

/**
 * Everything opaque on a podium, in one material: the vertex colour is the paint, `look.x` the surface (WallStyle) and
 * the material paints its pattern from the facade metres in `uv` (along the face, up from the ground; world metres on
 * a roof): cladding joints, louvre blades with their shadow gaps, ribbed and perforated screens with the dark slot of
 * each parking deck, pavers, canopy soffits with downlights. Each pattern fades to its average tone once it is finer
 * than a pixel, so a screen never shimmers from across the street. The kit's concrete maps (shared, not ours) grain it.
 */
export function podiumWallMaterial(base: THREE.Material | null, night: THREE.UniformNode<'float', number>): THREE.MeshStandardNodeMaterial {
  const src = base as THREE.MeshStandardNodeMaterial | null;
  const m = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 });
  m.name = 'miami-podium-wall';
  const look = attribute<'vec4'>('look', 'vec4');
  const style = look.x;
  const t = uv();
  const paint = vertexColor();
  const [px, py] = [fwidth(t.x), fwidth(t.y)];

  // Cladding panels: joints every look.y metres along and look.z up (0: none), each panel a shade its own.
  const pw = max(look.y, 0.05);
  const ph = max(look.z, 0.05);
  const jx = min(fract(t.x.div(pw)), float(1).sub(fract(t.x.div(pw)))).mul(pw);
  const jy = min(fract(t.y.div(ph)), float(1).sub(fract(t.y.div(ph)))).mul(ph);
  const joints = max(line(jx, 0.018, px).mul(step(0.1, look.y)).mul(float(1).sub(smoothstep(pw.mul(0.12), pw.mul(0.4), px))), line(jy, 0.018, py).mul(step(0.1, look.z)).mul(float(1).sub(smoothstep(ph.mul(0.12), ph.mul(0.4), py))));
  const cell = floor(t.x.div(pw)).add(floor(t.y.div(ph)).mul(57.3));
  const panelTone = mix(float(1), hash(cell).mul(0.1).add(0.95), step(0.1, look.y).mul(step(0.1, look.z)));
  // The finish (look.w on a panel): honed stone is veined along its bed and its joints are hairlines; painted metal
  // panels are flat, with a sharper joint.
  const stone = is(style, WallStyle.Panel).mul(is(look.w, WallFinish.Stone));
  const metalPanel = is(style, WallStyle.Panel).mul(is(look.w, WallFinish.Metal));
  const veins = mx_noise_float(vec2(t.x.mul(0.55), t.y.mul(2.6))).mul(0.07).add(mx_noise_float(vec2(t.x.mul(2.1), t.y.mul(9))).mul(0.035)).add(1);
  const panel = panelTone.mul(float(1).sub(joints.mul(mix(mix(float(0.42), float(0.22), stone), float(0.55), metalPanel)))).mul(mix(float(1), veins, stone));

  // Louvres: blades look.y metres apart, lit on their faces, a dark gap under each; posts every 1.8 m.
  const lp = max(look.y, 0.02);
  const lf = fract(t.y.div(lp));
  const blade = smoothstep(0.2, 0.34, lf);
  const louvreNear = mix(float(0.08), mix(float(0.62), float(1.06), lf), blade).mul(float(1).sub(line(min(fract(t.x.div(1.8)), float(1).sub(fract(t.x.div(1.8)))).mul(1.8), 0.05, px).mul(0.3)));
  const louvre = mix(louvreNear, float(0.6), smoothstep(FADE_FROM, FADE_TO, py.div(lp)));

  // The dark open slot of each parking deck behind a one-piece screen: look.z a level (0: none), look.w where they start.
  const lh = max(look.z, 0.5);
  const lv = fract(t.y.sub(look.w).div(lh));
  const slot = (from: number, to: number) => smoothstep(float(from), float(from).add(py.div(lh)).add(0.01), lv).mul(float(1).sub(smoothstep(float(to), float(to).add(py.div(lh)).add(0.01), lv))).mul(step(0.6, look.z));
  // Ribs: a folded metal skin, look.y metres a rib.
  const rp = max(look.y, 0.05);
  const rf = abs(fract(t.x.div(rp)).sub(0.5)).mul(2);
  const ribNear = mix(float(0.6), float(1.04), smoothstep(0.1, 0.9, rf));
  const ribs = mix(mix(ribNear, float(0.82), smoothstep(FADE_FROM, FADE_TO, px.div(rp))), float(0.07), slot(0.42, 0.62));
  // Perforated panels: 12 cm holes, a seam between panels look.y metres wide.
  // A perforated skin is a veil, not a grid: the open deck behind it is a darker band under each slab's paler edge
  // (a clean edge: the slab's own; a soft one read as a blurred texture), the panel seams hairlines.
  const hole = float(1).sub(smoothstep(0.26, 0.34, length(fract(t.div(0.12)).sub(0.5))));
  const holes = mix(float(1).sub(hole.mul(0.72)), float(0.8), smoothstep(FADE_FROM, FADE_TO, max(px, py).div(0.12)));
  const seam = line(min(fract(t.x.div(rp)), float(1).sub(fract(t.x.div(rp)))).mul(rp), 0.02, px).mul(float(1).sub(smoothstep(rp.mul(0.12), rp.mul(0.4), px)));
  const behind = smoothstep(0.16, 0.22, lv).mul(float(1).sub(smoothstep(0.7, 0.76, lv))).mul(step(0.6, look.z));
  const perforated = holes.mul(float(1).sub(seam.mul(0.22))).mul(mix(float(1.04), float(0.6), behind));

  // Pavers: look.y metres square, in world metres.
  const dp = max(look.y, 0.1);
  const dj = max(line(min(fract(t.x.div(dp)), float(1).sub(fract(t.x.div(dp)))).mul(dp), 0.012, px), line(min(fract(t.y.div(dp)), float(1).sub(fract(t.y.div(dp)))).mul(dp), 0.012, py)).mul(float(1).sub(smoothstep(dp.mul(0.15), dp.mul(0.5), max(px, py))));
  const deck = hash(floor(t.x.div(dp)).add(floor(t.y.div(dp)).mul(91.7))).mul(0.12).add(0.94).mul(float(1).sub(dj.mul(0.35)));

  // A soffit's downlights: a disc every look.y metres, bright at night (look.w: how strong).
  const sp = max(look.y, 0.5);
  const d = length(fract(t.div(sp)).sub(0.5)).mul(sp);
  const disc = float(1).sub(smoothstep(0.05, 0.085, d)).mul(float(1).sub(is(look.z, 1)));
  // The pool court's recessed lights throw a warm halo across the paving.
  const wash = is(look.z, 3).mul(float(1).sub(smoothstep(0, 2.6, d)).pow(3));
  // A timber soffit (look.z 2): boards 14 cm wide along the face, each its own tone, a shadow line between them and
  // butt joints every 3.6 m staggered board to board; faded to the mean where a board is finer than a pixel.
  const bw = 0.14;
  const board = floor(t.y.div(bw));
  const boardGap = line(min(fract(t.y.div(bw)), float(1).sub(fract(t.y.div(bw)))).mul(bw), 0.012, py);
  const butt = line(abs(fract(t.x.div(3.6).add(hash(board))).sub(0.5)).mul(3.6), 0.01, px);
  const boardsNear = hash(board.add(floor(t.x.div(3.6).add(hash(board))).mul(7.1))).mul(0.24).add(0.88).mul(float(1).sub(max(boardGap, butt).mul(0.5)));
  const timber = mix(float(1), mix(boardsNear, float(0.97), smoothstep(FADE_FROM, FADE_TO, py.div(bw))), is(look.z, 2));

  // Lawn and clipped hedges: mown grass mottled over a few metres, speckled close up.
  const lawn = mx_noise_float(t.mul(0.35)).mul(0.14).add(mx_noise_float(t.mul(6.3)).mul(0.1)).add(1);

  const [isPanel, isLouvre, isRibs, isPerf, isDeck, isSoffit, isLawn] = [is(style, WallStyle.Panel), is(style, WallStyle.Louvre), is(style, WallStyle.Ribs), is(style, WallStyle.Perforated), is(style, WallStyle.Deck), is(style, WallStyle.Soffit), is(style, WallStyle.Lawn)];
  const tone = isPanel.mul(panel).add(isLouvre.mul(louvre)).add(isRibs.mul(ribs)).add(isPerf.mul(perforated)).add(isDeck.mul(deck)).add(is(style, WallStyle.Dark)).add(is(style, WallStyle.Metal)).add(isSoffit.mul(disc.mul(0.25).add(1)).mul(timber)).add(isLawn.mul(lawn));
  // Grain from the concrete set where the surface is masonry (less on metal skins, none on plain metal).
  let grain: THREE.Node<'float'> = float(1);
  if (src?.map) {
    const fine = dot(texture(src.map, t.div(CONCRETE_TILE)).rgb, vec3(1 / 3)).div(CONCRETE_MEAN);
    const coarse = dot(texture(src.map, t.div(CONCRETE_TILE * 5.3).add(vec2(0.31, 0.57))).rgb, vec3(1 / 3)).div(CONCRETE_MEAN);
    const masonry = isPanel.mul(mix(mix(float(1), float(0.55), stone), float(0.12), metalPanel)).add(isDeck).add(isSoffit.mul(0.3)).add(isLouvre.add(isRibs).add(isPerf).mul(0.25));
    grain = mix(float(1), fine.sub(1).mul(1.1).add(1).mul(coarse.sub(1).mul(0.6).add(1)).clamp(0.6, 1.3), masonry.min(1));
    if (src.normalMap) {
      m.normalMap = src.normalMap;
      m.normalScale.set(0.7, 0.7);
    }
  }
  m.colorNode = paint.mul(tone).mul(grain);
  const metal = isLouvre.add(isRibs).add(isPerf).add(is(style, WallStyle.Metal));
  m.roughnessNode = mix(mix(mix(float(0.9), float(0.58), stone), float(0.44), metalPanel), float(0.46), metal.min(1));
  m.metalnessNode = metal.min(1).mul(0.22).add(metalPanel.mul(0.3));
  m.aoNode = float(SKY_SEEN);
  // Night: the downlights in a soffit and the glow they throw back on it. By day, a little warm bounce off the pavement
  // on what faces down or sideways (as the heroes' stucco: the sky's image light alone turns shaded cream walls blue).
  const lit = isSoffit.mul(look.w).mul(night);
  const bounce = paint.mul(tone).mul(color(0xffe2bd)).mul(float(1).sub(night)).mul(0.08).mul(float(1).sub(is(style, WallStyle.Dark)));
  m.emissiveNode = color(0xffe6c0).mul(disc.mul(2.6).add(0.22).add(wash)).mul(lit).add(bounce);
  return m;
}

/**
 * Glazing and pool water. `look` (podium-kit.ts GlassStyle): the style and how lit the room behind is at night, the
 * mullions' spacing, the pane's foot and its height. Mullions and transoms are painted from the facade metres. At night
 * a lobby is a warm room seen through the glass (a lit ceiling, a darker floor, the dark shapes of its columns and
 * desk), a shop a brighter one with its display low down, upper glazing a scatter of lit rooms; by day a faint ghost
 * of the same room keeps the glass from being one flat mirror.
 */
export function podiumGlassMaterial(night: THREE.UniformNode<'float', number>): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ vertexColors: false, roughness: 0.08, metalness: 0.45 });
  m.name = 'miami-podium-glass';
  const look = attribute<'vec4'>('look', 'vec4');
  const style = floor(look.x.add(0.001));
  const lit = fract(look.x.add(0.001)).div(LIT_SCALE).clamp(0, 1);
  const tint = attribute<'vec3'>('color', 'vec3');
  const t = uv();
  const [px, py] = [fwidth(t.x), fwidth(t.y)];
  const mw = max(look.y, 0.3);
  const up = clamp(t.y.sub(look.z).div(max(look.w, 0.1)), 0, 1);
  const [lobby, shop, office, water, clear] = [is(style, GlassStyle.Lobby), is(style, GlassStyle.Shop), is(style, GlassStyle.Office), is(style, GlassStyle.Water), is(style, GlassStyle.Clear)];
  // Frames: a mullion every mw metres; a lobby's transom at door height; a storey's sill and head on upper glazing.
  const mullion = line(min(fract(t.x.div(mw)), float(1).sub(fract(t.x.div(mw)))).mul(mw), 0.055, px).mul(float(1).sub(smoothstep(mw.mul(0.15), mw.mul(0.5), px)));
  const transom = line(abs(t.y.sub(look.z).sub(2.75)), 0.06, py).mul(lobby.add(shop.mul(step(3.4, look.w))));
  const storey = fract(t.y.sub(look.z).div(max(look.w, 0.5)));
  const frame = max(mullion.mul(float(1).sub(water)), transom).clamp(0, 1);

  // The room behind, 0..1 (a share of full brightness).
  const along = t.x;
  const columns = float(1).sub(line(abs(fract(along.div(7.2)).sub(0.5)).mul(7.2), 0.7, px).mul(0.55));
  const lobbyRoom = mix(float(0.22), float(0.62), smoothstep(0.05, 0.6, up)).add(smoothstep(0.82, 0.95, up).mul(0.38)).mul(columns).mul(float(1).sub(smoothstep(0.0, 0.05, up).oneMinus().mul(0.5)));
  const desk = smoothstep(0.03, 0.06, up).mul(float(1).sub(smoothstep(0.16, 0.2, up))).mul(step(0.62, fract(along.mul(0.13).add(lit.mul(7.3))))).mul(0.5);
  const goods = smoothstep(0.02, 0.06, up).mul(float(1).sub(smoothstep(0.3, 0.42, up))).mul(step(0.35, fract(along.mul(0.61).add(lit.mul(3.7))))).mul(0.45);
  const shopRoom = mix(float(0.5), float(0.95), smoothstep(0.1, 0.9, up)).mul(float(1).sub(goods));
  // Upper glazing: rooms two mullions wide, one storey high; about one in four lit, each its own brightness and bulb.
  const room = floor(along.div(mw.mul(2))).add(floor(t.y.sub(look.z).div(max(look.w, 0.5))).mul(37.7));
  const roomLit = step(hash(room), 0.24).mul(hash(room.add(11.3)).mul(0.5).add(0.5));
  const officeRoom = roomLit.mul(mix(float(0.45), float(1), smoothstep(0.1, 0.8, storey)));
  const bulb = mix(color(0xffc98f), color(0xdfe9ff), hash(room.add(5.1)).pow(3));
  // Each bay its own room, by how lit the kit made it (one value a pane, so a room never changes across a pane): a
  // lobby warmer or paler than the next, a shop under warm lamps or cool ones, its back wall its own tone. The kit
  // shuts one shop in six and leaves one glazed room in five dark.
  const bay = floor(lit.mul(211).add(0.5));
  const lobbyLamp = mix(color(0xffc98f), color(0xffe6c8), hash(bay.add(1.7)));
  const shopLamp = mix(color(0xffc27e), color(0xe6ecff), hash(bay.add(6.9)).pow(0.8));
  const shopWall = hash(bay.add(8.3)).mul(0.45).add(0.55);
  const glow = lobby.mul(lobbyLamp).mul(lobbyRoom.mul(float(1).sub(desk))).mul(lit.mul(0.5)).add(shop.mul(shopLamp).mul(shopRoom).mul(shopWall).mul(lit.mul(0.5))).add(office.mul(bulb).mul(officeRoom).mul(0.7));
  // Lit basins carry their half width in look.w. The gradient follows
  // the underwater lamps on the two long sides in local deck metres.
  const depth = max(look.w.sub(abs(t.y)), 0);
  const fixture = abs(fract(t.x.div(5)).sub(0.5)).mul(5);
  const glowAtEdge = float(1).sub(smoothstep(0, 4.2, length(vec2(fixture, depth))));
  const basin = mix(vec3(0.006, 0.15, 1.06), vec3(0.12, 1.8, 3.1), glowAtEdge);
  const pool = mix(color(0x35c2e2), basin, step(0.01, look.w).mul(night)).mul(water);

  // What street-level glass mirrors: the sky up high, and below a skyline (stepped, a block every 11 m, each its own
  // height) the darker fronts across the street. Each pane a shade its own. Upper glazing mirrors only sky.
  // Dark, as glass is against a bright sky: the tint is most of what a pane shows, the sky's own image comes from
  // the environment on top of it. Panes differ by a tenth or so (no two sheets sit quite alike).
  const sky = mix(float(0.22), float(0.46), smoothstep(0, 0.9, up));
  const skyline = hash(floor(along.div(11)).add(3.3)).mul(0.3).add(0.16);
  const street = float(1).sub(smoothstep(skyline.sub(0.012), skyline.add(0.012), up)).mul(lobby.add(shop).min(1));
  const paneKey = floor(along.div(mw)).add(floor(t.y.sub(look.z).div(2.75)).mul(13.1));
  const pane = hash(paneKey).mul(0.26).add(0.84);
  const mirrored = mix(sky, float(0.13), street.mul(0.7)).mul(pane);
  // Less blue than the tint alone: glass against a bright sky is nearer grey-green than baby blue.
  const grey = dot(tint, vec3(0.3, 0.55, 0.15));
  const body = mix(tint, vec3(grey, grey.mul(1.03), grey.mul(1.02)), float(0.4).mul(float(1).sub(water.add(clear).min(1))));
  const glass = body.mul(mix(mirrored, float(1), water.add(clear).min(1)));
  m.colorNode = mix(glass, vec3(0.03, 0.032, 0.035), frame);
  m.roughnessNode = mix(mix(hash(paneKey.add(3.7)).mul(0.07).add(0.04), float(0.03), water), float(0.5), frame);
  m.metalnessNode = mix(float(0.45), float(0.05), water.add(clear).min(1));
  // By day: the ghost of the room, and the pool's own blue (so it reads turquoise, not a mirror of the sky).
  const day = float(1).sub(night);
  m.emissiveNode = glow.mul(float(1).sub(frame)).mul(night.add(day.mul(0.07))).add(pool.mul(night.mul(0.85).add(day.mul(0.16))));
  return m;
}

/** Lettering: cut-out letters from the sign atlas in the vertex colour, glowing at night. */
export function podiumSignMaterial(atlas: THREE.Texture, night: THREE.UniformNode<'float', number>): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ alphaTest: 0.5, roughness: 0.5, metalness: 0.1 });
  m.name = 'miami-podium-sign';
  const art = texture(atlas, uv());
  const paint = attribute<'vec3'>('color', 'vec3');
  m.colorNode = art.rgb.mul(paint);
  m.opacityNode = art.a;
  m.emissiveNode = art.rgb.mul(paint).mul(night).mul(1.9);
  return m;
}

/** Texts on the podiums' signs: the towers' shop names and canopy lettering, and the garages' word. */
export function podiumSignTexts(entries: readonly TowerEntry[]): string[] {
  const out = new Set<string>(['PARK']);
  for (const e of entries) {
    for (const s of e.podium.signs) out.add(s.text);
    for (const c of e.podium.canopies) if (c.text) out.add(c.text);
  }
  return [...out].sort();
}

/**
 * The podiums' sign atlas: a cell per text, painted with the name signs' own lettering (signs.ts drawSignLabel). One
 * small canvas for every tower (a cell 256 by 48 px: 0.5 m letters at about 70 px a metre), PODIUM_SIGN_CELLS cells of
 * it (tower-record.ts; a test holds the towers' texts under it). Texts join as their tower tables arrive (`ensure`):
 * each takes the next free cell, so a text's place never moves once a mesh carries its uvs.
 */
export class PodiumSigns implements PodiumSignAtlas {
  private readonly cells = new Map<string, { uv: [number, number, number, number]; aspect: number }>();
  readonly rows: number;
  /** Set when a text was painted since the texture was last sent (the view clears it). */
  dirty = false;

  /** `paint`: draws text `i` in its cell and answers its painted width (px). Absent (tests): a plain stand-in width. */
  constructor(readonly capacity = PODIUM_SIGN_CELLS, private readonly paint: (text: string, cell: number) => number = () => CELL_W * 0.8) {
    this.rows = Math.max(1, Math.ceil(capacity / COLS));
  }

  /** Gives every text a cell (painted now). True when any was new. */
  ensure(texts: Iterable<string>): boolean {
    let added = false;
    for (const text of texts) {
      if (this.cells.has(text)) continue;
      const i = this.cells.size;
      if (i >= this.capacity) {
        console.warn(`Miami podium signs: no cell left for "${text}" (${this.capacity})`);
        break;
      }
      const [c, r] = [i % COLS, Math.floor(i / COLS)];
      const w = Math.min(CELL_W - 4, Math.max(8, this.paint(text, i)));
      const [x0, x1] = [c * CELL_W + (CELL_W - w) / 2, c * CELL_W + (CELL_W + w) / 2];
      const H = this.rows * CELL_H;
      // Half a texel in, so filtering never reaches the next cell. v runs up: the cell's bottom first.
      this.cells.set(text, { uv: [(x0 + 0.5) / (COLS * CELL_W), 1 - ((r + 1) * CELL_H - 0.5) / H, (x1 - 0.5) / (COLS * CELL_W), 1 - (r * CELL_H + 0.5) / H], aspect: w / CELL_H });
      added = true;
    }
    if (added) this.dirty = true;
    return added;
  }

  get size(): number {
    return this.cells.size;
  }

  sign(text: string): { uv: readonly [number, number, number, number]; aspect: number } {
    return this.cells.get(text) ?? { uv: [0, 0, 0, 0], aspect: 1 };
  }

  /** An atlas on a canvas (with a DOM): each text is painted into its cell as it joins, laid out by its painted width. */
  static onCanvas(capacity = PODIUM_SIGN_CELLS): { signs: PodiumSigns; canvas: HTMLCanvasElement } {
    const rows = Math.max(1, Math.ceil(capacity / COLS));
    const px = 36;
    const { canvas, ctx } = signCanvas(COLS * CELL_W, rows * CELL_H, px);
    const signs = new PodiumSigns(capacity, (text, i) => drawSignLabel(ctx, text.toUpperCase(), '#ffffff', (i % COLS) * CELL_W + CELL_W / 2, Math.floor(i / COLS) * CELL_H + CELL_H / 2 + 2, CELL_W, px));
    return { signs, canvas };
  }
}

/** A three.js geometry list as a stamp for the kit: positions, normals, one colour, triangles. */
function stampOf(parts: readonly { geometry: THREE.BufferGeometry; color: THREE.Color | null }[]): PodiumStamp {
  const position: number[] = [];
  const normal: number[] = [];
  const colour: number[] = [];
  const index: number[] = [];
  for (const { geometry, color: c } of parts) {
    const g = geometry;
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const v0 = position.length / 3;
    const [P, N, C] = [g.getAttribute('position'), g.getAttribute('normal'), g.getAttribute('color')];
    for (let i = 0; i < P.count; i++) {
      position.push(P.getX(i), P.getY(i), P.getZ(i));
      normal.push(N.getX(i), N.getY(i), N.getZ(i));
      if (c) colour.push(c.r, c.g, c.b);
      else colour.push(C ? C.getX(i) : 1, C ? C.getY(i) : 1, C ? C.getZ(i) : 1);
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) index.push(v0 + g.index.getX(i));
    else for (let i = 0; i < P.count; i++) index.push(v0 + i);
    geometry.dispose();
  }
  return { position, normal, color: colour, index };
}

/**
 * A pool deck's lounger and umbrella, as stamps. The lounger is the beach's (its size and its back's tilt: shared
 * leisure/beach.ts LOUNGER, beach-view.ts BACK_TILT) cut down to what reads from a roof across the street: a seat and a
 * raised back cushion on two rails and four legs, 76 triangles (the beach's own is 900 to 1,500, and a deck has a
 * dozen). The umbrella is the beach's canopy on a pole.
 */
export function poolStamps(): { lounger: PodiumStamp; umbrella: PodiumStamp } {
  const { length: L, width: W, height: H } = LOUNGER;
  const frame = new THREE.Color(0xe9e9e6);
  const cushion = new THREE.Color(0xd9d2c2);
  const seat = H - 0.09;
  const back = 0.7;
  const box = (w: number, h: number, d: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
  const tilt = (g: THREE.BufferGeometry) => g.translate(-back / 2, 0, 0).rotateZ(BACK_TILT).translate(-L / 2 + back, seat + 0.05, 0);
  const leg = (x: number, z: number) => new THREE.CylinderGeometry(0.02, 0.02, seat - 0.04, 4, 1, true).translate(x, (seat - 0.04) / 2, z);
  const bed = stampOf([
    { geometry: box(L - back - 0.05, 0.1, W - 0.04, back / 2 + 0.02, seat + 0.07, 0), color: cushion },
    { geometry: tilt(box(back, 0.1, W - 0.04, 0, 0.02, 0)), color: cushion },
    ...[-1, 1].map((s) => ({ geometry: box(L, 0.07, 0.035, 0, seat - 0.01, s * (W / 2 - 0.03)), color: frame })),
    ...[-1, 1].flatMap((s) => [L / 2 - 0.1, -L / 2 + 0.12].map((x) => ({ geometry: leg(x, s * (W / 2 - 0.03)), color: frame }))),
  ]);
  const pole = new THREE.CylinderGeometry(0.025, 0.025, BEACH_UMBRELLA.height, 6, 1, true).translate(0, BEACH_UMBRELLA.height / 2, 0);
  const shade = umbrellaCanopy(new THREE.Color(0xd8c9a8));
  return { lounger: bed, umbrella: stampOf([{ geometry: pole, color: frame }, { geometry: shade, color: null }]) };
}

/** A slot's geometry: position, normal, uv, colour and look (five buffers, under WebGPU's eight). */
export function podiumGeometry(p: PodiumPart): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(p.position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(p.normal, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(p.uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(p.color, 3));
  g.setAttribute('look', new THREE.BufferAttribute(p.look, 4));
  g.setIndex(new THREE.BufferAttribute(p.index, 1));
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}

interface TilePart {
  mesh: THREE.Mesh;
  runs: Map<number, [number, number]>;
  /** A copy of the whole index, made at its first cut-out. */
  whole: Uint32Array | null;
}

interface Tile {
  owners: readonly number[];
  /** Its towers have come from the source (until then nothing of it is queued or taken over). */
  loaded: boolean;
  /** The tile's towers, nearest the tile's first building first. */
  buildings: number[];
  builder: PodiumBuilder | null;
  next: number;
  /** Built and waiting for the massing's rebuild (or shown). */
  parts: Map<PodiumSlot, TilePart> | null;
  shown: boolean;
  /** Where its towers stand (for nearest-first building). */
  x: number;
  z: number;
}

export class PodiumView implements MassingTakeover {
  /** The near walls and glass. */
  readonly group = new THREE.Group();
  /** Signs and furniture, sharing the walls’ distance mask when the district shell is active. */
  readonly detail = new THREE.Group();
  /** Resolves when the materials' shaders are built (the kit takes nothing over before). */
  readonly ready: Promise<void>;
  private active = false;
  private disposed = false;
  /** The towers known now, by building: those of the tiles whose massing is built. */
  private readonly entries = new Map<number, TowerEntry>();
  private readonly index: ReadonlyMap<string, number>;
  private readonly source: TowerSource;
  /** Each tile's state while its massing is built (grid.ts tileKey). */
  private readonly tiles = new Map<number, Tile>();
  /** Tiles whose towers are still on their way from the source. */
  private waiting = 0;
  /** Where the camera last stood (update): the shafts' balconies and fins are built round it. */
  private eye: [number, number] | null = null;
  private readonly signTexture: THREE.Texture;
  private readonly queue: number[] = [];
  private readonly cutOut = new Set<number>();
  private readonly owned: { dispose(): void }[] = [];
  private readonly materials: Record<PodiumSlot, THREE.Material>;
  private readonly signs: PodiumSigns;
  private readonly stamps: { lounger: PodiumStamp; umbrella: PodiumStamp };
  /** What each built podium came to, by building (tests, the debug readout). */
  readonly stats = new Map<number, PodiumStats>();
  readonly counts = { towers: 0, podiums: 0, tiles: 0, triangles: 0, draws: 0 };
  /** The shafts over the podiums: built, shown, cut and freed with them. */
  readonly shafts: ShaftLayer;
  readonly lod?: TowerLod;

  constructor(
    private readonly d: MiamiBlockout,
    private readonly ctx: PodiumContext,
    private readonly field: MiamiGroundField | null = MIAMI_GROUND_FIELD,
    private readonly opts: PodiumViewOptions = {},
  ) {
    this.group.name = 'miami-podiums';
    this.detail.name = 'miami-podiums:detail';
    this.group.add(this.detail);
    this.shafts = new ShaftLayer(d, ctx.kit.night, ctx.tier, !!opts.lod);
    if (opts.lod) this.lod = new TowerLod(d, field, ctx, this.shafts.crown, opts.lod.renderer, opts.lod.proxy, opts.lod.table, (key) => this.retile(key));
    this.index = this.lod?.index ?? new Map(d.ids.map((id, b) => [id, b]));
    this.source = this.lod ?? opts.source ?? staticTowers(d, opts.entries ?? []);
    const night = ctx.kit.night;
    const useCanvas = opts.canvas ?? typeof document !== 'undefined';
    let tex: THREE.Texture;
    if (useCanvas) {
      const painted = PodiumSigns.onCanvas();
      this.signs = painted.signs;
      tex = new THREE.CanvasTexture(painted.canvas);
      tex.anisotropy = ctx.tier === 'low' ? 2 : 8;
    } else {
      this.signs = new PodiumSigns();
      tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    }
    this.signs.ensure(['PARK']);
    this.signs.dirty = false;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    this.signTexture = tex;
    this.stamps = poolStamps();
    let concrete: THREE.Material | null;
    try {
      concrete = ctx.kit.material('concrete');
    } catch {
      concrete = null;
    }
    const wall = podiumWallMaterial(concrete, night);
    this.materials = { wall, glass: podiumGlassMaterial(night), sign: podiumSignMaterial(tex, night), detail: wall };
    if (this.lod) {
      const mask = towerMask(PROFILES[ctx.tier].miamiNear);
      for (const m of Object.values(this.materials)) (m as THREE.NodeMaterial).maskNode = mask;
    }
    this.owned.push(tex, wall, this.materials.glass, this.materials.sign);
    if (!this.lod) ctx.detail?.add(this.detail, DETAIL_RANGE);
    this.ready = this.warm().catch((e: unknown) => {
      // Take over all the same (the first frames compile on the fly), through activate(): it queues the tiles the
      // massing has already built, which setting the flag alone would leave out for good.
      console.warn('Miami podiums: shader warm-up failed', e);
      this.activate();
    });
  }

  /** Builds the materials' shaders off the frame, on throwaway meshes, then lets the kit take the towers over. */
  private async warm(): Promise<void> {
    if (this.ctx.compile) {
      const holder = new THREE.Group();
      const shaftMeshes = this.shafts.warmMeshes();
      holder.add(...shaftMeshes);
      const g = podiumGeometry({ position: new Float32Array(9), normal: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]), uv: new Float32Array(6), color: new Float32Array(9), look: new Float32Array(12), index: new Uint32Array([0, 1, 2]), runs: new Map() });
      for (const s of ['wall', 'glass', 'sign'] as const) {
        const mesh = new THREE.Mesh(g, this.materials[s]);
        mesh.castShadow = s === 'wall';
        mesh.receiveShadow = true;
        holder.add(mesh);
      }
      await this.ctx.compile(holder).finally(() => {
        g.dispose();
        for (const mesh of shaftMeshes) mesh.geometry.dispose();
      });
    }
    if (this.disposed) return;
    this.activate();
  }

  /** Lets the kit take podiums over now (the perf check's whole-Miami build, tests): what is built plain is queued. */
  activate(): void {
    if (this.active || this.disposed) return;
    this.active = true;
    for (const [key, t] of this.tiles) if (t.loaded && t.buildings.length && !t.parts && !this.queue.includes(key)) this.queue.push(key);
  }

  // ---- MassingTakeover ----

  prism(b: number, k: number): number | null | undefined {
    const e = this.entries.get(b);
    if (!e || !this.tiles.get(this.d.buildingTile[b]!)?.parts || !this.stats.has(b)) return undefined;
    // A shaft prism: the kit's once its skin is built; until then (or if it could not be) the massing draws it from
    // where it starts (its podium's roof, where it stands in one).
    const from = shaftStarts(e).find(([p]) => p === k)?.[1];
    if (from !== undefined) return this.shafts.has(b) ? null : from;
    return e.podium.tiers.some((t) => t.prism === k || t.also?.includes(k)) ? null : undefined;
  }

  /** Queue a newly available tower tile directly. Only rebuild again when relinquishing an existing takeover. */
  retile(key: number): void {
    const t = this.tiles.get(key);
    if (!t || !t.loaded) return;
    if (this.lod && !t.buildings.length) return this.arrived(key, t, this.lod.tile(key), t.owners);
    this.tileFreed(key);
    if (this.opts.restale) this.opts.restale(key);
  }

  tileBuilt(key: number, buildings: readonly number[]): void {
    let t = this.tiles.get(key);
    if (t) {
      // Its massing was rebuilt without its podiums: they join the scene now.
      if (t.parts && !t.shown) this.show(key, t);
      return;
    }
    // First built: its towers are asked for (at once from a table already in, or after its district's fetch).
    t = { owners: buildings, loaded: false, buildings: [], builder: null, next: 0, parts: null, shown: false, x: 0, z: 0 };
    this.tiles.set(key, t);
    const tile = t;
    const got = this.source.tile(key);
    if (!(got instanceof Promise)) return this.arrived(key, tile, got, buildings);
    this.waiting++;
    got.then(
      (g) => {
        this.waiting--;
        this.arrived(key, tile, g, buildings);
      },
      (err: unknown) => {
        this.waiting--;
        if (!this.disposed) console.warn('Miami towers: a tile could not be read', err);
      },
    );
  }

  /** A tile's towers have come: they are known from here on, and (once the kit is active) queued to build. */
  private arrived(key: number, t: Tile, got: TowerTile, buildings: readonly number[]): void {
    // Freed (or freed and built again) while its towers were on their way: that answer is dropped.
    if (this.disposed || this.tiles.get(key) !== t) return;
    t.loaded = true;
    if (this.signs.ensure(got.texts ?? podiumSignTexts(got.entries))) {
      this.signs.dirty = false;
      this.signTexture.needsUpdate = true;
    }
    let [x, z, n] = [0, 0, 0];
    for (const e of got.entries) {
      const b = this.index.get(e.id);
      if (b === undefined || !buildings.includes(b)) continue;
      this.entries.set(b, e);
      t.buildings.push(b);
      const v = this.d.ringStart[this.d.prismRing[this.d.buildingPrism[b]!]!]!;
      [x, z, n] = [x + this.d.xz[v * 2]!, z + this.d.xz[v * 2 + 1]!, n + 1];
    }
    this.counts.towers = this.entries.size;
    if (!n) return;
    [t.x, t.z] = [x / n, z / n];
    if (this.active) this.queue.push(key);
  }

  tileFreed(key: number): void {
    const t = this.tiles.get(key);
    if (!t) return;
    const q = this.queue.indexOf(key);
    if (q >= 0) this.queue.splice(q, 1);
    if (t.parts) {
      for (const p of t.parts.values()) {
        p.mesh.removeFromParent();
        if (t.shown) {
          this.counts.triangles -= p.mesh.geometry.index!.count / 3;
          this.counts.draws--;
        }
        p.mesh.geometry.dispose();
      }
    }
    if (t.shown) this.counts.tiles--;
    this.shafts.free(key);
    for (const b of t.buildings) {
      if (this.stats.delete(b) && t.shown) this.counts.podiums--;
      this.lod?.show(b, false);
      this.entries.delete(b);
    }
    this.counts.towers = this.entries.size;
    this.tiles.delete(key);
  }

  cut(b: number, cut: boolean): void {
    if (cut === this.cutOut.has(b)) return;
    if (cut) this.cutOut.add(b);
    else this.cutOut.delete(b);
    const parts = this.tiles.get(this.d.buildingTile[b]!)?.parts;
    if (parts) for (const p of parts.values()) this.applyCut(p, b, cut);
    this.shafts.cut(b, cut);
    this.lod?.cut(b, cut);
  }

  private applyCut(p: TilePart, b: number, cut: boolean): void {
    const run = p.runs.get(b);
    if (!run) return;
    const index = p.mesh.geometry.index!;
    const live = index.array as Uint32Array;
    p.whole ??= live.slice();
    if (cut) live.fill(0, run[0], run[0] + run[1]);
    else live.set(p.whole.subarray(run[0], run[0] + run[1]), run[0]);
    index.needsUpdate = true;
  }

  // ---- building ----

  /** Tiles whose podiums are still to build. */
  get pending(): number {
    return this.queue.length;
  }

  /**
   * Builds queued tiles' podiums and shafts for about `budget` ms, the tile nearest (x, z) first, a building at a time;
   * then, with what is left of it, the balconies and fins of the shafts near (x, z) (shaft-view.ts ShaftLayer.update).
   */
  update(x: number, z: number, budget: number): void {
    this.eye = [x, z];
    if (!this.active) return;
    const start = performance.now();
    this.lod?.step(budget);
    if (this.queue.length && (!this.lod || performance.now() - start < budget)) this.build(x, z, budget, start);
    const left = budget - (performance.now() - start);
    if (!this.queue.length && left > 0) this.shafts.update(x, z, left);
  }

  private build(x: number, z: number, budget: number, start: number): void {
    const d2 = (key: number) => {
      const t = this.tiles.get(key)!;
      return (t.x - x) ** 2 + (t.z - z) ** 2;
    };
    this.queue.sort((a, b) => d2(b) - d2(a));
    do {
      const key = this.queue[this.queue.length - 1]!;
      if (this.step(key)) this.queue.pop();
    } while (this.queue.length && performance.now() - start < budget);
  }

  /** Tiles whose towers are still on their way from the source (a district's table being fetched, a tile being read). */
  get loading(): number {
    return this.waiting;
  }

  /**
   * Builds every queued tile's podiums now (tests, the perf check's whole-Miami build). False while some tiles' towers
   * are still on their way: call again.
   */
  buildAll(): boolean {
    this.activate();
    if (this.lod && !this.lod.step(Infinity)) return false;
    while (this.queue.length) {
      const key = this.queue[this.queue.length - 1]!;
      while (!this.step(key));
      this.queue.pop();
    }
    // And the balconies and fins of the shafts near where the camera last stood.
    if (this.eye) this.shafts.update(this.eye[0], this.eye[1], Infinity);
    return this.waiting === 0;
  }

  /** One building of a tile's podiums; true when the tile is whole (its meshes made, its massing asked to rebuild). */
  private step(key: number): boolean {
    const t = this.tiles.get(key);
    if (!t || t.parts) return true;
    t.builder ??= new PodiumBuilder({ coarse: this.ctx.tier === 'low', atlas: this.signs, ...this.stamps });
    const b = t.buildings[t.next++];
    if (b !== undefined) {
      const e = this.entries.get(b)!;
      const base = miamiBaseY(this.d, b, this.field);
      try {
        this.stats.set(b, t.builder.add(this.d, b, e, base));
        // Its shafts, once its podium stands (with no podium the massing keeps the building whole).
        this.shafts.add(key, b, e, base);
      } catch (err) {
        // The builder took back whatever it had added of it (PodiumBuilder.add), and with no stats the massing keeps
        // drawing the building whole (prism()): never half a podium inside a prism.
        console.warn(`Miami podium ${e.key ?? e.id} failed to build`, err);
      }
      if (t.next < t.buildings.length) return false;
    }
    const parts = new Map<PodiumSlot, TilePart>();
    for (const [slot, part] of t.builder.finish()) {
      const mesh = new THREE.Mesh(podiumGeometry(part), this.materials[slot]);
      mesh.name = `miami-podiums:${slot}`;
      mesh.castShadow = slot === 'wall' || (slot === 'detail' && this.ctx.tier !== 'low');
      mesh.receiveShadow = slot !== 'sign';
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      mesh.userData.tile = key;
      const tp: TilePart = { mesh, runs: part.runs, whole: null };
      for (const cut of this.cutOut) this.applyCut(tp, cut, true);
      parts.set(slot, tp);
    }
    t.builder = null;
    t.parts = parts;
    this.shafts.finish(key);
    if (this.opts.restale) this.opts.restale(key);
    else this.show(key, t);
    return true;
  }

  private show(key: number, t: Tile): void {
    t.shown = true;
    this.shafts.show(key);
    if (this.lod) for (const b of t.buildings) if (this.stats.has(b)) this.lod.show(b, true);
    for (const slot of PODIUM_SLOTS) {
      const p = t.parts!.get(slot);
      if (!p) continue;
      (slot === 'sign' || slot === 'detail' ? this.detail : this.group).add(p.mesh);
      this.counts.triangles += p.mesh.geometry.index!.count / 3;
      this.counts.draws++;
    }
    this.counts.tiles++;
    this.counts.podiums += t.buildings.filter((b) => this.stats.has(b)).length;
  }

  /** The towers nearest (x, z) with what their podiums came to (the debug readout, the screenshot script). */
  near(x: number, z: number, n = 5): { id: string; key?: string; d: number; triangles: number; draws: number; stats: PodiumStats }[] {
    const out: { id: string; key?: string; d: number; triangles: number; draws: number; stats: PodiumStats }[] = [];
    for (const [b, s] of this.stats) {
      const v = this.d.ringStart[this.d.prismRing[this.d.buildingPrism[b]!]!]!;
      const e = this.entries.get(b)!;
      const tris = PODIUM_SLOTS.reduce((sum, k) => sum + s.triangles[k], 0);
      out.push({ id: e.id, ...(e.key ? { key: e.key } : {}), d: Math.hypot(this.d.xz[v * 2]! - x, this.d.xz[v * 2 + 1]! - z), triangles: tris, draws: PODIUM_SLOTS.filter((k) => s.triangles[k] > 0).length, stats: s });
    }
    return out.sort((a, b) => a.d - b.d).slice(0, n);
  }

  /** Skip whole draws before the per-fragment transition. Check every frame, including frames with no build budget. */
  cull(eye: THREE.Vector3) {
    const { miamiNear, miamiFar } = PROFILES[this.ctx.tier];
    for (const group of [this.group, this.detail, this.shafts.group, this.shafts.detail]) {
      const end = group === this.shafts.group ? miamiFar : miamiNear;
      for (const child of group.children) {
        const box = (child as THREE.Mesh).geometry?.boundingBox;
        if (box) child.visible = box.distanceToPoint(eye) <= end;
      }
    }
  }

  dispose(): void {
    this.disposed = true;
    if (!this.lod) this.ctx.detail?.remove(this.detail);
    this.group.removeFromParent();
    for (const key of [...this.tiles.keys()]) this.tileFreed(key);
    this.lod?.dispose();
    this.shafts.dispose();
    for (const o of this.owned) o.dispose();
    this.owned.length = 0;
    this.queue.length = 0;
    this.cutOut.clear();
    this.group.clear();
  }
}
