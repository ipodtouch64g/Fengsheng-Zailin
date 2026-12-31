// 風聲再臨 單機同人版：歷史牌局儲存層（IndexedDB 離線持久化 + JSON 匯出／匯入備份 + 個人戰績統計）
var FS = globalThis.FS || (globalThis.FS = {});
(function (S) {
  'use strict';

  var DB_NAME = 'fengsheng_history_v1';
  var DB_VER = 1;
  var STORE = 'matches';
  var MAX_RECORDS = 500;

  var dbPromise = null;
  var memStore = [];   // IndexedDB 不可用（私密瀏覽／Node 測試）時的記憶體備援

  function hasIDB() {
    try { return typeof indexedDB !== 'undefined' && !!indexedDB; } catch (e) { return false; }
  }

  function openDB() {
    if (!hasIDB()) return Promise.resolve(null);
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve) {
      try {
        var req = indexedDB.open(DB_NAME, DB_VER);
        req.onupgradeneeded = function (ev) {
          var db = ev.target.result;
          if (!db.objectStoreNames.contains(STORE)) {
            var os = db.createObjectStore(STORE, { keyPath: 'id' });
            os.createIndex('by_ts', 'ts', { unique: false });
          }
        };
        req.onsuccess = function (ev) { resolve(ev.target.result); };
        req.onerror = function () { dbPromise = null; resolve(null); };
      } catch (e) {
        dbPromise = null;
        resolve(null);
      }
    });
    return dbPromise;
  }

  function txOp(mode, fn) {
    return openDB().then(function (db) {
      if (!db) return { fallback: true };
      return new Promise(function (resolve, reject) {
        try {
          var tx = db.transaction(STORE, mode);
          var os = tx.objectStore(STORE);
          var out = fn(os, tx);
          tx.oncomplete = function () { resolve({ fallback: false, result: out && out._val !== undefined ? out._val : out }); };
          tx.onerror = function () { reject(tx.error || new Error('IndexedDB transaction failed')); };
          tx.onabort = function () { reject(tx.error || new Error('IndexedDB transaction aborted')); };
        } catch (e) {
          reject(e);
        }
      });
    }).catch(function () { return { fallback: true }; });
  }

  function normalizeRecord(rec) {
    if (!rec || typeof rec !== 'object' || !rec.id) return null;
    if (typeof rec.ts !== 'number') rec.ts = Date.now();
    if (typeof rec.note !== 'string') rec.note = '';
    return rec;
  }

  function memPut(rec) {
    var idx = memStore.findIndex(function (x) { return x.id === rec.id; });
    if (idx >= 0) memStore[idx] = rec;
    else memStore.unshift(rec);
    memStore.sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); });
    if (memStore.length > MAX_RECORDS) memStore.length = MAX_RECORDS;
    return rec;
  }

  function pruneOld(db) {
    if (!db) return Promise.resolve();
    return new Promise(function (resolve) {
      try {
        var tx = db.transaction(STORE, 'readwrite');
        var os = tx.objectStore(STORE);
        var idx = os.index('by_ts');
        var countReq = os.count();
        countReq.onsuccess = function () {
          var extra = countReq.result - MAX_RECORDS;
          if (extra <= 0) { resolve(); return; }
          var cur = idx.openCursor();
          cur.onsuccess = function (ev) {
            var c = ev.target.result;
            if (c && extra > 0) {
              os.delete(c.primaryKey);
              extra--;
              c.continue();
            }
          };
        };
        tx.oncomplete = function () { resolve(); };
        tx.onerror = function () { resolve(); };
      } catch (e) { resolve(); }
    });
  }

  var Store = S.HistoryStore = {
    DB_NAME: DB_NAME,

    saveMatch: function (rec) {
      var clean = normalizeRecord(rec);
      if (!clean) return Promise.resolve(null);
      return txOp('readwrite', function (os) {
        os.put(clean);
        return { _val: clean };
      }).then(function (r) {
        if (r.fallback) return memPut(clean);
        return openDB().then(pruneOld).then(function () { return clean; });
      });
    },

    listMatches: function () {
      return txOp('readonly', function (os) {
        var box = { _val: [] };
        var req = os.getAll();
        req.onsuccess = function () {
          var list = (req.result || []).slice().sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); });
          box._val = list;
        };
        return box;
      }).then(function (r) {
        if (r.fallback) return memStore.slice().sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); });
        return r.result || [];
      });
    },

    getMatch: function (id) {
      if (!id) return Promise.resolve(null);
      return txOp('readonly', function (os) {
        var box = { _val: null };
        var req = os.get(id);
        req.onsuccess = function () { box._val = req.result || null; };
        return box;
      }).then(function (r) {
        if (r.fallback) return memStore.find(function (x) { return x.id === id; }) || null;
        return r.result || null;
      });
    },

    updateNote: function (id, note) {
      return Store.getMatch(id).then(function (rec) {
        if (!rec) return null;
        rec.note = String(note || '');
        return Store.saveMatch(rec);
      });
    },

    deleteMatch: function (id) {
      if (!id) return Promise.resolve(false);
      return txOp('readwrite', function (os) {
        os.delete(id);
        return { _val: true };
      }).then(function (r) {
        if (r.fallback) {
          var before = memStore.length;
          memStore = memStore.filter(function (x) { return x.id !== id; });
          return memStore.length !== before;
        }
        return true;
      });
    },

    clearAll: function () {
      memStore = [];
      return txOp('readwrite', function (os) {
        os.clear();
        return { _val: true };
      }).then(function () { return true; });
    },

    exportAllJson: function () {
      return Store.listMatches().then(function (matches) {
        return JSON.stringify({
          app: 'fengsheng-zailin',
          schema: 'match-history-v1',
          version: S.VERSION || '0.3.34',
          exportedAt: new Date().toISOString(),
          count: matches.length,
          matches: matches
        }, null, 2);
      });
    },

    importJson: function (jsonText) {
      var parsed;
      try { parsed = typeof jsonText === 'string' ? JSON.parse(jsonText) : jsonText; }
      catch (e) { return Promise.reject(new Error('JSON 格式無效，無法匯入')); }
      var incoming = [];
      if (Array.isArray(parsed)) incoming = parsed;
      else if (parsed && Array.isArray(parsed.matches)) incoming = parsed.matches;
      else if (parsed && parsed.id && Array.isArray(parsed.steps)) incoming = [parsed];
      else return Promise.reject(new Error('找不到有效的牌局紀錄（須含 matches 陣列或單局紀錄）'));

      return Store.listMatches().then(function (existing) {
        var have = {};
        existing.forEach(function (m) { have[m.id] = true; });
        var added = 0, updated = 0, jobs = [];
        incoming.forEach(function (raw) {
          var rec = normalizeRecord(raw);
          if (!rec || !Array.isArray(rec.players)) return;
          if (have[rec.id]) updated++; else added++;
          jobs.push(Store.saveMatch(rec));
        });
        return Promise.all(jobs).then(function () {
          return Store.listMatches().then(function (all) {
            return { added: added, updated: updated, total: all.length };
          });
        });
      });
    },

    // 彙整個人戰績與變強指標（總勝率、分陣營、分角色、分難度、決策一致率）
    computeStats: function (matches) {
      var list = Array.isArray(matches) ? matches : [];
      var st = {
        total: list.length,
        wins: 0,
        losses: 0,
        ties: 0,
        survived: 0,
        totalTurns: 0,
        decisionTotal: 0,
        decisionAgreed: 0,
        keyDivergences: 0,
        byCamp: {
          jun: { games: 0, wins: 0, survived: 0 },
          qian: { games: 0, wins: 0, survived: 0 },
          te: { games: 0, wins: 0, survived: 0, missionWins: 0 }
        },
        byAi: {
          novice: { games: 0, wins: 0 },
          standard: { games: 0, wins: 0 },
          expert: { games: 0, wins: 0 }
        },
        byRoleMap: {},
        byRole: []
      };

      list.forEach(function (m) {
        var out = m.outcome || 'lose';
        if (out === 'win') st.wins++;
        else if (out === 'tie') st.ties++;
        else st.losses++;
        st.totalTurns += (m.turns || 0);

        var me = (m.players || []).find(function (p) { return p.seat === m.humanSeat; });
        if (me) {
          if (me.alive) st.survived++;
          var c = st.byCamp[me.identity];
          if (c) {
            c.games++;
            if (out === 'win') c.wins++;
            if (me.alive) c.survived++;
            if (me.identity === 'te' && out === 'win' && m.result && m.result.camp === 'te') c.missionWins++;
          }
          if (me.role) {
            var rm = st.byRoleMap[me.role];
            if (!rm) {
              var info = S.RoleById && S.RoleById[me.role];
              rm = st.byRoleMap[me.role] = {
                roleId: me.role,
                name: (info && info.name) || me.roleName || me.role,
                games: 0, wins: 0, survived: 0
              };
            }
            rm.games++;
            if (out === 'win') rm.wins++;
            if (me.alive) rm.survived++;
          }
        }

        var ai = m.aiLevel && st.byAi[m.aiLevel];
        if (ai) {
          ai.games++;
          if (out === 'win') ai.wins++;
        }

        var decs = m.decisions || [];
        for (var i = 0; i < decs.length; i++) {
          var d = decs[i];
          if (!d || d.trivial || d.expertText == null) continue;
          st.decisionTotal++;
          if (d.agreed) st.decisionAgreed++;
          if (d.severity === 'key' || d.severity === 'blunder') st.keyDivergences++;
        }
      });

      var pct = function (a, b) { return b > 0 ? Math.round((a / b) * 1000) / 10 : 0; };
      st.winRate = pct(st.wins, st.total);
      st.survivalRate = pct(st.survived, st.total);
      st.avgTurns = st.total > 0 ? Math.round((st.totalTurns / st.total) * 10) / 10 : 0;
      st.expertAgreeRate = pct(st.decisionAgreed, st.decisionTotal);

      ['jun', 'qian', 'te'].forEach(function (k) {
        var b = st.byCamp[k];
        b.winRate = pct(b.wins, b.games);
        b.survivalRate = pct(b.survived, b.games);
      });
      ['novice', 'standard', 'expert'].forEach(function (k) {
        var b = st.byAi[k];
        b.winRate = pct(b.wins, b.games);
      });
      st.byRole = Object.keys(st.byRoleMap).map(function (rid) {
        var r = st.byRoleMap[rid];
        r.winRate = pct(r.wins, r.games);
        r.survivalRate = pct(r.survived, r.games);
        return r;
      }).sort(function (a, b) { return b.games - a.games || b.winRate - a.winRate; });

      return st;
    }
  };
})(FS);
