import { describe, it, expect } from "vitest";
import { buyerShare, groupFlows, moneyStory, signalLabel, stochastic, type Signal } from "@/lib/signals";
import type { Bar } from "@/lib/market";

const bar = (o: number, c: number): Bar => ({ t: "", o, h: Math.max(o, c), l: Math.min(o, c), c, v: 0 });
const signal = (buyers: number, movePct: number): Signal => ({ label: "Neutral", score: 0, trend: "Neutral", buyers, movePct, rsi: 50, macdHist: 0, macdCross: "none", stochastic: 50, bollinger: 50, atrPct: 0, momentumPct: 0, breakout: "none", reasons: [] });

describe("live signals", () => {
  it("counts buyers as the share of movement from rising candles", () => {
    expect(buyerShare([bar(100, 103), bar(103, 102)])).toBeCloseTo(75);
    expect(buyerShare([bar(100, 101), bar(101, 102)])).toBe(100);
    expect(buyerShare([])).toBe(50);
  });
  it("names the signal from the trend score", () => {
    expect([80, 30, 0, -30, -80].map(signalLabel)).toEqual(["Strong buy", "Buy", "Neutral", "Sell", "Strong sell"]);
  });
  it("places the latest close inside the recent range", () => {
    expect(stochastic([bar(100, 110), bar(110, 105)])).toBeCloseTo(50);
  });
  it("says which market money moves into and out of", () => {
    const flows = groupFlows([{ group: "Forex", signal: signal(30, -1) }, { group: "Crypto", signal: signal(70, 2) }, { group: "Crypto", signal: signal(60, -1) }]);
    expect(flows.map((f) => f.group)).toEqual(["Crypto", "Forex"]);
    expect(flows[0]).toMatchObject({ count: 2, rising: 1, falling: 1, buyers: 65 });
    expect(moneyStory(flows)).toBe("Money is moving into Crypto (buyers 65%, 1 of 2 rising) and out of Forex (sellers 70%, 1 of 1 falling).");
    expect(moneyStory([])).toContain("Waiting");
  });
});
