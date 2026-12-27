// Krafttraining: Einheiten mit Übungen nach Notion, Gewichten, Umsetzung und Tendenz je Übung.
import type { ActivityRow, StrengthSetRow } from '$lib/types';
import { trend, median } from '$lib/trend';
import { getDb } from './db';
import { planExercises, planForActivity, type PlanPage } from './notion-links';
import { allPauses, skipDay } from './pauses';
import { localDate } from './time';
import { markReps, repLimits, type MarkedSet } from './queries';

/**
 * Schwellen der Kraft-Bewertung, erklärt im README unter «Bewertungsregeln». Annahmen, wo nichts anderes steht.
 */
export const STRENGTH = {
  // Umsetzung: Anteil der üblichen Intervalle; so viele Einheiten braucht es, um das Übliche zu kennen
  complete: 0.95, partly: 0.7, usualFrom: 3,
  // Pause: länger als üblich ab +5 s; eine Verlängerung mehr als üblich ist kein Mangel
  pauseSlackS: 5, extraPauses: 1,
  // Puls: erstes gegen letztes Drittel der Intervalle
  pulseRise: 10,
  // Tendenz je Übung: letzte 6 Einheiten gegen die 6 davor, mindestens 3 je Seite.
  // Aus den Daten: Eine Übung schwankt von Mal zu Mal um etwa 9 %, der Schnitt einer Einheit um 3–5 %.
  sessions: 6, minSessions: 3, up: 1.08, down: 0.92, dayRange: 0.05, minCommon: 3,
  // Abfall von der ersten zur letzten Runde, ab dem es einen Tipp gibt
  dropTip: 0.3, dropMinReps: 4,
  recent: 10,        // so viele Einheiten zählt die Aussage zur Umsetzung
  currentDays: 28    // liegt die letzte Einheit länger zurück, gibt es auf der Startseite keine Tendenz
};
const S = STRENGTH;
const mean = (v: number[]): number => v.reduce((a, b) => a + b, 0) / v.length;

/* ---------- Gewichte ---------- */

export interface WeightRow { id: number; exercise: string; from_date: string; kg: number }

export const allWeights = (): WeightRow[] => getDb().prepare<[], WeightRow>('SELECT * FROM exercise_weight ORDER BY exercise, from_date').all();

/** Gewicht an einem Tag. Vor dem ersten Eintrag gilt dieser: Eine frühere Änderung ist nicht bekannt. */
function weightOn(rows: WeightRow[], date: string): number | null {
  return (rows.filter((r) => r.from_date <= date).at(-1) ?? rows[0])?.kg ?? null;
}

/** Heute gültiges Gewicht einer Übung */
export const currentWeight = (exercise: string): number | null => weightOn(allWeights().filter((w) => w.exercise === exercise), localDate(new Date()));

export function saveWeight(exercise: string, from_date: string, kg: number): void {
  if (!exercise) throw new Error('Übung fehlt');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from_date)) throw new Error('Datum fehlt');
  if (!(kg > 0 && kg <= 300)) throw new Error('Gewicht zwischen 0 und 300 kg eingeben');
  getDb().prepare('INSERT INTO exercise_weight (exercise, from_date, kg) VALUES (?, ?, ?) ON CONFLICT(exercise, from_date) DO UPDATE SET kg = excluded.kg').run(exercise, from_date, kg);
}

export const deleteWeight = (id: number) => getDb().prepare('DELETE FROM exercise_weight WHERE id = ?').run(id);

/* ---------- Einheiten ---------- */

/** Satz; `exercise` ist die Notion-Übung (oder die Garmin-Übung, wenn sie nicht zugeordnet ist) */
export type StrengthSet = MarkedSet<StrengthSetRow & { garmin: string; kg: number | null }>;

export interface StrengthSession extends Pick<ActivityRow, 'id' | 'start_time' | 'local_date' | 'workout' | 'duration_s' | 'avg_hr' | 'max_hr' | 'training_effect'> {
  plan: PlanPage | null;
  sets: StrengthSet[];
  /** Arbeitsintervalle ohne Aufwärmen und Ausklang */
  work: StrengthSet[];
  /** übliche Dauer von Arbeit und Pause in s, auf 5 s gerundet */
  workS: number | null;
  pauseS: number | null;
}

const start = (s: StrengthSetRow): number => Date.parse(s.start_time ?? '') / 1000;
const round5 = (v: number | null): number | null => (v == null ? null : Math.round(v / 5) * 5);
const gapsOf = (work: StrengthSetRow[]): number[] => work.slice(1).map((s, i) => start(s) - start(work[i]) - (work[i].duration_s ?? 0));

/**
 * Die Uhr kennt manche Übungen nicht und braucht denselben Namen zweimal pro Runde. Massgebend ist dann die
 * Reihenfolge in Notion: Passt die Zahl der Übungen einer Runde zum Tabata-Teil des Plans, heisst die zweite
 * Stelle wie im Plan. Zwei gleiche Übungen direkt nacheinander sind die beiden Seiten einer Übung.
 */
function renameRepeated(work: StrengthSetRow[], planned: string[]): Map<number, string> {
  const out = new Map<number, string>();
  const rounds = new Map<number, StrengthSetRow[]>();
  for (const s of work) rounds.set(s.round!, [...(rounds.get(s.round!) ?? []), s]);
  for (const list of rounds.values()) {
    const slots: StrengthSetRow[][] = [];
    for (const s of list) { if (slots.at(-1)?.[0].exercise === s.exercise) slots.at(-1)!.push(s); else slots.push([s]); }
    if (slots.length !== planned.length) continue;
    slots.forEach((slot, i) => {
      const repeated = slots.slice(0, i).some((x) => x[0].exercise === slot[0].exercise);
      if (repeated && !slots.some((x) => x[0].exercise === planned[i])) for (const s of slot) out.set(s.idx, planned[i]);
    });
  }
  return out;
}

/** Alle Krafteinheiten, älteste zuerst */
export function strengthSessions(): StrengthSession[] {
  const db = getDb();
  const map = new Map(db.prepare<[], { exercise: string; id: string }>('SELECT exercise, notion_page_id AS id FROM exercise_map WHERE notion_page_id IS NOT NULL').all().map((m) => [m.exercise, m.id]));
  const weights = new Map<string, WeightRow[]>();
  for (const w of allWeights()) weights.set(w.exercise, [...(weights.get(w.exercise) ?? []), w]);
  const byAct = new Map<number, StrengthSetRow[]>();
  for (const s of db.prepare<[], StrengthSetRow>('SELECT * FROM strength_set ORDER BY activity_id, idx').all()) byAct.set(s.activity_id, [...(byAct.get(s.activity_id) ?? []), s]);
  const plannedOf = new Map<string, string[]>();
  const circuit = (plan: PlanPage | null): string[] => {
    if (!plan) return [];
    if (!plannedOf.has(plan.id)) plannedOf.set(plan.id, planExercises(plan).filter((e) => /tabata/i.test(String(e.mode ?? ''))).map((e) => e.uebungen[0]?.id ?? ''));
    return plannedOf.get(plan.id)!;
  };

  const raw = db.prepare<[], ActivityRow>("SELECT * FROM activity WHERE type = 'tabata' ORDER BY start_time").all().map((a) => {
    const plan = planForActivity(a.local_date, a.workout);
    const named = (byAct.get(a.id) ?? []).map((s) => ({ ...s, garmin: s.exercise, exercise: map.get(s.exercise) ?? s.exercise }));
    const renamed = renameRepeated(named.filter((s) => (s.round ?? 0) > 0), circuit(plan));
    const sets = named.map((s) => { const exercise = renamed.get(s.idx) ?? s.exercise; return { ...s, exercise, kg: weightOn(weights.get(exercise) ?? [], a.local_date) }; });
    const work = sets.filter((s) => (s.round ?? 0) > 0);
    return { a, plan, sets, workS: round5(median(work.map((s) => s.duration_s))), pauseS: round5(median(gapsOf(work))) };
  });
  // Übliche Wiederholungen je Intervalldauer: 30 s ergeben mehr als 20 s und sind kein Zählfehler
  const limits = new Map([...new Set(raw.map((r) => r.workS))].map((w) => [w, repLimits(raw.filter((r) => r.workS === w).flatMap((r) => r.sets))]));
  return raw.map(({ a, plan, sets, workS, pauseS }) => {
    const marked = markReps(sets, limits.get(workS)!);
    return { id: a.id, start_time: a.start_time, local_date: a.local_date, workout: a.workout, duration_s: a.duration_s, avg_hr: a.avg_hr, max_hr: a.max_hr, training_effect: a.training_effect,
      plan, sets: marked, work: marked.filter((s) => (s.round ?? 0) > 0), workS, pauseS };
  });
}

/* ---------- Umsetzung ---------- */

export interface SessionCheck {
  done: number;
  /** übliche Zahl Intervalle mit diesem Plan, null solange unbekannt */
  usual: number | null;
  share: number | null;
  complete: boolean | null;
  extraPauses: number;
  pulseFrom: number | null;
  pulseTo: number | null;
  pulseUp: boolean | null;
}

const longGaps = (s: StrengthSession): number => gapsOf(s.work).filter((g) => g > (s.pauseS ?? 10) + S.pauseSlackS).length;

/** Häufigster Wert; bei Gleichstand der grössere */
function mode(v: number[]): number | null {
  const n = new Map<number, number>();
  for (const x of v) n.set(x, (n.get(x) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0] ?? null;
}

/** Vollständig, Pausen eingehalten, Puls steigend? Das Soll ist das Übliche mit demselben Plan. */
export function checkSession(s: StrengthSession, all: StrengthSession[]): SessionCheck | null {
  if (!s.work.length) return null;
  const peers = all.filter((x) => x.work.length && x.plan?.id === s.plan?.id);
  const usual = peers.length >= S.usualFrom ? mode(peers.map((x) => x.work.length)) : null;
  const usualGaps = median(peers.map(longGaps)) ?? 0;
  const hr = s.work.map((x) => x.avg_hr).filter((x): x is number => !!x), third = Math.floor(hr.length / 3);
  const pulseFrom = third ? mean(hr.slice(0, third)) : null, pulseTo = third ? mean(hr.slice(-third)) : null;
  const share = usual ? s.work.length / usual : null;
  return {
    done: s.work.length, usual, share, complete: share == null ? null : share >= S.complete,
    extraPauses: Math.max(0, longGaps(s) - usualGaps), pulseFrom, pulseTo,
    pulseUp: pulseFrom == null || pulseTo == null ? null : pulseTo - pulseFrom >= S.pulseRise
  };
}

/* ---------- Tendenz je Übung ---------- */

export interface ExerciseStats { reps: number; kg: number | null; level: number; first: number; last: number }

/** Je Übung Ø Wiederholungen pro Intervall. `level` ist die bewegte Last (Wdh. × kg), ohne Gewicht die Wiederholungen. */
export function perExercise(s: StrengthSession): Map<string, ExerciseStats> {
  const by = new Map<string, StrengthSet[]>();
  for (const x of s.work) if (x.reps_ok != null && !x.unreliable) by.set(x.exercise, [...(by.get(x.exercise) ?? []), x]);
  return new Map([...by].map(([e, v]) => {
    const rounds = v.map((x) => x.round!), at = (r: number) => mean(v.filter((x) => x.round === r).map((x) => x.reps_ok!));
    const reps = mean(v.map((x) => x.reps_ok!)), kg = v[0].kg;
    return [e, { reps, kg, level: reps * (kg ?? 1), first: at(Math.min(...rounds)), last: at(Math.max(...rounds)) }];
  }));
}

export interface ExerciseTrend { e: string; prev: number; last: number; kgPrev: number | null; kgLast: number | null; ratio: number; level: number; n: number }

/** Median der letzten Einheiten gegen gleich viele davor, beste zuerst. Nur Einheiten mit der Intervalldauer der letzten. */
export function exerciseTrends(sessions: StrengthSession[]): ExerciseTrend[] {
  const workS = sessions.at(-1)?.workS, by = new Map<string, ExerciseStats[]>();
  for (const s of sessions) if (s.workS === workS) for (const [e, x] of perExercise(s)) by.set(e, [...(by.get(e) ?? []), x]);
  return [...by].flatMap(([e, v]) => {
    const t = trend(v.map((x) => x.level), S.sessions);
    if (!t || !t.prev || t.n < S.minSessions) return [];
    const last = v.slice(-t.n), prev = v.slice(-2 * t.n, -t.n);
    return [{ e, prev: median(prev.map((x) => x.reps))!, last: median(last.map((x) => x.reps))!, kgPrev: prev.at(-1)!.kg, kgLast: last.at(-1)!.kg, ratio: t.last / t.prev, level: t.last, n: t.n }];
  }).sort((a, b) => b.ratio - a.ratio);
}

/** Einheiten, die für Tendenzen zählen: ohne Pausen und die ersten Tage danach */
export function countedSessions(sessions: StrengthSession[]): StrengthSession[] {
  const skip = skipDay(allPauses());
  return sessions.filter((s) => s.work.length && !skip(s.local_date));
}

export const verdictOfRatio = (r: number): 'up' | 'same' | 'down' => (r >= S.up ? 'up' : r <= S.down ? 'down' : 'same');
