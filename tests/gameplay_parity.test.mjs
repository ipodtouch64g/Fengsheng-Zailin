import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function extractScripts(html) {
  const scripts = [];
  const re = /<script\b[^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html)) !== null) scripts.push(m[1]);
  return scripts;
}

function loadEngine(html, seed) {
  const scripts = extractScripts(html);
  const prng = mulberry32(seed);
  const seededMath = Object.create(Math);
  seededMath.random = prng;

  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    innerWidth: 1024,
    innerHeight: 768,
    atob: (b64) => Buffer.from(b64, 'base64').toString('binary'),
    btoa: (bin) => Buffer.from(bin, 'binary').toString('base64'),
    location: { href: 'http://localhost/', protocol: 'http:' },
    navigator: { userAgent: 'node-test', maxTouchPoints: 0 },
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    addEventListener() {},
    removeEventListener() {},
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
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
  sandbox.__rand = prng;
  vm.runInContext('Math.random = __rand;', ctx);
  for (let i = 0; i < scripts.length; i++) {
    new vm.Script(scripts[i], { filename: `script_${i}.js` }).runInContext(ctx);
  }
  return { FS: sandbox.FS, prng };
}

async function runDeterministicMatch(html, cfg) {
  const { FS, prng } = loadEngine(html, cfg.seed);
  const g = new FS.Game({
    players: cfg.players,
    markers: cfg.markers,
    roles: cfg.roles,
    agents: cfg.agents,
    humanSeat: -1,
    startSeat: 0,
    maxTurns: 300,
    strict: true,
    trace: true,
    rand: prng
  });
  g.setup();
  g.players.forEach((p) => {
    p.ctrl = FS.AI.controller;
    p.aiLevel = cfg.aiLevel;
  });
  FS.AI.attach(g);

  const eventSummary = [];
  g.on((type, d) => {
    if (type !== 'log') {
      eventSummary.push({
        type,
        turn: g.turnNo,
        seat: d && d.seat != null ? d.seat : null,
        by: d && d.by != null ? d.by : null,
        cardId: d && d.card ? d.card.id : null
      });
    }
  });

  const result = await g.start();
  return JSON.parse(JSON.stringify({
    result,
    turnNo: g.turnNo,
    deckIds: g.deck.map((c) => c.id),
    discardIds: g.discard.map((c) => c.id),
    removedIds: g.removed.map((c) => c.id),
    logLines: g.logLines,
    trace: g.trace,
    events: eventSummary,
    players: g.players.map((p) => ({
      seat: p.seat,
      name: p.name,
      identity: p.identity,
      role: p.role,
      alive: p.alive,
      hidden: p.hidden,
      rolePublic: p.rolePublic,
      handIds: p.hand.map((c) => c.id),
      intelIds: p.intel.map((c) => ({ id: c.id, color: c.color, lock: !!c.lock })),
      stats: p.stats
    }))
  }));
}

const origHtml = execSync('git show main:index.html', { cwd: REPO_ROOT, maxBuffer: 64 * 1024 * 1024 }).toString('utf8');
const optHtml = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');

const MATRIX = [
  { name: '3P basic (markers off, roles off, normal AI, seed 101)', players: 3, markers: false, roles: false, agents: false, aiLevel: 'normal', seed: 101 },
  { name: '4P basic (markers on, roles off, hard AI, seed 202)', players: 4, markers: true, roles: false, agents: false, aiLevel: 'hard', seed: 202 },
  { name: '5P roles+agents (normal AI, seed 303)', players: 5, markers: true, roles: true, agents: true, aiLevel: 'normal', seed: 303 },
  { name: '5P roles+agents (hard AI, seed 404)', players: 5, markers: true, roles: true, agents: true, aiLevel: 'hard', seed: 404 },
  { name: '6P roles+agents (normal AI, seed 505)', players: 6, markers: true, roles: true, agents: true, aiLevel: 'normal', seed: 505 },
  { name: '6P roles+agents (hard AI, seed 606)', players: 6, markers: true, roles: true, agents: true, aiLevel: 'hard', seed: 606 },
  { name: '7P roles+agents (hard AI, seed 707)', players: 7, markers: true, roles: true, agents: true, aiLevel: 'hard', seed: 707 },
  { name: '8P roles+agents (hard AI, seed 808)', players: 8, markers: true, roles: true, agents: true, aiLevel: 'hard', seed: 808 }
];

for (const cfg of MATRIX) {
  test(`Bit-for-bit gameplay parity vs main: ${cfg.name}`, async () => {
    const [orig, opt] = await Promise.all([
      runDeterministicMatch(origHtml, cfg),
      runDeterministicMatch(optHtml, cfg)
    ]);

    assert.ok(orig.result && orig.turnNo > 0, 'Match must complete with a valid result');
    assert.deepEqual(opt.result, orig.result, 'Match outcome (winners/reason) must match exactly');
    assert.equal(opt.turnNo, orig.turnNo, 'Total turns must match');
    assert.deepEqual(opt.events, orig.events, 'Every emitted game event must match');
    assert.deepEqual(opt.logLines, orig.logLines, 'Every game log line must match');
    assert.deepEqual(opt.trace, orig.trace, 'Full strict engine trace must match');
    assert.deepEqual(opt.players, orig.players, 'Final player states (hands, intel, roles, stats) must match');
    assert.deepEqual(opt.deckIds, orig.deckIds, 'Final deck order must match');
    assert.deepEqual(opt.discardIds, orig.discardIds, 'Final discard pile must match');
    assert.deepEqual(opt.removedIds, orig.removedIds, 'Final removed cards must match');
  });
}
