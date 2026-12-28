import { describe, expect, it } from 'vitest';
import { addBuilding, storageLimit } from '../src/sim/buildings.ts';
import { BUILDINGS, IMMIGRATION, MAP, MINUTES_PER_DAY, START } from '../src/sim/config.ts';
import { evaluateOptions } from '../src/sim/decisions.ts';
import { averageHappiness, immigrationBlockers } from '../src/sim/immigration.ts';
import { cancelSite, createColony, placeBuilding, setPrice, setWage, step } from '../src/sim/simulation.ts';
import type { ColonyState } from '../src/sim/types.ts';

function run(s: ColonyState, minutes: number, each?: () => void): void {
  for (let i = 0; i < minutes; i++) {
    step(s);
    each?.();
  }
}

/** The opening a reasonable player might make. */
function develop(s: ColonyState): void {
  placeBuilding(s, 'entertainment', 19, 9);
  placeBuilding(s, 'habitat', 15, 7);
  placeBuilding(s, 'farm', 11, 9);
  placeBuilding(s, 'oxygen', 19, 15);
}

const credits = (s: ColonyState) => s.treasury + s.colonists.reduce((n, c) => n + c.credits, 0);

describe('determinism', () => {
  it('gives identical results for the same seed, and survives a JSON round trip', () => {
    const a = createColony(7);
    develop(a);
    run(a, 2000);
    const b = JSON.parse(JSON.stringify(a)) as ColonyState;
    run(a, 3000);
    run(b, 3000);
    expect(b).toEqual(a);

    const c = createColony(7);
    develop(c);
    run(c, 5000);
    expect(c).toEqual(a);
  });
});

describe('invariants', () => {
  it.each([1, 2, 3])('conserves credits and keeps values in bounds over 40 days (seed %i)', (seed) => {
    const s = createColony(seed);
    develop(s);
    const start = credits(s);
    const heads = s.colonists.length;
    run(s, 40 * MINUTES_PER_DAY, () => {
      for (const v of [s.treasury, ...Object.values(s.stock)]) if (!(v >= 0)) throw new Error(`bad value ${v}`);
      for (const c of s.colonists) {
        if (!(c.credits >= 0 && c.energy >= 0 && c.energy <= 100 && c.leisure >= 0 && c.leisure <= 100)) {
          throw new Error(`bad colonist ${JSON.stringify(c)}`);
        }
      }
      for (const b of s.buildings) {
        const ind = BUILDINGS[b.type].industry;
        const workers = s.colonists.filter((c) => c.plan?.kind === 'work' && c.plan.placeId === b.id).length;
        if (b.status === 'active' && workers > (ind?.slots ?? 0)) throw new Error('job oversubscribed');
      }
    });
    // Newcomers bring their own savings; nothing else creates or destroys credits.
    expect(credits(s)).toBeCloseTo(start + (s.colonists.length - heads) * 60, 4);
  });
});

describe('colonist decisions', () => {
  const setup = () => {
    const s = createColony(1);
    const c = s.colonists[0]!;
    Object.assign(c, { x: 16, y: 13, energy: 70, leisure: 64, credits: 60 });
    return { s, c, best: () => evaluateOptions(s, c)[0]! };
  };

  it('eats when hungry and able to pay, and cannot buy food when broke', () => {
    const { s, c, best } = setup();
    c.energy = 25;
    expect(best().kind).toBe('eat');
    c.credits = s.prices.meal - 1;
    expect(evaluateOptions(s, c).some((o) => o.kind === 'eat')).toBe(false);
  });

  it('rests at home when short of leisure', () => {
    const { c, best } = setup();
    c.leisure = 10;
    expect(best()).toMatchObject({ kind: 'rest', placeId: c.homeId });
  });

  it('follows higher wages', () => {
    const { s, best } = setup();
    for (const [occupation, type] of [['miner', 'mine'], ['technician', 'oxygen'], ['farmer', 'farm']] as const) {
      s.wages = { technician: 5, farmer: 5, miner: 5, builder: 5 };
      setWage(s, occupation, 12);
      expect(best()).toMatchObject({ kind: 'work', placeId: s.buildings.find((b) => b.type === type)!.id });
    }
  });

  it('prefers the nearer of two equal jobs, so location matters', () => {
    const { s, c } = setup();
    const far = addBuilding(s, 'farm', 32, 20, 'active');
    const score = (id: number) => evaluateOptions(s, c).find((o) => o.kind === 'work' && o.placeId === id)!.score;
    const near = s.buildings.find((b) => b.type === 'farm')!;
    expect(score(near.id)).toBeGreaterThan(score(far.id));
  });

  it('values work less as savings grow', () => {
    const { s, c } = setup();
    const score = () => evaluateOptions(s, c).find((o) => o.kind === 'work')!.score;
    const poor = score();
    c.credits = 500;
    expect(score()).toBeLessThan(poor);
  });

  it('works to end a shortage only when personally affected', () => {
    const { s, c } = setup();
    const farm = s.buildings.find((b) => b.type === 'farm')!;
    const motive = () => evaluateOptions(s, c).find((o) => o.kind === 'work' && o.placeId === farm.id)!.survival;
    c.energy = 30;
    expect(motive()).toBe(false);
    s.stock.food = 0;
    expect(motive()).toBe(true);
    c.energy = 90;
    expect(motive()).toBe(false);
  });

  it('is not offered jobs the treasury cannot pay for', () => {
    const { s, c } = setup();
    s.treasury = 0;
    expect(evaluateOptions(s, c).some((o) => o.kind === 'work')).toBe(false);
  });
});

describe('construction', () => {
  it('rejects invalid sites', () => {
    const s = createColony(1);
    expect(placeBuilding(s, 'farm', -1, 0).ok).toBe(false);
    expect(placeBuilding(s, 'farm', MAP.width - 1, 0).ok).toBe(false);
    expect(placeBuilding(s, 'farm', 16, 11).ok).toBe(false);
    s.ore = [];
    expect(placeBuilding(s, 'mine', 2, 2).ok).toBe(false);
    expect(placeBuilding(s, 'farm', 2, 2).ok).toBe(true);
  });

  it('needs both minerals and colonist labour', () => {
    const s = createColony(1);
    s.stock.minerals = 0;
    setWage(s, 'miner', 0);
    placeBuilding(s, 'farm', 11, 9);
    const site = s.buildings.at(-1)!;
    run(s, MINUTES_PER_DAY);
    expect(site.status).toBe('awaiting');

    s.stock.minerals = 30;
    setWage(s, 'builder', 0);
    run(s, MINUTES_PER_DAY);
    expect(site).toMatchObject({ status: 'building', labourDone: 0 });
    expect(s.stock.minerals).toBe(0);

    setWage(s, 'builder', 15);
    run(s, MINUTES_PER_DAY);
    expect(site.status).toBe('active');
  });

  it('refunds minerals when a site is cancelled, and never demolishes finished buildings', () => {
    const s = createColony(1);
    placeBuilding(s, 'farm', 30, 20);
    const site = s.buildings.at(-1)!;
    step(s);
    expect(s.stock.minerals).toBeCloseTo(START.stock.minerals - 30, 0);
    expect(cancelSite(s, site.id).ok).toBe(true);
    expect(s.stock.minerals).toBeCloseTo(START.stock.minerals, 0);
    expect(cancelSite(s, s.buildings[0]!.id).ok).toBe(false);
  });
});

describe('colony dynamics', () => {
  it('a developed colony grows and stays healthy for 60 days', () => {
    const s = createColony(1);
    develop(s);
    run(s, 60 * MINUTES_PER_DAY);
    expect(s.colonists.length).toBe(12);
    expect(averageHappiness(s)).toBeGreaterThan(IMMIGRATION.minHappiness + 5);
    expect(s.stock.food).toBeGreaterThan(20);
    expect(s.stock.oxygen).toBeGreaterThan(200);
  });

  it.each([1, 2, 3])('neglect leads to subsistence, not collapse; entertainment restores it (seed %i)', (seed) => {
    const s = createColony(seed);
    setPrice(s, 'meal', 10); // Cheap meals let savings build up quickly.
    run(s, 25 * MINUTES_PER_DAY);
    // Savings have dulled the incentive to work, so reserves are gone...
    expect(s.stock.oxygen).toBeLessThan(100);
    expect(s.colonists.length).toBe(START.colonists);
    // ...but self-preservation still keeps people fed.
    expect(s.yesterday.food.produced).toBeGreaterThan(5);

    placeBuilding(s, 'entertainment', 19, 9);
    setWage(s, 'builder', 12);
    run(s, 40 * MINUTES_PER_DAY);
    expect(s.stock.oxygen).toBeGreaterThan(200);
    expect(averageHappiness(s)).toBeGreaterThan(75);
  });

  it('a bankrupt, starving colony still feeds itself with unpaid work', () => {
    const s = createColony(1);
    s.treasury = 0;
    s.stock.food = 0;
    s.stock.oxygen = 0;
    for (const c of s.colonists) c.energy = 20;
    run(s, 5 * MINUTES_PER_DAY);
    expect(s.yesterday.food.used).toBeGreaterThan(5);
    expect(s.yesterday.oxygen.used).toBeGreaterThan(100);
  });

  it('immigration requires a bed', () => {
    const s = createColony(1);
    expect(immigrationBlockers(s)).toContain('no free beds');
    run(s, 2 * MINUTES_PER_DAY);
    expect(s.colonists.length).toBe(START.colonists);
    s.stock.food = storageLimit(s, 'food');
    s.stock.oxygen = storageLimit(s, 'oxygen');
    addBuilding(s, 'habitat', 15, 7, 'active');
    run(s, MINUTES_PER_DAY);
    expect(s.colonists.length).toBeGreaterThan(START.colonists);
  });
});
