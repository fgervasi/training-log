// Gemeinsame Bausteine der Zeitverläufe
import type * as PlotLib from '@observablehq/plot';
import type { PauseRow } from './types';

/** Zeitachse mit deutschen Monatsnamen */
export const monthAxis = { type: 'utc' as const, label: null, ticks: 'month', tickFormat: (d: Date): string => d.toLocaleDateString('de-CH', { month: 'short', timeZone: 'UTC' }) };

/** Minuten als m:ss, ab einer Stunde h:mm:ss */
export const fmtMin = (m: number): string => {
  const s = Math.round(m * 60), h = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(mm).padStart(2, '0')}:${ss}` : `${mm}:${ss}`;
};

/** Pausen (krank, Ferien …) als Bänder, auf den Bereich der Läufe beschnitten */
export function pauseBands(P: typeof PlotLib, pauses: PauseRow[], runs: { local_date: string }[]): PlotLib.Markish[] {
  if (!runs.length) return [];
  const lo = runs[0].local_date, hi = runs[runs.length - 1].local_date;
  const bands = pauses.filter((p) => p.end_date >= lo && p.start_date <= hi)
    .map((p) => ({ x1: new Date((p.start_date < lo ? lo : p.start_date) + 'T00:00:00'), x2: new Date((p.end_date > hi ? hi : p.end_date) + 'T23:59:00') }));
  return bands.length ? [P.rectX(bands, { x1: 'x1', x2: 'x2', fill: 'var(--pause)', fillOpacity: 0.16 })] : [];
}
