// 風聲再臨 單機同人版：機密戰報檔案室（歷史牌局回顧、互動棋盤推演、決策覆盤、身分暴露波形與 AI Prompt 匯出，全程手繪風格 SVG 圖示）
var FS = globalThis.FS || (globalThis.FS = {});
(function (S) {
  'use strict';

  var CAMP_ZH = S.CAMP || { jun: '軍情', qian: '潛伏', te: '特工' };
  var MODE_ZH = S.MODE_TEXT || { mi: '密電', wen: '文本', zhi: '直達', any: '任選' };
  var COL_ZH = S.COLOR_SHORT || { red: '紅', blue: '藍', black: '假', dual: '雙色' };

  // ---------- 專屬民國諜報銅件 SVG 圖示組（完全取代系統 Emoji，維持本體美術一致） ----------
  function svgIco(body, cls, vb) {
    return '<svg class="hs-ico' + (cls ? ' ' + cls : '') + '" viewBox="' + (vb || '0 0 24 24') + '" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + body + '</svg>';
  }
  var ICO = {
    corner: '<svg viewBox="0 0 28 28" fill="none" stroke="currentColor" aria-hidden="true"><path d="M1 26V1h25" stroke-width="1.8"/><path d="M6 21V6h15" stroke-width="1"/><path d="M1 1l5 5" stroke-width="1"/><rect x="8.5" y="8.5" width="3.2" height="3.2" transform="rotate(45 10.1 10.1)" fill="currentColor" stroke="none"/></svg>',
    dossier: svgIco('<path d="M3 6.5h6.5l2 2H21v10.5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6.5z"/><path d="M3 10.5h18"/><circle cx="15.5" cy="15" r="2.2"/><path d="M7 14h4M7 16.8h3"/>', 'lg'),
    board: svgIco('<circle cx="12" cy="12" r="8.5"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3"/><polygon points="12,6.8 14.2,12 12,17.2 9.8,12" fill="currentColor" opacity=".32"/><path d="M12 7v10"/>'),
    scales: svgIco('<path d="M12 4v16M7 20h10M5 8h14"/><path d="M5 8l-2.5 5.5a3 3 0 0 0 5 0L5 8zM19 8l-2.5 5.5a3 3 0 0 0 5 0L19 8z"/><circle cx="12" cy="4" r="1.2" fill="currentColor"/>'),
    radar: svgIco('<path d="M3 17h3l2.2-7.5 3.3 10 3.2-12 2.3 6.5H21"/><path d="M3 4v16h18" opacity=".45"/>'),
    telegraph: svgIco('<path d="M5 4h11l3 3v13H5V4z"/><path d="M16 4v3h3"/><path d="M8.5 11h7M8.5 14.5h7M8.5 18h4.5"/><circle cx="15.5" cy="18" r="1" fill="currentColor"/>'),
    eye: svgIco('<path d="M2.5 12s3.6-6 9.5-6 9.5 6 9.5 6-3.6 6-9.5 6-9.5-6-9.5-6z"/><circle cx="12" cy="12" r="2.8"/><circle cx="12" cy="12" r="1" fill="currentColor"/>'),
    fedora: svgIco('<path d="M2.5 15.5c3 1.4 16 1.4 19 0"/><path d="M6.5 15L8 8.2c.3-1.2 1.8-1.7 4-.9 2.2-.8 3.7-.3 4 .9l1.5 6.8"/><path d="M7.2 12.6h9.6"/>'),
    copy: svgIco('<rect x="8" y="8" width="11" height="12" rx="1"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>'),
    dl: svgIco('<path d="M12 4v11M7.5 11.5L12 16l4.5-4.5M4 19.5h16"/>'),
    ul: svgIco('<path d="M12 16V5M7.5 9.5L12 5l4.5 4.5M4 19.5h16"/>'),
    back: svgIco('<path d="M15 5l-7 7 7 7"/><path d="M8 12h11"/>'),
    close: svgIco('<path d="M6 6l12 12M18 6L6 18"/>'),
    trash: svgIco('<path d="M4 7h16M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13M10 11v6M14 11v6"/>'),
    quill: svgIco('<path d="M20 4c-6 1-11 5-13 11l-2 5 5-2c6-2 10-7 10-14z"/><path d="M14 10l-7 7"/>'),
    bolt: svgIco('<polygon points="13,3 5,13.5 11.5,13.5 10.5,21 19,10.5 12.5,10.5" fill="currentColor" opacity=".25"/><path d="M13 3L5 13.5h6.5L10.5 21 19 10.5h-6.5L13 3z"/>'),
    warn: svgIco('<polygon points="12,3 21,19.5 3,19.5" fill="currentColor" opacity=".18"/><path d="M12 3l9 16.5H3L12 3zM12 9.5v4.8"/><circle cx="12" cy="17" r=".9" fill="currentColor"/>'),
    check: svgIco('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
    lock: svgIco('<rect x="5.5" y="10.5" width="13" height="9.5" rx="1"/><path d="M8.5 10.5V7.5a3.5 3.5 0 0 1 7 0v3"/>'),
    turn: svgIco('<path d="M4 9h14l-3-3M20 15H6l3 3"/>'),
    envelope: svgIco('<rect x="3" y="5.5" width="18" height="13" rx="1"/><path d="M3 6.5l9 6.5 9-6.5"/><circle cx="12" cy="13" r="1.7" fill="currentColor"/>'),
    cardBack: svgIco('<rect x="5" y="3" width="14" height="18" rx="1"/><rect x="7.5" y="5.5" width="9" height="13"/><path d="M9.5 9.5l5 5M14.5 9.5l-5 5"/>'),
    first: svgIco('<path d="M6 6v12M18 6l-7 6 7 6"/>'),
    prev: svgIco('<path d="M15 6l-7 6 7 6"/>'),
    next: svgIco('<path d="M9 6l7 6-7 6"/>'),
    last: svgIco('<path d="M18 6v12M6 6l7 6-7 6"/>'),
    pin: svgIco('<circle cx="12" cy="9" r="3.5"/><path d="M12 12.5V21"/>'),
    search: svgIco('<circle cx="10.5" cy="10.5" r="6"/><path d="M15.2 15.2L20 20"/>')
  };

  // 復古印章 SVG（勝／敗／平）
  function sealStampSVG(outcome) {
    var ch = outcome === 'win' ? '勝' : (outcome === 'tie' ? '平' : '敗');
    var col = outcome === 'win' ? '#e86055' : (outcome === 'tie' ? '#deb564' : '#96a59d');
    return '<span class="hs-stamp" title="' + (outcome === 'win' ? '勝利' : outcome === 'tie' ? '平手' : '落敗') + '">' +
      '<svg viewBox="0 0 36 36" width="32" height="32" aria-hidden="true">' +
        '<rect x="2" y="2" width="32" height="32" rx="3" fill="' + col + '" fill-opacity=".2" stroke="' + col + '" stroke-width="2.2"/>' +
        '<rect x="5" y="5" width="26" height="26" rx="1.5" fill="none" stroke="' + col + '" stroke-width=".9" stroke-dasharray="2 1.2"/>' +
        '<text x="18" y="24.5" text-anchor="middle" fill="' + col + '" font-family="Noto Serif TC, Songti TC, serif" font-size="19" font-weight="900">' + ch + '</text>' +
      '</svg></span>';
  }

  function campEmblemHTML(camp) {
    var map = { jun: 'assets/ui/emblem_jun.webp', qian: 'assets/ui/emblem_qian.webp', te: 'assets/ui/emblem_te.webp' };
    var p = map[camp];
    if (!p) return '';
    var src = S.asset ? S.asset(p) : p;
    return '<img class="hs-emb" src="' + esc(src) + '" alt="' + esc(CAMP_ZH[camp] || '') + '">';
  }

  function avatarBgUrl(roleId, seat) {
    if (roleId && S.R && S.R.img) {
      var rImg = S.R.img(roleId);
      if (rImg) return rImg;
    }
    var idx = ((seat || 0) % 6) + 1;
    var p = 'assets/ui/agent-0' + idx + '.webp';
    return S.asset ? S.asset(p) : p;
  }

  var overlay = null;
  var state = {
    open: false,
    matches: [],
    filter: 'all',          // all | win | lose | jun | qian | te
    selected: null,         // full match record
    tab: 'board',           // board | decisions | exposure | export
    godView: true,          // true=上帝視角, false=當時我方視角
    stepIdx: 0,
    decFilter: 'diff',      // key | diff | all
    promptExpanded: false
  };

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function cardById(id) {
    var list = S.Cards || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function fmtDate(ts) {
    try {
      var d = new Date(ts || Date.now());
      return (d.getMonth() + 1) + '/' + d.getDate() + ' ' +
        String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    } catch (e) { return ''; }
  }

  function cardPillHTML(id, hidden) {
    if (hidden) return '<span class="hs-card-pill back">' + ICO.cardBack + ' 密電暗牌</span>';
    var c = cardById(id);
    if (!c) return '<span class="hs-card-pill">#' + id + '</span>';
    var nm = (S.NAMES && S.NAMES[c.name]) || c.name;
    var md = MODE_ZH[c.send] || '';
    var marks = (c.turn ? ICO.turn : '') + (c.lock ? ICO.lock : '');
    return '<span class="hs-card-pill ' + esc(c.color) + '" title="' + esc(nm + '｜' + (COL_ZH[c.color] || '') + '·' + md) + '">' +
      esc((COL_ZH[c.color] || '') + '·' + nm) + marks + '</span>';
  }

  var toastEl = null, toastTimer = 0;
  function flashToast(msg) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.className = 'hs-toast-msg';
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = msg;
    toastEl.style.display = 'block';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { if (toastEl) toastEl.style.display = 'none'; }, 2200);
  }

  function copyText(txt) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(txt).catch(function () { return fallbackCopy(txt); });
    }
    return Promise.resolve(fallbackCopy(txt));
  }

  function fallbackCopy(txt) {
    var ta = document.createElement('textarea');
    ta.value = txt;
    ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
    document.body.appendChild(ta);
    ta.focus(); ta.select();
    try { document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(ta);
  }

  function downloadFile(filename, content, mime) {
    var blob = new Blob([content], { type: mime || 'text/plain;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { document.body.removeChild(a); URL.revokeObjectURL(url); }, 200);
  }

  function ensureOverlay() {
    if (overlay) return overlay;
    var stage = document.getElementById('stage') || document.body;
    overlay = document.createElement('div');
    overlay.id = 'history-overlay';
    overlay.className = 'hidden';
    stage.appendChild(overlay);
    overlay.addEventListener('click', onOverlayClick);
    overlay.addEventListener('input', onOverlayInput);
    overlay.addEventListener('change', onOverlayChange);
    document.addEventListener('keydown', onKeyDown);
    return overlay;
  }

  function onKeyDown(ev) {
    if (!state.open) return;
    if (ev.target && (ev.target.tagName === 'TEXTAREA' || ev.target.tagName === 'INPUT')) return;
    if (ev.key === 'Escape') {
      ev.preventDefault();
      if (state.selected) { state.selected = null; render(); }
      else HV.close();
      return;
    }
    if (state.selected && state.tab === 'board') {
      var max = Math.max(0, (state.selected.steps || []).length - 1);
      if (ev.key === 'ArrowLeft' && state.stepIdx > 0) { ev.preventDefault(); state.stepIdx--; render(); }
      else if (ev.key === 'ArrowRight' && state.stepIdx < max) { ev.preventDefault(); state.stepIdx++; render(); }
    }
  }

  function cornersHTML() {
    return '<span class="hs-corner tl">' + ICO.corner + '</span>' +
      '<span class="hs-corner tr">' + ICO.corner + '</span>' +
      '<span class="hs-corner bl">' + ICO.corner + '</span>' +
      '<span class="hs-corner br">' + ICO.corner + '</span>';
  }

  // ---------- 渲染：清單與戰績總覽 ----------
  function renderOverview() {
    var st = S.HistoryStore ? S.HistoryStore.computeStats(state.matches) : { total: 0, wins: 0, losses: 0, ties: 0, winRate: 0, survivalRate: 0, avgTurns: 0, decisionTotal: 0, expertAgreeRate: 0, keyDivergences: 0, byCamp: { jun: { games: 0, wins: 0, winRate: 0 }, qian: { games: 0, wins: 0, winRate: 0 }, te: { games: 0, wins: 0, winRate: 0, missionWins: 0 } }, byRole: [] };

    var filtered = state.matches.filter(function (m) {
      if (state.filter === 'all') return true;
      if (state.filter === 'win') return m.outcome === 'win';
      if (state.filter === 'lose') return m.outcome !== 'win';
      var me = (m.players || []).find(function (p) { return p.seat === m.humanSeat; });
      return me && me.identity === state.filter;
    });

    var campBar = function (k, label) {
      var b = st.byCamp[k] || { games: 0, wins: 0, winRate: 0 };
      var extra = k === 'te' && b.missionWins ? (' · 任務勝 ' + b.missionWins) : '';
      return '<div class="hs-camp-row">' +
        '<span class="tag">' + campEmblemHTML(k) + '<span>' + label + '</span></span>' +
        '<div class="track"><div class="fill ' + k + '" style="width:' + b.winRate + '%"></div></div>' +
        '<span class="stat">' + b.winRate + '%（' + b.wins + '/' + b.games + extra + '）</span>' +
      '</div>';
    };

    var roleChips = st.byRole.length
      ? '<div class="hs-role-chips">' + st.byRole.slice(0, 12).map(function (r) {
          var img = avatarBgUrl(r.roleId, 0);
          return '<span class="hs-role-chip"><img class="hs-av-mini" src="' + esc(img) + '" alt=""><b>' + esc(r.name) + '</b><span>' + r.winRate + '%（' + r.wins + '/' + r.games + '）</span><small style="color:#a1b0a4">存活 ' + r.survivalRate + '%</small></span>';
        }).join('') + '</div>'
      : '<div style="color:#a4b2a7;font-size:15.5px">完成含角色牌對局後將自動累計各角色勝率與存活率</div>';

    var filterBtn = function (k, label) {
      return '<button type="button" class="hs-btn sm' + (state.filter === k ? ' active' : '') + '" data-act="filter" data-val="' + k + '">' + label + '</button>';
    };

    var listHTML = filtered.length ? '<div class="hs-list">' + filtered.map(function (m) {
      var me = (m.players || []).find(function (p) { return p.seat === m.humanSeat; }) || {};
      var decTotal, agreed, keyCnt;
      if (m.decSummary) {
        decTotal = m.decSummary.total || 0;
        agreed = m.decSummary.agreed || 0;
        keyCnt = m.decSummary.keyDivergences || 0;
      } else {
        var decs = (m.decisions || []).filter(function (d) { return d && !d.trivial && d.expertText != null; });
        decTotal = decs.length;
        agreed = decs.filter(function (d) { return d.agreed; }).length;
        keyCnt = decs.filter(function (d) { return d.severity === 'key' || d.severity === 'blunder'; }).length;
      }
      var agreeStr = decTotal ? ('專家一致 ' + Math.round((agreed / decTotal) * 100) + '%') : '—';
      var avUrl = avatarBgUrl(me.role, m.humanSeat);
      return '<div class="hs-match is-' + esc(m.outcome || 'lose') + '">' +
        '<div class="hs-match-av" style="background-image:url(\'' + esc(avUrl) + '\')"></div>' +
        '<div class="hs-match-main">' +
          '<div class="hs-match-head">' +
            sealStampSVG(m.outcome) +
            (me.identity ? '<span class="hs-badge ' + esc(me.identity) + '">' + campEmblemHTML(me.identity) + esc(CAMP_ZH[me.identity]) + '</span>' : '') +
            '<span>' + esc(me.roleName ? (me.roleName + ' · ') : '') + (m.opts && m.opts.players || (m.players || []).length) + '人局</span>' +
            (keyCnt > 0 ? '<span class="hs-badge warn">' + ICO.warn + '關鍵分歧 ' + keyCnt + '</span>' : '') +
          '</div>' +
          '<div class="hs-match-meta">' +
            '<span>' + esc(fmtDate(m.ts)) + '</span>' +
            '<span>' + (m.turns || 0) + ' 回合</span>' +
            '<span>AI：' + esc(m.aiLabel || m.aiLevel || '標準') + '</span>' +
            '<span>' + agreeStr + '</span>' +
            '<span>' + esc(m.result && m.result.text || '') + '</span>' +
          '</div>' +
          (m.note ? '<div class="hs-match-note">' + ICO.quill + '<span>' + esc(m.note.slice(0, 90)) + (m.note.length > 90 ? '…' : '') + '</span></div>' : '') +
        '</div>' +
        '<div class="hs-match-acts">' +
          '<button type="button" class="hs-btn primary sm" data-act="open-match" data-id="' + esc(m.id) + '">' + ICO.board + '復盤推演</button>' +
          '<button type="button" class="hs-btn sm" data-act="quick-copy-prompt" data-id="' + esc(m.id) + '">' + ICO.copy + '複製 AI Prompt</button>' +
          '<button type="button" class="hs-btn danger sm" data-act="del-match" data-id="' + esc(m.id) + '">' + ICO.trash + '刪除</button>' +
        '</div>' +
      '</div>';
    }).join('') + '</div>' : '<div class="hs-empty">' +
      (state.matches.length ? '這個篩選條件目前沒有戰報檔案。' : '尚無歷史對局檔案。完成一局對戰（非新手教學）後將自動封存完整軌跡、專家 AI 對比與身分暴露分析。') +
    '</div>';

    return '<div class="hs-shell">' + cornersHTML() +
      '<div class="hs-top">' +
        '<div class="hs-top-l">' +
          '<div class="hs-title-grp">' +
            '<h2 class="hs-title">' + ICO.dossier + '機密戰報檔案室</h2>' +
            '<span class="hs-subtitle">CLASSIFIED ARCHIVE · MATCH REPLAY &amp; INTELLIGENCE ANALYSIS</span>' +
          '</div>' +
        '</div>' +
        '<div class="hs-top-r">' +
          '<button type="button" class="hs-btn sm" data-act="export-all">' + ICO.dl + '備份全部</button>' +
          '<button type="button" class="hs-btn sm" data-act="import-trigger">' + ICO.ul + '匯入檔案</button>' +
          '<input type="file" id="hs-import-file" accept=".json,.gz,application/json,application/gzip" style="display:none">' +
          '<button type="button" class="hs-btn" data-act="close">' + ICO.close + '關閉</button>' +
        '</div>' +
      '</div>' +
      '<div class="hs-body">' +
        '<div class="hs-kpis">' +
          '<div class="hs-kpi"><div class="lab">封存對局總數</div><div class="val">' + st.total + '</div><div class="sub">' + st.wins + ' 勝 ' + st.losses + ' 敗' + (st.ties ? (' ' + st.ties + ' 平') : '') + '</div></div>' +
          '<div class="hs-kpi"><div class="lab">綜合勝率</div><div class="val good">' + st.winRate + '%</div><div class="sub">存活率 ' + st.survivalRate + '% · 平均 ' + st.avgTurns + ' 回合</div></div>' +
          '<div class="hs-kpi"><div class="lab">專家 AI 一致率</div><div class="val">' + (st.decisionTotal ? st.expertAgreeRate + '%' : '—') + '</div><div class="sub">累計評析 ' + st.decisionTotal + ' 手決策</div></div>' +
          '<div class="hs-kpi"><div class="lab">關鍵分歧手數</div><div class="val" style="color:#f5cd74">' + st.keyDivergences + '</div><div class="sub">點擊局數即可回放與匯出檢討</div></div>' +
        '</div>' +
        '<div class="hs-split">' +
          '<div class="hs-panel"><h3>陣營勝率統計</h3>' + campBar('jun', '軍情') + campBar('qian', '潛伏') + campBar('te', '特工') + '</div>' +
          '<div class="hs-panel"><h3>常用角色戰績</h3>' + roleChips + '</div>' +
        '</div>' +
        '<div class="hs-panel">' +
          '<div class="hs-filters" style="margin-bottom:12px">' +
            '<h3 style="margin:0;flex:1">歷史戰報清單（共 ' + filtered.length + ' 局）</h3>' +
            '<div class="hs-seg">' +
              filterBtn('all', '全部') + filterBtn('win', '勝局') + filterBtn('lose', '敗局') +
              filterBtn('jun', '軍情') + filterBtn('qian', '潛伏') + filterBtn('te', '特工') +
            '</div>' +
          '</div>' +
          listHTML +
        '</div>' +
      '</div>' +
    '</div>';
  }

  // ---------- 渲染：單局 Tab 1 互動棋盤推演 ----------
  function renderBoardTab(m) {
    var steps = m.steps || [];
    if (!steps.length) return '<div class="hs-empty">此對局沒有步驟快照資料。</div>';
    var idx = Math.max(0, Math.min(state.stepIdx, steps.length - 1));
    state.stepIdx = idx;
    var st = steps[idx];
    var snap = st.snap || { players: [] };
    var god = state.godView;
    var hs = m.humanSeat;
    var pMeta = {};
    (m.players || []).forEach(function (p) { pMeta[p.seat] = p; });

    var turnFirst = [];
    var seenT = {};
    steps.forEach(function (s, i) {
      if (!seenT[s.turn]) { seenT[s.turn] = true; turnFirst.push({ turn: s.turn, idx: i }); }
    });
    var turnOpts = turnFirst.map(function (tf) {
      return '<option value="' + tf.idx + '"' + (tf.turn === st.turn ? ' selected' : '') + '>跳至第 ' + tf.turn + ' 回合</option>';
    }).join('');

    var seatsHTML = (snap.players || []).map(function (sp) {
      var info = pMeta[sp.s] || { name: '#' + (sp.s + 1), identity: 'jun' };
      var isMe = sp.s === hs;
      var knownId = god ? info.identity : (snap.knownIds && snap.knownIds[sp.s]);
      var showRole = god || isMe || sp.rolePublic || !sp.hidden;
      var roleLabel = info.roleName ? (showRole ? info.roleName : '角色暗置（面朝下）') : '';
      var isTurn = snap.turnSeat === sp.s && sp.alive;
      var isHolder = snap.transit && snap.transit.holder === sp.s;

      var avHTML = showRole
        ? '<div class="hs-seat-av" style="background-image:url(\'' + esc(avatarBgUrl(info.role, sp.s)) + '\')"></div>'
        : '<div class="hs-seat-av masked">' + ICO.fedora + '</div>';

      var handHTML = sp.hand.length
        ? (god || isMe
            ? sp.hand.map(function (cid) { return cardPillHTML(cid, false); }).join('')
            : '<span class="hs-card-pill back">' + ICO.cardBack + ' 手牌 ' + sp.hand.length + ' 張（切換上帝視角展開）</span>')
        : '<span style="color:#89998f;font-size:14px">空手</span>';

      var intelHTML = sp.intel.length
        ? sp.intel.map(function (cid) { return cardPillHTML(cid, false); }).join('')
        : '<span style="color:#89998f;font-size:14px">尚無情報</span>';

      return '<div class="hs-seat' + (isMe ? ' me' : '') + (isTurn ? ' active-turn' : '') + (isHolder ? ' holder' : '') + (!sp.alive ? ' dead' : '') + '">' +
        '<div class="hs-seat-top">' +
          avHTML +
          '<div class="hs-seat-hd">' +
            '<div class="hs-seat-name">' +
              '<span>#' + (sp.s + 1) + ' ' + esc(info.name) + (isMe ? '（我）' : '') + '</span>' +
              '<span style="display:flex;gap:4px;flex-wrap:wrap">' +
                (knownId ? '<span class="hs-badge ' + esc(knownId) + '">' + campEmblemHTML(knownId) + esc(CAMP_ZH[knownId]) + '</span>' : '<span class="hs-badge unk">' + ICO.fedora + '未知</span>') +
              '</span>' +
            '</div>' +
            '<div class="hs-seat-sub">' +
              (roleLabel ? '<span>角色：<b>' + esc(roleLabel) + '</b></span>' : '') +
              (god && info.coveredRoleName ? '<span>絕密：' + esc(info.coveredRoleName) + '</span>' : '') +
              (isTurn ? '<span class="hs-badge warn">回合中</span>' : '') +
              (sp.locked ? '<span class="hs-badge err">' + ICO.lock + '鎖定</span>' : '') +
              (!sp.alive ? '<span class="hs-badge lose">已陣亡</span>' : '') +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="hs-seat-sub"><span style="flex:0 0 auto">手牌(' + sp.hand.length + ')：</span><div class="hs-cards-row">' + handHTML + '</div></div>' +
        '<div class="hs-seat-sub"><span style="flex:0 0 auto">情報(' + sp.intel.length + ')：</span><div class="hs-cards-row">' + intelHTML + '</div></div>' +
      '</div>';
    }).join('');

    var transitHTML = '';
    if (snap.transit) {
      var t = snap.transit;
      var sNm = (pMeta[t.sender] && pMeta[t.sender].name) || ('#' + (t.sender + 1));
      var hNm = t.holder != null && pMeta[t.holder] ? pMeta[t.holder].name : '?';
      var tVis = god || t.faceUp || t.seenHuman || t.sender === hs;
      transitHTML = '<div class="hs-transit-line">' +
        '<span>' + ICO.envelope + ' 傳遞中（' + esc(MODE_ZH[t.mode] || t.mode) + '）：<b>' + esc(sNm) + '</b> 傳出 → 目前在 <b>' + esc(hNm) + '</b> 面前</span>' +
        cardPillHTML(t.cardId, !tVis) +
        (!tVis && t.knownHuman ? '<span class="hs-badge warn">暗號已知色：' + esc(COL_ZH[t.knownHuman] || t.knownHuman) + '</span>' : '') +
      '</div>';
    }

    var decHTML = '';
    if (st.decisionIdx != null && m.decisions && m.decisions[st.decisionIdx]) {
      var dec = m.decisions[st.decisionIdx];
      if (!dec.trivial) {
        decHTML = '<div class="hs-dec-banner">' +
          '<div><b>你的選擇：</b>' + esc(dec.humanText) + '</div>' +
          '<div><b>專家 AI 建議：</b>' + esc(dec.expertText || '—') + (dec.hint && !dec.agreed ? '<div style="color:#f5d282;font-size:14px;margin-top:3px">' + ICO.warn + ' ' + esc(dec.hint) + '</div>' : '') + '</div>' +
        '</div>';
      }
    }

    return '<div class="hs-board-wrap">' +
      '<div class="hs-board-bar">' +
        '<div class="hs-seg">' +
          '<button type="button" class="hs-btn sm' + (god ? ' active' : '') + '" data-act="view-mode" data-val="god">' + ICO.eye + '上帝視角（全開手牌／身分／密電）</button>' +
          '<button type="button" class="hs-btn sm' + (!god ? ' active' : '') + '" data-act="view-mode" data-val="player">' + ICO.fedora + '當時我方視角（重現資訊差）</button>' +
        '</div>' +
        '<div style="font-size:15.5px;color:#d6caa9;font-family:Georgia,Noto Serif TC,serif">牌庫 <b>' + (snap.deckN || 0) + '</b> · 棄牌 <b>' + (snap.discN || 0) + '</b> · 移出 <b>' + (snap.remN || 0) + '</b></div>' +
      '</div>' +
      '<div class="hs-table-stage">' +
        '<div class="hs-center-box">' +
          '<div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;font-size:14.5px;color:#bda97b">' +
            '<span>步驟 #' + (idx + 1) + ' / ' + steps.length + ' · 第 ' + st.turn + ' 回合' + (st.phaseZh ? '（' + esc(st.phaseZh) + '）' : '') + '</span>' +
            '<span>鍵盤 ← / → 逐動推演</span>' +
          '</div>' +
          '<div class="hs-event-msg">' + esc(god ? st.god : st.pub) + '</div>' +
          transitHTML +
          decHTML +
        '</div>' +
        '<div class="hs-seats-grid" data-n="' + snap.players.length + '">' + seatsHTML + '</div>' +
      '</div>' +
      '<div class="hs-timeline">' +
        '<input type="range" class="hs-tl-range" id="hs-step-slider" min="0" max="' + (steps.length - 1) + '" value="' + idx + '">' +
        '<div class="hs-tl-ctrls">' +
          '<button type="button" class="hs-btn sm" data-act="step-go" data-val="0"' + (idx === 0 ? ' disabled' : '') + '>' + ICO.first + '開局</button>' +
          '<button type="button" class="hs-btn sm" data-act="step-go" data-val="' + Math.max(0, idx - 1) + '"' + (idx === 0 ? ' disabled' : '') + '>' + ICO.prev + '上一動</button>' +
          '<button type="button" class="hs-btn gold sm" data-act="step-go" data-val="' + Math.min(steps.length - 1, idx + 1) + '"' + (idx >= steps.length - 1 ? ' disabled' : '') + '>下一動' + ICO.next + '</button>' +
          '<button type="button" class="hs-btn sm" data-act="step-go" data-val="' + (steps.length - 1) + '"' + (idx >= steps.length - 1 ? ' disabled' : '') + '>終局' + ICO.last + '</button>' +
          '<select class="hs-select" id="hs-turn-jump">' + turnOpts + '</select>' +
          '<button type="button" class="hs-btn sm" data-act="next-dec">' + ICO.bolt + '下一個我方決策</button>' +
          '<button type="button" class="hs-btn sm" data-act="next-key">' + ICO.warn + '下一個關鍵分歧</button>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  // ---------- 渲染：單局 Tab 2 關鍵決策覆盤 ----------
  function renderDecisionsTab(m) {
    var all = (m.decisions || []).filter(function (d) { return d && !d.trivial; });
    var evalAll = all.filter(function (d) { return d.expertText != null; });
    var shown = all.filter(function (d) {
      if (state.decFilter === 'key') return d.severity === 'key' || d.severity === 'blunder';
      if (state.decFilter === 'diff') return d.expertText != null && !d.agreed;
      return true;
    });
    var agreed = evalAll.filter(function (d) { return d.agreed; }).length;
    var diffCnt = evalAll.length - agreed;
    var agreePct = evalAll.length ? Math.round((agreed / evalAll.length) * 100) : 100;
    var keyCnt = all.filter(function (d) { return d.severity === 'key' || d.severity === 'blunder'; }).length;

    var fBtn = function (k, label) {
      return '<button type="button" class="hs-btn sm' + (state.decFilter === k ? ' active' : '') + '" data-act="dec-filter" data-val="' + k + '">' + label + '</button>';
    };

    var cardsHTML = shown.length ? shown.map(function (d) {
      var badge = d.severity === 'blunder' ? '<span class="hs-badge err">' + ICO.warn + '高危失誤</span>'
        : d.severity === 'key' ? '<span class="hs-badge warn">' + ICO.warn + '關鍵分歧</span>'
        : d.agreed ? '<span class="hs-badge win">' + ICO.check + '與專家一致</span>'
        : '<span class="hs-badge unk">' + ICO.scales + '風格差異</span>';
      return '<div class="hs-dec-card sev-' + esc(d.severity) + '">' +
        '<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">' +
          '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">' +
            badge +
            '<b style="font-family:Noto Serif TC,serif">第 ' + d.turn + ' 回合 · ' + esc(d.phaseZh || d.reqType) + '</b>' +
            (d.godTag ? '<span class="hs-badge ' + (d.godTag.indexOf('成功') === 0 ? 'win' : 'err') + '">' + esc(d.godTag) + '</span>' : '') +
          '</div>' +
          '<button type="button" class="hs-btn sm" data-act="jump-step" data-val="' + d.stepIdx + '">' + ICO.board + '跳到此步推演</button>' +
        '</div>' +
        '<div class="hs-seat-sub"><span>當下手牌：</span><div class="hs-cards-row">' +
          (d.hand && d.hand.length ? d.hand.map(function (cid) { return cardPillHTML(cid, false); }).join('') : '<span>空手</span>') +
        '</div></div>' +
        (d.triggerText ? '<div style="font-size:15px;color:#bfe4ff">' + ICO.pin + ' 觸發情境：' + esc(d.triggerText) + '</div>' : '') +
        (d.optionsText ? '<div style="font-size:15px;color:#dbd4bf">' + ICO.search + ' ' + esc(d.optionsText) + '</div>' : '') +
        '<div class="hs-dec-cols">' +
          '<div class="hs-dec-box"><div style="color:#b6a98a;font-size:13.5px">你的選擇</div><div style="font-weight:800;margin-top:2px">' + esc(d.humanText) + '</div></div>' +
          '<div class="hs-dec-box"><div style="color:#b6a98a;font-size:13.5px">專家 AI 建議（相同合法可見資訊）</div><div style="font-weight:800;color:#8de8b8;margin-top:2px">' + esc(d.expertText || '—') + '</div></div>' +
        '</div>' +
        (d.hint && !d.agreed ? '<div style="font-size:14.5px;color:#f4d284">' + ICO.warn + ' ' + esc(d.hint) + '</div>' : '') +
        (d.godOutcome ? '<div style="font-size:14.5px;color:#bad8f2">' + ICO.eye + ' 上帝視角結果：' + esc(d.godOutcome) + '</div>' : '') +
      '</div>';
    }).join('') : '<div class="hs-empty">此篩選條件目前無項目（切換「全部決策」可檢視完整列表）。</div>';

    return '<div class="hs-panel">' +
      '<div class="hs-filters" style="margin-bottom:14px">' +
        '<h3 style="margin:0;flex:1">關鍵決策覆盤（共 ' + all.length + ' 手 · 一致率 ' + agreePct + '% · 關鍵分歧 ' + keyCnt + ' 手）</h3>' +
        '<div class="hs-seg">' +
          fBtn('key', '關鍵分歧 (' + keyCnt + ')') +
          fBtn('diff', '與專家不同 (' + diffCnt + ')') +
          fBtn('all', '全部 (' + all.length + ')') +
        '</div>' +
      '</div>' +
      '<div style="display:flex;flex-direction:column;gap:10px">' + cardsHTML + '</div>' +
    '</div>';
  }

  // ---------- 渲染：單局 Tab 3 身分暴露追蹤（復古軍情電報座標圖 SVG） ----------
  function renderExposureTab(m) {
    var exp = m.exposure || [];
    if (!exp.length) return '<div class="hs-empty">本局尚未記錄對手懷疑軌跡。</div>';

    var W = 900, H = 264, padL = 56, padR = 28, padT = 26, padB = 38;
    var plotW = W - padL - padR, plotH = H - padT - padB;
    var n = exp.length;
    var xAt = function (i) { return padL + (n <= 1 ? plotW / 2 : (i / (n - 1)) * plotW); };
    var yAt = function (pct) { return padT + plotH - (Math.max(0, Math.min(100, pct)) / 100) * plotH; };

    var foePts = exp.map(function (pt, i) { return xAt(i).toFixed(1) + ',' + yAt(pt.foeDetectPct).toFixed(1); }).join(' ');
    var foeArea = xAt(0).toFixed(1) + ',' + yAt(0).toFixed(1) + ' ' + foePts + ' ' + xAt(n - 1).toFixed(1) + ',' + yAt(0).toFixed(1);
    var hasAlly = exp.some(function (pt) { return pt.allyTrustPct != null; });
    var allyPts = hasAlly ? exp.map(function (pt, i) { return xAt(i).toFixed(1) + ',' + yAt(pt.allyTrustPct != null ? pt.allyTrustPct : 50).toFixed(1); }).join(' ') : '';

    var grid = [0, 25, 50, 75, 100].map(function (v) {
      var y = yAt(v).toFixed(1);
      return '<line x1="' + padL + '" y1="' + y + '" x2="' + (W - padR) + '" y2="' + y + '" stroke="' + (v === 0 ? '#8c764c' : '#35483f') + '" stroke-dasharray="' + (v === 0 ? '' : '3 4') + '"/>' +
        '<text x="' + (padL - 10) + '" y="' + (+y + 4) + '" text-anchor="end" fill="#c2b391" font-family="Georgia,serif" font-size="12.5">' + v + '%</text>';
    }).join('');

    var vGrid = exp.map(function (pt, i) {
      var x = xAt(i).toFixed(1);
      var lbl = (n > 14 && i % 2 === 1 && i !== n - 1) ? '' :
        '<text x="' + x + '" y="' + (H - 12) + '" text-anchor="middle" fill="#c2b391" font-family="Georgia,serif" font-size="12.5">T' + pt.turn + '</text>';
      return '<line x1="' + x + '" y1="' + padT + '" x2="' + x + '" y2="' + (padT + plotH) + '" stroke="#243730" stroke-width="1"/>' + lbl;
    }).join('');

    // 菱形標記節點（對齊遊戲銅件菱形語彙）
    var dots = exp.map(function (pt, i) {
      var cx = xAt(i), cy = yAt(pt.foeDetectPct), r = pt.spike ? 6.5 : 4.2;
      var dPath = 'M ' + cx.toFixed(1) + ' ' + (cy - r).toFixed(1) + ' L ' + (cx + r).toFixed(1) + ' ' + cy.toFixed(1) + ' L ' + cx.toFixed(1) + ' ' + (cy + r).toFixed(1) + ' L ' + (cx - r).toFixed(1) + ' ' + cy.toFixed(1) + ' Z';
      var flag = pt.spike
        ? '<rect x="' + (cx - 24).toFixed(1) + '" y="' + (cy - 28).toFixed(1) + '" width="48" height="17" rx="2" fill="#4f1c1b" stroke="#d9675d" stroke-width="1"/>' +
          '<text x="' + cx.toFixed(1) + '" y="' + (cy - 16).toFixed(1) + '" text-anchor="middle" fill="#ffd2cc" font-family="Georgia,serif" font-size="11.5" font-weight="700">+' + pt.deltaFoe + '%</text>'
        : '';
      return '<path d="' + dPath + '" fill="' + (pt.spike ? '#e85a4f' : '#e0b768') + '" stroke="#0c1714" stroke-width="1.5"/>' + flag;
    }).join('');

    var spikes = exp.filter(function (pt) { return pt.spike; });
    var spikeHTML = spikes.length
      ? '<div style="display:flex;flex-direction:column;gap:8px;margin-top:12px">' + spikes.map(function (pt) {
          return '<div class="hs-dec-card sev-key" style="padding:10px 14px">' +
            '<div><span class="hs-badge err">' + ICO.warn + '暴露轉折 T' + pt.turn + '</span> 敵方平均識破度暴增 <b>+' + pt.deltaFoe + '%</b>（升至 ' + pt.foeDetectPct + '%）</div>' +
            '<div style="font-size:15px;color:#eadcb9">該回合你的公開動作：' + esc((pt.triggers && pt.triggers.length) ? pt.triggers.join('；') : '（非主動回合或資訊外洩）') + '</div>' +
          '</div>';
        }).join('') + '</div>'
      : '<div style="margin-top:10px;color:#8be0b2;font-size:15.5px">' + ICO.check + ' 本局沒有出現單回合暴增 ≥10% 的嚴重暴露失誤，偽裝節奏平穩。</div>';

    var rowsHTML = exp.map(function (pt) {
      var perStr = Object.keys(pt.perSeat || {}).map(function (s) {
        var o = pt.perSeat[s];
        return o.isTrueAlly
          ? (o.name + '(隊友):信你' + o.pAlly + '%')
          : (o.name + '(敵):識破' + (o.foeDetect != null ? o.foeDetect : 0) + '%' + (o.sure === false ? '·定案' : ''));
      }).join(' ｜ ');
      return '<tr>' +
        '<td><b>T' + pt.turn + '</b></td>' +
        '<td style="color:' + (pt.foeDetectPct >= 75 ? '#ff9d96' : '#f2d593') + ';font-weight:800">' + pt.foeDetectPct + '% (' + (pt.deltaFoe >= 0 ? '+' : '') + pt.deltaFoe + '%)</td>' +
        '<td style="color:#8be0b2">' + (pt.allyTrustPct != null ? pt.allyTrustPct + '%' : '—') + '</td>' +
        '<td style="font-size:14px;color:#cad4cc">' + esc(perStr || '—') + '</td>' +
      '</tr>';
    }).join('');

    return '<div class="hs-panel">' +
      '<div class="hs-filters" style="margin-bottom:10px">' +
        '<h3 style="margin:0;flex:1">身分暴露波形紀錄（對手 AI 貝氏推論）</h3>' +
        '<span style="font-size:14px;color:#cbbd9e"><span style="color:#e56a5d">◆ 敵方識破度</span>　' + (hasAlly ? '<span style="color:#77dfa6">--- 隊友信任度</span>' : '') + '</span>' +
      '</div>' +
      '<div class="hs-chart-box">' +
        '<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;max-width:' + W + 'px;height:auto;display:block">' +
          '<defs><linearGradient id="hsFoeGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#d95348" stop-opacity=".28"/><stop offset="100%" stop-color="#d95348" stop-opacity="0"/></linearGradient></defs>' +
          '<rect x="' + padL + '" y="' + padT + '" width="' + plotW + '" height="' + plotH + '" fill="#0a1411" stroke="#6d5d3f" stroke-width="1"/>' +
          vGrid + grid +
          '<polygon points="' + foeArea + '" fill="url(#hsFoeGrad)"/>' +
          (hasAlly ? '<polyline fill="none" stroke="#77dfa6" stroke-width="2.5" stroke-dasharray="7 4" points="' + allyPts + '"/>' : '') +
          '<polyline fill="none" stroke="#e56a5d" stroke-width="3" points="' + foePts + '"/>' +
          dots +
        '</svg>' +
      '</div>' +
      spikeHTML +
      '<div style="overflow-x:auto;margin-top:14px"><table class="hs-table"><thead><tr><th>回合</th><th>敵方識破度</th><th>隊友信任度</th><th>各存活對手視角明細</th></tr></thead><tbody>' + rowsHTML + '</tbody></table></div>' +
    '</div>';
  }

  // ---------- 渲染：單局 Tab 4 AI 復盤 Prompt 匯出與舊紙個人筆記 ----------
  function renderExportTab(m) {
    var md = S.PromptExport ? S.PromptExport.buildMarkdown(m) : '';
    var linesCount = md ? md.split('\n').length : 0;
    return '' +
      '<div class="hs-panel">' +
        '<h3>AI 深度復盤密電匯出（內建完整規則書＋本局角色＋全軌跡）</h3>' +
        '<p style="margin:0 0 12px;color:#c7d0c4;font-size:15.5px">已完整打包《風聲再臨》規則書、15 種功能牌、本局角色技能與機密任務、座位流向與每手可選項，複製貼給任何 AI 即可精準依規檢討。</p>' +
        '<div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:12px">' +
          '<button type="button" class="hs-btn primary" data-act="copy-prompt">' + ICO.copy + '一鍵複製完整 AI 復盤 Prompt（' + md.length.toLocaleString() + ' 字 / ' + linesCount + ' 行）</button>' +
          '<button type="button" class="hs-btn" data-act="dl-md">' + ICO.dl + '下載 Markdown (.md)</button>' +
          '<button type="button" class="hs-btn" data-act="dl-json">' + ICO.dl + '下載單局備份 (.json)</button>' +
          '<button type="button" class="hs-btn sm" data-act="toggle-preview">' + ICO.search + (state.promptExpanded ? '收合預覽' : '預覽完整內容') + '</button>' +
        '</div>' +
        (state.promptExpanded ? '<pre class="hs-pre">' + esc(md) + '</pre>' : '') +
      '</div>' +
      '<div class="hs-panel paper">' +
        '<h3>個人復盤手記（本機檔案保存）</h3>' +
        '<textarea class="hs-textarea" id="hs-note-input" placeholder="記下這局的心得，例如：第 4 回合不該急著交調虎離山、T11 看穿手牌應優先拆左向紅文本…">' + esc(m.note || '') + '</textarea>' +
        '<div style="display:flex;justify-content:flex-end;margin-top:10px"><button type="button" class="hs-btn primary sm" data-act="save-note">' + ICO.quill + '儲存手記</button></div>' +
      '</div>';
  }

  function renderMatchDetail(m) {
    var me = (m.players || []).find(function (p) { return p.seat === m.humanSeat; }) || {};

    var tBtn = function (k, ico, label) {
      return '<button type="button" class="hs-btn sm' + (state.tab === k ? ' active' : '') + '" data-act="tab" data-val="' + k + '">' + ico + label + '</button>';
    };

    var content = state.tab === 'board' ? renderBoardTab(m)
      : state.tab === 'decisions' ? renderDecisionsTab(m)
      : state.tab === 'exposure' ? renderExposureTab(m)
      : renderExportTab(m);

    return '<div class="hs-shell">' + cornersHTML() +
      '<div class="hs-top">' +
        '<div class="hs-top-l">' +
          '<button type="button" class="hs-btn sm" data-act="back">' + ICO.back + '返回檔案清單</button>' +
          sealStampSVG(m.outcome) +
          '<div class="hs-title-grp">' +
            '<h2 class="hs-title">' + esc(fmtDate(m.ts)) + ' · ' + esc(me.roleName || (me.identity ? CAMP_ZH[me.identity] : '')) + '（' + (m.turns || 0) + ' 回合）</h2>' +
            '<span class="hs-subtitle">' + esc(m.result && m.result.text || 'MATCH DOSSIER') + '</span>' +
          '</div>' +
        '</div>' +
        '<div class="hs-top-r">' +
          '<button type="button" class="hs-btn primary sm" data-act="copy-prompt">' + ICO.copy + '複製 AI 復盤 Prompt</button>' +
          '<button type="button" class="hs-btn" data-act="close">' + ICO.close + '關閉</button>' +
        '</div>' +
      '</div>' +
      '<div class="hs-body">' +
        '<div class="hs-subtabs">' +
          '<div class="hs-tabs">' +
            tBtn('board', ICO.board, '互動棋盤推演') +
            tBtn('decisions', ICO.scales, '關鍵決策覆盤') +
            tBtn('exposure', ICO.radar, '身分暴露追蹤') +
            tBtn('export', ICO.telegraph, 'AI 復盤匯出＆手記') +
          '</div>' +
          '<div style="font-size:15px;color:#c7ba99">' + (me.identity ? (campEmblemHTML(me.identity) + ' ' + esc(CAMP_ZH[me.identity])) : '') + ' · 對手 AI：' + esc(m.aiLabel || m.aiLevel || '標準') + '</div>' +
        '</div>' +
        content +
      '</div>' +
    '</div>';
  }

  function render() {
    var root = ensureOverlay();
    if (!state.open) { root.classList.add('hidden'); return; }
    root.classList.remove('hidden');
    root.innerHTML = state.selected ? renderMatchDetail(state.selected) : renderOverview();
  }

  function jumpToNextDecision(onlyKey) {
    var m = state.selected;
    if (!m || !m.decisions) return;
    var cur = state.stepIdx;
    var cand = m.decisions.filter(function (d) {
      if (!d || d.trivial) return false;
      if (onlyKey && d.severity !== 'key' && d.severity !== 'blunder') return false;
      return d.stepIdx > cur;
    });
    if (!cand.length) {
      cand = m.decisions.filter(function (d) {
        if (!d || d.trivial) return false;
        if (onlyKey && d.severity !== 'key' && d.severity !== 'blunder') return false;
        return true;
      });
    }
    if (cand.length) {
      state.stepIdx = cand[0].stepIdx;
      render();
    } else {
      flashToast(onlyKey ? '本局沒有標記為關鍵分歧的手數' : '本局沒有更多決策點');
    }
  }

  function fmtBytes(n) {
    if (!n || n < 1024) return (n || 0) + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    return (n / (1024 * 1024)).toFixed(2) + ' MB';
  }

  function loadFullMatch(id) {
    var rec = state.matches.find(function (x) { return x.id === id; }) || null;
    if (rec && Array.isArray(rec.steps)) return Promise.resolve(rec);
    if (S.Recorder && S.Recorder.lastRecord && S.Recorder.lastRecord.id === id && Array.isArray(S.Recorder.lastRecord.steps)) {
      var lr = S.Recorder.lastRecord;
      if (rec && typeof rec.note === 'string') lr.note = rec.note;
      return Promise.resolve(lr);
    }
    if (S.HistoryStore && typeof S.HistoryStore.getMatch === 'function') {
      return S.HistoryStore.getMatch(id).then(function (full) { return full || rec || null; });
    }
    return Promise.resolve(rec);
  }

  function onOverlayClick(ev) {
    var btn = ev.target.closest('[data-act]');
    if (!btn) return;
    var act = btn.dataset.act;
    var val = btn.dataset.val;
    var id = btn.dataset.id;

    if (act === 'close') { HV.close(); return; }
    if (act === 'back') { state.selected = null; render(); return; }
    if (act === 'filter') { state.filter = val; render(); return; }
    if (act === 'tab') { state.tab = val; render(); return; }
    if (act === 'view-mode') { state.godView = (val === 'god'); render(); return; }
    if (act === 'step-go') { state.stepIdx = Math.max(0, +val || 0); render(); return; }
    if (act === 'dec-filter') { state.decFilter = val; render(); return; }
    if (act === 'jump-step') { state.tab = 'board'; state.stepIdx = Math.max(0, +val || 0); render(); return; }
    if (act === 'next-dec') { jumpToNextDecision(false); return; }
    if (act === 'next-key') { jumpToNextDecision(true); return; }
    if (act === 'toggle-preview') { state.promptExpanded = !state.promptExpanded; render(); return; }

    if (act === 'open-match') {
      loadFullMatch(id).then(function (full) {
        if (!full || !state.open) return;
        state.selected = full;
        state.tab = 'board';
        state.stepIdx = 0;
        state.godView = true;
        state.promptExpanded = false;
        render();
      });
      return;
    }

    if (act === 'del-match') {
      if (!confirm('確定要刪除這筆戰報檔案嗎？（刪除後無法復原）')) return;
      S.HistoryStore.deleteMatch(id).then(function () {
        state.matches = state.matches.filter(function (x) { return x.id !== id; });
        flashToast('已刪除該筆戰報檔案');
        render();
      });
      return;
    }

    if (act === 'quick-copy-prompt') {
      if (S.PromptExport) {
        loadFullMatch(id).then(function (rec) {
          if (!rec) return;
          var md = S.PromptExport.buildMarkdown(rec);
          copyText(md).then(function () { flashToast('已複製完整 AI 復盤 Prompt（' + md.length.toLocaleString() + ' 字）'); });
        });
      }
      return;
    }

    if (act === 'copy-prompt' && state.selected && S.PromptExport) {
      var md2 = S.PromptExport.buildMarkdown(state.selected);
      copyText(md2).then(function () { flashToast('已複製完整 AI 復盤 Prompt（' + md2.length.toLocaleString() + ' 字）'); });
      return;
    }

    if (act === 'dl-md' && state.selected && S.PromptExport) {
      var md3 = S.PromptExport.buildMarkdown(state.selected);
      downloadFile('fengsheng_review_' + state.selected.id + '.md', md3, 'text/markdown;charset=utf-8');
      flashToast('已下載 Markdown 復盤牌譜');
      return;
    }

    if (act === 'dl-json' && state.selected && S.PromptExport) {
      downloadFile('fengsheng_match_' + state.selected.id + '.json', S.PromptExport.buildSingleJson(state.selected), 'application/json;charset=utf-8');
      flashToast('已下載單局 JSON 備份');
      return;
    }

    if (act === 'save-note' && state.selected) {
      var ta = document.getElementById('hs-note-input');
      var txt = ta ? ta.value : '';
      S.HistoryStore.updateNote(state.selected.id, txt).then(function (updated) {
        if (updated) {
          state.selected.note = txt;
          var m0 = state.matches.find(function (x) { return x.id === state.selected.id; });
          if (m0) m0.note = txt;
        }
        flashToast('已儲存復盤手記');
      });
      return;
    }

    if (act === 'export-all' && S.HistoryStore) {
      var dateStr = new Date().toISOString().slice(0, 10);
      if (typeof S.HistoryStore.exportAllGzip === 'function') {
        S.HistoryStore.exportAllGzip().then(function (res) {
          var ext = res.compressed ? '.json.gz' : '.json';
          var mime = res.compressed ? 'application/gzip' : 'application/json;charset=utf-8';
          downloadFile('fengsheng_history_backup_' + dateStr + ext, res.bytes, mime);
          flashToast('已匯出全部 ' + res.count + ' 筆戰報（' + fmtBytes(res.gzBytes) + (res.compressed ? '・Gzip 壓縮' : '') + '）');
        });
      } else {
        S.HistoryStore.exportAllJson().then(function (jsonStr) {
          downloadFile('fengsheng_history_backup_' + dateStr + '.json', jsonStr, 'application/json;charset=utf-8');
          flashToast('已匯出全部 ' + state.matches.length + ' 筆戰報檔案');
        });
      }
      return;
    }

    if (act === 'import-trigger') {
      var inp = document.getElementById('hs-import-file');
      if (inp) inp.click();
      return;
    }
  }

  function onOverlayInput(ev) {
    if (ev.target && ev.target.id === 'hs-step-slider') {
      state.stepIdx = +ev.target.value || 0;
      render();
    }
  }

  function onOverlayChange(ev) {
    if (ev.target && ev.target.id === 'hs-turn-jump') {
      state.stepIdx = +ev.target.value || 0;
      render();
      return;
    }
    if (ev.target && ev.target.id === 'hs-import-file' && ev.target.files && ev.target.files[0]) {
      var f = ev.target.files[0];
      var inpEl = ev.target;
      var reader = new FileReader();
      reader.onload = function () {
        var payload = reader.result instanceof ArrayBuffer ? new Uint8Array(reader.result) : String(reader.result || '');
        S.HistoryStore.importJson(payload).then(function (res) {
          flashToast('匯入成功：新增 ' + res.added + ' 筆、更新 ' + res.updated + ' 筆');
          return S.HistoryStore.listMatches();
        }).then(function (list) {
          state.matches = list;
          render();
        }).catch(function (err) {
          flashToast('匯入失敗：' + (err && err.message || err));
        }).then(function () {
          inpEl.value = '';
        });
      };
      reader.readAsArrayBuffer(f);
    }
  }

  var HV = S.HistoryView = {
    open: function (matchId) {
      ensureOverlay();
      state.open = true;
      var loader = S.HistoryStore ? S.HistoryStore.listMatches() : Promise.resolve([]);
      return loader.then(function (list) {
        state.matches = list || [];
        if (matchId) {
          var inList = state.matches.find(function (x) { return x.id === matchId; });
          if (!inList && S.Recorder && S.Recorder.lastRecord && S.Recorder.lastRecord.id === matchId) {
            state.matches.unshift(S.Recorder.lastRecord);
          }
          return loadFullMatch(matchId).then(function (full) {
            state.selected = full || null;
            state.tab = 'board';
            state.stepIdx = 0;
            state.godView = true;
            state.promptExpanded = false;
            render();
          });
        }
        state.selected = null;
        render();
      });
    },
    close: function () {
      state.open = false;
      state.selected = null;
      if (overlay) overlay.classList.add('hidden');
    }
  };
})(FS);
