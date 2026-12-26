/** All balance numbers live here. Rates are per simulated hour unless noted. */
import type { BuildingType, Occupation, Resource } from './types.ts';

export const MINUTES_PER_HOUR = 60;
export const MINUTES_PER_DAY = 24 * 60;

export const MAP = { width: 36, height: 24 } as const;
/** Every building occupies a square of this many tiles per side. */
export const BUILDING_SIZE = 2;

export interface BuildingSpec {
  label: string;
  minerals: number;
  /** Worker-hours needed to construct. */
  labour: number;
  /** Beds in a habitat, concurrent visitors in an entertainment facility. */
  capacity: number;
  industry?: {
    occupation: Occupation;
    slots: number;
    output: Resource;
    perWorkerHour: number;
    /** Storage each completed building adds to the colony-wide stock limit. */
    storage: number;
  };
}

export const BUILDINGS: Record<BuildingType, BuildingSpec> = {
  habitat: { label: 'Habitation', minerals: 40, labour: 16, capacity: 4 },
  oxygen: {
    label: 'Oxygen generator', minerals: 40, labour: 16, capacity: 0,
    industry: { occupation: 'technician', slots: 2, output: 'oxygen', perWorkerHour: 12, storage: 500 },
  },
  mine: {
    label: 'Mine', minerals: 30, labour: 12, capacity: 0,
    industry: { occupation: 'miner', slots: 3, output: 'minerals', perWorkerHour: 2, storage: 200 },
  },
  farm: {
    label: 'Farm', minerals: 30, labour: 12, capacity: 0,
    industry: { occupation: 'farmer', slots: 3, output: 'food', perWorkerHour: 0.5, storage: 60 },
  },
  entertainment: { label: 'Entertainment', minerals: 50, labour: 20, capacity: 4 },
};

export const BUILDER_SLOTS = 3;

export const START = {
  colonists: 8,
  treasury: 3000,
  colonistCredits: 60,
  wage: 5,
  prices: { meal: 10, entertainment: 8 },
  stock: { oxygen: 350, food: 40, minerals: 80 },
} as const;

export const WAGE_LIMITS = { min: 0, max: 30 } as const;

export const PRICE_LIMITS = { min: 0, max: 60 } as const;

export const COLONIST = {
  tilesPerHour: 15,
  /** Movement speed multiplier below the minimum working energy. */
  exhaustedSpeed: 0.5,
  shiftHours: 4,
  /** Jobs are only offered while the treasury can cover this many hours' pay. */
  payCoverHours: 1,
  mealHours: 0.5,
  playHours: 2,
  restHours: 2,
  mealEnergy: 50,
  playLeisure: 20,
  restLeisure: 6,
  /** Resting cannot raise leisure past this; only entertainment can. */
  restLeisureCap: 65,
  homelessRestFactor: 0.5,
  oxygenUse: 1,
  energyDrain: { base: 1.5, travel: 2, work: 4, suffocating: 4 },
  leisureDrain: { base: 2, work: 2 },
  /** Below this a colonist is too weak to take a job. */
  minWorkEnergy: 15,
  /** Rest alone restores energy only up to this level; beyond it needs food. */
  restEnergyCap: 30,
  restEnergy: 5,
} as const;

export const ROADS = {
  /** Travel speed on a road relative to open ground. */
  speed: 2,
  /** Trips per day at which a tile is worth paving. */
  minTrips: 8,
  /** Traffic is averaged over roughly this many days. */
  memoryDays: 3,
  /** Per tile. */
  minerals: 2,
  labour: 1,
  /** Longest stretch started at once. */
  maxStretch: 8,
  slots: 2,
  /** Roads never take minerals below this, leaving some for the player's projects. */
  mineralReserve: 50,
  /** Reluctance, in tiles, to cut through a building that is not the destination. */
  throughBuilding: 4,
} as const;

/** Weights for the utility comparison in decisions.ts. */
export const UTILITY = {
  hunger: 150,
  leisure: 120,
  /** Credits held at which an extra credit is worth half as much. */
  wealthHalf: 40,
  workEffort: 1,
  /** Extra hourly worth of producing something whose absence is hurting you. */
  survival: 6,
  /** A food shortage only motivates colonists whose energy is below this. */
  hungryBelow: 50,
} as const;

export const IMMIGRATION = {
  intervalHours: 12,
  minHappiness: 55,
  /** Stock required per colonist, counting the newcomer. */
  foodPerHead: 2,
  oxygenPerHead: 24,
  credits: 60,
} as const;
