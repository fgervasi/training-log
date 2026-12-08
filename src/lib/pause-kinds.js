// Arten von Pausen (Client und Server)
export const PAUSE_KINDS = {
  krank: { label: 'Krank', plural: 'krank' },
  verletzt: { label: 'Verletzt', plural: 'verletzt' },
  angeschlagen: { label: 'Angeschlagen', plural: 'angeschlagen' },
  ferien: { label: 'Ferien', plural: 'Ferien' }
};
/** Arten, nach denen die ersten Läufe als „nach Pause“ markiert werden */
export const RECOVERY_KINDS = ['krank', 'verletzt'];
export const RECOVERY_DAYS = 7;
