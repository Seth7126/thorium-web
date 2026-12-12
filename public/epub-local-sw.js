/* eslint-disable no-restricted-globals */
/**
 * 本地 EPUB 资源服务 Service Worker
 *
 * 拦截 /books/<bookId>/... 请求,从 Cache Storage(epublocal-<bookId>)返回
 * 客户端解压后的 EPUB 资源。部署在 GitHub Pages 子路径下也能工作,
 * 因为匹配基于路径中的 /books/<id>/ 段,与 basePath 无关。
 * 支持 HEAD 与 Range 请求(音频等场景需要)。
 */

const BOOK_PATH = /\/books\/([A-Za-z0-9._-]+)\/(.*)$/;

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" && request.method !== "HEAD") return;

  const url = new URL(request.url);
  const match = url.pathname.match(BOOK_PATH);
  if (!match) return;

  event.respondWith(serveBookResource(match[1], url, request));
});

async function serveBookResource(bookId, url, request) {
  const cache = await caches.open("epublocal-" + bookId);

  let cached =
    (await cache.match(url.href, { ignoreSearch: true })) ||
    (await cache
      .match(url.origin + decodeURIComponent(url.pathname), { ignoreSearch: true })
      .catch(() => undefined));

  if (!cached) {
    return new Response("Resource not found in local EPUB: " + url.pathname, {
      status: 404,
      headers: { "Content-Type": "text/plain" },
    });
  }

  if (request.method === "HEAD") {
    return new Response(null, { status: 200, headers: cached.headers });
  }

  const rangeHeader = request.headers.get("range");
  if (rangeHeader) {
    const buffer = await cached.clone().arrayBuffer();
    const parsed = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
    let start = 0;
    let end = buffer.byteLength - 1;
    if (parsed) {
      if (parsed[1] === "" && parsed[2] !== "") {
        const suffix = parseInt(parsed[2], 10);
        start = Math.max(0, buffer.byteLength - suffix);
      } else {
        start = parsed[1] === "" ? 0 : parseInt(parsed[1], 10);
        end =
          parsed[2] === ""
            ? buffer.byteLength - 1
            : Math.min(parseInt(parsed[2], 10), buffer.byteLength - 1);
      }
    }
    if (start >= buffer.byteLength || start > end) {
      return new Response(null, {
        status: 416,
        headers: { "Content-Range": "bytes */" + buffer.byteLength },
      });
    }
    return new Response(buffer.slice(start, end + 1), {
      status: 206,
      headers: {
        "Content-Type": cached.headers.get("Content-Type") || "application/octet-stream",
        "Content-Length": String(end - start + 1),
        "Content-Range": "bytes " + start + "-" + end + "/" + buffer.byteLength,
        "Accept-Ranges": "bytes",
      },
    });
  }

  const headers = new Headers(cached.headers);
  if (!headers.has("Accept-Ranges")) headers.set("Accept-Ranges", "bytes");
  return new Response(cached.body, { status: 200, headers });
}
