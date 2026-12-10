import { error } from '@sveltejs/kit';
import type { ActivityRow, ExerciseMapRow, StrengthSetRow } from '$lib/types';
import { getDb } from '$lib/server/db';
import { exerciseLabels, repLimits, markReps } from '$lib/server/queries';
import { planForActivity, planExercises } from '$lib/server/notion-links';
import { tabataFeedback } from '$lib/server/feedback';
import { hrMax } from '$lib/server/protocol';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params }) => {
  const db = getDb();
  const a = db.prepare<[string], ActivityRow>("SELECT * FROM activity WHERE id = ? AND type = 'tabata'").get(params.id);
  if (!a) error(404, 'Einheit nicht gefunden');
  const limits = repLimits();
  const setsOfActivity = db.prepare<[number], StrengthSetRow>('SELECT * FROM strength_set WHERE activity_id = ? ORDER BY idx');
  const sets = markReps(setsOfActivity.all(a.id), limits);
  const active = sets.filter((s) => s.round != null && s.round > 0);
  // vorige Einheit mit denselben Übungen zum Vergleich
  const exKey = [...new Set(active.map((s) => s.exercise))].sort().join(',');
  const prevCandidates = db.prepare<[string], { id: number; start_time: string; ex: string }>(`SELECT a.id, a.start_time, GROUP_CONCAT(DISTINCT s.exercise) AS ex FROM activity a JOIN strength_set s ON s.activity_id = a.id
    WHERE a.type = 'tabata' AND a.start_time < ? AND s.round > 0 GROUP BY a.id ORDER BY a.start_time DESC LIMIT 30`).all(a.start_time);
  const prev = prevCandidates.find((p) => p.ex.split(',').sort().join(',') === exKey);
  const prevSets = prev ? markReps(setsOfActivity.all(prev.id), limits) : [];
  const plan = planForActivity(a.local_date, a.workout);
  const mapRows = db.prepare<[], Omit<ExerciseMapRow, 'checked'>>('SELECT exercise, notion_page_id, label FROM exercise_map').all();
  const used = new Set(active.map((s) => s.exercise));
  const usedNotion = new Set(mapRows.filter((m) => used.has(m.exercise) && m.notion_page_id).map((m) => m.notion_page_id));
  const unmapped = [...used].filter((e) => !mapRows.some((m) => m.exercise === e && (m.notion_page_id || m.label)));
  const planned = planExercises(plan).map((e) => ({ ...e, done: e.uebungen.some((u) => usedNotion.has(u.id)) }))
    .sort((x, y) => Number(y.done) - Number(x.done));
  const labels = exerciseLabels();
  // frühere Einheiten (letzte 15) für den Vergleich pro Übung
  const prior = markReps(db.prepare<[string], StrengthSetRow>(`SELECT s.*, a.start_time FROM strength_set s JOIN activity a ON a.id = s.activity_id
    WHERE a.id IN (SELECT id FROM activity WHERE type = 'tabata' AND start_time < ? ORDER BY start_time DESC LIMIT 15)`).all(a.start_time), limits);
  return { a, sets, prev, prevSets, feedback: tabataFeedback(sets, prior, labels), hrMax: hrMax(), plan: plan && { title: plan.title, url: plan.url, range: plan.range }, planned, unmapped, labels };
};
