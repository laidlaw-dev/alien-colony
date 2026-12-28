/** Explains individual colonists in words, using their own scoring. No DOM. */
import { buildingById, jobFor } from '../sim/buildings.ts';
import { BUILDINGS, COLONIST, START } from '../sim/config.ts';
import { evaluateOptions } from '../sim/decisions.ts';
import type { Building, Colonist, ColonyState, Plan } from '../sim/types.ts';

/** A building's name, numbered in order of placement when there are several of its type. */
export function buildingName(s: ColonyState, b: Building): string {
  const alike = s.buildings.filter((o) => o.type === b.type);
  return BUILDINGS[b.type].label + (alike.length > 1 ? ` ${alike.indexOf(b) + 1}` : '');
}

export function placeName(s: ColonyState, placeId: number | null): string {
  const b = buildingById(s, placeId);
  if (b) return buildingName(s, b).toLowerCase();
  return placeId === null ? 'open ground' : 'the roadworks';
}

/** The same colonist with no more than a newcomer's savings, to test whether wealth drives a choice. */
export const poorer = (c: Colonist): Colonist => ({ ...c, credits: Math.min(c.credits, START.colonistCredits) });

/** What a colonist is doing at this moment. */
export function doing(s: ColonyState, c: Colonist): string {
  if (!c.plan) return 'Deciding what to do.';
  const { kind, placeId } = c.plan;
  const place = kind === 'rest' && placeId !== null ? 'home' : placeName(s, placeId);
  if (c.phase === 'travel') {
    return kind === 'rest' ? `Going ${place === 'home' ? 'home' : 'to open ground'} to rest.`
      : `Walking to ${place} to ${kind === 'play' ? 'relax' : kind}.`;
  }
  const verb = { work: 'Working', eat: 'Eating', play: 'Relaxing', rest: 'Resting' }[kind];
  return `${verb} ${place === 'open ground' ? 'on' : 'at'} ${place}.`;
}

/** Why the colonist chose their current plan. Only accurate close to the moment of choice; see `Reasons`. */
export function whyChosen(s: ColonyState, c: Colonist, plan: Plan): string {
  const of100 = (n: number) => `${Math.round(n)} of 100`;
  const wageAt = (placeId: number | null) => {
    const job = jobFor(s, placeId);
    return job ? s.wages[job.occupation] : 0;
  };
  if (plan.kind === 'eat') {
    return `With energy at ${of100(c.energy)}, a meal is worth its price of ${s.prices.meal} credits.`;
  }
  if (plan.kind === 'play') {
    return `With leisure at ${of100(c.leisure)}, entertainment is worth its price of ${s.prices.entertainment} credits.`;
  }
  const work = evaluateOptions(s, c).filter((o) => o.kind === 'work');

  if (plan.kind === 'work') {
    if (plan.survival) {
      const shortage = buildingById(s, plan.placeId)?.type === 'oxygen' ? 'oxygen' : 'food';
      return `The ${shortage} shortage is hurting them, so they will work to end it, paid or not.`;
    }
    const pay = wageAt(plan.placeId);
    const others = work.filter((o) => o.placeId !== plan.placeId).map((o) => wageAt(o.placeId));
    if (others.length && pay > Math.max(...others)) return `It pays ${pay} an hour, more than any other open job.`;
    if (others.length && pay < Math.max(...others)) return `It pays ${pay} an hour, less than some jobs, but is closer.`;
    return `Its wage of ${pay} an hour is worth more to them than resting.`;
  }

  if (c.energy < COLONIST.minWorkEnergy) {
    const food = s.stock.food < 1 ? ' There is no food to buy.'
      : c.credits < s.prices.meal ? ` They cannot afford a meal at ${s.prices.meal} credits.` : '';
    return `Too weak to work, with energy at ${of100(c.energy)}.${food}`;
  }
  if (!work.length) return 'No paid job is open to them.';
  const best = Math.max(...work.map((o) => wageAt(o.placeId)));
  if (c.credits > START.colonistCredits && evaluateOptions(s, poorer(c))[0]!.kind === 'work') {
    return `With savings of ${Math.round(c.credits)} credits, wages of up to ${best} do not tempt them.`;
  }
  return `With leisure at ${of100(c.leisure)}, rest is worth more to them than wages of up to ${best}.`;
}

/** Notes each colonist's reason as soon as they decide, before their needs and savings move on. */
export class Reasons {
  private readonly known = new WeakMap<Plan, string>();

  update(s: ColonyState): void {
    for (const c of s.colonists) {
      if (c.plan && !this.known.has(c.plan)) this.known.set(c.plan, whyChosen(s, c, c.plan));
    }
  }

  of(c: Colonist): string {
    return (c.plan && this.known.get(c.plan)) ?? '';
  }
}
