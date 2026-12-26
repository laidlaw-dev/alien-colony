/**
 * Roads that emerge from use. Every trip leaves a trace on the tiles it crosses;
 * once a day the busiest unpaved tiles become roadworks, which colonists build
 * for the builder wage. The player influences this only indirectly.
 */
import { MAP, ROADS } from './config.ts';
import { footprint, isBuiltOn, neighbours } from './paths.ts';
import type { ColonyState } from './types.ts';

export const emptyTraffic = (): number[] => new Array<number>(MAP.width * MAP.height).fill(0);

/** `traffic` is a running average in trips per day: old trips fade as new ones arrive. */
export function recordTrip(s: ColonyState, tile: number): void {
  if (!isBuiltOn(s, tile)) s.traffic[tile]! += 1 / ROADS.memoryDays;
}

export function fadeTraffic(s: ColonyState): void {
  const keep = 1 - 1 / (ROADS.memoryDays * 24);
  for (let i = 0; i < s.traffic.length; i++) {
    const t = s.traffic[i]! * keep;
    s.traffic[i] = t < 0.001 ? 0 : t;
  }
}

/** Unpaved tiles in demand, busiest first. */
export function roadDemand(s: ColonyState): number[] {
  const paved = new Set(s.roads);
  return s.traffic
    .map((_, i) => i)
    .filter((i) => s.traffic[i]! >= ROADS.minTrips && !paved.has(i) && !isBuiltOn(s, i))
    .sort((a, b) => s.traffic[b]! - s.traffic[a]! || a - b);
}

/** Why no new roadworks would start now, or null if they would. */
export function roadBlocker(s: ColonyState): string | null {
  if (s.roadworks) return 'roadworks already under way';
  if (roadDemand(s).length === 0) return `no unpaved ground carries ${ROADS.minTrips} trips a day`;
  if (s.buildings.some((b) => b.status === 'awaiting')) return 'buildings are waiting for minerals';
  if (s.stock.minerals < ROADS.mineralReserve + ROADS.minerals) return `minerals kept in reserve (${ROADS.mineralReserve})`;
  return null;
}

/** Start one connected stretch around the busiest tile. Returns its length, or 0. */
export function proposeRoad(s: ColonyState): number {
  if (roadBlocker(s)) return 0;
  const demand = roadDemand(s);
  const affordable = Math.floor((s.stock.minerals - ROADS.mineralReserve) / ROADS.minerals);
  const limit = Math.min(ROADS.maxStretch, affordable);
  const tiles = [demand[0]!];
  while (tiles.length < limit) {
    const reachable = new Set(tiles.flatMap(neighbours));
    const next = demand.find((i) => reachable.has(i) && !tiles.includes(i));
    if (next === undefined) break;
    tiles.push(next);
  }
  const cost = tiles.length * ROADS.minerals;
  s.stock.minerals -= cost;
  s.today.minerals.used += cost;
  s.roadworks = { id: s.nextId++, anchor: tiles[0]!, tiles, progress: 0 };
  return tiles.length;
}

/** Add labour to the current tile, opening it to traffic when finished. */
export function buildRoad(s: ColonyState, hours: number): void {
  const works = s.roadworks;
  if (!works || works.tiles.length === 0) return;
  works.progress += hours / ROADS.labour;
  if (works.progress < 1) return;
  works.progress -= 1;
  s.roads.push(works.tiles.shift()!);
  s.terrainVersion += 1;
}

export function closeRoadworks(s: ColonyState): void {
  const id = s.roadworks?.id;
  s.roadworks = null;
  s.terrainVersion += 1;
  for (const c of s.colonists) if (id !== undefined && c.plan?.placeId === id) c.plan = null;
}

/** Make way for a building: paving is lost, and affected roadworks are abandoned with a refund. */
export function clearRoads(s: ColonyState, x: number, y: number): void {
  const taken = new Set(footprint({ x, y }));
  s.roads = s.roads.filter((i) => !taken.has(i));
  for (const i of taken) s.traffic[i] = 0;
  const works = s.roadworks;
  if (works && (taken.has(works.anchor) || works.tiles.some((i) => taken.has(i)))) {
    const refund = Math.max(0, works.tiles.length - works.progress) * ROADS.minerals;
    s.stock.minerals += refund;
    s.today.minerals.used -= refund;
    closeRoadworks(s);
  }
  s.terrainVersion += 1;
}
