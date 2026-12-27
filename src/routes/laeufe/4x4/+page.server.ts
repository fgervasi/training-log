import { error } from '@sveltejs/kit';
import { median } from '$lib/trend';
import { THRESHOLDS } from '$lib/server/feedback';
import { slopeOf } from '$lib/server/home';
import { lapsOf } from '$lib/server/laps';
import { intervalRouteId } from '$lib/server/main-routes';
import { allPauses } from '$lib/server/pauses';
import { hrMax, intervalRuns } from '$lib/server/protocol';
import { countedIntervals, intervalProgress } from '$lib/server/running';
import { segmentResults } from '$lib/server/segments';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = () => {
  const routeId = intervalRouteId();
  const runs = routeId ? intervalRuns(routeId) : [];
  if (!routeId || !runs.length) error(404, 'Noch keine 4×4-Läufe');

  // Intervall 1 bis 4: letzte Läufe gegen gleich viele davor, wie in der Tendenz
  const counted = countedIntervals(runs), n = Math.min(THRESHOLDS.endurance.runs, Math.floor(counted.length / 2));
  const now = counted.slice(-n), before = counted.slice(-2 * n, -n);
  const laps = n ? lapsOf(now[now.length - 1].id).filter((l) => l.work) : [];
  const med = (list: typeof counted, no: number | null, key: 'avg_hr' | 'avg_speed') => median(list.map((r) => r.work.find((w) => w.n === no)?.[key]));
  const perInterval = laps.map((l) => ({
    n: l.n, slope: slopeOf(l.activity_id, l.start_t, l.start_t + l.duration_s),
    speed0: med(before, l.n, 'avg_speed'), speed1: med(now, l.n, 'avg_speed'), hr0: med(before, l.n, 'avg_hr'), hr1: med(now, l.n, 'avg_hr')
  }));

  return {
    progress: intervalProgress(runs), compared: n, perInterval, hrMax: hrMax(), pauses: allPauses(), segments: segmentResults(routeId),
    runs: runs.map(({ id, start_time, local_date, check, effort, cooldownS, trainingS }) => ({
      id, start_time, local_date, effort, cooldownS, trainingS, zoneS: check.zoneS, verdict: check.verdict, flagged: check.flags.length > 0, lo: check.lo, hi: check.hi
    }))
  };
};
