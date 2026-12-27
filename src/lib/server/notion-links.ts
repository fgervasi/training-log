// Notion-Seiten lesen und Relationen auflösen.
import type { NotionDbKey, NotionPage, NotionPageRow, NotionProps, NotionValue } from '$lib/types';
import { getDb } from './db';

export interface NotionSchema {
  title: string | null;
  props: Record<string, string>;
}

export interface DateRange {
  start: string | null;
  end: string | null;
}

/** Plan mit Zeitraum (Start ist gesetzt) */
export interface PlanPage extends NotionPage {
  range: DateRange & { start: string };
  kind?: 'run';
}

export interface ResolvedLink {
  id: string;
  title: string | null;
  db: NotionDbKey;
  url: string | null;
  children: ResolvedField[];
}
export type ResolvedField =
  | { name: string; type: string; linked: ResolvedLink[]; value?: undefined }
  | { name: string; type: string | undefined; value: NotionValue; linked?: undefined };

export interface PlanExercise {
  id: string;
  title: string | null;
  url: string | null;
  field: string;
  mode: NotionValue;
  sets: NotionValue;
  work: NotionValue;
  pause: NotionValue;
  reps: NotionValue;
  /** Zusatzgeräte, z. B. Vibrationsboard */
  equipment: string[];
  uebungen: { id: string; title: string | null; url: string | null }[];
}

export type PlanKind = 'strength' | 'run';

function rowToPage(r: NotionPageRow): NotionPage;
function rowToPage(r: NotionPageRow | undefined): NotionPage | undefined;
function rowToPage(r: NotionPageRow | undefined): NotionPage | undefined {
  return r && { ...r, props: JSON.parse(r.props) as NotionProps };
}

export function getPage(id: string): NotionPage | undefined {
  return rowToPage(getDb().prepare<[string], NotionPageRow>('SELECT * FROM notion_page WHERE id = ?').get(id));
}

export function pagesOf(dbKey: NotionDbKey): NotionPage[] {
  return getDb().prepare<[string], NotionPageRow>('SELECT * FROM notion_page WHERE db = ? ORDER BY title').all(dbKey).map((r) => rowToPage(r));
}

export function schemaOf(dbKey: NotionDbKey): NotionSchema | null {
  const r = getDb().prepare<[string], { title: string | null; props: string }>('SELECT * FROM notion_schema WHERE db = ?').get(dbKey);
  return r ? { title: r.title, props: JSON.parse(r.props) as Record<string, string> } : null;
}

/** Ersetzt Relations-IDs durch {id, title, db}; depth 2 löst auch Relationen der verknüpften Seiten auf. */
export function resolve(page: NotionPage, depth = 2): NotionPage & { fields: ResolvedField[] } {
  const schema = schemaOf(page.db)?.props || {};
  const fields: ResolvedField[] = [];
  for (const [name, value] of Object.entries(page.props)) {
    const type = schema[name];
    if (type === 'title') continue;
    if (type === 'relation' && Array.isArray(value)) {
      const linked = value.map((id) => (typeof id === 'string' ? getPage(id) : undefined)).filter((p): p is NotionPage => !!p);
      fields.push({ name, type, linked: linked.map((p) => ({ id: p.id, title: p.title, db: p.db, url: p.url, children: depth > 1 ? resolve(p, depth - 1).fields : [] })) });
    } else if (value != null && value !== '' && !(Array.isArray(value) && !value.length)) {
      fields.push({ name, type, value });
    }
  }
  return { ...page, fields };
}

/** Trainingsplan-Einträge an einem Datum (YYYY-MM-DD) */
export function plansOn(date: string) {
  return getDb().prepare<[string], NotionPageRow>("SELECT * FROM notion_page WHERE db = 'plan' AND date = ?").all(date).map((r) => resolve(rowToPage(r)));
}

export interface NotionDbStatus {
  db: NotionDbKey;
  n: number;
  at: string | null;
}

export function notionStatus(): Partial<Record<NotionDbKey, NotionDbStatus>> {
  const db = getDb();
  return Object.fromEntries(db.prepare<[], NotionDbStatus>('SELECT db, COUNT(*) n, MAX(synced_at) at FROM notion_page GROUP BY db').all().map((r) => [r.db, r]));
}

// ---- Trainingspläne als Zeiträume -------------------------------------------

const dateOnly = (v: NotionValue | undefined): string | null =>
  typeof v === 'string' ? v.slice(0, 10) : v && typeof v === 'object' && 'start' in v ? v.start?.slice(0, 10) ?? null : null;

const asText = (v: NotionValue | undefined): string => (typeof v === 'string' ? v : '');

/** Start/Ende eines Plans aus seinen Datumsfeldern (Start_Date / End_Date o. ä.) */
export function dateRange(page: NotionPage): DateRange {
  const schema = schemaOf(page.db)?.props || {};
  const dates = Object.keys(schema).filter((n) => schema[n] === 'date');
  const s = dates.find((n) => /start|beginn|von/i.test(n)) ?? dates[0];
  const e = dates.find((n) => /end|ende|bis/i.test(n) && n !== s);
  const start = s ? dateOnly(page.props[s]) : null;
  return { start, end: e ? dateOnly(page.props[e]) : start };
}

export const KIND: Record<PlanKind, RegExp> = { strength: /tabata|strength|kraft/i, run: /run|lauf/i };

const hasStart = <P extends { range: DateRange }>(p: P): p is P & { range: { start: string } } => !!p.range.start;

const typePropOf = (schema: Record<string, string>): string | undefined =>
  Object.keys(schema).find((n) => /^typ(e)?$/i.test(n) && (schema[n] === 'select' || schema[n] === 'status'));

const lastTitleLine = (p: NotionPage): string | null =>
  (p.title || '').split('\n').filter(Boolean).at(-1)?.replace(/^#\s*/, '') ?? p.title;

/** Pläne, die an `date` gelten und zur Art passen; der mit den meisten verknüpften Übungen zuerst */
export function plansFor(date: string, kind: PlanKind = 'strength'): PlanPage[] {
  const schema = schemaOf('plan')?.props || {};
  const typeProp = typePropOf(schema);
  const relCount = (p: NotionPage): number => Object.keys(schema).filter((n) => schema[n] === 'relation').reduce((s, n) => {
    const v = p.props[n];
    return s + (Array.isArray(v) ? v.length : 0);
  }, 0);
  return pagesOf('plan')
    .map((p) => ({ ...p, range: dateRange(p), title: lastTitleLine(p) }))
    .filter(hasStart)
    .filter((p) => p.range.start <= date && (!p.range.end || date <= p.range.end))
    .filter((p) => !typeProp || KIND[kind].test(asText(p.props[typeProp])))
    .sort((a, b) => relCount(b) - relCount(a) || b.range.start.localeCompare(a.range.start));
}

export const planFor = (date: string, kind?: PlanKind): PlanPage | null => plansFor(date, kind)[0] ?? null;

/**
 * Plan zu einer Aktivität: Trägt das Garmin-Workout eine Nummer ("Tabata #15", "Tabata 13"),
 * gilt der Kraftplan mit dieser Nummer ("Kraftraining #15"), sonst der am Datum gültige Plan.
 */
export function planForActivity(date: string, workout: string | null, kind: PlanKind = 'strength'): PlanPage | null {
  const num = workout?.match(/#?\s*(\d+)\s*$/)?.[1];
  if (num && kind === 'strength') {
    const byNum = strengthPlans().find((p) => new RegExp(`#\\s*${num}(\\D|$)`).test(p.title ?? ''));
    if (byNum) return byNum;
  }
  return planFor(date, kind);
}

const pick = (props: NotionProps, re: RegExp): NotionValue => { const k = Object.keys(props).find((n) => re.test(n)); return k ? props[k] : null; };

/** Übungen eines Plans: Plan -> Variation -> Übung, mit Sätzen und Arbeits-/Pausenzeit */
export function planExercises(plan: NotionPage | null | undefined): PlanExercise[] {
  if (!plan) return [];
  const out: PlanExercise[] = [];
  for (const [name, value] of Object.entries(plan.props)) {
    if (!Array.isArray(value)) continue;
    for (const id of value) {
      const v = typeof id === 'string' ? getPage(id) : null;
      if (!v || v.db !== 'variation') continue;
      const ueIds = Object.values(v.props).filter(Array.isArray).flat().filter((x): x is string => typeof x === 'string');
      const uebungen = ueIds.map(getPage).filter((p): p is NotionPage => p?.db === 'uebungen').map((p) => ({ id: p.id, title: p.title, url: p.url }));
      out.push({
        id: v.id, title: v.title, url: v.url, field: name,
        mode: pick(v.props, /^mode$/i), sets: pick(v.props, /^sets?$|sätze/i),
        work: pick(v.props, /work/i), pause: pick(v.props, /pause/i), reps: pick(v.props, /^repetitions?$|wiederhol/i),
        equipment: [pick(v.props, /equipment|zusatzger/i)].flat().filter((x): x is string => typeof x === 'string' && !!x),
        uebungen
      });
    }
  }
  return out;
}

/** IDs der Notion-Übungen, die in Kraft-/Tabata-Plänen vorkommen */
export function plannedUebungIds(): Set<string> {
  const ids = new Set<string>();
  for (const p of pagesOf('plan')) for (const e of planExercises(p)) for (const u of e.uebungen) ids.add(u.id);
  return ids;
}

let plansCache: { key: string | null; value: PlanPage[] | null } = { key: null, value: null };
/** Alle Kraft-/Tabata-Pläne mit Zeitraum, neueste zuerst (ohne leere Seiten). Zwischengespeichert bis zum nächsten Notion-Sync. */
export function strengthPlans(): PlanPage[] {
  const key = getDb().prepare<[], { k: string | null }>('SELECT MAX(synced_at) k FROM notion_page').get()?.k ?? null;
  if (plansCache.key === key && plansCache.value) return plansCache.value;
  const value = computeStrengthPlans();
  plansCache = { key, value };
  return value;
}

function computeStrengthPlans(): PlanPage[] {
  const schema = schemaOf('plan')?.props || {};
  const typeProp = typePropOf(schema);
  return pagesOf('plan')
    .map((p) => ({ ...p, range: dateRange(p), title: lastTitleLine(p) }))
    .filter(hasStart)
    .filter((p) => !typeProp || KIND.strength.test(asText(p.props[typeProp])))
    .filter((p) => planExercises(p).length)
    .sort((a, b) => b.range.start.localeCompare(a.range.start));
}


/** Lauf-Pläne (Type z. B. "Running") mit Zeitraum */
export function runningPlans(): PlanPage[] {
  const schema = schemaOf('plan')?.props || {};
  const typeProp = typePropOf(schema);
  if (!typeProp) return [];
  return pagesOf('plan')
    .filter((p) => KIND.run.test(asText(p.props[typeProp])))
    .map((p) => ({ ...p, range: dateRange(p), kind: 'run' as const, title: (p.title || '').trim() }))
    .filter(hasStart)
    .sort((a, b) => b.range.start.localeCompare(a.range.start));
}

/** Wortstämme (erste 4 Buchstaben, Wörter ab 4 Zeichen) für den Vergleich Plan <-> Garmin-Workout */
export function stems(text: string | null | undefined): Set<string> {
  return new Set((text || '').toLowerCase().normalize('NFD').replace(/[^a-z0-9 ]/g, ' ').split(/\s+/)
    .filter((w) => w.length >= 4 && !['running', 'training'].includes(w)).map((w) => w.slice(0, 4)));
}
