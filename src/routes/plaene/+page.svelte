<script lang="ts">
  import { goto } from '$app/navigation';
  import Plot from '$lib/components/Plot.svelte';
  import { fmtDate, fmtTime, fmtNum, fmtDelta, fmtDur, fmtKm } from '$lib/format';
  import Info from '$lib/components/Info.svelte';
  import { PROTOCOL_TEXT } from '$lib/protocol-rules';
  import type { PageProps } from './$types';
  let { data }: PageProps = $props();
  const L = (e: string): string => data.labels?.[e]?.label ?? e;
  const hasZone = $derived(data.mode === 'run' && data.runs.some((r) => r.zone));
  const has4x4 = $derived(data.mode === 'run' && data.runs.some((r) => r.p4x4));
  // Wochen mit 4 und mehr Pausentagen zählen nicht in den Schnitt
  const activeWeeks = $derived((data.mode === 'run' ? data.weeks : []).filter((w) => w.pd < 4));
  const avgPerWeek = $derived(activeWeeks.length ? activeWeeks.reduce((s, w) => s + w.n, 0) / activeWeeks.length : 0);
  const share = (n: number): number => (data.mode === 'strength' && data.total ? n / data.total : 0);
  const cmp = $derived(data.mode === 'strength' ? data.compare : null);
  const pctS = (v: number | null): string => (v == null ? '–' : `${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(Math.round(v * 100))} %`);
  const cmpTitle = $derived(!cmp?.ranked.length || !cmp.best ? 'Kraftpläne im Vergleich'
    : cmp.ranked.length === 1 ? `Kraftpläne im Vergleich: nur ${cmp.ranked[0].title} hat genug Einheiten`
    : `Am schnellsten vorwärts: ${cmp.best.title} (${pctS(cmp.best.per4w)} Wiederholungen pro 4 Wochen)`);
  const doneCount = $derived(data.mode === 'strength' ? data.tracked.filter((e) => e.sessions > 0).length : 0);
</script>

<main class="page">
  <div class="row">
    <h1>Plan gegen Ist</h1>
    {#if data.plans.length}
      <select id="plan" value={data.sel?.id} onchange={(e) => goto(`?id=${e.currentTarget.value}`, { noScroll: true })}>
        <optgroup label="Kraft">{#each data.plans.filter((p) => p.kind === 'strength') as p}<option value={p.id}>{p.title} · {p.range.start.slice(0, 7)} · {p.sessions} Einheiten</option>{/each}</optgroup>
        <optgroup label="Laufen">{#each data.plans.filter((p) => p.kind === 'run') as p}<option value={p.id}>{p.title} · {p.sessions} Läufe</option>{/each}</optgroup>
      </select>
    {/if}
  </div>

  {#if data.mode === 'none'}
    <div class="empty">Keine Trainingspläne aus Notion. Starte „Neue Aktivitäten holen“ in der Übersicht oder <code>pnpm run sync:notion</code>.</div>
  {:else if data.mode === 'run'}
    <section class="kpis">
      <div class="kpi"><b>{data.runs.length}</b><span>Läufe mit passendem Garmin-Workout seit {data.sel.range.start}</span></div>
      <div class="kpi"><b>{fmtNum(avgPerWeek, 1)}</b><span>Läufe pro Woche im Schnitt{data.weeks.length > activeWeeks.length ? `, ohne ${data.weeks.length - activeWeeks.length} Pausenwoche(n)` : ''}</span></div>
      <div class="kpi"><b>{data.runs[0] ? fmtDate(data.runs[0].start_time) : '–'}</b><span>zuletzt</span></div>
      <div class="kpi"><b><a href={data.sel.url} target="_blank" rel="noreferrer">{data.sel.title}</a></b><span>in Notion öffnen{#if data.variations[0]?.reps}{' · '}Vorgabe {data.variations[0].reps}{/if}</span></div>
    </section>
    <section class="panel">
      <h2>Läufe pro Woche</h2>
      <Plot height={200} make={(w, P) => ({
        x: { type: 'band', label: null, tickFormat: (d) => new Date(d).toLocaleDateString('de-CH', { day: 'numeric', month: 'short' }), ticks: data.weeks.filter((_, i) => i % 4 === 0).map((d) => d.week) },
        y: { label: 'Läufe', grid: true, ticks: Array.from({ length: Math.max(1, ...data.weeks.map((d) => d.n)) + 1 }, (_, i) => i), tickFormat: 'd' },
        marks: [P.barY(data.weeks.filter((d) => d.pd), { x: 'week', y: () => Math.max(1, ...data.weeks.map((x) => x.n)), fill: 'var(--pause)', fillOpacity: 0.15 }), P.barY(data.weeks, { x: 'week', y: 'n', fill: (d) => (d.pd >= 4 ? 'var(--pause)' : 'var(--accent)'), tip: true, title: (d) => `Woche ab ${d.week}: ${d.n} Läufe${d.pd ? ` · ${d.pd} Pausentage` : ''}` }), P.ruleY([0])]
      })} />
    </section>
    <section class="panel">
      <h2>Läufe</h2>
      <p class="muted small">Zugeordnet über den Namen des Garmin-Workouts. Intervalle und Verlauf je Intervall findest du auf der Seite der Route.</p>
      <div class="tablewrap"><table>
        <thead><tr><th>Datum</th><th>Workout</th><th class="num">Dauer</th><th class="num">Distanz</th><th class="num">Ø Puls</th><th class="num">Intervalle</th><th class="num">Ø Puls Belastung</th>{#if hasZone}<th class="num">Im Zielpuls</th>{/if}{#if has4x4}<th class="num" title="Zeit über {PROTOCOL_TEXT.workLow} HFmax, Soll mindestens {PROTOCOL_TEXT.goodMin}">4×4</th>{/if}</tr></thead>
        <tbody>
          {#each data.runs as r}
            <tr class="link" onclick={() => (location.href = `/laeufe/${r.id}`)}>
              <td>{fmtDate(r.start_time)} <span class="muted small">{fmtTime(r.start_time)}</span></td><td class="small">{r.workout}</td>
              <td class="num">{fmtDur(r.duration_s)}</td><td class="num">{fmtKm(r.distance_m)} km</td><td class="num">{fmtNum(r.avg_hr)}</td>
              <td class="num">{r.intervals > 1 ? r.intervals : ''}</td><td class="num">{r.intervals > 1 ? fmtNum(r.work_hr) : ''}</td>
              {#if hasZone}<td class="num">{r.zone ? `${Math.round((r.zone.share ?? 0) * 100)} %` : ''}</td>{/if}
              {#if has4x4}<td class="num {r.p4x4?.flagged ? '' : r.p4x4?.verdict === 'erreicht' ? 'delta-good' : r.p4x4?.verdict === 'zu locker' ? 'delta-bad' : ''}" title={r.p4x4?.flagged ? 'Puls passt nicht zum Tempo, Messung prüfen' : r.p4x4?.verdict}>{r.p4x4 ? `${fmtDur(r.p4x4.zoneS)}${r.p4x4.flagged ? ' ⚠' : ''}` : ''}</td>{/if}
            </tr>
          {/each}
        </tbody>
      </table></div>
    </section>
  {:else}
    {#if cmp?.plans.length}
      <section class="panel">
        <h2>{cmpTitle} <Info><p>Die Pläne enthalten verschiedene Übungen. Darum vergleicht die App nicht die absolute Zahl der Wiederholungen, sondern den <b>Fortschritt innerhalb des Plans</b>: Ø der ersten 3 Einheiten gegen die letzten 3, je Übung. «Fortschritt» ist der Median über alle Übungen.</p><p><b>Pro 4 Wochen</b> rechnet den Fortschritt auf ein gleiches Zeitfenster um. Grundlage ist der Abstand zwischen den ersten und den letzten Einheiten jeder Übung. So sind kurze und lange Pläne vergleichbar, und die Rangfolge im Titel richtet sich danach. Zu Beginn eines Plans geht es meist schneller voran als später. Kurze Pläne wirken darum pro 4 Wochen leicht besser.</p><p>Als «besser» oder «schlechter» zählt eine Übung erst ab ±10 %. Weniger ist normale Schwankung. Unzuverlässig gezählte Übungen und Zählfehler sind ausgelassen.</p><p>Vorsicht beim Deuten: Spätere Pläne starten auf höherem Niveau und steigern sich darum oft langsamer. Auch Jahreszeit, Ferien und Krankheit spielen mit. Unter 8 Einheiten sagt der Vergleich wenig.</p></Info></h2>
        <p class="muted small">↑ mehr Fortschritt pro 4 Wochen ist besser · Klick auf einen Plan zeigt seine Übungen</p>
        <div class="tablewrap"><table>
          <thead><tr><th>Plan</th><th>Zeitraum</th><th class="num">Einheiten</th><th class="num">pro Woche</th><th class="num">Fortschritt gesamt</th><th class="num">pro 4 Wochen</th><th class="num">Übungen besser / gleich / schlechter</th><th></th></tr></thead>
          <tbody>
            {#each cmp.plans as p}
              <tr class="link" class:sel={p.id === data.sel.id} onclick={() => goto(`?id=${p.id}`, { noScroll: true })}>
                <td><b>{p.title}</b></td>
                <td class="small">{fmtDate(p.firstDate)} – {fmtDate(p.lastDate)}</td>
                <td class="num">{p.n}</td>
                <td class="num">{fmtNum(p.perWeek, 1)}</td>
                <td class="num">{pctS(p.progress)} <span class="muted small">in {fmtNum((new Date(p.lastDate).getTime() - new Date(p.firstDate).getTime()) / 6048e5 + 1, 0)} Wo.</span></td>
                <td class="num {!p.enough || p.per4w == null ? '' : p.per4w >= 0.03 ? 'delta-good' : p.per4w <= -0.03 ? 'delta-bad' : ''}"><b>{pctS(p.per4w)}</b></td>
                <td class="num"><span class="delta-good">{p.up}</span> / {p.exercises.length - p.up - p.down} / <span class="delta-bad">{p.down}</span></td>
                <td>{#if !p.enough}<span class="chip warn">wenig Daten</span>{/if}</td>
              </tr>
            {/each}
          </tbody>
        </table></div>
        {#if cmp.shared.length}
          <details class="small">
            <summary>Übungen, die in mehreren Plänen vorkommen ({cmp.shared.length})</summary>
            <p class="muted">Ø Wiederholungen pro Intervall am Anfang → Ende des Plans. So siehst du, ob eine Übung im neueren Plan auf höherem Niveau weiterging.</p>
            <div class="tablewrap"><table>
              <thead><tr><th>Übung</th>{#each cmp.plans as p}<th class="num">{p.title}</th>{/each}</tr></thead>
              <tbody>
                {#each cmp.shared as x}
                  <tr><td>{x.label}</td>
                    {#each cmp.plans as p}
                      {@const e = x.plans[p.id]}
                      <td class="num">{#if e}{fmtNum(e.first, 1)} → {fmtNum(e.last, 1)} <span class={e.ratio >= 1.1 ? 'delta-good' : e.ratio <= 0.9 ? 'delta-bad' : 'muted'}>({pctS(e.ratio - 1)})</span>{:else}<span class="muted">–</span>{/if}</td>
                    {/each}
                  </tr>
                {/each}
              </tbody>
            </table></div>
          </details>
        {/if}
      </section>
    {/if}

    <section class="kpis">
      <div class="kpi"><b>{data.total}</b><span>Einheiten mit diesem Plan{#if data.firstDate} ({data.firstDate} bis {data.lastDate}){/if}</span></div>
      <div class="kpi"><b>{doneCount} / {data.tracked.length}</b><span>geplante Übungen mindestens einmal gemacht</span></div>
      <div class="kpi"><b>{data.extra.length}</b><span>Übungen gemacht, die nicht im Plan stehen</span></div>
      <div class="kpi"><b><a href={data.sel.url} target="_blank" rel="noreferrer">{data.sel.title}</a></b><span>in Notion öffnen</span></div>
    </section>

    {#if !data.total}<div class="empty">Zu diesem Plan gibt es keine Tabata-Einheiten von der Uhr.</div>{/if}

    <section class="panel">
      <h2>Geplante Übungen</h2>
      <p class="muted small">Wie oft jede Übung in den Einheiten dieses Plans vorkam. Eine Einheit gehört zum Plan, wenn das Garmin-Workout dessen Nummer trägt (z. B. „Tabata #15“), sonst über das Datum. Trend: Ø Wiederholungen der zweiten Hälfte gegenüber der ersten, ohne Zählfehler.
        Fehlt eine Übung, obwohl du sie machst, ist sie vermutlich noch nicht <a href="/uebungen">zugeordnet</a>.</p>
      <div class="tablewrap"><table>
        <thead><tr><th>Übung</th><th>Art</th><th class="num">Sätze</th><th>Gemacht</th><th class="num">Zuletzt</th><th class="num">Ø Wdh.</th><th class="num">Trend</th></tr></thead>
        <tbody>
          {#each data.tracked as e}
            <tr class:dim={!e.sessions}>
              <td><a href={e.url} target="_blank" rel="noreferrer">{e.title}</a>{#if e.garmin.length}<br /><span class="muted small">Uhr: {e.garmin.map((g) => data.labels[g]?.garmin ?? g).join(', ')}</span>{/if}</td>
              <td class="small">{e.mode ?? ''}</td>
              <td class="num">{e.sets ?? ''}</td>
              <td><div class="bar"><span style:width="{share(e.sessions) * 100}%"></span></div><span class="small num">{e.sessions} / {data.total}</span></td>
              <td class="num">{e.last ? fmtDate(e.last) : 'nie'}</td>
              <td class="num">{fmtNum(e.avg, 1)}</td>
              <td class="num {e.trend == null ? '' : e.trend > 0.3 ? 'delta-good' : e.trend < -0.3 ? 'delta-bad' : ''}">{e.trend != null ? fmtDelta(e.trend, 1) : ''}</td>
            </tr>
          {/each}
        </tbody>
      </table></div>
    </section>

    <section class="grid2">
      <div class="panel">
        <h2>Gemacht, aber nicht im Plan</h2>
        {#if data.extra.length}
          <table>
            <thead><tr><th>Übung (Uhr)</th><th class="num">Einheiten</th><th></th></tr></thead>
            <tbody>{#each data.extra as x}<tr><td>{L(x.exercise)}</td><td class="num">{x.sessions}</td><td class="small">{#if !x.mapped}<a href="/uebungen">zuordnen</a>{:else}<span class="muted">anderer Plan</span>{/if}</td></tr>{/each}</tbody>
          </table>
        {:else}<p class="muted small">Alles, was die Uhr erfasst hat, steht im Plan.</p>{/if}
      </div>
      <div class="panel">
        <h2>Nicht von der Uhr erfasst</h2>
        <p class="muted small">Aufwärmen, Massage und Faszienrolle speichert die Uhr nicht als Sätze.</p>
        <ul class="small">{#each data.untracked as e}<li><a href={e.url} target="_blank" rel="noreferrer">{e.title}</a> <span class="muted">· {e.mode}</span></li>{/each}</ul>
      </div>
    </section>
  {/if}
</main>

<style>
  tr.sel td { background: var(--soft); }
  tr.dim td { color: var(--muted); }
  .bar { width: 120px; height: 6px; background: var(--soft); border-radius: 3px; overflow: hidden; display: inline-block; vertical-align: middle; margin-right: 8px; }
  .bar span { display: block; height: 100%; background: var(--accent); }
  ul { margin: 0; padding-left: 18px; display: grid; gap: 2px; }
</style>
