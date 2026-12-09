// src/helpers/epubParser.ts
import JSZip from 'jszip';

export interface ParsedEpubResult {
  manifest: any;
  files: Map<string, Uint8Array>;
}

interface ManifestItem {
  id: string;
  href: string;
  mediaType: string;
  properties: string[];
}

export interface TocEntry {
  title: string;
  href: string;
  children?: TocEntry[];
}

const MIME_MAP: Record<string, string> = {
  xhtml: 'application/xhtml+xml',
  html: 'text/html',
  htm: 'text/html',
  css: 'text/css',
  js: 'text/javascript',
  json: 'application/json',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  webp: 'image/webp',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  otf: 'font/otf',
  ncx: 'application/x-dtbncx+xml',
  opf: 'application/oebps-package+xml',
  xml: 'application/xml',
};

export const getMimeTypeByPath = (path: string): string => {
  const ext = path.split('.').pop()?.toLowerCase() || '';
  return MIME_MAP[ext] || 'application/octet-stream';
};

export const resolvePath = (baseDir: string, relativePath: string): string => {
  const cleanRelative = relativePath.split('#')[0].split('?')[0];
  const hash = relativePath.includes('#') ? '#' + relativePath.split('#')[1] : '';
  const stack = baseDir ? baseDir.split('/').filter(Boolean) : [];
  const parts = cleanRelative.split('/');

  for (const part of parts) {
    if (part === '' || part === '.') continue;
    if (part === '..') {
      stack.pop();
    } else {
      stack.push(part);
    }
  }
  return stack.join('/') + hash;
};

export async function parseEpubFile(file: File | Blob): Promise<ParsedEpubResult> {
  const zip = await JSZip.loadAsync(file);
  const domParser = new DOMParser();

  // 1. 读取 META-INF/container.xml 寻找 OPF 路径
  const containerEntry = zip.file('META-INF/container.xml');
  if (!containerEntry) {
    throw new Error('无效的 EPUB 格式：缺少 META-INF/container.xml');
  }
  const containerXml = await containerEntry.async('string');
  const containerDoc = domParser.parseFromString(containerXml, 'application/xml');
  const rootfileEl = containerDoc.getElementsByTagName('rootfile')[0];
  const opfPath = rootfileEl?.getAttribute('full-path');

  if (!opfPath) {
    throw new Error('无效的 EPUB 格式：container.xml 中未指定 rootfile 路径');
  }

  // 2. 读取 OPF 文档内容
  const opfEntry = zip.file(opfPath);
  if (!opfEntry) {
    throw new Error(`未找到 OPF 包文档：${opfPath}`);
  }
  const opfDir = opfPath.includes('/') ? opfPath.substring(0, opfPath.lastIndexOf('/') + 1) : '';
  const opfXml = await opfEntry.async('string');
  const opfDoc = domParser.parseFromString(opfXml, 'application/xml');

  // 3. 解析 Manifest 清单项
  const manifestItems = new Map<string, ManifestItem>();
  const itemEls = Array.from(opfDoc.getElementsByTagName('item'));
  for (const item of itemEls) {
    const id = item.getAttribute('id');
    const rawHref = item.getAttribute('href');
    const mediaType = item.getAttribute('media-type') || '';
    const properties = (item.getAttribute('properties') || '').split(/\s+/).filter(Boolean);

    if (id && rawHref) {
      const decodedHref = decodeURI(rawHref);
      const resolvedHref = resolvePath(opfDir, decodedHref);
      manifestItems.set(id, { id, href: resolvedHref, mediaType, properties });
    }
  }

  // 4. 解析 Spine 线性阅读顺序
  const spineEl = opfDoc.getElementsByTagName('spine')[0];
  const pageProgression = spineEl?.getAttribute('page-progression-direction') || 'ltr';
  const itemrefEls = Array.from(opfDoc.getElementsByTagName('itemref'));
  const readingOrder: Array<{ href: string; type: string; title?: string }> = [];

  for (const itemref of itemrefEls) {
    const idref = itemref.getAttribute('idref');
    if (idref && manifestItems.has(idref)) {
      const target = manifestItems.get(idref)!;
      readingOrder.push({
        href: target.href,
        type: target.mediaType,
      });
    }
  }

  // 5. 解析元数据
  const title = opfDoc.getElementsByTagName('dc:title')[0]?.textContent?.trim() ||
                opfDoc.getElementsByTagName('title')[0]?.textContent?.trim() || '未命名书籍';
  const author = opfDoc.getElementsByTagName('dc:creator')[0]?.textContent?.trim() ||
                 opfDoc.getElementsByTagName('creator')[0]?.textContent?.trim() || '未知作者';
  const language = opfDoc.getElementsByTagName('dc:language')[0]?.textContent?.trim() ||
                   opfDoc.getElementsByTagName('language')[0]?.textContent?.trim() || 'en';
  const identifier = opfDoc.getElementsByTagName('dc:identifier')[0]?.textContent?.trim() ||
                     opfDoc.getElementsByTagName('identifier')[0]?.textContent?.trim() ||
                     'urn:uuid:' + Math.random().toString(36).substring(2);

  // 检查版式配置 (Reflowable / Fixed-Layout)
  const metaEls = Array.from(opfDoc.getElementsByTagName('meta'));
  let isFixedLayout = false;
  for (const meta of metaEls) {
    if (meta.getAttribute('property') === 'rendition:layout' && meta.textContent?.trim() === 'pre-paginated') {
      isFixedLayout = true;
      break;
    }
    if (meta.getAttribute('name') === 'rendition:layout' && meta.getAttribute('content') === 'pre-paginated') {
      isFixedLayout = true;
      break;
    }
  }

  // 查找封面图像
  let coverHref: string | undefined;
  const coverItem = Array.from(manifestItems.values()).find(
    item => item.properties.includes('cover-image') || item.id.toLowerCase() === 'cover-image'
  );
  if (coverItem) {
    coverHref = coverItem.href;
  } else {
    const coverMeta = metaEls.find(m => m.getAttribute('name') === 'cover');
    if (coverMeta) {
      const coverId = coverMeta.getAttribute('content');
      if (coverId && manifestItems.has(coverId)) {
        coverHref = manifestItems.get(coverId)!.href;
      }
    }
  }

  // 6. 解析目录 (TOC)
  let toc: TocEntry[] = [];
  const navItem = Array.from(manifestItems.values()).find(item => item.properties.includes('nav'));
  const ncxItem = Array.from(manifestItems.values()).find(item => item.mediaType === 'application/x-dtbncx+xml');

  if (navItem && zip.file(navItem.href)) {
    // EPUB 3 Navigation Document
    const navDir = navItem.href.includes('/') ? navItem.href.substring(0, navItem.href.lastIndexOf('/') + 1) : '';
    const navContent = await zip.file(navItem.href)!.async('string');
    const navDoc = domParser.parseFromString(navContent, 'application/xhtml+xml');
    const navEls = Array.from(navDoc.getElementsByTagName('nav'));
    const tocNav = navEls.find(n => n.getAttribute('epub:type') === 'toc') ||
                   navEls.find(n => n.id === 'toc') ||
                   navEls[0];

    if (tocNav) {
      const parseOl = (olElement: Element): TocEntry[] => {
        const entries: TocEntry[] = [];
        const liList = Array.from(olElement.children).filter(child => child.tagName.toLowerCase() === 'li');
        for (const li of liList) {
          const a = Array.from(li.children).find(c => c.tagName.toLowerCase() === 'a') as HTMLAnchorElement | undefined;
          if (a) {
            const rawLink = a.getAttribute('href') || '';
            const title = a.textContent?.trim() || '';
            const resolvedLink = resolvePath(navDir, rawLink);
            const subOl = Array.from(li.children).find(c => c.tagName.toLowerCase() === 'ol');
            entries.push({
              title,
              href: resolvedLink,
              children: subOl ? parseOl(subOl) : undefined,
            });
          }
        }
        return entries;
      };

      const rootOl = tocNav.getElementsByTagName('ol')[0];
      if (rootOl) {
        toc = parseOl(rootOl);
      }
    }
  } else if (ncxItem && zip.file(ncxItem.href)) {
    // EPUB 2 NCX Document
    const ncxDir = ncxItem.href.includes('/') ? ncxItem.href.substring(0, ncxItem.href.lastIndexOf('/') + 1) : '';
    const ncxContent = await zip.file(ncxItem.href)!.async('string');
    const ncxDoc = domParser.parseFromString(ncxContent, 'application/xml');

    const parseNavPoints = (parent: Element): TocEntry[] => {
      const points = Array.from(parent.children).filter(el => el.tagName.toLowerCase() === 'navpoint');
      const entries: TocEntry[] = [];
      for (const pt of points) {
        const labelEl = pt.getElementsByTagName('text')[0];
        const contentEl = pt.getElementsByTagName('content')[0];
        const title = labelEl?.textContent?.trim() || '未命名小节';
        const src = contentEl?.getAttribute('src') || '';
        const resolvedHref = resolvePath(ncxDir, src);
        const subPoints = parseNavPoints(pt);
        entries.push({
          title,
          href: resolvedHref,
          children: subPoints.length > 0 ? subPoints : undefined,
        });
      }
      return entries;
    };

    const navMap = ncxDoc.getElementsByTagName('navMap')[0];
    if (navMap) {
      toc = parseNavPoints(navMap);
    }
  }

  // 7. 提取未包含在 readingOrder 中的资源列表
  const readingOrderHrefs = new Set(readingOrder.map(item => item.href));
  const resources: any[] = [];
  manifestItems.forEach(item => {
    if (!readingOrderHrefs.has(item.href)) {
      const resEntry: any = {
        href: item.href,
        type: item.mediaType,
      };
      if (item.href === coverHref) {
        resEntry.rel = ['cover'];
      }
      resources.push(resEntry);
    }
  });

  // 8. 构造完整的 Readium WebPub Manifest 对象
  const manifest = {
    '@context': 'https://readium.org/webpub-manifest/context.jsonld',
    metadata: {
      '@type': 'http://schema.org/Book',
      title,
      author,
      identifier,
      language,
      readingProgression: pageProgression,
      conformsTo: 'https://readium.org/webpub-manifest/profiles/epub',
      layout: isFixedLayout ? 'fixed' : 'reflowable',
    },
    links: [
      {
        rel: 'self',
        href: 'manifest.json',
        type: 'application/webpub+json',
      },
    ],
    readingOrder,
    resources,
    toc,
  };

  // 9. 将 zip 中全部二进制资源提取为 Uint8Array
  const files = new Map<string, Uint8Array>();
  for (const [relativePath, zipObject] of Object.entries(zip.files)) {
    if (!zipObject.dir) {
      const data = await zipObject.async('uint8array');
      files.set(relativePath, data);
    }
  }

  return { manifest, files };
}
