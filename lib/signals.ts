// Four Winds — Donchian channel signals for the make.fun stocks race.
// Every function here is pure: it reads only the bars it is handed, never the
// clock, the network or the environment, so two runs over the same bars agree.

export interface PriceBar {
  high: bigint;
  low: bigint;
  close: bigint;
}

export interface Channel {
  upper: bigint;
  lower: bigint;
  length: number;
}

export const CHANNEL_BARS = 90;
export const FOLLOW_THROUGH_BPS = 50;
export const FIRST_TRAIL_BPS = 150;
export const SECOND_TRAIL_BPS = 300;
export const FOLLOW_WINDOW_BARS = 120;

/** Highest high and lowest low of the last `length` bars, oldest first. */
export function donchianChannel(
  bars: readonly PriceBar[],
  length: number = CHANNEL_BARS,
): Channel | null {
  if (bars.length < length) return null;
  const window = bars.slice(bars.length - length);
  let upper = window[0].high;
  let lower = window[0].low;
  for (const bar of window) {
    if (bar.high > upper) upper = bar.high;
    if (bar.low < lower) lower = bar.low;
  }
  return { upper, lower, length };
}

/** True when the bar prints a high above the channel built from earlier bars. */
export function isBreakout(bar: PriceBar, channel: Channel): boolean {
  return bar.high > channel.upper;
}

/** True when the bar closes below the channel's lower edge. */
export function isBreakdown(bar: PriceBar, channel: Channel): boolean {
  return bar.close < channel.lower;
}

/** True when `close` sits at least `bps` above `reference`, in whole basis
 *  points on raw price integers, so no price scale is ever needed. */
export function roseBy(close: bigint, reference: bigint, bps: number): boolean {
  return close * 10_000n >= reference * BigInt(10_000 + bps);
}

/** True when `close` has fallen at least `bps` below `peak`. */
export function trailedBy(close: bigint, peak: bigint, bps: number): boolean {
  return close * 10_000n <= peak * BigInt(10_000 - bps);
}

/** True when `close` has climbed back to the peak. */
export function recoveredToPeak(close: bigint, peak: bigint): boolean {
  return close >= peak;
}

/** Mid-point of the channel; the bot never trades on it, it only logs shape. */
export function channelMid(channel: Channel): bigint {
  return (channel.upper + channel.lower) / 2n;
}

/** Width of the channel in basis points of its lower edge. */
export function channelWidthBps(channel: Channel): bigint {
  if (channel.lower <= 0n) return 0n;
  return ((channel.upper - channel.lower) * 10_000n) / channel.lower;
}
