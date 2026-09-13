const https = require('https');
const fs = require('fs');

const url = "https://upload.wikimedia.org/wikipedia/commons/4/47/Black_hole_-_Messier_87_crop_max_res.jpg";

https.get(url, { headers: { 'User-Agent': 'Mozilla/5.0' } }, (res) => {
  const file = fs.createWriteStream('src/textures/sgr_a.jpg');
  res.pipe(file);
  file.on('finish', () => {
    file.close();
    console.log("Downloaded M87 EHT image to sgr_a.jpg");
  });
}).on('error', (err) => {
  console.error("Error: ", err.message);
});
