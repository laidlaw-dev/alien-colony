# Progress

## Current state (session 2, 2026-12-26)

Milestones 1 and 2 are complete.

### Implemented and verified by automated tests

- Determinism, including through JSON serialisation, with roads and traffic.
- Credit conservation, value bounds and job slot limits over 40 days on 3 seeds.
- Decisions: hunger, rest, wages, distance, savings, unpayable jobs, survival motive.
- Construction needing both minerals and labour; placement rules; cancellation refunds.
- Growth from 8 to 12 colonists and stable conditions over 60 days (seed 1).
- Neglect leading to subsistence rather than collapse, and recovery through entertainment (3 seeds).
- Immigration requiring a bed.
- Paths: connected, around buildings, out of enclosures, using roads; real trips match expected times.
- Roads: demand threshold, mineral reserve, need for paid builders, removal under new buildings,
  emergence and levelling off over 80 days, and less travelling than without them (3 seeds).
- In Chrome: pause, invalid and valid placement, building inspection, wage slider, a farm built by
  colonists, roads appearing unprompted, traffic overlay, no console errors.

### Implemented but not covered by tests

- Colonist inspector, site cancellation button, Escape key, happiness colours, window resizing.
- Performance with large colonies has not been measured. With 12 colonists a step takes about
  3.5 microseconds (about 2 before roads). Decisions and job counts scan all colonists and
  buildings, so expect to need indexes in the hundreds.

### Not implemented

Resource transport (stock is colony-wide), spending priorities, emigration, saves, terraforming.

## Known issues

- Without entertainment, savings stop people working and oxygen first runs out around day 3
  (seed 1, farm-only opening; session 1 code does the same). Nothing in the interface explains why.
- A neglected colony may never build roads, because minerals stay at the reserve. The Roads panel says so.
- Repeated oxygen messages can push everything else out of the event list.
- Subsistence colonies report happiness near 70, which looks too content for people with no reserves.
- Wages well above the default drain the treasury quickly. This is intended pressure, but the interface does not warn about it.
- Habitation is only useful for growth; colonists never move to a closer home.
- Work is on branch `prototype-foundation`, not yet merged to `master`.

## Questions awaiting the owner

None blocks milestone 3. Current behaviour is the assumption until answered.

1. Should colonists be able to die or leave? Currently shortages only exhaust and upset them.
2. Should the player set food and entertainment prices? Currently fixed at 10 and 8 credits.
3. Should the player have any direct say over roads, such as a budget or an off switch? Currently none.

The survival motive (see DECISIONS.md) is an addition to the specification that the owner
has been told about but has not explicitly approved.

## Verification

Run `npm run verify` (needs Google Chrome). Its type check, simulation tests and browser tests are
independent and can be run at the same time; the browser tests make their own build.
Last run 2026-12-26, end of session 2:

- Type check and production build: passed.
- Simulation tests: 34 of 34 passed.
- Browser tests: 2 of 2 passed.

## Recommended next task

Milestone 3 (resource transport), in this order:

1. Hold stock at the buildings that produce it, keeping colony totals as a derived sum.
2. Make construction sites need minerals delivered, carried by paid colonists along `findRoute`.
3. Extend to food only if it proves readable; treat oxygen as piped unless the owner says otherwise.

Compare `npm run headless -- 90 1 active` before and after, since hauling takes labour and shifts the balance.
Nothing is half-finished in the code.
