// SPDX-License-Identifier: MIT
// The competition's minimum bar is a round trip of at least 0.01 SOL on each of 20 coins.
// The policy trades few coins in size, so this file meets the bar with tiny, separate round trips:
// one coin at a time, bought on a live curve and sold as soon as the buy lands.

import type { BotState, Fill, OrderInput, Pubkey } from './vendor/makefun-bot.ts';

const TARGET_COINS = 23;
const STAKE = 12_500_000n;
const MIN_REAL_RESERVE = 4_000_000_000n;
const MIN_BUY = 10_000_000n;
const SPARE_SLOTS = 2;

export class RoundTrips {
  private readonly bought = new Map<Pubkey, bigint>();
  private readonly finished = new Set<Pubkey>();
  private open: Pubkey | null = null;

  owns(mint: Pubkey): boolean {
    return this.open === mint;
  }

  readFills(fills: readonly Fill[]): void {
    for (const f of fills) {
      if (f.status !== 'filled') continue;
      if (f.side === 'buy') this.bought.set(f.mint, (this.bought.get(f.mint) ?? 0n) + BigInt(f.quote_lamports));
      else if ((this.bought.get(f.mint) ?? 0n) >= MIN_BUY) this.finished.add(f.mint);
    }
  }

  decide(state: BotState, traded: Iterable<Pubkey>, openSlots: number, taken: (mint: Pubkey) => boolean): OrderInput[] {
    if (this.open !== null) {
      const mint = this.open;
      for (const p of state.pending.values()) if (p.order.mint === mint) return [];
      const holding = state.positions.get(mint);
      if (holding !== undefined) return [{ side: 'sell', mint, token_amount: holding.token_amount, max_slippage_bps: 10_000 }];
      this.open = null;
    }
    if (this.finished.size >= TARGET_COINS || openSlots < SPARE_SLOTS) return [];
    if (state.freeCashLamports() < 2n * STAKE) return [];
    for (const mint of traded) {
      const c = state.curves.get(mint);
      if (c === undefined || c.complete || c.real_quote_reserves < MIN_REAL_RESERVE) continue;
      if (this.finished.has(mint) || taken(mint) || state.positions.has(mint)) continue;
      this.open = mint;
      return [{ side: 'buy', mint, quote_lamports: STAKE, max_slippage_bps: 1000 }];
    }
    return [];
  }
}
