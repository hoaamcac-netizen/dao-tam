import React, { useState, useMemo, useRef, useEffect } from 'react';
import { Novel, Chapter, ReadingProgress, UserProfile, DonationRecord } from '../types';
import { CommentsSection } from './CommentsSection';
import {
  fetchChaptersPageForNovel,
  fetchSingleChapterMetadata,
  fetchDonationsForNovel,
} from '../firebase/services';
import {
  filterOutDummyChapters,
  checkIsChapterUnlocked,
  canAccessChapterAudio,
  isChapterVip,
  getChapterPriceXu,
  formatXu,
  isUserOwnerOrAdmin,
  isChapterVisibleToReader,
  isChapterScheduledPending,
  getChapterPublishAt,
  formatScheduleShort,
  getNovelUploaderName,
  getNovelPublicVisibilityInfo,
  isNovelPubliclyVisible,
  calculateFullBookPricing,
} from '../utils/rulesAndVoices';
import { checkIsAdmin } from '../firebase/config';
import { getDisplayAuthor } from '../utils/displayAuthor';
import { safeSetItem } from '../utils/safeStorage';
import { useAudio } from '../contexts/AudioContext';
import { resolveNovelYouTubeEpisodes } from '../utils/youtube';
import { 
  BookOpen, 
  Heart, 
  ArrowLeft, 
  Search, 
  ArrowDownUp, 
  Eye, 
  EyeOff,
  Edit3,
  Trash2,
  AlertTriangle,
  Lock,
  Unlock,
  Coins,
  CheckCircle2,
  Sparkles,
  ShoppingBag,
  Flag,
  Flame,
  Share2,
  List,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  Tag,
  Clock,
  Compass,
  Check,
  Send,
  UserCheck,
  Headphones,
  Youtube
} from 'lucide-react';

interface NovelDetailProps {
  novel: Novel;
  allNovels?: Novel[];
  savedProgress?: ReadingProgress;
  isBookmarked: boolean;
  onToggleBookmark: (novelId: string) => void;
  onSelectChapter: (novel: Novel, chapter: Chapter, autoPlay?: boolean) => void;
  onOpenYouTubePage?: (novel: Novel) => void;
  onBack: () => void;
  user: UserProfile;
  onOpenVipPurchase: (novel: Novel, chapter: Chapter, mode?: 'all' | 'full_book_only' | 'chapter_only') => void;
  onOpenDonateNovel?: (novel: Novel) => void;
  onToggleHideNovel?: (novelId: string) => void;
  isTogglingHide?: boolean;
  onDeleteNovel?: (novelId: string) => void;
  onOpenEditNovel?: (novel: Novel) => void;
  onOpenBatchUpload?: (novel: Novel) => void;
  onOpenNominate?: (novel: Novel) => void;
  onOpenAuthorShowcase?: (name: string, role: 'author' | 'editor') => void;
  onOpenReport?: (novel: Novel) => void;
  onSelectNovel?: (novel: Novel) => void;
  onHomeClick?: () => void;
  onUpdateNovelChapters?: (novelId: string, chapters: Chapter[]) => void;
}

export const NovelDetail: React.FC<NovelDetailProps> = ({
  novel,
  allNovels = [],
  savedProgress,
  isBookmarked,
  onToggleBookmark,
  onSelectChapter,
  onOpenYouTubePage,
  onBack,
  user,
  onOpenVipPurchase,
  onOpenDonateNovel,
  onToggleHideNovel,
  isTogglingHide = false,
  onDeleteNovel,
  onOpenEditNovel,
  onOpenBatchUpload,
  onOpenNominate,
  onOpenAuthorShowcase,
  onOpenReport,
  onSelectNovel,
  onHomeClick,
  onUpdateNovelChapters,
}) => {
  const audio = useAudio();
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [searchChapter, setSearchChapter] = useState('');
  const [selectedRange, setSelectedRange] = useState<number>(0);
  const [isAscending, setIsAscending] = useState(true);
  const [isDescExpanded, setIsDescExpanded] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);
  const [shipFlowerCount, setShipFlowerCount] = useState<number>(100);
  const [isAnonymousShip, setIsAnonymousShip] = useState<boolean>(false);
  const [novelDonations, setNovelDonations] = useState<DonationRecord[]>([]);

  // Tải danh sách giao dịch donate thực tế cho truyện từ Firestore (Xác nhận thực tế qua lại)
  useEffect(() => {
    if (novel?.id) {
      fetchDonationsForNovel(novel.id).then((list) => {
        setNovelDonations(list);
      }).catch((err) => console.warn('Lỗi tải donations cho truyện:', err));
    }
  }, [novel?.id]);

  const CHUNK_SIZE = 50;

  // Danh sách chương hoạt động - Chỉ tải phân trang từng cụm 50 chương để tiết kiệm Firestore Reads
  const [activeChapters, setActiveChapters] = useState<Chapter[]>(() => {
    const raw = Array.isArray(novel?.chapters) && (novel.chapters?.length || 0) > 0 ? novel.chapters : [];
    return filterOutDummyChapters(raw).sort((a, b) => (Number(a.number) || 0) - (Number(b.number) || 0));
  });
  const [isLoadingChapters, setIsLoadingChapters] = useState(false);
  const [isLoadingMorePage, setIsLoadingMorePage] = useState(false);
  const [hasMoreChapters, setHasMoreChapters] = useState(false);
  const [isSearchingSingleChapter, setIsSearchingSingleChapter] = useState(false);
  const loadedPagesRef = useRef<Set<number>>(new Set());
  const loadedAllFromRootRef = useRef<boolean>(false);

  const chapterSectionRef = useRef<HTMLDivElement>(null);
  const rangeScrollRef = useRef<HTMLDivElement>(null);

  const mergeChaptersIntoState = (incoming: Chapter[]) => {
    const cleaned = filterOutDummyChapters(incoming);
    if (cleaned.length === 0) return;
    setActiveChapters((prev) => {
      const byKey = new Map<string, Chapter>();
      for (const ch of prev) {
        const key = Number(ch.number) > 0 ? `num:${ch.number}` : `id:${ch.id}`;
        byKey.set(key, ch);
      }
      for (const ch of cleaned) {
        const key = Number(ch.number) > 0 ? `num:${ch.number}` : `id:${ch.id}`;
        const existing = byKey.get(key);
        byKey.set(key, existing ? { ...existing, ...ch, content: ch.content || existing.content || '' } : ch);
      }
      const merged = Array.from(byKey.values()).sort((a, b) => (Number(a.number) || 0) - (Number(b.number) || 0));
      if (onUpdateNovelChapters && novel?.id) {
        onUpdateNovelChapters(novel.id, merged);
      }
      return merged;
    });
  };

  const loadChapterPage = async (pageIndex: number, isInitialLoad: boolean = false) => {
    if (!novel?.id || loadedAllFromRootRef.current || loadedPagesRef.current.has(pageIndex)) {
      return;
    }

    if (isInitialLoad) {
      setIsLoadingChapters(true);
    } else {
      setIsLoadingMorePage(true);
    }

    try {
      const startNumber = pageIndex * CHUNK_SIZE + 1;
      const result = await fetchChaptersPageForNovel(novel.id, {
        pageIndex,
        pageSize: CHUNK_SIZE,
        startNumber,
      });

      loadedPagesRef.current.add(pageIndex);
      if (typeof result.totalLoadedFromRoot === 'number' && !result.hasMore) {
        loadedAllFromRootRef.current = true;
      }
      setHasMoreChapters(result.hasMore);

      if (result.chapters.length > 0) {
        mergeChaptersIntoState(result.chapters);
      }
    } catch (err) {
      console.warn(`Lỗi khi tải trang chương #${pageIndex + 1} từ Firestore:`, err);
    } finally {
      if (isInitialLoad) {
        setIsLoadingChapters(false);
      } else {
        setIsLoadingMorePage(false);
      }
    }
  };

  // Tải đúng 50 chương đầu tiên khi mở trang chi tiết truyện (limit(50))
  useEffect(() => {
    let isCancelled = false;
    loadedPagesRef.current = new Set();
    loadedAllFromRootRef.current = false;
    setSelectedRange(0);
    setHasMoreChapters(false);

    const initialChaps = filterOutDummyChapters(
      Array.isArray(novel?.chapters) && (novel.chapters?.length || 0) > 0 ? novel.chapters : []
    ).sort((a, b) => (Number(a.number) || 0) - (Number(b.number) || 0));

    setActiveChapters(initialChaps);

    const expectedTotal = Number(novel?.totalChapters || 0);
    const hasFirstPageInMemory =
      initialChaps.length >= CHUNK_SIZE ||
      (initialChaps.length > 0 && expectedTotal > 0 && initialChaps.length >= expectedTotal);

    if (hasFirstPageInMemory) {
      loadedPagesRef.current.add(0);
      if (expectedTotal > 0 && initialChaps.length >= expectedTotal) {
        loadedAllFromRootRef.current = true;
        setHasMoreChapters(false);
      } else {
        setHasMoreChapters(expectedTotal > initialChaps.length);
      }
    } else if (novel?.id) {
      setIsLoadingChapters(true);
      fetchChaptersPageForNovel(novel.id, {
        pageIndex: 0,
        pageSize: CHUNK_SIZE,
        startNumber: 1,
      })
        .then((result) => {
          if (isCancelled) return;
          loadedPagesRef.current.add(0);
          if (typeof result.totalLoadedFromRoot === 'number' && !result.hasMore) {
            loadedAllFromRootRef.current = true;
          }
          setHasMoreChapters(result.hasMore);
          if (result.chapters.length > 0) {
            mergeChaptersIntoState(result.chapters);
          }
        })
        .catch((err) => {
          console.warn('Lỗi khi tải 50 chương đầu từ Firestore:', err);
        })
        .finally(() => {
          if (!isCancelled) {
            setIsLoadingChapters(false);
          }
        });
    }

    return () => {
      isCancelled = true;
    };
  }, [novel?.id]);

  const handleSelectRangeTab = (rangeIndex: number) => {
    setSelectedRange(rangeIndex);
    const rangeStart = rangeIndex * CHUNK_SIZE + 1;
    const rangeEnd = (rangeIndex + 1) * CHUNK_SIZE;
    const alreadyHasInRange = activeChapters.some(
      (c) => Number(c.number) >= rangeStart && Number(c.number) <= rangeEnd
    );
    if (!alreadyHasInRange && !loadedAllFromRootRef.current && !loadedPagesRef.current.has(rangeIndex)) {
      loadChapterPage(rangeIndex, false);
    }
  };

  const handleLoadNextChunk = () => {
    const nextRange = selectedRange + 1;
    handleSelectRangeTab(nextRange);
  };

  const handleLookupSingleChapterByNumber = async (chapterNum: number) => {
    if (!novel?.id || !Number.isFinite(chapterNum) || chapterNum <= 0 || isSearchingSingleChapter) return;
    setIsSearchingSingleChapter(true);
    try {
      const found = await fetchSingleChapterMetadata(novel.id, chapterNum);
      if (found) {
        mergeChaptersIntoState([found]);
      }
    } catch (err) {
      console.warn('Lỗi tìm 1 chương cụ thể:', err);
    } finally {
      setIsSearchingSingleChapter(false);
    }
  };

  const isOwnerOrAdmin = isUserOwnerOrAdmin(user, novel);
  const isAdmin = checkIsAdmin(user?.email);

  // Lọc trực tiếp lúc tải/render (0 Reads phát sinh): độc giả CHỈ thấy chương đã mở & đến giờ phát hành
  const visibleChapters = useMemo(() => {
    const raw = Array.isArray(activeChapters) ? activeChapters : [];
    const nowMs = Date.now();
    return raw.filter((c) => isChapterVisibleToReader(c, isOwnerOrAdmin, nowMs));
  }, [activeChapters, isOwnerOrAdmin]);

  const safeChapters = visibleChapters;
  const highestLoadedNumber = useMemo(() => {
    return safeChapters.reduce((max, c) => Math.max(max, Number(c.number) || 0), 0);
  }, [safeChapters]);

  const totalExpectedChapters = useMemo(() => {
    const metaTotal = Number(novel?.totalChapters || 0);
    const latestNum = Number(novel?.latestChapterNumber || 0);
    return Math.max(metaTotal, latestNum, highestLoadedNumber, safeChapters.length);
  }, [novel?.totalChapters, novel?.latestChapterNumber, highestLoadedNumber, safeChapters.length]);

  const totalChunks = Math.ceil((totalExpectedChapters || safeChapters.length || 0) / CHUNK_SIZE) || 1;
  const isFullBookUnlocked = Boolean((user?.unlockedFullBooks || []).includes(novel?.id));
  const unlockedChapterIds = Array.isArray(user?.unlockedChapters?.[novel?.id])
    ? user.unlockedChapters[novel.id]
    : [];

  // LỚP 1: KHÓA PHÍM TẮT & THAO TÁC COPY DÀNH CHO NGƯỜI DÙNG THƯỜNG TRÊN TRANG CHI TIẾT
  useEffect(() => {
    if (isAdmin) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const isCtrlOrCmd = e.ctrlKey || e.metaKey;
      const key = e.key ? e.key.toUpperCase() : '';

      if (isCtrlOrCmd && ['C', 'A', 'U', 'S', 'P'].includes(key)) {
        e.preventDefault();
        e.stopPropagation();
        return false;
      }
      if (e.key === 'F12' || (isCtrlOrCmd && e.shiftKey && ['I', 'J', 'C'].includes(key))) {
        e.preventDefault();
        e.stopPropagation();
        return false;
      }
    };

    window.addEventListener('keydown', handleKeyDown, { capture: true });
    return () => {
      window.removeEventListener('keydown', handleKeyDown, { capture: true } as any);
    };
  }, [isAdmin]);

  // Filtered and sorted chapters (Độc giả chỉ thấy chương đã đến giờ đăng và không bị ẩn; Tác giả & Admin thấy toàn bộ)
  const filteredChapters = useMemo(() => {
    let list = [...safeChapters];

    if (searchChapter.trim()) {
      const q = searchChapter.toLowerCase().trim();
      list = list.filter(
        (c) =>
          c.title.toLowerCase().includes(q) ||
          c.number.toString().includes(q)
      );
    } else {
      const rangeStart = selectedRange * CHUNK_SIZE + 1;
      const rangeEnd = (selectedRange + 1) * CHUNK_SIZE;
      const byNumber = list.filter(
        (c) => Number(c.number) >= rangeStart && Number(c.number) <= rangeEnd
      );
      if (byNumber.length > 0 || !loadedAllFromRootRef.current) {
        list = byNumber;
      } else {
        const start = selectedRange * CHUNK_SIZE;
        const end = start + CHUNK_SIZE;
        list = list.slice(start, end);
      }
    }

    if (!isAscending) {
      list.reverse();
    }

    return list;
  }, [safeChapters, searchChapter, selectedRange, isAscending]);

  const parsedSearchChapterNum = useMemo(() => {
    const trimmed = searchChapter.trim();
    if (!trimmed) return null;
    const match = trimmed.match(/^(?:chương\s*|chuong\s*|c\s*)?(\d+)$/i);
    if (!match) return null;
    const n = parseInt(match[1], 10);
    return Number.isFinite(n) && n > 0 ? n : null;
  }, [searchChapter]);

  // Format helpers
  const formatNumber = (num?: number) => {
    if (num === undefined || num === null) return '0';
    return num.toLocaleString('en-US');
  };

  // Author & Uploader (Ẩn tên tác giả thật với độc giả, chỉ hiện cho Admin)
  const rawAuthorName = novel.author || 'Đang cập nhật';
  const authorName = getDisplayAuthor(novel.author, isAdmin);
  const uploaderName = getNovelUploaderName(novel);

  // Latest chapter
  const latestChapter = (safeChapters?.length || 0) > 0 
    ? safeChapters[(safeChapters?.length || 0) - 1] 
    : null;
  const latestChapterTitle =
    novel.latestChapterTitle && totalExpectedChapters > safeChapters.length
      ? novel.latestChapterTitle.replace(/^Chương\s*\d+[:.]*\s*/i, '')
      : latestChapter
      ? (latestChapter.title || '').replace(/^Chương\s*\d+[:.]*\s*/i, '')
      : novel.latestChapterTitle || 'Chưa có chương';

  // Status mapping: Full (xanh lá), Đang ra (vàng), hoặc Drop (đỏ)
  const getStatusDisplay = () => {
    const s = (novel.status || '').toLowerCase();
    if (s.includes('hoàn') || s.includes('full')) {
      return {
        label: 'Full',
        colorClass: 'text-emerald-600 dark:text-emerald-400 font-bold',
        dotClass: 'bg-emerald-500',
      };
    }
    if (s.includes('drop') || s.includes('tạm dừng')) {
      return {
        label: 'Drop',
        colorClass: 'text-rose-600 dark:text-rose-400 font-bold',
        dotClass: 'bg-rose-500',
      };
    }
    return {
      label: 'Đang ra',
      colorClass: 'text-amber-500 dark:text-amber-400 font-bold',
      dotClass: 'bg-amber-400',
    };
  };

  const statusInfo = getStatusDisplay();

  const novelCategories = Array.isArray(novel?.categories)
    ? novel.categories
    : Array.isArray((novel as any)?.genres)
    ? (novel as any).genres
    : [];

  // Related novels (same category or author) - CHỈ hiển thị truyện công khai
  const relatedNovels = useMemo(() => {
    return (allNovels || [])
      .filter((n) => {
        if (!n || n.id === novel?.id || !isNovelPubliclyVisible(n)) return false;
        const itemCats = Array.isArray(n.categories)
          ? n.categories
          : Array.isArray((n as any).genres)
          ? (n as any).genres
          : [];
        return (
          itemCats.some((c: string) => novelCategories.includes(c)) ||
          n.author === novel?.author ||
          n.mainCategory === novel?.mainCategory
        );
      })
      .slice(0, 5);
  }, [allNovels, novel, novelCategories]);

  // Main category display name
  const getCategoryLabel = () => {
    switch (novel?.mainCategory) {
      case 'dam-my': return 'Đam Mỹ';
      case 'truyen-nam': return 'Truyện Nam';
      case 'truyen-nu': return 'Truyện Nữ';
      case 'truyen-sang-tac': return 'Truyện Sáng Tác';
      default: return novelCategories?.[0] || 'Ngôn Tình';
    }
  };

  const handleShare = () => {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const cleanSlug = (novel.slug && novel.slug.trim()) ? novel.slug.trim() : (novel.id || '').trim();
    const shareUrl = `${origin}/truyen/${cleanSlug}`;

    if (navigator.share) {
      navigator.share({
        title: novel.title,
        text: `Đọc truyện "${novel.title}" tại Đạo Tâm`,
        url: shareUrl,
      }).catch(() => {});
    } else {
      navigator.clipboard.writeText(shareUrl);
      setCopiedShare(true);
      setTimeout(() => setCopiedShare(false), 2000);
    }
  };

  const scrollToChapters = () => {
    chapterSectionRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  // First & Next chapter to read
  const firstChapter = (safeChapters?.length || 0) > 0 ? safeChapters[0] : null;
  const nextChapter = savedProgress
    ? safeChapters.find((c) => c.number === savedProgress.chapterNumber) || firstChapter
    : (safeChapters[1] || firstChapter);

  // Target Audio chapter: Nếu có lịch sử đọc dở thì trỏ đến chương đó, nếu chưa có thì trỏ đến chương 1
  const targetAudioChapter = savedProgress
    ? safeChapters.find((c) => c.number === savedProgress.chapterNumber) || firstChapter
    : firstChapter;

  // Tính giá trọn bộ / phần còn lại bằng hàm thuần trong useMemo (0 Firestore reads)
  const isFull = novel.status === 'Hoàn thành' || novel.status === 'Full';
  const fullBookPricing = useMemo(
    () => calculateFullBookPricing(novel, user, safeChapters),
    [novel, user, safeChapters]
  );
  const discountPercent =
    isFull && !fullBookPricing.hasPurchasedAnySingleChapter
      ? fullBookPricing.initialDiscountPercent
      : 0;

  const resolvedYoutubeEpisodes = useMemo(
    () => resolveNovelYouTubeEpisodes(novel),
    [novel]
  );
  const shortStoryListedPrice =
    novel.fullBookPriceXu && novel.fullBookPriceXu > 0
      ? novel.fullBookPriceXu
      : Math.round(
          safeChapters
            .filter((c) => c.isVip)
            .reduce((sum, c) => sum + (c.priceXu || 0), 0) * 100
        ) / 100;
  const shortStoryEffectivePrice =
    isFull &&
    novel.fullBookDiscountPriceXu &&
    novel.fullBookDiscountPriceXu > 0 &&
    (!shortStoryListedPrice || novel.fullBookDiscountPriceXu < shortStoryListedPrice)
      ? novel.fullBookDiscountPriceXu
      : shortStoryListedPrice;

  // Kiểm tra trạng thái ẩn thủ công / hẹn giờ công khai (0 Reads)
  const visibilityInfo = useMemo(
    () =>
      getNovelPublicVisibilityInfo({
        ...novel,
        chapters: activeChapters.length > 0 ? activeChapters : novel.chapters,
      }),
    [novel, activeChapters]
  );

  // Chặn độc giả thường truy cập link trực tiếp vào truyện đang tạm ẩn (hoặc chưa tới giờ công khai)
  const isBlockedForReader =
    !isOwnerOrAdmin &&
    (Boolean(novel.isHidden) ||
      novel.publishStatus === 'hidden' ||
      (!isLoadingChapters && !visibilityInfo.isPubliclyVisible));

  if (isBlockedForReader) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-16 sm:py-24 text-center">
        <div className="bg-white dark:bg-slate-900 border border-pink-100 dark:border-slate-800 rounded-3xl p-8 sm:p-10 shadow-lg space-y-5">
          <div className="w-16 h-16 mx-auto rounded-2xl bg-rose-100 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 flex items-center justify-center">
            <EyeOff className="w-8 h-8 text-rose-600 dark:text-rose-400" />
          </div>
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white">
            Truyện này hiện đang tạm ẩn
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-md mx-auto">
            {visibilityInfo.isScheduledPending && visibilityInfo.nextScheduledAt
              ? `Tác phẩm đang được hẹn giờ công khai vào lúc ${formatScheduleShort(visibilityInfo.nextScheduledAt)}. Vui lòng quay lại sau nhé!`
              : 'Tác phẩm hiện chưa mở công khai hoặc đã được tác giả / quản trị viên tạm ẩn khỏi độc giả.'}
          </p>
          <div className="pt-2 flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={onHomeClick || onBack}
              className="min-h-[44px] px-6 py-2.5 rounded-xl bg-pink-600 hover:bg-pink-700 text-white font-bold text-sm shadow-md shadow-pink-600/20 inline-flex items-center gap-2 cursor-pointer transition"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Quay về Trang chủ</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div 
      className={`max-w-6xl mx-auto px-4 pt-6 pb-28 sm:pb-12 overflow-x-hidden text-slate-800 dark:text-slate-100 transition-colors ${
        isAdmin ? 'select-text' : 'select-none'
      }`}
      onContextMenu={!isAdmin ? (e) => e.preventDefault() : undefined}
      onCopy={!isAdmin ? (e) => e.preventDefault() : undefined}
      onCut={!isAdmin ? (e) => e.preventDefault() : undefined}
    >
      {/* 1. Breadcrumbs Top Navigation (Chuẩn theo hình 2) */}
      <nav className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 mb-5 overflow-x-auto whitespace-nowrap">
        <button
          onClick={onHomeClick || onBack}
          className="hover:text-pink-600 dark:hover:text-pink-400 font-medium cursor-pointer"
        >
          Trang chủ
        </button>
        <span>&rsaquo;</span>
        <button
          onClick={onBack}
          className="hover:text-pink-600 dark:hover:text-pink-400 font-medium cursor-pointer"
        >
          {getCategoryLabel()}
        </button>
        <span>&rsaquo;</span>
        <span className="text-pink-600 dark:text-pink-400 font-semibold truncate max-w-xs sm:max-w-md">
          {novel.title}
        </span>
      </nav>

      {/* Admin & Owner Quick Toolbar */}
      {isOwnerOrAdmin && (
        <div className="mb-6 p-4 rounded-2xl bg-purple-50/80 dark:bg-purple-950/30 border border-purple-200 dark:border-purple-800/50 flex flex-wrap items-center justify-between gap-3 text-xs shadow-sm">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="font-bold text-purple-700 dark:text-purple-300">
              {isAdmin ? 'Quản Trị Viên:' : 'Người Đăng Truyện:'}
            </span>
            {novel.isHidden ? (
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-800 dark:bg-rose-900/70 dark:text-rose-100 border border-rose-300 dark:border-rose-700 flex items-center gap-1">
                <EyeOff className="w-3.5 h-3.5" /> Đang ẩn khỏi độc giả
              </span>
            ) : visibilityInfo.isScheduledPending ? (
              <span className="light-yellow-notice px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 dark:bg-amber-100 text-amber-900 dark:text-amber-900 border border-amber-300 flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-amber-900" />
                Đang hẹn giờ{visibilityInfo.nextScheduledAt ? ` (${formatScheduleShort(visibilityInfo.nextScheduledAt)})` : ''}
              </span>
            ) : !visibilityInfo.hasPublicChapter ? (
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-100 border border-slate-300 dark:border-slate-600 flex items-center gap-1">
                <EyeOff className="w-3.5 h-3.5" /> Chưa có chương công khai
              </span>
            ) : (
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200 border border-emerald-300 dark:border-emerald-700 flex items-center gap-1">
                <Eye className="w-3.5 h-3.5" /> Đang Hiển Thị Công Khai
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onOpenBatchUpload && (
              <button
                onClick={() => onOpenBatchUpload(novel)}
                className="min-h-[40px] px-3 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-semibold flex items-center gap-1.5 cursor-pointer shadow-sm"
              >
                <BookOpen className="w-3.5 h-3.5" /> Đăng Nhiều Chương
              </button>
            )}

            {onOpenEditNovel && (
              <button
                onClick={() => onOpenEditNovel(novel)}
                className="min-h-[40px] px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold flex items-center gap-1.5 cursor-pointer shadow-sm"
              >
                <Edit3 className="w-3.5 h-3.5" /> Chỉnh Sửa Truyện
              </button>
            )}

            {onToggleHideNovel && (
              <button
                type="button"
                disabled={isTogglingHide}
                onClick={() => onToggleHideNovel(novel.id)}
                className={`min-h-[40px] px-3 py-2 rounded-lg font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
                  novel.isHidden
                    ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                    : 'bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200'
                }`}
              >
                {novel.isHidden ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                {isTogglingHide ? 'Đang cập nhật...' : novel.isHidden ? 'Hiện Truyện' : 'Ẩn Truyện'}
              </button>
            )}

            {onDeleteNovel && (
              <button
                onClick={() => setShowDeleteConfirm(true)}
                className="min-h-[40px] px-3 py-2 rounded-lg bg-rose-100 dark:bg-rose-950/70 hover:bg-rose-600 text-rose-700 hover:text-white dark:text-rose-300 font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" /> Xóa
              </button>
            )}
          </div>
        </div>
      )}

      {/* 2. Novel Hero Container (Nền trắng ở Light mode, Nền tối sang trọng chữ trắng ở Dark mode) */}
      <div id="novel-detail-hero" className="bg-white dark:bg-slate-900 border border-pink-100 dark:border-pink-950/60 rounded-3xl p-5 sm:p-7 shadow-[0_4px_24px_-4px_rgba(244,114,182,0.12)] mb-8 transition-colors text-slate-900 dark:text-white">
        <div className="flex flex-col md:flex-row gap-6 sm:gap-8 items-start">
          
          {/* Cover Image with Ribbon & Heart Bookmark */}
          <div className="w-44 sm:w-56 mx-auto md:mx-0 flex-shrink-0">
            <div className="relative aspect-[2/3] rounded-2xl overflow-hidden shadow-xl border border-pink-100 bg-slate-900 group">
              <img
                src={novel.coverImage || 'https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?auto=format&fit=crop&w=400&q=80'}
                alt={novel.title}
                className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
              />
              {/* Status Ribbon on Cover: Full (xanh lá), Đang ra (vàng), Drop (đỏ) - Bỏ icon HOT */}
              {(statusInfo.label === 'Full' || novel.status === 'Hoàn thành') && (
                <div className="absolute top-2 left-2 flex items-center gap-1.5 z-10">
                  <span className="bg-emerald-600 text-white text-[10px] font-black px-2 py-0.5 rounded shadow">
                    Full
                  </span>
                  {discountPercent > 0 && (
                    <span className="bg-gradient-to-r from-rose-600 via-pink-600 to-amber-500 text-white text-[10px] font-black px-2 py-0.5 rounded shadow-lg flex items-center gap-1 animate-pulse border border-white/30">
                      <span>🔥</span> GIẢM -{discountPercent}%
                    </span>
                  )}
                </div>
              )}
              {statusInfo.label === 'Đang ra' && (
                <div className="absolute top-2 left-2 bg-amber-400 text-slate-950 text-[10px] font-black px-2 py-0.5 rounded shadow">
                  Đang ra
                </div>
              )}
              {statusInfo.label === 'Drop' && (
                <div className="absolute top-2 left-2 bg-rose-600 text-white text-[10px] font-black px-2 py-0.5 rounded shadow">
                  Drop
                </div>
              )}

              {/* Heart Bookmark button at top-right of cover */}
              <button
                onClick={() => onToggleBookmark(novel.id)}
                className={`absolute top-2 right-2 w-8 h-8 rounded-full flex items-center justify-center backdrop-blur-md transition-transform hover:scale-110 cursor-pointer shadow-md ${
                  isBookmarked
                    ? 'bg-pink-600 text-white'
                    : 'bg-white/90 text-rose-500 hover:text-pink-600'
                }`}
                title={isBookmarked ? 'Đã lưu theo dõi' : 'Thêm vào truyện theo dõi'}
              >
                <Heart className={`w-4 h-4 ${isBookmarked ? 'fill-current' : ''}`} />
              </button>
            </div>
          </div>

          {/* Right Hero Information */}
          <div className="flex-1 min-w-0 w-full flex flex-col justify-between">
            <div>
              {/* Title */}
              <h1 
                className="text-xl sm:text-2xl md:text-3xl font-black text-slate-900 dark:text-white leading-snug mb-2.5 font-serif novel-detail-title"
              >
                {novel.title}
              </h1>

              {/* Xu hướng Tag */}
              {novel.isHot && (
                <div className="mb-3">
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-pink-50 dark:bg-pink-950/50 text-pink-600 dark:text-pink-400 border border-pink-200 dark:border-pink-800">
                    <Sparkles className="w-3 h-3" />
                    <span># Xu hướng #{Math.floor((novel.views % 200) + 1)}</span>
                  </span>
                </div>
              )}

              {/* Meta details requested by user */}
              <div className="space-y-2.5 mb-4 text-xs sm:text-sm">
                {/* 1. Tên tác giả */}
                <div className="flex items-center gap-2">
                  <span className="text-slate-700 dark:text-slate-300 font-bold min-w-[75px]">Tác giả:</span>
                  {isAdmin ? (
                    <button
                      onClick={() => onOpenAuthorShowcase && onOpenAuthorShowcase(rawAuthorName, 'author')}
                      className="font-bold text-pink-600 dark:text-pink-400 hover:underline cursor-pointer flex items-center gap-1 text-sm"
                    >
                      <span>{authorName}</span>
                    </button>
                  ) : (
                    <span className="font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1 text-sm">
                      {authorName}
                    </span>
                  )}
                </div>

                {/* 2. Tên nhà đăng */}
                <div className="flex items-center gap-2">
                  <span className="text-slate-700 dark:text-slate-300 font-bold min-w-[75px]">Nhà đăng:</span>
                  <button
                    onClick={() => onOpenAuthorShowcase && onOpenAuthorShowcase(uploaderName, 'editor')}
                    className="font-bold text-rose-600 dark:text-pink-400 hover:underline cursor-pointer flex items-center gap-1 text-sm"
                  >
                    <span>{uploaderName}</span>
                  </button>
                </div>

                {/* 3. Thể loại */}
                <div className="flex items-start gap-2 pt-1 flex-wrap">
                  <span className="text-slate-700 dark:text-slate-300 font-bold min-w-[75px] pt-1">Thể loại:</span>
                  <div className="flex flex-wrap gap-1.5 flex-1">
                    {(novelCategories || []).map((cat: string) => (
                      <span
                        key={cat}
                        className="px-2.5 py-0.5 rounded-md text-xs font-bold bg-pink-100 dark:bg-pink-950/70 text-pink-700 dark:text-pink-300 border border-pink-200 dark:border-pink-800 hover:bg-pink-200 transition-colors cursor-default"
                      >
                        {cat}
                      </span>
                    ))}
                  </div>
                </div>

                {/* 4. Giới thiệu truyện - Ngay dưới phần Thể loại */}
                <div className="pt-3 pb-1 border-t border-slate-200 dark:border-slate-800 mt-2">
                  <div className="text-xs font-black text-slate-900 dark:text-white mb-1.5 flex items-center gap-1.5">
                    <BookOpen className="w-3.5 h-3.5 text-pink-600 dark:text-pink-400" />
                    <span>Giới thiệu truyện:</span>
                  </div>
                  <div className="text-xs sm:text-sm text-slate-700 dark:text-slate-200 font-medium leading-relaxed">
                    <p className={`whitespace-pre-line ${!isDescExpanded ? 'line-clamp-4' : ''}`}>
                      {novel?.description || ''}
                    </p>
                    {(novel?.description?.length || 0) > 200 && (
                      <button
                        onClick={() => setIsDescExpanded(!isDescExpanded)}
                        className="mt-1.5 text-xs font-bold text-pink-600 dark:text-pink-400 hover:underline flex items-center gap-1 cursor-pointer"
                      >
                        <span>{isDescExpanded ? 'Thu gọn' : 'Xem thêm'}</span>
                        {isDescExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* 3 Stats Cards Row */}
              <div className="grid grid-cols-3 gap-2.5 sm:gap-3 py-3 px-3 sm:px-4 bg-pink-50/70 dark:bg-slate-800/90 rounded-2xl border border-pink-200/80 dark:border-slate-700 mb-4 transition-colors">
                {/* Lượt đọc */}
                <div className="flex items-center gap-2 sm:gap-3">
                  <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-pink-100 dark:bg-pink-950/70 flex items-center justify-center text-pink-600 dark:text-pink-300 flex-shrink-0">
                    <Eye className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="font-black text-sm sm:text-base text-slate-900 dark:text-white leading-tight">
                      {formatNumber(novel.views)}
                    </div>
                    <div className="text-[11px] font-bold text-slate-600 dark:text-slate-200">
                      Lượt đọc
                    </div>
                  </div>
                </div>

                {/* Lượt theo dõi */}
                <div className="flex items-center gap-2 sm:gap-3 border-l border-pink-200 dark:border-slate-700 pl-2.5 sm:pl-3">
                  <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-rose-100 dark:bg-rose-950/70 flex items-center justify-center text-rose-600 dark:text-rose-300 flex-shrink-0">
                    <Heart className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="font-black text-sm sm:text-base text-slate-900 dark:text-white leading-tight">
                      {formatNumber((novel as any).bookmarksCount ?? (novel as any).followersCount ?? (isBookmarked ? 1 : 0))}
                    </div>
                    <div className="text-[11px] font-bold text-slate-600 dark:text-slate-200">
                      Lượt theo dõi
                    </div>
                  </div>
                </div>

                {/* Hoa ("thay kẹo thành hoa như của mình") */}
                <div 
                  onClick={() => onOpenNominate && onOpenNominate(novel)}
                  className="flex items-center justify-between border-l border-pink-200 dark:border-slate-700 pl-2.5 sm:pl-3 cursor-pointer group"
                  title="Nhấn để tặng hoa đề cử cho truyện"
                >
                  <div className="flex items-center gap-2 sm:gap-3">
                    <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-pink-100 dark:bg-pink-950/70 flex items-center justify-center text-pink-600 dark:text-pink-300 flex-shrink-0 group-hover:scale-110 transition-transform">
                      <span className="text-sm">🌸</span>
                    </div>
                    <div>
                      <div className="font-black text-sm sm:text-base text-pink-600 dark:text-pink-400 leading-tight">
                        {formatNumber(novel.flowerCount || 0)}
                      </div>
                      <div className="text-[11px] font-bold text-slate-600 dark:text-slate-200 group-hover:text-pink-600 dark:group-hover:text-pink-400 transition-colors">
                        Hoa &rsaquo;
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* 2x2 Info Grid */}
              <div className="grid grid-cols-2 gap-3 p-3.5 bg-slate-50 dark:bg-slate-800/90 rounded-2xl border border-slate-300/80 dark:border-slate-700 mb-5 text-xs transition-colors">
                {/* Tình trạng */}
                <div>
                  <div className="text-[11px] font-bold text-slate-600 dark:text-slate-200 mb-0.5">Tình trạng</div>
                  <div className={`font-black flex items-center gap-1.5 ${statusInfo.colorClass}`}>
                    <span className={`w-2 h-2 rounded-full ${statusInfo.dotClass}`}></span>
                    {statusInfo.label}
                  </div>
                </div>

                {/* Cập nhật */}
                <div>
                  <div className="text-[11px] font-bold text-slate-600 dark:text-slate-200 mb-0.5">Cập nhật</div>
                  <div className="font-extrabold text-slate-900 dark:text-white">
                    {novel.lastUpdated || '13/10/2026'}
                  </div>
                </div>

                {/* Chương mới nhất */}
                <div>
                  <div className="text-[11px] font-bold text-slate-600 dark:text-slate-200 mb-0.5">Chương mới nhất</div>
                  <div 
                    onClick={scrollToChapters}
                    className="font-extrabold text-slate-900 dark:text-white truncate cursor-pointer hover:text-pink-600 dark:hover:text-pink-400"
                    title={latestChapterTitle}
                  >
                    {latestChapter ? `Chương ${latestChapter.number}` : 'Chưa có chương'}
                  </div>
                </div>

                {/* Số chương */}
                <div>
                  <div className="text-[11px] font-bold text-slate-600 dark:text-slate-200 mb-0.5">Số chương</div>
                  <div className="font-extrabold text-slate-900 dark:text-white">
                    {safeChapters?.length || 0} chương
                  </div>
                </div>
              </div>

              {/* Action Buttons Row */}
              <div className="flex flex-wrap items-center gap-2.5">
                {/* 1. NÚT 'NGHE AUDIO' THÔNG MINH:
                    Nền vàng nổi bật (bg-gradient-to-r from-yellow-400 to-amber-500), chữ xám đen (text-slate-900),
                    font đậm, icon Headphones.
                    Nếu có lịch sử đọc dở: trỏ đến chương đang đọc. Chưa có: trỏ đến chương 1.
                    Kèm cờ ?autoPlay=true để kích hoạt phát âm thanh ngay lập tức.
                */}
                {targetAudioChapter && (
                  <button
                    onClick={() => {
                      if (!canAccessChapterAudio(targetAudioChapter, { user, novel })) {
                        onOpenVipPurchase({ ...novel, chapters: safeChapters }, targetAudioChapter, 'all');
                        return;
                      }
                      safeSetItem('daotam_audio_bar_visible', 'true');
                      safeSetItem('daotam_audio_active', 'true');
                      audio.setIsBarVisible(true);
                      audio.setIsMinimized(false);
                      audio.playChapter({ ...novel, chapters: safeChapters }, targetAudioChapter, true, safeChapters, true);
                    }}
                    className={`min-h-[44px] px-4 sm:px-5 py-2.5 rounded-xl font-extrabold text-xs sm:text-sm flex items-center gap-2 shadow-md transition-all hover:scale-102 cursor-pointer border border-white/40 ${
                      audio.isPlaying && (audio.activeChapter?.id === targetAudioChapter.id || Number(audio.activeChapter?.number) === Number(targetAudioChapter.number))
                        ? 'bg-gradient-to-r from-pink-600 via-rose-500 to-pink-600 text-white shadow-pink-500/30 ring-2 ring-pink-400'
                        : 'bg-gradient-to-r from-yellow-400 to-amber-500 hover:from-yellow-300 hover:to-amber-400 text-slate-900 shadow-amber-500/25'
                    }`}
                    title={`Nghe Audio Chương ${targetAudioChapter.number} (Nam Minh, Hằng Nga & Giọng Máy)`}
                  >
                    <Headphones className="w-4 h-4 shrink-0" />
                    <span>
                      {audio.isPlaying && (audio.activeChapter?.id === targetAudioChapter.id || Number(audio.activeChapter?.number) === Number(targetAudioChapter.number))
                        ? `Đang phát Audio C${targetAudioChapter.number}`
                        : `Nghe Audio ${savedProgress ? `C${targetAudioChapter.number}` : 'C1'}`}
                    </span>
                  </button>
                )}

                {/* Đọc chương đầu */}
                {firstChapter ? (
                  <button
                    onClick={() => onSelectChapter({ ...novel, chapters: safeChapters }, firstChapter)}
                    className="min-h-[44px] px-4 sm:px-5 py-2.5 rounded-xl bg-gradient-to-r from-pink-500 to-rose-500 hover:from-pink-600 hover:to-rose-600 text-white font-extrabold text-xs sm:text-sm flex items-center gap-2 shadow-md shadow-pink-500/20 transition-all hover:scale-102 cursor-pointer"
                  >
                    <BookOpen className="w-4 h-4" />
                    <span>Đọc chương đầu</span>
                  </button>
                ) : (
                  <button
                    disabled
                    className="min-h-[44px] px-4 sm:px-5 py-2.5 rounded-xl bg-slate-200 dark:bg-slate-700 text-slate-400 dark:text-slate-300 font-extrabold text-xs sm:text-sm flex items-center gap-2 cursor-not-allowed"
                  >
                    <BookOpen className="w-4 h-4" />
                    <span>{isLoadingChapters ? 'Đang tải...' : 'Chưa có chương'}</span>
                  </button>
                )}

                {/* Đọc chương tiếp theo */}
                {nextChapter && (
                  <button
                    onClick={() => onSelectChapter({ ...novel, chapters: safeChapters }, nextChapter)}
                    className="min-h-[44px] px-4 py-2.5 rounded-xl border-2 border-pink-500 hover:border-pink-600 text-pink-700 dark:text-pink-300 hover:bg-pink-50 dark:hover:bg-slate-800 font-extrabold text-xs sm:text-sm flex items-center gap-1.5 transition-all cursor-pointer"
                  >
                    <span>⏩ Đọc {savedProgress ? `tiếp C${savedProgress.chapterNumber}` : 'tiếp theo'}</span>
                  </button>
                )}

                {/* Nghe YouTube (chỉ hiển thị khi truyện có link YouTube) */}
                {resolvedYoutubeEpisodes.length > 0 && onOpenYouTubePage && (
                  <button
                    type="button"
                    onClick={() => onOpenYouTubePage({ ...novel, chapters: safeChapters })}
                    className="min-h-[44px] px-4 sm:px-5 py-2.5 rounded-xl bg-gradient-to-r from-rose-600 to-pink-600 hover:from-rose-700 hover:to-pink-700 !text-white font-extrabold text-xs sm:text-sm flex items-center gap-2 shadow-md shadow-rose-500/25 transition-all hover:scale-102 cursor-pointer"
                    title={`Mở trang nghe Audio / Video YouTube (${resolvedYoutubeEpisodes.length} tập)`}
                  >
                    <Youtube className="w-4 h-4 !text-white shrink-0" />
                    <span className="!text-white">
                      Nghe YouTube ({resolvedYoutubeEpisodes.length} tập)
                    </span>
                  </button>
                )}

                {/* Theo dõi */}
                <button
                  onClick={() => onToggleBookmark(novel.id)}
                  className={`min-h-[44px] px-3.5 py-2.5 rounded-xl border-2 text-xs sm:text-sm font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                    isBookmarked
                      ? 'bg-pink-600 border-pink-600 text-white shadow-sm'
                      : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white hover:border-pink-500 hover:text-pink-600 dark:hover:text-pink-400'
                  }`}
                >
                  <Heart className={`w-4 h-4 ${isBookmarked ? 'fill-current' : ''}`} />
                  <span>{isBookmarked ? 'Đang theo dõi' : 'Theo dõi'}</span>
                </button>

                {/* Danh mục */}
                <button
                  onClick={scrollToChapters}
                  className="min-h-[44px] px-3.5 py-2.5 rounded-xl border-2 border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white hover:border-pink-500 hover:text-pink-600 dark:hover:text-pink-400 font-bold text-xs sm:text-sm flex items-center gap-1.5 transition-all cursor-pointer"
                >
                  <List className="w-4 h-4" />
                  <span>Danh mục</span>
                </button>

                {/* Đề cử hoa - Thêm biểu tượng hình hoa trước nút chia sẻ */}
                <button
                  onClick={() => onOpenNominate && onOpenNominate(novel)}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl border-2 border-pink-500 bg-pink-50 dark:bg-slate-800 hover:bg-pink-100 dark:hover:bg-slate-700 text-pink-700 dark:text-pink-300 font-extrabold text-xs sm:text-sm flex items-center gap-1.5 transition-all cursor-pointer shadow-sm hover:scale-102"
                  title="Tặng hoa đề cử tác phẩm"
                >
                  <span className="text-base">🌸</span>
                  <span>Đề cử</span>
                </button>

                {/* Tặng Xu / Ủng Hộ Người Đăng Truyện */}
                {onOpenDonateNovel && (
                  <button
                    onClick={() => onOpenDonateNovel(novel)}
                    className="min-h-[44px] px-4 py-2.5 rounded-xl border-2 border-rose-500 bg-rose-50 dark:bg-slate-800 hover:bg-rose-100 dark:hover:bg-slate-700 text-rose-700 dark:text-pink-300 font-extrabold text-xs sm:text-sm flex items-center gap-1.5 transition-all cursor-pointer shadow-sm hover:scale-102"
                    title="Gửi tặng Xu ủng hộ người đăng truyện"
                  >
                    <span className="text-base">🎁</span>
                    <span>Tặng Xu</span>
                  </button>
                )}

                {/* Chia sẻ */}
                <button
                  onClick={handleShare}
                  className="min-h-[44px] px-3.5 py-2.5 rounded-xl border-2 border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white hover:border-pink-500 hover:text-pink-600 dark:hover:text-pink-400 font-bold text-xs sm:text-sm flex items-center gap-1.5 transition-all cursor-pointer"
                  title="Chia sẻ truyện hoặc sao chép liên kết"
                >
                  <Share2 className="w-4 h-4" />
                  <span>{copiedShare ? 'Đã sao chép' : 'Chia sẻ'}</span>
                </button>

                {/* Báo cáo vi phạm */}
                {onOpenReport && (
                  <button
                    onClick={() => onOpenReport(novel)}
                    className="min-w-[44px] min-h-[44px] p-2.5 rounded-xl border-2 border-rose-300 text-rose-600 hover:bg-rose-50 text-xs transition-colors cursor-pointer ml-auto flex items-center justify-center"
                    title="Báo cáo vi phạm truyện"
                  >
                    <Flag className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Main Layout: Left Column (Giới thiệu, Ưu đãi, Danh sách chương) + Right Column (Dịch giả, Đẩy thuyền, Truyện liên quan) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        
        {/* Left / Main Column */}
        <div className="lg:col-span-8 space-y-6">
          {novel.isShortStory && (
            <div className="bg-gradient-to-r from-pink-50 to-rose-50 dark:from-slate-900 dark:to-slate-800 border border-pink-200 dark:border-pink-900/60 rounded-3xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm text-slate-900 dark:text-white">
              <div className="flex items-start sm:items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-2xl bg-pink-100 dark:bg-pink-950/70 text-pink-600 dark:text-pink-400 flex items-center justify-center shrink-0">
                  <BookOpen className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-extrabold text-sm sm:text-base text-slate-900 dark:text-white">
                      Truyện Chữ Trọn Bộ
                    </span>
                    {discountPercent > 0 && !isFullBookUnlocked && (
                      <span className="text-[10px] font-black text-white bg-gradient-to-r from-rose-600 to-amber-500 px-2 py-0.5 rounded-md shadow-xs tabular-nums">
                        Tiết kiệm {discountPercent}%
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 font-medium mt-0.5">
                    {isFullBookUnlocked || isOwnerOrAdmin
                      ? 'Tài khoản của bạn đã có quyền đọc toàn bộ nội dung truyện chữ.'
                      : shortStoryEffectivePrice > 0
                      ? 'Mở khóa một lần để đọc toàn bộ truyện chữ mượt mà, không giới hạn.'
                      : 'Truyện chữ hiện đang mở đọc miễn phí.'}
                  </p>
                  {!isFullBookUnlocked && !isOwnerOrAdmin && shortStoryEffectivePrice > 0 && (
                    <div className="text-xs mt-1 flex items-center gap-2 flex-wrap tabular-nums">
                      {shortStoryListedPrice > shortStoryEffectivePrice && (
                        <span className="line-through text-slate-500 dark:text-slate-400">
                          {formatXu(shortStoryListedPrice)} xu
                        </span>
                      )}
                      <span className="font-extrabold text-pink-600 dark:text-pink-400 text-sm">
                        {formatXu(shortStoryEffectivePrice)} XU
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {!isFullBookUnlocked && !isOwnerOrAdmin && shortStoryEffectivePrice > 0 ? (
                <button
                  type="button"
                  disabled={!firstChapter}
                  onClick={() => {
                    if (firstChapter) {
                      onOpenVipPurchase(
                        { ...novel, chapters: safeChapters.length > 0 ? safeChapters : novel.chapters },
                        firstChapter,
                        'full_book_only'
                      );
                    }
                  }}
                  className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-xl bg-gradient-to-r from-pink-600 to-rose-600 hover:from-pink-500 hover:to-rose-500 disabled:opacity-50 text-white font-extrabold text-xs sm:text-sm shadow-md shadow-pink-600/25 cursor-pointer whitespace-nowrap transition inline-flex items-center justify-center gap-2"
                >
                  <Coins className="w-4 h-4 shrink-0" />
                  <span>
                    {fullBookPricing.hasPurchasedAnySingleChapter
                      ? `MUA PHẦN CÒN LẠI — ${formatXu(fullBookPricing.finalPrice)} XU`
                      : `ĐỌC TRUYỆN CHỮ TRỌN BỘ — ${formatXu(shortStoryEffectivePrice)} XU`}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!firstChapter}
                  onClick={() => {
                    if (firstChapter) {
                      onSelectChapter({ ...novel, chapters: safeChapters }, firstChapter);
                    }
                  }}
                  className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-xl bg-gradient-to-r from-pink-600 to-rose-600 hover:from-pink-500 hover:to-rose-500 disabled:opacity-50 text-white font-extrabold text-xs sm:text-sm shadow-md shadow-pink-600/25 cursor-pointer whitespace-nowrap transition inline-flex items-center justify-center gap-2"
                >
                  <BookOpen className="w-4 h-4 shrink-0" />
                  <span>
                    {isFullBookUnlocked || isOwnerOrAdmin
                      ? 'ĐỌC TRUYỆN CHỮ TRỌN BỘ (ĐÃ MỞ KHÓA)'
                      : 'ĐỌC TRUYỆN CHỮ TRỌN BỘ'}
                  </span>
                </button>
              )}
            </div>
          )}

          {/* Ưu Đãi Trọn Bộ Banner (Combo VIP) - Chỉ hiển thị khi truyện đã Hoàn thành / Full, ẩn khi Đang ra */}
          {!novel.isShortStory && !isFullBookUnlocked && isFull && (
            <div className="bundle-discount-block bg-gradient-to-r from-pink-50 to-rose-50 dark:from-slate-900 dark:to-slate-800 border border-pink-200 dark:border-pink-900/60 rounded-3xl p-5 flex flex-col sm:flex-row items-center justify-between gap-4 shadow-sm text-slate-900 dark:text-white">
              <div className="flex items-center gap-3.5">
                <div className="light-yellow-notice w-11 h-11 rounded-2xl bg-amber-100 dark:bg-amber-100 text-amber-900 dark:text-amber-900 flex items-center justify-center flex-shrink-0 text-xl shadow-xs">
                  🎁
                </div>
                <div>
                  <div className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2 flex-wrap">
                    <span className="text-slate-900 dark:text-white font-extrabold text-sm sm:text-base">
                      {fullBookPricing.hasPurchasedAnySingleChapter
                        ? `Mua Trọn Bộ Phần Còn Lại (${fullBookPricing.remainingVipChaptersCount} chương chưa mua)`
                        : 'Ưu Đãi Trọn Bộ'}
                    </span>
                    {discountPercent > 0 && (
                      <span className="text-[10px] font-black text-white bg-gradient-to-r from-rose-600 to-amber-500 px-2 py-0.5 rounded-full shadow-xs flex items-center gap-1 animate-pulse">
                        <span>🔥</span> Tiết kiệm {discountPercent}%
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 font-medium mt-0.5">
                    {fullBookPricing.hasPurchasedAnySingleChapter
                      ? `Bạn đã mua trước ${fullBookPricing.purchasedVipChaptersCount} chương lẻ. Thanh toán tổng giá ${fullBookPricing.remainingVipChaptersCount} chương VIP còn lại để mở khóa trọn bộ vĩnh viễn.`
                      : 'Mua combo trọn bộ tiết kiệm so với đọc lẻ. Mở khóa vĩnh viễn không giới hạn.'}
                  </p>
                  <div className="text-xs mt-1 text-slate-900 dark:text-white flex items-center gap-2 flex-wrap">
                    {fullBookPricing.hasPurchasedAnySingleChapter ? (
                      <span className="font-extrabold text-pink-600 dark:text-pink-400 text-sm sm:text-base">
                        {formatXu(fullBookPricing.finalPrice)} xu
                      </span>
                    ) : discountPercent > 0 ? (
                      <>
                        <span className="line-through text-slate-500 dark:text-slate-400 mr-2">
                          {formatXu(fullBookPricing.baseFullBookPrice)} xu
                        </span>
                        <span className="font-extrabold text-pink-600 dark:text-pink-400 text-sm sm:text-base">
                          {formatXu(fullBookPricing.finalPrice)} xu
                        </span>
                      </>
                    ) : (
                      <span className="font-extrabold text-pink-600 dark:text-pink-400 text-sm sm:text-base">
                        {formatXu(fullBookPricing.finalPrice)} xu
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <button
                onClick={() => {
                  if (firstChapter) {
                    onOpenVipPurchase(
                      { ...novel, chapters: safeChapters.length > 0 ? safeChapters : novel.chapters },
                      firstChapter,
                      'full_book_only'
                    );
                  }
                }}
                disabled={!firstChapter}
                className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-pink-600 hover:bg-pink-500 disabled:opacity-50 text-white font-extrabold text-xs shadow-md shadow-pink-600/25 cursor-pointer whitespace-nowrap transition-transform hover:scale-102"
              >
                Chốt Đơn &rarr;
              </button>
            </div>
          )}

          {/* 4. "Dưới cùng là danh sách chương truyện" (Chuẩn theo hình 2) */}
          <section 
            ref={chapterSectionRef} 
            id="danh-sach-chuong"
            className="bg-white dark:bg-slate-900 border border-pink-100/80 dark:border-slate-800 rounded-3xl p-6 sm:p-7 shadow-sm transition-colors text-slate-900 dark:text-white"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-pink-100 dark:border-slate-800">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-xl bg-pink-100 dark:bg-pink-950/50 text-pink-500 flex items-center justify-center">
                  <List className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white font-serif">
                    Danh sách chương
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                    Tổng cộng {totalExpectedChapters || safeChapters?.length || 0} chương đã phát hành
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2.5 flex-wrap">
                {/* Search input */}
                <div className="relative">
                  <input
                    type="text"
                    value={searchChapter}
                    onChange={(e) => setSearchChapter(e.target.value)}
                    placeholder="Tìm số hoặc tên chương..."
                    className="bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 focus:border-pink-500 text-xs text-slate-800 dark:text-white placeholder:text-slate-400 rounded-xl py-2 pl-3 pr-8 w-44 sm:w-52 focus:outline-none transition-colors"
                  />
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>

                {/* Sort Toggle */}
                <button
                  onClick={() => setIsAscending(!isAscending)}
                  className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-pink-400 text-xs text-slate-700 dark:text-slate-200 flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <ArrowDownUp className="w-3.5 h-3.5 text-pink-500" />
                  <span>{isAscending ? 'Cũ nhất' : 'Mới nhất'}</span>
                </button>
              </div>
            </div>

            {/* Range pagination buttons (mỗi cụm 50 chương - chỉ tải khi người dùng bấm chọn) */}
            {!searchChapter && totalChunks > 1 && (
              <div className="flex items-center gap-1.5 py-3 text-xs border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400 text-[11px] font-semibold mr-1 flex-shrink-0">
                  Khoảng chương:
                </span>
                {totalChunks > 6 && (
                  <button
                    type="button"
                    onClick={() => rangeScrollRef.current?.scrollBy({ left: -240, behavior: 'smooth' })}
                    className="p-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-pink-100 text-slate-700 dark:text-slate-200 flex-shrink-0 cursor-pointer transition-colors"
                    title="Cuộn sang trái"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                )}
                <div
                  ref={rangeScrollRef}
                  className="flex items-center gap-1.5 overflow-x-auto pb-2 flex-1 chapter-range-scrollbar"
                >
                  {Array.from({ length: totalChunks }, (_, i) => {
                    const start = i * CHUNK_SIZE + 1;
                    const end = Math.min((i + 1) * CHUNK_SIZE, totalExpectedChapters || (i + 1) * CHUNK_SIZE);
                    return (
                      <button
                        key={i}
                        onClick={() => handleSelectRangeTab(i)}
                        className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all whitespace-nowrap flex-shrink-0 cursor-pointer ${
                          selectedRange === i
                            ? 'bg-pink-600 text-white shadow-sm'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 font-medium'
                        }`}
                      >
                        {start} - {end}
                      </button>
                    );
                  })}
                </div>
                {totalChunks > 6 && (
                  <button
                    type="button"
                    onClick={() => rangeScrollRef.current?.scrollBy({ left: 240, behavior: 'smooth' })}
                    className="p-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-pink-100 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex-shrink-0 cursor-pointer transition-colors"
                    title="Cuộn sang phải"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                )}
              </div>
            )}

            {/* Chapter rows list */}
            <div className="divide-y divide-slate-100 dark:divide-slate-800 pt-2 max-h-[700px] overflow-y-auto pr-2 chapter-list-scrollbar">
              {isLoadingChapters || isLoadingMorePage ? (
                <div className="py-14 text-center text-pink-600 text-xs flex flex-col items-center justify-center gap-2.5">
                  <div className="animate-spin w-6 h-6 border-2 border-pink-500 border-t-transparent rounded-full" />
                  <span className="font-semibold text-slate-700 dark:text-slate-300">
                    Đang tải cụm chương {selectedRange * CHUNK_SIZE + 1} - {Math.min((selectedRange + 1) * CHUNK_SIZE, totalExpectedChapters || (selectedRange + 1) * CHUNK_SIZE)}...
                  </span>
                </div>
              ) : (filteredChapters?.length || 0) === 0 ? (
                <div className="py-12 text-center text-slate-400 text-xs space-y-3">
                  <p>
                    {searchChapter.trim()
                      ? 'Không tìm thấy chương khớp trong danh sách đã tải.'
                      : 'Chưa có chương nào trong khoảng này.'}
                  </p>
                  {parsedSearchChapterNum !== null && (
                    <button
                      type="button"
                      disabled={isSearchingSingleChapter}
                      onClick={() => handleLookupSingleChapterByNumber(parsedSearchChapterNum)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-pink-600 hover:bg-pink-500 disabled:opacity-60 text-white font-bold text-xs cursor-pointer transition-colors"
                    >
                      <Search className="w-3.5 h-3.5" />
                      <span>
                        {isSearchingSingleChapter
                          ? `Đang tìm Chương ${parsedSearchChapterNum}...`
                          : `Tải nhanh Chương ${parsedSearchChapterNum}`}
                      </span>
                    </button>
                  )}
                </div>
              ) : (
                (filteredChapters || []).map((chapter) => {
                const isCurrentRead = savedProgress?.chapterNumber === chapter.number;
                const isAlreadyRead = savedProgress && chapter.number < savedProgress.chapterNumber;
                const isUnlocked = checkIsChapterUnlocked(user, novel.id, chapter);

                return (
                  <div
                    key={chapter.id}
                    onClick={() => onSelectChapter({ ...novel, chapters: safeChapters }, chapter)}
                    className={`group py-3.5 px-3 rounded-xl transition-all flex items-center justify-between gap-3 cursor-pointer ${
                      isCurrentRead
                        ? 'bg-pink-50 dark:bg-pink-950/40 text-pink-600 dark:text-pink-300 font-bold'
                        : 'hover:bg-pink-50/60 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <BookOpen className={`w-4 h-4 flex-shrink-0 ${isCurrentRead ? 'text-pink-600' : 'text-slate-400 group-hover:text-pink-500'}`} />
                      
                      <div className="truncate text-xs sm:text-sm flex items-center gap-1.5 flex-wrap">
                        <span className={`font-bold mr-1 ${isCurrentRead ? 'text-pink-600 dark:text-pink-400' : 'text-slate-800 dark:text-white group-hover:text-pink-600 dark:group-hover:text-pink-400'}`}>
                          Chương {chapter.number}
                        </span>
                        <span className="text-slate-600 dark:text-slate-100 truncate">
                          {chapter.title.replace(/^Chương\s*\d+[:.]*\s*/i, '')}
                        </span>
                        {/* 2. ICON AUDIO Ở DANH SÁCH CHƯƠNG: size w-3 h-3 màu vàng/hồng đậm báo hiệu có hỗ trợ âm thanh */}
                        <span 
                          className="inline-flex items-center text-amber-500 dark:text-pink-400 group-hover:scale-110 transition-transform shrink-0" 
                          title="Chương này có hỗ trợ đọc Audio"
                        >
                          <Headphones className="w-3 h-3" />
                        </span>
                      </div>

                      {isCurrentRead && (
                        <span className="bg-pink-600 text-white text-[10px] font-bold px-2 py-0.5 rounded-full flex-shrink-0">
                          Đang đọc
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2 sm:gap-3 flex-shrink-0 flex-wrap justify-end text-xs">
                      {isOwnerOrAdmin && isChapterScheduledPending(chapter) && (
                        <span className="light-yellow-notice text-[11px] px-2 py-0.5 rounded-md flex items-center gap-1 font-bold bg-amber-100 dark:bg-amber-100 text-amber-900 dark:text-amber-900 border border-amber-300 whitespace-nowrap">
                          <Clock className="w-3 h-3 text-amber-900" /> Hẹn giờ: {formatScheduleShort(getChapterPublishAt(chapter))}
                        </span>
                      )}

                      {chapter.isHidden && (
                        <span className="light-yellow-notice text-[11px] px-2 py-0.5 rounded-md flex items-center gap-1 font-bold bg-amber-100 dark:bg-amber-100 text-amber-900 dark:text-amber-900 border border-amber-300">
                          <EyeOff className="w-3 h-3 text-amber-900" /> Đã ẩn
                        </span>
                      )}

                      {isChapterVip(chapter) && (
                        <span className={`text-[11px] px-2 py-0.5 rounded-md flex items-center gap-1 font-bold ${
                          isUnlocked
                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 border border-emerald-200'
                            : 'light-yellow-notice bg-amber-100 text-amber-900 dark:bg-amber-100 dark:text-amber-900 border border-amber-300'
                        }`}>
                          {isUnlocked ? <Unlock className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
                          {isUnlocked ? 'Đã mở' : `${formatXu(getChapterPriceXu(chapter) || chapter.priceXu)} Xu`}
                        </span>
                      )}

                      <span className="text-slate-400 dark:text-slate-400 text-[11px] whitespace-nowrap">
                        {chapter.publishedDate || '09/10/2026'}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
            </div>

            {/* Nút Xem thêm 50 chương (chuyển sang cụm 50 chương tiếp theo) */}
            {!searchChapter && !isLoadingChapters && (selectedRange + 1 < totalChunks || hasMoreChapters) && (
              <div className="pt-4 mt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-center">
                <button
                  type="button"
                  disabled={isLoadingMorePage}
                  onClick={handleLoadNextChunk}
                  className="px-5 py-2.5 rounded-xl bg-pink-50 dark:bg-pink-950/40 hover:bg-pink-600 text-pink-600 dark:text-pink-300 hover:text-white border border-pink-200 dark:border-pink-800/60 text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
                >
                  <span>
                    {isLoadingMorePage
                      ? 'Đang tải thêm chương...'
                      : `Xem thêm chương (${(selectedRange + 1) * CHUNK_SIZE + 1} - ${Math.min((selectedRange + 2) * CHUNK_SIZE, totalExpectedChapters || (selectedRange + 2) * CHUNK_SIZE)})`}
                  </span>
                  <ChevronDown className="w-4 h-4" />
                </button>
              </div>
            )}
          </section>

          {/* Comments Section */}
          <CommentsSection novelId={novel.id} user={user} />
        </div>

        {/* Right Sidebar Column (Chuẩn theo hình 2) */}
        <div className="lg:col-span-4 space-y-6">
          
          {/* Card: Dịch giả / Nhà đăng */}
          <div className="novel-sidebar-card bg-white dark:bg-slate-900 border border-pink-100/80 dark:border-slate-800 rounded-3xl p-6 shadow-sm text-center text-slate-900 dark:text-white">
            <div className="flex items-center justify-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 font-bold mb-4">
              <span>🌸 Dịch giả / Nhà đăng</span>
            </div>

            <div className="w-16 h-16 rounded-full bg-gradient-to-tr from-pink-500 to-rose-400 text-white font-extrabold text-2xl flex items-center justify-center mx-auto shadow-md mb-3">
              {uploaderName.charAt(0).toUpperCase()}
            </div>

            <h3 className="font-black text-base text-slate-950 dark:text-white mb-1">
              {uploaderName}
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 font-medium mb-4">
              Nhà sáng tác &amp; đăng tải truyện tại Đạo Tâm
            </p>

            <div className="flex flex-col gap-2">
              {onOpenDonateNovel && (
                <button
                  onClick={() => onOpenDonateNovel(novel)}
                  className="w-full py-2.5 rounded-xl bg-gradient-to-r from-pink-500 to-rose-600 hover:from-pink-600 hover:to-rose-700 text-white font-black text-xs shadow-md shadow-pink-500/20 flex items-center justify-center gap-1.5 transition-all cursor-pointer hover:scale-101"
                >
                  <span>🎁</span>
                  <span>Tặng Xu Cho Người Đăng</span>
                </button>
              )}

              <button
                onClick={() => onOpenAuthorShowcase && onOpenAuthorShowcase(uploaderName, 'editor')}
                className="w-full py-2 rounded-xl border border-pink-300 dark:border-pink-900/60 hover:border-pink-500 text-slate-900 dark:text-white hover:bg-pink-50 dark:hover:bg-slate-800 font-bold text-xs transition-colors cursor-pointer"
              >
                Xem trang cá nhân
              </button>
            </div>
          </div>

          {/* Bảng Vàng Ủng Hộ (Xác nhận thực tế qua lại giữa độc giả và người đăng truyện) */}
          <div className="novel-sidebar-card bg-white dark:bg-slate-900 border border-pink-100/80 dark:border-slate-800 rounded-3xl p-5 shadow-sm text-slate-900 dark:text-white">
            <div className="flex items-center justify-between mb-3.5 pb-2.5 border-b border-pink-100 dark:border-slate-800">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                <span className="text-base">💝</span>
                <span>Bảng Vàng Ủng Hộ</span>
              </div>
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-pink-100 text-pink-700 dark:bg-pink-950 dark:text-pink-300">
                {novelDonations?.length || 0} lượt
              </span>
            </div>

            {(novelDonations?.length || 0) > 0 ? (
              <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
                {(novelDonations || []).map((dn) => (
                  <div 
                    key={dn.id} 
                    className="p-2.5 rounded-xl bg-pink-50/60 dark:bg-slate-800/80 border border-pink-100 dark:border-slate-700 text-xs flex flex-col gap-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-900 dark:text-white truncate">
                        {dn.donorName}
                      </span>
                      <span className="font-black text-rose-600 dark:text-rose-400 whitespace-nowrap flex items-center gap-0.5">
                        <Coins className="w-3 h-3 inline" />
                        +{formatXu(dn.amountXu)} Xu
                      </span>
                    </div>
                    {dn.message && (
                      <p className="text-[11px] text-slate-600 dark:text-slate-300 italic line-clamp-2">
                        "{dn.message}"
                      </p>
                    )}
                    <span className="text-[10px] text-slate-400 dark:text-slate-400">
                      {new Date(dn.createdAt).toLocaleDateString('vi-VN')}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center py-4 text-xs text-slate-400 dark:text-slate-400">
                <p className="mb-2">Chưa có lượt tặng Xu nào.</p>
                {onOpenDonateNovel && (
                  <button
                    onClick={() => onOpenDonateNovel(novel)}
                    className="text-pink-600 dark:text-pink-400 hover:text-pink-700 dark:hover:text-pink-300 font-bold underline cursor-pointer"
                  >
                    Hãy là người đầu tiên tặng Xu!
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Card: Truyện liên quan */}
          {(relatedNovels?.length || 0) > 0 && (
            <div className="bg-white dark:bg-slate-900 border border-pink-100/80 dark:border-slate-800 rounded-3xl p-6 shadow-sm">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white mb-4">
                <Heart className="w-4 h-4 text-pink-500" />
                <span>Truyện liên quan</span>
              </div>

              <div className="space-y-3.5">
                {(relatedNovels || []).map((item) => (
                  <div
                    key={item.id}
                    onClick={() => onSelectNovel && onSelectNovel(item)}
                    className="flex items-center gap-3 group cursor-pointer"
                  >
                    <img
                      src={item.coverImage || 'https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?auto=format&fit=crop&w=200&q=80'}
                      alt={item.title}
                      className="w-12 h-16 rounded-lg object-cover flex-shrink-0 shadow-sm group-hover:scale-105 transition-transform"
                    />
                    <div className="min-w-0 flex-1">
                      <h4 className="font-bold text-xs text-slate-900 dark:text-white group-hover:text-pink-600 truncate transition-colors">
                        {item.title}
                      </h4>
                      <span className="inline-block text-[10px] text-pink-600 dark:text-pink-400 font-semibold bg-pink-50 dark:bg-pink-950/40 px-1.5 py-0.2 rounded mt-1">
                        {item?.categories?.[0] || (item as any)?.genres?.[0] || 'Ngôn Tình'}
                      </span>
                      <div className="text-[11px] text-slate-400 mt-1 flex items-center gap-1">
                        <Eye className="w-3 h-3" />
                        <span>{formatNumber(item.views)} lượt đọc</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

        </div>
      </div>

      {/* Modal Xác Nhận Xóa Vĩnh Viễn Truyện */}
      {showDeleteConfirm && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-rose-500/50 rounded-3xl p-6 shadow-2xl space-y-4 animate-in zoom-in-95">
            <div className="w-12 h-12 rounded-2xl bg-rose-500/20 text-rose-500 flex items-center justify-center border border-rose-500/40 mx-auto">
              <AlertTriangle className="w-6 h-6" />
            </div>

            <div className="text-center space-y-2">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Xác Nhận Xóa Vĩnh Viễn Truyện?
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                Bạn có chắc chắn muốn xóa tác phẩm <strong className="text-rose-500">"{novel.title}"</strong> không?
              </p>
              <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/50 rounded-2xl text-[11px] text-rose-700 dark:text-rose-300 text-left">
                ⚠️ <strong>Cảnh báo:</strong> Thao tác này sẽ xóa vĩnh viễn toàn bộ chương của tác phẩm khỏi cơ sở dữ liệu và ứng dụng. Không thể khôi phục sau khi xóa.
              </div>
            </div>

            <div className="flex items-center gap-3 pt-2">
              <button
                onClick={() => setShowDeleteConfirm(false)}
                className="flex-1 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-semibold cursor-pointer"
              >
                Hủy Bỏ
              </button>
              <button
                onClick={() => {
                  if (onDeleteNovel) {
                    onDeleteNovel(novel.id);
                  }
                  setShowDeleteConfirm(false);
                  onBack();
                }}
                className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold shadow-lg shadow-rose-600/30 cursor-pointer flex items-center justify-center gap-1.5"
              >
                <Trash2 className="w-4 h-4" />
                Xóa Vĩnh Viễn
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
