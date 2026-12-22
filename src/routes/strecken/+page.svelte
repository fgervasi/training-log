<script lang="ts">
  import RunMap, { type Track } from '$lib/components/RunMap.svelte';
  import Info from '$lib/components/Info.svelte';
  import { fmtDur, fmtKm, fmtNum, fmtPace } from '$lib/format';
  import { PROTOCOL_TEXT } from '$lib/protocol-rules';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  type Plan = NonNullable<typeof data.today>;
  // «Heute» zuerst als Vergleich, dann die Vorschläge
  const options = $derived<{ plan: Plan; label: string }[]>([
    ...(data.today ? [{ plan: data.today, label: 'So läufst du es heute' }] : []),
    ...data.plans.map((p, i) => ({ plan: p, label: `Vorschlag ${i + 1}` }))
  ]);
  let selKey = $state<string | null>(null);
  const sel = $derived(options.find((o) => o.plan.key === selKey)?.plan ?? data.plans[0] ?? data.today ?? null);
  const home = $derived<[number, number] | null>(data.home ? [data.home.lon, data.home.lat] : null);
  const tracks = $derived<Track[]>(sel ? [
    { id: `loop-${sel.key}`, color: '#9aa7b0', coords: sel.coords },
    { id: `start-${sel.key}`, color: '#2f8f6a', coords: sel.startCoords },
    ...sel.intervals.map((iv) => ({ id: `iv-${sel.key}-${iv.n}`, color: '#1f6f9f', coords: iv.coords }))
  ] : []);
  const focus = $derived(sel ? [...sel.coords, ...(home ? [home] : [])] : null);

  const best = $derived(data.plans[0] ?? null);
  // erst runden, dann das Vorzeichen bestimmen (sonst «−0,0 %»)
  const pctSigned = (v: number): string => { const r = Math.round(v * 1000) / 10; return `${r > 0 ? '+' : r < 0 ? '−' : '±'}${fmtNum(Math.abs(r), 1)} %`; };
  function hint(grade: number): string {
    if (grade <= -data.rules.steepGrade) return 'bergab: Puls bleibt tiefer, hier bewusst schneller laufen';
    if (grade >= data.rules.steepGrade) return 'bergauf: Puls steigt schneller, Tempo darf sinken';
    return '';
  }
  const direction = (p: Plan): string => (p.reversed ? 'in Gegenrichtung' : 'in derselben Richtung wie zuletzt');
  const min = (s: number): string => `${Math.round(s / 60)} min`;
</script>

<main class="page">
  <div>
    <h1>Rundläufe fürs 4×4 <Info label="Wie die Vorschläge entstehen">
      <p>Die App legt das 4×4 auf jede deiner Runden, die am Start beginnen und enden: Einlaufen, 4 × 4 min Belastung, dazwischen 3 min locker, dann auslaufen bis nach Hause.</p>
      <p>Berücksichtigt werden nur Runden, die höchstens {Math.round(data.rules.lengthTolerance * 100)} % kürzer oder länger sind als deine heutige 4×4-Runde, jeweils einmal herum. Die App probiert beide Richtungen und {data.rules.warm.minS / 60}–{data.rules.warm.maxS / 60} min Einlaufen; ist die Runde dafür zu kurz, auch weniger. Gewählt wird die Variante, bei der die vier Belastungen am wenigsten Auf und Ab haben.</p>
      <p>Tempi{data.paces.measured ? ' aus deinen 4×4-Läufen (Median)' : ' (Annahme, keine 4×4-Runden vorhanden)'}: Einlaufen {fmtPace(data.paces.warm)}/km, Belastung {fmtPace(data.paces.work)}/km, Erholung {fmtPace(data.paces.rec)}/km. Läufst du die Belastung schneller, wird sie länger und rutscht etwas weiter.</p>
      <p>Die Höhe kommt vom Barometer der Uhr und schwankt um einige Meter. Kleine Unterschiede sind darum nicht aussagekräftig.</p>
    </Info></h1>
    {#if data.home}<p class="muted">Start und Ziel: dein üblicher Startpunkt ({data.home.runs} von {data.home.of} Läufen beginnen dort, auf der Karte als Punkt). Ziel der Belastung: {PROTOCOL_TEXT.workRange} HFmax.</p>{/if}
  </div>

  {#if !options.length}
    <div class="empty">Keine Runde gefunden, die am Start beginnt und endet und lang genug fürs 4×4 ist.</div>
  {:else}
    {#if data.today}
      <p class="note">
        {#if !best}
          In dieser Länge kennt die App nur deine heutige 4×4-Runde. Ihre vier Belastungen haben zusammen {fmtNum(data.today.upDown)} m Auf und Ab. Läufst du eine neue Runde einmal ab Start, erscheint sie hier mit Bewertung.
        {:else if data.today.upDown - best.upDown >= 10}
          Vorschlag 1 hat {fmtNum(data.today.upDown - best.upDown)} m weniger Auf und Ab in den Belastungen als heute{best.warmS !== data.today.warmS ? ` und ${min(best.warmS)} Einlaufen statt ${min(data.today.warmS)}` : ''}.
        {:else}
          Keine deiner Runden in dieser Länge hat deutlich flachere Belastungen als heute ({fmtNum(data.today.upDown)} m Auf und Ab).
        {/if}
      </p>
    {/if}

    <div class="tabs" role="group" aria-label="Variante wählen">
      {#each options as o}<button class:on={o.plan === sel} aria-pressed={o.plan === sel} onclick={() => (selKey = o.plan.key)}>{o.label}</button>{/each}
    </div>

    {#if sel}
      <section class="grid2">
        <div class="panel">
          <RunMap {tracks} marker={home} {focus} />
          <p class="muted small">Punkt: Start und Ziel. Grün: die ersten {data.rules.startMarkM} m, also die Laufrichtung. Blau: die vier Belastungen. Grau: Einlaufen, Erholung, Auslaufen.</p>
        </div>
        <div class="panel">
          <h2>{sel.routeName} · {sel.kind}</h2>
          <p>
            {sel.laps > 1 ? `${sel.laps} Runden à ${fmtKm(sel.lapM)} km` : `Eine Runde, ${fmtKm(sel.lapM)} km`}, {direction(sel)}.
            {min(sel.warmS)} einlaufen{sel.warmShort ? ' (kurz)' : ''}, dann 4 × 4 min, {sel.coolS < 60 ? 'danach bist du gleich zu Hause, kein Auslaufen' : `auslaufen etwa ${min(sel.coolS)}`}.
          </p>
          <section class="kpis">
            <div class="kpi"><b>{fmtKm(sel.totalM)} km</b><span>insgesamt</span></div>
            <div class="kpi"><b>{fmtDur(sel.totalS)}</b><span>Dauer etwa</span></div>
            <div class="kpi"><b>{fmtNum(sel.upDown)} m</b><span>Auf und Ab in den Belastungen</span></div>
          </section>
          <div class="tablewrap"><table>
            <thead><tr><th>Belastung</th><th class="num">ab km</th><th class="num">Auf/Ab</th><th class="num">Steigung</th></tr></thead>
            <tbody>
              {#each sel.intervals as iv}
                {@const note = [hint(iv.grade), iv.stops ? `${iv.stops} ${iv.stops === 1 ? 'Halt' : 'Halte'}` : ''].filter(Boolean).join(' · ')}
                <tr class:noted={!!note}>
                  <td>{iv.n}</td>
                  <td class="num">{fmtKm(iv.fromM)}</td>
                  <td class="num">{fmtNum(iv.upDown)} m</td>
                  <td class="num">{pctSigned(iv.grade)}</td>
                </tr>
                {#if note}<tr class="note-row"><td colspan="4" class="small muted">{note}</td></tr>{/if}
              {/each}
            </tbody>
          </table></div>
        </div>
      </section>
    {/if}
  {/if}
</main>

<style>
  .note { background: var(--soft); padding: 10px 12px; border-radius: 8px; font-size: 14px; }
  .tabs button { min-height: 36px; }
  /* drei Kennzahlen ohne leere Zelle in der Kachelreihe */
  .kpis { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  tr.noted td { border-bottom: none; }
  tr.note-row td { padding-top: 0; }
</style>
