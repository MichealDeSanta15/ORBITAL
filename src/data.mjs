export const planets = {
  earth: { name: 'Earth', type: 'TERRESTRIAL / 03', description: 'A living ocean world. The only place in the universe where life is known to exist.', diameter: '12,742 km', year: '365.25 days', distance: '149.6 million km', kind: 0, colors: ['#092f63', '#406753', '#b5bfa1'] },
  mars: { name: 'Mars', type: 'TERRESTRIAL / 04', description: 'A world of iron-red deserts, enormous volcanoes, and riverbeds that tell the story of ancient water.', diameter: '6,779 km', year: '687 Earth days', distance: '227.9 million km', kind: 1, colors: ['#51281f', '#bd7050', '#dfb38b'] },
  saturn: { name: 'Saturn', type: 'GAS GIANT / 06', description: 'An immense world wrapped in rings of ice and rock. Its average density is lower than that of water.', diameter: '116,460 km', year: '29.4 Earth years', distance: '1.43 billion km', kind: 2, colors: ['#6d5943', '#cbb28c', '#e8d9b7'] },
  neptune: { name: 'Neptune', type: 'ICE GIANT / 08', description: 'Cold, remote, and astonishingly dynamic. Powerful winds sweep through this distant ice giant’s atmosphere.', diameter: '49,244 km', year: '164.8 Earth years', distance: '4.50 billion km', kind: 3, colors: ['#13384b', '#508597', '#a1bec7'] }
};
export const chapters = ['ORIGIN', 'LEAVING HOME', 'OTHER WORLDS', 'STELLAR NURSERY', 'EVENT HORIZON', 'COSMIC OCEAN', 'OUR MESSENGERS', 'BEYOND'];
export const articles = {
  horizon: { title: 'The event horizon', tag: 'GRAVITY / EXTREME PHYSICS', body: 'The event horizon is the boundary beyond which no signal can reach a distant observer. It is not a solid surface.\n\nThe glowing disk in this experience represents hot material orbiting outside a black hole. Real black-hole images are shaped by gravity bending light, viewing angle, and the motion of the gas. This scene is an artistic interpretation, not a scientific simulation.\n\nBlack holes do not pull in everything in the universe. Far away, their gravitational influence behaves like that of any other object of the same mass.', url: 'https://science.nasa.gov/universe/black-holes/' },
  voyager: { title: 'Voyager 1', tag: 'LAUNCHED SEPTEMBER 5, 1977', body: 'Voyager 1 explored Jupiter and Saturn before continuing toward interstellar space. In August 2012, it crossed the heliopause, the boundary where the Sun’s solar wind gives way to the interstellar medium.\n\nCrossing that boundary does not mean leaving every part of the solar system: the distant Oort Cloud extends much farther.\n\nThe spacecraft carries a Golden Record, a collection of sounds and images selected to convey the diversity of life and culture on Earth.', url: 'https://science.nasa.gov/mission/voyager/' },
  webb: { title: 'James Webb', tag: 'LAUNCHED DECEMBER 25, 2021', body: 'The James Webb Space Telescope observes primarily in infrared light. Its segmented, 6.5-metre primary mirror gathers faint light from distant galaxies and reveals regions obscured by dust.\n\nWebb orbits the Sun near the Sun–Earth L2 point, roughly 1.5 million kilometres from Earth. A multilayer sunshield helps its instruments stay cold enough to detect faint infrared signals.\n\nFrom early galaxies to the atmospheres of exoplanets, Webb investigates how the universe became the place we know.', url: 'https://science.nasa.gov/mission/webb/' },
  perseverance: { title: 'Perseverance', tag: 'LANDED FEBRUARY 18, 2021', body: 'NASA’s Perseverance rover explores Jezero Crater, a region that once held a lake and river delta. Its mission includes investigating ancient environments and searching for signs of past microbial life.\n\nThe rover studies rock chemistry and geology, and collects carefully selected samples. Finding environments that could once support life is not the same as confirming that life existed.\n\nEvery observation adds another piece to the story of a planet that changed dramatically over billions of years.', url: 'https://science.nasa.gov/mission/mars-2020-perseverance/' }
};
export const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value));
export function scrollProgress(scroll, documentHeight, viewportHeight) {
  const distance = documentHeight - viewportHeight;
  return distance <= 0 ? 0 : clamp(scroll / distance);
}
export function seededRandom(seed = 42) {
  let state = seed >>> 0;
  return () => { state = (Math.imul(1664525, state) + 1013904223) >>> 0; return state / 4294967296; };
}
