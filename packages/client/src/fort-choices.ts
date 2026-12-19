import {
  benchCost, CARE_REACH, carAction, FORT_COST, lastPowerWave, panelHP, powered, SOCKETS,
  type Barricade, type FortAction, type SimPlayer, type ZombieStateMessage,
} from '@game/shared';

export interface BuildChoice { action: FortAction; target: number; generation: number }
/** Keep nearby doors first. The server owns the actual sight, support and actor checks. */
export function buildChoices(s: ZombieStateMessage, p: SimPlayer, panels: readonly Barricade[]): BuildChoice[] {
  const out: BuildChoice[] = [];
  const near = (x: number, y: number, z: number) => (p.x - x) ** 2 + (p.y - y) ** 2 + (p.z - z) ** 2 <= CARE_REACH ** 2;
  const f = s.fort;
  for (const piece of panels) {
    if (!near(piece.x, piece.y, piece.z)) continue;
    const target = piece.id;
    if (piece.socket && SOCKETS[piece.socket - 1]?.kind === 'door') {
      out.unshift({ action: 'toggle', target, generation: target * 2 + Number(!!piece.open) });
    }
    if (piece.hp < panelHP(piece)) out.push({ action: 'repair', target, generation: target });
    out.push({ action: 'dismantle', target, generation: target });
  }
  for (const site of SOCKETS) {
    if (!near(site.x, 0, site.z) || ((f?.missing ?? 0) & (1 << (site.id - 1)))) continue;
    if (site.kind === 'generator') {
      const end = f?.power[site.shop] ?? 0;
      if (!powered(end, s.wave, s.phase)) out.push({
        action: end ? 'refuel' : 'generator', target: site.id, generation: lastPowerWave(s.wave, s.phase),
      });
    } else if (!panels.some(b => b.socket === site.id)) {
      out.push({ action: site.kind, target: site.id, generation: site.id });
    }
  }
  if (f?.offer) {
    const { id: target, generation } = f.offer;
    const car = f.cars.find(c => c.id === target);
    if ((car?.guard ?? -1) <= 0) out.push({ action: car?.guard === 0 ? 'refit' : 'guards', target, generation });
    if ((car?.buffer ?? -1) < 0) out.push({ action: 'plate', target, generation });
  }
  return out;
}

export function buildPrompt(q: BuildChoice, s: ZombieStateMessage, panels: readonly Barricade[], p?: SimPlayer | null) {
  const { action, target, generation } = q;
  const piece = panels.find(b => b.id === target);
  const price = p && !carAction(action) && action !== 'refuel' ? benchCost(s.fort?.gear, p, FORT_COST[action]) : FORT_COST[action];
  const fee = price ? price + ' scrap · ' + s.scrap + ' available' : action === 'dismantle' ? 'No refund' : '';
  const detail = action === 'generator' || action === 'refuel' ? 'Through wave ' + generation :
    carAction(action) && s.fort?.offer ? 'Car ' + s.fort.offer.health + ' HP' :
    piece && (action === 'toggle' || action === 'repair' || action === 'dismantle') ? piece.hp + '/' + panelHP(piece) + ' HP' : '';
  const verb: FortAction | 'close' = action === 'toggle' && generation % 2 ? 'close' : action;
  return { verb, detail: [detail, fee].filter(Boolean).join(' · ') };
}
