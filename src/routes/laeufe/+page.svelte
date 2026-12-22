<script lang="ts">
  import Plot from '$lib/components/Plot.svelte';
  import { fmtDate, fmtTime, fmtDur, fmtKm, fmtPace, fmtNum, fmtDelta, paceMin } from '$lib/format';
  import HrMaxForm from '$lib/components/HrMaxForm.svelte';
  import Info from '$lib/components/Info.svelte';
  import { trend } from '$lib/trend';
  import { PROTOCOL, PROTOCOL_TEXT } from '$lib/protocol-rules';
  import type * as PlotLib from '@observablehq/plot';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
  const route = $derived(data.routes.find((r) => r.id === data.sel));
  // Pausen (krank, Ferien …) als graue Bänder in den Zeitverläufen, auf den Datenbereich beschnitten
  const pb = (P: typeof PlotLib): PlotLib.Markish[] => {
    if (!data.runs.length || !data.pauses?.length) return [];
    const lo = data.runs[0].local_date, hi = data.runs[data.runs.length - 1].local_date;
    const bands = data.pauses.filter((p) => p.end_date >= lo && p.start_date <= hi).map((p) => {
      const e = new Date((p.end_date > hi ? hi : p.end_date) + 'T23:59:00');
      return { ...p, x1: new Date((p.start_date < lo ? lo : p.start_date) + 'T00:00:00'), x2: e };
    });
    return bands.length ? [P.rectX(bands, { x1: 'x1', x2: 'x2', fill: 'var(--pause)', fillOpacity: 0.16 })] : [];
  };
  const runs = $derived(data.runs.map((r) => ({
    ...r,
    date: new Date(r.start_time),
    min: (r.duration_s ?? 0) / 60,
    pace: paceMin(r.avg_speed),
    // Meter pro Herzschlag: Tempo (m/min) geteilt durch Ø-Puls. Höher = effizienter.
    eff: r.avg_speed && r.avg_hr ? (r.avg_speed * 60) / r.avg_hr : null
  })));
  const best = $derived(runs.length ? runs.reduce((a, b) => ((a.duration_s ?? Infinity) < (b.duration_s ?? Infinity) ? a : b)) : null);
  let editing = $state(false);

  // Intervalle: Verlauf je Belastungsintervall, Vergleich erste vs. letzte 6 Läufe
  const iv = $derived(data.intervals.map((r) => ({ ...r, date: new Date(r.start_time), pace: paceMin(r.avg_speed), Intervall: `Intervall ${r.n}` })));
  const ivTable = $derived.by(() => {
    const ns = [...new Set(iv.map((r) => r.n))].sort((a, b) => a - b);
    const avg = (rows: typeof iv, k: 'avg_hr' | 'avg_speed'): number | null => (rows.length ? rows.reduce((s, r) => s + (r[k] ?? 0), 0) / rows.length : null);
    return ns.map((n) => {
      const rows = iv.filter((r) => r.n === n);
      const first = rows.slice(0, 6), last = rows.slice(-6);
      return { n, hr0: avg(first, 'avg_hr'), hr1: avg(last, 'avg_hr'), sp0: avg(first, 'avg_speed'), sp1: avg(last, 'avg_speed') };
    });
  });
  const zs = $derived(data.zones.map((z) => ({ ...z, date: new Date(z.start_time), share: (z.zone.share ?? 0) * 100 })));
  // Vergleich mit dem norwegischen 4×4: Minuten im Zielbereich pro Einheit
  const pv = $derived(data.protocol.map((p) => ({ ...p, date: new Date(p.start_time), min: p.check.zoneS / 60, flagged: p.check.flags.length > 0,
    Bewertung: p.check.flags.length ? 'Messung unsicher' : p.check.verdict })));
  const pvLast = $derived(pv.slice(-10));
  const pvCount = (v: string): number => pvLast.filter((p) => p.Bewertung === v).length;
  // Aussage-Titel: letzte 6 Läufe gegen die 6 davor
  const tTime = $derived(trend(runs.map((r) => r.duration_s)));
  const tEff = $derived(trend(runs.map((r) => r.eff)));
  const bestS = $derived(best?.duration_s ?? null);
  const timeTitle = $derived(data.goalS && bestS != null ? (bestS <= data.goalS ? `Ziel erreicht: Bestzeit ${fmtDur(bestS)}` : `Noch ${fmtDur(bestS - data.goalS)} bis unter ${fmtDur(data.goalS)} (Bestzeit ${fmtDur(bestS)})`)
    : !tTime ? 'Zeit auf dieser Strecke'
    : Math.abs(tTime.delta) < 10 ? `Zeit auf dieser Strecke: gleich wie zuvor (zuletzt ${fmtDur(tTime.last)})`
    : `Zeit auf dieser Strecke: ${fmtDur(Math.abs(tTime.delta))} ${tTime.delta < 0 ? 'schneller' : 'langsamer'} als zuvor`);
  const effTitle = $derived(!tEff || tEff.rel == null ? 'Ausdauer: Tempo pro Herzschlag'
    : Math.abs(tEff.rel) < 0.02 ? 'Ausdauer: unverändert'
    : `Ausdauer: ${tEff.rel > 0 ? 'besser' : 'schwächer'} (${tEff.rel > 0 ? '+' : '−'}${Math.round(Math.abs(tEff.rel) * 100)} % Tempo pro Herzschlag)`);

  // Intervalle: ein Wert pro Lauf (Ø aller Belastungsintervalle) statt einer Linie je Intervall
  const zoneLo = $derived(data.hrMax ? Math.round(data.hrMax.value * PROTOCOL.workLow) : null);
  const zoneHi = $derived(data.hrMax ? Math.round(data.hrMax.value * PROTOCOL.workHigh) : null);
  const ivRuns = $derived.by(() => {
    type IvRun = { id: number; date: Date; start_time: string; hr: number[]; sp: number[] };
    const m = new Map<number, IvRun>();
    for (const r of iv) { if (!m.has(r.id)) m.set(r.id, { id: r.id, date: r.date, start_time: r.start_time, hr: [], sp: [] }); const x = m.get(r.id)!; if (r.avg_hr) x.hr.push(r.avg_hr); if (r.avg_speed) x.sp.push(r.avg_speed); }
    const avg = (v: number[]): number | null => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null);
    return [...m.values()].map((x) => ({ ...x, avg_hr: avg(x.hr), avg_speed: avg(x.sp), pace: paceMin(avg(x.sp)) }));
  });
  // Läufe mit unsicherer Pulsmessung (siehe 4×4-Vergleich) nicht in den Titelwert einrechnen
  const flaggedIds = $derived(new Set(data.protocol.filter((p) => p.check.flags.length).map((p) => p.id)));
  const tIvHr = $derived(trend(ivRuns.filter((r) => !flaggedIds.has(r.id)).map((r) => r.avg_hr)));
  const tIvSp = $derived(trend(ivRuns.map((r) => r.avg_speed)));
  const ivTitle = $derived(!tIvHr ? 'Intervalle'
    : zoneLo && tIvHr.last < zoneLo ? `Belastungspuls Ø ${Math.round(tIvHr.last)} bpm: ${Math.round(zoneLo - tIvHr.last)} bpm unter dem Ziel`
    : zoneHi && tIvHr.last > zoneHi ? `Belastungspuls Ø ${Math.round(tIvHr.last)} bpm: über dem Ziel`
    : `Belastungspuls Ø ${Math.round(tIvHr.last)} bpm: im Ziel`);
  const zLast = $derived(zs.length ? zs.slice(-5).reduce((a, z) => a + z.share, 0) / Math.min(5, zs.length) : null);
  const fmtMin = (m: number): string => (m >= 60 ? fmtDur(m * 60) : `${Math.floor(m)}:${String(Math.round((m % 1) * 60)).padStart(2, '0')}`);
</script>

<main class="page">
  <div class="row">
    <h1>Läufe</h1>
    <nav class="tabs">
      {#each data.routes as r}
        <a href="?route={r.id}" class:on={r.id === data.sel}>{r.name} · {r.n}×</a>
      {/each}
    </nav>
  </div>

  {#if !route}
    <div class="empty">Noch keine Läufe importiert.</div>
  {:else}
    <div class="row">
      {#if editing}
        <form method="POST" action="?/rename" class="row" onsubmit={() => (editing = false)}>
          <input type="hidden" name="id" value={route.id} />
          <input type="text" id="route-name" name="name" value={route.name} aria-label="Routenname" />
          <button class="btn">Speichern</button>
          <button type="button" class="btn ghost" onclick={() => (editing = false)}>Abbrechen</button>
        </form>
      {:else}
        <h2>{route.name} <button class="btn ghost" onclick={() => (editing = true)}>Umbenennen</button></h2>
        {#if !route.auto_name}<form method="POST" action="?/autoName"><input type="hidden" name="id" value={route.id} /><button class="btn ghost" title="Name wieder aus dem Notion-Plan übernehmen">Name aus Notion</button></form>{/if}
      {/if}
      <span class="muted small">{route.n} Läufe · Ø {fmtKm(route.dist)} km{best ? ` · Bestzeit ${fmtDur(best.duration_s)} am ${fmtDate(best.start_time)}` : ''}</span>
    </div>

    <section class="grid2">
      <div class="panel">
        <h2>{timeTitle} <Info><p>Gesamtzeit pro Lauf auf dieser Strecke. Punkte: einzelne Läufe, dicke Linie: Schnitt über 7 Läufe, gestrichelt: Bestzeit.</p><p>«Zuvor» heisst: Median der letzten 6 Läufe gegen die 6 davor. Bei Intervallläufen hängt die Zeit stark davon ab, wie hart du die Belastung läufst.</p></Info></h2>
        <p class="muted small">↓ tiefer ist besser · Pace und Puls im Tooltip</p>
        <Plot height={240} make={(width, P) => ({
          marginLeft: 58,
          x: { type: 'utc', label: null },
          y: { label: 'Minuten', grid: true, tickFormat: fmtMin },
          marks: [...pb(P), 
            ...(data.goalS ? [P.ruleY([data.goalS / 60], { stroke: 'var(--accent-2)', strokeWidth: 1.5 }), P.text([{ y: data.goalS / 60 }], { y: 'y', frameAnchor: 'right', text: () => `Ziel ${fmtDur(data.goalS)}`, dy: -8, fill: 'var(--accent-2)', fontSize: 11 })] : []),
            ...(best ? [P.ruleY([best.min], { stroke: 'var(--good)', strokeDasharray: '4 3' }), P.text([best], { x: 'date', y: 'min', text: () => 'Bestzeit', dy: -8, fill: 'var(--good)', fontSize: 11 })] : []),
            P.dot(runs, { x: 'date', y: 'min', fill: 'var(--accent)', fillOpacity: 0.5, r: 2.5 }),
            P.lineY(runs, P.windowY({ k: 7 }, { x: 'date', y: 'min', stroke: 'var(--fg)', strokeOpacity: 0.35, strokeWidth: 3 })),
            P.tip(runs, P.pointerX({ x: 'date', y: 'min', title: (d) => `${fmtDate(d.start_time)}\nZeit ${fmtDur(d.duration_s)} · Pace ${fmtPace(d.avg_speed)}\nØ Puls ${fmtNum(d.avg_hr)} · max ${fmtNum(d.max_hr)}` }))
          ]
        })} />
      </div>
      <div class="panel">
        <h2>{effTitle} <Info><p><b>Tempo pro Herzschlag</b>: wie viele Meter du pro Herzschlag läufst (Tempo geteilt durch Ø-Puls).</p><p>Steigt der Wert, läufst du bei gleichem Puls schneller, oder gleich schnell mit tieferem Puls. Das ist das klarste Zeichen, dass die Ausdauer besser wird. Schwankungen von Lauf zu Lauf sind normal (Wetter, Schlaf, Müdigkeit), wichtig ist die Linie. Ab etwa +2 % ist es ein echter Fortschritt.</p></Info></h2>
        <p class="muted small">↑ höher ist besser · Linie: Schnitt über 7 Läufe</p>
        <Plot height={240} make={(width, P) => ({
          x: { type: 'utc', label: null },
          y: { label: 'Meter pro Herzschlag', grid: true, zero: false },
          marks: [...pb(P), 
            P.dot(runs.filter((d) => d.eff), { x: 'date', y: 'eff', fill: 'var(--accent-2)', fillOpacity: 0.5, r: 2.5 }),
            P.lineY(runs.filter((d) => d.eff), P.windowY({ k: 7 }, { x: 'date', y: 'eff', stroke: 'var(--accent-2)', strokeWidth: 2.5 })),
            P.tip(runs.filter((d) => d.eff), P.pointerX({ x: 'date', y: 'eff', title: (d) => `${fmtDate(d.start_time)}\n${d.eff.toFixed(2)} m pro Schlag\nPace ${fmtPace(d.avg_speed)} bei Ø ${fmtNum(d.avg_hr)} bpm` }))
          ]
        })} />
      </div>
    </section>

    {#if iv.length}
      <section class="panel">
        <h2>{ivTitle} <Info><p>Ein Punkt pro Lauf: Ø-Puls über alle Belastungsintervalle. Grünes Band: Zielbereich des 4×4 ({PROTOCOL_TEXT.workRange} HFmax{zoneLo ? `, ${zoneLo}–${zoneHi} bpm` : ''}).</p><p>Beim 4×4 soll der Puls in der Belastung im Band liegen. Darunter ist es eher ein Dauerlauf. Der Wert im Titel ist der Median der letzten 6 Läufe, ohne Läufe mit unsicherer Pulsmessung.</p><p>Rechts das Tempo in den Belastungen. Wird es bei gleichem Puls schneller, ist das Fortschritt.</p></Info></h2>
        <p class="muted small">Im grünen Band = richtig dosiert · Linie: Schnitt über 5 Läufe{tIvSp ? ` · Tempo in der Belastung zuletzt ${fmtPace(tIvSp.last)}/km` : ''}</p>
        <div class="grid2">
          <Plot height={240} make={(w, P) => ({
            marginLeft: 44, x: { type: 'utc', label: null }, y: { label: 'Ø Puls Belastung (bpm)', grid: true, zero: false, domain: zoneHi ? [Math.min(110, ...ivRuns.map((d) => d.avg_hr ?? 200)) - 5, zoneHi + 5] : undefined },
            marks: [...pb(P), 
              ...(zoneLo ? [P.rectY([{ y1: zoneLo, y2: zoneHi }], { y1: 'y1', y2: 'y2', fill: 'var(--good)', fillOpacity: 0.15 }), P.text([{ y: zoneHi }], { y: 'y', frameAnchor: 'left', text: () => 'Ziel 4×4', dx: 4, dy: 8, fill: 'var(--good)', fontSize: 11 })] : []),
              P.dot(ivRuns, { x: 'date', y: 'avg_hr', fill: 'var(--accent)', fillOpacity: 0.5, r: 2.5 }),
              P.lineY(ivRuns, P.windowY({ k: 5 }, { x: 'date', y: 'avg_hr', stroke: 'var(--accent)', strokeWidth: 2.5 })),
              P.tip(ivRuns, P.pointerX({ x: 'date', y: 'avg_hr', title: (d) => `${fmtDate(d.start_time)}\nØ Belastung ${fmtNum(d.avg_hr)} bpm · ${fmtPace(d.avg_speed)}/km` }))]
          })} />
          <Plot height={240} make={(w, P) => ({
            marginLeft: 44, x: { type: 'utc', label: null }, y: { label: '↑ schneller · Pace Belastung', grid: true, reverse: true, tickFormat: fmtMin, zero: false },
            marks: [...pb(P), P.dot(ivRuns.filter((d) => d.pace && d.pace < 12), { x: 'date', y: 'pace', fill: 'var(--accent-2)', fillOpacity: 0.5, r: 2.5 }),
              P.lineY(ivRuns.filter((d) => d.pace && d.pace < 12), P.windowY({ k: 5 }, { x: 'date', y: 'pace', stroke: 'var(--accent-2)', strokeWidth: 2.5 }))]
          })} />
        </div>
        <details class="small">
          <summary>Je Intervall: erste 6 gegen letzte 6 Läufe</summary>
          <div class="tablewrap"><table>
            <thead><tr><th>Intervall</th><th class="num">Pace erste 6 Läufe</th><th class="num">letzte 6 Läufe</th><th class="num">Ø Puls erste 6</th><th class="num">letzte 6</th><th class="num">Differenz Puls</th></tr></thead>
            <tbody>
              {#each ivTable as t}
                <tr><td>Intervall {t.n}</td><td class="num">{fmtPace(t.sp0)}</td><td class="num">{fmtPace(t.sp1)}</td><td class="num">{fmtNum(t.hr0)}</td><td class="num">{fmtNum(t.hr1)}</td>
                  <td class="num {t.hr0 != null && t.hr1 != null ? (t.hr1 < t.hr0 ? 'delta-good' : t.hr1 > t.hr0 ? 'delta-bad' : '') : ''}">{t.hr0 != null && t.hr1 != null ? fmtDelta(t.hr1 - t.hr0, 0, ' bpm') : ''}</td></tr>
              {/each}
            </tbody>
          </table></div>
        </details>
      </section>
    {/if}

    {#if pv.length}
      <section class="panel">
        <h2>Vergleich mit dem norwegischen 4×4 <Info><p>Das norwegische 4×4: 4 × 4 Minuten Belastung bei {PROTOCOL_TEXT.workRange} der maximalen Herzfrequenz (HFmax), dazwischen 3 Minuten locker.</p><p>Der Puls braucht 1–2 Minuten zum Ansteigen. Zählt man die letzten 2–3 Minuten jedes Intervalls zusammen, ergibt das mindestens {PROTOCOL_TEXT.goodMin} im Zielbereich. Das ist der Sollwert pro Einheit.</p><p>Orange Balken: Der Puls passte nicht zum Tempo, die Messung ist wohl falsch. Solche Einheiten zählen nicht.</p></Info></h2>
        <p class="muted small">Minuten pro Einheit mit Puls über {PROTOCOL_TEXT.workLow} HFmax ({pv[pv.length - 1].check.lo} bpm). Soll: mindestens {PROTOCOL_TEXT.goodMin} (grüne Linie), also etwa die letzten 2–3 min jedes der vier Intervalle. Orange: Puls passt nicht zum Tempo, wahrscheinlich ein Messfehler.</p>
        <p class="small">Letzte {pvLast.length} Einheiten: <b class="delta-good">{pvCount('erreicht')}× erreicht</b> · <b>{pvCount('teilweise')}× teilweise</b> · <b class="delta-bad">{pvCount('zu locker')}× zu locker</b>{pvCount('Messung unsicher') ? ` · ${pvCount('Messung unsicher')}× Messung unsicher` : ''} · Ø Puls Belastung {fmtNum(pvLast.reduce((s, p) => s + (p.check.workHr ?? 0), 0) / pvLast.length)} bpm ({Math.round(pvLast.reduce((s, p) => s + (p.check.workPct ?? 0), 0) / pvLast.length * 100)} % HFmax)</p>
        <Plot height={200} make={(w, P) => ({
          marginLeft: 44, x: { type: 'utc', label: null, ticks: 6 }, y: { label: `Min. über ${PROTOCOL_TEXT.workLow}`, grid: true },
          color: { domain: ['erreicht', 'teilweise', 'zu locker', 'Messung unsicher'], range: ['var(--good)', 'var(--muted)', 'var(--bad)', 'var(--accent-2)'], legend: true },
          marks: [...pb(P), P.ruleY([PROTOCOL.goodS / 60], { stroke: 'var(--good)', strokeDasharray: '4 3' }), P.rectY(pv, { x: 'date', y: 'min', fill: 'Bewertung', interval: 'day', insetLeft: 0.5, insetRight: 0.5 }),
            P.tip(pv, P.pointerX({ x: 'date', y: 'min', title: (d) => `${fmtDate(d.start_time)}\n${fmtDur(d.check.zoneS)} über ${PROTOCOL_TEXT.workLow} · ${d.check.verdict}\nØ Belastung ${fmtNum(d.check.workHr)} / Erholung ${fmtNum(d.check.recHr)} bpm${d.flagged ? '\nPulsmessung prüfen' : ''}` }))]
        })} />
        <HrMaxForm hrMax={data.hrMax?.value} own={data.hrMax?.own} {form} />
      </section>
    {/if}

    {#if zs.length}
      <section class="panel">
        <h2>Zuletzt {Math.round(zLast ?? 0)} % der Zeit im Zielpuls {(zLast ?? 0) >= 70 ? '– gut dosiert' : '– Ziel mindestens 70 %'} <Info><p>Anteil der Zeit innerhalb der Pulsvorgabe aus dem Garmin-Workout (zuletzt {data.zones[data.zones.length - 1].zone.low}–{data.zones[data.zones.length - 1].zone.high} bpm). Der Wert im Titel ist der Schnitt der letzten 5 Läufe.</p><p>Bei lockeren, langen Läufen gilt: lieber im Bereich bleiben als schneller laufen. Ab 70 % ist der Lauf gut dosiert.</p></Info></h2>
        <p class="muted small">↑ höher ist besser · gestrichelt: 70 %</p>
        <Plot height={200} make={(w, P) => ({
          marginLeft: 44, x: { type: 'utc', label: null, ticks: 6 }, y: { label: '% im Bereich', grid: true, domain: [0, 100] },
          marks: [...pb(P), P.ruleY([70], { stroke: 'var(--good)', strokeDasharray: '4 3' }), P.rectY(zs, { x: 'date', y: 'share', fill: (d) => (d.share >= 70 ? 'var(--good)' : 'var(--muted)'), interval: 'day', insetLeft: 0.5, insetRight: 0.5 }),
            P.tip(zs, P.pointerX({ x: 'date', y: 'share', title: (d) => `${fmtDate(d.start_time)}\n${Math.round(d.share)} % im Bereich ${d.zone.low}–${d.zone.high}\n${fmtDur(d.zone.below)} darunter · ${fmtDur(d.zone.above)} darüber` }))]
        })} />
      </section>
    {/if}

    <section class="panel">
      <h2>Abschnitte</h2>
      {#if !data.segments.length}
        <p class="muted small">Noch keine Abschnitte. Öffne einen Lauf und lege im Höhenprofil ein Stück fest, etwa einen Anstieg. Die App misst dann seine Zeit in allen Läufen dieser Route.</p>
      {:else}
        <div class="grid2">
          {#each data.segments as seg}
            {@const res = seg.results.map((r) => ({ ...r, date: new Date(r.start_time) }))}
            {@const sBest = res.length ? res.reduce((a, b) => (a.s < b.s ? a : b)) : null}
            {@const sLast = res.at(-1)}
            <div class="seg">
              <div class="row">
                <h3>{seg.name} <span class="muted small">km {fmtNum(seg.start_km, 2)}–{fmtNum(seg.end_km, 2)}</span></h3>
                <form method="POST" action="?/deleteSegment"><input type="hidden" name="id" value={seg.id} /><button class="btn ghost small-btn" title="Abschnitt löschen">Löschen</button></form>
              </div>
              {#if res.length}
                <p class="small">Zuletzt <b class="num">{fmtDur(sLast?.s)}</b> · Bestzeit <b class="num">{fmtDur(sBest?.s)}</b> am {sBest ? fmtDate(sBest.start_time) : '–'} · in {res.length} von {runs.length} Läufen gefunden</p>
                <Plot height={180} make={(w, P) => ({
                  marginLeft: 44, x: { type: 'utc', label: null, ticks: 6 }, y: { label: 'Zeit', grid: true, tickFormat: (s) => fmtDur(s) },
                  marks: [...pb(P), P.dot(res, { x: 'date', y: 's', fill: 'var(--accent)', r: 2.5 }), P.lineY(res, P.windowY({ k: 7 }, { x: 'date', y: 's', stroke: 'var(--accent)', strokeWidth: 2 })),
                    P.tip(res, P.pointerX({ x: 'date', y: 's', title: (d) => `${fmtDate(d.start_time)}\n${fmtDur(d.s)} · Ø Puls ${fmtNum(d.avg_hr)} · max ${fmtNum(d.max_hr)}` }))]
                })} />
              {:else}<p class="muted small">In keinem Lauf gefunden.</p>{/if}
            </div>
          {/each}
        </div>
      {/if}
    </section>

    <section class="panel">
      <h2>Pace und Puls: Wandern die neuen Punkte nach oben links? <Info><p>Jeder Punkt ist ein Lauf. Je dunkler, desto neuer.</p><p>Oben links heisst: schnell bei tiefem Puls. Liegen die dunklen (neuen) Punkte weiter oben links als die hellen (alten), bist du fitter geworden. Eine Punktwolke nach rechts zeigt Läufe, die du härter gelaufen bist.</p></Info></h2>
      <p class="muted small">Oben links = fitter · dunkel = neu</p>
      <Plot height={280} make={(width, P) => ({
        marginLeft: 48,
        x: { label: 'Ø Puls (bpm)', grid: true },
        y: { label: 'Pace (min/km)', grid: true, reverse: true, tickFormat: fmtMin },
        color: { type: 'utc', scheme: 'blues', legend: false },
        marks: [
          P.dot(runs.filter((d) => d.pace && d.avg_hr), { x: 'avg_hr', y: 'pace', fill: 'date', stroke: 'var(--line)', r: 5, tip: true,
            title: (d) => `${fmtDate(d.start_time)}\nPace ${fmtPace(d.avg_speed)} · Ø ${fmtNum(d.avg_hr)} bpm` })
        ]
      })} />
    </section>

    <section class="panel">
      <h2>Alle Läufe</h2>
      <div class="tablewrap">
        <table>
          <thead><tr><th>Datum</th><th class="num">Zeit</th><th class="num">Distanz</th><th class="num">Pace</th><th class="num">Ø Puls</th><th class="num">Max</th><th class="num">Aufstieg</th><th class="num">m/Schlag</th></tr></thead>
          <tbody>
            {#each [...runs].reverse() as r}
              <tr class="link" onclick={() => (location.href = `/laeufe/${r.id}`)}>
                <td>{fmtDate(r.start_time)} <span class="muted small">{fmtTime(r.start_time)}</span>{#if r.pauseNote}{' '}<span class="chip pausechip" title={r.pauseNote === 'nach' ? 'Kurz nach einer Krankheit oder Verletzung: zählt nicht in die Vergleiche' : 'Während einer eingetragenen Pause'}>{r.pauseNote === 'nach' ? 'nach Pause' : r.pauseNote}</span>{/if}</td>
                <td class="num">{fmtDur(r.duration_s)}</td>
                <td class="num">{fmtKm(r.distance_m)} km</td>
                <td class="num">{fmtPace(r.avg_speed)}</td>
                <td class="num">{fmtNum(r.avg_hr)}</td>
                <td class="num">{fmtNum(r.max_hr)}</td>
                <td class="num">{fmtNum(r.ascent_m)} m</td>
                <td class="num">{fmtNum(r.eff, 2)}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    </section>
  {/if}
</main>

<style>
  .seg { display: grid; gap: 6px; min-width: 0; }
  .small-btn { padding: 3px 8px; font-size: 12px; }
</style>
