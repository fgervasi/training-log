<script lang="ts">
  // Bewertung mit Ampel: Kernaussage, Fakten mit Sollwert, Tipp fürs nächste Mal, Erklärung
  import type { Status, Verdict } from '$lib/types';

  let { v, compact = false, href = null }: { v: Verdict; compact?: boolean; href?: string | null } = $props();
  const LABEL: Record<Status, string> = { good: 'Gut', mid: 'Teilweise', bad: 'Handlungsbedarf', unsure: 'Unsicher', info: 'Info' };
</script>

<svelte:element this={href ? 'a' : 'section'} {href} class="verdict panel {v.status}" class:compact>
  <div class="head">
    <span class="light" aria-hidden="true"></span>
    <span class="title">{v.title}</span>
    <span class="tag">{v.tag ?? LABEL[v.status]}</span>
  </div>
  <p class="headline">{v.headline}</p>
  {#if v.progress != null}<div class="prog" role="progressbar" aria-valuenow={Math.round(v.progress * 100)} aria-valuemin="0" aria-valuemax="100"><span style:width="{v.progress * 100}%"></span></div>{/if}
  {#if v.facts?.length}
    <ul class="facts">
      {#each v.facts as f}
        <li class:ok={f.ok === true} class:no={f.ok === false}>{f.text}{#if f.ref}<span class="ref">{` · ${f.ref}`}</span>{/if}</li>
      {/each}
    </ul>
  {/if}
  {#if v.tip}<p class="tip"><b>Nächstes Mal:</b> {v.tip}</p>{/if}
  {#if v.why}
    {#if compact}<p class="why">{v.why}</p>{:else}<details class="why"><summary>Warum ist das wichtig?</summary>{v.why}</details>{/if}
  {/if}
</svelte:element>

<style>
  .verdict { display: grid; gap: 8px; border-left: 4px solid var(--c); --c: var(--muted); color: var(--fg); text-decoration: none; }
  a.verdict:hover { text-decoration: none; filter: brightness(0.98); }
  .good { --c: var(--good); } .mid { --c: #c9a227; } .bad { --c: var(--bad); } .unsure { --c: var(--accent-2); } .info { --c: var(--accent); }
  .head { display: flex; align-items: center; gap: 8px; }
  .light { width: 12px; height: 12px; border-radius: 50%; background: var(--c); flex: none; }
  .title { font-weight: 650; }
  .tag { margin-left: auto; font: 600 11px var(--mono); text-transform: uppercase; letter-spacing: .05em; color: var(--c); }
  .headline { margin: 0; font-size: 18px; font-weight: 600; line-height: 1.3; }
  .compact .headline { font-size: 16px; }
  .prog { height: 8px; background: var(--soft); border-radius: 4px; overflow: hidden; }
  .prog span { display: block; height: 100%; background: var(--c); }
  .facts { margin: 0; padding: 0; list-style: none; display: grid; gap: 3px; font-size: 14px; }
  .facts li::before { content: '•'; color: var(--muted); margin-right: 6px; }
  .facts li.ok::before { content: '✓'; color: var(--good); }
  .facts li.no::before { content: '✗'; color: var(--bad); }
  .ref { color: var(--muted); }
  .tip { margin: 0; font-size: 14px; background: color-mix(in srgb, var(--c) 10%, transparent); padding: 8px 10px; border-radius: 6px; }
  .why { font-size: 13px; color: var(--muted); margin: 0; }
  .why summary { cursor: pointer; }
</style>
