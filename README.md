# Training Log

Läufe und Tabata-Einheiten aus Garmin vergleichen, ergänzt um Trainingsplan und Übungen aus Notion.
Läuft nur lokal auf dem Mac. Alle Daten liegen in `data/` (nicht im Repo).

## Setup

```bash
npm install
cp .env.example .env        # NOTION_API_KEY eintragen (z. B. derselbe wie in notion-hub)
```

Node 20.6 oder neuer. Mit pnpm geht es genauso (`pnpm install`): Die nötige Freigabe für die native SQLite-Datei steht in `pnpm-workspace.yaml` (`allowBuilds`).

## Daten holen

```bash
# Garmin: ZIP, Ordner oder einzelne .fit-Dateien. Bereits importierte Dateien werden übersprungen.
npm run import -- ~/Downloads/<garmin-export>/DI_CONNECT/DI-Connect-Uploaded-Files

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
| Lauf-Detail | Feedback mit Ampel und Tipp fürs nächste Mal, Karte (swisstopo), Höhenprofil, Pace und Puls entlang der Strecke, Vergleich mit einem anderen Lauf, Runden/Intervalle aus dem Garmin-Workout, Soll-Ist je Intervall gegen das 4×4 mit Hinweis auf Messfehler, Kilometerzeiten. Zwei Klicks ins Höhenprofil legen einen Abschnitt an |
| Tabata | Wiederholungen pro Intervall je Übung über die Zeit, Programme, alle Einheiten |
| Tabata-Detail | Feedback: Wiederholungen je Übung gegen das letzte Mal, Tipp bei starkem Abfall, Blöcke mit Raster Runde × Übung, Zählfehler durchgestrichen, Vergleich mit der vorigen Einheit desselben Programms, Puls pro Intervall, Eintrag aus dem Notion-Trainingsplan |
| Pläne | Kraftpläne im Vergleich (Fortschritt innerhalb des Plans, erste 3 gegen letzte 3 Einheiten je Übung), Plan gegen Ist: Kraftpläne (Übungen gemacht, Trend, Übungen ausserhalb des Plans) und Laufpläne (Läufe pro Woche, Intervalle, Zielpuls) |
| Übungen | Garmin-Übung einmal einer Notion-Übung zuordnen oder umbenennen |

## Aufbau

```
scripts/import.js            Garmin-Import (CLI)
scripts/sync-notion.js       Notion-Sync (CLI)
src/lib/server/db.js         SQLite-Schema (data/training.db)
src/lib/server/fit.js        FIT lesen (@garmin/fitsdk), Runden/Positionen der Tabata-Sätze
src/lib/server/routes-detect.js  Läufe per Rasterzellen-Überlappung einer Route zuordnen
src/lib/server/protocol.js   Vergleich mit dem norwegischen 4×4 (85–95 % HFmax), Plausibilität der Pulsmessung
src/lib/server/feedback.js   Feedback pro Einheit und Karten der Startseite
src/lib/server/plan-compare.js  Vergleich der Kraftpläne
src/lib/trend.js             Trend für Aussage-Titel (letzte 6 gegen die 6 davor)
src/lib/components/Info.svelte  ⓘ-Erklärung bei Grafiken
src/lib/server/targets.js    Wochenziele (4×4, langer Lauf, Kraft) für die Regelmässigkeit
src/lib/server/notion.js     Notion-Datenbanken generisch laden (Feldnamen aus dem Schema)
src/lib/server/notion-links.js   Relationen auflösen, Trainingsplan per Datum finden
src/routes/                  SvelteKit-Seiten
```

Neu aufbauen: `data/training.db` löschen und erneut importieren. Die Rohdateien liegen unter `data/raw/`.

Zählfehler: Mehr als 2 Wiederholungen pro Sekunde, mehr als das Doppelte des Üblichen oder weniger als 40 % davon gelten als Zählfehler. Übungen, bei denen die Uhr oft falsch zählt, sind als «unzuverlässig» markiert und fliessen nicht in Vergleiche und Ampeln ein (`src/lib/server/queries.js`).
