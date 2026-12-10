// Runden (Laps) und Intervalle eines Laufs
import type { ActivityRow, Lap, LapRow } from '$lib/types';
import { getDb } from './db';

export const PHASE: Record<string, string> = { warmup: 'Aufwärmen', active: 'Belastung', interval: 'Belastung', recovery: 'Erholung', rest: 'Pause', cooldown: 'Auslaufen' };
const isWork = (l: Pick<LapRow, 'intensity'>): boolean => l.intensity === 'active' || l.intensity === 'interval';

export interface ZoneTime {
  low: number;
  high: number;
  below: number;
  inside: number;
  above: number;
  share: number | null;
  total: number;
}

export interface IntervalRow {
  id: number;
  start_time: string;
  workout: string | null;
  idx: number;
  intensity: string | null;
  avg_hr: number | null;
  max_hr: number | null;
  avg_speed: number | null;
  duration_s: number;
  distance_m: number | null;
  n: number;
}

/** Runden eines Laufs; Belastungsrunden fortlaufend nummeriert (n) */
export function lapsOf(activityId: number): Lap[] {
  let n = 0;
  return getDb().prepare<[number], LapRow>('SELECT * FROM lap WHERE activity_id = ? ORDER BY idx').all(activityId)
    .map((l) => ({ ...l, work: isWork(l), n: isWork(l) ? ++n : null, phase: (l.intensity && PHASE[l.intensity]) ?? l.intensity ?? 'Runde' }));
}

/** Zeit im Zielpuls-Bereich (aus den Runden mit Pulsvorgabe) */
export function zoneTime(activityId: number, laps: Lap[] = lapsOf(activityId)): ZoneTime | null {
  const target = laps.filter((l): l is Lap & { target_hr_low: number; target_hr_high: number } => !!l.target_hr_low && !!l.target_hr_high);
  if (!target.length) return null;
  const pts = getDb().prepare<[number], { t: number; hr: number }>('SELECT t, hr FROM run_point WHERE activity_id = ? AND hr IS NOT NULL ORDER BY t').all(activityId);
  const r = { low: target[0].target_hr_low, high: target[0].target_hr_high, below: 0, inside: 0, above: 0 };
  for (const l of target) {
    const inLap = pts.filter((p) => p.t >= l.start_t && p.t < l.start_t + l.duration_s);
    for (let i = 1; i < inLap.length; i++) {
      const dt = Math.min(10, inLap[i].t - inLap[i - 1].t), hr = inLap[i].hr;
      r[hr < l.target_hr_low ? 'below' : hr > l.target_hr_high ? 'above' : 'inside'] += dt;
    }
  }
  const tot = r.below + r.inside + r.above;
  return { ...r, share: tot ? r.inside / tot : null, total: tot };
}

/** Belastungsintervalle aller Läufe einer Route (für den Verlauf je Intervall) */
export function intervalHistory(routeId: number): IntervalRow[] {
  const rows = getDb().prepare<[number], Omit<IntervalRow, 'n'>>(`SELECT a.id, a.start_time, a.workout, l.idx, l.intensity, l.avg_hr, l.max_hr, l.avg_speed, l.duration_s, l.distance_m
    FROM activity a JOIN lap l ON l.activity_id = a.id WHERE a.type = 'run' AND a.route_id = ? ORDER BY a.start_time, l.idx`).all(routeId);
  const out: IntervalRow[] = [];
  let cur: number | null = null, n = 0;
  for (const r of rows) {
    if (!cur || cur !== r.id) { cur = r.id; n = 0; }
    if (r.intensity === 'active' || r.intensity === 'interval') out.push({ ...r, n: ++n });
  }
  // nur Läufe mit mehreren Intervallen (Intervalltraining), nicht Dauerläufe mit einer Belastungsrunde
  const per: Record<number, number> = {};
  for (const r of out) per[r.id] = Math.max(per[r.id] ?? 0, r.n);
  return out.filter((r) => per[r.id] >= 3);
}

/** Zeit im Zielbereich für alle Läufe einer Route */
export function zoneHistory(routeId: number) {
  return getDb().prepare<[number], Pick<ActivityRow, 'id' | 'start_time'>>("SELECT id, start_time FROM activity WHERE type = 'run' AND route_id = ? ORDER BY start_time").all(routeId)
    .map((a) => ({ ...a, zone: zoneTime(a.id) }))
    .filter((a): a is typeof a & { zone: ZoneTime } => !!a.zone && a.zone.total > 300);
}
