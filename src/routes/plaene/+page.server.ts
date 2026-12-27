import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

// frühere Adresse
export const load: PageServerLoad = ({ url }) => redirect(308, `/kraft/plaene${url.search}`);
