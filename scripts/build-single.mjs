#!/usr/bin/env node
/**
 * Optional single-file offline bundler:
 * Packs modular index.html + css/* + js/** + assets/** back into a single
 * self-contained HTML file at dist/fengsheng-single.html (zero dependencies).
 *
 * Usage: node scripts/build-single.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'dist');
const OUT_FILE = path.join(OUT_DIR, 'fengsheng-single.html');

const MIME = {
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.svg': 'image/svg+xml'
};

function walk(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

let html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

const stripQ = (u) => u.split('?')[0];

// 1. Inline apple-touch-icon and collect lazy-prefetched scripts for offline single-file inlining
html = html.replace(/<link rel="apple-touch-icon" href="([^"]+)">/, (_, href) => {
  const raw = fs.readFileSync(path.join(ROOT, stripQ(href)));
  return `<link rel="apple-touch-icon" href="data:image/png;base64,${raw.toString('base64')}">`;
});
const lazyScripts = [];
html = html.replace(/<link rel="prefetch" as="script" href="([^"]+)">\n?/g, (_, href) => {
  lazyScripts.push(stripQ(href));
  return '';
});
html = html.replace(/<link rel="prefetch" as="style" href="([^"]+)">\n?/g, (_, href) => {
  const css = fs.readFileSync(path.join(ROOT, stripQ(href)), 'utf8');
  return `<style>\n${css.trimEnd()}\n</style>\n`;
});
html = html.replace(/<link rel="(?:manifest|preload)"[^>]*>\n?/g, '');

// 2. Inline CSS stylesheets (converting url("../assets/...") in tokens.css to data URIs)
html = html.replace(/<link rel="stylesheet" href="([^"]+)">/g, (_, href) => {
  let css = fs.readFileSync(path.join(ROOT, stripQ(href)), 'utf8');
  css = css.replace(/url\(["']?\.\.\/(assets\/[^)"']+)["']?\)/g, (__, rel) => {
    const ext = path.extname(rel).toLowerCase();
    const mime = MIME[ext] || 'application/octet-stream';
    const b64 = fs.readFileSync(path.join(ROOT, rel)).toString('base64');
    return `url("data:${mime};base64,${b64}")`;
  });
  return `<style>\n${css.trimEnd()}\n</style>`;
});

// 3. Build FS.ASSETS map for all runtime assets (cards, roles, ui emblems/flags/banners, audio, voice)
const assetsMap = {};
const allAssetFiles = walk(path.join(ROOT, 'assets')).sort();
for (const abs of allAssetFiles) {
  const rel = path.relative(ROOT, abs).replace(/\\/g, '/');
  if (rel === 'assets/ui/apple-touch-icon.png') continue;
  const ext = path.extname(rel).toLowerCase();
  assetsMap[rel] = {
    type: MIME[ext] || 'application/octet-stream',
    b64: fs.readFileSync(abs).toString('base64')
  };
}
const assetsScript = `<script>\nvar FS = globalThis.FS || (globalThis.FS = {});\nFS.SINGLE = true;\nFS.ASSETS = ${JSON.stringify(assetsMap)};\n</script>`;

// 4. Inline JS modules (injecting FS.ASSETS before cards.js and lazy tutorial scripts before main.js)
html = html.replace(/<script(?:\s+defer)?\s+src="([^"]+)"><\/script>/g, (_, src) => {
  const rel = stripQ(src);
  const code = fs.readFileSync(path.join(ROOT, rel), 'utf8').trimEnd();
  let prefix = rel === 'js/data/cards.js' ? `${assetsScript}\n` : '';
  if (rel === 'js/app/main.js' && lazyScripts.length) {
    prefix += lazyScripts.map((ls) => `<script>\n${fs.readFileSync(path.join(ROOT, ls), 'utf8').trimEnd()}\n</script>\n`).join('');
  }
  return `${prefix}<script>\n${code}\n</script>`;
});

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(OUT_FILE, html, 'utf8');
console.log(`Built single-file bundle: ${OUT_FILE} (${(Buffer.byteLength(html) / (1024 * 1024)).toFixed(2)} MB)`);
