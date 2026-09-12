import { mkdir, writeFile } from 'node:fs/promises';

const urls = {
  'earth.jpg': 'https://www.solarsystemscope.com/textures/download/2k_earth_daymap.jpg',
  'earth_clouds.jpg': 'https://www.solarsystemscope.com/textures/download/2k_earth_clouds.jpg',
  'mars.jpg': 'https://www.solarsystemscope.com/textures/download/2k_mars.jpg',
  'saturn.jpg': 'https://www.solarsystemscope.com/textures/download/2k_saturn.jpg',
  'saturn_ring.png': 'https://www.solarsystemscope.com/textures/download/2k_saturn_ring_alpha.png',
  'neptune.jpg': 'https://www.solarsystemscope.com/textures/download/2k_neptune.jpg',
  'sun.jpg': 'https://www.solarsystemscope.com/textures/download/2k_sun.jpg',
  'mercury.jpg': 'https://www.solarsystemscope.com/textures/download/2k_mercury.jpg',
  'venus_surface.jpg': 'https://www.solarsystemscope.com/textures/download/2k_venus_surface.jpg',
  'venus_atmosphere.jpg': 'https://www.solarsystemscope.com/textures/download/2k_venus_atmosphere.jpg',
  'moon.jpg': 'https://www.solarsystemscope.com/textures/download/2k_moon.jpg',
  'jupiter.jpg': 'https://www.solarsystemscope.com/textures/download/2k_jupiter.jpg',
  'uranus.jpg': 'https://www.solarsystemscope.com/textures/download/2k_uranus.jpg',
  'pluto.jpg': 'https://upload.wikimedia.org/wikipedia/commons/9/91/Pluto_Global_Map.jpg'
};

async function download() {
  await mkdir('src/textures', { recursive: true });
  for (const [filename, url] of Object.entries(urls)) {
    console.log(`Downloading ${filename}...`);
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const buffer = await response.arrayBuffer();
      await writeFile(`src/textures/${filename}`, Buffer.from(buffer));
      console.log(`Saved ${filename}`);
    } catch (err) {
      console.error(`Failed to download ${filename}:`, err);
    }
  }
}

download();
