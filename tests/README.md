# Behavior / characterization tests

These tests **pin the current behavior** of the shipping product,
`../PrimeGutterEstimator/PrimeGutterEstimator/gutter-estimator.html`, so a refactor can prove it
changed no numbers. They drive the *real* HTML file in a headless Chromium at iPad dimensions
(810×1080, retina, touch) and assert on its internal functions (`compute`, `parseDS`, options,
undo/redo, persistence, print) via `page.evaluate`. **Nothing in the app is modified.**

This is the safety net for the refactor described in `../docs/REVIEW_AND_REFACTOR_PLAN.md`.

## Run

```bash
cd tests
npm install          # installs playwright-core; uses the Chromium already cached under ~/.cache/ms-playwright
npm test             # runs every *.test.mjs serially (one browser context at a time)
```

If Chromium is not cached, either run `npx playwright install chromium` once, or point the harness
at any Chrome/Chromium binary:

```bash
PW_CHROMIUM=/path/to/chrome npm test
```

Individual suites: `npm run test:engine | test:interaction | test:options | test:persistence`.

## Files

| File | Pins |
| --- | --- |
| `engine.test.mjs` | `compute()` math: corners/miters/end-caps, downspout parse + 10ft rounding, demo/screen/custom footage, itemized/flat/card/deposit, style switching, NaN robustness |
| `interaction.test.mjs` | mouse-driven drawing, segment-length resize, keyboard shortcuts, rail tabs, settings modal, zoom |
| `options-history.test.mjs` | multi-option isolation + deep-copy, undo/redo, and 2 pinned known bugs |
| `persistence.test.mjs` | serialize/applyLoaded round-trip, localStorage, malformed load, quota data-loss (pinned), PDF export escaping |
| `harness.mjs` | shared launch/reset/draw helpers |

## Known bugs pinned as current behavior

Some assertions encode **bugs** on purpose (grep `KNOWN BUG`). They document today's behavior so the
net is honest; when the refactor fixes a bug, update that one assertion deliberately:

- **Undo granularity** — one draw creates two undo steps (auto-opened keypad commits empty).
- **State aliasing** — `undo()` desyncs the option-tab total from the live worksheet.
- **Silent data loss** — near-quota autosave swallows `QuotaExceededError`; the edit is dropped with no warning.
- **`parseDS` outlets:1** — a blank downspout still reports one outlet (likely intentional; confirm).
