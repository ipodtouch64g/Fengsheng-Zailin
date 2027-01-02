// 風聲再臨 單機同人版：歷史牌局儲存層（IndexedDB 雙層儲存：明文摘要＋內建 Gzip 壓縮軌跡，500 局上限，相容 .json / .json.gz 匯出與匯入）
var FS = globalThis.FS || (globalThis.FS = {});
(function (S) {
  'use strict';

  var DB_NAME = 'fengsheng_history_v1';
  var DB_VER = 2;
  var STORE = 'matches';
  var PAYLOAD_STORE = 'match_payloads';
  var MAX_RECORDS = 500;

  var dbPromise = null;
  var memStore = [];        // IndexedDB 不可用（私密瀏覽／Node 測試）時的摘要陣列
  var memPayloads = {};     // id -> 壓縮後的 payload 列（與 IndexedDB PAYLOAD_STORE 同構）
  var clearGen = 0;         // 清空全部世代
  var delGenById = {};      // 各對局獨立刪除世代（避免刪 A 局誤殺正在壓縮寫入的 B 局）
  function isStale(id, cg, dg) { return cg !== clearGen || (delGenById[id] || 0) !== dg; }

  function hasIDB() {
    try { return typeof indexedDB !== 'undefined' && !!indexedDB; } catch (e) { return false; }
  }

  function canGzip() {
    return typeof CompressionStream === 'function' &&
      typeof DecompressionStream === 'function' &&
      typeof TextEncoder === 'function' &&
      typeof TextDecoder === 'function';
  }

  function isGzipBytes(u8) {
    return u8 && u8.byteLength >= 2 && u8[0] === 0x1f && u8[1] === 0x8b;
  }

  function runTransformStream(stream, inputU8) {
    var writer = stream.writable.getWriter();
    var reader = stream.readable.getReader();
    var chunks = [], total = 0;
    var CHUNK = 65536;

    function writeAll() {
      var off = 0;
      function next() {
        if (off >= inputU8.byteLength) return writer.close();
        var end = Math.min(off + CHUNK, inputU8.byteLength);
        var slice = inputU8.subarray(off, end);
        off = end;
        return writer.write(slice).then(next);
      }
      return next();
    }

    function readAll() {
      return reader.read().then(function (res) {
        if (res.done) {
          var out = new Uint8Array(total), pos = 0;
          for (var i = 0; i < chunks.length; i++) {
            out.set(chunks[i], pos);
            pos += chunks[i].length;
          }
          return out;
        }
        var v = res.value instanceof Uint8Array ? res.value : new Uint8Array(res.value);
        chunks.push(v);
        total += v.length;
        return readAll();
      });
    }

    return Promise.all([readAll(), writeAll()]).then(function (pair) { return pair[0]; });
  }

  function gzipBytes(u8) {
    return runTransformStream(new CompressionStream('gzip'), u8);
  }

  function gunzipBytes(u8) {
    return runTransformStream(new DecompressionStream('gzip'), u8);
  }

  function summarizeDecisions(decisions) {
    var total = 0, agreed = 0, keyDivergences = 0;
    if (Array.isArray(decisions)) {
      for (var i = 0; i < decisions.length; i++) {
        var d = decisions[i];
        if (!d || d.trivial || d.expertText == null) continue;
        total++;
        if (d.agreed) agreed++;
        if (d.severity === 'key' || d.severity === 'blunder') keyDivergences++;
      }
    }
    return { total: total, agreed: agreed, keyDivergences: keyDivergences };
  }

  function hasInlinePayload(rec) {
    return !!(rec && (Array.isArray(rec.steps) || Array.isArray(rec.decisions) || Array.isArray(rec.exposure)));
  }

  function buildMeta(rec, stats) {
    var meta = {};
    var keys = Object.keys(rec);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (k === 'steps' || k === 'decisions' || k === 'exposure') continue;
      meta[k] = rec[k];
    }
    meta.decSummary = Array.isArray(rec.decisions)
      ? summarizeDecisions(rec.decisions)
      : (rec.decSummary || { total: 0, agreed: 0, keyDivergences: 0 });
    meta.stepCount = Array.isArray(rec.steps) ? rec.steps.length : (rec.stepCount || 0);
    meta._split = true;
    if (stats) {
      meta.enc = stats.enc;
      meta.rawBytes = stats.rawBytes;
      meta.gzBytes = stats.gzBytes;
    }
    return meta;
  }

  function packRecord(rec) {
    var payloadObj = {
      steps: Array.isArray(rec.steps) ? rec.steps : [],
      decisions: Array.isArray(rec.decisions) ? rec.decisions : [],
      exposure: Array.isArray(rec.exposure) ? rec.exposure : []
    };
    var jsonStr = JSON.stringify(payloadObj);
    if (canGzip()) {
      var rawU8 = new TextEncoder().encode(jsonStr);
      return gzipBytes(rawU8).then(function (gzU8) {
        var row = { id: rec.id, enc: 'gzip', gz: gzU8, rawBytes: rawU8.byteLength, gzBytes: gzU8.byteLength };
        return { meta: buildMeta(rec, row), payload: row };
      }).catch(function () {
        var row = { id: rec.id, enc: 'raw', data: payloadObj, rawBytes: jsonStr.length, gzBytes: jsonStr.length };
        return { meta: buildMeta(rec, row), payload: row };
      });
    }
    var rawRow = { id: rec.id, enc: 'raw', data: payloadObj, rawBytes: jsonStr.length, gzBytes: jsonStr.length };
    return Promise.resolve({ meta: buildMeta(rec, rawRow), payload: rawRow });
  }

  function unpackPayload(payloadRow) {
    if (!payloadRow) return Promise.resolve({ steps: [], decisions: [], exposure: [] });
    if (payloadRow.enc === 'gzip' && payloadRow.gz) {
      var u8 = payloadRow.gz instanceof Uint8Array ? payloadRow.gz : new Uint8Array(payloadRow.gz);
      return gunzipBytes(u8).then(function (rawU8) {
        return JSON.parse(new TextDecoder().decode(rawU8));
      });
    }
    if (payloadRow.data) return Promise.resolve(payloadRow.data);
    return Promise.resolve({ steps: [], decisions: [], exposure: [] });
  }

  function mergeMetaAndPayload(meta, payload) {
    var out = Object.assign({}, meta, {
      steps: (payload && payload.steps) || [],
      decisions: (payload && payload.decisions) || [],
      exposure: (payload && payload.exposure) || []
    });
    delete out._split;
    return out;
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
          if (!db.objectStoreNames.contains(PAYLOAD_STORE)) {
            db.createObjectStore(PAYLOAD_STORE, { keyPath: 'id' });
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

  function txOp(storeNames, mode, fn) {
    return openDB().then(function (db) {
      if (!db) return { fallback: true };
      return new Promise(function (resolve, reject) {
        try {
          var tx = db.transaction(storeNames, mode);
          var out = fn(tx);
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

  function memPutPacked(meta, payload) {
    var idx = memStore.findIndex(function (x) { return x.id === meta.id; });
    if (idx >= 0) memStore[idx] = meta;
    else memStore.unshift(meta);
    if (payload) memPayloads[meta.id] = payload;
    memStore.sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); });
    if (memStore.length > MAX_RECORDS) {
      var dropped = memStore.splice(MAX_RECORDS);
      for (var i = 0; i < dropped.length; i++) delete memPayloads[dropped[i].id];
    }
    return meta;
  }

  function pruneOld(db) {
    if (!db) return Promise.resolve();
    return new Promise(function (resolve) {
      try {
        var tx = db.transaction([STORE, PAYLOAD_STORE], 'readwrite');
        var os = tx.objectStore(STORE);
        var ps = tx.objectStore(PAYLOAD_STORE);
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
              ps.delete(c.primaryKey);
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

  // 靜默將 v1 舊版未壓縮紀錄遷移至雙層 Gzip 儲存（保留原 id/ts/note，不阻塞開啟列表）
  var migrating = false;
  function migrateLegacyInBackground(legacyList) {
    if (migrating || !legacyList || !legacyList.length) return;
    migrating = true;
    var cg = clearGen;
    var p = Promise.resolve();
    legacyList.forEach(function (rec) {
      var dg = delGenById[rec.id] || 0;
      p = p.then(function () {
        if (isStale(rec.id, cg, dg)) return;
        return packRecord(rec).then(function (packed) {
          if (isStale(rec.id, cg, dg)) return;
          return txOp([STORE, PAYLOAD_STORE], 'readwrite', function (tx) {
            var os = tx.objectStore(STORE);
            var ps = tx.objectStore(PAYLOAD_STORE);
            var getReq = os.get(rec.id);
            getReq.onsuccess = function () {
              var cur = getReq.result;
              if (!cur || !hasInlinePayload(cur)) return;
              // 保留遷移期間可能剛更新過的備註
              packed.meta.note = typeof cur.note === 'string' ? cur.note : packed.meta.note;
              os.put(packed.meta);
              ps.put(packed.payload);
            };
          });
        });
      }).catch(function () {});
    });
    p.then(function () { migrating = false; });
  }

  function decodeImportInput(input) {
    if (input && typeof input === 'object' && !(input instanceof Uint8Array) && !(input instanceof ArrayBuffer) && !ArrayBuffer.isView(input)) {
      return Promise.resolve(input);
    }
    if (typeof input === 'string') {
      try { return Promise.resolve(JSON.parse(input)); }
      catch (e) { return Promise.reject(new Error('JSON 格式無效，無法匯入')); }
    }
    var u8 = null;
    if (input instanceof Uint8Array) u8 = input;
    else if (input instanceof ArrayBuffer) u8 = new Uint8Array(input);
    else if (ArrayBuffer.isView(input)) u8 = new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    if (!u8) return Promise.reject(new Error('不支援的匯入檔案格式'));

    var textP;
    if (isGzipBytes(u8)) {
      if (!canGzip()) return Promise.reject(new Error('此瀏覽器不支援解壓 .gz 備份檔，請改匯入 .json'));
      textP = gunzipBytes(u8).then(function (raw) { return new TextDecoder().decode(raw); });
    } else {
      textP = Promise.resolve(new TextDecoder().decode(u8));
    }
    return textP.then(function (txt) {
      try { return JSON.parse(txt); }
      catch (e) { throw new Error('JSON 格式無效，無法匯入'); }
    });
  }

  function mergePreservedMeta(metaOnly, prev, clean) {
    if (!prev) return;
    if (!metaOnly.note && prev.note) metaOnly.note = prev.note;
    if (metaOnly.enc == null && prev.enc != null) metaOnly.enc = prev.enc;
    if (metaOnly.rawBytes == null && prev.rawBytes != null) metaOnly.rawBytes = prev.rawBytes;
    if (metaOnly.gzBytes == null && prev.gzBytes != null) metaOnly.gzBytes = prev.gzBytes;
    if (!metaOnly.stepCount && prev.stepCount) metaOnly.stepCount = prev.stepCount;
    if (!clean.decSummary && prev.decSummary) metaOnly.decSummary = prev.decSummary;
  }

  var Store = S.HistoryStore = {
    DB_NAME: DB_NAME,
    MAX_RECORDS: MAX_RECORDS,
    canGzip: canGzip,

    saveMatch: function (rec) {
      var clean = normalizeRecord(rec);
      if (!clean) return Promise.resolve(null);
      var cg = clearGen, dg = delGenById[clean.id] || 0;
      if (!hasInlinePayload(clean)) {
        // 僅有摘要欄位時只更新摘要表，不覆蓋既有壓縮軌跡、備註與壓縮統計
        var metaOnly = buildMeta(clean);
        return txOp(STORE, 'readwrite', function (tx) {
          var os = tx.objectStore(STORE);
          var gReq = os.get(metaOnly.id);
          gReq.onsuccess = function () {
            mergePreservedMeta(metaOnly, gReq.result, clean);
            os.put(metaOnly);
          };
          return { _val: clean };
        }).then(function (r) {
          if (r.fallback) {
            if (isStale(clean.id, cg, dg)) return clean;
            var prevM = memStore.find(function (x) { return x.id === metaOnly.id; });
            mergePreservedMeta(metaOnly, prevM, clean);
            memPutPacked(metaOnly, null);
            return clean;
          }
          return openDB().then(pruneOld).then(function () { return clean; });
        });
      }
      // 先在交易外完成非同步 gzip 壓縮（IndexedDB 交易不可跨非同步 await）
      return packRecord(clean).then(function (packed) {
        if (isStale(clean.id, cg, dg)) return clean;   // 壓縮期間已被清空或刪除，放棄過期寫入
        return txOp([STORE, PAYLOAD_STORE], 'readwrite', function (tx) {
          var os = tx.objectStore(STORE);
          var ps = tx.objectStore(PAYLOAD_STORE);
          if (!packed.meta.note) {
            var gReq = os.get(packed.meta.id);
            gReq.onsuccess = function () {
              if (gReq.result && gReq.result.note) packed.meta.note = gReq.result.note;
              os.put(packed.meta);
              ps.put(packed.payload);
            };
          } else {
            os.put(packed.meta);
            ps.put(packed.payload);
          }
          return { _val: clean };
        }).then(function (r) {
          if (r.fallback) {
            if (isStale(clean.id, cg, dg)) return clean;
            if (!packed.meta.note) {
              var prev = memStore.find(function (x) { return x.id === packed.meta.id; });
              if (prev && prev.note) packed.meta.note = prev.note;
            }
            memPutPacked(packed.meta, packed.payload);
            return clean;
          }
          return openDB().then(pruneOld).then(function () { return clean; });
        });
      });
    },

    // 列表僅讀取輕量摘要（不載入、不解壓 steps/decisions/exposure）
    listMatches: function () {
      return txOp(STORE, 'readonly', function (tx) {
        var box = { _val: [] };
        var req = tx.objectStore(STORE).getAll();
        req.onsuccess = function () {
          var list = (req.result || []).slice().sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); });
          box._val = list;
        };
        return box;
      }).then(function (r) {
        var list = r.fallback
          ? memStore.slice().sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); })
          : (r.result || []);
        if (!r.fallback) {
          var legacy = list.filter(hasInlinePayload);
          if (legacy.length) migrateLegacyInBackground(legacy);
        }
        return list;
      });
    },

    // 點選單局或匯出時才只解壓該局的壓縮軌跡
    getMatch: function (id) {
      if (!id) return Promise.resolve(null);
      return txOp([STORE, PAYLOAD_STORE], 'readonly', function (tx) {
        var box = { _val: null };
        var mReq = tx.objectStore(STORE).get(id);
        mReq.onsuccess = function () {
          var meta = mReq.result || null;
          if (!meta) { box._val = null; return; }
          if (hasInlinePayload(meta)) { box._val = { meta: meta, inline: true }; return; }
          var pReq = tx.objectStore(PAYLOAD_STORE).get(id);
          pReq.onsuccess = function () {
            box._val = { meta: meta, payload: pReq.result || null, inline: false };
          };
        };
        return box;
      }).then(function (r) {
        if (r.fallback) {
          var m = memStore.find(function (x) { return x.id === id; }) || null;
          if (!m) return null;
          if (hasInlinePayload(m)) return m;
          return unpackPayload(memPayloads[id]).then(function (pl) { return mergeMetaAndPayload(m, pl); });
        }
        if (!r.result || !r.result.meta) return null;
        if (r.result.inline) return r.result.meta;
        return unpackPayload(r.result.payload).then(function (pl) { return mergeMetaAndPayload(r.result.meta, pl); });
      });
    },

    // 更新備註僅寫摘要表，零解壓／零重壓縮
    updateNote: function (id, note) {
      if (!id) return Promise.resolve(null);
      var txt = String(note || '');
      return txOp(STORE, 'readwrite', function (tx) {
        var os = tx.objectStore(STORE);
        var box = { _val: null };
        var req = os.get(id);
        req.onsuccess = function () {
          var rec = req.result;
          if (!rec) { box._val = null; return; }
          rec.note = txt;
          os.put(rec);
          box._val = rec;
        };
        return box;
      }).then(function (r) {
        if (r.fallback) {
          var m = memStore.find(function (x) { return x.id === id; }) || null;
          if (!m) return null;
          m.note = txt;
          return m;
        }
        return r.result || null;
      });
    },

    deleteMatch: function (id) {
      if (!id) return Promise.resolve(false);
      delGenById[id] = (delGenById[id] || 0) + 1;
      return txOp([STORE, PAYLOAD_STORE], 'readwrite', function (tx) {
        tx.objectStore(STORE).delete(id);
        tx.objectStore(PAYLOAD_STORE).delete(id);
        return { _val: true };
      }).then(function (r) {
        if (r.fallback) {
          var before = memStore.length;
          memStore = memStore.filter(function (x) { return x.id !== id; });
          delete memPayloads[id];
          return memStore.length !== before;
        }
        return true;
      });
    },

    clearAll: function () {
      clearGen++;
      delGenById = {};
      memStore = [];
      memPayloads = {};
      return txOp([STORE, PAYLOAD_STORE], 'readwrite', function (tx) {
        tx.objectStore(STORE).clear();
        tx.objectStore(PAYLOAD_STORE).clear();
        return { _val: true };
      }).then(function () { return true; });
    },

    getStorageStats: function () {
      return Store.listMatches().then(function (list) {
        var rawBytes = 0, gzBytes = 0, compressedCount = 0;
        for (var i = 0; i < list.length; i++) {
          var m = list[i];
          if (typeof m.rawBytes === 'number') rawBytes += m.rawBytes;
          if (typeof m.gzBytes === 'number') gzBytes += m.gzBytes;
          if (m.enc === 'gzip') compressedCount++;
        }
        return { count: list.length, maxRecords: MAX_RECORDS, compressedCount: compressedCount, rawBytes: rawBytes, gzBytes: gzBytes };
      });
    },

    exportAllJson: function () {
      return Store.listMatches().then(function (summaries) {
        var fullList = [];
        var p = Promise.resolve();
        summaries.forEach(function (s) {
          p = p.then(function () {
            return Store.getMatch(s.id).then(function (full) {
              if (full) fullList.push(full);
            });
          });
        });
        return p.then(function () {
          return JSON.stringify({
            app: 'fengsheng-zailin',
            schema: 'match-history-v1',
            version: S.VERSION || '0.3.34',
            exportedAt: new Date().toISOString(),
            count: fullList.length,
            matches: fullList
          });
        });
      });
    },

    exportAllGzip: function () {
      return Store.exportAllJson().then(function (jsonStr) {
        var parsedCount = 0;
        try { parsedCount = JSON.parse(jsonStr).count || 0; } catch (e) {}
        if (canGzip()) {
          var rawU8 = new TextEncoder().encode(jsonStr);
          return gzipBytes(rawU8).then(function (gzU8) {
            return { bytes: gzU8, compressed: true, count: parsedCount, rawBytes: rawU8.byteLength, gzBytes: gzU8.byteLength };
          });
        }
        var plainU8 = typeof TextEncoder === 'function' ? new TextEncoder().encode(jsonStr) : jsonStr;
        var len = typeof plainU8 === 'string' ? plainU8.length : plainU8.byteLength;
        return { bytes: plainU8, compressed: false, count: parsedCount, rawBytes: len, gzBytes: len };
      });
    },

    importJson: function (input) {
      return decodeImportInput(input).then(function (parsed) {
        var incoming = [];
        if (Array.isArray(parsed)) incoming = parsed;
        else if (parsed && Array.isArray(parsed.matches)) incoming = parsed.matches;
        else if (parsed && parsed.match && parsed.match.id) incoming = [parsed.match];
        else if (parsed && parsed.id && Array.isArray(parsed.steps)) incoming = [parsed];
        else throw new Error('找不到有效的牌局紀錄（須含 matches 陣列或單局紀錄）');

        return Store.listMatches().then(function (existing) {
          var have = {};
          existing.forEach(function (m) { have[m.id] = true; });
          var added = 0, updated = 0;
          var p = Promise.resolve();
          incoming.forEach(function (raw) {
            var rec = normalizeRecord(raw);
            if (!rec || !Array.isArray(rec.players)) return;
            if (have[rec.id]) updated++; else { added++; have[rec.id] = true; }
            p = p.then(function () { return Store.saveMatch(rec); });
          });
          return p.then(function () {
            return Store.listMatches().then(function (all) {
              return { added: added, updated: updated, total: all.length };
            });
          });
        });
      });
    },

    // 彙整個人戰績與變強指標（優先讀取輕量摘要 decSummary，向下相容舊版 inline decisions）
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

        if (m.decSummary) {
          st.decisionTotal += (m.decSummary.total || 0);
          st.decisionAgreed += (m.decSummary.agreed || 0);
          st.keyDivergences += (m.decSummary.keyDivergences || 0);
        } else {
          var decs = m.decisions || [];
          for (var i = 0; i < decs.length; i++) {
            var d = decs[i];
            if (!d || d.trivial || d.expertText == null) continue;
            st.decisionTotal++;
            if (d.agreed) st.decisionAgreed++;
            if (d.severity === 'key' || d.severity === 'blunder') st.keyDivergences++;
          }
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
