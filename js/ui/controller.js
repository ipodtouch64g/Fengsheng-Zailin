// 風聲再臨 單機同人版：對局紀錄、引擎事件處理（UI.ev）、結算畫面、玩家操作流程與自動縮字。
var FS = globalThis.FS || (globalThis.FS = {});
(function (S) {
  'use strict';
  var UI = S.UI, V = window.FSView, U = UI._;
  var $ = U.$, el = U.el, esc = U.esc, sleep = U.sleep, N = U.N, colorWord = U.colorWord,
    center = U.center, tagName = U.tagName, LINECOL = U.LINECOL, secretFor = U.secretFor, useObj = U.useObj,
    seatCenter = U.seatCenter, photoIdx = U.photoIdx, cardVoice = U.cardVoice, midPt = U.midPt,
    pileBump = U.pileBump, fullImg = U.fullImg, variantBox = U.variantBox;

  // ---------- 引擎事件 ----------
  UI.onEvent = function (type, d, g) {
    if (g !== UI.game) return new Promise(function () {});   // 已經離開的那一局：停在這裡
    var h = UI.ev[type];
    return h ? h(d, g) : null;
  };
  UI.ev = {
    log: function (d) { UI.addLog(d); },
    start: async function (d, g) {
      UI.renderAll();
      if (!UI.tut || UI.tut.L.free) await UI.showIdentity(g.players[UI.me].identity, true);   // 教學關由說明框講身分（畢業考照一般牌局）
    },
    phase: function () { UI.renderPhase(); },
    turnStart: async function (d, g) {
      UI.clearPlayed(); UI.clearPath(); UI.clearTemp(); UI.renderAll(); UI.layoutSeats();
      UI.prompt(d.seat === UI.me ? '輪到你了' : N(d.seat) + ' 的回合', d.seat === UI.me);
      await UI.d(0.4);
    },
    turnEnd: function () { UI.renderAll(); },
    reshuffle: async function () {
      pileBump('deck');
      await UI.flyGroup(midPt(), midPt(), 4, null, { k0: 0.95, k1: 0.95, gap: 20, ms: 200, fadeIn: true, linger: 500 });   // 棄牌堆蓋起來洗成新牌庫：桌心一疊牌背
      UI.renderDeck(); await UI.toast('牌庫抽完，棄牌堆洗勻成為新牌庫', 1.2);
    },
    draw: async function (d, g) {
      UI.renderFrames(); UI.renderDeck();
      // 牌背從中央牌庫飛到抽牌的人（自己＝手牌區），落下才顯示新手牌；每次都標「抽 N 張」
      pileBump('deck');
      await UI.flyGroup(midPt(), seatCenter(d.seat), d.n, null, { k0: 0.95, k1: d.seat === UI.me ? 1.1 : 0.55, fadeIn: true });   // 牌背在桌心淡入，再飛到抽牌的人
      if (d.seat === UI.me) UI.renderHand(d.cards.map(function (c) { return c.id; }));
      UI.float(d.seat, '抽 ' + d.n + ' 張', 'green');
      await UI.d(0.3);
    },
    discard: async function (d, g) {
      var n = d.cards.length, hc = d.seat === UI.me ? document.querySelector('#hand .card[data-cid="' + d.cards[0].id + '"]') : null;
      var from = hc ? center(hc) : seatCenter(d.seat);
      UI.pileHold = n; UI.renderAll();
      var box = UI.addPlayedCards(d.cards, (d.seat === UI.me ? '你' : esc(N(d.seat))) + ' 棄 <b>' + n + '</b> 張・明牌' + (DISC_WHY[d.why] ? '（' + DISC_WHY[d.why] + '）' : ''));
      box.classList.add('discbox'); box.style.visibility = 'hidden';
      var bc = center(box.querySelector('div'));
      await UI.flyGroup(from, bc, n, d.cards, { k0: hc ? 1.2 : 0.55, k1: 1.27, gap: 118 });
      box.style.visibility = '';
      UI.float(d.seat, '棄 ' + n + ' 張', 'gold');
      await UI.slow(0.8);   // 看清楚棄了哪幾張
      UI.pileHold = 0; UI.renderDeck(); pileBump('disc');
      var fo = Math.round(600 * UI.pace());   // 牌局繼續；棄掉的牌在桌心再停一下才淡出
      setTimeout(function () { box.style.transition = 'opacity ' + fo + 'ms ease'; box.style.opacity = '0'; setTimeout(function () { if (box.parentNode) box.parentNode.removeChild(box); }, fo + 40); }, Math.round(1200 * UI.pace()));
    },
    wait: async function (d, g) {
      var p = g.players[d.seat], t = d.req.type;
      if (p.human) return;
      if (t === 'main' || t === 'arrive') { UI.prompt('等待 ' + p.name + (t === 'arrive' ? ' 決定是否接收情報' : ' 行動')); await UI.think(1); }
      else if (t === 'intel') await UI.think(0.3);
      else if (t === 'choose' || t === 'pick' || t === 'discard') { UI.prompt('等待 ' + p.name + ' 選擇'); await UI.think(0.6); }
      else if (t === 'role') await UI.think(0.15);
      else if (t === 'opt' && d.req.step === 'use') { if (p.rolePublic) await UI.think(0.3); }   // 「要不要發動」：面朝下的角色不顯示，免得洩漏
      else if (t === 'opt' || t === 'seat' || t === 'cards' || t === 'pickIntel') { UI.prompt('等待 ' + p.name + ' 選擇'); await UI.think(0.5); }
    },
    use: async function (d, g) {
      var e = d.entry, obj = useObj(e, g), nm = e.alt === 'kaowen' ? '拷問' : e.alt === 'jinji' ? '緊急下達' : S.NAMES[e.name], col = LINECOL[e.name] || '#e9f1ff';
      if (!d.response) UI.clearPlayed();
      cardVoice(e);
      var hasT1 = obj && obj.seat != null && obj.seat !== e.user;
      var hasT2 = obj && obj.seat2 != null && obj.seat2 !== e.user;
      var who = hasT1 ? ' → ' + N(obj.seat) + (hasT2 ? '、' + N(obj.seat2) : '') : (obj && obj.transit ? ' → 傳遞中的情報' : '');
      var cap = N(e.user) + who + (d.response ? '（響應）' : '');
      var box = UI.addPlayedCards([e.card], cap, secretFor(e));
      UI.playedMap[e.id] = box.querySelector('.card');
      UI.prompt(esc(g.useText(e)));
      await UI.flyCardIn(box, e.user, e.card, secretFor(e));   // 從出牌的人那裡慢慢打出來（使用者 2026-11-24）
      if (obj && obj.transit) { var x = $('transit'); if (x) UI.drawLine(e.id, e.user, center(x), nm, col); }
      else {
        if (hasT1) UI.drawLine(e.id, e.user, obj.seat, nm, col);
        if (hasT2) UI.drawLine(e.id + ':2', e.user, obj.seat2, nm, col);
      }
      UI.cu[e.id] = { from: e.user, to: hasT1 ? obj.seat : null, to2: hasT2 ? obj.seat2 : null, name: nm, col: col };
      if (e.name === 'mimi' && !e.alt) {   // 暗號是喊出來的，大家都聽得到。使用者 2026-11-27：秘密下達和暗號不要同時出現——先喊牌名，喊完停一拍，喊話框和暗號語音再一起出來
        await UI.voiceIdle(2000); await sleep(Math.round(250 * UI.pace()));
        UI.saySet(e.user, '「' + S.CODES[e.arg] + '！」'); UI.voice(e.user, [S.VOICE_KEY[S.CODES[e.arg]]]);
      }
      UI.renderFrames(); if (e.user === UI.me) UI.renderHand();
      await UI.slow(d.response ? 1.2 : 1.0);   // 落下後停一下，看得清楚是誰對誰出了什麼
      if (e.alt) await UI.skillIntro(e.user, e.alt);   // 拷問、機敏、緊急下達：用卡牌發動的技能
    },
    negate: async function (d) {
      var c = UI.playedMap[d.entry.id]; if (c) c.classList.add('x-void');
      var l = UI.lineMap[d.entry.id]; if (l) l.g.setAttribute('opacity', '.3');
      var l2 = UI.lineMap[d.entry.id + ':2']; if (l2) l2.g.setAttribute('opacity', '.3');
      delete UI.cu[d.entry.id]; UI.renderFrames();
      UI.float(d.entry.user, '被識破', 'red');
      await UI.slow(0.6);   // 那張牌慢慢變灰、蓋上「無效」
      await UI.keyFx('<span class="tl">識破</span>　' + N(d.by.user) + ' 識破了 ' + N(d.entry.user) + ' 的' + S.label(d.entry.card) + '<br><span class="sub">這張牌沒有效果</span>', 1.5);
    },
    retarget: async function (d) {
      var e = d.entry;
      var rNm = e.alt === 'kaowen' ? '拷問' : S.NAMES[e.name];
      if (e.target !== e.user) UI.drawLine(e.id, e.user, e.target, rNm, '#c58bff');
      if (UI.cu[e.id]) { UI.cu[e.id].to = e.target !== e.user ? e.target : null; UI.cu[e.id].col = '#c58bff'; UI.renderFrames(); }
      UI.float(d.to, '離間：目標改成他', 'red');
      await UI.keyFx('<span class="tl">離間</span>　' + (e.alt === 'kaowen' ? '【拷問】' : S.label(e.card)) + '的目標從 ' + N(d.from) + ' 改成 ' + N(d.to), 1.5);
    },
    // 連鎖結算：輪到哪一張就讓它發亮、其他變暗，一張一張來（使用者 2026-11-24：慢慢結算）
    resolving: async function (d) {
      var c = UI.playedMap[d.entry.id]; if (!c) return;
      Array.prototype.forEach.call($('played').querySelectorAll('.card'), function (x) { x.classList.toggle('rs-now', x === c); x.classList.toggle('rs-dim', x !== c); });
      await UI.slow(0.75);
    },
    used: async function (d) {
      var c = UI.playedMap[d.entry.id];
      Array.prototype.forEach.call($('played').querySelectorAll('.card'), function (x) { x.classList.remove('rs-now', 'rs-dim'); });
      if (c && !d.entry.negated) c.classList.add('x-done');
      if (!d.entry.negated && d.entry.target === UI.me) UI.revealPlayed(d.entry);   // 保險：結算完一定翻開（被識破的就一直蓋著）
      delete UI.cu[d.entry.id];
      UI.renderAll();
      if (!d.response) { await UI.d(0.2); UI.clearPlayed(); }
    },
    lock: async function (d) { UI.renderFrames(); await UI.keyFx('<span class="tl">鎖定</span>　' + N(d.seat) + ' 被鎖定<br><span class="sub">這回合傳到他面前的情報，他不能拒收</span>', 1.4); },
    announce: async function (d) {
      UI.clearPlayed(); UI.renderAll();
      UI.prompt(N(d.seat) + ' 宣言傳出情報');
      await UI.d(0.6);
    },
    send: async function (d, g) {
      UI.clearPlayed(); UI.clearPath(); UI.tags = {}; UI.renderAll();
      UI.removeTransit(); UI.refreshTransit();
      var t = g.transit, how = S.MODE_TEXT[t.mode] + (t.mode === 'zhi' ? '給 ' + N(t.target) : (t.dir === 1 ? '，往右手邊傳' : '，往左手邊傳'));
      UI.voice(d.seat, [S.VOICE_KEY[t.mode]]);   // 傳出時喊傳法
      UI.prompt(N(d.seat) + ' 以' + how);
      await UI.d(0.6);
    },
    arrive: async function (d, g) {
      UI.clearPlayed();
      var note = UI.pathNote; UI.pathNote = null;
      UI.pathSeg(d.seat, note || S.MODE_TEXT[g.transit.mode], note ? '#ff8a3c' : null);
      UI.refreshTransit(d.seat); UI.renderFrames(); UI.renderPhase();
      UI.prompt('情報傳到 ' + N(d.seat) + ' 面前' + (d.forced ? '（不能拒收）' : ''));
      await UI.d(0.55);
    },
    reject: async function (d) { UI.setTag(d.seat, '已拒收', 'no'); await UI.d(0.55); },   // 框上已經有「已拒收」標籤，不再飄字
    accept: async function (d) { UI.setTag(d.seat, d.forced ? '強制接收' : '已接收', d.forced ? 'gold' : 'yes'); UI.renderPhase(); await UI.d(0.5); },
    intercept: async function (d) {
      UI.pathNote = d.sk === 'jieshang' ? '截上截' : '截獲'; UI.setTag(d.from, '被截獲', 'no'); UI.float(d.by, d.sk === 'jieshang' ? '截上截！' : '截獲！', 'gold');
      await UI.keyFx(d.sk === 'jieshang' ? '<span class="tl">截上截</span>　' + N(d.by) + ' 搶下 ' + N(d.from) + ' 要接收的情報<br><span class="sub">改由 ' + N(d.by) + ' 直接成功接收</span>'
        : '<span class="tl">截獲</span>　' + N(d.by) + ' 把 ' + N(d.from) + ' 面前的情報搶到自己面前<br><span class="sub">' + N(d.from) + ' 收不到了；' + N(d.by) + ' 還可以選擇接收或拒收</span>', 1.7);
    },
    divert: async function (d, g) {
      UI.pathNote = '調虎離山'; UI.setTag(d.seat, '被調開', 'no'); UI.tempMark(d.seat, 'tiger', '調'); UI.float(d.seat, '接收被取消', 'red');
      var t = g.transit;
      await UI.keyFx('<span class="tl">調虎離山</span>　' + N(d.by) + ' 讓 ' + N(d.seat) + ' 的接收取消<br><span class="sub">情報' + (t && t.mode === 'zhi' ? '回到傳出者 ' + N(t.sender) : '繼續往下傳') + '</span>', 1.7);
    },
    transfer: async function (d) {
      UI.pathNote = d.sk === 'liangjian' ? '亮劍' : '轉移'; UI.setTag(d.by, d.sk === 'liangjian' ? '亮劍' : '轉移', 'no'); UI.float(d.to, '被指定接收', 'red');
      await UI.keyFx(d.sk === 'liangjian' ? '<span class="tl">亮劍</span>　' + N(d.by) + ' 把翻開的情報傳給 ' + N(d.to) + '<br><span class="sub">' + N(d.to) + ' 直接接收，不能拒收</span>'
        : '<span class="tl">轉移</span>　' + N(d.by) + ' 把情報交給 ' + N(d.to) + '<br><span class="sub">' + N(d.to) + ' 必須接收（不能拒收）</span>', 1.7);
    },
    'return': async function (d) {
      UI.clearPlayed();
      UI.pathSeg(d.seat, '傳回', '#ffd76a');
      UI.refreshTransit(d.seat); UI.renderFrames();
      UI.prompt('情報傳回傳出者 ' + N(d.seat) + '，他必須接收');
      await UI.d(0.6);
    },
    swap: async function (d, g) {
      UI.refreshTransit();
      UI.addPlayedCards([d.old], '被換下的原情報');
      await UI.toast('<span class="tl">調包</span>　' + N(d.by) + ' 把情報換成 ' + S.cardText(d.card) + '，由 ' + N(d.sender) + ' 以文本重新傳遞', 1.8);
    },
    resend: async function (d, g) { UI.voice(d.seat, [S.VOICE_KEY.wen]); UI.clearPlayed(); UI.clearPath(); UI.tags = {}; UI.renderFrames(); UI.refreshTransit(d.seat); await UI.d(0.4); },
    peek: async function (d, g) {
      if (d.seat !== UI.me) { UI.float(d.seat, '檢視情報', 'gold'); await UI.d(0.4); return; }
      UI.refreshTransit();
      // 破譯：直接跳出面板，顯示這份情報的整張牌（只有自己看得到）
      var t = g.transit, from = t ? N(t.sender) + ' 的' + S.MODE_TEXT[t.mode] : '傳遞中的情報';
      await UI.gridPick((d.why || '破譯') + '：' + from, [{ card: d.card, size: 'big', pick: false, cap: S.cardText(d.card) }],
        [{ label: '知道了', cls: 'primary', value: true }], '這份情報是 ' + colorWord(d.card.color) + (d.card.lock ? '・有加密標記' : '') + '。只有你看得到。');
    },
    receive: async function (d, g) {
      UI.clearPlayed(); UI.removeTransit();
      // 收到的情報在牌桌中央大張顯示，再縮小飛進接收者的情報區（實體 translate3d 合成，避免 CSS 變數在 Safari 瞬移）
      var tb = center($('table')), big = el('div', 'recv-big ' + d.card.color), inner = el('div', 'rb-inner');
      inner.appendChild(UI.cardEl(d.card, 'big'));
      inner.appendChild(el('div', 'rb-cap', '<b>' + esc(N(d.seat)) + '</b> 成功接收' + (d.ctx && d.ctx.why ? '（' + esc(d.ctx.why) + '）' : '') + '<br>' +
        { red: '<span class="hl-r">紅色情報</span>', blue: '<span class="hl-b">藍色情報</span>', black: '<span class="hl-k">假情報</span>', dual: '<span class="hl-g">雙色情報</span>' }[d.card.color] + (d.card.lock ? '・加密' : '')));
      big.appendChild(inner);
      big.style.transform = 'translate3d(' + tb.x + 'px,' + tb.y + 'px,0) translate(-50%,-50%) scale(1)';
      $('fx').appendChild(big);
      await UI.d(1.4);
      var fr = UI.frames[d.seat], c = center((fr._e && fr._e.stats) || fr.querySelector('.stats'));
      big.style.transform = 'translate3d(' + c.x + 'px,' + c.y + 'px,0) translate(-50%,-50%) scale(.18)';
      big.style.opacity = '0';
      await sleep(Math.round(360 * Math.max(0.05, UI.fx)));
      if (big.parentNode) big.parentNode.removeChild(big);
      UI.renderAll();
      var nc = UI.frames[d.seat].querySelector('.chip[data-cid="' + d.card.id + '"]'); if (nc) nc.classList.add('new');
      await UI.d(0.4);   // 中央已經大張顯示收到什麼，不再飄字
    },
    transitEnd: function () { UI.removeTransit(); UI.clearPath(); UI.tags = {}; UI.renderAll(); },
    burn: async function (d) {   // 燒掉的情報是明牌進棄牌堆
      UI.pileHold = 1; UI.renderFrames(); UI.renderDeck();
      UI.float(d.seat, d.card && d.card.color !== 'black' ? '情報被燒毀' : '假情報被燒毀', 'gold');
      await UI.flyGroup(seatCenter(d.seat), midPt(), 1, d.card ? [d.card] : null, { k0: 0.6, k1: 1.2, linger: 700 });   // 燒掉的情報飛到桌心，停一下淡出
      pileBump('disc');
      UI.pileHold = 0; UI.renderDeck();
      await UI.d(0.3);
    },
    say: async function (d) { UI.saySet(d.seat, '「' + d.phrase + '」'); UI.voice(d.seat, [S.VOICE_KEY[d.phrase]]); await UI.d(1.0); },
    take: async function (d) {
      UI.feedMove('take', d.to, d.from, d.cards, d.to === UI.me || d.from === UI.me);
      await UI.flyBacks(d.from, d.to, d.cards.length);
      UI.renderAll(); await UI.slow(0.2);
    },
    roles: async function (d, g) {
      UI.renderAll(); UI.layoutSeats(true);
      if (UI.preloadMatchArt) UI.preloadMatchArt(g);
      var p = g.players[UI.me], r = p.role && S.RoleById[p.role];
      var cover = g.players.filter(function (q) { return q.seat !== UI.me && !q.rolePublic; }).map(function (q) { return q.name; });
      if (r) await UI.toast('<span class="tl">角色就位</span>　你的角色是 <b>' + r.name + '</b>' + (p.hidden ? '（面朝下：其他人看不到）' : '') +
        (cover.length ? '<br><span class="sub">角色面朝下的玩家：' + cover.join('、') + '</span>' : '') + '<br><span class="sub">滑鼠停在頭像上（手機長按）可以看角色技能</span>', 2.6);
    },
    flip: async function (d, g) {
      UI.renderFrames();
      UI.feed(d.seat, d.hidden ? UI.who(d.seat) + ' 把角色蓋回去' + (d.sk ? '（' + UI.skName(d.sk) + '）' : '') : UI.who(d.seat) + ' 翻開角色' + (d.sk ? '，發動' + UI.skName(d.sk) : ''), 'flip', d.sk ? d.seat + ':' + d.sk : null);
      var popped = d.sk ? UI.skillPop(d.seat, d.sk) : false;
      await UI.slow(popped ? 0.9 : 0.6); if (d.sk) await UI.skillIntro(d.seat, d.sk);
    },
    skillUse: async function (d) { UI.feed(d.seat, UI.who(d.seat) + ' 發動' + UI.skName(d.sk), '', d.seat + ':' + d.sk); await UI.slow(UI.skillPop(d.seat, d.sk) ? 0.9 : 0.3); await UI.skillIntro(d.seat, d.sk); },
    skill: async function (d) { UI.renderAll(); UI.feed(d.seat, UI.who(d.seat) + ' 發動' + UI.skName(d.sk), '', d.seat + ':' + d.sk); await UI.slow(UI.skillPop(d.seat, d.sk) ? 0.9 : 0.3); await UI.skillIntro(d.seat, d.sk); },
    skillNote: async function (d) {
      if (d.say) UI.saySet(d.seat, d.say);
      UI.feed(d.seat, UI.who(d.seat) + ' ' + UI.skName(d.sk) + (d.text ? '：' + esc(String(d.text).replace(/^[^：]*：/, '')) : ''), '', d.seat + ':' + d.sk);
      await UI.slow(UI.skillPop(d.seat, d.sk) ? 0.9 : 0.5); await UI.skillIntro(d.seat, d.sk);
    },
    skillDone: function () { UI.renderAll(); },
    flipIntel: async function (d) { UI.refreshTransit(); UI.float(d.by, '翻開情報', 'gold'); await UI.toast('<span class="tl">情報被翻開</span>　' + S.cardText(d.card), 1.4); },
    identity: async function (d) { UI.renderFrames(); await UI.toast('<span class="tl">翻開身分</span>　' + N(d.seat) + ' 是 <b>' + S.CAMP[d.identity] + '</b>' + (d.why ? '（' + d.why + '）' : ''), 1.8); },
    show: async function (d) { UI.addPlayedCards(d.cards, N(d.seat) + ' 展示'); await UI.d(0.8); },
    gain: async function (d) { UI.feed(d.seat, UI.who(d.seat) + ' 拿到' + d.cards.map(S.label).join('、') + (d.why ? '（' + esc(d.why) + '）' : ''), 'hand'); UI.renderAll(); await UI.slow(0.5); },
    give: async function (d) {
      UI.feedMove('give', d.from, d.to, d.cards, d.to === UI.me || d.from === UI.me);   // 只有自己給的、自己拿到的才看得到是哪張
      await UI.flyBacks(d.from, d.to, d.cards.length);
      UI.renderAll(); await UI.slow(0.2);
    },
    putTop: function () { UI.renderAll(); },
    mark: async function (d) {
      // 長期關係（仇敵、雇主）才留在框上；喬裝只到回合結束，還回去就拿掉
      if (d.kind === 'lent') UI.addClue(d.seat, d.text + '：' + N(d.by), 'mark', true);   // 播報在【喬裝】的 skillNote 已經寫了
      else if (d.kind === 'back') {
        UI.clues[d.seat] = (UI.clues[d.seat] || []).filter(function (c) { return c.text.indexOf('被喬裝') !== 0; });
        UI.feed(null, d.text.replace('已還回', '') + ' 還給 ' + UI.who(d.seat));
      } else if (d.kind === 'employer' || d.kind === 'nemesis') {   // 僱傭關係（主／僱）、危機關係（仇／敵）：兩人頭像都橫過鎖鏈（使用者 2026-11-26：像三國殺鐵索連環）
        UI.links = (UI.links || []).filter(function (l) { return !(l.kind === d.kind && l.a === d.by); });
        UI.links.push({ kind: d.kind, a: d.by, b: d.seat });
        UI.feed(d.by, UI.who(d.by) + ' 指定 ' + UI.who(d.seat) + (d.kind === 'employer' ? ' 為雇主（僱傭關係）' : ' 為仇敵（危機關係）'));
      } else { UI.addClue(d.seat, d.text + '：' + N(d.by), 'mark'); UI.feed(d.by, UI.who(d.by) + ' 指定 ' + UI.who(d.seat) + ' 為' + esc(d.text)); }
      UI.renderFrames(); await UI.d(0.3);
    },
    intelMove: function () { UI.renderAll(); },
    identView: async function (d) { if (d.seat === UI.me) await UI.toast('<span class="tl">' + d.why + '</span>　' + N(d.about) + ' 的身分是 <b>' + S.CAMP[d.identity] + '</b>', 2.4); },
    swapHand: async function (d) {
      UI.renderAll();
      if (d.from === UI.me || d.to === UI.me || d.dropped) await UI.toast('<span class="tl">公開文本</span>　' + N(d.from) + ' 換到 ' + N(d.to) + ' 的 ' + S.cardText(d.got) + (d.dropped ? '（也是公開文本，捨棄）' : ''), 1.7);
      else { UI.float(d.to, '手牌被換走一張', 'red'); await UI.d(0.6); }
    },
    learn: function (d) { if (d.seat === UI.me) { UI.guess[d.about] = d.identity; UI.renderFrames(); } },
    shitanResult: async function (d, g) {
      var e = d.entry, r = d.result, u = e.user, t = e.target;
      var act = r.type === 'say' ? '說「' + r.phrase + '」' : r.type === 'taken' ? '選擇被抽一張牌（不表態）' : r.type === 'draw' ? '抽了一張牌' : '棄了一張手牌';
      // 被試探的人一定要喊出來、全體都看得到（5 秒）；說暗語的版本已經在 say 事件喊過
      if (r.type !== 'say') UI.saySet(t, { taken: '「我選被抽一張牌」', draw: '「我抽一張牌」', discard: '「我棄一張手牌」' }[r.type]);
      if (u === UI.me) {   // 只有試探的人看得到牌面，所以只有他得到身分提示
        var cs = r.cands.map(function (k) { return S.CAMP[k]; }), sure = cs.length === 1;
        var hint = sure ? '他是 ' + cs[0] : (r.type === 'taken' ? '看不出來，' + cs.join('／') + ' 都有可能' : '他可能是 ' + cs.join('／'));
        var ems = r.type === 'taken' ? '' : '<div class="t-ems">' + r.cands.map(function (k) {
          return '<div class="t-em">' + UI.badge(k, 'tem') + '<span class="camp-' + k + '">' + S.CAMP[k] + '</span></div>';
        }).join('<div class="t-or">或</div>') + '</div>';
        if (r.type === 'taken') UI.addClue(t, '試探：不表態');
        else UI.addClue(t, sure ? '試探' : '試探：可能', sure ? 'sure' : '', false, r.cands);
        await UI.toast('<span class="tl">試探結果</span>　' + N(t) + ' ' + act + ems + '<span class="hint">→ ' + hint + '</span><br><span class="sub">已經記在他的玩家框上</span>', 3.4);
      } else if (t === UI.me) await UI.toast('<span class="tl">試探</span>　' + N(u) + ' 試探你：你依身分' + act, 1.6);
      else await UI.toast('<span class="tl">試探</span>　' + N(u) + ' 試探 ' + N(t) + '：' + N(t) + ' ' + act + '<br><span class="sub">牌面只有他們兩人看得到</span>', 2);
    },
    gongkaiResult: async function (d, g) {
      var c = d.card, v = c.v, hint = '';
      var other = g.camps.filter(function (k) { return k !== v.forced; });
      if (d.seat !== UI.me && g.camps.indexOf(v.forced) >= 0) {   // 牌面是公開的，所有人都能這樣推
        if (d.act !== v.act) {
          var is = other.length === 1 ? S.CAMP[other[0]] : '';
          hint = '他做了另一個動作 → 一定不是' + S.CAMP[v.forced] + (is ? '，所以是 ' + is : '');
          if (is) UI.addClue(d.seat, '文本', 'sure', false, [other[0]]); else UI.addClue(d.seat, '文本：不是' + S.CAMP[v.forced], 'sure');
          if (is && !(g.know[UI.me] && g.know[UI.me].ident[d.seat])) UI.guess[d.seat] = other[0];
        } else {
          hint = S.CAMP[v.forced] + '只能這樣做，其他身分也可以故意選這個動作 → 可能是' + S.CAMP[v.forced];
          UI.addClue(d.seat, '文本：可能', '', false, [v.forced]);
        }
      }
      await UI.toast('<span class="tl">公開文本</span>　' + N(d.seat) + ' 依身分執行：<b>' + S.ACT_TEXT[d.act] + '</b><br><span class="sub">' + S.variantLines(c).map(esc).join('　｜　') + '</span>' +
        (hint ? '<br><span class="hint">→ ' + hint + '</span>' : ''), 2.8);
    },
    // 試探開始結算（識破時機已過）：被試探的是你，桌上的牌翻開；抽棄版沒有對話框，先把牌上寫的給你看清楚再執行
    shitanOpen: async function (d) {
      var e = d.entry;
      if (e.target !== UI.me) return;
      UI.revealPlayed(e);
      var v = e.card.v;
      if (v && v.type !== 'say') {
        var me = UI.game.players[UI.me], mineDraw = me.identity === v.draw;
        await UI.keyFx('<span class="tl">' + N(e.user) + ' 對你使用的試探</span><div class="skilltext">' + variantBox(e.card, me.identity) + '</div>' +
          '<span class="hint">→ 你是' + S.CAMP[me.identity] + '，' + (mineDraw ? '抽一張牌' : '要棄一張手牌') + '</span>', 2.8);
      }
    },
    mimiResult: async function (d, g) {
      var e = d.entry, code = S.CODES[e.arg], col = colorWord(d.color), plain = { red: '紅色情報', blue: '藍色情報', black: '假情報' }[d.color];
      if (d.void) {   // 前面的暗號已經生效
        await UI.toast('<span class="tl">秘密下達</span>　' + N(e.user) + ' 喊的「' + code + '」沒有效果<br><span class="sub">前面的暗號已經生效，' + N(d.sender) + ' 照前面那個傳</span>', 2);
        return;
      }
      if (d.skillFirst) {   // 技能（緊急下達）優先：秘密下達照常判斷有效／無效，但不限制顏色
        if (e.user === UI.me && !d.has) { UI.addClue(d.sender, '暗號：無' + plain, '', true); await UI.gridPick('秘密下達：' + N(d.sender) + ' 的手牌', d.cards.map(function (c) { return { card: c, pick: false }; }), [{ label: '看完了', cls: 'primary', value: true }], '你喊「' + code + '」＝' + col + '：無效─觀看手牌（他沒有這種情報）。另外【緊急下達】已經指定了他要傳的牌。'); return; }
        if (d.sender === UI.me) UI.revealPlayed(e);
        var who = e.user === UI.me || d.sender === UI.me;
        await UI.toast('<span class="tl">秘密下達</span>　' + N(e.user) + ' 喊「' + code + '」' + (who ? '＝' + col : '') + '：' + (d.has ? '有效' + (who ? '─' + col : '') : '無效─觀看手牌') +
          '<br><span class="sub">' + (d.has ? '但【緊急下達】是技能，優先：' + N(d.sender) + ' 照指定的牌傳' : N(e.user) + ' 檢視了 ' + N(d.sender) + ' 的手牌；' + N(d.sender) + ' 照【緊急下達】指定的牌傳') + '</span>', 2.6);
        return;
      }
      if (e.user === UI.me) {   // 只有下暗號的人和被下的人知道暗號的意思
        if (d.has) {
          UI.addClue(d.sender, '暗號：傳' + plain, 'sure', true);
          await UI.toast('<span class="tl">秘密下達</span>　你喊「' + code + '」＝' + col + '<br><span class="hint">→ ' + N(d.sender) + ' 這回合必須傳出' + plain + '</span>', 2.8);
        } else {
          UI.addClue(d.sender, '暗號：無' + plain, '', true);
          await UI.gridPick('秘密下達：' + N(d.sender) + ' 的手牌', d.cards.map(function (c) { return { card: c, pick: false }; }), [{ label: '看完了', cls: 'primary', value: true }], '你喊「' + code + '」＝' + col + '，他沒有這種情報，所以讓你檢視手牌。');
        }
      } else if (d.sender === UI.me) {
        UI.revealPlayed(e);   // 結算了：被下暗號的人這時看得到牌面
        await UI.toast('<span class="tl">你被下了暗號</span>　' + N(e.user) + ' 喊「' + code + '」＝' + col + '<br><span class="hint">→ ' +
          (d.has ? '你這回合必須傳出' + plain + (d.color !== 'black' ? '（機密文件也算）' : '') : '你沒有這種情報，他檢視了你的手牌；你可以任意傳出') + '</span>', 3.2);
      } else {
        await UI.toast('<span class="tl">秘密下達</span>　' + N(e.user) + ' 對 ' + N(d.sender) + ' 喊「' + code + '」<br><span class="sub">' +
          (d.has ? N(d.sender) + ' 必須照暗號傳出情報（暗號的意思只有他們兩人知道）' : N(d.sender) + ' 沒有對應的情報，手牌被檢視') + '</span>', 2.2);
      }
    },
    covered: async function (d, g) {
      if (d.seat !== UI.me) return;
      UI.renderFrames();
      var me0 = g.players[UI.me], how = me0.identity === 'te' ? '你是特工：照特工規則，完成就獲勝，和同時完成的特工一起贏'
        : '完成就單獨獲勝；跟自己陣營的勝利同時達成時，陣營一起贏' + (d.role === 'qibai' || d.role === 'yidianyuan' ? '<br>敵方陣營宣勝時你存有兩張同色，就攔下並單獨獲勝' : '');
      // 使用者 2026-11-28：絕密任務要給玩家確認才能關閉，也要有「！」看簡介（簡介＝那個角色的攻略，不另寫）
      var hasG = UI.guideInfo ? UI.guideInfo(d.role) : (S.Guide && S.Guide[d.role]);
      var body = '<span class="tl">絕密任務</span>　你蓋著的角色是 <b>' + S.RoleById[d.role].name + '</b>' + (hasG ? UI.guideBtn(d.role, 'gb-mis', ' data-focus="mission"') : '') +
        '<br>任務：' + esc(S.R.missionPlain(d.role)) + (S.MISSION_DUAL[d.role] ? '<br><span class="sub">' + S.DUAL_NOTE + '</span>' : '') + '<br><span class="sub">' + how + '</span>' +
        '<br><span class="sub">只有你看得到；之後可以點自己玩家欄任務旁的黃色「！」再看一次</span>';
      var art = S.R.fullImg(d.role);   // 使用者 2026-11-29：「絕密任務也顯示所抽到的角色卡圖」
      await UI.toastWait(art ? '<div class="row cv-row"><img class="cv-art" src="' + art + '" alt="' + S.RoleById[d.role].name + '"><div class="cv-txt">' + body + '</div></div>' : body);
      UI.coverSeen = true; UI.renderFrames();   // 看完才把抽到的角色寫進玩家欄（不提前劇透）
    },
    // 致命香水死亡：公開蓋著的角色（規則：死亡或宣勝前不公開）
    coveredReveal: async function (d) {
      var r = S.RoleById[d.role];
      UI.addClue(d.seat, '絕密任務：' + r.name);
      UI.feed(d.seat, UI.who(d.seat) + ' 的絕密任務公開：蓋著的是 <b>' + esc(r.name) + '</b>（' + esc(S.R.missionPlain(r.id)) + '）', 'skill');
      await UI.slow(0.9);
    },
    intelSwap: async function (d) { UI.renderAll(); UI.feed(d.a, UI.who(d.a) + ' 和 ' + UI.who(d.b) + ' 互換一張情報（合謀）', 'intel'); await UI.slow(0.9); },
    maozi: async function (d) { UI.refreshTransit(); UI.feed(d.by, UI.who(d.by) + '【帽子戲法】：把情報和 ' + (d.n - 1) + ' 張手牌洗混，換成一張新的（面朝下）', 'intel'); await UI.slow(0.9); },
    toulong: async function (d) { UI.refreshTransit(); UI.feed(d.by, UI.who(d.by) + '【偷龍轉鳳】：情報和牌庫頂互換（新的面朝下）', 'intel'); await UI.slow(0.9); },
    death: async function (d, g) {
      UI.renderAll();
      await UI.toast('<span class="tl">' + N(d.seat) + ' 死亡</span><br>身分：' + (d.identity ? S.CAMP[d.identity] : '不公開（城府）') + (d.killer != null ? '<br>被 ' + N(d.killer) + ' 親手殺死' : ''), 2.2);
    },
    over: async function (d, g) {
      UI.pending = null; UI.handState = null; UI.tgt = UI.tgtIntel = UI.tgtWhy = null;
      closeGridPick();
      UI.removeTransit(); UI.clearPlayed(); UI.clearPath(); UI.tags = {}; UI.says = {}; UI.buttons([]);
      if (!UI.tut && UI.fx > 0.15) {
        var preMask = {};
        g.players.forEach(function (pl) { if (pl.seat === UI.me || pl.revealed) preMask[pl.seat] = true; });
        UI._revealMask = preMask;
      }
      UI.renderAll();
      if (!UI.tut && UI.fx > 0.15 && !UI.playEndgameFx && S.Main && S.Main.ensureEndgameFx) {
        await S.Main.ensureEndgameFx();
        if (UI.game !== g) return;
      }
      if (!UI.tut && UI.playEndgameFx) {
        UI.prompt('');
        await UI.playEndgameFx(d.result, g);
        if (UI.game !== g) return;
        UI.prompt(esc(d.result.text), true);
      } else {
        UI._revealMask = null;
        UI.renderFrames();
        UI.prompt(esc(d.result.text), true);
        if (!UI.tut && S.Main.endMusic) S.Main.endMusic(d.result.winners.indexOf(UI.me) >= 0 ? 'win' : 'lose');   // 停背景音樂、播結算音效（平手算失敗）
        await UI.d(0.8);
      }
      if (!UI.tut && UI.game === g) UI.showResult(d.result);   // 教學關：過關畫面由教學自己顯示
    }
  };

  // 棄牌原因（棄牌說明用）
  var DISC_WHY = { limit: '手牌超過六張', shitan: '試探', gongkai: '公開文本', kaowen: '拷問', weixian: '危險情報', guyong: '僱傭關係', suanji: '算計', xianji: '先機後置',
    chengren: '成仁取義', zhenxiang: '真相', ansha: '暗殺', zhiming: '致命一擊', pofu: '破釜', zhuangtian: '裝填', jizhongji: '計中計', xueran: '血染', diaoling: '凋零', danqiang: '單槍匹馬', toulong: '偷龍轉鳳' };
  // ---------- 結算 ----------
  UI.showResult = function (res) {
    var g = UI.game, me = g.players[UI.me], won = res.winners.indexOf(UI.me) >= 0;
    // 獲勝陣營的軍徽（使用者 2026-11-28）：照獲勝者的身分，陣營勝利在前；特工一起贏、香水單獨獲勝、最後存活者也照他們的身分
    var winIds = [];
    if (res.camp && res.camp !== 'te') winIds.push(res.camp);
    res.winners.forEach(function (s) { var id = g.players[s].identity; if (winIds.indexOf(id) < 0) winIds.push(id); });
    var winHTML = winIds.length ? '<div class="rs-win">' + winIds.map(function (id) { return UI.badge(id, 'rs-emb'); }).join('') +
      '<span class="rs-wt">' + winIds.map(function (id) { return S.CAMP[id] + (id === 'te' ? '' : '陣營'); }).join('＋') + ' 獲勝</span></div>' : '';
    // 誰贏誰輸都寫出來（使用者 2026-11-28）
    var nm = function (p) { return esc(p.name) + (g.useRoles && p.role ? '（' + esc(S.RoleById[p.role].name) + '）' : ''); };
    // 排列順序（使用者 2026-11-28）：我最上面，其餘勝方從第二列開始，敗方在最下面；
    // 同一組再照陣營：和我同陣營的排前面（「如果勝利的話我依然在最上方，其餘則是與我同陣營排序下來」），其他照軍情、潛伏、特工；同陣營照行動順序（從我的下家起）
    var CAMP_ORD = { jun: 0, qian: 1, te: 2 }, n = g.players.length;
    var isW = function (p) { return res.winners.indexOf(p.seat) >= 0; };
    var campKey = function (p) { return p.identity === me.identity ? -1 : CAMP_ORD[p.identity]; };
    var order = g.players.slice().sort(function (a, b) {
      var ka = [a.seat === UI.me ? 0 : 1, isW(a) ? 0 : 1, campKey(a), (a.seat - UI.me + n) % n];
      var kb = [b.seat === UI.me ? 0 : 1, isW(b) ? 0 : 1, campKey(b), (b.seat - UI.me + n) % n];
      for (var i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return ka[i] - kb[i];
      return 0;
    });
    var wps = order.filter(isW), lps = order.filter(function (p) { return !isW(p); });
    var sumHTML = '<div class="rs-sum">' + (wps.length ? '<div class="rs-sw"><b>獲勝</b>' + wps.map(nm).join('、') + '</div><div class="rs-sl"><b>落敗</b>' + (lps.map(nm).join('、') || '（無）') + '</div>'
      : '<div class="rs-sl"><b>平手</b>沒有人獲勝</div>') + '</div>';
    var rows = order.map(function (p) {
      var c = g.counts(p), w = isW(p);
      var rl = g.useRoles && p.role ? S.RoleById[p.role].name : '', mis = g.useRoles && p.role && (p.identity === 'te' || p.role === 'xiangshui') ? S.R.missionText(p) : '';
      // 角色圖片＋名稱（使用者 2026-11-28）：有角色用角色頭貼，沒有角色用牌桌上同一張探員照片
      var img = g.useRoles && p.role && S.R ? S.R.img(p.role) : null;
      var av = img ? '<span class="rs-av" style="background-image:url(' + img + ')"></span>' : '<span class="rs-av rs-ph' + photoIdx(p.seat) + '"></span>';
      var resTd = '<td>' + (!res.winners.length ? '<span class="rs-res tie">平手</span>' : w ? '<span class="rs-res won">勝利</span>' : '<span class="rs-res lost">失敗</span>') + '</td>';
      return '<tr class="' + (w ? 'win' : '') + '"><td class="rs-who"><div class="rs-p">' + av + '<div class="rs-n"><b>' + (w ? '🏆 ' : '') + esc(p.name) + '</b>' + (rl ? '<small>' + esc(rl) + '</small>' : '') + '</div></div></td>' + resTd + '<td>' + UI.badge(p.identity, 'rs-id') + ' ' + S.CAMP[p.identity] +
        (mis ? '<br><small class="mis">' + esc(mis) + '</small>' : '') + '</td><td>' + (p.alive ? '存活' : '死亡') +
        '</td><td class="hl-r">' + c.red + '</td><td class="hl-b">' + c.blue + '</td><td>' + c.dual + '</td><td class="hl-k">' + c.black + '</td><td>' + p.stats.used + '</td><td>' + p.stats.kills + '</td></tr>';
    }).join('');
    UI.modal('<h2>' + (res.winners.length ? (won ? '你獲勝了！' : '你輸了') : '平手') + '</h2>' + winHTML + sumHTML + '<p>' + esc(res.text) + '。共 ' + g.turnNo + ' 回合。</p>' +
      '<table><tr><th>玩家</th><th>勝負</th><th>身分</th><th>狀態</th><th>紅</th><th>藍</th><th>雙色</th><th>假</th><th>用牌</th><th>擊殺</th></tr>' + rows + '</table>',
      [{ label: '再來一局', cls: 'primary', value: 'again' }, { label: '本局復盤分析', value: 'review' }, { label: '看牌桌', value: 'view' }, { label: '回主選單', value: 'menu' }], { cls: 'result' }).then(function (v) {
        if (v === 'again') S.Main.start();
        else if (v === 'review' && S.Main.openHistory) S.Main.openHistory(S.Recorder && S.Recorder.lastMatchId);
        else if (v === 'menu') S.Main.toMenu();
        else UI.buttons([
          { label: '再來一局', cls: 'primary', fn: function () { S.Main.start(); } },
          { label: '本局復盤', fn: function () { if (S.Main.openHistory) S.Main.openHistory(S.Recorder && S.Recorder.lastMatchId); } },
          { label: '結算表', fn: function () { UI.showResult(res); } },
          { label: '回主選單', fn: function () { S.Main.toMenu(); } }
        ]);
      });
  };

  // ---------- 玩家操作 ----------
  function closeGridPick() {
    var box = $('gridpick');
    if (box) { box.classList.add('hidden'); box.innerHTML = ''; box.classList.remove('single'); }
    if (UI.hideTip) UI.hideTip();
  }
  function done(v) {
    var p = UI.pending; if (!p) return;
    UI.pending = null; UI.handState = null; UI.tgt = UI.tgtIntel = UI.tgtWhy = null;
    closeGridPick();
    UI.buttons([]); UI.prompt(''); UI.renderHand(); UI.renderFrames();
    p.resolve(v);
  }
  function generic(name) { return name === 'shaohui' || name === 'poyi'; }
  // 這次響應要問玩家哪些牌。勾選「只在情報傳到自己時才詢問破譯」時，響應時機不再問破譯（情報傳到你面前時仍然可以用）
  UI.respFilter = function (req) {
    var g = UI.game, trig = req.trig || {}, top = req.top, chain = trig.chain || [];
    var me = g && g.players ? g.players[UI.me] : null;
    var isKey = !!(req.key || (top && top.target2 === UI.me));
    var meNearDeath = !!(me && g.counts(me).black >= 2);
    // 響應鏈上有對自己發動的【暗殺】時（官方規則 P3 後發先至），允許用【燒毀】／【險境還生】反壓在暗殺上先燒自救
    var anshaOnMe = chain.some(function (x) { return x && x.skill === 'ansha' && x.data && x.data.target === UI.me; });
    var skillDanger = (trig.kind === 'skill' && trig.skill && (trig.skill.skill === 'xueran' || trig.skill.skill === 'chengren')) ||
      chain.some(function (x) { return x && (x.skill === 'ansha' || x.skill === 'xueran'); });
    var anyNearDeath = !!(g && g.players && g.players.some(function (q) {
      return q.alive && g.counts(q).black >= 2 && q.intel.some(function (c) { return c.color === 'black' && !c.lock; });
    }));
    var topDrawBlack = !!(top && top.name === 'zengyuan' && g && g.players[top.user] &&
      g.players[top.user].intel.some(function (c) { return c.color === 'black' && !c.lock; }));
    var topDrawTrue = !!(top && (top.name === 'jimi' || top.name === 'zengyuan'));
    var showOpt = function (o) {
      // 暗殺：有人用牌、發動技能時，只在回合玩家已有兩張假情報（一擊致命）時才問，免得每張牌都跳詢問
      if (o.skill === 'ansha' && (trig.kind === 'use' || trig.kind === 'skill')) { var T0 = g.players[g.turn.seat]; return g.counts(T0).black >= 2; }
      if (o.skill === 'xianjing') {
        if (trig.kind === 'arrive') return !!(meNearDeath || (g && g.transit && g.transit.faceUp));
        return true;   // 官方規則 P15：任何響應點可用（出牌、宣言、接收、成功接收、傳回、發動技能皆問）
      }
      if (o.skill === 'juji') {
        if (trig.kind === 'arrive') return false;   // 到達時另有 arrive 流程，免得每個過路座位都跳詢問
        if (trig.kind === 'use') return isKey || topDrawTrue;
        return !!(o.when && o.when.indexOf(trig.kind) >= 0);
      }
      if (o.when) return o.when.indexOf(trig.kind) >= 0 || (trig.kind === 'use' && isKey);   // 技能、拷問、機敏：只在它的時機問（有人對你用牌時也問）
      if (o.name === 'poyi') return !UI.poyiMine && (isKey || trig.kind === 'arrive');   // 破譯：情報每傳到一個人面前都問
      return true;
    };
    var hasOther = req.options.some(function (o) { return o.name !== 'shaohui' && o.skill !== 'xianjing' && showOpt(o); });
    return req.options.filter(function (o) {
      if (o.skill === 'xianjing') return showOpt(o) || hasOther;
      if (o.name === 'shaohui') {
        if (trig.kind === 'received' && !!trig.card && trig.card.color === 'black') return true;   // 有人收到黑情報
        if (hasOther || req.options.some(function (x) { return x.skill === 'xianjing' && showOpt(x); })) return true;   // 已因其他牌／技能開啟響應畫面時，手上的燒毀保持可點（依官方 P3 任意響應點可用）
        var canBurnMe = Array.isArray(o.intels) && o.intels.some(function (it) { return it.seat === UI.me; });
        if (anshaOnMe && canBurnMe) return true;   // 被暗殺時可後發先至燒毀自救
        if (topDrawBlack && Array.isArray(o.intels) && o.intels.some(function (it) { return it.seat === top.user; })) return true;   // 壓制對手的增援
        if (meNearDeath && canBurnMe && (trig.kind === 'announce' || trig.kind === 'received' || trig.kind === 'skill' || isKey)) return true;   // 自己 2 假瀕死時關鍵時機必問
        if (anyNearDeath && (skillDanger || trig.kind === 'accept' || trig.kind === 'return' || trig.kind === 'announce' || trig.kind === 'received')) return true;   // 救 2 假隊友或反壓血染／成仁／暗殺
        return false;
      }
      return showOpt(o);
    });
  };
  UI.onPoyiMine = function () {
    var p = UI.pending;
    if (!p || p.req.type !== 'respond') return;
    closeGridPick();
    UI.tgt = UI.tgtIntel = UI.tgtWhy = null;
    p.req.shown = UI.respFilter(p.req);
    if (!p.req.shown.length) done({ type: 'pass' }); else UI.flow.respond(p.req);
  };
  UI.ask = function (g, p, req) {
    if (g !== UI.game) return new Promise(function () {});
    if (req.type === 'respond') {
      // 燒毀、破譯幾乎每個時機都能用：預設只在情報接收／傳回、或有人對你用牌時才問
      var trig = req.trig, top = req.top;
      var key = trig.kind === 'accept' || trig.kind === 'return' || (top && (top.target === UI.me || top.target2 === UI.me || (top.intel && top.intel.seat === UI.me)));
      req.key = key;
      req.shown = UI.respFilter(req);
      if (!req.shown.length) return Promise.resolve({ type: 'pass' });
    }
    return new Promise(function (resolve) {
      UI.pending = { req: req, resolve: resolve };
      UI.flow[req.type](req);
    });
  };
  function setHand(enabled, click, sel, allowIntel) { UI.handState = { enabled: enabled, click: click, sel: sel || [], allowIntel: !!allowIntel }; UI.renderHand(); }
  function cancelBtn(fn) { return { label: '取消', cls: 'brown', fn: function () { closeGridPick(); UI.tgt = UI.tgtIntel = UI.tgtWhy = null; UI.renderFrames(); fn(); } }; }
  // 選一張情報：先點玩家（亮起的人有可以選的情報；其他人框上寫原因），再在中間方格選他的情報
  // （使用者 2026-11-26：燒毀時先選擇目標再選擇情報）。entries＝[{ seat, card }]；回傳選中的那筆，取消回傳 null
  function pickIntelBySeat(title, entries, o) {
    o = o || {};
    var myP = UI.pending;
    return new Promise(function (resolve) {
      var g = UI.game, by = {};
      entries.forEach(function (x) { (by[x.seat] = by[x.seat] || []).push(x); });
      var seats = Object.keys(by).map(Number);
      function seatStep() {
        if (UI.pending !== myP) return;
        closeGridPick();
        UI.tgtWhy = {};
        g.players.forEach(function (q) {
          if (q.alive && !by[q.seat]) {
            var w = o.why ? o.why(q) : '沒有可選的情報';
            if (w) UI.tgtWhy[q.seat] = w;
          }
        });
        UI.prompt(title + '：先點一名玩家（亮起的人有可以選的情報），再選他的情報', true);
        UI.tgt = { seats: seats, cb: function (s) { if (UI.pending !== myP) return; UI.tgtWhy = null; UI.renderFrames(); cardStep(s); } };
        UI.renderFrames();
        UI.buttons(o.cancel === false ? [] : [cancelBtn(function () { if (UI.pending !== myP) return; resolve(null); })]);
      }
      function cardStep(s) {
        if (UI.pending !== myP) return;
        var who = s === UI.me ? '你' : N(s);
        var items = by[s].map(function (x) { return { card: x.card, cap: who + '（' + (s + 1) + ' 號）' }; });
        UI.prompt(title + '：選 ' + who + ' 的一張情報', true); UI.buttons([]);
        var btns = (useSeat ? [{ label: '換一個玩家', value: -2 }] : []).concat(o.cancel === false ? [] : [{ label: '取消', value: -1 }]);
        UI.gridPick(title + '：' + esc(who) + ' 的情報', items, btns, o.note || '').then(function (v) {
          if (UI.pending !== myP) return;
          if (v === -2) return seatStep();
          var hit = null; by[s].forEach(function (x) { if (x.card.id === v) hit = x; });
          resolve(hit);
        });
      }
      // 只有一個人可以選（例如選自己的情報、技能已指定對象）就直接選情報；燒毀牌一律先點玩家
      var useSeat = seats.length > 1 || !!o.always;
      if (useSeat) seatStep(); else cardStep(seats[0]);
    });
  }
  function burnWhy(q) { return q.intel.some(function (c) { return c.color === 'black'; }) ? '假情報有加密，不能燒' : '沒有假情報'; }
  // 依這張牌需要的對象，讓玩家選
  function pickFor(u, card, ok, cancel) {
    closeGridPick();
    UI.tgtWhy = null;
    var myP = UI.pending;
    var safeOk = function (res) { if (UI.pending === myP) ok(res); };
    var safeCancel = function () { if (UI.pending === myP) cancel(); };
    var top = UI.pending && UI.pending.req && UI.pending.req.top;
    if (u.need === 'player' && u.name === 'lijian' && top && !u.alt) {   // 離間：選新目標，不能選的人在框上寫原因
      var g0 = UI.game; UI.tgtWhy = {};
      g0.players.forEach(function (x) { var w = g0.lijianWhy(top, x); if (w && x.alive) UI.tgtWhy[x.seat] = w; });
      var topLbl = top.alt === 'kaowen' ? '【拷問】' : S.label(top.card);
      UI.prompt('<b class="skn">【離間】</b>把 ' + (top.user === UI.me ? '你' : N(top.user)) + ' 的' + topLbl + '改指定給別人：點選新目標（目前目標是 ' + (top.target === UI.me ? '你' : N(top.target)) + '）。<br><span class="sub">亮起的玩家可以選；不能選的人，框上寫了原因。</span>', true);
      UI.tgt = { seats: u.targets, cb: function (s) { UI.tgtWhy = null; safeOk({ target: s }); } }; UI.renderFrames();
      UI.buttons([cancelBtn(safeCancel)]);
      return;
    }
    if (u.need === 'player') {
      UI.prompt(u.alt === 'kaowen' ? '用' + S.label(card) + '發動<b class="skn">【拷問】</b>：點選一名玩家（他要選：棄兩張手牌／燒毀自己一張真情報／讓你檢視身分）' : '使用' + S.label(card) + (u.alt === 'jimin' ? '（機敏）' : '') + '：點選一名玩家當目標', true);
      UI.tgt = { seats: u.targets, cb: function (s) {
        if (UI.pending !== myP) return;
        if (!u.extra) return safeOk({ target: s });
        UI.prompt('<b class="skn">【核燃機體】</b>可以再指定一名玩家（第二個目標），或只指定 ' + N(s), true);   // 危險情報第二個目標
        UI.tgt = { seats: u.targets.filter(function (x) { return x !== s; }), cb: function (s2) { safeOk({ target: s, target2: s2 }); } }; UI.renderFrames();
        UI.buttons([{ label: '只指定 ' + N(s), cls: 'blue', fn: function () { UI.tgt = null; safeOk({ target: s }); } }, cancelBtn(safeCancel)]);
      } }; UI.renderFrames();
      UI.buttons([cancelBtn(safeCancel)]);
    } else if (u.need === 'intel') {   // 燒毀：先點玩家，再選他的一張假情報
      var g = UI.game, entries = [];
      u.intels.forEach(function (x) { g.players[x.seat].intel.forEach(function (c) { if (c.id === x.cardId) entries.push({ seat: x.seat, card: c }); }); });
      pickIntelBySeat('使用' + S.label(card), entries, { always: true, why: burnWhy, note: '只列出這個人可以燒的假情報。有加密標記的不能燒。' }).then(function (hit) {
        if (UI.pending !== myP) return;
        if (hit) safeOk({ intel: { seat: hit.seat, cardId: hit.card.id } }); else safeCancel();
      });
    } else if (u.need === 'code') {
      UI.modal('<h2>秘密下達：選一個暗號</h2><div class="row">' + fullImg(card) + '<div><p>對 <b>' + N(u.target) + '</b> 宣言暗號。他必須傳出對應顏色的情報；沒有的話，你可以檢視他的手牌。</p></div></div>',
        S.CODES.map(function (w, i) { return { label: w + '＝' + ({ red: '紅色情報', blue: '藍色情報', black: '假情報' })[card.v[i]], cls: card.v[i] === 'red' ? 'primary' : (card.v[i] === 'blue' ? 'blue' : ''), value: i }; }).concat([{ label: '取消', value: -1 }]))
        .then(function (v) { if (UI.pending !== myP) return; if (v >= 0) safeOk({ arg: v }); else safeCancel(); });
    } else safeOk({});
  }
  // 選傳遞方式、方向、對象
  function sendFlow(it, card, ok, cancel) {
    var g = UI.game;
    UI.tgt = UI.tgtIntel = UI.tgtWhy = null;
    function step2(mode) {
      if (mode === 'zhi') {
        UI.prompt('直達（面朝下）：點選要傳給誰。他拒收的話會回到你手上', true);
        UI.tgt = { seats: it.targets, cb: function (s) { ok({ cardId: card.id, mode: mode, dir: 1, target: s }); } }; UI.renderFrames();
        UI.buttons([cancelBtn(cancel)]);
      } else if (it.dirs.length > 1) {
        UI.prompt('這張牌有轉向標記：選擇傳遞方向', true);
        UI.buttons([]);
        UI.pickDirection(card, mode === 'wen' ? '文本（面朝上）' : '密電（面朝下）', true).then(function (d) {
          if (d === 1 || d === -1) ok({ cardId: card.id, mode: mode, dir: d, target: null }); else cancel();
        });
      } else ok({ cardId: card.id, mode: mode, dir: 1, target: null });
    }
    if (it.modes.length > 1) {
      UI.prompt(S.label(card) + '當情報時傳遞方式任選', true);
      UI.buttons([{ label: '密電（面朝下）', cls: 'blue', fn: function () { step2('mi'); } }, { label: '文本（面朝上）', cls: 'blue', fn: function () { step2('wen'); } }, { label: '直達（指定一人）', cls: 'blue', fn: function () { step2('zhi'); } }, cancelBtn(cancel)]);
    } else step2(it.modes[0]);
  }
  function findBy(list, id) { for (var i = 0; i < list.length; i++) if (list[i].cardId === id) return list[i]; return null; }
  function modeNote(c) { return c.send === 'any' ? '任選方式' : S.MODE_TEXT[c.send] + (c.send === 'zhi' ? '' : (c.turn ? '・可選方向' : '・往右手邊')); }

  UI.flow = {
    // 出牌階段：手牌只能當功能牌使用；按「進入情報傳遞」＝宣言傳出情報（這時別人可以打秘密下達），之後才選要傳哪一張
    main: function (req) {
      var o = req.options, g = UI.game, me = g.players[UI.me];
      function usable(c) { return !!findBy(o.uses, c.id); }
      function home() {
        closeGridPick();
        UI.tgt = UI.tgtIntel = UI.tgtWhy = null; UI.renderFrames();
        UI.prompt(UI.tut && !UI.tut.L.free ? '<b>出牌階段</b>：照上方教學說明框的指示操作' : o.canSend ? '<b>出牌階段</b>：可以點手牌使用功能牌。準備好了就按「進入情報傳遞」<span style="color:#aab">（' + (o.canEnd ? '可額外再傳一次情報，或直接結束回合' : '這回合必須傳出一張情報') + '）</span>'
          : '<b>出牌階段</b>：沒有牌可以當情報傳出，可以使用功能牌或按「結束回合」', true);
        setHand(usable, select, [], true);
        var b = [];
        (o.skills || []).forEach(function (s) { b.push({ label: '技能：' + s.name, cls: 'gold', fn: function () { done({ type: 'skill', sk: s.sk }); } }); });
        if (o.canSend) b.push({ label: '進入情報傳遞', cls: 'blue', fn: function () { done({ type: 'send' }); } });
        if (o.canEnd) b.push({ label: '結束回合', cls: 'primary', fn: function () { done({ type: 'end' }); } });
        UI.buttons(b);
      }
      function select(c) {
        var us = o.uses.filter(function (x) { return x.cardId === c.id; });
        closeGridPick();
        UI.tgt = UI.tgtIntel = UI.tgtWhy = null; UI.renderFrames();
        setHand(usable, function (x) { if (x.id === c.id) home(); else select(x); }, [c.id], true);
        UI.buttons(us.map(function (u) {
          return { label: u.alt === 'kaowen' ? '當拷問使用' : '使用' + S.NAMES[u.name] + (u.src === 'intel' ? '（就計）' : ''), cls: u.alt ? 'gold' : 'blue', fn: function () { pickFor(u, c, function (r) { r.type = 'use'; r.cardId = c.id; if (u.alt) r.alt = u.alt; if (u.src) r.src = u.src; if (u.asName) r.asName = u.asName; done(r); }, function () { select(c); }); } };
        }).concat([cancelBtn(home)]));
        UI.prompt(us.length === 1 && us[0].alt === 'kaowen'
          ? '<b class="skn">【拷問】</b>指定一名玩家：他要選擇捨棄兩張手牌、燒毀自己一張真情報，或讓你檢視他的身分'
          : S.label(c) + '：' + esc(S.DESC[us[0].name].split('\n')[0]), true);
      }
      home();
    },
    intel: function (req) {
      var o = req.options, cs = req.constraint;
      function en(c) { return !!findBy(o, c.id); }
      function home() {
        closeGridPick();
        UI.tgt = UI.tgtIntel = UI.tgtWhy = null; UI.renderFrames();
        if (req.forceCard && o.length === 1) UI.prompt('<b>情報傳遞</b>：' + N(req.forceCard.by) + ' 用【緊急下達】指定你傳出這張：' + S.cardText(UI.game.findHand(UI.game.players[UI.me], o[0].cardId)), true);
        else UI.prompt('<b>情報傳遞</b>：選一張手牌當情報傳出' + (cs ? '（暗號要求：必須是' + colorWord(cs.color) + '）' : '<span style="color:#aab">（沒有人下暗號，可以任意選）</span>'), true);
        setHand(en, select);
        UI.buttons([]);
      }
      function select(c) {
        closeGridPick();
        UI.tgt = UI.tgtIntel = UI.tgtWhy = null; UI.renderFrames();
        setHand(en, function (x) { if (x.id === c.id) home(); else select(x); }, [c.id]);
        UI.prompt(S.label(c) + '　情報：' + colorWord(c.color) + '・' + modeNote(c), true);
        UI.buttons([{ label: '當情報傳出', cls: 'blue', fn: function () { sendFlow(findBy(o, c.id), c, function (r) { done(r); }, function () { select(c); }); } }, cancelBtn(home)]);
      }
      home();
    },
    arrive: function (req) {
      var g = UI.game, t = g.transit, mode = S.MODE_TEXT[t.mode];
      function home() {
        closeGridPick();
        UI.tgt = UI.tgtIntel = UI.tgtWhy = null; UI.renderFrames();
        var what = t.faceUp ? '面朝上的 ' + S.cardText(t.card) : (t.seen.has(UI.me) ? '你知道是 ' + S.cardText(t.card) : (t.known[UI.me] ? '面朝下，你知道是' + colorWord(t.known[UI.me]) : '面朝下，內容不明'));
        var msg;
        if (req.returned) msg = '情報傳回你手上（' + what + '）：傳出者必須接收';
        else if (req.forced) msg = '你必須接收這份情報（' + what + '）' + (g.turn.locked.has(UI.me) ? '：你被鎖定了' : '：你被指定接收');
        else msg = N(t.sender) + ' 的' + mode + '傳到你面前（' + what + '）：要接收嗎？';
        if (req.uses.length) msg += '<br><span style="font-size:.8em;color:#cfe">可以用：' + req.uses.map(function (u) { return u.skill ? '技能【' + u.name + '】' : S.NAMES[u.name] + (u.src === 'intel' ? '（就計）' : ''); }).filter(function (x, i, a) { return a.indexOf(x) === i; }).join('、') + '</span>';
        UI.prompt(msg, true);
        setHand(function (c) { return !!findBy(req.uses, c.id); }, select, [], true);
        var b = [req.canReject ? { label: '接收', cls: 'green', fn: function () { done({ type: 'accept' }); } } : { label: '強制接收', cls: '', fn: function () { done({ type: 'accept' }); } }];
        req.uses.forEach(function (x) { if (x.skill) b.push({ label: '技能：' + x.name, cls: 'gold', fn: function () { done({ type: 'skill', sk: x.skill }); } }); });
        if (req.canReject) b.push({ label: '拒收', cls: 'primary', fn: function () { done({ type: 'reject' }); } });
        UI.buttons(b);
      }
      function select(c) {
        var u = findBy(req.uses, c.id);
        closeGridPick();
        UI.tgt = UI.tgtIntel = UI.tgtWhy = null; UI.renderFrames();
        setHand(function (x) { return !!findBy(req.uses, x.id); }, function (x) { if (x.id === c.id) home(); else select(x); }, [c.id], true);
        UI.buttons([{ label: '使用' + S.NAMES[u.name] + (u.src === 'intel' ? '（就計）' : ''), cls: 'blue', fn: function () { pickFor(u, c, function (r) { r.type = 'use'; r.cardId = c.id; if (u.src) r.src = u.src; if (u.asName) r.asName = u.asName; done(r); }, function () { select(c); }); } }, cancelBtn(home)]);
        UI.prompt(S.label(c) + (u.src === 'intel' ? '（就計）' : '') + '：' + esc(S.DESC[u.name].split('\n')[0]), true);
      }
      home();
    },
    respond: function (req) {
      var g = UI.game, trig = req.trig, top = req.top, opts = req.shown;
      var lastCh = trig.chain && trig.chain.length ? trig.chain[trig.chain.length - 1] : null;
      var topLbl = top ? (top.alt === 'kaowen' ? '【拷問】' : S.label(top.card)) : '';
      var trigSkName = trig.skill && S.SkillInfo && S.SkillInfo[trig.skill.skill] ? S.SkillInfo[trig.skill.skill].name : '技能';
      var what = (lastCh && lastCh.skill)
        ? esc(N(lastCh.user) + ' 發動【' + (S.SkillInfo && S.SkillInfo[lastCh.skill] ? S.SkillInfo[lastCh.skill].name : lastCh.skill) + '】' + ((lastCh.data && lastCh.data.text) || ''))
        : top ? esc(g.useText(top)) : trig.kind === 'announce' ? N(trig.actor) + ' 宣言傳出情報' : trig.kind === 'accept' ? N(trig.actor) + ' 要接收情報'
        : trig.kind === 'arrive' ? '情報傳到 ' + N(trig.actor) + ' 面前' : trig.kind === 'received' ? N(trig.actor) + ' 成功接收了' + (trig.card && trig.card.color === 'black' ? '假情報' : '情報')
        : trig.kind === 'skill' ? N(trig.actor) + ' 發動【' + esc(trigSkName) + '】' : '情報傳回傳出者 ' + N(trig.actor);
      function optName(u) { return u.skill ? '技能【' + u.name + '】' : u.alt === 'jinji' ? '緊急下達（用' + S.NAMES[u.name] + '）' : S.NAMES[u.name] + (u.alt === 'kaowen' ? '（當拷問）' : u.alt === 'jimin' ? '（機敏）' : u.src === 'intel' ? '（就計）' : ''); }
      var skOverCard = lastCh && lastCh.skill && top && opts.some(function (u) { return (u.name === 'shipo' || u.name === 'lijian') && !u.alt; })
        ? '<br><span class="sub">技能不能被識破／離間；【識破】／【離間】將作用於先前的 ' + esc(N(top.user)) + ' 的' + topLbl + '</span>' : '';
      var ljHint = top && opts.some(function (u) { return u.name === 'lijian' && !u.alt; })
        ? '<br><span class="lj-hint">可以用【離間】把這張' + topLbl + '的目標從 ' + (top.target === UI.me ? '你' : esc(N(top.target))) + ' 改成別人（被指定的人承受效果）</span>' : '';
      function home() {
        closeGridPick();
        UI.tgt = UI.tgtIntel = UI.tgtWhy = null; UI.renderFrames();
        UI.prompt(what + '。要響應嗎？' + skOverCard + ljHint + '<br><span style="font-size:.8em;color:#cfe">可以用：' + opts.map(optName).filter(function (x, i, a) { return a.indexOf(x) === i; }).join('、') + '</span>', true);
        setHand(function (c) { return !!findBy(opts, c.id); }, select, [], true);
        var b = [];
        opts.forEach(function (x) { if (x.skill) b.push({ label: '響應：' + x.name, cls: 'gold', fn: function () { done({ type: 'skill', sk: x.skill }); } }); });
        b.push({ label: '不響應', cls: 'primary', fn: function () { done({ type: 'pass' }); } });
        UI.buttons(b);
      }
      function select(c) {
        var us = opts.filter(function (x) { return x.cardId === c.id; });
        closeGridPick();
        UI.tgt = UI.tgtIntel = UI.tgtWhy = null; UI.renderFrames();
        setHand(function (x) { return !!findBy(opts, x.id); }, function (x) { if (x.id === c.id) home(); else select(x); }, [c.id], true);
        UI.buttons(us.map(function (u) {
          return { label: '響應：' + (u.alt === 'kaowen' ? '拷問' : u.alt === 'jinji' ? '緊急下達' : S.NAMES[u.name] + (u.alt === 'jimin' ? '（機敏）' : u.src === 'intel' ? '（就計）' : '')), cls: 'purple', fn: function () { pickFor(u, c, function (r) { r.type = 'use'; r.cardId = c.id; if (u.alt) r.alt = u.alt; if (u.src) r.src = u.src; if (u.asName) r.asName = u.asName; done(r); }, function () { select(c); }); } };
        }).concat([cancelBtn(home)]));
        UI.prompt(us.some(function (x) { return x.alt === 'jinji'; }) ? '<b class="skn">【緊急下達】</b>檢視 ' + N(trig.actor) + ' 的手牌，選一張，他必須把它當情報傳出'
          : us.length === 1 && us[0].alt === 'kaowen' ? '<b class="skn">【拷問】</b>指定一名玩家：他要選擇捨棄兩張手牌、燒毀自己一張真情報，或讓你檢視他的身分'
          : us[0].name === 'lijian' && !us[0].alt && top ? S.label(c) + '：把 ' + (top.user === UI.me ? '你' : esc(N(top.user))) + ' 的' + topLbl + '改指定給別人（不能改回使用者本人）。按「響應：離間」再點新目標。'
          : S.label(c) + '：' + esc(S.DESC[us[0].name].split('\n')[0]), true);
      }
      home();
    },
    choose: function (req) {
      var g = UI.game, me = g.players[UI.me], c = req.card;
      UI.prompt('請選擇', true);
      if (req.id === 'shitan') {
        UI.modal('<h2>' + N(req.from) + ' 試探你</h2><div class="row">' + fullImg(c) + '<div><p>你必須依自己的身分（' + S.CAMP[me.identity] + '）如實執行。這張牌只有你們兩人看得到。</p>' + variantBox(c, me.identity) + '</div></div>',
          [{ label: '說「' + c.v.say[me.identity] + '」', cls: 'primary', value: 'say' }, { label: '被抽一張牌（不表態）', value: 'taken' }]).then(done);
      } else if (req.id === 'gongkai') {
        UI.modal('<h2>公開文本：依身分執行</h2><div class="row">' + fullImg(c) + '<div><p>你的身分是 ' + S.CAMP[me.identity] + '，可以選一個動作。所有人都看得到你選了什麼。</p>' + variantBox(c, me.identity) + '</div></div>',
          req.options.map(function (a, i) { return { label: S.ACT_TEXT[a], cls: i === 0 ? 'primary' : '', value: a }; })).then(done);
      } else if (req.id === 'dir') {
        UI.prompt('情報被調包了：以文本重新傳遞，選擇方向', true);
        UI.pickDirection(c, '文本（面朝上）・調包後重新傳遞', false).then(done);
      } else done(req.options[0]);
    },
    role: function (req) {
      var opts = req.options;
      UI.prompt('選擇你的角色', true); UI.buttons([]);
      var meP = UI.game.players[UI.me], amTe = meP && meP.identity === 'te';
      function cardHTML(id) {
        var r = S.RoleById[id], img = S.R.fullImg(id), gd = UI.guideInfo ? UI.guideInfo(id) : (S.Guide && S.Guide[id]);
        var posName = gd ? (UI.guidePosName ? UI.guidePosName(gd.pos) : (S.GuidePos && S.GuidePos[gd.pos] && S.GuidePos[gd.pos].name || '')) : '';
        // 說明只在卡面上出現（使用者 2026-11-24：收得太遲鈍）
        return '<div class="rpick" data-rid="' + id + '"><div class="rph-card' + (img ? ' has-art' : '') + '" data-tip="R' + id + '">' + (img ? '<img class="rp-art" src="' + img + '" alt="">' : '') +
          '<b>' + r.name + '</b><small>' + esc(r.title) + '</small>' + r.skills.map(function (x) { return '<p><b>' + x.name + tagName(x.tag) + '</b>' + esc(x.text) + '</p>'; }).join('') + '</div>' +
          (gd ? UI.guideBtn(id, 'gb-card') : '') +
          '<div class="rp-cap">' + r.name + (r.status ? '<i>狀態角色</i>' : '') + '</div>' +
          (gd ? '<div class="rp-pos"><b class="gpos pos-' + gd.pos + '">' + posName + '</b>' + (amTe ? '任務 ' + UI.starsHTML(gd.stars) : '') + '</div>' : '') + '</div>';
      }
      var p = UI.modal('<h2>選擇你的角色</h2><p class="rp-note">從 ' + opts.length + ' 張角色牌中選一張（點牌選它；滑鼠停在牌上或長按可以看技能說明；點右上角黃色「！」看攻略' + (amTe ? '，星星是機密任務的難度' : '') + '）。其他人也同時在選，選完一起放上牌桌。</p><div class="rpicks">' + opts.map(cardHTML).join('') + '</div>',
        opts.map(function (id) { return { label: '選 ' + S.RoleById[id].name, cls: 'gold', value: id }; }), { cls: 'rolepick' });
      Array.prototype.forEach.call(document.querySelectorAll('#modal .rpick'), function (e, i) {
        e.addEventListener('click', function () { if (UI.suppressClick) return; var bs = document.querySelectorAll('#modal .opts .btn'); if (bs[i]) bs[i].click(); });
      });
      p.then(function (id) {
        var r = S.RoleById[id];
        if (!r.status) return done({ role: id, hidden: false });
        var hs = r.skills.filter(function (x) { return x.tag === 'hide'; })[0], ex = r.skills.filter(function (x) { return x.tag === 'expose'; })[0];
        var other = r.skills.filter(function (x) { return !x.tag; })[0];   // 黑玫瑰：沒有【隱藏】技能，凋零在暴露後每回合觸發
        UI.modal('<h2>' + r.name + '：狀態角色</h2><p>狀態角色可以選擇面朝下或面朝上放置。</p><ul class="rp-st"><li><b>面朝下（隱藏）</b>：其他人看不到你是誰；' + (ex ? '你只能用【暴露】技能「' + ex.name + '」，用了就會翻開。' : '') + '</li>' +
          '<li><b>面朝上（暴露）</b>：大家都看得到你的角色；' + (hs ? '你只能用【隱藏】技能「' + hs.name + '」，用了就會蓋回去。' : '沒有【隱藏】技能，翻開後就不能再蓋回去。') +
          (other ? '「' + other.name + '」在面朝上時生效：' + esc(other.text) : '') + '</li></ul>',
          [{ label: '面朝下（隱藏）', cls: 'gold', value: true }, { label: '面朝上（暴露）', cls: 'blue', value: false }]).then(function (h) { done({ role: id, hidden: !!h }); });
      });
    },
    opt: function (req) {
      closeGridPick();
      UI.tgt = UI.tgtIntel = UI.tgtWhy = null; UI.renderFrames();
      if (req.cards) {
        UI.prompt(esc(req.text).replace(/【([^】]+)】/, '<b class="skn">【$1】</b>'), true); UI.buttons([]);
        UI.gridPick(esc(req.text).replace(/【([^】]+)】/, '<b class="skn">【$1】</b>'), req.cards.map(function (c, i) { return { card: c, pick: false, size: 'big', cap: i === 0 ? '現在的情報' : '牌庫頂' }; }),
          req.options.map(function (o) { return { label: o.label, cls: o.cls || '', value: o.value }; })).then(done);
        return;
      }
      UI.prompt(esc(req.text).replace(/【([^】]+)】/, '<b class="skn">【$1】</b>'), true);
      setHand(function () { return false; }, null);
      UI.buttons(req.options.map(function (o) { return { label: o.label, cls: o.cls || '', fn: function () { done(o.value); } }; }));
    },
    seat: function (req) {
      closeGridPick();
      UI.tgtWhy = null;
      UI.prompt(esc(req.text).replace(/【([^】]+)】/, '<b class="skn">【$1】</b>') + '<br><span style="font-size:.8em;color:#cfe">點選玩家框</span>', true);
      if (req.card) { UI.clearPlayed(); UI.addPlayedCards([req.card], '這張牌'); }
      UI.tgt = { seats: req.seats, cb: function (s) { done(s); } }; UI.renderFrames();
      var b = [];
      if (req.seats.indexOf(UI.me) >= 0) b.push({ label: '指定自己', cls: 'blue', fn: function () { UI.tgt = null; done(UI.me); } });
      if (req.cancel) b.push(cancelBtn(function () { done(-1); }));
      UI.buttons(b);
    },
    cards: function (req) {
      var txt = esc(req.text).replace(/【([^】]+)】/, '<b class="skn">【$1】</b>');
      if (req.src === 'hand') {
        var sel = [];
        var show = function () {
          var remBlack = req.keepBlack ? req.cards.filter(function (c) { return c.color === 'black' && sel.indexOf(c.id) < 0; }).length : 1;
          var badBlack = !!req.keepBlack && sel.length >= req.min && remBlack < 1;
          UI.prompt(txt + '（已選 ' + sel.length + '／' + (req.max > req.min ? req.min + '～' + req.max : req.min) + ' 張' + (badBlack ? '・<span style="color:#ff9b9b">須保留至少一張假情報</span>' : '') + '）', true);
          setHand(function (c) { return req.cards.some(function (x) { return x.id === c.id; }); }, function (c) {
            var i = sel.indexOf(c.id);
            if (i >= 0) sel.splice(i, 1); else { if (sel.length >= req.max) sel.shift(); sel.push(c.id); }
            show();
          }, sel.slice());
          var b = [{ label: '確定', cls: 'primary', disabled: sel.length < req.min || sel.length > req.max || (req.keepBlack && remBlack < 1), fn: function () { done(sel.slice()); } }];
          if (req.cancel) b.push(cancelBtn(function () { done(null); }));
          UI.buttons(b);
        };
        show();
        return;
      }
      var picked = [];
      var step = function () {   // 中間方格：一次點一張；要選多張時一張一張點
        var items = req.cards.map(function (c) { var on = picked.indexOf(c.id) >= 0; return { card: c, pick: !on, cap: on ? '已選第 ' + (picked.indexOf(c.id) + 1) + ' 張' : '' }; });
        var btns = [];
        if (req.max > 1 && picked.length >= req.min && picked.length) btns.push({ label: '完成', cls: 'primary', value: -2 });
        if (req.cancel) btns.push({ label: '不選', value: -1 });
        UI.prompt(txt, true); UI.buttons([]);
        UI.gridPick(txt, items, btns, req.max > 1 ? '已選 ' + picked.length + '／' + req.max + ' 張' : '').then(function (v) {
          if (v === -1) return done(null);
          if (v === -2) return done(picked.slice());
          picked.push(v);
          if (picked.length >= req.max) return done(picked.slice());
          step();
        });
      };
      step();
    },
    pickIntel: function (req) {
      var txt = esc(req.text).replace(/【([^】]+)】/, '<b class="skn">【$1】</b>');
      var isBurnSk = req.sk === 'juji' || req.sk === 'jizhongji' || req.sk === 'xianjing' || req.sk === 'kaowen' || req.sk === 'diaoling' || req.sk === 'ansha';
      var othersOnly = req.sk === 'juji' || (req.sk === 'xianjing' && req.step === 'other');
      var note = isBurnSk ? '只列出可以燒毀的情報。有加密標記的情報不能燒毀，不在這裡。' : '只列出可以選擇的情報。';
      // 技能選情報（燒毀、搶情報等）也一樣：先點玩家，再選他的情報
      pickIntelBySeat(txt, req.items.map(function (it) { return { seat: it.seat, card: it.card }; }), {
        cancel: !!req.cancel,
        note: note,
        why: function (q) {
          if (othersOnly && q.seat === UI.me) return '';
          if (isBurnSk && q.intel.some(function (c) { return c.lock; })) return '情報有加密，不能燒';
          return '沒有可選的情報';
        }
      }).then(function (hit) {
        done(hit ? { seat: hit.seat, cardId: hit.card.id } : null);
      });
    },
    pick: function (req) {
      UI.prompt('危險情報：選一張牌讓對方捨棄', true);
      UI.gridPick('危險情報：' + N(req.from) + ' 的手牌', req.cards.map(function (c) { return { card: c }; }), [], '點一張牌，讓他捨棄。').then(done);
    },
    discard: function (req) {
      var sel = [], why = { limit: '手牌上限六張', shitan: '試探：依身分棄一張手牌', gongkai: '公開文本：棄一張手牌', suanji: '算計：展示不出相同顏色的手牌，棄一張', kaowen: '拷問：捨棄兩張手牌', guyong: '僱傭關係：雇主收到假情報，棄一張', diaoling: '凋零：棄兩張手牌' }[req.why] || '';
      function show() {
        UI.prompt((why ? why + '。' : '') + '請選 ' + req.n + ' 張手牌棄掉（已選 ' + sel.length + ' 張）', true);
        setHand(function () { return true; }, function (c) {
          var i = sel.indexOf(c.id);
          if (i >= 0) sel.splice(i, 1); else { if (sel.length >= req.n) sel.shift(); sel.push(c.id); }
          show();
        }, sel.slice());
        UI.buttons([{ label: '確定棄牌', cls: 'primary', disabled: sel.length !== req.n, fn: function () { done(sel.slice()); } }]);
      }
      show();
    }
  };

  // ---------- 開始一局 ----------
  // ---------- 字太長時自動縮小（2026-11-27 手機版：「進入情報傳遞」「響應：帽子戲法」超出按鈕、特工任務第三行被切掉）----------
  UI._fitGen = 0;
  UI._layoutGen = 0;
  UI.fitText = function () {
    UI._fitQ = 0;
    var gen = UI._fitGen || 0;
    var bs = document.querySelectorAll('#btns .btn, #modal .btn, #gridpick .btn, #dirpick .btn, #toast .btn, #menu .btn, #tutbox .btn, #cardlist .btn');
    for (var i = 0; i < bs.length; i++) {
      var b = bs[i];
      if (!b.offsetParent) continue;
      var k = gen + '|' + b.textContent + '|' + b.clientWidth;
      if (b._fitKey === k) continue;
      b._fitKey = k;
      if (b.style.fontSize) { b.style.fontSize = ''; b.style.letterSpacing = ''; }
      if (b.scrollWidth <= b.clientWidth + 1) continue;
      var fs = parseFloat(getComputedStyle(b).fontSize), r = Math.max(0.55, (b.clientWidth - 2) / b.scrollWidth);
      b.style.letterSpacing = '0'; b.style.fontSize = (fs * r).toFixed(1) + 'px';
      for (var gd = 0; gd < 6 && r > 0.55 && b.scrollWidth > b.clientWidth + 1; gd++) { r *= 0.93; b.style.fontSize = (fs * r).toFixed(1) + 'px'; }
    }
    var nt = document.querySelector('#me .me-note');
    if (nt && nt.offsetParent) {
      var nk = gen + '|' + (nt.dataset.k || nt.innerHTML) + '|' + nt.clientHeight;
      if (nt._fitKey !== nk) {
        nt._fitKey = nk;
        if (nt.style.fontSize) nt.style.fontSize = '';
        if (nt.scrollHeight > nt.clientHeight + 1) {
          var f0 = parseFloat(getComputedStyle(nt).fontSize), k2 = 1;
          while (k2 > 0.64 && nt.scrollHeight > nt.clientHeight + 1) { k2 -= 0.06; nt.style.fontSize = (f0 * k2).toFixed(1) + 'px'; }
        }
      }
    }
  };
  UI.fitSoon = function () { if (!UI._fitQ) UI._fitQ = requestAnimationFrame(UI.fitText); };
  UI.fitWatch = function () {
    if (UI._fitObs || !window.MutationObserver) return;
    UI._fitObs = new MutationObserver(function () { UI.fitSoon(); });
    ['btns', 'modal', 'gridpick', 'dirpick', 'toast', 'menu'].forEach(function (id) {
      var el0 = $(id);
      if (el0) UI._fitObs.observe(el0, { childList: true, subtree: true, characterData: true });
    });
    window.addEventListener('resize', function () { UI._fitGen = (UI._fitGen || 0) + 1; UI.fitSoon(); });
  };
  UI.init = function (g, o) {
    UI.fitWatch();
    UI.game = g; UI.me = o.humanSeat; UI.guess = {}; UI.coverSeen = false; UI.pending = null; UI.handState = null; UI.tgt = UI.tgtIntel = UI.tgtWhy = null;
    var cm = UI._cardMap = {};
    var regCards = function (arr) { if (arr) for (var ci = 0; ci < arr.length; ci++) if (arr[ci]) cm[arr[ci].id] = arr[ci]; };
    regCards(g.deck); regCards(g.discard); regCards(g.removed);
    g.players.forEach(function (pl) { regCards(pl.hand); regCards(pl.intel); });
    if (g.transit && g.transit.card) cm[g.transit.card.id] = g.transit.card;
    var hEl = $('hand');
    hEl.innerHTML = ''; hEl._nodes = null; hEl._idSig = ''; hEl._gapGen = -1; hEl._gapN = 0; hEl._handKey = ''; hEl._handSt = null;
    delete $('deckinfo').dataset.k; delete $('phases').dataset.k; delete $('prompt').dataset.k;
    UI._layoutGen = (UI._layoutGen || 0) + 1; UI._fitGen = (UI._fitGen || 0) + 1;
    $('log').innerHTML = ''; $('modal').classList.add('hidden'); $('modal').innerHTML = ''; $('toast').classList.add('hidden'); $('toast').classList.remove('wait');
    if (UI.toastWaitKey) { document.removeEventListener('keydown', UI.toastWaitKey, true); UI.toastWaitKey = null; }   // 上一局還停在說明框就離開了
    Object.keys(UI.sayTimers || {}).forEach(function (k) { clearTimeout(UI.sayTimers[k]); });
    UI.clues = {}; UI.tags = {}; UI.says = {}; UI.sayTimers = {}; UI.skillSeen = {}; UI.links = [];
    $('gridpick').classList.add('hidden'); $('gridpick').innerHTML = '';
    $('idintro').className = 'hidden'; $('idintro').innerHTML = '';
    $('dirpick').className = 'hidden'; $('dirpick').innerHTML = ''; UI.closeNote();
    if (UI.closeCampHint) UI.closeCampHint();
    if (UI.clearEndgameFx) UI.clearEndgameFx();
    $('fx').innerHTML = ''; UI.clearPlayed(); UI.clearPath(); UI.buttons([]); UI.prompt('');
    UI.feedEl().innerHTML = '';
    UI.buildFrames(); UI.renderAll(); UI.layoutSeats(true);   // 內容填好後再排一次，高度才準
    if (UI.preloadMatchArt) UI.preloadMatchArt(g);
    g.on(UI.onEvent);
  };
  UI.controller = { ask: function (g, p, req) { return UI.ask(g, p, req); } };

})(FS);
