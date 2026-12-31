import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractScriptsFromHtml, loadFSIntoVM } from './load_app.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const modHtml = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');
const modScripts = extractScriptsFromHtml(modHtml, REPO_ROOT);

async function runSampleMatch({ attachRecorder = false, seed = 4242, humanStyle = 'novice' } = {}) {
  const { FS } = loadFSIntoVM(modScripts, { seed });
  const g = new FS.Game({
    players: 5,
    markers: true,
    roles: true,
    agents: true,
    humanSeat: 0,
    startSeat: 0
  });
  g.setup();
  // Simulate human controller at seat 0 with deterministic policy (does not consume g.rand on its own beyond AI)
  const humanCtrl = {
    ask(game, p, req) {
      if (humanStyle === 'novice') {
        const tmp = Object.assign({}, p, { aiLevel: 'novice' });
        return FS.AI.ask(game, tmp, req);
      }
      return FS.AI.ask(game, p, req);
    }
  };
  g.players.forEach((p) => {
    p.ctrl = p.seat === 0 ? humanCtrl : FS.AI.controller;
    if (p.seat !== 0) p.aiLevel = 'expert';
  });
  FS.AI.attach(g);
  let recHandle = null;
  if (attachRecorder) {
    recHandle = FS.Recorder.attach(g, { humanSeat: 0, aiLevel: 'expert', save: true });
  }
  const result = await g.start();
  return {
    FS,
    g,
    result,
    rec: recHandle ? recHandle.getRecord() : null,
    summary: {
      turns: g.turnNo,
      result,
      logs: g.logLines.slice(),
      players: g.players.map((p) => ({
        seat: p.seat,
        identity: p.identity,
        role: p.role,
        alive: p.alive,
        hand: p.hand.map((c) => c.id),
        intel: p.intel.map((c) => c.id)
      }))
    }
  };
}

test('FS.Recorder is 100% non-invasive: identical bit-for-bit match trace with vs without Recorder', async () => {
  const withoutRec = await runSampleMatch({ attachRecorder: false, seed: 7777 });
  const withRec = await runSampleMatch({ attachRecorder: true, seed: 7777 });
  assert.deepEqual(
    JSON.parse(JSON.stringify(withRec.summary)),
    JSON.parse(JSON.stringify(withoutRec.summary)),
    'Recorder must never consume g.rand() or mutate game state'
  );
});

test('FS.Recorder captures steps, Expert AI decisions, identity exposure curve, HistoryStore persistence, and rule-complete PromptExport', async () => {
  const { FS, rec } = await runSampleMatch({ attachRecorder: true, seed: 4242 });
  assert.ok(rec && rec.id, 'Expected recorded match object with id');
  assert.ok(rec.steps.length >= 15, `Expected full step snapshots, got ${rec.steps.length}`);
  assert.ok(rec.decisions.length >= 3, `Expected recorded human decisions, got ${rec.decisions.length}`);
  assert.ok(rec.exposure.length >= 2, `Expected identity exposure points, got ${rec.exposure.length}`);
  assert.equal(rec.players.length, 5);
  assert.ok(['win', 'lose', 'tie'].includes(rec.outcome));

  // Verify every step snapshot has players and pub/god descriptions
  for (const st of rec.steps) {
    assert.ok(st.snap && Array.isArray(st.snap.players) && st.snap.players.length === 5);
    assert.equal(typeof st.pub, 'string');
    assert.equal(typeof st.god, 'string');
  }

  // Verify Expert AI advice populated on non-trivial decisions
  const nonTrivial = rec.decisions.filter((d) => !d.trivial);
  assert.ok(nonTrivial.length >= 1, 'Expected at least 1 non-trivial human decision');
  assert.ok(nonTrivial.some((d) => typeof d.expertText === 'string' && d.expertText.length > 0), 'Expected Expert AI advice');

  // Verify HistoryStore CRUD, stats, JSON export/import
  await FS.HistoryStore.saveMatch(rec);
  const listed = await FS.HistoryStore.listMatches();
  assert.equal(listed.length, 1);
  assert.equal(listed[0].id, rec.id);

  await FS.HistoryStore.updateNote(rec.id, '第3回合應保留識破');
  const reloaded = await FS.HistoryStore.getMatch(rec.id);
  assert.equal(reloaded.note, '第3回合應保留識破');

  const stats = FS.HistoryStore.computeStats(listed);
  assert.equal(stats.total, 1);
  assert.ok(stats.byRole.length >= 1);

  const backupJson = await FS.HistoryStore.exportAllJson();
  await FS.HistoryStore.clearAll();
  assert.equal((await FS.HistoryStore.listMatches()).length, 0);
  const imp = await FS.HistoryStore.importJson(backupJson);
  assert.equal(imp.added, 1);
  assert.equal(imp.total, 1);

  // Verify rule-complete AI coaching prompt export
  const md = FS.PromptExport.buildMarkdown(reloaded);
  assert.ok(md.length > 3500, `Expected rich rule-complete prompt, got ${md.length} chars`);
  assert.ok(!md.includes('undefined'), 'Exported prompt must never contain "undefined"');
  assert.ok(!md.includes('[object Object]'), 'Exported prompt must never contain "[object Object]"');
  assert.ok(!md.includes('{"type":"send"'), 'Exported prompt must never leak raw send JSON');
  assert.ok(md.includes('座位順序與預設傳遞流向'), 'Exported prompt must explicitly specify seating ring direction');
  assert.ok(md.includes('開局 T0 全場起手手牌'), 'Exported prompt must include T0 starting hands for all seats');
  assert.ok(md.includes('《風聲再臨》'), 'Prompt must name the game');
  assert.ok(md.includes('禁止套用三國殺'), 'Prompt must guard against rule hallucination');
  assert.ok(md.includes('全 15 種功能牌精確效果速查'), 'Prompt must include all 15 functional card specs');
  for (const cardName of Object.values(FS.NAMES)) {
    assert.ok(md.includes(`【${cardName}】`), `Prompt missing card rule for ${cardName}`);
  }
  assert.ok(md.includes('本局登場角色完整技能與機密任務'), 'Prompt must include active roles and missions');
  for (const pl of rec.players) {
    if (pl.roleName) assert.ok(md.includes(pl.roleName), `Prompt missing active role ${pl.roleName}`);
  }
  assert.ok(md.includes('身分暴露軌跡'), 'Prompt must include identity exposure table');
  assert.ok(md.includes('專家 AI 建議'), 'Prompt must include Expert AI decision comparison');
  assert.ok(md.includes('完整對局逐動軌跡'), 'Prompt must include chronological god-view timeline');
  assert.ok(md.includes('第3回合應保留識破'), 'Prompt must include user note');
});
