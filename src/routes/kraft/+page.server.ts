import { fail } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import type { Status } from '$lib/types';
import { PAUSE_KINDS } from '$lib/pause-kinds';
import { sessionVerdicts, strengthStatus } from '$lib/server/feedback';
import { planExercises } from '$lib/server/notion-links';
import { changeKey, previewWeights, pushWeights } from '$lib/server/notion-weights';
import { afterPause, allPauses, pauseOn } from '$lib/server/pauses';
import { compareHeadline, comparePlans, shortPlan } from '$lib/server/plan-compare';
import { exerciseLabels } from '$lib/server/queries';
import { STRENGTH, allWeights, checkSession, countedSessions, deleteWeight, exerciseTrends, perExercise, saveWeight, strengthSessions, verdictOfRatio } from '$lib/server/strength';
import { median } from '$lib/trend';
import { getDb } from '$lib/server/db';
import type { Actions, PageServerLoad } from './$types';

const LIST = 10;   // so viele Einheiten zeigt die Liste, ältere auf Klick
/** Plan der letzten Krafteinheit; er gilt auf dieser Seite als der aktuelle */
const currentPlan = () => strengthSessions().filter((s) => s.work.length).at(-1)?.plan ?? null;
const med = (v: number[]): number | null => median(v);

export const load: PageServerLoad = ({ url }) => {
  const all = strengthSessions().filter((s) => s.work.length), labels = exerciseLabels(), pauses = allPauses();
  const latest = all.at(-1), current = all.filter((s) => s.plan?.id === latest?.plan?.id), counted = countedSessions(current);

  // 1. Umsetzung: die letzten Einheiten
  const checks = all.map((s) => ({ id: s.id, start_time: s.start_time, local_date: s.local_date, plan: s.plan?.id, c: checkSession(s, all)! }));
  const recent = checks.filter((x) => x.plan === latest?.plan?.id).slice(-STRENGTH.recent);
  const complete = recent.filter((x) => x.c.complete).length, pulse = recent.filter((x) => x.c.pulseUp != null), rising = pulse.filter((x) => x.c.pulseUp).length;
  const known = recent.some((x) => x.c.usual != null);

  // 2. Fortschritt im aktuellen Plan; nicht zählbare und zu neue Übungen gehören dazu, aber ohne Urteil
  const trends = exerciseTrends(counted), by = new Map(trends.map((t) => [t.e, t]));
  const planOrder = planExercises(latest?.plan).flatMap((e) => e.uebungen.map((u) => u.id));
  const onBoard = new Set(planExercises(latest?.plan).filter((e) => e.equipment.some((x) => /vibration|vibro/i.test(x))).flatMap((e) => e.uebungen.map((u) => u.id)));
  const done = [...new Set(counted.slice(-STRENGTH.recent).flatMap((s) => s.work.map((x) => x.exercise)))]
    .sort((a, b) => (planOrder.indexOf(a) + 1 || 99) - (planOrder.indexOf(b) + 1 || 99));
  const exercises = done.map((e) => {
    const t = by.get(e), own = counted.flatMap((s) => perExercise(s).get(e) ?? []);
    const first = med(own.slice(0, STRENGTH.sessions).map((x) => x.level)), sets = counted.flatMap((s) => s.work.filter((x) => x.exercise === e));
    return {
      e, trend: t ?? null, verdict: t ? verdictOfRatio(t.ratio) : null,
      board: onBoard.has(e),
      since: t && first && !onBoard.has(e) && own.length >= 2 * STRENGTH.sessions ? t.level / first - 1 : null,
      countable: !sets.some((x) => x.unreliable) && sets.some((x) => x.reps_ok != null)
    };
  });
  const n = (v: string) => exercises.filter((x) => x.verdict === v).length;
  const status: Status = trends.length < STRENGTH.minCommon ? 'info' : strengthStatus(trends);

  // Verlauf einer Übung über alle Pläne
  const names = [...new Set(all.flatMap((s) => s.work.map((x) => x.exercise)))];
  const asked = url.searchParams.get('ex');
  const ex = asked && names.includes(asked) ? asked : trends[0]?.e ?? names[0] ?? '';
  const history = all.flatMap((s) => {
    const sets = s.work.filter((x) => x.exercise === ex);
    return sets.length ? [{ id: s.id, start_time: s.start_time, local_date: s.local_date, plan: shortPlan(s.plan?.title), workS: s.workS, kg: sets[0].kg, unreliable: sets.some((x) => x.unreliable), reps: sets.map((x) => x.reps_ok).filter((x): x is number => x != null) }] : [];
  });

  // Gewichte: Hantelübungen des Kraftblocks im aktuellen Plan und alles, was schon eingetragen ist
  const equipment = (id: string): string => String(JSON.parse(getDb().prepare<[string], { props: string }>('SELECT props FROM notion_page WHERE id = ?').get(id)?.props ?? '{}')['Basic equipment'] ?? '');
  const weights = allWeights();
  const weighted = [...new Set([...planExercises(latest?.plan).filter((e) => /strength/i.test(String(e.mode ?? ''))).flatMap((e) => e.uebungen.map((u) => u.id)).filter((id) => /kurzhantel|langhantel/i.test(equipment(id))), ...weights.map((w) => w.exercise)])];

  const showAll = url.searchParams.has('alle'), verdictOf = sessionVerdicts();
  const list = [...all].reverse().slice(0, showAll ? undefined : LIST).map((s) => {
    const v = verdictOf({ id: s.id, type: 'tabata', route_id: null, start_time: s.start_time, duration_s: s.duration_s });
    const pause = pauseOn(pauses, s.local_date)?.kind;
    return { id: s.id, start_time: s.start_time, plan: shortPlan(s.plan?.title), status: v?.status ?? ('info' as Status), note: v?.headline ?? '',
      pause: pause ? PAUSE_KINDS[pause].label : afterPause(pauses, s.local_date) ? 'nach Pause' : null };
  });
  const compare = comparePlans(all);
  return {
    total: all.length, all: showAll, sessions: list, labels, pauses, plan: shortPlan(latest?.plan?.title), planN: current.length,
    impl: { n: recent.length, complete, rising, pulse: pulse.length, known, rise: STRENGTH.pulseRise,
      points: checks.filter((x) => x.plan === latest?.plan?.id && x.c.pulseFrom != null).map((x) => ({ id: x.id, start_time: x.start_time, local_date: x.local_date, from: x.c.pulseFrom!, to: x.c.pulseTo!, complete: x.c.complete })) },
    progress: { status, up: n('up'), same: n('same'), down: n('down'), judged: trends.length, need: STRENGTH.minCommon, perSide: STRENGTH.sessions },
    exercises, names: names.map((e) => ({ e, label: labels[e]?.label ?? e })).sort((a, b) => a.label.localeCompare(b.label)), ex, history,
    compare: compareHeadline(compare),
    // Übertragen lässt sich, was im aktuellen Plan steht und ein Gewicht hat
    canPush: weighted.some((e) => planOrder.includes(e) && weights.some((w) => w.exercise === e)),
    weights: weighted.map((e) => ({ e, rows: weights.filter((w) => w.exercise === e).reverse() })), today: new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Zurich' })
  };
};

export const actions: Actions = {
  weight: async ({ request }) => {
    const f = await request.formData();
    try {
      saveWeight(String(f.get('exercise') ?? ''), String(f.get('from_date') ?? ''), Number(String(f.get('kg') ?? '').replace(',', '.')));
    } catch (e) { return fail(400, { error: (e as Error).message }); }
    return { ok: true };
  },
  deleteWeight: async ({ request }) => {
    deleteWeight(Number((await request.formData()).get('id')));
    return { ok: true };
  },
  // Zuerst zeigen, was sich in Notion ändern würde; geschrieben wird erst mit `notionPush`
  notionPreview: async () => {
    try {
      const { changes, same } = await previewWeights(env, currentPlan());
      return { preview: { same, changes: changes.map((c) => ({ ...c, key: changeKey(c) })) } };
    } catch (e) { return fail(502, { notionError: (e as Error).message }); }
  },
  notionPush: async ({ request }) => {
    const confirmed = (await request.formData()).getAll('change').map(String);
    try {
      return { pushed: await pushWeights(env, currentPlan(), confirmed) };
    } catch (e) { return fail(502, { notionError: (e as Error).message }); }
  }
};
