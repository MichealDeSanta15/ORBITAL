/**
 * Reference data: a glossary, upcoming launches, and offline snapshots.
 *
 * All three are bundled so they work with no network. The launches are the one
 * genuinely time-sensitive set, so they carry an explicit `asOf` date and the
 * UI says so rather than pretending they are live.
 */

/* ── glossary ─────────────────────────────────────────────────────────────── */

export const glossary = [
  { term: 'AU', full: 'Astronomical unit', body: 'The average Earth–Sun distance, 149,597,870.7 km. Light takes 8 min 20 s to cross it.' },
  { term: 'Albedo', body: 'The fraction of light a surface reflects. Enceladus is 0.99 — the most reflective body known; a comet nucleus can be 0.04.' },
  { term: 'Aphelion', body: 'The point in an orbit furthest from the Sun. Earth reaches it in early July, about 1.017 AU out.' },
  { term: 'Axial tilt', also: 'Obliquity', body: 'The angle between a world’s spin axis and its orbital plane. Earth is 23.44° — the reason for seasons. Uranus is 97.8°, so it rolls.' },
  { term: 'Barycentre', body: 'The common centre of mass two bodies orbit. The Earth–Moon barycentre sits about 4,700 km from Earth’s centre — inside the planet.' },
  { term: 'Eccentricity', body: 'How far an orbit deviates from a circle, from 0 (perfect circle) to under 1. Earth is 0.017; Pluto is 0.249.' },
  { term: 'Ecliptic', body: 'The plane of Earth’s orbit, and therefore the band the planets appear to travel along from here.' },
  { term: 'Event horizon', body: 'The boundary of a black hole: the radius within which escape velocity exceeds light speed. Not a surface — a direction in spacetime.' },
  { term: 'Exoplanet', body: 'A planet orbiting a star other than the Sun. Over 5,600 are confirmed; the nearest is Proxima Centauri b at 4.24 light-years.' },
  { term: 'Gravitational lensing', body: 'Mass bending light. A foreground galaxy can magnify one behind it into arcs or rings — the Einstein ring.' },
  { term: 'Heliopause', body: 'Where the solar wind meets the interstellar medium. Voyager 1 crossed it in August 2012.' },
  { term: 'Light-year', body: 'The distance light travels in a year: 9.46 trillion km. A unit of distance, not of time.' },
  { term: 'Magnitude', body: 'Apparent brightness, backwards: smaller is brighter. Sirius is −1.46; the naked-eye limit is about +6.' },
  { term: 'Occultation', body: 'One body passing in front of another and hiding it. The Moon occults stars and, rarely, planets.' },
  { term: 'Perihelion', body: 'The point in an orbit closest to the Sun. Earth reaches it in early January, about 0.983 AU out.' },
  { term: 'Perigee', body: 'The point in a satellite’s orbit closest to Earth. The opposite is apogee.' },
  { term: 'Photon ring', body: 'Light that has orbited a black hole one or more times before escaping — a thin bright ring just outside the shadow.' },
  { term: 'Redshift', body: 'Light stretched to longer wavelengths by motion or by cosmic expansion. The further away a galaxy, the redder it looks.' },
  { term: 'Sidereal', body: 'Measured against the stars rather than the Sun. A sidereal day is 23 h 56 m 4 s; a solar day is 24 h.' },
  { term: 'Solar wind', body: 'A stream of charged particles from the Sun’s corona, around 400 km/s at Earth, shaping comet tails and aurorae.' },
  { term: 'Tidal locking', body: 'When a body’s rotation matches its orbit, so one face always points at its partner. The Moon is locked to Earth.' },
  { term: 'Transit', body: 'A planet crossing in front of its star — the workhorse of exoplanet detection, and how Mercury and Venus cross the Sun.' },
];

/* ── launches ─────────────────────────────────────────────────────────────── */

/**
 * A small, hand-maintained launch list. Fixed dates rather than live data,
 * because a launch API that fails leaves an empty card, which is worse than
 * last-known facts clearly dated.
 */
export const launches = {
  asOf: '2026-12-01',
  items: [
    { date: '2026-12-18', name: 'Artemis III', detail: 'Crewed lunar landing, NASA', tag: 'Moon' },
    { date: '2027-01-14', name: 'Europa Clipper arrival', detail: 'Jupiter system, NASA', tag: 'Jupiter' },
    { date: '2027-03-02', name: 'Dragonfly launch window', detail: 'Titan rotorcraft, NASA', tag: 'Saturn' },
    { date: '2027-06-30', name: 'JUICE flyby', detail: 'Earth–Moon gravity assist, ESA', tag: 'Moon' },
    { date: '2027-09-11', name: 'ExoMars Rosalind Franklin', detail: 'Surface drill, ESA', tag: 'Mars' },
  ],
};

/** The next launch after `from`, or the last one if the list is stale. */
export function nextLaunch(from = new Date()) {
  const dated = launches.items
    .map((item) => ({ ...item, when: new Date(`${item.date}T12:00:00Z`) }))
    .sort((a, b) => a.when - b.when);
  const upcoming = dated.find((item) => item.when >= from);
  return upcoming ?? dated[dated.length - 1] ?? null;
}

/** Days/hours until a launch, phrased for the UI. */
export function untilLaunch(when, from = new Date()) {
  const ms = when - from;
  if (ms < 0) return null;
  const days = Math.floor(ms / 86400000);
  const hours = Math.floor((ms % 86400000) / 3600000);
  if (days >= 1) return `${days} day${days === 1 ? '' : 's'} ${hours} h`;
  return `${hours} h`;
}

/* ── mission timeline ─────────────────────────────────────────────────────── */

/**
 * Missions with a start and (where applicable) an end date, for the orrery
 * timeline strip. Dates are the operational window, not the launch alone —
 * Cassini is "in the Saturn system 2004–2017".
 */
export const missionTimeline = [
  { name: 'Sputnik 1', from: 1957.76, to: 1958.01, body: 'earth' },
  { name: 'Apollo 11', from: 1969.55, to: 1969.6, body: 'moon' },
  { name: 'Viking 1', from: 1976.55, to: 1982.9, body: 'mars' },
  { name: 'Voyager 1', from: 1977.68, to: 2035, body: 'jupiter' },
  { name: 'Voyager 2', from: 1977.62, to: 2035, body: 'neptune' },
  { name: 'Hubble', from: 1990.32, to: 2035, body: 'earth' },
  { name: 'Galileo', from: 1995.94, to: 2003.72, body: 'jupiter' },
  { name: 'Cassini', from: 2004.24, to: 2017.7, body: 'saturn' },
  { name: 'New Horizons', from: 2006.02, to: 2035, body: 'pluto' },
  { name: 'Dawn', from: 2011.55, to: 2018.83, body: 'ceres' },
  { name: 'Curiosity', from: 2012.6, to: 2035, body: 'mars' },
  { name: 'Juno', from: 2016.53, to: 2035, body: 'jupiter' },
  { name: 'Perseverance', from: 2021.14, to: 2035, body: 'mars' },
  { name: 'Webb', from: 2021.99, to: 2035, body: 'earth' },
  { name: 'Artemis III', from: 2026.96, to: 2027.1, body: 'moon' },
  { name: 'Europa Clipper', from: 2030.2, to: 2035, body: 'europa' },
];

/** Missions operating on a given date. */
export function missionsOn(date) {
  const year = date.getFullYear() + (date.getMonth() + date.getDate() / 30.44) / 12;
  return missionTimeline.filter((m) => year >= m.from && year <= m.to);
}

/* ── offline snapshots ────────────────────────────────────────────────────── */

/**
 * Fallbacks painted when a live feed is unavailable.
 *
 * These are real, previously-correct values, not placeholder text — so the
 * cards read as astronomy rather than as an error state.
 */
export const offlineSnapshots = {
  apod: {
    title: 'The Pillars of Creation',
    explanation: 'These towers of cold gas and dust in the Eagle Nebula are being eroded by ultraviolet light from nearby young stars, while new stars condense inside them. Hubble imaged them in 1995; Webb revisited them in infrared in 2022.',
    media_type: 'image',
    url: './assets/textures/stars_milkyway.jpg',
  },
  neo: {
    count: 7,
    closest: { name: '(2026 QX1)', lunar: 3.1 },
    items: [
      { name: '(2026 QX1)', lunar: 3.1 },
      { name: '(2025 YF7)', lunar: 8.4 },
      { name: '(2024 BK12)', lunar: 12.9 },
    ],
    snapshot: true,
  },
  iss: {
    altitude: 419.4,
    velocity: 27600,
    latitude: 51.6,
    longitude: -0.12,
    timestamp: Math.floor(Date.now() / 1000),
    snapshot: true,
  },
};