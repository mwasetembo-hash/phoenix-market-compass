import { describe, it, expect } from "vitest";
import { directionOf, newLogState, observe, signalSince, type Reading } from "@/lib/signal-log";
import { readSignal } from "@/lib/signals";
import { candlePattern, decide, liquiditySweep, structure } from "@/lib/algo";
import { parsePositioning } from "@/lib/positioning";
import type { Bar } from "@/lib/market";

const T0 = Date.parse("2026-12-29T08:00:00Z");
const bar = (i: number, o: number, c: number, h = Math.max(o, c), l = Math.min(o, c)): Bar => ({ t: new Date(T0 + i * 60_000).toISOString(), o, h, l, c, v: 0 });
/** Prices that step by `step` each minute. */
const run = (n: number, start: number, step: number, from = 0) => Array.from({ length: n }, (_, i) => bar(from + i, start + i * step, start + (i + 1) * step));
const rising = run(80, 100, 0.5);
const falling = run(80, 140, -0.5, 80);
const reading = (bars: Bar[]): Reading => ({ symbol: "X", name: "X/USD", bars, last: bars.at(-1)?.c ?? 0 });

describe("signal change times", () => {
  it("groups signals into a direction", () => {
    expect(["Strong buy", "Buy", "Neutral", "Sell", "Strong sell"].map((l) => directionOf(l as never))).toEqual(["buy", "buy", "neutral", "sell", "sell"]);
  });
  it("leaves the time empty when the direction never changed in the loaded history", () => {
    expect(signalSince(rising)).toMatchObject({ direction: "buy", directionAt: null, previous: null });
  });
  it("finds the candle where the direction changed", () => {
    const bars = [...rising, ...falling];
    const mark = signalSince(bars);
    expect(mark?.direction).toBe("sell");
    const at = mark?.directionAt ?? 0;
    const k = bars.findIndex((b) => Date.parse(b.t) === at);
    expect(k).toBeGreaterThan(80);
    // The candle before the change still read something other than a sell, the candle of the change reads sell.
    expect(directionOf(readSignal(bars.slice(0, k), bars[k - 1]?.c ?? 0)?.label ?? "Neutral")).not.toBe("sell");
    expect(directionOf(readSignal(bars.slice(0, k + 1), bars[k]?.c ?? 0)?.label ?? "Neutral")).toBe("sell");
  });
  it("records a direction change with its time only after it is read twice in a row", () => {
    const state = newLogState();
    expect(observe(state, [reading(rising)], 1000)).toEqual([]);
    expect(state.marks.get("X")?.direction).toBe("buy");
    const down = [...rising, ...falling];
    expect(observe(state, [reading(down)], 2000)).toEqual([]);
    const changes = observe(state, [reading(down)], 3000);
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ symbol: "X", flipped: true, at: 3000 });
    expect(state.marks.get("X")).toMatchObject({ direction: "sell", directionAt: 3000, labelAt: 3000, previous: "buy" });
    expect(observe(state, [reading(down)], 4000)).toEqual([]);
  });
  it("ignores a signal that appears once and goes away", () => {
    const state = newLogState();
    observe(state, [reading(rising)], 1000);
    observe(state, [reading([...rising, ...falling])], 2000);
    observe(state, [reading(rising)], 3000);
    expect(observe(state, [reading([...rising, ...falling])], 4000)).toEqual([]);
    expect(state.changes).toEqual([]);
  });
});

describe("combined strategy decision", () => {
  it("reads engulfing candles", () => {
    expect(candlePattern([bar(0, 10, 9), bar(1, 8.9, 10.2), bar(2, 10.2, 10.3)])).toBe(1);
    expect(candlePattern([bar(0, 9, 10), bar(1, 10.1, 8.8), bar(2, 8.8, 8.7)])).toBe(-1);
  });
  it("reads a low that was taken and rejected as bullish", () => {
    const flat = Array.from({ length: 20 }, (_, i) => bar(i, 100, 100.5, 101, 99));
    expect(liquiditySweep([...flat, bar(20, 100, 100.2, 100.6, 98), bar(21, 100.2, 100.3), bar(22, 100.3, 100.4)])).toBe(1);
    expect(liquiditySweep([...flat, bar(20, 100, 100.2, 102, 99.5), bar(21, 100.2, 100.3), bar(22, 100.3, 100.4)])).toBe(-1);
  });
  it("reads higher highs and higher lows as an uptrend", () => {
    expect(structure(rising)).toBe(1);
    expect(structure(falling)).toBe(-1);
  });
  it("decides Buy only when buying strategies lead by three or more", () => {
    const s = readSignal(rising, rising.at(-1)?.c ?? 0);
    if (!s) throw new Error("no signal");
    const d = decide(rising, rising.at(-1)?.c ?? 0, s);
    expect(d.total).toBe(8);
    expect(d.buy - d.sell).toBeGreaterThanOrEqual(3);
    expect(d.side).toBe("Buy");
    const flat = Array.from({ length: 80 }, (_, i) => bar(i, 100, i % 2 ? 100.1 : 99.9));
    const fs = readSignal(flat, 100);
    if (!fs) throw new Error("no signal");
    expect(decide(flat, 100, fs).side).toBe("Wait");
  });
});

describe("institution positions", () => {
  it("turns a report row into long shares per trader group", () => {
    const rows = parsePositioning([
      { cftc_contract_market_code: "099741", report_date_as_yyyy_mm_dd: "2026-12-21T00:00:00.000", dealer_positions_long_all: "54630", dealer_positions_short_all: "250267", asset_mgr_positions_long: "487506", asset_mgr_positions_short: "240383", lev_money_positions_long: "111727", lev_money_positions_short: "191852", nonrept_positions_long_all: "90094", nonrept_positions_short_all: "49361" },
      { cftc_contract_market_code: "099741", report_date_as_yyyy_mm_dd: "2026-12-14T00:00:00.000", dealer_positions_long_all: "1", dealer_positions_short_all: "1" },
      { cftc_contract_market_code: "000000", report_date_as_yyyy_mm_dd: "2026-12-21T00:00:00.000" },
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ code: "EUR", date: "2026-12-21" });
    expect(rows[0]?.groups.map((g) => Math.round(g.longPct))).toEqual([18, 67, 37, 65]);
  });
});
