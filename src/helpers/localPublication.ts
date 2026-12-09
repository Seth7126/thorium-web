// src/helpers/localPublication.ts
import { parseEpubFile, getMimeTypeByPath } from './epubParser';

const CACHE_NAME = 'thorium-local-publications-v1';

export function getAppBasePath(): string {
  if (typeof window !== 'undefined') {
    const nextData = (window as any).__NEXT_DATA__;
    if (nextData?.basePath) {
      return nextData.basePath;
    }
  }
  return process.env.NEXT_PUBLIC_BASE_PATH || '';
}

export async function ensureServiceWorkerRegistered(): Promise<void> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    throw new Error('当前浏览器环境不支持 Service Worker，无法进行本地离线渲染。');
  }

  const basePath = getAppBasePath();
  const swUrl = `${basePath}/sw.js`;
  const scope = `${basePath}/`;

  try {
    const registration = await navigator.serviceWorker.register(swUrl, { scope });
    
    if (registration.installing || registration.waiting) {
      await new Promise<void>((resolve) => {
        const sw = registration.installing || registration.waiting;
        sw?.addEventListener('statechange', (e: any) => {
          if (e.target.state === 'activated') {
            resolve();
          }
        });
        // 兜底超时
        setTimeout(resolve, 500);
      });
    }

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
  const basePath = getAppBasePath();
  const baseUrl = `${window.location.origin}${basePath}/readium-local/${publicationId}/`;
  const manifestUrl = `${baseUrl}manifest.json`;

  const cache = await caches.open(CACHE_NAME);

  // 写入生成的 RWPM Manifest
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

  // 写入解压出的所有文件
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
          'Accept-Ranges': 'bytes',
        },
      })
    );
  }

  return manifestUrl;
}
