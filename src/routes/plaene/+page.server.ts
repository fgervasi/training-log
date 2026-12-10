import type { ActivityRow, ExerciseMapRow, StrengthSetRow } from '$lib/types';
import { getDb, type DB } from '$lib/server/db';
import { strengthPlans, runningPlans, planExercises, planForActivity, stems, type PlanPage } from '$lib/server/notion-links';
import { exerciseLabels, markReps, weekOf } from '$lib/server/queries';
import { lapsOf, zoneTime } from '$lib/server/laps';
import { allPauses, pauseDaysIn } from '$lib/server/pauses';
import { check4x4, hrMax, routeRefs, type RouteRefs } from '$lib/server/protocol';
import { comparePlans } from '$lib/server/plan-compare';
import type { PageServerLoad } from './$types';

const NOT_TRACKED = /warm|massage|foam|stretch|mobil|cool|dehn/i;   // diese Arten erfasst die Uhr nicht als Sätze
const mean = (v: number[]): number | null => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null);
const nums = (v: (number | null)[]): number[] => v.filter((x): x is number => x != null);

type PlanRun = Pick<ActivityRow, 'id' | 'start_time' | 'local_date' | 'duration_s' | 'distance_m' | 'avg_hr' | 'workout' | 'route_id'>;

/** Läufe, deren Garmin-Workout zum Plan passt (gemeinsame Wortstämme mit Plan- oder Variationsnamen) */
function runsForPlan(db: DB, plan: PlanPage): PlanRun[] {
  const keys = stems([plan.title, ...planExercises(plan).map((e) => e.title)].join(' '));
  return db.prepare<[string, string], PlanRun>("SELECT id, start_time, local_date, duration_s, distance_m, avg_hr, workout, route_id FROM activity WHERE type = 'run' AND local_date >= ? AND local_date <= ? ORDER BY start_time")
    .all(plan.range.start, plan.range.end ?? '9999')
    .filter((r) => [...stems(r.workout)].some((s) => keys.has(s)));
}

export const load: PageServerLoad = ({ url }) => {
  const db = getDb();
  const tabata = db.prepare<[], Pick<ActivityRow, 'id' | 'local_date' | 'workout'>>("SELECT id, local_date, workout FROM activity WHERE type = 'tabata' ORDER BY start_time").all();
  const planOf = new Map(tabata.map((a) => [a.id, planForActivity(a.local_date, a.workout)?.id ?? null]));
  const sPlans = strengthPlans(), rPlans = runningPlans();
  const plans = [
    ...sPlans.map((p) => ({ id: p.id, kind: 'strength' as const, title: p.title, url: p.url, range: p.range, sessions: [...planOf.values()].filter((v) => v === p.id).length })),
    ...rPlans.map((p) => ({ id: p.id, kind: 'run' as const, title: p.title, url: p.url, range: p.range, sessions: runsForPlan(db, p).length }))
  ];
  const sel = plans.find((p) => p.id === url.searchParams.get('id')) ?? plans.find((p) => p.kind === 'strength' && p.sessions) ?? plans[0];
  if (!sel) return { mode: 'none' as const, plans, sel: null };

  if (sel.kind === 'run') {
    const plan = rPlans.find((p) => p.id === sel.id)!;
    const hm = hrMax(), refCache = new Map<number | null, RouteRefs | null>();
    const refsOf = (id: number | null): RouteRefs | null => { if (!refCache.has(id)) refCache.set(id, routeRefs(id)); return refCache.get(id) ?? null; };
    const runs = runsForPlan(db, plan).map((r) => {
      const laps = lapsOf(r.id), work = laps.filter((l) => l.work), c = check4x4(r.id, laps, hm, refsOf(r.route_id));
      return { ...r, intervals: work.length, work_hr: mean(nums(work.map((l) => l.avg_hr)).filter(Boolean)), zone: zoneTime(r.id, laps),
        p4x4: c ? { verdict: c.verdict, zoneS: c.zoneS, flagged: c.flags.length > 0 } : null };
    });
    const pauses = allPauses();
    const weeks: Record<string, number> = {};
    for (const r of runs) { const w = weekOf(r.local_date); weeks[w] = (weeks[w] ?? 0) + 1; }
    // lückenlose Wochen vom ersten Lauf bis heute
    const list: { week: string; n: number; pd: number }[] = [];
    if (runs.length) {
      const last = new Date(weekOf(new Date().toISOString().slice(0, 10)) + 'T12:00:00Z');
      for (let d = new Date(weekOf(runs[0].local_date) + 'T12:00:00Z'); d <= last; d.setUTCDate(d.getUTCDate() + 7)) {
        const w = d.toISOString().slice(0, 10), e = new Date(d); e.setUTCDate(e.getUTCDate() + 6);
        list.push({ week: w, n: weeks[w] ?? 0, pd: pauseDaysIn(pauses, w, e.toISOString().slice(0, 10)) });
      }
    }
    return { mode: 'run' as const, plans, sel, runs: runs.reverse(), weeks: list, variations: planExercises(plan) };
  }

  const plan = sPlans.find((p) => p.id === sel.id);
  const sessions = tabata.filter((a) => planOf.get(a.id) === sel.id);
  const ids = sessions.map((s) => s.id);
  type PlanSet = Pick<StrengthSetRow, 'activity_id' | 'exercise' | 'reps'> & { local_date: string; duration_s?: null };
  const sets = ids.length
    ? markReps(db.prepare<number[], PlanSet>(`SELECT s.activity_id, s.exercise, s.reps, a.local_date FROM strength_set s JOIN activity a ON a.id = s.activity_id
        WHERE s.round > 0 AND s.activity_id IN (${ids.map(() => '?').join(',')})`).all(...ids).map((s) => ({ ...s, duration_s: null })))
    : [];
  const map: Record<string, string> = Object.fromEntries(db.prepare<[], Pick<ExerciseMapRow, 'exercise'> & { notion_page_id: string }>('SELECT exercise, notion_page_id FROM exercise_map WHERE notion_page_id IS NOT NULL').all().map((m) => [m.exercise, m.notion_page_id]));
  const half = sessions[Math.floor(sessions.length / 2)]?.local_date;

  const planned = planExercises(plan).map((e) => {
    const ueIds = new Set(e.uebungen.map((u) => u.id));
    const mine = sets.filter((s) => ueIds.has(map[s.exercise]));
    const done = new Set(mine.map((s) => s.activity_id));
    const reps = nums(mine.map((s) => s.reps_ok));
    const early = mean(nums(mine.filter((s) => s.local_date < half).map((s) => s.reps_ok)));
    const late = mean(nums(mine.filter((s) => s.local_date >= half).map((s) => s.reps_ok)));
    return {
      ...e, tracked: !NOT_TRACKED.test(typeof e.mode === 'string' ? e.mode : ''), garmin: [...new Set(mine.map((s) => s.exercise))],
      sessions: done.size, last: mine.map((s) => s.local_date).sort().at(-1) ?? null,
      avg: mean(reps), trend: early != null && late != null ? late - early : null
    };
  });

  const plannedIds = new Set(planned.flatMap((e) => e.uebungen.map((u) => u.id)));
  const extra: Record<string, { exercise: string; mapped: boolean; sessions: Set<number> }> = {};
  for (const s of sets) {
    if (plannedIds.has(map[s.exercise])) continue;
    (extra[s.exercise] ??= { exercise: s.exercise, mapped: !!map[s.exercise], sessions: new Set() }).sessions.add(s.activity_id);
  }
  return {
    mode: 'strength' as const, plans, sel, total: sessions.length, compare: comparePlans(sPlans, planOf, tabata),
    firstDate: sessions[0]?.local_date ?? null, lastDate: sessions.at(-1)?.local_date ?? null,
    tracked: planned.filter((e) => e.tracked).sort((a, b) => b.sessions - a.sessions),
    untracked: planned.filter((e) => !e.tracked),
    extra: Object.values(extra).map((x) => ({ ...x, sessions: x.sessions.size })).sort((a, b) => b.sessions - a.sessions),
    labels: exerciseLabels()
  };
};
