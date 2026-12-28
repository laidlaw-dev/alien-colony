# Usability Audit

Audited 2026-12-28 at commit `c9d4aca`. The findings describe the game as it was then.

**Status:** structure approved 2026-12-28. Stages 1 to 3 are implemented, with the introduction, legend
and paused start from stage 5. Stage 4 and the rest of stage 5 are not started.

## Executive summary

The controls work, but the interface does not yet help someone run a colony. Four problems matter most:

1. **The colony can fail quietly.** After a sensible opening at default wages, construction stopped and oxygen ran
   out repeatedly for over a week, while the header showed "Happiness 76" and "Minerals 0" in ordinary white text.
2. **The game does not say why.** The cause was that colonists had savings and saw no gain in working. The nearest
   the interface came to saying so was `-0.0 work at mine`, inside one colonist's details.
3. **Everything shares one scrolling column.** Controls, monitoring, details and history compete for the same
   320 pixels. Details start near the bottom of a 1280×800 window, and reading history hides the controls.
4. **Wages and prices cannot be set accurately with a mouse.** One pixel of movement changes a wage by about
   0.6 credits, and there is no way to type a value or step it with a button.

Larger sliders and a scrolling history box would fix the two problems you noticed, but not the first two above.
I recommend reorganising the screen by how often each thing is needed, and adding an alert area that names each
problem and its cause. All of it can be derived from existing game state, with no change to the simulation.

## How this was tested

I played the running game in Google Chrome, driven by automation that sent real mouse, wheel, keyboard and
(emulated) touch input, and I examined screenshots. Unless stated, the window was 1280×800 and the map seed 1.

| Session | What was done |
|---|---|
| Standard opening | Farm, Entertainment and Habitation placed at the start, default wages, 10×, 13 days |
| Farm only | One farm, default wages, 10×, 10 days |
| Neglect | Nothing built, 10×, 13 days |
| Stall and rescue | Standard opening for 6 days, inspected everything, then raised the Builder wage |
| Overspending | Seed 2, all wages 30, meals free |
| Placement | Valid, invalid and partial-ore sites, five sites at once, cancelling, Esc, right click |
| Controls | Pixel-by-pixel slider drags, arrow keys, Tab order, wheel, touch, page reload |
| Window sizes | 600×900, 800×600, 1024×768, 1366×768, 1920×1080, 2560×1440, and a live resize |

**Limits.** The longer sessions used a simulated clock to advance faster. This was one evaluator, not a study with
new players, so statements about what a player would *think* are judgement. I did not test Firefox, Safari, physical
touch devices, screen readers or colour-blind vision.

Each finding is marked **Observed** (seen in the running game) or **Inferred** (from the code, not seen happening).

## Findings

| # | Severity | Finding | Basis |
|---|---|---|---|
| C1 | Critical | Serious problems raise no alert | Observed |
| C2 | Critical | Stalled work is not explained | Observed |
| M1 | Major | Wage and price sliders are too imprecise | Observed |
| M2 | Major | One scrolling column holds everything | Observed |
| M3 | Major | Details open partly off screen and move what is below | Observed |
| M4 | Major | No objective, legend or guidance | Observed |
| M5 | Major | Actions are weakly acknowledged | Observed |
| M6 | Major | History is flooded by repeats and omits key events | Observed |
| M7 | Major | Numbers lack direction and meaning | Observed |
| M8 | Major | Colonists' reasoning is shown as raw scores | Observed |
| M9 | Major | Placement hides facts the player needs | Observed |
| M10 | Major | Layout suits only large windows | Observed |
| M11 | Major | Moving colonists are hard to select | Inferred |
| M12 | Major | Reloading loses the colony without warning | Observed |
| N1 | Minor | Labels are ambiguous or inconsistent | Observed |
| N2 | Minor | Keyboard support is incomplete | Observed, part inferred |
| N3 | Minor | Meaning carried by colour alone | Observed, part inferred |
| N4 | Minor | Low-value information is always on show | Observed |
| N5 | Minor | Text in the panel cannot stay selected | Observed |

### Critical

#### C1. Serious problems raise no alert

**Evidence.**
- Standard opening: minerals stayed at 0 in every half-day check from day 1 to day 14, and two of the three
  projects never finished. "Minerals 0" is never highlighted; the code has no low state for it.
- Oxygen ran out about twice a day from day 11 to day 13. The only signs were one reddened number in the header
  and lines in the event list, which is below the visible area.
- Average happiness read 71 to 77 from day 3 onwards, which suggests all is well.
- Oxygen turns red at 12 hours' supply. If production stops, that leaves about 7 seconds at 10×.
- Overspending: the treasury emptied on day 2. No warning appeared in any day 1 check, and nothing was logged.

**Consequence.** A player watching the map or header can miss that the colony is failing, or that nothing has been
built for days.

**Recommendation.** Add a permanent alert area listing current problems, most serious first, with the cause and a
link to the relevant control or building. Problems remain listed until resolved. Warn on time remaining ("oxygen lasts
9 hours at the current rate") and mark zero minerals as a problem whenever a project is waiting for them.

#### C2. Stalled work is not explained

**Evidence.** In the stalled colony on day 7:

| Where I looked | What it said |
|---|---|
| Entertainment site | "Under construction: 4.0 of 20 labour hours. Builder jobs filled: 0 of 3." |
| Habitation site | "Waiting for 40 minerals." |
| Mine | "Miner jobs filled: 0 of 3. Ore coverage: 100%." |
| Wages panel | "0/3 jobs" for miners and builders, in small grey text |
| A colonist | `-0.0 work at mine` |

- "Under construction" was shown although no builder was present in 55 of 60 checks over six days.
- The chain is: no miners, so no minerals, so no habitation, so no immigrants. No screen connects these steps.
- A site waiting for minerals does not show how many are available, its place in the queue, or that earlier
  sites are served first. On the map it looks the same as a site that has minerals but no progress.
- With wages at 0, the farm still says only "Farmer jobs filled: 0 of 3".
- The remedy worked: raising the Builder wage from 5 to 12 brought two builders within 9 seconds at 1×.

**Consequence.** The central skill of the game is adjusting incentives, yet the player is not told that incentives are
the problem. Waiting or building more, the natural responses, make no difference.

**Recommendation.** Give each site and workplace one plain status with its cause:
"Halted: no builders. Colonists prefer resting at the current wage of 5." "Second in line for minerals: 0 of 40, and no
one is mining." Give waiting, unstaffed and active sites different appearances on the map.

### Major

#### M1. Wage and price sliders are too imprecise

*You reported this one; these are the measurements.*

**Evidence.** Each slider is 65×16 pixels. Dragging the Farmer slider 20 pixels moved it from 7.5 to 19.5: about 0.6
credits, or more than one step, per pixel. Some values were skipped entirely. Meal price moved 24 credits in the same
distance. Arrow keys do step accurately, but nothing says so. The useful range is narrow: wages of 5 to 12 occupy
about 12 pixels.

**Consequence.** Setting an intended value takes repeated attempts, on the most important control in the game.

**Recommendation.** Use a − button, a typed number and a + button, at least 32 pixels high, stepping by 0.5 for wages
and 1 for prices. Hold to repeat. A slider is not needed as well.

#### M2. One scrolling column holds everything

*This includes the history problem you reported.*

**Evidence.** The side panel shows 753 pixels of content at 1280×800 but needs 1019 at the start and up to 1263 once
the event list fills. At the bottom, all building buttons, wages and prices are off screen. Even on day 1, the
Immigration, Resource flow and Events sections begin below the visible area.

**Consequence.** The player cannot watch the results of a wage change while making it, and must scroll between cause and
effect.

**Recommendation.** Separate the areas as proposed below. Only history and long details should scroll, each inside
its own region.

#### M3. Details open partly off screen and move what is below

**Evidence.** Selected colonist details run from 690 to 938 pixels down an 800-pixel window, so the list of options,
which is the useful part, is cut off. With the panel scrolled down, a selection can change unseen. Selecting a colonist
moved the "Show traffic" button from 789 to 1017 pixels. The Treasury text also grows by up to two lines as its forecast
comes and goes, moving everything below it by 39 pixels.

**Consequence.** Clicking the map can appear to do nothing. Buttons move as the player reaches for them.

**Recommendation.** Give details a fixed region that is always visible, with fixed positions for its actions.

#### M4. No objective, legend or guidance

**Evidence.** The first screen has no statement of purpose, and time is already running. Nothing explains that
colonists cannot be commanded, that wages steer them, what the yellow-brown squares are, or what the dots and their
colours mean. No element in the page has a tooltip. Buildings show a cost but not what they do: "Entertainment" does
not say it restores leisure, and "Habitation" does not say immigrants need beds.

**Consequence.** New players must infer the core mechanic by experiment while the oxygen supply runs down.

**Recommendation.** Start paused with a short dismissible introduction, reopened from a Help button. Give each
building a one-line purpose, and add a map legend. This is explanation only, not a scripted tutorial.

#### M5. Actions are weakly acknowledged

**Evidence.**
- After a successful placement the message area goes blank. The only confirmations are a faint site on the map and
  an event entry that is off screen.
- Changing a wage updates its number, and nothing more until a colonist next makes a decision. Nothing says that a
  delay is expected.
- Placement refusals appear only in the side panel, away from the pointer. With the panel scrolled in a 1024×600
  window, the refusal was above the visible area, so the click appeared to do nothing.
- "Cancel construction" acts immediately. It does not state the refund or how much of the site's work is lost.

**Consequence.** Players may repeat actions or conclude that a wage change had no effect.

**Recommendation.** Show results beside the pointer or over the map. After a wage change, show "colonists reconsider
when their current activity ends". State the refund on the cancel button.

#### M6. History is flooded by repeats and omits key events

**Evidence.** By day 14 all 12 visible entries were "Oxygen has run out!" and "Oxygen supply restored.", covering under
three days. Founding, designations and the farm's completion had gone. All entries look alike, whatever their
importance. Nobody working, construction stopping and an empty treasury are not recorded.

**Consequence.** History is least useful exactly when the player is trying to find out what went wrong.

**Recommendation.** Combine repeats ("Oxygen ran out 6 times, days 11 to 13"), mark importance, and offer filters. Keep
current problems in the alert area and use history only for the past.

#### M7. Numbers lack direction and meaning

**Evidence.**
- The header shows "Oxygen 349 / 500" but not whether it is rising, or how long it will last. That needs the Resource
  flow table, below the visible area, and mental arithmetic.
- Happiness, energy and leisure have no stated scale. Units for treasury and stocks are not shown in the header.
- The treasury forecast is based on yesterday alone. In the three default-wage sessions it predicted an empty treasury
  in 11 to 18 days for most of the first week; the treasury instead settled near 2,100.
- "Colonists hold 1396 credits in savings" is a main cause of the stall, but is presented as a neutral fact.

**Consequence.** Trends go unnoticed, while a prominent forecast warns of something that does not happen.

**Recommendation.** Show a net daily change and time remaining beside each stock. Base forecasts on several days, which
the interface can collect for itself. Say what high savings mean for willingness to work.

#### M8. Colonists' reasoning is shown as raw scores

**Evidence.** Selecting Ada showed "Options weighed at last decision (benefit per hour)": `6.0 eat at farm`,
`5.8 eat at farm`, `2.6 rest at habitation`, `-0.0 work at mine`, `-0.0 work at farm`. The two farms cannot be told
apart, `-0.0` is a rounding artefact, and nothing says which factor decided the matter: wage, distance, savings or need.

**Consequence.** The game's most distinctive feature is visible but not understandable.

**Recommendation.** Lead with a sentence: "Resting, because savings of 186 credits make a wage of 5 unattractive."
Keep the scores under "Show calculation", and highlight a building on the map when its option is pointed at. Also
summarise the whole colony: how many are working, resting, eating and travelling. That answers "why is nobody
working?" without inspecting people one at a time.

#### M9. Placement hides facts the player needs

**Evidence.**
- A mine half on ore gets the same green preview as one fully on ore. After placement, the site does not mention
  coverage; the figure appears only once the mine is complete, when it is too late to cancel.
- The preview extends down and right from the pointer instead of centring on it.
- Invalid positions turn red, but the reason appears only after clicking.
- Five projects costing 190 minerals were accepted with 80 in stock, with no notice that three would wait.
- On touch, a tap places the building at once with no preview.

**Consequence.** Players can unknowingly build a mine at half output, or queue work the colony cannot supply.

**Recommendation.** Show ore coverage and output, the reason for any refusal, and expected waiting beside the preview.
Centre it on the pointer. Touch input needs no work, as the target is desktops and laptops.

#### M10. Layout suits only large windows

**Evidence.** The panel is always 320 pixels wide.

| Window | Map area used by the map | Colonist dot | Sections starting on screen (of 9) |
|---|---|---|---|
| 1920×1080 | 97% | 16 px | 9 |
| 1366×768 | 97% | 11 px | 6 |
| 1024×768 | 67% | 7 px | 6 |
| 800×600 | 61% | 5 px | 4 |
| 600×900 | 23% | 3 px | 7 |

At 1024 pixels wide and below, the header wraps to two rows. At 1280×800, bands above and below the map are unused
while the panel overflows. Live resizing itself worked correctly.

**Consequence.** Ordinary laptop windows, or higher browser zoom, hide sections.

**Recommendation.** Support desktop and laptop windows of 1024×640 and above. Smaller screens are out of scope (owner's
decision, 2026-12-28), so the two smallest sizes above are for information only. Use the empty space beneath the map. Zooming and panning the map would be a new feature, so I have left it out.

#### M11. Moving colonists are hard to select (inferred)

**Evidence.** At 1280×800 a dot is about 10 pixels wide and the clickable radius about 16. From the configured speeds,
a walking colonist crosses roughly 67 pixels a second at 1× and 670 at 10×. I selected colonists only while paused and
did not measure success on moving ones. Observed separately: colonists take priority over buildings, so clicking the
centre of the occupied mine selected a colonist called Dara.

**Consequence.** Players probably have to pause to inspect anyone, and may miss the building they wanted.

**Recommendation.** List occupants in a building's details, make them selectable, and add a colonist list. Highlight
what a click would select. Limit the colonist click area inside buildings.

#### M12. Reloading loses the colony without warning

**Evidence.** Reloading returned the game from Day 1, 02:31 to a new colony at 00:04 with no prompt. Without a `seed` in
the address, the new map is also different (inferred from the code).

**Consequence.** One accidental key press destroys a long session.

**Recommendation.** Ask for confirmation before leaving. Saving is already planned as milestone 6 and is not
proposed here.

### Minor

- **N1. Labels are ambiguous or inconsistent.** "0/3 jobs" could mean none filled or none available. "No jobs" covers
  both "nothing to build" and "storage is full". The panel says "Designate building", events say "designated", and
  sites say "Cancel construction". The Entertainment label nearly touches its slider. *Use "0 of 3 filled", give the
  reason for no jobs, and use "Build" throughout.*
- **N2. Keyboard support is incomplete.** Space does not pause, there are no speed or building shortcuts, and the map
  cannot receive focus. Reaching the first wage takes ten Tab presses. Placement and selection by keyboard are therefore
  impossible (inferred). *Add Space, 1 to 3 and building shortcuts, shown on the buttons. Offer lists of buildings and
  colonists as a route to selection.*
- **N3. Meaning carried by colour alone.** Low stocks change colour only. Dots change from white to yellow to red with
  happiness, with no legend; I saw white and yellow, and red is from the code. *Add an icon or text to low stocks, and
  a shape or outline to unhappy colonists.*
- **N4. Low-value information is always on show.** Roads have a permanent section although the player cannot control them
  directly. Ledger rows are all zero at the start. *Move both to reports, and put the traffic button on the map.*
- **N5. Panel text cannot stay selected.** Readouts are rebuilt five times a second, which cleared a text selection in
  the event list within 0.6 seconds. This may also disturb screen readers (inferred). *Update only what changed.*

### What already works well

Keep the green and red placement preview, specific refusal reasons, accurate arrow-key steps, visible keyboard focus,
clear pressed states on the speed buttons, and "Held back by" for immigration. That last one is the best explanation in
the game and a good model for the rest. Text contrast is good: 6.2:1 or better for the panel text I measured.

## Proposed interface structure

| Need | Contents | Place |
|---|---|---|
| Monitored continuously | Time, stocks with trend and time remaining, population, happiness | Top bar |
| Demands action | Current problems with causes and links | Alert row under the top bar |
| Used frequently | Build choices | Bar beneath the map |
| Used frequently | Wages, prices, jobs filled | Upper side panel, never scrolls |
| Needed occasionally | Selected colonist or building; colony summary when nothing is selected | Lower side panel, scrolls internally |
| Historical and diagnostic | History, treasury, resource flow, roads, immigration | Reports drawer, closed by default |

```
+--------------------------------------------------------------------------+
| Day 7 00:25 | Oxygen 8 v 1h | Food 93 | Minerals 0 ! | ... | || 1x 3x 10x |
+--------------------------------------------------------------------------+
| ! Oxygen nearly gone   ! Construction halted: no builders  [Show]  +1    |
+--------------------------------------------------+-----------------------+
|                                                  | WAGES                 |
|                                                  | Miner  [-] 5.0 [+] 0/3|
|                                                  | ...                   |
|                       MAP                        | PRICES                |
|                                                  | Meal   [-] 10  [+]    |
|                                      [Traffic]   +-----------------------+
|                                      [Legend ]   | SELECTED / COLONY     |
|                                                  | status, cause, action |
+--------------------------------------------------+ (scrolls inside)      |
| BUILD  Habitation | Farm | Oxygen | Mine | Ent.  |                       |
+--------------------------------------------------+-----------------------+
| Latest: Farm completed                     [Reports: History, Treasury..] |
+--------------------------------------------------------------------------+
```

**Does it fit?** At 1280×800, allowing 48 pixels for the top bar, 32 for alerts, 56 for building and 32 for the bottom
row leaves 632 for the map. It would be 948 pixels wide instead of 960, because it mostly uses space that is empty now.
Six 36-pixel control rows with headings need about 270 pixels, leaving about 390 for details. The cost is felt on wide
windows: the map would be about 12% smaller at 1920×1080 and 14% smaller at 1366×768. I think that is worthwhile.

The alert row keeps its height when empty ("No current problems"), so nothing moves when a problem appears. Existing
colours, type and map style stay as they are.

## Implementation plan

Each stage leaves the game playable and can be approved separately. All changes stay in the interface and map-drawing
code (`src/ui`, `src/render`, `src/main.ts`, `src/style.css`, `index.html`).

| Stage | Work | Resolves | How to verify |
|---|---|---|---|
| 1. Structure and controls | New regions, step controls, fixed details region, reports drawer | M1, M2, M3, M10, N4 | Browser tests at four window sizes: controls stay visible with full history; exact wages can be entered |
| 2. Alerts and causes | Tested functions that turn game state into problems and causes; alert row; site statuses; colony activity summary | C1, C2, part of M6 | Replay the stalled opening: the alert must name missing miners and builders |
| 3. Meaningful information | Trends, time remaining, plain-language reasons, combined history | M6, M7, M8, N1, N5 | Tests on known states; repeated oxygen events appear as one entry |
| 4. Building and feedback | Preview facts, messages at the pointer, refund text, site appearance, selection help | M5, M9, M11 | Browser tests for partial ore and refusal; measure selection of moving colonists |
| 5. Guidance and access | Introduction, legend, building purposes, shortcuts, non-colour cues, reload warning | M4, M12, N2, N3 | Complete a first build with the keyboard; **watch one or two new people play** |

Structure comes first, although the Critical findings are in stage 2, because alerts need somewhere permanent to go. If
you want only one improvement, choose stage 2 with a simple alert row in the present layout.

**Main risk.** Explanations must match what the simulation really does. Reasons should be calculated from the same
functions colonists use to decide, not from a second set of rules. If those functions do not expose enough detail,
returning the parts of a score as well as its total would touch simulation files without changing behaviour. I would
confirm that with the existing determinism tests, and ask you first.

## Decisions for you

1. **Overall structure: approved 2026-12-28.**
2. **Minimum size: answered 2026-12-28.** The target is desktops and laptops; phones and other small screens need not be
   supported. I will use 1024×640 as the working minimum.
3. **Starting paused with an introduction: approved 2026-12-28.**

One matter is outside this audit: the standard opening stalls at default wages. Better explanation will make that
understandable, but whether a first colony should stall so readily is a balance question, and I have not changed it.
