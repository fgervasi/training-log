<script lang="ts">
  import ActivityIcon from '$lib/components/ActivityIcon.svelte';
  import Verdict from '$lib/components/Verdict.svelte';
  import PauseIcon from '$lib/components/PauseIcon.svelte';
  import { PAUSE_KINDS } from '$lib/pause-kinds';
  import { enhance } from '$app/forms';
  import { fmtDate, fmtTime, fmtDur, fmtKm, fmtNum } from '$lib/format';
  import { onMount } from 'svelte';
  import { invalidateAll } from '$app/navigation';
  import type { PauseKind, PauseRow } from '$lib/types';
  import type { SyncResult } from '$lib/server/sync';
  import type { WeekCount } from '$lib/server/feedback';
  import type { PageData, PageProps } from './$types';

  let { data, form }: PageProps = $props();

  type CalendarActivity = PageData['weeks'][number]['days'][number]['acts'][number];

  // Pause eintragen
  let pauseOpen = $state(false);
  let pKind = $state<PauseKind>('krank'), pStart = $state(''), pEnd = $state(''), pNote = $state('');
  function openPause(date?: string) {
    pStart = date ?? data.today; pEnd = pStart; pNote = ''; pauseOpen = true;
  }
  const fmtShort = (d: string): string => new Date(d + 'T12:00:00Z').toLocaleDateString('de-CH', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const pauseRange = (p: Pick<PauseRow, 'start_date' | 'end_date'>): string => (p.start_date === p.end_date ? fmtShort(p.start_date) : `${fmtShort(p.start_date)} – ${fmtShort(p.end_date)}`);
  // Wochenzähler: Ziele, die wegen Pausen auf 0 gekürzt sind und nicht trainiert wurden, ausblenden
  const shown = (list: WeekCount[]): WeekCount[] => list.filter((c) => c.target > 0 || c.n > 0);
  const countText = (c: WeekCount): string => `${c.label} ${c.n}${c.target > 0 ? ` (Ziel ${c.target})` : ''}`;
  const pauseTip = (p: PauseRow): string => `${PAUSE_KINDS[p.kind].label}: ${pauseRange(p)}${p.note ? `\n${p.note}` : ''}`;

  const AUTO_SYNC_H = 6;   // automatisch synchronisieren, wenn der letzte Sync älter ist
  let syncing = $state(false);
  let syncMsg = $state('');
  async function sync() {
    if (syncing) return;
    syncing = true; syncMsg = '';
    try {
      const r: SyncResult = await fetch('/api/sync', { method: 'POST' }).then((x) => x.json());
      const g = r.garmin;
      syncMsg = r.errors.length ? r.errors.join(' · ') : g?.new ? `${g.runs} Läufe und ${g.tabata} Tabata-Einheiten neu` : 'Keine neuen Aktivitäten';
      await invalidateAll();
    } catch (e) { syncMsg = `Sync fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`; }
    syncing = false;
  }
  onMount(() => {
    const at = data.sync?.at ? new Date(data.sync.at) : null;
    if (!at || Date.now() - at.getTime() > AUTO_SYNC_H * 3600e3) sync();
  });
  const ago = (iso: string): string => {
    const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
    return m < 1 ? 'gerade eben' : m < 60 ? `vor ${m} min` : m < 1440 ? `vor ${Math.round(m / 60)} h` : `am ${fmtDate(iso)}`;
  };

  const k = $derived(data.kpis);
  const monthLabel = $derived(new Date(data.month + '-01T12:00:00Z').toLocaleDateString('de-CH', { month: 'long', year: 'numeric', timeZone: 'UTC' }));
  const WD = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
  const href = (a: CalendarActivity): string => (a.type === 'run' ? `/laeufe/${a.id}` : `/tabata/${a.id}`);
  const title = (a: CalendarActivity): string => (a.type === 'run' ? (a.route ?? 'Lauf').replace(/\s+running\b/i, '') : a.workout ?? 'Tabata');
  const short = (v: number | null): string => { const s = v ?? 0; return s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.round((s % 3600) / 60)).padStart(2, '0')} h` : `${Math.round(s / 60)} min`; };
  const detail = (a: CalendarActivity): string => (a.type === 'run' ? `${fmtNum((a.distance_m || 0) / 1000, 1)} km · ${short(a.duration_s)}` : short(a.duration_s));
  const full = (a: CalendarActivity): string => (a.type === 'run' ? `${fmtKm(a.distance_m)} km · ${fmtDur(a.duration_s)}` : fmtDur(a.duration_s));
  const tip = (a: CalendarActivity): string => `${a.type === 'run' ? a.route ?? 'Lauf' : title(a)}\n${fmtDate(a.start_time)}, ${fmtTime(a.start_time)}\n${full(a)}${a.avg_hr ? ` · Ø ${Math.round(a.avg_hr)} bpm` : ''}`;
</script>

<main class="page">
  <div class="row">
    <h1>Übersicht</h1>
    <div class="row small">
      <span class="muted">{#if syncing}Synchronisiere Garmin und Notion …{:else if syncMsg}{syncMsg}{:else if data.sync}Zuletzt synchronisiert {ago(data.sync.at)}{#if data.sync.errors.length}{' · '}<span class="delta-bad">{data.sync.errors.join(' · ')}</span>{/if}{:else}Noch nie synchronisiert{/if}</span>
      <button class="btn" onclick={sync} disabled={syncing}>{syncing ? 'Läuft …' : 'Neue Aktivitäten holen'}</button>
    </div>
  </div>

  {#if !data.total}
    <div class="empty">Noch keine Aktivitäten. Klicke auf „Neue Aktivitäten holen“ oder importiere deinen Garmin-Export mit <code>pnpm run import -- &lt;Pfad&gt;</code>.</div>
  {:else}
    {#if data.review}
      {@const r = data.review}
      <section class="panel review">
        <div class="row">
          <h2>Rückblick letzte Woche <span class="muted small">{r.range}</span></h2>
          <span class="small muted">{r.summary}</span>
        </div>
        <div class="rv-list">
          {#each r.sessions as s}
            <a class="rv {s.status}" href={s.type === 'run' ? `/laeufe/${s.id}` : `/tabata/${s.id}`} title={s.headline}>
              <span class="lt" aria-hidden="true"></span>
              <span><b>{new Date(s.local_date + 'T12:00:00Z').toLocaleDateString('de-CH', { weekday: 'short', timeZone: 'UTC' })}</b> {s.label}</span>
              <span class="muted">{s.title}</span>
            </a>
          {/each}
        </div>
        <p class="small counts">
          <span><b>Letzte Woche:</b> {#each shown(r.lastCount) as c, i}{i ? ' · ' : ''}<span class={c.n >= c.target ? 'delta-good' : 'delta-bad'}>{c.n >= c.target ? '✓' : '✗'} {countText(c)}</span>{:else}keine Ziele (Pause){/each}</span>
          <span class="muted"><b>Diese Woche bisher:</b> {shown(r.nowCount).map(countText).join(' · ') || 'keine Ziele (Pause)'}</span>
        </p>
        <p class="focus"><b>Fokus diese Woche:</b> {r.focus}</p>
      </section>
    {/if}

    {#if data.course.length}
      <section>
        <h2>Bin ich auf Kurs?</h2>
        <p class="muted small">Grün heisst: Das Training wirkt wie geplant. Gelb und Rot zeigen, wo es hakt. Ein Klick führt zu den Details.</p>
        <div class="course">
          {#each data.course as c (c.key)}<Verdict v={c} compact href={c.href === '/' ? null : c.href} />{/each}
        </div>
      </section>
    {/if}

    {#if data.goals.length}
      <section>
        <h2>Deine Ziele</h2>
        <div class="course">
          {#each data.goals as g (g.key)}<Verdict v={g} compact href={g.href} />{/each}
        </div>
      </section>
    {/if}

    <section class="kpis">
      <div class="kpi"><b>{fmtNum(k.cur.km, 1)} km</b><span>Laufen diese Woche · Ø {fmtNum(k.avg4.km, 1)} km in den 4 Wochen davor</span></div>
      <div class="kpi"><b>{k.cur.runs}</b><span>Läufe diese Woche · Ø {fmtNum(k.avg4.runs, 1)}</span></div>
      <div class="kpi"><b>{k.cur.tabata}</b><span>Tabata-Einheiten diese Woche · Ø {fmtNum(k.avg4.tabata, 1)}</span></div>
      <div class="kpi"><b>{data.total}</b><span>Aktivitäten insgesamt</span></div>
    </section>

    <section class="panel">
      <div class="row">
        <h2 class="month">{monthLabel}</h2>
        <nav class="tabs" aria-label="Monat wählen">
          <button type="button" onclick={() => openPause()} class:on={pauseOpen}>Pause eintragen</button>
          {#if data.hasPrev}<a href="?monat={data.prevMonth}" data-sveltekit-noscroll aria-label="Vorheriger Monat">‹ Zurück</a>{/if}
          {#if !data.isCurrent}<a href="?" data-sveltekit-noscroll>Heute</a>{/if}
          {#if !data.isCurrent}<a href="?monat={data.nextMonth}" data-sveltekit-noscroll aria-label="Nächster Monat">Weiter ›</a>{/if}
        </nav>
      </div>

      {#if pauseOpen}
        <form method="POST" action="?/addPause" class="pauseform" use:enhance={() => async ({ result, update }) => { await update({ reset: false }); if (result.type === 'success') pauseOpen = false; }}>
          <fieldset class="kinds">
            <legend class="small muted">Art</legend>
            {#each Object.entries(PAUSE_KINDS) as [key, k]}
              <label class="kind {key}" class:sel={pKind === key}><input type="radio" name="kind" value={key} bind:group={pKind} /><PauseIcon kind={key} /> {k.label}</label>
            {/each}
          </fieldset>
          <label class="small">Von <input type="date" id="pause-start" name="start" bind:value={pStart} required onchange={() => { if (!pEnd || pEnd < pStart) pEnd = pStart; }} /></label>
          <label class="small">Bis <input type="date" id="pause-end" name="end" bind:value={pEnd} min={pStart} /></label>
          <input type="text" id="pause-note" name="note" bind:value={pNote} placeholder="Notiz, z. B. Erkältung oder Engadin" />
          <button class="btn">Speichern</button>
          <button type="button" class="btn ghost" onclick={() => (pauseOpen = false)}>Abbrechen</button>
          {#if form?.pauseError}<span class="small delta-bad">{form.pauseError}</span>{/if}
        </form>
      {/if}

      <div class="cal" role="grid" aria-label="Aktivitäten im {monthLabel}">
        <div class="head" role="row">
          {#each WD as d}<div role="columnheader">{d}</div>{/each}
          <div role="columnheader" class="sumhead">Woche</div>
        </div>
        {#each data.weeks as w}
          <div class="week" role="row">
            {#each w.days as d}
              <div class="day {d.pause ? `paused p-${d.pause.kind}` : ''}" class:out={!d.inMonth} class:today={d.today} role="gridcell" title={d.pause ? pauseTip(d.pause) : null}>
                <div class="dayhead">
                  <span class="date">{Number(d.date.slice(8))}</span>
                  {#if !d.pause}<button type="button" class="addp" onclick={() => openPause(d.date)} aria-label="Pause ab {fmtShort(d.date)} eintragen" title="Pause eintragen">+</button>{/if}
                </div>
                {#if d.pauseLabel && d.pause}<span class="pchip p-{d.pause.kind}"><PauseIcon kind={d.pause.kind} size={12} /> {PAUSE_KINDS[d.pause.kind].label}</span>{/if}
                {#each d.acts as a}
                  <a class="act {a.type}" href={href(a)} title={tip(a) + (a.afterPause ? `\nKurz nach Pause (${PAUSE_KINDS[a.afterPause].plural})` : '')}>
                    <span class="ico"><ActivityIcon type={a.type} /></span>
                    <span class="txt"><span class="name">{title(a)}</span><span class="meta">{detail(a)}</span>{#if a.afterPause}<span class="after">nach Pause</span>{/if}</span>
                  </a>
                {/each}
              </div>
            {/each}
            <div class="sum" role="gridcell">
              {#if w.runs || w.tabata}
                {#if w.runs}<b>{fmtNum(w.km, 1)} km</b><span>{w.runs} {w.runs === 1 ? 'Lauf' : 'Läufe'}</span>{/if}
                {#if w.tabata}<span>{w.tabata} Tabata</span>{/if}
              {:else if !Object.keys(w.pauseKinds).length}<span class="muted">–</span>{/if}
              {#each Object.entries(w.pauseKinds) as [kind, n]}<span class="psum p-{kind}"><PauseIcon {kind} size={11} /> {n} {n === 1 ? 'Tag' : 'Tage'} {PAUSE_KINDS[kind as PauseKind].plural}</span>{/each}
            </div>
          </div>
        {/each}
      </div>
      <div class="legend small muted">
        <span><span class="dot run"></span>Lauf</span><span><span class="dot tabata"></span>Tabata / Kraft</span><span><span class="dot pause"></span>Pause</span><span>Klick öffnet die Aktivität · „+“ in einem Tag trägt ab dort eine Pause ein</span>
      </div>
      {#if data.monthPauses.length}
        <div class="plist">
          <h3>Pausen</h3>
          {#each data.monthPauses as p (p.id)}
            <form method="POST" action="?/deletePause" class="prow" use:enhance>
              <span class="pchip p-{p.kind}"><PauseIcon kind={p.kind} size={12} /> {PAUSE_KINDS[p.kind].label}</span>
              <span class="small">{pauseRange(p)}</span>
              {#if p.note}<span class="small muted">{p.note}</span>{/if}
              <input type="hidden" name="id" value={p.id} />
              <button class="btn ghost mini" title="Pause löschen">Löschen</button>
            </form>
          {/each}
        </div>
      {/if}
    </section>
  {/if}
</main>

<style>
  .review { display: grid; gap: 8px; }
  .counts { display: grid; gap: 2px; }
  .rv-list { display: flex; flex-wrap: wrap; gap: 8px; }
  .rv { display: grid; grid-template-columns: auto 1fr; column-gap: 8px; align-items: center; padding: 6px 10px; border: 1px solid var(--line); border-radius: 8px; color: var(--fg); text-decoration: none; font-size: 13px; --c: var(--muted); }
  .rv:hover { text-decoration: none; background: var(--soft); }
  .rv .lt { width: 10px; height: 10px; border-radius: 50%; background: var(--c); grid-row: span 2; }
  .rv.good { --c: var(--good); } .rv.mid { --c: #c9a227; } .rv.bad { --c: var(--bad); } .rv.unsure { --c: var(--accent-2); } .rv.info { --c: var(--accent); }
  .focus { margin: 0; padding: 8px 10px; border-radius: 6px; background: var(--soft); font-size: 14px; }
  .course { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 12px; margin-top: 8px; }
  .month { font-size: 20px; text-transform: capitalize; }
  .cal { display: grid; gap: 1px; background: var(--line); border: 1px solid var(--line); border-radius: 8px; overflow: hidden; }
  .head, .week { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)) 96px; gap: 1px; }
  .head > div { background: var(--panel); padding: 6px 8px; font: 600 11px var(--mono); text-transform: uppercase; letter-spacing: .06em; color: var(--muted); }
  .day { background: var(--panel); min-height: 92px; padding: 6px; display: flex; flex-direction: column; gap: 4px; min-width: 0; }
  .day.out { background: var(--bg); }
  .day.out .date { color: var(--muted); opacity: .6; }
  .date { font: 600 12px var(--mono); color: var(--muted); }
  .day.today .date { color: var(--panel); background: var(--accent); border-radius: 999px; padding: 0 7px; align-self: flex-start; }
  .act { display: flex; gap: 6px; align-items: flex-start; padding: 4px 6px; border-radius: 6px; text-decoration: none; color: var(--fg); min-width: 0; border-left: 3px solid; }
  .act.run { background: color-mix(in srgb, var(--accent) 12%, transparent); border-color: var(--accent); }
  .act.tabata { background: color-mix(in srgb, var(--accent-2) 12%, transparent); border-color: var(--accent-2); }
  .act:hover { text-decoration: none; filter: brightness(0.96); }
  .act:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
  .ico { flex: none; margin-top: 1px; }
  .act.run .ico { color: var(--accent); } .act.tabata .ico { color: var(--accent-2); }
  .txt { display: grid; min-width: 0; line-height: 1.25; }
  .name { font-size: 12px; font-weight: 600; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow-wrap: anywhere; }
  .meta { font-size: 11px; font-variant-numeric: tabular-nums; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .sum { background: var(--panel); padding: 8px; display: flex; flex-direction: column; justify-content: center; gap: 2px; font-size: 12px; font-variant-numeric: tabular-nums; }
  .sumhead { text-align: left; }
  .legend { display: flex; gap: 16px; flex-wrap: wrap; }
  .dot { display: inline-block; width: 10px; height: 10px; border-radius: 3px; margin-right: 6px; vertical-align: -1px; }
  .dot.run { background: var(--accent); } .dot.tabata { background: var(--accent-2); } .dot.pause { background: var(--pause); }
  .dayhead { display: flex; justify-content: space-between; align-items: center; }
  .addp { visibility: hidden; border: none; background: transparent; color: var(--muted); font: 600 14px var(--font); cursor: pointer; padding: 0 4px; border-radius: 4px; line-height: 1; }
  .day:hover .addp, .addp:focus-visible { visibility: visible; }
  .addp:hover { background: var(--soft); color: var(--fg); }
  .day.paused { background: repeating-linear-gradient(135deg, var(--panel), var(--panel) 6px, color-mix(in srgb, var(--pause) 14%, var(--panel)) 6px, color-mix(in srgb, var(--pause) 14%, var(--panel)) 12px); }
  .pchip, .psum { display: inline-flex; align-items: center; gap: 4px; font-size: 11px; font-weight: 600; color: var(--pause); align-self: flex-start; }
  .pchip { padding: 2px 6px; border-radius: 999px; background: color-mix(in srgb, var(--pause) 15%, var(--panel)); }
  .psum { font-weight: 500; }
  .after { color: var(--pause); font-weight: 600; font-size: 11px; }
  .pauseform { display: flex; flex-wrap: wrap; gap: 10px; align-items: flex-end; padding: 12px; border: 1px solid var(--line); border-radius: 8px; background: var(--bg); }
  .pauseform input[type=date], .pauseform input[type=text] { font: inherit; padding: 5px 8px; border: 1px solid var(--line); border-radius: 6px; background: var(--panel); color: var(--fg); }
  .pauseform input[type=text] { flex: 1 1 220px; }
  .pauseform label { display: grid; gap: 2px; }
  .kinds { display: flex; gap: 6px; border: none; padding: 0; margin: 0; flex-wrap: wrap; align-items: center; }
  .kinds legend { float: left; margin-right: 6px; }
  .kind { display: inline-flex !important; align-items: center; gap: 5px; padding: 5px 10px; border: 1px solid var(--line); border-radius: 999px; cursor: pointer; font-size: 13px; background: var(--panel); }
  .kind input { position: absolute; opacity: 0; pointer-events: none; }
  .kind.sel { border-color: var(--pause); color: var(--pause); background: color-mix(in srgb, var(--pause) 12%, var(--panel)); font-weight: 600; }
  .kind:has(input:focus-visible) { outline: 2px solid var(--accent); }
  .plist { display: grid; gap: 6px; }
  .prow { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
  .mini { padding: 2px 8px; font-size: 12px; }
</style>
