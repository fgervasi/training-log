<script lang="ts" module>
  export interface Track {
    id: string | number;
    color: string;
    coords: [number, number][];
    /** Pixel rechts der Laufrichtung, damit Hin- und Rückweg nebeneinander sichtbar sind */
    offset?: number;
  }
  /** Beschriftung auf der Karte: Nummer oder Pfeil in Laufrichtung (Winkel in Grad ab Norden) */
  export interface MapLabel {
    coord: [number, number];
    text: string;
    angle: number;
    kind: 'number' | 'arrow';
  }
</script>

<script lang="ts">
  // Karte mit swisstopo-Vektorkarten (frei nutzbar, Quelle angeben) und MapLibre.
  import { onMount } from 'svelte';
  import type { GeoJSONSource, LngLatLike, Map as MapLibreMap, Marker } from 'maplibre-gl';
  import 'maplibre-gl/dist/maplibre-gl.css';

  interface Props {
    /** Spuren mit Koordinaten [lon, lat] */
    tracks?: Track[];
    /** Markierung [lon, lat] */
    marker?: LngLatLike | null;
    /** Koordinaten [lon, lat], auf die die Karte zoomt, sobald sie sich ändern (sonst auf alle Spuren) */
    focus?: [number, number][] | null;
    height?: number;
    labels?: MapLabel[];
  }
  let { labels = [], tracks = [], marker = null, focus = null, height = 420 }: Props = $props();
  const STYLES = {
    hell: 'https://vectortiles.geo.admin.ch/styles/ch.swisstopo.lightbasemap.vt/style.json',
    karte: 'https://vectortiles.geo.admin.ch/styles/ch.swisstopo.basemap.vt/style.json'
  };
  type StyleKey = keyof typeof STYLES;
  let style = $state<StyleKey>('hell');
  let el = $state<HTMLDivElement>();
  let map: MapLibreMap | undefined;
  let markerObj: Marker | null = null;
  let maplibre: typeof import('maplibre-gl') | undefined;
  let ready = $state(false);

  function drawTracks() {
    if (!map || !ready) return;
    for (const t of tracks) {
      const src = `track-${t.id}`;
      const data: GeoJSON.Feature<GeoJSON.LineString> = { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: t.coords } };
      const existing = map.getSource<GeoJSONSource>(src);
      if (existing) existing.setData(data);
      else {
        map.addSource(src, { type: 'geojson', data });
        map.addLayer({ id: src + '-casing', type: 'line', source: src, paint: { 'line-color': '#fff', 'line-width': 7, 'line-opacity': 0.8, 'line-offset': t.offset ?? 0 }, layout: { 'line-join': 'round', 'line-cap': 'round' } });
        map.addLayer({ id: src, type: 'line', source: src, paint: { 'line-color': t.color, 'line-width': 4, 'line-offset': t.offset ?? 0 }, layout: { 'line-join': 'round', 'line-cap': 'round' } });
      }
    }
    // Spuren entfernen, die nicht mehr gebraucht werden
    for (const l of map.getStyle().layers) {
      const m = l.id.match(/^track-(.+?)(-casing)?$/);
      if (m && !tracks.some((t) => String(t.id) === m[1])) map.removeLayer(l.id);
    }
    for (const id of Object.keys(map.getStyle().sources)) {
      const m = id.match(/^track-(.+)$/);
      if (m && !tracks.some((t) => String(t.id) === m[1])) map.removeSource(id);
    }
  }

  function fit(coords: [number, number][] = focus ?? tracks.flatMap((t) => t.coords), duration = 0) {
    if (!map || !coords.length) return;
    const b = coords.reduce<[number, number, number, number]>((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [180, 90, -180, -90]);
    map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: 40, duration, maxZoom: 16 });
  }

  onMount(() => {
    let cancelled = false;
    (async () => {
      const lib = (await import('maplibre-gl')).default;
      if (cancelled || !el) return;
      maplibre = lib;
      const m = new lib.Map({ container: el, style: STYLES[style], attributionControl: false });
      map = m;
      m.addControl(new lib.AttributionControl({ compact: true, customAttribution: '© swisstopo' }));
      m.addControl(new lib.NavigationControl({ showCompass: false }), 'top-right');
      m.on('style.load', () => { ready = true; drawTracks(); });
      m.once('load', () => fit());
    })();
    return () => { cancelled = true; map?.remove(); };
  });

  $effect(() => { tracks; drawTracks(); });
  // Bei neuem Fokus hinzoomen; reduzierte Bewegung respektieren
  $effect(() => {
    const f = focus;
    if (!ready || !f?.length) return;
    fit(f, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 400);
  });
  $effect(() => {
    // `marker` und `ready` zuerst lesen: Sonst hängt der Effekt nur von nicht reaktiven Variablen ab
    // und läuft nach dem Laden der Karte nie wieder.
    const pos = marker;
    if (!ready || !map || !maplibre) return;
    if (!pos) { markerObj?.remove(); markerObj = null; return; }
    if (!markerObj) markerObj = new maplibre.Marker({ color: '#18232b', scale: 0.7 });
    markerObj.setLngLat(pos).addTo(map);
  });
  // Nummern und Pfeile, leicht nach rechts der Laufrichtung versetzt wie die Linien
  $effect(() => {
    const list = labels;
    if (!ready || !map || !maplibre) return;
    const lib = maplibre, m = map;
    const placed = list.map((l) => {
      const node = document.createElement('div'), inner = document.createElement('span');
      node.className = `map-label ${l.kind}`; inner.textContent = l.text; node.append(inner);
      if (l.kind === 'arrow') inner.style.transform = `rotate(${l.angle}deg)`;
      const rad = (l.angle * Math.PI) / 180, by = 4;
      return new lib.Marker({ element: node, offset: [Math.cos(rad) * by, Math.sin(rad) * by] }).setLngLat(l.coord).addTo(m);
    });
    return () => placed.forEach((x) => x.remove());
  });
  function setStyle(s: StyleKey) { style = s; ready = false; map?.setStyle(STYLES[s]); }
</script>

<div class="wrap" style:height="{height}px">
  <div class="map" bind:this={el}></div>
  <div class="switch tabs">
    <button class:on={style === 'hell'} onclick={() => setStyle('hell')}>Hell</button>
    <button class:on={style === 'karte'} onclick={() => setStyle('karte')}>Karte</button>
  </div>
</div>

<style>
  .wrap { position: relative; border-radius: 8px; overflow: hidden; border: 1px solid var(--line); }
  .map { position: absolute; inset: 0; }
  .map :global(.map-label) { pointer-events: none; }
  .map :global(.map-label span) { display: grid; place-items: center; }
  .map :global(.map-label.number span) { width: 22px; height: 22px; border-radius: 50%; background: #18232b; color: #fff; font: 700 13px var(--font); border: 2px solid #fff; }
  .map :global(.map-label.arrow span) { width: 18px; height: 18px; color: #18232b; font-size: 15px; line-height: 1; text-shadow: 0 0 2px #fff, 0 0 2px #fff, 0 0 3px #fff; }
  .switch { position: absolute; left: 10px; top: 10px; }
  .switch button { background: var(--panel); }
  .switch button.on { background: var(--fg); }
</style>
