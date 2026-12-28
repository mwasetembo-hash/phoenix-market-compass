import { createServerFn } from "@tanstack/react-start";
import { GatewayError, PaymentRequiredError, RateLimitError, streamResponse } from "@lovable.dev/ai-gateway";
import { z } from "zod";

const num = z.number().finite();
const insightInput = z.object({
  name: z.string().min(1).max(60).transform((v) => v.replace(/[^\w .,/()&%+\-]/g, " ")),
  symbol: z.string().regex(/^[A-Za-z0-9_^.:/\-]{1,24}$/),
  group: z.enum(["Forex", "Metals", "Indices", "Crypto", "Synthetics", "Commodities", "Stocks"]),
  open: z.boolean().nullable(),
  candle: z.enum(["1min", "15min", "1day"]).default("1min"),
  bars: z.number().int().min(2).max(400).default(120),
  label: z.enum(["Strong buy", "Buy", "Neutral", "Sell", "Strong sell"]),
  trend: z.enum(["Bullish", "Bearish", "Neutral"]),
  price: num.positive(), movePct: num, score: num, buyers: num, rsi: num, macdHist: num, stochastic: num, bollinger: num, atrPct: num, momentumPct: num,
});

const INSTRUCTIONS = "You write short market notes inside a research terminal. Using only the numbers provided, write at most 3 short plain-English sentences (60 words maximum): what the price just did, whether buyers or sellers are in control according to the indicators, and one thing to watch next. Do not tell the reader to buy or sell, do not promise outcomes, and do not use markdown, lists or headings.";

export const summarizeInstrument = createServerFn({ method: "POST" })
  .inputValidator((d) => insightInput.parse(d))
  .handler(async ({ data }) => {
    const facts = [
      `Instrument: ${data.name} (${data.symbol}), ${data.group}${data.open === null ? "" : `, market ${data.open ? "open" : "closed"}`}`,
      `Latest price: ${data.price}`,
      `Move over ${data.candle === "1min" ? "the last 2 hours" : `the last ${data.bars} ${data.candle === "1day" ? "daily" : "15-minute"} candles`}: ${data.movePct.toFixed(2)}%`,
      `Move over the last 10 ${data.candle === "1min" ? "minutes" : data.candle === "1day" ? "days" : "15-minute candles"}: ${data.momentumPct.toFixed(2)}%`,
      `Signal: ${data.label} (trend score ${data.score.toFixed(0)} on a -100 to 100 scale, trend ${data.trend})`,
      `Buyer share of price movement: ${data.buyers.toFixed(0)}% (sellers ${(100 - data.buyers).toFixed(0)}%), estimated from candles because no traded volume is available`,
      `RSI 14: ${data.rsi.toFixed(1)}`,
      `MACD histogram: ${data.macdHist.toPrecision(3)}`,
      `Stochastic 14: ${data.stochastic.toFixed(0)}`,
      `Bollinger band position: ${data.bollinger.toFixed(0)} (0 lower band, 100 upper band)`,
      `ATR as a share of price: ${data.atrPct.toFixed(3)}%`,
    ].join("\n");
    try {
      const stream = await streamResponse({ model: "openai/gpt-6-astra", reasoning: { effort: "low" }, instructions: INSTRUCTIONS, input: facts });
      let text = "";
      let completed = false;
      for await (const event of stream) {
        if (event.type === "response.output_text.delta") text += event.delta;
        if (event.type === "response.completed") completed = true;
      }
      text = text.trim();
      if (!completed || !text) return { ok: false as const, error: "The AI summary did not finish. Try again." };
      return { ok: true as const, text, at: new Date().toISOString() };
    } catch (error) {
      if (!(error instanceof GatewayError)) throw error;
      console.error("AI summary failed", error.code, error.httpStatus, error.ids);
      if (error instanceof PaymentRequiredError) return { ok: false as const, error: "AI summaries are paused because the workspace has no AI credits left. Add credits, then try again." };
      if (error instanceof RateLimitError) return { ok: false as const, error: "The AI is busy right now. Try again in a moment." };
      return { ok: false as const, error: "The AI summary is unavailable right now. Try again shortly." };
    }
  });
