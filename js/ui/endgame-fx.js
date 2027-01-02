// 風聲再臨・終局過場演出模組：
// 方案 3（全場連鎖 3D 翻牌亮出真實身分）→ 方案 1（實圖軍徽主堡級爆裂／碎裂＋火漆印章）→ 特工／絕密截胡斜劈彩蛋。
// 預設採用自然 0.5x 電影節奏，點任意處／Esc／空白鍵可即時跳過；演出結束即停 rAF 與 AudioContext（平時耗電 0%）。
var FS = globalThis.FS || (globalThis.FS = {});
(function (S) {
  'use strict';
  var UI = S.UI, V = window.FSView, U = UI._;
  var $ = U.$, el = U.el, esc = U.esc;

  var CAMP_COL = { jun: '#6cb8ff', qian: '#ff6f77', te: '#61ea9f' };
  var CAMP_NAME = { jun: '軍情', qian: '潛伏', te: '特工' };
  var WIN_TITLE = { jun: '軍情大捷', qian: '潛伏得手', te: '特工獲勝' };

  var activeRun = null;

  // ---------- 實圖軍徽取得（複用 UI.emblemImgs 零重複請求；無圖時退回簡潔幾何向量） ----------
  function fallbackEmblemSVG(camp) {
    if (camp === 'jun') {
      return '<svg viewBox="0 0 180 180"><defs><linearGradient id="egJS" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#e4eef7"/><stop offset="50%" stop-color="#7c93a8"/><stop offset="100%" stop-color="#2c3c4c"/></linearGradient><radialGradient id="egJB" cx="50%" cy="42%" r="55%"><stop offset="0%" stop-color="#3c80b8"/><stop offset="68%" stop-color="#143350"/><stop offset="100%" stop-color="#081726"/></radialGradient></defs><path d="M52 46 L90 34 L128 46 L122 96 C118 114 102 126 90 132 C78 126 62 114 58 96 Z" fill="url(#egJB)" stroke="url(#egJS)" stroke-width="4"/><polygon points="32,134 46,126 134,126 148,134 148,154 134,162 46,162 32,154" fill="#0e263b" stroke="url(#egJS)" stroke-width="3"/><text x="90" y="151" text-anchor="middle" fill="#eef4fa" font-size="22" font-weight="900" letter-spacing="5">軍情處</text></svg>';
    }
    if (camp === 'qian') {
      return '<svg viewBox="0 0 180 180"><defs><linearGradient id="egQG" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#f7dca0"/><stop offset="50%" stop-color="#b7893e"/><stop offset="100%" stop-color="#5a3b14"/></linearGradient><radialGradient id="egQR" cx="45%" cy="38%" r="58%"><stop offset="0%" stop-color="#cc2b33"/><stop offset="68%" stop-color="#7a1118"/><stop offset="100%" stop-color="#3c060a"/></radialGradient></defs><circle cx="90" cy="84" r="56" fill="url(#egQR)" stroke="url(#egQG)" stroke-width="5"/><path d="M24 128 Q90 112 156 128 L146 158 Q90 142 34 158 Z" fill="#5e0d13" stroke="url(#egQG)" stroke-width="3"/><text x="90" y="145" text-anchor="middle" fill="#f7dca0" font-size="25" font-weight="900" letter-spacing="8">潛伏</text></svg>';
    }
    return '<svg viewBox="0 0 180 180"><defs><linearGradient id="egTI" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#e5f2ea"/><stop offset="50%" stop-color="#789284"/><stop offset="100%" stop-color="#22312a"/></linearGradient><radialGradient id="egTG" cx="48%" cy="38%" r="58%"><stop offset="0%" stop-color="#3da562"/><stop offset="65%" stop-color="#144d2a"/><stop offset="100%" stop-color="#071e10"/></radialGradient></defs><path d="M46 36 L134 36 L130 98 C126 120 108 134 90 142 C72 134 54 120 50 98 Z" fill="url(#egTG)" stroke="url(#egTI)" stroke-width="4.5"/><path d="M26 124 Q90 112 154 124 L148 152 Q90 140 32 152 Z" fill="#0d2417" stroke="url(#egTI)" stroke-width="3"/><text x="90" y="142" text-anchor="middle" fill="#dcffea" font-size="24" font-weight="900" letter-spacing="8">特工</text></svg>';
  }

  function getEmblemImg(camp) {
    var cached = UI.emblemImgs && UI.emblemImgs[camp];
    if (cached && cached.complete && cached.naturalWidth > 0) return Promise.resolve(cached);
    return new Promise(function (resolve) {
      var done = false, timer = setTimeout(function () { if (!done) { done = true; resolve(null); } }, 500);
      var im = new Image();
      im.onload = function () {
        if (done) return; done = true; clearTimeout(timer);
        if (UI.emblemImgs) UI.emblemImgs[camp] = im;
        if (UI.emblems) UI.emblems[camp] = true;
        resolve(im);
      };
      im.onerror = function () { if (done) return; done = true; clearTimeout(timer); resolve(null); };
      im.src = S.asset('assets/ui/emblem_' + camp + '.webp');
    });
  }

  function setEmblemContent(wrap, camp, im) {
    var src = (im && im.src) || (UI.emblems && UI.emblems[camp] ? S.asset('assets/ui/emblem_' + camp + '.webp') : '');
    if (src) {
      wrap.innerHTML = '<img src="' + src + '" alt="' + esc(CAMP_NAME[camp] || '') + '">';
    } else {
      wrap.innerHTML = fallbackEmblemSVG(camp);
    }
  }

  // ---------- 程式合成擬真音效（沿用 Main.audioCtx 與音樂音量設定，靜音時不建立 AudioContext） ----------
  function foleyCtx() {
    var vol = S.Main && S.Main.sfxVol ? S.Main.sfxVol() : 0;
    if (!(vol > 0) || document.hidden) return null;
    var ac = S.Main && S.Main.audioCtx ? S.Main.audioCtx() : null;
    if (!ac) return null;
    if (S.Main && S.Main.suspendAudioLater) S.Main.suspendAudioLater(3600);
    return { ac: ac, vol: Math.min(1, vol) };
  }

  function sfxFlip(idx) {
    var f = foleyCtx(); if (!f) return;
    var ac = f.ac, now = ac.currentTime, o = ac.createOscillator(), g = ac.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(340 + idx * 55, now);
    o.frequency.exponentialRampToValueAtTime(660 + idx * 75, now + 0.09);
    g.gain.setValueAtTime(0.001, now);
    g.gain.exponentialRampToValueAtTime(0.11 * f.vol, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    o.connect(g); g.connect(ac.destination); o.start(now); o.stop(now + 0.15);
  }

  function sfxCharge(dur) {
    var f = foleyCtx(); if (!f) return;
    var ac = f.ac, now = ac.currentTime, o = ac.createOscillator(), g = ac.createGain();
    o.type = 'sawtooth';
    var flt = ac.createBiquadFilter(); flt.type = 'lowpass';
    flt.frequency.setValueAtTime(160, now); flt.frequency.exponentialRampToValueAtTime(1250, now + dur);
    o.frequency.setValueAtTime(105, now); o.frequency.exponentialRampToValueAtTime(240, now + dur);
    g.gain.setValueAtTime(0.001, now); g.gain.linearRampToValueAtTime(0.09 * f.vol, now + dur * 0.85); g.gain.exponentialRampToValueAtTime(0.001, now + dur + 0.08);
    o.connect(flt); flt.connect(g); g.connect(ac.destination); o.start(now); o.stop(now + dur + 0.1);
  }

  function sfxImpactBoom() {
    var f = foleyCtx(); if (!f) return;
    var ac = f.ac, now = ac.currentTime;
    var sub = ac.createOscillator(), sg = ac.createGain();
    sub.type = 'sine'; sub.frequency.setValueAtTime(128, now); sub.frequency.exponentialRampToValueAtTime(36, now + 0.65);
    sg.gain.setValueAtTime(0.32 * f.vol, now); sg.gain.exponentialRampToValueAtTime(0.001, now + 0.72);
    sub.connect(sg); sg.connect(ac.destination); sub.start(now); sub.stop(now + 0.75);
  }

  function sfxCrack() {
    var f = foleyCtx(); if (!f) return;
    var ac = f.ac, now = ac.currentTime;
    var buf = ac.createBuffer(1, Math.floor(ac.sampleRate * 0.12), ac.sampleRate);
    var d = buf.getChannelData(0);
    for (var i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 2.2);
    var src = ac.createBufferSource(); src.buffer = buf;
    var bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1850; bp.Q.value = 2.6;
    var g = ac.createGain(); g.gain.value = 0.24 * f.vol;
    src.connect(bp); bp.connect(g); g.connect(ac.destination); src.start(now);
  }

  function sfxShatterCrash() {
    var f = foleyCtx(); if (!f) return;
    var ac = f.ac, now = ac.currentTime;
    var buf = ac.createBuffer(1, Math.floor(ac.sampleRate * 0.65), ac.sampleRate);
    var d = buf.getChannelData(0);
    for (var i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 1.5);
    var src = ac.createBufferSource(); src.buffer = buf;
    var hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 900;
    var g = ac.createGain(); g.gain.setValueAtTime(0.28 * f.vol, now); g.gain.exponentialRampToValueAtTime(0.001, now + 0.65);
    src.connect(hp); hp.connect(g); g.connect(ac.destination); src.start(now);
    sfxImpactBoom();
  }

  function sfxStampThud() {
    var f = foleyCtx(); if (!f) return;
    var ac = f.ac, now = ac.currentTime;
    var o = ac.createOscillator(), g = ac.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(102, now); o.frequency.exponentialRampToValueAtTime(28, now + 0.34);
    g.gain.setValueAtTime(0.36 * f.vol, now); g.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    o.connect(g); g.connect(ac.destination); o.start(now); o.stop(now + 0.42);
  }

  function sfxHijackSlash() {
    var f = foleyCtx(); if (!f) return;
    var ac = f.ac, now = ac.currentTime;
    var o = ac.createOscillator(), g = ac.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(1650, now); o.frequency.exponentialRampToValueAtTime(200, now + 0.24);
    g.gain.setValueAtTime(0.2 * f.vol, now); g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    o.connect(g); g.connect(ac.destination); o.start(now); o.stop(now + 0.3);
    sfxShatterCrash();
  }

  // ---------- 輔助：解析截胡資訊與標題 ----------
  function parseHijack(res, g) {
    var m = /（([^（）]+) 的宣勝因此失敗）/.exec(res.text || '');
    if (!m) return null;
    var blockedName = m[1], blocked = null;
    for (var i = 0; i < g.players.length; i++) {
      if (g.players[i].name === blockedName) { blocked = g.players[i]; break; }
    }
    var fakeCamp = (blocked && (blocked.identity === 'jun' || blocked.identity === 'qian')) ? blocked.identity : 'jun';
    var hijacker = res.winners && res.winners.length ? g.players[res.winners[0]] : null;
    var hRole = hijacker && hijacker.role && S.RoleById && S.RoleById[hijacker.role] ? S.RoleById[hijacker.role].name : '特工';
    var isAgent = res.camp === 'te' || (hijacker && hijacker.identity === 'te');
    var trueCamp = isAgent ? 'te' : ((hijacker && hijacker.identity) || 'te');
    return {
      blocked: blocked,
      blockedName: blockedName,
      fakeCamp: fakeCamp,
      hijacker: hijacker,
      hRole: hRole,
      isAgent: isAgent,
      trueCamp: trueCamp
    };
  }

  function seatPt(seat) {
    var f = UI.frames && UI.frames[seat];
    if (!f) return null;
    var av = (f._e && f._e.av) || f.querySelector('.av') || f;
    var r = UI.sRect(av);
    return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
  }

  function tableCenter() {
    var tb = $('table');
    if (tb) {
      var r = UI.sRect(tb);
      var pb = $('phasebar');
      var ph = pb ? pb.offsetHeight : 0;
      return { x: r.x + r.w / 2, y: r.y + (r.h - ph) * 0.47, w: r.w, h: r.h - ph };
    }
    return { x: (V && V.W ? V.W : 1920) * 0.5, y: (V && V.H ? V.H : 1080) * 0.44, w: 1200, h: 700 };
  }

  // ---------- 建置 DOM 骨架（全 SVG 零系統 Emoji） ----------
  function buildOverlay(cx, cy, ey, by, sealTopText, sealBotText) {
    var root = el('div');
    root.id = 'endgame-fx';
    root.style.setProperty('--eg-cx', Math.round(cx) + 'px');
    root.style.setProperty('--eg-cy', Math.round(cy) + 'px');
    root.style.setProperty('--eg-ey', Math.round(ey) + 'px');
    root.style.setProperty('--eg-by', Math.round(by) + 'px');

    var ornL = '<svg class="eg-orn" viewBox="0 0 28 12" aria-hidden="true"><line x1="0" y1="6" x2="18" y2="6" stroke="#e7c677" stroke-width="1.5"/><polygon points="22,2 27,6 22,10 17,6" fill="#e7c677"/></svg>';
    var ornR = '<svg class="eg-orn" viewBox="0 0 28 12" aria-hidden="true"><polygon points="6,2 11,6 6,10 1,6" fill="#e7c677"/><line x1="10" y1="6" x2="28" y2="6" stroke="#e7c677" stroke-width="1.5"/></svg>';

    var raysSvg = '<svg class="eg-rays" viewBox="0 0 300 300" aria-hidden="true">' +
      '<defs><radialGradient id="egRayGrad" cx="50%" cy="50%" r="50%">' +
      '<stop offset="0%" stop-color="#fff5d4" stop-opacity=".95"/>' +
      '<stop offset="46%" stop-color="#e5bc67" stop-opacity=".44"/>' +
      '<stop offset="100%" stop-color="#e5bc67" stop-opacity="0"/>' +
      '</radialGradient></defs><g class="eg-rays-g" fill="url(#egRayGrad)"></g></svg>';

    var sealSvg = '<svg class="eg-seal" viewBox="0 0 160 160" aria-hidden="true">' +
      '<defs><radialGradient id="egWaxGrad" cx="38%" cy="34%" r="65%">' +
      '<stop offset="0%" stop-color="#df3c44"/><stop offset="60%" stop-color="#92161e"/><stop offset="100%" stop-color="#4e080c"/>' +
      '</radialGradient></defs>' +
      '<path d="M80 8 C96 10,113 13,125 24 C139 36,149 52,150 70 C152 89,146 108,134 122 C121 138,104 149,84 151 C65 153,45 147,30 135 C16 122,8 103,9 83 C10 62,15 41,29 27 C42 14,61 6,80 8 Z" fill="url(#egWaxGrad)" stroke="#eb7a7e88" stroke-width="2.5"/>' +
      '<circle cx="80" cy="80" r="56" fill="none" stroke="#ffbfbcaa" stroke-width="2.5" stroke-dasharray="6 3"/>' +
      '<circle cx="80" cy="80" r="49" fill="none" stroke="#ffd4d077" stroke-width="1.2"/>' +
      '<text x="80" y="75" text-anchor="middle" fill="#ffe9e2" font-size="26" font-weight="900" letter-spacing="4">' + esc(sealTopText) + '</text>' +
      '<text x="80" y="107" text-anchor="middle" fill="#ffe9e2" font-size="26" font-weight="900" letter-spacing="4">' + esc(sealBotText) + '</text>' +
      '</svg>';

    root.innerHTML =
      '<div class="eg-vignette"></div>' +
      raysSvg +
      '<canvas class="eg-canvas"></canvas>' +
      '<div class="eg-emblem-wrap"></div>' +
      '<div class="eg-banner"><div class="eg-title-row">' + ornL + '<div class="eg-title"></div>' + ornR + '</div><div class="eg-sub"></div></div>' +
      sealSvg +
      '<div class="eg-callout"></div>' +
      '<div class="eg-skip">點任意處跳過 ▸</div>';

    var gEl = root.querySelector('.eg-rays-g');
    for (var ri = 0; ri < 16; ri++) {
      var a1 = (ri * 22.5 - 4.2) * Math.PI / 180;
      var a2 = (ri * 22.5 + 4.2) * Math.PI / 180;
      var poly = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
      poly.setAttribute('points', '150,150 ' + (150 + Math.cos(a1) * 148).toFixed(1) + ',' + (150 + Math.sin(a1) * 148).toFixed(1) + ' ' + (150 + Math.cos(a2) * 148).toFixed(1) + ',' + (150 + Math.sin(a2) * 148).toFixed(1));
      gEl.appendChild(poly);
    }
    return root;
  }

  // ---------- 強制清理（開新局／回選單／跳過時呼叫） ----------
  UI.clearEndgameFx = function () {
    if (activeRun) {
      activeRun.abort();
      activeRun = null;
    }
    UI._revealMask = null;
    var old = $('endgame-fx');
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var gm = $('game');
    if (gm) gm.classList.remove('eg-noir');
    var tb = $('table');
    if (tb) tb.style.transform = '';
    if (UI.frames) {
      Object.keys(UI.frames).forEach(function (k) {
        var f = UI.frames[k];
        if (f) {
          f.classList.remove('eg-flip', 'eg-win-glow', 'eg-lose-dim');
          f.style.removeProperty('--eg-glow');
        }
      });
    }
  };

  // ---------- 終局演出主進入點 ----------
  UI.playEndgameFx = function (res, g) {
    UI.clearEndgameFx();
    var won = res.winners && res.winners.indexOf(UI.me) >= 0;
    var stingerKind = won ? 'win' : 'lose';
    var stingerFired = false;
    function fireStinger() {
      if (stingerFired) return;
      stingerFired = true;
      if (S.Main && S.Main.endMusic) S.Main.endMusic(stingerKind);
    }

    // 自動化測試快速倍率（UI.fx <= 0.15）或無 DOM 舞台：不卡測試，直接亮牌播音效結束
    var gameEl = $('game');
    if (!gameEl || !g || UI.fx <= 0.15) {
      UI._revealMask = null;
      if (UI.renderFrames) UI.renderFrames();
      fireStinger();
      return UI.d ? UI.d(0.4) : Promise.resolve();
    }

    if (S.Main && S.Main.stopBgm) S.Main.stopBgm();

    // 系統減弱動態偏好：優雅淡入軍徽＋橫幅，不播震屏／碎裂粒子
    var reduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    var scale = Math.max(0.25, Math.min(2.0, UI.fx || 1));

    var W = (V && V.W) ? V.W : (gameEl.clientWidth || 1920);
    var H = (V && V.H) ? V.H : (gameEl.clientHeight || 1080);
    var tc = tableCenter();
    var embSize = (V && V.mob) ? 224 : 280;
    var cx = tc.x;
    var cy = tc.y - ((V && V.mob) ? 38 : 48);   // 軍徽／印章／碎裂／斜劈共用的精準中心 Y
    var by = cy + embSize * 0.45;                // 橫幅緊接軍徽正下方

    var hijack = parseHijack(res, g);
    var isDraw = !res.winners || !res.winners.length;
    var sealTop = isDraw ? '全員' : '行動';
    var sealBot = isDraw ? '陣亡' : '失敗';

    var root = buildOverlay(cx, tc.y, cy, by, sealTop, sealBot);
    gameEl.appendChild(root);

    var vignette = root.querySelector('.eg-vignette');
    var rays = root.querySelector('.eg-rays');
    var canvas = root.querySelector('.eg-canvas');
    var ctx = canvas.getContext ? canvas.getContext('2d') : null;
    var embWrap = root.querySelector('.eg-emblem-wrap');
    var banner = root.querySelector('.eg-banner');
    var bTitle = root.querySelector('.eg-title');
    var bSub = root.querySelector('.eg-sub');
    var seal = root.querySelector('.eg-seal');
    var callout = root.querySelector('.eg-callout');
    var skipHint = root.querySelector('.eg-skip');
    var tableEl = $('table');

    var dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // ---------- Canvas 物理引擎（預設 0.5x 自然電影感流速，無物體自動停 rAF） ----------
    var particles = [], rings = [], beams = [], shards = [], cracks = [], splitHalves = [];
    var slashFx = null, shakeAmp = 0, rafId = 0, lastTs = 0, alive = true;

    function spawnBurst(x, y, colors, count, kind) {
      for (var i = 0; i < count; i++) {
        var ang = Math.random() * Math.PI * 2;
        var spd = kind === 'foil' ? (85 + Math.random() * 225) : kind === 'ash' ? (32 + Math.random() * 115) : (75 + Math.random() * 205);
        particles.push({
          x: x, y: y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - (kind === 'foil' ? 52 : kind === 'ash' ? 22 : 0),
          g: kind === 'foil' ? 145 : kind === 'ash' ? 48 : 115,
          drag: kind === 'foil' ? 0.985 : 0.968,
          size: kind === 'foil' ? (8 + Math.random() * 10) : kind === 'ash' ? (5 + Math.random() * 8) : (3 + Math.random() * 5.5),
          color: colors[i % colors.length],
          rot: Math.random() * 6.28,
          vr: (Math.random() - 0.5) * 6,
          spin: Math.random() * 6.28,
          vspin: 2.8 + Math.random() * 4.5,
          life: 0,
          maxLife: kind === 'foil' ? (1.9 + Math.random() * 1.4) : kind === 'ash' ? (2.1 + Math.random() * 1.2) : (0.9 + Math.random() * 0.7),
          kind: kind
        });
      }
    }

    function spawnRing(x, y, color, maxR, width, speed) {
      rings.push({ x: x, y: y, r: 18, maxR: maxR, color: color, width: width, speed: speed });
    }

    function spawnShatterShards(im, x, y, campCol) {
      var pieces = 14;
      for (var i = 0; i < pieces; i++) {
        var a0 = (i / pieces) * Math.PI * 2 + (Math.random() - 0.5) * 0.14;
        var a1 = ((i + 1) / pieces) * Math.PI * 2 + (Math.random() - 0.5) * 0.14;
        var am = (a0 + a1) / 2;
        var spd = 115 + Math.random() * 185;
        var rOut = embSize * (0.48 + Math.random() * 0.08);
        shards.push({
          im: im, col: campCol, x: x, y: y,
          vx: Math.cos(am) * spd, vy: Math.sin(am) * spd - 55,
          rot: 0, vr: (Math.random() - 0.5) * 4.8,
          g: 215,
          pts: [[0, 0], [Math.cos(a0) * rOut, Math.sin(a0) * rOut], [Math.cos(am) * rOut * 1.08, Math.sin(am) * rOut * 1.08], [Math.cos(a1) * rOut, Math.sin(a1) * rOut]],
          life: 0, maxLife: 2.35
        });
      }
    }

    function spawnSplitHalves(im, x, y, campCol) {
      var half = embSize * 0.54;
      splitHalves.push({
        im: im, col: campCol, x: x, y: y, vx: -155, vy: -95, rot: 0, vr: -1.6, g: 195,
        clip: [[-half, -half], [half, -half], [-half, half]], life: 0, maxLife: 2.0
      });
      splitHalves.push({
        im: im, col: campCol, x: x, y: y, vx: 155, vy: 85, rot: 0, vr: 1.75, g: 225,
        clip: [[half, -half], [half, half], [-half, half]], life: 0, maxLife: 2.0
      });
    }

    function startLoop() {
      if (rafId || !alive || !ctx) return;
      lastTs = performance.now();
      rafId = requestAnimationFrame(tick);
    }

    function stopLoop() {
      if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
      if (tableEl) tableEl.style.transform = '';
      if (ctx) ctx.clearRect(0, 0, W, H);
    }

    function tick(ts) {
      rafId = 0;
      if (!alive || !ctx) return;
      var dt = Math.min(0.05, (ts - lastTs) / 1000) / scale;
      lastTs = ts;
      ctx.clearRect(0, 0, W, H);

      if (shakeAmp > 0.25) {
        var sx = (Math.random() * 2 - 1) * shakeAmp;
        var sy = (Math.random() * 2 - 1) * shakeAmp;
        if (tableEl) tableEl.style.transform = 'translate3d(' + sx.toFixed(1) + 'px,' + sy.toFixed(1) + 'px,0)';
        shakeAmp *= Math.pow(0.04, dt);
      } else if (shakeAmp > 0) {
        shakeAmp = 0;
        if (tableEl) tableEl.style.transform = '';
      }

      // 能量匯聚光束
      for (var bi = beams.length - 1; bi >= 0; bi--) {
        var b = beams[bi]; b.t += dt;
        var pr = Math.min(1, b.t / b.dur);
        var hx = b.x0 + (b.x1 - b.x0) * pr, hy = b.y0 + (b.y1 - b.y0) * pr;
        var tx = b.x0 + (b.x1 - b.x0) * Math.max(0, pr - 0.42), ty = b.y0 + (b.y1 - b.y0) * Math.max(0, pr - 0.42);
        var gr = ctx.createLinearGradient(tx, ty, hx, hy);
        gr.addColorStop(0, 'transparent'); gr.addColorStop(0.65, b.color); gr.addColorStop(1, '#fff9e6');
        ctx.save();
        ctx.strokeStyle = gr; ctx.lineWidth = 6.5; ctx.lineCap = 'round';
        ctx.shadowColor = b.color; ctx.shadowBlur = 18;
        ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(hx, hy); ctx.stroke();
        ctx.restore();
        if (pr >= 1) beams.splice(bi, 1);
      }

      // 雙層 Art Deco 衝擊波
      for (var ri = rings.length - 1; ri >= 0; ri--) {
        var r = rings[ri]; r.r += r.speed * dt;
        var al = Math.max(0, 1 - r.r / r.maxR);
        ctx.save();
        ctx.globalAlpha = al * 0.92;
        ctx.strokeStyle = r.color; ctx.lineWidth = r.width * al + 1.5;
        ctx.beginPath(); ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([12, 10]); ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(r.x, r.y, r.r * 0.84, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
        if (r.r >= r.maxR) rings.splice(ri, 1);
      }

      // 軍徽裂紋
      if (cracks.length) {
        ctx.save();
        ctx.strokeStyle = '#ff6b72'; ctx.shadowColor = '#ff2230'; ctx.shadowBlur = 18; ctx.lineWidth = 4.2; ctx.lineCap = 'round';
        for (var ci = 0; ci < cracks.length; ci++) {
          var seg = cracks[ci];
          ctx.beginPath(); ctx.moveTo(seg[0][0], seg[0][1]);
          for (var si = 1; si < seg.length; si++) ctx.lineTo(seg[si][0], seg[si][1]);
          ctx.stroke();
          ctx.strokeStyle = '#fff0ec'; ctx.lineWidth = 1.6; ctx.stroke();
          ctx.strokeStyle = '#ff6b72'; ctx.lineWidth = 4.2;
        }
        ctx.restore();
      }

      // 軍徽多邊形碎裂碎片（實圖切片）
      for (var hi = shards.length - 1; hi >= 0; hi--) {
        var sh = shards[hi]; sh.life += dt;
        sh.vy += sh.g * dt; sh.x += sh.vx * dt; sh.y += sh.vy * dt; sh.rot += sh.vr * dt;
        var sa = Math.max(0, 1 - sh.life / sh.maxLife);
        ctx.save();
        ctx.globalAlpha = sa;
        ctx.translate(sh.x, sh.y); ctx.rotate(sh.rot);
        ctx.beginPath(); ctx.moveTo(sh.pts[0][0], sh.pts[0][1]);
        for (var pi = 1; pi < sh.pts.length; pi++) ctx.lineTo(sh.pts[pi][0], sh.pts[pi][1]);
        ctx.closePath();
        ctx.save(); ctx.clip();
        if (sh.im) ctx.drawImage(sh.im, -embSize / 2, -embSize / 2, embSize, embSize);
        else { ctx.fillStyle = sh.col || '#506478'; ctx.fill(); }
        ctx.restore();
        ctx.strokeStyle = 'rgba(255, 198, 178, .75)'; ctx.lineWidth = 1.5; ctx.stroke();
        ctx.restore();
        if (sh.life >= sh.maxLife) shards.splice(hi, 1);
      }

      // 截胡：實圖軍徽被斜劈成兩半噴飛
      for (var li = splitHalves.length - 1; li >= 0; li--) {
        var sp = splitHalves[li]; sp.life += dt;
        sp.vy += sp.g * dt; sp.x += sp.vx * dt; sp.y += sp.vy * dt; sp.rot += sp.vr * dt;
        var spa = Math.max(0, 1 - sp.life / sp.maxLife);
        ctx.save();
        ctx.globalAlpha = spa;
        ctx.translate(sp.x, sp.y); ctx.rotate(sp.rot);
        ctx.beginPath(); ctx.moveTo(sp.clip[0][0], sp.clip[0][1]);
        ctx.lineTo(sp.clip[1][0], sp.clip[1][1]); ctx.lineTo(sp.clip[2][0], sp.clip[2][1]); ctx.closePath();
        ctx.save(); ctx.clip();
        if (sp.im) ctx.drawImage(sp.im, -embSize / 2, -embSize / 2, embSize, embSize);
        else { ctx.fillStyle = sp.col || '#2a5a8a'; ctx.fill(); }
        ctx.restore();
        ctx.strokeStyle = '#9dffcb'; ctx.lineWidth = 2.6; ctx.stroke();
        ctx.restore();
        if (sp.life >= sp.maxLife) splitHalves.splice(li, 1);
      }

      // 截胡刀光斜劈
      if (slashFx) {
        slashFx.t += dt;
        var slp = Math.min(1, slashFx.t / slashFx.dur);
        var x1 = cx + tc.w * 0.44, y1 = cy - tc.h * 0.44;
        var x2 = cx - tc.w * 0.44, y2 = cy + tc.h * 0.44;
        var curX = x1 + (x2 - x1) * Math.min(1, slp * 2.1);
        var curY = y1 + (y2 - y1) * Math.min(1, slp * 2.1);
        var sla = slp < 0.35 ? 1 : Math.max(0, 1 - (slp - 0.35) / 0.65);
        ctx.save();
        ctx.globalAlpha = sla;
        ctx.strokeStyle = slashFx.color || '#61f2a7'; ctx.shadowColor = slashFx.color || '#4ae898'; ctx.shadowBlur = 32;
        ctx.lineWidth = 22 * sla + 3; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(curX, curY); ctx.stroke();
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 7 * sla + 1.5;
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(curX, curY); ctx.stroke();
        ctx.restore();
        if (slp >= 1) slashFx = null;
      }

      // 金箔／火花／灰燼粒子
      for (var k = particles.length - 1; k >= 0; k--) {
        var p = particles[k]; p.life += dt;
        p.vx *= Math.pow(p.drag, dt * 60);
        p.vy = p.vy * Math.pow(p.drag, dt * 60) + p.g * dt;
        p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt; p.spin += p.vspin * dt;
        var pa = Math.max(0, 1 - p.life / p.maxLife);
        ctx.save();
        ctx.globalAlpha = pa;
        ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        if (p.kind === 'foil') {
          ctx.scale(1, Math.max(0.15, Math.abs(Math.cos(p.spin))));
          ctx.fillRect(-p.size / 2, -p.size * 0.32, p.size, p.size * 0.64);
        } else if (p.kind === 'ash') {
          ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.72);
        } else {
          ctx.beginPath(); ctx.ellipse(0, 0, p.size * 1.35, p.size * 0.45, 0, 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();
        if (p.life >= p.maxLife) particles.splice(k, 1);
      }

      if (particles.length || rings.length || beams.length || shards.length || cracks.length || splitHalves.length || slashFx || shakeAmp > 0) {
        rafId = requestAnimationFrame(tick);
      }
    }

    // ---------- 流程控制（Promise + 跳過／清理守衛） ----------
    var timers = [], resolveDone = null;
    function waitMs(ms) {
      return new Promise(function (resolve) {
        if (!alive) { resolve(false); return; }
        var id = setTimeout(function () { resolve(alive); }, Math.round(ms * scale));
        timers.push(id);
      });
    }

    function cleanup(fadeOut) {
      if (!alive) return;
      alive = false;
      timers.forEach(clearTimeout); timers = [];
      document.removeEventListener('keydown', onKey, true);
      stopLoop();
      fireStinger();
      UI._revealMask = null;
      if (UI.frames) {
        Object.keys(UI.frames).forEach(function (k) {
          var f = UI.frames[k];
          if (f) {
            f.classList.remove('eg-flip', 'eg-win-glow', 'eg-lose-dim');
            f.style.removeProperty('--eg-glow');
          }
        });
      }
      if (UI.game === g && UI.renderFrames) UI.renderFrames();
      gameEl.classList.remove('eg-noir');
      if (fadeOut && root.parentNode) {
        root.classList.add('eg-out');
        setTimeout(function () { if (root.parentNode) root.parentNode.removeChild(root); }, 360);
      } else if (root.parentNode) {
        root.parentNode.removeChild(root);
      }
      if (activeRun && activeRun.root === root) activeRun = null;
      if (resolveDone) { var r0 = resolveDone; resolveDone = null; r0(); }
    }

    function onSkip(ev) {
      if (ev) { ev.preventDefault(); ev.stopPropagation(); }
      cleanup(false);
    }
    function onKey(ev) {
      if (ev.key === 'Escape' || ev.key === ' ' || ev.key === 'Enter') onSkip(ev);
    }
    root.addEventListener('click', onSkip);
    document.addEventListener('keydown', onKey, true);

    activeRun = { root: root, abort: function () { cleanup(false); } };

    return new Promise(function (resolve) {
      resolveDone = resolve;
      (async function runTimeline() {
        // 先鎖住尚未公開的座位，讓方案 3 連鎖 3D 翻牌逐一揭露真實身分與隱藏角色
        var mask = {};
        var toFlip = [];
        var n = g.players.length;
        for (var i = 0; i < n; i++) {
          var s = (UI.me + i) % n;
          var pl = g.players[s];
          if (s === UI.me || pl.revealed) {
            mask[s] = true;
          } else {
            toFlip.push(pl);
          }
        }
        UI._revealMask = mask;
        if (UI.renderFrames) UI.renderFrames();
        skipHint.classList.add('show');

        // 減弱動態模式：跳過粒子／震屏，簡潔揭牌＋軍徽橫幅淡入
        if (reduced) {
          UI._revealMask = null;
          if (UI.renderFrames) UI.renderFrames();
          vignette.classList.add('show');
          var rCamp = isDraw ? null : (hijack ? hijack.trueCamp : (won ? (res.camp || g.players[res.winners[0]].identity) : g.players[UI.me].identity));
          if (rCamp) {
            var rIm = await getEmblemImg(rCamp);
            if (!alive) return;
            setEmblemContent(embWrap, rCamp, rIm);
            embWrap.classList.add('calm');
          }
          bTitle.textContent = isDraw ? '平手' : hijack ? (hijack.isAgent ? '特工截胡奪勝' : '絕密截胡奪勝') : won ? (WIN_TITLE[rCamp] || '單獨獲勝') : '行動失敗';
          bSub.textContent = res.text || '';
          banner.className = 'eg-banner ' + (isDraw || !won ? 'lose' : (rCamp || 'te')) + ' show';
          fireStinger();
          await waitMs(1400);
          cleanup(true);
          return;
        }

        // ---------- 階段 1：方案 3 連鎖 3D 翻牌（逐一亮出全場真實身分，約 0.5x 自然節奏） ----------
        if (toFlip.length) {
          var stepMs = Math.max(150, Math.min(230, Math.round(920 / toFlip.length)));
          for (var fi = 0; fi < toFlip.length; fi++) {
            if (!alive) return;
            var fp = toFlip[fi];
            var fEl = UI.frames && UI.frames[fp.seat];
            if (fEl) {
              fEl.classList.remove('eg-flip');
              void fEl.offsetWidth;
              fEl.classList.add('eg-flip');
            }
            sfxFlip(fi);
            var fpt = seatPt(fp.seat);
            if (fpt) {
              spawnBurst(fpt.x, fpt.y, [CAMP_COL[fp.identity] || '#f4d58d', '#f4d58d'], 12, 'spark');
              startLoop();
            }
            if (!(await waitMs(Math.round(stepMs * 0.58)))) return;
            mask[fp.seat] = true;
            if (UI.updateFrame) UI.updateFrame(fp);
            if (!(await waitMs(Math.round(stepMs * 0.42)))) return;
          }
          if (!(await waitMs(280))) return;
        }

        // ---------- 劇情 A：平手（全員陣亡） ----------
        if (isDraw) {
          gameEl.classList.add('eg-noir');
          vignette.classList.add('show', 'lose');
          if (!(await waitMs(320))) return;
          fireStinger();
          sfxStampThud();
          shakeAmp = 10;
          seal.setAttribute('class', 'eg-seal stamp');
          spawnBurst(cx, cy, ['#c6282f', '#7a1016', '#ff8b8f'], 32, 'spark');
          startLoop();
          bTitle.textContent = '平手';
          bSub.textContent = res.text || '所有人都死亡，沒有人獲勝';
          banner.className = 'eg-banner lose show';
          if (!(await waitMs(2000))) return;
          cleanup(true);
          return;
        }

        // ---------- 劇情 B：特工／絕密截胡反殺彩蛋 ----------
        if (hijack) {
          var fakeCamp = hijack.fakeCamp;
          var fakeCol = CAMP_COL[fakeCamp] || '#6cb8ff';
          var fakeSeats = g.players.filter(function (p) { return p.identity === fakeCamp; }).map(function (p) { return p.seat; });
          fakeSeats.forEach(function (s) {
            var fe = UI.frames && UI.frames[s];
            if (fe) { fe.style.setProperty('--eg-glow', fakeCol); fe.classList.add('eg-win-glow'); }
            var pt = seatPt(s);
            if (pt) beams.push({ x0: pt.x, y0: pt.y, x1: cx, y1: cy, color: fakeCol, t: 0, dur: 0.56 });
          });
          vignette.classList.add('show');
          sfxCharge(0.56);
          startLoop();
          var fakeImP = getEmblemImg(fakeCamp);
          var trueImP = getEmblemImg(hijack.trueCamp);
          if (!(await waitMs(580))) return;

          var fakeIm = await fakeImP;
          if (!alive) return;
          setEmblemContent(embWrap, fakeCamp, fakeIm);
          embWrap.className = 'eg-emblem-wrap slam';
          bTitle.textContent = WIN_TITLE[fakeCamp] || '陣營宣勝';
          bSub.textContent = hijack.blockedName + ' 集滿三張' + (CAMP_NAME[fakeCamp] || '') + '情報……';
          banner.className = 'eg-banner ' + fakeCamp + ' show';
          spawnRing(cx, cy, fakeCol, 280, 9, 320);
          sfxImpactBoom();
          shakeAmp = 8;
          startLoop();
          if (!(await waitMs(980))) return;

          // 截胡者發難！座位發光＋喊話條
          var hSeat = hijack.hijacker ? hijack.hijacker.seat : res.winners[0];
          var hCol = hijack.isAgent ? '#61ea9f' : '#f2cf7c';
          res.winners.forEach(function (ws) {
            var fe = UI.frames && UI.frames[ws];
            if (fe) { fe.style.setProperty('--eg-glow', hCol); fe.classList.add('eg-win-glow'); }
          });
          var hPt = seatPt(hSeat) || { x: cx + 260, y: cy };
          var callX = Math.max(280, Math.min(W - 280, hPt.x + (hPt.x > cx ? -170 : 170)));
          var callY = Math.max(110, Math.min(H - 130, hPt.y - 70));
          callout.style.left = Math.round(callX) + 'px';
          callout.style.top = Math.round(callY) + 'px';
          callout.textContent = '「' + (CAMP_NAME[fakeCamp] || '') + '宣勝？正合我意——' + hijack.hRole + '截胡！」';
          callout.className = 'eg-callout' + (hijack.isAgent ? '' : ' gold') + ' show';
          sfxCrack();
          if (!(await waitMs(860))) return;

          // 一刀斜劈，把原本的軍情／潛伏實圖軍徽劈成兩半噴飛！
          callout.className = 'eg-callout';
          g.players.forEach(function (p) {
            var fe = UI.frames && UI.frames[p.seat];
            if (!fe) return;
            if (res.winners.indexOf(p.seat) < 0) { fe.classList.remove('eg-win-glow'); fe.classList.add('eg-lose-dim'); }
          });
          embWrap.className = 'eg-emblem-wrap';
          embWrap.innerHTML = '';
          banner.className = 'eg-banner';
          sfxHijackSlash();
          shakeAmp = 20;
          slashFx = { t: 0, dur: 0.62, color: hCol };
          spawnSplitHalves(fakeIm, cx, cy, fakeCol);
          spawnBurst(cx, cy, [hCol, '#fff5d1', fakeCol], 56, 'spark');
          startLoop();
          if (!(await waitMs(480))) return;

          // 真正的截胡勝方軍徽轟然降臨！
          var trueIm = await trueImP;
          if (!alive) return;
          fireStinger();
          shakeAmp = 14;
          var tCol = CAMP_COL[hijack.trueCamp] || '#61ea9f';
          spawnRing(cx, cy, tCol, 420, 14, 340);
          spawnRing(cx, cy, '#f5d88b', 330, 7, 255);
          spawnBurst(cx, cy, [tCol, '#f5d78c', '#ffffff', '#2f9658'], 84, 'foil');
          startLoop();
          rays.setAttribute('class', 'eg-rays active');
          setEmblemContent(embWrap, hijack.trueCamp, trueIm);
          embWrap.className = 'eg-emblem-wrap slam';
          bTitle.textContent = hijack.isAgent ? '特工截胡奪勝' : '絕密截胡奪勝';
          bSub.textContent = res.text || '';
          banner.className = 'eg-banner ' + hijack.trueCamp + ' show sheen';
          if (!(await waitMs(2550))) return;
          cleanup(true);
          return;
        }

        // ---------- 劇情 C：我方獲勝（軍情大捷／潛伏得手／特工獲勝／單獨獲勝） ----------
        if (won) {
          var winCamp = res.camp || (g.players[res.winners[0]] && g.players[res.winners[0]].identity) || g.players[UI.me].identity || 'jun';
          var winCol = CAMP_COL[winCamp] || '#e7c068';
          g.players.forEach(function (p) {
            var fe = UI.frames && UI.frames[p.seat];
            if (!fe) return;
            if (res.winners.indexOf(p.seat) >= 0) {
              fe.style.setProperty('--eg-glow', winCol);
              fe.classList.add('eg-win-glow');
            } else {
              fe.classList.add('eg-lose-dim');
            }
          });
          vignette.classList.add('show');
          sfxCharge(0.68);
          res.winners.forEach(function (ws) {
            var pt = seatPt(ws);
            if (pt) beams.push({ x0: pt.x, y0: pt.y, x1: cx, y1: cy, color: winCol, t: 0, dur: 0.66 });
          });
          startLoop();
          var winImP = getEmblemImg(winCamp);
          if (!(await waitMs(700))) return;

          var winIm = await winImP;
          if (!alive) return;
          fireStinger();
          sfxImpactBoom();
          shakeAmp = 16;
          var pal = winCamp === 'jun'
            ? ['#f6d98c', '#7ec7ff', '#ffffff', '#c89b44']
            : winCamp === 'qian'
              ? ['#f6d98c', '#ff7b84', '#ffffff', '#c89b44']
              : ['#f6d98c', '#6df0a8', '#ffffff', '#3da562'];
          spawnRing(cx, cy, '#f5d88b', 420, 14, 340);
          spawnRing(cx, cy, winCol, 340, 8, 255);
          spawnBurst(cx, cy, pal, 80, 'foil');
          spawnBurst(cx, cy, ['#fff8dd', winCol], 52, 'spark');
          startLoop();

          rays.setAttribute('class', 'eg-rays active');
          setEmblemContent(embWrap, winCamp, winIm);
          embWrap.className = 'eg-emblem-wrap slam';
          var titleStr = res.camp
            ? (res.camp === 'te' && res.winners.length > 1 ? '特工同勝' : (WIN_TITLE[res.camp] || '勝利'))
            : '單獨獲勝';
          bTitle.textContent = titleStr;
          bSub.textContent = res.text || '';
          banner.className = 'eg-banner ' + winCamp + ' show sheen';
          if (!(await waitMs(2450))) return;
          cleanup(true);
          return;
        }

        // ---------- 劇情 D：我方落敗（黑色電影退色 → 我方實圖軍徽裂紋＋碎裂噴飛 → 血紅火漆蓋印） ----------
        var myCamp = (g.players[UI.me] && g.players[UI.me].identity) || 'jun';
        var enemyCamp = res.camp || (g.players[res.winners[0]] && g.players[res.winners[0]].identity) || 'qian';
        var enemyCol = CAMP_COL[enemyCamp] || '#ff6f77';
        g.players.forEach(function (p) {
          var fe = UI.frames && UI.frames[p.seat];
          if (!fe) return;
          if (res.winners.indexOf(p.seat) >= 0) {
            fe.style.setProperty('--eg-glow', enemyCol);
            fe.classList.add('eg-win-glow');
          } else {
            fe.classList.add('eg-lose-dim');
          }
        });
        gameEl.classList.add('eg-noir');
        vignette.classList.add('show', 'lose');

        var myIm = await getEmblemImg(myCamp);
        if (!alive) return;
        setEmblemContent(embWrap, myCamp, myIm);
        embWrap.className = 'eg-emblem-wrap crack-shake';

        // 3 道發光裂紋依序撕裂我方軍徽
        var R = embSize * 0.42;
        var crackPaths = [
          [[cx - R * 0.85, cy - R * 0.62], [cx - R * 0.2, cy - R * 0.14], [cx + R * 0.08, cy + R * 0.2], [cx + R * 0.8, cy + R * 0.78]],
          [[cx + R * 0.68, cy - R * 0.9], [cx + R * 0.14, cy - R * 0.18], [cx - R * 0.36, cy + R * 0.3], [cx - R * 0.78, cy + R * 0.86]],
          [[cx - R * 0.1, cy - R * 1.05], [cx + R * 0.12, cy - R * 0.36], [cx - R * 0.08, cy + R * 0.24], [cx + R * 0.22, cy + R * 0.98]]
        ];
        for (var ci = 0; ci < 3; ci++) {
          cracks.push(crackPaths[ci]);
          sfxCrack();
          shakeAmp = 6 + ci * 2.5;
          spawnBurst(cx, cy, ['#ff7b7b', '#ffd0c4'], 16, 'spark');
          startLoop();
          if (!(await waitMs(350))) return;
        }

        // 實圖軍徽轟然碎裂成 14 塊多邊形噴飛！
        cracks = [];
        embWrap.className = 'eg-emblem-wrap';
        embWrap.innerHTML = '';
        fireStinger();
        sfxShatterCrash();
        shakeAmp = 20;
        spawnRing(cx, cy, '#d9484f', 400, 12, 310);
        spawnShatterShards(myIm, cx, cy, CAMP_COL[myCamp]);
        spawnBurst(cx, cy, ['#ff6e75', '#ffd7c2'], 46, 'spark');
        spawnBurst(cx, cy, ['#484542', '#706a62', '#262320', '#964747'], 60, 'ash');
        startLoop();
        if (!(await waitMs(960))) return;

        // 血紅火漆大印重重砸下！
        sfxStampThud();
        shakeAmp = 10;
        seal.setAttribute('class', 'eg-seal stamp');
        spawnBurst(cx, cy, ['#c6282f', '#7a1016', '#ff8b8f'], 30, 'spark');
        startLoop();
        bTitle.textContent = '行動失敗';
        bSub.textContent = res.text || '';
        banner.className = 'eg-banner lose show';
        if (!(await waitMs(2250))) return;
        cleanup(true);
      })();
    });
  };
})(FS);
