/**
 * Free-flight mode — explore.html
 *
 * A full Solar System in one scene: all eight planets, the dwarf planets, the
 * major moons and three nearby stars, laid out from real orbital elements for
 * today's date. Everything is pickable; the camera tweens between targets.
 */
import { bodies, byGroup, accentFrom } from './data.mjs';
import { Stage } from './engine/stage.mjs';
import { Flight, AU_UNITS } from './engine/flight.mjs';

/** Aphelion of the outermost body in the atlas (Eris). */
const MAX_SYSTEM_AU = 97;
import { registerServiceWorker } from './services/pwa.mjs';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const state = {
  focus: 'system',
  compressed: true,
  orbits: true,
  labels: true,
  spin: true,
  filter: '',
};

/* Which groups appear in the targeting computer, in order. */
const PICKER_GROUPS = [
  { id: 'star', label: 'Star' },
  { id: 'planet', label: 'Planets' },
  { id: 'dwarf', label: 'Dwarf planets' },
  { id: 'small', label: 'Small bodies' },
  { id: 'moon', label: 'Moons' },
  { id: 'exotic', label: 'Other stars' },
];

let stage;
let flight;
let labelNodes = new Map();

/* ══════════════════════════════════════════════════════════════════════════════
   Boot
   ══════════════════════════════════════════════════════════════════════════════ */

async function init() {
  const canvas = $('#flight');
  try {
    stage = new Stage(canvas, { onFailure: fail });
    stage.setQuality($('#quality').value);
    stage.renderer.setClearColor(0x03050a, 1);
    stage.gradePass.uniforms.uVignette.value = 1.15;
    stage.bloom.strength = 0.85;
  } catch (error) {
    console.error(error);
    fail();
    return;
  }

  flight = new Flight(stage);
  // The flight rig owns the camera; it tells us what got picked, and we never
  // call back into focus() for that path (that would loop).
  flight.onSelect = (id) => selectTarget(id, { fromFlight: true });
  flight.onHover = (id) => {
    for (const [key, node] of labelNodes) node.classList.toggle('hover', key === id);
  };
  await flight.build();
  flight.animateIn();

  // Pay the shader-compile cost before the first visible frame, and let the
  // stage step its resolution down if the device cannot keep up.
  await stage.warmUp();
  stage.start();
  stage.startAdaptive();

  buildPicker();
  selectTarget('system', { fromFlight: true });
  wireUI();

  // Frame loop lives on the stage; we just piggyback for DOM updates.
  stage.onFrame((time, delta) => {
    stage.pointer = { x: 0, y: 0 };
    flight.update(time, delta);
    paintLabels();
    paintHud();
  });

  $('#render-status').textContent = 'Ready. Drag to orbit, scroll to zoom, click a world.';
  setTimeout(() => $('#render-status').classList.add('done'), 5200);

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stage.stop();
    else stage.start();
  });
}

function fail() {
  document.body.classList.add('no-webgl');
  $('#render-status').textContent = 'WebGL is unavailable here — try a different browser or enable hardware acceleration.';
}

/* ══════════════════════════════════════════════════════════════════════════════
   Targeting computer
   ══════════════════════════════════════════════════════════════════════════════ */

function buildPicker() {
  const host = $('#picker-body');
  host.innerHTML = PICKER_GROUPS.map((group) => {
    const items = byGroup(group.id);
    if (!items.length) return '';
    return `
      <div class="picker-group" data-group="${group.id}">
        <p>${group.label}<small>${items.length}</small></p>
        ${items.map((body) => `
          <button type="button" data-target="${body.id}" aria-pressed="false">
            <span class="swatch" style="background:linear-gradient(140deg, ${body.palette[0]}, ${body.palette[2]})"></span>
            ${body.name}
          </button>`).join('')}
      </div>`;
  }).join('');

  host.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-target]');
    if (!button) return;
    selectTarget(button.dataset.target);
  });

  $('#picker-filter').addEventListener('input', (event) => {
    state.filter = event.target.value.trim().toLowerCase();
    for (const group of $$('.picker-group', host)) {
      let visible = 0;
      for (const button of $$('button[data-target]', group)) {
        const match = button.textContent.toLowerCase().includes(state.filter);
        button.hidden = !match;
        if (match) visible++;
      }
      group.hidden = visible === 0;
    }
  });

  $('#picker-toggle').addEventListener('click', (event) => {
    const panel = event.currentTarget.closest('.panel');
    const collapsed = panel.dataset.collapsed === 'true';
    panel.dataset.collapsed = String(!collapsed);
    event.currentTarget.textContent = collapsed ? '−' : '+';
    event.currentTarget.setAttribute('aria-expanded', String(collapsed));
  });
}

/* ══════════════════════════════════════════════════════════════════════════════
   Selection
   ══════════════════════════════════════════════════════════════════════════════ */

const ORDER = [
  'system', 'sun',
  'mercury', 'venus', 'earth', 'moon', 'mars',
  'ceres', 'vesta',
  'jupiter', 'io', 'europa', 'ganymede', 'callisto',
  'saturn', 'titan', 'enceladus',
  'uranus', 'neptune',
  'pluto', 'eris', 'haumea', 'makemake',
  'proxima', 'sirius', 'betelgeuse',
];

function selectTarget(id, { fromFlight = false } = {}) {
  if (!bodies[id] && id !== 'system') return;
  state.focus = id;

  $$('#picker-body button[data-target]').forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.target === id));
  });

  if (!fromFlight) flight.focus(id);

  const body = bodies[id];
  if (!body) {
    $('#target-type').textContent = 'SOL SYSTEM';
    $('#target-name').textContent = 'The Solar System';
    $('#target-tagline').textContent = 'Eight planets, five dwarf planets, one star.';
    $('#target-blurb').textContent =
      'Distances are compressed by a power law so Mercury and Neptune fit in one frame, and radii by a square root so the Moon stays visible. Switch to true distance scale to see the real — enormous — spacing.';
    $('#target-announce').textContent = 'The Solar System. All eight planets, five dwarf planets, one star.';
    $('#target-stats').innerHTML = [
      ['Star', 'The Sun, 1.989 × 10³⁰ kg'],
      ['Planets', '8'],
      ['Dwarf planets', '5 (Pluto, Ceres, Eris, Haumea, Makemake)'],
      ['Small bodies', 'Vesta, and a few million siblings'],
      ['Age', '4.568 billion years'],
      ['Light to Neptune', '4 h 10 m'],
      ['Nearest star', 'Proxima Centauri, 4.24 ly'],
    ].map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
    $('#hud-target').textContent = 'SYSTEM';
    document.documentElement.style.setProperty('--solar', '#ffb84d');
    document.documentElement.style.setProperty('--solar-soft', '#ffd79a');
    return;
  }

  $('#target-type').textContent = body.type;
  $('#target-name').textContent = body.name;
  $('#target-tagline').textContent = body.tagline;
  $('#target-blurb').textContent = body.blurb;

  $('#target-announce').textContent = `${body.name}. ${body.type.split('·')[0].trim()}. ${body.tagline}`;

  const stats = [
    ['Diameter', body.diameter],
    ['Mass', body.massLabel],
    ['Gravity', body.gravityLabel],
    ['Mean temp', body.tempLabel],
    ['Day length', body.dayLabel],
    ['Orbital period', body.yearLabel],
    ['Known moons', String(body.moonCount)],
    ['Atmosphere', body.atmosphere],
  ];
  $('#target-stats').innerHTML = stats.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');

  // Same rule as the story page: palette[0] is a swatch colour, not a text
  // accent. accentFrom guarantees WCAG AA contrast for the target's hue.
  document.documentElement.style.setProperty('--solar', accentFrom(body.palette));
  document.documentElement.style.setProperty('--solar-soft', body.palette[2]);
  $('#hud-target').textContent = body.name.toUpperCase();
}

function step(direction) {
  const index = ORDER.indexOf(state.focus);
  const next = ORDER[(index + direction + ORDER.length) % ORDER.length];
  const button = $(`#picker-body button[data-target="${next}"]`);
  button?.scrollIntoView({ block: 'nearest' });
  selectTarget(next);
}

/* ══════════════════════════════════════════════════════════════════════════════
   HUD + labels
   ══════════════════════════════════════════════════════════════════════════════ */

let fpsTimer = 0;

function paintHud() {
  const camera = stage.camera;
  const target = flight.rig.target;
  const distance = camera.position.distanceTo(target);

  // Convert the camera's scene-space distance back into AU using the same
  // mapping the layout uses, so the readout means something in both modes.
  // The intro fly-in starts the camera outside the system, where the
  // compressed curve extrapolates to nonsense (285 AU); past Eris's aphelion
  // there is nothing left to be a range *to*, so say so.
  const rawAu = flight.compressed
    ? Math.pow(Math.max(0, distance - 6) / 10, 1 / 0.55)
    : distance / AU_UNITS;
  const au = Math.min(rawAu, MAX_SYSTEM_AU);
  $('#hud-range').textContent = rawAu > MAX_SYSTEM_AU
    ? 'outer system'
    : au < 0.01
      ? `${(au * 1.496e8).toFixed(0)} km`
      : `${au.toFixed(2)} AU`;

  const focus = flight.focusId;
  if (focus !== 'system') {
    const entry = flight.entries.get(focus);
    if (entry?.body?.period) {
      const speed = (2 * Math.PI * entry.body.a * 1.496e8) / (entry.body.period * 365.25 * 86400);
      $('#hud-speed').textContent = `${speed.toFixed(2)} km/s`;
    } else {
      $('#hud-speed').textContent = '—';
    }
  } else {
    $('#hud-speed').textContent = '—';
  }

  fpsTimer += 1;
  if (fpsTimer > 20) { fpsTimer = 0; $('#hud-fps').textContent = String(stage.fps); }
}

function paintLabels() {
  const layer = $('#label-layer');
  const labels = flight.projectLabels();
  const seen = new Set();

  for (const label of labels) {
    seen.add(label.id);
    let node = labelNodes.get(label.id);
    if (!node) {
      node = document.createElement('span');
      node.className = 'world-label';
      node.textContent = label.name;
      layer.appendChild(node);
      labelNodes.set(label.id, node);
    }
    const visible = state.labels && label.visible;
    node.classList.toggle('hidden', !visible);
    if (visible) node.style.transform = `translate(${label.x}px, ${label.y}px) translate(-50%, -140%)`;
  }

  for (const [id, node] of labelNodes) {
    if (!seen.has(id)) { node.remove(); labelNodes.delete(id); }
  }
}

/* ══════════════════════════════════════════════════════════════════════════════
   Wiring
   ══════════════════════════════════════════════════════════════════════════════ */

function wireUI() {
  $('#quality').addEventListener('change', (event) => stage.setQuality(event.target.value));

  $('#toggle-scale').addEventListener('change', (event) => {
    state.compressed = !event.target.checked;
    flight.setCompressed(state.compressed);
    $('#render-status').textContent = state.compressed
      ? 'Distances compressed (power law) so all eight planets fit.'
      : 'True distance scale. Neptune is 30× Earth’s orbit — zoom out to find it.';
    $('#render-status').classList.remove('done');
    setTimeout(() => $('#render-status').classList.add('done'), 4200);
  });

  $('#toggle-orbits').addEventListener('change', (event) => {
    state.orbits = event.target.checked;
    flight.orbitGroup.visible = state.orbits;
  });

  $('#toggle-labels').addEventListener('change', (event) => {
    state.labels = event.target.checked;
    if (!state.labels) $$('.world-label').forEach((n) => n.classList.add('hidden'));
  });

  $('#toggle-spin').addEventListener('change', (event) => {
    state.spin = event.target.checked;
    stage.setMotion(state.spin);
  });

  $('#btn-system').addEventListener('click', () => selectTarget('system'));
  $('#btn-prev').addEventListener('click', () => step(-1));
  $('#btn-next').addEventListener('click', () => step(1));

  addEventListener('keydown', (event) => {
    if (/input|select|textarea/i.test(document.activeElement.tagName)) return;
    if (event.key === 'ArrowRight') { event.preventDefault(); step(1); }
    else if (event.key === 'ArrowLeft') { event.preventDefault(); step(-1); }
    else if (event.key === 'Escape') selectTarget('system');
    else if (event.key === 'l' || event.key === 'L') {
      const toggle = $('#toggle-labels');
      toggle.checked = !toggle.checked;
      toggle.dispatchEvent(new Event('change'));
    }
  });

  addEventListener('resize', () => {
    stage.resize();
    labelNodes.forEach((node) => node.remove());
    labelNodes = new Map();
  });

  // Deep link: explore.html#mars
  const hash = location.hash.slice(1);
  if (hash && bodies[hash]) selectTarget(hash);
}

init();

registerServiceWorker();
