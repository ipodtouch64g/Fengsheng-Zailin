// 風聲再臨 單機同人版：角色技能與引擎端效果（25 位角色技能實作）。
var FS = globalThis.FS || (globalThis.FS = {});
(function (S) {
  'use strict';
  var R = S.R, AI = S.AI, G = S.Game.prototype;
  function stdA(me, key) { return AI.stdOn && AI.stdOn(me, key || 'agent'); }

  // ---------- 小工具 ----------
  var isBlack = function (c) { return c.color === 'black'; };
  var isTrue = function (c) { return c.color !== 'black'; };
  var COLW = { red: '紅色', blue: '藍色', black: '灰色（假情報）', dual: '雙色' };
  var YES = [{ value: true, label: '發動', cls: 'gold' }, { value: false, label: '不發動', cls: 'brown' }];
  var GO = [{ value: true, label: '發動', cls: 'gold' }, { value: false, label: '取消', cls: 'brown' }];
  R.others = function (g, p) { return g.players.filter(function (q) { return q.alive && q !== p; }); };
  R.otherSeats = function (g, p) { return R.others(g, p).map(function (q) { return q.seat; }); };
  R.aliveSeats = function (g) { return g.alive().map(function (q) { return q.seat; }); };
  R.fromDiscard = function (g, c) { var i = g.discard.indexOf(c); if (i >= 0) g.discard.splice(i, 1); return c; };
  function pick(g, arr) { return arr[Math.floor(g.rand() * arr.length)]; }
  function myCol(me) { return S.CAMP_COLOR[me.identity] || me.agentCol || 'red'; }   // 特工：偽裝的顏色
  function enCol(me) { return myCol(me) === 'red' ? 'blue' : 'red'; }
  function pA(g, me, s) { return s === me.seat ? 1 : AI.pAlly(g, me, s); }
  function once(g, me, key, prob) {
    var o = g.aiMem[me.seat].once;
    if (o.turn !== g.turnNo) { o.turn = g.turnNo; o.map = {}; }
    if (o.map[key] == null) o.map[key] = g.rand() < prob;
    return o.map[key];
  }
  function byVal(g, me, cards, desc) { return cards.slice().sort(function (a, b) { return desc ? AI.keepVal(g, me, b) - AI.keepVal(g, me, a) : AI.keepVal(g, me, a) - AI.keepVal(g, me, b); }); }
  R.worst = function (g, me, cards) { return byVal(g, me, cards)[0]; };

  // ---------- 引擎端：詢問與共用效果 ----------
  G.askOpt = async function (p, o) {
    o.type = 'opt';
    var v = await this.ask(p, o);
    for (var i = 0; i < o.options.length; i++) if (o.options[i].value === v) return v;
    if (this.opts.strict && v !== undefined) this.bad(p.name + ' 選項無效 ' + JSON.stringify(v));
    return o.options[0].value;
  };
  G.askSeat = async function (p, o) {
    if (!o.seats.length) return null;
    o.type = 'seat';
    var s = await this.ask(p, o);
    if (o.seats.indexOf(s) >= 0) return s;
    if (o.cancel && (s == null || s < 0)) return null;
    this.bad(p.name + ' 選的玩家無效 ' + s);
    return o.seats[0];
  };
  // 選牌：src＝'hand'（從自己手牌點）或 'show'（中間方格）；min～max 張；cancel＝可以不選（回傳 null）
  G.askCards = async function (p, o) {
    o.type = 'cards'; o.min = o.min == null ? 1 : o.min; o.max = o.max == null ? o.min : o.max;
    if (o.cards.length <= o.min && !o.cancel) return o.cards.slice();
    var ids = await this.ask(p, o);
    if (ids == null && o.cancel) return null;
    var out = [];
    (ids || []).forEach(function (id) { for (var i = 0; i < o.cards.length; i++) if (o.cards[i].id === id && out.indexOf(o.cards[i]) < 0) out.push(o.cards[i]); });
    if (out.length < o.min || out.length > o.max) { this.bad(p.name + ' 選牌數不對 ' + JSON.stringify(ids)); out = o.cards.slice(0, o.min); }
    return out;
  };
  // 選一張情報：items [{seat, card}]，回傳那一項
  G.askPickIntel = async function (p, o) {
    if (!o.items.length) return null;
    o.type = 'pickIntel';
    var r = await this.ask(p, o);
    if (r == null && o.cancel) return null;
    for (var i = 0; i < o.items.length; i++) if (r && o.items[i].seat === r.seat && o.items[i].card.id === r.cardId) return o.items[i];
    this.bad(p.name + ' 選的情報無效 ' + JSON.stringify(r));
    return o.cancel ? null : o.items[0];
  };
  G.flip = async function (p, hide, skId) {
    p.hidden = !!hide;
    if (!hide) p.rolePublic = true;
    await this.emit('flip', { seat: p.seat, hidden: p.hidden, role: p.rolePublic ? p.role : null, sk: skId || null });
    await this.log(p.name + (hide ? ' 隱藏角色' : ' 暴露角色：' + R.name(p)) + (skId ? '（' + S.SkillInfo[skId].name + '）' : ''));
  };
  // 從 from 的手牌隨機抽 n 張給 to
  G.takeRandom = async function (from, to, n, why) {
    var got = [];
    for (var i = 0; i < n && from.hand.length; i++) { var c = from.hand[Math.floor(this.rand() * from.hand.length)]; this.take(from, c); to.hand.push(c); got.push(c); }
    if (!got.length) return got;
    await this.emit('take', { from: from.seat, to: to.seat, cards: got, why: why || '' });
    await this.log(to.name + ' 抽走 ' + from.name + ' 的 ' + got.map(S.cardText).join('、'), { only: [from.seat, to.seat], pub: to.name + ' 抽走 ' + from.name + ' 的 ' + got.length + ' 張手牌' });
    return got;
  };
  G.giveCard = async function (from, to, c, why) {
    this.take(from, c); to.hand.push(c);
    await this.emit('give', { from: from.seat, to: to.seat, cards: [c], why: why || '' });
    await this.log(from.name + ' 把 ' + S.cardText(c) + ' 交給 ' + to.name, { only: [from.seat, to.seat], pub: from.name + ' 交給 ' + to.name + ' 一張手牌' });
  };
  G.gain = async function (p, c, why) {   // 從棄牌堆拿一張牌加入手牌（公開）
    R.fromDiscard(this, c); p.hand.push(c);
    await this.emit('gain', { seat: p.seat, cards: [c], why: why || '' });
    await this.log(p.name + ' 把 ' + S.cardText(c) + ' 加入手牌（' + why + '）');
  };
  G.showCards = async function (p, cards, why) {
    await this.emit('show', { seat: p.seat, cards: cards.slice(), why: why || '' });
    await this.log(p.name + ' 展示 ' + cards.map(S.cardText).join('、') + (why ? '（' + why + '）' : ''));
  };
  // 牌庫頂 n 張（不夠就把棄牌堆洗成新牌庫補）。回傳的第一張是最上面那張，牌已經離開牌庫
  R.takeTop = async function (g, n) {
    var out = [];
    for (var i = 0; i < n; i++) { var c = g.drawTop(); if (!c) break; out.push(c); }
    if (g.reshuffled) { g.reshuffled = false; await g.emit('reshuffle', {}); await g.emit('log', { text: '牌庫抽完，棄牌堆洗勻成為新牌庫', cls: 'sys' }); }
    return out;
  };
  R.takeBottom = async function (g) {
    if (!g.deck.length) { var c = (await R.takeTop(g, 1))[0]; return c || null; }
    var b = g.deck.shift();
    if (!g.deck.length) g.deckEmpty = true;
    return b;
  };

  // ---------- 開局選角色 ----------
  R.chooseRoles = async function (g) {
    if (g.opts.presetRoles) { await g.emit('roles', {}); return; }   // 教學關：角色事先放好，不用選
    var pool = S.shuffle(S.Roles.filter(function (r) { return r.ready; }).map(function (r) { return r.id; }), g.rand);
    var n = g.players.length, per = Math.max(1, Math.min(3, Math.floor(pool.length / n)));
    var picks = [];
    for (var i = 0; i < n; i++) {
      var p = g.players[i], opts = pool.splice(0, per);
      if (!opts.length) { picks.push({ p: p, role: null, hidden: false }); continue; }   // 角色牌不夠：這個人沒有角色
      var r = await g.ask(p, { type: 'role', options: opts });
      var id = r && opts.indexOf(r.role) >= 0 ? r.role : opts[0];
      if (!r || opts.indexOf(r.role) < 0) g.bad(p.name + ' 選的角色無效');
      picks.push({ p: p, role: id, hidden: !!(r && r.hidden) && S.RoleById[id].status });
    }
    // 全員選完再一起放上牌桌
    picks.forEach(function (x) { x.p.role = x.role; x.p.hidden = x.hidden; x.p.rolePublic = !x.hidden; });
    picks = picks.filter(function (x) { return x.role; });
    await g.emit('roles', {});
    for (var k = 0; k < picks.length; k++) {
      var q = picks[k].p;
      await g.log(q.name + ' 的角色：' + (q.hidden ? '面朝下（隱藏）' : R.name(q)), q.hidden ? { only: [q.seat], pub: q.name + ' 的角色面朝下（隱藏）' } : null);
      if (q.hidden) await g.log('（你的角色是 ' + R.name(q) + '）', { only: [q.seat] });
    }
  };

  // ---------- 技能定義 ----------
  // hooks：觸發技 { can(g,q,ctx), run(g,q,ctx), text(g,q,ctx), forced }；main：自己回合主動技；resp：響應點的技能；arrive：情報傳到自己時；
  // ai：電腦的決定 { use(g,me,req), main(g,me), resp(g,me,req)→{val}, arrive(g,me,req), <step>(g,me,req) }
  var SK = S.SK = {};
  function def(id, o) { o.id = id; o.name = S.SkillInfo[id].name; o.tag = S.SkillInfo[id].tag; SK[id] = o; return o; }
  R.can = function (g, q, id) {
    if (!q.alive || !q.role || R.skills(q).indexOf(id) < 0) return false;
    var d = SK[id];
    if (!d) return false;
    if (d.tag === 'hide') return !q.hidden;
    if (d.tag === 'expose') return q.hidden;
    return true;
  };
  // 觸發點：從 ctx.p（沒有就從回合玩家）開始依行動順序，問每個有這個時機技能的人
  R.hook = async function (g, point, ctx) {
    var n = g.players.length, start = ctx.p ? ctx.p.seat : (ctx.owner ? ctx.owner.seat : (g.turn ? g.turn.seat : 0));
    for (var i = 0; i < n; i++) {
      var q = g.players[(start + i) % n];
      if (!q.alive || !q.role) continue;
      var list = R.skills(q);
      for (var k = 0; k < list.length; k++) {
        var id = list[k], d = SK[id], h = d && d.hooks && d.hooks[point];
        if (!h || !R.can(g, q, id) || !h.can(g, q, ctx)) continue;
        if (!h.forced) {
          var yes = await g.askOpt(q, { sk: id, step: 'use', point: point, ctx: ctx, text: h.text ? h.text(g, q, ctx) : '要發動【' + d.name + '】嗎？', options: YES });
          if (yes !== true) continue;
        }
        q.stats.skills++;
        if (!h.silent) await g.emit('skillUse', { seat: q.seat, sk: id });   // 公開：發動了哪個技能（畫面在每局第一次時說明效果）
        await h.run(g, q, ctx);
        if (!q.alive) break;
      }
    }
  };
  R.mainExtra = function (g, p, uses, skills) {
    R.skills(p).forEach(function (id) { var d = SK[id]; if (d && d.main && R.can(g, p, id) && d.main.can(g, p)) skills.push({ sk: id, name: d.name }); });
    if (R.can(g, p, 'kaowen')) {   // 拷問：試探／公開文本改用
      var ts = R.otherSeats(g, p).filter(function (s) { return !R.immune(g, g.players[s]); });
      if (ts.length) p.hand.forEach(function (c) { if (c.name === 'shitan' || c.name === 'gongkai') uses.push({ cardId: c.id, name: c.name, alt: 'kaowen', need: 'player', targets: ts }); });
    }
  };
  R.useMain = async function (g, p, r) {
    var d = SK[r.sk];
    if (!d || !d.main || !R.can(g, p, r.sk) || !d.main.can(g, p)) return false;
    var data = await d.main.pay(g, p);
    if (!data) return true;   // 取消
    p.stats.skills++;
    var e = { id: ++g.uid, user: p.seat, skill: r.sk, data: data };
    await g.emit('skill', { seat: p.seat, sk: r.sk, entry: e });
    await g.log(p.name + ' 發動【' + d.name + '】' + (data.text || ''));
    await g.respond({ kind: 'skill', actor: p.seat, skill: e });
    if (p.alive) await d.main.resolve(g, p, data);
    await g.emit('skillDone', { entry: e });
    return true;
  };
  R.respExtra = function (g, q, trig, top, out) {
    R.skills(q).forEach(function (id) {   // 同一個技能在同一時機只能用一次（規則第 6 節第 1 條）
      var d = SK[id];
      if (d && d.resp && !(trig.skUsed && trig.skUsed[q.seat + ':' + id]) && R.can(g, q, id) && d.resp.can(g, q, trig, top)) out.push({ skill: id, name: d.name, when: d.resp.when });
    });
    var notMyTurn = g.turn && g.turn.seat !== q.seat;
    if (R.can(g, q, 'kaowen') && g.turn) {   // 拷問：玩家回合中都能用
      var ts = R.otherSeats(g, q).filter(function (s) { return !R.immune(g, g.players[s]); });
      if (ts.length) q.hand.forEach(function (c) { if (c.name === 'shitan' || c.name === 'gongkai') out.push({ cardId: c.id, name: c.name, alt: 'kaowen', need: 'player', targets: ts, when: ['announce', 'accept', 'received'] }); });
    }
    var ann = trig.kind === 'announce' && trig.actor !== q.seat ? g.players[trig.actor] : null;
    if (R.can(g, q, 'jinji') && ann && ann.hand.length && !R.immune(g, ann)) {   // 緊急下達：秘密下達／危險情報改用
      q.hand.forEach(function (c) { if (c.name === 'mimi' || c.name === 'weixian') out.push({ cardId: c.id, name: c.name, alt: 'jinji', need: 'none', when: ['announce'] }); });
    }
    if (R.can(g, q, 'jimin') && notMyTurn) {   // 機敏：鎖定、危險情報在他人回合也能用
      q.hand.forEach(function (c) {
        if (c.name === 'suoding' && (!g.turn.sent || trig.kind === 'announce' || (g.transit && g.transit.card))) {
          var ls = R.otherSeats(g, q).filter(function (s) { return !g.turn.locked.has(s); });
          if (ls.length) out.push({ cardId: c.id, name: c.name, alt: 'jimin', need: 'player', targets: ls, when: ['announce', 'arrive', 'accept', 'use', 'skill'] });
        }
        if (c.name === 'weixian') {
          var ws = R.others(g, q).filter(function (x) { return x.hand.length > 0; }).map(function (x) { return x.seat; });
          if (ws.length) out.push({ cardId: c.id, name: c.name, alt: 'jimin', need: 'player', targets: ws, when: ['announce', 'accept', 'received'] });
        }
      });
    }
  };
  R.respSkill = async function (g, q, o, r, trig, top) {
    var d = SK[o.skill];
    if (!R.can(g, q, o.skill) || !d.resp.can(g, q, trig, top)) return null;
    if (trig.skUsed && trig.skUsed[q.seat + ':' + o.skill]) return null;
    var data = await d.resp.pay(g, q, trig, top, r);
    if (!data) return null;
    (trig.skUsed || (trig.skUsed = {}))[q.seat + ':' + o.skill] = true;
    q.stats.skills++;
    var e = { id: ++g.uid, user: q.seat, skill: o.skill, data: data, onTrig: trig.kind, negated: false, kept: true, respondTo: top || null };
    await g.emit('skill', { seat: q.seat, sk: o.skill, entry: e, response: true });
    await g.log(q.name + ' 發動【' + d.name + '】' + (data.text || ''));
    return e;
  };
  R.resolveSkill = async function (g, e, trig) {
    var q = g.players[e.user];
    if (q.alive) await SK[e.skill].resp.resolve(g, q, e.data, trig);
    await g.emit('skillDone', { entry: e, response: true });
  };
  R.arriveExtra = function (g, p, uses) {
    R.skills(p).forEach(function (id) { var d = SK[id]; if (d && d.arrive && R.can(g, p, id) && d.arrive.can(g, p)) uses.push({ skill: id, name: d.name }); });
  };
  R.arriveSkill = async function (g, p, r) {
    var d = SK[r.sk];
    if (!d || !d.arrive || !R.can(g, p, r.sk) || !d.arrive.can(g, p)) return null;
    var out = await d.arrive.run(g, p);
    if (out) p.stats.skills++;
    return out;
  };

  // ===== 大美女 =====
  def('jingming', {
    hooks: { afterDraw: {
      can: function (g, q, c) { return c.p === q && !c.skip; },
      text: function () { return '【精明】額外抽一張牌，然後把一張手牌放回牌庫頂？'; },
      run: async function (g, q) {
        await g.draw(q, 1, 'jingming');
        if (!q.hand.length) return;
        var cs = await g.askCards(q, { sk: 'jingming', step: 'put', text: '【精明】選一張手牌放回牌庫頂', cards: q.hand.slice(), min: 1, src: 'hand' });
        g.take(q, cs[0]); g.deck.push(cs[0]);
        await g.emit('putTop', { seat: q.seat, n: 1 });
        await g.log(q.name + ' 把 ' + S.cardText(cs[0]) + ' 放回牌庫頂（精明）', { only: [q.seat], pub: q.name + ' 把一張手牌放回牌庫頂（精明）' });
      } } },
    ai: { use: function () { return true; }, put: function (g, me, req) { return [R.worst(g, me, req.cards).id]; } }
  });
  // 牌堆裡各顏色的比例（估計別人手上有沒有某色的牌）
  var SHARE = (function () { var t = { red: 0, blue: 0, black: 0, dual: 0 }; S.Cards.forEach(function (c) { t[c.color]++; }); var n = S.Cards.length; return { red: (t.red + t.dual) / n, blue: (t.blue + t.dual) / n, black: t.black / n, dual: t.dual / n }; })();
  function missProb(color, h) {
    if (color === 'dual') { var pr = Math.pow(1 - SHARE.red, h), pb = Math.pow(1 - SHARE.blue, h); return Math.min(1, pr + pb); }
    return Math.pow(1 - SHARE[color], h);
  }
  // 展示一張 color 的手牌（雙色：紅＋藍各一，或一張機密文件）。展示不出來回傳 false
  R.showColor = async function (g, x, color) {
    var cards;
    if (color === 'dual') {
      var d = x.hand.filter(function (c) { return c.color === 'dual'; });
      var r = x.hand.filter(function (c) { return c.color === 'red'; }), b = x.hand.filter(function (c) { return c.color === 'blue'; });
      var hasD = d.length > 0, hasRB = r.length > 0 && b.length > 0;
      if (!hasD && !hasRB) return false;
      var way = hasD && hasRB
        ? await g.askOpt(x, { sk: 'suanji', step: 'dualMode', text: '【算計】要展示一張機密文件（雙色），還是紅、藍手牌各一張？',
            options: [{ value: 'dual', label: '展示一張機密文件', cls: 'gold' }, { value: 'rb', label: '展示紅＋藍各一張', cls: 'blue' }] })
        : (hasD ? 'dual' : 'rb');
      if (way === 'dual') {
        cards = d.length === 1 ? [d[0]] : await g.askCards(x, { sk: 'suanji', step: 'show', text: '【算計】選一張雙色手牌展示', cards: d, min: 1, src: 'hand' });
      } else {
        var rPick = r.length === 1 ? r[0] : (await g.askCards(x, { sk: 'suanji', step: 'show', text: '【算計】選一張紅色手牌展示', cards: r, min: 1, src: 'hand' }))[0];
        var bPick = b.length === 1 ? b[0] : (await g.askCards(x, { sk: 'suanji', step: 'show', text: '【算計】選一張藍色手牌展示', cards: b, min: 1, src: 'hand' }))[0];
        cards = [rPick, bPick];
      }
    } else {
      var m = x.hand.filter(function (c) { return S.colorMatch(c, color); });
      if (!m.length) return false;
      cards = m.length === 1 ? m : await g.askCards(x, { sk: 'suanji', step: 'show', text: '【算計】展示一張' + COLW[color] + '的手牌', cards: m, min: 1, src: 'hand' });
    }
    await g.showCards(x, cards, '算計');
    return true;
  };
  def('suanji', {
    hooks: { turnEnd: {
      can: function (g, q, c) { return c.p === q && q.intel.length > 0 && R.others(g, q).some(function (x) { return x.hand.length > 0; }); },
      text: function () { return '【算計】指定自己一張情報：其他人要展示相同顏色的手牌，展示不出來的棄一張手牌？'; },
      run: async function (g, q) {
        var it = await g.askPickIntel(q, { sk: 'suanji', step: 'pick', text: '【算計】選自己的一張情報（決定顏色）', items: q.intel.map(function (c) { return { seat: q.seat, card: c }; }) });
        var col = it.card.color;
        await g.emit('skillNote', { seat: q.seat, sk: 'suanji', text: '算計：展示' + COLW[col] + '手牌' });
        await g.log(q.name + ' 發動【算計】，指定' + S.cardText(it.card) + '：其他人要展示' + COLW[col] + '的手牌' + (col === 'dual' ? '（紅、藍各一張，或一張機密文件）' : ''));
        var n = g.players.length;
        for (var i = 1; i < n; i++) {
          var x = g.players[(q.seat + i) % n];
          if (!x.alive || !x.hand.length) continue;
          if (!(await R.showColor(g, x, col))) { await g.log(x.name + ' 展示不出來，要棄一張手牌'); await g.askDiscard(x, 1, 'suanji'); }
        }
      } } },
    ai: {
      use: function (g, me) { return !!R.aiSuanji(g, me); },
      pick: function (g, me, req) { var c = R.aiSuanji(g, me) || (req && req.items && req.items[0] ? req.items[0].card : me.intel[0]); return c ? { seat: me.seat, cardId: c.id } : null; },
      dualMode: function () { return 'dual'; },
      show: function (g, me, req) { return [R.worst(g, me, req.cards).id]; }
    }
  });
  R.aiSuanji = function (g, me) {
    var best = null;
    me.intel.forEach(function (c) {
      var v = 0;
      R.others(g, me).forEach(function (x) { if (x.hand.length) v += (1 - 2 * AI.pAlly(g, me, x.seat)) * missProb(c.color, x.hand.length); });
      if (!best || v > best.v) best = { v: v, c: c };
    });
    return best && best.v > 0.25 ? best.c : null;
  };

  // ===== 浮萍 =====
  def('xianji', {
    hooks: {
      beforeDraw: {
        forced: true,
        can: function (g, q, c) { return c.p === q && !c.skip; },
        run: async function (g, q, c) {
          var v = await g.askOpt(q, { sk: 'xianji', step: 'mode', text: '【先機後置】這回合抽四張牌（回合結束時捨棄所有手牌），還是照常抽兩張（回合結束時可以再抽一張）？',
            options: [{ value: 'two', label: '照常抽兩張', cls: 'blue' }, { value: 'four', label: '改抽四張', cls: 'gold' }] });
          g.turn.xianji = v;
          if (v === 'four') { c.n = 4; await g.log(q.name + ' 發動【先機後置】：抽四張，回合結束時捨棄所有手牌'); }
        } },
      turnEnd: {
        forced: true,
        can: function (g, q, c) { return c.p === q && !!g.turn.xianji; },
        run: async function (g, q) {
          if (g.turn.xianji === 'four') {
            if (q.hand.length) { await g.log(q.name + ' 回合結束，【先機後置】捨棄所有手牌'); await g.discardCards(q, q.hand.slice(), 'xianji'); }
          } else {
            var y = await g.askOpt(q, { sk: 'xianji', step: 'end', text: '【先機後置】回合結束：抽一張牌？', options: YES });
            if (y === true) await g.draw(q, 1, 'xianji');
          }
        } }
    },
    ai: { mode: function (g, me) { return me.hand.length === 0 && once(g, me, 'xj', 0.5) ? 'four' : 'two'; }, end: function () { return true; } }
  });
  def('xisheng', {
    hooks: { preReceive: {
      can: function (g, q, c) { return c.p !== q && g.turn && g.turn.seat !== q.seat; },
      text: function (g, q, c) { return c.p.name + ' 要成功接收一張假情報（' + S.label(c.card) + '）：發動【犧牲】改由你接收，然後抽兩張牌？'; },
      run: async function (g, q, c) {
        var who = c.p;
        await g.emit('skillNote', { seat: q.seat, sk: 'xisheng', target: who.seat, text: '犧牲：替 ' + who.name + ' 接收' });
        await g.log(q.name + ' 發動【犧牲】，替 ' + who.name + ' 接收這份假情報');
        c.p = q;
        c.after = async function () { if (q.alive) await g.draw(q, 2, 'xisheng'); };
      } } },
    ai: { use: function (g, me, req) {
      var c = req.ctx, X = c.p, k = g.counts(me).black, kx = g.counts(X).black, pa = AI.pAlly(g, me, X.seat);
      if (me.identity === 'te' && me.role && k >= 2 && c.card && c.card.color === 'black' && R.deathWins(g, me)) return true;   // 特工浮萍：接下第三張假情報就完成任務（2026-11-26）
      // 標準特工浮萍（2026-11-27）：本來就要靠假情報死——條件達成後任何假情報都搶來收；還沒達成時只收第一張（順便抽兩張），兩張就危險了
      if (me.identity === 'te' && me.role && stdA(me, 'afuping') && R.mRole(me) === 'fuping') return R.deathWins(g, me) ? true : (k === 0 && !!R.STDA.fpFirst);
      return k <= 1 && pa > 0.78 && (kx >= 2 || (kx > k && pa > 0.92));
    } }
  });

  // ===== 小馬哥 =====
  def('yingxiong', {
    hooks: { beforeDraw: {
      can: function (g, q, c) { return c.p === q && !c.skip && q.hand.length < 3 && g.counts(q).black > 0; },
      text: function (g, q) { return '【英雄本色】手牌少於三張：額外抽 ' + g.counts(q).black + ' 張牌（＝你的假情報數）？'; },
      run: async function (g, q, c) { var k = g.counts(q).black; c.n += k; await g.log(q.name + ' 發動【英雄本色】，多抽 ' + k + ' 張'); } } },
    ai: { use: function () { return true; } }
  });
  def('chengren', {
    main: {
      can: function (g, p) { return !p.revealed && p.hand.filter(isBlack).length >= 3; },
      pay: async function (g, p) {
        var ok = await g.askOpt(p, { sk: 'chengren', step: 'confirm', text: '【成仁取義】翻開你的身分、捨棄三張灰色手牌，然後選棄牌堆的一張牌當情報，指定一名玩家成功接收。', options: GO });
        if (ok !== true) return null;
        var bl = p.hand.filter(isBlack);
        var cs = await g.askCards(p, { sk: 'chengren', step: 'cost', text: '【成仁取義】選三張灰色手牌捨棄', cards: bl, min: 3, src: 'hand' });
        await g.revealIdentity(p, '成仁取義');
        await g.discardCards(p, cs, 'chengren');
        return { text: '' };
      },
      resolve: async function (g, p) {
        if (!g.discard.length) return;
        var cs = await g.askCards(p, { sk: 'chengren', step: 'card', text: '【成仁取義】選棄牌堆的一張牌當情報', cards: g.discard.slice().reverse(), min: 1, src: 'show' });
        var s = await g.askSeat(p, { sk: 'chengren', step: 'target', text: '【成仁取義】指定誰成功接收 ' + S.cardText(cs[0]), seats: R.aliveSeats(g), card: cs[0] });
        R.fromDiscard(g, cs[0]);
        await g.giveIntel(g.players[s], cs[0], p.seat, '成仁取義');
      }
    },
    ai: {
      main: function (g, me) { var pool = g.discard.concat(me.hand.filter(isBlack)); var b = R.bestGive(g, me, pool, R.aliveSeats(g)); return !!b && b.v >= 45; },
      confirm: function () { return true; },
      cost: function (g, me, req) { return byVal(g, me, req.cards).slice(0, 3).map(function (c) { return c.id; }); },
      card: function (g, me, req) { var b = R.bestGive(g, me, req.cards, R.aliveSeats(g)); g.aiMem[me.seat].give = b; return [b ? b.c.id : req.cards[0].id]; },
      target: function (g, me, req) { var b = R.bestGive(g, me, [req.card], req.seats); return b ? b.seat : req.seats[0]; }
    }
  });
  // 把 cards 裡的一張當情報交給 seats 中的一人，對我方最有利的組合
  R.bestGive = function (g, me, cards, seats) {
    var best = null;
    cards.forEach(function (c) { seats.forEach(function (s) {
      var v = AI.recvVal(g, me, g.players[s], c.color);
      if (!best || v > best.v) best = { v: v, c: c, seat: s };
    }); });
    return best;
  };

  // ===== 禮服蒙面 =====
  def('weiji', {
    hooks: {
      gameStart: {
        forced: true, can: function () { return true; },
        run: async function (g, q) {
          var s = await g.askSeat(q, { sk: 'weiji', step: 'pick', text: '【危機關係】指定一名玩家為仇敵：他每次收到假情報，你都可以抽兩張牌', seats: R.otherSeats(g, q) });
          q.flags.nemesis = s;
          await g.emit('mark', { seat: s, by: q.seat, kind: 'nemesis', text: '仇敵' });
          await g.log(q.name + ' 指定 ' + g.N(s) + ' 為仇敵（危機關係）');
        } },
      received: {
        can: function (g, q, c) { return q.flags.nemesis === c.p.seat && c.card.color === 'black'; },
        text: function (g, q, c) { return '仇敵 ' + c.p.name + ' 收到假情報：發動【危機關係】抽兩張牌？'; },
        run: async function (g, q) { await g.draw(q, 2, 'weiji'); } }
    },
    ai: { pick: function (g, me, req) { return pick(g, req.seats); }, use: function () { return true; } }
  });
  def('yiai', {
    hooks: {
      sent: {
        can: function (g, q, c) { return c.p === q; },
        text: function () { return '【以愛宣名】宣言讓接收者「抽兩張牌」或「被你抽一張牌」？'; },
        run: async function (g, q, c) {
          var v = await g.askOpt(q, { sk: 'yiai', step: 'decl', text: '【以愛宣名】宣言接收者會怎樣', options: [{ value: 'draw2', label: '接收者抽兩張牌', cls: 'green' }, { value: 'take1', label: '接收者被我抽一張牌', cls: 'red' }] });
          c.t.declare = v; c.t.declarer = q.seat;
          var txt = v === 'take1' ? '接收者被我抽一張牌' : '接收者抽兩張牌';
          await g.emit('skillNote', { seat: q.seat, sk: 'yiai', text: '以愛宣名：' + txt, say: '「' + txt + '」' });
          await g.log(q.name + ' 發動【以愛宣名】：' + txt);
        } },
      received: {
        forced: true,
        can: function (g, q, c) { return c.ctx.declarer === q.seat && !!c.ctx.declare && c.p.alive; },
        run: async function (g, q, c) {
          if (c.ctx.declare === 'draw2') await g.draw(c.p, 2, 'yiai');
          else if (c.p !== q && c.p.hand.length) await g.takeRandom(c.p, q, 1, 'yiai');
        } }
    },
    ai: {
      use: function () { return true; },
      decl: function (g, me) { var col = AI.knownColor(g, me); return col === myCol(me) || col === 'dual' ? 'draw2' : 'take1'; }
    }
  });

  // ===== 七百 =====
  def('jimin', {});   // 機敏：在 R.respExtra 處理
  def('liandong', {
    hooks: { received: {
      can: function (g, q, c) { return c.ctx.sender === q.seat && c.p !== q && c.p.alive && c.ctx.swapBy == null && !c.ctx.direct; },
      text: function (g, q, c) { return c.p.name + ' 成功接收你傳出的情報：發動【聯動】抽兩張牌，再給他一張手牌？'; },
      run: async function (g, q, c) {
        await g.draw(q, 2, 'liandong');
        if (!q.hand.length || !c.p.alive) return;
        var cs = await g.askCards(q, { sk: 'liandong', step: 'give', text: '【聯動】選一張手牌交給 ' + c.p.name, cards: q.hand.slice(), min: 1, src: 'hand', ctx: c });
        await g.giveCard(q, c.p, cs[0], 'liandong');
      } } },
    ai: {
      use: function () { return true; },
      give: function (g, me, req) { var ally = AI.pAlly(g, me, req.ctx.p.seat) > 0.6; return [byVal(g, me, req.cards, ally)[0].id]; }
    }
  });

  // ===== 六姐 =====
  def('souqu', {
    hooks: { burn: {
      can: function (g, q, c) { return c.owner === q || g.discard.indexOf(c.card) >= 0; },
      text: function (g, q, c) { return c.owner === q ? '你的情報被燒毀：發動【搜取】抽一張牌？' : c.owner.name + ' 的情報' + S.label(c.card) + '被燒毀：發動【搜取】把它加入手牌？'; },
      run: async function (g, q, c) { if (c.owner === q) await g.draw(q, 1, 'souqu'); else await g.gain(q, c.card, '搜取'); } } },
    ai: { use: function () { return true; } }
  });
  // 拷問：卡牌改用，效果在 R.kaowen。ai＝被拷問的人怎麼選（以前沒寫，電腦一律選第一項「捨棄兩張手牌」，
  // 連自己人來拷問也白丟兩張牌；2026-11-24 使用者回報電腦內鬨時發現）
  function freeBurns(me) {   // 燒了不痛的真情報：不算自己陣營勝利的顏色（特工的真情報計入 6 張與任務，不免痛）
    if (me.identity === 'te') return [];
    var col = myCol(me);
    return me.intel.filter(function (c) { return isTrue(c) && !c.lock && c.color !== col && c.color !== 'dual'; });
  }
  def('kaowen', {
    ai: {
      choose: function (g, me, req) {
        var has = function (v) { return req.options.some(function (o) { return o.value === v; }); };
        if (has('burn') && freeBurns(me).length) return 'burn';
        if (req.from != null && AI.pAlly(g, me, req.from) >= 0.5) return 'view';   // 自己人來問：給他看，不花任何代價
        if (has('discard') && me.hand.length >= 4) return 'discard';
        return 'view';
      },
      burn: function (g, me, req) {
        var free = freeBurns(me), it = req.items.filter(function (x) { return free.indexOf(x.card) >= 0; })[0] || req.items[0];
        return { seat: it.seat, cardId: it.card.id };
      }
    }
  });
  R.kaowen = async function (g, e, u, t) {
    if (!t || !t.alive) return;
    var trues = t.intel.filter(function (c) { return isTrue(c) && !c.lock; });
    var opts = [];
    if (t.hand.length >= 2) opts.push({ value: 'discard', label: '捨棄兩張手牌', cls: 'brown' });
    if (trues.length) opts.push({ value: 'burn', label: '燒毀自己一張真情報', cls: 'red' });
    opts.push({ value: 'view', label: '讓 ' + u.name + ' 檢視身分', cls: 'blue' });
    var v = await g.askOpt(t, { sk: 'kaowen', step: 'choose', text: u.name + ' 對你發動【拷問】：選一項', options: opts, from: u.seat });
    var txt = { discard: '捨棄兩張手牌', burn: '燒毀自己一張真情報', view: '讓 ' + u.name + ' 檢視身分' }[v];
    await g.emit('skillNote', { seat: t.seat, sk: 'kaowen', text: '拷問：' + txt, say: '「我選' + txt + '」' });
    await g.log(t.name + ' 被拷問，選擇' + txt);
    if (v === 'discard') await g.askDiscard(t, 2, 'kaowen');
    else if (v === 'burn') {
      var it = await g.askPickIntel(t, { sk: 'kaowen', step: 'burn', text: '【拷問】選自己一張真情報燒毀', items: trues.map(function (c) { return { seat: t.seat, card: c }; }) });
      await g.burnIntel(t, it.card, t.seat, '拷問');
    } else {
      await g.learn(u, t, t.identity);
      await g.emit('identView', { seat: u.seat, about: t.seat, identity: t.identity, why: '拷問' });
      await g.log(u.name + ' 檢視 ' + t.name + ' 的身分：' + S.CAMP[t.identity], { only: [u.seat, t.seat], pub: u.name + ' 檢視了 ' + t.name + ' 的身分' });
    }
  };

  // ===== 福爾摩斯 =====
  def('xiansuo', {
    hooks: { discard: {
      forced: true, silent: true,   // 直接問要拿哪一張（可以不拿）；真的拿了才算發動
      can: function (g, q, c) { return c.p !== q && c.cards.some(function (x) { return g.discard.indexOf(x) >= 0; }); },
      run: async function (g, q, c) {
        var avail = c.cards.filter(function (x) { return g.discard.indexOf(x) >= 0; });
        var cs = await g.askCards(q, { sk: 'xiansuo', step: 'pick', text: '【線索】' + c.p.name + ' 棄了牌：選一張加入手牌，或不拿', cards: avail, min: 1, src: 'show', cancel: true, ctx: c });
        if (!cs || !cs.length) return;
        await g.emit('skillUse', { seat: q.seat, sk: 'xiansuo' });
        await g.gain(q, cs[0], '線索');
      } } },
    ai: { pick: function (g, me, req) { var b = byVal(g, me, req.cards, true)[0]; return AI.keepVal(g, me, b) >= 3 ? [b.id] : null; } }
  });
  def('zhenxiang', {
    main: {
      can: function (g, p) { return p.hand.length >= 4 && R.zhenxiangSeats(g, p).length > 0; },
      pay: async function (g, p) {
        var s = await g.askSeat(p, { sk: 'zhenxiang', step: 'target', text: '【真相】捨棄所有手牌（' + p.hand.length + ' 張），宣言一名玩家的身分並檢視。先選要宣言誰', seats: R.zhenxiangSeats(g, p), cancel: true });
        if (s == null) return null;
        var camp = await g.askOpt(p, { sk: 'zhenxiang', step: 'camp', text: '宣言 ' + g.N(s) + ' 的身分', target: s,
          options: g.camps.map(function (k) { return { value: k, label: '他是' + S.CAMP[k], cls: k === 'jun' ? 'blue' : 'red' }; }).concat([{ value: null, label: '取消', cls: 'brown' }]) });
        if (!camp) return null;
        await g.discardCards(p, p.hand.slice(), 'zhenxiang');
        return { target: s, camp: camp, text: '，宣言 ' + g.N(s) + ' 是' + S.CAMP[camp] };
      },
      resolve: async function (g, p, d) {
        var t = g.players[d.target];
        if (!t.alive) return;
        if (t.identity === d.camp) {
          await g.log('【真相】宣言正確');
          await g.revealIdentity(t, '真相');
          var items = t.intel.filter(function (c) { return !c.lock; }).map(function (c) { return { seat: t.seat, card: c }; });
          if (!items.length) return;
          var it = await g.askPickIntel(p, { sk: 'zhenxiang', step: 'take', text: '【真相】選 ' + t.name + ' 的一張情報，由你成功接收', items: items });
          t.intel.splice(t.intel.indexOf(it.card), 1);
          await g.emit('intelMove', { from: t.seat, to: p.seat, card: it.card });
          await g.giveIntel(p, it.card, p.seat, '真相');
        } else {
          await g.log('【真相】宣言錯誤');
          await g.learn(p, t, t.identity);
          await g.emit('identView', { seat: p.seat, about: t.seat, identity: t.identity, why: '真相' });
          await g.log(p.name + ' 檢視 ' + t.name + ' 的身分：' + S.CAMP[t.identity], { only: [p.seat, t.seat], pub: p.name + ' 檢視了 ' + t.name + ' 的身分' });
          await g.revealIdentity(p, '真相');
        }
      }
    },
    ai: {
      main: function (g, me) { return !!R.aiZhenxiang(g, me); },
      target: function (g, me) { var z = R.aiZhenxiang(g, me); return z ? z.seat : null; },
      camp: function (g, me, req) { var z = R.aiZhenxiang(g, me); return z && z.seat === req.target ? z.camp : null; },
      take: function (g, me, req) {
        var best = null;
        req.items.forEach(function (it) { var v = AI.recvVal(g, me, me, it.card.color) - AI.recvVal(g, me, g.players[it.seat], it.card.color) * 0; if (!best || v > best.v) best = { v: v, it: it }; });
        return { seat: best.it.seat, cardId: best.it.card.id };
      }
    }
  });
  R.zhenxiangSeats = function (g, p) { return R.otherSeats(g, p).filter(function (s) { return !R.immune(g, g.players[s]) && !g.players[s].revealed; }); };
  R.aiZhenxiang = function (g, me) {
    var m = g.aiMem[me.seat], k = g.counts(me), col = myCol(me), best = null;
    R.others(g, me).forEach(function (t) {
      if (t.revealed || R.immune(g, t)) return;
      var kn = R.known ? R.known(g, me, t.seat) : null, camp = null, conf = 0;
      if (kn) {
        camp = kn; conf = 1;
      } else if (me.identity === 'te') {
        // 特工本人的 pAlly 永遠為 0，無法單靠 pAlly 區分軍情與潛伏，未確認身分時不盲猜
        return;
      } else if (g.pool && g.pool.te) {
        // 含特工的三陣營局：必須區分敵營與特工，單一陣營機率 >= 0.93 才宣告
        var p = AI.pAlly(g, me, t.seat);
        var pTe = Math.max(0, Math.min(1, R.pTe ? R.pTe(g, me, t) : 0));
        var enCamp = g.camps.filter(function (c) { return c !== me.identity && c !== 'te'; })[0];
        var pEn = Math.max(0, 1 - p - pTe);
        var cands = [{ camp: me.identity, p: p }, { camp: 'te', p: pTe }];
        if (enCamp) cands.push({ camp: enCamp, p: pEn });
        cands.sort(function (a, b) { return b.p - a.p; });
        camp = cands[0].camp; conf = cands[0].p;
      } else {
        var p2 = AI.pAlly(g, me, t.seat), sure = m.sure[t.seat] != null;
        conf = sure ? 1 : Math.max(p2, 1 - p2);
        camp = p2 >= 0.5 ? me.identity : g.camps.filter(function (c) { return c !== me.identity; })[0];
      }
      if (!camp || conf < 0.93) return;
      var gain = 0;
      t.intel.forEach(function (c) { if (!c.lock && (c.color === col || c.color === 'dual')) gain = Math.max(gain, k[col] + k.dual >= 2 ? 100 : (k[col] + k.dual === 1 ? 8 : 3)); });
      var v = gain * conf - me.hand.length * 1.2;
      if (v > 6 && (!best || v > best.v)) best = { v: v, seat: t.seat, camp: camp };
    });
    return best && (best.v > 60 || me.hand.length <= 5) ? best : null;
  };

  // ===== 職業殺手 =====
  var ANSHA_WHEN = ['use', 'skill', 'announce', 'accept', 'received'];
  // 燒掉自己這張真情報有多痛：軍情／潛伏＝自己陣營的顏色（雙色也算）快湊滿時很痛、敵方顏色不痛；特工＝真情報都有用
  R.burnPain = function (g, me, c) {
    var col = S.CAMP_COLOR[me.identity], k = g.counts(me);
    if (!col) return c.color === 'dual' ? 10 : 8;
    if (c.color === col || c.color === 'dual') return k[col] + k.dual >= 2 ? 30 : 10;
    return 0;
  };
  // 暗殺要付的代價：燒一張真情報或棄三張手牌（留一張假情報），挑最不痛的
  R.anshaPlan = function (g, me) {
    var best = null, bl = me.hand.filter(isBlack).length;
    if (!bl) return null;
    if (me.hand.length >= 4) best = { how: 'discard', pain: me.hand.length >= 7 ? 2 : 6 };
    me.intel.forEach(function (c) {
      if (!isTrue(c) || c.lock) return;
      var p = R.burnPain(g, me, c);
      if (!best || p < best.pain) best = { how: 'burn', card: c, pain: p };
    });
    return best;
  };
  // T 是快要湊滿的敵人（再一張自己陣營顏色就贏）
  R.enemyNear = function (g, me, T) {
    var col = S.CAMP_COLOR[me.identity]; if (!col || AI.pAlly(g, me, T.seat) > 0.3) return false;
    var en = col === 'red' ? 'blue' : 'red', k = g.counts(T), kn = R.known(g, me, T.seat);
    var mine = kn ? (S.CAMP_COLOR[kn] === en ? k[en] : 0) : Math.max(k.red, k.blue);
    return mine + k.dual >= 2;
  };
  // 其他能在別人回合直接塞假情報殺人的角色（角色朝上才算，只用公開資訊）。2026-11-26 補防範：特工常用這些技能完成殺人任務
  var KILLER_SK = { daili: 0.7, huangque: 0.7, xiangshui: 0.5, heimeigui: 0.5 };
  R.killThreat = function (g, me) {
    var risk = R.anshaThreat(g, me);
    g.players.forEach(function (X) {
      if (X === me || !X.alive || !KILLER_SK[R.vis(g, me, X)]) return;
      if (R.vis(g, me, X) === 'xiangshui' && !g.discard.some(function (c) { return c.name === 'weixian'; })) return;   // 致命一擊要棄牌堆有危險情報
      if (R.vis(g, me, X) !== 'heimeigui' && !X.hand.length) return;
      risk = Math.max(risk, (1 - AI.pAlly(g, me, X.seat)) * KILLER_SK[R.vis(g, me, X)]);
    });
    return risk;
  };
  // 有沒有看得到、還能暗殺我的敵對職業殺手（只用公開資訊：角色朝上，或公開指定過雇主；手牌數、真情報數）
  R.anshaThreat = function (g, me) {
    var risk = 0;
    g.players.forEach(function (X) {
      if (X === me || !X.alive || (R.vis(g, me, X) !== 'shashou' && X.flags.employer == null)) return;
      if (X.flags.employer === me.seat || !X.hand.length) return;   // 職業殺手不會暗殺雇主
      var res = X.hand.length >= 4 || X.intel.some(function (c) { return isTrue(c) && !c.lock; });
      if (!res) return;
      var trues = X.intel.filter(function (c) { return isTrue(c) && !c.lock; }).length;
      risk = Math.max(risk, (1 - AI.pAlly(g, me, X.seat)) * Math.min(1, 0.45 + 0.12 * Math.min(X.hand.length, 5) + 0.08 * trues));
    });
    return risk;
  };
  def('guyong', {
    hooks: {
      gameStart: {
        forced: true, can: function () { return true; },
        run: async function (g, q) {
          var s = await g.askSeat(q, { sk: 'guyong', step: 'pick', text: '【僱傭關係】指定一名玩家為雇主，並檢視他的身分', seats: R.otherSeats(g, q) });
          var t = g.players[s];
          q.flags.employer = s;
          await g.emit('mark', { seat: s, by: q.seat, kind: 'employer', text: '雇主' });
          await g.log(q.name + ' 指定 ' + t.name + ' 為雇主（僱傭關係），並檢視他的身分');
          await g.learn(q, t, t.identity);
          await g.emit('identView', { seat: q.seat, about: s, identity: t.identity, why: '僱傭關係' });
          await g.log(t.name + ' 的身分：' + S.CAMP[t.identity], { only: [q.seat] });
        } },
      received: {
        forced: true,
        can: function (g, q, c) { return q.flags.employer === c.p.seat; },
        run: async function (g, q, c) {
          if (c.card.color === 'black') { if (q.hand.length) { await g.log('雇主 ' + c.p.name + ' 收到假情報：' + q.name + ' 要棄一張手牌（僱傭關係）'); await g.askDiscard(q, 1, 'guyong'); } }
          else {
            var y = await g.askOpt(q, { sk: 'guyong', step: 'draw', text: '雇主 ' + c.p.name + ' 收到真情報：發動【僱傭關係】抽兩張牌？', options: YES, ctx: c });
            if (y === true) await g.draw(q, 2, 'guyong');
          }
        } }
    },
    ai: { pick: function (g, me, req) { return pick(g, req.seats); }, draw: function () { return true; } }
  });
  def('ansha', {
    resp: {
      when: ['announce', 'accept', 'received'],   // 畫面另外在有人用牌、發動技能、回合玩家已有兩張假情報時也問（ui.js respFilter）
      can: function (g, q, trig) {
        if (!g.turn || g.turn.seat === q.seat || !g.players[g.turn.seat].alive) return false;
        // 每個他人回合只能暗殺一次（使用者 2026-11-26：「其他回合只能暗殺一次，響應點雖然多」）
        if (g.turn.anshaUsed && g.turn.anshaUsed[q.seat]) return false;
        // 合法時機：有人用牌、發動技能、宣言傳出情報、選擇接收、成功接收（情報到達、傳回傳出者不算）
        if (trig && ANSHA_WHEN.indexOf(trig.kind) < 0) return false;
        var bl = q.hand.filter(isBlack).length;
        return bl > 0 && (q.hand.length >= 4 || q.intel.some(function (c) { return isTrue(c) && !c.lock; }));
      },
      pay: async function (g, q) {
        var T = g.players[g.turn.seat], trues = q.intel.filter(function (c) { return isTrue(c) && !c.lock; }), opts = [];
        if (trues.length) opts.push({ value: 'burn', label: '燒毀自己一張真情報', cls: 'red' });
        if (q.hand.length >= 4) opts.push({ value: 'discard', label: '捨棄三張手牌', cls: 'brown' });
        opts.push({ value: null, label: '取消', cls: 'brown' });
        var how = await g.askOpt(q, { sk: 'ansha', step: 'cost', text: '【暗殺】先付出代價，再把手牌中的一張假情報指定 ' + T.name + ' 成功接收', options: opts });
        if (!how) return null;
        if (how === 'burn') {
          var it = await g.askPickIntel(q, { sk: 'ansha', step: 'burn', text: '【暗殺】選自己一張真情報燒毀', items: trues.map(function (c) { return { seat: q.seat, card: c }; }) });
          await g.burnIntel(q, it.card, q.seat, '暗殺');
        } else {
          var blList = q.hand.filter(isBlack);
          var pickPool = blList.length === 1 ? q.hand.filter(function (c) { return c !== blList[0]; }) : q.hand.slice();
          var cs = await g.askCards(q, { sk: 'ansha', step: 'discard', text: '【暗殺】選三張手牌捨棄（必須留下一張假情報）', cards: pickPool, min: 3, src: 'hand', keepBlack: blList.length > 1 });
          if (!q.hand.filter(function (c) { return cs.indexOf(c) < 0; }).some(isBlack)) {   // 不能把假情報全棄光
            var keep = q.hand.filter(isBlack)[0];
            cs = q.hand.filter(function (c) { return c !== keep; }).slice(0, 3);
          }
          await g.discardCards(q, cs, 'ansha');
        }
        (g.turn.anshaUsed || (g.turn.anshaUsed = {}))[q.seat] = true;   // 付完代價才算用過（取消不算）
        g.tr({ t: 'ansha', by: q.seat, target: T.seat, how: how, targetBlack: g.counts(T).black });
        return { target: T.seat, text: '，目標 ' + T.name };
      },
      resolve: async function (g, q, d) {
        var T = g.players[d.target], bl = q.hand.filter(isBlack);
        if (!T.alive || !bl.length) return;
        var cs = await g.askCards(q, { sk: 'ansha', step: 'card', text: '【暗殺】選一張假情報交給 ' + T.name + ' 成功接收', cards: bl, min: 1, src: 'hand' });
        g.take(q, cs[0]);
        await g.giveIntel(T, cs[0], q.seat, '暗殺');
      }
    },
    ai: {
      resp: function (g, me) {
        var T = g.players[g.turn.seat], pa = AI.pAlly(g, me, T.seat), kb = g.counts(T).black;
        if (me.flags.employer === T.seat) return null;   // 不暗殺雇主：抽牌收益；特工任務是殺「和雇主不同陣營」的人（2026-11-26）
        var ak = R.agentKill(g, me, T);
        if (ak === true) return { val: 60 };
        if (ak === false || (me.identity === 'te' && me.role && R.KIND[R.mRole(me)] === 'kill')) return null;   // 特工：殺了不算任務的人，不值得花代價
        var plan = R.anshaPlan(g, me); if (!plan) return null;
        if (pa < 0.2 && kb >= 2) {
          // 一擊致命。代價是燒掉自己陣營快湊滿的真情報時，只有對方也是快贏的敵人才值得（2026-11-26 職業殺手專屬）
          if (plan.pain >= 30 && !R.enemyNear(g, me, T)) return null;
          return { val: 40 + (R.enemyNear(g, me, T) ? 10 : 0) };
        }
        if (pa < 0.08 && kb === 1 && me.hand.length >= 7 && plan.how === 'discard') return { val: 4 };   // 手牌多到反正要棄：先送他第二張假情報
        return null;
      },
      cost: function (g, me, req) {
        var plan = R.anshaPlan(g, me), ok = function (v) { return req.options.some(function (o) { return o.value === v; }); };
        if (plan && ok(plan.how)) return plan.how;
        return ok('discard') ? 'discard' : 'burn';
      },
      burn: function (g, me, req) {
        var plan = R.anshaPlan(g, me), hit = plan && plan.card ? req.items.filter(function (it) { return it.card === plan.card; })[0] : null;
        var b = hit || req.items.slice().sort(function (a, b2) { return R.burnPain(g, me, a.card) - R.burnPain(g, me, b2.card); })[0];
        return { seat: b.seat, cardId: b.card.id };
      },
      discard: function (g, me, req) {
        var bl = req.cards.filter(isBlack);
        var pool = req.keepBlack && bl.length ? req.cards.filter(function (c) { return c !== byVal(g, me, bl)[0]; }) : req.cards;
        return byVal(g, me, pool).slice(0, 3).map(function (c) { return c.id; });
      },
      card: function (g, me, req) { return [R.worst(g, me, req.cards).id]; }
    }
  });

  // ===== 致命香水 =====
  var isWx = function (c) { return c.name === 'weixian'; };
  def('zhiming', {
    hooks: { turnEnd: {
      can: function (g, q, c) { return c.p !== q && c.p.alive && q.hand.length >= 1 && (g.discard.some(isWx) || q.hand.some(isWx)); },
      text: function (g, q, c) { return c.p.name + ' 回合結束：發動【致命一擊】捨棄一張手牌，然後把棄牌堆的一張【危險情報】指定他成功接收？'; },
      run: async function (g, q, c) {
        var cs = await g.askCards(q, { sk: 'zhiming', step: 'cost', text: '【致命一擊】捨棄一張手牌（可以棄危險情報，再把它指定出去）', cards: q.hand.slice(), min: 1, src: 'hand' });
        await g.discardCards(q, cs, 'zhiming');
        var wx = g.discard.filter(isWx);
        if (!wx.length || !c.p.alive) return;
        var card = wx[wx.length - 1];
        R.fromDiscard(g, card);
        await g.giveIntel(c.p, card, q.seat, '致命一擊');
      } } },
    ai: {
      use: function (g, me, req) {
        var X = req.ctx.p, pa = AI.pAlly(g, me, X.seat), kb = g.counts(X).black, ak = R.agentKill(g, me, X);
        if (ak !== null) return ak;   // 特工：殺了會毀掉任務（老槍、鋼鐵特工還沒人死）就不用；殺了能完成任務就用（2026-11-26）
        return pa < 0.2 && (kb >= 2 || (kb === 1 && pa < 0.1 && me.hand.length >= 3));
      },
      cost: function (g, me, req) { var w = req.cards.filter(isWx)[0]; return [w ? w.id : R.worst(g, me, req.cards).id]; }
    }
  });

  // ===== 老金（狀態角色）=====
  R.qicheCards = function (g, card) { return g.discard.filter(function (c) { return c.send === 'mi' && !S.colorMatch(card, c.color) && !S.colorMatch(c, card.color); }); };
  def('qiche', {
    hooks: { placed: {
      can: function (g, q, c) { return c.p === q && R.qicheCards(g, c.card).length > 0; },
      text: function (g, q, c) { return '你收到' + S.cardText(c.card) + '：發動【棄車保帥】隱藏角色，再從棄牌堆選一張不同顏色的密電成功接收？'; },
      run: async function (g, q, c) {
        await g.flip(q, true, 'qiche');
        var list = R.qicheCards(g, c.card);
        var cs = await g.askCards(q, { sk: 'qiche', step: 'pick', text: '【棄車保帥】選棄牌堆一張與' + COLW[c.card.color] + '不同顏色的密電，由你成功接收', cards: list, min: 1, src: 'show', ctx: c });
        R.fromDiscard(g, cs[0]);
        await g.giveIntel(q, cs[0], q.seat, '棄車保帥');
      } } },
    ai: {
      use: function (g, me, req) { var b = R.aiQiche(g, me, req.ctx); return !!b && b.v > 2; },
      pick: function (g, me, req) { var b = R.aiQiche(g, me, req.ctx); return [b ? b.c.id : req.cards[0].id]; }
    }
  });
  R.aiQiche = function (g, me, c) {
    var best = null;
    R.qicheCards(g, c.card).forEach(function (x) { var v = AI.recvVal(g, me, me, x.color) + (x.lock ? 0.5 : 0); if (!best || v > best.v) best = { v: v, c: x }; });
    return best;
  };
  def('pofu', {
    hooks: { turnEnd: {
      can: function (g, q, c) { return c.p === q && q.hand.length >= 2 && g.deck.length + g.discard.length > 0 && R.otherSeats(g, q).length > 0; },
      text: function () { return '回合結束：發動【破釜沉舟】暴露角色、捨棄兩張手牌，再檢視牌庫底一張牌，指定一名其他玩家成功接收？'; },
      run: async function (g, q) {
        await g.flip(q, false, 'pofu');
        var cs = await g.askCards(q, { sk: 'pofu', step: 'cost', text: '【破釜沉舟】選兩張手牌捨棄', cards: q.hand.slice(), min: 2, src: 'hand' });
        await g.discardCards(q, cs, 'pofu');
        var card = await R.takeBottom(g);
        if (!card || !q.alive) { if (card) g.deck.unshift(card); return; }
        await g.emit('view', { seat: q.seat, cards: [card], why: 'pofu' });
        await g.log(q.name + ' 檢視牌庫底：' + S.cardText(card), { only: [q.seat], pub: q.name + ' 檢視了牌庫底的一張牌' });
        var s = await g.askSeat(q, { sk: 'pofu', step: 'target', text: '牌庫底是 ' + S.cardText(card) + '：指定誰成功接收', seats: R.otherSeats(g, q), card: card });
        await g.giveIntel(g.players[s], card, q.seat, '破釜沉舟');
      } } },
    ai: {
      use: function (g, me) {
        if (me.identity === 'te' && R.mRole(me) === 'laojin' && stdA(me, 'alaojin') && me.role === 'laojin') return me.hand.length >= 3;   // 標準特工老金：用破釜沉舟重新翻開，下次收情報又能棄車保帥
        return me.hand.length >= 4 || (me.hand.length >= 2 && !!R.killTarget(g, me));
      },
      cost: function (g, me, req) { return byVal(g, me, req.cards).slice(0, 2).map(function (c) { return c.id; }); },
      target: function (g, me, req) { return R.bestGive(g, me, [req.card], req.seats).seat; }
    }
  });
  // 有沒有存有兩張假情報、幾乎確定是敵人的玩家（給一張假情報就能殺死）
  R.killTarget = function (g, me, seats) {
    var best = null;
    (seats || R.otherSeats(g, me)).forEach(function (s) {
      var q = g.players[s], p = AI.pAlly(g, me, s);
      if (!q.alive || g.counts(q).black < 2 || p >= (AI.std(me) && !AI.STD_OFF.killMargin ? 0.22 * AI.STD.killMargin : 0.22)) return;   // 技能殺人：標準以上門檻乘 killMargin
      if (!best || p < best.p) best = { seat: s, p: p };
    });
    return best ? best.seat : null;
  };

  // ===== 黃雀（狀態角色）=====
  def('qiancang', {
    hooks: { turnEnd: {
      can: function (g, q, c) { return c.p === q && R.others(g, q).some(function (x) { return x.hand.length > 3; }); },
      text: function () { return '回合結束：發動【潛藏伏擊】隱藏角色，抽一名手牌超過三張的玩家一張手牌（超過四張則兩張）？'; },
      run: async function (g, q) {
        await g.flip(q, true, 'qiancang');
        var seats = R.others(g, q).filter(function (x) { return x.hand.length > 3; }).map(function (x) { return x.seat; });
        if (!seats.length) return;
        var s = await g.askSeat(q, { sk: 'qiancang', step: 'target', text: '【潛藏伏擊】選一名手牌超過三張的玩家', seats: seats });
        var t = g.players[s];
        await g.takeRandom(t, q, t.hand.length > 4 ? 2 : 1, 'qiancang');
      } } },
    ai: {
      use: function (g, me) { return R.others(g, me).some(function (x) { return x.hand.length > 3 && AI.foe(g, me, x.seat); }); },   // 有把握的敵人手牌夠多才發動
      target: function (g, me, req) { return req.seats.slice().sort(function (a, b) { return (AI.pAlly(g, me, a) - g.players[a].hand.length * 0.05) - (AI.pAlly(g, me, b) - g.players[b].hand.length * 0.05); })[0]; }
    }
  });
  def('huangqueSk', {
    hooks: { received: {
      can: function (g, q, c) { return c.p !== q && g.turn && g.turn.seat !== q.seat && isTrue(c.card) && q.hand.some(isBlack); },
      text: function (g, q, c) { return c.p.name + ' 成功接收真情報：發動【黃雀在後】暴露角色，把手牌中的一張假情報指定一名玩家成功接收？'; },
      run: async function (g, q, c) {
        await g.flip(q, false, 'huangqueSk');
        var bl = q.hand.filter(isBlack);
        if (!bl.length) return;
        var cs = await g.askCards(q, { sk: 'huangqueSk', step: 'card', text: '【黃雀在後】選一張假情報', cards: bl, min: 1, src: 'hand' });
        var s = await g.askSeat(q, { sk: 'huangqueSk', step: 'target', text: '【黃雀在後】指定誰成功接收 ' + S.cardText(cs[0]), seats: R.aliveSeats(g), card: cs[0] });
        g.take(q, cs[0]);
        await g.giveIntel(g.players[s], cs[0], q.seat, '黃雀在後');
      } } },
    ai: {
      use: function (g, me) { return R.killTarget(g, me, null, 'huangque') != null; },
      card: function (g, me, req) { var lk = req.cards.filter(function (c) { return c.lock; })[0]; return [(lk || R.worst(g, me, req.cards)).id]; },
      target: function (g, me, req) {   // 不選自己（同分時曾把第三張假情報給自己而死，2026-11-26）
        var ss = req.seats.filter(function (s) { return s !== me.seat; }); if (!ss.length) ss = req.seats;
        var k = R.killTarget(g, me, ss, 'huangque'); return k != null ? k : R.bestGive(g, me, [req.card], ss).seat;
      }
    }
  });

  // ===== 戴笠（狀態角色）=====
  def('yunchou', {
    hooks: { received: {
      can: function (g, q, c) { return c.p === q && isTrue(c.card) && g.deck.length + g.discard.length > 0; },
      text: function () { return '你成功接收真情報：發動【運籌帷幄】隱藏角色，檢視牌庫頂五張牌並重新排列？'; },
      run: async function (g, q) {
        await g.flip(q, true, 'yunchou');
        var prevEmpty = g.deckEmpty, prevCycles = g.deckCycles;
        var top = await R.takeTop(g, 5);
        if (!top.length) return;
        var nb = Math.min(2, top.length);
        var bottom = await g.askCards(q, { sk: 'yunchou', step: 'bottom', text: '【運籌帷幄】牌庫頂 ' + top.length + ' 張：選 ' + nb + ' 張放到牌庫底', cards: top, min: nb, max: nb, src: 'show' });
        var rest = top.filter(function (c) { return bottom.indexOf(c) < 0; }), order = [];
        while (rest.length > 1) {
          var c1 = await g.askCards(q, { sk: 'yunchou', step: 'top', text: '【運籌帷幄】選放在牌庫頂第 ' + (order.length + 1) + ' 張的牌' + (order.length ? '' : '（下一次抽牌最先抽到）'), cards: rest, min: 1, src: 'show' });
          order.push(c1[0]); rest.splice(rest.indexOf(c1[0]), 1);
        }
        order = order.concat(rest);
        bottom.forEach(function (c) { g.deck.unshift(c); });
        for (var i = order.length - 1; i >= 0; i--) g.deck.push(order[i]);
        if (g.deckCycles === prevCycles && g.deck.length > 0) g.deckEmpty = prevEmpty;
        await g.emit('putTop', { seat: q.seat, n: order.length, bottom: bottom.length });
        await g.log(q.name + ' 重新排列牌庫頂（運籌帷幄）：' + order.map(S.cardText).join('、') + '；放到牌庫底：' + bottom.map(S.cardText).join('、'), { only: [q.seat], pub: q.name + ' 檢視並重新排列了牌庫頂的牌（運籌帷幄）' });
      } } },
    ai: {
      use: function () { return true; },
      bottom: function (g, me, req) { var ally = AI.pAlly(g, me, g.next(g.turn.seat, 1)) > 0.6 || g.next(g.turn.seat, 1) === me.seat; return byVal(g, me, req.cards, !ally).slice(0, req.min).map(function (c) { return c.id; }); },
      top: function (g, me, req) { var nx = g.next(g.turn.seat, 1), ally = nx === me.seat || AI.pAlly(g, me, nx) > 0.6; return [byVal(g, me, req.cards, ally)[0].id]; }
    }
  });
  def('xiaoli', {
    hooks: { received: {
      can: function (g, q, c) { return c.p !== q && c.p.alive && isTrue(c.card) && g.discard.some(isBlack); },
      text: function (g, q, c) { return c.p.name + ' 成功接收真情報：發動【笑裡藏刀】暴露角色，選棄牌堆一張假情報讓他成功接收？'; },
      run: async function (g, q, c) {
        await g.flip(q, false, 'xiaoli');
        var bl = g.discard.filter(isBlack);
        if (!bl.length || !c.p.alive) return;
        var cs = await g.askCards(q, { sk: 'xiaoli', step: 'card', text: '【笑裡藏刀】選棄牌堆一張假情報，由 ' + c.p.name + ' 成功接收', cards: bl.slice().reverse(), min: 1, src: 'show' });
        R.fromDiscard(g, cs[0]);
        await g.giveIntel(c.p, cs[0], q.seat, '笑裡藏刀');
      } } },
    ai: {
      use: function (g, me, req) {
        var X = req.ctx.p, pa = AI.pAlly(g, me, X.seat), kb = g.counts(X).black, ak = R.agentKill(g, me, X);
        if (ak !== null) return ak;
        return (pa < 0.2 && kb >= 2) || (pa < 0.08 && kb === 1 && once(g, me, 'xl' + X.seat, 0.35));
      },
      card: function (g, me, req) { var lk = req.cards.filter(function (c) { return c.lock; })[0]; return [(lk || req.cards[0]).id]; }
    }
  });

  // ===== 閃靈（狀態角色）=====
  def('zhuangtian', {
    main: {
      can: function (g, p) { return p.hand.some(function (c) { return c.name === 'shipo' || c.name === 'mimi'; }); },
      pay: async function (g, p) {
        var list = p.hand.filter(function (c) { return c.name === 'shipo' || c.name === 'mimi'; });
        var cs = await g.askCards(p, { sk: 'zhuangtian', step: 'pick', text: '【裝填】捨棄一張識破或秘密下達，然後隱藏角色', cards: list, min: 1, src: 'hand', cancel: true });
        if (!cs || !cs.length) return null;
        await g.discardCards(p, cs, 'zhuangtian');
        return { text: '' };
      },
      resolve: async function (g, p) { await g.flip(p, true, 'zhuangtian'); }
    },
    ai: {
      main: function (g, me) { return me.hand.some(function (c) { return c.name === 'mimi'; }) || me.hand.filter(function (c) { return c.name === 'shipo'; }).length >= 2; },
      pick: function (g, me, req) { var m = req.cards.filter(function (c) { return c.name === 'mimi'; })[0]; return [(m || req.cards[0]).id]; }
    }
  });
  R.snipeItems = function (g, q, only) {
    var out = [];
    g.players.forEach(function (o) { if (o.alive && o !== q && (only == null || o.seat === only)) o.intel.forEach(function (c) { if (!c.lock) out.push({ seat: o.seat, card: c }); }); });
    return out;
  };
  // 燒掉哪一張情報最划算（拆敵人快湊齊的、救自己人快死的）
  R.aiBurnPick = function (g, me, items) {
    var best = null, col = myCol(me), en = enCol(me), isTe = me.identity === 'te';
    var protectNoDeath = isTe && !!R.noDeath && R.noDeath(me) && !g.deaths.length;
    items.forEach(function (it) {
      var o = g.players[it.seat], k = g.counts(o), p = AI.pAlly(g, me, o.seat), c = it.card.color, v = 0;
      if (isTe) {
        if (c === 'black') v = protectNoDeath && k.black >= 2 ? 28 : -4;
        else {
          var rThr = (c === 'red' || c === 'dual') ? (k.red + k.dual >= 2 ? 30 : 3) : 0;
          var bThr = (c === 'blue' || c === 'dual') ? (k.blue + k.dual >= 2 ? 30 : 3) : 0;
          v = Math.max(rThr, bThr);
        }
      } else if (c === 'black') v = p * (k.black >= 2 ? 28 : 3) - (1 - p) * 4;
      else {
        if (c === en || c === 'dual') v += (1 - p) * (k[en] + k.dual >= 2 ? 30 : 3);
        if (c === col || c === 'dual') v -= p * (k[col] + k.dual >= 2 ? 30 : 4);
      }
      if (!best || v > best.v) best = { v: v, it: it };
    });
    return best;
  };
  def('juji', {
    resp: {
      when: ['received', 'accept', 'announce', 'arrive', 'return', 'use', 'skill'],
      can: function (g, q) { return !!g.turn && g.turn.seat !== q.seat && R.snipeItems(g, q).length > 0; },
      pay: async function (g, q) {
        var it = await g.askPickIntel(q, { sk: 'juji', step: 'pick', text: '【狙擊】暴露角色，燒毀他人一張情報：選一張', items: R.snipeItems(g, q), cancel: true });
        if (!it) return null;
        await g.flip(q, false, 'juji');
        return { seat: it.seat, cardId: it.card.id, text: '，要燒毀 ' + g.N(it.seat) + ' 的' + S.cardText(it.card) };
      },
      resolve: async function (g, q, d) {
        var o = g.players[d.seat], c = null;
        o.intel.forEach(function (x) { if (x.id === d.cardId) c = x; });
        if (o.alive && c) await g.burnIntel(o, c, q.seat, '狙擊');
      }
    },
    arrive: {
      can: function (g, p) { return !!g.turn && g.turn.seat !== p.seat && R.snipeItems(g, p).length > 0; },
      run: async function (g, p) {
        var data = await SK.juji.resp.pay(g, p);
        if (!data) return null;
        var e = { id: ++g.uid, user: p.seat, skill: 'juji', data: data };
        await g.emit('skill', { seat: p.seat, sk: 'juji', entry: e });
        await g.log(p.name + ' 發動【狙擊】' + (data.text || ''));
        await g.respond({ kind: 'skill', actor: p.seat, skill: e });
        if (p.alive) await SK.juji.resp.resolve(g, p, data);
        await g.emit('skillDone', { entry: e });
        return { type: 'stay' };
      }
    },
    ai: {
      resp: function (g, me) { var b = R.aiBurnPick(g, me, R.snipeItems(g, me)); return b && b.v >= 18 ? { val: b.v } : null; },
      arrive: function (g, me) { var b = R.aiBurnPick(g, me, R.snipeItems(g, me)); return !!b && b.v >= 18; },
      pick: function (g, me, req) { var b = R.aiBurnPick(g, me, req.items); return { seat: b.it.seat, cardId: b.it.card.id }; }
    }
  });

  // ===== 峨眉峰（狀態角色）=====
  def('jizhongji', {
    resp: {
      when: ['accept'],
      can: function (g, q, trig) { return trig.kind === 'accept' && trig.actor !== q.seat && !(trig.skUsed && trig.skUsed[q.seat + ':emeifeng_accept']) && R.snipeItems(g, q, trig.actor).length > 0 && (q.hand.some(function (c) { return c.name === 'poyi'; }) || q.hand.length >= 2); },
      pay: async function (g, q, trig) {
        var X = g.players[trig.actor];
        var it = await g.askPickIntel(q, { sk: 'jizhongji', step: 'pick', text: '【計中計】燒毀 ' + X.name + ' 的一張情報：選一張', items: R.snipeItems(g, q, X.seat), cancel: true, trig: trig });
        if (!it) return null;
        var py = q.hand.filter(function (c) { return c.name === 'poyi'; }), cost;
        var opts = [];
        if (py.length) opts.push({ value: 'poyi', label: '捨棄一張破譯', cls: 'blue' });
        if (q.hand.length >= 2) opts.push({ value: 'two', label: '捨棄兩張手牌', cls: 'brown' });
        var how = opts.length > 1 ? await g.askOpt(q, { sk: 'jizhongji', step: 'how', text: '【計中計】付出代價', options: opts }) : opts[0].value;
        if (how === 'poyi') cost = py.length > 1 ? await g.askCards(q, { sk: 'jizhongji', step: 'poyiCost', text: '【計中計】選一張破譯捨棄', cards: py, min: 1, src: 'hand' }) : [py[0]];
        else cost = await g.askCards(q, { sk: 'jizhongji', step: 'cost', text: '【計中計】選兩張手牌捨棄', cards: q.hand.slice(), min: 2, src: 'hand' });
        (trig.skUsed || (trig.skUsed = {}))[q.seat + ':emeifeng_accept'] = true;
        await g.flip(q, true, 'jizhongji');
        await g.discardCards(q, cost, 'jizhongji');
        return { seat: it.seat, cardId: it.card.id, text: '，要燒毀 ' + X.name + ' 的' + S.cardText(it.card) };
      },
      resolve: async function (g, q, d) {
        var o = g.players[d.seat], c = null;
        o.intel.forEach(function (x) { if (x.id === d.cardId) c = x; });
        if (o.alive && c) await g.burnIntel(o, c, q.seat, '計中計');
      }
    },
    ai: {
      resp: function (g, me, req) { var b = R.aiBurnPick(g, me, R.snipeItems(g, me, req.trig.actor)); return b && b.v >= 20 ? { val: b.v } : null; },
      pick: function (g, me, req) { var b = R.aiBurnPick(g, me, req.items); return { seat: b.it.seat, cardId: b.it.card.id }; },
      how: function (g, me, req) { return req.options[0].value; },
      poyiCost: function (g, me, req) { return [R.worst(g, me, req.cards).id]; },
      cost: function (g, me, req) { return byVal(g, me, req.cards).slice(0, 2).map(function (c) { return c.id; }); }
    }
  });
  def('jieshang', {
    resp: {
      when: ['accept'],
      can: function (g, q, trig) { return trig.kind === 'accept' && trig.actor !== q.seat && !(trig.skUsed && trig.skUsed[q.seat + ':emeifeng_accept']) && !!g.transit && !!g.transit.card; },
      pay: async function (g, q, trig) {
        var ok = await g.askOpt(q, { sk: 'jieshang', step: 'confirm', text: '【截上截】暴露角色，搶下這份情報（由你成功接收）？', options: GO, trig: trig });
        if (ok !== true) return null;
        (trig.skUsed || (trig.skUsed = {}))[q.seat + ':emeifeng_accept'] = true;
        await g.flip(q, false, 'jieshang');
        return { text: '，要搶下 ' + g.N(trig.actor) + ' 面前的情報' };
      },
      resolve: async function (g, q, d, trig) {
        if (trig && trig.kind === 'accept' && !trig.redirect && q.alive) {
          trig.redirect = { type: 'jieshang', to: q.seat };
          await g.emit('intercept', { by: q.seat, from: trig.actor, sk: 'jieshang' });
          await g.log(q.name + ' 截上截：情報改由他成功接收');
        }
      }
    },
    ai: {
      resp: function (g, me, req) {
        var c = AI.knownColor(g, me), k = g.counts(me), col = myCol(me), X = g.players[req.trig.actor], kx = g.counts(X), px = AI.pAlly(g, me, X.seat);
        if (c == null || c === 'black') return null;
        if ((c === col || c === 'dual') && k.black < 3) { var mineN = k[col] + k.dual; if (mineN >= 2) return { val: 60 }; if (px < 0.5) return { val: 6 }; }
        if (c === enCol(me) && px < 0.25 && kx[c] + kx.dual >= 2) return { val: 30 };
        return null;
      },
      confirm: function () { return true; }
    }
  });

  // ===== 刀鋒（狀態角色）=====
  def('shayi', {
    hooks: { cardUse: {
      can: function (g, q, c) { return c.e.user !== q.seat && (c.e.target === q.seat || c.e.target2 === q.seat) && (!c.e.alt || c.e.alt === 'jimin') && ['shitan', 'suoding', 'lijian', 'weixian'].indexOf(c.e.name) >= 0; },
      text: function (g, q, c) { return g.N(c.e.user) + ' 對你使用' + S.label(c.e.card) + '：發動【殺意】隱藏角色並抽一張牌？'; },
      run: async function (g, q) { await g.flip(q, true, 'shayi'); await g.draw(q, 1, 'shayi'); } } },
    ai: { use: function () { return true; } }
  });
  def('liangjian', {
    arrive: {
      can: function (g, p) { return !!g.turn && g.turn.seat !== p.seat && !!g.transit && !!g.transit.card && !g.transit.faceUp && R.otherSeats(g, p).length > 0; },
      run: async function (g, p) {
        var t = g.transit;
        var ok = await g.askOpt(p, { sk: 'liangjian', step: 'confirm', text: '【亮劍】暴露角色並翻開這份情報，然後指定一名其他玩家接收（他不能拒收）？', options: GO });
        if (ok !== true) return null;
        await g.flip(p, false, 'liangjian');
        t.faceUp = true;
        await g.emit('flipIntel', { by: p.seat, card: t.card });
        await g.log(p.name + ' 發動【亮劍】翻開情報：' + S.cardText(t.card));
        var s = await g.askSeat(p, { sk: 'liangjian', step: 'target', text: '情報是 ' + S.cardText(t.card) + '：指定誰接收（他不能拒收）', seats: R.otherSeats(g, p), card: t.card });
        await g.emit('transfer', { by: p.seat, to: s, sk: 'liangjian' });
        await g.log(p.name + ' 把情報傳給 ' + g.N(s) + '，他必須接收（亮劍）');
        return { type: 'transfer', to: s, by: p.seat, direct: true };   // 直接進入情報接收（規格第 10 節）
      }
    },
    ai: {
      arrive: function (g, me, req) {
        var t = g.transit, c = AI.knownColor(g, me), k = g.counts(me), foe = R.otherSeats(g, me).some(function (s) { return AI.foe(g, me, s); });
        if (stdA(me, 'aliang') && me.identity === 'te') {   // 標準：有人已有兩張假情報、他死了算我的任務——翻開，是假情報就塞給他
          var best = 0;
          R.otherSeats(g, me).forEach(function (s) { var q = g.players[s]; if (q.alive && g.counts(q).black >= 2) best = Math.max(best, AI.recvVal(g, me, q, 'black')); });
          if (best > 20) { var pb = c ? (c === 'black' ? 1 : 0) : AI.evUnknown(g, me, t).pBlack; if (pb * best > 12) return true; }
        }
        if (!foe) return false;
        if (c === 'black') return !req.canReject || k.black >= 1;
        if (c != null) return false;
        var ev = AI.evUnknown(g, me, t);
        return ev.pBlack > (req.canReject ? 0.5 : 0.32) && (k.black >= 1 || !req.canReject);
      },
      confirm: function () { return true; },
      target: function (g, me, req) { return R.bestGive(g, me, [req.card], req.seats).seat; }
    }
  });

  // ===== 譯電員（狀態角色）=====
  def('fanzhen', {
    hooks: { cardUse: {
      can: function (g, q, c) { return c.e.user !== q.seat && (c.e.name === 'shipo' || c.e.name === 'poyi'); },
      text: function (g, q, c) { return g.N(c.e.user) + ' 使用' + S.label(c.e.card) + '：發動【反偵】隱藏角色並抽一張牌？'; },
      run: async function (g, q) { await g.flip(q, true, 'fanzhen'); await g.draw(q, 1, 'fanzhen'); } } },
    ai: { use: function () { return true; } }
  });
  var suyiCan = function (g, q) { var t = g.transit; return !!g.turn && g.turn.seat !== q.seat && !!t && !!t.card && !t.faceUp && !(t.suyiSeen && t.suyiSeen.has(q.seat)); };
  async function suyiResolve(g, q, trig) {
    var t = g.transit;
    if (!t || !t.card || t.faceUp) return;
    t.seen.add(q.seat);
    (t.suyiSeen || (t.suyiSeen = new Set())).add(q.seat);
    await g.emit('peek', { seat: q.seat, card: t.card, why: '速譯' });
    await g.log(q.name + ' 速譯：這份情報是 ' + S.cardText(t.card), { only: [q.seat], pub: q.name + ' 檢視了傳遞中的情報（速譯）' });
    var v = await g.askOpt(q, { sk: 'suyi', step: 'flip', text: '情報是 ' + S.cardText(t.card) + '：要翻開它並抽一張牌嗎？', trig: trig,
      options: [{ value: true, label: '翻開並抽一張', cls: 'gold' }, { value: false, label: '不翻開', cls: 'brown' }] });
    if (v === true && t.card && !t.faceUp) {
      t.faceUp = true;
      await g.emit('flipIntel', { by: q.seat, card: t.card });
      await g.log(q.name + ' 把情報翻開：' + S.cardText(t.card));
      await g.draw(q, 1, 'suyi');
    }
  }
  def('suyi', {
    resp: {
      when: ['arrive', 'accept', 'return'],
      can: suyiCan,
      pay: async function (g, q) { await g.flip(q, false, 'suyi'); return { text: '，檢視傳遞中的情報' }; },
      resolve: async function (g, q, d, trig) { await suyiResolve(g, q, trig); }
    },
    arrive: {
      can: suyiCan,
      run: async function (g, p) {
        await g.flip(p, false, 'suyi');
        var e = { id: ++g.uid, user: p.seat, skill: 'suyi', data: { text: '，檢視傳遞中的情報' } };
        await g.emit('skill', { seat: p.seat, sk: 'suyi', entry: e });
        await g.log(p.name + ' 發動【速譯】，檢視傳遞中的情報');
        await g.respond({ kind: 'skill', actor: p.seat, skill: e });
        if (p.alive) await suyiResolve(g, p, null);
        await g.emit('skillDone', { entry: e });
        return { type: 'stay' };
      }
    },
    ai: {
      resp: function (g, me, req) { var t = g.transit; return t && !t.seen.has(me.seat) && once(g, me, 'sy' + t.id, req.trig.kind === 'accept' ? 0.45 : 0.3) ? { val: 3 } : null; },
      arrive: function (g, me, req) {
        var t = g.transit;
        if (!t || !t.card || t.faceUp || t.seen.has(me.seat) || AI.knownColor(g, me) != null) return false;
        if (req.canReject && (g.counts(me).black >= 1 || once(g, me, 'sy' + t.id, 0.55))) return true;
        if (!req.canReject && me.hand.some(function (c) { return c.name === 'zhuanyi'; })) return true;
        return false;
      },
      flip: function (g, me, req) {
        var t = g.transit, c = t.card.color, X = req.trig ? req.trig.actor : t.holder, px = pA(g, me, X);
        if (c === 'black') return px > 0.5;
        if (c === myCol(me) || c === 'dual') return px > 0.5;
        return px < 0.5;
      }
    }
  });

  // ===== 蝮蛇（狀態角色）=====
  var wuxianMain = {
    can: function (g, p) { return p.hand.length === 0; },
    pay: async function (g, p) { await g.flip(p, true, 'wuxian'); return { text: '' }; },
    resolve: async function (g, p) { await g.draw(p, 2, 'wuxian'); }
  };
  var wuxianArrive = {
    can: function (g, p) { return p.hand.length === 0; },
    run: async function (g, p) {
      await g.flip(p, true, 'wuxian');
      var e = { id: ++g.uid, user: p.seat, skill: 'wuxian', data: { text: '' } };
      await g.emit('skill', { seat: p.seat, sk: 'wuxian', entry: e });
      await g.log(p.name + ' 發動【無限彈藥】');
      await g.respond({ kind: 'skill', actor: p.seat, skill: e });
      if (p.alive) await g.draw(p, 2, 'wuxian');
      await g.emit('skillDone', { entry: e });
      return { type: 'stay' };
    }
  };
  def('wuxian', {
    main: wuxianMain,
    resp: { when: ['received', 'accept', 'announce', 'use', 'arrive', 'return', 'skill'], can: function (g, q) { return q.hand.length === 0; }, pay: wuxianMain.pay, resolve: function (g, q) { return wuxianMain.resolve(g, q); } },
    arrive: wuxianArrive,
    ai: { main: function () { return true; }, resp: function () { return { val: 12 }; }, arrive: function () { return true; } }
  });
  def('zhanshu', {
    hooks: { beforeDraw: {
      can: function (g, q, c) { return c.p === q && !c.skip; },
      text: function () { return '【戰術大師】暴露角色，這回合改成抽別人的手牌：一名玩家最多兩張，或兩名玩家各一張？'; },
      run: async function (g, q, c) {
        await g.flip(q, false, 'zhanshu');
        c.skip = true;
        var cands = R.others(g, q).filter(function (x) { return x.hand.length > 0; }).map(function (x) { return x.seat; });
        if (!cands.length) { await g.log('沒有人有手牌，' + q.name + ' 這回合抽不到牌'); return; }
        var mode = 'one';
        if (cands.length >= 2) mode = await g.askOpt(q, { sk: 'zhanshu', step: 'mode', text: '【戰術大師】怎麼抽？', options: [{ value: 'one', label: '一名玩家兩張', cls: 'gold' }, { value: 'two', label: '兩名玩家各一張', cls: 'blue' }] });
        var s1 = await g.askSeat(q, { sk: 'zhanshu', step: 'target', text: '【戰術大師】選要抽手牌的玩家' + (mode === 'two' ? '（第一位）' : ''), seats: cands });
        if (mode === 'two') {
          var rest = cands.filter(function (s) { return s !== s1; });
          var s2 = await g.askSeat(q, { sk: 'zhanshu', step: 'target', text: '【戰術大師】選第二位玩家', seats: rest });
          await g.takeRandom(g.players[s1], q, 1, 'zhanshu');
          await g.takeRandom(g.players[s2], q, 1, 'zhanshu');
        } else await g.takeRandom(g.players[s1], q, 2, 'zhanshu');
      } } },
    ai: {
      use: function (g, me) { return R.others(g, me).some(function (x) { return x.hand.length >= 2 && AI.foe(g, me, x.seat); }); },   // 有把握的敵人才抽
      mode: function (g, me) { var en = R.others(g, me).filter(function (x) { return x.hand.length >= 1 && AI.foe(g, me, x.seat); }); return en.length >= 2 ? 'two' : 'one'; },
      target: function (g, me, req) { return req.seats.slice().sort(function (a, b) { return (AI.pAlly(g, me, a) - g.players[a].hand.length * 0.04) - (AI.pAlly(g, me, b) - g.players[b].hand.length * 0.04); })[0]; }
    }
  });

  // ================= M2 第二批 =================
  // ===== 老槍 =====
  def('shengdong', {
    hooks: { afterDraw: {
      can: function (g, q, c) { return c.p === q && R.others(g, q).some(function (x) { return x.hand.length > 0; }); },
      text: function () { return '【聲東擊西】出牌前：抽所有玩家各一張手牌，或一名玩家兩張手牌，然後從你的手牌如數還給他們？'; },
      run: async function (g, q) {
        var cands = R.others(g, q).filter(function (x) { return x.hand.length > 0; });
        var mode = await g.askOpt(q, { sk: 'shengdong', step: 'mode', text: '【聲東擊西】怎麼抽？', options: [{ value: 'all', label: '所有人各抽一張', cls: 'gold' }, { value: 'one', label: '一名玩家抽兩張', cls: 'blue' }] });
        var took = [];
        if (mode === 'one') {
          var s = await g.askSeat(q, { sk: 'shengdong', step: 'target', text: '【聲東擊西】選一名玩家，抽他兩張手牌', seats: cands.map(function (x) { return x.seat; }) });
          took.push({ seat: s, n: (await g.takeRandom(g.players[s], q, 2, 'shengdong')).length });
        } else for (var i = 0; i < cands.length; i++) took.push({ seat: cands[i].seat, n: (await g.takeRandom(cands[i], q, 1, 'shengdong')).length });
        for (var k = 0; k < took.length; k++) {
          var t = took[k], to = g.players[t.seat];
          if (!t.n || !to.alive || !q.hand.length) continue;
          var cs = await g.askCards(q, { sk: 'shengdong', step: 'give', text: '【聲東擊西】選 ' + t.n + ' 張手牌還給 ' + to.name, cards: q.hand.slice(), min: Math.min(t.n, q.hand.length), src: 'hand', to: t.seat });
          for (var j = 0; j < cs.length; j++) await g.giveCard(q, to, cs[j], 'shengdong');
        }
      } } },
    ai: {
      use: function () { return true; },
      mode: function (g, me) { return R.others(g, me).some(function (x) { return x.hand.length >= 3 && AI.foe(g, me, x.seat); }) ? 'one' : 'all'; },
      target: function (g, me, req) { return req.seats.slice().sort(function (a, b) { return (AI.pAlly(g, me, a) - g.players[a].hand.length * 0.05) - (AI.pAlly(g, me, b) - g.players[b].hand.length * 0.05); })[0]; },
      give: function (g, me, req) { var ally = AI.pAlly(g, me, req.to) > 0.6; return byVal(g, me, req.cards, ally).slice(0, req.min).map(function (c) { return c.id; }); }
    }
  });
  def('hemou', {
    resp: {
      when: ['accept'],
      can: function (g, q, trig) { return trig.kind === 'accept' && trig.actor !== q.seat && q.intel.some(function (c) { return isTrue(c) && !c.lock; }) && g.players[trig.actor].intel.some(function (c) { return !c.lock; }); },
      pay: async function (g, q, trig) {
        var X = g.players[trig.actor];
        var mine = await g.askPickIntel(q, { sk: 'hemou', step: 'mine', text: '【合謀】選自己的一張真情報', items: q.intel.filter(function (c) { return isTrue(c) && !c.lock; }).map(function (c) { return { seat: q.seat, card: c }; }), cancel: true, trig: trig });
        if (!mine) return null;
        var his = await g.askPickIntel(q, { sk: 'hemou', step: 'his', text: '【合謀】選 ' + X.name + ' 的一張情報和它互換', items: X.intel.filter(function (c) { return !c.lock; }).map(function (c) { return { seat: X.seat, card: c }; }), cancel: true, trig: trig });
        if (!his) return null;
        return { a: mine.card.id, b: his.card.id, x: X.seat, text: '，要用自己的' + S.cardText(mine.card) + '換 ' + X.name + ' 的' + S.cardText(his.card) };
      },
      resolve: async function (g, q, d) {
        var X = g.players[d.x], a = null, b = null;
        q.intel.forEach(function (c) { if (c.id === d.a) a = c; }); X.intel.forEach(function (c) { if (c.id === d.b) b = c; });
        if (!X.alive || !a || !b) return;
        q.intel.splice(q.intel.indexOf(a), 1, b); X.intel.splice(X.intel.indexOf(b), 1, a);
        await g.emit('intelSwap', { a: q.seat, b: X.seat, cards: [a, b] });
        await g.log(q.name + ' 和 ' + X.name + ' 互換情報（合謀）：' + S.cardText(a) + ' ⇄ ' + S.cardText(b));
        g.checkWin();
        if (g.counts(X).black >= 3) await g.die(X, q.seat, '合謀');
        if (q.alive && g.counts(q).black >= 3) await g.die(q, null, '合謀');
      }
    },
    ai: {
      resp: function (g, me, req) { var b = R.aiHemou(g, me, req.trig.actor); return b && b.v >= 12 ? { val: b.v } : null; },
      mine: function (g, me, req) { var b = R.aiHemou(g, me, req.trig.actor); return { seat: me.seat, cardId: b ? b.a.id : req.items[0].card.id }; },
      his: function (g, me, req) { var b = R.aiHemou(g, me, req.trig.actor); return { seat: req.items[0].seat, cardId: b ? b.b.id : req.items[0].card.id }; }
    }
  });
  R.aiHemou = function (g, me, xs) {
    var X = g.players[xs], best = null, myBlack = g.counts(me).black;
    var okDeath = me.identity === 'te' && !!R.deathWins && R.deathWins(g, me);
    me.intel.forEach(function (a) {
      if (!isTrue(a) || a.lock) return;
      X.intel.forEach(function (b) {
        if (b.lock || a.color === b.color) return;
        if (b.color === 'black' && myBlack >= 2 && !okDeath) return;
        var v = AI.recvVal(g, me, me, b.color) - AI.recvVal(g, me, me, a.color) * 0.9 + AI.recvVal(g, me, X, a.color) - AI.recvVal(g, me, X, b.color) * 0.9;
        if (!best || v > best.v) best = { v: v, a: a, b: b };
      });
    });
    return best;
  };

  // ===== 鋼鐵特工 =====
  def('heran', {});   // 核燃機體：危險情報第二個目標（引擎 mainOptions／resolve）、識破／離間的牌加入手牌（R.heranTake）
  R.heranTake = function (g, e) {
    var by = e.negated ? e.negatedBy : e.lijianBy;
    if (by == null || by === e.user) return null;
    var q = g.players[by];
    if (!q.alive || !R.can(g, q, 'heran')) return null;
    q.hand.push(e.card); e.kept = true;
    return q;
  };
  def('henengxinpian', {
    ai: {
      use: function (g, me) { var b = R.bestGive(g, me, me.hand, R.aliveSeats(g)); return !!b && b.v > 2; },
      card: function (g, me, req) { var b = R.bestGive(g, me, req.cards, R.aliveSeats(g)); return [b.c.id]; },
      target: function (g, me, req) { return R.bestGive(g, me, [req.card], req.seats).seat; }
    }
  });
  // 死亡時：核能芯片（死者已經算死亡，所以不走 R.hook）
  R.onDying = async function (g, p) {
    if (!p.role || R.skills(p).indexOf('henengxinpian') < 0 || !p.hand.length) return;
    var seats = R.aliveSeats(g);
    if (!seats.length) return;
    var y = await g.askOpt(p, { sk: 'henengxinpian', step: 'use', text: '你死亡了：發動【核能芯片】選一張手牌當情報，指定一名玩家成功接收？', options: YES });
    if (y !== true) return;
    var cs = await g.askCards(p, { sk: 'henengxinpian', step: 'card', text: '【核能芯片】選一張手牌當情報', cards: p.hand.slice(), min: 1, src: 'show' });
    var s = await g.askSeat(p, { sk: 'henengxinpian', step: 'target', text: '【核能芯片】指定誰成功接收 ' + S.cardText(cs[0]), seats: seats, card: cs[0] });
    g.take(p, cs[0]); p.stats.skills++;
    await g.emit('skillNote', { seat: p.seat, sk: 'henengxinpian', text: '核能芯片：' + g.N(s) + ' 成功接收' });
    await g.giveIntel(g.players[s], cs[0], p.seat, '核能芯片');
  };

  // ===== 老鬼 =====
  def('jiuji', {});   // 就計：引擎 usable()
  def('chengfu', {});   // 城府：引擎 immune()、死亡不公開身分
  R.usable = function (g, p) {
    if (!R.can(g, p, 'jiuji')) return p.hand;
    return p.hand.concat(p.intel.filter(function (c) { return isTrue(c) && !c.lock; }));
  };
  R.immune = function (g, q) { return !!q && q.alive && q.rolePublic && R.can(g, q, 'chengfu'); };   // 老鬼不是狀態角色，一定公開；先看 rolePublic，電腦才不會碰到別人面朝下的角色
  R.keepsIdentity = function (g, p) { return !!p.role && R.skills(p).indexOf('chengfu') >= 0; };
  // 電腦用就計：只拿敵方顏色的情報當功能牌（自己陣營顏色、雙色是勝利條件，不拿來用）
  R.aiIntelOk = function (g, me, o) {
    if (o.src !== 'intel') return true;
    var c = AI.card(g, me, o.cardId);
    return !!c && c.color === enCol(me);
  };

  // ===== 小白 =====
  var NOBORROW = { weiji: 1, guyong: 1, juemi: 1, qiaozhuang: 1, shoumai: 1, henengxinpian: 1, diaoling: 1 };
  R.borrowable = function (g, q) {
    var out = [];
    R.others(g, q).forEach(function (x) {
      if (!x.rolePublic || !x.role || x.flags.lent) return;
      S.RoleById[x.role].skills.forEach(function (s2) { if (!s2.tag && !NOBORROW[s2.id] && SK[s2.id]) out.push({ seat: x.seat, sk: s2.id }); });
    });
    return out;
  };
  def('qiaozhuang', {
    hooks: { turnStart: {
      can: function (g, q, c) { return c.p === q && R.borrowable(g, q).length > 0; },
      text: function () { return '【喬裝】回合開始：拿走一名他人的一項非狀態技能，直到回合結束？'; },
      // 先點玩家，再從他的技能裡選（使用者 2026-11-24：「選擇目標再選技能」）
      run: async function (g, q) {
        var list = R.borrowable(g, q), from, id;
        while (true) {
          var seats = list.map(function (x) { return x.seat; }).filter(function (s, i, a) { return a.indexOf(s) === i; });
          var s = await g.askSeat(q, { sk: 'qiaozhuang', step: 'who', text: '【喬裝】點一名玩家，拿走他的一項非狀態技能（對方在你的回合結束前失去它）', seats: seats });
          var mine = list.filter(function (x) { return x.seat === s; });
          var opts = mine.map(function (x) { return { value: x.sk, label: S.SkillInfo[x.sk].name, cls: 'gold' }; });
          if (seats.length > 1) opts.push({ value: '', label: '換一個玩家', cls: 'brown' });
          var v = await g.askOpt(q, { sk: 'qiaozhuang', step: 'pick', from: s, text: '【喬裝】拿走 ' + g.N(s) + ' 的哪一項技能？　' + mine.map(function (x) { return S.SkillInfo[x.sk].name + '：' + S.SkillInfo[x.sk].text; }).join('　'),
            options: opts });
          if (v) { from = g.players[s]; id = v; break; }
        }
        q.flags.borrowed = id; q.flags.borrowFrom = from.seat; from.flags.lent = id;
        await g.emit('skillNote', { seat: q.seat, sk: 'qiaozhuang', text: '喬裝：拿走 ' + from.name + ' 的【' + S.SkillInfo[id].name + '】' });
        await g.emit('mark', { seat: from.seat, by: q.seat, kind: 'lent', text: '被喬裝【' + S.SkillInfo[id].name + '】' });
        await g.log(q.name + ' 發動【喬裝】，拿走 ' + from.name + ' 的【' + S.SkillInfo[id].name + '】直到回合結束');
      } } },
    ai: {
      use: function (g, me) { return !!R.aiBorrow(g, me); },
      who: function (g, me, req) { var b = R.aiBorrow(g, me); return b && (!req || !req.seats || req.seats.indexOf(b.seat) >= 0) ? b.seat : (req && req.seats ? req.seats[0] : null); },
      pick: function (g, me, req) { var b = R.aiBorrow(g, me); return b && b.seat === req.from ? b.sk : req.options[0].value; }
    }
  });
  R.aiBorrow = function (g, me) {
    var bl = me.hand.filter(isBlack).length, k = g.counts(me);
    var RATE = { jingming: 3, suanji: 2, xianji: 1, shengdong: 3, hemou: 2, xiansuo: 2, liandong: 2, yiai: 2, souqu: 1, zhiming: 1, ansha: 1, qieyu: 1, maozi: 1, toulong: 1, heran: 1, chengfu: 1, xisheng: 1,
      yingxiong: me.hand.length < 3 && k.black > 0 ? 3 : 0, chengren: !me.revealed && bl >= 3 ? 4 : 0, zhenxiang: me.hand.length >= 5 ? 2 : 0,
      jimin: me.hand.some(function (c) { return c.name === 'suoding' || c.name === 'weixian'; }) ? 2 : 0, kaowen: me.hand.some(function (c) { return c.name === 'shitan' || c.name === 'gongkai'; }) ? 2 : 0,
      jinji: me.hand.some(function (c) { return c.name === 'mimi' || c.name === 'weixian'; }) ? 1 : 0, jiuji: k[enCol(me)] > 0 ? 2 : 0 };
    var best = null;
    R.borrowable(g, me).forEach(function (x) { var v = (RATE[x.sk] || 0) + (AI.foe(g, me, x.seat) ? 1 : 0); if (v >= 3 && (!best || v > best.v)) best = { v: v, seat: x.seat, sk: x.sk }; });
    return best;
  };
  R.cleanup = async function (g, p) {
    if (!p.flags.borrowed) return;
    var from = g.players[p.flags.borrowFrom], id = p.flags.borrowed;
    delete from.flags.lent; delete p.flags.borrowed; delete p.flags.borrowFrom;
    await g.emit('mark', { seat: from.seat, by: p.seat, kind: 'back', text: '【' + S.SkillInfo[id].name + '】已還回' });
    await g.log('【喬裝】結束：' + from.name + ' 的【' + S.SkillInfo[id].name + '】還回去了');
  };
  def('shoumai', {
    hooks: { turnStart: {
      can: function (g, q, c) { return c.p !== q && c.p.alive && q.hand.length >= 4 && c.p.intel.length > 0; },
      text: function (g, q, c) { return c.p.name + ' 回合開始：發動【收買】給他四張手牌，再選他的一張情報由你成功接收？'; },
      run: async function (g, q, c) {
        var cs = await g.askCards(q, { sk: 'shoumai', step: 'give', text: '【收買】選四張手牌交給 ' + c.p.name, cards: q.hand.slice(), min: 4, src: 'hand', ctx: c });
        for (var i = 0; i < cs.length; i++) await g.giveCard(q, c.p, cs[i], 'shoumai');
        if (!c.p.intel.length) return;
        var it = await g.askPickIntel(q, { sk: 'shoumai', step: 'take', text: '【收買】選 ' + c.p.name + ' 的一張情報，由你成功接收', items: c.p.intel.map(function (x) { return { seat: c.p.seat, card: x }; }), ctx: c });
        c.p.intel.splice(c.p.intel.indexOf(it.card), 1);
        await g.emit('intelMove', { from: c.p.seat, to: q.seat, card: it.card });
        await g.giveIntel(q, it.card, q.seat, '收買');
      } } },
    ai: {
      use: function (g, me, req) { return !!R.aiShoumai(g, me, req.ctx.p); },
      give: function (g, me, req) { var ally = AI.pAlly(g, me, req.ctx.p.seat) > 0.6; return byVal(g, me, req.cards, ally).slice(0, 4).map(function (c) { return c.id; }); },
      take: function (g, me, req) { var b = R.aiShoumai(g, me, req.ctx.p, true); return { seat: req.items[0].seat, cardId: b ? b.c.id : req.items[0].card.id }; }
    }
  });
  R.aiShoumai = function (g, me, X, any) {
    var best = null, px = AI.pAlly(g, me, X.seat), kx = g.counts(X), en = enCol(me);
    X.intel.forEach(function (c) {
      var v = AI.recvVal(g, me, me, c.color);
      if ((c.color === en || c.color === 'dual') && px < 0.3 && kx[en] + kx.dual >= 2) v += 40;   // 拆掉敵人快湊齊的那張
      if (!best || v > best.v) best = { v: v, c: c };
    });
    return best && (any || best.v >= 40) ? best : null;
  };

  // ===== 黑玫瑰（狀態角色）=====
  R.xueran = async function (g, p) {
    var top = await R.takeTop(g, 5);
    if (!top.length) return;
    await g.showCards(p, top, '血染');
    var bl = top.filter(isBlack);
    if (!bl.length || bl.length === top.length) {
      top.forEach(function (c) { p.hand.push(c); });
      await g.emit('gain', { seat: p.seat, cards: top, why: '血染' });
      await g.log((bl.length ? '全是假情報' : '全是真情報') + '：' + p.name + ' 全部加入手牌（血染）');
      return;
    }
    var given = {}, rest = top.filter(isTrue);
    while (bl.length && p.alive) {
      var seats = R.aliveSeats(g).filter(function (s) { return (given[s] || 0) < 2; });
      if (!seats.length) break;
      var cs = await g.askCards(p, { sk: 'xueran', step: 'card', text: '【血染】選一張假情報分給玩家（每人最多兩張），或不分了', cards: bl.slice(), min: 1, src: 'show', cancel: true, given: given });
      if (!cs || !cs.length) break;
      var s = await g.askSeat(p, { sk: 'xueran', step: 'target', text: '【血染】' + S.cardText(cs[0]) + ' 給誰成功接收？', seats: seats, card: cs[0], given: given });
      bl.splice(bl.indexOf(cs[0]), 1); given[s] = (given[s] || 0) + 1;
      await g.giveIntel(g.players[s], cs[0], p.seat, '血染');
    }
    var left = rest.concat(bl);
    if (left.length) {
      left.forEach(function (c) { g.discard.push(c); });
      await g.emit('discard', { seat: p.seat, cards: left, why: 'xueran' });
      await g.log('血染沒分出去的 ' + left.length + ' 張捨棄：' + left.map(S.cardText).join('、'));
    }
  };
  var xueranMain = {
    can: function (g) { return g.deck.length + g.discard.length > 0; },
    pay: async function (g, p) {
      var ok = await g.askOpt(p, { sk: 'xueran', step: 'confirm', text: '【血染】暴露角色，展示牌庫頂五張：其中的假情報分給玩家成功接收（每人最多兩張），沒分的捨棄；全真或全假則全部加入你的手牌。', options: GO });
      if (ok !== true) return null;
      await g.flip(p, false, 'xueran');
      return { text: '' };
    },
    resolve: function (g, p) { return R.xueran(g, p); }
  };
  def('xueran', {
    main: xueranMain,
    resp: { when: ['received', 'announce', 'accept', 'return', 'skill'], can: function (g) { return xueranMain.can(g); }, pay: xueranMain.pay, resolve: function (g, q) { return R.xueran(g, q); } },
    arrive: {
      can: function (g) { return xueranMain.can(g); },
      run: async function (g, p) {
        var data = await xueranMain.pay(g, p);
        if (!data) return null;
        var e = { id: ++g.uid, user: p.seat, skill: 'xueran', data: data };
        await g.emit('skill', { seat: p.seat, sk: 'xueran', entry: e });
        await g.log(p.name + ' 發動【血染】');
        await g.respond({ kind: 'skill', actor: p.seat, skill: e });
        if (p.alive) await R.xueran(g, p);
        await g.emit('skillDone', { entry: e });
        return { type: 'stay' };
      }
    },
    ai: {
      main: function (g, me) { return R.killTarget(g, me) != null && R.xueranSafe(g, me, 'main'); },
      resp: function (g, me) { return R.killTarget(g, me) != null && R.xueranSafe(g, me, 'resp') ? { val: 25 } : null; },
      arrive: function (g, me) { return R.killTarget(g, me) != null && R.xueranSafe(g, me, 'resp'); },
      confirm: function () { return true; },
      card: function (g, me, req) {
        var t = R.aiXueranTarget(g, me, R.aliveSeats(g).filter(function (s) { return (req.given[s] || 0) < 2; }));
        if (t == null) return null;
        var lk = req.cards.filter(function (c) { return c.lock; })[0];
        return [(lk || req.cards[0]).id];
      },
      target: function (g, me, req) {
        var t = R.aiXueranTarget(g, me, req.seats);
        if (t != null) return t;
        var others = req.seats.filter(function (s) { return s !== me.seat; });
        var pool = others.length ? others : req.seats;
        return pool.slice().sort(function (a, b) { return AI.pAlly(g, me, a) - AI.pAlly(g, me, b); })[0];
      }
    }
  });
  // 黑玫瑰【凋零】（2026-11-28，標準以上）：翻開後每回合結束要燒自己一張真情報或棄兩張手牌，否則死亡。
  // 量測（全場專家、指定黑玫瑰當特工 600 局）：132 局死於凋零——翻開時沒有真情報、手牌又不夠，回合結束就死
  function hasBurnable(me) { return me.intel.some(function (c) { return isTrue(c) && !c.lock; }); }
  R.diaolingRisk = function (g, me) { return me.role === 'heimeigui' && !me.hidden && AI.std(me) && !AI.STD_OFF.diaoling && !hasBurnable(me); };
  // 用血染（會翻開角色）之前：沒有真情報可燒時，要確定撐得過自己回合結束（出牌階段用：手牌至少三張；別人回合用：至少一張，下回合還會抽兩張）
  // 這一下就能完成任務（特工黑玫瑰：第二名存有真情報的人死亡）的話照用
  R.xueranSafe = function (g, me, when) {
    if (!AI.std(me) || AI.STD_OFF.diaoling || !me.hidden || hasBurnable(me)) return true;
    if (me.identity === 'te') { var kt = R.killTarget(g, me); if (kt != null && R.deathValue(g, me, g.players[kt]) >= 85) return true; }
    return me.hand.length >= (when === 'main' ? 3 : 1);
  };
  R.aiXueranTarget = function (g, me, seats) {
    seats = seats.filter(function (s) {
      return s !== me.seat && AI.killRisk(g, me, g.players[s], 3, null, 2) < 0.08;
    });
    var k = R.killTarget(g, me, seats);
    if (k != null) return k;
    var best = null;
    seats.forEach(function (s) { if (s === me.seat) return; var p = AI.pAlly(g, me, s); if (p < 0.3 && (!best || p < best.p)) best = { seat: s, p: p }; });
    return best ? best.seat : null;
  };
  def('diaoling', {
    hooks: { turnEnd: {
      forced: true,
      can: function (g, q, c) { return c.p === q && !q.hidden; },
      run: async function (g, q) {
        var trues = q.intel.filter(function (c) { return isTrue(c) && !c.lock; }), opts = [];
        if (trues.length) opts.push({ value: 'burn', label: '燒毀自己一張真情報', cls: 'red' });
        if (q.hand.length >= 2) opts.push({ value: 'discard', label: '棄兩張手牌', cls: 'brown' });
        if (!opts.length) { await g.log(q.name + ' 的【凋零】：沒有真情報可燒、手牌也不夠兩張，死亡'); await g.die(q, null, '凋零'); return; }
        var v = opts.length > 1 ? await g.askOpt(q, { sk: 'diaoling', step: 'how', text: '【凋零】回合結束：燒毀自己一張真情報，或棄兩張手牌（都不做就死亡）', options: opts }) : opts[0].value;
        await g.log(q.name + ' 的【凋零】：' + (v === 'burn' ? '燒毀自己一張真情報' : '棄兩張手牌'));
        if (v === 'burn') {
          var it = await g.askPickIntel(q, { sk: 'diaoling', step: 'burn', text: '【凋零】選自己一張真情報燒毀', items: trues.map(function (c) { return { seat: q.seat, card: c }; }) });
          await g.burnIntel(q, it.card, q.seat, '凋零');
        } else await g.askDiscard(q, 2, 'diaoling');
      } } },
    ai: {
      how: function (g, me, req) {
        var has = function (v) { return req.options.some(function (o) { return o.value === v; }); };
        if (has('burn') && me.intel.some(function (c) { return !c.lock && c.color === enCol(me); })) return 'burn';
        return has('discard') ? 'discard' : 'burn';
      },
      burn: function (g, me, req) { var b = req.items.filter(function (it) { return it.card.color === enCol(me); })[0] || req.items[0]; return { seat: b.seat, cardId: b.card.id }; }
    }
  });

  // ===== 貝雷帽（狀態角色）=====
  var xianjingMain = {
    can: function (g, p) { return !p.revealed && p.intel.some(function (c) { return isBlack(c) && !c.lock; }); },
    pay: async function (g, p) {
      var ok = await g.askOpt(p, { sk: 'xianjing', step: 'confirm', text: '【險境還生】隱藏角色並翻開身分，燒毀自己一張假情報，還可以再燒毀他人一張情報（一局只能用一次）。', options: GO });
      if (ok !== true) return null;
      await g.flip(p, true, 'xianjing');
      await g.revealIdentity(p, '險境還生');
      return { text: '' };
    },
    resolve: async function (g, p) {
      var own = p.intel.filter(function (c) { return isBlack(c) && !c.lock; });
      if (!own.length) return;
      var it = own.length === 1 ? { seat: p.seat, card: own[0] } : await g.askPickIntel(p, { sk: 'xianjing', step: 'own', text: '【險境還生】選自己一張假情報燒毀', items: own.map(function (c) { return { seat: p.seat, card: c }; }) });
      await g.burnIntel(p, it.card, p.seat, '險境還生');
      var items = R.snipeItems(g, p);
      if (!items.length || !p.alive) return;
      var it2 = await g.askPickIntel(p, { sk: 'xianjing', step: 'other', text: '【險境還生】可以再燒毀他人一張情報（或不燒）', items: items, cancel: true });
      if (it2) await g.burnIntel(g.players[it2.seat], it2.card, p.seat, '險境還生');
    }
  };
  var xianjingArrive = {
    can: function (g, p) { return xianjingMain.can(g, p); },
    run: async function (g, p) {
      var data = await xianjingMain.pay(g, p);
      if (!data) return null;
      var e = { id: ++g.uid, user: p.seat, skill: 'xianjing', data: data };
      await g.emit('skill', { seat: p.seat, sk: 'xianjing', entry: e });
      await g.log(p.name + ' 發動【險境還生】');
      await g.respond({ kind: 'skill', actor: p.seat, skill: e });
      if (p.alive) await xianjingMain.resolve(g, p);
      await g.emit('skillDone', { entry: e });
      return { type: 'stay' };
    }
  };
  def('xianjing', {
    main: xianjingMain,
    resp: { when: ['received', 'announce', 'accept', 'return', 'skill', 'use', 'arrive'], can: function (g, q) { return xianjingMain.can(g, q); }, pay: xianjingMain.pay, resolve: function (g, q) { return xianjingMain.resolve(g, q); } },
    arrive: xianjingArrive,
    ai: {
      main: function (g, me) { return g.counts(me).black >= 2; },
      resp: function (g, me) { return g.counts(me).black >= 2 ? { val: 30 } : null; },
      arrive: function (g, me) { return g.counts(me).black >= 2; },
      confirm: function () { return true; },
      own: function (g, me, req) { var lk = req.items[0]; return { seat: lk.seat, cardId: lk.card.id }; },
      other: function (g, me, req) { var b = R.aiBurnPick(g, me, req.items); return b && b.v >= 3 ? { seat: b.it.seat, cardId: b.it.card.id } : null; }
    }
  });
  def('danqiang', {
    main: {
      can: function (g) { return !g.turn.anyMode && !g.turn.sent; },
      pay: async function (g, p) {
        var cs = await g.askCards(p, { sk: 'danqiang', step: 'cost', text: '【單槍匹馬】暴露角色，捨棄任意張手牌（可以不棄），再抽「棄牌數＋2」張。這回合可以多傳一次情報，而且傳遞方式任選', cards: p.hand.slice(), min: 0, max: p.hand.length, src: 'hand', cancel: true });
        if (cs == null) return null;
        await g.flip(p, false, 'danqiang');
        if (cs.length) await g.discardCards(p, cs, 'danqiang');
        return { n: cs.length, text: '' };
      },
      resolve: async function (g, p, d) {
        await g.draw(p, d.n + 2, 'danqiang');
        g.turn.extraSend = 1; g.turn.anyMode = true;
        await g.log(p.name + ' 這回合可以多傳出一次情報，而且傳遞方式任選（單槍匹馬）');
      }
    },
    ai: {
      main: function () { return true; },
      cost: function (g, me, req) { return byVal(g, me, req.cards).filter(function (c) { return AI.keepVal(g, me, c) < 3.5; }).slice(0, 2).map(function (c) { return c.id; }); }
    }
  });

  // ===== 怪盜九九 =====
  def('qieyu', {
    hooks: { cardUse: {
      can: function (g, q, c) { return c.e.user === q.seat && ['diaohu', 'lijian', 'diaobao'].indexOf(c.e.name) >= 0 && R.others(g, q).some(function (x) { return x.hand.length > 0; }); },
      text: function (g, q, c) { return '你使用' + S.label(c.e.card) + '：發動【竊於無形】抽一名他人一張手牌？'; },
      run: async function (g, q) {
        var s = await g.askSeat(q, { sk: 'qieyu', step: 'target', text: '【竊於無形】選要抽手牌的玩家', seats: R.others(g, q).filter(function (x) { return x.hand.length > 0; }).map(function (x) { return x.seat; }) });
        await g.takeRandom(g.players[s], q, 1, 'qieyu');
      } } },
    ai: {
      use: function (g, me) { return R.others(g, me).some(function (x) { return x.hand.length > 0 && AI.foe(g, me, x.seat); }); },   // 有把握的敵人才抽
      target: function (g, me, req) { return req.seats.slice().sort(function (a, b) { return AI.pAlly(g, me, a) - AI.pAlly(g, me, b); })[0]; }
    }
  });
  def('maozi', {
    resp: {
      when: ['accept'],
      can: function (g, q, trig) { return trig.kind === 'accept' && !!g.transit && !!g.transit.card && q.hand.length >= 1; },
      pay: async function (g, q, trig) {
        var ok = await g.askOpt(q, { sk: 'maozi', step: 'confirm', text: '【帽子戲法】抽一張牌，再把至少兩張手牌和這份情報洗混，隨機抽一張當新的情報（其餘面朝下放到牌庫底）？', options: GO, trig: trig });
        if (ok !== true) return null;
        return { text: '，要掉包 ' + (trig.actor === q.seat ? '自己' : g.N(trig.actor)) + ' 面前的情報' };
      },
      resolve: async function (g, q, d, trig) {
        var t = g.transit;
        if (!t || !t.card) return;
        await g.draw(q, 1, 'maozi');
        if (q.hand.length < 2) return;
        var cs = await g.askCards(q, { sk: 'maozi', step: 'mix', text: '【帽子戲法】選至少兩張手牌和情報洗混', cards: q.hand.slice(), min: 2, max: q.hand.length, src: 'hand', trig: trig });
        cs.forEach(function (c) { g.take(q, c); });
        var pool = S.shuffle(cs.concat([t.card]), g.rand), nc = pool[0];
        pool.slice(1).forEach(function (c) { g.deck.unshift(c); });
        t.card = nc; t.faceUp = false; t.seen = new Set(); t.suyiSeen = new Set(); t.known = {}; t.replaced = true; t.killer = q.seat; t.baseKiller = q.seat; t.maozi = q.seat;
        await g.emit('maozi', { by: q.seat, n: pool.length });
        await g.log(q.name + ' 的【帽子戲法】：把 ' + cs.length + ' 張手牌和情報洗混，隨機抽一張當新的情報（面朝下，沒有人知道是哪張），其餘放到牌庫底');
      }
    },
    ai: {
      resp: function (g, me, req) { var b = R.aiMaozi(g, me, req.trig.actor); return b && b.gain > 6 ? { val: b.gain } : null; },
      confirm: function () { return true; },
      mix: function (g, me, req) {
        var X = g.players[req.trig.actor];
        var sorted = req.cards.slice().sort(function (a, b) { return AI.recvVal(g, me, X, b.color) - AI.recvVal(g, me, X, a.color); });
        if (stdA(me, 'amaozi')) {   // 標準：比原情報好的牌全部洗進去（例如要殺人就把黑牌全放進去，抽中假情報的機會更高），至少兩張
          var cur = R.maoziCur(g, me, X), good = sorted.filter(function (c) { return AI.recvVal(g, me, X, c.color) > cur; });
          if (good.length >= 2) return good.map(function (c) { return c.id; });
        }
        return sorted.slice(0, 2).map(function (c) { return c.id; });
      }
    }
  });
  // 帽子戲法值不值得：知道情報內容時，用手上最好的兩張牌（＋抽一張）洗混後的期望值
  // 原情報交到 X 手上的價值：看得到就照實際；標準在看不到時用估計（四成是假情報）
  R.maoziCur = function (g, me, X) {
    var c = AI.knownColor(g, me);
    if (c != null) return AI.recvVal(g, me, X, c);
    var pb = 0.4;
    return pb * AI.recvVal(g, me, X, 'black') + (1 - pb) * (AI.recvVal(g, me, X, 'red') + AI.recvVal(g, me, X, 'blue')) / 2;
  };
  // 標準怪盜九九（2026-11-27 第三批）：殺人時機——X 已有兩張假情報、他死了算我的任務。
  // 原情報如果是假情報，讓他死的是傳出者，不算我的（還少了一個目標）；用帽子戲法換過，換出來的情報讓他死就算我親手殺的。
  // 先抽的那張也算進去（約四成是黑牌）；有兩張以上黑牌就只洗黑牌
  R.maoziKill = function (g, me, X) {
    if (X === me || g.counts(X).black < 2) return null;
    var dv = AI.recvVal(g, me, X, 'black'); if (dv <= 20) return null;
    var c = AI.knownColor(g, me), po = c ? (c === 'black' ? 1 : 0) : AI.evUnknown(g, me, g.transit).pBlack;
    var nb = me.hand.filter(function (h) { return h.color === 'black'; }).length, pd = 0.4;
    function pm(n) { var mixN = Math.max(2, n); return (Math.min(n, mixN) + po) / (mixN + 1); }
    var P = (1 - pd) * pm(nb) + pd * pm(nb + 1);
    var vt = (AI.recvVal(g, me, X, 'red') + AI.recvVal(g, me, X, 'blue')) / 2;
    return (P * dv + (1 - P) * vt - R.STDA.mzCost) - (po * R.STDA.mzLose + (1 - po) * vt);
  };
  R.aiMaozi = function (g, me, xs) {
    var c = AI.knownColor(g, me), X = g.players[xs];
    if (me.hand.length < 1) return null;
    if (me.identity === 'te' && stdA(me, 'amzkill')) { var kg = R.maoziKill(g, me, X); if (kg != null) return { gain: kg }; }
    if (c == null && stdA(me, 'amaozi')) {   // 標準（2026-11-27 專屬打法）：看不到顏色也估；比原情報好的牌越多，洗混後越可能抽到想要的
      var cu = R.maoziCur(g, me, X);
      // 每用一次就有兩張以上手牌沉到牌庫底：只在殺人（他已有兩張假情報、死了算數）或擋人湊滿時用
      if (!(g.counts(X).black >= 2 && AI.recvVal(g, me, X, 'black') > 20) && cu > -15) return null;
      var vs = me.hand.map(function (h) { return AI.recvVal(g, me, X, h.color); }).sort(function (a, b) { return b - a; });
      var take = vs.filter(function (v) { return v > cu; }); if (take.length < 2) take = vs.slice(0, 2); if (take.length < 2) take.push(0);
      var sum = cu; take.forEach(function (v) { sum += v; });
      return { gain: sum / (take.length + 1) - cu - 3 };
    }
    if (c == null) return null;
    var cur = AI.recvVal(g, me, X, c);
    var vals = me.hand.map(function (h) { return AI.recvVal(g, me, X, h.color); }).sort(function (a, b) { return b - a; });
    if (vals.length < 2) vals.push(0);
    var exp = (vals[0] + vals[1] + cur) / 3;
    return { gain: exp - cur - 3 };
  };
  R.selfRespOptions = function (g, q, trig) {
    return R.can(g, q, 'maozi') && !(trig.skUsed && trig.skUsed[q.seat + ':maozi']) && SK.maozi.resp.can(g, q, trig) ? [{ skill: 'maozi', name: '帽子戲法', when: ['accept'] }] : [];
  };

  // ===== 情報處長 =====
  def('toulong', {
    resp: {
      when: ['accept'],
      can: function (g, q, trig) { return trig.kind === 'accept' && trig.actor !== q.seat && !!g.transit && !!g.transit.card && q.hand.length >= 1 && g.deck.length + g.discard.length > 0; },
      pay: async function (g, q, trig) {
        var cs = await g.askCards(q, { sk: 'toulong', step: 'cost', text: '【偷龍轉鳳】捨棄一張手牌，然後檢視這份情報和牌庫頂一張，決定要不要互換', cards: q.hand.slice(), min: 1, src: 'hand', cancel: true, trig: trig });
        if (!cs || !cs.length) return null;
        await g.discardCards(q, cs, 'toulong');
        return { text: '，要檢視 ' + g.N(trig.actor) + ' 面前的情報和牌庫頂' };
      },
      resolve: async function (g, q, d, trig) {
        var t = g.transit;
        if (!t || !t.card) return;
        var top;
        if (g.deck.length > 0) {
          top = g.deck[g.deck.length - 1];   // 僅檢視牌庫頂，不提早抽空誤觸發 deckEmpty
        } else {
          if (!g.discard.length) return;
          g.deck = S.shuffle(g.discard, g.rand); g.discard = []; g.deckCycles++;
          g.logLines.push('牌庫抽完，棄牌堆洗勻成為新牌庫');
          await g.emit('reshuffle', {});
          await g.emit('log', { text: '牌庫抽完，棄牌堆洗勻成為新牌庫', cls: 'sys' });
          top = g.deck[g.deck.length - 1];
        }
        if (!top) return;
        t.seen.add(q.seat);
        await g.log(q.name + ' 檢視：情報是 ' + S.cardText(t.card) + '，牌庫頂是 ' + S.cardText(top), { only: [q.seat], pub: q.name + ' 檢視了情報與牌庫頂（偷龍轉鳳）' });
        var v = await g.askOpt(q, { sk: 'toulong', step: 'swap', text: '【偷龍轉鳳】情報是 ' + S.cardText(t.card) + '，牌庫頂是 ' + S.cardText(top) + '：要互換嗎？', cards: [t.card, top], trig: trig,
          options: [{ value: true, label: '互換', cls: 'gold' }, { value: false, label: '不換', cls: 'brown' }] });
        if (v === true) {
          var old = t.card;
          t.card = g.deck.pop(); g.deck.push(old);
          t.faceUp = false; t.seen = new Set([q.seat]); t.suyiSeen = new Set(); t.known = {}; t.replaced = true; t.killer = q.seat; t.baseKiller = q.seat;
          await g.emit('toulong', { by: q.seat });
          await g.log(q.name + ' 把情報和牌庫頂互換（偷龍轉鳳），新的情報面朝下');
        }
      }
    },
    ai: {
      resp: function (g, me, req) {
        var c = AI.knownColor(g, me), X = req.trig.actor;
        if (c == null && stdA(me, 'atoulong')) {   // 標準：兩張假情報的人正要收情報——牌庫頂約一半是假情報，換過去就是我殺的
          var Xp = g.players[X], dv = g.counts(Xp).black >= 2 ? AI.recvVal(g, me, Xp, 'black') : 0;
          return dv > 20 ? { val: Math.min(35, 0.45 * dv - 4) } : null;
        }
        if (c == null) return null;
        var cur = AI.recvVal(g, me, g.players[X], c);
        return cur < -8 ? { val: Math.min(30, -cur * 0.5) } : null;
      },
      cost: function (g, me, req) { return [R.worst(g, me, req.cards).id]; },
      swap: function (g, me, req) {
        var X = g.players[req.trig.actor];
        // 標準：牌庫頂是假情報、他已有兩張、他死了算我的任務——就算原情報也是假的也換（換過去才算我親手殺的）
        if (stdA(me, 'atoulong') && req.cards[1].color === 'black' && g.counts(X).black >= 2 && AI.recvVal(g, me, X, 'black') > 20) return true;
        return AI.recvVal(g, me, X, req.cards[1].color) > AI.recvVal(g, me, X, req.cards[0].color);
      }
    }
  });
  def('jinji', {
    ai: {
      pick: function (g, me, req) {
        var col = myCol(me);
        function sc(c) { return (c.color === col ? 3 : 0) + (c.color === 'black' ? -2 : 0) + (c.color === 'dual' ? -1 : 0) + (c.color === enCol(me) ? -1 : 0); }
        return [req.cards.slice().sort(function (a, b) { return sc(b) - sc(a); })[0].id];
      }
    }
  });
  R.jinji = async function (g, e, u, trig) {
    if (!trig || trig.kind !== 'announce') return;
    var s = g.players[trig.actor];
    if (!s.alive || !s.hand.length || !u.alive) return;
    if (trig.forceCard) { await g.log(u.name + ' 的【緊急下達】沒有效果：已經有人指定了要傳的情報'); return; }
    var cs = await g.askCards(u, { sk: 'jinji', step: 'pick', text: '【緊急下達】檢視 ' + s.name + ' 的手牌：選一張，他必須把它當情報傳出', cards: s.hand.slice(), min: 1, src: 'show', from: s.seat });
    trig.forceCard = { cardId: cs[0].id, by: u.seat };
    // 技能優先於卡面（使用者 2026-11-29）：前面的秘密下達已經生效也一樣，暗號不再限制顏色
    var over = !!(trig.constraint && !trig.constraint.overridden), ov = over ? '；【緊急下達】是技能，優先於前面的秘密下達，暗號不再限制' : '';
    if (over) trig.constraint.overridden = true;
    await g.emit('skillNote', { seat: u.seat, sk: 'jinji', text: '緊急下達：指定 ' + s.name + ' 要傳的情報' });
    await g.log(u.name + ' 指定 ' + s.name + ' 必須傳出 ' + S.cardText(cs[0]) + '（緊急下達' + ov + '）', { only: [u.seat, s.seat], pub: u.name + ' 檢視了 ' + s.name + ' 的手牌，指定他要傳出的情報（緊急下達' + ov + '）' });
  };


  // 內部共用工具：供 js/ai/roles-ai.js 存取
  R._ = { enCol: enCol, once: once, def: def, stdA: stdA, myCol: myCol, isBlack: isBlack, isTrue: isTrue, pick: pick, pA: pA, byVal: byVal, COLW: COLW, YES: YES, GO: GO };
})(FS);
