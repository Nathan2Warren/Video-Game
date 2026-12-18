import { ALL_SUPPLIES, DROP_SCRAP, SUPPLY_SCRAP, SUPPLY_SITES, supplyAt, supplyBonus, REGEN_DELAY_TICKS, SUPPLIES, supplyOffer, TICK_HZ, ZombieNotice, type SquadStatus, type SupplyChannel, type Supply } from '@game/shared';

/** One run, one balance. Individual points, equipment and account cash never enter the fund. */
export class SquadFund {
  scrap = 0;
  private searched = 0;
  private upgraded = 0;
  channel: SupplyChannel | null = null;
  private flawless = true;
  private runId = 0;
  purchases = 0;
  private guard = 0;
  private recovery = 0;
  private salvage = 0;
  private shelterWave = -1;
  private shelterUntil = 0;

  start(runId = this.runId + 1): void {
    this.scrap = 120;
    this.searched = 0;
    this.upgraded = 0;
    this.channel = null;
    this.runId = runId;
    this.purchases = this.guard = this.recovery = this.salvage = this.shelterUntil = 0;
    this.shelterWave = -1;
    this.flawless = true;
  }

  /** Claim before granting anything, so two players on the same case share a single payout. */
  search(x: number, z: number): 'aid' | 'ammo' | null {
    if (this.searched === ALL_SUPPLIES) return null;
    const index = supplyAt(x, z, this.searched);
    if (index < 0) return null;
    this.searched |= 1 << index;
    this.scrap += SUPPLY_SCRAP;
    return SUPPLY_SITES[index]!.kind;
  }

  /** Finish a circuit before any building can pay again. Unfinished circuits carry across waves. */
  restock(): void {
    if (this.searched === ALL_SUPPLIES) this.searched = 0;
  }

  available(site: number): boolean {
    return !!(this.searched & ~this.upgraded & (1 << site));
  }

  completeUpgrade(): void {
    if (this.channel) this.upgraded |= 1 << this.channel.site;
    this.channel = null;
  }

  get shotBonus(): number {
    return supplyBonus({ upgraded: this.upgraded });
  }

  collectDrop(): void {
    this.scrap += DROP_SCRAP;
  }

  defeat(bonus = 0): void {
    this.scrap += 10 + bonus + 3 * this.salvage;
  }

  status(wave: number, injured: boolean): SquadStatus {
    return { runId: this.runId, purchases: this.purchases, searched: this.searched, upgraded: this.upgraded, channel: this.channel, guard: this.guard, recovery: this.recovery,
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

  buy(supply: Supply, wave: number, tick: number, injured: boolean, merchantPrice?: number): number {
    const item = SUPPLIES.find((s) => s.id === supply);
    if (!item) return ZombieNotice.StaleOrder;
    const { cost } = supplyOffer(this.status(wave, injured), item);
    if (cost === undefined) return ZombieNotice.MaxRank;
    if (supply === 'aid' && !injured) return ZombieNotice.Healthy;
    if (supply === 'shelter' && this.shelterWave === wave) return ZombieNotice.ShieldUsed;
    if (!this.spend(merchantPrice ?? cost)) return ZombieNotice.ScrapPoor;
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
