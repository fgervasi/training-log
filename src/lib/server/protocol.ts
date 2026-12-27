// Vergleich eines Intervalllaufs mit den Sollwerten des norwegischen 4×4 (Sollwerte in $lib/protocol-rules).
import { fail, type RequestEvent } from '@sveltejs/kit';
import type { ActivityRow, HrMax, Lap } from '$lib/types';
import { PROTOCOL, workEffort, type WorkEffort } from '$lib/protocol-rules';
import { getDb, getMeta, setMeta } from './db';
import { lapsOf, intervalHistory, type IntervalRow } from './laps';
import { allPauses, skipDay } from './pauses';

export { PROTOCOL, PROTOCOL_TEXT, workEffort } from '$lib/protocol-rules';

export type Verdict4x4 = 'erreicht' | 'teilweise' | 'zu locker';

export interface IntervalCheck {
  n: number | null;
  duration_s: number;
  avg_hr: number | null;
  max_hr: number | null;
  avg_speed: number | null;
  pct: number | null;
  inside: number;
  above: number;
  below: number;
  tailShare: number | null;
  rec: { avg_hr: number | null; avg_speed: number | null; duration_s: number } | null;
}

export interface Check4x4 {
  hrMax: number;
  hrMaxOwn: boolean;
  lo: number;
  hi: number;
  recHi: number;
  intervals: IntervalCheck[];
  flags: string[];
  verdict: Verdict4x4;
  zoneS: number;
  aboveS: number;
  workHr: number | null;
  recHr: number | null;
  gap: number | null;
  workPct: number | null;
  workSpeed: number | null;
  recSpeed: number | null;
}

export interface IntervalRef {
  hr: number | null;
  speed: number | null;
  count: number;
  best: { speed: number; hr: number } | null;
}
/** Referenzwerte je Intervall-Nummer */
export type RouteRefs = Record<number, IntervalRef>;

const mean = (v: number[]): number | null => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null);
const nums = (v: (number | null | undefined)[]): number[] => v.filter((x): x is number => !!x);

/** HFmax: eigener Wert aus den Einstellungen, sonst Schätzung aus dem höchsten Lauf-Puls */
export function hrMax(): HrMax | null {
  const own = Number(getMeta('hr_max'));
  if (own > 0) return { value: own, own: true };
  const est = getDb().prepare<[], { m: number | null }>("SELECT MAX(max_hr) AS m FROM activity WHERE type = 'run'").get()?.m;
  return est ? { value: est, own: false } : null;
}

export function setHrMax(v: number | null): void {
  setMeta('hr_max', v ? String(Math.round(v)) : '');
}

/** Liefert eine Bewertung, wenn der Lauf ein Intervalltraining mit mindestens 3 Belastungsrunden ist */
export function check4x4(activityId: number, laps: Lap[] = lapsOf(activityId), hm: HrMax | null = hrMax(), refs: RouteRefs | null = null): Check4x4 | null {
  const work = laps.filter((l) => l.work);
  if (work.length < 3 || !hm) return null;
  const lo = Math.round(hm.value * PROTOCOL.workLow), hi = Math.round(hm.value * PROTOCOL.workHigh), recHi = Math.round(hm.value * PROTOCOL.recHigh);
  const pts = getDb().prepare<[number], { t: number; hr: number }>('SELECT t, hr FROM run_point WHERE activity_id = ? AND hr IS NOT NULL ORDER BY t').all(activityId);

  // Sekunden unter, im und über dem Zielbereich; optional nur ab Zeitpunkt from
  const inZone = (l: Lap, from = l.start_t) => {
    const r = { below: 0, inside: 0, above: 0 };
    const p = pts.filter((q) => q.t >= l.start_t && q.t < l.start_t + l.duration_s);
    for (let i = 1; i < p.length; i++) {
      if (p[i].t <= from) continue;
      const dt = Math.min(10, p[i].t - Math.max(p[i - 1].t, from));
      r[p[i].hr < lo ? 'below' : p[i].hr > hi ? 'above' : 'inside'] += dt;
    }
    return r;
  };

  const intervals: IntervalCheck[] = work.map((l) => {
    const z = inZone(l), tail = inZone(l, l.start_t + l.duration_s - PROTOCOL.tailS);
    const tailTot = tail.below + tail.inside + tail.above;
    // Erholung: die Runde direkt nach der Belastung
    const rec = laps.find((x) => x.idx === l.idx + 1 && (x.intensity === 'recovery' || x.intensity === 'rest'));
    return {
      n: l.n, duration_s: l.duration_s, avg_hr: l.avg_hr, max_hr: l.max_hr, avg_speed: l.avg_speed,
      pct: l.avg_hr ? l.avg_hr / hm.value : null, inside: z.inside, above: z.above, below: z.below,
      tailShare: tailTot ? (tail.inside + tail.above) / tailTot : null,
      rec: rec ? { avg_hr: rec.avg_hr, avg_speed: rec.avg_speed, duration_s: rec.duration_s } : null
    };
  });

  // Hinweis auf Messfehler am Handgelenk: Puls viel höher als sonst im selben Intervall, ohne schneller zu sein.
  // (Ein Vergleich innerhalb der Einheit taugt nicht: Die Intervalle liegen an festen Stellen der Strecke, das Gelände prägt das Tempo.)
  const flags: string[] = [];
  for (const iv of intervals) {
    const r = iv.n != null ? refs?.[iv.n] : undefined;
    if (r && r.count >= 5 && r.hr != null && r.speed != null && iv.avg_hr && iv.avg_speed && iv.avg_hr > r.hr + 18 && iv.avg_speed <= r.speed * 1.05)
      flags.push(`Intervall ${iv.n}: Ø ${Math.round(iv.avg_hr)} bpm, sonst ${Math.round(r.hr)} bpm bei gleichem Tempo (Pulsmesser auf Schrittfrequenz eingerastet?)`);
  }

  const inside = intervals.reduce((s, i) => s + i.inside + i.above, 0);
  const above = intervals.reduce((s, i) => s + i.above, 0);
  const workHr = mean(nums(intervals.map((i) => i.avg_hr)));
  const recHr = mean(nums(intervals.map((i) => i.rec?.avg_hr)));
  const workSp = mean(nums(intervals.map((i) => i.avg_speed)));
  const recSp = mean(nums(intervals.map((i) => i.rec?.avg_speed)));
  const verdict: Verdict4x4 = inside >= PROTOCOL.goodS ? 'erreicht' : inside >= PROTOCOL.partS ? 'teilweise' : 'zu locker';
  return {
    hrMax: hm.value, hrMaxOwn: hm.own, lo, hi, recHi, intervals, flags, verdict,
    zoneS: inside, aboveS: above, workHr, recHr, gap: workHr != null && recHr != null ? workHr - recHr : null,
    workPct: workHr ? workHr / hm.value : null, workSpeed: workSp, recSpeed: recSp
  };
}

/** Median von Puls und Tempo je Intervall über alle Intervallläufe einer Route (Referenz für die Plausibilität) */
export function routeRefs(routeId: number | null | undefined): RouteRefs | null {
  if (!routeId) return null;
  const med = (v: (number | null)[]): number | null => { const a = v.filter((x): x is number => x != null).sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] : null; };
  const by: Record<number, IntervalRow[]> = {};
  for (const r of intervalHistory(routeId)) (by[r.n] ??= []).push(r);
  return Object.fromEntries(Object.entries(by).map(([n, rows]): [string, IntervalRef] => {
    const hr = med(rows.map((r) => r.avg_hr)), speed = med(rows.map((r) => r.avg_speed));
    // schnellstes Intervall mit plausiblem Puls (für den Tipp «dein schnellstes dort»)
    const best = rows
      .filter((r): r is IntervalRow & { avg_speed: number; avg_hr: number } => !!r.avg_speed && !!r.avg_hr && hr != null && r.avg_hr <= hr + 18)
      .sort((a, b) => b.avg_speed - a.avg_speed)[0];
    return [n, { hr, speed, count: rows.length, best: best ? { speed: best.avg_speed, hr: best.avg_hr } : null }];
  }));
}

export interface IntervalRun extends Pick<ActivityRow, 'id' | 'start_time' | 'local_date'> {
  check: Check4x4;
  effort: WorkEffort | null;
  work: Pick<Lap, 'n' | 'avg_hr' | 'avg_speed'>[];
  /** während oder kurz nach einer Pause: zählt nicht in Tendenzen */
  paused: boolean;
  /** null, wenn das Workout vor dem Auslaufen beendet wurde */
  cooldownS: number | null;
  /** Dauer ohne Auslaufen */
  trainingS: number;
}

/** Alle Intervallläufe einer Route, älteste zuerst: Bewertung, Tempo in den Belastungen und Auslaufen */
export function intervalRuns(routeId: number): IntervalRun[] {
  const hm = hrMax(), refs = routeRefs(routeId), skip = skipDay(allPauses());
  return getDb().prepare<[number], Pick<ActivityRow, 'id' | 'start_time' | 'local_date'>>("SELECT id, start_time, local_date FROM activity WHERE type = 'run' AND route_id = ? ORDER BY start_time").all(routeId).flatMap((a) => {
    const laps = lapsOf(a.id), check = check4x4(a.id, laps, hm, refs), work = laps.filter((l) => l.work);
    if (!check) return [];
    const sum = (cool: boolean): number => laps.filter((l) => (l.intensity === 'cooldown') === cool).reduce((s, l) => s + l.duration_s, 0);
    return [{ ...a, check, effort: workEffort(work), work: work.map(({ n, avg_hr, avg_speed }) => ({ n, avg_hr, avg_speed })), paused: skip(a.local_date), cooldownS: sum(true) || null, trainingS: sum(false) }];
  });
}

/** Formular-Aktion zum Speichern der HFmax (wird von mehreren Seiten genutzt) */
export async function hrMaxAction({ request }: RequestEvent) {
  const f = await request.formData();
  const v = Number(String(f.get('hr_max') || '').trim());
  if (f.get('reset')) { setHrMax(null); return { hrMaxSaved: true }; }
  if (!(v >= 120 && v <= 230)) return fail(400, { hrMaxError: 'HFmax zwischen 120 und 230 angeben' });
  setHrMax(v);
  return { hrMaxSaved: true };
}
