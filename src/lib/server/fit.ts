// FIT-Dateien mit dem offiziellen Garmin-SDK lesen.
import { Decoder, Stream, Profile } from '@garmin/fitsdk';
import type { ActivityType } from '$lib/types';

const SEMI = 180 / 2 ** 31;
const WARMUP_MIN_S = 30;       // aktive Sätze länger als 30 s gelten als Aufwärmen …
const WARMUP_RATIO = 1.5;      // … ausser die Einheit hat längere Intervalle (z. B. 40/20): dann ab dem 1,5-Fachen des üblichen Satzes

// Das SDK typisiert Aufzählungen als Zahlen. Mit convertTypesToStrings und convertDateTimesToDates
// kommen sie aber als Strings bzw. Dates an, darum hier eigene, schmale Typen der genutzten Felder.
interface FitSession {
  startTime: Date;
  sport?: string;
  totalTimerTime?: number;
  totalDistance?: number;
  avgHeartRate?: number;
  maxHeartRate?: number;
  totalAscent?: number;
  enhancedAvgSpeed?: number;
  avgSpeed?: number;
  totalTrainingEffect?: number;
}
interface FitRecord {
  timestamp: Date;
  positionLat?: number;
  positionLong?: number;
  enhancedAltitude?: number;
  altitude?: number;
  heartRate?: number;
  enhancedSpeed?: number;
  speed?: number;
  distance?: number;
}
interface FitSet {
  setType?: string;
  startTime: Date;
  duration?: number;
  repetitions?: number;
  category?: string | string[];
  categorySubtype?: number | number[];
}
interface FitLap {
  startTime: Date;
  wktStepIndex?: number;
  intensity?: string;
  totalTimerTime?: number;
  totalDistance?: number;
  avgHeartRate?: number;
  maxHeartRate?: number;
  enhancedAvgSpeed?: number;
  avgSpeed?: number;
  totalAscent?: number;
}
interface FitWorkoutStep {
  intensity?: string;
  targetType?: string;
  customTargetValueLow?: number;
  customTargetValueHigh?: number;
}
interface FitMessages {
  sessionMesgs?: FitSession[];
  recordMesgs?: FitRecord[];
  setMesgs?: FitSet[];
  lapMesgs?: FitLap[];
  workoutMesgs?: { wktName?: string }[];
  workoutStepMesgs?: FitWorkoutStep[];
}

export interface ParsedSession {
  start_time: Date;
  duration_s: number | null;
  distance_m: number | null;
  avg_hr: number | null;
  max_hr: number | null;
  ascent_m: number | null;
  avg_speed: number | null;
  training_effect: number | null;
  workout: string | null;
}
export interface ParsedPoint {
  t: number;
  lat: number;
  lon: number;
  alt_m: number | null;
  hr: number | null;
  speed: number | null;
  dist_m: number | null;
}
export interface ParsedSet {
  idx: number;
  round: number;
  pos: number | null;
  start_time: string;
  duration_s: number;
  exercise: string;
  category: string;
  exercise_name: string | null;
  reps: number | null;
  avg_hr: number | null;
  max_hr: number | null;
}
export interface ParsedLap {
  idx: number;
  intensity: string | null;
  step_index: number | null;
  start_t: number;
  duration_s: number | null;
  distance_m: number | null;
  start_dist: number;
  avg_hr: number | null;
  max_hr: number | null;
  avg_speed: number | null;
  ascent_m: number | null;
  target_hr_low: number | null;
  target_hr_high: number | null;
}
export type ParsedRun = { type: 'run'; session: ParsedSession; points: ParsedPoint[]; laps: ParsedLap[] };
export type ParsedTabata = { type: 'tabata'; session: ParsedSession; sets: ParsedSet[] };
export type ParsedActivity = ParsedRun | ParsedTabata;
export type { ActivityType };

export function exerciseName(category: string, subtype: number): string | null {
  const table = Profile.types[`${category}ExerciseName`];
  return (table && table[subtype]) || null;
}

export function parseFit(buffer: Buffer): ParsedActivity | null {
  const stream = Stream.fromBuffer(buffer);
  const decoder = new Decoder(stream);
  if (!decoder.isFIT()) return null;
  const messages = decoder.read({
    convertTypesToStrings: true,
    convertDateTimesToDates: true,
    applyScaleAndOffset: true,
    expandComponents: true,
    mergeHeartRates: true
  }).messages as unknown as FitMessages;
  const s = messages.sessionMesgs?.[0];
  if (!s) return null;
  const records = messages.recordMesgs || [];
  const start = s.startTime;
  const session: ParsedSession = {
    start_time: start,
    duration_s: s.totalTimerTime ?? null,
    distance_m: s.totalDistance || null,
    avg_hr: s.avgHeartRate ?? null,
    max_hr: s.maxHeartRate ?? null,
    ascent_m: s.totalAscent ?? null,
    avg_speed: s.enhancedAvgSpeed || s.avgSpeed || null,
    training_effect: s.totalTrainingEffect ?? null,
    workout: messages.workoutMesgs?.[0]?.wktName?.trim() || null
  };

  if (s.sport === 'running') {
    const points: ParsedPoint[] = [];
    for (const r of records) {
      if (r.positionLat == null || r.positionLong == null) continue;
      points.push({
        t: (r.timestamp.getTime() - start.getTime()) / 1000,
        lat: r.positionLat * SEMI,
        lon: r.positionLong * SEMI,
        alt_m: r.enhancedAltitude ?? r.altitude ?? null,
        hr: r.heartRate ?? null,
        speed: r.enhancedSpeed ?? r.speed ?? null,
        dist_m: r.distance ?? null
      });
    }
    if (points.length < 30) return null;
    return { type: 'run', session, points, laps: buildLaps(messages, start, points) };
  }

  const setMesgs = messages.setMesgs || [];
  if ((s.sport === 'hiit' || s.sport === 'training') && setMesgs.some((m) => m.setType === 'active')) {
    return { type: 'tabata', session, sets: buildSets(setMesgs, records) };
  }
  return null;
}

const SEGMENT_GAP_S = 40;      // längere Pause zwischen zwei Intervallen = neuer Abschnitt (z. B. Zirkel -> Kraftblock)

/**
 * Teilt eine Folge von Übungen in Runden: Eine Runde beginnt, wenn die erste Übung wiederkommt.
 * Hängt an eine Runde mehr an als in der ersten Runde (z. B. danach noch 2 × Curl), wird der Rest
 * als eigene Folge behandelt.
 */
export function splitRounds<T extends { exercise: string }>(seq: T[]): T[][] {
  if (!seq.length) return [];
  const first = seq[0];
  const rounds: T[][] = [];
  let cur: T[] = [];
  seq.forEach((item, i) => {
    if (i > 0 && item.exercise === first.exercise && seq[i - 1].exercise !== first.exercise) { rounds.push(cur); cur = []; }
    cur.push(item);
  });
  rounds.push(cur);
  const base = rounds[0].map((x) => x.exercise);
  const out = [rounds[0]];
  for (const r of rounds.slice(1)) {
    const prefixMatches = r.length > base.length && base.every((e, i) => r[i].exercise === e);
    if (prefixMatches) { out.push(r.slice(0, base.length)); out.push(...splitRounds(r.slice(base.length))); }
    else out.push(r);
  }
  return out;
}

interface SetItem {
  start_time: string;
  t0: number;
  t1: number;
  duration_s: number;
  warm: boolean;
  exercise: string;
  category: string;
  exercise_name: string | null;
  reps: number | null;
  avg_hr: number | null;
  max_hr: number | null;
  round?: number;
  pos?: number;
}

function buildSets(setMesgs: FitSet[], records: FitRecord[]): ParsedSet[] {
  const hr = records.filter((r) => r.heartRate != null).map((r): [number, number] => [r.timestamp.getTime(), r.heartRate!]);
  const items: SetItem[] = [];
  const durations = setMesgs.filter((m) => m.setType === 'active').map((m) => m.duration ?? 0).sort((a, b) => a - b);
  const warmFrom = Math.max(WARMUP_MIN_S, (durations[Math.floor(durations.length / 2)] ?? 0) * WARMUP_RATIO);
  for (const m of setMesgs) {
    if (m.setType !== 'active') continue;
    const category = Array.isArray(m.category) ? m.category[0] : m.category;
    const sub = Array.isArray(m.categorySubtype) ? m.categorySubtype[0] : m.categorySubtype;
    if (!category || category === 'unknown') continue;
    const st = m.startTime, dur = m.duration ?? 0;
    const t0 = st.getTime(), t1 = t0 + dur * 1000;
    const inSet = hr.filter(([t]) => t >= t0 && t <= t1).map(([, v]) => v);
    items.push({
      start_time: st.toISOString(), t0, t1, duration_s: dur,
      warm: dur > warmFrom || category === 'warmUp',
      exercise: `${category}:${sub ?? ''}`, category,
      exercise_name: sub != null ? exerciseName(category, sub) : null,
      reps: m.repetitions != null && m.repetitions > 0 ? m.repetitions : null,
      avg_hr: inSet.length ? inSet.reduce((a, b) => a + b, 0) / inSet.length : null,
      max_hr: inSet.length ? Math.max(...inSet) : null
    });
  }
  // Arbeitsintervalle in Abschnitte (lange Pause) und diese in Runden teilen
  const segments: SetItem[][] = [];
  let seg: SetItem[] = [], lastEnd: number | null = null;
  for (const it of items) {
    if (it.warm) continue;
    if (lastEnd != null && (it.t0 - lastEnd) / 1000 > SEGMENT_GAP_S) { segments.push(seg); seg = []; }
    seg.push(it); lastEnd = it.t1;
  }
  if (seg.length) segments.push(seg);
  let round = 0;
  for (const s of segments) for (const r of splitRounds(s)) { round++; r.forEach((it, pos) => { it.round = round; it.pos = pos; }); }

  return items.map((it, idx) => ({
    idx, round: it.warm ? 0 : it.round!, pos: it.warm ? null : it.pos!,
    start_time: it.start_time, duration_s: it.duration_s, exercise: it.exercise, category: it.category,
    exercise_name: it.exercise_name, reps: it.reps, avg_hr: it.avg_hr, max_hr: it.max_hr
  }));
}

/** Nur die Sätze neu berechnen (für die Neuverarbeitung gespeicherter FIT-Dateien) */
export function parseSets(buffer: Buffer): ParsedSet[] | null {
  const res = parseFit(buffer);
  return res?.type === 'tabata' ? res.sets : null;
}

/** Runden (Laps) eines Laufs mit Phase aus dem Garmin-Workout und ggf. Zielpuls */
function buildLaps(messages: FitMessages, start: Date, points: ParsedPoint[]): ParsedLap[] {
  const steps = messages.workoutStepMesgs || [];
  const bpm = (v: number | undefined): number | null => (v != null && v > 40 && v < 230 ? v : null);
  const distAt = (t: number): number => { let d: number | null = null; for (const p of points) { if (p.t > t) break; d = p.dist_m; } return d ?? 0; };
  return (messages.lapMesgs || []).map((l, idx) => {
    const step = l.wktStepIndex != null ? steps[l.wktStepIndex] : null;
    const hrTarget = step?.targetType === 'heartRate';
    const t0 = (l.startTime.getTime() - start.getTime()) / 1000;
    return {
      idx, intensity: l.intensity ?? step?.intensity ?? null, step_index: l.wktStepIndex ?? null,
      start_t: t0, duration_s: l.totalTimerTime ?? null, distance_m: l.totalDistance ?? null,
      start_dist: distAt(t0), avg_hr: l.avgHeartRate ?? null, max_hr: l.maxHeartRate ?? null,
      avg_speed: l.enhancedAvgSpeed ?? l.avgSpeed ?? null, ascent_m: l.totalAscent ?? null,
      target_hr_low: hrTarget ? bpm(step?.customTargetValueLow) : null, target_hr_high: hrTarget ? bpm(step?.customTargetValueHigh) : null
    };
  });
}

/** Nur Runden und Workout-Name neu berechnen (Neuverarbeitung gespeicherter Läufe) */
export function parseRunExtras(buffer: Buffer): { laps: ParsedLap[]; workout: string | null } | null {
  const res = parseFit(buffer);
  return res?.type === 'run' ? { laps: res.laps, workout: res.session.workout } : null;
}
