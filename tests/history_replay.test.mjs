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

  // Verify HistoryStore gzip split-store CRUD, lightweight summaries, stats parity, .json & .json.gz export/import
  assert.equal(FS.HistoryStore.MAX_RECORDS, 500);
  await FS.HistoryStore.saveMatch(rec);
  const listed = await FS.HistoryStore.listMatches();
  assert.equal(listed.length, 1);
  assert.equal(listed[0].id, rec.id);
  assert.equal(listed[0].steps, undefined, 'listMatches() must return lightweight summaries without steps');
  assert.equal(listed[0].decisions, undefined, 'listMatches() must return lightweight summaries without decisions');
  assert.equal(listed[0].enc, 'gzip', 'Stored payload must use native gzip compression');
  assert.ok(listed[0].rawBytes > 20000, `Expected non-trivial raw payload, got ${listed[0].rawBytes}`);
  assert.ok(listed[0].gzBytes < listed[0].rawBytes / 8, `Expected >=8x gzip compression (${listed[0].rawBytes} -> ${listed[0].gzBytes})`);

  await FS.HistoryStore.updateNote(rec.id, '第3回合應保留識破');
  const reloaded = await FS.HistoryStore.getMatch(rec.id);
  assert.equal(reloaded.note, '第3回合應保留識破');
  assert.equal(reloaded.steps.length, rec.steps.length, 'getMatch() must faithfully gunzip all steps');
  assert.equal(reloaded.decisions.length, rec.decisions.length, 'getMatch() must faithfully gunzip all decisions');
  assert.equal(reloaded.exposure.length, rec.exposure.length, 'getMatch() must faithfully gunzip all exposure points');

  // Stats computed from lightweight summaries must match stats from full records
  const stats = FS.HistoryStore.computeStats(listed);
  const fullStats = FS.HistoryStore.computeStats([reloaded]);
  assert.deepEqual(JSON.parse(JSON.stringify(stats)), JSON.parse(JSON.stringify(fullStats)));
  assert.equal(stats.total, 1);
  assert.ok(stats.byRole.length >= 1);

  // Plain JSON backup import (legacy compatibility)
  const backupJson = await FS.HistoryStore.exportAllJson();
  await FS.HistoryStore.clearAll();
  assert.equal((await FS.HistoryStore.listMatches()).length, 0);
  const imp = await FS.HistoryStore.importJson(backupJson);
  assert.equal(imp.added, 1);
  assert.equal(imp.total, 1);

  // Gzipped .json.gz backup export & import round-trip
  const gzBackup = await FS.HistoryStore.exportAllGzip();
  assert.equal(gzBackup.compressed, true);
  assert.equal(gzBackup.bytes[0], 0x1f);
  assert.equal(gzBackup.bytes[1], 0x8b);
  assert.ok(gzBackup.gzBytes < gzBackup.rawBytes / 8, `Expected >=8x backup gzip (${gzBackup.rawBytes} -> ${gzBackup.gzBytes})`);
  await FS.HistoryStore.clearAll();
  const impGz = await FS.HistoryStore.importJson(gzBackup.bytes);
  assert.equal(impGz.added, 1);
  assert.equal(impGz.total, 1);
  const afterGz = await FS.HistoryStore.getMatch(rec.id);
  assert.equal(afterGz.steps.length, rec.steps.length);
  assert.equal(afterGz.note, '第3回合應保留識破');

  // Verify MAX_RECORDS = 500 cap prunes oldest entries cleanly
  await FS.HistoryStore.clearAll();
  for (let i = 0; i < 505; i++) {
    await FS.HistoryStore.saveMatch({
      id: `cap_${i}`,
      ts: 1700000000000 + i,
      outcome: 'win',
      turns: 5,
      humanSeat: 0,
      players: [{ seat: 0, identity: 'jun', alive: true }],
      steps: [{ i: 0, turn: 1, pub: 'x', god: 'x', snap: { players: [] } }],
      decisions: [],
      exposure: []
    });
  }
  const capped = await FS.HistoryStore.listMatches();
  assert.equal(capped.length, 500, 'HistoryStore must enforce 500-match cap');
  assert.equal(capped[0].id, 'cap_504');
  assert.equal(capped[499].id, 'cap_5');
  assert.equal(await FS.HistoryStore.getMatch('cap_0'), null, 'Pruned oldest match must be evicted');
  assert.ok(await FS.HistoryStore.getMatch('cap_504'), 'Newest match must be readable');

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

test('FS.Recorder.getBeliefs provides fair, non-cheating live camp probabilities summing to 100% for qian, jun, and te players', () => {
  function setupWithHumanCamp(players, humanCamp, seed) {
    const { FS } = loadFSIntoVM(modScripts, { seed });
    const g = new FS.Game({
      players,
      markers: true,
      roles: true,
      agents: true,
      humanSeat: 0,
      startSeat: 0
    });
    g.setup();
    // Swap seat 0 into the requested camp while preserving exact pool counts
    if (g.players[0].identity !== humanCamp) {
      const donor = g.players.find((p) => p.seat !== 0 && p.identity === humanCamp);
      assert.ok(donor, `Pool for ${players}P must contain camp ${humanCamp}`);
      donor.identity = g.players[0].identity;
      g.players[0].identity = humanCamp;
    }
    FS.AI.attach(g);
    FS.Recorder.attach(g, { humanSeat: 0, aiLevel: 'expert', save: false });
    return { FS, g };
  }

  const plain = (x) => JSON.parse(JSON.stringify(x));

  // 1. Exact Turn-0 combinatorial priors for all 3 camps (5P: qian=2, jun=2, te=1)
  const expected5P = {
    qian: { qian: 25, jun: 50, te: 25 },
    jun: { qian: 50, jun: 25, te: 25 },
    te: { qian: 50, jun: 50, te: 0 }
  };
  for (const [camp, exp] of Object.entries(expected5P)) {
    const { FS, g } = setupWithHumanCamp(5, camp, 1001);
    const snap = plain(FS.Recorder.getBeliefs(g, 0));
    assert.equal(snap.rows.length, 4);
    for (const row of snap.rows) {
      assert.equal(row.confirmed, null);
      assert.deepEqual(row.probs, exp, `5P Turn-0 prior mismatch for human=${camp}`);
      assert.equal(row.probs.qian + row.probs.jun + row.probs.te, 100);
    }
  }

  // 2. Exact Turn-0 combinatorial prior for 8P te human (pool: qian=3, jun=3, te=2 -> 3/7, 3/7, 1/7)
  {
    const { FS, g } = setupWithHumanCamp(8, 'te', 1002);
    const snap = plain(FS.Recorder.getBeliefs(g, 0));
    assert.equal(snap.rows.length, 7);
    for (const row of snap.rows) {
      assert.deepEqual(row.probs, { qian: 43, jun: 43, te: 14 });
      assert.equal(row.probs.qian + row.probs.jun + row.probs.te, 100);
    }
  }

  // 3. Zero-cheating invariant + live belief update for both camp (jun) and agent (te) humans
  for (const humanCamp of ['jun', 'te']) {
    const a = setupWithHumanCamp(5, humanCamp, 2026);
    const b = setupWithHumanCamp(5, humanCamp, 2026);
    // Permute hidden identities among seats 1..4 in game b without revealing them
    const hiddenIds = b.g.players.slice(1).map((p) => p.identity);
    hiddenIds.push(hiddenIds.shift());
    b.g.players.slice(1).forEach((p, idx) => { p.identity = hiddenIds[idx]; });

    // Emit an identical public event: seat 1 sends a red card and seat 2 receives it
    const redCard = a.FS.Cards.find((c) => c.color === 'red');
    const ev = { seat: 2, card: redCard, ctx: { sender: 1, mode: 'wen', dir0: 1, wasFaceUp: true } };
    a.g.emit('receive', ev);
    b.g.emit('receive', ev);

    const snapA = plain(a.FS.Recorder.getBeliefs(a.g, 0));
    const snapB = plain(b.FS.Recorder.getBeliefs(b.g, 0));
    assert.deepEqual(snapA, snapB, `getBeliefs must NEVER depend on unrevealed opponent identities (human=${humanCamp})`);
    const seat1 = snapA.rows.find((r) => r.seat === 1);
    assert.ok(seat1.probs.qian > 50, `Expected seat 1 qian prob > 50 after sending red card (human=${humanCamp}), got ${seat1.probs.qian}`);
    for (const row of snapA.rows) {
      assert.equal(row.probs.qian + row.probs.jun + row.probs.te, 100);
    }
  }

  // 4. Fallback without Recorder attached (e.g., tutorial mode)
  {
    const { FS } = loadFSIntoVM(modScripts, { seed: 3030 });
    const g = new FS.Game({ players: 5, markers: true, roles: false, agents: true, humanSeat: 0, startSeat: 0 });
    g.setup();
    const snap = FS.Recorder.getBeliefs(g, 0);
    assert.equal(snap.rows.length, 4);
    for (const row of snap.rows) {
      assert.equal(row.probs.qian + row.probs.jun + row.probs.te, 100);
    }
  }
});

test('r17 QA regression suite: single-JSON round-trip, Recorder formatting & transitEnd, rbMem, 3P/4P undealt priors, HistoryStore isolation, and PromptExport sync', async () => {
  const { FS } = loadFSIntoVM(modScripts, { seed: 7017 });

  // P0-10: PromptExport.buildSingleJson -> HistoryStore.importJson round-trip
  await FS.HistoryStore.clearAll();
  const sampleRec = {
    id: 'm_r17_single',
    schema: 1,
    ts: Date.now(),
    version: FS.VERSION,
    humanSeat: 0,
    aiLevel: 'expert',
    aiLabel: '專家',
    opts: { players: 5, markers: true, roles: true, agents: true, startSeat: 0 },
    pool: { qian: 2, jun: 2, te: 1 },
    players: [{ seat: 0, name: '你', human: true, identity: 'te', role: 'yidianyuan', roleName: '譯電員', alive: true, won: true, counts: { red: 0, blue: 2, dual: 0, black: 0 } }],
    steps: [{ i: 0, turn: 0, type: 'start', pub: '對局開始', god: '對局開始', snap: { players: [] } }],
    decisions: [
      { idx: 0, trivial: false, turn: 1, reqType: 'opt', hand: [], intel: [], humanText: '發動', expertText: '發動', agreed: true, severity: 'match', expertBelief: { 1: 10 }, transit: { cardId: 1, sender: 1, holder: 0, mode: 'mi', dir: 1, faceUp: false, seenHuman: false, knownHuman: 'red' } },
      { idx: 1, trivial: false, turn: 2, reqType: 'pick', hand: [], intel: [], humanText: '挑選牌', expertText: null, agreed: true, severity: 'match', expertBelief: {} }
    ],
    exposure: [],
    result: { winners: [0], camp: 'te', reason: 'mission', text: '譯電員獲勝' },
    outcome: 'win',
    turns: 3,
    note: 'preserved note'
  };
  const singleJson = FS.PromptExport.buildSingleJson(sampleRec);
  const impRes = await FS.HistoryStore.importJson(singleJson);
  assert.equal(impRes.added, 1, 'importJson must accept single-match { match: rec } bundle');

  // P2-12: Summary-only saveMatch preserves note & compression stats; deleting A never drops concurrent save B
  await FS.HistoryStore.saveMatch({ id: 'm_r17_single', ts: sampleRec.ts, humanSeat: 0, players: sampleRec.players });
  const afterSummary = await FS.HistoryStore.getMatch('m_r17_single');
  assert.equal(afterSummary.note, 'preserved note', 'Summary-only saveMatch must preserve existing note');
  assert.ok(afterSummary.rawBytes > 0, 'Summary-only saveMatch must preserve existing rawBytes');

  await FS.HistoryStore.saveMatch({ id: 'm_delA', ts: 100, players: [{ seat: 0, identity: 'jun' }], steps: [], decisions: [], exposure: [] });
  const saveBP = FS.HistoryStore.saveMatch({ id: 'm_saveB', ts: 200, players: [{ seat: 0, identity: 'jun' }], steps: [{ i: 0 }], decisions: [], exposure: [] });
  await FS.HistoryStore.deleteMatch('m_delA');
  await saveBP;
  assert.ok(await FS.HistoryStore.getMatch('m_saveB'), 'Deleting match A must NOT abort concurrent save of match B');

  // P2-13 & P2-14: PromptExport rules sync, knownHuman color, and no %隊友 line for te human
  const md = FS.PromptExport.buildMarkdown(sampleRec);
  assert.ok(md.includes('4 人局'), 'PromptExport rules must mention 4P 2-survivor rule');
  assert.ok(md.includes('不能識破角色技能'), 'PromptExport rules must state skills cannot be negated by 識破');
  assert.ok(md.includes('先打先生效（FIFO）'), 'PromptExport rules must mention 秘密下達 FIFO');
  assert.ok(md.includes('宣勝優先於死亡'), 'PromptExport rules must mention win-before-death');
  assert.ok(md.includes('當時已知顏色：紅色'), 'PromptExport must display transit.knownHuman color');
  assert.ok(!md.includes('%隊友'), 'PromptExport must NOT print misleading %隊友 belief line when human is 特工');

  // P0-12: Recorder formatDecision (opt/pickIntel/seat -1/main.end), snapshot idPublic, knownHuman, and transitEnd clearing
  const g = new FS.Game({ players: 5, markers: true, roles: true, agents: true, humanSeat: 0, strict: true });
  g.setup();
  g.players[0].identity = 'te'; g.players[0].role = 'dameinv'; g.players[0].rolePublic = true;
  g.players[1].identity = 'jun'; g.players[2].identity = 'jun'; g.players[3].identity = 'qian'; g.players[4].identity = 'qian';
  g.players[0].intel = [FS.Cards[0]];
  const answers = [true, { seat: 0, cardId: FS.Cards[0].id }, -1, { type: 'end' }, { type: 'reject' }];
  let ai = 0;
  g.players[0].ctrl = { ask() { return answers[ai++]; } };
  FS.AI.attach(g);
  const recH = FS.Recorder.attach(g, { humanSeat: 0, aiLevel: 'expert', save: false });
  g.turnNo = 2; g.turn = { seat: 0, sent: true, locked: new Set(), phase: 'end' };

  await g.players[0].ctrl.ask(g, g.players[0], { type: 'opt', sk: 'suanji', step: 'use', text: '發動【算計】？', options: [{ value: true, label: '發動' }, { value: false, label: '不發動' }] });
  await g.players[0].ctrl.ask(g, g.players[0], { type: 'pickIntel', sk: 'suanji', step: 'pick', text: '選一張情報', items: [{ seat: 0, card: FS.Cards[0] }] });
  await g.players[0].ctrl.ask(g, g.players[0], { type: 'seat', sk: 'zhenxiang', step: 'target', text: '選目標', seats: [1, 2], cancel: true });
  await g.players[0].ctrl.ask(g, g.players[0], { type: 'main', options: { uses: [], skills: [], canSend: false, canEnd: true, intel: [] } });

  g.transit = { id: 1, card: FS.Cards[0], sender: 1, holder: 0, mode: 'mi', dir: 1, target: null, faceUp: false, seen: new Set([1]), known: { 0: 'red' } };
  await g.players[0].ctrl.ask(g, g.players[0], { type: 'arrive', forced: false, canReject: true, uses: [], returned: false });
  await g.emit('transitEnd', {});
  await g.emit('receive', { seat: 0, card: FS.Cards[5], sender: 3, killer: 3, ctx: { sender: 3, mode: 'zhi', direct: true } });

  const decs = recH.getRecord().decisions;
  assert.equal(decs[0].humanText, '發動');
  assert.ok(decs[1].humanText.includes('選擇 你 的情報') && !decs[1].humanText.includes('{'));
  assert.equal(decs[2].humanText, '不指定');
  assert.equal(decs[3].humanText, '結束回合');
  assert.equal(decs[4].transit.knownHuman, 'red');
  assert.ok(!decs[4].godOutcome.includes('危險情報'), 'transitEnd must clear pendingArriveDec so later turns cannot overwrite godOutcome');

  // P1-15: rbMem must NOT corrupt remaining seats when te human reveals identity
  g.players[1].alive = false; g.players[1].revealed = true;
  await g.emit('death', { seat: 1, killer: 3, identity: 'jun', role: 'laoqiang' });
  g.players[0].revealed = true;
  await g.emit('identity', { seat: 0, identity: 'te', why: '成仁取義' });
  const belAfter = FS.Recorder.getBeliefs(g, 0);
  const s2 = belAfter.rows.find((r) => r.seat === 2);
  assert.equal(s2.probs.qian, 50, 'te human revealing identity must NOT lock unknown seats to 98% qian');
  assert.equal(recH.getRecord().steps.slice(-1)[0].snap.players[0].idPublic, true, 'takeSnapshot.idPublic must mirror p.revealed');

  // P1-16: 3P & 4P Turn-0 beliefs match exact combinatorial priors with undealt cover cards
  const g4 = new FS.Game({ players: 4, markers: true, roles: true, agents: true, humanSeat: 0, strict: true });
  g4.setup(); g4.players[0].identity = 'jun';
  FS.AI.attach(g4); FS.Recorder.attach(g4, { humanSeat: 0, aiLevel: 'expert', save: false });
  assert.deepEqual(JSON.parse(JSON.stringify(FS.Recorder.getBeliefs(g4, 0).rows[0].probs)), { qian: 40, jun: 20, te: 40 });

  const g3 = new FS.Game({ players: 3, markers: true, roles: true, agents: true, humanSeat: 0, strict: true });
  g3.setup(); g3.players[0].identity = 'jun';
  FS.AI.attach(g3); FS.Recorder.attach(g3, { humanSeat: 0, aiLevel: 'expert', save: false });
  assert.deepEqual(JSON.parse(JSON.stringify(FS.Recorder.getBeliefs(g3, 0).rows[0].probs)), { qian: 33, jun: 0, te: 67 });
});


