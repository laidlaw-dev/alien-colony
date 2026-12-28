/** What the player should know before placing or cancelling a building. No DOM. */
import { canPlace, oreCoverage } from '../sim/buildings.ts';
import { BUILDINGS } from '../sim/config.ts';
import type { Building, BuildingType, ColonyState, Vec } from '../sim/types.ts';

/** Minerals still to be found before a site placed now could start; sites already waiting come first. */
export function mineralsShort(s: ColonyState, type: BuildingType): number {
  const queued = s.buildings.reduce((n, b) => n + (b.status === 'awaiting' ? BUILDINGS[b.type].minerals : 0), 0);
  return Math.max(0, Math.ceil(queued + BUILDINGS[type].minerals - s.stock.minerals));
}

export function placementFacts(s: ColonyState, type: BuildingType, at: Vec): { ok: boolean; lines: string[] } {
  const allowed = canPlace(s, type, at.x, at.y);
  if (!allowed.ok) return { ok: false, lines: [`${allowed.reason}.`] };
  const lines: string[] = [];
  if (type === 'mine') {
    const { slots, perWorkerHour } = BUILDINGS.mine.industry!;
    const cover = oreCoverage(s, at.x, at.y);
    lines.push(`${cover * 100}% on ore: up to ${slots * perWorkerHour * cover} minerals an hour${cover < 1 ? `, of a possible ${slots * perWorkerHour}` : ''}.`);
  }
  const short = mineralsShort(s, type);
  lines.push(short ? `Will wait: ${short} more minerals needed first.` : 'Minerals are ready.');
  return { ok: true, lines };
}

/** What cancelling a site gives back, matching `cancelSite`. */
export function refund(b: Building): number {
  const { minerals, labour } = BUILDINGS[b.type];
  return b.status === 'building' ? minerals * Math.max(0, 1 - b.labourDone / labour) : 0;
}

export function cancelTerms(b: Building): string {
  if (b.status === 'awaiting') return 'Cancelling costs nothing: no minerals have been used.';
  const lost = b.labourDone > 0 ? ` and loses ${b.labourDone.toFixed(1)} hours of work` : '';
  return `Cancelling returns ${Math.floor(refund(b))} of ${BUILDINGS[b.type].minerals} minerals${lost}.`;
}
