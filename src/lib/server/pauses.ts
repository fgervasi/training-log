// Pausen (krank, verletzt, angeschlagen, Ferien): Zeiträume ohne normales Training
import type { PauseRow } from '$lib/types';
import { getDb } from './db';
import { RECOVERY_KINDS, RECOVERY_DAYS, isPauseKind } from '$lib/pause-kinds';

export const pausesBetween = (from: string, to: string): PauseRow[] =>
  getDb().prepare<[string, string], PauseRow>('SELECT * FROM pause WHERE end_date >= ? AND start_date <= ? ORDER BY start_date').all(from, to);

export const allPauses = (): PauseRow[] => getDb().prepare<[], PauseRow>('SELECT * FROM pause ORDER BY start_date').all();

export function addPause({ kind, start_date, end_date, note }: { kind: string; start_date: string; end_date: string; note?: string | null }): void {
  if (!isPauseKind(kind)) throw new Error('Unbekannte Art');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start_date) || !/^\d{4}-\d{2}-\d{2}$/.test(end_date)) throw new Error('Datum fehlt');
  if (end_date < start_date) [start_date, end_date] = [end_date, start_date];
  getDb().prepare('INSERT INTO pause (kind, start_date, end_date, note) VALUES (?, ?, ?, ?)').run(kind, start_date, end_date, note?.trim() || null);
}

export const deletePause = (id: number) => getDb().prepare('DELETE FROM pause WHERE id = ?').run(id);

type PauseSpan = Pick<PauseRow, 'kind' | 'start_date' | 'end_date'>;

/** Pause an einem Datum (YYYY-MM-DD) oder null */
export const pauseOn = <P extends PauseSpan>(pauses: P[], date: string): P | null => pauses.find((p) => p.start_date <= date && date <= p.end_date) ?? null;

/** Liegt das Datum in den ersten Tagen nach dem Ende einer Krankheit/Verletzung? Gibt die Pause zurück. */
export function afterPause<P extends PauseSpan>(pauses: P[], date: string): P | null {
  return pauses.find((p) => {
    if (!RECOVERY_KINDS.includes(p.kind) || date <= p.end_date) return false;
    const end = new Date(p.end_date + 'T12:00:00Z');
    end.setUTCDate(end.getUTCDate() + RECOVERY_DAYS);
    return date <= end.toISOString().slice(0, 10);
  }) ?? null;
}

/** Tage, die für Vergleiche nicht zählen: während einer Pause und in den ersten Tagen nach Krankheit/Verletzung */
export const skipDay = (pauses: PauseRow[]) => (date: string): boolean => !!pauseOn(pauses, date) || !!afterPause(pauses, date);

/** Anzahl Pausentage in [from, to] */
export function pauseDaysIn(pauses: PauseSpan[], from: string, to: string): number {
  let n = 0;
  for (let d = new Date(from + 'T12:00:00Z'); d.toISOString().slice(0, 10) <= to; d.setUTCDate(d.getUTCDate() + 1)) {
    if (pauseOn(pauses, d.toISOString().slice(0, 10))) n++;
  }
  return n;
}
