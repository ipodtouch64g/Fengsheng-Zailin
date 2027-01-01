// 風聲再臨 單機版 Service Worker：
// - 雙快取隔離：CODE_CACHE 隨程式升版刷新；ASSET_CACHE 獨立常駐，未來升版不會清空已下載的 87 張卡面／26 張角色／音檔
// - /assets/ 圖檔與音檔（含 Safari/iPadOS <audio> Range 206 切片）：Cache-First，零射頻反覆喚醒、完整離線有聲
// - 帶版本號 ?v= 的 CSS/JS：Cache-First（由 Network-First 的 index.html 控制升版，平常重開零額外驗證請求）
// - index.html / manifest.json：Network-First（離線退回快取），確保每次部署一次重開即生效
'use strict';

const CODE_CACHE = 'fengsheng-code-v0.3.34-r15';
const ASSET_CACHE = 'fengsheng-assets-v0.3.34';
const KEEP_CACHES = new Set([CODE_CACHE, ASSET_CACHE]);

const APP_SHELL = [
  './',
  './index.html',
  './manifest.json'
];

const inflightFull = new Map();

function parseRangeHeader(rangeHeader, totalSize) {
  if (!rangeHeader || !rangeHeader.startsWith('bytes=')) return null;
  const spec = rangeHeader.slice(6).split(',')[0].trim();
  const dash = spec.indexOf('-');
  if (dash < 0) return { invalid: true };
  const startStr = spec.slice(0, dash).trim();
  const endStr = spec.slice(dash + 1).trim();
  let start;
  let end;
  if (startStr === '') {
    const suffix = Number(endStr);
    if (!Number.isInteger(suffix) || suffix <= 0) return { invalid: true };
    start = Math.max(0, totalSize - suffix);
    end = totalSize - 1;
  } else {
    start = Number(startStr);
    end = endStr === '' ? totalSize - 1 : Number(endStr);
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start > end || start >= totalSize) {
      return { invalid: true };
    }
    end = Math.min(end, totalSize - 1);
  }
  return { start, end };
}

async function fetchAndCacheFullAsset(cache, cacheKey) {
  let pending = inflightFull.get(cacheKey.url);
  if (!pending) {
    pending = fetch(cacheKey)
      .then(async (res) => {
        if (res && res.status === 200) {
          try { await cache.put(cacheKey, res.clone()); } catch { /* 私密瀏覽配額不足時略過快取 */ }
        }
        return res;
      })
      .finally(() => {
        inflightFull.delete(cacheKey.url);
      });
    inflightFull.set(cacheKey.url, pending);
  }
  return pending;
}

async function handleRangeAsset(req, url) {
  const cache = await caches.open(ASSET_CACHE);
  const cacheKey = new Request(url.origin + url.pathname, { method: 'GET' });
  let fullRes = await cache.match(cacheKey);
  if (!fullRes) {
    try {
      const fetched = await fetchAndCacheFullAsset(cache, cacheKey);
      fullRes = (await cache.match(cacheKey)) || (fetched && fetched.status === 200 ? fetched.clone() : null);
    } catch {
      return fetch(req);
    }
  }
  if (!fullRes || fullRes.status !== 200) return fetch(req);

  const buf = await fullRes.arrayBuffer();
  const total = buf.byteLength;
  const parsed = parseRangeHeader(req.headers.get('range') || '', total);
  if (!parsed) {
    return new Response(buf, {
      status: 200,
      headers: {
        'Content-Type': fullRes.headers.get('Content-Type') || 'application/octet-stream',
        'Content-Length': String(total),
        'Accept-Ranges': 'bytes'
      }
    });
  }
  if (parsed.invalid) {
    return new Response(null, {
      status: 416,
      statusText: 'Range Not Satisfiable',
      headers: {
        'Content-Range': 'bytes */' + total,
        'Accept-Ranges': 'bytes'
      }
    });
  }
  const chunk = buf.slice(parsed.start, parsed.end + 1);
  return new Response(chunk, {
    status: 206,
    statusText: 'Partial Content',
    headers: {
      'Content-Type': fullRes.headers.get('Content-Type') || 'application/octet-stream',
      'Content-Range': 'bytes ' + parsed.start + '-' + parsed.end + '/' + total,
      'Content-Length': String(chunk.byteLength),
      'Accept-Ranges': 'bytes'
    }
  });
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CODE_CACHE).then((cache) =>
      Promise.allSettled(APP_SHELL.map((url) => cache.add(url)))
    ).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k.startsWith('fengsheng-') && !KEEP_CACHES.has(k))
          .map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  const p = url.pathname;
  if (p.endsWith('/profile.html') || p.includes('/profiles/') || p.includes('__baseline') || p.endsWith('/healthz')) {
    return;
  }

  // Safari / iPadOS <audio> Range 206 請求：改由常駐 ASSET_CACHE 本地切片回應，徹底消除射頻喚醒並支援全離線播放
  if (req.headers.has('range')) {
    if (p.includes('/assets/')) {
      event.respondWith(handleRangeAsset(req, url));
    }
    return;
  }

  // 靜態圖檔／音檔：Cache-First 存於獨立 ASSET_CACHE（升版不會清空已快取卡圖與語音，抽牌零網路載入）
  if (p.includes('/assets/')) {
    event.respondWith(
      caches.open(ASSET_CACHE).then(async (cache) => {
        const cacheKey = new Request(url.origin + url.pathname, { method: 'GET' });
        const hit = await cache.match(cacheKey);
        if (hit) return hit;
        const fetched = await fetchAndCacheFullAsset(cache, cacheKey);
        return (await cache.match(cacheKey)) || fetched;
      })
    );
    return;
  }

  // 帶明確版本號 (?v=r11) 的 CSS / JS：Cache-First 存於 CODE_CACHE（版本變更由 Network-First 的 index.html 觸發）
  if (url.searchParams.has('v') && (p.endsWith('.css') || p.endsWith('.js'))) {
    event.respondWith(
      caches.open(CODE_CACHE).then((cache) =>
        cache.match(req).then((hit) => {
          if (hit) return hit;
          return fetch(req).then((res) => {
            if (res && res.status === 200) cache.put(req, res.clone());
            return res;
          });
        })
      )
    );
    return;
  }

  // HTML / manifest / 未帶版本參數之腳本樣式：Network-First（確保每次更新一次重開即生效，離線退回快取）
  if (req.mode === 'navigate' || p.endsWith('/') || p.endsWith('/index.html') ||
      p.endsWith('.css') || p.endsWith('.js') || p.endsWith('.json')) {
    event.respondWith(
      caches.open(CODE_CACHE).then((cache) =>
        fetch(req)
          .then((res) => {
            if (res && res.status === 200) cache.put(req, res.clone());
            return res;
          })
          .catch(() => cache.match(req).then((hit) => hit || (req.mode === 'navigate' ? cache.match('./index.html') : undefined)))
      )
    );
  }
});
