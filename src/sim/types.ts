export type Resource = 'oxygen' | 'food' | 'minerals';
export type Occupation = 'technician' | 'farmer' | 'miner' | 'builder';
/** Things colonists buy from the colony. */
export type Good = 'meal' | 'entertainment';
export type BuildingType = 'habitat' | 'oxygen' | 'mine' | 'farm' | 'entertainment';

export const RESOURCES: readonly Resource[] = ['oxygen', 'food', 'minerals'];
export const OCCUPATIONS: readonly Occupation[] = ['technician', 'farmer', 'miner', 'builder'];
export const GOODS: readonly Good[] = ['meal', 'entertainment'];
export const BUILDING_TYPES: readonly BuildingType[] = ['habitat', 'farm', 'oxygen', 'mine', 'entertainment'];

export interface Vec {
  x: number;
  y: number;
}

export interface Building {
  id: number;
  type: BuildingType;
  /** Top-left tile. */
  x: number;
  y: number;
  /** awaiting = designated but minerals not yet allocated. */
  status: 'awaiting' | 'building' | 'active';
  labourDone: number;
  /** Output multiplier from terrain (ore coverage for mines, otherwise 1). */
  yield: number;
}

export type ActionKind = 'work' | 'eat' | 'play' | 'rest';

export interface Plan {
  kind: ActionKind;
  /** A building or the roadworks; null only for homeless colonists resting where they stand. */
  placeId: number | null;
  /** Estimated net benefit per hour; kept so the UI can explain choices. */
  score: number;
  /** Working to end a shortage: carries on even if the treasury cannot pay. */
  survival?: boolean;
}

export interface Colonist {
  id: number;
  name: string;
  x: number;
  y: number;
  energy: number;
  leisure: number;
  happiness: number;
  credits: number;
  homeId: number | null;
  /** Personal multiplier on how much credits are valued. */
  ambition: number;
  plan: Plan | null;
  phase: 'travel' | 'act';
  minutesLeft: number;
  /** Tiles still to cross while travelling. */
  route: number[];
  /** Alternatives weighed at the last decision, best first. */
  considered: Plan[];
}

/** A stretch of road under construction. */
export interface Roadworks {
  id: number;
  /** Tile where builders gather. */
  anchor: number;
  /** Tiles still to pave, in order. Their minerals are already paid. */
  tiles: number[];
  /** Fraction of the first remaining tile that is done. */
  progress: number;
}

export type Flows = Record<Resource, { produced: number; used: number }>;

/** Credits moving through the treasury in one day. */
export interface Ledger {
  sales: Record<Good, number>;
  wages: number;
}

export interface LogEntry {
  minute: number;
  text: string;
}

/** Plain JSON data: the entire simulation can be serialised as is. */
export interface ColonyState {
  minute: number;
  rng: number;
  nextId: number;
  treasury: number;
  stock: Record<Resource, number>;
  wages: Record<Occupation, number>;
  prices: Record<Good, number>;
  /** Tile indices (y * width + x) containing ore. */
  ore: number[];
  buildings: Building[];
  /** Paved tile indices. */
  roads: number[];
  roadworks: Roadworks | null;
  /** Recent trips per day across each tile. */
  traffic: number[];
  /** Raised whenever buildings or roads change, to refresh derived path data. */
  terrainVersion: number;
  colonists: Colonist[];
  suffocating: boolean;
  today: Flows;
  yesterday: Flows;
  ledgerToday: Ledger;
  ledgerYesterday: Ledger;
  log: LogEntry[];
}
