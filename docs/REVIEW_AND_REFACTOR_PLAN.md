# Prime Gutter Estimator — Review, Test Net & Refactor Plan

_Living document. Captures the findings from the review, the behavior net that pins current
behavior, and the phased refactor. Update it as phases land._

- **Product under review:** `PrimeGutterEstimator/PrimeGutterEstimator/gutter-estimator.html` — a
  ~4,133-line single-file offline web app that IS the product. The iOS app
  (`ContentView.swift`, `WebView.swift`, `PrimeGutterEstimatorApp.swift`) is a thin `WKWebView`
  wrapper that loads that file. A separate React gallery under `concepts/` is throwaway UX
  exploration with a **second, diverging** copy of the pricing engine.
- **Behavior net:** `tests/` (see [§3](#3-the-behavior-net)).
- **Status legend:** 🟢 reproduced live in a browser · 🔎 confirmed by reading code/grep · 📄 static
  review, adversarially verified · ⚠️ plausible, device/timing dependent.

---

## 1. How this was verified

There is no Xcode on the review machine, so the iOS Simulator could not be booted. That matters
little for behavior: the entire runtime is the HTML file. It was driven **live in headless Chromium
at iPad dimensions** (810×1080, retina, touch emulation) via `playwright-core`, exercising real
pointer gestures and reading internal state, plus a close read of the code and an
adversarially-verified multi-agent static review. Native-Swift findings are static + `grep`-verified
(not simulator-run) — the one gap from not having Xcode.

---

## 2. Findings (ranked)

### What already works — behavior to PRESERVE through the refactor
The estimating engine is **mathematically correct** across every case tested 🟢: open/closed/straight
runs, miter classification (strip/box/bay by deviation), junction-aware end caps (0 on closed loops),
downspout parse + 10ft rounding + outlets/elbows/offsets, demo/screen/custom footage rounding,
itemized/flat/card-fee/deposit math, resize-on-edit geometry. Also solid: Print/PDF **escapes all
customer fields** (no XSS) 🟢, duplicate-option is a real **deep copy** 🟢, save/load **round-trips
losslessly** 🟢, and empty/malformed/NaN inputs are handled without crashing 🟢. The `tests/` net locks
all of this in.

### 🔴 Critical
| # | Finding | Where | Ev. |
|---|---------|-------|-----|
| C1 | **Camera capture crashes the app** — photo `<input accept="image/*">` with no `NSCameraUsageDescription`; iOS hard-kills on "Take Photo". Library/Choose-File still work. | `gutter-estimator.html:289`; `project.pbxproj` (no privacy strings) | 🔎📄 |

### 🟠 High
| # | Finding | Where | Ev. |
|---|---------|-------|-----|
| H1 | **Deployment target iOS 26.5** — contradicts README "iOS 14+"; won't install on the existing iPad fleet. | `project.pbxproj:181,238` | 🔎📄 |
| H2 | **Silent data loss** — `saveLocal()` swallows `QuotaExceededError`; `serialize()` inlines base64 photos + pretty-prints. Reproduced: near-quota edit+photo not saved, no warning, reopen shows stale state. | `:3856`, `:3785` | 🟢📄 |
| H3 | **Two diverging pricing engines; the shipping one is untested** — `compute()` vs `concepts/src/lib/estimating.js`; only the concept engine has tests. | `:875` vs `estimating.js:76` | 🔎📄 |
| H4 | **Concept engine never charges downspout pipe footage** — `downspoutFeet` shown but priced at $0; two jobs differing only in pipe length quote the same total. | `estimating.js:141` | 📄 |

### 🟡 Medium
| # | Finding | Where | Ev. |
|---|---------|-------|-----|
| M1 | **Undo desyncs option-tab total from live worksheet** — `restore()` reassigns `P.objects` without re-pointing `OPTIONS[activeOpt]`; tab shows stale $ until next save/switch. Heals on save (no persisted corruption). | `:2007` | 🟢📄 |
| M2 | **First Undo doesn't remove a freshly drawn run** — auto-opened keypad's `commitEditor()` records history with no change → 2 undo steps per draw. | `:2756` | 🟢 |
| M3 | **PDF export photo race** — hardcoded `asyncAfter(.now()+0.35)` before print; photos can render blank. | `WebView.swift:108` | ⚠️🔎📄 |
| M4 | **No load-failure handling** — empty `else`, no `didFail`; missing resource → silent blank screen. | `WebView.swift:35` | 🔎📄 |
| M5 | **`keyWindow`/top-VC presentation** breaks under Stage Manager / multi-window (share/print sheet on wrong window or no-op). | `WebView.swift:51` | 📄 |
| M6 | **No scene-lifecycle flush** — 1.2s autosave debounce, no `scenePhase`/background hook; background within ~1s loses the last edit (compounds H2). | `App.swift`, `:4102` | 🔎📄 |
| M7 | **Unknown `o.t` silently prices to $0** — `compute()` if/else chain has no final else; renamed/legacy types drop out of the total. | `:889` | 🔎📄 |
| M8 | **Perf: full canvas redraw per `pointermove`, no rAF**; `refreshAll` rebuilds panes via `innerHTML` (21 sites) and runs `compute()` for every option tab on every edit. | `:1115`, `:3189` | 📄 |
| M9 | **Committed `xcuserstate`** leaks a username + churns; `.gitignore` lacks Swift/Xcode rules. | `.gitignore`, `…/timdoonan.xcuserdatad/…` | 🔎📄 |
| M10 | **No `Assets.xcassets`** → blank app icon + build warning. | `project.pbxproj:251` | 🔎📄 |

### 🟢 Low
- `parseDS` always returns `outlets:1`, even for a blank downspout 🟢 (likely intentional; confirm).
- 4-digit dollar amounts clip at the worksheet AMOUNT column in iPad portrait 🟢.
- Job-info fields commit on **blur**; tapping Save without blurring can drop the last field 🟢.
- Native side doesn't validate web-message payloads (unsanitized filename; sandbox-confined) 📄.
- Print WebView can leak on load failure; script handlers never removed 📄.
- Near-zero accessibility (no alt/roles, pointer-only) 📄.
- ~400KB base64 asset inlined in source (`:463`) 🔎; pervasive magic numbers 📄.
- **Concepts bugs** 📄: "double-click to finish" injects a duplicate vertex → phantom bay miter;
  `classifyMiter` has no straight-angle cutoff + inverted 75/105 boundary; `parseDrop` mis-parses
  the product's own notation.

### Project / repo hygiene 📄🔎
No `main` branch (only `gutter-concepts`; `git rev-parse main` fails) · no CI, lint, or format config
· no root README/LICENSE · two products + marketing PDFs in one tree with no workspace boundary ·
duplicated diverging domain logic (H3) · large binary PDFs committed.

---

## 3. The behavior net

`tests/` drives the **real, unmodified** `gutter-estimator.html` in a headless iPad-sized browser and
asserts on its internals. It is the safety net for the refactor: after each refactor step, `npm test`
must stay green (except assertions deliberately updated when a bug is fixed).

```
cd tests && npm install && npm test
```

| Suite | Pins |
| --- | --- |
| `engine.test.mjs` | `compute()` math, `parseDS`, geometry, rounding, pricing modes, NaN robustness |
| `interaction.test.mjs` | mouse drawing, resize-on-edit, keyboard shortcuts, rail tabs, settings, zoom |
| `options-history.test.mjs` | option isolation + deep copy, undo/redo, **M1 + M2 pinned** |
| `persistence.test.mjs` | serialize/applyLoaded round-trip, localStorage, malformed load, **H2 pinned**, PDF escaping |

**Known bugs are pinned as current behavior** (grep `KNOWN BUG`): M1, M2, H2, and `parseDS` outlets.
When the refactor fixes one, update that single assertion on purpose — that is the point of the net.

---

## 4. Refactor plan (phased; each phase stays green)

Guiding principle: **characterization tests first (done), then small reversible steps.** The biggest
structural win is collapsing the two diverging engines (H3) into one tested module that both the app
and the concepts import.

### Phase 0 — Safety & hygiene (no behavior change)
- [ ] Add a proper Swift/Xcode `.gitignore`; `git rm --cached` the `xcuserdata` files (M9).
- [ ] Create a real `main` branch; document branch model in a root README.
- [ ] Add CI that runs `tests/` (behavior net) + `concepts/` unit tests on push/PR.

### Phase 1 — Ship-blockers in the native shell (small, high value)
> ⚠️ **Verify these with an Xcode build/run** — they were written without a compiler on the review
> machine. Expected to be correct, but confirm the target builds and the camera/print/error paths work.
- [x] Lower `IPHONEOS_DEPLOYMENT_TARGET` 26.5 → 15.0 in both configs (H1) — `project.pbxproj:181,240`.
- [x] Add `NSCameraUsageDescription` + `NSPhotoLibraryUsageDescription` via `INFOPLIST_KEY_*` (C1) — `project.pbxproj:182-183,241-242`.
- [x] Add `Assets.xcassets` with `AppIcon` (placeholder 1024 PNG — **replace with the real brand icon**) + `AccentColor` (M10).
- [x] Add `didFail`/`didFailProvisionalNavigation` + visible error page (M4) — `WebView.swift`.
- [x] Flush the JS autosave on `willResignActive`/`didEnterBackground` via `evaluateJavaScript` (M6) — `WebView.swift`.
- [x] Replace the fixed 0.35s print delay with an image-decode readiness poll (M3, native-only fix) — `WebView.swift`.
- [ ] **Remaining:** replace `keyWindow`/top-VC presentation with the representable's own VC / SwiftUI
      sheets for Stage-Manager correctness (M5) — deferred (needs a build to verify multi-window).
- [ ] **Remaining:** keyboard-avoidance for bottom inputs on iPad (low).

### Phase 2 — Extract the domain engine into ONE tested module
- [ ] Pull the pure logic out of `gutter-estimator.html` into `engine/` ES modules with **no DOM
      dependencies**: geometry (`dist`, `angleAtDeg`, `runCorners`, `freeEnds`), `parseDS`, rounding
      (`dsRound`, `roundStrokeFeet`, `autoFeet`), pricing catalogs, and `compute()`.
- [ ] Add fast `node --test` unit tests against the module (mirror `tests/engine.test.mjs` assertions,
      now runnable without a browser).
- [ ] Point the HTML app at the module (see [§5 open decision A](#5-open-decisions-need-your-call) for
      the WKWebView loading strategy). Behavior net must stay green — same numbers.
- [ ] Retire `concepts/src/lib/estimating.js`; have the concepts import the shared engine. Fixes H3;
      also closes the concept-only bugs (downspout pricing H4, phantom bay miter, classifyMiter).

### Phase 3 — State, persistence & render
- [ ] Replace the "live `P` is an alias into `OPTIONS[activeOpt]`" trick with an explicit store; the
      active option is always derived, never aliased. Fixes M1. Update the M1 pin.
- [ ] Make `commitEditor()` record history only when a value actually changed. Fixes M2. Update the M2 pin.
- [ ] Persistence: surface `QuotaExceededError` to the user, stop pretty-printing the save blob, store
      photos out-of-band (or cap/compress), and add a file backup, not just localStorage. Fixes H2.
- [ ] Add a final `else` in `compute()`/serialization that flags unknown object types (M7).
- [ ] Coalesce `draw()` via `requestAnimationFrame`; make `refreshAll` update panes incrementally
      instead of full `innerHTML` rebuilds + O(options) recompute per edit (M8).
- [ ] Externalize the ~400KB base64 asset; lazy-load it only for PDF export.

### Phase 4 — Structure & quality gates
- [ ] Split into `packages/` (shared `engine` · `web-app` · `ios-shell`) or separate repos; add a
      build step (bundler) for the web app so it is authored as modules but shipped as one asset.
- [ ] Add types (JSDoc + `checkJs`, or TypeScript) around the engine's object model.
- [ ] Add ESLint/Prettier + SwiftLint; wire into CI. Root README + LICENSE.
- [ ] Accessibility pass on the web UI (labels/roles) and PDF `alt` text.

---

## 5. Open decisions (need your call)

**A. WKWebView module loading.** The app is loaded via `loadFileURL(..., allowingReadAccessTo: dir)`.
Two ways to modularize without breaking that:
  1. **Build step / bundler** (Vite/esbuild): author as ES modules, ship one bundled
     `gutter-estimator.html` (or html + one JS) into the app bundle. Cleanest long-term; adds a build.
  2. **Single-file, in-file modularization**: keep one file but restructure into IIFE namespaces /
     clear sections, no `import`. Zero tooling; less isolation, no reuse with `concepts/`.
  → Recommendation: **(1)** so the engine can be shared with `concepts/` and unit-tested natively.

**B. First target after the net.** Phase 1 (native ship-blockers: camera, deploy target — quick,
high-impact) vs Phase 2 (engine extraction — bigger, unlocks everything else).
  → Recommendation: **Phase 1 first** (a few small, independently shippable fixes), then Phase 2.

**C. Concepts gallery.** Keep it (converted to import the shared engine) or archive it now that
direction is chosen? Affects whether H4/concept bugs are worth fixing.

---

## 6. Change log
- **2026-06-30** — Review complete; `tests/` behavior net added and green (**31/31**, incl. 4 pinned
  known bugs). No app code changed.
- **2026-07-01** — Decisions made (§5): (A) bundler, (B) native ship-blockers first, (C) keep concepts &
  converge. **Phase 1 started**: deploy target → 15.0, camera/photo usage strings, `Assets.xcassets`
  (placeholder icon), navigation-error page, background autosave flush, and image-readiness print poll.
  ⚠️ Native changes are **unbuilt** (no Xcode on the review box) — verify with an Xcode build. Behavior
  net still green (Phase 1 touched only native/Swift/pbxproj, not the HTML). Not committed.
