# ORBITAL — roadmap

A living plan. Everything below is ordered by *value per unit of risk*, not by
ambition. Each item says why it matters and what could go wrong.

Last updated: after the editorial/motion overhaul and the nebula revert.

---

## Where it stands

| Area | State |
|---|---|
| Story page (10 chapters) | Complete |
| Atlas, orrery, ladder, missions, finale | Complete |
| Free flight (WASD, minimap, warp, tour, export) | Complete |
| Ask ORBITAL (offline Q&A) | Complete |
| Sky view / AR (Hipparcos → alt/az, camera passthrough) | Complete |
| Glossary, launches, offline snapshots | Complete |
| Motion layer, editorial type, aurora, marquee, bento | Complete |
| Build (esbuild, PWA, critical CSS, `dist/`, JSON-LD) | Complete |
| Tests | 64 unit + 3 jsdom harnesses (110 runtime checks) |
| Hotspots | 40 annotations across **all 25 bodies** |
| Deep links | `#atlas/mars`, `#orrery/2030-06-01`, `#ladder/6` |
| Constellations | 12 figures in the sky view |
| Orrery timeline | 16 missions, 1957–2035, scrubmable |

### Known gaps — stated plainly

1. **Ray-marched nebula.** Attempted, reverted. The shell version is better
   looking and cheaper; the raymarch was unreproducible and cost 34 fps.
2. **Per-scene code splitting.** The bundle splits by module (three / data /
   hipparcos / app), not per scene. See "Deliberately not doing" below.
3. **AR is a camera overlay, not spatial.** It draws the sky over a video feed
   with device orientation. There is no hit-testing, no anchoring to surfaces.
4. **Push is blocked.** 49 commits sit on local `main`; no credentials on this
   machine.

---

## Next: high value, low risk

### 1. Ship what exists (blocking everything else)
**Effort: minutes.** Push the branch. Every improvement below is worth less than
a deployed site. Needs a PAT or a manual `git push`.

### 2. ~~Fill in hotspots for the rest of the atlas~~ — done
40 annotations across all 25 bodies, from Olympus Mons and Jezero to Loki
Patera, Kraken Mare, Verona Rupes, Sputnik Planitia and the flare zone on
Proxima. A test asserts every body has at least one named, described,
in-range annotation.

### 3. Accessibility and performance audit with real tooling
**Effort: one day.** Everything so far has been verified by a jsdom harness and
one Chromium build on integrated graphics. Still unverified:
- Lighthouse / axe pass on all three pages.
- Keyboard traversal of the atlas grid and orrery controls.
- Screen-reader reading order through the new motion sections.
- Contrast of the new instrument widgets and hotspot labels.

Risk: low. This is measurement, not design.

### 4. Actually test the browser suite in CI — attempted, still blocked
**Status: partially investigated.** The suite has been run against a real
Chromium and the page works there (10 rail buttons, 60 fps), but
`@playwright/test` itself stalls before emitting a single line on this machine,
even with `launchOptions.executablePath` pointed at a working browser. Direct
`playwright-core` scripting against the same binary works fine, so the problem
is the runner, not the app. Needs a machine with the managed browser download.

One real bug came out of the attempt anyway: `await stage.warmUp()` had no
timeout. Under SwiftShader the first composite took long enough that the boot
overlay never lifted — 10.9 s to dismiss, and unbounded on a slower device. It
is now raced against a 4 s ceiling, so the reveal can never depend on a
software renderer finishing a full post-processing compile.

---

## Next: meaningful features

### 5. Make the hotspots interactive
~~Annotations exist for every body.~~ The next step is making them *do*
something: click a hotspot for its fact and a size comparison against
something on Earth. Olympus Mons is 21.9 km; Everest is 8.8. That comparison is
the thing people remember, and right now the note is only a `title` attribute.

### 6. ~~A real orrery timeline~~ — done
16 missions as bars spanning their operational windows on a 1957–2035 axis,
with a cursor tracking the orrery date, a caption naming what was flying, and
click-to-scrub. The obvious next layer is *where* each mission was — plotting
its target on the same axis as the planet.

### 7. ~~Constellations in the sky view~~ — done
12 figures, re-projected for the observer, so the sky is navigable to someone
who does not know it.

### 8. ~~Shareable deep links~~ — done
`#atlas/mars`, `#orrery/2030-06-01`, `#ladder/6`. Restores on load and rewrites
on interaction. Remaining: sky-view location and free-flight target.

---

## Technical debt

- **`src/engine/scenes.mjs` is ~1,300 lines** holding ten scene classes. It is
  the single hardest file to navigate. Splitting it per scene is the obvious
  refactor — see below for why it has not been done.
- **`Stage` is a god object**: renderer, textures, shaders, post chain, quality
  governor and frame loop. The governor and texture library could each leave.
- **No TypeScript.** Fine for this size, but the data shapes (`bodies`,
  `cosmicLadder`, `quiz`) are load-bearing and only enforced by tests.
- **Service worker versioning is date-based.** A same-day build can serve stale
  assets to returning visitors. Version on the asset hash instead.

---

## Deliberately not doing (and why)

**Per-scene code splitting.** Measured: `scenes.mjs` is ~40 KB of a 930 KB
bundle. Splitting it per scene would move ~30 KB off the critical path — about
3% — while requiring ten files, a shared-helper module and a lazy registry.
Three.js is ~500 KB and every route needs it. The trade is bad. If the goal
becomes a fast first paint, the win is in texture sizes and Three's feature set,
not in splitting scenes.

**A real language model for the guide.** The current guide is deterministic and
auditable: every answer traces to a number in the bundle. Swapping in an API
model would make answers fluent and unverifiable on a page whose entire premise
is that nothing is invented. If an LLM is wanted, it should be a *second* mode,
clearly labelled, with the deterministic engine kept as the default.

**WebXR.** The camera-overlay AR works in a plain phone browser today. WebXR
would be better on the handful of devices that support it and would remove the
feature everywhere else.

---

## Ideas worth keeping on the shelf

- A "scale of a human" prelude: start the ladder at 1.7 m so the journey begins
  with the viewer.
- Sonification: map each body's orbital period to an audio tone, so the orrery
  can be heard as well as seen.
- A mission planner: pick a destination, a departure date, and show the real
  Hohmann transfer window from the orbital elements.
- Offline-first "field pack": a printable one-page summary of the selected body.

---

## Definition of done for 1.0

- [ ] Deployed at a public URL
- [ ] Browser suite green in CI
- [ ] Lighthouse ≥ 90 performance / 100 accessibility on the story page
- [ ] No console errors on any page at 390 px, 768 px, 1440 px
- [ ] README screenshots, captured from the real build
- [ ] Every body has at least one surface annotation