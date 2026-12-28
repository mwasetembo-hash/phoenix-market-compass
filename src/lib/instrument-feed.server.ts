import { INSTRUMENTS } from "./instruments";
import type { Bar } from "./market";
import { candlePlan, needsLicensedFeed, quotePlan, type CandleProvider, type ProviderStep, type QuoteProvider } from "./provider-symbols";
import { alphaVantageDaily, candleRows, connectedJson, env, getJson, krakenCandles, num, record } from "./market.server";

type Quote = { price: number; changePct: number | null; source: string };
export type InstrumentFeed =
  | { ok: true; bars: Bar[]; source: string; candle: "15min" | "1day" }
  | { ok: false; error: string; quote: Quote | null };

// "skip" means no key is saved for that provider, "fail" means it answered without usable candles.
type Attempt = { bars: Bar[]; candle: "15min" | "1day" } | "skip" | "fail";
const WINDOW = 160;

async function twelve(step: ProviderStep<CandleProvider>): Promise<Attempt> {
  const q = new URLSearchParams({ symbol: step.symbol, interval: "15min", outputsize: String(WINDOW), timezone: "UTC", order: "ASC" });
  if (step.exchange) q.set("exchange", step.exchange);
  const direct = [env("TWELVEDATA_API_KEY"), env("TWELVEDATA_API_KEY_2")].filter(Boolean);
  if (!env("UDC_TWELVE_DATA_API_KEY") && !direct.length) return "skip";
  const calls = [
    ...(env("UDC_TWELVE_DATA_API_KEY") ? [() => connectedJson("udc_twelve_data", "UDC_TWELVE_DATA_API_KEY", `/time_series?${q}`)] : []),
    ...direct.map((key) => () => getJson(`https://api.twelvedata.com/time_series?${q}`, { Authorization: `apikey ${key}` })),
  ];
  for (const call of calls) {
    try {
      const bars = candleRows(record(await call())["values"]);
      if (bars.length) return { bars, candle: "15min" };
    } catch { /* try the next key */ }
  }
  return "fail";
}

async function fmp(step: ProviderStep<CandleProvider>): Promise<Attempt> {
  const key = env("FMP_API_KEY");
  if (!env("UDC_FINANCIAL_MODELING_PREP_API_KEY") && !key) return "skip";
  const symbol = encodeURIComponent(step.symbol);
  // Intraday first; many plans only include daily history for indices and commodities.
  const frames = [["15min", `/stable/historical-chart/15min?symbol=${symbol}`], ["1day", `/stable/historical-price-eod/full?symbol=${symbol}`]] as const;
  for (const [candle, path] of frames) {
    const calls = [
      ...(env("UDC_FINANCIAL_MODELING_PREP_API_KEY") ? [() => connectedJson("udc_financial_modeling_prep", "UDC_FINANCIAL_MODELING_PREP_API_KEY", path)] : []),
      ...(key ? [() => getJson(`https://financialmodelingprep.com${path}&apikey=${encodeURIComponent(key)}`)] : []),
    ];
    for (const call of calls) {
      try {
        const bars = candleRows(await call());
        if (bars.length) return { bars, candle };
      } catch { /* try the next key or timeframe */ }
    }
  }
  return "fail";
}

async function candles(step: ProviderStep<CandleProvider>): Promise<Attempt> {
  if (step.provider === "Kraken") {
    const r = await krakenCandles(step.symbol, "15min");
    return r.ok ? { bars: r.bars, candle: "15min" } : "fail";
  }
  if (step.provider === "Twelve Data") return twelve(step);
  if (step.provider === "Financial Modeling Prep") return fmp(step);
  if (!env("ALPHA_VANTAGE_API_KEY") && !env("ALPHA_VANTAGE_API_KEY_2")) return "skip";
  const r = await alphaVantageDaily(step.symbol);
  return r.ok ? { bars: r.bars.slice(-WINDOW), candle: "1day" } : "fail";
}

async function quote(step: ProviderStep<QuoteProvider>): Promise<Quote | null> {
  const s = encodeURIComponent(step.symbol);
  try {
    if (step.provider === "Financial Modeling Prep") {
      const key = env("FMP_API_KEY");
      if (!key) return null;
      const raw = await getJson(`https://financialmodelingprep.com/stable/quote?symbol=${s}&apikey=${encodeURIComponent(key)}`);
      const x = record(Array.isArray(raw) ? raw[0] : raw);
      const price = num(x["price"]);
      const change = num(x["changePercentage"] ?? x["changesPercentage"]);
      return price > 0 ? { price, changePct: Number.isFinite(change) ? change : null, source: step.provider } : null;
    }
    if (step.provider === "Finnhub") {
      const key = env("FINNHUB_API_KEY");
      if (!key) return null;
      const x = record(await getJson(`https://finnhub.io/api/v1/quote?symbol=${s}`, { "X-Finnhub-Token": key }));
      const price = num(x["c"]);
      const change = num(x["dp"]);
      return price > 0 ? { price, changePct: Number.isFinite(change) ? change : null, source: step.provider } : null;
    }
    const key = env("EODHD_API_KEY");
    if (!key) return null;
    const x = record(await getJson(`https://eodhd.com/api/real-time/${s}?fmt=json&api_token=${encodeURIComponent(key)}`));
    const price = num(x["close"]);
    const change = num(x["change_p"]);
    return price > 0 ? { price, changePct: Number.isFinite(change) ? change : null, source: step.provider } : null;
  } catch { return null; }
}

const list = (names: string[]) => [...new Set(names)].join(", ");

export async function fetchInstrumentFeed(symbol: string): Promise<InstrumentFeed> {
  const instrument = INSTRUMENTS.find((i) => i.symbol === symbol);
  if (!instrument) return { ok: false, error: "This instrument is not in the catalogue.", quote: null };
  if (needsLicensedFeed(instrument)) return { ok: false, error: `${instrument.name} is a rupee-priced MCX contract. None of the supported data providers publish MCX prices, so it needs a licensed MCX feed.`, quote: null };
  const skipped: string[] = [];
  const failed: string[] = [];
  for (const step of candlePlan(instrument)) {
    const attempt = await candles(step);
    if (attempt === "skip") { skipped.push(step.provider); continue; }
    if (attempt === "fail") { failed.push(step.provider); continue; }
    const bars = attempt.bars.filter((b) => b.c > 0);
    if (bars.length) return { ok: true, bars, candle: attempt.candle, source: `${step.provider} · ${attempt.candle === "1day" ? "daily" : "15-minute"} candles${step.provider === "Kraken" ? "" : " · plan delay may apply"}` };
    failed.push(step.provider);
  }
  let found: Quote | null = null;
  for (const step of quotePlan(instrument)) { found = await quote(step); if (found) break; }
  const parts: string[] = [];
  if (failed.length) parts.push(`${list(failed)} returned no price history for ${instrument.name}; the plan on that key may not cover it.`);
  if (skipped.length) parts.push(`No key is saved yet for ${list(skipped)}.`);
  if (!parts.length) parts.push(`None of the supported providers offer price history for ${instrument.name}.`);
  return { ok: false, error: parts.join(" "), quote: found };
}
