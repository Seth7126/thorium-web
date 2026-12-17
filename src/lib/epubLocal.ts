"use client";

/**
 * 客户端本地 EPUB3 加载模块
 *
 * - 用文件选择器读取 .epub(File/Blob)
 * - 在浏览器内解压(fflate),解析 container.xml / OPF / nav / NCX
 * - 生成 Readium Web Publication manifest
 * - 把出版物资源写入 Cache Storage,由 public/epub-local-sw.js 提供服务
 * - 元数据和原始 zip 备份到 IndexedDB,刷新或重启浏览器后仍可重新打开
 *
 * 全程无服务器、无 publication server 参与。
 */

import { unzip } from "fflate";

/* ────────────────────────── 基础工具 ────────────────────────── */

export const publicBasePath = (): string =>
  (process.env.NEXT_PUBLIC_BASE_PATH || "").replace(/\/$/, "");

export const registerEpubLocalSW = async (): Promise<void> => {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  try {
    const base = publicBasePath();
    await navigator.serviceWorker.register(`${base}/epub-local-sw.js`, {
      scope: `${base}/`,
    });
  } catch (e) {
    console.warn("epub-local service worker registration failed:", e);
  }
};

const waitForSWControl = async (timeoutMs = 8000): Promise<void> => {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  if (navigator.serviceWorker.controller) return;
  await new Promise<void>((resolve) => {
    const done = () => {
      navigator.serviceWorker.removeEventListener("controllerchange", onChange);
      clearTimeout(timer);
      resolve();
    };
    const onChange = () => done();
    const timer = setTimeout(done, timeoutMs);
    navigator.serviceWorker.addEventListener("controllerchange", onChange);
  });
};

const dirnameOf = (p: string): string => {
  const i = p.lastIndexOf("/");
  return i === -1 ? "" : p.slice(0, i);
};

const normalizeZipPath = (p: string): string => {
  const parts: string[] = [];
  for (const seg of p.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") {
      parts.pop();
      continue;
    }
    parts.push(seg);
  }
  return parts.join("/");
};

const resolveFromDir = (dir: string, href: string): string => {
  const clean = href.split("#")[0].split("?")[0];
  return normalizeZipPath(dir ? `${dir}/${clean}` : clean);
};

const encodeHrefPath = (p: string): string =>
  p
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");

const EXT_TYPES: Record<string, string> = {
  xhtml: "application/xhtml+xml",
  html: "text/html",
  htm: "text/html",
  css: "text/css",
  js: "text/javascript",
  xml: "application/xml",
  opf: "application/oebps-package+xml",
  ncx: "application/x-dtbncx+xml",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  svg: "image/svg+xml",
  webp: "image/webp",
  ico: "image/x-icon",
  mp3: "audio/mpeg",
  mp4: "video/mp4",
  m4a: "audio/mp4",
  m4b: "audio/mp4",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  opus: "audio/ogg",
  wav: "audio/wav",
  woff: "font/woff",
  woff2: "font/woff2",
  ttf: "font/ttf",
  otf: "font/otf",
  vtt: "text/vtt",
  smil: "application/smil+xml",
  json: "application/json",
};

const guessType = (path: string, mediaTypes: Map<string, string>): string =>
  mediaTypes.get(path) ||
  EXT_TYPES[path.split(".").pop()?.toLowerCase() || ""] ||
  "application/octet-stream";

/* ────────────────────────── XML 解析 ────────────────────────── */

const XML_TEXT = new TextDecoder("utf-8");

const parseXml = (xml: string): Document =>
  new DOMParser().parseFromString(xml, "application/xml");

const collectByLocalName = (root: Element | Document, localName: string): Element[] => {
  const out: Element[] = [];
  const walk = (el: Element) => {
    if (el.localName === localName) out.push(el);
    for (const child of Array.from(el.children)) walk(child);
  };
  if (root instanceof Element) walk(root);
  else if (root.documentElement) walk(root.documentElement);
  return out;
};

/* ─────────────────── EPUB 解析 → RWP manifest ─────────────────── */

export interface ParsedEpub {
  manifest: Record<string, unknown>;
  manifestJson: string;
  /* position-list(每個 readingOrder 文檔一條 Locator),navigator 必需 */
  positionsJson: string;
  files: Map<string, Uint8Array>;
  mediaTypes: Map<string, string>;
  title: string;
  author: string;
  coverBlob: Blob | null;
  identifier: string;
}

interface OpfItem {
  id: string;
  href: string;
  zipPath: string;
  mediaType: string;
  properties: string[];
}

const parseNavToc = (xml: string, navDir: string): Record<string, unknown>[] => {
  const dom = parseXml(xml);
  const navs = collectByLocalName(dom, "nav");
  const tocNav =
    navs.find((n) => {
      const type =
        n.getAttribute("epub:type") ||
        n.getAttributeNS("http://www.idpf.org/2007/ops", "type") ||
        "";
      return type.split(/\s+/).includes("toc");
    }) || navs[0];
  if (!tocNav) return [];
  const firstOl = collectByLocalName(tocNav, "ol")[0];
  if (!firstOl) return [];
  const convertOl = (ol: Element): Record<string, unknown>[] =>
    Array.from(ol.children)
      .filter((li) => li.localName === "li")
      .map((li) => {
        const a = Array.from(li.children).find((c) => c.localName === "a");
        const nested = Array.from(li.children).find((c) => c.localName === "ol");
        const children = nested ? convertOl(nested) : [];
        if (!a) return children.length ? { children } : null;
        const raw = a.getAttribute("href") || "";
        if (!raw) return children.length ? { children } : null;
        const [pathPart, ...frag] = raw.split("#");
        const link: Record<string, unknown> = {
          /* 完整 zip 路径,与 Cache Storage key 一致(见 2026-12-17 修复) */
          href:
            encodeHrefPath(resolveFromDir(navDir, pathPart)) +
            (frag.length ? `#${frag.join("#")}` : ""),
        };
        const title = (a.textContent || "").trim();
        if (title) link.title = title;
        if (children.length) link.children = children;
        return link;
      })
      .filter((l): l is Record<string, unknown> => !!l);
  return convertOl(firstOl);
};

const parseNcxToc = (xml: string, ncxDir: string): Record<string, unknown>[] => {
  const dom = parseXml(xml);
  const navMap = collectByLocalName(dom, "navMap")[0];
  if (!navMap) return [];
  const convertPoints = (parent: Element): Record<string, unknown>[] =>
    Array.from(parent.children)
      .filter((el) => el.localName === "navPoint")
      .map((np) => {
        const label = collectByLocalName(np, "navLabel")[0]?.textContent?.trim() || "";
        const content = collectByLocalName(np, "content")[0]?.getAttribute("src") || "";
        const children = convertPoints(np);
        if (!content) return children.length ? { children } : null;
        const [pathPart, ...frag] = content.split("#");
        const link: Record<string, unknown> = {
          /* 完整 zip 路径,与 Cache Storage key 一致(见 2026-12-17 修复) */
          href:
            encodeHrefPath(resolveFromDir(ncxDir, pathPart)) +
            (frag.length ? `#${frag.join("#")}` : ""),
        };
        if (label) link.title = label;
        if (children.length) link.children = children;
        return link;
      })
      .filter((l): l is Record<string, unknown> => !!l);
  return convertPoints(navMap);
};

export const parseEpub = async (
  entries: Record<string, Uint8Array>
): Promise<ParsedEpub> => {
  /* 1. container.xml → OPF */
  const containerKey = Object.keys(entries).find((k) =>
    /^meta-inf\/container\.xml$/i.test(k)
  );
  if (!containerKey) throw new Error("META-INF/container.xml not found");
  const containerDom = parseXml(XML_TEXT.decode(entries[containerKey]));
  const rootfileEl = collectByLocalName(containerDom, "rootfile")[0];
  const opfPath = rootfileEl?.getAttribute("full-path");
  if (!opfPath) throw new Error("no rootfile in container.xml");
  const opfKey =
    Object.keys(entries).find((k) => k.toLowerCase() === opfPath.toLowerCase()) ||
    opfPath;
  const opfData = entries[opfKey];
  if (!opfData) throw new Error(`package file "${opfPath}" not found`);

  const opfDom = parseXml(XML_TEXT.decode(opfData));
  const opfDir = dirnameOf(normalizeZipPath(opfPath));

  const metadataEl = collectByLocalName(opfDom, "metadata")[0];
  const manifestEl = collectByLocalName(opfDom, "manifest")[0];
  const spineEl = collectByLocalName(opfDom, "spine")[0];
  if (!metadataEl || !manifestEl || !spineEl) {
    throw new Error("invalid EPUB package: missing metadata/manifest/spine");
  }

  /* 2. Dublin Core 元数据与 rendition 元信息 */
  const dcText = (local: string): string =>
    Array.from(metadataEl.children).find((c) => c.localName === local)?.textContent?.trim() || "";
  const dcAll = (local: string): string[] =>
    Array.from(metadataEl.children)
      .filter((c) => c.localName === local)
      .map((c) => (c.textContent || "").trim())
      .filter(Boolean);

  let modified = "";
  let layout = "";
  for (const meta of Array.from(metadataEl.children).filter((c) => c.localName === "meta")) {
    const prop = meta.getAttribute("property") || "";
    if (prop === "dcterms:modified") modified = (meta.textContent || "").trim();
    if (prop === "rendition:layout") layout = (meta.textContent || "").trim();
  }

  /* 3. OPF manifest items */
  const items: OpfItem[] = [];
  const itemMap = new Map<string, OpfItem>();
  for (const el of Array.from(manifestEl.children).filter((c) => c.localName === "item")) {
    const id = el.getAttribute("id") || "";
    const href = el.getAttribute("href") || "";
    if (!id || !href) continue;
    const zipPath = resolveFromDir(opfDir, href);
    const item: OpfItem = {
      id,
      href,
      zipPath,
      mediaType: el.getAttribute("media-type") || "",
      properties: (el.getAttribute("properties") || "").split(/\s+/).filter(Boolean),
    };
    items.push(item);
    itemMap.set(id, item);
  }
  const mediaTypes = new Map<string, string>(items.map((i) => [i.zipPath, i.mediaType]));

  /* 4. spine → readingOrder(linear="no" 归入 resources) */
  const ppd = (spineEl.getAttribute("page-progression-direction") || "").toLowerCase();
  const readingOrder: Record<string, unknown>[] = [];
  const inSpine = new Set<string>();
  for (const ref of Array.from(spineEl.children).filter((c) => c.localName === "itemref")) {
    const item = itemMap.get(ref.getAttribute("idref") || "");
    if (!item) continue;
    const isLinear = (ref.getAttribute("linear") || "yes") !== "no";
    const refProps = (ref.getAttribute("properties") || "").split(/\s+/).filter(Boolean);
    const link: Record<string, unknown> = {
      /* href 统一用完整 zip 路径:manifest 以 /books/<id>/ 为基准解析,
         Cache Storage 也以完整 zip 路径为 key,两边必须一致。
         之前用 relativeHref(opfDir, …) 导致 OPF 在子目录的书全部 404。 */
      href: encodeHrefPath(item.zipPath),
      type: item.mediaType || guessType(item.zipPath, mediaTypes),
    };
    if (refProps.includes("layout-pre-paginated")) link.rendition = { layout: "fixed" };
    if (isLinear) {
      readingOrder.push(link);
      inSpine.add(item.id);
    }
  }

  /* 封面检测:EPUB3 cover-image 属性 → EPUB2 <meta name="cover"> →
     id 含 cover 的图片 → href 文件名含 cover 的图片 */
  const isImageItem = (i: OpfItem): boolean =>
    (i.mediaType || guessType(i.zipPath, mediaTypes)).startsWith("image/");
  const coverItem =
    items.find((i) => i.properties.includes("cover-image")) ||
    (() => {
      for (const meta of Array.from(metadataEl.children).filter((c) => c.localName === "meta")) {
        if ((meta.getAttribute("name") || "").trim().toLowerCase() !== "cover") continue;
        const ref = (meta.getAttribute("content") || "").trim();
        const it = ref ? itemMap.get(ref) : undefined;
        if (it && isImageItem(it)) return it;
        /* 有些 EPUB2 的 content 指向 HTML 封面页而非图片,继续向下兜底 */
      }
      return undefined;
    })() ||
    items.find((i) => isImageItem(i) && /cover/i.test(i.id)) ||
    items.find((i) => isImageItem(i) && /cover/i.test(i.href));
  const navItem = items.find((i) => i.properties.includes("nav"));

  const resources = items
    .filter((i) => !inSpine.has(i.id) && i !== coverItem)
    .map((i) => {
      const link: Record<string, unknown> = {
        href: encodeHrefPath(i.zipPath),
        type: i.mediaType || guessType(i.zipPath, mediaTypes),
      };
      if (i.properties.includes("nav")) link.rel = ["contents"];
      return link;
    });

  /* 5. RWP metadata */
  const identifier = dcText("identifier") || `local-epub-${Date.now()}`;
  const title = dcText("title") || "Untitled";
  const creators = dcAll("creator");
  const languages = dcAll("language");

  const epubMetadata: Record<string, unknown> = {
    identifier,
    title,
    conformsTo: ["https://readium.org/webpub-manifest/profiles/epub"],
  };
  if (creators.length) epubMetadata.author = creators.map((name) => ({ name }));
  if (languages.length) epubMetadata.language = languages;
  const publisher = dcText("publisher");
  if (publisher) epubMetadata.publisher = publisher;
  const description = dcText("description");
  if (description) epubMetadata.description = description;
  if (modified) epubMetadata.modified = modified;
  if (ppd === "rtl" || ppd === "ltr") epubMetadata.readingProgression = ppd;
  if (layout === "fixed" || layout === "reflowable") epubMetadata.rendition = { layout };

  /* 6. links(self + cover + position-list) */
  const links: Record<string, unknown>[] = [
    { href: "manifest.json", rel: ["self"], type: "application/webpub+json" },
  ];
  if (coverItem) {
    links.push({
      href: encodeHrefPath(coverItem.zipPath),
      rel: ["cover"],
      type: coverItem.mediaType || guessType(coverItem.zipPath, mediaTypes),
    });
  }

  /* 7. 目录(nav 优先,NCX 兜底) */
  let toc: Record<string, unknown>[] = [];
  if (navItem) {
    const navData = entries[navItem.zipPath];
    if (navData) toc = parseNavToc(XML_TEXT.decode(navData), dirnameOf(navItem.zipPath));
  }
  if (!toc.length) {
    const ncxId = spineEl.getAttribute("toc");
    const ncxItem =
      (ncxId ? itemMap.get(ncxId) : undefined) ||
      items.find((i) => i.zipPath.toLowerCase().endsWith(".ncx"));
    if (ncxItem) {
      const ncxData = entries[ncxItem.zipPath];
      if (ncxData) toc = parseNcxToc(XML_TEXT.decode(ncxData), dirnameOf(ncxItem.zipPath));
    }
  }

  const manifest: Record<string, unknown> = {
    "@context": "https://readium.org/webpub-manifest/context.jsonld",
    metadata: epubMetadata,
    links,
    readingOrder,
  };
  if (resources.length) manifest.resources = resources;
  if (toc.length) manifest.toc = toc;

  /* 8. position-list:navigator 与进度计算依赖它。
     @readium/shared 的 Publication.positionsFromManifest() 只会读取
     manifest.links 中 rel/type 为 position-list / application/vnd.readium.position-list+json
     的链接;缺失时返回 [],导致 EpubNavigator.load() 里
     this.positions[0] === undefined → go(undefined) → 崩溃
     (Cannot read properties of undefined (reading 'href'))。
     这里为每个 readingOrder 文档生成一条粗粒度 Locator。 */
  const total = readingOrder.length;
  const positions = readingOrder.map((link, i) => ({
    href: link.href,
    type: link.type,
    locations: {
      position: i + 1,
      progression: 0,
      totalProgression: total > 0 ? i / total : 0,
    },
  }));
  const positionsJson = JSON.stringify({ total, positions });
  links.push({
    href: "positions.json",
    rel: ["position-list"],
    type: "application/vnd.readium.position-list+json",
  });

  /* 9. 封面 Blob(首页书库用) */
  let coverBlob: Blob | null = null;
  if (coverItem) {
    const data = entries[coverItem.zipPath];
    if (data) {
      coverBlob = new Blob([data.slice()], {
        type: coverItem.mediaType || guessType(coverItem.zipPath, mediaTypes),
      });
    }
  }

  /* 10. 全部 zip 条目(目录项除外) */
  const files = new Map<string, Uint8Array>();
  for (const [path, data] of Object.entries(entries)) {
    if (!path || path.endsWith("/")) continue;
    files.set(normalizeZipPath(path), data);
  }

  return {
    manifest,
    manifestJson: JSON.stringify(manifest),
    positionsJson,
    files,
    mediaTypes,
    title,
    author: creators.join(", "),
    coverBlob,
    identifier,
  };
};

/* ─────────────────────── IndexedDB 书库 ─────────────────────── */

const DB_NAME = "thorium-web-local-epubs";
const DB_VERSION = 1;
const META_STORE = "meta";
const ZIP_STORE = "zips";

export interface LocalBookMeta {
  id: string;
  title: string;
  author: string;
  fileName: string;
  addedAt: number;
  cover?: Blob;
}

const openDb = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(META_STORE))
        db.createObjectStore(META_STORE, { keyPath: "id" });
      if (!db.objectStoreNames.contains(ZIP_STORE)) db.createObjectStore(ZIP_STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB open failed"));
  });

const idbRequest = <T>(req: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB request failed"));
  });

export const listLocalBooks = async (): Promise<LocalBookMeta[]> => {
  const db = await openDb();
  try {
    const metas = await idbRequest(
      db.transaction(META_STORE).objectStore(META_STORE).getAll() as IDBRequest<LocalBookMeta[]>
    );
    return metas.sort((a, b) => b.addedAt - a.addedAt);
  } finally {
    db.close();
  }
};

const getStoredZip = async (id: string): Promise<Blob | null> => {
  const db = await openDb();
  try {
    return (
      (await idbRequest(
        db.transaction(ZIP_STORE).objectStore(ZIP_STORE).get(id) as IDBRequest<Blob | undefined>
      )) ?? null
    );
  } finally {
    db.close();
  }
};

/* ───────────────────── Cache Storage 挂载 ───────────────────── */

export const BOOKS_URL_PREFIX = (id: string): string =>
  `${window.location.origin}${publicBasePath()}/books/${id}/`;

export const bookManifestUrl = (id: string): string =>
  `${BOOKS_URL_PREFIX(id)}manifest.json`;

/**
 * 阅读页链接。next/link 会自动补 basePath,
 * 但原生 <a> 不会,所以统一用这个帮助函数生成带 basePath 的路径。
 */
export const localReaderUrl = (id: string): string =>
  `${publicBasePath()}/read/local?book=${ id }`;

const bytesToResponse = (data: Uint8Array, contentType: string): Response =>
  new Response(new Blob([data.slice()], { type: contentType }), {
    status: 200,
    headers: { "Content-Type": contentType, "Accept-Ranges": "bytes" },
  });

const mountFiles = async (id: string, parsed: ParsedEpub): Promise<void> => {
  const cache = await caches.open(`epublocal-${id}`);
  const prefix = BOOKS_URL_PREFIX(id);

  await cache.put(
    new Request(`${prefix}manifest.json`),
    new Response(parsed.manifestJson, {
      status: 200,
      headers: { "Content-Type": "application/webpub+json" },
    })
  );

  await cache.put(
    new Request(`${prefix}positions.json`),
    new Response(parsed.positionsJson, {
      status: 200,
      headers: { "Content-Type": "application/vnd.readium.position-list+json" },
    })
  );

  const paths = [...parsed.files.keys()];
  const CHUNK = 16;
  for (let i = 0; i < paths.length; i += CHUNK) {
    await Promise.all(
      paths.slice(i, i + CHUNK).map(async (path) => {
        const data = parsed.files.get(path)!;
        await cache.put(
          new Request(`${prefix}${encodeHrefPath(path)}`),
          bytesToResponse(data, guessType(path, parsed.mediaTypes))
        );
      })
    );
  }
};

/* ────────────────── 打开 / 重新挂载 / 删除 ────────────────── */

export interface OpenLocalEpubResult {
  id: string;
  title: string;
  author: string;
}

export const openLocalEpub = async (file: File): Promise<OpenLocalEpubResult> => {
  const zipData = new Uint8Array(await file.arrayBuffer());
  const entries = await new Promise<Record<string, Uint8Array>>((resolve, reject) =>
    unzip(zipData, (err, data) => (err ? reject(err) : resolve(data)))
  );

  const parsed = await parseEpub(entries);
  const rawId =
    (typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `book-${Date.now()}-${Math.random().toString(16).slice(2)}`);
  const id = rawId.replace(/[^A-Za-z0-9._-]/g, "");

  const db = await openDb();
  try {
    const meta: LocalBookMeta = {
      id,
      title: parsed.title,
      author: parsed.author || file.name,
      fileName: file.name,
      addedAt: Date.now(),
      ...(parsed.coverBlob ? { cover: parsed.coverBlob } : {}),
    };
    const tx = db.transaction([META_STORE, ZIP_STORE], "readwrite");
    tx.objectStore(META_STORE).put(meta);
    tx.objectStore(ZIP_STORE).put(file, id);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("IndexedDB write failed"));
    });
  } finally {
    db.close();
  }

  await mountFiles(id, parsed);
  return { id, title: parsed.title, author: parsed.author || file.name };
};

export const remountStoredBook = async (id: string): Promise<boolean> => {
  const zip = await getStoredZip(id);
  if (!zip) return false;
  const zipData = new Uint8Array(await zip.arrayBuffer());
  const entries = await new Promise<Record<string, Uint8Array>>((resolve, reject) =>
    unzip(zipData, (err, data) => (err ? reject(err) : resolve(data)))
  );
  const parsed = await parseEpub(entries);
  await mountFiles(id, parsed);
  return true;
};

export const ensureBookMounted = async (id: string): Promise<boolean> => {
  await registerEpubLocalSW();
  await waitForSWControl();
  try {
    const cached = await caches.match(bookManifestUrl(id), { ignoreSearch: true });
    if (cached) {
      // 兼容旧版挂载,两种情况都需要重新挂载:
      // 1. manifest 缺少 position-list 链接 → navigator positions 为空而崩溃
      // 2. href 与 Cache key 不一致(旧版用 OPF 相对路径)→ 资源 404
      const json = (await cached.json()) as {
        links?: { rel?: string[] }[];
        readingOrder?: { href?: string }[];
      } | null;
      const hasPositionList = json?.links?.some((l) => l.rel?.includes("position-list"));
      const firstDoc = json?.readingOrder?.[0]?.href?.split("#")[0];
      let firstDocCached = false;
      if (firstDoc) {
        firstDocCached = !!(await caches.match(
          new Request(`${BOOKS_URL_PREFIX(id)}${firstDoc}`),
          { ignoreSearch: true }
        ));
      }
      if (hasPositionList && firstDocCached) return true;
    }
  } catch {
    /* Cache Storage 不可用时仍尝试重新挂载 */
  }
  return remountStoredBook(id);
};

export const removeLocalBook = async (id: string): Promise<void> => {
  const db = await openDb();
  try {
    const tx = db.transaction([META_STORE, ZIP_STORE], "readwrite");
    tx.objectStore(META_STORE).delete(id);
    tx.objectStore(ZIP_STORE).delete(id);
    await new Promise<void>((resolve) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } finally {
    db.close();
  }
  try {
    await caches.delete(`epublocal-${id}`);
  } catch {
    /* ignore */
  }
};
