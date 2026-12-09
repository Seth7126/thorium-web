/* thorium-web: local EPUB resource service worker.
 *
 * Serves the files of user-picked .epub files from the Cache API at URLs like:
 *     <scope>local-epub/<bookId>/manifest.json
 *     <scope>local-epub/<bookId>/<zip path>
 *
 * The page writes entries into the cache directly (loadLocalEpub.ts); this
 * worker only answers GET/HEAD requests, including the HEAD probes issued by
 * @readium/shared's HttpFetcher. Registered with default scope = /epub-sw.js
 * directory, so it covers the whole app, including GitHub Pages subpaths.
 */

const CACHE_PREFIX = "thorium-local-epub-";
const MARKER = "/local-epub/";

self.addEventListener("install", () => {
    self.skipWaiting();
});

self.addEventListener("activate", event => {
    event.waitUntil(self.clients.claim());
});

const safeDecode = pathname => {
    try {
        return decodeURIComponent(pathname);
    } catch {
        return pathname;
    }
};

self.addEventListener("fetch", event => {
    const request = event.request;
    if (request.method !== "GET" && request.method !== "HEAD") return;

    const url = new URL(request.url);
    if (url.origin !== self.location.origin) return;

    const markerIndex = url.pathname.indexOf(MARKER);
    if (markerIndex === -1) return;

    const rest = url.pathname.slice(markerIndex + MARKER.length); // "<bookId>/<path>"
    const slash = rest.indexOf("/");
    const bookId = slash === -1 ? "" : rest.slice(0, slash);
    if (!bookId) return;

    event.respondWith(handleLocalEpubRequest(request, url, bookId));
});

async function handleLocalEpubRequest(request, url, bookId) {
    const cache = await caches.open(CACHE_PREFIX + bookId);

    // Cache matching is URL-based; use a GET request even for HEAD probes.
    const getUrl = new Request(url.href, { method: "GET" });
    let response = await cache.match(getUrl, { ignoreSearch: true });
    if (!response) {
        const decodedHref = url.origin + safeDecode(url.pathname) + url.search;
        if (decodedHref !== url.href) {
            response = await cache.match(new Request(decodedHref, { method: "GET" }), {
                ignoreSearch: true,
            });
        }
    }

    if (response) {
        if (request.method === "HEAD") {
            return new Response(null, {
                status: 200,
                statusText: "OK",
                headers: response.headers,
            });
        }
        return response;
    }

    return new Response(
        "Not found in local EPUB cache: " + url.pathname,
        { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } }
    );
}
