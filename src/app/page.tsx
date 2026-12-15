"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import type { Route } from "next";
import { useI18n } from "@/i18n";
import { PublicationGrid } from "@/components/Misc/PublicationGrid";
import Image from "next/image";

import {
  openLocalEpub,
  listLocalBooks,
  removeLocalBook,
  registerEpubLocalSW,
  localReaderUrl,
  LocalBookMeta,
} from "@/lib/epubLocal";

import "./reset.css";
import "./home.css";

const isStaticExport = process.env.NEXT_PUBLIC_STATIC_EXPORT === "1";
const isManifestEnabled =
  process.env.NODE_ENV === "development" ||
  process.env.NEXT_PUBLIC_MANIFEST_ROUTE_FORCE_ENABLE === "true";

const books = [
  {
    title: "Moby Dick",
    author: "Herman Melville",
    cover: "/images/MobyDick.jpg",
    url: "/read/moby-dick",
    rendition: "Reflowable EPUB"
  },
  {
    title: "The House of the Seven Gables",
    author: "Nathaniel Hawthorne",
    cover: "/images/TheHouseOfTheSevenGables.jpg",
    url: "/read/the-house-of-seven-gables",
    rendition: "Reflowable EPUB"
  },
  {
    title: "Les Diaboliques",
    author: "Jules Barbey d'Aurevilly",
    cover: "/images/LesDiaboliques.png",
    url: "/read/les-diaboliques",
    rendition: "Reflowable EPUB"
  },
  {
    title: "Bella the Dragon",
    author: "Barbara Nick, Elaine Steckler",
    cover: "/images/Bella.jpg",
    url: "/read/bella-the-dragon",
    rendition: "Fixed-Layout EPUB"
  },
  {
    title: "Pepper & Carrot: Fresh Start",
    author: "David Revoy",
    cover: "/images/PepperCarrot.jpg",
    url: "/read/pepper-carrot-fresh-start",
    rendition: "Divina"
  }
];

const epub3samples = [
  {
    title: "ハルコさんの彼氏",
    author: "Riko Kratsuka",
    cover: "/images/Haruko.jpg",
    url: "/read/haruko",
    rendition: "Fixed-Layout EPUB"
  },
  {
    title: "מפליגים בישראל",
    author: "אורי עידן",
    cover: "/images/israelSailing.jpg",
    url: "/read/israel-sailing",
    rendition: "Reflowable EPUB"
  },
  {
    title: "日本語組版処理の要件(日本語版)",
    author: "W3C® (MIT, ERCIM, Keio)",
    cover: "/images/jlreq.png",
    url: "/read/jlreq",
    rendition: "Reflowable EPUB"
  },
  {
    title: "草枕",
    author: "夏目 漱石",
    cover: "/images/Kusamakura.png",
    url: "/read/kusamakura",
    rendition: "Reflowable EPUB"
  },
  {
    title: "السرطان من  للوقاية الصحيح الغذائي  النظام",
    author: "دافيد  خيّاط لبروفيسورا",
    cover: "/images/RegimeAnticancerArabic.jpg",
    url: "/read/regime-anticancer-arabic",
    rendition: "Reflowable EPUB"
  }
];

const onlineBooks = [
  {
    title: "Accessible EPUB3",
    author: "Matt Garrish",
    cover: "/images/accessibleEpub3.jpg",
    url: "/read/manifest/https%3A%2F%2Fpublication-server.readium.org%2Fwebpub%2FaHR0cHM6Ly9naXRodWIuY29tL0lEUEYvZXB1YjMtc2FtcGxlcy9yZWxlYXNlcy9kb3dubG9hZC8yMDIzMDcwNC9hY2Nlc3NpYmxlX2VwdWJfMy5lcHVi%2Fmanifest.json",
    rendition: "Reflowable EPUB"
  },
  {
    title: "Children Literature",
    author: "Charles Madison Curry, Erle Elsworth Clippinger",
    cover: "/images/ChildrensLiterature.png",
    url: "/read/manifest/https%3A%2F%2Fpublication-server.readium.org%2Fwebpub%2FaHR0cHM6Ly9naXRodWIuY29tL0lEUEYvZXB1YjMtc2FtcGxlcy9yZWxlYXNlcy9kb3dubG9hZC8yMDIzMDcwNC9jaGlsZHJlbnMtbGl0ZXJhdHVyZS5lcHVi%2Fmanifest.json",
    rendition: "Reflowable EPUB"
  }
];

const webPublications = [
  {
    title: "Readium CSS Implementers’ Documentation",
    author: "Jiminy Panoz",
    cover: "/images/readium-css.jpg",
    url: "/read/readium-css",
    rendition: "Web Publication"
  }
];

const audiobooks = [
  {
    title: "Flatland",
    author: "Edwin Abbott Abbott",
    cover: "https://www.archive.org/download/LibrivoxCdCoverArt12/Flatland_1109.jpg",
    url: "/read/flatland",
    rendition: "Audiobook"
  }
];

/* ─────────────── 本地 EPUB 书库(文件选择器 + IndexedDB)─────────────── */

function LocalEpubLibrary() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [localBooks, setLocalBooks] = useState<LocalBookMeta[]>([]);
  const [coverUrls, setCoverUrls] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const metas = await listLocalBooks();
      setLocalBooks(metas);
      const urls: Record<string, string> = {};
      for (const m of metas) {
        if (m.cover) urls[m.id] = URL.createObjectURL(m.cover);
      }
      setCoverUrls((prev) => {
        Object.values(prev).forEach((u) => URL.revokeObjectURL(u));
        return urls;
      });
    } catch (e) {
      console.error("Failed to list local books:", e);
    }
  }, []);

  useEffect(() => {
    registerEpubLocalSW();
    refresh();
  }, [refresh]);

  const onPick = async (file: File) => {
    setError(null);
    setBusy(`正在解压并生成 manifest:${file.name} …`);
    try {
      const { id } = await openLocalEpub(file);
      await refresh();
      router.push(`/read/local?book=${id}` as Route);
    } catch (e) {
      console.error(e);
      setError(`无法打开该 EPUB:${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(null);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const onRemove = async (id: string) => {
    await removeLocalBook(id);
    await refresh();
  };

  return (
    <section aria-label="本地 EPUB 书库">
      <h2>本地 EPUB / Local EPUB</h2>
      <p className="description" style={ { textAlign: "start" } }>
        选择电脑上的 .epub3 文件,将在浏览器内解压并生成阅读清单(manifest),无需任何服务器。
      </p>

      <input
        ref={ inputRef }
        type="file"
        accept=".epub,application/epub+zip"
        style={ { display: "none" } }
        onChange={ (e) => {
          const f = e.target.files?.[0];
          if (f) onPick(f);
        } }
      />
      <button
        type="button"
        className="local-open-button"
        disabled={ !!busy }
        onClick={ () => inputRef.current?.click() }
      >
        { busy || "＋ 打开本地 EPUB 文件" }
      </button>
      { error && <p style={ { color: "#c0392b" } }>{ error }</p> }

      { localBooks.length > 0 && (
        <div className="local-book-list">
          { localBooks.map((b) => (
            <div key={ b.id } className="local-book-card">
              <Link href={ localReaderUrl(b.id) as Route } title={ b.title } className="local-book-link">
                { coverUrls[b.id] ? (
                  <img src={ coverUrls[b.id] } alt="" width={ 96 } height={ 144 } />
                ) : (
                  <span className="local-book-placeholder">EPUB</span>
                ) }
                <span className="local-book-title">{ b.title }</span>
                <span className="local-book-author">{ b.author }</span>
              </Link>
              <button
                type="button"
                aria-label={ `删除 ${ b.title }` }
                className="local-book-delete"
                onClick={ () => onRemove(b.id) }
              >
                ×
              </button>
            </div>
          )) }
        </div>
      ) }
    </section>
  );
}

export default function Home() {
  const { t } = useI18n();

  return (
    <main id="home">
      <header className="header">
        <h1>{ t("home.title") }</h1>

        { (t("home.description", { returnObjects: true }) as unknown as string[]).map((paragraph, index) => (
          <p key={ index } className="description">{ paragraph }</p>
        )) }
      </header>

      <LocalEpubLibrary />

      { !isStaticExport && (
        <>
          <h2>Our selection</h2>

          <PublicationGrid
            publications={ [...books, ...webPublications, ...audiobooks] }
            renderCover={ (publication) => (
              <Image
                src={ publication.cover }
                alt=""
                loading="lazy"
                width={ 120 }
                height={ 180 }
              />
            ) }
          />

          <h2>EPUB3 Samples</h2>

          <PublicationGrid
            publications={ epub3samples }
            renderCover={ (publication) => (
              <Image
                src={ publication.cover }
                alt=""
                loading="lazy"
                width={ 120 }
                height={ 180 }
              />
            ) }
          />

          { isManifestEnabled && (
            <div className="dev-books">
              <p>In dev you can also use the <code>/manifest/</code> route to load any publication. For instance:</p>

              <PublicationGrid
                publications={ onlineBooks }
                renderCover={ (publication) => (
                  <Image
                    src={ publication.cover }
                    alt=""
                    loading="lazy"
                    width={ 120 }
                    height={ 180 }
                  />
                ) }
              />
            </div>
          ) }
        </>
      ) }
    </main>
  );
}
