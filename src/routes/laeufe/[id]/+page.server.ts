import { error, fail } from '@sveltejs/kit';
import type { ActivityRow } from '$lib/types';
import { segmentTimesFor, createSegment } from '$lib/server/segments';
import { lapsOf, zoneTime } from '$lib/server/laps';
import { getDb } from '$lib/server/db';
import { routePage } from '$lib/server/main-routes';
import { runPoints } from '$lib/server/queries';
import { check4x4, hrMax, routeRefs } from '$lib/server/protocol';
import { runFeedback } from '$lib/server/feedback';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params, url }) => {
  const db = getDb();
  const run = db.prepare<[string], ActivityRow & { route: string | null }>(`SELECT a.*, r.name AS route FROM activity a LEFT JOIN route r ON r.id = a.route_id WHERE a.id = ? AND a.type = 'run'`).get(params.id);
  if (!run) error(404, 'Lauf nicht gefunden');
  const others = db.prepare<[number | null, number], Pick<ActivityRow, 'id' | 'start_time' | 'duration_s' | 'avg_hr'>>(`SELECT id, start_time, duration_s, avg_hr FROM activity WHERE type = 'run' AND route_id = ? AND id != ? ORDER BY start_time DESC`).all(run.route_id, run.id);
  // Standardvergleich: der Lauf davor auf derselben Route
  const prev = others.find((o) => o.start_time < run.start_time) ?? others[0];
  const vsParam = url.searchParams.get('vs');
  const vsId = vsParam === 'none' ? null : Number(vsParam) || prev?.id || null;
  const vs = vsId ? db.prepare<[number], ActivityRow>('SELECT * FROM activity WHERE id = ?').get(vsId) ?? null : null;
  const segments = run.route_id ? segmentTimesFor(run.id, run.route_id) : [];
  const vsSegments = vs && run.route_id ? segmentTimesFor(vs.id, run.route_id) : [];
  const laps = lapsOf(run.id);
  const refs = routeRefs(run.route_id), protocol = check4x4(run.id, laps, hrMax(), refs);
  return { run, routeHref: routePage(run.route_id), points: runPoints(run.id), others, vs, vsPoints: vs ? runPoints(vs.id) : [], segments, vsSegments,
    laps, vsLaps: vs ? lapsOf(vs.id) : [], zone: zoneTime(run.id, laps), protocol, feedback: runFeedback(run, laps, protocol, refs) };
};

export const actions: Actions = {
  segment: async ({ request, params }) => {
    const f = await request.formData();
    const name = String(f.get('name') || '').trim();
    let from = Number(String(f.get('from')).replace(',', '.')), to = Number(String(f.get('to')).replace(',', '.'));
    if (from > to) [from, to] = [to, from];
    if (!name || !(to - from >= 0.05)) return fail(400, { error: 'Name und einen Bereich von mindestens 50 m angeben' });
    createSegment(Number(params.id), name, from, to);
    return { created: name };
  }
};
