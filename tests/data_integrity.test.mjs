import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { getBaselineRef, extractScriptsFromHtml, loadFSIntoVM } from './load_app.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

function sha256(bufOrStr) {
  return crypto.createHash('sha256').update(bufOrStr).digest('hex');
}

const baseline = getBaselineRef(REPO_ROOT);
assert.ok(baseline, 'Expected a monolithic baseline git ref (upstream/main or main) for parity verification');

const modHtml = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');
const modScripts = extractScriptsFromHtml(modHtml, REPO_ROOT);
const origScripts = extractScriptsFromHtml(baseline.html);

const origEnv = loadFSIntoVM(origScripts);
const modEnv = loadFSIntoVM(modScripts);

test('All modular JS files referenced by index.html exist and pass syntax validation', () => {
  assert.ok(modScripts.length >= 12, `Expected >=12 modular JS scripts, got ${modScripts.length}`);
  for (const s of modScripts) {
    assert.doesNotThrow(() => new vm.Script(s.code, { filename: s.name }));
  }
});

test('All CSS stylesheets, apple-touch-icon, and --fsa0..--fsa22 asset files referenced exist on disk', () => {
  const cssLinks = [...modHtml.matchAll(/<link\b[^>]*rel="stylesheet"[^>]*href="([^"]+)"/gi)].map((m) => m[1].split('?')[0]);
  assert.equal(cssLinks.length, 5, 'Expected 5 modular CSS stylesheets');
  for (const href of cssLinks) {
    assert.ok(fs.existsSync(path.join(REPO_ROOT, href)), `Missing stylesheet: ${href}`);
  }

  const iconMatch = modHtml.match(/<link\b[^>]*rel="apple-touch-icon"[^>]*href="([^"]+)"/i);
  assert.ok(iconMatch, 'Expected apple-touch-icon link');
  const iconAbs = path.join(REPO_ROOT, iconMatch[1]);
  assert.ok(fs.existsSync(iconAbs), `Missing icon file: ${iconMatch[1]}`);

  // Verify apple-touch-icon PNG matches baseline data URI byte-for-byte
  const origIconMatch = baseline.html.match(/<link\b[^>]*rel="apple-touch-icon"[^>]*href="data:image\/png;base64,([^"]+)"/i);
  assert.ok(origIconMatch, 'Expected baseline apple-touch-icon data URI');
  assert.equal(
    sha256(fs.readFileSync(iconAbs)),
    sha256(Buffer.from(origIconMatch[1], 'base64')),
    'apple-touch-icon.png must match baseline byte-for-byte'
  );

  // Verify all 23 CSS --fsa0..--fsa22 files match baseline data URIs byte-for-byte
  const tokensCss = fs.readFileSync(path.join(REPO_ROOT, 'css/tokens.css'), 'utf8');
  const modVars = Object.fromEntries(
    [...tokensCss.matchAll(/(--fsa\d+)\s*:\s*url\(["']?\.\.\/([^)"']+)["']?\)/g)].map((m) => [m[1], m[2]])
  );
  const origVars = Object.fromEntries(
    [...baseline.html.matchAll(/(--fsa\d+)\s*:\s*url\(["']?data:[^;]+;base64,([^)"']+)["']?\)/g)].map((m) => [m[1], m[2]])
  );

  assert.deepEqual(Object.keys(modVars).sort(), Object.keys(origVars).sort(), 'CSS --fsa variable keys must match');
  assert.equal(Object.keys(modVars).length, 23, 'Expected 23 --fsa CSS asset variables');

  for (const [k, rel] of Object.entries(modVars)) {
    const abs = path.join(REPO_ROOT, rel);
    assert.ok(fs.existsSync(abs), `Missing CSS asset file ${rel} for ${k}`);
    assert.equal(
      sha256(fs.readFileSync(abs)),
      sha256(Buffer.from(origVars[k], 'base64')),
      `Binary content mismatch for ${k} (${rel})`
    );
  }
});

test('All 199 extracted assets/ files match original FS.ASSETS byte-for-byte and FS.asset() resolves cleanly', () => {
  const origAssets = origEnv.FS.ASSETS;
  const origKeys = Object.keys(origAssets).sort();
  assert.equal(origKeys.length, 199, 'Expected 199 bundled assets in baseline');

  // Modular mode has no giant in-memory FS.ASSETS payload; FS.asset(p) resolves direct file paths
  assert.equal(modEnv.FS.ASSETS, undefined, 'Modular mode should not bundle base64 FS.ASSETS into JS heap');

  for (const rel of origKeys) {
    const abs = path.join(REPO_ROOT, rel);
    assert.ok(fs.existsSync(abs), `Missing extracted asset file: ${rel}`);
    const expectedBytes = Buffer.from(origAssets[rel].b64, 'base64');
    const actualBytes = fs.readFileSync(abs);
    assert.equal(Buffer.compare(actualBytes, expectedBytes), 0, `Byte mismatch for extracted asset ${rel}`);
    assert.equal(modEnv.FS.asset(rel), rel, `Modular FS.asset(${rel}) must resolve to relative path`);
  }

  // Also verify S.asset() single-file fallback path still decodes & frees base64 strings cleanly when FS.ASSETS is provided
  const sampleKey = origKeys[0];
  modEnv.FS.ASSETS = { [sampleKey]: { ...origAssets[sampleKey] } };
  const blobUrl = modEnv.FS.asset(sampleKey);
  assert.ok(blobUrl.startsWith('blob:mock/'));
  assert.equal(sampleKey in modEnv.FS.ASSETS, false, 'Single-file mode must delete base64 entry after Blob creation');
  assert.equal(modEnv.FS.asset(sampleKey), blobUrl, 'Repeated single-file FS.asset() must return cached Blob URL');
  delete modEnv.FS.ASSETS;
});

test('Core game data tables (Cards, Roles, Skills, Guides, Tutorials, Constants) are 100% identical to baseline', () => {
  const o = origEnv.FS;
  const n = modEnv.FS;

  const plainKeys = [
    'VERSION', 'CAMP', 'CAMP_COLOR', 'MODE_TEXT', 'NAMES',
    'TIMING', 'DESC', 'Cards', 'Roles', 'SkillInfo',
    'Guide', 'MISSION_PLAIN', 'MISSION_DUAL', 'DUAL_NOTE',
    'ROLE_GENDER', 'PHOTO_GENDER'
  ];

  for (const key of plainKeys) {
    assert.ok(o[key] !== undefined, `Expected FS.${key} in baseline`);
    assert.deepEqual(
      JSON.parse(JSON.stringify(n[key])),
      JSON.parse(JSON.stringify(o[key])),
      `FS.${key} differs from baseline`
    );
  }

  assert.equal(n.Cards.length, 87, 'Expected 87 cards');
  assert.equal(n.Roles.length, 25, 'Expected 25 roles');
  assert.deepEqual(Object.keys(n.RoleById).sort(), Object.keys(o.RoleById).sort());

  // Verify lightweight lazy GuideMeta matches full FS.Guide 100%
  assert.deepEqual(Object.keys(n.GuideMeta).sort(), Object.keys(n.Guide).sort(), 'GuideMeta role keys must match full Guide');
  for (const [id, gm] of Object.entries(n.GuideMeta)) {
    assert.equal(gm.pos, n.Guide[id].pos, `GuideMeta[${id}].pos mismatch`);
    assert.equal(gm.stars, n.Guide[id].stars, `GuideMeta[${id}].stars mismatch`);
  }
  for (const [k, nm] of Object.entries(n.GuidePosNames)) {
    assert.equal(nm, n.GuidePos[k].name, `GuidePosNames[${k}] mismatch`);
  }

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
