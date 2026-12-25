// SPDX-License-Identifier: MIT
// What the rule remembers about one bonding curve, built only from trades already delivered:
// the peak price, how many different wallets have bought, and whether buyers or sellers lead right now.

const SOL = 1e9;
/** Order flow fades by half every 40 slots, about 16 seconds. */
const HALF_LIFE_SLOTS = 40;
/** Keeps the pressure reading near zero while almost nothing trades. */
const QUIET_SOL = 0.2;

export class CoinTape {
  private price: number;
  private peakPrice: number;
  private lastSlot: number;
  private buySol = 0;
  private sellSol = 0;
  private readonly wallets = new Set<string>();

  constructor(slot: number, price: number) {
    this.lastSlot = slot;
    this.price = this.peakPrice = price;
  }

  trade(slot: number, isBuy: boolean, lamports: number, wallet: string, price: number): void {
    const fade = 0.5 ** ((slot - this.lastSlot) / HALF_LIFE_SLOTS);
    this.buySol *= fade;
    this.sellSol *= fade;
    this.lastSlot = slot;
    if (isBuy) {
      this.buySol += lamports / SOL;
      this.wallets.add(wallet);
    } else {
      this.sellSol += lamports / SOL;
    }
    this.price = price;
    this.peakPrice = Math.max(this.peakPrice, price);
  }

  /** Last price as a share of the highest price seen. */
  nearPeak(): number {
    return this.price / this.peakPrice;
  }

  buyers(): number {
    return this.wallets.size;
  }

  /** Net buying as a share of recent volume, from -1 (all sells) to 1 (all buys), as of the last trade. */
  pressure(): number {
    return (this.buySol - this.sellSol) / (this.buySol + this.sellSol + QUIET_SOL);
  }
}
