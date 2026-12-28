import { ClientOnly, Link } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { ArrowRight, Info, Pause, Play, Waves } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { changeHistogram, DEMO_FLOW, flowSpan, liveFlowStocks, profileBars, sectorFlows, setupScore, summarizeFlow, type FlowStock } from "@/lib/money-flow";
import { useDerivFlow } from "@/lib/deriv-flow";
import { InstrumentPicker, PickedDetail } from "./signal-desk";

const Zoom = lazy(() => import("./flow-zoom"));
const pct = (value: number) => `${value >= 0 ? "+" : ""}${value.toFixed(2)}%`;
const cr = (value: number) => `₹${value.toLocaleString("en-IN")} Cr`;
const direction = (value: number) => value >= 0 ? "positive" : "negative";
const keyOf = (s: FlowStock) => s.id ?? s.symbol;
const axis = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(Math.abs(v) < 1 && v !== 0 ? 2 : 1)}%`;

function Profile({ stock, span }: { stock: FlowStock; span: number }) {
  const y = (v: number) => 36 - Math.max(-1.1, Math.min(1.1, v / span)) * 26;
  return <svg className="stock-profile" viewBox="0 0 130 70" role="img" aria-label={`${stock.symbol} ${stock.id ? "live" : "illustrative"} activity profile`}>
    {stock.profile.map((_, i) => { const bar = profileBars(stock, i); return <g key={i}><rect x="4" y={i * 4.8} width={bar.buy * 1.1} height="3.7" className="profile-buy" /><rect x={4 + bar.buy * 1.1} y={i * 4.8} width={bar.sell * 1.1} height="3.7" className="profile-sell" /></g>; })}
    <path d={`M4 ${y(0)} ${stock.path.map((v, i) => `L${4 + i * 4.5} ${y(v)}`).join(" ")}`} className="profile-price" />
  </svg>;
}

function Zoomable({ children }: { children: React.ReactNode }) {
  return <ClientOnly fallback={<div className="flow-diagram-static">{children}</div>}><Suspense fallback={<div className="flow-diagram-static">{children}</div>}><Zoom>{children}</Zoom></Suspense></ClientOnly>;
}

export function MoneyFlow({ kind, q, filter, sort, onChange }: {
  kind: "flow" | "money-flow"; mode: string; q: string; filter: string; sort: string;
  onChange: (patch: Partial<{ filter: string; sort: string; q: string }>) => void;
}) {
  const [animated, setAnimated] = useState(false);
  const [method, setMethod] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [pick, setPick] = useState("");
  const { instruments, status } = useDerivFlow(true);
  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    setAnimated(!preference.matches);
    const update = () => setAnimated(!preference.matches);
    preference.addEventListener("change", update);
    return () => preference.removeEventListener("change", update);
  }, []);
  const liveStocks = useMemo(() => liveFlowStocks(instruments), [instruments]);
  // The sample session only fills the pictures until the first live prices arrive.
  const live = liveStocks.length > 0;
  const all = live ? liveStocks : DEMO_FLOW;
  const noun = live ? "instruments" : "stocks";
  const rows = all.filter((s) => (!q || `${s.symbol} ${s.sector}`.toLowerCase().includes(q.toLowerCase())) &&
    (filter === "all" || filter === "bullish" && s.change > 0 || filter === "bearish" && s.change < 0 || s.sector === filter))
    .sort((a, b) => sort === "change" ? b.change - a.change : setupScore(b.flowChecks, b.blockQuality) - setupScore(a.flowChecks, a.blockQuality));
  const summary = summarizeFlow(rows);
  const sectors = sectorFlows(all);
  const visibleSectors = sectorFlows(rows);
  const span = flowSpan(rows);
  const histogram = changeHistogram(rows, span);
  const peak = Math.max(1, ...histogram.map((b) => b.count));
  const unit = 150 / span;
  const py = (v: number) => 285 - Math.max(-1.1, Math.min(1.1, v / span)) * span * unit;
  const buyers = rows.length ? rows.reduce((sum, s) => sum + (s.buyers ?? 50), 0) / rows.length : 50;
  const picked = selected ? all.find((s) => keyOf(s) === selected) ?? null : null;
  const step = visibleSectors.length <= 6 ? 84 : 38;
  const top = visibleSectors.length <= 6 ? 300 - ((visibleSectors.length - 1) * step) / 2 - 15 : 35;

  const diagram = kind === "flow" ? <svg viewBox="0 0 1000 490" className="session-flow-svg" role="img" aria-label={live ? `Live price paths for ${rows.length} instruments over the last 2 hours` : `Intraday paths for ${rows.length} illustrative stocks from 09:15 to 15:30 IST`}>
    <text x="35" y="24" className="flow-svg-caption">{live ? "DISTRIBUTION OF 2-HOUR MOVES" : "SESSION DISTRIBUTION"}</text>
    {histogram.map((b, i) => <rect key={i} x={38 + i * 24} y={98 - (b.count / peak) * 70} width="20" height={(b.count / peak) * 70} className={b.start >= 0 ? "profile-buy" : "profile-sell"} />)}
    <text x="37" y="115">{axis(-span)}</text><text x="265" y="115">0%</text><text x="485" y="115">{axis(span)}</text>
    {[-1, -0.5, 0, 0.5, 1].map((f) => <g key={f}><line x1="35" y1={py(f * span)} x2="670" y2={py(f * span)} className="flow-grid-line" /><text x="2" y={py(f * span) + 3}>{axis(f * span)}</text></g>)}
    {(live ? ["2h ago", "80 min", "40 min", "now"] : ["09:15", "11:00", "13:00", "15:30"]).map((t, i) => <g key={t}><line x1={35 + i * 210} y1="120" x2={35 + i * 210} y2="450" className="flow-grid-line" /><text x={25 + i * 210} y="468">{t}</text></g>)}
    {rows.map((s, i) => {
      const endpoint = s.change > 0 ? 150 + (i % 14) * 3.6 : 300 + (i % 20) * 3.6;
      const line = `M${s.path.map((v, j) => `${35 + j * 25.2},${py(v)}`).join(" L")}`;
      return <g key={keyOf(s)} className={`flow-path-group ${direction(s.change)}`}><path d={`${line} C720,${py(s.change)} 730,${endpoint} 830,${endpoint}`} className="stock-flow-path"><title>{`${s.symbol}: ${pct(s.change)}`}</title></path><path d={line} className="flow-particles" style={{ animationDelay: `${-i * 0.23}s` }} /></g>;
    })}
    <rect x="830" y="130" width="150" height="74" rx="12" className="flow-node node-positive" /><text x="848" y="157" className="flow-node-title">BULLISH</text><text x="848" y="185" className="flow-node-number">{summary.bullish} {noun}</text>
    <rect x="830" y="280" width="150" height="90" rx="12" className="flow-node node-negative" /><text x="848" y="308" className="flow-node-title">BEARISH</text><text x="848" y="339" className="flow-node-number">{summary.bearish} {noun}</text>
    <text x="840" y="425">{live ? "Change over 2 hours" : "Open-relative change"}</text><text x="840" y="444">{live ? "Live · Deriv prices" : "Illustrative · IST"}</text>
  </svg> : <svg viewBox="0 0 1000 650" className="sector-flow-svg" role="group" aria-label={live ? "All markets to market group flow diagram" : "NSE market to sector flow diagram"}>
    <defs><radialGradient id="nse-node-glow"><stop offset="0%" stopColor="var(--primary)" stopOpacity="0.16" /><stop offset="100%" stopColor="var(--primary)" stopOpacity="0.02" /></radialGradient></defs>
    <circle cx="170" cy="300" r="127" fill="url(#nse-node-glow)" /><circle cx="170" cy="300" r="102" className="market-core" />
    <text x="170" y="282" textAnchor="middle" className="market-core-title">{live ? "ALL" : "NSE"}</text><text x="170" y="312" textAnchor="middle" className="flow-node-title">{live ? "MARKETS" : "MARKET"}</text><text x="170" y="338" textAnchor="middle">{rows.length} {live ? "live instruments" : "sample stocks"}</text>
    <text x="170" y="454" textAnchor="middle" className="svg-positive">{summary.bullish} {live ? "rising" : "buy-direction proxy"}</text><text x="170" y="477" textAnchor="middle" className="svg-negative">{summary.bearish} {live ? "falling" : "sell-direction proxy"}</text>
    {visibleSectors.map((s, i) => {
      const y = top + i * step;
      const d = `M272 300 C420 300 490 ${y + 15} 640 ${y + 15}`;
      const activate = () => onChange({ filter: filter === s.name ? "all" : s.name });
      return <g key={s.name} className={direction(s.net)}><path d={d} className="sector-stream" style={{ strokeWidth: Math.min(12, 2 + s.count * (live ? 0.4 : 1.2)) }} /><path d={d} className="flow-particles" style={{ animationDelay: `${-i * 0.4}s` }} /><g role="button" tabIndex={0} aria-label={`Filter ${s.name} ${live ? "market" : "sector"}`} onClick={activate} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); activate(); } }} className="sector-node-button"><rect x="640" y={y} width="300" height="30" rx="6" className={`flow-node ${s.net >= 0 ? "node-positive" : "node-negative"}`} /><text x="655" y={y + 20} className="flow-node-title">{s.name}</text><text x="920" y={y + 20} textAnchor="end">{live ? `${s.bullish} up · ${s.bearish} down · ${pct(s.change)}` : `${s.count} stocks · ${pct(s.change)}`}</text></g></g>;
    })}
    <text x="350" y="625" className="flow-svg-caption">{live ? "ALL MARKETS → MARKETS → INSTRUMENTS · SELECT A MARKET TO EXPLORE" : "MARKET → SECTORS → STOCKS · SELECT A SECTOR TO EXPLORE"}</text>
  </svg>;

  return <div className={`money-workspace ${animated ? "flow-playing" : "flow-paused"}`}>
    <div className="flow-page-tabs"><Link to="/flow" search={(prev) => prev} className={kind === "flow" ? "active" : ""}><Waves size={15} /> Today's flow</Link><Link to="/money-flow" search={(prev) => prev} className={kind === "money-flow" ? "active" : ""}>Money flow <ArrowRight size={14} /></Link><span className={`flow-demo-badge ${live ? "flow-live-badge" : ""}`}>{live ? `${status.toUpperCase()} · ${all.length} INSTRUMENTS` : `${status.toUpperCase()} · SAMPLE UNTIL PRICES ARRIVE`}</span></div>
    <div className="flow-feed-notice"><Info size={16} />{live
      ? <p><b>Live prices from Deriv for forex, metals, indices, crypto and synthetics.</b> Every path, count and profile below is calculated from the last 2 hours of 1-minute candles and updates as prices move. Stocks, NSE names and commodities are not on this stream: choose one in the picker to read its signals from your data providers. <Link to="/connections">View provider connections</Link></p>
      : <p><b>Waiting for live prices.</b> The pictures show a sample session until the Deriv connection delivers prices, then switch to live by themselves. <Link to="/connections">View provider connections</Link></p>}</div>
    <div className="flow-summary-grid">
      <section className="panel"><small>{live ? "LIVE INSTRUMENTS" : "TRACKED SAMPLE"}</small><b>{rows.length}<span> / {all.length} {noun}</span></b><p>{live ? "Filtered view · last 2 hours" : "Filtered view · 09:15–15:30 IST"}</p></section>
      <section className="panel"><small>BULLISH / BEARISH</small><b><em className="positive">{summary.bullish}</em><span> / </span><em className="negative">{summary.bearish}</em></b><p>{live ? "Measured against the price 2 hours ago" : "Measured against the sample open"}</p></section>
      {live
        ? <section className="panel"><small>BUYERS / SELLERS</small><b><em className="positive">{buyers.toFixed(0)}%</em><span> / </span><em className="negative">{(100 - buyers).toFixed(0)}%</em></b><p>Share of price movement, an estimate without volume</p></section>
        : <section className="panel"><small>IN / OUT TURNOVER PROXY</small><b className="flow-money-numbers"><em className="positive">{cr(summary.incoming)}</em><em className="negative">{cr(summary.outgoing)}</em></b><p>Not actual money entering / leaving</p></section>}
      <section className="panel"><small>{live ? "MARKET DIRECTION" : "SECTOR NET DIRECTION"}</small><b><em className="positive">{visibleSectors.filter((s) => s.net > 0).length}</em><span> in / </span><em className="negative">{visibleSectors.filter((s) => s.net < 0).length}</em><span> out</span></b><p>{live ? "Markets where rising moves outweigh falling ones" : "Signed sample turnover, not fund flow"}</p></section>
    </div>
    <div className="flow-control-row">
      <div className="filter-tabs">{["all", "bullish", "bearish"].map((f) => <button key={f} aria-pressed={filter === f} className={filter === f ? "active" : ""} onClick={() => onChange({ filter: f })}>{f === "all" ? `All ${noun}` : f === "bullish" ? "Bullish" : "Bearish"}</button>)}</div>
      <Select value={sectors.some((s) => s.name === filter) ? filter : "all"} onValueChange={(v) => onChange({ filter: v })}><SelectTrigger aria-label={live ? "Filter flow market" : "Filter flow sector"} className="flow-sector-select"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">{live ? "All markets" : "All sectors"}</SelectItem>{sectors.map((s) => <SelectItem key={s.name} value={s.name}>{s.name}</SelectItem>)}</SelectContent></Select>
      <InstrumentPicker instruments={instruments} pick={pick} onChoose={setPick} label="Choose an instrument for money flow" className="outline-button" />
      <button className="outline-button" onClick={() => setMethod(true)}><Info size={13} /> Methodology</button>
      <button className="outline-button" aria-pressed={animated} onClick={() => setAnimated(!animated)}>{animated ? <Pause size={13} /> : <Play size={13} />}{animated ? "Pause motion" : "Play motion"}</button>
    </div>
    {pick && <div className="live-flow flow-inline-detail"><PickedDetail pick={pick} instruments={instruments} onClose={() => setPick("")} /></div>}
    {rows.length === 0 ? <div className="panel flow-empty">No {noun} match your filters. <button className="outline-button" onClick={() => onChange({ q: "", filter: "all" })}>Clear flow filters</button></div> : <>
      <div className="flow-main-grid"><section className="panel flow-diagram-panel"><div className="panel-title"><div><h2>{kind === "flow" ? "Today's flow" : "Follow the money"}</h2><p>{kind === "flow" ? (live ? "Each line is one instrument's live path over the last 2 hours" : "Each line is one stock's path from the session open") : live ? "All markets → markets → instruments · live pressure streams" : "NSE market → sectors → stocks · illustrative pressure streams"}</p></div><span className="mini-label">{live ? "LIVE · UTC" : "DEMO · IST"}</span></div><Zoomable>{diagram}</Zoomable><div className="flow-diagram-footer"><span><i className="positive-fill" /> Bullish <i className="negative-fill" /> Bearish</span><span>{live ? "Lines redraw as prices move; dots show direction" : "Animation shows direction, not new ticks"}</span></div></section><aside className="panel flow-sectors"><div className="panel-title"><div><h2>{live ? "Market pulse" : "Sector pulse"}</h2><p>{live ? "Average 2-hour move per market" : "Sample mean change from open"}</p></div></div>{sectors.map((s) => <button key={s.name} aria-label={`Show ${s.name} ${noun}`} aria-pressed={filter === s.name} onClick={() => onChange({ filter: filter === s.name ? "all" : s.name })}><span>{s.name}</span><b className={direction(s.change)}>{pct(s.change)}</b><div><i className={s.change >= 0 ? "positive-fill" : "negative-fill"} style={{ width: `${Math.min(100, (Math.abs(s.change) / span) * 100)}%` }} /></div></button>)}</aside></div>
      <section className="panel flow-tiles-panel"><div className="panel-title"><div><h2>Ranked setups</h2><p>{live ? "Four live checks (trend, buyers, MACD, momentum) + trend strength" : "Flow checks + illustrative order-block quality · original Robison weighting"}</p></div><Select value={sort === "change" ? "change" : "score"} onValueChange={(v) => onChange({ sort: v })}><SelectTrigger aria-label="Sort flow stocks" className="sort-select"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="score">Setup score</SelectItem><SelectItem value="change">Price change</SelectItem></SelectContent></Select></div>{[true, false].map((up) => <div className="flow-stock-group" key={String(up)}><h3 className={up ? "positive" : "negative"}>{up ? "Bullish" : "Bearish"} <span>{rows.filter((s) => (s.change > 0) === up).length} {noun}</span></h3><div className="flow-stock-grid">{rows.filter((s) => (s.change > 0) === up).map((s, i) => <button key={keyOf(s)} aria-label={`Inspect ${s.symbol} setup`} className={`flow-stock-tile ${up ? "bullish-tile" : "bearish-tile"}`} onClick={() => setSelected(keyOf(s))}><div><b>{s.symbol}</b><span>#{i + 1}</span></div><strong className={direction(s.change)}>{pct(s.change)}</strong><Profile stock={s} span={span} /><div className="flow-tile-bottom"><span>{s.sector}</span><b>{setupScore(s.flowChecks, s.blockQuality)}<small> /100</small></b></div></button>)}</div></div>)}</section>
    </>}
    <p className="research-note">{live
      ? "Paths, counts and profiles are calculated from live Deriv prices. Green and red profile bars show how often price sat at each level on rising and falling candles; Deriv sends no traded volume, so this is an estimate of pressure and not measured money. Analysis only: no trades are placed and nothing here is advice."
      : "Until live prices arrive, the paths, profiles, quality values and turnover amounts shown are made-up examples."}</p>
    <Dialog open={method} onOpenChange={setMethod}><DialogContent><DialogTitle>How to read money flow</DialogTitle><DialogDescription>What each number on this page is calculated from.</DialogDescription><div className="flow-method"><p><b>Paths:</b> percent change from the price 2 hours ago, from live 1-minute Deriv candles. Above zero is bullish; below zero is bearish. The chart scale fits 95% of the moves, so the wildest movers are clipped at the edge.</p><p><b>Setup score:</b> 60 × (checks / 4) + 40 × (trend strength / 100), rounded. The four checks are the trend score, buyer share, MACD and 10-minute momentum agreeing with the direction of the move; trend strength is the size of the trend score.</p><p><b>Profiles:</b> how often price sat at each level, split by rising (green) and falling (red) candles.</p><p><b>Buyers / sellers:</b> share of price movement from rising versus falling candles. Deriv sends no traded volume, so this is an estimate.</p><p><b>Market direction:</b> a market counts as "in" when its rising moves add up to more than its falling moves.</p><p><b>Not covered live:</b> NSE stocks and other exchange-listed names are not on the Deriv stream. Pick one to read its signals from your data providers.</p></div></DialogContent></Dialog>
    <Dialog open={picked !== null} onOpenChange={(open) => { if (!open) setSelected(null); }}><DialogContent className={picked?.id ? "flow-detail-dialog" : ""}><DialogTitle className={picked?.id ? "sr-only" : ""}>{picked?.symbol} · {picked?.id ? "Live setup" : "Sample setup"}</DialogTitle><DialogDescription className={picked?.id ? "sr-only" : ""}>{picked?.id ? "Live signals and indicators for this instrument." : "Illustrative session and quality inputs. Not a live recommendation."}</DialogDescription>{picked?.id ? <div className="live-flow flow-inline-detail"><PickedDetail pick={picked.id} instruments={instruments} onClose={() => setSelected(null)} /></div> : picked && <div className="flow-detail"><strong className={direction(picked.change)}>{pct(picked.change)}</strong><p>{picked.sector} · Session open-relative change</p><Profile stock={picked} span={span} /><dl><div><dt>Setup score</dt><dd>{setupScore(picked.flowChecks, picked.blockQuality)} / 100</dd></div><div><dt>Sample flow checks</dt><dd>{picked.flowChecks} / 4</dd></div><div><dt>Sample block quality</dt><dd>{picked.blockQuality} / 100</dd></div><div><dt>Sample turnover</dt><dd>{cr(picked.turnoverCr)}</dd></div></dl></div>}</DialogContent></Dialog>
  </div>;
}
