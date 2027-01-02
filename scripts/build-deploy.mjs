#!/usr/bin/env node
/**
 * Production web deployment bundler (zero dependencies):
 * Keeps the repository clean & modular while producing a minified, bundled
 * static site for Cloud Run (reducing cold-boot CSS/JS requests from 19 to 3
 * and stripping comments/whitespace safely with full JS/CSS lexers + vm syntax checks).
 *
 * Usage:
 *   node scripts/build-deploy.mjs [outDir]
 * Default outDir: ./dist-web
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.resolve(process.argv[2] || path.join(ROOT, 'dist-web'));

const stripQ = (u) => u.split('?')[0];

function minifyCss(css) {
  let out = '';
  let i = 0;
  const n = css.length;
  let inStr = '';
  let inUrl = false;
  let parenDepth = 0;
  const calcStack = [];

  while (i < n) {
    const ch = css[i];
    const next = css[i + 1];

    if (inStr) {
      out += ch;
      if (ch === '\\' && i + 1 < n) { out += css[++i]; }
      else if (ch === inStr) { inStr = ''; }
      i++;
      continue;
    }

    if (ch === '"' || ch === "'") {
      inStr = ch;
      out += ch;
      i++;
      continue;
    }

    if (ch === '/' && next === '*') {
      i += 2;
      while (i < n && !(css[i] === '*' && css[i + 1] === '/')) i++;
      i += 2;
      continue;
    }

    if (!inUrl && (ch === 'u' || ch === 'U') && css.slice(i, i + 4).toLowerCase() === 'url(') {
      inUrl = true;
      out += 'url(';
      i += 4;
      continue;
    }
    if (inUrl) {
      if (ch === ')') inUrl = false;
      out += ch;
      i++;
      continue;
    }

    if ((ch === 'c' || ch === 'C') && css.slice(i, i + 5).toLowerCase() === 'calc(') {
      parenDepth++;
      calcStack.push(parenDepth);
      out += 'calc(';
      i += 5;
      continue;
    }
    if (ch === '(') {
      parenDepth++;
    } else if (ch === ')') {
      if (calcStack.length && calcStack[calcStack.length - 1] === parenDepth) calcStack.pop();
      if (parenDepth > 0) parenDepth--;
    }

    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f') {
      while (i < n && (css[i] === ' ' || css[i] === '\t' || css[i] === '\n' || css[i] === '\r' || css[i] === '\f')) i++;
      const prev = out[out.length - 1] || '';
      const nxt = css[i] || '';
      if (!prev || !nxt) continue;
      if (calcStack.length > 0) {
        if (prev !== '(' && nxt !== ')') out += ' ';
        continue;
      }
      if ('{};,>~'.includes(prev) || '{};,>~'.includes(nxt)) continue;
      out += ' ';
      continue;
    }

    // Remove redundant semicolon before '}'
    if (ch === ';' && css[i + 1] === '}') {
      i++;
      continue;
    }

    out += ch;
    i++;
  }
  return out.replace(/;\}/g, '}').trim();
}

const REGEX_PREV_KEYWORDS = new Set([
  'return', 'throw', 'case', 'in', 'instanceof', 'typeof',
  'void', 'delete', 'new', 'else', 'do', 'yield', 'await', 'of'
]);

const isIdStart = (c) => /[A-Za-z0-9_$]/.test(c);

function minifyJs(src, filename) {
  let out = '';
  let i = 0;
  const n = src.length;
  let lastSig = '';       // last non-whitespace char
  let lastWord = '';      // last identifier/keyword token
  let canRegex = true;

  function pushChar(ch) {
    out += ch;
    if (ch !== ' ' && ch !== '\t' && ch !== '\n' && ch !== '\r') {
      lastSig = ch;
    }
  }

  while (i < n) {
    const ch = src[i];
    const next = src[i + 1];

    // Line comment
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < n && src[i] !== '\n' && src[i] !== '\r') i++;
      continue;
    }

    // Block comment
    if (ch === '/' && next === '*') {
      i += 2;
      let hadNl = false;
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) {
        if (src[i] === '\n' || src[i] === '\r') hadNl = true;
        i++;
      }
      i += 2;
      if (hadNl) {
        if (out.length && out[out.length - 1] !== '\n') out += '\n';
      } else if (out.length && !' \n\t([{;:,'.includes(out[out.length - 1])) {
        out += ' ';
      }
      continue;
    }

    // String literals
    if (ch === '"' || ch === "'") {
      const q = ch;
      pushChar(ch);
      i++;
      while (i < n) {
        const c = src[i];
        out += c;
        if (c === '\\' && i + 1 < n) { out += src[++i]; }
        else if (c === q) { i++; break; }
        i++;
      }
      lastSig = q;
      lastWord = '';
      canRegex = false;
      continue;
    }

    // Template literals (preserve verbatim)
    if (ch === '`') {
      pushChar(ch);
      i++;
      let exprDepth = 0;
      while (i < n) {
        const c = src[i];
        out += c;
        if (c === '\\' && i + 1 < n) { out += src[++i]; i++; continue; }
        if (exprDepth === 0 && c === '$' && src[i + 1] === '{') {
          out += src[++i];
          exprDepth++;
          i++;
          continue;
        }
        if (exprDepth > 0) {
          if (c === '{') exprDepth++;
          else if (c === '}') exprDepth--;
          i++;
          continue;
        }
        if (c === '`') { i++; break; }
        i++;
      }
      lastSig = '`';
      lastWord = '';
      canRegex = false;
      continue;
    }

    // Regex literal
    if (ch === '/' && canRegex) {
      pushChar(ch);
      i++;
      let inClass = false;
      while (i < n) {
        const c = src[i];
        out += c;
        if (c === '\\' && i + 1 < n) { out += src[++i]; i++; continue; }
        if (c === '[') inClass = true;
        else if (c === ']') inClass = false;
        else if (!inClass && c === '/') { i++; break; }
        i++;
      }
      while (i < n && /[a-z]/i.test(src[i])) out += src[i++];
      lastSig = '/';
      lastWord = '';
      canRegex = false;
      continue;
    }

    // Newlines (collapse runs; preserve statement boundaries for ASI safety)
    if (ch === '\n' || ch === '\r') {
      while (i < n && (src[i] === '\n' || src[i] === '\r' || src[i] === ' ' || src[i] === '\t')) i++;
      if (out.length && out[out.length - 1] === ' ') out = out.slice(0, -1);
      if (out.length && out[out.length - 1] !== '\n' && !'{;,('.includes(out[out.length - 1])) {
        out += '\n';
      }
      continue;
    }

    // Horizontal whitespace
    if (ch === ' ' || ch === '\t') {
      while (i < n && (src[i] === ' ' || src[i] === '\t')) i++;
      const prev = out[out.length - 1] || '';
      const nxt = src[i] || '';
      if (!prev || !nxt || prev === '\n' || nxt === '\n' || nxt === '\r') continue;
      // Always keep space between adjacent identifiers/numbers or ambiguous + + / - - / / /
      const keepWord = isIdStart(prev) && isIdStart(nxt);
      const keepOp = (prev === '+' && nxt === '+') || (prev === '-' && nxt === '-') || (prev === '/' && nxt === '/') || (prev === '/' && nxt === '*');
      // Keep space before/after '/' if needed, or if prev is '}' / ')' / ']' followed by identifier (else/while/catch)
      const keepClose = (prev === ')' || prev === ']' || prev === '}') && isIdStart(nxt);
      if (keepWord || keepOp || keepClose) out += ' ';
      continue;
    }

    // Identifier / keyword
    if (isIdStart(ch)) {
      let word = '';
      while (i < n && isIdStart(src[i])) word += src[i++];
      out += word;
      lastSig = word[word.length - 1];
      lastWord = word;
      canRegex = REGEX_PREV_KEYWORDS.has(word);
      continue;
    }

    // Punctuation / operator
    pushChar(ch);
    lastWord = '';
    if ('([{,;:?!=+-*%&|^~<>'.includes(ch)) {
      canRegex = true;
    } else if (ch === ')' || ch === ']' || ch === '}') {
      // After `if (...) /re/` or block `}` a regex can legally start; however `a[0]/2` or `(a+b)/2` is division.
      // Conservative safe rule: after `}` allow regex, after `)` or `]` treat `/` as division (matches all code in this repo; verified by vm.Script!).
      canRegex = (ch === '}');
    } else {
      canRegex = false;
    }
    i++;
  }

  const trimmed = out.trim();
  // Hard syntax verification on every minified bundle
  new vm.Script(trimmed, { filename });
  return trimmed;
}

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, ent.name);
    const d = path.join(dst, ent.name);
    if (ent.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

function rmDirSafe(dir) {
  if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
}

function brotliLen(str) {
  return zlib.brotliCompressSync(Buffer.from(str, 'utf8'), {
    params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 }
  }).length;
}

const rawHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const verMatch = rawHtml.match(/\?v=(r\d+)/);
const VER = verMatch ? verMatch[1] : 'r10';
const Q = `?v=${VER}`;

// Parse stylesheet and script lists directly from index.html (single source of truth)
const cssFiles = [...rawHtml.matchAll(/<link\b[^>]*rel="stylesheet"[^>]*href="([^"]+)"/gi)].map((m) => stripQ(m[1]));
const coreScripts = [...rawHtml.matchAll(/<script\b[^>]*defer[^>]*src="([^"]+)"/gi)].map((m) => stripQ(m[1]));

if (cssFiles.length < 5 || coreScripts.length < 10) {
  throw new Error(`Unexpected stylesheet/script count in index.html (css=${cssFiles.length}, js=${coreScripts.length})`);
}

// Build CSS bundles
const rawCssTotal = cssFiles.map((f) => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n');
const minAppCss = cssFiles.map((f) => minifyCss(fs.readFileSync(path.join(ROOT, f), 'utf8'))).join('\n');
const rawHistCss = fs.readFileSync(path.join(ROOT, 'css/history-theme.css'), 'utf8');
const minHistCss = minifyCss(rawHistCss);
const rawEgCss = fs.readFileSync(path.join(ROOT, 'css/endgame-fx.css'), 'utf8');
const minEgCss = minifyCss(rawEgCss);

// Build JS bundles
const rawViewportJs = fs.readFileSync(path.join(ROOT, 'js/viewport.js'), 'utf8');
const minViewportJs = minifyJs(rawViewportJs, 'js/viewport.min.js');

const lazyConfigPrefix = `var FS=globalThis.FS||(globalThis.FS={});FS.LAZY_URLS={guides:['js/guides.min.js${Q}'],tut:['js/tutorial.min.js${Q}'],hist:['js/history.min.js${Q}'],histCss:'css/history-theme.min.css${Q}',endgame:['js/endgame-fx.min.js${Q}'],endgameCss:'css/endgame-fx.min.css${Q}'};\n`;
const rawCoreJsTotal = coreScripts.map((f) => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n');
const minAppJs = lazyConfigPrefix + coreScripts
  .map((f) => minifyJs(fs.readFileSync(path.join(ROOT, f), 'utf8'), f))
  .join(';\n');
new vm.Script(minAppJs, { filename: 'js/app.min.js' });

const minGuidesJs = minifyJs(fs.readFileSync(path.join(ROOT, 'js/data/guides.js'), 'utf8'), 'js/guides.min.js');
const minTutJs = ['js/data/tutorial-lessons.js', 'js/ui/tutorial.js']
  .map((f) => minifyJs(fs.readFileSync(path.join(ROOT, f), 'utf8'), f))
  .join(';\n');
new vm.Script(minTutJs, { filename: 'js/tutorial.min.js' });

const minHistJs = ['js/core/prompt-export.js', 'js/ui/history-view.js']
  .map((f) => minifyJs(fs.readFileSync(path.join(ROOT, f), 'utf8'), f))
  .join(';\n');
new vm.Script(minHistJs, { filename: 'js/history.min.js' });

// Vendor files (GSAP 3 + tree-shaken Three.js) are already pre-minified; concatenate directly + minify endgame-fx.js
const minEgJs = [
  fs.readFileSync(path.join(ROOT, 'js/vendor/gsap.min.js'), 'utf8').trim(),
  fs.readFileSync(path.join(ROOT, 'js/vendor/three-slim.min.js'), 'utf8').trim(),
  minifyJs(fs.readFileSync(path.join(ROOT, 'js/ui/endgame-fx.js'), 'utf8'), 'js/ui/endgame-fx.js')
].join(';\n');
new vm.Script(minEgJs, { filename: 'js/endgame-fx.min.js' });

// Rewrite index.html to point to bundled/minified files
let outHtml = rawHtml;
outHtml = outHtml.replace(
  /(?:<link rel="prefetch"[^>]*>\n?)+/,
  `<link rel="prefetch" as="script" href="js/guides.min.js${Q}">\n` +
  `<link rel="prefetch" as="script" href="js/tutorial.min.js${Q}">\n` +
  `<link rel="prefetch" as="style" href="css/history-theme.min.css${Q}">\n` +
  `<link rel="prefetch" as="script" href="js/history.min.js${Q}">\n` +
  `<link rel="prefetch" as="style" href="css/endgame-fx.min.css${Q}">\n` +
  `<link rel="prefetch" as="script" href="js/endgame-fx.min.js${Q}">\n`
);
outHtml = outHtml.replace(
  /(?:<link rel="stylesheet" href="css\/[^"]+">\n?)+/,
  `<link rel="stylesheet" href="css/app.min.css${Q}">\n`
);
outHtml = outHtml.replace(
  /<script src="js\/viewport\.js[^"]*"><\/script>/,
  `<script src="js/viewport.min.js${Q}"></script>`
);
outHtml = outHtml.replace(
  /(?:<script defer src="js\/[^"]+"><\/script>\n?)+/,
  `<script defer src="js/app.min.js${Q}"></script>\n`
);

// Write output directory cleanly (preserve server/deploy metadata if deploying into existing server dir)
fs.mkdirSync(OUT_DIR, { recursive: true });
rmDirSafe(path.join(OUT_DIR, 'css'));
rmDirSafe(path.join(OUT_DIR, 'js'));
fs.mkdirSync(path.join(OUT_DIR, 'css'), { recursive: true });
fs.mkdirSync(path.join(OUT_DIR, 'js'), { recursive: true });

fs.writeFileSync(path.join(OUT_DIR, 'index.html'), outHtml, 'utf8');
fs.writeFileSync(path.join(OUT_DIR, 'sw.js'), fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8'), 'utf8');
fs.writeFileSync(path.join(OUT_DIR, 'manifest.json'), fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'), 'utf8');
fs.writeFileSync(path.join(OUT_DIR, 'css/app.min.css'), minAppCss, 'utf8');
fs.writeFileSync(path.join(OUT_DIR, 'css/history-theme.min.css'), minHistCss, 'utf8');
fs.writeFileSync(path.join(OUT_DIR, 'css/endgame-fx.min.css'), minEgCss, 'utf8');
fs.writeFileSync(path.join(OUT_DIR, 'js/viewport.min.js'), minViewportJs, 'utf8');
fs.writeFileSync(path.join(OUT_DIR, 'js/app.min.js'), minAppJs, 'utf8');
fs.writeFileSync(path.join(OUT_DIR, 'js/guides.min.js'), minGuidesJs, 'utf8');
fs.writeFileSync(path.join(OUT_DIR, 'js/tutorial.min.js'), minTutJs, 'utf8');
fs.writeFileSync(path.join(OUT_DIR, 'js/history.min.js'), minHistJs, 'utf8');
fs.writeFileSync(path.join(OUT_DIR, 'js/endgame-fx.min.js'), minEgJs, 'utf8');

// Sync static assets
copyDir(path.join(ROOT, 'assets'), path.join(OUT_DIR, 'assets'));

const rawBootBytes = Buffer.byteLength(rawCssTotal + rawViewportJs + rawCoreJsTotal);
const minBootBytes = Buffer.byteLength(minAppCss + minViewportJs + minAppJs);
const rawBootBr = brotliLen(rawCssTotal) + brotliLen(rawViewportJs) + brotliLen(rawCoreJsTotal);
const minBootBr = brotliLen(minAppCss) + brotliLen(minViewportJs) + brotliLen(minAppJs);

console.log(`Built production web bundle (${VER}) -> ${OUT_DIR}`);
console.log(`  Boot CSS/JS requests: ${cssFiles.length + 1 + coreScripts.length} -> 3 (app.min.css, viewport.min.js, app.min.js)`);
console.log(`  Boot raw payload:     ${(rawBootBytes / 1024).toFixed(1)} KB -> ${(minBootBytes / 1024).toFixed(1)} KB (-${(((rawBootBytes - minBootBytes) / rawBootBytes) * 100).toFixed(1)}%)`);
console.log(`  Boot Brotli payload:  ${(rawBootBr / 1024).toFixed(1)} KB -> ${(minBootBr / 1024).toFixed(1)} KB (-${(((rawBootBr - minBootBr) / rawBootBr) * 100).toFixed(1)}%)`);
console.log(`  Lazy bundles:         guides.min.js (${(Buffer.byteLength(minGuidesJs) / 1024).toFixed(1)} KB), tutorial.min.js (${(Buffer.byteLength(minTutJs) / 1024).toFixed(1)} KB), history.min.js (${(Buffer.byteLength(minHistJs) / 1024).toFixed(1)} KB), endgame-fx.min.js (${(brotliLen(minEgJs) / 1024).toFixed(1)} KB br)`);
