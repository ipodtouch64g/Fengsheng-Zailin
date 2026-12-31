// 風聲再臨 單機版 Service Worker：離線快取靜態資源，減少平板網路射頻喚醒與重載耗電
'use strict';

const CACHE_NAME = 'fengsheng-v0.3.34-r3';

const APP_SHELL = [
  './',
  './index.html',
  './manifest.json'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.allSettled(APP_SHELL.map((url) => cache.add(url)))
    ).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k.startsWith('fengsheng-') && k !== CACHE_NAME)
          .map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  // Range 請求（如 Safari/iPadOS 音檔 206 串流）交由伺服器直接處理，避免 Cache API 拒存 206
  if (req.headers.has('range')) return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  const p = url.pathname;
  if (p.endsWith('/profile.html') || p.includes('/profiles/') || p.includes('__baseline') || p.endsWith('/healthz')) {
    return;
  }

  // 靜態圖檔／音檔：Cache-First（平板第二次開啟零網路請求）
  if (p.includes('/assets/')) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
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

  // HTML 導覽：Network-First + 離線快取備援
  if (req.mode === 'navigate' || p.endsWith('/') || p.endsWith('/index.html')) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        fetch(req)
          .then((res) => {
            if (res && res.status === 200) cache.put(req, res.clone());
            return res;
          })
          .catch(() => cache.match(req).then((hit) => hit || cache.match('./index.html')))
      )
    );
    return;
  }

  // CSS / JS / manifest：Stale-While-Revalidate（秒開＋背景靜默更新）
  if (p.endsWith('.css') || p.endsWith('.js') || p.endsWith('.json')) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(req).then((hit) => {
          const net = fetch(req)
            .then((res) => {
              if (res && res.status === 200) cache.put(req, res.clone());
              return res;
            })
            .catch(() => hit);
          return hit || net;
        })
      )
    );
  }
});
