// Package dist/ into a Chrome Web Store upload ZIP.
// Excludes sourcemaps (dev-only, 6+ MB) — everything else ships.
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';

const ROOT = '/Users/aaryan/Desktop/hover-explanation';
const DIST = path.join(ROOT, 'dist');
const manifest = JSON.parse(fs.readFileSync(path.join(DIST, 'manifest.json'), 'utf8'));
const version = manifest.version;

// Sanity checks that would fail the store review
const required = ['manifest.json', 'background.bundle.js', 'content.js', 'popup/popup.html', 'icons/icon128.png'];
for (const file of required) {
  if (!fs.existsSync(path.join(DIST, file))) {
    throw new Error(`Missing required file in dist/: ${file}`);
  }
}
const maps = [];
(function findMaps(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) findMaps(full);
    else if (entry.name.endsWith('.map')) maps.push(full);
  }
})(DIST);

const zipName = `explain-it-store-v${version}.zip`;
const zipPath = path.join(ROOT, zipName);
if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);

// zip -r with the sourcemaps explicitly excluded
execSync(`cd "${DIST}" && zip -rq "${zipPath}" . -x "*.map"`, { stdio: 'inherit' });

const sizeMb = (fs.statSync(zipPath).size / 1024 / 1024).toFixed(1);
console.log(`✓ ${zipName} (${sizeMb} MB)`);
console.log(`  sourcemaps excluded: ${maps.length} file(s)`);
console.log(`  version: ${version}`);
