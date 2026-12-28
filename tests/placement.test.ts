import { expect, it } from 'vitest';
import { cancelSite, createColony, placeBuilding, step } from '../src/sim/simulation.ts';
import { siteAt } from '../src/render/site.ts';
import { cancelTerms, mineralsShort, placementFacts, refund } from '../src/ui/placement.ts';

it('centres a building on the pointer and keeps it on the map', () => {
  expect(siteAt({ x: 12, y: 10 })).toEqual({ x: 11, y: 9 });
  expect(siteAt({ x: 0.1, y: 23.9 })).toEqual({ x: 0, y: 22 });
  const s = createColony(1);
  expect(placementFacts(s, 'farm', siteAt({ x: -3, y: 5 }))).toEqual({ ok: false, lines: ['Outside the map.'] });
});

it('counts sites already in line when predicting a wait', () => {
  const s = createColony(1);
  expect(mineralsShort(s, 'farm')).toBe(0);
  placeBuilding(s, 'entertainment', 19, 9);
  expect(mineralsShort(s, 'farm')).toBe(0);
  expect(mineralsShort(s, 'habitat')).toBe(10);
});

it('promises exactly the refund that cancelling gives', () => {
  for (const labour of [0, 5, 19.9]) {
    const s = createColony(1);
    placeBuilding(s, 'entertainment', 19, 9);
    const b = s.buildings.at(-1)!;
    expect(cancelTerms(b)).toContain('costs nothing');
    expect(refund(b)).toBe(0);
    step(s);
    b.labourDone = labour;
    const promised = refund(b);
    const before = s.stock.minerals;
    cancelSite(s, b.id);
    expect(s.stock.minerals - before).toBeCloseTo(promised);
  }
});
