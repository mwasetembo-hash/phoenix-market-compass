import { createServerFn } from "@tanstack/react-start";
import { COT_CONTRACTS, parsePositioning, type Positioning } from "./positioning";

type Result = { ok: true; rows: Positioning[] } | { ok: false; error: string };

/** Latest weekly positions of banks, funds and small traders in currency futures, from the public CFTC report. Takes no input. */
export const getPositioning = createServerFn({ method: "GET" }).handler(async (): Promise<Result> => {
  const codes = Object.keys(COT_CONTRACTS).map((c) => `'${c}'`).join(",");
  const url = `https://publicreporting.cftc.gov/resource/gpe5-46if.json?$limit=45&$order=${encodeURIComponent("report_date_as_yyyy_mm_dd DESC")}&$where=${encodeURIComponent(`cftc_contract_market_code in(${codes})`)}`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(12_000), headers: { accept: "application/json" } });
    if (!res.ok) { console.error("CFTC report", res.status); return { ok: false, error: "The weekly positions report could not be loaded right now." }; }
    const rows = parsePositioning(await res.json());
    return rows.length ? { ok: true, rows } : { ok: false, error: "The weekly positions report returned no currencies." };
  } catch (error) {
    console.error("CFTC report", error);
    return { ok: false, error: "The weekly positions report could not be reached." };
  }
});
