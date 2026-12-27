<script lang="ts">
  // Zeit auf einem Abschnitt (z. B. einem Anstieg) über alle Läufe der Strecke
  import Plot from './Plot.svelte';
  import { monthAxis, pauseBands } from '$lib/charts';
  import { fmtDate, fmtDur, fmtNum } from '$lib/format';
  import { trend } from '$lib/trend';
  import type { SegmentResult } from '$lib/server/segments';
  import type { PauseRow, SegmentRow } from '$lib/types';

  interface Props { segment: SegmentRow & { results: SegmentResult[] }; pauses: PauseRow[]; note?: string | null; k?: number }
  let { segment, pauses, note = null, k = 12 }: Props = $props();
  const res = $derived(segment.results.map((r) => ({ ...r, date: new Date(r.start_time), local_date: r.start_time.slice(0, 10) })));
  const best = $derived(res.length ? res.reduce((a, b) => (b.s < a.s ? b : a)) : null);
  const t = $derived(trend(res.map((r) => r.s), k));
</script>

<section class="panel">
  <h2>{segment.name}{#if t}: {Math.abs(t.delta) < 3 ? 'gleich schnell' : `${Math.round(Math.abs(t.delta))} s ${t.delta < 0 ? 'schneller' : 'langsamer'}`}{/if}</h2>
  {#if best}
    <p class="muted small">km {fmtNum(segment.start_km, 2)}–{fmtNum(segment.end_km, 2)}{t ? ` · letzte ${t.n} Läufe ${fmtDur(t.last)}, die ${t.n} davor ${fmtDur(t.prev)}` : ''} · Bestzeit {fmtDur(best.s)} am {fmtDate(best.start_time)}</p>
    <Plot height={180} make={(w, P) => ({
      marginLeft: 44, x: monthAxis, y: { label: null, grid: true, ticks: 4, tickFormat: (s) => fmtDur(s) },
      marks: [...pauseBands(P, pauses, res), P.dot(res, { x: 'date', y: 's', fill: 'var(--accent)', fillOpacity: 0.45, r: 2.5 }), P.lineY(res, P.windowY({ k: 7 }, { x: 'date', y: 's', stroke: 'var(--accent)', strokeWidth: 2.5 })),
        P.tip(res, P.pointerX({ x: 'date', y: 's', title: (d) => `${fmtDate(d.start_time)}\n${fmtDur(d.s)} · Ø Puls ${fmtNum(d.avg_hr)}` }))]
    })} />
    {#if note}<p class="muted small">{note}</p>{/if}
  {:else}<p class="muted small">In keinem Lauf gefunden.</p>{/if}
</section>
