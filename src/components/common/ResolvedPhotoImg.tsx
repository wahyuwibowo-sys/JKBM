import React, { useState, useEffect, useRef } from 'react';
import { Image as ImageIcon } from 'lucide-react';
import {
  getPhotoFromIndexedDB,
  findPhotoForJurnalInIndexedDB,
  cacheDataUrlToIndexedDB,
  backfillIdbPhotoToCloud,
} from '../../services/photoStorageService';
import {
  getJurnalPhotoFromFirebase,
  findJurnalPhotoByJurnalIdInFirebase,
} from '../../services/firebaseService';

interface ResolvedPhotoImgProps extends Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'src'> {
  src: string;
  jurnalId?: string;
}

function extractGoogleDriveFileId(url: string): string | null {
  if (!url) return null;
  const lh3Match = url.match(/lh3\.googleusercontent\.com\/d\/([a-zA-Z0-9_-]+)/);
  if (lh3Match) return lh3Match[1];
  const fileMatch = url.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (fileMatch) return fileMatch[1];
  const idParamMatch = url.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (url.includes('drive.google.com') && idParamMatch) return idParamMatch[1];
  return null;
}

export const ResolvedPhotoImg: React.FC<ResolvedPhotoImgProps> = ({
  src,
  jurnalId,
  alt,
  className,
  style,
  onError,
  ...rest
}) => {
  const isCustomRef = Boolean(src && (src.startsWith('idb://') || src.startsWith('fs://')));
  const [resolvedSrc, setResolvedSrc] = useState<string>(isCustomRef ? '' : src);
  const [isLoading, setIsLoading] = useState<boolean>(isCustomRef);
  const [hasFailed, setHasFailed] = useState<boolean>(false);
  const fallbackAttemptRef = useRef<number>(0);
  const createdObjectUrlRef = useRef<string | null>(null);

  useEffect(() => {
    let active = true;
    fallbackAttemptRef.current = 0;
    setHasFailed(false);

    if (createdObjectUrlRef.current) {
      URL.revokeObjectURL(createdObjectUrlRef.current);
      createdObjectUrlRef.current = null;
    }

    if (!src) {
      setResolvedSrc('');
      setIsLoading(false);
      return;
    }

    const setResolvedSafe = (url: string) => {
      if (!active) {
        if (url.startsWith('blob:')) URL.revokeObjectURL(url);
        return;
      }
      if (url.startsWith('blob:')) {
        createdObjectUrlRef.current = url;
      }
      setResolvedSrc(url);
      setIsLoading(false);
      setHasFailed(false);
    };

    const tryCacheAndResolveDataUrl = async (photoKey: string, dataUrl: string) => {
      const blobUrl = await cacheDataUrlToIndexedDB(photoKey, dataUrl);
      if (blobUrl) {
        setResolvedSafe(blobUrl);
      } else {
        setResolvedSafe(dataUrl);
      }
    };

    if (src.startsWith('idb://') || src.startsWith('fs://')) {
      setResolvedSrc('');
      setIsLoading(true);

      (async () => {
        // 1. Cek cache lokal IndexedDB (instan 0ms, berfungsi offline & setelah cetak)
        const localUrl = await getPhotoFromIndexedDB(src);
        if (localUrl) {
          setResolvedSafe(localUrl);
          if (src.startsWith('idb://') && jurnalId) {
            backfillIdbPhotoToCloud(src, jurnalId).catch(() => {});
          }
          return;
        }

        // 2. Ambil dari Firestore /jurnal_photos/{photoId} (lintas perangkat Guru -> Kepsek)
        const cloudByPhotoId = await getJurnalPhotoFromFirebase(src);
        if (cloudByPhotoId) {
          await tryCacheAndResolveDataUrl(src, cloudByPhotoId);
          return;
        }

        // 3. Fallback cari berdasarkan jurnalId di IndexedDB lokal lalu Firestore
        if (jurnalId) {
          const idbRecovered = await findPhotoForJurnalInIndexedDB(jurnalId);
          if (idbRecovered) {
            setResolvedSafe(idbRecovered);
            return;
          }

          const cloudByJurnalId = await findJurnalPhotoByJurnalIdInFirebase(jurnalId);
          if (cloudByJurnalId) {
            await tryCacheAndResolveDataUrl(src, cloudByJurnalId);
            return;
          }
        }

        if (active) {
          setIsLoading(false);
          setHasFailed(true);
        }
      })();
    } else {
      setIsLoading(false);
      setResolvedSrc(src);
    }

    return () => {
      active = false;
      if (createdObjectUrlRef.current) {
        URL.revokeObjectURL(createdObjectUrlRef.current);
        createdObjectUrlRef.current = null;
      }
    };
  }, [src, jurnalId]);

  const handleImgError = async (e: React.SyntheticEvent<HTMLImageElement, Event>) => {
    // 1. Jika URL Google Drive gagal dimuat, coba endpoint alternatif Drive secara berurutan
    const driveId = extractGoogleDriveFileId(src);
    if (driveId) {
      const candidates = [
        `https://drive.google.com/thumbnail?id=${driveId}&sz=w1200`,
        `https://lh3.googleusercontent.com/d/${driveId}`,
        `https://drive.google.com/uc?export=view&id=${driveId}`,
      ];

      while (fallbackAttemptRef.current < candidates.length) {
        const nextUrl = candidates[fallbackAttemptRef.current];
        fallbackAttemptRef.current += 1;
        if (nextUrl !== resolvedSrc) {
          setResolvedSrc(nextUrl);
          return;
        }
      }
    }

    // 2. Pulihkan dari IndexedDB atau Firestore /jurnal_photos berdasarkan jurnalId
    if (jurnalId && fallbackAttemptRef.current < 99) {
      fallbackAttemptRef.current = 99;
      const recoveredIdb = await findPhotoForJurnalInIndexedDB(jurnalId);
      if (recoveredIdb) {
        if (recoveredIdb.startsWith('blob:')) createdObjectUrlRef.current = recoveredIdb;
        setResolvedSrc(recoveredIdb);
        return;
      }

      const recoveredCloud = await findJurnalPhotoByJurnalIdInFirebase(jurnalId);
      if (recoveredCloud) {
        const photoKey = src.startsWith('fs://') || src.startsWith('idb://') ? src : `foto_${jurnalId}_cloud`;
        const cachedBlobUrl = await cacheDataUrlToIndexedDB(photoKey, recoveredCloud);
        if (cachedBlobUrl) {
          createdObjectUrlRef.current = cachedBlobUrl;
          setResolvedSrc(cachedBlobUrl);
        } else {
          setResolvedSrc(recoveredCloud);
        }
        return;
      }
    }

    setResolvedSrc('');
    setIsLoading(false);
    setHasFailed(true);
    if (onError) onError(e);
  };

  if (!resolvedSrc) {
    if (isLoading) {
      return (
        <div
          className={`flex flex-col items-center justify-center bg-slate-50 text-slate-400 text-[10px] font-medium p-2 ${className || ''}`}
          style={style}
        >
          <ImageIcon className="w-4 h-4 mb-1 opacity-60 animate-pulse" />
          <span>Memuat foto...</span>
        </div>
      );
    }
    if (hasFailed) {
      const isLegacyLocalOnly = Boolean(src && src.startsWith('idb://'));
      return (
        <div
          className={`flex flex-col items-center justify-center bg-slate-50 text-slate-400 text-[10px] font-medium p-2 border border-dashed border-slate-200 rounded text-center ${className || ''}`}
          style={style}
          title={
            isLegacyLocalOnly
              ? 'Foto lama tersimpan lokal di browser pengunggah. Buka aplikasi dari browser asal atau edit jurnal untuk unggah ulang ke cloud.'
              : 'Foto dokumentasi tidak tersedia'
          }
        >
          <ImageIcon className="w-4 h-4 mb-1 opacity-60 shrink-0" />
          <span>
            {isLegacyLocalOnly
              ? 'Foto lokal perangkat pengunggah'
              : 'Foto dokumentasi tidak tersedia'}
          </span>
        </div>
      );
    }
    return null;
  }

  return (
    <img
      src={resolvedSrc}
      alt={alt || 'Foto Dokumentasi'}
      className={className}
      style={style}
      loading="eager"
      decoding="sync"
      referrerPolicy="no-referrer"
      onError={handleImgError}
      {...rest}
    />
  );
};
