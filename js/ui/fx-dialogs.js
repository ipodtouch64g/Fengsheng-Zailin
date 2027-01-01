// 風聲再臨 單機同人版：特效動畫（GPU translate3d）、語音佇列、播報、訊息框與互動選擇對話框。
var FS = globalThis.FS || (globalThis.FS = {});
(function (S) {
  'use strict';
  var UI = S.UI, V = window.FSView, U = UI._;
  var $ = U.$, el = U.el, esc = U.esc, sleep = U.sleep, pad = U.pad, N = U.N, center = U.center, NS = U.NS;

  // ---------- 出牌與技能的動作（2026-11-25：慢慢打出來、慢慢結算） ----------
  // 使用實體 translate3d + transition（避免 CSS 變數在 iPad Safari WebKit 退回軟體渲染掉幀）
  function seatCenter(seat) {   // 玩家在畫面上的位置：自己＝手牌區中央，別人＝頭像
    if (seat === UI.me) { var h = $('hand'); return h && h.children.length ? center(h) : center(UI.frames[UI.me]); }
    var f = UI.frames[seat]; return f ? center((f._e && f._e.av) || f.querySelector('.av') || f) : null;
  }
  // 出牌：牌從使用者那裡（自己＝手上那張牌的位置）慢慢飛到桌心的位置，落下後才顯示桌上的牌
  UI.flyCardIn = async function (box, seat, card, secret) {
    var dst = box && box.querySelector('.card'); if (!dst) return;
    box.style.visibility = 'hidden'; box.style.animation = 'none';
    var to = center(dst), hc = seat === UI.me ? document.querySelector('#hand .card[data-cid="' + card.id + '"]') : null;
    var from = hc ? center(hc) : seatCenter(seat), k = hc ? Math.max(0.5, Math.min(1.4, from.w / Math.max(1, to.w))) : 0.42;
    if (!from) { box.style.visibility = ''; return; }
    if (hc) { hc.style.visibility = 'hidden'; $('hand')._handKey = ''; }
    var fly = UI.cardEl(card, 'mid', secret); fly.classList.add('flycard');
    var ms = Math.round(750 * UI.pace());
    fly.style.transform = 'translate3d(' + from.x + 'px,' + from.y + 'px,0) translate(-50%,-50%) scale(' + k + ')';
    fly.style.transition = 'transform ' + ms + 'ms cubic-bezier(.25,.7,.3,1)';
    $('fx').appendChild(fly);
    void fly.offsetWidth;
    fly.style.transform = 'translate3d(' + to.x + 'px,' + to.y + 'px,0) translate(-50%,-50%) scale(1)';
    await sleep(ms + 30);
    if (fly.parentNode) fly.parentNode.removeChild(fly);
    box.style.visibility = '';
  };
  // ---------- 語音：每件事只喊一次（使用者 2026-11-27：「語音都是喊一次，不要重複好幾次」）；喊話框照舊 ----------
  // 誰喊就用誰的性別：看得到的角色照角色插圖；沒有角色牌、或角色蓋著你看不到時，照那個座位的探員照片（不會因為聲音洩漏蓋著的角色）
  function photoIdx(seat) {   // 和 table-theme.css 一樣：自己＝agent-01；其他人依 #seats 裡的順序 02、03、04、05、06、01 循環
    if (seat === UI.me) return 0;
    var box = $('seats'), k = box ? Array.prototype.indexOf.call(box.children, UI.frames[seat]) + 1 : 0;
    return k > 0 ? k % 6 : 0;
  }
  UI.genderOf = function (seat) {
    var g = UI.game, p = g && g.players[seat]; if (!p) return 'male';
    var rid = p.role && S.R ? S.R.vis(g, UI.me, p) : null;
    return (rid && S.ROLE_GENDER[rid]) || S.PHOTO_GENDER[photoIdx(seat)] || 'male';
  };
  UI.voiceVol = 0.8;
  var vEl = null, vQ = [], vBusy = false, vLast = {};
  function vElem() { if (!vEl) { vEl = new Audio(); vEl.preload = 'none'; } return vEl; }
  UI.primeVoice = function () {   // iPhone：在使用者點擊時先靜音播一下，之後同一個播放器才准自己播
    var a = vElem(); if (a._primed) return; a._primed = true;
    a.muted = true; a.src = S.asset('assets/voice/male/mode_mi.mp3');
    var p = a.play(), done = function () { a.pause(); a.muted = false; };
    if (p && p.then) p.then(done, function () { a._primed = false; a.muted = false; }); else done();
  };
  UI.voice = function (seat, keys) {
    if (document.hidden || !(UI.voiceVol > 0) || !UI.game || typeof Audio === 'undefined') return;
    var gd = UI.genderOf(seat), now = Date.now();
    keys.forEach(function (k) {
      if (!k) return;
      var id = seat + ':' + k; if (now - (vLast[id] || 0) < 1500) return;   // 同一人同一句 1.5 秒內不重喊
      vLast[id] = now; vQ.push({ src: S.asset('assets/voice/' + gd + '/' + k + '.mp3'), t: now });
    });
    vNext();
  };
  function vNext() {
    if (vBusy || document.hidden) return;
    var it; while ((it = vQ.shift()) && Date.now() - it.t > 2500) { /* 排太久的就不喊了，免得聲音跟畫面對不上 */ }
    if (!it) return;
    var a = vElem(), fin = false; vBusy = true;
    var done = function () { if (fin) return; fin = true; vBusy = false; vNext(); };
    a.onended = done; a.onerror = done; setTimeout(done, 3500);
    a.muted = false; a.volume = Math.max(0, Math.min(1, UI.voiceVol)); a.src = it.src;
    var p = a.play(); if (p && p.catch) p.catch(done);
  }
  // 出牌喊牌名（秘密下達接著喊暗號）；用卡牌發動的技能（拷問、緊急下達）不喊牌名
  function cardVoice(e) {
    if (e.alt === 'kaowen' || e.alt === 'jinji' || !S.NAMES[e.name]) return;
    UI.voice(e.user, [e.name]);   // 秘密下達的暗號另外喊（牌名喊完、停一拍才喊，見 ev.use）
  }
  // 等目前的語音喊完（最多等 maxMs）。語音關掉時馬上回來
  UI.voiceIdle = function (maxMs) {
    var end = Date.now() + (maxMs || 2000);
    return new Promise(function (resolve) {
      (function tick() { if ((!vBusy && !vQ.length) || Date.now() > end) resolve(); else setTimeout(tick, 60); })();
    });
  };
  UI.pauseVoice = function () {
    vQ.length = 0; vBusy = false;
    if (vEl) { try { vEl.pause(); } catch (e) {} }
  };

  // ---------- 牌庫與棄牌堆 ----------
  // 2026-11-27 使用者：「隱藏棄牌堆、牌庫」「只需要左上角的提醒即可」——牌桌上不再擺牌堆；
  // 抽牌、棄牌仍照 11-26 的要求清楚顯示：牌從左上角的「牌庫 N」飛出、飛進「棄牌 N」（手機版在下方流程列左端），並標抽幾張、棄幾張
  UI.pileHold = 0;   // 棄牌飛行途中，棄牌數先不算這幾張（落下才加上去）
  // 2026-11-27 使用者再補充：「抽牌始終都從中心抽，牌從中心點憑空淡入進入玩家，棄牌區也是如此，棄出去後可能過個一陣子再淡出」
  // ——抽牌、棄牌、燒毀、洗牌的動畫都在牌桌中央；左上角只留張數（牌飛出／落下時閃一下）
  function midPt() {
    var tb = UI.sRect($('table')), C = UI.center || { x0: 0, x1: tb.w, y0: 0, y1: tb.h };
    return { x: tb.x + (C.x0 + C.x1) / 2, y: tb.y + (C.y0 + C.y1) / 2 };
  }
  function pilePt(which) {
    var di = $('deckinfo'), s = di && di.querySelector(which === 'deck' ? '.di-deck' : '.di-disc');
    return center(s || di);
  }
  function pileBump(which) {   // 牌飛進／飛出時，計數閃一下（交替兩個同名 keyframe，零 reflow）
    var di = $('deckinfo'), s = di && di.querySelector(which === 'deck' ? '.di-deck' : '.di-disc');
    if (!s) return;
    s._bf = !s._bf;
    s.classList.toggle('bump', s._bf);
    s.classList.toggle('bump2', !s._bf);
  }
  // 一組牌從 a 飛到 b（舞台座標）。faces＝要顯示牌面的牌（沒有就是牌背）；最多畫 4 張、左右錯開。k0／k1＝起點／終點的大小（以小牌為 1）
  UI.flyGroup = async function (a, b, n, faces, o) {
    if (!a || !b || !(n > 0)) return;
    o = o || {};
    var cnt = Math.min(4, n), els = [], toTfs = [], ms = Math.round((o.ms || 650) * UI.pace()), gap = o.gap == null ? 18 : o.gap;
    var fi = o.fadeIn ? Math.round(300 * UI.pace()) : 0;
    var k0 = o.k0 || 0.8, k1 = o.k1 || 0.8, frag = document.createDocumentFragment();
    var MOVE = 'transform ' + ms + 'ms cubic-bezier(.25,.7,.3,1), opacity ' + ms + 'ms ease';
    for (var i = 0; i < cnt; i++) {
      var e = faces && faces[i] ? UI.cardEl(faces[i], 'small') : el('div', 'card small flyback'), dx = (i - (cnt - 1) / 2) * gap;
      e.classList.add('flycard');
      e.style.transform = 'translate3d(' + (a.x + dx) + 'px,' + a.y + 'px,0) translate(-50%,-50%) scale(' + k0 + ')';
      e.style.transition = fi ? 'opacity ' + fi + 'ms ease' : MOVE;
      if (fi) e.style.opacity = '0';
      frag.appendChild(e); els.push(e);
      toTfs.push('translate3d(' + (b.x + dx) + 'px,' + b.y + 'px,0) translate(-50%,-50%) scale(' + k1 + ')');
    }
    if (n > cnt) {
      var more = el('div', 'flymore', '×' + n);
      more.style.transform = 'translate3d(' + a.x + 'px,' + a.y + 'px,0) translate(-50%,-50%)';
      more.style.transition = fi ? 'opacity ' + fi + 'ms ease' : MOVE;
      if (fi) more.style.opacity = '0';
      frag.appendChild(more); els.push(more);
      toTfs.push('translate3d(' + b.x + 'px,' + b.y + 'px,0) translate(-50%,-50%)');
    }
    $('fx').appendChild(frag);
    void $('fx').offsetWidth;
    if (fi) {   // 在起點憑空淡入（使用者 2026-11-27：抽牌從中心點淡入再進入玩家）
      for (var f0 = 0; f0 < els.length; f0++) els[f0].style.opacity = '1';
      await sleep(fi + 60);
      for (var f1 = 0; f1 < els.length; f1++) els[f1].style.transition = MOVE;
      void $('fx').offsetWidth;
    }
    for (var j = 0; j < els.length; j++) {
      els[j].style.transform = toTfs[j];
      if (o.fade) els[j].style.opacity = '0';
    }
    await sleep(ms + 30);
    if (o.linger) {   // 到了之後停一會兒再淡出
      await sleep(Math.round(o.linger * UI.pace()));
      var fo = Math.round(550 * UI.pace());
      for (var l = 0; l < els.length; l++) {
        els[l].style.transition = 'opacity ' + fo + 'ms ease';
        els[l].style.opacity = '0';
      }
      await sleep(fo + 30);
    }
    els.forEach(function (e) { if (e.parentNode) e.parentNode.removeChild(e); });
  };
  // 牌桌中央的一行說明（在某個點上浮出再淡掉）
  function tagAt(pt, html, cls) {
    var t = el('div', 'pile-tag ' + (cls || ''), html); t.style.left = pt.x + 'px'; t.style.top = pt.y + 'px';
    $('fx').appendChild(t);
    setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, Math.round(1800 * UI.pace()) + 200);
  }
  // 桌心用過的牌收走：進了棄牌堆的明牌飛進棄牌堆；試探、秘密下達蓋著移出遊戲（不進棄牌堆）
  function sweepPlayed() {
    var g = UI.game, pl = $('played'); if (!g || !pl || !pl.children.length || !$('deckinfo')) return;
    var inD = {}, inR = {}, rem = 0, remAt = null, sent = 0;
    g.discard.forEach(function (c) { inD[c.id] = 1; }); (g.removed || []).forEach(function (c) { inR[c.id] = 1; });
    var ms = Math.round(600 * UI.pace()), jobs = [];
    // 先批次讀座標，再單次 DocumentFragment 寫入＋單次 commit，走 CoreAnimation 硬體滑移
    Array.prototype.forEach.call(pl.querySelectorAll('.card'), function (ce) {
      var id = +String(ce.dataset.tip || '').slice(1); if (!inD[id] && !inR[id]) return;
      jobs.push({ ce: ce, a: center(ce), isRem: !!inR[id] });
    });
    if (!jobs.length) return;
    var frag = document.createDocumentFragment(), targets = [];
    jobs.forEach(function (j) {
      var a = j.a, f = j.isRem ? el('div', 'card mid flyback') : j.ce.cloneNode(true);
      f.classList.remove('x-void'); f.classList.add('flycard');
      f.style.transform = 'translate3d(' + a.x + 'px,' + a.y + 'px,0) translate(-50%,-50%) scale(1)';
      f.style.transition = 'transform ' + ms + 'ms ease, opacity ' + ms + 'ms ease';
      frag.appendChild(f);
      targets.push({
        f: f,
        tf: j.isRem
          ? 'translate3d(' + a.x + 'px,' + (a.y - 40) + 'px,0) translate(-50%,-50%) scale(.7)'
          : 'translate3d(' + a.x + 'px,' + a.y + 'px,0) translate(-50%,-50%) scale(.85)'
      });
      if (j.isRem) { rem++; remAt = remAt || a; } else sent++;
    });
    $('fx').appendChild(frag);
    void $('fx').offsetWidth;
    for (var ti = 0; ti < targets.length; ti++) {
      targets[ti].f.style.opacity = '0';
      targets[ti].f.style.transform = targets[ti].tf;
    }
    setTimeout(function () { targets.forEach(function (t) { if (t.f.parentNode) t.f.parentNode.removeChild(t.f); }); }, ms + 60);
    if (sent) setTimeout(function () { pileBump('disc'); }, ms);
    if (rem) tagAt({ x: remAt.x, y: remAt.y + 90 }, '蓋著移出遊戲（試探／秘密下達，不進棄牌堆）', 'rm');
  }
  // 手牌在兩個人之間移動：牌背從 from 慢慢飛到 to（一次最多畫 3 張，錯開一點）
  UI.flyBacks = async function (from, to, n, face) {
    var a = seatCenter(from), b = seatCenter(to); if (!a || !b) return;
    var ms = Math.round(600 * UI.pace()), els = [], frag = document.createDocumentFragment();
    for (var i = 0; i < Math.min(3, Math.max(1, n)); i++) {
      var e = face ? UI.cardEl(face, 'small') : el('div', 'card small flyback');
      e.classList.add('flycard');
      e.style.transform = 'translate3d(' + (a.x + i * 10) + 'px,' + (a.y - i * 6) + 'px,0) translate(-50%,-50%) scale(.8)';
      e.style.transition = 'transform ' + ms + 'ms ease, opacity ' + ms + 'ms ease';
      frag.appendChild(e); els.push(e);
    }
    $('fx').appendChild(frag);
    void $('fx').offsetWidth;
    for (var j = 0; j < els.length; j++) els[j].style.transform = 'translate3d(' + (b.x + j * 10) + 'px,' + (b.y - j * 6) + 'px,0) translate(-50%,-50%) scale(.8)';
    await sleep(ms + 30);
    els.forEach(function (e) { if (e.parentNode) e.parentNode.removeChild(e); });
  };
  // 發動技能：技能名從那個人的頭像上慢慢浮出、停一下再淡掉。同一人同一技能 3 秒內只浮一次；回傳這次有沒有浮
  UI.skillPop = function (seat, sk) {
    var key = seat + ':' + sk, now = Date.now(); UI._pops = UI._pops || {};
    if (UI._pops[key] && now - UI._pops[key] < 3000) return false;
    UI._pops[key] = now;
    var c = seatCenter(seat); if (!c) return false;
    var p = el('div', 'skpop', UI.skName(sk)), ms = Math.round(1700 * UI.pace());
    p.style.transform = 'translate3d(' + c.x + 'px,' + (c.y + 18) + 'px,0) translate(-50%,-50%)';
    $('fx').appendChild(p);
    void p.offsetWidth;
    p.style.transition = 'transform ' + ms + 'ms ease-out, opacity ' + Math.round(ms * 0.3) + 'ms ease ' + Math.round(ms * 0.7) + 'ms';
    p.style.transform = 'translate3d(' + c.x + 'px,' + (c.y - 26) + 'px,0) translate(-50%,-50%)';
    p.style.opacity = '0';
    setTimeout(function () { if (p.parentNode) p.parentNode.removeChild(p); }, ms + 100);
    return true;
  };
  // ---------- 技能播報（使用者 2026-11-24：角色牌太熱鬧、眼花撩亂 → 收斂畫面） ----------
  // 電腦發動技能、翻角色、搬手牌這類「小事」，統一在牌桌中央上方用一行字說明：最多 3 行、幾秒後淡出、不擋流程。
  // 不再在玩家框上飄字、改下方提示列或跳中央提示框（改變情報去向的大事與自己要知道的牌仍照舊）。
  UI.feedEl = function () {
    var f = $('skillfeed');
    if (!f) { f = el('div'); f.id = 'skillfeed'; $('table').appendChild(f); }
    return f;
  };
  UI.who = function (seat) {   // 名字（看得到角色時附角色名）
    var g = UI.game, p = g && g.players[seat];
    if (!p) return '';
    if (seat === UI.me) return '<b class="fd-me">你</b>';
    var rv = UI.roleView(p), r = rv && rv.known && rv.id ? S.RoleById[rv.id] : null;
    return '<b>' + esc(p.name) + '</b>' + (r ? '<small>（' + esc(r.name) + '）</small>' : '');
  };
  // key：同一個人同一個技能（例如「翻開角色並發動」接著「發動」、或發動後補上結果）3 秒內只留一行，留比較詳細的那行
  UI.feed = function (seat, html, cls, key) {
    var f = UI.feedEl(), now = Date.now();
    var last = f.lastChild;
    if (last && last._html === html && now - last._t < 2000) return;   // 同一件事連續觸發只寫一次
    if (key) {
      var same = Array.prototype.filter.call(f.children, function (x) { return x._key === key && now - x._t < 3000 && !x.classList.contains('out'); })[0];
      if (same) { if (html.length > same._html.length) { same.innerHTML = html; same._html = html; } return; }
    }
    var line = el('div', 'fd-line' + (cls ? ' ' + cls : ''), html);
    line._html = html; line._t = now; line._key = key || null;
    f.appendChild(line);
    while (f.children.length > 3) f.removeChild(f.firstChild);
    var ms = Math.round(4800 * Math.min(1.8, Math.max(0.8, UI.speed || 1)) * Math.max(0.05, UI.fx));
    setTimeout(function () { line.classList.add('out'); setTimeout(function () { if (line.parentNode) line.parentNode.removeChild(line); }, 450); }, ms);
    if (seat != null && UI.frames[seat]) {   // 發動的人：框邊亮一下（不飄字）
      var fr = UI.frames[seat];
      clearTimeout(fr._skfxT);
      fr.classList.add('skfx');
      fr._skfxT = setTimeout(function () { fr.classList.remove('skfx'); }, 900);
    }
  };
  // 連續的搬手牌合成一行：「你 抽走 夜鶯、灰狼 各 1 張」；自己拿到或給出的才列出是哪幾張
  UI.feedMove = function (kind, actor, other, cards, mine) {
    var f = UI.feedEl(), now = Date.now(), key = kind + ':' + actor;
    var line = Array.prototype.filter.call(f.children, function (x) { return x._key === key && now - x._t < 3500 && !x.classList.contains('out'); })[0];
    if (!line) {
      UI.feed(actor, '…', 'hand', key);
      line = f.lastChild; line._mv = { who: [], n: 0, cards: [], mine: false };
    }
    var mv = line._mv;
    if (mv.who.indexOf(other) < 0) mv.who.push(other);
    mv.n += cards.length; if (mine) { mv.mine = true; mv.cards = mv.cards.concat(cards); }
    var names = mv.who.map(function (s) { return UI.who(s); }).join('、');
    var each = mv.who.length > 1 && mv.n === mv.who.length ? ' 各 1 張' : ' ' + mv.n + ' 張手牌';
    var html = UI.who(actor) + (kind === 'take' ? ' 抽走 ' + names + each : ' 交給 ' + names + each) +
      (mv.mine && mv.cards.length ? '<small>：' + mv.cards.map(function (c) { return S.label(c); }).join('') + '</small>' : '');
    line.innerHTML = html; line._html = html; line._t = now;
    line.classList.toggle('mine', mv.mine);
  };
  UI.skName = function (sk) { var i = S.SkillInfo[sk]; return '【' + (i ? i.name : sk) + '】'; };
  UI.float = function (seat, text, cls) {
    var c = center(UI.frames[seat].querySelector('.av')), f = el('div', 'float ' + (cls || ''), text);
    f.style.left = c.x + 'px'; f.style.top = c.y + 'px';
    $('fx').appendChild(f);
    setTimeout(function () { if (f.parentNode) f.parentNode.removeChild(f); }, 1350);
  };
  UI.bubble = function (seat, text, secs) {
    var av = UI.frames[seat].querySelector('.av'), b = el('div', 'bubble', esc(text));
    av.appendChild(b);
    setTimeout(function () { if (b.parentNode) b.parentNode.removeChild(b); }, (secs || 2.2) * 1000 * Math.max(0.05, UI.fx));
  };
  UI.tempMark = function (seat, cls, text) {
    var pm = UI.frames[seat].querySelector('.pmarks'), m = el('div', 'mark ' + cls, text);
    pm.appendChild(m);
    setTimeout(function () { if (m.parentNode) m.parentNode.removeChild(m); }, 2300);
  };

  // 線索（記在玩家框上，整局保留；temp＝只留到這回合結束）、狀態章（拒收／接收）、說的話
  UI.addClue = function (seat, text, cls, temp, ems) {
    var list = UI.clues[seat] = UI.clues[seat] || [], key = text + '|' + (ems || []).join(',');
    if (list.some(function (c) { return c.key === key; })) return;   // 同樣的線索不重複記
    list.push({ text: text, cls: cls || '', temp: !!temp, ems: ems || null, key: key });
    UI.updateFrame(UI.game.players[seat]);
  };
  // 喊出來的話（試探說的暗語、秘密下達喊的暗號）：顯示 5 秒就收掉（使用者 2026-11-23）
  UI.SAY_SECS = 5;
  UI.saySet = function (seat, text) {
    UI.sayTimers = UI.sayTimers || {};
    if (UI.says[seat] === text && UI.sayTimers[seat]) return;   // 同一句還在顯示：不重跳、不延長，5 秒到就收
    UI.says[seat] = text;
    clearTimeout(UI.sayTimers[seat]);
    UI.sayTimers[seat] = setTimeout(function () {
      if (UI.says[seat] !== text) return;
      delete UI.says[seat]; UI.sayTimers[seat] = null;
      if (UI.game && UI.game.players[seat]) UI.updateFrame(UI.game.players[seat]);
    }, Math.round(UI.SAY_SECS * 1000 * Math.max(0.05, UI.fx)));
    UI.updateFrame(UI.game.players[seat]);
  };
  UI.setTag = function (seat, text, cls) { UI.tags[seat] = { text: text, cls: cls }; UI.updateFrame(UI.game.players[seat]); };
  UI.clearTemp = function () {
    Object.keys(UI.clues).forEach(function (k) { UI.clues[k] = UI.clues[k].filter(function (c) { return !c.temp; }); });
    UI.tags = {}; UI.says = {};
  };


  // ---------- 訊息框 ----------
  var toastTimer = 0;
  // 改變局面的效果：牌桌中央說明一行。停留時間跟著主選單的「電腦反應」速度（0.8～1.8 倍）
  UI.keyFx = function (html, secs) { return UI.toast(html, (secs || 1.6) * Math.min(1.8, Math.max(0.8, UI.speed || 1))); };
  // 技能每局第一次發動時，在牌桌中央說明效果（之後同一局只顯示簡短提示）。
  // 說明框停住整局，玩家按「知道了」（或 Enter）才消失、遊戲才繼續（使用者 2026-11-24）
  UI.skillSeen = {};
  UI.skillIntro = function (seat, sk) {
    var info = S.SkillInfo[sk];
    if (!info || UI.skillSeen[sk] || !UI.game) return null;
    UI.skillSeen[sk] = true;
    var role = S.RoleById[info.role], tag = info.tag === 'hide' ? '【隱藏】' : info.tag === 'expose' ? '【暴露】' : '';
    return UI.toastWait('<span class="tl">技能【' + info.name + '】' + tag + '</span>　' + esc(N(seat)) + ' 發動' + (role ? '（' + role.name + '）' : '') +
      '<div class="skilltext">' + esc(info.text) + '</div><span class="sub">這局第一次發動，說明一下效果；看完按「知道了」繼續</span>');
  };
  // 牌桌中央的說明框，等玩家按「知道了」才關
  UI.toastWait = function (html, label) {
    return new Promise(function (resolve) {
      var t = $('toast'); clearTimeout(toastTimer);
      t.innerHTML = html + '<div class="tw-btns"><button type="button" class="btn primary tw-ok">' + (label || '知道了') + '</button></div>';
      t.classList.remove('hidden'); t.classList.add('wait');
      function done(ev) {
        if (ev && ev.type === 'click' && UI.suppressClick) return;
        document.removeEventListener('keydown', key, true); UI.toastWaitKey = null;
        t.classList.add('hidden'); t.classList.remove('wait'); t.innerHTML = '';
        resolve();
      }
      function key(ev) {
        if (ev.key !== 'Enter' || ($('guide') && $('guide').className !== 'hidden') || !$('modal').classList.contains('hidden')) return;
        ev.preventDefault(); ev.stopPropagation(); done();
      }
      t.querySelector('.tw-ok').addEventListener('click', done);
      document.addEventListener('keydown', key, true);
      UI.toastWaitKey = key;
    });
  };
  UI.toast = function (html, secs) {
    var t = $('toast'); t.innerHTML = html; t.classList.remove('hidden');
    clearTimeout(toastTimer);
    var ms = Math.round((secs || 1.6) * 1000 * Math.max(0.05, UI.fx));
    toastTimer = setTimeout(function () { t.classList.add('hidden'); }, ms);
    return sleep(ms);
  };
  // 對話框：buttons [{label, cls, value}]；cards 可點選（回傳牌號）
  UI.modal = function (html, buttons, o) {
    return new Promise(function (resolve) {
      var m = $('modal'), box = el('div', 'box' + (o && o.cls ? ' ' + o.cls : ''), html);
      function close(v) { m.classList.add('hidden'); m.innerHTML = ''; UI.hideTip(); resolve(v); }
      if (o && o.cards) {
        var row = el('div', 'cards');
        o.cards.forEach(function (c) {
          var e = UI.cardEl(c), w = el('div', 'mc');
          e.addEventListener('click', function () { if (!UI.suppressClick) close(c.id); });
          w.appendChild(e);
          if (o.caps && o.caps[c.id]) w.appendChild(el('div', 'cap', o.caps[c.id]));
          row.appendChild(w);
        });
        box.appendChild(row);
      }
      if (buttons && buttons.length) {
        var ops = el('div', 'opts');
        buttons.forEach(function (b) { var x = el('button', 'btn ' + (b.cls || ''), b.label); x.addEventListener('click', function () { close(b.value); }); ops.appendChild(x); });
        box.appendChild(ops);
      }
      m.innerHTML = ''; m.appendChild(box); m.classList.remove('hidden');
    });
  };
  // 牌桌中央的方格選牌框（仿三國殺的五穀豐登）。items [{card, cap, pick}]；點牌回傳牌號，按按鈕回傳它的 value
  UI.gridPick = function (title, items, buttons, note) {
    return new Promise(function (resolve) {
      var box = $('gridpick');
      function close(v) { box.classList.add('hidden'); box.innerHTML = ''; box.classList.remove('single'); UI.hideTip(); resolve(v); }
      box.classList.toggle('single', items.length === 1);
      box.innerHTML = '<div class="gp-title">' + title + '</div>' + (note ? '<div class="gp-note">' + note + '</div>' : '');
      var grid = el('div', 'gp-grid');
      grid.style.gridTemplateColumns = 'repeat(' + Math.max(1, Math.min(items.length, 6)) + ', auto)';
      items.forEach(function (it) {
        var cell = el('div', 'gp-cell');
        cell.dataset.cid = it.card.id;   // 教學的聚光燈與自動測試用
        cell.appendChild(UI.cardEl(it.card, it.size || 'mid'));
        if (it.cap) cell.appendChild(el('div', 'gp-cap', it.cap));
        if (it.pick !== false) { cell.classList.add('can'); cell.addEventListener('click', function () { if (!UI.suppressClick) close(it.card.id); }); }
        grid.appendChild(cell);
      });
      box.appendChild(grid);
      if (buttons && buttons.length) {
        var ops = el('div', 'gp-ops');
        buttons.forEach(function (b) { var x = el('button', 'btn ' + (b.cls || ''), b.label); x.addEventListener('click', function () { close(b.value); }); ops.appendChild(x); });
        box.appendChild(ops);
      }
      box.classList.remove('hidden');
    });
  };
  // 選擇傳遞方向（有轉向標記的牌）：整個畫面變暗，從桌面下方畫兩條弧形箭頭到左右兩位鄰座，鄰座的玩家框亮起來。
  // 往右手邊（下一位）在畫面上是逆時針，往左手邊是順時針。回傳 1（右手邊）、-1（左手邊），取消回傳 0。
  UI.pickDirection = function (card, modeText, allowCancel) {
    return new Promise(function (resolve) {
      var g = UI.game, o = $('dirpick'), NS = 'http://www.w3.org/2000/svg';
      var tb = UI.sRect($('table')), S0 = { x: tb.x + tb.w / 2, y: tb.y + tb.h - 46 };
      var opts = [{ dir: 1, seat: g.next(UI.me, 1), cls: 'ccw', icon: '↺', word: '逆時針', hand: '往右手邊', side: 1 },
                  { dir: -1, seat: g.next(UI.me, -1), cls: 'cw', icon: '↻', word: '順時針', hand: '往左手邊', side: -1 }];
      var undo = [], closed = false, picked = null;
      o.innerHTML = '';
      var svg = document.createElementNS(NS, 'svg'); svg.setAttribute('class', 'dp-svg');
      o.appendChild(svg);
      function close(v) {
        if (closed) return; closed = true;
        o.className = 'hidden'; o.innerHTML = '';
        undo.forEach(function (f) { f(); });
        resolve(v);
      }
      // 手機版無法轉向（使用者 2026-12-13 回報）：觸控「放開手指」就算選定，不靠瀏覽器把點按轉成點擊（iPhone 有時不轉）。
      // 用觸控選定後畫面多留 0.25 秒、亮起選到的按鈕，放開手指後跟著來的點擊落在變暗層上，不會點到底下的牌、玩家框或按鈕。
      function choose(v, btn, touch) {
        if (closed || picked !== null) return;
        picked = v;
        if (btn) btn.classList.add('dp-picked');
        o.classList.add('dp-done');
        if (touch) setTimeout(function () { close(v); }, 250); else close(v);
      }
      function tapPick(elm, v, btn, capture) {   // capture：玩家框用捕捉階段，搶在玩家框本身的點擊之前
        var cap = !!capture, downId = null;
        function on(type, fn) { elm.addEventListener(type, fn, cap); undo.push(function () { elm.removeEventListener(type, fn, cap); }); }
        on('pointerdown', function (ev) { if (ev.pointerType !== 'mouse') downId = ev.pointerId; });
        on('pointercancel', function () { downId = null; });
        on('pointerup', function (ev) {
          if (ev.pointerType === 'mouse' || downId !== ev.pointerId) return;
          downId = null;
          if (cap) ev.stopPropagation();
          if (UI.suppressClick) return;   // 長按是在看說明，不算選
          choose(v, btn, true);
        });
        on('click', function (ev) { if (cap) ev.stopPropagation(); if (UI.suppressClick) return; choose(v, btn, false); });
      }
      UI.closeDirection = function () { close(0); };
      opts.forEach(function (op) {
        var f = UI.frames[op.seat], r = UI.sRect(f), C = { x: r.x + r.w / 2, y: r.y + r.h / 2 };
        // 控制點：先沿桌面下緣往該側走，再轉上去；兩條弧至少左右分開桌寬的三成
        var P = { x: op.side > 0 ? Math.max(C.x, S0.x + tb.w * 0.3) : Math.min(C.x, S0.x - tb.w * 0.3), y: S0.y };
        var dx = P.x - C.x, dy = P.y - C.y, m = 16;   // 終點停在玩家框邊緣外一點
        var t = Math.min(Math.abs(dx) > 0.01 ? (r.w / 2 + m) / Math.abs(dx) : 1e9, Math.abs(dy) > 0.01 ? (r.h / 2 + m) / Math.abs(dy) : 1e9);
        var E = t < 1 ? { x: C.x + dx * t, y: C.y + dy * t } : { x: P.x, y: P.y - 10 };
        var d = 'M' + S0.x + ',' + S0.y + ' Q' + P.x + ',' + P.y + ' ' + E.x + ',' + E.y;
        var ang = Math.atan2(E.y - P.y, E.x - P.x), ah = 48;
        var q1 = (E.x - ah * Math.cos(ang - 0.45)) + ',' + (E.y - ah * Math.sin(ang - 0.45)), q2 = (E.x - ah * Math.cos(ang + 0.45)) + ',' + (E.y - ah * Math.sin(ang + 0.45));
        var gEl = document.createElementNS(NS, 'g');
        gEl.setAttribute('class', 'dp-arc ' + op.cls);
        gEl.innerHTML = '<path d="' + d + '" class="dp-shadow"/><path d="' + d + '" class="dp-line"/><path d="' + d + '" class="dp-flow"/>' +
          '<polygon points="' + E.x + ',' + E.y + ' ' + q1 + ' ' + q2 + '" class="dp-head"/><path d="' + d + '" class="dp-hit"/>';
        tapPick(gEl, op.dir);
        svg.appendChild(gEl);
        // 鄰座的玩家框浮到變暗層上面，點它也算選這個方向
        f.classList.add('dp-lift', 'dp-' + op.cls); tapPick(f, op.dir, null, true);
        undo.push(function () { f.classList.remove('dp-lift', 'dp-ccw', 'dp-cw'); });
        // 選項按鈕放在弧線中段
        var M = { x: 0.25 * S0.x + 0.5 * P.x + 0.25 * E.x, y: 0.25 * S0.y + 0.5 * P.y + 0.25 * E.y };
        var b = el('button', 'btn dp-opt ' + op.cls, '<span class="dp-ico">' + op.icon + '</span><span class="dp-txt">' + op.word + '<small>' + op.hand + ' → ' + esc(N(op.seat)) + '</small></span>');
        b.style.left = M.x + 'px'; b.style.top = (M.y - 30) + 'px';
        tapPick(b, op.dir, b);
        o.appendChild(b);
      });
      var mid = el('div', 'dp-center');
      mid.innerHTML = '<div class="dp-title">選擇傳遞方向</div>';
      if (card) { mid.appendChild(UI.cardEl(card, 'mid')); mid.appendChild(el('div', 'dp-mode', esc(modeText || ''))); }
      if (allowCancel) { var cb = el('button', 'btn dp-cancel', '取消'); tapPick(cb, 0, cb); mid.appendChild(cb); }
      mid.style.left = S0.x + 'px'; mid.style.top = (tb.y + tb.h * 0.4) + 'px';
      o.appendChild(mid);
      o.className = '';
    });
  };
  // 陣營筆記：點他人玩家框的「筆記」格，跳出三陣營的清單（仿三國殺的身分預判）
  UI.openNote = function (seat, anchor) {
    var g = UI.game, p = g.players[seat];
    if (!g || g.result || p.revealed || (g.know[UI.me] && g.know[UI.me].ident[seat])) return;
    if (UI._noteShut && UI._noteShut.seat === seat && Date.now() - UI._noteShut.t < 350) return;   // 剛按同一格關掉
    UI.closeNote();
    if (UI.closeCampHint) UI.closeCampHint();
    var box = el('div', 'notepick'); box.id = 'notepick';
    box.innerHTML = '<div class="np-title">陣營筆記：' + esc(p.name) + '</div>';
    [['jun', '軍情'], ['qian', '潛伏'], ['te', '特工'], ['', '不確定']].forEach(function (x) {
      var row = el('button', 'np-row' + ((UI.guess[seat] || '') === x[0] ? ' on' : ''), (x[0] ? UI.badge(x[0], 'np') : '<span class="np-q">?</span>') + '<span class="' + (x[0] ? 'camp-' + x[0] : '') + '">' + x[1] + '</span>');
      row.addEventListener('click', function (ev) { ev.stopPropagation(); UI.guess[seat] = x[0]; UI.closeNote(); UI.updateFrame(p); });
      box.appendChild(row);
    });
    $('stage').appendChild(box);
    var r = UI.sRect(anchor), bw = box.offsetWidth, bh = box.offsetHeight;
    var x = Math.max(8, Math.min(V.W - bw - 8, r.x + r.w / 2 - bw / 2)), y = r.y + r.h + 6;
    if (y + bh > V.H - 8) y = Math.max(8, r.y - bh - 6);
    box.style.left = x + 'px'; box.style.top = y + 'px';
    UI._noteSeat = seat;
    setTimeout(function () {
      UI._noteOut = function (ev) { if (!box.contains(ev.target)) { UI._noteShut = { seat: UI._noteSeat, t: Date.now() }; UI.closeNote(); } };
      document.addEventListener('pointerdown', UI._noteOut, true);
    }, 0);
  };
  UI.closeNote = function () {
    var b = $('notepick'); if (b && b.parentNode) b.parentNode.removeChild(b);
    if (UI._noteOut) { document.removeEventListener('pointerdown', UI._noteOut, true); UI._noteOut = null; }
  };

  // 陣營機率提示：點自己玩家欄的「陣營筆記」格，即時顯示依公開線索與自身可見情報推演出的各人陣營機率（絕不偷看底牌）
  var CH_ICO = '<svg class="ch-ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="12" cy="12" r="2.2" fill="currentColor"/><path d="M12 1.8v3.4M12 18.8v3.4M1.8 12h3.4M18.8 12h3.4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';
  function buildCampHintHTML(g) {
    var snap = S.Recorder && S.Recorder.getBeliefs ? S.Recorder.getBeliefs(g, UI.me) : null;
    if (!snap) return '';
    var p = snap.pool || {}, poolParts = [];
    if (p.qian) poolParts.push('<span class="ch-pool-item qian">潛伏 ' + p.qian + '</span>');
    if (p.jun) poolParts.push('<span class="ch-pool-item jun">軍情 ' + p.jun + '</span>');
    if (p.te) poolParts.push('<span class="ch-pool-item te">特工 ' + p.te + '</span>');
    var rowsHtml = snap.rows.map(function (row) {
      var pl = g.players[row.seat], rv = UI.roleView ? UI.roleView(pl) : null;
      var rName = rv && rv.known && S.RoleById && S.RoleById[rv.id] ? S.RoleById[rv.id].name : '';
      var pr = row.probs, maxP = Math.max(pr.qian, pr.jun, snap.hasTe ? pr.te : -1);
      var bar = '<div class="ch-bar" aria-hidden="true">' +
        (pr.qian > 0 ? '<i class="ch-seg qian" style="width:' + pr.qian + '%"></i>' : '') +
        (pr.jun > 0 ? '<i class="ch-seg jun" style="width:' + pr.jun + '%"></i>' : '') +
        (snap.hasTe && pr.te > 0 ? '<i class="ch-seg te" style="width:' + pr.te + '%"></i>' : '') +
        '</div>';
      var nums;
      if (row.confirmed) {
        var cname = (S.CAMP && S.CAMP[row.confirmed]) || row.confirmed;
        nums = '<div class="ch-nums"><span class="ch-sure ' + row.confirmed + '">' + cname + ' 100%<i>' + (row.deduced ? '推斷' : '確認') + '</i></span></div>';
      } else {
        nums = '<div class="ch-nums">' +
          '<span class="ch-p qian' + (pr.qian === maxP && pr.qian > 0 ? ' top' : '') + '">潛 <b>' + pr.qian + '%</b></span>' +
          '<span class="ch-p jun' + (pr.jun === maxP && pr.jun > 0 ? ' top' : '') + '">軍 <b>' + pr.jun + '%</b></span>' +
          (snap.hasTe ? '<span class="ch-p te' + (pr.te === maxP && pr.te > 0 ? ' top' : '') + '">特 <b>' + pr.te + '%</b></span>' : '') +
          '</div>';
      }
      return '<div class="ch-row' + (row.alive ? '' : ' dead') + '" data-seat="' + row.seat + '">' +
        '<div class="ch-who"><span class="ch-seat">' + (row.seat + 1) + '號</span><b>' + esc(row.name) + '</b>' +
        (rName ? '<small class="ch-role">' + esc(rName) + '</small>' : '') +
        (row.alive ? '' : '<em class="ch-dead">陣亡</em>') + '</div>' +
        bar + nums + '</div>';
    }).join('');
    var leg = '<div class="ch-leg"><span class="ch-lg qian"><i></i>潛伏</span><span class="ch-lg jun"><i></i>軍情</span>' +
      (snap.hasTe ? '<span class="ch-lg te"><i></i>特工</span>' : '') + '</div>';
    return '<div class="ch-head"><div class="ch-ttl">' + CH_ICO + '<span>陣營機率提示</span></div>' +
      '<div class="ch-pool">' + poolParts.join('<span class="ch-dot">·</span>') + '</div>' +
      '<button type="button" class="ch-close" title="關閉" aria-label="關閉">✕</button></div>' +
      leg + '<div class="ch-list">' + rowsHtml + '</div>' +
      '<div class="ch-foot">依場上公開線索與你可見情報推演（不偷看底牌）</div>';
  }
  function positionCampHint(box, anchor) {
    var sf = V.safe || { t: 0, r: 0, b: 0, l: 0 };
    var padX = 12, padY = 10;
    var minX = (sf.l || 0) + padX, maxX = V.W - (sf.r || 0) - box.offsetWidth - padX;
    var minY = (sf.t || 0) + padY, maxY = V.H - (sf.b || 0) - box.offsetHeight - padY;
    var r = anchor ? UI.sRect(anchor) : null;
    var x = r ? (r.x + r.w / 2 - box.offsetWidth * 0.45) : (V.W - box.offsetWidth) / 2;
    var y = r ? (r.y - box.offsetHeight - 14) : (V.H - box.offsetHeight) / 2;
    x = Math.max(minX, Math.min(Math.max(minX, maxX), x));
    y = Math.max(minY, Math.min(Math.max(minY, maxY), y));
    box.style.left = Math.round(x) + 'px';
    box.style.top = Math.round(y) + 'px';
  }
  UI.openCampHint = function (anchor) {
    var g = UI.game;
    if (!g) return;
    UI.closeNote();
    UI.closeCampHint();
    var box = el('div', 'camphint' + (g.pool && g.pool.te ? '' : ' no-te')); box.id = 'camphint';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', '陣營機率提示');
    box.innerHTML = buildCampHintHTML(g);
    box.addEventListener('click', function (ev) {
      ev.stopPropagation();
      if (ev.target.closest && ev.target.closest('.ch-close')) UI.closeCampHint();
    });
    $('stage').appendChild(box);
    UI._campHintAnchor = anchor || document.querySelector('#me .me-hint-btn');
    if (UI._campHintAnchor) UI._campHintAnchor.classList.add('on');
    positionCampHint(box, UI._campHintAnchor);
    setTimeout(function () {
      UI._campHintOut = function (ev) {
        if (box.contains(ev.target)) return;
        if (ev.target.closest && ev.target.closest('.me-hint-btn, .mynote-tile')) {
          UI._campHintShut = Date.now();
        }
        UI.closeCampHint();
      };
      UI._campHintKey = function (ev) { if (ev.key === 'Escape') UI.closeCampHint(); };
      document.addEventListener('pointerdown', UI._campHintOut, true);
      document.addEventListener('keydown', UI._campHintKey, true);
    }, 0);
  };
  UI.toggleCampHint = function (anchor) {
    if ($('camphint')) { UI.closeCampHint(); return; }
    if (UI._campHintShut && Date.now() - UI._campHintShut < 350) return;
    UI.openCampHint(anchor);
  };
  UI.refreshCampHint = function () {
    var box = $('camphint'), g = UI.game;
    if (!box || !g) return;
    box.classList.toggle('no-te', !(g.pool && g.pool.te));
    box.innerHTML = buildCampHintHTML(g);
    positionCampHint(box, UI._campHintAnchor);
  };
  UI.closeCampHint = function () {
    var b = $('camphint'); if (b && b.parentNode) b.parentNode.removeChild(b);
    if (UI._campHintAnchor) { UI._campHintAnchor.classList.remove('on'); UI._campHintAnchor = null; }
    if (UI._campHintOut) { document.removeEventListener('pointerdown', UI._campHintOut, true); UI._campHintOut = null; }
    if (UI._campHintKey) { document.removeEventListener('keydown', UI._campHintKey, true); UI._campHintKey = null; }
  };
  UI.alert = function (html, label) { return UI.modal(html, [{ label: label || '知道了', cls: 'primary', value: true }]); };
  function fullImg(c) { return '<img class="full" src="' + S.asset('assets/cards/full/' + pad(c.id) + '.webp') + '" alt="">'; }
  function variantBox(c, identity) {   // 把每個身分對應的動作列出來，標出「你」是哪一行
    return S.variantLines(c).map(function (l) {
      var you = identity && l.split('：')[0].split('、').indexOf(S.CAMP[identity]) >= 0;
      return '<div class="vl' + (you ? ' you' : '') + '">' + esc(l) + (you ? '　← 你' : '') + '</div>';
    }).join('');
  }

  // ---------- 紀錄 ----------
  UI.addLog = function (d) {
    var text = d.text;
    if (d.only && d.only.indexOf(UI.me) < 0) { if (!d.pub) return; text = d.pub; }
    var lg = $('log'), e = el('div', 'lg ' + (d.cls || ''), esc(text));
    lg.appendChild(e);
    while (lg.children.length > 400) lg.removeChild(lg.firstChild);
    var gm = $('game');
    if (gm && gm.classList.contains('side-off')) return;
    if (!lg._scrollT) {
      lg._scrollT = setTimeout(function () {
        lg._scrollT = 0;
        lg.scrollTop = lg.scrollHeight;
      }, 120);
    }
  };


  Object.assign(U, {
    seatCenter: seatCenter, photoIdx: photoIdx, cardVoice: cardVoice,
    midPt: midPt, pilePt: pilePt, pileBump: pileBump, sweepPlayed: sweepPlayed,
    fullImg: fullImg, variantBox: variantBox
  });
})(FS);
