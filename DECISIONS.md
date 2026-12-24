# Decisions

## Technical

1. **Headless deterministic simulation.** Emergent behaviour needs long, repeatable test runs.
2. **DOM for the interface, PixiJS for the map only.** Forms and text are better and more accessible in HTML.
3. **No UI framework or entity-component system.** Not justified at this size.
4. **Browser test uses installed Google Chrome**, avoiding a Playwright browser download.

## Game assumptions (not stated in SPEC.md)

1. **Closed money supply.** The treasury starts with 3000 credits and recovers wages through sales.
2. **No deaths or emigration.** Starvation causes exhaustion and misery. *Needs owner's view.*
3. **Fixed prices.** The specification gives the player wages, not prices.
4. **Food is eaten at farms**, as the specification lists no shop or canteen.
5. **Mines must cover ore**; output scales with coverage. This makes location matter.
6. **Employment is chosen per shift**, so wage changes act quickly.
7. **Entertainment is unstaffed** for now.
8. **Each colonist has an `ambition` trait** (0.8 to 1.2) scaling the value of credits.
9. **Newcomers bring 60 credits** and arrive at most every 12 hours.
10. **Sites receive minerals strictly in the order designated.**

## Findings from balance probes

- **Hoarding.** At first, savings absorbed the whole treasury and the colony locked up.
  Credit value now falls faster with wealth, and home rest is capped so that
  entertainment is worth paying for and money recirculates.
- **Survival motive.** Without it, wealthy colonists starved beside an idle farm and raising
  wages only delayed it. Colonists now act on shortages that hurt them personally. This is a
  behavioural rule added to meet "attempts to improve their wellbeing", not a player mechanic.
