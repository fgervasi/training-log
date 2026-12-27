// Sollwerte des norwegischen 4×4 (Helgerud): 4 × 4 min Belastung bei 85–95 % HFmax,
// 3 min aktive Erholung bei etwa 60–70 % HFmax. Einzige Stelle für diese Zahlen;
// Server (Bewertung) und Seiten (Beschriftung, Diagramme) lesen sie von hier.

export const PROTOCOL = {
  workLow: 0.85, workHigh: 0.95,        // Zielbereich Belastung, Anteil der HFmax
  recHigh: 0.7,                          // Erholung höchstens so hoch
  goodS: 8 * 60, partS: 4 * 60,          // Zeit im Zielbereich pro Einheit: ab 8 min erreicht, ab 4 min teilweise
  tailS: 120,                            // letzte 2 min eines Intervalls (der Puls braucht 1–2 min zum Ansteigen)
  tailShareMin: 0.5,                     // Intervall gilt als zu locker, wenn der Puls in den letzten 2 min weniger als die Hälfte der Zeit im Ziel war
  recGapBpm: 20,                         // Erholung soll mindestens so viel tiefer liegen als die Belastung
  lapMinS: 200, lapMaxS: 280,            // so lange dauert eine Belastung (4 min ± 40 s); andere Runden sind falsch gestoppt
  minLaps: 4,                            // alle vier Belastungen: Sie liegen an festen Stellen (bergauf, bergab), fehlt eine, stimmt der Schnitt nicht
  tooHighS: 120                          // ab so viel Zeit über 95 % HFmax: Hinweis, ruhiger zu beginnen
};

/** Texte zu den Sollwerten, damit Zahlen und Beschriftung nicht auseinanderlaufen */
export const PROTOCOL_TEXT = {
  workLow: `${Math.round(PROTOCOL.workLow * 100)} %`,
  workRange: `${Math.round(PROTOCOL.workLow * 100)}–${Math.round(PROTOCOL.workHigh * 100)} %`,
  recHigh: `${Math.round(PROTOCOL.recHigh * 100)} %`,
  goodMin: `${PROTOCOL.goodS / 60} min`,
  goodTime: `${PROTOCOL.goodS / 60}:00`,
  tail: `${PROTOCOL.tailS / 60} Minuten`
};

export interface WorkEffort {
  speed: number;
  hr: number;
  /** Meter pro Herzschlag in der Belastung */
  eff: number;
}

/** Tempo und Puls nur in den Belastungen. Ein- und Auslaufen verfälschen sonst den Vergleich. */
export function workEffort(work: ReadonlyArray<{ duration_s: number; avg_speed: number | null; avg_hr: number | null }>): WorkEffort | null {
  const ok = work.filter((l): l is typeof l & { avg_speed: number; avg_hr: number } => !!l.avg_speed && !!l.avg_hr && l.duration_s >= PROTOCOL.lapMinS && l.duration_s <= PROTOCOL.lapMaxS);
  if (ok.length < PROTOCOL.minLaps) return null;
  const speed = ok.reduce((s, l) => s + l.avg_speed, 0) / ok.length, hr = ok.reduce((s, l) => s + l.avg_hr, 0) / ok.length;
  return { speed, hr, eff: (speed * 60) / hr };
}
