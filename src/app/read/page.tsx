"use client";

/**
 * Static-hosting-friendly reader page.
 *
 * Open a local EPUB:  /read/?local=<bookId>
 * Open a manifest:    /read/?url=<encoded manifest URL>
 *
 * Works on GitHub Pages because the page itself is a static file
 * (`/read/index.html`); only the book id / URL travels in the query string.
 */

import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";

import { ErrorDisplay } from "@/components/Misc";
import { StatefulReaderWrapper } from "@/components/Reader/StatefulReaderWrapper";
import { proxyCoverUrl } from "@/app/api/proxy/proxyCoverUrl";
import { usePublication } from "@/hooks/usePublication";
import { useAppSelector } from "@/lib/hooks";
import { ErrorHandler } from "@/helpers/errorHandler";
import { localEpubManifestUrl, registerLocalEpubSW } from "@/lib/localEpub/loadLocalEpub";

interface ReaderProps {
    manifestUrl: string;
    isLocal: boolean;
}

const Reader = ({ manifestUrl, isLocal }: ReaderProps) => {
    const isLoading = useAppSelector(state => state.reader.isLoading);

    const {
        isLoading: publicationLoading,
        error,
        publication,
        profile,
        localDataKey,
    } = usePublication({
        url: manifestUrl,
        onError: err => {
            console.error("Publication loading error:", err);
        },
    });

    if (error) {
        return <ErrorDisplay error={ error } />;
    }

    return publication ? (
        <StatefulReaderWrapper
            profile={ profile }
            publication={ publication }
            localDataKey={ localDataKey }
            isLoading={ isLoading || publicationLoading }
            // Local EPUB covers are same-origin URLs served by the service
            // worker: no proxy needed. Remote manifests keep the CORS proxy
            // where it exists (dev / Cloudflare).
            resolveCoverUrl={ isLocal ? (url: string) => url : proxyCoverUrl }
        />
    ) : null;
};

const ReadPageContent = () => {
    const search = useSearchParams();
    const bookId = search.get("local");
    const remoteUrl = search.get("url");

    const [swReady, setSwReady] = useState(false);

    // The manifest and all book resources are served by the local EPUB
    // service worker. If this page was loaded before the worker was active,
    // reload once so that fetches are intercepted.
    useEffect(() => {
        let cancelled = false;
        const ensureSW = async () => {
            if (!("serviceWorker" in navigator)) {
                setSwReady(true);
                return;
            }
            if (!navigator.serviceWorker.controller) {
                await registerLocalEpubSW();
                if (!cancelled && !sessionStorage.getItem("thorium-web:local-sw-reloaded")) {
                    sessionStorage.setItem("thorium-web:local-sw-reloaded", "1");
                    window.location.reload();
                    return;
                }
            }
            if (!cancelled) setSwReady(true);
        };
        ensureSW().catch(() => {
            if (!cancelled) setSwReady(true);
        });
        return () => {
            cancelled = true;
        };
    }, []);

    const manifestUrl = useMemo(() => {
        if (bookId) return localEpubManifestUrl(bookId);
        if (remoteUrl) return decodeURIComponent(remoteUrl);
        return "";
    }, [bookId, remoteUrl]);

    if (!bookId && !remoteUrl) {
        const error = ErrorHandler.process(
            new Error("Missing ?local=<bookId> or ?url=<manifest URL>"),
            "Local reader"
        );
        return <ErrorDisplay error={ error } />;
    }

    if (!swReady) return null;

    return <Reader manifestUrl={ manifestUrl } isLocal={ !!bookId } />;
};

export default function ReadPage() {
    return (
        <Suspense fallback={ null }>
            <ReadPageContent />
        </Suspense>
    );
}
