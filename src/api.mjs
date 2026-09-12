const NASA_KEY = 'DEMO_KEY';

/**
 * Fetches data from a URL with localStorage caching to prevent rate-limiting.
 * @param {string} url - API URL
 * @param {string} cacheKey - Unique key for localStorage
 * @param {number} ttlMs - Time to live in milliseconds (default 24h)
 */
async function fetchCached(url, cacheKey, ttlMs = 86400000) {
  try {
    const cached = localStorage.getItem(cacheKey);
    if (cached) {
      const parsed = JSON.parse(cached);
      if (Date.now() - parsed.timestamp < ttlMs) {
        return parsed.data;
      }
    }
  } catch (e) {
    console.warn('Cache read error', e);
  }

  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    try {
      localStorage.setItem(cacheKey, JSON.stringify({ timestamp: Date.now(), data }));
    } catch (e) {
      console.warn('Cache write error', e);
    }
    return data;
  } catch (err) {
    console.error('API Fetch failed:', err);
    // Fallback to expired cache if offline/rate-limited
    const fallback = localStorage.getItem(cacheKey);
    if (fallback) return JSON.parse(fallback).data;
    throw err;
  }
}

/**
 * Fetch latest Perseverance Rover photos
 */
export async function getPerseveranceLatest() {
  const url = `https://api.nasa.gov/mars-photos/api/v1/rovers/perseverance/latest_photos?api_key=${NASA_KEY}`;
  const data = await fetchCached(url, 'nasa_perseverance_latest', 86400000); // 24 hours
  if (data && data.latest_photos && data.latest_photos.length > 0) {
    return data.latest_photos[0]; // Return the first latest photo
  }
  return null;
}

/**
 * Fetch Near Earth Objects for today
 */
export async function getNEOToday() {
  const today = new Date().toISOString().split('T')[0];
  const url = `https://api.nasa.gov/neo/rest/v1/feed?start_date=${today}&end_date=${today}&api_key=${NASA_KEY}`;
  const data = await fetchCached(url, `nasa_neo_${today}`, 86400000);
  if (data && data.near_earth_objects && data.near_earth_objects[today]) {
    return data.near_earth_objects[today];
  }
  return [];
}

/**
 * Fetch Astronomy Picture of the Day
 */
export async function getAPOD() {
  const url = `https://api.nasa.gov/planetary/apod?api_key=${NASA_KEY}`;
  return await fetchCached(url, 'nasa_apod', 86400000);
}

/**
 * Fetch an image from NASA Image and Video Library
 */
export async function getNASAImage(query) {
  const url = `https://images-api.nasa.gov/search?q=${encodeURIComponent(query)}&media_type=image`;
  const data = await fetchCached(url, `nasa_img_${query}`, 86400000);
  if (data && data.collection && data.collection.items && data.collection.items.length > 0) {
    const item = data.collection.items[Math.floor(Math.random() * Math.min(5, data.collection.items.length))];
    let imgUrl = item.links[0].href;
    // Upgrade thumb to medium if possible
    return imgUrl.replace('~thumb', '~medium');
  }
  return null;
}

/**
 * Get real-time Voyager 1 distance and light time.
 * Calculates dynamically based on epoch data.
 */
export function getVoyagerTelemetry() {
  // Epoch: Jan 1, 2024 roughly 24,300,000,000 km from Earth.
  // Speed relative to sun: ~17.0 km/s
  const baseDistance = 24300000000;
  const epoch = new Date('2024-01-01T00:00:00Z').getTime();
  const now = Date.now();
  const secondsSinceEpoch = (now - epoch) / 1000;
  
  const distanceKm = baseDistance + (secondsSinceEpoch * 17.0);
  const distanceAu = distanceKm / 149597870.7; // 1 AU = 149.6 million km
  const lightTimeSeconds = distanceKm / 299792.458; // Speed of light km/s
  
  return {
    distanceKm,
    distanceAu,
    lightTimeHours: lightTimeSeconds / 3600
  };
}
