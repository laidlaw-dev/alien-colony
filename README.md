# Alien Colony

A browser simulation of a colony whose people make their own economic choices.
See [SPEC.md](SPEC.md) for the concept and [PROGRESS.md](PROGRESS.md) for current state.

```
npm install
npm run dev        # play at the URL Vite prints; add ?seed=1 for a repeatable map
npm run verify     # typecheck, build, simulation tests, browser test (needs Google Chrome)
npm run headless -- 60 1 active   # balance probe: days, seed, passive|active
```

You place buildings and set wages; colonists decide everything else. Click a
colonist to see the options they weighed. Early on, watch savings: people with
plenty of credits stop working, so give them somewhere to spend. Roads appear by
themselves where people walk most; **Show traffic** reveals where that is.
