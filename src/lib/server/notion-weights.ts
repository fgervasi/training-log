// Gewichte aus der App nach Notion übertragen. Einzige Stelle, die nach Notion schreibt:
// nur das Feld «Standard weight» der Übungen im aktuellen Plan, und nur bestätigte Änderungen.
import { Client, isFullPage } from '@notionhq/client';
import type { Env } from './notion';
import { planExercises, type PlanPage } from './notion-links';
import { currentWeight } from './strength';
import { errText } from './sync';

const FIELD = 'Standard weight';

export interface WeightChange {
  /** Übungsvariation in Notion, deren Feld geändert wird */
  variation: string;
  title: string;
  url: string | null;
  old: number | null;
  kg: number;
  /** so viele Pläne nutzen diese Variation; der Wert gilt für alle */
  plans: number;
}

export interface WeightPreview { changes: WeightChange[]; same: number }
export interface WeightPushResult { written: WeightChange[]; outdated: number; errors: string[] }

/** Kennung einer angezeigten Änderung: Weicht Notion oder die App inzwischen ab, passt sie nicht mehr */
export const changeKey = (c: WeightChange): string => `${c.variation}|${c.old ?? ''}|${c.kg}`;

function client(env: Env): Client {
  if (!env.NOTION_API_KEY) throw new Error('NOTION_API_KEY fehlt in .env');
  return new Client({ auth: env.NOTION_API_KEY });
}

function notionError(e: unknown): string {
  const code = (e as { code?: string } | null)?.code;
  if (code === 'restricted_resource') return 'Die Notion-Integration darf nicht schreiben. Schalte in Notion bei der Integration «Inhalt aktualisieren» ein (Update content).';
  if (code === 'unauthorized') return 'Der Notion-Schlüssel in .env ist ungültig';
  if (code === 'object_not_found') return 'Die Übung ist in Notion nicht mehr da oder nicht mit der Integration verbunden';
  return errText(e);
}

/** Vergleicht die Gewichte der App mit dem Stand in Notion. Liest nur. */
async function compare(notion: Client, plan: PlanPage | null): Promise<WeightPreview> {
  const out: WeightPreview = { changes: [], same: 0 };
  for (const e of planExercises(plan).filter((x) => /strength/i.test(String(x.mode ?? '')))) {
    const kg = e.uebungen.map((u) => currentWeight(u.id)).find((x) => x != null);
    if (kg == null) continue;
    const page = await notion.pages.retrieve({ page_id: e.id });
    const field = isFullPage(page) ? page.properties[FIELD] : undefined;
    if (!isFullPage(page) || field?.type !== 'number') throw new Error(`Das Zahlenfeld «${FIELD}» fehlt in Notion`);
    if (field.number === kg) { out.same++; continue; }
    const used = page.properties['Training Plan'];
    out.changes.push({ variation: e.id, title: e.title ?? '', url: e.url, old: field.number, kg, plans: used?.type === 'relation' ? used.relation.length : 1 });
  }
  return out;
}

export async function previewWeights(env: Env, plan: PlanPage | null): Promise<WeightPreview> {
  try { return await compare(client(env), plan); } catch (e) { throw new Error(`Notion: ${notionError(e)}`); }
}

/** Schreibt die bestätigten Änderungen. Was sich seit der Vorschau geändert hat, bleibt unberührt. */
export async function pushWeights(env: Env, plan: PlanPage | null, confirmed: string[]): Promise<WeightPushResult> {
  const { changes } = await previewWeights(env, plan), notion = client(env);
  const todo = changes.filter((c) => confirmed.includes(changeKey(c)));
  const out: WeightPushResult = { written: [], outdated: confirmed.length - todo.length, errors: [] };
  for (const c of todo) {
    try {
      await notion.pages.update({ page_id: c.variation, properties: { [FIELD]: { number: c.kg } } });
      out.written.push(c);
    } catch (e) { out.errors.push(`${c.title}: ${notionError(e)}`); }
  }
  return out;
}
