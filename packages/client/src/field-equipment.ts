import {
  PRIMARY_WEAPONS, WEAPONS, serviceAction, utilityAction, utilityPowered, needsPower,
  CARE_REACH, facingBarricade, FORT_COST, GEAR_CAP, GEAR_LIMIT, GEAR_REACH, GEAR_USES, PACKABLE, SUPPLY_SITES,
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
  genset: { name: 'Portable generator', detail: 'Powers stations within 15 m for 120s of combat. Attracts idle infected. Refuel for 40 scrap.' },
  bench: { name: 'Construction bench', detail: '25% off building and repairing barriers within 8 m. Works without power.' },
  ammoPress: { name: 'Ammo workstation', detail: 'Powered · 10 scrap per full refill for the equipped gun, half the ammo box rate.' },
  medStation: { name: 'Medical station', detail: 'Powered · Heals 5 HP/s within 2.5 m in combat. Stocks 120 HP. Restock for 50 scrap.' },
  locker: { name: 'Squad weapon locker', detail: 'Store a primary or take one a teammate left. Keeps its exact rounds and rare effects.' },
  repairStation: { name: 'Repair station', detail: 'Powered · Repairs a barrier within 7 m for 20 HP/s during combat. Stores 20 scrap.' },
  sensor: { name: 'Motion sensor', detail: 'Powered · Warns the squad of incoming infected within 9 m.' },
  alarm: { name: 'Breach alarm', detail: 'Powered · Alerts the squad when infected break a barrier within 12 m.' },
  camera: { name: 'Security camera', detail: 'Powered · Face the entrance to watch. Open the live feed here within 50 m.' },
  floodlight: { name: 'Floodlights', detail: 'Powered · Lights a wide area up to 18 m ahead, even during blackouts.' },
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
  if (g.kind === 'genset') return g.remaining + 's fuel';
  if (g.kind === 'locker') return WEAPONS[PRIMARY_WEAPONS[g.remaining - 1] ?? -1]?.name ?? 'Empty';
  if (g.kind === 'medStation') return g.remaining + ' HP left';
  if (g.kind === 'repairStation') return g.remaining + ' scrap stored';
  if (g.kind === 'sensor' || g.kind === 'alarm' || !GEAR_USES[g.kind]) return needsPower(g.kind) ? 'Requires power' : 'Unlimited';
  if (g.kind === 'speaker') return g.remaining + 's left';
  return g.remaining + '/' + GEAR_USES[g.kind] + ' left';
}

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
    if (!item || (q.action === 'deploy' ? !item.packed : item.packed || item.kind !== 'remote' || s.phase !== 'wave')) return;
    return quote(q.action, item.id);
  }
  if (kitOffer(s, q.action).disabled) return;
  if (q.action !== 'electric') return quote(q.action, 1);
  const panel = facingBarricade(panels, p, yaw);
  if (panel && !panel.socket && !gear.some(g => g.panel === panel.id) &&
      Math.hypot(p.x - panel.x, p.y - panel.y, p.z - panel.z) <= CARE_REACH) return quote('electric', panel.id);
  return {
    action: 'blocked' as const, target: 0, generation: 0, reason: `Electric fence · Face a portable barricade without a fence within ${CARE_REACH} m`,
  };
}

export function nearbyGear(s: ZombieStateMessage, p: SimPlayer) {
  const out: ReturnType<typeof quote>[] = [];
  if (!s.crossing) for (const g of s.fort?.gear ?? []) {
    if (g.packed || !PACKABLE.includes(g.kind) || Math.hypot(p.x - g.x, p.y - g.y, p.z - g.z) > CARE_REACH) continue;
    const action = serviceAction(g);
    if (action) out.push(quote(action, g.id));
    if (g.kind === 'ammoBox' && g.remaining) out.push(quote('resupply', g.id));
    out.push(quote('pack', g.id));
  }
  return out;
}

export function gearPrompt(action: GearAction, id: number, s: ZombieStateMessage) {
  if (utilityAction(action)) {
    const g = s.fort?.gear?.find(v => v.id === id);
    const verb = { fuelKit: 'Refuel generator', stow: 'Store primary', retrieve: 'Take primary',
      pressAmmo: 'Buy ammo', loadScrap: 'Load repair station', stockMed: 'Restock medicine' }[action];
    const offline = g && action === 'pressAmmo' && !utilityPowered(g, s.fort!.gear!, s.fort!.power, s.wave, s.phase);
    const price = FORT_COST[action];
    const detail = offline ? 'Needs power' : price ? price + ' scrap' :
      action === 'retrieve' && g ? gearRemaining(g) : 'Gun in hand';
    return { verb, detail };
  }
  if (action === 'detonate') return { verb: 'Detonate #' + id, detail: 'Single use · Release to cancel' };
  if (action === 'pack' || action === 'deploy' || action === 'resupply') {
    const item = s.fort?.gear?.find(g => g.id === id);
    const verb = action === 'resupply' ? 'Take ammo' : (action === 'pack' ? 'Pack ' : 'Deploy ') + (item ? KITS[item.kind].name : 'gear');
    const note = action === 'deploy' ? `Free · ${GEAR_REACH} m ahead` : action === 'pack' ? 'Keep uses' : 'Gun in hand';
    return { verb, detail: item ? gearRemaining(item) + ' · ' + note : note };
  }
  const at = action === 'electric' ? 'Barricade #' + id : GEAR_REACH + ' m ahead';
  return { verb: (action === 'electric' ? 'Fit ' : 'Place ') + KITS[action].name, detail: `${at} · ${FORT_COST[action]} scrap` };
}
