// Import von FIT-Dateien aus einer ZIP-Datei, einem Ordner oder einzelnen Dateien.
import fs from 'node:fs';
import path from 'node:path';
import AdmZip from 'adm-zip';
import type { ActivityRow } from '$lib/types';
import { getDb } from './db';
import { RAW_DIR } from './paths';
import { parseFit, type ParsedActivity } from './fit';
import { assignRoute } from './routes-detect';
import { localDate } from './time';
import { insertLaps } from './reprocess';

export type Log = (msg: string) => void;

export interface ImportStats {
  seen: number;
  skipped: number;
  ignored: number;
  runs: number;
  tabata: number;
  errors: number;
}

interface FitFile {
  name: string;
  read: () => Buffer;
}

/** Dateiname ohne E-Mail-Präfix aus dem Garmin-Export ("name@domain.ch_123.fit" -> "123.fit") */
const cleanName = (name: string): string => path.basename(name).replace(/^[^_]*@[^_]*_/, '');

function* collect(input: string): Generator<FitFile> {
  const stat = fs.statSync(input);
  if (stat.isDirectory()) {
    for (const f of fs.readdirSync(input)) yield* collect(path.join(input, f));
  } else if (/\.zip$/i.test(input)) {
    for (const e of new AdmZip(input).getEntries()) {
      if (!e.isDirectory && /\.fit$/i.test(e.entryName)) yield { name: cleanName(e.entryName), read: () => e.getData() };
    }
  } else if (/\.fit$/i.test(input)) {
    yield { name: cleanName(input), read: () => fs.readFileSync(input) };
  }
}

const errMsg = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export function importInputs(inputs: string[], log: Log = () => {}): ImportStats {
  const db = getDb();
  fs.mkdirSync(RAW_DIR, { recursive: true });
  const known = new Set(db.prepare<[], Pick<ActivityRow, 'source_file'>>('SELECT source_file FROM activity').all().map((r) => r.source_file));
  // dieselbe Aktivität kann aus Export und API mit verschiedenen Dateinamen kommen: zusätzlich über die Startzeit erkennen
  const knownStarts = new Set(db.prepare<[], Pick<ActivityRow, 'type' | 'start_time'>>('SELECT type, start_time FROM activity').all().map((r) => `${r.type}|${r.start_time}`));
  const parsed: (ParsedActivity & { name: string; buf: Buffer })[] = [];
  const stats: ImportStats = { seen: 0, skipped: 0, ignored: 0, runs: 0, tabata: 0, errors: 0 };

  for (const input of inputs) {
    for (const f of collect(input)) {
      stats.seen++;
      if (known.has(f.name)) { stats.skipped++; continue; }
      let buf: Buffer, res: ParsedActivity | null;
      try { buf = f.read(); res = parseFit(buf); } catch (e) { stats.errors++; log(`Fehler in ${f.name}: ${errMsg(e)}`); continue; }
      if (!res) { stats.ignored++; continue; }
      const startKey = `${res.type}|${res.session.start_time.toISOString()}`;
      if (knownStarts.has(startKey)) { stats.skipped++; known.add(f.name); continue; }
      knownStarts.add(startKey);
      parsed.push({ name: f.name, buf, ...res });
      known.add(f.name);
    }
  }

  // chronologisch, damit Routen in sinnvoller Reihenfolge entstehen
  parsed.sort((a, b) => a.session.start_time.getTime() - b.session.start_time.getTime());

  const insAct = db.prepare(`INSERT INTO activity (source_file, type, start_time, local_date, duration_s, distance_m, avg_hr, max_hr, ascent_m, avg_speed, training_effect, route_id, workout)
    VALUES (@source_file, @type, @start_time, @local_date, @duration_s, @distance_m, @avg_hr, @max_hr, @ascent_m, @avg_speed, @training_effect, @route_id, @workout)`);
  const insPt = db.prepare('INSERT INTO run_point (activity_id, t, lat, lon, alt_m, hr, speed, dist_m) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  const insSet = db.prepare(`INSERT INTO strength_set (activity_id, idx, round, pos, start_time, duration_s, exercise, category, exercise_name, reps, avg_hr, max_hr)
    VALUES (@activity_id, @idx, @round, @pos, @start_time, @duration_s, @exercise, @category, @exercise_name, @reps, @avg_hr, @max_hr)`);

  const tx = db.transaction((items: typeof parsed) => {
    for (const it of items) {
      const s = it.session;
      const route_id = it.type === 'run' ? assignRoute(db, it.points, s.distance_m) : null;
      const id = Number(insAct.run({ ...s, start_time: s.start_time.toISOString(), local_date: localDate(s.start_time), source_file: it.name, type: it.type, route_id }).lastInsertRowid);
      if (it.type === 'run') { for (const p of it.points) insPt.run(id, p.t, p.lat, p.lon, p.alt_m, p.hr, p.speed, p.dist_m); insertLaps(db, id, it.laps); }
      else for (const st of it.sets) insSet.run({ ...st, activity_id: id });
      fs.writeFileSync(path.join(RAW_DIR, it.name), it.buf);
      stats[it.type === 'run' ? 'runs' : 'tabata']++;
    }
  });
  tx(parsed);
  return stats;
}
