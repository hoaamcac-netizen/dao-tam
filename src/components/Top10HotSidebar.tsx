import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Crown, Eye, Flame } from 'lucide-react';
import {
  fetchTop10DailyHotNovelsFromFirestore,
  sortNovelsByDailyViewsDesc,
} from '../firebase/services';
import { getCachedTop10DailyHotIfFresh } from '../utils/safeStorage';
import { Novel } from '../types';
import { getNovelChapterStats, isNovelPubliclyVisible, isNovelScheduledInFuture } from '../utils/rulesAndVoices';

interface Top10HotSidebarProps {
  novels: Novel[];
  onSelectNovel: (novel: Novel) => void;
  onSelectCreator?: (creatorName: string) => void;
}

function formatDailyViews(count?: number): string {
  const num = Number(count ?? 0);
  if (num >= 1000) {
    return `${(num / 1000).toFixed(1)}k`;
  }
  return num.toLocaleString('vi-VN');
}

export const Top10HotSidebar: React.FC<Top10HotSidebarProps> = ({
  novels,
  onSelectNovel,
}) => {
  const [dailyTopFromDb, setDailyTopFromDb] = useState<Novel[]>(() => {
    const cached = getCachedTop10DailyHotIfFresh();
    return Array.isArray(cached) ? cached : [];
  });
  const isFetchingTop10Ref = useRef<boolean>(false);

  // Tối ưu 0 Reads: Nếu danh sách novels trang chủ đã có sẵn thì tự trích xuất Top 10 từ RAM, chỉ gọi getDocs 1 lần khi chưa có dữ liệu
  useEffect(() => {
    if (Array.isArray(novels) && novels.length > 0) return;
    if (dailyTopFromDb.length > 0 || isFetchingTop10Ref.current) return;
    isFetchingTop10Ref.current = true;

    let isMounted = true;
    fetchTop10DailyHotNovelsFromFirestore(false)
      .then((items) => {
        if (isMounted && Array.isArray(items) && items.length > 0) {
          setDailyTopFromDb(items);
        }
      })
      .catch((err) => {
        console.warn('[Top10HotSidebar] Lỗi tải Top 10 ngày:', err);
      })
      .finally(() => {
        isFetchingTop10Ref.current = false;
      });

    return () => {
      isMounted = false;
    };
  }, [novels.length, dailyTopFromDb.length]);

  const nowMs = useMemo(() => Date.now(), []);
  // Dùng chung 1 nguồn chuẩn (Firestore orderBy dailyViews desc) & đồng nhất thứ tự trên mọi tài khoản/thiết bị
  const top10 = useMemo(() => {
    const primarySource =
      Array.isArray(dailyTopFromDb) && dailyTopFromDb.length > 0
        ? dailyTopFromDb
        : Array.isArray(novels)
        ? novels
        : [];

    return sortNovelsByDailyViewsDesc(
      primarySource.filter((n) => n && n.isHidden !== true && !isNovelScheduledInFuture(n, nowMs) && isNovelPubliclyVisible(n, nowMs))
    ).slice(0, 10);
  }, [dailyTopFromDb, novels, nowMs]);

  return (
    <aside className="w-full lg:w-80 flex-shrink-0 bg-white dark:bg-slate-800 rounded-2xl p-3.5 sm:p-5 shadow-[0_4px_20px_-4px_rgba(0,0,0,0.05)] dark:shadow-lg dark:shadow-black/40 h-fit relative lg:sticky lg:top-24 transition-colors overflow-hidden">
      {/* Title - luôn gọn 1 hàng ngang duy nhất trên cả Mobile & Desktop */}
      <div className="flex items-center justify-between gap-2 flex-nowrap pb-3.5 mb-3.5 border-b border-slate-100 dark:border-slate-700/60">
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <div className="w-6 h-6 rounded-lg bg-blue-600 flex items-center justify-center text-white shadow-md shadow-blue-600/20 shrink-0">
            <Flame className="w-3.5 h-3.5 fill-white" />
          </div>
          <h3 className="text-[11px] sm:text-xs font-black text-[#91C9FF] title-ice-blue tracking-tight uppercase whitespace-nowrap truncate">
            Top 10 Hot Trong Ngày
          </h3>
        </div>
        <span className="badge-most-read light-pink-pill text-[9.5px] sm:text-[10px] leading-none text-black dark:text-black bg-pink-100 dark:bg-pink-100 px-2 py-1 rounded-full font-bold whitespace-nowrap shrink-0">
          Đọc nhiều nhất
        </span>
      </div>

      {/* List - tối ưu chạm mượt trên Safari iOS & Chrome Android */}
      {(top10?.length || 0) === 0 ? (
        <div className="py-6 text-center text-xs text-slate-400">
          Chưa có truyện nào trong bảng xếp hạng hôm nay.
        </div>
      ) : (
        <div className="space-y-2">
          {(top10 || []).map((novel, index) => {
            const rank = index + 1;
            const isTop1 = rank === 1;
            const isTop2 = rank === 2;
            const isTop3 = rank === 3;
            const { latestChapterTitle } = getNovelChapterStats(novel);
            const resolvedChapterName =
              (novel as any).latestChapterName ||
              (novel as any).latestChapter ||
              latestChapterTitle ||
              (novel.totalChapters ? `Chương ${novel.totalChapters}` : 'Chương 1');
            const dailyViewsCount = Number(novel.dailyViews ?? 0);

            return (
              <button
                type="button"
                key={novel.id}
                onClick={() => onSelectNovel(novel)}
                className="w-full text-left group min-h-[56px] p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/50 hover:bg-slate-100 dark:hover:bg-slate-700/50 active:scale-[0.99] transition-all flex items-center gap-3 cursor-pointer touch-manipulation select-none"
              >
                {/* Rank Badge */}
                <div
                  className={`w-6 h-6 rounded-lg flex items-center justify-center font-bold text-xs flex-shrink-0 ${
                    isTop1
                      ? 'bg-gradient-to-br from-amber-400 to-yellow-400 text-slate-950 shadow-xs'
                      : isTop2
                      ? 'bg-gradient-to-br from-slate-200 to-slate-400 text-slate-900'
                      : isTop3
                      ? 'bg-gradient-to-br from-cyan-500 to-blue-600 text-white'
                      : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {isTop1 ? <Crown className="w-3.5 h-3.5 fill-slate-950" /> : rank}
                </div>

                {/* Cover thumbnail */}
                <img
                  src={
                    novel.coverImage ||
                    'https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?auto=format&fit=crop&w=200&q=80'
                  }
                  alt={novel.title}
                  className="w-10 h-14 rounded-md object-cover flex-shrink-0 shadow-xs group-hover:scale-105 transition-transform"
                  loading="lazy"
                />

                {/* Title, Latest Chapter & Daily Views */}
                <div className="flex-1 min-w-0">
                  <h4 className="font-bold text-xs text-slate-900 dark:text-white group-hover:text-rose-600 dark:group-hover:text-pink-400 transition-colors line-clamp-1">
                    {novel.title}
                  </h4>
                  <div className="flex items-center justify-between gap-2 mt-1 text-[10px]">
                    <span
                      className="flex items-center gap-1 text-slate-600 dark:text-slate-300 font-medium truncate min-w-0"
                      title={resolvedChapterName}
                    >
                      <BookOpen className="w-2.5 h-2.5 text-pink-500 shrink-0" />
                      <span className="truncate">{resolvedChapterName}</span>
                    </span>
                    <span
                      className="flex items-center gap-0.5 text-rose-600 dark:text-pink-400 font-bold shrink-0 whitespace-nowrap"
                      title={`${dailyViewsCount.toLocaleString('vi-VN')} lượt xem hôm nay`}
                    >
                      <Eye className="w-2.5 h-2.5 shrink-0" />
                      <span>{formatDailyViews(dailyViewsCount)}</span>
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </aside>
  );
};

