import { describe, expect, it } from 'vitest';
import { MINUTES_PER_DAY } from '../src/sim/config.ts';
import { cancelSite, createColony, placeBuilding, setPrice, setWage, step } from '../src/sim/simulation.ts';
import { OCCUPATIONS, type ColonyState } from '../src/sim/types.ts';
import {
  activity, buildingStatus, currentProblems, dailyChange, daysLeft, ProblemTracker, staffing, whyUnstaffed,
} from '../src/ui/advice.ts';

const ids = (s: ColonyState) => currentProblems(s).map((p) => p.id);
function run(s: ColonyState, days: number, each?: () => void): void {
  for (let i = 0; i < days * MINUTES_PER_DAY; i++) { step(s); each?.(); }
}

describe('problems', () => {
  it('are absent from a new colony', () => {
    expect(currentProblems(createColony(1))).toEqual([]);
  });

  it('name missing builders and miners in the stalled opening from the audit', () => {
    const s = createColony(1);
    setPrice(s, 'meal', 10); // The default when the audit was made.
    placeBuilding(s, 'farm', 11, 9);
    placeBuilding(s, 'entertainment', 19, 9);
    placeBuilding(s, 'habitat', 15, 16);
    const tracker = new ProblemTracker();
    const seen = new Set<string>();
    const causes: string[] = [];
    run(s, 7, () => {
      if (s.minute % 60) return;
      for (const p of tracker.update(s)) { seen.add(p.id); causes.push(p.cause); }
    });
    expect([...seen]).toEqual(expect.arrayContaining(['builders', 'minerals', 'oxygen']));
    expect(causes.some((c) => c.includes('savings'))).toBe(true);
  });

  it('put urgent ones first', () => {
    const s = createColony(1);
    s.stock.food = 3;
    s.stock.oxygen = 20;
    expect(currentProblems(s).map((p) => [p.id, p.urgent])).toEqual([['oxygen', true], ['food', false]]);
  });

  it('warn about overspending during the first day', () => {
    const s = createColony(2);
    for (const o of OCCUPATIONS) setWage(s, o, 30);
    setPrice(s, 'meal', 0);
    run(s, 0.5);
    expect(ids(s)).toContain('treasury');
    expect(daysLeft(s, 'treasury')).toBeLessThan(3);
  });

  it('do not forecast bankruptcy at default wages', () => {
    const s = createColony(1);
    run(s, 7, () => { if (s.minute % 60 === 0) expect(ids(s)).not.toContain('treasury'); });
  });

  it('report staffing gaps only when they last, and drop them when solved', () => {
    const s = createColony(1);
    for (const c of s.colonists) c.credits = 5000; // Nobody needs the money.
    placeBuilding(s, 'farm', 11, 9);
    step(s);
    const tracker = new ProblemTracker();
    const shown = () => tracker.update(s).some((p) => p.id === 'builders');
    expect(ids(s)).toContain('builders');
    expect(shown()).toBe(false);
    s.minute += 6 * 60;
    expect(shown()).toBe(true);
    cancelSite(s, s.buildings.at(-1)!.id);
    expect(shown()).toBe(false);
  });
});

describe('reasons', () => {
  const site = (s: ColonyState) => {
    placeBuilding(s, 'farm', 11, 9);
    step(s);
    return s.buildings.at(-1)!;
  };

  it('follow the actual cause', () => {
    const s = createColony(1);
    const b = site(s);
    const why = () => whyUnstaffed(s, b.id, 'builder');
    for (const c of s.colonists) Object.assign(c, { credits: 5000, energy: 90, leisure: 62 });
    expect(why()).toContain('savings');
    for (const c of s.colonists) c.credits = 0;
    setWage(s, 'builder', 30);
    expect(why()).toContain('would take the job');
    setWage(s, 'builder', 1);
    for (const o of OCCUPATIONS) if (o !== 'builder') setWage(s, o, 20);
    expect(why()).toContain('prefer other jobs');
    for (const c of s.colonists) c.energy = 5;
    expect(why()).toContain('too weak');
    s.treasury = 0;
    expect(why()).toContain('treasury');
    setWage(s, 'builder', 0);
    expect(why()).toBe('The wage is 0.');
  });

  it('never change the colony', () => {
    const s = createColony(1);
    site(s);
    run(s, 3);
    const before = JSON.stringify(s);
    currentProblems(s);
    for (const b of s.buildings) buildingStatus(s, b);
    expect(JSON.stringify(s)).toBe(before);
  });

  it('give a waiting site its place in line', () => {
    const s = createColony(1);
    placeBuilding(s, 'entertainment', 19, 9);
    placeBuilding(s, 'entertainment', 3, 3);
    placeBuilding(s, 'habitat', 3, 18);
    step(s);
    expect(buildingStatus(s, s.buildings.at(-2)!)[0]).toBe('Waiting for minerals: first in line, needs 50, 30 in stock.');
    expect(buildingStatus(s, s.buildings.at(-1)!)[0]).toContain('second in line');
  });

  it('account for every colonist in the activity summary', () => {
    const s = createColony(1);
    run(s, 2, () => {
      const counted = activity(s).match(/\d+/g)!.reduce((n, d) => n + Number(d), 0);
      expect(counted).toBe(s.colonists.length);
    });
  });

  it('distinguish full storage from missing workplaces', () => {
    const s = createColony(1);
    expect(staffing(s, 'builder')).toBe('no projects');
    expect(staffing(s, 'miner')).toBe('0 of 3 filled');
    s.stock.minerals = 200;
    expect(staffing(s, 'miner')).toBe('storage full');
    s.buildings = s.buildings.filter((b) => b.type !== 'mine');
    expect(staffing(s, 'miner')).toBe('no workplace');
  });
});

describe('trends', () => {
  it('wait for evidence, then match what actually happened to every stock', () => {
    const s = createColony(1);
    const start = { ...s.stock, treasury: s.treasury };
    expect(dailyChange(s, 'oxygen')).toBeNull();
    run(s, 1.5);
    for (const r of ['oxygen', 'food', 'minerals'] as const) {
      expect(dailyChange(s, r)! * 1.5).toBeCloseTo(s.stock[r] - start[r], 6);
    }
    expect(dailyChange(s, 'treasury')! * 1.5).toBeCloseTo(s.treasury - start.treasury, 6);
    s.yesterday.oxygen = { produced: 0, used: 0 };
    s.today.oxygen = { produced: 0, used: 150 };
    s.stock.oxygen = 200;
    expect(daysLeft(s, 'oxygen')).toBeCloseTo(2);
    s.today.oxygen = { produced: 150, used: 0 };
    expect(daysLeft(s, 'oxygen')).toBeNull();
  });
});
