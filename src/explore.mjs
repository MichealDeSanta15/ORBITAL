import { planets, chapters, articles, scrollProgress } from './data.mjs';
import { getPerseveranceLatest, getNEOToday, getVoyagerTelemetry, getAPOD, getNASAImage } from './api.mjs';

const $ = (selector) => document.querySelector(selector);
const preference = matchMedia('(prefers-reduced-motion: reduce)');
let motion = !preference.matches;
let selectedPlanet = 'earth';
let currentChapter = -1;
let scene;
let framePending = false;
let audio;
let audioOn = false;
let audioBusy = false;
const status = $('#render-status');
let oscillators = [];
let masterGain;
let rumbleOsc;
let rumbleGain;

function applyAudioTheme(index) {
  if (!audio || !audioOn) return;
  const now = audio.currentTime;
  const themes = [
    { f: [55, 82.41, 110.12], r: 0 },       // 0 origin
    { f: [65.41, 98.00, 130.81], r: 0 },    // 1 departure
    { f: [73.42, 110.00, 146.83], r: 0 },   // 2 worlds
    { f: [110, 164.81, 220.00], r: 0 },     // 3 nebula
    { f: [41.20, 61.74, 82.41], r: 0.8 },   // 4 darkness
    { f: [82.41, 123.47, 164.81], r: 0 },   // 5 galaxies
    { f: [98.00, 146.83, 196.00], r: 0 },   // 6 missions
    { f: [55, 82.41, 110.12], r: 0 }        // 7 beyond
  ];
  const t = themes[index] || themes[0];
  oscillators.forEach((osc, i) => {
    osc.frequency.setTargetAtTime(t.f[i], now, 2);
  });
  rumbleGain.gain.setTargetAtTime(t.r * 0.15, now, 2);
}

function updateMotion() {
  document.documentElement.classList.toggle('motion-paused', !motion);
  document.body.classList.toggle('motion-paused', !motion);
  $('#motion').textContent = motion ? 'Pause motion' : 'Resume motion';
  $('#motion').setAttribute('aria-pressed', String(!motion));
  scene?.setMotion(motion);
}
$('#motion').addEventListener('click', () => { motion = !motion; updateMotion(); });
preference.addEventListener('change', (event) => { motion = !event.matches; updateMotion(); });
updateMotion();

if ('IntersectionObserver' in window) {
  const reveals = new IntersectionObserver((entries, observer) => {
    for (const entry of entries) if (entry.isIntersecting) {
      entry.target.classList.add('visible');
      observer.unobserve(entry.target);
    }
  }, { threshold: 0.08 });
  document.querySelectorAll('.reveal').forEach((element) => reveals.observe(element));
  document.documentElement.classList.add('js');
}

// Fetch and display NEO data
async function loadNEO() {
  try {
    const neo = await getNEOToday();
    if (neo && neo.length > 0) {
      const el = document.createElement('div');
      el.className = 'neo-counter eyebrow reveal visible';
      const closest = neo.reduce((prev, curr) => 
        Number(prev.close_approach_data[0].miss_distance.lunar) < Number(curr.close_approach_data[0].miss_distance.lunar) ? prev : curr
      );
      el.innerHTML = `<span class="live-dot"></span> LIVE NASA DATA: <strong>${neo.length}</strong> NEAR-EARTH ASTEROIDS TODAY. CLOSEST: <strong>${Number(closest.close_approach_data[0].miss_distance.lunar).toFixed(1)} LD</strong>`;
      $('#worlds .copy').appendChild(el);
    }
  } catch (e) { console.warn('NEO API fail', e) }
}
loadNEO();
// Setup progressive scroll logic
function refreshJourney() {
  framePending = false;
  const progress = scrollProgress(scrollY, document.documentElement.scrollHeight, innerHeight);
  $('#progress').style.transform = `scaleX(${progress})`;
  $('.progress-track').setAttribute('aria-valuenow', String(Math.round(progress * 100)));
  
  // Update 3D scene camera position
  scene?.setScroll(progress, scrollY);
  
  // Show HUD data when close to surface (progress > 0.8)
  const info = document.querySelector('.planet-info');
  if (info) {
    if (progress > 0.85) {
      info.style.opacity = '1';
      info.style.pointerEvents = 'auto';
    } else {
      info.style.opacity = '0';
      info.style.pointerEvents = 'none';
    }
  }
}
function queueRefresh() {
  if (!framePending) { framePending = true; requestAnimationFrame(refreshJourney); }
}
addEventListener('scroll', queueRefresh, { passive: true });
addEventListener('resize', queueRefresh);
refreshJourney();

for (const button of document.querySelectorAll('[data-planet]')) {
  button.addEventListener('click', () => {
    selectedPlanet = button.dataset.planet;
    const planet = planets[selectedPlanet];
    for (const key of ['name', 'type', 'description', 'diameter', 'mass', 'gravity', 'temperature', 'atmosphere', 'year', 'distance', 'minerals', 'moons_count']) $('#planet-' + key).textContent = planet[key];
    document.querySelectorAll('[data-planet]').forEach((item) => item.setAttribute('aria-pressed', String(item === button)));
    $('#orbit').value = '0';
    scene?.setRotation(0);
    // Tell the universe which planet to target for the zoom!
    scene?.setTargetPlanet(selectedPlanet);
  });
}

window.addEventListener('orbital-auto-zoom', () => {
  window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });
});

window.addEventListener('orbital-procedural-select', (e) => {
  const { name, data } = e.detail;
  $('#planet-type').textContent = 'PROCEDURAL / STAR';
  $('#planet-name').textContent = 'Stellar Object ' + name.replace('proc_star_', '#');
  $('#planet-description').textContent = 'A newly charted star in the Milky Way.';
  
  const temp = Math.floor(4000 + Math.random() * 20000);
  const mass = (data.scale / 25).toFixed(2);
  
  $('#planet-diameter').textContent = (data.scale * 1392700).toLocaleString() + ' km';
  $('#planet-mass').textContent = mass + ' M☉';
  $('#planet-gravity').textContent = (274 * Math.random()).toFixed(1) + ' m/s²';
  $('#planet-temperature').textContent = temp + ' K';
  $('#planet-atmosphere').textContent = 'Hydrogen, Helium';
  $('#planet-year').textContent = 'Galactic Orbit: ~250M yrs';
  $('#planet-distance').textContent = 'Unknown LY';
  $('#planet-moons_count').textContent = 'Multiple exoplanets detected';
  $('#planet-minerals').textContent = 'Plasma, Trace Metals';
  
  document.querySelectorAll('[data-planet]').forEach((item) => item.setAttribute('aria-pressed', 'false'));
});

$('#orbit').addEventListener('input', (event) => scene?.setRotation(Number(event.target.value) * Math.PI / 180));
$('#quality').addEventListener('change', (event) => scene?.setQuality(event.target.value));

const plan = $('#flight-plan');
$('#menu-open').addEventListener('click', () => plan.showModal());
for (const dialog of document.querySelectorAll('dialog')) {
  dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (event) => {
    const rect = dialog.getBoundingClientRect();
    if (event.target === dialog && (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom)) dialog.close();
  });
}
plan.querySelectorAll('a').forEach((link) => link.addEventListener('click', () => {
  plan.close();
  const destination = document.querySelector(link.getAttribute('href'));
  destination.setAttribute('tabindex', '-1');
  destination.focus({ preventScroll: true });
}));
for (const button of document.querySelectorAll('[data-article]')) {
  button.addEventListener('click', async () => {
    const key = button.dataset.article;
    const article = articles[key];
    $('#article-title').textContent = article.title;
    $('#article-tag').textContent = article.tag;
    $('#article-body').innerHTML = article.body;
    $('#article-source').href = article.url;
    $('#article-media').innerHTML = '';
    $('#article-telemetry').innerHTML = 'Connecting to NASA Deep Space Network...';
    $('#article').showModal();

    if (window.voyagerLoop) cancelAnimationFrame(window.voyagerLoop);

    if (key === 'perseverance') {
      $('#article-media').innerHTML = `<iframe src="https://eyes.nasa.gov/apps/mars2020/#/home?embed=true" style="width:100%; min-height:350px; border:none; border-radius:4px;"></iframe>`;
      $('#article-telemetry').innerHTML = `
        <div><strong>Status</strong> <span>Active on Mars</span></div>
        <div><strong>Location</strong> <span>Jezero Crater</span></div>
        <div><strong>Mission</strong> <span>Astrobiology & Samples</span></div>
      `;
    } else if (key === 'voyager') {
      $('#article-media').innerHTML = `<iframe src="https://eyes.nasa.gov/apps/solar-system/#/sc_voyager_1?embed=true" style="width:100%; min-height:350px; border:none; border-radius:4px;"></iframe>`;
      $('#article-telemetry').innerHTML = `
        <div><strong>Current Distance</strong> <span id="voyager-dist-km">...</span> km</div>
        <div><strong>Distance (AU)</strong> <span id="voyager-dist-au">...</span> AU</div>
        <div><strong>One-Way Light Time</strong> <span id="voyager-light">...</span> hours</div>
      `;
      const updateVoyager = () => {
        if (!$('#article').open) return;
        const tel = getVoyagerTelemetry();
        if ($('#voyager-dist-km')) {
          $('#voyager-dist-km').textContent = tel.distanceKm.toLocaleString(undefined, {minimumFractionDigits: 0, maximumFractionDigits: 0});
          $('#voyager-dist-au').textContent = tel.distanceAu.toFixed(6);
          $('#voyager-light').textContent = tel.lightTimeHours.toFixed(4);
        }
        window.voyagerLoop = requestAnimationFrame(updateVoyager);
      };
      updateVoyager();
    } else if (key === 'webb') {
      $('#article-media').innerHTML = `<iframe src="https://eyes.nasa.gov/apps/solar-system/#/sc_webb?embed=true" style="width:100%; min-height:350px; border:none; border-radius:4px;"></iframe>`;
      $('#article-telemetry').innerHTML = `
        <div><strong>Orbit</strong> <span>L2 Lagrange Point</span></div>
        <div><strong>Distance</strong> <span>~1.5 million km</span></div>
        <div><strong>Primary Mirror</strong> <span>6.5 meters</span></div>
      `;
    } else if (key === 'horizon') {
      const img = await getNASAImage('black hole event horizon');
      $('#article-media').innerHTML = `<img src="${img || 'https://science.nasa.gov/wp-content/uploads/2023/04/black-hole-1-jpeg.webp'}" alt="Black Hole" />`;
      $('#article-telemetry').innerHTML = `
        <div><strong>Mass</strong> <span>4.31 million M☉</span></div>
        <div><strong>Distance</strong> <span>26,673 light-years</span></div>
        <div><strong>Event Horizon</strong> <span>~25.4 million km</span></div>
      `;
    } else {
      $('#article-telemetry').innerHTML = '';
    }
  });
}

$('#sound').addEventListener('click', async () => {
  if (audioBusy) return;
  audioBusy = true;
  try {
    if (!audio) {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) throw new Error('Web Audio unavailable');
      audio = new Audio();
      masterGain = audio.createGain();
      masterGain.gain.value = 0.025;
      masterGain.connect(audio.destination);
      [55, 82.41, 110.12].forEach((frequency) => {
        const oscillator = audio.createOscillator();
        oscillator.type = 'sine';
        oscillator.frequency.value = frequency;
        oscillator.connect(masterGain);
        oscillator.start();
        oscillators.push(oscillator);
      });
      rumbleGain = audio.createGain();
      rumbleGain.gain.value = 0;
      rumbleGain.connect(audio.destination);
      rumbleOsc = audio.createOscillator();
      rumbleOsc.type = 'triangle';
      rumbleOsc.frequency.value = 30;
      rumbleOsc.connect(rumbleGain);
      rumbleOsc.start();
    }
    if (audioOn) await audio.suspend(); else { await audio.resume(); applyAudioTheme(currentChapter); }
    audioOn = !audioOn;
    $('#sound').setAttribute('aria-pressed', String(audioOn));
    $('#sound span').textContent = audioOn ? 'on' : 'off';
  } catch {
    status.textContent = 'Ambient sound is unavailable in this browser.';
  } finally { audioBusy = false; }
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && audioOn) {
    audioOn = false;
    $('#sound').setAttribute('aria-pressed', 'false');
    $('#sound span').textContent = 'off';
    audio?.suspend().catch(() => {});
  }
});

const loadingNotice = setTimeout(() => { status.textContent = '3D is taking longer to load. Every chapter remains available below.'; }, 8000);
try {
  const { createUniverse } = await import('./explore-universe.mjs');
  scene = await createUniverse($('#universe'), () => {
    document.body.classList.remove('webgl-ready');
    status.textContent = '3D rendering stopped. Continue in illustrated mode, or reload to retry.';
  });
  scene.setMotion(motion);
  scene.setQuality($('#quality').value);
  scene.setRotation(Number($('#orbit').value) * Math.PI / 180);
  scene.setTargetPlanet(selectedPlanet);
  document.body.classList.add('webgl-ready');
  status.textContent = '';
} catch (error) {
  status.textContent = '3D is unavailable. Explore in illustrated mode, or reload to retry.';
  console.warn('ORBITAL: using illustrated fallback', error);
} finally { clearTimeout(loadingNotice); }
