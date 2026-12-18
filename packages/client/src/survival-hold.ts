import { fortAction, fortTicks, type CrossingCommand, type FieldGear } from '@game/shared';
import { OBJECTIVE_COLORS as colors } from './objective-art';

export function crossingTone(action: CrossingCommand | null) {
  if (!action || action === 'release' || action === 'cancel') return;
  if (action === 'delay') return 'build';
  return action === 'leave' ? 'ferry' : 'mechanic';
}

export function careTone(action: string, target?: number, gear?: readonly FieldGear[]) {
  if (action === 'pack' || action === 'deploy') action = gear?.find(item => item.id === target)?.kind ?? action;
  if (action === 'revive' || action === 'recall' || action === 'detonate') return action;
  if (action === 'open') return 'drop';
  if (action === 'ammoBox' || action === 'resupply') return 'ammo';
  if (fortAction(action) && fortTicks(action) > 0) return 'build';
}

export function setHoldTone(button: HTMLButtonElement, tone: string | undefined): void {
  if (button.dataset.hold === tone) return;
  if (tone) button.dataset.hold = tone;
  else delete button.dataset.hold;
}

/** Only an acknowledged timer earns a bar. Use the server deadline even during a late draw or a missed snapshot. */
export function drawHold(meter: HTMLProgressElement, label: string, end: number | undefined, tick: number, duration: number): void {
  const hide = !end || duration <= 0;
  if (meter.hidden !== hide) meter.hidden = hide;
  if (!end || hide) return;
  if (meter.ariaLabel !== label) meter.ariaLabel = label;
  if (meter.max !== duration) meter.max = duration;
  const elapsed = Math.min(duration, Math.max(0, duration - (end - tick)));
  if (meter.position < 0 || meter.value !== elapsed) meter.value = elapsed;
}

/** Shared by the actions under the crosshair, the squad's upgrade readout and the Crossing route card. */
export const holdCss = `
[data-hold=upgrade]{--beam:${colors.upgrade};--base:#104763;--edge:#c6fbff}
[data-hold=drop]{--beam:${colors.drop};--base:#61370d;--edge:#ffeab1}
[data-hold=revive]{--beam:${colors.revive};--base:#542451;--edge:#ffe0fb}
[data-hold=build]{--beam:${colors.build};--base:#5e351b;--edge:#ffdc9e}
[data-hold=ammo]{--beam:${colors.ammo};--base:#57430d;--edge:#fff4ad}
[data-hold=detonate]{--beam:#ff8576;--base:#601912;--edge:#ffe6be}
[data-hold=mechanic]{--beam:${colors.mechanic};--base:#602e13;--edge:#ffdc9c}
[data-hold=ferry]{--beam:${colors.ferry};--base:#0b534a;--edge:#c2fff9}
:is(.care-buttons,.lc-route) button[data-hold]:not([data-hold=recall]),button.zb-upgrade[data-hold]{
  background:linear-gradient(125deg,var(--base),#111822 95%);color:#fffaf4;border:1px solid var(--beam);border-radius:10px;
  text-shadow:0 1px 3px #080a10;font-variant-numeric:tabular-nums;box-shadow:inset 0 1px 0 #ffffff1f,0 2px 7px #0005;
  min-height:44px;overflow-wrap:anywhere;text-wrap:balance;cursor:pointer}
[data-hold] progress{display:block;box-sizing:border-box;appearance:none;width:100%;min-width:0;height:6px;margin:4px 0 0;
  border:0;border-radius:5px;overflow:hidden;background:#0b0f18;accent-color:var(--beam);pointer-events:none}
[data-hold] progress::-webkit-progress-bar{background:#0b0f18}
[data-hold] progress::-webkit-progress-value{background:linear-gradient(90deg,var(--beam),var(--edge));border-radius:5px}
[data-hold] progress::-moz-progress-bar{background:linear-gradient(90deg,var(--beam),var(--edge));border-radius:5px}
[data-hold] progress[hidden]{display:none}
`;
