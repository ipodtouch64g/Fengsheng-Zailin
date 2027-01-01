// 風聲再臨 單機同人版：電腦玩家（M1 泛用 AI，軍情／潛伏通用）。
// 原則：只用它看得到的資訊——公開事件、自己的手牌、自己親眼看過的牌與身分。不讀別人的身分、手牌或蓋著的情報。
var FS = globalThis.FS || (globalThis.FS = {});
(function (S) {
  'use strict';
  var AI = S.AI = {};
  function sig(x) { return 1 / (1 + Math.exp(-x)); }
  function clamp(x, a, b) { return x < a ? a : (x > b ? b : x); }
  function myCol(me) { return S.CAMP_COLOR[me.identity] || me.agentCol || 'red'; }   // 特工沒有陣營顏色：用偽裝的顏色（roles.js 每次決定前更新）
  function enCol(me) { return myCol(me) === 'red' ? 'blue' : 'red'; }
  // 再拿一張自己陣營顏色的價值（已有 k 張）、再拿一張假情報的代價
  // 某陣營的人再收到一張自己陣營色的價值（k＝他已有幾張，含雙色）：[0→1, 1→2, 2→3 湊滿]。敵人拿到就是負的這麼多
  // 2026-11-26 估值修正（使用者：「接著修估值」）：舊值 [3, 6, 80] 把敵人拿第 1、2 張看得太輕（會為了留功能牌傳出敵方顏色）。
  // work/ab_ownval.js 兩邊對打：10,30,80 對舊值勝 67～68%；15,30,80 對 10,30,80 再勝約 52%（兩批種子、有無角色都一樣）
  AI.OWNVAL = [15, 30, 80];
  function ownVal(k) { var t = AI.OWNVAL; return k >= 2 ? t[2] : (k === 1 ? t[1] : t[0]); }
  // 某人再收到一張假情報的代價（k＝他已有幾張）：[第 1 張, 第 2 張, 第 3 張＝死亡]
  AI.BLACKCOST = [3, 7, 90];
  function blackCost(k) { var t = AI.BLACKCOST; return k >= 2 ? t[2] : (k === 1 ? t[1] : t[0]); }
  // 電腦難度（使用者 2026-11-27）：新手＝原本的電腦（一行都不改）；標準＝加強攻防與判斷，一樣不作弊。
  // 玩家的 aiLevel 沒設定時一律當新手，所以既有的測試與量測工具不受影響
  AI.expert = function (me) { return me.aiLevel === 'expert'; };
  AI.std = function (me) { return me.aiLevel === 'standard' || AI.expert(me); };
  AI.card = function (g, me, id) { return g.findUsable ? g.findUsable(me, id) : g.findHand(me, id); };   // 包含就計可用的情報
  AI.FUNC = { shipo: 6, jimi: 6, suoding: 5.5, zhuanyi: 5.5, jiehuo: 5, shaohui: 5, diaohu: 4.5, zengyuan: 4, lijian: 4, weixian: 4, diaobao: 3.5, poyi: 3.5, mimi: 3, shitan: 3, gongkai: 2 };

  // ---------- 記憶與推理 ----------
  AI.attach = function (g) {
    g.aiMem = g.players.map(function (p) { return AI.newMem(g, p); });
    g.on(function (type, d) { AI.observe(g, type, d); });
  };
  AI.newMem = function (g, p) {
    var total = 0; Object.keys(g.pool).forEach(function (k) { total += g.pool[k]; });
    var cnt = g.pool[p.identity] || 0;
    var pa = total > 1 ? (cnt - 1) / (total - 1) : 0;
    var paSafe = clamp(pa, 0.001, 0.999);
    var l0 = Math.log(paSafe / (1 - paSafe));
    var sure = {};
    if (p.identity !== 'te' && cnt <= 1) {
      g.players.forEach(function (q) { if (q.seat !== p.seat) sure[q.seat] = false; });
    }
    return { L: g.players.map(function () { return l0; }), sure: sure, once: { turn: -1, map: {} }, intent: null, ver: 0 };
  };
  // me 認為 seat 是自己人的機率
  AI.pAlly = function (g, me, seat) {
    if (seat === me.seat) return 1;
    if (me.identity === 'te') return 0.1;   // 特工沒有隊友（同時宣勝的特工才一起贏）
    var m = g.aiMem[me.seat];
    if (m.sure[seat] != null) return m.sure[seat] ? 1 : 0;
    var W = AI.wOf(me);
    if (W.norm) return sig(m.L[seat] + W.norm * normC(g, me, m));   // 標準：全部人的猜測加起來要符合隊友人數
    return sig(m.L[seat]);
  };
  // 標準（2026-11-27）：身分牌張數決定我有幾個隊友（4 人 2 對 2＝其他三人裡剛好一個隊友）。各人的猜測整體平移，讓加起來等於該有的隊友數。
  // 只用公開的身分牌張數與自己的推理。m.ver＝推理有變動就加一，平移量照版本快取
  function normC(g, me, m) {
    if (m.normVer === m.ver && m.normC != null) return m.normC;
    var total = 0; Object.keys(g.pool).forEach(function (k) { total += g.pool[k]; });
    var n = g.players.length, target = (g.pool[me.identity] - 1) * (n - 1) / Math.max(1, total - 1), U = [];
    g.players.forEach(function (q) { if (q === me) return; if (m.sure[q.seat] === true) target -= 1; else if (m.sure[q.seat] == null) U.push(m.L[q.seat]); });
    var c = 0;
    if (U.length) {
      target = clamp(target, 0.05, U.length - 0.05);
      var lo = -12, hi = 12;
      for (var it = 0; it < 30; it++) {
        c = (lo + hi) / 2;
        var sum = 0; for (var i = 0; i < U.length; i++) sum += sig(U[i] + c);
        if (sum > target) hi = c; else lo = c;
      }
    }
    m.normVer = m.ver; m.normC = c;
    return c;
  }
  function settle(g, me, m) {   // 用身分牌張數排除
    var total = 0; Object.keys(g.pool).forEach(function (k) { total += g.pool[k]; });
    var maxA = g.pool[me.identity] - 1, maxF = total - g.pool[me.identity], a = 0, f = 0, unk = [];
    g.players.forEach(function (q) {
      if (q.seat === me.seat) return;
      if (m.sure[q.seat] === true) a++; else if (m.sure[q.seat] === false) f++; else unk.push(q.seat);
    });
    if (a >= maxA) unk.forEach(function (s) { m.sure[s] = false; });
    else if (f >= maxF) unk.forEach(function (s) { m.sure[s] = true; });
    m.ver = (m.ver || 0) + 1;
  }
  // 攻擊的依據（使用者 2026-11-24：「可以懷疑，但還不構成攻擊的依據」）：
  // 指名對某人做壞事（鎖定、危險情報、公開文本、指名塞假情報、轉移／調包假情報、離間過去、抽他的手牌）之前，
  // 要有約八成把握他是敵人；開局完全沒線索時的機率（例如 7 人局 1/3）不算。門檻＝min(0.2, 開局機率×0.6)。
  AI.attackP = function (g, me) {
    if (me.identity === 'te') return 0.2;   // 特工沒有隊友，pAlly 固定 0.1
    var total = 0; Object.keys(g.pool).forEach(function (k) { total += g.pool[k]; });
    return Math.min(0.2, (g.pool[me.identity] - 1) / (total - 1) * 0.6);
  };
  AI.foe = function (g, me, seat) { return seat !== me.seat && AI.pAlly(g, me, seat) <= AI.attackP(g, me) + 1e-9; };
  // 對某人做壞事的價值係數：確定是敵人＝1，在門檻上＝0，再像自己人就是負的（打錯自己人的代價放大）
  // 致命的一擊（第三張假情報、技能殺人）要更有把握（2026-11-29，使用者：血染誤殺隊友）：門檻乘 AI.STD.killMargin（1＝和一般攻擊一樣，只有標準以上）
  AI.killTh = function (g, me) { return AI.attackP(g, me) * (AI.std(me) && !AI.STD_OFF.killMargin ? AI.STD.killMargin : 1); };
  AI.killHostile = function (g, me, pa) {
    var th = AI.killTh(g, me);
    return th <= 0 ? 1 - pa : (1 - pa) - pa * (1 - th) / th;
  };
  AI.hostile = function (g, me, pa) {
    var th = AI.attackP(g, me);
    return th <= 0 ? 1 - pa : (1 - pa) - pa * (1 - th) / th;
  };
  function setSure(g, me, m, seat, identity) {
    if (seat === me.seat) return;
    var was = m.sure[seat] == null ? null : m.sure[seat];
    m.sure[seat] = identity === me.identity; m.ver = (m.ver || 0) + 1;
    if (was == null) replay(g, me, m, seat);
    settle(g, me, m);
  }
  // 身分確定（死亡公開、試探、翻開）後，把以前跟他有關的事重新算一次：當時看不出他是敵是友，影響打了折扣，
  // 現在照確定的身分補上差額（2026-11-26：死亡公開後重新評估曾攻擊、救援、協助、阻擋他的人；仍是加權證據，不會一次就定案）
  function replay(g, me, m, seat) {
    if (!m.hist) return;
    var pNow = m.sure[seat] ? 1 : 0;
    m.hist.forEach(function (h) {
      var other = h.A === seat ? h.B : h.B === seat ? h.A : null;
      if (other == null || other === me.seat) return;
      var pThen = h.A === seat ? h.pa : h.pb;
      bump(g, me, m, other, h.w * ((2 * pNow - 1) - (2 * pThen - 1)));
      if (h.A === seat) h.pa = pNow; else h.pb = pNow;
    });
  }
  function bump(g, me, m, seat, w) { if (seat === me.seat || m.sure[seat] != null) return; m.L[seat] = clamp(m.L[seat] + w, -5, 5); m.ver = (m.ver || 0) + 1; }
  // A 對 B 做了友善（w>0）或敵對（w<0）的事
  function rel(g, me, m, A, B, w) {
    if (A === B || A === me.seat || A == null || B == null) return;
    if (B === me.seat) { bump(g, me, m, A, w); return; }
    var pa = AI.pAlly(g, me, A), pb = AI.pAlly(g, me, B);
    bump(g, me, m, A, w * (2 * pb - 1)); bump(g, me, m, B, w * (2 * pa - 1));
    (m.hist || (m.hist = [])).push({ A: A, B: B, w: w, pa: pa, pb: pb });   // 留給 replay：之後有人身分確定時重新評估
    if (m.hist.length > 400) m.hist.shift();
  }
  // seat 的行為顯示他偏向 color 那一邊
  function campEv(g, me, m, seat, color, w) {
    if (color !== 'red' && color !== 'blue') return;
    bump(g, me, m, seat, color === myCol(me) ? w : -w);
  }
  // 推理用的證據權重。新手＝原本的數字（一個都不改）；標準＝AI.WSTD（work/infercal.js 用實際對局校正，2026-11-27），
  // 另外加了新手沒用的公開線索（鎖定、調虎離山、截獲時看得到的顏色）。權重 0＝不用這條線索
  AI.W = { sendColor: 0.8, choiceBase: 0.45, choiceSlope: 0.12, aimedBlack: -2.2, xferBlack: -1.4, looseBlack: -0.5, aimedTrue: 1.0, takeFaceUp: 0.5, rejectFaceUp: -0.6,
    burnBlack: 2.0, burnTrue: -1.6, weixian: -0.6, negate: -0.7, swapColor: 0.8, swapBlack: -1.8, intercept: -0.3, gongkaiBump: 1.3,
    lock: 0, divertBlack: 0, divertTrue: 0, divertHidden: 0, interceptColor: 0, norm: 0, acceptAimed: 0, rejectAimed: 0, mimiColor: 0 };
  // 標準：work/infercal.js 在新手 300 局（4／5／6／8 人）上校正（2026-11-27）：Brier 0.163→0.134、猜對 76.2%→78.9%。
  // 傳出的顏色是很強的線索（原本低估約 4 倍）；自願收下翻開的真情報幾乎沒有參考價值（潛伏也會防守收藍）；新加：調虎離山擋掉看得到的真情報
  AI.WSTD = Object.assign({}, AI.W, { sendColor: 1.6, choiceBase: 0.9, choiceSlope: 0.24, looseBlack: -1, aimedTrue: 0.5, takeFaceUp: 0, burnBlack: 4, weixian: -1.2, negate: -1.4, divertTrue: 1.5,
    rejectAimed: -0.6, mimiColor: 4, dumpAlly: 1.6, dumpRel: 1.0, sendToward: 0.5 });   // dumpAlly／dumpRel：丟色給隊友（2026-11-29，只有標準以上）   // 第二批：秘密下達生效後傳出的顏色＝下暗號的人要的顏色（電腦一律下自己顏色，校正最佳是 8；真人可能故意下別的，取 4）
  AI.wOf = function (me) { return AI.std(me) && !AI.STD_OFF.infer ? AI.WSTD : AI.W; };
  // 標準以上（2026-11-29，使用者：「好，繼續」讓電腦看懂其他真人打法）：傳出顏色 c 的證據要看「第一站是誰」——
  // 第一站（直達＝目標；密電、文本＝傳出方向的下一位）在我看來是 c 色的敵方，這張比較像是丟給他當隊友（真人常這樣避免情報外流），
  // 傳出的人反而不是 c 色陣營：證據打折，把握夠時反過來。W.sendToward＝0 就是原本的算法
  function towardK(g, me, x, A, c, W) {
    if (!W.sendToward || me.identity === 'te' || (c !== 'red' && c !== 'blue') || x.transferBy != null || x.interceptBy != null) return 1;
    var F = x.mode === 'zhi' ? x.zhiTarget : (x.dir0 ? g.next(A, x.dir0) : null);
    if (F == null || F === A) return 1;
    var pa = F === me.seat ? 1 : AI.pAlly(g, me, F), q = myCol(me) === c ? pa : 1 - pa;   // q＝我認為第一站是 c 色陣營的機率
    if (q >= 0.5) return 1;
    return 1 - W.sendToward * (0.5 - q) * 4 * (x.mode === 'zhi' ? 1 : 0.6);
  }
  AI.obs = {
    receive: function (g, me, m, d) {
      var W = AI.wOf(me), c = d.card.color, x = d.ctx, X = d.seat;
      if (x.sacrifice != null) { if (c === 'black') rel(g, me, m, X, x.sacrifice, 1.6); return; }   // 犧牲：替他擋下假情報
      var A = x.swapBy != null ? x.swapBy : x.sender;   // 決定這張牌內容的人
      // 傳出什麼顏色只是弱證據：手上可能剛好沒有自己的顏色（使用者 2026-11-24：沒有藍情報只好傳紅）。
      // 手牌越少越可能是沒得選；傳回自己手上被迫收下也不多算
      var choice = W.choiceBase + W.choiceSlope * Math.min(4, g.players[A].hand.length);
      // 標準以上：丟色給隊友（使用者 2026-11-29：赤狐先直達藍情報給我，我看出他是同陣營，才把紅情報往他那邊傳、避免外流；他卻當我是潛伏，用血染殺了我）。
      // F 先前直達某色真情報給 A、A 自願收下；現在 A 傳出相反顏色，第一站正好是 F（直達給 F，或密電、文本往 F 那邊傳）＝A 把這張丟給他當隊友的 F：
      // A 是 F 那一色的，不是這張牌顏色的陣營
      var dumpTo = null;
      if (W.dumpAlly && x.swapBy == null && x.transferBy == null && x.interceptBy == null && !x.constrained && (c === 'red' || c === 'blue') && m.aimTrue) {
        var F = x.mode === 'zhi' ? x.zhiTarget : (x.dir0 ? g.next(A, x.dir0) : null), gave = F != null && F !== A ? m.aimTrue[F + '>' + A] : null;
        if ((gave === 'red' || gave === 'blue') && gave !== c) dumpTo = { F: F, color: gave };
      }
      if (dumpTo) { campEv(g, me, m, A, dumpTo.color, (x.mode === 'zhi' ? W.dumpAlly : W.dumpAlly * 0.7) * choice); rel(g, me, m, A, dumpTo.F, W.dumpRel); }
      else if (!x.constrained || x.swapBy != null) campEv(g, me, m, A, c, W.sendColor * choice * towardK(g, me, x, A, c, W));
      var aimer = x.transferBy != null ? x.transferBy : A;
      var aimed = x.transferBy != null || (x.swapBy == null && !x.returned && ((x.mode === 'zhi' && x.zhiTarget === X && x.interceptBy == null) || x.locked));
      if (X !== aimer) {
        if (c === 'black') rel(g, me, m, aimer, X, aimed ? (x.transferBy != null && !x.wasFaceUp ? W.xferBlack : W.aimedBlack) : W.looseBlack);
        else if (aimed) rel(g, me, m, aimer, X, W.aimedTrue);
        // 記下「誰直達了什麼顏色的真情報給誰，而且對方自願收下」（丟色給隊友的判斷用）
        if (W.dumpAlly && aimed && !x.locked && !x.forced && x.transferBy == null && (c === 'red' || c === 'blue')) (m.aimTrue || (m.aimTrue = {}))[aimer + '>' + X] = c;
      }
      if (x.wasFaceUp && !x.forced) campEv(g, me, m, X, c, W.takeFaceUp * (AI.recvEvScale ? AI.recvEvScale(g, me, X) : 1));   // 自願收下面朝上的真情報
      // 標準：被秘密下達逼著傳出的牌，顏色＝下暗號的人要的顏色（誰下的暗號、有沒有生效都是公開的；暗號對照只有雙方看得到，這裡不讀）
      if (W.mimiColor && x.constrained && x.swapBy == null && m.mimiBy && m.mimiBy.sender === x.sender && m.mimiBy.turn === g.turnNo) campEv(g, me, m, m.mimiBy.user, c, W.mimiColor);
    },
    // 標準：別人指名直達給他的蓋牌，他收不收＝他信不信任傳出者
    accept: function (g, me, m, d) {
      var W = AI.wOf(me), t = g.transit; if (!W.acceptAimed || d.forced || !t) return;
      if (!t.faceUp && t.mode === 'zhi' && t.target === d.seat && t.transferBy == null && t.interceptBy == null && t.sender !== d.seat) rel(g, me, m, d.seat, t.sender, W.acceptAimed);
    },
    mimiResult: function (g, me, m, d) {   // 只讀公開的部分：誰下的、對誰、有沒有生效（不讀暗號顏色）
      if (!AI.wOf(me).mimiColor) return;
      if (d.has && !d.void && !d.skillFirst) m.mimiBy = { user: d.entry.user, sender: d.sender, turn: g.turnNo };   // 被緊急下達蓋過的暗號：傳出的牌不是照暗號，不拿來推理
    },
    reject: function (g, me, m, d) {
      var t = g.transit, W = AI.wOf(me);
      if (t && t.faceUp && t.card) campEv(g, me, m, d.seat, t.card.color, W.rejectFaceUp);
      else if (W.rejectAimed && t && t.mode === 'zhi' && t.target === d.seat && t.transferBy == null && t.interceptBy == null && t.sender !== d.seat) rel(g, me, m, d.seat, t.sender, W.rejectAimed);   // 標準：拒收指名給他的直達
    },
    burn: function (g, me, m, d) { var W = AI.wOf(me); rel(g, me, m, d.by, d.seat, d.card && d.card.color !== 'black' ? W.burnTrue : W.burnBlack); },   // 燒假情報＝幫他；燒真情報（狙擊、計中計）＝害他
    used: function (g, me, m, d) { var e = d.entry; if (!e.negated && e.name === 'weixian') rel(g, me, m, e.user, e.target, AI.wOf(me).weixian); },
    negate: function (g, me, m, d) { rel(g, me, m, d.by.user, d.entry.user, AI.wOf(me).negate); },
    swap: function (g, me, m, d) {
      var W = AI.wOf(me);
      campEv(g, me, m, d.sender, d.old.color, W.swapColor);   // 被換下的原情報進棄牌堆，大家都看得到
      if (d.card.color === 'black') rel(g, me, m, d.by, d.sender, W.swapBlack);
    },
    intercept: function (g, me, m, d) {
      var W = AI.wOf(me); rel(g, me, m, d.by, d.from, W.intercept);
      if (W.interceptColor) { var c = AI.knownColor(g, me); if (c) campEv(g, me, m, d.by, c, W.interceptColor); }   // 標準：看得到顏色時，搶的人想要這個顏色
    },
    // 標準才用的公開線索（新手權重 0）
    lock: function (g, me, m, d) { var W = AI.wOf(me); if (W.lock) rel(g, me, m, d.by, d.seat, W.lock); },
    divert: function (g, me, m, d) {
      var W = AI.wOf(me); if (!W.divertBlack && !W.divertTrue && !W.divertHidden) return;
      var c = AI.knownColor(g, me);   // 只用自己看得到的顏色
      if (c === 'black') rel(g, me, m, d.by, d.seat, W.divertBlack);   // 替他擋掉假情報＝幫他
      else if (c) { campEv(g, me, m, d.by, c, -W.divertTrue); rel(g, me, m, d.by, d.seat, -W.divertTrue * 0.5); }   // 擋掉真情報：不想讓他拿到這個顏色
      else rel(g, me, m, d.by, d.seat, W.divertHidden);
    },
    gongkaiResult: function (g, me, m, d) {
      var v = d.card.v;
      if (d.seat === me.seat || g.camps.indexOf(v.forced) < 0) return;
      if (d.act !== v.act) {   // 做了另一個動作：一定不是被強制的那個身分
        var other = g.camps.filter(function (k) { return k !== v.forced; });
        if (other.length === 1) setSure(g, me, m, d.seat, other[0]);
        else if (v.forced === me.identity && me.identity !== 'te') {
          var was = m.sure[d.seat] == null ? null : m.sure[d.seat];
          m.sure[d.seat] = false; m.ver = (m.ver || 0) + 1;
          if (was == null) replay(g, me, m, d.seat);
          settle(g, me, m);
        }
      } else { var gb = AI.wOf(me).gongkaiBump; bump(g, me, m, d.seat, v.forced === me.identity ? gb : -gb); }
    },
    learn: function (g, me, m, d) { if (d.seat === me.seat) setSure(g, me, m, d.about, d.identity); },
    death: function (g, me, m, d) { if (d.identity) setSure(g, me, m, d.seat, d.identity); },   // 城府：老鬼死亡可以不公開身分
    identity: function (g, me, m, d) { setSure(g, me, m, d.seat, d.identity); }   // 翻開身分（成仁取義、真相）
  };
  AI.observe = function (g, type, d) {
    var H = AI.obs[type];
    if (!H || !g.aiMem) return;
    g.players.forEach(function (me) { if (me.alive) H(g, me, g.aiMem[me.seat], d); });
  };
  // 同一回合同一件事只擲一次骰（避免反覆詢問時重擲）
  function once(g, me, key, prob) {
    var o = g.aiMem[me.seat].once;
    if (o.turn !== g.turnNo) { o.turn = g.turnNo; o.map = {}; }
    if (o.map[key] == null) o.map[key] = g.rand() < prob;
    return o.map[key];
  }
  function mine(g, me, seat) { return seat === me.seat ? 1 : AI.pAlly(g, me, seat); }

  // ---------- 估值 ----------
  // q 收到顏色 c 的情報，對 me 這一邊的期望價值
  AI.recvVal = function (g, me, q, c) {
    var col = myCol(me), en = enCol(me), pa = mine(g, me, q.seat), k = g.counts(q);
    if (c === 'black') {
      var thr = 0;
      if (stdOn(me, 'threat') && k.black >= 1) {   // 標準：死掉的人面前的情報都作廢——殺掉快湊滿的敵人更值，快湊滿的自己人被殺損失更大
        var kc = k[col] + k.dual, ke = k[en] + k.dual, w = k.black >= 2 ? 1 : 0.25;
        var tv = function (n) { return n >= 2 ? AI.STD.threat2 : (n === 1 ? AI.STD.threat1 : 0); };
        thr = w * ((q === me ? 0 : (1 - pa) * tv(ke)) - pa * tv(kc));
      }
      if (q === me) return -blackCost(k.black) + thr;
      var bv = (k.black >= 2 ? AI.killHostile(g, me, pa) : AI.hostile(g, me, pa)) * blackCost(k.black) * 0.8 + thr;   // 塞假情報給沒把握的人＝可能打到自己人；致命的那張要更有把握（AI.killHostile）
      // 有特工的局：把人推到兩張假情報，就是替特工製造殺人、等人死的機會（2026-11-26 補防範）
      if (k.black === 1 && g.pool && g.pool.te) bv -= AI.EXPOSE;
      return bv;
    }
    var v = 0;
    var enemy = 1 - pa, finish = 0;
    if (AI.expert(me) && me.identity !== 'te') {
      finish = 120;
      if (q !== me && S.R && g.pool.te) enemy = Math.max(0, enemy - S.R.pTe(g, me, q));
    }
    if (c === col || c === 'dual') v += pa * (ownVal(k[col] + k.dual) + (k[col] + k.dual >= 2 ? finish : 0));
    if (c === en || c === 'dual') v -= enemy * (ownVal(k[en] + k.dual) + (k[en] + k.dual >= 2 ? finish : 0));
    if (c === col) v -= (1 - pa);
    return v;
  };
  // 蓋著的情報是 我方色／敵方色／假 的機率：A＝傳出者是自己人、F＝傳出者是敵人
  var DIST = {
    aimed: { A: { own: 0.72, en: 0.2, black: 0.08 }, F: { own: 0.08, en: 0.32, black: 0.6 } },   // 直達，指名給我
    zhi: { A: { own: 0.55, en: 0.2, black: 0.25 }, F: { own: 0.12, en: 0.5, black: 0.38 } },     // 直達，本來不是給我的
    mi: { A: { own: 0.5, en: 0.15, black: 0.35 }, F: { own: 0.1, en: 0.5, black: 0.4 } }         // 密電，一路傳過來
  };
  // 標準用的分布：用新手 800 局實際量到的（2026-11-27；直達給別人的樣本少，取量測與舊假設的中間）
  var DIST_STD = {
    aimed: { A: { own: 0.76, en: 0.18, black: 0.06 }, F: { own: 0.22, en: 0.29, black: 0.49 } },
    zhi: { A: { own: 0.52, en: 0.15, black: 0.33 }, F: { own: 0.22, en: 0.48, black: 0.3 } },
    mi: { A: { own: 0.62, en: 0.18, black: 0.2 }, F: { own: 0.12, en: 0.49, black: 0.39 } }
  };
  // 標準：再看傳出者當下的情報（公開的）。量測（work 外 distcond，標準對新手 1,600 局）：
  // 傳出者已有兩張假情報時幾乎不會直達假情報（被拒收就退回殺死自己）；傳出者是敵人、自己顏色已有兩張而假情報不到兩張時，直達給你的八成是假情報
  var DIST_B2 = {
    aimed: { A: { own: 0.73, en: 0.23, black: 0.04 }, F: { own: 0.58, en: 0.35, black: 0.07 } },
    zhi: { A: { own: 0.6, en: 0.3, black: 0.1 }, F: { own: 0.4, en: 0.45, black: 0.15 } },
    mi: { A: { own: 0.56, en: 0.32, black: 0.12 }, F: { own: 0.29, en: 0.53, black: 0.18 } }
  };
  var DIST_HOT = {   // 傳出者自己顏色已有兩張（假情報不到兩張）
    aimed: { A: { own: 0.81, en: 0.17, black: 0.02 }, F: { own: 0.08, en: 0.12, black: 0.8 } },
    zhi: { A: { own: 0.5, en: 0.1, black: 0.4 }, F: { own: 0.15, en: 0.3, black: 0.55 } },
    mi: { A: { own: 0.57, en: 0.11, black: 0.32 }, F: { own: 0.11, en: 0.38, black: 0.51 } }
  };
  // rc＝收的人的陣營色（A＝傳出者同色、F＝傳出者是另一色）
  function distFor(kind, ks, rc, std) {
    if (!std || AI.STD_OFF.dist) return DIST[kind];
    if (AI.STD_OFF.cond) return DIST_STD[kind];
    if (ks.black >= 2) return DIST_B2[kind];
    var oc = rc === 'red' ? 'blue' : 'red', base = DIST_STD[kind];
    return { A: ks[rc] + ks.dual >= 2 ? DIST_HOT[kind].A : base.A, F: ks[oc] + ks.dual >= 2 ? DIST_HOT[kind].F : base.F };
  }
  // 蓋著的情報到 r 面前。rc＝r 的陣營色，pS＝r 認為傳出者 sd 是自己人的機率，back＝拒收後回到傳出者的機率；std＝做決定的人是標準難度
  function evFaceDown(g, r, rc, sd, pS, kind, back, std) {
    var k = g.counts(r), ks = g.counts(sd), oc = rc === 'red' ? 'blue' : 'red', d = distFor(kind, ks, rc, std);
    var pOwn = pS * d.A.own + (1 - pS) * d.F.own, pBlack = pS * d.A.black + (1 - pS) * d.F.black;
    var accept = pOwn * ownVal(k[rc] + k.dual) - pBlack * blackCost(k.black);
    var rejA = d.A.own * ownVal(ks[rc] + ks.dual) - d.A.black * blackCost(ks.black) * 0.8;      // 傳出者是自己人：讓他自己收
    var rejF = -d.F.en * ownVal(ks[oc] + ks.dual) + d.F.black * blackCost(ks.black) * 0.8;      // 傳出者是敵人：他可能就是想傳回自己手上
    return { accept: accept, reject: back * (pS * rejA + (1 - pS) * rejF), pBlack: pBlack, pOwn: pOwn };
  }
  // 我傳出的情報，q 會接收的機率（我的估計）。蓋著的情報：假設對方用同一套想法，而且只看得到公開的情報數
  function accProb(g, me, q, c, faceUp, mode, knows) {
    var pa = mine(g, me, q.seat);
    if (c === 'black' && AI.deathMissionRisk) {
      var risk = AI.deathMissionRisk(g, me, q, 1);
      if (risk > 0) return risk + (1 - risk) * (faceUp ? 0.02 : 0.35);
    }
    // 他知道這份情報的顏色（下秘密下達暗號的人）：真情報他多半收下（暗號就是他要的顏色），假情報不收（2026-11-26）
    if (knows && knows[q.seat] != null) return c === 'black' ? 0.03 : 0.9;
    if (faceUp) {
      if (c === 'black') return 0.02;
      if (c === 'dual') return 0.95;
      return c === myCol(me) ? pa * 0.95 + (1 - pa) * 0.5 : pa * 0.5 + (1 - pa) * 0.95;
    }
    var kind = mode === 'zhi' ? 'aimed' : 'mi', back = mode === 'zhi' ? 1 : 0.6;
    function pacc(rc, pS) { var e = evFaceDown(g, q, rc, me, pS, kind, back, AI.std(me)); return sig((e.accept - e.reject) / 0.3); }
    // 對方若是自己人，多半已經看出我是自己人；若是敵人，多半對我半信半疑
    return pa * pacc(myCol(me), 0.65) + (1 - pa) * pacc(enCol(me), 0.28);
  }
  function simSend(g, me, c, mode, dir, target, locked, knows) {
    var order = [], s;
    if (mode === 'zhi') order = [target];
    else { s = g.next(me.seat, dir); while (s !== me.seat) { order.push(s); s = g.next(s, dir); } }
    var rem = 1, ev = 0;
    order.forEach(function (seat) {
      var q = g.players[seat];
      var pa = locked.has(seat) ? 1 : accProb(g, me, q, c.color, mode === 'wen', mode, knows);
      var v = AI.recvVal(g, me, q, c.color);
      // 下暗號的人逼我傳的不是我方顏色：他就是想要這個顏色（多半是他陣營的），交到他手上要多扣分（2026-11-26 餵錯牌分析）
      if (knows && knows[seat] != null && c.color !== 'black' && c.color !== myCol(me) && q !== me) v -= AI.FORCED_FEED;
      ev += rem * pa * v; rem *= 1 - pa;
    });
    // 沒人收就回到自己手上。自己已有兩張假情報時，傳回來的假情報＝自己死亡：當成很重的代價（2026-11-26：避免直達黑牌被拒收害死自己）
    var selfV = AI.recvVal(g, me, me, c.color);
    if (c.color === 'black' && g.counts(me).black >= 2 && selfV < 0) {
      selfV = Math.min(selfV, -AI.SELF_DEATH);
      // 量測（2026-11-26）：自己已有兩張假情報時，電腦以為別人會替它收下，實際退回的比例高得多
      // （預測 密電 1%／直達 13%／文本 8%，實際 9%／33%／20%）。退回機率至少照實際算
      rem = Math.max(rem, AI.MIN_BACK[mode] || 0);
    }
    return ev + rem * selfV;
  }
  AI.LOCK_LETHAL = 40;
  AI.EXPOSE = 0;
  AI.SELF_DEATH = 400;   // 估值改成 15,30,80 後同步調高（260 時自殺 44 次、400 時 39 次，剩下幾乎都是手上只有黑牌）
  AI.FORCED_FEED = 12;
  AI.MIN_BACK = { mi: 0.1, zhi: 0.33, wen: 0.2 };
  AI._accProb = function (g, me, q, c, faceUp, mode, knows) { return accProb(g, me, q, c, faceUp, mode, knows); };   // 測試用：電腦預測對方收下的機率
  AI.planIntel = function (g, me, opts, locked, knows) {
    var best = null;
    opts.forEach(function (o) {
      var c = AI.card(g, me, o.cardId);
      var noise = ((c.id * 7919 + g.turnNo * 104729 + me.seat * 31) % 100) / 100 * 0.6;
      var base = -AI.FUNC[c.name] * 0.25 + noise;
      if (AI.expert(me) && ['jiehuo', 'diaohu', 'shipo', 'diaobao'].indexOf(c.name) >= 0 &&
          !me.hand.some(function (card) { return card.id !== c.id && card.name === c.name; })) base -= 8;
      o.modes.forEach(function (mode) {
        var list = mode === 'zhi' ? o.targets.map(function (t) { return { target: t, dir: 1 }; }) : o.dirs.map(function (d) { return { dir: d, target: null }; });
        list.forEach(function (x) {
          var sc = base + simSend(g, me, c, mode, x.dir, x.target, locked, knows);
          if (!best || sc > best.score) best = { cardId: c.id, mode: mode, dir: x.dir, target: x.target, score: sc };
        });
      });
    });
    return best;
  };
  AI.keepVal = function (g, me, c) {
    var v = AI.FUNC[c.name] || 2;
    if (c.color === myCol(me)) v += 3; else if (c.color === 'dual') v += 4; else if (c.color === 'black') v += 1;
    return v;
  };
  // 我知道傳遞中情報的顏色嗎（面朝上、親眼看過，或下過暗號）
  AI.knownColor = function (g, me) {
    var t = g.transit;
    if (!t || !t.card) return null;
    if (t.faceUp || t.seen.has(me.seat)) return t.card.color;
    return t.known[me.seat] || null;
  };
  // 我拒收這張（已知是假情報）之後，第一個一定得收下的人是不是已有兩張假情報的隊友
  AI.rejectHurtsAlly = function (g, me, t) {
    var hurts = function (s) {
      var q = g.players[s];
      return q.alive && q !== me && g.counts(q).black >= 2 &&
        (AI.pAlly(g, me, s) > 0.7 || (AI.killRisk && AI.killRisk(g, me, q, 1) >= 0.08));
    };
    if (t.mode === 'zhi') return hurts(t.sender);   // 直達被拒收：回到傳出者
    var s = g.next(me.seat, t.dir), guard = 0;
    while (s !== me.seat && guard++ < 10) {
      if (AI.killRisk && AI.killRisk(g, me, g.players[s], 1) >= 0.08) return true;
      if (g.turn.locked.has(s) && s !== t.sender) return hurts(s);   // 被鎖定的人不能拒收
      if (s === t.sender) return hurts(s);                             // 繞回傳出者：他必須收下
      s = g.next(s, t.dir);
    }
    return false;
  };
  // 蓋著的情報到我面前：接收與拒收的期望值
  AI.evUnknown = function (g, me, t) {
    var sd = g.players[t.sender];
    var aimed = t.mode === 'zhi' && t.target === me.seat && t.transferBy == null && t.interceptBy == null;
    var back = !sd.alive ? 0 : (t.mode === 'zhi' ? 1 : 0.6);
    if (sd.alive && t.mode !== 'zhi' && stdOn(me, 'ret')) {   // 標準：我後面還隔幾個人才回到傳出者（0 個＝我拒收就直接回到他手上）
      var s = g.next(me.seat, t.dir), between = 0, guard = 0;
      while (s !== t.sender && s !== me.seat && guard++ < 10) { between++; s = g.next(s, t.dir); }
      back = between === 0 ? 1 : (between === 1 ? 0.75 : 0.55);
    }
    return evFaceDown(g, me, myCol(me), sd, mine(g, me, t.sender), aimed ? 'aimed' : (t.mode === 'zhi' ? 'zhi' : 'mi'), back, AI.std(me));
  };
  // 我方顏色的情報到我面前：拒收之後，會不會先到一個勝利情報比我多的自己人手上？會就回傳他的座位
  AI.yieldTo = function (g, me, t) {
    var col = myCol(me), k = g.counts(me), mineN = k[col] + k.dual;
    function better(seat) {
      var q = g.players[seat], kq = g.counts(q);
      return AI.pAlly(g, me, seat) >= 0.8 && kq[col] + kq.dual > mineN && kq.black < 2;
    }
    if (t.mode === 'zhi') return t.sender !== me.seat && g.players[t.sender].alive && better(t.sender) ? t.sender : null;   // 直達：拒收就回到傳出者
    var s = g.next(me.seat, t.dir), guard = 0;
    while (s !== me.seat && guard++ < 10) {
      if (better(s)) return s;
      if (s === t.sender || AI.pAlly(g, me, s) < 0.6) return null;   // 回到傳出者，或中間的人可能是敵人：不讓
      s = g.next(s, t.dir);
    }
    return null;
  };
  // ---------- 標準 AI（2026-11-27，使用者：「現在就是要做標準 AI 的攻防、判斷能力，但不能因為如此而作弊」）----------
  // 新手照舊；以下只在 AI.std(me) 時用。資訊來源跟新手一樣：公開事件、自己的手牌、自己看過的牌、自己的推理
  AI.STD = { reserve: 12, threat1: 12, threat2: 45, killMargin: 0.6 };   // killMargin：致命一擊的門檻倍數（2026-11-29：1／0.7／0.5 在電腦對電腦量不出差別，取 0.6＝約九成把握才殺）   // reserve：對打 3→57.8%、8→59.3%、11～17→約 60%（work/ab_level.js，2026-11-27）   // 反制牌（截獲、調虎離山、調包）的保留價值：換到的不夠多就留著，等關鍵時刻
  AI.STD_OFF = {};           // 對照用：關掉某幾項（work/ab_level.js 的 OFF）
  function stdOn(me, key) { return AI.std(me) && !AI.STD_OFF[key]; }
  AI.stdOn = stdOn;
  function noDeathAgent(g, me) { return me.identity === 'te' && !!S.R && S.R.noDeath(me) && !g.deaths.length; }
  // 傳遞中的情報如果交到 R 手上：它是各種顏色的機率（我的估計）。看得到就照實際顏色
  function colorDist(g, me, t, R, trig) {
    var c = AI.knownColor(g, me);
    if (c) { var d0 = {}; d0[c] = 1; return d0; }
    var col = myCol(me), en = enCol(me), pR = mine(g, me, R.seat), pS = mine(g, me, t.sender);
    var q = R.seat === t.sender ? 1 : pS * pR + (1 - pS) * (1 - pR);   // 傳出者和 R 是同一邊的機率
    var aimed = t.mode === 'zhi' && t.target === R.seat && t.transferBy == null, kind = aimed ? 'aimed' : (t.mode === 'zhi' ? 'zhi' : 'mi');
    var ks = g.counts(g.players[t.sender]);
    var Dm = distFor(kind, ks, col, true), De = distFor(kind, ks, en, true);   // R 是我方色時用 Dm、是敵方色時用 De
    var D = { A: { own: pR * Dm.A.own + (1 - pR) * De.A.own, en: pR * Dm.A.en + (1 - pR) * De.A.en, black: pR * Dm.A.black + (1 - pR) * De.A.black },
      F: { own: pR * Dm.F.own + (1 - pR) * De.F.own, en: pR * Dm.F.en + (1 - pR) * De.F.en, black: pR * Dm.F.black + (1 - pR) * De.F.black } };
    var own = q * D.A.own + (1 - q) * D.F.own, oth = q * D.A.en + (1 - q) * D.F.en, blk = q * D.A.black + (1 - q) * D.F.black;
    var fb = trig ? AI.forcedBlackP(g, me, trig) : 0;   // 被鎖定／被轉移的兩黑玩家：多半是假情報
    if (fb > blk) { var sc = (1 - fb) / Math.max(1e-6, 1 - blk); own *= sc; oth *= sc; blk = fb; }
    var out = { black: blk }; out[col] = pR * own + (1 - pR) * oth; out[en] = pR * oth + (1 - pR) * own;   // R 的陣營色＝我方色（機率 pR）或敵方色
    return out;
  }
  function evRecv(g, me, R, dist) { var v = 0; Object.keys(dist).forEach(function (c) { v += dist[c] * AI.recvVal(g, me, R, c); }); return v; }
  // 截獲：情報改到我面前（之後我還能收或拒收，被鎖定就只能收）；X 收不到
  AI.stdJiehuo = function (g, me, trig) {
    var t = g.transit, X = g.players[trig.actor], d = colorDist(g, me, t, X, trig);
    var deny = -evRecv(g, me, X, d), mv = evRecv(g, me, me, d);
    if (!g.turn.locked.has(me.seat)) mv = Math.max(0, mv);
    return { val: deny + mv - AI.STD.reserve, intent: deny > 0 && (d.black || 0) < 0.5 };
  };
  // 調虎離山：X 收不到；直達被調開就回到傳出者、他必須收（密電、文本繼續往下傳，當作不好不壞）
  AI.stdDiaohu = function (g, me, trig) {
    var t = g.transit, X = g.players[trig.actor], d = colorDist(g, me, t, X, trig), v = -evRecv(g, me, X, d);
    var Sd = g.players[t.sender];
    if (t.mode === 'zhi' && Sd.alive && Sd !== X) v += evRecv(g, me, Sd, d);
    return v - AI.STD.reserve;
  };
  // 調包：情報繞回傳出者時換成我的牌（翻開由他重新傳）。原本那份他就收不到
  AI.stdDiaobao = function (g, me, dc) {
    var t = g.transit, Sd = g.players[t.sender], d = colorDist(g, me, t, Sd, null), col = myCol(me);
    var cur = evRecv(g, me, Sd, d);
    var nw = dc === 'black' ? AI.recvVal(g, me, Sd, 'black') * 0.8 : dc === col ? 3 : dc === 'dual' ? -5 : -12;   // 翻開的假情報大家都不收，多半又回到他手上
    return nw - cur - AI.STD.reserve;
  };

  // 這張使用中的牌對我方有多不利（正＝不利，值得識破；負＝對我方有利）
  AI.harm = function (g, me, E, trig, asTarget) {
    var a = mine(g, me, E.user), T = asTarget != null ? asTarget : E.target, t = g.transit;
    var b = T == null ? 0.5 : mine(g, me, T), kT = T == null ? null : g.counts(g.players[T]);
    var X = trig && (trig.kind === 'accept') ? trig.actor : null, c = AI.knownColor(g, me);
    // 專家判斷要不要識破／離間時，比較改向前後實際會收情報的人。
    if (AI.expert(me) && t && t.card) {
      var from, to, weight = 1;
      if (E.name === 'zhuanyi' && T != null) { from = E.user; to = T; }
      if (E.name === 'jiehuo' && X != null) { from = X; to = E.user; }
      if (E.name === 'diaohu' && X != null) {
        from = X; to = t.mode === 'zhi' ? t.sender : g.next(X, t.dir);
        if (to !== t.sender && !g.turn.locked.has(to)) weight = 0.55;
      }
      if (from != null) {
        var dist = colorDist(g, me, t, g.players[from], trig);
        return (evRecv(g, me, g.players[from], dist) - weight * evRecv(g, me, g.players[to], dist)) * 0.65;
      }
    }
    switch (E.name) {
      case 'suoding': return (b - a) * (kT.black >= 2 ? AI.LOCK_LETHAL : 5 + 3 * kT.black);   // 鎖定已有兩張假情報的人＝準備送他第三張（2026-11-26 防特工殺人）
      case 'weixian': return (b - a) * 3;
      case 'shitan': return (b - a) * 1.5 + (T === me.seat ? (1 - a) : 0);
      case 'gongkai': return (b - a) * 1;
      case 'mimi': return (b - a) * 2;
      case 'zhuanyi':
        if (c != null && c !== 'black') return 0;
        return (b - a) * (c === 'black' ? blackCost(kT.black) + 2 : 4 + 2 * kT.black);
      case 'jiehuo': return X == null ? 0 : (mine(g, me, X) - a) * (c === 'black' ? -3 : 4);
      case 'diaohu': return X == null ? 0 : (mine(g, me, X) - a) * (c === 'black' ? -4 : 3);
      case 'shaohui': { var o = E.intel ? g.players[E.intel.seat] : null; return o ? (1 - 2 * mine(g, me, o.seat)) * (3 + 3 * g.counts(o).black) : 0; }
      case 'diaobao': return t ? (mine(g, me, t.sender) - a) * (E.card.color === 'black' ? 6 : 4) : 0;
      case 'zengyuan': case 'jimi': return (1 - 2 * a) * 1.5;
      case 'poyi': return (1 - 2 * a) * 0.8;
      case 'shipo': return E.respondTo ? -AI.harm(g, me, E.respondTo, trig) : 0;
      case 'lijian': return E.respondTo ? AI.harm(g, me, E.respondTo, trig, E.target) - AI.harm(g, me, E.respondTo, trig) : 0;
    }
    return 0;
  };
  // 蓋著的情報被逼著送到一個已有兩張假情報的人面前（他被鎖定，或被轉移給他）：多半是要送他第三張假情報。
  // 回傳是假情報的機率，不是這種情況回傳 0（2026-11-26 補防範：特工常這樣完成殺人任務；只用公開資訊）
  AI.FORCED_BLACK = { lock: 0.75, transfer: 0.55 };
  AI.forcedBlackP = function (g, me, trig) {
    var t = g.transit, X = g.players[trig.actor];
    if (!t || !trig.forced || trig.actor === t.sender || g.counts(X).black < 2) return 0;
    if (g.turn.locked.has(X.seat)) return AI.FORCED_BLACK.lock;
    return t.transferBy != null ? AI.FORCED_BLACK.transfer : 0;
  };
  // 要燒誰的假情報
  AI.pickBurn = function (g, me, intels) {
    var best = null;
    intels.forEach(function (x) {
      var o = g.players[x.seat], bc = g.counts(o).black, v;
      if (o === me) v = bc >= 2 ? 10 : 3.5;
      else v = (bc >= 2 ? 9 : 2.5) * (2 * AI.pAlly(g, me, o.seat) - 1);
      if (!best || v > best.val) best = { val: v, intel: x };
    });
    return best;
  };
  function leastAlly(g, me, seats, filter) {
    var best = null;
    seats.forEach(function (s) {
      if (filter && !filter(g.players[s])) return;
      var p = AI.pAlly(g, me, s);
      if (!best || p < best.p) best = { seat: s, p: p };
    });
    return best;
  }

  // ---------- 各種決定 ----------
  AI.ask = function (g, me, req) {
    switch (req.type) {
      case 'main': return AI.main(g, me, req);
      case 'intel': {
        var kn = null;
        if (req.constraint && req.constraint.by != null) { kn = {}; kn[req.constraint.by] = req.constraint.color; }   // 被秘密下達：下暗號的人知道我要傳的顏色
        var b = AI.planIntel(g, me, req.options, g.turn.locked, kn); return { cardId: b.cardId, mode: b.mode, dir: b.dir, target: b.target };
      }
      case 'arrive': return AI.arrive(g, me, req);
      case 'respond': return AI.respond(g, me, req);
      case 'choose': return AI.choose(g, me, req);
      case 'pick': return AI.pick(g, me, req);
      case 'discard': return AI.discard(g, me, req);
    }
    return null;
  };

  AI.main = function (g, me, req) {
    var o = req.options, uses = o.uses, m = g.aiMem[me.seat];
    function find(name) { return uses.filter(function (u) { return u.name === name; }); }
    var u, t, i;
    // 燒毀：自己或自己人的假情報
    if ((u = find('shaohui')[0])) { var b = AI.pickBurn(g, me, u.intels); if (b && b.val >= 3) return { type: 'use', cardId: u.cardId, intel: b.intel }; }
    // 增援
    if ((u = find('zengyuan')[0])) return { type: 'use', cardId: u.cardId };
    // 機密文件：手上另有自己顏色的牌可以傳，才拿來抽牌
    if ((u = find('jimi')[0])) {
      var spare = me.hand.some(function (c) { return c.id !== u.cardId && (c.color === myCol(me) || c.color === 'dual'); });
      if (spare && (g.totalTrue() > 7 || once(g, me, 'jimi' + u.cardId, 0.5))) return { type: 'use', cardId: u.cardId };
    }
    // 試探：問最看不透的人；問不出身分的那種拿來逼敵人棄牌
    var st = find('shitan');
    for (i = 0; i < st.length; i++) {
      u = st[i];
      var v = AI.card(g, me, u.cardId).v, info = v.type === 'say' || g.camps.indexOf(v.draw) >= 0;
      if (info) {
        var bestU = null;
        u.targets.forEach(function (s) {
          if (m.sure[s] != null) return;
          var d = Math.abs(AI.pAlly(g, me, s) - 0.5);
          if (!bestU || d < bestU.d) bestU = { seat: s, d: d };
        });
        if (bestU && bestU.d < 0.42) return { type: 'use', cardId: u.cardId, target: bestU.seat };
      } else {
        t = leastAlly(g, me, u.targets);
        if (t && AI.foe(g, me, t.seat)) return { type: 'use', cardId: u.cardId, target: t.seat };
      }
    }
    // 危險情報：看敵人的手牌並棄一張（手上有鎖定時多半留著當情報用）
    if ((u = find('weixian')[0])) {
      t = leastAlly(g, me, u.targets, function (q) { return q.hand.length >= 2; });
      var hasLock = me.hand.some(function (c) { return c.name === 'suoding'; });
      if (t && AI.foe(g, me, t.seat) && once(g, me, 'wx' + u.cardId, hasLock ? 0.3 : 0.7)) return { type: 'use', cardId: u.cardId, target: t.seat };
    }
    // 公開文本：偶爾拿去換敵人的手牌
    if ((u = find('gongkai')[0])) {
      var gc = AI.card(g, me, u.cardId);
      t = leastAlly(g, me, u.targets, function (q) { return q.hand.length >= 2; });
      if (t && AI.foe(g, me, t.seat) && gc.color !== myCol(me) && me.hand.length > 2 && once(g, me, 'gk' + u.cardId, 0.35)) return { type: 'use', cardId: u.cardId, target: t.seat };
    }
    // 傳情報（必要時先鎖定）
    if (o.canSend) {
      var locked = g.turn.locked, best = AI.planIntel(g, me, o.intel, locked);
      if (!best) return { type: 'send' };   // 沒有手牌：抽牌庫頂一張當情報
      var sd = find('suoding')[0];
      if (sd) {
        var bestL = null, rest = o.intel.filter(function (x) { return x.cardId !== sd.cardId; });
        if (rest.length) sd.targets.forEach(function (s) {
          var allyFinish = AI.expert(me) && me.identity !== 'te' && AI.pAlly(g, me, s) > 0.9 &&
            g.counts(g.players[s])[myCol(me)] + g.counts(g.players[s]).dual >= 2;
          if (!allyFinish && !AI.foe(g, me, s)) return;
          var L2 = new Set(locked); L2.add(s);
          var p2 = AI.planIntel(g, me, rest, L2);
          if (allyFinish && p2) {
            var color = AI.card(g, me, p2.cardId).color;
            if (color !== myCol(me) && color !== 'dual') return;
          }
          if (p2 && (!bestL || p2.score > bestL.score)) { bestL = p2; bestL.lock = s; }
        });
        if (bestL && bestL.score - 1 > best.score) return { type: 'use', cardId: sd.cardId, target: bestL.lock };
      }
      return { type: 'send', cardId: best.cardId, mode: best.mode, dir: best.dir, target: best.target };
    }
    return { type: 'end' };
  };

  AI.arrive = function (g, me, req) {
    var t = g.transit, m = g.aiMem[me.seat], c = AI.knownColor(g, me), k = g.counts(me), col = myCol(me);
    var zy = req.uses.filter(function (u) { return u.name === 'zhuanyi'; })[0];
    var py = req.uses.filter(function (u) { return u.name === 'poyi'; })[0];
    var foe = zy ? leastAlly(g, me, zy.targets, function (q) {
      return (c && c !== 'black') || !AI.killRisk || AI.killRisk(g, me, q, 1) < 0.08;
    }) : null;
    var intent = m.intent && m.intent.tid === t.id ? m.intent : null;
    if (c == null && py && (req.canReject || zy)) {
      var pS = mine(g, me, t.sender);
      if (k.black >= 1 || (pS > 0.15 && pS < 0.85)) return { type: 'use', cardId: py.cardId };
    }
    if (c != null) {
      if (zy && AI.expert(me) && c !== 'black') {
        var bestSeat = null, bestValue = Math.max(30, AI.recvVal(g, me, me, c) + 12);
        zy.targets.forEach(function (seat) {
          var value = AI.recvVal(g, me, g.players[seat], c);
          if (value > bestValue) { bestValue = value; bestSeat = seat; }
        });
        if (bestSeat != null) return { type: 'use', cardId: zy.cardId, target: bestSeat };
      }
      if (c === 'black') {
        if (zy && AI.expert(me)) {
          var target = null, targetValue = 3;
          zy.targets.forEach(function (seat) {
            if (!AI.foe(g, me, seat)) return;
            var value = AI.recvVal(g, me, g.players[seat], 'black');
            if (value > targetValue) { targetValue = value; target = seat; }
          });
          if (target != null) return { type: 'use', cardId: zy.cardId, target: target };
        }
        if (zy && foe && AI.foe(g, me, foe.seat)) return { type: 'use', cardId: zy.cardId, target: foe.seat };
        // 拒收前先看它會傳到誰：會不會又落到我想保護、而且已有兩張假情報的隊友手上（被鎖定、或傳回傳出者）。
        // 會的話自己收下（例如截獲來救隊友，不能截獲後又拒收送回去）（2026-11-26）
        if (req.canReject && k.black < 2 && AI.rejectHurtsAlly(g, me, t)) return { type: 'accept' };
        if (req.canReject) return { type: 'reject' };
        if (zy && foe && k.black >= 2 && foe.p < 0.5) return { type: 'use', cardId: zy.cardId, target: foe.seat };   // 再收就死：轉給比較像敵人的
        return { type: 'accept' };
      }
      if (c === col || c === 'dual') {
        if (zy && k[col] + k.dual < 2) {   // 自己人差一張就贏：轉給他
          var win = null;
          zy.targets.forEach(function (s) { var q = g.players[s], kq = g.counts(q); if (AI.pAlly(g, me, s) > 0.9 && kq[col] + kq.dual >= 2 && kq.black < 2) win = s; });
          if (win != null) return { type: 'use', cardId: zy.cardId, target: win };
        }
        // 後面的自己人勝利情報比我多：讓給他（中間沒有敵人會攔走才讓）
        if (req.canReject && k[col] + k.dual < 2 && AI.yieldTo(g, me, t) != null) return { type: 'reject' };
        return { type: 'accept' };
      }
      // 敵方顏色：自己收下沒有壞處；後面還有敵人會拿到就先收掉
      if (!req.canReject) return { type: 'accept' };
      var deny = mine(g, me, t.sender) < 0.5, s2 = t.mode === 'zhi' ? t.sender : g.next(me.seat, t.dir);
      while (!deny && s2 !== t.sender && s2 !== me.seat) { if (AI.pAlly(g, me, s2) < 0.5) deny = true; s2 = g.next(s2, t.dir); }
      return { type: deny ? 'accept' : 'reject' };
    }
    var ev = AI.evUnknown(g, me, t);
    if (!req.canReject) {
      if (zy && foe && ev.pBlack > 0.45 && (AI.foe(g, me, foe.seat) || (k.black >= 2 && foe.p < 0.5))) return { type: 'use', cardId: zy.cardId, target: foe.seat };
      return { type: 'accept' };
    }
    if (intent && k.black < 2) return { type: 'accept' };   // 截獲來擋敵人的：收下
    if (zy && foe && AI.foe(g, me, foe.seat) && ev.pBlack > 0.55 && k.black >= 1) return { type: 'use', cardId: zy.cardId, target: foe.seat };
    return { type: ev.accept > ev.reject + (g.rand() - 0.5) * 0.6 ? 'accept' : 'reject' };
  };

  AI.respond = function (g, me, req) {
    var trig = req.trig, top = req.top, t = g.transit, m = g.aiMem[me.seat], best = null;
    var col = myCol(me), en = enCol(me), c = AI.knownColor(g, me), k = g.counts(me);
    function consider(o, val, extra) {
      if (val > 0 && (!best || val > best.val)) { best = extra || {}; best.val = val; best.cardId = o.cardId; best.name = o.name; }
    }
    var hasMove = req.options.some(function (o) { return o.name === 'jiehuo' || o.name === 'diaohu'; });
    req.options.forEach(function (o) {
      var X, pX, kX, pS, v;
      if (trig.kind === 'accept' && c === 'black' && (o.name === 'jiehuo' || o.name === 'diaohu') &&
          AI.killRisk && AI.killRisk(g, me, g.players[trig.actor], 1) >= 0.08) {
        if (o.name === 'jiehuo' && k.black < 2) consider(o, 100, { intent: true });
        if (o.name === 'diaohu' && (t.mode !== 'zhi' || (t.sender !== trig.actor &&
            AI.recvVal(g, me, g.players[t.sender], 'black') >= -30))) consider(o, 105);
      }
      switch (o.name) {
        case 'shipo': consider(o, AI.harm(g, me, top, trig) - 3); break;
        case 'lijian': {
          var cur = AI.harm(g, me, top, trig), bt = null;
          o.targets.forEach(function (s) {
            var ps = AI.pAlly(g, me, s);
            if (!AI.foe(g, me, s) && ps < 0.8) return;   // 看不透的人不拿來當新目標（可能是自己人）
            var h = AI.harm(g, me, top, trig, s); if (!bt || h < bt.h) bt = { seat: s, h: h };
          });
          if (bt) consider(o, cur - bt.h - 2.5, { target: bt.seat });
          break;
        }
        case 'shaohui': { var b = AI.pickBurn(g, me, o.intels); if (b) consider(o, b.val - 5, { intel: b.intel }); break; }
        case 'poyi':
          if (c != null) break;
          if (trig.kind === 'accept' && hasMove) consider(o, 1);
          else if (trig.kind === 'arrive' && me.hand.some(function (x) { return x.name === 'jiehuo' || x.name === 'diaohu'; }) && once(g, me, 'py' + t.id + '-' + trig.actor, 0.5)) consider(o, 0.8);   // 手上有截獲／調虎離山時，先看清楚再決定要不要動手
          break;
        case 'mimi': {
          var card = AI.card(g, me, o.cardId), arg = card.v.indexOf(col);
          // 秘密下達可以疊，但前面的暗號生效後，後面的就沒有效果：已經有人下了就只偶爾再疊
          var stacked = trig.chain.some(function (x) { return x.name === 'mimi' && !x.negated; });
          if (arg >= 0 && once(g, me, stacked ? 'mimi2' : 'mimi', stacked ? 0.2 : 0.65)) consider(o, 1, { arg: arg });
          break;
        }
        case 'jiehuo':
          if (stdOn(me, 'counter') && !noDeathAgent(g, me)) { var sj = AI.stdJiehuo(g, me, trig); consider(o, sj.val, { intent: sj.intent }); break; }
          X = g.players[trig.actor]; pX = mine(g, me, X.seat); kX = g.counts(X); pS = mine(g, me, t.sender);
          if (k.black >= 2 && c == null) break;
          if (c === col || c === 'dual') v = (1 - pX) * (ownVal(k[col] + k.dual) + 1) + (pX > 0.5 && k[col] + k.dual >= 2 && kX[col] + kX.dual < 2 ? 50 : 0);
          else if (c === en) v = (1 - pX) * ownVal(kX[en] + kX.dual);
          else if (c === 'black') v = trig.forced ? pX * blackCost(kX.black) * 0.6 : 0;
          else if (trig.forced) { var pbJ = AI.forcedBlackP(g, me, trig); v = pbJ ? pbJ * ((2 * pX - 1) * blackCost(kX.black) * 0.6 - blackCost(k.black)) : 0; }   // 替被逼著收的自己人擋下多半是假情報的那份
          else v = (1 - pX) * (1 - pS) * ownVal(kX[en] + kX.dual) * 0.6 - (k.black >= 1 ? 2 : 0.5);
          consider(o, v - 2, { intent: c == null || c === en });
          break;
        case 'diaohu':
          if (stdOn(me, 'counter') && !noDeathAgent(g, me)) { consider(o, AI.stdDiaohu(g, me, trig)); break; }   // 老槍、鋼鐵特工（不能有人死亡）照原本的判斷：這套估值會害它們（2026-11-27）
          X = g.players[trig.actor]; pX = mine(g, me, X.seat); kX = g.counts(X); pS = mine(g, me, t.sender);
          if (c === 'black') v = (2 * pX - 1) * blackCost(kX.black) * 0.7;
          else if (c === en || c === 'dual') v = (1 - pX) * ownVal(kX[en] + kX.dual) * 0.5;
          else if (c === col) v = (1 - pX) * 2;
          else if (trig.forced) { var pbD = AI.forcedBlackP(g, me, trig); v = pbD ? pbD * (2 * pX - 1) * blackCost(kX.black) * 0.7 - (1 - pbD) * pX * 3 : 0; }
          else v = (1 - pX) * (1 - pS) * (kX[en] + kX.dual >= 2 ? 40 : 1.5);
          consider(o, v - 2);
          break;
        case 'diaobao': {
          var dc = AI.card(g, me, o.cardId).color, sd = g.players[t.sender], ks = g.counts(sd);
          if (stdOn(me, 'bao') && !noDeathAgent(g, me)) { consider(o, AI.stdDiaobao(g, me, dc)); break; }
          pS = mine(g, me, sd.seat);
          var lockedOther = false;
          g.turn.locked.forEach(function (s) { if (s !== sd.seat && g.players[s].alive) lockedOther = true; });
          if (c === 'black') v = -5;   // 他正要吃下假情報，別幫他換掉
          else if (dc === 'black') v = lockedOther ? -5 : AI.hostile(g, me, pS) * (blackCost(ks.black) * 0.8 + 2);
          else if (dc === col) v = (1 - pS) * (c === en ? ownVal(ks[en] + ks.dual) : 2.5) - pS * 4;
          else v = -5;
          consider(o, v - 2);
          break;
        }
      }
    });
    if (!best) return { type: 'pass' };
    if (best.name === 'jiehuo' && best.intent) m.intent = { tid: t.id };
    return { type: 'use', cardId: best.cardId, target: best.target, intel: best.intel, arg: best.arg };
  };

  AI.choose = function (g, me, req) {
    if (req.id === 'shitan') {
      if (me.hand.length <= 1 || AI.pAlly(g, me, req.from) >= 0.5) return 'say';
      return g.rand() < 0.45 ? 'say' : 'taken';
    }
    if (req.id === 'gongkai') {
      var v = req.card.v, rank = { draw2: 3, draw1: 2, discard1: 1 };
      if (req.options.indexOf(v.act) >= 0 && g.rand() < 0.25) return v.act;   // 偶爾裝成被強制的那個身分
      return req.options.slice().sort(function (a, b) { return rank[b] - rank[a]; })[0];
    }
    if (req.id === 'dir') {
      var t = g.transit, a = simSend(g, me, t.card, 'wen', 1, null, g.turn.locked), b = simSend(g, me, t.card, 'wen', -1, null, g.turn.locked);
      return b > a ? -1 : 1;
    }
    return req.options[0];
  };
  // 危險情報：棄掉對方最有用的牌
  AI.pick = function (g, me, req) {
    var best = null;
    req.cards.forEach(function (c) { var v = (AI.FUNC[c.name] || 2) + (c.color === 'dual' ? 2 : 0); if (!best || v > best.v) best = { v: v, id: c.id }; });
    return best.id;
  };
  AI.discard = function (g, me, req) {
    return me.hand.slice().sort(function (a, b) { return AI.keepVal(g, me, a) - AI.keepVal(g, me, b); }).slice(0, req.n).map(function (c) { return c.id; });
  };

  // 電腦玩家的控制器
  AI.controller = { ask: function (g, p, req) { return AI.ask(g, p, req); } };
})(FS);
