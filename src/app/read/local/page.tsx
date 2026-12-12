"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";

import { ErrorDisplay } from "@/components/Misc";
import { usePublication } from "@/hooks/usePublication";
import { useAppSelector } from "@/lib/hooks";
import { StatefulReaderWrapper } from "@/components/Reader/StatefulReaderWrapper";
import { ensureBookMounted, bookManifestUrl } from "@/lib/epubLocal";

function ReaderForBook({ manifestUrl }: { manifestUrl: string }) {
  const isLoading = useAppSelector((state) => state.reader.isLoading);

  const {
    isLoading: publicationLoading,
    error,
    publication,
    profile,
    localDataKey,
  } = usePublication({
    url: manifestUrl,
    onError: (error) => {
      console.error("Local EPUB loading error:", error);
    },
  });

  return (
    <>
      {error ? (
        <ErrorDisplay error={ error } />
      ) : publication ? (
        <StatefulReaderWrapper
          profile={ profile }
          publication={ publication }
          localDataKey={ localDataKey }
          isLoading={ isLoading || publicationLoading }
        />
      ) : null}
    </>
  );
}

function LocalReaderContent() {
  const params = useSearchParams();
  const bookId = params.get("book");
  const [mountState, setMountState] = useState<"mounting" | "ready" | "failed">("mounting");

  useEffect(() => {
    let cancelled = false;
    setMountState("mounting");
    if (!bookId) {
      setMountState("failed");
      return;
    }
    ensureBookMounted(bookId)
      .then((ok) => {
        if (!cancelled) setMountState(ok ? "ready" : "failed");
      })
      .catch((e) => {
        console.error("Failed to mount local EPUB:", e);
        if (!cancelled) setMountState("failed");
      });
    return () => {
      cancelled = true;
    };
  }, [bookId]);

  const manifestUrl = useMemo(
    () => (bookId ? bookManifestUrl(bookId) : ""),
    [bookId]
  );

  if (!bookId) {
    return (
      <p style={ { padding: "2rem" } }>
        Missing <code>?book=</code> parameter. / 缺少书籍参数。
      </p>
    );
  }

  if (mountState === "mounting") {
    return <p style={ { padding: "2rem" } }>Loading local EPUB… / 正在加载本地 EPUB…</p>;
  }

  if (mountState === "failed") {
    return (
      <p style={ { padding: "2rem" } }>
        Could not mount this book. Please reopen it from the home page.
        <br />
        无法挂载该书,请回到首页重新打开。
      </p>
    );
  }

  return <ReaderForBook manifestUrl={ manifestUrl } />;
}

export default function LocalReaderPage() {
  return (
    <Suspense fallback={ null }>
      <LocalReaderContent />
    </Suspense>
  );
}
