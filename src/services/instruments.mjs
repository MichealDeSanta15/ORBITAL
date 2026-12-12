/**
 * Instrument widgets for the atlas inspector.
 *
 * Static stat cards told you a number; these let you *see* it. Each widget is
 * plain DOM + CSS so it costs nothing on the render loop and reads correctly
 * with a screen reader.
 */

/**
 * A 24-hour clock face showing where the sun is in the body's day.
 *
 * `body.day` is in hours, negative for retrograde rotation. A day longer than
 * 24 h still normalises to one turn of the dial, so the hand position means
 * "fraction through the day", not wall-clock time.
 */
export function dayDial(body) {
  const hours = Math.abs(Number(body.day) || 0);
  if (!hours) return null;

  // Fraction of a full rotation, 0…1. Longer than a day still maps to one turn.
  const fraction = (hours % 24) / 24;
  const retrograde = Number(body.day) < 0;
  const label = body.dayLabel ?? `${hours.toFixed(1)} hours`;
  const angle = fraction * 360;

  return {
    kind: 'dial',
    title: 'DAY LENGTH',
    value: label,
    svg: `
      <svg viewBox="0 0 100 100" class="dial" role="img" aria-label="Day length ${label}">
        <circle cx="50" cy="50" r="42" class="dial-track"/>
        <path d="M50 8 A42 42 0 0 1 92 50" class="dial-day"/>
        <line x1="50" y1="50" x2="50" y2="14" class="dial-hand"
          transform="rotate(${angle.toFixed(1)} 50 50)"/>
        <circle cx="50" cy="50" r="3" class="dial-pin"/>
        <text x="50" y="74" class="dial-caption">${retrograde ? 'retrograde' : 'prograde'}</text>
      </svg>`,
  };
}

/**
 * A year ring: how long one orbit takes, on a log scale from 88 days to
 * 560 years, so Mercury and Eris are both legible on the same dial.
 */
export function yearRing(body) {
  const years = Number(body.period);
  if (!Number.isFinite(years) || years <= 0) return null;
  const label = body.yearLabel ?? `${years.toFixed(2)} Earth years`;
  // Log scale between the fastest and slowest orbit in the atlas.
  const min = Math.log10(0.24), max = Math.log10(559);
  const t = (Math.log10(years) - min) / (max - min);
  const circumference = 2 * Math.PI * 40;
  const dash = Math.max(2, t * circumference);

  return {
    kind: 'ring',
    title: 'YEAR LENGTH',
    value: label,
    svg: `
      <svg viewBox="0 0 100 100" class="ring" role="img" aria-label="Orbital period ${label}">
        <circle cx="50" cy="50" r="40" class="ring-track"/>
        <circle cx="50" cy="50" r="40" class="ring-fill"
          stroke-dasharray="${dash.toFixed(1)} ${circumference.toFixed(1)}"
          transform="rotate(-90 50 50)"/>
        <text x="50" y="47" class="ring-value">${years < 1 ? `${(years * 365.25).toFixed(0)}d` : `${years.toFixed(1)}y`}</text>
        <text x="50" y="62" class="ring-label">per orbit</text>
      </svg>`,
  };
}

/**
 * A temperature gauge on the range that matters for surfaces: −230 °C to
 * +470 °C. Marks the body's mean and says whether that is hot or cold.
 */
export function temperatureGauge(body) {
  const celsius = Number.parseFloat(body.temp);
  if (!Number.isFinite(celsius)) return null;
  const min = -230, max = 470;
  const t = (celsius - min) / (max - min);
  const pct = Math.min(100, Math.max(0, t * 100));
  const tone = celsius > 120 ? 'hot' : celsius < -80 ? 'cold' : 'temperate';

  return {
    kind: 'gauge',
    title: 'MEAN TEMPERATURE',
    value: body.tempLabel ?? `${celsius} °C`,
    html: `
      <div class="gauge ${tone}">
        <div class="gauge-track">
          <span class="gauge-fill" style="width:${pct.toFixed(1)}%"></span>
          <span class="gauge-mark" style="left:${pct.toFixed(1)}%"></span>
        </div>
        <div class="gauge-scale">
          <span>−230 °C</span><span>0</span><span>+470 °C</span>
        </div>
      </div>`,
  };
}

/**
 * Atmosphere composition bars.
 *
 * The data stores a human sentence, so parse the leading "NN% Gas" segments and
 * fall back to the sentence for exotic cases (exospheres, "traces of…").
 */
export function atmosphereBars(body) {
  const text = body.atmosphere;
  if (!text) return null;

  const parts = [...text.matchAll(/(\d+(?:\.\d+)?)\s*%\s*([A-Za-z][A-Za-z\s-]*)/g)]
    .map((match) => ({ percent: Number(match[1]), gas: match[2].trim() }))
    .filter((part) => part.percent > 0)
    .sort((a, b) => b.percent - a.percent)
    .slice(0, 4);

  if (!parts.length) {
    return {
      kind: 'atmosphere-low',
      title: 'ATMOSPHERE',
      value: text,
    };
  }

  const tones = ['a', 'b', 'c', 'd'];
  return {
    kind: 'bars',
    title: 'ATMOSPHERE',
    value: text,
    html: `
      <div class="atm-bars">
        ${parts.map((part, i) => `
          <div class="atm-row">
            <span class="atm-gas">${part.gas}</span>
            <span class="atm-bar"><i class="atm-fill tone-${tones[i]}" style="width:${Math.min(100, part.percent)}%"></i></span>
            <span class="atm-pct">${part.percent}%</span>
          </div>`).join('')}
      </div>`,
  };
}

/** Every widget a body can show, skipping the ones it has no data for. */
export function factWidgets(body) {
  return [dayDial(body), yearRing(body), temperatureGauge(body), atmosphereBars(body)]
    .filter(Boolean);
}