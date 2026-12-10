// Notion: die drei Datenbanken generisch laden. Die Feldnamen werden nicht fest
// erwartet, sondern aus dem Schema gelesen; Relationen werden über die Seiten-IDs aufgelöst.
import { Client, isFullPage } from '@notionhq/client';
import type { PageObjectResponse } from '@notionhq/client/build/src/api-endpoints';
import type { NotionDbKey, NotionValue } from '$lib/types';
import { getDb } from './db';
import { applyMappingFile } from './mapping';
import type { Log } from './importer';

/** Umgebungsvariablen, die Sync und Notion lesen */
export type Env = Record<string, string | undefined>;

export const NOTION_DBS: Record<NotionDbKey, { env: string; label: string }> = {
  plan: { env: 'NOTION_DB_PLAN', label: 'Trainingsplan' },
  variation: { env: 'NOTION_DB_VARIATION', label: 'Übungsvariation' },
  uebungen: { env: 'NOTION_DB_UEBUNGEN', label: 'Übungen' }
};

type Property = PageObjectResponse['properties'][string];
type RichText = { plain_text: string }[];

const plain = (arr: RichText | null | undefined): string => (arr || []).map((x) => x.plain_text).join('');

/** Rollup-Elemente sind ähnlich aufgebaut wie Eigenschaften, aber anders typisiert */
const simplifyLoose = (x: unknown): NotionValue => simplify(x as Property);

/** Notion-Eigenschaft -> einfacher JS-Wert */
export function simplify(p: Property): NotionValue {
  switch (p.type) {
    case 'title': return plain(p.title);
    case 'rich_text': return plain(p.rich_text);
    case 'number': return p.number;
    case 'checkbox': return p.checkbox;
    case 'select': return p.select?.name ?? null;
    case 'status': return p.status?.name ?? null;
    case 'multi_select': return p.multi_select.map((o) => o.name);
    case 'date': return p.date ? (p.date.end ? { start: p.date.start, end: p.date.end } : p.date.start) : null;
    case 'relation': return p.relation.map((r) => r.id);
    case 'url': return p.url;
    case 'email': return p.email;
    case 'phone_number': return p.phone_number;
    case 'formula': {
      const f = p.formula;
      switch (f.type) {
        case 'string': return f.string;
        case 'number': return f.number;
        case 'boolean': return f.boolean;
        case 'date': return f.date ? (f.date.end ? { start: f.date.start, end: f.date.end } : f.date.start) : null;
        default: return null;
      }
    }
    case 'rollup': {
      const r = p.rollup;
      if (r.type === 'array') return r.array.map(simplifyLoose);
      if (r.type === 'number') return r.number;
      if (r.type === 'date') return r.date ? (r.date.end ? { start: r.date.start, end: r.date.end } : r.date.start) : null;
      return null;
    }
    case 'people': return p.people.map((u) => ('name' in u && u.name) || u.id);
    case 'files': return p.files.map((f) => f.name);
    case 'created_time': return p.created_time;
    case 'last_edited_time': return p.last_edited_time;
    case 'unique_id': return p.unique_id ? `${p.unique_id.prefix ?? ''}${p.unique_id.number}` : null;
    default: return null;
  }
}

const dateOnly = (v: NotionValue | undefined): string | null =>
  typeof v === 'string' ? v.slice(0, 10) : v && typeof v === 'object' && 'start' in v ? v.start?.slice(0, 10) ?? null : null;

export async function syncNotion(env: Env = process.env, log: Log = console.log): Promise<Record<string, number>> {
  if (!env.NOTION_API_KEY) throw new Error('NOTION_API_KEY fehlt in .env');
  const notion = new Client({ auth: env.NOTION_API_KEY });
  const db = getDb();
  const now = new Date().toISOString();
  const upsertSchema = db.prepare('INSERT INTO notion_schema (db, title, props) VALUES (?, ?, ?) ON CONFLICT(db) DO UPDATE SET title = excluded.title, props = excluded.props');
  const upsertPage = db.prepare(`INSERT INTO notion_page (id, db, title, date, props, url, synced_at) VALUES (@id, @db, @title, @date, @props, @url, @synced_at)
    ON CONFLICT(id) DO UPDATE SET db = excluded.db, title = excluded.title, date = excluded.date, props = excluded.props, url = excluded.url, synced_at = excluded.synced_at`);
  const summary: Record<string, number> = {};

  for (const [key, cfg] of Object.entries(NOTION_DBS) as [NotionDbKey, (typeof NOTION_DBS)[NotionDbKey]][]) {
    const id = env[cfg.env];
    if (!id) { log(`${cfg.label}: ${cfg.env} fehlt in .env, übersprungen`); continue; }
    const meta = await notion.databases.retrieve({ database_id: id });
    if (!('properties' in meta)) throw new Error(`${cfg.label}: Datenbank ohne Zugriff auf die Eigenschaften`);
    const title = 'title' in meta ? plain(meta.title) : '';
    const types: Record<string, string> = Object.fromEntries(Object.entries(meta.properties).map(([n, p]) => [n, p.type]));
    const titleProp = Object.keys(types).find((n) => types[n] === 'title');
    const dateProps = Object.keys(types).filter((n) => types[n] === 'date');
    const dateProp = dateProps.find((n) => /start|beginn|von/i.test(n)) ?? dateProps[0];
    upsertSchema.run(key, title, JSON.stringify(types));

    const pages: PageObjectResponse[] = [];
    let cursor: string | undefined;
    do {
      const res = await notion.databases.query({ database_id: id, start_cursor: cursor, page_size: 100 });
      pages.push(...res.results.filter(isFullPage));
      cursor = res.has_more ? res.next_cursor ?? undefined : undefined;
    } while (cursor);

    db.transaction(() => {
      for (const pg of pages) {
        const props = Object.fromEntries(Object.entries(pg.properties).map(([n, p]) => [n, simplify(p)]));
        upsertPage.run({ id: pg.id, db: key, title: titleProp ? props[titleProp] : null, date: dateProp ? dateOnly(props[dateProp]) : null,
          props: JSON.stringify(props), url: pg.url, synced_at: now });
      }
      // In Notion gelöschte Seiten entfernen; Zuordnungen darauf vorher lösen (Fremdschlüssel)
      db.prepare('UPDATE exercise_map SET notion_page_id = NULL WHERE notion_page_id IN (SELECT id FROM notion_page WHERE db = ? AND synced_at < ?)').run(key, now);
      db.prepare('DELETE FROM notion_page WHERE db = ? AND synced_at < ?').run(key, now);
    })();
    summary[key] = pages.length;
    log(`\n${cfg.label} („${title}“): ${pages.length} Seiten`);
    for (const [n, t] of Object.entries(types)) log(`  - ${n}: ${t}${n === titleProp ? ' (Titel)' : ''}${n === dateProp ? ' (Datum für Verknüpfung)' : ''}`);
  }
  applyMappingFile(db);   // Zuordnungen aus mapping/exercises.json jetzt mit Notion-IDs verknüpfen
  return summary;
}
