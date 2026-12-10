// Arten von Pausen (Client und Server)
import type { PauseKind } from './types';

export const PAUSE_KINDS: Record<PauseKind, { label: string; plural: string }> = {
  krank: { label: 'Krank', plural: 'krank' },
  verletzt: { label: 'Verletzt', plural: 'verletzt' },
  angeschlagen: { label: 'Angeschlagen', plural: 'angeschlagen' },
  ferien: { label: 'Ferien', plural: 'Ferien' }
};
/** Arten, nach denen die ersten Läufe als „nach Pause“ markiert werden */
export const RECOVERY_KINDS: PauseKind[] = ['krank', 'verletzt'];
export const RECOVERY_DAYS = 7;

export const isPauseKind = (k: string): k is PauseKind => k in PAUSE_KINDS;
