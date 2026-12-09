// src/app/api/verify-manifest/verifyDomain.ts
export async function verifyManifestUrl(url: string): Promise<boolean> {
  if (!url) return false;

  try {
    const decodedUrl = decodeURIComponent(url);

    // 本地虚拟资源、Blob 或同源相对路径直接判定合法，无需请求服务端
    if (
      decodedUrl.includes('/readium-local/') ||
      decodedUrl.startsWith('blob:') ||
      decodedUrl.startsWith('data:') ||
      decodedUrl.startsWith('/') ||
      (typeof window !== 'undefined' && decodedUrl.startsWith(window.location.origin))
    ) {
      return true;
    }

    const response = await fetch(`/api/verify-manifest?url=${encodeURIComponent(decodedUrl)}`);
    return response.ok;
  } catch {
    // 静态导出环境下 API 404 时，若为同源则保持放行
    if (typeof window !== 'undefined' && url.includes(window.location.hostname)) {
      return true;
    }
    return false;
  }
}
