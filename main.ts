// main.ts — "Four Winds", a Donchian breakout bot for the xStocks race.
//
// Strategy, in one paragraph: each of NVDAX, QQQX, SPYX and TSLAX gets its
// own 90-bar channel (see lib/signals.ts). A new 90-bar high buys the
// first half of a position, a quarter of equity. If the breakout follows
// through half a percent within two hours, the second half is bought, so
// a full position is half of equity, the harness cap. The position is left
// in two halves, too: a 1.5% trail off the peak since entry sells half, a
// 3% trail or a breakdown through the 90-bar low sells the rest, and a
// failed breakout (breakdown or 1.5% trail while only the first half is
// held) is sold whole. See lib/risk.ts for the staging rules.
//
// Why this shape: the one-minute tape is mostly noise — every fast
// momentum and dip scalper tested on the dev window lost money to fees
// and whipsaw — while the multi-hour swings are real (NVDA ran +5.8% and
// TSLA +3% across the dev day). The bot only trades those swings, and the
// scale-in / scale-out staging is what produces enough trades to clear
// the race's 20-trade bar without churning.
//
// The bot speaks agent-fun/bars-replay/v1 through the kit's shim, copied
// byte-identical into vendor/makefun-bars.ts. It reads one JSON line per
// minute from stdin and answers with buy/sell orders on stdout; every
// decision is a pure function of the bars seen so far.

import { runBars, type BarsState, type OrderInput } from './vendor/makefun-bars.ts';
import { SymbolChannel } from './lib/signals.ts';
import {
  FIRST_HALF_WEIGHT,
  SECOND_HALF_WEIGHT,
  PYRAMID_TRIGGER,
  PYRAMID_WINDOW_BARS,
  TRAIL_FIRST,
  TRAIL_FINAL,
  REARM_FRACTION,
  freshStaged,
  type StagedPosition,
} from './lib/risk.ts';

const SYMBOLS = ['NVDAX', 'QQQX', 'SPYX', 'TSLAX'] as const;
const PRICE_SCALE = 7; // closes arrive at price_scale 7: price = raw / 10^7 USDC
const MAX_SLIPPAGE_BPS = 500; // 5%: wide enough for a gappy 1-minute open, still a real bound
const MIN_NOTIONAL = 1_000_000n; // 1 USDC, in quote units (fees.min_notional_quote_units)

const channels = new Map<string, SymbolChannel>();
const staged = new Map<string, StagedPosition>();
let buysSent = 0;
let sellsSent = 0;

for (const s of SYMBOLS) {
  channels.set(s, new SymbolChannel());
  staged.set(s, freshStaged());
}

function closeUsdc(state: BarsState, symbol: string): number | null {
  const raw = state.close(symbol);
  return raw === null ? null : Number(raw) / 10 ** PRICE_SCALE;
}

/** Buy `weight` of equity in `symbol`, capped by the reply's remaining cash budget and the weight room. */
function buyOrder(state: BarsState, symbol: string, weight: number, budget: { left: bigint }): OrderInput | null {
  const notional = (BigInt(Math.floor(weight * 1_000_000)) * state.equity) / 1_000_000n;
  const room = state.weightRoom(symbol);
  let spend = notional < room ? notional : room;
  if (spend > budget.left) spend = budget.left;
  if (spend < MIN_NOTIONAL) return null;
  budget.left -= spend;
  buysSent += 1;
  return { side: 'buy', symbol, notional_quote_units: spend, max_slippage_bps: MAX_SLIPPAGE_BPS };
}

await runBars({
  onBatch(state, batch) {
    if (state.warmingUp) return [];
    const orders: OrderInput[] = [];
    // Cash the buys of this one reply may still spend: a sell's proceeds
    // never fund a buy of the same reply, so sells do not add to it.
    const budget = { left: state.cash };

    for (const symbol of SYMBOLS) {
      const close = closeUsdc(state, symbol);
      if (close === null) continue;
      const channel = channels.get(symbol)!;
      channel.push(close);
      const st = staged.get(symbol)!;
      const held = state.positions.get(symbol);
      const hi = channel.channelHigh;
      const lo = channel.channelLow;
      if (hi === null || lo === null) continue;

      // Defensive: the harness reports a position this bot has no staging
      // for (a sell was refused, or a restart). Treat it as a first half
      // bought at the current close so the exit rules can judge it.
      if (held !== undefined && st.stage === 0) {
        st.stage = 1;
        st.entry = close;
        st.entryBar = batch.seq;
        st.peak = close;
      }
      if (held !== undefined && close > st.peak) st.peak = close;

      if (st.stage === 0) {
        if (close >= hi) {
          const order = buyOrder(state, symbol, FIRST_HALF_WEIGHT, budget);
          if (order !== null) {
            orders.push(order);
            st.stage = 1;
            st.entry = close;
            st.entryBar = batch.seq;
            st.peak = close;
          }
        }
      } else if (st.stage === 1) {
        if (close >= st.entry * (1 + PYRAMID_TRIGGER) && batch.seq - st.entryBar <= PYRAMID_WINDOW_BARS) {
          const order = buyOrder(state, symbol, SECOND_HALF_WEIGHT, budget);
          if (order !== null) {
            orders.push(order);
            st.stage = 2;
          }
        } else if (close <= lo || close <= st.peak * (1 - TRAIL_FIRST)) {
          if (held !== undefined) {
            orders.push({ side: 'sell', symbol, qty: held.qty, max_slippage_bps: MAX_SLIPPAGE_BPS });
            sellsSent += 1;
          }
          staged.set(symbol, freshStaged());
        }
      } else if (st.stage === 2) {
        if (close <= st.peak * (1 - TRAIL_FIRST)) {
          if (held !== undefined) {
            orders.push({ side: 'sell', symbol, qty: held.qty / 2n, max_slippage_bps: MAX_SLIPPAGE_BPS });
            sellsSent += 1;
          }
          st.stage = 3;
        } else if (close <= lo) {
          if (held !== undefined) {
            orders.push({ side: 'sell', symbol, qty: held.qty, max_slippage_bps: MAX_SLIPPAGE_BPS });
            sellsSent += 1;
          }
          staged.set(symbol, freshStaged());
        }
      } else {
        // stage 3: second half already sold.
        if (close <= st.peak * (1 - TRAIL_FINAL) || close <= lo) {
          if (held !== undefined) {
            orders.push({ side: 'sell', symbol, qty: held.qty, max_slippage_bps: MAX_SLIPPAGE_BPS });
            sellsSent += 1;
          }
          staged.set(symbol, freshStaged());
        } else if (close >= st.peak * REARM_FRACTION) {
          st.stage = 2;
        }
      }
    }

    if (batch.seq % 240 === 0) {
      console.error(
        `four-winds seq=${batch.seq} equity=${state.equity} cash=${state.cash} ` +
          `positions=${state.positions.size} buys=${buysSent} sells=${sellsSent}`,
      );
    }
    return orders;
  },

  onDone(state) {
    console.error(
      `four-winds done equity=${state.equity} cash=${state.cash} buys=${buysSent} sells=${sellsSent}`,
    );
  },
});
