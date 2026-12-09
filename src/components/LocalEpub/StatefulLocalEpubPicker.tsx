"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
    listLocalEpubs,
    loadLocalEpubFile,
    registerLocalEpubSW,
    LocalEpubLoadProgress,
    LocalEpubIndexEntry,
} from "@/lib/localEpub/loadLocalEpub";

const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH || "";

/**
 * Home-page section: pick a local .epub file, unzip + convert it to a RWPM in
 * the browser, then open it in the reader at `/read/?local=<bookId>`.
 * Also lists books previously opened on this device.
 */
export const StatefulLocalEpubPicker = () => {
    const inputRef = useRef<HTMLInputElement>(null);
    const [busy, setBusy] = useState(false);
    const [progress, setProgress] = useState<LocalEpubLoadProgress | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [recent, setRecent] = useState<LocalEpubIndexEntry[]>([]);

    useEffect(() => {
        setRecent(listLocalEpubs());
    }, []);

    const openBook = useCallback(async (file: File) => {
        setBusy(true);
        setError(null);
        setProgress(null);
        try {
            await registerLocalEpubSW();
            const result = await loadLocalEpubFile(file, setProgress);
            setRecent(listLocalEpubs());
            // Hard navigation so the just-activated service worker controls
            // the reader page and intercepts its manifest/resource fetches.
            window.location.assign(result.readerUrl);
        } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
            setBusy(false);
        }
    }, []);

    const onFileChange = useCallback(
        (event: React.ChangeEvent<HTMLInputElement>) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void openBook(file);
        },
        [openBook]
    );

    return (
        <section id="local-epub" aria-busy={ busy }>
            <h2>Read a local EPUB</h2>
            <p>
                Pick a <code>.epub</code> file from this device. It is unpacked and
                converted entirely in your browser — nothing is uploaded.
            </p>

            <input
                ref={ inputRef }
                type="file"
                accept=".epub,application/epub+zip"
                onChange={ onFileChange }
                disabled={ busy }
                style={ { display: "none" } }
            />
            <button
                type="button"
                onClick={ () => inputRef.current?.click() }
                disabled={ busy }
            >
                { busy ? "Processing…" : "Choose an EPUB file" }
            </button>

            { busy && progress && (
                <p role="status">
                    { progress.stage === "unzip"
                        ? "Unzipping EPUB…"
                        : `Storing resources ${ progress.done } / ${ progress.total }…` }
                </p>
            ) }

            { error && (
                <p role="alert">
                    Could not open this EPUB: { error }
                </p>
            ) }

            { recent.length > 0 && (
                <>
                    <h3>Opened on this device</h3>
                    <ul>
                        { recent.map(book => (
                            <li key={ book.id }>
                                <a href={ `${ BASE_PATH }/read/?local=${ encodeURIComponent(book.id) }` }>
                                    { book.title }
                                </a>
                            </li>
                        )) }
                    </ul>
                    <p>(Files are re-picked if the browser evicted their cache.)</p>
                </>
            ) }
        </section>
    );
};
