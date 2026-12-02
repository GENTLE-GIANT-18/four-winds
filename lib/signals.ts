// signals.ts — per-symbol Donchian channel tracker for the xStocks race bot.
//
// One tracker per symbol, fed one close per minute. Everything is a pure
// function of the closes seen so far: no clock, no randomness, no network,
// so two runs on the same bars decide the same orders.
//
// The channel is the range of the last 90 closes (not counting the current
// bar): its high is the breakout level, its low is the breakdown level.
// Ninety minutes is long enough that a new high means the tape has really
// moved — the one-minute noise that whipsaws faster signals is averaged
// out — and short enough that a genuine multi-hour swing is caught while
// most of it is still ahead. The window is a round number chosen before
// any backtest, not fitted bar by bar.
//
// Prices arrive as raw integers at price_scale 7, so a close is turned
// into plain USDC with Number(close) / 1e7. Float arithmetic here is
// deterministic: the same inputs always give the same outputs.

export const CHANNEL_BARS = 90;

export class SymbolChannel {
  private closes: number[] = [];

  /** Fold one close (USDC) into the tracker. */
  push(close: number): void {
    this.closes.push(close);
    if (this.closes.length > CHANNEL_BARS + 1) this.closes.shift();
  }

  /** Bars seen so far. */
  get bars(): number {
    return this.closes.length;
  }

  /** Latest close, or null before the first bar. */
  get close(): number | null {
    return this.closes.length === 0 ? null : this.closes[this.closes.length - 1];
  }

  /** Highest close of the last CHANNEL_BARS bars, excluding the current one. */
  get channelHigh(): number | null {
    if (this.closes.length <= CHANNEL_BARS) return null;
    let hi = -Infinity;
    for (let i = this.closes.length - CHANNEL_BARS - 1; i < this.closes.length - 1; i++) {
      if (this.closes[i] > hi) hi = this.closes[i];
    }
    return hi;
  }

  /** Lowest close of the last CHANNEL_BARS bars, excluding the current one. */
  get channelLow(): number | null {
    if (this.closes.length <= CHANNEL_BARS) return null;
    let lo = Infinity;
    for (let i = this.closes.length - CHANNEL_BARS - 1; i < this.closes.length - 1; i++) {
      if (this.closes[i] < lo) lo = this.closes[i];
    }
    return lo;
  }
}
