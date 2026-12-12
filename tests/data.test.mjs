import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import {
  bodies, bodyList, groups, byGroup, chapters, articles, quiz, cosmicLadder,
  clamp, scrollProgress, seededRandom, weightOn, lightTime, orbitalPosition,
  nextPerihelion,
} from '../src/data.mjs';

/* ── Utility maths ────────────────────────────────────────────────────────── */

test('progress clamps overscroll and handles documents shorter than viewport', () => {
  assert.equal(scrollProgress(500, 2000, 1000), 0.5);
  assert.equal(scrollProgress(-100, 2000, 1000), 0);
  assert.equal(scrollProgress(3000, 2000, 1000), 1);
  assert.equal(scrollProgress(1, 1000, 1000), 0);
  assert.equal(scrollProgress(1, 100, 1000), 0);
  assert.equal(clamp(10, 2, 7), 7);
  assert.equal(clamp(-4), 0);
  assert.equal(clamp(4), 1);
});

test('procedural random values are deterministic and normalised', () => {
  const a = seededRandom(77);
  const b = seededRandom(77);
  for (let i = 0; i < 10000; i++) {
    const value = a();
    assert.equal(value, b());
    assert.ok(value >= 0 && value < 1);
  }
  assert.notEqual(seededRandom(77)(), seededRandom(78)());
});

test('light time formats seconds, minutes, hours and days', () => {
  assert.match(lightTime(149_597_870.7), /^8\.\d min$/);         // Earth → Sun
  assert.match(lightTime(384_400), /^1\.3 s$/);            // Earth → Moon
  assert.match(lightTime(4.5e9), /h/);                     // Neptune
  assert.doesNotThrow(() => lightTime(0));
});

/* ── Catalogue integrity ──────────────────────────────────────────────────── */

test('every body has the fields the renderer and inspector read', () => {
  assert.ok(bodyList.length >= 24, `expected ≥24 bodies, got ${bodyList.length}`);
  const numeric = ['radius', 'gravity', 'temp', 'moonCount', 'day', 'tilt', 'a'];
  for (const body of bodyList) {
    for (const key of ['id', 'name', 'type', 'tagline', 'blurb', 'atmosphere', 'mass', 'texture', 'palette', 'facts']) {
      assert.ok(body[key] !== undefined, `${body.id} missing ${key}`);
    }
    for (const key of numeric) {
      assert.equal(typeof body[key], 'number', `${body.id}.${key} must be numeric`);
      assert.ok(Number.isFinite(body[key]), `${body.id}.${key} must be finite`);
    }
    assert.equal(body.palette.length, 3, `${body.id} palette`);
    for (const colour of body.palette) assert.match(colour, /^#[0-9a-f]{6}$/i, `${body.id} palette colour`);
    assert.ok(body.facts.length >= 3, `${body.id} needs at least three facts`);
    for (const fact of body.facts) {
      assert.equal(fact.length, 2, `${body.id} fact must be [term, value]`);
      assert.ok(fact[0] && fact[1], `${body.id} fact content`);
    }
    for (const label of ['diameter', 'massLabel', 'gravityLabel', 'tempLabel', 'yearLabel', 'dayLabel']) {
      assert.ok(body[label]?.length, `${body.id} missing derived label ${label}`);
    }
  }
});

test('body ids are unique and the group index is consistent', () => {
  const ids = bodyList.map((body) => body.id);
  assert.equal(new Set(ids).size, ids.length, 'duplicate body id');
  const groupIds = groups.map((group) => group.id);
  const indexed = groupIds.flatMap((id) => byGroup(id).map((body) => body.id));
  assert.deepEqual([...indexed].sort(), [...ids].sort(), 'every body belongs to exactly one group');
  for (const body of bodyList) assert.ok(groupIds.includes(body.group), `${body.id} has unknown group`);
});

test('physical values are within published ranges', () => {
  // Spot checks against NASA fact sheets — catches unit mistakes, not typos.
  assert.equal(bodies.earth.radius, 6371);
  assert.equal(bodies.moon.radius, 1737.4);
  assert.ok(Math.abs(bodies.jupiter.radius - 69911) < 1);
  assert.ok(bodies.sun.radius > 690000 && bodies.sun.radius < 700000);
  assert.ok(bodies.earth.gravity > 9.7 && bodies.earth.gravity < 9.9);
  assert.ok(bodies.mars.gravity < bodies.earth.gravity);
  assert.ok(bodies.jupiter.moonCount > 80, 'Jupiter has >80 confirmed moons');
  assert.equal(bodies.venus.day < 0, true, 'Venus rotates retrograde');
  assert.ok(bodies.pluto.a > 30, 'Pluto orbits beyond Neptune');
});

test('every referenced texture exists on disk and is listed in the manifest', async () => {
  const manifest = JSON.parse(
    await readFile(new URL('../assets/textures/manifest.json', import.meta.url), 'utf8'),
  );
  const listed = new Set(manifest.textures.map((entry) => entry.file));
  const referenced = new Set();
  for (const body of bodyList) {
    for (const key of ['texture', 'night', 'clouds', 'bump', 'ring']) {
      if (body[key]) referenced.add(body[key]);
    }
  }
  for (const article of Object.values(articles)) if (article.image) referenced.add(article.image);
  for (const file of referenced) {
    assert.ok(listed.has(file), `${file} missing from manifest`);
    assert.ok(
      existsSync(new URL(`../assets/textures/${file}`, import.meta.url)),
      `${file} missing on disk`,
    );
  }
  for (const entry of manifest.textures) {
    assert.ok(entry.credit?.length, `${entry.file} has no credit`);
    assert.ok(entry.source?.startsWith('https://'), `${entry.file} has no source URL`);
  }
});

/* ── Orbital mechanics ────────────────────────────────────────────────────── */

test('orbital positions are finite, bound and date-dependent', () => {
  const date = new Date('2026-12-11T00:00:00Z');
  for (const body of bodyList) {
    const { x, y, z, r, angle } = orbitalPosition(body, date);
    for (const value of [x, y, z, r, angle]) assert.ok(Number.isFinite(value), `${body.id} non-finite`);
    if (!body.a) { assert.equal(r, 0); continue; }
    const e = body.ecc ?? 0;
    assert.ok(r >= body.a * (1 - e) - 1e-6, `${body.id} inside perihelion`);
    assert.ok(r <= body.a * (1 + e) + 1e-6, `${body.id} outside aphelion`);
  }
});

test('Earth sits near 1 AU and completes an orbit in a year', () => {
  const now = new Date('2026-12-11T00:00:00Z');
  const position = orbitalPosition(bodies.earth, now);
  assert.ok(Math.abs(position.r - 1) < 0.02, `Earth r=${position.r}`);
  const next = orbitalPosition(bodies.earth, new Date(now.getTime() + 365.25 * 86400000));
  let delta = Math.abs(position.angle - next.angle) % (Math.PI * 2);
  if (delta > Math.PI) delta = Math.PI * 2 - delta;
  assert.ok(delta < 0.02, `Earth longitude drifted ${delta} rad over one year`);
});

test('the next perihelion is in the future and within one orbit', () => {
  const now = new Date('2026-12-11T00:00:00Z');
  for (const body of bodyList) {
    const perihelion = nextPerihelion(body, now);
    if (!body.a || !body.period) { assert.equal(perihelion, null, `${body.id} should have no perihelion`); continue; }
    assert.ok(perihelion instanceof Date, `${body.id} returned ${perihelion}`);
    assert.ok(Number.isFinite(perihelion.getTime()), `${body.id} produced an invalid date`);
    const days = (perihelion - now) / 86400000;
    assert.ok(days >= 0, `${body.id} perihelion is in the past by ${days} d`);
    assert.ok(days <= body.period * 365.25 + 1, `${body.id} perihelion is ${days} d away, beyond one orbit`);
  }

  // Earth's perihelion is early January — a fact worth pinning.
  const earthPerihelion = nextPerihelion(bodies.earth, now);
  assert.equal(earthPerihelion.getUTCMonth(), 0, `Earth perihelion landed in month ${earthPerihelion.getUTCMonth()}`);
});

test('planets are ordered correctly by semi-major axis', () => {
  const order = ['mercury', 'venus', 'earth', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune'];
  for (let i = 1; i < order.length; i++) {
    assert.ok(bodies[order[i]].a > bodies[order[i - 1]].a, `${order[i]} is out of order`);
  }
  for (const id of order) assert.equal(bodies[id].group, 'planet');
});

test('weightOn scales by surface gravity', () => {
  assert.equal(weightOn('earth', 70), 70);
  assert.ok(weightOn('moon', 70) < 12);
  assert.ok(weightOn('jupiter', 70) > 150);
  assert.equal(weightOn('nonsense', 70), 70, 'unknown ids fall back to Earth weight');
});

/* ── Content ──────────────────────────────────────────────────────────────── */

test('chapters map one-to-one onto rendered sections', () => {
  assert.equal(chapters.length, 12);
  assert.equal(new Set(chapters.map((chapter) => chapter.scene)).size, 12, 'scenes must be unique');
  for (const chapter of chapters) {
    for (const key of ['id', 'n', 'label', 'scene', 'title']) assert.ok(chapter[key], key);
  }
});

test('the scale ladder is monotonic across ten orders of magnitude', () => {
  assert.equal(cosmicLadder.length, 10);
  for (let i = 1; i < cosmicLadder.length; i++) {
    assert.ok(cosmicLadder[i].size > cosmicLadder[i - 1].size, 'ladder must increase');
    assert.ok(Math.log10(cosmicLadder[i].size / cosmicLadder[i - 1].size) >= 1,
      `rung ${i} should be at least a decade larger`);
  }
  assert.ok(Math.log10(cosmicLadder.at(-1).size / cosmicLadder[0].size) >= 20);
});

test('field notes are long enough to read and cite NASA', () => {
  const keys = Object.keys(articles);
  assert.ok(keys.length >= 7, `expected ≥7 field notes, got ${keys.length}`);
  for (const [key, article] of Object.entries(articles)) {
    assert.ok(article.title?.length, `${key} title`);
    assert.ok(article.tag?.length, `${key} tag`);
    assert.ok(article.body.length > 400, `${key} body too short`);
    assert.equal(article.body.split(/\n\n/).length >= 2, true, `${key} needs paragraphs`);
    assert.equal(new URL(article.url).hostname, 'science.nasa.gov', `${key} must cite NASA`);
  }
});

test('the quiz is answerable and explains every answer', () => {
  assert.equal(quiz.length, 10);
  for (const [i, item] of quiz.entries()) {
    assert.ok(item.q?.length, `question ${i} prompt`);
    assert.ok(item.a.length >= 3, `question ${i} needs ≥3 options`);
    assert.equal(new Set(item.a).size, item.a.length, `question ${i} has duplicate options`);
    assert.ok(Number.isInteger(item.correct), `question ${i} correct index`);
    assert.ok(item.correct >= 0 && item.correct < item.a.length, `question ${i} index out of range`);
    assert.ok(item.why.length > 40, `question ${i} needs an explanation`);
  }
});

/* ── Markup contracts ─────────────────────────────────────────────────────── */

test('index.html ids are unique and every internal anchor resolves', async () => {
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
  assert.equal(new Set(ids).size, ids.length, 'duplicate id in index.html');
  for (const [, target] of html.matchAll(/href="#([^"]+)"/g)) {
    assert.ok(ids.includes(target), `anchor #${target} has no target`);
  }
});

test('index.html renders one section per chapter with matching scenes', async () => {
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  const scenes = [...html.matchAll(/data-scene="([^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual(scenes, chapters.map((chapter) => chapter.scene));
  for (const chapter of chapters) {
    assert.ok(html.includes(`id="${chapter.id}"`), `missing section #${chapter.id}`);
  }
});

test('article and destination triggers in the markup resolve to data', async () => {
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  for (const [, key] of html.matchAll(/data-article="([^"]+)"/g)) {
    assert.ok(articles[key], `data-article="${key}" has no article`);
  }
  const explore = await readFile(new URL('../explore.html', import.meta.url), 'utf8');
  for (const [, key] of explore.matchAll(/data-target="([^"]+)"/g)) {
    assert.ok(bodies[key], `explore.html target "${key}" is not a body`);
  }
});

test('explore.html loads only files that exist', async () => {
  const html = await readFile(new URL('../explore.html', import.meta.url), 'utf8');
  const local = [...html.matchAll(/(?:href|src)="\.\/([^"]+)"/g)].map((match) => match[1]);
  for (const file of local) {
    assert.ok(existsSync(new URL(`../${file}`, import.meta.url)), `explore.html references missing ${file}`);
  }
});

/* ── Free-flight distance mapping ─────────────────────────────────────────── */

test('the free-flight HUD can invert the orbit layout exactly', async () => {
  const { orbitRadius, AU_UNITS } = await import('../src/engine/flight.mjs');

  // True scale must preserve orbital ratios — that is the entire promise of the
  // toggle. Neptune:Earth has to come out at 30.07, not "roughly thirty".
  const ratio = orbitRadius(30.07, false) / orbitRadius(1, false);
  assert.ok(Math.abs(ratio - 30.07) < 1e-9, `true-scale ratio was ${ratio}`);

  // Compressed mode is a power law; Mercury must still sit outside the Sun.
  assert.ok(orbitRadius(0.307, true) > 7, 'Mercury would be inside the Sun');
  assert.ok(orbitRadius(30.07, true) < 120, 'compressed Neptune is off screen');
  assert.ok(orbitRadius(30.07, true) > orbitRadius(1, true), 'compressed order is wrong');

  // The HUD reports AU by inverting whichever mapping is active. It has to
  // round-trip, or the range readout is fiction.
  for (const compressed of [true, false]) {
    for (const au of [0.05, 0.387, 1, 5.2, 30.07, 67]) {
      const units = orbitRadius(au, compressed);
      const back = compressed
        ? Math.pow(Math.max(0, units - 6) / 10, 1 / 0.55)
        : units / AU_UNITS;
      assert.ok(Math.abs(back - au) < 1e-6,
        `${au} AU round-tripped to ${back} (compressed=${compressed})`);
    }
  }
});

test('the atlas counts match the data it claims to describe', async () => {
  const { groups, byGroup, bodyList } = await import('../src/data.mjs');

  // "Eight planets, five dwarf planets" appears on the free-flight page, so the
  // data has to agree or the two pages contradict each other.
  assert.equal(byGroup('planet').length, 8, 'the story page and explore.html both claim eight planets');
  assert.equal(byGroup('dwarf').length, 5, 'five dwarf planets is the accepted IAU count');

  // The story page says "twenty-five worlds" above the atlas index.
  assert.equal(bodyList.length, 25);

  // Every body must belong to exactly one group that the index will render,
  // or it silently disappears from the atlas.
  const known = new Set(groups.map((group) => group.id));
  for (const body of bodyList) {
    assert.ok(known.has(body.group), `${body.id} has unknown group "${body.group}"`);
  }

  // And the group counts must add up to the list, with no body counted twice.
  const total = groups.reduce((sum, group) => sum + byGroup(group.id).length, 0);
  assert.equal(total, bodyList.length, 'a body is missing from every group, or duplicated');
});

test('Vesta is not passed off as a dwarf planet', async () => {
  const { bodies, byGroup } = await import('../src/data.mjs');
  // Vesta is a protoplanet / asteroid. It sat in the dwarf-planet group while
  // the free-flight page said there are five, so the atlas implied six.
  assert.ok(!byGroup('dwarf').some((body) => body.id === 'vesta'));
  assert.equal(bodies.vesta.group, 'small');
  assert.match(bodies.vesta.type, /PROTOPLANET/);
});

test('each scale-ladder rung is labelled with its own order of magnitude', async () => {
  const { cosmicLadder } = await import('../src/data.mjs');

  const superscript = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };
  const toSuperscript = (n) => String(n).split('').map((digit) => superscript[digit]).join('');

  // Four rungs used to be off by one or two orders — Earth read 10⁵ m (100 km)
  // next to a detail line about a 12,742 km diameter — so the label has to be
  // derived from `size`, not written by hand.
  for (const rung of cosmicLadder) {
    const expected = `10${toSuperscript(Math.floor(Math.log10(rung.size)))} m`;
    assert.equal(rung.scale, expected, `${rung.label} is labelled ${rung.scale}`);
  }

  // And the ladder must actually climb.
  for (let i = 1; i < cosmicLadder.length; i++) {
    assert.ok(cosmicLadder[i].size > cosmicLadder[i - 1].size,
      `${cosmicLadder[i].label} does not exceed ${cosmicLadder[i - 1].label}`);
  }
});

test('a star’s stated radius matches its own radius field', async () => {
  const { bodies } = await import('../src/data.mjs');
  const sunRadius = bodies.sun.radiusKm;

  // Betelgeuse's fact card read "~764 × the Sun's" while its radius field
  // implied 886 — the two numbers are shown in the same panel.
  for (const [id, body] of Object.entries(bodies)) {
    const fact = body.facts?.find(([term]) => term === 'Radius');
    if (!fact) continue;
    const stated = Number(fact[1].match(/[\d,.]+/)?.[0]?.replace(/,/g, ''));
    if (!Number.isFinite(stated)) continue;
    const implied = body.radiusKm / sunRadius;
    assert.ok(Math.abs(stated - implied) / implied < 0.02,
      `${id} states ${stated} solar radii but its radius field implies ${implied.toFixed(0)}`);
  }
});

test('every body yields a legible UI accent', async () => {
  const { bodies, accentFrom, contrastOn } = await import('../src/data.mjs');

  // palette[0] is a 3D swatch colour. Earth's is #0b2f63 — 1.5:1 on the page
  // background — and it was being used directly as --solar, which painted the
  // hero title in near-invisible navy. accentFrom must return something that
  // clears WCAG AA for the small labels it is used on.
  for (const [id, body] of Object.entries(bodies)) {
    const accent = accentFrom(body.palette);
    const ratio = contrastOn(accent);
    assert.ok(ratio >= 4.5, `${id} accent ${accent} is only ${ratio.toFixed(1)}:1`);
    assert.match(accent, /^#[0-9a-f]{6}$/i, `${id} accent is not a hex colour`);
  }

  // A palette that is already legible must pass through untouched — the hue is
  // the point, so do not lighten colours that do not need it.
  assert.equal(accentFrom(['#fff3c4', '#ffb03a', '#ff5e1f']), '#fff3c4');
});

test('offline snapshots reference real files', async () => {
  const { existence } = await import('node:fs');
  const { offlineSnapshots } = await import('../src/data/space.mjs');
  const { existsSync } = await import('node:fs');

  // The APOD fallback paints a bundled image. A wrong path there turns the
  // offline experience into a broken-image card, which the network path is
  // specifically designed to avoid.
  const url = offlineSnapshots.apod.url.replace(/^\.\//, '');
  assert.ok(existsSync(new URL(`../${url}`, import.meta.url)), `missing ${url}`);

  const neo = offlineSnapshots.neo;
  assert.ok(neo.count > 0 && neo.items.length > 0);
  assert.ok(neo.closest.lunar > 0);
  assert.ok(offlineSnapshots.iss.altitude > 300);
});

test('every body carries at least one surface annotation', async () => {
  const { bodyList, hotspotsFor, contrastOn } = await import('../src/data.mjs');

  // The atlas draws hotspot labels for whatever this returns. A body with none
  // is a silently empty experience, and there is no UI cue that it is missing.
  for (const body of bodyList) {
    const spots = hotspotsFor(body.id);
    assert.ok(spots.length >= 1, `${body.id} has no surface annotation`);
    for (const spot of spots) {
      assert.ok(spot.name && spot.name.length > 1, `${body.id} has an unnamed spot`);
      assert.ok(spot.note && spot.note.length > 10, `${body.id}/${spot.name} has no note`);
      assert.ok(spot.lat >= -90 && spot.lat <= 90, `${body.id}/${spot.name} latitude out of range`);
      assert.ok(spot.lon >= -180 && spot.lon <= 360, `${body.id}/${spot.name} longitude out of range`);
    }
  }
});
