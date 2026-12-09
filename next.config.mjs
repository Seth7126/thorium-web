// next.config.mjs
import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";

// 仅在非静态导出阶段加载 Cloudflare 运行时开发配置
const isStaticExport = process.env.STATIC_EXPORT === "true" || process.env.NODE_ENV === "production";
if (!isStaticExport) {
  initOpenNextCloudflareForDev();
}

// 适配 GitHub Pages 仓库二级路径
const repoName = process.env.GITHUB_REPOSITORY ? `/${process.env.GITHUB_REPOSITORY.split("/")[1]}` : "";
const basePath = process.env.BASE_PATH !== undefined ? process.env.BASE_PATH : (process.env.CI ? repoName : "");

/** @type {import("next").NextConfig} */
const nextConfig = {
  reactStrictMode: false,
  typedRoutes: true,

  // 静态导出配置
  output: isStaticExport ? "export" : undefined,
  basePath: basePath || undefined,
  assetPrefix: basePath || undefined,

  serverExternalPackages: ["colorthief"],

  images: {
    unoptimized: true, // 静态导出必须禁用服务端图片优化
    remotePatterns: [
      {
        protocol: "https",
        hostname: "www.archive.org",
      },
    ],
  },

  turbopack: {
    rules: {
      "*.svg?url": {
        loaders: ["file-loader"],
        as: "*.svg",
      },
      "*.svg": {
        loaders: ["@svgr/webpack"],
        as: "*.js",
      },
    },
  },

  // 仅在非静态构建时启用重定向，避免 output: 'export' 构建报错
  ...(isStaticExport ? {} : {
    async redirects() {
      return [
        {
          source: "/read/experimental/:identifier",
          destination: "/read/:identifier",
          permanent: true,
        },
      ];
    }
  })
};

export default nextConfig;
