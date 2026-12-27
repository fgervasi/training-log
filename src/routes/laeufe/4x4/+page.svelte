<script lang="ts">
  import Info from '$lib/components/Info.svelte';
  import Plot from '$lib/components/Plot.svelte';
  import SegmentTrend from '$lib/components/SegmentTrend.svelte';
  import { fmtMin, monthAxis, pauseBands } from '$lib/charts';
  import { fmtDate, fmtDelta, fmtDur, fmtNum, fmtPace, paceMin } from '$lib/format';
  import { PROTOCOL, PROTOCOL_TEXT } from '$lib/protocol-rules';
  import { median } from '$lib/trend';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
  const COOL = 20;   // so viele Läufe zeigt das Auslaufen
  const runs = $derived(data.runs.map((r) => ({ ...r, date: new Date(r.start_time) })));
  const efforts = $derived(runs.flatMap((r) => (r.effort ? [{ ...r, pace: paceMin(r.effort.speed)!, speed: r.effort.speed, hr: r.effort.hr }] : [])));
  const clean = $derived(efforts.filter((r) => !r.flagged));
  const own = $derived(!!data.hrMax?.own);
  const lo = $derived(runs[runs.length - 1].lo), hi = $derived(runs[runs.length - 1].hi);
  const hrMin = $derived(Math.min(lo, ...clean.map((r) => r.hr)) - 5);

  const LABEL = $derived({ erreicht: 'erreicht', teilweise: 'teilweise', 'zu locker': own ? 'zu locker' : 'unter dem Richtwert' });
  const zone = $derived(runs.map((r) => ({ ...r, min: r.zoneS / 60, result: r.flagged ? 'Messung unsicher' : LABEL[r.verdict] })));
  const last10 = $derived(zone.slice(-10).filter((r) => !r.flagged));
  const reached = $derived(last10.filter((r) => r.verdict === 'erreicht').length);

  const ended = $derived(runs.flatMap((r) => (r.cooldownS == null ? [] : [{ ...r, cooldownS: r.cooldownS }])));
  const cool = $derived(ended.slice(-COOL).flatMap((r) => [{ ...r, min: r.trainingS / 60, part: 'Training' }, { ...r, min: r.cooldownS / 60, part: 'Auslaufen' }]).map((r) => ({ ...r, key: String(r.id) })));
  const coolNow = $derived(median(ended.slice(-6).map((r) => r.cooldownS))), coolBefore = $derived(median(ended.slice(-12, -6).map((r) => r.cooldownS)));
  const dayOf = $derived(new Map(runs.map((r) => [String(r.id), r.date.toLocaleDateString('de-CH', { day: 'numeric', month: 'numeric', timeZone: 'Europe/Zurich' })])));
  const dPace = (a: number | null, b: number | null): number | null => (a && b ? Math.round(1000 / b - 1000 / a) : null);
  const segNote = (seg: (typeof data.segments)[number]): string | null => ((median(seg.results.map((r) => r.s)) ?? 0) > PROTOCOL.lapMaxS ? 'Zweites Mass neben dem Tempo: Der Abschnitt dauert länger als eine Belastung und enthält darum auch ein Stück Erholung.' : null);
</script>

<main class="page">
  <div>
    <p class="small"><a href="/laeufe">← Laufen</a></p>
    <h1>4×4: {data.progress?.headline ?? 'noch keine Tendenz'}</h1>
    {#if data.progress}<p class="muted">{data.progress.compare} {data.progress.note}</p>{/if}
  </div>

  <section class="grid2">
    <div class="panel">
      <h2>Tempo in den Belastungen <Info><p>Schnitt der vier Belastungen, ohne Ein- und Auslaufen. Punkte: einzelne Läufe, Linie: Schnitt über 7 Läufe, violett: Pausen.</p><p>Verglichen wird der Median der letzten {data.compared} Läufe mit den {data.compared} davor, ohne Läufe während und kurz nach Pausen und ohne unsichere Pulsmessung. Ab 3 % gilt der Unterschied als klar.</p></Info></h2>
      <p class="muted small">min pro km · ↑ schneller</p>
      <Plot height={240} make={(w, P) => ({
        marginLeft: 44, x: monthAxis, y: { label: null, grid: true, reverse: true, tickFormat: fmtMin },
        marks: [...pauseBands(P, data.pauses, efforts), P.dot(efforts, { x: 'date', y: 'pace', fill: 'var(--accent)', fillOpacity: 0.45, r: 2.5 }),
          P.lineY(efforts, P.windowY({ k: 7 }, { x: 'date', y: 'pace', stroke: 'var(--accent)', strokeWidth: 2.5 })),
          P.tip(efforts, P.pointerX({ x: 'date', y: 'pace', title: (d) => `${fmtDate(d.start_time)}\n${fmtPace(d.speed)}/km · Ø ${fmtNum(d.hr)} bpm` }))]
      })} />
    </div>
    <div class="panel">
      <h2>Puls in den Belastungen <Info><p>Schnitt der vier Belastungen. Grünes Band: {PROTOCOL_TEXT.workRange} HFmax ({lo}–{hi} bpm).{own ? '' : ' Deine HFmax ist geschätzt, darum ist das Band nur ein Richtwert.'}</p><p>Läufe mit unsicherer Pulsmessung fehlen hier.</p></Info></h2>
      <p class="muted small">bpm · grünes Band: {own ? 'Ziel' : 'Richtwert'}</p>
      <Plot height={240} make={(w, P) => ({
        marginLeft: 44, x: monthAxis, y: { label: null, grid: true, domain: [hrMin, hi + 5] },
        marks: [P.rectY([{ y1: lo, y2: hi }], { y1: 'y1', y2: 'y2', fill: 'var(--good)', fillOpacity: 0.15 }), ...pauseBands(P, data.pauses, clean),
          P.dot(clean, { x: 'date', y: 'hr', fill: 'var(--accent-2)', fillOpacity: 0.5, r: 2.5 }),
          P.lineY(clean, P.windowY({ k: 7 }, { x: 'date', y: 'hr', stroke: 'var(--accent-2)', strokeWidth: 2.5 })),
          P.tip(clean, P.pointerX({ x: 'date', y: 'hr', title: (d) => `${fmtDate(d.start_time)}\nØ ${fmtNum(d.hr)} bpm · ${fmtPace(d.speed)}/km` }))]
      })} />
    </div>
  </section>

  {#if data.perInterval.length}
    <section class="panel">
      <h2>Intervall 1 bis 4: früher gegen heute</h2>
      <p class="muted small">Median der letzten {data.compared} Läufe gegen die {data.compared} davor. Jedes Intervall liegt immer etwa am gleichen Ort, darum nur mit sich selbst vergleichen.</p>
      <div class="tablewrap"><table>
        <thead><tr><th>Intervall</th><th class="num">Tempo davor</th><th class="num">Tempo heute</th><th class="num">Unterschied</th><th class="num">Puls davor</th><th class="num">Puls heute</th></tr></thead>
        <tbody>
          {#each data.perInterval as iv (iv.n)}
            {@const d = dPace(iv.speed0, iv.speed1)}
            <tr><td>{iv.n}{iv.slope ? ` · ${iv.slope}` : ''}</td><td class="num">{fmtPace(iv.speed0)}</td><td class="num">{fmtPace(iv.speed1)}</td>
              <td class="num {d == null || Math.abs(d) < 3 ? '' : d < 0 ? 'delta-good' : 'delta-bad'}">{fmtDelta(d, 0, ' s/km')}</td><td class="num">{fmtNum(iv.hr0)}</td><td class="num">{fmtNum(iv.hr1)}</td></tr>
          {/each}
        </tbody>
      </table></div>
    </section>
  {/if}

  <section class="panel">
    <h2>{own ? 'Ziel' : 'Richtwert'} erreicht in {reached} der letzten {last10.length} Einheiten <Info><p>Beim norwegischen 4×4 liegt der Puls in der Belastung bei {PROTOCOL_TEXT.workRange} HFmax. Er braucht 1–2 Minuten zum Ansteigen. Darum gelten {PROTOCOL_TEXT.goodMin} pro Einheit als erreicht.</p><p>«Messung unsicher»: Der Puls passt nicht zum Tempo. Solche Einheiten zählen nicht.</p><p>Die HFmax trägst du in den <a href="/einstellungen">Einstellungen</a> ein.</p></Info></h2>
    <p class="muted small">Minuten im Zielpuls (über {lo} bpm) pro Einheit · gestrichelt: {PROTOCOL_TEXT.goodMin}</p>
    <Plot height={200} make={(w, P) => ({
      marginLeft: 36, x: monthAxis, y: { label: null, grid: true },
      color: { domain: [...Object.values(LABEL), 'Messung unsicher'], range: ['var(--good)', 'var(--muted)', own ? 'var(--bad)' : '#c9a227', 'var(--accent-2)'], legend: true },
      marks: [...pauseBands(P, data.pauses, zone), P.ruleY([PROTOCOL.goodS / 60], { stroke: 'var(--good)', strokeDasharray: '4 3' }), P.ruleX(zone, { x: 'date', y: 'min', stroke: 'result', strokeWidth: w < 600 ? 2 : 4 }),
        P.tip(zone, P.pointerX({ x: 'date', y: 'min', title: (d) => `${fmtDate(d.start_time)}\n${fmtDur(d.zoneS)} im Zielpuls · ${d.result}` }))]
    })} />
  </section>

  {#each data.segments as seg (seg.id)}<SegmentTrend segment={seg} pauses={data.pauses} note={segNote(seg)} />{/each}

  {#if ended.length}<section class="panel">
    <h2>Auslaufen zuletzt {fmtDur(coolNow)} min{coolBefore != null ? `, davor ${fmtDur(coolBefore)}` : ''}</h2>
    <p class="muted small">Minuten pro Lauf, letzte {Math.min(COOL, ended.length)} Läufe mit vollständigem Workout. Das Auslaufen ist Erholung und zählt nicht in die Tendenz.</p>
    <Plot height={200} make={(w, P) => ({
      marginLeft: 36, x: { type: 'band', label: null, domain: [...new Set(cool.map((d) => d.key))], tickFormat: (k, i) => (w < 600 && i % 4 ? '' : (dayOf.get(k) ?? '')) }, y: { label: null, grid: true },
      color: { domain: ['Training', 'Auslaufen'], range: ['var(--line)', 'var(--accent)'], legend: true },
      marks: [P.barY(cool, { x: 'key', y: 'min', fill: 'part', order: ['Training', 'Auslaufen'], title: (d) => `${fmtDate(d.start_time)}\n${d.part} ${fmtDur(d.min * 60)}`, tip: true })]
    })} />
  </section>{/if}
</main>
