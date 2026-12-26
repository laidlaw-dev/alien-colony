import { BUILDER_SLOTS, BUILDINGS, BUILDING_SIZE, MAP, ROADS } from './config.ts';
import type { ActionKind, Building, BuildingType, ColonyState, Occupation, Resource, Vec } from './types.ts';

export type Result = { ok: true } | { ok: false; reason: string };

export function buildingById(s: ColonyState, id: number | null): Building | undefined {
  return id === null ? undefined : s.buildings.find((b) => b.id === id);
}

export function centre(b: { x: number; y: number }): Vec {
  return { x: b.x + BUILDING_SIZE / 2, y: b.y + BUILDING_SIZE / 2 };
}

/** Fraction of the footprint that covers ore. */
export function oreCoverage(s: ColonyState, x: number, y: number): number {
  let n = 0;
  for (let dy = 0; dy < BUILDING_SIZE; dy++) {
    for (let dx = 0; dx < BUILDING_SIZE; dx++) {
      if (s.ore.includes((y + dy) * MAP.width + x + dx)) n++;
    }
  }
  return n / BUILDING_SIZE ** 2;
}

export function canPlace(s: ColonyState, type: BuildingType, x: number, y: number): Result {
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 ||
      x + BUILDING_SIZE > MAP.width || y + BUILDING_SIZE > MAP.height) {
    return { ok: false, reason: 'Outside the map' };
  }
  if (s.buildings.some((b) => Math.abs(b.x - x) < BUILDING_SIZE && Math.abs(b.y - y) < BUILDING_SIZE)) {
    return { ok: false, reason: 'Overlaps another building' };
  }
  if (type === 'mine' && oreCoverage(s, x, y) === 0) {
    return { ok: false, reason: 'Mines must cover an ore deposit' };
  }
  return { ok: true };
}

export function addBuilding(
  s: ColonyState, type: BuildingType, x: number, y: number, status: Building['status'],
): Building {
  const b: Building = {
    id: s.nextId++, type, x, y, status,
    labourDone: status === 'active' ? BUILDINGS[type].labour : 0,
    yield: type === 'mine' ? oreCoverage(s, x, y) : 1,
  };
  s.buildings.push(b);
  s.terrainVersion += 1;
  return b;
}

/** Total stock the completed buildings can hold. */
export function storageLimit(s: ColonyState, r: Resource): number {
  let total = 0;
  for (const b of s.buildings) {
    const ind = BUILDINGS[b.type].industry;
    if (b.status === 'active' && ind?.output === r) total += ind.storage;
  }
  return total;
}

/** Colonists who are at, or on their way to, this place for the given purpose. */
export function committed(s: ColonyState, placeId: number, kind: ActionKind): number {
  return s.colonists.filter((c) => c.plan?.kind === kind && c.plan.placeId === placeId).length;
}

export interface Job {
  occupation: Occupation;
  slots: number;
}

/** The work currently on offer at a building, or null when it needs none. */
export function jobAt(s: ColonyState, b: Building): Job | null {
  if (b.status === 'awaiting') return null;
  if (b.status === 'building') return { occupation: 'builder', slots: BUILDER_SLOTS };
  const ind = BUILDINGS[b.type].industry;
  if (!ind || s.stock[ind.output] >= storageLimit(s, ind.output)) return null;
  return { occupation: ind.occupation, slots: ind.slots };
}

export function freeBeds(s: ColonyState, b: Building): number {
  if (b.type !== 'habitat' || b.status !== 'active') return 0;
  return BUILDINGS.habitat.capacity - s.colonists.filter((c) => c.homeId === b.id).length;
}

export function totalFreeBeds(s: ColonyState): number {
  return s.buildings.reduce((n, b) => n + freeBeds(s, b), 0);
}

/** The job at one place, whether a building or the roadworks. */
export function jobFor(s: ColonyState, placeId: number | null): Job | null {
  if (s.roadworks && s.roadworks.id === placeId) return { occupation: 'builder', slots: ROADS.slots };
  const b = buildingById(s, placeId);
  return b ? jobAt(s, b) : null;
}

/** Every place currently hiring, roadworks included. */
export function jobs(s: ColonyState): (Job & { placeId: number })[] {
  const all: (Job & { placeId: number })[] = [];
  const places = s.buildings.map((b) => b.id);
  if (s.roadworks) places.push(s.roadworks.id);
  for (const placeId of places) {
    const job = jobFor(s, placeId);
    if (job) all.push({ ...job, placeId });
  }
  return all;
}

export function openJobs(s: ColonyState): number {
  return jobs(s).reduce((n, j) => n + Math.max(0, j.slots - committed(s, j.placeId, 'work')), 0);
}

/** Give unallocated minerals to waiting sites, oldest designation first. */
export function allocateMinerals(s: ColonyState): void {
  for (const b of s.buildings) {
    if (b.status !== 'awaiting') continue;
    const cost = BUILDINGS[b.type].minerals;
    // Strict ordering: a cheap later site must not starve an expensive earlier one.
    if (s.stock.minerals < cost) return;
    s.stock.minerals -= cost;
    s.today.minerals.used += cost;
    b.status = 'building';
  }
}
