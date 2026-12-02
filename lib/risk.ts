// risk.ts — position staging for the xStocks race bot.
//
// The bot rides a breakout in two halves and leaves it in two halves.
// That is the whole risk plan, and it is what keeps the trade count above
// the race's 20-trade bar without churning on noise:
//
//   stage 0 (flat)    -> a new 90-bar high buys the first half, a quarter
//                        of equity. No other entry exists: the bot never
//                        chases a tape that is merely drifting.
//   stage 1 (half)    -> if the breakout follows through, +0.5% above the
//                        entry within 120 bars, the second half is bought
//                        (another quarter of equity, so a full position is
//                        half of equity, the harness cap). If instead the
//                        price breaks down through the 90-bar low, or trails
//                        1.5% off its peak since entry, the whole half is
//                        sold: the breakout failed, and the loss is small.
//   stage 2 (full)    -> a 1.5% trail off the peak sells half the position
//                        and banks part of the run. A breakdown through the
//                        90-bar low sells everything.
//   stage 3 (half left) -> the rest is sold on a deeper 3% trail off the
//                        peak, or on a breakdown through the 90-bar low.
//                        If the price recovers all the way back to its
//                        peak, the stage re-arms to full, so a shakeout
//                        that immediately reverses does not strand the bot
//                        in cash while the trend resumes.
//
// The bot is long-only and unleveraged, never more than half its equity in
// one symbol. Every threshold is a round number, and the structure —
// pyramid the winners, scale out of the losers — is the same on any
// 24-hour window, not a shape fitted to one day's tape.

export const FIRST_HALF_WEIGHT = 0.25; // fraction of equity, first buy
export const SECOND_HALF_WEIGHT = 0.25; // fraction of equity, pyramid buy
export const PYRAMID_TRIGGER = 0.005; // +0.5% above entry to add the 2nd half
export const PYRAMID_WINDOW_BARS = 120; // pyramid only within 120 bars of entry
export const TRAIL_FIRST = 0.015; // 1.5% below peak: trim half / exit stage 1
export const TRAIL_FINAL = 0.03; // 3.0% below peak: exit the rest (stage 3)
export const REARM_FRACTION = 0.999; // recover to 99.9% of peak: re-arm to stage 2

/** One symbol's staging state, kept by the bot (not the harness). */
export interface StagedPosition {
  /** 0 flat, 1 first half held, 2 full, 3 second half sold. */
  stage: 0 | 1 | 2 | 3;
  /** Close at which the first half was bought (USDC). */
  entry: number;
  /** Bar seq at which the first half was bought. */
  entryBar: number;
  /** Best close seen since entry (USDC). */
  peak: number;
}

export function freshStaged(): StagedPosition {
  return { stage: 0, entry: 0, entryBar: -1, peak: 0 };
}
