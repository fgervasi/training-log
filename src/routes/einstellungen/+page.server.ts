import { hrMax, hrMaxAction } from '$lib/server/protocol';
import { GOALS, WEEKLY } from '$lib/server/targets';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = () => ({ hrMax: hrMax(), weekly: WEEKLY.map(({ label, target }) => ({ label, target })), goal: GOALS.tenK.label });

export const actions: Actions = { hrmax: hrMaxAction };
