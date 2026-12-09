"use client";

/**
 * 404 fallback that makes path-based reader URLs work on static hosts
 * (GitHub Pages serves `404.html` for unknown paths, without rewriting).
 *
 * - /read/<identifier>            -> /read/?local=<identifier>, or
 *                                    /read/?url=<manifest> for known demo ids
 * - /read/manifest/<encoded-url>  -> /read/?url=<encoded-url>
 *
 * On dynamic hosts (dev, Cloudflare) the real routes still answer first, so
 * this page only fires on genuine 404s.
 */

import { useEffect } from "react";

import { PUBLICATION_MANIFESTS } from "@/config/publications";

const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH || "";

export default function NotFound() {
    useEffect(() => {
        let path = window.location.pathname;
        if (BASE_PATH && path.startsWith(`${ BASE_PATH }/`)) {
            path = path.slice(BASE_PATH.length);
        }

        const manifestMatch = path.match(/^\/read\/manifest\/(.+)$/);
        if (manifestMatch) {
            window.location.replace(`${ BASE_PATH }/read/?url=${ manifestMatch[1] }`);
            return;
        }

        const readMatch = path.match(/^\/read\/(.+?)(\/)?$/);
        if (readMatch) {
            const identifier = readMatch[1];
            const known = PUBLICATION_MANIFESTS[identifier as keyof typeof PUBLICATION_MANIFESTS];
            if (known) {
                window.location.replace(`${ BASE_PATH }/read/?url=${ encodeURIComponent(known) }`);
            } else {
                window.location.replace(`${ BASE_PATH }/read/?local=${ encodeURIComponent(identifier) }`);
            }
            return;
        }

        // Not a reader route: send the visitor to the home page.
        window.location.replace(`${ BASE_PATH }/`);
    }, []);

    return <p style={ { padding: "2rem" } }>Redirecting…</p>;
}
