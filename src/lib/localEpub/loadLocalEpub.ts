/**
 * Loads a local .epub File entirely in the browser:
 * File -> unzip (fflate) -> RWPM (epubParser) -> Cache API entries
 * -> manifest URL served by `public/epub-sw.js`.
 *
 * No publication server involved: the reader's HttpFetcher and the navigator
 * fetch everything from same-origin URLs intercepted by the service worker.
 */

import { unzip as fflateUnzip, unzipSync } from "fflate";
import { encodeZipPath, extType, parseEpub } from "./epubParser";

const CACHE_PREFIX = "thorium-local-epub-";
const INDEX_KEY = "thorium-web:local-epub-index";
const MAX_BOOKS = 8;
const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH || "";

export interface LocalEpubLoadProgress {
    stage: "unzip" | "store";
    done: number;
    total: number;
}

export interface LocalEpubLoadResult {
    bookId: string;
    title: string;
    manifestUrl: string;
    readerUrl: string;
}

export interface LocalEpubIndexEntry {
    id: string;
    title: string;
    addedAt: number;
}

/** Registers `public/epub-sw.js` and waits until it is active. */
export const registerLocalEpubSW = async (): Promise<void> => {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
        throw new Error("Service Workers are not supported by this browser");
    }
    await navigator.serviceWorker.register(`${BASE_PATH}/epub-sw.js`);
    await navigator.serviceWorker.ready;
};

export const localEpubManifestUrl = (bookId: string): string =>
    `${window.location.origin}${BASE_PATH}/local-epub/${bookId}/manifest.json`;

/** Books remembered in this browser (localStorage-backed, newest first). */
export const listLocalEpubs = (): LocalEpubIndexEntry[] => {
    if (typeof window === "undefined") return [];
    try {
        const raw = window.localStorage.getItem(INDEX_KEY);
        const parsed = raw ? (JSON.parse(raw) as LocalEpubIndexEntry[]) : [];
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
};

const upsertIndex = (entry: LocalEpubIndexEntry): LocalEpubIndexEntry[] => {
    const next = [entry, ...listLocalEpubs().filter(e => e.id !== entry.id)];
    window.localStorage.setItem(INDEX_KEY, JSON.stringify(next.slice(0, MAX_BOOKS)));
    return next;
};

/** Deletes cache + index entries beyond the MAX_BOOKS most recent ones. */
const pruneOldBooks = async (currentId: string): Promise<void> => {
    const index = listLocalEpubs();
    const stale = index.filter(e => e.id !== currentId).slice(Math.max(0, MAX_BOOKS - 1));
    if (typeof caches !== "undefined") {
        for (const entry of stale) {
            try {
                await caches.delete(CACHE_PREFIX + entry.id);
            } catch {
                // ignore
            }
        }
    }
    if (stale.length > 0) {
        const keep = index.filter(e => !stale.some(s => s.id === e.id));
        window.localStorage.setItem(INDEX_KEY, JSON.stringify(keep));
    }
};

/** FNV-1a -> stable book id from file identity (same file => same id). */
const fnv1a = (s: string): string => {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(36) + "-" + s.length.toString(36);
};

const unzipFile = async (data: Uint8Array): Promise<Record<string, Uint8Array>> => {
    // Async path runs in a worker (via fflate); sync fallback if workers fail.
    try {
        return (await new Promise<Record<string, Uint8Array>>((resolve, reject) => {
            fflateUnzip(data, (err, out) => (err ? reject(err) : resolve(out as Record<string, Uint8Array>)));
        })) as Record<string, Uint8Array>;
    } catch {
        return unzipSync(data) as unknown as Record<string, Uint8Array>;
    }
};

/**
 * Unzips, parses and stores a local EPUB. Resolves with the URLs needed to
 * open it in the reader. Progress is reported through `onProgress`.
 */
export const loadLocalEpubFile = async (
    file: File,
    onProgress?: (p: LocalEpubLoadProgress) => void
): Promise<LocalEpubLoadResult> => {
    if (typeof window === "undefined") throw new Error("loadLocalEpubFile must run in the browser");
    if (typeof caches === "undefined") {
        throw new Error("Cache Storage unavailable: the app must be served over HTTPS or localhost");
    }

    onProgress?.({ stage: "unzip", done: 0, total: 1 });
    const bytes = new Uint8Array(await file.arrayBuffer());
    const files = await unzipFile(bytes);

    const bookId = fnv1a(`${file.name}|${file.size}|${file.lastModified}`);
    const parsed = parseEpub(files, {
        fallbackTitle: file.name.replace(/\.epub$/i, "") || file.name,
    });

    const base = `${window.location.origin}${BASE_PATH}/local-epub/${bookId}/`;
    const cache = await caches.open(CACHE_PREFIX + bookId);

    const entries = Object.entries(files);
    const total = entries.length + 2;
    let done = 0;

    for (const [path, data] of entries) {
        const type = parsed.mediaTypes[path] ?? extType(path);
        await cache.put(
            new Request(base + encodeZipPath(path)),
            new Response(data as unknown as BodyInit, {
                headers: { "Content-Type": type },
            })
        );
        onProgress?.({ stage: "store", done: ++done, total });
    }

    await cache.put(
        new Request(base + "manifest.json"),
        new Response(JSON.stringify(parsed.manifest), {
            headers: { "Content-Type": "application/webpub+json; charset=utf-8" },
        })
    );
    onProgress?.({ stage: "store", done: ++done, total });

    await cache.put(
        new Request(base + "__readium__/positions.json"),
        new Response(JSON.stringify(parsed.positions), {
            headers: { "Content-Type": "application/vnd.readium.position-list+json" },
        })
    );
    onProgress?.({ stage: "store", done, total });

    await pruneOldBooks(bookId);
    upsertIndex({ id: bookId, title: parsed.title, addedAt: Date.now() });

    return {
        bookId,
        title: parsed.title,
        manifestUrl: base + "manifest.json",
        readerUrl: `${BASE_PATH}/read/?local=${encodeURIComponent(bookId)}`,
    };
};
