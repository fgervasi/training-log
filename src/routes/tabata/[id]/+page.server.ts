import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

// frühere Adresse
export const load: PageServerLoad = ({ params }) => redirect(308, `/kraft/${encodeURIComponent(params.id)}`);
