// Etappen zum Ziel «10 km in 1 Stunde»: lange Runde stabil unter 1 Stunde, dann länger, dann 10 km auf Zeit.
// Eine erreichte Etappe bleibt erreicht, auch wenn später ein schwächerer Lauf folgt. Zielwerte in targets.ts.
import type { ActivityRow } from '$lib/types';
import { fmtDur, fmtNum, fmtPace } from '$lib/format';
import { getDb, type DB } from './db';
import { median } from '$lib/trend';
import { longRouteId } from './main-routes';
import { allPauses, skipDay } from './pauses';
import { GOALS } from './targets';

export interface Stage {
  title: string;
  goal: string;
  state: 'done' | 'now' | 'next';
  now: string;
}

export interface GoalPath {
  title: string;
  stages: Stage[];
  tip: string;
  /** letzte lange Läufe für die erste Etappe, älteste zuerst */
  recent: { id: number; date: string; time: string; ok: boolean }[];
  routeId: number | null;
}

export interface LongRun extends Pick<ActivityRow, 'id' | 'start_time' | 'local_date' | 'avg_hr'> {
  duration_s: number;
  distance_m: number;
  /** unter 1 Stunde auf der ganzen Runde */
  ok: boolean;
  /** übliche Distanz, Zeit direkt vergleichbar */
  comparable: boolean;
  /** langsame Läufe während oder kurz nach einer Pause zählen nicht */
  counts: boolean;
}

/** Läufe auf der langen Runde, älteste zuerst */
export function longRuns(routeId: number, db: DB = getDb()): LongRun[] {
  const rows = db.prepare<[number], Pick<LongRun, 'id' | 'start_time' | 'local_date' | 'avg_hr' | 'duration_s' | 'distance_m'>>("SELECT id, start_time, local_date, avg_hr, duration_s, distance_m FROM activity WHERE type = 'run' AND route_id = ? AND duration_s > 0 AND distance_m > 0 ORDER BY start_time").all(routeId);
  const usual = median(rows.map((r) => r.distance_m)) ?? 0, skip = skipDay(allPauses());
  return rows.map((r) => {
    const ok = r.duration_s < GOALS.longRoute.targetS && r.distance_m >= usual * (1 - GOALS.longSameDist);
    return { ...r, ok, comparable: Math.abs(r.distance_m / usual - 1) <= GOALS.longSameDist, counts: ok || !skip(r.local_date) };
  });
}

/** Schnellste zusammenhängende Strecke von `dist` Metern innerhalb eines Laufs (aus den GPS-Punkten) */
function bestWindow(db: DB, activityId: number, dist: number): number | null {
  const p = db.prepare<[number], { t: number; dist_m: number }>('SELECT t, dist_m FROM run_point WHERE activity_id = ? AND dist_m IS NOT NULL ORDER BY t').all(activityId);
  let best: number | null = null, j = 0;
  for (let i = 0; i < p.length; i++) {
    while (j < p.length && p[j].dist_m - p[i].dist_m < dist) j++;
    if (j >= p.length) break;
    const t = p[j].t - p[i].t;
    if (best == null || t < best) best = t;
  }
  return best;
}

const km = (m: number): string => `${fmtNum(m / 1000, m % 1000 ? 1 : 0)} km`;

export function goalPath(): GoalPath | null {
  const db = getDb(), routeId = longRouteId(db);
  if (!routeId) return null;
  const { longRoute, tenK, path } = GOALS;

  // 1) lange Runde stabil unter 1 Stunde. Langsame Läufe während oder kurz nach einer Pause zählen nicht dagegen.
  const runs = longRuns(routeId, db).filter((r) => r.counts);
  const hits = (list: typeof runs): number => list.filter((r) => r.ok).length;
  const stable = runs.some((_, i) => i + path.of <= runs.length && hits(runs.slice(i, i + path.of)) >= path.stable);
  const recent = runs.slice(-path.of), dist = runs.length ? runs.reduce((s, r) => s + r.distance_m, 0) / runs.length : 0;

  // 2) Distanz steigern, 3) 10 km auf Zeit
  const longest = db.prepare<[], { d: number | null }>("SELECT MAX(distance_m) d FROM activity WHERE type = 'run'").get()?.d ?? 0;
  const nextStep = path.stepsM.find((s) => longest < s * path.tolerance) ?? null;
  const best10 = db.prepare<[number], { id: number }>("SELECT id FROM activity WHERE type = 'run' AND distance_m >= ?").all(tenK.distanceM)
    .map((a) => bestWindow(db, a.id, tenK.distanceM)).filter((s): s is number => !!s).sort((a, b) => a - b)[0] ?? null;

  const done = [stable, nextStep == null, best10 != null && best10 <= tenK.targetS];
  const current = done.findIndex((d) => !d);
  const texts = [
    { title: 'Stabil unter 1 Stunde', goal: `${fmtNum(dist / 1000, 1)} km, ${path.stable} von ${path.of} aufeinanderfolgenden Läufen`, now: stable ? 'Geschafft' : `Zuletzt ${hits(recent)} von ${recent.length} unter 1 Stunde` },
    { title: 'Länger werden', goal: `${path.stepsM.map((s) => fmtNum(s / 1000, s % 1000 ? 1 : 0)).join(', ')} km, noch ohne Zeitziel`, now: nextStep == null ? 'Geschafft' : `Längster Lauf bisher ${fmtNum(longest / 1000, 1)} km, nächster Schritt ${km(nextStep)}` },
    { title: '10 km unter 1 Stunde', goal: `Tempo ${fmtPace(tenK.distanceM / tenK.targetS)}/km, zuerst auf flacher Strecke`, now: best10 != null ? `Beste 10 km bisher: ${fmtDur(best10)}` : 'Noch keine 10 km am Stück' }
  ];
  const tips = [
    'Lauf die lange Runde weiter im Zielpuls. Wird die Ausdauer besser, fällt die Zeit mit. Du musst nicht jeden langen Lauf auf Zeit laufen.',
    `Häng beim nächsten langen Lauf ein Stück an, bis ${nextStep ? km(nextStep) : '10 km'}. Bleib locker, die Zeit darf über 1 Stunde liegen.`,
    'Probier die 10 km auf einer flachen Strecke. Dort bist du deutlich schneller als auf deiner hügeligen Runde.'
  ];
  return {
    title: `Dein Weg zu ${tenK.label}`, routeId,
    stages: texts.map((s, i) => ({ ...s, state: done[i] ? 'done' : i === current ? 'now' : 'next' })),
    tip: tips[current] ?? 'Ziel erreicht. Zeit für ein neues.',
    recent: recent.map((r) => ({ id: r.id, date: r.local_date, time: fmtDur(r.duration_s), ok: r.ok }))
  };
}
