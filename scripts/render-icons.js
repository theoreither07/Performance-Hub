// Rendert die App-Icons aus public/icons/icon.svg (node scripts/render-icons.js).
// "any": abgerundetes Quadrat; "maskable": vollflaechig, damit Android/Chrome
// es in Kreis/Squircle zuschneiden kann (Motiv liegt in der sicheren Zone).
const fs = require("fs");
const path = require("path");
const sharp = require("sharp");

const dir = path.join(__dirname, "..", "public", "icons");
const svg = fs.readFileSync(path.join(dir, "icon.svg"), "utf8");
// Maskable: Ecken nicht runden (rx entfernen), Launcher maskiert selbst
const maskable = svg.replace(/<rect width="512" height="512" rx="\d+"/, '<rect width="512" height="512"');

async function out(src, size, name) {
  await sharp(Buffer.from(src), { density: 384 }).resize(size, size).png().toFile(path.join(dir, name));
  console.log("ok", name);
}

(async () => {
  await out(svg, 512, "icon-512.png");
  await out(svg, 192, "icon-192.png");
  await out(svg, 32, "favicon-32.png");
  // iOS rundet selbst -> vollflaechig
  await out(maskable, 180, "icon-180.png");
  await out(maskable, 512, "icon-maskable-512.png");
  await out(maskable, 192, "icon-maskable-192.png");
})();
