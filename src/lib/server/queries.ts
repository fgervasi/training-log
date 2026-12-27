import type { ExerciseLabels, RunPoint } from '$lib/types';
import { getDb } from './db';
import { prettyExercise } from '$lib/format';

/** Anzeigename je Garmin-Übung: eigener Name > Notion-Übung > Garmin-Name */
export function exerciseLabels(): ExerciseLabels {
  const db = getDb();
  const rows = db.prepare<[], { exercise: string; garmin: string | null; category: string | null; label: string | null; notion: string | null; notion_page_id: string | null }>(`SELECT s.exercise, MAX(s.exercise_name) AS garmin, MAX(s.category) AS category, m.label, p.title AS notion, m.notion_page_id
    FROM strength_set s LEFT JOIN exercise_map m ON m.exercise = s.exercise LEFT JOIN notion_page p ON p.id = m.notion_page_id
    GROUP BY s.exercise`).all();
  const labels: ExerciseLabels = {};
  for (const r of rows) {
    const garmin = prettyExercise(r.garmin ?? r.category);
    labels[r.exercise] = { label: r.label || r.notion || garmin, garmin, notion: r.notion, mapped: !!(r.label || r.notion_page_id) };
  }
  // dieselben Namen für die Notion-Übung selbst (Schlüssel der Kraft-Auswertung, siehe strength.ts)
  for (const p of db.prepare<[], { id: string; title: string | null }>("SELECT id, title FROM notion_page WHERE db = 'uebungen'").all()) {
    const own = rows.find((r) => r.notion_page_id === p.id && r.label)?.label;
    labels[p.id] = { label: own || p.title || 'Unbekannte Übung', garmin: rows.filter((r) => r.notion_page_id === p.id).map((r) => prettyExercise(r.garmin ?? r.category)).join(', '), notion: p.title, mapped: true };
  }
  return labels;
}

/** Montag der Woche (YYYY-MM-DD) zu einem lokalen Datum */
export function weekOf(localDate: string): string {
  const d = new Date(localDate + 'T12:00:00Z');
  const wd = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - wd);
  return d.toISOString().slice(0, 10);
}

/** Punkte für den Client ausdünnen: ungefähr alle `step` Meter */
export function thinPoints<P extends { dist_m: number | null }>(points: P[], step = 10): P[] {
  const out: P[] = [];
  let last = -Infinity;
  for (const p of points) {
    if (p.dist_m == null || p.dist_m - last >= step) { out.push(p); last = p.dist_m ?? last; }
  }
  if (points.length && out[out.length - 1] !== points[points.length - 1]) out.push(points[points.length - 1]);
  return out;
}

export function runPoints(id: number): RunPoint[] {
  return thinPoints(getDb().prepare<[number], RunPoint>('SELECT t, lat, lon, alt_m, hr, speed, dist_m FROM run_point WHERE activity_id = ? ORDER BY t').all(id));
}

/**
 * Zählfehler erkennen, pro Übung:
 * - mehr als 2 Wiederholungen pro Sekunde (über 40 in 20 s) sind körperlich nicht möglich
 * - weit über dem Üblichen: mehr als das Doppelte des Medians und mindestens 8 darüber
 * - weit darunter: weniger als 40 % des Medians (die Uhr hat meist nur einen Teil erfasst)
 * Der Median wird nur aus plausiblen Werten gebildet, damit viele falsche Werte ihn nicht verschieben.
 * Eine Übung gilt als «unzuverlässig gezählt», wenn mehr als ein Drittel der Werte Zählfehler sind,
 * die übrigen Werte stark streuen oder die Uhr weniger als die Hälfte der Intervalle gezählt hat. Sie fliesst dann nicht in Vergleiche und Trends ein.
 */
export const MAX_REPS_PER_S = 2;
const MIN_COUNTED = 0.5;

export interface RepLimit {
  hi: number;
  lo: number;
  med: number | null;
  unreliable: boolean;
}
export type RepLimits = Record<string, RepLimit>;

/** Mindestangaben eines Satzes für die Zählfehler-Erkennung */
export interface RepSet {
  exercise: string;
  reps: number | null;
  duration_s: number | null;
}

/** Satz mit Bewertung der Zählung */
export type MarkedSet<S extends RepSet> = S & {
  bad: boolean;
  badWhy: string | null;
  reps_ok: number | null;
  unreliable: boolean;
};

/** Übliche Wiederholungen je Übung aus den Arbeitsintervallen */
export function repLimits(sets: (RepSet & { round: number | null })[]): RepLimits {
  const total: Record<string, number> = {};
  for (const s of sets) if ((s.round ?? 0) > 0) total[s.exercise] = (total[s.exercise] ?? 0) + 1;
  const rows = sets.filter((s): s is typeof s & { reps: number } => s.reps != null && (s.round ?? 0) > 0).sort((a, b) => a.reps - b.reps);
  const by: Record<string, typeof rows> = {};
  for (const r of rows) (by[r.exercise] ??= []).push(r);
  return Object.fromEntries(Object.entries(by).map(([e, v]): [string, RepLimit] => {
    const cap = (r: (typeof rows)[number]): boolean => r.reps > MAX_REPS_PER_S * Math.max(20, r.duration_s || 20);
    const ok = v.filter((r) => !cap(r)).map((r) => r.reps);
    const med = ok.length ? ok[Math.floor(ok.length / 2)] : null;
    const hi = med != null ? Math.max(med * 2, med + 8) : 0, lo = med != null && med >= 6 ? med * 0.4 : 0;
    const good = ok.filter((x) => x <= hi && x >= lo);
    const bad = v.length - good.length;
    const m = good.length ? good.reduce((a, b) => a + b, 0) / good.length : 0;
    const cv = good.length > 2 && m ? Math.sqrt(good.reduce((a, b) => a + (b - m) ** 2, 0) / good.length) / m : 0;
    return [e, { hi, lo, med, unreliable: total[e] >= 6 && (v.length / total[e] < MIN_COUNTED || bad / v.length > 1 / 3 || cv > 0.5) }];
  }));
}

/** Ergänzt `bad` (vermutlich Zählfehler), `badWhy`, `reps_ok` (Wiederholungen ohne Zählfehler) und `unreliable` (Übung zählt die Uhr schlecht) */
export function markReps<S extends RepSet>(sets: S[], limits: RepLimits): MarkedSet<S>[] {
  return sets.map((s) => {
    const l = limits[s.exercise] as RepLimit | undefined;
    let badWhy: string | null = null;
    if (s.reps != null && l) {
      if (s.reps > MAX_REPS_PER_S * Math.max(20, s.duration_s || 20)) badWhy = 'mehr als 2 Wiederholungen pro Sekunde, nicht möglich';
      else if (l.med != null && s.reps > l.hi) badWhy = `weit über dem Üblichen (sonst etwa ${l.med})`;
      else if (l.med != null && s.reps < l.lo) badWhy = `weit unter dem Üblichen (sonst etwa ${l.med}), vermutlich nur teilweise gezählt`;
    }
    return { ...s, bad: !!badWhy, badWhy, reps_ok: badWhy ? null : s.reps, unreliable: !!l?.unreliable };
  });
}
