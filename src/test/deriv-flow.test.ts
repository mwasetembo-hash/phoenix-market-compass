import { describe, it, expect } from "vitest";
import { activityProfile, changePct, groupOf, rankFlow } from "@/lib/deriv-flow";
import type { Bar } from "@/lib/market";

const bar = (o: number, c: number): Bar => ({ t: "", o, h: Math.max(o, c), l: Math.min(o, c), c, v: 0 });

describe("live money flow", () => {
  it("measures the move from the window open to the latest price", () => {
    expect(changePct([bar(100, 101), bar(101, 102)], 105)).toBeCloseTo(5);
    expect(changePct([], 105)).toBe(0);
  });
  it("puts rising instruments on top and falling ones below, strongest first", () => {
    const up = { id: "up", bars: [bar(100, 101), bar(101, 102)], last: 102 };
    const top = { id: "top", bars: [bar(100, 104), bar(104, 108)], last: 108 };
    const down = { id: "down", bars: [bar(100, 99), bar(99, 97)], last: 97 };
    const empty = { id: "empty", bars: [], last: 0 };
    const ranked = rankFlow([down, up, empty, top]);
    expect(ranked.bullish.map((i) => i.id)).toEqual(["top", "up"]);
    expect(ranked.bearish.map((i) => i.id)).toEqual(["down"]);
  });
  it("counts rising and falling candles at each price level", () => {
    const profile = activityProfile([bar(100, 110), bar(110, 106)], 2);
    expect(profile).toEqual([{ up: 1, down: 1 }, { up: 1, down: 0 }]);
  });
  it("files metals, indices and crypto under their own market", () => {
    expect(groupOf("commodities", "metals")).toBe("Metals");
    expect(groupOf("forex", "major_pairs")).toBe("Forex");
    expect(groupOf("indices", "europe_OTC")).toBe("Indices");
    expect(groupOf("cryptocurrency", "non_stable_coin")).toBe("Crypto");
    expect(groupOf("synthetic_index", "random_index")).toBe("Synthetics");
  });
});
