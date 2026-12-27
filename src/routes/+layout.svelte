<script lang="ts">
  import '../app.css';
  import { page } from '$app/state';
  import type { LayoutProps } from './$types';

  let { children }: LayoutProps = $props();
  // Bereiche mit ihren Unterseiten; die erste Unterseite ist der Einstieg
  const nav: { label: string; sub: [string, string][] }[] = [
    { label: 'Heute', sub: [['/', 'Heute']] },
    { label: 'Laufen', sub: [['/laeufe', 'Verlauf'], ['/strecken', 'Strecken']] },
    { label: 'Kraft', sub: [['/kraft', 'Verlauf'], ['/kraft/plaene', 'Pläne']] },
    { label: 'Kalender', sub: [['/kalender', 'Kalender']] },
    { label: 'Einstellungen', sub: [['/einstellungen', 'Allgemein'], ['/uebungen', 'Übungen zuordnen']] }
  ];
  const active = (href: string): boolean => (href === '/' ? page.url.pathname === '/' : page.url.pathname.startsWith(href));
  const area = $derived(nav.find((n) => n.sub.some(([href]) => active(href))));
  // die genaueste passende Unterseite: /kraft/plaene statt /kraft
  const current = $derived(area?.sub.map(([href]) => href).filter(active).sort((a, b) => b.length - a.length)[0]);
</script>

<svelte:head><title>Training Log</title></svelte:head>

<header>
  <div class="bar">
    <a class="brand" href="/">Training Log</a>
    <nav class="tabs" aria-label="Bereiche">
      {#each nav as n}
        <a href={n.sub[0][0]} class:on={n === area} aria-current={n === area ? 'true' : undefined}>{n.label}</a>
      {/each}
    </nav>
  </div>
  {#if area && area.sub.length > 1}
    <nav class="sub" aria-label={area.label}>
      {#each area.sub as [href, label]}<a {href} class:on={href === current} aria-current={href === current ? 'page' : undefined}>{label}</a>{/each}
    </nav>
  {/if}
</header>
{@render children()}

<style>
  header { background: var(--panel); border-bottom: 1px solid var(--line); position: sticky; top: 0; z-index: 5; }
  .bar { max-width: 1180px; margin: 0 auto; padding: 10px 20px; display: flex; align-items: center; gap: 24px; flex-wrap: wrap; }
  .brand { font-weight: 750; color: var(--fg); letter-spacing: -.01em; }
  .sub { max-width: 1180px; margin: 0 auto; padding: 0 20px; display: flex; gap: 20px; font-size: 14px; }
  .sub a { color: var(--muted); padding: 6px 0 8px; border-bottom: 2px solid transparent; } .sub a.on { color: var(--fg); font-weight: 600; border-color: var(--accent); }
  @media (max-width: 640px) { .bar { gap: 8px; } }
</style>
