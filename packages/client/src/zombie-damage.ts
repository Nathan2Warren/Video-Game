/** Local survivor damage. Health and armor arrive in separate messages. */
export class ZombieDamage {
  private run: number | undefined;
  private hp = 0;
  private armor = 0;
  private lastHit = -Infinity;
  private lostHp = 0;
  private lostArmor = 0;
  private edge: Animation | undefined;
  private label?: Animation;

  constructor(private wash: HTMLElement, private loss: HTMLElement) {}

  reset(): void {
    this.run = undefined;
    this.lastHit = -Infinity;
    this.edge?.cancel();
    this.label?.cancel();
    this.wash.classList.remove('critical');
  }

  /** Returns one sound cue per burst, even when a hit breaks armor and takes health. */
  update(now: number, run: number | undefined, hp: number, armor: number, reduced: boolean): 'health' | 'armor' | undefined {
    if (run === undefined || hp <= 0) {
      if (this.run !== undefined) this.reset();
      return;
    }
    if (run !== this.run) {
      this.reset();
      this.run = run;
      this.hp = hp;
      this.armor = armor;
    }
    const healthLoss = Math.max(0, this.hp - hp);
    const armorLoss = Math.max(0, this.armor - armor);
    this.hp = hp;
    this.armor = armor;
    this.wash.classList.toggle('critical', hp < 35);
    if (reduced && this.edge) {
      this.edge.cancel();
      this.edge = undefined;
    }
    if (!healthLoss && !armorLoss) return;

    const fresh = now - this.lastHit > 180;
    this.lastHit = now;
    this.lostHp = (fresh ? 0 : this.lostHp) + healthLoss;
    this.lostArmor = (fresh ? 0 : this.lostArmor) + armorLoss;
    const shield = !this.lostHp;
    this.loss.classList.toggle('shield', shield);
    this.wash.classList.toggle('shield', shield);
    this.loss.textContent = [
      this.lostHp && '−' + this.lostHp + ' HP',
      this.lostArmor && '−' + this.lostArmor + ' ARMOR',
    ].filter(Boolean).join('  ·  ');
    this.label?.cancel();
    this.label = this.loss.animate([{ opacity: 1, offset: 0 }, { opacity: 1, offset: 0.62 }, { opacity: 0 }], 880);
    if (!reduced) {
      this.edge?.cancel();
      this.edge = this.wash.animate([{ opacity: 1 }, { opacity: 0.84, offset: 0.22 }, { opacity: hp < 35 ? 0.3 : 0 }], 650);
    }
    if (fresh) return shield ? 'armor' : 'health';
  }
}
