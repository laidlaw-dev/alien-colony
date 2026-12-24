import { openJobs, totalFreeBeds } from './buildings.ts';
import { IMMIGRATION, MAP } from './config.ts';
import { addColonist, assignHomes } from './colonists.ts';
import type { ColonyState } from './types.ts';

export function averageHappiness(s: ColonyState): number {
  return s.colonists.reduce((n, c) => n + c.happiness, 0) / Math.max(1, s.colonists.length);
}

/** Everything currently deterring immigrants; an empty list means they will come. */
export function immigrationBlockers(s: ColonyState): string[] {
  const heads = s.colonists.length + 1;
  const blockers: string[] = [];
  if (totalFreeBeds(s) < 1) blockers.push('no free beds');
  if (averageHappiness(s) < IMMIGRATION.minHappiness) blockers.push(`happiness below ${IMMIGRATION.minHappiness}`);
  if (s.stock.food < heads * IMMIGRATION.foodPerHead) blockers.push('food reserve too low');
  if (s.stock.oxygen < heads * IMMIGRATION.oxygenPerHead) blockers.push('oxygen reserve too low');
  if (openJobs(s) < 1) blockers.push('no vacant jobs');
  return blockers;
}

/** Admit one newcomer if conditions allow. They bring their own credits. */
export function tryImmigration(s: ColonyState): string | null {
  if (immigrationBlockers(s).length > 0) return null;
  const c = addColonist(s, IMMIGRATION.credits, 0, MAP.height / 2);
  assignHomes(s);
  return c.name;
}
