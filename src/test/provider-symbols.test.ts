import { describe, expect, it } from "vitest";
import { INSTRUMENTS, type Instrument } from "@/lib/instruments";
import { candlePlan, quotePlan } from "@/lib/provider-symbols";

const find = (symbol: string): Instrument => {
  const i = INSTRUMENTS.find((x) => x.symbol === symbol);
  if (!i) throw new Error(`${symbol} missing from catalogue`);
  return i;
};

describe("provider routing", () => {
  it("reads crypto from the public Kraken feed first, which needs no key", () => {
    expect(candlePlan(find("SOL/USD"))[0]).toEqual({ provider: "Kraken", symbol: "SOL/USD" });
  });
  it("asks each provider for an NSE stock in that provider's own format", () => {
    expect(candlePlan(find("VOLTAS"))).toEqual([
      { provider: "Twelve Data", symbol: "VOLTAS", exchange: "NSE" },
      { provider: "Financial Modeling Prep", symbol: "VOLTAS.NS" },
      { provider: "Alpha Vantage", symbol: "VOLTAS.BSE" },
    ]);
    expect(quotePlan(find("VOLTAS")).map((s) => s.symbol)).toEqual(["VOLTAS.NS", "VOLTAS.NSE"]);
  });
  it("maps indices and commodities to provider tickers", () => {
    expect(candlePlan(find("NIFTY50"))).toEqual([{ provider: "Financial Modeling Prep", symbol: "^NSEI" }]);
    expect(candlePlan(find("USOIL"))).toEqual([{ provider: "Financial Modeling Prep", symbol: "CLUSD" }]);
  });
  it("offers no provider for rupee MCX contracts", () => {
    expect(candlePlan(find("GOLD"))).toEqual([]);
    expect(quotePlan(find("CRUDE OIL"))).toEqual([]);
  });
  it("gives every other catalogue instrument at least one provider", () => {
    const uncovered = INSTRUMENTS.filter((i) => i.exchange !== "MCX" && i.exchange !== "INR" && candlePlan(i).length === 0).map((i) => i.symbol);
    expect(uncovered).toEqual(["FINNIFTY", "MIDCAP 100"]);
  });
});
