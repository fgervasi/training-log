// Vergleich eines Intervalllaufs mit den Sollwerten des norwegischen 4×4
// (4 × 4 min Belastung bei 85–95 % HFmax, 3 min aktive Erholung bei etwa 60–70 % HFmax).
import { fail } from '@sveltejs/kit';
import { getDb, getMeta, setMeta } from './db.js';
import { lapsOf, intervalHistory } from './laps.js';

export const PROTOCOL = {
  workLow: 0.85, workHigh: 0.95,        // Zielbereich Belastung, Anteil der HFmax
  recHigh: 0.7,                          // Erholung höchstens so hoch
  goodS: 8 * 60, partS: 4 * 60,          // Zeit im Zielbereich pro Einheit: ab 8 min erreicht, ab 4 min teilweise
  tailS: 120                             // letzte 2 min eines Intervalls (der Puls braucht 1–2 min zum Ansteigen)
};

/** HFmax: eigener Wert aus den Einstellungen, sonst Schätzung aus dem höchsten Lauf-Puls */
export function hrMax() {
  const own = Number(getMeta('hr_max'));
  if (own > 0) return { value: own, own: true };
  const est = getDb().prepare("SELECT MAX(max_hr) AS m FROM activity WHERE type = 'run'").get()?.m;
  return est ? { value: est, own: false } : null;
}

export function setHrMax(v) {
  setMeta('hr_max', v ? String(Math.round(v)) : '');
}

/** Liefert eine Bewertung, wenn der Lauf ein Intervalltraining mit mindestens 3 Belastungsrunden ist */
export function check4x4(activityId, laps = lapsOf(activityId), hm = hrMax(), refs = null) {
  const work = laps.filter((l) => l.work);
  if (work.length < 3 || !hm) return null;
  const lo = Math.round(hm.value * PROTOCOL.workLow), hi = Math.round(hm.value * PROTOCOL.workHigh), recHi = Math.round(hm.value * PROTOCOL.recHigh);
  const pts = getDb().prepare('SELECT t, hr FROM run_point WHERE activity_id = ? AND hr IS NOT NULL ORDER BY t').all(activityId);

  // Sekunden unter, im und über dem Zielbereich; optional nur ab Zeitpunkt from
  const inZone = (l, from = l.start_t) => {
    const r = { below: 0, inside: 0, above: 0 };
    const p = pts.filter((q) => q.t >= l.start_t && q.t < l.start_t + l.duration_s);
    for (let i = 1; i < p.length; i++) {
      if (p[i].t <= from) continue;
      const dt = Math.min(10, p[i].t - Math.max(p[i - 1].t, from));
      r[p[i].hr < lo ? 'below' : p[i].hr > hi ? 'above' : 'inside'] += dt;
    }
    return r;
  };

  const intervals = work.map((l) => {
    const z = inZone(l), tail = inZone(l, l.start_t + l.duration_s - PROTOCOL.tailS);
    const tailTot = tail.below + tail.inside + tail.above;
    // Erholung: die Runde direkt nach der Belastung
    const rec = laps.find((x) => x.idx === l.idx + 1 && (x.intensity === 'recovery' || x.intensity === 'rest'));
    return {
      n: l.n, duration_s: l.duration_s, avg_hr: l.avg_hr, max_hr: l.max_hr, avg_speed: l.avg_speed,
      pct: l.avg_hr ? l.avg_hr / hm.value : null, inside: z.inside, above: z.above, below: z.below,
      tailShare: tailTot ? (tail.inside + tail.above) / tailTot : null,
      rec: rec ? { avg_hr: rec.avg_hr, avg_speed: rec.avg_speed, duration_s: rec.duration_s } : null
    };
  });

  // Hinweis auf Messfehler am Handgelenk: Puls viel höher als sonst im selben Intervall, ohne schneller zu sein.
  // (Ein Vergleich innerhalb der Einheit taugt nicht: Die Intervalle liegen an festen Stellen der Strecke, das Gelände prägt das Tempo.)
  const flags = [];
  for (const iv of intervals) {
    const r = refs?.[iv.n];
    if (r && r.count >= 5 && iv.avg_hr && iv.avg_speed && iv.avg_hr > r.hr + 18 && iv.avg_speed <= r.speed * 1.05)
      flags.push(`Intervall ${iv.n}: Ø ${Math.round(iv.avg_hr)} bpm, sonst ${Math.round(r.hr)} bpm bei gleichem Tempo (Pulsmesser auf Schrittfrequenz eingerastet?)`);
  }

  const inside = intervals.reduce((s, i) => s + i.inside + i.above, 0);
  const above = intervals.reduce((s, i) => s + i.above, 0);
  const mean = (v) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null);
  const workHr = mean(intervals.map((i) => i.avg_hr).filter(Boolean));
  const recHr = mean(intervals.map((i) => i.rec?.avg_hr).filter(Boolean));
  const workSp = mean(intervals.map((i) => i.avg_speed).filter(Boolean));
  const recSp = mean(intervals.map((i) => i.rec?.avg_speed).filter(Boolean));
  const verdict = inside >= PROTOCOL.goodS ? 'erreicht' : inside >= PROTOCOL.partS ? 'teilweise' : 'zu locker';
  return {
    hrMax: hm.value, hrMaxOwn: hm.own, lo, hi, recHi, intervals, flags, verdict,
    zoneS: inside, aboveS: above, workHr, recHr, gap: workHr != null && recHr != null ? workHr - recHr : null,
    workPct: workHr ? workHr / hm.value : null, workSpeed: workSp, recSpeed: recSp
  };
}

/** Median von Puls und Tempo je Intervall über alle Intervallläufe einer Route (Referenz für die Plausibilität) */
export function routeRefs(routeId) {
  if (!routeId) return null;
  const med = (v) => { const a = v.filter((x) => x != null).sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] : null; };
  const by = {};
  for (const r of intervalHistory(routeId)) (by[r.n] ??= []).push(r);
  return Object.fromEntries(Object.entries(by).map(([n, rows]) => {
    const hr = med(rows.map((r) => r.avg_hr)), speed = med(rows.map((r) => r.avg_speed));
    // schnellstes Intervall mit plausiblem Puls (für den Tipp «dein schnellstes dort»)
    const best = rows.filter((r) => r.avg_speed && r.avg_hr && r.avg_hr <= hr + 18).sort((a, b) => b.avg_speed - a.avg_speed)[0];
    return [n, { hr, speed, count: rows.length, best: best ? { speed: best.avg_speed, hr: best.avg_hr } : null }];
  }));
}

/** Bewertung für alle Intervallläufe einer Route (Verlauf auf der Läufe-Seite) */
export function protocolHistory(routeId) {
  const hm = hrMax(), refs = routeRefs(routeId);
  return getDb().prepare("SELECT id, start_time FROM activity WHERE type = 'run' AND route_id = ? ORDER BY start_time").all(routeId)
    .map((a) => ({ ...a, check: check4x4(a.id, undefined, hm, refs) })).filter((a) => a.check);
}

/** Formular-Aktion zum Speichern der HFmax (wird von mehreren Seiten genutzt) */
export async function hrMaxAction({ request }) {
  const f = await request.formData();
  const v = Number(String(f.get('hr_max') || '').trim());
  if (f.get('reset')) { setHrMax(null); return { hrMaxSaved: true }; }
  if (!(v >= 120 && v <= 230)) return fail(400, { hrMaxError: 'HFmax zwischen 120 und 230 angeben' });
  setHrMax(v);
  return { hrMaxSaved: true };
}
