/**
 * Colonist decision making. Each option is scored as an estimated net benefit
 * per hour, travel included, and the best one wins. Colonists only see wages,
 * prices, distances and their own needs. A shortage matters to them only once
 * it hurts them personally (see relievesShortage).
 */
import { buildingById, centre, committed, jobAt } from './buildings.ts';
import { BUILDINGS, COLONIST, PRICES, UTILITY } from './config.ts';
import type { Building, Colonist, ColonyState, Plan, Vec } from './types.ts';

export function travelHours(from: Vec, to: Vec): number {
  return Math.hypot(to.x - from.x, to.y - from.y) / COLONIST.tilesPerHour;
}

/** Benefit of raising a 0-100 need; steeply higher when the need is unmet. */
function needGain(level: number, gain: number, weight: number): number {
  const before = 1 - level / 100;
  const after = 1 - Math.min(100, level + gain) / 100;
  return weight * (before ** 3 - after ** 3);
}

/** Subjective worth of one credit: the richer a colonist, the less it matters. */
export function creditValue(c: Colonist): number {
  return c.ambition / (1 + c.credits / UTILITY.wealthHalf);
}

/** Would working here help end a shortage this colonist is suffering from now? */
function relievesShortage(s: ColonyState, c: Colonist, b: Building): boolean {
  if (b.status !== 'active') return false;
  if (b.type === 'oxygen') return s.suffocating;
  return b.type === 'farm' && s.stock.food < 1 && c.energy < UTILITY.hungryBelow;
}

export function evaluateOptions(s: ColonyState, c: Colonist): Plan[] {
  const options: Plan[] = [];
  const worth = creditValue(c);
  const perHour = (benefit: number, hours: number, b: Building) =>
    benefit / (hours + travelHours(c, centre(b)));

  for (const b of s.buildings) {
    const job = jobAt(s, b);
    if (job && c.energy >= COLONIST.minWorkEnergy) {
      const wage = s.wages[job.occupation];
      const survival = relievesShortage(s, c, b);
      const paid = wage > 0 && s.treasury >= wage * COLONIST.payCoverHours;
      if ((paid || survival) && committed(s, b.id, 'work') < job.slots) {
        const hourly = (paid ? wage * worth : 0) + (survival ? UTILITY.survival : 0) - UTILITY.workEffort;
        options.push({
          kind: 'work', buildingId: b.id, survival,
          score: perHour(hourly * COLONIST.shiftHours, COLONIST.shiftHours, b),
        });
      }
    }
    if (b.status !== 'active') continue;
    if (b.type === 'farm' && s.stock.food >= 1 && c.credits >= PRICES.meal) {
      const benefit = needGain(c.energy, COLONIST.mealEnergy, UTILITY.hunger) - PRICES.meal * worth;
      options.push({ kind: 'eat', buildingId: b.id, score: perHour(benefit, COLONIST.mealHours, b) });
    }
    if (b.type === 'entertainment' && c.credits >= PRICES.entertainment &&
        committed(s, b.id, 'play') < BUILDINGS.entertainment.capacity) {
      const gain = needGain(c.leisure, COLONIST.playLeisure * COLONIST.playHours, UTILITY.leisure);
      const benefit = gain - PRICES.entertainment * worth;
      options.push({ kind: 'play', buildingId: b.id, score: perHour(benefit, COLONIST.playHours, b) });
    }
  }

  // Resting is always possible, so there is always at least one option.
  const home = buildingById(s, c.homeId);
  const factor = home ? 1 : COLONIST.homelessRestFactor;
  const recovered = Math.min(
    COLONIST.restLeisure * COLONIST.restHours * factor,
    Math.max(0, COLONIST.restLeisureCap - c.leisure),
  );
  const rest = needGain(c.leisure, recovered, UTILITY.leisure);
  options.push({
    kind: 'rest',
    buildingId: home?.id ?? null,
    score: home ? perHour(rest, COLONIST.restHours, home) : rest / COLONIST.restHours,
  });

  // Sort is stable, so equal scores resolve by building order: deterministic.
  return options.sort((a, b) => b.score - a.score);
}
