/**
 * Client-side EPUB parser: unzipped EPUB files -> Readium Web Publication Manifest (RWPM).
 *
 * Pure browser module (DOMParser / TextDecoder). No React, no server code.
 * The produced manifest uses HREFs relative to the manifest URL served by the
 * local EPUB service worker (`local-epub/<bookId>/manifest.json`), where every
 * HREF maps 1:1 to a path inside the ZIP archive.
 */

export type EpubFiles = Record<string, Uint8Array>;

export interface ParsedEpub {
    /** RWPM JSON (serialized form, ready for JSON.stringify) */
    manifest: Record<string, unknown>;
    /** Position list, exposed through a `application/vnd.readium.position-list+json` link */
    positions: { total: number; positions: Array<Record<string, unknown>> };
    /** ZIP path -> media type, for all resources declared in the package document */
    mediaTypes: Record<string, string>;
    title: string;
    coverPath: string | null;
}

export const EPUB_PROFILE = "https://readium.org/webpub-manifest/profiles/epub";

const FALLBACK_TYPES: Record<string, string> = {
    xhtml: "application/xhtml+xml",
    html: "text/html",
    htm: "text/html",
    css: "text/css",
    js: "text/javascript",
    json: "application/json",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    gif: "image/gif",
    svg: "image/svg+xml",
    webp: "image/webp",
    mp3: "audio/mpeg",
    m4a: "audio/mp4",
    aac: "audio/aac",
    mp4: "video/mp4",
    ogg: "audio/ogg",
    oga: "audio/ogg",
    webm: "video/webm",
    wav: "audio/wav",
    woff: "font/woff",
    woff2: "font/woff2",
    ttf: "font/ttf",
    otf: "font/otf",
    ncx: "application/x-dtbncx+xml",
    opf: "application/oebps-package+xml",
    xml: "application/xml",
    smil: "application/smil+xml",
    pls: "application/pls+xml",
    txt: "text/plain",
    vtt: "text/vtt",
};

export const extType = (path: string): string => {
    const ext = (path.split(".").pop() || "").toLowerCase();
    return FALLBACK_TYPES[ext] || "application/octet-stream";
};

/** Encodes a raw ZIP path into a URL path (segment by segment, keeps "/"). */
export const encodeZipPath = (p: string): string =>
    p.split("/").map(encodeURIComponent).join("/");

const safeDecode = (s: string): string => {
    try {
        return decodeURIComponent(s);
    } catch {
        return s;
    }
};

const dirname = (p: string): string => {
    const i = p.lastIndexOf("/");
    return i === -1 ? "" : p.slice(0, i);
};

/** Resolves a package-document href against the OPF directory, into a raw ZIP path. */
export const resolveZipPath = (baseDir: string, href: string): string => {
    let h = href.split("#")[0];
    if (h.startsWith("/")) return safeDecode(h.slice(1));
    const parts = baseDir ? baseDir.split("/") : [];
    for (const seg of h.split("/")) {
        if (!seg || seg === ".") continue;
        if (seg === "..") parts.pop();
        else parts.push(seg);
    }
    return safeDecode(parts.join("/"));
};

const tags = (root: Document | Element, name: string): Element[] =>
    Array.from(root.getElementsByTagName(name));

const text = (el: Element | undefined | null): string =>
    (el?.textContent || "").trim();

const parseXml = (xml: string): Document => {
    const doc = new DOMParser().parseFromString(xml, "application/xml");
    if (doc.getElementsByTagName("parsererror").length > 0) {
        throw new Error("Invalid XML document");
    }
    return doc;
};

/** Finds a ZIP entry, tolerating case and percent-encoding differences. */
const findFile = (files: EpubFiles, path: string): string | null => {
    if (path in files) return path;
    const lower = path.toLowerCase();
    for (const key of Object.keys(files)) {
        if (key.toLowerCase() === lower) return key;
    }
    const decoded = safeDecode(path);
    for (const key of Object.keys(files)) {
        if (safeDecode(key) === decoded) return key;
    }
    return null;
};

interface ManifestItem {
    id: string;
    href: string;
    zipPath: string;
    mediaType: string;
    props: string[];
}

interface SpineItemref {
    idref: string;
    id: string | null;
    linear: boolean;
    props: string[];
    pageProgression: string | null;
}

interface TocEntry {
    href: string;
    title: string;
    children: TocEntry[];
}

const parseNavToc = (doc: Document, files: EpubFiles, opfDir: string): TocEntry[] => {
    const navs = Array.from(doc.getElementsByTagName("nav"));
    const tocNav =
        navs.find(n => (n.getAttribute("epub:type") || "").split(/\s+/).includes("toc")) ||
        navs[0];
    if (!tocNav) return [];

    const toEntry = (a: HTMLAnchorElement): TocEntry | null => {
        const rawHref = a.getAttribute("href") || "";
        if (!rawHref || /^(https?:|mailto:|tel:)/i.test(rawHref)) return null;
        const [path, frag] = rawHref.split("#");
        const zipPath = resolveZipPath(opfDir, path);
        if (!zipPath || !findFile(files, zipPath)) return null;
        const href = encodeZipPath(zipPath) + (frag ? `#${frag}` : "");
        return { href, title: (a.textContent || zipPath).trim(), children: [] };
    };

    const walkOl = (ol: Element): TocEntry[] => {
        const entries: TocEntry[] = [];
        for (const li of Array.from(ol.children).filter(el => el.tagName === "LI")) {
            const a = li.querySelector("a[href]");
            const entry = a ? toEntry(a as HTMLAnchorElement) : null;
            const childOl = li.querySelector("ol");
            const children = childOl ? walkOl(childOl) : [];
            if (entry) {
                entry.children = children;
                entries.push(entry);
            } else {
                entries.push(...children);
            }
        }
        return entries;
    };

    const rootOl = tocNav.querySelector("ol");
    return rootOl ? walkOl(rootOl) : [];
};

const parseNcxToc = (ncx: Document, files: EpubFiles, opfDir: string): TocEntry[] => {
    const walk = (point: Element): TocEntry[] => {
        const entries: TocEntry[] = [];
        for (const np of Array.from(point.children).filter(el => el.tagName === "navPoint")) {
            const src = np.getElementsByTagName("content")[0]?.getAttribute("src") || "";
            const label = text(np.getElementsByTagName("navLabel")[0]?.getElementsByTagName("text")[0]);
            const [path, frag] = src.split("#");
            const zipPath = resolveZipPath(opfDir, path);
            if (zipPath && findFile(files, zipPath)) {
                entries.push({
                    href: encodeZipPath(zipPath) + (frag ? `#${frag}` : ""),
                    title: label || zipPath,
                    children: walk(np),
                });
            } else {
                entries.push(...walk(np));
            }
        }
        return entries;
    };
    const navMap = ncx.getElementsByTagName("navMap")[0];
    return navMap ? walk(navMap) : [];
};

export const parseEpub = (
    files: EpubFiles,
    opts: { fallbackTitle: string }
): ParsedEpub => {
    const containerKey = findFile(files, "META-INF/container.xml");
    if (!containerKey) throw new Error("META-INF/container.xml not found (is this a valid EPUB?)");

    const container = parseXml(new TextDecoder().decode(files[containerKey]));
    const rootfilePath = container.getElementsByTagName("rootfile")[0]?.getAttribute("full-path");
    if (!rootfilePath) throw new Error("No rootfile found in container.xml");

    const opfKey = findFile(files, rootfilePath);
    if (!opfKey) throw new Error(`Package document not found in ZIP: ${rootfilePath}`);

    const opf = parseXml(new TextDecoder().decode(files[opfKey]));
    const opfDir = dirname(opfKey);

    // ── Package manifest items ────────────────────────────────────────────────
    const items = new Map<string, ManifestItem>();
    for (const el of tags(opf, "item")) {
        const id = el.getAttribute("id") || "";
        const href = el.getAttribute("href") || "";
        if (!id || !href) continue;
        const zipPath = resolveZipPath(opfDir, href);
        items.set(id, {
            id,
            href,
            zipPath,
            mediaType: el.getAttribute("media-type") || extType(zipPath),
            props: (el.getAttribute("properties") || "").split(/\s+/).filter(Boolean),
        });
    }

    // ── Spine ─────────────────────────────────────────────────────────────────
    const spineEls = tags(opf, "itemref");
    const spine: SpineItemref[] = spineEls.map(el => ({
        idref: el.getAttribute("idref") || "",
        id: el.getAttribute("id"),
        linear: el.getAttribute("linear") !== "no",
        props: (el.getAttribute("properties") || "").split(/\s+/).filter(Boolean),
        pageProgression: el.getAttribute("page-progression-direction"),
    }));

    // rendition:* refinements (global and per-itemref/item)
    const refined = new Map<string, Map<string, string>>();
    const globalProps = new Map<string, string>();
    for (const meta of tags(opf, "meta")) {
        const property = meta.getAttribute("property") || "";
        const refines = meta.getAttribute("refines");
        const value = text(meta);
        if (!property || !value) continue;
        if (refines) {
            const id = refines.replace(/^#/, "");
            if (!refined.has(id)) refined.set(id, new Map());
            refined.get(id)!.set(property, value);
        } else {
            globalProps.set(property, value);
        }
    }

    // ── Metadata ──────────────────────────────────────────────────────────────
    const metadataEl = opf.getElementsByTagName("metadata")[0];
    if (!metadataEl) throw new Error("No metadata element in package document");

    const title = text(metadataEl.getElementsByTagName("dc:title")[0]) || opts.fallbackTitle;
    const languages = tags(metadataEl, "dc:language").map(text).filter(Boolean);
    const identifier =
        text(metadataEl.getElementsByTagName("dc:identifier")[0]) || `urn:local-epub:${opts.fallbackTitle}`;
    const authors = tags(metadataEl, "dc:creator").map(text).filter(Boolean).map(name => ({ name }));
    const publishers = tags(metadataEl, "dc:publisher").map(text).filter(Boolean).map(name => ({ name }));
    const description = text(metadataEl.getElementsByTagName("dc:description")[0]) || undefined;
    const subjects = tags(metadataEl, "dc:subject").map(text).filter(Boolean).map(name => ({ name }));
    const published = text(metadataEl.getElementsByTagName("dc:date")[0]) || undefined;

    const modifiedRaw = globalProps.get("dcterms:modified");
    const modified = modifiedRaw && !isNaN(Date.parse(modifiedRaw))
        ? new Date(modifiedRaw).toISOString()
        : new Date().toISOString();

    const globalLayout = globalProps.get("rendition:layout") === "pre-paginated" ? "fixed" : undefined;

    // Reading progression from the first declared spine direction
    const progression = spine
        .map(r => r.pageProgression)
        .find(d => d === "ltr" || d === "rtl");

    // ── Nav / NCX ─────────────────────────────────────────────────────────────
    let navItem: ManifestItem | undefined;
    let ncxItem: ManifestItem | undefined;
    for (const item of items.values()) {
        if (item.props.includes("nav") && !navItem) navItem = item;
        if (item.mediaType === "application/x-dtbncx+xml" && !ncxItem) ncxItem = item;
    }
    if (!ncxItem) {
        const spineToc = opf.getElementsByTagName("spine")[0]?.getAttribute("toc");
        if (spineToc) ncxItem = items.get(spineToc);
    }

    let toc: TocEntry[] = [];
    if (navItem) {
        const navKey = findFile(files, navItem.zipPath);
        if (navKey) {
            try {
                const navDoc = new DOMParser().parseFromString(
                    new TextDecoder().decode(files[navKey]),
                    "text/html"
                );
                toc = parseNavToc(navDoc, files, opfDir);
            } catch {
                toc = [];
            }
        }
    }
    if (!toc.length && ncxItem) {
        const ncxKey = findFile(files, ncxItem.zipPath);
        if (ncxKey) {
            try {
                const ncxDoc = parseXml(new TextDecoder().decode(files[ncxKey]));
                toc = parseNcxToc(ncxDoc, files, opfDir);
            } catch {
                toc = [];
            }
        }
    }

    // ── Cover ─────────────────────────────────────────────────────────────────
    let coverItem: ManifestItem | undefined =
        Array.from(items.values()).find(i => i.props.includes("cover-image"));
    if (!coverItem) {
        const coverId = tags(metadataEl, "meta")
            .find(m => m.getAttribute("name") === "cover")
            ?.getAttribute("content");
        if (coverId) coverItem = items.get(coverId);
    }

    // ── Reading order & resources ─────────────────────────────────────────────
    const readingOrder: Array<Record<string, unknown>> = [];
    const readingOrderPaths = new Set<string>();
    const mediaTypes: Record<string, string> = {};

    const linkFor = (item: ManifestItem, itemref?: SpineItemref): Record<string, unknown> => {
        mediaTypes[item.zipPath] = item.mediaType;
        const properties: Record<string, string> = {};
        if (itemref) {
            const pageSpread = itemref.props.find(p => p.startsWith("page-spread-"));
            if (pageSpread) properties.page = pageSpread.replace("page-spread-", "");
            const refinedProps = itemref.id ? refined.get(itemref.id) : undefined;
            const layout = refinedProps?.get("rendition:layout");
            if (layout) properties.layout = layout === "pre-paginated" ? "fixed" : "reflowable";
            const orientation = refinedProps?.get("rendition:orientation");
            if (orientation && orientation !== "auto") properties.orientation = orientation;
            const spread = refinedProps?.get("rendition:spread");
            if (spread && spread !== "auto") properties.spread = spread;
        }
        const link: Record<string, unknown> = {
            href: encodeZipPath(item.zipPath),
            type: item.mediaType,
        };
        if (Object.keys(properties).length > 0) link.properties = properties;
        return link;
    };

    for (const itemref of spine) {
        const item = items.get(itemref.idref);
        if (!item) continue;
        if (!itemref.linear) continue;
        if (!/x?html/.test(item.mediaType)) continue;
        if (readingOrderPaths.has(item.zipPath)) continue;
        readingOrder.push(linkFor(item, itemref));
        readingOrderPaths.add(item.zipPath);
    }
    if (readingOrder.length === 0) throw new Error("Empty spine: no readable document in this EPUB");

    const resources: Array<Record<string, unknown>> = [];
    for (const item of items.values()) {
        if (readingOrderPaths.has(item.zipPath)) continue;
        if (item.zipPath === opfKey) continue;
        mediaTypes[item.zipPath] = item.mediaType;
        resources.push({ href: encodeZipPath(item.zipPath), type: item.mediaType });
    }

    // ── Positions (one per reading-order item) ────────────────────────────────
    const n = readingOrder.length;
    const positions = {
        total: n,
        positions: readingOrder.map((link, i) => ({
            href: (link as { href: string }).href,
            locations: {
                progression: 0,
                position: i + 1,
                totalProgression: n > 0 ? i / n : 0,
            },
        })),
    };

    // ── RWPM assembly ─────────────────────────────────────────────────────────
    const links: Array<Record<string, unknown>> = [
        {
            href: encodeZipPath(opfKey),
            rel: "publication",
            type: "application/oebps-package+xml",
        },
    ];
    if (navItem) {
        links.push({
            href: encodeZipPath(navItem.zipPath),
            rel: "contents",
            type: navItem.mediaType,
        });
    }
    if (coverItem) {
        links.push({
            href: encodeZipPath(coverItem.zipPath),
            rel: "cover",
            type: coverItem.mediaType,
        });
    }
    links.push({
        href: "__readium__/positions.json",
        type: "application/vnd.readium.position-list+json",
    });

    const metadata: Record<string, unknown> = {
        identifier,
        title,
        language: languages.length > 0 ? languages : ["und"],
        modified,
        conformsTo: [EPUB_PROFILE],
    };
    if (authors.length > 0) metadata.author = authors;
    if (publishers.length > 0) metadata.publisher = publishers;
    if (description) metadata.description = description;
    if (subjects.length > 0) metadata.subject = subjects;
    if (published) metadata.published = published;
    if (globalLayout) metadata.layout = globalLayout;
    if (progression) metadata.readingProgression = progression;

    const manifest: Record<string, unknown> = {
        "@context": "https://readium.org/webpub-manifest/context.jsonld",
        metadata,
        links,
        readingOrder,
    };
    if (resources.length > 0) manifest.resources = resources;
    if (toc.length > 0) manifest.toc = toc;

    return {
        manifest,
        positions,
        mediaTypes,
        title,
        coverPath: coverItem?.zipPath ?? null,
    };
};
