// Synchronisation Garmin (Personal API) + Notion, nutzbar aus Skript und App.
import fs from 'node:fs';
import path from 'node:path';
import { GarminClient, isRelevantType } from './garmin-api';
import { getDb, getMeta, setMeta } from './db';
import { DATA_DIR } from './paths';
import { importInputs, type Log } from './importer';
import { syncNotion, type Env } from './notion';

const STATE_FILE = path.join(DATA_DIR, 'garmin-sync.json');
const ZIP_DIR = path.join(DATA_DIR, 'raw', 'garmin-api');

export interface GarminSyncResult {
  found: number;
  new: number;
  runs: number;
  tabata: number;
}

export interface SyncResult {
  at: string;
  garmin: GarminSyncResult | null;
  notion: Record<string, number> | null;
  errors: string[];
}

export async function syncGarmin(env: Env, { since = null, dryRun = false, log = () => {} }: { since?: string | null; dryRun?: boolean; log?: Log } = {}): Promise<GarminSyncResult> {
  const state: { downloaded: (string | number)[] } = fs.existsSync(STATE_FILE) ? JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) : { downloaded: [] };
  const done = new Set(state.downloaded.map(String));
  const last = getDb().prepare<[], { d: string | null }>('SELECT MAX(local_date) AS d FROM activity').get()?.d;
  const from = since ?? last ?? null;

  const garmin = new GarminClient(env.GARMIN_API_KEY ?? env.GARMIN_PERSONAL_API_KEY);
  const list = await garmin.activitiesSince(from);
  const todo = list
    .map((a) => ({
      id: String(a.activityId ?? a.id),
      type: (typeof a.activityType === 'string' ? a.activityType : a.activityType?.typeKey) ?? '',
      name: a.activityName ?? '',
      start: a.startTimeLocal ?? a.startTimeGMT ?? ''
    }))
    .filter((a) => isRelevantType(a.type) && !done.has(a.id));
  log(`${list.length} Aktivitäten seit ${from ?? 'Beginn'} gefunden, ${todo.length} neu und relevant.`);
  for (const a of todo) log(`  ${a.start}  ${a.type.padEnd(18)} ${a.name}`);
  if (dryRun || !todo.length) return { found: list.length, new: todo.length, runs: 0, tabata: 0 };

  fs.mkdirSync(ZIP_DIR, { recursive: true });
  const files: string[] = [];
  for (const a of todo) {
    const file = path.join(ZIP_DIR, `${a.id}.zip`);
    fs.writeFileSync(file, await garmin.download(a.id));
    files.push(file);
    state.downloaded.push(a.id);
    await new Promise((r) => setTimeout(r, 300));   // Garmin nicht überlasten
  }
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
  const s = importInputs(files, log);
  return { found: list.length, new: todo.length, runs: s.runs, tabata: s.tabata };
}

/** Fehlermeldung für Anzeige; offline verständlich benannt */
export function errText(e: unknown): string {
  const err = e as { message?: string; cause?: { code?: string } } | null;
  if (err?.message === 'fetch failed' || err?.cause?.code === 'ENOTFOUND') return 'Server nicht erreichbar (Internetverbindung?)';
  return err?.message ?? String(e);
}

let running: Promise<SyncResult> | null = null;
/** Beides synchronisieren; Ergebnis wird als 'last_sync' gespeichert. Läuft nie doppelt. */
export function runSync(env: Env): Promise<SyncResult> {
  if (running) return running;
  running = (async () => {
    const result: SyncResult = { at: new Date().toISOString(), garmin: null, notion: null, errors: [] };
    try { result.garmin = await syncGarmin(env); } catch (e) { result.errors.push(`Garmin: ${errText(e)}`); }
    if (env.NOTION_API_KEY) {
      try { result.notion = await syncNotion(env, () => {}); } catch (e) {
        const body = (e as { body?: string }).body;
        result.errors.push(`Notion: ${errText(body ? { message: body } : e)}`);
      }
    }
    setMeta('last_sync', JSON.stringify(result));
    return result;
  })().finally(() => { running = null; });
  return running;
}

export const lastSync = (): SyncResult | null => { const v = getMeta('last_sync'); return v ? (JSON.parse(v) as SyncResult) : null; };
