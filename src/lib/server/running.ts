// Bereich «Laufen»: Werde ich besser? Tendenz für 4×4 (Tempo in den Belastungen) und langen Lauf (Zeit auf der Runde)
import { fmtDur } from '$lib/format';
import { median, trend } from '$lib/trend';
import { getDb } from './db';
import { THRESHOLDS } from './feedback';
import type { LongRun } from './goal-path';
import type { IntervalRun } from './protocol';
import { GOALS } from './targets';

/** up: klar besser, hint: besser, aber noch im Bereich normaler Schwankung */
export type ProgressState = 'up' | 'hint' | 'same' | 'down';

export interface Progress {
  state: ProgressState;
  headline: string;
  /** womit verglichen wird, inklusive grossem Bogen seit dem ersten Monat */
  compare: string;
  note: string;
}

const T = THRESHOLDS.running;
const month = (date: string): string => new Date(date + 'T12:00:00Z').toLocaleDateString('de-CH', { month: 'long', timeZone: 'UTC' });
const paceS = (speed: number): number => 1000 / speed;
const word = (d: number): string => (d < 0 ? 'schneller' : 'langsamer');

/** Läufe, die für die Tendenz zählen: ohne Pausen und ohne unsichere Pulsmessung */
export const countedIntervals = (runs: IntervalRun[]): (IntervalRun & { effort: NonNullable<IntervalRun['effort']> })[] =>
  runs.filter((r): r is IntervalRun & { effort: NonNullable<IntervalRun['effort']> } => !!r.effort && !r.paused && !r.check.flags.length);

export function intervalProgress(runs: IntervalRun[]): Progress | null {
  const ok = countedIntervals(runs), speeds = ok.map((r) => r.effort.speed);
  const sp = trend(speeds, THRESHOLDS.endurance.runs), hr = trend(ok.map((r) => r.effort.hr), THRESHOLDS.endurance.runs);
  if (!sp || !hr || sp.rel == null || sp.n < THRESHOLDS.endurance.minRuns) return null;
  const d = Math.round(paceS(sp.last) - paceS(sp.prev)), since = Math.round(paceS(sp.last) - paceS(median(speeds.slice(0, sp.n))!));
  const state: ProgressState = sp.rel >= T.paceUp ? 'up' : sp.rel >= T.paceHint ? 'hint' : sp.rel <= -T.paceUp ? 'down' : 'same';
  const dHr = Math.round(hr.delta), sameHr = Math.abs(hr.delta) < T.sameBpm;
  return {
    state, headline: state === 'same' ? 'Tempo in den Belastungen stabil' : `${Math.abs(d)} s/km ${word(d)} in den Belastungen`,
    compare: `Letzte ${sp.n} Läufe gegen die ${sp.n} davor. Seit ${month(ok[0].local_date)}: ${since ? `${Math.abs(since)} s/km ${word(since)}` : 'gleich schnell'}.`,
    note: `${sameHr ? 'Der Puls ist dabei gleich geblieben.' : dHr > 0 ? `Der Puls liegt dabei ${dHr} bpm höher: Du läufst auch härter.` : `Der Puls liegt dabei ${-dHr} bpm tiefer: ein gutes Zeichen für die Ausdauer.`}${state === 'hint' ? ' Die Verbesserung liegt noch im Bereich normaler Schwankung.' : ''}`
  };
}

export function longProgress(all: LongRun[]): Progress | null {
  const ok = all.filter((r) => r.comparable && r.counts), times = ok.map((r) => r.duration_s), t = trend(times, T.longRuns);
  if (!t || t.n < T.longMinRuns) return null;
  const since = Math.round(t.last - median(times.slice(0, t.n))!), recent = ok.slice(-GOALS.path.of);
  const state: ProgressState = t.delta <= -T.longS ? 'up' : t.delta <= -T.longHintS ? 'hint' : t.delta >= T.longS ? 'down' : 'same';
  return {
    state, headline: state === 'same' ? 'Zeit auf der Runde stabil' : `${fmtDur(Math.abs(t.delta))} min ${word(t.delta)} auf der Runde`,
    compare: `Letzte ${t.n} Läufe gegen die ${t.n} davor. Seit ${month(ok[0].local_date)}: ${since ? `${fmtDur(Math.abs(since))} min ${word(since)}` : 'gleich schnell'}.`,
    note: `Bestzeit ${fmtDur(Math.min(...times))}, ${recent.filter((r) => r.ok).length} der letzten ${recent.length} unter 1 Stunde.`
  };
}

/** Antwort auf «Werde ich besser?» über beide Laufarten, die bessere zuerst */
export function progressHeadline(interval: Progress | null, long: Progress | null): string {
  const both: Record<ProgressState, string> = { up: 'Ja, beim 4×4 und beim langen Lauf', hint: 'Es zeichnet sich ab, bei beiden Laufarten', same: 'Du hältst dein Niveau bei beiden Laufarten', down: 'Zurzeit nicht, beide Laufarten sind langsamer' };
  const one: Record<ProgressState, string> = { up: 'ja', hint: 'zeichnet es sich ab', same: 'hältst du dein Niveau', down: 'zurzeit nicht' };
  if (interval && long && interval.state === long.state) return both[long.state];
  const order: ProgressState[] = ['up', 'hint', 'same', 'down'];
  const parts = [{ name: 'beim langen Lauf', p: long }, { name: 'beim 4×4', p: interval }].filter((x): x is { name: string; p: Progress } => !!x.p)
    .sort((a, b) => order.indexOf(a.p.state) - order.indexOf(b.p.state)).map((x) => `${x.name} ${one[x.p.state]}`).join(', ');
  return parts ? parts[0].toUpperCase() + parts.slice(1) : 'Noch zu wenige Läufe für eine Tendenz';
}

export interface KmLoss { km: number; bestS: number; lossS: number; climbM: number }
export interface KmComparison { bestId: number; bestDate: string; bestS: number; runs: number; rows: KmLoss[] }

/** Zeit je vollem Kilometer und Höhenunterschied (Ende minus Anfang) */
function kilometres(activityId: number): { s: number; climb: number }[] {
  const pts = getDb().prepare<[number], { t: number; dist_m: number; alt_m: number | null }>('SELECT t, dist_m, alt_m FROM run_point WHERE activity_id = ? AND dist_m IS NOT NULL ORDER BY t').all(activityId);
  const out: { s: number; climb: number }[] = [];
  let from = pts[0];
  for (const p of pts) if (p.dist_m >= (out.length + 1) * 1000) { out.push({ s: p.t - from.t, climb: (p.alt_m ?? 0) - (from.alt_m ?? 0) }); from = p; }
  return out;
}

/** Wo gehen gegenüber dem Bestlauf Sekunden verloren? Median der letzten vergleichbaren Läufe je Kilometer */
export function kmComparison(all: LongRun[]): KmComparison | null {
  const ok = all.filter((r) => r.comparable);
  if (ok.length <= T.longMinRuns) return null;
  const best = ok.reduce((a, b) => (b.duration_s < a.duration_s ? b : a));
  const others = ok.filter((r) => r.id !== best.id && r.counts).slice(-T.longRuns).map((r) => kilometres(r.id));
  if (others.length < T.longMinRuns) return null;
  const rows = kilometres(best.id).flatMap((k, i) => {
    const s = median(others.map((o) => o[i]?.s));
    return s == null ? [] : [{ km: i + 1, bestS: k.s, lossS: s - k.s, climbM: k.climb }];
  });
  return { bestId: best.id, bestDate: best.start_time, bestS: best.duration_s, runs: others.length, rows };
}
