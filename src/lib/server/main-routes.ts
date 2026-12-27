// Die zwei Hauptstrecken: 4×4-Runde und lange Runde, je die Route mit den meisten passenden Läufen
import type { ActivityRow } from '$lib/types';
import { getDb, type DB } from './db';
import { GOALS, WEEKLY } from './targets';

type Match = (a: Pick<ActivityRow, 'type' | 'workout'>) => boolean;

function mostUsed(db: DB, match: Match): number | null {
  const n = new Map<number, number>();
  for (const r of db.prepare<[], Pick<ActivityRow, 'type' | 'workout'> & { route_id: number }>("SELECT type, route_id, workout FROM activity WHERE type = 'run' AND route_id IS NOT NULL").all()) {
    if (match(r)) n.set(r.route_id, (n.get(r.route_id) ?? 0) + 1);
  }
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

export const intervalRouteId = (db: DB = getDb()): number | null => mostUsed(db, WEEKLY.find((w) => w.key === 'n4x4')!.match);
export const longRouteId = (db: DB = getDb()): number | null => mostUsed(db, GOALS.longRoute.match);

/** Seite mit dem Verlauf einer Route; Routen ohne eigene Seite führen zur Übersicht */
export function routePage(routeId: number | null): string {
  if (routeId != null && routeId === intervalRouteId()) return '/laeufe/4x4';
  if (routeId != null && routeId === longRouteId()) return '/laeufe/lang';
  return '/laeufe';
}
