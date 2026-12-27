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

Der Sync liest nur. Geschrieben wird einzig auf Knopfdruck unter «Kraft» → «Gewichte»: «Mit Notion vergleichen» zeigt alte und neue Werte, erst die Bestätigung trägt das heute gültige Gewicht ins Feld «Standard weight» der Übungsvariationen im aktuellen Plan ein. Die Integration braucht dafür in Notion das Recht «Inhalt aktualisieren» (Update content). Gewichte werden nicht aus Notion in die App übernommen.

## App starten

```bash
npm run dev                 # http://localhost:5180

# oder als gebaute App
npm run build && npm start  # http://localhost:3000
```

Die Startseite holt neue Aktivitäten aus Garmin und Notion automatisch, wenn der letzte Sync älter als 2 Stunden ist, oder per Knopf «Neue Aktivitäten holen».

| Seite | Inhalt |
|---|---|
| Heute | Letzte Einheit mit Kernaussage, Tipp und Vergleich mit den 5 gleichen Einheiten davor; laufende Woche mit Wochenzielen, Fokus und Rückblick; Etappen zu 10 km in 1 Stunde; Tendenz (Intensität 4×4, Regelmässigkeit, Ausdauer, Kraft) zum Aufklappen; Sync mit Garmin und Notion |
| Kalender | Monat mit allen Aktivitäten, Wochensummen, Pausen eintragen und löschen |
| Einstellungen | HFmax eintragen, Ziele nachsehen; Unterseite «Übungen zuordnen» |
| Laufen: Verlauf | «Werde ich besser?» als eine Aussage, je eine Karte für 4×4 (Tempo in den Belastungen) und langen Lauf (Zeit auf der Runde), letzte 10 Läufe mit Kurzurteil (alle auf Klick), eingeklappt: Strecken umbenennen, Abschnitte löschen. Routen werden automatisch erkannt |
| Laufen: 4×4 (`/laeufe/4x4`) | Tempo und Puls in den Belastungen, Intervall 1 bis 4 früher gegen heute, Minuten im Zielpuls, Abschnittszeiten (z. B. Anstieg), Auslaufen getrennt vom Training |
| Laufen: Langer Lauf (`/laeufe/lang`) | Zeit auf der Runde, Abstand zum Tempo für 10 km in 1 Stunde, Zeitverlust je Kilometer gegenüber dem Bestlauf, Anteil im Zielpuls |
| Laufen: Strecken | Rundläufe fürs 4×4 ab dem üblichen Startpunkt: Das 4×4 wird mit den eigenen Tempi auf jede bekannte Runde gelegt (nur Runden in der Länge der heutigen 4×4-Runde; Richtung und Einlaufen), Vorschlag nur bei deutlichem Vorteil gegenüber heute, Gelände und Tipp je Belastung, Karte mit nummerierten Belastungen und Laufrichtung |
| Lauf-Detail | Feedback mit Ampel und Tipp fürs nächste Mal, Karte (swisstopo), Höhenprofil, Pace und Puls entlang der Strecke, Vergleich mit einem anderen Lauf, Runden/Intervalle aus dem Garmin-Workout, Soll-Ist je Intervall gegen das 4×4 mit Hinweis auf Messfehler, Kilometerzeiten. Zwei Klicks ins Höhenprofil legen einen Abschnitt an |
| Kraft: Verlauf (`/kraft`) | Drei Fragen: richtig umgesetzt (vollständig, Puls steigt), besser geworden (Tendenz je Übung im aktuellen Plan), welcher Plan bringt mehr. Dazu Verlauf je Übung, Gewichte eintragen, letzte 10 Einheiten mit Kurzurteil (alle auf Klick) |
| Kraft: Einheit (`/kraft/…`) | Umsetzung (Intervalle, Pausen, Puls über die Runden), Einordnung der Wiederholungen und Tendenz, Tipp bei starkem Abfall, Blöcke mit Raster Runde × Übung, Zählfehler durchgestrichen, vorige Einheit mit denselben Übungen, Trainingsplan |
| Kraft: Pläne (`/kraft/plaene`) | Gleiche Übungen zwischen den Plänen direkt verglichen, Einsatz und Regelmässigkeit je Plan; Plan gegen Ist: Kraftpläne (Übungen gemacht, Runden, Trend, Übungen ausserhalb des Plans) und Laufpläne (Läufe pro Woche, Intervalle) |
| Einstellungen: Übungen zuordnen | Garmin-Übung einmal einer Notion-Übung zuordnen oder umbenennen |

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
src/lib/server/feedback.ts   Feedback pro Einheit, Tendenzen der Startseite, Wochenrückblick; Ampel-Schwellen in THRESHOLDS
src/lib/server/home.ts       Startseite: letzte Einheit mit Vergleich, laufende Woche
src/lib/server/goal-path.ts  Etappen zu 10 km in 1 Stunde, vergleichbare lange Läufe
src/lib/server/running.ts    Bereich «Laufen»: Tendenz für 4×4 und langen Lauf, Zeitverlust je Kilometer
src/lib/server/main-routes.ts  Hauptstrecken (4×4-Runde, lange Runde) und ihre Seiten
src/lib/charts.ts            Zeitachse, Minutenformat und Pausenbänder der Verlaufsgrafiken
src/lib/server/plan-compare.ts  Vergleich der Kraftpläne
src/lib/server/strength.ts   Krafteinheiten: Übungen nach Notion, Gewichte, Umsetzung, Tendenz je Übung
src/lib/server/loops-4x4.ts  4×4 auf die bekannten Runden ab Start legen und die flachste Variante finden (Annahmen in LOOP)
src/lib/trend.ts             Trend: Median der letzten k Werte gegen die k davor
src/lib/components/Info.svelte  ⓘ-Erklärung bei Grafiken
src/lib/server/targets.ts    Wochenziele (4×4, langer Lauf, Kraft) und Etappenziele
src/lib/server/notion.ts     Notion-Datenbanken generisch laden (Feldnamen aus dem Schema)
src/lib/server/notion-weights.ts  Gewichte nach Notion übertragen (einzige Stelle, die schreibt)
src/lib/server/notion-links.ts   Relationen auflösen, Trainingsplan per Datum finden
src/routes/                  SvelteKit-Seiten
```

Neu aufbauen: `data/training.db` löschen und erneut importieren. Die Rohdateien liegen unter `data/raw/`. Achtung: In der App eingetragene Gewichte und Pausen stehen nur in der Datenbank und gehen dabei verloren.

Zählfehler: Mehr als 2 Wiederholungen pro Sekunde, mehr als das Doppelte des Üblichen oder weniger als 40 % davon gelten als Zählfehler. Übungen, bei denen die Uhr oft falsch oder weniger als die Hälfte der Intervalle zählt, sind als «unzuverlässig» markiert und fliessen nicht in Vergleiche und Ampeln ein (`src/lib/server/queries.ts`).

### Bewertungsregeln

Alle Schwellen stehen an wenigen Stellen im Code, die Texte in der App werden daraus erzeugt:

- **4×4** (`src/lib/protocol-rules.ts`): Belastung bei 85–95 % HFmax, Erholung unter etwa 70 %. Erreicht ab 8 min im Zielbereich pro Einheit, teilweise ab 4 min. Ein Intervall gilt als zu locker, wenn der Puls in den letzten 2 Minuten weniger als die Hälfte der Zeit im Ziel war. Die Erholung soll mindestens 20 bpm tiefer liegen als die Belastung. Ist keine eigene HFmax eingetragen, wird sie aus dem höchsten Laufpuls geschätzt. Der Zielbereich gilt dann nur als Richtwert: keine rote Ampel, dafür der Vergleich von Tempo und Puls in den Belastungen mit dem Median der 12 4×4 davor auf derselben Strecke.
- **Ampeln** (`THRESHOLDS` in `src/lib/server/feedback.ts`): lockerer Lauf gut ab 70 % der Zeit im Zielpuls; Intensität gut, wenn 60 % der letzten 10 Einheiten im Ziel sind; Regelmässigkeit erfüllt ab 90 % des Wochenziels, Wochen mit 4 oder mehr Pausentagen zählen nicht; Ausdauer ab ±3 % Tempo pro Herzschlag, letzte 12 4×4 gegen die 12 davor. Dafür zählen nur Belastungen von 4 min ± 40 s, ohne Ein- und Auslaufen; einzelne Einheiten schwanken um etwa 4 %. Einheiten während und kurz nach Pausen zählen in den Tendenzen nicht.
- **Kraft** (`STRENGTH` in `src/lib/server/strength.ts`): *Umsetzung* vollständig ab 95 % der Intervalle, die mit diesem Plan üblich sind (häufigster Wert, ab 3 Einheiten); Puls steigend ab +10 bpm vom ersten zum letzten Drittel, wegen der Messung am Handgelenk nur ein Richtwert ohne rote Ampel. *Tendenz* je Übung im aktuellen Plan: Median der letzten bis zu 6 Einheiten gegen gleich viele davor (mindestens 3), ab ±8 %; ohne Pausen und die Tage danach. Mit eingetragenem Gewicht zählt Wiederholungen × kg; vor dem ersten Eintrag gilt dasselbe Gewicht. *Übungen* heissen wie in Notion. Braucht die Uhr denselben Namen zweimal pro Runde, gilt für die zweite Stelle die Reihenfolge im Notion-Plan. *Planvergleich*: Stand am Ende beider Pläne je gemeinsame Übung, sonst Einheiten pro Woche ohne Pausentage, Arbeitszeit und Puls; kein «bester» Plan. Wiederholungen werden nur bei gleicher Intervalldauer verglichen. Das sind Annahmen.
- **Werde ich besser?** (`THRESHOLDS.running`): 4×4 nach dem Tempo in den Belastungen, Median der letzten 12 Läufe gegen die 12 davor; ab 3 % klar, ab 1 % «zeichnet es sich ab». Nur Läufe mit allen vier Belastungen, weil diese an festen Stellen bergauf und bergab liegen; ohne Pausen und unsichere Pulsmessung. Langer Lauf nach der Zeit auf der Runde, letzte 4 gegen die 4 davor, nur Läufe mit üblicher Distanz (±3 %); ab 60 s klar, ab 20 s «zeichnet es sich ab». Das sind Annahmen.
- **Rundläufe fürs 4×4** (`LOOP` in `src/lib/server/loops-4x4.ts`): Start und Ziel ist der Ort, an dem die meisten Läufe innerhalb von 150 m beginnen; je Runde zählt der Median der jüngsten bis zu 12 Läufe, die dort beginnen und enden, die Linie auf der Karte kommt vom jüngsten. Tempi sind die Mediane der Garmin-Runden aus den 4×4-Läufen (Einlaufen, Belastung, Erholung; Auslaufen wie Einlaufen). Berücksichtigt werden nur Runden, die höchstens 25 % kürzer oder länger sind als die heutige 4×4-Runde, jeweils einmal herum. Geprüft werden beide Richtungen und 8–15 min Einlaufen in 30-s-Schritten, kürzer (ab 3 min) nur, wenn die Runde dafür zu kurz ist. Einen Vorschlag gibt es erst ab 20 m weniger Auf und Ab als heute: Aus einem einzelnen Lauf berechnet, schwankte der Unterschied zwischen den Richtungen von −34 bis +23 m. Gewählt wird die Variante mit dem wenigsten Auf und Ab in den vier Belastungen; ein Halt (mindestens 3 s unter 0,5 m/s) zählt wie 10 m, die Abweichung von 10 min Einlaufen fällt kaum ins Gewicht. Ab 3 % Steigung oder Gefälle zeigt die Seite einen Hinweis zum Tempo. Die Höhe wird über ±50 m geglättet. «So läufst du es heute» ist die 4×4-Runde mit 3 min Einlaufen. Das sind Annahmen.
- **Etappen zu 10 km in 1 Stunde** (`GOALS` in `src/lib/server/targets.ts`): 1. lange Runde in 3 von 4 aufeinanderfolgenden Läufen unter 1 Stunde, 2. Distanz auf 9, 9,5 und 10 km steigern ohne Zeitziel, 3. 10 km am Stück unter 1 Stunde. Langsamere Läufe während oder kurz nach einer Pause zählen nicht dagegen; eine erreichte Etappe bleibt erreicht. Das sind Annahmen.
- **Wochenziele** (`src/lib/server/targets.ts`): 3× 4×4, 1 langer Lauf, 3 Krafteinheiten. Eine Einheit wird über den Namen des Garmin-Workouts zugeordnet, nicht über den Text der Bewertung.
