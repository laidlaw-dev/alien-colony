import { describe, expect, it } from 'vitest';
import { addBuilding, centre } from '../src/sim/buildings.ts';
import { COLONIST, MAP, MINUTES_PER_DAY, ROADS } from '../src/sim/config.ts';
import { findRoute, footprint, neighbours, tileIndex, travelHours } from '../src/sim/paths.ts';
import { fadeTraffic, proposeRoad, recordTrip, roadBlocker } from '../src/sim/roads.ts';
import { cancelSite, createColony, placeBuilding, setWage, step } from '../src/sim/simulation.ts';
import type { ColonyState } from '../src/sim/types.ts';

function run(s: ColonyState, minutes: number, each?: () => void): void {
  for (let i = 0; i < minutes; i++) {
    step(s);
    each?.();
  }
}

function develop(s: ColonyState): void {
  placeBuilding(s, 'entertainment', 19, 9);
  placeBuilding(s, 'habitat', 15, 7);
  placeBuilding(s, 'farm', 11, 9);
  placeBuilding(s, 'oxygen', 19, 15);
}

/** A colony with one colonist and a lone farm on otherwise open ground. */
function lonely() {
  const s = createColony(1);
  s.buildings = [];
  s.colonists.length = 1;
  const c = s.colonists[0]!;
  c.homeId = null;
  const farm = addBuilding(s, 'farm', 20, 10, 'active');
  return { s, c, farm };
}

function pave(s: ColonyState, y: number, from: number, to: number): void {
  for (let x = from; x <= to; x++) s.roads.push(tileIndex(x, y));
  s.terrainVersion += 1;
}

describe('paths', () => {
  it('cross open ground directly, in connected steps', () => {
    const { s, farm } = lonely();
    const from = { x: 5.5, y: 10.5 };
    const route = findRoute(s, from, farm.id);
    expect(route[0]).toBe(tileIndex(5, 10));
    expect(footprint(farm)).toContain(route.at(-1));
    for (let i = 1; i < route.length; i++) expect(neighbours(route[i - 1]!)).toContain(route[i]);
    const direct = Math.hypot(centre(farm).x - from.x, centre(farm).y - from.y);
    expect(travelHours(s, from, farm.id) * COLONIST.tilesPerHour).toBeLessThan(direct * 1.1);
  });

  it('go around other buildings, but still get out of an enclosure', () => {
    const { s, farm } = lonely();
    const wall = addBuilding(s, 'habitat', 12, 10, 'active');
    const route = findRoute(s, { x: 5.5, y: 10.5 }, farm.id);
    for (const i of footprint(wall)) expect(route).not.toContain(i);

    for (const [x, y] of [[3, 8], [5, 8], [7, 8], [3, 10], [7, 10], [3, 12], [5, 12], [7, 12]] as const) {
      addBuilding(s, 'habitat', x, y, 'active');
    }
    expect(footprint(farm)).toContain(findRoute(s, { x: 5.5, y: 10.5 }, farm.id).at(-1));
  });

  it('detour to use a road when that is quicker', () => {
    const { s, farm } = lonely();
    pave(s, 12, 5, 21);
    const route = findRoute(s, { x: 5.5, y: 10.5 }, farm.id);
    expect(route.filter((i) => s.roads.includes(i)).length).toBeGreaterThan(8);
  });

  it.each([false, true])('take as long as colonists expected (road: %s), and roads are faster and less tiring', (road) => {
    const walk = (paved: boolean) => {
      const { s, c, farm } = lonely();
      if (paved) pave(s, 10, 2, 19);
      Object.assign(c, { x: 2.5, y: 10.5, energy: 90, phase: 'travel', route: [] });
      c.plan = { kind: 'work', placeId: farm.id, score: 0 };
      c.route = findRoute(s, c, farm.id);
      const expected = travelHours(s, c, farm.id) * 60;
      let minutes = 0;
      while (c.phase === 'travel') {
        step(s);
        minutes++;
      }
      return { expected, minutes, energy: c.energy };
    };
    const trip = walk(road);
    expect(Math.abs(trip.minutes - trip.expected)).toBeLessThan(3);
    if (road) {
      const rough = walk(false);
      expect(trip.minutes).toBeLessThan(rough.minutes * 0.65);
      expect(trip.energy).toBeGreaterThan(rough.energy);
    }
  });
});

describe('road demand', () => {
  /** Lay the given daily traffic along a row of open ground. */
  const busy = (trips: number, length = 5) => {
    const { s } = lonely();
    for (let x = 2; x < 2 + length; x++) s.traffic[tileIndex(x, 3)] = trips;
    s.stock.minerals = 200;
    return s;
  };

  it('settles at the number of trips per day', () => {
    const { s } = lonely();
    for (let hour = 0; hour < 24 * 30; hour++) {
      if (hour % 2 === 0) recordTrip(s, 0);
      fadeTraffic(s);
    }
    expect(s.traffic[0]).toBeGreaterThan(11.5);
    expect(s.traffic[0]).toBeLessThan(12.5);
  });

  it('starts connected roadworks only where traffic justifies it, paid in minerals', () => {
    expect(proposeRoad(busy(ROADS.minTrips - 0.1))).toBe(0);
    const s = busy(ROADS.minTrips);
    s.traffic[tileIndex(30, 20)] = ROADS.minTrips; // busy, but not connected
    expect(proposeRoad(s)).toBe(5);
    expect(s.stock.minerals).toBe(200 - 5 * ROADS.minerals);
    expect(s.roadworks!.tiles).not.toContain(tileIndex(30, 20));
    expect(proposeRoad(s)).toBe(0);
  });

  it('gives way to buildings awaiting minerals and to the reserve', () => {
    const s = busy(20);
    s.stock.minerals = ROADS.mineralReserve;
    expect(roadBlocker(s)).toContain('reserve');
    s.stock.minerals = ROADS.mineralReserve + 2 * ROADS.minerals;
    expect(proposeRoad(s)).toBe(2);
    const t = busy(20);
    addBuilding(t, 'farm', 30, 20, 'awaiting');
    expect(proposeRoad(t)).toBe(0);
  });

  it('needs paid builders', () => {
    const s = createColony(1);
    for (let x = 14; x < 18; x++) s.traffic[tileIndex(x, 16)] = 50;
    s.stock.minerals = 200;
    setWage(s, 'builder', 0);
    proposeRoad(s);
    run(s, MINUTES_PER_DAY);
    expect(s.roads).toHaveLength(0);
    setWage(s, 'builder', 20);
    run(s, MINUTES_PER_DAY);
    expect(s.roads.length).toBeGreaterThanOrEqual(4);
  });

  it('building over a road removes it, and over roadworks abandons them with a refund', () => {
    const s = busy(20);
    proposeRoad(s);
    s.roads.push(tileIndex(10, 20));
    const c = s.colonists[0]!;
    c.plan = { kind: 'work', placeId: s.roadworks!.id, score: 0 };
    expect(placeBuilding(s, 'farm', 10, 20).ok).toBe(true);
    expect(s.roads).toHaveLength(0);
    expect(s.roadworks).not.toBeNull();
    expect(placeBuilding(s, 'farm', 3, 3).ok).toBe(true);
    expect(s.roadworks).toBeNull();
    expect(c.plan).toBeNull();
    expect(s.stock.minerals).toBe(200);
  });

  it('cancelling a site frees its ground for paths', () => {
    const { s, farm } = lonely();
    placeBuilding(s, 'habitat', 12, 10);
    const site = s.buildings.at(-1)!;
    const around = travelHours(s, { x: 5.5, y: 10.5 }, farm.id);
    cancelSite(s, site.id);
    expect(travelHours(s, { x: 5.5, y: 10.5 }, farm.id)).toBeLessThan(around);
  });
});

describe('emergence', () => {
  it.each([1, 2, 3])('a colony paves its own busy routes, then stops (seed %i)', (seed) => {
    const s = createColony(seed);
    develop(s);
    run(s, 40 * MINUTES_PER_DAY);
    const paved = s.roads.length;
    expect(paved).toBeGreaterThan(5);
    expect(new Set(s.roads).size).toBe(paved);
    for (const b of s.buildings) for (const i of footprint(b)) expect(s.roads).not.toContain(i);
    run(s, 40 * MINUTES_PER_DAY);
    expect(s.roads.length).toBeLessThan(paved + 8);
    expect(s.roads.length).toBeLessThan((MAP.width * MAP.height) / 20);

    // The same colony with its roads torn up spends longer on the move.
    const without = JSON.parse(JSON.stringify(s)) as ColonyState;
    const travelled = (t: ColonyState, keep: boolean) => {
      let minutes = 0;
      if (!keep) t.roads = [];
      t.terrainVersion += 1;
      run(t, 10 * MINUTES_PER_DAY, () => {
        if (!keep) t.traffic.fill(0); // prevents rebuilding
        minutes += t.colonists.filter((c) => c.plan && c.phase === 'travel').length;
      });
      return minutes;
    };
    expect(travelled(s, true)).toBeLessThan(travelled(without, false) * 0.9);
    expect(without.roads).toHaveLength(0);
  }, 20_000);
});
