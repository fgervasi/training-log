<script lang="ts">
  // Startseite für den Moment nach dem Training: letzte Einheit, Woche, Etappenziel, Tendenz
  import ActivityIcon from '$lib/components/ActivityIcon.svelte';
  import PauseIcon from '$lib/components/PauseIcon.svelte';
  import { PAUSE_KINDS } from '$lib/pause-kinds';
  import { fmtDate, fmtNum, fmtTime } from '$lib/format';
  import { onMount } from 'svelte';
  import { invalidateAll } from '$app/navigation';
  import type { ActivityType, Status } from '$lib/types';
  import type { SyncResult } from '$lib/server/sync';
  import type { WeekCount } from '$lib/server/feedback';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  const AUTO_SYNC_H = 2;   // automatisch synchronisieren, wenn der letzte Sync älter ist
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

  const day = (d: string, o: Intl.DateTimeFormatOptions): string => new Date(d + 'T12:00:00Z').toLocaleDateString('de-CH', { ...o, timeZone: 'UTC' });
  const href = (a: { type: ActivityType; id: number }): string => (a.type === 'run' ? `/laeufe/${a.id}` : `/kraft/${a.id}`);
  const STATUS: Record<Status, string> = { good: 'Gut', mid: 'Teilweise', bad: 'Handlungsbedarf', unsure: 'Unsicher', info: 'Stabil' };
  // Ziele, die wegen Pausen auf 0 gekürzt sind und nicht trainiert wurden, ausblenden
  const shown = (list: WeekCount[]): WeekCount[] => list.filter((c) => c.target > 0 || c.n > 0);
  const STATE = { done: 'Geschafft', now: 'Aktuell', next: 'Später' };
</script>

<main class="page">
  <div class="row">
    <h1>Heute</h1>
    <div class="row small">
      <span class="muted" aria-live="polite">{#if syncing}Synchronisiere Garmin und Notion …{:else if syncMsg}{syncMsg}{:else if data.sync}Zuletzt synchronisiert {ago(data.sync.at)}{#if data.sync.errors.length}{' · '}<span class="delta-bad">{data.sync.errors.join(' · ')}</span>{/if}{:else}Noch nie synchronisiert{/if}</span>
      <button class="btn" onclick={sync} disabled={syncing}>{syncing ? 'Läuft …' : 'Neue Aktivitäten holen'}</button>
    </div>
  </div>

  {#if !data.total || !data.latest}
    <div class="empty">Noch keine Aktivitäten. Klicke auf «Neue Aktivitäten holen» oder importiere deinen Garmin-Export mit <code>pnpm run import -- &lt;Pfad&gt;</code>.</div>
  {:else}
    {@const s = data.latest}
    {@const v = s.verdict}
    <section class="panel latest {v?.status ?? 'info'}">
      <div class="row">
        <p class="muted small kicker"><ActivityIcon type={s.type} /> Deine letzte Einheit · {s.label} · {fmtDate(s.start_time)}, {fmtTime(s.start_time)}</p>
        {#if v}<span class="tag"><span class="lt" aria-hidden="true"></span>{v.title}</span>{/if}
      </div>
      <h2 class="lead">{v?.headline ?? `${s.label} erfasst`}</h2>

      {#if s.intervals.length}
        <div class="ivs">
          {#each s.intervals as iv}
            <div><span class="muted small">{iv.n}{iv.slope ? ` · ${iv.slope}` : ''}</span><b>{fmtNum(iv.hr)} <small>bpm</small></b><span class="small">{iv.pace}/km</span></div>
          {/each}
        </div>
      {/if}

      {#if s.compare}
        <div class="cmp">
          <h3>Im Vergleich <span class="muted small">{s.compare.title}, höher ist besser</span></h3>
          <ol class="bars">
            {#each s.compare.points as p (p.id)}
              <li><a href={href({ type: s.type, id: p.id })} class:cur={p.id === s.id}>
                <span class="small val">{p.text}</span><span class="track"><span class="pt" style:bottom="calc({p.share} * (100% - 12px))"></span></span><span class="muted small">{day(p.date, { day: 'numeric', month: 'numeric' })}</span>
              </a></li>
            {/each}
          </ol>
        </div>
      {/if}

      {#if v?.tip}<p class="tip"><b>Nächstes Mal:</b> {v.tip}</p>{/if}
      {#if v?.facts.length}
        <details class="small"><summary>Alle Fakten</summary><ul class="facts">{#each v.facts as f}<li>{f.text}{#if f.ref}<span class="muted">{` · ${f.ref}`}</span>{/if}</li>{/each}</ul></details>
      {/if}
      <p class="small"><a href={href(s)}>Ganze Einheit ansehen</a></p>
    </section>

    <section class="panel">
      <h2>Diese Woche</h2>
      <ol class="week">
        {#each data.week as d (d.date)}
          <li class:today={d.today} class:paused={!!d.pause}>
            <span class="small dayname" aria-current={d.today ? 'date' : undefined}>{day(d.date, { weekday: 'short' })} {Number(d.date.slice(8))}</span>
            {#if d.pause}<span class="small pause"><PauseIcon kind={d.pause.kind} size={12} /> {PAUSE_KINDS[d.pause.kind].label}</span>{/if}
            {#each d.acts as a (a.id)}<a class="act {a.type} {a.status}" href={href(a)} title={a.title}><span class="lt" aria-hidden="true"></span>{a.label}<span class="sr">: {a.title}</span></a>{/each}
          </li>
        {/each}
      </ol>
      {#if data.review}
        {@const r = data.review}
        <p class="counts">{#each shown(r.nowCount) as c}<span class:delta-good={c.n >= c.target}>{c.n >= c.target ? '✓ ' : ''}{c.label} <b>{c.n}{c.target > 0 ? ` von ${c.target}` : ''}</b></span>{:else}<span class="muted">Keine Wochenziele (Pause)</span>{/each}</p>
        <p class="tip neutral"><b>Fokus:</b> {r.focus}</p>
        <details class="small">
          <summary>Rückblick letzte Woche ({r.range})</summary>
          <p class="muted">{r.summary}</p>
          <ul class="facts">{#each r.sessions as x (x.id)}<li><a href={href(x)}>{day(x.local_date, { weekday: 'short' })} {x.label}</a> <span class="muted">{x.title}</span></li>{/each}</ul>
        </details>
      {/if}
    </section>

    {#if data.path}
      {@const p = data.path}
      <section class="panel">
        <h2>{p.title}</h2>
        <ol class="stages">
          {#each p.stages as st, i}
            <li class={st.state} aria-current={st.state === 'now' ? 'step' : undefined}>
              <span class="small state">{STATE[st.state]}</span>
              <h3>{i + 1}. {st.title}</h3>
              <p class="small muted">{st.goal}</p>
              <p class="small now">{st.now}</p>
              {#if i === 0 && st.state === 'now'}
                <p class="recent small">{#each p.recent as x (x.id)}<a href="/laeufe/{x.id}" class:delta-good={x.ok} title={day(x.date, { day: 'numeric', month: 'long' })}>{x.ok ? '✓ ' : ''}{x.time}</a>{/each}</p>
              {/if}
            </li>
          {/each}
        </ol>
        <p class="tip neutral">{p.tip}</p>
      </section>
    {/if}

    <section class="panel">
      <h2>Komme ich vorwärts?</h2>
      <p class="muted small">Tendenz über mehrere Einheiten. Aufklappen zeigt, was dahintersteckt.</p>
      <div class="course">
        {#each data.course as c (c.key)}
          <details class={c.status}>
            <summary><span class="lt" aria-hidden="true"></span><b>{c.title}</b><span>{c.headline}</span><span class="tagtext small">{c.tag ?? STATUS[c.status]}</span></summary>
            <div class="more small">
              <ul class="facts">{#each c.facts as f}<li>{f.text}{#if f.ref}<span class="muted">{` · ${f.ref}`}</span>{/if}</li>{/each}</ul>
              {#if c.tip}<p><b>Tipp:</b> {c.tip}</p>{/if}
              {#if c.why}<p class="muted">{c.why}</p>{/if}
              {#if c.href}<p><a href={c.href}>Details zu {c.title}</a></p>{/if}
            </div>
          </details>
        {/each}
      </div>
    </section>
  {/if}
</main>

<style>
  .good { --c: var(--good); } .mid { --c: #c9a227; } .bad { --c: var(--bad); } .unsure { --c: var(--accent-2); } .info { --c: var(--accent); }
  .lt { display: inline-block; width: 10px; height: 10px; border-radius: 50%; background: var(--c); flex: none; }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .page { max-width: 900px; }
  .panel { padding: 20px; }
  .latest { gap: 16px; }
  .kicker { display: flex; align-items: center; gap: 6px; }
  .tag { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; font-weight: 600; }
  .lead { font-size: 24px; }
  .ivs { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
  .ivs div { display: grid; gap: 2px; border-top: 2px solid var(--line); padding-top: 8px; }
  .ivs b { font-size: 22px; font-variant-numeric: tabular-nums; line-height: 1.2; } .ivs small { font-size: 12px; font-weight: 400; color: var(--muted); }
  .cmp { display: grid; gap: 8px; }
  ol, ul { list-style: none; margin: 0; padding: 0; }
  .bars { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 8px; }
  .bars a { display: grid; gap: 4px; text-align: center; color: var(--fg); }
  .val { font-variant-numeric: tabular-nums; }
  .track { height: 56px; position: relative; background: linear-gradient(var(--line), var(--line)) center / 1px 100% no-repeat; } .pt { position: absolute; left: calc(50% - 6px); width: 12px; height: 12px; border-radius: 50%; background: var(--muted); }
  .bars a:hover .pt { background: var(--fg); } .bars a.cur .pt { background: var(--accent); } .bars a.cur .val { font-weight: 700; }
  .tip { padding: 10px 12px; border-radius: 6px; background: color-mix(in srgb, var(--c) 10%, transparent); font-size: 14px; } .tip.neutral { --c: var(--accent); }
  .facts { display: grid; gap: 4px; margin: 8px 0; }
  summary { cursor: pointer; }
  .week { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 6px; }
  .week li { border: 1px solid var(--line); border-radius: 8px; padding: 8px; min-height: 84px; display: grid; gap: 4px; align-content: start; }
  .week li.today { border-color: var(--accent); } .today .dayname { font-weight: 700; color: var(--accent); }
  .week li.paused { background: color-mix(in srgb, var(--pause) 8%, var(--panel)); } .pause { color: var(--pause); }
  .dayname { color: var(--muted); }
  .act { display: flex; align-items: center; gap: 6px; font-size: 13px; font-weight: 600; color: var(--fg); min-height: 24px; }
  .counts { display: flex; flex-wrap: wrap; gap: 4px 20px; font-size: 14px; }
  .stages { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; }
  .stages li { border-top: 3px solid var(--line); padding-top: 10px; display: grid; gap: 4px; align-content: start; }
  .stages .done { border-color: var(--good); } .stages .now { border-color: var(--accent); }
  .state { font-weight: 600; color: var(--muted); } li.now .state { color: var(--accent); } li.done .state { color: var(--good); }
  p.now { font-weight: 600; }
  .recent { display: flex; flex-wrap: wrap; gap: 4px 12px; font-variant-numeric: tabular-nums; }
  .course details { border-top: 1px solid var(--line); }
  .course summary { display: grid; grid-template-columns: 10px 130px 1fr auto; gap: 10px; align-items: center; padding: 12px 0; }
  .tagtext { color: var(--muted); }
  .more { display: grid; gap: 8px; padding: 0 0 14px 20px; }
  @media (max-width: 640px) {
    .panel { padding: 16px; } .lead { font-size: 20px; }
    .ivs { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .week, .stages { grid-template-columns: minmax(0, 1fr); }
    .week li { min-height: 0; display: flex; flex-wrap: wrap; gap: 4px 14px; align-items: center; } .dayname { width: 48px; }
    .course summary { grid-template-columns: 10px 1fr auto; } .course summary > span:nth-child(3) { grid-column: 2 / -1; grid-row: 2; }
  }
</style>
