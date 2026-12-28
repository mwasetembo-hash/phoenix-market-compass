import { ClientOnly, Link } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Activity, Pause, Play, RefreshCw, Sun, Moon, ArrowUpRight } from "lucide-react";
import { getMarketQuotes } from "@/lib/market.functions";
import { DEMO_FLOW, sectorFlows, changeHistogram, flowSpan, liveFlowStocks, profileBars, type FlowStock } from "@/lib/money-flow";
import { useDerivFlow } from "@/lib/deriv-flow";
import { InstrumentPicker, PickedDetail } from "./signal-desk";

const Zoom = lazy(() => import("./flow-zoom"));
const pct = (n: number) => `${n >= 0 ? "+" : ""}${n.toFixed(2)}%`;
const price = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: n < 10 ? 5 : n < 1000 ? 3 : 2 });
const short = (name: string, max: number) => (name.length > max ? `${name.slice(0, max - 1)}…` : name);
const keyOf = (s: FlowStock) => s.id ?? s.symbol;
const clamp = (v: number) => Math.max(-1.1, Math.min(1.1, v));
const SAMPLE_BUBBLES = [["LAURUSLABS", "Laurus Labs", 1.45], ["HDFCBANK", "HDFC Bank", -0.88], ["YESBANK", "Yes Bank", 6.44], ["RELIANCE", "RELIANCE", -0.57], ["BHARTIARTL", "Bharti Airtel", -2.65], ["DRREDDY", "DRREDDY", -0.89], ["MCX", "MCX", -1.38], ["BEL", "BEL", -2.96], ["BOSCHLTD", "Bosch", -10.7], ["ITC", "Itc", -2.63], ["AXISBANK", "Axis Bank", -0.53], ["MARUTI", "MARUTI", -1.8]] as const;

function ZoomSurface({ children }: { children: React.ReactNode }) {
  return <ClientOnly fallback={children}><Suspense fallback={children}><Zoom>{children}</Zoom></Suspense></ClientOnly>;
}

export function ReferenceDesk({ layout, mode, onChange }: { layout: string; mode: string; onChange: (p: { layout?: string; mode?: string }) => void }) {
  const [motion, setMotion] = useState(false);
  const [updates, setUpdates] = useState(false);
  const [selected, setSelected] = useState<FlowStock | null>(null);
  const [pick, setPick] = useState("");
  const [group, setGroup] = useState("All");
  const { instruments, status } = useDerivFlow(true);
  useEffect(() => { setMotion(!window.matchMedia("(prefers-reduced-motion: reduce)").matches); }, []);
  const quotesOn = mode === "live";
  const quote = useQuery({ queryKey: ["reference-quotes"], queryFn: () => getMarketQuotes({ data: { symbols: ["HDFCBANK", "RELIANCE", "BHARTIARTL", "TCS", "INFY", "AAPL", "MSFT", "NVDA", "EUR/USD", "XAU/USD", "BTC/USD", "ETH/USD"] } }), enabled: quotesOn, staleTime: 60000, refetchInterval: updates && quotesOn ? 60000 : false, retry: false });

  const liveStocks = useMemo(() => liveFlowStocks(instruments), [instruments]);
  // The sample session only fills the pictures until the first live prices arrive.
  const live = liveStocks.length > 0;
  const all = live ? liveStocks : DEMO_FLOW;
  const groups = useMemo(() => [...new Set(liveStocks.map((s) => s.sector))], [liveStocks]);
  const stocks = live && group !== "All" ? all.filter((s) => s.sector === group) : all;
  const rising = stocks.filter((s) => s.change > 0).sort((a, b) => b.change - a.change);
  const falling = stocks.filter((s) => s.change <= 0).sort((a, b) => a.change - b.change);
  const sectors = sectorFlows(stocks);
  const span = flowSpan(stocks);
  const histogram = changeHistogram(stocks, span);
  const peak = Math.max(1, ...histogram.map((b) => b.count));
  const buyers = stocks.length ? stocks.reduce((sum, s) => sum + (s.buyers ?? 50), 0) / stocks.length : 50;
  const open = (s: FlowStock) => { if (s.id) setPick(s.id); else setSelected(s); };

  // Dense map: the ten strongest risers and twenty strongest fallers.
  const ups = rising.slice(0, 10);
  const downs = falling.slice(0, 20);
  const mapSpan = flowSpan([...ups, ...downs]);
  // Stream rows: live shows the strongest movers, the sample shows its sectors.
  const streams = live
    ? [...stocks].sort((a, b) => Math.abs(b.change) - Math.abs(a.change)).slice(0, 15).map((s) => ({ key: keyOf(s), name: s.symbol, change: s.change, buyers: s.buyers ?? 50, stock: s as FlowStock | null }))
    : sectors.map((s) => ({ key: s.name, name: s.name, change: s.change, buyers: s.incoming + s.outgoing > 0 ? (s.incoming / (s.incoming + s.outgoing)) * 100 : 50, stock: null }));
  const bubbleTop = Math.max(0.0001, ...rising.slice(0, 6).map((s) => s.change), ...falling.slice(0, 6).map((s) => -s.change));
  const size = (change: number) => 96 + Math.round((Math.abs(change) / bubbleTop) * 54);

  const tile = (s: FlowStock, n: number, up: boolean) => {
    const y = up ? 125 + n * 4 : 320 + n * 24;
    const tileX = 700 + (n % 5) * 145;
    const tileY = up ? 70 + Math.floor(n / 5) * 140 : 410 + Math.floor(n / 5) * 110;
    const height = up ? 133 : 103;
    const path = `M${s.path.map((v, j) => `${35 + j * 20},${240 - clamp(v / mapSpan) * 170}`).join(" L")} L590 ${y} C640 ${y} 640 ${tileY + 50} ${tileX} ${tileY + 50}`;
    return <g key={keyOf(s)} className={up ? "ref-green" : "ref-red"}>
      <path d={path} className="ref-stock-path" /><path d={path} className="ref-stream-dots" style={{ animationDelay: `-${n * 0.4}s` }} />
      <line x1="590" x2="605" y1={y} y2={y} stroke="currentColor" strokeWidth="2" />
      <g role="button" tabIndex={0} aria-label={`Inspect ${s.symbol} ${live ? "live" : "reference"} profile`} onClick={() => open(s)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(s); } }}>
        <rect x={tileX} y={tileY} width="138" height={height} rx="4" className={up ? "ref-positive-tile" : "ref-negative-tile"} />
        <text x={tileX + 7} y={tileY + 15} className="ref-ticker">{short(s.symbol, 21)}</text>
        <text x={tileX + 7} y={tileY + 31} fill="currentColor">{pct(s.change)}</text>
        {s.last !== undefined && <text x={tileX + 131} y={tileY + 31} textAnchor="end" className="ref-price">{price(s.last)}</text>}
        {s.profile.slice(0, 12).map((_, j) => { const bar = profileBars(s, j); return <g key={j}><rect x={tileX + 7} y={tileY + 40 + j * 4.4} width={bar.buy * 0.9} height="3.7" className="ref-buy" /><rect x={tileX + 7 + bar.buy * 0.9} y={tileY + 40 + j * 4.4} width={bar.sell * 0.9} height="3.7" className="ref-sell" /></g>; })}
        <path d={`M${s.path.map((v, j) => `${tileX + 7 + j * 4.7},${tileY + 66 - clamp(v / mapSpan) * 22}`).join(" L")}`} className="ref-profile-line" />
      </g>
    </g>;
  };

  return <div className={`reference-desk ${layout === "light" ? "reference-light" : ""} ${motion ? "ref-motion" : ""}`}>
    <div className="reference-title"><div><span className="eyebrow">PHOENIX / PULSE · FLOW TERMINAL</span><h2>Follow the money<span>.</span></h2><p>Price paths, market direction and instrument profiles in one view.</p></div><span className={`pill ${live ? "ref-live-pill" : ""}`}>{live ? `${status.toUpperCase()} · ${all.length} INSTRUMENTS` : `${status.toUpperCase()} · SAMPLE UNTIL PRICES ARRIVE`}</span></div>
    <div className="reference-controls">
      <div>{([["dark", "Intraday flow"], ["light", "Sector streams"], ["bubbles", "Bubble map"]] as const).map(([v, label]) => <button key={v} className={layout === v ? "active" : ""} aria-pressed={layout === v} onClick={() => onChange({ layout: v })}>{label}</button>)}</div>
      <InstrumentPicker instruments={instruments} pick={pick} onChoose={setPick} label="Choose an instrument for the flow map" />
      <button onClick={() => onChange({ layout: layout === "light" ? "dark" : "light" })}>{layout === "light" ? <Moon size={13} /> : <Sun size={13} />} Theme</button>
      <button onClick={() => setMotion((v) => !v)}>{motion ? <Pause size={13} /> : <Play size={13} />} {motion ? "Pause motion" : "Play motion"}</button>
    </div>
    {live && <div className="reference-controls reference-groups"><div role="group" aria-label="Market shown in the flow map">{["All", ...groups].map((g) => <button key={g} className={group === g ? "active" : ""} aria-pressed={group === g} onClick={() => setGroup(g)}>{g === "All" ? "All markets" : g}<small>{g === "All" ? all.length : all.filter((s) => s.sector === g).length}</small></button>)}</div></div>}
    <p className="ref-notice">{live ? "Live Deriv prices over the last 2 hours. Green and red bars show how often price sat at each level on rising and falling candles: an estimate of buyer and seller pressure, since no traded volume is sent. Select any tile, row or bubble for its signals." : "Sample session shown while the live prices connect; it switches to live by itself."}</p>
    {pick && <div className="live-flow flow-inline-detail"><PickedDetail pick={pick} instruments={instruments} onClose={() => setPick("")} /></div>}
    {layout === "light" ? <div className="reference-sector"><ZoomSurface><svg viewBox="0 0 860 820" role="group" aria-label={live ? "Live buyer and seller streams for the strongest movers" : "Sample sector inflow and outflow streams"}>
      <text x="610" y="30" className="ref-green">{live ? `BUYERS ${buyers.toFixed(0)}% · LIVE` : "IN ₹2,408 cr · SAMPLE"}</text>
      <rect x="770" y="55" width="18" height="500" rx="9" className="ref-buy" /><rect x="770" y="605" width="18" height="170" rx="9" className="ref-sell" />
      {streams.map((s, i) => {
        const y = 65 + i * 48;
        const green = Math.max(0, Math.min(8, Math.round((s.buyers / 100) * 8)));
        const stock = s.stock;
        return <g key={s.key} {...(stock ? { role: "button", tabIndex: 0, "aria-label": `Inspect ${s.name} live signals`, onClick: () => open(stock), onKeyDown: (e: React.KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(stock); } } } : {})}>
          <text x="25" y={y} className="ref-sector-name">{short(s.name, 18)}</text><text x="25" y={y + 19} className={s.change >= 0 ? "ref-green" : "ref-red"}>{pct(s.change)}</text>
          <rect x="210" y={y - 9} width={s.buyers * 0.9} height="6" rx="3" className="ref-buy" /><rect x="210" y={y + 3} width={(100 - s.buyers) * 0.9} height="6" rx="3" className="ref-sell" />
          {Array.from({ length: green }, (_, j) => { const end = 60 + (i * 31 + j * 37) % 480; const d = `M325 ${y - 4 + j * 2} C500 ${y} 590 ${end} 765 ${end}`; return <g key={`g${j}`}><path d={d} className="ref-stream ref-green" /><path d={d} className="ref-stream-dots ref-green" style={{ animationDelay: `-${i + j}s` }} /></g>; })}
          {Array.from({ length: 8 - green }, (_, j) => { const end = 610 + (i * 13 + j * 29) % 155; const d = `M325 ${y + 5 + j * 2} C500 ${y + 10} 590 ${end} 765 ${end}`; return <g key={`r${j}`}><path d={d} className="ref-stream ref-red" /><path d={d} className="ref-stream-dots ref-red" style={{ animationDelay: `-${i + j}s` }} /></g>; })}
        </g>;
      })}
      <text x="610" y="805" className="ref-red">{live ? `SELLERS ${(100 - buyers).toFixed(0)}% · LIVE` : "OUT ₹1,148 cr · SAMPLE"}</text>
    </svg></ZoomSurface></div> : layout === "bubbles" ? <div className="reference-bubbles">
      <h3 className="ref-green">↗ Fastest inflows <small>{live ? "strongest 2-hour rises · live" : "reference samples"}</small></h3>
      <div className="bubble-cluster">{live ? rising.slice(0, 6).map((s) => <button key={keyOf(s)} className="market-bubble bubble-green" style={{ width: `${size(s.change)}px`, height: `${size(s.change)}px` }} onClick={() => open(s)}><b>{short(s.symbol, 16)}</b><span className="ref-green">{pct(s.change)}</span></button>) : SAMPLE_BUBBLES.slice(0, 6).map(([s, n, c], i) => <Link key={s} className="market-bubble bubble-green" style={{ width: `${105 + i % 3 * 15}px`, height: `${105 + i % 3 * 15}px` }} to="/charts" search={(p) => ({ ...p, symbol: s, mode: "live" })}><b>{n}</b><span className={c >= 0 ? "ref-green" : "ref-red"}>{pct(c)}</span></Link>)}{live && !rising.length && <p className="ref-notice">Nothing is rising in this market right now.</p>}</div>
      <h3 className="ref-red">↘ Fastest outflows <small>{live ? "strongest 2-hour falls · live" : "reference samples"}</small></h3>
      <div className="bubble-cluster">{live ? falling.slice(0, 6).map((s) => <button key={keyOf(s)} className="market-bubble bubble-red" style={{ width: `${size(s.change)}px`, height: `${size(s.change)}px` }} onClick={() => open(s)}><b>{short(s.symbol, 16)}</b><span className="ref-red">{pct(s.change)}</span></button>) : SAMPLE_BUBBLES.slice(6).map(([s, n, c], i) => <Link key={s} className="market-bubble bubble-red" style={{ width: `${105 + i % 3 * 15}px`, height: `${105 + i % 3 * 15}px` }} to="/charts" search={(p) => ({ ...p, symbol: s, mode: "live" })}><b>{n}</b><span className="ref-red">{pct(c)}</span></Link>)}{live && !falling.length && <p className="ref-notice">Nothing is falling in this market right now.</p>}</div>
    </div> : <div className="dense-terminal"><ZoomSurface><svg viewBox="0 0 1450 880" role="group" aria-label={live ? "Live instrument flow and activity profile map" : "Sample intraday stock flow and volume profile map"}>
      <text x="20" y="24" className="ref-desk-label">Today's flow</text><text x="130" y="24">{live ? "Each line is one instrument · live paths over the last 2 hours" : "Each line is one stock · generated session paths"}</text>
      <text x="420" y="52" className="ref-green">▲ BULLISH {rising.length}</text><text x="550" y="52" className="ref-red">▼ BEARISH {falling.length}</text>
      {histogram.map((b, i) => <rect key={i} x={25 + i * 17} y={100 - (b.count / peak) * 60} width="14" height={(b.count / peak) * 60} className={b.start >= 0 ? "ref-buy" : "ref-sell"} />)}
      <line x1="22" x2="600" y1="240" y2="240" className="ref-zero" /><text x="18" y="257">0</text>
      {(live ? ["2h ago", "80 min", "40 min", "now"] : ["09:15", "11:00", "13:00", "15:30"]).map((t, i) => <text key={t} x={35 + i * 165} y="259">{t}</text>)}
      {ups.map((s, n) => tile(s, n, true))}{downs.map((s, n) => tile(s, n, false))}
      {sectors.map((s, i) => <g key={s.name}><text x="25" y={460 + i * 24} className="ref-sector-small">{s.name.toUpperCase()}</text><text x="200" y={460 + i * 24} className={s.change > 0 ? "ref-green" : "ref-red"}>{pct(s.change)}</text><line x1="25" x2={30 + Math.min(1, Math.abs(s.change) / span) * 200} y1={466 + i * 24} y2={466 + i * 24} className={s.change > 0 ? "ref-green" : "ref-red"} stroke="currentColor" strokeWidth="2" /></g>)}
      <text x="720" y="868">{live ? `LIVE PROFILES · ${ups.length + downs.length} strongest movers of ${stocks.length} · choose a market above to see the rest` : "SAMPLE PROFILES · shown until live prices arrive"}</text>
    </svg></ZoomSurface></div>}
    {selected && <div className="reference-selection" role="status"><b>{selected.symbol} · {pct(selected.change)}</b><span>{selected.sector} · sample volume profile</span><Link to="/charts" search={(p) => ({ ...p, symbol: selected.symbol, mode: "live" })}>Open market chart <ArrowUpRight size={13} /></Link><button onClick={() => setSelected(null)}>Close</button></div>}
    <section className="ref-live-panel"><div><h3><Activity size={15} /> Provider quote snapshots</h3><button onClick={() => onChange({ mode: quotesOn ? "demo" : "live" })}>{quotesOn ? "Hide quotes" : "Load market data"}</button>{quotesOn && <><button onClick={() => quote.refetch()}><RefreshCw size={13} /> Refresh quotes</button><button onClick={() => setUpdates((v) => !v)}>{updates ? "Pause updates" : "Start 60s updates"}</button></>}</div>{quotesOn ? <>{quote.isFetching && <p role="status">Checking market snapshots…</p>}{quote.data?.error && <p>{quote.data.error}</p>}<div className="reference-quote-grid">{quote.data?.quotes.map((q) => <Link to="/charts" search={(p) => ({ ...p, symbol: q.symbol, mode: "live" })} key={q.symbol}><b>{q.symbol}</b><strong>{q.price.toLocaleString("en-US", { maximumFractionDigits: 5 })}</strong><span className={q.change >= 0 ? "ref-green" : "ref-red"}>{pct(q.change)}</span><small>{q.timestamp ? new Date(q.timestamp * 1000).toISOString().replace("T", " ").slice(0, 19) + " UTC" : "Timestamp unavailable"} · {q.source}</small></Link>)}</div></> : <p>Stocks and other names outside the Deriv stream: load timestamped snapshots from your data providers.</p>}</section>
    <p className="ref-notice">Analysis only. Real-money orders are disabled.</p>
  </div>;
}
