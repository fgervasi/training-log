import { json } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import { runSync, lastSync } from '$lib/server/sync';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = () => json(lastSync());
export const POST: RequestHandler = async () => json(await runSync(env));
