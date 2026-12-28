# Decisions

## Technical

1. **Headless deterministic simulation.** Emergent behaviour needs long, repeatable test runs.
2. **DOM for the interface, PixiJS for the map only.** Forms and text are better and more accessible in HTML.
3. **No UI framework or entity-component system.** Not justified at this size.
4. **Browser test uses installed Google Chrome**, avoiding a Playwright browser download.
5. **Cost fields per destination, not A\* per trip.** Every decision compares travel time to every
   option, so one cached field per place is cheaper and keeps estimates and routes consistent.
6. **Desktops and laptops are the target.** Phones and other small screens need not be supported (owner,
   2026-12-28). The working minimum window is 1024×640.

## Game assumptions (not stated in SPEC.md)

1. **Closed money supply.** The treasury starts with 3000 credits and recovers wages through sales.
2. **No deaths or emigration.** Starvation causes exhaustion and misery. *Needs owner's view.*
3. **The player sets meal and entertainment prices** (0 to 60 credits, starting at 15 and 8; meals started at 10
   until 2026-12-28). Approved by the owner on 2026-12-26 as an addition to SPEC.md, because fixed prices could not balance higher wages.
4. **Food is eaten at farms**, as the specification lists no shop or canteen.
5. **Mines must cover ore**; output scales with coverage. This makes location matter.
6. **Employment is chosen per shift**, so wage changes act quickly.
7. **Entertainment is unstaffed** for now.
8. **Each colonist has an `ambition` trait** (0.8 to 1.2) scaling the value of credits.
9. **Newcomers bring 60 credits** and arrive at most every 12 hours.
10. **Sites receive minerals strictly in the order designated.**
11. **The colony starts roadworks itself**, from traffic of 8 trips a day. The player has no direct
    road tool, only the builder wage and where buildings go. The specification says roads "emerge".
12. **Roads come after the player's projects**: none start while a building awaits minerals, and
    50 minerals are always left in reserve.
13. **Roads double travel speed.** Travel costs energy per hour, so they also save energy.
14. **Buildings may be placed over roads**, which removes the paving. Emergent roads should not block the player.
15. **Colonists walk around buildings**, but can cut through if enclosed, so nobody is ever trapped.
16. **Roads do not wear out** when disused.

## Findings from balance probes

- **Hoarding.** At first, savings absorbed the whole treasury and the colony locked up.
  Credit value now falls faster with wealth, and home rest is capped so that
  entertainment is worth paying for and money recirculates.
- **Survival motive.** Without it, wealthy colonists starved beside an idle farm and raising
  wages only delayed it. Colonists now act on shortages that hurt them personally. This is a
  behavioural rule added to meet "attempts to improve their wellbeing", not a player mechanic.
- **Roads (session 2).** With the standard opening, days 60 to 90, seeds 1 to 3: time travelling fell
  from 3.72-3.79 to 2.85-2.93 hours per colonist per day. Paving levels off at 15 to 17 tiles.
- **Prices (session 2).** At wage 8 and default prices the treasury was empty by about day 10 and stayed so.
  Prices of 16 and 13 held it at 2300 to 2500 by day 90 (seeds 1 and 2), and also refill it after it has emptied.
  Broadly, prices must rise with wages. Without entertainment, wage 5 needs meals near 20 credits.
  Overcharging fills the treasury but leaves colonists hungry: meals at 30 with wage 5 held happiness near 54.
  At wage 20 even high prices barely keep up in the first weeks.

## Balance options for the opening (session 3)

**The owner chose option A on 2026-12-28.** Meals now start at 15 credits. The figures below predate the change.

The standard opening (farm, entertainment, habitation, default wages) usually stalls if the player then does nothing.
Means over seeds 11 to 16 for 90 days; "short" is hours a day without food.

| Option | Opening left alone: finished, short, colonists | Nothing built: short, first shortage | Player following alerts |
|---|---|---|---|
| Now | 1 of 6, 11.5 h, 8 to 12 | 13.6 h, day 7 | No shortages, 24 colonists |
| A. Meals start at 15, not 10 | 6 of 6, 0 h, 12 | 0.3 h, day 36 | No shortages, 24 colonists |
| B. Start with entertainment built | 6 of 6, 0 h, 12 | None in 90 days | No shortages, 24 colonists |
| C. Savings deter work less (`wealthHalf` 40 to 80) | 6 of 6, 0 h, 12 | 11.2 h, day 17 | No shortages, 24 colonists |

Brief oxygen shortages remained in A and C (under 0.1 h a day with the opening), not in B. Average happiness with the
opening was 72 now, 68 in A, 78 in B and 80 in C. The player following alerts raised a wage by 1 or prices by 2 to 3
twice a day when told of a problem, and built from a fixed list. More starting minerals or lower starting savings
hardly helped (seeds 1 to 6, 30 days).

Recommended: A. It is one starting value the player can change, colonists behave as before, and neglect still
has consequences. B removes the early challenge. C changes how colonists think everywhere, not only at the start.
