/* 畫面模式。整個畫面（選單＋牌桌）畫在一個「舞台」上，再等比縮放到螢幕。
   電腦版：舞台固定 1920×1080，縮放後置中。
   手機版（觸控裝置自動判斷）：橫屏全螢幕。舞台高 760、寬依螢幕橫放比例（比 16:9 窄時寬 1351、加高），所以同樣的元件在手機上比電腦版大約四成；
   直拿時整個舞台轉 90 度（手機往左轉成橫的就是正的），並讓開瀏海／動態島與底部橫條。
   網址加 ?mode=pc 或 ?mode=mobile 可強制；選單的按鈕會記住選擇（localStorage fs-viewmode）。 */
(function () {
  var de = document.documentElement;
  var V = window.FSView = { mob: false, rot: false, s: 1, W: 1920, H: 1080, ox: 0, oy: 0, EDGE: 20 };
  var q = /[?&]mode=(pc|mobile|auto)(?:&|#|$)/.exec(location.search), pref = null;
  try { pref = localStorage.getItem('fs-viewmode'); } catch (e) { /* 不能存就用自動 */ }
  var mm = function (s) { return !!(window.matchMedia && matchMedia(s).matches); };
  V.touch = mm('(hover: none) and (pointer: coarse)') || (navigator.maxTouchPoints > 1 && /iPhone|iPad|iPod|Android|Macintosh/.test(navigator.userAgent) && !mm('(any-pointer: fine)'));
  V.mode = q ? q[1] : (pref === 'pc' || pref === 'mobile') ? pref : 'auto';
  V.mob = V.mode === 'mobile' || (V.mode === 'auto' && V.touch);
  V.ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  V.standalone = !!(navigator.standalone || mm('(display-mode: standalone)') || mm('(display-mode: fullscreen)'));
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
  var inset = function () {   // 瀏海與底部橫條的安全區域
    var d = document.createElement('div');
    d.style.cssText = 'position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
    (document.body || de).appendChild(d);
    var cs = getComputedStyle(d), r = { t: parseFloat(cs.paddingTop) || 0, r: parseFloat(cs.paddingRight) || 0, b: parseFloat(cs.paddingBottom) || 0, l: parseFloat(cs.paddingLeft) || 0 };
    d.parentNode.removeChild(d); return r;
  };
  // 動態島在哪一邊：window.orientation 90＝手機往左轉（上緣在左邊），-90＝往右轉；不知道就兩邊都讓開
  var islandAt = function () {
    var a = typeof window.orientation === 'number' ? window.orientation : (screen.orientation && typeof screen.orientation.angle === 'number' ? screen.orientation.angle : null);
    return a === 90 ? 'l' : (a === -90 || a === 270) ? 'r' : null;
  };
  V.fit = function () {
    var st = document.getElementById('stage');
    var vw = window.innerWidth, vh = window.innerHeight;
    if (!st || !vw || !vh) return;
    var W, H, s, tf;
    if (!V.mob) {
      W = 1920; H = 1080; s = Math.min(vw / W, vh / H);
      V.rot = false; V.ox = (vw - W * s) / 2; V.oy = (vh - H * s) / 2;
      tf = 'translate(' + V.ox + 'px,' + V.oy + 'px) scale(' + s + ')';
    } else {
      var ins = inset(), rot = vh > vw;
      // iPhone 橫拿時左右兩邊都回報安全區，但動態島只在一邊：另一邊只留 EDGE 點。直拿轉 90 度時，底部橫條那端也只留 EDGE 點。
      if (!rot && ins.l > V.EDGE && ins.r > V.EDGE) { var at = islandAt(); if (at === 'l') ins.r = V.EDGE; else if (at === 'r') ins.l = V.EDGE; }
      if (rot && ins.b > V.EDGE) ins.b = V.EDGE;
      var L = rot ? vh - ins.t - ins.b : vw - ins.l - ins.r, Sh = rot ? vw : vh;   // 舞台的寬沿著螢幕長邊
      var A = L / Sh;
      H = 760; W = Math.round(H * A);
      if (W < 1351) { W = 1351; H = Math.round(W / A); }
      s = L / W; V.rot = rot;
      if (rot) { V.ox = vw; V.oy = ins.t; tf = 'translate(' + vw + 'px,' + ins.t + 'px) rotate(90deg) scale(' + s + ')'; }
      else { V.ox = ins.l; V.oy = 0; tf = 'translate(' + ins.l + 'px,0px) scale(' + s + ')'; }
    }
    V.W = W; V.H = H; V.s = s;
    st.style.width = W + 'px'; st.style.height = H + 'px'; st.style.transform = tf;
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
})();
