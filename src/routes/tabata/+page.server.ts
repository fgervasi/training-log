import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

// frühere Adresse
export const load: PageServerLoad = () => redirect(308, '/kraft');
