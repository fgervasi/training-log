<script lang="ts">
  // Übersicht «Kraft»: richtig umgesetzt? besser geworden? welcher Plan? Darunter alle Einheiten.
  import { enhance } from '$app/forms';
  import { goto } from '$app/navigation';
  import Info from '$lib/components/Info.svelte';
  import Plot from '$lib/components/Plot.svelte';
  import { monthAxis, pauseBands } from '$lib/charts';
  import { fmtDate, fmtNum } from '$lib/format';
  import type { SubmitFunction } from '@sveltejs/kit';
  import type { PageData, PageProps } from './$types';

  let { data, form }: PageProps = $props();
  const L = (e: string): string => data.labels[e]?.label ?? e;
  const kgText = (kg: number): string => `${fmtNum(kg, kg % 1 ? 1 : 0)} kg`;
  const signedPct = (r: number): string => { const p = Math.round(r * 100); return `${p > 0 ? '+' : p < 0 ? '−' : '±'}${Math.abs(p)} %`; };
  const VERDICT = { up: 'besser', same: 'gleich', down: 'schlechter' } as const;

  const i = $derived(data.impl);
  const implTitle = $derived(!i.known ? 'Neuer Plan: Das Übliche ist noch nicht bekannt'
    : i.complete === i.n ? `Ja, alle letzten ${i.n} Einheiten vollständig` : i.complete >= i.n * 0.7 ? `Meist: ${i.complete} von ${i.n} Einheiten vollständig` : `Noch nicht: nur ${i.complete} von ${i.n} Einheiten vollständig`);
  const p = $derived(data.progress);
  const progressTitle = $derived(p.judged < p.need ? 'Noch zu wenige Einheiten für eine Tendenz'
    : `${p.status === 'good' ? 'Ja' : p.status === 'bad' ? 'Zurzeit nicht' : 'Du hältst das Niveau'}: ${p.up} Übungen besser, ${p.same} gleich, ${p.down} schlechter`);

  const pulse = $derived(i.points.map((x) => ({ ...x, date: new Date(x.start_time) })));
  type Item = PageData['history'][number] & { date: Date };
  const history = $derived(data.history.map((h): Item => ({ ...h, date: new Date(h.start_time) })));
  const counted = $derived(history.filter((h) => h.reps.length).map((h) => ({ ...h, avg: h.reps.reduce((a, b) => a + b, 0) / h.reps.length })));
  const dots = $derived(counted.flatMap((h) => h.reps.map((reps) => ({ date: h.date, reps }))));
  // Abgleich nach Notion: erst Vorschau, dann bestätigen
  let busy = $state(false);
  const wait: SubmitFunction = () => { busy = true; return async ({ update }) => { await update(); busy = false; }; };
  const preview = $derived(form && 'preview' in form ? form.preview : null);
  const pushed = $derived(form && 'pushed' in form ? form.pushed : null);
  const weightsWord = (n: number): string => (n === 1 ? '1 Gewicht' : `${n} Gewichte`);
  const unreliable = $derived(history.some((h) => h.unreliable));
</script>

<main class="page">
  <h1>Kraft</h1>

  {#if !data.total}
    <div class="empty">Noch keine Krafteinheiten importiert.</div>
  {:else}
    <section class="grid2">
      <article class="panel">
        <p class="muted small">1. Setze ich das Training richtig um?</p>
        <h2>{implTitle} <Info><p><b>Vollständig</b> heisst: so viele Intervalle wie üblich mit diesem Plan. Das Übliche kommt aus deinen Einheiten, nicht aus den Sätzen in Notion.</p><p><b>Puls:</b> verglichen wird das erste mit dem letzten Drittel der Intervalle. Ab +{i.rise} bpm gilt er als steigend. Am Handgelenk misst die Uhr beim Stützen ungenau, darum ist das nur ein Richtwert.</p></Info></h2>
        {#if i.pulse}<p>Der Puls steigt in {i.rising} von {i.pulse} Einheiten über die Runden.</p>{/if}
        <p class="small">Puls am Anfang <span class="from">●</span> und am Ende <span class="to">●</span> jeder Einheit, bpm</p>
        <Plot height={320} make={(w, P) => ({
          x: monthAxis, y: { label: null, grid: true, zero: false, ticks: 4 },
          marks: [...pauseBands(P, data.pauses, pulse), P.ruleX(pulse, { x: 'date', y1: 'from', y2: 'to', stroke: 'var(--line)', strokeWidth: 3 }),
            P.dot(pulse, { x: 'date', y: 'from', fill: 'var(--muted)', r: 3 }), P.dot(pulse, { x: 'date', y: 'to', fill: 'var(--accent-2)', r: 3.5 }),
            P.tip(pulse, P.pointerX({ x: 'date', y: 'to', title: (d) => `${fmtDate(d.start_time)}\nPuls ${Math.round(d.from)} → ${Math.round(d.to)} bpm${d.complete === false ? '\nnicht vollständig' : ''}` }))]
        })} />
      </article>

      <article class="panel">
        <p class="muted small">2. Verbessere ich mich? · Plan {data.plan}, {data.planN} Einheiten</p>
        <h2>{progressTitle} <Info><p>Je Übung der Median der letzten {p.perSide} Einheiten gegen die {p.perSide} davor. Ab ±8 % gilt es als Veränderung, weniger ist normale Schwankung. Tage während und kurz nach einer Pause zählen nicht.</p><p>Mit eingetragenem Gewicht zählt die bewegte Last: Wiederholungen mal Kilogramm. Mehr Gewicht bei gleichen Wiederholungen ist damit Fortschritt.</p><p><b>Nicht zählbar:</b> Mit den Händen auf dem Vibrationsbrett oder ohne Armbewegung zählt die Uhr falsch. Diese Übungen gelten als gemacht, aber ohne Urteil. Du musst nichts korrigieren.</p><p><b>Brett:</b> Laut Notion auf dem Vibrationsbrett. Die Uhr zählt plausibel, kann aber ungenau sein.</p></Info></h2>
        <ul class="ex">
          {#each data.exercises as x (x.e)}
            <li><a href="?ex={encodeURIComponent(x.e)}#verlauf" data-sveltekit-noscroll>
              <span>{L(x.e)}{#if x.board && x.countable}{' '}<span class="chip" title="Auf dem Vibrationsbrett: Die Zählung kann ungenau sein">Brett</span>{/if}</span>
              {#if x.trend && x.verdict}
                <span class="muted small">{fmtNum(x.trend.prev, 1)} → {fmtNum(x.trend.last, 1)} Wdh.{#if x.trend.kgLast != null}, {x.trend.kgPrev !== x.trend.kgLast && x.trend.kgPrev != null ? `${kgText(x.trend.kgPrev)} → ` : ''}{kgText(x.trend.kgLast)}{/if}</span>
                <span class="v {x.verdict}">{VERDICT[x.verdict]}</span>
                <span class="muted small since">{x.since != null ? `${signedPct(x.since)} seit Planbeginn` : ''}</span>
              {:else}<span class="muted small wide">{x.countable ? 'noch zu wenige Einheiten' : 'gemacht, nicht zählbar'}</span>{/if}
            </a></li>
          {/each}
        </ul>
      </article>
    </section>

    {#if data.compare}
      <section class="panel">
        <p class="muted small">3. Welcher Plan bringt mehr?</p>
        <h2>{data.compare}</h2>
        <p class="muted small">Einen klaren Sieger gibt es nicht: Die meisten Übungen sind verschieden.</p>
        <p class="small"><a href="/kraft/plaene">Pläne im Detail vergleichen</a></p>
      </section>
    {/if}

    <section class="panel" id="verlauf">
      <div class="row">
        <h2>Verlauf: {L(data.ex)}</h2>
        <select aria-label="Übung wählen" value={data.ex} onchange={(e) => goto(`?ex=${encodeURIComponent(e.currentTarget.value)}`, { noScroll: true, keepFocus: true })}>
          {#each data.names as o (o.e)}<option value={o.e}>{o.label}</option>{/each}
        </select>
      </div>
      {#if unreliable || !counted.length}<p class="small"><span class="chip warn">Nicht zählbar</span> Die Uhr zählt diese Übung unzuverlässig. Sie fliesst nicht in die Tendenz ein.</p>{/if}
      {#if counted.length}
        <p class="small">Wiederholungen pro Intervall <span class="muted">· ↑ mehr · Linie: Schnitt der Einheit, kleine Punkte: einzelne Intervalle, ohne Zählfehler</span></p>
        <Plot height={220} make={(w, P) => ({
          x: monthAxis, y: { label: null, grid: true, zero: true, ticks: 5 },
          marks: [...pauseBands(P, data.pauses, counted), P.dot(dots, { x: 'date', y: 'reps', r: 2, fill: 'var(--muted)', fillOpacity: 0.35 }),
            P.lineY(counted, { x: 'date', y: 'avg', z: 'plan', stroke: 'var(--accent-2)', strokeWidth: 2.5, marker: 'circle' }),
            P.tip(counted, P.pointerX({ x: 'date', y: 'avg', title: (d) => `${fmtDate(d.start_time)}, Plan ${d.plan}\nØ ${fmtNum(d.avg, 1)} Wdh. in ${d.workS} s${d.kg != null ? `, ${kgText(d.kg)}` : ''}` }))]
        })} />
      {/if}
    </section>

    <section class="panel" id="gewichte">
      <h2>Gewichte <Info><p>Trag das Gewicht einmal ein und später nur, wenn du es änderst. Es gilt ab dem Datum. Für die Zeit vor dem ersten Eintrag nimmt die App dasselbe Gewicht an.</p></Info></h2>
      <p class="muted small">Nur bei einer Änderung eintragen. So zählt mehr Gewicht als Fortschritt.</p>
      {#if form && 'error' in form}<p class="small delta-bad" role="alert">{form.error}</p>{/if}
      {#each data.weights as w (w.e)}
        <div class="weight">
          <div><b>{L(w.e)}</b>
            {#if w.rows.length}<ul>{#each w.rows as r (r.id)}<li class="small">{kgText(r.kg)} <span class="muted">ab {fmtDate(r.from_date)}</span>
              <form method="POST" action="?/deleteWeight" use:enhance={({ cancel }) => { if (!confirm(`${kgText(r.kg)} für ${L(w.e)} löschen?`)) cancel(); }}><input type="hidden" name="id" value={r.id} /><button class="del" aria-label="{kgText(r.kg)} ab {fmtDate(r.from_date)} löschen">Löschen</button></form></li>{/each}</ul>
            {:else}<p class="muted small">Noch kein Gewicht eingetragen</p>{/if}
          </div>
          <form method="POST" action="?/weight" use:enhance>
            <input type="hidden" name="exercise" value={w.e} />
            <label class="small">Kilogramm <input type="text" inputmode="decimal" name="kg" required /></label>
            <label class="small">ab <input type="date" name="from_date" value={data.today} max={data.today} required /></label>
            <button class="btn">Speichern</button>
          </form>
        </div>
      {:else}<p class="muted small">Im aktuellen Plan gibt es keine Hantelübungen.</p>{/each}
      {#if data.canPush}
        <div class="notion" aria-live="polite">
          {#if preview?.changes.length}
            <p><b>Das ändert sich in Notion</b> <span class="muted small">Feld «Standard weight», Plan {data.plan}</span></p>
            <ul>{#each preview.changes as c (c.key)}<li>{#if c.url}<a href={c.url} target="_blank" rel="noreferrer">{c.title}</a>{:else}{c.title}{/if}: {c.old != null ? kgText(c.old) : 'leer'} → <b>{kgText(c.kg)}</b>{#if c.plans > 1}{' '}<span class="muted small">gilt für alle {c.plans} Pläne mit dieser Übung</span>{/if}</li>{/each}</ul>
            <form method="POST" action="?/notionPush" use:enhance={wait}>
              {#each preview.changes as c (c.key)}<input type="hidden" name="change" value={c.key} />{/each}
              <button class="btn" disabled={busy}>{busy ? 'Wird geschrieben …' : `${weightsWord(preview.changes.length)} in Notion eintragen`}</button>
            </form>
          {:else}
            {#if preview}<p class="small">Notion ist schon aktuell.</p>{/if}
            {#if pushed}
              {#if pushed.written.length}<p class="small">In Notion eingetragen: {pushed.written.map((c) => `${c.title} ${kgText(c.kg)}`).join(', ')}.</p>{/if}
              {#if pushed.outdated}<p class="small">{weightsWord(pushed.outdated)} nicht eingetragen, weil sich der Wert inzwischen geändert hat. Bitte nochmals vergleichen.</p>{/if}
              {#each pushed.errors as e (e)}<p class="small delta-bad" role="alert">Nicht eingetragen – {e}</p>{/each}
            {/if}
            {#if form && 'notionError' in form}<p class="small delta-bad" role="alert">{form.notionError}</p>{/if}
            <form method="POST" action="?/notionPreview" use:enhance={wait}><button class="btn ghost" disabled={busy}>{busy ? 'Wird verglichen …' : 'Mit Notion vergleichen'}</button></form>
            <p class="muted small">Zeigt zuerst, was sich ändern würde. Geschrieben wird erst nach deiner Bestätigung.</p>
          {/if}
        </div>
      {/if}
    </section>

    <section class="panel">
      <h2>{data.all ? 'Alle Einheiten' : 'Letzte Einheiten'}</h2>
      <ul class="list">
        {#each data.sessions as s (s.id)}
          <li><a href="/kraft/{s.id}">
            <span class="date">{fmtDate(s.start_time)}{#if s.pause}{' '}<span class="chip pausechip" title="Zählt nicht in die Tendenz">{s.pause}</span>{/if}</span>
            <span class="muted small">{s.plan}</span>
            <span class="small note {s.status}"><span class="lt" aria-hidden="true"></span>{s.note}</span>
          </a></li>
        {/each}
      </ul>
      {#if !data.all && data.total > data.sessions.length}<p class="small"><a href="?alle" data-sveltekit-noscroll>Alle {data.total} Einheiten anzeigen</a></p>{/if}
    </section>
  {/if}
</main>

<style>
  .from { color: var(--muted); } .to { color: var(--accent-2); }
  .ex, .list { list-style: none; margin: 0; padding: 0; }
  .ex a { display: grid; grid-template-columns: minmax(0, 1fr) auto 84px; gap: 0 12px; align-items: baseline; padding: 7px 0; border-top: 1px solid var(--line); color: var(--fg); }
  .ex a:hover, .list a:hover { background: var(--soft); text-decoration: none; }
  .ex .v { font-weight: 600; font-size: 13px; text-align: right; } .ex .wide { grid-column: 2 / -1; text-align: right; }
  .ex .since { grid-column: 2 / -1; text-align: right; }
  .v.up { color: var(--good); } .v.down { color: var(--bad); } .v.same { color: var(--muted); }
  .weight { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px 24px; padding-top: 12px; border-top: 1px solid var(--line); }
  .weight > form { display: flex; flex-wrap: wrap; gap: 8px 12px; align-items: center; }
  .weight ul { list-style: none; margin: 4px 0 0; padding: 0; } .weight li form { display: inline; }
  .weight input[name=kg] { width: 80px; } .weight input[type=date] { font: inherit; padding: 5px 8px; border: 1px solid var(--line); border-radius: 6px; background: var(--panel); color: var(--fg); }
  .notion { display: grid; gap: 8px; justify-items: start; padding-top: 12px; border-top: 1px solid var(--line); } .notion ul { margin: 0; padding-left: 18px; }
  .notion .btn { min-height: 36px; } .notion .btn:disabled { opacity: 0.6; cursor: default; }
  .weight .btn { min-height: 36px; } .del { font: inherit; color: var(--accent); background: none; border: 0; padding: 4px 6px; cursor: pointer; }
  .good { --c: var(--good); } .mid { --c: #c9a227; } .bad { --c: var(--bad); } .unsure { --c: var(--accent-2); } .info { --c: var(--accent); }
  .lt { flex: none; width: 8px; height: 8px; border-radius: 50%; background: var(--c); margin-top: 6px; }
  .list a { display: grid; grid-template-columns: 230px 60px minmax(0, 1fr); gap: 4px 12px; align-items: baseline; padding: 10px 0; border-top: 1px solid var(--line); color: var(--fg); }
  .note { display: flex; gap: 8px; }
  @media (max-width: 760px) { .list a { grid-template-columns: minmax(0, 1fr) auto; } .date { font-weight: 600; } .note { grid-column: 1 / -1; } }
  @media (max-width: 480px) { .ex a { grid-template-columns: minmax(0, 1fr) auto; } .ex a > :first-child { grid-column: 1 / -1; } .ex .since { grid-column: 1 / -1; text-align: left; } .ex .wide { grid-column: 1 / -1; text-align: left; } }
</style>
