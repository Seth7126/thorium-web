import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";

// STATIC_EXPORT=1 是 GitHub Pages 静态导出专用开关,Cloudflare 部署不受影响
const isStaticExport = process.env.STATIC_EXPORT === "1";

if (!isStaticExport) {
  initOpenNextCloudflareForDev();
}

const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";

/** @type {import("next").NextConfig} */
const nextConfig = {
  // Disable React running twice as it messes up with iframes
  reactStrictMode: false,
  typedRoutes: true,

  // colorthief's Node.js entry point depends on sharp, which can't run in
  // the Workers runtime. It's only ever called client-side on an
  // HTMLImageElement, so keep it out of the server bundle entirely.
  serverExternalPackages: ["colorthief"],

  // Turbopack configuration
  turbopack: {
    rules: {
      // Handle SVG imports with ?url as file URLs
      "*.svg?url": {
        loaders: ["file-loader"],
        as: "*.svg",
      },
      // Handle all other SVG imports as React components
      "*.svg": {
        loaders: ["@svgr/webpack"],
        as: "*.js",
      },
    },
  },

  ...(isStaticExport
    ? {
        // ── GitHub Pages 静态导出 ──────────────────────────────
        output: "export",
        trailingSlash: true,
        basePath: basePath || undefined,
        assetPrefix: basePath || undefined,
        images: {
          unoptimized: true,
        },
      }
    : {
        // ── Cloudflare Workers 部署(原配置)──────────────────
        assetPrefix: process.env.ASSET_PREFIX || undefined,
        images: {
          remotePatterns: [
            {
              protocol: "https",
              hostname: "www.archive.org",
            },
          ],
        },
        async redirects() {
          const isProduction = process.env.NODE_ENV === "production";
          const isManifestEnabled =
            !isProduction || process.env.MANIFEST_ROUTE_FORCE_ENABLE === "true";

          const redirects = [
            {
              source: "/read/experimental/:identifier",
              destination: "/read/:identifier",
              permanent: true,
            },
          ];

          if (isProduction && !isManifestEnabled) {
            redirects.push({
              source: "/read/manifest/:path*",
              destination: "/",
              permanent: false,
            });
          }

          return redirects;
        },
      }),
};

export default nextConfig;
