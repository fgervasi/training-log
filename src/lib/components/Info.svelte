<script lang="ts">
  // Kleines ⓘ mit Erklärung: was der Wert misst, was gut ist, warum
  import type { Snippet } from 'svelte';

  let { children, label = 'Erklärung' }: { children: Snippet; label?: string } = $props();
</script>

<details class="info">
  <summary aria-label={label} title={label}>ⓘ</summary>
  <div class="pop">{@render children()}</div>
</details>

<style>
  .info { display: inline-block; position: relative; vertical-align: middle; font-size: 14px; font-weight: 400; }
  summary { list-style: none; cursor: pointer; color: var(--accent); font-size: 15px; line-height: 1; padding: 0 2px; }
  summary::-webkit-details-marker { display: none; }
  .pop { position: absolute; z-index: 20; top: 22px; left: -8px; width: min(340px, 80vw); background: var(--panel); color: var(--fg);
    border: 1px solid var(--line); border-radius: 8px; padding: 10px 12px; box-shadow: 0 6px 20px rgb(0 0 0 / 0.12); line-height: 1.45; }
  /* schmale Bildschirme: unten über die ganze Breite, damit nichts seitlich hinausragt */
  @media (max-width: 640px) { .pop { position: fixed; inset: auto 12px 12px; width: auto; max-height: 60vh; overflow-y: auto; } }
  .pop :global(p) { margin: 0 0 6px; } .pop :global(p:last-child) { margin: 0; }
</style>
