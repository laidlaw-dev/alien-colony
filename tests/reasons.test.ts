import { describe, expect, it } from 'vitest';
import { MINUTES_PER_DAY } from '../src/sim/config.ts';
import { evaluateOptions } from '../src/sim/decisions.ts';
import { createColony, placeBuilding, setWage, step } from '../src/sim/simulation.ts';
import { OCCUPATIONS } from '../src/sim/types.ts';
import { buildingName, Reasons, whyChosen } from '../src/ui/reasons.ts';

/** The reason one colonist would give if deciding now, with everyone else idle. */
function ask(change: (s: ReturnType<typeof createColony>) => void) {
  const s = createColony(1);
  change(s);
  const c = s.colonists[0]!;
  const plan = evaluateOptions(s, c)[0]!;
  return { kind: plan.kind, why: whyChosen(s, c, plan) };
}

describe('colonist reasons', () => {
  it('name the factor that decided the matter', () => {
    const me = (o: object) => (s: ReturnType<typeof createColony>) => void Object.assign(s.colonists[0]!, o);
    const rich = ask(me({ energy: 95, leisure: 64, credits: 2000 }));
    expect(rich.kind).toBe('rest');
    expect(rich.why).toContain('savings of 2000');

    const tired = ask(me({ energy: 95, leisure: 5, credits: 0 }));
    expect(tired.kind).toBe('rest');
    expect(tired.why).toContain('With leisure at 5 of 100');

    const hungry = ask(me({ energy: 20, leisure: 70, credits: 60 }));
    expect(hungry).toEqual({ kind: 'eat', why: 'With energy at 20 of 100, a meal is worth its price of 10 credits.' });

    const starving = ask(me({ energy: 5, leisure: 60, credits: 0 }));
    expect(starving.why).toContain('Too weak to work');
    expect(starving.why).toContain('cannot afford a meal at 10');

    const paid = ask((s) => { me({ energy: 90, leisure: 70, credits: 0 })(s); setWage(s, 'miner', 20); });
    expect(paid).toEqual({ kind: 'work', why: 'It pays 20 an hour, more than any other open job.' });

    const unpaid = ask((s) => { me({ energy: 90 })(s); for (const o of OCCUPATIONS) setWage(s, o, 0); });
    expect(unpaid.why).toBe('No paid job is open to them.');

    const gasping = ask((s) => {
      me({ energy: 90, leisure: 70 })(s);
      s.suffocating = true;
      for (const o of OCCUPATIONS) setWage(s, o, 0);
    });
    expect(gasping.why).toContain('oxygen shortage');
  });

  it('stay as they were at the moment of choice, and never change the colony', () => {
    const s = createColony(1);
    placeBuilding(s, 'farm', 11, 9);
    const reasons = new Reasons();
    for (let i = 0; i < 2 * MINUTES_PER_DAY; i++) {
      step(s);
      const before = JSON.stringify(s);
      reasons.update(s);
      expect(JSON.stringify(s) === before).toBe(true);
      for (const c of s.colonists) if (c.plan) expect(reasons.of(c)).not.toBe('');
    }
    const c = s.colonists.find((o) => o.plan)!;
    const why = reasons.of(c);
    c.credits += 10_000;
    reasons.update(s);
    expect(reasons.of(c)).toBe(why);
  });

  it('tell buildings of the same type apart', () => {
    const s = createColony(1);
    expect(buildingName(s, s.buildings.find((b) => b.type === 'farm')!)).toBe('Farm');
    placeBuilding(s, 'farm', 11, 9);
    expect(s.buildings.filter((b) => b.type === 'farm').map((b) => buildingName(s, b))).toEqual(['Farm 1', 'Farm 2']);
  });
});
