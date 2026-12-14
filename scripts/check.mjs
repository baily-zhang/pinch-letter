#!/usr/bin/env node
// Zero-dependency sanity check before running or deploying: node scripts/check.mjs
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const at = (file) => path.join(root, file);
const read = (file) => (existsSync(at(file)) ? readFileSync(at(file), 'utf8') : '');

const REQUIRED = [
  'index.html',
  'app/index.html',
  'apps/index.html',
  'assets/favicon.svg',
  ...['base', 'app', 'landing'].map((n) => `assets/css/${n}.css`),
  ...[
    'audio', 'camera', 'config', 'demo', 'gestures', 'i18n', 'landing', 'letter',
    'main', 'panel', 'recorder', 'smoothing', 'tracker',
  ].map((n) => `assets/js/${n}.js`),
  ...['effects', 'filters', 'hands'].map((n) => `assets/js/render/${n}.js`),
  'vendor/mediapipe/vision_bundle.mjs',
  'vendor/mediapipe/wasm/vision_wasm_internal.js',
  'vendor/mediapipe/wasm/vision_wasm_internal.wasm',
  'vendor/mediapipe/LICENSE',
  'vendor/mediapipe/NOTICE',
  'vendor/models/hand_landmarker.task',
  'vendor/models/blaze_face_short_range.tflite',
  ...[500, 600, 700].map((w) => `vendor/fonts/poppins-latin-${w}-normal.woff2`),
  'vendor/fonts/OFL.txt',
  'scripts/serve.mjs',
  'scripts/clone-voice.mjs',
  'package.json',
  'README.md',
  'README.en.md',
  'AGENTS.md',
  'CLAUDE.md',
  'LICENSE',
  'THIRD_PARTY_NOTICES.md',
  '.gitignore',
  '.env.example',
  'vercel.json',
  '.vercelignore',
  'netlify.toml',
  '_headers',
  '.nojekyll',
  '.github/workflows/pages.yml',
];

let failed = 0;
function report(name, problems) {
  console.log(`${problems.length ? 'FAIL' : 'pass'}  ${name}`);
  for (const problem of problems) console.log(`      ${problem}`);
  if (problems.length) failed++;
}

// 1. Required files exist and are not empty (.nojekyll is meant to be empty).
report(
  `required files (${REQUIRED.length})`,
  REQUIRED.flatMap((file) => {
    if (!existsSync(at(file))) return [`missing: ${file}`];
    return file !== '.nojekyll' && statSync(at(file)).size === 0 ? [`empty: ${file}`] : [];
  }),
);

// 2. Relative import specifiers in assets/js resolve to real files.
function scripts(dir) {
  if (!existsSync(at(dir))) return [];
  return readdirSync(at(dir), { withFileTypes: true }).flatMap((entry) => {
    const file = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return scripts(file);
    return /\.m?js$/.test(entry.name) ? [file] : [];
  });
}

// import x from '…', export … from '…', import '…', import('…')
const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"])(\.{1,2}\/[^'"\n]+)\1/g;
let specifiers = 0;
const broken = scripts('assets/js').flatMap((file) => {
  const code = read(file).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  return [...code.matchAll(SPECIFIER)].flatMap(([, , spec]) => {
    specifiers++;
    const target = path.resolve(path.dirname(at(file)), spec);
    return existsSync(target) && statSync(target).isFile() ? [] : [`${file} -> ${spec}`];
  });
});
report(`relative imports in assets/js (${specifiers})`, specifiers ? broken : ['no imports found']);

// 3. Secrets: .env must be ignored by git and by Vercel uploads, and never tracked.
const secrets = [];
for (const file of ['.gitignore', '.vercelignore']) {
  if (!read(file).split(/\r?\n/).some((line) => line.trim() === '.env')) secrets.push(`${file} must list .env`);
}
if (existsSync(at('.git'))) {
  try {
    const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' })
      .split('\0')
      .filter((file) => /(^|\/)\.env(\.|$)/.test(file) && !file.endsWith('.env.example'));
    secrets.push(...tracked.map((file) => `tracked by git: ${file} (git rm --cached it and rotate the keys)`));
  } catch (error) {
    secrets.push(`could not ask git which files are tracked: ${error.message}`);
  }
}
report('no .env can be committed or uploaded', secrets);

// 4. The app page must keep connecting to its own origin only (see README, Privacy).
const connect = /http-equiv="Content-Security-Policy"[^>]*\bconnect-src ([^;"]+)/i.exec(read('app/index.html'))?.[1];
const outside = (connect ?? '').trim().split(/\s+/).filter((s) => !["'self'", 'blob:', 'data:'].includes(s));
report(
  "app/index.html keeps a connect-src limited to 'self'",
  connect && !outside.length ? [] : [connect ? `extra sources: ${outside.join(' ')}` : 'no connect-src policy found'],
);

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
