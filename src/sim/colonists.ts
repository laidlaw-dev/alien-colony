import { buildingById, freeBeds, jobFor, storageLimit } from './buildings.ts';
import { BUILDINGS, COLONIST, MINUTES_PER_HOUR } from './config.ts';
import { evaluateOptions } from './decisions.ts';
import { findRoute, groundCost, placePoint, tileCentre } from './paths.ts';
import { buildRoad, recordTrip } from './roads.ts';
import { random } from './rng.ts';
import type { Colonist, ColonyState, Good, Plan } from './types.ts';

const NAMES = ['Ada', 'Bo', 'Chen', 'Dara', 'Eli', 'Femi', 'Gita', 'Hugo', 'Ines', 'Jun', 'Kofi', 'Lena',
  'Milo', 'Nia', 'Omar', 'Pia', 'Quinn', 'Ravi', 'Sana', 'Tomas', 'Uma', 'Vik', 'Wren', 'Yara', 'Zane'];
const HOUR = 1 / MINUTES_PER_HOUR;
const clamp = (n: number) => Math.max(0, Math.min(100, n));

const DURATION: Record<Plan['kind'], number> = {
  work: COLONIST.shiftHours, eat: COLONIST.mealHours, play: COLONIST.playHours, rest: COLONIST.restHours,
};

export function addColonist(s: ColonyState, credits: number, x: number, y: number): Colonist {
  const id = s.nextId++;
  const index = s.colonists.length;
  const round = Math.floor(index / NAMES.length);
  const c: Colonist = {
    id, name: NAMES[index % NAMES.length]! + (round ? ` ${round + 1}` : ''), x, y,
    energy: 60 + random(s) * 30, leisure: 50 + random(s) * 30, happiness: 60,
    credits, homeId: null, ambition: 0.8 + random(s) * 0.4,
    plan: null, phase: 'act', minutesLeft: 0, route: [], considered: [],
  };
  s.colonists.push(c);
  return c;
}

export function assignHomes(s: ColonyState): void {
  for (const c of s.colonists) {
    if (c.homeId !== null) continue;
    c.homeId = s.buildings.find((b) => freeBeds(s, b) > 0)?.id ?? null;
  }
}

function decide(s: ColonyState, c: Colonist): void {
  c.considered = evaluateOptions(s, c).slice(0, 5);
  c.plan = c.considered[0]!;
  c.phase = 'travel';
  c.route = c.plan.placeId === null ? [] : findRoute(s, c, c.plan.placeId);
}

/** Buy at the current price. Returns false if the colonist cannot afford it. */
function buy(s: ColonyState, c: Colonist, good: Good): boolean {
  const price = s.prices[good];
  if (c.credits < price) return false;
  c.credits -= price;
  s.treasury += price;
  s.ledgerToday.sales[good] += price;
  return true;
}

/** Validate and pay for the plan on arrival. Conditions may have changed en route. */
function begin(s: ColonyState, c: Colonist, plan: Plan): boolean {
  if (plan.placeId !== null && !placePoint(s, plan.placeId)) return false;
  if (plan.kind === 'work' && !jobFor(s, plan.placeId)) return false;
  if (plan.kind === 'eat') {
    if (s.stock.food < 1 || !buy(s, c, 'meal')) return false;
    s.stock.food -= 1;
    s.today.food.used += 1;
  }
  if (plan.kind === 'play' && !buy(s, c, 'entertainment')) return false;
  c.phase = 'act';
  c.minutesLeft = DURATION[plan.kind] * MINUTES_PER_HOUR;
  return true;
}

function travel(s: ColonyState, c: Colonist, plan: Plan): void {
  const destination = placePoint(s, plan.placeId) ?? { x: c.x, y: c.y };
  const weak = c.energy < COLONIST.minWorkEnergy ? COLONIST.exhaustedSpeed : 1;
  for (let left = 1; ;) {
    const tile = c.route[0];
    const to = tile === undefined ? destination : tileCentre(tile);
    const distance = Math.hypot(to.x - c.x, to.y - c.y);
    const pace = (COLONIST.tilesPerHour * HOUR * weak) / groundCost(s, c);
    if (distance > pace * left) {
      c.x += ((to.x - c.x) / distance) * pace * left;
      c.y += ((to.y - c.y) / distance) * pace * left;
      c.energy -= COLONIST.energyDrain.travel * HOUR;
      return;
    }
    left -= distance / pace;
    c.x = to.x;
    c.y = to.y;
    if (tile === undefined) break;
    c.route.shift();
    recordTrip(s, tile);
  }
  if (!begin(s, c, plan)) c.plan = null;
}

/** One minute of paid labour. Returns false when the job has ended early. */
function work(s: ColonyState, c: Colonist, plan: Plan): boolean {
  const job = jobFor(s, plan.placeId);
  if (!job) return false;
  const due = s.wages[job.occupation] * HOUR;
  if (!plan.survival && (due <= 0 || s.treasury < due)) return false;
  const pay = Math.min(due, s.treasury);
  s.treasury -= pay;
  c.credits += pay;
  s.ledgerToday.wages += pay;
  c.energy -= COLONIST.energyDrain.work * HOUR;
  c.leisure -= COLONIST.leisureDrain.work * HOUR;
  const b = buildingById(s, plan.placeId);
  if (!b) buildRoad(s, HOUR);
  else if (b.status === 'building') b.labourDone += HOUR;
  else {
    const ind = BUILDINGS[b.type].industry!;
    const made = Math.min(ind.perWorkerHour * b.yield * HOUR, storageLimit(s, ind.output) - s.stock[ind.output]);
    s.stock[ind.output] += made;
    s.today[ind.output].produced += made;
  }
  return c.energy > 0;
}

function act(s: ColonyState, c: Colonist, plan: Plan): void {
  let going = true;
  if (plan.kind === 'work') going = work(s, c, plan);
  else if (plan.kind === 'eat') c.energy += (COLONIST.mealEnergy / COLONIST.mealHours) * HOUR;
  else if (plan.kind === 'play') c.leisure += COLONIST.playLeisure * HOUR;
  else if (c.leisure < COLONIST.restLeisureCap) {
    c.leisure += COLONIST.restLeisure * (c.homeId === null ? COLONIST.homelessRestFactor : 1) * HOUR;
  }
  c.minutesLeft -= 1;
  if (!going || c.minutesLeft <= 0) c.plan = null;
}

/** Where happiness is heading given current circumstances. */
export function happinessTarget(s: ColonyState, c: Colonist): number {
  const wealth = 100 * (c.credits / (c.credits + 60));
  const target = 0.35 * c.energy + 0.35 * c.leisure + 0.15 * wealth + (c.homeId === null ? 0 : 15);
  return clamp(target - (s.suffocating ? 30 : 0));
}

export function updateColonist(s: ColonyState, c: Colonist): void {
  if (!c.plan) decide(s, c);
  const plan = c.plan!;
  const resting = plan.kind === 'rest' && c.phase === 'act';

  if (resting && c.energy < COLONIST.restEnergyCap) {
    c.energy += COLONIST.restEnergy * HOUR;
  } else {
    c.energy -= (COLONIST.energyDrain.base + (s.suffocating ? COLONIST.energyDrain.suffocating : 0)) * HOUR;
  }
  c.leisure -= COLONIST.leisureDrain.base * HOUR;

  if (c.phase === 'travel') travel(s, c, plan);
  else act(s, c, plan);

  c.energy = clamp(c.energy);
  c.leisure = clamp(c.leisure);
  // Happiness follows circumstances with a time constant of about 12 hours.
  c.happiness += (happinessTarget(s, c) - c.happiness) * (HOUR / 12);
}
