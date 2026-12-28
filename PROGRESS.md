# Progress

## Current state (session 3, 2026-12-28)

Milestones 1 and 2 are complete. All five stages of the interface plan in USABILITY_AUDIT.md
are done, approved by the owner on 2026-12-28. Meals now start at 15 credits (see DECISIONS.md).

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
- Prices: limits, effect on choices, charging on arrival. Ledger matches the treasury. Matching prices refill
  a treasury drained by wages (3 seeds); overcharging lowers happiness.
- Problems and causes: the audit's stalled opening, overspending on day 1, no false treasury alarm at default wages
  (seed 1), ordering, delay and clearing; explanations never alter the colony.
- Trends match actual stock changes; colonists' reasons name the deciding factor; history combines repeated shortages
  over 25 days without losing any (seed 1).
- Promised refunds equal actual refunds; predicted waits count sites already in line.
- The standard opening completes and grows to 12 colonists unaided within 40 days (seeds 11 to 13).
- In Chrome: starting, building and inspecting by keyboard alone, shortcuts, and the warning before leaving.
- In Chrome: ore coverage, refusals and waits shown beside the pointer; site states; occupied buildings selectable at
  their centre; colonists selectable from a building's occupants or the Colonists report.
- In Chrome: introduction holds time still, Help pauses and resumes at the same speed, history filters, the calculation
  behind a colonist's choice and its map highlight.
- In Chrome: exact, stepped and held wage and price changes; alerts leading to the right wage; every control visible,
  reachable and unclipped at 1024x640, 1280x800, 1366x768 and 1920x1080 with a report open.
- In Chrome: price control and treasury table, pause, invalid and valid placement, building inspection, wage control, a farm built by
  colonists, roads appearing unprompted, traffic overlay, no console errors.

### Implemented but not covered by tests

- Colonist shapes by happiness (squares seen in Chrome, circles too; triangles only in the legend).
- Screen readers, and browsers other than Chrome, have not been tried. Nor has anyone new to the game.
- Clicking colonists while they walk. The click area was widened from 0.6 to 0.8 tiles, but at 10x they still move too
  fast to catch reliably, so the Colonists report is the dependable route.
- Food and happiness alerts in the browser; reports other than History and Problems.
- Colonist inspector, site cancellation button, Escape key, happiness colours, window resizing.
- Performance with large colonies has not been measured. With 12 colonists a step takes about
  3.5 microseconds (about 2 before roads). Decisions and job counts scan all colonists and
  buildings, so expect to need indexes in the hundreds.

### Not implemented

Resource transport (stock is colony-wide), spending priorities, emigration, saves, terraforming.

## Known issues

- Without entertainment, savings stop people working. With meals at the old price of 10, oxygen first ran out around
  day 3 (seed 1, farm-only opening). Alerts now explain this. Meals at 20 credits prevented it
  over 90 days with nothing built (seed 1); other openings are untested.
- A neglected colony may never build roads, because minerals stay at the reserve. The Growth and roads report says so.
- At the new meal price a colony where nothing is built still runs short eventually (from about day 36), and average
  happiness is a few points lower than before. Both were expected. Several older tests pin meals at 10 credits, because
  they check what happens when savings build up.
- Subsistence colonies report happiness near 70, which looks too content for people with no reserves.
- Wages well above the default drain the treasury quickly unless prices rise too. This is intended pressure.
- Habitation is only useful for growth; colonists never move to a closer home.
- Work is on branch `prototype-foundation`, not yet merged to `master`.

## Questions awaiting the owner

None blocks milestone 3. Current behaviour is the assumption until answered.

1. Should colonists be able to die or leave? Currently shortages only exhaust and upset them.
2. Should surplus minerals be exportable for credits? At present the only new money is the 60 credits each immigrant brings. Not built.
3. Should the player have any direct say over roads, such as a budget or an off switch? Currently none.

The survival motive (see DECISIONS.md) is an addition to the specification that the owner
has been told about but has not explicitly approved.

## Verification

Run `npm run verify` (needs Google Chrome). Its type check, simulation tests and browser tests are
independent and can be run at the same time; the browser tests make their own build.
Last run 2026-12-28, end of session 3:

- Type check and production build: passed.
- Simulation and interface logic tests: 62 of 62 passed.
- Browser tests: 7 of 7 passed.

## Recommended next task

The audit work is finished. If possible, watch one or two new people play before building further. Then:

Milestone 3 (resource transport), in this order:

1. Hold stock at the buildings that produce it, keeping colony totals as a derived sum.
2. Make construction sites need minerals delivered, carried by paid colonists along `findRoute`.
3. Extend to food only if it proves readable; treat oxygen as piped unless the owner says otherwise.

Compare `npm run headless -- 90 1 active` before and after, since hauling takes labour and shifts the balance.
Nothing is half-finished in the code.
