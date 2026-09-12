import { mkdir, writeFile } from 'node:fs/promises';

const urls = {
  'earth.jpg': 'https://www.solarsystemscope.com/textures/download/2k_earth_daymap.jpg',
  'earth_clouds.jpg': 'https://www.solarsystemscope.com/textures/download/2k_earth_clouds.jpg',
  'mars.jpg': 'https://www.solarsystemscope.com/textures/download/2k_mars.jpg',
  'saturn.jpg': 'https://www.solarsystemscope.com/textures/download/2k_saturn.jpg',
  'saturn_ring.png': 'https://www.solarsystemscope.com/textures/download/2k_saturn_ring_alpha.png',
  'neptune.jpg': 'https://www.solarsystemscope.com/textures/download/2k_neptune.jpg'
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
