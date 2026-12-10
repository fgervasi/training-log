import { fail } from '@sveltejs/kit';
import type { ActivityRow } from '$lib/types';
import { getDb } from '$lib/server/db';
import { segmentResults, deleteSegment } from '$lib/server/segments';
import { intervalHistory, zoneHistory } from '$lib/server/laps';
import { autoNameRoutes } from '$lib/server/route-names';
import { protocolHistory, hrMax, hrMaxAction } from '$lib/server/protocol';
import { longRouteId } from '$lib/server/feedback';
import { GOALS } from '$lib/server/targets';
import { allPauses, afterPause, pauseOn } from '$lib/server/pauses';
import type { Actions, PageServerLoad } from './$types';

type Run = Pick<ActivityRow, 'id' | 'start_time' | 'local_date' | 'duration_s' | 'distance_m' | 'avg_hr' | 'max_hr' | 'ascent_m' | 'avg_speed'>;

export const load: PageServerLoad = ({ url }) => {
  const db = getDb();
  autoNameRoutes();
  const routes = db.prepare<[], { id: number; name: string; auto_name: number; n: number; dist: number | null }>(`SELECT r.id, r.name, r.auto_name, COUNT(a.id) AS n, AVG(a.distance_m) AS dist
    FROM route r JOIN activity a ON a.route_id = r.id GROUP BY r.id ORDER BY n DESC`).all();
  const sel: number | undefined = Number(url.searchParams.get('route')) || routes[0]?.id;
  const pauses = allPauses();
  const runs = db.prepare<[number | null], Run>(`SELECT id, start_time, local_date, duration_s, distance_m, avg_hr, max_hr, ascent_m, avg_speed
    FROM activity WHERE type = 'run' AND route_id = ? ORDER BY start_time`).all(sel ?? null)
    .map((r) => ({ ...r, pauseNote: pauseOn(pauses, r.local_date)?.kind ?? (afterPause(pauses, r.local_date) ? 'nach' : null) }));
  return {
    pauses, routes, sel, runs,
    segments: sel ? segmentResults(sel) : [], intervals: sel ? intervalHistory(sel) : [], zones: sel ? zoneHistory(sel) : [], protocol: sel ? protocolHistory(sel) : [],
    hrMax: hrMax(), goalS: sel && sel === longRouteId() ? GOALS.longRoute.targetS : null
  };
};

export const actions: Actions = {
  hrmax: hrMaxAction,
  rename: async ({ request }) => {
    const f = await request.formData();
    const id = Number(f.get('id')), name = String(f.get('name') || '').trim();
    if (!id || !name) return fail(400, { error: 'Name fehlt' });
    getDb().prepare('UPDATE route SET name = ?, auto_name = 0 WHERE id = ?').run(name, id);
    return { ok: true };
  },
  autoName: async ({ request }) => {
    const f = await request.formData();
    getDb().prepare('UPDATE route SET auto_name = 1 WHERE id = ?').run(Number(f.get('id')));
    return { ok: true };
  },
  deleteSegment: async ({ request }) => {
    const f = await request.formData();
    deleteSegment(Number(f.get('id')));
    return { ok: true };
  }
};
