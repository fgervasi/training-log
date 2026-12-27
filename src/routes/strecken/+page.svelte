<script lang="ts">
  import RunMap, { type MapLabel, type Track } from '$lib/components/RunMap.svelte';
  import Info from '$lib/components/Info.svelte';
  import { fmtDur, fmtKm, fmtNum, fmtPace } from '$lib/format';
  import { PROTOCOL_TEXT } from '$lib/protocol-rules';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  const OFFSET = 4;   // Hin- und Rückweg nebeneinander zeichnen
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
    { id: `loop-${sel.key}`, color: '#9aa7b0', coords: sel.coords, offset: OFFSET },
    ...sel.intervals.map((iv) => ({ id: `iv-${sel.key}-${iv.n}`, color: '#1f6f9f', coords: iv.coords, offset: OFFSET }))
  ] : []);
  /** Laufrichtung an Punkt i, Grad ab Norden */
  function heading(c: [number, number][], i: number): number {
    const a = c[Math.max(0, i - 4)], b = c[Math.min(c.length - 1, i + 4)];
    return (Math.atan2((b[0] - a[0]) * Math.cos((a[1] * Math.PI) / 180), b[1] - a[1]) * 180) / Math.PI;
  }
  const labels = $derived<MapLabel[]>((sel?.intervals ?? []).flatMap((iv) => {
    const at = Math.floor(iv.coords.length * 0.7);   // hinter der Mitte, dort liegt auf dem Rückweg die nächste Nummer
    return [{ kind: 'number' as const, text: String(iv.n), coord: iv.coords[0], angle: heading(iv.coords, 0) }, { kind: 'arrow' as const, text: '▲', coord: iv.coords[at], angle: heading(iv.coords, at) }];
  }));
  const focus = $derived(sel ? [...sel.coords, ...(home ? [home] : [])] : null);

  const best = $derived(data.plans[0] ?? null);
  // erst runden, dann das Vorzeichen bestimmen (sonst «−0,0 %»)
  const pctSigned = (v: number): string => { const r = Math.round(v * 1000) / 10; return `${r > 0 ? '+' : r < 0 ? '−' : '±'}${fmtNum(Math.abs(r), 1)} %`; };
  type Leg = Plan['intervals'][number];
  /** Gelände in Worten: überwiegt das Auf und Ab, ist die mittlere Steigung allein irreführend */
  function terrain(iv: Leg): string {
    const net = iv.grade * (iv.toM - iv.fromM), way = iv.grade >= 0.01 ? 'bergauf' : iv.grade <= -0.01 ? 'bergab' : '';
    if (Math.abs(net) < iv.upDown / 2) return `auf und ab${way ? `, eher ${way}` : ''}`;
    return way || 'flach';
  }
  function advice(iv: Leg): string {
    if (iv.grade <= -data.rules.steepGrade) return 'Bewusst schneller laufen, sonst bleibt der Puls zu tief.';
    if (iv.grade >= data.rules.steepGrade) return 'Das Tempo darf sinken, der Puls steigt hier von selbst.';
    return iv.grade < 0 ? 'Zügig bleiben, nicht rollen lassen.' : 'Gleichmässig zügig laufen.';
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
      <p>Die Höhe kommt vom Barometer der Uhr und schwankt von Lauf zu Lauf. Darum zählt der Median mehrerer Läufe, und einen Vorschlag gibt es erst ab {data.rules.minGainM} m weniger Auf und Ab als heute.</p>
    </Info></h1>
    {#if data.home}<p class="muted">Start und Ziel: dein üblicher Startpunkt ({data.home.runs} von {data.home.of} Läufen beginnen dort, auf der Karte als Punkt). Ziel der Belastung: {PROTOCOL_TEXT.workRange} HFmax.</p>{/if}
  </div>

  {#if !options.length}
    <div class="empty">Keine Runde gefunden, die am Start beginnt und endet und lang genug fürs 4×4 ist.</div>
  {:else}
    {#if data.today}
      <p class="note">
        {#if best}
          {options.length > 2 ? 'Die Vorschläge haben' : 'Der Vorschlag hat'} deutlich weniger Auf und Ab in den Belastungen: {fmtNum(best.upDown)} statt {fmtNum(data.today.upDown)} m{best.warmS !== data.today.warmS ? `, mit ${min(best.warmS)} statt ${min(data.today.warmS)} Einlaufen` : ''}.
        {:else}
          <b>Bleib bei deiner Runde.</b> Keine andere Richtung, Einlaufzeit oder bekannte Runde ist in den Belastungen deutlich flacher. Läufst du einmal eine neue Runde ab Start, vergleicht die App sie hier.
        {/if}
      </p>
    {/if}

    {#if options.length > 1}
      <div class="tabs" role="group" aria-label="Variante wählen">
        {#each options as o}<button class:on={o.plan === sel} aria-pressed={o.plan === sel} onclick={() => (selKey = o.plan.key)}>{o.label}</button>{/each}
      </div>
    {/if}

    {#if sel}
      <section class="grid2">
        <div class="panel">
          <RunMap {tracks} {labels} marker={home} {focus} />
          <p class="muted small">Lauf vom Punkt aus den Nummern nach. <b>Blau</b>: Belastung, die Nummer steht am Anfang, der Pfeil zeigt die Laufrichtung. <b>Grau</b>: Einlaufen, Erholung, Auslaufen. Wo du hin und zurück denselben Weg läufst, liegen zwei Linien nebeneinander.</p>
        </div>
        <div class="panel">
          <h2>{sel === data.today ? 'So läufst du es heute' : `${sel.routeName}, ${direction(sel)}`}</h2>
          <p>
            {min(sel.warmS)} einlaufen, dann viermal 4 min Belastung mit 3 min Erholung dazwischen, {sel.coolS < 60 ? 'danach bist du gleich zu Hause' : `nach der letzten Belastung noch etwa ${min(sel.coolS)} bis nach Hause`}.
          </p>
          <section class="kpis">
            <div class="kpi"><b>{fmtKm(sel.totalM)} km</b><span>insgesamt</span></div>
            <div class="kpi"><b>{fmtDur(sel.totalS)}</b><span>Dauer etwa</span></div>
            <div class="kpi"><b>{fmtNum(sel.upDown)} m</b><span>Auf und Ab in den Belastungen</span></div>
          </section>
          <div class="tablewrap"><table>
            <thead><tr><th>Belastung</th><th>Gelände</th><th class="num">ab km</th><th class="num">Steigung</th></tr></thead>
            <tbody>
              {#each sel.intervals as iv (iv.n)}
                <tr class="noted"><td><span class="no">{iv.n}</span></td><td>{terrain(iv)}</td><td class="num">{fmtNum(iv.fromM / 1000, 1)}</td><td class="num">{pctSigned(iv.grade)}</td></tr>
                <tr class="note-row"><td></td><td colspan="3" class="small muted">{advice(iv)}{iv.stops ? ` ${iv.stops} ${iv.stops === 1 ? 'Halt' : 'Halte'} auf diesem Stück.` : ''}</td></tr>
              {/each}
            </tbody>
          </table></div>
          <p class="muted small">Steigung vom Anfang zum Ende der Belastung, Median aus {sel.runs} {sel.runs === 1 ? 'Lauf' : 'Läufen'}.</p>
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
  .no { display: inline-grid; place-items: center; width: 22px; height: 22px; border-radius: 50%; background: var(--fg); color: var(--panel); font-weight: 700; font-size: 13px; }
  tr.noted td { border-bottom: none; }
  tr.note-row td { padding-top: 0; }
</style>
