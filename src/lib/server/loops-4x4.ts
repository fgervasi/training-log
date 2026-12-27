// Rundläufe für das 4×4: Jede bekannte Runde ab Start wird mit den eigenen Tempi «durchgespielt».
// Gesucht sind Richtung, Anzahl Runden und Dauer des Einlaufens, bei denen die vier Belastungen am flachsten liegen.
import type { ActivityRow } from '$lib/types';
import { getDb } from './db';
import { dist, type LatLon, type SegmentPoint } from './segments';

/** Annahmen (siehe README «Bewertungsregeln») */
export const LOOP = {
  workS: 4 * 60, recS: 3 * 60, intervals: 4,   // Ablauf des norwegischen 4×4
  warm: { minS: 8 * 60, maxS: 15 * 60, idealS: 10 * 60, shortMinS: 3 * 60, stepS: 30 },  // Einlaufen; kürzer nur, wenn sonst nichts passt
  cool: { maxS: 30 * 60 },                     // Auslaufen bis nach Hause höchstens so lang
  maxLaps: 1,                                  // eine Runde, kein zweites Mal herum
  lengthTolerance: 0.25,                       // nur Runden, die höchstens 25 % kürzer oder länger sind als die heutige 4×4-Runde
  today: { warmS: 3 * 60 },                    // so ist das Garmin-Workout heute eingestellt
  homeRadiusM: 150,                            // Start: Ort, an dem die meisten Läufe in diesem Umkreis beginnen
  retraceM: 25,                                // Punkte so nah an einer anderen Stelle der Strecke: Hin und zurück statt Rundlauf
  retraceShare: 0.6,                           // ab diesem Anteil zurückgelegter Wege gilt die Strecke als Hin und zurück
  stepM: 10, smoothPts: 5,                     // Punkte ausdünnen, Höhe über ±50 m glätten (Rauschen des Barometers)
  stopSpeed: 0.5, stopMinS: 3,                 // Halt: mindestens 3 s langsamer als 0,5 m/s
  stopPenaltyM: 10,                            // ein Halt in einer Belastung wiegt wie 10 m Höhenunterschied
  steepGrade: 0.03,                            // ab 3 % Steigung oder Gefälle einen Hinweis zur Belastung zeigen
  runs: 12,                                    // Median über so viele Läufe: Die Höhe eines einzelnen Laufs schwankt stark
  minGainM: 20,                                // Vorschlag nur, wenn er mindestens so viel weniger Auf und Ab hat; darunter ist es Messrauschen
  fallback: { warm: 1000 / (8 * 60), work: 1000 / (6.5 * 60), rec: 1000 / (8 * 60) }   // Tempi, falls keine 4×4-Runden vorhanden
};

export interface Paces { warm: number; work: number; rec: number; measured: boolean }   // m/s

export interface IntervalOnLoop {
  n: number;
  fromM: number; toM: number;    // Strecke ab Start
  upDown: number;                // Auf- und Abstieg zusammen, m
  grade: number;                 // Steigung Anfang–Ende, mit Vorzeichen (+ bergauf)
  stops: number;
  coords: [number, number][];
}

export interface LoopPlan {
  key: string;
  routeId: number;
  routeName: string;
  kind: 'Rundlauf' | 'Hin und zurück';
  lapM: number;
  laps: number;
  reversed: boolean;             // in Gegenrichtung zum zuletzt gelaufenen Lauf
  warmS: number;
  warmShort: boolean;            // Einlaufen kürzer als LOOP.warm.minS, weil die Runde sonst nicht aufgeht
  coolS: number;
  totalM: number;
  totalS: number;
  intervals: IntervalOnLoop[];
  upDown: number;                // Summe über die vier Belastungen
  stops: number;
  coords: [number, number][];    // eine Runde in Laufrichtung
  runs: number;                  // so viele Läufe stecken in den Höhenwerten
}

export interface LoopResult {
  home: (LatLon & { runs: number; of: number }) | null;
  paces: Paces;
  today: LoopPlan | null;        // die 4×4-Runde so, wie sie heute gelaufen wird
  plans: LoopPlan[];             // Varianten, die deutlich flacher sind als heute, flachste zuerst
}

interface Pt extends LatLon { d: number; alt: number }
interface Track { pts: Pt[]; cum: number[]; len: number; stopsAt: number[] }
type Raw = SegmentPoint & { speed: number | null };

const median = (v: number[]): number | null => { const a = [...v].sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] : null; };

/** Tempi aus den Garmin-Runden der 4×4-Läufe (Median) */
function paces(): Paces {
  const rows = getDb().prepare<[], { intensity: string; s: number }>(`SELECT l.intensity, l.avg_speed AS s FROM lap l JOIN activity a ON a.id = l.activity_id
    WHERE a.type = 'run' AND a.workout LIKE '%orweg%' AND l.avg_speed > 0.5`).all();
  const m = (k: string) => median(rows.filter((r) => r.intensity === k).map((r) => r.s));
  const warm = m('warmup'), work = m('active'), rec = m('recovery');
  return warm && work && rec ? { warm, work, rec, measured: true } : { ...LOOP.fallback, measured: false };
}

/** Punkte ausdünnen, Höhe glätten, Auf- und Abstieg kumulieren, Halte finden */
function toTrack(full: Raw[]): Track {
  const pts: Pt[] = [];
  for (const p of full) if (!pts.length || p.dist_m - pts[pts.length - 1].d >= LOOP.stepM) pts.push({ lat: p.lat, lon: p.lon, d: p.dist_m - full[0].dist_m, alt: p.alt_m ?? 0 });
  const raw = pts.map((p) => p.alt), k = LOOP.smoothPts;
  pts.forEach((p, i) => { const s = raw.slice(Math.max(0, i - k), i + k + 1); p.alt = s.reduce((a, b) => a + b, 0) / s.length; });
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.abs(pts[i].alt - pts[i - 1].alt));
  const len = pts[pts.length - 1].d;
  const stopsAt: number[] = [];
  let slow: Raw | null = null, counted = false;
  for (let i = 1; i < full.length; i++) {
    const p = full[i], q = full[i - 1], d = p.dist_m - full[0].dist_m;
    if (p.t - q.t >= LOOP.stopMinS && p.dist_m - q.dist_m < 5) stopsAt.push(d);
    if ((p.speed ?? 0) < LOOP.stopSpeed) {
      slow ??= p;
      if (!counted && p.t - slow.t >= LOOP.stopMinS) { stopsAt.push(slow.dist_m - full[0].dist_m); counted = true; }
    } else { slow = null; counted = false; }
  }
  return { pts, cum, len, stopsAt: stopsAt.filter((d) => d > 20 && d < len - 20) };
}

function reverse(t: Track): Track {
  const pts = [...t.pts].reverse().map((p) => ({ ...p, d: t.len - p.d }));
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.abs(pts[i].alt - pts[i - 1].alt));
  return { pts, cum, len: t.len, stopsAt: t.stopsAt.map((d) => t.len - d) };
}

/** Index des letzten Punkts mit Strecke ≤ d */
function idxAt(t: Track, d: number): number {
  let lo = 0, hi = t.pts.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (t.pts[mid].d <= d) lo = mid; else hi = mid - 1; }
  return lo;
}

/** Stück von a bis b Meter ab Start, auch über mehrere Runden hinweg */
function stretch(t: Track, a: number, b: number): Pick<IntervalOnLoop, 'upDown' | 'grade' | 'stops' | 'coords'> {
  const at = (d: number) => { const lap = Math.floor(d / t.len), i = idxAt(t, d - lap * t.len); return { lap, i, cum: lap * t.cum[t.cum.length - 1] + t.cum[i], alt: t.pts[i].alt }; };
  const s = at(a), e = at(b);
  const coords: [number, number][] = [];
  for (let lap = s.lap; lap <= e.lap; lap++) {
    const from = lap === s.lap ? s.i : 0, to = lap === e.lap ? e.i : t.pts.length - 1;
    for (let i = from; i <= to; i++) coords.push([t.pts[i].lon, t.pts[i].lat]);
  }
  let stops = 0;
  for (let lap = s.lap; lap <= e.lap; lap++) stops += t.stopsAt.filter((x) => x + lap * t.len >= a && x + lap * t.len <= b).length;
  return { upDown: e.cum - s.cum, grade: (e.alt - s.alt) / (b - a), stops, coords };
}

/** Das 4×4 mit Einlaufen warmS auf n Runden legen; null, wenn das Auslaufen nicht passt */
function plan(t: Track, laps: number, warmS: number, p: Paces): Omit<LoopPlan, 'key' | 'routeId' | 'routeName' | 'kind' | 'reversed' | 'warmShort' | 'runs'> | null {
  const totalM = t.len * laps, intervals: IntervalOnLoop[] = [];
  let d = warmS * p.warm;
  for (let n = 1; n <= LOOP.intervals; n++) {
    const from = d, to = d + LOOP.workS * p.work;
    intervals.push({ n, fromM: from, toM: to, ...stretch(t, from, to) });
    d = to + (n < LOOP.intervals ? LOOP.recS * p.rec : 0);
  }
  const coolM = totalM - d;
  if (coolM < 0 || coolM / p.warm > LOOP.cool.maxS) return null;
  const coolS = coolM / p.warm;
  const totalS = warmS + LOOP.intervals * LOOP.workS + (LOOP.intervals - 1) * LOOP.recS + coolS;
  return {
    lapM: t.len, laps, warmS, coolS, totalM, totalS, intervals,
    upDown: intervals.reduce((s, i) => s + i.upDown, 0), stops: intervals.reduce((s, i) => s + i.stops, 0),
    coords: t.pts.map((q) => [q.lon, q.lat])
  };
}

type Fitted = NonNullable<ReturnType<typeof plan>> & { runs: number };

/** Wie plan(), aber Auf und Ab, Steigung und Halte als Median über mehrere Läufe derselben Runde (jüngster zuerst) */
function planOver(tracks: Track[], laps: number, warmS: number, p: Paces): Fitted | null {
  const latest = plan(tracks[0], laps, warmS, p);
  if (!latest) return null;
  const all = [latest, ...tracks.slice(1).map((t) => plan(t, laps, warmS, p)).filter((x) => x != null)];
  const intervals = latest.intervals.map((iv, i) => {
    const med = (k: 'upDown' | 'grade' | 'stops') => median(all.map((x) => x.intervals[i][k])) ?? iv[k];
    return { ...iv, upDown: med('upDown'), grade: med('grade'), stops: med('stops') };
  });
  return { ...latest, intervals, runs: all.length, upDown: intervals.reduce((s, x) => s + x.upDown, 0), stops: intervals.reduce((s, x) => s + x.stops, 0) };
}

const score = (x: { upDown: number; stops: number; warmS: number }) => x.upDown + x.stops * LOOP.stopPenaltyM + Math.abs(x.warmS - LOOP.warm.idealS) / 600;

/** Beste Richtung, Rundenzahl und Einlaufzeit für eine Runde */
function bestPlan(tracks: Track[], p: Paces): (Fitted & { reversed: boolean; warmShort: boolean }) | null {
  let best: (Fitted & { reversed: boolean; warmShort: boolean }) | null = null;
  const back = tracks.map(reverse);
  for (const short of [false, true]) {
    for (const [reversed, list] of [[false, tracks], [true, back]] as const)
      for (let laps = 1; laps <= LOOP.maxLaps; laps++)
        for (let w = short ? LOOP.warm.shortMinS : LOOP.warm.minS; w <= (short ? LOOP.warm.minS - LOOP.warm.stepS : LOOP.warm.maxS); w += LOOP.warm.stepS) {
          const x = planOver(list, laps, w, p);
          if (x && (!best || score(x) < score(best))) best = { ...x, reversed, warmShort: short };
        }
    if (best) return best;   // kurzes Einlaufen nur, wenn mit 8–15 min nichts aufgeht
  }
  return null;
}

/** Läuft die Strecke grösstenteils auf demselben Weg zurück? */
function kindOf(t: Track): LoopPlan['kind'] {
  const probe = t.pts.filter((_, i) => i % 5 === 0);
  const back = probe.filter((q) => t.pts.some((o) => Math.abs(o.d - q.d) > 200 && dist(o, q) < LOOP.retraceM)).length;
  return back / probe.length >= LOOP.retraceShare ? 'Hin und zurück' : 'Rundlauf';
}

function homeOf(starts: LatLon[]): LoopResult['home'] {
  let best: LatLon[] = [];
  for (const s of starts) { const near = starts.filter((o) => dist(s, o) < LOOP.homeRadiusM); if (near.length > best.length) best = near; }
  if (!best.length) return null;
  const avg = (k: 'lat' | 'lon') => best.reduce((a, q) => a + q[k], 0) / best.length;
  return { lat: avg('lat'), lon: avg('lon'), runs: best.length, of: starts.length };
}

/** Die jüngsten Läufe einer Runde, die am Start beginnen und enden */
function homeTracks(routeId: number, home: LatLon): Track[] {
  const runs = getDb().prepare<[number], Pick<ActivityRow, 'id'>>("SELECT id FROM activity WHERE type = 'run' AND route_id = ? ORDER BY start_time DESC").all(routeId);
  const out: Track[] = [];
  for (const run of runs) {
    if (out.length >= LOOP.runs) break;
    const full = pointsOf(run.id);
    if (full.length < 20) continue;
    if (dist(full[0], home) > LOOP.homeRadiusM || dist(full[full.length - 1], home) > LOOP.homeRadiusM) continue;
    out.push(toTrack(full));
  }
  return out;
}

const pointsOf = (id: number): Raw[] => getDb().prepare<[number], Raw>(
  'SELECT t, lat, lon, alt_m, hr, dist_m, speed FROM run_point WHERE activity_id = ? AND lat IS NOT NULL AND dist_m IS NOT NULL ORDER BY t').all(id);

let cache: { stamp: string; result: LoopResult } | null = null;

export function loops4x4(): LoopResult {
  const db = getDb();
  const stamp = db.prepare<[], { s: string }>("SELECT COUNT(*) || '-' || COALESCE(MAX(id), 0) AS s FROM activity WHERE type = 'run'").get()?.s ?? '';
  if (cache?.stamp === stamp) return cache.result;

  // erster Punkt mit GPS je Lauf (SQLite liefert bei MIN() die übrigen Spalten aus derselben Zeile)
  const starts = db.prepare<[], LatLon>(`SELECT p.lat, p.lon, MIN(p.t) FROM run_point p JOIN activity a ON a.id = p.activity_id
    WHERE a.type = 'run' AND p.lat IS NOT NULL GROUP BY p.activity_id`).all();
  const home = homeOf(starts), p = paces();
  const routes = db.prepare<[], { id: number; name: string; n: number }>(`SELECT r.id, r.name, COUNT(a.id) AS n FROM route r JOIN activity a ON a.route_id = r.id
    WHERE a.type = 'run' GROUP BY r.id ORDER BY n DESC`).all();
  const fourRoute = db.prepare<[], { route_id: number }>("SELECT route_id FROM activity WHERE type = 'run' AND workout LIKE '%orweg%' AND route_id IS NOT NULL GROUP BY route_id ORDER BY COUNT(*) DESC").get()?.route_id;

  const plans: LoopPlan[] = [];
  const loops = routes.map((r) => ({ r, tracks: home ? homeTracks(r.id, home) : [] })).filter((x) => x.tracks.length);
  // Länge wie heute: Runden ausserhalb der Toleranz um die 4×4-Runde weglassen
  const refLen = loops.find((x) => x.r.id === fourRoute)?.tracks[0].len;
  let today: LoopPlan | null = null;
  for (const { r, tracks } of loops) {
    if (refLen && Math.abs(tracks[0].len / refLen - 1) > LOOP.lengthTolerance) continue;
    const base = { routeId: r.id, routeName: r.name, kind: kindOf(tracks[0]) };
    const best = bestPlan(tracks, p);
    if (best) plans.push({ key: `${r.id}-${best.reversed ? 'r' : 'f'}-${best.laps}-${best.warmS}`, ...base, ...best });
    if (r.id === fourRoute) {
      // so, wie die Runde heute gelaufen wird: kurzes Einlaufen, eine Runde, Richtung wie zuletzt
      const x = planOver(tracks, 1, LOOP.today.warmS, p);
      if (x) today = { key: 'today', ...base, ...x, reversed: false, warmShort: true };
    }
  }
  plans.sort((a, b) => score(a) - score(b));
  // nur vorschlagen, was gegenüber heute mehr bringt als das Messrauschen
  const limit = today ? today.upDown - LOOP.minGainM : Infinity;
  const result = { home, paces: p, today, plans: plans.filter((x) => x.upDown <= limit) };
  cache = { stamp, result };
  return result;
}
