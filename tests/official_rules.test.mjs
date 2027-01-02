// 《風聲再臨》官方規則說明書（P1～P18）全章節自動化規格驗證測試
// 涵蓋：牌庫組成、回合流程、三種傳遞與標記、P3 後發先至響應鏈與燒毀／暗殺互動、
// 全 15 種功能牌精確效果、死亡與宣勝優先序、以及關鍵角色技能與狀態切換。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractScriptsFromHtml, loadFSIntoVM } from './load_app.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');
const scripts = extractScriptsFromHtml(html, REPO_ROOT);

function createEnv(seed = 2027) {
  return loadFSIntoVM(scripts, { seed });
}

function makeCard(FS, predicate, excludeIds = new Set()) {
  const c = FS.Cards.find((x) => !excludeIds.has(x.id) && predicate(x));
  assert.ok(c, 'Expected matching card in FS.Cards');
  excludeIds.add(c.id);
  return Object.assign({}, c);
}

function setupManualGame(FS, {
  players = 5,
  identities = ['jun', 'qian', 'jun', 'qian', 'te'],
  roles = null,
  hidden = null,
  markers = true,
  handlers = {}
} = {}) {
  const g = new FS.Game({
    players,
    markers,
    roles: !!roles,
    agents: identities.includes('te'),
    humanSeat: 0,
    startSeat: 0,
    strict: true
  });
  g.setup();
  // Clean hands/intel so tests control exact cards deterministically
  g.players.forEach((p, i) => {
    p.identity = identities[i];
    p.hand = [];
    p.intel = [];
    p.alive = true;
    p.revealed = false;
    p.flags = {};
    if (roles && roles[i]) {
      p.role = roles[i];
      const info = FS.RoleById[roles[i]];
      p.hidden = hidden ? !!hidden[i] : !!info.status;
      p.rolePublic = !p.hidden;
    }
    p.ctrl = {
      ask(game, me, req) {
        if (handlers[i]) {
          const out = handlers[i](game, me, req);
          if (out !== undefined) return out;
        }
        if (req.type === 'respond') return { type: 'pass' };
        if (req.type === 'arrive') return req.canReject ? { type: 'reject' } : { type: 'accept' };
        if (req.type === 'opt') return false;
        if (req.type === 'discard') return me.hand.slice(0, req.n).map((c) => c.id);
        if (req.type === 'main') return { type: 'end' };
        return null;
      }
    };
  });
  // Sync g.pool to match identities
  const pool = { qian: 0, jun: 0, te: 0 };
  identities.forEach((id) => { pool[id] = (pool[id] || 0) + 1; });
  g.pool = pool;
  g.turnNo = 1;
  g.turn = { seat: 0, sent: false, locked: new Set(), phase: 'main1' };
  return g;
}

// ============================================================================
// 第一章（P1～P2）：組件規格、牌庫 87 張、顏色／標記數量與人數身分配置
// ============================================================================
test('Rulebook P1-P2: 87-card deck composition, 15 card types, 15 encrypted markers, 25 roles, and official identity pools', () => {
  const { FS } = createEnv();
  assert.equal(FS.Cards.length, 87, 'Official deck must contain exactly 87 basic cards');
  assert.equal(Object.keys(FS.NAMES).length, 15, 'Must define exactly 15 basic functional card types');

  const byColor = { red: 0, blue: 0, black: 0, dual: 0 };
  let lockedCount = 0;
  let turnCount = 0;
  for (const c of FS.Cards) {
    byColor[c.color]++;
    if (c.lock) lockedCount++;
    if (c.turn) turnCount++;
  }
  assert.equal(byColor.dual, 3, 'Must have exactly 3 dual-color 機密文件 cards');
  assert.equal(byColor.red + byColor.blue, 42, 'Must have 42 single-color true intel cards (21 red + 21 blue)');
  assert.equal(byColor.red, 21);
  assert.equal(byColor.blue, 21);
  assert.equal(byColor.black, 42, 'Must have 42 black (fake) intel cards');
  assert.equal(lockedCount, 15, 'Official rulebook specifies 15 encrypted (🔒) cards');
  assert.ok(turnCount > 0, 'Must include turn (⇄) marker cards');

  // All 25 roles present: 15 regular + 10 status roles
  assert.equal(FS.Roles.length, 25, 'Official rulebook includes 25 roles');
  const statusRoles = FS.Roles.filter((r) => r.status);
  const regularRoles = FS.Roles.filter((r) => !r.status);
  assert.equal(statusRoles.length, 10, 'Must have 10 status roles');
  assert.equal(regularRoles.length, 15, 'Must have 15 regular roles');

  // Official P2 identity pools (3P-7P)
  assert.deepEqual(JSON.parse(JSON.stringify(FS.IDENT_POOL[3])), { qian: 1, jun: 1, te: 2 });
  assert.deepEqual(JSON.parse(JSON.stringify(FS.IDENT_POOL[4])), { qian: 2, jun: 2, te: 2 });
  assert.deepEqual(JSON.parse(JSON.stringify(FS.IDENT_POOL[5])), { qian: 2, jun: 2, te: 1 });
  assert.deepEqual(JSON.parse(JSON.stringify(FS.IDENT_POOL[6])), { qian: 2, jun: 2, te: 2 });
  assert.deepEqual(JSON.parse(JSON.stringify(FS.IDENT_POOL[7])), { qian: 3, jun: 3, te: 1 });
});

// ============================================================================
// 第二章（P4）：標準回合流程、空手必傳抽 1、棄牌上限 6、牌庫重洗
// ============================================================================
test('Rulebook P4: turn flow draws 2, enforces mandatory send (auto-draw 1 if hand empty), enforces 6-card hand limit, and reshuffles discard when deck empties', async () => {
  const { FS } = createEnv(101);
  let mainCalls = 0;
  const used = new Set();
  const cZeng = makeCard(FS, (c) => c.name === 'zengyuan', used);
  const g = setupManualGame(FS, {
    players: 3,
    identities: ['jun', 'qian', 'te'],
    handlers: {
      0: (game, me, req) => {
        if (req.type === 'main') {
          mainCalls++;
          // Main phase allows unlimited functional cards before mandatory send
          if (mainCalls === 1 && me.hand.some((c) => c.id === cZeng.id)) {
            return { type: 'use', cardId: cZeng.id };
          }
          return { type: 'send' };
        }
        if (req.type === 'intel') {
          const o = req.options[0];
          return { cardId: o.cardId, mode: o.modes[0], dir: 1, target: o.targets[0] };
        }
        if (req.type === 'discard') return me.hand.slice(0, req.n).map((c) => c.id);
        return undefined;
      },
      1: (game, me, req) => (req.type === 'arrive' ? { type: 'accept' } : undefined)
    }
  });
  // Give seat 0 six cards already + cZeng so after draw 2 + zengyuan (1) - 1 zengyuan - 1 sent = 7 -> must discard down to 6
  g.players[0].hand = [
    cZeng,
    makeCard(FS, (c) => c.color === 'red', used),
    makeCard(FS, (c) => c.color === 'red', used),
    makeCard(FS, (c) => c.color === 'blue', used),
    makeCard(FS, (c) => c.color === 'blue', used),
    makeCard(FS, (c) => c.color === 'red', used)
  ];
  // Leave only 1 card in deck and put 10 in discard to verify deck reshuffle & deckOut flag
  g.discard = g.deck.splice(1, 10);
  g.deck = g.deck.slice(0, 1);
  assert.equal(g.deckOut, false);

  await g.playTurn(g.players[0]);
  assert.equal(g.deckOut, true, 'Exhausting deck must reshuffle discard and mark deckOut=true');
  assert.equal(g.players[0].hand.length, 6, 'Turn end must enforce 6-card hand limit');
  assert.equal(g.players[1].intel.length, 1, 'Mandatory send must resolve before turn ends');

  // Verify empty-hand mandatory send auto-draws 1 from deck
  g.players[0].hand = [];
  g.turn = { seat: 0, sent: false, locked: new Set(), phase: 'main1' };
  const deckBefore = g.deck.length;
  await g.sendIntel(g.players[0], null);
  assert.equal(g.deck.length, deckBefore - 1, 'Empty hand on mandatory send must auto-draw 1 from deck');
  assert.equal(g.players[1].intel.length, 2, 'Auto-drawn card must be transmitted as intel');
});

// ============================================================================
// 第三章（P2, P4）：三種傳遞方式（密電／文本／直達）＋ ⇄ 轉向 ＋ 🔒 加密
// ============================================================================
test('Rulebook P2 & P4: transmission modes (密電/文本/直達), ⇄ reverse direction, bounce-back forced receive, and 🔒 encryption immunity', async () => {
  const { FS } = createEnv(102);
  const used = new Set();
  const miTurn = makeCard(FS, (c) => c.send === 'mi' && c.turn && c.color === 'red', used);
  const zhiCard = makeCard(FS, (c) => c.send === 'zhi' && c.color === 'blue', used);
  const wenCard = makeCard(FS, (c) => c.send === 'wen' && c.color === 'red', used);
  const wxCard = makeCard(FS, (c) => c.name === 'weixian' && c.lock, used);
  const burnCard = makeCard(FS, (c) => c.name === 'shaohui', used);
  const visited = [];

  const g = setupManualGame(FS, {
    players: 4,
    identities: ['jun', 'qian', 'jun', 'qian'],
    handlers: {
      1: (game, me, req) => { if (req.type === 'arrive') { visited.push(1); return { type: 'reject' }; } },
      2: (game, me, req) => { if (req.type === 'arrive') { visited.push(2); return { type: 'reject' }; } },
      3: (game, me, req) => { if (req.type === 'arrive') { visited.push(3); return { type: 'reject' }; } },
      0: (game, me, req) => { if (req.type === 'arrive') { visited.push(0); assert.equal(req.canReject, false, 'Bounce-back to sender must force accept'); return { type: 'accept' }; } }
    }
  });

  // 1. 密電 with ⇄ reverse direction (dir = -1): 0 -> 3 -> 2 -> 1 -> forced back to 0
  g.players[0].hand = [miTurn];
  await g.sendIntel(g.players[0], { cardId: miTurn.id, mode: 'mi', dir: -1, target: null });
  assert.deepEqual(visited, [3, 2, 1, 0], '⇄ reverse 密電 must travel 3 -> 2 -> 1 -> forced 0');
  assert.equal(g.players[0].intel[0].id, miTurn.id);

  // 2. 直達 to seat 2: reject bounces straight to sender 0 without visiting seats 3 or 1
  visited.length = 0;
  g.players[0].hand = [zhiCard];
  g.turn.sent = false;
  await g.sendIntel(g.players[0], { cardId: zhiCard.id, mode: 'zhi', dir: 1, target: 2 });
  assert.deepEqual(visited, [2, 0], 'Rejected 直達 must bounce directly back to sender without passing intermediate players');

  // 3. 危險情報 allows all 3 modes (mi / wen / zhi)
  g.players[0].hand = [wxCard];
  const wxOpts = g.intelOptions(g.players[0], null);
  assert.deepEqual(JSON.parse(JSON.stringify(wxOpts[0].modes)), ['mi', 'wen', 'zhi'], '危險情報 must allow 密電/文本/直達');

  // 4. 文本 sets faceUp = true during transit
  let sawFaceUp = false;
  g.on((t) => { if (t === 'arrive' && g.transit && g.transit.card.id === wenCard.id) sawFaceUp = g.transit.faceUp; });
  g.players[0].hand = [wenCard];
  g.turn.sent = false;
  await g.sendIntel(g.players[0], { cardId: wenCard.id, mode: 'wen', dir: 1, target: null });
  assert.equal(sawFaceUp, true, '文本 must be face-up throughout transit');

  // 5. 🔒 Encrypted black intel cannot be burned by 燒毀
  g.players[1].intel = [wxCard]; // wxCard is black + lock:true
  assert.equal(g.burnable().length, 0, 'Encrypted (🔒) black intel must not be burnable');
  g.players[0].hand = [burnCard];
  assert.equal(g.mainOptions(g.players[0]).uses.some((u) => u.name === 'shaohui'), false, '燒毀 must be disabled when only encrypted black exists');
});

// ============================================================================
// 第四章（P3 條文 ①～⑦）：後發先至（LIFO）響應鏈、暗殺 vs 燒毀雙向結算、UI 過濾器合規性
// ============================================================================
test('Rulebook P3: LIFO response stack (識破 negates 識破; 暗殺 over 燒毀 kills; 燒毀 over 暗殺 rescues via LIFO)', async () => {
  // 4A: 識破 negating 識破 restores original 增援
  {
    const { FS } = createEnv(201);
    const used = new Set();
    const zeng = makeCard(FS, (c) => c.name === 'zengyuan', used);
    const sp1 = makeCard(FS, (c) => c.name === 'shipo', used);
    const sp2 = makeCard(FS, (c) => c.name === 'shipo', used);
    let sp1Played = false, sp2Played = false;
    const g = setupManualGame(FS, {
      players: 3,
      identities: ['jun', 'qian', 'jun'],
      handlers: {
        1: (game, me, req) => {
          if (req.type === 'respond' && !sp1Played && req.options.some((o) => o.cardId === sp1.id)) {
            sp1Played = true;
            return { type: 'use', cardId: sp1.id };
          }
        },
        2: (game, me, req) => {
          if (req.type === 'respond' && sp1Played && !sp2Played && req.options.some((o) => o.cardId === sp2.id)) {
            sp2Played = true;
            return { type: 'use', cardId: sp2.id };
          }
        }
      }
    });
    g.players[0].hand = [zeng];
    g.players[1].hand = [sp1];
    g.players[2].hand = [sp2];
    await g.useCard(g.players[0], zeng, { type: 'use', cardId: zeng.id });
    assert.equal(sp1Played && sp2Played, true);
    assert.equal(g.players[0].hand.length, 1, '識破 negating 識破 must let original 增援 resolve and draw 1');
  }

  // 4B: User match replay — Turn player (2 black) plays 燒毀 first, 職業殺手 responds with 暗殺 -> LIFO resolves 暗殺 first -> kills before 燒毀 resolves!
  {
    const { FS } = createEnv(202);
    const used = new Set();
    const blk1 = makeCard(FS, (c) => c.color === 'black' && !c.lock, used);
    const blk2 = makeCard(FS, (c) => c.color === 'black' && c.lock, used);
    const burn = makeCard(FS, (c) => c.name === 'shaohui', used);
    const kBlk = makeCard(FS, (c) => c.color === 'black', used);
    const kCost = [
      makeCard(FS, (c) => c.color === 'red', used),
      makeCard(FS, (c) => c.color === 'blue', used),
      makeCard(FS, (c) => c.color === 'red', used)
    ];
    let anshaFired = false;
    const g = setupManualGame(FS, {
      players: 3,
      identities: ['jun', 'qian', 'te'],
      roles: ['qibai', 'daofeng', 'shashou'],
      handlers: {
        2: (game, me, req) => {
          if (req.type === 'respond' && !anshaFired && req.options.some((o) => o.skill === 'ansha')) {
            anshaFired = true;
            return { type: 'skill', sk: 'ansha' };
          }
          if (req.sk === 'ansha' && req.step === 'cost') return 'discard';
          if (req.sk === 'ansha' && req.step === 'discard') return kCost.map((c) => c.id);
          if (req.sk === 'ansha' && req.step === 'card') return [kBlk.id];
        }
      }
    });
    g.players[2].flags.employer = 1; // employer is qian; killing jun seat 0 completes agent mission
    g.players[0].intel = [blk1, blk2];
    g.players[0].hand = [burn];
    g.players[2].hand = [...kCost, kBlk];

    let gameOver = null;
    try {
      await g.useCard(g.players[0], burn, { type: 'use', cardId: burn.id, intel: { seat: 0, cardId: blk1.id } });
    } catch (e) {
      gameOver = e.result || null;
    }
    assert.equal(anshaFired, true);
    assert.equal(g.players[0].alive, false, 'LIFO 暗殺 resolves before 燒毀, killing turn player at 3 black');
    assert.ok(gameOver && gameOver.camp === 'te' && gameOver.winners.includes(2), '職業殺手 completes agent mission upon killing non-employer camp');
  }

  // 4C: P3 LIFO Counter-Burn Rescue! Turn player (2 black, holding 燒毀) announces intel -> 職業殺手 fires 暗殺 -> Turn player responds ON TOP with 燒毀 -> 燒毀 resolves FIRST (2->1) -> 暗殺 resolves SECOND (1->2) -> SURVIVES!
  {
    const { FS } = createEnv(203);
    const used = new Set();
    const blk1 = makeCard(FS, (c) => c.color === 'black' && !c.lock, used);
    const blk2 = makeCard(FS, (c) => c.color === 'black' && c.lock, used);
    const burn = makeCard(FS, (c) => c.name === 'shaohui', used);
    const filler = makeCard(FS, (c) => c.color === 'blue' && c.send === 'mi', used);
    const kBlk = makeCard(FS, (c) => c.color === 'black', used);
    const kCost = [
      makeCard(FS, (c) => c.color === 'red', used),
      makeCard(FS, (c) => c.color === 'blue', used),
      makeCard(FS, (c) => c.color === 'red', used)
    ];
    let anshaFired = false, counterBurned = false;
    const g = setupManualGame(FS, {
      players: 3,
      identities: ['jun', 'qian', 'te'],
      roles: ['qibai', 'daofeng', 'shashou'],
      handlers: {
        0: (game, me, req) => {
          if (req.type === 'respond' && anshaFired && !counterBurned && req.options.some((o) => o.cardId === burn.id)) {
            counterBurned = true;
            return { type: 'use', cardId: burn.id, intel: { seat: 0, cardId: blk1.id } };
          }
          if (req.type === 'intel') return { cardId: filler.id, mode: 'mi', dir: 1, target: null };
        },
        1: (game, me, req) => (req.type === 'arrive' ? { type: 'accept' } : undefined),
        2: (game, me, req) => {
          if (req.type === 'respond' && !anshaFired && req.options.some((o) => o.skill === 'ansha')) {
            anshaFired = true;
            return { type: 'skill', sk: 'ansha' };
          }
          if (req.sk === 'ansha' && req.step === 'cost') return 'discard';
          if (req.sk === 'ansha' && req.step === 'discard') return kCost.map((c) => c.id);
          if (req.sk === 'ansha' && req.step === 'card') return [kBlk.id];
        }
      }
    });
    g.players[2].flags.employer = 1;
    g.players[0].intel = [blk1, blk2];
    g.players[0].hand = [burn, filler];
    g.players[2].hand = [...kCost, kBlk];

    await g.sendIntel(g.players[0], null);
    assert.equal(anshaFired, true);
    assert.equal(counterBurned, true, 'Turn player must be able to respond with 燒毀 on top of 暗殺');
    assert.equal(g.players[0].alive, true, 'LIFO 燒毀 resolves before 暗殺 (2->1->2 black), rescuing player!');
    assert.equal(g.counts(g.players[0]).black, 2, 'Player survives with blk2 + kBlk (2 black total)');
    assert.equal(g.players[2].hand.length, 0, 'P3 ⑥: 暗殺 cost (discard 3 + 1 black) remains paid even though target survived');
  }
});

test('Rulebook P3 UI fix: UI.respFilter allows 燒毀 when near death, under 暗殺, or alongside other respond cards, and Recorder ignores UI auto-passes', async () => {
  const { FS } = createEnv(204);
  const used = new Set();
  const blk1 = makeCard(FS, (c) => c.color === 'black' && !c.lock, used);
  const blk2 = makeCard(FS, (c) => c.color === 'black' && c.lock, used);
  const burn = makeCard(FS, (c) => c.name === 'shaohui', used);
  const dh = makeCard(FS, (c) => c.name === 'diaohu', used);

  const g = setupManualGame(FS, { players: 3, identities: ['jun', 'qian', 'te'] });
  FS.UI.game = g;
  FS.UI.me = 0;

  const burnOpt = { cardId: burn.id, name: 'shaohui', need: 'intel', intels: [{ seat: 0, cardId: blk1.id }] };
  const dhOpt = { cardId: dh.id, name: 'diaohu', need: 'none' };

  // 1. Safe (0 black) + unrelated opponent announce -> filtered out (no annoying prompt)
  g.players[0].intel = [];
  assert.equal(FS.UI.respFilter({ trig: { kind: 'announce', actor: 1, chain: [] }, options: [burnOpt], key: false }).length, 0);

  // 2. Safe (0 black) + another respond card (調虎離山) already shown -> 燒毀 stays clickable!
  const withOther = FS.UI.respFilter({ trig: { kind: 'accept', actor: 1, chain: [] }, options: [dhOpt, burnOpt], key: true });
  assert.equal(withOther.length, 2, '燒毀 must remain clickable when respond prompt is already open for another card');

  // 3. Near death (2 black, 1 burnable on self) -> prompted on opponent announce, received (even non-black), and req.key (e.g. 鎖定->你)!
  g.players[0].intel = [blk1, blk2];
  assert.equal(FS.UI.respFilter({ trig: { kind: 'announce', actor: 1, chain: [] }, options: [burnOpt], key: false }).length, 1);
  assert.equal(FS.UI.respFilter({ trig: { kind: 'received', actor: 1, card: { color: 'blue' }, chain: [] }, options: [burnOpt], key: false }).length, 1);
  assert.equal(FS.UI.respFilter({ trig: { kind: 'use', actor: 1, chain: [] }, options: [burnOpt], key: true }).length, 1);

  // 4. Direct 暗殺 on chain targeting me -> prompted for LIFO counter-burn even on use/announce!
  const anshaChain = [{ user: 2, skill: 'ansha', data: { target: 0 } }];
  assert.equal(FS.UI.respFilter({ trig: { kind: 'use', actor: 0, chain: anshaChain }, options: [burnOpt], key: false }).length, 1);

  // 5. Recorder ignores UI-filtered silent auto-passes (req.shown.length === 0)
  g.players[0].intel = [];
  g.players[0].hand = [burn];
  g.players[0].ctrl = {
    ask(game, p, req) {
      req.shown = []; // Simulate UI.ask silently auto-passing
      return Promise.resolve({ type: 'pass' });
    }
  };
  FS.AI.attach(g);
  const recH = FS.Recorder.attach(g, { humanSeat: 0, aiLevel: 'expert', save: false });
  await g.players[0].ctrl.ask(g, g.players[0], { type: 'respond', trig: { kind: 'announce', actor: 1, chain: [] }, options: [burnOpt] });
  assert.equal(recH.getRecord().decisions.length, 0, 'Recorder must not blame human for UI-hidden silent auto-pass');
});

// ============================================================================
// 第五章（P5～P8）：全 15 種基礎功能牌精確規則驗證
// ============================================================================
test('Rulebook P5-P8: all 15 basic functional cards execute exact official mechanics', async () => {
  // 1. 試探 (say & draw variants + always removed from game even if negated)
  {
    const { FS } = createEnv(301);
    const used = new Set();
    const stSay = makeCard(FS, (c) => c.name === 'shitan' && c.v.type === 'say', used);
    const stDraw = makeCard(FS, (c) => c.name === 'shitan' && c.v.type === 'draw' && c.v.draw === 'jun', used);
    const filler = makeCard(FS, (c) => c.color === 'red', used);
    const sp = makeCard(FS, (c) => c.name === 'shipo', used);
    const g = setupManualGame(FS, {
      players: 3,
      identities: ['jun', 'qian', 'jun'],
      handlers: {
        1: (game, me, req) => { if (req.type === 'choose' && req.id === 'shitan') return 'taken'; }, // hides identity by giving 1 card
        2: (game, me, req) => {
          if (req.type === 'respond' && req.options.some((o) => o.cardId === sp.id)) return { type: 'use', cardId: sp.id };
        }
      }
    });
    g.players[0].hand = [stSay, stDraw];
    g.players[1].hand = [filler];
    await g.useCard(g.players[0], stSay, { type: 'use', cardId: stSay.id, target: 1 });
    assert.equal(g.players[0].hand.some((c) => c.id === filler.id), true, '試探 taken option transfers random card without revealing identity');
    assert.equal(g.know[0].ident[1], undefined, 'Choosing taken on 試探 must NOT reveal identity');
    assert.equal(g.removed.some((c) => c.id === stSay.id), true, '試探 must be removed from game (not discarded)');

    // Even when negated by 識破, 試探 still goes to removed (never leaks variant to discard!)
    g.players[2].hand = [sp];
    g.players[1].hand = [makeCard(FS, (c) => c.color === 'blue', used)];
    await g.useCard(g.players[0], stDraw, { type: 'use', cardId: stDraw.id, target: 1 });
    assert.equal(g.removed.some((c) => c.id === stDraw.id), true, 'Negated 試探 must still be removed face-down');
  }

  // 2. 秘密下達 (forces color incl. dual; reveals hand if absent; removed from game)
  {
    const { FS } = createEnv(302);
    const used = new Set();
    const mm = makeCard(FS, (c) => c.name === 'mimi', used);
    const redIdx = mm.v.indexOf('red');
    const blueIdx = mm.v.indexOf('blue');
    const dualCard = makeCard(FS, (c) => c.color === 'dual', used);
    const blkCard = makeCard(FS, (c) => c.color === 'black' && c.send === 'mi', used);
    let mimiEvent = null;
    const g = setupManualGame(FS, {
      players: 3,
      identities: ['jun', 'qian', 'te'],
      handlers: {
        1: (game, me, req) => {
          if (req.type === 'respond' && req.options.some((o) => o.cardId === mm.id)) {
            return { type: 'use', cardId: mm.id, arg: redIdx };
          }
          if (req.type === 'arrive') return { type: 'accept' };
        },
        0: (game, me, req) => {
          if (req.type === 'intel') {
            assert.equal(req.options.length, 1, '秘密下達 calling red must restrict options to matching red/dual card');
            assert.equal(req.options[0].cardId, dualCard.id, 'Dual-color 機密文件 must satisfy red 秘密下達');
            return { cardId: dualCard.id, mode: 'zhi', dir: 1, target: 1 };
          }
        }
      }
    });
    g.on((t, d) => { if (t === 'mimiResult') mimiEvent = d; });
    g.players[0].hand = [dualCard, blkCard];
    g.players[1].hand = [mm];
    await g.sendIntel(g.players[0], null);
    assert.equal(mimiEvent.has, true);
    assert.equal(g.removed.some((c) => c.id === mm.id), true, '秘密下達 must be removed from game');

    // Absent color reveals sender hand
    const mm2 = makeCard(FS, (c) => c.name === 'mimi', used);
    const blueIdx2 = mm2.v.indexOf('blue');
    mimiEvent = null;
    g.players[0].hand = [blkCard];
    g.players[1].hand = [mm2];
    g.players[1].ctrl = {
      ask(game, me, req) {
        if (req.type === 'respond' && req.options.some((o) => o.cardId === mm2.id)) return { type: 'use', cardId: mm2.id, arg: blueIdx2 };
        if (req.type === 'arrive') return { type: 'accept' };
        return { type: 'pass' };
      }
    };
    g.players[0].ctrl = {
      ask(game, me, req) {
        if (req.type === 'intel') return { cardId: blkCard.id, mode: 'mi', dir: 1, target: null };
        return { type: 'pass' };
      }
    };
    g.turn.sent = false;
    await g.sendIntel(g.players[0], null);
    assert.equal(mimiEvent.has, false, 'Lacking requested color triggers hand reveal');
    assert.equal(mimiEvent.cards.length, 1);
  }

  // 3. 公開文本 (hand swap + discarding swapped 公開文本; receive triggers forced identity action)
  {
    const { FS } = createEnv(303);
    const used = new Set();
    const gk1 = makeCard(FS, (c) => c.name === 'gongkai' && c.v.forced === 'jun', used);
    const gk2 = makeCard(FS, (c) => c.name === 'gongkai', used);
    const g = setupManualGame(FS, { players: 3, identities: ['jun', 'qian', 'te'] });
    g.players[0].hand = [gk1];
    g.players[1].hand = [gk2];
    await g.useCard(g.players[0], gk1, { type: 'use', cardId: gk1.id, target: 1 });
    assert.equal(g.players[1].hand[0].id, gk1.id, 'Target receives played 公開文本');
    assert.equal(g.players[0].hand.length, 0, 'Swapping into another 公開文本 must discard it');
    assert.equal(g.discard.some((c) => c.id === gk2.id), true);

    // Receiving 公開文本 forces forced camp's action
    const gkDraw = makeCard(FS, (c) => c.name === 'gongkai' && c.v.forced === 'jun' && c.v.act === 'draw1', used);
    const hBefore = g.players[0].hand.length;
    await g.takeIntel(g.players[0], gkDraw, 1, { sender: 1 });
    assert.equal(g.players[0].hand.length, hBefore + 1, 'Receiving 公開文本 executes forced identity action');
  }

  // 4. 截獲 (can reject after intercepting!) + 調虎離山 (continues mi / bounces zhi) + 轉移 (works even when 鎖定!)
  {
    const { FS } = createEnv(304);
    const used = new Set();
    const miCard = makeCard(FS, (c) => c.send === 'mi' && c.color === 'red', used);
    const jh = makeCard(FS, (c) => c.name === 'jiehuo', used);
    const dh = makeCard(FS, (c) => c.name === 'diaohu', used);
    const sd = makeCard(FS, (c) => c.name === 'suoding', used);
    const zy = makeCard(FS, (c) => c.name === 'zhuanyi', used);
    let jhUsed = false, jhRejected = false, dhUsed = false;

    const g = setupManualGame(FS, {
      players: 4,
      identities: ['jun', 'qian', 'jun', 'qian'],
      handlers: {
        1: (game, me, req) => (req.type === 'arrive' ? { type: 'accept' } : undefined),
        2: (game, me, req) => {
          if (req.type === 'respond' && !jhUsed && req.options.some((o) => o.cardId === jh.id)) {
            jhUsed = true;
            return { type: 'use', cardId: jh.id };
          }
          if (req.type === 'arrive' && jhUsed && !jhRejected) {
            assert.equal(req.canReject, true, 'Interceptor via 截獲 must NOT be forced to accept');
            jhRejected = true;
            return { type: 'reject' };
          }
        },
        3: (game, me, req) => (req.type === 'arrive' ? { type: 'accept' } : undefined),
        0: (game, me, req) => {
          if (req.type === 'respond' && jhRejected && !dhUsed && req.options.some((o) => o.cardId === dh.id)) {
            dhUsed = true;
            return { type: 'use', cardId: dh.id }; // cancel seat 3's accept -> bounces to seat 0
          }
          if (req.type === 'arrive') return { type: 'accept' };
        }
      }
    });
    g.players[0].hand = [miCard, dh];
    g.players[2].hand = [jh];
    await g.sendIntel(g.players[0], { cardId: miCard.id, mode: 'mi', dir: 1, target: null });
    assert.equal(jhUsed && jhRejected && dhUsed, true);
    assert.equal(g.players[0].intel[0].id, miCard.id, '截獲 -> reject -> 調虎離山 cancels seat 3 accept -> returns to sender 0');

    // 鎖定 blocks reject, but 轉移 still works when locked!
    const mi2 = makeCard(FS, (c) => c.send === 'mi' && c.color === 'blue', used);
    const g2 = setupManualGame(FS, {
      players: 3,
      identities: ['jun', 'qian', 'te'],
      handlers: {
        1: (game, me, req) => {
          if (req.type === 'arrive') {
            assert.equal(req.canReject, false, '鎖定 must disable reject');
            assert.equal(req.uses.some((u) => u.cardId === zy.id), true, '轉移 must remain usable when 鎖定ed');
            return { type: 'use', cardId: zy.id, target: 2 };
          }
        },
        2: (game, me, req) => {
          if (req.type === 'arrive') {
            assert.equal(req.canReject, false, 'Target of 轉移 must be forced to accept');
            return { type: 'accept' };
          }
        }
      }
    });
    g2.players[0].hand = [sd, mi2];
    g2.players[1].hand = [zy];
    await g2.useCard(g2.players[0], sd, { type: 'use', cardId: sd.id, target: 1 });
    await g2.sendIntel(g2.players[0], { cardId: mi2.id, mode: 'mi', dir: 1, target: null });
    assert.equal(g2.players[2].intel[0].id, mi2.id, '轉移 must deliver card to seat 2 despite seat 1 being 鎖定ed');
  }

  // 5. 調包 (swaps returning non-文本 into face-up 文本; blocked on 文本) + 破譯 + 危險情報 + 離間 + 增援 + 機密文件
  {
    const { FS } = createEnv(305);
    const used = new Set();
    const miOrig = makeCard(FS, (c) => c.send === 'mi' && c.color === 'red', used);
    const db = makeCard(FS, (c) => c.name === 'diaobao' && !c.turn, used);
    const py = makeCard(FS, (c) => c.name === 'poyi', used);
    let swapped = false, peeked = false;
    const g = setupManualGame(FS, {
      players: 3,
      identities: ['jun', 'qian', 'te'],
      handlers: {
        1: (game, me, req) => {
          if (req.type === 'arrive' && !swapped) {
            if (!peeked && req.uses.some((u) => u.cardId === py.id)) {
              peeked = true;
              return { type: 'use', cardId: py.id };
            }
            assert.equal(game.transit.seen.has(1), true, '破譯 must let seat 1 inspect face-down transit intel');
            return { type: 'reject' };
          }
          if (req.type === 'arrive' && swapped) {
            assert.equal(game.transit.faceUp, true, '調包 must convert intel into face-up 文本');
            assert.equal(game.transit.card.id, db.id);
            return { type: 'accept' };
          }
        },
        2: (game, me, req) => {
          if (req.type === 'respond' && req.trig.kind === 'return' && req.options.some((o) => o.cardId === db.id)) {
            swapped = true;
            return { type: 'use', cardId: db.id };
          }
          if (req.type === 'arrive') return { type: 'reject' };
        }
      }
    });
    g.players[0].hand = [miOrig];
    g.players[1].hand = [py];
    g.players[2].hand = [db];
    await g.sendIntel(g.players[0], { cardId: miOrig.id, mode: 'mi', dir: 1, target: null });
    assert.equal(peeked && swapped, true);
    assert.equal(g.discard.some((c) => c.id === miOrig.id), true, '調包 must move original intel into discard');
    assert.equal(g.players[1].intel[0].id, db.id);

    // 危險情報 + 離間 retargeting (cannot retarget back to original user)
    const wx = makeCard(FS, (c) => c.name === 'weixian', used);
    const lj = makeCard(FS, (c) => c.name === 'lijian', used);
    const p2card = makeCard(FS, (c) => c.color === 'blue', used);
    let ljUsed = false;
    const g2 = setupManualGame(FS, {
      players: 3,
      identities: ['jun', 'qian', 'te'],
      handlers: {
        1: (game, me, req) => {
          if (req.type === 'respond' && !ljUsed) {
            const o = req.options.find((x) => x.cardId === lj.id);
            assert.ok(o && !o.targets.includes(0) && o.targets.includes(2), '離間 must forbid retargeting original user');
            ljUsed = true;
            return { type: 'use', cardId: lj.id, target: 2 };
          }
        },
        0: (game, me, req) => (req.type === 'pick' ? req.cards[0].id : undefined)
      }
    });
    g2.players[0].hand = [wx];
    g2.players[1].hand = [lj];
    g2.players[2].hand = [p2card];
    await g2.useCard(g2.players[0], wx, { type: 'use', cardId: wx.id, target: 1 });
    assert.equal(ljUsed, true);
    assert.equal(g2.players[2].hand.length, 0, 'Retargeted 危險情報 must discard from new target seat 2');

    // 增援 (1 + blackCount) & 機密文件 (unusable <=4 true, +2 at 5..7, +3 at >=8)
    const zyCard = makeCard(FS, (c) => c.name === 'zengyuan', used);
    const jmCard = makeCard(FS, (c) => c.name === 'jimi', used);
    g2.players[0].intel = [
      makeCard(FS, (c) => c.color === 'black', used),
      makeCard(FS, (c) => c.color === 'black', used)
    ];
    g2.players[0].hand = [zyCard, jmCard];
    assert.equal(g2.mainOptions(g2.players[0]).uses.some((u) => u.name === 'jimi'), false, '機密文件 unusable when totalTrue <= 4');
    await g2.useCard(g2.players[0], zyCard, { type: 'use', cardId: zyCard.id });
    assert.equal(g2.players[0].hand.length, 4, '增援 with 2 black intel must draw 1+2 = 3 cards (1 jm + 3 drawn = 4)');

    // Place 5 true intel on table -> 機密文件 draws 2
    g2.players[1].intel = [
      makeCard(FS, (c) => c.color === 'red', used),
      makeCard(FS, (c) => c.color === 'red', used),
      makeCard(FS, (c) => c.color === 'blue', used)
    ];
    g2.players[2].intel = [
      makeCard(FS, (c) => c.color === 'red', used),
      makeCard(FS, (c) => c.color === 'blue', used)
    ];
    assert.equal(g2.mainOptions(g2.players[0]).uses.some((u) => u.name === 'jimi'), true, '機密文件 usable when totalTrue > 4');
    const beforeJm = g2.players[0].hand.length;
    await g2.useCard(g2.players[0], jmCard, { type: 'use', cardId: jmCard.id });
    assert.equal(g2.players[0].hand.length, beforeJm - 1 + 2, '機密文件 with 5 true intel must draw 2');
  }
});

// ============================================================================
// 第六章（P4）：死亡、雙色情報計數與宣勝優先序（特工搶勝／致命香水／棄車保帥優先於死亡）
// ============================================================================
test('Rulebook P4: victory conditions, dual-card counting, agent win priority over camp win, and win-before-death (棄車保帥)', async () => {
  // 6A: Dual card counts as both red & blue for camps, but ONLY 1 true intel for agent 6-true victory!
  {
    const { FS } = createEnv(401);
    const used = new Set();
    const g = setupManualGame(FS, {
      players: 3,
      identities: ['jun', 'qian', 'te'],
      roles: ['dameinv', 'dameinv', 'fuping']
    });
    const dual = makeCard(FS, (c) => c.color === 'dual', used);
    g.players[2].intel = [
      dual,
      makeCard(FS, (c) => c.color === 'red', used),
      makeCard(FS, (c) => c.color === 'red', used),
      makeCard(FS, (c) => c.color === 'blue', used),
      makeCard(FS, (c) => c.color === 'blue', used)
    ];
    assert.equal(g.counts(g.players[2]).true, 5, 'Dual card must count as ONLY 1 true intel for agent (total 5, not 6)');
    assert.doesNotThrow(() => g.checkWin(), 'Agent with 4 single + 1 dual (5 true) must NOT win yet');

    g.players[2].intel.push(makeCard(FS, (c) => c.color === 'red', used));
    assert.throws(() => g.checkWin(), (e) => e.result && e.result.camp === 'te' && e.result.winners.includes(2), 'Agent with 6 true intel must win');
  }

  // 6B: Agent 七百 steals victory when 軍情 reaches 3 blue while 七百 holds 2 red
  {
    const { FS } = createEnv(402);
    const used = new Set();
    const g = setupManualGame(FS, {
      players: 3,
      identities: ['jun', 'qian', 'te'],
      roles: ['dameinv', 'dameinv', 'qibai']
    });
    g.players[2].intel = [
      makeCard(FS, (c) => c.color === 'red', used),
      makeCard(FS, (c) => c.color === 'red', used)
    ];
    g.players[0].intel = [
      makeCard(FS, (c) => c.color === 'blue', used),
      makeCard(FS, (c) => c.color === 'blue', used),
      makeCard(FS, (c) => c.color === 'dual', used)
    ];
    let res = null;
    try { g.checkWin(); } catch (e) { res = e.result; }
    assert.ok(res && res.camp === 'te', '特工七百 must intercept camp victory and win');
    assert.deepEqual(JSON.parse(JSON.stringify(res.winners)), [2], 'Intercepted camp must fail to win');
  }

  // 6C: Win priority over death via 老金【棄車保帥】
  {
    const { FS } = createEnv(403);
    const used = new Set();
    const blueMi = makeCard(FS, (c) => c.color === 'blue' && c.send === 'mi', used);
    const blk3 = makeCard(FS, (c) => c.color === 'black', used);
    const g = setupManualGame(FS, {
      players: 3,
      identities: ['jun', 'qian', 'te'],
      roles: ['laojin', 'dameinv', 'fuping'],
      hidden: [false, false, false], // 老金 exposed -> can use hide skill 棄車保帥
      handlers: {
        0: (game, me, req) => {
          if (req.sk === 'qiche' && req.step === 'use') return true;
          if (req.sk === 'qiche' && req.step === 'pick') return [blueMi.id];
        }
      }
    });
    g.players[0].intel = [
      makeCard(FS, (c) => c.color === 'blue', used),
      makeCard(FS, (c) => c.color === 'blue', used),
      makeCard(FS, (c) => c.color === 'black', used),
      makeCard(FS, (c) => c.color === 'black', used)
    ];
    g.discard = [blueMi];
    let res = null;
    try {
      await g.takeIntel(g.players[0], blk3, 1, { sender: 1 });
    } catch (e) {
      res = e.result;
    }
    assert.ok(res && res.camp === 'jun', '老金【棄車保帥】reaching 3rd blue on 3rd black must win BEFORE death triggers');
  }
});

// ============================================================================
// 第七章（P9～P17）：狀態角色切換與關鍵角色技能驗證
// ============================================================================
test('Rulebook P9-P17: status role gating and key role skills (七百/刀鋒/老鬼/黃雀/六姐/禮服/鋼鐵/貝雷帽)', async () => {
  // 7A: 老鬼【就計】+【城府】(immune to 試探/秘密下達; hidden identity on death; 秘密下達 in intel acts as 識破)
  {
    const { FS } = createEnv(501);
    const used = new Set();
    const mmRed = makeCard(FS, (c) => c.name === 'mimi' && c.color === 'red', used);
    const st = makeCard(FS, (c) => c.name === 'shitan', used);
    const zeng = makeCard(FS, (c) => c.name === 'zengyuan', used);
    let deathEvent = null;
    const g = setupManualGame(FS, {
      players: 3,
      identities: ['jun', 'qian', 'te'],
      roles: ['laogui', 'dameinv', 'fuping'],
      handlers: {
        0: (game, me, req) => {
          if (req.type === 'respond') {
            const o = req.options.find((x) => x.src === 'intel' && x.name === 'shipo');
            assert.ok(o, '老鬼【就計】must allow red 秘密下達 in intel to be used as 識破');
            return { type: 'use', cardId: o.cardId };
          }
        }
      }
    });
    g.on((t, d) => { if (t === 'death') deathEvent = d; });
    g.players[0].intel = [mmRed];
    g.players[1].hand = [st, zeng];
    // 城府 blocks 試探 targeting seat 0
    const stUse = g.mainOptions(g.players[1]).uses.find((u) => u.cardId === st.id);
    assert.ok(!stUse || !stUse.targets.includes(0), '老鬼【城府】must prevent 試探 targeting 老鬼');
    // 就計 negates seat 1's 增援 using red 秘密下達 in intel as 識破
    const beforeH = g.players[1].hand.length;
    await g.useCard(g.players[1], zeng, { type: 'use', cardId: zeng.id });
    assert.equal(g.players[1].hand.length, beforeH - 1, '老鬼【就計】識破 must negate 增援');
    // 城府 hides identity on death
    await g.die(g.players[0], 1, '情報');
    assert.equal(g.players[0].revealed, false, '老鬼【城府】must keep identity unrevealed on death');
    assert.equal(deathEvent.identity, null, 'Death event must not leak 老鬼 identity');
  }

  // 7B: 七百【機敏】(other turn 鎖定) +【聯動】(draw 2 give 1 when another receives your sent intel)
  {
    const { FS } = createEnv(502);
    const used = new Set();
    const sd = makeCard(FS, (c) => c.name === 'suoding', used);
    const mi = makeCard(FS, (c) => c.send === 'mi' && c.color === 'blue', used);
    let liandongFired = false;
    const g = setupManualGame(FS, {
      players: 3,
      identities: ['jun', 'qian', 'te'],
      roles: ['qibai', 'dameinv', 'fuping'],
      handlers: {
        0: (game, me, req) => {
          if (req.sk === 'liandong' && req.step === 'use') { liandongFired = true; return true; }
          if (req.sk === 'liandong' && req.step === 'give') return [me.hand[0].id];
        },
        1: (game, me, req) => (req.type === 'arrive' ? { type: 'accept' } : undefined)
      }
    });
    g.turn.seat = 1; // Other player's turn!
    const wx = makeCard(FS, (c) => c.name === 'weixian', used);
    g.players[0].hand = [sd, wx];
    g.players[1].hand = [makeCard(FS, (c) => c.color === 'red', used)];
    // 危險情報 usable on others' turn announce via 機敏; 鎖定 usable during transit (arrive) via 機敏
    const annOpts = g.responseOptions(g.players[0], { kind: 'announce', actor: 1 }, null);
    assert.equal(annOpts.some((o) => o.cardId === wx.id && o.alt === 'jimin'), true, '七百【機敏】must allow 危險情報 on others turn announce');
    g.transit = { card: mi, sender: 1, mode: 'mi', dir: 1, faceUp: false, seen: new Set([1]), known: {} };
    const arrOpts = g.responseOptions(g.players[0], { kind: 'arrive', actor: 2 }, null);
    assert.equal(arrOpts.some((o) => o.cardId === sd.id && o.alt === 'jimin'), true, '七百【機敏】must allow 鎖定 in others turn during transit');
    g.transit = null;

    // 聯動 on seat 0's own send accepted by seat 1
    g.turn.seat = 0;
    g.players[0].hand = [mi];
    g.players[1].hand = [];
    await g.sendIntel(g.players[0], { cardId: mi.id, mode: 'mi', dir: 1, target: null });
    assert.equal(liandongFired, true);
    assert.equal(g.players[0].hand.length, 1, '七百【聯動】draws 2 then gives 1 (net 1 card)');
    assert.equal(g.players[1].hand.length, 1, 'Receiver gets 1 card from 七百【聯動】');
  }

  // 7C: 刀鋒 status role switching (exposed -> 殺意 hides & draws 1; hidden -> 亮劍 exposes & forces intel)
  {
    const { FS } = createEnv(503);
    const used = new Set();
    const sd = makeCard(FS, (c) => c.name === 'suoding', used);
    const mi = makeCard(FS, (c) => c.send === 'mi' && c.color === 'black', used);
    const g = setupManualGame(FS, {
      players: 3,
      identities: ['jun', 'qian', 'te'],
      roles: ['dameinv', 'daofeng', 'fuping'],
      hidden: [false, false, false], // 刀鋒 starts exposed
      handlers: {
        1: (game, me, req) => {
          if (req.sk === 'shayi') return true;
          if (req.type === 'arrive' && req.uses.some((u) => u.skill === 'liangjian')) return { type: 'skill', sk: 'liangjian' };
          if (req.sk === 'liangjian' && req.step === 'confirm') return true;
          if (req.sk === 'liangjian' && req.step === 'target') return 2;
        },
        2: (game, me, req) => (req.type === 'arrive' ? { type: 'accept' } : undefined)
      }
    });
    assert.equal(FS.R.can(g, g.players[1], 'shayi'), true);
    assert.equal(FS.R.can(g, g.players[1], 'liangjian'), false, 'Exposed status role cannot use expose skill');

    g.players[0].hand = [sd, mi];
    await g.useCard(g.players[0], sd, { type: 'use', cardId: sd.id, target: 1 });
    assert.equal(g.players[1].hidden, true, '刀鋒【殺意】must hide role when targeted by 鎖定');
    assert.equal(g.players[1].hand.length, 1, '刀鋒【殺意】must draw 1 card');
    assert.equal(FS.R.can(g, g.players[1], 'liangjian'), true, 'Hidden 刀鋒 can now use expose skill 亮劍');

    await g.sendIntel(g.players[0], { cardId: mi.id, mode: 'mi', dir: 1, target: null });
    assert.equal(g.players[1].hidden, false, '刀鋒【亮劍】must expose role');
    assert.equal(g.players[2].intel[0].id, mi.id, '刀鋒【亮劍】must force intel onto seat 2');
  }

  // 7D: 黃雀【黃雀在後】killing completes agent mission + 六姐【搜取】takes burned card + 禮服【危機關係】draws 2
  {
    const { FS } = createEnv(504);
    const used = new Set();
    const redCard = makeCard(FS, (c) => c.color === 'red', used);
    const hqBlk = makeCard(FS, (c) => c.color === 'black', used);
    const g = setupManualGame(FS, {
      players: 3,
      identities: ['jun', 'qian', 'te'],
      roles: ['dameinv', 'lifu', 'huangque'],
      hidden: [false, false, true],
      handlers: {
        1: (game, me, req) => (req.sk === 'weiji' ? true : undefined),
        2: (game, me, req) => {
          if (req.sk === 'huangqueSk' && req.step === 'use') return true;
          if (req.sk === 'huangqueSk' && req.step === 'card') return [hqBlk.id];
          if (req.sk === 'huangqueSk' && req.step === 'target') return 0;
        }
      }
    });
    g.players[1].flags.nemesis = 0;
    g.players[0].intel = [
      makeCard(FS, (c) => c.color === 'black', used),
      makeCard(FS, (c) => c.color === 'black', used)
    ];
    g.players[2].hand = [hqBlk];
    g.turn.seat = 1; // Other's turn for 黃雀在後
    let res = null;
    try {
      await g.takeIntel(g.players[0], redCard, 1, { sender: 1 });
    } catch (e) {
      res = e.result;
    }
    assert.ok(res && res.camp === 'te' && res.winners.includes(2), '黃雀 killing via 黃雀在後 must complete agent mission');

    // 六姐【搜取】when another's black intel is burned
    const blkBurn = makeCard(FS, (c) => c.color === 'black' && !c.lock, used);
    const burnCard = makeCard(FS, (c) => c.name === 'shaohui', used);
    const g2 = setupManualGame(FS, {
      players: 3,
      identities: ['jun', 'qian', 'te'],
      roles: ['dameinv', 'liujie', 'fuping'],
      handlers: {
        1: (game, me, req) => (req.sk === 'souqu' ? true : undefined)
      }
    });
    g2.players[0].intel = [blkBurn];
    g2.players[0].hand = [burnCard];
    await g2.useCard(g2.players[0], burnCard, { type: 'use', cardId: burnCard.id, intel: { seat: 0, cardId: blkBurn.id } });
    assert.equal(g2.players[1].hand.some((c) => c.id === blkBurn.id), true, '六姐【搜取】must take another player burned intel into hand');
  }
});

// ============================================================================
// 第八章（P9～P17）：全部 25 位角色技能註冊完整性、50 技能與 25 項機密任務精確判定
// ============================================================================
test('Rulebook P9-P17: all 25 roles (50 skills) and all 25 agent missions + 致命香水/鋼鐵特工/貝雷帽/閃靈/福爾摩斯/黑玫瑰', async () => {
  const { FS } = createEnv(601);

  // 1. Structural completeness: all 25 roles have 2 skills defined in FS.SK and mission defined in FS.Missions
  assert.equal(FS.Roles.length, 25);
  for (const r of FS.Roles) {
    assert.equal(r.skills.length, 2, `Role ${r.name} must have 2 skills`);
    assert.ok(FS.Missions[r.id], `Role ${r.name} (${r.id}) must have a mission definition`);
    for (const sk of r.skills) {
      assert.ok(FS.SK[sk.id], `Skill ${sk.name} (${sk.id}) of ${r.name} must be implemented in FS.SK`);
    }
  }
  // 致命香水 excluded roles (職業殺手/禮服蒙面/黃雀/致命香水)
  for (const forbid of ['shashou', 'lifu', 'huangque', 'xiangshui']) {
    assert.ok(FS.MISSION_NOCOVER[forbid], `致命香水【絕密任務】must exclude ${forbid}`);
  }

  // 2. Verify representative state/death/kill missions directly via FS.R.missionDone
  const used = new Set();
  const g = setupManualGame(FS, { players: 5, identities: ['jun', 'qian', 'jun', 'qian', 'te'], roles: ['dameinv', 'laogui', 'xiaobai', 'xiangshui', 'fuping'] });
  const r1 = makeCard(FS, (c) => c.color === 'red', used);
  const r2 = makeCard(FS, (c) => c.color === 'red', used);
  const b1 = makeCard(FS, (c) => c.color === 'blue', used);
  const b2 = makeCard(FS, (c) => c.color === 'blue', used);
  const d1 = makeCard(FS, (c) => c.color === 'dual', used);

  // 大美女: 2 red + 1 blue (1 red + 1 dual + 1 blue counts!)
  g.players[0].identity = 'te';
  g.players[0].intel = [r1, b1, d1];
  assert.equal(FS.R.missionDone(g, g.players[0], { type: 'state' }), true, '大美女: 1 red + 1 blue + 1 dual satisfies 2 red & 1 blue');
  g.players[0].intel = [r1, r2];
  assert.equal(FS.R.missionDone(g, g.players[0], { type: 'state' }), false);

  // 浮萍: die with >= 3 true intel
  assert.equal(FS.R.missionDone(g, g.players[4], { type: 'death', d: { seat: 4, trueIntel: 3 } }), true);
  assert.equal(FS.R.missionDone(g, g.players[4], { type: 'death', d: { seat: 4, trueIntel: 2 } }), false);

  // 老鬼: die with >= 5 hand cards
  g.players[1].identity = 'te';
  assert.equal(FS.R.missionDone(g, g.players[1], { type: 'death', d: { seat: 1, hand: 5 } }), true);
  assert.equal(FS.R.missionDone(g, g.players[1], { type: 'death', d: { seat: 1, hand: 4 } }), false);

  // 小白: 1st death with < 6 intel
  g.players[2].identity = 'te';
  assert.equal(FS.R.missionDone(g, g.players[2], { type: 'death', d: { seat: 2, order: 1, intel: 5 } }), true);
  assert.equal(FS.R.missionDone(g, g.players[2], { type: 'death', d: { seat: 2, order: 2, intel: 2 } }), false);

  // 致命香水 (non-agent 潛伏) completing covered 絕密任務 (大美女: 2紅1藍) wins SOLO!
  g.players[3].identity = 'qian';
  g.players[3].flags.covered = 'dameinv';
  g.players[3].intel = [r1, r2, b1]; // 2 red + 1 blue (not yet 3 red for 潛伏 camp!)
  let soloRes = null;
  try { g.checkWin({ type: 'state' }); } catch (e) { soloRes = e.result; }
  assert.ok(soloRes && soloRes.camp === null && soloRes.winners.length === 1 && soloRes.winners[0] === 3, 'Non-agent 致命香水 completing covered 絕密任務 must win solo');

  // 3. 鋼鐵特工【核燃機體】(negated card returns to hand!) +【核能芯片】(gives 1 hand card as intel on death!)
  {
    const used2 = new Set();
    const wx = makeCard(FS, (c) => c.name === 'weixian', used2);
    const sp = makeCard(FS, (c) => c.name === 'shipo', used2);
    const blueGift = makeCard(FS, (c) => c.color === 'blue', used2);
    let spPlayed = false;
    const g2 = setupManualGame(FS, {
      players: 3,
      identities: ['jun', 'qian', 'te'],
      roles: ['gangtie', 'dameinv', 'fuping'],
      handlers: {
        0: (game, me, req) => {
          if (req.sk === 'henengxinpian' && req.step === 'use') return true;
          if (req.sk === 'henengxinpian' && req.step === 'card') return [blueGift.id];
          if (req.sk === 'henengxinpian' && req.step === 'target') return 2;
        },
        1: (game, me, req) => {
          if (req.type === 'respond' && !spPlayed && req.options.some((o) => o.cardId === sp.id)) {
            spPlayed = true;
            return { type: 'use', cardId: sp.id };
          }
        }
      }
    });
    g2.players[0].hand = [wx];
    g2.players[1].hand = [sp];
    await g2.useCard(g2.players[0], wx, { type: 'use', cardId: wx.id, target: 1 });
    assert.equal(spPlayed, true);
    assert.equal(g2.players[0].hand.some((c) => c.id === wx.id), false, '核燃機體 recovers cards negated BY 鋼鐵特工, not cards negated against him');

    // Now seat 0 (鋼鐵特工) negates seat 1's 增援 -> seat 0 gains that 增援 card into hand!
    const zeng = makeCard(FS, (c) => c.name === 'zengyuan', used2);
    const sp0 = makeCard(FS, (c) => c.name === 'shipo', used2);
    g2.players[0].hand = [sp0, blueGift];
    g2.players[1].hand = [zeng];
    g2.players[0].ctrl = {
      ask(game, me, req) {
        if (req.type === 'respond' && req.options.some((o) => o.cardId === sp0.id)) return { type: 'use', cardId: sp0.id };
        if (req.sk === 'henengxinpian' && req.step === 'use') return true;
        if (req.sk === 'henengxinpian' && req.step === 'card') return [blueGift.id];
        if (req.sk === 'henengxinpian' && req.step === 'target') return 2;
        return { type: 'pass' };
      }
    };
    await g2.useCard(g2.players[1], zeng, { type: 'use', cardId: zeng.id });
    assert.equal(g2.players[0].hand.some((c) => c.id === zeng.id), true, '鋼鐵特工【核燃機體】must add card negated by him into his hand');

    // 核能芯片 on death delivers blueGift to seat 2
    await g2.die(g2.players[0], 1, '情報');
    assert.equal(g2.players[2].intel.some((c) => c.id === blueGift.id), true, '鋼鐵特工【核能芯片】must deliver 1 hand card as intel on death');
  }

  // 4. 貝雷帽【險境還生】burns own black + optional other's intel, reveals identity, hides role
  {
    const used3 = new Set();
    const myBlk = makeCard(FS, (c) => c.color === 'black' && !c.lock, used3);
    const foeBlue = makeCard(FS, (c) => c.color === 'blue' && !c.lock, used3);
    const g3 = setupManualGame(FS, {
      players: 3,
      identities: ['jun', 'qian', 'te'],
      roles: ['beileimao', 'dameinv', 'fuping'],
      hidden: [false, false, false], // exposed -> can use hide skill 險境還生
      handlers: {
        0: (game, me, req) => {
          if (req.sk === 'xianjing' && req.step === 'confirm') return true;
          if (req.sk === 'xianjing' && req.step === 'own') return { seat: 0, cardId: myBlk.id };
          if (req.sk === 'xianjing' && req.step === 'other') return { seat: 1, cardId: foeBlue.id };
        }
      }
    });
    g3.players[0].intel = [myBlk];
    g3.players[1].intel = [foeBlue];
    await FS.R.useMain(g3, g3.players[0], { type: 'skill', sk: 'xianjing' });
    assert.equal(g3.players[0].hidden, true, '貝雷帽【險境還生】must hide role');
    assert.equal(g3.players[0].revealed, true, '貝雷帽【險境還生】must reveal identity');
    assert.equal(g3.players[0].intel.length, 0, '貝雷帽【險境還生】must burn own black intel');
    assert.equal(g3.players[1].intel.length, 0, '貝雷帽【險境還生】must burn target other intel');
  }
});

// ============================================================================
// 第九章（r16 實戰回歸與全自體時機掃描）：
// 譯電員【速譯】直達／密電自體到場與退回、蝮蛇【無限潛能】與貝雷帽【險境還生】自體到場與反暗殺、
// 【燒毀】瀕死退回自救與合謀易主追蹤、七百【機敏】宣告期鎖定、福爾摩斯三陣營真相 AI、錄影紀錄格式
// ============================================================================
test('Rulebook P10/P11/P15/P6 r16 fixes: self-arrive skills (速譯 on 直達, 無限潛能, 險境還生), near-death bounce 燒毀, 合謀 burn tracking, 機敏 announce, 福爾摩斯 3-camp AI, and Recorder', async () => {
  // 9A: 譯電員【速譯】when receiving a face-down 直達 during another player's turn (exact T24 user repro!)
  {
    const { FS } = createEnv(701);
    const used = new Set();
    const redZhi = makeCard(FS, (c) => c.send === 'zhi' && c.color === 'red', used);
    let arriveCount = 0;
    let sawSuyiOnArrive = false;
    let sawCardKnownAfterSuyi = false;
    const g = setupManualGame(FS, {
      players: 3,
      identities: ['qian', 'jun', 'te'],
      roles: ['yidianyuan', 'daofeng', 'huangque'],
      hidden: [true, true, true],
      handlers: {
        0: (game, me, req) => {
          if (req.type === 'arrive') {
            arriveCount++;
            if (arriveCount === 1) {
              sawSuyiOnArrive = req.uses.some((u) => u.skill === 'suyi');
              return { type: 'skill', sk: 'suyi' };
            }
            sawCardKnownAfterSuyi = game.transit.seen.has(0) && game.transit.faceUp;
            return { type: 'accept' };
          }
          if (req.sk === 'suyi' && req.step === 'flip') return true;
        }
      }
    });
    g.turn.seat = 1; // 夜鶯's turn (他人回合中!)
    g.players[1].hand = [redZhi];
    const handBefore = g.players[0].hand.length;
    await g.sendIntel(g.players[1], { cardId: redZhi.id, mode: 'zhi', dir: 1, target: 0 });
    assert.equal(sawSuyiOnArrive, true, 'Hidden 譯電員 MUST get 【速譯】 option when face-down 直達 arrives at her');
    assert.equal(arriveCount, 2, 'After 【速譯】 resolves, arrive loop must re-prompt 譯電員 to accept/reject');
    assert.equal(sawCardKnownAfterSuyi, true, '譯電員 must know the card and see it face-up after flipping via 【速譯】');
    assert.equal(g.players[0].hidden, false, '【速譯】 must expose 譯電員');
    assert.equal(g.players[0].hand.length, handBefore + 1, 'Flipping via 【速譯】 must draw 1 card');
    assert.equal(g.players[0].stats.skills, 1, '【速譯】 on arrive must increment stats.skills');
    assert.equal(g.players[0].intel[0].id, redZhi.id, '譯電員 then accepts the known red 直達');

    // Verify 【速譯】 also triggers on return (bounced intel) when still hidden
    const miCard = makeCard(FS, (c) => c.send === 'mi' && c.color === 'blue', used);
    g.players[0].hidden = true;
    let sawSuyiOnReturn = false;
    g.players[0].ctrl = {
      ask(game, me, req) {
        if (req.type === 'arrive') return { type: 'reject' };
        if (req.type === 'respond' && req.trig.kind === 'return') {
          sawSuyiOnReturn = req.options.some((o) => o.skill === 'suyi');
        }
        return { type: 'pass' };
      }
    };
    g.players[2].ctrl = { ask(game, me, req) { return req.type === 'arrive' ? { type: 'reject' } : { type: 'pass' }; } };
    g.players[1].ctrl = { ask(game, me, req) { return req.type === 'arrive' ? { type: 'accept' } : { type: 'pass' }; } };
    g.players[1].hand = [miCard];
    g.turn.sent = false;
    await g.sendIntel(g.players[1], { cardId: miCard.id, mode: 'mi', dir: 1, target: null });
    assert.equal(sawSuyiOnReturn, true, 'Hidden 譯電員 must also be offered 【速譯】 on return timing');
  }

  // 9B: 蝮蛇【無限潛能】 on self-arrive + 貝雷帽【險境還生】 on forced self-arrive & LIFO counter to 【暗殺】
  {
    const { FS } = createEnv(702);
    const used = new Set();
    const zhiBlk = makeCard(FS, (c) => c.send === 'zhi' && c.color === 'black', used);
    let wuxianFired = false;
    const g = setupManualGame(FS, {
      players: 3,
      identities: ['jun', 'qian', 'te'],
      roles: ['fushe', 'dameinv', 'fuping'],
      hidden: [false, false, false], // exposed -> can use hide skill 無限潛能
      handlers: {
        0: (game, me, req) => {
          if (req.type === 'arrive' && !wuxianFired && req.uses.some((u) => u.skill === 'wuxian')) {
            wuxianFired = true;
            return { type: 'skill', sk: 'wuxian' };
          }
          if (req.type === 'arrive') return { type: 'reject' };
        },
        1: (game, me, req) => (req.type === 'arrive' ? { type: 'accept' } : undefined)
      }
    });
    g.turn.seat = 1;
    g.players[0].hand = [];
    g.players[1].hand = [zhiBlk];
    await g.sendIntel(g.players[1], { cardId: zhiBlk.id, mode: 'zhi', dir: 1, target: 0 });
    assert.equal(wuxianFired, true, '蝮蛇 with 0 hand cards must get 【無限潛能】 on self-arrive');
    assert.equal(g.players[0].hidden, true, '【無限潛能】 must hide 蝮蛇');
    assert.equal(g.players[0].hand.length, 2, '【無限潛能】 on self-arrive must draw 2 cards');

    // 貝雷帽 at 2 black cards on forced self-arrive uses 險境還生 and survives 3rd black!
    const myBlk1 = makeCard(FS, (c) => c.color === 'black' && !c.lock, used);
    const myBlk2 = makeCard(FS, (c) => c.color === 'black' && !c.lock, used);
    const incomingBlk = makeCard(FS, (c) => c.send === 'zhi' && c.color === 'black', used);
    let xjUsed = false;
    const g2 = setupManualGame(FS, {
      players: 3,
      identities: ['jun', 'qian', 'te'],
      roles: ['beileimao', 'shashou', 'fuping'],
      hidden: [false, false, false],
      handlers: {
        0: (game, me, req) => {
          if (req.type === 'arrive' && !xjUsed && req.uses.some((u) => u.skill === 'xianjing')) {
            xjUsed = true;
            return { type: 'skill', sk: 'xianjing' };
          }
          if (req.sk === 'xianjing' && req.step === 'confirm') return true;
          if (req.sk === 'xianjing' && req.step === 'own') return { seat: 0, cardId: myBlk1.id };
          if (req.sk === 'xianjing' && req.step === 'other') return null;
          if (req.type === 'arrive') return { type: 'accept' };
        }
      }
    });
    g2.turn.seat = 1;
    g2.turn.locked.add(0);
    g2.players[0].intel = [myBlk1, myBlk2];
    g2.players[1].hand = [incomingBlk];
    await g2.sendIntel(g2.players[1], { cardId: incomingBlk.id, mode: 'zhi', dir: 1, target: 0 });
    assert.equal(xjUsed, true, '貝雷帽 must get 【險境還生】 on forced self-arrive');
    assert.equal(g2.players[0].alive, true, 'Burning 1 black via 【險境還生】 before forced receive must save 貝雷帽');
    assert.equal(g2.counts(g2.players[0]).black, 2);

    // UI.respFilter must expose 險境還生 on 暗殺, general card use, face-up/near-death arrive, and piggyback 燒毀
    assert.ok(FS.SK.xianjing.resp.when.includes('use'), 'xianjing.resp.when must include use');
    assert.ok(FS.SK.xianjing.resp.when.includes('arrive'), 'xianjing.resp.when must include arrive');
    // After revealing via xianjing above, p.revealed === true -> cannot activate again
    assert.equal(FS.SK.xianjing.main.can(g2, g2.players[0]), false, '【險境還生】 must be blocked once identity is revealed');
    assert.equal(FS.SK.xianjing.resp.can(g2, g2.players[0]), false, '【險境還生】 resp must be blocked once identity is revealed');
    // With unrevealed identity but ONLY encrypted black intel -> cannot activate
    const lockedBlk = makeCard(FS, (c) => c.color === 'black' && c.lock, used);
    g2.players[0].revealed = false;
    g2.players[0].intel = [lockedBlk];
    assert.equal(FS.SK.xianjing.main.can(g2, g2.players[0]), false, '【險境還生】 must be blocked when only encrypted black intel exists');
    // With unencrypted black intel -> can activate
    g2.players[0].intel = [myBlk1];
    assert.equal(FS.SK.xianjing.main.can(g2, g2.players[0]), true, '【險境還生】 must be available with unencrypted black intel and unrevealed identity');

    FS.UI.game = g2;
    FS.UI.me = 0;
    const xjOpt = { skill: 'xianjing', name: '險境還生', when: FS.SK.xianjing.resp.when };
    const shOpt = { name: 'shaohui', cardId: 99, need: 'intel', intels: [{ seat: 0, card: myBlk1 }] };
    const filteredAnsha = FS.UI.respFilter({
      type: 'respond',
      trig: { kind: 'use', actor: 0, chain: [{ skill: 'ansha', user: 1, data: { target: 0 } }] },
      options: [xjOpt]
    });
    assert.equal(filteredAnsha.length, 1, 'UI.respFilter must expose 【險境還生】 when countering 【暗殺】 targeting me');
    const filteredUse = FS.UI.respFilter({
      type: 'respond',
      trig: { kind: 'use', actor: 1, chain: [] },
      top: { user: 1, name: 'shitan', target: 2 },
      key: false,
      options: [xjOpt, shOpt]
    });
    assert.equal(filteredUse.length, 2, 'UI.respFilter must expose 【險境還生】 on non-key card use and keep 【燒毀】 piggyback');
    // On face-down arrive with only 1 black intel and no other options, do not nag on passing seat
    g2.transit = { faceUp: false };
    assert.equal(FS.UI.respFilter({ type: 'respond', trig: { kind: 'arrive', actor: 2 }, key: false, options: [xjOpt] }).length, 0,
      'UI.respFilter should skip 【險境還生】 on face-down arrive when not near death');
    // On face-up arrive (文本), expose 【險境還生】
    g2.transit = { faceUp: true };
    assert.equal(FS.UI.respFilter({ type: 'respond', trig: { kind: 'arrive', actor: 2 }, key: false, options: [xjOpt] }).length, 1,
      'UI.respFilter must expose 【險境還生】 on face-up arrive');
    // On face-down arrive when near death (2 black), expose 【險境還生】
    g2.transit = { faceUp: false };
    g2.players[0].intel = [myBlk1, myBlk2];
    assert.equal(FS.UI.respFilter({ type: 'respond', trig: { kind: 'arrive', actor: 2 }, key: false, options: [xjOpt] }).length, 1,
      'UI.respFilter must expose 【險境還生】 on arrive when near death');
  }

  // 9C: Near-death 【燒毀】 on bounced self-arrive + P6 【燒毀】② card tracking across 【合謀】 swap
  {
    const { FS } = createEnv(703);
    const used = new Set();
    const blk1 = makeCard(FS, (c) => c.color === 'black' && !c.lock, used);
    const blk2 = makeCard(FS, (c) => c.color === 'black' && !c.lock, used);
    const zhiBlk = makeCard(FS, (c) => c.send === 'zhi' && c.color === 'black', used);
    const burnCard = makeCard(FS, (c) => c.name === 'shaohui', used);
    let burnedOnBounce = false;
    const g = setupManualGame(FS, {
      players: 3,
      identities: ['jun', 'qian', 'te'],
      handlers: {
        0: (game, me, req) => {
          if (req.type === 'arrive' && !burnedOnBounce) {
            const sh = req.uses.find((u) => u.name === 'shaohui');
            if (sh) {
              burnedOnBounce = true;
              return { type: 'use', cardId: sh.cardId, intel: { seat: 0, cardId: blk1.id } };
            }
          }
          if (req.type === 'arrive') return { type: 'accept' };
        },
        1: (game, me, req) => (req.type === 'arrive' ? { type: 'reject' } : undefined)
      }
    });
    g.players[0].intel = [blk1, blk2];
    g.players[0].hand = [zhiBlk, burnCard];
    await g.sendIntel(g.players[0], { cardId: zhiBlk.id, mode: 'zhi', dir: 1, target: 1 });
    assert.equal(burnedOnBounce, true, 'Player at 2 black cards must be able to use 【燒毀】 when black 直達 bounces back');
    assert.equal(g.players[0].alive, true, 'Player must survive bounced black intel after burning 1 own black card');
    assert.equal(g.counts(g.players[0]).black, 2);

    // P6 【燒毀】②: track target black card even after it moves to another player's intel
    const trackBlk = makeCard(FS, (c) => c.color === 'black' && !c.lock, used);
    const g2 = setupManualGame(FS, { players: 3, identities: ['jun', 'qian', 'te'] });
    g2.players[2].intel = [trackBlk]; // card moved from seat 1 to seat 2 before burn() resolved!
    await g2.burn({ user: 0, intel: { seat: 1, cardId: trackBlk.id } });
    assert.equal(g2.players[2].intel.length, 0, 'P6 【燒毀】② must still burn target black card even after it swapped to another player');
  }

  // 9D: P11 七百【機敏】 allows 【鎖定】 during announce (before intel is sent)
  {
    const { FS } = createEnv(704);
    const used = new Set();
    const sd = makeCard(FS, (c) => c.name === 'suoding', used);
    const redMi = makeCard(FS, (c) => c.send === 'mi' && c.color === 'red', used);
    let lockedOnAnnounce = false;
    let seat2CanReject = true;
    const g = setupManualGame(FS, {
      players: 3,
      identities: ['jun', 'qian', 'te'],
      roles: ['dameinv', 'qibai', 'fuping'],
      handlers: {
        1: (game, me, req) => {
          if (req.type === 'respond' && req.trig.kind === 'announce' && !lockedOnAnnounce) {
            const jm = req.options.find((o) => o.alt === 'jimin' && o.name === 'suoding');
            if (jm) {
              lockedOnAnnounce = true;
              return { type: 'use', cardId: jm.cardId, alt: 'jimin', target: 2 };
            }
          }
          if (req.type === 'arrive') return { type: 'reject' };
        },
        2: (game, me, req) => {
          if (req.type === 'arrive') {
            seat2CanReject = req.canReject;
            return { type: 'accept' };
          }
        }
      }
    });
    g.players[0].hand = [redMi];
    g.players[1].hand = [sd];
    await g.sendIntel(g.players[0], { cardId: redMi.id, mode: 'mi', dir: 1, target: null });
    assert.equal(lockedOnAnnounce, true, '七百【機敏】 must allow 【鎖定】 during announce before intel is sent');
    assert.equal(seat2CanReject, false, 'Target locked by 七百 on announce must be unable to reject the intel');
  }

  // 9E: 福爾摩斯 AI R.aiZhenxiang in 3-camp agent games
  {
    const { FS } = createEnv(705);
    const used = new Set();
    const dualCard = makeCard(FS, (c) => c.color === 'dual', used);
    const g = setupManualGame(FS, {
      players: 5,
      identities: ['qian', 'jun', 'jun', 'qian', 'te'],
      roles: ['yidianyuan', 'daofeng', 'emeifeng', 'fuermosi', 'huangque']
    });
    FS.AI.attach(g);
    const holmes = g.players[3];
    const agent = g.players[4];
    holmes.hand = [
      makeCard(FS, (c) => c.color === 'black', used),
      makeCard(FS, (c) => c.color === 'black', used),
      makeCard(FS, (c) => c.color === 'black', used),
      makeCard(FS, (c) => c.color === 'black', used)
    ];
    holmes.intel = [makeCard(FS, (c) => c.color === 'red', used), makeCard(FS, (c) => c.color === 'red', used)];
    agent.intel = [dualCard];
    // Case 1: Holmes KNOWS agent is 'te' -> MUST declare 'te' (never 'jun'!)
    g.aiMem[3].sure[4] = false;
    (g.aiMem[3].ident = g.aiMem[3].ident || {})[4] = 'te';
    const planKnown = FS.R.aiZhenxiang(g, holmes);
    assert.ok(planKnown && planKnown.seat === 4 && planKnown.camp === 'te', '福爾摩斯 AI knowing target is 特工 must declare te, not jun');

    // Case 2: Holmes does NOT know whether non-ally seat 4 is jun or te -> must NOT blind-guess
    delete g.aiMem[3].ident[4];
    g.aiMem[3].sure[4] = false;
    g.aiMem[3].L[4] = -5; // pAlly ~ 0, but te vs jun uncertain (pTe ~ 0.33, pEn ~ 0.67 < 0.93)
    const planUncertain = FS.R.aiZhenxiang(g, holmes);
    assert.equal(planUncertain, null, '福爾摩斯 AI must not blind-guess camp in 3-camp game when te vs enemy is uncertain');

    // Case 3: Agent Holmes without known identity must NOT blind-guess 'jun'
    holmes.identity = 'te';
    holmes.agentCol = 'red';
    const planAgentUnknown = FS.R.aiZhenxiang(g, holmes);
    assert.equal(planAgentUnknown, null, 'Agent 福爾摩斯 without R.known identity must not blind-guess');
  }

  // 9F: Recorder formatting for main-phase send, skill declaration details, and mimi code
  {
    const { FS } = createEnv(706);
    const used = new Set();
    const redCard = makeCard(FS, (c) => c.send === 'mi' && c.color === 'red', used);
    const mimiCard = makeCard(FS, (c) => c.name === 'mimi', used);
    const g = setupManualGame(FS, {
      players: 3,
      identities: ['qian', 'jun', 'te'],
      roles: ['yidianyuan', 'fuermosi', 'huangque']
    });
    g.players[0].human = true;
    g.players[0].hand = [redCard, mimiCard];
    const h1 = FS.Recorder.attach(g, 0, { save: false });
    await g.emit('skill', { seat: 1, sk: 'zhenxiang', entry: { user: 1, skill: 'zhenxiang', data: { text: '，宣言 赤狐 是特工' } } });
    await g.emit('use', { entry: { user: 0, card: mimiCard, name: 'mimi', target: 1, arg: 0 }, response: true });
    const rec1 = h1.getRecord();
    const skEv = rec1.steps.find((e) => e.type === 'skill');
    assert.ok(skEv && skEv.pub.includes('宣言 赤狐 是特工'), 'Recorder skill event must preserve target/declaration detail text');
    const mimiEv = rec1.steps.find((e) => e.type === 'use');
    assert.ok(mimiEv && mimiEv.pub.includes('喊暗號「' + FS.CODES[0] + '」'), 'Recorder use event must display mimi code from e.arg');

    // Verify main-phase { type: 'send' } matches AI { type: 'send', cardId, ... } with no '未知牌'
    FS.AI.attach(g);
    g.players[0].ctrl = {
      ask(game, me, req) {
        if (req.type === 'main') return { type: 'send' };
        return { type: 'pass' };
      }
    };
    const h2 = FS.Recorder.attach(g, 0, { save: false });
    await g.ask(g.players[0], { type: 'main', options: g.mainOptions(g.players[0]) });
    const mainDec = h2.getRecord().decisions.find((d) => d.reqType === 'main');
    assert.ok(mainDec, 'Recorder must capture main decision');
    assert.equal(mainDec.humanText, '進入情報傳遞（不再出功能牌）', 'Main-phase send button must not print 未知牌');
    assert.equal(mainDec.agreed, true, 'Main-phase send button must agree with expert AI proceeding straight to send');
  }
});

// ============================================================================
// 第十章（r17 5-Subagent 全量 QA 44 項修復回歸測試）
// ============================================================================
test('Rulebook P1-P18 r17 full QA regression suite: engine, 25 roles, and AI fixes', async () => {
  // P0-1: Dead player killed during accept must NOT receive card or leak it out of discard
  {
    const { FS } = createEnv(1001);
    const used = new Set();
    const blk1 = makeCard(FS, (c) => c.color === 'black' && !c.lock, used);
    const blk2 = makeCard(FS, (c) => c.color === 'black' && !c.lock, used);
    const kBlk = makeCard(FS, (c) => c.color === 'black' && !c.lock, used);
    const kTrue = makeCard(FS, (c) => c.color === 'red' && !c.lock, used);
    const zhiRed = makeCard(FS, (c) => c.send === 'zhi' && c.color === 'red', used);
    let ghostRecv = false;
    const g = setupManualGame(FS, {
      players: 4,
      identities: ['jun', 'qian', 'te', 'qian'],
      roles: ['dameinv', 'fuping', 'shashou', 'qibai'],
      handlers: {
        1: (gm, me, req) => { if (req.type === 'arrive') return { type: 'reject' }; },
        2: (gm, me, req) => {
          if (req.type === 'respond' && req.trig.kind === 'accept' && req.trig.actor === 0) {
            if (req.options.some((o) => o.skill === 'ansha')) return { type: 'skill', sk: 'ansha' };
          }
          if (req.sk === 'ansha' && req.step === 'cost') return 'burn';
          if (req.sk === 'ansha' && req.step === 'burn') return { seat: 2, cardId: kTrue.id };
          if (req.sk === 'ansha' && req.step === 'card') return [kBlk.id];
        }
      }
    });
    g.on((t, d) => { if (t === 'receive' && d.seat === 0 && !g.players[0].alive) ghostRecv = true; });
    g.players[0].intel = [blk1, blk2];
    g.players[0].hand = [zhiRed];
    g.players[2].intel = [kTrue];
    g.players[2].hand = [kBlk];
    await g.sendIntel(g.players[0], { cardId: zhiRed.id, mode: 'zhi', dir: 1, target: 1 });
    assert.equal(g.players[0].alive, false, 'Seat 0 must die to 暗殺');
    assert.equal(ghostRecv, false, 'Dead player must NEVER emit receive');
    assert.equal(g.players[0].intel.length, 0, 'Dead player intel must stay empty');
    assert.equal(g.discard.some((c) => c.id === zhiRed.id), true, 'Bounced card must go to discard when sender died');
  }

  // P0-2: 老金【棄車保帥】 on non-winning 3rd black preserves real killer/cause (黃雀任務 wins!) & received hooks
  {
    const { FS } = createEnv(1002);
    const used = new Set();
    const blk1 = makeCard(FS, (c) => c.color === 'black' && !c.lock, used);
    const blk2 = makeCard(FS, (c) => c.color === 'black' && !c.lock, used);
    const blk3 = makeCard(FS, (c) => c.color === 'black' && !c.lock, used);
    const redMi = makeCard(FS, (c) => c.send === 'mi' && c.color === 'red', used);
    const blueMi = makeCard(FS, (c) => c.send === 'mi' && c.color === 'blue', used);
    const g = setupManualGame(FS, {
      players: 4,
      identities: ['jun', 'qian', 'te', 'jun'],
      roles: ['laojin', 'dameinv', 'huangque', 'fuping'],
      handlers: {
        0: (gm, me, req) => {
          if (req.sk === 'qiche' && req.step === 'use') return true;
          if (req.sk === 'qiche' && req.step === 'pick') return [redMi.id];
        },
        2: (gm, me, req) => {
          if (req.sk === 'huangqueSk' && req.step === 'use') return true;
          if (req.sk === 'huangqueSk' && req.step === 'card') return [blk3.id];
          if (req.sk === 'huangqueSk' && req.step === 'target') return 0;
        }
      }
    });
    g.players[0].hidden = false;
    g.players[0].intel = [blk1, blk2];
    g.players[2].hidden = true;
    g.players[2].hand = [blk3];
    g.discard = [redMi];
    g.turn = { seat: 1, sent: true, locked: new Set(), phase: 'transit' };
    let res = null;
    try {
      await g.giveIntel(g.players[1], blueMi, 1, '傳遞');
    } catch (e) {
      if (e instanceof FS.GameOver) res = e.result;
      else throw e;
    }
    assert.ok(res && res.winners.includes(2), '黃雀 must win mission when 老金 dies after non-winning 棄車保帥');
    assert.equal(g.deaths[0].killer, 2, 'Real killer must remain 黃雀 (seat 2)');
    assert.equal(g.deaths[0].cause, '黃雀在後', 'Real cause must remain 黃雀在後');
  }

  // P0-3 & P1-12: 轉移 to sender must NOT trigger return/調包; 調包 clears direct=false; 轉移->調虎 resets killer
  {
    const { FS } = createEnv(1003);
    const used = new Set();
    const zy = makeCard(FS, (c) => c.name === 'zhuanyi', used);
    const db = makeCard(FS, (c) => c.name === 'diaobao', used);
    const dh = makeCard(FS, (c) => c.name === 'diaohu', used);
    const blkMi = makeCard(FS, (c) => c.send === 'mi' && c.color === 'black' && !c.lock, used);
    let returnSeen = false;
    const g = setupManualGame(FS, {
      players: 4,
      identities: ['jun', 'qian', 'jun', 'qian'],
      handlers: {
        1: (gm, me, req) => {
          if (req.type === 'arrive' && req.uses.some((u) => u.name === 'zhuanyi')) {
            return { type: 'use', cardId: zy.id, target: 0 };
          }
          if (req.type === 'arrive') return { type: 'reject' };
        },
        2: (gm, me, req) => {
          if (req.type === 'respond' && req.trig.kind === 'return') returnSeen = true;
          if (req.type === 'arrive') return { type: 'reject' };
        },
        0: (gm, me, req) => {
          if (req.type === 'arrive') return { type: 'accept' };
        }
      }
    });
    g.players[0].hand = [blkMi];
    g.players[1].hand = [zy];
    g.players[2].hand = [db];
    await g.sendIntel(g.players[0], { cardId: blkMi.id, mode: 'mi', dir: 1, target: null });
    assert.equal(returnSeen, false, '轉移 targeting original sender must NOT trigger return/調包');

    // 轉移 -> 調虎離山 -> bounce-back to sender kills sender with killer=null (NOT transferBy!)
    const used2 = new Set();
    const zy2 = makeCard(FS, (c) => c.name === 'zhuanyi', used2);
    const dh2 = makeCard(FS, (c) => c.name === 'diaohu', used2);
    const b1 = makeCard(FS, (c) => c.color === 'black' && !c.lock, used2);
    const b2 = makeCard(FS, (c) => c.color === 'black' && !c.lock, used2);
    const b3 = makeCard(FS, (c) => c.send === 'zhi' && c.color === 'black' && !c.lock, used2);
    let dhFired = false;
    const g2 = setupManualGame(FS, {
      players: 4,
      identities: ['jun', 'qian', 'jun', 'qian'],
      handlers: {
        1: (gm, me, req) => {
          if (req.type === 'arrive' && req.uses.some((u) => u.name === 'zhuanyi')) {
            return { type: 'use', cardId: zy2.id, target: 2 };
          }
        },
        3: (gm, me, req) => {
          if (req.type === 'respond' && req.trig.kind === 'accept' && req.trig.actor === 2 && !dhFired) {
            dhFired = true;
            return { type: 'use', cardId: dh2.id };
          }
        }
      }
    });
    g2.players[0].intel = [b1, b2];
    g2.players[0].hand = [b3];
    g2.players[1].hand = [zy2];
    g2.players[3].hand = [dh2];
    await g2.sendIntel(g2.players[0], { cardId: b3.id, mode: 'zhi', dir: 1, target: 1 });
    assert.equal(dhFired, true);
    assert.equal(g2.players[0].alive, false);
    assert.equal(g2.deaths[0].killer, null, 'Bounce-back after 轉移->調虎 must NOT credit transferBy as killer');
  }

  // P0-4 & P0-5: arrive dynamic effForced after 機敏鎖定 + pendingRedirect allows 調虎離山 over 截獲
  {
    const { FS } = createEnv(1004);
    const used = new Set();
    const sd = makeCard(FS, (c) => c.name === 'suoding', used);
    const redMi = makeCard(FS, (c) => c.send === 'mi' && c.color === 'red', used);
    let seat1CanReject = true;
    const g = setupManualGame(FS, {
      players: 3,
      identities: ['jun', 'qian', 'te'],
      roles: ['dameinv', 'fuping', 'qibai'],
      handlers: {
        2: (gm, me, req) => {
          if (req.type === 'respond' && req.trig.kind === 'arrive' && req.trig.actor === 1) {
            const jm = req.options.find((o) => o.alt === 'jimin' && o.name === 'suoding');
            if (jm) return { type: 'use', cardId: jm.cardId, alt: 'jimin', target: 1 };
          }
        },
        1: (gm, me, req) => {
          if (req.type === 'arrive') { seat1CanReject = req.canReject; return { type: 'accept' }; }
        }
      }
    });
    g.players[0].hand = [redMi];
    g.players[2].hand = [sd];
    await g.sendIntel(g.players[0], { cardId: redMi.id, mode: 'mi', dir: 1, target: null });
    assert.equal(seat1CanReject, false, 'Target locked by 機敏 on arrive must have canReject=false');

    const pr = g.pendingRedirect([
      { name: 'diaohu', user: 1, negated: false },
      { name: 'jiehuo', user: 2, negated: false }
    ]);
    assert.equal(pr.diaohu, false, 'Buried 調虎離山 superseded by 截獲 must NOT block another 調虎離山');
  }

  // P0-6: 特工 譯電員/七百 intercepts non-agent 致命香水 covered mission
  {
    const { FS } = createEnv(1005);
    const used = new Set();
    const r = [0, 1, 2, 3].map(() => makeCard(FS, (c) => c.color === 'red', used));
    const b1 = makeCard(FS, (c) => c.color === 'blue', used);
    const g = setupManualGame(FS, {
      players: 4,
      identities: ['jun', 'te', 'qian', 'qian'],
      roles: ['xiangshui', 'qibai', 'dameinv', 'fuping']
    });
    g.players[0].flags.covered = 'dameinv';
    g.players[0].intel = [r[0], r[1], b1];
    g.players[1].intel = [r[2], r[3]];
    let res = null;
    try { g.checkWin({ type: 'state' }); } catch (e) { res = e.result; }
    assert.deepEqual(Array.from(res.winners), [1], 'Agent 七百 must intercept non-agent 致命香水 covered win');
  }

  // P0-7: 刀鋒【亮劍】direct accept & received include trig.actor (self-save with 燒毀 / 險境還生)
  {
    const { FS } = createEnv(1006);
    const used = new Set();
    const sh = makeCard(FS, (c) => c.name === 'shaohui', used);
    const b1 = makeCard(FS, (c) => c.color === 'black' && !c.lock, used);
    const b2 = makeCard(FS, (c) => c.color === 'black' && !c.lock, used);
    const b3 = makeCard(FS, (c) => c.send === 'mi' && c.color === 'black' && !c.lock, used);
    let victimBurned = false;
    const g = setupManualGame(FS, {
      players: 3,
      identities: ['jun', 'qian', 'te'],
      roles: ['dameinv', 'daofeng', 'fuping'],
      handlers: {
        1: (gm, me, req) => {
          if (req.type === 'arrive' && req.uses.some((s) => s.skill === 'liangjian')) return { type: 'skill', sk: 'liangjian' };
          if (req.sk === 'liangjian' && req.step === 'confirm') return true;
          if (req.sk === 'liangjian' && req.step === 'target') return 2;
        },
        2: (gm, me, req) => {
          if (req.type === 'respond' && req.trig.kind === 'accept' && req.trig.actor === 2 && !victimBurned) {
            const bo = req.options.find((o) => o.name === 'shaohui');
            if (bo) { victimBurned = true; return { type: 'use', cardId: bo.cardId, intel: { seat: 2, cardId: b1.id } }; }
          }
        }
      }
    });
    g.players[1].hidden = true;
    g.players[0].hand = [b3];
    g.players[2].intel = [b1, b2];
    g.players[2].hand = [sh];
    await g.sendIntel(g.players[0], { cardId: b3.id, mode: 'mi', dir: 1, target: null });
    assert.equal(victimBurned, true, 'Victim of 刀鋒【亮劍】must get direct accept response window to 燒毀');
    assert.equal(g.players[2].alive, true, 'Victim must survive after self-burning 1 black card');
  }

  // P0-11 & P1-16 & P1-17 & P1-18: 3P AI.foe(), R.pTe dead agent, R.pTeDef undealt, aiHemou, aiBurnPick, gongkaiResult 3-camp
  {
    const { FS } = createEnv(1007);
    const g3 = new FS.Game({ players: 3, markers: true, roles: true, agents: true, strict: true });
    g3.setup();
    g3.players[0].identity = 'jun'; g3.players[1].identity = 'qian'; g3.players[2].identity = 'te';
    g3.players.forEach((p) => { p.ctrl = FS.AI.controller; p.aiLevel = 'expert'; });
    FS.AI.attach(g3);
    FS.AI.observe(g3, 'receive', { seat: 0, card: { id: 6, name: 'weixian', color: 'black' }, ctx: { sender: 1, mode: 'zhi', zhiTarget: 0 } });
    assert.equal(FS.AI.foe(g3, g3.players[0], 1), true, '3P jun AI.foe() must remain true after first observation');

    // 5P dead agent -> R.pTe returns 0; 3-camp gongkaiResult eliminates me.identity
    const g5 = new FS.Game({ players: 5, markers: true, roles: true, agents: true, strict: true });
    g5.setup();
    g5.players[0].identity = 'jun'; g5.players[1].identity = 'te'; g5.players[2].identity = 'qian';
    g5.players.forEach((p) => { p.ctrl = FS.AI.controller; p.aiLevel = 'expert'; });
    FS.AI.attach(g5);
    g5.players[1].alive = false; g5.players[1].revealed = true;
    await g5.emit('death', { seat: 1, killer: 0, identity: 'te', role: 'fushe' });
    assert.equal(FS.R.pTe(g5, g5.players[0], g5.players[2]), 0, 'R.pTe must return 0 when all agents are accounted for');
    await g5.emit('gongkaiResult', { seat: 2, card: FS.Cards[1], act: 'draw1' }); // card #2 forced='jun' act='discard1'
    assert.equal(g5.aiMem[0].sure[2], false, '3-camp gongkaiResult must set sure[seat]=false when v.forced===me.identity');

    // R.aiHemou forbids same-color swap and 2-black suicide
    const redCards = FS.Cards.filter((c) => c.color === 'red' && !c.lock);
    const blkCards = FS.Cards.filter((c) => c.color === 'black' && !c.lock);
    g5.players[0].identity = 'qian'; g5.players[0].role = 'laoqiang';
    g5.players[0].intel = [redCards[0], redCards[1]];
    g5.players[2].intel = [redCards[2]];
    assert.equal(FS.R.aiHemou(g5, g5.players[0], 2), null, 'aiHemou must never propose same-color no-op swap');
    g5.players[0].intel = [blkCards[0], blkCards[1], redCards[0]];
    g5.players[2].intel = [blkCards[2], blkCards[3], redCards[1]];
    assert.equal(FS.R.aiHemou(g5, g5.players[0], 2), null, 'aiHemou must never propose 2-black suicide swap');

    // R.aiBurnPick scores 2-stack enemy positively for te regardless of agentCol
    g5.players[0].identity = 'te'; g5.players[0].role = 'shanling'; g5.players[0].agentCol = 'blue';
    g5.players[2].intel = FS.Cards.filter((c) => c.color === 'blue' && !c.lock).slice(0, 2);
    const snipe = FS.R.aiBurnPick(g5, g5.players[0], FS.R.snipeItems(g5, g5.players[0]));
    assert.ok(snipe && snipe.v > 0, 'Agent aiBurnPick must score 2-stack threat positively even when matching agentCol');
  }

  // P1-1, P1-2, P1-3, P1-4, P1-5, P1-6, P1-8, P1-10, P1-11, P1-13, P1-14, P2-1..P2-10
  {
    const { FS } = createEnv(1008);
    const used = new Set();
    const st = makeCard(FS, (c) => c.name === 'shitan', used);
    const mm = makeCard(FS, (c) => c.name === 'mimi', used);
    const wx = makeCard(FS, (c) => c.name === 'weixian', used);
    const gk1 = makeCard(FS, (c) => c.name === 'gongkai', used);
    const gk2 = makeCard(FS, (c) => c.name === 'gongkai', used);
    const redMi = makeCard(FS, (c) => c.send === 'mi' && c.color === 'red' && !c.lock, used);
    const blueMi = makeCard(FS, (c) => c.send === 'mi' && c.color === 'blue' && !c.lock, used);
    const blkMi = makeCard(FS, (c) => c.send === 'mi' && c.color === 'black' && !c.lock, used);
    const dualC = makeCard(FS, (c) => c.color === 'dual', used);

    // P1-1: dispose sends kaowen(shitan) to discard, not removed
    const g = setupManualGame(FS, {
      players: 4,
      identities: ['jun', 'qian', 'te', 'jun'],
      roles: ['liujie', 'chuzhang', 'fuermosi', 'daofeng'],
      handlers: {
        1: (gm, me, req) => { if (req.sk === 'kaowen') return 'view'; },
        2: (gm, me, req) => { if (req.sk === 'xiansuo') return false; }
      }
    });
    g.players[0].hand = [st];
    await g.useCard(g.players[0], st, { alt: 'kaowen', target: 1 });
    assert.equal(g.discard.some((c) => c.id === st.id), true, '拷問(試探) must go to discard[]');
    assert.equal(g.removed.some((c) => c.id === st.id), false, '拷問(試探) must NOT go to removed[]');

    // P1-2: 離間 allows 0-hand 拷問, rejects target2, rejects jinji; 刀鋒殺意 catches target2
    g.players[3].hand = [];
    const eKw = g.entry(g.players[0], st, { alt: 'kaowen', target: 1 }, null);
    assert.equal(g.lijianWhy(eKw, g.players[3]), '', '離間 must allow 0-hand target for 拷問');
    const eWx2 = g.entry(g.players[0], wx, { target: 1, target2: 3 }, null);
    assert.ok(g.lijianWhy(eWx2, g.players[3]).length > 0, '離間 must reject already-selected target2');
    assert.equal(FS.SK.shayi.hooks.cardUse.can(g, g.players[3], { e: eWx2 }), true, '刀鋒【殺意】must trigger on target2');

    // P1-6: 福爾摩斯 wrong guess still learns target identity
    g.players[2].hand = [redMi, blueMi, blkMi, gk1];
    g.players[1].revealed = false;
    await FS.SK.zhenxiang.main.resolve(g, g.players[2], { target: 1, camp: 'jun' }); // actual is qian
    assert.equal(g.know[2].ident[1], 'qian', '福爾摩斯 wrong guess must still learn target identity');

    // P1-10: 7P basic has no te; !useRoles with te still wins on 6 true intel
    const g7 = new FS.Game({ players: 7, markers: true, roles: false, agents: false, strict: true });
    g7.setup();
    assert.equal(g7.players.some((p) => p.identity === 'te'), false, '7P basic must NOT deal te agent');
    const gNoRoleTe = new FS.Game({ players: 5, markers: true, roles: false, agents: true, strict: true });
    gNoRoleTe.setup();
    const teP = gNoRoleTe.players[0];
    teP.identity = 'te';
    teP.intel = FS.Cards.filter((c) => c.color === 'red' || c.color === 'blue').slice(0, 6);
    let teWin = null;
    try { gNoRoleTe.checkWin({ type: 'state' }); } catch (e) { teWin = e.result; }
    assert.ok(teWin && teWin.winners.includes(teP.seat), 'Agent with 6 true intel must win even when roles:false');

    // P1-14: 公開文本 swapping another 公開文本 triggers hook('discard') for 福爾摩斯
    let xiansuoCalled = false;
    const gGk = setupManualGame(FS, {
      players: 3,
      identities: ['jun', 'qian', 'te'],
      roles: ['dameinv', 'fuping', 'fuermosi'],
      handlers: {
        2: (gm, me, req) => {
          if (req.sk === 'xiansuo') {
            xiansuoCalled = true;
            return req.type === 'cards' ? [req.cards[0].id] : true;
          }
        }
      }
    });
    gGk.players[0].hand = [gk1];
    gGk.players[1].hand = [gk2];
    await gGk.useCard(gGk.players[0], gk1, { target: 1 });
    assert.equal(xiansuoCalled, true, 'Swapped-out 公開文本 discard must trigger 福爾摩斯【線索】');

    // P2-2: 老金 qicheCards on dual card excludes red/blue mi, includes only black mi
    g.discard = [redMi, blueMi, blkMi];
    const qc = FS.R.qicheCards(g, dualC);
    assert.deepEqual(qc.map((c) => c.id), [blkMi.id], '棄車保帥 on dual card must only allow black mi cards');

    // P2-4: 小馬哥 成仁取義 allowed when discard is empty (3 black hand cards supply discard)
    const gXm = setupManualGame(FS, { players: 3, roles: ['xiaomage', 'dameinv', 'fuping'] });
    gXm.discard = [];
    gXm.players[0].hand = FS.Cards.filter((c) => c.color === 'black').slice(0, 3);
    assert.equal(FS.SK.chengren.main.can(gXm, gXm.players[0]), true, '小馬哥 成仁取義 must be usable with empty discard');

    // P2-10: 老鬼 useCard auto-detects src='intel'
    const gLg = setupManualGame(FS, { players: 3, roles: ['laogui', 'dameinv', 'fuping'] });
    const zyCard = FS.Cards.find((c) => c.name === 'zengyuan' && c.color === 'red' && !c.lock);
    gLg.players[0].intel = [zyCard];
    let usedEntry = null;
    gLg.on((t, d) => { if (t === 'use') usedEntry = d.entry; });
    await gLg.useCard(gLg.players[0], zyCard, { type: 'use', cardId: zyCard.id });
    assert.equal(usedEntry && usedEntry.src, 'intel', '老鬼【就計】useCard must preserve entry.src="intel"');
  }
});



