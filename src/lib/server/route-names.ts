// Routen nach dem passenden Notion-Laufplan benennen (über das Garmin-Workout der Läufe),
// solange der Name nicht von Hand vergeben wurde (route.auto_name = 1).
import type { RouteRow } from '$lib/types';
import { getDb } from './db';
import { runningPlans, stems } from './notion-links';

export function autoNameRoutes(): void {
  const db = getDb();
  const plans = runningPlans();
  const routes = db.prepare<[], Pick<RouteRow, 'id' | 'name'>>('SELECT id, name FROM route WHERE auto_name = 1').all();
  const workouts = db.prepare<[number], { workout: string; n: number; dist: number | null }>("SELECT workout, COUNT(*) n, AVG(distance_m) dist FROM activity WHERE type = 'run' AND route_id = ? AND workout IS NOT NULL GROUP BY workout ORDER BY n DESC");
  const count = db.prepare<[number], { n: number }>("SELECT COUNT(*) n FROM activity WHERE type = 'run' AND route_id = ?");
  const proposals = routes.map((r) => {
    const w = workouts.all(r.id)[0] as { workout: string; n: number; dist: number | null } | undefined;
    const total = count.get(r.id)?.n ?? 0;
    if (!w) return { ...r, next: r.name, dist: null, total };
    const ws = stems(w.workout);
    const plan = plans.find((p) => [...stems(p.title)].some((s) => ws.has(s)));
    return { ...r, next: plan?.title ?? w.workout, dist: w.dist, total };
  });
  // gleicher Name für mehrere Routen: die meistgelaufene bekommt ihn ohne Zusatz, die anderen mit Distanz
  const main: Record<string, (typeof proposals)[number]> = {};
  for (const p of proposals) if (!main[p.next] || p.total > main[p.next].total) main[p.next] = p;
  const upd = db.prepare('UPDATE route SET name = ? WHERE id = ?');
  for (const p of proposals) {
    const name = main[p.next] !== p && p.dist ? `${p.next} (${(p.dist / 1000).toFixed(1).replace('.', ',')} km)` : p.next;
    if (name !== p.name) upd.run(name, p.id);
  }
}
