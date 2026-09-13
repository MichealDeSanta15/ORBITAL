import { mkdir } from 'node:fs/promises';
import fs from 'node:fs';
import https from 'node:https';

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
  'pluto.jpg': 'https://upload.wikimedia.org/wikipedia/commons/9/91/Pluto_Global_Map.jpg',
  
  // New Moons
  'io.jpg': 'https://upload.wikimedia.org/wikipedia/commons/7/7b/Io_highest_resolution_true_color.jpg',
  'europa.jpg': 'https://upload.wikimedia.org/wikipedia/commons/e/e4/Europa-map-voyager_galileo.jpg',
  'ganymede.jpg': 'https://upload.wikimedia.org/wikipedia/commons/f/f2/Ganymede_map_PIA19661.jpg',
  'callisto.jpg': 'https://upload.wikimedia.org/wikipedia/commons/c/c5/Callisto_map_voyager_galileo.jpg',
  'titan.jpg': 'https://upload.wikimedia.org/wikipedia/commons/9/91/Titan_global_map_2015.jpg',
  'enceladus.jpg': 'https://upload.wikimedia.org/wikipedia/commons/c/c2/Enceladus_map.jpg',
  
  // Dwarf Planets
  'ceres.jpg': 'https://upload.wikimedia.org/wikipedia/commons/9/9d/Ceres_RC3_map_April_2015.jpg',
  'vesta.jpg': 'https://upload.wikimedia.org/wikipedia/commons/0/07/Vesta_map.jpg',
  'eris.jpg': 'https://upload.wikimedia.org/wikipedia/commons/4/4c/Iapetus_map.jpg', // Proxy: Iapetus (two-tone icy)
  'makemake.jpg': 'https://upload.wikimedia.org/wikipedia/commons/3/37/Rhea_map.jpg', // Proxy: Rhea (cratered)
  'haumea.jpg': 'https://upload.wikimedia.org/wikipedia/commons/3/30/Dione_map.jpg', // Proxy: Dione (icy wisps)
};

async function download() {
  await mkdir('src/textures', { recursive: true });
  for (const [filename, url] of Object.entries(urls)) {
    console.log(`Downloading ${filename}...`);
    try {
      const response = await fetch(url, {
        headers: {
          'User-Agent': 'OrbitalUniverseExplorerBot/1.0 (https://github.com/MichealDeSanta15/space-exploration)'
        }
      });
      if (!response.ok) {
         console.error(`HTTP Error ${response.status} for ${filename}`);
         continue;
      }
      const buffer = await response.arrayBuffer();
      fs.writeFileSync(`src/textures/${filename}`, Buffer.from(buffer));
      console.log(`Saved ${filename} (${buffer.byteLength} bytes)`);
      
      // Delay to respect rate limits
      await new Promise(r => setTimeout(r, 1500));
    } catch (err) {
      console.error(`Failed ${filename}: ${err.message}`);
    }
  }
}

download();
