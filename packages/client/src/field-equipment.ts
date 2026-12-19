import {
  acceptsMount, isPanelGear, CARE_REACH, facingBarricade, FORT_COST, GEAR_CAP, GEAR_LIMIT, GEAR_REACH, GEAR_USES, PACKABLE, SUPPLY_SITES,
  type Barricade, type FieldGear, type GearAction, type GearKind, type SimPlayer, type ZombieStateMessage,
} from '@game/shared';

export interface GearSelection {
  action: GearKind | 'deploy' | 'detonate';
  kind: GearKind;
  target: number;
  runId: number;
}

export const KITS: Record<GearKind, { name: string; detail: string }> = {
  electric: { name: 'Electric fence', detail: `Fit a portable barricade. Shocks the next ${GEAR_USES.electric} attackers who bite it.` },
  turret: { name: 'Auto turret', detail: `${GEAR_USES.turret} shots in a 120° arc up to 16 m ahead.` },
  wire: { name: 'Barbed wire', detail: `Slows infected crossing a 2.4 m strip. ${GEAR_USES.wire} uses.` },
  ammoBox: { name: 'Ammo box', detail: `${GEAR_USES.ammoBox} refills for the gun in hand. Restores its reserve.` },
  proximity: { name: 'Proximity mine', detail: 'Triggers once when infected come close.' },
  remote: { name: 'Remote charge', detail: 'Anyone in the squad can trigger it here during a wave.' },
  speaker: { name: 'Decoy speaker', detail: `Lures ordinary infected for ${GEAR_USES.speaker} seconds of wave time.` },
  spikeWall: { name: 'Spike wall', detail: 'Fit a closed barrier. Deals 28 damage on each of the next 24 hits.' },
  shockBars: { name: 'Electric window bars', detail: 'Fit a boarded window. Stuns and shocks 12 attackers.' },
  flameTrap: { name: 'Flamethrower trap', detail: 'Sprays a 5 m cone on approach. 16 bursts. Lights oil.' },
  ceilingTurret: { name: 'Ceiling turret', detail: 'Mount indoors with 2.6–7.5 m clearance. 60 shots in all directions up to 12 m.' },
  tripwire: { name: 'Tripwire alarm', detail: 'Signals the first infected to cross a 2.4 m strip. Single use.' },
  oil: { name: 'Oil slick', detail: 'Ignite from Equipment or with a flame trap. Burns for 6 seconds.' },
  climbSpikes: { name: 'Anti-climb spikes', detail: 'Lay a 2.4 m strip along an exposed upper edge to block climbing piles.' },
  spotlight: { name: 'Spotlight', detail: 'Keeps the area lit through blackouts. Unlimited power.' },
};

export function kitOffer(s: ZombieStateMessage, kind: GearKind) {
  const gear = s.fort?.gear ?? [];
  const count = gear.filter(g => g.kind === kind).length;
  const price = FORT_COST[kind];
  const disabled = !!s.crossing || !s.joined || (s.phase !== 'wave' && s.phase !== 'breather') ||
    s.scrap < price || count >= GEAR_CAP[kind] || gear.length >= GEAR_LIMIT;
  return { count, price, disabled };
}

export function gearRemaining(g: FieldGear): string {
  if (g.kind === 'spotlight' || g.kind === 'climbSpikes') return 'Unlimited';
  if (g.kind === 'flameTrap') return Math.floor(g.remaining / 2) + ' bursts';
  if (g.kind === 'speaker') return g.remaining + 's left';
  return g.remaining + '/' + GEAR_USES[g.kind] + ' left';
}

export const remoteReady = (g: FieldGear) => !g.packed && (g.kind === 'remote' || (g.kind === 'oil' && g.remaining === 2));

/** A stable landmark helps the squad distinguish multiple charges even when moving. */
export function chargeLocation(g: FieldGear): string {
  const distance = (site: typeof SUPPLY_SITES[number]) => Math.hypot(site.x - g.x, site.z - g.z);
  const site = SUPPLY_SITES.reduce((a, b) => distance(a) <= distance(b) ? a : b);
  const d = Math.round(distance(site));
  if (!d) return site.name;
  const angle = Math.atan2(g.x - site.x, site.z - g.z);
  const direction = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][(Math.round(angle * 4 / Math.PI) + 8) % 8];
  return `${d} m ${direction} of ${site.name}`;
}

const quote = (action: GearAction, target: number) => ({ action, target, generation: target });

/** Selection alone never starts a hold. A moved kit gets a new id and must be selected again. */
export function gearChoice(q: GearSelection, s: ZombieStateMessage, p: SimPlayer, panels: readonly Barricade[], yaw = p.yaw) {
  if (s.crossing || !s.joined || q.runId !== s.squad.runId || (s.phase !== 'wave' && s.phase !== 'breather') ||
      p.vehicle || p.mode || p.ride || p.down || p.jack || p.pilot) return;
  const gear = s.fort?.gear ?? [];
  if (q.action === 'deploy' || q.action === 'detonate') {
    const item = gear.find(g => g.id === q.target && g.kind === q.kind);
    if (!item || (q.action === 'deploy' ? !item.packed : !remoteReady(item) || s.phase !== 'wave')) return;
    return quote(q.action, item.id);
  }
  if (kitOffer(s, q.action).disabled) return;
  if (!isPanelGear(q.action)) return quote(q.action, 1);
  const panel = facingBarricade(panels, p, yaw);
  if (panel && acceptsMount(q.action, panel) && !gear.some(g => g.panel === panel.id) &&
      Math.hypot(p.x - panel.x, p.y - panel.y, p.z - panel.z) <= CARE_REACH) return quote(q.action, panel.id);
  const mount = q.action === 'electric' ? 'portable barricade' : q.action === 'shockBars' ? 'boarded window' : 'closed barrier';
  return {
    action: 'blocked' as const, target: 0, generation: 0, reason: `${KITS[q.action].name} · Face a ${mount} without a trap within ${CARE_REACH} m`,
  };
}

export function nearbyGear(s: ZombieStateMessage, p: SimPlayer) {
  const out: ReturnType<typeof quote>[] = [];
  if (!s.crossing) for (const g of s.fort?.gear ?? []) {
    if (g.packed || !PACKABLE.includes(g.kind) || Math.hypot(p.x - g.x, p.y - g.y, p.z - g.z) > CARE_REACH) continue;
    if (g.kind === 'ammoBox' && g.remaining) out.push(quote('resupply', g.id));
    out.push(quote('pack', g.id));
  }
  return out;
}

export function gearPrompt(action: GearAction, id: number, s: ZombieStateMessage) {
  if (action === 'detonate') {
    const oil = s.fort?.gear?.some(g => g.id === id && g.kind === 'oil');
    return { verb: (oil ? 'Ignite #' : 'Detonate #') + id, detail: 'Single use · Release to cancel' };
  }
  if (action === 'pack' || action === 'deploy' || action === 'resupply') {
    const item = s.fort?.gear?.find(g => g.id === id);
    const verb = action === 'resupply' ? 'Take ammo' : (action === 'pack' ? 'Pack ' : 'Deploy ') + (item ? KITS[item.kind].name : 'gear');
    const note = action === 'deploy' ? `Free · ${GEAR_REACH} m ahead` : action === 'pack' ? 'Keep uses' : 'Gun in hand';
    return { verb, detail: item ? gearRemaining(item) + ' · ' + note : note };
  }
  const at = isPanelGear(action) ? 'Barricade #' + id : GEAR_REACH + ' m ahead';
  return { verb: (isPanelGear(action) ? 'Fit ' : 'Place ') + KITS[action].name, detail: `${at} · ${FORT_COST[action]} scrap` };
}
