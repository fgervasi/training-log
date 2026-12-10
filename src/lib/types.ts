// Gemeinsame Typen für Client und Server: Zeilen der SQLite-Tabellen und Bewertungen.

export type ActivityType = 'run' | 'tabata';
export type NotionDbKey = 'plan' | 'variation' | 'uebungen';
export type PauseKind = 'krank' | 'verletzt' | 'angeschlagen' | 'ferien';

/** Tabelle activity */
export interface ActivityRow {
  id: number;
  source_file: string;
  type: ActivityType;
  start_time: string;
  local_date: string;
  duration_s: number | null;
  distance_m: number | null;
  avg_hr: number | null;
  max_hr: number | null;
  ascent_m: number | null;
  avg_speed: number | null;
  training_effect: number | null;
  route_id: number | null;
  workout: string | null;
}

/** Tabelle route */
export interface RouteRow {
  id: number;
  name: string;
  cells: string;
  auto_name: number;
}

/** Tabelle run_point (ohne activity_id, wie meist abgefragt) */
export interface RunPoint {
  t: number;
  lat: number;
  lon: number;
  alt_m: number | null;
  hr: number | null;
  speed: number | null;
  dist_m: number | null;
}

/** Tabelle strength_set */
export interface StrengthSetRow {
  activity_id: number;
  idx: number;
  round: number | null;
  pos: number | null;
  start_time: string | null;
  duration_s: number | null;
  exercise: string;
  category: string | null;
  exercise_name: string | null;
  reps: number | null;
  avg_hr: number | null;
  max_hr: number | null;
}

/** Tabelle notion_page (props als JSON-Text) */
export interface NotionPageRow {
  id: string;
  db: NotionDbKey;
  title: string | null;
  date: string | null;
  props: string;
  url: string | null;
  synced_at: string | null;
}

/** Vereinfachter Wert einer Notion-Eigenschaft */
export type NotionValue = string | number | boolean | null | NotionDate | NotionValue[];
export interface NotionDate { start: string; end: string }
export type NotionProps = Record<string, NotionValue>;

/** Notion-Seite mit geparsten Eigenschaften */
export interface NotionPage extends Omit<NotionPageRow, 'props'> {
  props: NotionProps;
}

/** Tabelle pause */
export interface PauseRow {
  id: number;
  kind: PauseKind;
  start_date: string;
  end_date: string;
  note: string | null;
  created_at: string;
}

/** Tabelle lap */
export interface LapRow {
  activity_id: number;
  idx: number;
  intensity: string | null;
  step_index: number | null;
  start_t: number;
  duration_s: number;
  distance_m: number | null;
  start_dist: number | null;
  avg_hr: number | null;
  max_hr: number | null;
  avg_speed: number | null;
  ascent_m: number | null;
  target_hr_low: number | null;
  target_hr_high: number | null;
}

/** Runde mit Phase und Nummer der Belastung */
export interface Lap extends LapRow {
  work: boolean;
  n: number | null;
  phase: string;
}

/** Tabelle segment */
export interface SegmentRow {
  id: number;
  route_id: number;
  name: string;
  start_km: number | null;
  end_km: number | null;
  start_lat: number;
  start_lon: number;
  end_lat: number;
  end_lon: number;
}

/** Tabelle exercise_map */
export interface ExerciseMapRow {
  exercise: string;
  notion_page_id: string | null;
  label: string | null;
  checked: number;
}

/* ---------- Bewertungen ---------- */

export type Status = 'good' | 'mid' | 'bad' | 'unsure' | 'info';

export interface Fact {
  text: string;
  ref?: string;
  ok?: boolean;
}

/** Bewertung mit Ampel (Feedback pro Einheit und Karten der Startseite) */
export interface Verdict {
  status: Status;
  title: string;
  headline: string;
  facts: Fact[];
  tip: string | null;
  why: string;
  key?: string;
  href?: string | null;
  tag?: string;
  progress?: number;
}

/** Anzeigename einer Garmin-Übung */
export interface ExerciseLabel {
  label: string;
  garmin: string;
  notion: string | null;
  mapped: boolean;
}
export type ExerciseLabels = Record<string, ExerciseLabel>;

/** HFmax: eigener Wert oder geschätzt */
export interface HrMax {
  value: number;
  own: boolean;
}
