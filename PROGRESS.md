# Progress

## Current state (session 1, 2026-12-24)

Milestone 1 is complete.

### Implemented and verified by automated tests

- Determinism, including through JSON serialisation.
- Credit conservation, value bounds and job slot limits over 40 days on 3 seeds.
- Decisions: hunger, rest, wages, distance, savings, unpayable jobs, survival motive.
- Construction needing both minerals and labour; placement rules; cancellation refunds.
- Growth from 8 to 12 colonists and stable conditions over 60 days (seed 1).
- Neglect leading to subsistence rather than collapse, and recovery through entertainment (3 seeds).
- Immigration requiring a bed.
- In Chrome: pause, invalid and valid placement, building inspection, wage slider, a farm built by colonists, no console errors.

### Implemented but not covered by tests

- Colonist inspector, site cancellation button, Escape key, happiness colours, window resizing.
- Performance with large colonies has not been measured. Decisions and job counts scan all
  colonists and buildings, so expect to need indexes in the hundreds.

### Not implemented

Roads, resource transport (stock is colony-wide), spending priorities, emigration, saves, terraforming.

## Known issues

- Subsistence colonies report happiness near 70, which looks too content for people with no reserves.
- Wages well above the default drain the treasury quickly. This is intended pressure, but the interface does not warn about it.
- Habitation is only useful for growth; colonists never move to a closer home.
- Work is on branch `prototype-foundation`, not yet merged to `master`.

## Verification

Run `npm run verify`. Last result: build passed, all simulation tests passed, 1 browser test passed.

## Recommended next task

Milestone 2, starting with traffic recording and tile-based paths.
