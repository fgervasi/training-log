<script lang="ts" generics="T = unknown">
  // Observable Plot als Svelte-Komponente. `make(width)` liefert die Plot-Optionen.
  // `onhover` bekommt bei Plot.pointer den aktuellen Datensatz (oder null).
  import * as Plot from '@observablehq/plot';

  interface Props {
    make: (width: number, plot: typeof Plot) => Plot.PlotOptions;
    onhover?: ((value: T | null) => void) | null;
    height?: number;
  }
  let { make, onhover = null, height = 260 }: Props = $props();
  let el = $state<HTMLDivElement>();
  let width = $state(600);

  $effect(() => {
    if (!el) return;
    const ro = new ResizeObserver(([e]) => (width = Math.max(280, Math.floor(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  });

  $effect(() => {
    if (!el) return;
    const chart = Plot.plot({ width, height, style: { background: 'transparent', color: 'var(--fg)', fontSize: '12px' }, ...make(width, Plot) });
    if (onhover) chart.addEventListener('input', () => onhover((chart.value as T | undefined) ?? null));
    el.replaceChildren(chart);
    return () => chart.remove();
  });
</script>

<div class="plot" bind:this={el}></div>

<style>
  .plot { width: 100%; min-width: 0; }
  .plot :global(figure) { margin: 0; }
  .plot :global(h2) { font-size: 13px; }
</style>
