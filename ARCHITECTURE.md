# Architecture

Three layers, with dependencies pointing only towards the simulation:

| Layer | Path | Role |
|---|---|---|
| Simulation | `src/sim/` | All rules. Pure TypeScript, deterministic, no DOM, timers or `Math.random` |
| Rendering | `src/render/` | PixiJS drawing, pointer input to callbacks (`mapView.ts`), building position under the pointer (`site.ts`) |
| Interface | `src/ui/` | DOM controls and readouts (`hud.ts`, `controls.ts`), problems and trends (`advice.ts`), colonists' motives (`reasons.ts`), event history (`history.ts`), placement facts (`placement.ts`), introduction (`intro.ts`) |

`src/main.ts` wires them together and owns the clock. `tsconfig.sim.json` compiles
`src/sim` without DOM or Node types, so a browser dependency there fails the build.

## State

`ColonyState` (`types.ts`) is plain JSON containing everything, including the random
generator's state. A state that has been through JSON continues identically, which is
tested and is the basis for future save/load. The interface reads state directly but
changes it only through the commands in `simulation.ts`: `placeBuilding`, `cancelSite`, `setWage`, `setPrice`.

## Time

`step(state)` advances one simulated minute. At 1x the client runs 10 steps per real
second; speed changes the number of steps, never their size.

Order within a step: allocate minerals to sites, breathe, update each colonist,
complete construction and roadworks, fade traffic (hourly), immigration (every 12 h),
roll daily flow totals and consider new roadworks (midnight).

## Simulation modules

- `config.ts`: every balance number.
- `decisions.ts`: scores a colonist's options. **The core of the game.**
- `colonists.ts`: carries out plans (travel, then act), needs, happiness, housing.
- `buildings.ts`: placement, jobs (`jobs`, `jobFor`, covering roadworks too), storage, mineral allocation.
- `paths.ts`: travel costs and routes over tiles.
- `roads.ts`: traffic, road demand, roadworks.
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

## Movement and roads

`paths.ts` computes one Dijkstra cost field per destination, in units of open-ground tiles.
The same field gives the travel time colonists expect and the route they walk. Fields are
cached outside the state in a `WeakMap` and rebuilt when `terrainVersion` changes, so
**any code that changes buildings or roads must raise `terrainVersion`**. A route is fixed
at departure. Equally short routes are settled in favour of the more trodden one.

Each tile crossed adds to `traffic`, a fading average in trips per day. At midnight the
busiest unpaved tiles become one stretch of `roadworks`, which offers builder jobs like a
building site and opens tile by tile. `Plan.placeId` names a building or the roadworks.

## Economy

Credits are conserved: the treasury pays wages, and colonists pay for food and
entertainment. Only immigrants bring new credits in.
The player sets both wages and prices. `ledgerToday` and `ledgerYesterday` record sales and wages,
and must account for every change in the treasury (tested).

## Interface

The screen is divided by how often things are needed: status and speed (top bar), current problems (alert row),
building (bar beneath the map), wages and prices (upper side panel), details of the selection or colony (lower side
panel), and occasional reports (drawer over the map). Rows have fixed heights and only details and reports scroll, so
controls never move or leave the screen at 1024x640 and above.

`advice.ts` has no DOM and is unit tested. It explains idle workplaces by running `evaluateOptions`, the colonists'
own scoring, for everyone as if they chose now, and again with a newcomer's savings to see whether wealth is the reason.
**Do not add separate rules for motives there**, or explanations will drift from behaviour. `ProblemTracker` reports
staffing gaps only after six simulated hours, because gaps between shifts are normal.

`reasons.ts` explains one colonist in words. `Reasons` records the explanation when a new plan first appears, because
needs and savings move on afterwards. `history.ts` follows the simulation's 60-entry log, recognising shortages by their
text, so **changing log wording in `simulation.ts` may need a change there** (covered by a test). History and reasons
live only in the interface and will need rebuilding or storing when saves are added.

Keyboard: `main.ts` handles shortcuts; the map element takes focus and moves a marker with the arrow keys, using the
same `choose` path as a click. Buttons clicked with the mouse give up focus so that Space always pauses.

The game starts paused behind the introduction; Help reopens it and pauses.

`hud.ts` rebuilds a readout only when its content changes, and reuses alert buttons so a refresh cannot swallow a click.

## Where planned features attach

- Hauling: move `stock` from the colony to buildings; carriers can use `findRoute` and will add to `traffic`.
- Terraforming: scale oxygen use and farm yields through state-level conditions.
