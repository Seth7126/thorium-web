"use client";

import { useEffect, useState } from "react";
import { useI18n } from "@/i18n";
import { PublicationGrid } from "@/components/Misc/PublicationGrid";
import Image from "next/image";

import { isManifestRouteEnabled } from "./ManifestRouteEnabled";

import "./reset.css";
import "./home.css";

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
    title: "日本語組版処理の要件（日本語版）",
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
]
// 在 src/app/page.tsx 适当位置（如 <h2>Our selection</h2> 之前）加入以下模块：
import { useRouter } from "next/navigation";
import { loadLocalEpub } from "@/helpers/localPublication";

// 在 Home 组件内部声明：
const router = useRouter();
const [isLocalProcessing, setIsLocalProcessing] = useState(false);

const handleLocalFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
  const file = e.target.files?.[0];
  if (!file) return;

  try {
    setIsLocalProcessing(true);
    const manifestUrl = await loadLocalEpub(file);
    router.push(`/read/local?url=${encodeURIComponent(manifestUrl)}`);
  } catch (error) {
    console.error("加载本地 EPUB 失败:", error);
    alert("EPUB 文件解析失败，请确保格式正确。");
  } finally {
    setIsLocalProcessing(false);
  }
};

export default function Home() {
  const { t } = useI18n();
  const [isManifestEnabled, setIsManifestEnabled] = useState<boolean>(true);

  useEffect(() => {
    const checkManifestRoute = async () => {
      try {
        const enabled = await isManifestRouteEnabled();
        setIsManifestEnabled(enabled);
      } catch (error) {
        console.error("Error checking manifest route:", error);
        setIsManifestEnabled(false);
      }
    };

    checkManifestRoute();
  }, []);

  return (
    <main id="home">
      <header className="header">
        <h1>{ t("home.title") }</h1>

        { (t("home.description", { returnObjects: true }) as unknown as string[]).map((paragraph, index) => (
          <p key={ index } className="description">{ paragraph }</p>
        )) }
      </header>
      <section style={{ margin: "2rem auto", textAlign: "center", maxWidth: "600px" }}>
        <div style={{
          border: "2px dashed #bbb",
          padding: "1.5rem",
          borderRadius: "8px",
          backgroundColor: "var(--th-color-secondary, #fafafa)"
        }}>
          <h3>本地 EPUB 阅读</h3>
          <p style={{ fontSize: "0.9rem", color: "#666", marginBottom: "1rem" }}>
            直接在当前浏览器解压阅读本地书籍，无需联网上传至任何服务器
          </p>
          <label style={{
            display: "inline-block",
            backgroundColor: "#0067f4",
            color: "#fff",
            padding: "0.6rem 1.2rem",
            borderRadius: "4px",
            cursor: isLocalProcessing ? "not-allowed" : "pointer"
          }}>
            { isLocalProcessing ? "正在解析文件..." : "打开本地 EPUB 文件" }
            <input
              type="file"
              accept=".epub,application/epub+zip"
              onChange={ handleLocalFile }
              disabled={ isLocalProcessing }
              style={{ display: "none" }}
            />
          </label>
        </div>
      </section>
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
        <>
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
        </>
      ) }
    </main>
  );
}
