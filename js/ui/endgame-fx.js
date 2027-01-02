// 風聲再臨・AAA 終局電影級過場引擎（GSAP 3 × Three.js WebGL2 PBR 3D × 自訂 GLSL Shaders）：
// 1. 方案 3：GSAP 3D 連鎖翻牌＋WebGL 座位火花爆裂
// 2. 方案 1 勝利：3D 彎曲流光能量絲帶匯聚 → 內爆聚能 → 頓幀＋變形寬銀幕光斑＋GLSL 體積聖光＆色散衝擊波 → 3D 實圖軍徽砸落＋140 片 PBR 金屬金箔翻飛＋逐字鎏金書法
// 3. 方案 1 落敗：GLSL 有機 Voronoi 熔岩裂紋蔓延 → 28 塊真實 3D 厚度實圖軍徽碎塊朝鏡頭翻滾爆裂＋體積煙塵 → 3D 浮雕亮面血紅火漆大印重砸＋3D 熔蠟液滴飛濺
// 4. 特工／絕密截胡彩蛋：完整假勝利 → 時間凍結冷色退潮 → GLSL 弧形月牙斬擊＋110ms 頓幀 → 實圖軍徽 3D 斜劈成兩大塊翻滾飛散 → 特工 3D 超新星降臨
// 預設自然 0.5x 電影節奏，點擊／Esc／空白鍵即時跳過；結束即銷毀 WebGL Context 與 rAF（平時 0% 耗電、0 VRAM 駐留）。
var FS = globalThis.FS || (globalThis.FS = {});
(function (S) {
  'use strict';
  var UI = S.UI, V = window.FSView, U = UI._;
  var $ = U.$, el = U.el, esc = U.esc;

  var CAMP_HEX = { jun: 0x5cb4ff, qian: 0xff5a64, te: 0x52eb9a };
  var CAMP_CSS = { jun: '#6cb8ff', qian: '#ff6f77', te: '#61ea9f' };
  var CAMP_NAME = { jun: '軍情', qian: '潛伏', te: '特工' };
  var WIN_TITLE = { jun: '軍情大捷', qian: '潛伏得手', te: '特工獲勝' };

  var activeRun = null;

  // ---------- 實圖軍徽取得（複用 UI.emblemImgs 零重複請求） ----------
  function getEmblemImg(camp) {
    var cached = UI.emblemImgs && UI.emblemImgs[camp];
    if (cached && cached.complete && cached.naturalWidth > 0) return Promise.resolve(cached);
    return new Promise(function (resolve) {
      var done = false, timer = setTimeout(function () { if (!done) { done = true; resolve(null); } }, 650);
      var im = new Image();
      im.crossOrigin = 'anonymous';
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

  // 把軍徽轉成高解析度正方 Canvas（同時提供 WebGL 紋理與 Alpha 輪廓採樣器，保證 Voronoi 碎塊零透明空殼）
  function prepareEmblemCanvas(im, camp) {
    var sz = 512, c = document.createElement('canvas');
    c.width = sz; c.height = sz;
    var ctx = c.getContext('2d');
    if (im && im.naturalWidth > 0) {
      var s = Math.min(sz / im.naturalWidth, sz / im.naturalHeight);
      var dw = im.naturalWidth * s, dh = im.naturalHeight * s;
      ctx.drawImage(im, (sz - dw) / 2, (sz - dh) / 2, dw, dh);
    } else {
      // 備援金屬盾徽（離線缺圖時）
      var col = CAMP_CSS[camp] || '#6cb8ff';
      var gr = ctx.createRadialGradient(256, 210, 20, 256, 256, 210);
      gr.addColorStop(0, col); gr.addColorStop(1, '#0c1822');
      ctx.fillStyle = gr;
      ctx.beginPath(); ctx.arc(256, 256, 205, 0, Math.PI * 2); ctx.fill();
      ctx.lineWidth = 14; ctx.strokeStyle = '#e6cf95'; ctx.stroke();
      ctx.fillStyle = '#fff5d8'; ctx.font = '900 84px "Noto Serif TC", serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(CAMP_NAME[camp] || '風聲', 256, 256);
    }
    var alphaData = null;
    try { alphaData = ctx.getImageData(0, 0, sz, sz).data; } catch (e) { alphaData = null; }

    // 計算實圖非透明輪廓的 2D 凸包（單位 [-0.5, 0.5]），徹底杜絕 Voronoi 碎塊與斜劈雙半出現透明方框邊牆
    var hull = null;
    if (alphaData) {
      var pts = [];
      for (var gy = 0; gy < sz; gy += 6) {
        var minX = -1, maxX = -1;
        for (var gx = 0; gx < sz; gx += 4) {
          if (alphaData[(gy * sz + gx) * 4 + 3] > 90) {
            if (minX < 0) minX = gx;
            maxX = gx;
          }
        }
        if (minX >= 0) {
          var ny = 0.5 - gy / (sz - 1);
          pts.push([minX / (sz - 1) - 0.5, ny]);
          if (maxX !== minX) pts.push([maxX / (sz - 1) - 0.5, ny]);
        }
      }
      if (pts.length >= 3) {
        pts.sort(function (a, b) { return a[0] !== b[0] ? a[0] - b[0] : a[1] - b[1]; });
        var cross = function (o, a, b) { return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); };
        var lo = [], hi = [];
        for (var p0 = 0; p0 < pts.length; p0++) {
          while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], pts[p0]) <= 0) lo.pop();
          lo.push(pts[p0]);
        }
        for (var p1 = pts.length - 1; p1 >= 0; p1--) {
          while (hi.length >= 2 && cross(hi[hi.length - 2], hi[hi.length - 1], pts[p1]) <= 0) hi.pop();
          hi.push(pts[p1]);
        }
        lo.pop(); hi.pop();
        var merged = lo.concat(hi);
        // 往內微縮 2.5% 確保 3D 倒角邊牆緊貼實體金屬輪廓
        hull = merged.map(function (pt) { return [pt[0] * 0.975, pt[1] * 0.975]; });
      }
    }
    if (!hull || hull.length < 3) {
      hull = [];
      for (var ai = 0; ai < 16; ai++) {
        var a0 = (ai / 16) * Math.PI * 2;
        hull.push([Math.cos(a0) * 0.43, Math.sin(a0) * 0.43]);
      }
    }

    return {
      canvas: c,
      hull: hull,
      isOpaqueUV: function (u, v) {
        if (!alphaData) return ((u - 0.5) * (u - 0.5) + (v - 0.5) * (v - 0.5)) <= 0.22;
        var px = Math.max(0, Math.min(sz - 1, Math.round(u * (sz - 1))));
        var py = Math.max(0, Math.min(sz - 1, Math.round((1 - v) * (sz - 1))));
        return alphaData[(py * sz + px) * 4 + 3] > 65;
      }
    };
  }

  // 生成 512×512 浮雕火漆印章的 Diffuse＋Bump 紋理（深紅漆面、細密壓邊、凹雕襯線字樣）
  function buildWaxSealTextures(topTxt, botTxt) {
    var sz = 512;
    var diff = document.createElement('canvas'); diff.width = sz; diff.height = sz;
    var dc = diff.getContext('2d');
    var bg = dc.createRadialGradient(210, 190, 24, 256, 256, 252);
    bg.addColorStop(0, '#c8262e'); bg.addColorStop(0.52, '#8b1118'); bg.addColorStop(0.84, '#5a080d'); bg.addColorStop(1, '#320306');
    dc.fillStyle = bg; dc.fillRect(0, 0, sz, sz);
    // 細緻蠟面有機斑駁噪點
    for (var i = 0; i < 650; i++) {
      var rx = Math.random() * sz, ry = Math.random() * sz, rr = 1.5 + Math.random() * 5;
      dc.fillStyle = i % 2 ? 'rgba(255,120,115,0.035)' : 'rgba(20,0,2,0.06)';
      dc.beginPath(); dc.arc(rx, ry, rr, 0, Math.PI * 2); dc.fill();
    }
    // 內壓環槽陰影與反光
    dc.strokeStyle = 'rgba(38,2,5,0.85)'; dc.lineWidth = 14;
    dc.beginPath(); dc.arc(256, 256, 188, 0, Math.PI * 2); dc.stroke();
    dc.strokeStyle = 'rgba(255,165,152,0.45)'; dc.lineWidth = 4;
    dc.beginPath(); dc.arc(256, 256, 180, 0, Math.PI * 2); dc.stroke();
    dc.setLineDash([12, 8]); dc.strokeStyle = 'rgba(255,198,184,0.68)'; dc.lineWidth = 4;
    dc.beginPath(); dc.arc(256, 256, 166, 0, Math.PI * 2); dc.stroke();
    dc.setLineDash([]);
    // 凹雕「行動／失敗」鎏紅書法字
    dc.textAlign = 'center'; dc.textBaseline = 'middle';
    dc.font = '900 104px "Noto Serif TC", "Songti TC", serif';
    dc.fillStyle = 'rgba(35,2,4,0.9)';
    dc.fillText(topTxt, 253, 198); dc.fillText(botTxt, 253, 314);
    dc.fillStyle = '#ffdcd2';
    dc.fillText(topTxt, 257, 202); dc.fillText(botTxt, 257, 318);

    // 高度凹凸貼圖（Bump Map：白色凸起、黑色凹陷）
    var bump = document.createElement('canvas'); bump.width = sz; bump.height = sz;
    var bc = bump.getContext('2d');
    bc.fillStyle = '#808080'; bc.fillRect(0, 0, sz, sz);
    var br = bc.createRadialGradient(256, 256, 165, 256, 256, 245);
    br.addColorStop(0, '#727272'); br.addColorStop(0.55, '#dcdcdc'); br.addColorStop(0.82, '#ffffff'); br.addColorStop(1, '#505050');
    bc.fillStyle = br; bc.fillRect(0, 0, sz, sz);
    bc.strokeStyle = '#303030'; bc.lineWidth = 14;
    bc.beginPath(); bc.arc(256, 256, 188, 0, Math.PI * 2); bc.stroke();
    bc.strokeStyle = '#e5e5e5'; bc.lineWidth = 5; bc.setLineDash([12, 8]);
    bc.beginPath(); bc.arc(256, 256, 166, 0, Math.PI * 2); bc.stroke();
    bc.setLineDash([]);
    bc.textAlign = 'center'; bc.textBaseline = 'middle';
    bc.font = '900 104px "Noto Serif TC", "Songti TC", serif';
    bc.fillStyle = '#e8e8e8';
    bc.fillText(topTxt, 256, 200); bc.fillText(botTxt, 256, 316);
    return { diff: diff, bump: bump };
  }

  // ---------- 數學工具：Sutherland-Hodgman 精確凸 Voronoi 碎塊生成 ----------
  function clipPolyHalfPlane(poly, ax, ay, nx, ny) {
    var out = [], len = poly.length;
    if (!len) return out;
    for (var i = 0; i < len; i++) {
      var p1 = poly[i], p2 = poly[(i + 1) % len];
      var d1 = (p1[0] - ax) * nx + (p1[1] - ay) * ny;
      var d2 = (p2[0] - ax) * nx + (p2[1] - ay) * ny;
      if (d1 >= 0) {
        out.push(p1);
        if (d2 < 0) {
          var t = d1 / (d1 - d2);
          out.push([p1[0] + (p2[0] - p1[0]) * t, p1[1] + (p2[1] - p1[1]) * t]);
        }
      } else if (d2 >= 0) {
        var t2 = d1 / (d1 - d2);
        out.push([p1[0] + (p2[0] - p1[0]) * t2, p1[1] + (p2[1] - p1[1]) * t2]);
      }
    }
    return out;
  }

  function generateVoronoiCells(basePoly, halfW, count) {
    var seeds = [];
    // 內圈碎片密集、外圈大塊飛散（真實受衝擊碎裂物理分佈）
    var golden = 2.399963229728653;
    for (var i = 0; i < count; i++) {
      var frac = (i + 0.5) / count;
      var r = Math.pow(frac, 0.62) * halfW * 0.88;
      var ang = i * golden + (Math.random() - 0.5) * 0.35;
      seeds.push([Math.cos(ang) * r, Math.sin(ang) * r]);
    }
    var cells = [];
    for (var a = 0; a < seeds.length; a++) {
      var poly = basePoly.slice();
      var sx = seeds[a][0], sy = seeds[a][1];
      for (var b = 0; b < seeds.length; b++) {
        if (a === b) continue;
        var mx = (sx + seeds[b][0]) * 0.5, my = (sy + seeds[b][1]) * 0.5;
        var nx = sx - seeds[b][0], ny = sy - seeds[b][1];
        poly = clipPolyHalfPlane(poly, mx, my, nx, ny);
        if (poly.length < 3) break;
      }
      if (poly.length >= 3) {
        var cx = 0, cy = 0;
        for (var k = 0; k < poly.length; k++) { cx += poly[k][0]; cy += poly[k][1]; }
        cx /= poly.length; cy /= poly.length;
        cells.push({ poly: poly, cx: cx, cy: cy });
      }
    }
    return cells;
  }

  // ---------- 程式合成電影級 Foley 音效（沿用 Main.audioCtx 與音樂音量設定，靜音零開銷） ----------
  function foleyCtx() {
    var vol = S.Main && S.Main.sfxVol ? S.Main.sfxVol() : 0;
    if (!(vol > 0) || document.hidden) return null;
    var ac = S.Main && S.Main.audioCtx ? S.Main.audioCtx() : null;
    if (!ac) return null;
    if (S.Main && S.Main.suspendAudioLater) S.Main.suspendAudioLater(4200);
    return { ac: ac, vol: Math.min(1, vol) };
  }

  function sfxFlip(idx) {
    var f = foleyCtx(); if (!f) return;
    var ac = f.ac, now = ac.currentTime, o = ac.createOscillator(), g = ac.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(340 + idx * 60, now);
    o.frequency.exponentialRampToValueAtTime(720 + idx * 80, now + 0.085);
    g.gain.setValueAtTime(0.001, now);
    g.gain.exponentialRampToValueAtTime(0.12 * f.vol, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    o.connect(g); g.connect(ac.destination); o.start(now); o.stop(now + 0.16);
  }

  function sfxChargeImplode(dur) {
    var f = foleyCtx(); if (!f) return;
    var ac = f.ac, now = ac.currentTime;
    var o1 = ac.createOscillator(), o2 = ac.createOscillator(), g = ac.createGain();
    var flt = ac.createBiquadFilter(); flt.type = 'lowpass';
    o1.type = 'sawtooth'; o2.type = 'sine';
    o1.frequency.setValueAtTime(92, now); o1.frequency.exponentialRampToValueAtTime(310, now + dur);
    o2.frequency.setValueAtTime(184, now); o2.frequency.exponentialRampToValueAtTime(620, now + dur);
    flt.frequency.setValueAtTime(180, now); flt.frequency.exponentialRampToValueAtTime(2200, now + dur);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.12 * f.vol, now + dur * 0.88);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur + 0.05);
    o1.connect(flt); o2.connect(flt); flt.connect(g); g.connect(ac.destination);
    o1.start(now); o2.start(now); o1.stop(now + dur + 0.08); o2.stop(now + dur + 0.08);
  }

  function sfxSubBoom(power) {
    var f = foleyCtx(); if (!f) return;
    var ac = f.ac, now = ac.currentTime, p = power || 1;
    var sub = ac.createOscillator(), sg = ac.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(135, now); sub.frequency.exponentialRampToValueAtTime(30, now + 0.85);
    sg.gain.setValueAtTime(0.38 * p * f.vol, now); sg.gain.exponentialRampToValueAtTime(0.001, now + 0.92);
    sub.connect(sg); sg.connect(ac.destination); sub.start(now); sub.stop(now + 0.95);
    // 電影金屬空氣衝擊波
    var buf = ac.createBuffer(1, Math.floor(ac.sampleRate * 0.45), ac.sampleRate);
    var d = buf.getChannelData(0);
    for (var i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 2.0);
    var src = ac.createBufferSource(); src.buffer = buf;
    var lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(1400, now); lp.frequency.exponentialRampToValueAtTime(160, now + 0.45);
    var ng = ac.createGain(); ng.gain.value = 0.22 * p * f.vol;
    src.connect(lp); lp.connect(ng); ng.connect(ac.destination); src.start(now);
  }

  function sfxCrack(step) {
    var f = foleyCtx(); if (!f) return;
    var ac = f.ac, now = ac.currentTime;
    var buf = ac.createBuffer(1, Math.floor(ac.sampleRate * 0.16), ac.sampleRate);
    var d = buf.getChannelData(0);
    for (var i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 2.4);
    var src = ac.createBufferSource(); src.buffer = buf;
    var bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1600 + step * 420; bp.Q.value = 3.2;
    var g = ac.createGain(); g.gain.value = 0.28 * f.vol;
    src.connect(bp); bp.connect(g); g.connect(ac.destination); src.start(now);
  }

  function sfxShatterCrash() {
    var f = foleyCtx(); if (!f) return;
    var ac = f.ac, now = ac.currentTime;
    var buf = ac.createBuffer(1, Math.floor(ac.sampleRate * 0.85), ac.sampleRate);
    var d = buf.getChannelData(0);
    for (var i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 1.35);
    var src = ac.createBufferSource(); src.buffer = buf;
    var hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1050;
    var g = ac.createGain(); g.gain.setValueAtTime(0.32 * f.vol, now); g.gain.exponentialRampToValueAtTime(0.001, now + 0.85);
    src.connect(hp); hp.connect(g); g.connect(ac.destination); src.start(now);
    sfxSubBoom(1.1);
  }

  function sfxFreezeDrop() {
    var f = foleyCtx(); if (!f) return;
    var ac = f.ac, now = ac.currentTime, o = ac.createOscillator(), g = ac.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(420, now); o.frequency.exponentialRampToValueAtTime(48, now + 0.32);
    g.gain.setValueAtTime(0.26 * f.vol, now); g.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
    o.connect(g); g.connect(ac.destination); o.start(now); o.stop(now + 0.38);
  }

  function sfxKatanaSlash() {
    var f = foleyCtx(); if (!f) return;
    var ac = f.ac, now = ac.currentTime;
    // 鋼刀高速劃空嘯音＋高頻金屬鳴響
    var o = ac.createOscillator(), o2 = ac.createOscillator(), g = ac.createGain();
    o.type = 'sawtooth'; o2.type = 'sine';
    o.frequency.setValueAtTime(2400, now); o.frequency.exponentialRampToValueAtTime(240, now + 0.24);
    o2.frequency.setValueAtTime(3600, now); o2.frequency.exponentialRampToValueAtTime(980, now + 0.32);
    g.gain.setValueAtTime(0.22 * f.vol, now); g.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
    o.connect(g); o2.connect(g); g.connect(ac.destination);
    o.start(now); o2.start(now); o.stop(now + 0.36); o2.stop(now + 0.36);
    sfxShatterCrash();
  }

  // ---------- 輔助：解析截胡資訊與舞台座標 ----------
  function parseHijack(res, g) {
    var m = /（([^（）]+?)\s*的宣勝因此失敗）/.exec(res.text || '');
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
    return { blocked: blocked, blockedName: blockedName, fakeCamp: fakeCamp, hijacker: hijacker, hRole: hRole, isAgent: isAgent, trueCamp: trueCamp };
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

  // ---------- GLSL Shaders 集合（丁達爾聖光、色散衝擊波、Voronoi 熔岩軍徽、弧形斬擊、流光絲帶、GPU 粒子） ----------
  var GLSL_NOISE =
    'float hash21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}\n' +
    'float vnoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);float a=hash21(i),b=hash21(i+vec2(1.0,0.0)),c=hash21(i+vec2(0.0,1.0)),d=hash21(i+vec2(1.0,1.0));return mix(mix(a,b,f.x),mix(c,d,f.x),f.y);}\n' +
    'float fbm(vec2 p){float v=0.0,a=0.5;for(int i=0;i<3;i++){v+=a*vnoise(p);p*=2.04;a*=0.5;}return v;}\n';

  var GODRAYS_VERT = 'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}';
  var GODRAYS_FRAG =
    'uniform float uTime;uniform float uOpacity;uniform vec3 uColA;uniform vec3 uColB;\n' +
    'varying vec2 vUv;\n' + GLSL_NOISE +
    'void main(){\n' +
    '  if(uOpacity < 0.005) discard;\n' +
    '  vec2 p = vUv * 2.0 - 1.0;\n' +
    '  float r = length(p);\n' +
    '  if(r > 1.0) discard;\n' +
    '  float ang = atan(p.y, p.x);\n' +
    '  float ray1 = pow(0.5 + 0.5 * sin(ang * 14.0 + uTime * 0.45), 3.0);\n' +
    '  float ray2 = pow(0.5 + 0.5 * sin(ang * 9.0 - uTime * 0.32 + 1.4), 2.5);\n' +
    '  float mist = fbm(vec2(ang * 2.6 + uTime * 0.14, r * 3.2 - uTime * 0.55));\n' +
    '  float rays = (ray1 * 0.65 + ray2 * 0.45) * (0.45 + 0.85 * mist);\n' +
    '  float core = exp(-r * 3.1) * 1.15;\n' +
    '  float falloff = smoothstep(1.0, 0.08, r);\n' +
    '  float val = (rays * 0.72 + core) * falloff;\n' +
    '  vec3 col = mix(uColB, uColA, clamp(core * 0.85 + ray1 * 0.4, 0.0, 1.0));\n' +
    '  col += vec3(1.0, 0.96, 0.85) * exp(-r * 5.2) * 0.85;\n' +
    '  gl_FragColor = vec4(col * val * uOpacity, clamp(val * uOpacity, 0.0, 1.0));\n' +
    '}';

  var SHOCK_FRAG =
    'uniform float uProg;uniform float uTime;uniform vec3 uCol;uniform float uStrength;\n' +
    'varying vec2 vUv;\n' + GLSL_NOISE +
    'void main(){\n' +
    '  vec2 p = vUv * 2.0 - 1.0;\n' +
    '  float r = length(p);\n' +
    '  float rad = mix(0.08, 0.96, uProg);\n' +
    '  if(r > 1.0 || abs(r - rad * 0.92) > 0.22) discard;\n' +
    '  float ang = atan(p.y, p.x);\n' +
    '  float n = (fbm(vec2(ang * 4.5, r * 6.0 - uTime * 2.4)) - 0.5) * 0.032;\n' +
    '  float w = mix(0.038, 0.011, uProg);\n' +
    '  float ringR = exp(-pow((r - (rad + 0.012 + n)) / w, 2.0));\n' +
    '  float ringG = exp(-pow((r - (rad + n)) / w, 2.0));\n' +
    '  float ringB = exp(-pow((r - (rad - 0.012 + n)) / w, 2.0));\n' +
    '  float core = exp(-pow((r - (rad + n)) / (w * 0.34), 2.0)) * 0.72;\n' +
    '  float inner = exp(-pow((r - (rad * 0.80)) / (w * 0.45), 2.0)) * 0.34;\n' +
    '  float fade = (1.0 - smoothstep(0.55, 1.0, uProg)) * smoothstep(0.0, 0.06, uProg);\n' +
    '  vec3 chrom = vec3(ringR, ringG, ringB);\n' +
    '  vec3 col = (uCol * chrom * 0.95 + vec3(1.0, 0.97, 0.88) * core + uCol * inner * 0.75);\n' +
    '  float alpha = clamp((max(max(ringR, ringG), ringB) * 0.85 + core * 0.7 + inner * 0.5) * fade * uStrength * 0.78, 0.0, 1.0);\n' +
    '  gl_FragColor = vec4(col * fade * uStrength * 0.78, alpha);\n' +
    '}';

  var EMBLEM_FRAG =
    'uniform sampler2D uMap;uniform float uCrack;uniform float uSheen;uniform float uFlash;uniform vec3 uCrackCol;uniform float uTime;\n' +
    'varying vec2 vUv;\n' +
    'vec2 hash22(vec2 p){p=vec2(dot(p,vec2(127.1,311.7)),dot(p,vec2(269.5,183.3)));return fract(sin(p)*43758.5453);}\n' +
    'float voronoiEdge(vec2 x){\n' +
    '  vec2 n=floor(x), f=fract(x); float md=8.0, md2=8.0;\n' +
    '  for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){\n' +
    '    vec2 g=vec2(float(i),float(j)); vec2 o=hash22(n+g);\n' +
    '    vec2 r=g+o-f; float d=dot(r,r);\n' +
    '    if(d<md){md2=md;md=d;} else if(d<md2){md2=d;}\n' +
    '  }\n' +
    '  return sqrt(md2)-sqrt(md);\n' +
    '}\n' +
    'void main(){\n' +
    '  vec4 tex = texture2D(uMap, vUv);\n' +
    '  if(tex.a < 0.08) discard;\n' +
    '  vec3 col = tex.rgb;\n' +
    '  float diag = (vUv.x * 0.8 + vUv.y * 0.55) - uSheen;\n' +
    '  float sheen = exp(-diag * diag * 42.0) * 0.72;\n' +
    '  col += vec3(1.0, 0.94, 0.74) * sheen;\n' +
    '  if(uCrack > 0.001){\n' +
    '    vec2 p = vUv * 2.0 - 1.0;\n' +
    '    float distC = length(p);\n' +
    '    float reach = smoothstep(uCrack * 1.18 + 0.05, uCrack * 1.18 - 0.35, distC);\n' +
    '    float edge = voronoiEdge(p * 3.8 + vec2(1.7, 2.3));\n' +
    '    float edge2 = voronoiEdge(p * 7.2 - vec2(0.8, 1.1));\n' +
    '    float crackW = mix(0.025, 0.095, uCrack);\n' +
    '    float line1 = (1.0 - smoothstep(0.0, crackW, edge)) * reach;\n' +
    '    float line2 = (1.0 - smoothstep(0.0, crackW * 0.55, edge2)) * reach * smoothstep(0.35, 0.95, uCrack) * 0.65;\n' +
    '    float crack = clamp(line1 + line2, 0.0, 1.0);\n' +
    '    float hot = (1.0 - smoothstep(0.0, crackW * 0.32, edge)) * reach;\n' +
    '    float pulse = 0.85 + 0.25 * sin(uTime * 22.0);\n' +
    '    col = mix(col * (1.0 - uCrack * 0.32), uCrackCol * 2.6 * pulse, crack);\n' +
    '    col += vec3(1.0, 0.96, 0.88) * hot * 2.8;\n' +
    '  }\n' +
    '  col += vec3(1.0, 0.97, 0.9) * uFlash;\n' +
    '  gl_FragColor = vec4(col, tex.a);\n' +
    '  #include <tonemapping_fragment>\n' +
    '  #include <colorspace_fragment>\n' +
    '}';

  var SLASH_FRAG =
    'uniform float uProg;uniform vec3 uCol;\n' +
    'varying vec2 vUv;\n' +
    'void main(){\n' +
    '  vec2 p = vUv * 2.0 - 1.0;\n' +
    '  float c = 0.848, s = 0.530;\n' +
    '  vec2 q = vec2(p.x * c + p.y * s, -p.x * s + p.y * c);\n' +
    '  float arc = q.y - 0.14 * (q.x * q.x - 0.45);\n' +
    '  if(abs(arc) > 0.34) discard;\n' +
    '  float head = mix(-1.2, 1.35, smoothstep(0.0, 0.42, uProg));\n' +
    '  float tail = mix(-1.35, 1.15, smoothstep(0.18, 1.0, uProg));\n' +
    '  float along = smoothstep(tail, tail + 0.32, q.x) * (1.0 - smoothstep(head - 0.14, head, q.x));\n' +
    '  if(along < 0.002) discard;\n' +
    '  float taper = clamp(1.0 - abs(q.x) * 0.65, 0.12, 1.0);\n' +
    '  float w = mix(0.095, 0.025, uProg) * taper;\n' +
    '  float core = exp(-pow(arc / (w * 0.28), 2.0)) * along;\n' +
    '  float glowR = exp(-pow((arc - 0.014) / w, 2.0)) * along;\n' +
    '  float glowG = exp(-pow(arc / w, 2.0)) * along;\n' +
    '  float glowB = exp(-pow((arc + 0.014) / w, 2.0)) * along;\n' +
    '  float fade = 1.0 - smoothstep(0.58, 1.0, uProg);\n' +
    '  vec3 col = uCol * vec3(glowR, glowG, glowB) * 2.2 + vec3(1.0, 0.99, 0.94) * core * 2.8;\n' +
    '  float a = clamp((max(glowG, core)) * fade, 0.0, 1.0);\n' +
    '  gl_FragColor = vec4(col * fade, a);\n' +
    '}';

  var RIBBON_FRAG =
    'uniform float uHead;uniform float uTail;uniform vec3 uCol;uniform float uTime;\n' +
    'varying vec2 vUv;\n' + GLSL_NOISE +
    'void main(){\n' +
    '  float vis = smoothstep(uTail - 0.08, uTail + 0.16, vUv.x) * (1.0 - smoothstep(uHead - 0.06, uHead + 0.02, vUv.x));\n' +
    '  float core = 1.0 - abs(vUv.y * 2.0 - 1.0);\n' +
    '  float n = 0.65 + 0.55 * fbm(vec2(vUv.x * 8.0 - uTime * 5.0, vUv.y * 3.0));\n' +
    '  float tip = exp(-pow((vUv.x - uHead) / 0.09, 2.0));\n' +
    '  vec3 col = mix(uCol * 1.4, vec3(1.0, 0.97, 0.85), clamp(pow(core, 2.0) * 0.7 + tip * 0.8, 0.0, 1.0));\n' +
    '  float a = clamp(vis * pow(core, 1.3) * n, 0.0, 1.0);\n' +
    '  gl_FragColor = vec4(col * a * 1.6, a);\n' +
    '}';

  var PARTICLE_VERT =
    'attribute float aSize;attribute vec3 aColor;attribute float aAlpha;attribute float aSoft;\n' +
    'varying vec3 vColor;varying float vAlpha;varying float vSoft;\n' +
    'void main(){\n' +
    '  vColor = aColor; vAlpha = aAlpha; vSoft = aSoft;\n' +
    '  vec4 mv = modelViewMatrix * vec4(position, 1.0);\n' +
    '  gl_PointSize = clamp(aSize * (260.0 / max(1.0, -mv.z)), 1.0, 140.0);\n' +
    '  gl_Position = projectionMatrix * mv;\n' +
    '}';

  var PARTICLE_FRAG =
    'varying vec3 vColor;varying float vAlpha;varying float vSoft;\n' +
    'void main(){\n' +
    '  vec2 uv = gl_PointCoord * 2.0 - 1.0;\n' +
    '  float d = dot(uv, uv);\n' +
    '  if(d > 1.0) discard;\n' +
    '  float falloff = mix(pow(1.0 - d, 2.4), exp(-d * 3.4), vSoft);\n' +
    '  float core = mix(pow(1.0 - d, 7.0) * 0.7, 0.0, vSoft);\n' +
    '  gl_FragColor = vec4((vColor + vec3(core)) * falloff * vAlpha, falloff * vAlpha);\n' +
    '}';

  // ---------- 建置 DOM 骨架（全 SVG 零系統 Emoji） ----------
  function buildOverlay(cx, cy, ey, by) {
    var root = el('div');
    root.id = 'endgame-fx';
    root.style.setProperty('--eg-cx', Math.round(cx) + 'px');
    root.style.setProperty('--eg-cy', Math.round(cy) + 'px');
    root.style.setProperty('--eg-ey', Math.round(ey) + 'px');
    root.style.setProperty('--eg-by', Math.round(by) + 'px');

    var ornL = '<svg class="eg-orn" viewBox="0 0 34 12" aria-hidden="true"><line x1="0" y1="6" x2="22" y2="6" stroke="#e8c778" stroke-width="1.5"/><polygon points="27,1.5 33,6 27,10.5 21,6" fill="#e8c778"/></svg>';
    var ornR = '<svg class="eg-orn" viewBox="0 0 34 12" aria-hidden="true"><polygon points="7,1.5 13,6 7,10.5 1,6" fill="#e8c778"/><line x1="12" y1="6" x2="34" y2="6" stroke="#e8c778" stroke-width="1.5"/></svg>';

    root.innerHTML =
      '<div class="eg-vignette"></div>' +
      '<div class="eg-bar eg-bar-top"></div>' +
      '<div class="eg-bar eg-bar-bot"></div>' +
      '<canvas class="eg-gl"></canvas>' +
      '<div class="eg-fallback-emblem"></div>' +
      '<div class="eg-flare"></div>' +
      '<div class="eg-banner">' +
        '<div class="eg-banner-bg"><div class="eg-sheen"></div></div>' +
        '<div class="eg-rule eg-rule-top"></div>' +
        '<div class="eg-rule eg-rule-bot"></div>' +
        '<div class="eg-title-row">' + ornL + '<div class="eg-title"></div>' + ornR + '</div>' +
        '<div class="eg-sub"></div>' +
      '</div>' +
      '<div class="eg-flash"></div>' +
      '<div class="eg-callout"></div>' +
      '<div class="eg-skip">點任意處跳過 ▸</div>';

    return root;
  }

  // ---------- 強制清理（確保 0 殘留、0 洩漏 VRAM、0 待機耗電） ----------
  UI.clearEndgameFx = function () {
    if (activeRun) {
      activeRun.abort();
      activeRun = null;
    }
    UI._revealMask = null;
    var old = $('endgame-fx');
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var gm = $('game');
    if (gm) gm.classList.remove('eg-noir', 'eg-freeze');
    var tb = $('table');
    if (tb) tb.style.transform = '';
    if (UI.frames) {
      Object.keys(UI.frames).forEach(function (k) {
        var f = UI.frames[k];
        if (f) {
          f.classList.remove('eg-win-glow', 'eg-lose-dim');
          f.style.removeProperty('--eg-glow');
          if (window.gsap) window.gsap.set(f, { clearProps: 'transform,transformPerspective,filter' });
        }
      });
    }
  };

  // ---------- Three.js WebGL2 3D 場景管理器 ----------
  function createGLStage(canvas, W, H, cx, ey, embPx) {
    var T = window.FSTHREE;
    if (!T || !canvas) return null;
    var renderer = null;
    try {
      renderer = new T.WebGLRenderer({ canvas: canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
    } catch (e) {
      return null;
    }
    var dpr = Math.min(window.devicePixelRatio || 1, (V && V.mob) ? 1.25 : 1.5);
    renderer.setPixelRatio(dpr);
    renderer.setSize(W, H, false);
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.outputColorSpace = T.SRGBColorSpace;

    var scene = new T.Scene();
    var fov = 42, camZ = 10;
    var camera = new T.PerspectiveCamera(fov, W / H, 0.1, 60);
    camera.position.set(0, 0, camZ);
    camera.lookAt(0, 0, 0);

    var visH = 2 * Math.tan(fov * Math.PI / 360) * camZ;
    var visW = visH * (W / H);
    function toWorld(sx, sy, z) {
      return new T.Vector3((sx / W - 0.5) * visW, (0.5 - sy / H) * visH, z || 0);
    }

    var anchor = toWorld(cx, ey, 0);
    var embWorld = (embPx / H) * visH;

    // 電影三點布光＋動態爆炸點光源
    var amb = new T.AmbientLight(0xd8ccb0, 0.85);
    scene.add(amb);
    var keyLight = new T.DirectionalLight(0xfff1cf, 2.2);
    keyLight.position.set(-4, 6, 7);
    scene.add(keyLight);
    var rimLight = new T.DirectionalLight(0x7cc8ff, 1.4);
    rimLight.position.set(5, -3, 4);
    scene.add(rimLight);
    var impactLight = new T.PointLight(0xffdfa0, 0, 18, 1.5);
    impactLight.position.set(anchor.x, anchor.y, 2.8);
    scene.add(impactLight);

    // 1. 體積丁達爾聖光背幕
    var godMat = new T.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0 },
        uColA: { value: new T.Color(0xffe19c) },
        uColB: { value: new T.Color(0x3a9cff) }
      },
      vertexShader: GODRAYS_VERT, fragmentShader: GODRAYS_FRAG,
      transparent: true, depthWrite: false, blending: T.AdditiveBlending
    });
    var godPlane = new T.Mesh(new T.PlaneGeometry(embWorld * 3.8, embWorld * 3.8), godMat);
    godPlane.position.set(anchor.x, anchor.y, -1.2);
    godPlane.visible = false;
    scene.add(godPlane);

    // 2. 兩組色散衝擊波（主衝擊波＋次波）
    var shockList = [];
    function spawnShock(colHex, maxScale, dur, strength) {
      var mat = new T.ShaderMaterial({
        uniforms: {
          uProg: { value: 0 }, uTime: { value: 0 },
          uCol: { value: new T.Color(colHex) },
          uStrength: { value: strength || 1.25 }
        },
        vertexShader: GODRAYS_VERT, fragmentShader: SHOCK_FRAG,
        transparent: true, depthWrite: false, blending: T.AdditiveBlending
      });
      var sz = embWorld * (maxScale || 3.4);
      var mesh = new T.Mesh(new T.PlaneGeometry(sz, sz), mat);
      mesh.position.set(anchor.x, anchor.y, 0.25);
      scene.add(mesh);
      shockList.push({ mesh: mesh, mat: mat, t: 0, dur: dur || 1.15 });
    }

    // 3. 弧形 GLSL 月牙斬擊平面（截胡專用）
    var slashObj = null;
    function spawnSlash(colHex, dur) {
      if (slashObj) { scene.remove(slashObj.mesh); slashObj.mesh.geometry.dispose(); slashObj.mat.dispose(); slashObj = null; }
      var mat = new T.ShaderMaterial({
        uniforms: { uProg: { value: 0 }, uCol: { value: new T.Color(colHex || 0x52ffaa) } },
        vertexShader: GODRAYS_VERT, fragmentShader: SLASH_FRAG,
        transparent: true, depthWrite: false, blending: T.AdditiveBlending
      });
      var mesh = new T.Mesh(new T.PlaneGeometry(visW * 0.92, visH * 0.92), mat);
      mesh.position.set(anchor.x, anchor.y, 1.4);
      scene.add(mesh);
      slashObj = { mesh: mesh, mat: mat, t: 0, dur: dur || 0.72 };
    }

    // 4. 3D 彎曲流光能量絲帶（從勝方座位螺旋弧線飛向中央）
    var ribbons = [];
    function spawnRibbon(sx, sy, colHex, dur) {
      var p0 = toWorld(sx, sy, 0.2);
      var p3 = new T.Vector3(anchor.x, anchor.y, 0.15);
      var mid = p0.clone().lerp(p3, 0.5);
      var perp = new T.Vector3(-(p3.y - p0.y), p3.x - p0.x, 0).normalize();
      for (var k = 0; k < 2; k++) {
        var side = k === 0 ? 1 : -1;
        var p1 = p0.clone().lerp(p3, 0.34).addScaledVector(perp, side * 0.95).add(new T.Vector3(0, 0, 1.3 + k * 0.4));
        var p2 = p0.clone().lerp(p3, 0.72).addScaledVector(perp, -side * 0.65).add(new T.Vector3(0, 0, 0.75));
        var curve = new T.CatmullRomCurve3([p0, p1, p2, p3]);
        var geo = new T.TubeGeometry(curve, 36, k === 0 ? 0.055 : 0.032, 6, false);
        var mat = new T.ShaderMaterial({
          uniforms: { uHead: { value: 0 }, uTail: { value: -0.35 }, uCol: { value: new T.Color(k === 0 ? colHex : 0xffdf8e) }, uTime: { value: 0 } },
          vertexShader: GODRAYS_VERT, fragmentShader: RIBBON_FRAG,
          transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide
        });
        var mesh = new T.Mesh(geo, mat);
        scene.add(mesh);
        ribbons.push({ mesh: mesh, mat: mat, t: 0, dur: dur || 0.78 });
      }
    }

    // 5. 3D 實圖軍徽（前片 GLSL 掃光＋Voronoi 裂紋；背面帶金屬外環倒角）
    var emblemGroup = null, emblemMat = null, emblemTex = null;
    function setEmblem(embData, crackColHex) {
      clearEmblem();
      emblemTex = new T.CanvasTexture(embData.canvas);
      emblemTex.colorSpace = T.SRGBColorSpace;
      emblemMat = new T.ShaderMaterial({
        uniforms: {
          uMap: { value: emblemTex },
          uCrack: { value: 0 },
          uSheen: { value: -0.7 },
          uFlash: { value: 0 },
          uCrackCol: { value: new T.Color(crackColHex || 0xff3b30) },
          uTime: { value: 0 }
        },
        vertexShader: GODRAYS_VERT, fragmentShader: EMBLEM_FRAG,
        transparent: true, side: T.DoubleSide
      });
      emblemGroup = new T.Group();
      emblemGroup.position.set(anchor.x, anchor.y, 0.35);

      var front = new T.Mesh(new T.PlaneGeometry(embWorld, embWorld), emblemMat);
      front.position.z = 0.04;
      emblemGroup.add(front);

      scene.add(emblemGroup);
      return { group: emblemGroup, mat: emblemMat };
    }
    function clearEmblem() {
      if (!emblemGroup) return;
      emblemGroup.traverse(function (o) {
        if (o.geometry) o.geometry.dispose();
        if (o.material) o.material.dispose();
      });
      scene.remove(emblemGroup);
      if (emblemTex) { emblemTex.dispose(); emblemTex = null; }
      emblemGroup = null; emblemMat = null;
    }

    // 6. 28 塊真實 3D 鑄鐵厚度 Voronoi 軍徽碎塊（緊貼實圖輪廓凸包，零透明方框）
    var chunks = [];
    function spawnVoronoiShatter(embData, edgeColHex) {
      var half = embWorld * 0.5;
      var scaledHull = embData.hull.map(function (pt) { return [pt[0] * embWorld, pt[1] * embWorld]; });
      var cells = generateVoronoiCells(scaledHull, half, 32);
      var tex = new T.CanvasTexture(embData.canvas);
      tex.colorSpace = T.SRGBColorSpace;
      var frontMat = new T.MeshStandardMaterial({
        map: tex, metalness: 0.48, roughness: 0.3, transparent: true, alphaTest: 0.28, side: T.DoubleSide
      });
      var edgeMat = new T.MeshStandardMaterial({
        color: 0x261816, metalness: 0.92, roughness: 0.24,
        emissive: new T.Color(edgeColHex || 0xc82218), emissiveIntensity: 1.05
      });

      for (var i = 0; i < cells.length; i++) {
        var cell = cells[i];
        var uC = cell.cx / embWorld + 0.5, vC = cell.cy / embWorld + 0.5;
        if (!embData.isOpaqueUV(uC, vC)) continue;

        var shape = new T.Shape();
        for (var k = 0; k < cell.poly.length; k++) {
          var lx = cell.poly[k][0] - cell.cx, ly = cell.poly[k][1] - cell.cy;
          if (k === 0) shape.moveTo(lx, ly); else shape.lineTo(lx, ly);
        }
        shape.closePath();

        var geo = new T.ExtrudeGeometry(shape, { depth: 0.048, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.008, bevelSegments: 2 });
        var posAttr = geo.attributes.position;
        var uvAttr = geo.attributes.uv;
        for (var vi = 0; vi < posAttr.count; vi++) {
          var gx = posAttr.getX(vi) + cell.cx;
          var gy = posAttr.getY(vi) + cell.cy;
          uvAttr.setXY(vi, gx / embWorld + 0.5, gy / embWorld + 0.5);
        }
        uvAttr.needsUpdate = true;

        var mesh = new T.Mesh(geo, [frontMat, edgeMat]);
        mesh.position.set(anchor.x + cell.cx, anchor.y + cell.cy, 0.35);
        scene.add(mesh);

        var radial = new T.Vector2(cell.cx, cell.cy);
        var dist = radial.length() || 0.05;
        radial.divideScalar(dist);
        var spd = 2.6 + Math.random() * 3.8;
        var zKick = dist < half * 0.48 ? (2.2 + Math.random() * 3.0) : (0.5 + Math.random() * 2.0);
        chunks.push({
          mesh: mesh,
          vx: radial.x * spd + (Math.random() - 0.5) * 0.8,
          vy: radial.y * spd + 0.8 + (Math.random() - 0.5) * 0.8,
          vz: zKick,
          rx: (Math.random() - 0.5) * 7.2,
          ry: (Math.random() - 0.5) * 7.2,
          rz: (Math.random() - 0.5) * 5.8,
          g: 5.2, life: 0, maxLife: 1.42, sharedTex: tex, sharedMats: [frontMat, edgeMat]
        });
      }
    }

    // 7. 截胡：真實 3D 厚度對角斜劈雙半片（緊貼實圖凸包輪廓、零方框外緣）
    function spawnSplitHalves3D(embData, edgeColHex) {
      var scaledHull = embData.hull.map(function (pt) { return [pt[0] * embWorld, pt[1] * embWorld]; });
      var tex = new T.CanvasTexture(embData.canvas);
      tex.colorSpace = T.SRGBColorSpace;
      var frontMat = new T.MeshStandardMaterial({
        map: tex, metalness: 0.48, roughness: 0.28, transparent: true, alphaTest: 0.25, side: T.DoubleSide
      });
      var edgeMat = new T.MeshStandardMaterial({
        color: 0x162b22, metalness: 0.92, roughness: 0.22,
        emissive: new T.Color(edgeColHex || 0x3ee090), emissiveIntensity: 1.25
      });
      // 與斜 32 度刀光一致的切線：法向量 (-sin32°, cos32°) = (-0.530, 0.848)
      var upper = clipPolyHalfPlane(scaledHull, 0, 0, -0.530, 0.848);
      var lower = clipPolyHalfPlane(scaledHull, 0, 0, 0.530, -0.848);
      var halvesDef = [
        { pts: upper, vx: -2.9, vy: 1.65, vz: 1.9, rx: -1.7, ry: -2.4, rz: 1.55 },
        { pts: lower, vx: 2.9, vy: -1.75, vz: 1.5, rx: 1.9, ry: 2.5, rz: -1.65 }
      ];
      for (var i = 0; i < halvesDef.length; i++) {
        var h = halvesDef[i];
        if (!h.pts || h.pts.length < 3) continue;
        var sh = new T.Shape();
        for (var k = 0; k < h.pts.length; k++) {
          if (k === 0) sh.moveTo(h.pts[k][0], h.pts[k][1]); else sh.lineTo(h.pts[k][0], h.pts[k][1]);
        }
        sh.closePath();
        var geo = new T.ExtrudeGeometry(sh, { depth: 0.055, bevelEnabled: true, bevelThickness: 0.014, bevelSize: 0.009, bevelSegments: 2 });
        var posAttr = geo.attributes.position, uvAttr = geo.attributes.uv;
        for (var vi = 0; vi < posAttr.count; vi++) {
          uvAttr.setXY(vi, posAttr.getX(vi) / embWorld + 0.5, posAttr.getY(vi) / embWorld + 0.5);
        }
        uvAttr.needsUpdate = true;
        var mesh = new T.Mesh(geo, [frontMat, edgeMat]);
        mesh.position.set(anchor.x, anchor.y, 0.35);
        scene.add(mesh);
        chunks.push({
          mesh: mesh, vx: h.vx, vy: h.vy, vz: h.vz, rx: h.rx, ry: h.ry, rz: h.rz,
          g: 3.4, life: 0, maxLife: 1.35, sharedTex: tex, sharedMats: [frontMat, edgeMat]
        });
      }
    }

    // 8. 3D 浮雕亮面血紅火漆大印（MeshPhysicalMaterial clearcoat + 凹凸貼圖）
    var sealMesh = null;
    function createWaxSeal3D(topTxt, botTxt) {
      var maps = buildWaxSealTextures(topTxt, botTxt);
      var dTex = new T.CanvasTexture(maps.diff); dTex.colorSpace = T.SRGBColorSpace;
      var bTex = new T.CanvasTexture(maps.bump);
      var sealR = embWorld * 0.44;
      // 不規則波浪熔蠟外輪廓
      var sh = new T.Shape();
      var segs = 64;
      for (var i = 0; i <= segs; i++) {
        var ang = (i / segs) * Math.PI * 2;
        var rr = sealR * (1 + 0.055 * Math.sin(ang * 7 + 0.4) + 0.035 * Math.cos(ang * 11 - 0.8));
        var px = Math.cos(ang) * rr, py = Math.sin(ang) * rr;
        if (i === 0) sh.moveTo(px, py); else sh.lineTo(px, py);
      }
      var geo = new T.ExtrudeGeometry(sh, { depth: 0.2, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.05, bevelSegments: 4 });
      var posAttr = geo.attributes.position, uvAttr = geo.attributes.uv;
      for (var vi = 0; vi < posAttr.count; vi++) {
        uvAttr.setXY(vi, posAttr.getX(vi) / (sealR * 2.16) + 0.5, posAttr.getY(vi) / (sealR * 2.16) + 0.5);
      }
      uvAttr.needsUpdate = true;
      var frontMat = new T.MeshPhysicalMaterial({
        map: dTex, bumpMap: bTex, bumpScale: 0.075,
        roughness: 0.22, metalness: 0.06, clearcoat: 0.95, clearcoatRoughness: 0.12
      });
      var rimMat = new T.MeshPhysicalMaterial({
        color: 0x6b0b11, roughness: 0.26, metalness: 0.08, clearcoat: 0.92, clearcoatRoughness: 0.15
      });
      sealMesh = new T.Mesh(geo, [frontMat, rimMat]);
      sealMesh.position.set(anchor.x, anchor.y, 6.2);
      sealMesh.rotation.set(0.25, -0.2, -0.45);
      sealMesh.scale.set(1.35, 1.35, 1.35);
      sealMesh.visible = false;
      scene.add(sealMesh);
      return sealMesh;
    }

    // 9. 140 片 PBR 3D 金屬金箔翻飛（勝利）＋28 滴 3D 熔蠟液滴（落敗）
    var foilInst = null, foilData = [];
    var dummy = new T.Object3D();
    function spawnFoil3D(paletteHex, count, isWaxDrop) {
      if (foilInst) { scene.remove(foilInst); foilInst.geometry.dispose(); foilInst.material.dispose(); foilInst = null; }
      foilData = [];
      var geo = isWaxDrop ? new T.SphereGeometry(0.055, 8, 8) : new T.PlaneGeometry(0.16, 0.085);
      var mat = isWaxDrop
        ? new T.MeshPhysicalMaterial({ color: 0xb81822, roughness: 0.18, metalness: 0.05, clearcoat: 1.0 })
        : new T.MeshStandardMaterial({ color: 0xffffff, metalness: 0.94, roughness: 0.15, side: T.DoubleSide });
      foilInst = new T.InstancedMesh(geo, mat, count);
      var colObj = new T.Color();
      for (var i = 0; i < count; i++) {
        var ang = Math.random() * Math.PI * 2;
        var ringR = isWaxDrop ? (embWorld * (0.34 + Math.random() * 0.14)) : (embWorld * (0.36 + Math.random() * 0.22));
        var spd = isWaxDrop ? (2.4 + Math.random() * 3.6) : (1.8 + Math.random() * 4.4);
        foilData.push({
          x: anchor.x + Math.cos(ang) * ringR,
          y: anchor.y + Math.sin(ang) * ringR,
          z: isWaxDrop ? (0.32 + Math.random() * 0.2) : (-0.35 + Math.random() * 0.55),
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd + (isWaxDrop ? 0.8 : 1.35),
          vz: isWaxDrop ? (0.4 + Math.random() * 1.4) : ((Math.random() - 0.55) * 2.2),
          rx: Math.random() * 6.28, ry: Math.random() * 6.28, rz: Math.random() * 6.28,
          vrx: (Math.random() - 0.5) * 9, vry: (Math.random() - 0.5) * 9, vrz: (Math.random() - 0.5) * 7,
          s: isWaxDrop ? (0.6 + Math.random() * 1.0) : (0.65 + Math.random() * 0.85),
          g: isWaxDrop ? 5.2 : 1.65,
          drag: isWaxDrop ? 0.96 : 0.985,
          life: 0, maxLife: isWaxDrop ? (1.35 + Math.random() * 0.55) : (2.6 + Math.random() * 1.5),
          isWax: !!isWaxDrop
        });
        if (!isWaxDrop) {
          colObj.setHex(paletteHex[i % paletteHex.length]);
          foilInst.setColorAt(i, colObj);
        }
      }
      if (foilInst.instanceColor) foilInst.instanceColor.needsUpdate = true;
      scene.add(foilInst);
    }

    // 10. GPU Additive 粒子雲（480 顆柔和發光火星／內爆漩渦／煙霧灰燼）
    var MAX_P = 480;
    var pPos = new Float32Array(MAX_P * 3), pCol = new Float32Array(MAX_P * 3);
    var pSize = new Float32Array(MAX_P), pAlpha = new Float32Array(MAX_P), pSoft = new Float32Array(MAX_P);
    var pGeo = new T.BufferGeometry();
    pGeo.setAttribute('position', new T.Float32BufferAttribute(pPos, 3));
    pGeo.setAttribute('aColor', new T.Float32BufferAttribute(pCol, 3));
    pGeo.setAttribute('aSize', new T.Float32BufferAttribute(pSize, 1));
    pGeo.setAttribute('aAlpha', new T.Float32BufferAttribute(pAlpha, 1));
    pGeo.setAttribute('aSoft', new T.Float32BufferAttribute(pSoft, 1));
    var pMat = new T.ShaderMaterial({
      vertexShader: PARTICLE_VERT, fragmentShader: PARTICLE_FRAG,
      transparent: true, depthWrite: false, blending: T.AdditiveBlending
    });
    var pMesh = new T.Points(pGeo, pMat);
    pMesh.frustumCulled = false;
    scene.add(pMesh);
    var pPool = [];
    var tmpCol = new T.Color();

    function emitParticles(worldPt, colorsHex, count, opts) {
      opts = opts || {};
      for (var i = 0; i < count; i++) {
        if (pPool.length >= MAX_P) pPool.shift();
        var ang = Math.random() * Math.PI * 2;
        var spd = (opts.spdMin || 1.2) + Math.random() * ((opts.spdMax || 4.2) - (opts.spdMin || 1.2));
        tmpCol.setHex(colorsHex[i % colorsHex.length]);
        var ox = opts.implode ? (Math.cos(ang) * (1.8 + Math.random() * 1.4)) : (Math.random() - 0.5) * (opts.spread || 0.25);
        var oy = opts.implode ? (Math.sin(ang) * (1.8 + Math.random() * 1.4)) : (Math.random() - 0.5) * (opts.spread || 0.25);
        pPool.push({
          x: worldPt.x + ox, y: worldPt.y + oy, z: (worldPt.z || 0.3) + (Math.random() - 0.4) * 1.2,
          vx: opts.implode ? 0 : Math.cos(ang) * spd,
          vy: opts.implode ? 0 : Math.sin(ang) * spd + (opts.up || 0),
          vz: opts.implode ? 0 : (Math.random() - 0.35) * (opts.zSpd || 2.8),
          r: tmpCol.r, g: tmpCol.g, b: tmpCol.b,
          size: (opts.sizeMin || 0.16) + Math.random() * ((opts.sizeMax || 0.42) - (opts.sizeMin || 0.16)),
          soft: opts.soft != null ? opts.soft : 0.2,
          grav: opts.grav != null ? opts.grav : 0.9,
          drag: opts.drag != null ? opts.drag : 0.975,
          implode: !!opts.implode,
          targetX: worldPt.x, targetY: worldPt.y,
          life: 0, maxLife: (opts.lifeMin || 0.8) + Math.random() * ((opts.lifeMax || 2.0) - (opts.lifeMin || 0.8))
        });
      }
    }

    // 相機震盪與頓幀控制狀態
    var state = { shake: 0, hitStop: 0, elapsed: 0, camBaseZ: camZ };
    function triggerShake(amp) { state.shake = Math.max(state.shake, amp); }

    function step(dt) {
      state.elapsed += dt;
      // 頓幀凍結物理位移，仍維持閃光與鏡頭張力
      var physDt = state.hitStop > 0 ? 0 : dt;
      if (state.hitStop > 0) state.hitStop = Math.max(0, state.hitStop - dt);

      // 鏡頭 3 軸創傷震動（X/Y/Roll）
      if (state.shake > 0.004) {
        camera.position.x = (Math.random() * 2 - 1) * state.shake;
        camera.position.y = (Math.random() * 2 - 1) * state.shake;
        camera.rotation.z = (Math.random() * 2 - 1) * state.shake * 0.06;
        state.shake *= Math.pow(0.03, dt);
      } else {
        camera.position.x = 0; camera.position.y = 0; camera.rotation.z = 0; state.shake = 0;
      }

      godMat.uniforms.uTime.value = state.elapsed;
      godPlane.visible = godMat.uniforms.uOpacity.value > 0.005;
      if (emblemMat) emblemMat.uniforms.uTime.value = state.elapsed;

      for (var si = shockList.length - 1; si >= 0; si--) {
        var sk = shockList[si];
        sk.t += physDt;
        sk.mat.uniforms.uTime.value = state.elapsed;
        sk.mat.uniforms.uProg.value = Math.min(1, sk.t / sk.dur);
        if (sk.t >= sk.dur) {
          scene.remove(sk.mesh); sk.mesh.geometry.dispose(); sk.mat.dispose();
          shockList.splice(si, 1);
        }
      }

      if (slashObj) {
        slashObj.t += dt;
        slashObj.mat.uniforms.uProg.value = Math.min(1, slashObj.t / slashObj.dur);
        if (slashObj.t >= slashObj.dur) {
          scene.remove(slashObj.mesh); slashObj.mesh.geometry.dispose(); slashObj.mat.dispose(); slashObj = null;
        }
      }

      for (var ri = ribbons.length - 1; ri >= 0; ri--) {
        var rb = ribbons[ri];
        rb.t += physDt;
        var p = Math.min(1, rb.t / rb.dur);
        rb.mat.uniforms.uTime.value = state.elapsed;
        rb.mat.uniforms.uHead.value = Math.min(1.08, p * 1.45);
        rb.mat.uniforms.uTail.value = Math.max(-0.2, p * 1.45 - 0.52);
        if (p >= 1) {
          scene.remove(rb.mesh); rb.mesh.geometry.dispose(); rb.mat.dispose();
          ribbons.splice(ri, 1);
        }
      }

      // 更新 3D 碎塊／斜劈雙半片（末段 30% 順滑縮隱，不遮擋火漆大印）
      for (var ci = chunks.length - 1; ci >= 0; ci--) {
        var ch = chunks[ci];
        ch.life += physDt;
        ch.vy -= ch.g * physDt;
        ch.mesh.position.x += ch.vx * physDt;
        ch.mesh.position.y += ch.vy * physDt;
        ch.mesh.position.z += ch.vz * physDt;
        ch.mesh.rotation.x += ch.rx * physDt;
        ch.mesh.rotation.y += ch.ry * physDt;
        ch.mesh.rotation.z += ch.rz * physDt;
        var rem = 1 - Math.max(0, (ch.life - ch.maxLife * 0.68) / (ch.maxLife * 0.32));
        if (rem < 1) ch.mesh.scale.setScalar(Math.max(0.001, rem * rem));
        if (ch.life >= ch.maxLife) {
          scene.remove(ch.mesh); ch.mesh.geometry.dispose();
          chunks.splice(ci, 1);
        }
      }

      // 更新 3D PBR 金箔／熔蠟液滴
      if (foilInst && foilData.length) {
        var aliveFoil = 0;
        for (var fi = 0; fi < foilData.length; fi++) {
          var fd = foilData[fi];
          fd.life += physDt;
          var sc = fd.life >= fd.maxLife ? 0 : fd.s * (1 - Math.max(0, (fd.life - fd.maxLife * 0.65) / (fd.maxLife * 0.35)));
          if (sc > 0.001) {
            aliveFoil++;
            var dg = Math.pow(fd.drag, physDt * 60);
            fd.vx *= dg; fd.vz *= dg;
            fd.vy = fd.vy * dg - fd.g * physDt;
            fd.x += fd.vx * physDt; fd.y += fd.vy * physDt; fd.z += fd.vz * physDt;
            fd.rx += fd.vrx * physDt; fd.ry += fd.vry * physDt; fd.rz += fd.vrz * physDt;
            dummy.position.set(fd.x, fd.y, fd.z);
            dummy.rotation.set(fd.rx, fd.ry, fd.rz);
            dummy.scale.set(sc, fd.isWax ? sc * 1.45 : sc, sc);
          } else {
            dummy.scale.set(0, 0, 0);
          }
          dummy.updateMatrix();
          foilInst.setMatrixAt(fi, dummy.matrix);
        }
        foilInst.instanceMatrix.needsUpdate = true;
        if (!aliveFoil) {
          scene.remove(foilInst); foilInst.geometry.dispose(); foilInst.material.dispose(); foilInst = null; foilData = [];
        }
      }

      // 更新 GPU 粒子雲
      for (var pi = pPool.length - 1; pi >= 0; pi--) {
        var pt = pPool[pi];
        pt.life += physDt;
        if (pt.life >= pt.maxLife) { pPool.splice(pi, 1); continue; }
        if (pt.implode) {
          var dx = pt.targetX - pt.x, dy = pt.targetY - pt.y;
          pt.x += (dx * 4.6 - dy * 3.4) * physDt;
          pt.y += (dy * 4.6 + dx * 3.4) * physDt;
          pt.z *= Math.pow(0.2, physDt);
        } else {
          var pd = Math.pow(pt.drag, physDt * 60);
          pt.vx *= pd; pt.vz *= pd;
          pt.vy = pt.vy * pd - pt.grav * physDt;
          pt.x += pt.vx * physDt; pt.y += pt.vy * physDt; pt.z += pt.vz * physDt;
        }
      }
      for (var idx = 0; idx < MAX_P; idx++) {
        if (idx < pPool.length) {
          var q = pPool[idx];
          var a = Math.sin(Math.min(1, q.life / q.maxLife) * Math.PI);
          pPos[idx * 3] = q.x; pPos[idx * 3 + 1] = q.y; pPos[idx * 3 + 2] = q.z;
          pCol[idx * 3] = q.r; pCol[idx * 3 + 1] = q.g; pCol[idx * 3 + 2] = q.b;
          pSize[idx] = q.size * (0.65 + 0.45 * a);
          pAlpha[idx] = a * 0.95;
          pSoft[idx] = q.soft;
        } else {
          pAlpha[idx] = 0; pSize[idx] = 0;
        }
      }
      pGeo.attributes.position.needsUpdate = true;
      pGeo.attributes.aColor.needsUpdate = true;
      pGeo.attributes.aSize.needsUpdate = true;
      pGeo.attributes.aAlpha.needsUpdate = true;
      pGeo.attributes.aSoft.needsUpdate = true;

      renderer.render(scene, camera);
    }

    function dispose() {
      clearEmblem();
      scene.traverse(function (o) {
        if (o.geometry) o.geometry.dispose();
        if (o.material) {
          var ms = Array.isArray(o.material) ? o.material : [o.material];
          ms.forEach(function (m) {
            if (m.map) m.map.dispose();
            if (m.bumpMap) m.bumpMap.dispose();
            m.dispose();
          });
        }
      });
      var glCtx = renderer.getContext ? renderer.getContext() : null;
      renderer.dispose();
      if (glCtx && glCtx.getExtension) {
        var ext = glCtx.getExtension('WEBGL_lose_context');
        if (ext) ext.loseContext();
      }
    }

    return {
      scene: scene, camera: camera, anchor: anchor, embWorld: embWorld,
      godMat: godMat, impactLight: impactLight, rimLight: rimLight, state: state,
      toWorld: toWorld, spawnShock: spawnShock, spawnSlash: spawnSlash, spawnRibbon: spawnRibbon,
      setEmblem: setEmblem, clearEmblem: clearEmblem, spawnVoronoiShatter: spawnVoronoiShatter,
      spawnSplitHalves3D: spawnSplitHalves3D, createWaxSeal3D: createWaxSeal3D,
      spawnFoil3D: spawnFoil3D, emitParticles: emitParticles, triggerShake: triggerShake,
      step: step, dispose: dispose
    };
  }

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

    var gameEl = $('game');
    if (!gameEl || !g || UI.fx <= 0.15) {
      UI._revealMask = null;
      if (UI.renderFrames) UI.renderFrames();
      fireStinger();
      return UI.d ? UI.d(0.4) : Promise.resolve();
    }

    if (S.Main && S.Main.stopBgm) S.Main.stopBgm();
    if (UI.prompt) UI.prompt('');

    var gsap = window.gsap;
    var reduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    var scale = Math.max(0.25, Math.min(2.0, UI.fx || 1));

    var W = (V && V.W) ? V.W : (gameEl.clientWidth || 1920);
    var H = (V && V.H) ? V.H : (gameEl.clientHeight || 1080);
    var tc = tableCenter();
    var embPx = (V && V.mob) ? 248 : 312;
    var cx = tc.x;
    var ey = tc.y - ((V && V.mob) ? 38 : 48);
    var by = ey + embPx * 0.48;

    var hijack = parseHijack(res, g);
    var isDraw = !res.winners || !res.winners.length;

    var root = buildOverlay(cx, tc.y, ey, by);
    gameEl.appendChild(root);

    var vignette = root.querySelector('.eg-vignette');
    var barTop = root.querySelector('.eg-bar-top');
    var barBot = root.querySelector('.eg-bar-bot');
    var glCanvas = root.querySelector('.eg-gl');
    var fallbackEmb = root.querySelector('.eg-fallback-emblem');
    var flare = root.querySelector('.eg-flare');
    var flash = root.querySelector('.eg-flash');
    var banner = root.querySelector('.eg-banner');
    var bannerBg = root.querySelector('.eg-banner-bg');
    var ruleTop = root.querySelector('.eg-rule-top');
    var ruleBot = root.querySelector('.eg-rule-bot');
    var sheenEl = root.querySelector('.eg-sheen');
    var orns = root.querySelectorAll('.eg-orn');
    var bTitle = root.querySelector('.eg-title');
    var bSub = root.querySelector('.eg-sub');
    var callout = root.querySelector('.eg-callout');
    var skipHint = root.querySelector('.eg-skip');

    var gl = reduced ? null : createGLStage(glCanvas, W, H, cx, ey, embPx);

    var alive = true, rafId = 0, lastTs = 0, timers = [], activeTweens = [], resolveDone = null;
    function track(tw) { if (tw) activeTweens.push(tw); return tw; }
    function waitMs(ms) {
      return new Promise(function (resolve) {
        if (!alive) { resolve(false); return; }
        var id = setTimeout(function () { resolve(alive); }, Math.round(ms * scale));
        timers.push(id);
      });
    }

    function startGL() {
      if (!gl || rafId || !alive) return;
      lastTs = performance.now();
      rafId = requestAnimationFrame(function loop(ts) {
        rafId = 0;
        if (!alive || !gl) return;
        var dt = Math.min(0.085, (ts - lastTs) / 1000) / scale;
        lastTs = ts;
        gl.step(dt);
        rafId = requestAnimationFrame(loop);
      });
    }

    // GSAP 逐字鎏金書法橫幅演出
    function showBanner(campCls, titleText, subText, withSheen) {
      banner.className = 'eg-banner ' + campCls;
      bTitle.innerHTML = String(titleText).split('').map(function (ch) {
        return '<span class="eg-ch">' + esc(ch) + '</span>';
      }).join('');
      bSub.textContent = subText || '';
      var chars = bTitle.querySelectorAll('.eg-ch');

      if (!gsap) {
        banner.style.opacity = '1';
        ruleTop.style.transform = 'scaleX(1)';
        ruleBot.style.transform = 'scaleX(1)';
        bSub.style.opacity = '1';
        return;
      }
      gsap.set(banner, { opacity: 1 });
      gsap.set(bannerBg, { scaleX: 0.25, opacity: 0 });
      gsap.set([ruleTop, ruleBot], { scaleX: 0 });
      gsap.set(orns, { opacity: 0, scale: 0.4 });
      gsap.set(chars, { opacity: 0, scale: 1.95, y: -16 });
      gsap.set(bSub, { opacity: 0, y: 10 });
      gsap.set(sheenEl, { xPercent: 0 });

      var tl = track(gsap.timeline());
      tl.to(bannerBg, { scaleX: 1, opacity: 1, duration: 0.56 * scale, ease: 'expo.out' }, 0)
        .to([ruleTop, ruleBot], { scaleX: 1, duration: 0.65 * scale, ease: 'expo.out' }, 0.04 * scale)
        .to(chars, { opacity: 1, scale: 1, y: 0, duration: 0.48 * scale, stagger: 0.075 * scale, ease: 'back.out(1.4)' }, 0.08 * scale)
        .to(orns, { opacity: 0.92, scale: 1, duration: 0.42 * scale, ease: 'power3.out' }, 0.28 * scale)
        .to(bSub, { opacity: 1, y: 0, duration: 0.45 * scale, ease: 'power2.out' }, 0.34 * scale);
      if (withSheen) {
        tl.fromTo(sheenEl, { xPercent: -30 }, { xPercent: 480, duration: 1.15 * scale, ease: 'power2.inOut' }, 0.36 * scale);
      }
    }

    function hideBanner() {
      if (gsap) gsap.set(banner, { opacity: 0 });
      else banner.style.opacity = '0';
    }

    function fireAnamorphic(colCss, flashCss) {
      flare.style.setProperty('--eg-flare-col', colCss);
      flash.style.setProperty('--eg-flash-col', flashCss || colCss);
      if (!gsap) return;
      track(gsap.fromTo(flare,
        { opacity: 0, scaleX: 0.12, scaleY: 2.2 },
        { opacity: 1, scaleX: 1.05, scaleY: 1.0, duration: 0.16 * scale, ease: 'expo.out',
          onComplete: function () {
            track(gsap.to(flare, { opacity: 0, scaleX: 1.32, scaleY: 0.25, duration: 0.72 * scale, ease: 'power3.out' }));
          }
        }));
      track(gsap.fromTo(flash, { opacity: 0.88 }, { opacity: 0, duration: 0.52 * scale, ease: 'power3.out' }));
    }

    function cleanup(fadeOut) {
      if (!alive) return;
      alive = false;
      timers.forEach(clearTimeout); timers = [];
      activeTweens.forEach(function (tw) { try { if (tw && tw.kill) tw.kill(); } catch (e) {} });
      activeTweens = [];
      document.removeEventListener('keydown', onKey, true);
      if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
      fireStinger();
      UI._revealMask = null;
      if (UI.frames) {
        Object.keys(UI.frames).forEach(function (k) {
          var f = UI.frames[k];
          if (f) {
            f.classList.remove('eg-win-glow', 'eg-lose-dim');
            f.style.removeProperty('--eg-glow');
            if (gsap) gsap.set(f, { clearProps: 'transform,transformPerspective,filter' });
          }
        });
      }
      if (UI.game === g && UI.renderFrames) UI.renderFrames();
      gameEl.classList.remove('eg-noir', 'eg-freeze');
      var finishDom = function () {
        if (gl) { gl.dispose(); gl = null; }
        if (root.parentNode) root.parentNode.removeChild(root);
      };
      if (fadeOut && gsap && root.parentNode) {
        gsap.to(root, { opacity: 0, duration: 0.36, ease: 'power2.out', onComplete: finishDom });
      } else {
        finishDom();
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
        // 鎖定未公開座位，準備連鎖 3D 翻牌
        var mask = {}, toFlip = [], n = g.players.length;
        for (var i = 0; i < n; i++) {
          var s = (UI.me + i) % n, pl = g.players[s];
          if (s === UI.me || pl.revealed) mask[s] = true;
          else toFlip.push(pl);
        }
        UI._revealMask = mask;
        if (UI.renderFrames) UI.renderFrames();

        if (gsap) {
          track(gsap.to(barTop, { y: 0, duration: 0.55 * scale, ease: 'expo.out' }));
          track(gsap.to(barBot, { y: 0, duration: 0.55 * scale, ease: 'expo.out' }));
          track(gsap.to(skipHint, { opacity: 0.9, duration: 0.45 * scale, delay: 0.25 * scale }));
        } else {
          skipHint.style.opacity = '0.9';
        }

        // 減弱動態模式：靜雅淡入
        if (reduced) {
          UI._revealMask = null;
          if (UI.renderFrames) UI.renderFrames();
          vignette.style.opacity = '1';
          var rCamp = isDraw ? null : (hijack ? hijack.trueCamp : (won ? (res.camp || g.players[res.winners[0]].identity) : g.players[UI.me].identity));
          if (rCamp) {
            var rIm = await getEmblemImg(rCamp);
            if (!alive) return;
            if (rIm) fallbackEmb.innerHTML = '<img src="' + rIm.src + '" alt="">';
            fallbackEmb.style.opacity = '1';
          }
          showBanner(isDraw || !won ? 'lose' : (rCamp || 'te'),
            isDraw ? '平手' : hijack ? (hijack.isAgent ? '特工截胡奪勝' : '絕密截胡奪勝') : won ? (WIN_TITLE[rCamp] || '單獨獲勝') : '行動失敗',
            res.text || '', false);
          fireStinger();
          await waitMs(1500);
          cleanup(true);
          return;
        }

        startGL();

        // ---------- 第一幕：方案 3 連鎖 3D 翻牌（GSAP 3D 翻轉＋WebGL 座位火花） ----------
        if (toFlip.length) {
          var stepMs = Math.max(150, Math.min(240, Math.round(940 / toFlip.length)));
          for (var fi = 0; fi < toFlip.length; fi++) {
            if (!alive) return;
            var fp = toFlip[fi], fEl = UI.frames && UI.frames[fp.seat];
            sfxFlip(fi);
            if (fEl && gsap) {
              track(gsap.timeline()
                .to(fEl, { transformPerspective: 680, rotateY: 90, scale: 1.09, duration: 0.28 * scale, ease: 'power2.in' })
                .to(fEl, { rotateY: 0, scale: 1, duration: 0.42 * scale, ease: 'back.out(1.6)' }));
            }
            var fpt = seatPt(fp.seat);
            if (gl && fpt) {
              gl.emitParticles(gl.toWorld(fpt.x, fpt.y, 0.35), [CAMP_HEX[fp.identity] || 0xf5d78c, 0xfff3cf], 22, {
                spdMin: 0.8, spdMax: 2.6, sizeMin: 0.14, sizeMax: 0.34, lifeMin: 0.55, lifeMax: 1.05, grav: 0.5
              });
            }
            if (!(await waitMs(Math.round(stepMs * 0.55)))) return;
            mask[fp.seat] = true;
            if (UI.updateFrame) UI.updateFrame(fp);
            if (!(await waitMs(Math.round(stepMs * 0.45)))) return;
          }
          if (!(await waitMs(260))) return;
        }

        // ---------- 劇情 A：平手（全員陣亡） ----------
        if (isDraw) {
          gameEl.classList.add('eg-noir');
          vignette.classList.add('lose');
          if (gsap) track(gsap.to(vignette, { opacity: 1, duration: 0.55 * scale }));
          var drawSeal = gl ? gl.createWaxSeal3D('全員', '陣亡') : null;
          if (!(await waitMs(360))) return;
          fireStinger();
          sfxSubBoom(1.0);
          if (gl && drawSeal) {
            drawSeal.visible = true;
            gl.impactLight.color.setHex(0xff5258);
            track(gsap.to(drawSeal.position, { z: 0.25, duration: 0.36 * scale, ease: 'power4.in', onComplete: function () {
              gl.triggerShake(0.28);
              gl.spawnShock(0xd93a42, 3.0, 1.0, 1.15);
              gl.spawnFoil3D([0xb81822], 24, true);
              track(gsap.fromTo(gl.impactLight, { intensity: 28 }, { intensity: 2.5, duration: 0.7 * scale, ease: 'power3.out' }));
              fireAnamorphic('rgba(230,72,82,.85)', 'rgba(255,140,145,.5)');
            } }));
            track(gsap.to(drawSeal.rotation, { x: 0.04, y: -0.04, z: -0.18, duration: 0.36 * scale, ease: 'power4.in' }));
            track(gsap.to(drawSeal.scale, { x: 1, y: 1, z: 1, duration: 0.36 * scale, ease: 'power4.in' }));
          }
          if (!(await waitMs(360))) return;
          showBanner('lose', '平手', res.text || '所有人都死亡，沒有人獲勝', false);
          if (!(await waitMs(2200))) return;
          cleanup(true);
          return;
        }

        // ---------- 劇情 B：特工／絕密截胡反殺彩蛋 ----------
        if (hijack) {
          var fakeCamp = hijack.fakeCamp, fakeHex = CAMP_HEX[fakeCamp] || 0x5cb4ff, fakeCss = CAMP_CSS[fakeCamp] || '#6cb8ff';
          var fakeImP = getEmblemImg(fakeCamp), trueImP = getEmblemImg(hijack.trueCamp);
          var fakeSeats = g.players.filter(function (p) { return p.identity === fakeCamp; }).map(function (p) { return p.seat; });
          fakeSeats.forEach(function (s) {
            var fe = UI.frames && UI.frames[s];
            if (fe) { fe.style.setProperty('--eg-glow', fakeCss); fe.classList.add('eg-win-glow'); }
            var pt = seatPt(s);
            if (gl && pt) gl.spawnRibbon(pt.x, pt.y, fakeHex, 0.72);
          });
          if (gsap) track(gsap.to(vignette, { opacity: 1, duration: 0.5 * scale }));
          sfxChargeImplode(0.68);
          if (gl) {
            gl.emitParticles(gl.anchor, [fakeHex, 0xffe4a0], 70, { implode: true, sizeMin: 0.14, sizeMax: 0.32, lifeMin: 0.55, lifeMax: 0.75 });
            if (gsap) track(gsap.to(gl.camera.position, { z: 9.2, duration: 0.68 * scale, ease: 'power2.in' }));
          }
          if (!(await waitMs(700))) return;

          var fakeData = prepareEmblemCanvas(await fakeImP, fakeCamp);
          if (!alive) return;
          sfxSubBoom(0.85);
          if (gl) {
            gl.godMat.uniforms.uColB.value.setHex(fakeHex);
            gl.rimLight.color.setHex(fakeHex);
            gl.impactLight.color.setHex(fakeHex);
            var fEmb = gl.setEmblem(fakeData, 0x52ffaa);
            gl.triggerShake(0.22);
            gl.spawnShock(fakeHex, 3.1, 1.0, 1.1);
            gl.emitParticles(gl.anchor, [fakeHex, 0xfff5d8], 80, { spdMin: 1.4, spdMax: 4.5, lifeMin: 0.8, lifeMax: 1.5 });
            if (gsap) {
              track(gsap.to(gl.camera.position, { z: 10, duration: 0.5 * scale, ease: 'expo.out' }));
              track(gsap.to(gl.godMat.uniforms.uOpacity, { value: 0.82, duration: 0.45 * scale }));
              track(gsap.fromTo(gl.impactLight, { intensity: 28 }, { intensity: 2.2, duration: 0.75 * scale, ease: 'power3.out' }));
              track(gsap.fromTo(fEmb.group.position, { z: 4.2 }, { z: 0.35, duration: 0.52 * scale, ease: 'expo.out' }));
              track(gsap.fromTo(fEmb.group.rotation, { x: -0.32, y: 0.38 }, { x: 0, y: 0, duration: 0.68 * scale, ease: 'expo.out' }));
              track(gsap.fromTo(fEmb.mat.uniforms.uSheen, { value: -0.7 }, { value: 1.85, duration: 1.1 * scale, delay: 0.2 * scale, ease: 'power2.inOut' }));
            }
          }
          fireAnamorphic(fakeCss, fakeCss);
          showBanner(fakeCamp, WIN_TITLE[fakeCamp] || '陣營宣勝', hijack.blockedName + ' 集滿三張' + (CAMP_NAME[fakeCamp] || '') + '情報……', true);
          if (!(await waitMs(1020))) return;

          // 階段 B：時間凍結退色＋截胡者發難！
          gameEl.classList.add('eg-freeze');
          sfxFreezeDrop();
          if (gl && gsap) track(gsap.to(gl.godMat.uniforms.uOpacity, { value: 0.14, duration: 0.24 * scale }));
          var hSeat = hijack.hijacker ? hijack.hijacker.seat : res.winners[0];
          var hHex = hijack.isAgent ? 0x52eb9a : 0xf2cf7c;
          var hCss = hijack.isAgent ? '#61ea9f' : '#f2cf7c';
          res.winners.forEach(function (ws) {
            var fe = UI.frames && UI.frames[ws];
            if (fe) { fe.style.setProperty('--eg-glow', hCss); fe.classList.add('eg-win-glow'); }
            var wp = seatPt(ws);
            if (gl && wp) gl.emitParticles(gl.toWorld(wp.x, wp.y, 0.4), [hHex, 0xffffff], 36, { spdMin: 1.0, spdMax: 3.4, lifeMin: 0.6, lifeMax: 1.1 });
          });
          var hPt = seatPt(hSeat) || { x: cx + 260, y: ey };
          var callX = Math.max(300, Math.min(W - 300, hPt.x + (hPt.x > cx ? -180 : 180)));
          var callY = Math.max(120, Math.min(H - 130, hPt.y - 72));
          callout.style.left = Math.round(callX) + 'px';
          callout.style.top = Math.round(callY) + 'px';
          callout.textContent = '「' + (CAMP_NAME[fakeCamp] || '') + '宣勝？正合我意——' + hijack.hRole + '截胡！」';
          callout.className = 'eg-callout' + (hijack.isAgent ? '' : ' gold');
          if (gsap) track(gsap.to(callout, { opacity: 1, scale: 1, duration: 0.34 * scale, ease: 'back.out(1.7)' }));
          if (!(await waitMs(920))) return;

          // 階段 C：GLSL 弧形月牙斬擊＋110ms 動漫級頓幀＋3D 實圖軍徽斜劈雙半翻飛！
          if (gsap) track(gsap.to(callout, { opacity: 0, scale: 0.85, duration: 0.16 * scale }));
          gameEl.classList.remove('eg-freeze');
          g.players.forEach(function (p) {
            var fe = UI.frames && UI.frames[p.seat];
            if (!fe) return;
            if (res.winners.indexOf(p.seat) < 0) { fe.classList.remove('eg-win-glow'); fe.classList.add('eg-lose-dim'); }
          });
          hideBanner();
          sfxKatanaSlash();
          if (gl) {
            gl.clearEmblem();
            gl.spawnSlash(hHex, 0.58);
            gl.spawnSplitHalves3D(fakeData, hHex);
            gl.state.hitStop = 0.11;   // 110ms 斬擊卡肉頓幀！
            gl.triggerShake(0.45);
            gl.impactLight.color.setHex(hHex);
            gl.emitParticles(gl.anchor, [hHex, 0xffffff, fakeHex], 130, { spdMin: 2.2, spdMax: 6.4, sizeMin: 0.16, sizeMax: 0.44, lifeMin: 0.8, lifeMax: 1.6 });
            if (gsap) track(gsap.fromTo(gl.impactLight, { intensity: 46 }, { intensity: 4, duration: 0.65 * scale, ease: 'power3.out' }));
          }
          fireAnamorphic(hCss, 'rgba(130,255,190,.75)');
          if (!(await waitMs(680))) return;

          // 階段 D：真正截胡勝方 3D 軍徽超新星降臨！
          var trueData = prepareEmblemCanvas(await trueImP, hijack.trueCamp);
          if (!alive) return;
          var tHex = CAMP_HEX[hijack.trueCamp] || 0x52eb9a, tCss = CAMP_CSS[hijack.trueCamp] || '#61ea9f';
          fireStinger();
          sfxSubBoom(1.15);
          if (gl) {
            gl.godMat.uniforms.uColA.value.setHex(0xffe9a6);
            gl.godMat.uniforms.uColB.value.setHex(tHex);
            gl.rimLight.color.setHex(tHex);
            gl.impactLight.color.setHex(tHex);
            var tEmb = gl.setEmblem(trueData, tHex);
            gl.triggerShake(0.32);
            gl.spawnShock(tHex, 3.8, 1.25, 1.35);
            gl.spawnShock(0xffe299, 2.9, 1.0, 1.05);
            gl.spawnFoil3D([tHex, 0xf6d884, 0xffffff, 0x2a8f54], 150, false);
            gl.emitParticles(gl.anchor, [tHex, 0xfff5cf, 0xffffff], 160, { spdMin: 1.2, spdMax: 5.2, sizeMin: 0.14, sizeMax: 0.42, lifeMin: 1.2, lifeMax: 2.5, grav: 0.45 });
            if (gsap) {
              track(gsap.to(gl.godMat.uniforms.uOpacity, { value: 0.96, duration: 0.55 * scale }));
              track(gsap.fromTo(gl.camera.position, { z: 9.0 }, { z: 10, duration: 0.72 * scale, ease: 'expo.out' }));
              track(gsap.fromTo(gl.impactLight, { intensity: 40 }, { intensity: 3.0, duration: 1.1 * scale, ease: 'power3.out' }));
              track(gsap.fromTo(tEmb.group.position, { z: 4.8 }, { z: 0.35, duration: 0.62 * scale, ease: 'expo.out' }));
              track(gsap.fromTo(tEmb.group.rotation, { x: -0.35, y: -0.42 }, { x: 0, y: 0, duration: 0.85 * scale, ease: 'expo.out' }));
              track(gsap.fromTo(tEmb.mat.uniforms.uSheen, { value: -0.7 }, { value: 1.9, duration: 1.3 * scale, delay: 0.25 * scale, ease: 'power2.inOut' }));
            }
          } else {
            fallbackEmb.innerHTML = '<img src="' + trueData.canvas.toDataURL() + '" alt="">';
            fallbackEmb.style.opacity = '1';
          }
          fireAnamorphic(tCss, 'rgba(180,255,215,.65)');
          showBanner(hijack.trueCamp, hijack.isAgent ? '特工截胡奪勝' : '絕密截胡奪勝', res.text || '', true);
          if (!(await waitMs(2650))) return;
          cleanup(true);
          return;
        }

        // ---------- 劇情 C：我方獲勝（LoL 主堡級 3D 流光匯聚 → 內爆 → 超新星軍徽降臨） ----------
        if (won) {
          var winCamp = res.camp || (g.players[res.winners[0]] && g.players[res.winners[0]].identity) || g.players[UI.me].identity || 'jun';
          var winHex = CAMP_HEX[winCamp] || 0xe7c068, winCss = CAMP_CSS[winCamp] || '#e7c068';
          var winImP = getEmblemImg(winCamp);
          g.players.forEach(function (p) {
            var fe = UI.frames && UI.frames[p.seat];
            if (!fe) return;
            if (res.winners.indexOf(p.seat) >= 0) { fe.style.setProperty('--eg-glow', winCss); fe.classList.add('eg-win-glow'); }
            else fe.classList.add('eg-lose-dim');
          });
          if (gsap) track(gsap.to(vignette, { opacity: 1, duration: 0.55 * scale }));
          sfxChargeImplode(0.84);
          if (gl) {
            res.winners.forEach(function (ws) {
              var pt = seatPt(ws);
              if (pt) gl.spawnRibbon(pt.x, pt.y, winHex, 0.82);
            });
            // 內爆漩渦：粒子向心螺旋被吸入中心，鏡頭緩慢推進！
            gl.emitParticles(gl.anchor, [winHex, 0xffe8a6, 0xffffff], 110, { implode: true, sizeMin: 0.14, sizeMax: 0.36, lifeMin: 0.65, lifeMax: 0.88 });
            if (gsap) track(gsap.to(gl.camera.position, { z: 8.8, duration: 0.84 * scale, ease: 'power3.in' }));
          }
          if (!(await waitMs(860))) return;

          var winData = prepareEmblemCanvas(await winImP, winCamp);
          if (!alive) return;
          fireStinger();
          sfxSubBoom(1.15);
          var foilPal = winCamp === 'jun'
            ? [0xf7dc8d, 0x7ac7ff, 0xffffff, 0xc7963e]
            : winCamp === 'qian'
              ? [0xf7dc8d, 0xff7079, 0xffffff, 0xc7963e]
              : [0xf7dc8d, 0x5ef0a2, 0xffffff, 0x2c8f55];
          if (gl) {
            gl.godMat.uniforms.uColA.value.setHex(0xffe8a4);
            gl.godMat.uniforms.uColB.value.setHex(winHex);
            gl.rimLight.color.setHex(winHex);
            gl.impactLight.color.setHex(winHex);
            var wEmb = gl.setEmblem(winData, winHex);
            gl.state.hitStop = 0.065;   // 65ms 衝擊頓幀！
            gl.triggerShake(0.36);
            gl.spawnShock(0xffe49c, 3.9, 1.32, 1.35);
            gl.spawnShock(winHex, 3.1, 1.05, 1.15);
            gl.spawnFoil3D(foilPal, 145, false);
            gl.emitParticles(gl.anchor, [0xfff6d8, winHex, 0xffffff], 180, { spdMin: 1.4, spdMax: 5.6, sizeMin: 0.14, sizeMax: 0.44, lifeMin: 1.3, lifeMax: 2.7, grav: 0.4 });
            if (gsap) {
              track(gsap.to(gl.godMat.uniforms.uOpacity, { value: 0.96, duration: 0.55 * scale }));
              track(gsap.to(gl.camera.position, { z: 10.1, duration: 0.82 * scale, ease: 'expo.out' }));
              track(gsap.fromTo(gl.impactLight, { intensity: 44 }, { intensity: 3.2, duration: 1.2 * scale, ease: 'power3.out' }));
              track(gsap.fromTo(wEmb.group.position, { z: 5.0 }, { z: 0.35, duration: 0.65 * scale, ease: 'expo.out' }));
              track(gsap.fromTo(wEmb.group.rotation, { x: -0.34, y: 0.42 }, { x: 0, y: 0, duration: 0.92 * scale, ease: 'expo.out' }));
              track(gsap.fromTo(wEmb.mat.uniforms.uFlash, { value: 0.85 }, { value: 0, duration: 0.55 * scale, ease: 'power3.out' }));
              track(gsap.fromTo(wEmb.mat.uniforms.uSheen, { value: -0.75 }, { value: 1.95, duration: 1.35 * scale, delay: 0.25 * scale, ease: 'power2.inOut' }));
            }
          } else {
            fallbackEmb.innerHTML = '<img src="' + winData.canvas.toDataURL() + '" alt="">';
            fallbackEmb.style.opacity = '1';
          }
          fireAnamorphic(winCss, 'rgba(255,236,184,.68)');
          var titleStr = res.camp ? (res.camp === 'te' && res.winners.length > 1 ? '特工同勝' : (WIN_TITLE[res.camp] || '勝利')) : '單獨獲勝';
          showBanner(winCamp, titleStr, res.text || '', true);
          if (!(await waitMs(2650))) return;
          cleanup(true);
          return;
        }

        // ---------- 劇情 D：我方落敗（Voronoi 有機熔岩裂紋 → 28 塊真實 3D 金屬碎塊爆裂 → 3D 浮雕火漆重砸） ----------
        var myCamp = (g.players[UI.me] && g.players[UI.me].identity) || 'jun';
        var enemyCamp = res.camp || (g.players[res.winners[0]] && g.players[res.winners[0]].identity) || 'qian';
        var enemyCss = CAMP_CSS[enemyCamp] || '#ff6f77';
        g.players.forEach(function (p) {
          var fe = UI.frames && UI.frames[p.seat];
          if (!fe) return;
          if (res.winners.indexOf(p.seat) >= 0) { fe.style.setProperty('--eg-glow', enemyCss); fe.classList.add('eg-win-glow'); }
          else fe.classList.add('eg-lose-dim');
        });
        gameEl.classList.add('eg-noir');
        vignette.classList.add('lose');
        if (gsap) track(gsap.to(vignette, { opacity: 1, duration: 0.65 * scale }));

        var myData = prepareEmblemCanvas(await getEmblemImg(myCamp), myCamp);
        if (!alive) return;
        var loseSeal = gl ? gl.createWaxSeal3D('行動', '失敗') : null;
        var mEmb = gl ? gl.setEmblem(myData, 0xff3224) : null;
        if (gl && mEmb) {
          gl.rimLight.color.setHex(0xff4248);
          gl.impactLight.color.setHex(0xff3828);
          if (gsap) {
            track(gsap.fromTo(mEmb.group.scale, { x: 0.85, y: 0.85, z: 0.85 }, { x: 1, y: 1, z: 1, duration: 0.45 * scale, ease: 'power3.out' }));
            track(gsap.to(gl.camera.position, { z: 9.1, duration: 1.2 * scale, ease: 'power2.in' }));
          }
        } else {
          fallbackEmb.innerHTML = '<img src="' + myData.canvas.toDataURL() + '" alt="">';
          fallbackEmb.style.opacity = '1';
        }

        // 3 波有機 Voronoi 熔岩裂紋擴散（由內向外龜裂、冒煙與熔融火星）
        var crackLevels = [0.38, 0.72, 1.0];
        for (var ci = 0; ci < 3; ci++) {
          sfxCrack(ci);
          if (gl && mEmb) {
            gl.triggerShake(0.11 + ci * 0.06);
            gl.emitParticles(gl.anchor, [0xff5b3a, 0xffcc88, 0xff2a34], 32, { spdMin: 1.0, spdMax: 3.2, sizeMin: 0.14, sizeMax: 0.34, lifeMin: 0.5, lifeMax: 1.0, spread: 0.7 });
            if (gsap) {
              track(gsap.to(mEmb.mat.uniforms.uCrack, { value: crackLevels[ci], duration: 0.34 * scale, ease: 'power2.out' }));
              track(gsap.fromTo(mEmb.group.rotation, { z: (ci % 2 ? 1 : -1) * 0.045 }, { z: 0, duration: 0.3 * scale, ease: 'elastic.out(1, 0.3)' }));
              track(gsap.fromTo(gl.impactLight, { intensity: 8 + ci * 6 }, { intensity: 2, duration: 0.35 * scale }));
            }
          }
          if (!(await waitMs(380))) return;
        }

        // BOOM！80ms 頓幀 → 28 塊真實 3D 厚度實圖軍徽碎塊朝鏡頭爆裂飛散！
        fireStinger();
        sfxShatterCrash();
        if (gl) {
          gl.clearEmblem();
          gl.spawnVoronoiShatter(myData, 0xff3b22);
          gl.state.hitStop = 0.08;   // 80ms 爆裂卡肉頓幀！
          gl.triggerShake(0.46);
          gl.spawnShock(0xe63b42, 3.8, 1.25, 1.35);
          gl.emitParticles(gl.anchor, [0xff6044, 0xffc699, 0xd82a34], 150, { spdMin: 1.6, spdMax: 5.8, sizeMin: 0.14, sizeMax: 0.42, lifeMin: 1.0, lifeMax: 2.2, grav: 1.3 });
          // 柔和體積暗紅煙塵雲
          gl.emitParticles(gl.anchor, [0x582428, 0x3b2c2a, 0x6e3a32], 65, { spdMin: 0.4, spdMax: 2.2, sizeMin: 0.65, sizeMax: 1.45, soft: 1.0, lifeMin: 1.4, lifeMax: 2.8, grav: -0.22, drag: 0.95 });
          if (gsap) {
            track(gsap.to(gl.camera.position, { z: 10.2, duration: 0.85 * scale, ease: 'expo.out' }));
            track(gsap.fromTo(gl.impactLight, { intensity: 48 }, { intensity: 2.8, duration: 1.15 * scale, ease: 'power3.out' }));
          }
        } else {
          fallbackEmb.style.opacity = '0';
        }
        fireAnamorphic('rgba(235,66,74,.88)', 'rgba(255,145,130,.62)');
        if (!(await waitMs(1020))) return;

        // 3D 浮雕亮面血紅火漆大印從鏡頭上方重重砸落＋3D 熔蠟液滴飛濺！
        sfxSubBoom(1.05);
        if (gl && loseSeal) {
          loseSeal.visible = true;
          if (gsap) {
            track(gsap.to(loseSeal.position, { z: 0.28, duration: 0.36 * scale, ease: 'power4.in', onComplete: function () {
              gl.triggerShake(0.32);
              gl.spawnShock(0xc6242c, 3.1, 1.05, 1.15);
              gl.spawnFoil3D([0xb81822], 28, true);
              gl.emitParticles(gl.anchor, [0xff555c, 0xa8161e, 0xffbbb5], 64, { spdMin: 1.2, spdMax: 4.2, sizeMin: 0.14, sizeMax: 0.36, lifeMin: 0.7, lifeMax: 1.4 });
              track(gsap.fromTo(gl.impactLight, { intensity: 30 }, { intensity: 3.5, duration: 0.85 * scale, ease: 'power3.out' }));
              fireAnamorphic('rgba(214,48,58,.82)', 'rgba(255,120,124,.45)');
            } }));
            track(gsap.to(loseSeal.rotation, { x: 0.05, y: -0.05, z: -0.18, duration: 0.36 * scale, ease: 'power4.in' }));
            track(gsap.to(loseSeal.scale, { x: 1, y: 1, z: 1, duration: 0.36 * scale, ease: 'power4.in' }));
          }
        }
        if (!(await waitMs(380))) return;
        showBanner('lose', '行動失敗', res.text || '', false);
        if (!(await waitMs(2350))) return;
        cleanup(true);
      })();
    });
  };
})(FS);
