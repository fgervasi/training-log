// Kurzes Feedback pro Einheit und die Karten der Startseite «Bin ich auf Kurs?».
// Jede Bewertung: status (good | mid | bad | unsure | info), eine Kernaussage, ein paar Fakten mit Einordnung,
// ein Tipp für das nächste Mal und eine kurze Erklärung, warum das wichtig ist.
import type { ActivityRow, ExerciseLabels, Fact, Lap, PauseRow, Status, StrengthSetRow, Verdict } from '$lib/types';
import { getDb, type DB } from './db';
import { lapsOf, zoneTime, type ZoneTime } from './laps';
import { check4x4, hrMax, routeRefs, PROTOCOL, PROTOCOL_TEXT, type Check4x4, type RouteRefs } from './protocol';
import { exerciseLabels, markReps, repLimits, weekOf, type MarkedSet, type RepSet } from './queries';
import { fmtDur, fmtPace, fmtNum } from '$lib/format';
import { WEEKLY, GOALS } from './targets';
import { trend } from '$lib/trend';
import { allPauses, pauseOn, afterPause, pauseDaysIn } from './pauses';
import { PAUSE_KINDS } from '$lib/pause-kinds';

/** Tage, die für Vergleiche nicht zählen: während einer Pause und in den ersten Tagen nach Krankheit/Verletzung */
function skipDay(pauses: PauseRow[]): (date: string) => boolean {
  return (date) => !!pauseOn(pauses, date) || !!afterPause(pauses, date);
}

type Num = number | null | undefined;
const mean = (v: number[]): number | null => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null);
const median = (v: Num[]): number | null => { const a = v.filter((x): x is number => x != null).sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] : null; };
const iso = (d: Date): string => d.toISOString().slice(0, 10);
const daysAgo = (n: number): string => { const d = new Date(); d.setUTCDate(d.getUTCDate() - n); return iso(d); };
const pct = (v: number): string => `${Math.round(v * 100)} %`;
const signed = (v: number, unit = ''): string => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(Math.round(v))}${unit}`;

/**
 * Schwellen der Ampeln. Die Sollwerte des 4×4 stehen in PROTOCOL (protocol.ts), die Wochenziele in targets.ts.
 * Erklärungen dazu im README unter «Bewertungsregeln».
 */
export const THRESHOLDS = {
  // Lockerer/langer Lauf: Anteil der Zeit im Zielpuls
  zone: { good: 0.7, mid: 0.4, minS: 300 },
  // Vergleich mit den anderen Läufen derselben Strecke: darunter gilt es als «gleich».
  // bestFaster: das schnellste Intervall dort nur nennen, wenn es mindestens 2 % schneller war als heute
  route: { sameS: 15, sameBpm: 2, minRuns: 3, bestFaster: 1.02 },
  // Tabata gegen das letzte Mal. Aus deinen Daten: Eine Übung schwankt um etwa 9 %, der Schnitt einer Einheit um 3–5 %.
  tabata: { exerciseUp: 1.1, exerciseDown: 0.9, good: 1.05, bad: 0.95, dropTip: 0.3, dropMinReps: 4, minCommon: 3 },
  // Karte Intensität: Anteil der Einheiten im Ziel (gut) bzw. mindestens teilweise (mittel)
  intensity: { good: 0.6, mid: 0.3, runs: 10 },
  // Karte Regelmässigkeit: Anteil am Wochenziel; ab so vielen Pausentagen zählt eine Woche nicht
  regularity: { met: 0.9, bad: 0.5, pauseWeekDays: 4 },
  // Karte Ausdauer: Tempo pro Herzschlag, letzte 4 Wochen gegen die 4 davor
  endurance: { change: 0.02, minRuns: 3 },
  // Karte Kraft: Ø Wiederholungen je Übung, letzte 4 Wochen gegen die 4 davor
  strength: { up: 1.05, down: 0.95, minSets: 3, minExercises: 3 }
};
const T = THRESHOLDS;

/** Lauf mit den Feldern, die das Feedback braucht */
type RunInfo = Pick<ActivityRow, 'id' | 'route_id'> & Partial<Pick<ActivityRow, 'duration_s' | 'avg_hr'>>;

/** Karte der Startseite: Bewertung mit Schlüssel und Link */
export interface Card extends Verdict {
  key: string;
  href: string | null;
}

/* ---------- Lauf ---------- */

export function runFeedback(run: RunInfo, laps: Lap[] = lapsOf(run.id), protocol: Check4x4 | null = null, refs: RouteRefs | null = null): Verdict | null {
  if (protocol) return feedback4x4(protocol, laps, refs);
  const zone = zoneTime(run.id, laps);
  if (zone && zone.total > T.zone.minS) return feedbackZone(zone);
  return feedbackRoute(run);
}

function feedback4x4(p: Check4x4, laps: Lap[], refs: RouteRefs | null): Verdict {
  const facts: Fact[] = [
    { text: `Belastungspuls Ø ${fmtNum(p.workHr)} bpm = ${pct(p.workPct ?? 0)} der HFmax`, ref: `Ziel ${PROTOCOL_TEXT.workRange}`, ok: (p.workPct ?? 0) >= PROTOCOL.workLow },
    { text: `${fmtDur(p.zoneS)} über ${p.lo} bpm`, ref: `Ziel mindestens ${PROTOCOL_TEXT.goodTime}`, ok: p.zoneS >= PROTOCOL.goodS },
    { text: `Erholung Ø ${fmtNum(p.recHr)} bpm, ${fmtNum(p.gap)} bpm unter der Belastung`, ref: `Ziel: deutlich tiefer, ${PROTOCOL.recGapBpm} bpm und mehr`, ok: (p.gap ?? 0) >= PROTOCOL.recGapBpm }
  ];
  const why = 'Das 4×4 wirkt über die Zeit nahe am Maximalpuls: Herz und Sauerstoffaufnahme (VO2max) werden nur dort stark gereizt. Läufst du die Belastung locker, ist es ein gewöhnlicher Dauerlauf.';
  const garminTip = laps.some((l) => l.target_hr_low) ? '' : ` Tipp: Trag im Garmin-Workout für die Belastung ${p.lo}–${p.hi} bpm als Zielpuls ein, dann piepst die Uhr, wenn du zu langsam bist.`;

  if (p.flags.length) {
    return { status: 'unsure', title: 'Ergebnis unsicher', headline: 'Die Pulsmessung passt nicht zum Tempo',
      facts: [{ text: p.flags[0] }, ...facts.slice(0, 1)],
      tip: 'Die Uhr eng und zwei Finger breit über dem Handgelenkknochen tragen, oder einen Brustgurt verwenden. Diese Einheit zählt nicht als Ziel erreicht.', why };
  }
  if (p.verdict === 'erreicht') {
    const tooHigh = p.aboveS > PROTOCOL.tooHighS;
    return { status: 'good', title: '4×4 im Ziel', headline: `${fmtDur(p.zoneS)} im Zielbereich – so soll es sein`, facts,
      tip: tooHigh ? `Du warst ${fmtDur(p.aboveS)} über ${p.hi} bpm. Beginne die Intervalle etwas ruhiger, damit du alle vier durchziehen kannst.` : 'Weiter so. Wird es leichter, steigt dein Tempo bei gleichem Puls: Das ist der Fortschritt.', why };
  }
  // zu locker / teilweise: die schwächsten Intervalle mit Tempo heute und bestem bisher
  const weak = p.intervals.filter((i) => (i.tailShare ?? 0) < PROTOCOL.tailShareMin);
  const parts = weak.slice(0, 2).map((i) => {
    const best = i.n != null ? refs?.[i.n]?.best : null;
    return `Intervall ${i.n}: heute ${fmtPace(i.avg_speed)}/km${best && best.speed > (i.avg_speed ?? 0) * T.route.bestFaster ? `, dein schnellstes dort ${fmtPace(best.speed)}/km` : ''}`;
  });
  const tip = `${weak.length === p.intervals.length ? 'In keinem Intervall' : `In ${weak.length} von ${p.intervals.length} Intervallen`} kam der Puls in den letzten ${PROTOCOL_TEXT.tail} nicht über ${p.lo} bpm. ${parts.join('; ')}${parts.length ? '. ' : ''}Lauf die Belastung so schnell, dass du nur noch in Wortfetzen sprechen kannst. Das ist meist 20–40 s/km schneller als heute.${garminTip}`;
  return { status: p.verdict === 'teilweise' ? 'mid' : 'bad', title: p.verdict === 'teilweise' ? 'Fast im Ziel' : 'Zu locker für ein 4×4',
    headline: `Nur ${fmtDur(p.zoneS)} im Zielbereich, Soll mindestens ${PROTOCOL_TEXT.goodTime}`, facts, tip, why };
}

function feedbackZone(z: ZoneTime): Verdict {
  const share = z.share ?? 0;
  const status: Status = share >= T.zone.good ? 'good' : share >= T.zone.mid ? 'mid' : 'bad';
  const mostlyAbove = z.above > z.below;
  return {
    status, title: status === 'good' ? 'Im Zielpuls' : 'Oft ausserhalb des Zielpulses',
    headline: `${pct(share)} der Zeit im Zielpuls ${z.low}–${z.high} bpm`,
    facts: [{ text: `${fmtDur(z.below)} darunter · ${fmtDur(z.above)} darüber`, ref: `Ziel: mindestens ${pct(T.zone.good)} im Bereich`, ok: share >= T.zone.good }],
    tip: status === 'good' ? 'Gut dosiert. Lange, lockere Läufe bauen die Grundlage, auf der die harten Intervalle aufbauen.'
      : mostlyAbove ? 'Meist darüber: langsamer laufen. Bergauf ruhig gehen, der Puls zählt, nicht das Tempo.' : 'Meist darunter: etwas zügiger laufen.',
    why: 'Lange Läufe sollen locker sein. Zu schnell gelaufen, ermüden sie, ohne mehr zu bringen, und fehlen dann bei den harten Einheiten.'
  };
}

function feedbackRoute(run: RunInfo): Verdict | null {
  if (!run.route_id) return null;
  const others = getDb().prepare<[number, number], Pick<ActivityRow, 'duration_s' | 'avg_hr'>>("SELECT duration_s, avg_hr FROM activity WHERE type = 'run' AND route_id = ? AND id != ?").all(run.route_id, run.id);
  if (others.length < T.route.minRuns) return null;
  const dur = median(others.map((o) => o.duration_s)) ?? 0, hr = median(others.map((o) => o.avg_hr)) ?? 0;
  const dd = (run.duration_s ?? 0) - dur, dh = (run.avg_hr ?? hr) - hr;
  return { status: 'info', title: 'Vergleich mit deinen anderen Läufen hier',
    headline: `${Math.abs(dd) < T.route.sameS ? 'Gleich schnell wie üblich' : dd < 0 ? `${fmtDur(-dd)} schneller als üblich` : `${fmtDur(dd)} langsamer als üblich`} bei ${Math.abs(dh) < T.route.sameBpm ? 'gleichem' : dh < 0 ? `${Math.round(-dh)} bpm tieferem` : `${Math.round(dh)} bpm höherem`} Puls`,
    facts: [{ text: `Üblich auf dieser Strecke: ${fmtDur(dur)} bei Ø ${fmtNum(hr)} bpm (Median aus ${others.length} Läufen)` }],
    tip: null, why: 'Schneller bei gleichem oder tieferem Puls heisst: Die Ausdauer wird besser.' };
}

/* ---------- Tabata ---------- */

/** Satz mit Runde und bewerteter Zählung */
type TabataSet = MarkedSet<RepSet & Pick<StrengthSetRow, 'round'>>;
type PriorSet = TabataSet & Pick<StrengthSetRow, 'activity_id'> & { start_time: string | null };
interface ExerciseStats { avg: number; first: number; last: number; n: number }

/** Ø Wiederholungen je Übung, erste und letzte Runde */
function perExercise(sets: TabataSet[]): Record<string, ExerciseStats> {
  const by: Record<string, (TabataSet & { round: number; reps_ok: number })[]> = {};
  for (const s of sets) {
    if (!(s.round != null && s.round > 0) || s.reps_ok == null || s.unreliable) continue;   // unzuverlässig gezählte Übungen nicht vergleichen
    (by[s.exercise] ??= []).push(s as TabataSet & { round: number; reps_ok: number });
  }
  return Object.fromEntries(Object.entries(by).map(([e, v]) => {
    const rounds = v.map((s) => s.round), first = v.filter((s) => s.round === Math.min(...rounds)), last = v.filter((s) => s.round === Math.max(...rounds));
    return [e, { avg: mean(v.map((s) => s.reps_ok))!, first: mean(first.map((s) => s.reps_ok))!, last: mean(last.map((s) => s.reps_ok))!, n: v.length }];
  }));
}

/**
 * prior: Sätze früherer Einheiten (mit activity_id, start_time). Jede Übung wird mit der letzten Einheit verglichen,
 * in der sie vorkam. So klappt der Vergleich auch, wenn sich die Übungsfolge geändert hat.
 */
export function tabataFeedback(sets: TabataSet[], prior: PriorSet[] | null, labels: ExerciseLabels = exerciseLabels()): Verdict {
  const L = (e: string): string => labels[e]?.label ?? e;
  const cur = perExercise(sets);
  const lastAct: Record<string, number> = {};
  for (const s of [...(prior ?? [])].sort((a, b) => (b.start_time ?? '').localeCompare(a.start_time ?? ''))) if (s.round != null && s.round > 0 && s.reps_ok != null) lastAct[s.exercise] ??= s.activity_id;
  const prev: Record<string, ExerciseStats | undefined> = {};
  for (const e of Object.keys(lastAct)) prev[e] = perExercise((prior ?? []).filter((s) => s.activity_id === lastAct[e] && s.exercise === e))[e];
  const why = 'Beim Körpergewicht-Zirkel zeigt sich Fortschritt an mehr sauberen Wiederholungen pro 20-Sekunden-Intervall. Und daran, dass du bis zur letzten Runde durchhältst.';
  // grösster Abfall von der ersten zur letzten Runde
  const drops = Object.entries(cur).filter(([, c]) => c.first >= T.tabata.dropMinReps && c.last != null).map(([e, c]) => ({ e, ...c, drop: 1 - c.last / c.first })).sort((a, b) => b.drop - a.drop);
  const dropTip = drops.length && drops[0].drop > T.tabata.dropTip ? `Bei ${L(drops[0].e)} fällst du von ${fmtNum(drops[0].first)} auf ${fmtNum(drops[0].last)} Wiederholungen ab. Starte dort etwas ruhiger, dafür gleichmässig über alle Runden.` : null;

  const common = Object.keys(cur).filter((e) => (prev[e]?.avg ?? 0) > 0);
  const skipped = [...new Set(sets.filter((s) => s.round != null && s.round > 0 && s.unreliable).map((s) => s.exercise))];
  if (common.length < T.tabata.minCommon) {
    return { status: 'info', title: 'Noch kein Vergleich', headline: 'Die meisten Übungen sind neu. Nächstes Mal gibt es den Vergleich.',
      facts: [], tip: dropTip, why };
  }
  const changes = common.map((e) => ({ e, ratio: cur[e].avg / prev[e]!.avg, d: cur[e].avg - prev[e]!.avg })).sort((a, b) => b.ratio - a.ratio);
  const ratio = mean(changes.map((c) => c.ratio))!;
  const up = changes.filter((c) => c.ratio >= T.tabata.exerciseUp), down = changes.filter((c) => c.ratio <= T.tabata.exerciseDown);
  const status: Status = ratio >= T.tabata.good ? 'good' : ratio > T.tabata.bad ? 'mid' : 'bad';
  const fmtC = (c: { e: string; d: number }): string => `${L(c.e)} ${signed(c.d)}`;
  return {
    status, title: status === 'good' ? 'Mehr als letztes Mal' : status === 'mid' ? 'Im Rahmen wie letztes Mal' : 'Weniger als letztes Mal',
    headline: `Im Schnitt ${signed((ratio - 1) * 100, ' %')} Wiederholungen pro Intervall gegenüber dem letzten Mal`,
    facts: [
      { text: `${up.length} Übungen deutlich besser, ${common.length - up.length - down.length} gleich, ${down.length} deutlich schlechter`, ref: `je Übung ab ±${pct(T.tabata.exerciseUp - 1)}, verglichen mit der letzten Einheit, in der sie vorkam` },
      ...(up.length ? [{ text: `Besser: ${up.slice(0, 3).map(fmtC).join(', ')}`, ok: true }] : []),
      ...(down.length ? [{ text: `Schlechter: ${down.slice(-3).reverse().map(fmtC).join(', ')}`, ok: false }] : []),
      ...(skipped.length ? [{ text: `Nicht verglichen, weil die Uhr sie unzuverlässig zählt: ${skipped.map(L).join(', ')}` }] : []),
      { text: `Eine einzelne Einheit sagt wenig: ±${pct(T.tabata.good - 1)} sind normale Schwankung (Tagesform, Zählung der Uhr). Aussagekräftig ist der Verlauf über 4–6 Einheiten.` }
    ],
    tip: dropTip ?? (status === 'bad' ? 'Ein schwächerer Tag ist normal. Zählt die Uhr richtig? Erst wenn es mehrere Einheiten so bleibt, lohnt ein Blick auf Schlaf und Erholung.' : 'Weiter so. Steigt eine Übung über mehrere Einheiten nicht mehr, ist es Zeit für eine schwerere Variante.'),
    why
  };
}

/* ---------- Startseite: Bin ich auf Kurs? ---------- */

export function overview(): Card[] {
  const db = getDb();
  return [cardIntensity(db), cardRegularity(db), cardEndurance(db), cardStrength(db)].filter((c): c is Card => !!c);
}

function cardIntensity(db: DB): Card | null {
  const skip = skipDay(allPauses());
  const all = db.prepare<[], Pick<ActivityRow, 'id' | 'route_id' | 'start_time' | 'local_date' | 'workout'>>("SELECT id, route_id, start_time, local_date, workout FROM activity WHERE type = 'run' ORDER BY start_time DESC LIMIT 60").all()
    .filter((a) => /norweg/i.test(a.workout ?? ''));
  const skipped = all.slice(0, T.intensity.runs).filter((a) => skip(a.local_date)).length;
  const runs = all.filter((a) => !skip(a.local_date)).slice(0, T.intensity.runs);
  if (!runs.length) return null;
  const hm = hrMax(), refs = routeRefs(runs[0].route_id);
  const checks = runs.map((r) => check4x4(r.id, undefined, hm, refs)).filter((c): c is Check4x4 => !!c);
  const clean = checks.filter((c) => !c.flags.length);
  const good = clean.filter((c) => c.verdict === 'erreicht').length, part = clean.filter((c) => c.verdict === 'teilweise').length;
  const workPct = mean(clean.map((c) => c.workPct).filter((v): v is number => !!v));
  const status: Status = !clean.length ? 'unsure' : good >= clean.length * T.intensity.good ? 'good' : good + part >= clean.length * T.intensity.mid ? 'mid' : 'bad';
  return {
    key: 'intensity', status, title: 'Intensität 4×4', href: `/laeufe?route=${runs[0].route_id}`,
    headline: `${good} von ${clean.length} Einheiten im Ziel`,
    facts: [
      { text: `Belastungspuls Ø ${pct(workPct ?? 0)} der HFmax`, ref: `Ziel ${PROTOCOL_TEXT.workRange}`, ok: (workPct ?? 0) >= PROTOCOL.workLow },
      ...(checks.length > clean.length ? [{ text: `${checks.length - clean.length} Einheit(en) mit unsicherer Pulsmessung nicht gezählt` }] : []),
      ...(skipped ? [{ text: `${skipped} Einheit(en) während oder kurz nach einer Pause nicht gezählt` }] : [])
    ],
    tip: status === 'good' ? null : `Belastung schneller laufen: In den letzten ${PROTOCOL_TEXT.tail} jedes Intervalls sollte der Puls über ${checks[0]?.lo ?? '–'} bpm liegen.`,
    why: `Letzte ${T.intensity.runs} Läufe mit dem Norwegischen Protokoll. Ziel: mindestens ${PROTOCOL.goodS / 60} min pro Einheit über ${pct(PROTOCOL.workLow)} HFmax.`
  };
}

function cardRegularity(db: DB): Card {
  // die letzten 4 vollständigen Wochen
  const thisWeek = weekOf(iso(new Date()));
  const from = new Date(thisWeek + 'T12:00:00Z'); from.setUTCDate(from.getUTCDate() - 28);
  const acts = db.prepare<[string, string], Pick<ActivityRow, 'type' | 'workout' | 'local_date'>>('SELECT type, workout, local_date FROM activity WHERE local_date >= ? AND local_date < ?').all(iso(from), thisWeek);
  // Wochen mit Pause: ab 4 Pausentagen zählt die Woche nicht, sonst wird das Ziel anteilig gekürzt
  const pauses = allPauses();
  const weeks = [0, 1, 2, 3].map((i) => {
    const a = new Date(from); a.setUTCDate(a.getUTCDate() + 7 * i);
    const b = new Date(a); b.setUTCDate(b.getUTCDate() + 6);
    return { from: iso(a), to: iso(b), pd: pauseDaysIn(pauses, iso(a), iso(b)) };
  }).filter((w) => w.pd < T.regularity.pauseWeekDays);
  if (!weeks.length) return { key: 'regularity', status: 'info', title: 'Regelmässigkeit', href: '/', headline: 'Die letzten 4 Wochen waren überwiegend Pause',
    facts: [], tip: null, why: `Wochen mit ${T.regularity.pauseWeekDays} oder mehr Pausentagen (krank, verletzt, Ferien) zählen nicht.` };
  const rows = WEEKLY.map((w) => {
    const n = weeks.reduce((s, wk) => s + acts.filter((a) => a.local_date >= wk.from && a.local_date <= wk.to && w.match(a)).length, 0);
    const tgt = weeks.reduce((s, wk) => s + w.target * (7 - wk.pd) / 7, 0);
    const avg = n / weeks.length;
    return { ...w, avg, share: tgt ? n / tgt : 1 };
  });
  const pausedWeeks = 4 - weeks.length;
  const met = rows.filter((r) => r.share >= T.regularity.met).length;
  const status: Status = met === rows.length ? 'good' : rows.some((r) => r.share < T.regularity.bad) ? 'bad' : 'mid';
  return {
    key: 'regularity', status, title: 'Regelmässigkeit', href: '/',
    headline: `${met} von ${rows.length} Wochenzielen erfüllt`,
    facts: rows.map((r) => ({ text: `${r.label}: Ø ${fmtNum(r.avg, 1)} pro Woche`, ref: `Ziel ${r.target}`, ok: r.share >= T.regularity.met })),
    tip: status === 'good' ? null : `Am meisten fehlt: ${rows.sort((a, b) => a.share - b.share)[0].label}.`,
    why: `Schnitt der letzten 4 vollständigen Wochen${pausedWeeks ? `, ohne ${pausedWeeks} Pausenwoche(n)` : ''}. Tage mit eingetragener Pause verkürzen das Ziel anteilig. Fortschritt kommt von regelmässigem Training, nicht von einzelnen harten Einheiten.`
  };
}

function cardEndurance(db: DB): Card | null {
  // feste Strecke des 4×4: gleiches Gelände, darum direkt vergleichbar. Einheiten mit unsicherer Messung weglassen.
  const route = db.prepare<[], { route_id: number; n: number }>("SELECT route_id, COUNT(*) n FROM activity WHERE type = 'run' AND workout LIKE '%orweg%' AND route_id IS NOT NULL GROUP BY route_id ORDER BY n DESC").get()?.route_id;
  if (!route) return null;
  const hm = hrMax(), refs = routeRefs(route);
  const skip = skipDay(allPauses());
  const runs = db.prepare<[number, string], { id: number; local_date: string; avg_speed: number; avg_hr: number }>("SELECT id, local_date, avg_speed, avg_hr FROM activity WHERE type = 'run' AND route_id = ? AND local_date >= ? AND avg_hr > 0 AND avg_speed > 0").all(route, daysAgo(56))
    .filter((r) => !skip(r.local_date))
    .filter((r) => !(check4x4(r.id, undefined, hm, refs)?.flags.length));
  const a = runs.filter((r) => r.local_date < daysAgo(28)), b = runs.filter((r) => r.local_date >= daysAgo(28));
  if (a.length < T.endurance.minRuns || b.length < T.endurance.minRuns) return { key: 'endurance', status: 'unsure', title: 'Ausdauer', href: `/laeufe?route=${route}`, headline: 'Zu wenige Läufe für einen Vergleich', facts: [], tip: null, why: '' };
  const sp0 = median(a.map((r) => r.avg_speed))!, sp1 = median(b.map((r) => r.avg_speed))!;
  const hr0 = median(a.map((r) => r.avg_hr))!, hr1 = median(b.map((r) => r.avg_hr))!;
  const eff = (sp1 / hr1) / (sp0 / hr0) - 1;
  const status: Status = eff >= T.endurance.change ? 'good' : eff <= -T.endurance.change ? 'bad' : 'mid';
  const dPace = 1000 / sp1 - 1000 / sp0, dHr = hr1 - hr0;
  return {
    key: 'endurance', status, title: 'Ausdauer', href: `/laeufe?route=${route}`,
    headline: status === 'good' ? 'Wird besser' : status === 'bad' ? 'Etwas schwächer' : 'Unverändert',
    facts: [
      { text: `Tempo ${Math.abs(dPace) < 3 ? 'gleich' : dPace < 0 ? `${Math.round(-dPace)} s/km schneller` : `${Math.round(dPace)} s/km langsamer`}, Puls ${Math.abs(dHr) < 1.5 ? 'gleich' : signed(dHr, ' bpm')}`, ref: 'letzte 4 Wochen gegen die 4 davor' },
      { text: `Tempo pro Herzschlag ${signed(eff * 100, ' %')}`, ref: `ab +${pct(T.endurance.change)} spürbar besser`, ok: eff >= T.endurance.change }
    ],
    tip: status === 'good' ? null : 'Ausdauer wächst vor allem, wenn die harten Intervalle wirklich hart und die lockeren Läufe wirklich locker sind.',
    why: 'Gemessen auf der Strecke des 4×4: Läufst du bei gleichem Puls schneller, ist das Herz-Kreislauf-System leistungsfähiger geworden.'
  };
}

function cardStrength(db: DB): Card {
  const limits = repLimits(), labels = exerciseLabels();
  const sets = markReps(db.prepare<[string], RepSet & { local_date: string }>(`SELECT s.exercise, s.reps, s.duration_s, a.local_date FROM strength_set s JOIN activity a ON a.id = s.activity_id
    WHERE a.type = 'tabata' AND s.round > 0 AND a.local_date >= ?`).all(daysAgo(56)), limits)
    .filter((s): s is typeof s & { reps_ok: number } => s.reps_ok != null && !s.unreliable);
  const skip = skipDay(allPauses());
  for (let i = sets.length - 1; i >= 0; i--) if (skip(sets[i].local_date)) sets.splice(i, 1);   // Einheiten während/kurz nach einer Pause nicht vergleichen
  const split = daysAgo(28), by: Record<string, { a: number[]; b: number[] }> = {};
  for (const s of sets) { const e = (by[s.exercise] ??= { a: [], b: [] }); (s.local_date < split ? e.a : e.b).push(s.reps_ok); }
  const rows = Object.entries(by).filter(([, v]) => v.a.length >= T.strength.minSets && v.b.length >= T.strength.minSets)
    .map(([e, v]) => ({ e, label: labels[e]?.label ?? e, a: mean(v.a)!, b: mean(v.b)! })).map((r) => ({ ...r, ratio: r.b / r.a })).sort((x, y) => y.ratio - x.ratio);
  if (rows.length < T.strength.minExercises) return { key: 'strength', status: 'unsure', title: 'Kraft', href: '/tabata', headline: 'Zu wenige Einheiten für einen Vergleich', facts: [], tip: null, why: '' };
  const up = rows.filter((r) => r.ratio >= T.strength.up), down = rows.filter((r) => r.ratio <= T.strength.down);
  const status: Status = up.length > down.length && up.length >= rows.length / 3 ? 'good' : down.length > up.length ? 'bad' : 'mid';
  const f = (r: (typeof rows)[number]): string => `${r.label} ${fmtNum(r.a, 1)} → ${fmtNum(r.b, 1)}`;
  return {
    key: 'strength', status, title: 'Kraft', href: '/tabata',
    headline: `${up.length} Übungen besser, ${rows.length - up.length - down.length} gleich, ${down.length} schlechter`,
    facts: [
      ...(up.length ? [{ text: `Besser: ${up.slice(0, 2).map(f).join(', ')}`, ok: true }] : []),
      ...(down.length ? [{ text: `Schlechter: ${down.slice(-2).reverse().map(f).join(', ')}`, ok: false }] : []),
      { text: 'Ø Wiederholungen pro Intervall', ref: 'letzte 4 Wochen gegen die 4 davor' }
    ],
    tip: status === 'bad' ? 'Mehrere Übungen fallen ab. Prüf Schlaf und Erholung, oder ob die Uhr noch richtig zählt.' : null,
    why: 'Fortschritt im Körpergewicht-Zirkel heisst: mehr saubere Wiederholungen pro 20 Sekunden.'
  };
}

/* ---------- Wochenrückblick ---------- */

export interface ReviewSession {
  id: number;
  type: ActivityRow['type'];
  local_date: string;
  /** Art der Einheit gemäss Wochenzielen (WEEKLY[].key), null wenn keine passt */
  kind: string | null;
  label: string;
  status: Status;
  title: string;
  headline: string;
  afterPause: boolean;
}

export interface WeekCount {
  label: string;
  n: number;
  target: number;
}

export interface WeekReview {
  range: string;
  summary: string;
  sessions: ReviewSession[];
  lastCount: WeekCount[];
  nowCount: WeekCount[];
  focus: string;
}

/** Rückblick auf die letzte vollständige Woche, Stand der laufenden Woche und ein Fokus für die nächsten Tage */
export function weekReview(): WeekReview | null {
  const db = getDb();
  const thisWeek = weekOf(iso(new Date()));
  const start = new Date(thisWeek + 'T12:00:00Z'); start.setUTCDate(start.getUTCDate() - 7);
  const end = new Date(start); end.setUTCDate(end.getUTCDate() + 6);
  type Act = Pick<ActivityRow, 'id' | 'type' | 'workout' | 'route_id' | 'start_time' | 'local_date' | 'duration_s' | 'distance_m'>;
  const acts = db.prepare<[string], Act>('SELECT id, type, workout, route_id, start_time, local_date, duration_s, distance_m FROM activity WHERE local_date >= ? ORDER BY start_time').all(iso(start));
  const last = acts.filter((a) => a.local_date < thisWeek), now = acts.filter((a) => a.local_date >= thisWeek);
  const pauses = allPauses();
  if (!last.length && !now.length && !pauseDaysIn(pauses, iso(start), iso(new Date()))) return null;

  const hm = hrMax(), refsCache = new Map<number | null, RouteRefs | null>(), limits = repLimits(), labels = exerciseLabels();
  const refsOf = (id: number | null): RouteRefs | null => { if (!refsCache.has(id)) refsCache.set(id, routeRefs(id)); return refsCache.get(id) ?? null; };
  const sessions: ReviewSession[] = last.map((a) => {
    let v: Verdict | null = null;
    if (a.type === 'run') {
      const laps = lapsOf(a.id), p = check4x4(a.id, laps, hm, refsOf(a.route_id));
      v = runFeedback(a, laps, p, refsOf(a.route_id));
    } else {
      const sets = markReps(db.prepare<[number], StrengthSetRow>('SELECT * FROM strength_set WHERE activity_id = ?').all(a.id), limits);
      const prior = markReps(db.prepare<[string], StrengthSetRow>(`SELECT s.*, x.start_time FROM strength_set s JOIN activity x ON x.id = s.activity_id
        WHERE x.id IN (SELECT id FROM activity WHERE type = 'tabata' AND start_time < ? ORDER BY start_time DESC LIMIT 15)`).all(a.start_time), limits);
      v = tabataFeedback(sets, prior, labels);
    }
    const kind = WEEKLY.find((w) => w.match(a));
    const after = afterPause(pauses, a.local_date);
    return { id: a.id, type: a.type, local_date: a.local_date, kind: kind?.key ?? null, label: kind?.one ?? (a.type === 'run' ? 'Lauf' : 'Kraft'),
      status: v?.status ?? 'info', title: v?.title ?? '', headline: (v?.headline ?? '') + (after ? ` · kurz nach Pause (${PAUSE_KINDS[after.kind].plural})` : ''), afterPause: !!after };
  });
  // Ziele um Pausentage kürzen (anteilig, gerundet)
  const todayIso = iso(new Date());
  const pdLast = pauseDaysIn(pauses, iso(start), iso(end)), pdNow = pauseDaysIn(pauses, thisWeek, todayIso);
  const count = (list: Act[], pd: number): WeekCount[] => WEEKLY.map((w) => ({ label: w.label, n: list.filter(w.match).length, target: Math.round(w.target * (7 - pd) / 7) }));
  const lastCount = count(last, pdLast), nowCount = count(now, pdNow);

  // Fokus: das dringendste Thema zuerst
  const n4 = sessions.filter((s) => s.kind === 'n4x4');
  const n4bad = n4.filter((s) => s.status === 'bad' || s.status === 'mid').length;
  const missing = lastCount.filter((c) => c.target > 0 && c.n < c.target).sort((a, b) => a.n / a.target - b.n / b.target);
  const pauseToday = pauseOn(pauses, todayIso), recovering = afterPause(pauses, todayIso);
  const lo = hm ? Math.round(hm.value * PROTOCOL.workLow) : null;
  let focus: string;
  if (pauseToday) focus = pauseToday.kind === 'ferien' ? 'Ferien. Die Wochenziele ruhen für diese Tage.' : `Erhol dich gut. Die Wochenziele ruhen, solange die Pause (${PAUSE_KINDS[pauseToday.kind].plural}) eingetragen ist.`;
  else if (recovering) focus = 'Nach der Pause behutsam einsteigen: zuerst lockere Läufe und leichtere Krafteinheiten, die harten 4×4 erst, wenn du dich wieder ganz fit fühlst. Diese Tage zählen nicht in die Vergleiche.';
  else if (n4.length && n4bad >= Math.ceil(n4.length / 2)) focus = `Belastung im 4×4 schneller laufen: In den letzten ${PROTOCOL_TEXT.tail} jedes Intervalls soll der Puls über ${lo} bpm liegen.`;
  else if (missing.length) focus = `${missing[0].label} einplanen: letzte Woche ${missing[0].n} statt ${missing[0].target}.`;
  else if (sessions.some((s) => s.status === 'unsure')) focus = 'Pulsmessung prüfen: Die Uhr eng tragen oder einen Brustgurt verwenden.';
  else focus = 'So weitermachen. Die Woche war gut.';

  const good = sessions.filter((s) => s.status === 'good').length;
  const fmtD = (d: string): string => new Date(d + 'T12:00:00Z').toLocaleDateString('de-CH', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  return {
    range: `${fmtD(iso(start))} – ${fmtD(iso(end))}`,
    summary: (sessions.length ? `${sessions.length} Einheiten, davon ${good} mit grüner Ampel.` : 'Keine Einheiten in dieser Woche.') + (pdLast ? ` ${pdLast} ${pdLast === 1 ? 'Pausentag' : 'Pausentage'}, Ziele entsprechend gekürzt.` : ''),
    sessions, lastCount, nowCount, focus
  };
}

/* ---------- Zeitziele ---------- */

/** Route des langen Laufs: die Route mit den meisten passenden Läufen */
export function longRouteId(db: DB = getDb()): number | null {
  const rows = db.prepare<[], { route_id: number; workout: string | null }>("SELECT route_id, workout FROM activity WHERE type = 'run' AND route_id IS NOT NULL").all().filter(GOALS.longRoute.match);
  const n: Record<number, number> = {};
  for (const r of rows) n[r.route_id] = (n[r.route_id] ?? 0) + 1;
  return Number(Object.entries(n).sort((a, b) => b[1] - a[1])[0]?.[0]) || null;
}

/** Schnellste zusammenhängende Strecke von `dist` Metern innerhalb eines Laufs (aus den GPS-Punkten) */
function bestWindow(db: DB, activityId: number, dist: number): number | null {
  const p = db.prepare<[number], { t: number; dist_m: number }>('SELECT t, dist_m FROM run_point WHERE activity_id = ? AND dist_m IS NOT NULL ORDER BY t').all(activityId);
  let best: number | null = null, j = 0;
  for (let i = 0; i < p.length; i++) {
    while (j < p.length && p[j].dist_m - p[i].dist_m < dist) j++;
    if (j >= p.length) break;
    const t = p[j].t - p[i].t;
    if (best == null || t < best) best = t;
  }
  return best;
}

export function goals(): Card[] {
  const db = getDb(), out: Card[] = [];
  const fmtD = (iso: string): string => new Date(iso).toLocaleDateString('de-CH', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/Zurich' });

  // 1) lange Runde unter 1 Stunde
  const route = longRouteId(db);
  if (route) {
    const g = GOALS.longRoute;
    type Run = { id: number; start_time: string; duration_s: number; distance_m: number | null; avg_hr: number | null };
    const runs = db.prepare<[number], Run>("SELECT id, start_time, duration_s, distance_m, avg_hr FROM activity WHERE type = 'run' AND route_id = ? ORDER BY start_time").all(route);
    const best = runs.reduce<Run | null>((a, b) => (!a || b.duration_s < a.duration_s ? b : a), null)!;
    const t = trend(runs.map((r) => r.duration_s), 4);
    const dist = median(runs.map((r) => r.distance_m)) ?? 0;
    const gap = best.duration_s - g.targetS, reached = gap <= 0;
    out.push({
      key: 'goal-long', status: reached ? 'good' : gap < 180 ? 'mid' : 'info', tag: reached ? 'Erreicht' : gap < 180 ? 'Nah dran' : 'Unterwegs', title: `Ziel: ${g.label}`, href: `/laeufe?route=${route}`,
      headline: reached ? `Geschafft: ${fmtDur(best.duration_s)} am ${fmtD(best.start_time)}` : `Noch ${fmtDur(gap)} bis zum Ziel`,
      progress: Math.min(1, g.targetS / best.duration_s),
      facts: [
        { text: `Bestzeit ${fmtDur(best.duration_s)} am ${fmtD(best.start_time)}`, ref: `Ziel ${fmtDur(g.targetS)}` },
        { text: `Nötiges Tempo ${fmtPace(dist / g.targetS)}/km, bei der Bestzeit ${fmtPace(dist / best.duration_s)}/km` },
        ...(t ? [{ text: `Letzte 4 Läufe Ø ${fmtDur(t.last)}, die 4 davor ${fmtDur(t.prev)}`, ok: t.delta < 0 }] : [])
      ],
      tip: reached ? 'Neues Ziel setzen, oder die Zeit bei tieferem Puls halten.' : 'Lauf die Runde weiter locker im Zielpuls. Wird die Ausdauer besser, fällt die Zeit von allein. Etwa alle 4–6 Wochen darfst du sie als Testlauf zügig laufen, das zeigt, wo du stehst.',
      why: 'Die lange Runde ist hügelig (rund 260 m Aufstieg). Sinkt die Zeit bei gleichem Puls, ist die Ausdauer besser geworden. Genau das bringen die harten 4×4-Intervalle zusammen mit den lockeren langen Läufen.'
    });
  }

  // 2) 10 km in 1 Stunde
  const g = GOALS.tenK;
  const long = db.prepare<[number], { id: number; start_time: string }>("SELECT id, start_time FROM activity WHERE type = 'run' AND distance_m >= ? ORDER BY start_time").all(g.distanceM);
  const tries = long.map((a) => ({ ...a, s: bestWindow(db, a.id, g.distanceM) })).filter((a): a is typeof a & { s: number } => !!a.s);
  const best10 = tries.reduce<(typeof tries)[number] | null>((a, b) => (!a || b.s < a.s ? b : a), null);
  // sonst hochrechnen aus dem schnellsten Lauf über 7 km (Riegel-Formel: T2 = T1 · (D2/D1)^1,06)
  type Ref = { start_time: string; duration_s: number; distance_m: number; ascent_m: number | null };
  const ref = db.prepare<[], Ref>("SELECT start_time, duration_s, distance_m, ascent_m FROM activity WHERE type = 'run' AND distance_m >= 7000 AND duration_s > 0").all()
    .map((a) => ({ ...a, est: a.duration_s * Math.pow(g.distanceM / a.distance_m, 1.06) })).sort((a, b) => a.est - b.est)[0] as (Ref & { est: number }) | undefined;
  const cur = best10?.s ?? ref?.est;
  if (cur) {
    const gap = cur - g.targetS, reached = !!best10 && gap <= 0;
    out.push({
      key: 'goal-10k', status: reached ? 'good' : 'info', tag: reached ? 'Erreicht' : 'Unterwegs', title: `Ziel: ${g.label}`, href: null,
      headline: best10 ? (reached ? `Geschafft: ${fmtDur(best10.s)}` : `Beste 10 km: ${fmtDur(best10.s)}, noch ${fmtDur(gap)}`) : `Hochgerechnet etwa ${fmtDur(Math.round(cur / 60) * 60)}, noch rund ${Math.round(gap / 60)} min`,
      progress: Math.min(1, g.targetS / cur),
      facts: [
        { text: `Zieltempo ${fmtPace(g.distanceM / g.targetS)}/km`, ref: best10 ? `deine besten 10 km: ${fmtPace(g.distanceM / best10.s)}/km` : `hochgerechnet: ${fmtPace(g.distanceM / cur)}/km` },
        best10 ? { text: `Gemessen im Lauf vom ${fmtD(best10.start_time)} (schnellste 10 km am Stück)` }
          : { text: `Noch kein Lauf über 10 km. Hochgerechnet aus ${fmtNum(ref!.distance_m / 1000, 1)} km in ${fmtDur(ref!.duration_s)} am ${fmtD(ref!.start_time)}, mit ${fmtNum(ref!.ascent_m)} m Aufstieg` }
      ],
      tip: reached ? null : 'Das ist ein Ziel für mehrere Monate. Am meisten bringen die 4×4-Intervalle, wenn du sie wirklich hart läufst. Probier die 10 km zuerst auf einer flachen Strecke. Die Hochrechnung stammt von deiner hügeligen Runde, flach bist du deutlich schneller.',
      why: 'Die Hochrechnung nutzt die Riegel-Formel. Sie schätzt die Zeit für eine längere Strecke aus einer kürzeren und rechnet ein, dass man auf längeren Strecken etwas langsamer wird. Höhenmeter berücksichtigt sie nicht, auf deiner hügeligen Runde ist sie darum zu pessimistisch. Sobald du 10 km am Stück läufst, misst die App die echte Zeit.'
    });
  }
  return out;
}
