import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { Novel, Chapter, UserProfile } from '../types';
import {
  ArrowLeft,
  Home,
  Youtube,
  ExternalLink,
  Headphones,
  Lock,
  Unlock,
  Sun,
  Moon,
  Sparkles,
  Info,
  CheckCircle2,
  ListVideo,
  Play,
  BookOpen,
} from 'lucide-react';
import {
  buildYouTubeEmbedUrl,
  buildYouTubeShareUrl,
  resolveNovelYouTubeEpisodes,
} from '../utils/youtube';
import {
  formatXu,
  filterOutDummyChapters,
  isUserOwnerOrAdmin,
} from '../utils/rulesAndVoices';
import { checkIsAdmin } from '../firebase/config';
import { getDisplayAuthor } from '../utils/displayAuthor';

interface NovelYouTubePageProps {
  novel: Novel;
  user: UserProfile;
  onBackToNovel: () => void;
  onHomeClick?: () => void;
  onOpenVipPurchase: (
    novel: Novel,
    chapter: Chapter,
    mode?: 'all' | 'full_book_only' | 'chapter_only'
  ) => void;
}

interface WakeLockSentinelLike {
  released: boolean;
  release: () => Promise<void>;
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
}

export const NovelYouTubePage: React.FC<NovelYouTubePageProps> = ({
  novel,
  user,
  onBackToNovel,
  onHomeClick,
  onOpenVipPurchase,
}) => {
  const episodes = useMemo(() => resolveNovelYouTubeEpisodes(novel), [novel]);
  const [selectedIndex, setSelectedIndex] = useState(0);

  const episodesKey = episodes.map((e) => e.videoId).join('|');
  useEffect(() => {
    setSelectedIndex(0);
  }, [novel.id, episodesKey]);

  const safeIndex =
    selectedIndex >= 0 && selectedIndex < episodes.length ? selectedIndex : 0;
  const activeEpisode = episodes[safeIndex];
  const activeVideoId = activeEpisode?.videoId || '';

  // Tính quyền mở khóa VIP dựa hoàn toàn trên state hiện có (0 lượt đọc Firebase thêm)
  const isOwnerOrAdmin = isUserOwnerOrAdmin(user, novel);
  const isFullBookUnlocked = Boolean((user?.unlockedFullBooks || []).includes(novel?.id));
  const unlockedChapterIds = Array.isArray(user?.unlockedChapters?.[novel?.id])
    ? user.unlockedChapters[novel.id]
    : [];
  const isYoutubeVipLocked = Boolean(novel.isYoutubeVipLocked);
  const canWatchLockedVideo =
    !isYoutubeVipLocked ||
    isOwnerOrAdmin ||
    isFullBookUnlocked ||
    unlockedChapterIds.length > 0;
  const isPlayable = !isYoutubeVipLocked || canWatchLockedVideo;

  const cleanChapters = useMemo(
    () => filterOutDummyChapters(Array.isArray(novel.chapters) ? novel.chapters : []),
    [novel.chapters]
  );
  const firstChapter = cleanChapters[0] || {
    id: `${novel.id}-c1`,
    number: 1,
    title: 'Trọn bộ',
    slug: 'chuong-1',
    content: '',
    isVip: true,
    priceXu: novel.fullBookDiscountPriceXu || novel.fullBookPriceXu || 0,
  };

  const isFull = novel.status === 'Hoàn thành' || novel.status === 'Full';
  const listedPrice =
    novel.fullBookPriceXu && novel.fullBookPriceXu > 0
      ? novel.fullBookPriceXu
      : Math.round(
          cleanChapters
            .filter((c) => c.isVip)
            .reduce((sum, c) => sum + (c.priceXu || 0), 0) * 100
        ) / 100;
  const effectiveUnlockPrice =
    isFull &&
    novel.fullBookDiscountPriceXu &&
    novel.fullBookDiscountPriceXu > 0 &&
    (!listedPrice || novel.fullBookDiscountPriceXu < listedPrice)
      ? novel.fullBookDiscountPriceXu
      : listedPrice;

  // Screen Wake Lock (Giữ sáng màn hình khi nghe)
  const [keepScreenAwake, setKeepScreenAwake] = useState(false);
  const [wakeLockNote, setWakeLockNote] = useState<string | null>(null);
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);
  const wantWakeLockRef = useRef(false);

  const releaseWakeLock = useCallback(async () => {
    wantWakeLockRef.current = false;
    const current = wakeLockRef.current;
    wakeLockRef.current = null;
    if (current && !current.released) {
      try {
        await current.release();
      } catch {}
    }
    setKeepScreenAwake(false);
  }, []);

  const acquireWakeLock = useCallback(async () => {
    if (typeof navigator === 'undefined' || !('wakeLock' in navigator)) {
      setKeepScreenAwake(false);
      wantWakeLockRef.current = false;
      setWakeLockNote(
        'Trình duyệt này chưa hỗ trợ Giữ sáng màn hình tự động (bạn có thể tăng thời gian chờ khóa màn hình trong Cài đặt).'
      );
      return;
    }

    try {
      const sentinel = (await (navigator as any).wakeLock.request(
        'screen'
      )) as WakeLockSentinelLike;
      wakeLockRef.current = sentinel;
      wantWakeLockRef.current = true;
      setKeepScreenAwake(true);
      setWakeLockNote(null);

      sentinel.addEventListener?.('release', () => {
        if (!wantWakeLockRef.current) {
          setKeepScreenAwake(false);
        }
      });
    } catch {
      setKeepScreenAwake(false);
      wantWakeLockRef.current = false;
      setWakeLockNote(
        'Không thể bật Giữ sáng màn hình lúc này. Hãy chạm lại nút khi đang mở trang.'
      );
    }
  }, []);

  const handleToggleWakeLock = async () => {
    if (keepScreenAwake || wantWakeLockRef.current) {
      setWakeLockNote(null);
      await releaseWakeLock();
    } else {
      await acquireWakeLock();
    }
  };

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (
        document.visibilityState === 'visible' &&
        wantWakeLockRef.current &&
        (!wakeLockRef.current || wakeLockRef.current.released)
      ) {
        acquireWakeLock();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      releaseWakeLock();
    };
  }, [acquireWakeLock, releaseWakeLock]);

  return (
    <div className="w-full min-h-[85vh] bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 pb-20 overflow-x-clip animate-in fade-in duration-200">
      {/* 1. Thanh điều hướng trên cùng (không dùng sticky che nội dung) */}
      <div className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-3.5 sm:px-6 lg:px-8 py-4 shadow-2xs">
        <div className="max-w-5xl mx-auto space-y-3">
          {/* Breadcrumbs */}
          <nav
            aria-label="Điều hướng"
            className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs sm:text-sm font-semibold text-slate-600 dark:text-slate-300"
          >
            <button
              type="button"
              onClick={onHomeClick || onBackToNovel}
              className="inline-flex items-center gap-1 hover:text-pink-600 dark:hover:text-pink-400 transition cursor-pointer"
            >
              <Home className="w-3.5 h-3.5 text-pink-600 dark:text-pink-400 shrink-0" />
              <span>Trang chủ</span>
            </button>
            <span className="text-slate-400">&rsaquo;</span>
            <button
              type="button"
              onClick={onBackToNovel}
              className="hover:text-pink-600 dark:hover:text-pink-400 transition cursor-pointer truncate max-w-[180px] sm:max-w-xs"
            >
              {novel.title}
            </button>
            <span className="text-slate-400">&rsaquo;</span>
            <span className="text-pink-600 dark:text-pink-400 font-bold">
              Nghe YouTube
            </span>
          </nav>

          {/* Back button + Novel title + Status */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start sm:items-center gap-3 min-w-0">
              {novel.coverImage ? (
                <img
                  src={novel.coverImage}
                  alt={novel.title}
                  referrerPolicy="no-referrer"
                  className="w-11 h-15 object-cover rounded-lg border border-slate-200 dark:border-slate-700 shadow-xs shrink-0"
                />
              ) : (
                <div className="w-11 h-15 rounded-lg border border-slate-200 dark:border-slate-700 bg-pink-50 dark:bg-slate-800 flex items-center justify-center shrink-0">
                  <BookOpen className="w-5 h-5 text-pink-600 dark:text-pink-400" />
                </div>
              )}

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 mb-1">
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-rose-600 !text-white text-[11px] font-extrabold shadow-2xs">
                    <Youtube className="w-3.5 h-3.5 !text-white shrink-0" />
                    <span className="!text-white">Audio / Video YouTube</span>
                  </span>

                  {!isYoutubeVipLocked ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-emerald-600 !text-white text-[11px] font-extrabold">
                      <Headphones className="w-3 h-3 !text-white shrink-0" />
                      <span className="!text-white">Miễn phí · {episodes.length} tập</span>
                    </span>
                  ) : canWatchLockedVideo ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-amber-400 !text-slate-950 text-[11px] font-extrabold">
                      <Unlock className="w-3 h-3 shrink-0" />
                      <span>VIP đã mở · {episodes.length} tập</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-slate-800 !text-white text-[11px] font-extrabold">
                      <Lock className="w-3 h-3 !text-white shrink-0" />
                      <span className="!text-white">VIP · {episodes.length} tập</span>
                    </span>
                  )}
                </div>

                <h1 className="text-base sm:text-xl font-black text-slate-900 dark:text-white leading-snug break-words">
                  {novel.title}
                </h1>
                <p className="text-xs text-slate-500 dark:text-slate-300 mt-0.5">
                  Tác giả: <strong className="text-slate-800 dark:text-white">{getDisplayAuthor(novel.author, checkIsAdmin(user?.email))}</strong>
                  {activeEpisode && (
                    <>
                      {' · '}Đang chọn:{' '}
                      <strong className="text-pink-600 dark:text-pink-400">
                        {activeEpisode.title}
                      </strong>
                    </>
                  )}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onBackToNovel}
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white font-bold text-xs sm:text-sm inline-flex items-center justify-center gap-2 transition cursor-pointer shrink-0 self-start sm:self-center whitespace-nowrap"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span>Quay lại trang truyện</span>
            </button>
          </div>
        </div>
      </div>

      {/* 2. Nội dung chính: Khung video 16:9 gọn vừa + Danh sách FULL các tập + Giữ sáng màn hình */}
      <div className="max-w-5xl mx-auto px-3.5 sm:px-6 lg:px-8 pt-5 sm:pt-7 space-y-6">
        {episodes.length === 0 ? (
          <div className="max-w-3xl mx-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center space-y-3 shadow-xs">
            <Youtube className="w-10 h-10 text-rose-500 mx-auto" />
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
              Truyện chưa có tập YouTube nào
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-300">
              Tác phẩm này hiện chưa được cập nhật liên kết video YouTube.
            </p>
            <button
              type="button"
              onClick={onBackToNovel}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-pink-600 hover:bg-pink-700 !text-white font-bold text-xs sm:text-sm inline-flex items-center gap-2 cursor-pointer transition"
            >
              <ArrowLeft className="w-4 h-4 !text-white" />
              <span className="!text-white">Quay lại trang truyện</span>
            </button>
          </div>
        ) : (
          <>
            {/* Khung phát Video 16:9 giới hạn max-w-3xl mx-auto trên PC, vừa khít trên Mobile */}
            <div className="max-w-3xl mx-auto space-y-3">
              {isPlayable && activeVideoId ? (
                <>
                  <div className="relative w-full aspect-video rounded-2xl overflow-hidden bg-slate-950 border border-slate-200 dark:border-slate-700 shadow-lg">
                    <iframe
                      key={`${activeVideoId}-${safeIndex}`}
                      src={buildYouTubeEmbedUrl(activeVideoId)}
                      title={`Audio YouTube - ${novel.title} - ${activeEpisode.title}`}
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                      allowFullScreen
                      referrerPolicy="strict-origin-when-cross-origin"
                      className="absolute inset-0 w-full h-full border-0"
                    />
                  </div>

                  {/* Thanh trạng thái tập đang phát + nút Mở trực tiếp trên YouTube */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl px-4 py-3 shadow-2xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-pink-600 !text-white text-xs font-extrabold shrink-0">
                        <Play className="w-3.5 h-3.5 fill-current !text-white" />
                        <span className="!text-white">Đang phát</span>
                      </span>
                      <span className="text-sm font-bold text-slate-900 dark:text-white truncate">
                        {activeEpisode.title} ({safeIndex + 1}/{episodes.length})
                      </span>
                    </div>

                    <a
                      href={buildYouTubeShareUrl(activeVideoId)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[44px] px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 !text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition shrink-0 shadow-2xs"
                    >
                      <Youtube className="w-4 h-4 !text-white shrink-0" />
                      <span className="!text-white">Mở trên YouTube</span>
                      <ExternalLink className="w-3.5 h-3.5 !text-white shrink-0" />
                    </a>
                  </div>
                </>
              ) : (
                <div className="w-full rounded-2xl bg-gradient-to-br from-slate-900 via-slate-900 to-rose-950 border border-rose-500/40 p-6 sm:p-8 text-center text-white flex flex-col items-center justify-center gap-3.5 shadow-lg">
                  <div className="w-12 h-12 rounded-2xl bg-rose-500/20 border border-rose-400/40 flex items-center justify-center text-rose-300">
                    <Lock className="w-6 h-6" />
                  </div>
                  <div className="space-y-1.5 max-w-md">
                    <h2 className="text-base sm:text-lg font-extrabold !text-white">
                      Audio YouTube đang khóa VIP
                    </h2>
                    <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
                      Tác giả / Quản trị viên đã bật khóa VIP cho phần Audio YouTube của truyện này. Hãy mở khóa truyện để nghe trọn bộ {episodes.length} tập ngay.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenVipPurchase(novel, firstChapter, 'full_book_only')}
                    className="min-h-[44px] px-5 py-2.5 rounded-xl bg-gradient-to-r from-pink-600 to-rose-500 hover:from-pink-500 hover:to-rose-400 !text-white font-extrabold text-xs sm:text-sm inline-flex items-center justify-center gap-2 shadow-lg cursor-pointer transition"
                  >
                    <Sparkles className="w-4 h-4 !text-white shrink-0" />
                    <span className="!text-white">
                      {effectiveUnlockPrice > 0
                        ? `Mở khóa trọn bộ — ${formatXu(effectiveUnlockPrice)} XU`
                        : 'Mở khóa VIP để nghe Audio'}
                    </span>
                  </button>
                </div>
              )}

              {/* Wake lock + Mẹo nghe tắt màn hình (gọn bên dưới khung video) */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 sm:p-3.5 shadow-2xs">
                <button
                  type="button"
                  onClick={handleToggleWakeLock}
                  className={`min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 transition cursor-pointer border shrink-0 ${
                    keepScreenAwake
                      ? 'bg-amber-400 border-amber-500 !text-slate-950 shadow-2xs'
                      : 'bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-900 dark:bg-slate-800 dark:hover:bg-slate-700 dark:border-slate-700 dark:text-white'
                  }`}
                >
                  {keepScreenAwake ? (
                    <>
                      <Sun className="w-4 h-4 shrink-0" />
                      <span>Đang giữ sáng màn hình khi nghe</span>
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                    </>
                  ) : (
                    <>
                      <Moon className="w-4 h-4 shrink-0" />
                      <span>Giữ sáng màn hình khi nghe</span>
                    </>
                  )}
                </button>

                <div className="flex items-start gap-2 text-[11.5px] sm:text-xs text-slate-700 dark:text-slate-200 leading-relaxed bg-slate-50 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700 rounded-xl px-3 py-2">
                  <Info className="w-4 h-4 text-pink-600 dark:text-pink-400 shrink-0 mt-0.5" />
                  <span>
                    Mẹo nghe tắt màn hình: Dùng trình duyệt{' '}
                    <strong className="text-slate-900 dark:text-white">Cốc Cốc</strong> hoặc{' '}
                    <strong className="text-slate-900 dark:text-white">Brave</strong> để phát Audio nền khi khóa máy.
                  </span>
                </div>
              </div>

              {wakeLockNote && (
                <div className="light-yellow-notice text-xs text-amber-900 dark:text-amber-900 bg-amber-100 dark:bg-amber-100 border border-amber-300 rounded-xl px-3.5 py-2.5 font-medium">
                  {wakeLockNote}
                </div>
              )}
            </div>

            {/* Danh sách FULL tất cả các tập YouTube */}
            <section
              aria-label="Danh sách tất cả các tập YouTube"
              className="max-w-3xl mx-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-2xs space-y-3.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-slate-800">
                <h2 className="text-sm sm:text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                  <ListVideo className="w-5 h-5 text-pink-600 dark:text-pink-400 shrink-0" />
                  <span>Danh sách đầy đủ ({episodes.length} tập)</span>
                </h2>
                {activeEpisode && (
                  <span className="text-xs font-bold text-pink-600 dark:text-pink-400">
                    Đang chọn: {activeEpisode.title}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {episodes.map((ep, idx) => {
                  const isActive = idx === safeIndex;
                  const shareUrl = buildYouTubeShareUrl(ep.videoId);
                  return (
                    <div
                      key={`${ep.videoId}-${idx}`}
                      className={`flex items-stretch gap-2 p-1.5 rounded-xl border transition-colors ${
                        isActive
                          ? 'bg-pink-600/10 dark:bg-pink-950/40 border-pink-500'
                          : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedIndex(idx);
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                        aria-pressed={isActive}
                        className={`min-h-[44px] flex-1 min-w-0 px-3 py-2 rounded-lg text-xs sm:text-sm flex items-center justify-between gap-2 transition-colors cursor-pointer touch-manipulation ${
                          isActive
                            ? 'bg-pink-600 hover:bg-pink-700 !text-white font-extrabold shadow-xs'
                            : 'bg-white hover:bg-slate-100 text-slate-900 border border-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-white dark:border-slate-600 font-bold'
                        }`}
                      >
                        <span className={`flex items-center gap-2 min-w-0 ${isActive ? '!text-white' : ''}`}>
                          <Play
                            className={`w-3.5 h-3.5 shrink-0 ${
                              isActive ? 'fill-current !text-white' : 'text-pink-600 dark:text-pink-400'
                            }`}
                          />
                          <span className={`truncate ${isActive ? '!text-white' : ''}`}>
                            {ep.title || `Tập ${idx + 1}`}
                          </span>
                        </span>
                        {isActive && (
                          <span className="text-[10px] font-black uppercase tracking-wide px-1.5 py-0.5 rounded bg-white/20 !text-white shrink-0">
                            Đang phát
                          </span>
                        )}
                      </button>

                      {isPlayable && (
                        <a
                          href={shareUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={`Mở ${ep.title || `Tập ${idx + 1}`} trên ứng dụng YouTube`}
                          aria-label={`Mở ${ep.title || `Tập ${idx + 1}`} trên YouTube`}
                          className="min-h-[44px] px-2.5 sm:px-3 py-2 rounded-lg bg-white hover:bg-rose-50 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-600 text-rose-600 dark:text-rose-400 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition shrink-0 touch-manipulation"
                        >
                          <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                          <span>Mở YouTube</span>
                        </a>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  );
};
