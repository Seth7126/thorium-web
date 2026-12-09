// src/app/api/proxy/proxyCoverUrl.ts
export const proxyCoverUrl = (url: string): string => {
  if (!url) return '';
  if (
    url.includes('/readium-local/') ||
    url.startsWith('blob:') ||
    url.startsWith('data:') ||
    url.startsWith('/') ||
    (typeof window !== 'undefined' && url.startsWith(window.location.origin))
  ) {
    return url;
  }
  return `/api/proxy?url=${encodeURIComponent(url)}`;
};
