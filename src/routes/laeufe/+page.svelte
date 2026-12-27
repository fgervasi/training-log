<script lang="ts">
  // Übersicht «Laufen»: Werde ich besser? Je eine Aussage zu 4×4 und langem Lauf, darunter alle Läufe
  import { enhance } from '$app/forms';
  import Plot from '$lib/components/Plot.svelte';
  import { fmtMin, monthAxis, pauseBands } from '$lib/charts';
  import { fmtDate, fmtDur, fmtKm, fmtPace, paceMin } from '$lib/format';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
  const intervals = $derived(data.intervalPoints.map((r) => ({ ...r, date: new Date(r.start_time), pace: paceMin(r.speed)! })));
  const longs = $derived(data.longPoints.map((r) => ({ ...r, date: new Date(r.start_time), min: r.duration_s / 60 })));
</script>

<main class="page">
  <div>
    <h1>Laufen</h1>
    {#if data.total}<p class="muted small q">Werde ich besser?</p><p class="lead">{data.headline}</p>{/if}
  </div>

  {#if !data.total}
    <div class="empty">Noch keine Läufe importiert.</div>
  {:else}
    <section class="grid2">
      {#if intervals.length}
        <article class="panel">
          <p class="muted small">4×4 · {intervals.length} Läufe</p>
          <h2>{data.interval?.headline ?? 'Noch zu wenige Läufe für eine Tendenz'}</h2>
          {#if data.interval}<p class="muted small">{data.interval.compare}</p>{/if}
          <p class="small">Tempo in den Belastungen, min pro km <span class="muted">· ↑ schneller</span></p>
          <Plot height={200} make={(w, P) => ({
            marginLeft: 44, x: monthAxis, y: { label: null, grid: true, reverse: true, tickFormat: fmtMin, ticks: 4 },
            marks: [...pauseBands(P, data.pauses, intervals), P.dot(intervals, { x: 'date', y: 'pace', fill: 'var(--accent)', fillOpacity: 0.45, r: 2.5 }),
              P.lineY(intervals, P.windowY({ k: 7 }, { x: 'date', y: 'pace', stroke: 'var(--accent)', strokeWidth: 2.5 })),
              P.tip(intervals, P.pointerX({ x: 'date', y: 'pace', title: (d) => `${fmtDate(d.start_time)}\n${fmtPace(d.speed)}/km` }))]
          })} />
          {#if data.interval}<p class="small">{data.interval.note}</p>{/if}
          <p class="small"><a href="/laeufe/4x4">Details zum 4×4</a></p>
        </article>
      {/if}
      {#if longs.length}
        <article class="panel">
          <p class="muted small">Langer Lauf · {longs.length} vergleichbare Läufe</p>
          <h2>{data.long?.headline ?? 'Noch zu wenige Läufe für eine Tendenz'}</h2>
          {#if data.long}<p class="muted small">{data.long.compare}</p>{/if}
          <p class="small">Zeit auf der Runde <span class="muted">· ↓ schneller</span></p>
          <Plot height={200} make={(w, P) => ({
            marginLeft: 54, x: monthAxis, y: { label: null, grid: true, tickFormat: fmtMin, ticks: 4 },
            marks: [...pauseBands(P, data.pauses, longs), P.ruleY([data.targetS / 60], { stroke: 'var(--good)', strokeDasharray: '4 3' }),
              P.text([data.targetS / 60], { y: (d) => d, frameAnchor: 'left', text: () => 'Ziel 1 Stunde', dx: 4, dy: -8, fill: 'var(--good)', fontSize: 11 }),
              P.dot(longs, { x: 'date', y: 'min', fill: (d) => (d.ok ? 'var(--good)' : 'var(--accent)'), r: 4 }),
              P.tip(longs, P.pointerX({ x: 'date', y: 'min', title: (d) => `${fmtDate(d.start_time)}\n${fmtDur(d.duration_s)}` }))]
          })} />
          {#if data.long}<p class="small">{data.long.note}</p>{/if}
          <p class="small"><a href="/laeufe/lang">Details zum langen Lauf</a></p>
        </article>
      {/if}
    </section>

    <section class="panel">
      <h2>{data.all ? 'Alle Läufe' : 'Letzte Läufe'}</h2>
      <ul class="runs">
        {#each data.runs as r (r.id)}
          <li><a href="/laeufe/{r.id}">
            <span class="date">{fmtDate(r.start_time)}{#if r.pause}{' '}<span class="chip pausechip" title="Zählt nicht in die Tendenz">{r.pause}</span>{/if}</span>
            <span>{r.kind} <span class="muted small">{fmtKm(r.distance_m)} km</span></span>
            <span class="val">{r.value}</span>
            <span class="muted small note {r.status}"><span class="lt" aria-hidden="true"></span>{r.note}</span>
          </a></li>
        {/each}
      </ul>
      {#if !data.all && data.total > data.runs.length}<p class="small"><a href="?alle" data-sveltekit-noscroll>Alle {data.total} Läufe anzeigen</a></p>{/if}
      <p class="muted small">Beim 4×4 steht das Tempo in den Belastungen, bei den anderen Läufen die Gesamtzeit. «–» heisst: nicht alle vier Belastungen gelaufen, darum nicht vergleichbar.</p>
    </section>

    <details class="panel manage">
      <summary>Verwalten: Strecken und Abschnitte</summary>
      {#if form && 'error' in form}<p class="small delta-bad" role="alert">{form.error}</p>{/if}
      <h3>Strecken</h3>
      {#each data.routes as r (r.id)}
        <div class="item">
          <form method="POST" action="?/rename" use:enhance>
            <input type="hidden" name="id" value={r.id} />
            <input type="text" name="name" value={r.name} aria-label="Name der Strecke {r.name}" required />
            <button class="btn ghost">Umbenennen</button>
          </form>
          <span class="muted small">{r.n} {r.n === 1 ? 'Lauf' : 'Läufe'}</span>
          {#if !r.auto_name}<form method="POST" action="?/autoName" use:enhance><input type="hidden" name="id" value={r.id} /><button class="btn ghost">Name aus Notion</button></form>{/if}
        </div>
      {/each}
      <h3>Abschnitte</h3>
      {#each data.segments as s (s.id)}
        <div class="item">
          <span>{s.name} <span class="muted small">{s.route}</span></span>
          <form method="POST" action="?/deleteSegment" use:enhance={({ cancel }) => { if (!confirm(`Abschnitt «${s.name}» löschen?`)) cancel(); }}><input type="hidden" name="id" value={s.id} /><button class="btn ghost">Löschen</button></form>
        </div>
      {:else}<p class="muted small">Noch keine Abschnitte. Öffne einen Lauf und setze im Höhenprofil mit zwei Klicks Anfang und Ende.</p>{/each}
    </details>
  {/if}
</main>

<style>
  .q { margin-top: 8px; } .lead { font-size: 24px; font-weight: 650; line-height: 1.25; text-wrap: balance; }
  .good { --c: var(--good); } .mid { --c: #c9a227; } .bad { --c: var(--bad); } .unsure { --c: var(--accent-2); } .info { --c: var(--accent); }
  .lt { flex: none; width: 8px; height: 8px; border-radius: 50%; background: var(--c); margin-top: 6px; }
  .runs { list-style: none; margin: 0; padding: 0; }
  .runs a { display: grid; grid-template-columns: 230px 170px 80px minmax(0, 1fr); gap: 4px 12px; align-items: baseline; padding: 10px 0; border-top: 1px solid var(--line); color: var(--fg); }
  .runs a:hover { background: var(--soft); text-decoration: none; }
  .val { font-variant-numeric: tabular-nums; font-weight: 600; text-align: right; }
  .note { display: flex; gap: 8px; }
  .manage summary { cursor: pointer; font-size: 14px; }
  .manage:not([open]) { gap: 0; }
  .manage { grid-template-columns: minmax(0, 1fr); } .manage h3 { margin-top: 12px; }
  .item { display: flex; flex-wrap: wrap; gap: 8px 12px; align-items: center; margin-top: 8px; } .item form { display: flex; flex-wrap: wrap; gap: 8px; max-width: 100%; } .item input[type=text] { width: 320px; }
  @media (max-width: 760px) {
    .lead { font-size: 20px; }
    .runs a { grid-template-columns: minmax(0, 1fr) auto; } .date { grid-column: 1 / -1; font-weight: 600; } .note { grid-column: 1 / -1; }
  }
</style>
