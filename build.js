// ============================================
// Build Script for Bundling WebLLM
// Uses esbuild to bundle ES modules for Chrome extension
// ============================================

import * as esbuild from 'esbuild';
import { copyFile, mkdir, cp, readFile, writeFile } from 'fs/promises';
import { existsSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

console.log("[Build] Starting build process...");

try {
  // Create dist directory if it doesn't exist
  if (!existsSync('dist')) {
    await mkdir('dist', { recursive: true });
  }

  // Bundle background-webllm.js with WebLLM dependencies
  await esbuild.build({
    entryPoints: ['background-webllm.js'],
    bundle: true,
    outfile: 'dist/background.bundle.js',
    format: 'esm',
    platform: 'browser',
    target: 'chrome96',
    sourcemap: true,
    minify: false, // Keep readable for debugging
    external: [], // Bundle everything
    loader: {
      '.wasm': 'file',
    },
    logLevel: 'info',
  });

  console.log("[Build] ✓ Background script bundled successfully");

  // Copy necessary files to dist
  console.log("[Build] Copying extension files...");

  await copyFile('content.js', 'dist/content.js');
  await copyFile('tooltip-actions.js', 'dist/tooltip-actions.js');
  await copyFile('tooltip.css', 'dist/tooltip.css');

  // The manifest is copied into dist/, so its internal paths must be
  // relative to dist/ — the service worker path needs rewriting
  // (the root manifest points at dist/background.bundle.js for
  //  running the extension from the project root)
  const manifest = JSON.parse(await readFile('manifest.json', 'utf8'));
  manifest.background.service_worker = 'background.bundle.js';
  await writeFile('dist/manifest.json', JSON.stringify(manifest, null, 2) + '\n');

  // Copy popup directory
  await cp('popup', 'dist/popup', { recursive: true });

  // Copy dictionary page directory
  await cp('dictionary', 'dist/dictionary', { recursive: true });
  await cp('selection', 'dist/selection', { recursive: true });
  await cp('pdf', 'dist/pdf', { recursive: true });
  const pdfVendor = 'dist/pdf/vendor';
  await mkdir(pdfVendor, { recursive: true });
  for (const file of ['pdf.mjs', 'pdf.worker.mjs']) {
    await copyFile(`node_modules/pdfjs-dist/build/${file}`, `${pdfVendor}/${file}`);
  }
  await copyFile('node_modules/pdfjs-dist/web/pdf_viewer.css', `${pdfVendor}/pdf_viewer.css`);
  for (const directory of ['cmaps', 'standard_fonts', 'wasm']) {
    await cp(`node_modules/pdfjs-dist/${directory}`, `${pdfVendor}/${directory}`, { recursive: true });
  }
  // The root manifest is also supported for development loading.
  await cp(pdfVendor, 'pdf/vendor', { recursive: true });

  // Copy icons directory
  await cp('icons', 'dist/icons', { recursive: true });

  console.log("[Build] ✓ Extension files copied");
  console.log("[Build] Output: dist/");
  console.log("[Build] Build complete!");
  console.log("\n[Build] To load the extension:");
  console.log("[Build] 1. Open Chrome and go to chrome://extensions/");
  console.log("[Build] 2. Enable 'Developer mode'");
  console.log("[Build] 3. Click 'Load unpacked' and select the 'dist' folder");

} catch (error) {
  console.error("[Build] Build failed:", error);
  process.exit(1);
}
