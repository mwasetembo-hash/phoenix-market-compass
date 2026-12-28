import { useMemo, useState } from "react";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowRight, ChevronsUpDown, RefreshCw, Sparkles, X } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { CATEGORIES, INSTRUMENTS, type Instrument, type MarketCategory } from "@/lib/instruments";
import { getInstrumentFeed } from "@/lib/market.functions";
import { FLOW_GROUPS, useDerivFlow, type FlowGroup, type FlowInstrument } from "@/lib/deriv-flow";
import { groupFlows, moneyStory, readSignal, type Signal } from "@/lib/signals";
import { summarizeInstrument } from "@/lib/insight.functions";

const fmtPrice = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: n < 10 ? 5 : n < 1000 ? 3 : 2 });
const fmtPct = (n: number) => `${n >= 0 ? "+" : ""}${n.toFixed(2)}%`;
const clock = (epoch: number) => (epoch ? new Date(epoch * 1000).toISOString().slice(11, 19) + " UTC" : "—");
type DetailItem = Omit<FlowInstrument, "group" | "open"> & { group: FlowGroup | MarketCategory; open: boolean | null };
/** Set when the prices come from a data provider instead of the live Deriv stream. */
type FeedMeta = { source: string; candle: "15min" | "1day"; stamp: string };
const plain = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, "");
const tone = (s: Signal) => (s.score > 25 ? "up" : s.score < -25 ? "down" : "");

function Pressure({ buyers }: { buyers: number }) {
  return <span className="sig-pressure" role="img" aria-label={`Buyers ${buyers.toFixed(0)}%, sellers ${(100 - buyers).toFixed(0)}%`}><i style={{ width: `${buyers}%` }} /><em>{buyers.toFixed(0)}</em><em>{(100 - buyers).toFixed(0)}</em></span>;
}

function AiSummary({ item, signal, meta }: { item: DetailItem; signal: Signal; meta?: FeedMeta }) {
  const ask = useServerFn(summarizeInstrument);
  const summary = useQuery({
    queryKey: ["instrument-summary", item.symbol],
    queryFn: () => ask({ data: { name: item.name, symbol: item.symbol, group: item.group, open: item.open, candle: meta?.candle ?? "1min", bars: Math.min(400, Math.max(2, item.bars.length)), label: signal.label, trend: signal.trend, price: item.last, movePct: signal.movePct, score: signal.score, buyers: signal.buyers, rsi: signal.rsi, macdHist: signal.macdHist, stochastic: signal.stochastic, bollinger: signal.bollinger, atrPct: signal.atrPct, momentumPct: signal.momentumPct } }),
    staleTime: 5 * 60_000,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const data = summary.data;
  return <div className="sig-ai" aria-live="polite">
    <div><span><Sparkles size={13} /> AI summary</span><button onClick={() => summary.refetch()} disabled={summary.isFetching}><RefreshCw size={11} className={summary.isFetching ? "spin" : ""} />{summary.isFetching ? "Writing…" : "Refresh"}</button></div>
    {summary.isPending ? <p className="muted">Reading the latest price move and indicators…</p> : summary.isError ? <p className="muted">The AI summary could not load. Try Refresh.</p> : data?.ok ? <><p>{data.text}</p><small>Written by AI from the figures above at {data.at.slice(11, 16)} UTC. Not advice.</small></> : <p className="muted">{data?.error}</p>}
  </div>;
}

export function InstrumentDetail({ item, onClose, meta }: { item: DetailItem; onClose: () => void; meta?: FeedMeta }) {
  const signal = useMemo(() => readSignal(item.bars, item.last), [item.bars, item.last]);
  return <div className="sig-detail" role="region" aria-label={`${item.name} details`}>
    <div className="sig-detail-head"><div><small>{item.group} · {item.symbol} · {meta ? meta.source : item.open ? "open" : "market closed"}</small><h3>{item.name}</h3></div>{signal && <span className={`sig-badge ${tone(signal)}`}>{signal.label}</span>}<button aria-label="Close instrument details" onClick={onClose}><X size={14} /></button></div>
    <div className="sig-stats">
      <div><small>Price</small><b>{item.last ? fmtPrice(item.last) : "—"}</b></div>
      <div><small>{meta ? "Last candle" : "Last tick"}</small><b>{meta ? meta.stamp : clock(item.epoch)}</b></div>
      {signal ? <>
        <div><small>{meta ? `Move over ${item.bars.length} candles` : "2-hour move"}</small><b className={signal.movePct >= 0 ? "up" : "down"}>{fmtPct(signal.movePct)}</b></div>
        <div><small>{meta ? "Last 10 candles" : "10-minute move"}</small><b className={signal.momentumPct >= 0 ? "up" : "down"}>{fmtPct(signal.momentumPct)}</b></div>
        <div><small>Trend score</small><b className={tone(signal)}>{signal.score > 0 ? "+" : ""}{signal.score}</b></div>
        <div><small>Trend</small><b className={tone(signal)}>{signal.trend}</b></div>
        <div><small>Buyers / sellers</small><Pressure buyers={signal.buyers} /></div>
        <div><small>RSI 14</small><b>{signal.rsi.toFixed(1)}</b></div>
        <div><small>MACD</small><b className={signal.macdHist >= 0 ? "up" : "down"}>{signal.macdHist >= 0 ? "Rising" : "Falling"}</b></div>
        <div><small>Stochastic 14</small><b>{signal.stochastic.toFixed(0)}</b></div>
        <div><small>Bollinger position</small><b>{signal.bollinger.toFixed(0)}%</b></div>
        <div><small>Volatility (ATR)</small><b>{signal.atrPct.toFixed(3)}%</b></div>
      </> : <div><small>Indicators</small><b>Not enough price history yet</b></div>}
    </div>
    {signal && <ul className="sig-reasons">{signal.reasons.slice(0, 5).map((r) => <li key={r}>{r}</li>)}</ul>}
    {signal && <AiSummary key={item.symbol} item={item} signal={signal} {...(meta ? { meta } : {})} />}
  </div>;
}

/** An instrument that is not on the Deriv stream: its candles are requested from the configured data providers. */
function CatalogueDetail({ instrument, onClose }: { instrument: Instrument; onClose: () => void }) {
  const load = useServerFn(getInstrumentFeed);
  const feed = useQuery({
    queryKey: ["instrument-feed", instrument.symbol],
    queryFn: () => load({ data: { symbol: instrument.symbol } }),
    staleTime: 60_000,
    refetchInterval: (q) => (q.state.data?.ok ? 120_000 : false),
    retry: false,
    refetchOnWindowFocus: false,
  });
  const data = feed.data;
  if (data?.ok) {
    const final = data.bars.at(-1);
    const stamp = final ? `${final.t.replace("T", " ").slice(0, data.candle === "1day" ? 10 : 16)}${data.candle === "1day" ? "" : " UTC"}` : "—";
    return <InstrumentDetail item={{ symbol: instrument.symbol, name: instrument.symbol, group: instrument.category, open: null, bars: data.bars, last: final?.c ?? 0, epoch: 0 }} meta={{ source: data.source, candle: data.candle, stamp }} onClose={onClose} />;
  }
  return <div className="sig-detail" role="region" aria-label={`${instrument.symbol} details`}>
    <div className="sig-detail-head"><div><small>{instrument.category} · {instrument.symbol} · {instrument.exchange}</small><h3>{instrument.symbol}</h3></div><span className="sig-badge">{feed.isPending ? "Loading" : "No live data"}</span><button aria-label="Close instrument details" onClick={onClose}><X size={14} /></button></div>
    {feed.isPending ? <p className="sig-feed-note">Asking your data providers for {instrument.name} prices…</p> : <>
      <p className="sig-feed-note">{feed.isError ? "The data providers could not be reached. Try again." : data?.error}</p>
      <div className="sig-stats">
        {data && !data.ok && data.quote && <><div><small>Latest price · {data.quote.source}</small><b>{fmtPrice(data.quote.price)}</b></div>{data.quote.changePct !== null && <div><small>Change today</small><b className={data.quote.changePct >= 0 ? "up" : "down"}>{fmtPct(data.quote.changePct)}</b></div>}</>}
        <div><small>Sample figure, not live</small><b>{fmtPrice(instrument.sample)}</b></div>
        <div><small>Signal</small><b>Needs price history</b></div>
      </div>
      <div className="sig-feed-actions"><Link to="/connections">Set up data keys <ArrowRight size={12} /></Link><button onClick={() => feed.refetch()} disabled={feed.isFetching}><RefreshCw size={11} className={feed.isFetching ? "spin" : ""} />Try again</button></div>
    </>}
  </div>;
}

/** Catalogue instruments that the live Deriv stream does not already carry. */
function catalogueExtras(instruments: FlowInstrument[]) {
  const live = new Set(instruments.flatMap((i) => [plain(i.name), plain(i.symbol).replace(/^(FRX|CRY)/, "")]));
  return INSTRUMENTS.filter((i) => !live.has(plain(i.symbol)));
}

/** Searchable list of every instrument: the live Deriv stream first, then the rest of the catalogue. */
export function InstrumentPicker({ instruments, pick, onChoose, label = "Choose an instrument", className = "" }: { instruments: FlowInstrument[]; pick: string; onChoose: (symbol: string) => void; label?: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const extras = useMemo(() => catalogueExtras(instruments), [instruments]);
  const shown = instruments.find((i) => i.symbol === pick)?.name ?? INSTRUMENTS.find((i) => i.symbol === pick)?.symbol ?? "Choose an instrument";
  const choose = (symbol: string) => { onChoose(symbol); setOpen(false); };
  return <Popover open={open} onOpenChange={setOpen}><PopoverTrigger asChild><button role="combobox" aria-expanded={open} aria-label={label} className={`sig-picker ${className}`}><span>{shown}</span><ChevronsUpDown size={12} /></button></PopoverTrigger><PopoverContent align="end" className="sig-picker-list"><Command filter={(value, search) => (plain(value).includes(plain(search)) ? 1 : 0)}><CommandInput placeholder={`Search ${instruments.length + extras.length} instruments…`} /><CommandList><CommandEmpty>No instrument found.</CommandEmpty>
    {FLOW_GROUPS.map((g) => { const list = instruments.filter((i) => i.group === g).sort((a, b) => a.name.localeCompare(b.name)); return list.length ? <CommandGroup key={g} heading={`${g} · live from Deriv`}>{list.map((i) => <CommandItem key={i.symbol} value={`${i.name} ${i.symbol} ${g}`} onSelect={() => choose(i.symbol)}>{i.name}{i.open ? "" : " · closed"}</CommandItem>)}</CommandGroup> : null; })}
    {CATEGORIES.map((c) => { const list = extras.filter((i) => i.category === c); return list.length ? <CommandGroup key={c} heading={`${c} · from your data providers`}>{list.map((i) => <CommandItem key={i.symbol} value={`${i.name} ${i.symbol} ${c} ${i.exchange}`} onSelect={() => choose(i.symbol)}>{i.symbol}<small>{[i.name === i.symbol ? "" : i.name, i.exchange === "GLOBAL" ? "" : i.exchange].filter(Boolean).join(" · ")}</small></CommandItem>)}</CommandGroup> : null; })}
  </CommandList></Command></PopoverContent></Popover>;
}

/** Signals for the chosen instrument, from the live stream or, for catalogue instruments, from the data providers. */
export function PickedDetail({ pick, instruments, onClose }: { pick: string; instruments: FlowInstrument[]; onClose: () => void }) {
  const live = instruments.find((i) => i.symbol === pick);
  if (live) return <InstrumentDetail item={live} onClose={onClose} />;
  const extra = INSTRUMENTS.find((i) => i.symbol === pick);
  return extra ? <CatalogueDetail key={extra.symbol} instrument={extra} onClose={onClose} /> : null;
}

export function SignalDesk({ title = "Follow the money" }: { title?: string }) {
  const { instruments, status } = useDerivFlow(true);
  const search = useSearch({ strict: false });
  const navigate = useNavigate();
  const pick = search.pick ?? "";
  const setPick = (symbol: string) => navigate({ to: ".", search: (prev) => ({ ...prev, pick: symbol }), replace: true, resetScroll: false });
  const [group, setGroup] = useState<string>("All");
  const [side, setSide] = useState<"all" | "buy" | "sell">("all");
  const [showAll, setShowAll] = useState(false);

  const read = useMemo(() => instruments.flatMap((item) => { const signal = readSignal(item.bars, item.last); return signal ? [{ item, signal, group: item.group }] : []; }), [instruments]);
  const flows = useMemo(() => groupFlows(read), [read]);
  const rows = useMemo(() => read.filter((r) => (group === "All" || r.group === group) && (side === "all" || (side === "buy" ? r.signal.score > 25 : r.signal.score < -25))).sort((a, b) => Math.abs(b.signal.score) - Math.abs(a.signal.score) || b.signal.buyers - a.signal.buyers), [read, group, side]);
  const buyers = read.filter((r) => r.signal.score > 25).length;
  const sellers = read.filter((r) => r.signal.score < -25).length;
  const shown = showAll ? rows : rows.slice(0, 12);
  const waiting = instruments.length - read.length;

  return <section className="live-flow signal-desk" aria-label="Live signals">
    <div className="live-flow-head">
      <div><span className="live-flow-eyebrow"><i className={status === "Deriv live" ? "on" : ""} />{status.toUpperCase()}</span><h2>{title}<span>.</span></h2><p className="sig-story">{moneyStory(flows)}</p></div>
      <div className="live-flow-score"><b className="up">{buyers}</b><small>buy signals</small><b className="down">{sellers}</b><small>sell signals</small></div>
    </div>
    <div className="sig-groups" role="group" aria-label="Where the money is going">{flows.map((f) => <button key={f.group} aria-pressed={group === f.group} className={group === f.group ? "active" : ""} onClick={() => setGroup(group === f.group ? "All" : f.group)}>
      <span><b>{f.group}</b><em className={f.movePct >= 0 ? "up" : "down"}>{fmtPct(f.movePct)}</em></span>
      <Pressure buyers={f.buyers} />
      <small>{f.buyers >= 50 ? "Buyers lead" : "Sellers lead"} · {f.rising} rising · {f.falling} falling</small>
    </button>)}</div>
    <div className="live-flow-controls">
      <div role="group" aria-label="Signal filter">{([["all", "All signals"], ["buy", "Buyers in control"], ["sell", "Sellers in control"]] as const).map(([v, label]) => <button key={v} aria-pressed={side === v} className={side === v ? "active" : ""} onClick={() => setSide(v)}>{label}</button>)}{group !== "All" && <button onClick={() => setGroup("All")}>{group} only <X size={11} /></button>}</div>
      <InstrumentPicker instruments={instruments} pick={pick} onChoose={setPick} />
    </div>
    <PickedDetail pick={pick} instruments={instruments} onClose={() => setPick("")} />
    <div className="live-board live-board-scroll"><table><caption>Ranked setups</caption><thead><tr><th>#</th><th>Instrument</th><th>Signal</th><th>Score</th><th>Buyers / sellers</th><th>RSI</th><th>MACD</th><th>Stoch</th><th>2-hour move</th><th>Price</th></tr></thead><tbody>
      {shown.map(({ item, signal }, n) => <tr key={item.symbol} className={item.symbol === pick ? "selected" : ""}><td>{n + 1}</td><td><button className="sig-row-button" onClick={() => setPick(item.symbol)}><b>{item.name}</b><small>{item.group}{item.open ? "" : " · closed"}</small></button></td><td><span className={`sig-badge ${tone(signal)}`}>{signal.label}</span></td><td className={tone(signal)}>{signal.score > 0 ? "+" : ""}{signal.score}</td><td><Pressure buyers={signal.buyers} /></td><td>{signal.rsi.toFixed(0)}</td><td className={signal.macdHist >= 0 ? "up" : "down"}>{signal.macdHist >= 0 ? "▲" : "▼"}</td><td>{signal.stochastic.toFixed(0)}</td><td className={signal.movePct >= 0 ? "up" : "down"}>{fmtPct(signal.movePct)}</td><td>{fmtPrice(item.last)}</td></tr>)}
    </tbody></table>{!rows.length && <p className="live-flow-empty">{read.length ? "No instruments match this filter right now." : `${status} · reading signals…`}</p>}</div>
    {rows.length > 12 && <button className="sig-more" onClick={() => setShowAll((v) => !v)}>{showAll ? "Show the top 12" : `Show all ${rows.length} instruments`}</button>}
    <p className="live-flow-note">Signals are calculated live from Deriv prices over the last 2 hours of 1-minute candles (EMA 20/55, RSI, MACD, Stochastic, Bollinger bands, ATR). Buyers / sellers is the share of price movement from rising versus falling candles, an estimate because Deriv sends no traded volume. The ranked list covers every Deriv instrument. Stocks, NSE names, commodities and other pairs in the picker are read on request from your data providers (15-minute or daily candles) once their keys are saved. Analysis only, not advice.{waiting > 0 && ` ${waiting} instruments are closed or still loading and have no signal yet.`}</p>
  </section>;
}
