// 風聲再臨 單機同人版：遊戲引擎（與畫面無關，可在 Node 無頭執行）。規則依 work/開發規格.md。
// M1：基礎牌 87 張、身分只有軍情與潛伏。M2：角色牌（技能寫在 js/roles.js，這裡只留接點：hook／技能響應／直接成功接收）。
var FS = globalThis.FS || (globalThis.FS = {});
(function (S) {
  'use strict';

  class GameOver extends Error { constructor(result) { super('GameOver'); this.result = result; } }
  S.GameOver = GameOver;

  function shuffle(a, rand) {
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(rand() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  S.shuffle = shuffle;

  // 指定目標的牌：離間可以改它的目標
  var TARGETED = { shitan: 1, suoding: 1, zhuanyi: 1, weixian: 1, gongkai: 1 };

  // 要使用者本人執行的牌：使用者死亡就不結算（增援、機密文件＝他抽牌；試探＝他問、他拿牌；公開文本＝跟他換牌；危險情報／破譯／秘密下達＝他看牌選牌）
  var NEED_USER = { zengyuan: 1, jimi: 1, shitan: 1, gongkai: 1, weixian: 1, poyi: 1, mimi: 1 };
  class Game {
    constructor(opts) {
      this.opts = Object.assign({ players: 5, markers: true, roles: false, agents: false, humanSeat: -1, startSeat: 'random', maxTurns: 400, strict: false }, opts || {});
      this.rand = this.opts.rand || Math.random;
      this.listeners = [];
      this.logLines = [];
      this.uid = 0;
      this.result = null;
      this.trace = this.opts.trace ? [] : null;   // 除錯紀錄（opts.trace）：響應事件 ID、響應鏈、結算順序、技能代價、電腦的選擇（work/trace_game.js 印出）
    }

    // ---------- 事件與紀錄 ----------
    on(fn) { this.listeners.push(fn); }
    tr(ev) { if (this.trace) this.trace.push(Object.assign({ turn: this.turnNo, turnSeat: this.turn ? this.turn.seat : null, phase: this.turn ? this.turn.phase : null }, ev)); }
    async emit(type, d) {
      d = d || {};
      for (var i = 0; i < this.listeners.length; i++) {
        var r = this.listeners[i](type, d, this);
        if (r && typeof r.then === 'function') await r;
      }
    }
    // text：知情者看到的完整內容；o.only＝知情者座位；o.pub＝其他人看到的內容（沒有就不顯示）
    async log(text, o) {
      this.logLines.push(text);
      await this.emit('log', { text: text, only: o && o.only || null, pub: o && o.pub || null, cls: o && o.cls || '' });
    }
    N(seat) { return this.players[seat].name; }

    // ---------- 開局 ----------
    setup() {
      var o = this.opts, n = o.players, self = this;
      var agents = !!o.agents && !!o.roles;   // 特工的任務寫在角色牌上，所以要有角色牌才有特工
      var pool = (agents || !S.IDENT_POOL_BASIC[n] ? S.IDENT_POOL : S.IDENT_POOL_BASIC)[n];   // 7 人只有含特工的配置
      if (!pool) throw new Error('不支援的人數：' + n);
      var ids = [];
      Object.keys(pool).forEach(function (k) { for (var i = 0; i < pool[k]; i++) ids.push(k); });
      shuffle(ids, this.rand);
      this.pool = pool;
      this.hasAgents = !!pool.te;
      this.camps = Object.keys(pool);
      this.players = [];
      var ai = 0;
      for (var s = 0; s < n; s++) {
        var human = s === o.humanSeat;
        this.players.push({
          seat: s, name: human ? '你' : S.AI_NAMES[ai++ % S.AI_NAMES.length], human: human, identity: ids[s], revealed: false,
          alive: true, hand: [], intel: [], ctrl: null,
          role: null, hidden: false, rolePublic: false, flags: {},   // 角色：hidden＝面朝下；rolePublic＝大家都知道是哪個角色（暴露過、非狀態角色、死亡）
          stats: { sent: 0, used: 0, kills: 0, burned: 0, skills: 0 }
        });
      }
      this.deck = shuffle(S.Cards.map(function (c) {
        return { id: c.id, name: c.name, color: c.color, send: c.send, turn: o.markers && c.turn, lock: o.markers && c.lock, v: c.v };
      }), this.rand);
      this.discard = []; this.removed = [];
      this.deaths = []; this.deckCycles = 0; this.deckEmpty = false;
      this.know = this.players.map(function () { return { ident: {} }; });   // 確定知道的身分（試探等）
      this.players.forEach(function (p) { for (var i = 0; i < 2; i++) p.hand.push(self.deck.pop()); });
      var st = o.startSeat;
      this.turnSeat = st === 'human' && o.humanSeat >= 0 ? o.humanSeat : (typeof st === 'number' ? st % n : Math.floor(this.rand() * n));
      this.turnNo = 0; this.turn = null; this.transit = null;
      this.useRoles = !!o.roles && !!S.R;
      return this;
    }

    // ---------- 基本查詢 ----------
    alive() { return this.players.filter(function (p) { return p.alive; }); }
    next(seat, dir) {
      var n = this.players.length, s = seat;
      for (var i = 0; i < n; i++) { s = (s + (dir || 1) + n) % n; if (this.players[s].alive) return s; }
      return seat;
    }
    counts(p) {
      var c = { red: 0, blue: 0, dual: 0, black: 0, true: 0 };
      p.intel.forEach(function (x) { c[x.color]++; if (x.color !== 'black') c.true++; });
      return c;
    }
    // 某陣營顏色的情報數（雙色可算）
    ownCount(p, color) { var c = this.counts(p); return c[color] + c.dual; }
    totalTrue() { var self = this, t = 0; this.players.forEach(function (p) { if (p.alive) t += self.counts(p).true; }); return t; }
    burnable() {   // 可以燒毀的假情報
      var out = [];
      this.players.forEach(function (p) { if (p.alive) p.intel.forEach(function (c) { if (c.color === 'black' && !c.lock) out.push({ seat: p.seat, cardId: c.id }); }); });
      return out;
    }
    findHand(p, id) { for (var i = 0; i < p.hand.length; i++) if (p.hand[i].id === id) return p.hand[i]; return null; }
    // 可以當功能牌用的牌：手牌，加上就計（老鬼）存有的真情報
    usable(p) { return this.useRoles ? S.R.usable(this, p) : p.hand; }
    findUsable(p, id) {
      var c = this.findHand(p, id);
      if (c || !this.useRoles) return c;
      var l = S.R.usable(this, p);
      for (var i = 0; i < l.length; i++) if (l[i].id === id) return l[i];
      return null;
    }
    takeUse(p, card) {
      if (p.hand.indexOf(card) >= 0) return this.take(p, card);
      var i = p.intel.indexOf(card);
      if (i < 0) throw new Error(p.name + ' 沒有 ' + S.cardText(card));
      p.intel.splice(i, 1);
      return card;
    }
    immune(q) { return this.useRoles && S.R.immune(this, q); }   // 城府：試探、秘密下達等不能指定他
    take(p, card) { var i = p.hand.indexOf(card); if (i < 0) throw new Error(p.name + ' 手上沒有 ' + S.cardText(card)); p.hand.splice(i, 1); return card; }

    // ---------- 抽牌、棄牌 ----------
    drawTop() {
      if (!this.deck.length) {
        if (!this.discard.length) return null;
        this.deck = shuffle(this.discard, this.rand); this.discard = []; this.deckCycles++;
        this.logLines.push('牌庫抽完，棄牌堆洗勻成為新牌庫');
        this.reshuffled = true;
      }
      var c = this.deck.pop();
      if (!this.deck.length) this.deckEmpty = true;   // 抽到最後一張的那一刻就算「牌庫抽光過」（貝雷帽、福爾摩斯、小馬哥的期限）
      return c;
    }
    // 牌庫是否已經抽光過（不用等到重洗；2026-11-26 審查報告）
    get deckOut() { return !!this.deckEmpty || this.deckCycles > 0; }
    async draw(p, n, why) {
      var got = [];
      for (var i = 0; i < n; i++) { var c = this.drawTop(); if (!c) break; got.push(c); }
      if (this.reshuffled) { this.reshuffled = false; await this.emit('reshuffle', {}); await this.emit('log', { text: '牌庫抽完，棄牌堆洗勻成為新牌庫', cls: 'sys' }); }
      if (!got.length) return got;
      got.forEach(function (c) { p.hand.push(c); });
      await this.emit('draw', { seat: p.seat, n: got.length, cards: got, why: why || '' });
      await this.log(p.name + ' 抽了 ' + got.length + ' 張牌：' + got.map(S.cardText).join('、'), { only: [p.seat], pub: p.name + ' 抽了 ' + got.length + ' 張牌' });
      return got;
    }
    async discardCards(p, cards, why) {
      var self = this;
      cards = cards.filter(function (c) { return p.hand.indexOf(c) >= 0; });
      if (!cards.length) return;
      cards.forEach(function (c) { self.take(p, c); self.discard.push(c); });
      await this.emit('discard', { seat: p.seat, cards: cards, why: why || '' });
      await this.log(p.name + ' 棄掉 ' + cards.map(S.cardText).join('、'));
      await this.hook('discard', { p: p, cards: cards, why: why || '' });   // 線索
    }
    async askDiscard(p, n, why) {
      n = Math.min(n, p.hand.length);
      if (n <= 0) return;
      var ids = await this.ask(p, { type: 'discard', n: n, why: why });
      var self = this, cards = [];
      (ids || []).forEach(function (id) { var c = self.findHand(p, id); if (c && cards.indexOf(c) < 0) cards.push(c); });
      if (cards.length !== n) {
        if (this.opts.strict) throw new Error('棄牌數不對：' + p.name + ' 要棄 ' + n + ' 張');
        cards = p.hand.slice(0, n);
      }
      await this.discardCards(p, cards, why);
    }

    // ---------- 詢問玩家 ----------
    async ask(p, req) {
      req.seat = p.seat;
      await this.emit('wait', { seat: p.seat, req: req });
      var r = await p.ctrl.ask(this, p, req);
      await this.emit('waitEnd', { seat: p.seat, req: req });
      return r;
    }
    // 角色技能的觸發點（沒有角色時什麼都不做）
    async hook(point, ctx) { if (this.useRoles) await S.R.hook(this, point, ctx); }
    bad(msg) { if (this.opts.strict) throw new Error(msg); this.logLines.push('（無效操作：' + msg + '）'); return null; }

    // ---------- 主流程 ----------
    // 遊戲結束時寫進文字紀錄：獲勝陣營、勝方、敗方，每個人附角色與身分（使用者 2026-11-28：「文字紀錄也要寫哪陣營獲勝與誰勝誰敗」「各角色的身分」）。
    // 順序和結算表一樣：玩家最上面 → 其他勝方 → 敗方；同組和玩家同陣營的在前，其餘照軍情、潛伏、特工，同陣營照行動順序
    resultLines(res) {
      var self = this, n = this.players.length, hs = this.opts.humanSeat >= 0 ? this.opts.humanSeat : null;
      var ORD = { jun: 0, qian: 1, te: 2 }, myId = hs != null ? this.players[hs].identity : null;
      var won = function (p) { return res.winners.indexOf(p.seat) >= 0; };
      var key = function (p) { return [p.seat === hs ? 0 : 1, won(p) ? 0 : 1, p.identity === myId ? -1 : ORD[p.identity], hs != null ? (p.seat - hs + n) % n : p.seat]; };
      var ps = this.players.slice().sort(function (a, b) { var ka = key(a), kb = key(b); for (var i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return ka[i] - kb[i]; return 0; });
      var desc = function (p) { return p.name + '（' + (self.useRoles && p.role ? S.RoleById[p.role].name + '・' : '') + S.CAMP[p.identity] + '）'; };
      var ids = [];
      if (res.camp && res.camp !== 'te') ids.push(res.camp);
      res.winners.forEach(function (s) { var id = self.players[s].identity; if (ids.indexOf(id) < 0) ids.push(id); });
      var W = ps.filter(won), L = ps.filter(function (p) { return !won(p); }), out = [];
      if (ids.length) out.push({ text: '獲勝陣營：' + ids.map(function (id) { return S.CAMP[id] + (id === 'te' ? '' : '陣營'); }).join('＋'), cls: 'sys res-win' });
      else out.push({ text: '平手：沒有人獲勝', cls: 'sys res-win' });
      if (W.length) out.push({ text: '勝方：' + W.map(desc).join('、'), cls: 'res-w' });
      if (L.length) out.push({ text: (W.length ? '敗方：' : '身分：') + L.map(desc).join('、'), cls: 'res-l' });
      return out;
    }
    async start() {
      try {
        await this.emit('start', {});
        await this.log('遊戲開始：' + this.players.length + ' 人局，' + this.N(this.turnSeat) + ' 先手', { cls: 'sys' });
        if (this.useRoles) { await S.R.chooseRoles(this); await this.hook('gameStart', {}); }
        while (true) {
          if (this.turnNo >= this.opts.maxTurns) throw new GameOver({ winners: [], camp: null, reason: 'limit', text: '回合數到達上限，平手' });
          await this.playTurn(this.players[this.turnSeat]);
          this.turnSeat = this.next(this.turnSeat, 1);
        }
      } catch (e) {
        if (!(e instanceof GameOver)) throw e;
        this.result = e.result;
        if (this.transit && this.transit.card) { this.discard.push(this.transit.card); this.transit.card = null; }   // 傳遞途中就宣勝（例如合謀換情報）：那份情報進棄牌堆
        this.transit = null;
        await this.emit('over', { result: e.result });
        await this.log('遊戲結束：' + e.result.text, { cls: 'sys' });
        var rl = this.resultLines(e.result);
        for (var ri = 0; ri < rl.length; ri++) await this.log(rl[ri].text, { cls: rl[ri].cls });
        return e.result;
      }
    }

    async playTurn(p) {
      this.turnNo++;
      this.turn = { seat: p.seat, sent: false, sentOnce: false, locked: new Set(), phase: 'start' };
      await this.emit('turnStart', { seat: p.seat });
      await this.log('── 第 ' + this.turnNo + ' 回合：' + p.name + ' ──', { cls: 'turn' });
      await this.hook('turnStart', { p: p });
      this.turn.phase = 'draw';
      var dctx = { p: p, n: 2, skip: false };
      await this.hook('beforeDraw', dctx);   // 先機後置、英雄本色、戰術大師
      if (!dctx.skip && p.alive) await this.draw(p, dctx.n, 'turn');
      if (p.alive) await this.hook('afterDraw', dctx);   // 精明
      this.turn.phase = 'main1';
      var guard = 0;
      while (p.alive) {
        var opt = this.mainOptions(p);
        if (++guard > 40) {   // 防呆：不該發生
          if (!this.turn.sent && !this.turn.sentOnce && opt.canSend) await this.sendIntel(p, null);
          break;
        }
        await this.emit('phase', {});
        var r = await this.ask(p, { type: 'main', options: opt });
        if (!r || r.type === 'end') {
          if (this.turn.sent || this.turn.sentOnce || !opt.canSend) break;
          this.bad(p.name + ' 還沒傳出情報就要結束回合');
          await this.sendIntel(p, null);
          break;
        } else if (r.type === 'send') {
          if (this.turn.sent || !opt.canSend) { this.bad(p.name + ' 不能再傳出情報'); continue; }
          await this.sendIntel(p, r);
          this.turn.sentOnce = true;
          if (p.alive && this.turn.extraSend > 0) { this.turn.extraSend--; this.turn.sent = false; this.turn.phase = 'main1'; continue; }   // 單槍匹馬：可額外再傳出 1 次（非強制）
          break;   // 說明書的回合流程：傳出情報 → 棄牌 → 回合結束（沒有「出牌 2」，使用者 2026-11-23 確認）
        } else if (r.type === 'use') {
          var u = null;
          for (var i = 0; i < opt.uses.length; i++) if (opt.uses[i].cardId === r.cardId && (opt.uses[i].alt || null) === (r.alt || null)) u = opt.uses[i];
          if (!u || !this.checkPick(u, r)) { this.bad(p.name + ' 不能這樣使用卡牌 ' + JSON.stringify(r)); if (guard > 30) break; continue; }
          var uInfo = Object.assign({}, r, { src: u.src || r.src || null, asName: u.asName || r.asName || null });
          await this.useCard(p, this.findUsable(p, r.cardId), uInfo);
        } else if (r.type === 'skill') {
          var okSk = opt.skills.some(function (x) { return x.sk === r.sk; });
          if (!okSk || !(await S.R.useMain(this, p, r))) { this.bad(p.name + ' 不能發動技能 ' + JSON.stringify(r)); if (guard > 30) break; }
        }
      }
      if (p.alive) {
        this.turn.phase = 'end';
        await this.emit('phase', {});
        if (p.hand.length > 6) await this.askDiscard(p, p.hand.length - 6, 'limit');
      }
      if (p.alive) await this.hook('turnEnd', { p: p });   // 算計、先機後置、破釜沉舟、潛藏伏擊、凋零、他人的致命一擊
      if (this.useRoles) await S.R.cleanup(this, p);   // 喬裝借來的技能還回去
      await this.emit('turnEnd', { seat: p.seat });
    }

    // 自己回合中可以主動做的事
    mainOptions(p) {
      var self = this, uses = [];
      var othersWithHand = this.players.filter(function (q) { return q.alive && q !== p && q.hand.length > 0; }).map(function (q) { return q.seat; });
      var others = this.players.filter(function (q) { return q.alive && q !== p; }).map(function (q) { return q.seat; });
      var shitanT = othersWithHand.filter(function (s) { return !self.immune(self.players[s]); });
      var burn = this.burnable(), tt = this.totalTrue(), heran = this.useRoles && S.R.can(this, p, 'heran');
      this.usable(p).forEach(function (c) {
        var u = null, fromIntel = p.hand.indexOf(c) < 0, nm = fromIntel && c.name === 'mimi' ? 'shipo' : c.name;
        switch (nm) {
          case 'shitan': if (shitanT.length) u = { need: 'player', targets: shitanT }; break;
          case 'gongkai': case 'weixian':
            if (othersWithHand.length) u = { need: 'player', targets: othersWithHand, extra: nm === 'weixian' && heran && othersWithHand.length > 1 }; break;
          case 'zengyuan': u = { need: 'none' }; break;
          case 'jimi': if (tt > 4) u = { need: 'none' }; break;
          case 'suoding':
            if (!self.turn.sent) { var ts = others.filter(function (s) { return !self.turn.locked.has(s); }); if (ts.length) u = { need: 'player', targets: ts }; }
            break;
          case 'shaohui': if (burn.length) u = { need: 'intel', intels: burn }; break;
        }
        if (u) { u.cardId = c.id; u.name = nm; if (fromIntel) u.src = 'intel'; if (nm !== c.name) u.asName = nm; uses.push(u); }
      });
      var skills = [];
      if (this.useRoles) S.R.mainExtra(this, p, uses, skills);   // 主動技能、拷問（試探／公開文本改用）
      var canSend = !this.turn.sent && (p.hand.length > 0 || this.deck.length + this.discard.length > 0) && others.length > 0;
      return { uses: uses, skills: skills, canSend: canSend, canEnd: this.turn.sent || this.turn.sentOnce || !canSend, intel: canSend ? this.intelOptions(p, null) : [] };
    }
    // 檢查玩家選的目標是否在可選範圍內
    checkPick(u, r) {
      if (u.need === 'player') return u.targets.indexOf(r.target) >= 0 && (r.target2 == null || (!!u.extra && r.target2 !== r.target && u.targets.indexOf(r.target2) >= 0));
      if (u.need === 'intel') return !!r.intel && u.intels.some(function (x) { return x.seat === r.intel.seat && x.cardId === r.intel.cardId; });
      if (u.need === 'code') return r.arg === 0 || r.arg === 1 || r.arg === 2;
      return true;
    }

    // ---------- 使用卡牌 ----------
    entry(p, card, info, respondTo) {
      return {
        id: ++this.uid, user: p.seat, card: card, name: info.asName || card.name, target: info.target == null ? null : info.target, target2: info.target2 == null ? null : info.target2, src: info.src || null,
        intel: info.intel || null, arg: info.arg == null ? null : info.arg, respondTo: respondTo || null, negated: false, kept: false, alt: info.alt || null
      };
    }
    useText(e) {
      var s = this.N(e.user) + ' 使用' + S.label(e.card);
      if (e.alt === 'kaowen') return s + '發動【拷問】，指定 ' + this.N(e.target);
      if (e.alt === 'jinji') return s + '發動【緊急下達】，要檢視 ' + this.N(e.target) + ' 的手牌並指定他傳出的情報';
      if (e.alt === 'jimin') s += '（機敏）';
      if (e.src === 'intel') s += '（就計：用存有的情報' + (e.name !== e.card.name ? '當' + S.label({ name: e.name }) : '') + '）';
      if (e.name === 'shipo' && e.respondTo) s += '，要讓 ' + this.N(e.respondTo.user) + ' 的' + S.label(e.respondTo.card) + '無效';
      else if (e.name === 'lijian' && e.respondTo) s += '，把' + S.label(e.respondTo.card) + '的目標改成 ' + this.N(e.target);
      else if (e.name === 'shaohui' && e.intel) s += '，要燒毀 ' + this.N(e.intel.seat) + ' 的一張假情報';
      else if (e.name === 'mimi') s += '，對 ' + this.N(e.target) + ' 宣言暗號「' + S.CODES[e.arg] + '」';
      else if (e.target != null) s += '，指定 ' + this.N(e.target) + (e.target2 != null ? '、' + this.N(e.target2) : '');
      return s;
    }
    // 主動使用（自己回合中，或情報到面前時的轉移／破譯）
    async useCard(p, card, info) {
      var fromIntel = p.hand.indexOf(card) < 0 && p.intel.indexOf(card) >= 0;
      this.takeUse(p, card);
      p.stats.used++;
      var meta = info || {};
      if (fromIntel && !meta.src) {
        meta = Object.assign({}, meta, { src: 'intel' });
        if (card.name === 'mimi' && !meta.asName) meta.asName = 'shipo';
      }
      var e = this.entry(p, card, meta, null);
      await this.emit('use', { entry: e });
      await this.log(this.useText(e));
      await this.hook('cardUse', { p: p, e: e });   // 殺意、反偵
      var tr = { kind: 'use', entry: e, actor: p.seat };
      await this.respond(tr);
      if (e.negated) { await this.dispose(e); await this.emit('used', { entry: e }); return e; }
      if (tr.chain && tr.chain.length) await this.emit('resolving', { entry: e });   // 有人響應過：輪到這張結算（畫面逐張標示，不影響規則）
      await this.resolve(e, null);
      await this.dispose(e);
      await this.emit('used', { entry: e });
      return e;
    }
    async dispose(e) {
      if (e.kept) return;
      if (this.useRoles) {   // 核燃機體：被鋼鐵特工識破／離間的牌加入他的手牌
        var hq = S.R.heranTake(this, e);
        if (hq) {
          await this.emit('gain', { seat: hq.seat, cards: [e.card], why: '核燃機體' });
          await this.log(hq.name + ' 把 ' + this.N(e.user) + ' 的' + S.label(e.card) + '加入手牌（核燃機體）');
          return;
        }
      }
      // 試探、秘密下達：只要打出過（非改用技能），就面朝下移出遊戲（被識破、疊加後沒有效果也一樣），確保對照表不會外流（使用者 2026-11-23）
      if (!e.alt && (e.name === 'shitan' || e.name === 'mimi')) this.removed.push(e.card);
      else this.discard.push(e.card);
    }

    // ---------- 響應 ----------
    // 詢問順序：情報接收時從接收者起依傳遞方向（直達依行動順序）；其餘從被響應者的下一位起依座位順序
    respondOrder(trig, last) {
      var n = this.players.length, t = this.transit;
      var dir = ((trig.kind === 'accept' || trig.kind === 'arrive') && t && t.mode !== 'zhi') ? t.dir : 1;
      var out = [], s = last;
      for (var i = 0; i < n - 1; i++) { s = (s + dir + n) % n; if (this.players[s].alive) out.push(s); }
      return out;
    }
    // 離間可以改成誰：新目標要是這張牌本來就能指定的人（例如試探只能指定有手牌的他人）
    lijianTargets(E, q) {
      var self = this;
      return this.players.filter(function (x) { return !self.lijianWhy(E, x); }).map(function (x) { return x.seat; });
    }
    // 不能改成 x 的原因（空字串＝可以）。畫面選目標時標在玩家框上（使用者 2026-11-26：為什麼離間只能選特定的人）
    lijianWhy(E, x) {
      if (!x.alive) return '已死亡';
      if (x.seat === E.user) return '原使用者（不能改回他）';
      if (x.seat === E.target || x.seat === E.target2) return '已經是目標';
      if ((E.name === 'shitan' || E.alt === 'kaowen') && this.immune(x)) return '城府：不能被' + (E.alt === 'kaowen' ? '拷問' : '試探');
      if ((E.name === 'shitan' || E.name === 'gongkai' || E.name === 'weixian') && E.alt !== 'kaowen' && !x.hand.length) return '沒有手牌（' + S.NAMES[E.name] + '只能指定有手牌的人）';
      if (E.name === 'suoding' && this.turn && this.turn.locked.has(x.seat)) return '已經被鎖定';
      return '';
    }
    // 響應鏈照現在這樣結算下去：pr＝第一個生效的改向（調虎離山、截獲、截上截）；diaohu＝目前最上層生效的改向本身是否為調虎離山。
    // 後發先至：從最後一張往前看，識破照結算順序算
    pendingRedirect(chain) {
      var neg = new Set(), pr = null;
      for (var j = (chain || []).length - 1; j >= 0; j--) {
        var x = chain[j];
        if (neg.has(x) || x.negated) continue;
        if (x.skill === 'jieshang') { pr = pr || { name: 'jiehuo', user: x.user }; continue; }
        if (x.skill) continue;
        if (x.name === 'shipo' && x.respondTo) { neg.add(x.respondTo); continue; }
        if (x.name === 'diaohu' || x.name === 'jiehuo') pr = pr || { name: x.name, user: x.user };
      }
      var dh = !!(pr && pr.name === 'diaohu');
      return pr ? { name: pr.name, user: pr.user, diaohu: dh } : null;
    }
    responseOptions(q, trig, top) {
      var self = this, t = this.transit, out = [];
      // 同一次接收只能有一張處於頂層生效的調虎離山（前一張被識破，或被截獲／截上截壓過時可再出）
      var pr = trig.kind === 'accept' ? this.pendingRedirect(trig.chain) : null;
      var burn = null;
      this.usable(q).forEach(function (c) {
        var o = null, fromIntel = q.hand.indexOf(c) < 0, nm = fromIntel && c.name === 'mimi' ? 'shipo' : c.name;   // 就計：秘密下達當情報後效果變識破
        switch (nm) {
          case 'shipo': if (top && top.user !== q.seat) o = { need: 'none' }; break;
          case 'lijian':
            if (top && top.user !== q.seat && TARGETED[top.name] && top.alt !== 'jinji' && top.target != null) { var ts = self.lijianTargets(top, q); if (ts.length) o = { need: 'player', targets: ts }; }
            break;
          case 'shaohui': burn = burn || self.burnable(); if (burn.length) o = { need: 'intel', intels: burn }; break;
          case 'poyi': if (t && t.card && !t.faceUp && !t.seen.has(q.seat)) o = { need: 'none' }; break;
          case 'jiehuo': if (trig.kind === 'accept' && q.seat !== self.turn.seat && q.seat !== trig.actor && !(pr && pr.name === 'jiehuo' && pr.user === q.seat)) o = { need: 'none' }; break;
          case 'diaohu': if (trig.kind === 'accept' && q.seat !== trig.actor && trig.actor !== t.sender && !(pr && pr.diaohu)) o = { need: 'none' }; break;
          case 'mimi': if (trig.kind === 'announce' && q.seat !== trig.actor && self.players[trig.actor].hand.length > 0 && !self.immune(self.players[trig.actor])) o = { need: 'code', target: trig.actor }; break;
          case 'diaobao': if (trig.kind === 'return' && q.seat !== t.sender && t.mode !== 'wen') o = { need: 'none' }; break;
        }
        if (o) { o.cardId = c.id; o.name = nm; if (fromIntel) o.src = 'intel'; if (nm !== c.name) o.asName = nm; out.push(o); }
      });
      if (this.useRoles) S.R.respExtra(this, q, trig, top, out);   // 技能響應、拷問、機敏
      return out;
    }
    // 一個響應點：大家輪流決定要不要響應，全部決定完才由後往前結算（後發先至）
    async respond(trig) {
      var chain = [], last = trig.actor, top = trig.kind === 'use' ? trig.entry : null;
      trig.chain = chain; trig.id = trig.id || ++this.uid;   // 響應事件 ID：技能「同一時機只能用一次」就記在這個事件上
      this.tr({ t: 'open', id: trig.id, kind: trig.kind, actor: trig.actor, top: top ? (top.name || top.skill) : null });
      var order = this.respondOrder(trig, last), i = 0, selfAsked = false, skCancels = 0;
      if ((trig.kind === 'received' || (trig.kind === 'accept' && trig.direct)) && this.players[last] && this.players[last].alive) {
        order.unshift(last);
        if (trig.kind === 'accept' && trig.direct) selfAsked = true;
      }
      while (true) {
      while (i < order.length) {
        var q = this.players[order[i]];
        var opts = this.responseOptions(q, trig, top);
        if (!opts.length) { i++; continue; }
        var r = await this.ask(q, { type: 'respond', trig: trig, top: top, options: opts });
        if (r && r.type === 'skill') {   // 用技能響應：先付代價，結算時才生效（不能被識破）
          var so = null;
          for (var k2 = 0; k2 < opts.length; k2++) if (opts[k2].skill === r.sk) so = opts[k2];
          var se = so ? await S.R.respSkill(this, q, so, r, trig, top) : null;
          if (!so) this.bad(q.name + ' 的技能響應無效 ' + JSON.stringify(r));
          if (!se) {
            if (q.human && so && ++skCancels < 12) continue;   // 取消響應技能：不跳過此玩家，仍可改用其他牌或技能
            i++; continue;
          }
          skCancels = 0;
          chain.push(se);
          this.tr({ t: 'skill', id: trig.id, by: q.seat, sk: se.skill, cost: se.data && se.data.text || '' });
          last = q.seat; order = this.respondOrder(trig, last); i = 0;
          continue;
        }
        if (!r || r.type !== 'use') { i++; continue; }
        var o = null;
        for (var k = 0; k < opts.length; k++) if (opts[k].cardId === r.cardId && (opts[k].alt || null) === (r.alt || null)) o = opts[k];
        if (!o || !this.checkPick(o, r)) { this.bad(q.name + ' 的響應無效 ' + JSON.stringify(r)); i++; continue; }
        var card = this.takeUse(q, this.findUsable(q, r.cardId));
        q.stats.used++;
        var info = { target: r.target, intel: r.intel, arg: r.arg, alt: o.alt || null, asName: o.asName || null, src: o.src || null };
        if ((card.name === 'mimi' && !o.alt && !o.asName) || o.alt === 'jinji') info.target = trig.actor;
        var e = this.entry(q, card, info, top);
        e.onTrig = trig.kind;
        chain.push(e);
        this.tr({ t: 'resp', id: trig.id, by: q.seat, card: card.name, alt: o.alt || null, target: info.target != null ? info.target : null });
        await this.emit('use', { entry: e, response: true });
        await this.log(this.useText(e));
        await this.hook('cardUse', { p: q, e: e });
        top = e;   // 識破只能響應最後使用的這張功能牌
        last = q.seat; order = this.respondOrder(trig, last); i = 0;
      }
        // 帽子戲法：怪盜九九自己接收情報時也能用（使用者定案），在其他人都決定完之後問他
        if (selfAsked || trig.kind !== 'accept' || !this.useRoles) break;
        selfAsked = true;
        var me0 = this.players[trig.actor], so3 = me0.alive ? S.R.selfRespOptions(this, me0, trig) : [];
        if (!so3.length) break;
        var r3 = await this.ask(me0, { type: 'respond', trig: trig, top: top, options: so3, self: true });
        var se3 = r3 && r3.type === 'skill' && r3.sk === so3[0].skill ? await S.R.respSkill(this, me0, so3[0], r3, trig, top) : null;
        if (!se3) break;
        chain.push(se3); last = me0.seat; order = this.respondOrder(trig, last); i = 0;
      }
      // 後發先至。秘密下達例外（使用者 2026-11-22 決定）：可以疊，其餘響應結算完後依打出的先後一張一張結算
      var later = [];
      if (chain.length) this.tr({ t: 'chain', id: trig.id, order: chain.slice().reverse().map(function (x) { return (x.skill || x.name) + '@' + x.user; }) });
      for (var j = chain.length - 1; j >= 0; j--) {
        var x = chain[j];
        this.tr({ t: 'resolve', id: trig.id, what: x.skill || x.name, user: x.user, negated: !!x.negated, userAlive: this.players[x.user].alive });
        if (x.skill) { await S.R.resolveSkill(this, x, trig); continue; }
        if (x.name === 'mimi' && trig.kind === 'announce' && !x.alt) { later.unshift(x); continue; }
        if (!x.negated) { await this.emit('resolving', { entry: x }); await this.resolve(x, trig); }
        await this.dispose(x);
        await this.emit('used', { entry: x, response: true });
      }
      for (var m = 0; m < later.length; m++) {
        if (!later[m].negated) { await this.emit('resolving', { entry: later[m] }); await this.resolve(later[m], trig); }
        await this.dispose(later[m]);
        await this.emit('used', { entry: later[m], response: true });
      }
    }

    // ---------- 各牌效果 ----------
    async resolve(e, trig) {
      var u = this.players[e.user], t = e.target == null ? null : this.players[e.target];
      // 使用者在結算前死亡（例如回合玩家被暗殺）：要他本人抽牌、拿牌、看牌、選牌的效果失去執行條件，不結算；
      // 鏈上其他人的牌照常結算（2026-11-26 職業殺手審查）
      if (!u.alive && (e.alt === 'kaowen' || e.alt === 'jinji' || NEED_USER[e.name])) {
        this.tr({ t: 'void', what: e.name, user: e.user, why: '使用者已死亡' });
        await this.log(u.name + ' 已死亡，' + S.label(e.card) + '失去效果', { cls: 'sys' });
        return;
      }
      if (e.alt === 'kaowen') { await S.R.kaowen(this, e, u, t); return; }
      if (e.alt === 'jinji') { await S.R.jinji(this, e, u, trig); return; }
      switch (e.name) {
        case 'zengyuan': await this.draw(u, 1 + this.counts(u).black, 'zengyuan'); break;
        case 'jimi': { var tt = this.totalTrue(); var n = tt > 7 ? 3 : (tt > 4 ? 2 : 0); if (n) await this.draw(u, n, 'jimi'); break; }
        case 'suoding':
          if (t && t.alive) { this.turn.locked.add(t.seat); await this.emit('lock', { seat: t.seat, by: u.seat }); await this.log(t.name + ' 被鎖定：本回合傳到他面前的情報不能拒收'); }
          break;
        case 'shaohui': await this.burn(e); break;
        case 'poyi': await this.peek(u); break;
        case 'shitan': await this.fxShitan(e, u, t); break;
        case 'gongkai': await this.fxGongkai(e, u, t); break;
        case 'weixian': await this.fxWeixian(e, u, t); if (e.target2 != null && u.alive) await this.fxWeixian(e, u, this.players[e.target2]); break;   // 核燃機體：第二個目標
        case 'zhuanyi': e.ok = !!(t && t.alive); break;   // 由 arrive() 接手
        case 'shipo':
          if (e.respondTo && !e.respondTo.negated) {
            e.respondTo.negated = true; e.respondTo.negatedBy = e.user;
            await this.emit('negate', { entry: e.respondTo, by: e });
            await this.log(this.N(e.respondTo.user) + ' 的' + S.label(e.respondTo.card) + '被識破，無效');
          }
          break;
        case 'lijian': {
          var E = e.respondTo;
          if (E && !E.negated && t && t.alive && this.lijianTargets(E, u).indexOf(t.seat) >= 0) {
            var from = E.target; E.target = t.seat; E.lijianBy = e.user;
            await this.emit('retarget', { entry: E, from: from, to: t.seat, by: e });
            await this.log(S.label(E.card) + '的目標從 ' + this.N(from) + ' 改成 ' + t.name);
          }
          break;
        }
        case 'jiehuo':
          if (trig && trig.kind === 'accept' && !trig.redirect && u.alive) {
            trig.redirect = { type: 'jiehuo', to: u.seat };
            await this.emit('intercept', { by: u.seat, from: trig.actor });
            await this.log(u.name + ' 截獲了情報');
          }
          break;
        case 'diaohu':
          if (trig && trig.kind === 'accept' && !trig.redirect) {
            trig.redirect = { type: 'diaohu', by: u.seat };
            await this.emit('divert', { by: u.seat, seat: trig.actor });
            await this.log(this.N(trig.actor) + ' 的接收被取消（調虎離山），情報' + (this.transit.mode === 'zhi' ? '回到傳出者' : '往下傳'));
          }
          break;
        case 'mimi': await this.fxMimi(e, u, trig); break;
        case 'diaobao': await this.fxDiaobao(e, u, trig); break;
      }
    }

    async burn(e) {
      var o = this.players[e.intel.seat], c = null;
      for (var i = 0; i < o.intel.length; i++) if (o.intel[i].id === e.intel.cardId) c = o.intel[i];
      if (!c) {   // 官方規則 P6【燒毀】②：結算前若情報因合謀等效果易主，仍追蹤該張牌本身
        for (var j = 0; j < this.players.length; j++) {
          var q = this.players[j];
          if (!q.alive) continue;
          for (var k = 0; k < q.intel.length; k++) if (q.intel[k].id === e.intel.cardId) { o = q; c = q.intel[k]; break; }
          if (c) break;
        }
      }
      if (!o.alive || !c || c.color !== 'black' || c.lock) return;
      await this.burnIntel(o, c, e.user);
    }
    // 燒毀 o 的情報 c（加密的不能燒）。燒毀不算棄牌
    async burnIntel(o, c, by, why) {
      var i = o.intel.indexOf(c);
      if (i < 0 || c.lock) return false;
      o.intel.splice(i, 1); this.discard.push(c);
      if (by != null) this.players[by].stats.burned++;
      await this.emit('burn', { seat: o.seat, card: c, by: by, why: why || '' });
      await this.log(this.N(by) + ' 燒毀了 ' + (by === o.seat ? '自己' : o.name) + ' 的' + (c.color === 'black' ? '假情報' : '情報') + S.label(c) + (why ? '（' + why + '）' : ''));
      await this.hook('burn', { owner: o, card: c, by: by });   // 搜取
      return true;
    }
    async peek(u) {
      var t = this.transit;
      if (!t || !t.card || t.faceUp) return;
      t.seen.add(u.seat);
      await this.emit('peek', { seat: u.seat, card: t.card });
      await this.log(u.name + ' 破譯：這份情報是 ' + S.cardText(t.card), { only: [u.seat], pub: u.name + ' 檢視了傳遞中的情報' });
    }
    // 確定知道某人的身分
    async learn(u, t, identity) {
      this.know[u.seat].ident[t.seat] = identity;
      await this.emit('learn', { seat: u.seat, about: t.seat, identity: identity });
    }

    async fxShitan(e, u, t) {
      if (!t || !t.alive) return;
      await this.emit('shitanOpen', { entry: e });   // 識破時機過了、開始結算：被試探的人這時才看到牌面（只多事件）
      var v = e.card.v, res, both = [u.seat, t.seat], reveal = false;
      if (v.type === 'say') {
        var ch = 'say';
        if (t.hand.length) ch = await this.ask(t, { type: 'choose', id: 'shitan', card: e.card, from: u.seat, options: ['say', 'taken'] });
        if (ch === 'taken' && t.hand.length) {
          var c = t.hand[Math.floor(this.rand() * t.hand.length)];
          this.take(t, c); u.hand.push(c);
          res = { type: 'taken', card: c };
          await this.emit('take', { from: t.seat, to: u.seat, cards: [c] });
          await this.log(t.name + ' 選擇被抽一張牌，' + u.name + ' 抽走 ' + S.cardText(c), { only: both, pub: t.name + ' 選擇被 ' + u.name + ' 抽一張牌' });
        } else {
          res = { type: 'say', phrase: v.say[t.identity] };
          await this.emit('say', { seat: t.seat, phrase: res.phrase });
          await this.log(t.name + ' 說：「' + res.phrase + '」');
          await this.learn(u, t, t.identity); reveal = true;
        }
      } else {
        if (t.identity === v.draw) { res = { type: 'draw' }; await this.draw(t, 1, 'shitan'); }
        else { res = { type: 'discard' }; if (t.hand.length) await this.askDiscard(t, 1, 'shitan'); else await this.log(t.name + ' 沒有手牌可棄'); }
        // 這個身分組合下能不能確定對方身分
        var cands = this.camps.filter(function (k) { return res.type === 'draw' ? k === v.draw : k !== v.draw; });
        if (cands.length === 1) { await this.learn(u, t, cands[0]); reveal = true; }
      }
      res.identity = reveal ? t.identity : null;
      // 從這個動作看，對方可能是哪些身分（只有試探的人看得到牌面，所以只有他能用）
      res.cands = res.type === 'say' ? [t.identity] : res.type === 'taken' ? this.camps.slice() : this.camps.filter(function (k) { return res.type === 'draw' ? k === v.draw : k !== v.draw; });
      await this.emit('shitanResult', { entry: e, result: res });
      // 4 人局只剩兩人：用試探確認互為同陣營就一起獲勝
      if (this.players.length === 4 && reveal && u.alive && t.alive && this.alive().length === 2 && u.identity === t.identity && u.identity !== 'te') {
        this.win(u.identity, u.seat, 'pair');
      }
    }
    async fxGongkai(e, u, t) {
      if (!t || !t.alive || !t.hand.length) return;
      var c = t.hand[Math.floor(this.rand() * t.hand.length)];
      this.take(t, c); t.hand.push(e.card); e.kept = true;
      var both = [u.seat, t.seat];
      if (c.name === 'gongkai') {
        this.discard.push(c);
        await this.emit('swapHand', { from: u.seat, to: t.seat, given: e.card, got: c, dropped: true });
        await this.log(u.name + ' 用' + S.label(e.card) + '換到 ' + t.name + ' 的' + S.label(c) + '，換到的也是公開文本，捨棄');
        await this.hook('discard', { p: u, cards: [c], why: 'gongkai' });
      } else {
        u.hand.push(c);
        await this.emit('swapHand', { from: u.seat, to: t.seat, given: e.card, got: c, dropped: false });
        await this.log(u.name + ' 用' + S.label(e.card) + '換走 ' + t.name + ' 的 ' + S.cardText(c), { only: both, pub: u.name + ' 用' + S.label(e.card) + '換走 ' + t.name + ' 的一張手牌' });
      }
    }
    async fxWeixian(e, u, t) {
      if (!t || !t.alive || !t.hand.length) return;
      await this.emit('view', { seat: u.seat, of: t.seat, cards: t.hand.slice(), why: 'weixian' });
      var id = await this.ask(u, { type: 'pick', id: 'weixian', from: t.seat, cards: t.hand.slice() });
      var c = this.findHand(t, id);
      if (!c) { this.bad(u.name + ' 選的牌不在對方手上'); c = t.hand[0]; }
      await this.log(u.name + ' 檢視了 ' + t.name + ' 的手牌');
      await this.discardCards(t, [c], 'weixian');
    }
    async fxMimi(e, u, trig) {
      if (!trig || trig.kind !== 'announce') return;
      var s = this.players[trig.actor];
      if (!s.hand.length) return;
      var color = e.card.v[e.arg], both = [u.seat, s.seat];
      if (trig.constraint) {   // 前面的暗號已經生效：這張沒有效果（仍然移出遊戲）
        e.void = true;
        await this.log(u.name + ' 的【秘密下達】沒有效果：前面的暗號已經生效');
        await this.emit('mimiResult', { entry: e, color: color, has: false, void: true, sender: s.seat, cards: null });
        return;
      }
      // 紀錄寫「有效─X色」或「無效─觀看手牌」（使用者 2026-11-29：紀錄是給玩家復盤用的；暗號的顏色仍只寫給下暗號與被下暗號的兩人）
      var has = s.hand.some(function (c) { return S.colorMatch(c, color); });
      var ct = { red: '紅色情報', blue: '藍色情報', black: '假情報' }[color], cw = { red: '紅色', blue: '藍色', black: '黑色（假情報）' }[color], code = '「' + S.CODES[e.arg] + '」';
      if (trig.forceCard) {
        // 技能優先於卡面（使用者 2026-11-29：「技能＞卡面」「看他是否用技能，用了：技能優先，沒用就卡片」）：
        // 已經有【緊急下達】指定要傳的牌——秘密下達照常判斷有效／無效（無效時照樣檢視手牌），但不限制顏色；電腦不拿這次暗號推理（skillFirst）
        if (has) await this.log(u.name + ' 的秘密下達' + code + '有效─' + cw + '；但【緊急下達】是技能，優先：' + s.name + ' 照指定的牌傳', { only: both, pub: u.name + ' 的秘密下達有效；但【緊急下達】是技能，優先：' + s.name + ' 照指定的牌傳' });
        else await this.log(u.name + ' 的秘密下達' + code + '無效─觀看手牌：' + s.name + ' 沒有' + ct + '，' + u.name + ' 檢視了他的手牌', { only: both, pub: u.name + ' 的秘密下達無效─觀看手牌：' + u.name + ' 檢視了 ' + s.name + ' 的手牌' });
        await this.emit('mimiResult', { entry: e, color: color, has: has, sender: s.seat, cards: has ? null : s.hand.slice(), skillFirst: true });
        return;
      }
      if (has) {
        trig.constraint = { color: color, by: u.seat };
        await this.log(u.name + ' 的秘密下達' + code + '有效─' + cw + '：' + s.name + ' 必須傳出' + ct, { only: both, pub: u.name + ' 的秘密下達有效：' + s.name + ' 必須依暗號傳出對應的情報' });
      } else {
        await this.log(u.name + ' 的秘密下達' + code + '無效─觀看手牌：' + s.name + ' 沒有' + ct + '，' + u.name + ' 檢視了他的手牌', { only: both, pub: u.name + ' 的秘密下達無效─觀看手牌：' + u.name + ' 檢視了 ' + s.name + ' 的手牌' });
      }
      await this.emit('mimiResult', { entry: e, color: color, has: has, sender: s.seat, cards: has ? null : s.hand.slice() });
    }
    async fxDiaobao(e, u, trig) {
      var t = this.transit;
      if (!trig || trig.kind !== 'return' || trig.swapped || !t || t.mode === 'wen') return;
      trig.swapped = true;
      var old = t.card; this.discard.push(old);
      t.card = e.card; e.kept = true;
      t.mode = 'wen'; t.faceUp = true; t.replaced = true; t.killer = u.seat; t.baseKiller = u.seat; t.swapBy = u.seat; t.transferBy = null; t.known = {}; t.suyiSeen = new Set();
      await this.emit('swap', { by: u.seat, old: old, card: e.card, sender: t.sender });
      await this.log(u.name + ' 用' + S.cardText(e.card) + '調包；原本的情報 ' + S.cardText(old) + ' 進棄牌堆，改由 ' + this.N(t.sender) + ' 以文本重新傳遞');
    }

    // ---------- 傳情報 ----------
    // 可以當情報傳出的牌與傳法；constraint＝秘密下達要求的顏色（有相應的牌才受限）
    intelOptions(p, constraint) {
      var cards = p.hand;
      if (constraint) { var m = cards.filter(function (c) { return S.colorMatch(c, constraint.color); }); if (m.length) cards = m; }
      var others = this.players.filter(function (q) { return q.alive && q !== p; }).map(function (q) { return q.seat; });
      var any = !!(this.turn && this.turn.anyMode && this.turn.seat === p.seat);   // 單槍匹馬：這回合傳遞方式任選
      return cards.map(function (c) {
        return { cardId: c.id, modes: c.send === 'any' || any ? ['mi', 'wen', 'zhi'] : [c.send], dirs: c.turn ? [1, -1] : [1], targets: others };
      });
    }
    checkIntel(opts, r) {
      if (!r) return null;
      for (var i = 0; i < opts.length; i++) {
        var o = opts[i];
        if (o.cardId !== r.cardId) continue;
        if (o.modes.indexOf(r.mode) < 0) return null;
        if (r.mode === 'zhi') return o.targets.indexOf(r.target) >= 0 ? o : null;
        return o.dirs.indexOf(r.dir || 1) >= 0 ? o : null;
      }
      return null;
    }
    autoIntel(p, opts) {
      var o = opts[Math.floor(this.rand() * opts.length)];
      return { cardId: o.cardId, mode: o.modes[0], dir: 1, target: o.targets[0] };
    }
    async sendIntel(p, pre) {
      this.turn.sent = true; this.turn.phase = 'send';
      await this.emit('announce', { seat: p.seat });
      await this.log(p.name + ' 宣言傳出情報');
      var trig = { kind: 'announce', actor: p.seat, constraint: null };
      await this.respond(trig);
      if (!p.alive) return;
      var fromDeck = false;
      if (!p.hand.length) {   // 沒有手牌：抽牌庫頂一張當情報
        var top = this.drawTop();
        if (this.reshuffled) { this.reshuffled = false; await this.emit('reshuffle', {}); await this.emit('log', { text: '牌庫抽完，棄牌堆洗勻成為新牌庫', cls: 'sys' }); }
        if (!top) { await this.log(p.name + ' 沒有牌可以傳出'); return; }
        p.hand.push(top); fromDeck = true;
        await this.emit('draw', { seat: p.seat, n: 1, cards: [top], why: 'intel' });
        await this.log(p.name + ' 沒有手牌，抽牌庫頂一張當情報');
      }
      var cons = trig.constraint && !trig.constraint.overridden ? trig.constraint : null;   // 被【緊急下達】（技能）蓋過的暗號不再限制
      var opts = this.intelOptions(p, cons);
      if (trig.forceCard) {   // 緊急下達：必須傳出指定的那張
        var fc = opts.filter(function (o) { return o.cardId === trig.forceCard.cardId; });
        if (fc.length) opts = fc;
      }
      var r = null;
      // 被秘密下達（或緊急下達）之後情況變了（下暗號的人知道顏色）：電腦出牌階段先想好的傳法不沿用，重新決定（2026-11-26）
      if (pre && !fromDeck && !cons && !trig.forceCard && this.checkIntel(opts, pre)) r = pre;
      if (!r) {
        r = await this.ask(p, { type: 'intel', options: opts, constraint: cons, forceCard: trig.forceCard || null });
        if (!this.checkIntel(opts, r)) { this.bad(p.name + ' 選的情報不合法 ' + JSON.stringify(r)); r = this.autoIntel(p, opts); }
      }
      var card = this.take(p, this.findHand(p, r.cardId));
      p.stats.sent++;
      var t = this.transit = {
        id: ++this.uid, card: card, sender: p.seat, mode: r.mode, dir: r.mode === 'zhi' ? 1 : (r.dir || 1), target: r.mode === 'zhi' ? r.target : null,
        faceUp: r.mode === 'wen', holder: null, replaced: false, killer: p.seat, baseKiller: p.seat, seen: new Set([p.seat]), suyiSeen: new Set(), known: {}, dir0: r.mode === 'zhi' ? 1 : (r.dir || 1),
        constrained: !!cons, transferBy: null, swapBy: null, interceptBy: null
      };
      if (cons) t.known[cons.by] = cons.color;   // 下暗號的人知道顏色
      if (trig.forceCard && card.id === trig.forceCard.cardId) t.seen.add(trig.forceCard.by);   // 緊急下達：情報處長已檢視並指定該牌
      await this.emit('send', { seat: p.seat, mode: t.mode, dir: t.dir, target: t.target, card: card });
      var how = S.MODE_TEXT[t.mode] + (t.mode === 'zhi' ? '給 ' + this.N(t.target) : (t.dir === 1 ? '（往右手邊）' : '（往左手邊）'));
      await this.log(p.name + ' 以' + how + '傳出 ' + S.cardText(card), t.faceUp ? null : { only: [p.seat], pub: p.name + ' 以' + how + '傳出一份情報' });
      await this.hook('sent', { p: p, t: t });   // 以愛宣名
      await this.runTransit();
      this.transit = null;
      await this.emit('transitEnd', {});
    }
    async runTransit() {
      var t = this.transit, sender = this.players[t.sender];
      var cur = t.mode === 'zhi' ? t.target : this.next(t.sender, t.dir);
      var forced = false, direct = false, returned = false, guard = 0;
      while (true) {
        if (++guard > 80 || (!sender.alive && guard > 3 * this.players.length)) {   // 防呆：傳出者已死亡又沒人接收
          this.discard.push(t.card); await this.log('沒有人接收，情報進棄牌堆'); return;
        }
        if (!this.players[cur].alive) {
          if (t.mode === 'zhi' && cur === t.sender) {
            this.discard.push(t.card); await this.log('直達傳出者已死亡，情報進棄牌堆'); return;
          }
          if (t.mode === 'zhi') { cur = t.sender; returned = true; continue; }
          cur = this.next(cur, t.dir);
          returned = (cur === t.sender);
          continue;
        }
        if (cur === t.sender && returned) {
          this.turn.phase = 'arrive';
          await this.emit('return', { seat: t.sender });
          await this.log('情報傳回傳出者 ' + sender.name);
          var trig = { kind: 'return', actor: t.sender };
          await this.respond(trig);
          if (!sender.alive) {
            this.discard.push(t.card); await this.log('傳出者已死亡，情報進棄牌堆'); return;
          }
          if (trig.swapped) {   // 調包：由傳出者以文本重新傳遞
            t.dir = 1;
            if (t.card.turn) {
              var d = await this.ask(sender, { type: 'choose', id: 'dir', card: t.card, options: [1, -1] });
              t.dir = d === -1 ? -1 : 1;
            }
            await this.emit('resend', { seat: t.sender, dir: t.dir });
            await this.log(sender.name + ' 以文本' + (t.dir === 1 ? '（往右手邊）' : '（往左手邊）') + '重新傳遞 ' + S.cardText(t.card));
            cur = this.next(t.sender, t.dir); forced = false; direct = false; returned = false;
            continue;
          }
          forced = true;   // 傳出者必須接收
        }
        var out = await this.arrive(cur, forced || this.turn.locked.has(cur), direct, returned);
        forced = false; direct = false;
        if (out.type === 'received' || out.type === 'discarded') return;
        if (out.type === 'transfer') {
          cur = out.to; forced = true; direct = !!out.direct; returned = false;
          t.transferBy = out.by; t.killer = out.by;
        } else if (out.type === 'intercept') {
          cur = out.to; returned = false;
          t.interceptBy = out.to; t.transferBy = null; t.killer = t.baseKiller != null ? t.baseKiller : t.sender;
        } else {   // 拒收／調虎離山／接收者死亡續傳
          t.transferBy = null; t.killer = t.baseKiller != null ? t.baseKiller : t.sender;
          cur = t.mode === 'zhi' ? t.sender : this.next(cur, t.dir);
          returned = (cur === t.sender);
        }
      }
    }
    // 情報到某人面前：接收、拒收，或使用轉移／破譯／燒毀
    // direct＝直接進入情報接收（亮劍：被指定的人不能拒收，也不經過到達的響應）
    async arrive(seat, forced, direct, returned) {
      var t = this.transit, p = this.players[seat], sender = this.players[t.sender];
      t.holder = seat; t.forced = forced;
      this.turn.phase = 'arrive';
      await this.emit('arrive', { seat: seat, forced: forced });
      // 情報每傳到一位玩家面前（他決定接收或拒收之前）都是一個響應點：其他人可以破譯（使用者 2026-11-23）。
      // 傳回傳出者時已經有 return 響應點，不重複
      if (!returned && !direct) await this.respond({ kind: 'arrive', actor: seat });
      var guard = 0;
      while (true) {
        if (!p.alive) {
          if (returned || (t.mode === 'zhi' && !sender.alive)) {
            this.discard.push(t.card);
            await this.log(p.name + ' 已死亡，情報進棄牌堆');
            return { type: 'discarded' };
          }
          return { type: 'pass' };
        }
        var effForced = forced || this.turn.locked.has(seat);
        t.forced = effForced;
        var uses = [];
        var others = this.players.filter(function (q) { return q.alive && q !== p; }).map(function (q) { return q.seat; });
        var burnAll = this.burnable();
        this.usable(p).forEach(function (c) {
          var src = p.hand.indexOf(c) < 0 ? 'intel' : undefined;
          if (c.name === 'zhuanyi' && others.length) uses.push({ cardId: c.id, name: c.name, need: 'player', targets: others, src: src });
          if (c.name === 'poyi' && !t.faceUp && !t.seen.has(seat)) uses.push({ cardId: c.id, name: c.name, need: 'none', src: src });
          if (c.name === 'shaohui' && burnAll.length) uses.push({ cardId: c.id, name: c.name, need: 'intel', intels: burnAll, src: src });
        });
        if (this.useRoles) S.R.arriveExtra(this, p, uses);
        var canReject = !effForced && !returned;
        var r = direct ? { type: 'accept' } : await this.ask(p, { type: 'arrive', forced: effForced, canReject: canReject, uses: uses, returned: !!returned });
        if (!p.alive) continue;
        if (r && r.type === 'skill' && ++guard < 12) {
          var so2 = uses.some(function (x) { return x.skill === r.sk; }) ? await S.R.arriveSkill(this, p, r) : null;
          if (so2 && so2.type !== 'stay') return so2;
          continue;
        }
        if (r && r.type === 'use' && ++guard < 12) {
          var u = null;
          for (var i = 0; i < uses.length; i++) if (uses[i].cardId === r.cardId) u = uses[i];
          if (!u || !this.checkPick(u, r)) { this.bad(p.name + ' 不能這樣用牌 ' + JSON.stringify(r)); continue; }
          var uInfo = Object.assign({}, r, { src: u.src || r.src || null, asName: u.asName || r.asName || null });
          var e = await this.useCard(p, this.findUsable(p, r.cardId), uInfo);
          if (e.name === 'zhuanyi' && !e.negated && e.ok) {
            await this.emit('transfer', { by: seat, to: e.target });
            await this.log(p.name + ' 把情報轉移給 ' + this.N(e.target) + '，他必須接收');
            return { type: 'transfer', to: e.target, by: seat };
          }
          continue;
        }
        if (r && r.type === 'reject' && canReject) {
          await this.emit('reject', { seat: seat });
          await this.log(p.name + ' 拒收');
          return { type: 'reject' };
        }
        if (r && r.type === 'reject') this.bad(p.name + ' 不能拒收');
        effForced = forced || this.turn.locked.has(seat);
        t.forced = effForced;
        this.turn.phase = 'accept';
        await this.emit('accept', { seat: seat, forced: effForced });
        await this.log(p.name + (effForced ? ' 必須接收情報' : ' 選擇接收情報'));
        var trig = { kind: 'accept', actor: seat, redirect: null, forced: effForced, direct: !!direct };
        await this.respond(trig);
        if (trig.redirect && trig.redirect.type === 'jieshang') {   // 截上截：由他成功接收
          var jp = this.players[trig.redirect.to];
          if (jp.alive) { await this.receive(jp, true); return { type: 'received' }; }
          trig.redirect = null;
        }
        if (trig.redirect) return trig.redirect.type === 'jiehuo' ? { type: 'intercept', to: trig.redirect.to } : { type: 'pass' };
        if (!p.alive) {
          if (returned || (t.mode === 'zhi' && !sender.alive)) {
            this.discard.push(t.card);
            await this.log(p.name + ' 已死亡，情報進棄牌堆');
            return { type: 'discarded' };
          }
          return { type: 'pass' };
        }
        await this.receive(p, effForced);
        return { type: 'received' };
      }
    }
    // 成功接收
    async receive(p, forced) {
      var t = this.transit, card = t.card;
      var ctx = {
        mode: t.mode, dir0: t.dir0, sender: t.sender, zhiTarget: t.target, transferBy: t.transferBy, swapBy: t.swapBy, interceptBy: t.interceptBy,
        locked: this.turn.locked.has(p.seat), forced: !!forced, wasFaceUp: t.faceUp, returned: p.seat === t.sender, constrained: t.constrained,
        declare: t.declare || null, declarer: t.declarer == null ? null : t.declarer
      };
      var pre = { p: p, card: card, ctx: ctx, after: null };
      if (card.color === 'black') await this.hook('preReceive', pre);   // 犧牲：有人替他接收
      if (pre.p !== p) { ctx.sacrifice = p.seat; p = pre.p; ctx.returned = p.seat === t.sender; }
      ctx.afterReceive = pre.after || null;
      t.card = null;
      await this.takeIntel(p, card, t.killer, ctx);
    }
    // 技能「指定玩家成功接收」：不經過傳遞。by＝誰的技能（親手殺死算他）
    async giveIntel(p, card, by, why) {
      var ctx = { mode: 'zhi', sender: by, zhiTarget: p.seat, transferBy: null, swapBy: null, interceptBy: null, locked: false, forced: true, wasFaceUp: true,
        returned: false, constrained: false, direct: true, why: why || '' };
      var pre = { p: p, card: card, ctx: ctx, after: null };
      if (card.color === 'black') await this.hook('preReceive', pre);
      if (pre.p !== p) { ctx.sacrifice = p.seat; p = pre.p; ctx.zhiTarget = p.seat; }
      ctx.afterReceive = pre.after || null;
      await this.takeIntel(p, card, by, ctx);
    }
    async takeIntel(p, card, killer, ctx) {
      p.intel.push(card);
      await this.emit('receive', { seat: p.seat, card: card, sender: ctx.sender, killer: killer, ctx: ctx });
      await this.log(p.name + ' 成功接收 ' + S.cardText(card) + (card.lock ? '［加密］' : '') + (ctx.why ? '（' + ctx.why + '）' : ''), { cls: card.color });
      this.checkWin();
      var hc = { p: p, card: card, killer: killer, ctx: ctx };
      var defer = this._deferDeathSeat == null && this.counts(p).black >= 3;
      var prevDefer = this._deferDeathSeat;
      if (defer) this._deferDeathSeat = p.seat;
      try {
        await this.hook('placed', hc);   // 棄車保帥：就算這張會讓自己死亡也能先用（宣勝優先於死亡）
      } finally {
        this._deferDeathSeat = prevDefer;
      }
      if (!p.alive) return;
      if (this._deferDeathSeat === p.seat) return;   // 外層已達三黑：內層僅判定宣勝，死亡與原擊殺歸屬留給外層結算
      if (this.counts(p).black >= 3) {
        var cause = ctx.why || (ctx.swapBy != null ? '調包' : ctx.transferBy != null ? '轉移' : '情報');
        await this.die(p, killer, cause); await this.hook('received', hc); return;
      }
      if (ctx.afterReceive) await ctx.afterReceive();   // 犧牲：成功接收後先抽兩張牌，再進入 received hooks 與響應
      await this.hook('received', hc);   // 聯動、危機關係、僱傭關係、運籌帷幄、黃雀在後、笑裡藏刀、以愛宣名
      if (card.name === 'gongkai' && p.alive) await this.gongkaiReceive(p, card);
      // 有人成功接收情報：開一個響應點。燒毀只在收到黑情報時才問玩家（使用者 2026-11-23）；狙擊等技能也在這裡
      if (p.alive) await this.respond({ kind: 'received', actor: p.seat, card: card });
    }
    // 翻開身分（成仁取義、真相）
    async revealIdentity(p, why) {
      if (p.revealed) return;
      p.revealed = true;
      await this.emit('identity', { seat: p.seat, identity: p.identity, why: why || '' });
      await this.log(p.name + ' 翻開身分：' + S.CAMP[p.identity] + (why ? '（' + why + '）' : ''), { cls: 'sys' });
    }
    // 公開文本被成功接收：接收者依身分執行（公開）
    async gongkaiReceive(p, card) {
      var v = card.v, act;
      if (p.identity === v.forced) act = v.act;
      else {
        var opts = v.alt.slice();   // 官方規則 P3 ⑦：0 手牌時仍可選棄 1 張（略過）以隱藏身分
        act = opts.length > 1 ? await this.ask(p, { type: 'choose', id: 'gongkai', card: card, options: opts }) : opts[0];
        if (opts.indexOf(act) < 0) act = opts[0];
      }
      await this.log(p.name + ' 依身分執行公開文本：' + S.ACT_TEXT[act]);
      await this.emit('gongkaiResult', { seat: p.seat, card: card, act: act });
      if (act === 'draw1') await this.draw(p, 1, 'gongkai');
      else if (act === 'draw2') await this.draw(p, 2, 'gongkai');
      else if (p.hand.length) await this.askDiscard(p, 1, 'gongkai');
    }

    // ---------- 死亡與勝利 ----------
    // cause＝死因（情報／轉移／調包／技能名）。死亡紀錄給 M3 特工的機密任務判定用
    async die(p, killerSeat, cause) {
      var nbL = this.next(p.seat, -1), nbR = this.next(p.seat, 1);   // 死亡當下的左右鄰座（刀鋒的任務）
      var self = this, c = this.counts(p), keepId = this.useRoles && S.R.keepsIdentity(this, p) && !p.revealed;   // 城府：死亡也可以不翻開身分
      p.alive = false; p.revealed = !keepId; p.hidden = false; if (p.role) p.rolePublic = true;
      var killer = killerSeat != null && killerSeat !== p.seat ? this.players[killerSeat] : null;
      if (killer) killer.stats.kills++;
      var rec = { seat: p.seat, killer: killer ? killer.seat : null, order: this.deaths.length + 1, trueIntel: c.true, intel: p.intel.length, hand: p.hand.length,
        cause: cause || '', identity: p.identity, nb: [nbL, nbR], deckFresh: !this.deckOut, turn: this.turnNo };
      this.deaths.push(rec);
      this.tr({ t: 'death', seat: p.seat, killer: rec.killer, cause: rec.cause });
      if (this.useRoles) await S.R.onDying(this, p);   // 死亡時觸發的技能先結算（核能芯片）
      var lost = p.hand.concat(p.intel);
      lost.forEach(function (x) { self.discard.push(x); });
      p.hand = []; p.intel = [];
      await this.emit('death', { seat: p.seat, killer: killer ? killer.seat : null, identity: keepId ? null : p.identity, role: p.role });
      await this.log(p.name + (c.black >= 3 ? ' 存有三張假情報，死亡' : ' 死亡') + '。身分：' + (keepId ? '不公開（城府）' : S.CAMP[p.identity]) + (p.role ? '，角色：' + S.RoleById[p.role].name : '') + (killer ? '（被 ' + killer.name + ' 親手殺死）' : ''), { cls: 'death' });
      if (this.useRoles) await S.R.revealCovered(this, p);   // 致命香水死亡：公開蓋著的角色
      this.checkWin({ type: 'death', d: rec });   // 機密任務（死亡相關）：宣勝優先於死亡與「只剩一人」
      if (lost.length) await this.hook('discard', { p: p, cards: lost, why: 'death' });
      var al = this.alive();
      if (al.length === 1) throw new GameOver({ winners: [al[0].seat], camp: null, by: al[0].seat, reason: 'last', text: al[0].name + ' 存活到最後，單獨獲勝' });
      if (al.length === 0) throw new GameOver({ winners: [], camp: null, reason: 'none', text: '所有人都死亡，平手' });
    }
    win(camp, by, reason) {
      var ws = this.players.filter(function (p) { return p.identity === camp; }).map(function (p) { return p.seat; });
      var why = reason === 'pair' ? '剩下的兩人用試探確認互為同陣營' : this.N(by) + ' 集滿三張' + (camp === 'jun' ? '軍情（藍色）' : '潛伏（紅色）') + '情報';
      throw new GameOver({ winners: ws, camp: camp, by: by, reason: reason || 'intel', text: why + '，' + S.CAMP[camp] + '陣營獲勝' });
    }
    // 宣勝。ev.type：'state'＝情報變動後（預設）；'death'＝有人死亡（ev.d＝死亡紀錄）
    // 順序：特工的機密任務 → 陣營（同陣營的人存有三張自己陣營顏色的情報；先看譯電員／七百這類「他人宣勝時」的任務）→ 致命香水的絕密任務
    // 致命香水不是特工時，絕密任務和陣營勝利同時達成，陣營勝利優先（使用者 2026-11-23）
    checkWin(ev) {
      ev = ev || { type: 'state' };
      if (this.useRoles) {
        var mw = S.R.missionWinners(this, ev, 'agents');
        if (mw) this.missionWin(S.R.joinOtherWin(this, mw));   // 其他特工的「他人宣勝時」任務一起宣勝
      } else {
        var six = [];
        for (var a = 0; a < this.players.length; a++) {
          var ap = this.players[a];
          if (ap.alive && ap.identity === 'te' && this.counts(ap).true >= 6) six.push({ seat: ap.seat, why: 'six' });
        }
        if (six.length) this.missionWin({ agents: true, list: six });
      }
      var n = this.players.length, start = this.turn ? this.turn.seat : (this.turnSeat || 0);
      for (var i = 0; i < n; i++) {
        var p = this.players[(start + i) % n];
        if (!p.alive) continue;
        var col = S.CAMP_COLOR[p.identity];
        if (col && this.ownCount(p, col) >= 3) {
          if (this.useRoles) { var ow = S.R.missionWinners(this, { type: 'otherWin', by: p.seat, camp: p.identity }, 'agents'); if (ow) this.missionWin(ow, p); }   // 特工宣勝會讓非特工的宣勝失敗
          if (this.useRoles) { var cv = S.R.coverIntercept(this, p); if (cv) this.missionWin(cv, p); }   // 敵方陣營的致命香水（蓋七百／譯電員）攔下宣勝
          this.win(p.identity, p.seat, 'intel');
        }
      }
      if (this.useRoles) {
        var cw = S.R.missionWinners(this, ev, 'covered');
        if (cw) {
          var ow2 = S.R.missionWinners(this, { type: 'otherWin', by: cw.list[0].seat, camp: null }, 'agents');
          if (ow2) this.missionWin(ow2, this.players[cw.list[0].seat]);   // 特工優先於非特工致命香水絕密任務
          this.missionWin(cw);
        }
      }
    }
    // 機密任務／絕密任務完成：mw.list＝[{seat, why}]
    missionWin(mw, blocked) {
      var self = this, ws = mw.list.map(function (x) { return x.seat; });
      var text = mw.list.map(function (x) { return self.N(x.seat) + (x.why === 'six' ? ' 存有六張真情報' : x.why === 'covered' ? ' 完成絕密任務' : ' 完成機密任務'); }).join('、') +
        (blocked ? '（' + blocked.name + ' 的宣勝因此失敗）' : '') + '，' + (mw.agents ? (ws.length > 1 ? '特工共同獲勝' : '特工獲勝') : '單獨獲勝');
      throw new GameOver({ winners: ws, camp: mw.agents ? 'te' : null, by: ws[0], reason: 'mission', text: text, missions: mw.list });
    }
  }
  S.Game = Game;
})(FS);
