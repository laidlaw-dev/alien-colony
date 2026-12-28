import { expect, it } from 'vitest';
import { MINUTES_PER_DAY } from '../src/sim/config.ts';
import { createColony, placeBuilding, setPrice, step } from '../src/sim/simulation.ts';
import { ProblemTracker } from '../src/ui/advice.ts';
import { describeItem, History } from '../src/ui/history.ts';

it('combines repeated shortages and keeps early events the simulation has forgotten', () => {
  const s = createColony(1);
  setPrice(s, 'meal', 10); // Cheap meals let savings build up, which stalls the colony.
  placeBuilding(s, 'farm', 11, 9);
  placeBuilding(s, 'entertainment', 19, 9);
  placeBuilding(s, 'habitat', 15, 16);
  const history = new History();
  const tracker = new ProblemTracker();
  let shortages = 0;
  let last = s.log.at(-1);
  history.update(s, tracker.update(s));
  for (let i = 0; i < 25 * MINUTES_PER_DAY; i++) {
    step(s);
    if (s.log.at(-1) !== last) {
      last = s.log.at(-1);
      if (last!.text === 'Oxygen has run out!') shortages++;
    }
    if (i % 20 === 0) history.update(s, tracker.update(s)); // As often as the interface does at 10x.
  }
  history.update(s, tracker.update(s));

  expect(shortages).toBeGreaterThan(5);
  expect(s.log.some((e) => e.text === 'Colony founded.')).toBe(false);
  const text = history.items.map(describeItem);
  expect(text).toEqual(expect.arrayContaining(['Colony founded.', 'Farm site placed.', 'Farm completed.']));
  const oxygen = history.items.filter((i) => i.text === 'Oxygen ran out');
  expect(oxygen.reduce((n, i) => n + i.count, 0)).toBe(shortages);
  expect(oxygen.length).toBeLessThan(4);
  expect(text.some((t) => /^Oxygen ran out \(\d+ times, days \d+ to \d+\)\.$/.test(t))).toBe(true);
  expect(history.items.some((i) => i.text === 'Construction halted: no builders' && i.importance === 'problem')).toBe(true);
  for (let i = 1; i < history.items.length; i++) {
    expect(history.items[i]!.last).toBeGreaterThanOrEqual(history.items[i - 1]!.last);
  }
});
