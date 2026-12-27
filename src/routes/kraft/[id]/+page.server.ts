import { error } from '@sveltejs/kit';
import type { ExerciseMapRow } from '$lib/types';
import { getDb } from '$lib/server/db';
import { exerciseLabels } from '$lib/server/queries';
import { planExercises } from '$lib/server/notion-links';
import { strengthFeedback } from '$lib/server/feedback';
import { hrMax } from '$lib/server/protocol';
import { strengthSessions, type StrengthSession } from '$lib/server/strength';
import type { PageServerLoad } from './$types';

const keyOf = (s: StrengthSession): string => [...new Set(s.work.map((x) => x.exercise))].sort().join(',');

export const load: PageServerLoad = ({ params }) => {
  const all = strengthSessions(), s = all.find((x) => x.id === Number(params.id));
  if (!s) error(404, 'Einheit nicht gefunden');
  // vorige Einheit mit denselben Übungen zum Vergleich
  const prev = all.filter((x) => x.start_time < s.start_time && x.workS === s.workS && keyOf(x) === keyOf(s)).at(-1);
  const labels = exerciseLabels(), { plan, sets, work, ...a } = s;
  const mapped = new Set(getDb().prepare<[], Pick<ExerciseMapRow, 'exercise'>>('SELECT exercise FROM exercise_map WHERE notion_page_id IS NOT NULL OR label IS NOT NULL').all().map((m) => m.exercise));
  const used = new Set(work.map((x) => x.exercise));
  const planned = planExercises(plan).map((e) => ({ ...e, done: e.uebungen.some((u) => used.has(u.id)) })).sort((x, y) => Number(y.done) - Number(x.done));
  return {
    a, sets, prev: prev && { id: prev.id, start_time: prev.start_time }, prevSets: prev?.sets ?? [], feedback: strengthFeedback(s, all, labels), hrMax: hrMax(),
    plan: plan && { title: plan.title, url: plan.url, range: plan.range }, planned, unmapped: [...new Set(work.map((x) => x.garmin))].filter((g) => !mapped.has(g)), labels
  };
};
