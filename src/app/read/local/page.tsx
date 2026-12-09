// src/app/read/local/page.tsx
'use client';

import React, { Suspense, useEffect, useState, useRef } from 'react';
import { useSearchParams } from 'next/navigation';
import { usePublication } from '@/hooks/usePublication';
import { useAppSelector } from '@/lib/hooks';
import { StatefulReaderWrapper } from '@/components/Reader/StatefulReaderWrapper';
import { ErrorDisplay } from '@/components/Misc';
import { proxyCoverUrl } from '@/app/api/proxy/proxyCoverUrl';
import { loadLocalEpub } from '@/helpers/localPublication';
import { ErrorHandler, ProcessedError } from '@/helpers/errorHandler';

function LocalReaderContent() {
  const searchParams = useSearchParams();
  const queryUrl = searchParams.get('url') || '';

  const [manifestUrl, setManifestUrl] = useState<string>(queryUrl);
  const [parsing, setParsing] = useState<boolean>(false);
  const [parseError, setParseError] = useState<ProcessedError | null>(null);

  const isLoading = useAppSelector((state) => state.reader.isLoading);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (queryUrl) {
      setManifestUrl(queryUrl);
    }
  }, [queryUrl]);

  const handleFileProcess = async (file: File) => {
    if (!file.name.toLowerCase().endsWith('.epub')) {
      setParseError(ErrorHandler.process(new Error('请选择有效的 .epub 文件'), '文件类型校验'));
      return;
    }

    try {
      setParsing(true);
      setParseError(null);
      const generatedManifestUrl = await loadLocalEpub(file);
      setManifestUrl(generatedManifestUrl);
    } catch (err) {
      setParseError(ErrorHandler.process(err, 'EPUB 解析与虚拟化装载'));
    } finally {
      setParsing(false);
    }
  };

  const onFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      handleFileProcess(file);
    }
  };

  const onDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (file) {
      handleFileProcess(file);
    }
  };

  const {
    isLoading: publicationLoading,
    error,
    publication,
    profile,
    localDataKey,
  } = usePublication({
    url: manifestUrl,
    onError: (err) => {
      console.error('本地图书加载失败:', err);
    },
  });

  if (parseError) {
    return <ErrorDisplay error={parseError} />;
  }

  if (parsing) {
    return (
      <div style={{ display: 'flex', height: '100vh', justifyContent: 'center', alignItems: 'center' }}>
        <p>正在解压并解析本地 EPUB，请稍候...</p>
      </div>
    );
  }

  // 尚未选择文件时展示上传引导界面
  if (!manifestUrl) {
    return (
      <main
        onDragOver={onDragOver}
        onDrop={onDrop}
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          height: '100vh',
          padding: '2rem',
          boxSizing: 'border-box',
        }}
      >
        <div
          style={{
            border: '2px dashed var(--th-theme-subdue, #ccc)',
            borderRadius: '12px',
            padding: '3rem',
            textAlign: 'center',
            maxWidth: '500px',
            width: '100%',
          }}
        >
          <h2>打开本地 EPUB 图书</h2>
          <p style={{ margin: '1rem 0 2rem', color: '#666' }}>
            支持拖拽文件至此区域，或点击下方按钮从本地存储选择
          </p>
          <input
            type="file"
            ref={fileInputRef}
            onChange={onFileInputChange}
            accept=".epub,application/epub+zip"
            style={{ display: 'none' }}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            style={{
              padding: '0.75rem 1.5rem',
              backgroundColor: '#0067f4',
              color: '#ffffff',
              borderRadius: '6px',
              border: 'none',
              cursor: 'pointer',
              fontSize: '1rem',
            }}
          >
            选择本地 EPUB 文件
          </button>
        </div>
      </main>
    );
  }

  return (
    <>
      {error ? (
        <ErrorDisplay error={error} />
      ) : publication ? (
        <StatefulReaderWrapper
          profile={profile}
          publication={publication}
          localDataKey={localDataKey}
          isLoading={isLoading || publicationLoading}
          resolveCoverUrl={proxyCoverUrl}
        />
      ) : null}
    </>
  );
}

export default function LocalReaderPage() {
  return (
    <Suspense fallback={<div>加载中...</div>}>
      <LocalReaderContent />
    </Suspense>
  );
}
