// SPDX-License-Identifier: MIT
// The trading rule. A prize needs a rank, not an average: a day that ends at +4 SOL has placed where one at
// +1 SOL has not. So the bot takes one concentrated position at a time in a deep curve that a crowd is
// still buying near its high, and it stops for the day once the target is banked or the loss limit is hit.
// Pure function of delivered data, so two runs produce the same orders.

import { PARAMS } from './params.ts';
import type { CoinTape } from './tape.ts';

/** Price and reserves here include this bot's own impact on the curve. */
export interface CoinView {
  mint: string;
  price: number;
  realSol: number;
  tape: CoinTape;
}

export interface Holding {
  coin: CoinView;
  /** SOL from selling everything now, after fees. */
  value: number;
  cost: number;
}

export interface Book {
  slot: number;
  freeCash: number;
  equity: number;
  openSlots: number;
  held: ReadonlyMap<string, Holding>;
  pendingBuySol: ReadonlyMap<string, number>;
  pendingSell: ReadonlySet<string>;
}

export type Decision = { side: 'buy'; mint: string; sol: number } | { side: 'sell'; mint: string };

interface Trade {
  openedSlot: number;
  entryPrice: number;
  peakPrice: number;
  leaving: boolean;
}

const MIN_BUY_SOL = 0.02;
const CASH_RESERVE_SOL = 0.01;
/** Just under the competition's cap of 1% of the real reserve per batch. */
const RESERVE_SHARE = 0.0095;

export class Policy {
  private readonly trades = new Map<string, Trade>();
  private readonly tried = new Set<string>();
  private startEquity = 0;
  private peakEquity = 0;
  private dayIsOver = false;

  owns(mint: string): boolean {
    return this.trades.has(mint);
  }

  decide(book: Book, traded: Iterable<CoinView>): Decision[] {
    this.checkDay(book.equity);
    const sells = this.exits(book);
    return this.dayIsOver ? sells : [...sells, ...this.buys(book, traded)];
  }

  private checkDay(equity: number): void {
    if (this.startEquity === 0) this.startEquity = equity;
    this.peakEquity = Math.max(this.peakEquity, equity);
    const targetBanked = equity >= this.startEquity * (1 + PARAMS.dayTarget);
    const lossLimitHit = equity < this.peakEquity * (1 - PARAMS.dayDrawdown);
    this.dayIsOver ||= targetBanked || lossLimitHit;
  }

  private exits(book: Book): Decision[] {
    const out: Decision[] = [];
    for (const [mint, trade] of this.trades) {
      const holding = book.held.get(mint);
      if (holding === undefined) {
        if (!book.pendingBuySol.has(mint)) this.trades.delete(mint);
        continue;
      }
      trade.peakPrice = Math.max(trade.peakPrice, holding.coin.price);
      if (book.pendingSell.has(mint)) continue;
      trade.leaving ||= this.dayIsOver || this.shouldLeave(trade, holding, book.slot);
      if (trade.leaving) out.push({ side: 'sell', mint });
    }
    return out;
  }

  private shouldLeave(trade: Trade, holding: Holding, slot: number): boolean {
    const gain = holding.cost > 0 ? holding.value / holding.cost - 1 : 0;
    if (gain <= -PARAMS.stop) return true;
    if (holding.coin.realSol >= PARAMS.doorSol) return true;
    const stalled = slot - trade.openedSlot >= PARAMS.stallSlots && gain < 0;
    if (stalled) return true;
    const armed = trade.peakPrice >= trade.entryPrice * (1 + PARAMS.trailArm);
    return armed && holding.coin.price <= trade.peakPrice * PARAMS.trailKeep;
  }

  private buys(book: Book, traded: Iterable<CoinView>): Decision[] {
    const out: Decision[] = [];
    let cash = book.freeCash - CASH_RESERVE_SOL;
    let openSlots = book.openSlots;
    for (const coin of traded) {
      const { mint } = coin;
      const trade = this.trades.get(mint);
      const cost = book.held.get(mint)?.cost;
      const canAdd = trade !== undefined && cost !== undefined && !trade.leaving;
      const canOpen = trade === undefined && openSlots > 0 && this.isOpenable(coin);
      if (!canAdd && !canOpen) continue;

      const missing = book.equity * PARAMS.stake - (cost ?? 0) - (book.pendingBuySol.get(mint) ?? 0);
      const sol = Math.min(missing, coin.realSol * RESERVE_SHARE, cash);
      if (sol < MIN_BUY_SOL) continue;
      cash -= sol;
      if (canOpen) {
        openSlots--;
        this.tried.add(mint);
        this.trades.set(mint, { openedSlot: book.slot, entryPrice: coin.price, peakPrice: coin.price, leaving: false });
      }
      out.push({ side: 'buy', mint, sol });
    }
    return out;
  }

  private isOpenable({ mint, realSol, tape }: CoinView): boolean {
    return (
      realSol >= PARAMS.minSol && realSol <= PARAMS.maxSol &&
      tape.buyers() >= PARAMS.minBuyers &&
      tape.nearPeak() >= PARAMS.nearPeak &&
      tape.pressure() >= PARAMS.minPressure &&
      !this.tried.has(mint)
    );
  }
}
