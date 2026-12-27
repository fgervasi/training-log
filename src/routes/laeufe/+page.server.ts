import { fail, redirect } from '@sveltejs/kit';
import type { ActivityRow } from '$lib/types';
import { fmtDur, fmtPace } from '$lib/format';
import { PAUSE_KINDS } from '$lib/pause-kinds';
import { getDb } from '$lib/server/db';
import { sessionVerdicts } from '$lib/server/feedback';
import { longRuns } from '$lib/server/goal-path';
import { intervalRouteId, longRouteId, routePage } from '$lib/server/main-routes';
import { afterPause, allPauses, pauseOn } from '$lib/server/pauses';
import { intervalRuns } from '$lib/server/protocol';
import { autoNameRoutes } from '$lib/server/route-names';
import { intervalProgress, longProgress, progressHeadline } from '$lib/server/running';
import { deleteSegment } from '$lib/server/segments';
import { GOALS, WEEKLY } from '$lib/server/targets';
import type { Actions, PageServerLoad } from './$types';

const LIST = 10;   // so viele Läufe zeigt die Liste, ältere auf Klick

export const load: PageServerLoad = ({ url }) => {
  // frühere Adressen /laeufe?route=… führen auf die passende Seite
  const old = Number(url.searchParams.get('route'));
  if (old) redirect(307, routePage(old));

  const db = getDb();
  autoNameRoutes();
  const intervalId = intervalRouteId(db), longId = longRouteId(db), pauses = allPauses();
  const intervals = intervalId ? intervalRuns(intervalId) : [], longs = longId ? longRuns(longId, db) : [];
  const interval = intervalProgress(intervals), long = longProgress(longs);

  const total = db.prepare<[], { n: number }>("SELECT COUNT(*) n FROM activity WHERE type = 'run'").get()?.n ?? 0;
  const all = url.searchParams.has('alle');
  const verdictOf = sessionVerdicts(), effort = new Map(intervals.map((r) => [r.id, r.effort])), longBy = new Map(longs.map((r) => [r.id, r]));
  const targetS = GOALS.longRoute.targetS;
  const runs = db.prepare<[number], ActivityRow>("SELECT * FROM activity WHERE type = 'run' ORDER BY start_time DESC LIMIT ?").all(all ? total : LIST).map((a) => {
    const v = verdictOf(a), e = effort.get(a.id), l = longBy.get(a.id), diff = (a.duration_s ?? 0) - targetS;
    const pause = pauseOn(pauses, a.local_date)?.kind;
    return {
      id: a.id, start_time: a.start_time, distance_m: a.distance_m,
      kind: WEEKLY.find((w) => w.match(a))?.one ?? 'Lauf',
      value: e ? `${fmtPace(e.speed)}/km` : effort.has(a.id) ? '–' : fmtDur(a.duration_s),
      status: v?.status ?? 'info',
      note: [l?.comparable ? `${fmtDur(Math.abs(diff))} ${diff < 0 ? 'unter' : 'über'} 1 Stunde` : null, v?.headline].filter(Boolean).join(' · '),
      pause: pause ? PAUSE_KINDS[pause].label : afterPause(pauses, a.local_date) ? 'nach Pause' : null
    };
  });

  return {
    headline: progressHeadline(interval, long), interval, long, pauses, targetS, total, all, runs,
    intervalPoints: intervals.flatMap((r) => (r.effort ? [{ start_time: r.start_time, local_date: r.local_date, speed: r.effort.speed }] : [])),
    longPoints: longs.filter((r) => r.comparable).map(({ start_time, local_date, duration_s, ok }) => ({ start_time, local_date, duration_s, ok })),
    routes: db.prepare<[], { id: number; name: string; auto_name: number; n: number }>('SELECT r.id, r.name, r.auto_name, COUNT(a.id) AS n FROM route r JOIN activity a ON a.route_id = r.id GROUP BY r.id ORDER BY n DESC').all(),
    segments: db.prepare<[], { id: number; name: string; route: string }>('SELECT s.id, s.name, r.name AS route FROM segment s JOIN route r ON r.id = s.route_id ORDER BY r.id, s.start_km').all()
  };
};

export const actions: Actions = {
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
