/** Balance probe: `npm run headless -- [days] [seed] [passive|active] [wage] [meal price] [entertainment price]` */
import { averageHappiness, immigrationBlockers } from '../src/sim/immigration.ts';
import { OCCUPATIONS } from '../src/sim/types.ts';
import { createColony, placeBuilding, setPrice, setWage, step } from '../src/sim/simulation.ts';

const [days = '30', seed = '1', mode = 'passive', wage, meal, fun] = process.argv.slice(2);
const s = createColony(Number(seed));
if (wage) for (const o of OCCUPATIONS) setWage(s, o, Number(wage));
if (meal) setPrice(s, 'meal', Number(meal));
if (fun) setPrice(s, 'entertainment', Number(fun));
if (mode === 'active') {
  placeBuilding(s, 'entertainment', 19, 9);
  placeBuilding(s, 'habitat', 15, 7);
  placeBuilding(s, 'farm', 11, 9);
  placeBuilding(s, 'oxygen', 19, 15);
}
for (let d = 1; d <= Number(days); d++) {
  const minutes: Record<string, number> = {};
  for (let m = 0; m < 1440; m++) {
    step(s);
    for (const c of s.colonists) {
      const k = c.plan ? (c.phase === 'travel' ? 'travel' : c.plan.kind) : 'none';
      minutes[k] = (minutes[k] ?? 0) + 1;
    }
  }
  const n = s.colonists.length;
  const mean = (f: (c: (typeof s.colonists)[number]) => number) => (s.colonists.reduce((a, c) => a + f(c), 0) / n).toFixed(0);
  console.log(`d${d} n=${n} cash=${s.treasury.toFixed(0)} cr=${mean((c) => c.credits)} E=${mean((c) => c.energy)} ` +
    `L=${mean((c) => c.leisure)} H=${averageHappiness(s).toFixed(0)} O2=${s.stock.oxygen.toFixed(0)} ` +
    `food=${s.stock.food.toFixed(0)} min=${s.stock.minerals.toFixed(0)} roads=${s.roads.length} peak=${Math.max(...s.traffic).toFixed(1)} | ` +
    Object.entries(minutes).map(([k, v]) => `${k}=${(v / 60 / n).toFixed(1)}h`).join(' ') +
    ` | ${immigrationBlockers(s).join(', ')}`);
}
