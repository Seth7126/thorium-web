/**
 * Static export build for GitHub Pages.
 *
 * Next.js static export cannot emit API route handlers or dynamic route
 * segments, so this script temporarily moves the few server-only files aside,
 * runs `next build` with STATIC_EXPORT=true, then restores everything.
 *
 * Usage:
 *     NEXT_PUBLIC_BASE_PATH=/your-repo-name pnpm build:static
 * Output lands in ./out
 */

import { existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";

const STASH = ".thorium-static-stash";
const OUT = "out";

// Server-only files that must not be part of a static export.
const STASHED_PATHS = [
    "src/app/api/proxy/route.ts",
    "src/app/api/verify-manifest/route.ts",
    "src/app/read/[identifier]",
    "src/app/read/manifest",
];

const basePath = process.env.NEXT_PUBLIC_BASE_PATH;
if (!basePath) {
    // Deploying to a custom domain or <owner>.github.io root? Then no base
    // path is needed: set ALLOW_EMPTY_BASE_PATH=true to proceed anyway.
    if (process.env.ALLOW_EMPTY_BASE_PATH === "true") {
        console.warn("NEXT_PUBLIC_BASE_PATH is empty: deploying at the domain root.");
    } else {
        console.error(
            "NEXT_PUBLIC_BASE_PATH is required for GitHub Pages project sites, e.g.:\n" +
            "  NEXT_PUBLIC_BASE_PATH=/thorium-web pnpm build:static\n" +
            "(set ALLOW_EMPTY_BASE_PATH=true if you deploy at a domain root)"
        );
        process.exit(1);
    }
}

rmSync(OUT, { recursive: true, force: true });
rmSync(STASH, { recursive: true, force: true });
mkdirSync(STASH, { recursive: true });

const moved = [];
for (const path of STASHED_PATHS) {
    if (existsSync(path)) {
        const dest = `${ STASH }/${ path.replaceAll("/", "__") }`;
        renameSync(path, dest);
        moved.push([path, dest]);
        console.log(`stashed: ${ path }`);
    }
}

let code = 1;
try {
    const result = spawnSync("npx", ["next", "build"], {
        stdio: "inherit",
        shell: process.platform === "win32",
        env: { ...process.env, STATIC_EXPORT: "true" },
    });
    code = result.status ?? 1;
} finally {
    for (const [path, dest] of moved) {
        try {
            renameSync(dest, path);
            console.log(`restored: ${ path }`);
        } catch (error) {
            console.error(`FAILED to restore ${ path } from ${ dest }:`, error);
        }
    }
    rmSync(STASH, { recursive: true, force: true });
}

process.exit(code);
