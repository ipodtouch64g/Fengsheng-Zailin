/* 畫面模式。整個畫面（選單＋牌桌）畫在一個「舞台」上，再等比縮放到螢幕。
   電腦版：舞台固定 1920×1080，縮放後置中（iPad 橫屏使用電腦版時依螢幕比例滿版展開，不留上下黑邊）。
   手機／平板觸控版（自動判斷）：依 Apple HIG 滿版鋪齊整塊螢幕（左右零黑邊），並把靈動島／狀態列／圓角／底部橫條轉換為舞台安全區變數（--safe-t/r/b/l），僅內縮互動內容、底圖完整延伸；
   直拿時整個舞台轉 90 度（手機往左轉成橫的就是正的）。
   網址加 ?mode=pc 或 ?mode=mobile 可強制；選單的按鈕會記住選擇（localStorage fs-viewmode）。 */
(function () {
  var de = document.documentElement;
  var V = window.FSView = { mob: false, rot: false, s: 1, W: 1920, H: 1080, ox: 0, oy: 0, EDGE: 0, CORNER: 10, safe: { t: 0, r: 0, b: 0, l: 0, dashB: 0 } };
  var q = /[?&]mode=(pc|mobile|auto)(?:&|#|$)/.exec(location.search), pref = null;
  try { pref = localStorage.getItem('fs-viewmode'); } catch (e) { /* 不能存就用自動 */ }
  var mm = function (s) { return !!(window.matchMedia && matchMedia(s).matches); };
  var ua = navigator.userAgent || '';
  V.touch = mm('(hover: none) and (pointer: coarse)') || (navigator.maxTouchPoints > 1 && /iPhone|iPad|iPod|Android|Macintosh/.test(ua) && !mm('(any-pointer: fine)'));
  V.mode = q ? q[1] : (pref === 'pc' || pref === 'mobile') ? pref : 'auto';
  V.mob = V.mode === 'mobile' || (V.mode === 'auto' && V.touch);
  V.ipad = /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  V.ios = /iPhone|iPad|iPod/.test(ua) || V.ipad;
  V.standalone = !!(navigator.standalone || mm('(display-mode: standalone)') || mm('(display-mode: fullscreen)'));
  V.iosSa = !!(V.ios && V.standalone);
  V.canFull = !!((de.requestFullscreen || de.webkitRequestFullscreen) && (document.fullscreenEnabled || document.webkitFullscreenEnabled));
  V.isFull = function () { return !!(document.fullscreenElement || document.webkitFullscreenElement); };
  V.setMode = function (m) {
    try { if (m === 'auto') localStorage.removeItem('fs-viewmode'); else localStorage.setItem('fs-viewmode', m); } catch (e) { /* 略過 */ }
    var s = location.search.replace(/([?&])mode=(pc|mobile|auto)(&|$)/, '$1').replace(/[?&]$/, '');
    location.replace(location.pathname + s + location.hash);
  };
  V.goFull = function () {
    if (!V.canFull || V.isFull()) return;
    var lock = function () { try { if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(function () {}); } catch (e) { /* 不支援就算了 */ } };
    try {
      var p = de.requestFullscreen ? de.requestFullscreen({ navigationUI: 'hide' }) : de.webkitRequestFullscreen();
      if (p && p.then) p.then(lock, function () {}); else setTimeout(lock, 300);
    } catch (e) { /* 瀏覽器不允許 */ }
  };
  if (V.mob) de.classList.add('mob');
  if (V.iosSa) de.classList.add('ios-sa');
  var inset = function () {   // 靈動島／瀏海、狀態列與底部橫條的安全區域
    var d = document.createElement('div');
    d.style.cssText = 'position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
    (document.body || de).appendChild(d);
    var cs = getComputedStyle(d), r = { t: parseFloat(cs.paddingTop) || 0, r: parseFloat(cs.paddingRight) || 0, b: parseFloat(cs.paddingBottom) || 0, l: parseFloat(cs.paddingLeft) || 0 };
    d.parentNode.removeChild(d); return r;
  };
  // iOS/iPadOS 26 獨立 PWA 模式（加入主畫面）已知 WebKit Bug (#254868/#313800)：
  // 冷啟動時 window.innerHeight 會少報狀態列高度（約 20~75pt），改以 100lvh/100vh 探針取回真實可視尺寸（同時相容 iPad Split View）
  var fullSize = function () {
    var vw = window.innerWidth, vh = window.innerHeight;
    if (!V.iosSa || !document.body) return { w: vw, h: vh };
    var d = document.createElement('div');
    d.style.cssText = 'position:absolute;left:0;top:0;width:100vw;width:100lvw;height:100vh;height:100lvh;visibility:hidden;pointer-events:none';
    document.body.appendChild(d);
    var pw = d.offsetWidth || vw, ph = d.offsetHeight || vh;
    d.parentNode.removeChild(d);
    if (ph > vh && ph - vh <= 90) vh = ph;
    if (pw > vw && pw - vw <= 90) vw = pw;
    return { w: vw, h: vh };
  };
  // 動態島在哪一邊：window.orientation 90＝手機往左轉（上緣在左邊），-90／270＝往右轉；不知道就兩邊都保留安全距
  var islandAt = function () {
    var a = typeof window.orientation === 'number' ? window.orientation : (screen.orientation && typeof screen.orientation.angle === 'number' ? screen.orientation.angle : null);
    return a === 90 ? 'l' : (a === -90 || a === 270) ? 'r' : null;
  };
  V.fit = function () {
    var st = document.getElementById('stage');
    var sz = fullSize(), vw = sz.w, vh = sz.h;
    if (!st || !vw || !vh) return;
    var W, H, s, tf, ins = inset();
    var safeT = 0, safeR = 0, safeB = 0, safeL = 0;
    if (!V.mob) {
      if (V.ipad && vw >= vh) {
        // iPad 連接鍵盤滑鼠或切換電腦版時：動態依螢幕比例鋪滿，消除 4:3／10:7 上下黑邊
        var ai = vw / vh;
        if (ai >= 16 / 9) { H = 1080; W = Math.round(H * ai); s = vh / H; }
        else { W = 1920; H = Math.round(W / ai); s = vw / W; }
        V.rot = false; V.ox = 0; V.oy = 0;
        tf = 'scale(' + s + ')';
        safeT = Math.ceil(ins.t / s);
        safeR = Math.ceil(ins.r / s);
        safeB = Math.ceil(ins.b / s);
        safeL = Math.ceil(ins.l / s);
      } else {
        W = 1920; H = 1080; s = Math.min(vw / W, vh / H);
        V.rot = false; V.ox = (vw - W * s) / 2; V.oy = (vh - H * s) / 2;
        tf = 'translate(' + V.ox + 'px,' + V.oy + 'px) scale(' + s + ')';
      }
    } else {
      var rot = vh > vw;
      // 舞台永遠鋪滿整塊可視螢幕（左右零黑邊），安全區改由內部 UI 內縮避開
      var L = rot ? vh : vw, Sh = rot ? vw : vh;
      var A = L / Sh;
      H = 760; W = Math.round(H * A);
      if (W < 1351) { W = 1351; H = Math.round(W / A); }
      s = L / W; V.rot = rot;
      if (rot) { V.ox = vw; V.oy = 0; tf = 'translate(' + vw + 'px,0px) rotate(90deg) scale(' + s + ')'; }
      else { V.ox = 0; V.oy = 0; tf = 'scale(' + s + ')'; }

      var it = ins.t, ir = ins.r, ib = ins.b, il = ins.l;
      // iPhone 橫拿時系統左右對稱回報 safe-area-inset（如 59px/59px），但靈動島只在一邊：
      // 另一邊無靈動島，僅留極小圓角安全內距（CORNER=10pt），不留黑邊也不浪費畫面
      if (!rot && il >= 30 && ir >= 30) {
        var at = islandAt();
        if (at === 'l') ir = Math.min(ir, V.CORNER);
        else if (at === 'r') il = Math.min(il, V.CORNER);
      }
      if (rot) {
        // 舞台順時針轉 90 度：螢幕上緣(靈動島)→舞台左緣、螢幕下緣(Home 條)→舞台右緣
        safeL = Math.ceil(it / s);
        safeR = Math.ceil(Math.min(ib, 18) / s);
        safeT = Math.ceil(ir / s);
        safeB = Math.ceil(il / s);
      } else {
        safeT = Math.ceil(it / s);
        safeR = Math.ceil(ir / s);
        safeB = Math.ceil(ib / s);
        safeL = Math.ceil(il / s);
      }
    }
    // 底部手牌區安全抬升：手機橫屏高度較緊（H≈760）只微抬避開 Home 指示條，平板高螢幕給予完整安全距
    var dashB = safeB > 0 ? Math.min(safeB, (V.mob && H < 820) ? 14 : 28) : 0;
    V.safe = { t: safeT, r: safeR, b: safeB, l: safeL, dashB: dashB };
    V.W = W; V.H = H; V.s = s;
    st.style.width = W + 'px'; st.style.height = H + 'px'; st.style.transform = tf;
    de.style.setProperty('--safe-t', safeT + 'px');
    de.style.setProperty('--safe-r', safeR + 'px');
    de.style.setProperty('--safe-b', safeB + 'px');
    de.style.setProperty('--safe-l', safeL + 'px');
    de.style.setProperty('--safe-dash-b', dashB + 'px');
    de.classList.toggle('rot', V.rot);
    if (V.onfit) V.onfit();
  };
  // 螢幕上的點 → 舞台座標
  V.toStage = function (cx, cy) {
    return V.rot ? { x: (cy - V.oy) / V.s, y: (V.ox - cx) / V.s } : { x: (cx - V.ox) / V.s, y: (cy - V.oy) / V.s };
  };
  window.addEventListener('resize', V.fit);
  window.addEventListener('orientationchange', function () { setTimeout(V.fit, 60); setTimeout(V.fit, 400); });
  if (window.visualViewport) window.visualViewport.addEventListener('resize', V.fit);
  document.addEventListener('DOMContentLoaded', V.fit);
  window.addEventListener('load', function () {
    V.fit();
    if (V.iosSa) { setTimeout(V.fit, 120); setTimeout(V.fit, 450); setTimeout(V.fit, 1000); }
  });
  if (V.iosSa) {
    window.addEventListener('pageshow', V.fit);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) { V.fit(); setTimeout(V.fit, 200); }
    });
    window.addEventListener('focusout', function () {
      window.scrollTo(0, 0);
      setTimeout(function () { window.scrollTo(0, 0); }, 80);
    });
  }
})();
