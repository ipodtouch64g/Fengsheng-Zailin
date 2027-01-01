// 風聲再臨 單機同人版：AI 深度復盤 Prompt 匯出器（內建完整規則書、全牌表、本局角色技能與任務、上帝視角全軌跡與教練指令）
var FS = globalThis.FS || (globalThis.FS = {});
(function (S) {
  'use strict';

  var CAMP_ZH = S.CAMP || { jun: '軍情', qian: '潛伏', te: '特工' };
  var TAG_ZH = { expose: '【暴露技能：須面朝下時發動並翻開角色】', hide: '【隱藏技能：須面朝上時發動並蓋回角色】' };

  function cardById(id) {
    var list = S.Cards || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function fmtCard(id, withVariant) {
    var base = (S.Recorder && S.Recorder.fmtCard) ? S.Recorder.fmtCard(id) : ('#' + id);
    if (!withVariant) return base;
    var c = cardById(id);
    if (c && (c.name === 'shitan' || c.name === 'mimi' || c.name === 'gongkai') && S.variantLines) {
      var vl = S.variantLines(c);
      if (vl && vl.length) return base + '〔' + vl.join('；') + '〕';
    }
    return base;
  }

  function fmtHand(ids, withVariant) {
    if (!ids || !ids.length) return '（空手）';
    return ids.map(function (id) { return fmtCard(id, !!withVariant); }).join('、');
  }

  function fmtIntelSummary(ids) {
    if (!ids || !ids.length) return '無';
    var r = 0, b = 0, d = 0, k = 0;
    ids.forEach(function (id) {
      var c = cardById(id);
      if (!c) return;
      if (c.color === 'red') r++;
      else if (c.color === 'blue') b++;
      else if (c.color === 'dual') d++;
      else if (c.color === 'black') k++;
    });
    return '紅' + r + '/藍' + b + (d ? '/雙' + d : '') + '/假' + k;
  }

  function fmtTime(ts) {
    try {
      var dt = new Date(ts || Date.now());
      return dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0') + '-' + String(dt.getDate()).padStart(2, '0') +
        ' ' + String(dt.getHours()).padStart(2, '0') + ':' + String(dt.getMinutes()).padStart(2, '0');
    } catch (e) { return ''; }
  }

  function buildPoolText(pool) {
    if (!pool) return '未記錄';
    var parts = [];
    if (pool.jun) parts.push('軍情(藍) ' + pool.jun + ' 張');
    if (pool.qian) parts.push('潛伏(紅) ' + pool.qian + ' 張');
    if (pool.te) parts.push('特工 ' + pool.te + ' 張');
    return parts.join('、') || '無';
  }

  function buildRulesBlock(rec) {
    var o = rec.opts || {};
    var lines = [
      '## 一、遊戲完整規則書（《風聲再臨》單機版 v' + (rec.version || S.VERSION || '0.3.34') + '）',
      '> ⚠️ **嚴格要求**：請完全依據以下規則分析本局，**禁止套用三國殺、狼人殺、阿瓦隆或其他桌遊規則腦補**。',
      '',
      '### 1.1 陣營、人數與勝負規則',
      '- **本局設定**：' + (o.players || (rec.players ? rec.players.length : '?')) + ' 人局｜' +
        '特殊標記（⇄轉向＋🔒加密）：' + (o.markers ? '開啟' : '關閉') + '｜' +
        '角色牌：' + (o.roles ? '開啟' : '關閉') + '｜' +
        '特工陣營：' + (o.agents ? '開啟' : '關閉') + '｜' +
        '對手 AI 難度：' + (rec.aiLabel || rec.aiLevel || '標準') + '。',
      '- **本局身分牌池**：' + buildPoolText(rec.pool) + '（開局隨機分配，每人只知道自己的真實身分，彼此身分隱藏，必須透過出牌、傳遞、接收、拒收與試探推理隊友與敵人）。',
      '- **軍情陣營（藍色）勝利條件**：同陣營任一名存活玩家面前存有 **3 張藍色情報**，全體軍情玩家共同獲勝。',
      '- **潛伏陣營（紅色）勝利條件**：同陣營任一名存活玩家面前存有 **3 張紅色情報**，全體潛伏玩家共同獲勝。',
      '- **雙色情報（機密文件）計算**：同時算作 1 張紅情報與 1 張藍情報；但對特工的「6 張真情報勝利」只算 1 張真情報。',
      '- **特工陣營（無隊友）勝利條件**：達成自己角色牌上的「機密任務」，或個人面前存有 **6 張真情報**（紅／藍／雙色皆算真情報），立即宣勝。',
      '- **假情報（灰色）與死亡**：任一玩家面前集滿 **3 張假情報**立即死亡，其面前所有情報作廢並移出計數，且通常公開真實身分（除非擁有【城府】技能）。',
      '- **最後存活者勝利與 4 人局特例**：若全場只剩 1 名存活玩家，該玩家單獨獲勝；4 人局若最後只剩 2 名玩家存活且透過【試探】確認互為同陣營（非特工），雙方立即共同獲勝。',
      '- **同時達成勝利優先順序與宣勝優先於死亡**：特工優先於軍情／潛伏陣營勝利；多名特工同時達成則共同獲勝；若【譯電員】或【七百】特工在軍情／潛伏（或非特工【致命香水】絕密任務）宣勝瞬間滿足「他人宣勝時存有 2 張紅／藍情報」任務，直接搶先獲勝並攔截原宣勝。宣勝優先於死亡（如老金收第 3 張假情報瞬間發動【棄車保帥】湊滿宣勝則直接贏而不死）。',
      '- **致命香水【絕密任務】特例**：開局隨機蓋一張角色牌作為絕密任務（僅取任務、不取技能；僅本人可見）。若她是軍情／潛伏且先達成絕密任務，她單獨獲勝（與所屬陣營同時達成時則與同陣營一起贏；若同時觸發存活特工【譯電員】／【七百】任務則由特工優先搶勝）。',
      '',
      '### 1.2 回合流程與卡牌雙重用途',
      '- **每張基礎牌（全牌庫 87 張）皆有兩種用途**：(1) 在合適時機當**功能牌**打出觸發效果；(2) 在情報傳出階段當作**情報**傳出（顏色為紅／藍／雙色／假，並帶有傳遞方式與標記）。',
      '- **標準回合流程**：`回合開始（觸發回合開始技能）` → `抽牌（預設 2 張）` → `出牌階段（可使用任意張「自己回合」功能牌或主動技能）` → `宣告進入情報傳遞（此時他人可打【秘密下達】響應）` → `必須選擇 1 張手牌作為情報傳出（若無手牌會先從牌庫頂抽 1 張強制傳出）` → `情報依序傳遞與響應結算` → `回合結束（手牌超過 6 張須棄至 6 張，並觸發回合結束技能）`。',
      '',
      '### 1.3 三種情報傳遞方式與強制接收規則',
      '- **密電（暗傳）**：面朝下交給右手邊下家（順時針／逆時針依傳遞方向）；收到者可選「接收」或「拒收」，拒收則繼續傳給下一位存活玩家。若繞場一圈所有人都拒收，退回傳出者面前，**傳出者必須強制接收**。',
      '- **文本（明傳）**：流向與退回規則完全同密電，但**全程面朝上公開牌面與顏色**，所有人都看得到。',
      '- **直達（指定暗傳）**：面朝下直接送給傳出者指定的任意一名存活他人。對方可接收或拒收；若對方拒收，**不經過其他人，直接退回傳出者強制接收**。',
      '- **任選**（【危險情報】作為情報傳出時）：傳出者可自由選擇用密電、文本或直達傳出。',
      '- **特殊標記**（標記開啟時）：`⇄ 轉向`＝密電／文本傳出時可改往左手邊傳；`🔒 加密`＝該情報被接收後**無法被【燒毀】或燒毀類技能燒掉**。',
      '',
      '### 1.4 響應連鎖與資訊保密規則',
      '- **後發先至（LIFO）與例外**：每當有人使用功能牌、宣告傳出情報、或有人要接收情報時，其他玩家可依序打出響應牌；最後打出的牌最先結算。【識破】可以識破【識破】，但**不能識破角色技能**（由技能改用的卡牌如【拷問】【緊急下達】【就計】【機敏】本質仍是卡牌，可以被【識破】）。多張【秘密下達】疊加為規則例外，按**先打先生效（FIFO）**結算。',
      '- **先付代價與燒毀定義**：技能／卡牌含「然後」時須先付代價（翻蓋、棄牌、燒情報、亮身分等）再進響應，被識破亦不退還代價；「燒毀」情報移入棄牌堆**不算棄牌**（不觸發福爾摩斯【線索】）。',
      '- **被鎖定（【鎖定】）**：本回合內傳到被鎖定者面前的情報不能拒收（但仍可透過轉移／調虎離山／截獲／識破等手段改變結果）。',
      '- **試探與秘密下達**：打出時牌面僅使用者與目標可見，且使用結算後蓋著移出遊戲（不進棄牌堆；但六姐【拷問】改用的【試探】與情報處長【緊急下達】改用的【秘密下達】進棄牌堆）。【試探】被指定者必須**如實**依自身真實身分執行牌面動作（說暗語版不可說謊，但若有手牌可改選「被抽一張手牌」來避免說暗語）。',
      '- **常駐角色 vs 狀態角色**：**常駐角色（無狀態標籤）開局即面朝上公開，全場皆可見**；**狀態角色**開局可選擇面朝下隱藏，其他人不知道他是誰；標記「暴露」的技能須從隱藏翻開才能用，標記「隱藏」的技能須從暴露蓋回才能用（主動技能未特別註明「他人回合／任何響應時機」者，預設於自己回合出牌階段使用）。',
      '',
      '### 1.5 全 15 種功能牌精確效果速查'
    ];

    var names = S.NAMES || {};
    var desc = S.DESC || {};
    var timing = S.TIMING || {};
    Object.keys(names).forEach(function (key) {
      var d = String(desc[key] || '').replace(/\n+/g, '；');
      lines.push('- **【' + names[key] + '】**（時機：' + (timing[key] || '依牌面') + '）：' + d);
    });
    return lines.join('\n');
  }

  function buildRolesBlock(rec) {
    if (!rec.opts || !rec.opts.roles || !S.RoleById) return '';
    var seen = {};
    var roleIds = [];
    (rec.players || []).forEach(function (p) {
      if (p.role && !seen[p.role]) { seen[p.role] = true; roleIds.push(p.role); }
      if (p.coveredRole && !seen[p.coveredRole]) { seen[p.coveredRole] = true; roleIds.push(p.coveredRole); }
    });
    if (!roleIds.length) return '';

    var lines = ['', '## 二、本局登場角色完整技能與機密任務（精確原文）'];
    roleIds.forEach(function (rid) {
      var r = S.RoleById[rid];
      if (!r) return;
      var gd = S.Guide && S.Guide[rid];
      var misText = (S.R && typeof S.R.missionPlain === 'function') ? S.R.missionPlain(rid) : r.mission;
      lines.push('### ' + r.name + (r.status ? '（狀態角色：可隱藏／暴露切換）' : '（常駐角色：開局公開）'));
      lines.push('- **機密任務（特工／絕密任務目標）**：' + misText);
      (r.skills || []).forEach(function (sk) {
        var tagStr = sk.tag && TAG_ZH[sk.tag] ? ' ' + TAG_ZH[sk.tag] : '';
        lines.push('- **技能【' + sk.name + '】**' + tagStr + '：' + sk.text);
      });
      if (gd && gd.play) {
        lines.push('- **實戰定位參考**：' + gd.line + '（' + gd.play + '）');
      }
    });
    return lines.join('\n');
  }

  function buildMatchOverview(rec) {
    var players = rec.players || [];
    var me = players.find(function (p) { return p.seat === rec.humanSeat; });
    var outZh = rec.outcome === 'win' ? '勝利' : (rec.outcome === 'tie' ? '平手' : '落敗');
    var ring = players.map(function (p) { return '#' + (p.seat + 1) + ' ' + p.name; });
    var ringLine = ring.length ? (ring.join(' → ') + ' → ' + ring[0]) : '';
    var lines = [
      '',
      '## 三、本局總覽與全場真相（上帝視角）',
      '- **對局時間**：' + fmtTime(rec.ts) + '｜**總回合數**：' + (rec.turns || 0) + ' 回合',
      '- **座位順序與預設傳遞流向（往右）**：`' + ringLine + '`（帶有 `⇄` 往左傳時則完全反向）。',
      '- **我方座位**：' + (me ? (me.name + '（座位 #' + (me.seat + 1) + '，真實陣營：【' + CAMP_ZH[me.identity] + '】' + (me.roleName ? '，角色：【' + me.roleName + '】' : '') + (me.coveredRoleName ? '，絕密任務角色：【' + me.coveredRoleName + '】' : '') + '）') : '座位 #1'),
      '- **對局結果**：我方 **' + outZh + '** — ' + ((rec.result && rec.result.text) || ''),
      '',
      '| 座位 | 玩家 | 勝負 | 真實陣營 | 角色 | 機密／絕密任務 | 最終狀態 | 紅/藍/雙/假 | 用牌 | 擊殺 |',
      '| --- | --- | --- | --- | --- | --- | --- | --- | ---: | ---: |'
    ];
    players.forEach(function (p) {
      var c = p.counts || {};
      var who = p.seat === rec.humanSeat ? ('**' + p.name + '（我）**') : p.name;
      var mis = (p.identity === 'te' || p.role === 'xiangshui') ? (p.mission || '無') : '—';
      if (p.coveredRoleName) mis = '絕密(' + p.coveredRoleName + ')：' + mis;
      lines.push('| #' + (p.seat + 1) + ' | ' + who + ' | ' + (p.won ? '🏆勝' : '敗') + ' | ' + CAMP_ZH[p.identity] + ' | ' +
        (p.roleName || '無') + ' | ' + mis + ' | ' + (p.alive ? '存活' : '死亡') + ' | ' +
        (c.red || 0) + '/' + (c.blue || 0) + '/' + (c.dual || 0) + '/' + (c.black || 0) + ' | ' +
        (p.used || 0) + ' | ' + (p.kills || 0) + ' |');
    });
    if (rec.note && rec.note.trim()) {
      lines.push('', '- **我方自記復盤備註**：' + rec.note.trim());
    }
    return lines.join('\n');
  }

  function buildExposureBlock(rec) {
    var exp = rec.exposure || [];
    if (!exp.length) return '';
    var lines = [
      '',
      '## 四、身分暴露軌跡（各回合場上對手 AI 對我的真實懷疑度）',
      '> 說明：此數據來自對局中其他存活 AI 的即時貝氏陣營推論模型（不作弊，僅用公開線索）。因多人局開局時對手本就知道多數人非同隊，**T0 敵方初始基準識破度約 67%～80% 屬正常先驗起點**，請重點觀察各回合的**上升變化量**與 `🔥暴露尖峰`（單回合暴增 ≥10%）。',
      '',
      '| 回合 | 敵方平均識破度 | 變化 | 隊友平均信任度 | 我方該回合主要公開動作 |',
      '| ---: | ---: | ---: | ---: | --- |'
    ];
    exp.forEach(function (pt) {
      var deltaStr = pt.deltaFoe > 0 ? ('+' + pt.deltaFoe + '%' + (pt.spike ? ' 🔥' : '')) : (pt.deltaFoe + '%');
      var allyStr = pt.allyTrustPct != null ? (pt.allyTrustPct + '%') : '—（無隊友）';
      var trig = (pt.triggers && pt.triggers.length) ? pt.triggers.join('；') : '—';
      lines.push('| T' + pt.turn + ' | ' + pt.foeDetectPct + '% | ' + deltaStr + ' | ' + allyStr + ' | ' + trig + ' |');
    });
    return lines.join('\n');
  }

  function buildDecisionsBlock(rec) {
    var decs = (rec.decisions || []).filter(function (d) { return d && !d.trivial; });
    if (!decs.length) return '';
    var players = rec.players || [];
    var meP = players.find(function (x) { return x.seat === rec.humanSeat; });
    var isTe = !!(meP && meP.identity === 'te');
    var nameOf = function (s) {
      var p = players.find(function (x) { return x.seat === +s; });
      return p ? p.name : ('#' + (+s + 1));
    };
    var COL_ZH = { red: '紅', blue: '藍', black: '假', dual: '雙' };

    var evalDecs = decs.filter(function (d) { return d.expertText != null; });
    var agreed = evalDecs.filter(function (d) { return d.agreed; }).length;
    var agreePct = evalDecs.length ? Math.round((agreed / evalDecs.length) * 100) : 100;
    var keyCnt = decs.filter(function (d) { return d.severity === 'key' || d.severity === 'blunder'; }).length;

    var lines = [
      '',
      '## 五、我方所有非瑣碎決策 vs 專家 AI 建議（共 ' + decs.length + ' 手｜一致率 ' + agreePct + '%｜關鍵分歧 ' + keyCnt + ' 手）',
      '> 說明：「專家 AI 建議」是在**與我當時完全相同的合法可見資訊**下算出來的（不偷看暗牌／身分）；各對手隊友％為引擎獨立貝氏評分（未必歸一化到 100%）。「上帝視角結果」是事後揭曉的實際牌面與接收者真相。',
      ''
    ];

    decs.forEach(function (d, i) {
      var tag = d.severity === 'blunder' ? '🚨高危失誤' : (d.severity === 'key' ? '⚠️關鍵分歧' : (d.agreed ? '✅與專家一致' : '💡風格差異'));
      lines.push('### 決策 #' + (i + 1) + '（T' + d.turn + '・' + (d.phaseZh || d.reqType) + '）— ' + tag);
      if (d.boardLine) lines.push('- **當下全場簡要盤面**：' + d.boardLine);
      if (d.triggerText) lines.push('- **觸發情境**：' + d.triggerText);
      lines.push('- **我當下手牌**：' + fmtHand(d.hand, true));
      lines.push('- **我當下情報區**：' + fmtIntelSummary(d.intel));
      if (d.optionsText) lines.push('- **當下可選項明細**：' + d.optionsText);
      if (d.transit) {
        var tVis = d.transit.faceUp || d.transit.seenHuman
          ? ('可見：' + fmtCard(d.transit.cardId, true))
          : (d.transit.knownHuman
            ? ('當時已知顏色：' + (COL_ZH[d.transit.knownHuman] || d.transit.knownHuman) + '色（上帝真相：' + fmtCard(d.transit.cardId, true) + '）')
            : ('當時面朝下未知（上帝真相：' + fmtCard(d.transit.cardId, true) + '）'));
        var holderStr = d.transit.holder != null ? ('｜目前在 ' + nameOf(d.transit.holder) + ' 面前') : '';
        lines.push('- **場上傳遞中情報**：由 ' + nameOf(d.transit.sender) + ' 傳出（' + ((S.MODE_TEXT && S.MODE_TEXT[d.transit.mode]) || d.transit.mode) + (d.transit.mode !== 'zhi' ? (d.transit.dir === -1 ? '・往左⇄' : '・往右') : '') + '）' + holderStr + '｜' + tVis);
      }
      if (!isTe && d.expertBelief && Object.keys(d.expertBelief).length) {
        var belStr = Object.keys(d.expertBelief).map(function (s) { return nameOf(s) + ':' + d.expertBelief[s] + '%隊友'; }).join('、');
        lines.push('- **當時純公開線索推論（不作弊）**：' + belStr);
      }
      lines.push('- **我的選擇**：' + d.humanText);
      if (d.expertText != null) lines.push('- **專家 AI 建議**：' + d.expertText);
      if (d.hint && !d.agreed) lines.push('- **系統分歧標記**：' + d.hint);
      if (d.godOutcome) lines.push('- **上帝視角事後結果**：' + d.godOutcome + (d.godTag ? '【' + d.godTag + '】' : ''));
      lines.push('');
    });
    return lines.join('\n');
  }

  function buildTimelineBlock(rec) {
    var steps = rec.steps || [];
    if (!steps.length) return '';
    var players = rec.players || [];
    var hs = rec.humanSeat;
    var lines = [
      '',
      '## 六、完整對局逐動軌跡（上帝視角真相＋每回合關鍵盤面）',
      '> 開局先列出全場起手 2 張牌（上帝視角），每回合開頭列出我方手牌與全場情報數，所有暗傳密電／直達／試探／抽牌均已標出真實牌面。',
      ''
    ];
    // 列出 T0 全場開局起手牌（上帝視角）
    var firstSnap = steps[0] && steps[0].snap && steps[0].snap.players;
    if (firstSnap && firstSnap.length) {
      lines.push('### 開局 T0 全場起手手牌（上帝視角）');
      firstSnap.forEach(function (sp) {
        var pInfo = players.find(function (x) { return x.seat === sp.s; });
        var nm = pInfo ? ('#' + (pInfo.seat + 1) + ' ' + pInfo.name + (pInfo.seat === hs ? '（我）' : '') + '（' + CAMP_ZH[pInfo.identity] + (pInfo.roleName ? '・' + pInfo.roleName : '') + '）') : ('#' + (sp.s + 1));
        lines.push('- ' + nm + '：' + fmtHand(sp.hand, false));
      });
      lines.push('');
    }

    var curTurn = -1;
    steps.forEach(function (st) {
      if (st.type === 'turnStart' && st.turn !== curTurn) {
        curTurn = st.turn;
        var meSnap = st.snap && st.snap.players ? st.snap.players.find(function (x) { return x.s === hs; }) : null;
        var boardSum = (st.snap && st.snap.players || []).map(function (sp) {
          var pInfo = players.find(function (x) { return x.seat === sp.s; });
          var nm = pInfo ? pInfo.name : ('#' + (sp.s + 1));
          return nm + (sp.alive ? ('[手' + sp.hand.length + '/' + fmtIntelSummary(sp.intel) + ']') : '[亡]');
        }).join('｜');
        lines.push('### 第 ' + curTurn + ' 回合（' + st.god.replace(/^第 \d+ 回合開始：/, '') + '）');
        lines.push('- 盤面狀態：' + boardSum);
        if (meSnap && meSnap.alive) lines.push('- 我方手牌：' + fmtHand(meSnap.hand, false));
        return;
      }
      var marker = st.actor === hs ? '**[我]** ' : '';
      var text = st.god !== st.pub ? (st.pub + ' 〔上帝真相：' + st.god + '〕') : st.god;
      lines.push('- `#' + st.i + '` ' + marker + text);
    });
    return lines.join('\n');
  }

  function buildCoachingInstructions(rec) {
    var me = (rec.players || []).find(function (p) { return p.seat === rec.humanSeat; });
    var myDesc = me ? (me.name + '（陣營：' + CAMP_ZH[me.identity] + (me.roleName ? '，角色：' + me.roleName : '') + '）') : '玩家';
    return [
      '# 《風聲再臨》實戰牌局深度復盤請求',
      '',
      '你現在是一位頂尖的《風聲再臨》桌遊策略教練。我剛剛完成了一局單機對戰，我是 **' + myDesc + '**。',
      '這份文件包含：**完整精確遊戲規則、全 15 張功能牌定義、本局所有登場角色技能與機密任務、對手 AI 對我的身分懷疑度軌跡、我每一步與專家 AI 的決策對照（含當下全場盤面與可選項）、以及完整上帝視角逐動牌譜**。',
      '',
      '## 請嚴格遵守以下復盤原則',
      '1. **嚴禁腦補規則**：所有分析必須 100% 符合下方「一、遊戲完整規則書」與「二、本局登場角色」，絕不可混用三國殺、狼人殺或其他版本桌遊規則。',
      '2. **嚴格區分「當時視角決策論」與「上帝視角結果論」**：評論我的每一步時，請先看「當時我能看到的公開資訊與手牌」來評價這步決策合不合理，再對照「上帝視角真相」說明資訊差或讀牌盲點；不要單純事後諸葛。',
      '3. **引用具體回合與手牌**：每一條建議都要點出確切的回合編號（例如 `T4`、`決策 #7`）與我當時手上的具體牌名。',
      '',
      '## 請依以下 6 個架構輸出你的教練報告（使用繁體中文）',
      '1. **本局一句話總評與勝負轉折點**：這局最關鍵的 2～3 個勝負分水嶺在哪裡？',
      '2. **關鍵失誤與最優解拆解（Top 3～5 手）**：挑出我最值得檢討的決策（特別留意標記 `🚨` / `⚠️` 或導致資敵／誤傷隊友／錯失擊殺與宣勝的手數），比較「我當下的選擇」與「專家 AI／更優路線」的風險期望值。',
      '3. **身分隱藏與讀牌推理診斷**：對照「四、身分暴露軌跡」，指出我是第幾回合、哪一張牌讓敵方識破度飆升？以及場上有哪些明顯的公開行為線索可以讓我更早認出隊友／敵人／特工？',
      '4. **情報傳遞與手牌管理評價**：評價我的真假情報傳遞策略（密電／文本／直達與轉向選擇）、響應牌（識破／截獲／調虎離山／轉移／鎖定）保留時機，以及是否有過度消耗手牌或給對手送牌的問題。',
      '5. **角色技能與機密任務節奏**：若本局有角色牌，檢討我對自身角色技能（及狀態翻蓋時機）與本局其他關鍵角色威脅（如特工搶勝、補刀角）的應對是否到位。',
      '6. **下一局立刻就能變強的 3 條實戰守則**：給我 3 條簡短、具體、下一局馬上能套用的檢查清單。',
      '',
      '---',
      ''
    ].join('\n');
  }

  S.PromptExport = {
    buildMarkdown: function (rec) {
      if (!rec) return '';
      return [
        buildCoachingInstructions(rec),
        buildRulesBlock(rec),
        buildRolesBlock(rec),
        buildMatchOverview(rec),
        buildExposureBlock(rec),
        buildDecisionsBlock(rec),
        buildTimelineBlock(rec)
      ].filter(Boolean).join('\n');
    },
    buildSingleJson: function (rec) {
      return JSON.stringify({
        app: 'fengsheng-zailin',
        schema: 'match-history-v1',
        exportedAt: new Date().toISOString(),
        match: rec
      }, null, 2);
    }
  };
})(FS);
