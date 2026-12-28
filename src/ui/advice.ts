/**
 * Turns colony state into plain statements of what is wrong and why. Pure functions, no DOM.
 * Reasons come from the scoring colonists themselves use (`evaluateOptions`), never from separate rules.
 */
import { committed, jobAt, storageLimit } from '../sim/buildings.ts';
import { BUILDER_SLOTS, BUILDINGS, COLONIST, IMMIGRATION, MINUTES_PER_DAY, ROADS } from '../sim/config.ts';
import { evaluateOptions } from '../sim/decisions.ts';
import { averageHappiness } from '../sim/immigration.ts';
import { buildingName, poorer } from './reasons.ts';
import type { ActionKind, Building, ColonyState, Ledger, Occupation, Resource } from '../sim/types.ts';

export type Target =
  | { kind: 'wage'; occupation: Occupation }
  | { kind: 'building'; id: number }
  | { kind: 'treasury' }
  | { kind: 'colony' };

export interface Problem {
  id: 'oxygen' | 'food' | 'treasury' | 'builders' | 'minerals' | 'happiness';
  urgent: boolean;
  title: string;
  cause: string;
  /** Where the player can act on it or learn more. */
  target: Target;
  /** Simulated minutes it must last before it is worth reporting. */
  delay: number;
}

const HOUR = 60;
/** Staffing gaps between shifts are normal, so only lasting ones are reported. */
const STAFFING_DELAY = 6 * HOUR;
const OXYGEN_WARNING_HOURS = 24;
const OXYGEN_URGENT_HOURS = 12;
const TREASURY_WARNING_DAYS = 3;
/** Too little of the first day has passed to judge a trend before this. */
const FORECAST_AFTER = 4 * HOUR;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const ordinal = (n: number) => ['first', 'second', 'third'][n - 1] ?? `number ${n}`;
export const income = (l: Ledger) => l.sales.meal + l.sales.entertainment;
export const savings = (s: ColonyState) => s.colonists.reduce((n, c) => n + c.credits, 0);

/** Net change per day, averaged over today and yesterday; null until there is enough to judge by. */
export function dailyChange(s: ColonyState, of: Resource | 'treasury'): number | null {
  if (s.minute < FORECAST_AFTER) return null;
  const minutes = (s.minute % MINUTES_PER_DAY) + (s.minute >= MINUTES_PER_DAY ? MINUTES_PER_DAY : 0);
  const net = of === 'treasury'
    ? [s.ledgerToday, s.ledgerYesterday].reduce((n, l) => n + income(l) - l.wages, 0)
    : [s.today, s.yesterday].reduce((n, day) => n + day[of].produced - day[of].used, 0);
  return (net / minutes) * MINUTES_PER_DAY;
}

/** Days until it runs out at the recent rate; null if it is not falling. */
export function daysLeft(s: ColonyState, of: Resource | 'treasury'): number | null {
  const change = dailyChange(s, of);
  // Changes that round to nothing are not a trend.
  return change !== null && change <= -0.5 ? (of === 'treasury' ? s.treasury : s.stock[of]) / -change : null;
}

export function duration(days: number): string {
  return days < 1 ? `about ${plural(Math.max(1, Math.round(days * 24)), 'hour')}` : `about ${plural(Math.round(days), 'day')}`;
}

const treasuryEmpty = (s: ColonyState) => s.treasury < Math.max(...Object.values(s.wages)) * COLONIST.payCoverHours;

/** Why nobody is taking the job at this place, judged by asking every colonist to choose now. */
export function whyUnstaffed(s: ColonyState, placeId: number, occupation: Occupation): string {
  const wage = s.wages[occupation];
  if (wage <= 0) return 'The wage is 0.';
  if (s.treasury < wage * COLONIST.payCoverHours) return 'The treasury cannot pay the wage.';

  let willing = 0;
  let weak = 0;
  let otherWork = 0;
  let saved = 0;
  const idle: Record<Exclude<ActionKind, 'work'>, number> = { rest: 0, eat: 0, play: 0 };
  for (const c of s.colonists) {
    if (c.energy < COLONIST.minWorkEnergy) { weak++; continue; }
    const best = evaluateOptions(s, c)[0]!;
    if (best.kind === 'work') {
      if (best.placeId === placeId) willing++;
      else otherWork++;
      continue;
    }
    idle[best.kind]++;
    // Would they work here if they had only a newcomer's savings?
    if (evaluateOptions(s, poorer(c)).find((o) => o.kind !== 'work' || o.placeId === placeId)?.kind === 'work') saved++;
  }
  const resting = idle.rest + idle.eat + idle.play;
  if (willing) return `${plural(willing, 'colonist')} would take the job after finishing what they are doing.`;
  if (weak > otherWork + resting) return `${weak} of ${s.colonists.length} colonists are too weak to work and need food.`;
  if (otherWork >= resting) return `Colonists prefer other jobs to this one at a wage of ${wage}.`;
  if (saved * 2 >= resting) {
    return `Colonists have savings of about ${Math.round(savings(s) / s.colonists.length)} credits each, so a wage of ${wage} does not tempt them.`;
  }
  const rather = idle.eat > idle.rest + idle.play ? 'eating' : idle.play > idle.rest ? 'entertainment' : 'resting';
  return `Colonists prefer ${rather} to working at a wage of ${wage}.`;
}

/** Why a resource is not being made fast enough, and where to act on it. */
function production(s: ColonyState, output: Resource): { staff: number; cause: string; target: Target } {
  const places = s.buildings.filter((b) => b.status === 'active' && BUILDINGS[b.type].industry?.output === output);
  const first = places[0];
  if (!first) return { staff: 0, cause: 'Nothing in the colony produces it.', target: { kind: 'colony' } };
  const { occupation, slots, perWorkerHour } = BUILDINGS[first.type].industry!;
  const staff = places.reduce((n, b) => n + committed(s, b.id, 'work'), 0);
  if (!staff) {
    return {
      staff, target: { kind: 'wage', occupation },
      cause: `No ${occupation}s are working. ${whyUnstaffed(s, first.id, occupation)}`,
    };
  }
  const rate = places.reduce((n, b) => n + committed(s, b.id, 'work') * perWorkerHour * b.yield, 0);
  const total = slots * places.length;
  return {
    staff, target: staff < total ? { kind: 'wage', occupation } : { kind: 'building', id: first.id },
    cause: `${staff} of ${plural(total, `${occupation} job`)} filled, making up to ${+rate.toFixed(1)} an hour.`,
  };
}

/** Everything wrong at this moment, most serious first. */
export function currentProblems(s: ColonyState): Problem[] {
  const n = s.colonists.length;
  const found: Problem[] = [];

  const hours = s.stock.oxygen / Math.max(1, n * COLONIST.oxygenUse);
  if (s.suffocating || hours < OXYGEN_WARNING_HOURS) {
    const { cause, target } = production(s, 'oxygen');
    found.push({
      id: 'oxygen', urgent: s.suffocating || hours < OXYGEN_URGENT_HOURS, delay: 0, cause, target,
      title: s.suffocating ? 'Oxygen has run out'
        : hours < 1 ? 'Oxygen is almost gone' : `Oxygen reserve lasts ${plural(Math.floor(hours), 'hour')}`,
    });
  }
  if (s.stock.food < n) {
    const { cause, target } = production(s, 'food');
    const out = s.stock.food < 1;
    found.push({
      id: 'food', urgent: out, delay: 0, cause, target,
      title: out ? 'Food has run out' : `Only ${plural(Math.floor(s.stock.food), 'meal')} left`,
    });
  }
  const funds = daysLeft(s, 'treasury');
  if (treasuryEmpty(s)) {
    found.push({
      id: 'treasury', urgent: true, delay: 0, target: { kind: 'treasury' }, title: 'Treasury cannot cover wages',
      cause: `Colonists hold ${Math.round(savings(s))} credits. Raise prices or lower wages.`,
    });
  } else if (funds !== null && funds < TREASURY_WARNING_DAYS) {
    found.push({
      id: 'treasury', urgent: false, delay: 0, target: { kind: 'treasury' },
      title: `Treasury empty in ${duration(funds)}`,
      cause: 'Wages cost more than sales bring in.',
    });
  }
  const sites = s.buildings.filter((b) => b.status === 'building');
  if (sites.length && sites.every((b) => committed(s, b.id, 'work') === 0)) {
    found.push({
      id: 'builders', urgent: false, delay: STAFFING_DELAY, target: { kind: 'wage', occupation: 'builder' },
      title: 'Construction halted: no builders', cause: whyUnstaffed(s, sites[0]!.id, 'builder'),
    });
  }
  const waiting = shortSite(s);
  if (waiting) {
    const { staff, cause, target } = production(s, 'minerals');
    if (!staff) {
      found.push({
        id: 'minerals', urgent: false, delay: STAFFING_DELAY, cause, target,
        title: `${buildingName(s, waiting)} is waiting for minerals`,
      });
    }
  }
  if (averageHappiness(s) < IMMIGRATION.minHappiness) {
    const mean = (key: 'energy' | 'leisure') => s.colonists.reduce((t, c) => t + c[key], 0) / Math.max(1, n);
    const [energy, leisure] = [mean('energy'), mean('leisure')];
    found.push({
      id: 'happiness', urgent: false, delay: 0, target: { kind: 'colony' }, title: 'Colonists are unhappy',
      cause: (energy < leisure ? `Energy averages ${Math.round(energy)} of 100; food restores it.`
        : `Leisure averages ${Math.round(leisure)} of 100; rest and entertainment restore it.`),
    });
  }
  return found.sort((a, b) => Number(b.urgent) - Number(a.urgent));
}

/** The next site in line for minerals, if the stock cannot supply it. */
export function shortSite(s: ColonyState): Building | undefined {
  const b = s.buildings.find((o) => o.status === 'awaiting');
  return b && s.stock.minerals < BUILDINGS[b.type].minerals ? b : undefined;
}

/** Reports problems only once they have lasted long enough to matter. */
export class ProblemTracker {
  private readonly since = new Map<string, number>();

  update(s: ColonyState): Problem[] {
    const now = currentProblems(s);
    for (const id of this.since.keys()) if (!now.some((p) => p.id === id)) this.since.delete(id);
    return now.filter((p) => {
      if (!this.since.has(p.id)) this.since.set(p.id, s.minute);
      return s.minute - this.since.get(p.id)! >= p.delay;
    });
  }
}

/** What a building is doing, and if it is idle, why. */
export function buildingStatus(s: ColonyState, b: Building): string[] {
  const spec = BUILDINGS[b.type];
  const staff = committed(s, b.id, 'work');
  if (b.status === 'awaiting') {
    const queue = s.buildings.filter((o) => o.status === 'awaiting');
    const place = queue.indexOf(b) + 1;
    const { staff: miners, cause } = production(s, 'minerals');
    return [
      `Waiting for minerals: ${ordinal(place)} in line, needs ${spec.minerals}, ${Math.floor(s.stock.minerals)} in stock.`,
      ...(place > 1 ? ['Projects are supplied in the order they were placed.'] : []),
      ...(shortSite(s) ? [miners ? `Mining: ${cause}` : cause] : []),
    ];
  }
  if (b.status === 'building') {
    return [
      staff ? `Being built: ${staff} of ${BUILDER_SLOTS} builders at work or on the way.`
        : `${b.labourDone > 0 ? 'Halted' : 'Not started'}: no builders. ${whyUnstaffed(s, b.id, 'builder')}`,
      `${b.labourDone.toFixed(1)} of ${spec.labour} labour hours done.`,
    ];
  }
  if (!spec.industry) return [];
  const job = jobAt(s, b);
  if (!job) return ['Not hiring: storage is full.'];
  return staff ? [`${staff} of ${plural(job.slots, `${job.occupation} job`)} filled.`]
    : [`Idle: no ${job.occupation}s. ${whyUnstaffed(s, b.id, job.occupation)}`];
}

/** What the colonists are doing, travel counted under its purpose. */
export function activity(s: ColonyState): string {
  const count = (kind: ActionKind) => s.colonists.filter((c) => c.plan?.kind === kind).length;
  const deciding = s.colonists.filter((c) => !c.plan).length;
  return `${count('work')} working, ${count('rest')} resting, ${count('eat')} eating, ${count('play')} at entertainment`
    + (deciding ? `, ${deciding} deciding what to do.` : '.');
}

/** Short staffing note for a wage row. */
export function staffing(s: ColonyState, occupation: Occupation): string {
  let filled = 0;
  let slots = 0;
  let full = false;
  for (const b of s.buildings) {
    const job = jobAt(s, b);
    if (!job && b.status === 'active' && BUILDINGS[b.type].industry?.occupation === occupation) {
      full ||= s.stock[BUILDINGS[b.type].industry!.output] >= storageLimit(s, BUILDINGS[b.type].industry!.output);
    }
    if (job?.occupation !== occupation) continue;
    slots += job.slots;
    filled += committed(s, b.id, 'work');
  }
  if (occupation === 'builder' && s.roadworks) {
    slots += ROADS.slots;
    filled += committed(s, s.roadworks.id, 'work');
  }
  if (slots) return `${filled} of ${slots} filled`;
  return full ? 'storage full' : occupation === 'builder' ? 'no projects' : 'no workplace';
}
