/**
 * Scale-ladder visuals.
 *
 * Each rung needs something to look at, not just a number. Rather than stock
 * imagery (which would be a provenance liability and a megabyte each), every
 * stop gets a proportional geometric mark drawn at the scale it describes: a
 * dot for a city, a disc for Earth, a ring for an orbit, a field of points for
 * a galaxy. The mark's radius is driven by the rung's own `size`, so the
 * relationship between stops is visible rather than asserted.
 */

/** A rough "human" reference height, for the smallest end of the ladder. */
const HUMAN = 1.7;

/**
 * Draw the mark for a ladder stop as inline SVG.
 * @param {{scale: string, label: string, size: number}} stop
 * @param {number} index  position on the ladder, 0-based
 * @param {number} total
 */
export function ladderVisual(stop, index, total) {
  const size = Math.max(1, stop.size);
  // Normalise the rung's diameter against the largest rung, then map to a
  // log radius so every stop is visible but ordered.
  const largest = 8.8e26;
  const t = Math.log10(size) / Math.log10(largest);        // 0…1
  const r = 10 + t * 38;                                    // 10…48 px at 60px box

  /** Rings of points imply a field (galaxy, cluster) rather than a body. */
  const asField = /galaxy|group|stars|universe|heliosphere/i.test(stop.label);
  /** Orbits imply a circular path rather than a solid disc. */
  const asOrbit = /AU|light-year|orbit/i.test(stop.label);

  const cx = 60;
  const cy = 60;

  let mark;
  if (asField) {
    // Deterministic pseudo-random points, seeded by the rung so it is stable.
    let seed = index * 9301 + 49297;
    const rand = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
    const dots = Array.from({ length: 60 }, () => {
      const angle = rand() * Math.PI * 2;
      const radius = Math.sqrt(rand()) * r * 1.15;
      return `<circle cx="${(cx + Math.cos(angle) * radius).toFixed(1)}"
        cy="${(cy + Math.sin(angle) * radius).toFixed(1)}" r="${(0.5 + rand() * 1.1).toFixed(1)}" />`;
    }).join('');
    mark = `<g class="ladder-field" fill="currentColor" opacity="0.75">${dots}</g>`;
  } else if (asOrbit) {
    mark = `
      <circle cx="${cx}" cy="${cy}" r="${r}" class="ladder-orbit" />
      <circle cx="${cx}" cy="${cy}" r="2.2" class="ladder-core" />
      <circle cx="${(cx + r).toFixed(1)}" cy="${cy}" r="1.8" class="ladder-moon" />`;
  } else {
    mark = `
      <circle cx="${cx}" cy="${cy}" r="${r}" class="ladder-body" />
      <circle cx="${cx}" cy="${cy}" r="${r}" class="ladder-rim" />`;
  }

  // A silhouette gives the smallest rungs a reference a person can feel.
  const showHuman = index <= 2;

  return `
    <svg viewBox="0 0 120 120" class="ladder-figure" role="img"
         aria-label="${stop.label}, ${stop.scale}">
      <defs>
        <radialGradient id="lg${index}" cx="38%" cy="32%">
          <stop offset="0%" stop-color="rgba(255, 215, 154, 0.55)" />
          <stop offset="62%" stop-color="rgba(255, 184, 77, 0.12)" />
          <stop offset="100%" stop-color="rgba(255, 184, 77, 0.02)" />
        </radialGradient>
      </defs>
      <circle cx="${cx}" cy="${cy}" r="${r * 1.5}" fill="url(#lg${index})" />
      ${mark}
      ${showHuman ? `<g class="ladder-human" transform="translate(${cx + r + 8} ${cy + r - 6})">
        <line x1="0" y1="0" x2="0" y2="-9" />
        <circle cx="0" cy="-11" r="1.6" />
      </g>` : ''}
      <text x="60" y="116" class="ladder-figure-caption">${index + 1}/${total}</text>
    </svg>`;
}