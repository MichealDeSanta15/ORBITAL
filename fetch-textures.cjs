const https = require('https');
const fs = require('fs');

async function fetchWikiImage(query, filename) {
  const apiUrl = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(query)}&gsrnamespace=6&gsrlimit=3&prop=imageinfo&iiprop=url&format=json`;
  
  console.log(`Searching for: ${query}`);
  
  return new Promise((resolve, reject) => {
    https.get(apiUrl, { headers: { 'User-Agent': 'OrbitalBot/1.0' } }, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          const json = JSON.parse(data);
          if (!json.query || !json.query.pages) {
            console.log(`No results for ${query}`);
            return resolve(false);
          }
          
          const pages = Object.values(json.query.pages);
          let imageUrl = null;
          for (const page of pages) {
            if (page.imageinfo && page.imageinfo.length > 0) {
              const url = page.imageinfo[0].url;
              if (url.endsWith('.jpg') || url.endsWith('.png') || url.endsWith('.jpeg')) {
                imageUrl = url;
                break;
              }
            }
          }
          
          if (!imageUrl) {
            console.log(`No valid image format for ${query}`);
            return resolve(false);
          }
          
          console.log(`Downloading ${imageUrl} to ${filename}...`);
          const file = fs.createWriteStream(filename);
          https.get(imageUrl, (res2) => {
            res2.pipe(file);
            file.on('finish', () => {
              file.close();
              console.log(`Saved ${filename}`);
              resolve(true);
            });
          }).on('error', err => {
            fs.unlink(filename, () => {});
            reject(err);
          });
        } catch (e) {
          reject(e);
        }
      });
    }).on('error', reject);
  });
}

async function run() {
  await fetchWikiImage('Proxima Centauri b surface texture map', 'src/textures/proxima_b.jpg');
  await fetchWikiImage('TRAPPIST-1e surface texture map', 'src/textures/trappist_1e.jpg');
  await fetchWikiImage('Kepler-186f surface map', 'src/textures/kepler_186f.jpg');
  await fetchWikiImage('55 Cancri e surface', 'src/textures/cancri_55_e.jpg');
}

run().catch(console.error);
