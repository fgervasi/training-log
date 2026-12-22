import { LOOP, loops4x4 } from '$lib/server/loops-4x4';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = () => ({
  ...loops4x4(),
  rules: { steepGrade: LOOP.steepGrade, startMarkM: LOOP.startMarkM, warm: LOOP.warm, lengthTolerance: LOOP.lengthTolerance, todayWarmS: LOOP.today.warmS }
});
