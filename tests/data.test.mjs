import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { planets, chapters, articles, clamp, scrollProgress, seededRandom } from '../src/data.mjs';

test('progress clamps overscroll and handles documents shorter than viewport', () => {
  assert.equal(scrollProgress(500, 2000, 1000), .5);
  assert.equal(scrollProgress(-100, 2000, 1000), 0);
  assert.equal(scrollProgress(3000, 2000, 1000), 1);
  assert.equal(scrollProgress(1, 1000, 1000), 0);
  assert.equal(scrollProgress(1, 100, 1000), 0);
  assert.equal(clamp(10, 2, 7), 7);
});
test('procedural random values are deterministic and normalized', () => {
  const a = seededRandom(77), b = seededRandom(77);
  for (let i = 0; i < 10000; i++) { const value = a(); assert.equal(value, b()); assert.ok(value >= 0 && value < 1); }
  assert.notEqual(seededRandom(77)(), seededRandom(78)());
});
test('all destinations have complete content and valid palette colors', () => {
  assert.equal(Object.keys(planets).length, 4);
  for (const planet of Object.values(planets)) {
    for (const key of ['name', 'type', 'description', 'diameter', 'year', 'distance']) assert.ok(planet[key]?.length);
    assert.equal(planet.colors.length, 3);
    planet.colors.forEach((color) => assert.match(color, /^#[a-f0-9]{6}$/i));
  }
});
test('chapter links and interactive IDs resolve in HTML', async () => {
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
  assert.equal(new Set(ids).size, ids.length, 'IDs must be unique');
  for (const [, id] of html.matchAll(/href="#([^"]+)"/g)) assert.ok(ids.includes(id), id);
  assert.equal([...html.matchAll(/data-scene="/g)].length, chapters.length);
  for (const [, key] of html.matchAll(/data-article="([^"]+)"/g)) assert.ok(articles[key], key);
  for (const [, key] of html.matchAll(/data-planet="([^"]+)"/g)) assert.ok(planets[key], key);
});
test('field notes cite NASA pages', () => {
  for (const article of Object.values(articles)) { assert.ok(article.body.length > 200); assert.equal(new URL(article.url).hostname, 'science.nasa.gov'); }
});
