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
