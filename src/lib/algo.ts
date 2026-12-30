import type { Bar } from "./market";
import { ema } from "./market";
import type { Signal } from "./signals";

export type Vote = { name: string; side: 1 | -1 | 0; note: string };
export type Decision = { side: "Buy" | "Sell" | "Wait"; buy: number; sell: number; wait: number; total: number; agreement: number; votes: Vote[] };

/** How many more strategies must point one way than the other before the decision stops being "Wait". */
export const DECISION_MARGIN = 3;

const vote = (name: string, side: number, up: string, down: string, flat: string): Vote => ({ name, side: side > 0 ? 1 : side < 0 ? -1 : 0, note: side > 0 ? up : side < 0 ? down : flat });

/** Bullish or bearish reading of the last two finished candles: engulfing candles and long-wick rejections. */
export function candlePattern(bars: Bar[]): 1 | -1 | 0 {
  const b = bars.at(-2);
  const a = bars.at(-3);
  if (!a || !b) return 0;
  const body = Math.abs(b.c - b.o);
  const range = b.h - b.l;
  if (range <= 0) return 0;
  if (a.c < a.o && b.c > b.o && b.c >= a.o && b.o <= a.c) return 1;
  if (a.c > a.o && b.c < b.o && b.c <= a.o && b.o >= a.c) return -1;
  const lower = Math.min(b.o, b.c) - b.l;
  const upper = b.h - Math.max(b.o, b.c);
  if (lower >= body * 2 && lower >= range * 0.6) return 1;
  if (upper >= body * 2 && upper >= range * 0.6) return -1;
  return 0;
}

/** A recent candle that broke the earlier low (or high) and closed back inside: stops were taken, then price was rejected. */
export function liquiditySweep(bars: Bar[], lookback = 20, recent = 3): 1 | -1 | 0 {
  const prior = bars.slice(-(lookback + recent), -recent);
  if (prior.length < lookback) return 0;
  const high = Math.max(...prior.map((b) => b.h));
  const low = Math.min(...prior.map((b) => b.l));
  for (const b of bars.slice(-recent).reverse()) {
    if (b.l < low && b.c > low) return 1;
    if (b.h > high && b.c < high) return -1;
  }
  return 0;
}

/** Higher highs with higher lows is an uptrend, lower highs with lower lows a downtrend. */
export function structure(bars: Bar[], n = 20): 1 | -1 | 0 {
  const now = bars.slice(-n);
  const before = bars.slice(-2 * n, -n);
  if (before.length < n) return 0;
  const hi = (xs: Bar[]) => Math.max(...xs.map((b) => b.h));
  const lo = (xs: Bar[]) => Math.min(...xs.map((b) => b.l));
  if (hi(now) > hi(before) && lo(now) > lo(before)) return 1;
  if (hi(now) < hi(before) && lo(now) < lo(before)) return -1;
  return 0;
}

/** Runs each strategy on the same candles and combines them into one decision. */
export function decide(bars: Bar[], last: number, s: Signal): Decision {
  const closes = bars.map((b) => b.c);
  const fast = ema(closes, 20).at(-1) ?? last;
  const slow = ema(closes, 55).at(-1) ?? last;
  const prior = bars.slice(-21, -1);
  const high = Math.max(...prior.map((b) => b.h));
  const low = Math.min(...prior.map((b) => b.l));
  const votes: Vote[] = [
    vote("Trend following", fast > slow && last > fast ? 1 : fast < slow && last < fast ? -1 : 0, "Price above a rising EMA 20 / 55", "Price below a falling EMA 20 / 55", "Averages and price disagree"),
    vote("Momentum", s.macdHist > 0 && s.momentumPct > 0 ? 1 : s.macdHist < 0 && s.momentumPct < 0 ? -1 : 0, "MACD and the last 10 candles are rising", "MACD and the last 10 candles are falling", "Momentum is mixed"),
    vote("Mean reversion", s.rsi <= 30 || s.bollinger <= 5 ? 1 : s.rsi >= 70 || s.bollinger >= 95 ? -1 : 0, "Oversold, a bounce is likely", "Overbought, a pullback is likely", "Not stretched"),
    vote("Breakout", prior.length >= 20 && last > high ? 1 : prior.length >= 20 && last < low ? -1 : 0, "Above the 20-candle high", "Below the 20-candle low", "Inside the 20-candle range"),
    vote("Market structure", structure(bars), "Higher highs and higher lows", "Lower highs and lower lows", "No clear structure"),
    vote("Candle pattern", candlePattern(bars), "Bullish engulfing or rejection candle", "Bearish engulfing or rejection candle", "No pattern on the last candle"),
    vote("Liquidity sweep", liquiditySweep(bars), "Recent low was taken and rejected", "Recent high was taken and rejected", "No sweep in the last 3 candles"),
    vote("Buyer pressure", s.buyers >= 55 ? 1 : s.buyers <= 45 ? -1 : 0, `Buyers drove ${s.buyers.toFixed(0)}% of the movement`, `Sellers drove ${(100 - s.buyers).toFixed(0)}% of the movement`, "Buyers and sellers are balanced"),
  ];
  const buy = votes.filter((v) => v.side === 1).length;
  const sell = votes.filter((v) => v.side === -1).length;
  const side = buy - sell >= DECISION_MARGIN ? "Buy" : sell - buy >= DECISION_MARGIN ? "Sell" : "Wait";
  return { side, buy, sell, wait: votes.length - buy - sell, total: votes.length, agreement: Math.round((Math.max(buy, sell) / votes.length) * 100), votes };
}
