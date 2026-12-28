import { describe, expect, it } from 'vitest';
import { MINUTES_PER_DAY, PRICE_LIMITS, START } from '../src/sim/config.ts';
import { evaluateOptions } from '../src/sim/decisions.ts';
import { averageHappiness } from '../src/sim/immigration.ts';
import { createColony, placeBuilding, setPrice, setWage, step } from '../src/sim/simulation.ts';
import { OCCUPATIONS, type ColonyState } from '../src/sim/types.ts';

function run(s: ColonyState, days: number): void {
  for (let i = 0; i < days * MINUTES_PER_DAY; i++) step(s);
}

function colony(seed: number, wage: number): ColonyState {
  const s = createColony(seed);
  placeBuilding(s, 'entertainment', 19, 9);
  placeBuilding(s, 'habitat', 15, 7);
  placeBuilding(s, 'farm', 11, 9);
  placeBuilding(s, 'oxygen', 19, 15);
  for (const o of OCCUPATIONS) setWage(s, o, wage);
  return s;
}

describe('prices', () => {
  it('stay within limits and ignore nonsense', () => {
    const s = createColony(1);
    setPrice(s, 'meal', -5);
    expect(s.prices.meal).toBe(PRICE_LIMITS.min);
    setPrice(s, 'meal', 1e6);
    expect(s.prices.meal).toBe(PRICE_LIMITS.max);
    setPrice(s, 'meal', NaN);
    expect(s.prices.meal).toBe(PRICE_LIMITS.max);
    expect(createColony(1).prices).toEqual(START.prices); // defaults are not shared
  });

  it('make a purchase less attractive as they rise, and unavailable when unaffordable', () => {
    const s = createColony(1);
    const c = s.colonists[0]!;
    Object.assign(c, { energy: 40, credits: 30 });
    const eat = () => evaluateOptions(s, c).find((o) => o.kind === 'eat');
    const cheap = eat()!.score;
    setPrice(s, 'meal', 20);
    expect(eat()!.score).toBeLessThan(cheap);
    setPrice(s, 'meal', 31);
    expect(eat()).toBeUndefined();
  });

  it('are charged as they stand on arrival', () => {
    const s = createColony(1);
    const c = s.colonists[0]!;
    s.colonists = [c];
    const farm = s.buildings.find((b) => b.type === 'farm')!;
    Object.assign(c, { x: farm.x + 1, y: farm.y + 1, credits: 60, phase: 'travel', route: [] });
    c.plan = { kind: 'eat', placeId: farm.id, score: 0 };
    setPrice(s, 'meal', 25);
    step(s);
    expect(c.credits).toBe(35);
    expect(s.ledgerToday.sales.meal).toBe(25);
  });
});

describe('treasury', () => {
  it('ledger accounts for every change in the treasury', () => {
    const s = colony(1, 8);
    for (let day = 0; day < 10; day++) {
      const before = s.treasury;
      run(s, 1);
      const { sales, wages } = s.ledgerYesterday;
      expect(s.treasury - before).toBeCloseTo(sales.meal + sales.entertainment - wages, 6);
      expect(s.ledgerToday).toEqual({ sales: { meal: 0, entertainment: 0 }, wages: 0 });
    }
  });

  it.each([1, 2, 3])('higher wages drain it when meals are cheap, and matching prices refill it (seed %i)', (seed) => {
    const s = colony(seed, 8);
    setPrice(s, 'meal', 10);
    run(s, 20);
    expect(s.treasury).toBeLessThan(100);
    setPrice(s, 'meal', 16);
    setPrice(s, 'entertainment', 13);
    run(s, 40);
    expect(s.treasury).toBeGreaterThan(1000);
    expect(averageHappiness(s)).toBeGreaterThan(70);
    expect(s.stock.oxygen).toBeGreaterThan(500);
  });

  it('overcharging fills it at the colonists\' expense', () => {
    const fair = colony(1, 5);
    const greedy = colony(1, 5);
    setPrice(greedy, 'meal', 30);
    run(fair, 30);
    run(greedy, 30);
    expect(greedy.treasury).toBeGreaterThan(fair.treasury);
    expect(averageHappiness(greedy)).toBeLessThan(averageHappiness(fair) - 10);
  });
});

describe('the opening', () => {
  it('completes and grows at default wages and prices without further help', () => {
    for (const seed of [11, 12, 13]) {
      const s = createColony(seed);
      placeBuilding(s, 'farm', 11, 9);
      placeBuilding(s, 'entertainment', 19, 9);
      placeBuilding(s, 'habitat', 15, 16);
      run(s, 40);
      expect(s.buildings.every((b) => b.status === 'active')).toBe(true);
      expect(s.colonists.length).toBe(12);
      expect(s.stock.food).toBeGreaterThan(1);
    }
  });
});
