# Training Log

Läufe und Tabata-Einheiten aus Garmin vergleichen, ergänzt um Trainingsplan und Übungen aus Notion.
Läuft nur lokal auf dem Mac. Alle Daten liegen in `data/` (nicht im Repo).

## Setup

```bash
npm install
cp .env.example .env        # NOTION_API_KEY eintragen (z. B. derselbe wie in notion-hub)
```

Node 20.6 oder neuer. Der Code ist TypeScript (strict); die CLI-Scripts laufen mit `tsx`, die App mit Vite. Mit pnpm geht es genauso (`pnpm install`): Die nötige Freigabe für die native SQLite-Datei steht in `pnpm-workspace.yaml` (`allowBuilds`).

## Daten holen

```bash
# Garmin: ZIP, Ordner oder einzelne .fit-Dateien. Bereits importierte Dateien werden übersprungen.
pnpm run import -- ~/Downloads/<garmin-export>/DI_CONNECT/DI-Connect-Uploaded-Files

# Garmin laufend: neue Aktivitäten seit der letzten importierten über die Personal API (GARMIN_API_KEY in .env).
# --dry-run zeigt nur an, was geladen würde; --since YYYY-MM-DD wählt den Startpunkt.
npm run sync:garmin

# Notion: Trainingsplan, Übungsvariation und Übungen. Gibt die gefundenen Felder aus.
npm run sync:notion
```

Die drei Notion-Datenbanken müssen mit der Integration verbunden sein (in Notion: ··· → Connections).

## App starten

```bash
npm run dev                 # http://localhost:5180

# oder als gebaute App
npm run build && npm start  # http://localhost:3000
```

Die Übersicht holt neue Aktivitäten aus Garmin und Notion automatisch, wenn der letzte Sync älter als 6 Stunden ist, oder per Knopf „Neue Aktivitäten holen“.

| Seite | Inhalt |
|---|---|
| Übersicht | Rückblick auf die letzte Woche mit Fokus für diese Woche, «Bin ich auf Kurs?»: vier Karten mit Ampel (Intensität 4×4, Regelmässigkeit, Ausdauer, Kraft), Sync mit Garmin und Notion, Kilometer und Tabata-Einheiten pro Woche, letzte Aktivitäten |
| Läufe | Routen werden automatisch erkannt (umbenennbar). Zeit im Verlauf, Fitness als Meter pro Herzschlag, Pace gegen Puls, Intervalle (Verlauf je Belastungsintervall), Zeit im Zielpuls-Bereich, Vergleich mit dem norwegischen 4×4 (Minuten über 85 % HFmax je Einheit, HFmax einstellbar), Abschnittszeiten über alle Läufe |
| Strecken | Rundläufe fürs 4×4 ab dem üblichen Startpunkt: Das 4×4 wird mit den eigenen Tempi auf jede bekannte Runde gelegt (nur Runden in der Länge der heutigen 4×4-Runde; Richtung und Einlaufen), Vergleich mit dem heutigen Ablauf, Auf und Ab und Steigung je Belastung, Karte mit Laufrichtung |
| Lauf-Detail | Feedback mit Ampel und Tipp fürs nächste Mal, Karte (swisstopo), Höhenprofil, Pace und Puls entlang der Strecke, Vergleich mit einem anderen Lauf, Runden/Intervalle aus dem Garmin-Workout, Soll-Ist je Intervall gegen das 4×4 mit Hinweis auf Messfehler, Kilometerzeiten. Zwei Klicks ins Höhenprofil legen einen Abschnitt an |
| Tabata | Wiederholungen pro Intervall je Übung über die Zeit, Programme, alle Einheiten |
| Tabata-Detail | Feedback: Wiederholungen je Übung gegen das letzte Mal, Tipp bei starkem Abfall, Blöcke mit Raster Runde × Übung, Zählfehler durchgestrichen, Vergleich mit der vorigen Einheit desselben Programms, Puls pro Intervall, Eintrag aus dem Notion-Trainingsplan |
| Pläne | Kraftpläne im Vergleich (Fortschritt innerhalb des Plans, erste 3 gegen letzte 3 Einheiten je Übung), Plan gegen Ist: Kraftpläne (Übungen gemacht, Trend, Übungen ausserhalb des Plans) und Laufpläne (Läufe pro Woche, Intervalle, Zielpuls) |
| Übungen | Garmin-Übung einmal einer Notion-Übung zuordnen oder umbenennen |

## Typen prüfen

```bash
pnpm check                  # svelte-check mit TypeScript, auch für die Svelte-Komponenten
```

## Aufbau

```
scripts/import.ts            Garmin-Import (CLI)
scripts/sync-garmin.ts       Garmin-Sync über die Personal API (CLI)
scripts/sync-notion.ts       Notion-Sync (CLI)
src/lib/types.ts             Gemeinsame Typen: Tabellenzeilen und Bewertungen
src/lib/server/db.ts         SQLite-Schema (data/training.db)
src/lib/server/fit.ts        FIT lesen (@garmin/fitsdk), Runden/Positionen der Tabata-Sätze
src/lib/server/routes-detect.ts  Läufe per Rasterzellen-Überlappung einer Route zuordnen
src/lib/protocol-rules.ts    Sollwerte des norwegischen 4×4 (85–95 % HFmax, 8 min), für Server und Seiten
src/lib/server/protocol.ts   Vergleich mit dem norwegischen 4×4, Plausibilität der Pulsmessung
src/lib/server/feedback.ts   Feedback pro Einheit, Karten der Startseite, Wochenrückblick; Ampel-Schwellen in THRESHOLDS
src/lib/server/plan-compare.ts  Vergleich der Kraftpläne
src/lib/server/loops-4x4.ts  4×4 auf die bekannten Runden ab Start legen und die flachste Variante finden (Annahmen in LOOP)
src/lib/trend.ts             Trend für Aussage-Titel (letzte 6 gegen die 6 davor)
src/lib/components/Info.svelte  ⓘ-Erklärung bei Grafiken
src/lib/server/targets.ts    Wochenziele (4×4, langer Lauf, Kraft) für die Regelmässigkeit
src/lib/server/notion.ts     Notion-Datenbanken generisch laden (Feldnamen aus dem Schema)
src/lib/server/notion-links.ts   Relationen auflösen, Trainingsplan per Datum finden
src/routes/                  SvelteKit-Seiten
```

Neu aufbauen: `data/training.db` löschen und erneut importieren. Die Rohdateien liegen unter `data/raw/`.

Zählfehler: Mehr als 2 Wiederholungen pro Sekunde, mehr als das Doppelte des Üblichen oder weniger als 40 % davon gelten als Zählfehler. Übungen, bei denen die Uhr oft falsch zählt, sind als «unzuverlässig» markiert und fliessen nicht in Vergleiche und Ampeln ein (`src/lib/server/queries.ts`).

### Bewertungsregeln

Alle Schwellen stehen an zwei Stellen im Code, die Texte in der App werden daraus erzeugt:

- **4×4** (`src/lib/protocol-rules.ts`): Belastung bei 85–95 % HFmax, Erholung unter etwa 70 %. Erreicht ab 8 min im Zielbereich pro Einheit, teilweise ab 4 min. Ein Intervall gilt als zu locker, wenn der Puls in den letzten 2 Minuten weniger als die Hälfte der Zeit im Ziel war. Die Erholung soll mindestens 20 bpm tiefer liegen als die Belastung.
- **Ampeln** (`THRESHOLDS` in `src/lib/server/feedback.ts`): lockerer Lauf gut ab 70 % der Zeit im Zielpuls; Tabata gut ab +5 % gegenüber dem letzten Mal, je Übung «deutlich» ab ±10 %; Intensität gut, wenn 60 % der letzten 10 Einheiten im Ziel sind; Regelmässigkeit erfüllt ab 90 % des Wochenziels, Wochen mit 4 oder mehr Pausentagen zählen nicht; Ausdauer ab ±2 % Tempo pro Herzschlag; Kraft je Übung ab ±5 %.
- **Rundläufe fürs 4×4** (`LOOP` in `src/lib/server/loops-4x4.ts`): Start und Ziel ist der Ort, an dem die meisten Läufe innerhalb von 150 m beginnen; je Runde dient der jüngste Lauf, der dort beginnt und endet. Tempi sind die Mediane der Garmin-Runden aus den 4×4-Läufen (Einlaufen, Belastung, Erholung; Auslaufen wie Einlaufen). Berücksichtigt werden nur Runden, die höchstens 25 % kürzer oder länger sind als die heutige 4×4-Runde, jeweils einmal herum. Geprüft werden beide Richtungen und 8–15 min Einlaufen in 30-s-Schritten, kürzer (ab 3 min) nur, wenn die Runde dafür zu kurz ist. Ein Vorschlag, der genau dem heutigen Ablauf entspricht, wird nicht angezeigt. Gewählt wird die Variante mit dem wenigsten Auf und Ab in den vier Belastungen; ein Halt (mindestens 3 s unter 0,5 m/s) zählt wie 10 m, die Abweichung von 10 min Einlaufen fällt kaum ins Gewicht. Ab 3 % Steigung oder Gefälle zeigt die Seite einen Hinweis zum Tempo. Die Höhe wird über ±50 m geglättet. «So läufst du es heute» ist die 4×4-Runde mit 3 min Einlaufen. Das sind Annahmen.
- **Wochenziele** (`src/lib/server/targets.ts`): 3× 4×4, 1 langer Lauf, 3 Krafteinheiten. Eine Einheit wird über den Namen des Garmin-Workouts zugeordnet, nicht über den Text der Bewertung.
