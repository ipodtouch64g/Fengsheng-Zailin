// 風聲再臨 單機同人版：零干擾對局軌跡錄影機（不消耗 g.rand()、不修改活體狀態、提供專家 AI 對照與身分暴露追蹤）
var FS = globalThis.FS || (globalThis.FS = {});
(function (S) {
  'use strict';

  var AI_LABELS = { novice: '新手', standard: '標準', expert: '專家' };
  var PHASE_ZH = { start: '回合開始', draw: '抽牌', main: '出牌', intel: '情報傳出', transit: '情報傳遞', end: '回合結束' };
  var MODE_ZH = S.MODE_TEXT || { mi: '密電', wen: '文本', zhi: '直達', any: '任選' };
  var COL_ZH = S.COLOR_SHORT || { red: '紅', blue: '藍', black: '假', dual: '雙色' };
  var CAMP_ZH = S.CAMP || { jun: '軍情', qian: '潛伏', te: '特工' };
  var WHY_ZH = {
    limit: '手牌上限', shitan: '試探', gongkai: '公開文本', kaowen: '拷問', weixian: '危險情報',
    guyong: '僱傭關係', suanji: '算計', xianji: '先機後置', chengren: '成仁取義', zhenxiang: '真相',
    ansha: '暗殺', zhiming: '致命一擊', pofu: '破釜沉舟', zhuangtian: '裝填', jizhongji: '計中計',
    xueran: '血染', diaoling: '凋零', danqiang: '單槍匹馬', toulong: '偷龍轉鳳', intel: '無手牌補抽'
  };
  function whyText(w) { return (w && WHY_ZH[w]) || w || ''; }

  function cardById(id) {
    if (id == null) return null;
    if (S.CardById && S.CardById[id]) return S.CardById[id];
    var list = S.Cards || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function fmtCard(cOrId) {
    var c = typeof cOrId === 'number' ? cardById(cOrId) : cOrId;
    if (!c) return '未知牌';
    var nm = (S.NAMES && S.NAMES[c.name]) || c.name;
    var col = COL_ZH[c.color] || c.color;
    var md = MODE_ZH[c.send] || c.send || '';
    var tags = (c.turn ? '⇄' : '') + (c.lock ? '🔒' : '');
    return '[' + col + '·' + md + tags + '] ' + nm;
  }

  function fmtCardShort(cOrId) {
    var c = typeof cOrId === 'number' ? cardById(cOrId) : cOrId;
    if (!c) return '?';
    var nm = (S.NAMES && S.NAMES[c.name]) || c.name;
    return (COL_ZH[c.color] || '') + '·' + nm;
  }

  function cloneMem(m) {
    if (!m) return null;
    return {
      L: m.L ? m.L.slice() : [],
      sure: Object.assign({}, m.sure || {}),
      ident: m.ident ? Object.assign({}, m.ident) : undefined,
      xiaobaiEvidence: m.xiaobaiEvidence ? Object.assign({}, m.xiaobaiEvidence) : undefined,
      teEv: m.teEv ? Object.assign({}, m.teEv) : undefined,
      once: { turn: m.once ? m.once.turn : -1, map: Object.assign({}, m.once && m.once.map || {}) },
      intent: m.intent ? Object.assign({}, m.intent) : null,
      ver: m.ver || 0,
      normVer: m.normVer,
      normC: m.normC,
      hist: m.hist ? m.hist.map(function (h) { return Object.assign({}, h); }) : undefined
    };
  }

  function makeShadowGame(g, seat, mem) {
    var shadow = Object.create(g);
    shadow.rand = function () { return 0.5; };
    var p = g.players[seat];
    var shadowMe = Object.assign({}, p, {
      aiLevel: 'expert',
      hand: p.hand.slice(),
      intel: p.intel.slice(),
      flags: Object.assign({}, p.flags || {})
    });
    var players = g.players.slice();
    players[seat] = shadowMe;
    shadow.players = players;
    // AI 決策只讀寫 g.aiMem[me.seat]，不需深拷貝其餘電腦座位的記憶物件
    var mems = new Array(g.players.length);
    mems[seat] = cloneMem(mem);
    shadow.aiMem = mems;
    return { g: shadow, me: shadowMe };
  }

  // 安全讀取某位 AI 對 humanSeat 的信任／懷疑度（不修改活體 g.aiMem）
  function readAiBelief(g, aiPlayer, targetSeat) {
    if (!g.aiMem || !g.aiMem[aiPlayer.seat]) return null;
    var m = cloneMem(g.aiMem[aiPlayer.seat]);
    var shadow = Object.create(g);
    var mems = g.aiMem.slice();
    mems[aiPlayer.seat] = m;
    shadow.aiMem = mems;
    var pAlly = S.AI && S.AI.pAlly ? S.AI.pAlly(shadow, aiPlayer, targetSeat) : 0.5;
    var sure = m.sure[targetSeat] != null ? m.sure[targetSeat] : null;
    var pTe = null;
    if (g.pool && g.pool.te && S.R && S.R.pTe) {
      try { pTe = S.R.pTe(shadow, aiPlayer, g.players[targetSeat]); } catch (e) { pTe = null; }
    }
    return {
      pAlly: Math.round(pAlly * 1000) / 1000,
      sure: sure,
      pTe: pTe != null ? Math.round(pTe * 1000) / 1000 : null
    };
  }

  function skName(id) {
    return (S.SkillInfo && S.SkillInfo[id] && S.SkillInfo[id].name) || id;
  }

  function roleName(id) {
    return (S.RoleById && S.RoleById[id] && S.RoleById[id].name) || id || '';
  }

  function seatName(g, s) {
    return s != null && g.players[s] ? g.players[s].name : '?';
  }

  function formatSend(g, ans) {
    if (!ans) return '傳出情報';
    var ic = cardById(ans.cardId);
    var md = MODE_ZH[ans.mode] || ans.mode || '';
    var dirTxt = ans.mode === 'zhi' ? ('直達 → ' + seatName(g, ans.target)) : (md + (ans.dir === -1 ? '（往左⇄）' : '（往右）'));
    return '傳出情報 ' + dirTxt + '：' + fmtCard(ic);
  }

  // 格式化人類／AI 的選擇，方便直觀比對與匯出（絕不外洩原始 JSON 或 0-indexed 座位號）
  function formatDecision(g, req, ans) {
    if (!req) return '';
    if (ans && typeof ans === 'object' && ans.type === 'send') {
      if (ans.cardId == null) return '進入情報傳遞（不再出功能牌）';
      return formatSend(g, ans);
    }
    switch (req.type) {
      case 'role': {
        var rid = ans && typeof ans === 'object' ? ans.role : ans;
        var hid = ans && typeof ans === 'object' && ans.hidden;
        return '選擇角色【' + roleName(rid) + '】' + (hid ? '（隱藏開局）' : '');
      }
      case 'main':
        if (!ans || ans.type === 'intel') return '進入情報傳遞（不再出功能牌）';
        if (ans.type === 'end') return '結束回合';
        if (ans.type === 'skill') return '發動技能【' + skName(ans.sk) + '】';
        if (ans.type === 'use') {
          var c = cardById(ans.cardId);
          var nm = ans.alt ? skName(ans.alt) : ((c && S.NAMES[c.name]) || '功能牌');
          var tStr = ans.target != null ? ' → ' + seatName(g, ans.target) : (ans.intel && ans.intel.cardId != null ? ' → ' + seatName(g, ans.intel.seat) + ' 的 ' + fmtCard(ans.intel.cardId) : '');
          var cIdx = ans.code != null ? ans.code : (c && c.name === 'mimi' ? ans.arg : null);
          var cStr = cIdx != null && S.CODES ? '「' + S.CODES[cIdx] + '」' : '';
          return '打出【' + nm + '】' + (c ? '(' + fmtCardShort(c) + ')' : '') + tStr + cStr;
        }
        return formatSend(g, ans);
      case 'intel':
        return formatSend(g, ans);
      case 'arrive':
        if (!ans || ans.type === 'accept') return '接收情報';
        if (ans.type === 'reject') return '拒收情報';
        if (ans.type === 'use') {
          var ac = cardById(ans.cardId);
          var anm = (ac && S.NAMES[ac.name]) || '功能牌';
          var atStr = ans.target != null ? ' → ' + seatName(g, ans.target) : (ans.intel && ans.intel.cardId != null ? ' → ' + seatName(g, ans.intel.seat) + ' 的 ' + fmtCard(ans.intel.cardId) : '');
          return '打出【' + anm + '】' + atStr;
        }
        if (ans.type === 'skill') return '發動技能【' + skName(ans.sk) + '】';
        return String(ans.type || ans);
      case 'respond':
        if (!ans || ans.type === 'pass') return '不響應（跳過）';
        if (ans.type === 'skill') return '發動響應技能【' + skName(ans.sk) + '】';
        if (ans.type === 'use') {
          var rc = cardById(ans.cardId);
          var rnm = ans.alt ? skName(ans.alt) : ((rc && S.NAMES[rc.name]) || '響應牌');
          var rt = ans.target != null ? ' → ' + seatName(g, ans.target) : (ans.intel && ans.intel.cardId != null ? ' → ' + seatName(g, ans.intel.seat) + ' 的 ' + fmtCard(ans.intel.cardId) : '');
          var rcIdx = ans.code != null ? ans.code : (rc && rc.name === 'mimi' ? ans.arg : null);
          var rcd = rcIdx != null && S.CODES ? '「' + S.CODES[rcIdx] + '」' : '';
          return '響應打出【' + rnm + '】' + rt + rcd;
        }
        return String(ans.type || ans);
      case 'discard':
        if (Array.isArray(ans)) return '棄牌：' + ans.map(fmtCard).join('、');
        return '棄牌';
      case 'choose':
        if (req.id === 'shitan') return ans === 'say' ? '依身分說暗語' : '改被抽一張手牌';
        if (req.id === 'gongkai') return (S.ACT_TEXT && S.ACT_TEXT[ans]) || String(ans);
        if (req.id === 'dir') return ans === -1 ? '往左傳（⇄）' : '往右傳';
        return String(ans);
      case 'opt': {
        if (Array.isArray(req.options)) {
          for (var oi = 0; oi < req.options.length; oi++) {
            if (req.options[oi] && req.options[oi].value === ans) return req.options[oi].label || String(ans);
          }
        }
        return ans === true ? '是（發動／確認）' : (ans === false ? '否（跳過／取消）' : String(ans));
      }
      case 'pick':
        return '挑選 ' + fmtCard(ans);
      case 'pickIntel':
        return ans && ans.cardId != null ? ('選擇 ' + seatName(g, ans.seat) + ' 的情報 ' + fmtCard(ans.cardId)) : '不選擇';
      case 'yn':
        return ans ? '是（發動／確認）' : '否（跳過）';
      case 'seat':
        return (ans != null && ans >= 0) ? ('指定 ' + seatName(g, ans)) : '不指定';
      case 'cards':
        return Array.isArray(ans) && ans.length ? '選擇 ' + ans.map(fmtCard).join('、') : '不選擇';
      default:
        return typeof ans === 'object' ? JSON.stringify(ans) : String(ans);
    }
  }

  function summarizeOptions(g, req) {
    if (!req) return '';
    if (req.type === 'role' && Array.isArray(req.options)) {
      return '可選角色：' + req.options.map(roleName).join('、');
    }
    if (req.type === 'pick' && Array.isArray(req.cards)) {
      var fromStr = req.from != null ? (seatName(g, req.from) + ' 的手牌（全亮）：') : '可選牌：';
      return fromStr + req.cards.map(fmtCard).join('、');
    }
    if (req.type === 'pickIntel' && Array.isArray(req.items)) {
      return '可選情報：' + req.items.map(function (it) { return seatName(g, it.seat) + ' 的 ' + fmtCard(it.card); }).join('、');
    }
    if (req.type === 'cards' && Array.isArray(req.cards)) {
      return '可選牌（選 ' + (req.min || 0) + '～' + (req.max || req.n || req.cards.length) + ' 張）：' + req.cards.map(fmtCard).join('、');
    }
    if (req.type === 'seat' && Array.isArray(req.seats)) {
      return '可選目標：' + req.seats.map(function (s) { return seatName(g, s); }).join('、') + (req.cancel ? '（可取消）' : '');
    }
    if (req.type === 'opt' && Array.isArray(req.options)) {
      return '可選項：' + req.options.map(function (o) { return (o && o.label) || String(o && o.value); }).join('／');
    }
    if (req.type === 'choose' && Array.isArray(req.options)) {
      var vStr = req.card && S.variantLines ? ('〔牌面：' + S.variantLines(req.card).join('；') + '〕') : '';
      var opts = req.options.map(function (v) {
        if (req.id === 'shitan') return v === 'say' ? '說暗語' : '被抽一張手牌';
        if (req.id === 'gongkai') return (S.ACT_TEXT && S.ACT_TEXT[v]) || String(v);
        if (req.id === 'dir') return v === -1 ? '往左⇄' : '往右';
        return String(v);
      }).join('／');
      return '可選項：' + opts + vStr;
    }
    if (req.type === 'respond' && Array.isArray(req.options) && req.options.length) {
      return '可用響應：' + req.options.map(function (o) {
        if (o.skill) return '技能【' + skName(o.skill) + '】';
        var c = cardById(o.cardId);
        return '【' + (o.alt ? skName(o.alt) : ((c && S.NAMES[c.name]) || o.name)) + '】';
      }).join('、');
    }
    return '';
  }

  function summarizeTrigger(g, req) {
    if (!req) return '';
    if (req.type === 'respond') {
      var tr = req.trig || {}, top = req.top;
      if (top) {
        var nm = top.alt ? skName(top.alt) : ((S.NAMES && S.NAMES[top.name]) || top.name);
        return seatName(g, top.user) + ' 打出【' + nm + '】' + (top.target != null ? (' → ' + seatName(g, top.target)) : '');
      }
      if (tr.kind === 'accept' && tr.actor != null) {
        var t = g.transit;
        var dirS = t && t.mode !== 'zhi' ? (t.dir === -1 ? '往左⇄' : '往右') : '直達';
        return seatName(g, tr.actor) + ' 宣告接收情報（' + (t ? (MODE_ZH[t.mode] || t.mode) + '・' + dirS : '') + '）';
      }
      if (tr.kind === 'announce' && tr.actor != null) return seatName(g, tr.actor) + ' 宣告準備傳出情報';
      if (tr.kind === 'return' && tr.actor != null) return '情報退回傳出者 ' + seatName(g, tr.actor);
      if (tr.kind === 'received' && tr.actor != null) return seatName(g, tr.actor) + ' 成功接收情報';
      if (tr.kind === 'skill' && tr.actor != null) return seatName(g, tr.actor) + ' 發動技能' + (tr.sk ? '【' + skName(tr.sk) + '】' : '');
    }
    if (req.type === 'arrive' && g.transit) {
      var t2 = g.transit;
      var dir2 = t2.mode === 'zhi' ? '直達' : ((MODE_ZH[t2.mode] || t2.mode) + (t2.dir === -1 ? '・往左⇄' : '・往右'));
      return '情報到達你面前（' + seatName(g, t2.sender) + ' 傳出・' + dir2 + (req.forced ? '・必須接收' : '') + '）';
    }
    if (req.text) return req.text;
    return '';
  }

  function summarizeBoard(g, humanSeat) {
    return g.players.map(function (pl) {
      var k = g.counts(pl);
      var rTag = g.useRoles && pl.role ? (pl.seat === humanSeat || pl.rolePublic || !pl.hidden ? ('/' + roleName(pl.role)) : '/暗角') : '';
      return '#' + (pl.seat + 1) + pl.name + (pl.seat === humanSeat ? '(我)' : '') + rTag +
        (pl.alive ? ('[手' + pl.hand.length + ',紅' + k.red + '藍' + k.blue + (k.dual ? '雙' + k.dual : '') + '假' + k.black + ']') : '[亡]');
    }).join('｜');
  }

  function normAnswer(req, ans) {
    if (!req) return '';
    if (req.type === 'main' && ans && typeof ans === 'object') {
      if (ans.type === 'end') return 'end';
      if (ans.type === 'send' || ans.type === 'intel') return 'send';
    }
    if (ans && typeof ans === 'object' && ans.type === 'send') {
      var sc = cardById(ans.cardId);
      return 'send:' + (sc ? sc.color : ans.cardId) + ':' + (ans.mode || '') + ':' + (ans.mode === 'zhi' ? ans.target : ans.dir);
    }
    if (req.type === 'main' || req.type === 'respond' || req.type === 'arrive') {
      if (!ans) return 'pass';
      if (ans.type === 'pass' || ans.type === 'intel' || ans.type === 'end' || ans.type === 'accept' || ans.type === 'reject') return ans.type;
      if (ans.type === 'skill') return 'skill:' + (ans.sk || '');
      if (ans.type === 'use') {
        var c = cardById(ans.cardId);
        var cIdx = ans.code != null ? ans.code : (c && c.name === 'mimi' ? ans.arg : null);
        var iStr = ans.intel && ans.intel.cardId != null ? (':' + ans.intel.seat + ':' + ans.intel.cardId) : '';
        return 'use:' + (ans.alt || (c && c.name) || ans.cardId) + ':' + (ans.target != null ? ans.target : '') + ':' + (cIdx != null ? cIdx : '') + iStr;
      }
    }
    if (req.type === 'intel' && ans) {
      var ic = cardById(ans.cardId);
      // 比較傳出的情報顏色、傳遞方式與方向／目標（兩張同色同傳法視為策略一致）
      return 'send:' + (ic ? ic.color : ans.cardId) + ':' + (ans.mode || '') + ':' + (ans.mode === 'zhi' ? ans.target : ans.dir);
    }
    if (req.type === 'pickIntel') {
      return ans && ans.cardId != null ? ('pi:' + ans.seat + ':' + ans.cardId) : 'pi:none';
    }
    if (req.type === 'seat') {
      return (ans != null && ans >= 0) ? ('seat:' + ans) : 'seat:none';
    }
    if (req.type === 'discard' && Array.isArray(ans)) {
      return 'disc:' + ans.slice().sort().join(',');
    }
    return JSON.stringify(ans);
  }

  function isTrivialReq(req) {
    if (!req) return true;
    if (req.type === 'role' && (!req.options || req.options.length <= 1)) return true;
    if (req.type === 'main' && (!req.options || req.options.length === 0)) return true;
    if (req.type === 'respond' && (!req.options || req.options.length === 0)) return true;
    if (req.type === 'arrive' && req.forced && (!req.uses || !req.uses.length)) return true;
    if (req.type === 'choose' && (!req.options || req.options.length <= 1)) return true;
    if (req.type === 'intel' && req.options && req.options.length === 1 && req.options[0].modes && req.options[0].modes.length === 1) {
      var o0 = req.options[0];
      if (o0.modes[0] !== 'zhi' && (!o0.dirs || o0.dirs.length <= 1)) return true;
    }
    return false;
  }

  // 判斷這次與專家 AI 的分歧屬於「一致 / 風格差異 / 關鍵分歧 / 高風險失誤」
  function classifyDivergence(g, me, req, humanAns, expertAns, agreed, shadowG, shadowMe) {
    if (agreed) return { severity: 'match', hint: '與專家 AI 思路一致' };
    var myCol = S.CAMP_COLOR[me.identity] || null;
    var kMe = g.counts(me);

    if (req.type === 'arrive') {
      var t = g.transit;
      var known = t && (t.faceUp || t.seen.has(me.seat) || t.known[me.seat]) ? (t.known[me.seat] || (t.card && t.card.color)) : null;
      if (humanAns && humanAns.type === 'accept' && known === 'black' && kMe.black >= 2) {
        return { severity: 'blunder', hint: '已知是假情報且已有 2 張假情報，主動接收會直接死亡' };
      }
      if (humanAns && humanAns.type === 'accept' && kMe.black >= 2 && expertAns && expertAns.type === 'reject') {
        return { severity: 'key', hint: '你已背負 2 張假情報瀕死，專家 AI 認為這張暗牌風險過高建議拒收' };
      }
      if (humanAns && humanAns.type === 'reject' && known && myCol && (known === myCol || known === 'dual')) {
        return { severity: 'key', hint: '這張情報已知是我方顏色，專家 AI 建議直接收下推進勝利' };
      }
      if ((expertAns && expertAns.type === 'use') || (humanAns && humanAns.type === 'use')) {
        return { severity: 'key', hint: '情報到達時機的技能／功能牌（如轉移、破譯）判斷與專家 AI 不同' };
      }
      return { severity: 'key', hint: '對這張情報的收／拒風險評估與專家 AI 不同' };
    }

    if (req.type === 'respond') {
      var top = req.top;
      if ((!humanAns || humanAns.type === 'pass') && expertAns && expertAns.type === 'use') {
        var ec = cardById(expertAns.cardId);
        var enm = ec ? S.NAMES[ec.name] : '';
        if (ec && ec.name === 'shipo') return { severity: 'key', hint: '專家 AI 建議用【識破】擋下 ' + (top ? seatName(g, top.user) + ' 的【' + S.NAMES[top.name] + '】' : '關鍵出牌') };
        if (ec && (ec.name === 'jiehuo' || ec.name === 'diaohu' || ec.name === 'shaohui')) {
          return { severity: 'key', hint: '專家 AI 建議在此時機打出【' + enm + '】干預情報／保命' };
        }
        return { severity: 'style', hint: '專家 AI 建議主動響應【' + enm + '】，你選擇保留手牌' };
      }
      if (humanAns && humanAns.type === 'use' && (!expertAns || expertAns.type === 'pass')) {
        var hc = cardById(humanAns.cardId);
        return { severity: 'style', hint: '你主動打出【' + (hc ? S.NAMES[hc.name] : '響應牌') + '】，專家 AI 傾向省牌或避免過早暴露陣營' };
      }
      return { severity: 'style', hint: '響應策略選擇不同' };
    }

    var isSendChoice = (req.type === 'intel' || (humanAns && humanAns.type === 'send' && humanAns.cardId != null)) && humanAns && expertAns && (req.type === 'intel' || (expertAns.type === 'send' && expertAns.cardId != null));
    if (isSendChoice) {
      var hc2 = cardById(humanAns.cardId), ec2 = cardById(expertAns.cardId);
      if (hc2 && ec2 && hc2.color !== ec2.color) {
        if (myCol && hc2.color !== myCol && hc2.color !== 'dual' && hc2.color !== 'black' && (ec2.color === myCol || ec2.color === 'black')) {
          return { severity: 'key', hint: '你傳出敵方顏色（' + COL_ZH[hc2.color] + '），專家 AI 建議改傳 ' + COL_ZH[ec2.color] + ' 以免幫敵營推進' };
        }
        return { severity: 'key', hint: '傳出情報的顏色選擇不同（你傳 ' + COL_ZH[hc2.color] + '，專家建議傳 ' + COL_ZH[ec2.color] + '）' };
      }
      if (humanAns.mode !== expertAns.mode || humanAns.target !== expertAns.target || humanAns.dir !== expertAns.dir) {
        if (hc2 && hc2.color === 'black' && hc2.lock && humanAns.mode === 'zhi' && expertAns.mode !== 'zhi') {
          return { severity: 'key', hint: '將加密假情報用「直達」傳出，遭拒收會直接反彈到自己臉上；專家 AI 建議改用「密電」分散退回風險' };
        }
        return { severity: 'style', hint: '同色情報但傳遞路線不同（方向／直達對象差異）' };
      }
    }

    if (req.type === 'main') {
      if (humanAns && humanAns.type === 'use' && humanAns.target != null && shadowG && shadowMe && S.AI && S.AI.pAlly) {
        var pa = S.AI.pAlly(shadowG, shadowMe, humanAns.target);
        var mc = cardById(humanAns.cardId);
        if (mc && mc.name === 'shitan' && mc.v && mc.v.type === 'draw' && mc.v.draw === me.identity && pa >= 0.65) {
          return { severity: 'style', hint: '你對高度疑似隊友使用「' + CAMP_ZH[me.identity] + '抽一張」試探補牌，專家 AI 建議先執行其他出牌順序' };
        }
        if (mc && ['suoding', 'weixian', 'gongkai', 'shitan'].indexOf(mc.name) >= 0 && pa >= 0.65 && me.identity !== 'te') {
          return { severity: 'key', hint: '你對高度疑似隊友（推論同陣營 ' + Math.round(pa * 100) + '%）使用【' + S.NAMES[mc.name] + '】' };
        }
      }
      if ((!humanAns || humanAns.type === 'intel' || humanAns.type === 'send') && expertAns && expertAns.type === 'use') {
        var ecm = cardById(expertAns.cardId);
        return { severity: 'style', hint: '專家 AI 建議先打出【' + (ecm ? S.NAMES[ecm.name] : '功能牌') + '】再傳情報' };
      }
      return { severity: 'style', hint: '出牌階段優先順序與專家 AI 不同' };
    }

    if (req.type === 'role') {
      var erid = expertAns && typeof expertAns === 'object' ? expertAns.role : expertAns;
      return { severity: 'style', hint: '開局角色偏好差異（專家 AI 依陣營勝率推薦【' + roleName(erid) + '】）' };
    }
    return { severity: 'style', hint: '操作細節與專家 AI 略有不同' };
  }

  // 取得全場盤面精簡快照（供互動棋盤一步步重播）
  function takeSnapshot(g, humanSeat) {
    var t = g.transit;
    return {
      deckN: g.deck ? g.deck.length : 0,
      discN: g.discard ? g.discard.length : 0,
      remN: g.removed ? g.removed.length : 0,
      turnSeat: g.turn ? g.turn.seat : g.turnSeat,
      transit: t && t.card ? {
        cardId: t.card.id,
        sender: t.sender,
        holder: t.holder,
        mode: t.mode,
        dir: t.dir,
        target: t.target,
        faceUp: !!t.faceUp,
        seenHuman: !!(t.seen && t.seen.has(humanSeat)),
        knownHuman: (t.known && t.known[humanSeat]) || null
      } : null,
      players: g.players.map(function (p) {
        return {
          s: p.seat,
          alive: !!p.alive,
          hidden: !!p.hidden,
          rolePublic: !!p.rolePublic,
          idPublic: !!p.revealed,
          role: p.role || null,
          hand: p.hand.map(function (c) { return c.id; }),
          intel: p.intel.map(function (c) { return c.id; }),
          locked: !!(g.turn && g.turn.locked && g.turn.locked.has(p.seat))
        };
      })
    };
  }

  // 生成每一步的「當時玩家視角文字」與「上帝視角真相文字」
  function describeEvent(g, type, d, humanSeat) {
    var N = function (s) { return seatName(g, s); };
    var pub = '', god = '', actor = null, target = null;
    switch (type) {
      case 'start':
        pub = god = '對局開始（' + g.players.length + ' 人局，' + N(g.turnSeat) + ' 先手）';
        actor = g.turnSeat;
        break;
      case 'roles':
        pub = '所有玩家完成選角（狀態角色初始面朝下）';
        god = '開局角色就位：' + g.players.map(function (p) { return p.name + '=' + (roleName(p.role) || '無') + '(' + CAMP_ZH[p.identity] + ')'; }).join('、');
        break;
      case 'turnStart':
        actor = d.seat;
        pub = god = '第 ' + g.turnNo + ' 回合開始：輪到 ' + N(d.seat);
        break;
      case 'draw':
        actor = d.seat;
        var dCards = (d.cards || []).map(fmtCard).join('、');
        god = N(d.seat) + ' 抽了 ' + d.n + ' 張牌：' + dCards;
        pub = d.seat === humanSeat ? god : (N(d.seat) + ' 抽了 ' + d.n + ' 張牌');
        break;
      case 'use':
        var e = d.entry;
        actor = e.user; target = e.target != null ? e.target : null;
        var nm = e.alt ? skName(e.alt) : (S.NAMES[e.name] || e.name);
        var secret = !e.alt && (e.name === 'shitan' || e.name === 'mimi') && e.user !== humanSeat && e.target !== humanSeat;
        var tgtStr = e.target != null ? ' → ' + N(e.target) : '';
        var codeIdx = e.code != null ? e.code : (!e.alt && e.name === 'mimi' ? e.arg : null);
        var codeStr = codeIdx != null && S.CODES ? '，喊暗號「' + S.CODES[codeIdx] + '」' : '';
        var varStr = !e.alt && (e.name === 'shitan' || e.name === 'mimi') && S.variantLines && e.card ? ('〔牌面：' + S.variantLines(e.card).join('；') + '〕') : '';
        god = N(e.user) + (d.response ? ' 響應打出' : ' 打出') + '【' + nm + '】' + tgtStr + codeStr + '（' + fmtCard(e.card) + '）' + varStr;
        pub = secret
          ? (N(e.user) + (d.response ? ' 響應打出' : ' 打出') + '【' + nm + '】' + tgtStr + codeStr + '（牌面僅雙方可見）')
          : god;
        break;
      case 'negate':
        actor = d.by.user; target = d.entry.user;
        pub = god = N(d.by.user) + ' 識破了 ' + N(d.entry.user) + ' 的【' + (d.entry.alt ? skName(d.entry.alt) : (S.NAMES[d.entry.name] || d.entry.name)) + '】';
        break;
      case 'retarget':
        actor = d.by.user; target = d.to;
        pub = god = N(d.by.user) + ' 離間：將【' + (d.entry.alt ? skName(d.entry.alt) : S.NAMES[d.entry.name]) + '】目標從 ' + N(d.from) + ' 改為 ' + N(d.to);
        break;
      case 'lock':
        actor = d.by; target = d.seat;
        pub = god = N(d.seat) + ' 被 ' + N(d.by) + ' 鎖定（本回合不可拒收情報）';
        break;
      case 'intercept':
        actor = d.by; target = d.from;
        pub = god = N(d.by) + (d.sk ? ' 發動【' + skName(d.sk) + '】' : ' 截獲') + '，搶奪 ' + N(d.from) + ' 面前的情報';
        break;
      case 'divert':
        actor = d.by; target = d.seat;
        pub = god = N(d.by) + ' 調虎離山，取消 ' + N(d.seat) + ' 接收情報';
        break;
      case 'burn':
        actor = d.by; target = d.seat;
        pub = god = N(d.by) + ' 燒毀 ' + N(d.seat) + ' 的 ' + fmtCard(d.card) + (d.why ? '（' + whyText(d.why) + '）' : '');
        break;
      case 'peek':
        actor = d.seat;
        god = N(d.seat) + ' 破譯／檢視傳遞中情報：' + fmtCard(d.card);
        pub = d.seat === humanSeat ? god : (N(d.seat) + ' 破譯了傳遞中的情報');
        break;
      case 'learn':
        actor = d.seat; target = d.about;
        god = N(d.seat) + ' 得知 ' + N(d.about) + ' 的身分是【' + CAMP_ZH[d.identity] + '】';
        pub = d.seat === humanSeat ? god : (N(d.seat) + ' 透過試探獲得了 ' + N(d.about) + ' 的身分線索');
        break;
      case 'say':
        actor = d.seat;
        pub = god = N(d.seat) + ' 說：「' + d.phrase + '」';
        break;
      case 'take':
        actor = d.to; target = d.from;
        var tcs = (d.cards || []).map(fmtCard).join('、');
        god = N(d.to) + ' 從 ' + N(d.from) + ' 抽走 ' + (d.cards ? d.cards.length : 1) + ' 張牌：' + tcs;
        pub = (d.to === humanSeat || d.from === humanSeat) ? god : (N(d.to) + ' 從 ' + N(d.from) + ' 抽走 ' + (d.cards ? d.cards.length : 1) + ' 張手牌');
        break;
      case 'give':
        actor = d.from; target = d.to;
        var gcs = (d.cards || []).map(fmtCard).join('、');
        god = N(d.from) + ' 交給 ' + N(d.to) + '：' + gcs;
        pub = (d.from === humanSeat || d.to === humanSeat) ? god : (N(d.from) + ' 交給 ' + N(d.to) + ' ' + (d.cards ? d.cards.length : 1) + ' 張手牌');
        break;
      case 'gain':
        actor = d.seat;
        var gnc = (d.cards || []).map(fmtCard).join('、');
        var gWhy = d.why ? ('（' + whyText(d.why) + '）') : '';
        god = N(d.seat) + ' 獲得手牌：' + gnc + gWhy;
        pub = d.seat === humanSeat ? god : (N(d.seat) + ' 獲得 ' + (d.cards ? d.cards.length : 1) + ' 張牌' + gWhy);
        break;
      case 'discard':
        actor = d.seat;
        pub = god = N(d.seat) + ' 棄牌：' + (d.cards || []).map(fmtCard).join('、') + (d.why ? '（' + whyText(d.why) + '）' : '');
        break;
      case 'send':
        actor = d.seat; target = d.mode === 'zhi' ? d.target : null;
        var route = d.mode === 'zhi' ? ('直達 → ' + N(d.target)) : ((MODE_ZH[d.mode] || d.mode) + (d.dir === -1 ? '（往左⇄）' : '（往右）'));
        god = N(d.seat) + ' 傳出情報 ' + route + '：' + fmtCard(d.card);
        pub = (d.mode === 'wen' || d.seat === humanSeat) ? god : (N(d.seat) + ' 暗傳情報 ' + route + '（面朝下）');
        break;
      case 'arrive':
        actor = d.seat;
        pub = god = '情報傳到 ' + N(d.seat) + ' 面前' + (d.forced ? '（必須接收）' : '');
        break;
      case 'transfer':
        actor = d.by; target = d.to;
        pub = god = N(d.by) + (d.sk ? '【' + skName(d.sk) + '】' : ' 轉移') + '：將情報硬塞給 ' + N(d.to);
        break;
      case 'reject':
        actor = d.seat;
        pub = god = N(d.seat) + ' 拒收情報';
        break;
      case 'accept':
        actor = d.seat;
        pub = god = N(d.seat) + ' 決定接收情報' + (d.forced ? '（被迫）' : '');
        break;
      case 'receive':
        actor = d.seat;
        pub = god = N(d.seat) + ' 成功接收 ' + fmtCard(d.card) + (d.ctx && d.ctx.why ? '（' + whyText(d.ctx.why) + '）' : '');
        break;
      case 'swap':
        actor = d.by;
        pub = god = N(d.by) + ' 調包：以文本 ' + fmtCard(d.card) + ' 換掉原情報 ' + fmtCard(d.old);
        break;
      case 'swapHand':
        actor = d.from; target = d.to;
        god = N(d.from) + '【公開文本】與 ' + N(d.to) + ' 換牌：送出 ' + fmtCard(d.given) + '、換到 ' + fmtCard(d.got) + (d.dropped ? '（同為公開文本捨棄）' : '');
        pub = (d.from === humanSeat || d.to === humanSeat || d.dropped) ? god : (N(d.from) + ' 用【公開文本】與 ' + N(d.to) + ' 交換了一張手牌');
        break;
      case 'mimiResult':
        actor = d.entry.user; target = d.sender;
        var colTxt = COL_ZH[d.color] || d.color;
        god = '秘密下達結算：' + N(d.entry.user) + ' 指定 ' + N(d.sender) + ' 傳【' + colTxt + '色】→ ' + (d.void ? '無效（前面暗號已生效）' : d.has ? '有效，強制傳出該色' : '對方無該色，檢視手牌');
        pub = (d.entry.user === humanSeat || d.sender === humanSeat) ? god : ('秘密下達結算：' + N(d.sender) + (d.has ? ' 須依暗號傳情報' : ' 被檢視手牌'));
        break;
      case 'gongkaiResult':
        actor = d.seat;
        var gkVar = S.variantLines && d.card ? ('〔牌面：' + S.variantLines(d.card).join('；') + '〕') : '';
        pub = god = N(d.seat) + ' 收到【公開文本】，依身分執行：' + ((S.ACT_TEXT && S.ACT_TEXT[d.act]) || d.act) + gkVar;
        break;
      case 'skill':
        actor = d.seat;
        var skDetail = (d.entry && d.entry.data && d.entry.data.text) ? d.entry.data.text : '';
        pub = god = N(d.seat) + ' 發動角色技能【' + skName(d.sk) + '】' + skDetail;
        break;
      case 'skillNote':
        actor = d.seat;
        pub = god = N(d.seat) + ' ' + d.text;
        break;
      case 'mark':
        actor = d.by != null ? d.by : d.seat;
        target = d.seat;
        pub = god = (d.by != null ? (N(d.by) + ' 標記 ' + N(d.seat)) : N(d.seat)) + '：' + (d.text || d.kind || '');
        break;
      case 'flip':
        actor = d.seat;
        var rnm = roleName(g.players[d.seat] && g.players[d.seat].role);
        pub = god = N(d.seat) + (d.hidden ? ' 隱藏角色' : (' 翻開角色【' + rnm + '】')) + (d.sk ? '（' + skName(d.sk) + '）' : '');
        break;
      case 'flipIntel':
        actor = d.by != null ? d.by : d.seat;
        pub = god = (actor != null ? N(actor) + ' 翻開傳遞中情報：' : '傳遞中情報翻開：') + fmtCard(d.card);
        break;
      case 'coveredReveal':
        actor = d.seat;
        pub = god = N(d.seat) + ' 翻開絕密任務角色【' + roleName(d.role) + '】';
        break;
      case 'identity':
        actor = d.seat;
        pub = god = N(d.seat) + ' 公開身分：【' + CAMP_ZH[d.identity] + '】' + (d.why ? '（' + d.why + '）' : '');
        break;
      case 'intelMove':
        actor = d.to; target = d.from;
        pub = god = N(d.to) + ' 取得 ' + N(d.from) + ' 的情報 ' + fmtCard(d.card);
        break;
      case 'intelSwap':
        actor = d.a; target = d.b;
        pub = god = N(d.a) + ' 與 ' + N(d.b) + ' 互換情報：' + fmtCard(d.cards[0]) + ' ⇄ ' + fmtCard(d.cards[1]);
        break;
      case 'maozi':
        actor = d.by;
        pub = god = N(d.by) + ' 發動【帽子戲法】洗混替換傳遞中情報';
        break;
      case 'toulong':
        actor = d.by;
        pub = god = N(d.by) + ' 發動【偷龍轉鳳】以牌庫頂替換傳遞中情報';
        break;
      case 'reshuffle':
        pub = god = '牌庫抽完，棄牌堆重洗為新牌庫';
        break;
      case 'death':
        actor = d.seat; target = d.killer;
        god = N(d.seat) + ' 死亡（真實身分：' + CAMP_ZH[g.players[d.seat].identity] + (d.killer != null ? '，擊殺者：' + N(d.killer) : '') + '）';
        pub = N(d.seat) + ' 死亡（' + (d.identity ? '身分：' + CAMP_ZH[d.identity] : '身分不公開・城府') + (d.killer != null ? '，擊殺者：' + N(d.killer) : '') + '）';
        break;
      case 'over':
        pub = god = '對局結束：' + (d.result && d.result.text ? d.result.text : '');
        break;
      default:
        return null;
    }
    return { actor: actor, target: target, pub: pub, god: god };
  }

  function sampleExposure(g, humanSeat, prevPoint, turnEvents) {
    var hp = g.players[humanSeat];
    if (!hp) return null;
    var perSeat = {};
    var foeSum = 0, foeCnt = 0, allySum = 0, allyCnt = 0, maxTe = 0, sureFoeCnt = 0;

    g.players.forEach(function (q) {
      if (q.seat === humanSeat || !q.alive) return;
      var bel = readAiBelief(g, q, humanSeat);
      if (!bel) return;
      var isTrueAlly = hp.identity !== 'te' && q.identity === hp.identity;
      var foeDetect = isTrueAlly ? null : (bel.sure === false ? 1 : (1 - bel.pAlly));
      perSeat[q.seat] = {
        name: q.name,
        camp: q.identity,
        isTrueAlly: isTrueAlly,
        pAlly: Math.round(bel.pAlly * 100),
        foeDetect: foeDetect != null ? Math.round(foeDetect * 100) : null,
        pTe: bel.pTe != null ? Math.round(bel.pTe * 100) : null,
        sure: bel.sure
      };
      if (isTrueAlly) {
        allySum += (bel.sure === true ? 1 : bel.pAlly);
        allyCnt++;
      } else {
        foeSum += foeDetect;
        foeCnt++;
        if (bel.sure === false) sureFoeCnt++;
      }
      if (bel.pTe != null && bel.pTe > maxTe) maxTe = bel.pTe;
    });

    var foeDetectPct = foeCnt > 0 ? Math.round((foeSum / foeCnt) * 100) : 0;
    var allyTrustPct = allyCnt > 0 ? Math.round((allySum / allyCnt) * 100) : null;
    var prevFoe = prevPoint ? prevPoint.foeDetectPct : foeDetectPct;
    var deltaFoe = foeDetectPct - prevFoe;
    return {
      turn: g.turnNo,
      foeDetectPct: foeDetectPct,
      allyTrustPct: allyTrustPct,
      maxTePct: Math.round(maxTe * 100),
      sureFoeCnt: sureFoeCnt,
      deltaFoe: deltaFoe,
      spike: deltaFoe >= 10,
      triggers: (turnEvents || []).slice(0, 4),
      perSeat: perSeat
    };
  }

  function roundTo100(raw, hasTe) {
    var keys = hasTe ? ['qian', 'jun', 'te'] : ['qian', 'jun'];
    var sum = 0;
    for (var i = 0; i < keys.length; i++) sum += Math.max(0, raw[keys[i]] || 0);
    if (sum <= 0) return hasTe ? { qian: 34, jun: 33, te: 33 } : { qian: 50, jun: 50, te: 0 };
    var out = { qian: 0, jun: 0, te: 0 }, rems = [], total = 0;
    for (var j = 0; j < keys.length; j++) {
      var k = keys[j], exact = (Math.max(0, raw[k] || 0) / sum) * 100, fl = Math.floor(exact);
      out[k] = fl; total += fl;
      rems.push({ k: k, r: exact - fl });
    }
    rems.sort(function (a, b) { return b.r - a.r; });
    for (var t = 0; total < 100 && t < rems.length; t++) { out[rems[t].k]++; total++; }
    return out;
  }

  function clampProb(x, lo, hi) { return x < lo ? lo : (x > hi ? hi : x); }

  var idSeq = 0;

  var Recorder = S.Recorder = {
    lastRecord: null,
    lastMatchId: null,
    fmtCard: fmtCard,
    fmtCardShort: fmtCardShort,

    // 取得場上各玩家的公平陣營機率推演（僅用公開事件＋人類合法可見資訊，絕不偷看未公開底牌）
    getBeliefs: function (g, humanSeat) {
      if (!g || !g.players) return null;
      if (typeof g._getBeliefs === 'function') return g._getBeliefs();
      // 備援（如教學關未掛載 Recorder）：依公開陣營池與已確認身分做精確組合先驗
      var hs = humanSeat != null ? humanSeat : (g.opts && g.opts.humanSeat >= 0 ? g.opts.humanSeat : 0);
      var pool = g.pool || { qian: 0, jun: 0, te: 0 }, hasTe = !!(pool.te > 0);
      var knownCnt = { qian: 0, jun: 0, te: 0 }, conf = {};
      g.players.forEach(function (pl) {
        var c = (pl.seat === hs || pl.revealed || g.result) ? pl.identity
          : (g.know && g.know[hs] && g.know[hs].ident && g.know[hs].ident[pl.seat]) || null;
        if (c) { conf[pl.seat] = c; knownCnt[c] = (knownCnt[c] || 0) + 1; }
      });
      var rQ = Math.max(0, (pool.qian || 0) - knownCnt.qian);
      var rJ = Math.max(0, (pool.jun || 0) - knownCnt.jun);
      var rT = Math.max(0, (pool.te || 0) - knownCnt.te);
      var rSum = Math.max(1, rQ + rJ + rT);
      var rows = [];
      g.players.forEach(function (pl) {
        if (pl.seat === hs) return;
        var c = conf[pl.seat] || null;
        var probs = c
          ? { qian: c === 'qian' ? 100 : 0, jun: c === 'jun' ? 100 : 0, te: c === 'te' ? 100 : 0 }
          : roundTo100({ qian: rQ / rSum, jun: rJ / rSum, te: rT / rSum }, hasTe);
        rows.push({ seat: pl.seat, name: pl.name, alive: !!pl.alive, confirmed: c, deduced: false, probs: probs });
      });
      return { pool: Object.assign({}, pool), hasTe: hasTe, humanSeat: hs, rows: rows };
    },

    attach: function (g, opts) {
      opts = opts || {};
      var humanSeat = opts.humanSeat != null ? opts.humanSeat : (g.opts.humanSeat >= 0 ? g.opts.humanSeat : 0);
      var saveEnabled = opts.save !== false;
      var aiLevel = opts.aiLevel || 'standard';
      var hp = g.players[humanSeat];
      if (!hp) return null;

      var id = 'm_' + Date.now() + '_' + (++idSeq).toString(36);
      var rec = {
        id: id,
        schema: 1,
        ts: Date.now(),
        version: S.VERSION || '0.3.34',
        humanSeat: humanSeat,
        aiLevel: aiLevel,
        aiLabel: AI_LABELS[aiLevel] || aiLevel,
        opts: {
          players: g.players.length,
          markers: !!g.opts.markers,
          roles: !!g.useRoles,
          agents: !!(g.pool && g.pool.te > 0),
          startSeat: g.turnSeat
        },
        pool: Object.assign({}, g.pool || {}),
        players: [],
        steps: [],
        decisions: [],
        exposure: [],
        result: null,
        outcome: null,
        turns: 0,
        note: ''
      };

      // 建立專屬人類座位的「專家 AI 獨立記憶」（僅觀察人類合法可見事件，完全不碰活體 g.aiMem）
      var shadowHuman = Object.assign({}, hp, { aiLevel: 'expert' });
      var expertHumanMem = S.AI && S.AI.newMem ? S.AI.newMem(g, shadowHuman) : null;
      // 觀察事件複用單一原型委派影子物件，避免每個事件都新建 shadow 與深拷貝全場 aiMem 造成 GC 壓力
      var constHalf = function () { return 0.5; };
      var obsMe = Object.create(hp);
      obsMe.aiLevel = 'expert';
      var obsPlayers = g.players.slice();
      obsPlayers[humanSeat] = obsMe;
      var obsMems = new Array(g.players.length);
      obsMems[humanSeat] = expertHumanMem;
      var obsGame = Object.create(g);
      obsGame.rand = constHalf;
      obsGame.players = obsPlayers;
      obsGame.aiMem = obsMems;

      // 當人類是特工時，額外維護一個公平的虛擬「紅藍旁觀者」（虛擬座位在 N 號不參與牌桌互動），
      // 以便在特工視角也能準確推演場上潛伏 vs 軍情機率，且絕不受人類自身特工行動干擾
      var rbMe = null, rbMem = null, rbGame = null;
      if (hp.identity === 'te' && S.AI && S.AI.newMem) {
        var vSeat = g.players.length;
        rbMe = Object.create(hp);
        rbMe.seat = vSeat;
        rbMe.identity = 'qian';
        rbMe.aiLevel = 'expert';
        var rbInit = Math.log(Math.max(0.5, (g.pool && g.pool.qian) || 1) / Math.max(0.5, (g.pool && g.pool.jun) || 1));
        rbMem = { L: g.players.map(function () { return rbInit; }), sure: {}, once: { turn: -1, map: {} }, intent: null, ver: 0 };
        rbMem.L[humanSeat] = 0;
        var rbMems = new Array(vSeat + 1);
        rbMems[vSeat] = rbMem;
        rbGame = Object.create(g);
        rbGame.rand = constHalf;
        rbGame.pool = { qian: ((g.pool && g.pool.qian) || 0) + 1, jun: (g.pool && g.pool.jun) || 0, te: Math.max(0, ((g.pool && g.pool.te) || 0) - 1) };
        rbGame.aiMem = rbMems;
      }

      var notCamp = {};
      g._getBeliefs = function () {
        var pool = g.pool || { qian: 0, jun: 0, te: 0 }, hasTe = !!(pool.te > 0);
        var myCamp = hp.identity, enCamp = myCamp === 'qian' ? 'jun' : 'qian';
        var knownCnt = { qian: 0, jun: 0, te: 0 }, conf = {};
        g.players.forEach(function (pl) {
          var isMe = pl.seat === humanSeat;
          var c = (isMe || pl.revealed || g.result) ? pl.identity
            : ((g.know && g.know[humanSeat] && g.know[humanSeat].ident && g.know[humanSeat].ident[pl.seat]) ||
              (expertHumanMem && expertHumanMem.ident && expertHumanMem.ident[pl.seat]) || null);
          if (c) { conf[pl.seat] = c; knownCnt[c] = (knownCnt[c] || 0) + 1; }
        });
        var remQ = Math.max(0, (pool.qian || 0) - knownCnt.qian);
        var remJ = Math.max(0, (pool.jun || 0) - knownCnt.jun);
        var remT = Math.max(0, (pool.te || 0) - knownCnt.te);
        var remSum = remQ + remJ + remT;
        var onlyCamp = (remQ > 0 ? 1 : 0) + (remJ > 0 ? 1 : 0) + (remT > 0 ? 1 : 0) === 1
          ? (remQ > 0 ? 'qian' : (remJ > 0 ? 'jun' : 'te')) : null;
        var rows = [];
        g.players.forEach(function (pl) {
          if (pl.seat === humanSeat) return;
          var c = conf[pl.seat] || null, deduced = false;
          var nc = notCamp[pl.seat] || {};
          var canQ = remQ > 0 && !nc.qian, canJ = remJ > 0 && !nc.jun, canT = hasTe && remT > 0 && !nc.te;
          var posCnt = (canQ ? 1 : 0) + (canJ ? 1 : 0) + (canT ? 1 : 0);
          var probs;
          if (c) {
            probs = { qian: c === 'qian' ? 100 : 0, jun: c === 'jun' ? 100 : 0, te: c === 'te' ? 100 : 0 };
          } else if (onlyCamp) {
            c = onlyCamp; deduced = true;
            probs = { qian: c === 'qian' ? 100 : 0, jun: c === 'jun' ? 100 : 0, te: c === 'te' ? 100 : 0 };
          } else if (posCnt === 1) {
            c = canQ ? 'qian' : (canJ ? 'jun' : 'te'); deduced = true;
            probs = { qian: c === 'qian' ? 100 : 0, jun: c === 'jun' ? 100 : 0, te: c === 'te' ? 100 : 0 };
          } else if (!expertHumanMem || !S.AI || remSum <= 0) {
            var rQ = canQ ? remQ : 0, rJ = canJ ? remJ : 0, rT = canT ? remT : 0;
            var dSum = Math.max(1, rQ + rJ + rT);
            probs = roundTo100({ qian: rQ / dSum, jun: rJ / dSum, te: rT / dSum }, hasTe);
          } else if (myCamp === 'te') {
            var pTe = 0;
            if (canT) {
              var rawTe = remT / Math.max(1, (canQ ? remQ : 0) + (canJ ? remJ : 0) + remT);
              var xEv = expertHumanMem.xiaobaiEvidence && expertHumanMem.xiaobaiEvidence[pl.seat];
              var teEv = expertHumanMem.teEv && expertHumanMem.teEv[pl.seat];
              var totEv = (xEv || 0) + (teEv || 0);
              if (totEv && rawTe > 0 && rawTe < 1) {
                var od = (rawTe / (1 - rawTe)) * Math.pow(2, totEv);
                rawTe = od / (1 + od);
              }
              pTe = clampProb(rawTe, 0.01, 0.95);
            }
            var qShare = rbMem
              ? (rbMem.sure[pl.seat] === true ? 0.98 : (rbMem.sure[pl.seat] === false ? 0.02 : (1 / (1 + Math.exp(-rbMem.L[pl.seat])))))
              : (remQ / Math.max(1, remQ + remJ));
            var pQ = !canQ ? 0 : (!canJ ? (1 - pTe) : (1 - pTe) * qShare);
            var pJ = !canJ ? 0 : (!canQ ? (1 - pTe) : (1 - pTe) * (1 - qShare));
            probs = roundTo100({ qian: pQ, jun: pJ, te: pTe }, hasTe);
          } else {
            var remMine = myCamp === 'qian' ? remQ : remJ;
            var remEn = enCamp === 'qian' ? remQ : remJ;
            var canMine = remMine > 0 && !nc[myCamp];
            var canEn = remEn > 0 && !nc[enCamp];
            var sureFlag = expertHumanMem.sure[pl.seat];
            if (sureFlag === true && canMine) {
              c = myCamp; deduced = true;
              probs = { qian: c === 'qian' ? 100 : 0, jun: c === 'jun' ? 100 : 0, te: 0 };
            } else {
              var pMine = (sureFlag === false || !canMine) ? 0 : clampProb(S.AI.pAlly(obsGame, obsMe, pl.seat), 0.01, 0.99);
              var pTe2 = 0;
              if (canT) {
                var rawTe2 = (S.R && S.R.pTeDef) ? S.R.pTeDef(obsGame, obsMe, pl) : ((1 - pMine) * remT / Math.max(1, remT + (canEn ? remEn : 0)));
                pTe2 = clampProb(rawTe2, 0.01, 0.95);
              }
              var pEn = 0;
              if ((sureFlag === false || !canMine) && !canT && canEn) {
                c = enCamp; deduced = true; pMine = 0; pTe2 = 0; pEn = 1;
              } else if ((sureFlag === false || !canMine) && !canEn && canT) {
                c = 'te'; deduced = true; pMine = 0; pEn = 0; pTe2 = 1;
              } else if (!canEn) {
                pEn = 0;
              } else if (pMine + pTe2 >= 0.99) {
                var sc = 0.98 / (pMine + pTe2);
                pMine *= sc; pTe2 *= sc; pEn = 0.02;
              } else {
                pEn = 1 - pMine - pTe2;
              }
              var raw = { qian: 0, jun: 0, te: pTe2 };
              raw[myCamp] = pMine;
              raw[enCamp] = pEn;
              probs = c ? { qian: c === 'qian' ? 100 : 0, jun: c === 'jun' ? 100 : 0, te: c === 'te' ? 100 : 0 } : roundTo100(raw, hasTe);
            }
          }
          rows.push({ seat: pl.seat, name: pl.name, alive: !!pl.alive, confirmed: c, deduced: deduced, probs: probs });
        });
        return { pool: Object.assign({}, pool), hasTe: hasTe, humanSeat: humanSeat, rows: rows };
      };

      var humanTurnActions = [];
      var pendingSendDec = null;   // 等待本回合情報接收結果，事後回填上帝視角結果
      var pendingArriveDec = null;
      var finished = false;

      // 追蹤人類當下已合法知曉哪些玩家的真實身分（供棋盤「當時視角」模式渲染）
      var humanKnownId = {};
      humanKnownId[humanSeat] = hp.identity;

      function pushStep(type, d) {
        if (type === 'transitEnd') {
          if (pendingArriveDec && !pendingArriveDec.godOutcome && pendingArriveDec._cardId != null) {
            pendingArriveDec.godOutcome = '該情報真相為 ' + fmtCard(pendingArriveDec._cardId);
          }
          pendingArriveDec = null;
          pendingSendDec = null;
          return;
        }
        var desc = describeEvent(g, type, d, humanSeat);
        if (!desc) return;
        if ((type === 'learn' || type === 'identView') && d.seat === humanSeat) humanKnownId[d.about] = d.identity;
        if (type === 'identity' && d.identity) humanKnownId[d.seat] = d.identity;
        if (type === 'death' && d.identity) humanKnownId[d.seat] = d.identity;
        if (type === 'over') g.players.forEach(function (pl) { humanKnownId[pl.seat] = pl.identity; });

        var snap = takeSnapshot(g, humanSeat);
        snap.knownIds = Object.assign({}, humanKnownId);
        var stepObj = {
          i: rec.steps.length,
          turn: g.turnNo,
          phase: (g.turn && g.turn.phase) || '',
          phaseZh: PHASE_ZH[(g.turn && g.turn.phase) || ''] || '',
          type: type,
          actor: desc.actor,
          target: desc.target,
          pub: desc.pub,
          god: desc.god,
          snap: snap
        };
        rec.steps.push(stepObj);

        if (desc.actor === humanSeat && type !== 'turnStart' && type !== 'arrive') {
          humanTurnActions.push(desc.pub);
        }

        // 回填上帝視角結果到最近的決策記錄
        if (type === 'receive' && pendingSendDec) {
          var recvP = g.players[d.seat];
          var rel = d.seat === humanSeat ? '自己收回' : (hp.identity !== 'te' && recvP.identity === hp.identity ? '隊友接收' : '敵方／他營接收');
          pendingSendDec.godOutcome = '實際由 ' + recvP.name + '（' + CAMP_ZH[recvP.identity] + '・' + rel + '）收到 ' + fmtCard(d.card);
          if (hp.identity !== 'te' && d.seat !== humanSeat) {
            var myC = S.CAMP_COLOR[hp.identity];
            if (recvP.identity !== hp.identity && (d.card.color === S.CAMP_COLOR[recvP.identity] || d.card.color === 'dual')) {
              pendingSendDec.godTag = '資敵（讓敵營拿到己色情報）';
            } else if (recvP.identity === hp.identity && d.card.color === 'black') {
              pendingSendDec.godTag = '誤傷隊友（假情報落入己方）';
            } else if (recvP.identity === hp.identity && (d.card.color === myC || d.card.color === 'dual')) {
              pendingSendDec.godTag = '成功助攻隊友';
            } else if (recvP.identity !== hp.identity && d.card.color === 'black') {
              pendingSendDec.godTag = '成功塞假給敵營';
            }
          }
          pendingSendDec = null;
        }
        if (type === 'receive' && pendingArriveDec && d.seat === humanSeat) {
          pendingArriveDec.godOutcome = '實際收到：' + fmtCard(d.card);
          pendingArriveDec = null;
        }
        if (type === 'death' && d && d.seat === humanSeat) {
          pendingArriveDec = null;
          pendingSendDec = null;
        }
      }

      // 包裝人類控制器的 ask，零副作用擷取每一個決策點與專家 AI 建議
      var origCtrl = hp.ctrl;
      if (origCtrl && typeof origCtrl.ask === 'function') {
        hp.ctrl = Object.assign({}, origCtrl, {
          ask: async function (game, p, req) {
            var expertAns = null;
            var expertText = null;
            var expertBelief = {};
            var shadow = null;
            var trivial = isTrivialReq(req);

            if (!trivial && S.AI && typeof S.AI.ask === 'function' && expertHumanMem) {
              try {
                shadow = makeShadowGame(game, humanSeat, expertHumanMem);
                // 紀錄當下專家視角對全場各座位的隊友機率推論（不作弊）
                game.players.forEach(function (q) {
                  if (q.seat === humanSeat || !q.alive) return;
                  expertBelief[q.seat] = Math.round(S.AI.pAlly(shadow.g, shadow.me, q.seat) * 100);
                });
                expertAns = S.AI.ask(shadow.g, shadow.me, req);
                expertText = formatDecision(game, req, expertAns);
              } catch (e) {
                expertAns = null;
                expertText = null;
              }
            }

            var stepBefore = Math.max(0, rec.steps.length - 1);
            var handSnap = p.hand.map(function (c) { return c.id; });
            var intelSnap = p.intel.map(function (c) { return c.id; });
            var optionsText = summarizeOptions(game, req);
            var triggerText = summarizeTrigger(game, req);
            var boardLine = summarizeBoard(game, humanSeat);
            var transitSnap = game.transit && game.transit.card ? {
              cardId: game.transit.card.id,
              sender: game.transit.sender,
              holder: game.transit.holder,
              mode: game.transit.mode,
              dir: game.transit.dir,
              faceUp: !!game.transit.faceUp,
              seenHuman: !!(game.transit.seen && game.transit.seen.has(humanSeat)),
              knownHuman: (game.transit.known && game.transit.known[humanSeat]) || null
            } : null;

            // 執行原本的人類操作（回傳值原封不動）
            var humanAns = await origCtrl.ask(game, p, req);

            // 若該響應點被介面過濾器靜默跳過（玩家畫面上未出現按鈕），不誤記為人類決策分歧
            if (req.type === 'respond' && Array.isArray(req.shown) && req.shown.length === 0) {
              return humanAns;
            }

            try {
              var humanText = formatDecision(game, req, humanAns);
              var agreed = expertText == null ? true : (normAnswer(req, humanAns) === normAnswer(req, expertAns));
              var div = classifyDivergence(game, p, req, humanAns, expertAns, agreed, shadow && shadow.g, shadow && shadow.me);
              var decObj = {
                idx: rec.decisions.length,
                stepIdx: stepBefore,
                turn: game.turnNo,
                phase: (game.turn && game.turn.phase) || '',
                phaseZh: PHASE_ZH[(game.turn && game.turn.phase) || ''] || (req.type === 'role' ? '選角' : ''),
                reqType: req.type,
                trivial: trivial,
                hand: handSnap,
                intel: intelSnap,
                boardLine: boardLine,
                triggerText: triggerText,
                optionsText: optionsText,
                transit: transitSnap,
                humanText: humanText,
                expertText: expertText,
                agreed: agreed,
                severity: trivial ? 'match' : div.severity,
                hint: trivial ? '' : div.hint,
                expertBelief: expertBelief,
                godOutcome: '',
                godTag: ''
              };
              if (req.type === 'arrive' && transitSnap) {
                decObj._cardId = transitSnap.cardId;
                decObj.godOutcome = '當下情報真相：' + fmtCard(transitSnap.cardId) + '（由 ' + seatName(game, transitSnap.sender) + ' 傳出）';
                pendingArriveDec = decObj;
              }
              if (req.type === 'intel' || (humanAns && humanAns.type === 'send')) {
                pendingSendDec = decObj;
              }
              rec.decisions.push(decObj);
              if (rec.steps[stepBefore]) {
                rec.steps[stepBefore].decisionIdx = decObj.idx;
              }
            } catch (e) { /* 錄影紀錄錯誤絕不影響正常遊戲 */ }

            return humanAns;
          }
        });
      }

      // 訂閱所有引擎事件
      g.on(function (type, d) {
        if (finished) return;
        if (type === 'gongkaiResult' && d && d.card && d.card.v && d.act !== d.card.v.act) {
          if (!notCamp[d.seat]) notCamp[d.seat] = {};
          notCamp[d.seat][d.card.v.forced] = true;
        }
        // 同步更新人類獨立專家 AI 記憶（只讀公開＋人類合法可見資訊；複用影子物件零額外 GC 配置）
        if (expertHumanMem && S.AI && S.AI.obs && S.AI.obs[type]) {
          try {
            S.AI.obs[type](obsGame, obsMe, expertHumanMem, d);
            if (rbMem) {
              if (!(d && d.seat === humanSeat && (type === 'identity' || type === 'death' || type === 'gongkaiResult'))) {
                S.AI.obs[type](rbGame, rbMe, rbMem, d);
              }
              if (type === 'learn' && d && d.seat === humanSeat && d.about != null && d.about !== humanSeat) {
                rbMem.sure[d.about] = (d.identity === 'qian');
                rbMem.ver = (rbMem.ver || 0) + 1;
              }
              rbMem.L[humanSeat] = 0;
              delete rbMem.sure[humanSeat];
            }
          } catch (e) {}
        }

        if (type === 'start') {
          var initExp = sampleExposure(g, humanSeat, null, ['開局']);
          if (initExp) rec.exposure.push(initExp);
        }
        if (type === 'turnStart') {
          humanTurnActions = [];
        }

        pushStep(type, d);

        if (type === 'turnEnd') {
          var prevExp = rec.exposure.length ? rec.exposure[rec.exposure.length - 1] : null;
          var pt = sampleExposure(g, humanSeat, prevExp, humanTurnActions);
          if (pt) rec.exposure.push(pt);
        }

        if (type === 'over') {
          finished = true;
          var res = d.result || { winners: [], camp: null, text: '' };
          var won = res.winners && res.winners.indexOf(humanSeat) >= 0;
          rec.outcome = !res.winners || !res.winners.length ? 'tie' : (won ? 'win' : 'lose');
          rec.turns = g.turnNo;
          rec.result = {
            winners: (res.winners || []).slice(),
            camp: res.camp || null,
            reason: res.reason || '',
            text: res.text || ''
          };
          rec.players = g.players.map(function (pl) {
            var cnt = g.counts(pl);
            var covered = pl.role === 'xiangshui' && pl.flags ? pl.flags.covered : null;
            return {
              seat: pl.seat,
              name: pl.name,
              human: !!pl.human,
              identity: pl.identity,
              role: pl.role || null,
              roleName: roleName(pl.role),
              coveredRole: covered || null,
              coveredRoleName: covered ? roleName(covered) : '',
              mission: g.useRoles && pl.role && S.R ? S.R.missionText(pl) : '',
              alive: !!pl.alive,
              won: !!(res.winners && res.winners.indexOf(pl.seat) >= 0),
              counts: { red: cnt.red, blue: cnt.blue, dual: cnt.dual, black: cnt.black },
              used: (pl.stats && pl.stats.used) || 0,
              kills: (pl.stats && pl.stats.kills) || 0
            };
          });
          // 終局再取一次暴露快照（若尚未在最後回合紀錄）
          var lastExp = rec.exposure.length ? rec.exposure[rec.exposure.length - 1] : null;
          if (!lastExp || lastExp.turn !== g.turnNo) {
            var endExp = sampleExposure(g, humanSeat, lastExp, humanTurnActions);
            if (endExp) rec.exposure.push(endExp);
          }
          // 清理內部暫存欄位
          rec.decisions.forEach(function (dec) { delete dec._cardId; });

          Recorder.lastRecord = rec;
          Recorder.lastMatchId = rec.id;
          if (saveEnabled && S.HistoryStore) {
            S.HistoryStore.saveMatch(rec).catch(function () {});
          }
        }
      });

      return {
        getRecord: function () { return rec; },
        getId: function () { return id; }
      };
    }
  };
})(FS);
