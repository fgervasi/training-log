import { fail } from '@sveltejs/kit';
import type { ActivityRow, PauseKind, PauseRow } from '$lib/types';
import { getDb } from '$lib/server/db';
import { weekOf } from '$lib/server/queries';
import { notionStatus } from '$lib/server/notion-links';
import { lastSync } from '$lib/server/sync';
import { autoNameRoutes } from '$lib/server/route-names';
import { overview, weekReview, goals } from '$lib/server/feedback';
import { pausesBetween, pauseOn, afterPause, allPauses, addPause, deletePause } from '$lib/server/pauses';
import type { Actions, PageServerLoad } from './$types';

const iso = (d: Date): string => d.toISOString().slice(0, 10);

type CalendarActivity = Pick<ActivityRow, 'id' | 'type' | 'start_time' | 'local_date' | 'duration_s' | 'distance_m' | 'avg_hr' | 'workout'> & { route: string | null; afterPause: PauseKind | null };

export const load: PageServerLoad = ({ url }) => {
  const db = getDb();
  autoNameRoutes();

  // Kennzahlen: aktuelle Woche und Schnitt der 4 Wochen davor
  const today = new Date().toISOString().slice(0, 10);
  const thisWeek = weekOf(today);
  const startPrev = new Date(thisWeek + 'T12:00:00Z'); startPrev.setUTCDate(startPrev.getUTCDate() - 28);
  const kpiRows = db.prepare<[string], Pick<ActivityRow, 'type' | 'local_date' | 'distance_m'>>('SELECT type, local_date, distance_m FROM activity WHERE local_date >= ?').all(iso(startPrev));
  const sum = (from: string, to: string) => {
    const r = kpiRows.filter((a) => a.local_date >= from && a.local_date < to);
    return { km: r.filter((a) => a.type === 'run').reduce((s, a) => s + (a.distance_m || 0) / 1000, 0), runs: r.filter((a) => a.type === 'run').length, tabata: r.filter((a) => a.type === 'tabata').length };
  };
  const cur = sum(thisWeek, '9999');
  const prev = sum(iso(startPrev), thisWeek);
  const kpis = { cur, avg4: { km: prev.km / 4, runs: prev.runs / 4, tabata: prev.tabata / 4 } };

  // Monatskalender: ganze Wochen (Mo–So), die den Monat abdecken
  const monat = url.searchParams.get('monat') || '';
  const month = /^\d{4}-\d{2}$/.test(monat) ? monat : today.slice(0, 7);
  const first = new Date(month + '-01T12:00:00Z');
  const last = new Date(first); last.setUTCMonth(last.getUTCMonth() + 1); last.setUTCDate(0);
  const gridStart = new Date(weekOf(iso(first)) + 'T12:00:00Z');
  const gridEnd = new Date(weekOf(iso(last)) + 'T12:00:00Z'); gridEnd.setUTCDate(gridEnd.getUTCDate() + 6);
  const acts = db.prepare<[string, string], Omit<CalendarActivity, 'afterPause'>>(`SELECT a.id, a.type, a.start_time, a.local_date, a.duration_s, a.distance_m, a.avg_hr, a.workout, r.name AS route
    FROM activity a LEFT JOIN route r ON r.id = a.route_id WHERE a.local_date BETWEEN ? AND ? ORDER BY a.start_time`).all(iso(gridStart), iso(gridEnd));
  const pauses = pausesBetween(iso(gridStart), iso(gridEnd));
  const recent = allPauses();   // für „nach Krankheit“ auch Pausen vor dem sichtbaren Bereich
  const calActs: CalendarActivity[] = acts.map((a) => ({ ...a, afterPause: afterPause(recent, a.local_date)?.kind ?? null }));

  const weeks = [];
  for (let d = new Date(gridStart); d <= gridEnd;) {
    const days: { date: string; inMonth: boolean; today: boolean; acts: CalendarActivity[]; pause: PauseRow | null; pauseLabel: boolean }[] = [];
    for (let i = 0; i < 7; i++, d.setUTCDate(d.getUTCDate() + 1)) {
      const date = iso(d);
      const pause = pauseOn(pauses, date);
      // Etikett am ersten Tag der Pause und am Wochenanfang, die übrigen Tage nur eingefärbt
      days.push({ date, inMonth: date.slice(0, 7) === month, today: date === today, acts: calActs.filter((a) => a.local_date === date),
        pause, pauseLabel: !!pause && (pause.start_date === date || i === 0) });
    }
    const wa = days.flatMap((x) => x.acts);
    const pauseKinds: Partial<Record<PauseKind, number>> = {};
    for (const x of days) if (x.pause) pauseKinds[x.pause.kind] = (pauseKinds[x.pause.kind] ?? 0) + 1;
    weeks.push({ days, pauseKinds, km: wa.filter((a) => a.type === 'run').reduce((s, a) => s + (a.distance_m || 0) / 1000, 0), runs: wa.filter((a) => a.type === 'run').length, tabata: wa.filter((a) => a.type === 'tabata').length });
  }
  const shift = (n: number): string => { const x = new Date(first); x.setUTCMonth(x.getUTCMonth() + n); return iso(x).slice(0, 7); };
  const range = db.prepare<[], { a: string | null; b: string | null }>('SELECT MIN(local_date) a, MAX(local_date) b FROM activity').get();

  return {
    kpis, total: db.prepare<[], { n: number }>('SELECT COUNT(*) n FROM activity').get()?.n ?? 0,
    month, prevMonth: shift(-1), nextMonth: shift(1), isCurrent: month === today.slice(0, 7),
    hasPrev: range?.a ? range.a.slice(0, 7) < month : false,
    weeks, notion: notionStatus(), sync: lastSync(), course: overview(), review: weekReview(), goals: goals(),
    today, monthPauses: pausesBetween(iso(gridStart), iso(gridEnd))
  };
};

export const actions: Actions = {
  addPause: async ({ request }) => {
    const f = await request.formData();
    const start = String(f.get('start') || '');
    try {
      addPause({ kind: String(f.get('kind')), start_date: start, end_date: String(f.get('end') || start), note: String(f.get('note') || '') });
    } catch (e) { return fail(400, { pauseError: e instanceof Error ? e.message : String(e) }); }
    return { pauseSaved: true };
  },
  deletePause: async ({ request }) => {
    const f = await request.formData();
    deletePause(Number(f.get('id')));
    return { pauseDeleted: true };
  }
};
