import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getBaselineRef, extractScriptsFromHtml, loadFSIntoVM } from './load_app.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

const baseline = getBaselineRef(REPO_ROOT);
assert.ok(baseline, 'Expected a monolithic baseline git ref (upstream/main or main)');

const origScripts = extractScriptsFromHtml(baseline.html);
const modHtml = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');
const modScripts = extractScriptsFromHtml(modHtml, REPO_ROOT);

async function runDeterministicMatch(scripts, cfg) {
  const { FS, prng } = loadFSIntoVM(scripts, { seed: cfg.seed });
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

const MATRIX = [
  { name: '3P basic (markers off, roles off, normal AI, seed 101)', players: 3, markers: false, roles: false, agents: false, aiLevel: 'normal', seed: 101, mode: 'exact' },
  { name: '4P basic (markers on, roles off, hard AI, seed 202)', players: 4, markers: true, roles: false, agents: false, aiLevel: 'hard', seed: 202, mode: 'exact' },
  { name: '5P roles+agents (normal AI, seed 303)', players: 5, markers: true, roles: true, agents: true, aiLevel: 'normal', seed: 303, mode: 'exact' },
  { name: '5P roles+agents (hard AI, seed 404)', players: 5, markers: true, roles: true, agents: true, aiLevel: 'hard', seed: 404, mode: 'exact' },
  // Seeds 505/606 contain 七百 who now legally receives the P11 機敏 announce response prompt; outcome/logs/state stay bit-for-bit identical
  { name: '6P roles+agents (normal AI, seed 505)', players: 6, markers: true, roles: true, agents: true, aiLevel: 'normal', seed: 505, mode: 'outcome_and_log' },
  { name: '6P roles+agents (hard AI, seed 606)', players: 6, markers: true, roles: true, agents: true, aiLevel: 'hard', seed: 606, mode: 'outcome_and_log' },
  // Seed 707 contains 特工 福爾摩斯 who previously blind-guessed 軍情/潛伏 and self-destructed; now uses R.known to declare accurately
  { name: '7P roles+agents (hard AI, seed 707)', players: 7, markers: true, roles: true, agents: true, aiLevel: 'hard', seed: 707, mode: 'rulefix_deterministic' },
  { name: '8P roles+agents (hard AI, seed 808)', players: 8, markers: true, roles: true, agents: true, aiLevel: 'hard', seed: 808, mode: 'exact' }
];

for (const cfg of MATRIX) {
  test(`Gameplay parity & rulefix determinism (modular vs ${baseline.ref}): ${cfg.name}`, async () => {
    if (cfg.mode === 'rulefix_deterministic') {
      const [mod1, mod2] = await Promise.all([
        runDeterministicMatch(modScripts, cfg),
        runDeterministicMatch(modScripts, cfg)
      ]);
      assert.ok(mod1.result && mod1.turnNo > 0, 'Match must complete cleanly under strict mode');
      assert.deepEqual(mod1, mod2, 'Fixed engine must remain 100% bit-for-bit deterministic');
      assert.ok(mod1.logLines.some((l) => l.includes('【真相】宣言正確')), 'Fixed 福爾摩斯 AI must declare known camp accurately on seed 707');
      return;
    }

    const [orig, mod] = await Promise.all([
      runDeterministicMatch(origScripts, cfg),
      runDeterministicMatch(modScripts, cfg)
    ]);

    assert.ok(orig.result && orig.turnNo > 0, 'Match must complete with a valid result');
    assert.deepEqual(mod.result, orig.result, 'Match outcome (winners/reason) must match exactly');
    assert.equal(mod.turnNo, orig.turnNo, 'Total turns must match');
    if (cfg.mode === 'exact') {
      assert.deepEqual(mod.events, orig.events, 'Every emitted game event must match');
    } else {
      const nonWait = (evs) => evs.filter((e) => e.type !== 'wait' && e.type !== 'waitEnd');
      assert.deepEqual(nonWait(mod.events), nonWait(orig.events), 'All non-wait gameplay events must match');
    }
    assert.deepEqual(mod.logLines, orig.logLines, 'Every game log line must match');
    assert.deepEqual(mod.trace, orig.trace, 'Full strict engine trace must match');
    assert.deepEqual(mod.players, orig.players, 'Final player states (hands, intel, roles, stats) must match');
    assert.deepEqual(mod.deckIds, orig.deckIds, 'Final deck order must match');
    assert.deepEqual(mod.discardIds, orig.discardIds, 'Final discard pile must match');
    assert.deepEqual(mod.removedIds, orig.removedIds, 'Final removed cards must match');
  });
}
