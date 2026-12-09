// src/helpers/localPublication.ts
import { parseEpubFile, getMimeTypeByPath } from './epubParser';

const CACHE_NAME = 'thorium-local-publications-v1';

export async function ensureServiceWorkerRegistered(): Promise<void> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    throw new Error('当前浏览器环境不支持 Service Worker，无法进行本地纯静态离线渲染。');
  }

  try {
    await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    await navigator.serviceWorker.ready;
  } catch (error) {
    console.error('Service Worker 注册异常:', error);
    throw error;
  }
}

export async function loadLocalEpub(file: File | Blob): Promise<string> {
  await ensureServiceWorkerRegistered();

  const { manifest, files } = await parseEpubFile(file);
  const publicationId = 'pub-' + Date.now() + '-' + Math.random().toString(36).substring(2, 8);
  const baseUrl = `${window.location.origin}/readium-local/${publicationId}/`;
  const manifestUrl = `${baseUrl}manifest.json`;

  const cache = await caches.open(CACHE_NAME);

  // 写入 Manifest 清单
  await cache.put(
    new Request(manifestUrl),
    new Response(JSON.stringify(manifest), {
      status: 200,
      headers: {
        'Content-Type': 'application/webpub+json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
      },
    })
  );

  // 写入书籍的所有解压静态资源
  for (const [relativePath, data] of files.entries()) {
    const fileUrl = `${baseUrl}${relativePath}`;
    const mimeType = getMimeTypeByPath(relativePath);

    await cache.put(
      new Request(fileUrl),
      new Response(data as unknown as BodyInit, {
        status: 200,
        headers: {
          'Content-Type': mimeType,
          'Access-Control-Allow-Origin': '*',
        },
      })
    );
  }

  return manifestUrl;
}
