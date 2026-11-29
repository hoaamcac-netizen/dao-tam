import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Chapter, Novel } from '../types';
import {
  fetchChaptersForNovel,
  patchAuthorChapterFieldsSingleWrite,
  deleteChapterFromFirestore,
  updateNovelMetadataInFirestore,
} from '../firebase/services';
import { filterOutDummyChapters, isDummyChapter } from '../utils/rulesAndVoices';
import { readAuthorChaptersCache, writeAuthorChaptersCache } from '../utils/authorChapterCache';
import {
  ChevronRight,
  ChevronLeft,
  Search,
  Plus,
  Eye,
  Edit3,
  Trash2,
  Loader2,
  ArrowLeft,
  BookOpen,
  Check,
  X,
  Calendar,
  RefreshCw,
} from 'lucide-react';

interface AuthorChapterListPageProps {
  novel: Novel;
  onHomeClick: () => void;
  onBackToMyNovels: () => void;
  onAddChapter: (novel: Novel) => void;
  onEditChapter: (novel: Novel, chapter: Chapter, allChapters: Chapter[]) => void;
  onViewChapter: (novel: Novel, chapter: Chapter) => void;
  onNovelChaptersSynced?: (novelId: string, chapters: Chapter[]) => void;
}

const CHAPTERS_PER_PAGE = 25;

function formatChapterDisplayHeading(ch: Chapter): string {
  const title = (ch.title || '').trim();
  if (!title) return `Chương ${ch.number}`;
  if (/^chương\s+\d+/i.test(title)) return title;
  return `Chương ${ch.number}: ${title}`;
}

export const AuthorChapterListPage: React.FC<AuthorChapterListPageProps> = ({
  novel,
  onHomeClick,
  onBackToMyNovels,
  onAddChapter,
  onEditChapter,
  onViewChapter,
  onNovelChaptersSynced,
}) => {
  const [chapters, setChapters] = useState<Chapter[]>(() => {
    const cached = readAuthorChaptersCache(novel.id);
    if (cached && cached.length > 0) return cached;
    return filterOutDummyChapters(Array.isArray(novel?.chapters) ? novel.chapters : []).sort(
      (a, b) => Number(a.number) - Number(b.number)
    );
  });

  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [togglingKey, setTogglingKey] = useState<string | null>(null);
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [deletingKey, setDeletingKey] = useState<string | null>(null);
  const [feedbackBanner, setFeedbackBanner] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const togglingRef = useRef<boolean>(false);
  const deletingRef = useRef<boolean>(false);

  const loadFromServer = async (forceRefresh = false) => {
    const cached = !forceRefresh ? readAuthorChaptersCache(novel.id) : null;
    if (cached && cached.length > 0) {
      setChapters(cached);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    try {
      const fetched = await fetchChaptersForNovel(novel.id);
      if (Array.isArray(fetched) && fetched.length > 0) {
        const cleaned = filterOutDummyChapters(fetched).sort(
          (a, b) => Number(a.number) - Number(b.number)
        );
        setChapters(cleaned);
        writeAuthorChaptersCache(novel.id, cleaned);
        onNovelChaptersSynced?.(novel.id, cleaned);
      }
    } catch (err) {
      console.warn('[AuthorChapterListPage] Lỗi tải danh sách chương:', err);
    } finally {
      setIsLoading(false);
    }
  };

  // Tối ưu Read: Ưu tiên cache (memory / localStorage) và danh sách đã có sẵn trên App state.
  // Khi từ "Chỉnh sửa chương" quay lại, không gọi lại Firebase.
  useEffect(() => {
    const cached = readAuthorChaptersCache(novel.id);
    const localInitial = filterOutDummyChapters(
      Array.isArray(novel?.chapters) ? novel.chapters : []
    ).sort((a, b) => Number(a.number) - Number(b.number));

    if (cached && cached.length > 0) {
      setChapters(cached);
      setIsLoading(false);
      return;
    }

    if (
      localInitial.length > 0 &&
      (typeof novel.totalChapters !== 'number' || localInitial.length >= novel.totalChapters)
    ) {
      setChapters(localInitial);
      writeAuthorChaptersCache(novel.id, localInitial);
      setIsLoading(false);
      return;
    }

    let cancelled = false;
    setChapters(localInitial);
    setIsLoading(true);

    fetchChaptersForNovel(novel.id)
      .then((fetched) => {
        if (cancelled) return;
        if (Array.isArray(fetched) && fetched.length > 0) {
          const cleaned = filterOutDummyChapters(fetched).sort(
            (a, b) => Number(a.number) - Number(b.number)
          );
          setChapters(cleaned);
          writeAuthorChaptersCache(novel.id, cleaned);
          onNovelChaptersSynced?.(novel.id, cleaned);
        } else if (localInitial.length > 0) {
          writeAuthorChaptersCache(novel.id, localInitial);
        }
      })
      .catch((err) => {
        console.warn('[AuthorChapterListPage] Lỗi tải danh sách chương:', err);
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [novel.id]);

  // Đồng bộ trực tiếp từ App state / AuthorEditChapterPage khi có thay đổi cục bộ (0 Read)
  useEffect(() => {
    const incoming = filterOutDummyChapters(
      Array.isArray(novel?.chapters) ? novel.chapters : []
    ).sort((a, b) => Number(a.number) - Number(b.number));
    if (incoming.length > 0) {
      setChapters(incoming);
      writeAuthorChaptersCache(novel.id, incoming);
    }
  }, [novel.id, novel?.chapters]);

  const filteredChapters = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return chapters;
    return chapters.filter((ch) => {
      const heading = formatChapterDisplayHeading(ch).toLowerCase();
      return (
        heading.includes(q) ||
        String(ch.number).includes(q) ||
        (ch.title || '').toLowerCase().includes(q)
      );
    });
  }, [chapters, searchQuery]);

  // Phân trang 25 chương/trang để giảm tải DOM và mượt trên Mobile
  const totalPages = Math.max(1, Math.ceil(filteredChapters.length / CHAPTERS_PER_PAGE));

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, novel.id]);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const paginatedChapters = useMemo(() => {
    const startIdx = (currentPage - 1) * CHAPTERS_PER_PAGE;
    return filteredChapters.slice(startIdx, startIdx + CHAPTERS_PER_PAGE);
  }, [filteredChapters, currentPage]);

  const paginationItems = useMemo(() => {
    const pages: (number | 'ellipsis')[] = [];
    if (totalPages <= 7) {
      for (let i = 1; i <= totalPages; i++) pages.push(i);
      return pages;
    }
    pages.push(1);
    if (currentPage > 3) pages.push('ellipsis');
    const start = Math.max(2, currentPage - 1);
    const end = Math.min(totalPages - 1, currentPage + 1);
    for (let i = start; i <= end; i++) pages.push(i);
    if (currentPage < totalPages - 2) pages.push('ellipsis');
    pages.push(totalPages);
    return pages;
  }, [currentPage, totalPages]);

  // Tối ưu 1 Write: Gạt công tắc Nhạy cảm chỉ gửi đúng 1 lệnh cập nhật cho trường isSensitive
  const handleToggleSensitive = async (targetChapter: Chapter) => {
    const toggleId = `sensitive:${targetChapter.id}-${targetChapter.number}`;
    if (togglingRef.current || togglingKey) return;

    const prevChapters = chapters;
    const nextSensitive = !Boolean(targetChapter.isSensitive);
    const updatedChapter: Chapter = { ...targetChapter, isSensitive: nextSensitive };
    const nextList = chapters.map((c) =>
      Number(c.number) === Number(targetChapter.number) ? updatedChapter : c
    );

    togglingRef.current = true;
    setTogglingKey(toggleId);
    setChapters(nextList);
    writeAuthorChaptersCache(novel.id, nextList);
    setFeedbackBanner(null);

    try {
      await patchAuthorChapterFieldsSingleWrite(
        novel.id,
        Number(targetChapter.number),
        targetChapter.id,
        { isSensitive: nextSensitive }
      );
      onNovelChaptersSynced?.(novel.id, nextList);
    } catch (err: any) {
      setChapters(prevChapters);
      writeAuthorChaptersCache(novel.id, prevChapters);
      setFeedbackBanner({
        type: 'error',
        text: `Không thể cập nhật trạng thái từ ngữ nhạy cảm: ${err?.message || 'Lỗi kết nối'}`,
      });
    } finally {
      togglingRef.current = false;
      setTogglingKey(null);
    }
  };

  // Tối ưu 1 Write: Gạt công tắc Công khai / Bản nháp chỉ gửi đúng 1 lệnh cập nhật cho trường thay đổi
  const handleTogglePublic = async (targetChapter: Chapter) => {
    const toggleId = `public:${targetChapter.id}-${targetChapter.number}`;
    if (togglingRef.current || togglingKey) return;

    const prevChapters = chapters;
    const wasDraftOrHidden = Boolean(targetChapter.isDraft || targetChapter.isHidden);
    const nextPublic = wasDraftOrHidden;
    const nextDraft = !nextPublic;
    const updatedChapter: Chapter = {
      ...targetChapter,
      isDraft: nextDraft,
      isHidden: nextDraft,
    };
    const nextList = chapters.map((c) =>
      Number(c.number) === Number(targetChapter.number) ? updatedChapter : c
    );

    togglingRef.current = true;
    setTogglingKey(toggleId);
    setChapters(nextList);
    writeAuthorChaptersCache(novel.id, nextList);
    setFeedbackBanner(null);

    try {
      await patchAuthorChapterFieldsSingleWrite(
        novel.id,
        Number(targetChapter.number),
        targetChapter.id,
        { isDraft: nextDraft, isHidden: nextDraft }
      );
      onNovelChaptersSynced?.(novel.id, nextList);
    } catch (err: any) {
      setChapters(prevChapters);
      writeAuthorChaptersCache(novel.id, prevChapters);
      setFeedbackBanner({
        type: 'error',
        text: `Không thể cập nhật trạng thái công khai: ${err?.message || 'Lỗi kết nối'}`,
      });
    } finally {
      togglingRef.current = false;
      setTogglingKey(null);
    }
  };

  const handleConfirmDelete = async (targetChapter: Chapter) => {
    const rowKey = `${targetChapter.id}-${targetChapter.number}`;
    if (deletingRef.current || deletingKey) return;
    deletingRef.current = true;
    setDeletingKey(rowKey);
    setFeedbackBanner(null);

    try {
      await deleteChapterFromFirestore(novel.id, Number(targetChapter.number), targetChapter.id);
      const remaining = chapters
        .filter(
          (c) =>
            Number(c.number) !== Number(targetChapter.number) &&
            c.id !== targetChapter.id &&
            !isDummyChapter(c)
        )
        .sort((a, b) => Number(a.number) - Number(b.number));

      const latestChap = remaining[remaining.length - 1];
      await updateNovelMetadataInFirestore(
        novel.id,
        {
          chapters: remaining.map((c) => ({ ...c, content: '' })),
          totalChapters: remaining.length,
          latestChapterNumber: latestChap ? Number(latestChap.number) : 0,
          latestChapterTitle: latestChap
            ? formatChapterDisplayHeading(latestChap)
            : 'Chưa có chương',
        },
        { touchUpdatedAt: false }
      );

      setChapters(remaining);
      writeAuthorChaptersCache(novel.id, remaining);
      onNovelChaptersSynced?.(novel.id, remaining);
      setConfirmDeleteKey(null);
      setFeedbackBanner({
        type: 'success',
        text: `Đã xóa Chương ${targetChapter.number} thành công.`,
      });
    } catch (err: any) {
      setFeedbackBanner({
        type: 'error',
        text: `Lỗi khi xóa Chương ${targetChapter.number}: ${err?.message || 'Vui lòng thử lại.'}`,
      });
    } finally {
      deletingRef.current = false;
      setDeletingKey(null);
    }
  };

  const startIndexDisplay =
    filteredChapters.length === 0 ? 0 : (currentPage - 1) * CHAPTERS_PER_PAGE + 1;
  const endIndexDisplay = Math.min(currentPage * CHAPTERS_PER_PAGE, filteredChapters.length);

  return (
    <div className="min-h-[75vh] bg-slate-50 dark:bg-[#09090d] pb-14 overflow-x-hidden">
      <div className="max-w-6xl mx-auto px-3 sm:px-6 py-4 sm:py-6 space-y-4 sm:space-y-5">
        {/* Breadcrumb */}
        <nav
          aria-label="Breadcrumb"
          className="flex flex-wrap items-center gap-1.5 text-xs sm:text-sm text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-pink-100 dark:border-slate-800 rounded-xl px-3.5 py-2.5 shadow-2xs max-w-full overflow-hidden"
        >
          <button
            type="button"
            onClick={onHomeClick}
            className="hover:text-pink-600 font-semibold transition cursor-pointer whitespace-nowrap"
          >
            Trang chủ
          </button>
          <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <button
            type="button"
            onClick={onBackToMyNovels}
            className="hover:text-pink-600 font-semibold transition cursor-pointer whitespace-nowrap"
          >
            Tủ truyện
          </button>
          <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <button
            type="button"
            onClick={onBackToMyNovels}
            className="hover:text-pink-600 font-semibold transition cursor-pointer whitespace-nowrap"
          >
            Truyện của bạn
          </button>
          <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <span className="font-bold text-pink-600 dark:text-pink-400 truncate max-w-full sm:max-w-md">
            Danh sách chương của: {novel.title}
          </span>
        </nav>

        {/* Header + Thanh tìm kiếm bên trái + Nút "+ Thêm chương" màu hồng đậm bên phải */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-pink-100 dark:border-slate-800 p-3.5 sm:p-5 shadow-xs space-y-3.5 sm:space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={onBackToMyNovels}
                className="min-w-[44px] min-h-[44px] rounded-xl bg-pink-50 hover:bg-pink-100 dark:bg-slate-800 dark:hover:bg-slate-700 text-pink-700 dark:text-pink-300 border border-pink-200 dark:border-slate-700 flex items-center justify-center shrink-0 transition cursor-pointer"
                title="Quay lại Truyện của bạn"
                aria-label="Quay lại Truyện của bạn"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <div className="min-w-0 flex-1">
                <h1 className="text-base sm:text-xl font-black text-slate-900 dark:text-white flex items-center gap-2 truncate">
                  <BookOpen className="w-5 h-5 text-pink-600 shrink-0" />
                  <span className="truncate">Danh sách chương</span>
                </h1>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                  Tác phẩm: <strong className="text-pink-600 dark:text-pink-400">{novel.title}</strong> • Tổng{' '}
                  <strong className="tabular-nums">{chapters.length}</strong> chương
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => loadFromServer(true)}
                disabled={isLoading}
                title="Đồng bộ mới nhất từ máy chủ"
                aria-label="Làm mới danh sách chương"
                className="min-w-[44px] min-h-[44px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 flex items-center justify-center transition cursor-pointer disabled:opacity-50 shrink-0"
              >
                <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin text-pink-600' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => onAddChapter(novel)}
                className="flex-1 sm:flex-none min-h-[44px] px-4 sm:px-5 py-2.5 rounded-xl bg-pink-600 hover:bg-pink-700 active:scale-[0.99] text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 shadow-md shadow-pink-600/20 transition cursor-pointer shrink-0 whitespace-nowrap"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>+ Thêm chương</span>
              </button>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-0.5">
            <div className="relative w-full sm:max-w-sm">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm kiếm chương (số hoặc tên chương)..."
                className="w-full min-h-[44px] pl-10 pr-10 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[16px] sm:text-sm text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:border-pink-500 focus:bg-white dark:focus:bg-slate-800 transition"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Xóa tìm kiếm"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] flex items-center justify-center text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="text-xs text-slate-500 dark:text-slate-400 font-medium tabular-nums">
              Hiển thị <strong className="text-slate-800 dark:text-slate-200">{startIndexDisplay}–{endIndexDisplay}</strong> trong{' '}
              <strong className="text-slate-800 dark:text-slate-200">{filteredChapters.length}</strong> chương
              {totalPages > 1 ? ` (Trang ${currentPage}/${totalPages})` : ''}
            </div>
          </div>
        </div>

        {feedbackBanner && (
          <div
            className={`px-4 py-3 rounded-xl text-xs sm:text-sm font-semibold border flex items-center justify-between gap-2 ${
              feedbackBanner.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-amber-50 border-amber-300 text-amber-950'
            }`}
          >
            <span className="min-w-0 break-words">{feedbackBanner.text}</span>
            <button
              type="button"
              onClick={() => setFeedbackBanner(null)}
              className="min-w-[36px] min-h-[36px] flex items-center justify-center opacity-70 hover:opacity-100 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Nội dung bảng / danh sách chương */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-pink-100 dark:border-slate-800 shadow-xs overflow-hidden">
          {isLoading && chapters.length === 0 ? (
            <div className="py-16 flex flex-col items-center justify-center gap-3 text-slate-500">
              <Loader2 className="w-7 h-7 text-pink-600 animate-spin" />
              <p className="text-xs sm:text-sm font-semibold">Đang tải danh sách chương...</p>
            </div>
          ) : filteredChapters.length === 0 ? (
            <div className="py-16 px-4 text-center space-y-3">
              <BookOpen className="w-10 h-10 text-pink-300 mx-auto" />
              <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                {searchQuery
                  ? `Không tìm thấy chương nào khớp với "${searchQuery}"`
                  : 'Truyện này chưa có chương nào.'}
              </p>
              {!searchQuery && (
                <button
                  type="button"
                  onClick={() => onAddChapter(novel)}
                  className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2.5 rounded-xl bg-pink-600 hover:bg-pink-700 text-white text-xs font-bold cursor-pointer transition"
                >
                  <Plus className="w-4 h-4" />
                  <span>+ Thêm chương đầu tiên</span>
                </button>
              )}
            </div>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-pink-50 dark:bg-slate-800/90 border-b border-pink-100 dark:border-slate-800 text-[12px] font-bold text-pink-900 dark:text-pink-200 uppercase tracking-wide">
                      <th className="py-3.5 px-4">Chương</th>
                      <th className="py-3.5 px-4 text-center w-28">Lượt xem</th>
                      <th className="py-3.5 px-4 min-w-[270px]">Trạng thái</th>
                      <th className="py-3.5 px-4 text-center w-36">Xem chi tiết</th>
                      <th className="py-3.5 px-4 text-center w-44">Hành động</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs sm:text-sm">
                    {paginatedChapters.map((ch) => {
                      const rowKey = `${ch.id}-${ch.number}`;
                      const isDraftOrHidden = Boolean(ch.isDraft || ch.isHidden);
                      const isPublic = !isDraftOrHidden;
                      const isSensitive = Boolean(ch.isSensitive);
                      const isTogglingPublic = togglingKey === `public:${rowKey}`;
                      const isTogglingSensitive = togglingKey === `sensitive:${rowKey}`;
                      const isAnyToggling = Boolean(togglingKey);
                      const isConfirmingDel = confirmDeleteKey === rowKey;
                      const isDeleting = deletingKey === rowKey;

                      return (
                        <tr
                          key={rowKey}
                          className="hover:bg-pink-50/40 dark:hover:bg-slate-800/40 transition-colors"
                        >
                          {/* 1. Chương */}
                          <td className="py-3.5 px-4 align-top">
                            <button
                              type="button"
                              onClick={() => onEditChapter(novel, ch, chapters)}
                              className="text-left font-bold text-slate-900 dark:text-white hover:text-pink-600 dark:hover:text-pink-400 transition cursor-pointer leading-snug"
                            >
                              {formatChapterDisplayHeading(ch)}
                            </button>
                            <div className="flex items-center gap-2 mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                              <span>Chương #{ch.number}</span>
                              {ch.isVip && (
                                <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 font-bold text-[10px]">
                                  VIP {ch.priceXu || 0} Xu
                                </span>
                              )}
                              {typeof ch.wordCount === 'number' && ch.wordCount > 0 && (
                                <span>• {ch.wordCount.toLocaleString('vi-VN')} từ</span>
                              )}
                            </div>
                          </td>

                          {/* 2. Lượt xem */}
                          <td className="py-3.5 px-4 align-top text-center font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                            {(ch.views ?? 0).toLocaleString('vi-VN')}
                          </td>

                          {/* 3. Trạng thái (Ngày đăng, Công khai/Bản nháp toggle, Toggle từ ngữ nhạy cảm) */}
                          <td className="py-3.5 px-4 align-top space-y-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                                <Calendar className="w-3 h-3" />
                                {ch.publishedDate || 'Đang cập nhật'}
                              </span>
                              <button
                                type="button"
                                role="switch"
                                aria-checked={isPublic}
                                disabled={isAnyToggling}
                                onClick={() => handleTogglePublic(ch)}
                                title="Bấm để chuyển Công khai / Bản nháp (1 Write)"
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer disabled:opacity-60 ${
                                  isPublic
                                    ? 'bg-emerald-100 text-emerald-900 border-emerald-300 hover:bg-emerald-200/70'
                                    : 'bg-amber-100 text-amber-950 border-amber-300 hover:bg-amber-200/70'
                                }`}
                              >
                                {isTogglingPublic && (
                                  <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                                )}
                                <span>{isPublic ? 'Công khai' : 'Bản nháp'}</span>
                              </button>
                            </div>

                            <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                              <button
                                type="button"
                                role="switch"
                                aria-checked={isSensitive}
                                disabled={isAnyToggling}
                                onClick={() => handleToggleSensitive(ch)}
                                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:opacity-60 ${
                                  isSensitive
                                    ? 'bg-pink-600'
                                    : 'bg-slate-300 dark:bg-slate-600'
                                }`}
                              >
                                <span
                                  className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                                    isSensitive ? 'translate-x-4.5' : 'translate-x-1'
                                  }`}
                                />
                              </button>
                              <span className="text-[11px] text-slate-600 dark:text-slate-300 flex items-center gap-1">
                                {isTogglingSensitive && (
                                  <Loader2 className="w-3 h-3 animate-spin text-pink-600" />
                                )}
                                <span>Chương có sử dụng từ ngữ nhạy cảm</span>
                              </span>
                            </label>
                          </td>

                          {/* 4. Xem chi tiết */}
                          <td className="py-3.5 px-4 align-top text-center">
                            <button
                              type="button"
                              onClick={() => onViewChapter(novel, ch)}
                              className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-xl bg-pink-600 hover:bg-pink-700 text-white text-xs font-bold shadow-2xs transition cursor-pointer whitespace-nowrap"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>Xem chương</span>
                            </button>
                          </td>

                          {/* 5. Hành động (Sửa, Xóa) */}
                          <td className="py-3.5 px-4 align-top text-center">
                            {isConfirmingDel ? (
                              <div className="flex items-center justify-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={isDeleting}
                                  onClick={() => handleConfirmDelete(ch)}
                                  className="min-h-[36px] px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-60"
                                >
                                  {isDeleting ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <Check className="w-3.5 h-3.5" />
                                  )}
                                  <span>Xóa</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={isDeleting}
                                  onClick={() => setConfirmDeleteKey(null)}
                                  className="min-h-[36px] px-2.5 py-1 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-800 text-[11px] font-semibold cursor-pointer"
                                >
                                  Hủy
                                </button>
                              </div>
                            ) : (
                              <div className="flex items-center justify-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => onEditChapter(novel, ch, chapters)}
                                  className="min-h-[36px] px-3 py-1.5 rounded-xl bg-pink-50 hover:bg-pink-100 text-pink-800 border border-pink-200 text-xs font-bold inline-flex items-center gap-1 transition cursor-pointer"
                                >
                                  <Edit3 className="w-3.5 h-3.5 text-pink-600" />
                                  <span>Sửa</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteKey(rowKey)}
                                  className="min-h-[36px] px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold inline-flex items-center gap-1 transition cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                                  <span>Xóa</span>
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Responsive Cards (gọn gàng, không tràn lề ngang, vùng chạm >= 44px) */}
              <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
                {paginatedChapters.map((ch) => {
                  const rowKey = `${ch.id}-${ch.number}`;
                  const isDraftOrHidden = Boolean(ch.isDraft || ch.isHidden);
                  const isPublic = !isDraftOrHidden;
                  const isSensitive = Boolean(ch.isSensitive);
                  const isTogglingPublic = togglingKey === `public:${rowKey}`;
                  const isTogglingSensitive = togglingKey === `sensitive:${rowKey}`;
                  const isAnyToggling = Boolean(togglingKey);
                  const isConfirmingDel = confirmDeleteKey === rowKey;
                  const isDeleting = deletingKey === rowKey;

                  return (
                    <div key={rowKey} className="p-3.5 space-y-3 overflow-hidden">
                      <div className="flex items-start justify-between gap-2.5">
                        <button
                          type="button"
                          onClick={() => onEditChapter(novel, ch, chapters)}
                          className="text-left font-bold text-sm text-slate-900 dark:text-white hover:text-pink-600 leading-snug cursor-pointer min-w-0 flex-1 break-words"
                        >
                          {formatChapterDisplayHeading(ch)}
                        </button>
                        {ch.isVip && (
                          <span className="shrink-0 px-2 py-0.5 rounded-md bg-amber-100 text-amber-950 border border-amber-300 text-[10px] font-bold">
                            VIP {ch.priceXu || 0} Xu
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                        <span>Lượt xem: {(ch.views ?? 0).toLocaleString('vi-VN')}</span>
                        <span>• Ngày đăng: {ch.publishedDate || 'Đang cập nhật'}</span>
                      </div>

                      {/* 2 công tắc trạng thái tối ưu chạm >= 44px */}
                      <div className="space-y-1.5 bg-slate-50/80 dark:bg-slate-800/50 rounded-xl p-2.5 border border-slate-100 dark:border-slate-800">
                        <div className="min-h-[40px] flex items-center justify-between gap-3">
                          <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                            {isTogglingPublic && (
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-pink-600" />
                            )}
                            <span>{isPublic ? 'Công khai' : 'Bản nháp'}</span>
                          </span>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={isPublic}
                            aria-label="Chuyển trạng thái công khai"
                            disabled={isAnyToggling}
                            onClick={() => handleTogglePublic(ch)}
                            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:opacity-60 ${
                              isPublic ? 'bg-emerald-600' : 'bg-amber-400'
                            }`}
                          >
                            <span
                              className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                                isPublic ? 'translate-x-6' : 'translate-x-1'
                              }`}
                            />
                          </button>
                        </div>

                        <div className="min-h-[40px] flex items-center justify-between gap-3 border-t border-slate-200/70 dark:border-slate-700/60 pt-1.5">
                          <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 min-w-0">
                            {isTogglingSensitive && (
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-pink-600 shrink-0" />
                            )}
                            <span className="leading-snug">Chương có sử dụng từ ngữ nhạy cảm</span>
                          </span>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={isSensitive}
                            aria-label="Chương có sử dụng từ ngữ nhạy cảm"
                            disabled={isAnyToggling}
                            onClick={() => handleToggleSensitive(ch)}
                            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:opacity-60 ${
                              isSensitive ? 'bg-pink-600' : 'bg-slate-300 dark:bg-slate-600'
                            }`}
                          >
                            <span
                              className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                                isSensitive ? 'translate-x-6' : 'translate-x-1'
                              }`}
                            />
                          </button>
                        </div>
                      </div>

                      {/* Các nút hành động >= 44px */}
                      <div className="flex items-center gap-2 pt-0.5">
                        <button
                          type="button"
                          onClick={() => onViewChapter(novel, ch)}
                          className="flex-1 min-h-[44px] px-3 py-2 rounded-xl bg-pink-600 hover:bg-pink-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                        >
                          <Eye className="w-4 h-4 shrink-0" />
                          <span>Xem chương</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onEditChapter(novel, ch, chapters)}
                          className="min-h-[44px] px-3.5 py-2 rounded-xl bg-pink-50 hover:bg-pink-100 text-pink-800 border border-pink-200 text-xs font-bold flex items-center justify-center gap-1 cursor-pointer shrink-0 whitespace-nowrap"
                        >
                          <Edit3 className="w-4 h-4 shrink-0" />
                          <span>Sửa</span>
                        </button>
                        {isConfirmingDel ? (
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={isDeleting}
                              onClick={() => handleConfirmDelete(ch)}
                              className="min-h-[44px] px-3 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                            >
                              {isDeleting ? 'Đang xóa...' : 'Xác nhận'}
                            </button>
                            <button
                              type="button"
                              disabled={isDeleting}
                              onClick={() => setConfirmDeleteKey(null)}
                              className="min-h-[44px] px-3 py-2 rounded-xl bg-slate-200 text-slate-800 text-xs font-semibold cursor-pointer whitespace-nowrap"
                            >
                              Hủy
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteKey(rowKey)}
                            className="min-h-[44px] px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold flex items-center justify-center gap-1 cursor-pointer shrink-0 whitespace-nowrap"
                          >
                            <Trash2 className="w-4 h-4 shrink-0" />
                            <span>Xóa</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Thanh phân trang 25 chương/trang */}
              {totalPages > 1 && (
                <div className="px-3.5 sm:px-5 py-3.5 bg-slate-50/70 dark:bg-slate-800/40 border-t border-pink-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={currentPage <= 1}
                    onClick={() => {
                      setCurrentPage((p) => Math.max(1, p - 1));
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="min-h-[44px] px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-pink-400 hover:text-pink-600 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1 cursor-pointer transition"
                  >
                    <ChevronLeft className="w-4 h-4" />
                    <span>Trang trước</span>
                  </button>

                  <div className="flex flex-wrap items-center justify-center gap-1">
                    {paginationItems.map((item, idx) =>
                      item === 'ellipsis' ? (
                        <span
                          key={`el-${idx}`}
                          className="px-2 text-xs text-slate-400 select-none"
                        >
                          ...
                        </span>
                      ) : (
                        <button
                          key={item}
                          type="button"
                          onClick={() => {
                            setCurrentPage(item);
                            window.scrollTo({ top: 0, behavior: 'smooth' });
                          }}
                          className={`min-w-[38px] min-h-[38px] px-2 rounded-xl text-xs font-bold transition cursor-pointer tabular-nums ${
                            currentPage === item
                              ? 'bg-pink-600 text-white shadow-sm'
                              : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:border-pink-400 hover:text-pink-600'
                          }`}
                        >
                          {item}
                        </button>
                      )
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={currentPage >= totalPages}
                    onClick={() => {
                      setCurrentPage((p) => Math.min(totalPages, p + 1));
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="min-h-[44px] px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-pink-400 hover:text-pink-600 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1 cursor-pointer transition"
                  >
                    <span>Trang sau</span>
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default AuthorChapterListPage;
