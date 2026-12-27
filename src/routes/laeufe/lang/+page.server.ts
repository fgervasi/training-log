import { error } from '@sveltejs/kit';
import { THRESHOLDS } from '$lib/server/feedback';
import { longRuns } from '$lib/server/goal-path';
import { zoneHistory } from '$lib/server/laps';
import { longRouteId } from '$lib/server/main-routes';
import { allPauses } from '$lib/server/pauses';
import { kmComparison, longProgress } from '$lib/server/running';
import { segmentResults } from '$lib/server/segments';
import { GOALS } from '$lib/server/targets';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = () => {
  const routeId = longRouteId();
  const runs = routeId ? longRuns(routeId) : [];
  if (!routeId || !runs.length) error(404, 'Noch keine langen Läufe');
  return {
    runs, progress: longProgress(runs), losses: kmComparison(runs), zones: zoneHistory(routeId), zoneGood: Math.round(THRESHOLDS.zone.good * 100), runsForZone: THRESHOLDS.running.longRuns,
    pauses: allPauses(), segments: segmentResults(routeId), targetS: GOALS.longRoute.targetS, goal: GOALS.tenK
  };
};
