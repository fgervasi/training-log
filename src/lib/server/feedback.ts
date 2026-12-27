// Kurzes Feedback pro Einheit und die Karten der Startseite «Bin ich auf Kurs?».
// Jede Bewertung: status (good | mid | bad | unsure | info), eine Kernaussage, ein paar Fakten mit Einordnung,
// ein Tipp für das nächste Mal und eine kurze Erklärung, warum das wichtig ist.
import type { ActivityRow, ExerciseLabels, Fact, Lap, Status, Verdict } from '$lib/types';
import { getDb, type DB } from './db';
import { lapsOf, zoneTime, type ZoneTime } from './laps';
import { check4x4, hrMax, intervalRuns, routeRefs, PROTOCOL, PROTOCOL_TEXT, workEffort, type Check4x4, type RouteRefs } from './protocol';
import { exerciseLabels, weekOf } from './queries';
import { STRENGTH, checkSession, countedSessions, exerciseTrends, perExercise, strengthSessions, verdictOfRatio, type ExerciseTrend, type StrengthSession } from './strength';
import { fmtDur, fmtPace, fmtNum } from '$lib/format';
import { WEEKLY } from './targets';
import { trend } from '$lib/trend';
import type { WorkEffort } from '$lib/protocol-rules';
import { allPauses, pauseOn, afterPause, pauseDaysIn, skipDay } from './pauses';
import { intervalRouteId, routePage } from './main-routes';
import { PAUSE_KINDS } from '$lib/pause-kinds';

type Num = number | null | undefined;
const mean = (v: number[]): number | null => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null);
const median = (v: Num[]): number | null => { const a = v.filter((x): x is number => x != null).sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] : null; };
const iso = (d: Date): string => d.toISOString().slice(0, 10);
const daysAgo = (n: number): string => { const d = new Date(); d.setUTCDate(d.getUTCDate() - n); return iso(d); };
const pct = (v: number): string => `${Math.round(v * 100)} %`;
const signed = (v: number, unit = ''): string => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(Math.round(v))}${unit}`;

/**
 * Schwellen der Ampeln. Die Sollwerte des 4×4 stehen in PROTOCOL (protocol.ts), die der Kraft in STRENGTH (strength.ts), die Wochenziele in targets.ts.
 * Erklärungen dazu im README unter «Bewertungsregeln».
 */
export const THRESHOLDS = {
  // Lockerer/langer Lauf: Anteil der Zeit im Zielpuls
  zone: { good: 0.7, mid: 0.4, minS: 300 },
  // Vergleich mit den anderen Läufen derselben Strecke: darunter gilt es als «gleich».
  // bestFaster: das schnellste Intervall dort nur nennen, wenn es mindestens 2 % schneller war als heute
  route: { sameS: 15, sameBpm: 2, minRuns: 3, bestFaster: 1.02 },
  // Karte Intensität: Anteil der Einheiten im Ziel (gut) bzw. mindestens teilweise (mittel)
  intensity: { good: 0.6, mid: 0.3, runs: 10 },
  // Karte Regelmässigkeit: Anteil am Wochenziel; ab so vielen Pausentagen zählt eine Woche nicht
  regularity: { met: 0.9, bad: 0.5, pauseWeekDays: 4 },
  // Karte Ausdauer: Tempo pro Herzschlag in den Belastungen, letzte 12 4×4 gegen die 12 davor.
  // Einzelne Einheiten schwanken um 4 %; über 12 Einheiten ist ab 3 % mehr als Zufall zu erwarten.
  endurance: { change: 0.03, runs: 12, minRuns: 6 },
  // Bereich «Laufen». 4×4: Tempo in den Belastungen, gleich viele Läufe wie bei der Ausdauer; ab 3 % klar, ab 1 % zeichnet es sich ab.
  // Langer Lauf: Zeit auf der Runde, letzte 4 gegen die 4 davor; ab 60 s klar, ab 20 s zeichnet es sich ab. Annahmen.
  running: { paceUp: 0.03, paceHint: 0.01, sameBpm: 1.5, longRuns: 4, longMinRuns: 3, longS: 60, longHintS: 20 }
};
const T = THRESHOLDS, S = STRENGTH;

/** Lauf mit den Feldern, die das Feedback braucht */
type RunInfo = Pick<ActivityRow, 'id' | 'route_id'> & Partial<Pick<ActivityRow, 'duration_s' | 'avg_hr'>>;

/** Karte der Startseite: Bewertung mit Schlüssel und Link */
export interface Card extends Verdict {
  key: string;
  href: string | null;
}

/* ---------- Lauf ---------- */

export function runFeedback(run: RunInfo, laps: Lap[] = lapsOf(run.id), protocol: Check4x4 | null = null, refs: RouteRefs | null = null): Verdict | null {
  if (protocol) return feedback4x4(run, protocol, laps, refs);
  const zone = zoneTime(run.id, laps);
  if (zone && zone.total > T.zone.minS) return feedbackZone(zone);
  return feedbackRoute(run);
}

/** Tempo und Puls der Belastungen gegen den aktuellen Stand: Median der 4×4 davor auf derselben Strecke (gleiches Gelände) */
function vsUsual(run: RunInfo, laps: Lap[]): (Fact & { headline: string }) | null {
  const now = workEffort(laps.filter((l) => l.work));
  if (!now || !run.route_id) return null;
  const before = getDb().prepare<[number, number], { id: number }>("SELECT id FROM activity WHERE type = 'run' AND route_id = ? AND start_time < (SELECT start_time FROM activity WHERE id = ?) ORDER BY start_time DESC LIMIT 40").all(run.route_id, run.id)
    .map((r) => workEffort(lapsOf(r.id).filter((l) => l.work))).filter((e): e is WorkEffort => !!e).slice(0, T.endurance.runs);
  if (before.length < T.route.minRuns) return null;
  const dPace = 1000 / now.speed - 1000 / median(before.map((e) => e.speed))!, dHr = now.hr - median(before.map((e) => e.hr))!;
  const pace = Math.abs(dPace) < 5 ? null : `${Math.round(Math.abs(dPace))} s/km ${dPace < 0 ? 'schneller' : 'langsamer'} als üblich`;
  const pulse = Math.abs(dHr) < T.route.sameBpm ? null : `${Math.round(Math.abs(dHr))} bpm ${dHr < 0 ? 'tiefer' : 'höher'}`;
  return { headline: !pace && !pulse ? 'Tempo und Puls wie üblich' : `${pace ?? 'Tempo wie üblich'}, Puls ${pulse ?? 'wie üblich'}`,
    text: `Tempo in der Belastung ${fmtPace(now.speed)}/km, ${pace ?? 'wie üblich'}, Puls ${pulse ?? 'wie üblich'}`, ref: `gegen die ${before.length} 4×4 davor auf dieser Strecke` };
}

function feedback4x4(run: RunInfo, p: Check4x4, laps: Lap[], refs: RouteRefs | null): Verdict {
  const goal = p.hrMaxOwn ? 'Ziel' : 'Richtwert', usual = vsUsual(run, laps);
  const facts: Fact[] = [
    { text: `Belastungspuls Ø ${fmtNum(p.workHr)} bpm = ${pct(p.workPct ?? 0)} der HFmax`, ref: `${goal} ${PROTOCOL_TEXT.workRange}${p.hrMaxOwn ? '' : ', HFmax geschätzt'}`, ok: p.hrMaxOwn ? (p.workPct ?? 0) >= PROTOCOL.workLow : undefined },
    ...(usual ? [usual] : []),
    { text: `${fmtDur(p.zoneS)} über ${p.lo} bpm`, ref: `${goal} mindestens ${PROTOCOL_TEXT.goodTime}`, ok: p.hrMaxOwn || p.zoneS >= PROTOCOL.goodS ? p.zoneS >= PROTOCOL.goodS : undefined },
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
    return { status: 'good', title: p.hrMaxOwn ? '4×4 im Ziel' : 'Im Richtbereich', headline: `${fmtDur(p.zoneS)} im Zielbereich – so soll es sein`, facts,
      tip: tooHigh ? `Du warst ${fmtDur(p.aboveS)} über ${p.hi} bpm. Beginne die Intervalle etwas ruhiger, damit du alle vier durchziehen kannst.` : 'Weiter so. Wird es leichter, steigt dein Tempo bei gleichem Puls: Das ist der Fortschritt.', why };
  }
  // zu locker / teilweise: die schwächsten Intervalle mit Tempo heute und bestem bisher
  const weak = p.intervals.filter((i) => (i.tailShare ?? 0) < PROTOCOL.tailShareMin);
  const parts = weak.slice(0, 2).map((i) => {
    const best = i.n != null ? refs?.[i.n]?.best : null;
    return `Intervall ${i.n}: heute ${fmtPace(i.avg_speed)}/km${best && best.speed > (i.avg_speed ?? 0) * T.route.bestFaster ? `, dein schnellstes dort ${fmtPace(best.speed)}/km` : ''}`;
  });
  const tip = `${weak.length === p.intervals.length ? 'In keinem Intervall' : `In ${weak.length} von ${p.intervals.length} Intervallen`} kam der Puls in den letzten ${PROTOCOL_TEXT.tail} ${weak.length === p.intervals.length ? '' : 'nicht '}über ${p.lo} bpm. ${parts.join('; ')}${parts.length ? '. ' : ''}Lauf die Belastung so schnell, dass du nur noch in Wortfetzen sprechen kannst. Das ist meist 20–40 s/km schneller als heute.${garminTip}`;
  // Geschätzte HFmax: kein hartes Urteil, nur ein Hinweis auf den Richtwert
  if (!p.hrMaxOwn) return { status: 'mid', tag: 'Richtwert', title: p.verdict === 'teilweise' ? 'Nahe am Richtwert' : 'Unter dem Richtwert',
    headline: usual?.headline ?? `${fmtDur(p.zoneS)} über etwa ${p.lo} bpm, Richtwert ${PROTOCOL_TEXT.goodTime}`, facts,
    tip: `Lauf die Belastungen so schnell, dass du nur noch in Wortfetzen sprechen kannst.${parts.length ? ` ${parts.join('; ')}.` : ''}`,
    why: `${why} Deine HFmax ist aus dem höchsten Laufpuls geschätzt und am Handgelenk gemessen. Darum ist der Zielbereich nur ein Richtwert, bis ein Wert aus einem Test oder vom Brustgurt eingetragen ist.` };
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

/* ---------- Kraft ---------- */

/** «7,3 → 8,1 Wdh.», mit Gewicht «8 → 7 Wdh., 45 → 50 kg» */
export function trendText(r: ExerciseTrend): string {
  const kg = r.kgLast == null ? '' : r.kgPrev === r.kgLast ? `, ${fmtNum(r.kgLast, r.kgLast % 1 ? 1 : 0)} kg` : `, ${fmtNum(r.kgPrev, (r.kgPrev ?? 0) % 1 ? 1 : 0)} → ${fmtNum(r.kgLast, r.kgLast % 1 ? 1 : 0)} kg`;
  return `${fmtNum(r.prev, 1)} → ${fmtNum(r.last, 1)} Wdh.${kg}`;
}

/**
 * Zuerst: Ist das Training richtig umgesetzt (vollständig, Puls steigt)? Danach die Tendenz über mehrere Einheiten.
 * Der Puls vom Handgelenk ist beim Stützen ungenau und führt darum nie zu einer roten Ampel.
 */
export function strengthFeedback(s: StrengthSession, all: StrengthSession[], labels: ExerciseLabels = exerciseLabels()): Verdict | null {
  const c = checkSession(s, all);
  if (!c) return null;
  const L = (e: string): string => labels[e]?.label ?? e;
  const cur = perExercise(s);
  const drop = [...cur].filter(([, x]) => x.first >= S.dropMinReps).map(([e, x]) => ({ e, ...x, drop: 1 - x.last / x.first })).sort((a, b) => b.drop - a.drop)[0];
  const dropTip = drop?.drop > S.dropTip ? `Bei ${L(drop.e)} fällst du von ${fmtNum(drop.first)} auf ${fmtNum(drop.last)} Wiederholungen ab. Starte dort etwas ruhiger, dafür gleichmässig über alle Runden.` : null;

  // Tendenz mit dieser Einheit als letzter; Einheiten während oder kurz nach einer Pause zählen nicht
  const before = countedSessions(all).filter((x) => x.start_time < s.start_time && x.plan?.id === s.plan?.id);
  const rows = exerciseTrends([...before, s]).filter((r) => cur.has(r.e));
  const enough = rows.length >= S.minCommon;
  const n = (v: ReturnType<typeof verdictOfRatio>): number => rows.filter((r) => verdictOfRatio(r.ratio) === v).length;
  const today = enough ? mean(rows.map((r) => cur.get(r.e)!.level / r.level))! - 1 : 0;

  const status: Status = c.complete == null ? 'info' : !c.complete ? ((c.share ?? 0) < S.partly ? 'bad' : 'mid') : c.pulseUp === false ? 'info' : 'good';
  const pulse = c.pulseFrom == null ? null : `Puls von Ø ${fmtNum(c.pulseFrom)} auf ${fmtNum(c.pulseTo)} bpm`;
  return {
    status,
    title: c.complete == null ? 'Neuer Plan' : c.complete ? 'Vollständig durchgezogen' : 'Nicht vollständig',
    ...(status === 'info' ? { tag: c.complete ? 'Richtwert' : 'Info' } : {}),
    headline: `${c.usual ? `${Math.min(c.done, c.usual)} von ${c.usual} Intervallen` : `${c.done} Intervalle`}${c.pulseUp == null ? '' : c.pulseUp ? ', Puls steigt über die Runden' : ', Puls steigt kaum'}`,
    facts: [
      ...(c.usual ? [{ text: `${c.done} Intervalle à ${s.workS} s`, ref: `üblich mit diesem Plan: ${c.usual}`, ok: !!c.complete }] : []),
      { text: c.extraPauses ? `${c.extraPauses} ${c.extraPauses === 1 ? 'Pause' : 'Pausen'} länger als üblich` : 'Pausen eingehalten', ref: `${s.pauseS} s zwischen den Übungen`, ok: c.extraPauses <= S.extraPauses },
      ...(pulse ? [{ text: pulse, ref: `erstes gegen letztes Drittel, Richtwert +${S.pulseRise} bpm, Handgelenk ungenau`, ...(c.pulseUp ? { ok: true } : {}) }] : []),
      ...(enough ? [
        { text: `Wiederholungen heute ${Math.abs(today) < S.dayRange ? 'im üblichen Rahmen' : today > 0 ? 'über dem Üblichen' : 'unter dem Üblichen'} (${signed(today * 100, ' %')})`, ref: `±${pct(S.dayRange)} sind normal` },
        { text: `Tendenz: ${n('up')} Übungen besser, ${n('same')} gleich, ${n('down')} schlechter`, ref: `je Übung bis zu ${S.sessions} Einheiten gegen gleich viele davor` }
      ] : [{ text: 'Noch keine Tendenz: Es braucht mehr Einheiten mit diesem Plan' }])
    ],
    tip: c.complete === false ? 'Lieber ruhiger beginnen und alle Runden machen, als früh abbrechen.'
      : dropTip ?? (c.pulseUp === false ? 'Steigt der Puls kaum, war es eher locker oder die Uhr mass ungenau. Zieh in den letzten Runden das Tempo an, solange die Bewegung sauber bleibt.' : enough && today <= -S.dayRange ? 'Ein schwächerer Tag ist normal und kein Rückschritt.' : 'Weiter so.'),
    why: 'Ein Intervall-Zirkel wirkt, wenn du alle Runden machst und die kurzen Pausen einhältst. Der Puls steigt dann von Runde zu Runde. Ob du stärker wirst, zeigt erst die Tendenz über viele Einheiten.'
  };
}

/* ---------- Startseite: Bin ich auf Kurs? ---------- */

export function overview(): Card[] {
  const db = getDb();
  return [cardIntensity(db), cardRegularity(db), cardEndurance(db), cardStrength()].filter((c): c is Card => !!c);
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
  const status: Status = !clean.length ? 'unsure' : good >= clean.length * T.intensity.good ? 'good' : good + part >= clean.length * T.intensity.mid || !hm?.own ? 'mid' : 'bad';
  const goal = hm?.own ? 'Ziel' : 'Richtwert';
  return {
    key: 'intensity', status, title: 'Intensität 4×4', href: routePage(runs[0].route_id),
    ...(status === 'mid' && !hm?.own ? { tag: 'Richtwert' } : {}),
    headline: `${good} von ${clean.length} Einheiten im ${hm?.own ? 'Ziel' : 'Richtbereich'}`,
    facts: [
      { text: `Belastungspuls Ø ${pct(workPct ?? 0)} der HFmax`, ref: `${goal} ${PROTOCOL_TEXT.workRange}`, ok: hm?.own ? (workPct ?? 0) >= PROTOCOL.workLow : undefined },
      ...(hm?.own ? [] : [{ text: 'HFmax geschätzt, Messung am Handgelenk: nur ein Richtwert' }]),
      ...(checks.length > clean.length ? [{ text: `${checks.length - clean.length} Einheit(en) mit unsicherer Pulsmessung nicht gezählt` }] : []),
      ...(skipped ? [{ text: `${skipped} Einheit(en) während oder kurz nach einer Pause nicht gezählt` }] : [])
    ],
    tip: status === 'good' ? null : `Belastung schneller laufen: In den letzten ${PROTOCOL_TEXT.tail} jedes Intervalls sollte der Puls über ${hm?.own ? '' : 'etwa '}${checks[0]?.lo ?? '–'} bpm liegen.`,
    why: `Letzte ${T.intensity.runs} Läufe mit dem Norwegischen Protokoll. ${goal}: mindestens ${PROTOCOL.goodS / 60} min pro Einheit über ${pct(PROTOCOL.workLow)} HFmax.`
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
  if (!weeks.length) return { key: 'regularity', status: 'info', title: 'Regelmässigkeit', href: '/kalender', headline: 'Die letzten 4 Wochen waren überwiegend Pause',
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
    // Eine einzige gewertete Woche ist noch keine Regelmässigkeit
    key: 'regularity', status: weeks.length > 1 ? status : 'info', ...(weeks.length > 1 ? {} : { tag: 'Nur 1 Woche' }), title: 'Regelmässigkeit', href: '/kalender',
    headline: `${met} von ${rows.length} Wochenzielen erfüllt${weeks.length < 4 ? `, gewertet: ${weeks.length} von 4 Wochen` : ''}`,
    facts: rows.map((r) => ({ text: `${r.label}: Ø ${fmtNum(r.avg, 1)} pro Woche`, ref: `Ziel ${r.target}`, ok: r.share >= T.regularity.met })),
    tip: status === 'good' ? null : `Am meisten fehlt: ${rows.sort((a, b) => a.share - b.share)[0].label}.`,
    why: `Schnitt der letzten 4 vollständigen Wochen${pausedWeeks ? `, ohne ${pausedWeeks} Pausenwoche(n)` : ''}. Tage mit eingetragener Pause verkürzen das Ziel anteilig. Fortschritt kommt von regelmässigem Training, nicht von einzelnen harten Einheiten.`
  };
}

function cardEndurance(db: DB): Card | null {
  // feste Strecke des 4×4: gleiches Gelände, darum direkt vergleichbar. Einheiten mit unsicherer Messung weglassen.
  const route = intervalRouteId(db);
  if (!route) return null;
  const runs = intervalRuns(route).filter((r) => !r.paused && !r.check.flags.length).map((r) => r.effort).filter((e): e is WorkEffort => !!e);
  const eff = trend(runs.map((r) => r.eff), T.endurance.runs), sp = trend(runs.map((r) => r.speed), T.endurance.runs), hr = trend(runs.map((r) => r.hr), T.endurance.runs);
  if (!eff || !sp || !hr || eff.rel == null || eff.n < T.endurance.minRuns) return { key: 'endurance', status: 'unsure', title: 'Ausdauer', href: routePage(route), headline: 'Zu wenige Läufe für eine Tendenz', facts: [], tip: null, why: '' };
  const status: Status = eff.rel >= T.endurance.change ? 'good' : eff.rel <= -T.endurance.change ? 'bad' : 'info';
  const dPace = 1000 / sp.last - 1000 / sp.prev;
  return {
    key: 'endurance', status, title: 'Ausdauer', href: routePage(route),
    ...(status === 'info' ? { tag: 'Stabil' } : {}),
    headline: status === 'good' ? 'Tendenz steigend' : status === 'bad' ? 'Tendenz sinkend' : 'Tendenz stabil',
    facts: [
      { text: `Tempo ${Math.abs(dPace) < 3 ? 'gleich' : `${Math.round(Math.abs(dPace))} s/km ${dPace < 0 ? 'schneller' : 'langsamer'}`}, Puls ${Math.abs(hr.delta) < 1.5 ? 'gleich' : signed(hr.delta, ' bpm')}`, ref: `letzte ${eff.n} 4×4 gegen die ${eff.n} davor, nur Belastungen` },
      { text: `Tempo pro Herzschlag ${signed(eff.rel * 100, ' %')}`, ref: `erst ab ±${pct(T.endurance.change)} mehr als normale Schwankung`, ok: status === 'info' ? undefined : status === 'good' }
    ],
    tip: status === 'bad' ? 'Über viele Einheiten tiefer: Prüf Schlaf, Erholung und den Abstand zwischen den harten Läufen.' : null,
    why: 'Gemessen in den Belastungen auf der Strecke des 4×4, ohne Ein- und Auslaufen. Läufst du bei gleichem Puls schneller, ist das Herz-Kreislauf-System leistungsfähiger geworden. Ein einzelner schwacher Lauf ändert die Tendenz kaum.'
  };
}

function cardStrength(): Card {
  const base = { key: 'strength', title: 'Kraft', href: '/kraft' };
  const sessions = countedSessions(strengthSessions()), latest = sessions.at(-1);
  const rows = latest && latest.local_date >= daysAgo(S.currentDays) ? exerciseTrends(sessions.filter((s) => s.plan?.id === latest.plan?.id)) : [];
  if (rows.length < S.minCommon) return { ...base, status: 'info', tag: 'Noch offen', headline: 'Zu wenige Einheiten für eine Tendenz', facts: [], tip: null, why: 'Verglichen wird nur innerhalb desselben Plans, sobald jede Übung oft genug vorkam.' };
  const labels = exerciseLabels();
  const up = rows.filter((r) => verdictOfRatio(r.ratio) === 'up'), down = rows.filter((r) => verdictOfRatio(r.ratio) === 'down');
  const status = strengthStatus(rows);
  const f = (r: ExerciseTrend): string => `${labels[r.e]?.label ?? r.e} ${trendText(r)}`;
  return {
    ...base, status, ...(status === 'info' ? { tag: 'Stabil' } : {}),
    headline: `${up.length} Übungen besser, ${rows.length - up.length - down.length} gleich, ${down.length} schlechter`,
    facts: [
      ...(up.length ? [{ text: `Besser: ${up.slice(0, 2).map(f).join('; ')}`, ok: true }] : []),
      ...(down.length ? [{ text: `Schlechter: ${down.slice(-2).reverse().map(f).join('; ')}`, ok: false }] : []),
      { text: 'Wiederholungen pro Intervall, mit Gewicht die bewegte Last', ref: `je Übung bis zu ${S.sessions} Einheiten gegen gleich viele davor` }
    ],
    tip: status === 'bad' ? 'Mehrere Übungen fallen über viele Einheiten ab. Prüf Schlaf und Erholung, oder ob die Uhr noch richtig zählt.' : null,
    why: 'Fortschritt im Zirkel heisst: mehr saubere Wiederholungen im gleichen Intervall oder mehr Gewicht, und zwar als Tendenz über mehrere Einheiten.'
  };
}

/** Ampel der Tendenz: steigend, wenn mindestens ein Drittel der Übungen besser wird und mehr als schlechter */
export function strengthStatus(rows: ExerciseTrend[]): Status {
  const up = rows.filter((r) => verdictOfRatio(r.ratio) === 'up').length, down = rows.filter((r) => verdictOfRatio(r.ratio) === 'down').length;
  return up > down && up >= rows.length / 3 ? 'good' : down > up ? 'bad' : 'info';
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

type Session = Pick<ActivityRow, 'id' | 'type' | 'route_id' | 'start_time' | 'duration_s'> & Partial<Pick<ActivityRow, 'avg_hr'>>;

/** Bewertet einzelne Einheiten; Referenzwerte werden einmal geladen und für alle Aufrufe geteilt */
export function sessionVerdicts(): (a: Session) => Verdict | null {
  let strength: StrengthSession[] | undefined;
  const hm = hrMax(), refsCache = new Map<number | null, RouteRefs | null>(), labels = exerciseLabels();
  const refsOf = (id: number | null): RouteRefs | null => { if (!refsCache.has(id)) refsCache.set(id, routeRefs(id)); return refsCache.get(id) ?? null; };
  return (a) => {
    if (a.type === 'run') {
      const laps = lapsOf(a.id), refs = refsOf(a.route_id);
      return runFeedback(a, laps, check4x4(a.id, laps, hm, refs), refs);
    }
    strength ??= strengthSessions();
    const s = strength.find((x) => x.id === a.id);
    return s ? strengthFeedback(s, strength, labels) : null;
  };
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

  const verdictOf = sessionVerdicts(), hm = hrMax();
  const sessions: ReviewSession[] = last.map((a) => {
    const v = verdictOf(a);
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
  // zwei 4×4 an aufeinanderfolgenden Tagen, zuletzt heute oder gestern
  const hard = acts.filter(WEEKLY[0].match).map((a) => a.local_date);
  const dayGap = hard.length > 1 ? (Date.parse(hard[hard.length - 1]) - Date.parse(hard[hard.length - 2])) / 864e5 : null;
  const backToBack = dayGap != null && dayGap <= 1 && hard[hard.length - 1] >= daysAgo(1);
  const pauseToday = pauseOn(pauses, todayIso), recovering = afterPause(pauses, todayIso);
  const lo = hm ? Math.round(hm.value * PROTOCOL.workLow) : null;
  let focus: string;
  if (pauseToday) focus = pauseToday.kind === 'ferien' ? 'Ferien. Die Wochenziele ruhen für diese Tage.' : `Erhol dich gut. Die Wochenziele ruhen, solange die Pause (${PAUSE_KINDS[pauseToday.kind].plural}) eingetragen ist.`;
  else if (recovering) focus = 'Nach der Pause behutsam einsteigen: zuerst lockere Läufe und leichtere Krafteinheiten, die harten 4×4 erst, wenn du dich wieder ganz fit fühlst. Diese Tage zählen nicht in die Vergleiche.';
  else if (backToBack) focus = 'Vor dem nächsten 4×4 mindestens einen Tag Abstand lassen. Ausgeruht kannst du die Belastungen härter laufen.';
  else if (n4.length && n4bad >= Math.ceil(n4.length / 2)) focus = `Belastung im 4×4 schneller laufen: In den letzten ${PROTOCOL_TEXT.tail} jedes Intervalls soll der Puls über ${hm?.own ? '' : 'etwa '}${lo} bpm liegen.`;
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
