import { FERRY_COOLDOWN_S, FERRY_DOCKS, TICK_DT, ferryBoarding, type FerryTripMessage, type SimPlayer } from '@game/shared';
import { pressHint } from './input-hints';
import { PromptLine } from './prompt-line';

const FADE_MS = 400;
type Feet = Pick<SimPlayer, 'x' | 'y' | 'z' | 'vehicle' | 'mode' | 'ride'>;

/** A phone can walk both piers and board in portrait. Elsewhere the game still asks for landscape. */
export function atFerryDeck(p: Feet): boolean {
  if (p.vehicle || p.mode || p.ride || Math.abs(p.y) > 0.3) return false;
  for (const dock of FERRY_DOCKS) {
    for (const d of dock.deck) if (p.x >= d.west && p.x <= d.east && p.z >= d.north && p.z <= d.south) return true;
  }
  return false;
}

export function ferryPrompt(p: Feet, touch: boolean, remaining: number): string | null {
  if (p.vehicle || p.mode || p.ride) return null;
  const boarding = ferryBoarding(p);
  if (!boarding) return null;
  return remaining > 0 ? `Next water taxi in ${Math.ceil(remaining * TICK_DT)} s` :
    `${pressHint('use', touch)}: ${boarding.spot.label}`;
}

/** Only an authoritative arrival can start a cooldown or clear the prediction history. */
export class FerryPassage {
  trip: FerryTripMessage | null = null;
  arrived = false;
  holding = false;
  next = 0;
  private start = 0;

  begin(event: FerryTripMessage, now: number): void {
    this.trip = event;
    this.arrived = false;
    this.holding = true;
    this.start = now;
  }

  snapshot(p: Feet & { health: number; down?: unknown }, tick: number): boolean {
    const t = this.trip;
    if (!t || this.arrived) return false;
    const { arrival } = FERRY_DOCKS[t.to]!;
    if (tick >= t.arriveTick && Math.hypot(p.x - arrival.x, p.z - arrival.z) <= 10) {
      this.arrived = true;
      this.next = tick + FERRY_COOLDOWN_S / TICK_DT;
      return true;
    }
    if (!p.health || p.down || tick - t.arriveTick >= 10 / TICK_DT || ferryBoarding(p)?.dock !== FERRY_DOCKS[t.from]) {
      this.trip = null;
      this.holding = false;
    }
    return false;
  }

  update(now: number, resident: boolean): boolean {
    if (!this.trip) return false;
    const elapsed = now - this.start;
    if (elapsed >= FADE_MS && (elapsed >= 10_000 || (this.arrived && (!FERRY_DOCKS[this.trip.to]!.zone || resident)))) {
      // Release the curtain even on a slow connection, but keep tracking the
      // server's outstanding booking until a landing or a cancellation.
      if (this.arrived) this.trip = null;
      this.holding = false;
    }
    return this.holding;
  }
}

export class FerryUi {
  readonly passage = new FerryPassage();
  private readonly prompt = new PromptLine();
  private readonly curtain = document.createElement('div');

  constructor(private readonly touch: boolean) {
    if (touch) this.prompt.root.classList.add('tc-ferry');
    this.curtain.style.cssText = `position:fixed;inset:0;display:grid;place-items:center;background:black;color:white;opacity:0;transition:opacity ${FADE_MS}ms;z-index:1000;pointer-events:none;text-align:center;font:600 18px system-ui,sans-serif`;
    this.curtain.setAttribute('role', 'status');
    document.body.append(this.curtain);
  }

  get prompting() { return this.prompt.text; }

  begin(event: FerryTripMessage): void {
    this.passage.begin(event, performance.now());
    this.prompt.show(null);
    this.curtain.textContent = 'Arriving at ' + FERRY_DOCKS[event.to]!.name;
    this.curtain.style.opacity = '1';
  }

  update(me: Feet | undefined, tick: number, now: number, ready: boolean): void {
    const hold = this.passage.update(now, ready);
    if (!hold && this.curtain.style.opacity === '1') this.curtain.style.opacity = '0';
    this.prompt.show(!hold && me ? ferryPrompt(me, this.touch, this.passage.next - tick) : null);
  }

  dispose(): void {
    this.prompt.dispose();
    this.curtain.remove();
  }
}
