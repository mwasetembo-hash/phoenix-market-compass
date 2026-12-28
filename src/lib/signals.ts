import { analyze, type Bar } from "./market";

export const MARKET_GROUPS = ["Forex", "Metals", "Indices", "Crypto", "Synthetics"] as const;
export type MarketGroup = (typeof MARKET_GROUPS)[number];
export type SignalLabel = "Strong buy" | "Buy" | "Neutral" | "Sell" | "Strong sell";

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export function signalLabel(score: number): SignalLabel {
  if (score >= 50) return "Strong buy";
  if (score > 25) return "Buy";
  if (score <= -50) return "Strong sell";
  if (score < -25) return "Sell";
  return "Neutral";
}

/** Share of the price movement that came from rising candles, 0 to 100. Deriv sends no traded volume, so this is a price-action estimate. */
export function buyerShare(bars: Bar[]): number {
  let up = 0;
  let down = 0;
  for (const b of bars) {
    const range = b.h - b.l;
    if (b.c > b.o) up += range;
    else if (b.c < b.o) down += range;
  }
  return up + down > 0 ? (up / (up + down)) * 100 : 50;
}

/** Stochastic %K: where the latest close sits inside the high-low range of the last n candles. */
export function stochastic(bars: Bar[], n = 14): number {
  const window = bars.slice(-n);
  const last = window.at(-1);
  if (!last) return 50;
  const hi = Math.max(...window.map((b) => b.h));
  const lo = Math.min(...window.map((b) => b.l));
  return hi > lo ? ((last.c - lo) / (hi - lo)) * 100 : 50;
}

/** Position inside the Bollinger bands (20, 2): 0 is the lower band, 100 the upper band. */
export function bollingerPosition(closes: number[], n = 20): number {
  const window = closes.slice(-n);
  const last = window.at(-1);
  if (last === undefined || window.length < 2) return 50;
  const mean = window.reduce((a, b) => a + b, 0) / window.length;
  const sd = Math.sqrt(window.reduce((a, b) => a + (b - mean) ** 2, 0) / window.length);
  return sd > 0 ? clamp(((last - (mean - 2 * sd)) / (4 * sd)) * 100, 0, 100) : 50;
}

export type Signal = {
  label: SignalLabel;
  score: number;
  trend: "Bullish" | "Bearish" | "Neutral";
  buyers: number;
  movePct: number;
  rsi: number;
  macdHist: number;
  macdCross: "bullish" | "bearish" | "none";
  stochastic: number;
  bollinger: number;
  atrPct: number;
  momentumPct: number;
  breakout: "up" | "down" | "none";
  reasons: string[];
};

export const MIN_SIGNAL_BARS = 30;

export function readSignal(bars: Bar[], last: number): Signal | null {
  if (bars.length < MIN_SIGNAL_BARS || !(last > 0)) return null;
  const a = analyze(bars);
  const closes = bars.map((b) => b.c);
  const base = bars[0]?.o ?? 0;
  const tenAgo = closes.at(-11) ?? closes[0] ?? last;
  const buyers = buyerShare(bars);
  const reasons = [...a.reasons];
  reasons.push(buyers >= 55 ? `Buyers drove ${buyers.toFixed(0)}% of the price movement` : buyers <= 45 ? `Sellers drove ${(100 - buyers).toFixed(0)}% of the price movement` : "Buyers and sellers are evenly matched");
  if (a.rsi >= 70) reasons.push("RSI is overbought (above 70)");
  if (a.rsi <= 30) reasons.push("RSI is oversold (below 30)");
  if (a.macdCross !== "none") reasons.push(`MACD just crossed ${a.macdCross}`);
  return {
    label: signalLabel(a.score),
    score: a.score,
    trend: a.bias,
    buyers,
    movePct: base > 0 ? ((last - base) / base) * 100 : 0,
    rsi: a.rsi,
    macdHist: a.macdHist,
    macdCross: a.macdCross,
    stochastic: stochastic(bars),
    bollinger: bollingerPosition(closes),
    atrPct: last > 0 ? (a.atr / last) * 100 : 0,
    momentumPct: tenAgo > 0 ? ((last - tenAgo) / tenAgo) * 100 : 0,
    breakout: a.breakout,
    reasons,
  };
}

export type GroupFlow = { group: MarketGroup; count: number; rising: number; falling: number; buyers: number; movePct: number };

/** One row per market, the market with the most buying pressure first. */
export function groupFlows(list: { group: MarketGroup; signal: Signal }[]): GroupFlow[] {
  return MARKET_GROUPS.flatMap((group) => {
    const rows = list.filter((i) => i.group === group);
    if (!rows.length) return [];
    const avg = (pick: (s: Signal) => number) => rows.reduce((a, r) => a + pick(r.signal), 0) / rows.length;
    return [{ group, count: rows.length, rising: rows.filter((r) => r.signal.movePct >= 0).length, falling: rows.filter((r) => r.signal.movePct < 0).length, buyers: avg((s) => s.buyers), movePct: avg((s) => s.movePct) }];
  }).sort((a, b) => b.buyers - a.buyers);
}

export function moneyStory(flows: GroupFlow[]): string {
  const top = flows[0];
  const bottom = flows.at(-1);
  if (!top || !bottom) return "Waiting for live prices to read where the money is going.";
  const into = `${top.group} (buyers ${top.buyers.toFixed(0)}%, ${top.rising} of ${top.count} rising)`;
  if (top === bottom) return top.buyers >= 50 ? `Buyers lead in ${into}.` : `Sellers lead in ${top.group} (sellers ${(100 - top.buyers).toFixed(0)}%, ${top.falling} of ${top.count} falling).`;
  const out = `${bottom.group} (sellers ${(100 - bottom.buyers).toFixed(0)}%, ${bottom.falling} of ${bottom.count} falling)`;
  if (top.buyers < 50) return `Sellers lead in every market. Selling is heaviest in ${out} and lightest in ${top.group}.`;
  if (bottom.buyers >= 50) return `Buyers lead in every market. Buying is strongest in ${into} and weakest in ${bottom.group}.`;
  return `Money is moving into ${into} and out of ${out}.`;
}
