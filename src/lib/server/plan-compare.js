// Kraftpläne vergleichen. Die Pläne enthalten verschiedene Übungen, darum zählt nicht die absolute Zahl der
// Wiederholungen, sondern der Fortschritt innerhalb des Plans: erste 3 Einheiten gegen letzte 3, je Übung.
import { getDb } from './db.js';
import { markReps, repLimits, exerciseLabels } from './queries.js';

const mean = (v) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null);
const median = (v) => { const a = [...v].sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] : null; };
export const MIN_SESSIONS = 8;   // darunter ist der Vergleich wenig aussagekräftig
const UP = 1.1, DOWN = 0.9;      // je Übung: ±10 % ist mehr als die normale Schwankung

/**
 * plans: [{ id, title, range }], planOf: Map(activityId -> planId), tabata: [{ id, local_date }] chronologisch
 */
export function comparePlans(plans, planOf, tabata) {
  const db = getDb(), limits = repLimits(), labels = exerciseLabels();
  const setsOf = db.prepare('SELECT activity_id, exercise, round, reps, duration_s FROM strength_set WHERE round > 0 AND activity_id = ?');
  const out = [];
  for (const p of plans) {
    const sessions = tabata.filter((a) => planOf.get(a.id) === p.id);
    if (sessions.length < 4) continue;
    const order = new Map(sessions.map((a, i) => [a.id, i]));
    const dayOf = new Map(sessions.map((a) => [a.id, new Date(a.local_date + 'T12:00:00Z').getTime() / 864e5]));
    // Ø Wiederholungen pro Übung und Einheit, ohne Zählfehler und unzuverlässig gezählte Übungen
    const per = {};
    for (const a of sessions) for (const s of markReps(setsOf.all(a.id), limits)) {
      if (s.reps_ok == null || s.unreliable) continue;
      ((per[s.exercise] ??= {})[a.id] ??= []).push(s.reps_ok);
    }
    const exercises = Object.entries(per).map(([e, bySess]) => {
      const ordered = Object.entries(bySess).sort((x, y) => order.get(+x[0]) - order.get(+y[0]));
      const avgs = ordered.map(([, v]) => mean(v)), days = ordered.map(([id]) => dayOf.get(+id));
      if (avgs.length < 4) return null;
      const k = Math.min(3, Math.floor(avgs.length / 2));
      const first = mean(avgs.slice(0, k)), last = mean(avgs.slice(-k));
      const ratio = first ? last / first : null;
      // Fortschritt pro 4 Wochen: Zeitabstand zwischen der Mitte der ersten und der letzten k Einheiten, aufs Tempo umgerechnet
      const span = mean(days.slice(-k)) - mean(days.slice(0, k));
      const per4w = ratio && span >= 14 ? Math.pow(ratio, 28 / span) - 1 : null;
      return { exercise: e, label: labels[e]?.label ?? e, sessions: avgs.length, first, last, ratio, spanDays: span, per4w };
    }).filter((x) => x?.ratio != null).sort((a, b) => b.ratio - a.ratio);
    const firstDate = sessions[0].local_date, lastDate = sessions.at(-1).local_date;
    const weeks = Math.max(1, (new Date(lastDate) - new Date(firstDate)) / 6048e5 + 1);
    out.push({
      id: p.id, title: p.title, n: sessions.length, firstDate, lastDate, perWeek: sessions.length / weeks,
      progress: exercises.length ? median(exercises.map((x) => x.ratio)) - 1 : null,
      per4w: exercises.some((x) => x.per4w != null) ? median(exercises.filter((x) => x.per4w != null).map((x) => x.per4w)) : null,
      up: exercises.filter((x) => x.ratio >= UP).length, down: exercises.filter((x) => x.ratio <= DOWN).length,
      exercises, enough: sessions.length >= MIN_SESSIONS && exercises.length >= 3
    });
  }
  // Übungen, die in mehreren Plänen vorkommen: direkter Vergleich
  const byEx = {};
  for (const p of out) for (const x of p.exercises) (byEx[x.exercise] ??= { exercise: x.exercise, label: x.label, plans: {} }).plans[p.id] = x;
  const shared = Object.values(byEx).filter((x) => Object.keys(x.plans).length >= 2).sort((a, b) => a.label.localeCompare(b.label));
  // Rangfolge nach Fortschritt pro 4 Wochen, damit kurze und lange Pläne vergleichbar sind
  const ranked = out.filter((p) => p.enough && p.per4w != null).sort((a, b) => b.per4w - a.per4w);
  return { plans: out.sort((a, b) => b.firstDate.localeCompare(a.firstDate)), shared, best: ranked[0] ?? null, ranked };
}
