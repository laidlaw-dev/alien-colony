import {
  addBuilding, allocateMinerals, buildingById, canPlace, type Result,
} from './buildings.ts';
import { addColonist, assignHomes, updateColonist } from './colonists.ts';
import {
  BUILDINGS, COLONIST, IMMIGRATION, MAP, MINUTES_PER_DAY, MINUTES_PER_HOUR, PRICE_LIMITS, START, WAGE_LIMITS,
} from './config.ts';
import { tryImmigration } from './immigration.ts';
import { clearRoads, closeRoadworks, emptyTraffic, fadeTraffic, proposeRoad } from './roads.ts';
import { random } from './rng.ts';
import type { BuildingType, ColonyState, Flows, Good, Ledger, Occupation } from './types.ts';

const LOG_LIMIT = 60;

const emptyFlows = (): Flows => ({
  oxygen: { produced: 0, used: 0 },
  food: { produced: 0, used: 0 },
  minerals: { produced: 0, used: 0 },
});

const emptyLedger = (): Ledger => ({ sales: { meal: 0, entertainment: 0 }, wages: 0 });

export function createColony(seed: number): ColonyState {
  const s: ColonyState = {
    minute: 0, rng: seed | 0, nextId: 1, treasury: START.treasury,
    stock: { ...START.stock },
    wages: { technician: START.wage, farmer: START.wage, miner: START.wage, builder: START.wage },
    prices: { ...START.prices },
    ore: [], buildings: [], roads: [], roadworks: null, traffic: emptyTraffic(), terrainVersion: 0, colonists: [], suffocating: false,
    today: emptyFlows(), yesterday: emptyFlows(),
    ledgerToday: emptyLedger(), ledgerYesterday: emptyLedger(), log: [],
  };

  // One guaranteed deposit for the starting mine, the rest scattered by seed.
  const ore = new Set<number>();
  const deposit = (x: number, y: number) => {
    for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 3; dx++) ore.add((y + dy) * MAP.width + x + dx);
  };
  deposit(24, 5);
  for (let i = 0; i < 5; i++) {
    deposit(Math.floor(random(s) * (MAP.width - 3)), Math.floor(random(s) * (MAP.height - 3)));
  }
  s.ore = [...ore].sort((a, b) => a - b);

  const home = addBuilding(s, 'habitat', 15, 10, 'active');
  addBuilding(s, 'habitat', 15, 13, 'active');
  addBuilding(s, 'farm', 11, 12, 'active');
  addBuilding(s, 'oxygen', 19, 12, 'active');
  addBuilding(s, 'mine', 24, 5, 'active');
  for (let i = 0; i < START.colonists; i++) {
    addColonist(s, START.colonistCredits, home.x + random(s) * 4, home.y + random(s) * 4);
  }
  assignHomes(s);
  log(s, 'Colony founded.');
  return s;
}

function log(s: ColonyState, text: string): void {
  s.log.push({ minute: s.minute, text });
  if (s.log.length > LOG_LIMIT) s.log.shift();
}

/** Advance the colony by one simulated minute. */
export function step(s: ColonyState): void {
  allocateMinerals(s);

  const breath = (s.colonists.length * COLONIST.oxygenUse) / MINUTES_PER_HOUR;
  const inhaled = Math.min(breath, s.stock.oxygen);
  s.stock.oxygen -= inhaled;
  s.today.oxygen.used += inhaled;
  const suffocating = inhaled < breath;
  if (suffocating !== s.suffocating) {
    s.suffocating = suffocating;
    log(s, suffocating ? 'Oxygen has run out!' : 'Oxygen supply restored.');
  }

  const hadFood = s.stock.food >= 1;
  for (const c of s.colonists) updateColonist(s, c);
  if (hadFood && s.stock.food < 1) log(s, 'Food has run out!');

  for (const b of s.buildings) {
    if (b.status === 'building' && b.labourDone >= BUILDINGS[b.type].labour) {
      b.status = 'active';
      log(s, `${BUILDINGS[b.type].label} completed.`);
      // Builders on site or en route were hired for construction, not production.
      for (const c of s.colonists) {
        if (c.plan?.kind === 'work' && c.plan.placeId === b.id) c.plan = null;
      }
      assignHomes(s);
    }
  }

  if (s.roadworks?.tiles.length === 0) {
    closeRoadworks(s);
    log(s, 'Stretch of road completed.');
  }

  s.minute += 1;
  if (s.minute % MINUTES_PER_HOUR === 0) fadeTraffic(s);
  if (s.minute % (IMMIGRATION.intervalHours * MINUTES_PER_HOUR) === 0) {
    const name = tryImmigration(s);
    if (name) log(s, `${name} has immigrated.`);
  }
  if (s.minute % MINUTES_PER_DAY === 0) {
    s.yesterday = s.today;
    s.today = emptyFlows();
    s.ledgerYesterday = s.ledgerToday;
    s.ledgerToday = emptyLedger();
    const tiles = proposeRoad(s);
    if (tiles) log(s, `Roadworks begun on a busy path (${tiles} ${tiles === 1 ? 'tile' : 'tiles'}).`);
  }
}

// --- Player commands: the only ways the player may influence the colony. ---

export function placeBuilding(s: ColonyState, type: BuildingType, x: number, y: number): Result {
  const allowed = canPlace(s, type, x, y);
  if (allowed.ok) {
    clearRoads(s, x, y);
    addBuilding(s, type, x, y, 'awaiting');
    log(s, `${BUILDINGS[type].label} designated.`);
  }
  return allowed;
}

/** Abandon an unfinished site, recovering minerals for the labour not yet done. */
export function cancelSite(s: ColonyState, id: number): Result {
  const b = buildingById(s, id);
  if (!b || b.status === 'active') return { ok: false, reason: 'Not a construction site' };
  if (b.status === 'building') {
    const spec = BUILDINGS[b.type];
    const refund = spec.minerals * Math.max(0, 1 - b.labourDone / spec.labour);
    s.stock.minerals += refund;
    s.today.minerals.used -= refund;
  }
  s.buildings = s.buildings.filter((o) => o !== b);
  s.terrainVersion += 1;
  for (const c of s.colonists) if (c.plan?.placeId === id) c.plan = null;
  log(s, `${BUILDINGS[b.type].label} site cancelled.`);
  return { ok: true };
}

export function setWage(s: ColonyState, occupation: Occupation, wage: number): void {
  if (!Number.isFinite(wage)) return;
  s.wages[occupation] = Math.max(WAGE_LIMITS.min, Math.min(WAGE_LIMITS.max, wage));
}

export function setPrice(s: ColonyState, good: Good, price: number): void {
  if (!Number.isFinite(price)) return;
  s.prices[good] = Math.max(PRICE_LIMITS.min, Math.min(PRICE_LIMITS.max, price));
}
