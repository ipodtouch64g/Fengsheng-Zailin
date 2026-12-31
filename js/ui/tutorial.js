// 風聲再臨 單機同人版：教學關卡固定牌局引擎、聚光燈覆蓋層與卡牌一覽面板。
var FS = globalThis.FS || (globalThis.FS = {});
(function (S) {
  'use strict';
  var T = S.Tut, toIntel = T._toIntel;

  // ---------- 固定牌局 ----------
  function mulberry(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; var t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  T.build = function (Ls) {
    if (Ls.free) {
      var gf = new S.Game({ players: Ls.n, markers: true, roles: false, agents: false, humanSeat: 0, startSeat: 'random', rand: mulberry((Date.now() ^ 0x5f3759df) >>> 0), strict: false });
      gf.setup();
      var hn = gf.players.map(function (p) { return p.hand.length; });
      Object.keys(Ls.intel || {}).forEach(function (s) { Ls.intel[s].forEach(function (id) { toIntel(gf, +s, id); }); });
      gf.players.forEach(function (p, s) { while (p.hand.length < hn[s] && gf.deck.length) p.hand.push(gf.deck.pop()); });   // 情報是從手牌拿走的就補回來
      return gf;
    }
    var g = new S.Game({ players: Ls.n, markers: true, roles: !!Ls.roles, presetRoles: !!Ls.roles, agents: false, humanSeat: 0, startSeat: Ls.start || 0, rand: mulberry(Ls.seed || 20261124), strict: false });
    g.setup();
    var all = {}, used = {};
    g.deck.forEach(function (c) { all[c.id] = c; });
    g.players.forEach(function (p) { p.hand.forEach(function (c) { all[c.id] = c; }); });
    function take(id) { if (used[id] || !all[id]) throw new Error('教學 ' + Ls.id + '：卡牌 ' + id + ' 重複或不存在'); used[id] = 1; return all[id]; }
    g.players.forEach(function (p, s) {
      p.identity = Ls.ids[s];
      p.hand = ((Ls.hands || {})[s] || []).map(take);
      p.intel = ((Ls.intel || {})[s] || []).map(take);
      var ro = Ls.roles && Ls.roles[s];
      if (ro) { p.role = ro.id; p.hidden = !!ro.hidden; p.rolePublic = !ro.hidden; }
    });
    var top = (Ls.deck || []).map(take);
    var rest = Object.keys(all).map(Number).filter(function (id) { return !used[id]; }).map(function (id) { return all[id]; });
    S.shuffle(rest, g.rand);
    g.deck = rest.concat(top.slice().reverse());   // 引擎從陣列尾端抽牌；關卡資料寫「最上面的在前」
    g.discard = [];
    var pool = {}; Ls.ids.forEach(function (k) { pool[k] = (pool[k] || 0) + 1; });
    g.pool = pool; g.camps = Object.keys(pool); g.hasAgents = false;
    (Ls.known || []).forEach(function (s) { g.know[0].ident[s] = g.players[s].identity; });
    return g;
  };

  // ---------- 電腦的劇本 ----------
  function defAnswer(req, g, p) {
    switch (req.type) {
      case 'main': return req.options.canSend ? { type: 'send' } : { type: 'end' };
      case 'intel': { var o = req.options[0]; return { cardId: o.cardId, mode: o.modes[0], dir: 1, target: o.targets[0] }; }
      case 'arrive': return { type: req.canReject ? 'reject' : 'accept' };
      case 'respond': return { type: 'pass' };
      case 'choose': return req.options[0];
      case 'discard': return p.hand.slice(0, req.n).map(function (c) { return c.id; });
      case 'pick': return req.cards[0].id;
    }
    return null;
  }
  function scriptCtrl(Ls, seat) {
    var sc = (Ls.ai && Ls.ai[seat]) || {}, nth = {};
    return { ask: function (g, p, req) {
      var f = sc[req.type], r;
      if (Array.isArray(f)) { nth[req.type] = nth[req.type] || 0; r = f[nth[req.type]++]; }
      else r = typeof f === 'function' ? f(g, p, req) : f;
      if (typeof r === 'string' && (req.type === 'main' || req.type === 'arrive' || req.type === 'respond')) r = { type: r };
      return r == null ? defAnswer(req, g, p) : r;
    } };
  }

  // ---------- 玩家每一步：只開放該做的動作 ----------
  function narrowTargets(u, a) {
    var x = Object.assign({}, u);
    if (a.target != null && x.targets) x.targets = [a.target];
    if (a.intel && x.intels) x.intels = x.intels.filter(function (i) { return i.seat === a.intel.seat && i.cardId === a.intel.cardId; });
    return x;
  }
  T.filter = function (req, a) {
    var r = Object.assign({}, req);
    if (req.type === 'main') {
      var o = Object.assign({}, req.options, { skills: [], canEnd: false });
      if (a && a.use != null) { o.uses = o.uses.filter(function (u) { return u.cardId === a.use; }).map(function (u) { return narrowTargets(u, a); }); o.canSend = false; }
      else if (a && a.send) o.uses = [];
      else { o.uses = []; o.canSend = false; }
      r.options = o;
    } else if (req.type === 'intel') {
      r.options = req.options.filter(function (x) { return x.cardId === a.card; }).map(function (x) {
        return Object.assign({}, x, { modes: a.mode ? [a.mode] : x.modes, dirs: a.dir && !a.pickDir ? [a.dir] : x.dirs, targets: a.target != null ? [a.target] : x.targets });
      });
    } else if (req.type === 'arrive') {
      r.uses = a && a.use != null ? req.uses.filter(function (u) { return u.cardId === a.use; }).map(function (u) { return narrowTargets(u, a); }) : [];
    } else if (req.type === 'respond') {
      r.options = typeof a === 'string' ? req.options : req.options.filter(function (u) { return u.cardId === a.use; }).map(function (u) { return narrowTargets(u, a); });   // 'pass'＝練習按「不響應」：選項照給
    }
    return r;
  };
  T.matches = function (r, a, req) {
    if (r == null) return false;
    if (typeof a === 'string') return r.type === a;
    switch (req.type) {
      case 'main': if (a.send) return r.type === 'send';
        return r.type === 'use' && r.cardId === a.use && (a.target == null || r.target === a.target) && (!a.intel || (!!r.intel && r.intel.cardId === a.intel.cardId));
      case 'intel': return r.cardId === a.card && (!a.mode || r.mode === a.mode) && (a.target == null || r.target === a.target) && (!a.dir || (r.dir || 1) === a.dir);
      case 'arrive': case 'respond':
        return r.type === 'use' && r.cardId === a.use && (a.target == null || r.target === a.target) && (a.arg == null || r.arg === a.arg) && (!a.intel || (!!r.intel && r.intel.cardId === a.intel.cardId));
      case 'pick': return r === a.card;
      case 'choose': return r === a.value;
    }
    return true;
  };
  T.solve = function (st, req) {   // 正確的答案（無頭測試用）
    var a = st.allow;
    if (typeof a === 'string') return { type: a };
    switch (req.type) {
      case 'main': return a.send ? { type: 'send' } : { type: 'use', cardId: a.use, target: a.target, intel: a.intel };
      case 'intel': return { cardId: a.card, mode: a.mode, dir: a.dir || 1, target: a.target };
      case 'arrive': case 'respond': return { type: 'use', cardId: a.use, target: a.target, intel: a.intel, arg: a.arg };
      case 'pick': return a.card;
      case 'choose': return a.value;
    }
    return null;
  };

  // ---------- 關卡進行 ----------
  function Runner(Ls, view) { this.L = Ls; this.view = view; this.i = 0; this.done = false; }
  Runner.prototype.cur = function () { return this.L.steps[this.i]; };
  var IMMEDIATE = { say: 1, act: 1, note: 1, tap: 1, end: 1 };
  // 連續處理不必等引擎的步驟。在出牌階段的詢問中遇到 reask，回傳 'reask'
  Runner.prototype.pump = async function (g, req) {
    while (!this.done) {
      var st = this.cur();
      if (!st) return null;
      if (st.atAsk && !(req && req.type === st.atAsk)) return null;   // 要在出牌階段畫面上說明的步驟：等到被問時
      if (st.k === 'say') { await this.view.say(this, st, req, g); this.i++; continue; }
      if (st.k === 'act') { st.fn(g, this); this.view.refresh(g); this.i++; continue; }
      if (st.k === 'note') { await this.view.note(this, st, g); this.i++; continue; }
      if (st.k === 'tap') { await this.view.tap(this, st, g); this.i++; continue; }
      if (st.k === 'reask') { this.i++; if (req && req.type === 'main') return 'reask'; continue; }
      if (st.k === 'end') { this.done = true; await this.view.end(this, st, g); return new Promise(function () {}); }   // 過關：停在這裡，牌局不再往下走
      return null;
    }
    return new Promise(function () {});
  };
  Runner.prototype.onEvent = async function (type, d, g) {
    if (this.done) return;
    var st = this.cur();
    if (st && st.k === 'on' && st.type === type && (!st.when || st.when(d, g))) {
      if (st.text) await this.view.say(this, st, null, g);
      this.i++;
      await this.pump(g, null);
    } else if (st && IMMEDIATE[st.k]) await this.pump(g, null);
    else if (type === 'over') { this.done = true; await this.view.end(this, { k: 'end', fail: true, text: '牌局意外結束了（' + d.result.text + '）。按「再玩一次」重來這一關。' }, g); }
  };
  Runner.prototype.onAsk = async function (g, p, req) {
    var pr = await this.pump(g, req);
    if (pr === 'reask') return { type: 'use', cardId: -1 };   // 不存在的牌：引擎會忽略它，重新問一次出牌階段
    var st = this.cur();
    if (st && st.k === 'ask' && st.type === req.type && (!st.when || st.when(req, g))) {
      var fr = T.filter(req, st.allow), r, again = false;
      while (true) {
        r = await this.view.doStep(this, st, fr, g, p, again);
        again = true;
        if (T.matches(r, st.allow, req)) break;
        await this.view.wrong(this, st, g);
      }
      this.view.clear();
      this.i++;
      return r;
    }
    if (this.L.free) return this.view.free(this, g, p, req);   // 畢業考：玩家自己打
    return defAnswer(req, g, p);   // 這一關不教的決定：自動帶過（例如手上的響應牌沒輪到它教）
  };
  T.Runner = Runner;
  T.scriptCtrl = scriptCtrl;

  // ---------- 進度（存在瀏覽器；存不了也不影響玩） ----------
  var KEY = 'fs-tut-done';
  T.doneMap = function () { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { return {}; } };
  T.markDone = function (id) { var m = T.doneMap(); m[id] = 1; try { localStorage.setItem(KEY, JSON.stringify(m)); } catch (e) { /* 不能存就算了 */ } };
  T.nextOf = function (id) { var i = T.lessons.indexOf(T.byId[id]); return i >= 0 ? T.lessons[i + 1] || null : null; };

  if (typeof document === 'undefined') return;   // 以下是畫面（Node 測試不載入）

  // ---------- 開始／離開一關 ----------
  var UI = S.UI;
  function $(id) { return document.getElementById(id); }
  T.start = function (id) {
    var Ls = T.byId[id]; if (!Ls) return;
    T.stop();
    $('modal').classList.add('hidden');
    var g = T.build(Ls), run = new Runner(Ls, view);
    g.players.forEach(function (p) { p.ctrl = p.human ? { ask: function (g2, p2, req) { return run.onAsk(g2, p2, req); } } : (Ls.free ? S.AI.controller : scriptCtrl(Ls, p.seat)); });
    if (Ls.free) S.AI.attach(g);
    T.active = run; run.g = g; UI.tut = run;
    S.Main.game = g;
    S.Main.show('game');
    UI.init(g, { humanSeat: 0 });
    if (S.Main.musicStart) S.Main.musicStart();
    g.on(function (type, d) { if (UI.game !== g || T.active !== run) return new Promise(function () {}); return run.onEvent(type, d, g); });
    view.mount();
    g.start().catch(S.Main.error);
  };
  T.stop = function () {
    if (T.active) T.active.done = true;
    T.active = null; UI.tut = null;
    view.unmount();
  };
  // 教學中的遊戲選單
  T.menu = function () {
    var run = T.active, Ls = run && run.L;
    UI.modal('<h2>教學：' + (Ls ? Ls.code + ' ' + Ls.title : '') + '</h2><p>可以重來這一關，或回到教學列表選別的關。</p>',
      [{ label: '繼續', cls: 'primary', value: 'go' }, { label: '重來這一關', value: 'again' }, { label: '教學列表', value: 'list' }, { label: '離開教學', value: 'menu' }]).then(function (v) {
        if (v === 'again' && Ls) T.start(Ls.id);
        else if (v === 'list') { S.Main.toMenu(); T.openList(); }
        else if (v === 'menu') S.Main.toMenu();
        else if (UI.pending) UI.flow[UI.pending.req.type](UI.pending.req);
      });
  };

  // ---------- 暗幕＋說明框 ----------
  var view = T.view = {}, box = null, dim = null, timer = 0, curSpots = [], curAuto = false;
  view.mount = function () {
    var st = $('stage');
    if (!dim) { dim = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); dim.id = 'tutdim'; }
    if (!box) {
      box = document.createElement('div'); box.id = 'tutbox';
      box.addEventListener('click', function (ev) {
        var b = ev.target.closest ? ev.target.closest('[data-tb]') : null; if (!b) return;
        var k = b.getAttribute('data-tb'), run = T.active;
        if (k === 'next' && box._next) { var f = box._next; box._next = null; f(); }
        else if (k === 'again' && run) T.start(run.L.id);
        else if (k === 'go') T.start(b.getAttribute('data-id'));
        else if (k === 'list') { S.Main.toMenu(); T.openList(); }
        else if (k === 'exit') S.Main.toMenu();
      });
    }
    st.appendChild(dim); st.appendChild(box);
    dim.classList.add('hidden'); box.classList.add('hidden');
  };
  view.unmount = function () {
    clearInterval(timer); timer = 0;
    if (dim && dim.parentNode) dim.parentNode.removeChild(dim);
    if (box && box.parentNode) box.parentNode.removeChild(box);
    if (box) box._next = null;
    document.removeEventListener('keydown', onKey, true);
  };
  function onKey(ev) { if (ev.key === 'Enter' && box && box._next && $('modal').classList.contains('hidden')) { ev.preventDefault(); var f = box._next; box._next = null; f(); } }
  function spotEls(sp) {
    var out = [], f;
    if (typeof sp === 'string') {
      var map = { btns: '#btns', hand: '#hand', transit: '#transit', gridpick: '#gridpick', prompt: '#prompt' };
      var e = document.querySelector(map[sp] || sp); if (e) out.push(e);
    } else if (sp.card != null) { var c = document.querySelector('#hand .card[data-cid="' + sp.card + '"]'); if (c) out.push(c); }
    else if (sp.seat != null) { if (UI.frames[sp.seat]) out.push(UI.frames[sp.seat]); }
    else if (sp.intel != null) {   // 手機版對手框沒有情報格（2026-11-26），改照數字列
      f = UI.frames[sp.intel];
      if (f) { var sl = f.querySelector(sp.intel === UI.me ? '.me-slots' : '.slots'); out.push(sl && sl.offsetParent ? sl : (f.querySelector('.stats') || f)); }
    }
    else if (sp.guess != null) { f = UI.frames[sp.guess]; if (f && f.querySelector('.st.guess')) out.push(f.querySelector('.st.guess')); }
    return out;
  }
  function visible(e) { return !!e && !e.classList.contains('hidden') && e.offsetWidth > 0 && getComputedStyle(e).display !== 'none'; }
  function rects() {
    var els = [];
    curSpots.forEach(function (sp) { els = els.concat(spotEls(sp)); });
    if (curAuto) ['#btns', '#prompt', '#gridpick', '#notepick'].forEach(function (s) { var e = document.querySelector(s); if (visible(e) && (s !== '#btns' || e.children.length)) els.push(e); });
    return els.filter(visible).map(function (e) { var r = UI.sRect(e); return { x: r.x - 8, y: r.y - 8, w: r.w + 16, h: r.h + 16 }; });
  }
  function overlap(a, b) { return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h; }
  var lastDimKey = '', lastBoxPos = '';
  function draw() {
    if (document.hidden || !box || box.classList.contains('hidden')) return;
    var st = $('stage'), W = st.offsetWidth, H = st.offsetHeight, hs = rects();
    var cover = visible($('modal')) || visible($('dirpick')) || visible($('guide')) || visible($('idintro'));   // 這些自己就有暗幕
    var dimKey = W + '|' + H + '|' + (cover ? 'C' : hs.map(function (r) { return Math.round(r.x) + ',' + Math.round(r.y) + ',' + Math.round(r.w) + ',' + Math.round(r.h); }).join(';'));
    if (dimKey !== lastDimKey) {
      lastDimKey = dimKey;
      dim.setAttribute('viewBox', '0 0 ' + W + ' ' + H); dim.setAttribute('width', W); dim.setAttribute('height', H);
      dim.classList.toggle('hidden', cover);
      if (!cover) {
        var holes = hs.map(function (r) { return '<rect x="' + r.x + '" y="' + r.y + '" width="' + r.w + '" height="' + r.h + '" rx="12" fill="#000"/>'; }).join('');
        var rings = hs.map(function (r) { return '<rect x="' + r.x + '" y="' + r.y + '" width="' + r.w + '" height="' + r.h + '" rx="12" fill="none" stroke="#ffd76a" stroke-width="3"/>'; }).join('');
        dim.innerHTML = '<defs><mask id="tutmask"><rect width="' + W + '" height="' + H + '" fill="#fff"/>' + holes + '</mask></defs><rect width="' + W + '" height="' + H + '" fill="rgba(3,6,8,.66)" mask="url(#tutmask)"/>' + rings;
      }
    }
    // 說明框放在牌桌中央空區，避開亮著的地方；有對話框時放最上面
    var bw = box.offsetWidth, bh = box.offsetHeight, tb = UI.sRect($('table')), C = UI.center || { x0: 0, x1: tb.w, y0: 0, y1: tb.h };
    var mx = tb.x + (C.x0 + C.x1) / 2, x = Math.max(10, Math.min(W - bw - 10, mx - bw / 2));
    var cands = cover ? [10] : [tb.y + C.y0 + 10, tb.y + (C.y0 + C.y1) / 2 - bh / 2, tb.y + C.y1 - bh - 10, 10, H - bh - 10];
    var y = cands[0];
    for (var i = 0; i < cands.length; i++) {
      var r = { x: x, y: cands[i], w: bw, h: bh };
      if (!hs.some(function (h) { return overlap(r, h); })) { y = cands[i]; break; }
    }
    var lx = Math.round(x), ly = Math.round(Math.max(6, y)), posKey = lx + ',' + ly;
    if (posKey !== lastBoxPos) { lastBoxPos = posKey; box.style.left = lx + 'px'; box.style.top = ly + 'px'; }
  }
  function head(run) {
    return '<div class="tb-head"><b>教學 ' + run.L.code + '</b>　' + run.L.title +
      '<span class="tb-links"><button type="button" data-tb="again">重來</button><button type="button" data-tb="exit">離開</button></span></div>';
  }
  function showBox(html, spots, auto) {
    box.innerHTML = html; box.classList.remove('hidden');
    curSpots = spots || []; curAuto = !!auto;
    lastDimKey = ''; lastBoxPos = '';
    draw();
    if (UI.fitSoon) UI.fitSoon();
    clearInterval(timer); timer = setInterval(draw, 500);
  }
  function hideBox() { clearInterval(timer); timer = 0; lastDimKey = ''; lastBoxPos = ''; if (box) { box.classList.add('hidden'); box._next = null; } if (dim) dim.classList.add('hidden'); }
  T.onVis = function () { if (timer && !document.hidden) draw(); };
  view.say = function (run, st, req, g) {
    return new Promise(function (resolve) {
      var showHand = st.show && req && req.type === 'main';
      if (showHand) { UI.handState = { enabled: function (c) { return req.options.uses.some(function (u) { return u.cardId === c.id; }); }, click: null, sel: [] }; UI.renderHand(); }
      showBox(head(run) + '<div class="tb-text">' + (typeof st.text === 'function' ? st.text(g) : st.text) + '</div><div class="tb-btns"><button type="button" class="btn primary" data-tb="next">下一步</button></div>', st.spot, false);
      document.addEventListener('keydown', onKey, true);
      box._next = function () {
        document.removeEventListener('keydown', onKey, true);
        if (showHand) { UI.handState = null; UI.renderHand(); }
        hideBox(); resolve();
      };
    });
  };
  view.doStep = function (run, st, fr, g, p, again) {
    if (!again) showBox(head(run) + '<div class="tb-text tb-do">' + st.text + '</div><div class="tb-hint"></div>', st.spot, true);
    return UI.ask(g, p, fr);
  };
  view.wrong = function (run, st) {
    var h = box && box.querySelector('.tb-hint');
    if (h) {
      h.textContent = st.hint || '照上面的說明做喔。';
      if (h.animate) h.animate([{ opacity: 1 }, { opacity: 0.2 }, { opacity: 1 }], { duration: 500, iterations: 2 });
      else { h.classList.remove('flash'); requestAnimationFrame(function () { h.classList.add('flash'); }); }
    }
    return Promise.resolve();
  };
  view.clear = hideBox;
  view.note = function (run, st) {
    return new Promise(function (resolve) {
      showBox(head(run) + '<div class="tb-text tb-do">' + st.text + '</div>', st.spot, true);
      var iv = setInterval(function () {
        if (!T.active || T.active !== run) { clearInterval(iv); return; }
        if (UI.guess[st.seat] === st.camp) { clearInterval(iv); UI.closeNote(); hideBox(); resolve(); }
      }, 200);
    });
  };
  view.tap = function (run, st) {   // 等玩家點某個東西；點了會打開身分說明之類的畫面，等它關掉才往下
    return new Promise(function (resolve) {
      showBox(head(run) + '<div class="tb-text tb-do">' + st.text + '</div>', st.spot, false);
      var tapped = false;
      function onTap(ev) { if (ev.target.closest && ev.target.closest(st.sel)) tapped = true; }
      document.addEventListener('click', onTap, true);
      var iv = setInterval(function () {
        var stop = !T.active || T.active !== run;
        if (stop || (tapped && $('idintro').classList.contains('hidden'))) {
          clearInterval(iv); document.removeEventListener('click', onTap, true);
          if (!stop) { hideBox(); resolve(); }
        }
      }, 200);
    });
  };
  view.free = function (run, g, p, req) { return UI.ask(g, p, req); };
  view.refresh = function () { UI.renderAll(); UI.layoutSeats(true); };
  view.end = function (run, st) {
    var nx = T.nextOf(run.L.id);
    if (!st.fail) T.markDone(run.L.id);
    var lost = run.L.free && run.g && run.g.result && run.g.result.winners.indexOf(0) < 0;
    if (S.Main.endMusic) S.Main.endMusic(st.fail || lost ? 'lose' : 'win');   // 過關＝勝利音效（畢業考照輸贏）
    UI.prompt(''); UI.buttons([]);
    showBox('<div class="tb-end' + (st.fail ? ' fail' : '') + '"><div class="tb-title">' + (st.fail ? '再試一次' : '✔ 過關：' + run.L.code + ' ' + run.L.title) + '</div>' +
      '<div class="tb-text">' + (st.fail ? '' : '<b>重點</b>　') + st.text + '</div>' +
      '<div class="tb-btns"><button type="button" class="btn" data-tb="again">再玩一次</button>' +
      (nx && !st.fail ? '<button type="button" class="btn primary" data-tb="go" data-id="' + nx.id + '">下一關：' + nx.code + ' ' + nx.title + '</button>' : '') +
      '<button type="button" class="btn blue" data-tb="list">教學列表</button><button type="button" class="btn brown" data-tb="exit">回主選單</button></div></div>', [], false);
    return Promise.resolve();
  };

  // ---------- 卡牌一覽 ----------
  var GROUPS = [['自己回合用的牌', ['shitan', 'gongkai', 'weixian', 'zengyuan', 'jimi', 'suoding', 'shaohui']],
    ['情報傳遞中用的牌', ['mimi', 'poyi', 'zhuanyi', 'diaobao']], ['響應別人的牌', ['jiehuo', 'diaohu', 'lijian', 'shipo']]];
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  T.openList = function () {
    var pl = $('cardlist');
    if (!pl) {
      pl = document.createElement('div'); pl.id = 'cardlist';
      pl.addEventListener('click', function (ev) {
        if (ev.target === pl || (ev.target.closest && ev.target.closest('.cl-close'))) { T.closeList(); return; }
        var b = ev.target.closest ? ev.target.closest('[data-go]') : null;
        if (b) { var id = b.getAttribute('data-go'); T.closeList(); T.go(id); }
      });
      $('stage').appendChild(pl);
    }
    var dm = T.doneMap(), total = T.lessons.length, nd = T.lessons.filter(function (x) { return dm[x.id]; }).length;
    function chBtns(ch) {
      return '<div class="cl-btns cl-basic">' + T.lessons.filter(function (x) { return !x.card && x.code.charAt(0) === ch; }).map(function (x) {
        return '<button type="button" class="btn ' + (dm[x.id] ? 'green' : 'blue') + '" data-go="' + x.id + '">' + (dm[x.id] ? '✓ ' : '') + x.code + ' ' + x.title + '</button>';
      }).join('') + '</div>';
    }
    pl.innerHTML = '<div class="cl-box"><button type="button" class="cl-close" title="關閉">✕</button><h2>新手教學・卡牌一覽</h2>' +
      '<p class="cl-sub">第一章認識牌桌、陣營與情報怎麼傳；第二章每張功能牌各一關；第三章回合流程；第四章響應進階與畢業考。　已完成 ' + nd + '／' + total + ' 關</p>' +
      '<h3 class="cl-ch">第一章　基礎：牌桌、陣營、情報與傳法</h3>' + chBtns('1') +
      '<h3 class="cl-ch">第二章　功能牌：15 種牌各一關</h3><p class="cl-sub cl-left">每張牌都可以當情報傳出（只看顏色和傳遞方式），也可以照牌名發揮效果。點「教學」實際打一次。</p>' +
      GROUPS.map(function (gr) {
        return '<h4>' + gr[0] + '</h4><div class="cl-grid">' + gr[1].map(function (nm) {
          var cs = S.Cards.filter(function (c) { return c.name === nm; }), ls = T.lessons.filter(function (x) { return x.card === nm; });
          var art = UI.cardEl(cs[0], 'mid');
          return '<div class="cl-item"><div class="cl-art">' + art.outerHTML + '</div><div class="cl-txt"><b>' + S.NAMES[nm] + '</b><small>牌庫 ' + cs.length + ' 張・' + esc(S.TIMING[nm] || '') + '</small>' +
            S.DESC[nm].split('\n').map(function (l) { return '<p>' + esc(l) + '</p>'; }).join('') +
            '<div class="cl-btns">' + ls.map(function (x) {
              return '<button type="button" class="btn ' + (dm[x.id] ? 'green' : 'blue') + '" data-go="' + x.id + '">' + (dm[x.id] ? '✓ ' : '') + (ls.length > 1 ? x.code + ' ' + (x.short || x.title) : '教學 ' + x.code) + '</button>';
            }).join('') + '</div></div></div>';
        }).join('') + '</div>';
      }).join('') +
      '<h3 class="cl-ch">第三章　回合流程與響應時機</h3>' + chBtns('3') +
      '<h3 class="cl-ch">第四章　響應進階與畢業考</h3>' + chBtns('4') + '</div>';
    pl.classList.remove('hidden');
    if (UI.fitSoon) UI.fitSoon();
  };
  T.closeList = function () { var pl = $('cardlist'); if (pl) pl.classList.add('hidden'); };
  // 從卡牌一覽開始一關：正在進行一般牌局時先確認
  T.go = function (id) {
    var g = UI.game;
    if (g && !g.result && !UI.tut) {
      UI.modal('<h2>開始教學？</h2><p>會離開目前這一局（不會存檔）。</p>', [{ label: '開始教學', cls: 'primary', value: true }, { label: '取消', value: false }]).then(function (v) {
        if (v) T.start(id); else if (UI.pending) UI.flow[UI.pending.req.type](UI.pending.req);
      });
    } else T.start(id);
  };
})(FS);
