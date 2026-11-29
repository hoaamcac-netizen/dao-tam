import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Chapter, Novel } from '../types';
import {
  fetchChaptersForNovel,
  fetchFullChapterContent,
  patchAuthorChapterFieldsSingleWrite,
} from '../firebase/services';
import { filterOutDummyChapters } from '../utils/rulesAndVoices';
import { readAuthorChaptersCache, writeAuthorChaptersCache } from '../utils/authorChapterCache';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  List,
  AlertTriangle,
  Save,
  Loader2,
  CheckCircle2,
} from 'lucide-react';

interface AuthorEditChapterPageProps {
  novel: Novel;
  chapter: Chapter;
  chaptersList?: Chapter[];
  onBackToList: () => void;
  onSelectChapterToEdit: (novel: Novel, chapter: Chapter, allChapters: Chapter[]) => void;
  onChapterSaved?: (novelId: string, updatedChapter: Chapter, allChapters: Chapter[]) => void;
}

export const AuthorEditChapterPage: React.FC<AuthorEditChapterPageProps> = ({
  novel,
  chapter,
  chaptersList,
  onBackToList,
  onSelectChapterToEdit,
  onChapterSaved,
}) => {
  const [allChapters, setAllChapters] = useState<Chapter[]>(() => {
    const cached = readAuthorChaptersCache(novel.id);
    const src =
      Array.isArray(chaptersList) && chaptersList.length > 0
        ? chaptersList
        : cached && cached.length > 0
        ? cached
        : Array.isArray(novel?.chapters)
        ? novel.chapters
        : [];
    return filterOutDummyChapters(src).sort((a, b) => Number(a.number) - Number(b.number));
  });

  const [titleInput, setTitleInput] = useState<string>(chapter.title || `Chương ${chapter.number}`);
  const [contentInput, setContentInput] = useState<string>(chapter.content || '');
  const [isSensitive, setIsSensitive] = useState<boolean>(Boolean(chapter.isSensitive));
  const [isPublic, setIsPublic] = useState<boolean>(!Boolean(chapter.isDraft || chapter.isHidden));

  const initialSnapshotRef = useRef<{
    title: string;
    content: string;
    isSensitive: boolean;
    isPublic: boolean;
  }>({
    title: (chapter.title || `Chương ${chapter.number}`).trim(),
    content: chapter.content || '',
    isSensitive: Boolean(chapter.isSensitive),
    isPublic: !Boolean(chapter.isDraft || chapter.isHidden),
  });
  const savingRef = useRef<boolean>(false);

  const [isLoadingContent, setIsLoadingContent] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Chỉ tải từ Firebase khi danh sách chương chưa có trong props, cache hoặc novel.chapters
  useEffect(() => {
    if (allChapters.length <= 1) {
      const cached = readAuthorChaptersCache(novel.id);
      if (cached && cached.length > 1) {
        setAllChapters(cached);
        return;
      }
      let cancelled = false;
      fetchChaptersForNovel(novel.id)
        .then((fetched) => {
          if (cancelled || !Array.isArray(fetched) || fetched.length === 0) return;
          const cleaned = filterOutDummyChapters(fetched).sort(
            (a, b) => Number(a.number) - Number(b.number)
          );
          setAllChapters(cleaned);
          writeAuthorChaptersCache(novel.id, cleaned);
        })
        .catch(() => {});
      return () => {
        cancelled = true;
      };
    }
  }, [novel.id, allChapters.length]);

  // Nạp lại form + tải nội dung đầy đủ mỗi khi chuyển chương
  useEffect(() => {
    let cancelled = false;
    const initTitle = chapter.title || `Chương ${chapter.number}`;
    const initContent = chapter.content || '';
    const initSensitive = Boolean(chapter.isSensitive);
    const initPublic = !Boolean(chapter.isDraft || chapter.isHidden);

    setTitleInput(initTitle);
    setContentInput(initContent);
    setIsSensitive(initSensitive);
    setIsPublic(initPublic);
    setFeedback(null);

    initialSnapshotRef.current = {
      title: initTitle.trim(),
      content: initContent,
      isSensitive: initSensitive,
      isPublic: initPublic,
    };

    if (!chapter.content || !chapter.content.trim()) {
      setIsLoadingContent(true);
      fetchFullChapterContent(novel.id, chapter.id, chapter.number, novel.updatedAt)
        .then((res) => {
          if (cancelled) return;
          if (res?.content) {
            setContentInput(res.content);
            initialSnapshotRef.current.content = res.content;
          }
        })
        .catch((err) => {
          console.warn('[AuthorEditChapterPage] Lỗi tải nội dung chương:', err);
        })
        .finally(() => {
          if (!cancelled) setIsLoadingContent(false);
        });
    } else {
      setIsLoadingContent(false);
    }

    return () => {
      cancelled = true;
    };
  }, [novel.id, novel.updatedAt, chapter.id, chapter.number]);

  const sortedChapters = useMemo(
    () =>
      filterOutDummyChapters(allChapters).sort((a, b) => Number(a.number) - Number(b.number)),
    [allChapters]
  );

  const currentIdx = sortedChapters.findIndex(
    (c) => Number(c.number) === Number(chapter.number) || c.id === chapter.id
  );
  const prevChapter = currentIdx > 0 ? sortedChapters[currentIdx - 1] : null;
  const nextChapter =
    currentIdx >= 0 && currentIdx < sortedChapters.length - 1
      ? sortedChapters[currentIdx + 1]
      : null;

  // Đếm Paragraphs & Words realtime
  const { paragraphCount, wordCount } = useMemo(() => {
    const trimmed = contentInput.trim();
    if (!trimmed) return { paragraphCount: 0, wordCount: 0 };
    const paragraphs = trimmed
      .split(/\r?\n+/)
      .map((line) => line.trim())
      .filter(Boolean).length;
    const words = trimmed.split(/\s+/).filter(Boolean).length;
    return { paragraphCount: paragraphs, wordCount: words };
  }, [contentInput]);

  // Tối ưu 1 Write: Chỉ gửi đúng 1 lệnh cập nhật cho các trường thay đổi, cập nhật state + cache ngay và khóa nút chống bấm đúp
  const handleSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (savingRef.current || isSaving) return;

    const cleanTitle = titleInput.trim() || `Chương ${chapter.number}`;
    const snap = initialSnapshotRef.current;
    const changedFields: Record<string, any> = {};

    if (cleanTitle !== snap.title) {
      changedFields.title = cleanTitle;
    }
    if (contentInput !== snap.content) {
      changedFields.content = contentInput;
      changedFields.wordCount = wordCount;
    }
    if (isSensitive !== snap.isSensitive) {
      changedFields.isSensitive = isSensitive;
    }
    if (isPublic !== snap.isPublic) {
      changedFields.isDraft = !isPublic;
      changedFields.isHidden = !isPublic;
    }

    const updatedChapter: Chapter = {
      ...chapter,
      title: cleanTitle,
      content: contentInput,
      wordCount,
      isSensitive,
      isDraft: !isPublic,
      isHidden: !isPublic,
    };

    const nextChaptersList =
      sortedChapters.length > 0
        ? sortedChapters.map((c) =>
            Number(c.number) === Number(chapter.number) ? updatedChapter : c
          )
        : [updatedChapter];

    if (Object.keys(changedFields).length === 0) {
      setFeedback({
        type: 'success',
        text: `Không có thay đổi mới — "${cleanTitle}" đã được cập nhật.`,
      });
      return;
    }

    savingRef.current = true;
    setIsSaving(true);
    setFeedback(null);
    try {
      await patchAuthorChapterFieldsSingleWrite(
        novel.id,
        Number(chapter.number),
        chapter.id,
        changedFields
      );

      initialSnapshotRef.current = {
        title: cleanTitle,
        content: contentInput,
        isSensitive,
        isPublic,
      };
      setAllChapters(nextChaptersList);
      writeAuthorChaptersCache(novel.id, nextChaptersList);
      onChapterSaved?.(novel.id, updatedChapter, nextChaptersList);
      setFeedback({
        type: 'success',
        text: `Đã lưu thành công "${cleanTitle}" (${wordCount.toLocaleString('vi-VN')} từ).`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: `Không thể lưu chương: ${err?.message || 'Vui lòng kiểm tra kết nối mạng và thử lại.'}`,
      });
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  };

  return (
    <div className="min-h-[80vh] bg-slate-50 dark:bg-[#09090d] pb-16 overflow-x-hidden">
      <div className="max-w-5xl mx-auto px-3 sm:px-6 py-4 sm:py-6 space-y-4">
        {/* Nút màu hồng đậm "Trở về danh sách chương" */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3">
          <button
            type="button"
            onClick={onBackToList}
            className="w-full sm:w-auto min-h-[44px] px-4 sm:px-5 py-2.5 rounded-xl bg-pink-600 hover:bg-pink-700 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 shadow-md shadow-pink-600/20 transition cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span>Trở về danh sách chương</span>
          </button>

          <div className="text-xs sm:text-sm font-semibold text-slate-600 dark:text-slate-300 truncate max-w-full">
            {novel.title} • <span className="text-pink-600 dark:text-pink-400 font-bold">Chương {chapter.number}</span>
          </div>
        </div>

        {/* Hộp cảnh báo quy định nền vàng (cấm xóa chương để đăng lại) */}
        <div className="p-3.5 sm:p-4 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 flex items-start gap-2.5 sm:gap-3 shadow-2xs">
          <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
          <div className="text-xs sm:text-sm leading-relaxed min-w-0">
            <p className="font-bold text-amber-950">Lưu ý quy định đăng tải:</p>
            <p className="mt-0.5 text-amber-900">
              Tuyệt đối <strong>không xóa chương đã đăng để đăng lại</strong> nhằm mục đích đẩy top, gian lận lượt đọc hoặc làm sai lệch thông báo. Nếu phát hiện vi phạm, BQT có quyền khóa truyện hoặc khóa tài khoản vĩnh viễn.
            </p>
          </div>
        </div>

        {/* Thanh điều hướng nhanh: Chương trước | Danh sách | Chương sau (vừa khít điện thoại hẹp) */}
        <div className="grid grid-cols-3 gap-1.5 sm:gap-3 bg-white dark:bg-slate-900 p-2 sm:p-2.5 rounded-2xl border border-pink-100 dark:border-slate-800 shadow-2xs">
          <button
            type="button"
            disabled={!prevChapter}
            onClick={() => prevChapter && onSelectChapterToEdit(novel, prevChapter, sortedChapters)}
            className="min-h-[44px] px-1.5 sm:px-3 py-2 rounded-xl bg-slate-100 hover:bg-pink-50 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 hover:text-pink-700 border border-slate-200 dark:border-slate-700 text-[11px] sm:text-sm font-bold flex items-center justify-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer whitespace-nowrap"
          >
            <ChevronLeft className="w-4 h-4 shrink-0" />
            <span>Chương trước</span>
          </button>

          <button
            type="button"
            onClick={onBackToList}
            className="min-h-[44px] px-1.5 sm:px-3 py-2 rounded-xl bg-pink-50 hover:bg-pink-100 dark:bg-slate-800 dark:hover:bg-slate-700 text-pink-800 dark:text-pink-300 border border-pink-200 dark:border-slate-700 text-[11px] sm:text-sm font-bold flex items-center justify-center gap-1 transition cursor-pointer whitespace-nowrap"
          >
            <List className="w-4 h-4 shrink-0" />
            <span>Danh sách</span>
          </button>

          <button
            type="button"
            disabled={!nextChapter}
            onClick={() => nextChapter && onSelectChapterToEdit(novel, nextChapter, sortedChapters)}
            className="min-h-[44px] px-1.5 sm:px-3 py-2 rounded-xl bg-slate-100 hover:bg-pink-50 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 hover:text-pink-700 border border-slate-200 dark:border-slate-700 text-[11px] sm:text-sm font-bold flex items-center justify-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer whitespace-nowrap"
          >
            <span>Chương sau</span>
            <ChevronRight className="w-4 h-4 shrink-0" />
          </button>
        </div>

        {feedback && (
          <div
            className={`px-4 py-3 rounded-xl text-xs sm:text-sm font-semibold border flex items-center gap-2 ${
              feedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-amber-50 border-amber-300 text-amber-950'
            }`}
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span className="min-w-0 break-words">{feedback.text}</span>
          </div>
        )}

        {/* Form chỉnh sửa chương (KHÔNG có Khuyến Nghị, tối ưu iOS Safari & Android) */}
        <form
          onSubmit={handleSave}
          className="bg-white dark:bg-slate-900 rounded-2xl border border-pink-100 dark:border-slate-800 p-3.5 sm:p-6 shadow-xs space-y-4 sm:space-y-5"
        >
          {/* Tên Chapter (text-[16px] trên mobile để chống auto-zoom Safari iOS) */}
          <div className="space-y-1.5">
            <label
              htmlFor="author-edit-chapter-title"
              className="block text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-200"
            >
              Tên Chapter
            </label>
            <input
              id="author-edit-chapter-title"
              type="text"
              value={titleInput}
              onChange={(e) => setTitleInput(e.target.value)}
              placeholder={`Chương ${chapter.number}: Nhập tiêu đề chương...`}
              required
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-[16px] sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:border-pink-500 focus:bg-white dark:focus:bg-slate-800 transition"
            />
          </div>

          {/* Nội dung chương + bộ đếm Paragraphs & Words ở góc dưới phải */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="author-edit-chapter-content"
                className="block text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-200"
              >
                Nội dung chương
              </label>
              {isLoadingContent && (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-pink-600">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Đang tải nội dung...
                </span>
              )}
            </div>

            <div className="relative">
              <textarea
                id="author-edit-chapter-content"
                value={contentInput}
                onChange={(e) => setContentInput(e.target.value)}
                rows={16}
                placeholder="Nhập hoặc chỉnh sửa nội dung chương tại đây..."
                className="w-full min-h-[340px] sm:min-h-[460px] px-3.5 sm:px-4 pt-3.5 pb-12 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-[16px] sm:text-base leading-relaxed text-slate-900 dark:text-slate-100 focus:outline-none focus:border-pink-500 focus:bg-white dark:focus:bg-slate-800 transition resize-y"
              />
              <div className="pointer-events-none absolute bottom-2.5 right-3 max-w-[calc(100%-1.5rem)] truncate px-2.5 py-1 rounded-lg bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-600 dark:text-slate-300 shadow-2xs tabular-nums">
                Paragraphs: {paragraphCount.toLocaleString('vi-VN')} • Words: {wordCount.toLocaleString('vi-VN')}
              </div>
            </div>
          </div>

          {/* 2 công tắc: "Chương có sử dụng từ ngữ nhạy cảm" và "Công khai" */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <label className="min-h-[56px] flex items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 cursor-pointer select-none">
              <span className="text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-200 min-w-0 flex-1">
                Chương có sử dụng từ ngữ nhạy cảm
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={isSensitive}
                onClick={() => setIsSensitive((v) => !v)}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                  isSensitive ? 'bg-pink-600' : 'bg-slate-300 dark:bg-slate-600'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                    isSensitive ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </label>

            <label className="min-h-[56px] flex items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 cursor-pointer select-none">
              <div className="min-w-0 flex-1">
                <span className="text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-200 block">
                  Công khai
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  {isPublic ? 'Đang hiển thị cho độc giả' : 'Đang lưu ở trạng thái Bản nháp'}
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={isPublic}
                onClick={() => setIsPublic((v) => !v)}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                  isPublic ? 'bg-pink-600' : 'bg-slate-300 dark:bg-slate-600'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                    isPublic ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </label>
          </div>

          {/* Nút "Lưu" màu hồng đậm kéo dài hết chiều ngang */}
          <button
            type="submit"
            disabled={isSaving}
            className="w-full min-h-[48px] px-6 py-3 rounded-xl bg-pink-600 hover:bg-pink-700 active:scale-[0.995] text-white text-sm sm:text-base font-black flex items-center justify-center gap-2 shadow-lg shadow-pink-600/25 disabled:opacity-60 disabled:cursor-not-allowed transition cursor-pointer"
          >
            {isSaving ? (
              <>
                <Loader2 className="w-5 h-5 animate-spin shrink-0" />
                <span>Đang lưu chương...</span>
              </>
            ) : (
              <>
                <Save className="w-5 h-5 shrink-0" />
                <span>Lưu</span>
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
};

export default AuthorEditChapterPage;
