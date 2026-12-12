/**
 * ORBITAL — application controller.
 *
 * Boots the 3D stage, wires every chapter to its scene, and owns all DOM
 * interaction: the atlas inspector, orrery controls, scale ladder, mission
 * cards, quiz, command palette, article reader and the persistent HUD.
 */
import {
  bodies, bodyList, byGroup, groups, chapters, cosmicLadder, articles, quiz,
  clamp, scrollProgress, weightOn, lightTime, orbitalPosition, nextPerihelion, accentFrom,
} from './data.mjs';
import { Stage } from './engine/stage.mjs';
import { SceneDirector } from './engine/scenes.mjs';
import { loadAPOD, loadNEO, loadISS, startISSPolling, voyagerTelemetry } from './services/live.mjs';
import { registerServiceWorker } from './services/pwa.mjs';
import { createGuide, answer as guideAnswer } from './services/guide.mjs';
import { SkyView } from './services/sky.mjs';
import { moonPhase, moonPhaseSvg } from './services/moon.mjs';
import {
  initMotion, initMagneticCursor, splitForMotion,
  initCounters, initTilt, initSceneVeil, fillMarquee,
} from './services/motion.mjs';
import { factWidgets } from './services/instruments.mjs';
import { glossary, launches, nextLaunch, untilLaunch, offlineSnapshots, missionTimeline, missionsOn } from './data/space.mjs';
import { ladderVisual } from './services/ladder-art.mjs';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

/** Lighten a hex colour toward white by t (0–1), for soft-accent variants. */
function tint(hex, t) {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  return '#' + [0, 2, 4].map((i) => {
    const v = parseInt(full.slice(i, i + 2), 16);
    return Math.round(v + (255 - v) * t).toString(16).padStart(2, '0');
  }).join('');
}

const state = {
  scene: 'origin',
  body: 'earth',
  motion: !matchMedia('(prefers-reduced-motion: reduce)').matches,
  audio: false,
  compare: false,
  mass: 70,
};

/* ══════════════════════════════════════════════════════════════════════════════
   Boot
   ══════════════════════════════════════════════════════════════════════════════ */

const boot = $('#boot');
const bootLog = $('#boot-log');
const bootProgress = $('#boot-progress');
const bootStatus = $('#boot-status');

const logStep = (html) => {
  const line = document.createElement('span');
  line.innerHTML = html;
  bootLog.appendChild(line);
  if (bootLog.children.length > 5) bootLog.firstElementChild.remove();
};
const setProgress = (value, label) => {
  bootProgress.style.transform = `scaleX(${clamp(value)})`;
  if (label) bootStatus.textContent = label;
};

/** Swap the boot overlay for the site once the first scene has painted. */
function finishBoot() {
  document.body.classList.add('webgl-ready', 'booted');
  document.documentElement.classList.add('js');
  boot.classList.add('done');
  setTimeout(() => boot.remove(), 1000);
}

/* ══════════════════════════════════════════════════════════════════════════════
   Stage
   ══════════════════════════════════════════════════════════════════════════════ */

let stage;
let director;
let liveData = {};

async function init() {
  document.documentElement.classList.add('js');
  logStep('▸ establishing link <b>OK</b>');
  setProgress(0.12, 'Waking the renderer…');

  const canvas = $('#stage');
  try {
    stage = new Stage(canvas, { onFailure: handleGfxFailure });
    stage.pointer = { x: 0, y: 0 };
    director = new SceneDirector(stage);
    director.onScene = (name, scene) => {
      if (name === 'orrery') attachOrreryReadout(scene);
    };
  } catch (error) {
    console.warn('ORBITAL: WebGL unavailable', error);
    handleGfxFailure();
    return;
  }

  // Wire the interface before anything can block. The page must be usable even
  // if a texture or the star catalogue never arrives — it is a reading
  // experience first and a 3D scene second.
  wireAll();

  // Warm the textures the first scene needs so the boot fade reveals a real
  // planet rather than a grey ball.
  logStep('▸ loading planetary imagery <b>OK</b>');
  setProgress(0.3, 'Loading real surface maps…');
  const critical = ['earth_day.jpg', 'earth_clouds.jpg', 'earth_night.jpg', 'sun.jpg'];
  critical.forEach((file) => stage.textures.get(file));

  logStep('▸ compiling shaders <b>OK</b>');
  setProgress(0.5, 'Compiling atmosphere shaders…');

  // Apply the chosen detail level *before* the scene exists, so the first
  // frames are rendered at the right resolution rather than at the 1.75 default.
  stage.setQuality($('#quality').value);
  stage.setMotion(state.motion);

  // Scene construction and texture loading run together, but neither is allowed
  // to hold the reveal hostage for more than a few seconds.
  const timeout = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  await Promise.race([
    Promise.all([director.go('origin'), stage.textures.idle()]),
    timeout(9000),
  ]);

  logStep('▸ star catalogue · 5,044 stars <b>OK</b>');
  setProgress(0.85, 'Aligning Hipparcos catalogue…');

  // Drive the active scene from the render loop. Without this the orrery clock
  // never advances and nothing on the story page moves.
  stage.onFrame((time, delta) => director?.update(time, delta));

  // Compile every shader and draw one frame behind the boot overlay. Without
  // this the first visible frame pays for all the shader compilation at once.
  //
  // Bounded: on a software renderer (SwiftShader, remote desktops, weak GPUs)
  // the first composite can take tens of seconds, and an unbounded await here
  // leaves the boot overlay up forever. The reveal must never depend on it.
  setProgress(0.9, 'Preparing the instrument…');
  await Promise.race([
    stage.warmUp(),
    new Promise((resolve) => setTimeout(resolve, 4000)),
  ]);

  stage.start();
  stage.startAdaptive();

  setProgress(0.95, 'Ready.');
  logStep('▸ instrument ready <b>READY</b>');

  // warmUp() has already drawn a full frame, so the canvas is painted before
  // we reveal; one rAF is enough to land the first composited frame. This used
  // to be two rAFs plus a 320 ms timer — a third of a second of dead time on
  // the splash screen for no benefit.
  requestAnimationFrame(() => setTimeout(finishBoot, 80));

  hydrateLive();
}

function handleGfxFailure() {
  document.body.classList.remove('webgl-ready');
  document.body.classList.add('no-webgl');
  $('#render-status').textContent = '3D rendering is unavailable on this device — every chapter still reads as text.';
  finishBoot();
}

/* ══════════════════════════════════════════════════════════════════════════════
   Scroll orchestration
   ══════════════════════════════════════════════════════════════════════════════ */

const sections = () => $$('.chapter');
let ticking = false;
let lastChapter = -1;

/**
 * Drive the scroll-driven deep dives.
 *
 * Each `[data-deep]` section is several viewports tall with a sticky visual.
 * Progress 0 is the moment its top reaches the viewport, 1 is the moment its
 * bottom does; that value goes straight into the active scene's camera and
 * advances the copy beats.
 */
const deepActive = new WeakMap();

function updateDeepDives() {
  for (const section of $$('[data-deep]')) {
    const rect = section.getBoundingClientRect();
    const total = Math.max(1, rect.height - innerHeight);
    const p = Math.min(1, Math.max(0, -rect.top / total));

    const track = section.querySelector('.deep-track');
    const beats = track ? $$('.beat', track) : [];
    const count = beats.length || 1;
    // Beats are spaced evenly and advance at 55% of their slot so there is a
    // brief hold after each arrives.
    const index = Math.min(count - 1, Math.floor(p * count * 0.98));
    if (deepActive.get(section) !== index) {
      beats.forEach((beat, i) => {
        beat.classList.toggle('active', i === index);
        beat.classList.toggle('past', i < index);
      });
      deepActive.set(section, index);
    }

    const rail = section.querySelector('.deep-rail-fill');
    if (rail) rail.style.transform = `scaleY(${p.toFixed(4)})`;
    const hint = section.querySelector('.deep-hint');
    if (hint) hint.classList.toggle('hidden', p > 0.04);

    // Only the chapter in view should drive its scene.
    const sceneName = section.dataset.scene;
    if (sceneName === state.scene) {
      director?.scenes?.[sceneName]?.setProgress?.(p);
    }
  }
}

/** Switch the site to a chapter. Shared by scrolling and keyboard navigation. */
function applyChapter(index) {
  if (index === lastChapter) return;
  lastChapter = index;
  const chapter = chapters[index];
  if (!chapter) return;
  $('#hud-chapter').textContent = `${chapter.n} / ${chapter.label.toUpperCase()}`;
  updateRail(index);
  updateNav(index);
  state.scene = chapter.scene;
  director?.go(chapter.scene);
  document.documentElement.dataset.scene = chapter.scene;
  writeHash();
}

function onScroll() {
  if (ticking) return;
  ticking = true;
  requestAnimationFrame(() => {
    ticking = false;
    const list = sections();
    let index = 0;
    const marker = innerHeight * 0.45;
    for (let i = 0; i < list.length; i++) {
      if (list[i].getBoundingClientRect().top <= marker) index = i;
    }
    applyChapter(index);
    updateDeepDives();
    const progress = scrollProgress(scrollY, document.documentElement.scrollHeight, innerHeight);
    $('#hud-progress').style.transform = `scaleX(${progress})`;
    $('.hud-track').setAttribute('aria-valuenow', String(Math.round(progress * 100)));
    $('.topbar').classList.toggle('scrolled', scrollY > 40);
  });
}

function updateRail(index) {
  $$('#rail-list button').forEach((button, i) => {
    button.setAttribute('aria-current', String(i === index));
  });
}

function updateNav(index) {
  const scene = chapters[index]?.scene;
  $$('.topnav a').forEach((link) => {
    const target = link.dataset.nav;
    link.setAttribute('aria-current', String(target === scene));
  });
}

function buildRail() {
  const list = $('#rail-list');
  list.innerHTML = chapters.map((chapter, i) => `
    <li><button type="button" data-index="${i}" aria-label="${chapter.label}">
      <span class="label">${chapter.label}</span><span class="tick"></span>
    </button></li>`).join('');
  list.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-index]');
    if (!button) return;
    const section = sections()[Number(button.dataset.index)];
    section?.scrollIntoView({ behavior: state.motion ? 'smooth' : 'auto', block: 'start' });
  });
}

/* ══════════════════════════════════════════════════════════════════════════════
   Atlas
   ══════════════════════════════════════════════════════════════════════════════ */

function buildAtlasIndex() {
  const host = $('#atlas-groups');
  host.innerHTML = groups.map((group) => {
    const items = byGroup(group.id);
    if (!items.length) return '';
    return `
      <div class="index-group">
        <p>${group.label}<small>${items.length}</small></p>
        ${items.map((body) => `
          <button type="button" data-body="${body.id}" aria-pressed="${body.id === state.body}">
            <span class="swatch" style="background:linear-gradient(140deg, ${body.palette[0]}, ${body.palette[2]})"></span>
            ${body.name}
          </button>`).join('')}
      </div>`;
  }).join('');

  host.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-body]');
    if (!button) return;
    selectBody(button.dataset.body);
  });
}

/**
 * Draw the instrument widgets under the inspector's stat cards: day dial, year
 * ring, temperature gauge and atmosphere bars. Everything is derived from the
 * body's own numbers.
 */
function renderInstruments(body) {
  const host = $('#body-instruments');
  if (!host) return;
  const widgets = factWidgets(body);

  host.innerHTML = widgets.map((widget) => {
    const visual = widget.svg ?? widget.html ?? '';
    const isNarrative = widget.kind === 'atmosphere-low';
    return `
      <figure class="instrument instrument-${widget.kind}">
        <figcaption>
          <p class="instrument-title">${widget.title}</p>
          ${isNarrative ? '' : `<p class="instrument-value">${widget.value}</p>`}
        </figcaption>
        <div class="instrument-visual">${visual}</div>
        ${isNarrative ? `<p class="instrument-note">${widget.value}</p>` : ''}
      </figure>`;
  }).join('');
}

function selectBody(id, { scrollTo = false } = {}) {
  const body = bodies[id];
  if (!body) return;
  state.body = id;
  $$('#atlas-groups button[data-body]').forEach((button) => {
    const active = button.dataset.body === id;
    button.setAttribute('aria-pressed', String(active));
    if (active && scrollTo) button.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  });

  $('#body-type').textContent = body.type;
  $('#body-name').textContent = body.name;
  $('#body-tagline').textContent = body.tagline;
  $('#body-blurb').textContent = body.blurb;

  // One short announcement per selection, rather than a live region over the
  // whole panel (which would narrate every slider movement).
  $('#inspector-announce').textContent = `${body.name}. ${body.type.split('·')[0].trim()}. ${body.tagline}`;

  const stats = [
    ['Diameter', body.diameter],
    ['Mass', body.massLabel],
    ['Gravity', body.gravityLabel],
    ['Mean temp', body.tempLabel],
  ];
  $('#body-stats').innerHTML = stats.map(([term, value]) => `
    <div class="stat"><dt>${term}</dt><dd>${value}</dd></div>`).join('');

  // Atmosphere, day length and orbital period moved into the instrument
  // widgets above, so this grid keeps only what has no visual form.
  const data = [
    ['Known moons', String(body.moonCount)],
    ...(body.a ? [['Semi-major axis', `${body.a.toFixed(3)} AU`]] : []),
    ...(body.tilt ? [['Axial tilt', `${body.tilt.toFixed(2)}°`]] : []),
    ...(body.parent ? [['Orbits', bodies[body.parent].name]] : []),
  ];
  $('#body-data').innerHTML = data.map(([term, value]) => `
    <div><dt>${term}</dt><dd>${value}</dd></div>`).join('');

  renderInstruments(body);

  $('#body-extra').innerHTML = `
    <div class="compare-wrap">
      ${body.facts.map(([term, value]) => `
        <div class="compare-row"><span>${term}</span><b class="fact-val">${value}</b></div>`).join('')}
    </div>`;

  // Tint the atlas to the selected body — but only the atlas. These used to be
  // set on documentElement, so booting with Earth selected repainted the hero
  // title in Earth's dark green (#2b6f4e) and the CTA in its navy. Scoping the
  // variables to #atlas keeps the brand amber everywhere else.
  const atlas = $('#atlas');
  if (atlas) {
    const accent = accentFrom(body.palette);
    atlas.style.setProperty('--solar', accent);
    atlas.style.setProperty('--solar-soft', tint(accent, 0.35));
    atlas.style.setProperty('--plasma', body.palette[2]);
  }

  updateWeight();
  updateNearby(id);
  // Selecting a body means the atlas is the thing on screen, whatever the
  // scene director last activated (it only advances on scroll).
  writeHash('atlas');
  director?.focus(id);
  $('#weight-body').textContent = body.name;
}

function updateWeight() {
  const value = weightOn(state.body, state.mass);
  $('#weight-value').textContent = value.toFixed(1);
}

/**
 * The "nearest pass" note.
 *
 * This used to be a four-entry lookup that fell back to a generic sentence for
 * the other twenty-one bodies. Every value here is now derived from the same
 * orbital elements the orrery uses, so it is right for all of them.
 */
function updateNearby(id) {
  const body = bodies[id];
  const host = $('#atlas-nearby');
  const AU_KM = 149597870.7;

  if (body.parent) {
    // A moon: its orbit radius around the parent is `a`, in AU.
    const parent = bodies[body.parent];
    const km = body.a * AU_KM;
    host.innerHTML = `Orbits <b>${parent.name}</b> at ${Math.round(km).toLocaleString('en-GB')} km`
      + ` — ${lightTime(km)} for light.`;
    return;
  }

  if (body.group === 'exotic') {
    const distance = body.facts?.find(([term]) => term === 'Distance')?.[1];
    host.innerHTML = `A star beyond the Solar System — <b>${body.type.split('·').pop().trim()}</b>`
      + `${distance ? `, ${distance}` : ''}.`;
    return;
  }

  if (!body.a) {
    host.innerHTML = 'The anchor of the system — everything else orbits it.';
    return;
  }

  // Earth is the vantage point for every other measurement here, so comparing
  // it with itself would read "0.000 AU from Earth". Report its orbit instead.
  if (id === 'earth') {
    const position = orbitalPosition(body, new Date());
    const perihelion = nextPerihelion(body, new Date());
    host.innerHTML = `Orbits the Sun at <b>${position.r.toFixed(4)} AU</b> right now`
      + ` (${lightTime(position.r * AU_KM)} for light to reach us).`
      + `${perihelion ? ` Perihelion ${perihelion.toLocaleDateString('en-GB', { month: 'short', day: 'numeric' })}.` : ''}`;
    return;
  }

  // A planet or dwarf: report its true current distance from Earth, computed
  // from both orbits rather than a memory of the last close approach.
  const position = orbitalPosition(body, new Date());
  const earthPosition = orbitalPosition(bodies.earth, new Date());
  const separation = Math.hypot(
    position.x - earthPosition.x, position.y - earthPosition.y, position.z - earthPosition.z,
  );
  const km = separation * AU_KM;
  const perihelion = nextPerihelion(body, new Date());
  host.innerHTML = `Now <b>${separation.toFixed(3)} AU</b> from Earth (${Math.round(km / 1e6).toLocaleString('en-GB')} million km`
    + `, ${lightTime(km)} for light).`
    + `${perihelion ? ` Perihelion ${perihelion.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })}.` : ''}`;
}

/* ══════════════════════════════════════════════════════════════════════════════
   Orrery
   ══════════════════════════════════════════════════════════════════════════════ */

const SPEED_LABELS = ['frozen', '1 hour / s', '1 day / s', '10 days / s', '100 days / s', '1 year / s', '10 years / s', '100 years / s'];

function wireOrrery() {
  const dateInput = $('#orrery-date');
  const today = new Date();
  dateInput.value = today.toISOString().slice(0, 10);

  dateInput.addEventListener('change', () => {
    const scene = director?.scenes.orrery;
    if (!scene) return;
    const date = dateInput.value ? new Date(`${dateInput.value}T12:00:00Z`) : new Date();
    scene.setDate(date);
    updateOrreryReadout();
  });

  const setOrreryDate = (date) => {
    dateInput.value = date.toISOString().slice(0, 10);
    director?.scenes.orrery?.setDate(date);
    updateOrreryReadout();
  };

  $('#orrery-today').addEventListener('click', () => setOrreryDate(new Date()));

  // Step by one orbital period of the focused body — the natural unit for an
  // orrery. Earth moves a year, Neptune moves 165, and the shape of the orbit
  // stays the same, which is the point.
  const stepOrbit = (direction) => {
    const scene = director?.scenes.orrery;
    // The input is the source of truth: the orrery scene is built lazily, and
    // stepping must work even if this chapter has not been scrolled into view.
    const base = dateInput.value
      ? new Date(`${dateInput.value}T12:00:00Z`)
      : new Date();
    const focusId = scene?.focus;
    const body = (focusId && bodies[focusId]) || bodies.earth;
    const years = body.period || 1;
    const next = new Date(base.getTime() + direction * years * 365.25 * 86400000);
    setOrreryDate(next);
    const label = document.querySelector('#render-status');
    if (label) {
      label.textContent = `${body.name}: ${direction > 0 ? '+' : '−'}${years.toFixed(2)} years → ${next.toISOString().slice(0, 10)}`;
      label.classList.remove('done');
      setTimeout(() => label.classList.add('done'), 3600);
    }
  };
  $('#orrery-back')?.addEventListener('click', () => stepOrbit(-1));
  $('#orrery-forward')?.addEventListener('click', () => stepOrbit(1));

  const speed = $('#orrery-speed');
  const speedOut = $('#speed-out');
  const sync = () => {
    speedOut.textContent = SPEED_LABELS[Number(speed.value)];
    director?.scenes.orrery?.setSpeed(Number(speed.value));
  };
  speed.addEventListener('input', sync);
  sync();

  const toggles = [
    ['toggle-orbits', 'showOrbits', (v) => {
      director.scenes.orrery.showOrbits = v;
      director.scenes.orrery.orbitBodies.forEach((e) => { if (e.orbitLine) e.orbitLine.visible = v; });
    }],
    ['toggle-belts', 'showBelts', (v) => {
      const scene = director.scenes.orrery;
      scene.showBelts = v;
      scene.belts?.forEach((b) => { b.visible = v; });
    }],
    ['toggle-log', 'logScale', (v) => director.scenes.orrery.setLogScale(v)],
    ['toggle-labels', 'showLabels', (v) => { director.scenes.orrery.showLabels = v; }],
    ['toggle-trails', 'showTrails', (v) => {
      const scene = director.scenes.orrery;
      scene.showTrails = v;
      scene.buildTrails();
    }],
  ];
  for (const [id, , apply] of toggles) {
    const input = $(`#${id}`);
    input?.addEventListener('change', () => apply(input.checked));
  }

  $('#orrery-reset').addEventListener('click', () => {
    const scene = director?.scenes.orrery;
    if (!scene) return;
    scene.cameraYaw = 0.6;
    scene.cameraDistance = 26;
    stage.camera.position.set(0, 16, 20);
  });

  // Click a planet in the orrery to make it the focus, and open its atlas entry.
  const orreryCanvas = $('#stage');
  orreryCanvas?.addEventListener('click', (event) => {
    if (state.scene !== 'orrery') return;
    const scene = director?.scenes.orrery;
    const id = scene?.pickAt?.(event.clientX, event.clientY);
    if (!id) return;
    scene.setFocus(id);
    const label = $('#render-status');
    if (label) {
      label.textContent = `Focused ${bodies[id].name}`;
      label.classList.remove('done');
      setTimeout(() => label.classList.add('done'), 2600);
    }
  });

  updateOrreryReadout();
}

/**
 * The mission strip under the orrery.
 *
 * Each mission is a bar spanning its operational window, positioned on a
 * 1957–2035 axis. A cursor tracks the orrery date, so scrubbing the orrery
 * shows which spacecraft were flying at that moment. Clicking a mission jumps
 * the orrery to its launch.
 */
function buildMissionTimeline() {
  const track = $('#timeline-track');
  if (!track) return;

  const START = 1957;
  const END = 2035;
  const span = END - START;
  const pct = (year) => ((year - START) / span) * 100;

  track.innerHTML = missionTimeline.map((mission, i) => {
    const left = pct(mission.from);
    const width = Math.max(0.5, pct(mission.to) - left);
    return `<button class="timeline-bar" data-index="${i}"
      style="left:${left.toFixed(2)}%;width:${width.toFixed(2)}%"
      title="${mission.name} · ${Math.floor(mission.from)}"
      aria-label="${mission.name}, from ${Math.floor(mission.from)}"></button>`;
  }).join('') + '<span class="timeline-cursor" id="timeline-cursor"></span>';

  // Decade ticks.
  for (let year = 1960; year <= 2030; year += 10) {
    const tick = document.createElement('span');
    tick.className = 'timeline-tick';
    tick.style.left = `${pct(year)}%`;
    tick.dataset.year = year;
    track.append(tick);
  }

  track.addEventListener('click', (event) => {
    const bar = event.target.closest('.timeline-bar');
    if (!bar) return;
    const mission = missionTimeline[Number(bar.dataset.index)];
    const date = new Date(Date.UTC(Math.floor(mission.from), 5, 15));
    const input = $('#orrery-date');
    input.value = date.toISOString().slice(0, 10);
    input.dispatchEvent(new Event('change'));
  });
}

/** Move the cursor and report which missions are flying on the orrery date. */
function updateMissionTimeline(date = new Date()) {
  const cursor = $('#timeline-cursor');
  const caption = $('#timeline-caption');
  const START = 1957, END = 2035;
  const year = date.getFullYear() + (date.getMonth() + date.getDate() / 30.44) / 12;
  if (cursor) {
    cursor.style.left = `${(((year - START) / (END - START)) * 100).toFixed(2)}%`;
    cursor.hidden = year < START || year > END;
  }
  if (caption) {
    const active = missionsOn(date);
    caption.textContent = active.length
      ? `${active.length} mission${active.length === 1 ? '' : 's'} active in ${date.getFullYear()}: ${active.map((m) => m.name).join(', ')}`
      : `No missions in this atlas were operating in ${date.getFullYear()}.`;
  }
}

function updateOrreryReadout() {
  const scene = director?.scenes.orrery;
  if (scene) attachOrreryReadout(scene);
  updateMissionTimeline(scene?.date ?? new Date());
}

/**
 * Bind the orrery panel to a scene instance. Called both when the controls are
 * wired and every time the director activates the scene, because the orrery is
 * built lazily the first time its chapter is scrolled into view.
 */
function attachOrreryReadout(scene) {
  scene.onReadout = (data) => {
    $('#orrery-focus').textContent = data.name;
    $('#orrery-dist').textContent = data.distance;
    $('#orrery-speed-now').textContent = data.speed;
    $('#orrery-light').textContent = data.light;
    $('#orrery-perihelion').textContent = data.perihelion
      ? data.perihelion.toLocaleDateString('en-GB', { year: 'numeric', month: 'short', day: 'numeric' })
      : '—';
  };
  scene.updateReadout();
}

/* ══════════════════════════════════════════════════════════════════════════════
   Scale ladder
   ══════════════════════════════════════════════════════════════════════════════ */

function wireLadder() {
  const slider = $('#ladder-slider');
  const ticks = $('#ladder-ticks');
  ticks.innerHTML = cosmicLadder.map((stop, i) => `
    <li><button type="button" data-level="${i}" aria-pressed="${i === Number(slider.value)}">
      <i></i>${stop.scale}
    </button></li>`).join('');

  const paint = (level) => {
    const stop = cosmicLadder[level];
    $('#ladder-scale').textContent = stop.scale;
    $('#ladder-label').textContent = stop.label;
    $('#ladder-detail').textContent = stop.detail;
    const visual = $('#ladder-visual');
    if (visual) visual.innerHTML = ladderVisual(stop, level, cosmicLadder.length);
    $('#ladder-bar-fill').style.width = `${((level + 1) / cosmicLadder.length) * 100}%`;
    $$('#ladder-ticks button').forEach((button, i) => button.setAttribute('aria-pressed', String(i === level)));
    director?.scenes.ladder?.setLevel(level);
  };

  slider.addEventListener('input', () => paint(Number(slider.value)));
  ticks.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-level]');
    if (!button) return;
    slider.value = button.dataset.level;
    paint(Number(button.dataset.level));
  });
  paint(Number(slider.value));
}

/* ══════════════════════════════════════════════════════════════════════════════
   Missions, timeline, live data
   ══════════════════════════════════════════════════════════════════════════════ */

const MISSION_CARDS = [
  { id: 'voyager', art: '⟟', title: 'Voyager 1', meta: 'LAUNCHED 1977', desc: 'Interstellar space, and the Golden Record it carries.', slug: 'voyager' },
  { id: 'webb', art: '⬡', title: 'James Webb', meta: 'LAUNCHED 2021', desc: 'Infrared eyes on the first galaxies ever formed.', slug: 'webb' },
  { id: 'perseverance', art: '⌁', title: 'Perseverance', meta: 'LANDED 2021', desc: 'Drilling ancient lakebeds in Jezero Crater.', slug: 'perseverance' },
  { id: 'hubble', art: '◎', title: 'Hubble', meta: 'LAUNCHED 1990', desc: 'Thirty-five years of rewriting the cosmic distance scale.', slug: null },
  { id: 'cassini', art: '◍', title: 'Cassini–Huygens', meta: '1997–2017', desc: 'Thirteen years inside the Saturn system.', slug: null },
  { id: 'newhorizons', art: '✧', title: 'New Horizons', meta: 'LAUNCHED 2006', desc: 'The first close look at Pluto and the Kuiper Belt.', slug: null },
];

function buildMissions() {
  const grid = $('#mission-grid');
  grid.innerHTML = MISSION_CARDS.map((card) => `
    <button class="mission-card tilt reveal" ${card.slug ? `data-article="${card.slug}"` : 'data-external="1"'}>
      <p class="eyebrow">${card.meta}</p>
      <span class="mission-art" aria-hidden="true">${card.art}</span>
      <span class="mission-title">${card.title}<i aria-hidden="true">↗</i></span>
      <span class="mission-desc">${card.desc}</span>
    </button>`).join('');

  grid.addEventListener('click', (event) => {
    const button = event.target.closest('.mission-card');
    if (!button) return;
    if (button.dataset.external) {
      window.open('https://science.nasa.gov/missions/', '_blank', 'noopener');
    }
  });
}

/**
 * Voyager 1's distance, extrapolated from its published recession rate. It is
 * the one interstellar object we can put a live number on without a feed.
 */
function paintVoyager() {
  const { au, km, lightHours } = voyagerTelemetry(new Date());
  $('#voyager-au').textContent = au.toFixed(2);
  $('#voyager-km').textContent = (km / 1e9).toFixed(2);
  $('#voyager-light').textContent = lightHours >= 24
    ? `${(lightHours / 24).toFixed(2)} days`
    : `${lightHours.toFixed(1)} hours`;
}

const TIMELINE = [
  { year: '1610', title: 'Galileo turns a telescope skyward', text: 'Four moons of Jupiter, and the beginning of observational astronomy.' },
  { year: '1687', title: 'Newton publishes the Principia', text: 'One law of gravitation explains the Moon and the planets at once.' },
  { year: '1957', title: 'Sputnik 1', text: 'A 58 cm sphere starts the space age.' },
  { year: '1961', title: 'Yuri Gagarin orbits Earth', text: '108 minutes that change the definition of “us”.' },
  { year: '1977', title: 'Voyager launches', text: 'Two probes, four giant planets, one Golden Record.' },
  { year: '1990', title: 'Hubble opens its eye', text: 'A blurred first image becomes a generation of discovery.' },
  { year: '1995', title: 'First exoplanet around a Sun-like star', text: '51 Pegasi b: a giant planet in a four-day orbit.' },
  { year: '2012', title: 'Voyager 1 crosses the heliopause', text: 'The first human-made object in interstellar space.' },
  { year: '2019', title: 'First image of a black hole', text: 'The EHT resolves the shadow of M87*.' },
  { year: '2021', title: 'Webb launches', text: 'A 6.5 m mirror folded into a rocket fairing.' },
  { year: '2024', title: 'Europa Clipper departs', text: 'En route to an ocean under ice.' },
];

function buildTimeline() {
  $('#timeline').innerHTML = TIMELINE.map((item) => `
    <li><span class="year">${item.year}</span><h5>${item.title}</h5><p>${item.text}</p></li>`).join('');
}

async function hydrateLive() {
  // APOD
  loadAPOD().then((apod) => {
    if (!apod) return;
    const card = $('#live-apod');
    const media = $('.live-media', card);
    media.classList.remove('skeleton');
    media.innerHTML = apod.media_type === 'image'
      ? `<img src="${apod.url}" alt="${apod.title}" loading="lazy" referrerpolicy="no-referrer" />`
      : `<div style="display:grid;place-items:center;height:100%;color:var(--dim);font-size:12px">${apod.title}</div>`;
    $('.live-title', card).textContent = apod.title;
    $('.live-desc', card).textContent = (apod.explanation ?? '').slice(0, 220) + '…';
    $('#apod-link').href = apod.hdurl || apod.url;
    $('#apod-link').hidden = false;
  }).catch(() => {
    // Paint a real, previously-correct picture rather than an error state.
    const card = $('#live-apod');
    const snapshot = offlineSnapshots.apod;
    const media = $('.live-media', card);
    media?.classList.remove('skeleton');
    if (media) media.innerHTML = `<img src="${snapshot.url}" alt="${snapshot.title}" loading="lazy" />`;
    $('.live-title', card).textContent = snapshot.title;
    $('.live-desc', card).textContent = snapshot.explanation.slice(0, 220) + '…';
    $('#apod-link').hidden = true;
  });

  // NEO
  loadNEO().then((neo) => {
    if (!neo) return;
    $('#neo-count').textContent = String(neo.count);
    const closest = neo.closest;
    $('#neo-desc').textContent = closest
      ? `Closest approach today: ${closest.name}, ${closest.lunar.toFixed(1)} lunar distances.`
      : 'No close approaches recorded today.';
    $('#neo-list').innerHTML = neo.items.map((item) => `
      <li><span>${item.name}</span><b class="${item.hazardous ? 'risk' : ''}">${item.lunar.toFixed(1)} LD</b></li>`).join('');
  }).catch(() => {
    const snapshot = offlineSnapshots.neo;
    $('#neo-count').textContent = String(snapshot.count);
    $('#neo-desc').textContent = `Cached: closest approach ${snapshot.closest.name}, ${snapshot.closest.lunar.toFixed(1)} lunar distances.`;
    $('#neo-list').innerHTML = snapshot.items.map((item) => `
      <li><span>${item.name}</span><b>${item.lunar.toFixed(1)} LD</b></li>`).join('');
  });

  // ISS
  const paintISS = (data) => {
    if (!data) return;
    const map = { altitude: `${data.altitude.toFixed(1)} km`, velocity: `${data.velocity.toFixed(0)} km/h`, latitude: `${data.latitude.toFixed(2)}°`, longitude: `${data.longitude.toFixed(2)}°` };
    for (const [key, value] of Object.entries(map)) {
      const el = $(`[data-iss="${key}"]`);
      if (el) el.textContent = value;
    }
    $('#iss-source').textContent = `Live · updated ${new Date(data.timestamp * 1000).toLocaleTimeString()}`;
  };
  loadISS().then(paintISS).catch(() => {
    paintISS(offlineSnapshots.iss);
    $('#iss-source').textContent = 'Cached position — live feed unavailable.';
  });
  startISSPolling(paintISS, 8000);
}

/* ══════════════════════════════════════════════════════════════════════════════
   Quiz
   ══════════════════════════════════════════════════════════════════════════════ */

function buildQuiz() {
  const host = $('#quiz');
  let answered = 0, correct = 0;
  host.innerHTML = `
    <div class="quiz-score"><b id="score-correct">0</b> correct of <b id="score-total">0</b></div>
    ${quiz.map((item, i) => `
      <div class="quiz-q" data-question="${i}">
        <p><span>${String(i + 1).padStart(2, '0')}</span>${item.q}</p>
        <div class="quiz-options">
          ${item.a.map((option, j) => `<button type="button" data-q="${i}" data-a="${j}">${option}</button>`).join('')}
        </div>
        <p class="quiz-why">${item.why}</p>
      </div>`).join('')}`;

  host.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-q]');
    if (!button) return;
    const qIndex = Number(button.dataset.q);
    const aIndex = Number(button.dataset.a);
    const item = quiz[qIndex];
    const questionBlock = button.closest('.quiz-q');
    if (questionBlock.dataset.done) return;
    questionBlock.dataset.done = '1';

    $$('button', questionBlock).forEach((option, j) => {
      option.disabled = true;
      if (j === item.correct) option.classList.add('correct');
      else if (j === aIndex) option.classList.add('wrong');
    });
    $('.quiz-why', questionBlock).classList.add('show');

    answered++;
    if (aIndex === item.correct) correct++;
    $('#score-correct').textContent = String(correct);
    $('#score-total').textContent = String(answered);
  });
}

/* ══════════════════════════════════════════════════════════════════════════════
   Command palette
   ══════════════════════════════════════════════════════════════════════════════ */

function wirePalette() {
  const dialog = $('#palette');
  const input = $('#palette-search');
  const results = $('#palette-results');

  const entries = [
    ...bodyList.map((body) => ({
      label: body.name,
      kind: body.type.split('·')[0].trim(),
      swatch: `linear-gradient(140deg, ${body.palette[0]}, ${body.palette[2]})`,
      go: () => { document.querySelector('#atlas').scrollIntoView({ behavior: 'smooth' }); setTimeout(() => selectBody(body.id, { scrollTo: true }), 500); },
    })),
    ...chapters.map((chapter) => ({
      label: chapter.label,
      kind: 'Chapter',
      swatch: 'transparent',
      go: () => document.getElementById(chapter.id)?.scrollIntoView({ behavior: 'smooth' }),
    })),
    { label: 'Ask ORBITAL', kind: 'Tool', swatch: 'transparent', go: () => $('#guide-open')?.click() },
    { label: 'Glossary', kind: 'Tool', swatch: 'transparent', go: () => globalThis.__glossaryOpen?.() },
    { label: 'Sky view (AR)', kind: 'Tool', swatch: 'transparent', go: () => $('#sky-open')?.click() },
    { label: 'Field notes · Black holes', kind: 'Article', swatch: 'transparent', go: () => openArticle('horizon') },
    { label: 'Field notes · Star formation', kind: 'Article', swatch: 'transparent', go: () => openArticle('nebula') },
    { label: 'Free flight', kind: 'Tool', swatch: 'transparent', go: () => { location.href = 'explore.html'; } },
  ];

  let filtered = entries;
  let selected = 0;

  const render = () => {
    results.innerHTML = filtered.length
      ? filtered.slice(0, 40).map((entry, i) => `
        <li role="option" id="palette-opt-${i}" aria-selected="${i === selected}" data-i="${i}">
          <span class="p-swatch" style="background:${entry.swatch}"></span>
          <span class="p-label">${entry.label}</span>
          <span class="p-kind">${entry.kind}</span>
        </li>`).join('')
      : '<li role="presentation"><span class="p-label" style="color:var(--dim)">No match.</span></li>';

    // Screen readers follow aria-activedescendant, not the .selected class, so
    // the input has to point at whichever option is currently highlighted.
    if (filtered.length) {
      input.setAttribute('aria-activedescendant', `palette-opt-${selected}`);
      results.children[selected]?.scrollIntoView({ block: 'nearest' });
    } else {
      input.removeAttribute('aria-activedescendant');
    }
  };

  const filter = () => {
    const query = input.value.trim().toLowerCase();
    filtered = query
      ? entries.filter((entry) => `${entry.label} ${entry.kind}`.toLowerCase().includes(query))
      : entries;
    selected = 0;
    render();
  };

  input.addEventListener('input', filter);
  input.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      selected = Math.min(filtered.length - 1, selected + 1);
      render();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      selected = Math.max(0, selected - 1);
      render();
    } else if (event.key === 'Home' && filtered.length) {
      event.preventDefault();
      selected = 0;
      render();
    } else if (event.key === 'End' && filtered.length) {
      event.preventDefault();
      selected = Math.min(filtered.length, 40) - 1;
      render();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const entry = filtered[selected];
      if (entry) { dialog.close(); entry.go(); }
    }
  });
  results.addEventListener('click', (event) => {
    const li = event.target.closest('li[data-i]');
    if (!li) return;
    const entry = filtered[Number(li.dataset.i)];
    dialog.close();
    entry?.go();
  });

  const open = () => {
    input.value = '';
    filter();
    dialog.showModal();
    setTimeout(() => input.focus(), 30);
  };
  $('#search-open').addEventListener('click', open);
  addEventListener('keydown', (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); dialog.open ? dialog.close() : open(); }
    if (event.key === '/' && !/input|textarea/i.test(document.activeElement.tagName)) { event.preventDefault(); open(); }
  });
}

/* ══════════════════════════════════════════════════════════════════════════════
   Article reader
   ══════════════════════════════════════════════════════════════════════════════ */

const articleDialog = () => $('#article');

function openArticle(key) {
  const article = articles[key];
  if (!article) return;
  $('#article-tag').textContent = article.tag;
  $('#article-title').textContent = article.title;

  // Build paragraphs as nodes: the prose contains comparisons like "< 1%" and
  // dashes, and it must never be parsed as markup.
  const body = $('#article-body');
  body.replaceChildren(...article.body.split('\n\n').map((paragraph) => {
    const node = document.createElement('p');
    node.textContent = paragraph;
    return node;
  }));

  $('#article-source').href = article.url;

  const figure = $('#article-figure');
  if (article.image) {
    const image = document.createElement('img');
    image.src = `./assets/textures/${article.image}`;
    image.alt = article.title;
    image.loading = 'lazy';
    const caption = document.createElement('figcaption');
    caption.textContent = article.title;
    figure.replaceChildren(image, caption);
  } else {
    figure.replaceChildren();
  }

  articleDialog().showModal();
}

/* ══════════════════════════════════════════════════════════════════════════════
   Audio — a slow, drifting drone that shifts per chapter
   ══════════════════════════════════════════════════════════════════════════════ */

/**
 * Ambient drone.
 *
 * The previous version was technically running but inaudible: three sines at
 * 27–62 Hz through a 900 Hz low-pass at a combined gain near 0.02. That is
 * below the usable range of most laptop speakers and too quiet to hear even
 * where it is not. This version sits in a musical register (A2–A4), uses a
 * detuned pair per voice for movement, and adds a feedback delay so it reads as
 * a space rather than a test tone.
 */
class Ambience {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.voices = [];
    this.on = false;
    this.analyser = null;
    this.level = 0.5;
  }

  async init() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) throw new Error('no web audio');
    this.ctx = new Ctx();

    this.master = this.ctx.createGain();
    this.master.gain.value = 0;
    this.master.connect(this.ctx.destination);

    // An analyser purely so the level can be verified; it is not in the path.
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 256;
    this.master.connect(this.analyser);

    // A short feedback delay gives the drone a sense of room.
    const delay = this.ctx.createDelay(1.0);
    delay.delayTime.value = 0.43;
    const feedback = this.ctx.createGain();
    feedback.gain.value = 0.34;
    delay.connect(feedback);
    feedback.connect(delay);
    delay.connect(this.master);

    this.filter = this.ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = 1500;
    this.filter.Q.value = 0.5;
    this.filter.connect(this.master);
    this.filter.connect(delay);

    // A2 / E3 / A3 — an open fifth, which beats a bare octave for a pad.
    const roots = [110, 164.81, 220];
    for (const root of roots) {
      const gain = this.ctx.createGain();
      gain.gain.value = 0.055;
      gain.connect(this.filter);

      // Two oscillators a few cents apart; the beating is what stops it
      // sounding like a held test tone.
      const oscillators = [];
      for (const detune of [-6, 6]) {
        const osc = this.ctx.createOscillator();
        osc.type = detune < 0 ? 'sine' : 'triangle';
        osc.frequency.value = root;
        osc.detune.value = detune;
        const trim = this.ctx.createGain();
        trim.gain.value = detune < 0 ? 1 : 0.35;
        osc.connect(trim).connect(gain);
        osc.start();
        oscillators.push(osc);
      }
      this.voices.push({ gain, root, oscillators });
    }

    // Slow amplitude swell, so the pad breathes rather than sits flat.
    const swell = this.ctx.createOscillator();
    swell.frequency.value = 0.06;
    const swellDepth = this.ctx.createGain();
    swellDepth.gain.value = 0.018;
    swell.connect(swellDepth);
    swellDepth.connect(this.master.gain);
    swell.start();

    // And a slow sweep of the filter cutoff.
    const lfo = this.ctx.createOscillator();
    lfo.frequency.value = 0.045;
    const lfoGain = this.ctx.createGain();
    lfoGain.gain.value = 420;
    lfo.connect(lfoGain).connect(this.filter.frequency);
    lfo.start();
  }

  async toggle() {
    if (!this.ctx) await this.init();
    this.on = !this.on;
    if (this.on) {
      // A context created without a gesture starts suspended.
      if (this.ctx.state === 'suspended') await this.ctx.resume();
      this.master.gain.setTargetAtTime(this.level * 0.55, this.ctx.currentTime, 1.2);
    } else {
      this.master.gain.setTargetAtTime(0, this.ctx.currentTime, 0.45);
    }
    return this.on;
  }

  /** Root note per chapter, transposed from a shared register. */
  theme(scene) {
    if (!this.ctx || !this.on) return;
    const roots = {
      origin: 110, departure: 98, atlas: 123.47, orrery: 103.83, nebula: 146.83,
      horizon: 82.41, galaxies: 130.81, ladder: 116.54, missions: 138.59, beyond: 110,
    };
    const root = roots[scene] ?? 110;
    const ratios = [1, 1.5, 2];
    this.voices.forEach((voice, i) => {
      voice.gain.gain.setTargetAtTime(0.055, this.ctx.currentTime, 0.4);
      // Retune each voice's oscillators through the gain's parent chain.
      voice.root = root * ratios[i];
      voice.oscillators?.forEach((osc) => osc.frequency.setTargetAtTime(voice.root, this.ctx.currentTime, 2.5));
    });
    this.rootFrequency = root;
  }

  /** Peak amplitude in the last analysis window — used by the test harness. */
  peakLevel() {
    if (!this.analyser) return 0;
    const data = new Float32Array(this.analyser.fftSize);
    this.analyser.getFloatTimeDomainData(data);
    let peak = 0;
    for (const v of data) peak = Math.max(peak, Math.abs(v));
    return peak;
  }

  suspend() {
    if (this.ctx?.state === 'running') this.ctx.suspend();
  }

  resume() {
    if (this.on && this.ctx?.state === 'suspended') this.ctx.resume();
  }
}

const ambience = new Ambience();

/* ══════════════════════════════════════════════════════════════════════════════
   Wiring
   ══════════════════════════════════════════════════════════════════════════════ */

function setMotion(value) {
  state.motion = value;
  stage?.setMotion(value);
  document.documentElement.classList.toggle('motion-paused', !value);
  const button = $('#motion-toggle');
  button.textContent = value ? 'Pause motion' : 'Resume motion';
  button.setAttribute('aria-pressed', String(!value));
}

function wireAll() {
  buildRail();
  buildAtlasIndex();
  buildMissions();
  paintVoyager();
  buildTimeline();
  buildMissionTimeline();
  updateMissionTimeline(new Date());
  buildQuiz();
  wireOrrery();
  wireLadder();
  wirePalette();
  selectBody('earth');
  wireDialogs();
  wireHeroTelemetry();
  wireGuide();
  wireSky();
  wireKeyboard();
  wireMotion();
  wireDeepLinks();
  wireGlossary();
  paintLaunch();

  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('resize', () => {
    stage?.resize();
    onScroll();
  });
  onScroll();
  updateDeepDives();
  updateRail(0);

  // Motion
  setMotion(state.motion);
  $('#motion-toggle').addEventListener('click', () => setMotion(!state.motion));
  matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', (event) => setMotion(!event.matches));

  // Quality
  $('#quality').addEventListener('change', (event) => stage?.setQuality(event.target.value));

  // Atlas controls
  const slider = $('#orbit-slider');
  slider.addEventListener('input', () => {
    const degrees = Number(slider.value);
    $('#orbit-output').textContent = `${degrees}°`;
    const scene = director?.scenes.atlas;
    if (scene) { scene.rotation = degrees * Math.PI / 180; scene.autoSpin = false; $('#atlas-autospin').setAttribute('aria-pressed', 'false'); }
  });
  $('#atlas-autospin').addEventListener('click', (event) => {
    const scene = director?.scenes.atlas;
    if (!scene) return;
    scene.autoSpin = !scene.autoSpin;
    event.currentTarget.setAttribute('aria-pressed', String(scene.autoSpin));
  });
  $('#atlas-compare').addEventListener('click', (event) => {
    state.compare = !state.compare;
    event.currentTarget.setAttribute('aria-pressed', String(state.compare));
    renderCompare();
  });
  $('#weight-input').addEventListener('input', (event) => {
    state.mass = clamp(Number(event.target.value) || 0, 1, 400);
    updateWeight();
  });

  // Pointer parallax
  addEventListener('pointermove', (event) => {
    if (!stage) return;
    stage.pointer.x = (event.clientX / innerWidth - 0.5) * 2;
    stage.pointer.y = (event.clientY / innerHeight - 0.5) * 2;
  }, { passive: true });

  // FPS readout
  setInterval(() => {
    const el = $('#hud-fps');
    if (el && stage) el.textContent = String(stage.fps);
  }, 700);

  // Audio
  const soundButton = $('#sound-toggle');
  soundButton.addEventListener('click', async () => {
    try {
      const on = await ambience.toggle();
      soundButton.setAttribute('aria-pressed', String(on));
      state.audio = on;
      ambience.theme(state.scene);
    } catch {
      $('#render-status').textContent = 'Ambient sound is unavailable in this browser.';
    }
  });
  document.addEventListener('visibilitychange', () => {
    // A background tab must not keep the GPU busy — explore.html already does
    // this, and the story page was quietly rendering at 60 fps behind a hidden
    // window, which drains the battery and shows up as a stutter on return.
    if (document.hidden) { ambience.suspend(); stage?.stop(); }
    else { stage?.start(); ambience.resume(); }
  });

  // Article triggers (delegated so new cards work too)
  document.addEventListener('click', (event) => {
    const trigger = event.target.closest('[data-article]');
    if (!trigger) return;
    event.preventDefault();
    openArticle(trigger.dataset.article);
  });
}

/* ══════════════════════════════════════════════════════════════════════════════
   Ask ORBITAL — offline guide
   ══════════════════════════════════════════════════════════════════════════════ */

const GUIDE_SUGGESTIONS = [
  'How much would I weigh on Mars?',
  'How far is Jupiter right now?',
  'Compare Earth and Neptune',
  'Which planet is hottest?',
  'When is the next perihelion of Mercury?',
  'How many moons does Saturn have?',
];

function wireGuide() {
  const dialog = $('#guide');
  const input = $('#guide-input');
  const log = $('#guide-log');
  if (!dialog || !input || !log) return;

  // Contextual shorthand: "how far is it?" resolves to whatever is selected in
  // the atlas. Rewriting the question is cheaper and clearer than teaching the
  // engine about pronouns.
  const contextual = (question) => {
    const selected = bodies[state.body];
    if (!selected) return question;
    return question
      .replace(/\bit\b(?!\s+is)/i, selected.name)
      .replace(/\bthis (world|planet|body|moon)\b/i, selected.name);
  };

  const guide = createGuide({ mass: () => state.mass, rewrite: contextual });

  const suggest = $('#guide-suggest');
  if (suggest) {
    suggest.innerHTML = GUIDE_SUGGESTIONS.map((text) => `
      <button type="button" class="guide-chip">${text}</button>`).join('');
    suggest.addEventListener('click', (event) => {
      const chip = event.target.closest('.guide-chip');
      if (!chip) return;
      input.value = chip.textContent;
      guide.ask(chip.textContent);
      input.value = '';
    });
  }

  const open = () => {
    if (!log.children.length) {
      // Seed with one worked example so the panel is never an empty box.
      guide.ask('How much would I weigh on Mars?');
    }
    dialog.showModal();
    document.dispatchEvent(new CustomEvent('guide:open'));
    setTimeout(() => input.focus(), 40);
  };
  $('#guide-open')?.addEventListener('click', open);
  // Keyboard shortcut: G, when not typing.
  addEventListener('keydown', (event) => {
    if (/input|textarea|select/i.test(document.activeElement?.tagName)) return;
    if (event.key === 'g' || event.key === 'G') {
      event.preventDefault();
      dialog.open ? dialog.close() : open();
    }
  });
}

/* ══════════════════════════════════════════════════════════════════════════════
   Sky view / AR
   ══════════════════════════════════════════════════════════════════════════════ */

let skyView;
let skyStream;
let skyOrientationBound = false;

function wireSky() {
  const dialog = $('#sky');
  const canvas = $('#sky-canvas');
  if (!dialog || !canvas) return;

  const status = (text) => { const el = $('#sky-status'); if (el) el.textContent = text; };
  const hud = (text) => { const el = $('#sky-hud'); if (el) el.querySelector('.sky-loc').textContent = text; };

  const paintMoon = () => {
    const el = $('#sky-moon');
    const info = moonPhase(new Date());
    if (!el) return;
    el.innerHTML = `${moonPhaseSvg(info, 14)}<span>${info.name} · ${info.percent}% lit</span>`;
  };

  $('#sky-open')?.addEventListener('click', async () => {
    dialog.showModal();
    paintMoon();
    if (!skyView) {
      try {
        // One channel for both readouts: the in-stage line and the status bar
        // below. Previously only the stage line updated, so programmatic
        // observer changes left "Set your location" on screen.
        skyView = new SkyView(canvas, { onStatus: (text) => { hud(text); status(text); } });
        await skyView.init();
        skyView.start();
      } catch (error) {
        console.warn('ORBITAL: sky view unavailable', error);
        status('Sky view needs WebGL.');
        return;
      }
    }
    skyView.resize();
    status(skyView.observer ? skyView.summary() : 'Set your location to see what is overhead.');
  });

  // Drag to look around when compass mode is off.
  let dragging = false;
  let last = { x: 0, y: 0 };
  canvas.addEventListener('pointerdown', (event) => {
    if (skyView?.compassMode) return;
    dragging = true;
    last = { x: event.clientX, y: event.clientY };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', (event) => {
    if (!dragging || !skyView) return;
    skyView.drag(event.clientX - last.x, event.clientY - last.y);
    last = { x: event.clientX, y: event.clientY };
  });
  canvas.addEventListener('pointerup', () => { dragging = false; });
  canvas.addEventListener('pointercancel', () => { dragging = false; });

  // Geolocation
  $('#sky-locate')?.addEventListener('click', () => {
    if (!navigator.geolocation) { status('This browser has no location API.'); return; }
    status('Finding you…');
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const summary = skyView?.setObserver(position.coords.latitude, position.coords.longitude);
        status(summary ?? 'Located.');
      },
      () => status('Location denied. The sky is still drawn for the equator.'),
      { timeout: 8000, maximumAge: 600000 },
    );
  });

  // Compass mode
  $('#sky-compass')?.addEventListener('click', async (event) => {
    const button = event.currentTarget;
    const next = button.getAttribute('aria-pressed') !== 'true';
    button.setAttribute('aria-pressed', String(next));
    if (skyView) skyView.compassMode = next;
    if (!next) return;

    // iOS needs an explicit permission prompt from a user gesture.
    if (typeof DeviceOrientationEvent !== 'undefined'
      && typeof DeviceOrientationEvent.requestPermission === 'function') {
      try {
        const granted = await DeviceOrientationEvent.requestPermission();
        if (granted !== 'granted') {
          status('Motion access denied.');
          button.setAttribute('aria-pressed', 'false');
          if (skyView) skyView.compassMode = false;
          return;
        }
      } catch {
        status('Motion access unavailable.');
        return;
      }
    }
    if (!skyOrientationBound) {
      skyOrientationBound = true;
      addEventListener('deviceorientation', (event) => {
        if (!skyView) return;
        skyView.orient(event.alpha ?? 0, event.beta ?? 0);
      });
    }
    status('Move your device to look around.');
  });

  // Camera passthrough (AR)
  $('#sky-camera')?.addEventListener('click', async (event) => {
    const button = event.currentTarget;
    const video = $('#sky-video');
    const on = button.getAttribute('aria-pressed') === 'true';
    if (on) {
      skyStream?.getTracks().forEach((track) => track.stop());
      skyStream = null;
      video.hidden = true;
      button.setAttribute('aria-pressed', 'false');
      dialog.classList.remove('sky-ar');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      status('No camera API in this browser.');
      return;
    }
    try {
      skyStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } }, audio: false,
      });
      video.srcObject = skyStream;
      await video.play().catch(() => {});
      video.hidden = false;
      dialog.classList.add('sky-ar');
      button.setAttribute('aria-pressed', 'true');
      status('Camera on — point at the sky.');
    } catch {
      status('Camera permission denied.');
    }
  });

  // Stop everything when the dialog closes; a live camera in a hidden dialog
  // is both a battery drain and a privacy surprise.
  dialog.addEventListener('close', () => {
    skyView?.stop();
    skyStream?.getTracks().forEach((track) => track.stop());
    skyStream = null;
    const video = $('#sky-video');
    if (video) video.hidden = true;
    $('#sky-camera')?.setAttribute('aria-pressed', 'false');
  });
  dialog.addEventListener('click', (event) => {
    if (!event.target.closest('[data-close]')) return;
    dialog.close();
  });
}

/* ══════════════════════════════════════════════════════════════════════════════
   Motion
   ══════════════════════════════════════════════════════════════════════════════ */

function wireMotion() {
  // Split the big headlines so words can rise independently as they enter.
  for (const heading of $$('.display.lg, .display.md')) splitForMotion(heading);

  initMotion({
    onProgress: (y) => {
      const rail = $('#rail-progress');
      if (rail) rail.style.setProperty('--p', '0');
      // The rail fill tracks how far through the journey you are.
      const max = document.documentElement.scrollHeight - innerHeight;
      if (rail && max > 0) rail.style.setProperty('--p', (y / max).toFixed(4));
    },
  });
  initMagneticCursor();
  initCounters();
  initTilt('.mission-card, .live-card, .side-card, .instrument, .stat');
  initSceneVeil(() => state.scene);

  // A ticker of worlds. Deliberately not all 25: each item is a text run, and
  // duplicating 25 of them built a 15,000px-wide compositor layer that cost
  // ~10 fps to move. Twelve covers any viewport with room to spare.
  fillMarquee($('#hero-marquee'), bodyList.slice(0, 12).map((body) =>
    `<b>${body.name}</b><span>${body.type.split('·').pop().trim()}</span>`));
}

/* ══════════════════════════════════════════════════════════════════════════════
   Shareable state
   ══════════════════════════════════════════════════════════════════════════════ */

/**
 * Mirror the current view into the URL hash, and restore it on load.
 *
 * Format: #chapter, #atlas/<body>, #orrery/<date>, #ladder/<rung>. A hash is
 * used rather than a query string so it stays client-side and works unchanged
 * on static hosting.
 *
 * Writes are explicit rather than observer-driven: a MutationObserver on
 * data-scene fired during boot and overwrote an incoming deep link with
 * #origin before it could be restored.
 */
// Captured at module load, before any state write can overwrite it: the boot
// sequence selects Earth, which would otherwise replace an incoming deep link
// with #origin before it could be restored.
const bootHash = decodeURIComponent(location.hash.slice(1));
let hashSuppressed = Boolean(bootHash);
let lastHash = '';

function writeHash(chapter = state.scene) {
  if (hashSuppressed) return;
  const parts = [chapter];
  if (chapter === 'atlas') parts.push(state.body);
  if (chapter === 'orrery') {
    const date = $('#orrery-date')?.value;
    if (date) parts.push(date);
  }
  if (chapter === 'ladder') parts.push(String($('#ladder-slider')?.value ?? 0));

  const hash = `#${parts.join('/')}`;
  if (hash === lastHash) return;
  lastHash = hash;
  history.replaceState(null, '', hash);
}

function wireDeepLinks() {
  const raw = bootHash;
  if (!raw) return;

  const [chapter, a] = raw.split('/');
  const restore = () => {
    hashSuppressed = true;
    const release = () => { setTimeout(() => { hashSuppressed = false; }, 700); };

    if (chapter === 'atlas' && a && bodies[a]) {
      selectBody(a);
      release();
    } else if (chapter === 'orrery' && a) {
      const input = $('#orrery-date');
      if (input) { input.value = a; input.dispatchEvent(new Event('change')); }
      release();
    } else if (chapter === 'ladder' && a) {
      const slider = $('#ladder-slider');
      if (slider) { slider.value = a; slider.dispatchEvent(new Event('input')); }
      release();
    } else {
      release();
    }
  };
  // After the chapter scroll lands, so the scene is the one being restored.
  setTimeout(restore, 800);
}

/* ══════════════════════════════════════════════════════════════════════════════
   Keyboard navigation
   ══════════════════════════════════════════════════════════════════════════════ */

function wireKeyboard() {
  const sections = () => $$('.chapter');
  const jump = (index) => {
    const list = sections();
    const clamped = Math.max(0, Math.min(list.length - 1, index));
    const section = list[clamped];
    if (!section) return;
    section.scrollIntoView({ behavior: state.motion ? 'smooth' : 'auto' });
    // Smooth scrolling does not guarantee the scroll observer fires before the
    // next paint, and with prefers-reduced-motion it never moves at all. Drive
    // the chapter transition explicitly so keyboard nav is deterministic.
    applyChapter(clamped);
  };

  addEventListener('keydown', (event) => {
    // Never steal keys from a field, a dialog, or a modifier combo.
    if (/input|textarea|select/i.test(document.activeElement?.tagName)) return;
    if (document.querySelector('dialog[open]')) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;

    const current = lastChapter >= 0 ? lastChapter : 0;
    switch (event.key) {
      case 'j': case 'J': case 'PageDown':
        event.preventDefault(); jump(current + 1); break;
      case 'k': case 'K': case 'PageUp':
        event.preventDefault(); jump(current - 1); break;
      case 'Home':
        event.preventDefault(); jump(0); break;
      case 'End':
        event.preventDefault(); jump(sections().length - 1); break;
      case 'Escape':
        if (state.compare) { state.compare = false; renderCompare(); }
        break;
      default:
        // Number keys jump straight to a chapter.
        if (/^[0-9]$/.test(event.key)) {
          const index = event.key === '0' ? 9 : Number(event.key) - 1;
          if (index < sections().length) { event.preventDefault(); jump(index); }
        }
    }
  });
}

/* ══════════════════════════════════════════════════════════════════════════════
   Glossary
   ══════════════════════════════════════════════════════════════════════════════ */

function wireGlossary() {
  const dialog = $('#glossary');
  const list = $('#glossary-list');
  const filter = $('#glossary-filter');
  if (!dialog || !list) return;

  const render = (query = '') => {
    const needle = query.trim().toLowerCase();
    const entries = needle
      ? glossary.filter((entry) => `${entry.term} ${entry.full ?? ''} ${entry.body}`.toLowerCase().includes(needle))
      : glossary;
    list.replaceChildren(...entries.map((entry) => {
      const wrapper = document.createElement('div');
      wrapper.className = 'glossary-entry';
      const dt = document.createElement('dt');
      dt.textContent = entry.term;
      if (entry.full) {
        const full = document.createElement('span');
        full.className = 'glossary-full';
        full.textContent = entry.full;
        dt.append(' ', full);
      }
      const dd = document.createElement('dd');
      dd.textContent = entry.body;
      wrapper.append(dt, dd);
      return wrapper;
    }));
    if (!entries.length) {
      const empty = document.createElement('p');
      empty.className = 'hint';
      empty.textContent = 'No term matches that.';
      list.replaceChildren(empty);
    }
  };

  filter?.addEventListener('input', () => render(filter.value));

  const open = () => {
    render(filter?.value ?? '');
    dialog.showModal();
    setTimeout(() => filter?.focus(), 40);
  };
  $('#glossary-open')?.addEventListener('click', open);
  // Reachable from the palette too.
  globalThis.__glossaryOpen = open;
  render();
}

/** The next launch, clearly dated because it is not a live feed. */
function paintLaunch() {
  const launch = nextLaunch(new Date());
  if (!launch) return;
  const name = $('#launch-name');
  const count = $('#launch-count');
  const detail = $('#launch-detail');
  if (name) name.textContent = launch.name;
  if (count) count.textContent = untilLaunch(launch.when, new Date()) ?? 'Launched';
  if (detail) {
    const when = launch.when.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    const asOf = new Date(`${launches.asOf}T12:00:00Z`)
      .toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
    detail.textContent = `${launch.detail} · ${when} · schedule as of ${asOf}`;
  }
}

function renderCompare() {
  const host = $('#body-extra');
  if (!state.compare) { selectBody(state.body); return; }
  const body = bodies[state.body];

  // Radius spans five orders of magnitude from a small moon to the Sun, so a
  // linear bar is useless. Map diameter to a log scale with the Sun as the
  // ceiling: Earth lands near 70%, Jupiter near 90%, the Moon near 45%.
  const maxDiameter = 1_392_700;                       // Sun, km
  const scale = (km) => {
    const clamped = Math.max(10, km);
    return 8 + (Math.log10(clamped) / Math.log10(maxDiameter)) * 92;
  };

  const rows = [
    { name: 'Earth', body: bodies.earth },
    ...(body.id === 'earth' ? [] : [{ name: body.name, body }]),
  ];

  host.innerHTML = `
    <div class="compare-wrap">
      <p class="eyebrow">TRUE RELATIVE DIAMETER (LOG SCALE)</p>
      ${rows.map((row) => `
        <div class="compare-row">
          <span style="min-width:74px">${row.name}</span>
          <div class="bar${row.name === 'Earth' ? ' b' : ''}" style="width:${scale(row.body.radiusKm * 2).toFixed(1)}%"></div>
          <span>${row.body.diameter}</span>
        </div>`).join('')}
      <p class="hint">${body.radiusKm > bodies.earth.radiusKm
        ? `${(body.radiusKm / bodies.earth.radiusKm).toFixed(2)}× Earth's radius.`
        : `${(bodies.earth.radiusKm / body.radiusKm).toFixed(2)} Earths would fit across it.`}
      </p>
    </div>`;
}

function wireDialogs() {
  for (const dialog of $$('dialog')) {
    dialog.addEventListener('click', (event) => {
      if (event.target.closest('[data-close]')) { dialog.close(); return; }
      const rect = dialog.getBoundingClientRect();
      const outside = event.clientX < rect.left || event.clientX > rect.right
        || event.clientY < rect.top || event.clientY > rect.bottom;
      if (event.target === dialog && outside) dialog.close();
    });
  }

  // Drawer
  const menu = $('#menu');
  $('#menu-toggle').addEventListener('click', () => {
    $('#drawer-nav').innerHTML = chapters.map((chapter) => `
      <a href="#${chapter.id}"><span class="n">${chapter.n}</span><span class="t">${chapter.label}</span><span class="a">↗</span></a>`).join('');
    menu.showModal();
  });
  menu.addEventListener('click', (event) => {
    const link = event.target.closest('a[href^="#"]');
    if (link) menu.close();
  });
}

function wireHeroTelemetry() {
  const paint = () => {
    // Greenwich mean sidereal time, in degrees, from the standard IAU 1982
    // expression. (True *local* sidereal time needs an observer longitude,
    // which a visitor has not given us — so we report Greenwich and say so.)
    const now = new Date();
    const julianDate = now.getTime() / 86400000 + 2440587.5;
    const T = (julianDate - 2451545.0) / 36525;
    const gmst = (280.46061837 + 360.98564736629 * (julianDate - 2451545.0)
      + 0.000387933 * T * T - (T * T * T) / 38710000) % 360;

    // Earth's real distance from the Sun for right now.
    const position = orbitalPosition(bodies.earth, now);
    const distKm = position.r * 149597870.7;

    const telemetry = {
      lst: `${((gmst + 360) % 360).toFixed(2)}°`,
      au: `${position.r.toFixed(6)} AU`,
      light: lightTime(distKm),
    };
    for (const [key, value] of Object.entries(telemetry)) {
      const el = $(`[data-tel="${key}"]`);
      if (el) el.textContent = value;
    }
  };
  paint();
  setInterval(paint, 1000);
}

/* ══════════════════════════════════════════════════════════════════════════════
   Reveal observer
   ══════════════════════════════════════════════════════════════════════════════ */

function initReveal() {
  if (!('IntersectionObserver' in window)) {
    $$('.reveal').forEach((el) => el.classList.add('visible'));
    return;
  }
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (entry.isIntersecting) { entry.target.classList.add('visible'); observer.unobserve(entry.target); }
    }
  }, { threshold: 0.12, rootMargin: '0px 0px -8% 0px' });
  $$('.reveal').forEach((el) => observer.observe(el));
  // Re-observe content created after boot.
  new MutationObserver(() => {
    $$('.reveal:not(.visible)').forEach((el) => observer.observe(el));
  }).observe(document.body, { childList: true, subtree: true });
}

/* ══════════════════════════════════════════════════════════════════════════════
   Chapter-specific scene hooks
   ══════════════════════════════════════════════════════════════════════════════ */

// Keep audio in step with the chapter.
function syncTheme() {
  const scene = chapters[lastChapter]?.scene;
  if (scene) ambience.theme(scene);
}

/* ══════════════════════════════════════════════════════════════════════════════
   Start
   ══════════════════════════════════════════════════════════════════════════════ */

// A single read-only handle for the headless harness to assert engine-level
// invariants (shared geometry, scene state) that are invisible in the DOM.
// Harmless in production — it is one property on window.
globalThis.__orbital = {
  get stage() { return stage; },
  get director() { return director; },
  get sky() { return skyView; },
  get ambience() { return ambience; },
};

initReveal();
init().then(() => {
  // Deep-link support: index.html#atlas or #atlas/mars
  const hash = decodeURIComponent(location.hash.slice(1));
  const section = hash.split('/')[0];
  if (section) {
    const target = document.getElementById(section);
    if (target) setTimeout(() => target.scrollIntoView({ behavior: 'auto' }), 900);
  }
});

// Keep the theme in sync without threading it through every scroll frame.
setInterval(syncTheme, 1200);

registerServiceWorker();
