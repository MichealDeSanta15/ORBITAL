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
| Tests | 62 unit + 3 jsdom harnesses (105 runtime checks) |

### Known gaps — stated plainly

1. **Ray-marched nebula.** Attempted, reverted. The shell version is better
   looking and cheaper; the raymarch was unreproducible and cost 34 fps.
2. **Per-scene code splitting.** The bundle splits by module (three / data /
   hipparcos / app), not per scene. See "Deliberately not doing" below.
3. **Atlas hotspots cover four bodies.** Mars, Moon, Mercury, Venus. The other
   twenty-one have no surface annotations.
4. **AR is a camera overlay, not spatial.** It draws the sky over a video feed
   with device orientation. There is no hit-testing, no anchoring to surfaces.
5. **Push is blocked.** 45 commits sit on local `main`; no credentials on this
   machine.

---

## Next: high value, low risk

### 1. Ship what exists (blocking everything else)
**Effort: minutes.** Push the branch. Every improvement below is worth less than
a deployed site. Needs a PAT or a manual `git push`.

### 2. Fill in hotspots for the rest of the atlas
**Effort: half a day.** The projection, back-face culling and fade already work
(`AtlasScene.paintHotspots`); this is data entry. Add 2–3 features per body:
Valles Marineris, Maat Mons, Great Red Spot, Gusev, Jezero, Sputnik Planitia,
the Herschel crater on Mimas. Highest visible return per hour of work.

Risk: none — it is a coordinates table.

### 3. Accessibility and performance audit with real tooling
**Effort: one day.** Everything so far has been verified by a jsdom harness and
one Chromium build on integrated graphics. Still unverified:
- Lighthouse / axe pass on all three pages.
- Keyboard traversal of the atlas grid and orrery controls.
- Screen-reader reading order through the new motion sections.
- Contrast of the new instrument widgets and hotspot labels.

Risk: low. This is measurement, not design.

### 4. Actually test the browser suite in CI
**Effort: half a day.** `tests/browser/` exists and is rewritten for the v2 DOM,
but it has only ever been verified by inspection. Run it once against a real
Chromium and fix whatever it catches — it is the only test that exercises the
WebGL path end to end.

Risk: unknown failures. That is the point.

---

## Next: meaningful features

### 5. Per-body surface annotations as a first-class layer
Beyond hotspots: a "surface" mode where the globe becomes an explorable map —
click a feature, get its fact, its scale, and a comparison to something on
Earth. Olympus Mons is 21.9 km; Everest is 8.8. That comparison is the thing
people remember.

### 6. A real orrery timeline
The orrery scrubs dates today, but nothing shows *history*: when each mission
launched and where the planets were. Add a second scrubber for mission events
and let the two run together. This is the educational payoff the current orrery
stops short of.

### 7. Constellations in the sky view
The sky view has real star positions but no figures. Add ~20 constellation line
sets (public domain, small) so the view is navigable to someone who does not
know the sky.

### 8. Shareable deep links
`explore.html#mars` works. Nothing else does. Add URL state for: selected body,
orrery date, ladder rung, sky location. Then "share this view" becomes real
rather than a screenshot.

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