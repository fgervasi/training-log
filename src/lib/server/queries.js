import { getDb } from './db.js';
import { prettyExercise } from '$lib/format.js';

/** Anzeigename je Garmin-Übung: eigener Name > Notion-Übung > Garmin-Name */
export function exerciseLabels() {
  const db = getDb();
  const rows = db.prepare(`SELECT s.exercise, MAX(s.exercise_name) AS garmin, MAX(s.category) AS category, m.label, p.title AS notion, m.notion_page_id
    FROM strength_set s LEFT JOIN exercise_map m ON m.exercise = s.exercise LEFT JOIN notion_page p ON p.id = m.notion_page_id
    GROUP BY s.exercise`).all();
  return Object.fromEntries(rows.map((r) => [r.exercise, { label: r.label || r.notion || prettyExercise(r.garmin ?? r.category), garmin: prettyExercise(r.garmin ?? r.category), notion: r.notion, mapped: !!(r.label || r.notion_page_id) }]));
}

/** Montag der Woche (YYYY-MM-DD) zu einem lokalen Datum */
export function weekOf(localDate) {
  const d = new Date(localDate + 'T12:00:00Z');
  const wd = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - wd);
  return d.toISOString().slice(0, 10);
}

/** Punkte für den Client ausdünnen: ungefähr alle `step` Meter */
export function thinPoints(points, step = 10) {
  const out = [];
  let last = -Infinity;
  for (const p of points) {
    if (p.dist_m == null || p.dist_m - last >= step) { out.push(p); last = p.dist_m ?? last; }
  }
  if (points.length && out[out.length - 1] !== points[points.length - 1]) out.push(points[points.length - 1]);
  return out;
}

export function runPoints(id) {
  return thinPoints(getDb().prepare('SELECT t, lat, lon, alt_m, hr, speed, dist_m FROM run_point WHERE activity_id = ? ORDER BY t').all(id));
}

/**
 * Zählfehler erkennen, pro Übung:
 * - mehr als 2 Wiederholungen pro Sekunde (über 40 in 20 s) sind körperlich nicht möglich
 * - weit über dem Üblichen: mehr als das Doppelte des Medians und mindestens 8 darüber
 * - weit darunter: weniger als 40 % des Medians (die Uhr hat meist nur einen Teil erfasst)
 * Der Median wird nur aus plausiblen Werten gebildet, damit viele falsche Werte ihn nicht verschieben.
 * Eine Übung gilt als «unzuverlässig gezählt», wenn mehr als ein Drittel der Werte Zählfehler sind
 * oder die übrigen Werte stark streuen. Sie fliesst dann nicht in Vergleiche und Trends ein.
 */
export const MAX_REPS_PER_S = 2;
export function repLimits() {
  const rows = getDb().prepare('SELECT exercise, reps, duration_s FROM strength_set WHERE round > 0 AND reps IS NOT NULL ORDER BY exercise, reps').all();
  const by = {};
  for (const r of rows) (by[r.exercise] ??= []).push(r);
  return Object.fromEntries(Object.entries(by).map(([e, v]) => {
    const cap = (r) => r.reps > MAX_REPS_PER_S * Math.max(20, r.duration_s || 20);
    const ok = v.filter((r) => !cap(r)).map((r) => r.reps);
    const med = ok.length ? ok[Math.floor(ok.length / 2)] : null;
    const hi = med != null ? Math.max(med * 2, med + 8) : 0, lo = med != null && med >= 6 ? med * 0.4 : 0;
    const good = ok.filter((x) => x <= hi && x >= lo);
    const bad = v.length - good.length;
    const m = good.length ? good.reduce((a, b) => a + b, 0) / good.length : 0;
    const cv = good.length > 2 && m ? Math.sqrt(good.reduce((a, b) => a + (b - m) ** 2, 0) / good.length) / m : 0;
    return [e, { hi, lo, med, unreliable: v.length >= 6 && (bad / v.length > 1 / 3 || cv > 0.5) }];
  }));
}

/** Ergänzt `bad` (vermutlich Zählfehler), `badWhy`, `reps_ok` (Wiederholungen ohne Zählfehler) und `unreliable` (Übung zählt die Uhr schlecht) */
export function markReps(sets, limits = repLimits()) {
  return sets.map((s) => {
    const l = limits[s.exercise];
    let badWhy = null;
    if (s.reps != null && l) {
      if (s.reps > MAX_REPS_PER_S * Math.max(20, s.duration_s || 20)) badWhy = 'mehr als 2 Wiederholungen pro Sekunde, nicht möglich';
      else if (l.med != null && s.reps > l.hi) badWhy = `weit über dem Üblichen (sonst etwa ${l.med})`;
      else if (l.med != null && s.reps < l.lo) badWhy = `weit unter dem Üblichen (sonst etwa ${l.med}), vermutlich nur teilweise gezählt`;
    }
    return { ...s, bad: !!badWhy, badWhy, reps_ok: badWhy ? null : s.reps, unreliable: !!l?.unreliable };
  });
}
