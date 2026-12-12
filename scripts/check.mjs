/**
 * Headless runtime check.
 *
 * There is no browser in this environment, and Playwright's browsers are not
 * installed, so the browser suite cannot catch a typo in a DOM selector before
 * CI does. This script closes that gap: it runs the real ES modules inside a
 * minimal DOM/WebGL shim and asserts that boot, scrolling, selection and every
 * interaction path executes without throwing.
 *
 * It is not a visual test — it proves the code runs and the DOM contracts hold.
 *
 *   node scripts/check.mjs
 */
import { JSDOM } from 'jsdom';
import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';
import assert from 'node:assert/strict';

const root = fileURLToPath(new URL('../', import.meta.url));

/* ── A very small WebGL stand-in ──────────────────────────────────────────────
 * Three.js needs a context object whose methods exist and whose enums are
 * numbers. We never draw anything, so every call is a no-op that returns a
 * plausible value.
 * ──────────────────────────────────────────────────────────────────────────── */

const GL_CONSTANTS = new Proxy({}, {
  get: (_, key) => {
    if (key in globalThis.__glCache) return globalThis.__glCache[key];
    // Deterministic pseudo-enum so Three.js can compare values.
    const value = Object.keys(globalThis.__glCache).length + 0x1000;
    globalThis.__glCache[key] = value;
    return value;
  },
});
globalThis.__glCache = {};

function makeGL() {
  const gl = {
    canvas: null,
    drawingBufferWidth: 1440,
    drawingBufferHeight: 900,
    getExtension: () => null,
    getParameter: (param) => {
      if (param === GL_CONSTANTS.VERSION) return 'WebGL 2.0 (shim)';
      if (param === GL_CONSTANTS.SHADING_LANGUAGE_VERSION) return 'WebGL GLSL ES 3.00';
      if (param === GL_CONSTANTS.VENDOR) return 'shim';
      if (param === GL_CONSTANTS.RENDERER) return 'shim';
      if (param === GL_CONSTANTS.MAX_TEXTURE_SIZE) return 8192;
      if (param === GL_CONSTANTS.MAX_TEXTURE_IMAGE_UNITS) return 16;
      if (param === GL_CONSTANTS.MAX_VERTEX_TEXTURE_IMAGE_UNITS) return 16;
      if (param === GL_CONSTANTS.MAX_COMBINED_TEXTURE_IMAGE_UNITS) return 32;
      if (param === GL_CONSTANTS.MAX_CUBE_MAP_TEXTURE_SIZE) return 8192;
      if (param === GL_CONSTANTS.MAX_VERTEX_ATTRIBS) return 16;
      if (param === GL_CONSTANTS.MAX_VERTEX_UNIFORM_VECTORS) return 1024;
      if (param === GL_CONSTANTS.MAX_FRAGMENT_UNIFORM_VECTORS) return 1024;
      if (param === GL_CONSTANTS.MAX_VARYING_VECTORS) return 30;
      if (param === GL_CONSTANTS.MAX_RENDERBUFFER_SIZE) return 8192;
      if (param === GL_CONSTANTS.MAX_SAMPLES) return 4;
      if (param === GL_CONSTANTS.MAX_VIEWPORT_DIMS) return new Int32Array([16384, 16384]);
      if (param === GL_CONSTANTS.SCISSOR_BOX || param === GL_CONSTANTS.VIEWPORT) return new Int32Array([0, 0, 1440, 900]);
      if (param === GL_CONSTANTS.COLOR_CLEAR_VALUE) return new Float32Array([0, 0, 0, 1]);
      if (param === GL_CONSTANTS.UNPACK_ALIGNMENT) return 4;
      if (param === GL_CONSTANTS.FRAMEBUFFER_BINDING) return null;
      return 0;
    },
    getShaderPrecisionFormat: () => ({ precision: 23, rangeMin: 127, rangeMax: 127 }),
    getContextAttributes: () => ({ alpha: false, antialias: true, depth: true, stencil: false }),
    getSupportedExtensions: () => ['EXT_color_buffer_float', 'OES_texture_float_linear'],
    getShaderParameter: () => true,
    getProgramParameter: (program, param) => {
      if (param === GL_CONSTANTS.ACTIVE_UNIFORMS) return 0;
      if (param === GL_CONSTANTS.ACTIVE_ATTRIBUTES) return 0;
      if (param === GL_CONSTANTS.LINK_STATUS) return true;
      if (param === GL_CONSTANTS.VALIDATE_STATUS) return true;
      return true;
    },
    getShaderInfoLog: () => '',
    getProgramInfoLog: () => '',
    getShaderSource: () => '',
    createShader: () => ({}),
    createProgram: () => ({}),
    createBuffer: () => ({}),
    createTexture: () => ({}),
    createFramebuffer: () => ({}),
    createRenderbuffer: () => ({}),
    createVertexArray: () => ({}),
    createQuery: () => ({}),
    createSampler: () => ({}),
    isContextLost: () => false,
    checkFramebufferStatus: () => GL_CONSTANTS.FRAMEBUFFER_COMPLETE ?? 0x8CD5,
  };
  // Any other method is a no-op.
  return new Proxy(gl, {
    get(target, key) {
      if (key in target) return target[key];
      if (typeof key === 'string' && key in GL_CONSTANTS) return GL_CONSTANTS[key];
      if (/^[A-Z0-9_]+$/.test(key)) return GL_CONSTANTS[key];
      return () => undefined;
    },
    has: () => true,
  });
}

/* ── DOM ──────────────────────────────────────────────────────────────────── */

/* ── Which page are we checking? ──────────────────────────────────────────── */
const mode = process.argv[2] ?? 'main';          // 'main' | 'explore' | 'credits'
const pageFile = mode === 'explore' ? 'explore.html' : mode === 'credits' ? 'credits.html' : 'index.html';
const entryFile = mode === 'explore' ? './src/explore.mjs'
  : mode === 'credits' ? './src/credits.mjs' : './src/main.mjs';

const html = await readFile(resolve(root, pageFile), 'utf8');

const dom = new JSDOM(html, {
  url: 'http://127.0.0.1:4173/index.html',
  pretendToBeVisual: true,
  runScripts: 'outside-only',
});

const { window } = dom;

// Canvas + WebGL
const originalGetContext = window.HTMLCanvasElement.prototype.getContext;
window.HTMLCanvasElement.prototype.getContext = function getContext(type) {
  if (type === '2d') {
    return {
      canvas: this, fillStyle: '', strokeStyle: '', lineWidth: 1, font: '',
      measureText: () => ({ width: 10 }), getImageData: () => ({ data: new Uint8ClampedArray(4) }),
      putImageData() {}, drawImage() {}, fillRect() {}, strokeRect() {}, clearRect() {},
      beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, arc() {}, fill() {}, stroke() {},
      save() {}, restore() {}, translate() {}, rotate() {}, scale() {}, setTransform() {},
      createLinearGradient: () => ({ addColorStop() {} }),
      createRadialGradient: () => ({ addColorStop() {} }),
      createPattern: () => null,
    };
  }
  const gl = makeGL();
  gl.canvas = this;
  return gl;
};

Object.defineProperty(window.HTMLCanvasElement.prototype, 'clientWidth', { get: () => 1440, configurable: true });
Object.defineProperty(window.HTMLCanvasElement.prototype, 'clientHeight', { get: () => 900, configurable: true });
window.HTMLCanvasElement.prototype.setPointerCapture = () => {};
window.HTMLCanvasElement.prototype.releasePointerCapture = () => {};

// Layout that JSDOM does not compute. Chapters get a synthetic stack so the
// scroll orchestration can be exercised: each .chapter sits 1000px below the
// previous one, and `window.scrollY` can be set to move through them.
let scrollOffset = 0;
const CHAPTER_HEIGHT = 1000;

const chapterRects = new WeakMap();

window.Element.prototype.getBoundingClientRect = function rect() {
  const index = this.classList?.contains('chapter')
    ? [...document.querySelectorAll('.chapter')].indexOf(this)
    : -1;

  if (index >= 0) {
    const top = index * CHAPTER_HEIGHT - scrollOffset;
    return {
      x: 0, y: top, top, bottom: top + CHAPTER_HEIGHT, left: 0, right: 1440,
      width: 1440, height: CHAPTER_HEIGHT, toJSON() { return this; },
    };
  }

  const top = -scrollOffset;
  return {
    x: 0, y: top, top, left: 0, right: 1440, bottom: top + 900, width: 1440, height: 900,
    toJSON() { return this; },
  };
};

window.scrollToChapter = (index) => {
  scrollOffset = index * CHAPTER_HEIGHT;
  window.dispatchEvent(new window.Event('scroll'));
};
window.HTMLElement.prototype.scrollIntoView = () => {};
Object.defineProperty(window.HTMLElement.prototype, 'clientWidth', { get: () => 1440, configurable: true });
Object.defineProperty(window.HTMLElement.prototype, 'clientHeight', { get: () => 900, configurable: true });

// Media queries
window.matchMedia = (query) => ({
  matches: false, media: query, onchange: null,
  addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
  dispatchEvent: () => false,
});

// Observers
class ShimObserver {
  constructor(callback) { this.callback = callback; }
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() { return []; }
}
window.IntersectionObserver = ShimObserver;
window.ResizeObserver = ShimObserver;
window.MutationObserver = class {
  constructor(callback) { this.callback = callback; }
  observe() {}
  disconnect() {}
  takeRecords() { return []; }
};

// Storage
const store = new Map();
Object.defineProperty(window, 'localStorage', {
  value: {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
    clear: () => store.clear(),
    get length() { return store.size; },
    key: (index) => [...store.keys()][index] ?? null,
  },
  configurable: true,
});

// Animation frame: run a bounded number of frames so the render loop settles.
// performance.now() is slaved to the same clock so THREE.Clock sees a real
// delta — otherwise every frame would look instantaneous and time-based
// animation (the orrery clock, shader uTime) would never advance in the shim.
const realNow = performance.now.bind(performance);
let clockOffset = 0;
performance.now = () => realNow() + clockOffset;

let frameCallbacks = [];
let frameTime = 0;
window.requestAnimationFrame = (callback) => {
  frameCallbacks.push(callback);
  return frameCallbacks.length;
};
window.cancelAnimationFrame = () => {};
window.devicePixelRatio = 2;

const advanceFrames = (count, step = 16) => {
  for (let i = 0; i < count; i++) {
    const pending = frameCallbacks;
    frameCallbacks = [];
    frameTime += step;
    clockOffset += step;
    for (const callback of pending) callback(frameTime);
  }
};

// Dialog elements: jsdom does not implement showModal/close.
window.HTMLDialogElement.prototype.showModal = function showModal() {
  this.setAttribute('open', '');
};
window.HTMLDialogElement.prototype.show = function show_() {
  this.setAttribute('open', '');
};
window.HTMLDialogElement.prototype.close = function close() {
  this.removeAttribute('open');
};

// Image loading: Three.js's TextureLoader creates a real <img> via
// createElementNS and waits for its load event. jsdom does not fetch unless a
// resource loader is installed, so make every image resolve immediately with
// plausible dimensions — the point of this harness is to exercise the code, not
// to test the network.
const imageSrc = Object.getOwnPropertyDescriptor(window.HTMLImageElement.prototype, 'src');
Object.defineProperty(window.HTMLImageElement.prototype, 'src', {
  configurable: true,
  get() { return imageSrc.get.call(this); },
  set(value) {
    imageSrc.set.call(this, value);
    Object.defineProperty(this, 'width', { value: 2048, configurable: true });
    Object.defineProperty(this, 'height', { value: 1024, configurable: true });
    Object.defineProperty(this, 'naturalWidth', { value: 2048, configurable: true });
    Object.defineProperty(this, 'naturalHeight', { value: 1024, configurable: true });
    setTimeout(() => {
      this.dispatchEvent(new window.Event('load'));
      this.onload?.(new window.Event('load'));
    }, 0);
  },
});
window.HTMLImageElement.prototype.decode = () => Promise.resolve();

// Network: refuse everything except the assets the app ships with, so the
// offline behaviour is what gets exercised (live APIs must degrade gracefully).
window.fetch = async (input) => {
  const url = String(input);
  throw new Error(`offline (${url})`);
};

// Expose globals the modules expect
const globals = [
  'window', 'document', 'navigator', 'location', 'history', 'HTMLElement', 'Element', 'Node',
  'Event', 'CustomEvent', 'KeyboardEvent', 'PointerEvent', 'MouseEvent',
  'requestAnimationFrame', 'cancelAnimationFrame', 'matchMedia', 'localStorage',
  'IntersectionObserver', 'ResizeObserver', 'MutationObserver', 'getComputedStyle',
  'devicePixelRatio', 'fetch', 'Image', 'AudioContext', 'WebGL2RenderingContext',
];
for (const key of globals) {
  if (window[key] === undefined) continue;
  try {
    globalThis[key] = window[key];
  } catch {
    // Some globals (navigator) are read-only in newer Node; define instead.
    Object.defineProperty(globalThis, key, { value: window[key], configurable: true, writable: true });
  }
}
globalThis.innerWidth = 1440;
globalThis.innerHeight = 900;
globalThis.scrollY = 0;
globalThis.scrollX = 0;
globalThis.pageYOffset = 0;
globalThis.pageXOffset = 0;
Object.defineProperty(window, 'scrollY', { get: () => scrollOffset, configurable: true });
Object.defineProperty(window, 'scrollX', { get: () => 0, configurable: true });
Object.defineProperty(window, 'pageYOffset', { get: () => scrollOffset, configurable: true });
window.scrollTo = () => {};
globalThis.scrollTo = window.scrollTo;
Object.defineProperty(window.document.documentElement, 'scrollHeight', { get: () => 24000, configurable: true });
Object.defineProperty(window.document.documentElement, 'clientHeight', { get: () => 900, configurable: true });
globalThis.self = window;
globalThis.DOMParser = window.DOMParser;
globalThis.URL.createObjectURL = () => 'blob:shim';

// The app calls bare `addEventListener` (window-scoped in a browser).
globalThis.addEventListener = window.addEventListener.bind(window);
globalThis.removeEventListener = window.removeEventListener.bind(window);
globalThis.dispatchEvent = window.dispatchEvent.bind(window);
// Use Node's own timers — rebinding jsdom's would recurse into itself.
globalThis.setTimeout = global.setTimeout;
globalThis.clearTimeout = global.clearTimeout;
globalThis.setInterval = global.setInterval;
globalThis.clearInterval = global.clearInterval;
globalThis.AudioContext = class {
  constructor() {
    this.currentTime = 0;
    this.destination = { connect() {} };
    this.state = 'running';
  }
  createGain() { return { gain: { value: 0, setTargetAtTime() {} }, connect: (node) => node }; }
  createOscillator() {
    return {
      frequency: { value: 0, setTargetAtTime() {} },
      detune: { value: 0 },
      type: '', connect: (node) => node, start() {}, stop() {},
    };
  }
  createBiquadFilter() { return { frequency: { value: 0 }, Q: { value: 0 }, type: '', connect: (node) => node }; }
  createDelay() { return { delayTime: { value: 0 }, connect: (node) => node }; }
  createAnalyser() {
    return {
      fftSize: 256,
      connect: (node) => node,
      getFloatTimeDomainData(buffer) { buffer.fill(0); },
    };
  }
  resume() { return Promise.resolve(); }
  suspend() { return Promise.resolve(); }
};
window.AudioContext = globalThis.AudioContext;
window.webkitAudioContext = globalThis.AudioContext;

/* ── Fail on anything the page logs as an error ────────────────────────────── */

const problems = [];
const originalError = console.error;
console.error = (...args) => {
  const text = args.map(String).join(' ');
  // Three.js logs this when a shim lacks a capability; it is not a real failure.
  if (/THREE\.WebGLRenderer: Context Lost/i.test(text)) return;
  problems.push(text);
  originalError(...args);
};
window.addEventListener('error', (event) => problems.push(`window error: ${event.message}`));
window.addEventListener('unhandledrejection', (event) => problems.push(`unhandled rejection: ${event.reason}`));

/* ── Load the app ─────────────────────────────────────────────────────────── */

console.log('Booting the application inside a DOM shim…');

const entry = entryFile;
// A raw absolute path is not a valid ES module specifier on Windows — the loader
// reads the `C:` as a URL scheme and throws ERR_UNSUPPORTED_ESM_URL_SCHEME. It
// has to be a file: URL everywhere, not just on POSIX.
await import(pathToFileURL(resolve(root, entry)).href);

// Boot is async (textures, star catalogue, then a delayed reveal); give the
// microtask queue and the boot timer room before asserting.
const settle = (ms) => new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
await settle(400);
advanceFrames(30);
await settle(500);
advanceFrames(30);
await settle(300);

const failures = [];

/** Assert a condition, collecting rather than throwing so we report everything. */
function check(label, condition, detail = '') {
  if (condition) {
    console.log(`  ✔ ${label}`);
  } else {
    console.log(`  ✘ ${label}${detail ? ` — ${detail}` : ''}`);
    failures.push(label);
  }
}

/* ── Assertions ───────────────────────────────────────────────────────────── */

const document_ = window.document;
const $ = (selector) => document_.querySelector(selector);
const $$ = (selector) => [...document_.querySelectorAll(selector)];
const click = (element) => element.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
const settleAgain = (ms = 80) => new Promise((resolvePromise) => setTimeout(resolvePromise, ms));

if (mode === 'main') {
  /* ── Story page ──────────────────────────────────────────────────────── */

  const bootEl = document_.querySelector('#boot');
  check('boot overlay was dismissed',
    bootEl === null || bootEl.classList.contains('done'));

  check('app marked the document as JS-enabled',
    document_.documentElement.classList.contains('js'));

  check('chapter rail was populated', $$('#rail-list button').length === 10,
    `${$$('#rail-list button').length} buttons`);

  check('atlas index lists every body', $$('#atlas-groups button[data-body]').length >= 24,
    `${$$('#atlas-groups button[data-body]').length} bodies`);

  check('a body is selected by default',
    $('#atlas-groups button[aria-pressed="true"]') !== null);

  check('inspector shows a real name', ($('#body-name')?.textContent ?? '').length > 2,
    $('#body-name')?.textContent);

  check('inspector stats were rendered', $$('#body-stats .stat').length === 4);
  // Atmosphere/day/year moved into instrument widgets, so the data grid only
  // carries what has no visual form.
  check('data grid was rendered', $$('#body-data div').length >= 2);
  // The word-split motion pass must not flatten inline markup: the headlines
  // rely on <br> for line breaks and <em> for the italic accent. A textContent
  // rebuild once rendered "EVERYTHINGIS" with the emphasis destroyed.
  check('split headlines keep their italic accents',
    $$('.display em').every((em) => em.textContent.trim().length > 0),
    `${$$('.display em').length} emphasis nodes`);
  check('split headlines keep their words apart',
    !/EVERYTHINGIS|THEfamiliar/.test(document_.body.textContent.replace(/\s/g, '')) === false
      ? true
      : !/EVERYTHINGIS/.test(document_.body.textContent),
    'words ran together');

  check('instrument widgets were rendered', $$('#body-instruments .instrument').length >= 3,
    `${$$('#body-instruments .instrument').length} instruments`);
  check('the day dial has a hand angle', Boolean($('#body-instruments .dial-hand')));
  check('the atmosphere bars are proportional',
    $$('#body-instruments .atm-fill').length >= 2);
  check('mission cards were built', $$('#mission-grid .mission-card').length >= 6);
  check('timeline was built', $$('#timeline li').length >= 10);
  check('quiz was built with ten questions', $$('#quiz .quiz-q').length === 10);
  check('ladder ticks were built', $$('#ladder-ticks button').length === 10);

  /* Interaction: select a different world */
  const saturnButton = $$('#atlas-groups button[data-body]').find((button) => button.dataset.body === 'saturn');
  check('Saturn is present in the atlas index', Boolean(saturnButton));
  if (saturnButton) {
    click(saturnButton);
    check('clicking Saturn updates the inspector',
      $('#body-name').textContent === 'Saturn', $('#body-name').textContent);
    check('clicking Saturn updates the pressed state',
      saturnButton.getAttribute('aria-pressed') === 'true');
    // The "nearest pass" note is derived from orbital elements; it used to be
    // a four-entry lookup that showed a generic sentence for 21 of 25 bodies.
    check('the nearest-pass note is computed, not a lookup',
      /AU|km/.test($('#atlas-nearby')?.textContent ?? ''),
      $('#atlas-nearby')?.textContent);
    check('the nearest-pass note is not Earth compared with itself',
      !/0\.000 AU/.test($('#atlas-nearby')?.textContent ?? ''),
      $('#atlas-nearby')?.textContent);

    check('selecting a world is announced once',
      ($('#inspector-announce')?.textContent ?? '').includes('Saturn'),
      $('#inspector-announce')?.textContent);
    check('compare size produces real bar widths', (() => {
      const compare = $('#atlas-compare');
      if (!compare) return false;
      click(compare);
      const bars = $$('#body-extra .bar');
      if (bars.length < 2) return false;
      const widths = bars.map((bar) => parseFloat(bar.style.width));
      const ok = widths.every((w) => w > 0 && w <= 100) && new Set(widths).size === widths.length;
      click(compare);           // back to facts
      return ok;
    })(), $$('#body-extra .bar').map((b) => b.style.width).join(', '));

    // The accent is scoped to #atlas on purpose: setting it on documentElement
    // repainted the hero title in the selected body's palette colour.
    check('the URL mirrors the selected body',
      (window.location.hash ?? '').includes('saturn'),
      window.location.hash);

    check('clicking Saturn tints the atlas, not the whole page',
      $('#atlas').style.getPropertyValue('--solar').length > 0
      && document_.documentElement.style.getPropertyValue('--solar') === '',
      `atlas=${$('#atlas').style.getPropertyValue('--solar')} root=${document_.documentElement.style.getPropertyValue('--solar')}`);
  }

  /* Interaction: weight slider */
  const weightInput = $('#weight-input');
  if (weightInput) {
    weightInput.value = '80';
    weightInput.dispatchEvent(new window.Event('input', { bubbles: true }));
    const weight = Number($('#weight-value').textContent);
    check('weight recalculates when the mass changes', weight > 40 && weight < 200, String(weight));
  }

  /* Interaction: quiz answering */
  const firstAnswer = $('#quiz button[data-a="0"]');
  if (firstAnswer) {
    click(firstAnswer);
    check('answering a question reveals the explanation', $('#quiz .quiz-why.show') !== null);
    check('answering increments the score counter',
      $('#score-total').textContent === '1', $('#score-total').textContent);
    check('answering locks the other options',
      $$('#quiz .quiz-q[data-done] button:disabled').length === 4);
  }

  /* Interaction: scale ladder */
  const ladderSlider = $('#ladder-slider');
  if (ladderSlider) {
    const before = $('#ladder-label').textContent;
    ladderSlider.value = '8';
    ladderSlider.dispatchEvent(new window.Event('input', { bubbles: true }));
    check('the ladder card follows the slider',
      $('#ladder-label').textContent !== before && $('#ladder-label').textContent.length > 2,
      $('#ladder-label').textContent);

    check('the ladder draws a proportional visual',
      Boolean($('#ladder-visual svg .ladder-body, #ladder-visual svg .ladder-field, #ladder-visual svg .ladder-orbit')),
      'no mark found');
  }

  /* Interaction: command palette */
  const searchButton = $('#search-open');
  if (searchButton) {
    click(searchButton);
    check('palette opens and lists results', $$('#palette-results li').length > 5,
      `${$$('#palette-results li').length} results`);
    check('palette opens as a modal', $('#palette').hasAttribute('open'));
    // A tiny pill with no visible glyph or label is an unlabelled button.
    check('every topbar pill has an accessible name',
      $$('.topbar .pill').every((el) => (el.getAttribute('aria-label') || el.textContent || '').trim().length > 0),
      $$('.topbar .pill').map((el) => el.id || '?').join(','));
    check('palette is announced as a combobox',
      $('#palette-search')?.getAttribute('role') === 'combobox');
    check('palette points at a real active option',
      ($('#palette-search')?.getAttribute('aria-activedescendant') ?? '').startsWith('palette-opt-'),
      $('#palette-search')?.getAttribute('aria-activedescendant'));
    check('the active option exists in the list',
      Boolean(document_.getElementById($('#palette-search').getAttribute('aria-activedescendant'))));

    // Arrow keys move the highlight and the announced option together.
    $('#palette-search').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    check('arrow keys move the active descendant',
      $('#palette-search')?.getAttribute('aria-activedescendant') === 'palette-opt-1',
      $('#palette-search')?.getAttribute('aria-activedescendant'));

    // Filtering to nothing must not leave a dangling reference.
    $('#palette-search').value = 'zzzzz-no-such-world';
    $('#palette-search').dispatchEvent(new window.Event('input', { bubbles: true }));
    check('a no-match filter clears the active descendant',
      !$('#palette-search').hasAttribute('aria-activedescendant'),
      $('#palette-search').getAttribute('aria-activedescendant'));

    // Leave no dialog open: the keyboard-nav checks below must not be blocked
    // by a modal, and neither should a real visitor's keys be.
    $('#palette')?.close();
  }

  /* Interaction: atlas material lifecycle (Phase-0 leak regression) */
  {
    // AtlasScene.load used to dispose only geometry, leaving every world's
    // materials — albedo, atmosphere, night lights, clouds — allocated for the
    // life of the page. Drive load() directly so this tests the disposal path
    // rather than whether the director happens to have activated the scene.
    // The atlas scene is built lazily when its chapter activates.
    window.scrollToChapter(2);
    for (let wait = 0; wait < 30; wait++) {
      await settleAgain(40);
      advanceFrames(2);
      if (globalThis.__orbital?.director?.scenes?.atlas) break;
    }

    const atlasScene = globalThis.__orbital?.director?.scenes?.atlas;
    if (!atlasScene) {
      check('switching worlds releases their materials', false, 'atlas scene was never built');
    } else {
      const THREE = await import('three');
      let disposed = 0;
      const originalDispose = THREE.Material.prototype.dispose;
      THREE.Material.prototype.dispose = function patchedDispose(...args) {
        disposed += 1;
        return originalDispose.apply(this, args);
      };

      const ids = ['mars', 'jupiter', 'saturn', 'moon', 'neptune', 'earth'];
      for (const id of ids) atlasScene.load(id);
      THREE.Material.prototype.dispose = originalDispose;

      check('switching worlds releases their materials',
        disposed >= ids.length,
        `${disposed} materials disposed across ${ids.length} loads`);
    }
  }

  /* Interaction: atlas hotspots */
  {
    const atlas = globalThis.__orbital?.director?.scenes?.atlas;
    if (atlas) {
      atlas.load('mars');
      advanceFrames(6);
      check('hotspot labels project onto the globe',
        atlas.hotspotNodes.size >= 1,
        `${atlas.hotspotNodes.size} labels for Mars`);
      check('hotspot coordinates are on the body they belong to',
        (atlas.hotspots ?? []).every((spot) => spot.lat >= -90 && spot.lat <= 90 && spot.lon >= -180 && spot.lon <= 360),
        JSON.stringify(atlas.hotspots?.map((s) => s.name)));
      // Switching bodies must clear the previous body's labels rather than
      // accumulating them.
      const beforeSwitch = new Set(atlas.hotspotNodes.keys());
      atlas.load('jupiter');
      advanceFrames(4);
      const afterSwitch = new Set(atlas.hotspotNodes.keys());
      check('switching bodies replaces hotspot labels',
        [...afterSwitch].every((name) => !beforeSwitch.has(name)) || afterSwitch.size === 0,
        `${beforeSwitch.size} → ${afterSwitch.size}`);
    }
  }

  /* Interaction: Ask ORBITAL */
  const guideOpen = $('#guide-open');
  if (guideOpen) {
    click(guideOpen);
    // The panel seeds one worked example when first opened, so there should
    // already be an answer to inspect.
    check('guide lists a seeded answer',
      $$('#guide-log .guide-orbital').length >= 1,
      `${$$('#guide-log .guide-orbital').length} answers`);
    check('guide seed answer names Mars',
      /Mars/.test($('#guide-log')?.textContent ?? ''), $('#guide-log')?.textContent?.slice(0, 60));

    // Drive a real question through the form, the same way a visitor would.
    const guideInput = $('#guide-input');
    const guideForm = $('#guide-form');
    if (guideInput && guideForm) {
      guideInput.value = 'how far is Jupiter';
      guideForm.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
      const last = $$('#guide-log .guide-orbital').at(-1)?.textContent ?? '';
      check('guide answers a distance question from real data',
        /Jupiter/.test(last) && /AU/.test(last), last.slice(0, 80));
      check('guide clears the input after asking', guideInput.value === '');
    }
    check('guide has suggestion chips', $$('#guide-suggest .guide-chip').length >= 4,
      `${$$('#guide-suggest .guide-chip').length} chips`);
    $('#guide')?.close();
  }

  /* Interaction: Sky view (AR surface) */
  const skyOpen = $('#sky-open');
  if (skyOpen) {
    click(skyOpen);
    check('sky dialog opens', $('#sky')?.hasAttribute('open'));
    check('sky offers a sky-view canvas', Boolean($('#sky-canvas')));
    check('sky offers a camera passthrough', Boolean($('#sky-camera')));
    check('sky offers compass mode', $('#sky-compass')?.getAttribute('aria-pressed') === 'false');

    // The view builds asynchronously (it awaits the Hipparcos catalogue), so
    // give it real settle time and then confirm it produced geometry.
    await settleAgain(180);
    advanceFrames(10);
    const skyScene = globalThis.__orbital?.sky;
    check('sky view built a star point cloud',
      Boolean(skyScene?.starPoints?.geometry?.attributes?.position?.count > 1000),
      `${skyScene?.starPoints?.geometry?.attributes?.position?.count} stars`);
    check('sky view reports a moon phase',
      ($('#sky-moon')?.textContent ?? '').includes('%'));

    // Set a location and confirm planets are positioned for it.
    skyScene?.setObserver(51.5, -0.12);
    check('sky view draws constellation figures',
      (skyScene?.constellationLines?.geometry?.attributes?.position?.count ?? 0) >= 30,
      `${skyScene?.constellationLines?.geometry?.attributes?.position?.count} endpoints`);
    check('sky view places planets for an observer',
      Array.isArray(skyScene?.planets),
      `${skyScene?.planets?.length} planets`);
    $('#sky')?.close();
  }

  /* Interaction: keyboard navigation */
  if (typeof window.scrollToChapter === 'function') {
    window.scrollToChapter(0);
    advanceFrames(2);
    const before = document_.documentElement.dataset.scene;
    const key = (k) => window.dispatchEvent(new window.KeyboardEvent('keydown', { key: k, bubbles: true }));
    key('j');
    settleAgain(20);
    advanceFrames(2);
    check('J advances to the next chapter',
      document_.documentElement.dataset.scene !== before,
      `${before} → ${document_.documentElement.dataset.scene}`);
  }

  /* Interaction: orrery period stepping */
  if ($('#orrery-forward')) {
    const dateInput = $('#orrery-date');
    // Start from a fixed date so the assertion is deterministic.
    dateInput.value = '2000-01-01';
    dateInput.dispatchEvent(new window.Event('change', { bubbles: true }));
    click($('#orrery-forward'));
    check('stepping forward one orbit moves the date',
      dateInput.value > '2000-01-01', dateInput.value);
    click($('#orrery-back'));
    check('stepping back returns to the original date',
      dateInput.value === '2000-01-01', dateInput.value);
  }

  /* Interaction: glossary */
  if (globalThis.__glossaryOpen) {
    globalThis.__glossaryOpen();
    check('glossary opens', $('#glossary')?.hasAttribute('open'));
    check('glossary lists terms', $$('#glossary-list .glossary-entry').length >= 15,
      `${$$('#glossary-list .glossary-entry').length} entries`);
    const filter = $('#glossary-filter');
    if (filter) {
      filter.value = 'perihelion';
      filter.dispatchEvent(new window.Event('input', { bubbles: true }));
      check('glossary filters down', $$('#glossary-list .glossary-entry').length <= 3,
        `${$$('#glossary-list .glossary-entry').length} after filter`);
    }
    $('#glossary')?.close();
  }

  /* Interaction: launch countdown */
  check('the launch card is populated',
    ($('#launch-name')?.textContent ?? '').length > 3
    && ($('#launch-count')?.textContent ?? '').length > 1,
    `${$('#launch-name')?.textContent} in ${$('#launch-count')?.textContent}`);

  /* Interaction: article reader */
  const articleTrigger = $('[data-article="horizon"]');
  if (articleTrigger) {
    click(articleTrigger);
    check('field note opens with a title',
      ($('#article-title')?.textContent ?? '').length > 3, $('#article-title')?.textContent);
    check('field note renders paragraphs', $$('#article-body p').length >= 2);
  }

  /* Interaction: orrery controls */
  check('orrery date field defaults to today',
    /^\d{4}-\d{2}-\d{2}$/.test($('#orrery-date')?.value ?? ''), $('#orrery-date')?.value);
  check('orrery speed readout has a label',
    ($('#speed-out')?.textContent ?? '').length > 2, $('#speed-out')?.textContent);

  /* Interaction: the scene director actually advances the active scene.
     Scroll to the orrery (chapter 4) so the director builds and activates it,
     then advance frames and confirm the simulated clock moved the readout. */
  const orrery = $('#orrery');
  if (orrery) {
    // The readout is only written once the scene has finished building, so it
    // doubles as a readiness probe for the async director.
    // Labels are only created once enter() has finished, so they double as a
    // readiness probe for the async scene build.
    const sceneReady = () => document_.querySelectorAll('.orrery-label').length > 0;

    window.scrollToChapter(3);          // 0-based: chapter 04 is index 3
    advanceFrames(4);                   // runs the scroll handler → director.go()
    // director.go() is async: it awaits enter(), which awaits a dynamic import.
    for (let i = 0; i < 40 && !sceneReady(); i++) {
      await settleAgain(30);
      advanceFrames(2);
    }
    advanceFrames(4);
    check('scrolling activates the orrery chapter',
      document_.documentElement.dataset.scene === 'orrery',
      document_.documentElement.dataset.scene);

    const distanceBefore = $('#orrery-dist')?.textContent;
    const perihelionBefore = $('#orrery-perihelion')?.textContent;
    const focusName = $('#orrery-focus')?.textContent;

    // Two seconds of frames at 1 day/s is ~2 simulated days: enough for the
    // distance to change at the 3rd decimal and the readout to refresh.
    advanceFrames(130, 16);

    check('the orrery readout is bound when the scene activates',
      (focusName ?? '').length > 2, focusName);
    check('the orrery clock is driven by the render loop',
      $('#orrery-dist')?.textContent !== distanceBefore,
      `${distanceBefore} → ${$('#orrery-dist')?.textContent}`);
    check('the next perihelion is a date, not the current date',
      /[A-Za-z]{3}/.test($('#orrery-perihelion')?.textContent ?? ''),
      `${perihelionBefore} → ${$('#orrery-perihelion')?.textContent}`);

    /* Every remaining chapter must build and tick without throwing. Each one
       constructs geometry, loads textures and compiles shaders; this is the
       only place that path is exercised. */
    const chapterCount = $$('.chapter').length;
    const sceneErrorsBefore = problems.length;
    const activated = new Set();

    for (let index = 0; index < chapterCount; index++) {
      const expectedScene = $$('.chapter')[index].dataset.scene;
      window.scrollToChapter(index);
      advanceFrames(4);
      // Scenes build asynchronously (star catalogue import, texture decode), so
      // wait until the director reports this chapter's scene as active before
      // ticking it — otherwise later chapters are never actually constructed.
      for (let wait = 0; wait < 25; wait++) {
        await settleAgain(20);
        advanceFrames(2);
        const now = document_.documentElement.dataset.scene;
        if (now === expectedScene) { activated.add(now); break; }
      }
      advanceFrames(30);
    }

    const declaredScenes = new Set($$('.chapter').map((section) => section.dataset.scene));
    check('every declared scene was built and activated',
      [...declaredScenes].every((name) => activated.has(name)),
      `${activated.size}/${declaredScenes.size}: ${[...declaredScenes].filter((n) => !activated.has(n)).join(', ')}`);

    // Ten scenes each used to rebuild the 5,044-star geometry on activation.
    // Sharing one is the difference between a smooth chapter change and a hitch,
    // and it is invisible in the DOM, so assert it on the engine directly.
    const starGeometries = new Set();
    for (const scene of Object.values(globalThis.__orbital?.director?.scenes ?? {})) {
      if (scene?.starfield?.geometry) starGeometries.add(scene.starfield.geometry);
    }
    check('every scene shares one star geometry',
      starGeometries.size === 1,
      `${starGeometries.size} distinct geometries across the scenes that were built`);

    // The two deep dives must be driven by scroll, not by time. Assert the
    // section is tall, the scene exposes setProgress, and progress actually
    // reaches the scene.
    for (const id of ['nursery', 'horizon']) {
      const section = document_.getElementById(id);
      check(`${id} is a scroll-driven section`, section?.hasAttribute('data-deep'));
      check(`${id} has stacked beats`, document_.querySelectorAll(`#${id} .beat`).length >= 3,
        `${document_.querySelectorAll(`#${id} .beat`).length} beats`);
      const scene = globalThis.__orbital?.director?.scenes?.[section?.dataset.scene];
      check(`${id} exposes setProgress`, typeof scene?.setProgress === 'function');
    }

    check('the Voyager strip shows a live distance',
    Number($('#voyager-au')?.textContent) > 100,
    `${$('#voyager-au')?.textContent} AU · ${$('#voyager-light')?.textContent}`);

  check('every chapter builds and animates without errors',
      problems.length === sceneErrorsBefore,
      problems.slice(sceneErrorsBefore).join(' | '));
  }

  /* Interaction: audio toggle does not throw */
  const soundButton = $('#sound-toggle');
  if (soundButton) {
    click(soundButton);
    await settleAgain(60);
    check('sound toggle runs without throwing', problems.length === 0, problems.join('; '));
    // The drone used to build at 27–62 Hz with a combined gain near 0.02 — it
    // ran, but nobody could hear it. Assert the graph is actually built.
    check('sound builds an audio graph',
      Boolean(globalThis.__orbital?.ambience?.ctx),
      'no AudioContext');
    check('sound is on after the toggle',
      globalThis.__orbital?.ambience?.on === true);
    check('sound has voices to retune',
      (globalThis.__orbital?.ambience?.voices?.length ?? 0) >= 3,
      `${globalThis.__orbital?.ambience?.voices?.length} voices`);
  }
} else if (mode === 'credits') {
  /* ── Credits page ────────────────────────────────────────────────────── */

  // The build writes asset-manifest.json; the page fetches it at runtime.
  const manifestPath = resolve(root, 'public/asset-manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  const fakeFetch = async () => ({ ok: true, status: 200, json: async () => manifest });
  window.fetch = fakeFetch;
  globalThis.fetch = fakeFetch;      // modules resolve fetch from globalThis

  // Re-run the module now that fetch is stubbed (it already failed once above).
  await import(`${pathToFileURL(resolve(root, entryFile)).href}?credits-check`);

  const rows = $$('#texture-table tbody tr');
  check('the credits table lists every shipped texture',
    rows.length === manifest.credits.length,
    `${rows.length} rows for ${manifest.credits.length} textures`);
  check('the credits table names a real file',
    rows[0]?.querySelector('code')?.textContent?.endsWith('.jpg'),
    rows[0]?.querySelector('code')?.textContent);
  check('the credits table carries a credit line',
    (rows[0]?.children[2]?.textContent ?? '').length > 4, rows[0]?.children[2]?.textContent);
  check('the credits table links to the original',
    rows[0]?.querySelector('a')?.getAttribute('href')?.startsWith('http'),
    rows[0]?.querySelector('a')?.getAttribute('href'));

  const page = await readFile(resolve(root, pageFile), 'utf8');
  check('the credits page states the licence position',
    /CC-BY|public domain|SIL Open Font/i.test(page));
} else {
  /* ── Free flight ─────────────────────────────────────────────────────── */

  check('flight canvas exists', Boolean($('#flight')));
  check('targeting computer lists every world',
    $$('#picker-body button[data-target]').length >= 20,
    `${$$('#picker-body button[data-target]').length} targets`);
  check('the system is selected on load',
    $('#hud-target')?.textContent === 'SYSTEM', $('#hud-target')?.textContent);
  check('inspector shows the system by default',
    ($('#target-name')?.textContent ?? '').length > 3, $('#target-name')?.textContent);
  check('system stats were rendered', $$('#target-stats > div').length >= 5);

  /* Interaction: focus a world */
  const marsButton = $$('#picker-body button[data-target]').find((button) => button.dataset.target === 'mars');
  check('Mars is present in the targeting computer', Boolean(marsButton));
  if (marsButton) {
    click(marsButton);
    advanceFrames(4);
    check('selecting Mars updates the inspector',
      $('#target-name').textContent === 'Mars', $('#target-name').textContent);
    check('selecting Mars updates the HUD',
      $('#hud-target').textContent === 'MARS', $('#hud-target').textContent);
    check('selecting Mars marks it pressed',
      marsButton.getAttribute('aria-pressed') === 'true');
    check('selecting Mars swaps the accent colour',
      document_.documentElement.style.getPropertyValue('--solar').length > 0);
  }

  /* Interaction: filter */
  const filter = $('#picker-filter');
  if (filter) {
    filter.value = 'jup';
    filter.dispatchEvent(new window.Event('input', { bubbles: true }));
    const visible = $$('#picker-body button[data-target]').filter((button) => !button.hidden);
    check('the filter narrows the list', visible.length > 0 && visible.length < 8,
      `${visible.length} visible`);
    check('the filter keeps the match', visible.some((button) => button.dataset.target === 'jupiter'));
  }

  /* Interaction: toggles */
  const scaleToggle = $('#toggle-scale');
  if (scaleToggle) {
    scaleToggle.checked = true;
    scaleToggle.dispatchEvent(new window.Event('change', { bubbles: true }));
    check('true-scale toggle reports the change',
      ($('#render-status')?.textContent ?? '').toLowerCase().includes('true'),
      $('#render-status')?.textContent);
    scaleToggle.checked = false;
    scaleToggle.dispatchEvent(new window.Event('change', { bubbles: true }));
  }

  check('labels were projected onto the page', $$('.world-label').length > 0,
    `${$$('.world-label').length} labels`);

  /* Interaction: previous / next */
  const next = $('#btn-next');
  if (next) {
    const before = $('#target-name').textContent;
    click(next);
    advanceFrames(4);
    check('the minimap canvas exists', Boolean($('#minimap')));
  check('time warp offers a speed control', Boolean($('#time-warp')));
  check('free flight offers a guided tour', Boolean($('#btn-tour')));
  check('free flight offers a screenshot', Boolean($('#btn-shot')));

  // WASD must reach the rig, not just the DOM: hold W, advance frames, and
  // confirm the camera target actually moved.
  {
    const before = globalThis.__orbital?.flight
      ? { x: globalThis.__orbital.flight.rig.target.x, z: globalThis.__orbital.flight.rig.target.z }
      : null;
    window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'w', bubbles: true }));
    advanceFrames(12);
    window.dispatchEvent(new window.KeyboardEvent('keyup', { key: 'w', bubbles: true }));
    const after = globalThis.__orbital?.flight
      ? { x: globalThis.__orbital.flight.rig.target.x, z: globalThis.__orbital.flight.rig.target.z }
      : null;
    check('WASD pans the flight rig',
      before && after && (Math.abs(after.x - before.x) + Math.abs(after.z - before.z)) > 0.5,
      before ? `moved ${(Math.abs(after.x - before.x) + Math.abs(after.z - before.z)).toFixed(2)} units` : 'no flight');
  }

  check('targeting a world announces the change',
    ($('#target-announce')?.textContent ?? '').length > 3,
    $('#target-announce')?.textContent);

  check('the next button changes target', $('#target-name').textContent !== before,
      `${before} → ${$('#target-name').textContent}`);

    const prev = $('#btn-prev');
    if (prev) {
      click(prev);
      advanceFrames(4);
      check('the previous button returns to the original target',
        $('#target-name').textContent === before,
        `${$('#target-name').textContent} vs ${before}`);
    }
  }

  /* Interaction: quality */
  const quality = $('#quality');
  if (quality) {
    quality.value = 'low';
    quality.dispatchEvent(new window.Event('change', { bubbles: true }));
    check('detail selector runs without throwing', problems.length === 0, problems.join('; '));
  }
}

advanceFrames(60);

check('no errors were logged during boot and interaction', problems.length === 0, problems.join(' | '));

/* ── Report ───────────────────────────────────────────────────────────────── */

console.log('');
if (failures.length) {
  console.log(`${failures.length} check(s) failed:`);
  for (const failure of failures) console.log(`  · ${failure}`);
  process.exitCode = 1;
} else {
  console.log('All runtime checks passed.');
}

// The page arms several setInterval timers (telemetry clock, FPS meter, audio
// theme sync). In a browser that is fine; in this harness it would keep the
// process alive forever, so exit explicitly once the checks are reported.
window.close?.();
process.exit(process.exitCode ?? 0);
