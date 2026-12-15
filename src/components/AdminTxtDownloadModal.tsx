import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Chapter, Novel } from '../types';
import {
  fetchAllChaptersWithContent,
  fetchChaptersForNovel,
  fetchFullChapterContent,
} from '../firebase/services';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileText,
  Loader2,
  X,
  XCircle,
} from 'lucide-react';

interface TxtChapterEntry {
  key: string;
  chapter: Chapter;
  number: number;
  title: string;
}

interface FailedChapterEntry {
  number: number;
  title: string;
  reason: string;
}

interface AdminTxtDownloadModalProps {
  novel: Novel;
  onClose: () => void;
}

// Cache danh sách mục lục chương nhẹ trong phiên để mở lại hộp thoại tốn 0 lượt đọc Firestore
const txtDownloadChaptersSessionCache = new Map<string, Chapter[]>();

export function invalidateTxtDownloadChaptersCache(novelId: string): void {
  if (!novelId) return;
  txtDownloadChaptersSessionCache.delete(novelId);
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

function sanitizeTxtBaseName(title?: string): string {
  const cleaned = String(title || 'Truyen')
    .normalize('NFC')
    .replace(/[\\/:*?"<>|]+/g, '')
    .trim()
    .replace(/\s+/g, '-');
  return cleaned || 'Truyen';
}

function formatChapterHeading(num: number, rawTitle?: string): string {
  const trimmed = String(rawTitle || '').trim();
  if (!trimmed) return `Chương ${num}`;
  if (/^chương\s+\d+/i.test(trimmed)) return trimmed;
  return `Chương ${num}: ${trimmed}`;
}

function normalizeChapterPlainText(rawContent?: string): string {
  const raw = String(rawContent || '');
  if (!raw.trim()) return '';

  let text = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  // Nếu nội dung chứa thẻ HTML thì chuyển đổi sạch sang văn bản thuần mà vẫn giữ đúng xuống dòng đoạn văn
  if (/<\/?(?:p|br|div|h[1-6]|li|blockquote|span|strong|em|b|i)\b/i.test(text)) {
    text = text
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(?:p|div|h[1-6]|li|blockquote)>/gi, '\n\n')
      .replace(/<(?:p|div|h[1-6]|li|blockquote)[^>]*>/gi, '')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'");
  }

  return text
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const SUBSET_FETCH_BATCH_SIZE = 12;

export const AdminTxtDownloadModal: React.FC<AdminTxtDownloadModalProps> = ({
  novel,
  onClose,
}) => {
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [isLoadingChapters, setIsLoadingChapters] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [fromChapterInput, setFromChapterInput] = useState<string>('');
  const [toChapterInput, setToChapterInput] = useState<string>('');

  const [downloadProgress, setDownloadProgress] = useState<{
    active: boolean;
    completed: number;
    total: number;
    phase: 'fetching' | 'building';
  } | null>(null);
  const [downloadResult, setDownloadResult] = useState<{
    type: 'success' | 'warning' | 'error' | 'cancelled';
    message: string;
    failedList?: FailedChapterEntry[];
  } | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const isUnmountedRef = useRef<boolean>(false);
  const isDownloadingRef = useRef<boolean>(false);

  useEffect(() => {
    isUnmountedRef.current = false;
    return () => {
      isUnmountedRef.current = true;
      isDownloadingRef.current = false;
      abortControllerRef.current?.abort();
    };
  }, []);

  // Chỉ tải danh sách mục lục chương nhẹ đúng 1 lần và cache trong phiên (TUYỆT ĐỐI KHÔNG tải nội dung chữ khi mở modal)
  useEffect(() => {
    let cancelled = false;
    setLoadError(null);

    const expectedTotal = Number(novel.totalChapters || 0);
    const cached = txtDownloadChaptersSessionCache.get(novel.id);
    if (cached && cached.length > 0 && (expectedTotal === 0 || cached.length >= expectedTotal)) {
      setChapters(cached);
      setIsLoadingChapters(false);
      return;
    }

    const preloaded = Array.isArray(novel.chapters) ? novel.chapters : [];
    if (preloaded.length > 0 && (expectedTotal === 0 || preloaded.length >= expectedTotal)) {
      const sorted = sortChaptersAsc(preloaded);
      txtDownloadChaptersSessionCache.set(novel.id, sorted);
      setChapters(sorted);
      setIsLoadingChapters(false);
      return;
    }

    setIsLoadingChapters(true);
    fetchChaptersForNovel(novel.id)
      .then((list) => {
        if (cancelled) return;
        const sorted = sortChaptersAsc(Array.isArray(list) ? list : []);
        txtDownloadChaptersSessionCache.set(novel.id, sorted);
        setChapters(sorted);
      })
      .catch((err: any) => {
        if (cancelled) return;
        setLoadError(err?.message || 'Không thể tải danh sách mục lục chương.');
      })
      .finally(() => {
        if (!cancelled) setIsLoadingChapters(false);
      });

    return () => {
      cancelled = true;
    };
  }, [novel.id]);

  const availableEntries = useMemo<TxtChapterEntry[]>(() => {
    const seen = new Set<string>();
    const list: TxtChapterEntry[] = [];

    for (const ch of chapters) {
      const chNum = resolveChapterNumber(ch);
      if (chNum <= 0) continue;
      const key = `${chNum}::${ch.id || chNum}`;
      if (seen.has(key)) continue;
      seen.add(key);

      list.push({
        key,
        chapter: ch,
        number: chNum,
        title: (ch.title || `Chương ${chNum}`).trim(),
      });
    }

    return list;
  }, [chapters]);

  // Đồng bộ mặc định ô Từ chương (1) -> Đến chương (tổng số chương) khi nạp xong danh sách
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
  }, [availableEntries]);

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

  const handleStartDownloadTxt = async () => {
    if (isDownloadingRef.current || isDownloading || selectedEntries.length === 0) return;
    isDownloadingRef.current = true;

    const controller = new AbortController();
    abortControllerRef.current = controller;
    const { signal } = controller;

    const queue = [...selectedEntries].sort((a, b) => a.number - b.number);
    const total = queue.length;
    const isFullBookSelected =
      availableEntries.length > 0 && queue.length === availableEntries.length;
    const minNum = queue[0].number;
    const maxNum = queue[queue.length - 1].number;
    const baseName = sanitizeTxtBaseName(novel.title);
    const txtFileName = isFullBookSelected
      ? `${baseName}-Tron-Bo.txt`
      : `${baseName}-Chuong-${minNum}-${maxNum}.txt`;

    setDownloadResult(null);
    setDownloadProgress({
      active: true,
      completed: 0,
      total,
      phase: 'fetching',
    });

    const contentByKey = new Map<string, string>();
    const failedList: FailedChapterEntry[] = [];
    let completed = 0;

    try {
      if (isFullBookSelected) {
        // Trường hợp tải trọn bộ: dùng fetchAllChaptersWithContent để gom nhanh bằng 1 lượt truy vấn collection
        const allFullChapters = await fetchAllChaptersWithContent(novel.id, novel);
        if (signal.aborted) {
          throw new DOMException('Đã hủy tải', 'AbortError');
        }

        const fullByNumber = new Map<number, Chapter>();
        const fullById = new Map<string, Chapter>();
        for (const ch of allFullChapters) {
          const num = resolveChapterNumber(ch);
          if (num > 0 && !fullByNumber.has(num)) fullByNumber.set(num, ch);
          if (ch.id) fullById.set(ch.id, ch);
        }

        const missingEntries: TxtChapterEntry[] = [];
        for (const item of queue) {
          const matched =
            (item.chapter.id ? fullById.get(item.chapter.id) : undefined) ||
            fullByNumber.get(item.number) ||
            item.chapter;
          const cleaned = normalizeChapterPlainText(matched?.content);
          if (cleaned) {
            contentByKey.set(item.key, cleaned);
            completed += 1;
          } else {
            missingEntries.push(item);
          }
        }

        if (!isUnmountedRef.current) {
          setDownloadProgress({
            active: true,
            completed,
            total,
            phase: 'fetching',
          });
        }

        // Bổ sung riêng các chương chưa có nội dung (nếu có) theo batch song song 12 chương
        for (let i = 0; i < missingEntries.length; i += SUBSET_FETCH_BATCH_SIZE) {
          if (signal.aborted) {
            throw new DOMException('Đã hủy tải', 'AbortError');
          }
          const batch = missingEntries.slice(i, i + SUBSET_FETCH_BATCH_SIZE);
          await Promise.all(
            batch.map(async (item) => {
              try {
                const payload = await fetchFullChapterContent(
                  novel.id,
                  item.chapter.id,
                  item.number,
                  novel.updatedAt,
                  { maxRetries: 1, retryDelayMs: 400 }
                );
                if (signal.aborted) return;
                const cleaned = normalizeChapterPlainText(payload?.content);
                if (cleaned) {
                  contentByKey.set(item.key, cleaned);
                } else {
                  failedList.push({
                    number: item.number,
                    title: item.title,
                    reason: 'Chương chưa có nội dung chữ',
                  });
                }
              } catch (err: any) {
                if (signal.aborted) return;
                failedList.push({
                  number: item.number,
                  title: item.title,
                  reason: err?.message || 'Lỗi khi tải nội dung chương',
                });
              } finally {
                completed += 1;
                if (!isUnmountedRef.current && !signal.aborted) {
                  setDownloadProgress({
                    active: true,
                    completed,
                    total,
                    phase: 'fetching',
                  });
                }
              }
            })
          );
        }
      } else {
        // Trường hợp chỉ chọn khoảng chương hoặc tích lẻ: CHỈ đọc đúng các chương đã chọn theo batch 12 chương song song
        for (let i = 0; i < queue.length; i += SUBSET_FETCH_BATCH_SIZE) {
          if (signal.aborted) {
            throw new DOMException('Đã hủy tải', 'AbortError');
          }

          const batch = queue.slice(i, i + SUBSET_FETCH_BATCH_SIZE);
          await Promise.all(
            batch.map(async (item) => {
              if (signal.aborted) return;
              try {
                const existingText = normalizeChapterPlainText(item.chapter.content);
                if (existingText) {
                  contentByKey.set(item.key, existingText);
                  return;
                }

                const payload = await fetchFullChapterContent(
                  novel.id,
                  item.chapter.id,
                  item.number,
                  novel.updatedAt,
                  { maxRetries: 1, retryDelayMs: 400 }
                );
                if (signal.aborted) return;

                const cleaned = normalizeChapterPlainText(payload?.content);
                if (cleaned) {
                  contentByKey.set(item.key, cleaned);
                } else {
                  failedList.push({
                    number: item.number,
                    title: item.title,
                    reason: 'Chương chưa có nội dung chữ',
                  });
                }
              } catch (err: any) {
                if (signal.aborted) return;
                failedList.push({
                  number: item.number,
                  title: item.title,
                  reason: err?.message || 'Lỗi khi tải nội dung chương',
                });
              } finally {
                completed += 1;
                if (!isUnmountedRef.current && !signal.aborted) {
                  setDownloadProgress({
                    active: true,
                    completed,
                    total,
                    phase: 'fetching',
                  });
                }
              }
            })
          );
        }
      }

      if (signal.aborted) {
        throw new DOMException('Đã hủy tải', 'AbortError');
      }

      if (!isUnmountedRef.current) {
        setDownloadProgress({
          active: true,
          completed: total,
          total,
          phase: 'building',
        });
      }

      const rangeLabel = isFullBookSelected
        ? `Trọn bộ (${total} chương)`
        : `Chương ${minNum} - Chương ${maxNum} (${total} chương)`;

      const lines: string[] = [
        `Tên truyện: ${novel.title || ''}`,
        `Tác giả: ${novel.author || 'Đang cập nhật'}`,
        `Phạm vi: ${rangeLabel}`,
        '==================================================',
        '',
      ];

      for (const item of queue) {
        lines.push(formatChapterHeading(item.number, item.title));
        lines.push('');
        lines.push(contentByKey.get(item.key) || '(Chương này chưa có nội dung chữ)');
        lines.push('');
        lines.push('--------------------------------------------------');
        lines.push('');
      }

      // Xuất file UTF-8 (kèm BOM để mở chuẩn tiếng Việt trên mọi trình soạn thảo)
      const txtContent = '\uFEFF' + lines.join('\n');
      const blob = new Blob([txtContent], { type: 'text/plain;charset=utf-8' });
      const blobUrl = URL.createObjectURL(blob);

      const anchor = document.createElement('a');
      anchor.href = blobUrl;
      anchor.download = txtFileName;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 2500);

      if (!isUnmountedRef.current) {
        setDownloadProgress(null);
        const successCount = contentByKey.size;
        if (failedList.length > 0) {
          failedList.sort((a, b) => a.number - b.number);
          setDownloadResult({
            type: 'warning',
            message: `Đã xuất ${txtFileName} (${successCount}/${total} chương có nội dung; ${failedList.length} chương trống hoặc lỗi).`,
            failedList,
          });
        } else {
          setDownloadResult({
            type: 'success',
            message: `Đã tải xong ${successCount} chương và xuất file ${txtFileName}.`,
          });
        }
      }
    } catch (err: any) {
      if (isUnmountedRef.current) return;
      setDownloadProgress(null);
      if (signal.aborted || err?.name === 'AbortError') {
        setDownloadResult({
          type: 'cancelled',
          message: 'Đã hủy tiến trình tải TXT.',
        });
      } else {
        setDownloadResult({
          type: 'error',
          message: err?.message || 'Đã xảy ra lỗi khi tải nội dung và tạo file TXT.',
        });
      }
    } finally {
      isDownloadingRef.current = false;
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

  const progressPct =
    downloadProgress && downloadProgress.total > 0
      ? Math.round((downloadProgress.completed / downloadProgress.total) * 100)
      : 0;

  return (
    <div className="fixed inset-0 z-[140] flex items-end sm:items-center justify-center sm:p-4 bg-slate-950/65 backdrop-blur-xs">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="txt-download-modal-title"
        className="w-full h-full sm:h-auto sm:max-h-[90vh] sm:max-w-2xl bg-white text-slate-900 rounded-none sm:rounded-2xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header cố định phía trên */}
        <div className="px-4 py-3 sm:px-5 sm:py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-sky-600 text-white flex items-center justify-center shrink-0">
              <FileText className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3
                id="txt-download-modal-title"
                className="text-sm sm:text-base font-bold text-slate-900 truncate"
              >
                Tải TXT về máy (.txt)
              </h3>
              <p className="text-xs text-slate-500 truncate">{novel.title}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleCloseModal}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 transition cursor-pointer shrink-0"
            aria-label="Đóng hộp thoại tải TXT"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Thanh công cụ chọn nhanh khoảng chương + Chọn tất cả */}
        {!isLoadingChapters && !loadError && availableEntries.length > 0 && (
          <div className="px-4 py-3 sm:px-5 border-b border-slate-200 bg-white space-y-3 shrink-0">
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
                  className="min-h-[44px] w-full px-3 py-2 rounded-xl border border-slate-300 bg-slate-50 focus:bg-white focus:border-sky-500 focus:outline-none text-sm font-semibold tabular-nums text-slate-900"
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
                  className="min-h-[44px] w-full px-3 py-2 rounded-xl border border-slate-300 bg-slate-50 focus:bg-white focus:border-sky-500 focus:outline-none text-sm font-semibold tabular-nums text-slate-900"
                />
              </div>

              <div className="grid grid-cols-2 sm:flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={isDownloading || availableEntries.length === 0}
                  onClick={handleSelectRange}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200 text-xs sm:text-sm font-bold whitespace-nowrap cursor-pointer transition disabled:opacity-50"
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

        {/* Danh sách mục lục chương có checkbox tích chọn */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-2 bg-slate-50/60">
          {isLoadingChapters ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2.5 text-slate-500">
              <Loader2 className="w-6 h-6 animate-spin text-sky-600" />
              <span className="text-xs font-semibold">Đang tải danh sách chương...</span>
            </div>
          ) : loadError ? (
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-start gap-2">
              <XCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{loadError}</span>
            </div>
          ) : availableEntries.length === 0 ? (
            <div className="py-12 px-4 text-center space-y-1.5">
              <FileText className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-sm font-bold text-slate-700">
                Truyện này chưa có chương nào để tải xuống.
              </p>
              <p className="text-xs text-slate-500">
                Hãy đăng thêm chương cho truyện trước khi xuất file TXT.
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
                      ? 'bg-sky-50/80 border-sky-300 text-slate-900'
                      : 'bg-white border-slate-200 hover:border-slate-300 text-slate-800'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={isDownloading}
                    onChange={() => handleToggleChapter(item.key)}
                    className="w-5 h-5 accent-sky-600 rounded shrink-0 cursor-pointer"
                  />
                  <div className="flex-1 min-w-0 flex items-baseline gap-2">
                    <span className="text-xs sm:text-sm font-bold text-sky-700 tabular-nums shrink-0">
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

        {/* Sticky Footer: Tiến độ tải, thông báo kết quả & nút Tải về (.txt) */}
        <div className="sticky bottom-0 px-4 py-3 sm:px-5 sm:py-3.5 border-t border-slate-200 bg-white space-y-2.5 shrink-0">
          {downloadProgress && downloadProgress.active && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-bold text-sky-800 tabular-nums">
                <span>
                  {downloadProgress.phase === 'building'
                    ? 'Đang ghép file .txt...'
                    : `Đang tải ${downloadProgress.completed}/${downloadProgress.total} chương...`}
                </span>
                <span>{downloadProgress.phase === 'building' ? '99%' : `${progressPct}%`}</span>
              </div>
              <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden border border-slate-200">
                <div
                  className="h-full bg-sky-600 transition-all duration-200"
                  style={{
                    width: `${downloadProgress.phase === 'building' ? 100 : progressPct}%`,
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
              Đã chọn: <span className="text-sky-700">{selectedEntries.length}</span> /{' '}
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
                onClick={handleStartDownloadTxt}
                className="min-h-[46px] px-5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-sm font-bold flex items-center gap-2 cursor-pointer transition disabled:opacity-45 disabled:cursor-not-allowed shrink-0"
              >
                <Download className="w-4 h-4" />
                <span>Tải về (.txt)</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
