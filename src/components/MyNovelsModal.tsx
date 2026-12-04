import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Novel, UserProfile } from '../types';
import {
  doesNovelBelongToUser,
  getNovelPublicVisibilityInfo,
  formatScheduleShort,
} from '../utils/rulesAndVoices';
import { auth, db } from '../firebase/config';
import { doc, getDoc } from 'firebase/firestore';
import { fetchUserOwnedNovelsFromFirestore } from '../firebase/services';
import {
  Search,
  Plus,
  BookOpen,
  Home,
  ArrowLeft,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Eye,
  EyeOff,
  Clock,
  Calendar,
} from 'lucide-react';

interface MyNovelsModalProps {
  isOpen: boolean;
  isPageView?: boolean;
  onClose: () => void;
  user: UserProfile;
  novels: Novel[];
  onOpenSubmitNovel: () => void;
  onEditNovel: (novel: Novel) => void;
  onViewNovel: (novel: Novel) => void;
  onViewChapterList: (novel: Novel) => void;
  onBatchUploadChapters: (novel: Novel) => void;
  onAddNewChapter: (novel: Novel) => void;
  onManageComments: (novel: Novel) => void;
  onToggleHideNovel: (novelId: string) => Promise<void> | void;
  togglingHideNovelIds?: Set<string>;
  onDeleteNovel: (novelId: string) => void;
  onUpdateNovelFlags?: (novelId: string, flags: {
    isSensitive?: boolean;
    isOriginal?: boolean;
    isCompleted?: boolean;
  }) => Promise<void> | void;
}

const ITEMS_PER_PAGE = 25;

export const MyNovelsModal: React.FC<MyNovelsModalProps> = ({
  isOpen,
  isPageView: _isPageView = true,
  onClose,
  user,
  novels,
  onOpenSubmitNovel,
  onEditNovel,
  onViewNovel,
  onViewChapterList,
  onBatchUploadChapters,
  onAddNewChapter,
  onManageComments,
  onToggleHideNovel,
  togglingHideNovelIds,
  onDeleteNovel,
  onUpdateNovelFlags,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [confirmDeleteNovel, setConfirmDeleteNovel] = useState<Novel | null>(null);
  const [fallbackOwnedNovels, setFallbackOwnedNovels] = useState<Novel[]>([]);
  const [isLoadingFallback, setIsLoadingFallback] = useState(false);
  const [profileExtraNames, setProfileExtraNames] = useState<string[]>([]);
  const [lockingFlagKeys, setLockingFlagKeys] = useState<Set<string>>(new Set());
  const lockingFlagKeysRef = useRef<Set<string>>(new Set());
  const fetchedProfileUidRef = useRef<string | null>(null);
  const hasFetchedOwnedFallbackRef = useRef<string | null>(null);
  const [localFlags, setLocalFlags] = useState<{
    [novelId: string]: {
      isSensitive?: boolean;
      isOriginal?: boolean;
      isCompleted?: boolean;
    };
  }>({});

  const fbUid = auth.currentUser?.uid;
  const fbEmail = auth.currentUser?.email;
  const fbDisplayName = auth.currentUser?.displayName;

  const extraNameCandidates = useMemo(
    () =>
      Array.from(
        new Set(
          [fbDisplayName, ...profileExtraNames].filter(
            (v): v is string => typeof v === 'string' && v.trim().length > 0
          )
        )
      ),
    [fbDisplayName, profileExtraNames]
  );

  // Đọc đúng 1 lần tên hồ sơ từ collection `users` nếu chưa có (chống lặp vô hạn bằng ref)
  useEffect(() => {
    const currentUser = auth.currentUser;
    if (!isOpen || !currentUser) return;
    const targetUid =
      (currentUser.uid && currentUser.uid !== 'guest' ? currentUser.uid : '') ||
      (user?.id && user.id !== 'guest' ? user.id : '');
    if (!targetUid || fetchedProfileUidRef.current === targetUid) return;
    fetchedProfileUidRef.current = targetUid;

    let active = true;
    getDoc(doc(db, 'users', targetUid))
      .then((snap) => {
        if (!active || !snap.exists()) return;
        const data = snap.data() as any;
        const foundNames = [
          data?.displayName,
          data?.name,
          data?.penName,
          data?.teamName,
        ].filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
        if (foundNames.length > 0) {
          setProfileExtraNames(foundNames);
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [isOpen, fbUid, user?.id]);

  // Lọc TRƯỚC trên toàn bộ danh sách metadata truyện dùng chung (0 Firestore Reads)
  const matchedFromProps = useMemo(() => {
    const safeList = Array.isArray(novels) ? novels : [];
    return safeList.filter((n) =>
      doesNovelBelongToUser(n, user, fbUid, fbEmail, extraNameCandidates)
    );
  }, [novels, user, fbUid, fbEmail, extraNameCandidates]);

  // Truy vấn dự phòng (khóa ref đúng 1 lần/phiên tài khoản, không lặp, không onSnapshot)
  useEffect(() => {
    if (!isOpen) return;
    const safePropsCount = Array.isArray(novels) ? novels.length : 0;
    // Nếu kho metadata chung đã tải đầy đủ (> 0) và đã có truyện khớp thì không cần đọc thêm
    if (safePropsCount > 0 && matchedFromProps.length > 0) return;

    const uidList = [user?.id, fbUid].filter((v): v is string => Boolean(v && v !== 'guest'));
    const emailList = [user?.email, fbEmail].filter((v): v is string => Boolean(v && v.trim()));
    const nameList = [user?.displayName, ...extraNameCandidates].filter(
      (v): v is string => Boolean(v && v.trim())
    );
    if (uidList.length === 0 && emailList.length === 0 && nameList.length === 0) return;

    const fetchKey = `${uidList.join('|')}::${emailList.join('|')}::${nameList.join('|')}`;
    if (hasFetchedOwnedFallbackRef.current === fetchKey) return;
    hasFetchedOwnedFallbackRef.current = fetchKey;

    let active = true;
    setIsLoadingFallback(true);
    fetchUserOwnedNovelsFromFirestore({
      userIds: uidList,
      emails: emailList,
      names: nameList,
    })
      .then((list) => {
        if (active && Array.isArray(list) && list.length > 0) {
          setFallbackOwnedNovels(list);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setIsLoadingFallback(false);
      });

    return () => {
      active = false;
    };
  }, [isOpen, novels, matchedFromProps.length, user?.id, user?.email, user?.displayName, fbUid, fbEmail, extraNameCandidates]);

  // Hợp nhất không trùng lặp tất cả truyện thuộc tài khoản, sắp xếp mới cập nhật trước khi phân trang (25 bộ/trang)
  const userNovels = useMemo(() => {
    const byId = new Map<string, Novel>();
    for (const n of matchedFromProps) {
      if (n?.id) byId.set(n.id, n);
    }
    for (const n of fallbackOwnedNovels) {
      if (
        n?.id &&
        !byId.has(n.id) &&
        doesNovelBelongToUser(n, user, fbUid, fbEmail, extraNameCandidates)
      ) {
        byId.set(n.id, n);
      }
    }
    return Array.from(byId.values()).sort(
      (a, b) =>
        Number(b.updatedAt || b.lastChapterUpdatedAt || b.createdAt || 0) -
        Number(a.updatedAt || a.lastChapterUpdatedAt || a.createdAt || 0)
    );
  }, [matchedFromProps, fallbackOwnedNovels, user, fbUid, fbEmail, extraNameCandidates]);

  const filteredNovels = useMemo(() => {
    if (!searchTerm.trim()) return userNovels;
    const term = searchTerm.toLowerCase().trim();
    return userNovels.filter(
      (n) =>
        (n.title || '').toLowerCase().includes(term) ||
        (n.author || '').toLowerCase().includes(term) ||
        (n.editor && n.editor.toLowerCase().includes(term)) ||
        (n.uploaderName && n.uploaderName.toLowerCase().includes(term))
    );
  }, [userNovels, searchTerm]);

  const totalPages = Math.max(1, Math.ceil(filteredNovels.length / ITEMS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, userNovels.length]);

  const paginatedNovels = useMemo(() => {
    const start = (safePage - 1) * ITEMS_PER_PAGE;
    return filteredNovels.slice(start, start + ITEMS_PER_PAGE);
  }, [filteredNovels, safePage]);

  if (!isOpen) return null;

  const formatDate = (timestamp?: number) => {
    if (!timestamp) return 'Đang cập nhật';
    const d = new Date(timestamp);
    if (isNaN(d.getTime())) return 'Đang cập nhật';
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const year = d.getFullYear();
    return `${day}/${month}/${year}`;
  };

  const handleToggle = async (
    novel: Novel,
    field: 'isSensitive' | 'isOriginal' | 'isCompleted'
  ) => {
    const lockKey = `${novel.id}:${field}`;
    if (lockingFlagKeysRef.current.has(lockKey)) return;

    const current = localFlags[novel.id]?.[field] !== undefined
      ? localFlags[novel.id][field]
      : field === 'isCompleted'
      ? (novel.status === 'Hoàn thành' || novel.status === 'Full')
      : Boolean((novel as any)[field]);

    const nextVal = !current;

    lockingFlagKeysRef.current.add(lockKey);
    setLockingFlagKeys(new Set(lockingFlagKeysRef.current));

    setLocalFlags((prev) => ({
      ...prev,
      [novel.id]: {
        ...prev[novel.id],
        [field]: nextVal,
      },
    }));

    try {
      if (onUpdateNovelFlags) {
        await onUpdateNovelFlags(novel.id, { [field]: nextVal });
      }
    } finally {
      setTimeout(() => {
        lockingFlagKeysRef.current.delete(lockKey);
        setLockingFlagKeys(new Set(lockingFlagKeysRef.current));
      }, 350);
    }
  };

  const handleQuickToggleHide = async (novelId: string) => {
    const lockKey = `${novelId}:isHidden`;
    if (lockingFlagKeysRef.current.has(lockKey) || togglingHideNovelIds?.has(novelId)) return;
    lockingFlagKeysRef.current.add(lockKey);
    setLockingFlagKeys(new Set(lockingFlagKeysRef.current));
    try {
      await onToggleHideNovel(novelId);
    } finally {
      lockingFlagKeysRef.current.delete(lockKey);
      setLockingFlagKeys(new Set(lockingFlagKeysRef.current));
    }
  };

  const getNovelFlags = (novel: Novel) => {
    const flags = localFlags[novel.id] || {};
    return {
      isSensitive: flags.isSensitive !== undefined ? flags.isSensitive : Boolean(novel.isSensitive),
      isOriginal: flags.isOriginal !== undefined ? flags.isOriginal : Boolean(novel.isOriginal),
      isCompleted:
        flags.isCompleted !== undefined
          ? flags.isCompleted
          : novel.status === 'Hoàn thành' || novel.status === 'Full',
    };
  };

  return (
    <div className="w-full min-h-[80vh] bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 animate-in fade-in duration-200 overflow-x-hidden">
      {/* 1. Header Toolbar */}
      <div className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 sm:px-8 py-3.5">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row md:items-center justify-between gap-3.5">
          {/* Breadcrumbs */}
          <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold flex-wrap">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 text-slate-800 dark:text-slate-200 hover:text-rose-600 transition cursor-pointer min-h-[40px]"
            >
              <span>Tủ truyện</span>
              <Home className="w-3.5 h-3.5 text-slate-500" />
            </button>
            <span className="text-slate-400">&gt;</span>
            <span className="text-slate-600 dark:text-slate-400">Truyện của bạn</span>
            <span className="ml-1 px-2.5 py-0.5 rounded-full bg-pink-50 dark:bg-pink-100 !text-[#9D174D] border border-pink-200 text-xs font-bold">
              {userNovels.length} bộ
            </span>
          </div>

          {/* Action Row: Search input + RED Button */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 sm:gap-3 w-full md:w-auto">
            <div className="relative flex-1 sm:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                placeholder="Tìm truyện..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full min-h-[44px] pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[16px] sm:text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-rose-500 focus:border-rose-500"
              />
            </div>

            <button
              type="button"
              onClick={onOpenSubmitNovel}
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#ef4444] hover:bg-[#dc2626] active:bg-[#b91c1c] text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 shadow-sm transition-all duration-150 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>Thêm truyện mới</span>
            </button>
          </div>
        </div>
      </div>

      {/* 2. Main Body Content */}
      <div className="max-w-7xl mx-auto px-3.5 sm:px-8 py-5 sm:py-6">
        <div className="mb-4 flex items-center justify-between gap-2 flex-wrap">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 transition cursor-pointer min-h-[44px]"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Quay lại trang trước</span>
          </button>

          {filteredNovels.length > ITEMS_PER_PAGE && (
            <span className="text-xs text-slate-500 font-medium">
              Trang {safePage} / {totalPages} ({filteredNovels.length} bộ)
            </span>
          )}
        </div>

        {isLoadingFallback && userNovels.length === 0 ? (
          <div className="py-20 text-center text-slate-400 bg-slate-50/50 dark:bg-slate-800/30 rounded-2xl border border-slate-200 dark:border-slate-800 flex flex-col items-center justify-center gap-3 p-6">
            <Loader2 className="w-8 h-8 animate-spin text-pink-600" />
            <p className="text-xs font-medium">Đang đồng bộ danh sách truyện của bạn...</p>
          </div>
        ) : userNovels.length === 0 ? (
          <div className="py-20 text-center text-slate-400 bg-slate-50/50 dark:bg-slate-800/30 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 flex flex-col items-center justify-center p-6">
            <BookOpen className="w-14 h-14 text-slate-300 dark:text-slate-700 mb-3" />
            <h3 className="text-base font-bold text-slate-700 dark:text-slate-200 mb-1">
              Bạn chưa đăng truyện nào
            </h3>
            <p className="text-xs text-slate-500 max-w-md mb-6 leading-relaxed">
              Các tác phẩm bạn tạo sẽ xuất hiện tại đây cùng công cụ quản lý chương, bình luận, và phân bổ quyền tác giả.
            </p>
            <button
              type="button"
              onClick={onOpenSubmitNovel}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#ef4444] hover:bg-[#dc2626] text-white font-bold text-xs flex items-center gap-2 shadow-md cursor-pointer transition-all duration-150"
            >
              <Plus className="w-4 h-4" />
              <span>Thêm truyện mới</span>
            </button>
          </div>
        ) : filteredNovels.length === 0 ? (
          <div className="py-16 text-center text-slate-400 bg-slate-50 dark:bg-slate-800/40 rounded-xl px-4">
            <p className="text-xs">Không tìm thấy truyện phù hợp với từ khóa "{searchTerm}".</p>
          </div>
        ) : (
          <>
            {/* MOBILE CARD VIEW (< md) */}
            <div className="md:hidden space-y-3.5">
              {paginatedNovels.map((novel) => {
                const { isSensitive, isOriginal, isCompleted } = getNovelFlags(novel);
                const isLockSensitive = lockingFlagKeys.has(`${novel.id}:isSensitive`);
                const isLockOriginal = lockingFlagKeys.has(`${novel.id}:isOriginal`);
                const isLockCompleted = lockingFlagKeys.has(`${novel.id}:isCompleted`);
                const isLockHidden =
                  lockingFlagKeys.has(`${novel.id}:isHidden`) || Boolean(togglingHideNovelIds?.has(novel.id));
                const visibilityInfo = getNovelPublicVisibilityInfo(novel);

                return (
                  <div
                    key={novel.id}
                    className="w-full min-w-0 max-w-full overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 sm:p-4 shadow-xs space-y-3.5"
                  >
                    {/* Header Row: Cover + Info */}
                    <div className="flex items-start gap-3 min-w-0">
                      <img
                        src={novel.coverImage || ''}
                        alt={novel.title}
                        referrerPolicy="no-referrer"
                        className="w-16 h-24 object-cover rounded-xl shadow-xs border border-slate-200 dark:border-slate-700 shrink-0 bg-slate-100 dark:bg-slate-800"
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).style.visibility = 'hidden';
                        }}
                      />
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <h3 className="font-bold text-slate-900 dark:text-white text-sm leading-snug line-clamp-2 break-words">
                          {novel.title}
                        </h3>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {visibilityInfo.isManuallyHidden ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 dark:bg-rose-900/70 dark:text-rose-100 border border-rose-300 dark:border-rose-700">
                              <EyeOff className="w-3 h-3" /> Đang ẩn
                            </span>
                          ) : visibilityInfo.isScheduledPending ? (
                            <span className="light-yellow-notice inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 dark:bg-amber-100 text-amber-900 dark:text-amber-900 border border-amber-300">
                              <Clock className="w-3 h-3 text-amber-900" />
                              Đang hẹn giờ{visibilityInfo.nextScheduledAt ? ` (${formatScheduleShort(visibilityInfo.nextScheduledAt)})` : ''}
                            </span>
                          ) : !visibilityInfo.hasPublicChapter ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-600">
                              Chưa có chương
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200 border border-emerald-300 dark:border-emerald-700">
                              <Eye className="w-3 h-3" /> Công khai
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                          <span className="inline-flex items-center gap-1">
                            <Eye className="w-3.5 h-3.5" />
                            {(novel.views || 0).toLocaleString('vi-VN')}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Calendar className="w-3.5 h-3.5" />
                            {formatDate(novel.updatedAt)}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => onViewNovel(novel)}
                          className="inline-flex items-center text-pink-600 dark:text-pink-400 hover:underline font-bold text-xs cursor-pointer py-1"
                        >
                          Xem truyện
                        </button>
                      </div>
                    </div>

                    {/* 3 Switch Toggles */}
                    <div className="space-y-1 pt-2 border-t border-slate-100 dark:border-slate-800">
                      <button
                        type="button"
                        disabled={isLockSensitive}
                        onClick={() => handleToggle(novel, 'isSensitive')}
                        className="w-full min-h-[44px] flex items-center gap-3 text-left cursor-pointer disabled:opacity-60"
                      >
                        <span
                          className={`relative inline-flex items-center h-5 w-9 shrink-0 rounded-full transition-colors duration-200 ${
                            isSensitive ? 'bg-[#0088ff]' : 'bg-slate-300 dark:bg-slate-700'
                          }`}
                        >
                          <span
                            className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition duration-200 ${
                              isSensitive ? 'translate-x-4.5' : 'translate-x-0.5'
                            }`}
                          />
                        </span>
                        <span className="text-xs text-slate-700 dark:text-slate-300 leading-snug">
                          Truyện có sử dụng một số từ ngữ nhạy cảm
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={isLockOriginal}
                        onClick={() => handleToggle(novel, 'isOriginal')}
                        className="w-full min-h-[44px] flex items-center gap-3 text-left cursor-pointer disabled:opacity-60"
                      >
                        <span
                          className={`relative inline-flex items-center h-5 w-9 shrink-0 rounded-full transition-colors duration-200 ${
                            isOriginal ? 'bg-[#0088ff]' : 'bg-slate-300 dark:bg-slate-700'
                          }`}
                        >
                          <span
                            className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition duration-200 ${
                              isOriginal ? 'translate-x-4.5' : 'translate-x-0.5'
                            }`}
                          />
                        </span>
                        <span className="text-xs text-slate-700 dark:text-slate-300 leading-snug">
                          Truyện sáng tác
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={isLockCompleted}
                        onClick={() => handleToggle(novel, 'isCompleted')}
                        className="w-full min-h-[44px] flex items-center gap-3 text-left cursor-pointer disabled:opacity-60"
                      >
                        <span
                          className={`relative inline-flex items-center h-5 w-9 shrink-0 rounded-full transition-colors duration-200 ${
                            isCompleted ? 'bg-[#0088ff]' : 'bg-slate-300 dark:bg-slate-700'
                          }`}
                        >
                          <span
                            className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition duration-200 ${
                              isCompleted ? 'translate-x-4.5' : 'translate-x-0.5'
                            }`}
                          />
                        </span>
                        <span className="text-xs text-slate-700 dark:text-slate-300 leading-snug">
                          Hoàn thành
                        </span>
                      </button>
                    </div>

                    {/* 6 Action Buttons (2-col touch grid >= 44px) */}
                    <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={() => onEditNovel(novel)}
                        className="min-h-[44px] py-2 px-3 rounded-xl bg-[#0088ff] hover:bg-blue-600 text-white text-xs font-bold transition text-center cursor-pointer shadow-2xs"
                      >
                        Chỉnh sửa
                      </button>
                      <button
                        type="button"
                        onClick={() => onViewChapterList(novel)}
                        className="min-h-[44px] py-2 px-3 rounded-xl bg-[#f59e0b] hover:bg-amber-400 text-slate-950 dark:!text-slate-950 text-xs font-bold transition text-center cursor-pointer shadow-2xs"
                      >
                        Danh sách chương
                      </button>
                      <button
                        type="button"
                        onClick={() => onBatchUploadChapters(novel)}
                        className="min-h-[44px] py-2 px-3 rounded-xl bg-[#00bcd4] hover:bg-cyan-600 text-white text-xs font-bold transition text-center cursor-pointer shadow-2xs"
                      >
                        Đăng nhiều chương
                      </button>
                      <button
                        type="button"
                        onClick={() => onAddNewChapter(novel)}
                        className="min-h-[44px] py-2 px-3 rounded-xl bg-[#455a64] hover:bg-slate-700 text-white text-xs font-bold transition text-center cursor-pointer shadow-2xs"
                      >
                        Đăng chương mới
                      </button>
                      <button
                        type="button"
                        onClick={() => onManageComments(novel)}
                        className="min-h-[44px] py-2 px-3 rounded-xl bg-[#10b981] hover:bg-emerald-600 text-white text-xs font-bold transition text-center cursor-pointer shadow-2xs"
                      >
                        Quản lý bình luận
                      </button>
                      <button
                        type="button"
                        disabled={isLockHidden}
                        onClick={() => handleQuickToggleHide(novel.id)}
                        className={`min-h-[44px] py-2 px-3 rounded-xl text-xs font-bold transition text-center cursor-pointer shadow-2xs flex items-center justify-center gap-1.5 disabled:opacity-60 disabled:cursor-not-allowed ${
                          novel.isHidden
                            ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                            : 'bg-slate-700 hover:bg-slate-800 text-white'
                        }`}
                      >
                        {novel.isHidden ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                        <span>{isLockHidden ? 'Đang lưu...' : novel.isHidden ? 'Hiện truyện' : 'Ẩn truyện'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteNovel(novel)}
                        className="min-h-[44px] py-2 px-3 rounded-xl bg-[#ef4444] hover:bg-rose-600 text-white text-xs font-bold transition text-center cursor-pointer shadow-2xs"
                      >
                        Xoá truyện
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* DESKTOP TABLE VIEW (>= md) */}
            <div className="hidden md:block overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs">
              <table className="w-full text-left text-xs sm:text-sm border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[12px] font-bold text-slate-700 dark:text-slate-300 bg-[#f8fafc] dark:bg-slate-800/80">
                    <th className="py-3 px-4 w-64">Truyện</th>
                    <th className="py-3 px-4 text-center w-28">Hình ảnh</th>
                    <th className="py-3 px-4 text-center w-24">Lượt xem</th>
                    <th className="py-3 px-4 min-w-[300px]">Trạng thái</th>
                    <th className="py-3 px-4 text-center w-28">Ngày cập nhật</th>
                    <th className="py-3 px-4 text-center w-36">Hành động</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {paginatedNovels.map((novel) => {
                    const { isSensitive, isOriginal, isCompleted } = getNovelFlags(novel);
                    const isLockSensitive = lockingFlagKeys.has(`${novel.id}:isSensitive`);
                    const isLockOriginal = lockingFlagKeys.has(`${novel.id}:isOriginal`);
                    const isLockCompleted = lockingFlagKeys.has(`${novel.id}:isCompleted`);
                    const isLockHidden =
                      lockingFlagKeys.has(`${novel.id}:isHidden`) || Boolean(togglingHideNovelIds?.has(novel.id));
                    const visibilityInfo = getNovelPublicVisibilityInfo(novel);

                    return (
                      <tr key={novel.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition">
                        {/* 1. Tên truyện */}
                        <td className="py-4 px-4 align-top">
                          <p className="font-bold text-slate-900 dark:text-white line-clamp-2 text-xs sm:text-sm mb-1 leading-snug">
                            {novel.title}
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
                            {visibilityInfo.isManuallyHidden ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 dark:bg-rose-900/70 dark:text-rose-100 border border-rose-300 dark:border-rose-700">
                                <EyeOff className="w-3 h-3" /> Đang ẩn
                              </span>
                            ) : visibilityInfo.isScheduledPending ? (
                              <span className="light-yellow-notice inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 dark:bg-amber-100 text-amber-900 dark:text-amber-900 border border-amber-300">
                                <Clock className="w-3 h-3 text-amber-900" />
                                Đang hẹn giờ{visibilityInfo.nextScheduledAt ? ` (${formatScheduleShort(visibilityInfo.nextScheduledAt)})` : ''}
                              </span>
                            ) : !visibilityInfo.hasPublicChapter ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-600">
                                Chưa có chương
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200 border border-emerald-300 dark:border-emerald-700">
                                <Eye className="w-3 h-3" /> Công khai
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => onViewNovel(novel)}
                            className="text-[#0ea5e9] hover:underline font-bold text-xs inline-block cursor-pointer"
                          >
                            Xem truyện
                          </button>
                        </td>

                        {/* 2. Hình ảnh */}
                        <td className="py-4 px-4 align-top text-center">
                          <img
                            src={novel.coverImage || 'https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?auto=format&fit=crop&w=200&q=80'}
                            alt={novel.title}
                            className="w-14 h-20 object-cover rounded-md shadow-xs mx-auto border border-slate-200 dark:border-slate-700"
                            onError={(e) => {
                              (e.target as HTMLImageElement).src = 'https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?auto=format&fit=crop&w=200&q=80';
                            }}
                          />
                        </td>

                        {/* 3. Lượt xem */}
                        <td className="py-4 px-4 align-top text-center font-medium text-slate-700 dark:text-slate-300">
                          {(novel.views || 0).toLocaleString('vi-VN')}
                        </td>

                        {/* 4. Trạng thái (3 Switch Toggles) */}
                        <td className="py-4 px-4 align-top">
                          <div className="space-y-2.5">
                            <label className={`flex items-center gap-2.5 select-none ${isLockSensitive ? 'opacity-60 pointer-events-none' : 'cursor-pointer'}`}>
                              <span
                                onClick={() => handleToggle(novel, 'isSensitive')}
                                className={`relative inline-flex items-center h-4.5 w-8 shrink-0 rounded-full transition-colors duration-200 ease-in-out cursor-pointer ${
                                  isSensitive ? 'bg-[#0088ff]' : 'bg-slate-300 dark:bg-slate-700'
                                }`}
                              >
                                <span
                                  className={`pointer-events-none inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition duration-200 ease-in-out ${
                                    isSensitive ? 'translate-x-4' : 'translate-x-0.5'
                                  }`}
                                />
                              </span>
                              <span className="text-[11.5px] text-slate-600 dark:text-slate-300 leading-tight">
                                Truyện có sử dụng một số từ ngữ nhạy cảm (bạo lực, kích thích,...)
                              </span>
                            </label>

                            <label className={`flex items-center gap-2.5 select-none ${isLockOriginal ? 'opacity-60 pointer-events-none' : 'cursor-pointer'}`}>
                              <span
                                onClick={() => handleToggle(novel, 'isOriginal')}
                                className={`relative inline-flex items-center h-4.5 w-8 shrink-0 rounded-full transition-colors duration-200 ease-in-out cursor-pointer ${
                                  isOriginal ? 'bg-[#0088ff]' : 'bg-slate-300 dark:bg-slate-700'
                                }`}
                              >
                                <span
                                  className={`pointer-events-none inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition duration-200 ease-in-out ${
                                    isOriginal ? 'translate-x-4' : 'translate-x-0.5'
                                  }`}
                                />
                              </span>
                              <span className="text-[11.5px] text-slate-600 dark:text-slate-300 leading-tight">
                                Truyện sáng tác
                              </span>
                            </label>

                            <label className={`flex items-center gap-2.5 select-none ${isLockCompleted ? 'opacity-60 pointer-events-none' : 'cursor-pointer'}`}>
                              <span
                                onClick={() => handleToggle(novel, 'isCompleted')}
                                className={`relative inline-flex items-center h-4.5 w-8 shrink-0 rounded-full transition-colors duration-200 ease-in-out cursor-pointer ${
                                  isCompleted ? 'bg-[#0088ff]' : 'bg-slate-300 dark:bg-slate-700'
                                }`}
                              >
                                <span
                                  className={`pointer-events-none inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition duration-200 ease-in-out ${
                                    isCompleted ? 'translate-x-4' : 'translate-x-0.5'
                                  }`}
                                />
                              </span>
                              <span className="text-[11.5px] text-slate-600 dark:text-slate-300 leading-tight">
                                Hoàn thành
                              </span>
                            </label>
                          </div>
                        </td>

                        {/* 5. Ngày cập nhật */}
                        <td className="py-4 px-4 align-top text-center text-slate-600 dark:text-slate-400 text-xs">
                          {formatDate(novel.updatedAt)}
                        </td>

                        {/* 6. Hành động */}
                        <td className="py-4 px-4 align-top">
                          <div className="flex flex-col gap-1.5 w-32 mx-auto">
                            <button
                              type="button"
                              onClick={() => onEditNovel(novel)}
                              className="w-full py-1.5 px-3 rounded-full bg-[#0088ff] hover:bg-blue-600 text-white text-[11px] font-bold transition text-center cursor-pointer shadow-2xs"
                            >
                              Chỉnh sửa
                            </button>
                            <button
                              type="button"
                              onClick={() => onViewChapterList(novel)}
                              className="w-full py-1.5 px-3 rounded-full bg-[#f59e0b] hover:bg-amber-400 text-slate-950 dark:!text-slate-950 text-[11px] font-bold transition text-center cursor-pointer shadow-2xs"
                            >
                              Danh sách chương
                            </button>
                            <button
                              type="button"
                              onClick={() => onBatchUploadChapters(novel)}
                              className="w-full py-1.5 px-3 rounded-full bg-[#00bcd4] hover:bg-cyan-600 text-white text-[11px] font-bold transition text-center cursor-pointer shadow-2xs"
                            >
                              Đăng nhiều chương
                            </button>
                            <button
                              type="button"
                              onClick={() => onAddNewChapter(novel)}
                              className="w-full py-1.5 px-3 rounded-full bg-[#455a64] hover:bg-slate-700 text-white text-[11px] font-bold transition text-center cursor-pointer shadow-2xs"
                            >
                              Đăng chương mới
                            </button>
                            <button
                              type="button"
                              onClick={() => onManageComments(novel)}
                              className="w-full py-1.5 px-3 rounded-full bg-[#10b981] hover:bg-emerald-600 text-white text-[11px] font-bold transition text-center cursor-pointer shadow-2xs"
                            >
                              Quản lý bình luận
                            </button>
                            <button
                              type="button"
                              disabled={isLockHidden}
                              onClick={() => handleQuickToggleHide(novel.id)}
                              className={`w-full py-1.5 px-3 rounded-full text-white text-[11px] font-bold transition text-center cursor-pointer shadow-2xs flex items-center justify-center gap-1 disabled:opacity-60 disabled:cursor-not-allowed ${
                                novel.isHidden
                                  ? 'bg-emerald-600 hover:bg-emerald-500'
                                  : 'bg-slate-700 hover:bg-slate-800'
                              }`}
                            >
                              {novel.isHidden ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                              <span>{isLockHidden ? 'Đang lưu...' : novel.isHidden ? 'Hiện truyện' : 'Ẩn truyện'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteNovel(novel)}
                              className="w-full py-1.5 px-3 rounded-full bg-[#ef4444] hover:bg-rose-600 text-white text-[11px] font-bold transition text-center cursor-pointer shadow-2xs"
                            >
                              Xoá truyện
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Pagination bar */}
            {totalPages > 1 && (
              <div className="mt-5 flex items-center justify-between gap-3 flex-wrap bg-slate-50 dark:bg-slate-800/40 px-4 py-3 rounded-2xl border border-slate-200 dark:border-slate-800">
                <span className="text-xs text-slate-600 dark:text-slate-300 font-medium">
                  Hiển thị {(safePage - 1) * ITEMS_PER_PAGE + 1}–{Math.min(safePage * ITEMS_PER_PAGE, filteredNovels.length)} / {filteredNovels.length} bộ truyện
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => {
                      setCurrentPage((p) => Math.max(1, p - 1));
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold disabled:opacity-40 cursor-pointer flex items-center gap-1"
                  >
                    <ChevronLeft className="w-4 h-4" />
                    <span>Trước</span>
                  </button>
                  <span className="text-xs font-bold px-2">
                    {safePage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => {
                      setCurrentPage((p) => Math.min(totalPages, p + 1));
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold disabled:opacity-40 cursor-pointer flex items-center gap-1"
                  >
                    <span>Sau</span>
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {confirmDeleteNovel && (
        <div className="fixed inset-0 z-[130] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-sm w-full p-5 shadow-2xl border border-rose-100 dark:border-slate-700 space-y-4">
            <h4 className="font-bold text-slate-900 dark:text-white text-sm flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-rose-500 flex-shrink-0" />
              Xác Nhận Xóa Truyện
            </h4>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Bạn có chắc chắn muốn xóa vĩnh viễn bộ truyện <strong>"{confirmDeleteNovel.title}"</strong> không? Hành động này không thể hoàn tác.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteNovel(null)}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer transition"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeleteNovel(confirmDeleteNovel.id);
                  setConfirmDeleteNovel(null);
                }}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer transition"
              >
                Xóa Vĩnh Viễn
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
