<script lang="ts">
  import Plot from '$lib/components/Plot.svelte';
  import RunMap from '$lib/components/RunMap.svelte';
  import { goto } from '$app/navigation';
  import { fmtDate, fmtTime, fmtDur, fmtKm, fmtPace, fmtNum, fmtDelta } from '$lib/format';
  import { enhance } from '$app/forms';
  import Verdict from '$lib/components/Verdict.svelte';
  import Info from '$lib/components/Info.svelte';
  import type * as PlotLib from '@observablehq/plot';
  import type { Lap, RunPoint } from '$lib/types';
  import type { Verdict4x4 } from '$lib/server/protocol';
  import { PROTOCOL, PROTOCOL_TEXT } from '$lib/protocol-rules';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();

  type PacePoint = RunPoint & { km: number; pace: number | null; lauf: string };
  interface Split { km: number; s: number; hr?: number | null; partial?: boolean }

  // Abschnitt festlegen: zwei Klicks ins Höhenprofil setzen Anfang und Ende
  // Die Textfelder binden Strings, Klicks ins Profil setzen Zahlen
  let segFrom = $state<number | string | null>(null), segTo = $state<number | string | null>(null), segName = $state('');
  function pick() {
    if (!hover?.km) return;
    const km = Math.round(hover.km * 100) / 100;
    if (segFrom == null || segTo != null) { segFrom = km; segTo = null; } else { segTo = km; }
  }
  // Belastungsrunden als Bereiche (km) für die Diagramme
  const workBands = $derived(data.laps.filter((l) => l.work && l.distance_m).map((l) => ({ x1: (l.start_dist ?? 0) / 1000, x2: ((l.start_dist ?? 0) + (l.distance_m ?? 0)) / 1000, n: l.n })));
  const bandMarks = (P: typeof PlotLib): PlotLib.Markish[] => (workBands.length > 1 ? [P.rectX(workBands, { x1: 'x1', x2: 'x2', fill: 'var(--accent)', fillOpacity: 0.07 })] : []);
  const vsLap = (l: Lap): Lap | undefined => data.vsLaps.find((v) => v.idx === l.idx && v.intensity === l.intensity);
  const segRange = $derived<[number, number] | null>(segFrom != null && segTo != null && segTo !== '' ? [Math.min(+segFrom, +segTo), Math.max(+segFrom, +segTo)] : null);

  const label = (a: { start_time: string }): string => fmtDate(a.start_time);
  // geglättete Pace (min/km) über ±60 m
  const dm = (p: RunPoint): number => p.dist_m ?? 0;
  function withPace(points: RunPoint[]): Omit<PacePoint, 'lauf'>[] {
    return points.map((p, i) => {
      let j = i, k = i;
      while (j > 0 && dm(p) - dm(points[j - 1]) < 60) j--;
      while (k < points.length - 1 && dm(points[k + 1]) - dm(p) < 60) k++;
      const dd = dm(points[k]) - dm(points[j]), dt = points[k].t - points[j].t;
      const pace = dd > 20 && dt > 0 ? dt / 60 / (dd / 1000) : null;
      return { ...p, km: dm(p) / 1000, pace: pace && pace < 15 ? pace : null };
    });
  }
  const A: PacePoint[] = $derived(withPace(data.points).map((p) => ({ ...p, lauf: label(data.run) })));
  const B: PacePoint[] = $derived(withPace(data.vsPoints).map((p) => ({ ...p, lauf: label(data.vs ?? data.run) })));
  const both = $derived([...A, ...B]);
  const colors = $derived({ domain: [label(data.run), ...(data.vs ? [label(data.vs)] : [])], range: ['var(--accent)', 'var(--accent-2)'] });

  // Zwischenzeiten pro Kilometer
  function splits(points: RunPoint[]): Split[] {
    const out: Split[] = []; let next = 1000, lastT = 0;
    for (const p of points) {
      if (dm(p) >= next) { out.push({ km: next / 1000, s: p.t - lastT, hr: p.hr }); lastT = p.t; next += 1000; }
    }
    const last = points.at(-1);
    if (last && dm(last) > next - 1000 + 100) out.push({ km: +(dm(last) / 1000).toFixed(2), s: last.t - lastT, partial: true });
    return out;
  }
  const sA = $derived(splits(data.points));
  const sB = $derived(splits(data.vsPoints));

  let hover = $state<PacePoint | null>(null);
  const setHover = (v: PacePoint | null) => (hover = v);
  const marker = $derived<[number, number] | null>(hover && hover.lon != null ? [hover.lon, hover.lat] : null);
  const tracks = $derived([
    ...(data.vs ? [{ id: 'vs-' + data.vs.id, color: '#d2652d', coords: data.vsPoints.map((p): [number, number] => [p.lon, p.lat]) }] : []),
    { id: 'run-' + data.run.id, color: '#1f6f9f', coords: data.points.map((p): [number, number] => [p.lon, p.lat]) }
  ]);
  const fmtMin = (m: number): string => `${Math.floor(m)}:${String(Math.round((m % 1) * 60)).padStart(2, '0')}`;
  const d = (k: 'duration_s' | 'avg_hr'): number | null => (data.vs && data.run[k] != null && data.vs[k] != null ? data.run[k]! - data.vs[k]! : null);
  const cls = (v: number | null, lowerIsBetter = true): string => (v == null || v === 0 ? '' : (v < 0) === lowerIsBetter ? 'delta-good' : 'delta-bad');
  const pr = $derived(data.protocol);
  const VERDICT: Record<Verdict4x4, [string, string]> = $derived(pr && !pr.hrMaxOwn ? { erreicht: ['delta-good', 'Im Richtbereich'], teilweise: ['', 'Nahe am Richtwert'], 'zu locker': ['', 'Unter dem Richtwert'] } : { erreicht: ['delta-good', 'Ziel erreicht'], teilweise: ['', 'Ziel teilweise erreicht'], 'zu locker': ['delta-bad', 'Zu locker für ein 4×4'] });
  const pct = (v: number | null): string => (v == null ? '–' : `${Math.round(v * 100)} %`);
  const common = (_P: typeof PlotLib) => ({ marginLeft: 48, x: { label: 'km', grid: true }, color: colors });
</script>

<main class="page">
  <div class="row">
    <div>
      <p class="muted small"><a href={data.routeHref}>← {data.run.route}</a></p>
      <h1>{fmtDate(data.run.start_time)}, {fmtTime(data.run.start_time)}</h1>
    </div>
    <label class="row small">Vergleichen mit
      <select id="vs" value={data.vs?.id ?? 'none'} onchange={(e) => goto(`?vs=${e.currentTarget.value}`, { replaceState: true, noScroll: true })}>
        <option value="none">– kein Vergleich –</option>
        {#each data.others as o}<option value={o.id}>{fmtDate(o.start_time)} · {fmtDur(o.duration_s)}</option>{/each}
      </select>
    </label>
  </div>

  {#if data.feedback}<Verdict v={data.feedback} />{/if}

  <section class="kpis">
    <div class="kpi"><b>{fmtDur(data.run.duration_s)}</b><span>Zeit <span class={cls(d('duration_s'))}>{fmtDelta(d('duration_s'), 0, ' s')}</span></span></div>
    <div class="kpi"><b>{fmtPace(data.run.avg_speed)}</b><span>Pace min/km</span></div>
    <div class="kpi"><b>{fmtNum(data.run.avg_hr)}</b><span>Ø Puls <span class={cls(d('avg_hr'))}>{fmtDelta(d('avg_hr'), 0)}</span></span></div>
    <div class="kpi"><b>{fmtNum(data.run.max_hr)}</b><span>Max. Puls</span></div>
    <div class="kpi"><b>{fmtKm(data.run.distance_m)} km</b><span>Distanz · {fmtNum(data.run.ascent_m)} m Aufstieg</span></div>
  </section>

  <section class="grid2">
    <div class="panel">
      <div class="row small">
        <span><span class="chip">●</span> {label(data.run)}</span>
        {#if data.vs}<span><span class="chip warn">●</span> {label(data.vs)}</span>{/if}
      </div>
      <RunMap {tracks} {marker} height={460} />
    </div>
    <div class="panel">
      <h3>Höhenprofil <span class="muted small">· Klick setzt Anfang/Ende eines Abschnitts</span></h3>
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
      <div class="pick" onclick={pick}>
      <Plot height={150} onhover={setHover} make={(w, P) => ({ ...common(P), y: { label: 'm ü. M.', grid: true, zero: false },
        marks: [...bandMarks(P), ...(segRange ? [P.rectX([segRange], { x1: (d) => d[0], x2: (d) => d[1], fill: 'var(--accent-2)', fillOpacity: 0.18 })] : []), ...(segFrom != null && segTo == null ? [P.ruleX([segFrom], { stroke: 'var(--accent-2)', strokeWidth: 2 })] : []),P.areaY(A, { x: 'km', y: 'alt_m', fill: 'var(--soft)', y1: (A.length ? Math.min(...A.map((p) => p.alt_m ?? 0)) - 5 : 0) }), P.lineY(both, { x: 'km', y: 'alt_m', stroke: 'lauf' }),
          P.ruleX(A, P.pointerX({ x: 'km', stroke: 'var(--muted)' })), P.dot(A, P.pointerX({ x: 'km', y: 'alt_m', fill: 'var(--fg)', r: 3 }))] })} />
      </div>
      {#if segFrom != null}
        <form method="POST" action="?/segment" class="row segform" use:enhance={() => async ({ update, result }) => { await update({ reset: false }); if (result.type === 'success') { segFrom = segTo = null; segName = ''; } }}>
          <span class="small">Abschnitt km <input type="text" id="seg-from" name="from" bind:value={segFrom} size="4" /> bis <input type="text" id="seg-to" name="to" bind:value={segTo} size="4" placeholder="Klick" /></span>
          <input type="text" id="seg-name" name="name" bind:value={segName} placeholder="Name, z. B. Anstieg" />
          <button class="btn" disabled={!segRange || !segName.trim()}>Abschnitt speichern</button>
          <button type="button" class="btn ghost" onclick={() => (segFrom = segTo = null)}>Abbrechen</button>
        </form>
      {/if}
      {#if form?.error}<p class="small delta-bad">{form.error}</p>{:else if form?.created}<p class="small delta-good">Abschnitt „{form.created}“ gespeichert. Er gilt für alle Läufe dieser Route.</p>{/if}
      <h3>Pace <span class="muted small">· ↑ schneller</span></h3>
      <Plot height={150} onhover={setHover} make={(w, P) => ({ ...common(P), y: { label: 'min/km', grid: true, reverse: true, tickFormat: fmtMin, ticks: 5 },
        marks: [...bandMarks(P), P.lineY(both.filter((p) => p.pace), { x: 'km', y: 'pace', stroke: 'lauf', z: 'lauf' }),
          P.ruleX(A, P.pointerX({ x: 'km', stroke: 'var(--muted)' })), P.tip(A.filter((p) => p.pace), P.pointerX({ x: 'km', y: 'pace', title: (p) => `km ${p.km.toFixed(2)}\nPace ${fmtMin(p.pace)} · Puls ${p.hr ?? '–'}` }))] })} />
      <h3>Puls <Info><p>Puls entlang der Strecke. Hellblau hinterlegt: Belastungsintervalle.{pr ? ` Gestrichelt: Zielbereich des 4×4 (${pr.lo}–${pr.hi} bpm).` : ''}</p><p>Beim 4×4 soll der Puls in jedem hellblauen Bereich gegen Ende zwischen die gestrichelten Linien steigen und in den Pausen deutlich fallen.</p>{#if data.vs}<p>Orange: der Vergleichslauf.</p>{/if}</Info></h3>
      <Plot height={150} onhover={setHover} make={(w, P) => ({ ...common(P), y: { label: 'bpm', grid: true, zero: false },
        marks: [...bandMarks(P), ...(data.zone ? [P.rectY([data.zone], { y1: 'low', y2: 'high', fill: 'var(--good)', fillOpacity: 0.1 })] : []), ...(pr ? [P.ruleY([pr.lo, pr.hi], { stroke: 'var(--good)', strokeDasharray: '4 3' })] : []), P.lineY(both.filter((p) => p.hr), { x: 'km', y: 'hr', stroke: 'lauf', z: 'lauf' }),
          P.ruleX(A, P.pointerX({ x: 'km', stroke: 'var(--muted)' })), P.dot(A.filter((p) => p.hr), P.pointerX({ x: 'km', y: 'hr', fill: 'var(--fg)', r: 3 }))] })} />
    </div>
  </section>

  {#if data.laps.length > 1}
    <section class="panel">
      <div class="row">
        <h2>Runden{#if data.run.workout}{' '}<span class="muted small">· {data.run.workout}</span>{/if}</h2>
        {#if data.zone}<span class="small">Zielpuls {data.zone.low}–{data.zone.high} bpm: <b class="num">{Math.round((data.zone.share ?? 0) * 100)} %</b> im Bereich · {fmtDur(data.zone.below)} darunter · {fmtDur(data.zone.above)} darüber</span>{/if}
      </div>
      <p class="muted small">Belastungsrunden sind in den Diagrammen hellblau hinterlegt{data.zone ? ', der Zielpuls grün' : ''}.{#if data.vs}{' '}Differenz zum Lauf vom {label(data.vs)}: grün = schneller bzw. tieferer Puls.{/if}</p>
      <div class="tablewrap"><table>
        <thead><tr><th>Phase</th><th class="num">Dauer</th><th class="num">Distanz</th><th class="num">Pace</th>{#if data.vs}<th class="num">Δ Pace</th>{/if}<th class="num">Ø Puls</th>{#if data.vs}<th class="num">Δ Puls</th>{/if}<th class="num">Max</th><th class="num">Aufstieg</th></tr></thead>
        <tbody>
          {#each data.laps as l}
            {@const o = vsLap(l)}
            {@const dp = o?.avg_speed && l.avg_speed ? 1000 / l.avg_speed - 1000 / o.avg_speed : null}
            <tr class:work={l.work}>
              <td>{l.phase}{l.n ? ` ${l.n}` : ''}</td>
              <td class="num">{fmtDur(l.duration_s)}</td>
              <td class="num">{fmtNum(l.distance_m)} m</td>
              <td class="num">{fmtPace(l.avg_speed)}</td>
              {#if data.vs}<td class="num {cls(dp)}">{dp != null ? fmtDelta(dp, 0, ' s') : ''}</td>{/if}
              <td class="num">{fmtNum(l.avg_hr)}</td>
              {#if data.vs}{@const dh = o?.avg_hr != null && l.avg_hr != null ? l.avg_hr - o.avg_hr : null}<td class="num {cls(dh)}">{dh != null ? fmtDelta(dh, 0) : ''}</td>{/if}
              <td class="num">{fmtNum(l.max_hr)}</td>
              <td class="num">{fmtNum(l.ascent_m)} m</td>
            </tr>
          {/each}
        </tbody>
      </table></div>
    </section>
  {/if}

  {#if pr}
    <section class="panel">
      <div class="row">
        <h2>Vergleich mit dem norwegischen 4×4</h2>
        {#if pr.flags.length}<span class="chip warn">{VERDICT[pr.verdict][1]}? Messung unsicher</span>{:else}<span class="{VERDICT[pr.verdict][0]}"><b>{VERDICT[pr.verdict][1]}</b></span>{/if}
      </div>
      <p class="muted small">Soll: 4 × 4 min Belastung bei {PROTOCOL_TEXT.workRange} HFmax ({pr.lo}–{pr.hi} bpm, im Pulsdiagramm gestrichelt), dazwischen 3 min lockere Erholung unter etwa {PROTOCOL_TEXT.recHigh} ({pr.recHi} bpm). Der Puls braucht 1–2 min zum Ansteigen; entscheidend sind die letzten {PROTOCOL_TEXT.tail} jedes Intervalls. Ziel: zusammen mindestens {PROTOCOL_TEXT.goodMin} im Bereich.</p>
      <section class="kpis">
        <div class="kpi"><b>{fmtDur(pr.zoneS)}</b><span>im Zielbereich (Soll ≥ {PROTOCOL_TEXT.goodTime}){pr.aboveS > 30 ? ` · ${fmtDur(pr.aboveS)} darüber` : ''}</span></div>
        <div class="kpi"><b>{fmtNum(pr.workHr)}</b><span>Ø Puls Belastung · {pct(pr.workPct)} HFmax</span></div>
        <div class="kpi"><b>{fmtNum(pr.recHr)}</b><span>Ø Puls Erholung</span></div>
        <div class="kpi"><b class={pr.gap != null && pr.gap < PROTOCOL.recGapBpm ? 'delta-bad' : ''}>{fmtNum(pr.gap)} bpm</b><span>Unterschied Belastung–Erholung</span></div>
        <div class="kpi"><b>{fmtPace(pr.workSpeed)} / {fmtPace(pr.recSpeed)}</b><span>Pace Belastung / Erholung</span></div>
      </section>
      <div class="tablewrap"><table>
        <thead><tr><th>Intervall</th><th class="num">Pace</th><th class="num">Ø Puls</th><th class="num">% HFmax</th><th class="num">Max</th><th class="num">Zeit im Bereich</th><th class="num">Letzte 2 min im Bereich</th><th class="num">Ø Puls Erholung danach</th></tr></thead>
        <tbody>
          {#each pr.intervals as iv}
            <tr>
              <td>Intervall {iv.n}</td>
              <td class="num">{fmtPace(iv.avg_speed)}</td>
              <td class="num">{fmtNum(iv.avg_hr)}</td>
              <td class="num {(iv.pct ?? 0) >= PROTOCOL.workLow ? 'delta-good' : ''}">{pct(iv.pct)}</td>
              <td class="num">{fmtNum(iv.max_hr)}</td>
              <td class="num">{fmtDur(iv.inside + iv.above)}</td>
              <td class="num {iv.tailShare == null ? '' : iv.tailShare >= 0.8 ? 'delta-good' : iv.tailShare < 0.3 ? 'delta-bad' : ''}">{pct(iv.tailShare)}</td>
              <td class="num {(iv.rec?.avg_hr ?? 0) > pr.recHi ? 'delta-bad' : ''}">{fmtNum(iv.rec?.avg_hr)}</td>
            </tr>
          {/each}
        </tbody>
      </table></div>
      {#if pr.flags.length}
        <div class="small">
          <p><span class="chip warn">Pulsmessung prüfen</span> Der Puls passt hier nicht zum Tempo. Das deutet eher auf einen Messfehler am Handgelenk hin als auf echte Anstrengung:</p>
          <ul>{#each pr.flags as f}<li>{f}</li>{/each}</ul>
        </div>
      {/if}
      <p class="muted small">HFmax {pr.hrMax} bpm{pr.hrMaxOwn ? '' : ', geschätzt'} · <a href="/einstellungen">In den Einstellungen ändern</a></p>
    </section>
  {/if}

  {#if data.segments.length}
    <section class="panel">
      <h2>Abschnitte</h2>
      <div class="tablewrap"><table>
        <thead><tr><th>Abschnitt</th><th class="num">km</th><th class="num">{label(data.run)}</th>{#if data.vs}<th class="num">{label(data.vs)}</th><th class="num">Differenz</th>{/if}<th class="num">Ø Puls</th><th class="num">Aufstieg</th></tr></thead>
        <tbody>
          {#each data.segments as seg, i}
            {@const r = seg.result}
            {@const o = data.vsSegments[i]?.result}
            <tr>
              <td>{seg.name}</td>
              <td class="num">{fmtNum(seg.start_km, 2)}–{fmtNum(seg.end_km, 2)}</td>
              <td class="num">{r ? fmtDur(r.s) : '–'}</td>
              {#if data.vs}<td class="num">{o ? fmtDur(o.s) : '–'}</td><td class="num {r && o ? cls(r.s - o.s) : ''}">{r && o ? fmtDelta(r.s - o.s, 0, ' s') : ''}</td>{/if}
              <td class="num">{fmtNum(r?.avg_hr)}</td>
              <td class="num">{r ? `${fmtNum(r.ascent)} m` : ''}</td>
            </tr>
          {/each}
        </tbody>
      </table></div>
      <p class="muted small">Verlauf über alle Läufe: <a href={data.routeHref}>Routenseite</a></p>
    </section>
  {/if}

  <section class="panel">
    <h2>Kilometerzeiten</h2>
    <div class="tablewrap">
      <table>
        <thead><tr><th>Kilometer</th><th class="num">{label(data.run)}</th>{#if data.vs}<th class="num">{label(data.vs)}</th><th class="num">Differenz</th>{/if}<th class="num">Puls am Ende</th></tr></thead>
        <tbody>
          {#each sA as s, i}
            {@const o = sB[i]}
            <tr>
              <td>{s.partial ? `bis ${String(s.km).replace('.', ',')}` : `km ${s.km}`}</td>
              <td class="num">{fmtDur(s.s)}</td>
              {#if data.vs}<td class="num">{o ? fmtDur(o.s) : '–'}</td><td class="num {o && !s.partial ? cls(s.s - o.s) : ''}">{o && !s.partial ? fmtDelta(s.s - o.s, 0, ' s') : ''}</td>{/if}
              <td class="num">{s.hr ?? '–'}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </section>
</main>

<style>
  .pick { cursor: crosshair; }
  tr.work td:first-child { font-weight: 650; color: var(--accent); }
  .segform input[type=text] { padding: 4px 6px; }
</style>
