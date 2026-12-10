// Garmin Connect Personal API (offiziell, nur lesend).
// Ablauf: API-Key gegen ein Zugriffstoken tauschen, Aktivitäten suchen, FIT-Datei (als ZIP) laden.
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './paths';

const BASE = 'https://personal.connectapi.garmin.com';
const TOKEN_URL = `${BASE}/personalapitoken-service/personal-api/personal-api-key/token`;
const TOKEN_FILE = path.join(DATA_DIR, 'garmin-token.json');

interface Token {
  access: string;
  exp: number;
}

/** Eintrag der Aktivitätsliste (nur die genutzten Felder; Garmin liefert je nach Version andere Namen) */
export interface GarminActivity {
  activityId?: number | string;
  id?: number | string;
  activityType?: { typeKey?: string } | string;
  activityName?: string;
  startTimeLocal?: string;
  startTimeGMT?: string;
}

function jwtExp(token: string): number | null {
  try { return (JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()) as { exp?: number }).exp ?? null; } catch { return null; }
}

async function fetchToken(apiKey: string): Promise<Token> {
  const res = await fetch(TOKEN_URL, { method: 'POST', headers: { Authorization: `ApiKey ${apiKey}`, Accept: '*/*' } });   // wie im offiziellen Client; Antwort ist das Token als Text
  const text = await res.text();
  if (!res.ok) {
    const hint = res.status === 401 || res.status === 403 ? ' Ist der Key abgelaufen oder falsch kopiert? (Garmin Connect → Personal API Key)' : '';
    throw new Error(`Token-Tausch fehlgeschlagen (HTTP ${res.status}).${hint}`);
  }
  type TokenBody = { access_token?: string; accessToken?: string; token?: string; expires_in?: number };
  let body: TokenBody | string;
  try { body = JSON.parse(text) as TokenBody | string; } catch { body = { access_token: text.trim() }; }
  if (typeof body === 'string') body = { access_token: body };
  const access = body.access_token ?? body.accessToken ?? body.token;
  if (!access) throw new Error(`Unerwartete Antwort beim Token-Tausch: Felder ${Object.keys(body).join(', ')}`);
  const exp = jwtExp(access) ?? (body.expires_in ? Math.floor(Date.now() / 1000) + body.expires_in : Math.floor(Date.now() / 1000) + 3000);
  const tok: Token = { access, exp };
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(TOKEN_FILE, JSON.stringify(tok), { mode: 0o600 });
  return tok;
}

export class GarminClient {
  private apiKey: string;
  private token: Token | null = null;

  constructor(apiKey: string | undefined) {
    if (!apiKey) throw new Error('GARMIN_API_KEY fehlt in .env');
    this.apiKey = apiKey;
  }

  async auth(): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    if (!this.token && fs.existsSync(TOKEN_FILE)) {
      try { this.token = JSON.parse(fs.readFileSync(TOKEN_FILE, 'utf8')) as Token; } catch { this.token = null; }
    }
    if (!this.token || this.token.exp - 60 < now) this.token = await fetchToken(this.apiKey);
    return this.token.access;
  }

  get(p: string, opts: { raw: true; retry?: boolean }): Promise<Buffer>;
  get<T = unknown>(p: string, opts?: { raw?: false; retry?: boolean }): Promise<T>;
  async get(p: string, { raw = false, retry = true }: { raw?: boolean; retry?: boolean } = {}): Promise<unknown> {
    const res = await fetch(BASE + p, { headers: { Authorization: `Bearer ${await this.auth()}`, Accept: raw ? 'application/zip, application/x-zip-compressed, application/octet-stream' : 'application/json' } });
    if (res.status === 401 && retry) {
      this.token = null;
      fs.rmSync(TOKEN_FILE, { force: true });
      return raw ? this.get(p, { raw: true, retry: false }) : this.get(p, { raw: false, retry: false });
    }
    if (res.status === 429) throw new Error('Garmin meldet zu viele Anfragen (HTTP 429). Später erneut versuchen.');
    if (!res.ok) throw new Error(`GET ${p} fehlgeschlagen (HTTP ${res.status})`);
    return raw ? Buffer.from(await res.arrayBuffer()) : res.json();
  }

  /** Alle Aktivitäten ab startDate (YYYY-MM-DD), seitenweise */
  async activitiesSince(startDate: string | null, pageSize = 50): Promise<GarminActivity[]> {
    type Page = GarminActivity[] | { activityList?: GarminActivity[]; activities?: GarminActivity[] };
    const out: GarminActivity[] = [];
    for (let start = 0; ; start += pageSize) {
      const q = new URLSearchParams({ start: String(start), limit: String(pageSize), ...(startDate ? { startDate } : {}) });
      const page = await this.get<Page>(`/activitylist-service/activities/search/activities?${q}`);
      const list = Array.isArray(page) ? page : page.activityList ?? page.activities ?? [];
      out.push(...list);
      if (list.length < pageSize) break;
    }
    return out;
  }

  /** Original-FIT-Datei einer Aktivität (Garmin liefert ein ZIP) */
  download(activityId: string): Promise<Buffer> {
    return this.get(`/download-service/files/activity/${activityId}`, { raw: true });
  }
}

/** Nur Aktivitätsarten laden, die die App auswertet */
export const isRelevantType = (typeKey = ''): boolean => /run|hiit|strength|training|cardio/i.test(typeKey);
