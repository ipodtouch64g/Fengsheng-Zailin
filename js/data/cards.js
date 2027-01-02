// 風聲再臨 單機同人版：卡牌資料（87 張基礎牌）。資料來源：work/牌表_基礎牌.md
var FS = globalThis.FS || (globalThis.FS = {});
(function (S) {
  'use strict';
  S.VERSION = '0.3.34';
  // 素材路徑：資料夾版直接用 assets/ 的檔案；離線單檔版（work/build_single.py 產生）把素材內嵌在 S.ASSETS，
  // 第一次用到時轉成記憶體裡的圖片網址（blob:），之後重複使用。所有在程式裡拼出來的素材路徑都要經過這裡。
  var blobs = {};
  S.asset = function (p) {
    var A = S.ASSETS;
    if (!A || !p) return p;
    if (blobs[p]) return blobs[p];
    var a = A[p];
    if (!a) return p;
    try {
      var bin = atob(a.b64), n = bin.length, u8 = new Uint8Array(n);
      for (var i = 0; i < n; i++) u8[i] = bin.charCodeAt(i);
      blobs[p] = URL.createObjectURL(new Blob([u8], { type: a.type }));
      delete A[p];   // 轉成 Blob URL 後釋放原 Base64 字串，避免 10MB+ 雙份駐留記憶體
    } catch (e) { blobs[p] = 'data:' + a.type + ';base64,' + a.b64; }
    return blobs[p];
  };

  // 牌名
  S.NAMES = {
    gongkai: '公開文本', weixian: '危險情報', poyi: '破譯', mimi: '秘密下達', shitan: '試探',
    jiehuo: '截獲', zengyuan: '增援', diaobao: '調包', diaohu: '調虎離山', jimi: '機密文件',
    shaohui: '燒毀', zhuanyi: '轉移', suoding: '鎖定', lijian: '離間', shipo: '識破'
  };
  S.COLOR_TEXT = { red: '紅色（潛伏情報）', blue: '藍色（軍情情報）', black: '灰色（假情報）', dual: '紅藍雙色（可當潛伏或軍情情報）' };
  S.COLOR_SHORT = { red: '紅', blue: '藍', black: '假', dual: '雙色' };
  S.MODE_TEXT = { mi: '密電', wen: '文本', zhi: '直達', any: '任選' };
  S.CAMP = { jun: '軍情', qian: '潛伏', te: '特工' };
  S.CAMP_COLOR = { jun: 'blue', qian: 'red' };
  S.CODES = ['聽風', '看雨', '日落'];
  S.ACT_TEXT = { draw1: '抽一張牌', draw2: '抽兩張牌', discard1: '棄一張手牌' };

  // 功能說明（滑鼠停在牌上時顯示）
  S.DESC = {
    gongkai: '自己回合中使用：把這張牌交給一名有手牌的他人，換走他隨機一張手牌；換到的若是【公開文本】就捨棄。\n當情報被成功接收時：接收者依身分執行牌上的動作（公開）。',
    weixian: '自己回合中使用：檢視一名玩家的手牌，選一張捨棄。\n當情報傳出時：傳遞方式任選（密電／文本／直達）。',
    poyi: '檢視一張未翻開的情報。情報傳到你面前時，或任何響應時機都能用。',
    mimi: '他人宣言傳出情報時使用：宣言一個暗號，對方必須傳出對應顏色的情報；他沒有那種情報，就讓你檢視手牌。\n牌面只有雙方看得到，用後移出遊戲。',
    shitan: '自己回合中使用：指定一名有手牌的他人，他必須依自己的身分如實執行牌上的動作。\n牌面只有雙方看得到，用後移出遊戲。',
    jiehuo: '自己回合外、他人接收情報時使用：把那份情報移到你面前。你可以接收，也可以拒收讓它繼續往下傳。',
    zengyuan: '自己回合中使用：抽一張牌；你每存有一張假情報，多抽一張。',
    diaobao: '情報傳回傳出者時使用（傳出者自己不能用，文本不能被換）：用這張牌換掉那份情報，變成文本，由傳出者重新傳遞。被換下的情報進棄牌堆。',
    diaohu: '他人接收情報時使用：取消這次接收，情報往下傳；直達情報則直接回到傳出者。接收者就是傳出者時不能用。',
    jimi: '自己回合中使用：場上的真情報超過四張，抽兩張牌；超過七張，抽三張牌；否則只能當情報傳出。\n當情報時可以算紅色，也可以算藍色。',
    shaohui: '燒毀任何玩家的一張假情報。自己回合中，或任何響應時機都能用；有加密標記的情報不能燒。',
    zhuanyi: '情報傳到你面前時使用：指定一名他人，他必須接收這份情報（仍可被響應）。',
    suoding: '自己回合中、傳出情報前使用：指定一名玩家，本回合傳到他面前的情報他不能拒收。',
    lijian: '他人使用【試探】【鎖定】【轉移】【危險情報】【公開文本】指定目標時使用：把目標改成別人（不能改成原使用者）。',
    shipo: '響應他人剛使用的功能牌：那張牌無效。可以識破【識破】。'
  };
  // 使用時機的一句話（教學與按鈕提示用）
  S.TIMING = {
    gongkai: '自己回合', weixian: '自己回合', poyi: '情報到你面前／響應', mimi: '他人宣言傳出時', shitan: '自己回合',
    jiehuo: '他人接收時', zengyuan: '自己回合', diaobao: '情報傳回傳出者時', diaohu: '他人接收時', jimi: '自己回合',
    shaohui: '自己回合／響應', zhuanyi: '情報到你面前', suoding: '自己回合、傳出前', lijian: '響應指定目標的牌', shipo: '響應功能牌'
  };

  // 秘密下達：三種暗號排法（聽風、看雨、日落 各對應的情報色）
  var MI = { a: ['black', 'red', 'blue'], b: ['blue', 'black', 'red'], c: ['red', 'blue', 'black'] };
  // 試探・說暗語版：各身分要說的話
  function say(te, qian, jun) { return { type: 'say', say: { te: te, qian: qian, jun: jun } }; }
  // 試探・抽棄版：draw＝抽一張牌的身分，其餘身分棄一張手牌
  function dr(id) { return { type: 'draw', draw: id }; }
  // 公開文本：forced＝只能做 act 的身分，其餘身分從 alt 擇一
  function gk(forced, act, alt) { return { forced: forced, act: act, alt: alt }; }
  var A1 = ['draw1', 'discard1'], A2 = ['draw2', 'draw1'];

  // [編號, 牌名, 情報色, 傳遞方式, 轉向, 加密, 變體]
  var T = 1, L = 1, _ = 0;
  var RAW = [
    [1, 'gongkai', 'red', 'wen', _, L, gk('qian', 'discard1', A1)],
    [2, 'gongkai', 'blue', 'wen', _, L, gk('jun', 'discard1', A1)],
    [3, 'gongkai', 'black', 'wen', T, _, gk('jun', 'draw1', A2)],
    [4, 'gongkai', 'black', 'wen', T, _, gk('te', 'draw1', A2)],
    [5, 'gongkai', 'black', 'wen', T, _, gk('qian', 'draw1', A2)],
    [6, 'weixian', 'black', 'any', T, L], [7, 'weixian', 'black', 'any', T, L], [8, 'weixian', 'black', 'any', T, L],
    [9, 'weixian', 'black', 'any', _, L], [10, 'weixian', 'black', 'any', _, L],
    [11, 'poyi', 'red', 'mi', T, _], [12, 'poyi', 'red', 'mi', _, _], [13, 'poyi', 'black', 'mi', _, _],
    [14, 'poyi', 'black', 'mi', T, _], [15, 'poyi', 'blue', 'mi', T, _], [16, 'poyi', 'blue', 'mi', _, _],
    [17, 'mimi', 'blue', 'zhi', _, _, MI.a], [18, 'mimi', 'red', 'zhi', _, _, MI.b], [19, 'mimi', 'red', 'zhi', _, _, MI.c],
    [20, 'mimi', 'blue', 'zhi', _, _, MI.b], [21, 'mimi', 'black', 'zhi', _, _, MI.b], [22, 'mimi', 'black', 'zhi', _, _, MI.c],
    [23, 'mimi', 'blue', 'zhi', _, _, MI.c], [24, 'mimi', 'black', 'zhi', _, _, MI.a], [25, 'mimi', 'red', 'zhi', _, _, MI.a],
    [26, 'shitan', 'black', 'zhi', _, _, say('我是臥底', '我是間諜', '我是好人')],
    [27, 'shitan', 'black', 'zhi', _, _, say('我是間諜', '我是好人', '我是臥底')],
    [28, 'shitan', 'black', 'mi', T, _, dr('jun')],
    [29, 'shitan', 'black', 'zhi', _, _, say('我是好人', '我是臥底', '我是間諜')],
    [30, 'shitan', 'black', 'mi', _, _, dr('te')], [31, 'shitan', 'black', 'mi', _, _, dr('jun')],
    [32, 'shitan', 'black', 'mi', _, _, dr('qian')], [33, 'shitan', 'black', 'mi', T, _, dr('qian')],
    [34, 'shitan', 'black', 'mi', T, _, dr('te')],
    [35, 'jiehuo', 'black', 'mi', _, _], [36, 'jiehuo', 'black', 'mi', T, _], [37, 'jiehuo', 'blue', 'mi', T, _],
    [38, 'jiehuo', 'blue', 'mi', _, _], [39, 'jiehuo', 'red', 'mi', T, _], [40, 'jiehuo', 'red', 'mi', _, _],
    [41, 'zengyuan', 'blue', 'zhi', _, _], [42, 'zengyuan', 'red', 'zhi', _, _], [43, 'zengyuan', 'black', 'zhi', _, _],
    [44, 'diaobao', 'red', 'wen', T, L], [45, 'diaobao', 'red', 'wen', T, L], [46, 'diaobao', 'blue', 'wen', T, L],
    [47, 'diaobao', 'blue', 'wen', T, L], [48, 'diaobao', 'black', 'wen', _, L],
    [49, 'diaohu', 'red', 'mi', _, _], [50, 'diaohu', 'black', 'mi', _, _], [51, 'diaohu', 'black', 'mi', T, _],
    [52, 'diaohu', 'blue', 'mi', T, _], [53, 'diaohu', 'blue', 'mi', _, _], [54, 'diaohu', 'red', 'mi', T, _],
    [55, 'jimi', 'dual', 'zhi', _, _], [56, 'jimi', 'dual', 'zhi', _, _], [57, 'jimi', 'dual', 'zhi', _, _],
    [58, 'shaohui', 'blue', 'zhi', _, _], [59, 'shaohui', 'red', 'zhi', _, _], [60, 'shaohui', 'black', 'zhi', _, _],
    [61, 'shaohui', 'black', 'zhi', _, _], [62, 'shaohui', 'black', 'zhi', _, _],
    [63, 'zhuanyi', 'red', 'mi', _, _], [64, 'zhuanyi', 'blue', 'mi', _, _], [65, 'zhuanyi', 'black', 'mi', _, _],
    [66, 'zhuanyi', 'black', 'mi', _, _], [67, 'zhuanyi', 'black', 'mi', _, _],
    [68, 'suoding', 'blue', 'zhi', _, L], [69, 'suoding', 'black', 'mi', T, _], [70, 'suoding', 'blue', 'mi', _, _],
    [71, 'suoding', 'blue', 'mi', T, _], [72, 'suoding', 'red', 'zhi', _, L], [73, 'suoding', 'red', 'mi', _, _],
    [74, 'suoding', 'black', 'zhi', _, L], [75, 'suoding', 'black', 'mi', _, _], [76, 'suoding', 'red', 'mi', T, _],
    [77, 'lijian', 'black', 'zhi', _, _], [78, 'lijian', 'black', 'zhi', _, _], [79, 'lijian', 'black', 'zhi', _, _],
    [80, 'lijian', 'red', 'zhi', _, _], [81, 'lijian', 'blue', 'zhi', _, _],
    [82, 'shipo', 'black', 'mi', T, _], [83, 'shipo', 'black', 'mi', _, _], [84, 'shipo', 'red', 'mi', T, _],
    [85, 'shipo', 'red', 'mi', _, _], [86, 'shipo', 'blue', 'mi', _, _], [87, 'shipo', 'blue', 'mi', T, _]
  ];
  S.Cards = RAW.map(function (r) {
    return { id: r[0], name: r[1], color: r[2], send: r[3], turn: !!r[4], lock: !!r[5], v: r[6] || null };
  });
  S.cardById = function (id) { return S.Cards[id - 1]; };

  S.isTrue = function (c) { return c.color !== 'black'; };
  // 這張牌算不算某種顏色的情報（雙色可算紅或藍）
  S.colorMatch = function (c, color) { return c.color === color || (c.color === 'dual' && (color === 'red' || color === 'blue')); };
  S.label = function (c) { return '【' + S.NAMES[c.name] + '】'; };
  // 例：【鎖定】（紅・密電）
  S.cardText = function (c) { return '【' + S.NAMES[c.name] + '】（' + S.COLOR_SHORT[c.color] + '・' + S.MODE_TEXT[c.send] + '）'; };

  // 變體說明（試探、秘密下達、公開文本每張不同）
  S.variantLines = function (c) {
    var v = c.v, out = [];
    if (!v) return out;
    if (c.name === 'mimi') {
      S.CODES.forEach(function (w, i) { out.push(w + '＝' + ({ red: '紅色情報', blue: '藍色情報', black: '假情報' })[v[i]]); });
    } else if (c.name === 'shitan') {
      if (v.type === 'say') ['jun', 'qian', 'te'].forEach(function (k) { out.push(S.CAMP[k] + '：被抽一張牌，或說「' + v.say[k] + '」'); });
      else {
        out.push(S.CAMP[v.draw] + '：抽一張牌');
        out.push(['jun', 'qian', 'te'].filter(function (k) { return k !== v.draw; }).map(function (k) { return S.CAMP[k]; }).join('、') + '：棄一張手牌');
      }
    } else if (c.name === 'gongkai') {
      out.push(S.CAMP[v.forced] + '：' + S.ACT_TEXT[v.act]);
      out.push(['jun', 'qian', 'te'].filter(function (k) { return k !== v.forced; }).map(function (k) { return S.CAMP[k]; }).join('、') + '：' + v.alt.map(function (a) { return S.ACT_TEXT[a]; }).join('／'));
    }
    return out;
  };

  // M1 身分牌（不含特工）：依人數的牌堆，發完多出的面朝下不用
  // 身分牌（規則第 1 節，含特工）：抽完多餘的面朝下放回。8 人局使用者定為潛 3 軍 3 特 2（2026-11-23）
  S.IDENT_POOL = { 3: { qian: 1, jun: 1, te: 2 }, 4: { qian: 2, jun: 2, te: 2 }, 5: { qian: 2, jun: 2, te: 1 }, 6: { qian: 2, jun: 2, te: 2 }, 7: { qian: 3, jun: 3, te: 1 }, 8: { qian: 3, jun: 3, te: 2 } };
  // 不含特工（M1 的配置；不用角色牌時也用這個，因為特工的任務寫在角色牌上）
  S.IDENT_POOL_BASIC = { 3: { qian: 2, jun: 2 }, 4: { qian: 2, jun: 2 }, 5: { qian: 3, jun: 3 }, 6: { qian: 3, jun: 3 }, 7: { qian: 4, jun: 4 }, 8: { qian: 4, jun: 4 } };   // 7/8 人無角色無特工配置
  S.AI_NAMES = ['夜鶯', '灰狼', '黑貓', '赤狐', '青蛇', '白鴿', '銀狐'];

  // ---------- 語音（使用者 2026-11-27 提供 audio/male、audio/female，遊戲裡放在 assets/voice/<性別>/<代號>.mp3）----------
  // 15 張功能牌（代號＝牌的代號）、三種傳法、試探時被試探的人喊的話、秘密下達的暗號
  S.VOICE_KEY = { mi: 'mode_mi', wen: 'mode_wen', zhi: 'mode_zhi', '我是好人': 'say_good', '我是臥底': 'say_wodi', '我是間諜': 'say_jiandie', '聽風': 'code_tingfeng', '看雨': 'code_kanyu', '日落': 'code_riluo' };
  // 角色的性別：照使用者提供的角色插圖（assets/roles/<代號>.webp）判斷
  S.ROLE_GENDER = {
    dameinv: 'female', fuping: 'female', heimeigui: 'female', huangque: 'female', laogui: 'female', liujie: 'female', shanling: 'female', xiangshui: 'female', yidianyuan: 'female',
    beileimao: 'male', chuzhang: 'male', daili: 'male', daofeng: 'male', emeifeng: 'male', fuermosi: 'male', fushe: 'male', gangtie: 'male', guaidao: 'male',
    laojin: 'male', laoqiang: 'male', lifu: 'male', qibai: 'male', shashou: 'male', xiaobai: 'male', xiaomage: 'male'
  };
  // 無將模式的探員照片 agent-01～06（使用者 2026-11-27：照原圖判斷；青蛇、夜鶯、黑貓是女，赤狐、灰狼、玩家是男）
  S.PHOTO_GENDER = ['male', 'female', 'male', 'female', 'male', 'female'];
})(FS);
