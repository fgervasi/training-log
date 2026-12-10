// Bleibt JavaScript: SvelteKit und vite-plugin-svelte laden die Konfiguration direkt mit Node.
import adapter from '@sveltejs/adapter-node';

/** @type {import('@sveltejs/kit').Config} */
const config = { kit: { adapter: adapter() } };
export default config;
