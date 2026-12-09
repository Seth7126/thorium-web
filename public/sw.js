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

  // 拦截所有包含 /readium-local/ 路径标识的请求
  if (url.pathname.includes('/readium-local/')) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        
        // 1. 尝试完整请求匹配
        let response = await cache.match(event.request);

        // 2. 忽略查询参数再次匹配
        if (!response) {
          const cleanUrl = url.origin + url.pathname;
          response = await cache.match(cleanUrl);
        }

        if (!response) {
          return new Response(`资源未在本地缓存中找到: ${url.pathname}`, {
            status: 404,
            statusText: 'Not Found',
            headers: { 'Content-Type': 'text/plain; charset=utf-8' },
          });
        }

        // 3. 处理音频等资源的 HTTP Range 请求
        const rangeHeader = event.request.headers.get('range');
        if (rangeHeader && response.status === 200) {
          const arrayBuffer = await response.arrayBuffer();
          const bytesMatch = rangeHeader.match(/bytes=(\d+)-(\d*)/);
          
          if (bytesMatch) {
            const total = arrayBuffer.byteLength;
            const start = parseInt(bytesMatch[1], 10);
            const end = bytesMatch[2] ? parseInt(bytesMatch[2], 10) : total - 1;

            if (start >= total || end >= total) {
              return new Response(null, {
                status: 416,
                statusText: 'Range Not Satisfiable',
                headers: { 'Content-Range': `bytes */${total}` }
              });
            }

            const sliced = arrayBuffer.slice(start, end + 1);
            const headers = new Headers(response.headers);
            headers.set('Content-Range', `bytes ${start}-${end}/${total}`);
            headers.set('Content-Length', String(sliced.byteLength));
            headers.set('Accept-Ranges', 'bytes');

            return new Response(sliced, {
              status: 206,
              statusText: 'Partial Content',
              headers,
            });
          }
        }

        return response;
      })()
    );
  }
});
