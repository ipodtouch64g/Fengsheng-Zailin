// 風聲再臨：卡牌一覽與每張功能牌的教學關（使用者 2026-11-24：「卡牌一覽上有教學模式，然後可以進行使用卡牌，手把手教會」「想要選擇鎖定教學就找鎖定卡」）。
// 關卡設計依「風聲再臨 新手教學關卡設計」文件：第一章基礎（2026-11-27 加）＋第二章每張功能牌一關（文件的第四章，使用者要求改成 2-x）。教學照常跑真正的遊戲引擎：開局改用固定牌局、電腦改用劇本，
// 玩家每一步只開放該做的那個動作（其他選項不給；做錯就提示再來一次）。暗幕只是畫面，不擋點擊。
var FS = globalThis.FS || (globalThis.FS = {});
(function (S) {
  'use strict';
  var T = S.Tut = { lessons: [], byId: {}, active: null };

  // ---------- 關卡資料的寫法 ----------
  // say＝看（按「下一步」）；ask＝做（等玩家被問到這種決定，只開放 allow）；on＝等引擎發生某件事後說明；
  // act＝直接改牌局；reask＝在出牌階段讓引擎重新問一次（改過牌局後）；note＝等玩家在陣營筆記標記；end＝過關。
  function say(text, spot, o) { return Object.assign({ k: 'say', text: text, spot: spot || [] }, o || {}); }
  function ask(type, allow, text, spot, o) { return Object.assign({ k: 'ask', type: type, allow: allow, text: text, spot: spot || [] }, o || {}); }
  function on(type, when, text, spot, o) { return Object.assign({ k: 'on', type: type, when: when, text: text, spot: spot || [] }, o || {}); }
  function act(fn) { return { k: 'act', fn: fn }; }
  function reask() { return { k: 'reask' }; }
  function note(seat, camp, text) { return { k: 'note', seat: seat, camp: camp, text: text, spot: [{ guess: seat }] }; }
  function tap(sel, text, spot) { return { k: 'tap', sel: sel, text: text, spot: spot || [sel] }; }   // 等玩家點畫面上的某個東西（例如身分旗）
  function end(text) { return { k: 'end', text: text }; }
  function L(o) { o.n = o.n || 4; T.lessons.push(o); T.byId[o.id] = o; }
  function seatIs(s) { return function (d) { return d.seat === s; }; }
  function has(p, id) { return p.hand.some(function (c) { return c.id === id; }); }
  // 把某張牌（不管在牌庫、棄牌堆或誰手上）放到 seat 的情報區
  function toIntel(g, seat, id) {
    var c = null;
    [g.deck, g.discard].forEach(function (a) { for (var i = 0; i < a.length; i++) if (a[i].id === id) { c = a.splice(i, 1)[0]; return; } });
    g.players.forEach(function (p) { [p.hand, p.intel].forEach(function (a) { for (var i = 0; i < a.length; i++) if (a[i].id === id) c = a.splice(i, 1)[0]; }); });
    if (c) g.players[seat].intel.push(c);
  }
  var QIAN = '<b class="camp-qian">潛伏</b>', JUN = '<b class="camp-jun">軍情</b>';
  // 座位：0＝你（下方），1＝夜鶯（右），2＝灰狼（上），3＝黑貓（左）。情報往右手邊傳＝0→1→2→3。

  // ===== 第一章 基礎（使用者 2026-11-27：桌面、陣營、角色卡、真假情報、每回合必傳一張、情報與牌名無關、密電／文本／直達）=====
  // 內容依「風聲再臨 新手教學關卡設計」文件第一、二章；卡牌教學原本是第四章（4-x），依使用者要求改成第二章（2-x）
  var ROLE_NOTE = '角色技能這個教學不教：每位角色的打法按角色圖上的黃色「！」看攻略。';
  L({ id: 'b-table', code: '1-1', title: '認識牌桌', ids: ['qian', 'jun', 'qian', 'jun'], start: 0,
    hands: { 0: [12, 41, 43], 1: [50, 63], 2: [35, 64], 3: [13, 85] }, intel: { 0: [11], 1: [16], 2: [21] }, deck: [58, 86],
    steps: [
      on('turnStart', seatIs(0), '歡迎來到《風聲再臨》！先認識牌桌。<br>下方是<b>你的玩家欄</b>，其他三位玩家（電腦）照座位坐在右、上、左。', [{ seat: 0 }]),
      say('每位玩家的框上有座位號碼、名字和頭像。下面一排數字依序是：<b>手牌數、紅色情報、藍色情報、假情報</b>的張數。', [{ seat: 1 }, { seat: 2 }, { seat: 3 }]),
      say('情報收下後放在玩家面前的<b>情報格</b>，大家都看得到。', [{ intel: 1 }, { intel: 2 }]),
      say('這是你的玩家欄：左上角是你的<b>身分旗</b>，旁邊是你的手牌數與三種情報的張數，下面寫你的陣營與目標。', [{ seat: 0 }]),
      say('這是你的<b>手牌</b>。每張牌可以「用」（發揮牌上的功能），也可以「當情報傳出」。', ['hand']),
      say('左上角是<b>牌庫</b>和<b>棄牌</b>的張數，還有現在是第幾回合。抽牌從牌庫抽；用過、棄掉的牌進棄牌堆。', ['#deckinfo']),
      say('這一條是<b>回合流程</b>：回合開始 → 抽牌 → 出牌 → 情報傳出 → 情報到達 → 情報接收 → 回合結束。亮著的是現在的階段。', ['#phasebar']),
      say('右邊是<b>情報紀錄</b>：誰做了什麼都寫在這裡，看不懂剛剛發生什麼時翻這裡。', ['#side']),
      end('牌桌：上面是其他玩家、下面是你的玩家欄與手牌；左上角看牌庫與棄牌，下方看回合流程，右邊看紀錄。')
    ] });

  L({ id: 'b-camp', code: '1-2', title: '陣營與勝利', ids: ['qian', 'jun', 'qian', 'jun'], start: 2,
    hands: { 0: [41, 63], 1: [42], 2: [44, 43], 3: [16] }, intel: { 0: [11, 12], 1: [15, 37] }, deck: [35, 38],
    ai: { 2: { main: ['send'], intel: { cardId: 44, mode: 'wen', dir: 1 } }, 3: { arrive: 'reject' } },
    steps: [
      say('這場仗分兩個陣營：' + JUN + '（藍）和' + QIAN + '（紅）。<b>你是潛伏</b>。<br>你的身分只有你自己知道；別人的身分要靠猜。', ['#me .me-flag']),
      tap('#me .me-flag', '點一下你的<b>身分旗</b>，再看一次身分說明（看完點一下畫面關掉）。', ['#me .me-flag']),
      say('同一個陣營的人<b>一起贏、一起輸</b>。<br>怎麼贏？<b>同一個人面前收滿 3 張自己陣營顏色的情報</b>，他的整個陣營就獲勝。你面前已經有 2 張紅色。', [{ intel: 0 }]),
      say('右邊的夜鶯面前有 2 張藍色。3 張要收在<b>同一個人</b>面前才算，不是全隊加起來。', [{ intel: 1 }]),
      say('另外還有<b>特工</b>：不屬於紅藍兩邊，要完成自己角色卡上的機密任務才獲勝。主選單可以選要不要有特工（7、8 人局一定有）。教學不發特工。', []),
      on('send', seatIs(2), '來看一次：上方的灰狼傳出一張<b>紅色文本</b>（翻開的，大家都看得到顏色）。', ['transit']),
      on('reject', seatIs(3), '左邊的黑貓拒收，情報往下傳到你面前。', [{ seat: 3 }, 'transit']),
      ask('arrive', 'accept', '紅色正是你要的。按「接收」。', ['btns', 'transit']),
      on('over', null, '你面前湊滿 3 張紅色，<b>潛伏陣營獲勝</b>——跟你同陣營的人也一起贏。', [{ intel: 0 }]),
      end('身分只有自己知道；同陣營的人一起贏、一起輸。同一個人面前收滿 3 張自己陣營顏色的情報就獲勝。')
    ] });

  L({ id: 'b-intel', code: '1-3', title: '真情報與假情報', ids: ['qian', 'jun', 'qian', 'jun'], start: 1, known: [1],
    hands: { 0: [12, 16, 13, 55], 1: [14, 41], 2: [42], 3: [43] }, intel: { 0: [21, 22], 1: [24, 74] }, deck: [35, 38],
    ai: { 1: { main: ['send'], intel: { cardId: 14, mode: 'mi', dir: 1 } }, 2: { arrive: 'reject' }, 3: { arrive: 'reject' } },
    steps: [
      say('每張牌的<b>顏色</b>，就是它當情報時的顏色。這張是<b>紅色</b>：' + QIAN + '的<b>真情報</b>。', [{ card: 12 }]),
      say('這張是<b>藍色</b>：' + JUN + '的真情報。', [{ card: 16 }]),
      say('這張是<b>黑色</b>（畫面上是灰色）：<b>假情報</b>。牌庫 87 張裡有 42 張是假情報，收到假情報很常見。', [{ card: 13 }]),
      say('這張是<b>紅藍雙色</b>（全牌庫只有 3 張機密文件）：潛伏收到算紅色、軍情收到算藍色，只算一張真情報。<br><b>紅、藍、雙色都是真情報；黑色是假情報。</b>', [{ card: 55 }]),
      say('你面前已經有 <b>2 張假情報</b>。<b>存滿 3 張假情報就死亡</b>：手牌和情報都丟掉，身分公開。', [{ intel: 0 }]),
      say('右邊的夜鶯（' + JUN + '）面前也有 2 張假情報。', [{ intel: 1 }]),
      on('send', seatIs(1), '夜鶯傳出一張<b>密電</b>：蓋著傳，看不到顏色。', ['transit']),
      ask('arrive', 'reject', '情報到你面前，看不到顏色。你已經有 2 張假情報，再收 1 張假的就死：按「拒收」。', ['btns', 'transit']),
      on('death', seatIs(1), '大家都拒收，情報繞回夜鶯，他必須接收——是<b>假情報</b>，他的第 3 張，死亡。', [{ seat: 1 }]),
      end('紅、藍、雙色是真情報，黑色是假情報。收滿 3 張自己顏色就獲勝，存滿 3 張假情報就死亡（兩件事同時發生時先算獲勝）。')
    ] });

  L({ id: 'b-role', code: '1-4', title: '角色卡', ids: ['qian', 'jun', 'qian', 'jun'], start: 0,
    roles: { 0: { id: 'beileimao', hidden: true }, 1: { id: 'dameinv' }, 2: { id: 'emeifeng', hidden: true }, 3: { id: 'liujie' } },
    hands: { 0: [12, 41], 1: [42], 2: [43], 3: [16] }, deck: [35, 38],
    steps: [
      on('turnStart', seatIs(0), '開了「角色牌」時，每位玩家有一張<b>角色卡</b>：頭像換成角色，每個角色有自己的<b>技能</b>和<b>機密任務</b>。開局每人抽幾張角色，選一張。', [{ seat: 0 }, { seat: 1 }, { seat: 2 }, { seat: 3 }]),
      say('右邊夜鶯的角色是<b>大美女</b>，翻開的：大家都看得到他是誰、有什麼技能。滑鼠停在頭像上（手機長按）可以看技能。', [{ seat: 1 }]),
      say('上方灰狼的角色<b>面朝下</b>：卡上標「狀態」的角色可以選擇蓋著，別人看不到是誰。有些技能要翻開或蓋回角色才能發動。', [{ seat: 2 }]),
      say('你的角色是<b>貝雷帽</b>，現在蓋著：只有你自己看得到（頭像變暗、標「隱藏中」）。', [{ seat: 0 }]),
      say(ROLE_NOTE + '上方的「！ 角色」按鈕可以查全部角色。', ['#btn-guide2']),
      end('角色卡給每個人不同的技能；狀態角色可以蓋著。剛開始玩，可以在主選單把「角色牌」選「不用（新手）」，用探員照片玩，規則完全一樣。')
    ] });

  L({ id: 'b-must', code: '1-5', title: '每回合必傳一張', ids: ['qian', 'jun', 'qian', 'jun'], start: 0,
    hands: { 0: [41, 70, 85, 30], 1: [42], 2: [43], 3: [16] }, deck: [58, 86],
    ai: { 2: { arrive: 'accept' } },
    steps: [
      say('每個回合依序是：<b>抽牌 → 出牌 → 傳出情報 → 回合結束</b>（看下方的流程列）。', ['#phasebar']),
      on('draw', seatIs(0), '回合一開始，先從牌庫抽 2 張牌。', ['hand', '#deckinfo']),
      say('現在是<b>出牌階段</b>：有光框的牌可以「用」，發揮牌上的功能，張數不限，也可以一張都不用。', ['hand'], { show: true, atAsk: 'main' }),
      say('但是不管用了幾張，<b>每個回合一定要傳出一張情報</b>。按「進入情報傳遞」就是對大家宣告「我要傳了」，按下去就不能再用牌。<br>（手上沒有牌時，會從牌庫頂翻一張當情報傳出。）', []),
      ask('main', { send: true }, '這一關不用牌，直接按「進入情報傳遞」。', ['btns']),
      say('<b>情報跟牌名無關</b>：任何一張牌都能當情報傳出，這時只看牌上的<b>顏色</b>和<b>傳遞方式</b>（密電／文本／直達）。牌名寫什麼都不管，牌上的功能也<b>不會發生</b>。', ['hand'], { atAsk: 'intel' }),
      say('例如這張《鎖定》，當情報時只是一張<b>藍色密電</b>，不會鎖定任何人。', [{ card: 70 }], { atAsk: 'intel' }),
      ask('intel', { card: 85, mode: 'mi', dir: 1 }, '這張《識破》當情報是<b>紅色密電</b>——紅色是你的顏色。點它 →「當情報傳出」。', [{ card: 85 }]),
      on('receive', seatIs(2), '密電往右手邊傳：夜鶯拒收，上方的灰狼收下了這張紅色情報。「識破」這個牌名完全沒有作用。', [{ seat: 2 }]),
      end('每回合一定要傳出一張情報；情報只看顏色和傳遞方式，跟牌名、牌的功能無關。要用的牌請在傳出之前先用。')
    ] });

  L({ id: 'b-mi', code: '1-6', title: '密電', ids: ['qian', 'jun', 'qian', 'jun'], start: 1,
    hands: { 0: [63, 43], 1: [16, 41], 2: [42], 3: [64] }, deck: [35, 38],
    ai: { 1: { main: ['send'], intel: { cardId: 16, mode: 'mi', dir: 1 } }, 2: { arrive: 'reject' }, 3: { arrive: 'reject' } },
    steps: [
      on('turnStart', seatIs(1), '這一關看<b>密電</b>怎麼走。現在是右邊<b>夜鶯</b>的回合。', [{ seat: 1 }]),
      on('send', seatIs(1), '夜鶯傳出一張<b>密電</b>：<b>蓋著</b>傳，除了他自己，誰都看不到顏色。牌上寫「密」的就是密電。', ['transit']),
      on('arrive', seatIs(2), '密電從傳出者的<b>下一位</b>開始，依序經過每個人面前（沒有箭頭的一律往右手邊）。現在到灰狼面前，他可以<b>接收</b>或<b>拒收</b>。', [{ seat: 2 }, 'transit']),
      on('reject', seatIs(2), '灰狼拒收，情報傳給下一位。', [{ seat: 3 }, 'transit']),
      ask('arrive', 'reject', '到你面前了。看不到顏色時，拒收比較安全。按「拒收」。', ['btns', 'transit']),
      on('arrive', seatIs(1), '大家都拒收，情報<b>繞回傳出者</b>夜鶯。繞回來的情報，傳出者<b>必須自己接收</b>。', [{ seat: 1 }, 'transit']),
      on('receive', seatIs(1), '夜鶯收下了：是<b>藍色</b>。如果他是軍情，這就是「繞一圈回到自己」的收法。', [{ intel: 1 }]),
      end('密電蓋著傳，從下一位開始依序經過每個人；每個人可以接收或拒收，大家都拒收就回到傳出者，他必須接收。')
    ] });

  // 1-7 使用者 2026-11-27：「收藍的一定是軍情這一點太奇怪了，潛伏也能收，且有防守意識問題」——改教防守，收什麼只是線索
  L({ id: 'b-wen', code: '1-7', title: '文本', ids: ['qian', 'jun', 'qian', 'jun'], start: 3,
    hands: { 0: [63, 43], 1: [41], 2: [42], 3: [47, 64] }, intel: { 1: [15, 37] }, deck: [35, 38],
    ai: { 3: { main: ['send'], intel: { cardId: 47, mode: 'wen', dir: 1 } } },
    steps: [
      on('turnStart', seatIs(3), '這一關看<b>文本</b>。現在是左邊<b>黑貓</b>的回合。', [{ seat: 3 }]),
      on('send', seatIs(3), '黑貓傳出一張<b>文本</b>：<b>翻開</b>傳，全場都看得到它是<b>藍色</b>。牌上寫「文」的就是文本。路線和密電一樣，從下一位開始依序經過（這次第一個就是你）。', ['transit']),
      say('藍色不是你（' + QIAN + '）要的顏色，但收下也<b>不會扣分</b>。先看下一位：右邊的<b>夜鶯</b>面前已經有 2 張藍色。你拒收的話，情報就往他那裡走；如果他是' + JUN + '，收下就贏了。', [{ intel: 1 }, 'transit'], { atAsk: 'arrive' }),
      ask('arrive', 'accept', '這時潛伏常常<b>自己收下藍色</b>，把它擋下來（防守）。按「接收」。', ['btns', 'transit']),
      on('receive', seatIs(0), '你收下了這張藍色，夜鶯拿不到了。', [{ intel: 0 }]),
      end('文本翻開傳，全場都看得到顏色。誰收、誰拒收是猜身分的<b>線索，不是證據</b>：收藍色的可能是要湊色的' + JUN + '，也可能是像你這樣防守的' + QIAN + '。')
    ] });

  L({ id: 'b-zhi', code: '1-8', title: '直達', ids: ['qian', 'jun', 'qian', 'jun'], start: 0, known: [1],
    hands: { 0: [77, 63], 1: [42], 2: [43], 3: [16] }, deck: [35, 38],
    steps: [
      say('這一關教<b>直達</b>：蓋著傳，<b>直接交給你指定的一個人</b>，不經過其他人。牌上寫「直」的就是直達。', [{ card: 77 }], { show: true, atAsk: 'main' }),
      ask('main', { send: true }, '按「進入情報傳遞」。', ['btns']),
      ask('intel', { card: 77, mode: 'zhi', target: 1 }, '這張《離間》當情報是<b>黑色直達</b>。點它 →「當情報傳出」→ 點右邊的<b>夜鶯</b>（' + JUN + '）。', [{ card: 77 }, { seat: 1 }]),
      on('reject', seatIs(1), '夜鶯<b>拒收</b>了。直達被拒收，情報<b>直接回到傳出者</b>——也就是你。', [{ seat: 1 }, 'transit']),
      ask('arrive', 'accept', '回到傳出者的情報<b>必須接收</b>，只剩「接收」可以按。', ['btns', 'transit'], { when: function (req) { return !!req.returned; } }),
      on('receive', seatIs(0), '你收下了自己傳出的假情報。', [{ intel: 0 }]),
      end('直達只交給一個人，他拒收就回到你面前、你必須接收。要把假情報直達給對手，得先讓他不能拒收——2-6「鎖定」教這一招。')
    ] });

  L({ id: 'b-turn', code: '1-9', title: '轉向與加密', ids: ['qian', 'jun', 'jun', 'qian'], start: 0, known: [1, 2, 3],
    hands: { 0: [76, 63], 1: [42], 2: [43], 3: [16] }, intel: { 2: [74, 22] }, deck: [35, 38],
    ai: { 3: { arrive: 'accept' } },
    steps: [
      say('有些牌上有<b>轉向箭頭</b>：當密電或文本傳出時，可以選往右手邊或往左手邊傳。沒有箭頭的一律往右手邊；直達是指定人，箭頭沒影響。', [{ card: 76 }], { show: true, atAsk: 'main' }),
      say('你的隊友是左邊的<b>黑貓</b>（' + QIAN + '）。往右手邊傳，要先經過兩個' + JUN + '；往左手邊傳，黑貓第一個拿到。', [{ seat: 3 }, { seat: 1 }, { seat: 2 }]),
      ask('main', { send: true }, '按「進入情報傳遞」。', ['btns']),
      ask('intel', { card: 76, mode: 'mi', dir: -1, pickDir: true }, '點這張紅色密電（有箭頭）→「當情報傳出」→ 選<b>往左手邊</b>。', [{ card: 76 }], { hint: '要選「往左手邊」，讓黑貓第一個拿到。' }),
      on('receive', seatIs(3), '黑貓第一個拿到，收下了這張紅色情報。', [{ seat: 3 }]),
      say('另一個記號是<b>加密</b>（鎖頭）：加密的情報收下後<b>不能被《燒毀》燒掉</b>。上方灰狼面前那張加密的假情報，誰都燒不掉。', [{ intel: 2 }]),
      end('方向決定誰先拿到情報（太會挑方向也會暴露自己）；加密的假情報燒不掉。接下來第二章，每張功能牌各一關。')
    ] });

  // ===== 第二章 每張功能牌一關 =====
  // ===== A. 自己回合用的牌 =====
  L({ id: 'shitan', card: 'shitan', code: '2-1', title: '試探', ids: ['qian', 'jun', 'qian', 'jun'], start: 0,
    hands: { 0: [31, 26, 49, 63], 1: [41, 13], 2: [42, 16], 3: [43, 12] }, deck: [58, 86],
    ai: { 3: { choose: 'say' } },
    steps: [
      say('你是' + QIAN + '（紅色陣營）。這一關教【試探】：它能問出別人的身分，被試探的人<b>一定要照自己真實的身分</b>做牌上寫的事。', [{ card: 31 }, { card: 26 }]),
      say('先用這張「抽棄版」：牌上寫「' + JUN + '抽一張牌，其他人棄一張手牌」。', [{ card: 31 }]),
      ask('main', { use: 31, target: 1 }, '點這張試探 →「使用試探」→ 點右邊的<b>夜鶯</b>。', [{ card: 31 }, { seat: 1 }]),
      on('draw', function (d) { return d.seat === 1 && d.why === 'shitan'; }, '夜鶯<b>抽了一張牌</b>。照牌上寫的，只有軍情會抽牌，所以他是' + JUN + '。<br>牌面只有你們兩個看得到，其他人只看到他抽了一張。', [{ seat: 1 }]),
      say('第二種是「說暗語版」：對方可以說出自己身分對應的那句話，或讓你從他手牌隨機抽一張（不表態）。三張說暗語版的對照表都不一樣，要看你手上這張。', [{ card: 26 }]),
      ask('main', { use: 26, target: 3 }, '對左邊的<b>黑貓</b>使用這張說暗語版試探。', [{ card: 26 }, { seat: 3 }]),
      on('say', seatIs(3), '黑貓說「我是好人」。你這張牌的對照表寫：軍情說「我是好人」，所以黑貓也是' + JUN + '。', [{ seat: 3 }]),
      end('被試探的人一定要依真實身分執行；牌面只有雙方看得到，用完移出遊戲。<br>常見誤會：抽棄版只能分出「指定的身分」和「不是」；開了特工時，「不是軍情」不等於「是潛伏」。')
    ] });

  L({ id: 'gongkai', card: 'gongkai', code: '2-2', title: '公開文本', ids: ['qian', 'jun', 'qian', 'jun'], start: 0,
    hands: { 0: [2, 1, 49], 1: [41, 13, 50], 2: [42, 16], 3: [43, 12] }, deck: [53, 35],
    ai: { 1: { arrive: 'accept', choose: 'draw1' } },
    steps: [
      say('你是' + QIAN + '。這一關教【公開文本】，它有兩種用法：當功能牌用，或當情報傳出。', [{ card: 2 }, { card: 1 }]),
      ask('main', { use: 2, target: 1 }, '<b>用法一</b>：點左邊這張藍色的公開文本 →「使用公開文本」→ 點<b>夜鶯</b>。你把這張牌交給他，換走他隨機一張手牌。', [{ card: 2 }, { seat: 1 }]),
      on('swapHand', function (d) { return d.from === 0; }, '你把公開文本交給夜鶯，換來他的一張手牌（看你的手牌）。換到的如果也是公開文本，就直接捨棄。', ['hand']),
      say('<b>用法二</b>：當情報傳出。收到公開文本的人，要<b>依身分公開執行</b>牌上的動作。這張紅色的寫：「<b>潛伏只能棄一張</b>，其他人抽一張或棄一張擇一」。', [{ card: 1 }]),
      ask('main', { send: true }, '按「進入情報傳遞」。', ['btns']),
      ask('intel', { card: 1, mode: 'wen', dir: 1 }, '點這張紅色的公開文本 →「當情報傳出」。它是文本，面朝上往右手邊傳。', [{ card: 1 }]),
      on('gongkaiResult', seatIs(1), '夜鶯收下了，而且選擇<b>抽一張</b>。潛伏只能棄牌，所以他<b>一定不是潛伏</b>。', [{ seat: 1 }]),
      note(1, 'jun', '點夜鶯框右下角的「?」（陣營筆記），把他標成' + JUN + '（4 人局只有軍情和潛伏）。'),
      end('公開文本是全場都看得到的身分線索：誰收了、選了什麼，大家都看在眼裡。陣營筆記只是你自己的備忘，別人看不到。')
    ] });

  L({ id: 'weixian', card: 'weixian', code: '2-3', title: '危險情報', ids: ['qian', 'jun', 'qian', 'jun'], start: 0, known: [1],
    hands: { 0: [9, 63, 49], 1: [50, 41], 2: [42, 16], 3: [43, 12] }, deck: [64, 35],
    steps: [
      say('你是' + QIAN + '。這一關教【危險情報】。用法一：檢視一位玩家的手牌，選一張讓他捨棄。用法二：當情報時傳遞方式任選（密電／文本／直達），而且它一定是黑色的假情報。', [{ card: 9 }]),
      say('右邊的夜鶯是' + JUN + '，手上只剩 2 張，其中一張是<b>調虎離山</b>：等一下可能被他拿來破壞你的情報。先拆掉它。', [{ seat: 1 }]),
      ask('main', { use: 9, target: 1 }, '點危險情報 →「使用危險情報」→ 點<b>夜鶯</b>。', [{ card: 9 }, { seat: 1 }]),
      ask('pick', { card: 50 }, '中間是夜鶯的手牌（只有你看得到）。點<b>調虎離山</b>讓他棄掉。', ['gridpick'], { hint: '要點的是「調虎離山」那張。' }),
      on('discard', seatIs(1), '夜鶯的調虎離山被棄掉了。', [{ seat: 1 }]),
      end('傳出關鍵情報之前，先用危險情報拆掉對手的響應牌（調虎離山、截獲、識破…），最安全。')
    ] });

  L({ id: 'zengyuan', card: 'zengyuan', code: '2-4', title: '增援', ids: ['qian', 'jun', 'qian', 'jun'], start: 0,
    hands: { 0: [41, 63, 49], 1: [13], 2: [16], 3: [12] }, intel: { 0: [21, 22] }, deck: [35, 53, 64, 50, 83],
    steps: [
      say('你是' + QIAN + '。這一關教【增援】：抽一張牌，<b>你每存有一張假情報，就多抽一張</b>。你面前已經有 2 張假情報。', [{ card: 41 }, { intel: 0 }]),
      ask('main', { use: 41 }, '點增援 →「使用增援」。', [{ card: 41 }]),
      on('draw', function (d) { return d.seat === 0 && d.why === 'zengyuan'; }, '抽了 1＋2＝<b>3 張</b>。', ['hand']),
      end('假情報越多越好用；手上缺燒毀、轉移這些保命牌時，用它來找。')
    ] });

  L({ id: 'jimi', card: 'jimi', code: '2-5', title: '機密文件', ids: ['qian', 'jun', 'qian', 'jun'], start: 0,
    hands: { 0: [55, 50, 64], 1: [41], 2: [42], 3: [43] }, intel: { 0: [11], 1: [15], 2: [12] }, deck: [35, 83],
    steps: [
      say('你是' + QIAN + '。這一關教【機密文件】：場上全部的真情報（紅、藍、雙色）<b>超過 4 張抽 2 張、超過 7 張抽 3 張</b>；不夠就不能用，只能當情報傳。', [{ card: 55 }]),
      say('現在場上只有 3 張真情報，所以機密文件<b>沒有光框</b>，還不能用。', [{ card: 55 }, { intel: 0 }, { intel: 1 }, { intel: 2 }], { show: true, atAsk: 'main' }),
      act(function (g) { toIntel(g, 1, 16); toIntel(g, 3, 38); toIntel(g, 3, 40); }),
      say('（換一個情況）幾輪之後，場上有 <b>6 張</b>真情報了。', [{ intel: 0 }, { intel: 1 }, { intel: 2 }, { intel: 3 }]),
      reask(),
      ask('main', { use: 55 }, '機密文件現在有光框了。點它 →「使用機密文件」。', [{ card: 55 }]),
      on('draw', function (d) { return d.seat === 0 && d.why === 'jimi'; }, '場上 6 張真情報（超過 4 張），抽 2 張。', ['hand']),
      end('機密文件當情報是紅藍雙色，對兩邊都是得分。開局幾乎都拿來當情報，中後盤真情報多了才用來抽牌。')
    ] });

  // 鎖定：五個小關
  var LOCK_INTRO = '這一關教【鎖定】：自己回合、傳出情報之前，指定一位玩家，<b>這回合傳到他面前的情報他不能拒收</b>。';
  function lockDeath(s, name) { return on('death', seatIs(s), name + '收下第 3 張假情報，死亡。', [{ seat: s }]); }
  L({ id: 'suoding-a', card: 'suoding', code: '2-6a', title: '鎖定＋直達', short: '直達', ids: ['qian', 'jun', 'qian', 'jun'], start: 0, known: [1],
    hands: { 0: [70, 77, 63], 1: [41, 43], 2: [42], 3: [16] }, intel: { 1: [21, 24] }, deck: [35, 38],
    steps: [
      say('你是' + QIAN + '。' + LOCK_INTRO, [{ card: 70 }]),
      say('右邊的夜鶯是' + JUN + '，面前已經有 2 張假情報，再收 1 張就死亡。', [{ seat: 1 }, { intel: 1 }]),
      ask('main', { use: 70, target: 1 }, '點鎖定 →「使用鎖定」→ 點<b>夜鶯</b>。', [{ card: 70 }, { seat: 1 }]),
      on('lock', seatIs(1), '夜鶯被鎖定了，框上出現「鎖」。', [{ seat: 1 }]),
      ask('main', { send: true }, '按「進入情報傳遞」。', ['btns']),
      ask('intel', { card: 77, mode: 'zhi', target: 1 }, '點這張黑色的直達（離間）→「當情報傳出」→ 點<b>夜鶯</b>。', [{ card: 77 }, { seat: 1 }]),
      on('arrive', seatIs(1), '情報到夜鶯面前。他被鎖定，<b>只有「強制接收」</b>可以選。', [{ seat: 1 }]),
      on('death', seatIs(1), '夜鶯收下第 3 張假情報，死亡。<br>這就是「直達被拒收會回到自己」的解法：<b>先鎖定，再直達</b>。', [{ seat: 1 }]),
      end('鎖定只管被鎖的那個人：他不能拒收。鎖定後密電、文本、直達都能用，直達最直接（下兩關看密電與文本）。')
    ] });
  L({ id: 'suoding-b', card: 'suoding', code: '2-6b', title: '鎖定＋密電', short: '密電', ids: ['qian', 'qian', 'jun', 'jun'], start: 0, known: [1, 2],
    hands: { 0: [70, 65, 63], 1: [41], 2: [42, 43], 3: [16] }, intel: { 2: [21, 24] }, deck: [35, 38],
    ai: { 1: { arrive: 'reject' } },
    steps: [
      say('這次用<b>密電</b>。上方的灰狼是' + JUN + '，面前有 2 張假情報。密電往右手邊傳，會先經過夜鶯（你的隊友）。', [{ seat: 2 }, { intel: 2 }, { seat: 1 }]),
      ask('main', { use: 70, target: 2 }, '先鎖定上方的<b>灰狼</b>。', [{ card: 70 }, { seat: 2 }]),
      on('lock', seatIs(2), '灰狼被鎖定了。', [{ seat: 2 }]),
      ask('main', { send: true }, '按「進入情報傳遞」。', ['btns']),
      ask('intel', { card: 65, mode: 'mi', dir: 1 }, '點這張黑色密電（轉移）→「當情報傳出」。', [{ card: 65 }]),
      on('reject', seatIs(1), '情報先到夜鶯面前。他沒被鎖定，可以自己決定，他拒收了。<b>鎖定只管被鎖的那個人</b>。', [{ seat: 1 }]),
      on('arrive', seatIs(2), '到灰狼面前了：他被鎖定，只能收。', [{ seat: 2 }]),
      lockDeath(2, '灰狼'),
      end('密電會先經過中間的人，他們可以自己決定要不要收。中間的人如果先收走，被鎖定的人就碰不到這份情報。')
    ] });
  L({ id: 'suoding-c', card: 'suoding', code: '2-6c', title: '鎖定＋文本', short: '文本', ids: ['qian', 'qian', 'jun', 'jun'], start: 0, known: [1, 2],
    hands: { 0: [70, 48, 63], 1: [41], 2: [42, 43], 3: [16] }, intel: { 2: [21, 24] }, deck: [35, 38],
    ai: { 1: { arrive: 'reject' } },
    steps: [
      say('這次用<b>文本</b>（面朝上傳，大家都看得到）。灰狼一樣是' + JUN + '、有 2 張假情報。', [{ seat: 2 }, { intel: 2 }]),
      ask('main', { use: 70, target: 2 }, '鎖定上方的<b>灰狼</b>。', [{ card: 70 }, { seat: 2 }]),
      on('lock', seatIs(2), '灰狼被鎖定了。', [{ seat: 2 }]),
      ask('main', { send: true }, '按「進入情報傳遞」。', ['btns']),
      ask('intel', { card: 48, mode: 'wen', dir: 1 }, '點這張黑色文本（調包）→「當情報傳出」。', [{ card: 48 }]),
      on('reject', seatIs(1), '大家都看得到它是假情報，中間的夜鶯當然拒收。', [{ seat: 1 }, 'transit']),
      on('arrive', seatIs(2), '公開也沒關係，反正灰狼被鎖定、不能拒收。', [{ seat: 2 }]),
      lockDeath(2, '灰狼'),
      end('鎖定後用文本也行：中間的人一定會拒收假情報，所以一定會到被鎖定的人面前。')
    ] });
  function diaohuAt(actor) {   // 黑貓：有人要接收時，用調虎離山救他的隊友
    return function (g, p, req) { if (req.trig.kind === 'accept' && req.trig.actor === actor && !req.top && has(p, 50)) return { type: 'use', cardId: 50 }; };
  }
  L({ id: 'suoding-d', card: 'suoding', code: '2-6d', title: '鎖定遇上調虎離山', short: '遇上調虎離山', ids: ['qian', 'jun', 'qian', 'jun'], start: 0, known: [1, 3],
    hands: { 0: [70, 77, 63], 1: [41, 43], 2: [42], 3: [50, 16] }, intel: { 1: [21, 24] }, deck: [35, 38],
    ai: { 3: { respond: diaohuAt(1) } },
    steps: [
      say('和 2-6a 一樣：夜鶯是' + JUN + '、有 2 張假情報。但這次假設他的隊友<b>黑貓</b>手上有《調虎離山》。照上次的打法再來一次。', [{ seat: 1 }, { seat: 3 }]),
      ask('main', { use: 70, target: 1 }, '鎖定<b>夜鶯</b>。', [{ card: 70 }, { seat: 1 }]),
      on('lock', seatIs(1), '夜鶯被鎖定了。', [{ seat: 1 }]),
      ask('main', { send: true }, '按「進入情報傳遞」。', ['btns']),
      ask('intel', { card: 77, mode: 'zhi', target: 1 }, '把黑色直達（離間）傳給<b>夜鶯</b>。', [{ card: 77 }, { seat: 1 }]),
      on('divert', seatIs(1), '黑貓打出<b>調虎離山</b>，取消了夜鶯的接收。<br>鎖定只是「不能拒收」，不是「一定收得到」。', [{ seat: 3 }, { seat: 1 }]),
      on('return', seatIs(0), '直達被調開，情報<b>回到傳出者</b>——也就是你。', ['transit']),
      ask('arrive', 'accept', '情報傳回傳出者時必須接收。按「強制接收」。', ['btns']),
      on('receive', seatIs(0), '你收下了自己傳出的假情報。', [{ intel: 0 }]),
      end('密電或文本被調虎離山調開，情報繼續往下傳；直達被調開會回到傳出者。所以先用危險情報拆掉對手的響應牌最安全，或手上留一張識破（下一關）。')
    ] });
  L({ id: 'suoding-e', card: 'suoding', code: '2-6e', title: '用識破反制調虎離山', short: '識破反制', ids: ['qian', 'jun', 'qian', 'jun'], start: 0, known: [1, 3],
    hands: { 0: [70, 77, 83], 1: [41, 43], 2: [42], 3: [50, 16] }, intel: { 1: [21, 24] }, deck: [35, 38],
    ai: { 3: { respond: diaohuAt(1) } },
    steps: [
      say('再來一次，這次你手上多了一張<b>識破</b>。', [{ card: 83 }]),
      ask('main', { use: 70, target: 1 }, '鎖定<b>夜鶯</b>。', [{ card: 70 }, { seat: 1 }]),
      on('lock', seatIs(1), '夜鶯被鎖定了。', [{ seat: 1 }]),
      ask('main', { send: true }, '按「進入情報傳遞」。', ['btns']),
      ask('intel', { card: 77, mode: 'zhi', target: 1 }, '把黑色直達（離間）傳給<b>夜鶯</b>。', [{ card: 77 }, { seat: 1 }]),
      ask('respond', { use: 83 }, '黑貓打出了<b>調虎離山</b>！點識破 →「響應：識破」，讓它無效。', [{ card: 83 }, { seat: 3 }], { when: function (req) { return !!req.top && req.top.name === 'diaohu'; } }),
      on('negate', function (d) { return d.entry.name === 'diaohu'; }, '調虎離山被識破，沒有效果。夜鶯還是得收下。', [{ seat: 1 }]),
      on('death', seatIs(1), '夜鶯收下第 3 張假情報，死亡。', [{ seat: 1 }]),
      end('識破只能響應「最後一張」打出的牌，所以要等對方出完才用。對方也可能用識破再識破你的識破。')
    ] });

  L({ id: 'shaohui', card: 'shaohui', code: '2-7', title: '燒毀', ids: ['qian', 'jun', 'qian', 'jun'], start: 0, known: [2],
    hands: { 0: [60, 63, 49], 1: [41], 2: [42], 3: [43] }, intel: { 2: [74, 21] }, deck: [35, 38],
    steps: [
      say('你是' + QIAN + '。這一關教【燒毀】：燒掉任一位玩家的一張假情報，<b>有加密標記的不能燒</b>。自己回合中，或任何響應時機都能用（例如有人收到假情報時）。', [{ card: 60 }]),
      say('上方的灰狼是你的隊友（' + QIAN + '），面前有 2 張假情報，再 1 張就會死。其中一張有<b>加密</b>標記。', [{ seat: 2 }, { intel: 2 }]),
      ask('main', { use: 60, intel: { seat: 2, cardId: 21 } }, '點燒毀 →「使用燒毀」→ <b>先點灰狼</b> → 再在中間方格點那張假情報。<b>加密的那張不會出現在方格裡</b>。', [{ card: 60 }, { seat: 2 }, 'gridpick']),
      on('burn', seatIs(2), '灰狼的一張假情報被燒掉了。加密那張還在，燒不掉。', [{ intel: 2 }]),
      end('燒毀可以燒自己的（保命），也可以燒隊友的。對手收到加密的假情報，就沒辦法救。')
    ] });

  // ===== B. 傳遞中用的牌 =====
  L({ id: 'mimi', card: 'mimi', code: '2-8', title: '秘密下達', ids: ['qian', 'jun', 'qian', 'jun'], start: 1, known: [1],
    hands: { 0: [21, 63], 1: [77, 73, 64], 2: [42], 3: [43] }, deck: [35, 38],
    ai: { 1: { main: ['send'], intel: { cardId: 77, mode: 'zhi', target: 2 } } },
    steps: [
      on('turnStart', seatIs(1), '你是' + QIAN + '。這一關教【秘密下達】：別人按下「進入情報傳遞」宣告傳出時，對他宣言一個暗號，<b>他必須傳出對應顏色的情報</b>；他沒有那種顏色，就讓你檢視他的手牌。', [{ card: 21 }]),
      ask('respond', { use: 21, arg: 1 }, '夜鶯（' + JUN + '）宣告傳出了。點秘密下達 →「響應：秘密下達」→ 選「<b>看雨＝假情報</b>」，逼他傳假情報。<br>每張秘密下達的對照表都不一樣，要看你手上這張。', [{ card: 21 }, { seat: 1 }],
        { when: function (req) { return req.trig.kind === 'announce'; }, hint: '這張牌的「看雨」才是假情報，選它。' }),
      on('send', seatIs(1), '暗號生效：夜鶯<b>必須傳出一張黑色情報</b>。他傳出的這份，你知道是假情報（別人不知道）。', [{ seat: 1 }, 'transit']),
      end('暗號的意思只有你們兩個看得到，用完移出遊戲。多人可以疊，依打出的先後一張一張結算：第一張生效後，後面的沒有效果。')
    ] });

  L({ id: 'poyi', card: 'poyi', code: '2-9', title: '破譯', ids: ['qian', 'jun', 'jun', 'qian'], start: 3, known: [3],
    hands: { 0: [13, 63], 1: [42], 2: [43], 3: [73, 41] }, intel: { 0: [11, 12] }, deck: [35, 38],
    ai: { 3: { main: ['send'], intel: { cardId: 73, mode: 'mi', dir: 1 } } },
    steps: [
      on('turnStart', seatIs(3), '你是' + QIAN + '。這一關教【破譯】：檢視一份沒翻開的情報（密電或直達）。情報到你面前時，或情報在別人面前的響應時機都能用。<br>你面前有 2 張紅色，<b>再收 1 張紅就贏</b>。', [{ intel: 0 }, { card: 13 }]),
      ask('arrive', { use: 13 }, '黑貓的密電到你面前了，內容不明。先用<b>破譯</b>：點破譯 →「使用破譯」。', [{ card: 13 }, 'transit']),
      on('peek', seatIs(0), '你看到了：是<b>紅色</b>！別人只知道你看過，不知道內容。', ['transit']),
      ask('arrive', 'accept', '按「接收」。', ['btns']),
      on('over', null, '你收下第 3 張紅色情報，潛伏陣營獲勝！', [{ intel: 0 }]),
      end('只有你自己看得到破譯的結果。文本本來就是翻開的，不能破譯。')
    ] });

  L({ id: 'zhuanyi', card: 'zhuanyi', code: '2-10', title: '轉移', ids: ['qian', 'jun', 'qian', 'jun'], start: 3, known: [1, 3],
    hands: { 0: [64, 49], 1: [41], 2: [42], 3: [75, 48] }, intel: { 0: [22], 1: [21, 24] }, deck: [35, 38],
    ai: { 3: { main: [{ type: 'use', cardId: 75, target: 0 }, 'send'], intel: { cardId: 48, mode: 'wen', dir: 1 } } },
    steps: [
      on('turnStart', seatIs(3), '你是' + QIAN + '。這一關教【轉移】：情報傳到你面前時，指定一位別人，<b>他必須接收</b>（別人仍可響應）。', [{ card: 64 }]),
      on('lock', seatIs(0), '黑貓（' + JUN + '）鎖定了你，準備把假情報傳給你。', [{ seat: 3 }, { seat: 0 }]),
      ask('arrive', { use: 64, target: 1 }, '一張<b>黑色文本</b>到你面前，你被鎖定、不能拒收。用<b>轉移</b>：點轉移 →「使用轉移」→ 點右邊的<b>夜鶯</b>（' + JUN + '，已有 2 張假情報）。', [{ card: 64 }, { seat: 1 }]),
      on('transfer', function (d) { return d.to === 1; }, '情報被轉給夜鶯，他必須接收。', [{ seat: 1 }]),
      on('death', seatIs(1), '夜鶯收下第 3 張假情報，死亡。', [{ seat: 1 }]),
      end('被鎖定、不能拒收時，轉移是最直接的解法。被轉移的人也可以再用轉移丟給下一個人。')
    ] });

  L({ id: 'diaobao', card: 'diaobao', code: '2-11', title: '調包', ids: ['qian', 'jun', 'qian', 'jun'], start: 1, known: [1],
    hands: { 0: [13, 48, 63], 1: [16, 41], 2: [42], 3: [43] }, intel: { 1: [15, 38] }, deck: [35, 36],
    ai: { 1: { main: ['send'], intel: { cardId: 16, mode: 'mi', dir: 1 } }, 2: { arrive: 'reject' }, 3: { arrive: 'reject' } },
    steps: [
      on('turnStart', seatIs(1), '你是' + QIAN + '。這一關教【調包】：情報繞回傳出者時（傳出者自己不能用，文本不能被換），用這張牌換掉那份情報，變成翻開的文本，由傳出者重新傳。<br>夜鶯（' + JUN + '）面前有 2 張藍色，<b>再 1 張藍就贏</b>。', [{ seat: 1 }, { intel: 1 }, { card: 48 }]),
      ask('arrive', { use: 13 }, '夜鶯的密電一路被拒收，到你面前了。先用<b>破譯</b>看看：點破譯 →「使用破譯」。', [{ card: 13 }, 'transit']),
      on('peek', seatIs(0), '是<b>藍色</b>！如果大家都拒收，它會繞回夜鶯，他必須接收——他就贏了。', ['transit']),
      ask('arrive', 'reject', '先按「拒收」，讓它繞回夜鶯。', ['btns']),
      ask('respond', { use: 48 }, '情報繞回夜鶯了。點調包 →「響應：調包」，用它換掉那份藍色情報。', [{ card: 48 }, 'transit'], { when: function (req) { return req.trig.kind === 'return'; } }),
      on('swap', function (d) { return d.by === 0; }, '藍色情報進了棄牌堆，換成你這張<b>黑色加密</b>的調包。夜鶯要把它當文本重新傳。', ['transit']),
      ask('arrive', 'reject', '這張公開的假情報傳到你面前，按「拒收」。', ['btns'], { when: function (req) { return !req.returned; } }),
      on('receive', seatIs(1), '大家都拒收，夜鶯只好自己收下這張假情報。', [{ seat: 1 }]),
      end('調包打斷「繞一圈回來收自己顏色」的套路。調包本身的顏色很重要：用紅藍的調包可能反而送對手一張。')
    ] });

  // ===== C. 響應別人的牌 =====
  L({ id: 'jiehuo', card: 'jiehuo', code: '2-12', title: '截獲', ids: ['qian', 'qian', 'jun', 'jun'], start: 2, known: [3],
    hands: { 0: [35, 63], 1: [42], 2: [44, 41], 3: [43] }, intel: { 0: [11, 12] }, deck: [36, 38],
    ai: { 2: { main: ['send'], intel: { cardId: 44, mode: 'wen', dir: 1 } }, 3: { arrive: 'accept' } },
    steps: [
      on('turnStart', seatIs(2), '你是' + QIAN + '。這一關教【截獲】：不是你的回合、別人選擇接收情報時，把那份情報移到你面前，你再決定接收或拒收。<br>你面前有 2 張紅色，<b>再 1 張就贏</b>。', [{ intel: 0 }, { card: 35 }]),
      ask('respond', { use: 35 }, '灰狼傳出一張<b>紅色文本</b>，黑貓（' + JUN + '）選擇接收，想擋你。點截獲 →「響應：截獲」把它搶過來。', [{ card: 35 }, { seat: 3 }, 'transit'], { when: function (req) { return req.trig.kind === 'accept'; } }),
      on('intercept', function (d) { return d.by === 0; }, '情報移到你面前了。', ['transit']),
      ask('arrive', 'accept', '按「接收」。', ['btns']),
      on('over', null, '你收下第 3 張紅色情報，潛伏陣營獲勝！', [{ intel: 0 }]),
      end('當回合的傳出者不能截獲。截過來的情報你也可以拒收，它從你這裡繼續往下傳。')
    ] });

  L({ id: 'diaohu', card: 'diaohu', code: '2-13', title: '調虎離山', ids: ['qian', 'qian', 'jun', 'jun'], start: 2, known: [3],
    hands: { 0: [50, 63], 1: [42], 2: [46, 41], 3: [43] }, intel: { 3: [15, 38] }, deck: [35, 36],
    ai: { 2: { main: ['send'], intel: { cardId: 46, mode: 'wen', dir: 1 } }, 3: { arrive: 'accept' } },
    steps: [
      on('turnStart', seatIs(2), '你是' + QIAN + '。這一關教【調虎離山】：別人接收情報時，取消這次接收。密電、文本繼續往下傳；直達回到傳出者。<br>左邊的黑貓（' + JUN + '）面前有 2 張藍色。', [{ seat: 3 }, { intel: 3 }, { card: 50 }]),
      ask('respond', { use: 50 }, '黑貓選擇接收這張<b>藍色文本</b>——收下他就贏了！點調虎離山 →「響應：調虎離山」。', [{ card: 50 }, { seat: 3 }, 'transit'], { when: function (req) { return req.trig.kind === 'accept' && req.trig.actor === 3; } }),
      on('divert', seatIs(3), '黑貓的接收被取消。文本被調開，情報<b>繼續往下傳</b>。', [{ seat: 3 }, 'transit']),
      on('arrive', seatIs(0), '情報傳到你面前了。（如果是直達被調開，會回到傳出者。）', ['transit']),
      end('調虎離山也能擋住「強制接收」（鎖定、轉移），是救人的牌。但它不能用在自己身上，接收者是傳出者時也不能用。')
    ] });

  L({ id: 'lijian', card: 'lijian', code: '2-14', title: '離間', ids: ['qian', 'jun', 'qian', 'jun'], start: 1, known: [1, 3],
    hands: { 0: [78, 63], 1: [70, 77], 2: [42], 3: [43] }, deck: [35, 36],
    ai: { 1: { main: [{ type: 'use', cardId: 70, target: 0 }, 'send'], intel: { cardId: 77, mode: 'zhi', target: 0 } } },
    steps: [
      on('turnStart', seatIs(1), '你是' + QIAN + '。這一關教【離間】：別人用試探、鎖定、轉移、危險情報、公開文本指定目標時，把目標改成別人（不能改成原使用者）。', [{ card: 78 }]),
      ask('respond', { use: 78, target: 3 }, '夜鶯（' + JUN + '）對你用鎖定，看起來準備把假情報傳給你。點離間 →「響應：離間」→ 點他的隊友<b>黑貓</b>。', [{ card: 78 }, { seat: 3 }],
        { when: function (req) { return !!req.top && req.top.name === 'suoding'; } }),
      on('retarget', function (d) { return d.to === 3; }, '鎖定的目標從你改成了黑貓。', [{ seat: 3 }]),
      on('lock', seatIs(3), '黑貓被鎖定了，你沒有。', [{ seat: 3 }, { seat: 0 }]),
      ask('arrive', 'reject', '夜鶯照原計畫把假情報直達給你——但你沒被鎖定，按「拒收」。', ['btns']),
      on('receive', seatIs(1), '直達被拒收，回到夜鶯手上，他只好自己收下假情報。', [{ seat: 1 }]),
      end('離間只改目標，牌還是有效，所以要選一個對你有利的新目標。')
    ] });

  L({ id: 'shipo', card: 'shipo', code: '2-15', title: '識破', ids: ['qian', 'jun', 'qian', 'jun'], start: 1, known: [1],
    hands: { 0: [83, 60, 63], 1: [9, 41], 2: [42], 3: [43] }, deck: [35, 36],
    ai: { 1: { main: [{ type: 'use', cardId: 9, target: 0 }, 'send'] } },
    steps: [
      on('turnStart', seatIs(1), '你是' + QIAN + '。這一關教【識破】：響應別人剛用的功能牌，讓那張牌無效；也可以識破別人的識破。', [{ card: 83 }]),
      ask('respond', { use: 83 }, '夜鶯對你用<b>危險情報</b>，想看你的手牌、拆掉你的燒毀。點識破 →「響應：識破」。', [{ card: 83 }, { seat: 1 }],
        { when: function (req) { return !!req.top && req.top.name === 'weixian'; } }),
      on('negate', function (d) { return d.entry.name === 'weixian'; }, '危險情報被識破，沒有效果。你的燒毀保住了。', ['hand']),
      end('識破只能響應「最後一張」打出的牌。響應用的牌（截獲、調虎離山…）也可以被識破。')
    ] });

  // ===== 第三章 回合流程與響應時機（文件第三章；使用者 2026-11-27：「接著做」）=====
  function acceptBy(s) { return function (req) { return req.trig.kind === 'accept' && req.trig.actor === s; }; }
  function topIs(name, user) { return function (req) { return !!req.top && req.top.name === name && (user == null || req.top.user === user); }; }
  L({ id: 'c-accept', code: '3-1', title: '選擇接收與成功接收', ids: ['qian', 'jun', 'qian', 'jun'], start: 3, known: [1],
    hands: { 0: [63, 43], 1: [50, 41], 2: [42], 3: [44, 16] }, deck: [35, 38],
    ai: { 3: { main: ['send'], intel: { cardId: 44, mode: 'wen', dir: 1 } },
      1: { respond: function (g, p, req) { return acceptBy(0)(req) && has(p, 50) ? { type: 'use', cardId: 50 } : { type: 'pass' }; } } },
    steps: [
      on('turnStart', seatIs(3), '這一關看情報到你面前之後的兩個時機。現在是左邊黑貓的回合。', [{ seat: 3 }]),
      on('send', seatIs(3), '黑貓傳出一張<b>紅色文本</b>，第一個到你面前。', ['transit']),
      say('情報<b>到你面前</b>時，大家先有一次機會響應（例如用《破譯》偷看沒翻開的情報）。沒人響應，才輪到你決定接收或拒收。', ['transit'], { atAsk: 'arrive' }),
      ask('arrive', 'accept', '紅色是你的顏色。按「接收」。', ['btns', 'transit']),
      on('accept', seatIs(0), '你<b>選擇接收</b>了，但還不算收到：選擇接收之後，大家<b>又有一次</b>響應的機會（例如《截獲》《調虎離山》）。', [{ seat: 0 }, 'transit']),
      on('divert', seatIs(0), '夜鶯打出<b>調虎離山</b>，取消了你的接收！文本繼續往下傳，你沒有收到。', [{ seat: 1 }, 'transit']),
      end('「選擇接收」不等於「成功接收」：選了之後沒有人響應，才算成功接收。情報到面前、選擇接收，這兩個時機別人都可以出牌干擾。')
    ] });

  // 3-2：引擎在「成功接收」的響應時機不問接收者本人，所以由你替隊友燒（2026-11-27 先寫成自己燒自己，無頭紀錄發現不會問）
  L({ id: 'c-burn', code: '3-2', title: '收到之後', ids: ['qian', 'jun', 'qian', 'jun'], start: 1, known: [1, 2],
    hands: { 0: [60, 63], 1: [75, 77, 41], 2: [42], 3: [43] }, intel: { 2: [21] }, deck: [35, 38],
    ai: { 1: { main: [{ type: 'use', cardId: 75, target: 2 }, 'send'], intel: { cardId: 77, mode: 'zhi', target: 2 } } },
    steps: [
      on('turnStart', seatIs(1), '這一關看「成功接收之後」。上方的<b>灰狼</b>是你的隊友，面前已經有 1 張假情報。現在是右邊<b>夜鶯</b>（' + JUN + '）的回合。', [{ seat: 1 }, { intel: 2 }]),
      on('lock', seatIs(2), '夜鶯<b>鎖定</b>了灰狼：這回合傳到灰狼面前的情報，他不能拒收。', [{ seat: 2 }]),
      on('send', seatIs(1), '夜鶯把一張蓋著的直達傳給灰狼。', ['transit']),
      on('receive', seatIs(2), '<b>成功接收</b>之後馬上檢查：同一個人收滿 3 張自己顏色就獲勝；存滿 3 張假情報就死亡（同時發生先算獲勝）。<br>這張是假情報，灰狼現在有 2 張。', [{ intel: 2 }]),
      ask('respond', { use: 60, intel: { seat: 2, cardId: 77 } }, '有人收到假情報時，<b>其他人</b>可以用燒毀救他。點燒毀 →「響應：燒毀」→ 點灰狼 → 點剛收到的那張假情報。', [{ card: 60 }, { intel: 2 }],
        { when: function (req) { return req.trig.kind === 'received' && req.trig.actor === 2; } }),
      on('burn', seatIs(2), '燒掉了，灰狼又回到 1 張假情報。', [{ intel: 2 }]),
      end('成功接收後立刻檢查勝利與死亡；有人收到假情報時，其他人可以出燒毀救他（加密的燒不掉）。第 3 張假情報一收下就死亡，來不及燒，所以要在收第 3 張之前先處理。')
    ] });

  L({ id: 'c-discard', code: '3-3', title: '棄牌與回合結束', ids: ['qian', 'jun', 'qian', 'jun'], start: 0,
    hands: { 0: [12, 16, 13, 41, 42, 43, 58], 1: [50], 2: [64], 3: [85] }, deck: [59, 61],
    ai: { 1: { arrive: 'accept' } },
    steps: [
      on('draw', seatIs(0), '你手上原本有 7 張，回合開始又抽了 2 張，現在 9 張。', ['hand']),
      ask('main', { send: true }, '先把情報傳出：按「進入情報傳遞」。', ['btns']),
      ask('intel', { card: 16, mode: 'mi', dir: 1 }, '這一關傳哪張都可以，用這張藍色密電：點它 →「當情報傳出」。', [{ card: 16 }]),
      say('<b>回合結束</b>時，手牌超過 6 張要棄到剩 6 張。你現在有 8 張，要棄 2 張。', ['hand'], { atAsk: 'discard' }),
      ask('discard', {}, '點 2 張手牌選起來 → 按「確定棄牌」。', ['hand', 'btns']),
      on('discard', seatIs(0), '棄掉的牌是明牌，在桌心亮一下再收走，大家都看得到你棄了什麼。', []),
      end('回合流程：抽 2 張 → 出牌 → 傳出情報 → 手牌超過 6 張就棄到 6 張 → 輪到下一位（往右手邊）。')
    ] });

  L({ id: 'c-respond', code: '3-4', title: '不是你的回合時', ids: ['qian', 'jun', 'qian', 'jun'], start: 1,
    hands: { 0: [83, 63], 1: [31, 41], 2: [42, 16], 3: [43] }, deck: [35, 38],
    ai: { 1: { main: [{ type: 'use', cardId: 31, target: 2 }, 'send'], intel: { cardId: 41, mode: 'zhi', target: 2 } } },
    steps: [
      on('turnStart', seatIs(1), '不是你的回合也要注意：很多牌是拿來<b>響應</b>別人的。現在是夜鶯的回合。', [{ seat: 1 }]),
      ask('respond', 'pass', '夜鶯對灰狼用了<b>試探</b>。你手上有<b>識破</b>，所以畫面問你要不要響應。這次跟你沒關係，按「不響應」。', ['btns'],
        { when: topIs('shitan'), hint: '這次不用出牌，按「不響應」。' }),
      say('什麼時候可以出哪些牌（時機表）：<br>・自己回合、傳出前：試探、公開文本、危險情報、增援、機密文件、鎖定<br>・自己回合或任何響應時機：燒毀<br>・別人宣告傳出時：秘密下達<br>・情報到你面前：轉移、破譯（破譯在別人面前時也能用）<br>・別人接收情報時：截獲、調虎離山<br>・情報繞回傳出者時：調包<br>・別人用牌指定目標時：離間<br>・別人剛用功能牌時：識破', []),
      say('手上有能響應的牌時，畫面下方才會問你；不想用就按「不響應」。覺得破譯問太多次，可以勾「只在情報傳到自己時才詢問破譯」。', []),
      end('別人的回合也要看：有能響應的牌時畫面會問你，不想用就按「不響應」。每張牌的時機，第二章的卡牌教學都打過一次。')
    ] });

  // ===== 第四章 響應進階與畢業考（文件第五章）=====
  var D_HANDS = { 1: [50, 41], 2: [44, 42], 3: [43] };
  var D_AI = { 2: { main: ['send'], intel: { cardId: 44, mode: 'wen', dir: 1 } }, 3: { arrive: 'accept' } };
  function dAi(extra) { return Object.assign({}, D_AI, { 1: { respond: extra } }); }
  function diaohuOnJiehuo(g, p, req) { return acceptBy(3)(req) && topIs('jiehuo', 0)(req) && has(p, 50) ? { type: 'use', cardId: 50 } : null; }
  L({ id: 'd-order', code: '4-1', title: '後發先至', ids: ['qian', 'jun', 'qian', 'jun'], start: 2, known: [1, 3],
    hands: Object.assign({ 0: [35, 63] }, D_HANDS), intel: { 0: [11, 12] }, deck: [36, 38],
    ai: dAi(function (g, p, req) { return diaohuOnJiehuo(g, p, req) || { type: 'pass' }; }),
    steps: [
      on('turnStart', seatIs(2), '這一關教<b>後發先至</b>：同一個時機好幾個人出牌，誰先生效？<br>你面前有 2 張紅色，再 1 張就贏。', [{ intel: 0 }]),
      on('accept', seatIs(3), '灰狼傳出一張<b>紅色文本</b>，黑貓（' + JUN + '）選擇接收，想擋你。', [{ seat: 3 }, 'transit']),
      ask('respond', { use: 35 }, '點<b>截獲</b> →「響應：截獲」，把它搶過來。', [{ card: 35 }, 'transit'], { when: acceptBy(3) }),
      on('use', function (d) { return d.entry.name === 'diaohu'; }, '夜鶯（' + JUN + '）接著打出<b>調虎離山</b>。', [{ seat: 1 }]),
      on('divert', seatIs(3), '大家都決定完才結算，而且<b>最後打出的先結算</b>：調虎離山先生效，取消了黑貓的接收，情報往下傳；輪到你的截獲時，已經沒有「接收」可以截了，<b>沒有效果</b>。', ['transit']),
      end('同一個時機大家輪流決定，全部決定完才結算，最後打出的先生效（後發先至）。截獲和調虎離山擠在同一次接收時，只有最後打出的那張有用。')
    ] });

  L({ id: 'd-shipo', code: '4-2', title: '用識破救回來', ids: ['qian', 'jun', 'qian', 'jun'], start: 2, known: [1, 3],
    hands: Object.assign({ 0: [35, 83, 63] }, D_HANDS), intel: { 0: [11, 12] }, deck: [36, 38],
    ai: dAi(function (g, p, req) { return diaohuOnJiehuo(g, p, req) || { type: 'pass' }; }),
    steps: [
      on('turnStart', seatIs(2), '和上一關一樣，但這次你手上多一張<b>識破</b>。', [{ card: 83 }]),
      ask('respond', { use: 35 }, '黑貓選擇接收紅色文本。點<b>截獲</b> →「響應：截獲」。', [{ card: 35 }, 'transit'], { when: acceptBy(3) }),
      ask('respond', { use: 83 }, '夜鶯打出調虎離山。識破只能響應<b>最後打出的那張</b>，現在最後一張就是調虎離山。點<b>識破</b> →「響應：識破」。', [{ card: 83 }, { seat: 1 }], { when: topIs('diaohu') }),
      on('negate', function (d) { return d.entry.name === 'diaohu'; }, '結算（最後打出的先）：你的識破 → 調虎離山無效 → 輪到你的截獲：<b>生效</b>！', ['transit']),
      on('intercept', function (d) { return d.by === 0; }, '情報移到你面前了。', ['transit']),
      ask('arrive', 'accept', '按「接收」。', ['btns', 'transit']),
      on('over', null, '你收下第 3 張紅色，' + QIAN + '獲勝！', [{ intel: 0 }]),
      end('識破只能打「最後一張」，所以要等對方出完才用。')
    ] });

  L({ id: 'd-shipo2', code: '4-3', title: '識破對識破', ids: ['qian', 'jun', 'qian', 'jun'], start: 2, known: [1, 3],
    hands: { 0: [35, 83, 86, 63], 1: [50, 85, 41], 2: [44, 42], 3: [43] }, intel: { 0: [11, 12] }, deck: [36, 38],
    ai: dAi(function (g, p, req) {
      return diaohuOnJiehuo(g, p, req) || (topIs('shipo', 0)(req) && has(p, 85) ? { type: 'use', cardId: 85 } : { type: 'pass' });
    }),
    steps: [
      on('turnStart', seatIs(2), '這次對手也有識破。你手上有<b>兩張識破</b>。', [{ card: 83 }, { card: 86 }]),
      ask('respond', { use: 35 }, '黑貓選擇接收紅色文本。點<b>截獲</b>。', [{ card: 35 }, 'transit'], { when: acceptBy(3) }),
      ask('respond', { use: 83 }, '夜鶯打出調虎離山。用<b>識破</b>響應它。', [{ card: 83 }], { when: topIs('diaohu') }),
      ask('respond', { use: 86 }, '夜鶯也打出<b>識破</b>，要讓你的識破無效！識破可以識破識破：用你的第二張<b>識破</b>響應他。', [{ card: 86 }, { seat: 1 }], { when: topIs('shipo', 1) }),
      on('negate', function (d) { return d.entry.name === 'diaohu'; }, '結算順序（最後打出的先）：你的第二張識破 → 夜鶯的識破無效 → 你的第一張識破生效 → 調虎離山無效 → 截獲生效。', ['transit']),
      on('intercept', function (d) { return d.by === 0; }, '情報移到你面前了。', ['transit']),
      ask('arrive', 'accept', '按「接收」。', ['btns', 'transit']),
      on('over', null, '你收下第 3 張紅色，' + QIAN + '獲勝！', [{ intel: 0 }]),
      end('識破可以識破識破。輪流出牌時，看的是誰的識破比較多、誰最後出。')
    ] });

  L({ id: 'd-mimi', code: '4-4', title: '疊起來的秘密下達', ids: ['qian', 'jun', 'qian', 'jun'], start: 1, known: [1],
    hands: { 0: [21, 63], 1: [12, 13, 41], 2: [19, 42], 3: [43] }, deck: [35, 38],
    ai: { 1: { main: ['send'], intel: { cardId: 12, mode: 'mi', dir: 1 } },
      2: { respond: function (g, p, req) { return req.trig.kind === 'announce' && has(p, 19) ? { type: 'use', cardId: 19, arg: 0 } : { type: 'pass' }; } } },
    steps: [
      on('turnStart', seatIs(1), '這一關看<b>秘密下達疊起來</b>。現在是夜鶯（' + JUN + '）的回合。', [{ seat: 1 }]),
      on('use', function (d) { return d.entry.name === 'mimi' && d.entry.user === 2; }, '夜鶯宣告傳出，上方的灰狼先對他打出<b>秘密下達</b>。', [{ seat: 2 }]),
      ask('respond', { use: 21, arg: 1 }, '你也可以再疊一張：點秘密下達 →「響應：秘密下達」→ 選「<b>看雨＝假情報</b>」。', [{ card: 21 }, { seat: 1 }],
        { when: function (req) { return req.trig.kind === 'announce'; }, hint: '這張牌的「看雨」是假情報，選它。' }),
      on('send', seatIs(1), '秘密下達是<b>例外</b>：不是後發先至，而是<b>照打出的先後</b>一張一張結算。灰狼的暗號先結算，夜鶯手上有那個顏色，暗號生效；你的那張就<b>沒有效果</b>了。', [{ seat: 1 }, 'transit']),
      end('秘密下達照打出的先後結算：第一張生效後，後面的都沒有效果；第一張只讓人看了手牌（他沒有那個顏色），第二張才有機會生效。想控制他傳什麼，要搶先出。')
    ] });

  L({ id: 'd-special', code: '4-5', title: '兩個特殊勝負', ids: ['qian', 'jun', 'jun', 'qian'], start: 0,
    hands: { 0: [63], 1: [41], 2: [42], 3: [43] }, deck: [35, 38],
    steps: [
      on('turnStart', seatIs(0), '最後看兩個特殊的勝負，看就好。', []),
      act(function (g) { [1, 2].forEach(function (s) { g.players[s].alive = false; g.players[s].revealed = true; }); }),
      say('假設夜鶯和灰狼都已經死亡。<br>情況一：其他人都死亡，<b>只剩一人存活</b>時，他單獨獲勝。', [{ seat: 1 }, { seat: 2 }]),
      say('情況二：<b>4 人局只剩兩人</b>（像現在這樣），其中一人用<b>試探</b>確認對方跟自己同陣營，兩人的陣營一起獲勝。', [{ seat: 0 }, { seat: 3 }]),
      end('只剩一人存活就單獨獲勝；4 人局剩兩人時，用試探確認是同陣營就一起獲勝。')
    ] });

  L({ id: 'd-final', code: '4-6', title: '畢業考', free: true, intel: { 0: [11], 1: [15], 2: [16, 21], 3: [12, 22] },
    steps: [
      say('<b>畢業考</b>：一場短小的完整牌局。4 人、不用角色、沒有特工，身分隨機；每個人面前已經放了 1～2 張情報，幾輪就會分出勝負。<br>電腦照一般的方式出牌，不再照劇本。', []),
      say('你的身分看玩家欄左上角的旗子。別人的身分要靠猜：看誰收什麼、把假情報推給誰（只是線索，不是證據）。卡住時可以按右上角的「規則」。', ['#me .me-flag']),
      on('over', null, function (g) { var r = g.result; return (r.winners.indexOf(0) >= 0 ? '你贏了！' : '這局沒贏。') + r.text + '。'; }, []),
      end('畢業考完成（贏或輸都算過關）。接下來可以到主選單開一般牌局：先把角色牌選「不用（新手）」，熟悉後再開角色牌與特工。')
    ] });


  T._toIntel = toIntel;
})(FS);
