// SPDX-License-Identifier: MIT
// Entrypoint: feeds every batch into the coin tapes, asks the policy what to do, and answers with orders.
// hello -> (batch -> orders)* on stdin/stdout; the kit's SDK (vendor/makefun-bot.ts) speaks the protocol.

import { PARAMS } from './params.ts';
import { Policy, type CoinView, type Decision, type Holding } from './policy.ts';
import { RoundTrips } from './roundtrips.ts';
import { CoinTape } from './tape.ts';
import { runBot, type Batch, type BotState, type OrderInput, type Pubkey } from './vendor/makefun-bot.ts';

const SOL = 1e9;
const CURVE_FEE = 0.0125;
const BUY_SLIPPAGE_BPS = 2000;
const SELL_SLIPPAGE_BPS = 10_000;

interface Reserves { virtualSol: number; virtualTokens: number; realSol: number }

const tapes = new Map<Pubkey, CoinTape>();
const policy = new Policy();
const roundTrips = new RoundTrips();

/** Folds the batch's chain events into the tapes; returns the live coins that traded, in event order. */
function readEvents(batch: Batch): Set<Pubkey> {
  const traded = new Set<Pubkey>();
  for (const e of batch.events) {
    if (e.event === 'CompleteEvent') {
      tapes.delete(e.mint);
      traded.delete(e.mint);
      continue;
    }
    const price = Number(e.virtual_quote_reserves) / Number(e.virtual_token_reserves);
    if (e.event === 'CreateEvent') {
      tapes.set(e.mint, new CoinTape(e.slot, price));
      continue;
    }
    const tape = tapes.get(e.mint);
    if (tape === undefined) continue;
    tape.trade(e.slot, e.is_buy, Number(e.sol_amount), e.user, price);
    traded.add(e.mint);
  }
  return traded;
}

/** Marks carry this bot's own impact; the raw curve stands in for coins it neither holds nor has ordered. */
function readReserves(state: BotState, batch: Batch): (mint: Pubkey) => Reserves | undefined {
  const marks = new Map(batch.marks.map((m) => [m.mint, m]));
  return (mint) => {
    const curve = state.curves.get(mint);
    if (curve === undefined || curve.complete) return undefined;
    const r = marks.get(mint) ?? curve;
    return {
      virtualSol: Number(r.virtual_quote_reserves) / SOL,
      virtualTokens: Number(r.virtual_token_reserves),
      realSol: Number(r.real_quote_reserves) / SOL,
    };
  };
}

/** SOL from selling `tokens` into the curve now, after fees; never negative. */
function saleValue(tokens: number, r: Reserves, txFee: number): number {
  const out = Math.min((tokens * r.virtualSol) / (r.virtualTokens + tokens), r.realSol);
  return Math.max(0, out * (1 - CURVE_FEE) - txFee);
}

function toOrder(d: Decision, state: BotState): OrderInput {
  if (d.side === 'buy') {
    return { side: 'buy', mint: d.mint, quote_lamports: BigInt(Math.floor(d.sol * SOL)), max_slippage_bps: BUY_SLIPPAGE_BPS };
  }
  const { token_amount } = state.positions.get(d.mint)!;
  return { side: 'sell', mint: d.mint, token_amount, max_slippage_bps: SELL_SLIPPAGE_BPS };
}

function onBatch(state: BotState, batch: Batch): OrderInput[] {
  const traded = readEvents(batch);
  roundTrips.readFills(batch.fills);
  const reservesOf = readReserves(state, batch);
  const txFee = Number(state.txFeeLamports()) / SOL;

  const viewOf = (mint: Pubkey): CoinView | undefined => {
    const r = reservesOf(mint);
    const tape = tapes.get(mint);
    if (r === undefined || tape === undefined) return undefined;
    return { mint, price: r.virtualSol / r.virtualTokens, realSol: r.realSol, tape };
  };

  const pendingBuySol = new Map<Pubkey, number>();
  const pendingSell = new Set<Pubkey>();
  for (const { order } of state.pending.values()) {
    if (order.side === 'sell') pendingSell.add(order.mint);
    else pendingBuySol.set(order.mint, (pendingBuySol.get(order.mint) ?? 0) + Number(order.quote_lamports) / SOL);
  }

  const held = new Map<Pubkey, Holding>();
  let equity = Number(state.cash) / SOL;
  for (const [mint, position] of state.positions) {
    const r = reservesOf(mint);
    const coin = viewOf(mint);
    if (r === undefined || coin === undefined) continue;
    const value = saleValue(Number(position.token_amount), r, txFee);
    equity += value;
    if (!roundTrips.owns(mint)) held.set(mint, { coin, value, cost: Number(position.cost_lamports) / SOL });
  }

  const candidates: CoinView[] = [];
  for (const mint of traded) {
    if (roundTrips.owns(mint)) continue;
    const coin = viewOf(mint);
    if (coin !== undefined && (policy.owns(mint) || coin.realSol >= PARAMS.minSol)) candidates.push(coin);
  }

  const freeCash = Number(state.freeCashLamports()) / SOL;
  const openSlots = state.hello.caps.max_open_positions - state.committedPositionCount();
  const decisions = policy.decide({ slot: batch.slot, freeCash, equity, openSlots, held, pendingBuySol, pendingSell }, candidates);
  const orders = decisions.map((d) => toOrder(d, state));

  // Only a buy can take a slot; the small round trips get what is left.
  const buys = decisions.filter((d) => d.side === 'buy').length;
  return [...orders, ...roundTrips.decide(state, traded, openSlots - buys, (mint) => policy.owns(mint))];
}

await runBot({ onBatch });
