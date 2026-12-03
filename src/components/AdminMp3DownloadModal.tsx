import React, { useEffect, useMemo, useRef, useState } from 'react';
import JSZip from 'jszip';
import { Chapter, Novel } from '../types';
import { fetchChaptersForNovel } from '../firebase/services';
import { getChapterAudioUrl } from '../utils/rulesAndVoices';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileAudio,
  Loader2,
  UserRound,
  X,
  XCircle,
} from 'lucide-react';

type VoiceKey = 'male' | 'female';

interface DownloadChapterEntry {
  key: string;
  chapter: Chapter;
  number: number;
  title: string;
  url: string;
}

interface FailedChapterEntry {
  number: number;
  title: string;
  reason: string;
}

interface AdminMp3DownloadModalProps {
  novel: Novel;
  onClose: () => void;
}

// Cache danh sách chương trong phiên để mở lại hộp thoại tốn 0 lượt đọc Firestore
const mp3DownloadChaptersSessionCache = new Map<string, Chapter[]>();

export function invalidateMp3DownloadChaptersCache(novelId: string): void {
  if (!novelId) return;
  mp3DownloadChaptersSessionCache.delete(novelId);
}

function resolveChapterNumber(chapter?: Partial<Chapter> | null): number {
  if (!chapter) return 0;
  const rawNum = Number(chapter.number);
  if (Number.isFinite(rawNum) && rawNum > 0) {
    return Math.floor(rawNum);
  }
  const normalizedTitle = String(chapter.title || '').normalize('NFC').trim();
  const titleMatch = normalizedTitle.match(/(?:chương|chuong|hồi|hoi|chapter)\s*0*(\d+)/i);
  if (titleMatch) {
    const parsed = parseInt(titleMatch[1], 10);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  const idMatch = String(chapter.id || '').match(/(?:^|[-_])(?:c|chuong|ch)?0*(\d+)$/i);
  if (idMatch) {
    const parsed = parseInt(idMatch[1], 10);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return 0;
}

function sortChaptersAsc(list: Chapter[]): Chapter[] {
  return [...(list || [])].sort((a, b) => {
    const numA = resolveChapterNumber(a);
    const numB = resolveChapterNumber(b);
    if (numA !== numB) return numA - numB;
    return String(a.title || a.id || '').localeCompare(String(b.title || b.id || ''), 'vi', {
      numeric: true,
    });
  });
}

function sanitizeZipBaseName(title?: string): string {
  const cleaned = String(title || 'Truyen_Audio')
    .normalize('NFC')
    .replace(/[\\/:*?"<>|]+/g, '')
    .trim()
    .replace(/\s+/g, '_');
  return cleaned || 'Truyen_Audio';
}

function shouldUseMp3CorsProxy(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.trim().toLowerCase().replace(/\.$/, '');
    return (
      host === 'github.com' ||
      host === 'www.github.com' ||
      host === 'githubusercontent.com' ||
      host.endsWith('.githubusercontent.com') ||
      host === 'files.catbox.moe'
    );
  } catch {
    return false;
  }
}

function buildDownloadFetchUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (shouldUseMp3CorsProxy(trimmed)) {
    return `/api/mp3-proxy?url=${encodeURIComponent(trimmed)}`;
  }
  return trimmed;
}

function sleepAbortable(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException('Đã hủy tải', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Đã hủy tải', 'AbortError'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

async function fetchMp3BufferWithSingleRetry(
  rawUrl: string,
  signal: AbortSignal
): Promise<ArrayBuffer> {
  const targetUrl = buildDownloadFetchUrl(rawUrl);
  let lastError: Error = new Error('Không thể tải file MP3');

  // Tối đa 2 lượt thử (1 lượt chính + tối đa 1 lần thử lại), tuyệt đối không lặp vô hạn
  for (let attempt = 0; attempt < 2; attempt++) {
    if (signal.aborted) {
      throw new DOMException('Đã hủy tải', 'AbortError');
    }

    try {
      const response = await fetch(targetUrl, {
        method: 'GET',
        signal,
      });

      if (!response.ok) {
        let serverReason = `HTTP ${response.status}`;
        const ct = (response.headers.get('content-type') || '').toLowerCase();
        if (ct.includes('application/json')) {
          try {
            const json = await response.json();
            if (json?.error) serverReason = String(json.error);
          } catch {}
        }
        throw new Error(serverReason);
      }

      const contentType = (response.headers.get('content-type') || '').toLowerCase();
      if (contentType.includes('text/html') || contentType.includes('application/json')) {
        throw new Error('Link không trả về file âm thanh hợp lệ');
      }

      const buffer = await response.arrayBuffer();
      if (!buffer || buffer.byteLength < 128) {
        throw new Error('File MP3 rỗng hoặc bị hỏng');
      }

      return buffer;
    } catch (err: any) {
      if (signal.aborted || err?.name === 'AbortError') {
        throw new DOMException('Đã hủy tải', 'AbortError');
      }
      lastError = err instanceof Error ? err : new Error(String(err || 'Lỗi mạng'));
      if (attempt === 0) {
        await sleepAbortable(350, signal);
      }
    }
  }

  throw lastError;
}

export const AdminMp3DownloadModal: React.FC<AdminMp3DownloadModalProps> = ({
  novel,
  onClose,
}) => {
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [isLoadingChapters, setIsLoadingChapters] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selectedVoice, setSelectedVoice] = useState<VoiceKey>('male');
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [fromChapterInput, setFromChapterInput] = useState<string>('');
  const [toChapterInput, setToChapterInput] = useState<string>('');

  const [isMobileDevice, setIsMobileDevice] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const narrow = window.innerWidth < 768;
    const uaMobile =
      typeof navigator !== 'undefined' &&
      /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
    return narrow || uaMobile;
  });

  const [downloadProgress, setDownloadProgress] = useState<{
    active: boolean;
    completed: number;
    total: number;
    phase: 'downloading' | 'zipping';
  } | null>(null);
  const [downloadResult, setDownloadResult] = useState<{
    type: 'success' | 'warning' | 'error' | 'cancelled';
    message: string;
    failedList?: FailedChapterEntry[];
  } | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const isUnmountedRef = useRef<boolean>(false);

  useEffect(() => {
    isUnmountedRef.current = false;
    const handleResize = () => {
      const narrow = window.innerWidth < 768;
      const uaMobile =
        typeof navigator !== 'undefined' &&
        /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
      setIsMobileDevice(narrow || uaMobile);
    };
    window.addEventListener('resize', handleResize);
    return () => {
      isUnmountedRef.current = true;
      window.removeEventListener('resize', handleResize);
      abortControllerRef.current?.abort();
    };
  }, []);

  // Tải danh sách chương đúng 1 lần và cache trong phiên (0 lượt ghi Firestore)
  useEffect(() => {
    let cancelled = false;
    setLoadError(null);

    const cached = mp3DownloadChaptersSessionCache.get(novel.id);
    if (cached && cached.length > 0) {
      setChapters(cached);
      setIsLoadingChapters(false);
      return;
    }

    const preloaded = Array.isArray(novel.chapters) ? novel.chapters : [];
    const expectedTotal = Number(novel.totalChapters || 0);
    const hasPreloadedMp3Links = preloaded.some(
      (c) => Boolean(getChapterAudioUrl(c, 'male')) || Boolean(getChapterAudioUrl(c, 'female'))
    );
    const novelSignalsMp3 =
      Number(novel.mp3NamMinhCount || 0) > 0 ||
      Number(novel.mp3HangNgaCount || 0) > 0 ||
      Boolean(novel.hasAudio) ||
      Boolean(novel.hasMaleAudio) ||
      Boolean(novel.hasFemaleAudio);

    if (
      preloaded.length > 0 &&
      (expectedTotal === 0 || preloaded.length >= expectedTotal) &&
      (hasPreloadedMp3Links || !novelSignalsMp3)
    ) {
      const sorted = sortChaptersAsc(preloaded);
      mp3DownloadChaptersSessionCache.set(novel.id, sorted);
      setChapters(sorted);
      setIsLoadingChapters(false);
      return;
    }

    setIsLoadingChapters(true);
    fetchChaptersForNovel(novel.id)
      .then((list) => {
        if (cancelled) return;
        const sorted = sortChaptersAsc(Array.isArray(list) ? list : []);
        mp3DownloadChaptersSessionCache.set(novel.id, sorted);
        setChapters(sorted);
      })
      .catch((err: any) => {
        if (cancelled) return;
        setLoadError(err?.message || 'Không thể tải danh sách chương MP3.');
      })
      .finally(() => {
        if (!cancelled) setIsLoadingChapters(false);
      });

    return () => {
      cancelled = true;
    };
  }, [novel]);

  const { maleEntries, femaleEntries } = useMemo(() => {
    const maleList: DownloadChapterEntry[] = [];
    const femaleList: DownloadChapterEntry[] = [];

    for (const ch of chapters) {
      const chNum = resolveChapterNumber(ch);
      if (chNum <= 0) continue;
      const baseTitle = (ch.title || `Chương ${chNum}`).trim();

      const maleUrl = getChapterAudioUrl(ch, 'male');
      if (maleUrl) {
        maleList.push({
          key: `male::${chNum}::${ch.id || chNum}`,
          chapter: ch,
          number: chNum,
          title: baseTitle,
          url: maleUrl,
        });
      }

      const femaleUrl = getChapterAudioUrl(ch, 'female');
      if (femaleUrl) {
        femaleList.push({
          key: `female::${chNum}::${ch.id || chNum}`,
          chapter: ch,
          number: chNum,
          title: baseTitle,
          url: femaleUrl,
        });
      }
    }

    return { maleEntries: maleList, femaleEntries: femaleList };
  }, [chapters]);

  // Mặc định chọn giọng đang có MP3 sau khi nạp xong danh sách chương
  useEffect(() => {
    if (isLoadingChapters) return;
    if (maleEntries.length === 0 && femaleEntries.length > 0) {
      setSelectedVoice('female');
    } else if (maleEntries.length > 0 && femaleEntries.length === 0) {
      setSelectedVoice('male');
    } else if (maleEntries.length > 0 && femaleEntries.length > 0) {
      setSelectedVoice((cur) => cur || 'male');
    }
  }, [isLoadingChapters, maleEntries.length, femaleEntries.length]);

  const availableEntries = selectedVoice === 'female' ? femaleEntries : maleEntries;

  // Đồng bộ gợi ý Từ chương - Đến chương khi đổi giọng hoặc nạp danh sách
  useEffect(() => {
    setSelectedKeys(new Set());
    setDownloadResult(null);
    if (availableEntries.length > 0) {
      setFromChapterInput(String(availableEntries[0].number));
      setToChapterInput(String(availableEntries[availableEntries.length - 1].number));
    } else {
      setFromChapterInput('');
      setToChapterInput('');
    }
  }, [selectedVoice, availableEntries]);

  const selectedEntries = useMemo(() => {
    return availableEntries.filter((item) => selectedKeys.has(item.key));
  }, [availableEntries, selectedKeys]);

  const isDownloading = Boolean(downloadProgress?.active);
  const allSelected =
    availableEntries.length > 0 && selectedEntries.length === availableEntries.length;

  const handleToggleChapter = (key: string) => {
    if (isDownloading) return;
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleSelectRange = () => {
    if (isDownloading || availableEntries.length === 0) return;
    const rawFrom = parseInt(fromChapterInput.trim(), 10);
    const rawTo = parseInt(toChapterInput.trim(), 10);
    const minDefault = availableEntries[0].number;
    const maxDefault = availableEntries[availableEntries.length - 1].number;

    const a = Number.isFinite(rawFrom) ? rawFrom : minDefault;
    const b = Number.isFinite(rawTo) ? rawTo : maxDefault;
    const startNum = Math.min(a, b);
    const endNum = Math.max(a, b);

    const next = new Set<string>();
    for (const item of availableEntries) {
      if (item.number >= startNum && item.number <= endNum) {
        next.add(item.key);
      }
    }
    setSelectedKeys(next);
    setDownloadResult(null);
  };

  const handleToggleSelectAll = () => {
    if (isDownloading || availableEntries.length === 0) return;
    if (allSelected) {
      setSelectedKeys(new Set());
    } else {
      setSelectedKeys(new Set(availableEntries.map((item) => item.key)));
    }
    setDownloadResult(null);
  };

  const handleAbortDownload = () => {
    abortControllerRef.current?.abort();
  };

  const handleStartDownloadZip = async () => {
    if (isDownloading || selectedEntries.length === 0) return;

    const controller = new AbortController();
    abortControllerRef.current = controller;
    const { signal } = controller;

    const queue = [...selectedEntries].sort((a, b) => a.number - b.number);
    const total = queue.length;
    const minNum = queue[0].number;
    const maxNum = queue[queue.length - 1].number;
    const zipFileName = `${sanitizeZipBaseName(novel.title)}_C${minNum}-${maxNum}.zip`;

    setDownloadResult(null);
    setDownloadProgress({
      active: true,
      completed: 0,
      total,
      phase: 'downloading',
    });

    const zip = new JSZip();
    const usedZipNames = new Set<string>();
    const failedList: FailedChapterEntry[] = [];
    let completedCount = 0;
    let successCount = 0;
    let nextIndex = 0;

    const MAX_CONCURRENT = 2;

    const runWorker = async () => {
      while (!signal.aborted) {
        const currentIdx = nextIndex;
        if (currentIdx >= queue.length) return;
        nextIndex += 1;

        const entry = queue[currentIdx];
        try {
          const buffer = await fetchMp3BufferWithSingleRetry(entry.url, signal);
          if (signal.aborted) return;

          let fileName = `Chuong_${entry.number}.mp3`;
          if (usedZipNames.has(fileName)) {
            let suffix = 2;
            while (usedZipNames.has(`Chuong_${entry.number}_${suffix}.mp3`)) {
              suffix += 1;
            }
            fileName = `Chuong_${entry.number}_${suffix}.mp3`;
          }
          usedZipNames.add(fileName);
          zip.file(fileName, buffer);
          successCount += 1;
        } catch (err: any) {
          if (signal.aborted || err?.name === 'AbortError') {
            return;
          }
          failedList.push({
            number: entry.number,
            title: entry.title,
            reason: err?.message || 'Lỗi tải file',
          });
        } finally {
          if (!signal.aborted && !isUnmountedRef.current) {
            completedCount += 1;
            setDownloadProgress({
              active: true,
              completed: Math.min(completedCount, total),
              total,
              phase: 'downloading',
            });
          }
        }
      }
    };

    try {
      const workerCount = Math.min(MAX_CONCURRENT, queue.length);
      await Promise.all(Array.from({ length: workerCount }, () => runWorker()));

      if (signal.aborted || isUnmountedRef.current) {
        setDownloadProgress(null);
        setDownloadResult({
          type: 'cancelled',
          message: 'Đã dừng quá trình tải MP3 theo yêu cầu.',
        });
        return;
      }

      if (successCount === 0) {
        setDownloadProgress(null);
        setDownloadResult({
          type: 'error',
          message: `Không tải được chương MP3 nào (${failedList.length}/${total} chương lỗi).`,
          failedList: failedList.sort((a, b) => a.number - b.number),
        });
        return;
      }

      setDownloadProgress({
        active: true,
        completed: total,
        total,
        phase: 'zipping',
      });

      const zipBlob = await zip.generateAsync({
        type: 'blob',
        compression: 'STORE',
      });

      if (signal.aborted || isUnmountedRef.current) {
        setDownloadProgress(null);
        setDownloadResult({
          type: 'cancelled',
          message: 'Đã hủy trước khi xuất file .zip.',
        });
        return;
      }

      const blobUrl = URL.createObjectURL(zipBlob);
      const anchor = document.createElement('a');
      anchor.href = blobUrl;
      anchor.download = zipFileName;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 2500);

      setDownloadProgress(null);
      if (failedList.length > 0) {
        setDownloadResult({
          type: 'warning',
          message: `Đã nén ${successCount}/${total} chương vào "${zipFileName}". Có ${failedList.length} chương tải lỗi bị bỏ qua:`,
          failedList: failedList.sort((a, b) => a.number - b.number),
        });
      } else {
        setDownloadResult({
          type: 'success',
          message: `Đã tải và nén thành công ${successCount}/${total} chương vào "${zipFileName}".`,
        });
      }
    } catch (err: any) {
      if (signal.aborted || err?.name === 'AbortError') {
        if (!isUnmountedRef.current) {
          setDownloadProgress(null);
          setDownloadResult({
            type: 'cancelled',
            message: 'Đã dừng quá trình tải MP3 theo yêu cầu.',
          });
        }
        return;
      }
      if (!isUnmountedRef.current) {
        setDownloadProgress(null);
        setDownloadResult({
          type: 'error',
          message: err?.message || 'Có lỗi khi nén file .zip.',
          failedList,
        });
      }
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
    }
  };

  const handleCloseModal = () => {
    if (isDownloading) {
      abortControllerRef.current?.abort();
    }
    onClose();
  };

  const showMobileLargeBatchWarning = isMobileDevice && selectedEntries.length > 50;
  const hasBothVoices = maleEntries.length > 0 && femaleEntries.length > 0;
  const progressPct =
    downloadProgress && downloadProgress.total > 0
      ? Math.round((downloadProgress.completed / downloadProgress.total) * 100)
      : 0;

  return (
    <div className="fixed inset-0 z-[140] flex items-end sm:items-center justify-center sm:p-4 bg-slate-950/65 backdrop-blur-xs">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="mp3-download-modal-title"
        className="w-full h-full sm:h-auto sm:max-h-[90vh] sm:max-w-2xl bg-white text-slate-900 rounded-none sm:rounded-2xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header cố định phía trên */}
        <div className="px-4 py-3 sm:px-5 sm:py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-violet-600 text-white flex items-center justify-center shrink-0">
              <FileAudio className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3
                id="mp3-download-modal-title"
                className="text-sm sm:text-base font-bold text-slate-900 truncate"
              >
                Tải MP3 về máy (.zip)
              </h3>
              <p className="text-xs text-slate-500 truncate">{novel.title}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleCloseModal}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 transition cursor-pointer shrink-0"
            aria-label="Đóng hộp thoại tải MP3"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Bộ chọn giọng + Bộ công cụ chọn chương */}
        {!isLoadingChapters && !loadError && (maleEntries.length > 0 || femaleEntries.length > 0) && (
          <div className="px-4 py-3 sm:px-5 border-b border-slate-200 bg-white space-y-3 shrink-0">
            {/* Chọn giọng MP3 */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                <UserRound className="w-4 h-4 text-slate-500 shrink-0" />
                <span>{hasBothVoices ? 'Chọn giọng MP3 cần tải:' : 'Giọng MP3 khả dụng:'}</span>
              </div>
              <div className="grid grid-cols-2 sm:inline-flex gap-1.5 p-1 rounded-xl bg-slate-100 border border-slate-200">
                <button
                  type="button"
                  disabled={isDownloading || maleEntries.length === 0}
                  onClick={() => setSelectedVoice('male')}
                  className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                    selectedVoice === 'male'
                      ? 'bg-white text-sky-700 shadow-xs border border-sky-200'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Nam Minh ({maleEntries.length})
                </button>
                <button
                  type="button"
                  disabled={isDownloading || femaleEntries.length === 0}
                  onClick={() => setSelectedVoice('female')}
                  className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                    selectedVoice === 'female'
                      ? 'bg-white text-pink-700 shadow-xs border border-pink-200'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Hằng Nga ({femaleEntries.length})
                </button>
              </div>
            </div>

            {/* Chọn khoảng Từ chương -> Đến chương + Chọn tất cả */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 flex-1">
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  disabled={isDownloading || availableEntries.length === 0}
                  value={fromChapterInput}
                  onChange={(e) => setFromChapterInput(e.target.value)}
                  placeholder="Từ chương"
                  aria-label="Từ chương"
                  className="min-h-[44px] w-full px-3 py-2 rounded-xl border border-slate-300 bg-slate-50 focus:bg-white focus:border-violet-500 focus:outline-none text-sm font-semibold tabular-nums text-slate-900"
                />
                <span className="text-xs font-bold text-slate-400">→</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  disabled={isDownloading || availableEntries.length === 0}
                  value={toChapterInput}
                  onChange={(e) => setToChapterInput(e.target.value)}
                  placeholder="Đến chương"
                  aria-label="Đến chương"
                  className="min-h-[44px] w-full px-3 py-2 rounded-xl border border-slate-300 bg-slate-50 focus:bg-white focus:border-violet-500 focus:outline-none text-sm font-semibold tabular-nums text-slate-900"
                />
              </div>

              <div className="grid grid-cols-2 sm:flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={isDownloading || availableEntries.length === 0}
                  onClick={handleSelectRange}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-violet-50 hover:bg-violet-100 text-violet-700 border border-violet-200 text-xs sm:text-sm font-bold whitespace-nowrap cursor-pointer transition disabled:opacity-50"
                >
                  Chọn khoảng
                </button>
                <button
                  type="button"
                  disabled={isDownloading || availableEntries.length === 0}
                  onClick={handleToggleSelectAll}
                  className={`min-h-[44px] px-4 py-2 rounded-xl border text-xs sm:text-sm font-bold whitespace-nowrap cursor-pointer transition disabled:opacity-50 ${
                    allSelected
                      ? 'bg-slate-900 text-white border-slate-900 hover:bg-slate-800'
                      : 'bg-slate-100 hover:bg-slate-200 text-slate-800 border-slate-200'
                  }`}
                >
                  {allSelected ? 'Bỏ chọn tất cả' : 'Chọn tất cả'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Nội dung danh sách chương có link MP3 */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-2 bg-slate-50/60">
          {isLoadingChapters ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2.5 text-slate-500">
              <Loader2 className="w-6 h-6 animate-spin text-violet-600" />
              <span className="text-xs font-semibold">Đang tải danh sách chương MP3...</span>
            </div>
          ) : loadError ? (
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-start gap-2">
              <XCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{loadError}</span>
            </div>
          ) : availableEntries.length === 0 ? (
            <div className="py-12 px-4 text-center space-y-1.5">
              <FileAudio className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-sm font-bold text-slate-700">
                Truyện này chưa có chương nào gắn link MP3.
              </p>
              <p className="text-xs text-slate-500">
                Hãy gắn link MP3 trong mục "MP3 Chương" trước khi tải về máy.
              </p>
            </div>
          ) : (
            availableEntries.map((item) => {
              const checked = selectedKeys.has(item.key);
              const cleanTitle = item.title
                .replace(new RegExp(`^chương\\s*0*${item.number}\\s*[:.\\-]?\\s*`, 'i'), '')
                .trim();

              return (
                <label
                  key={item.key}
                  className={`min-h-[48px] px-3.5 py-2.5 rounded-xl border flex items-center gap-3 transition select-none ${
                    isDownloading ? 'cursor-not-allowed opacity-75' : 'cursor-pointer'
                  } ${
                    checked
                      ? 'bg-violet-50/80 border-violet-300 text-slate-900'
                      : 'bg-white border-slate-200 hover:border-slate-300 text-slate-800'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={isDownloading}
                    onChange={() => handleToggleChapter(item.key)}
                    className="w-5 h-5 accent-violet-600 rounded shrink-0 cursor-pointer"
                  />
                  <div className="flex-1 min-w-0 flex items-baseline gap-2">
                    <span className="text-xs sm:text-sm font-bold text-violet-700 tabular-nums shrink-0">
                      Chương {item.number}
                    </span>
                    {cleanTitle && (
                      <>
                        <span className="text-slate-300 shrink-0" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-xs sm:text-sm font-medium text-slate-700 truncate">
                          {cleanTitle}
                        </span>
                      </>
                    )}
                  </div>
                </label>
              );
            })
          )}
        </div>

        {/* Sticky Footer: Cảnh báo mobile, tiến độ, thông báo kết quả & nút hành động */}
        <div className="sticky bottom-0 px-4 py-3 sm:px-5 sm:py-3.5 border-t border-slate-200 bg-white space-y-2.5 shrink-0">
          {showMobileLargeBatchWarning && !isDownloading && (
            <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-medium flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <span>
                Bạn đang chọn <strong className="tabular-nums">{selectedEntries.length}</strong> chương trên điện thoại. Nên chia nhỏ từng đợt 30–50 chương để tránh tràn RAM trình duyệt khi nén .zip.
              </span>
            </div>
          )}

          {downloadProgress && downloadProgress.active && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-bold text-violet-800 tabular-nums">
                <span>
                  {downloadProgress.phase === 'zipping'
                    ? 'Đang nén file .zip...'
                    : `Đang tải ${downloadProgress.completed}/${downloadProgress.total} chương...`}
                </span>
                <span>{downloadProgress.phase === 'zipping' ? '99%' : `${progressPct}%`}</span>
              </div>
              <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden border border-slate-200">
                <div
                  className="h-full bg-violet-600 transition-all duration-200"
                  style={{
                    width: `${downloadProgress.phase === 'zipping' ? 100 : progressPct}%`,
                  }}
                />
              </div>
            </div>
          )}

          {downloadResult && (
            <div
              className={`p-2.5 rounded-xl border text-xs font-semibold space-y-1.5 ${
                downloadResult.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : downloadResult.type === 'warning'
                  ? 'bg-amber-50 border-amber-200 text-amber-900'
                  : downloadResult.type === 'cancelled'
                  ? 'bg-slate-100 border-slate-200 text-slate-700'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              <div className="flex items-start gap-2">
                {downloadResult.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                ) : downloadResult.type === 'error' ? (
                  <XCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                )}
                <span>{downloadResult.message}</span>
              </div>
              {downloadResult.failedList && downloadResult.failedList.length > 0 && (
                <div className="max-h-24 overflow-y-auto pl-6 space-y-0.5 text-[11px] font-normal">
                  {downloadResult.failedList.map((f) => (
                    <div key={`${f.number}-${f.title}`} className="truncate">
                      Chương {f.number}: {f.reason}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="flex items-center justify-between gap-3">
            <div className="text-xs sm:text-sm font-bold text-slate-700 tabular-nums">
              Đã chọn: <span className="text-violet-700">{selectedEntries.length}</span> /{' '}
              {availableEntries.length} chương
            </div>

            {isDownloading ? (
              <button
                type="button"
                onClick={handleAbortDownload}
                className="min-h-[46px] px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-bold flex items-center gap-2 cursor-pointer transition shrink-0"
              >
                <XCircle className="w-4 h-4" />
                <span>Hủy tải</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={selectedEntries.length === 0 || isLoadingChapters}
                onClick={handleStartDownloadZip}
                className="min-h-[46px] px-5 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-sm font-bold flex items-center gap-2 cursor-pointer transition disabled:opacity-45 disabled:cursor-not-allowed shrink-0"
              >
                <Download className="w-4 h-4" />
                <span>Tải về (.zip)</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
