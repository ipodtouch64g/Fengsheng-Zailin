// 風聲再臨 單機同人版：牌桌介面。只讀引擎的公開狀態與「自己」看得到的資訊。
var FS = globalThis.FS || (globalThis.FS = {});
(function (S) {
  'use strict';
  var UI = S.UI = { game: null, me: 0, speed: 1.3, guess: {}, pending: null, handState: null, tgt: null, tgtIntel: null, playedMap: {}, lineMap: {}, frames: {} };
  var V = window.FSView;
  function $(id) { return document.getElementById(id); }
  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  // 特效的時間固定（fx＝測試用倍率）；電腦「想」的時間＝設定的反應速度（秒）
  UI.fx = 1;
  UI.d = function (f) { return sleep(Math.round(f * 1000 * UI.fx)); };
  UI.think = function (f) { return sleep(Math.round((f || 1) * 1000 * UI.speed * UI.fx)); };
  // 特效節奏（使用者 2026-11-24：牌的特效、技能結算要緩一點）：跟「電腦反應」速度走，0.8～1.8 倍
  UI.pace = function () { return Math.min(1.8, Math.max(0.8, UI.speed || 1)) * Math.max(0.05, UI.fx); };
  UI.slow = function (f) { return sleep(Math.round(f * 1000 * UI.pace())); };
  function N(seat) { return UI.game.players[seat].name; }
  function colorWord(c) { return { red: '<span class="hl-r">紅色情報</span>', blue: '<span class="hl-b">藍色情報</span>', black: '<span class="hl-k">假情報</span>', dual: '<span class="hl-g">雙色情報</span>' }[c]; }

  // ---------- 座標 ----------
  UI._rectGen = 0;
  UI._layoutDirty = true;
  UI._lastLayoutKey = '';
  UI._framesGen = 0;
  UI._pbH = null;
  UI._invRects = function () { UI._rectGen = (UI._rectGen || 0) + 1; UI._pbH = null; };
  function phaseH() {
    if (UI._pbH == null) { var pb = $('phasebar'); UI._pbH = pb ? pb.offsetHeight : 0; }
    return UI._pbH;
  }
  UI.sRect = function (e) {
    if (e && e._staticRect && e._rcGen === UI._rectGen && e._rcVal) return e._rcVal;
    var r = e.getBoundingClientRect(), a = V.toStage(r.left, r.top), b = V.toStage(r.right, r.bottom);
    var out = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
    if (e && e._staticRect && (r.width > 0 || r.height > 0)) { e._rcGen = UI._rectGen; e._rcVal = out; }
    return out;
  };
  function center(e) { var r = UI.sRect(e); return { x: r.x + r.w / 2, y: r.y + r.h / 2, w: r.w, h: r.h }; }

  // ---------- 卡牌 ----------
  // 卡牌＝整張卡圖縮小。secret＝試探、秘密下達在旁觀者眼中：蓋住下半部的身分對應
  UI.cardEl = function (c, cls, secret) {
    var e = el('div', 'card c-' + c.color + (secret ? ' secret' : '') + (cls ? ' ' + cls : ''),
      '<div class="art" style="background-image:url(' + S.asset('assets/cards/full/' + pad(c.id) + '.webp') + ')"></div>' +
      // 角標：情報顏色＋傳遞方式（手機版手牌小，牌面上的小圖示看不清；2026-11-27 使用者選「6 項全修」）
      (secret ? '' : '<div class="cbadge cb-' + c.color + '"><b>' + S.MODE_TEXT[c.send].charAt(0) + '</b>' + (c.turn ? '<i>⇄</i>' : '') + (c.lock ? '<i>鎖</i>' : '') + '</div>'));
    e.dataset.tip = (secret ? 's' : 'c') + c.id;
    return e;
  };
  // 面朝下的情報；known＝我知道內容時附上的牌
  UI.backEl = function (modeText, cls, known, knownColor) {
    var e = el('div', 'card back' + (cls ? ' ' + cls : ''), '<div class="stamp">' + modeText + '</div>');
    if (known) { e.appendChild(el('div', 'known', '你知道：' + S.NAMES[known.name] + '・' + S.COLOR_SHORT[known.color])); e.dataset.tip = 'c' + known.id; }
    else if (knownColor) e.appendChild(el('div', 'known', '你知道：' + S.COLOR_SHORT[knownColor] + '色'));
    return e;
  };
  UI.tipHTML = function (c, secret) {
    var h = '<img src="' + S.asset('assets/cards/' + (secret ? 'back' : 'full/' + pad(c.id)) + '.webp') + '" alt=""><div><div class="tt">' + S.NAMES[c.name] + '</div>';
    if (!secret) {
      h += '<span class="tg ' + c.color + '">' + S.COLOR_TEXT[c.color] + '</span><span class="tg">' + (c.send === 'any' ? '傳遞方式任選' : S.MODE_TEXT[c.send]) + '</span>';
      if (c.turn) h += '<span class="tg">⇄ 轉向：可往左或往右傳</span>';
      if (c.lock) h += '<span class="tg">加密：接收後不能被燒毀</span>';
    }
    h += '<div class="td">' + esc(S.DESC[c.name]) + '</div>';
    var vl = S.variantLines(c);
    if (secret) h += '<div class="tv">牌面只有使用者和目標看得到。</div>';
    else if (vl.length) h += '<div class="tv">' + vl.map(esc).join('<br>') + '</div>';
    if (!secret) h += '<div class="th">當情報：' + ({ mi: '密電＝面朝下，交給' + (c.turn ? '左手邊或右手邊' : '右手邊') + '的人，拒收就往下傳', wen: '文本＝面朝上，交給' + (c.turn ? '左手邊或右手邊' : '右手邊') + '的人，拒收就往下傳', zhi: '直達＝面朝下，直接交給指定的人，拒收就回到你手上', any: '密電、文本、直達任選' })[c.send] + '</div>';
    return h + '</div>';
  };
  function findGameCard(g, id) {
    if (UI._cardMap && UI._cardMap[id]) return UI._cardMap[id];
    var i, j, arr, p;
    if (g.transit && g.transit.card && g.transit.card.id === id) return g.transit.card;
    for (i = 0; i < g.players.length; i++) {
      p = g.players[i];
      for (j = 0; j < p.hand.length; j++) if (p.hand[j].id === id) return p.hand[j];
      for (j = 0; j < p.intel.length; j++) if (p.intel[j].id === id) return p.intel[j];
    }
    var pools = [g.deck, g.discard, g.removed];
    for (i = 0; i < pools.length; i++) {
      arr = pools[i];
      if (!arr) continue;
      for (j = 0; j < arr.length; j++) if (arr[j].id === id) return arr[j];
    }
    return null;
  }
  UI.showTip = function (target) {
    var key = target.dataset.tip, g = UI.game;
    if (!key) return;
    var tip = $('tip'), k0 = key.charAt(0);
    tip.classList.toggle('mtip', k0 === 'M');
    if (k0 === 'M') { var mh = g ? UI.missionTipHTML(g.players[+key.slice(1)]) : ''; if (!mh) return; tip.innerHTML = mh; }
    else if (k0 === 'r' || k0 === 'R') { var rh = UI.roleTipHTML(key); if (!rh) return; tip.innerHTML = rh; }
    else {
      var cid = +key.slice(1);
      var c = (g && findGameCard(g, cid)) || S.cardById(cid);
      tip.innerHTML = UI.tipHTML(c, k0 === 's');
    }
    tip.classList.remove('hidden');
    UI._tipT = target;   // 記住說明的對象：它不在畫面上了、或游標離開它，就馬上收起
    var r = UI.sRect(target), tw = tip.offsetWidth, th = tip.offsetHeight;
    var x = r.x + r.w / 2 - tw / 2, y = r.y - th - 12;
    if (y < 8) y = r.y + r.h + 12;
    if (y + th > V.H - 8) { y = Math.max(8, V.H - th - 8); x = r.x + r.w + 12; if (x + tw > V.W - 8) x = r.x - tw - 12; }
    tip.style.left = Math.max(8, Math.min(V.W - tw - 8, x)) + 'px'; tip.style.top = y + 'px';
  };
  UI.hideTip = function () { $('tip').classList.add('hidden'); UI._tipT = null; };
  // 角色說明：'R'＋角色 id（選角色時）或 'r'＋座位（牌桌上；別人面朝下的角色看不到）
  function tagName(t) { return t === 'hide' ? '【隱藏】' : t === 'expose' ? '【暴露】' : ''; }
  UI.roleTipHTML = function (key) {
    var g = UI.game, id, p = null;
    if (key.charAt(0) === 'R') id = key.slice(1);
    else {
      p = g.players[+key.slice(1)];
      var rv = UI.roleView(p);
      if (!rv) return '';
      if (!rv.known) return '<img src="' + S.asset('assets/roles/back.webp') + '" alt="" style="object-fit:cover;object-position:50% 30%"><div><div class="tt">' + esc(p.name) + '：角色面朝下</div><div class="td">這是狀態角色，現在面朝下（隱藏），你看不到是哪一位。隱藏時他只能用【暴露】技能，一用就會翻開。</div></div>';
      id = rv.id;
    }
    var r = S.RoleById[id], img = S.R.fullImg(id);
    var h = (img ? '<img src="' + img + '" alt="">' : '<div class="rtip-ph">' + r.name + '</div>') + '<div><div class="tt">' + r.name + '<small>' + esc(r.title) + '</small></div>';
    if (r.status) h += '<span class="tg">狀態角色' + (p ? '：' + (p.hidden ? '目前隱藏（面朝下）' : '目前暴露（面朝上）') : '') + '</span>';
    r.skills.forEach(function (x) {
      h += '<div class="rsk"><b>' + x.name + tagName(x.tag) + '</b>' + esc(x.text) + (x.tag ? '<span class="rsk-n">' + (x.tag === 'hide' ? '暴露（面朝上）時才能用，用了會隱藏角色' : '隱藏（面朝下）時才能用，用了會暴露角色') + '</span>' : '') + '</div>';
    });
    var gi = UI.guideInfo ? UI.guideInfo(id) : (S.Guide && S.Guide[id]);
    h += '<div class="th">機密任務（身分是特工時的勝利條件）：' + esc(S.R.missionPlain(id)) + (gi ? '　難度 ' + UI.starsHTML(gi.stars) : '') + '</div>';
    if (S.MISSION_PLAIN[id]) h += '<div class="th mis-card">卡面：' + esc(r.mission) + (S.MISSION_DUAL[id] ? '（' + S.DUAL_NOTE + '）' : '') + '</div>';
    if (gi) h += '<div class="th gb-hint"><b class="gb-dot">！</b>點' + (p ? '角色圖' : '牌') + '右上角的黃色「！」看攻略：定位、技能白話、任務難度、常見問題</div>';
    if (!r.ready) h += '<div class="th">這個角色還沒做好，暫時不會發到牌桌上。</div>';
    return h + '</div>';
  };
  // 角色：玩家框的頭像換成角色卡圖（沒有卡圖的用名字代替）。別人面朝下的角色看不到
  UI.roleView = function (p) {
    var g = UI.game;
    if (!g || !g.useRoles || !p.role) return null;
    var overVis = !!g.result && (!UI._revealMask || !!UI._revealMask[p.seat]);
    var known = p.seat === UI.me || p.rolePublic || !p.alive || overVis;
    return { known: known, id: known ? p.role : null, hidden: p.hidden };
  };
  UI.renderRole = function (f, p) {
    var rv = UI.roleView(p), fe = f._e, av = fe ? fe.av : f.querySelector('.av');
    var rb = fe ? fe.rb : av.querySelector('.rbox');
    f.classList.toggle('has-role', !!rv);
    if (!rv) {
      if (rb) { rb.parentNode.removeChild(rb); if (fe) fe.rb = null; }
      var gb0 = fe ? fe.gb : av.querySelector('.gbtn');
      if (gb0) { gb0.parentNode.removeChild(gb0); if (fe) fe.gb = null; }
      if (f.dataset.opImg) { f.style.removeProperty('--operative-photo'); delete f.dataset.opImg; delete f.dataset.opPhoto; }
      if (av.dataset.tip) delete av.dataset.tip;
      f.classList.remove('role-unknown', 'role-hidden', 'role-dim');
      return;
    }
    if (!rb) { rb = el('div', 'rbox'); av.appendChild(rb); if (fe) fe.rb = rb; }
    var r = rv.known ? S.RoleById[rv.id] : null, img = r ? S.R.img(r.id) : (rv.known ? null : S.asset('assets/roles/back.webp'));
    var imgKey = img || 'none';
    if (f.dataset.opImg !== imgKey) {
      f.dataset.opImg = imgKey;
      var photo = img ? 'url("' + new URL(img, location.href).href + '")' : 'none';
      f.dataset.opPhoto = photo;
      f.style.setProperty('--operative-photo', photo);
    }
    f.classList.toggle('role-unknown', !rv.known);
    f.classList.toggle('role-hidden', !!rv.hidden);
    f.classList.toggle('role-dim', !!rv.hidden && rv.known);
    var key = (r ? r.id : '?') + '|' + (rv.hidden ? 1 : 0);
    if (rb.dataset.k !== key) {
      rb.dataset.k = key;
      rb.innerHTML = (r && !img ? '<div class="rph' + (r.name.length >= 4 ? ' long' : '') + '">' + r.name + '</div>' : '') +
        '<div class="rname">' + (r ? esc(r.name) : '角色面朝下') + (r && rv.hidden ? '<i>隱藏中</i>' : '') + '</div>';
    }
    var tip = 'r' + p.seat;
    if (av.dataset.tip !== tip) av.dataset.tip = tip;
    var gb = fe ? fe.gb : av.querySelector('.gbtn');   // 看得到是哪位角色才有「！」攻略鈕
    var hasGuide = r && (UI.guideInfo ? UI.guideInfo(r.id) : (S.Guide && S.Guide[r.id]));
    if (hasGuide) {
      if (!gb || gb.dataset.guide !== r.id) {
        if (gb) gb.parentNode.removeChild(gb);
        av.insertAdjacentHTML('beforeend', UI.guideBtn(r.id, 'gb-frame'));
        if (fe) fe.gb = av.lastElementChild;
      }
    } else if (gb) { gb.parentNode.removeChild(gb); if (fe) fe.gb = null; }
  };

  // ---------- 玩家框 ----------
  // 傳出者的印章（情報傳遞期間一直顯示在傳出者的框上）與路線起點，用同一個信封圖示
  var ENVELOPE = '<svg class="env" viewBox="0 0 26 19" aria-hidden="true"><rect x="1.2" y="1.2" width="23.6" height="16.6" rx="2" fill="#fff3dc" stroke="#4a0f0b" stroke-width="2.2"/><polyline points="1.6,2 13,10.6 24.4,2" fill="none" stroke="#4a0f0b" stroke-width="2.2" stroke-linejoin="round"/></svg>';
  var SENDMARK = '<div class="sendmark" title="這份情報是他傳出的">' + ENVELOPE + '<span>傳出者</span></div>';
  UI.cu = {};   // 正在使用的牌：牌號 → { from 出牌者, to 對象, name 牌名, col 指示線顏色 }
  var SIL = '<svg viewBox="0 0 120 120"><path d="M8 120C8 88 32 76 60 76s52 12 52 44z" fill="#0a0e11"/><path d="M48 78l12 16 12-16-12 6z" fill="#c9ced2" opacity=".55"/><circle cx="60" cy="52" r="20" fill="#0a0e11"/><ellipse cx="60" cy="38" rx="35" ry="6.500" fill="#06080a"/><path d="M39 38c0-22 42-22 42 0z" fill="#06080a"/><rect x="40" y="31" width="40" height="5" fill="#7a1a14"/></svg>';
  // 軍徽圖檔到位了沒（assets/ui/emblem_jun／qian／te.webp）；沒有就用文字徽章
  var EMB = UI.emblems = { jun: false, qian: false, te: false };
  var EMB_IMG = UI.emblemImgs = {};
  UI.loadEmblems = function () {
    Object.keys(EMB).forEach(function (k) {
      var im = new Image();
      im.onload = function () { EMB[k] = true; EMB_IMG[k] = im; if (UI.game) UI.renderFrames(); };
      im.src = S.asset('assets/ui/emblem_' + k + '.webp');
      var bn = new Image();
      bn.onload = function () { BAN[k] = true; };
      bn.src = S.asset('assets/ui/banner_' + k + '.webp');
    });
  };
  var BAN = UI.banners = { jun: false, qian: false, te: false };
  // 素材預載與解碼：87 張卡面（共 931 KB）＋ 26 張角色圖（共 471 KB）於開機即平行預載並呼叫 img.decode()，
  // 並將已解碼的 Image 保留於 UI._decoded（約 18 MB），確保 iPad/iPhone Safari 抽牌與出牌瞬間 0 網路請求、0 解碼閃白。
  var WARMED = UI._warmed = {};   // 1＝排隊中、2＝已開始載入／解碼
  var DECODED = UI._decoded = {};
  var warmQ = [], warmActive = 0, WARM_CONCURRENCY = 12;
  function loadOneImg(u) {
    return new Promise(function (resolve) {
      var settled = false, fin = function () { if (!settled) { settled = true; resolve(); } };
      var im = new Image();
      im.decoding = 'async';
      DECODED[u] = im;
      var done = function () {
        if (im.decode) im.decode().then(fin, fin);
        else fin();
      };
      im.onload = done;
      im.onerror = fin;
      im.src = u;
      if (im.complete && im.naturalWidth > 0) done();
    });
  }
  function startWarm(src) {
    WARMED[src] = 2;
    warmActive++;
    loadOneImg(src).then(function () { warmActive--; pumpWarm(); });
  }
  function pumpWarm() {
    while (warmActive < WARM_CONCURRENCY && warmQ.length) {
      var u = warmQ.shift();
      if (WARMED[u] === 2) continue;
      startWarm(u);
    }
  }
  function warmImg(u, urgent) {
    if (!u || S.SINGLE) return;
    var src = S.asset(u);
    if (!src || WARMED[src] === 2) return;
    if (urgent) {
      // 進牌桌時手牌與出場角色直接插隊（即使原本排在佇列後方也立刻先抓）
      if (WARMED[src] === 1) {
        var qi = warmQ.indexOf(src);
        if (qi >= 0) warmQ.splice(qi, 1);
      }
      startWarm(src);
    } else if (!WARMED[src]) {
      WARMED[src] = 1;
      warmQ.push(src);
      pumpWarm();
    }
  }
  UI.preloadArt = function () {
    if (UI._preloaded || S.SINGLE) return;   // 離線單檔版：素材都已經在檔案裡，不用預先讀
    UI._preloaded = true;
    var uiUrls = ['btn_gold', 'btn_red', 'btn_blue', 'btn_green', 'btn_purple', 'btn_brown', 'mark_lock', 'mark_see', 'mark_tiger', 'flag_jun', 'flag_qian', 'flag_te', 'panel_me',
      'emblem_jun', 'emblem_qian', 'emblem_te', 'divider_wave', 'agent-01', 'agent-02', 'agent-03', 'agent-04', 'agent-05', 'agent-06']
      .map(function (n) { return 'assets/ui/' + n + '.webp'; }).concat(['assets/cards/back.webp', 'assets/roles/back.webp']);
    uiUrls.forEach(function (u) { warmImg(u, false); });
    // 牌面不可懶載入：開機立即平行預載＋解碼全部 87 張卡面與 25 位角色圖，避免抽牌時才載入
    var cards = S.Cards || [];
    for (var i = 0; i < cards.length; i++) warmImg('assets/cards/full/' + pad(cards[i].id) + '.webp', false);
    var roles = S.Roles || [];
    for (var r = 0; r < roles.length; r++) {
      var rImg = S.R && S.R.img ? S.R.img(roles[r].id) : null;
      if (rImg) warmImg(rImg, false);
    }
  };
  UI.preloadMatchArt = function (g) {
    if (S.SINGLE || !g) return;
    var seenRoles = {};
    g.players.forEach(function (p) {
      if (p.role && !seenRoles[p.role] && S.R && S.R.img(p.role)) {
        seenRoles[p.role] = 1;
        warmImg(S.R.img(p.role), true);
      }
    });
    var me = g.players[UI.me];
    if (me && me.hand) me.hand.forEach(function (c) { warmImg('assets/cards/full/' + pad(c.id) + '.webp', true); });
    if (g.deck) {
      for (var i = g.deck.length - 1, lim = Math.max(0, g.deck.length - 16); i >= lim; i--) {
        warmImg('assets/cards/full/' + pad(g.deck[i].id) + '.webp', true);
      }
    }
  };
  // 開場的身分橫幅動畫（只給玩家自己看；電腦本來就只知道自己的身分，這只是畫面）。
  // auto＝6.5 秒後自動關閉；點一下也可以提早關。點自己玩家欄的徽章可以再看一次（不自動關）。
  UI.showIdentity = function (id, auto) {
    return new Promise(function (resolve) {
      var o = $('idintro'), closed = false, t0 = Date.now(), url = S.asset('assets/ui/banner_' + id + '.webp');
      var art = BAN[id]
        ? '<div class="ib-wrap"><img class="ib-img" src="' + url + '" alt="' + S.CAMP[id] + '"><div class="ib-shine" style="-webkit-mask-image:url(' + url + ');mask-image:url(' + url + ')"></div></div>'
        : '<div class="ib-wrap ib-plain">' + UI.badge(id, 'huge') + '<div class="ib-name camp-' + id + '">你的陣營：' + S.CAMP[id] + '</div></div>';
      o.className = 'ib-' + id + (auto === false ? ' replay' : '');
      o.innerHTML = '<div class="ib-flash"></div>' + art + '<div class="ib-win camp-' + id + '">' + WIN_TEXT[id] + '</div>' +
        '<div class="ib-sub">存有三張黑情報（假情報）就死亡；只剩一個人存活時，他單獨獲勝。身分只有你自己知道。</div>' +
        '<div class="ib-hint">點一下繼續</div>' + (auto === false ? '' : '<div class="ib-bar"><i></i></div>');
      function close() {
        if (closed) return; closed = true;
        o.classList.add('out');
        setTimeout(function () { o.className = 'hidden'; o.innerHTML = ''; o.onclick = null; resolve(); }, 420);
      }
      o.onclick = function () { if (Date.now() - t0 > 500) close(); };
      if (auto !== false) setTimeout(close, Math.round(6500 * Math.max(0.05, UI.fx)));
    });
  };
  UI.badge = function (id, cls) {
    if (EMB[id]) return '<span class="emblem ' + (cls || '') + '" style="background-image:url(' + S.asset('assets/ui/emblem_' + id + '.webp') + ')" title="' + S.CAMP[id] + '"></span>';
    return '<span class="idbadge ' + id + ' ' + (cls || '') + '" title="' + S.CAMP[id] + '">' + S.CAMP[id].charAt(0) + '</span>';
  };
  var WIN_SHORT = { jun: '目標：湊滿三張藍情報', qian: '目標：湊滿三張紅情報', te: '目標：完成機密任務' };
  var WIN_TEXT = {
    jun: '勝利條件：軍情陣營有一個人存有三張藍情報，全體軍情獲勝',
    qian: '勝利條件：潛伏陣營有一個人存有三張紅情報，全體潛伏獲勝',
    te: '勝利條件：完成你的機密任務，或存有六張真情報'
  };
  // 其他玩家：頭像＋一列數字＋情報格。自己（下方）：左邊頭像，右邊身分、四格數字、情報格
  UI.buildFrames = function () {
    var g = UI.game;
    $('seats').innerHTML = ''; $('me').innerHTML = ''; UI.frames = {};
    UI._framesGen = (UI._framesGen || 0) + 1;
    UI._layoutDirty = true;
    UI._lastLayoutKey = '';
    UI._invRects();
    var tbEl = $('table'), hEl = $('hand');
    if (tbEl) tbEl._staticRect = true;
    if (hEl) hEl._staticRect = true;
    g.players.forEach(function (p) {
      var f = el('div', 'pf' + (p.seat === UI.me ? ' mine' : '')), mine = p.seat === UI.me;
      var over = '<div class="pclues"></div><div class="ptags"></div><div class="pmarks"></div><div class="psay"></div>';
      var av = mine ? '<div class="av"><div class="sil">' + SIL + '</div>' + over + '</div><div class="nm"></div><div class="seatno"></div>'
        : '<div class="phead"><span class="seatno"></span><span class="nm"></span><span class="idb"></span></div><div class="av"><div class="sil">' + SIL + '</div>' + over + '<div class="pcu"></div></div>';
      function tile(cls, label, title) { return '<div class="st ' + cls + '" title="' + title + '">' + (mine ? '<small>' + label + '</small>' : '') + '<b></b></div>'; }
      var stats = '<div class="stats">' + tile('hand', '手牌', '手牌數') + tile('r', '紅情報', '紅色（潛伏）情報') + tile('b', '藍情報', '藍色（軍情）情報') + tile('k', '黑情報', '假情報：三張就死亡') +
        (mine ? '' : '<div class="st guess" title="陣營筆記：點一下選擇你的猜測"></div>') + '</div>';
      if (mine) {   // 自己的玩家欄：使用者提供的素材（assets/ui/panel_me.webp），資料疊在對應位置上
        var myTile = function (cls, title) { return '<div class="st ' + cls + '" title="' + title + '"><b></b></div>'; };
        f.innerHTML = '<div class="me-art"></div><div class="idb me-flag" title="點一下再看一次你的身分"></div>' + av +
          '<div class="me-status"><i></i><span></span></div><div class="stats">' + myTile('hand', '手牌數') + myTile('r', '紅色（潛伏）情報，雙色也算') + myTile('b', '藍色（軍情）情報，雙色也算') +
          myTile('k', '假情報：三張就死亡') + '<div class="st mynote-tile" title="陣營機率提示"></div></div><button type="button" class="me-hint-btn" title="陣營機率提示（點擊查看各玩家陣營機率）" aria-label="陣營機率提示"></button><div class="me-note"></div><div class="slots me-slots"></div>' + SENDMARK + '<div class="pcu"></div>';
      } else f.innerHTML = '<div class="turnring"></div>' + av + stats + '<div class="slots"></div>' + SENDMARK;
      var sil = f.querySelector('.sil');
      if (sil) sil.style.filter = 'hue-rotate(' + (p.seat * 47) + 'deg)';
      var stHand = f.querySelector('.st.hand'), stR = f.querySelector('.st.r'), stB = f.querySelector('.st.b'), stK = f.querySelector('.st.k');
      var avEl = f.querySelector('.av'), statsEl = f.querySelector('.stats'), msEl = mine ? f.querySelector('.me-status') : null;
      f._e = {
        nm: f.querySelector('.nm'),
        sn: f.querySelector('.seatno'),
        idb: f.querySelector('.idb'),
        av: avEl,
        stats: statsEl,
        mt: f.querySelector('.metitle'),
        stHand: stHand, stHandB: stHand && (stHand.querySelector('b') || stHand),
        stR: stR, stRB: stR && (stR.querySelector('b') || stR),
        stB: stB, stBB: stB && (stB.querySelector('b') || stB),
        stK: stK, stKB: stK && (stK.querySelector('b') || stK),
        stGuess: mine ? null : f.querySelector('.st.guess'),
        slots: mine ? null : f.querySelector('.slots'),
        meStatus: msEl,
        meStatusSp: msEl ? msEl.querySelector('span') : null,
        mynoteTile: mine ? f.querySelector('.mynote-tile') : null,
        meNote: mine ? f.querySelector('.me-note') : null,
        meSlots: mine ? f.querySelector('.me-slots') : null,
        pclues: f.querySelector('.pclues'),
        ptags: f.querySelector('.ptags'),
        psay: f.querySelector('.psay'),
        pcu: f.querySelector('.pcu'),
        pmarks: f.querySelector('.pmarks'),
        rb: null, gb: null, pwhy: null, prels: null, lockMark: null
      };
      f._staticRect = true;
      if (avEl) avEl._staticRect = true;
      if (statsEl) statsEl._staticRect = true;
      f.addEventListener('click', function (ev) { UI.onFrameClick(p.seat, ev); });
      UI.frames[p.seat] = f;
      (mine ? $('me') : $('seats')).appendChild(f);
    });
  };
  // 座位排法（逆時針行動）：下家（右手邊）在右側最下面，往上、再沿上排由右往左、最後左側由上往下（上家在左下）。
  // 每邊放幾個：[右側, 上排, 左側]。最多 8 人局＝7 個對手。對手 5 個以內用大一號的玩家框（.roomy）。
  var SIDES = { 1: [0, 1, 0], 2: [0, 2, 0], 3: [1, 1, 1], 4: [1, 2, 1], 5: [1, 3, 1], 6: [2, 2, 2], 7: [2, 3, 2] };
  UI.center = null;
  UI.layoutSeats = function (force) {
    var g = UI.game; if (!g) return;
    if (!force && !UI._layoutDirty && UI._lastLayoutKey) return;
    var n = g.players.length, others = [], i;
    for (i = 1; i < n; i++) others.push((UI.me + i) % n);
    var k = others.length, seats = $('seats');
    var sCls = 'k' + k + (k <= 5 ? ' roomy' : '');
    if (seats.className !== sCls) seats.className = sCls;
    if (!k) { UI._layoutDirty = false; return; }
    if (force) UI._invRects();
    var tb = $('table'), W = tb.clientWidth, H = tb.clientHeight - phaseH();
    var f0 = UI.frames[others[0]], fw = f0.offsetWidth, fh = f0.offsetHeight;
    var sf = V.safe || { t: 0, r: 0, b: 0, l: 0 };
    var sl = sf.l || 0, sr = $('game').classList.contains('side-off') ? (sf.r || 0) : 0, st = V.mob ? (sf.t || 0) : 0;
    var key = (UI._framesGen || 0) + '|' + k + '|' + UI.me + '|' + (V.mob ? 1 : 0) + '|' + W + '|' + H + '|' + fw + '|' + fh + '|' + sl + ',' + sr + ',' + st;
    UI._layoutDirty = false;
    if (key === UI._lastLayoutKey) return;
    UI._lastLayoutKey = key;
    UI._layoutGen = (UI._layoutGen || 0) + 1;
    UI._invRects();
    var m = V.mob ? 10 : 12, gap = V.mob ? 10 : 14, aisle = V.mob ? 16 : 22;
    var c = SIDES[k] || SIDES[7], R = c[0], T = c[1], L = c[2], pos = [];
    function col(cnt, x) {   // 由下往上
      if (cnt === 1) return [{ x: x, y: Math.max(st + m, st + (H - st - fh) / 2) }];
      if (cnt === 2) return [{ x: x, y: H - m - fh }, { x: x, y: Math.max(st + m, H - m - 2 * fh - gap) }];
      return [];
    }
    pos = pos.concat(col(R, W - sr - m - fw));
    var x0 = L ? sl + m + fw + aisle : sl + m, x1 = R ? W - sr - m - fw - aisle : W - sr - m;
    for (i = T - 1; i >= 0; i--) pos.push({ x: x0 + (x1 - x0) * (i + 0.5) / T - fw / 2, y: st + m });
    pos = pos.concat(col(L, sl + m).reverse());
    others.forEach(function (seat, j) {
      var f = UI.frames[seat], p = pos[j] || pos[pos.length - 1];
      f.style.right = ''; f.style.left = Math.round(p.x) + 'px'; f.style.top = Math.round(p.y) + 'px';
    });
    // 中央空區（表格座標）：使用中的牌、訊息框、提示都放在這裡
    var cx0 = L ? sl + m + fw : sl, cx1 = R ? W - sr - m - fw : W - sr, cy0 = T ? st + m + fh : st, cy1 = H;
    UI.center = { x0: cx0, x1: cx1, y0: cy0, y1: cy1 };
    var mid = (cx0 + cx1) / 2;
    $('played').style.left = mid + 'px'; $('played').style.top = ((cy0 + cy1 - (V.mob ? 48 : 70)) / 2) + 'px';   // 上排與下方提示之間的正中（手機版提示只有一行）
    $('toast').style.left = mid + 'px'; $('toast').style.top = (cy0 + (cy1 - cy0) * 0.3) + 'px'; $('toast').style.maxWidth = Math.max(420, cx1 - cx0 - 20) + 'px';
    $('prompt').style.left = mid + 'px'; $('prompt').style.maxWidth = Math.max(420, cx1 - cx0 - 24) + 'px';
    $('gridpick').style.left = mid + 'px';
    var sfEl = UI.feedEl(); sfEl.style.left = mid + 'px'; sfEl.style.top = (cy0 + 8) + 'px'; sfEl.style.maxWidth = Math.max(420, cx1 - cx0 - 40) + 'px';
  };
  UI.updateFrame = function (p) {
    var g = UI.game, f = UI.frames[p.seat], fe = f._e, c = g.counts(p), mine = p.seat === UI.me, over = !!g.result;
    var overVis = over && (!UI._revealMask || !!UI._revealMask[p.seat]);
    f.classList.toggle('turn', !!g.turn && g.turn.seat === p.seat && !over);
    f.classList.toggle('dead', !p.alive);
    f.classList.toggle('holder', !!(g.transit && g.transit.card && g.transit.holder === p.seat) && !over);
    f.classList.toggle('sender', !!g.transit && g.transit.sender === p.seat && !over);
    f.classList.toggle('pickable', !!UI.tgt && UI.tgt.seats.indexOf(p.seat) >= 0);
    f.classList.toggle('winner', over && !UI._revealMask && g.result.winners.indexOf(p.seat) >= 0);
    var nmEl = fe.nm;
    if (nmEl.textContent !== p.name) nmEl.textContent = p.name;
    var snEl = fe.sn, snTxt = (p.seat + 1) + ' 號';
    if (snEl.textContent !== snTxt) snEl.textContent = snTxt;
    var show = mine || p.revealed || overVis;
    var idb = fe.idb, idK = mine ? 'M:' + p.identity : (show ? 'S:' + p.identity + ':' + (EMB[p.identity] ? 1 : 0) : '');
    if (idb.dataset.k !== idK) {
      idb.dataset.k = idK;
      idb.innerHTML = mine ? '<img src="' + S.asset('assets/ui/flag_' + p.identity + '.webp') + '" alt="' + S.CAMP[p.identity] + '">' : (show ? UI.badge(p.identity) : '');
    }
    UI.renderRole(f, p);
    if (mine) UI.renderMine(f, p, c);
    var mt = fe.mt;
    if (mt && mt.dataset.k !== p.identity) {
      mt.dataset.k = p.identity;
      mt.innerHTML = '<b class="camp-' + p.identity + '">' + S.CAMP[p.identity] + '</b><small class="camp-' + p.identity + '">' + WIN_SHORT[p.identity] + '</small>';
    }
    var sH = String(p.hand.length), sR = String(c.red + c.dual), sB = String(c.blue + c.dual), sK = String(c.black);
    if (fe.stHandB.textContent !== sH) fe.stHandB.textContent = sH;
    if (fe.stRB.textContent !== sR) fe.stRB.textContent = sR;
    if (fe.stBB.textContent !== sB) fe.stBB.textContent = sB;
    if (fe.stKB.textContent !== sK) fe.stKB.textContent = sK;
    fe.stK.classList.toggle('warn', c.black >= 2 && p.alive);
    if (mine) {
      var lockedK = 0;
      for (var li = 0; li < p.intel.length; li++) if (p.intel[li].color === 'black' && p.intel[li].lock) lockedK++;
      fe.stK.classList.toggle('has-lock', lockedK > 0);
      fe.stK.classList.toggle('all-lock', c.black > 0 && lockedK === c.black);
      var kTitle = lockedK > 0
        ? '假情報：三張就死亡（其中 ' + lockedK + ' 張已加密，無法燒毀）'
        : '假情報：三張就死亡';
      if (fe.stK.title !== kTitle) fe.stK.title = kTitle;
    }
    var gs = fe.stGuess, known = g.know[UI.me] && g.know[UI.me].ident[p.seat];
    if (gs) {   // 陣營筆記：有軍徽圖就顯示軍徽
      var gv = show ? p.identity : (known || UI.guess[p.seat] || '');
      var gK = gv + '|' + (gv && EMB[gv] && !V.mob ? 1 : 0);
      if (gs.dataset.k !== gK) {
        gs.dataset.k = gK;
        gs.innerHTML = gv ? (EMB[gv] && !V.mob ? UI.badge(gv, 'tiny') : S.CAMP[gv].charAt(0)) : '?';   // 手機版寫字：軍徽太小，軍情和特工難分
      }
      var gCls = 'st guess' + (gv ? ' ' + gv : '') + (show || known ? ' sure' : '');
      if (gs.className !== gCls) gs.className = gCls;
    }
    // 情報格：紅三格、藍三格、黑三格（雙色有才顯示）；紅、藍、雙色超過三張時顯示成「口×張數」
    if (mine) { UI.renderMySlots(f, p); return UI.finishFrame(f, p, over); }
    var sl = fe.slots, slK = p.intel.map(function (x) { return x.id + (x.lock ? 'L' : ''); }).join(',');
    if (sl.dataset.k !== slK) {
      sl.dataset.k = slK;
      var by = { red: [], blue: [], dual: [], black: [] };
      sl.innerHTML = '';
      p.intel.forEach(function (x) { by[x.color].push(x); });
      var hasDual = by.dual.length > 0;
      if (sl._hasDual !== undefined && sl._hasDual !== hasDual) UI._layoutDirty = true;
      sl._hasDual = hasDual;
      function chipOf(x, color) {
        var ch = el('div', 'chip ' + (x ? x.color + (x.lock ? ' lock' : '') : 'empty ' + color));
        if (x) { ch.dataset.tip = 'c' + x.id; ch.dataset.cid = x.id; }
        return ch;
      }
      function group(color, min) {
        var cards = by[color], gEl = el('div', 'sg ' + color), i;
        if (color !== 'black' && cards.length > 3) {
          gEl.appendChild(chipOf(cards[cards.length - 1], color));
          var mult = el('span', 'mult', '×' + cards.length);
          mult.title = cards.map(function (x) { return S.NAMES[x.name]; }).join('、');
          gEl.appendChild(mult);
        } else for (i = 0; i < Math.max(min, cards.length); i++) gEl.appendChild(chipOf(cards[i], color));
        sl.appendChild(gEl);
      }
      group('red', 3); if (hasDual) group('dual', 0); group('blue', 3); group('black', 3);
    }
    UI.finishFrame(f, p, over);
  };
  UI.finishFrame = function (f, p, over) {
    var g = UI.game, fe = f._e;
    var cl = UI.clues[p.seat] || [], pc = fe.pclues;
    var clTail = cl.slice(-3);
    var clK = cl.length + '|' + clTail.map(function (c) { return c.key + ':' + (c.cls || '') + ':' + (c.ems ? c.ems.map(function (k) { return EMB[k] ? 1 : 0; }).join('') : ''); }).join(';');
    if (pc.dataset.k !== clK) {
      pc.dataset.k = clK;
      pc.innerHTML = clTail.map(function (c) {
        return '<div class="clue ' + (c.cls || '') + '">' + esc(c.text) + (c.ems ? c.ems.map(function (k) { return UI.badge(k, 'clu'); }).join('') : '') + '</div>';
      }).join('');
      pc.title = cl.map(function (c) { return c.text; }).join('\n');
    }
    var tg = UI.tags[p.seat], sy = UI.says[p.seat];
    var tgH = tg && !over ? '<span class="ptag ' + tg.cls + '">' + esc(tg.text) + '</span>' : '', tgE = fe.ptags;
    if (tgE.dataset.k !== tgH) { tgE.dataset.k = tgH; tgE.innerHTML = tgH; }
    // 喊話框：同一句話只跳出一次、停 5 秒（使用者 2026-11-26：對話框不要跳幾次）
    var syH = sy && !over ? '<div class="saybox">' + esc(sy) + '</div>' : '', syE = fe.psay;
    if (syE.dataset.k !== syH) { syE.dataset.k = syH; syE.innerHTML = syH; }
    // 正在使用的牌：出牌者標「出牌」、對象標「目標」，框也用那張牌的指示線顏色描邊（牌結算完就收掉）
    var cu = fe.pcu, cub = [], isFrom = false, isTo = false, cuCol = null, mine = p.seat === UI.me;
    if (!over) Object.keys(UI.cu).forEach(function (id) {
      var x = UI.cu[id];
      if (x.from === p.seat) { isFrom = true; cuCol = cuCol || x.col; cub.push('<span class="cub from" style="--cu:' + x.col + '">' + (mine ? '你出牌【' + x.name + '】' : '出牌') + '</span>'); }
      if (x.to === p.seat || x.to2 === p.seat) { isTo = true; cuCol = x.col; cub.push('<span class="cub to" style="--cu:' + x.col + '"><i>◎</i>' + (mine ? '你是目標【' + x.name + '】' : '目標') + '</span>'); }
    });
    var cuHtml = cub.slice(-2).join('');
    if (cu.dataset.k !== cuHtml) { cu.dataset.k = cuHtml; cu.innerHTML = cuHtml; }   // 內容沒變就不重畫（免得出現動畫一直重播）
    f.classList.toggle('cu-from', isFrom); f.classList.toggle('cu-to', isTo);
    if (cuCol && f.dataset.cuCol !== cuCol) { f.dataset.cuCol = cuCol; f.style.setProperty('--cu', cuCol); }
    renderLinks(f, p);
    var wy = UI.tgt && UI.tgtWhy ? UI.tgtWhy[p.seat] || '' : '', pw = fe.pwhy;
    if (wy && !pw) { pw = el('div', 'pwhy'); (fe.av || f).appendChild(pw); fe.pwhy = pw; }
    if (pw) { if (pw.textContent !== wy) pw.textContent = wy; pw.classList.toggle('hidden', !wy); }
    f.classList.toggle('nopick', !!wy);
    var pm = fe.pmarks, lk = fe.lockMark, locked = !!g.turn && g.turn.locked.has(p.seat) && p.alive && !over;
    if (locked && !lk) { lk = el('div', 'mark lock', '鎖'); pm.insertBefore(lk, pm.firstChild); fe.lockMark = lk; }
    else if (!locked && lk) { pm.removeChild(lk); fe.lockMark = null; }
  };
  // 僱傭關係（公開資訊）：雇主與職業殺手的頭像都橫過一條鎖鏈，左邊掛印記「主」／「僱」
  function renderLinks(f, p) {
    var fe = f._e, av = fe ? fe.av : f.querySelector('.av'); if (!av) return;
    var rl = (UI.links || []).filter(function (l) { return l.a === p.seat || l.b === p.seat; });
    var key = rl.map(function (l) { return l.kind + l.a + '-' + l.b; }).join('|'), box = fe ? fe.prels : av.querySelector('.prels');
    if ((box ? box.dataset.k : '') === key) return;
    if (box) { box.parentNode.removeChild(box); if (fe) fe.prels = null; }
    if (!key) return;
    var who = function (s) { return s === UI.me ? '你' : N(s); }, h = '';
    rl.forEach(function (l) {
      h += '<div class="pchain k-' + l.kind + '"></div>';
      if (l.kind === 'nemesis') {   // 危機關係：禮服蒙面掛「仇」、被指定的仇敵掛「敵」
        if (l.a === p.seat) h += '<div class="prel grudge" title="禮服蒙面：仇敵是 ' + esc(who(l.b)) + '（危機關係：他每收到一張假情報，可以抽兩張牌）">仇</div>';
        else h += '<div class="prel foe" title="仇敵：被 ' + esc(who(l.a)) + ' 指定（危機關係：你每收到一張假情報，他可以抽兩張牌）">敵</div>';
      } else if (l.a === p.seat) h += '<div class="prel hired" title="職業殺手：雇主是 ' + esc(who(l.b)) + '（僱傭關係）">僱</div>';
      else h += '<div class="prel boss" title="雇主：被 ' + esc(who(l.a)) + ' 指定（僱傭關係）">主</div>';
    });
    box = el('div', 'prels', h); box.dataset.k = key; av.appendChild(box);
    if (fe) fe.prels = box;
  }
  // 自己玩家欄的文字：名字、狀態、陣營目標與進度、雙色數
  var GOAL = { jun: '湊滿三張藍情報', qian: '湊滿三張紅情報', te: '完成機密任務' };
  // 自己玩家欄用的任務文字：致命香水寫成「絕密任務（角色）：任務」，比結算表的寫法短
  function misShort(p) {
    if (p.role === 'xiangshui') return coverOk(p) ? '絕密任務（' + S.RoleById[p.flags.covered].name + '）：' + S.R.missionPlain(p.flags.covered) : '絕密任務（還沒揭曉）';
    return p.role ? S.R.missionText(p) : '';
  }
  // 自己的致命香水：抽到的角色要等絕密任務框按「知道了」之後才在玩家欄、攻略顯示（使用者 2026-11-29：「底下會提前劇透，不要劇透」）
  function coverOk(p) { return !!p.flags.covered && (p.seat !== UI.me || !!UI.coverSeen); }
  UI.coverOk = coverOk;
  UI.renderMine = function (f, p, c) {
    var fe = f._e, ms = fe.meStatus;
    var msCls = 'me-status' + (!p.alive ? ' dead' : (p.revealed ? ' revealed' : ''));
    var msTxt = !p.alive ? '狀態：陣亡' : (p.revealed ? '身分已翻' : '狀態：正常');
    var msTitle = p.alive && p.revealed ? '你的身分牌已翻開公開（無法再次翻開）' : '';
    if (ms.className !== msCls) ms.className = msCls;
    if (ms.title !== msTitle) ms.title = msTitle;
    var msSp = fe.meStatusSp;
    if (msSp.textContent !== msTxt) msSp.textContent = msTxt;
    var mtTile = fe.mynoteTile, mtK = p.identity + ':' + (EMB[p.identity] ? 1 : 0);
    if (mtTile.dataset.k !== mtK) { mtTile.dataset.k = mtK; mtTile.innerHTML = UI.badge(p.identity, 'tile'); }
    var g0 = UI.game, nt = fe.meNote;
    var warn = c.black >= 2 && p.alive ? '<div><span class="warnline">⚠ 再一張假情報就死亡</span></div>' : '';
    // 隱藏任務欄（使用者 2026-11-29）：「隱藏任務至少要能看完整一點，6 張真情報不一定要寫上去，教學有就可以了」「當我移到隱藏任務時就會顯示」
    // 「軍情與潛伏就自動暗掉，只有特工顯示」「致命香水如是軍情或潛伏，只顯示絕密任務的內容，不須寫軍情的勝法」「顯示一個框來展示隱藏任務的所有內容，太小字會讓眼力不好的看不到」
    // ——特工、致命香水：任務整句換行顯示、「！」接在句尾；滑鼠移上去（手機長按）跳出大字的任務框（data-tip M）。其他軍情、潛伏：欄位變暗。
    var ntDim = false, ntTip = 'M' + p.seat, ntHtml = '';
    if (!g0 || !g0.useRoles) {   // 沒有角色牌（新手玩法）：沒有隱藏任務，照舊寫陣營目標
      ntTip = '';
      ntHtml = '<div><b class="camp-' + p.identity + '">' + S.CAMP[p.identity] + '</b>・目標：' + GOAL[p.identity] + '</div>' + warn;
    } else if (p.identity === 'te' || p.role === 'xiangshui') {
      var gid = p.role === 'xiangshui' ? (coverOk(p) ? p.flags.covered : 'xiangshui') : p.role;   // 「！」看任務那個角色的攻略（香水看蓋著的那張；還沒揭曉時看香水自己）
      var mgInfo = gid && (UI.guideInfo ? UI.guideInfo(gid) : (S.Guide && S.Guide[gid]));
      var mg = mgInfo ? UI.guideBtn(gid, 'gb-mis', ' data-focus="mission"') : '';
      var mt = p.role ? misShort(p) : '（沒有角色）';
      var head = p.identity === 'te' ? '<b class="camp-te">特工</b>：' : '';
      ntHtml = '<div class="mis-line"><span class="mis' + (mt.length > 30 ? ' long' : '') + '">' + head + esc(mt) + mg + '</span></div>' + warn;
    } else {
      ntDim = true;
      ntHtml = '<div class="mis-none">隱藏任務：無</div>' + warn;
    }
    var ntK = (ntDim ? '1' : '0') + '|' + ntTip + '|' + ntHtml;
    if (nt.dataset.k !== ntK) {
      nt.dataset.k = ntK;
      nt.classList.toggle('dim', ntDim);
      if (ntTip) nt.dataset.tip = ntTip; else delete nt.dataset.tip;
      nt.removeAttribute('title');
      nt.innerHTML = ntHtml;
      if (UI.fitSoon) UI.fitSoon();
    }
  };
  // 隱藏任務框（data-tip 'M'＋座位，只給自己）：大字列出任務的全部內容
  UI.missionTipHTML = function (p) {
    if (!p || p.seat !== UI.me) return '';
    var g = UI.game, h, id = null, title, lines = [];
    if (p.identity !== 'te' && p.role !== 'xiangshui') {
      return '<div class="mt-body"><div class="tt">隱藏任務：無</div><div class="mt-main">你是<b class="camp-' + p.identity + '">' + S.CAMP[p.identity] + '</b>，沒有隱藏任務。</div>' +
        '<div class="mt-sub">勝利條件：' + GOAL[p.identity] + '。只有特工的角色牌任務、致命香水抽到的絕密任務才是隱藏任務。</div></div>';
    }
    if (p.role === 'xiangshui') {
      title = '絕密任務（只有你看得到）';
      if (coverOk(p)) id = p.flags.covered;
      lines.push(p.identity === 'te' ? '你是特工：照特工規則，完成就獲勝，和同時完成的特工一起贏。' : '完成就單獨獲勝；跟自己陣營的勝利同時達成時，陣營一起贏。');
      if (id && p.identity !== 'te' && (id === 'qibai' || id === 'yidianyuan')) lines.push('敵方陣營宣勝時你存有兩張同色，就攔下並單獨獲勝。');
    } else { title = '機密任務（特工的勝利條件）'; id = p.role; lines.push('完成就獲勝；和同時完成任務的特工一起贏。'); }
    if (p.identity === 'te') lines.push('另一個勝法：存有六張真情報（雙色只算一張）。');
    var art = id ? S.R.fullImg(id) : null;
    h = (art ? '<img src="' + art + '" alt="">' : '<div class="rtip-ph back">？</div>') + '<div class="mt-body"><div class="tt">' + title + '</div>';
    var gi = id && (UI.guideInfo ? UI.guideInfo(id) : (S.Guide && S.Guide[id]));
    if (!id) h += '<div class="mt-main">' + (p.flags.covered ? '還沒揭曉：看完絕密任務的說明框才會顯示。' : '開局會抽一張角色牌蓋著，它的任務就是你的絕密任務。') + '</div>';
    else {
      var r = S.RoleById[id];
      h += '<div class="mt-role">' + r.name + (gi ? '　難度 ' + UI.starsHTML(gi.stars) : '') + '</div><div class="mt-main">' + esc(S.R.missionPlain(id)) + '</div>';
      if (S.MISSION_DUAL[id]) h += '<div class="mt-sub">' + S.DUAL_NOTE + '。</div>';
      if (S.MISSION_PLAIN[id]) h += '<div class="mt-card">卡面：' + esc(r.mission) + '</div>';
    }
    h += lines.map(function (x) { return '<div class="mt-sub">' + x + '</div>'; }).join('');
    if (gi) h += '<div class="mt-sub gb-hint">點任務旁的黃色「！」看 ' + S.RoleById[id].name + ' 的攻略</div>';
    return h + '</div>';
  };
  // 自己的「已獲情報數」：紅 3 格、雙色 2 格、藍 3 格、黑 2 格；超過格數時最後一格寫 ×張數
  UI.renderMySlots = function (f, p) {
    var sl = (f._e && f._e.meSlots) || f.querySelector('.me-slots'), slK = p.intel.map(function (x) { return x.id + (x.lock ? 'L' : ''); }).join(',');
    if (sl.dataset.k === slK) return;
    sl.dataset.k = slK;
    var by = { red: [], blue: [], dual: [], black: [] };
    p.intel.forEach(function (x) { by[x.color].push(x); });
    var html = '';
    [['red', 3], ['dual', 2], ['blue', 3], ['black', 2]].forEach(function (g2) {
      var list = by[g2[0]], n = g2[1];
      for (var i = 0; i < n; i++) {
        var x = list[i], more = i === n - 1 && list.length > n;
        html += '<div class="ms ' + g2[0] + i + '">' + (x ? '<span class="chip ' + x.color + (x.lock ? ' lock' : '') + '" data-tip="c' + x.id + '" data-cid="' + x.id + '"></span>' : '') +
          (more ? '<b>×' + list.length + '</b>' : '') + '</div>';
      }
    });
    sl.innerHTML = html;
  };
  UI.renderFrames = function () { UI.game.players.forEach(UI.updateFrame); if (UI.refreshCampHint) UI.refreshCampHint(); };
  UI.onFrameClick = function (seat, ev) {
    var g = UI.game, chip = ev.target.closest ? ev.target.closest('.chip') : null;
    if (UI.suppressClick) return;
    if (seat === UI.me && !UI.tgt && ev.target.closest && ev.target.closest('.idb')) { UI.showIdentity(g.players[UI.me].identity, false); return; }
    if (seat === UI.me && !UI.tgt && ev.target.closest && ev.target.closest('.me-hint-btn, .mynote-tile')) {
      if (UI.toggleCampHint) UI.toggleCampHint(ev.target.closest('.me-hint-btn') || ev.target.closest('.mynote-tile'));
      return;
    }
    if (chip && UI.tgtIntel) {
      var id = +chip.dataset.cid, hit = null;
      UI.tgtIntel.list.forEach(function (o) { if (o.seat === seat && o.cardId === id) hit = o; });
      if (hit) { var cb = UI.tgtIntel.cb; UI.tgt = UI.tgtIntel = null; cb(hit); return; }
    }
    if (UI.tgt && UI.tgt.seats.indexOf(seat) >= 0) { var cb2 = UI.tgt.cb; UI.tgt = UI.tgtIntel = null; cb2(seat); return; }
    var gsEl = ev.target.closest ? ev.target.closest('.guess') : null;
    if (gsEl && !g.result) UI.openNote(seat, gsEl);   // 陣營筆記
  };

  // ---------- 手牌、按鈕、提示 ----------
  UI.renderHand = function (newIds) {
    var g = UI.game, p = g.players[UI.me], h = $('hand'), st = UI.handState;
    if (!h._delegated) {
      h._delegated = true;
      h.addEventListener('click', function (ev) {
        if (UI.suppressClick) return;
        var ce = ev.target.closest ? ev.target.closest('.card') : null;
        if (!ce || !h.contains(ce)) return;
        var curSt = UI.handState;
        if (ce._on && curSt && ce._st === curSt && curSt.click && ce._card) curSt.click(ce._card);
      });
    }
    if (!p.alive) {
      if (h._handKey !== 'DEAD') {
        h._handKey = 'DEAD'; h._handSt = null; h._nodes = null; h._idSig = ''; h._gapGen = -1; h._gapN = 0;
        h.innerHTML = '<div style="margin:auto;color:#93a3ad;font-size:1.3em">你已經死亡，觀戰中</div>';
        if (UI._tipT && !UI._tipT.isConnected) UI.hideTip();
      }
      return;
    }
    if (h._handKey === 'DEAD') { h.innerHTML = ''; h._nodes = {}; h._idSig = ''; h._gapGen = -1; h._gapN = 0; }
    var extra = st && st.allowIntel && g.useRoles && S.R.can(g, p, 'jiuji') ? p.intel.filter(function (c) { return c.color !== 'black' && !c.lock && st.enabled(c); }) : [];
    var cards = p.hand.concat(extra), parts = [], idList = [];
    for (var j = 0; j < cards.length; j++) {
      var cc = cards[j];
      idList.push(cc.id);
      parts.push(cc.id + (j >= p.hand.length ? 'I' : '') + (st ? (st.enabled(cc) ? '1' : '0') : '-') + (st && st.sel && st.sel.indexOf(cc.id) >= 0 ? 'S' : ''));
    }
    var lGen = UI._layoutGen || 0;
    var key = lGen + '|' + parts.join(',');
    if ((!newIds || !newIds.length) && h._handKey === key && h._handSt === st) return;
    h._handKey = key; h._handSt = st;
    var prevNodes = h._nodes || {}, nextNodes = {};
    for (var idx = 0; idx < cards.length; idx++) {
      var c = cards[idx], e = prevNodes[c.id];
      if (!e) { e = UI.cardEl(c); e.dataset.cid = c.id; }
      nextNodes[c.id] = e;
      var on = !!(st && st.enabled(c)), fromIntel = idx >= p.hand.length;
      e._card = c; e._on = on; e._st = st;
      if (e.style.visibility) e.style.visibility = '';
      if (fromIntel && !e._fiTag) { e.classList.add('fromintel'); e._fiTag = el('div', 'fi-tag', '情報'); e.appendChild(e._fiTag); }
      else if (!fromIntel && e._fiTag) { e.classList.remove('fromintel'); if (e._fiTag.parentNode) e._fiTag.parentNode.removeChild(e._fiTag); e._fiTag = null; }
      e.classList.toggle('on', !!st && on);
      e.classList.toggle('off', !!st && !on);
      e.classList.toggle('sel', !!(st && st.sel && st.sel.indexOf(c.id) >= 0));
      if (newIds && newIds.indexOf(c.id) >= 0) {
        e.classList.add('new');
        e.addEventListener('animationend', function (ev) { ev.currentTarget.classList.remove('new'); }, { once: true });
      }
    }
    var idSig = idList.join(','), orderChanged = idSig !== h._idSig;
    if (orderChanged) {
      for (var oldId in prevNodes) {
        if (!nextNodes[oldId] && prevNodes[oldId].parentNode === h) h.removeChild(prevNodes[oldId]);
      }
      for (var k = 0; k < cards.length; k++) {
        var node = nextNodes[cards[k].id], curAt = h.children[k];
        if (curAt !== node) h.insertBefore(node, curAt || null);
      }
    }
    h._nodes = nextNodes; h._idSig = idSig;
    if (UI._tipT && !UI._tipT.isConnected) UI.hideTip();   // 說明的那張牌被移除
    var n = h.children.length;
    if (orderChanged || h._gapGen !== lGen || h._gapN !== n) {
      h._gapGen = lGen; h._gapN = n;
      if (n >= 1 && h.children[0].style.marginLeft) h.children[0].style.marginLeft = '';
      if (n > 1) {
        if (h._dimGen !== lGen || !h._availW || !h._cardW) {
          h._dimGen = lGen;
          h._availW = $('handwrap').clientWidth;
          h._cardW = h.firstChild.offsetWidth;
        }
        var avail = h._availW, cw = h._cardW, gap = 10;
        if (n * cw + (n - 1) * gap > avail) gap = (avail - n * cw) / (n - 1);
        var gapPx = gap + 'px';
        for (var i = 1; i < n; i++) if (h.children[i].style.marginLeft !== gapPx) h.children[i].style.marginLeft = gapPx;
      }
    }
  };
  // 按鈕圖示（照使用者的按鈕參考圖）：進入情報傳遞 »、結束回合 ⇄、當情報傳出 ((•))、接收 ✓、響應 ⚡、使用 ⚙、拒收／不響應 ✕、強制接收 »、取消 ↶
  var ICONS = {
    chev2: '<path d="M5 6l6 6-6 6M12 6l6 6-6 6"/>', swap: '<path d="M4 8h14l-3.5-3.5M20 16H6l3.5 3.5"/>',
    cast: '<circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none"/><path d="M8.2 8.2a5.4 5.4 0 0 0 0 7.6M15.8 8.2a5.4 5.4 0 0 1 0 7.6M5.2 5.2a9.6 9.6 0 0 0 0 13.6M18.8 5.2a9.6 9.6 0 0 1 0 13.6"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7"/>', bolt: '<path d="M13.5 2.5L5.5 13.5h5.5l-1 8 8-11h-5.5z" fill="currentColor" stroke="none"/>',
    gear: '<circle cx="12" cy="12" r="3.3"/><path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.1 2.1M16.4 16.4l2.1 2.1M5.5 18.5l2.1-2.1M16.4 7.6l2.1-2.1"/>',
    x: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>', undo: '<path d="M9 5.5L4.5 10 9 14.5"/><path d="M4.5 10h9.5a5.5 5.5 0 0 1 0 11H11"/>'
  };
  function btnIcon(label) {
    var k = label === '進入情報傳遞' || label === '強制接收' ? 'chev2' : label === '結束回合' ? 'swap' : label === '當情報傳出' ? 'cast' : label === '接收' ? 'check'
      : label.indexOf('響應：') === 0 ? 'bolt' : label.indexOf('使用') === 0 ? 'gear' : (label === '拒收' || label === '不響應') ? 'x' : label === '取消' ? 'undo' : '';
    return k ? '<svg class="bi" viewBox="0 0 24 24">' + ICONS[k] + '</svg>' : '';
  }
  UI.btnIcon = btnIcon;
  UI.buttons = function (list) {
    var b = $('btns'); b.innerHTML = '';
    b.classList.toggle('many', list.length > 3);
    list.forEach(function (o) {
      var x = el('button', 'btn ' + (o.cls || ''), btnIcon(o.label) + '<span>' + o.label + '</span>');
      if (o.disabled) x.disabled = true;
      x.addEventListener('click', function () { if (!x.disabled) o.fn(); });
      b.appendChild(x);
    });
  };
  UI.prompt = function (html, mine) {
    var p = $('prompt');
    if (V.mob && html) html = String(html).replace(/<br\s*\/?>/gi, '　');   // 手機版牌桌中央矮：提示接成一行（放不下才自然換行），讓出空間給桌上的牌與指示線（2026-11-27）
    var h = html || '';
    if (p.dataset.k !== h) { p.dataset.k = h; p.innerHTML = h; }
    p.classList.toggle('mine', !!mine);
  };
  UI.renderDeck = function () {
    var g = UI.game, di = $('deckinfo');
    var dn = Math.max(0, g.discard.length - UI.pileHold);
    var k = g.deck.length + '|' + (g.deckOut ? 1 : 0) + '|' + dn + '|' + g.turnNo;
    if (di.dataset.k === k) return;
    di.dataset.k = k;
    di.innerHTML = '<span class="di-deck" title="牌庫：蓋著的牌，抽牌都從這裡抽">牌庫 <b>' + g.deck.length + '</b>' + (g.deckOut ? '<small>（抽光過）</small>' : '') + '</span>　' +
      '<span class="di-disc" title="棄牌堆：棄掉、用過的牌都是明牌（試探、秘密下達例外：蓋著移出遊戲）">棄牌 <b>' + dn + '</b></span>　第 <b>' + g.turnNo + '</b> 回合';
  };
  var PHASES = [['start', '回合開始'], ['draw', '抽牌'], ['main1', '出牌'], ['send', '情報傳出'], ['arrive', '情報到達'], ['accept', '情報接收'], ['end', '回合結束']];
  UI.renderPhase = function () {
    var g = UI.game, ph = g.turn ? g.turn.phase : '', elP = $('phases');
    var seat = g.turn && !g.result ? g.turn.seat : -1;
    var k = seat + '|' + ph;
    if (elP.dataset.k === k) return;
    elP.dataset.k = k;
    var who = seat >= 0 ? (seat === UI.me ? '<b>你</b>的回合' : '<b>' + esc(N(seat)) + '</b> 的回合') : '回合流程';
    elP.innerHTML = '<span class="pb-label' + (seat >= 0 ? ' who' : '') + '">' + who + '</span>' + PHASES.map(function (x) { return '<div class="' + (x[0] === ph ? 'on' : '') + '">' + x[1] + '</div>'; }).join('');
  };
  UI.renderAll = function (newIds) { UI.renderFrames(); UI.renderHand(newIds); UI.renderDeck(); UI.renderPhase(); };

  // ---------- 牌桌中央：使用中的牌、指示線 ----------
  var NS = 'http://www.w3.org/2000/svg';
  function lineLayer(id) {
    var svg = $('lines'), x = svg.querySelector('#' + id);
    if (!x) { x = document.createElementNS(NS, 'g'); x.id = id; svg.appendChild(x); }
    return x;
  }
  UI.clearPlayed = function () {
    if (UI._.sweepPlayed) UI._.sweepPlayed();
    $('played').innerHTML = ''; lineLayer('ln-use').innerHTML = ''; UI.playedMap = {}; UI.lineMap = {}; UI.cu = {};
    Array.prototype.slice.call($('fx').querySelectorAll('.blocker')).forEach(function (b) { b.parentNode.removeChild(b); });
  };
  UI.clearPath = function () { lineLayer('ln-path').innerHTML = ''; lineLayer('ln-start').innerHTML = ''; UI.pathPrev = null; UI.pathNote = null; };
  UI.addPlayedCards = function (cards, cap, secret) {
    var box = el('div', 'pc'), row = el('div'); row.style.cssText = 'display:flex;gap:6px';
    cards.forEach(function (c) { row.appendChild(UI.cardEl(c, 'mid', secret)); });
    box.appendChild(row); box.appendChild(el('div', 'cap', cap));
    var pl = $('played'); pl.appendChild(box);
    while (pl.children.length > 6) pl.removeChild(pl.firstChild);
    return box;
  };
  // 試探、秘密下達的牌面：打出時（還在等別人要不要識破）只有使用者看得到；被指定的人在開始結算時翻開給他看（使用者 2026-11-24、11-25）
  UI.revealPlayed = function (e) {
    var c = UI.playedMap[e.id];
    if (c && c.classList.contains('secret')) { c.classList.remove('secret'); c.dataset.tip = 'c' + e.card.id; }
  };
  function secretFor(e) { return !e.alt && (e.name === 'shitan' || e.name === 'mimi') && e.user !== UI.me; }
  function seatPt(seat) {
    if (seat === UI.me) {
      var tb = UI.sRect($('table')), me = UI.sRect(UI.frames[UI.me]);
      return { x: me.x + me.w * 0.55, y: tb.y + tb.h - phaseH() - 6, edge: true };
    }
    var fr = UI.frames[seat];
    return center((fr._e && fr._e.av) || fr.querySelector('.av'));
  }
  // 標籤放在線上不被玩家框、提示框、中央的牌蓋住的位置。pt(t)＝線上 t 處的點
  function freeAt(pt, lw, lh) {
    var blocks = [];
    Object.keys(UI.frames).forEach(function (k) { if (+k !== UI.me) blocks.push(UI.sRect(UI.frames[k])); });
    ['prompt', 'played', 'toast', 'transit'].forEach(function (id) { var e = $(id); if (e && e.offsetWidth && !e.classList.contains('hidden')) blocks.push(UI.sRect(e)); });
    var ts = [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74];
    for (var i = 0; i < ts.length; i++) {
      var m = pt(ts[i]), r = { x: m.x - lw / 2 - 4, y: m.y - lh / 2 - 4, w: lw + 8, h: lh + 8 };
      if (!blocks.some(function (b) { return r.x < b.x + b.w && b.x < r.x + r.w && r.y < b.y + b.h && b.y < r.y + r.h; })) return ts[i];
    }
    return 0.5;
  }
  // p 是玩家框裡的一點：沿 (ux, uy) 走到框外緣的距離。自己的玩家欄給的已經是邊上的點 → 0
  function frameExit(seat, p, ux, uy) {
    if (seat == null || seat === UI.me || !UI.frames[seat]) return 0;
    var r = UI.sRect(UI.frames[seat]);
    return Math.max(0, Math.min(Math.abs(ux) > 0.01 ? (ux > 0 ? r.x + r.w - p.x : p.x - r.x) / Math.abs(ux) : 1e9,
      Math.abs(uy) > 0.01 ? (uy > 0 ? r.y + r.h - p.y : p.y - r.y) / Math.abs(uy) : 1e9));
  }
  function tableMid() {
    var tr = UI.sRect($('table')), C = UI.center || { x0: 0, x1: tr.w, y0: 0, y1: tr.h };
    return { x: tr.x + (C.x0 + C.x1) / 2, y: tr.y + (C.y0 + C.y1) / 2 };
  }
  // 畫一條朝桌心彎的箭頭（a、b 是舞台座標）。o.from／o.to＝兩端的座位：線從框邊出發、箭頭停在框邊，
  // 不會被玩家框蓋住；相鄰的兩個框也會彎進桌面，看得出是誰對誰（使用者 2026-11-24：使用者與目標不明顯）。
  // 回傳 { g, mid, start }
  function curve(layer, a, b, label, col, o) {
    o = o || {};
    var s = V.mob ? 1.5 : 1, w = (o.width || 5.5) * s, ah = (o.ah || 26) * s, fs = 21 * s;
    var T = tableMid(), M = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    var vx = T.x - M.x, vy = T.y - M.y, vl = Math.hypot(vx, vy);
    var bulge = vl < 1 ? 0 : Math.min(vl * 0.9, Math.max(70, L * 0.2)) * 2;   // 控制點離中點的距離（弧頂約在它的一半）
    var C = { x: M.x + (vl < 1 ? 0 : vx / vl * bulge), y: M.y + (vl < 1 ? 0 : vy / vl * bulge) };
    function unit(p, q) { var dx = q.x - p.x, dy = q.y - p.y, l = Math.hypot(dx, dy) || 1; return { x: dx / l, y: dy / l, l: l }; }
    var u1 = unit(a, C), u2 = unit(b, C);
    var k1 = (a.edge ? 4 : frameExit(o.from, a, u1.x, u1.y) + 8) + (o.gap1 || 0), k2 = b.edge ? 2 : (o.to != null ? frameExit(o.to, b, u2.x, u2.y) + 8 : (o.pad2 || 0));
    k1 = Math.min(k1, u1.l * 0.85); k2 = Math.min(k2, u2.l * 0.85);
    var S = { x: a.x + u1.x * k1, y: a.y + u1.y * k1 }, E = { x: b.x + u2.x * k2, y: b.y + u2.y * k2 };
    function pt(t) { var r = 1 - t; return { x: r * r * S.x + 2 * r * t * C.x + t * t * E.x, y: r * r * S.y + 2 * r * t * C.y + t * t * E.y }; }
    var ue = unit(C, E), ang = Math.atan2(ue.y, ue.x), E2 = { x: E.x - ue.x * ah * 0.6, y: E.y - ue.y * ah * 0.6 };
    var q1 = (E.x - ah * Math.cos(ang - 0.42)) + ',' + (E.y - ah * Math.sin(ang - 0.42)), q2 = (E.x - ah * Math.cos(ang + 0.42)) + ',' + (E.y - ah * Math.sin(ang + 0.42));
    var d = 'M' + S.x + ' ' + S.y + ' Q' + C.x + ' ' + C.y + ' ' + E2.x + ' ' + E2.y;
    var h = (o.glow === false ? '' : '<path d="' + d + '" fill="none" stroke="' + col + '" stroke-width="' + (w + 10 * s) + '" stroke-linecap="round" opacity=".2"/>') +
      '<path d="' + d + '" fill="none" stroke="#000" stroke-width="' + (w + 3 * s) + '" stroke-linecap="round" opacity=".5"/>' +
      '<path d="' + d + '" fill="none" stroke="' + col + '" stroke-width="' + w + '" stroke-linecap="round" opacity=".95"' + (o.dash === false ? '' : ' stroke-dasharray="' + (w * 3) + ' ' + (w * 1.8) + '"') + '/>' +
      '<polygon points="' + E.x + ',' + E.y + ' ' + q1 + ' ' + q2 + '" fill="' + col + '" stroke="#000" stroke-width="' + (2 * s) + '" stroke-linejoin="round"/>';
    if (label) {
      var lw = label.length * (fs + 2) + 20 * s, lh = fs + 13 * s, m = pt(o.at || freeAt(pt, lw, lh));
      h += '<rect x="' + (m.x - lw / 2) + '" y="' + (m.y - lh / 2) + '" width="' + lw + '" height="' + lh + '" rx="' + (9 * s) + '" fill="#0b0f12" fill-opacity=".9" stroke="' + col + '" stroke-width="' + (2 * s) + '"/>' +
        '<text x="' + m.x + '" y="' + (m.y + fs * 0.36) + '" text-anchor="middle" font-size="' + fs + '" font-weight="900" fill="' + col + '">' + label + '</text>';
    }
    var gEl = document.createElementNS(NS, 'g');
    gEl.innerHTML = h; layer.appendChild(gEl);
    return { g: gEl, mid: pt(0.5), start: S };
  }
  // 情報路線的起點：傳出者那一端放一個紅底信封（跟框上的「傳出者」章同一個圖示），之後的路段變淡時它不變淡
  function pathStart(pt) {
    var s = V.mob ? 1.5 : 1, r = 17 * s, gEl = document.createElementNS(NS, 'g');
    gEl.setAttribute('class', 'path-start');
    gEl.innerHTML = '<circle cx="' + pt.x + '" cy="' + pt.y + '" r="' + (r + 5) + '" fill="#b3261e" fill-opacity=".28"/>' +
      '<circle cx="' + pt.x + '" cy="' + pt.y + '" r="' + r + '" fill="#a3211a" stroke="#ffd98a" stroke-width="' + (2.5 * s) + '"/>' +
      '<g transform="translate(' + (pt.x - 11 * s) + ',' + (pt.y - 8 * s) + ') scale(' + (0.85 * s) + ')">' + ENVELOPE.replace(/^<svg[^>]*>|<\/svg>$/g, '') + '</g>';
    lineLayer('ln-start').appendChild(gEl);
  }
  // 使用卡牌的指示線：from＝出牌者座位；to＝對象的座位，或舞台上的一個點
  UI.drawLine = function (id, from, to, label, color) {
    var old = UI.lineMap[id]; if (old && old.g.parentNode) old.g.parentNode.removeChild(old.g);
    var seat = typeof to === 'number';
    UI.lineMap[id] = curve(lineLayer('ln-use'), seatPt(from), seat ? seatPt(to) : to, label, color || '#ffd76a', { from: from, to: seat ? to : null, pad2: seat ? 0 : 54 });
  };
  // 情報的路線：從上一個拿到的人畫到 to；舊的路段變淡。第一段的起點（傳出者框邊）放信封
  UI.pathSeg = function (to, label, col) {
    var t = UI.game.transit; if (!t) return;
    var from = UI.pathPrev == null ? t.sender : UI.pathPrev, layer = lineLayer('ln-path');
    Array.prototype.forEach.call(layer.children, function (x) { x.setAttribute('opacity', '.35'); });
    if (from !== to) {
      var first = from === t.sender && !lineLayer('ln-start').firstChild;
      var seg = curve(layer, seatPt(from), seatPt(to), label, col || '#7fe3ff', { from: from, to: to, dash: false, width: 4.5, glow: false, at: 0.5, gap1: first ? (V.mob ? 1.5 : 1) * 17 : 0 });
      if (first) pathStart(seg.start);
    }
    UI.pathPrev = to;
  };
  var LINECOL = { suoding: '#ff5a4c', weixian: '#ff5a4c', zhuanyi: '#ff5a4c', jiehuo: '#ff8a3c', diaobao: '#ff8a3c', diaohu: '#4dea7f', shipo: '#c58bff', lijian: '#c58bff', shaohui: '#ffb14a', poyi: '#7fe3ff' };
  // 這張牌是對誰（或對什麼）用的
  function useObj(e, g) {
    var t = g.transit;
    switch (e.name) {
      case 'shipo': case 'lijian': return e.respondTo ? { seat: e.respondTo.user } : null;
      case 'shaohui': return e.intel ? { seat: e.intel.seat } : null;
      case 'jiehuo': case 'diaohu': return t && t.holder != null ? { seat: t.holder } : null;
      case 'diaobao': return t ? { seat: t.sender } : null;
      case 'poyi': return t && t.card ? { transit: true } : null;
    }
    return e.target != null ? { seat: e.target, seat2: e.target2 != null ? e.target2 : null } : null;
  }

  // ---------- 傳遞中的情報 ----------
  UI.spot = function (seat) {
    var tr = UI.sRect($('table'));
    if (seat === UI.me) { var C = UI.center || { x0: 0, y1: tr.h - 40 }; return { x: tr.x + C.x0 + 90, y: tr.y + C.y1 - 80 }; }
    var r = UI.sRect(UI.frames[seat]), cx = r.x + r.w / 2, cy = r.y + r.h / 2;
    var tx = tr.x + tr.w / 2, ty = tr.y + tr.h * 0.5, dx = tx - cx, dy = ty - cy, len = Math.sqrt(dx * dx + dy * dy) || 1;
    var ux = dx / len, uy = dy / len, t = Math.min(Math.abs(ux) > 0.01 ? (r.w / 2) / Math.abs(ux) : 1e9, Math.abs(uy) > 0.01 ? (r.h / 2) / Math.abs(uy) : 1e9);
    return { x: cx + ux * (t + 64), y: cy + uy * (t + 72) };
  };
  UI.transitEl = function () {
    var g = UI.game, t = g.transit, wrap = el('div');
    if (!t || !t.card) return wrap;
    var mode = S.MODE_TEXT[t.mode], c = t.card, card;
    if (t.faceUp) card = UI.cardEl(c, 'small');
    else {
      var seen = t.seen.has(UI.me);
      card = UI.backEl(mode, 'small', seen ? c : null, seen ? null : t.known[UI.me]);
    }
    wrap.appendChild(card);
    wrap.appendChild(el('div', 'tcap', N(t.sender) + ' 的' + mode + (t.faceUp ? '' : '（蓋著）')));
    return wrap;
  };
  UI.refreshTransit = function (seat) {
    var g = UI.game, t = g.transit, x = $('transit'), created = false;
    if (!t || !t.card) { UI.removeTransit(); return; }
    if (!x) {
      x = el('div'); x.id = 'transit'; created = true;
      var s0 = UI.spot(t.sender);
      x.style.transform = 'translate3d(' + s0.x + 'px,' + s0.y + 'px,0) translate(-50%,-50%)';
      $('fx').appendChild(x);
    }
    var tk = t.card.id + '|' + t.mode + '|' + t.sender + '|' + (t.faceUp ? 1 : 0) + '|' + (t.seen.has(UI.me) ? 1 : 0) + '|' + (t.known[UI.me] || '');
    if (x.dataset.k !== tk) { x.dataset.k = tk; x.innerHTML = ''; x.appendChild(UI.transitEl()); }
    if (seat != null) {
      var s = UI.spot(seat), tf = 'translate3d(' + s.x + 'px,' + s.y + 'px,0) translate(-50%,-50%)';
      if (x.style.transform !== tf) {
        if (created) void x.offsetWidth;
        x.style.transform = tf;
      }
    }
  };
  UI.removeTransit = function () { var x = $('transit'); if (x && x.parentNode) x.parentNode.removeChild(x); };


  // 內部共用介面：供 js/ui/fx-dialogs.js、controller.js、overlays.js 存取
  UI._ = {
    $: $, el: el, esc: esc, sleep: sleep, pad: pad, N: N, colorWord: colorWord,
    center: center, tagName: tagName, coverOk: coverOk,
    ENVELOPE: ENVELOPE, NS: NS, LINECOL: LINECOL, secretFor: secretFor, useObj: useObj
  };
})(FS);
