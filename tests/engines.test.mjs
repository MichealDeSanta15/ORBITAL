/**
 * Tests for the two engines behind the new features.
 *
 * Both are pure functions over the bundled data, so they can be pinned exactly:
 * the guide must answer only from real numbers, and the sky projection must put
 * stars where an astronomer would say they are.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

/* ── Ask ORBITAL ──────────────────────────────────────────────────────────── */

test('the guide answers a weight question with the real figure', async () => {
  const { answer } = await import('../src/services/guide.mjs');
  const { weightOn } = await import('../src/data.mjs');

  const reply = answer('how much would I weigh on Mars', { mass: 70 });
  // 70 kg × 3.71/9.807 = 26.5 kg. The answer must contain that number, not a
  // plausible-looking one.
  const expected = weightOn('mars', 70).toFixed(1);
  assert.ok(reply.text.includes(expected), `expected ${expected} in "${reply.text}"`);
  assert.match(reply.text, /Mars/);
});

test('the guide honours a mass given in pounds', async () => {
  const { answer } = await import('../src/services/guide.mjs');
  const { weightOn } = await import('../src/data.mjs');

  const reply = answer('what would 154 lbs weigh on the moon');
  // 154 lb = 69.85 kg; × 1.62/9.807 = 11.5 kg.
  const expected = weightOn('moon', 154 * 0.45359237).toFixed(1);
  assert.ok(reply.text.includes(expected), `expected ${expected} in "${reply.text}"`);
});

test('the guide answers extremes from the dataset, not from guesswork', async () => {
  const { answer } = await import('../src/services/guide.mjs');
  const { bodies } = await import('../src/data.mjs');

  const hottest = answer('which planet is the hottest');
  // Venus, not Mercury — the obvious wrong answer.
  assert.match(hottest.text, /Venus/);

  const largest = answer('what is the largest planet');
  assert.match(largest.text, /Jupiter/);

  const smallest = answer('what is the smallest planet');
  assert.match(smallest.text, new RegExp(bodies.mercury.name));
});

test('the guide does not mistake "mission" for the moon Io', async () => {
  const { findBodies } = await import('../src/services/guide.mjs');
  // "io" is a real body id and appears inside common words. A naive substring
  // match would report Io for "mission" and "ratio".
  assert.deepEqual(findBodies('tell me about the mission ratio'), []);
  assert.deepEqual(findBodies('what is io').map((entry) => entry.id), ['io']);
});

test('the guide recognises multi-word aliases before their prefixes', async () => {
  const { findBodies } = await import('../src/services/guide.mjs');
  // "proxima centauri" must not resolve to nothing, and "the moon" must win
  // over the bare "moon" so the match is not split.
  assert.deepEqual(findBodies('compare proxima centauri with the moon').map((b) => b.id), ['proxima', 'moon']);
});

test('the guide compares two named bodies with real ratios', async () => {
  const { answer } = await import('../src/services/guide.mjs');
  const { bodies } = await import('../src/data.mjs');

  const reply = answer('compare Earth and Jupiter');
  const ratio = (bodies.jupiter.radiusKm / bodies.earth.radiusKm).toFixed(2);
  assert.ok(reply.text.includes(ratio), `expected ${ratio}× in "${reply.text}"`);
});

test('the guide admits when it does not understand', async () => {
  const { answer } = await import('../src/services/guide.mjs');
  const reply = answer('what is the airspeed velocity of an unladen swallow');
  // It must not invent an answer. The fallback is allowed to be unhelpful, but
  // it must not contain a body name or a fabricated figure.
  assert.match(reply.text, /did not catch|help|try/i);
  assert.doesNotMatch(reply.text, /\bAU\b|\bkg\b/);
});

/* ── Sky view ─────────────────────────────────────────────────────────────── */

test('sidereal time matches the IAU value for a known instant', async () => {
  const { gmstDegrees } = await import('../src/services/sky.mjs');
  // 2026-12-12T00:00:00Z ⇒ GMST ≈ 80.71°.
  const value = gmstDegrees(new Date('2026-12-12T00:00:00Z'));
  assert.ok(Math.abs(value - 80.71) < 0.1, `GMST was ${value.toFixed(2)}°`);
});

test('Polaris sits at an altitude equal to the observer latitude', async () => {
  const { equatorialToHorizontal } = await import('../src/services/sky.mjs');
  // This is the definition of the north celestial pole, so it is the single
  // best check that the whole equatorial→horizontal chain is right.
  // Polaris: RA 2h31m, Dec +89.26°.
  for (const lat of [0, 30, 51.5, 70]) {
    const { alt } = equatorialToHorizontal(2.5303, 89.264, lat, 0, new Date('2026-12-12T00:00:00Z'));
    assert.ok(Math.abs(alt - lat) < 1.2, `at latitude ${lat}, Polaris was at ${alt.toFixed(1)}°`);
  }
});

test('a star on the celestial equator rises exactly in the east', async () => {
  const { equatorialToHorizontal, gmstDegrees } = await import('../src/services/sky.mjs');
  const date = new Date('2026-12-12T00:00:00Z');
  // Pick RA = LST + 6h so the hour angle is −90°: on the eastern horizon.
  const raHours = ((gmstDegrees(date) / 15) + 6) % 24;
  const { alt, az } = equatorialToHorizontal(raHours, 0, 0, 0, date);
  assert.ok(Math.abs(alt) < 0.5, `altitude was ${alt.toFixed(2)}°, expected 0`);
  assert.ok(Math.abs(az - 90) < 1.5, `azimuth was ${az.toFixed(1)}°, expected 90 (east)`);
});

test('planet positions stay on the ecliptic within the obliquity', async () => {
  const { planetPosition } = await import('../src/services/sky.mjs');
  const { bodies } = await import('../src/data.mjs');
  const date = new Date('2026-06-01T00:00:00Z');

  for (const id of ['mercury', 'venus', 'mars', 'jupiter', 'saturn']) {
    const position = planetPosition(bodies[id], date);
    assert.ok(position, `${id} produced no position`);
    // The Sun's declination never exceeds ±23.44°, and the planets stay close
    // to that band. A value beyond it means the RA/Dec conversion is broken.
    assert.ok(Math.abs(position.decDeg) <= 30, `${id} declination ${position.decDeg.toFixed(1)}°`);
    assert.ok(position.raHours >= 0 && position.raHours < 24, `${id} right ascension out of range`);
  }
});

test('planet distance to Earth is in a plausible range', async () => {
  const { planetPosition } = await import('../src/services/sky.mjs');
  const { bodies } = await import('../src/data.mjs');
  const date = new Date('2026-06-01T00:00:00Z');

  // Venus is always between ~0.27 and ~1.75 AU from Earth; Jupiter between
  // ~4 and ~6.5 AU. A wildly wrong triangle solution would show up here.
  const venus = planetPosition(bodies.venus, date).distanceAu;
  const jupiter = planetPosition(bodies.jupiter, date).distanceAu;
  assert.ok(venus > 0.2 && venus < 2, `Venus at ${venus.toFixed(2)} AU`);
  assert.ok(jupiter > 3.5 && jupiter < 7, `Jupiter at ${jupiter.toFixed(2)} AU`);
});
test('moon phase hits the known new and full moons', async () => {
  const { moonPhase } = await import('../src/services/moon.mjs');

  // Reference new moon used by the model, and one synodic month later.
  const newMoon = moonPhase(new Date('2000-01-06T18:14:00Z'));
  assert.ok(newMoon.illumination < 0.02, `new moon was ${newMoon.percent}% lit`);
  assert.match(newMoon.name, /New moon/);

  // Half a synodic month after a new moon is a full moon.
  const full = moonPhase(new Date(new Date('2000-01-06T18:14:00Z').getTime() + 14.765 * 86400000));
  assert.ok(full.illumination > 0.98, `full moon was ${full.percent}% lit`);
  assert.match(full.name, /Full moon/);
});

test('moon phase moves through the correct names across a month', async () => {
  const { moonPhase } = await import('../src/services/moon.mjs');
  const start = new Date('2000-01-06T18:14:00Z').getTime();
  const names = [0, 7.4, 14.8, 22.1].map((day) => moonPhase(new Date(start + day * 86400000)).name);
  assert.deepEqual(names, ['New moon', 'First quarter', 'Full moon', 'Last quarter']);
});

test('the illumination fraction and the phase name never disagree', async () => {
  const { moonPhase } = await import('../src/services/moon.mjs');
  for (let day = 0; day < 30; day++) {
    const info = moonPhase(new Date(Date.UTC(2026, 0, 1) + day * 86400000));
    assert.ok(info.illumination >= 0 && info.illumination <= 1);
    if (info.name === 'Full moon') assert.ok(info.illumination > 0.9, `full at ${info.percent}%`);
    if (info.name === 'New moon') assert.ok(info.illumination < 0.1, `new at ${info.percent}%`);
  }
});

test('the guide resolves "it" through the page rewrite hook', async () => {
  const { answer } = await import('../src/services/guide.mjs');
  const { bodies } = await import('../src/data.mjs');

  // Simulates main.mjs's contextual rewrite: "it" → the selected body.
  const rewrite = (question, name) => question.replace(/\bit\b(?!\s+is)/i, name);
  const reply = answer(rewrite('how far is it', bodies.saturn.name));
  assert.match(reply.text, /Saturn/);
  assert.match(reply.text, /AU/);
});
