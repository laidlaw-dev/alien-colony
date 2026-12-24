# Architecture

Three layers, with dependencies pointing only towards the simulation:

| Layer | Path | Role |
|---|---|---|
| Simulation | `src/sim/` | All rules. Pure TypeScript, deterministic, no DOM, timers or `Math.random` |
| Rendering | `src/render/mapView.ts` | PixiJS drawing, pointer input to callbacks |
| Interface | `src/ui/hud.ts` | DOM controls and readouts |

`src/main.ts` wires them together and owns the clock. `tsconfig.sim.json` compiles
`src/sim` without DOM or Node types, so a browser dependency there fails the build.

## State

`ColonyState` (`types.ts`) is plain JSON containing everything, including the random
generator's state. A state that has been through JSON continues identically, which is
tested and is the basis for future save/load. The interface reads state directly but
changes it only through the commands in `simulation.ts`: `placeBuilding`, `cancelSite`, `setWage`.

## Time

`step(state)` advances one simulated minute. At 1x the client runs 10 steps per real
second; speed changes the number of steps, never their size.

Order within a step: allocate minerals to sites, breathe, update each colonist,
complete construction, immigration (every 12 h), roll daily flow totals.

## Simulation modules

- `config.ts`: every balance number.
- `decisions.ts`: scores a colonist's options. **The core of the game.**
- `colonists.ts`: carries out plans (travel, then act), needs, happiness, housing.
- `buildings.ts`: placement, jobs, storage, mineral allocation.
- `immigration.ts`: conditions and arrivals.
- `simulation.ts`: colony creation, `step`, player commands.

## Colonist model

A colonist with no plan scores each option as estimated net benefit per hour,
travel included, and takes the best:

- **Eat / play**: cubic need gain minus the price, in subjective credit value.
- **Rest**: free leisure at home, but only up to a cap.
- **Work**: wage times credit value, minus effort. Credit value falls as savings rise.
- **Survival**: work that relieves a shortage hurting them now gets a bonus and continues unpaid.

A plan lasts one 4 h shift, meal, visit or rest. Employment is therefore chosen per
shift. Jobs count both present and travelling workers, so they cannot be oversubscribed.

## Economy

Credits are conserved: the treasury pays wages, and colonists pay for food and
entertainment. Only immigrants bring new credits in.

## Where planned features attach

- Roads: replace the straight-line `travel` / `travelHours` pair with tile paths.
- Hauling: move `stock` from the colony to buildings.
- Terraforming: scale oxygen use and farm yields through state-level conditions.
