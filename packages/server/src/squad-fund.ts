import { REGEN_DELAY_TICKS, SUPPLIES, supplyOffer, TICK_HZ, ZombieNotice, type SquadStatus, type Supply } from '@game/shared';

/** One run, one balance. Individual points, equipment and account cash never enter the fund. */
export class SquadFund {
  scrap = 0;
  private flawless = true;
  private runId = 0;
  purchases = 0;
  private guard = 0;
  private recovery = 0;
  private salvage = 0;
  private shelterWave = -1;
  private shelterUntil = 0;

  start(): void {
    this.scrap = 120;
    this.runId++;
    this.purchases = this.guard = this.recovery = this.salvage = this.shelterUntil = 0;
    this.shelterWave = -1;
    this.flawless = true;
  }

  defeat(bonus = 0): void {
    this.scrap += 10 + bonus + 3 * this.salvage;
  }

  status(wave: number, injured: boolean): SquadStatus {
    return { runId: this.runId, purchases: this.purchases, guard: this.guard, recovery: this.recovery,
      salvage: this.salvage, shelterUntil: this.shelterUntil, shelterUsed: this.shelterWave === wave, injured };
  }

  current(runId: number, purchases: number): boolean {
    return this.runId === runId && this.purchases === purchases;
  }

  spend(amount: number): boolean {
    if (!Number.isSafeInteger(amount) || amount <= 0 || amount > this.scrap) return false;
    this.scrap -= amount;
    this.purchases++;
    return true;
  }

  buy(supply: Supply, wave: number, tick: number, injured: boolean): number {
    const item = SUPPLIES.find((s) => s.id === supply);
    if (!item) return ZombieNotice.StaleOrder;
    const { cost } = supplyOffer(this.status(wave, injured), item);
    if (cost === undefined) return ZombieNotice.MaxRank;
    if (supply === 'aid' && !injured) return ZombieNotice.Healthy;
    if (supply === 'shelter' && this.shelterWave === wave) return ZombieNotice.ShieldUsed;
    if (!this.spend(cost)) return ZombieNotice.ScrapPoor;
    switch (supply) {
      case 'guard': this.guard++; return ZombieNotice.Guard;
      case 'recovery': this.recovery++; return ZombieNotice.Recovery;
      case 'salvage': this.salvage++; return ZombieNotice.Salvage;
      case 'aid': return ZombieNotice.Aid;
      case 'shelter':
        this.shelterWave = wave;
        this.shelterUntil = tick + 5 * TICK_HZ;
        return ZombieNotice.Shelter;
    }
  }

  protected(tick: number): boolean {
    return tick < this.shelterUntil;
  }

  damage(amount: number, tick: number): number {
    return this.protected(tick) ? 0 : amount * (10 - this.guard) / 10;
  }

  get regenDelay(): number {
    return Math.max(0, REGEN_DELAY_TICKS - this.recovery * 2 * TICK_HZ);
  }

  lostSurvivor(): void {
    this.flawless = false;
  }

  clearWave(): void {
    this.scrap += this.flawless ? 60 : 40;
    this.flawless = true;
  }
}
