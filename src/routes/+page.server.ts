import { getDb } from '$lib/server/db';
import { overview, weekReview } from '$lib/server/feedback';
import { goalPath } from '$lib/server/goal-path';
import { currentWeek, latestSession } from '$lib/server/home';
import { autoNameRoutes } from '$lib/server/route-names';
import { lastSync } from '$lib/server/sync';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = () => {
  autoNameRoutes();
  return {
    total: getDb().prepare<[], { n: number }>('SELECT COUNT(*) n FROM activity').get()?.n ?? 0,
    sync: lastSync(), latest: latestSession(), week: currentWeek(), review: weekReview(), path: goalPath(), course: overview()
  };
};
