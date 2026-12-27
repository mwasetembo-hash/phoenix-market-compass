import { useEffect, useMemo, useRef, useState } from "react";
import { Pause, Play, X } from "lucide-react";
import { analyze, type Bar } from "@/lib/market";
import { activityProfile, changePct, FLOW_GROUPS, priceBin, rankFlow, useDerivFlow, type FlowInstrument } from "@/lib/deriv-flow";

const BINS = 12;
const fmtPrice = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: n < 10 ? 5 : n < 1000 ? 3 : 2 });
const fmtPct = (n: number) => `${n >= 0 ? "+" : ""}${n.toFixed(2)}%`;
const clock = (epoch: number) => (epoch ? new Date(epoch * 1000).toISOString().slice(11, 19) + " UTC" : "—");
const smooth = (t: number) => t * t * (3 - 2 * t);

type Tile = { x: number; y: number; w: number; h: number; symbol: string };
type Curve = { x0: number; y0: number; x1: number; y1: number; up: boolean };
type Palette = { bg: string; up: string; down: string; upTile: string; downTile: string; text: string; muted: string; rail: string };

function bezierPoint(c: Curve, t: number) {
  const mx = (c.x0 + c.x1) / 2;
  const u = 1 - t;
  return { x: u * u * u * c.x0 + 3 * u * u * t * mx + 3 * u * t * t * mx + t * t * t * c.x1, y: u * u * u * c.y0 + 3 * u * u * t * c.y0 + 3 * u * t * t * c.y1 + t * t * t * c.y1 };
}

function drawScene(ctx: CanvasRenderingContext2D, w: number, list: FlowInstrument[], p: Palette, selected: string | null) {
  const { bullish, bearish } = rankFlow(list);
  const narrow = w < 640;
  const cols = narrow ? 3 : w < 1000 ? 4 : 6;
  const top = 58;
  const pad = narrow ? 6 : 14;
  const leftW = narrow ? w * 0.36 : w * 0.42;
  const gap = narrow ? 30 : 96;
  const railW = narrow ? 8 : 14;
  const tilesX = leftW + railW + gap;
  const tileGap = narrow ? 3 : 5;
  const tileW = (w - tilesX - pad) / cols - tileGap;
  const tileH = narrow ? 62 : 78;
  const rows = (n: number) => Math.ceil(n / cols);
  const bullH = rows(bullish.length) * (tileH + tileGap);
  const bearH = rows(bearish.length) * (tileH + tileGap);
  const sep = bullish.length && bearish.length ? 18 : 0;
  const height = Math.max(narrow ? 420 : 520, top + bullH + sep + bearH + 30);
  const bottom = height - 26;
  const splitY = top + bullH + sep / 2;
  const total = bullish.length + bearish.length;
  const tiles: Tile[] = [];
  const curves: Curve[] = [];

  ctx.fillStyle = p.bg;
  ctx.fillRect(0, 0, w, height);
  if (!total) return { height, tiles, curves };

  const baseY = Math.min(bottom - 70, Math.max(top + 60, top + (bottom - top) * (bullish.length / total)));
  const paths = [...bullish, ...bearish].map((i) => { const base = i.bars[0]?.o ?? 1; return i.bars.map((b) => ((b.c - base) / base) * 100); });
  let maxUp = 0.0001, maxDown = 0.0001;
  for (const path of paths) for (const v of path) { if (v > maxUp) maxUp = v; if (-v > maxDown) maxDown = -v; }
  const scale = Math.min((baseY - top - 8) / maxUp, (bottom - baseY - 8) / maxDown);
  const x0 = pad + 4;
  const plotW = leftW - x0;

  // change distribution, top left
  const changes = [...bullish, ...bearish].map((i) => changePct(i.bars, i.last));
  const lim = Math.max(...changes.map(Math.abs), 0.0001);
  const buckets = new Array<number>(16).fill(0);
  for (const c of changes) { const k = Math.min(15, Math.max(0, Math.floor(((c + lim) / (2 * lim)) * 16))); buckets[k] = (buckets[k] ?? 0) + 1; }
  const tallest = Math.max(...buckets);
  buckets.forEach((n, k) => { ctx.fillStyle = k < 8 ? p.down : p.up; const bh = (n / tallest) * 30; ctx.fillRect(x0 + k * 7, top - 14 - bh, 5, bh); });
  ctx.font = `700 ${narrow ? 13 : 17}px ui-sans-serif, system-ui, sans-serif`;
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = p.up; ctx.fillText(String(bullish.length), x0 + 126, top - 18);
  ctx.fillStyle = p.down; ctx.fillText(String(bearish.length), x0 + 126 + (narrow ? 26 : 38), top - 18);
  ctx.font = "600 8px ui-sans-serif, system-ui, sans-serif";
  ctx.fillStyle = p.up; ctx.fillText("▲ BULLISH", x0 + 118, top - 40);
  ctx.fillStyle = p.down; ctx.fillText("▼ BEARISH", x0 + 118 + (narrow ? 50 : 58), top - 40);

  const place = (group: FlowInstrument[], startY: number, blockH: number, up: boolean, offset: number) => {
    group.forEach((item, n) => {
      const col = n % cols, row = Math.floor(n / cols);
      const tx = tilesX + col * (tileW + tileGap), ty = startY + row * (tileH + tileGap);
      const slotY = startY + ((n + 0.5) / group.length) * Math.max(blockH - tileGap, 1);
      const path = paths[offset + n] ?? [];
      const color = up ? p.up : p.down;
      const dim = item.open ? 1 : 0.5;

      // price path, converging on its ranked slot at the rail
      ctx.beginPath();
      path.forEach((v, k) => {
        const t = path.length > 1 ? k / (path.length - 1) : 1;
        const blend = t > 0.8 ? smooth((t - 0.8) / 0.2) : 0;
        const y = (baseY - v * scale) * (1 - blend) + slotY * blend;
        const x = x0 + t * plotW;
        if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = color; ctx.globalAlpha = 0.5 * dim; ctx.lineWidth = 0.8; ctx.stroke();

      ctx.globalAlpha = 0.9; ctx.fillStyle = p.rail; ctx.fillRect(leftW, slotY - 0.5, railW, 1);

      const curve: Curve = { x0: leftW + railW, y0: slotY, x1: tx, y1: ty + tileH / 2, up };
      curves.push(curve);
      const mx = (curve.x0 + curve.x1) / 2;
      ctx.beginPath(); ctx.moveTo(curve.x0, curve.y0); ctx.bezierCurveTo(mx, curve.y0, mx, curve.y1, curve.x1, curve.y1);
      ctx.strokeStyle = color; ctx.globalAlpha = 0.45 * dim; ctx.lineWidth = 0.8; ctx.stroke();

      // tile
      ctx.globalAlpha = dim;
      ctx.fillStyle = up ? p.upTile : p.downTile; ctx.fillRect(tx, ty, tileW, tileH);
      ctx.globalAlpha = item.symbol === selected ? 1 : 0.55 * dim;
      ctx.strokeStyle = item.symbol === selected ? p.rail : color; ctx.lineWidth = item.symbol === selected ? 2 : 1; ctx.strokeRect(tx + 0.5, ty + 0.5, tileW - 1, tileH - 1);
      ctx.globalAlpha = dim;
      ctx.save(); ctx.beginPath(); ctx.rect(tx + 1, ty + 1, tileW - 2, tileH - 2); ctx.clip();
      ctx.font = `700 ${narrow ? 7.5 : 9}px ui-sans-serif, system-ui, sans-serif`;
      ctx.fillStyle = p.text; ctx.fillText(item.name.toUpperCase(), tx + 4, ty + (narrow ? 10 : 12));
      ctx.fillStyle = color; ctx.fillText(fmtPct(changePct(item.bars, item.last)), tx + 4, ty + (narrow ? 19 : 23));
      const profile = activityProfile(item.bars, BINS);
      const most = Math.max(...profile.map((b) => b.up + b.down), 1);
      const pTop = ty + (narrow ? 23 : 28), rowH = (tileH - (narrow ? 26 : 32)) / BINS, maxW = tileW * 0.62;
      profile.forEach((bin, k) => {
        const uw = (bin.up / most) * maxW, dw = (bin.down / most) * maxW, y = pTop + k * rowH;
        ctx.fillStyle = p.up; ctx.fillRect(tx + 4, y, uw, Math.max(rowH - 1, 1));
        ctx.fillStyle = p.down; ctx.fillRect(tx + 4 + uw, y, dw, Math.max(rowH - 1, 1));
      });
      const markY = pTop + priceBin(item.bars, item.last, BINS) * rowH;
      const label = item.open ? fmtPrice(item.last) : "CLOSED";
      ctx.font = `600 ${narrow ? 6 : 7.5}px ui-sans-serif, system-ui, sans-serif`;
      const lw = Math.min(ctx.measureText(label).width + 6, tileW * 0.5);
      ctx.fillStyle = p.text; ctx.globalAlpha = 0.85 * dim; ctx.fillRect(tx + tileW - lw - 3, markY - 1, lw, narrow ? 8 : 10);
      ctx.globalAlpha = 1; ctx.fillStyle = p.bg; ctx.fillText(label, tx + tileW - lw, markY + (narrow ? 5.5 : 7));
      ctx.restore();
      tiles.push({ x: tx, y: ty, w: tileW, h: tileH, symbol: item.symbol });
    });
  };
  place(bullish, top, bullH, true, 0);
  place(bearish, top + bullH + sep, bearH, false, bullish.length);

  // the zero line, bending into the split between rising and falling instruments
  ctx.globalAlpha = 0.95; ctx.strokeStyle = p.rail; ctx.lineWidth = narrow ? 1.5 : 2;
  ctx.beginPath(); ctx.moveTo(x0, baseY); ctx.lineTo(leftW * 0.8, baseY);
  ctx.bezierCurveTo(leftW + railW, baseY, leftW + railW, splitY, tilesX - 6, splitY);
  ctx.lineTo(w - pad, splitY); ctx.stroke();
  ctx.globalAlpha = 1;
  const longest = [...bullish, ...bearish].reduce<Bar[]>((a, i) => (i.bars.length > a.length ? i.bars : a), []);
  ctx.font = "600 8px ui-sans-serif, system-ui, sans-serif"; ctx.fillStyle = p.muted;
  ctx.fillText(longest[0]?.t.slice(11, 16) ?? "", x0, baseY - 5);
  ctx.fillText(longest[Math.floor(longest.length / 2)]?.t.slice(11, 16) ?? "", x0 + plotW * 0.45, baseY - 5);
  ctx.fillText("Each line is one instrument · last 2 hours · UTC", x0, height - 9);
  return { height, tiles, curves };
}

type Feed = { instruments: FlowInstrument[]; status: string };
export function LiveFlow({ feed, running: outerRunning, onToggle }: { feed?: Feed; running?: boolean; onToggle?: () => void } = {}) {
  const [ownRunning, setOwnRunning] = useState(true);
  const running = feed ? outerRunning ?? true : ownRunning;
  const toggleRunning = () => (feed ? onToggle?.() : setOwnRunning((v) => !v));
  const [motion, setMotion] = useState(false);
  const [group, setGroup] = useState<string>("All");
  const [openOnly, setOpenOnly] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [width, setWidth] = useState(0);
  const own = useDerivFlow(feed ? false : running);
  const { instruments, status } = feed ?? own;
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const layer = useRef<HTMLCanvasElement | null>(null);
  const scene = useRef<{ tiles: Tile[]; curves: Curve[]; height: number }>({ tiles: [], curves: [], height: 0 });

  useEffect(() => { setMotion(!window.matchMedia("(prefers-reduced-motion: reduce)").matches); }, []);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    setWidth(el.clientWidth);
    return () => observer.disconnect();
  }, []);

  const visible = useMemo(() => instruments.filter((i) => (group === "All" || i.group === group) && (!openOnly || i.open)), [instruments, group, openOnly]);
  const ranked = useMemo(() => rankFlow(visible), [visible]);
  const counts = useMemo(() => Object.fromEntries(FLOW_GROUPS.map((g) => [g, instruments.filter((i) => i.group === g).length])), [instruments]);
  const picked = instruments.find((i) => i.symbol === selected) ?? null;
  const study = picked && picked.bars.length > 30 ? analyze(picked.bars) : null;

  useEffect(() => {
    const el = canvas.current, host = wrap.current;
    if (!el || !host || !width) return;
    const css = getComputedStyle(host);
    const v = (name: string) => css.getPropertyValue(name).trim();
    const palette: Palette = { bg: v("--flow-bg"), up: v("--flow-up"), down: v("--flow-down"), upTile: v("--flow-up-tile"), downTile: v("--flow-down-tile"), text: v("--flow-text"), muted: v("--flow-muted"), rail: v("--flow-rail") };
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const off = layer.current ?? document.createElement("canvas");
    layer.current = off;
    const probe = off.getContext("2d");
    if (!probe) return;
    // first pass measures the height, second pass draws at the final size
    off.width = 1; off.height = 1;
    const measured = drawScene(probe, width, visible, palette, selected);
    off.width = Math.round(width * ratio); off.height = Math.round(measured.height * ratio);
    probe.setTransform(ratio, 0, 0, ratio, 0, 0);
    scene.current = drawScene(probe, width, visible, palette, selected);
    el.width = off.width; el.height = off.height; el.style.height = `${measured.height}px`;
    const ctx = el.getContext("2d");
    if (!ctx) return;
    let frame = 0;
    const paint = (now: number) => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(off, 0, 0);
      if (motion && running) {
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
        scene.current.curves.forEach((c, n) => {
          const point = bezierPoint(c, (now / 2600 + n * 0.137) % 1);
          ctx.fillStyle = c.up ? palette.up : palette.down;
          ctx.beginPath(); ctx.arc(point.x, point.y, 1.6, 0, Math.PI * 2); ctx.fill();
        });
        frame = requestAnimationFrame(paint);
      }
    };
    frame = requestAnimationFrame(paint);
    return () => cancelAnimationFrame(frame);
  }, [visible, width, selected, motion, running]);

  const pick = (event: React.MouseEvent<HTMLCanvasElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - box.left, y = event.clientY - box.top;
    const hit = scene.current.tiles.find((t) => x >= t.x && x <= t.x + t.w && y >= t.y && y <= t.y + t.h);
    setSelected(hit ? hit.symbol : null);
  };
  const closed = instruments.filter((i) => !i.open && i.bars.length < 2).length;
  const loading = instruments.length > 0 && ranked.bullish.length + ranked.bearish.length === 0;

  return <section className="live-flow" aria-label="Live money flow">
    <div className="live-flow-head">
      <div><span className="live-flow-eyebrow"><i className={status === "Deriv live" ? "on" : ""} />{status.toUpperCase()}</span><h2>Today's flow<span>.</span></h2><p>Every Deriv instrument, ranked live. Rising markets flow to the green tiles, falling markets to the red.</p></div>
      <div className="live-flow-score"><b className="up">{ranked.bullish.length}</b><small>bullish</small><b className="down">{ranked.bearish.length}</b><small>bearish</small></div>
    </div>
    <div className="live-flow-controls">
      <div role="group" aria-label="Market filter">{["All", ...FLOW_GROUPS].map((g) => <button key={g} className={group === g ? "active" : ""} aria-pressed={group === g} onClick={() => setGroup(g)}>{g}<small>{g === "All" ? instruments.length : counts[g] ?? 0}</small></button>)}</div>
      <div><button aria-pressed={openOnly} className={openOnly ? "active" : ""} onClick={() => setOpenOnly((v) => !v)}>Open markets only</button><button onClick={toggleRunning}>{running ? <Pause size={12} /> : <Play size={12} />}{running ? "Pause live" : "Resume live"}</button></div>
    </div>
    <div className="live-flow-stage" ref={wrap}>
      <canvas ref={canvas} role="img" aria-label={`Live flow map: ${ranked.bullish.length} rising and ${ranked.bearish.length} falling instruments`} onClick={pick} />
      {!instruments.length && <p className="live-flow-empty">{status} · waiting for the instrument list…</p>}
      {loading && <p className="live-flow-empty">Loading price history…</p>}
      {instruments.length > 0 && !loading && !visible.length && <p className="live-flow-empty">No instruments in this view right now.</p>}
    </div>
    {picked && <div className="live-flow-detail" role="status">
      <div><small>{picked.group} · {picked.symbol} · {picked.open ? "open" : "market closed"}</small><h3>{picked.name}</h3></div>
      <div><small>Price</small><b>{fmtPrice(picked.last)}</b></div>
      <div><small>2-hour move</small><b className={changePct(picked.bars, picked.last) >= 0 ? "up" : "down"}>{fmtPct(changePct(picked.bars, picked.last))}</b></div>
      <div><small>RSI 14</small><b>{study ? study.rsi.toFixed(1) : "—"}</b></div>
      <div><small>Trend</small><b className={study?.bias === "Bullish" ? "up" : study?.bias === "Bearish" ? "down" : ""}>{study?.bias ?? "—"}</b></div>
      <div><small>Last tick</small><b>{clock(picked.epoch)}</b></div>
      <button aria-label="Close instrument details" onClick={() => setSelected(null)}><X size={14} /></button>
    </div>}
    <p className="live-flow-note">Prices stream from Deriv. Tile bars show where price spent time over the last 2 hours (Deriv sends no traded volume). Analysis only, not a prediction. Tap a tile for details.{closed > 0 && ` ${closed} markets are closed right now and join the map when they open.`}</p>
  </section>;
}

export function LiveMarketBoard() {
  const [group, setGroup] = useState<string>("All");
  const { instruments, status } = useDerivFlow(true);
  const rows = instruments.filter((i) => group === "All" || i.group === group).sort((a, b) => a.group.localeCompare(b.group) || a.name.localeCompare(b.name));
  return <section className="live-flow live-board" aria-label="Live Deriv instruments">
    <div className="live-flow-head"><div><span className="live-flow-eyebrow"><i className={status === "Deriv live" ? "on" : ""} />{status.toUpperCase()}</span><h2>Live instruments<span>.</span></h2><p>{instruments.length} instruments streaming from Deriv: forex pairs, metals, stock indices, crypto and synthetic indices.</p></div></div>
    <div className="live-flow-controls"><div role="group" aria-label="Market filter">{["All", ...FLOW_GROUPS].map((g) => <button key={g} className={group === g ? "active" : ""} aria-pressed={group === g} onClick={() => setGroup(g)}>{g}<small>{g === "All" ? instruments.length : instruments.filter((i) => i.group === g).length}</small></button>)}</div></div>
    <div className="live-board-scroll"><table><thead><tr><th>Instrument</th><th>Market</th><th>Live price</th><th>2-hour move</th><th>Status</th><th>Last tick</th></tr></thead><tbody>
      {rows.map((i) => { const c = changePct(i.bars, i.last); return <tr key={i.symbol}><td><b>{i.name}</b><small>{i.symbol}</small></td><td>{i.group}</td><td>{i.last ? fmtPrice(i.last) : "—"}</td><td className={c >= 0 ? "up" : "down"}>{i.bars.length > 1 ? fmtPct(c) : "—"}</td><td>{i.open ? <span className="up">Open</span> : "Closed"}</td><td>{clock(i.epoch)}</td></tr>; })}
    </tbody></table>{!rows.length && <p className="live-flow-empty">{status} · waiting for instruments…</p>}</div>
  </section>;
}
