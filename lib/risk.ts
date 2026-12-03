// Four Winds — position sizing and order guards for the make.fun stocks race.
// Amounts are micro-USDC (quote units) unless a name says otherwise; quantities
// are raw token units. Nothing here reads the clock, the network or the env.

export const MAX_SLIPPAGE_BPS = 500;
export const HALF_WEIGHT_BPS = 2500;
export const FULL_WEIGHT_BPS = 5000;
export const MIN_NOTIONAL_UNITS = 1_000_000n;
export const MAX_ORDERS_PER_REPLY = 16;

/** Notional for a position of `weightBps` of `equityUnits`. */
export function targetNotional(equityUnits: bigint, weightBps: number): bigint {
  if (equityUnits <= 0n) return 0n;
  return (equityUnits * BigInt(weightBps)) / 10_000n;
}

/** How much to buy to reach `targetWeightBps`, capped by the cash left. */
export function buySize(
  equityUnits: bigint,
  heldValueUnits: bigint,
  targetWeightBps: number,
  cashLeftUnits: bigint,
): bigint {
  const target = targetNotional(equityUnits, targetWeightBps);
  if (target <= heldValueUnits) return 0n;
  const wanted = target - heldValueUnits;
  if (wanted <= 0n) return 0n;
  return wanted <= cashLeftUnits ? wanted : cashLeftUnits;
}

/** True when a buy of this size is worth sending. */
export function buyIsWorthIt(notionalUnits: bigint): boolean {
  return notionalUnits >= MIN_NOTIONAL_UNITS;
}

/** Quantity to sell for half a position; a one-unit position sells whole. */
export function halfSellQty(qty: bigint): { qty: bigint; empties: boolean } {
  if (qty <= 1n) return { qty, empties: true };
  return { qty: qty / 2n, empties: false };
}

/** Cash a reply may still spend on buys; sells never add to it. */
export class ReplyBudget {
  private remaining: bigint;

  constructor(cashQuoteUnits: bigint) {
    this.remaining = cashQuoteUnits > 0n ? cashQuoteUnits : 0n;
  }

  get left(): bigint {
    return this.remaining;
  }

  /**
   * Reserve up to `notional` for a buy and return what was reserved. A caller
   * that decides against the buy must not call this: reservations never refund.
   */
  reserve(notional: bigint): bigint {
    const spend = notional <= this.remaining ? notional : this.remaining;
    if (spend > 0n) this.remaining -= spend;
    return spend;
  }
}

/** True when a sell of `valueUnits` is worth sending, unless it empties the spot. */
export function sellIsWorthIt(valueUnits: bigint, empties: boolean): boolean {
  return empties || valueUnits >= MIN_NOTIONAL_UNITS;
}

/** Room left under a weight cap, in micro-USDC; never below zero. */
export function weightRoomUnits(
  equityUnits: bigint,
  heldValueUnits: bigint,
  capWeightBps: number,
): bigint {
  const room = targetNotional(equityUnits, capWeightBps) - heldValueUnits;
  return room > 0n ? room : 0n;
}
