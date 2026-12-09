// public/sw.js
const CACHE_NAME = 'thorium-local-publications-v1';

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // 拦截所有指向虚拟本地图书域名的请求
  if (url.pathname.includes('/readium-local/')) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        
        // 尝试匹配完整请求（包括参数）
        let response = await cache.match(event.request);
        if (response) {
          return response;
        }

        // 去除查询字符串后再次尝试匹配
        const cleanUrl = url.origin + url.pathname;
        response = await cache.match(cleanUrl);
        if (response) {
          return response;
        }

        return new Response('资源未在本地缓存中找到: ' + url.pathname, {
          status: 404,
          statusText: 'Not Found',
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        });
      })()
    );
  }
});
