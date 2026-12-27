<script lang="ts">
  import Info from '$lib/components/Info.svelte';
  import Plot from '$lib/components/Plot.svelte';
  import SegmentTrend from '$lib/components/SegmentTrend.svelte';
  import { fmtMin, monthAxis, pauseBands } from '$lib/charts';
  import { fmtDate, fmtDelta, fmtDur, fmtNum, fmtPace } from '$lib/format';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
  const runs = $derived(data.runs.map((r) => ({ ...r, date: new Date(r.start_time), min: r.duration_s / 60, speed: r.distance_m / r.duration_s, pace: r.duration_s / 60 / (r.distance_m / 1000) })));
  const same = $derived(runs.filter((r) => r.comparable));

  const goalSpeed = $derived(data.goal.distanceM / data.goal.targetS), goalPace = $derived(1000 / goalSpeed / 60);
  const fastest = $derived(runs.reduce((a, b) => (b.speed > a.speed ? b : a)));
  const gap = $derived(Math.round(1000 / fastest.speed - 1000 / goalSpeed));

  // Kilometer mit dem grössten Verlust gegenüber dem Bestlauf, zusammen mindestens die Hälfte der verlorenen Zeit
  const lost = $derived((data.losses?.rows ?? []).filter((r) => r.lossS > 0));
  const lostSum = $derived(lost.reduce((s, r) => s + r.lossS, 0));
  const worst = $derived.by(() => {
    const out: typeof lost = [];
    for (const r of [...lost].sort((a, b) => b.lossS - a.lossS)) { if (out.reduce((s, x) => s + x.lossS, 0) >= lostSum / 2) break; out.push(r); }
    return out.sort((a, b) => a.km - b.km);
  });
  const kmList = $derived(worst.length > 1 ? `${worst.slice(0, -1).map((r) => r.km).join(', ')} und ${worst[worst.length - 1].km}` : String(worst[0]?.km ?? ''));
  const maxLoss = $derived(Math.max(1, ...(data.losses?.rows ?? []).map((r) => Math.abs(r.lossS))));

  const zones = $derived(data.zones.map((z) => ({ ...z, date: new Date(z.start_time), local_date: z.start_time.slice(0, 10), share: (z.zone.share ?? 0) * 100 })));
  const zoneLast = $derived(zones.slice(-data.runsForZone).reduce((s, z) => s + z.share, 0) / Math.max(1, Math.min(data.runsForZone, zones.length)));
</script>

<main class="page">
  <div>
    <p class="small"><a href="/laeufe">← Laufen</a></p>
    <h1>Langer Lauf: {data.progress?.headline ?? 'noch keine Tendenz'}</h1>
    {#if data.progress}<p class="muted">{data.progress.compare} {data.progress.note}</p>{/if}
  </div>

  <section class="grid2">
    <div class="panel">
      <h2>Zeit auf der Runde <Info><p>Nur Läufe mit der üblichen Distanz (±3 %), damit die Zeiten vergleichbar sind. Violett: Pausen.</p><p>Verglichen wird der Median der letzten 4 Läufe mit den 4 davor. Langsame Läufe während oder kurz nach einer Pause zählen nicht.</p></Info></h2>
      <p class="muted small">↓ schneller · grün: unter 1 Stunde</p>
      <Plot height={240} make={(w, P) => ({
        marginLeft: 54, x: monthAxis, y: { label: null, grid: true, tickFormat: fmtMin },
        marks: [...pauseBands(P, data.pauses, same), P.ruleY([data.targetS / 60], { stroke: 'var(--good)', strokeDasharray: '4 3' }),
          P.lineY(same, { x: 'date', y: 'min', stroke: 'var(--line)', strokeWidth: 1.5 }), P.dot(same, { x: 'date', y: 'min', fill: (d) => (d.ok ? 'var(--good)' : 'var(--accent)'), r: 4 }),
          P.tip(same, P.pointerX({ x: 'date', y: 'min', title: (d) => `${fmtDate(d.start_time)}\n${fmtDur(d.duration_s)} · Ø ${fmtNum(d.avg_hr)} bpm` }))]
      })} />
    </div>
    <div class="panel">
      <h2>{gap > 0 ? `Noch ${fmtDur(gap)} min pro km bis ${data.goal.label}` : `Tempo für ${data.goal.label} erreicht`} <Info><p>Für {data.goal.label} brauchst du {fmtPace(goalSpeed)}/km. Verglichen wird mit deinem schnellsten langen Lauf.</p><p>Deine Runde ist hügelig. Auf flacher Strecke bist du bei gleicher Anstrengung schneller, der Abstand ist dort also kleiner.</p></Info></h2>
      <p class="muted small">Tempo in min pro km · ↑ schneller · gestrichelt: {fmtPace(goalSpeed)}</p>
      <Plot height={240} make={(w, P) => ({
        marginLeft: 44, x: monthAxis, y: { label: null, grid: true, reverse: true, tickFormat: fmtMin },
        marks: [...pauseBands(P, data.pauses, runs), P.ruleY([goalPace], { stroke: 'var(--good)', strokeDasharray: '4 3' }), P.dot(runs, { x: 'date', y: 'pace', fill: 'var(--accent)', r: 4 }),
          P.tip(runs, P.pointerX({ x: 'date', y: 'pace', title: (d) => `${fmtDate(d.start_time)}\n${fmtPace(d.speed)}/km auf ${fmtNum(d.distance_m / 1000, 1)} km` }))]
      })} />
      <p class="small">Dein schnellster langer Lauf: {fmtPace(fastest.speed)}/km. Das Ziel ist langfristig, der nächste Schritt ist die Runde stabil unter 1 Stunde.</p>
    </div>
  </section>

  {#if data.losses}
    {@const l = data.losses}
    <section class="panel">
      <h2>{worst.length ? `Am meisten Zeit verlierst du auf Kilometer ${kmList}` : 'So schnell wie dein Bestlauf auf jedem Kilometer'} <Info><p>Median der letzten {l.runs} Läufe gegen deinen <a href="/laeufe/{l.bestId}">Bestlauf vom {fmtDate(l.bestDate)}</a> ({fmtDur(l.bestS)}).</p><p>Das angebrochene Stück am Schluss ist nicht dabei.</p></Info></h2>
      <p class="muted small">Sekunden pro Kilometer gegenüber deinem Bestlauf vom {fmtDate(l.bestDate)}, Median der letzten {l.runs} anderen Läufe</p>
      <ol class="km">
        {#each l.rows as r (r.km)}
          <li class:hot={worst.includes(r)}>
            <span>km {r.km}</span><span class="muted small">{fmtDelta(Math.round(r.climbM), 0, ' m')}</span>
            <span class="track"><span class="bar" class:gain={r.lossS < 0} style:width="{(Math.abs(r.lossS) / maxLoss) * 100}%"></span></span>
            <span class="val">{fmtDelta(Math.round(r.lossS), 0, ' s')}</span>
          </li>
        {/each}
      </ol>
      <p class="muted small">Meter: Höhenunterschied vom Anfang zum Ende des Kilometers.</p>
    </section>
  {/if}

  {#if zones.length}
    <section class="panel">
      <h2>Zuletzt {Math.round(zoneLast)} % der Zeit im Zielpuls{zoneLast >= data.zoneGood ? '' : `, Ziel ${data.zoneGood} %`} <Info><p>Anteil der Zeit in der Pulsvorgabe aus dem Garmin-Workout (zuletzt {zones[zones.length - 1].zone.low}–{zones[zones.length - 1].zone.high} bpm). Der Titel zeigt den Schnitt der letzten {data.runsForZone} Läufe.</p><p>Bei langen Läufen gilt: lieber im Bereich bleiben als schneller laufen.</p></Info></h2>
      <p class="muted small">Prozent der Laufzeit · gestrichelt: {data.zoneGood} %</p>
      <Plot height={200} make={(w, P) => ({
        marginLeft: 36, x: monthAxis, y: { label: null, grid: true, domain: [0, 100] },
        marks: [...pauseBands(P, data.pauses, zones), P.ruleY([data.zoneGood], { stroke: 'var(--good)', strokeDasharray: '4 3' }), P.ruleX(zones, { x: 'date', y: 'share', stroke: (d) => (d.share >= data.zoneGood ? 'var(--good)' : 'var(--muted)'), strokeWidth: 6 }),
          P.tip(zones, P.pointerX({ x: 'date', y: 'share', title: (d) => `${fmtDate(d.start_time)}\n${Math.round(d.share)} % im Bereich ${d.zone.low}–${d.zone.high}\n${fmtDur(d.zone.below)} darunter · ${fmtDur(d.zone.above)} darüber` }))]
      })} />
    </section>
  {/if}

  {#each data.segments as seg (seg.id)}<SegmentTrend segment={seg} pauses={data.pauses} k={data.runsForZone} />{/each}
</main>

<style>
  .km { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; font-size: 14px; }
  .km li { display: grid; grid-template-columns: 48px 56px minmax(0, 1fr) 56px; gap: 10px; align-items: center; }
  .track { height: 14px; } .bar { display: block; height: 100%; border-radius: 0 3px 3px 0; background: var(--muted); opacity: .5; }
  .hot .bar { background: var(--accent-2); opacity: 1; } .hot { font-weight: 600; } .bar.gain { background: var(--good); opacity: 1; }
  .val { text-align: right; font-variant-numeric: tabular-nums; }
</style>
