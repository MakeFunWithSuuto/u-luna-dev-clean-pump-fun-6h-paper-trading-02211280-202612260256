// SPDX-License-Identifier: MIT
// Every number the rule uses. Tested on 54 six-hour windows, cut from the dev window and the published
// data of 35 finished rounds. Each number sits inside a flat region: moving one of them a little changes
// the chance of a top-five score by a few points at most.

export const PARAMS = {
  // Which coins may be opened, each at most once.
  minSol: 37, // real SOL in the curve: thinner curves cannot take the stake before the move is over
  maxSol: 62, // above this too little room is left before graduation near 85 SOL
  minBuyers: 65, // different wallets that have bought
  nearPeak: 0.82, // price as a share of its high
  minPressure: 0.35, // net buying as a share of recent volume

  // How much: one position at a time. Splitting the stake lowered the chance of reaching the target.
  stake: 0.95,

  // When to leave a coin.
  stop: 0.3, // loss on cost, after fees
  trailArm: 0.25, // the trailing exit starts after this rise
  trailKeep: 0.75, // and sells below this share of the peak price
  stallSlots: 700, // a losing position gets about five minutes
  doorSol: 72, // sell before graduation

  // When to stop for the day.
  dayTarget: 0.45,
  dayDrawdown: 0.45,
} as const;
