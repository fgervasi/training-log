<script lang="ts">
  import HrMaxForm from '$lib/components/HrMaxForm.svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
</script>

<main class="page">
  <h1>Einstellungen</h1>
  <section class="panel">
    <h2>Maximale Herzfrequenz</h2>
    <p class="small muted">Grundlage für den Zielpuls im 4×4. Solange kein eigener Wert eingetragen ist, gilt der Zielbereich nur als Richtwert.</p>
    <HrMaxForm hrMax={data.hrMax?.value} own={data.hrMax?.own} {form} />
  </section>
  <section class="panel">
    <h2>Ziele</h2>
    <p>Pro Woche: {data.weekly.map((w) => `${w.target} ${w.label}`).join(', ')}. Langfristig: {data.goal}.</p>
    <p class="small muted">Die Ziele stehen in <code>src/lib/server/targets.ts</code>.</p>
  </section>
</main>
