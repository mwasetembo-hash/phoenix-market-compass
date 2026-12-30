/** Currency futures in the weekly CFTC "Traders in Financial Futures" report, by contract code. */
export const COT_CONTRACTS: Record<string, { code: string; name: string }> = {
  "099741": { code: "EUR", name: "Euro" },
  "096742": { code: "GBP", name: "British pound" },
  "097741": { code: "JPY", name: "Japanese yen" },
  "232741": { code: "AUD", name: "Australian dollar" },
  "090741": { code: "CAD", name: "Canadian dollar" },
  "092741": { code: "CHF", name: "Swiss franc" },
  "112741": { code: "NZD", name: "New Zealand dollar" },
  "095741": { code: "MXN", name: "Mexican peso" },
  "133741": { code: "BTC", name: "Bitcoin" },
};

export type TraderGroup = { name: string; long: number; short: number; longPct: number };
export type Positioning = { code: string; name: string; date: string; groups: TraderGroup[] };

const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };
const group = (name: string, long: number, short: number): TraderGroup => ({ name, long, short, longPct: long + short > 0 ? (long / (long + short)) * 100 : 50 });

/** Keeps the newest report per currency. Rows must arrive newest first. */
export function parsePositioning(rows: unknown): Positioning[] {
  if (!Array.isArray(rows)) return [];
  const out = new Map<string, Positioning>();
  for (const raw of rows) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const contract = COT_CONTRACTS[String(r["cftc_contract_market_code"] ?? "").trim()];
    const date = String(r["report_date_as_yyyy_mm_dd"] ?? "").slice(0, 10);
    if (!contract || !/^\d{4}-\d{2}-\d{2}$/.test(date) || out.has(contract.code)) continue;
    out.set(contract.code, { ...contract, date, groups: [
      group("Banks and dealers", num(r["dealer_positions_long_all"]), num(r["dealer_positions_short_all"])),
      group("Asset managers", num(r["asset_mgr_positions_long"]), num(r["asset_mgr_positions_short"])),
      group("Hedge funds", num(r["lev_money_positions_long"]), num(r["lev_money_positions_short"])),
      group("Small traders", num(r["nonrept_positions_long_all"]), num(r["nonrept_positions_short_all"])),
    ] });
  }
  return Object.values(COT_CONTRACTS).flatMap((c) => { const p = out.get(c.code); return p ? [p] : []; });
}
