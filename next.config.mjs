import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";

const isStaticExport = process.env.STATIC_EXPORT === "true";
const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";

if (!isStaticExport) {
  initOpenNextCloudflareForDev();
}

/** @type {import("next").NextConfig} */
const nextConfig = {
  // Disable React running twice as it messes up with iframes
  reactStrictMode: false,
  typedRoutes: true,

  // colorthief's Node.js entry point depends on sharp, which can't run in
  // the Workers runtime. It's only ever called client-side on an
  // HTMLImageElement, so keep it out of the server bundle entirely.
  serverExternalPackages: ["colorthief"],

  // GitHub Pages project sites serve the app from a subdirectory,
  // e.g. NEXT_PUBLIC_BASE_PATH=/thorium-web
  ...(basePath ? { basePath } : {}),

  // Static export for GitHub Pages (see scripts/static-export.mjs)
  ...(isStaticExport ? { output: "export", trailingSlash: true } : {}),

  // Configure asset prefix for CDN or subdirectory support
  assetPrefix: process.env.ASSET_PREFIX || undefined,

  // Configure image domains for Next.js Image component
  images: {
    // next/image optimization requires a server: disable it in static export
    ...(isStaticExport ? { unoptimized: true } : {}),
    remotePatterns: [
      {
        protocol: "https",
        hostname: "www.archive.org",
      },
    ],
  },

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

  // redirects() is not supported by `output: export`
  ...(isStaticExport
    ? {}
    : {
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
