// Run a TypeScript file from this folder against the app's own code.
//
//   node scripts/training-plan/run.mjs analyze <dataDir>
//   node scripts/training-plan/run.mjs check   <plan.csv> [outDir] [cycleDays]
//   node scripts/training-plan/run.mjs to-sql  <parsed.json> <ownerId> [planId expectedMd5]
//
// Bundled with esbuild (already here through Astro) because the app's modules
// use the `@/` alias and a `?raw` markdown import, which node cannot resolve.
// The point is that nothing here re-implements a measurement: set counts,
// adherence, set time and the import gate are the ones the app shows.
import { build } from 'esbuild';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const [name, ...args] = process.argv.slice(2);
if (!['analyze', 'check', 'to-sql'].includes(name)) {
  console.error('usage: run.mjs analyze|check|to-sql …');
  process.exit(2);
}

const dir = mkdtempSync(join(tmpdir(), 'training-plan-'));
const outfile = join(dir, 'out.cjs');
try {
  await build({
    entryPoints: [join(here, `${name}.ts`)],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    logLevel: 'error',
    alias: { '@': join(root, 'src') },
    external: ['exceljs'],
    plugins: [
      {
        name: 'raw',
        setup(b) {
          b.onResolve({ filter: /\?raw$/ }, (a) => ({ path: resolve(a.resolveDir, a.path.slice(0, -4)), namespace: 'raw' }));
          b.onLoad({ filter: /.*/, namespace: 'raw' }, (a) => ({ contents: readFileSync(a.path, 'utf8'), loader: 'text' }));
        },
      },
    ],
  });
  process.argv = [process.argv[0], outfile, ...args.map((a) => (a.includes('/') || a.includes('.') ? resolve(a) : a))];
  createRequire(import.meta.url)(outfile);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
