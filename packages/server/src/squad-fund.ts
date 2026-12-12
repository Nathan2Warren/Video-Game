/** One run, one balance. Individual points, equipment and account cash never enter the fund. */
export class SquadFund {
  scrap = 0;
  private flawless = true;

  start(): void {
    this.scrap = 120;
    this.flawless = true;
  }

  defeat(): void {
    this.scrap += 10;
  }

  lostSurvivor(): void {
    this.flawless = false;
  }

  clearWave(): void {
    this.scrap += this.flawless ? 60 : 40;
    this.flawless = true;
  }
}
