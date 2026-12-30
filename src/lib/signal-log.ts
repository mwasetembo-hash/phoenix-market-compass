import { useSyncExternalStore } from "react";
import type { Bar } from "./market";
import { MIN_SIGNAL_BARS, readSignal, type SignalLabel } from "./signals";

export type Direction = "buy" | "sell" | "neutral";
/** `labelAt` and `directionAt` are epoch milliseconds, or null when the change happened before the loaded price history. */
export type SignalMark = { label: SignalLabel; direction: Direction; labelAt: number | null; directionAt: number | null; previous: Direction | null };
export type SignalChange = { symbol: string; name: string; from: SignalLabel; to: SignalLabel; at: number; flipped: boolean };
export type Reading = { symbol: string; name: string; bars: Bar[]; last: number };

/** A new signal must be read this many times in a row before it counts, so a score sitting on a threshold does not flicker. */
export const CONFIRM_READS = 2;
const MAX_LOG = 100;
const BACKFILL_PER_PASS = 12;

export const directionOf = (label: SignalLabel): Direction => (label.endsWith("buy") || label === "Buy" ? "buy" : label === "Neutral" ? "neutral" : "sell");
export const directionWord = (d: Direction) => (d === "buy" ? "Buyers in control" : d === "sell" ? "Sellers in control" : "Neutral");

/** Walks back through the candles to find when the current signal and the current direction began. */
export function signalSince(bars: Bar[]): SignalMark | null {
  const final = bars.at(-1);
  const now = final ? readSignal(bars, final.c) : null;
  if (!now) return null;
  const mark: SignalMark = { label: now.label, direction: directionOf(now.label), labelAt: null, directionAt: null, previous: null };
  let labelFound = false;
  for (let k = bars.length - 1; k >= MIN_SIGNAL_BARS; k--) {
    const close = bars[k - 1]?.c ?? 0;
    const then = readSignal(bars.slice(0, k), close);
    const started = Date.parse(bars[k]?.t ?? "");
    if (!then || !Number.isFinite(started)) break;
    if (!labelFound && then.label !== mark.label) { mark.labelAt = started; labelFound = true; }
    if (directionOf(then.label) !== mark.direction) { mark.directionAt = started; mark.previous = directionOf(then.label); if (!labelFound) mark.labelAt = started; break; }
  }
  return mark;
}

export type LogState = { marks: Map<string, SignalMark>; pending: Map<string, { label: SignalLabel; reads: number }>; changes: SignalChange[] };
export const newLogState = (): LogState => ({ marks: new Map(), pending: new Map(), changes: [] });

/** Compares the latest readings with the remembered signals and returns the changes confirmed in this pass. */
export function observe(state: LogState, readings: Reading[], now: number, backfill = BACKFILL_PER_PASS): SignalChange[] {
  const fresh: SignalChange[] = [];
  let filled = 0;
  for (const r of readings) {
    const mark = state.marks.get(r.symbol);
    if (!mark) {
      if (filled >= backfill) continue;
      const first = signalSince(r.bars);
      if (first) { state.marks.set(r.symbol, first); filled++; }
      continue;
    }
    const label = readSignal(r.bars, r.last)?.label;
    if (!label || label === mark.label) { state.pending.delete(r.symbol); continue; }
    const waiting = state.pending.get(r.symbol);
    const reads = waiting?.label === label ? waiting.reads + 1 : 1;
    if (reads < CONFIRM_READS) { state.pending.set(r.symbol, { label, reads }); continue; }
    state.pending.delete(r.symbol);
    const direction = directionOf(label);
    const flipped = direction !== mark.direction;
    fresh.push({ symbol: r.symbol, name: r.name, from: mark.label, to: label, at: now, flipped });
    state.marks.set(r.symbol, { label, direction, labelAt: now, directionAt: flipped ? now : mark.directionAt, previous: flipped ? mark.direction : mark.previous });
  }
  if (fresh.length) state.changes = [...fresh.reverse(), ...state.changes].slice(0, MAX_LOG);
  return fresh;
}

// One log for the page, fed by the shared Deriv connection.
type LogSnapshot = { marks: ReadonlyMap<string, SignalMark>; changes: SignalChange[] };
const EMPTY: LogSnapshot = { marks: new Map(), changes: [] };
const KEY = "phoenix-signal-changes";
const state = newLogState();
const listeners = new Set<() => void>();
const flipListeners = new Set<(changes: SignalChange[]) => void>();
let snapshot: LogSnapshot = EMPTY;
let restored = false;

function restore() {
  if (restored) return;
  restored = true;
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    if (Array.isArray(saved)) state.changes = saved.filter((c): c is SignalChange => Boolean(c) && typeof c.symbol === "string" && typeof c.name === "string" && typeof c.from === "string" && typeof c.to === "string" && typeof c.at === "number" && typeof c.flipped === "boolean").slice(0, MAX_LOG);
  } catch { /* a blocked or corrupt store only loses the saved history */ }
}

/** Called by the live feed every few seconds. */
export function recordSignals(readings: Reading[], now = Date.now()) {
  restore();
  const known = state.marks.size;
  const fresh = observe(state, readings, now);
  if (!fresh.length && state.marks.size === known && snapshot !== EMPTY) return;
  snapshot = { marks: new Map(state.marks), changes: state.changes };
  listeners.forEach((l) => l());
  if (!fresh.length) return;
  try { localStorage.setItem(KEY, JSON.stringify(state.changes)); } catch { /* history stays in memory */ }
  const flips = fresh.filter((c) => c.flipped);
  if (flips.length) flipListeners.forEach((l) => l(flips));
}

export function clearSignalLog() {
  state.changes = [];
  snapshot = { marks: new Map(state.marks), changes: [] };
  try { localStorage.removeItem(KEY); } catch { /* nothing saved */ }
  listeners.forEach((l) => l());
}

/** Calls back with the instruments that just changed direction. */
export function onDirectionChange(l: (changes: SignalChange[]) => void) { flipListeners.add(l); return () => { flipListeners.delete(l); }; }
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export function useSignalLog() { return useSyncExternalStore(subscribe, () => snapshot, () => EMPTY); }

/** Date and time in the viewer's own time zone. */
export const stamp = (ms: number) => new Date(ms).toLocaleString(undefined, { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
