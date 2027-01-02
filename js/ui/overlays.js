// 風聲再臨 單機同人版：角色攻略面板與卡牌／角色懸停（長按）說明框。
var FS = globalThis.FS || (globalThis.FS = {});
(function (S) {
  'use strict';
  var UI = S.UI, V = window.FSView, U = UI._;
  var $ = U.$, el = U.el, esc = U.esc, tagName = U.tagName, coverOk = U.coverOk;

  // 輕量攻略中繼資料（僅定位與星數，約 0.6 KB）：選角卡、提示框與「！」鈕可立即顯示，完整攻略文字（22 KB）於點擊時按需載入
  S.GuidePosNames = { atk: '攻擊型', ctl: '操控型', info: '資訊型', res: '資源型', def: '防守型' };
  S.GuideMeta = {
    daili: { pos: 'atk', stars: 2 }, shashou: { pos: 'atk', stars: 2 }, huangque: { pos: 'atk', stars: 3 }, xiangshui: { pos: 'atk', stars: 3 },
    xiaomage: { pos: 'atk', stars: 4 }, heimeigui: { pos: 'atk', stars: 4 }, laojin: { pos: 'atk', stars: 4 }, daofeng: { pos: 'atk', stars: 5 },
    emeifeng: { pos: 'ctl', stars: 2 }, qibai: { pos: 'ctl', stars: 2 }, xiaobai: { pos: 'ctl', stars: 2 }, laoqiang: { pos: 'ctl', stars: 3 },
    guaidao: { pos: 'ctl', stars: 5 }, chuzhang: { pos: 'ctl', stars: 5 }, fuermosi: { pos: 'info', stars: 2 }, yidianyuan: { pos: 'info', stars: 3 },
    liujie: { pos: 'info', stars: 3 }, gangtie: { pos: 'res', stars: 3 }, fuping: { pos: 'res', stars: 3 }, lifu: { pos: 'res', stars: 3 },
    dameinv: { pos: 'res', stars: 4 }, fushe: { pos: 'res', stars: 4 }, beileimao: { pos: 'def', stars: 1 }, shanling: { pos: 'def', stars: 3 },
    laogui: { pos: 'def', stars: 5 }
  };
  UI.guideInfo = function (id) { return (S.Guide && S.Guide[id]) || (S.GuideMeta && S.GuideMeta[id]) || null; };
  UI.guidePosName = function (pos) { return (S.GuidePos && S.GuidePos[pos] && S.GuidePos[pos].name) || (S.GuidePosNames && S.GuidePosNames[pos]) || ''; };

  // ---------- 角色攻略（黃色「！」鈕，使用者 2026-11-23 指定；文字在 js/data/guides.js，按需載入）----------
  // 開啟方式：選角色卡、牌桌上看得到的角色圖、自己的任務欄右上的「！」，以及主選單／遊戲選單的「角色攻略」。
  // 別人面朝下的角色沒有「！」（看不到是誰）；致命香水蓋著的角色只有自己打開時才顯示。
  UI.guideBtn = function (id, cls, extra) {
    return '<button type="button" class="gbtn' + (cls ? ' ' + cls : '') + '" data-guide="' + id + '"' + (extra || '') + ' title="角色攻略">！</button>';
  };
  UI.starsHTML = function (n) {
    var s = ''; for (var i = 1; i <= 5; i++) s += '<i' + (i <= n ? ' class="on"' : '') + '>★</i>';
    return '<span class="gstars" title="機密任務難度 ' + n + '／5">' + s + '</span>';
  };
  function guideRoleArt(id, cls) {
    var r = S.RoleById[id], img = S.R.img(id);
    return img ? '<img class="' + cls + '" src="' + img + '" alt="">' : '<div class="' + cls + ' gph">' + r.name + '</div>';
  }
  function guideIndexHTML(cur) {   // 全部角色，依定位分組
    return S.GuidePosOrder.map(function (k) {
      var ids = S.Roles.filter(function (r) { return S.Guide[r.id] && S.Guide[r.id].pos === k; }).map(function (r) { return r.id; });
      ids.sort(function (a, b) { return S.Guide[a].stars - S.Guide[b].stars || S.Guide[b].rate - S.Guide[a].rate; });
      return '<div class="gi-row"><b class="gpos pos-' + k + '">' + S.GuidePos[k].name + '</b>' + ids.map(function (id) {
        return '<button type="button" class="gi-chip' + (id === cur ? ' cur' : '') + '" data-gopen="' + id + '">' + S.RoleById[id].name + '</button>';
      }).join('') + '</div>';
    }).join('');
  }
  function guideListHTML() {   // 主選單打開時：角色一覽
    return '<div class="ghome"><h2>角色攻略</h2><p class="gsub">25 位角色依玩法分成五種定位；同一種定位裡依機密任務由易到難排。點一位看攻略。</p>' +
      S.GuidePosOrder.map(function (k) {
        var ids = S.Roles.filter(function (r) { return S.Guide[r.id] && S.Guide[r.id].pos === k; }).map(function (r) { return r.id; });
        ids.sort(function (a, b) { return S.Guide[a].stars - S.Guide[b].stars || S.Guide[b].rate - S.Guide[a].rate; });
        return '<section class="gl-sec"><h3><b class="gpos pos-' + k + '">' + S.GuidePos[k].name + '</b><span>' + esc(S.GuidePos[k].text) + '</span></h3><div class="gl-grid">' + ids.map(function (id) {
          var r = S.RoleById[id], gd = S.Guide[id];
          return '<button type="button" class="gl-card" data-gopen="' + id + '">' + guideRoleArt(id, 'gl-art') + '<span class="gl-txt"><b>' + r.name + (r.status ? '<i>狀態</i>' : '') + '</b><span>' + esc(gd.line) + '</span>' +
            '<small>任務 ' + UI.starsHTML(gd.stars) + '</small></span></button>';
        }).join('') + '</div></section>';
      }).join('') + '</div>';
  }
  function guideRoleHTML(id, o) {
    var r = S.RoleById[id], gd = S.Guide[id], g = UI.game;
    var h = '<div class="ghead">' + guideRoleArt(id, 'g-art') + '<div class="gmain"><div class="gname">' + r.name + '<small>' + esc(r.title) + '</small></div>' +
      '<div class="gtags"><span class="gpos pos-' + gd.pos + '">' + S.GuidePos[gd.pos].name + '</span>' + (r.status ? '<span class="gst">狀態角色</span>' : '') + '</div>' +
      '<div class="gline">' + esc(gd.line) + '</div><div class="gpostext">' + S.GuidePos[gd.pos].name + '：' + esc(S.GuidePos[gd.pos].text) + '</div></div></div>';
    var left = '<h3>技能（白話）</h3>' + r.skills.map(function (x) {
      var extraNote = x.id === 'xianjing'
        ? '<small class="gor">發動條件：自己面前須存有至少一張「未加密」假情報（帶鎖頭標記的假情報無法燒毀）；且身分牌尚未翻開。</small>' : '';
      return '<div class="gsk"><div class="gsk-n"><b>' + x.name + '</b>' + (x.tag ? '<em class="t-' + x.tag + '">' + tagName(x.tag) + '</em>' : '') + '</div><p>' + esc(gd.skills[x.id] || x.text) + '</p>' +
        '<small>卡面：' + esc(x.text) + '</small>' + extraNote + '</div>';
    }).join('') + (r.status ? '<div class="gnote">' + esc(S.GuideStatus) + '</div>' : '') +
      '<h3>打法</h3><p class="gplay">' + esc(gd.play) + '</p>';
    var me = g && g.players[UI.me] && g.players[UI.me].role === id ? g.players[UI.me] : null, cover = '';   // 自己的角色：加上自己的任務資訊
    if (me && me.role === 'xiangshui' && coverOk(me) && S.Guide[me.flags.covered]) {   // 只有自己看得到蓋著的角色
      var cv = S.RoleById[me.flags.covered], cg = S.Guide[cv.id];
      cover = '<div class="gcover"><b>你蓋著的是 ' + cv.name + '</b>' + UI.starsHTML(cg.stars) + '<span class="gword">' + S.GuideStarWord[cg.stars] + '</span><p>' + esc(cg.mission) + '</p>' +
        '<button type="button" class="gi-chip" data-gopen="' + cv.id + '">看 ' + cv.name + ' 的攻略</button></div>';
    }
    var amTe = me && me.identity === 'te';
    var right = '<h3 class="gmis-h">機密任務 ' + UI.starsHTML(gd.stars) + '<span class="gword">' + S.GuideStarWord[gd.stars] + '</span></h3>' +
      '<div class="gmis' + (o && o.focus === 'mission' ? ' focus' : '') + '">' + (amTe ? '<b class="gyou">你是特工：這就是你的勝利條件</b>' : '') + '<p>' + esc(gd.mission) + '</p>' +
      '<small>卡面：' + esc(r.mission) + '</small>' + (r.mission.indexOf('／') >= 0 ? '<small class="gor">卡面的「潛伏／軍情」是「或」：同一種顏色湊滿（例如全部都是紅），不是紅藍混合。潛伏＝紅、軍情＝藍。</small>' : '') +
      (S.MISSION_DUAL[id] ? '<small>' + S.DUAL_NOTE + '。</small>' : '') + '<small>電腦當特工的勝率：' + gd.rate + '%</small></div>' + cover +
      '<div class="gnote">' + esc(S.GuideMission) + '<br>' + esc(S.GuideRateNote) + '</div>' +
      '<h3>常見問題</h3>' + S.GuideQA.filter(function (x) { return !x.status || r.status; }).map(function (x) {
        return '<details class="gqa"><summary>' + esc(x.q) + '</summary><p>' + esc(x.a) + '</p></details>';
      }).join('');
    return h + '<div class="gbody"><div class="gcol">' + left + '</div><div class="gcol">' + right + '</div></div>' +
      '<div class="gidx"><button type="button" class="gi-chip home" data-gopen="">☰ 全部角色</button>' + guideIndexHTML(id) + '</div>';
  }
  UI.openGuide = function (id, o) {
    o = o || {};
    UI.hideTip();
    if (!S.Guide) {
      if (S.Main && S.Main.ensureGuides) {
        S.Main.ensureGuides().then(function () { if (S.Guide) UI.openGuide(id, o); }).catch(function () {});
      }
      return;
    }
    var ov = $('guide');
    if (!ov) { ov = el('div', 'hidden'); ov.id = 'guide'; $('stage').appendChild(ov); }
    ov.className = '';
    ov.innerHTML = '<div class="gbox">' + '<button type="button" class="gclose" title="關閉">✕</button>' + (id && S.Guide[id] ? guideRoleHTML(id, o) : guideListHTML()) + '</div>';
    ov.onclick = function (ev) {
      if (UI.suppressClick) return;
      var t = ev.target;
      if (t === ov || (t.closest && t.closest('.gclose'))) { UI.closeGuide(); return; }
      var op = t.closest ? t.closest('[data-gopen]') : null;
      if (op) UI.openGuide(op.dataset.gopen || null);
    };
    var box = ov.querySelector('.gbox'); box.scrollTop = 0;
    var fm = ov.querySelector('.gmis.focus'); if (fm && fm.scrollIntoView) fm.scrollIntoView({ block: 'nearest' });
  };
  UI.closeGuide = function () { var ov = $('guide'); if (ov) { ov.className = 'hidden'; ov.innerHTML = ''; ov.onclick = null; } };

  // ---------- 說明框：滑鼠停留／手機長按 ----------
  UI.bindTips = function () {
    var st = $('stage'), timer = 0;
    // 「！」鈕：先攔下來，不讓選角色卡、玩家框的點擊一起觸發
    document.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('.gbtn') : null;
      if (!b) return;
      ev.stopPropagation(); ev.preventDefault();
      if (UI.suppressClick) return;
      UI.openGuide(b.dataset.guide || null, { focus: b.dataset.focus || '' });
    }, true);
    document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && $('guide') && $('guide').className !== 'hidden') UI.closeGuide(); });
    st.addEventListener('mouseover', function (ev) { if (V.touch && V.mob) return; var t = ev.target.closest ? ev.target.closest('[data-tip]') : null; if (t) UI.showTip(t); });
    st.addEventListener('mouseout', function (ev) { var t = ev.target.closest ? ev.target.closest('[data-tip]') : null; if (t && !(ev.relatedTarget && t.contains(ev.relatedTarget))) UI.hideTip(); });
    // 說明框收得太遲鈍（使用者 2026-11-24）：手牌重畫時，滑鼠停著的那張牌被換掉，瀏覽器不會送「滑鼠離開」。
    // 改成滑鼠一動就檢查：說明的對象已經不在畫面上，或游標不在它範圍內，就立刻收起
    document.addEventListener('mousemove', function (ev) {
      var t = UI._tipT; if (!t) return;
      if (!t.isConnected) { UI.hideTip(); return; }
      var r = t.getBoundingClientRect();
      if (ev.clientX < r.left - 2 || ev.clientX > r.right + 2 || ev.clientY < r.top - 2 || ev.clientY > r.bottom + 2) UI.hideTip();
    }, { passive: true });
    st.addEventListener('touchstart', function (ev) {
      var t = ev.target.closest ? ev.target.closest('[data-tip]') : null;
      clearTimeout(timer); if (!t) return;
      timer = setTimeout(function () { UI.showTip(t); UI.suppressClick = true; }, 450);
    }, { passive: true });
    var end = function () { clearTimeout(timer); UI.hideTip(); setTimeout(function () { UI.suppressClick = false; }, 60); };
    st.addEventListener('touchend', end); st.addEventListener('touchcancel', end); st.addEventListener('touchmove', function () { clearTimeout(timer); }, { passive: true });
  };
})(FS);
