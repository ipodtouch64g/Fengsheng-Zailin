// 風聲再臨 單機同人版：角色 AI 與特工（M3）機密任務判定及策略。
var FS = globalThis.FS || (globalThis.FS = {});
(function (S) {
  'use strict';
  var R = S.R, AI = S.AI, SK = S.SK;
  var enCol = R._.enCol, once = R._.once, def = R._.def, stdA = R._.stdA;

  // ---------- 電腦：接到主程式的判斷 ----------
  // 各角色當特工的勝率（%）：角色隨機挑（不受選角偏好影響）、全場標準、5～8 人 10,200 局（2026-11-28 陣營防特工之後重量；舊表是 2026-11-26 的 work/agentstat.js，
  // 很多已經不準，例如貝雷帽 45→22、小白 34→14、黃雀 26→37；等人死的黑玫瑰 29→13、六姐 40→19、閃靈 38→25、禮服蒙面 31→21 是這次陣營改成不亂殺人的結果）
  R.TE_RATE = { yidianyuan: 46, emeifeng: 41, shashou: 41, qibai: 41, huangque: 37, daili: 35, xiangshui: 32, fuermosi: 28, laojin: 27, xiaomage: 26,
    shanling: 25, chuzhang: 24, guaidao: 23, daofeng: 22, beileimao: 22, fushe: 21, lifu: 21, fuping: 21, gangtie: 20, liujie: 19, laoqiang: 19,
    dameinv: 19, xiaobai: 14, heimeigui: 13, laogui: 9 };
  // 新手照舊（使用者 2026-11-27：新手照原本的電腦）：新手特工選角色仍用舊表
  R.TE_RATE_NOVICE = { yidianyuan: 47, beileimao: 45, qibai: 40, emeifeng: 40, xiaobai: 34, shashou: 34, fuermosi: 30, fuping: 27, gangtie: 27, daili: 26,
    huangque: 26, lifu: 25, laoqiang: 25, shanling: 24, xiangshui: 23, heimeigui: 23, dameinv: 23, xiaomage: 23, liujie: 21, fushe: 17, daofeng: 17,
    laojin: 15, laogui: 13, guaidao: 12, chuzhang: 10 };
  R.TE_PICK = 24;   // 越小越偏好任務容易的角色（12＝很偏好、24＝溫和）；特工的整體勝率會跟著變
  // 標準 AI 隨機選角，4／6／8 人、不含特工，各 1,600 局。專家只用自己拿到的候選。
  var CAMP_RATE = { fuermosi:57, heimeigui:50, daili:45, daofeng:42, shanling:54, fushe:51, xiaomage:50, huangque:45, gangtie:43,
    lifu:53, fuping:51, laogui:44, beileimao:61, liujie:46, dameinv:42, qibai:48, yidianyuan:50, guaidao:49, laojin:43,
    laoqiang:55, emeifeng:54, chuzhang:48, xiaobai:42, shashou:51, xiangshui:51 };
  R.aiRole = function (g, me, req) {
    var RATE = { dameinv: 6, fuping: 5, fushe: 7, yidianyuan: 5, emeifeng: 7, qibai: 6, xiangshui: 5, laojin: 6, shanling: 6, huangque: 6, daili: 6, daofeng: 6, xiaomage: 5, fuermosi: 6, liujie: 6, lifu: 6, shashou: 5,
      laoqiang: 6, gangtie: 6, laogui: 6, xiaobai: 5, heimeigui: 5, beileimao: 6, guaidao: 5, chuzhang: 6 };
    var best = null;
    var te = me.identity === 'te';
    req.options.forEach(function (id) {
      // 特工：依這個角色當特工的勝率選（R.TE_RATE，電腦對電腦統計）；軍情／潛伏照原本的分數
      var v;
      if (AI.expert(me)) v = (te ? R.TE_RATE[id] : CAMP_RATE[id]) + g.rand() * 5;
      else v = te ? ((AI.std(me) ? R.TE_RATE : R.TE_RATE_NOVICE)[id] || 20) / R.TE_PICK + g.rand() * 2 : (RATE[id] || 5) + g.rand() * 3;
      if (!best || v > best.v) best = { v: v, id: id };
    });
    // 標準特工老金（2026-11-27）：【棄車保帥】要角色翻開才能用（每次自己收情報可以再從棄牌堆補一張不同顏色的），一開局就翻開
    if (te && best.id === 'laojin' && stdA(me, 'alaojin')) return { role: best.id, hidden: false };
    return { role: best.id, hidden: S.RoleById[best.id].status };   // 狀態角色一律先面朝下：保密，也能先用【暴露】技能
  };
  R.aiAsk = function (g, me, req) {
    if (req.type === 'role') return R.aiRole(g, me, req);
    var d = SK[req.sk], f = d && d.ai && d.ai[req.step];
    var v = f ? f(g, me, req) : undefined;
    if (v !== undefined) return v;
    switch (req.type) {
      case 'opt': return req.step === 'use' ? true : req.options[0].value;
      case 'seat': return req.seats[0];
      case 'cards': return req.cancel ? null : req.cards.slice(0, req.min).map(function (c) { return c.id; });
      case 'pickIntel': return req.cancel ? null : { seat: req.items[0].seat, cardId: req.items[0].card.id };
    }
    return null;
  };
  var baseAsk = AI.ask, baseMain = AI.main, baseRespond = AI.respond, baseArrive = AI.arrive;
  AI.ask = function (g, me, req) {
    if (req.type === 'role' || req.type === 'opt' || req.type === 'seat' || req.type === 'cards' || req.type === 'pickIntel') return R.aiAsk(g, me, req);
    return baseAsk(g, me, req);
  };
  AI.main = function (g, me, req) {
    var o = req.options;
    o = Object.assign({}, o, { uses: o.uses.filter(function (u) { return R.aiIntelOk(g, me, u); }) });
    if (me.identity === 'te' && me.role && R.mRole(me) === 'laogui' && me.hand.length < 6)   // 老鬼特工：死亡時要有五張手牌，先囤牌（只用會抽牌的）
      o = Object.assign({}, o, { uses: o.uses.filter(function (u) { return u.name === 'zengyuan' || u.name === 'jimi'; }), skills: [] });
    if (R.diaolingRisk(g, me) && me.hand.length < 4)   // 黑玫瑰翻開後沒有真情報可燒：手牌留到回合結束（凋零要棄兩張；這回合還要傳出一張）
      o = Object.assign({}, o, { uses: o.uses.filter(function (u) { return u.name === 'zengyuan' || u.name === 'jimi'; }) });
    for (var i = 0; i < (o.skills || []).length; i++) { var d = SK[o.skills[i].sk]; if (d.ai && d.ai.main && d.ai.main(g, me)) return { type: 'skill', sk: o.skills[i].sk }; }
    var alts = o.uses.filter(function (u) { return u.alt === 'kaowen'; });
    if (alts.length) {   // 拷問：問看不透的人，或逼敵人棄牌
      var m = g.aiMem[me.seat], tgt = null;
      alts[0].targets.forEach(function (s) {
        if (m.sure[s] != null) return;
        var d2 = Math.abs(AI.pAlly(g, me, s) - 0.5);
        if (!tgt || d2 < tgt.d) tgt = { seat: s, d: d2 };
      });
      var gk = alts.filter(function (u) { return u.name === 'gongkai'; })[0] || alts[0];
      if (tgt && tgt.d < 0.35 && once(g, me, 'kw' + gk.cardId, gk.name === 'gongkai' ? 0.7 : 0.4)) return { type: 'use', cardId: gk.cardId, alt: 'kaowen', target: tgt.seat };
    }
    var r0 = baseMain(g, me, Object.assign({}, req, { options: Object.assign({}, o, { uses: o.uses.filter(function (u) { return !u.alt; }) }) }));
    if (r0 && r0.type === 'use') {   // 核燃機體：危險情報再指定一名敵人
      var wu = o.uses.filter(function (u) { return u.cardId === r0.cardId && !u.alt; })[0];
      if (wu && wu.extra && r0.target != null) {
        var t2 = null;
        wu.targets.forEach(function (s) { if (s === r0.target || g.players[s].hand.length < 1) return; var p2 = AI.pAlly(g, me, s); if (p2 < 0.4 && (!t2 || p2 < t2.p)) t2 = { seat: s, p: p2 }; });
        if (t2) r0.target2 = t2.seat;
      }
    }
    return r0;
  };
  AI.respond = function (g, me, req) {
    var best = null;
    req = Object.assign({}, req, { options: req.options.filter(function (o) { return R.aiIntelOk(g, me, o); }) });
    // 標準特工老鬼（2026-11-27）：死亡時要五張手牌，但量測到兩張假情報時手牌多半只有 1～4 張（別人回合每局約花掉 2.4 張響應牌）——
    // 手牌不夠多時，別人的事不花手牌響應（就計用存著的情報不算）；跟自己有關的照常
    if (me.identity === 'te' && me.role && R.mRole(me) === 'laogui' && stdA(me, 'alaogui') && me.hand.length <= R.STDA.lgHand) {
      var mine = req.trig && (req.trig.actor === me.seat || (req.top && req.top.target === me.seat));
      if (!mine) req = Object.assign({}, req, { options: req.options.filter(function (o) { return o.skill || o.src === 'intel'; }) });
    }
    req.options.forEach(function (o) {
      var r = null;
      if (o.skill) { var d = SK[o.skill]; r = d.ai && d.ai.resp ? d.ai.resp(g, me, req) : null; if (r) r.ret = { type: 'skill', sk: o.skill }; }
      else if (o.alt === 'jimin') r = R.aiJimin(g, me, req, o);
      else if (o.alt === 'jinji') {   // 緊急下達：敵人宣言傳出、手上有我方顏色的牌時，逼他傳出去
        var A = g.players[req.trig.actor];
        if (AI.foe(g, me, A.seat) && A.hand.length >= 2 && once(g, me, 'jj' + o.cardId, 0.5)) r = { val: o.name === 'mimi' ? 5 : 3, ret: { type: 'use', cardId: o.cardId, alt: 'jinji' } };
      }
      if (r && r.val > 0 && (!best || r.val > best.val)) best = r;
    });
    if (g.trace && best) g.tr({ t: 'ai', seat: me.seat, id: req.trig.id, kind: req.trig.kind, best: best.ret, val: Math.round(best.val * 10) / 10 });
    if (best && best.val >= 8) return best.ret;
    var cards = req.options.filter(function (o) { return !o.skill && !o.alt; });
    var tk = g.transit && g.transit.card ? g.transit.killer : (g.turn ? g.turn.seat : null), base;
    me._otherKill = me.identity === 'te' && tk != null && tk !== me.seat;   // 這份情報讓人死，算傳出者（或轉移的人）的，不是我的
    try { base = cards.length ? baseRespond(g, me, Object.assign({}, req, { options: cards })) : { type: 'pass' }; } finally { me._otherKill = false; }
    if (base && base.type !== 'pass') return base;
    return best ? best.ret : { type: 'pass' };
  };
  // 機敏：他人回合用鎖定逼敵人收下假情報；危險情報偶爾拆敵人的牌
  R.aiJimin = function (g, me, req, o) {
    var t = g.transit, trig = req.trig;
    if (o.name === 'suoding' && trig.kind === 'arrive' && t && t.card) {
      var X = trig.actor, c = AI.knownColor(g, me), px = AI.pAlly(g, me, X);
      if (AI.killRisk(g, me, g.players[X], 1) >= 0.08) return null;
      if (o.targets.indexOf(X) >= 0 && AI.foe(g, me, X) && (c === 'black' || (c == null && g.counts(g.players[X]).black >= 2 && AI.foe(g, me, t.sender))))
        return { val: c === 'black' ? 20 : 6, ret: { type: 'use', cardId: o.cardId, alt: 'jimin', target: X } };
    }
    if (o.name === 'weixian' && trig.kind === 'announce') {
      var foe = null;
      o.targets.forEach(function (s) { var p = AI.pAlly(g, me, s); if (g.players[s].hand.length >= 2 && AI.foe(g, me, s) && (!foe || p < foe.p)) foe = { seat: s, p: p }; });
      if (foe && once(g, me, 'jmw' + o.cardId, 0.25)) return { val: 3, ret: { type: 'use', cardId: o.cardId, alt: 'jimin', target: foe.seat } };
    }
    return null;
  };
  AI.arrive = function (g, me, req) {
    req = Object.assign({}, req, { uses: req.uses.filter(function (u) { return R.aiIntelOk(g, me, u); }) });
    var sks = req.uses.filter(function (u) { return u.skill; });
    for (var i = 0; i < sks.length; i++) { var d = SK[sks[i].skill]; if (d.ai && d.ai.arrive && d.ai.arrive(g, me, req)) return { type: 'skill', sk: sks[i].skill }; }
    return baseArrive(g, me, Object.assign({}, req, { uses: req.uses.filter(function (u) { return !u.skill; }) }));
  };
  // 拷問：被拷問的人怎麼選
  def('kaowen', { ai: { choose: function (g, me, req) {
    var has = function (v) { return req.options.some(function (o) { return o.value === v; }); };
    if (AI.pAlly(g, me, req.from) > 0.6 && has('view')) return 'view';
    if (has('burn') && me.intel.some(function (c) { return !c.lock && c.color === enCol(me); })) return 'burn';
    if (has('discard') && me.hand.length >= 4) return 'discard';
    if (has('view')) return 'view';
    return req.options[0].value;
  }, burn: function (g, me, req) { var b = req.items.filter(function (it) { return it.card.color === enCol(me); })[0] || req.items[0]; return { seat: b.seat, cardId: b.card.id }; } } });
  // ---------- M3 預備：特工機密任務的判定（使用者 2026-11-23：新增角色時也要開始規劃隱藏任務）----------
  // 還沒有發特工身分，這裡先把每個角色的任務判定寫好、測好（work/test_missions.js）。規劃見開發規格第 15 節。
  // when：'state'＝情報變動後隨時檢查；'death'＝有人死亡結算時（ev.d＝那筆死亡紀錄）；'otherWin'＝他人宣勝的瞬間。
  // 任務中所指的玩家都不包括自己（規則第 7 節）。
  function mc(g, p) { var c = g.counts(p); return { r: c.red, b: c.blue, d: c.dual, k: c.black, t: c.true }; }
  function needRB(c, r, b) { return Math.max(0, r - c.r) + Math.max(0, b - c.b) <= c.d; }   // 雙色可以補紅或藍，但一張只能算一次
  function three(c) { return needRB(c, 3, 0) || needRB(c, 0, 3); }
  function two(c) { return needRB(c, 2, 0) || needRB(c, 0, 2); }
  function killed(p, ev) { return ev.d.killer === p.seat && ev.d.seat !== p.seat; }
  var MS = S.Missions = {
    laoqiang: { when: 'state', ok: function (g, p) { return !g.deaths.length && three(mc(g, p)); } },
    dameinv: { when: 'state', ok: function (g, p) { return needRB(mc(g, p), 2, 1); } },
    emeifeng: { when: 'state', ok: function (g, p) { return needRB(mc(g, p), 1, 2); } },
    laojin: { when: 'state', ok: function (g, p) { return needRB(mc(g, p), 2, 2); } },
    gangtie: { when: 'state', ok: function (g, p) { return !g.deaths.length && mc(g, p).t >= 3; } },
    beileimao: { when: 'state', ok: function (g, p) { return !g.deckOut && three(mc(g, p)); } },
    fuermosi: { when: 'state', ok: function (g, p) { return !g.deckOut && three(mc(g, p)); } },
    yidianyuan: { when: 'otherWin', ok: function (g, p, ev) { return ev.by !== p.seat && two(mc(g, p)); } },
    qibai: { when: 'otherWin', ok: function (g, p, ev) { return ev.by !== p.seat && two(mc(g, p)); } },
    fuping: { when: 'death', ok: function (g, p, ev) { return ev.d.seat === p.seat && ev.d.trueIntel >= 3; } },
    laogui: { when: 'death', ok: function (g, p, ev) { return ev.d.seat === p.seat && ev.d.hand >= 5; } },
    xiaobai: { when: 'death', ok: function (g, p, ev) { return ev.d.seat === p.seat && ev.d.order === 1 && ev.d.intel < 6; } },
    heimeigui: { when: 'death', ok: function (g, p) { return g.deaths.filter(function (d) { return d.seat !== p.seat && d.trueIntel >= 1; }).length >= 2; } },
    liujie: { when: 'death', ok: function (g, p, ev) { return ev.d.seat !== p.seat && ev.d.trueIntel < 2; } },
    shanling: { when: 'death', ok: function (g, p, ev) { return ev.d.seat !== p.seat && ev.d.trueIntel < 2; } },
    fushe: { when: 'death', ok: function (g, p, ev) { return killed(p, ev) && ev.d.identity !== 'te'; } },
    daili: { when: 'death', ok: function (g, p, ev) { return killed(p, ev) && ev.d.identity !== 'te'; } },
    chuzhang: { when: 'death', ok: function (g, p, ev) { return killed(p, ev) && ev.d.identity !== 'te'; } },
    daofeng: { when: 'death', ok: function (g, p, ev) { return killed(p, ev) && ev.d.nb.indexOf(p.seat) >= 0; } },
    xiaomage: { when: 'death', ok: function (g, p, ev) { return killed(p, ev) && ev.d.deckFresh; } },
    guaidao: { when: 'death', ok: function (g, p, ev) { return killed(p, ev) && ev.d.trueIntel < 3; } },
    huangque: { when: 'death', ok: function (g, p, ev) { return killed(p, ev) && ev.d.cause === '黃雀在後'; } },
    shashou: { when: 'death', ok: function (g, p, ev) { return killed(p, ev) && p.flags.employer != null && ev.d.identity !== g.players[p.flags.employer].identity; } },
    lifu: { when: 'death', ok: function (g, p, ev) { return p.flags.nemesis != null && ev.d.seat === p.flags.nemesis; } },
    xiangshui: { when: 'covered', ok: function (g, p, ev) { var m = MS[p.flags.covered]; return !!m && m.when === ev.type && m.ok(g, p, ev); } }   // 絕密任務：蓋著的那張角色的任務
  };
  S.MISSION_NOCOVER = { shashou: 1, lifu: 1, huangque: 1, xiangshui: 1 };   // 致命香水抽到這幾張要重抽（規則：職業殺手、禮服蒙面、黃雀；自己也不行）
  // 這個特工現在完成任務了嗎（另一個勝利條件：存有六張真情報）
  R.missionDone = function (g, p, ev) {
    if (!p.role) return false;
    if (ev.type === 'state' && mc(g, p).t >= 6) return true;
    var m = MS[p.role];
    if (!m) return false;
    return p.role === 'xiangshui' ? m.ok(g, p, ev) : (m.when === ev.type && m.ok(g, p, ev));
  };

  // ================= M3：特工 =================
  // 誰完成了機密任務（特工）或絕密任務（致命香水，任何身分；使用者 2026-11-23：照這個任務勝利是單獨獲勝）
  // which：'agents'＝特工（含身分是特工的致命香水）；'covered'＝不是特工的致命香水
  R.missionWinners = function (g, ev, which) {
    var list = [], agents = false;
    g.players.forEach(function (p) {
      var here = p.alive || (ev.type === 'death' && ev.d.seat === p.seat);   // 死者自己的死亡任務（浮萍、老鬼、小白）
      if (!here || !p.role) return;
      if (p.identity === 'te') {
        if (which !== 'covered' && R.missionDone(g, p, ev)) { agents = true; list.push({ seat: p.seat, why: ev.type === 'state' && mc(g, p).t >= 6 ? 'six' : (p.role === 'xiangshui' ? 'covered' : 'mission') }); }
      } else if (which === 'covered' && p.role === 'xiangshui' && p.flags.covered && MS.xiangshui.ok(g, p, ev)) list.push({ seat: p.seat, why: 'covered' });
    });
    return list.length ? { list: list, agents: agents } : null;
  };
  // 特工宣勝時，其他已備妥「他人宣勝時」任務的特工（七百、譯電員，含蓋著它們的特工致命香水）一起宣勝
  // （規格第 7 節：同時宣勝的特工一起獲勝；審查報告 2026-11-25，使用者裁定 2026-11-25）
  R.joinOtherWin = function (g, mw) {
    var ws = mw.list.map(function (x) { return x.seat; });
    g.players.forEach(function (p) {
      if (!p.alive || p.identity !== 'te' || !p.role || ws.indexOf(p.seat) >= 0) return;
      var by = ws.filter(function (s) { return s !== p.seat; })[0];
      if (by == null) return;
      if (R.missionDone(g, p, { type: 'otherWin', by: by, camp: 'te' })) mw.list.push({ seat: p.seat, why: p.role === 'xiangshui' ? 'covered' : 'mission' });
    });
    return mw;
  };
  // 軍情／潛伏的致命香水蓋著七百或譯電員、已存有兩張同色：敵方陣營宣勝時攔下並單獨獲勝。
  // 隊友宣勝＝陣營一起贏、自己湊滿不觸發、不能攔特工（特工在前面就判定了）。使用者 2026-11-25 裁定（依規則通則推導）
  R.coverIntercept = function (g, X) {
    var hit = null;
    g.players.forEach(function (p) {
      if (hit || p === X || !p.alive || p.identity === 'te' || p.identity === X.identity || p.role !== 'xiangshui' || !p.flags.covered) return;
      if (MS.xiangshui.ok(g, p, { type: 'otherWin', by: X.seat, camp: X.identity })) hit = { list: [{ seat: p.seat, why: 'covered' }], agents: false };
    });
    return hit;
  };
  // 致命香水死亡：公開蓋著的角色（規則：死亡或宣勝前不公開）
  R.revealCovered = async function (g, p) {
    if (p.role !== 'xiangshui' || !p.flags.covered || p.flags.coveredPublic) return;
    p.flags.coveredPublic = true;
    var r = S.RoleById[p.flags.covered];
    await g.emit('coveredReveal', { seat: p.seat, role: r.id });
    await g.log(p.name + ' 的【絕密任務】公開：蓋著的角色是 ' + r.name + '，任務「' + R.missionPlain(r.id) + '」', { cls: 'sys' });
  };
  // 絕密任務：開局隨機抽一張沒上場的角色蓋著（抽到職業殺手、禮服蒙面、黃雀重抽）
  def('juemi', {
    hooks: { gameStart: {
      forced: true, can: function () { return true; },
      run: async function (g, q) {
        var used = {}; g.players.forEach(function (p) { if (p.role) used[p.role] = 1; });
        var pool = S.Roles.filter(function (r) { return !used[r.id] && !S.MISSION_NOCOVER[r.id] && MS[r.id]; });
        if (!pool.length) return;
        var r = pool[Math.floor(g.rand() * pool.length)];
        q.flags.covered = r.id;
        await g.emit('covered', { seat: q.seat, role: r.id });
        await g.log(q.name + ' 的【絕密任務】：蓋著的角色是 ' + r.name + '，任務「' + R.missionPlain(r.id) + '」', { only: [q.seat], pub: q.name + ' 抽了一張角色牌蓋在身份牌下（絕密任務）' });
      } } }
  });
  // 遊戲中顯示的任務文字（2026-11-28，使用者：「藍情報|紅情報，常常會以為是藍情報和紅情報，應該要提醒說是藍情報或紅情報，如簡介有類似的誤導，需要多加說明」）：
  // 卡面「三張潛伏／軍情情報」的斜線是「或」＝同一種顏色三張；改用紅／藍寫清楚。卡面原文只在攻略、說明框裡另列「卡面：」
  S.MISSION_PLAIN = {
    laoqiang: '存有三張紅情報或三張藍情報（同色三張，不是紅藍混合），且無人死亡',
    beileimao: '牌庫首次抽光前，存有三張紅情報或三張藍情報（同色三張，不是紅藍混合）',
    fuermosi: '牌庫首次抽光前，存有三張紅情報或三張藍情報（同色三張，不是紅藍混合）',
    yidianyuan: '他人宣勝時，你存有兩張紅情報或兩張藍情報（同色兩張，不是一紅一藍）',
    qibai: '他人宣勝時，你存有兩張紅情報或兩張藍情報（同色兩張，不是一紅一藍）',
    dameinv: '存有兩張紅情報＋一張藍情報（兩紅一藍）',
    emeifeng: '存有兩張藍情報＋一張紅情報（兩藍一紅）',
    laojin: '存有紅情報、藍情報各兩張（兩紅兩藍）',
    gangtie: '存有三張真情報（紅、藍、雙色都算），且無人死亡',
    fuping: '死亡時存有三張真情報（紅、藍、雙色都算）'
  };
  S.MISSION_DUAL = { laoqiang: 1, beileimao: 1, fuermosi: 1, yidianyuan: 1, qibai: 1, dameinv: 1, emeifeng: 1, laojin: 1 };   // 要看顏色的任務：雙色情報可以當紅或藍
  S.DUAL_NOTE = '雙色情報可以當紅或當藍，但一張只算一次';
  R.missionPlain = function (id) { return S.MISSION_PLAIN[id] || (S.RoleById[id] ? S.RoleById[id].mission : ''); };
  R.missionText = function (p) {
    if (!p.role) return '';
    if (p.role === 'xiangshui') return p.flags.covered ? '絕密任務：' + R.missionPlain(p.flags.covered) + '（蓋著的是 ' + S.RoleById[p.flags.covered].name + '）' : '絕密任務';
    return R.missionPlain(p.role);
  };

  // 電腦自己記得的身分（試探、拷問、僱傭關係看到的、死亡或翻開公開的）。電腦不能讀引擎的 g.know
  AI.recvEvScale = function (g, me, seat) {   // 職業殺手會收敵方顏色的情報當暗殺資源：他收下什麼顏色只當弱證據（2026-11-26）
    var X = g.players[seat]; return R.vis(g, me, X) === 'shashou' || X.flags.employer != null ? 0.35 : 1;
  };
  R.known = function (g, me, s) { var m = g.aiMem && g.aiMem[me.seat]; return m && m.ident ? m.ident[s] || null : null; };
  // 只記對方能自己決定的明牌。血染、鎖定、退回和不知顏色的蓋牌不算表態。
  function xiaobaiCanWinOnBlack(g, q) {
    return !g.deaths.length && g.counts(q).true < 3;
  }
  function noteXiaobai(g, me, m, q, weight) {
    if (q === me || !g.pool.te || !q.rolePublic || q.role !== 'xiaobai' || !xiaobaiCanWinOnBlack(g, q)) return;
    var evidence = m.xiaobaiEvidence || (m.xiaobaiEvidence = {});
    evidence[q.seat] = Math.max(-4, Math.min(4, (evidence[q.seat] || 0) + weight));
  }
  ['accept', 'reject', 'receive'].forEach(function (event) {
    var previous = AI.obs[event];
    AI.obs[event] = function (g, me, m, d) {
      previous(g, me, m, d);
      var t = g.transit, q = g.players[d.seat];
      if (event === 'receive') {
        if (d.ctx.why === '收買' && d.ctx.sender === q.seat && d.card.color === 'black') noteXiaobai(g, me, m, q, 2);
      } else if (t && t.faceUp && !d.forced && t.sender !== q.seat && t.card.color === 'black') {
        noteXiaobai(g, me, m, q, event === 'accept' ? 2 : -1);
      }
    };
  });
  ['learn', 'death', 'identity'].forEach(function (k) {
    var base = AI.obs[k];
    AI.obs[k] = function (g, me, m, d) {
      if (k === 'learn' ? d.seat === me.seat : !!d.identity) (m.ident || (m.ident = {}))[k === 'learn' ? d.about : d.seat] = d.identity;
      return base(g, me, m, d);
    };
  });
  // ---------- 特工電腦：依任務分五類（開發規格第 15 節）----------
  var KIND = { laoqiang: 'collect', dameinv: 'collect', emeifeng: 'collect', laojin: 'collect', gangtie: 'collect', beileimao: 'collect', fuermosi: 'collect', yidianyuan: 'collect', qibai: 'collect',
    fuping: 'die', laogui: 'die', xiaobai: 'die',
    fushe: 'kill', daili: 'kill', chuzhang: 'kill', daofeng: 'kill', xiaomage: 'kill', guaidao: 'kill', huangque: 'kill', shashou: 'kill',
    heimeigui: 'watch', liujie: 'watch', shanling: 'watch', lifu: 'watch' };
  R.KIND = KIND;
  R.mRole = function (p) { return p.role === 'xiangshui' ? p.flags.covered : p.role; };   // 致命香水照蓋著的那張打
  // 湊色型：離完成還差幾張（數字越小越接近）
  function dist(role, x) {
    var three = Math.min(Math.max(0, 3 - x.r - x.d), Math.max(0, 3 - x.b - x.d)), two = Math.min(Math.max(0, 2 - x.r - x.d), Math.max(0, 2 - x.b - x.d));
    switch (role) {
      case 'laoqiang': case 'beileimao': case 'fuermosi': return three;
      case 'dameinv': return Math.max(0, Math.max(0, 2 - x.r) + Math.max(0, 1 - x.b) - x.d);
      case 'emeifeng': return Math.max(0, Math.max(0, 1 - x.r) + Math.max(0, 2 - x.b) - x.d);
      case 'laojin': return Math.max(0, Math.max(0, 2 - x.r) + Math.max(0, 2 - x.b) - x.d);
      case 'gangtie': return Math.max(0, 3 - x.t);
      case 'yidianyuan': case 'qibai': return two;
    }
    return 9;
  }
  R.collectGain = function (g, me, c) {
    var role = R.mRole(me);
    if (KIND[role] !== 'collect' || R.missionDead(g, me)) return 0;   // 任務已失效：不再加分（2026-11-26）
    var x = mc(g, me), y = { r: x.r + (c === 'red' ? 1 : 0), b: x.b + (c === 'blue' ? 1 : 0), d: x.d + (c === 'dual' ? 1 : 0), t: x.t + 1 };
    var d0 = dist(role, x), d1 = dist(role, y);
    if (d1 === 0 && d0 > 0) return role === 'yidianyuan' || role === 'qibai' ? 20 : 80;
    return d1 < d0 ? 6 : 1;
  };
  // 偽裝顏色：電腦把自己當成這個顏色的陣營來打（湊色型＝任務最缺的顏色；其他＝手上比較多的顏色）
  R.agentCol = function (g, me) {
    var role = R.mRole(me), x = mc(g, me);
    if (KIND[role] === 'collect' && !R.missionDead(g, me)) {
      var gr = dist(role, { r: x.r + 1, b: x.b, d: x.d, t: x.t + 1 }), gb = dist(role, { r: x.r, b: x.b + 1, d: x.d, t: x.t + 1 });
      if (gr !== gb) return gr < gb ? 'red' : 'blue';
    }
    return x.r > x.b ? 'red' : x.b > x.r ? 'blue' : (me.seat % 2 ? 'blue' : 'red');
  };
  R.noDeath = function (me) { var r = R.mRole(me); return r === 'laoqiang' || r === 'gangtie'; };
  // 湊色型任務已經不可能完成：老槍、鋼鐵特工在有人死亡後；貝雷帽、福爾摩斯在牌庫抽光後
  R.missionDead = function (g, me) { var r = R.mRole(me); return (R.noDeath(me) && g.deaths.length > 0) || ((r === 'beileimao' || r === 'fuermosi') && g.deckOut); };
  R.deathWins = function (g, me) {   // 求死型：現在死亡就完成任務
    var r = R.mRole(me);
    if (r === 'fuping') return mc(g, me).t >= 3;
    if (r === 'laogui') return me.hand.length - (me._lgPlan ? 1 : 0) >= 5;   // 自己傳情報前估算時，傳出那張已經不在手上（2026-11-27）
    if (r === 'xiaobai') return xiaobaiCanWinOnBlack(g, me);
    return false;
  };
  R.otherWinReady = function (g, me) { var r = R.mRole(me); return (r === 'yidianyuan' || r === 'qibai') && dist(r, mc(g, me)) === 0; };
  // q 是特工的機率（只用公開資訊與自己知道的身分）
  R.pTe = function (g, me, q) {
    var kn = R.known(g, me, q.seat);
    if (kn) return kn === 'te' ? 1 : 0;
    if (!g.pool.te) return 0;
    var tot = 0; Object.keys(g.pool).forEach(function (k) { tot += g.pool[k]; });
    var en = g.camps.filter(function (k) { return k !== me.identity && k !== 'te'; })[0];
    var p = me.identity === 'te' ? (g.pool.te - 1) / Math.max(1, tot - 1)
      : (1 - AI.pAlly(g, me, q.seat)) * g.pool.te / (g.pool.te + (g.pool[en] || 0));
    var memory = g.aiMem[me.seat], evidence = memory.xiaobaiEvidence && memory.xiaobaiEvidence[q.seat];
    if (!evidence || p <= 0 || p >= 1) return p;
    var odds = p / (1 - p) * Math.pow(2, evidence);
    return odds / (1 + odds);
  };
  // 再給假情報會不會替對方完成死亡任務。blackCards 是往後估算的張數，
  // 小白看死亡當時的總數，第三張假情報也已經算在其中。
  AI.deathMissionRisk = function (g, me, q, blackCards, via) {
    if (!g.pool.te || q === me || !q.alive || !q.rolePublic || KIND[q.role] !== 'die') return 0;
    var counts = g.counts(q);
    if (counts.black + blackCards < 3) return 0;
    if (q.role === 'xiaobai' && !xiaobaiCanWinOnBlack(g, q)) return 0;
    if ((q.role === 'fuping' && counts.true < 3) || (q.role === 'laogui' && q.hand.length < 5)) return 0;
    var chance = ptd(g, me, q);
    if (!chance) return 0;
    var memory = g.aiMem[me.seat], known = memory.ident || {};
    if (!known[q.seat]) {
      var accounted = me.identity === 'te' ? 1 : 0;
      Object.keys(known).forEach(function (s) { if (+s !== me.seat && known[s] === 'te') accounted++; });
      if (accounted >= g.pool.te) return 0;
    }
    if (me.identity === 'te') {
      var role = R.mRole(me);
      if (R.otherWinReady(g, me)) return 0;
      if (role === 'heimeigui' && counts.true > 0 && g.deaths.some(function (d) { return d.trueIntel > 0 && d.seat !== me.seat; })) return 0;
      if ((role === 'liujie' || role === 'shanling') && counts.true < 2 || role === 'lifu' && me.flags.nemesis === q.seat) return 0;
      if (KIND[role] === 'kill' && !me._otherKill) {
        if (role === 'huangque' && via === 'huangque') return 0;
        if (role === 'shashou') {
          var employer = R.known(g, me, me.flags.employer);
          if (employer && employer !== 'te' && me.flags.employer !== q.seat) return 0;
        }
        if (['daofeng','guaidao','xiaomage'].indexOf(role) >= 0 && R.killOk(g, me, q) === 1) return 0;
      }
    }
    return chance;
  };
  // ---------- 標準以上：陣營防「等人死」的特工（2026-11-28）----------
  // 使用者：「正常陣營防得了特工嗎？剛剛黑玫瑰的隱藏任務，隊友居然毫不猶豫去打人最後輸了」「可能也要判斷特工的隱藏任務行動」。
  // 量測（標準 2,000 局）：105 局是陣營玩家親手殺人、剛好完成公開角色特工的任務（黑玫瑰、六姐、閃靈、禮服蒙面 74 局）；
  // 殺人當下對那名特工估的機率 4 成低於 0.1。校準（91,706 筆）：R.pTe 估 1% 的人實際 17% 是特工、估 5～20% 的實際 29%——
  // 只看「像不像敵人」，特工偽裝成隊友就幾乎不懷疑。改成人數比例（還沒確定身分的人裡有幾個特工）和原本推理各半。
  R.PTE_W = 0.6;
  R.pTeDef = function (g, me, q) {
    var kn = R.known(g, me, q.seat);
    if (kn) return kn === 'te' ? 1 : 0;
    if (!g.pool.te) return 0;
    if (me.identity === 'te') return R.pTe(g, me, q);
    var unk = 0, kte = 0;
    g.players.forEach(function (p) { if (p === me) return; var k = R.known(g, me, p.seat); if (!k) unk++; else if (k === 'te') kte++; });
    var rem = g.pool.te - kte;
    if (rem <= 0) return 0;
    var p = R.PTE_W * Math.min(1, rem / Math.max(1, unk)) + (1 - R.PTE_W) * R.pTe(g, me, q);
    var ev = g.aiMem[me.seat].teEv && g.aiMem[me.seat].teEv[q.seat];
    if (!ev || p >= 1) return p;
    var odds = p / (1 - p) * Math.pow(2, ev);
    return odds / (1 + odds);
  };
  // 看得到的舉動（2026-11-28，使用者：「可能也要判斷特工的隱藏任務行動」）。量測（專家 1,500 局，h_sig）：
  // 主動收下明牌假情報的人，特工比例是一般的 2～2.75 倍；親手殺人 1.3 倍；其他（收另一色、蓋牌主動收、拒收）幾乎看不出來。
  // 記成以 2 為底的對數勝算，只給 pTeDef（防特工的判斷）用。小白另有自己的紀錄（xiaobaiEvidence），不重複算
  R.TE_EV = { blackUp: 1.3, kill: 0.4 };
  function noteTe(g, me, seat, w) {
    if (seat === me.seat || !AI.std(me) || AI.STD_OFF.teev) return;
    var m = g.aiMem[me.seat], e = m.teEv || (m.teEv = {});
    e[seat] = Math.max(-3, Math.min(3, (e[seat] || 0) + w));
  }
  (function () {
    var prevAcc = AI.obs.accept, prevDeath = AI.obs.death;
    AI.obs.accept = function (g, me, m, d) {
      prevAcc(g, me, m, d);
      var t = g.transit, q = g.players[d.seat];
      if (t && t.card && t.faceUp && !d.forced && t.sender !== d.seat && t.card.color === 'black' && !(q.rolePublic && q.role === 'xiaobai')) noteTe(g, me, d.seat, R.TE_EV.blackUp);
    };
    AI.obs.death = function (g, me, m, d) {
      prevDeath(g, me, m, d);
      if (d.killer != null && d.killer !== d.seat) noteTe(g, me, d.killer, R.TE_EV.kill);
    };
  })();
  function ptd(g, me, q) { return AI.std(me) && !AI.STD_OFF.ptd ? R.pTeDef(g, me, q) : R.pTe(g, me, q); }
  R.ptd = ptd;
  // q 現在死亡，會不會讓公開角色 X（等人死的任務）完成：k＝q 現在的情報
  function watchHit(g, X, q, k) {
    switch (X.role) {
      case 'heimeigui': return k.true >= 1 && g.deaths.some(function (d) { return d.seat !== X.seat && d.trueIntel >= 1; });
      case 'liujie': case 'shanling': return k.true < 2;
      case 'lifu': return X.flags.nemesis === q.seat;
    }
    return false;
  }
  R.watchHit = watchHit;
  // 再給 q n 張假情報（會死）時，替「等人死」的公開角色完成任務的機率（只有標準以上）
  AI.watchRisk = function (g, me, q, n) {
    if (!g.pool.te || !AI.std(me) || AI.STD_OFF.watch || q === me || !q.alive) return 0;
    var k = g.counts(q);
    if (k.black + (n == null ? 1 : n) < 3) return 0;
    if (me.identity === 'te' && me.role && (R.otherWinReady(g, me) || R.deathValue(g, me, q) > 20)) return 0;   // 這人死了我也完成任務：一起贏
    var keep = 1;
    g.players.forEach(function (X) {
      if (X === q || X === me || !X.alive || !X.rolePublic || KIND[X.role] !== 'watch' || !watchHit(g, X, q, k)) return;
      keep *= 1 - ptd(g, me, X);
    });
    return 1 - keep;   // 試過「快湊滿的敵人打折」（0、0.3、1 倍）：量不出差別，不加
  };
  // 浮萍【犧牲】：別人回合任何人成功接收假情報，他都能搶來收。公開的浮萍已有兩張假情報、三張真情報時，
  // 這回合有人收下假情報＝他可以當場完成任務（量測：剩下的「陣營替浮萍殺人」幾乎都是這樣）
  AI.grabRisk = function (g, me, q) {
    if (!g.pool.te || !AI.std(me) || AI.STD_OFF.grab || !g.turn) return 0;
    if (me.identity === 'te' && me.role && R.otherWinReady(g, me)) return 0;
    var keep = 1;
    g.players.forEach(function (X) {
      if (X === me || X === q || !X.alive || !X.rolePublic || X.role !== 'fuping' || g.turn.seat === X.seat) return;
      var k = g.counts(X);
      if (k.black >= 2 && k.true >= 3) keep *= 1 - ptd(g, me, X);
    });
    return 1 - keep;
  };
  // 殺 q 會不會替特工完成任務：q 自己的死亡任務（小白、老鬼、浮萍）＋等人死的公開角色
  AI.killRisk = function (g, me, q, blackCards, via, n) {
    var a = AI.deathMissionRisk(g, me, q, blackCards, via), b = AI.watchRisk(g, me, q, n);
    return 1 - (1 - a) * (1 - b);
  };
  // 特工把假情報送到 q 手上、讓 q 死亡（算特工親手殺死）的價值
  // via＝'huangque'：用黃雀在後殺（黃雀的任務只算這種）
  R.deathValue = function (g, me, q, via) {
    var role = R.mRole(me), kind = KIND[role], kq = mc(g, q);
    if (R.noDeath(me)) return g.deaths.length ? 3 : -70;   // 已經有人死了，任務本來就不可能
    if (role === 'huangque') return via === 'huangque' ? 90 : -5;   // 用一般情報殺掉不算，還少了一個目標
    if (role === 'xiaobai' && !g.deaths.length) return -50;   // 別人先死，小白就不可能是第一個
    if (kind === 'kill') { var p = R.killOk(g, me, q); return p > 0 || !stdA(me, 'awaste') ? p * 90 + 3 : R.STDA.waste; }   // 標準：殺了不算任務的人不加分
    if (role === 'heimeigui') return kq.t >= 1 ? (g.deaths.some(function (d) { return d.seat !== me.seat && d.trueIntel >= 1; }) ? 85 : 30) : 3;
    if (role === 'liujie' || role === 'shanling') return kq.t < 2 ? 85 : 3;
    if (role === 'lifu') return me.flags.nemesis === q.seat ? 85 : 3;
    return 3;
  };
  // 特工用技能直接殺人前看任務：null＝沒有特別理由（照原本判斷）、false＝殺了會毀掉任務、true＝殺了就完成任務
  R.agentKill = function (g, me, X) {
    if (X && AI.killRisk(g, me, X, 1) >= 0.08) return false;
    if (me.identity !== 'te' || !me.role || !X || X === me || mc(g, X).k < 2) return null;
    var dv = R.deathValue(g, me, X);
    return dv < 0 ? false : (dv > 20 ? true : null);
  };
  R.killOk = function (g, me, q) {
    var role = R.mRole(me);
    switch (role) {
      case 'fushe': case 'daili': case 'chuzhang': return 1 - R.pTe(g, me, q);
      case 'daofeng': return g.next(q.seat, 1) === me.seat || g.next(q.seat, -1) === me.seat ? 1 : 0;
      case 'xiaomage': return !g.deckOut ? 1 : 0;
      case 'guaidao': return mc(g, q).t < 3 ? 1 : 0;
      case 'huangque': return 0.1;   // 只有用黃雀在後殺的才算
      case 'shashou': {
        var e = me.flags.employer, ec = e != null ? R.known(g, me, e) : null, qc = R.known(g, me, q.seat);
        if (q.seat === e || !ec) return 0;
        return qc ? (qc !== ec ? 1 : 0) : 0.5;
      }
    }
    return 0;
  };
  // q 收到顏色 c 的真情報，讓某陣營湊滿的威脅（只看公開的情報：存的紅多就像潛伏）
  R.campThreat = function (g, me, q, c) {
    var x = mc(g, q), pt = R.pTe(g, me, q), pr = 1 / (1 + Math.exp(-(x.r - x.b) * 0.9)), kn = R.known(g, me, q.seat);
    if (kn === 'qian') pr = 1; else if (kn === 'jun') pr = 0;   // 知道身分就不用猜：潛伏只會被紅湊滿、軍情只會被藍（2026-11-26）
    var vr = (c === 'red' || c === 'dual') ? pr * (x.r + x.d >= 2 ? 80 : x.r + x.d === 1 ? 6 : 2) : 0;
    var vb = (c === 'blue' || c === 'dual') ? (1 - pr) * (x.b + x.d >= 2 ? 80 : x.b + x.d === 1 ? 6 : 2) : 0;
    return (1 - pt) * Math.max(vr, vb);
  };
  function bcost(k) { return k >= 2 ? 90 : (k === 1 ? 7 : 3); }
  // 標準特工（2026-11-27，使用者：「接著做特工」「避免過度失誤」）：
  // 量測（work/ab_agent.js、agentblunder）：特工非任務死亡大多是「已有兩張假情報時被鎖定逼收」或被技能直接塞假情報；
  // 也會把真情報送到快湊滿的陣營玩家手上（任何陣營獲勝＝特工輸）
  R.STDA = { self2: 16, self1: 4, feed: 1.3, campKill: 55, die0: 15, die1: 30, waste: -2, keepBlk: 0, lgHand: 6, kzy: 15, fpFirst: 0, mzCost: 4, mzLose: 0, lostT: 15 };   // keepBlk：怪盜九九留黑牌，試過 10、25 都變差（黑牌要先送出去把目標推到兩張），0＝不用
  // 他湊滿的威脅：照他面前的顏色猜陣營（公開資訊）
  function campNear(g, me, q) {
    var x = mc(g, q), pr = 1 / (1 + Math.exp(-(x.r - x.b) * 0.9)), kn = R.known(g, me, q.seat);
    if (kn === 'qian') pr = 1; else if (kn === 'jun') pr = 0; else if (kn === 'te') return 0;
    return (1 - R.pTe(g, me, q)) * (pr * (x.r + x.d >= 2 ? 1 : 0) + (1 - pr) * (x.b + x.d >= 2 ? 1 : 0));
  }
  R.agentRecv = function (g, me, q, c) {
    var k = mc(g, q);
    if (q === me) {
      if (c === 'black' && stdA(me, 'adie') && KIND[R.mRole(me)] === 'die') {   // 標準求死型：條件達成就主動收假情報；還沒達成時別先停在兩張（被逼收第三張就白死）
        if (R.deathWins(g, me)) return k.k >= 2 ? 95 : (k.k === 1 ? R.STDA.die1 : R.STDA.die0);
        if (R.mRole(me) === 'laogui') return k.k >= 2 ? -90 : (k.k === 1 ? (me.hand.length >= R.STDA.lgHand ? 4 : -14) : 6);   // 老鬼：第一張照收；第二張要等手牌夠多（停在兩張時手牌少會被鎖定殺死，算白死）
        return k.k >= 2 ? -90 : (k.k === 1 ? -14 : 2);
      }
      // 湊色型不用（2026-11-27 第三批：9 個湊色型關掉平均 +1.0 點，例如老槍 20.3→22.3、貝雷帽 20.9→22.3——太怕假情報就少收了真情報；殺人型、觀察型有沒有都一樣）
      if (c === 'black' && stdA(me, 'aself') && KIND[R.mRole(me)] !== 'collect' && !(k.k >= 2 && R.deathWins(g, me))) return k.k >= 2 ? -90 : -(k.k === 1 ? R.STDA.self2 : R.STDA.self1);   // 標準：別讓自己停在兩張假情報（容易被鎖定、技能殺死）
      if (c === 'black') return k.k >= 2 && R.deathWins(g, me) ? 95 : -bcost(k.k);
      var v = k.t >= 5 ? 85 : (k.t >= 4 ? 8 : 2);   // 六張真情報（雙色只算一張）
      v += R.collectGain(g, me, c);
      if (R.mRole(me) === 'fuping' && k.t === 2) v += 6;
      return v;
    }
    if (c === 'black') {
      if (k.k >= 2) {
        var dq = R.deathValue(g, me, q);
        // 標準殺人型（2026-11-27 第三批）：別人送的情報讓他死不算我的，還少了一個目標（量測：合格目標被別人殺掉的次數是自己殺的 1.6～3 倍）
        if (me._otherKill && dq > 20 && KIND[R.mRole(me)] === 'kill' && stdA(me, 'asteal')) return -R.STDA.lostT;
        return dq;
      }
      if (R.noDeath(me) && !g.deaths.length) return -2;
      // 先把「死了算數」的目標養到兩張假情報，之後才殺得到（M4）
      var dv = R.deathValue(g, me, q, R.mRole(me) === 'huangque' ? 'huangque' : null);
      return dv > 20 ? (k.k === 1 ? 7 : 4) : 1;
    }
    var thr = R.campThreat(g, me, q, c);
    if (stdA(me, 'afeed') && !R.otherWinReady(g, me)) return -thr * R.STDA.feed;   // 標準：更提防把真情報送到快湊滿的人手上
    return R.otherWinReady(g, me) ? thr * 0.6 : -thr * 0.8;
  };
  // 標準特工：快湊滿的陣營玩家，就算殺他不是任務也值得殺（任何陣營獲勝特工都輸）；老槍、鋼鐵特工不能有人死亡除外
  var agentRecvBase = R.agentRecv;
  R.agentRecv = function (g, me, q, c) {
    var v = agentRecvBase(g, me, q, c);
    if (c === 'black' && q !== me && stdA(me, 'akill') && !(R.noDeath(me) && !g.deaths.length) && !R.otherWinReady(g, me)) {
      var k = mc(g, q), near = campNear(g, me, q);
      if (near > 0) v += near * (k.k >= 2 ? R.STDA.campKill : (k.k === 1 ? R.STDA.campKill * 0.15 : 0));
    }
    return v;
  };

  // ---------- 一般玩家對付特工（只用公開資訊：角色卡面、情報數、手牌數、死亡紀錄）----------
  // q 收到顏色 c 的情報，會不會剛好讓某個「可能是特工」的人完成任務；回傳要扣掉的價值
  R.agentRisk = function (g, me, q, c) {
    if (!g.pool.te) return 0;
    var x = mc(g, q), risk = 0, dies = c === 'black' && x.k >= 2;
    var winsCamp = c !== 'black' && (x.r + x.d + (c === 'red' || c === 'dual' ? 1 : 0) >= 3 || x.b + x.d + (c === 'blue' || c === 'dual' ? 1 : 0) >= 3);
    if (c !== 'black' && x.t + 1 >= 6) risk += R.pTe(g, me, q) * 110;   // 任何特工：存有六張真情報（看不到角色也算）
    g.players.forEach(function (X) {
      if (!X.alive || X === me || !X.rolePublic || !X.role || X.role === 'xiangshui' || X.role === 'shashou') return;
      var pt = ptd(g, me, X);
      if (pt < 0.03) return;
      var kind = KIND[X.role], hit = false;
      if (dies) {
        if (X === q) hit = kind === 'die' && R.deathWins(g, q);
        else if (X.role === 'heimeigui') hit = x.t >= 1 && g.deaths.filter(function (d) { return d.seat !== X.seat && d.trueIntel >= 1; }).length >= 1;
        else if (X.role === 'liujie' || X.role === 'shanling') hit = x.t < 2;
        else if (X.role === 'lifu') hit = X.flags.nemesis === q.seat;
        else if (X.role === 'xiaobai') hit = false;
      } else if (c !== 'black' && X === q && kind === 'collect' && X.role !== 'yidianyuan' && X.role !== 'qibai') {
        var y = { r: x.r + (c === 'red' ? 1 : 0), b: x.b + (c === 'blue' ? 1 : 0), d: x.d + (c === 'dual' ? 1 : 0), t: x.t + 1 };
        hit = dist(X.role, x) > 0 && dist(X.role, y) === 0 && !(R.noDeath(X) && g.deaths.length) && !((X.role === 'beileimao' || X.role === 'fuermosi') && g.deckOut);
      } else if (winsCamp && X !== q && (X.role === 'yidianyuan' || X.role === 'qibai')) hit = dist(X.role, mc(g, X)) === 0;   // 有人宣勝時他就搶先獲勝
      if (hit) risk += pt * 110;
    });
    return risk;
  };
  // ---------- 防特工把情報「直達給別人、等對方拒收退回自己」完成任務（2026-11-26 補防範）----------
  // 這份情報退回 S 手上，會不會讓「可能是特工」的 S 完成任務（湊色差一張、六張真情報差一張）。c＝已知顏色，不知道就 null
  R.bounceRisk = function (g, me, S, c) {
    if (!g.pool.te || me.identity === 'te' || S === me || !S.alive) return 0;
    var pt = ptd(g, me, S); if (pt < 0.05) return 0;
    var x = mc(g, S), role = R.vis(g, me, S), p = 0;
    (c ? [c] : ['red', 'blue', 'dual']).forEach(function (cc) {
      if (cc === 'black') return;
      var y = { r: x.r + (cc === 'red' ? 1 : 0), b: x.b + (cc === 'blue' ? 1 : 0), d: x.d + (cc === 'dual' ? 1 : 0), t: x.t + 1 };
      var done = y.t >= 6;
      if (role && KIND[role] === 'collect' && role !== 'yidianyuan' && role !== 'qibai' && dist(role, x) > 0 && dist(role, y) === 0 &&
        !(R.noDeath(S) && g.deaths.length) && !((role === 'beileimao' || role === 'fuermosi') && g.deckOut)) done = true;
      if (done) p = Math.max(p, c ? 1 : 0.7);   // 顏色不知道：他故意直達給我，多半就是他要的那張
    });
    return pt * p * 110;
  };
  var baseEvU = AI.evUnknown;
  AI.evUnknown = function (g, me, t) {   // 蓋著的情報：拒收會退回（直達一定、密電要大家都拒收）到可能差一張的特工手上，拒收的價值扣掉
    var e = baseEvU(g, me, t);
    // 標準特工（2026-11-27）：收下的價值改用自己的任務估值（新手沿用陣營公式：固定的假情報代價，不看任務——求死型想要假情報、湊色型想要特定顏色都沒算進去）
    if (me.identity === 'te' && me.role && stdA(me, 'aarrive') && R.mRole(me) !== 'laogui' && R.mRole(me) !== 'fuping') {   // 老鬼（死時要五張手牌）、浮萍（死時要三張真情報）照原本的判斷：用任務估值反而變差（老鬼 13%→10～12%、浮萍約 24%→19%：條件還沒達成就太早收假情報）
      var pb = e.pBlack, vt = (R.agentRecv(g, me, me, 'red') + R.agentRecv(g, me, me, 'blue')) / 2;
      return Object.assign({}, e, { accept: pb * R.agentRecv(g, me, me, 'black') + (1 - pb) * vt });
    }
    if (me.identity === 'te' || !g.pool.te) return e;
    var risk = R.bounceRisk(g, me, g.players[t.sender], null) * (t.mode === 'zhi' ? 1 : 0.25);
    return risk > 0 ? Object.assign({}, e, { reject: e.reject - risk }) : e;
  };
  var baseArriveB = AI.arrive;
  AI.arrive = function (g, me, req) {   // 知道顏色的真情報：直達拒收會退回可能差一張的特工，就自己收下（真情報收了不會死）
    var r = baseArriveB(g, me, req), t = g.transit, c = AI.knownColor(g, me);
    if (r && r.type === 'reject' && me.identity !== 'te' && c && c !== 'black' && t && t.mode === 'zhi' && R.bounceRisk(g, me, g.players[t.sender], c) > 30) return { type: 'accept' };
    return r;
  };
  // ---------- 接到電腦的判斷 ----------
  var baseRecv = AI.recvVal, basePickBurn = AI.pickBurn;
  AI.recvVal = function (g, me, q, c) {
    if (c === 'black' && q !== me) {
      var black = g.counts(q).black, risk = AI.killRisk(g, me, q, 3, null, 1);
      if (risk >= 0.08) return -(black >= 2 ? 120 : black === 1 ? 18 : 6) * (1 + risk);
    }
    var grab = c === 'black' ? AI.grabRisk(g, me, q) * 120 : 0;
    if (me.identity === 'te' && me.role) return R.agentRecv(g, me, q, c) - grab;
    var v = baseRecv(g, me, q, c) - grab;
    if (q === me && me.role === 'shashou' && S.CAMP_COLOR[me.identity] && c !== 'black' && c !== 'dual' && c !== S.CAMP_COLOR[me.identity]) v += 3;   // 職業殺手：敵方顏色的真情報＝暗殺的燒毀資源，也擋敵人
    if (q !== me && c !== 'black' && me.role === 'xiangshui' && R.otherWinReady(g, me)) {
      // 軍情／潛伏的致命香水蓋著七百或譯電員、已備妥：敵方湊滿＝攔下單獨獲勝，不用再擋（2026-11-26）
      var k = mc(g, q), en = me.identity === 'jun' ? 'red' : 'blue', ke = en === 'red' ? k.r : k.b;
      if ((c === en || c === 'dual') && ke + k.d >= 2) v = Math.max(v, 0) + 60 * (1 - AI.pAlly(g, me, q.seat));
    }
    var risk = R.agentRisk(g, me, q, c);
    return v - (AI.expert(me) && c !== 'black' ? 2.5 : 1) * risk;
  };
  // 黑玫瑰翻開後沒有真情報可燒：自己收到真情報＝回合結束不必棄兩張手牌（凋零），當成保命
  AI.STD.dlTrue = 40;   // 試過 15、80：差不多。另試過「別人回合不為別人的事花手牌」（手牌 1～3 張以下）：凋零死亡 96→90～93、勝場不變，不加
  var recvDl = AI.recvVal;
  AI.recvVal = function (g, me, q, c) {
    var v = recvDl(g, me, q, c);
    if (q === me && c !== 'black' && R.diaolingRisk(g, me)) v += AI.STD.dlTrue;
    return v;
  };
  AI.pickBurn = function (g, me, intels) {
    if (me.identity !== 'te' || !me.role) return basePickBurn(g, me, intels);
    var best = null;
    intels.forEach(function (x) {
      var o = g.players[x.seat], bc = mc(g, o).k, v;
      if (o === me) v = R.deathWins(g, me) ? -20 : (bc >= 2 ? 10 : 3.5);
      else if (R.noDeath(me)) v = bc >= 2 ? 12 : 1;   // 老槍、鋼鐵特工：不能有人死亡
      else v = bc >= 2 ? -R.deathValue(g, me, o) / 8 : -1;
      if (!best || v > best.val) best = { val: v, intel: x };
    });
    return best;
  };
  // 暗殺威脅（2026-11-26）：自己已有兩張假情報、場上有還能暗殺我的敵對職業殺手時，燒掉自己的假情報更優先
  var prevPickBurn = AI.pickBurn;
  AI.pickBurn = function (g, me, intels) {
    var b = prevPickBurn(g, me, intels);
    intels.forEach(function (x) {
      var q = g.players[x.seat], risk = AI.killRisk(g, me, q, 1);
      if (risk >= 0.08) {
        var value = 8 + 14 * risk;
        if (!b || value > b.val) b = { val: value, intel: x };
      }
    });
    if (mc(g, me).k < 2 || (me.identity === 'te' && me.role && R.deathWins(g, me))) return b;
    var th = R.killThreat(g, me);   // 暗殺之外，也算笑裡藏刀、黃雀在後、致命一擊、血染
    if (th > 0.3) intels.forEach(function (x) { if (x.seat === me.seat) { var v = 10 + 8 * th; if (!b || v > b.val) b = { val: v, intel: x }; } });
    return b;
  };
  var baseKill = R.killTarget;
  R.killTarget = function (g, me, seats, via) {
    seats = (seats || R.otherSeats(g, me)).filter(function (s) {
      return AI.killRisk(g, me, g.players[s], 1, via) < 0.08;
    });
    if (me.identity !== 'te' || !me.role) return baseKill(g, me, seats);
    var best = null;
    (seats || R.otherSeats(g, me)).forEach(function (s) {
      var q = g.players[s];
      if (s === me.seat || !q.alive || mc(g, q).k < 2) return;
      var v = R.deathValue(g, me, q, via);
      if (v > 20 && (!best || v > best.v)) best = { seat: s, v: v };
    });
    return best ? best.seat : null;
  };
  // 標準怪盜九九（2026-11-27）：帽子戲法要有黑牌才殺得到人（量測：合格目標正在收情報 575 次，手上有兩張以上黑牌只有 31 次）——
  // 手上黑牌不到三張時，傳情報優先用別的牌（分數差不多才換）
  var planBase = AI.planIntel;
  AI.planIntel = function (g, me, opts, locked, knows) {
    if (me.identity === 'te' && R.mRole(me) === 'laogui' && stdA(me, 'alaogui') && !me._lgPlan) {   // 老鬼：傳回自己手上時，手牌已經少了傳出的那張
      me._lgPlan = true;
      try { return AI.planIntel(g, me, opts, locked, knows); } finally { me._lgPlan = false; }
    }
    var best = planBase(g, me, opts, locked, knows);
    if (!best || me.identity !== 'te' || R.mRole(me) !== 'guaidao' || !stdA(me, 'akeepblk')) return best;
    var bc = me.hand.filter(function (c) { return c.color === 'black'; }).length, card = AI.card(g, me, best.cardId);
    if (!card || card.color !== 'black' || bc > 2) return best;
    var alt = planBase(g, me, opts.filter(function (o) { var c = AI.card(g, me, o.cardId); return c && c.color !== 'black'; }), locked, knows);
    return alt && alt.score > best.score - R.STDA.keepBlk ? alt : best;
  };
  var agentArrive = AI.arrive;
  AI.arrive = function (g, me, req) {
    if (me.identity === 'te' && me.role && R.deathWins(g, me)) {   // 求死型：條件到了就收下任何情報
      var c = AI.knownColor(g, me);
      if (c == null || c === 'black') return { type: 'accept' };
    }
    // 標準特工（2026-11-27）：轉移殺人——情報到我面前、有人已有兩張假情報而且他死了算我的任務：轉給他（用轉移的人才算親手殺的）。
    // 原本特工把每個人都當敵人，轉移的對象等於隨便挑（座位最前面的那個）
    if (me.identity === 'te' && me.role && stdA(me, 'akzy')) {
      var zy = req.uses.filter(function (u) { return u.name === 'zhuanyi'; })[0], kt = zy ? R.killTarget(g, me, zy.targets) : null;
      if (kt != null) {
        var kc = AI.knownColor(g, me), Q = g.players[kt], dv = R.deathValue(g, me, Q);
        var pb = kc ? (kc === 'black' ? 1 : 0) : AI.evUnknown(g, me, g.transit).pBlack;
        var vt = (AI.recvVal(g, me, Q, 'red') + AI.recvVal(g, me, Q, 'blue')) / 2;
        if (pb > 0.35 && pb * dv + (1 - pb) * vt > R.STDA.kzy) return { type: 'use', cardId: zy.cardId, target: kt };
      }
    }
    return agentArrive(g, me, req);
  };
  var agentAsk = AI.ask;
  AI.ask = function (g, me, req) {
    if (me.identity === 'te' && me.role) me.agentCol = R.agentCol(g, me);   // 每次決定前更新偽裝顏色
    return agentAsk(g, me, req);
  };

})(FS);
