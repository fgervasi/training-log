// Daten der Startseite: letzte Einheit im Vergleich mit gleichen Einheiten, laufende Woche
import type { ActivityRow, ActivityType, PauseRow, Status, Verdict } from '$lib/types';
import { fmtDur, fmtPace } from '$lib/format';
import { workEffort } from '$lib/protocol-rules';
import { getDb } from './db';
import { sessionVerdicts } from './feedback';
import { lapsOf } from './laps';
import { allPauses, pauseOn } from './pauses';
import { weekOf } from './queries';
import { perExercise, strengthSessions } from './strength';
import { WEEKLY } from './targets';

const SAME = 6;   // so viele gleiche Einheiten zeigt der Vergleich, die letzte inbegriffen

/** Einheit im Vergleich; share = Lage zwischen schwächstem (0) und bestem Wert (1), höher ist immer besser */
export interface ComparePoint { id: number; date: string; text: string; share: number }
export interface LatestInterval { n: number | null; hr: number | null; pace: string; slope: string | null }

export interface LatestSession {
  id: number;
  type: ActivityType;
  start_time: string;
  label: string;
  verdict: Verdict | null;
  intervals: LatestInterval[];
  compare: { title: string; points: ComparePoint[] } | null;
}

export interface WeekDay {
  date: string;
  today: boolean;
  pause: PauseRow | null;
  acts: { id: number; type: ActivityType; label: string; status: Status; title: string }[];
}

const kindOf = (a: Pick<ActivityRow, 'type' | 'workout'>) => WEEKLY.find((w) => w.match(a));
const labelOf = (a: Pick<ActivityRow, 'type' | 'workout'>): string => kindOf(a)?.one ?? (a.type === 'run' ? 'Lauf' : 'Kraft');
const mean = (v: number[]): number => v.reduce((a, b) => a + b, 0) / v.length;

/** Lage zwischen schwächstem und bestem Wert dieser Einheiten */
function scaled(rows: { id: number; date: string; text: string; value: number }[]): ComparePoint[] {
  const v = rows.map((r) => r.value), lo = Math.min(...v), hi = Math.max(...v);
  return rows.map(({ value, ...r }) => ({ ...r, share: hi > lo ? (value - lo) / (hi - lo) : 0.5 }));
}

/** Kraft: jede Übung im Verhältnis zu ihrem Schnitt in diesen Einheiten, damit verschiedene Übungen vergleichbar sind */
function strengthLevels(ids: number[]): Map<number, number> {
  const per = new Map(strengthSessions().filter((s) => ids.includes(s.id)).map((s) => [s.id, perExercise(s)]));
  const usual = (e: string): number => mean([...per.values()].flatMap((m) => m.get(e)?.level ?? []));
  return new Map([...per].filter(([, m]) => m.size).map(([id, m]) => [id, mean([...m].map(([e, v]) => v.level / usual(e)))]));
}

function compare(a: ActivityRow): LatestSession['compare'] {
  const same = getDb().prepare<[string, string], ActivityRow>('SELECT * FROM activity WHERE type = ? AND start_time <= ? ORDER BY start_time DESC LIMIT 60').all(a.type, a.start_time)
    .filter((x) => kindOf(x)?.key === kindOf(a)?.key && (a.type !== 'run' || x.route_id === a.route_id));
  const base = (x: ActivityRow) => ({ id: x.id, date: x.local_date });
  const result = (title: string, rows: Parameters<typeof scaled>[0]) => (rows.length > 1 ? { title, points: scaled(rows.slice(0, SAME).reverse()) } : null);
  if (a.type !== 'run') {
    const list = same.slice(0, SAME), level = strengthLevels(list.map((x) => x.id));
    return result('Leistung gegenüber dem Schnitt dieser Einheiten', list.flatMap((x) => {
      const v = level.get(x.id);
      if (v == null) return [];
      const d = Math.round((v - 1) * 100);
      return [{ ...base(x), value: v, text: `${d > 0 ? '+' : d < 0 ? '−' : '±'}${Math.abs(d)} %` }];
    }));
  }
  if (kindOf(a)?.key === 'n4x4') {
    return result('Tempo in den Belastungen, pro km', same.flatMap((x) => {
      const e = workEffort(lapsOf(x.id).filter((l) => l.work));
      return e ? [{ ...base(x), value: e.speed, text: fmtPace(e.speed) }] : [];
    }));
  }
  return result('Zeit auf dieser Strecke', same.filter((x) => x.duration_s).map((x) => ({ ...base(x), value: -x.duration_s!, text: fmtDur(x.duration_s) })));
}

/** Höhe am Anfang und Ende einer Belastung: bergauf, bergab oder flach (ab 1 % mittlerer Steigung) */
export function slopeOf(activityId: number, from: number, to: number): string | null {
  const p = getDb().prepare<[number, number, number], { alt_m: number; dist_m: number }>('SELECT alt_m, dist_m FROM run_point WHERE activity_id = ? AND t BETWEEN ? AND ? AND alt_m IS NOT NULL AND dist_m IS NOT NULL ORDER BY t').all(activityId, from, to);
  const a = p[0], b = p[p.length - 1];
  if (!a || !b || b.dist_m - a.dist_m < 100) return null;
  const s = (b.alt_m - a.alt_m) / (b.dist_m - a.dist_m);
  return s >= 0.01 ? 'bergauf' : s <= -0.01 ? 'bergab' : 'flach';
}

export function latestSession(): LatestSession | null {
  const a = getDb().prepare<[], ActivityRow>('SELECT * FROM activity ORDER BY start_time DESC LIMIT 1').get();
  if (!a) return null;
  const work = kindOf(a)?.key === 'n4x4' ? lapsOf(a.id).filter((l) => l.work) : [];
  return {
    id: a.id, type: a.type, start_time: a.start_time, label: labelOf(a), verdict: sessionVerdicts()(a), compare: compare(a),
    intervals: work.map((l) => ({ n: l.n, hr: l.avg_hr, pace: fmtPace(l.avg_speed), slope: slopeOf(a.id, l.start_t, l.start_t + l.duration_s) }))
  };
}

export function currentWeek(): WeekDay[] {
  const today = new Date().toISOString().slice(0, 10), monday = weekOf(today), pauses = allPauses(), verdictOf = sessionVerdicts();
  const acts = getDb().prepare<[string], ActivityRow>('SELECT * FROM activity WHERE local_date >= ? ORDER BY start_time').all(monday);
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + i);
    const date = d.toISOString().slice(0, 10);
    return { date, today: date === today, pause: pauseOn(pauses, date), acts: acts.filter((a) => a.local_date === date).map((a) => {
      const v = verdictOf(a);
      return { id: a.id, type: a.type, label: labelOf(a), status: v?.status ?? 'info', title: v?.title ?? '' };
    }) };
  });
}
