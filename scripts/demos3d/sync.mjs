// Copies the 3D demo files the app maps to out of a talktofit-3d-exercises
// checkout, and renders one still per clip.
//
// Usage: node scripts/demos3d/sync.mjs <checkout>
//
// The checkout is third-party: read what changed before syncing a new commit,
// and update the commit named in src/vendor/exercise-player/index.ts.
import { createServer } from 'node:http';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { MOVEMENT_DEMOS_3D } from '../../src/lib/movementDemos3d.ts';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const OUT = join(ROOT, 'public/demos3d');
const SKIN_PX = 1024; // upstream is 2048, far more than a ~300px canvas shows
const STILL_PX = 320;
const STILL_AT = 0.4; // how far through the loop the still is taken

const checkout = process.argv[2];
if (!checkout || !existsSync(join(checkout, 'data/catalog.json'))) {
  console.error('Usage: node scripts/demos3d/sync.mjs <talktofit-3d-exercises checkout>');
  process.exit(1);
}
const data = join(checkout, 'data');
const catalog = new Map(
  JSON.parse(readFileSync(join(data, 'catalog.json'), 'utf8')).map((e) => [e.id, e]),
);
const clips = [...new Set(Object.values(MOVEMENT_DEMOS_3D).map((d) => d.clip))].sort();

const files = new Set();
const muscles = {};
for (const id of clips) {
  const entry = catalog.get(id);
  if (!entry) throw new Error(`No clip "${id}" in the catalogue`);
  muscles[id] = entry.muscles;
  const clip = readFileSync(join(data, `clips/${id}-male.bin`));
  const h = JSON.parse(clip.subarray(8, clip.readUInt32LE(4)).toString());
  files.add(`clips/${id}-male.bin`);
  for (const ext of ['bin', 'json']) {
    files.add(`rigs/${h.rig}.${ext}`);
    const gear = [h.prop, h.stationary, ...(h.pieces ?? []).map((p) => p[0]), ...(h.rigid ?? [])];
    for (const name of gear.filter(Boolean)) files.add(`equipment/${name}.${ext}`);
  }
}

rmSync(OUT, { recursive: true, force: true });
for (const f of files) cpSync(join(data, f), join(OUT, f));
mkdirSync(join(OUT, 'skins'));
mkdirSync(join(OUT, 'stills'));
writeFileSync(
  join(OUT, 'LICENSE.txt'),
  `Bodies, clips and equipment: github.com/cihataykas/talktofit-3d-exercises\n\n${readFileSync(join(checkout, 'LICENSE'), 'utf8')}\n` +
    `equipment/gym-*: github.com/devteamdrew/gym3d\n\n${readFileSync(join(data, 'equipment/gym3d-LICENSE.txt'), 'utf8')}`,
);
writeFileSync(join(ROOT, 'src/lib/demos3dMuscles.json'), JSON.stringify(muscles, null, 1) + '\n');

const bundle = await build({
  stdin: {
    contents: `import { ExercisePlayer } from './src/vendor/exercise-player';
      const canvas = document.querySelector('canvas');
      const player = new ExercisePlayer(canvas, { data: '/demos3d' });
      window.still = async (id) => {
        await player.load(id, 'male');
        player.pause();
        player.controls.autoRotate = false;
        player.seek(player.frames * ${STILL_AT});
        player.renderer.render(player.scene, player.camera);
        return canvas.toDataURL('image/webp', 0.85);
      };`,
    resolveDir: ROOT,
  },
  bundle: true,
  format: 'esm',
  write: false,
});
const page = `<!doctype html><canvas style="width:${STILL_PX}px;height:${STILL_PX}px"></canvas><script type="module" src="/still.js"></script>`;
const server = createServer((req, res) => {
  if (req.url === '/') return res.writeHead(200, { 'content-type': 'text/html' }).end(page);
  if (req.url === '/still.js') {
    return res.writeHead(200, { 'content-type': 'text/javascript' }).end(bundle.outputFiles[0].text);
  }
  if (req.url === '/skin.jpg') return res.end(readFileSync(join(data, 'skins/male.jpg')));
  const file = join(ROOT, 'public', req.url);
  return existsSync(file) ? res.end(readFileSync(file)) : res.writeHead(404).end();
});
await new Promise((ready) => server.listen(0, '127.0.0.1', ready));

const save = (file, url) => writeFileSync(join(OUT, file), Buffer.from(url.split(',')[1], 'base64'));
const browser = await chromium.launch({
  args: ['--enable-unsafe-swiftshader'],
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
});
try {
  const tab = await browser.newPage();
  await tab.goto(`http://127.0.0.1:${server.address().port}/`);
  save(
    'skins/male.jpg',
    await tab.evaluate(async (px) => {
      const image = new Image();
      image.src = '/skin.jpg';
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = px;
      canvas.getContext('2d').drawImage(image, 0, 0, px, px);
      return canvas.toDataURL('image/jpeg', 0.85);
    }, SKIN_PX),
  );
  for (const id of clips) save(`stills/${id}.webp`, await tab.evaluate((i) => window.still(i), id));
} finally {
  await browser.close();
  server.close();
}
console.log(`${clips.length} clips, ${files.size} data files -> public/demos3d`);
