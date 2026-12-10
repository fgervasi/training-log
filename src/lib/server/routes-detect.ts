// Läufe automatisch einer Route zuordnen: Vergleich der überlaufenen Rasterzellen (~50 m).
import type { DB } from './db';

const LAT_STEP = 0.00045, LON_STEP = 0.00067;
const MIN_SIMILARITY = 0.6;

export function cellsOf(points: ReadonlyArray<{ lat: number; lon: number }>): Set<string> {
  const set = new Set<string>();
  for (const p of points) set.add(`${Math.round(p.lat / LAT_STEP)}:${Math.round(p.lon / LON_STEP)}`);
  return set;
}

function jaccard(a: Set<string>, b: Set<string>): number {
  let inter = 0;
  for (const c of a) if (b.has(c)) inter++;
  return inter / (a.size + b.size - inter);
}

/** Findet die passende Route oder legt eine neue an. Gibt die route_id zurück. */
export function assignRoute(db: DB, points: ReadonlyArray<{ lat: number; lon: number }>, distance_m: number | null): number {
  const cells = cellsOf(points);
  let best: { id: number; sim: number } | null = null;
  for (const r of db.prepare<[], { id: number; cells: string }>('SELECT id, cells FROM route').all()) {
    const sim = jaccard(cells, new Set(JSON.parse(r.cells) as string[]));
    if (sim >= MIN_SIMILARITY && (!best || sim > best.sim)) best = { id: r.id, sim };
  }
  if (best) return best.id;
  const n = db.prepare<[], { n: number }>('SELECT COUNT(*) AS n FROM route').get()!.n + 1;
  const km = distance_m ? (distance_m / 1000).toFixed(1).replace('.', ',') : '?';
  const info = db.prepare('INSERT INTO route (name, cells) VALUES (?, ?)').run(`Route ${n} (${km} km)`, JSON.stringify([...cells]));
  return Number(info.lastInsertRowid);
}
