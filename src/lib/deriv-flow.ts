import { useEffect, useRef, useState } from "react";
import type { Bar } from "./market";
import { mergeTick } from "./deriv";

export const FLOW_GROUPS = ["Forex", "Metals", "Indices", "Crypto", "Synthetics"] as const;
export type FlowGroup = (typeof FLOW_GROUPS)[number];
export type FlowInstrument = { symbol: string; name: string; group: FlowGroup; open: boolean; bars: Bar[]; last: number; epoch: number };
export type ProfileBin = { up: number; down: number };

const DERIV_URL = "wss://api.derivws.com/trading/v1/options/ws/public";
export const FLOW_WINDOW = 120;
const MAX_IN_FLIGHT = 8;

export function groupOf(market: string, submarket: string): FlowGroup {
  if (market === "forex") return "Forex";
  if (market === "commodities" || submarket === "metals") return "Metals";
  if (market === "indices") return "Indices";
  if (market === "cryptocurrency") return "Crypto";
  return "Synthetics";
}

/** Percentage move from the first candle of the window to the latest price. */
export function changePct(bars: Bar[], last: number): number {
  const base = bars[0]?.o;
  if (!base || !Number.isFinite(last) || last <= 0) return 0;
  return ((last - base) / base) * 100;
}

/** Where price spent its time: bin 0 is the highest price level. Rising candles count as up, falling as down. */
export function activityProfile(bars: Bar[], bins = 12): ProfileBin[] {
  const out: ProfileBin[] = Array.from({ length: bins }, () => ({ up: 0, down: 0 }));
  if (!bars.length) return out;
  const hi = Math.max(...bars.map((b) => b.h));
  const lo = Math.min(...bars.map((b) => b.l));
  const span = hi - lo;
  const index = (price: number) => (span <= 0 ? 0 : Math.min(bins - 1, Math.max(0, Math.floor(((hi - price) / span) * bins))));
  for (const b of bars) {
    const from = index(b.h);
    const to = index(b.l);
    for (let i = from; i <= to; i++) {
      const bin = out[i];
      if (!bin) continue;
      if (b.c >= b.o) bin.up += 1;
      else bin.down += 1;
    }
  }
  return out;
}

export function priceBin(bars: Bar[], price: number, bins = 12): number {
  if (!bars.length) return 0;
  const hi = Math.max(...bars.map((b) => b.h));
  const lo = Math.min(...bars.map((b) => b.l));
  if (hi - lo <= 0) return 0;
  return Math.min(bins - 1, Math.max(0, Math.floor(((hi - price) / (hi - lo)) * bins)));
}

/** Rising instruments first (strongest on top), falling instruments after (weakest last). */
export function rankFlow<T extends { bars: Bar[]; last: number }>(list: T[]): { bullish: T[]; bearish: T[] } {
  const scored = list.filter((i) => i.bars.length > 1).map((i) => ({ i, c: changePct(i.bars, i.last) })).sort((a, b) => b.c - a.c);
  return { bullish: scored.filter((s) => s.c >= 0).map((s) => s.i), bearish: scored.filter((s) => s.c < 0).map((s) => s.i) };
}

type Raw = Record<string, unknown>;
const rec = (v: unknown): Raw => (v && typeof v === "object" ? (v as Raw) : {});

export function useDerivFlow(running: boolean) {
  const [instruments, setInstruments] = useState<FlowInstrument[]>([]);
  const [status, setStatus] = useState("Connecting to Deriv");
  const store = useRef(new Map<string, FlowInstrument>());

  useEffect(() => {
    if (!running) { setStatus("Updates paused"); return; }
    let disposed = false;
    let ws: WebSocket | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let attempts = 0;
    let dirty = false;
    let nextId = 1;
    let queue: Raw[] = [];
    const flying = new Map<number, Raw>();
    const symbolOf = new Map<number, string>();

    const pump = () => {
      while (ws?.readyState === WebSocket.OPEN && flying.size < MAX_IN_FLIGHT && queue.length) {
        const payload = queue.shift();
        if (!payload) break;
        const id = nextId++;
        flying.set(id, payload);
        const symbol = payload["ticks_history"] ?? payload["ticks"];
        if (typeof symbol === "string") symbolOf.set(id, symbol);
        ws.send(JSON.stringify({ ...payload, req_id: id }));
      }
    };
    const publish = setInterval(() => {
      if (!dirty) return;
      dirty = false;
      setInstruments([...store.current.values()]);
    }, 500);
    const heartbeat = setInterval(() => { if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ ping: 1 })); }, 30_000);

    const connect = () => {
      if (disposed) return;
      setStatus("Connecting to Deriv");
      queue = [{ active_symbols: "brief" }];
      flying.clear();
      const socket = new WebSocket(DERIV_URL);
      ws = socket;
      socket.onopen = () => { attempts = 0; pump(); };
      socket.onmessage = (event) => {
        let data: Raw;
        try { data = rec(JSON.parse(String(event.data))); } catch { return; }
        const id = Number(data["req_id"]);
        const sent = flying.get(id);
        if (sent) flying.delete(id);
        const error = rec(data["error"]);
        if (error["code"]) {
          if (error["code"] === "RateLimit" && sent) { queue.push(sent); setTimeout(pump, 700); return; }
          pump();
          return;
        }
        if (Array.isArray(data["active_symbols"])) {
          for (const raw of data["active_symbols"]) {
            const v = rec(raw);
            const symbol = String(v["underlying_symbol"] ?? v["symbol"] ?? "");
            if (!symbol) continue;
            const open = Boolean(v["exchange_is_open"]) && !v["is_trading_suspended"];
            const previous = store.current.get(symbol);
            store.current.set(symbol, { symbol, name: String(v["underlying_symbol_name"] ?? v["display_name"] ?? symbol), group: groupOf(String(v["market"] ?? ""), String(v["submarket"] ?? "")), open, bars: previous?.bars ?? [], last: previous?.last ?? 0, epoch: previous?.epoch ?? 0 });
            queue.push({ ticks_history: symbol, end: "latest", count: FLOW_WINDOW, style: "candles", granularity: 60 });
            if (open) queue.push({ ticks: symbol, subscribe: 1 });
          }
          dirty = true;
          setStatus("Loading instruments");
        }
        if (Array.isArray(data["candles"])) {
          const symbol = symbolOf.get(id);
          const item = symbol ? store.current.get(symbol) : undefined;
          if (item) {
            const bars: Bar[] = data["candles"].map((raw: unknown) => { const c = rec(raw); return { t: new Date(Number(c["epoch"]) * 1000).toISOString(), o: Number(c["open"]), h: Number(c["high"]), l: Number(c["low"]), c: Number(c["close"]), v: 0 }; }).filter((b: Bar) => [b.o, b.h, b.l, b.c].every(Number.isFinite));
            const final = bars.at(-1);
            item.bars = bars;
            if (final && !item.last) { item.last = final.c; item.epoch = Date.parse(final.t) / 1000; }
            dirty = true;
          }
        }
        const tick = rec(data["tick"]);
        if (tick["quote"] !== undefined) {
          const symbol = String(tick["symbol"] ?? symbolOf.get(id) ?? "");
          const item = store.current.get(symbol);
          const price = Number(tick["quote"]);
          const epoch = Number(tick["epoch"]);
          if (item && Number.isFinite(price) && price > 0 && Number.isFinite(epoch)) {
            item.last = price;
            item.epoch = epoch;
            if (item.bars.length) item.bars = mergeTick(item.bars, price, epoch, 60).slice(-FLOW_WINDOW);
            dirty = true;
            setStatus("Deriv live");
          }
        }
        pump();
      };
      socket.onerror = () => setStatus("Deriv connection interrupted");
      socket.onclose = () => {
        if (disposed) return;
        setStatus("Reconnecting to Deriv");
        retry = setTimeout(connect, Math.min(30_000, 1000 * 2 ** Math.min(attempts++, 5)));
      };
    };
    connect();
    return () => { disposed = true; clearInterval(publish); clearInterval(heartbeat); if (retry) clearTimeout(retry); ws?.close(); };
  }, [running]);

  return { instruments, status };
}
