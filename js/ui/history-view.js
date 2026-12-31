// 風聲再臨 單機同人版：歷史牌局回顧、互動棋盤時間軸、決策覆盤、身分暴露曲線與 AI 復盤 Prompt 匯出介面（按需載入）
var FS = globalThis.FS || (globalThis.FS = {});
(function (S) {
  'use strict';

  var CAMP_ZH = S.CAMP || { jun: '軍情', qian: '潛伏', te: '特工' };
  var MODE_ZH = S.MODE_TEXT || { mi: '密電', wen: '文本', zhi: '直達', any: '任選' };
  var COL_ZH = S.COLOR_SHORT || { red: '紅', blue: '藍', black: '假', dual: '雙色' };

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
    if (hidden) return '<span class="hs-card-pill back">🂠 牌背</span>';
    var c = cardById(id);
    if (!c) return '<span class="hs-card-pill">#' + id + '</span>';
    var nm = (S.NAMES && S.NAMES[c.name]) || c.name;
    var md = MODE_ZH[c.send] || '';
    var tags = (c.turn ? '⇄' : '') + (c.lock ? '🔒' : '');
    return '<span class="hs-card-pill ' + esc(c.color) + '" title="' + esc(nm + '｜' + (COL_ZH[c.color] || '') + '·' + md) + '">' +
      esc((COL_ZH[c.color] || '') + '·' + nm) + (tags ? '<small>' + tags + '</small>' : '') + '</span>';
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
        '<span class="tag"><span class="hs-badge ' + k + '">' + label + '</span></span>' +
        '<div class="track"><div class="fill ' + k + '" style="width:' + b.winRate + '%"></div></div>' +
        '<span class="stat">' + b.winRate + '%（' + b.wins + '/' + b.games + extra + '）</span>' +
      '</div>';
    };

    var roleChips = st.byRole.length
      ? '<div class="hs-role-chips">' + st.byRole.slice(0, 12).map(function (r) {
          return '<span class="hs-role-chip"><b>' + esc(r.name) + '</b><span>' + r.winRate + '%（' + r.wins + '/' + r.games + '）</span><small style="color:#96aba2">存活 ' + r.survivalRate + '%</small></span>';
        }).join('') + '</div>'
      : '<div style="color:#8da39a;font-size:16px">完成含角色牌對局後將自動累計各角色勝率與存活率</div>';

    var filterBtn = function (k, label) {
      return '<button type="button" class="hs-btn sm' + (state.filter === k ? ' active' : '') + '" data-act="filter" data-val="' + k + '">' + label + '</button>';
    };

    var listHTML = filtered.length ? '<div class="hs-list">' + filtered.map(function (m) {
      var me = (m.players || []).find(function (p) { return p.seat === m.humanSeat; }) || {};
      var outCls = m.outcome === 'win' ? 'win' : (m.outcome === 'tie' ? 'tie' : 'lose');
      var outZh = m.outcome === 'win' ? '🏆 勝利' : (m.outcome === 'tie' ? '平手' : '落敗');
      var decs = (m.decisions || []).filter(function (d) { return d && !d.trivial && d.expertText != null; });
      var agreed = decs.filter(function (d) { return d.agreed; }).length;
      var keyCnt = decs.filter(function (d) { return d.severity === 'key' || d.severity === 'blunder'; }).length;
      var agreeStr = decs.length ? ('專家一致 ' + Math.round((agreed / decs.length) * 100) + '%') : '—';
      return '<div class="hs-match">' +
        '<div class="hs-match-main">' +
          '<div class="hs-match-head">' +
            '<span class="hs-badge ' + outCls + '">' + outZh + '</span>' +
            (me.identity ? '<span class="hs-badge ' + esc(me.identity) + '">' + esc(CAMP_ZH[me.identity]) + '</span>' : '') +
            '<span>' + esc(me.roleName ? (me.roleName + ' · ') : '') + (m.opts && m.opts.players || (m.players || []).length) + '人局</span>' +
            (keyCnt > 0 ? '<span class="hs-badge warn">關鍵分歧 ' + keyCnt + '</span>' : '') +
          '</div>' +
          '<div class="hs-match-meta">' +
            '<span>' + esc(fmtDate(m.ts)) + '</span>' +
            '<span>' + (m.turns || 0) + ' 回合</span>' +
            '<span>AI：' + esc(m.aiLabel || m.aiLevel || '標準') + '</span>' +
            '<span>' + agreeStr + '</span>' +
            '<span>' + esc(m.result && m.result.text || '') + '</span>' +
          '</div>' +
          (m.note ? '<div class="hs-match-note">📝 ' + esc(m.note.slice(0, 90)) + (m.note.length > 90 ? '…' : '') + '</div>' : '') +
        '</div>' +
        '<div class="hs-match-acts">' +
          '<button type="button" class="hs-btn primary sm" data-act="open-match" data-id="' + esc(m.id) + '">🎯 復盤分析</button>' +
          '<button type="button" class="hs-btn sm" data-act="quick-copy-prompt" data-id="' + esc(m.id) + '">📋 複製 AI Prompt</button>' +
          '<button type="button" class="hs-btn danger sm" data-act="del-match" data-id="' + esc(m.id) + '">刪除</button>' +
        '</div>' +
      '</div>';
    }).join('') + '</div>' : '<div class="hs-empty">' +
      (state.matches.length ? '這個篩選條件目前沒有牌局紀錄。' : '還沒有歷史牌局紀錄喔！打完一局（非新手教學）就會自動存檔到本機，包含全場上帝視角軌跡、專家 AI 建議對比與身分暴露分析。') +
    '</div>';

    return '' +
      '<div class="hs-top">' +
        '<div class="hs-top-l"><h2 class="hs-title">📜 歷史牌局回顧＆變強復盤</h2></div>' +
        '<div class="hs-top-r">' +
          '<button type="button" class="hs-btn sm" data-act="export-all">⬇ 備份全部 JSON</button>' +
          '<button type="button" class="hs-btn sm" data-act="import-trigger">⬆ 匯入 JSON</button>' +
          '<input type="file" id="hs-import-file" accept=".json,application/json" style="display:none">' +
          '<button type="button" class="hs-btn" data-act="close">✕ 關閉</button>' +
        '</div>' +
      '</div>' +
      '<div class="hs-body">' +
        '<div class="hs-kpis">' +
          '<div class="hs-kpi"><div class="lab">總對局數</div><div class="val">' + st.total + '</div><div class="sub">' + st.wins + ' 勝 ' + st.losses + ' 敗' + (st.ties ? (' ' + st.ties + ' 平') : '') + '</div></div>' +
          '<div class="hs-kpi"><div class="lab">總勝率</div><div class="val good">' + st.winRate + '%</div><div class="sub">存活率 ' + st.survivalRate + '% · 平均 ' + st.avgTurns + ' 回合</div></div>' +
          '<div class="hs-kpi"><div class="lab">與專家 AI 一致率</div><div class="val">' + (st.decisionTotal ? st.expertAgreeRate + '%' : '—') + '</div><div class="sub">累計分析 ' + st.decisionTotal + ' 手決策</div></div>' +
          '<div class="hs-kpi"><div class="lab">可復盤關鍵分歧</div><div class="val" style="color:#ffd479">' + st.keyDivergences + '</div><div class="sub">每筆皆可重看牌桌與匯出檢討</div></div>' +
        '</div>' +
        '<div class="hs-split">' +
          '<div class="hs-panel"><h3>陣營勝率分布</h3>' + campBar('jun', '軍情') + campBar('qian', '潛伏') + campBar('te', '特工') + '</div>' +
          '<div class="hs-panel"><h3>常用角色戰績</h3>' + roleChips + '</div>' +
        '</div>' +
        '<div class="hs-panel">' +
          '<div class="hs-filters" style="margin-bottom:12px">' +
            '<h3 style="margin:0">對局清單（共 ' + filtered.length + ' 局）</h3>' +
            '<div class="hs-seg">' +
              filterBtn('all', '全部') + filterBtn('win', '只看勝局') + filterBtn('lose', '只看敗局') +
              filterBtn('jun', '軍情') + filterBtn('qian', '潛伏') + filterBtn('te', '特工') +
            '</div>' +
          '</div>' +
          listHTML +
        '</div>' +
      '</div>';
  }

  // ---------- 渲染：單局 Tab 1 互動棋盤與時間軸 ----------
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

    // 回合下拉清單
    var turnFirst = [];
    var seenT = {};
    steps.forEach(function (s, i) {
      if (!seenT[s.turn]) { seenT[s.turn] = true; turnFirst.push({ turn: s.turn, idx: i }); }
    });
    var turnOpts = turnFirst.map(function (tf) {
      return '<option value="' + tf.idx + '"' + (tf.turn === st.turn ? ' selected' : '') + '>跳至第 ' + tf.turn + ' 回合</option>';
    }).join('');

    // 座位卡片格線
    var seatsHTML = (snap.players || []).map(function (sp) {
      var info = pMeta[sp.s] || { name: '#' + (sp.s + 1), identity: 'jun' };
      var isMe = sp.s === hs;
      var knownId = god ? info.identity : (snap.knownIds && snap.knownIds[sp.s]);
      var showRole = god || isMe || sp.rolePublic || !sp.hidden;
      var roleLabel = info.roleName ? (showRole ? info.roleName : '角色隱藏（面朝下）') : '';
      var isTurn = snap.turnSeat === sp.s && sp.alive;
      var isHolder = snap.transit && snap.transit.holder === sp.s;

      var handHTML = sp.hand.length
        ? (god || isMe
            ? sp.hand.map(function (cid) { return cardPillHTML(cid, false); }).join('')
            : '<span class="hs-card-pill back">🂠 手牌 ' + sp.hand.length + ' 張（切換上帝視角可展開）</span>')
        : '<span style="color:#7d9189;font-size:14px">空手</span>';

      var intelHTML = sp.intel.length
        ? sp.intel.map(function (cid) { return cardPillHTML(cid, false); }).join('')
        : '<span style="color:#7d9189;font-size:14px">尚無情報</span>';

      return '<div class="hs-seat' + (isMe ? ' me' : '') + (isTurn ? ' active-turn' : '') + (isHolder ? ' holder' : '') + (!sp.alive ? ' dead' : '') + '">' +
        '<div class="hs-seat-hd">' +
          '<span>#' + (sp.s + 1) + ' ' + esc(info.name) + (isMe ? '（我）' : '') + '</span>' +
          '<span style="display:flex;gap:5px;flex-wrap:wrap">' +
            (knownId ? '<span class="hs-badge ' + esc(knownId) + '">' + esc(CAMP_ZH[knownId]) + '</span>' : '<span class="hs-badge unk">身分未知</span>') +
            (isTurn ? '<span class="hs-badge warn">回合中</span>' : '') +
            (sp.locked ? '<span class="hs-badge err">🔒鎖定</span>' : '') +
            (!sp.alive ? '<span class="hs-badge lose">死亡</span>' : '') +
          '</span>' +
        '</div>' +
        (roleLabel ? '<div class="hs-seat-sub"><span>角色：<b>' + esc(roleLabel) + '</b></span>' + (god && info.coveredRoleName ? '<span>絕密：' + esc(info.coveredRoleName) + '</span>' : '') + '</div>' : '') +
        '<div class="hs-seat-sub"><span style="flex:0 0 auto">手牌(' + sp.hand.length + ')：</span><div class="hs-cards-row">' + handHTML + '</div></div>' +
        '<div class="hs-seat-sub"><span style="flex:0 0 auto">情報(' + sp.intel.length + ')：</span><div class="hs-cards-row">' + intelHTML + '</div></div>' +
      '</div>';
    }).join('');

    // 傳遞中情報條
    var transitHTML = '';
    if (snap.transit) {
      var t = snap.transit;
      var sNm = (pMeta[t.sender] && pMeta[t.sender].name) || ('#' + (t.sender + 1));
      var hNm = t.holder != null && pMeta[t.holder] ? pMeta[t.holder].name : '?';
      var tVis = god || t.faceUp || t.seenHuman || t.sender === hs;
      transitHTML = '<div class="hs-transit-line">' +
        '<span>📨 傳遞中（' + esc(MODE_ZH[t.mode] || t.mode) + '）：<b>' + esc(sNm) + '</b> 傳出 → 目前在 <b>' + esc(hNm) + '</b> 面前</span>' +
        cardPillHTML(t.cardId, !tVis) +
        (!tVis && t.knownHuman ? '<span class="hs-badge warn">暗號已知顏色：' + esc(COL_ZH[t.knownHuman] || t.knownHuman) + '</span>' : '') +
      '</div>';
    }

    // 若此步驟關聯我方決策，直接顯示「你的選擇 vs 專家 AI 建議」
    var decHTML = '';
    if (st.decisionIdx != null && m.decisions && m.decisions[st.decisionIdx]) {
      var dec = m.decisions[st.decisionIdx];
      if (!dec.trivial) {
        decHTML = '<div class="hs-dec-banner">' +
          '<div><b>你的選擇：</b>' + esc(dec.humanText) + '</div>' +
          '<div><b>專家 AI 建議：</b>' + esc(dec.expertText || '—') + (dec.hint && !dec.agreed ? '<div style="color:#ffd479;font-size:14px;margin-top:3px">💡 ' + esc(dec.hint) + '</div>' : '') + '</div>' +
        '</div>';
      }
    }

    return '<div class="hs-board-wrap">' +
      '<div class="hs-board-bar">' +
        '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">' +
          '<button type="button" class="hs-btn sm' + (god ? ' active' : '') + '" data-act="view-mode" data-val="god">👁 上帝視角（全開手牌／身分／密電）</button>' +
          '<button type="button" class="hs-btn sm' + (!god ? ' active' : '') + '" data-act="view-mode" data-val="player">🕵 當時我方視角（重現資訊差）</button>' +
        '</div>' +
        '<div style="font-size:16px;color:#b2c4bc">牌庫 <b>' + (snap.deckN || 0) + '</b> · 棄牌 <b>' + (snap.discN || 0) + '</b> · 移出 <b>' + (snap.remN || 0) + '</b></div>' +
      '</div>' +
      '<div class="hs-center-box">' +
        '<div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;font-size:15px;color:#a2b7ae">' +
          '<span>步驟 #' + (idx + 1) + ' / ' + steps.length + ' · 第 ' + st.turn + ' 回合' + (st.phaseZh ? '（' + esc(st.phaseZh) + '）' : '') + '</span>' +
          '<span>鍵盤支援 ← / → 逐動翻頁</span>' +
        '</div>' +
        '<div class="hs-event-msg">' + esc(god ? st.god : st.pub) + '</div>' +
        transitHTML +
        decHTML +
      '</div>' +
      '<div class="hs-seats-grid">' + seatsHTML + '</div>' +
      '<div class="hs-timeline">' +
        '<input type="range" class="hs-tl-range" id="hs-step-slider" min="0" max="' + (steps.length - 1) + '" value="' + idx + '">' +
        '<div class="hs-tl-ctrls">' +
          '<button type="button" class="hs-btn sm" data-act="step-go" data-val="0"' + (idx === 0 ? ' disabled' : '') + '>⏮ 開局</button>' +
          '<button type="button" class="hs-btn sm" data-act="step-go" data-val="' + Math.max(0, idx - 1) + '"' + (idx === 0 ? ' disabled' : '') + '>◀ 上一動</button>' +
          '<button type="button" class="hs-btn primary sm" data-act="step-go" data-val="' + Math.min(steps.length - 1, idx + 1) + '"' + (idx >= steps.length - 1 ? ' disabled' : '') + '>▶ 下一動</button>' +
          '<button type="button" class="hs-btn sm" data-act="step-go" data-val="' + (steps.length - 1) + '"' + (idx >= steps.length - 1 ? ' disabled' : '') + '>⏭ 終局</button>' +
          '<select class="hs-select" id="hs-turn-jump">' + turnOpts + '</select>' +
          '<button type="button" class="hs-btn sm" data-act="next-dec">⚡ 下一個我方決策</button>' +
          '<button type="button" class="hs-btn sm" data-act="next-key">⚠️ 下一個關鍵分歧</button>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  // ---------- 渲染：單局 Tab 2 關鍵決策覆盤 ----------
  function renderDecisionsTab(m) {
    var all = (m.decisions || []).filter(function (d) { return d && !d.trivial; });
    var shown = all.filter(function (d) {
      if (state.decFilter === 'key') return d.severity === 'key' || d.severity === 'blunder';
      if (state.decFilter === 'diff') return !d.agreed;
      return true;
    });
    var agreed = all.filter(function (d) { return d.agreed; }).length;
    var keyCnt = all.filter(function (d) { return d.severity === 'key' || d.severity === 'blunder'; }).length;

    var fBtn = function (k, label) {
      return '<button type="button" class="hs-btn sm' + (state.decFilter === k ? ' active' : '') + '" data-act="dec-filter" data-val="' + k + '">' + label + '</button>';
    };

    var cardsHTML = shown.length ? shown.map(function (d) {
      var badge = d.severity === 'blunder' ? '<span class="hs-badge err">🚨 高危失誤</span>'
        : d.severity === 'key' ? '<span class="hs-badge warn">⚠️ 關鍵分歧</span>'
        : d.agreed ? '<span class="hs-badge win">✅ 與專家一致</span>'
        : '<span class="hs-badge unk">💡 風格差異</span>';
      return '<div class="hs-dec-card sev-' + esc(d.severity) + '">' +
        '<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">' +
          '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">' +
            badge +
            '<b>第 ' + d.turn + ' 回合 · ' + esc(d.phaseZh || d.reqType) + '</b>' +
            (d.godTag ? '<span class="hs-badge ' + (d.godTag.indexOf('成功') === 0 ? 'win' : 'err') + '">' + esc(d.godTag) + '</span>' : '') +
          '</div>' +
          '<button type="button" class="hs-btn sm" data-act="jump-step" data-val="' + d.stepIdx + '">🎯 跳到此步棋盤</button>' +
        '</div>' +
        '<div class="hs-seat-sub"><span>當下手牌：</span><div class="hs-cards-row">' +
          (d.hand && d.hand.length ? d.hand.map(function (cid) { return cardPillHTML(cid, false); }).join('') : '<span>空手</span>') +
        '</div></div>' +
        (d.triggerText ? '<div style="font-size:15px;color:#bfe8ff">📌 觸發情境：' + esc(d.triggerText) + '</div>' : '') +
        (d.optionsText ? '<div style="font-size:15px;color:#d6e4dd">🔎 ' + esc(d.optionsText) + '</div>' : '') +
        '<div class="hs-dec-cols">' +
          '<div class="hs-dec-box"><div style="color:#9eb3aa;font-size:14px">你的選擇</div><div style="font-weight:800;margin-top:2px">' + esc(d.humanText) + '</div></div>' +
          '<div class="hs-dec-box"><div style="color:#9eb3aa;font-size:14px">專家 AI 建議（相同合法可見資訊）</div><div style="font-weight:800;color:#82efb3;margin-top:2px">' + esc(d.expertText || '—') + '</div></div>' +
        '</div>' +
        (d.hint && !d.agreed ? '<div style="font-size:15px;color:#ffd885">💡 ' + esc(d.hint) + '</div>' : '') +
        (d.godOutcome ? '<div style="font-size:15px;color:#b8d7f5">👁 上帝視角結果：' + esc(d.godOutcome) + '</div>' : '') +
      '</div>';
    }).join('') : '<div class="hs-empty">此篩選條件沒有決策項目（點「全部決策」可檢視完整列表）。</div>';

    return '<div class="hs-panel">' +
      '<div class="hs-filters" style="margin-bottom:14px">' +
        '<h3 style="margin:0">關鍵決策覆盤（共 ' + all.length + ' 手 · 與專家一致 ' + (all.length ? Math.round((agreed / all.length) * 100) : 100) + '% · 關鍵分歧 ' + keyCnt + ' 手）</h3>' +
        '<div class="hs-seg">' +
          fBtn('key', '只看關鍵分歧 (' + keyCnt + ')') +
          fBtn('diff', '只看與專家不同 (' + (all.length - agreed) + ')') +
          fBtn('all', '全部決策 (' + all.length + ')') +
        '</div>' +
      '</div>' +
      '<div style="display:flex;flex-direction:column;gap:10px">' + cardsHTML + '</div>' +
    '</div>';
  }

  // ---------- 渲染：單局 Tab 3 身分暴露追蹤 ----------
  function renderExposureTab(m) {
    var exp = m.exposure || [];
    if (!exp.length) return '<div class="hs-empty">本局尚未記錄對手懷疑軌跡。</div>';

    var W = 860, H = 250, padL = 52, padR = 24, padT = 22, padB = 34;
    var plotW = W - padL - padR, plotH = H - padT - padB;
    var n = exp.length;
    var xAt = function (i) { return padL + (n <= 1 ? plotW / 2 : (i / (n - 1)) * plotW); };
    var yAt = function (pct) { return padT + plotH - (Math.max(0, Math.min(100, pct)) / 100) * plotH; };

    var foePts = exp.map(function (pt, i) { return xAt(i).toFixed(1) + ',' + yAt(pt.foeDetectPct).toFixed(1); }).join(' ');
    var hasAlly = exp.some(function (pt) { return pt.allyTrustPct != null; });
    var allyPts = hasAlly ? exp.map(function (pt, i) { return xAt(i).toFixed(1) + ',' + yAt(pt.allyTrustPct != null ? pt.allyTrustPct : 50).toFixed(1); }).join(' ') : '';

    var grid = [0, 25, 50, 75, 100].map(function (v) {
      var y = yAt(v).toFixed(1);
      return '<line x1="' + padL + '" y1="' + y + '" x2="' + (W - padR) + '" y2="' + y + '" stroke="#263c34" stroke-dasharray="4 4"/>' +
        '<text x="' + (padL - 8) + '" y="' + (+y + 5) + '" text-anchor="end" fill="#92a89f" font-size="13">' + v + '%</text>';
    }).join('');

    var xLabels = exp.map(function (pt, i) {
      if (n > 14 && i % 2 === 1 && i !== n - 1) return '';
      return '<text x="' + xAt(i).toFixed(1) + '" y="' + (H - 8) + '" text-anchor="middle" fill="#92a89f" font-size="13">T' + pt.turn + '</text>';
    }).join('');

    var dots = exp.map(function (pt, i) {
      var cx = xAt(i).toFixed(1), cy = yAt(pt.foeDetectPct).toFixed(1);
      return '<circle cx="' + cx + '" cy="' + cy + '" r="' + (pt.spike ? 7 : 4.5) + '" fill="' + (pt.spike ? '#ff6457' : '#f2a55e') + '" stroke="#101c19" stroke-width="2"/>' +
        (pt.spike ? '<text x="' + cx + '" y="' + (+cy - 11) + '" text-anchor="middle" fill="#ff9e94" font-size="13" font-weight="800">+' + pt.deltaFoe + '%</text>' : '');
    }).join('');

    var spikes = exp.filter(function (pt) { return pt.spike; });
    var spikeHTML = spikes.length
      ? '<div style="display:flex;flex-direction:column;gap:8px;margin-top:12px">' + spikes.map(function (pt) {
          return '<div class="hs-dec-card sev-key" style="padding:10px 14px">' +
            '<div><span class="hs-badge err">🔥 暴露轉折 T' + pt.turn + '</span> 敵方平均識破度暴增 <b>+' + pt.deltaFoe + '%</b>（升至 ' + pt.foeDetectPct + '%）</div>' +
            '<div style="font-size:15px;color:#e9dcb9">該回合你的公開動作：' + esc((pt.triggers && pt.triggers.length) ? pt.triggers.join('；') : '（非主動回合或資訊外洩）') + '</div>' +
          '</div>';
        }).join('') + '</div>'
      : '<div style="margin-top:10px;color:#82efb3;font-size:16px">✨ 本局沒有出現單回合暴增 ≥10% 的嚴重暴露失誤，偽裝節奏平穩！</div>';

    var rowsHTML = exp.map(function (pt) {
      var perStr = Object.keys(pt.perSeat || {}).map(function (s) {
        var o = pt.perSeat[s];
        var label = o.isTrueAlly
          ? (o.name + '(隊友):信你' + o.pAlly + '%')
          : (o.name + '(敵):識破' + (o.foeDetect != null ? o.foeDetect : 0) + '%' + (o.sure === false ? '✓定案' : ''));
        return label;
      }).join(' ｜ ');
      return '<tr>' +
        '<td><b>T' + pt.turn + '</b></td>' +
        '<td style="color:' + (pt.foeDetectPct >= 75 ? '#ff9994' : '#f2d593') + ';font-weight:800">' + pt.foeDetectPct + '% (' + (pt.deltaFoe >= 0 ? '+' : '') + pt.deltaFoe + '%)</td>' +
        '<td style="color:#7af0b3">' + (pt.allyTrustPct != null ? pt.allyTrustPct + '%' : '—') + '</td>' +
        '<td style="font-size:14px;color:#bfd0c8">' + esc(perStr || '—') + '</td>' +
      '</tr>';
    }).join('');

    return '<div class="hs-panel">' +
      '<h3><span>🕵 身分暴露曲線（對手 AI 即時陣營推論）</span><span style="font-size:14px;font-weight:600;color:#9eb3aa"><span style="color:#f2885e">● 敵方識破度</span>　' + (hasAlly ? '<span style="color:#57e6a2">● 隊友信任度</span>' : '') + '</span></h3>' +
      '<div class="hs-chart-box">' +
        '<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;max-width:' + W + 'px;height:auto;display:block">' +
          grid + xLabels +
          (hasAlly ? '<polyline fill="none" stroke="#57e6a2" stroke-width="3" points="' + allyPts + '"/>' : '') +
          '<polyline fill="none" stroke="#f2885e" stroke-width="3.5" points="' + foePts + '"/>' +
          dots +
        '</svg>' +
      '</div>' +
      spikeHTML +
      '<div style="overflow-x:auto;margin-top:14px"><table class="hs-table"><thead><tr><th>回合</th><th>敵方識破度</th><th>隊友信任度</th><th>各存活對手視角明細</th></tr></thead><tbody>' + rowsHTML + '</tbody></table></div>' +
    '</div>';
  }

  // ---------- 渲染：單局 Tab 4 AI 復盤 Prompt 匯出與個人筆記 ----------
  function renderExportTab(m) {
    var md = S.PromptExport ? S.PromptExport.buildMarkdown(m) : '';
    var linesCount = md ? md.split('\n').length : 0;
    return '' +
      '<div class="hs-panel">' +
        '<h3>🤖 一鍵匯出 AI 深度復盤 Prompt（內建完整《風聲再臨》規則書＋本局角色技能＋上帝視角全軌跡）</h3>' +
        '<p style="margin:0 0 12px;color:#b4c7bf;font-size:16px">複製後直接貼給任何 AI（Claude / ChatGPT / Gemini）即可獲得嚴格遵守本遊戲規則、絕不亂套三國殺／狼人殺規則的深度教練復盤！</p>' +
        '<div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:12px">' +
          '<button type="button" class="hs-btn primary" data-act="copy-prompt">📋 一鍵複製完整 AI 復盤 Prompt（' + md.length.toLocaleString() + ' 字 / ' + linesCount + ' 行）</button>' +
          '<button type="button" class="hs-btn" data-act="dl-md">⬇ 下載 Markdown (.md)</button>' +
          '<button type="button" class="hs-btn" data-act="dl-json">⬇ 下載單局備份 (.json)</button>' +
          '<button type="button" class="hs-btn sm" data-act="toggle-preview">' + (state.promptExpanded ? '▲ 收合預覽' : '▼ 預覽完整 Prompt 內容') + '</button>' +
        '</div>' +
        (state.promptExpanded ? '<pre class="hs-pre">' + esc(md) + '</pre>' : '') +
      '</div>' +
      '<div class="hs-panel">' +
        '<h3>📝 個人復盤心得筆記（自動存進本機）</h3>' +
        '<textarea class="hs-textarea" id="hs-note-input" placeholder="記下這局的心得，例如：第 4 回合不該直接用直達傳紅牌給 3 號，下次應該先試探或保留識破…">' + esc(m.note || '') + '</textarea>' +
        '<div style="display:flex;justify-content:flex-end;margin-top:8px"><button type="button" class="hs-btn primary sm" data-act="save-note">💾 儲存筆記</button></div>' +
      '</div>';
  }

  function renderMatchDetail(m) {
    var me = (m.players || []).find(function (p) { return p.seat === m.humanSeat; }) || {};
    var outCls = m.outcome === 'win' ? 'win' : (m.outcome === 'tie' ? 'tie' : 'lose');
    var outZh = m.outcome === 'win' ? '🏆 勝利' : (m.outcome === 'tie' ? '平手' : '落敗');

    var tBtn = function (k, label) {
      return '<button type="button" class="hs-btn sm' + (state.tab === k ? ' active' : '') + '" data-act="tab" data-val="' + k + '">' + label + '</button>';
    };

    var content = state.tab === 'board' ? renderBoardTab(m)
      : state.tab === 'decisions' ? renderDecisionsTab(m)
      : state.tab === 'exposure' ? renderExposureTab(m)
      : renderExportTab(m);

    return '' +
      '<div class="hs-top">' +
        '<div class="hs-top-l">' +
          '<button type="button" class="hs-btn sm" data-act="back">← 返回清單</button>' +
          '<h2 class="hs-title">' + esc(fmtDate(m.ts)) + ' · ' + esc(me.roleName || (me.identity ? CAMP_ZH[me.identity] : '')) + '（' + (m.turns || 0) + ' 回合）</h2>' +
          '<span class="hs-badge ' + outCls + '">' + outZh + '</span>' +
        '</div>' +
        '<div class="hs-top-r">' +
          '<button type="button" class="hs-btn primary sm" data-act="copy-prompt">📋 複製 AI 復盤 Prompt</button>' +
          '<button type="button" class="hs-btn" data-act="close">✕ 關閉</button>' +
        '</div>' +
      '</div>' +
      '<div class="hs-body">' +
        '<div class="hs-subtabs">' +
          '<div class="hs-tabs">' +
            tBtn('board', '🎯 互動棋盤回放') +
            tBtn('decisions', '🧠 關鍵決策覆盤') +
            tBtn('exposure', '🕵 身分暴露追蹤') +
            tBtn('export', '🤖 AI 復盤匯出＆筆記') +
          '</div>' +
          '<div style="font-size:15px;color:#9eb3aa">' + esc(m.result && m.result.text || '') + '</div>' +
        '</div>' +
        content +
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
      // 循環回到第一個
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
      var found = state.matches.find(function (x) { return x.id === id; });
      if (found) {
        state.selected = found;
        state.tab = 'board';
        state.stepIdx = 0;
        state.godView = true;
        state.promptExpanded = false;
        render();
      }
      return;
    }

    if (act === 'del-match') {
      if (!confirm('確定要刪除這筆牌局紀錄嗎？（刪除後無法復原）')) return;
      S.HistoryStore.deleteMatch(id).then(function () {
        state.matches = state.matches.filter(function (x) { return x.id !== id; });
        flashToast('已刪除該筆牌局紀錄');
        render();
      });
      return;
    }

    if (act === 'quick-copy-prompt') {
      var rec = state.matches.find(function (x) { return x.id === id; });
      if (rec && S.PromptExport) {
        var md = S.PromptExport.buildMarkdown(rec);
        copyText(md).then(function () { flashToast('已複製完整 AI 復盤 Prompt（' + md.length.toLocaleString() + ' 字）！'); });
      }
      return;
    }

    if (act === 'copy-prompt' && state.selected && S.PromptExport) {
      var md2 = S.PromptExport.buildMarkdown(state.selected);
      copyText(md2).then(function () { flashToast('已複製完整 AI 復盤 Prompt（' + md2.length.toLocaleString() + ' 字）！'); });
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
        flashToast('已儲存復盤筆記');
      });
      return;
    }

    if (act === 'export-all' && S.HistoryStore) {
      S.HistoryStore.exportAllJson().then(function (jsonStr) {
        downloadFile('fengsheng_history_backup_' + new Date().toISOString().slice(0, 10) + '.json', jsonStr, 'application/json;charset=utf-8');
        flashToast('已匯出全部 ' + state.matches.length + ' 筆歷史紀錄');
      });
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
      var reader = new FileReader();
      reader.onload = function () {
        S.HistoryStore.importJson(String(reader.result || '')).then(function (res) {
          flashToast('匯入成功：新增 ' + res.added + ' 筆、更新 ' + res.updated + ' 筆');
          return S.HistoryStore.listMatches();
        }).then(function (list) {
          state.matches = list;
          render();
        }).catch(function (err) {
          flashToast('匯入失敗：' + (err && err.message || err));
        });
      };
      reader.readAsText(f);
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
          var found = state.matches.find(function (x) { return x.id === matchId; });
          if (!found && S.Recorder && S.Recorder.lastRecord && S.Recorder.lastRecord.id === matchId) {
            found = S.Recorder.lastRecord;
            state.matches.unshift(found);
          }
          state.selected = found || null;
          state.tab = 'board';
          state.stepIdx = 0;
          state.godView = true;
          state.promptExpanded = false;
        } else {
          state.selected = null;
        }
        render();
      });
    },
    close: function () {
      state.open = false;
      if (overlay) overlay.classList.add('hidden');
    }
  };
})(FS);
