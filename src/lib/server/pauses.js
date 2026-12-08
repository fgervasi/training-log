// Pausen (krank, verletzt, angeschlagen, Ferien): Zeiträume ohne normales Training
import { getDb } from './db.js';
import { PAUSE_KINDS, RECOVERY_KINDS, RECOVERY_DAYS } from '$lib/pause-kinds.js';

export const pausesBetween = (from, to) =>
  getDb().prepare('SELECT * FROM pause WHERE end_date >= ? AND start_date <= ? ORDER BY start_date').all(from, to);

export const allPauses = () => getDb().prepare('SELECT * FROM pause ORDER BY start_date').all();

export function addPause({ kind, start_date, end_date, note }) {
  if (!PAUSE_KINDS[kind]) throw new Error('Unbekannte Art');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start_date) || !/^\d{4}-\d{2}-\d{2}$/.test(end_date)) throw new Error('Datum fehlt');
  if (end_date < start_date) [start_date, end_date] = [end_date, start_date];
  getDb().prepare('INSERT INTO pause (kind, start_date, end_date, note) VALUES (?, ?, ?, ?)').run(kind, start_date, end_date, note?.trim() || null);
}

export const deletePause = (id) => getDb().prepare('DELETE FROM pause WHERE id = ?').run(id);

/** Pause an einem Datum (YYYY-MM-DD) oder null */
export const pauseOn = (pauses, date) => pauses.find((p) => p.start_date <= date && date <= p.end_date) ?? null;

/** Liegt das Datum in den ersten Tagen nach dem Ende einer Krankheit/Verletzung? Gibt die Pause zurück. */
export function afterPause(pauses, date) {
  return pauses.find((p) => {
    if (!RECOVERY_KINDS.includes(p.kind) || date <= p.end_date) return false;
    const end = new Date(p.end_date + 'T12:00:00Z');
    end.setUTCDate(end.getUTCDate() + RECOVERY_DAYS);
    return date <= end.toISOString().slice(0, 10);
  }) ?? null;
}

/** Anzahl Pausentage in [from, to] */
export function pauseDaysIn(pauses, from, to) {
  let n = 0;
  for (let d = new Date(from + 'T12:00:00Z'); d.toISOString().slice(0, 10) <= to; d.setUTCDate(d.getUTCDate() + 1)) {
    if (pauseOn(pauses, d.toISOString().slice(0, 10))) n++;
  }
  return n;
}
