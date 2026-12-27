// Kraftpläne vergleichen: gleiche Übungen direkt, sonst Einsatz und Regelmässigkeit.
// Einen «besten» Plan gibt es nicht: Übungen und Ausgangsniveau sind verschieden.
import { median } from '$lib/trend';
import { allPauses, pauseDaysIn, pauseOn } from './pauses';
import { STRENGTH, checkSession, countedSessions, perExercise, verdictOfRatio, type ExerciseStats, type StrengthSession } from './strength';

const MIN_SESSIONS = 4;   // Pläne mit weniger Einheiten nicht zeigen

export interface PlanEffort {
  id: string;
  title: string;
  n: number;
  firstDate: string;
  lastDate: string;
  perWeek: number;
  pauseDays: number;
  /** Arbeitszeit pro Einheit in Minuten */
  workMin: number;
  /** z. B. «20/10 s» */
  form: string;
  pulseTo: number | null;
  complete: number;
}

export interface SharedExercise {
  exercise: string;
  older: { plan: string; reps: number; kg: number | null };
  newer: { plan: string; reps: number; kg: number | null };
  ratio: number;
  verdict: ReturnType<typeof verdictOfRatio>;
}

/** «Kraftraining #14 ab 01.07.2026» -> «#14» */
export const shortPlan = (title: string | null | undefined): string => title?.match(/#\s*\d+/)?.[0].replace(/\s/g, '') ?? title ?? 'ohne Plan';

const med = (v: number[]): number => median(v) ?? 0;

export function comparePlans(all: StrengthSession[]): { plans: PlanEffort[]; shared: SharedExercise[] } {
  const groups = new Map<string, StrengthSession[]>();
  for (const s of all) if (s.plan && s.work.length) groups.set(s.plan.id, [...(groups.get(s.plan.id) ?? []), s]);
  const kept = [...groups].filter(([, v]) => v.length >= MIN_SESSIONS).sort(([, a], [, b]) => b[0].local_date.localeCompare(a[0].local_date));
  const pauses = allPauses();

  const plans = kept.map(([id, v]): PlanEffort => {
    const firstDate = v[0].local_date, lastDate = v.at(-1)!.local_date;
    const days = (Date.parse(lastDate) - Date.parse(firstDate)) / 864e5 + 1, pauseDays = pauseDaysIn(pauses, firstDate, lastDate);
    const checks = v.map((s) => checkSession(s, all)!);
    const pulse = checks.map((c) => c.pulseTo).filter((x): x is number => x != null);
    return {
      id, title: shortPlan(v[0].plan?.title), n: v.length, firstDate, lastDate, pauseDays, perWeek: v.filter((s) => !pauseOn(pauses, s.local_date)).length / Math.max(1, (days - pauseDays) / 7),
      workMin: med(v.map((s) => s.work.reduce((a, x) => a + (x.duration_s ?? 0), 0) / 60)),
      form: `${med(v.map((s) => s.workS ?? 0))}/${med(v.map((s) => s.pauseS ?? 0))} s`,
      pulseTo: pulse.length ? med(pulse) : null, complete: checks.filter((c) => c.complete).length
    };
  });

  // Stand am Ende eines Plans: Median der letzten Einheiten je Übung, nur bei gleicher Intervalldauer vergleichbar
  const levels = kept.map(([, v]) => {
    const counted = countedSessions(v), workS = counted.at(-1)?.workS ?? null, by = new Map<string, ExerciseStats[]>();
    for (const s of counted) if (s.workS === workS) for (const [e, x] of perExercise(s)) by.set(e, [...(by.get(e) ?? []), x]);
    return { plan: shortPlan(v[0].plan?.title), workS, by };
  });
  const shared: SharedExercise[] = [];
  for (const e of new Set(levels.flatMap((l) => [...l.by.keys()]))) {
    const at = levels.filter((l) => (l.by.get(e)?.length ?? 0) >= STRENGTH.minSessions).map((l) => {
      const last = l.by.get(e)!.slice(-STRENGTH.sessions);
      return { plan: l.plan, workS: l.workS, reps: med(last.map((x) => x.reps)), kg: last.at(-1)!.kg, level: med(last.map((x) => x.level)) };
    });
    const [newer, older] = at;
    if (!older || newer.workS !== older.workS || !older.level) continue;
    const ratio = newer.level / older.level;
    shared.push({ exercise: e, older, newer, ratio, verdict: verdictOfRatio(ratio) });
  }
  return { plans, shared: shared.sort((a, b) => b.ratio - a.ratio) };
}

/** Aussage zum Vergleich der beiden neusten Pläne */
export function compareHeadline({ plans, shared }: ReturnType<typeof comparePlans>): string | null {
  const [now, before] = plans;
  if (!before) return null;
  const same = shared.filter((x) => x.newer.plan === now.title && x.older.plan === before.title);
  const up = same.filter((x) => x.verdict === 'up').length, down = same.filter((x) => x.verdict === 'down').length;
  const d = now.perWeek - before.perWeek, often = Math.abs(d) < 0.25 ? 'gleich oft trainiert' : d > 0 ? 'öfter trainiert' : 'seltener trainiert';
  if (!same.length) return `${now.title} gegen ${before.title}: ${often}, keine gemeinsamen Übungen, die sich vergleichen lassen`;
  return `${now.title} gegen ${before.title}: ${often}, ${same.length} gemeinsame ${same.length === 1 ? 'Übung' : 'Übungen'}, davon ${up} besser, ${same.length - up - down} gleich, ${down} schlechter`;
}
