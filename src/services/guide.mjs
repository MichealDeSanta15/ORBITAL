/**
 * ORBITAL Guide — an offline question-answering engine.
 *
 * This is deliberately not a language model. It is a deterministic intent
 * matcher over the bundled dataset, so every answer is traceable to a number
 * that is actually in the app, works with no network, and can be unit-tested.
 * A hallucinating chatbot would be worse than useless on a page whose entire
 * premise is that nothing here was invented.
 *
 *   const guide = createGuide({ bodies, ... });
 *   guide.ask('how much would I weigh on Mars')  → { text, detail, refs }
 */
import { bodies, bodyList, accentFrom, weightOn, lightTime, orbitalPosition, nextPerihelion } from '../data.mjs';

/* ── entity recognition ───────────────────────────────────────────────────── */

/** Names a visitor might actually type, mapped to body ids. */
const ALIASES = {
  sun: ['sun', 'sol', 'the sun'],
  mercury: ['mercury'],
  venus: ['venus'],
  earth: ['earth', 'terra', 'home', 'the earth'],
  moon: ['moon', 'luna', 'the moon'],
  mars: ['mars', 'red planet', 'the red planet'],
  ceres: ['ceres'],
  vesta: ['vesta'],
  jupiter: ['jupiter'],
  io: ['io'],
  europa: ['europa'],
  ganymede: ['ganymede'],
  callisto: ['callisto'],
  saturn: ['saturn'],
  titan: ['titan'],
  enceladus: ['enceladus'],
  uranus: ['uranus'],
  neptune: ['neptune'],
  pluto: ['pluto'],
  eris: ['eris'],
  haumea: ['haumea'],
  makemake: ['makemake'],
  proxima: ['proxima', 'proxima centauri'],
  sirius: ['sirius'],
  betelgeuse: ['betelgeuse'],
};

const ALIAS_INDEX = Object.entries(ALIASES)
  .flatMap(([id, names]) => names.map((name) => ({ id, name })))
  // Longest first, so "proxima centauri" wins over "proxima" and "the moon"
  // over "moon".
  .sort((a, b) => b.name.length - a.name.length);

/** Bodies a "planet" question should consider. */
const PLANETS = bodyList.filter((body) => body.group === 'planet');
const DWARFS = bodyList.filter((body) => body.group === 'dwarf');
const MOONS = bodyList.filter((body) => body.group === 'moon');

/* ── helpers ──────────────────────────────────────────────────────────────── */

const normalise = (text) => text.toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, ' ').trim();

/** Every body mentioned in the question, in order of appearance. */
export function findBodies(question) {
  const text = normalise(question);
  const found = [];
  let rest = text;
  for (const { id, name } of ALIAS_INDEX) {
    if (!rest.includes(name)) continue;
    // Guard against "io" matching inside "mission"/"ratio".
    const pattern = new RegExp(`(^|[^a-z])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z]|$)`);
    if (!pattern.test(rest)) continue;
    found.push({ id, name, at: rest.indexOf(name) });
    rest = rest.split(name).join(' '.repeat(name.length));
  }
  return found.sort((a, b) => a.at - b.at).map(({ id, name }) => ({ id, name, body: bodies[id] }));
}

const fmt = (n, digits = 2) => Number(n).toLocaleString('en-GB', {
  minimumFractionDigits: digits, maximumFractionDigits: digits,
});

/** "70 kg on Mars is 26.5 kg" — phrased for a human. */
function weightAnswer(body, mass) {
  const there = weightOn(body.id, mass);
  const ratio = body.gravity / 9.807;
  const direction = ratio < 0.98 ? 'lighter' : ratio > 1.02 ? 'heavier' : 'about the same';
  const sentence = ratio >= 0.98 && ratio <= 1.02
    ? `On ${body.name} you would weigh almost exactly the same: ${fmt(there, 1)} kg.`
    : `On ${body.name} you would weigh ${fmt(there, 1)} kg — ${fmt(ratio, 2)}× your Earth weight, so you would feel ${direction}.`;
  return {
    text: `${mass} kg on Earth is ${fmt(there, 1)} kg on ${body.name}.`,
    detail: `${sentence} Surface gravity there is ${body.gravityLabel}.`,
    refs: [body.name],
  };
}

/** Pick between "planet", "dwarf planet", "moon" question wording. */
function candidateSet(question) {
  const text = normalise(question);
  if (/\bmoon(s)?\b/.test(text)) return MOONS;
  if (/dwarf/.test(text)) return DWARFS;
  if (/planet/.test(text)) return PLANETS;
  return bodyList;
}

function superlative(question, { key, label, unit = '', direction = 'max' }) {
  const pool = candidateSet(question).filter((body) => Number.isFinite(key(body)));
  if (!pool.length) return null;
  const sorted = [...pool].sort((a, b) => (direction === 'max' ? key(b) - key(a) : key(a) - key(b)));
  const top = sorted[0];
  const runnerUp = sorted[1];
  const value = `${key(top) > 100 ? Math.round(key(top)).toLocaleString('en-GB') : fmt(key(top), key(top) < 10 ? 2 : 1)}${unit}`;
  return {
    text: `${top.name} — ${value}.`,
    detail: runnerUp ? `Next is ${runnerUp.name}.` : `It is the only entry in this category.`,
    refs: [top.name],
  };
}

/* ── the engine ───────────────────────────────────────────────────────────── */

/**
 * @returns {{text: string, detail?: string, refs?: string[]} | null}
 */
export function answer(question, { mass = 70, now = new Date() } = {}) {
  if (!question || !question.trim()) return null;
  const text = normalise(question);
  const named = findBodies(text);
  const first = named[0];

  /* greetings and capability questions ------------------------------------ */
  if (/^(hi|hey|hello|yo|sup)\b/.test(text)) {
    return {
      text: 'Ask me about any world in the atlas.',
      detail: 'Try “how much would I weigh on Mars”, “how far is Jupiter”, “compare Earth and Saturn”, or “what is the hottest planet”.',
    };
  }
  if (/\b(what can you do|help|how do you work|who are you)\b/.test(text)) {
    return {
      text: 'I answer from the numbers already in this page — no network, no guessing.',
      detail: 'Weights, distances, light travel times, orbital periods, next perihelion, comparisons, and extremes like hottest or largest.',
    };
  }

  /* weight ---------------------------------------------------------------- */
  if (/\b(weigh|weight)\b/.test(text)) {
    const match = text.match(/(\d+(?:\.\d+)?)\s*(kg|kilograms?|lb|lbs|pounds?)/);
    const inputMass = match
      ? (match[2].startsWith('lb') || match[2].startsWith('pound') ? Number(match[1]) * 0.45359237 : Number(match[1]))
      : mass;
    if (first) return weightAnswer(first.body, Math.round(inputMass * 10) / 10);
    // No body named: list a few.
    const sample = ['moon', 'mars', 'jupiter', 'sun'].map((id) => {
      const body = bodies[id];
      return `${body.name} ${fmt(weightOn(id, inputMass), 1)} kg`;
    });
    return {
      text: `At ${inputMass} kg on Earth: ${sample.join(' · ')}.`,
      detail: 'Name a world to get the exact figure and the gravity behind it.',
      refs: ['Moon', 'Mars', 'Jupiter', 'Sun'],
    };
  }

  /* compare --------------------------------------------------------------- */
  if (/\b(compare|versus|vs\b|bigger|smaller|heavier|lighter)/.test(text) && named.length >= 2) {
    const [a, b] = named;
    const size = a.body.radiusKm >= b.body.radiusKm ? a.body : b.body;
    const other = size === a.body ? b.body : a.body;
    const factor = (size.radiusKm / other.radiusKm);
    const gravityHeavier = a.body.gravity >= b.body.gravity ? a.body : b.body;
    const gravityOther = gravityHeavier === a.body ? b.body : a.body;
    return {
      text: `${size.name} is ${fmt(factor, 2)}× wider than ${other.name} (${size.diameter} vs ${other.diameter}).`,
      detail: `Gravity: ${gravityHeavier.name} ${gravityHeavier.gravityLabel} vs ${gravityOther.name} ${gravityOther.gravityLabel}. A ${mass} kg person weighs ${fmt(weightOn(a.body.id, mass), 1)} kg on ${a.body.name} and ${fmt(weightOn(b.body.id, mass), 1)} kg on ${b.body.name}.`,
      refs: [a.body.name, b.body.name],
    };
  }

  /* distance / light time ------------------------------------------------- */
  if (/\b(how far|distance|away|light take|light time|how long.*light)\b/.test(text) && first) {
    const body = first.body;
    if (!body.a) {
      const ly = body.facts?.find(([term]) => term === 'Distance')?.[1];
      return {
        text: `${body.name} is ${ly ?? 'far beyond the Solar System'}.`,
        detail: 'Its light left long before you were born.',
        refs: [body.name],
      };
    }
    const position = orbitalPosition(body, now);
    const earthPosition = orbitalPosition(bodies.earth, now);
    const separation = Math.hypot(position.x - earthPosition.x, position.y - earthPosition.y, position.z - earthPosition.z);
    const kmFromSun = position.r * 149597870.7;
    const kmFromEarth = separation * 149597870.7;
    return {
      text: `${body.name} is ${fmt(position.r, 3)} AU from the Sun right now — ${fmt(kmFromSun / 1e6, 1)} million km.`,
      detail: `Light takes ${lightTime(kmFromSun)} to reach it from the Sun, and ${lightTime(kmFromEarth)} to reach Earth today.`,
      refs: [body.name],
    };
  }

  /* perihelion ------------------------------------------------------------ */
  if (/\b(perihelion|closest approach|closest to the sun|next pass)\b/.test(text)) {
    const body = first?.body ?? bodies.earth;
    const date = nextPerihelion(body, now);
    if (!date) return { text: `${body.name} does not orbit the Sun in this model.` };
    const days = Math.round((date - now) / 86400000);
    return {
      text: `${body.name}'s next perihelion is ${date.toLocaleDateString('en-GB', { year: 'numeric', month: 'long', day: 'numeric' })} — ${days} days away.`,
      detail: `Closest to the Sun it reaches ${fmt(body.a * (1 - (body.ecc ?? 0)), 3)} AU.`,
      refs: [body.name],
    };
  }

  /* moons ----------------------------------------------------------------- */
  if (/\b(how many moons|moons does|moon count)\b/.test(text) && first) {
    const body = first.body;
    return {
      text: body.moonCount === 0
        ? `${body.name} has no moons.`
        : `${body.name} has ${body.moonCount.toLocaleString('en-GB')} confirmed moon${body.moonCount === 1 ? '' : 's'}.`,
      detail: body.moonCount > 0 ? 'Only the ones we have actually found — the count keeps rising.' : 'It is alone in its orbit.',
      refs: [body.name],
    };
  }

  /* extremes -------------------------------------------------------------- */
  if (/\b(hottest|warmest)\b/.test(text)) {
    const pool = candidateSet(text).filter((body) => Number(body.temp) || body.temp === 0);
    const planetPool = pool.length ? pool : PLANETS;
    const hottest = [...planetPool].sort((a, b) => Number(b.temp) - Number(a.temp))[0];
    if (hottest) {
      return {
        text: `${hottest.name} is the hottest — ${hottest.tempLabel}.`,
        detail: hottest.id === 'venus'
          ? 'Venus beats Mercury despite being further out: its runaway greenhouse traps the heat.'
          : `Its surface reaches ${hottest.tempLabel}.`,
        refs: [hottest.name],
      };
    }
  }
  if (/\b(coldest)\b/.test(text)) {
    const coldest = [...candidateSet(text)].filter((b) => Number.isFinite(Number(b.temp)))
      .sort((a, b) => Number(a.temp) - Number(b.temp))[0];
    if (coldest) return { text: `${coldest.name} is the coldest — ${coldest.tempLabel}.`, refs: [coldest.name] };
  }
  if (/\b(largest|biggest)\b/.test(text)) {
    return superlative(text, { key: (b) => b.radiusKm, label: 'diameter', unit: ' km', direction: 'max' });
  }
  if (/\b(smallest|littlest)\b/.test(text)) {
    return superlative(text, { key: (b) => b.radiusKm, label: 'diameter', unit: ' km', direction: 'min' });
  }
  if (/\b(most moons)\b/.test(text)) {
    return superlative(text, { key: (b) => b.moonCount, label: 'moons', direction: 'max' });
  }
  if (/\b(fastest|quickest)\b/.test(text) && /orbit|year|around/.test(text)) {
    return superlative(text, { key: (b) => (b.period ? -b.period : NaN), direction: 'max' });
  }

  /* period / day ---------------------------------------------------------- */
  if (/\b(how long.{0,20}(year|orbit)|orbital period|year on)\b/.test(text) && first) {
    const body = first.body;
    return {
      text: `A year on ${body.name} lasts ${body.yearLabel}.`,
      detail: body.period ? `That is ${fmt(body.period, 2)} Earth years — semi-major axis ${fmt(body.a, 3)} AU.` : '',
      refs: [body.name],
    };
  }
  if (/\b(how long.{0,20}(day|rotate|rotation)|day on|day length)\b/.test(text) && first) {
    return { text: `A day on ${first.body.name} lasts ${first.body.dayLabel}.`, refs: [first.body.name] };
  }

  /* spectrum / type ------------------------------------------------------- */
  if (/\b(who discovered|discovered|discovery)\b/.test(text) && first) {
    const fact = first.body.facts?.find(([term]) => /discover/i.test(term));
    return fact
      ? { text: `${first.body.name} — ${fact[0]}: ${fact[1]}.`, refs: [first.body.name] }
      : { text: `No discovery record for ${first.body.name} in this atlas.` };
  }

  /* describe a body ------------------------------------------------------- */
  if (first) {
    const body = first.body;
    const facts = (body.facts ?? []).slice(0, 2).map(([term, value]) => `${term} ${value}`).join('; ');
    return {
      text: `${body.name} — ${body.tagline}`,
      detail: `${body.blurb} ${facts ? ` ${facts}.` : ''}`.trim(),
      refs: [body.name],
    };
  }

  /* scale / definitions --------------------------------------------------- */
  if (/\b(light.?year|how big is the universe|observable universe)\b/.test(text)) {
    return {
      text: 'A light-year is 9.46 trillion km — the distance light covers in a year.',
      detail: 'The observable universe is about 93 billion light-years across, and 13.8 billion years old.',
    };
  }
  if (/\b(what is an? au|astronomical unit)\b/.test(text)) {
    return {
      text: 'One AU is the Earth–Sun distance: 149.6 million km.',
      detail: 'Light takes 8 minutes 20 seconds to cross it. Neptune is 30 AU out.',
    };
  }

  /* fallback -------------------------------------------------------------- */
  return {
    text: 'I did not catch a world or a quantity in that.',
    detail: 'Try naming a body and a question — “how far is Saturn”, “how many moons does Jupiter have”, “what is the largest planet”.',
  };
}

/* ── canvas wiring ---------------------------------------------------------- */

/**
 * Build a fully wired guide: an `ask()` that also paints the DOM panel.
 * Kept separate from the pure `answer()` so the engine can be tested without
 * a document.
 */
export function createGuide({ root = document, mass = () => 70, rewrite = (q) => q } = {}) {
  const $ = (selector) => root.querySelector(selector);
  const input = $('#guide-input');
  const log = $('#guide-log');
  const form = $('#guide-form');

  if (!input || !log || !form) return { ask: answer, destroy() {} };

  const append = (role, text, detail) => {
    const bubble = document.createElement('div');
    bubble.className = `guide-msg guide-${role}`;
    const body = document.createElement('p');
    body.textContent = text;
    bubble.append(body);
    if (detail) {
      const note = document.createElement('p');
      note.className = 'guide-detail';
      note.textContent = detail;
      bubble.append(note);
    }
    log.append(bubble);
    log.scrollTop = log.scrollHeight;
    return bubble;
  };

  const ask = (question) => {
    append('you', question);
    // `rewrite` lets the page resolve shorthand like "it" against live state
    // without the engine needing to know what is selected.
    const reply = answer(rewrite(question), { mass: mass() });
    const bubble = append('orbital', reply.text, reply.detail);
    if (reply.refs?.length) {
      bubble.dataset.refs = JSON.stringify(reply.refs);
    }
    return reply;
  };

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const value = input.value.trim();
    if (!value) return;
    input.value = '';
    ask(value);
  });

  // Opening the panel should put the cursor where the visitor can type.
  root.addEventListener('guide:open', () => setTimeout(() => input.focus(), 40));

  return { ask, destroy() { form.replaceWith(form.cloneNode(true)); } };
}