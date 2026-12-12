/**
 * Live data services — every call is optional and degrades to bundled content.
 *
 *  · APOD          api.nasa.gov  (DEMO_KEY — rate limited, cached 6 h)
 *  · NEO today     api.nasa.gov  (cached per day)
 *  · ISS position  wheretheiss.at (polled only while the missions chapter is visible)
 *
 * A failed request is never fatal: each caller paints a placeholder that explains
 * the situation rather than showing an empty box.
 */

const NASA_KEY = 'DEMO_KEY';
const CACHE_PREFIX = 'orbital:v2:';

function readCache(key, ttl) {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + key);
    if (!raw) return null;
    const { at, data } = JSON.parse(raw);
    if (Date.now() - at > ttl) return null;
    return data;
  } catch { return null; }
}

function writeCache(key, data) {
  try { localStorage.setItem(CACHE_PREFIX + key, JSON.stringify({ at: Date.now(), data })); } catch { /* quota */ }
}

async function getJSON(url, { timeout = 9000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(url, { signal: controller.signal, mode: 'cors', credentials: 'omit' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } finally { clearTimeout(timer); }
}

/* ── APOD ─────────────────────────────────────────────────────────────────── */

export async function loadAPOD() {
  const cached = readCache('apod', 6 * 3600e3);
  if (cached) return cached;
  const data = await getJSON(`https://api.nasa.gov/planetary/apod?api_key=${NASA_KEY}&thumbs=true`);
  const result = {
    title: data.title,
    explanation: data.explanation,
    url: data.media_type === 'image' ? data.url : (data.thumbnail_url ?? ''),
    hdurl: data.hdurl,
    media_type: data.media_type,
    date: data.date,
    copyright: data.copyright,
  };
  writeCache('apod', result);
  return result;
}

/* ── Near-Earth objects today ─────────────────────────────────────────────── */

export async function loadNEO() {
  const today = new Date().toISOString().slice(0, 10);
  const cached = readCache(`neo:${today}`, 12 * 3600e3);
  if (cached) return cached;
  const data = await getJSON(
    `https://api.nasa.gov/neo/rest/v1/feed?start_date=${today}&end_date=${today}&api_key=${NASA_KEY}`,
  );
  const objects = data?.near_earth_objects?.[today] ?? [];
  if (!objects.length) throw new Error('no objects');
  const items = objects.map((object) => ({
    name: object.name.replace(/[()]/g, '').trim(),
    lunar: Number(object.close_approach_data?.[0]?.miss_distance?.lunar ?? 0),
    hazardous: Boolean(object.is_potentially_hazardous_asteroid),
    diameter: object.estimated_diameter?.meters?.estimated_diameter_max ?? 0,
  })).sort((a, b) => a.lunar - b.lunar);
  const result = { count: items.length, items: items.slice(0, 6), closest: items[0], date: today };
  writeCache(`neo:${today}`, result);
  return result;
}

/* ── ISS ──────────────────────────────────────────────────────────────────── */

let issTimer = null;

export async function loadISS() {
  const cached = readCache('iss', 4000);
  if (cached) return cached;
  // wheretheiss.at supports CORS and needs no key.
  const data = await getJSON('https://api.wheretheiss.at/v1/satellites/25544', { timeout: 7000 });
  const result = {
    latitude: data.latitude,
    longitude: data.longitude,
    altitude: data.altitude,
    velocity: data.velocity,
    timestamp: data.timestamp,
  };
  writeCache('iss', result);
  return result;
}

/**
 * Poll the ISS only while the page is visible. Returns a stop function.
 */
export function startISSPolling(callback, interval = 8000) {
  stopISSPolling();
  if (!('IntersectionObserver' in window)) return () => {};
  const target = document.getElementById('live-iss');
  if (!target) return () => {};
  let visible = false;

  const tick = async () => {
    if (!visible || document.hidden) return;
    try { callback(await loadISS()); } catch { /* keep the last good value */ }
  };

  const observer = new IntersectionObserver((entries) => {
    visible = entries[0].isIntersecting;
    if (visible) tick();
  }, { threshold: 0.15 });
  observer.observe(target);

  issTimer = setInterval(tick, interval);
  return () => { observer.disconnect(); stopISSPolling(); };
}

export function stopISSPolling() {
  if (issTimer) { clearInterval(issTimer); issTimer = null; }
}

/* ── Voyager distance, computed from published velocity ───────────────────── */

export function voyagerTelemetry(date = new Date()) {
  // Epoch: 2024-01-01, 24.3 billion km from the Sun, receding at 17.0 km/s.
  const epoch = Date.UTC(2024, 0, 1);
  const seconds = (date.getTime() - epoch) / 1000;
  const km = 24_300_000_000 + seconds * 17.0;
  return {
    km,
    au: km / 149_597_870.7,
    lightHours: km / 299_792.458 / 3600,
  };
}
