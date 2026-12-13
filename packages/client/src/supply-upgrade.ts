import {
  atSupplyFloor, breaksUpgrade, Buttons, supplyAt, SUPPLY_BOOST, SUPPLY_CHANNEL_SECONDS, SUPPLY_CHANNEL_TICKS,
  SUPPLY_SITES, TICK_HZ, type InputCommand, type SimPlayer, type SupplyChannel, type ZombieStateMessage,
} from '@game/shared';
import { holdHint } from './input-hints';

/** Heartbeats carry only intent. Only the server can set an end time or award the upgrade. */
export class UpgradeHold {
  private site = -1;
  private confirmed = false;
  private blocked = false;

  get needsRelease(): boolean {
    return this.blocked;
  }
  private renewAt = 0;

  constructor(private readonly send: (site: number) => void) {}

  /** Snapshots still arrive during a slow draw. They can renew a server-confirmed hold, never start one. */
  snapshot(tick: number, held: boolean, ownedSite: number): void {
    if (this.site < 0) return;
    if (held && !this.confirmed && ownedSite < 0) return; // The start request is still in flight.
    this.sample(tick, held, ownedSite, ownedSite === this.site);
  }

  sample(tick: number, held: boolean, available: number, mine: boolean): void {
    if (!held) this.blocked = false;
    if (this.site >= 0 && (!held || this.site !== available || (this.confirmed && !mine))) {
      this.send(-1);
      this.site = -1;
      this.blocked = held; // A hit requires a fresh press, even if the player kept holding.
    }
    if (!held || this.blocked || available < 0) return;
    if (this.site < 0) {
      this.site = available;
      this.renewAt = tick;
      this.confirmed = false;
    }
    if (mine) this.confirmed = true;
    if (tick >= this.renewAt) {
      this.send(this.site);
      this.renewAt = tick + TICK_HZ / 2;
    }
  }
}

export class SupplyUpgradeUi {
  readonly channel = document.createElement('div');
  readonly prompt = document.createElement('button');
  private readonly caption = document.createElement('span');
  private readonly meter = document.createElement('progress');
  private readonly hold: UpgradeHold;
  private pointer: number | null = null;
  private id = 0;
  private readonly hint: string;

  constructor(touch: boolean, send: (site: number) => void) {
    this.hold = new UpgradeHold(send);
    this.channel.className = 'zb-channel';
    this.channel.hidden = true;
    this.meter.max = SUPPLY_CHANNEL_TICKS;
    this.meter.setAttribute('aria-label', 'Squad upgrade');
    this.channel.append(this.caption, this.meter);
    this.prompt.className = 'zb-upgrade';
    this.prompt.hidden = true;
    this.hint = holdHint('use', touch, 'UPGRADE') + ' · ' + SUPPLY_CHANNEL_SECONDS + 's · +' + SUPPLY_BOOST + '% squad damage';
    if (touch) {
      this.prompt.onpointerdown = (e) => {
        if (this.pointer !== null) return;
        e.preventDefault();
        e.stopPropagation();
        this.pointer = e.pointerId;
        this.prompt.setPointerCapture(e.pointerId);
      };
      this.prompt.onlostpointercapture = this.prompt.onpointerup = this.prompt.onpointercancel = (e) => {
        if (this.pointer === e.pointerId) this.pointer = null;
      };
      this.prompt.oncontextmenu = (e) => e.preventDefault();
    }
    window.addEventListener('blur', this.release);
  }

  sample(state: ZombieStateMessage | null, id: number, p: SimPlayer | null | undefined, tick: number, input: InputCommand, key: boolean, busy: boolean): void {
    this.id = id;
    const channel = state?.squad.channel;
    const mine = channel?.player === id;
    const site = state?.joined && !busy && (!channel || mine) && state.phase !== 'idle' && state.phase !== 'over' && p && atSupplyFloor(p)
      ? supplyAt(p.x, p.z, ~state.squad.searched | state.squad.upgraded) : -1;
    if (this.prompt.hidden !== (site < 0)) this.prompt.hidden = site < 0;
    if (site < 0) this.pointer = null;
    const held = key || this.pointer !== null;
    if (site >= 0 && held) input.buttons &= ~Buttons.Use; // Don't also interact with a nearby car.
    this.hold.sample(tick, held, breaksUpgrade(input) ? -1 : site, mine);
    if (site >= 0) {
      const hint = this.hold.needsRelease ? 'Release to retry' : mine ? 'Keep holding · Stay still' : this.hint;
      if (this.prompt.textContent !== hint) this.prompt.textContent = hint;
    }
  }

  snapshot(tick: number, active: SupplyChannel | null | undefined, key: boolean, busy: boolean): void {
    if (document.hidden) return this.release();
    const site = !busy && active?.player === this.id ? active.site : -1;
    this.hold.snapshot(tick, key || this.pointer !== null, site);
  }

  frame(active: SupplyChannel | null | undefined, tick: number): void {
    if (this.channel.hidden !== !active) this.channel.hidden = !active;
    if (!active) return;
    const remaining = Math.max(0, active.endsAt - tick);
    const label = (this.id === active.player ? 'Upgrading' : 'Cover') + ' · ' + SUPPLY_SITES[active.site]!.name +
      ' · ' + Math.ceil(remaining / TICK_HZ) + 's';
    if (this.caption.textContent !== label) this.caption.textContent = label;
    this.meter.value = Math.max(0, SUPPLY_CHANNEL_TICKS - remaining);
  }

  private release = (): void => {
    this.pointer = null;
    this.hold.sample(0, false, -1, false);
  };

  dispose(): void {
    window.removeEventListener('blur', this.release);
    this.prompt.remove();
  }
}
