// Wochenziele für die Regelmässigkeit. In Notion stehen keine Häufigkeiten, darum hier von Hand.
// Erkannt wird eine Einheit am Namen des Garmin-Workouts (bzw. am Typ bei Tabata).
import type { ActivityRow } from '$lib/types';

type Matchable = Pick<ActivityRow, 'type' | 'workout'>;

export interface WeeklyTarget {
  key: string;
  label: string;
  one: string;
  match: (a: Matchable) => boolean;
  target: number;
}

export const WEEKLY: WeeklyTarget[] = [
  { key: 'n4x4', label: '4×4-Läufe', one: '4×4', match: (a) => a.type === 'run' && /norweg/i.test(a.workout ?? ''), target: 3 },
  { key: 'long', label: 'lange Läufe', one: 'Langer Lauf', match: (a) => a.type === 'run' && /lang/i.test(a.workout ?? ''), target: 1 },
  { key: 'tabata', label: 'Krafteinheiten', one: 'Kraft', match: (a) => a.type === 'tabata', target: 3 }   // Krafttraining, momentan Tabata
];

// Persönliche Zeitziele
export const GOALS = {
  // Strecke des langen Laufs (die Route, auf der die meisten «Langer Run» liegen) unter 1 Stunde
  longRoute: { label: 'Lange Runde unter 1 Stunde', match: (a: Pick<ActivityRow, 'workout'>) => /lang/i.test(a.workout ?? ''), targetS: 3600 },
  // 10 km in 1 Stunde
  tenK: { label: '10 km in 1 Stunde', distanceM: 10000, targetS: 3600 }
};
