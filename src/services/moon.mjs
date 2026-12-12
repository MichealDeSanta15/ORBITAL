/**
 * Moon phase.
 *
 * Uses the mean synodic month counted from a known new moon (2000-01-06
 * 18:14 UTC). Accurate to a few hours — far better than the eye can judge,
 * and it needs no ephemeris table.
 */
const SYNODIC = 29.530588853;
const NEW_MOON = Date.UTC(2000, 0, 6, 18, 14);

const NAMES = [
  [0.02, 'New moon'], [0.23, 'Waxing crescent'], [0.27, 'First quarter'],
  [0.48, 'Waxing gibbous'], [0.52, 'Full moon'], [0.73, 'Waning gibbous'],
  [0.77, 'Last quarter'], [0.98, 'Waning crescent'], [1.01, 'New moon'],
];

export function moonPhase(date = new Date()) {
  const days = (date.getTime() - NEW_MOON) / 86400000;
  const age = ((days % SYNODIC) + SYNODIC) % SYNODIC;   // 0 … 29.53
  const phase = age / SYNODIC;                          // 0 … 1

  // Illuminated fraction follows a cosine: 0 at new, 1 at full.
  const illumination = (1 - Math.cos(2 * Math.PI * phase)) / 2;
  const name = NAMES.find(([limit]) => phase < limit)?.[1] ?? 'New moon';

  return {
    phase,
    age,
    illumination,
    name,
    percent: Math.round(illumination * 100),
    waxing: phase < 0.5,
  };
}

/** A tiny inline SVG of the disc as it is lit tonight. */
export function moonPhaseSvg(phaseInfo, size = 14) {
  const r = size / 2;
  const { illumination, waxing } = phaseInfo;
  // The terminator is an ellipse whose semi-minor axis is |2f − 1| of the radius.
  const k = Math.abs(1 - 2 * illumination);
  const sweep = illumination > 0.5 ? (waxing ? 1 : 0) : (waxing ? 0 : 1);
  const rx = Math.max(0.001, r * k);
  return `<svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" aria-hidden="true">
    <circle cx="${r}" cy="${r}" r="${r - 0.5}" fill="none" stroke="currentColor" stroke-width="1" opacity="0.35"/>
    <path d="M ${r} 0.5 A ${r - 0.5} ${r - 0.5} 0 0 ${sweep} ${r} ${size - 0.5} A ${rx} ${r - 0.5} 0 0 ${1 - sweep} ${r} 0.5 Z"
      fill="currentColor" opacity="0.9"/>
  </svg>`;
}