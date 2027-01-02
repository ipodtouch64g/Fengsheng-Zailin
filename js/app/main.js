// 風聲再臨 單機同人版：主選單、設定、音樂、開局。
var FS = globalThis.FS || (globalThis.FS = {});
(function (S) {
  'use strict';
  var UI = S.UI, V = window.FSView, Main = S.Main = { game: null };
  function $(id) { return document.getElementById(id); }
  var KEY = 'fs-html-settings';
  var set = { players: 5, markers: 1, roles: 1, agents: 1, start: 'random', speed: 1.3, vol: 0.5, voice: 0.8, voiceKeep: 0.8, ai: 'standard', mute: false, poyiMine: false, speedV2: false };   // voice＝語音音量（0＝關）
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* 不能存就算了 */ } }
  function load() {
    try { var o = JSON.parse(lsGet(KEY) || '{}'); for (var k in o) if (k in set) set[k] = o[k]; } catch (e) { /* 用預設值 */ }
    if (['novice', 'standard', 'expert'].indexOf(set.ai) < 0) set.ai = 'standard';
    // 舊存的設定還是舊預設 1 秒（多半沒動過）：一次改成新預設 1.3 秒；自己調過別的值就照舊
    if (!set.speedV2) { if (+set.speed === 1) set.speed = 1.3; set.speedV2 = true; save(); }
  }
  function save() { lsSet(KEY, JSON.stringify(set)); }

  var NOTE = { 3: '身分牌 2 潛伏＋2 軍情抽 3 張：二對一，不知道哪邊多', 4: '2 潛伏對 2 軍情', 5: '身分牌 3 潛伏＋3 軍情抽 5 張：三對二，不知道哪邊多', 6: '3 潛伏對 3 軍情', 8: '4 潛伏對 4 軍情' };
  // 不用角色牌（新手）只開 4、6、8 人：兩邊人數一樣（使用者 2026-11-26）
  var NOVICE_N = ['4', '6', '8'];
  // 含特工的身分牌（規則第 1 節；8 人局使用者定為潛 3 軍 3 特 2）
  var NOTE_TE = { 3: '身分牌 潛伏 1＋軍情 1＋特工 2 抽 3 張', 4: '身分牌 潛伏 2＋軍情 2＋特工 2 抽 4 張', 5: '潛伏 2、軍情 2、特工 1', 6: '潛伏 2、軍情 2、特工 2', 7: '潛伏 3、軍情 3、特工 1', 8: '潛伏 3、軍情 3、特工 2' };
  function agentsOn() { return !!+set.roles && (+set.players > 6 || !!+set.agents); }   // 用角色牌時 7、8 人局一定有特工；不用角色牌就沒有特工（任務寫在角色牌上）
  function seg(id, key, cast) {
    var box = $(id);
    Array.prototype.forEach.call(box.children, function (b) {
      b.addEventListener('click', function () { set[key] = cast(b.dataset.v); save(); refresh(); });
    });
  }
  function refresh() {
    if (!+set.roles && NOVICE_N.indexOf(String(set.players)) < 0) { set.players = Math.min(8, (+set.players || 5) + 1); save(); }   // 3、5、7 人往上一格
    Array.prototype.forEach.call($('opt-players').children, function (b) { b.classList.toggle('hidden', !+set.roles && NOVICE_N.indexOf(b.dataset.v) < 0); });
    [['opt-players', 'players'], ['opt-markers', 'markers'], ['opt-roles', 'roles'], ['opt-agents', 'agents'], ['opt-start', 'start'], ['opt-ai', 'ai']].forEach(function (x) {
      Array.prototype.forEach.call($(x[0]).children, function (b) { b.classList.toggle('on', String(set[x[1]]) === b.dataset.v); });
    });
    $('note-players').textContent = agentsOn() ? NOTE_TE[set.players] : NOTE[set.players];
    Array.prototype.forEach.call($('opt-agents').children, function (b) { b.disabled = !+set.roles || +set.players > 6; });
    if (!+set.roles || +set.players > 6) Array.prototype.forEach.call($('opt-agents').children, function (b) { b.classList.toggle('on', b.dataset.v === (agentsOn() ? '1' : '0')); });   // 按鈕照實際顯示：不用角色牌就沒有特工；用角色的 7、8 人局一定有
    set.speed = Math.max(0.5, Math.min(2.5, +set.speed || 1.3));   // 電腦反應速度（秒），預設 1.3 秒
    $('opt-speed').value = set.speed; $('val-speed').textContent = (+set.speed).toFixed(1) + ' 秒';
    $('opt-vol').value = set.vol;
    set.voice = Math.max(0, Math.min(1, set.voice == null ? 0.8 : +set.voice));
    $('opt-voice').value = set.voice; $('val-voice').textContent = set.voice > 0 ? Math.round(set.voice * 100) + '%' : '關'; UI.voiceVol = set.voice;
    var mt = '♪ 音樂：' + (set.mute ? '關' : '開');
    $('btn-mute').textContent = mt; $('btn-mute2').textContent = mt;
    $('chk-poyimine').checked = !!set.poyiMine;
    var a = $('bgm');
    a.volume = Math.max(0, Math.min(1, +set.vol));
    a.muted = !!set.mute;
    if (set.mute || !(a.volume > 0)) a.pause();   // 靜音或音量為 0 時真正暫停，避免持續解碼耗電
    UI.speed = +set.speed; UI.poyiMine = !!set.poyiMine;
  }
  // 背景音樂只在牌桌上播（使用者 2026-11-25：入場後再聽，遊戲結束時停止）；延遲掛載 src 減少開機解碼耗電
  function ensureBgm() { var a = $('bgm'); if (a && !a.src && a.dataset.src) a.src = S.asset(a.dataset.src); return a; }
  function inGame() { return !!Main.game && !Main.game.result && !$('game').classList.contains('hidden'); }
  function tryPlay() {
    if (document.hidden || set.mute || !(+set.vol > 0) || !inGame()) return;
    var a = ensureBgm();
    if (a && a.paused) { var p = a.play(); if (p && p.catch) p.catch(function () {}); }
  }
  function stopBgm() { var a = $('bgm'); if (!a) return; a.pause(); try { if (a.readyState > 0) a.currentTime = 0; } catch (e) { /* 還沒載入 */ } }
  // 結算音效：使用者 2026-11-26 指定新神殺的 audio/system/win.ogg、lose.ogg（轉成 MP3 放在 assets/audio，iPhone 也能播；單檔版內嵌）。只播一次
  var sfx = {};
  function sfxEl(kind) {
    if (!sfx[kind]) { var a = new Audio(); a.preload = 'auto'; a.loop = false; a.src = S.asset('assets/audio/' + kind + '.mp3'); sfx[kind] = a; }
    return sfx[kind];
  }
  // iPhone：音效要先在使用者點擊時播過一次（靜音），之後遊戲結束時才准自己播
  function primeSfx() {
    if (set.mute || !(+set.vol > 0)) return;
    ['win', 'lose'].forEach(function (k) {
      var a = sfxEl(k); if (a._primed) return; a._primed = true;
      a.muted = true; var p = a.play();
      var done = function () { a.pause(); try { a.currentTime = 0; } catch (e) { /* 還沒載入 */ } a.muted = false; };
      if (p && p.then) p.then(done, function () { a._primed = false; a.muted = false; }); else done();
    });
  }
  function stinger(kind) {
    if (set.mute || !(+set.vol > 0)) return;
    var a = sfxEl(kind === 'win' ? 'win' : 'lose');
    a.pause(); try { a.currentTime = 0; } catch (e) { /* 還沒載入 */ }
    a.muted = false; a.volume = Math.min(1, +set.vol);
    var p = a.play(); if (p && p.catch) p.catch(function () { synth(kind); });   // 瀏覽器不准播時，改用程式合成的
  }
  // 備用：程式合成的短旋律（勝利＝上行大三和弦；失敗＝下行、落在低音小三和弦）；僅實際使用時建立 AudioContext 並於播畢後自動休眠
  var actx = null, actxTimer = 0;
  function audioCtx() {
    if (!actx) { var C = window.AudioContext || window.webkitAudioContext; if (!C) return null; try { actx = new C(); } catch (e) { return null; } }
    if (actx.state === 'suspended' && actx.resume) actx.resume().catch(function () {});
    return actx;
  }
  function synth(kind) {
    var c = audioCtx(); if (!c) return;
    var t0 = c.currentTime + 0.05, out = c.createGain();
    out.gain.value = Math.min(1, +set.vol) * 0.55; out.connect(c.destination);
    function note(f, t, d, type, peak) {
      var o = c.createOscillator(), e = c.createGain();
      o.type = type || 'triangle'; o.frequency.setValueAtTime(f, t0 + t);
      e.gain.setValueAtTime(0.0001, t0 + t); e.gain.exponentialRampToValueAtTime(peak || 0.5, t0 + t + 0.02); e.gain.exponentialRampToValueAtTime(0.0001, t0 + t + d);
      o.connect(e); e.connect(out); o.start(t0 + t); o.stop(t0 + t + d + 0.05);
    }
    if (kind === 'win') {
      [523.25, 659.25, 783.99].forEach(function (f, i) { note(f, i * 0.13, 0.36, 'triangle', 0.45); note(f / 2, i * 0.13, 0.36, 'sine', 0.25); });
      [523.25, 659.25, 783.99, 1046.5].forEach(function (f) { note(f, 0.42, 1.3, 'triangle', 0.3); });
      note(130.81, 0.42, 1.3, 'sine', 0.4);
    } else {
      [392, 349.23, 311.13, 293.66].forEach(function (f, i) { note(f, i * 0.26, 0.45, 'triangle', 0.4); });
      [130.81, 155.56, 196].forEach(function (f) { note(f, 1.05, 1.5, 'sine', 0.35); });
    }
    clearTimeout(actxTimer);
    actxTimer = setTimeout(function () { if (actx && actx.state === 'running' && actx.suspend) actx.suspend().catch(function () {}); }, 2800);
  }
  Main.stopBgm = stopBgm;
  Main.sfxVol = function () { return set.mute ? 0 : Math.max(0, Math.min(1, +set.vol || 0)); };
  Main.audioCtx = audioCtx;
  Main.suspendAudioLater = function (ms) {
    clearTimeout(actxTimer);
    actxTimer = setTimeout(function () { if (actx && actx.state === 'running' && actx.suspend) actx.suspend().catch(function () {}); }, ms || 2800);
  };
  Main.musicStart = function () { primeSfx(); if (UI.primeVoice && +set.voice > 0) UI.primeVoice(); stopBgm(); tryPlay(); };   // 進牌桌（開局、再來一局、教學關）：從頭播
  Main.endMusic = function (kind) { stopBgm(); stinger(kind); };       // 遊戲結束：停背景音樂，播一次結算音效

  function show(which) {
    $('menu').classList.toggle('hidden', which !== 'menu');
    $('game').classList.toggle('hidden', which !== 'game');
    UI.hideTip();
  }
  // 側欄：電腦版預設顯示，手機版預設收起
  var SIDEKEY = V.mob ? 'fs-side-off-mob' : 'fs-side-off-pc';
  function setSide(off, keep) {
    $('game').classList.toggle('side-off', off);
    $('btn-side').textContent = off ? '◀ 側欄' : '側欄 ▶';
    $('btn-side').title = off ? '打開右側的情報紀錄' : '收起右側的情報紀錄';
    UI.layoutSeats(true);
    if (keep) lsSet(SIDEKEY, off ? '1' : '0');
    if (!off) { var lg = $('log'); if (lg) lg.scrollTop = lg.scrollHeight; }
    if (UI.game) { UI.renderHand(); var t = UI.game.transit; if (t && t.card && t.holder != null) UI.refreshTransit(t.holder); }
  }

  // 教學與卡牌一覽模組（86 KB）採按需載入：一般對局不阻塞開機解析，離線單檔版則已預先內嵌
  var tutLoadP = null;
  function loadScriptSeq(urls) {
    var p = Promise.resolve();
    urls.forEach(function (src) {
      p = p.then(function () {
        return new Promise(function (resolve, reject) {
          var sc = document.createElement('script');
          sc.src = src;
          sc.onload = resolve;
          sc.onerror = function () { reject(new Error('無法載入模組：' + src)); };
          document.body.appendChild(sc);
        });
      });
    });
    return p;
  }
  function ensureTut() {
    if (S.Tut && !S.Tut._lazy) return Promise.resolve(S.Tut);
    if (!tutLoadP) {
      var urls = (S.LAZY_URLS && S.LAZY_URLS.tut) || ['js/data/tutorial-lessons.js?v=r20', 'js/ui/tutorial.js?v=r20'];
      tutLoadP = loadScriptSeq(urls)
        .then(function () { return S.Tut; })
        .catch(function (err) { tutLoadP = null; Main.error(err); throw err; });
    }
    return tutLoadP;
  }
  var guideLoadP = null;
  function ensureGuides() {
    if (S.Guide) return Promise.resolve(S.Guide);
    if (!guideLoadP) {
      var urls = (S.LAZY_URLS && S.LAZY_URLS.guides) || ['js/data/guides.js?v=r20'];
      guideLoadP = loadScriptSeq(urls)
        .then(function () { return S.Guide; })
        .catch(function (err) { guideLoadP = null; Main.error(err); throw err; });
    }
    return guideLoadP;
  }
  Main.ensureGuides = ensureGuides;
  var loadedStyles = {};
  function loadStyleOnce(href) {
    if (S.SINGLE || loadedStyles[href]) return Promise.resolve();
    loadedStyles[href] = true;
    return new Promise(function (resolve) {
      var lk = document.createElement('link');
      lk.rel = 'stylesheet'; lk.href = href;
      lk.onload = resolve; lk.onerror = resolve;
      document.head.appendChild(lk);
    });
  }
  var histLoadP = null;
  function ensureHistory() {
    if (S.HistoryView && S.PromptExport) return Promise.resolve(S.HistoryView);
    if (!histLoadP) {
      var cssHref = (S.LAZY_URLS && S.LAZY_URLS.histCss) || 'css/history-theme.css?v=r20';
      var jsUrls = (S.LAZY_URLS && S.LAZY_URLS.hist) || ['js/core/prompt-export.js?v=r20', 'js/ui/history-view.js?v=r20'];
      histLoadP = Promise.all([loadStyleOnce(cssHref), ensureGuides()])
        .then(function () { return loadScriptSeq(jsUrls); })
        .then(function () { return S.HistoryView; })
        .catch(function (err) { histLoadP = null; Main.error(err); throw err; });
    }
    return histLoadP;
  }
  Main.openHistory = function (matchId) {
    return ensureHistory().then(function (HV) { return HV.open(matchId || null); });
  };
  var egLoadP = null;
  function ensureEndgameFx() {
    if (UI.playEndgameFx) return Promise.resolve(UI.playEndgameFx);
    if (!egLoadP) {
      var cssHref = (S.LAZY_URLS && S.LAZY_URLS.endgameCss) || 'css/endgame-fx.css?v=r20';
      var jsUrls = (S.LAZY_URLS && S.LAZY_URLS.endgame) || ['js/vendor/gsap.min.js?v=r20', 'js/vendor/three-slim.min.js?v=r20', 'js/ui/endgame-fx.js?v=r20'];
      egLoadP = loadStyleOnce(cssHref)
        .then(function () { return loadScriptSeq(jsUrls); })
        .then(function () { return UI.playEndgameFx; })
        .catch(function (err) { egLoadP = null; return null; });
    }
    return egLoadP;
  }
  Main.ensureEndgameFx = ensureEndgameFx;
  if (!S.Tut) {
    S.Tut = {
      _lazy: true,
      openList: function () { return ensureTut().then(function (T) { return T.openList(); }); },
      start: function (id) { return ensureTut().then(function (T) { return T.start(id); }); },
      menu: function () { return ensureTut().then(function (T) { return T.menu(); }); },
      stop: function () { if (S.Tut && !S.Tut._lazy) S.Tut.stop(); },
      onVis: function () {}
    };
  }

  Main.start = function (over) {
    if (UI.clearEndgameFx) UI.clearEndgameFx();
    $('modal').classList.add('hidden');
    if (S.HistoryView) S.HistoryView.close();
    var g = new S.Game({ players: (over && over.players) || +set.players, markers: !!+set.markers, roles: !!+set.roles, agents: agentsOn(), humanSeat: 0, startSeat: set.start });
    g.setup();
    g.players.forEach(function (p) { p.ctrl = p.human ? UI.controller : S.AI.controller; if (!p.human) p.aiLevel = set.ai; });
    S.AI.attach(g);
    if (S.Recorder) S.Recorder.attach(g, { humanSeat: 0, aiLevel: set.ai, save: true });
    Main.game = g;
    show('game');
    UI.init(g, { humanSeat: 0 });
    Main.musicStart();
    if (!S.SINGLE && !UI.playEndgameFx) setTimeout(function () { if (Main.game) ensureEndgameFx(); }, 1800);
    g.start().catch(Main.error);
  };
  Main.toMenu = function () { if (UI.clearEndgameFx) UI.clearEndgameFx(); if (S.Tut) S.Tut.stop(); if (S.HistoryView) S.HistoryView.close(); if (UI.closeCampHint) UI.closeCampHint(); UI.game = null; Main.game = null; stopBgm(); $('modal').classList.add('hidden'); show('menu'); };
  Main.show = show;
  Main.error = function (e) {
    console.error(e);
    var m = $('modal');
    m.innerHTML = '<div class="box"><h2>程式發生錯誤</h2><p>請把下面的訊息告訴開發者：</p><p style="color:#ff9a90;-webkit-user-select:text;user-select:text">' + String(e && (e.stack || e.message) || e).replace(/</g, '&lt;').replace(/\n/g, '<br>') + '</p><div class="opts"><button class="btn primary" id="err-menu">回主選單</button></div></div>';
    m.classList.remove('hidden');
    $('err-menu').addEventListener('click', Main.toMenu);
  };

  Main.rules = function () {
    return UI.modal(
      '<h2>規則說明</h2>' +
      '<h3>目標</h3><ul>' +
      '<li><span class="hl-b">軍情</span>：同陣營有一人存有三張<span class="hl-b">藍色情報</span>，全體軍情獲勝。<span class="hl-r">潛伏</span>：同陣營有一人存有三張<span class="hl-r">紅色情報</span>，全體潛伏獲勝。</li>' +
      '<li><b>特工</b>（含特工的局才有；用角色牌的 7、8 人局一定有）：沒有隊友。完成自己角色牌上的<b>機密任務</b>，或存有<b>六張真情報</b>（雙色只算一張），就獲勝。</li>' +
      '<li>存有三張<span class="hl-k">假情報（灰色）</span>就死亡。只剩一人存活時，他單獨獲勝。</li>' +
      '<li>同時達成：特工優先，同時完成的特工一起獲勝。譯電員、七百在陣營宣勝的那一刻可以搶先獲勝（陣營宣勝因此失敗）；其他特工宣勝時，他們一起獲勝。</li>' +
      '<li>身分只有自己知道。要從別人傳什麼、收什麼、幫誰害誰，推理出誰是隊友。玩家框右下角的「?」可以點，記下你的猜測。</li></ul>' +
      '<h3>回合</h3><ul><li>抽兩張牌 → 出牌階段：可以使用卡牌 → 按「進入情報傳遞」（<b>必須傳出一張情報</b>；這時別人可以打秘密下達）→ 情報結算完，手牌超過六張棄到六張，回合結束。</li>' +
      '<li>每張牌都有兩種用法：當<b>功能牌</b>打出（照牌名的效果），或當<b>情報</b>傳出（看右上角的傳遞方式和顏色）。</li></ul>' +
      '<h3>傳遞方式</h3><ul><li><b>密電</b>：面朝下交給右手邊的人，他可以接收或拒收；拒收就繼續往下傳。</li><li><b>文本</b>：同密電，但面朝上，大家都看得到。</li>' +
      '<li><b>直達</b>：面朝下交給你指定的人；他拒收就回到你手上。</li><li>繞一圈沒人收、或直達被拒收，情報回到傳出者，<b>傳出者必須接收</b>。</li>' +
      '<li>特殊標記：<b>⇄轉向</b>＝密電／文本可以改往左手邊傳；<b>加密</b>＝被接收後不能被燒毀。</li></ul>' +
      '<h3>響應</h3><ul><li>有人用牌、宣言傳出情報、要接收情報時，其他人可以打牌響應；最後打出的先結算。</li>' +
      '<li>常用：<b>識破</b>讓剛打出的牌無效；<b>截獲</b>把別人要收的情報搶到自己面前；<b>調虎離山</b>取消別人的接收；<b>鎖定</b>讓某人不能拒收；<b>轉移</b>把到你面前的情報硬塞給別人；<b>燒毀</b>拿掉一張假情報。</li>' +
      '<li>滑鼠停在牌上（手機長按）可以看每張牌的完整說明。</li></ul>' +
      '<h3>角色牌</h3><ul><li>開局每人從幾張角色中選一張，技能寫在角色上；點黃色「！」看角色攻略。</li>' +
      '<li>狀態角色可以面朝下開局，別人看不到你是誰；技能會寫要翻開或蓋回。</li>' +
      '<li><b>致命香水的絕密任務</b>：開局隨機蓋一張角色，只取得它的任務、不取得技能；只有自己看得到，死亡或宣勝時才公開。她是軍情或潛伏時，完成就單獨獲勝（跟自己陣營的勝利同時達成，陣營一起贏）；她是特工時照特工規則。</li></ul>',
      [{ label: '關閉', cls: 'primary', value: true }], { cls: 'rules' });
  };
  function toggleMute() { set.mute = !set.mute; save(); refresh(); if (!set.mute) tryPlay(); }
  function resume() { if (UI.pending) UI.flow[UI.pending.req.type](UI.pending.req); }   // 回到剛才等你決定的地方
  function gameMenu() {
    if (UI.tut) { S.Tut.menu(); return; }   // 教學關：重來、卡牌一覽、離開
    UI.modal('<h2>選單</h2><p>電腦反應速度、音樂音量、語音音量在主選單調整。</p>',
      [{ label: '繼續遊戲', cls: 'primary', value: 'go' }, { label: '規則說明', value: 'rules' }, { label: '角色攻略', value: 'guide' }, { label: '卡牌一覽', value: 'cards' }, { label: '歷史復盤', value: 'history' }, { label: set.mute ? '♪ 打開音樂' : '♪ 關閉音樂', value: 'mute' }, { label: set.voice > 0 ? '🗣 關閉語音' : '🗣 打開語音', value: 'voice' }]
        .concat(V.mob ? [{ label: (set.poyiMine ? '☑' : '☐') + ' 只在情報傳到自己時才詢問破譯', value: 'poyi', cls: 'wide' }] : [])   // 手機版：勾選框不放在牌桌下緣（容易誤觸）
        .concat([{ label: '重新開始', value: 'again' }, { label: '回主選單', value: 'menu' }]), { cls: 'gmenu' }).then(function (v) {
        if (v === 'again') Main.start(); else if (v === 'menu') Main.toMenu();
        else if (v === 'poyi') { set.poyiMine = !set.poyiMine; save(); refresh(); UI.onPoyiMine(); resume(); }
        else if (v === 'rules') Main.rules().then(resume);
        else if (v === 'guide') { resume(); UI.openGuide(null); }
        else if (v === 'cards') { resume(); S.Tut.openList(); }
        else if (v === 'history') { resume(); Main.openHistory(null); }
        else if (v === 'voice') { if (set.voice > 0) { set.voiceKeep = set.voice; set.voice = 0; } else set.voice = set.voiceKeep > 0 ? set.voiceKeep : 0.8; save(); refresh(); resume(); }
        else { if (v === 'mute') toggleMute(); resume(); }
      });
  }
  function fullHelp() {
    if (V.canFull) { V.goFull(); return; }
    UI.modal('<h2>怎麼全螢幕</h2><p>iPhone 的 Safari 不讓網頁自己進全螢幕。請這樣做：</p><ul><li>點 Safari 下方的「分享」按鈕。</li><li>選「加入主畫面」。</li><li>從主畫面的圖示開啟，就是沒有網址列的全螢幕。</li></ul><p>手機直拿或橫拿都可以，畫面會自動轉成橫的。</p>',
      [{ label: '知道了', cls: 'primary', value: true }]);
  }

  function onVis() {
    var hid = !!document.hidden;
    document.documentElement.classList.toggle('bg-paused', hid);
    if (hid) {
      var a = $('bgm'); if (a && !a.paused) a.pause();
      if (UI.pauseVoice) UI.pauseVoice();
      if (actx && actx.state === 'running' && actx.suspend) actx.suspend().catch(function () {});
    } else {
      tryPlay();
      if (S.Tut && S.Tut.onVis) S.Tut.onVis();
    }
  }
  document.addEventListener('visibilitychange', onVis);
  window.addEventListener('pagehide', function () {
    document.documentElement.classList.add('bg-paused');
    var a = $('bgm'); if (a && !a.paused) a.pause();
    if (UI.pauseVoice) UI.pauseVoice();
    if (actx && actx.state === 'running' && actx.suspend) actx.suspend().catch(function () {});
  });

  document.addEventListener('DOMContentLoaded', function () {
    load();
    seg('opt-players', 'players', Number); seg('opt-markers', 'markers', Number); seg('opt-roles', 'roles', Number); seg('opt-agents', 'agents', Number); seg('opt-start', 'start', String); seg('opt-ai', 'ai', String);
    $('opt-speed').addEventListener('input', function () { set.speed = +this.value; save(); refresh(); });
    $('opt-vol').addEventListener('input', function () { set.vol = +this.value; if (set.vol > 0) set.mute = false; save(); refresh(); tryPlay(); });
    $('opt-voice').addEventListener('input', function () { set.voice = +this.value; save(); refresh(); });
    var mute = toggleMute;
    $('btn-mute').addEventListener('click', mute); $('btn-mute2').addEventListener('click', mute);
    $('chk-poyimine').addEventListener('change', function () { set.poyiMine = this.checked; save(); refresh(); UI.onPoyiMine(); });
    UI.saveSetting = function (k, v) { set[k] = v; save(); refresh(); };
    $('btn-start').addEventListener('click', Main.start);
    $('btn-rules').addEventListener('click', Main.rules);
    $('btn-guide').addEventListener('click', function () { UI.openGuide(null); });
    $('btn-cards').addEventListener('click', function () { S.Tut.openList(); });
    if ($('btn-history')) $('btn-history').addEventListener('click', function () { Main.openHistory(null); });
    $('btn-guide2').addEventListener('click', function () { UI.openGuide(null); });
    $('btn-rules2').addEventListener('click', function () { Main.rules().then(function () { if (UI.pending) UI.flow[UI.pending.req.type](UI.pending.req); }); });
    $('btn-menu').addEventListener('click', gameMenu);
    $('btn-side').addEventListener('click', function () { setSide(!$('game').classList.contains('side-off'), true); });
    // 手機版沒有上方列：牌庫資訊放到回合流程列左邊，按鈕放右邊
    if (V.mob) { $('pb-left').appendChild($('deckinfo')); $('pb-right').appendChild($('tbtns')); }
    $('btn-view').textContent = V.mob ? '🖥 切換成電腦版' : '📱 切換成手機版';
    $('btn-view').addEventListener('click', function () { V.setMode(V.mob ? 'pc' : 'mobile'); });
    if (V.mob && !V.standalone) {
      $('btn-full').classList.remove('hidden');
      if (V.canFull) $('btn-full').textContent = '⛶ 全螢幕';
      $('btn-full').addEventListener('click', fullHelp);
    }
    $('menu-foot').textContent = '同人自製・單機版 v' + S.VERSION + '（基礎牌 87 張、25 位角色、軍情／潛伏／特工）';
    var off = lsGet(SIDEKEY);
    setSide(off == null ? V.mob : off === '1', false);
    refresh(); show('menu');
    UI.bindTips(); UI.loadEmblems(); UI.preloadArt();
    // 第一次點擊：手機（可全螢幕的瀏覽器）進全螢幕並鎖橫向。背景音樂要進牌桌才播
    var first = function () { primeSfx(); if (V.mob && V.canFull && !V.standalone) V.goFull(); };
    document.addEventListener('pointerdown', first, { once: true });
    V.onfit = function () { UI._fitGen = (UI._fitGen || 0) + 1; if (UI.game) { UI.layoutSeats(true); UI.renderHand(); var t = UI.game.transit; if (t && t.card && t.holder != null) UI.refreshTransit(t.holder); } if (UI.fitSoon) UI.fitSoon(); };
    V.fit();
  });
  // PWA Service Worker：離線快取靜態資源，減少平板網路射頻喚醒與重載耗電
  if (!S.SINGLE && typeof navigator !== 'undefined' && navigator.serviceWorker && typeof location !== 'undefined' &&
      (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(function () {});
    });
  }
  window.addEventListener('error', function (ev) { if (Main.game) Main.error(ev.error || ev.message); });
  window.addEventListener('unhandledrejection', function (ev) { if (Main.game) Main.error(ev.reason); });
})(FS);
