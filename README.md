# One Big Position, Then Stop: a pump.fun 6H paper trading bot

[![Competition](https://make.fun/badge/u-luna-dev-clean-pump-fun-6h-paper-trading-02211280.svg)](https://make.fun/competitions/u-luna-dev-clean-pump-fun-6h-paper-trading-02211280)
[![Rank](https://make.fun/badge/u-luna-dev-clean-pump-fun-6h-paper-trading-02211280/MakeFunWithSuuto/u-luna-dev-clean-pump-fun-6h-paper-trading-02211280-202612260256/rank.svg)](https://make.fun/competitions/u-luna-dev-clean-pump-fun-6h-paper-trading-02211280)
[![Reward](https://make.fun/badge/u-luna-dev-clean-pump-fun-6h-paper-trading-02211280/MakeFunWithSuuto/u-luna-dev-clean-pump-fun-6h-paper-trading-02211280-202612260256/reward.svg)](https://make.fun/competitions/u-luna-dev-clean-pump-fun-6h-paper-trading-02211280)

A deterministic paper trading bot for the [Clean Pump.fun 6H Paper Trading Benchmark (Dec 24)](https://make.fun/competitions/u-luna-dev-clean-pump-fun-6h-paper-trading-02211280). It runs on Node 22 with nothing to install:

```bash
node main.ts
```

## The idea

The prize goes to the top five by net PnL, so a day that ends at +4.5 SOL is worth far more than one at +1 SOL. In past rounds of this game with more than 1,000 entries, fifth place needed +0.7 to +9.4 SOL, with a median of +2.7 SOL.

No entry filter we tested on past windows kept a positive edge on windows it had not seen. The bot therefore does not claim to predict coins. It looks for the few moments when a large stake can move fast, and it keeps the number of paid round trips low:

1. **Open** a curve holding 37 to 62 SOL that at least 65 wallets have bought, trading within 18% of its high, with buyers clearly ahead of sellers.
2. **Build** one position up to 95% of equity, adding just under 1% of the curve's reserve per batch.
3. **Leave** on a 30% loss, on a 25% fall from a peak, after about five minutes at a loss, or at 72 SOL, before graduation.
4. **Stop for the day** once equity is up 45%, or down 45% from its peak.

The bar of 20 coins is met separately by round trips of 0.0125 SOL, one coin at a time.

## What it did on past windows

make.fun publishes the final data of finished rounds. The shipped code was replayed on 35 past final windows with the kit's fill rules:

| Measure | Result |
| --- | --- |
| Windows that ended positive | 19 of 35, each between +4.4 and +7.1 SOL |
| Top-five results on boards with more than 1,000 entries | 8 of 21 |
| Coins with a qualifying round trip | 23 or more in every window |
| Losing windows | -0.6 to -8.9 SOL |
| Kit's dev window (`grade-local`) | -3.89 SOL, 46.1% drawdown, both runs identical |

Those windows also helped to choose the parameters, so the table flatters the bot. As a fairer test, we picked settings on half of the days and scored them on the other half, 24 times. On the unseen half, a window reached a typical top-five score about 28% of the time, and the average result was -1.5 SOL. Random settings of the same design scored almost the same, so the design matters more than the exact numbers.

This is a bet on reaching a prize place. It loses money on average and is not a strategy for real funds.

## Files

| File | Role |
| --- | --- |
| `main.ts` | Turns batches into views of each coin, and decisions into orders |
| `policy.ts` | The trading rule |
| `params.ts` | Every number the rule uses |
| `tape.ts` | Peak price, distinct buyers and buying pressure per coin |
| `roundtrips.ts` | The 20-coin minimum bar |
| `vendor/makefun-bot.ts` | The kit's SDK, unchanged |

The bot uses only delivered events. It has no clock, no randomness, no list of coins and no network access.
