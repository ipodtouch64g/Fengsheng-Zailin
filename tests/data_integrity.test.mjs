import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

function extractScripts(html) {
  const scripts = [];
  const re = /<script\b[^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    scripts.push(m[1]);
  }
  return scripts;
}

function extractCssVars(html) {
  const vars = {};
  const re = /(--fsa\d+)\s*:\s*url\(([^)]+)\)/g;
  let m;
  while ((m = re.exec(html)) !== null) {
    vars[m[1]] = m[2].trim();
  }
  return vars;
}

function extractAppleTouchIcon(html) {
  const m = html.match(/<link\b[^>]*rel="apple-touch-icon"[^>]*href="([^"]+)"/i);
  return m ? m[1] : null;
}

function loadHeadlessFS(html) {
  const scripts = extractScripts(html);
  const blobStore = new Map();
  let blobSeq = 0;

  class MockBlob {
    constructor(parts, opts = {}) {
      this.parts = parts;
      this.type = opts.type || '';
      const bufs = parts.map((p) => (p instanceof Uint8Array ? Buffer.from(p) : Buffer.from(String(p))));
      this.buffer = Buffer.concat(bufs);
      this.size = this.buffer.length;
    }
  }

  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    Promise,
    Uint8Array,
    ArrayBuffer,
    Math,
    Date,
    JSON,
    Object,
    Array,
    String,
    Number,
    Boolean,
    RegExp,
    Error,
    TypeError,
    Map,
    Set,
    atob: (b64) => Buffer.from(b64, 'base64').toString('binary'),
    btoa: (bin) => Buffer.from(bin, 'binary').toString('base64'),
    Blob: MockBlob,
    URL: {
      createObjectURL(blob) {
        const u = `blob:mock/${++blobSeq}`;
        blobStore.set(u, blob);
        return u;
      },
      revokeObjectURL(u) {
        blobStore.delete(u);
      }
    },
    location: { href: 'http://localhost/', protocol: 'http:' },
    navigator: { userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)', maxTouchPoints: 5 },
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    addEventListener() {},
    removeEventListener() {},
    localStorage: {
      _m: new Map(),
      getItem(k) { return this._m.has(k) ? this._m.get(k) : null; },
      setItem(k, v) { this._m.set(k, String(v)); },
      removeItem(k) { this._m.delete(k); }
    },
    document: {
      documentElement: { classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, style: { setProperty() {} } },
      addEventListener() {},
      removeEventListener() {},
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      hidden: false
    }
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;

  const ctx = vm.createContext(sandbox);
  // Load all scripts except the viewport-only script if needed; actually all scripts should parse & load cleanly without DOMContentLoaded firing
  for (let i = 0; i < scripts.length; i++) {
    const code = scripts[i];
    // Skip only the first tiny viewport script if it expects innerWidth/document.body immediately, or provide innerWidth
    sandbox.innerWidth = 1024;
    sandbox.innerHeight = 768;
    new vm.Script(code, { filename: `script_${i}.js` }).runInContext(ctx);
  }
  return { FS: sandbox.FS, blobStore, scripts };
}

function sha256(bufOrStr) {
  return crypto.createHash('sha256').update(bufOrStr).digest('hex');
}

const origHtml = execSync('git show main:index.html', { cwd: REPO_ROOT, maxBuffer: 64 * 1024 * 1024 }).toString('utf8');
const optHtml = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');

const origEnv = loadHeadlessFS(origHtml);
const optEnv = loadHeadlessFS(optHtml);

test('All inline <script> blocks in optimized index.html pass JS syntax validation', () => {
  const scripts = extractScripts(optHtml);
  assert.ok(scripts.length >= 2, 'Expected inline scripts in index.html');
  scripts.forEach((code, idx) => {
    assert.doesNotThrow(() => new vm.Script(code, { filename: `opt_script_${idx}.js` }));
  });
});

test('Embedded CSS data URIs (--fsa0..--fsa22) and apple-touch-icon are byte-for-byte identical to main', () => {
  const origVars = extractCssVars(origHtml);
  const optVars = extractCssVars(optHtml);
  const origKeys = Object.keys(origVars).sort();
  const optKeys = Object.keys(optVars).sort();
  assert.deepEqual(optKeys, origKeys, 'CSS asset variable keys must match');
  assert.ok(origKeys.length >= 20, `Expected >=20 CSS asset vars, got ${origKeys.length}`);
  for (const k of origKeys) {
    assert.equal(sha256(optVars[k]), sha256(origVars[k]), `CSS variable ${k} must be byte-for-byte identical`);
  }
  const origIcon = extractAppleTouchIcon(origHtml);
  const optIcon = extractAppleTouchIcon(optHtml);
  assert.ok(origIcon && optIcon, 'apple-touch-icon must exist');
  assert.equal(sha256(optIcon), sha256(origIcon), 'apple-touch-icon data URI must be byte-for-byte identical');
});

test('FS.ASSETS contains exact same 199 files with identical base64 content, and FS.asset() decodes byte-for-byte accurately while freeing heap strings', () => {
  const origAssets = origEnv.FS.ASSETS;
  const optAssets = optEnv.FS.ASSETS;
  const origKeys = Object.keys(origAssets).sort();
  const optKeys = Object.keys(optAssets).sort();

  assert.deepEqual(optKeys, origKeys, 'Asset manifest keys must match main');
  assert.equal(origKeys.length, 199, 'Expected 199 bundled assets');

  // Verify every single asset raw base64 + mime matches before decoding
  for (const k of origKeys) {
    assert.equal(optAssets[k].type, origAssets[k].type, `MIME mismatch for ${k}`);
    assert.equal(sha256(optAssets[k].b64), sha256(origAssets[k].b64), `Base64 payload mismatch for ${k}`);
  }

  // Exercise optFS.asset() across ALL 199 assets and verify decoded binary bytes match original base64 bytes
  let freedBytes = 0;
  for (const k of origKeys) {
    const expectedBytes = Buffer.from(origAssets[k].b64, 'base64');
    const b64Len = optAssets[k].b64.length;
    const url1 = optEnv.FS.asset(k);
    assert.ok(url1.startsWith('blob:mock/'), `Expected blob URL for ${k}, got ${url1}`);

    const blob = optEnv.blobStore.get(url1);
    assert.ok(blob, `Blob must exist for ${k}`);
    assert.equal(blob.type, origAssets[k].type, `Blob MIME mismatch for ${k}`);
    assert.equal(Buffer.compare(blob.buffer, expectedBytes), 0, `Decoded binary mismatch for ${k}`);

    // Verify heap cleanup freed base64 string from FS.ASSETS
    assert.equal(k in optAssets, false, `Base64 entry for ${k} should be deleted after blob creation`);
    freedBytes += b64Len;

    // Repeated calls must return identical cached blob URL without error
    const url2 = optEnv.FS.asset(k);
    assert.equal(url2, url1, `Repeated FS.asset(${k}) must return cached blob URL`);
  }

  assert.equal(Object.keys(optAssets).length, 0, 'All 199 base64 strings should be released after full asset decode');
  assert.ok(freedBytes > 10_000_000, `Expected >10MB base64 strings freed, got ${freedBytes}`);
});

test('Core game data tables (Cards, Roles, Skills, Guides, Tutorials, Constants) are 100% identical to main', () => {
  const o = origEnv.FS;
  const n = optEnv.FS;

  const plainKeys = [
    'VERSION', 'CAMP', 'CAMP_COLOR', 'MODE_TEXT', 'NAMES',
    'TIMING', 'DESC', 'Cards', 'Roles', 'SkillInfo',
    'Guide', 'MISSION_PLAIN', 'MISSION_DUAL', 'DUAL_NOTE',
    'ROLE_GENDER', 'PHOTO_GENDER'
  ];

  for (const key of plainKeys) {
    assert.ok(o[key] !== undefined, `Expected FS.${key} in main`);
    assert.deepEqual(
      JSON.parse(JSON.stringify(n[key])),
      JSON.parse(JSON.stringify(o[key])),
      `FS.${key} differs from main`
    );
  }

  assert.equal(n.Cards.length, 87, 'Expected 87 cards');
  assert.equal(n.Roles.length, 25, 'Expected 25 roles');

  // Verify RoleById map completeness
  assert.deepEqual(Object.keys(n.RoleById).sort(), Object.keys(o.RoleById).sort());

  // Verify Tutorial lessons metadata & step counts match
  assert.equal(n.Tut.lessons.length, o.Tut.lessons.length, 'Tutorial lesson count must match');
  for (let i = 0; i < o.Tut.lessons.length; i++) {
    const ol = o.Tut.lessons[i];
    const nl = n.Tut.lessons[i];
    assert.equal(nl.id, ol.id);
    assert.equal(nl.code, ol.code);
    assert.equal(nl.title, ol.title);
    assert.equal(nl.card, ol.card);
    assert.equal(nl.free, ol.free);
    assert.equal((nl.steps || []).length, (ol.steps || []).length);
  }
});
