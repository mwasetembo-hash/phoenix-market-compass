import type { Instrument } from "./instruments";

export type CandleProvider = "Kraken" | "Twelve Data" | "Financial Modeling Prep" | "Alpha Vantage";
export type QuoteProvider = "Financial Modeling Prep" | "Finnhub" | "EODHD";
export type ProviderStep<P> = { provider: P; symbol: string; exchange?: string };

const FMP_INDEX: Record<string, string> = { US30: "^DJI", NAS100: "^NDX", SPX500: "^GSPC", GER40: "^GDAXI", UK100: "^FTSE", FRA40: "^FCHI", JPN225: "^N225", HK50: "^HSI", AUS200: "^AXJO", SENSEX: "^BSESN", NIFTY50: "^NSEI", BANKNIFTY: "^NSEBANK", "INDIA VIX": "^INDIAVIX" };
const FMP_COMMODITY: Record<string, string> = { "XAU/USD": "GCUSD", "XAG/USD": "SIUSD", "XPT/USD": "PLUSD", "XPD/USD": "PAUSD", USOIL: "CLUSD", UKOIL: "BZUSD", NATGAS: "NGUSD", WHEAT: "KEUSX", CORN: "ZCUSX", COFFEE: "KCUSX", SUGAR: "SBUSX" };

/** Rupee-priced MCX contracts: none of the supported providers publish them. */
export const needsLicensedFeed = (i: Instrument) => i.exchange === "MCX" || i.exchange === "INR";

function fmpSymbol(i: Instrument): string | null {
  if (i.category === "Indices") return FMP_INDEX[i.symbol] ?? null;
  if (i.category === "Commodities" || i.category === "Metals") return FMP_COMMODITY[i.symbol] ?? null;
  if (i.category === "Stocks") return i.exchange === "NSE" ? `${i.symbol}.NS` : i.symbol;
  return i.symbol.replace("/", "");
}

/** Which providers can return candles for an instrument, in the order they are tried, with the symbol each one expects. */
export function candlePlan(i: Instrument): ProviderStep<CandleProvider>[] {
  if (needsLicensedFeed(i)) return [];
  const fmp = fmpSymbol(i);
  const viaFmp: ProviderStep<CandleProvider>[] = fmp ? [{ provider: "Financial Modeling Prep", symbol: fmp }] : [];
  if (i.category === "Crypto") return [{ provider: "Kraken", symbol: i.symbol }, { provider: "Twelve Data", symbol: i.symbol }, ...viaFmp];
  if (i.category === "Forex") return [{ provider: "Twelve Data", symbol: i.symbol }, ...viaFmp, { provider: "Alpha Vantage", symbol: i.symbol }];
  if (i.category === "Metals") return [{ provider: "Twelve Data", symbol: i.symbol }, ...viaFmp];
  if (i.category === "Stocks") return i.exchange === "NSE"
    ? [{ provider: "Twelve Data", symbol: i.symbol, exchange: "NSE" }, ...viaFmp, { provider: "Alpha Vantage", symbol: `${i.symbol}.BSE` }]
    : [{ provider: "Twelve Data", symbol: i.symbol }, ...viaFmp, { provider: "Alpha Vantage", symbol: i.symbol }];
  return viaFmp;
}

/** Providers that can at least return a latest price when no candles are available. */
export function quotePlan(i: Instrument): ProviderStep<QuoteProvider>[] {
  if (needsLicensedFeed(i)) return [];
  const fmp = fmpSymbol(i);
  const steps: ProviderStep<QuoteProvider>[] = fmp ? [{ provider: "Financial Modeling Prep", symbol: fmp }] : [];
  if (i.category !== "Stocks") return steps;
  if (i.exchange !== "NSE") steps.push({ provider: "Finnhub", symbol: i.symbol });
  steps.push({ provider: "EODHD", symbol: `${i.symbol}.${i.exchange === "NSE" ? "NSE" : "US"}` });
  return steps;
}
