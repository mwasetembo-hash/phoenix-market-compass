import type { Bar } from "./market";
import { activityProfile, changePct } from "./deriv-flow";
import { buyerShare, readSignal } from "./signals";

export type FlowStock = {
  /** Live instruments only: the feed symbol. `symbol` is then the display name. */
  id?: string;
  /** Live instruments only: share of each profile row that came from rising candles, 0 to 1. */
  buyShare?: number[];
  /** Live instruments only: share of price movement from rising candles, 0 to 100. */
  buyers?: number;
  /** Live instruments only: the latest price. */
  last?: number;
  symbol: string;
  sector: string;
  change: number;
  path: number[];
  profile: number[];
  turnoverCr: number;
  flowChecks: number;
  blockQuality: number;
};

// Robison's disclosed weighting, not Phoenix's proprietary scoring formula.
export function setupScore(flowChecks: number, blockQuality: number): number {
  if (!Number.isFinite(flowChecks) || !Number.isFinite(blockQuality)) return 0;
  return Math.round(Math.max(0, Math.min(4, flowChecks)) / 4 * 60 + Math.max(0, Math.min(100, blockQuality)) * 0.4);
}

export function summarizeFlow(stocks: FlowStock[]) {
  const bullish = stocks.filter((s) => s.change > 0).length;
  const bearish = stocks.filter((s) => s.change < 0).length;
  const incoming = stocks.filter((s) => s.change > 0).reduce((sum, s) => sum + s.turnoverCr, 0);
  const outgoing = stocks.filter((s) => s.change < 0).reduce((sum, s) => sum + s.turnoverCr, 0);
  return { bullish, bearish, neutral: stocks.length - bullish - bearish, incoming, outgoing, net: incoming - outgoing };
}

export function sectorFlows(stocks: FlowStock[]) {
  return [...new Set(stocks.map((s) => s.sector))].map((name) => {
    const members = stocks.filter((s) => s.sector === name);
    return { name, count: members.length, change: members.reduce((sum, s) => sum + s.change, 0) / members.length, ...summarizeFlow(members) };
  }).sort((a, b) => b.net - a.net);
}

/** Twenty bins from -span% to +span%; moves beyond the span land in the outer bins. */
export function changeHistogram(stocks: FlowStock[], span = 5) {
  const width = span / 10;
  const bins = Array.from({ length: 20 }, (_, i) => ({ start: -span + i * width, count: 0 }));
  for (const s of stocks) {
    const bin = bins[Math.max(0, Math.min(19, Math.floor((s.change + span) / width)))];
    if (bin) bin.count++;
  }
  return bins;
}

/** Chart half-height in percent that fits 95% of the path points, so a few wild movers do not flatten the rest. */
export function flowSpan(stocks: FlowStock[]): number {
  const moves = stocks.flatMap((s) => s.path.map(Math.abs)).sort((a, b) => a - b);
  return Math.max(0.05, (moves[Math.floor(moves.length * 0.95)] ?? 0) * 1.2);
}

/** Green and red widths of one profile row, in the same units as `profile`. */
export function profileBars(stock: FlowStock, row: number) {
  const v = stock.profile[row] ?? 0;
  const share = stock.buyShare?.[row] ?? 0.64;
  return { buy: v * share, sell: v * (1 - share) };
}

export type LiveSource = { symbol: string; name: string; group: string; bars: Bar[]; last: number };

/** Turns live instruments into the rows the flow pictures draw. Nothing here is invented: every number comes from the candles. */
export function liveFlowStocks(list: LiveSource[]): FlowStock[] {
  return list.filter((i) => i.bars.length > 1 && i.last > 0).map((i) => {
    const change = changePct(i.bars, i.last);
    const base = i.bars[0]?.o ?? 0;
    const path = Array.from({ length: 26 }, (_, j) => {
      if (j === 0) return 0;
      if (j === 25) return change;
      const bar = i.bars[Math.round((j / 25) * (i.bars.length - 1))];
      return bar && base > 0 ? ((bar.c - base) / base) * 100 : 0;
    });
    const bins = activityProfile(i.bars, 14);
    const peak = Math.max(1, ...bins.map((b) => b.up + b.down));
    const signal = readSignal(i.bars, i.last);
    const rising = change >= 0;
    // Four checks that agree with the direction of the move: trend score, buyer share, MACD and 10-candle momentum.
    const flowChecks = signal ? [signal.score > 0, signal.buyers > 50, signal.macdHist > 0, signal.momentumPct > 0].filter((v) => v === rising).length : 0;
    return {
      id: i.symbol, symbol: i.name, sector: i.group, change, path, last: i.last,
      profile: bins.map((b) => Math.round(((b.up + b.down) / peak) * 100)),
      buyShare: bins.map((b) => (b.up + b.down ? b.up / (b.up + b.down) : 0.5)),
      buyers: signal?.buyers ?? buyerShare(i.bars),
      // No traded volume on the stream: the size of the move, in hundredths of a percent, stands in as the weight.
      turnoverCr: Math.round(Math.abs(change) * 100),
      flowChecks,
      blockQuality: signal ? Math.min(100, Math.abs(signal.score)) : 0,
    };
  });
}

const SEEDS: [string, string, number][] = [
  ["VOLTAS", "Consumer", 1.23], ["TITAN", "Consumer", 0.83],
  ["DIVISLAB", "Healthcare", 0.68], ["JSWSTEEL", "Metals", 0.38],
  ["ICICIGI", "Financials", 0.6], ["APOLLOHOSP", "Healthcare", 0.34],
  ["BLUESTARCO", "Consumer", 0.28], ["SUNPHARMA", "Healthcare", 0.55],
  ["INFY", "IT", 0.16], ["BHARTIARTL", "Telecom", 0.27],
  ["COCHINSHIP", "Capital Goods", -2.27], ["HYUNDAI", "Auto", -2.14],
  ["ICICILIFE", "Financials", -2.62], ["BANDHANBNK", "Banks", -4.07],
  ["SIEMENS", "Capital Goods", -3.14], ["INDUSINDBK", "Banks", -3.06],
  ["TATACONSUM", "FMCG", -2.94], ["CROMPTON", "Consumer", -2.31],
  ["CUMMINSIND", "Capital Goods", -2.7], ["HEROMOTOCO", "Auto", -1.76],
  ["SBILIFE", "Financials", -2.72], ["CANBK", "Banks", -2.56],
  ["OIL", "Energy", -2.03], ["TCS", "IT", -0.32],
  ["ULTRACEMCO", "Cement", -1.62], ["DLF", "Realty", -1.68],
  ["LT", "Infra", -1.58], ["UPL", "Chemicals", -2.63],
  ["RELIANCE", "Energy", -1.38], ["TATASTEEL", "Metals", -1.18],
];

// Deterministic illustrative session. This is deliberately separate from provider data.
export const DEMO_FLOW: FlowStock[] = SEEDS.map(([symbol, sector, change], i) => ({
  symbol, sector, change,
  path: Array.from({ length: 26 }, (_, j) => j === 0 ? 0 : j === 25 ? change : change * j / 25 + Math.sin(j * 0.85 + i) * Math.sin(j / 25 * Math.PI) * (0.3 + i % 4 * 0.2)),
  profile: Array.from({ length: 14 }, (_, j) => Math.round(8 + 78 * Math.exp(-((j - (4 + i % 6)) ** 2) / 12) + Math.abs(Math.sin(j * 1.7 + i)) * 15)),
  turnoverCr: 90 + (i * 137 % 1100),
  flowChecks: 2 + i % 3,
  blockQuality: 48 + (i * 13 % 50),
}));