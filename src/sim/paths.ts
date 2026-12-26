/**
 * Movement over the tile grid. For each destination a cost field (Dijkstra) gives
 * the effort of getting there from any tile, measured in open-ground tiles.
 * Fields are derived data: cached outside the state and rebuilt when
 * `terrainVersion` changes, so they never affect determinism or serialisation.
 */
import { buildingById, centre } from './buildings.ts';
import { BUILDING_SIZE, COLONIST, MAP, ROADS } from './config.ts';
import type { ColonyState, Vec } from './types.ts';

const TILES = MAP.width * MAP.height;
const NEIGHBOURS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const;
/** Differences below this are rounding noise, not a shorter path. */
const EPSILON = 1e-9;

interface Grid {
  version: number;
  /** Effort of crossing one tile. */
  cost: Float64Array;
  /** Id of the building on each tile, or 0. */
  owner: Int32Array;
  fields: Map<number, Float64Array>;
}
const grids = new WeakMap<ColonyState, Grid>();

export const tileIndex = (x: number, y: number) => y * MAP.width + x;
export const tileCentre = (i: number): Vec => ({ x: (i % MAP.width) + 0.5, y: Math.floor(i / MAP.width) + 0.5 });
const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < MAP.width && y < MAP.height;

export function footprint(b: Vec): number[] {
  const tiles: number[] = [];
  for (let dy = 0; dy < BUILDING_SIZE; dy++) {
    for (let dx = 0; dx < BUILDING_SIZE; dx++) tiles.push(tileIndex(b.x + dx, b.y + dy));
  }
  return tiles;
}

/** Tiles touching this one, diagonals included. */
export function neighbours(i: number): number[] {
  const x = i % MAP.width;
  const y = Math.floor(i / MAP.width);
  return NEIGHBOURS.filter(([dx, dy]) => inside(x + dx, y + dy)).map(([dx, dy]) => tileIndex(x + dx, y + dy));
}

function gridOf(s: ColonyState): Grid {
  let g = grids.get(s);
  if (g?.version === s.terrainVersion) return g;
  g = {
    version: s.terrainVersion,
    cost: new Float64Array(TILES).fill(1),
    owner: new Int32Array(TILES),
    fields: new Map(),
  };
  for (const i of s.roads) g.cost[i] = 1 / ROADS.speed;
  for (const b of s.buildings) for (const i of footprint(b)) g.owner[i] = b.id;
  grids.set(s, g);
  return g;
}

export function isBuiltOn(s: ColonyState, tile: number): boolean {
  return gridOf(s).owner[tile] !== 0;
}

/** Effort per tile of distance at this point. */
export function groundCost(s: ColonyState, p: Vec): number {
  const x = Math.floor(p.x);
  const y = Math.floor(p.y);
  return inside(x, y) ? gridOf(s).cost[tileIndex(x, y)]! : 1;
}

/** Where a colonist stands when at a building or at the roadworks. */
export function placePoint(s: ColonyState, placeId: number | null): Vec | null {
  const b = buildingById(s, placeId);
  if (b) return centre(b);
  return s.roadworks && s.roadworks.id === placeId ? tileCentre(s.roadworks.anchor) : null;
}

/** Effort of moving between neighbouring tiles on the way to `placeId`. */
function edge(g: Grid, from: number, to: number, placeId: number): number {
  const straight = from % MAP.width === to % MAP.width || Math.abs(from - to) === 1;
  const owner = g.owner[to]!;
  const intruding = owner !== 0 && owner !== placeId && owner !== g.owner[from];
  return (straight ? 1 : Math.SQRT2) * (g.cost[from]! + g.cost[to]!) / 2 + (intruding ? ROADS.throughBuilding : 0);
}

function fieldFor(s: ColonyState, placeId: number): Float64Array {
  const g = gridOf(s);
  const known = g.fields.get(placeId);
  if (known) return known;

  const field = new Float64Array(TILES).fill(Infinity);
  const heap: [number, number][] = [];
  const push = (cost: number, tile: number) => {
    field[tile] = cost;
    let i = heap.push([cost, tile]) - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (heap[parent]![0] <= heap[i]![0]) break;
      [heap[parent], heap[i]] = [heap[i]!, heap[parent]!];
      i = parent;
    }
  };
  const pop = (): [number, number] => {
    const top = heap[0]!;
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      for (let i = 0; ;) {
        let least = i;
        for (const child of [2 * i + 1, 2 * i + 2]) {
          if (child < heap.length && heap[child]![0] < heap[least]![0]) least = child;
        }
        if (least === i) break;
        [heap[least], heap[i]] = [heap[i]!, heap[least]!];
        i = least;
      }
    }
    return top;
  };

  const b = buildingById(s, placeId);
  if (b) for (const i of footprint(b)) push(Math.SQRT1_2, i);
  else push(0, s.roadworks!.anchor);
  while (heap.length) {
    const [cost, tile] = pop();
    if (cost > field[tile]!) continue;
    for (const n of neighbours(tile)) {
      const total = cost + edge(g, n, tile, placeId);
      if (total < field[n]! - EPSILON) push(total, n);
    }
  }
  g.fields.set(placeId, field);
  return field;
}

/** Best first tile to step onto, or null when already at the destination's door. */
function entry(s: ColonyState, from: Vec, placeId: number, to: Vec): { tile: number | null; cost: number } {
  const reach = buildingById(s, placeId) ? BUILDING_SIZE / 2 : 0.5;
  if (Math.abs(from.x - to.x) <= reach && Math.abs(from.y - to.y) <= reach) {
    return { tile: null, cost: Math.hypot(from.x - to.x, from.y - to.y) };
  }
  const field = fieldFor(s, placeId);
  let best = { tile: null as number | null, cost: Infinity };
  // Building centres are tile corners, so up to four tiles are equally close.
  for (let y = Math.floor(from.y) - 1; y <= Math.floor(from.y) + 1; y++) {
    for (let x = Math.floor(from.x) - 1; x <= Math.floor(from.x) + 1; x++) {
      const d = Math.hypot(x + 0.5 - from.x, y + 0.5 - from.y);
      if (!inside(x, y) || d > 0.75) continue;
      const tile = tileIndex(x, y);
      const cost = d * gridOf(s).cost[tile]! + field[tile]!;
      if (cost < best.cost - EPSILON) best = { tile, cost };
    }
  }
  return best;
}

export function travelHours(s: ColonyState, from: Vec, placeId: number): number {
  const to = placePoint(s, placeId);
  return to ? entry(s, from, placeId, to).cost / COLONIST.tilesPerHour : Infinity;
}

/** Tiles to walk through, in order. Equal paths are settled in favour of the more trodden. */
export function findRoute(s: ColonyState, from: Vec, placeId: number): number[] {
  const to = placePoint(s, placeId);
  if (!to) return [];
  const g = gridOf(s);
  const b = buildingById(s, placeId);
  const goal = new Set(b ? footprint(b) : [s.roadworks!.anchor]);
  const route: number[] = [];
  let tile = entry(s, from, placeId, to).tile;
  while (tile !== null) {
    route.push(tile);
    if (goal.has(tile)) break;
    const field = fieldFor(s, placeId);
    let next: number | null = null;
    let least = Infinity;
    for (const n of neighbours(tile)) {
      const cost = edge(g, tile, n, placeId) + field[n]!;
      const tied = next !== null && Math.abs(cost - least) <= EPSILON;
      if (tied ? s.traffic[n]! > s.traffic[next!]! : cost < least) {
        next = n;
        least = cost;
      }
    }
    tile = next;
  }
  return route;
}
