import React, { useState, useEffect, useRef, useMemo } from 'react';
import { TopUpRequest, UserProfile, Novel, Chapter, NovelSubmission, WithdrawalRequest, NovelReport, Comment, YouTubeEpisode } from '../types';
import {
  parseBatchChapters,
  calculateChapterVip,
  getNovelMp3Counts,
  getNovelPublicVisibilityInfo,
  formatScheduleShort,
} from '../utils/rulesAndVoices';
import { 
  fetchCommentsPageForAdmin,
  deleteNovelCommentFromFirestore,
  approveTopUpTransactionInFirestore,
  rejectTopUpTransactionInFirestore,
  fetchPendingTopUpRequestsForAdmin,
  fetchTopUpRequestsByMonthPageFromFirestore,
  fetchTopUpMonthlyStatsResultFromFirestore,
  fetchTopUpRequestsByGmailFromFirestore,
  fetchWithdrawalRequestsByMonthFromFirestore,
  fetchWithdrawalRequestsByGmailFromFirestore,
  fetchTotalApprovedWithdrawalsStatsFromFirestore,
  fetchUsersPaginatedFromFirestore,
  searchUsersByEmailPrefixFromFirestore,
  fetchLockedUsersCountFromFirestore,
  sortUsersAdminPriority,
  toggleBanUserInFirestore,
  fetchGlobalBannerSettingsForAdmin,
  saveGlobalBannerSettings,
  donateCoinsToUserByAdmin,
  grantStoryAccessToUserByAdmin,
  mergeDuplicateUsers,
  fetchFinanceStatsFromFirestore,
  getVietnamStartOfDayMs,
  getVietnamYearMonthKey,
  getVietnamDateKey,
  updateNovelMetadataInFirestore,
  publishNovelNowInFirestore,
  runAdminAutoCleanupInFirestore,
  type FinanceStats,
  type MonthlyTopUpStats
} from '../firebase/services';
import { safeGetItem, safeSetItem } from '../utils/safeStorage';
import {
  YouTubeEpisodeDraft,
  novelToYouTubeEpisodeDrafts,
  resolveNovelYouTubeEpisodes,
  validateAndSerializeYouTubeEpisodes,
} from '../utils/youtube';
import { YouTubeEpisodesEditor } from './YouTubeEpisodesEditor';
import { checkIsAdmin } from '../firebase/config';
import type { QueryDocumentSnapshot, DocumentData } from 'firebase/firestore';
import { AdminPendingNovelsList } from './AdminPendingNovelsList';
import { AdminSupportChat } from './AdminSupportChat';
import { 
  X, 
  ShieldCheck, 
  Coins, 
  CheckCircle2, 
  XCircle, 
  Loader2, 
  Clock, 
  TrendingUp, 
  Users, 
  BookOpen, 
  Lock, 
  PlusCircle, 
  Sparkles, 
  Layers, 
  FileText, 
  BookPlus, 
  Eye,
  EyeOff,
  Trash2,
  AlertTriangle,
  Search,
  Edit3,
  Building2,
  Copy,
  Check,
  Percent,
  Sliders,
  FileCode2,
  QrCode,
  Flag,
  ShieldAlert,
  UserX,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Camera,
  AlertCircle,
  MessageSquare,
  Menu,
  ExternalLink,
  Megaphone,
  Gift,
  KeyRound,
  GitMerge,
  RefreshCw,
  Headphones,
  Youtube,
  Calendar,
  Mail,
  ZoomIn,
  ZoomOut,
  Download,
  FileAudio,
  Send
} from 'lucide-react';
import { DaoTamLogo } from './DaoTamLogo';
import { AdminNovelMp3DrawerModal } from './AdminGitHubAudioManager';
import { AdminMp3DownloadModal, invalidateMp3DownloadChaptersCache } from './AdminMp3DownloadModal';
import { AdminTxtDownloadModal } from './AdminTxtDownloadModal';

interface AdminDashboardModalProps {
  isOpen: boolean;
  onClose: () => void;
  topUpRequests: TopUpRequest[];
  onApproveRequest: (
    requestId: string,
    options?: {
      alreadyProcessedInFirestore?: boolean;
      approvedRequest?: TopUpRequest;
      nextXu?: number;
    }
  ) => void;
  onRejectRequest: (
    requestId: string,
    reason?: string,
    options?: {
      alreadyProcessedInFirestore?: boolean;
      rejectedRequest?: TopUpRequest;
    }
  ) => void;
  user: UserProfile;
  novels: Novel[];
  onAddBatchChapters: (novelId: string, chapters: Chapter[]) => void;
  novelSubmissions: NovelSubmission[];
  onApproveNovelSubmission: (submissionId: string) => void;
  onRejectNovelSubmission: (submissionId: string, reason?: string) => void;
  onHideNovelSubmission?: (submissionId: string) => void;
  onDeleteNovelSubmission?: (submissionId: string) => void;
  onToggleHideNovel?: (novelId: string) => Promise<void> | void;
  togglingHideNovelIds?: Set<string>;
  onDeleteNovel?: (novelId: string) => void;
  onOpenEditNovel?: (novel: Novel) => void;
  withdrawalRequests?: WithdrawalRequest[];
  onApproveWithdrawal?: (requestId: string, requestOverride?: WithdrawalRequest) => Promise<boolean> | void;
  onRejectWithdrawal?: (requestId: string, reason?: string, requestOverride?: WithdrawalRequest) => Promise<boolean> | void;
  royaltyConfig?: { authorRate: number; editorRate: number; exclusiveRate: number };
  onUpdateRoyaltyConfig?: (config: { authorRate: number; editorRate: number; exclusiveRate: number }) => void;
  onOpenXmlModal?: () => void;
  onOpenArchitecture?: () => void;
  novelReports?: NovelReport[];
  onResolveReport?: (reportId: string, action: 'dismiss' | 'hide_novel' | 'delete_novel' | 'ban_author', novelId: string) => void;
  onOpenAdminMessages?: () => void;
  onDonateCoinsSuccess?: (targetUserId: string, amount: number) => void;
  onReloadNovels?: () => Promise<void> | void;
  onChapterAudioUpdated?: (novelId: string, updatedChapter: Chapter) => void;
  onBatchChaptersAudioUpdated?: (novelId: string, updatedChapters: Chapter[]) => void;
  onNovelMp3CountsSynced?: (
    novelId: string,
    counts: {
      mp3NamMinhCount: number;
      mp3HangNgaCount: number;
      hasMaleAudio: boolean;
      hasFemaleAudio: boolean;
      hasAudio: boolean;
    }
  ) => void;
  onUpdateNovelYoutubeSettings?: (
    novelId: string,
    payload: {
      isShortStory: boolean;
      youtubeVideoId: string;
      youtubeUrl?: string;
      youtubeEpisodes: YouTubeEpisode[];
      isYoutubeVipLocked: boolean;
    }
  ) => void;
  onTabChange?: (tab: string) => void;
  serverPendingCounts?: {
    topups: number;
    submissions: number;
    withdrawals: number;
    reports: number;
    chats?: number;
  };
  onSupportChatRead?: () => void;
  onSupportChatsSynced?: (unreadCount: number) => void;
  onNovelPublishedNow?: (novelId: string, novelPatch: Partial<Novel>) => void;
}

export const AdminDashboardModal: React.FC<AdminDashboardModalProps> = ({
  isOpen,
  onClose,
  topUpRequests = [],
  onApproveRequest,
  onRejectRequest,
  user,
  novels = [],
  onAddBatchChapters,
  novelSubmissions = [],
  onApproveNovelSubmission,
  onRejectNovelSubmission,
  onHideNovelSubmission,
  onDeleteNovelSubmission,
  onToggleHideNovel,
  togglingHideNovelIds,
  onDeleteNovel,
  onOpenEditNovel,
  withdrawalRequests = [],
  onApproveWithdrawal,
  onRejectWithdrawal,
  royaltyConfig = { authorRate: 95, editorRate: 70, exclusiveRate: 90 },
  onUpdateRoyaltyConfig,
  onOpenXmlModal,
  onOpenArchitecture,
  novelReports = [],
  onResolveReport,
  onOpenAdminMessages,
  onDonateCoinsSuccess,
  onReloadNovels,
  onChapterAudioUpdated,
  onBatchChaptersAudioUpdated,
  onNovelMp3CountsSynced,
  onUpdateNovelYoutubeSettings,
  onTabChange,
  serverPendingCounts,
  onSupportChatRead,
  onSupportChatsSynced,
  onNovelPublishedNow,
}) => {
  const [activeTab, setActiveTab] = useState<'requests' | 'submissions' | 'payouts' | 'reports' | 'novels' | 'batch' | 'comments' | 'tools' | 'users' | 'support_chat' | 'global_banner'>('requests');
  const visitedTabsRef = useRef<Set<string>>(new Set());

  // Lazy Load theo đúng Tab Admin đang bấm xem (không tải sẵn dữ liệu của các tab khác)
  useEffect(() => {
    if (!isOpen) return;
    visitedTabsRef.current.add(activeTab);
    if (onTabChange) {
      onTabChange(activeTab);
    }
  }, [isOpen, activeTab, onTabChange]);

  const AUTO_CLEANUP_STORAGE_KEY = 'daotam_last_auto_cleanup';
  const AUTO_CLEANUP_INTERVAL_MS = 24 * 60 * 60 * 1000;
  const [isRunningCleanup, setIsRunningCleanup] = useState<boolean>(false);
  const [cleanupNotice, setCleanupNotice] = useState<{
    type: 'success' | 'warning_error';
    text: string;
  } | null>(null);
  const isCleaningUpRef = useRef<boolean>(false);
  const [publishingNowNovelId, setPublishingNowNovelId] = useState<string | null>(null);
  const [publishNowConfirmNovel, setPublishNowConfirmNovel] = useState<Novel | null>(null);
  const [publishNowNotice, setPublishNowNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const isPublishingNowRef = useRef<boolean>(false);

  const handleConfirmPublishNovelNow = async () => {
    const target = publishNowConfirmNovel;
    if (!target?.id || isPublishingNowRef.current || publishingNowNovelId) return;
    isPublishingNowRef.current = true;
    setPublishingNowNovelId(target.id);
    setPublishNowNotice(null);
    try {
      const res = await publishNovelNowInFirestore(target.id, target);
      setPublishNowConfirmNovel(null);
      onNovelPublishedNow?.(target.id, res.novelPatch);
      setPublishNowNotice({
        type: 'success',
        text: `Đã đăng ngay bộ truyện "${target.title}" và gỡ lịch hẹn cho ${res.publishedChapterCount} chương!`,
      });
    } catch (err: any) {
      const code = typeof err?.code === 'string' && err.code.trim() ? err.code.trim() : '';
      const msg = err?.message || 'Không thể đăng ngay bộ truyện. Vui lòng thử lại sau!';
      console.error('[AdminDashboardModal] Lỗi đăng ngay bộ truyện:', {
        novelId: target?.id,
        code,
        message: msg,
        err,
      });
      setPublishNowConfirmNovel(null);
      setPublishNowNotice({
        type: 'error',
        text: code && !msg.includes(`[${code}]`) ? `[${code}] ${msg}` : msg,
      });
    } finally {
      isPublishingNowRef.current = false;
      setPublishingNowNovelId(null);
    }
  };

  const pruneExpiredRejectedTopUpsInCache = () => {
    const cutoffMs = Date.now() - 24 * 60 * 60 * 1000;
    const isNotExpiredRejected = (req: TopUpRequest) => {
      if (req.status !== 'rejected') return true;
      const ts = req.rejectedAt || req.processedAt || req.createdAt || 0;
      return !(ts > 0 && ts < cutoffMs);
    };
    setMonthlyTopUpCache((prev) => {
      let changed = false;
      const next: Record<string, TopUpRequest[]> = {};
      for (const [k, list] of Object.entries(prev)) {
        const filtered = (list || []).filter(isNotExpiredRejected);
        if (filtered.length !== (list || []).length) changed = true;
        next[k] = filtered;
      }
      return changed ? next : prev;
    });
    setGlobalGmailResults((prev) => {
      const filtered = (prev || []).filter(isNotExpiredRejected);
      return filtered.length !== (prev || []).length ? filtered : prev;
    });
  };

  // Tự động dọn đơn từ chối (>1 ngày), Live Chat (>7 ngày) & Thông báo (>30 ngày) tối đa 1 lần / 24h khi Admin mở bảng quản trị
  useEffect(() => {
    if (!isOpen || !checkIsAdmin(user?.email) || isCleaningUpRef.current) return;

    const lastRunRaw = safeGetItem(AUTO_CLEANUP_STORAGE_KEY);
    const lastRunMs = lastRunRaw ? Number(lastRunRaw) : 0;
    if (
      Number.isFinite(lastRunMs) &&
      lastRunMs > 0 &&
      Date.now() - lastRunMs < AUTO_CLEANUP_INTERVAL_MS
    ) {
      return;
    }

    // Lưu mốc thời gian NGAY TRƯỚC khi chạy để chống chạy đúp (StrictMode / mở lại nhanh)
    safeSetItem(AUTO_CLEANUP_STORAGE_KEY, String(Date.now()));
    isCleaningUpRef.current = true;

    let isMounted = true;
    runAdminAutoCleanupInFirestore()
      .then((res) => {
        if (!isMounted) return;
        if (res.errorMessage) {
          console.warn('[AdminDashboardModal] Tự động dọn dữ liệu dừng an toàn:', res.errorMessage);
          return;
        }
        if (res.deletedRejectedTopups > 0) {
          pruneExpiredRejectedTopUpsInCache();
        }
        if (
          res.deletedRejectedTopups > 0 ||
          res.deletedOldChats > 0 ||
          res.deletedOldNotifications > 0
        ) {
          setCleanupNotice({
            type: 'success',
            text: `Đã tự động dọn dẹp: ${res.deletedRejectedTopups} đơn nạp từ chối (>1 ngày), ${res.deletedOldChats} phiên Live Chat (>7 ngày) và ${res.deletedOldNotifications} thông báo (>30 ngày).`,
          });
        }
      })
      .catch(() => {
        // Bắt lỗi gọn, tuyệt đối không tự thử lại liên tục
      })
      .finally(() => {
        isCleaningUpRef.current = false;
      });

    return () => {
      isMounted = false;
    };
  }, [isOpen, user?.email]);

  const handleManualCleanupClick = async () => {
    if (!checkIsAdmin(user?.email) || isCleaningUpRef.current || isRunningCleanup) return;
    safeSetItem(AUTO_CLEANUP_STORAGE_KEY, String(Date.now()));
    isCleaningUpRef.current = true;
    setIsRunningCleanup(true);
    setCleanupNotice(null);

    try {
      const res = await runAdminAutoCleanupInFirestore();
      if (res.errorMessage) {
        setCleanupNotice({
          type: 'warning_error',
          text: res.errorMessage,
        });
        return;
      }
      if (res.deletedRejectedTopups > 0) {
        pruneExpiredRejectedTopUpsInCache();
      }
      if (
        res.deletedRejectedTopups === 0 &&
        res.deletedOldChats === 0 &&
        res.deletedOldNotifications === 0
      ) {
        setCleanupNotice({
          type: 'success',
          text: 'Dữ liệu đã gọn gàng: chưa có đơn từ chối (>1 ngày), Live Chat (>7 ngày) hoặc thông báo (>30 ngày) cần dọn.',
        });
      } else {
        setCleanupNotice({
          type: 'success',
          text: `Đã dọn xong: ${res.deletedRejectedTopups} đơn nạp từ chối (>1 ngày), ${res.deletedOldChats} phiên Live Chat (>7 ngày) và ${res.deletedOldNotifications} thông báo (>30 ngày).`,
        });
      }
    } catch (err: any) {
      setCleanupNotice({
        type: 'warning_error',
        text: `Không thể dọn dữ liệu: ${err?.message || 'Lỗi kết nối Firestore'}`,
      });
    } finally {
      isCleaningUpRef.current = false;
      setIsRunningCleanup(false);
    }
  };
  const [mp3ManagingNovel, setMp3ManagingNovel] = useState<Novel | null>(null);
  const [mp3DownloadingNovel, setMp3DownloadingNovel] = useState<Novel | null>(null);
  const [txtDownloadingNovel, setTxtDownloadingNovel] = useState<Novel | null>(null);
  const [youtubeManagingNovel, setYoutubeManagingNovel] = useState<Novel | null>(null);
  const [youtubeEpisodesDraft, setYoutubeEpisodesDraft] = useState<YouTubeEpisodeDraft[]>([]);
  const [youtubeVipLockedInput, setYoutubeVipLockedInput] = useState<boolean>(false);
  const [youtubeIsShortStoryInput, setYoutubeIsShortStoryInput] = useState<boolean>(true);
  const [youtubeFormError, setYoutubeFormError] = useState<string | null>(null);
  const [isSavingYoutubeSettings, setIsSavingYoutubeSettings] = useState<boolean>(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState<boolean>(false);
  const [filterStatus, setFilterStatus] = useState<'pending' | 'approved' | 'rejected' | 'all'>('pending');
  const [reportFilterStatus, setReportFilterStatus] = useState<'all' | 'pending' | 'resolved'>('pending');
  const [previewSubmission, setPreviewSubmission] = useState<NovelSubmission | null>(null);
  const [previewChapterIndex, setPreviewChapterIndex] = useState<number>(0);
  const [copiedStkId, setCopiedStkId] = useState<string | null>(null);
  const [copiedEmailId, setCopiedEmailId] = useState<string | null>(null);
  const [inspectingBillRequest, setInspectingBillRequest] = useState<TopUpRequest | null>(null);
  const [isBillZoomed, setIsBillZoomed] = useState<boolean>(false);
  const [copiedCodeInModal, setCopiedCodeInModal] = useState(false);

  // Bộ lọc Duyệt Nạp / Dò Bill theo Tháng, Ngày & Gmail + Cache theo tháng trong phiên
  const currentVnMonthKey = getVietnamYearMonthKey();
  const [selectedTopUpMonth, setSelectedTopUpMonth] = useState<string>(currentVnMonthKey);
  const [selectedTopUpDate, setSelectedTopUpDate] = useState<string>('');
  const [gmailSearchInput, setGmailSearchInput] = useState<string>('');
  const [appliedGmailFilter, setAppliedGmailFilter] = useState<string>('');
  const [monthlyTopUpCache, setMonthlyTopUpCache] = useState<Record<string, TopUpRequest[]>>({});
  const [monthlyTopUpCursors, setMonthlyTopUpCursors] = useState<
    Record<string, QueryDocumentSnapshot<DocumentData> | null>
  >({});
  const [monthlyTopUpHasMore, setMonthlyTopUpHasMore] = useState<Record<string, boolean>>({});
  const [isLoadingMoreTopUpMonth, setIsLoadingMoreTopUpMonth] = useState<boolean>(false);
  const [pendingTopUpRequestsList, setPendingTopUpRequestsList] = useState<TopUpRequest[]>([]);
  const pendingTopUpsLoadedRef = useRef<boolean>(false);
  const isAdminUser = Boolean(checkIsAdmin(user?.email));
  const [monthlyStats, setMonthlyStats] = useState<MonthlyTopUpStats>({
    totalVnd: 0,
    totalXu: 0,
    approvedCount: 0,
  });
  const [isLoadingMonthlyStats, setIsLoadingMonthlyStats] = useState<boolean>(false);
  const [monthlyStatsError, setMonthlyStatsError] = useState<{
    message: string;
    indexUrl: string | null;
  } | null>(null);
  const lastFetchedMonthRef = useRef<string>('');
  const isMountedRef = useRef<boolean>(true);
  const [loadingTopUpMonth, setLoadingTopUpMonth] = useState<string | null>(null);
  const [globalGmailSearchEmail, setGlobalGmailSearchEmail] = useState<string | null>(null);
  const [globalGmailResults, setGlobalGmailResults] = useState<TopUpRequest[]>([]);
  const [isSearchingGlobalGmail, setIsSearchingGlobalGmail] = useState<boolean>(false);

  // Modal nhập lý do từ chối bill
  const [rejectingModalRequest, setRejectingModalRequest] = useState<TopUpRequest | null>(null);
  const [rejectReasonInput, setRejectReasonInput] = useState<string>('');

  // Top-Up Request Approval & Rejection Safe Handling State
  const [processingRequestId, setProcessingRequestId] = useState<string | null>(null);
  const [topUpFeedback, setTopUpFeedback] = useState<{
    type: 'success' | 'warning_error';
    text: string;
  } | null>(null);

  const [financeStats, setFinanceStats] = useState<FinanceStats | null>(null);
  const [isLoadingFinanceStats, setIsLoadingFinanceStats] = useState<boolean>(false);
  const financeStatsLoadedRef = useRef<boolean>(false);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const refreshMonthlyStatsOnce = async (monthKey: string) => {
    if (!isAdminUser || !monthKey) return;
    lastFetchedMonthRef.current = monthKey;
    setIsLoadingMonthlyStats(true);
    setMonthlyStatsError(null);
    try {
      const res = await fetchTopUpMonthlyStatsResultFromFirestore(monthKey);
      if (!isMountedRef.current || lastFetchedMonthRef.current !== monthKey) return;
      if (res.stats) {
        setMonthlyStats(res.stats);
        setMonthlyStatsError(null);
      } else {
        setMonthlyStats({ totalVnd: 0, totalXu: 0, approvedCount: 0 });
        setMonthlyStatsError({
          message: res.error || 'Không thể tải thống kê doanh thu tháng từ máy chủ.',
          indexUrl: res.missingIndexUrl || null,
        });
      }
    } catch (err: any) {
      if (!isMountedRef.current || lastFetchedMonthRef.current !== monthKey) return;
      setMonthlyStats({ totalVnd: 0, totalXu: 0, approvedCount: 0 });
      setMonthlyStatsError({
        message: err?.message || 'Lỗi kết nối khi tải thống kê doanh thu tháng.',
        indexUrl: null,
      });
    } finally {
      if (isMountedRef.current && lastFetchedMonthRef.current === monthKey) {
        setIsLoadingMonthlyStats(false);
      }
    }
  };

  // CHỈ phụ thuộc đúng chuỗi nguyên thủy selectedTopUpMonth và boolean isAdminUser
  // Có lastFetchedMonthRef chống gọi trùng React StrictMode / re-render; lỗi thì dừng hẳn, KHÔNG retry tự động.
  useEffect(() => {
    if (!isAdminUser || !selectedTopUpMonth) return;
    if (lastFetchedMonthRef.current === selectedTopUpMonth) return;
    lastFetchedMonthRef.current = selectedTopUpMonth;

    setIsLoadingMonthlyStats(true);
    setMonthlyStatsError(null);

    fetchTopUpMonthlyStatsResultFromFirestore(selectedTopUpMonth)
      .then((res) => {
        if (!isMountedRef.current || lastFetchedMonthRef.current !== selectedTopUpMonth) return;
        if (res.stats) {
          setMonthlyStats(res.stats);
          setMonthlyStatsError(null);
        } else {
          setMonthlyStats({ totalVnd: 0, totalXu: 0, approvedCount: 0 });
          setMonthlyStatsError({
            message: res.error || 'Không thể tải thống kê doanh thu tháng từ máy chủ.',
            indexUrl: res.missingIndexUrl || null,
          });
        }
      })
      .catch((err: any) => {
        if (!isMountedRef.current || lastFetchedMonthRef.current !== selectedTopUpMonth) return;
        setMonthlyStats({ totalVnd: 0, totalXu: 0, approvedCount: 0 });
        setMonthlyStatsError({
          message: err?.message || 'Lỗi kết nối khi tải thống kê doanh thu tháng.',
          indexUrl: null,
        });
      })
      .finally(() => {
        if (isMountedRef.current && lastFetchedMonthRef.current === selectedTopUpMonth) {
          setIsLoadingMonthlyStats(false);
        }
      });
  }, [selectedTopUpMonth, isAdminUser]);

  const loadMonthTopUps = async (monthKey: string, forceRefresh = false) => {
    if (!monthKey) return;
    const needListFetch =
      forceRefresh || monthlyTopUpCache[monthKey] === undefined || !pendingTopUpsLoadedRef.current;
    if (!needListFetch) {
      return;
    }
    setLoadingTopUpMonth(monthKey);
    try {
      const needPendingFetch = forceRefresh || !pendingTopUpsLoadedRef.current;
      const [pageRes, pendingRows] = await Promise.all([
        fetchTopUpRequestsByMonthPageFromFirestore(monthKey, 20, null),
        needPendingFetch ? fetchPendingTopUpRequestsForAdmin() : Promise.resolve(null),
      ]);
      if (pageRes) {
        setMonthlyTopUpCache((prev) => ({
          ...prev,
          [monthKey]: Array.isArray(pageRes?.requests) ? pageRes.requests : [],
        }));
        setMonthlyTopUpCursors((prev) => ({
          ...prev,
          [monthKey]: pageRes?.lastDoc || null,
        }));
        setMonthlyTopUpHasMore((prev) => ({
          ...prev,
          [monthKey]: Boolean(pageRes?.hasMore),
        }));
      }
      if (pendingRows !== null) {
        pendingTopUpsLoadedRef.current = true;
        setPendingTopUpRequestsList(Array.isArray(pendingRows) ? pendingRows : []);
      }
    } catch (err: any) {
      console.warn(`Lỗi tải danh sách nạp xu tháng ${monthKey}:`, err);
      setTopUpFeedback({
        type: 'warning_error',
        text: `Không thể tải lịch sử nạp xu tháng ${monthKey}: ${err?.message || 'Lỗi kết nối hệ thống'}`,
      });
    } finally {
      setLoadingTopUpMonth((prev) => (prev === monthKey ? null : prev));
    }
  };

  const handleLoadMoreTopUpMonth = async () => {
    if (isLoadingMoreTopUpMonth || globalGmailSearchEmail || !selectedTopUpMonth) return;
    const cursor = monthlyTopUpCursors[selectedTopUpMonth];
    const hasMore = monthlyTopUpHasMore[selectedTopUpMonth];
    if (!hasMore || !cursor) return;

    setIsLoadingMoreTopUpMonth(true);
    try {
      const pageRes = await fetchTopUpRequestsByMonthPageFromFirestore(
        selectedTopUpMonth,
        20,
        cursor
      );
      setMonthlyTopUpCache((prev) => {
        const current = prev[selectedTopUpMonth] || [];
        const existingIds = new Set(current.map((r) => r.id));
        const nextItems = (pageRes?.requests || []).filter((r) => !existingIds.has(r.id));
        return {
          ...prev,
          [selectedTopUpMonth]: [...current, ...nextItems],
        };
      });
      setMonthlyTopUpCursors((prev) => ({
        ...prev,
        [selectedTopUpMonth]: pageRes?.lastDoc || null,
      }));
      setMonthlyTopUpHasMore((prev) => ({
        ...prev,
        [selectedTopUpMonth]: Boolean(pageRes?.hasMore),
      }));
    } catch (err: any) {
      console.warn(`Lỗi tải thêm nạp xu tháng ${selectedTopUpMonth}:`, err);
      setTopUpFeedback({
        type: 'warning_error',
        text: `Không thể tải thêm đơn nạp xu: ${err?.message || 'Lỗi kết nối hệ thống'}`,
      });
    } finally {
      setIsLoadingMoreTopUpMonth(false);
    }
  };

  useEffect(() => {
    if (!isOpen || activeTab !== 'requests') return;

    let isMounted = true;

    // Chỉ đọc 1 lần document stats/finance trong phiên (1 Read)
    if (!financeStatsLoadedRef.current) {
      setIsLoadingFinanceStats(true);
      fetchFinanceStatsFromFirestore()
        .then((statsDoc) => {
          if (!isMounted) return;
          financeStatsLoadedRef.current = true;
          setFinanceStats(statsDoc);
        })
        .catch((err) => {
          console.warn('Không thể tải thống kê doanh thu Admin:', err);
        })
        .finally(() => {
          if (isMounted) setIsLoadingFinanceStats(false);
        });
    }

    // Chỉ truy vấn Firebase đúng tháng đang chọn (20 đơn đầu tiên) & đầy đủ đơn pending
    if (
      !globalGmailSearchEmail &&
      (monthlyTopUpCache[selectedTopUpMonth] === undefined ||
        !pendingTopUpsLoadedRef.current)
    ) {
      loadMonthTopUps(selectedTopUpMonth);
    }

    return () => {
      isMounted = false;
    };
  }, [isOpen, activeTab, selectedTopUpMonth, globalGmailSearchEmail]);

  // Bộ lọc Tab 3 (Đối Soát & Rút Lương) đồng bộ hoàn toàn với Tab 1: Tháng, Ngày cụ thể, Gmail & Cache theo tháng
  const [selectedPayoutMonth, setSelectedPayoutMonth] = useState<string>(currentVnMonthKey);
  const [selectedPayoutDate, setSelectedPayoutDate] = useState<string>('');
  const [payoutGmailSearchInput, setPayoutGmailSearchInput] = useState<string>('');
  const [appliedPayoutGmailFilter, setAppliedPayoutGmailFilter] = useState<string>('');
  const [monthlyWithdrawalCache, setMonthlyWithdrawalCache] = useState<Record<string, WithdrawalRequest[]>>({});
  const [loadingPayoutMonth, setLoadingPayoutMonth] = useState<string | null>(null);
  const [globalPayoutGmailEmail, setGlobalPayoutGmailEmail] = useState<string | null>(null);
  const [globalPayoutGmailResults, setGlobalPayoutGmailResults] = useState<WithdrawalRequest[]>([]);
  const [isSearchingGlobalPayoutGmail, setIsSearchingGlobalPayoutGmail] = useState<boolean>(false);
  const [payoutFeedback, setPayoutFeedback] = useState<{
    type: 'success' | 'warning_error';
    text: string;
  } | null>(null);
  const [allTimePayoutStats, setAllTimePayoutStats] = useState<{ totalVnd: number; totalXu: number } | null>(null);
  const [isLoadingAllTimePayoutStats, setIsLoadingAllTimePayoutStats] = useState<boolean>(false);
  const allTimePayoutStatsLoadedRef = useRef<boolean>(false);

  const loadMonthWithdrawals = async (monthKey: string, forceRefresh = false) => {
    if (!monthKey) return;
    if (!forceRefresh && monthlyWithdrawalCache[monthKey] !== undefined) {
      return;
    }
    setLoadingPayoutMonth(monthKey);
    try {
      const rows = await fetchWithdrawalRequestsByMonthFromFirestore(monthKey);
      setMonthlyWithdrawalCache((prev) => ({
        ...prev,
        [monthKey]: Array.isArray(rows) ? rows : [],
      }));
    } catch (err: any) {
      console.warn(`Lỗi tải danh sách rút lương tháng ${monthKey}:`, err);
      setPayoutFeedback({
        type: 'warning_error',
        text: `Không thể tải danh sách rút lương tháng ${monthKey}: ${err?.message || 'Lỗi kết nối hệ thống'}`,
      });
    } finally {
      setLoadingPayoutMonth((prev) => (prev === monthKey ? null : prev));
    }
  };

  useEffect(() => {
    if (!isOpen || activeTab !== 'payouts') return;

    let isMounted = true;

    // Chỉ gọi 1 lệnh tổng hợp aggregate cho Tổng Chi Trả Tích Lũy toàn thời gian (1 lần/phiên)
    if (!allTimePayoutStatsLoadedRef.current) {
      setIsLoadingAllTimePayoutStats(true);
      fetchTotalApprovedWithdrawalsStatsFromFirestore()
        .then((stats) => {
          if (!isMounted) return;
          allTimePayoutStatsLoadedRef.current = true;
          setAllTimePayoutStats(stats);
        })
        .catch((err) => {
          console.warn('Không thể tải tổng chi trả nhuận bút tích lũy:', err);
        })
        .finally(() => {
          if (isMounted) setIsLoadingAllTimePayoutStats(false);
        });
    }

    // Chỉ truy vấn Firebase đúng tháng đang chọn nếu tháng đó chưa có trong cache phiên
    if (!globalPayoutGmailEmail && monthlyWithdrawalCache[selectedPayoutMonth] === undefined) {
      void loadMonthWithdrawals(selectedPayoutMonth);
    }

    return () => {
      isMounted = false;
    };
  }, [isOpen, activeTab, selectedPayoutMonth, globalPayoutGmailEmail]);

  // User Management State (Spark Quota Optimized with limit 20 & startAfter + Xem thêm)
  const [usersList, setUsersList] = useState<UserProfile[]>([]);
  const [isLoadingUsers, setIsLoadingUsers] = useState<boolean>(false);
  const [isLoadingMoreUsers, setIsLoadingMoreUsers] = useState<boolean>(false);
  const [hasMoreUsers, setHasMoreUsers] = useState<boolean>(false);
  const [nextCursor, setNextCursor] = useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [processingBanUid, setProcessingBanUid] = useState<string | null>(null);
  const [userFeedbackMsg, setUserFeedbackMsg] = useState<{
    type: 'success' | 'warning_error';
    text: string;
  } | null>(null);
  const [userSearchTerm, setUserSearchTerm] = useState<string>('');
  const [isSearchingUsersServer, setIsSearchingUsersServer] = useState<boolean>(false);
  const wasSearchingUsersRef = useRef<boolean>(false);
  const [userFilterCategory, setUserFilterCategory] = useState<'all' | 'admin' | 'author' | 'reader' | 'banned'>('all');
  const [totalLockedUsersCount, setTotalLockedUsersCount] = useState<number>(0);

  // Donate Coins (Tặng Xu) Modal State
  const [donateTargetUser, setDonateTargetUser] = useState<UserProfile | null>(null);
  const [donateAmountInput, setDonateAmountInput] = useState<string>('100');
  const [isDonatingCoins, setIsDonatingCoins] = useState<boolean>(false);
  const [donateModalError, setDonateModalError] = useState<string | null>(null);

  // Grant Story Access (Cấp Quyền Truyện - Đền bù) Modal State
  const [grantTargetUser, setGrantTargetUser] = useState<UserProfile | null>(null);
  const [grantNovelIdInput, setGrantNovelIdInput] = useState<string>('');
  const [grantChapterIdInput, setGrantChapterIdInput] = useState<string>('');
  const [isGrantingStory, setIsGrantingStory] = useState<boolean>(false);
  const [grantModalError, setGrantModalError] = useState<string | null>(null);
  const [isMergingUsers, setIsMergingUsers] = useState<boolean>(false);

  const handleMergeDuplicateUsers = async () => {
    if (!checkIsAdmin(user?.email) || isMergingUsers) return;
    setIsMergingUsers(true);
    setUserFeedbackMsg(null);
    try {
      const result = await mergeDuplicateUsers(user.email || '');
      if (result.mergedEmailsCount === 0) {
        setUserFeedbackMsg({
          type: 'success',
          text: 'Hệ thống đã sạch! Không phát hiện tài khoản nào bị trùng email.',
        });
      } else {
        setUserFeedbackMsg({
          type: 'success',
          text: `Đã gộp thành công ${result.mergedEmailsCount} email trùng lặp (${result.mergedSecondaryDocsCount} document phụ đã bị khóa & chuyển vào document chính, tổng cộng dồn +${result.totalXuMerged.toLocaleString('vi-VN')} Xu).`,
        });
      }
      if (userSearchTerm.trim()) {
        await runServerUserSearch(userSearchTerm);
      } else {
        await loadUsersPage(0, null);
      }
    } catch (err: any) {
      console.error('Lỗi khi gộp tài khoản trùng:', err);
      setUserFeedbackMsg({
        type: 'warning_error',
        text: `Cảnh báo lỗi khi gộp tài khoản: ${err?.message || 'Thao tác thất bại'}`,
      });
    } finally {
      setIsMergingUsers(false);
    }
  };

  const runServerUserSearch = async (rawTerm: string) => {
    const clean = rawTerm.trim();
    if (!clean) return;
    setIsLoadingUsers(true);
    setIsLoadingMoreUsers(false);
    setIsSearchingUsersServer(true);
    setUserFeedbackMsg(null);
    try {
      const results = await searchUsersByEmailPrefixFromFirestore(clean);
      setUsersList(Array.isArray(results) ? results : []);
      setNextCursor(null);
      setHasMoreUsers(false);
    } catch (err: any) {
      console.error('Lỗi tìm kiếm server-side user:', err);
      setUserFeedbackMsg({
        type: 'warning_error',
        text: `Cảnh báo lỗi tìm kiếm máy chủ: ${err?.message || 'Không thể truy vấn cơ sở dữ liệu'}`,
      });
    } finally {
      setIsLoadingUsers(false);
    }
  };

  const loadUsersPage = async (pageIdx: number, cursor: QueryDocumentSnapshot<DocumentData> | null) => {
    setIsLoadingUsers(true);
    setIsLoadingMoreUsers(false);
    setIsSearchingUsersServer(false);
    setUserFeedbackMsg(null);
    try {
      const [res, lockedCount] = await Promise.all([
        fetchUsersPaginatedFromFirestore(20, cursor),
        pageIdx === 0 ? fetchLockedUsersCountFromFirestore() : Promise.resolve(totalLockedUsersCount),
      ]);
      setUsersList(Array.isArray(res?.users) ? res.users : []);
      setNextCursor(res?.lastVisible || null);
      setHasMoreUsers(Boolean(res?.hasMore));
      if (pageIdx === 0) {
        setTotalLockedUsersCount(lockedCount || 0);
      }
    } catch (err: any) {
      console.error('Lỗi khi tải danh sách người dùng:', err);
      setUserFeedbackMsg({
        type: 'warning_error',
        text: `Cảnh báo lỗi: Không thể tải danh sách người dùng từ hệ thống. Chi tiết: ${err?.message || 'Lỗi mạng hoặc phân quyền'}`
      });
    } finally {
      setIsLoadingUsers(false);
    }
  };

  // Tải danh sách user khi mở tab Quản lý User lần đầu (20 người dùng mặc định)
  useEffect(() => {
    if (isOpen && activeTab === 'users' && (usersList?.length || 0) === 0 && !userSearchTerm.trim()) {
      loadUsersPage(0, null);
    }
  }, [isOpen, activeTab]);

  // Chỉ tự reset về lô 20 đầu tiên khi xóa trắng ô tìm kiếm
  useEffect(() => {
    if (!isOpen || activeTab !== 'users') return;
    const trimmed = userSearchTerm.trim();

    if (!trimmed && wasSearchingUsersRef.current) {
      wasSearchingUsersRef.current = false;
      setIsSearchingUsersServer(false);
      setNextCursor(null);
      loadUsersPage(0, null);
    }
  }, [userSearchTerm, isOpen, activeTab]);

  const handleLoadMoreUsers = async () => {
    if (isSearchingUsersServer || !hasMoreUsers || !nextCursor || isLoadingUsers || isLoadingMoreUsers) {
      return;
    }
    setIsLoadingMoreUsers(true);
    setUserFeedbackMsg(null);
    try {
      const res = await fetchUsersPaginatedFromFirestore(20, nextCursor);
      setUsersList((prev) => {
        const mergedMap = new Map<string, UserProfile>();
        (prev || []).forEach((u) => mergedMap.set(u.id, u));
        (res?.users || []).forEach((u) => mergedMap.set(u.id, u));
        return sortUsersAdminPriority(Array.from(mergedMap.values()));
      });
      setNextCursor(res?.lastVisible || null);
      setHasMoreUsers(Boolean(res?.hasMore));
    } catch (err: any) {
      console.error('Lỗi khi tải thêm người dùng:', err);
      setUserFeedbackMsg({
        type: 'warning_error',
        text: `Cảnh báo lỗi: Không thể tải thêm người dùng. Chi tiết: ${err?.message || 'Lỗi mạng hoặc phân quyền'}`,
      });
    } finally {
      setIsLoadingMoreUsers(false);
    }
  };

  const handleToggleBanUser = async (targetUser: UserProfile) => {
    const isCurrentlyBanned = Boolean(targetUser.isBanned || targetUser.isLocked);
    const confirmPrompt = isCurrentlyBanned
      ? `[BQT Đạo Tâm] Bạn có chắc muốn MỞ KHÓA tài khoản cho "${targetUser.displayName || targetUser.email}"?\n\nTài khoản sẽ được khôi phục quyền đăng truyện.`
      : `[BQT Đạo Tâm] BẠN CÓ CHẮC CHẮN MUỐN KHÓA VĨNH VIỄN tài khoản "${targetUser.displayName || targetUser.email}"?\n\nTài khoản bị khóa sẽ bị chặn hoàn toàn tính năng đăng truyện do vi phạm chính sách của Dao Tâm.`;

    if (!window.confirm(confirmPrompt)) {
      return;
    }

    setProcessingBanUid(targetUser.id);
    setUserFeedbackMsg(null);
    try {
      const nextBan = !isCurrentlyBanned;
      await toggleBanUserInFirestore(targetUser.id, nextBan);
      setUsersList((prev) =>
        sortUsersAdminPriority(
          (prev || []).map((u) =>
            u.id === targetUser.id ? { ...u, isBanned: nextBan, isLocked: nextBan } : u
          )
        )
      );
      setTotalLockedUsersCount((prev) => Math.max(0, prev + (nextBan ? 1 : -1)));
      setUserFeedbackMsg({
        type: 'success',
        text: isCurrentlyBanned
          ? `Đã mở khóa thành công tài khoản "${targetUser.displayName || targetUser.email}".`
          : `Đã khóa vĩnh viễn tài khoản "${targetUser.displayName || targetUser.email}". Người dùng này đã bị chặn đăng truyện.`
      });
    } catch (err: any) {
      console.error('Lỗi khi thao tác khóa/mở khóa user:', err);
      // BẮT LỖI FIREBASE BẰNG BANNER NỀN MÀU VÀNG (TUYỆT ĐỐI KHÔNG DÙNG MÀU ĐỎ)
      setUserFeedbackMsg({
        type: 'warning_error',
        text: `Cảnh báo lỗi: Không thể ${isCurrentlyBanned ? 'mở khóa' : 'khóa'} tài khoản. Chi tiết: ${err?.message || 'Lỗi phân quyền hoặc mất kết nối hệ thống'}`
      });
    } finally {
      setProcessingBanUid(null);
    }
  };

  const handleOpenDonateModal = (targetUser: UserProfile) => {
    if (!checkIsAdmin(user?.email)) return;
    setDonateTargetUser(targetUser);
    setDonateAmountInput('100');
    setDonateModalError(null);
  };

  const handleConfirmDonateCoins = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!donateTargetUser || !checkIsAdmin(user?.email)) {
      setDonateModalError('Chỉ Quản trị viên hợp lệ mới được thực hiện thao tác Tặng Xu.');
      return;
    }

    const parsedAmount = Math.floor(Number(donateAmountInput.replace(/[^\d]/g, '')));
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setDonateModalError('Vui lòng nhập số lượng Xu nguyên dương lớn hơn 0.');
      return;
    }

    setIsDonatingCoins(true);
    setDonateModalError(null);
    setUserFeedbackMsg(null);

    try {
      await donateCoinsToUserByAdmin(donateTargetUser.id, parsedAmount, user.email || '');

      // Chỉ cập nhật đúng dòng user vừa được tặng trong local state (KHÔNG gọi lại getDocs)
      setUsersList((prev) =>
        (prev || []).map((u) =>
          u.id === donateTargetUser.id
            ? { ...u, xuBalance: (u.xuBalance || 0) + parsedAmount }
            : u
        )
      );

      if (onDonateCoinsSuccess) {
        onDonateCoinsSuccess(donateTargetUser.id, parsedAmount);
      }

      setUserFeedbackMsg({
        type: 'success',
        text: `Đã tặng thành công +${parsedAmount.toLocaleString('vi-VN')} Xu cho "${donateTargetUser.displayName || donateTargetUser.email}" và gửi thông báo tới người dùng.`,
      });
      setDonateTargetUser(null);
    } catch (err: any) {
      console.error('Lỗi khi tặng xu cho user:', err);
      setDonateModalError(
        err?.message || 'Không thể tặng xu. Vui lòng kiểm tra quyền quản trị hoặc kết nối mạng.'
      );
    } finally {
      setIsDonatingCoins(false);
    }
  };

  const handleOpenGrantStoryModal = (targetUser: UserProfile) => {
    if (!checkIsAdmin(user?.email)) return;
    setGrantTargetUser(targetUser);
    setGrantNovelIdInput('');
    setGrantChapterIdInput('');
    setGrantModalError(null);
  };

  const handleConfirmGrantStory = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!grantTargetUser || !checkIsAdmin(user?.email)) {
      setGrantModalError('Chỉ Quản trị viên hợp lệ mới được thực hiện thao tác Cấp Quyền Truyện.');
      return;
    }

    const cleanNovelId = grantNovelIdInput.trim();
    const cleanChapterId = grantChapterIdInput.trim();
    if (!cleanNovelId && !cleanChapterId) {
      setGrantModalError('Vui lòng nhập ID Truyện và/hoặc ID Chương cần cấp quyền.');
      return;
    }

    setIsGrantingStory(true);
    setGrantModalError(null);
    setUserFeedbackMsg(null);

    try {
      const result = await grantStoryAccessToUserByAdmin({
        targetUserId: grantTargetUser.id,
        novelIdInput: cleanNovelId,
        chapterIdInput: cleanChapterId,
        adminEmail: user?.email || '',
      });

      setUsersList((prev) =>
        (prev || []).map((u) => {
          if (u.id !== grantTargetUser.id) return u;
          const prevList = Array.isArray(u.purchasedChapters) ? u.purchasedChapters : [];
          return {
            ...u,
            purchasedChapters: Array.from(new Set([...prevList, ...result.grantedIds])),
          };
        })
      );

      setUserFeedbackMsg({
        type: 'success',
        text: `Đã cấp quyền đọc truyện (${result.grantedIds.join(', ')}) cho "${grantTargetUser.displayName || grantTargetUser.email}" mà không làm thay đổi số dư Xu.`,
      });
      setGrantTargetUser(null);
    } catch (err: any) {
      console.error('Lỗi khi cấp quyền truyện:', err);
      setGrantModalError(
        err?.message || 'Không thể cấp quyền truyện. Vui lòng kiểm tra quyền quản trị hoặc kết nối mạng.'
      );
    } finally {
      setIsGrantingStory(false);
    }
  };

  // Comments Moderation State (Phân trang 20 bình luận + Cache phiên + Chống bấm đúp xóa)
  const [adminComments, setAdminComments] = useState<Comment[]>([]);
  const [isLoadingComments, setIsLoadingComments] = useState<boolean>(false);
  const [isLoadingMoreComments, setIsLoadingMoreComments] = useState<boolean>(false);
  const [commentsLastDoc, setCommentsLastDoc] = useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMoreComments, setHasMoreComments] = useState<boolean>(false);
  const commentsLoadedOnceRef = useRef<boolean>(false);
  const [commentSearchQuery, setCommentSearchQuery] = useState<string>('');
  const [confirmDeleteCommentId, setConfirmDeleteCommentId] = useState<string | null>(null);
  const [deletingCommentIds, setDeletingCommentIds] = useState<Set<string>>(new Set());
  const deletingCommentRef = useRef<Set<string>>(new Set());

  const buildKnownNovelTitlesMap = () => {
    const map = new Map<string, string>();
    for (const n of novels || []) {
      if (n?.id && n?.title) map.set(n.id, n.title);
    }
    return map;
  };

  const loadCommentsInitial = async (forceRefresh = false) => {
    if (!forceRefresh && commentsLoadedOnceRef.current) return;
    setIsLoadingComments(true);
    try {
      const res = await fetchCommentsPageForAdmin({
        pageSize: 20,
        knownNovelTitles: buildKnownNovelTitlesMap(),
      });
      setAdminComments(Array.isArray(res.comments) ? res.comments : []);
      setCommentsLastDoc(res.lastDoc);
      setHasMoreComments(res.hasMore);
      commentsLoadedOnceRef.current = true;
    } catch {
      // keep existing
    } finally {
      setIsLoadingComments(false);
    }
  };

  const handleLoadMoreComments = async () => {
    if (isLoadingMoreComments || !hasMoreComments || !commentsLastDoc) return;
    setIsLoadingMoreComments(true);
    try {
      const res = await fetchCommentsPageForAdmin({
        pageSize: 20,
        cursor: commentsLastDoc,
        knownNovelTitles: buildKnownNovelTitlesMap(),
      });
      setAdminComments((prev) => {
        const existingIds = new Set(prev.map((c) => c.id));
        const nextItems = (res.comments || []).filter((c) => !existingIds.has(c.id));
        return [...prev, ...nextItems];
      });
      setCommentsLastDoc(res.lastDoc);
      setHasMoreComments(res.hasMore);
    } finally {
      setIsLoadingMoreComments(false);
    }
  };

  // Chỉ tải bình luận thật từ Firebase 1 lần trong phiên khi mở tab Bình luận
  useEffect(() => {
    if (isOpen && activeTab === 'comments' && !commentsLoadedOnceRef.current) {
      loadCommentsInitial(false);
    }
  }, [isOpen, activeTab]);

  const handleDeleteCommentByAdmin = async (commentId: string) => {
    if (deletingCommentRef.current.has(commentId)) return;
    deletingCommentRef.current.add(commentId);
    setDeletingCommentIds(new Set(deletingCommentRef.current));
    try {
      await deleteNovelCommentFromFirestore(commentId);
      setAdminComments((prev) => (prev || []).filter((c) => c.id !== commentId));
      setConfirmDeleteCommentId((curr) => (curr === commentId ? null : curr));
    } catch (err) {
      console.error('Lỗi xóa bình luận:', err);
      setTopUpFeedback({
        type: 'warning_error',
        text: 'Không thể xóa bình luận, vui lòng thử lại.',
      });
    } finally {
      deletingCommentRef.current.delete(commentId);
      setDeletingCommentIds(new Set(deletingCommentRef.current));
    }
  };

  // Novel Management state
  const [novelSearchQuery, setNovelSearchQuery] = useState('');
  const [novelStatusFilter, setNovelStatusFilter] = useState<'all' | 'visible' | 'hidden' | 'scheduled' | 'short_stories' | 'missing_male' | 'missing_female'>('all');
  const [confirmDeleteNovel, setConfirmDeleteNovel] = useState<Novel | null>(null);
  const [isReloadingNovels, setIsReloadingNovels] = useState(false);

  const openYoutubeManager = (novel: Novel) => {
    setYoutubeManagingNovel(novel);
    setYoutubeIsShortStoryInput(Boolean(novel.isShortStory));
    setYoutubeEpisodesDraft(novelToYouTubeEpisodeDrafts(novel));
    setYoutubeVipLockedInput(Boolean(novel.isYoutubeVipLocked));
    setYoutubeFormError(null);
  };

  const handleSaveYoutubeSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!youtubeManagingNovel || isSavingYoutubeSettings) return;

    const ytValidation = validateAndSerializeYouTubeEpisodes(youtubeEpisodesDraft);
    if (ytValidation.error) {
      setYoutubeFormError(ytValidation.error);
      return;
    }

    setYoutubeFormError(null);
    setIsSavingYoutubeSettings(true);
    try {
      const nextIsShort = youtubeIsShortStoryInput;
      const nextEpisodes = ytValidation.episodes;
      const nextVideoId = ytValidation.firstVideoId;
      const nextUrl = nextEpisodes[0]?.url || '';
      const nextVipLocked = nextEpisodes.length > 0 ? Boolean(youtubeVipLockedInput) : false;

      await updateNovelMetadataInFirestore(
        youtubeManagingNovel.id,
        {
          isShortStory: nextIsShort,
          youtubeEpisodes: nextEpisodes,
          youtubeVideoId: nextVideoId,
          youtubeUrl: nextUrl,
          youtubeLink: nextUrl,
          isYoutubeVipLocked: nextVipLocked,
        },
        { touchUpdatedAt: false }
      );

      onUpdateNovelYoutubeSettings?.(youtubeManagingNovel.id, {
        isShortStory: nextIsShort,
        youtubeVideoId: nextVideoId,
        youtubeUrl: nextUrl,
        youtubeEpisodes: nextEpisodes,
        isYoutubeVipLocked: nextVipLocked,
      });

      setYoutubeManagingNovel(null);
    } catch (err: any) {
      setYoutubeFormError(err?.message || 'Không thể lưu cấu hình YouTube vào Firestore.');
    } finally {
      setIsSavingYoutubeSettings(false);
    }
  };

  // Batch chapters state
  const [selectedNovelId, setSelectedNovelId] = useState<string>(novels?.[0]?.id || '');
  const [batchRawText, setBatchRawText] = useState('');
  const [batchSuccessMsg, setBatchSuccessMsg] = useState('');

  // Revenue Share rates
  const [authorRate, setAuthorRate] = useState(royaltyConfig.authorRate);
  const [editorRate, setEditorRate] = useState(royaltyConfig.editorRate);
  const [exclusiveRate, setExclusiveRate] = useState(royaltyConfig.exclusiveRate);
  const [configSaved, setConfigSaved] = useState(false);

  const [submissionFilterStatus, setSubmissionFilterStatus] = useState<'pending' | 'processed'>('pending');
  const [rejectingSubId, setRejectingSubId] = useState<string | null>(null);
  const [rejectionReasonText, setRejectionReasonText] = useState<string>('');
  const [confirmingWithdrawId, setConfirmingWithdrawId] = useState<string | null>(null);
  const [rejectingWithdrawId, setRejectingWithdrawId] = useState<string | null>(null);
  const [rejectWithdrawReason, setRejectWithdrawReason] = useState<string>('');
  const [payoutFilterStatus, setPayoutFilterStatus] = useState<'all' | 'pending' | 'approved' | 'rejected'>('pending');
  const [payoutVisibleLimit, setPayoutVisibleLimit] = useState<number>(20);
  const [processingWithdrawIds, setProcessingWithdrawIds] = useState<Set<string>>(new Set());
  const processingWithdrawUiRef = useRef<Set<string>>(new Set());
  const [withdrawSuccessMsg, setWithdrawSuccessMsg] = useState<string | null>(null);

  // 12. Thông Báo Toàn Trang (Global Banner) State
  const isAuthorizedGlobalBannerAdmin = checkIsAdmin(user?.email);
  const [bannerIsActive, setBannerIsActive] = useState<boolean>(false);
  const [bannerMessage, setBannerMessage] = useState<string>('');
  const [bannerUpdatedAt, setBannerUpdatedAt] = useState<number | null>(null);
  const [isLoadingBanner, setIsLoadingBanner] = useState<boolean>(false);
  const [isSavingBanner, setIsSavingBanner] = useState<boolean>(false);
  const [bannerLoadedOnce, setBannerLoadedOnce] = useState<boolean>(false);
  const [bannerFeedback, setBannerFeedback] = useState<{
    type: 'success' | 'warning_error';
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!isOpen || activeTab !== 'global_banner' || bannerLoadedOnce || !isAuthorizedGlobalBannerAdmin) {
      return;
    }
    let mounted = true;
    setIsLoadingBanner(true);
    setBannerFeedback(null);
    fetchGlobalBannerSettingsForAdmin()
      .then((res) => {
        if (!mounted) return;
        setBannerIsActive(res.isActive);
        setBannerMessage(res.message);
        setBannerUpdatedAt(res.updatedAt ?? null);
        setBannerLoadedOnce(true);
      })
      .catch((err: any) => {
        if (!mounted) return;
        setBannerFeedback({
          type: 'warning_error',
          text: `Không thể tải cấu hình Thông Báo Toàn Trang: ${err?.message || 'Lỗi kết nối hệ thống'}`,
        });
      })
      .finally(() => {
        if (mounted) setIsLoadingBanner(false);
      });
    return () => {
      mounted = false;
    };
  }, [isOpen, activeTab, bannerLoadedOnce, isAuthorizedGlobalBannerAdmin]);

  const handleSaveGlobalBanner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthorizedGlobalBannerAdmin || isSavingBanner) return;

    setIsSavingBanner(true);
    setBannerFeedback(null);
    try {
      const saved = await saveGlobalBannerSettings({
        isActive: bannerIsActive,
        message: bannerMessage,
        adminEmail: user?.email,
      });
      setBannerIsActive(saved.isActive);
      setBannerMessage(saved.message);
      setBannerUpdatedAt(saved.updatedAt ?? Date.now());
      setBannerFeedback({
        type: 'success',
        text: saved.isActive
          ? '✓ Đã lưu và BẬT Thông Báo Toàn Trang trên đầu Trang Chủ (1 lượt Write vào settings/global_banner).'
          : '✓ Đã lưu và TẮT Thông Báo Toàn Trang (banner sẽ ẩn hoàn toàn trên Trang Chủ).',
      });
    } catch (err: any) {
      let msg = err?.message || 'Lỗi không xác định khi lưu Thông Báo Toàn Trang.';
      try {
        const parsed = JSON.parse(msg);
        if (parsed?.error) msg = parsed.error;
      } catch {}
      setBannerFeedback({
        type: 'warning_error',
        text: `Cảnh báo lỗi hệ thống: ${msg}`,
      });
    } finally {
      setIsSavingBanner(false);
    }
  };

  const safeTopUpRequests = useMemo(
    () => (Array.isArray(topUpRequests) ? topUpRequests : []),
    [topUpRequests]
  );
  const safeWithdrawalRequests = useMemo(
    () => (Array.isArray(withdrawalRequests) ? withdrawalRequests : []),
    [withdrawalRequests]
  );

  const toTimestampMs = (val: any): number => {
    if (typeof val === 'number' && Number.isFinite(val)) return val;
    if (val && typeof val.toMillis === 'function') return val.toMillis();
    if (val && typeof val.seconds === 'number') return val.seconds * 1000;
    return 0;
  };

  const formatYearMonthMmYyyy = (ym: string): string => {
    const m = /^(\d{4})-(\d{2})$/.exec((ym || '').trim());
    return m ? `${m[2]}/${m[1]}` : ym;
  };

  const vnStartOfDayMs = getVietnamStartOfDayMs();

  // Hiển thị Doanh Thu Tháng trực tiếp từ monthlyStats (getAggregateFromServer phía máy chủ, KHÔNG fallback cộng 20 dòng)
  const selectedTopUpMonthLabel = formatYearMonthMmYyyy(selectedTopUpMonth);

  // Tính doanh thu & Xu đã duyệt HÔM NAY từ cache tháng hiện tại bằng useMemo (0 Reads phát sinh)
  const { todayRevenueVnd, todayXuApproved } = useMemo(() => {
    if (!isOpen) return { todayRevenueVnd: 0, todayXuApproved: 0 };
    const approvedTopUpsById = new Map<string, TopUpRequest>();
    [
      ...(monthlyTopUpCache[currentVnMonthKey] || []),
      ...safeTopUpRequests,
    ].forEach((req) => {
      if (!req?.id || req.status !== 'approved') return;
      approvedTopUpsById.set(req.id, req);
    });

    let rev = 0;
    let xu = 0;
    approvedTopUpsById.forEach((r) => {
      const actionTimeMs =
        toTimestampMs(r.processedAt) || toTimestampMs(r.approvedAt) || toTimestampMs(r.createdAt);
      if (actionTimeMs >= vnStartOfDayMs) {
        rev += Number(r.amountVnd) || 0;
        xu += Number(r.xuAmount) || 0;
      }
    });
    return { todayRevenueVnd: rev, todayXuApproved: xu };
  }, [isOpen, monthlyTopUpCache, currentVnMonthKey, safeTopUpRequests, vnStartOfDayMs]);

  // TAB 3 (RÚT LƯƠNG): Dữ liệu đang chọn, lọc theo Ngày/Gmail & 4 thẻ thống kê bằng useMemo (luôn gọi cố định trên mọi lần render, 0 Reads phát sinh)
  const selectedPayoutMonthLabel = formatYearMonthMmYyyy(selectedPayoutMonth);
  const activePayoutSourceList = useMemo<WithdrawalRequest[]>(() => {
    if (!isOpen) return [];
    if (globalPayoutGmailEmail) return globalPayoutGmailResults;
    if (monthlyWithdrawalCache[selectedPayoutMonth] !== undefined) {
      return monthlyWithdrawalCache[selectedPayoutMonth];
    }
    return safeWithdrawalRequests.filter(
      (w) => getVietnamYearMonthKey(toTimestampMs(w.createdAt)) === selectedPayoutMonth
    );
  }, [
    isOpen,
    globalPayoutGmailEmail,
    globalPayoutGmailResults,
    monthlyWithdrawalCache,
    selectedPayoutMonth,
    safeWithdrawalRequests,
  ]);

  const scopedWithdrawalRequests = useMemo(() => {
    if (!isOpen) return [];
    const qEmail = appliedPayoutGmailFilter.trim().toLowerCase();
    return (activePayoutSourceList || []).filter((req) => {
      if (!globalPayoutGmailEmail && selectedPayoutDate) {
        const reqDateKey = getVietnamDateKey(toTimestampMs(req.createdAt));
        if (reqDateKey !== selectedPayoutDate) return false;
      }
      if (qEmail) {
        const emailMatch = (req.authorEmail || '').toLowerCase().includes(qEmail);
        const nameMatch = (req.authorName || '').toLowerCase().includes(qEmail);
        const codeMatch = (req.code || '').toLowerCase().includes(qEmail);
        if (!emailMatch && !nameMatch && !codeMatch) return false;
      }
      return true;
    });
  }, [isOpen, activePayoutSourceList, globalPayoutGmailEmail, selectedPayoutDate, appliedPayoutGmailFilter]);

  const payoutTabCounts = useMemo(
    () => ({
      pending: scopedWithdrawalRequests.filter((r) => r.status === 'pending').length,
      approved: scopedWithdrawalRequests.filter((r) => r.status === 'approved').length,
      rejected: scopedWithdrawalRequests.filter((r) => r.status === 'rejected').length,
      all: scopedWithdrawalRequests.length,
    }),
    [scopedWithdrawalRequests]
  );

  const filteredWithdrawals = useMemo(
    () =>
      scopedWithdrawalRequests.filter((r) =>
        payoutFilterStatus === 'all' ? true : r.status === payoutFilterStatus
      ),
    [scopedWithdrawalRequests, payoutFilterStatus]
  );

  const selectedMonthPayoutStats = useMemo(() => {
    if (!isOpen) return { vnd: 0, xu: 0 };
    const rows =
      monthlyWithdrawalCache[selectedPayoutMonth] ??
      safeWithdrawalRequests.filter(
        (w) => getVietnamYearMonthKey(toTimestampMs(w.createdAt)) === selectedPayoutMonth
      );
    let vnd = 0;
    let xu = 0;
    for (const r of rows || []) {
      if (r?.status === 'approved') {
        vnd += Number(r.amountVnd) || 0;
        xu += Number(r.amountXu) || 0;
      }
    }
    return { vnd, xu };
  }, [isOpen, monthlyWithdrawalCache, selectedPayoutMonth, safeWithdrawalRequests]);

  const todayPayoutStats = useMemo(() => {
    if (!isOpen) return { vnd: 0, xu: 0 };
    const approvedById = new Map<string, WithdrawalRequest>();
    [
      ...(monthlyWithdrawalCache[currentVnMonthKey] || []),
      ...safeWithdrawalRequests,
    ].forEach((req) => {
      if (!req?.id || req.status !== 'approved') return;
      approvedById.set(req.id, req);
    });
    let vnd = 0;
    let xu = 0;
    approvedById.forEach((r) => {
      const actionTimeMs =
        toTimestampMs(r.approvedAt) || toTimestampMs(r.createdAt);
      if (actionTimeMs >= vnStartOfDayMs) {
        vnd += Number(r.amountVnd) || 0;
        xu += Number(r.amountXu) || 0;
      }
    });
    return { vnd, xu };
  }, [isOpen, monthlyWithdrawalCache, currentVnMonthKey, safeWithdrawalRequests, vnStartOfDayMs]);

  // Nguồn dữ liệu chính của Tab Duyệt Nạp: chế độ tìm toàn bộ Gmail HOẶC tháng đang chọn (đã cache)
  const activeTopUpSourceList: TopUpRequest[] = useMemo(() => {
    if (!isOpen) return [];
    return globalGmailSearchEmail
      ? globalGmailResults
      : monthlyTopUpCache[selectedTopUpMonth] ??
          safeTopUpRequests.filter(
            (r) => getVietnamYearMonthKey(toTimestampMs(r.createdAt)) === selectedTopUpMonth
          );
  }, [
    isOpen,
    globalGmailSearchEmail,
    globalGmailResults,
    monthlyTopUpCache,
    selectedTopUpMonth,
    safeTopUpRequests,
  ]);

  // Hợp nhất ĐẦY ĐỦ các đơn Chờ duyệt (pending) để Admin không bao giờ bỏ sót đơn mới do phân trang 20 mục
  const fullPendingTopUpList: TopUpRequest[] = useMemo(() => {
    if (!isOpen) return [];
    const map = new Map<string, TopUpRequest>();
    [...(pendingTopUpRequestsList || []), ...safeTopUpRequests, ...(activeTopUpSourceList || [])].forEach(
      (req) => {
        if (req?.id && req.status === 'pending') {
          map.set(req.id, req);
        }
      }
    );
    return Array.from(map.values()).sort(
      (a, b) => toTimestampMs(b.createdAt) - toTimestampMs(a.createdAt)
    );
  }, [isOpen, pendingTopUpRequestsList, safeTopUpRequests, activeTopUpSourceList]);

  if (!isOpen) return null;

  const safeNovels = Array.isArray(novels) ? novels : [];
  const safeNovelSubmissions = Array.isArray(novelSubmissions) ? novelSubmissions : [];
  const safeNovelReports = Array.isArray(novelReports) ? novelReports : [];

  const targetNovel = safeNovels.find((n) => n.id === selectedNovelId) || safeNovels[0];

  const shortStoriesCount = safeNovels.filter((n) => Boolean(n.isShortStory)).length;

  const missingMaleNovelsCount = safeNovels.filter((n) => {
    const { totalChapters, namMinhCount } = getNovelMp3Counts(n);
    return totalChapters > 0 ? namMinhCount < totalChapters : namMinhCount === 0;
  }).length;

  const missingFemaleNovelsCount = safeNovels.filter((n) => {
    const { totalChapters, hangNgaCount } = getNovelMp3Counts(n);
    return totalChapters > 0 ? hangNgaCount < totalChapters : hangNgaCount === 0;
  }).length;

  const filteredNovels = safeNovels.filter((n) => {
    const q = novelSearchQuery.toLowerCase().trim();
    const matchesSearch = 
      !q ||
      (n.title || '').toLowerCase().includes(q) ||
      (n.author || '').toLowerCase().includes(q) ||
      (n.editor && n.editor.toLowerCase().includes(q));
    
    if (!matchesSearch) return false;
    if (novelStatusFilter === 'visible') return !n.isHidden;
    if (novelStatusFilter === 'hidden') return !!n.isHidden;
    if (novelStatusFilter === 'scheduled') {
      const info = getNovelPublicVisibilityInfo(n);
      return !info.isManuallyHidden && info.isScheduledPending;
    }
    if (novelStatusFilter === 'short_stories') return Boolean(n.isShortStory);
    if (novelStatusFilter === 'missing_male') {
      const { totalChapters, namMinhCount } = getNovelMp3Counts(n);
      return totalChapters > 0 ? namMinhCount < totalChapters : namMinhCount === 0;
    }
    if (novelStatusFilter === 'missing_female') {
      const { totalChapters, hangNgaCount } = getNovelMp3Counts(n);
      return totalChapters > 0 ? hangNgaCount < totalChapters : hangNgaCount === 0;
    }
    return true;
  });

  const formatDateTimeDdMmYyyyHhMm = (val: any): string => {
    const ms = toTimestampMs(val);
    if (!ms) return '--/--/---- --:--';
    const vnDate = new Date(ms + 7 * 60 * 60 * 1000);
    const dd = String(vnDate.getUTCDate()).padStart(2, '0');
    const mm = String(vnDate.getUTCMonth() + 1).padStart(2, '0');
    const yyyy = vnDate.getUTCFullYear();
    const hh = String(vnDate.getUTCHours()).padStart(2, '0');
    const min = String(vnDate.getUTCMinutes()).padStart(2, '0');
    return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
  };

  const scopedPendingRequests = fullPendingTopUpList.filter((req) => {
    if (selectedTopUpDate) {
      const reqDateKey = getVietnamDateKey(toTimestampMs(req.createdAt));
      if (reqDateKey !== selectedTopUpDate) return false;
    }
    const qEmail = appliedGmailFilter.trim().toLowerCase();
    if (qEmail) {
      const reqEmail = (req.userEmail || '').toLowerCase();
      if (!reqEmail.includes(qEmail)) return false;
    }
    return true;
  });

  // Lọc theo Ngày cụ thể và Gmail (trên dữ liệu đã tải, 0 Reads thêm)
  const scopedTopUpRequests = (activeTopUpSourceList || []).filter((req) => {
    if (!globalGmailSearchEmail && selectedTopUpDate) {
      const reqDateKey = getVietnamDateKey(toTimestampMs(req.createdAt));
      if (reqDateKey !== selectedTopUpDate) return false;
    }
    const qEmail = appliedGmailFilter.trim().toLowerCase();
    if (qEmail) {
      const reqEmail = (req.userEmail || '').toLowerCase();
      if (!reqEmail.includes(qEmail)) return false;
    }
    return true;
  });

  const hasActiveLocalTopUpSubFilter = Boolean(
    globalGmailSearchEmail || selectedTopUpDate || appliedGmailFilter.trim()
  );

  // Đếm 4 tab trạng thái trong phạm vi đang lọc
  // - Chờ duyệt luôn phản ánh đủ toàn bộ đơn pending
  // - Đã duyệt lấy trực tiếp từ monthlyStats.approvedCount của máy chủ (KHÔNG fallback đếm 20 dòng)
  const topUpTabCounts = {
    pending: globalGmailSearchEmail
      ? scopedTopUpRequests.filter((r) => r.status === 'pending').length
      : scopedPendingRequests.length,
    approved: !hasActiveLocalTopUpSubFilter
      ? monthlyStatsError
        ? '!'
        : isLoadingMonthlyStats
          ? '...'
          : monthlyStats.approvedCount
      : scopedTopUpRequests.filter((r) => r.status === 'approved').length,
    rejected: scopedTopUpRequests.filter((r) => r.status === 'rejected').length,
    all: scopedTopUpRequests.length,
  };

  const filteredRequests =
    !globalGmailSearchEmail && filterStatus === 'pending'
      ? scopedPendingRequests
      : scopedTopUpRequests.filter((r) => {
          if (filterStatus === 'all') return true;
          return r.status === filterStatus;
        });

  // Cảnh báo trùng lặp: cùng 1 Gmail gửi >= 2 yêu cầu nạp giống nhau về số tiền trong vòng 24 giờ
  const duplicateRequestIds = new Set<string>();
  const duplicateCheckGroups = new Map<string, TopUpRequest[]>();
  (activeTopUpSourceList || []).forEach((req) => {
    if (req.status === 'cancelled') return;
    const normEmail = (req.userEmail || '').trim().toLowerCase();
    if (!normEmail) return;
    const key = `${normEmail}::${Number(req.amountVnd) || 0}`;
    const arr = duplicateCheckGroups.get(key) || [];
    arr.push(req);
    duplicateCheckGroups.set(key, arr);
  });
  duplicateCheckGroups.forEach((items) => {
    if (items.length < 2) return;
    const DAY_MS = 24 * 60 * 60 * 1000;
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        const t1 = toTimestampMs(items[i].createdAt);
        const t2 = toTimestampMs(items[j].createdAt);
        if (Math.abs(t1 - t2) <= DAY_MS) {
          duplicateRequestIds.add(items[i].id);
          duplicateRequestIds.add(items[j].id);
        }
      }
    }
  });

  const pendingSubmissions = safeNovelSubmissions.filter((s) => s.status === 'pending');
  const processedSubmissions = safeNovelSubmissions.filter((s) => s.status !== 'pending');
  const displayedSubmissions = submissionFilterStatus === 'pending' ? pendingSubmissions : processedSubmissions;
  const hasLoadedCurrentMonthTopUps = monthlyTopUpCache[currentVnMonthKey] !== undefined;
  const localCurrentMonthPendingTopUps = hasLoadedCurrentMonthTopUps
    ? (monthlyTopUpCache[currentVnMonthKey] || []).filter((r) => r.status === 'pending').length
    : safeTopUpRequests.filter((r) => r.status === 'pending').length;
  const pendingTopUpCount = Math.max(
    0,
    serverPendingCounts ? serverPendingCounts.topups : localCurrentMonthPendingTopUps
  );
  const pendingSubmissionsBadgeCount = visitedTabsRef.current.has('submissions')
    ? pendingSubmissions.length
    : Math.max(pendingSubmissions.length, serverPendingCounts?.submissions || 0);
  const pendingWithdrawalCount = Math.max(
    0,
    serverPendingCounts
      ? serverPendingCounts.withdrawals
      : safeWithdrawalRequests.filter((w) => w.status === 'pending')?.length || 0
  );
  const pendingReportsCount = visitedTabsRef.current.has('reports')
    ? safeNovelReports.filter((r) => r.status === 'pending')?.length || 0
    : Math.max(safeNovelReports.filter((r) => r.status === 'pending')?.length || 0, serverPendingCounts?.reports || 0);
  const pendingChatsCount = Math.max(0, serverPendingCounts?.chats ?? 0);
  const totalAdminPendingCount =
    pendingTopUpCount +
    pendingSubmissionsBadgeCount +
    pendingWithdrawalCount +
    pendingReportsCount +
    pendingChatsCount;

  const allTimeRevenueVnd = financeStats?.totalRevenueVnd ?? 0;
  const allTimeApprovedXu = financeStats?.totalApprovedXu ?? 0;

  const allTimePayoutVnd = Math.max(allTimePayoutStats?.totalVnd ?? 0, selectedMonthPayoutStats.vnd);
  const allTimePayoutXu = Math.max(allTimePayoutStats?.totalXu ?? 0, selectedMonthPayoutStats.xu);

  const applyWithdrawalPatchInMemory = (
    requestId: string,
    updater: (prevReq: WithdrawalRequest) => WithdrawalRequest
  ) => {
    setMonthlyWithdrawalCache((prev) => {
      const next: Record<string, WithdrawalRequest[]> = {};
      for (const [k, list] of Object.entries(prev)) {
        next[k] = list.map((r) => (r.id === requestId ? updater(r) : r));
      }
      return next;
    });
    setGlobalPayoutGmailResults((prev) =>
      prev.map((r) => (r.id === requestId ? updater(r) : r))
    );
  };

  const handleSelectPayoutMonth = (nextMonth: string) => {
    if (!nextMonth) return;
    setGlobalPayoutGmailEmail(null);
    setSelectedPayoutMonth(nextMonth);
    setPayoutVisibleLimit(20);
    if (selectedPayoutDate && !selectedPayoutDate.startsWith(nextMonth)) {
      setSelectedPayoutDate('');
    }
    if (monthlyWithdrawalCache[nextMonth] === undefined) {
      void loadMonthWithdrawals(nextMonth);
    }
  };

  const handleSelectPayoutDate = (nextDate: string) => {
    setGlobalPayoutGmailEmail(null);
    setSelectedPayoutDate(nextDate);
    setPayoutVisibleLimit(20);
    if (nextDate && nextDate.length >= 7) {
      const monthFromDate = nextDate.slice(0, 7);
      if (monthFromDate !== selectedPayoutMonth) {
        setSelectedPayoutMonth(monthFromDate);
        if (monthlyWithdrawalCache[monthFromDate] === undefined) {
          void loadMonthWithdrawals(monthFromDate);
        }
      }
    }
  };

  const handleSubmitLocalPayoutGmailSearch = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setAppliedPayoutGmailFilter(payoutGmailSearchInput.trim());
    setPayoutVisibleLimit(20);
  };

  const handleSearchAllPayoutHistoryByGmail = async () => {
    const clean = payoutGmailSearchInput.trim().toLowerCase();
    if (!clean) {
      setPayoutFeedback({
        type: 'warning_error',
        text: 'Vui lòng nhập Gmail tác giả trước khi tìm toàn bộ lịch sử rút lương.',
      });
      return;
    }
    setIsSearchingGlobalPayoutGmail(true);
    setPayoutFeedback(null);
    try {
      const rows = await fetchWithdrawalRequestsByGmailFromFirestore(clean);
      setGlobalPayoutGmailEmail(clean);
      setGlobalPayoutGmailResults(Array.isArray(rows) ? rows : []);
      setAppliedPayoutGmailFilter(clean);
      setPayoutVisibleLimit(20);
    } catch (err: any) {
      console.warn('Lỗi tìm lịch sử rút lương theo Gmail:', err);
      setPayoutFeedback({
        type: 'warning_error',
        text: `Không thể tìm lịch sử Gmail "${clean}": ${err?.message || 'Lỗi truy vấn Firebase'}`,
      });
    } finally {
      setIsSearchingGlobalPayoutGmail(false);
    }
  };

  const handleExitGlobalPayoutGmailSearch = () => {
    setGlobalPayoutGmailEmail(null);
    setGlobalPayoutGmailResults([]);
    setPayoutVisibleLimit(20);
  };

  const handleBatchPublish = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedNovelId || !batchRawText.trim() || !targetNovel) return;

    const currentCount = targetNovel.chapters?.length || 0;
    const finalChapters = parseBatchChapters(
      batchRawText,
      currentCount,
      currentCount + 100
    );

    if ((finalChapters?.length || 0) === 0) {
      alert('Không nhận diện được chương nào. Hãy đảm bảo format dạng: === Chương [X]: Tiêu đề ===');
      return;
    }

    onAddBatchChapters(selectedNovelId, finalChapters);
    setBatchSuccessMsg(`Đã đăng thành công ${finalChapters?.length || 0} chương mới vào truyện "${targetNovel.title}"!`);
    setBatchRawText('');
    setTimeout(() => setBatchSuccessMsg(''), 4000);
  };

  const handleQuickGenerateDemo = (count: number) => {
    if (!targetNovel) return;
    const startNum = (targetNovel.chapters?.length || 0) + 1;

    let demoText = '';
    for (let i = 0; i < count; i++) {
      const num = startNum + i;
      demoText += `=== Chương ${num}: Diễn biến cao trào hồi mục ${num} ===\n\nGió thu thổi qua mái ngói lưu ly phủ đầy rêu phong. Nhân vật chính bước những bước đi vững chãi vào đại điện, ánh mắt ngập tràn sự kiên định sau chuỗi ngày khổ luyện gian nan.\n\n"Ngươi rốt cuộc đã chịu xuất hiện rồi sao?" Tiếng cười trầm thấp vang lên từ trong góc tối, báo hiệu một cuộc chạm trán không thể tránh khỏi.\n\n`;
    }
    setBatchRawText(demoText);
  };

  const handleCopyStk = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedStkId(id);
    setTimeout(() => setCopiedStkId(null), 2000);
  };

  const handleCopyEmail = (id: string, email: string) => {
    if (!email) return;
    navigator.clipboard.writeText(email);
    setCopiedEmailId(id);
    setTimeout(() => setCopiedEmailId(null), 2000);
  };

  const applyTopUpPatchInMemory = (requestId: string, updater: (prevReq: TopUpRequest) => TopUpRequest) => {
    setMonthlyTopUpCache((prev) => {
      const next: Record<string, TopUpRequest[]> = {};
      for (const [k, list] of Object.entries(prev)) {
        next[k] = list.map((r) => (r.id === requestId ? updater(r) : r));
      }
      return next;
    });
    setPendingTopUpRequestsList((prev) =>
      prev
        .map((r) => (r.id === requestId ? updater(r) : r))
        .filter((r) => r.status === 'pending')
    );
    setGlobalGmailResults((prev) => prev.map((r) => (r.id === requestId ? updater(r) : r)));
    setInspectingBillRequest((prev) => (prev && prev.id === requestId ? updater(prev) : prev));
  };

  const handleSelectTopUpMonth = (nextMonth: string) => {
    if (!nextMonth) return;
    setGlobalGmailSearchEmail(null);
    setSelectedTopUpMonth(nextMonth);
    if (selectedTopUpDate && !selectedTopUpDate.startsWith(nextMonth)) {
      setSelectedTopUpDate('');
    }
    if (monthlyTopUpCache[nextMonth] === undefined) {
      loadMonthTopUps(nextMonth);
    }
  };

  const handleSelectTopUpDate = (nextDate: string) => {
    setGlobalGmailSearchEmail(null);
    setSelectedTopUpDate(nextDate);
    if (nextDate && nextDate.length >= 7) {
      const monthFromDate = nextDate.slice(0, 7);
      if (monthFromDate !== selectedTopUpMonth) {
        setSelectedTopUpMonth(monthFromDate);
        if (monthlyTopUpCache[monthFromDate] === undefined) {
          loadMonthTopUps(monthFromDate);
        }
      }
    }
  };

  const handleSubmitLocalGmailSearch = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setAppliedGmailFilter(gmailSearchInput.trim());
  };

  const handleSearchAllHistoryByGmail = async () => {
    const clean = gmailSearchInput.trim().toLowerCase();
    if (!clean) {
      setTopUpFeedback({
        type: 'warning_error',
        text: 'Vui lòng nhập Gmail người nạp trước khi tìm toàn bộ lịch sử.',
      });
      return;
    }
    setAppliedGmailFilter(clean);
    setIsSearchingGlobalGmail(true);
    setTopUpFeedback(null);
    try {
      const results = await fetchTopUpRequestsByGmailFromFirestore(clean);
      setGlobalGmailSearchEmail(clean);
      setGlobalGmailResults(Array.isArray(results) ? results : []);
      setFilterStatus('all');
    } catch (err: any) {
      setTopUpFeedback({
        type: 'warning_error',
        text: `Không thể truy vấn lịch sử Gmail "${clean}": ${err?.message || 'Lỗi kết nối Firestore'}`,
      });
    } finally {
      setIsSearchingGlobalGmail(false);
    }
  };

  const handleExitGlobalGmailSearch = () => {
    setGlobalGmailSearchEmail(null);
    setGlobalGmailResults([]);
  };

  // Xử lý duyệt nạp xu nguyên tử (1 Write cập nhật bill + cộng Xu ví User, không xóa, không re-fetch danh sách)
  const handleApprove = async (docId: string) => {
    const targetReq =
      activeTopUpSourceList.find((r) => r.id === docId) ||
      pendingTopUpRequestsList.find((r) => r.id === docId) ||
      safeTopUpRequests.find((r) => r.id === docId);
    if (!targetReq) return;

    if (processingRequestId || targetReq.status !== 'pending') {
      console.warn(`[Admin] Lệnh nạp ${docId} không ở trạng thái pending hoặc đang được xử lý.`);
      return;
    }

    setProcessingRequestId(docId);
    try {
      const adminEmail = user?.email || 'admin@daotam.vn';
      const approvedResult = await approveTopUpTransactionInFirestore(docId, adminEmail);
      const approvedNow = approvedResult.processedAt || Date.now();
      const updatedReq: TopUpRequest = {
        ...targetReq,
        status: 'approved',
        approvedAt: approvedNow,
        processedAt: approvedNow,
        processedBy: approvedResult.processedBy || adminEmail,
      };

      applyTopUpPatchInMemory(docId, () => updatedReq);

      setFinanceStats((prev) => ({
        totalRevenueVnd: (prev?.totalRevenueVnd || 0) + (Number(approvedResult.amountVnd) || 0),
        totalApprovedXu: (prev?.totalApprovedXu || 0) + (Number(approvedResult.xuAmount) || 0),
        updatedAt: approvedNow,
      }));

      // Cộng trực tiếp vào state monthlyStats nếu đơn thuộc tháng đang xem (0 Reads thêm, không tạo useEffect phụ)
      const orderMonthKey = getVietnamYearMonthKey(toTimestampMs(targetReq.createdAt) || approvedNow);
      if (orderMonthKey === selectedTopUpMonth && !monthlyStatsError) {
        setMonthlyStats((prev) => ({
          totalVnd: prev.totalVnd + (Number(approvedResult.amountVnd) || 0),
          totalXu: prev.totalXu + (Number(approvedResult.xuAmount) || 0),
          approvedCount: prev.approvedCount + 1,
        }));
      }

      onApproveRequest(docId, {
        alreadyProcessedInFirestore: true,
        approvedRequest: updatedReq,
        nextXu: approvedResult.nextXu,
      });

      setTopUpFeedback({
        type: 'success',
        text: `Đã duyệt lệnh "${targetReq.transferCode}" (+${targetReq.xuAmount.toLocaleString('vi-VN')} Xu) cho ${targetReq.userEmail || targetReq.userName}.`,
      });
    } catch (err: any) {
      console.error('Lỗi khi duyệt nạp xu:', err);
      let errMsg = err?.message || 'Lỗi mạng hoặc không thể kết nối tới cơ sở dữ liệu.';
      try {
        const parsed = JSON.parse(errMsg);
        if (parsed && parsed.error) errMsg = parsed.error;
      } catch {}
      setTopUpFeedback({
        type: 'warning_error',
        text: `Cảnh báo lỗi duyệt nạp tiền: ${errMsg}`,
      });
    } finally {
      setProcessingRequestId(null);
    }
  };

  // Mở modal nhập lý do từ chối
  const openRejectModal = (req: TopUpRequest) => {
    if (processingRequestId || req.status !== 'pending') return;
    setRejectingModalRequest(req);
    setRejectReasonInput('');
  };

  // Xác nhận từ chối bill (tuyệt đối KHÔNG deleteDoc, chỉ cập nhật status='rejected', processedAt, processedBy, rejectReason)
  const handleConfirmReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectingModalRequest || processingRequestId) return;
    const targetReq = rejectingModalRequest;
    const docId = targetReq.id;
    const finalReason = rejectReasonInput.trim() || 'Chưa khớp giao dịch trên sao kê ngân hàng';

    setProcessingRequestId(docId);
    try {
      const adminEmail = user?.email || 'admin@daotam.vn';
      const rejectedResult = await rejectTopUpTransactionInFirestore(docId, finalReason, adminEmail);
      const rejectedNow = rejectedResult.processedAt || Date.now();
      const updatedReq: TopUpRequest = {
        ...targetReq,
        status: 'rejected',
        rejectedAt: rejectedNow,
        processedAt: rejectedNow,
        processedBy: rejectedResult.processedBy || adminEmail,
        rejectReason: rejectedResult.rejectReason || finalReason,
        rejectionReason: rejectedResult.rejectReason || finalReason,
      };

      applyTopUpPatchInMemory(docId, () => updatedReq);
      setRejectingModalRequest(null);
      setRejectReasonInput('');

      onRejectRequest(docId, finalReason, {
        alreadyProcessedInFirestore: true,
        rejectedRequest: updatedReq,
      });

      setTopUpFeedback({
        type: 'success',
        text: `Đã từ chối lệnh "${targetReq.transferCode}" của ${targetReq.userEmail || targetReq.userName} (lý do: ${finalReason}).`,
      });
    } catch (err: any) {
      console.error('Lỗi khi từ chối nạp xu:', err);
      let errMsg = err?.message || 'Lỗi mạng hoặc không thể cập nhật cơ sở dữ liệu.';
      try {
        const parsed = JSON.parse(errMsg);
        if (parsed && parsed.error) errMsg = parsed.error;
      } catch {}
      setTopUpFeedback({
        type: 'warning_error',
        text: `Cảnh báo lỗi từ chối lệnh nạp: ${errMsg}`,
      });
    } finally {
      setProcessingRequestId(null);
    }
  };

  const handleSaveRoyaltyConfig = (e: React.FormEvent) => {
    e.preventDefault();
    if (onUpdateRoyaltyConfig) {
      onUpdateRoyaltyConfig({ authorRate, editorRate, exclusiveRate });
    }
    setConfigSaved(true);
    setTimeout(() => setConfigSaved(false), 2500);
  };

  const handleSelectTab = (
    tab: 'requests' | 'submissions' | 'payouts' | 'reports' | 'novels' | 'batch' | 'comments' | 'tools' | 'users' | 'support_chat' | 'global_banner'
  ) => {
    setActiveTab(tab);
    setIsMobileMenuOpen(false);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-50 text-slate-900 flex flex-col h-screen w-screen overflow-hidden animate-in fade-in duration-150">
      
      {/* 1. Header Trang Quản Trị Admin (Cố định top-0, z-40, h-16) */}
      <header className="fixed top-0 inset-x-0 z-40 h-16 bg-white/95 backdrop-blur-md border-b border-pink-100 shadow-xs">
        {/* Header Mobile (< md): Tối giản gọn gàng đúng 3 phần (Hamburger + tổng badge | Admin Đạo Tâm | Thoát) */}
        <div className="flex md:hidden items-center justify-between h-full px-3 gap-2">
          <button
            type="button"
            onClick={() => setIsMobileMenuOpen(true)}
            aria-label="Mở danh mục quản lý"
            className="relative min-w-[44px] min-h-[44px] rounded-xl bg-pink-50 hover:bg-pink-100 text-pink-600 flex items-center justify-center border border-pink-200 transition-colors cursor-pointer shrink-0"
          >
            <Menu className="w-5 h-5" />
            {totalAdminPendingCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-black flex items-center justify-center leading-none shadow-sm ring-2 ring-white tabular-nums">
                {totalAdminPendingCount > 99 ? '99+' : totalAdminPendingCount}
              </span>
            )}
          </button>

          <h1 className="text-base font-black bg-gradient-to-r from-pink-600 to-rose-500 bg-clip-text text-transparent truncate text-center">
            Admin Đạo Tâm
          </h1>

          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-3 py-2 rounded-xl bg-pink-600 hover:bg-pink-700 text-white text-xs font-bold flex items-center gap-1 shadow-xs transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Thoát</span>
          </button>
        </div>

        {/* Header Desktop (>= md): Đầy đủ thông tin & thao tác quản trị */}
        <div className="hidden md:flex items-center justify-between h-full px-5">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-pink-50 text-slate-700 hover:text-pink-600 text-xs font-bold transition cursor-pointer border border-slate-200 whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-4 h-4 text-pink-600" />
              <span>Quay lại trang chủ</span>
            </button>
            
            <div className="h-5 w-px bg-slate-200" />
            
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-pink-50 border border-pink-200 flex items-center justify-center text-pink-600 shadow-xs shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <h1 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                  Hệ Thống Quản Trị Admin — <span className="text-pink-600">Đạo Tâm</span>
                </h1>
                <p className="text-[11px] text-pink-600 font-semibold">
                  Kiểm duyệt tác phẩm, đối soát lương &amp; vận hành nền tảng
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {totalAdminPendingCount > 0 && (
              <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-pink-50 border border-pink-200 text-pink-700 text-xs font-bold">
                <span className="w-2 h-2 rounded-full bg-pink-600" />
                <span>
                  {totalAdminPendingCount} việc cần xử lý
                </span>
              </div>
            )}

            <div className="flex items-center gap-2 text-xs bg-slate-100 px-3 py-1.5 rounded-xl border border-slate-200">
              <span className="font-bold text-slate-800">{user.displayName || 'Admin'}</span>
              <span className="text-[9px] bg-pink-600 text-white px-2 py-0.5 rounded font-black tracking-wide">
                SUPER ADMIN
              </span>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
              title="Đóng trang quản trị"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      {/* 2. Thân Trang: Drawer Sidebar trên Mobile + Cột cố định trên Desktop */}
      <div className="flex-1 flex h-full overflow-hidden relative">
        
        {/* Lớp phủ đen mờ Backdrop trên Mobile khi Drawer mở */}
        {isMobileMenuOpen && (
          <div
            onClick={() => setIsMobileMenuOpen(false)}
            aria-hidden="true"
            className="fixed inset-0 z-40 bg-black/50 backdrop-blur-[1px] md:hidden transition-opacity"
          />
        )}

        {/* SIDEBAR (<aside>): Overlay Drawer trượt trên Mobile (-translate-x-full -> translate-x-0), Cố định w-64 trên Desktop */}
        <aside
          className={`fixed inset-y-0 left-0 z-50 w-64 md:w-64 lg:w-72 bg-white border-r border-pink-100 flex flex-col flex-shrink-0 overflow-y-auto shadow-2xl md:shadow-none transform transition-transform duration-300 ease-in-out md:static md:translate-x-0 md:z-auto md:pt-16 md:flex ${
            isMobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          <div className="p-3.5 text-[11px] font-black uppercase tracking-wider text-slate-500 border-b border-pink-100 flex items-center justify-between bg-pink-50/40 md:bg-white">
            <span className="text-pink-700">Danh mục quản lý</span>
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] text-pink-600 font-bold bg-pink-100 px-2 py-0.5 rounded-full">
                12 mục
              </span>
              <button
                type="button"
                onClick={() => setIsMobileMenuOpen(false)}
                aria-label="Đóng menu"
                className="md:hidden p-1.5 rounded-lg text-slate-500 hover:text-pink-600 hover:bg-pink-100 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="p-2.5 space-y-1.5 flex-1 overflow-y-auto">
            
            {/* 1. Duyệt Nạp Xu */}
            <button
              type="button"
              onClick={() => handleSelectTab('requests')}
              className={`w-full p-3 rounded-xl font-semibold flex items-center justify-between transition-all cursor-pointer text-left group ${
                activeTab === 'requests'
                  ? 'bg-pink-50 text-pink-700 ring-1 ring-pink-200 shadow-xs dark:bg-pink-950/60 dark:text-pink-300 dark:ring-pink-800'
                  : 'text-slate-600 dark:text-slate-300 hover:text-pink-600 hover:bg-pink-50/40 dark:hover:bg-yellow-400 dark:hover:text-slate-900'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Coins className={`w-4 h-4 shrink-0 ${activeTab === 'requests' ? 'text-pink-600 dark:text-pink-400' : 'text-slate-400 dark:text-slate-400 group-hover:dark:text-slate-900'}`} />
                <div className="min-w-0">
                  <div className={`text-xs font-bold truncate ${activeTab === 'requests' ? 'text-pink-700 dark:text-pink-300' : 'text-slate-800 dark:text-slate-200 group-hover:dark:text-slate-900'}`}>1. Duyệt Nạp Xu</div>
                  <div className="text-[10px] text-slate-400 dark:text-slate-400 group-hover:dark:text-slate-900 font-normal truncate">Khớp lệnh MBBank</div>
                </div>
              </div>
              {pendingTopUpCount > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-pink-600 text-white text-[10px] font-black shrink-0">
                  {pendingTopUpCount}
                </span>
              )}
            </button>

            {/* 2. Kiểm Duyệt Nội Dung & Tác Giả */}
            <button
              type="button"
              onClick={() => handleSelectTab('submissions')}
              className={`w-full p-3 rounded-xl font-semibold flex items-center justify-between transition-all cursor-pointer text-left group ${
                activeTab === 'submissions'
                  ? 'bg-pink-50 text-pink-700 ring-1 ring-pink-200 shadow-xs dark:bg-pink-950/60 dark:text-pink-300 dark:ring-pink-800'
                  : 'text-slate-600 dark:text-slate-300 hover:text-pink-600 hover:bg-pink-50/40 dark:hover:bg-yellow-400 dark:hover:text-slate-900'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <BookOpen className={`w-4 h-4 shrink-0 ${activeTab === 'submissions' ? 'text-pink-600 dark:text-pink-400' : 'text-slate-400 dark:text-slate-400 group-hover:dark:text-slate-900'}`} />
                <div className="min-w-0">
                  <div className={`text-xs font-bold truncate ${activeTab === 'submissions' ? 'text-pink-700 dark:text-pink-300' : 'text-slate-800 dark:text-slate-200 group-hover:dark:text-slate-900'}`}>2. Kiểm Duyệt Tác Giả</div>
                  <div className="text-[10px] text-slate-400 dark:text-slate-400 group-hover:dark:text-slate-900 font-normal truncate">Bản thảo 5 chương &amp; STK</div>
                </div>
              </div>
              {pendingSubmissionsBadgeCount > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-pink-600 text-white text-[10px] font-black shrink-0">
                  {pendingSubmissionsBadgeCount}
                </span>
              )}
            </button>

            {/* 3. Đối Soát Lương & Duyệt Rút Xu */}
            <button
              type="button"
              onClick={() => handleSelectTab('payouts')}
              className={`w-full p-3 rounded-xl font-semibold flex items-center justify-between transition-all cursor-pointer text-left group ${
                activeTab === 'payouts'
                  ? 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200 shadow-xs dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-800'
                  : 'text-slate-600 dark:text-slate-300 hover:text-emerald-700 hover:bg-slate-50 dark:hover:bg-yellow-400 dark:hover:text-slate-900'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Building2 className={`w-4 h-4 shrink-0 ${activeTab === 'payouts' ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-400 group-hover:dark:text-slate-900'}`} />
                <div className="min-w-0">
                  <div className={`text-xs font-bold truncate ${activeTab === 'payouts' ? 'text-emerald-800 dark:text-emerald-300' : 'text-slate-800 dark:text-slate-200 group-hover:dark:text-slate-900'}`}>3. Đối Soát &amp; Rút Lương</div>
                  <div className="text-[10px] text-slate-400 dark:text-slate-400 group-hover:dark:text-slate-900 font-normal truncate">Duyệt nhuận bút tác giả</div>
                </div>
              </div>
              {pendingWithdrawalCount > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-black shrink-0">
                  {pendingWithdrawalCount}
                </span>
              )}
            </button>

            {/* 4. Báo Cáo Vi Phạm */}
            <button
              type="button"
              onClick={() => handleSelectTab('reports')}
              className={`w-full p-3 rounded-xl font-semibold flex items-center justify-between transition-all cursor-pointer text-left group ${
                activeTab === 'reports'
                  ? 'bg-rose-50 text-rose-800 ring-1 ring-rose-200 shadow-xs dark:bg-rose-950/60 dark:text-rose-300 dark:ring-rose-800'
                  : 'text-slate-600 dark:text-slate-300 hover:text-rose-600 hover:bg-slate-50 dark:hover:bg-yellow-400 dark:hover:text-slate-900'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Flag className={`w-4 h-4 shrink-0 ${activeTab === 'reports' ? 'text-rose-600 dark:text-rose-400' : 'text-slate-400 dark:text-slate-400 group-hover:dark:text-slate-900'}`} />
                <div className="min-w-0">
                  <div className={`text-xs font-bold truncate ${activeTab === 'reports' ? 'text-rose-800 dark:text-rose-300' : 'text-slate-800 dark:text-slate-200 group-hover:dark:text-slate-900'}`}>4. Báo Cáo Vi Phạm</div>
                  <div className="text-[10px] text-slate-400 dark:text-slate-400 group-hover:dark:text-slate-900 font-normal truncate">Bản quyền, 18+, reup</div>
                </div>
              </div>
              {pendingReportsCount > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-black shrink-0">
                  {pendingReportsCount}
                </span>
              )}
            </button>

            {/* 5. Quản Lý Danh Sách Truyện */}
            <button
              type="button"
              onClick={() => handleSelectTab('novels')}
              className={`w-full p-3 rounded-xl font-semibold flex items-center justify-between transition-all cursor-pointer text-left group ${
                activeTab === 'novels'
                  ? 'bg-pink-50 text-pink-700 ring-1 ring-pink-200 shadow-xs dark:bg-pink-950/60 dark:text-pink-300 dark:ring-pink-800'
                  : 'text-slate-600 dark:text-slate-300 hover:text-pink-600 hover:bg-pink-50/40 dark:hover:bg-yellow-400 dark:hover:text-slate-900'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Layers className={`w-4 h-4 shrink-0 ${activeTab === 'novels' ? 'text-pink-600 dark:text-pink-400' : 'text-slate-400 dark:text-slate-400 group-hover:dark:text-slate-900'}`} />
                <div className="min-w-0">
                  <div className={`text-xs font-bold truncate ${activeTab === 'novels' ? 'text-pink-700 dark:text-pink-300' : 'text-slate-800 dark:text-slate-200 group-hover:dark:text-slate-900'}`}>5. Quản Lý Truyện</div>
                  <div className="text-[10px] text-slate-400 dark:text-slate-400 group-hover:dark:text-slate-900 font-normal truncate">Ẩn/hiện, sửa, xóa truyện</div>
                </div>
              </div>
              <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 text-[10px] font-bold shrink-0">
                {safeNovels?.length || 0} bộ
              </span>
            </button>

            {/* 6. Đăng Chương Hàng Loạt */}
            <button
              type="button"
              onClick={() => handleSelectTab('batch')}
              className={`w-full p-3 rounded-xl font-semibold flex items-center justify-between transition-all cursor-pointer text-left group ${
                activeTab === 'batch'
                  ? 'bg-pink-50 text-pink-700 ring-1 ring-pink-200 shadow-xs dark:bg-pink-950/60 dark:text-pink-300 dark:ring-pink-800'
                  : 'text-slate-600 dark:text-slate-300 hover:text-pink-600 hover:bg-pink-50/40 dark:hover:bg-yellow-400 dark:hover:text-slate-900'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <BookPlus className={`w-4 h-4 shrink-0 ${activeTab === 'batch' ? 'text-pink-600 dark:text-pink-400' : 'text-slate-400 dark:text-slate-400 group-hover:dark:text-slate-900'}`} />
                <div className="min-w-0">
                  <div className={`text-xs font-bold truncate ${activeTab === 'batch' ? 'text-pink-700 dark:text-pink-300' : 'text-slate-800 dark:text-slate-200 group-hover:dark:text-slate-900'}`}>6. Đăng Hàng Loạt</div>
                  <div className="text-[10px] text-slate-400 dark:text-slate-400 group-hover:dark:text-slate-900 font-normal truncate">Batch Upload chương</div>
                </div>
              </div>
            </button>

            {/* 7. Quản Lý Bình Luận */}
            <button
              type="button"
              onClick={() => handleSelectTab('comments')}
              className={`w-full p-3 rounded-xl font-semibold flex items-center justify-between transition-all cursor-pointer text-left group ${
                activeTab === 'comments'
                  ? 'bg-pink-50 text-pink-700 ring-1 ring-pink-200 shadow-xs dark:bg-pink-950/60 dark:text-pink-300 dark:ring-pink-800'
                  : 'text-slate-600 dark:text-slate-300 hover:text-pink-600 hover:bg-pink-50/40 dark:hover:bg-yellow-400 dark:hover:text-slate-900'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <MessageSquare className={`w-4 h-4 shrink-0 ${activeTab === 'comments' ? 'text-pink-600 dark:text-pink-400' : 'text-slate-400 dark:text-slate-400 group-hover:dark:text-slate-900'}`} />
                <div className="min-w-0">
                  <div className={`text-xs font-bold truncate ${activeTab === 'comments' ? 'text-pink-700 dark:text-pink-300' : 'text-slate-800 dark:text-slate-200 group-hover:dark:text-slate-900'}`}>7. Quản Lý Bình Luận</div>
                  <div className="text-[10px] text-slate-400 dark:text-slate-400 group-hover:dark:text-slate-900 font-normal truncate">100% Bình luận thật &amp; gỡ vi phạm</div>
                </div>
              </div>
              {(adminComments?.length || 0) > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 text-[10px] font-bold shrink-0">
                  {adminComments?.length || 0}
                </span>
              )}
            </button>

            {/* 8. Kiến Trúc Vercel & Cấu Hình Nhuận Bút */}
            <button
              type="button"
              onClick={() => handleSelectTab('tools')}
              className={`w-full p-3 rounded-xl font-semibold flex items-center justify-between transition-all cursor-pointer text-left group ${
                activeTab === 'tools'
                  ? 'bg-pink-50 text-pink-700 ring-1 ring-pink-200 shadow-xs dark:bg-pink-950/60 dark:text-pink-300 dark:ring-pink-800'
                  : 'text-slate-600 dark:text-slate-300 hover:text-pink-600 hover:bg-pink-50/40 dark:hover:bg-yellow-400 dark:hover:text-slate-900'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <FileCode2 className={`w-4 h-4 shrink-0 ${activeTab === 'tools' ? 'text-pink-600 dark:text-pink-400' : 'text-slate-400 dark:text-slate-400 group-hover:dark:text-slate-900'}`} />
                <div className="min-w-0">
                  <div className={`text-xs font-bold truncate ${activeTab === 'tools' ? 'text-pink-700 dark:text-pink-300' : 'text-slate-800 dark:text-slate-200 group-hover:dark:text-slate-900'}`}>8. Cấu Hình &amp; Kiến Trúc</div>
                  <div className="text-[10px] text-slate-400 dark:text-slate-400 group-hover:dark:text-slate-900 font-normal truncate">% Nhuận bút &amp; DRM</div>
                </div>
              </div>
            </button>

            {/* 9. Quản Lý Người Dùng & Khóa Tài Khoản */}
            <button
              type="button"
              onClick={() => handleSelectTab('users')}
              className={`w-full p-3 rounded-xl font-semibold flex items-center justify-between transition-all cursor-pointer text-left group ${
                activeTab === 'users'
                  ? 'bg-pink-50 text-pink-700 ring-1 ring-pink-200 shadow-xs dark:bg-pink-950/60 dark:text-pink-300 dark:ring-pink-800'
                  : 'text-slate-600 dark:text-slate-300 hover:text-pink-600 hover:bg-pink-50/40 dark:hover:bg-yellow-400 dark:hover:text-slate-900'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Users className={`w-4 h-4 shrink-0 ${activeTab === 'users' ? 'text-pink-600 dark:text-pink-400' : 'text-slate-400 dark:text-slate-400 group-hover:dark:text-slate-900'}`} />
                <div className="min-w-0">
                  <div className={`text-xs font-bold truncate ${activeTab === 'users' ? 'text-pink-700 dark:text-pink-300' : 'text-slate-800 dark:text-slate-200 group-hover:dark:text-slate-900'}`}>9. Quản Lý Người Dùng</div>
                  <div className="text-[10px] text-slate-400 dark:text-slate-400 group-hover:dark:text-slate-900 font-normal truncate">Khóa vi phạm &amp; phân quyền</div>
                </div>
              </div>
              {(usersList || []).some((u) => u.isBanned) && (
                <span className="px-2 py-0.5 rounded-full bg-rose-100 dark:bg-rose-950/80 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 text-[10px] font-bold shrink-0">
                  {(usersList || []).filter((u) => u.isBanned)?.length || 0} bị khóa
                </span>
              )}
            </button>

            {/* 10. Giám Sát Tin Nhắn Tàng Hình (Stealth Mode) */}
            <button
              type="button"
              onClick={() => {
                if (onOpenAdminMessages) {
                  onOpenAdminMessages();
                  setIsMobileMenuOpen(false);
                }
              }}
              className="w-full p-3 rounded-xl font-semibold flex items-center justify-between transition-all cursor-pointer text-left group bg-gradient-to-r from-pink-500/10 to-rose-500/10 text-rose-700 dark:text-rose-300 border border-rose-300/60 dark:border-rose-900/40 hover:bg-rose-500/20"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Eye className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400 animate-pulse" />
                <div className="min-w-0">
                  <div className="text-xs font-bold truncate flex items-center gap-1.5">
                    <span>10. Giám Sát Tin Nhắn</span>
                    <span className="text-[9px] px-1.5 py-0.2 rounded-full bg-rose-600 text-white font-black">
                      Tàng hình
                    </span>
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 font-normal truncate">
                    Stealth Admin Monitoring
                  </div>
                </div>
              </div>
            </button>

            {/* 11. Live Chat Hỗ Trợ Độc Giả (Realtime Firestore) */}
            <button
              type="button"
              onClick={() => handleSelectTab('support_chat')}
              className={`w-full p-3 rounded-xl font-semibold flex items-center justify-between transition-all cursor-pointer text-left group ${
                activeTab === 'support_chat'
                  ? 'bg-pink-50 text-pink-700 ring-1 ring-pink-200 shadow-xs dark:bg-pink-950/60 dark:text-pink-300 dark:ring-pink-800'
                  : 'text-slate-600 dark:text-slate-300 hover:text-pink-600 hover:bg-pink-50/40 dark:hover:bg-yellow-400 dark:hover:text-slate-900'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <MessageSquare className={`w-4 h-4 shrink-0 ${activeTab === 'support_chat' ? 'text-pink-600 dark:text-pink-400' : 'text-slate-400 dark:text-slate-400 group-hover:dark:text-slate-900'}`} />
                <div className="min-w-0">
                  <div className={`text-xs font-bold truncate ${activeTab === 'support_chat' ? 'text-pink-700 dark:text-pink-300' : 'text-slate-800 dark:text-slate-200 group-hover:dark:text-slate-900'}`}>11. Live Chat Hỗ Trợ</div>
                  <div className="text-[10px] text-slate-400 dark:text-slate-400 group-hover:dark:text-slate-900 font-normal truncate">support_chats Realtime</div>
                </div>
              </div>
              {pendingChatsCount > 0 ? (
                <span
                  className="min-w-[20px] h-5 px-1.5 rounded-full bg-rose-600 text-white text-[10px] font-black flex items-center justify-center shrink-0 tabular-nums shadow-xs"
                  title={`${pendingChatsCount} hội thoại chưa đọc`}
                >
                  {pendingChatsCount > 99 ? '99+' : pendingChatsCount}
                </span>
              ) : (
                <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" title="Trực tuyến" />
              )}
            </button>

            {/* 12. Thông Báo Toàn Trang (Global Banner) */}
            <button
              type="button"
              onClick={() => handleSelectTab('global_banner')}
              className={`w-full p-3 rounded-xl font-semibold flex items-center justify-between transition-all cursor-pointer text-left group ${
                activeTab === 'global_banner'
                  ? 'bg-yellow-50 text-[#78350f] ring-1 ring-amber-300 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-[#78350f] hover:bg-yellow-50/70'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Megaphone className={`w-4 h-4 shrink-0 ${activeTab === 'global_banner' ? 'text-[#78350f]' : 'text-slate-400 group-hover:text-[#78350f]'}`} />
                <div className="min-w-0">
                  <div className={`text-xs font-bold truncate ${activeTab === 'global_banner' ? 'text-[#78350f]' : 'text-slate-800 dark:text-slate-200'}`}>
                    12. Thông Báo Toàn Trang
                  </div>
                  <div className="text-[10px] text-slate-400 font-normal truncate">
                    Banner vàng trên Trang Chủ
                  </div>
                </div>
              </div>
              <span
                className={`px-2 py-0.5 rounded-full text-[9px] font-black shrink-0 ${
                  bannerIsActive
                    ? 'bg-yellow-200 !text-[#78350f] border border-amber-400'
                    : 'bg-slate-100 text-slate-500 border border-slate-200'
                }`}
              >
                {bannerIsActive ? 'BẬT' : 'TẮT'}
              </span>
            </button>

          </div>
        </aside>

        {/* CỘT BÊN PHẢI: Toàn bộ thông báo và nội dung chi tiết tương ứng từng mục - Cuộn độc lập & chừa pt-16 tránh Header cố định */}
        <main className="flex-1 min-w-0 h-full bg-slate-50 pt-16 overflow-y-auto overflow-x-hidden text-slate-800">
          {/* Thanh chuyển Tab nhanh dạng trượt ngang trên Mobile (< md) giúp bấm 1 chạm không bị chật */}
          <div className="md:hidden bg-white border-b border-pink-100 px-3 py-2 flex items-center gap-1.5 overflow-x-auto">
            {(
              [
                { id: 'requests' as const, label: 'Nạp Xu', badge: pendingTopUpCount },
                { id: 'submissions' as const, label: 'Duyệt Truyện', badge: pendingSubmissionsBadgeCount },
                { id: 'payouts' as const, label: 'Rút Lương', badge: pendingWithdrawalCount },
                { id: 'support_chat' as const, label: 'Live Chat', badge: pendingChatsCount },
                { id: 'reports' as const, label: 'Báo Cáo', badge: pendingReportsCount },
                { id: 'novels' as const, label: 'Kho Truyện', badge: 0 },
              ]
            ).map((item) => {
              const isAct = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectTab(item.id)}
                  className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 flex items-center gap-1.5 border transition cursor-pointer ${
                    isAct
                      ? 'bg-pink-600 text-white border-pink-600 shadow-xs'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-pink-50'
                  }`}
                >
                  <span>{item.label}</span>
                  {item.badge > 0 && (
                    <span
                      className={`min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-black flex items-center justify-center leading-none tabular-nums ${
                        isAct ? 'bg-white text-pink-700' : 'bg-rose-600 text-white'
                      }`}
                    >
                      {item.badge > 99 ? '99+' : item.badge}
                    </span>
                  )}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setIsMobileMenuOpen(true)}
              className="min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 bg-pink-50 text-pink-700 border border-pink-200 cursor-pointer"
            >
              12 mục ▾
            </button>
          </div>

          <div className="p-3 sm:p-6 lg:p-8 pb-36 space-y-5 max-w-full overflow-x-hidden">
          
          {/* Thanh công cụ bảo trì & dọn dữ liệu rác Firestore (tối đa 50 doc/bảng mỗi lần) */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-2xl bg-white border border-pink-100 shadow-xs">
            <div className="text-[11px] text-slate-600 flex items-center gap-2 min-w-0">
              <Sparkles className="w-3.5 h-3.5 text-pink-600 shrink-0" />
              <span className="truncate">
                Tự động dọn đơn từ chối (&gt;1 ngày), Live Chat (&gt;7 ngày) &amp; Thông báo (&gt;30 ngày) mỗi 24 giờ
              </span>
            </div>
            <button
              type="button"
              disabled={isRunningCleanup}
              onClick={handleManualCleanupClick}
              className="min-h-[36px] px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition disabled:opacity-55 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
              title="Chạy dọn ngay tối đa 50 đơn từ chối >1 ngày, 50 phiên chat >7 ngày và 50 thông báo >30 ngày"
            >
              {isRunningCleanup ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  <span>Đang dọn dữ liệu...</span>
                </>
              ) : (
                <>
                  <Trash2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Dọn đơn từ chối (&gt;1 ngày), Chat (&gt;7 ngày) &amp; TB (&gt;30 ngày)</span>
                </>
              )}
            </button>
          </div>

          {cleanupNotice && (
            <div
              role="status"
              className={`px-4 py-3 rounded-2xl flex items-center justify-between gap-3 text-xs font-semibold border shadow-xs animate-in fade-in duration-200 ${
                cleanupNotice.type === 'success'
                  ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                  : 'bg-amber-100 text-amber-950 border-amber-300'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                {cleanupNotice.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-amber-800 shrink-0" />
                )}
                <span className="leading-snug">{cleanupNotice.text}</span>
              </div>
              <button
                type="button"
                onClick={() => setCleanupNotice(null)}
                aria-label="Đóng thông báo dọn dữ liệu"
                className="p-1 rounded-lg hover:bg-black/10 transition cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          
          {/* Thông báo tương ứng mục đang chọn (Nếu có việc cần xử lý) */}
          {activeTab === 'requests' && pendingTopUpCount > 0 && (
            <div className="p-4 rounded-2xl bg-pink-50 border border-pink-200 text-pink-900 text-xs flex items-center justify-between shadow-xs">
              <div className="flex items-center gap-2.5">
                <span className="w-2.5 h-2.5 rounded-full bg-pink-500 animate-ping" />
                <span>
                  <strong className="text-pink-800">Thông báo mục nạp xu:</strong> Có <strong className="text-pink-800">{pendingTopUpCount}</strong> lệnh nạp tiền đang chờ xác nhận chuyển khoản ngân hàng.
                </span>
              </div>
            </div>
          )}

          {activeTab === 'submissions' && (pendingSubmissions?.length || 0) > 0 && (
            <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center justify-between shadow-xs">
              <div className="flex items-center gap-2.5">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-500 animate-ping" />
                <span>
                  <strong className="text-amber-800">Thông báo kiểm duyệt:</strong> Có <strong className="text-amber-800">{pendingSubmissions?.length || 0}</strong> tác phẩm và đơn đăng ký tác giả đang chờ thẩm định.
                </span>
              </div>
            </div>
          )}

          {activeTab === 'payouts' && pendingWithdrawalCount > 0 && (
            <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs flex items-center justify-between shadow-xs">
              <div className="flex items-center gap-2.5">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-ping" />
                <span>
                  <strong className="text-emerald-800">Thông báo trả lương:</strong> Có <strong className="text-emerald-800">{pendingWithdrawalCount}</strong> lệnh rút nhuận bút của tác giả đang chờ giải ngân.
                </span>
              </div>
            </div>
          )}

          {activeTab === 'reports' && pendingReportsCount > 0 && (
            <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-900 text-xs flex items-center justify-between shadow-xs">
              <div className="flex items-center gap-2.5">
                <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-ping" />
                <span>
                  <strong className="text-rose-800">Thông báo báo cáo vi phạm:</strong> Có <strong className="text-rose-800">{pendingReportsCount}</strong> báo cáo vi phạm cần Ban Quản Trị xác minh.
                </span>
              </div>
            </div>
          )}
          
          {/* =========================================================================
              TAB 1: DUYỆT NẠP XU / DÒ BILL (THEO THÁNG, NGÀY, GMAIL)
             ========================================================================= */}
          {activeTab === 'requests' && (
            <div className="space-y-4 overflow-x-hidden">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
                <div className="p-3 sm:p-4 rounded-2xl bg-white border border-pink-200 shadow-xs min-w-0">
                  <div className="text-slate-500 text-[11px] sm:text-xs font-semibold truncate">
                    Doanh Thu Tháng {selectedTopUpMonthLabel}
                  </div>
                  <div className="text-sm sm:text-xl font-black text-pink-600 mt-1 tabular-nums break-words">
                    {isLoadingMonthlyStats
                      ? '...'
                      : monthlyStatsError
                        ? '—'
                        : `${monthlyStats.totalVnd.toLocaleString('vi-VN')} VNĐ`}
                  </div>
                  {monthlyStatsError ? (
                    <div className="mt-1.5 rounded-lg bg-amber-50 border border-amber-300 px-2 py-1 text-[10px] sm:text-[11px] font-semibold text-amber-900 leading-snug break-words">
                      <span>{monthlyStatsError.message}</span>
                      {monthlyStatsError.indexUrl && (
                        <>
                          {' '}
                          <a
                            href={monthlyStatsError.indexUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="underline font-bold text-amber-950 hover:text-pink-700"
                          >
                            Tạo Index
                          </a>
                        </>
                      )}
                    </div>
                  ) : (
                    <div className="text-[11px] font-semibold text-slate-500 mt-0.5 tabular-nums truncate">
                      {isLoadingMonthlyStats
                        ? 'Đang tổng hợp...'
                        : `${monthlyStats.totalXu.toLocaleString('vi-VN')} Xu (${monthlyStats.approvedCount.toLocaleString('vi-VN')} đơn)`}
                    </div>
                  )}
                </div>

                <div className="p-3 sm:p-4 rounded-2xl bg-white border border-slate-200 shadow-xs min-w-0">
                  <div className="text-slate-500 text-[11px] sm:text-xs font-semibold truncate">
                    Doanh Thu Hôm Nay
                  </div>
                  <div className="text-sm sm:text-xl font-black text-emerald-600 mt-1 tabular-nums break-words">
                    {todayRevenueVnd.toLocaleString('vi-VN')} VNĐ
                  </div>
                  <div className="text-[11px] font-semibold text-slate-500 mt-0.5 tabular-nums truncate">
                    {todayXuApproved.toLocaleString('vi-VN')} Xu
                  </div>
                </div>

                <div className="p-3 sm:p-4 rounded-2xl bg-white border border-slate-200 shadow-xs min-w-0">
                  <div className="text-slate-500 text-[11px] sm:text-xs font-semibold truncate">
                    Tổng Tích Lũy
                  </div>
                  <div className="text-sm sm:text-xl font-black text-indigo-600 mt-1 tabular-nums break-words">
                    {isLoadingFinanceStats && !financeStats
                      ? '...'
                      : `${allTimeRevenueVnd.toLocaleString('vi-VN')} VNĐ`}
                  </div>
                  <div className="text-[11px] font-semibold text-slate-500 mt-0.5 tabular-nums truncate">
                    {allTimeApprovedXu.toLocaleString('vi-VN')} Xu
                  </div>
                </div>

                <div className="p-3 sm:p-4 rounded-2xl bg-white border border-slate-200 shadow-xs min-w-0">
                  <div className="text-slate-500 text-[11px] sm:text-xs font-semibold truncate">
                    Chờ Duyệt Hiện Tại
                  </div>
                  <div className="text-sm sm:text-xl font-black text-rose-600 mt-1 tabular-nums">
                    {topUpTabCounts.pending} lệnh
                  </div>
                  <div className="text-[11px] font-semibold text-slate-500 mt-0.5 tabular-nums truncate">
                    Toàn hệ thống: {pendingTopUpCount}
                  </div>
                </div>
              </div>

              {/* Thanh công cụ lọc gọn gàng Mobile-First: Tháng, Ngày cụ thể, Gmail & 4 Tab trạng thái */}
              <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3 overflow-x-hidden">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5">
                  {/* Bộ chọn Tháng/Năm */}
                  <div className="lg:col-span-3 space-y-1 min-w-0">
                    <label className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600">
                      <Calendar className="w-3.5 h-3.5 text-pink-600 shrink-0" />
                      <span>Tháng / Năm</span>
                    </label>
                    <input
                      type="month"
                      value={selectedTopUpMonth}
                      onChange={(e) => handleSelectTopUpMonth(e.target.value)}
                      className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-slate-50 border border-slate-300 text-xs font-semibold text-slate-900 focus:outline-none focus:border-pink-500 focus:bg-white"
                    />
                  </div>

                  {/* Bộ chọn Ngày cụ thể + Xóa lọc ngày */}
                  <div className="lg:col-span-4 space-y-1 min-w-0">
                    <label className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600">
                      <Clock className="w-3.5 h-3.5 text-pink-600 shrink-0" />
                      <span>Ngày cụ thể (tùy chọn)</span>
                    </label>
                    <div className="flex items-center gap-2 min-w-0">
                      <input
                        type="date"
                        value={selectedTopUpDate}
                        onChange={(e) => handleSelectTopUpDate(e.target.value)}
                        className="flex-1 min-w-0 min-h-[44px] px-3 py-2 rounded-xl bg-slate-50 border border-slate-300 text-xs font-semibold text-slate-900 focus:outline-none focus:border-pink-500 focus:bg-white"
                      />
                      {selectedTopUpDate && (
                        <button
                          type="button"
                          onClick={() => setSelectedTopUpDate('')}
                          className="min-h-[44px] px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition"
                        >
                          Xóa lọc ngày
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Ô tìm kiếm theo Gmail */}
                  <form onSubmit={handleSubmitLocalGmailSearch} className="sm:col-span-2 lg:col-span-5 space-y-1 min-w-0">
                    <label className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600">
                      <Mail className="w-3.5 h-3.5 text-pink-600 shrink-0" />
                      <span>Tìm kiếm theo Gmail người nạp</span>
                    </label>
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="relative flex-1 min-w-0">
                        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={gmailSearchInput}
                          onChange={(e) => {
                            const val = e.target.value;
                            setGmailSearchInput(val);
                            setAppliedGmailFilter(val.trim());
                          }}
                          placeholder="vd: docgia@gmail.com..."
                          className="w-full min-h-[44px] pl-9 pr-8 py-2 rounded-xl bg-slate-50 border border-slate-300 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-pink-500 focus:bg-white"
                        />
                        {gmailSearchInput && (
                          <button
                            type="button"
                            onClick={() => {
                              setGmailSearchInput('');
                              setAppliedGmailFilter('');
                              if (globalGmailSearchEmail) handleExitGlobalGmailSearch();
                            }}
                            aria-label="Xóa tìm Gmail"
                            className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      <button
                        type="submit"
                        className="min-h-[44px] px-4 py-2 rounded-xl bg-pink-600 hover:bg-pink-700 text-white text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition"
                      >
                        Tìm
                      </button>
                    </div>
                  </form>
                </div>

                {/* Thanh hành động phụ: Tìm toàn bộ lịch sử Gmail trên Firebase & Làm mới */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-slate-100">
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      disabled={!gmailSearchInput.trim() || isSearchingGlobalGmail}
                      onClick={handleSearchAllHistoryByGmail}
                      className="w-full sm:w-auto min-h-[44px] px-3.5 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      {isSearchingGlobalGmail ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Đang tìm trên Firebase...</span>
                        </>
                      ) : (
                        <>
                          <Search className="w-3.5 h-3.5" />
                          <span>Tìm toàn bộ lịch sử Gmail này</span>
                        </>
                      )}
                    </button>

                    {globalGmailSearchEmail && (
                      <button
                        type="button"
                        onClick={handleExitGlobalGmailSearch}
                        className="w-full sm:w-auto min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        <span>Quay lại xem tháng {selectedTopUpMonth}</span>
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={loadingTopUpMonth === selectedTopUpMonth || isSearchingGlobalGmail}
                    onClick={() => {
                      if (globalGmailSearchEmail) {
                        handleSearchAllHistoryByGmail();
                      } else {
                        loadMonthTopUps(selectedTopUpMonth, true);
                        void refreshMonthlyStatsOnce(selectedTopUpMonth);
                      }
                    }}
                    className="w-full sm:w-auto min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition disabled:opacity-50 shrink-0"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingTopUpMonth === selectedTopUpMonth ? 'animate-spin' : ''}`} />
                    <span>{globalGmailSearchEmail ? 'Tải lại lịch sử Gmail' : `Làm mới tháng ${selectedTopUpMonth}`}</span>
                  </button>
                </div>

                {globalGmailSearchEmail && (
                  <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-950 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <span>
                      Đang hiển thị toàn bộ lịch sử nạp trên Firebase cho Gmail:{' '}
                      <strong className="font-bold break-all">{globalGmailSearchEmail}</strong> ({globalGmailResults.length} giao dịch)
                    </span>
                  </div>
                )}

                {/* 4 Tab trạng thái kèm số lượng (Lưới 2 cột trên điện thoại, 1 hàng trên desktop) */}
                <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2 pt-1">
                  {(
                    [
                      { key: 'pending', label: 'Chờ duyệt', count: topUpTabCounts.pending, activeClass: 'bg-amber-500 text-slate-950 dark:!text-slate-950 border-amber-600' },
                      { key: 'approved', label: 'Đã duyệt', count: topUpTabCounts.approved, activeClass: 'bg-emerald-600 text-white border-emerald-700' },
                      { key: 'rejected', label: 'Đã từ chối', count: topUpTabCounts.rejected, activeClass: 'bg-rose-600 text-white border-rose-700' },
                      { key: 'all', label: 'Tất cả', count: topUpTabCounts.all, activeClass: 'bg-pink-600 text-white border-pink-700' },
                    ] as const
                  ).map((tab) => {
                    const isActive = filterStatus === tab.key;
                    return (
                      <button
                        key={tab.key}
                        type="button"
                        onClick={() => setFilterStatus(tab.key)}
                        className={`min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-bold border transition cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap ${
                          isActive
                            ? `${tab.activeClass} shadow-xs`
                            : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                        }`}
                      >
                        <span>{tab.label}</span>
                        <span
                          className={`px-1.5 py-0.5 rounded-md text-[11px] font-black tabular-nums ${
                            isActive ? 'bg-white/25 text-white' : 'bg-white text-slate-600 border border-slate-200'
                          }`}
                        >
                          {tab.count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Banner Thông báo kết quả thao tác Nạp Xu */}
              {topUpFeedback && (
                <div
                  className={`p-4 rounded-2xl flex items-start sm:items-center justify-between gap-3 shadow-md animate-in fade-in slide-in-from-top-2 duration-200 ${
                    topUpFeedback.type === 'success'
                      ? 'bg-gradient-to-r from-pink-600 via-rose-500 to-pink-500 text-white border border-pink-300 shadow-pink-500/20'
                      : 'bg-yellow-400 text-yellow-950 border-2 border-yellow-500 shadow-yellow-500/20 font-semibold'
                  }`}
                  role="alert"
                >
                  <div className="flex items-center gap-2.5 text-xs sm:text-sm">
                    {topUpFeedback.type === 'success' ? (
                      <CheckCircle2 className="w-5 h-5 flex-shrink-0 text-white" />
                    ) : (
                      <AlertTriangle className="w-5 h-5 flex-shrink-0 text-yellow-950" />
                    )}
                    <span className="leading-relaxed font-medium">{topUpFeedback.text}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTopUpFeedback(null)}
                    className={`p-1.5 rounded-xl transition cursor-pointer flex-shrink-0 ${
                      topUpFeedback.type === 'success'
                        ? 'text-white/80 hover:text-white hover:bg-white/20'
                        : 'text-yellow-900 hover:text-black hover:bg-yellow-500/30'
                    }`}
                    title="Đóng thông báo"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {loadingTopUpMonth === selectedTopUpMonth && !globalGmailSearchEmail && monthlyTopUpCache[selectedTopUpMonth] === undefined ? (
                <div className="py-12 text-center bg-white rounded-2xl border border-slate-200 shadow-xs flex flex-col items-center justify-center gap-2 text-xs text-pink-600">
                  <Loader2 className="w-6 h-6 animate-spin" />
                  <span className="font-semibold">Đang tải danh sách bill tháng {selectedTopUpMonth}...</span>
                </div>
              ) : (filteredRequests?.length || 0) === 0 ? (
                <div className="text-center py-12 px-4 text-slate-500 text-xs bg-white rounded-2xl border border-slate-200 shadow-xs space-y-1.5">
                  <p className="font-bold text-slate-700 text-sm">Không có yêu cầu nạp tiền nào khớp bộ lọc</p>
                  <p>
                    {globalGmailSearchEmail
                      ? `Không tìm thấy giao dịch nào của Gmail "${globalGmailSearchEmail}" ở trạng thái này.`
                      : `Tháng ${selectedTopUpMonth}${selectedTopUpDate ? ` (ngày ${selectedTopUpDate})` : ''} chưa có đơn nào ở mục này.`}
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {(filteredRequests || []).map((req) => {
                    const isAnyProcessing = !!processingRequestId;
                    const isThisProcessing = processingRequestId === req.id;
                    const isDuplicate = duplicateRequestIds.has(req.id);
                    const createdFormatted = formatDateTimeDdMmYyyyHhMm(req.createdAt);
                    const processedTimestamp = req.processedAt || req.approvedAt || req.rejectedAt;
                    const processedFormatted = processedTimestamp
                      ? formatDateTimeDdMmYyyyHhMm(processedTimestamp)
                      : null;
                    const resolvedRejectReason = req.rejectReason || req.rejectionReason;

                    return (
                      <div
                        key={req.id}
                        className={`p-4 sm:p-5 rounded-2xl bg-white border shadow-xs transition-all flex flex-col gap-3.5 overflow-hidden ${
                          isDuplicate
                            ? 'border-amber-400 hover:border-amber-500'
                            : 'border-slate-200 hover:border-pink-300'
                        }`}
                      >
                        {/* 1. Đầu thẻ: GMAIL NGƯỜI NẠP NỔI BẬT NHẤT + NÚT COPY + TRẠNG THÁI + CẢNH BÁO TRÙNG */}
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
                          <div className="flex items-center gap-2 min-w-0 flex-wrap">
                            <div className="flex items-center gap-2 min-w-0 max-w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5">
                              <Mail className="w-4 h-4 text-pink-600 shrink-0" />
                              <span className="font-bold text-slate-900 text-sm sm:text-base break-all select-all">
                                {req.userEmail || 'Chưa có Gmail'}
                              </span>
                            </div>

                            {req.userEmail && (
                              <button
                                type="button"
                                onClick={() => handleCopyEmail(req.id, req.userEmail)}
                                className="min-h-[38px] px-2.5 py-1.5 rounded-xl bg-pink-50 hover:bg-pink-100 text-pink-700 border border-pink-200 text-xs font-bold flex items-center gap-1 cursor-pointer transition shrink-0"
                                title="Sao chép Gmail người nạp"
                              >
                                {copiedEmailId === req.id ? (
                                  <>
                                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                                    <span className="text-emerald-700">Đã copy</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3.5 h-3.5" />
                                    <span>Copy</span>
                                  </>
                                )}
                              </button>
                            )}
                          </div>

                          <div className="flex items-center gap-2 flex-wrap shrink-0">
                            {isDuplicate && (
                              <span
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-100 text-amber-950 border border-amber-400 text-xs font-extrabold"
                                title="Cùng 1 Gmail gửi từ 2 yêu cầu nạp giống nhau về số tiền trong vòng 24 giờ"
                              >
                                <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                                <span>Gửi trùng</span>
                              </span>
                            )}

                            <span
                              className={`inline-flex items-center gap-1 px-3 py-1 rounded-lg text-xs font-bold border ${
                                req.status === 'approved'
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : req.status === 'rejected'
                                  ? 'bg-rose-50 text-rose-700 border-rose-200'
                                  : req.status === 'cancelled'
                                  ? 'bg-slate-100 text-slate-600 border-slate-200'
                                  : 'bg-amber-50 text-amber-800 border-amber-300'
                              }`}
                            >
                              {req.status === 'approved'
                                ? 'Đã duyệt'
                                : req.status === 'rejected'
                                ? 'Đã từ chối'
                                : req.status === 'cancelled'
                                ? 'Đã hủy'
                                : 'Chờ duyệt'}
                            </span>
                          </div>
                        </div>

                        {/* 2. Thông tin đối chiếu chi tiết */}
                        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-start">
                          <div className="lg:col-span-8 space-y-2 text-xs text-slate-600 min-w-0">
                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                              <span>
                                Tài khoản: <strong className="text-slate-900">{req.userName || 'Độc giả'}</strong>
                              </span>
                              <span className="tabular-nums">
                                Gửi lúc: <strong className="text-slate-800">{createdFormatted}</strong>
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                              <span className="tabular-nums">
                                Số tiền:{' '}
                                <strong className="text-emerald-700 font-extrabold text-sm sm:text-base">
                                  {(req.amountVnd || 0).toLocaleString('vi-VN')} đ
                                </strong>
                              </span>
                              <span className="tabular-nums">
                                Yêu cầu:{' '}
                                <strong className="text-pink-600 font-extrabold text-sm sm:text-base">
                                  +{(req.xuAmount || 0).toLocaleString('vi-VN')} Xu
                                </strong>
                              </span>
                              <div className="flex items-center gap-1.5">
                                <span>Mã GD:</span>
                                <strong className="font-mono text-pink-700 bg-pink-50 border border-pink-200 px-2 py-0.5 rounded text-xs select-all">
                                  {req.transferCode}
                                </strong>
                                <button
                                  type="button"
                                  onClick={() => handleCopyStk(req.id, req.transferCode)}
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-pink-600 hover:bg-pink-50 cursor-pointer transition"
                                  title="Sao chép mã GD"
                                >
                                  {copiedStkId === req.id ? (
                                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              </div>
                            </div>

                            {/* Thông tin lịch sử xử lý (Ngày giờ duyệt/từ chối, Admin xử lý, Lý do từ chối) */}
                            {(req.status === 'approved' || req.status === 'rejected') && (
                              <div
                                className={`p-2.5 rounded-xl border text-xs space-y-1 ${
                                  req.status === 'approved'
                                    ? 'bg-emerald-50/60 border-emerald-200 text-emerald-900'
                                    : 'bg-rose-50/70 border-rose-200 text-rose-900'
                                }`}
                              >
                                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                                  {processedFormatted && (
                                    <span className="tabular-nums">
                                      {req.status === 'approved' ? 'Duyệt lúc:' : 'Từ chối lúc:'}{' '}
                                      <strong>{processedFormatted}</strong>
                                    </span>
                                  )}
                                  {req.processedBy && (
                                    <span className="break-all">
                                      Admin xử lý: <strong>{req.processedBy}</strong>
                                    </span>
                                  )}
                                </div>
                                {req.status === 'rejected' && resolvedRejectReason && (
                                  <div className="break-words">
                                    Lý do từ chối: <strong>{resolvedRejectReason}</strong>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>

                          {/* Ảnh bill thu nhỏ bấm phóng to toàn màn hình */}
                          <div className="lg:col-span-4 min-w-0">
                            {req.billImageUrl ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setIsBillZoomed(false);
                                  setInspectingBillRequest(req);
                                }}
                                className="w-full flex items-center gap-3 p-2 rounded-xl bg-rose-50/70 hover:bg-rose-100/70 border border-pink-200 text-left cursor-pointer transition"
                              >
                                <img
                                  src={req.billImageUrl}
                                  alt={`Bill của ${req.userEmail || req.userName}`}
                                  className="w-14 h-14 object-cover rounded-lg border border-pink-300 shrink-0 bg-white"
                                />
                                <div className="min-w-0 flex-1">
                                  <div className="text-xs font-bold text-pink-800 flex items-center gap-1">
                                    <Camera className="w-3.5 h-3.5 text-pink-600 shrink-0" />
                                    <span className="truncate">Ảnh bill chuyển khoản</span>
                                  </div>
                                  <div className="text-[11px] font-bold text-pink-600 mt-0.5 flex items-center gap-1">
                                    <Eye className="w-3.5 h-3.5 shrink-0" />
                                    <span>Bấm để phóng to xem bill</span>
                                  </div>
                                </div>
                              </button>
                            ) : (
                              <div className="text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-3 py-2.5 rounded-xl flex items-center gap-2">
                                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                                <span>Chưa gửi ảnh bill (đối soát sao kê theo mã {req.transferCode})</span>
                              </div>
                            )}
                          </div>
                        </div>

                        {/* 3. Hàng nút thao tác lớn, tách biệt rõ ràng cho màn hình cảm ứng */}
                        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-end gap-2.5 pt-2 border-t border-slate-100">
                          <button
                            type="button"
                            onClick={() => {
                              setIsBillZoomed(false);
                              setInspectingBillRequest(req);
                            }}
                            className="w-full sm:w-auto min-h-[44px] px-4 py-2.5 rounded-xl bg-pink-50 hover:bg-pink-100 text-pink-700 border border-pink-200 text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition"
                          >
                            <Eye className="w-4 h-4 text-pink-600" />
                            <span>{req.billImageUrl ? 'Xem bill' : 'Xem chi tiết'}</span>
                          </button>

                          {req.status === 'pending' && (
                            <>
                              <button
                                type="button"
                                disabled={isAnyProcessing}
                                onClick={() => handleApprove(req.id)}
                                className={`w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-600 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-xs transition ${
                                  isAnyProcessing
                                    ? 'opacity-40 cursor-not-allowed pointer-events-none'
                                    : 'hover:bg-emerald-700 active:scale-[0.98] cursor-pointer'
                                }`}
                              >
                                {isThisProcessing ? (
                                  <>
                                    <Loader2 className="w-4 h-4 animate-spin" />
                                    <span>Đang duyệt...</span>
                                  </>
                                ) : (
                                  <>
                                    <CheckCircle2 className="w-4 h-4" />
                                    <span>Duyệt (+{(req.xuAmount || 0).toLocaleString('vi-VN')} Xu)</span>
                                  </>
                                )}
                              </button>

                              <button
                                type="button"
                                disabled={isAnyProcessing}
                                onClick={() => openRejectModal(req)}
                                className={`w-full sm:w-auto min-h-[44px] px-4 py-2.5 rounded-xl font-bold text-xs border flex items-center justify-center gap-2 transition ${
                                  isAnyProcessing
                                    ? 'opacity-40 cursor-not-allowed pointer-events-none bg-slate-100 text-slate-400 border-slate-200'
                                    : 'bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-200 cursor-pointer active:scale-[0.98]'
                                }`}
                              >
                                <XCircle className="w-4 h-4" />
                                <span>Từ chối</span>
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}

                  {!globalGmailSearchEmail &&
                    filterStatus !== 'pending' &&
                    Boolean(monthlyTopUpHasMore[selectedTopUpMonth]) && (
                      <div className="pt-2 flex justify-center">
                        <button
                          type="button"
                          disabled={isLoadingMoreTopUpMonth}
                          onClick={handleLoadMoreTopUpMonth}
                          className="light-pink-pill min-h-[44px] px-5 py-2.5 rounded-xl bg-pink-50 dark:bg-pink-100 hover:bg-pink-100 !text-[#9D174D] border border-pink-200 text-xs font-bold flex items-center gap-2 cursor-pointer transition disabled:opacity-50"
                        >
                          {isLoadingMoreTopUpMonth && (
                            <Loader2 className="w-4 h-4 animate-spin !text-[#9D174D]" />
                          )}
                          <span className="!text-[#9D174D]">
                            {isLoadingMoreTopUpMonth
                              ? 'Đang tải thêm...'
                              : 'Xem thêm (20 đơn cũ hơn)'}
                          </span>
                        </button>
                      </div>
                    )}
                </div>
              )}
            </div>
          )}

          {/* =========================================================================
              TAB 2: KIỂM DUYỆT NỘI DUNG & ĐƠN ĐĂNG KÝ TÁC GIẢ (KÈM 5 CHƯƠNG MẪU & STK)
             ========================================================================= */}
          {activeTab === 'submissions' && (
            <div className="space-y-4">
              <div className="light-notice-box p-4 rounded-2xl bg-pink-50 dark:bg-pink-100 border border-pink-200 dark:border-pink-300 text-xs sm:text-[13px] !text-[#111827] shadow-xs leading-relaxed">
                <strong className="!text-[#9D174D] font-extrabold">Quy chuẩn kiểm duyệt Tác Giả &amp; Editor:</strong>{' '}
                <span className="!text-[#111827]">
                  Bất kỳ độc giả nào nộp bản thảo khi được Admin phê duyệt sẽ tự động được nâng cấp lên quyền Tác Giả / Editor. Người đó sẽ có toàn quyền đăng truyện mới xuất bản trực tiếp không cần qua kiểm duyệt, tất cả truyện người đó đăng đều hiển thị đầy đủ tại mục "Truyện của bạn", và có đầy đủ quyền tác giả (thêm chương, đăng nhiều chương, chỉnh sửa truyện, nhận 95% - 98% nhuận bút Xu). Truyện đã duyệt sẽ xuất hiện ngay trên trang chủ và rời khỏi danh sách chờ để bảng luôn gọn gàng.
                </span>
              </div>

              {/* Bộ lọc: Chờ duyệt (Mặc định) vs Đã xử lý xong */}
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSubmissionFilterStatus('pending')}
                    className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                      submissionFilterStatus === 'pending'
                        ? 'bg-pink-600 text-white shadow-sm shadow-pink-600/30'
                        : 'bg-white border border-slate-200 text-slate-700 hover:bg-pink-50'
                    }`}
                  >
                    <span>Chờ thẩm định</span>
                    <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold ${
                      submissionFilterStatus === 'pending' ? 'bg-white/20 text-white' : 'bg-pink-100 text-pink-700'
                    }`}>
                      {pendingSubmissions?.length || 0}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSubmissionFilterStatus('processed')}
                    className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                      submissionFilterStatus === 'processed'
                        ? 'bg-pink-600 text-white shadow-sm shadow-pink-600/30'
                        : 'bg-white border border-slate-200 text-slate-700 hover:bg-pink-50'
                    }`}
                  >
                    <span>Đã xử lý xong</span>
                    <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold ${
                      submissionFilterStatus === 'processed' ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'
                    }`}>
                      {processedSubmissions?.length || 0}
                    </span>
                  </button>
                </div>

                <span className="text-[11px] text-slate-500 font-medium">
                  {submissionFilterStatus === 'pending'
                    ? 'Chỉ hiển thị các bản thảo mới đang chờ phê duyệt'
                    : 'Lịch sử các bản thảo đã phê duyệt hoặc từ chối'}
                </span>
              </div>

              {submissionFilterStatus === 'pending' ? (
                /* COMPONENT ĐỒNG BỘ REAL-TIME ONSNAPSHOT DANH SÁCH CHỜ DUYỆT */
                <AdminPendingNovelsList
                  currentUser={user}
                  onApproveSubmission={onApproveNovelSubmission}
                  onRejectSubmission={onRejectNovelSubmission}
                  onHideSubmission={onHideNovelSubmission}
                  onDeleteSubmission={onDeleteNovelSubmission}
                />
              ) : (displayedSubmissions?.length || 0) === 0 ? (
                <div className="text-center py-12 text-slate-400 text-xs bg-white rounded-2xl border border-slate-200 shadow-xs flex flex-col items-center justify-center gap-2">
                  <div className="w-12 h-12 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center">
                    <CheckCircle2 className="w-6 h-6" />
                  </div>
                  <p className="font-bold text-slate-700 text-sm">
                    Chưa có bản thảo nào trong danh sách đã xử lý
                  </p>
                  <p className="text-slate-400 text-xs">
                    Khi bạn duyệt hoặc từ chối đơn, chúng sẽ được lưu trữ lại tại đây.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {(displayedSubmissions || []).map((sub) => (
                    <div
                      key={sub.id}
                      className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200 shadow-xs hover:border-pink-300 transition-all flex flex-col md:flex-row gap-4 items-start"
                    >
                      <img
                        src={sub.coverImage || 'https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?auto=format&fit=crop&w=200&q=80'}
                        alt={sub.title}
                        className="w-20 h-28 object-cover rounded-xl border border-slate-200 flex-shrink-0 shadow-xs"
                      />

                      <div className="flex-1 min-w-0 space-y-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="font-serif text-base sm:text-lg font-bold text-slate-900">
                            {sub.title}
                          </h4>
                          {sub.isCreatorApplication && (
                            <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-pink-50 text-pink-700 border border-pink-200 flex items-center gap-1">
                              <span>✍️</span> Đơn Đăng Ký Tác Giả / Editor Mới
                            </span>
                          )}
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                            {sub.mainCategory}
                          </span>
                          <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${
                            sub.status === 'approved' 
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200' 
                              : sub.status === 'rejected'
                              ? 'bg-rose-50 text-rose-700 border-rose-200'
                              : 'bg-amber-50 text-amber-700 border-amber-200'
                          }`}>
                            {sub.status === 'approved' ? '✓ Đã duyệt' : sub.status === 'rejected' ? '✕ Đã từ chối' : '⏳ Chờ thẩm định'}
                          </span>
                        </div>

                        <div className="text-xs text-slate-600">
                          Bút danh: <strong className="text-pink-600 font-bold">{sub.author}</strong>
                          {sub.editor && <> • Editor: <strong className="text-pink-600 font-bold">{sub.editor}</strong></>}
                          {' '}• Tài khoản nộp: <span className="text-slate-700 font-medium">{sub.submittedBy.userName} ({sub.submittedBy.userEmail})</span>
                        </div>

                        {sub.bankInfo && (
                          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-700 flex items-center gap-3">
                            <Building2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                            <span>STK Nhận Nhuận Bút: <strong className="text-emerald-700 font-mono font-bold">{sub.bankInfo.accountNumber}</strong> ({sub.bankInfo.bankName}) • Chủ thẻ: <strong className="text-slate-900 uppercase font-bold">{sub.bankInfo.accountHolder}</strong></span>
                          </div>
                        )}

                        <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed">
                          {sub.description}
                        </p>

                        <div className="flex items-center gap-2 pt-1 flex-wrap">
                          <span className="text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-0.5 rounded-full flex items-center gap-1">
                            <FileText className="w-3 h-3 text-amber-600" />
                            Bản thảo: {sub.chapters?.length || 5} chương thẩm định
                          </span>

                          <button
                            onClick={() => {
                              setPreviewSubmission(sub);
                              setPreviewChapterIndex(0);
                            }}
                            className="px-3 py-1.5 rounded-xl bg-pink-50 hover:bg-pink-100 text-pink-700 border border-pink-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer transition"
                          >
                            <Eye className="w-3.5 h-3.5 text-pink-600" />
                            Đọc Thẩm Định 5 Chương
                          </button>
                        </div>
                      </div>

                      {sub.status === 'pending' && (
                        <div className="flex flex-col gap-2 w-full md:w-64">
                          <button
                            onClick={() => onApproveNovelSubmission(sub.id)}
                            className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-pink-600 to-rose-600 hover:from-pink-500 hover:to-rose-500 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm cursor-pointer transition-all"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                            Duyệt &amp; Nâng Cấp Tác Giả / Editor
                          </button>

                          {rejectingSubId === sub.id ? (
                            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl space-y-2 animate-in fade-in duration-150">
                              <label className="block text-[11px] font-bold text-rose-800">
                                Nhập lý do từ chối:
                              </label>
                              <textarea
                                value={rejectionReasonText}
                                onChange={(e) => setRejectionReasonText(e.target.value)}
                                placeholder="Ví dụ: Bản thảo chưa đạt chuẩn chính tả / nội dung trùng lặp..."
                                rows={2}
                                className="w-full p-2 text-xs border border-rose-300 rounded-lg bg-white text-slate-800 focus:outline-none focus:ring-1 focus:ring-rose-500"
                              />
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    const reason = rejectionReasonText.trim() || 'Chưa đạt tiêu chuẩn kiểm duyệt nội dung của Đạo Tâm';
                                    onRejectNovelSubmission(sub.id, reason);
                                    setRejectingSubId(null);
                                    setRejectionReasonText('');
                                  }}
                                  className="flex-1 py-1.5 bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold rounded-lg cursor-pointer transition"
                                >
                                  Gửi Từ Chối
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRejectingSubId(null);
                                    setRejectionReasonText('');
                                  }}
                                  className="px-2.5 py-1.5 bg-slate-200 hover:bg-slate-300 text-slate-700 text-[11px] font-semibold rounded-lg cursor-pointer transition"
                                >
                                  Hủy
                                </button>
                              </div>
                            </div>
                          ) : (
                            <button
                              onClick={() => {
                                setRejectingSubId(sub.id);
                                setRejectionReasonText('Bản thảo chưa đạt tiêu chuẩn kiểm duyệt nội dung của Đạo Tâm');
                              }}
                              className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-rose-50 text-slate-600 hover:text-rose-600 border border-slate-200 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition"
                            >
                              <XCircle className="w-4 h-4" />
                              Từ chối đơn
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* =========================================================================
              TAB 3: ĐỐI SOÁT LƯƠNG & DUYỆT RÚT XU NHUẬN BÚT (ĐỒNG BỘ BỘ LỌC & THỐNG KÊ NHƯ TAB 1)
             ========================================================================= */}
          {activeTab === 'payouts' && (
            <div className="space-y-5 overflow-x-hidden">
              {/* Configuration Section: Revenue Sharing Rates */}
              <div className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200 shadow-xs space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-bold text-sm text-slate-900 flex items-center gap-2">
                    <Sliders className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>Cấu Hình Tỷ Lệ Chia Sẻ Doanh Thu Nhuận Bút</span>
                  </h3>
                  {configSaved && (
                    <span className="text-xs text-emerald-700 font-bold flex items-center gap-1 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200">
                      <Check className="w-3.5 h-3.5" /> Đã lưu cấu hình tỷ lệ!
                    </span>
                  )}
                </div>

                <form onSubmit={handleSaveRoyaltyConfig} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Tác Giả Sáng Tác:</label>
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        min="50"
                        max="100"
                        value={authorRate}
                        onChange={(e) => setAuthorRate(Number(e.target.value))}
                        className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-slate-50 border border-slate-300 text-xs font-bold text-slate-900 focus:bg-white focus:border-pink-500 focus:outline-none"
                      />
                      <span className="text-xs font-bold text-slate-500">%</span>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Editor Không Độc Quyền:</label>
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        min="50"
                        max="100"
                        value={editorRate}
                        onChange={(e) => setEditorRate(Number(e.target.value))}
                        className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-slate-50 border border-slate-300 text-xs font-bold text-slate-900 focus:bg-white focus:border-pink-500 focus:outline-none"
                      />
                      <span className="text-xs font-bold text-slate-500">%</span>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Editor Độc Quyền:</label>
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        min="50"
                        max="100"
                        value={exclusiveRate}
                        onChange={(e) => setExclusiveRate(Number(e.target.value))}
                        className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-slate-50 border border-slate-300 text-xs font-bold text-slate-900 focus:bg-white focus:border-pink-500 focus:outline-none"
                      />
                      <span className="text-xs font-bold text-slate-500">%</span>
                    </div>
                  </div>

                  <button
                    type="submit"
                    className="w-full min-h-[44px] py-2 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs cursor-pointer shadow-xs transition"
                  >
                    Cập Nhật Tỷ Lệ
                  </button>
                </form>
              </div>

              {/* 4 Thẻ thống kê chi trả nhuận bút (useMemo, 0 Reads phát sinh) */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
                <div className="p-3 sm:p-4 rounded-2xl bg-white border border-emerald-200 shadow-xs min-w-0">
                  <div className="text-slate-500 text-[11px] sm:text-xs font-semibold truncate">
                    Đã Chi Tháng {selectedPayoutMonthLabel}
                  </div>
                  <div className="text-sm sm:text-xl font-black text-emerald-600 mt-1 tabular-nums break-words">
                    {loadingPayoutMonth === selectedPayoutMonth && monthlyWithdrawalCache[selectedPayoutMonth] === undefined
                      ? '...'
                      : `${selectedMonthPayoutStats.vnd.toLocaleString('vi-VN')} VNĐ`}
                  </div>
                  <div className="text-[11px] font-semibold text-slate-500 mt-0.5 tabular-nums truncate">
                    {selectedMonthPayoutStats.xu.toLocaleString('vi-VN')} Xu
                  </div>
                </div>

                <div className="p-3 sm:p-4 rounded-2xl bg-white border border-slate-200 shadow-xs min-w-0">
                  <div className="text-slate-500 text-[11px] sm:text-xs font-semibold truncate">
                    Đã Chi Hôm Nay
                  </div>
                  <div className="text-sm sm:text-xl font-black text-pink-600 mt-1 tabular-nums break-words">
                    {todayPayoutStats.vnd.toLocaleString('vi-VN')} VNĐ
                  </div>
                  <div className="text-[11px] font-semibold text-slate-500 mt-0.5 tabular-nums truncate">
                    {todayPayoutStats.xu.toLocaleString('vi-VN')} Xu
                  </div>
                </div>

                <div className="p-3 sm:p-4 rounded-2xl bg-white border border-slate-200 shadow-xs min-w-0">
                  <div className="text-slate-500 text-[11px] sm:text-xs font-semibold truncate">
                    Tổng Chi Trả Tích Lũy
                  </div>
                  <div className="text-sm sm:text-xl font-black text-indigo-600 mt-1 tabular-nums break-words">
                    {isLoadingAllTimePayoutStats && !allTimePayoutStats
                      ? '...'
                      : `${allTimePayoutVnd.toLocaleString('vi-VN')} VNĐ`}
                  </div>
                  <div className="text-[11px] font-semibold text-slate-500 mt-0.5 tabular-nums truncate">
                    {allTimePayoutXu.toLocaleString('vi-VN')} Xu
                  </div>
                </div>

                <div className="p-3 sm:p-4 rounded-2xl bg-white border border-slate-200 shadow-xs min-w-0">
                  <div className="text-slate-500 text-[11px] sm:text-xs font-semibold truncate">
                    Chờ Duyệt Hiện Tại
                  </div>
                  <div className="text-sm sm:text-xl font-black text-rose-600 mt-1 tabular-nums">
                    {payoutTabCounts.pending} lệnh
                  </div>
                  <div className="text-[11px] font-semibold text-slate-500 mt-0.5 tabular-nums truncate">
                    Toàn hệ thống: {pendingWithdrawalCount}
                  </div>
                </div>
              </div>

              {/* Thanh công cụ lọc đồng bộ Tab 1: Tháng/Năm, Ngày cụ thể, Gmail tác giả, Tìm toàn bộ lịch sử & 4 Tab trạng thái */}
              <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3 overflow-x-hidden">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-1">
                  <h3 className="font-bold text-sm text-slate-900 flex items-center gap-2">
                    <Building2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>Danh Sách Yêu Cầu Rút Xu Nhuận Bút (&gt;= 1000 Xu)</span>
                  </h3>
                  <span className="light-pink-pill self-start sm:self-auto text-xs !text-[#9D174D] font-bold bg-pink-50 dark:bg-pink-100 px-3 py-1 rounded-full border border-pink-200 whitespace-nowrap">
                    Quy chuẩn: 1 Xu = 1 VNĐ
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5">
                  {/* Bộ chọn Tháng/Năm */}
                  <div className="lg:col-span-3 space-y-1 min-w-0">
                    <label className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600">
                      <Calendar className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span>Tháng / Năm</span>
                    </label>
                    <input
                      type="month"
                      value={selectedPayoutMonth}
                      onChange={(e) => handleSelectPayoutMonth(e.target.value)}
                      className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-slate-50 border border-slate-300 text-xs font-semibold text-slate-900 focus:outline-none focus:border-pink-500 focus:bg-white"
                    />
                  </div>

                  {/* Bộ chọn Ngày cụ thể + Xóa lọc ngày */}
                  <div className="lg:col-span-4 space-y-1 min-w-0">
                    <label className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600">
                      <Clock className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span>Ngày cụ thể (tùy chọn)</span>
                    </label>
                    <div className="flex items-center gap-2 min-w-0">
                      <input
                        type="date"
                        value={selectedPayoutDate}
                        onChange={(e) => handleSelectPayoutDate(e.target.value)}
                        className="flex-1 min-w-0 min-h-[44px] px-3 py-2 rounded-xl bg-slate-50 border border-slate-300 text-xs font-semibold text-slate-900 focus:outline-none focus:border-pink-500 focus:bg-white"
                      />
                      {selectedPayoutDate && (
                        <button
                          type="button"
                          onClick={() => setSelectedPayoutDate('')}
                          className="min-h-[44px] px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition"
                        >
                          Xóa lọc ngày
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Ô tìm kiếm theo Gmail tác giả */}
                  <form onSubmit={handleSubmitLocalPayoutGmailSearch} className="sm:col-span-2 lg:col-span-5 space-y-1 min-w-0">
                    <label className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600">
                      <Mail className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span>Tìm kiếm theo Gmail tác giả</span>
                    </label>
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="relative flex-1 min-w-0">
                        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={payoutGmailSearchInput}
                          onChange={(e) => {
                            const val = e.target.value;
                            setPayoutGmailSearchInput(val);
                            setAppliedPayoutGmailFilter(val.trim());
                          }}
                          placeholder="vd: tacgia@gmail.com..."
                          className="w-full min-h-[44px] pl-9 pr-8 py-2 rounded-xl bg-slate-50 border border-slate-300 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-pink-500 focus:bg-white"
                        />
                        {payoutGmailSearchInput && (
                          <button
                            type="button"
                            onClick={() => {
                              setPayoutGmailSearchInput('');
                              setAppliedPayoutGmailFilter('');
                              if (globalPayoutGmailEmail) handleExitGlobalPayoutGmailSearch();
                            }}
                            aria-label="Xóa tìm Gmail tác giả"
                            className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      <button
                        type="submit"
                        className="min-h-[44px] px-4 py-2 rounded-xl bg-pink-600 hover:bg-pink-700 text-white text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition"
                      >
                        Tìm
                      </button>
                    </div>
                  </form>
                </div>

                {/* Thanh hành động phụ: Tìm toàn bộ lịch sử Gmail & Làm mới tháng */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-slate-100">
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      disabled={!payoutGmailSearchInput.trim() || isSearchingGlobalPayoutGmail}
                      onClick={handleSearchAllPayoutHistoryByGmail}
                      className="w-full sm:w-auto min-h-[44px] px-3.5 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      {isSearchingGlobalPayoutGmail ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Đang tìm trên Firebase...</span>
                        </>
                      ) : (
                        <>
                          <Search className="w-3.5 h-3.5" />
                          <span>Tìm toàn bộ lịch sử Gmail này</span>
                        </>
                      )}
                    </button>

                    {globalPayoutGmailEmail && (
                      <button
                        type="button"
                        onClick={handleExitGlobalPayoutGmailSearch}
                        className="w-full sm:w-auto min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        <span>Quay lại xem tháng {selectedPayoutMonth}</span>
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={loadingPayoutMonth === selectedPayoutMonth || isSearchingGlobalPayoutGmail}
                    onClick={() => {
                      if (globalPayoutGmailEmail) {
                        void handleSearchAllPayoutHistoryByGmail();
                      } else {
                        void loadMonthWithdrawals(selectedPayoutMonth, true);
                      }
                    }}
                    className="w-full sm:w-auto min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition disabled:opacity-50 shrink-0"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingPayoutMonth === selectedPayoutMonth ? 'animate-spin' : ''}`} />
                    <span>{globalPayoutGmailEmail ? 'Tải lại lịch sử Gmail' : `Làm mới tháng ${selectedPayoutMonth}`}</span>
                  </button>
                </div>

                {globalPayoutGmailEmail && (
                  <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-950 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <span>
                      Đang hiển thị toàn bộ lịch sử rút lương trên Firebase cho Gmail:{' '}
                      <strong className="font-bold break-all">{globalPayoutGmailEmail}</strong> ({globalPayoutGmailResults.length} lệnh)
                    </span>
                  </div>
                )}

                {/* 4 Tab trạng thái kèm số lượng (Lưới 2 cột trên điện thoại, 1 hàng trên desktop) */}
                <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2 pt-1">
                  {(
                    [
                      { key: 'pending', label: 'Chờ duyệt', count: payoutTabCounts.pending, activeClass: 'bg-amber-500 text-slate-950 dark:!text-slate-950 border-amber-600' },
                      { key: 'approved', label: 'Đã duyệt', count: payoutTabCounts.approved, activeClass: 'bg-emerald-600 text-white border-emerald-700' },
                      { key: 'rejected', label: 'Đã từ chối', count: payoutTabCounts.rejected, activeClass: 'bg-rose-600 text-white border-rose-700' },
                      { key: 'all', label: 'Tất cả', count: payoutTabCounts.all, activeClass: 'bg-pink-600 text-white border-pink-700' },
                    ] as const
                  ).map((tab) => {
                    const isActive = payoutFilterStatus === tab.key;
                    return (
                      <button
                        key={tab.key}
                        type="button"
                        onClick={() => {
                          setPayoutFilterStatus(tab.key);
                          setPayoutVisibleLimit(20);
                        }}
                        className={`min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-bold border transition cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap ${
                          isActive
                            ? `${tab.activeClass} shadow-xs`
                            : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                        }`}
                      >
                        <span>{tab.label}</span>
                        <span
                          className={`px-1.5 py-0.5 rounded-md text-[11px] font-black tabular-nums ${
                            isActive
                              ? tab.key === 'pending'
                                ? 'bg-amber-950/15 text-slate-950'
                                : 'bg-white/25 text-white'
                              : 'bg-white text-slate-600 border border-slate-200'
                          }`}
                        >
                          {tab.count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {payoutFeedback && (
                <div
                  className={`p-3.5 rounded-2xl flex items-start sm:items-center justify-between gap-2 text-xs font-bold ${
                    payoutFeedback.type === 'success'
                      ? 'bg-emerald-50 border border-emerald-200 !text-[#065f46]'
                      : 'light-yellow-notice bg-yellow-100 border border-amber-400 !text-[#78350f]'
                  }`}
                >
                  <span className="break-words">{payoutFeedback.text}</span>
                  <button
                    type="button"
                    onClick={() => setPayoutFeedback(null)}
                    className="p-1 rounded-lg hover:bg-black/10 cursor-pointer shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {withdrawSuccessMsg && (
                <div className="p-3 bg-emerald-50 border border-emerald-200 !text-[#065f46] text-xs font-bold rounded-xl flex items-center gap-2 animate-in fade-in duration-200">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                  <span>{withdrawSuccessMsg}</span>
                </div>
              )}

              {/* Danh sách yêu cầu rút lương */}
              {loadingPayoutMonth === selectedPayoutMonth &&
              !globalPayoutGmailEmail &&
              monthlyWithdrawalCache[selectedPayoutMonth] === undefined ? (
                <div className="py-12 text-center bg-white rounded-2xl border border-slate-200 shadow-xs flex flex-col items-center justify-center gap-2 text-xs text-emerald-600">
                  <Loader2 className="w-6 h-6 animate-spin" />
                  <span className="font-semibold">Đang tải danh sách rút lương tháng {selectedPayoutMonth}...</span>
                </div>
              ) : filteredWithdrawals.length === 0 ? (
                <div className="p-8 rounded-2xl bg-white border border-slate-200 shadow-xs text-xs text-slate-500 text-center space-y-1">
                  <p className="font-bold text-slate-700 text-sm">Không có yêu cầu rút lương nào khớp bộ lọc</p>
                  <p>
                    {globalPayoutGmailEmail
                      ? `Không tìm thấy lệnh rút nào của Gmail "${globalPayoutGmailEmail}" ở trạng thái này.`
                      : `Tháng ${selectedPayoutMonth}${selectedPayoutDate ? ` (ngày ${selectedPayoutDate})` : ''} chưa có đơn nào ở mục này.`}
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredWithdrawals.slice(0, payoutVisibleLimit).map((req) => {
                    const isProcessing = processingWithdrawIds.has(req.id);
                    const orderCode =
                      req.code ||
                      'WR' + (req.id ? req.id.replace(/\D/g, '').slice(-8).padStart(8, '0') : '85143792');

                    return (
                      <div
                        key={req.id}
                        className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200 shadow-xs hover:border-pink-300 transition-all space-y-3 overflow-hidden"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-bold text-slate-900 text-sm break-words">
                                {req.authorName}
                              </span>
                              {req.authorEmail && (
                                <button
                                  type="button"
                                  onClick={() => handleCopyEmail(req.id, req.authorEmail!)}
                                  className="inline-flex items-center gap-1 text-xs text-slate-600 bg-slate-100 hover:bg-slate-200 px-2 py-0.5 rounded-lg break-all cursor-pointer transition"
                                  title="Bấm để sao chép Gmail"
                                >
                                  <span>{req.authorEmail}</span>
                                  {copiedEmailId === req.id ? (
                                    <Check className="w-3 h-3 text-emerald-600 shrink-0" />
                                  ) : (
                                    <Copy className="w-3 h-3 text-slate-400 shrink-0" />
                                  )}
                                </button>
                              )}
                              <span className="light-pink-pill font-mono text-[11px] font-bold px-2.5 py-0.5 rounded-md bg-pink-50 dark:bg-pink-100 !text-[#9D174D] border border-pink-200">
                                {orderCode}
                              </span>
                              <span
                                className={`text-[10.5px] font-bold px-2.5 py-0.5 rounded-full border ${
                                  req.status === 'approved'
                                    ? 'bg-emerald-50 !text-[#065f46] border-emerald-200'
                                    : req.status === 'rejected'
                                    ? 'light-pink-pill bg-rose-50 dark:bg-rose-100 !text-[#9D174D] border-rose-200'
                                    : 'light-yellow-notice bg-amber-50 !text-[#78350f] border-amber-300'
                                }`}
                              >
                                {req.status === 'approved'
                                  ? '✓ Đã duyệt'
                                  : req.status === 'rejected'
                                  ? '✕ Từ chối'
                                  : '⏳ Chờ duyệt'}
                              </span>
                            </div>

                            <div className="text-xs text-slate-700 mt-1.5 flex items-center gap-x-4 gap-y-1 flex-wrap">
                              <span>
                                Số xu rút: <strong className="text-emerald-600 text-sm font-extrabold">{(Number(req.amountXu) || 0).toLocaleString('vi-VN')} Xu</strong>
                              </span>
                              <span>
                                Số tiền VNĐ cần chuyển: <strong className="text-pink-600 text-sm font-extrabold">{(Number(req.amountVnd) || 0).toLocaleString('vi-VN')} VNĐ</strong>
                              </span>
                              <span>
                                Còn lại: <strong className="text-slate-900 font-bold">{(Number(req.remainingXu) || 0).toLocaleString('vi-VN')} Xu</strong>
                              </span>
                            </div>
                          </div>

                          <div className="text-[11px] text-slate-500 shrink-0 tabular-nums">
                            Thời gian: {formatDateTimeDdMmYyyyHhMm(req.createdAt)}
                          </div>
                        </div>

                        {/* STK Details Box */}
                        <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs">
                          <div className="space-y-1.5 min-w-0">
                            <div className="text-slate-600 break-words">
                              Ngân hàng: <strong className="text-slate-900 font-bold">{req.bankName}</strong>
                            </div>
                            <div className="text-slate-600 flex items-center gap-2 flex-wrap">
                              <span className="break-all">
                                Số tài khoản (STK): <strong className="text-emerald-700 font-mono text-sm font-black">{req.accountNumber}</strong>
                              </span>
                              <button
                                type="button"
                                onClick={() => handleCopyStk(req.id, req.accountNumber)}
                                className="min-h-[40px] px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-200 border border-slate-200 text-slate-700 text-xs font-bold cursor-pointer transition inline-flex items-center gap-1"
                                title="Sao chép STK"
                              >
                                {copiedStkId === req.id ? (
                                  <>
                                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                                    <span className="text-emerald-700">Đã chép</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3.5 h-3.5" />
                                    <span>Copy STK</span>
                                  </>
                                )}
                              </button>
                            </div>
                            <div className="text-slate-600 break-words">
                              Chủ tài khoản: <strong className="text-slate-900 uppercase font-bold">{req.accountHolder}</strong>
                            </div>
                            {req.note && (
                              <div className="text-[11px] text-slate-500 italic break-words">
                                Ghi chú: &ldquo;{req.note}&rdquo;
                              </div>
                            )}
                            {req.status === 'rejected' && req.rejectionReason && (
                              <div className="text-[11px] text-rose-600 font-medium break-words">
                                Lý do từ chối: {req.rejectionReason}
                              </div>
                            )}
                          </div>

                          {req.status === 'pending' && onApproveWithdrawal && (
                            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 flex-shrink-0 w-full lg:w-auto">
                              {confirmingWithdrawId === req.id ? (
                                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 p-2 bg-emerald-50 border border-emerald-200 rounded-xl animate-in fade-in duration-150 w-full lg:w-auto">
                                  <button
                                    type="button"
                                    disabled={isProcessing}
                                    onClick={async () => {
                                      if (processingWithdrawUiRef.current.has(req.id)) return;
                                      processingWithdrawUiRef.current.add(req.id);
                                      setProcessingWithdrawIds(new Set(processingWithdrawUiRef.current));
                                      try {
                                        const ok = await onApproveWithdrawal(req.id, req);
                                        if (ok !== false) {
                                          const now = Date.now();
                                          applyWithdrawalPatchInMemory(req.id, (prevReq) => ({
                                            ...prevReq,
                                            status: 'approved',
                                            approvedAt: now,
                                            processedAt: now,
                                          }));
                                          setAllTimePayoutStats((prev) => ({
                                            totalVnd: (prev?.totalVnd || 0) + (Number(req.amountVnd) || 0),
                                            totalXu: (prev?.totalXu || 0) + (Number(req.amountXu) || 0),
                                          }));
                                          setWithdrawSuccessMsg(`✓ Đã duyệt và gửi thông báo thành công cho ${req.authorName}!`);
                                          setTimeout(() => setWithdrawSuccessMsg(null), 5000);
                                        }
                                        setConfirmingWithdrawId(null);
                                      } catch {
                                        setConfirmingWithdrawId(null);
                                      } finally {
                                        processingWithdrawUiRef.current.delete(req.id);
                                        setProcessingWithdrawIds(new Set(processingWithdrawUiRef.current));
                                      }
                                    }}
                                    className="min-h-[44px] px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm cursor-pointer transition active:scale-95"
                                  >
                                    {isProcessing ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                                    <span>Xác Nhận ĐÃ CHUYỂN TIỀN</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isProcessing}
                                    onClick={() => setConfirmingWithdrawId(null)}
                                    className="min-h-[44px] px-3 py-2 rounded-lg bg-slate-200 hover:bg-slate-300 !text-[#111827] font-semibold text-xs cursor-pointer transition"
                                  >
                                    Hủy
                                  </button>
                                </div>
                              ) : rejectingWithdrawId === req.id ? (
                                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 p-2 bg-rose-50 border border-rose-200 rounded-xl w-full lg:w-auto">
                                  <input
                                    type="text"
                                    value={rejectWithdrawReason}
                                    onChange={(e) => setRejectWithdrawReason(e.target.value)}
                                    placeholder="Nhập lý do từ chối (tùy chọn)..."
                                    className="min-h-[44px] px-3 py-2 rounded-lg bg-white border border-rose-200 text-[16px] sm:text-xs !text-[#111827] focus:outline-none focus:border-rose-500"
                                  />
                                  <button
                                    type="button"
                                    disabled={isProcessing}
                                    onClick={async () => {
                                      if (!onRejectWithdrawal || processingWithdrawUiRef.current.has(req.id)) return;
                                      processingWithdrawUiRef.current.add(req.id);
                                      setProcessingWithdrawIds(new Set(processingWithdrawUiRef.current));
                                      try {
                                        const reasonClean = rejectWithdrawReason.trim();
                                        const ok = await onRejectWithdrawal(req.id, reasonClean, req);
                                        if (ok !== false) {
                                          const now = Date.now();
                                          applyWithdrawalPatchInMemory(req.id, (prevReq) => ({
                                            ...prevReq,
                                            status: 'rejected',
                                            rejectionReason: reasonClean,
                                            processedAt: now,
                                          }));
                                        }
                                        setRejectingWithdrawId(null);
                                        setRejectWithdrawReason('');
                                      } finally {
                                        processingWithdrawUiRef.current.delete(req.id);
                                        setProcessingWithdrawIds(new Set(processingWithdrawUiRef.current));
                                      }
                                    }}
                                    className="min-h-[44px] px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-bold text-xs cursor-pointer transition"
                                  >
                                    {isProcessing ? 'Đang xử lý...' : 'Xác nhận Từ chối'}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isProcessing}
                                    onClick={() => {
                                      setRejectingWithdrawId(null);
                                      setRejectWithdrawReason('');
                                    }}
                                    className="min-h-[44px] px-3 py-2 rounded-lg bg-slate-200 hover:bg-slate-300 !text-[#111827] font-semibold text-xs cursor-pointer transition"
                                  >
                                    Hủy
                                  </button>
                                </div>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    disabled={isProcessing}
                                    onClick={() => {
                                      setRejectingWithdrawId(null);
                                      setConfirmingWithdrawId(req.id);
                                    }}
                                    className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 disabled:opacity-50 text-white font-black text-xs flex items-center justify-center gap-1.5 shadow-md shadow-emerald-600/25 cursor-pointer transition-all"
                                    title="Bấm Duyệt sau khi Admin đã chuyển tiền thành công"
                                  >
                                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                                    <span>Duyệt (Đã Chuyển Tiền)</span>
                                  </button>

                                  {onRejectWithdrawal && (
                                    <button
                                      type="button"
                                      disabled={isProcessing}
                                      onClick={() => {
                                        setConfirmingWithdrawId(null);
                                        setRejectWithdrawReason('');
                                        setRejectingWithdrawId(req.id);
                                      }}
                                      className="light-pink-pill w-full sm:w-auto min-h-[44px] px-4 py-2.5 rounded-xl bg-rose-50 dark:bg-rose-100 hover:bg-rose-100 !text-[#9D174D] border border-rose-200 text-xs font-bold cursor-pointer transition"
                                    >
                                      Từ chối
                                    </button>
                                  )}
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}

                  {filteredWithdrawals.length > payoutVisibleLimit && (
                    <div className="pt-2 flex justify-center">
                      <button
                        type="button"
                        onClick={() => setPayoutVisibleLimit((prev) => prev + 20)}
                        className="min-h-[44px] px-5 py-2.5 rounded-xl bg-pink-50 dark:bg-pink-100 hover:bg-pink-100 !text-[#9D174D] border border-pink-200 text-xs font-bold cursor-pointer transition"
                      >
                        Xem thêm 20 đơn ({filteredWithdrawals.length - payoutVisibleLimit} đơn còn lại)
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* =========================================================================
              TAB 4: BÁO CÁO VI PHẠM TÁC PHẨM (BẢN QUYỀN, 18+, REUP, BÔI NHỌ VN, KHÁC)
             ========================================================================= */}
          {activeTab === 'reports' && (
            <div className="space-y-5">
              {/* Strict Policy Banner */}
              <div className="p-4 sm:p-5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-900 text-xs shadow-xs">
                <div className="flex items-start gap-3">
                  <ShieldAlert className="w-5 h-5 text-rose-600 flex-shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <strong className="text-rose-950 uppercase font-bold tracking-wider block text-xs">
                      Quy chế xử lý vi phạm tác quyền &amp; nội dung Đạo Tâm:
                    </strong>
                    <p className="text-rose-800 leading-relaxed font-medium">
                      "Các tác giả, editor không được phép đăng truyện bản quyền, truyện 18+, không tự ý cố tình xóa chương đăng lại để hiện truyện lên trang. Ai vi phạm và có xác nhận từ web sẽ bị cấm vĩnh viễn, doanh thu tháng đó cũng sẽ mất. Các team lưu ý giúp mình."
                    </p>
                  </div>
                </div>
              </div>

              {/* Filter controls */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-600 font-semibold">Lọc trạng thái:</span>
                  <div className="flex items-center bg-white p-1 rounded-xl border border-slate-200 text-xs shadow-2xs">
                    {(['pending', 'resolved', 'all'] as const).map((st) => (
                      <button
                        key={st}
                        onClick={() => setReportFilterStatus(st)}
                        className={`px-3 py-1 rounded-lg font-semibold transition-all cursor-pointer ${
                          reportFilterStatus === st
                            ? 'bg-pink-600 text-white shadow-xs'
                            : 'text-slate-600 hover:text-pink-600'
                        }`}
                      >
                        {st === 'pending' ? 'Chờ xử lý' : st === 'resolved' ? 'Đã giải quyết' : 'Tất cả'}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="text-xs text-slate-500">
                  Tổng cộng: <strong className="text-slate-800">{safeNovelReports?.length || 0}</strong> báo cáo ({pendingReportsCount} đang chờ xử lý)
                </div>
              </div>

              {/* Reports List */}
              {(safeNovelReports.filter((r) => {
                if (reportFilterStatus === 'all') return true;
                return r.status === reportFilterStatus;
              })?.length || 0) === 0 ? (
                <div className="p-10 rounded-2xl bg-white border border-slate-200 shadow-xs text-center space-y-2">
                  <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
                  <h4 className="font-bold text-sm text-slate-900">Không Có Báo Cáo Vi Phạm Nào Cần Xử Lý</h4>
                  <p className="text-xs text-slate-500 max-w-sm mx-auto">
                    Toàn bộ tác phẩm trên sàn hiện tại đều tuân thủ tốt chính sách bản quyền và chuẩn mực nội dung.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {(safeNovelReports || [])
                    .filter((r) => {
                      if (reportFilterStatus === 'all') return true;
                      return r.status === reportFilterStatus;
                    })
                    .map((report) => {
                      const targetNovel = safeNovels.find((n) => n.id === report.novelId);
                      return (
                        <div
                          key={report.id}
                          className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200 shadow-xs hover:border-pink-300 transition-all space-y-3.5"
                        >
                          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                            <div className="flex items-start gap-3.5">
                              {report.novelCover ? (
                                <img
                                  src={report.novelCover}
                                  alt={report.novelTitle}
                                  className="w-12 h-16 object-cover rounded-lg border border-slate-200 flex-shrink-0 shadow-xs"
                                />
                              ) : (
                                <div className="w-12 h-16 rounded-lg bg-slate-100 flex items-center justify-center text-slate-400 flex-shrink-0">
                                  <BookOpen className="w-5 h-5" />
                                </div>
                              )}

                              <div>
                                <div className="flex items-center gap-2 flex-wrap mb-1">
                                  <span className={`text-[11px] font-extrabold px-2.5 py-0.5 rounded-full border ${
                                    report.reason === 'Truyện bản quyền'
                                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                                      : report.reason === 'Truyện 18+'
                                      ? 'bg-rose-50 text-rose-800 border-rose-200'
                                      : report.reason === 'Truyện reup'
                                      ? 'bg-orange-50 text-orange-800 border-orange-200'
                                      : report.reason === 'Truyện bôi nhọ Việt Nam'
                                      ? 'bg-red-50 text-red-800 border-red-200'
                                      : 'bg-pink-50 text-pink-700 border-pink-200'
                                  }`}>
                                    🚩 {report.reason}
                                  </span>

                                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                                    report.status === 'pending'
                                      ? 'bg-rose-50 text-rose-700 border-rose-200 animate-pulse'
                                      : 'bg-slate-100 text-slate-600 border-slate-200'
                                  }`}>
                                    {report.status === 'pending' ? 'Chờ thẩm định' : 'Đã giải quyết'}
                                  </span>

                                  {targetNovel?.isHidden && (
                                    <span className="text-[10px] bg-purple-50 text-purple-700 px-2 py-0.5 rounded-full border border-purple-200 font-bold">
                                      Đã ẩn khỏi trang chủ
                                    </span>
                                  )}
                                </div>

                                <h4 className="font-bold text-sm sm:text-base text-slate-900">
                                  {report.novelTitle}
                                </h4>

                                <div className="text-xs text-slate-600 mt-0.5">
                                  Tác giả: <strong className="text-pink-600 font-bold">{report.author}</strong>
                                </div>
                              </div>
                            </div>

                            <div className="text-right text-[11px] text-slate-500">
                              <div>Người gửi: <strong className="text-slate-800 font-semibold">{report.reporterName || 'Độc giả'}</strong></div>
                              {report.reporterEmail && <div className="text-slate-400">{report.reporterEmail}</div>}
                              <div className="text-slate-400 mt-1">{new Date(report.createdAt).toLocaleString('vi-VN')}</div>
                            </div>
                          </div>

                          {/* Reason details */}
                          {report.details && (
                            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 leading-relaxed font-sans">
                              <span className="text-slate-500 font-semibold block mb-0.5">Nội dung phản ánh từ người dùng:</span>
                              "{report.details}"
                            </div>
                          )}

                          {/* Admin Resolution Toolbar */}
                          <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2.5">
                            <span className="text-[11px] text-slate-500 italic">
                              Hành động quản trị viên:
                            </span>

                            <div className="flex items-center gap-2 flex-wrap">
                              {/* 1. Toggle Hide Novel */}
                              {onToggleHideNovel && targetNovel && (
                                <button
                                  type="button"
                                  disabled={Boolean(togglingHideNovelIds?.has(report.novelId))}
                                  onClick={() => {
                                    onToggleHideNovel(report.novelId);
                                    if (onResolveReport) onResolveReport(report.id, 'hide_novel', report.novelId);
                                  }}
                                  className="px-3 py-1.5 rounded-xl bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 font-semibold text-xs flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-60 disabled:cursor-wait"
                                  title="Ẩn truyện khỏi độc giả để kiểm tra"
                                >
                                  {targetNovel.isHidden ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                                  <span>{targetNovel.isHidden ? 'Mở Lại Truyện' : 'Ẩn Truyện Ngay'}</span>
                                </button>
                              )}

                              {/* 2. Permanent Ban Author & Forfeit monthly revenue */}
                              {onResolveReport && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (window.confirm(`Xác nhận xử phạt vi phạm: Cấm vĩnh viễn tài khoản của "${report.author}", tịch thu toàn bộ doanh thu tháng này theo quy chế web?`)) {
                                      onResolveReport(report.id, 'ban_author', report.novelId);
                                    }
                                  }}
                                  className="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold text-xs flex items-center gap-1.5 cursor-pointer transition-colors"
                                  title="Cấm tác giả vĩnh viễn & tịch thu toàn bộ doanh thu tháng đó"
                                >
                                  <UserX className="w-3.5 h-3.5 text-rose-600" />
                                  <span>Cấm Vĩnh Viễn &amp; Hủy Nhuận Bút</span>
                                </button>
                              )}

                              {/* 3. Delete Novel Permanently */}
                              {onDeleteNovel && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (window.confirm(`Bạn có chắc chắn muốn xóa vĩnh viễn truyện "${report.novelTitle}" khỏi hệ thống không?`)) {
                                      onDeleteNovel(report.novelId);
                                      if (onResolveReport) onResolveReport(report.id, 'delete_novel', report.novelId);
                                    }
                                  }}
                                  className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-rose-50 text-slate-600 hover:text-rose-700 border border-slate-200 font-semibold text-xs flex items-center gap-1.5 cursor-pointer transition-colors"
                                  title="Xóa truyện vi phạm vĩnh viễn"
                                >
                                  <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                                  <span>Xóa Truyện</span>
                                </button>
                              )}

                              {/* 4. Dismiss / Mark Resolved */}
                              {report.status === 'pending' && onResolveReport && (
                                <button
                                  type="button"
                                  onClick={() => onResolveReport(report.id, 'dismiss', report.novelId)}
                                  className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer transition-colors shadow-xs"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                  <span>Đã Xác Minh / Bỏ Qua</span>
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                </div>
              )}
            </div>
          )}

          {/* =========================================================================
              TAB 5: QUẢN LÝ DANH SÁCH TRUYỆN (ẨN & XÓA)
             ========================================================================= */}
          {activeTab === 'novels' && (
            <div className="space-y-4 overflow-x-hidden">
              {publishNowNotice && (
                <div
                  className={`p-3.5 rounded-2xl border text-xs font-bold flex items-center justify-between gap-2 shadow-xs ${
                    publishNowNotice.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-rose-50 border-rose-200 text-rose-800'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {publishNowNotice.type === 'success' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : (
                      <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                    )}
                    <span className="break-words">{publishNowNotice.text}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPublishNowNotice(null)}
                    className="p-1 rounded-lg hover:bg-black/5 cursor-pointer shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200 shadow-xs overflow-x-hidden">
                <div className="flex-1 min-w-0 sm:max-w-md relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={novelSearchQuery}
                    onChange={(e) => setNovelSearchQuery(e.target.value)}
                    placeholder="Tìm theo tên truyện, tác giả, editor..."
                    className="w-full min-h-[42px] bg-slate-50 border border-slate-300 rounded-xl pl-9 pr-3 py-2 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-pink-500 focus:bg-white transition"
                  />
                </div>

                <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                  {(['all', 'visible', 'hidden', 'scheduled', 'short_stories', 'missing_male', 'missing_female'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setNovelStatusFilter(st)}
                      className={`min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
                        novelStatusFilter === st
                          ? 'bg-pink-600 text-white shadow-xs font-bold'
                          : 'bg-slate-100 text-slate-600 hover:text-pink-600 border border-slate-200'
                      }`}
                    >
                      {st === 'all'
                        ? `Tất cả (${safeNovels?.length || 0})`
                        : st === 'visible'
                        ? `Đang hiện (${safeNovels.filter((n) => !n.isHidden)?.length || 0})`
                        : st === 'hidden'
                        ? `Đang ẩn (${safeNovels.filter((n) => n.isHidden)?.length || 0})`
                        : st === 'scheduled'
                        ? `Đang hẹn giờ (${safeNovels.filter((n) => {
                            const info = getNovelPublicVisibilityInfo(n);
                            return !info.isManuallyHidden && info.isScheduledPending;
                          })?.length || 0})`
                        : st === 'short_stories'
                        ? `Truyện Ngắn (${shortStoriesCount})`
                        : st === 'missing_male'
                        ? `Thiếu MP3 Nam Minh (${missingMaleNovelsCount})`
                        : `Thiếu MP3 Hằng Nga (${missingFemaleNovelsCount})`}
                    </button>
                  ))}
                  {onReloadNovels && (
                    <button
                      type="button"
                      disabled={isReloadingNovels}
                      onClick={async () => {
                        setIsReloadingNovels(true);
                        try {
                          await onReloadNovels();
                        } finally {
                          setIsReloadingNovels(false);
                        }
                      }}
                      className="min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer transition disabled:opacity-50"
                      title="Tải lại danh sách truyện từ hệ thống"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isReloadingNovels ? 'animate-spin' : ''}`} />
                      <span>Tải lại</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="space-y-2.5 overflow-x-hidden">
                {(filteredNovels || []).map((novel) => {
                  const { totalChapters, namMinhCount, hangNgaCount } = getNovelMp3Counts(novel);
                  const visibilityInfo = getNovelPublicVisibilityInfo(novel);
                  const isTogglingHide = Boolean(togglingHideNovelIds?.has(novel.id));
                  const maleBadgeClass =
                    totalChapters > 0 && namMinhCount >= totalChapters
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : namMinhCount > 0
                      ? 'bg-amber-50 text-amber-700 border-amber-200'
                      : totalChapters > 0
                      ? 'bg-rose-50/70 text-rose-700 border-rose-200'
                      : 'bg-slate-100 text-slate-600 border-slate-200';
                  const femaleBadgeClass =
                    totalChapters > 0 && hangNgaCount >= totalChapters
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : hangNgaCount > 0
                      ? 'bg-amber-50 text-amber-700 border-amber-200'
                      : totalChapters > 0
                      ? 'bg-rose-50/70 text-rose-700 border-rose-200'
                      : 'bg-slate-100 text-slate-600 border-slate-200';

                  return (
                  <div
                    key={novel.id}
                    className="p-3.5 sm:p-4 rounded-2xl bg-white border border-slate-200 hover:border-pink-300 shadow-xs flex flex-col md:flex-row md:items-center md:justify-between gap-3 transition-all overflow-x-hidden"
                  >
                    <div className="flex items-start sm:items-center gap-3 min-w-0 w-full md:flex-1">
                      <img
                        src={novel.coverImage || 'https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?auto=format&fit=crop&w=200&q=80'}
                        alt={novel.title}
                        className="w-12 h-16 object-cover rounded-xl border border-slate-200 flex-shrink-0 shadow-xs"
                      />
                      <div className="min-w-0 flex-1">
                        <h4 className="font-bold text-sm text-slate-900 line-clamp-2 md:truncate">
                          {novel.title}
                        </h4>
                        <div className="text-xs text-slate-500 mt-1 break-words">
                          Tác giả: <span className="text-pink-600 font-semibold">{novel.author}</span> • {totalChapters} chương • {(novel.views || 0).toLocaleString()} lượt xem
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 mt-1.5 max-w-full">
                          {visibilityInfo.isManuallyHidden ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-800 border border-rose-300">
                              <EyeOff className="w-3 h-3" /> Đang ẩn
                            </span>
                          ) : visibilityInfo.isScheduledPending ? (
                            <span className="light-yellow-notice inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 dark:bg-amber-100 text-amber-900 dark:text-amber-900 border border-amber-300">
                              <Clock className="w-3 h-3 text-amber-900" />
                              Đang hẹn giờ{visibilityInfo.nextScheduledAt ? `: ${formatDateTimeDdMmYyyyHhMm(visibilityInfo.nextScheduledAt)}` : ''}
                            </span>
                          ) : !visibilityInfo.hasPublicChapter ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700 border border-slate-300">
                              Chưa có chương
                            </span>
                          ) : null}
                          <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold border tabular-nums max-w-full ${maleBadgeClass}`}>
                            Nam Minh: {namMinhCount}/{totalChapters}
                          </span>
                          <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold border tabular-nums max-w-full ${femaleBadgeClass}`}>
                            Hằng Nga: {hangNgaCount}/{totalChapters}
                          </span>
                          {novel.isShortStory && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold border bg-pink-50 text-pink-700 border-pink-200">
                              Truyện Ngắn
                            </span>
                          )}
                          {(() => {
                            const ytEpisodes = resolveNovelYouTubeEpisodes(novel);
                            if (ytEpisodes.length > 0) {
                              return (
                                <span
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                                    novel.isYoutubeVipLocked
                                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                                      : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  }`}
                                >
                                  <Youtube className="w-3 h-3" />
                                  {novel.isYoutubeVipLocked ? 'YouTube VIP' : 'YouTube FREE'}
                                  {ytEpisodes.length > 1 ? ` (${ytEpisodes.length} tập)` : ''}
                                </span>
                              );
                            }
                            if (novel.isShortStory) {
                              return (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border bg-slate-100 text-slate-600 border-slate-200">
                                  Chưa có YouTube
                                </span>
                              );
                            }
                            return null;
                          })()}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap w-full md:w-auto md:justify-end pt-2 border-t border-slate-100 md:border-t-0 md:pt-0 shrink-0">
                      <button
                        type="button"
                        onClick={() => openYoutubeManager(novel)}
                        className={`min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1 cursor-pointer transition ${
                          resolveNovelYouTubeEpisodes(novel).length > 0 || novel.isShortStory
                            ? 'bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-200'
                            : 'bg-slate-50 hover:bg-slate-100 text-slate-600 border-slate-200'
                        }`}
                        title="Cài đặt danh sách tập Audio/Video YouTube và khóa VIP"
                      >
                        <Youtube className={`w-3.5 h-3.5 ${resolveNovelYouTubeEpisodes(novel).length > 0 || novel.isShortStory ? 'text-rose-600' : 'text-slate-500'}`} />
                        <span>YouTube</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setTxtDownloadingNovel(novel)}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200 text-xs font-bold flex items-center gap-1 cursor-pointer transition"
                        title="Chọn chương để tải về máy dưới dạng file .txt"
                      >
                        <Download className="w-3.5 h-3.5 text-sky-600" />
                        <span>Tải TXT</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setMp3DownloadingNovel(novel)}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl bg-violet-50 hover:bg-violet-100 text-violet-700 border border-violet-200 text-xs font-bold flex items-center gap-1 cursor-pointer transition"
                        title="Chọn chương đã có MP3 để tải về máy dưới dạng file .zip"
                      >
                        <FileAudio className="w-3.5 h-3.5 text-violet-600" />
                        <span>Tải MP3</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setMp3ManagingNovel(novel)}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-xs font-bold flex items-center gap-1 cursor-pointer transition"
                        title="Quản lý và dán link MP3 cho từng chương (Nam Minh & Hằng Nga)"
                      >
                        <Headphones className="w-3.5 h-3.5 text-emerald-600" />
                        <span>MP3 Chương</span>
                      </button>

                      {!visibilityInfo.isManuallyHidden && visibilityInfo.isScheduledPending && (
                        <button
                          type="button"
                          disabled={Boolean(publishingNowNovelId)}
                          onClick={() => setPublishNowConfirmNovel(novel)}
                          className="min-h-[38px] px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white border border-emerald-700 text-xs font-extrabold flex items-center gap-1 cursor-pointer transition shadow-xs disabled:opacity-50 disabled:cursor-not-allowed"
                          title="Gỡ lịch hẹn của truyện và toàn bộ chương để đăng ngay lên Trang chủ"
                        >
                          {publishingNowNovelId === novel.id ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              <span>Đang đăng...</span>
                            </>
                          ) : (
                            <>
                              <Send className="w-3.5 h-3.5" />
                              <span>Đăng ngay</span>
                            </>
                          )}
                        </button>
                      )}

                      {onOpenEditNovel && (
                        <button
                          onClick={() => onOpenEditNovel(novel)}
                          className="px-3 py-1.5 rounded-xl bg-pink-50 hover:bg-pink-100 text-pink-700 border border-pink-200 text-xs font-bold flex items-center gap-1 cursor-pointer transition"
                        >
                          <Edit3 className="w-3.5 h-3.5 text-pink-600" />
                          <span>Sửa</span>
                        </button>
                      )}

                      {onToggleHideNovel && (
                        <button
                          type="button"
                          disabled={isTogglingHide}
                          onClick={() => onToggleHideNovel(novel.id)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1 cursor-pointer transition disabled:opacity-60 disabled:cursor-not-allowed ${
                            novel.isHidden 
                              ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200' 
                              : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200'
                          }`}
                        >
                          {novel.isHidden ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                          <span>{isTogglingHide ? 'Đang lưu...' : novel.isHidden ? 'Hiện truyện' : 'Ẩn truyện'}</span>
                        </button>
                      )}

                      {onDeleteNovel && (
                        <button
                          onClick={() => setConfirmDeleteNovel(novel)}
                          className="p-2 rounded-xl hover:bg-rose-50 text-slate-400 hover:text-rose-600 cursor-pointer transition ml-auto md:ml-0"
                          title="Xóa truyện"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* =========================================================================
              TAB 6: ĐĂNG CHƯƠNG HÀNG LOẠT
             ========================================================================= */}
          {activeTab === 'batch' && (
            <div className="space-y-4">
              {batchSuccessMsg && (
                <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center gap-2 shadow-xs">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  <span>{batchSuccessMsg}</span>
                </div>
              )}

              <form onSubmit={handleBatchPublish} className="space-y-4 bg-white p-5 sm:p-6 rounded-2xl border border-slate-200 shadow-xs">
                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1.5">
                    Chọn tác phẩm cần đăng thêm chương hàng loạt:
                  </label>
                  <select
                    value={selectedNovelId}
                    onChange={(e) => setSelectedNovelId(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-300 focus:border-pink-500 rounded-xl p-2.5 text-xs text-slate-900 cursor-pointer focus:bg-white focus:outline-none transition"
                  >
                    {(safeNovels || []).map((n) => (
                      <option key={n.id} value={n.id}>
                        {n.title} (Hiện có: {n.chapters?.length || 0}/{n.totalChapters} chương)
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center justify-between flex-wrap gap-2">
                  <label className="block text-xs font-bold text-slate-800">
                    Dán nội dung nhiều chương (Cấu trúc: === Chương [X]: Tiêu đề ===):
                  </label>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-slate-500">Mẫu thử nhanh:</span>
                    <button
                      type="button"
                      onClick={() => handleQuickGenerateDemo(5)}
                      className="px-2.5 py-1 rounded-lg bg-pink-50 hover:bg-pink-100 text-pink-700 border border-pink-200 text-[11px] font-bold cursor-pointer transition"
                    >
                      + 5 Chương mẫu
                    </button>
                    <button
                      type="button"
                      onClick={() => handleQuickGenerateDemo(20)}
                      className="px-2.5 py-1 rounded-lg bg-pink-50 hover:bg-pink-100 text-pink-700 border border-pink-200 text-[11px] font-bold cursor-pointer transition"
                    >
                      + 20 Chương mẫu
                    </button>
                  </div>
                </div>

                <textarea
                  value={batchRawText}
                  onChange={(e) => setBatchRawText(e.target.value)}
                  placeholder="Dán toàn bộ văn bản của hàng chục chương vào đây..."
                  rows={10}
                  className="w-full bg-slate-50 border border-slate-300 focus:border-pink-500 rounded-xl p-3.5 text-xs font-mono text-slate-900 placeholder-slate-400 focus:outline-none focus:bg-white transition"
                />

                <button
                  type="submit"
                  disabled={!batchRawText.trim()}
                  className="w-full py-3.5 rounded-xl bg-gradient-to-r from-pink-600 to-rose-600 hover:from-pink-500 hover:to-rose-500 text-white font-bold text-sm shadow-sm flex items-center justify-center gap-2 transition-all disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  <PlusCircle className="w-4 h-4" />
                  Đăng Tự Động Toàn Bộ Chương (Áp Dụng Phân Quyền VIP Chuẩn)
                </button>
              </form>
            </div>
          )}

          {/* =========================================================================
              TAB 7: QUẢN LÝ BÌNH LUẬN (100% BÌNH LUẬN THẬT TỪ ĐỘC GIẢ)
             ========================================================================= */}
          {activeTab === 'comments' && (
            <div className="space-y-4">
              {/* Header Tab Bình Luận */}
              <div className="p-4 sm:p-6 rounded-2xl bg-white border border-slate-200 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0" />
                    <h3 className="font-extrabold text-base text-slate-900 flex items-center gap-2">
                      <MessageSquare className="w-5 h-5 text-pink-600 shrink-0" />
                      <span>Kiểm Duyệt Bình Luận Độc Giả (100% Thật)</span>
                    </h3>
                  </div>
                  <p className="text-xs text-slate-500">
                    Toàn bộ bình luận ảo đã được loại bỏ. Admin có quyền kiểm tra và xóa vĩnh viễn các bình luận vi phạm thuần phong mỹ tục, spam hoặc toxic.
                  </p>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <span className="light-pink-pill px-3 py-1.5 rounded-xl bg-pink-50 dark:bg-pink-100 border border-pink-200 !text-[#9D174D] text-xs font-bold">
                    Đã tải: {adminComments?.length || 0} bình luận
                  </span>
                  <button
                    type="button"
                    disabled={isLoadingComments}
                    onClick={() => loadCommentsInitial(true)}
                    className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 !text-[#111827] text-xs font-semibold cursor-pointer transition flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <span>{isLoadingComments ? 'Đang tải...' : 'Làm mới'}</span>
                  </button>
                </div>
              </div>

              {/* Ô tìm kiếm bình luận */}
              <div className="p-3 sm:p-4 rounded-2xl bg-white border border-slate-200 shadow-xs flex items-center gap-3">
                <Search className="w-4 h-4 text-slate-400 flex-shrink-0" />
                <input
                  type="text"
                  value={commentSearchQuery}
                  onChange={(e) => setCommentSearchQuery(e.target.value)}
                  placeholder="Tìm kiếm theo nội dung bình luận, tên độc giả hoặc tên truyện..."
                  className="w-full min-h-[40px] bg-transparent text-[16px] sm:text-xs text-slate-800 placeholder-slate-400 focus:outline-none"
                />
                {commentSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setCommentSearchQuery('')}
                    className="min-h-[40px] min-w-[40px] p-1.5 rounded-full hover:bg-slate-100 text-slate-400 hover:text-slate-600 cursor-pointer flex items-center justify-center"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {/* Danh sách bình luận */}
              {isLoadingComments ? (
                <div className="p-12 text-center text-slate-400 bg-white rounded-2xl border border-slate-200 space-y-2">
                  <div className="w-6 h-6 border-2 border-pink-600 border-t-transparent rounded-full animate-spin mx-auto" />
                  <p className="text-xs">Đang tải danh sách bình luận thật từ máy chủ...</p>
                </div>
              ) : (
                (() => {
                  const filtered = (adminComments || []).filter((c) => {
                    if (!commentSearchQuery.trim()) return true;
                    const q = commentSearchQuery.toLowerCase();
                    return (
                      c.content?.toLowerCase().includes(q) ||
                      c.userName?.toLowerCase().includes(q) ||
                      c.novelTitle?.toLowerCase().includes(q)
                    );
                  });

                  if ((filtered?.length || 0) === 0) {
                    return (
                      <div className="p-12 text-center bg-white rounded-2xl border border-slate-200 space-y-2">
                        <MessageSquare className="w-8 h-8 text-slate-300 mx-auto" />
                        <h4 className="text-sm font-bold text-slate-700">Không tìm thấy bình luận nào</h4>
                        <p className="text-xs text-slate-400 max-w-md mx-auto">
                          {commentSearchQuery
                            ? 'Không có bình luận nào khớp với từ khóa tìm kiếm.'
                            : 'Chưa có bình luận thật nào từ độc giả. Hệ thống cam kết không sử dụng bình luận ảo mạo danh.'}
                        </p>
                      </div>
                    );
                  }

                  return (
                    <div className="space-y-3">
                      {(filtered || []).map((c) => {
                        const isDeleting = deletingCommentIds.has(c.id);
                        const isConfirming = confirmDeleteCommentId === c.id;
                        return (
                          <div
                            key={c.id}
                            className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200 shadow-xs flex flex-col sm:flex-row sm:items-start justify-between gap-4 transition hover:border-pink-200"
                          >
                            <div className="flex items-start gap-3 sm:gap-3.5 min-w-0 flex-1">
                              {/* Avatar */}
                              {c.userAvatar ? (
                                <img
                                  src={c.userAvatar}
                                  alt={c.userName}
                                  className="w-10 h-10 rounded-full object-cover border border-slate-200 flex-shrink-0"
                                />
                              ) : (
                                <div className="w-10 h-10 rounded-full bg-gradient-to-br from-pink-500 to-rose-600 text-white font-bold text-sm flex items-center justify-center flex-shrink-0">
                                  {c.userName?.charAt(0).toUpperCase() || 'U'}
                                </div>
                              )}

                              {/* Thông tin bình luận */}
                              <div className="min-w-0 space-y-2 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-xs font-bold text-slate-900">{c.userName}</span>
                                  <span className="text-[11px] text-slate-400">
                                    {new Date(c.createdAt).toLocaleString('vi-VN')}
                                  </span>
                                  <span className="font-bold text-xs text-pink-600 break-words">
                                    [{c.novelTitle || 'Truyện Đạo Tâm'}]
                                  </span>
                                  {(typeof c.chapterNumber === 'number' || c.chapterId) && (
                                    <a
                                      href={`/truyen/${encodeURIComponent(c.novelId)}/chuong/${encodeURIComponent(c.chapterId || `chuong-${c.chapterNumber || 1}`)}#comments`}
                                      className="light-pink-pill inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-pink-50 dark:bg-pink-100 hover:bg-pink-100 !text-[#9D174D] text-[11px] font-bold border border-pink-200 transition cursor-pointer"
                                      title="Mở chương này và cuộn tới khu vực bình luận"
                                    >
                                      <BookOpen className="w-3 h-3 shrink-0 !text-[#9D174D] stroke-[#9D174D]" />
                                      <span className="!text-[#9D174D]">Chương {c.chapterNumber || c.chapterId?.replace('chuong-', '') || 1}</span>
                                      <ExternalLink className="w-2.5 h-2.5 ml-0.5 shrink-0 !text-[#9D174D] stroke-[#9D174D]" />
                                    </a>
                                  )}
                                </div>

                                <p className="comment-content-box text-xs sm:text-[13px] !text-[#111827] dark:!text-white leading-relaxed whitespace-pre-line break-words bg-slate-100 dark:bg-[#1E293B] p-3 rounded-xl border border-slate-200 dark:border-slate-700">
                                  {c.content}
                                </p>

                                <div className="flex items-center gap-3 text-[11px] text-slate-400 flex-wrap">
                                  <span>❤️ {c.likes || 0} lượt thích</span>
                                  <span>•</span>
                                  <span className="font-mono text-[10px] break-all">ID: {c.id}</span>
                                </div>
                              </div>
                            </div>

                            {/* Nút Xóa Bình Luận Vi Phạm Dành Cho Admin */}
                            <div className="flex items-center sm:self-center flex-shrink-0 w-full sm:w-auto">
                              {isConfirming ? (
                                <div className="flex items-center gap-2 w-full sm:w-auto">
                                  <button
                                    type="button"
                                    disabled={isDeleting}
                                    onClick={() => handleDeleteCommentByAdmin(c.id)}
                                    className="flex-1 sm:flex-initial min-h-[44px] px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer transition"
                                  >
                                    {isDeleting ? 'Đang xóa...' : 'Xác nhận xóa'}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isDeleting}
                                    onClick={() => setConfirmDeleteCommentId(null)}
                                    className="min-h-[44px] px-3 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 !text-[#111827] text-xs font-semibold cursor-pointer transition"
                                  >
                                    Hủy
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  disabled={isDeleting}
                                  onClick={() => setConfirmDeleteCommentId(c.id)}
                                  className="light-pink-pill w-full sm:w-auto min-h-[44px] px-3.5 py-2 rounded-xl bg-rose-50 dark:bg-rose-100 hover:bg-rose-100 !text-[#9D174D] text-xs font-bold flex items-center justify-center gap-1.5 border border-rose-200 cursor-pointer transition active:scale-95 disabled:opacity-50"
                                  title="Xóa vĩnh viễn bình luận này khỏi hệ thống"
                                >
                                  <Trash2 className="w-3.5 h-3.5 shrink-0 !text-[#9D174D] stroke-[#9D174D]" />
                                  <span className="!text-[#9D174D]">Xóa Bình Luận</span>
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}

                      {hasMoreComments && (
                        <div className="pt-2 flex justify-center">
                          <button
                            type="button"
                            disabled={isLoadingMoreComments}
                            onClick={handleLoadMoreComments}
                            className="light-pink-pill min-h-[44px] px-5 py-2.5 rounded-xl bg-pink-50 dark:bg-pink-100 hover:bg-pink-100 !text-[#9D174D] border border-pink-200 text-xs font-bold flex items-center gap-2 cursor-pointer transition disabled:opacity-50"
                          >
                            {isLoadingMoreComments && <Loader2 className="w-4 h-4 animate-spin !text-[#9D174D]" />}
                            <span className="!text-[#9D174D]">
                              {isLoadingMoreComments ? 'Đang tải thêm...' : 'Xem thêm (20 bình luận cũ hơn)'}
                            </span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })()
              )}
            </div>
          )}

          {/* =========================================================================
              TAB 8: CÔNG CỤ NỘI BỘ (ẨN KHỎI KHÁCH VÀ ĐỘC GIẢ TRANG CHỦ)
             ========================================================================= */}
          {activeTab === 'tools' && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-pink-50 border border-pink-200 text-xs text-pink-900 leading-relaxed shadow-xs">
                <strong className="text-pink-700">Khu vực công cụ kỹ thuật dành riêng cho Admin:</strong> Các chức năng này đã được ẩn hoàn toàn khỏi người dùng và độc giả bên ngoài để bảo vệ tính bảo mật và trải nghiệm gọn gàng cho trang web.
              </div>

              {/* Cấu hình tỷ lệ nhuận bút */}
              <div className="p-5 sm:p-6 rounded-2xl bg-white border border-slate-200 shadow-xs space-y-4">
                <div className="flex items-center justify-between pb-3 border-b border-slate-100 flex-wrap gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600">
                      <Percent className="w-5 h-5" />
                    </div>
                    <div>
                      <h4 className="font-bold text-sm text-slate-900">
                        Cấu Hình Tỷ Lệ Nhuận Bút Tác Giả &amp; Editor
                      </h4>
                      <p className="text-xs text-slate-500">
                        Quy chuẩn hệ thống: Tác giả sáng tác 95% • Editor độc quyền 90% • Editor không độc quyền 70%
                      </p>
                    </div>
                  </div>
                  {configSaved && (
                    <span className="text-xs font-bold text-emerald-600 bg-emerald-50 border border-emerald-200 px-3 py-1 rounded-full flex items-center gap-1">
                      <Check className="w-3.5 h-3.5" />
                      Đã lưu cấu hình
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  {/* Tác giả */}
                  <div className="p-4 rounded-xl bg-pink-50/50 border border-pink-200 space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-slate-900">Tác Giả Sáng Tác:</label>
                      <span className="text-xs font-black text-pink-600 bg-white px-2 py-0.5 rounded border border-pink-200">
                        {authorRate}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min="50"
                      max="98"
                      value={authorRate}
                      onChange={(e) => setAuthorRate(Number(e.target.value))}
                      className="w-full accent-pink-600 cursor-pointer"
                    />
                    <p className="text-[11px] text-slate-500 leading-tight">
                      Tác giả viết truyện chính chủ (mặc định 95%). Nền tảng giữ {100 - authorRate}%.
                    </p>
                  </div>

                  {/* Editor Độc Quyền */}
                  <div className="p-4 rounded-xl bg-sky-50/50 border border-sky-200 space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-slate-900">Editor Độc Quyền:</label>
                      <span className="text-xs font-black text-sky-600 bg-white px-2 py-0.5 rounded border border-sky-200">
                        {exclusiveRate}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min="50"
                      max="95"
                      value={exclusiveRate}
                      onChange={(e) => setExclusiveRate(Number(e.target.value))}
                      className="w-full accent-sky-600 cursor-pointer"
                    />
                    <p className="text-[11px] text-slate-500 leading-tight">
                      Editor phát hành độc quyền tại Đạo Tâm (mặc định 90%). Nền tảng giữ {100 - exclusiveRate}%.
                    </p>
                  </div>

                  {/* Editor Thường (Không độc quyền) */}
                  <div className="p-4 rounded-xl bg-indigo-50/50 border border-indigo-200 space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-slate-900">Editor Không Độc Quyền:</label>
                      <span className="text-xs font-black text-indigo-600 bg-white px-2 py-0.5 rounded border border-indigo-200">
                        {editorRate}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min="50"
                      max="90"
                      value={editorRate}
                      onChange={(e) => setEditorRate(Number(e.target.value))}
                      className="w-full accent-indigo-600 cursor-pointer"
                    />
                    <p className="text-[11px] text-slate-500 leading-tight">
                      Editor đăng truyện không độc quyền (mặc định 70%). Nền tảng giữ {100 - editorRate}%.
                    </p>
                  </div>
                </div>

                <div className="flex justify-end pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (onUpdateRoyaltyConfig) {
                        onUpdateRoyaltyConfig({
                          authorRate,
                          editorRate,
                          exclusiveRate,
                        });
                      }
                      setConfigSaved(true);
                      setTimeout(() => setConfigSaved(false), 3000);
                    }}
                    className="px-5 py-2.5 rounded-xl bg-pink-600 hover:bg-pink-700 text-white font-bold text-xs shadow-xs cursor-pointer transition flex items-center gap-1.5"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    Lưu Cấu Hình Tỷ Lệ Nhuận Bút
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-5 sm:p-6 rounded-2xl bg-white border border-slate-200 shadow-xs space-y-3">
                  <div className="w-10 h-10 rounded-xl bg-pink-50 border border-pink-200 flex items-center justify-center text-pink-600">
                    <FileCode2 className="w-5 h-5" />
                  </div>
                  <h4 className="font-bold text-sm text-slate-900">Kiến Trúc Máy Chủ &amp; API Bảo Mật</h4>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Toàn bộ logic trừ Xu, kiểm tra quyền VIP, trả nội dung đã mã hóa và chia nhuận bút được chạy trên môi trường Server an toàn chống can thiệp.
                  </p>
                  {onOpenArchitecture && (
                    <button
                      onClick={() => {
                        onClose();
                        onOpenArchitecture();
                      }}
                      className="px-4 py-2 rounded-xl bg-pink-600 hover:bg-pink-700 text-white font-bold text-xs cursor-pointer shadow-xs transition"
                    >
                      Xem Hồ Sơ Kiến Trúc Hệ Thống
                    </button>
                  )}
                </div>

                <div className="p-5 sm:p-6 rounded-2xl bg-white border border-slate-200 shadow-xs space-y-3">
                  <div className="w-10 h-10 rounded-xl bg-pink-50 border border-pink-200 flex items-center justify-center text-pink-600">
                    <Layers className="w-5 h-5" />
                  </div>
                  <h4 className="font-bold text-sm text-slate-900">Âm Thanh MP3 Song Giọng &amp; DRM Bản Quyền</h4>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Hỗ trợ liên kết MP3 trực tiếp theo 2 giọng đọc Nam Minh &amp; Hằng Nga kết hợp Giọng Máy mượt mà trên mọi thiết bị.
                  </p>
                  {onOpenArchitecture && (
                    <button
                      onClick={() => {
                        onClose();
                        onOpenArchitecture();
                      }}
                      className="px-4 py-2 rounded-xl bg-pink-600 hover:bg-pink-700 text-white font-bold text-xs cursor-pointer shadow-xs transition"
                    >
                      Xem Ma Trận Bảo Mật DRM
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* =========================================================================
              9. QUẢN LÝ NGƯỜI DÙNG & KHÓA TÀI KHOẢN (PHÂN TRANG LIMIT 25 & STARTAFTER)
             ========================================================================= */}
          {activeTab === 'users' && (
            <div className="space-y-6 animate-in fade-in duration-200">
              
              {/* Tiêu đề & Thanh công cụ */}
              {/* Tiêu đề & Thanh công cụ */}
              <div className="flex flex-col gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full bg-pink-600" />
                      <h3 className="font-black text-lg text-slate-900 dark:text-slate-100">
                        Quản Lý Người Dùng &amp; Tài Khoản
                      </h3>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      Kiểm soát phân quyền độc giả, tác giả, editor và áp dụng chế tài khóa vĩnh viễn với tài khoản vi phạm.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                    {/* Nút thống kê nổi bật từ getCountFromServer */}
                    <button
                      type="button"
                      onClick={() => setUserFilterCategory((prev) => (prev === 'banned' ? 'all' : 'banned'))}
                      className={`px-3.5 py-1.5 rounded-xl text-xs font-extrabold transition cursor-pointer flex items-center gap-1.5 border ${
                        userFilterCategory === 'banned'
                          ? 'bg-rose-600 text-white border-rose-600 shadow-sm shadow-rose-600/30'
                          : 'bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800'
                      }`}
                      title="Bấm để lọc nhanh tất cả tài khoản bị khóa"
                    >
                      <Lock className="w-3.5 h-3.5" />
                      <span>Tài khoản bị khóa: {totalLockedUsersCount}</span>
                    </button>

                    {/* Ô tìm kiếm người dùng (nhấn Enter hoặc nút Tìm để truy vấn, không gọi Firebase theo từng phím gõ) */}
                    <div className="relative flex items-center gap-1.5">
                      <div className="relative">
                        <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                        <input
                          type="text"
                          placeholder="Nhập tiền tố Email rồi nhấn Enter..."
                          value={userSearchTerm}
                          onChange={(e) => setUserSearchTerm(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && userSearchTerm.trim()) {
                              e.preventDefault();
                              wasSearchingUsersRef.current = true;
                              runServerUserSearch(userSearchTerm);
                            }
                          }}
                          className="pl-9 pr-8 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-pink-500 min-w-[230px]"
                        />
                        {userSearchTerm && (
                          <button
                            type="button"
                            onClick={() => setUserSearchTerm('')}
                            className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                            title="Xóa tìm kiếm & về phân trang gốc"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      {userSearchTerm.trim() && (
                        <button
                          type="button"
                          disabled={isLoadingUsers}
                          onClick={() => {
                            wasSearchingUsersRef.current = true;
                            runServerUserSearch(userSearchTerm);
                          }}
                          className="px-3 py-1.5 rounded-xl bg-pink-600 hover:bg-pink-500 text-white text-xs font-bold transition cursor-pointer disabled:opacity-50"
                        >
                          Tìm
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={handleMergeDuplicateUsers}
                      disabled={isMergingUsers || isLoadingUsers}
                      className="px-3.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 dark:!text-slate-950 text-xs font-extrabold transition cursor-pointer flex items-center gap-1.5 shadow-xs disabled:opacity-50"
                      title="Quét toàn bộ người dùng trùng email, gộp Xu & truyện vào tài khoản chính và khóa tài khoản phụ"
                    >
                      {isMergingUsers ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Đang gộp...</span>
                        </>
                      ) : (
                        <>
                          <GitMerge className="w-3.5 h-3.5" />
                          <span>Đồng Bộ &amp; Gộp Tài Khoản</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (userSearchTerm.trim()) {
                          wasSearchingUsersRef.current = true;
                          runServerUserSearch(userSearchTerm);
                        } else {
                          loadUsersPage(0, null);
                        }
                      }}
                      disabled={isLoadingUsers}
                      className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition cursor-pointer flex items-center gap-1.5"
                      title="Làm mới danh sách"
                    >
                      {isLoadingUsers ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <span>Tải lại</span>}
                    </button>
                  </div>
                </div>

                {/* 1. BỘ LỌC PHÂN LOẠI NGƯỜI DÙNG (NGAY DƯỚI THANH TÌM KIẾM, HỖ TRỢ CUỘN NGANG TRÊN MOBILE) */}
                <div className="flex items-center gap-2 overflow-x-auto whitespace-nowrap py-1 scrollbar-none">
                  {[
                    { id: 'all', label: 'Tất cả' },
                    { id: 'admin', label: 'Admin' },
                    { id: 'author', label: 'Tác giả' },
                    { id: 'reader', label: 'Độc giả' },
                    { id: 'banned', label: 'Bị khóa' },
                  ].map((filterTab) => {
                    const isActive = userFilterCategory === filterTab.id;
                    const adminEmailsList = ['hoaamcac@gmail.com', 'meoyeutien22@gmail.com'];
                    const safeUsers = Array.isArray(usersList) ? usersList : [];
                    const badgeCount =
                      filterTab.id === 'all'
                        ? (safeUsers?.length || 0)
                        : filterTab.id === 'admin'
                        ? (safeUsers.filter((u) => adminEmailsList.some((adm) => adm.toLowerCase().trim() === u.email?.toLowerCase().trim()))?.length || 0)
                        : filterTab.id === 'author'
                        ? (safeUsers.filter((u) => u.role === 'author' || (u.role as string) === 'editor' || Boolean((u as any).isAuthor))?.length || 0)
                        : filterTab.id === 'reader'
                        ? (safeUsers.filter((u) => {
                            const isAdmin = adminEmailsList.some((adm) => adm.toLowerCase().trim() === u.email?.toLowerCase().trim());
                            const isAuthor = u.role === 'author' || (u.role as string) === 'editor' || Boolean((u as any).isAuthor);
                            return !isAdmin && !isAuthor;
                          })?.length || 0)
                        : Math.max(
                            totalLockedUsersCount,
                            safeUsers.filter((u) => Boolean(u.isBanned || u.isLocked || (u as any).status === 'Bị khóa' || (u as any).status === 'banned'))?.length || 0
                          );

                    return (
                      <button
                        key={filterTab.id}
                        type="button"
                        onClick={() => setUserFilterCategory(filterTab.id as any)}
                        className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 shrink-0 ${
                          isActive
                            ? 'bg-pink-600 text-white font-extrabold shadow-sm shadow-pink-600/30'
                            : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700'
                        }`}
                      >
                        <span>{filterTab.label}</span>
                        <span
                          className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold ${
                            isActive
                              ? 'bg-white/25 text-white'
                              : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {badgeCount}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Thông báo tối ưu hóa Quota Spark */}
              <div className="p-3.5 rounded-2xl bg-pink-50/70 dark:bg-slate-800/80 border border-pink-200/60 dark:border-slate-700 text-xs text-pink-900 dark:text-pink-300 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-pink-600 flex-shrink-0" />
                  <span>
                    {isSearchingUsersServer ? (
                      <>
                        <strong>Tìm kiếm máy chủ (Theo Email):</strong> Đang truy vấn trực tiếp trên cơ sở dữ liệu (giới hạn tối đa <strong>20</strong> kết quả mỗi lượt).
                      </>
                    ) : (
                      <>
                        <strong>Tối ưu tốc độ tải:</strong> Hệ thống tải mặc định 20 tài khoản mới nhất mỗi lượt và cho phép bấm &ldquo;Xem thêm&rdquo; khi cần.
                      </>
                    )}
                  </span>
                </div>
                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-white dark:bg-slate-900 border border-pink-200 dark:border-slate-700 text-pink-700 dark:text-pink-400">
                  {isSearchingUsersServer ? 'Tìm kiếm (Max 20)' : `Đã tải ${usersList?.length || 0} tài khoản`}
                </span>
              </div>

              {/* Banner cảnh báo lỗi màu vàng (BẮT BUỘC KHÔNG DÙNG MÀU ĐỎ) */}
              {userFeedbackMsg && (
                <div
                  className={`p-4 rounded-2xl shadow-sm text-xs font-semibold flex items-center justify-between gap-3 ${
                    userFeedbackMsg.type === 'warning_error'
                      ? 'bg-yellow-400 text-yellow-950 border-2 border-yellow-500 shadow-md font-bold'
                      : 'bg-emerald-50 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    {userFeedbackMsg.type === 'warning_error' ? (
                      <AlertTriangle className="w-5 h-5 text-yellow-950 flex-shrink-0" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                    )}
                    <span>{userFeedbackMsg.text}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setUserFeedbackMsg(null)}
                    className="p-1 hover:bg-black/10 rounded-lg transition cursor-pointer text-xs font-bold"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Bảng Danh Sách Người Dùng (Desktop: Table, Mobile: Card) */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden">
                {isLoadingUsers && (usersList?.length || 0) === 0 ? (
                  <div className="p-12 flex flex-col items-center justify-center space-y-3 text-slate-400">
                    <Loader2 className="w-8 h-8 animate-spin text-pink-600" />
                    <p className="text-xs font-medium">
                      {isSearchingUsersServer
                        ? 'Đang tìm kiếm người dùng trên hệ thống...'
                        : 'Đang tải danh sách người dùng từ hệ thống...'}
                    </p>
                  </div>
                ) : (usersList?.length || 0) === 0 ? (
                  <div className="p-12 text-center text-slate-400 dark:text-slate-500 space-y-2">
                    <Users className="w-10 h-10 mx-auto text-slate-300 dark:text-slate-600" />
                    <p className="text-sm font-bold text-slate-700 dark:text-slate-300">
                      {isSearchingUsersServer
                        ? 'Không tìm thấy tài khoản nào có email bắt đầu bằng từ khóa này'
                        : 'Chưa có người dùng nào trong cơ sở dữ liệu'}
                    </p>
                    <p className="text-xs">
                      {isSearchingUsersServer
                        ? 'Hãy kiểm tra lại tiền tố email (chữ thường) hoặc xóa ô tìm kiếm để quay lại danh sách phân trang.'
                        : 'Khi có thành viên đăng ký hoặc đăng nhập, thông tin sẽ tự động đồng bộ vào đây.'}
                    </p>
                  </div>
                ) : (() => {
                  const adminEmailsList = ['hoaamcac@gmail.com', 'meoyeutien22@gmail.com'];
                  const filteredUsersList = (usersList || []).filter((u) => {
                    // 1. Khi không ở chế độ tìm kiếm server-side, chỉ lọc theo danh mục (Admin/Author/Reader/Banned)
                    // Nếu đang ở chế độ server-side search, Firestore đã lọc theo tiền tố email rồi.

                    // 2. Logic Lọc:
                    // Admin: Chỉ hiển thị user có email là hoaamcac@gmail.com hoặc meoyeutien22@gmail.com
                    const isAdmin = Boolean(u.email && adminEmailsList.some((adm) => adm.toLowerCase().trim() === u.email?.toLowerCase().trim()));
                    // Tác giả: Hiển thị user có role là tác giả/editor (hoặc dựa trên cờ isAuthor)
                    const isAuthor = u.role === 'author' || (u.role as string) === 'editor' || Boolean((u as any).isAuthor);
                    // Độc giả: Hiển thị user có role là độc giả (người dùng bình thường)
                    const isReader = !isAdmin && !isAuthor;
                    // Bị khóa: Hiển thị các user có trạng thái isBanned == true (hoặc status là 'Bị khóa')
                    const isBanned = Boolean(u.isBanned === true || (u as any).status === 'Bị khóa' || (u as any).status === 'banned');

                    if (userFilterCategory === 'admin') return isAdmin;
                    if (userFilterCategory === 'author') return isAuthor;
                    if (userFilterCategory === 'reader') return isReader;
                    if (userFilterCategory === 'banned') return isBanned;
                    return true;
                  });

                  if ((filteredUsersList?.length || 0) === 0) {
                    return (
                      <div className="p-12 text-center text-slate-400 dark:text-slate-500 space-y-2">
                        <Users className="w-10 h-10 mx-auto text-slate-300 dark:text-slate-600" />
                        <p className="text-sm font-bold text-slate-700 dark:text-slate-300">Không tìm thấy người dùng nào phù hợp</p>
                        <p className="text-xs">Thử chuyển sang bộ lọc &quot;Tất cả&quot; hoặc xóa bớt ký tự tìm kiếm.</p>
                      </div>
                    );
                  }

                  return (
                    <div className="w-full overflow-x-auto whitespace-nowrap">
                      <table className="w-full min-w-[780px] text-left border-collapse">
                        <thead>
                          <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                            <th className="py-3 px-4">Thành Viên</th>
                            <th className="py-3 px-4">Email Liên Hệ</th>
                            <th className="py-3 px-4 text-center">Chức Danh (Role)</th>
                            <th className="py-3 px-4 text-center">Trạng Thái</th>
                            <th className="py-3 px-4 text-right">Số Xu</th>
                            <th className="py-3 px-4 text-right">Thao Tác Quản Trị</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                          {(filteredUsersList || []).map((targetUser) => {
                            const isBanned = Boolean(targetUser.isBanned || (targetUser as any).status === 'Bị khóa' || (targetUser as any).status === 'banned');
                            const isProcessing = processingBanUid === targetUser.id;
                            const isSelf = targetUser.id === user.id;

                            const isAdminRole = Boolean(targetUser.email && adminEmailsList.some((adm) => adm.toLowerCase().trim() === targetUser.email?.toLowerCase().trim()));
                            const roleText = 
                              isAdminRole || targetUser.role === 'admin'
                                ? 'Admin'
                                : targetUser.role === 'author'
                                ? 'Tác giả'
                                : (targetUser.role as string) === 'editor'
                                ? 'Tác giả - Editor'
                                : 'Độc giả';

                            const roleBadgeClass =
                              roleText === 'Admin'
                                ? 'bg-purple-100 text-purple-800 dark:bg-purple-900/50 dark:text-purple-300 border border-purple-200 dark:border-purple-700'
                                : targetUser.role === 'author'
                                ? 'light-yellow-notice bg-amber-100 text-amber-900 dark:bg-amber-100 dark:text-amber-900 border border-amber-300'
                                : (targetUser.role as string) === 'editor'
                                ? 'bg-blue-100 text-blue-800 dark:bg-blue-900/50 dark:text-blue-300 border border-blue-200 dark:border-blue-700'
                                : 'bg-amber-500/10 text-amber-500 dark:text-amber-400 border border-amber-400/40 badge-reader-yellow font-extrabold';

                            return (
                              <tr 
                                key={targetUser.id} 
                                className={`hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors ${
                                  isBanned ? 'bg-rose-50/30 dark:bg-rose-950/20' : ''
                                }`}
                              >
                                {/* Cột 1: Avatar bo tròn + Bút danh */}
                                <td className="py-3 px-4">
                                  <div className="flex items-center gap-3">
                                    <img
                                      src={targetUser.avatarUrl || `https://api.dicebear.com/7.x/bottts/svg?seed=${targetUser.id}`}
                                      alt={targetUser.displayName || 'Avatar'}
                                      className="w-10 h-10 rounded-full object-cover border border-slate-200 dark:border-slate-700 flex-shrink-0 bg-slate-100 dark:bg-slate-800"
                                      onError={(e) => {
                                        (e.currentTarget as HTMLImageElement).src = `https://api.dicebear.com/7.x/bottts/svg?seed=${targetUser.id}`;
                                      }}
                                    />
                                    <div className="min-w-0">
                                      <div className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                                        <span>{targetUser.displayName || 'Chưa đặt bút danh'}</span>
                                        {isSelf && (
                                          <span className="text-[10px] bg-pink-100 text-pink-700 dark:bg-pink-900/60 dark:text-pink-300 px-1.5 py-0.2 rounded font-extrabold">
                                            Bạn
                                          </span>
                                        )}
                                      </div>
                                      <div className="text-[11px] text-slate-400 font-mono">
                                        UID: {targetUser.id.slice(0, 12)}...
                                      </div>
                                    </div>
                                  </div>
                                </td>

                                {/* Cột 2: Email */}
                                <td className="py-3 px-4 font-mono text-slate-600 dark:text-slate-400">
                                  {targetUser.email || 'Không có email'}
                                </td>

                                {/* Cột 3: Role Badge */}
                                <td className="py-3 px-4 text-center">
                                  <span className={`inline-block px-2.5 py-1 rounded-full text-[11px] font-bold ${roleBadgeClass}`}>
                                    {roleText}
                                  </span>
                                </td>

                                {/* Cột 4: Status Badge */}
                                <td className="py-3 px-4 text-center">
                                  {isBanned ? (
                                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-300 dark:border-rose-800">
                                      <Lock className="w-3 h-3 text-rose-600 dark:text-rose-400" />
                                      <span>Bị khóa</span>
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800">
                                      <CheckCircle2 className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                                      <span>Hoạt động</span>
                                    </span>
                                  )}
                                </td>

                                {/* Cột 5: Số Xu hiện tại (đọc 100% từ xuBalance Firestore, fallback 0) */}
                                <td className="py-3 px-4 text-right">
                                  <span className="light-yellow-notice inline-flex items-center justify-end gap-1.5 px-2.5 py-1 rounded-lg bg-amber-100 dark:bg-amber-100 text-amber-900 dark:text-amber-900 border border-amber-300 font-black tabular-nums">
                                    <Coins className="w-3.5 h-3.5 text-amber-900 shrink-0" />
                                    <span>{(targetUser.xuBalance ?? 0).toLocaleString('vi-VN')} Xu</span>
                                  </span>
                                </td>

                                {/* Cột 6: Thao tác quản trị (Tặng Xu + Cấp Quyền Truyện + Khóa vĩnh viễn / Mở khóa) */}
                                <td className="py-3 px-4 text-right">
                                  <div className="inline-flex items-center justify-end gap-2 flex-wrap">
                                    <button
                                      type="button"
                                      onClick={() => handleOpenDonateModal(targetUser)}
                                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-xs shadow-xs shadow-emerald-500/20 transition cursor-pointer"
                                      title="Tặng Xu trực tiếp cho thành viên này"
                                    >
                                      <Gift className="w-3.5 h-3.5 shrink-0" />
                                      <span>Tặng Xu</span>
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() => handleOpenGrantStoryModal(targetUser)}
                                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-xs shadow-indigo-500/20 transition cursor-pointer"
                                      title="Cấp quyền đọc truyện / chương đền bù (không trừ/cộng Xu)"
                                    >
                                      <KeyRound className="w-3.5 h-3.5 shrink-0" />
                                      <span>Cấp Quyền Truyện</span>
                                    </button>

                                    {isSelf ? (
                                      <span className="text-[11px] text-slate-400 italic px-1">Tài khoản bạn</span>
                                    ) : isBanned ? (
                                      <button
                                        type="button"
                                        onClick={() => handleToggleBanUser(targetUser)}
                                        disabled={isProcessing}
                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-200 hover:bg-slate-300 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-600 font-bold text-xs transition cursor-pointer disabled:opacity-50"
                                        title="Khôi phục quyền đăng nhập & đăng truyện"
                                      >
                                        {isProcessing ? (
                                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                        ) : (
                                          <ShieldCheck className="w-3.5 h-3.5" />
                                        )}
                                        <span>Mở khóa</span>
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => handleToggleBanUser(targetUser)}
                                        disabled={isProcessing}
                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white dark:bg-rose-950/40 dark:hover:bg-rose-700 dark:text-rose-300 dark:hover:text-white border border-rose-200 dark:border-rose-800 font-bold text-xs transition cursor-pointer disabled:opacity-50"
                                        title="Chặn hoàn toàn quyền đăng truyện và đánh dấu tài khoản vi phạm"
                                      >
                                        {isProcessing ? (
                                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                        ) : (
                                          <UserX className="w-3.5 h-3.5" />
                                        )}
                                        <span>Khóa vĩnh viễn</span>
                                      </button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  );
                })()}

                {/* Thanh phân trang tối ưu Quota Spark (limit 20 & Xem thêm với startAfter) */}
                <div className="bg-slate-50 dark:bg-slate-800/80 border-t border-slate-200 dark:border-slate-800 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {isSearchingUsersServer ? (
                      <>
                        Tìm thấy <strong>{usersList?.length || 0}</strong> kết quả trên máy chủ (giới hạn tối đa 20)
                      </>
                    ) : (
                      <>
                        Đang hiển thị <strong>{usersList?.length || 0}</strong> người dùng
                      </>
                    )}
                  </div>

                  {isSearchingUsersServer ? (
                    <button
                      type="button"
                      onClick={() => setUserSearchTerm('')}
                      className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800 transition flex items-center gap-1 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>Xóa tìm kiếm &amp; về danh sách gốc</span>
                    </button>
                  ) : hasMoreUsers ? (
                    <button
                      type="button"
                      onClick={handleLoadMoreUsers}
                      disabled={isLoadingUsers || isLoadingMoreUsers}
                      className="light-pink-pill min-h-[40px] px-4 py-2 rounded-xl bg-pink-50 dark:bg-pink-100 hover:bg-pink-100 !text-[#9D174D] border border-pink-200 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition disabled:opacity-50"
                    >
                      {isLoadingMoreUsers && (
                        <Loader2 className="w-3.5 h-3.5 animate-spin !text-[#9D174D]" />
                      )}
                      <span className="!text-[#9D174D]">
                        {isLoadingMoreUsers ? 'Đang tải thêm...' : 'Xem thêm (20 người dùng tiếp)'}
                      </span>
                    </button>
                  ) : (
                    <span className="text-[11px] font-semibold text-slate-400">
                      Đã hiển thị hết danh sách người dùng
                    </span>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* 11. TAB LIVE CHAT HỖ TRỢ ĐỘC GIẢ (FIRESTORE) */}
          {activeTab === 'support_chat' && (
            <div className="h-[calc(100dvh-10.5rem)] md:h-[700px] lg:h-[750px] bg-white dark:bg-slate-900 rounded-2xl border border-pink-200 dark:border-pink-900/60 overflow-hidden shadow-sm flex flex-col">
              <AdminSupportChat
                currentUser={user}
                onMarkSessionRead={() => onSupportChatRead?.()}
                onSessionsLoaded={(unreadCount) => onSupportChatsSynced?.(unreadCount)}
              />
            </div>
          )}

          {/* 12. TAB THÔNG BÁO TOÀN TRANG (GLOBAL BANNER - CHỈ ADMIN ĐƯỢC CẤP PHÉP) */}
          {activeTab === 'global_banner' && (
            <div className="max-w-3xl space-y-5">
              {!isAuthorizedGlobalBannerAdmin ? (
                <div className="p-6 rounded-2xl bg-yellow-50 border border-amber-300 text-amber-950 space-y-2 shadow-xs">
                  <div className="flex items-center gap-2 font-black text-sm">
                    <Lock className="w-5 h-5 text-amber-700 shrink-0" />
                    <span>Quyền Truy Cập Bị Từ Chối</span>
                  </div>
                  <p className="text-xs leading-relaxed">
                    Chức năng <strong>12. Thông Báo Toàn Trang</strong> chỉ cho phép tài khoản đăng nhập bằng email <strong>hoaamcac@gmail.com</strong> hoặc <strong>meoyeutien22@gmail.com</strong> truy cập và thao tác.
                  </p>
                </div>
              ) : (
                <form onSubmit={handleSaveGlobalBanner} className="bg-white rounded-2xl border border-pink-100 shadow-xs p-5 sm:p-6 space-y-5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-yellow-100 border border-yellow-300 flex items-center justify-center text-amber-900 shrink-0">
                        <Megaphone className="w-5 h-5" />
                      </div>
                      <div>
                        <h3 className="text-sm sm:text-base font-black text-slate-900">
                          12. Thông Báo Toàn Trang (GlobalBanner)
                        </h3>
                        <p className="text-xs text-slate-500">
                          Lưu duy nhất tại document <code className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-mono">settings/global_banner</code> • Tối ưu 1 Write / lần lưu
                        </p>
                      </div>
                    </div>

                    {/* Nút Toggle Bật / Tắt */}
                    <button
                      type="button"
                      onClick={() => setBannerIsActive((prev) => !prev)}
                      role="switch"
                      aria-checked={bannerIsActive}
                      className={`inline-flex items-center gap-2.5 px-3.5 py-2 rounded-xl border text-xs font-bold transition cursor-pointer self-start sm:self-auto ${
                        bannerIsActive
                          ? 'bg-yellow-100 border-yellow-400 text-amber-950 shadow-2xs'
                          : 'bg-slate-100 border-slate-200 text-slate-600'
                      }`}
                    >
                      <span
                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                          bannerIsActive ? 'bg-amber-500' : 'bg-slate-300'
                        }`}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                            bannerIsActive ? 'translate-x-4.5' : 'translate-x-1'
                          }`}
                        />
                      </span>
                      <span>{bannerIsActive ? 'Đang BẬT hiển thị' : 'Đang TẮT (Ẩn hoàn toàn)'}</span>
                    </button>
                  </div>

                  {bannerFeedback && (
                    <div
                      className={`p-3.5 rounded-xl text-xs font-bold flex items-center gap-2 border ${
                        bannerFeedback.type === 'success'
                          ? 'bg-pink-50 border-pink-200 text-pink-800'
                          : 'bg-yellow-50 border-amber-300 text-amber-950'
                      }`}
                    >
                      {bannerFeedback.type === 'success' ? (
                        <CheckCircle2 className="w-4 h-4 text-pink-600 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                      )}
                      <span>{bannerFeedback.text}</span>
                    </div>
                  )}

                  {isLoadingBanner ? (
                    <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-500">
                      <Loader2 className="w-4 h-4 animate-spin text-pink-600" />
                      <span>Đang tải cấu hình Thông Báo Toàn Trang...</span>
                    </div>
                  ) : (
                    <>
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <label htmlFor="global-banner-textarea" className="text-xs font-bold text-slate-700">
                            Nội dung thông báo hiển thị ngay trên Thanh Tìm Kiếm Trang Chủ:
                          </label>
                          <span className="text-[11px] font-medium text-slate-400">
                            {bannerMessage?.length || 0}/2000 ký tự
                          </span>
                        </div>
                        <textarea
                          id="global-banner-textarea"
                          rows={4}
                          maxLength={2000}
                          value={bannerMessage}
                          onChange={(e) => setBannerMessage(e.target.value)}
                          placeholder="Ví dụ: Bảo trì hệ thống audio từ 02:00 - 02:30 sáng. Chúc quý độc giả đọc truyện vui vẻ tại Đạo Tâm!"
                          className="w-full rounded-xl bg-slate-50 border border-slate-300 px-3.5 py-2.5 text-xs sm:text-sm text-slate-900 placeholder-slate-400 focus:bg-white focus:border-pink-500 focus:outline-none transition leading-relaxed"
                        />
                      </div>

                      {/* Xem trước giao diện nền vàng trên Trang Chủ */}
                      <div className="space-y-1.5">
                        <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">
                          Xem trước hiển thị thực tế trên Trang Chủ:
                        </span>
                        {bannerIsActive && bannerMessage.trim() ? (
                          <div className="w-full rounded-2xl bg-gradient-to-r from-yellow-100 via-amber-100 to-yellow-100 border border-yellow-400/90 px-3.5 py-2.5 sm:px-5 sm:py-3.5 shadow-2xs">
                            <div className="flex items-start sm:items-center gap-2.5 sm:gap-3">
                              <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-yellow-400 text-amber-950 flex items-center justify-center shrink-0">
                                <Megaphone className="w-4 h-4" />
                              </div>
                              <p className="text-xs sm:text-sm font-bold text-amber-950 leading-relaxed whitespace-pre-line break-words">
                                {bannerMessage.trim()}
                              </p>
                            </div>
                          </div>
                        ) : (
                          <div className="p-3 rounded-xl bg-slate-50 border border-dashed border-slate-200 text-xs text-slate-500">
                            Banner đang ở trạng thái <strong>ẩn hoàn toàn</strong> (return null) do Toggle đang tắt hoặc chưa có nội dung.
                          </div>
                        )}
                      </div>

                      <div className="pt-2 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="text-[11px] text-slate-500">
                          {bannerUpdatedAt
                            ? `Cập nhật lần cuối: ${new Date(bannerUpdatedAt).toLocaleString('vi-VN')}`
                            : 'Chưa có mốc cập nhật trước đó'}
                        </div>

                        <button
                          type="submit"
                          disabled={isSavingBanner}
                          className="px-5 py-2.5 rounded-xl bg-pink-600 hover:bg-pink-700 text-white text-xs font-bold flex items-center justify-center gap-2 shadow-sm cursor-pointer disabled:opacity-50 transition"
                        >
                          {isSavingBanner ? (
                            <>
                              <Loader2 className="w-4 h-4 animate-spin" />
                              <span>Đang lưu...</span>
                            </>
                          ) : (
                            <>
                              <CheckCircle2 className="w-4 h-4" />
                              <span>Lưu Thông Báo Toàn Trang</span>
                            </>
                          )}
                        </button>
                      </div>
                    </>
                  )}
                </form>
              )}
            </div>
          )}

          </div>
        </main>

      </div>

      {/* Delete Confirmation Modal */}
      {confirmDeleteNovel && (
        <div className="fixed inset-0 z-60 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-rose-200 p-6 rounded-2xl max-w-sm w-full space-y-4 shadow-2xl">
            <h4 className="font-bold text-base text-rose-600 flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-rose-500" />
              Xác Nhận Xóa Truyện
            </h4>
            <p className="text-xs text-slate-700 leading-relaxed">
              Bạn có chắc chắn muốn xóa tác phẩm <strong>"{confirmDeleteNovel.title}"</strong> không? Hành động này không thể hoàn tác.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                onClick={() => setConfirmDeleteNovel(null)}
                className="px-3.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer transition"
              >
                Hủy
              </button>
              <button
                onClick={() => {
                  if (onDeleteNovel) onDeleteNovel(confirmDeleteNovel.id);
                  setConfirmDeleteNovel(null);
                }}
                className="px-4 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer transition"
              >
                Xóa Vĩnh Viễn
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TRANG THẨM ĐỊNH BẢN THẢO CHUYÊN BIỆT (FULL-SCREEN DEDICATED PAGE THAY VÌ POPUP) */}
      {previewSubmission && (
        <div className="fixed inset-0 z-70 bg-white flex flex-col overflow-hidden animate-in fade-in duration-150">
          {/* 1. Header Trang Thẩm Định: Nền trắng, viền mỏng, chữ đen, điểm nhấn hồng */}
          <div className="bg-white border-b border-slate-200 px-4 sm:px-8 py-3.5 flex items-center justify-between gap-4 shadow-2xs z-10 flex-shrink-0">
            {/* Nút quay lại & Tiêu đề bản thảo */}
            <div className="flex items-center gap-3 sm:gap-4 min-w-0">
              <button
                onClick={() => setPreviewSubmission(null)}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 hover:text-slate-900 text-xs font-bold transition cursor-pointer flex-shrink-0"
                title="Quay lại danh sách thẩm định"
              >
                <ArrowLeft className="w-4 h-4" />
                <span className="hidden sm:inline">Quay lại danh sách</span>
              </button>

              <div className="h-6 w-px bg-slate-200 hidden sm:block flex-shrink-0" />

              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-2.5 py-0.5 rounded-full bg-pink-100 text-pink-700 text-[11px] font-extrabold uppercase tracking-wide">
                    Thẩm Định Bản Thảo
                  </span>
                  <h2 className="text-sm sm:text-base font-black text-slate-900 truncate">
                    {previewSubmission.title}
                  </h2>
                </div>
                <div className="flex items-center gap-3 text-xs text-slate-500 mt-0.5 truncate">
                  <span>Tác giả: <strong className="text-pink-600 font-bold">{previewSubmission.author || 'Chưa cập nhật'}</strong></span>
                  <span>•</span>
                  <span>Người gửi: <strong className="text-slate-700 font-medium">{previewSubmission.submittedBy?.userName || previewSubmission.submittedBy?.userEmail || 'Thành viên'}</strong></span>
                  <span>•</span>
                  <span>Nhuận bút: <strong className="text-emerald-600 font-bold">{previewSubmission.royaltyRate || 95}%</strong></span>
                </div>
              </div>
            </div>

            {/* Các nút hành động duyệt / từ chối */}
            <div className="flex items-center gap-2 flex-shrink-0">
              {previewSubmission.status === 'pending' && (
                <>
                  <button
                    onClick={() => {
                      onRejectNovelSubmission(previewSubmission.id);
                      setPreviewSubmission(null);
                    }}
                    className="px-3.5 py-2 rounded-xl border border-rose-200 hover:bg-rose-50 text-rose-600 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <XCircle className="w-4 h-4" />
                    <span className="hidden sm:inline">Từ Chối</span>
                  </button>

                  <button
                    onClick={() => {
                      onApproveNovelSubmission(previewSubmission.id);
                      setPreviewSubmission(null);
                    }}
                    className="px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 active:scale-[0.99] text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Duyệt Bản Thảo Này</span>
                  </button>
                </>
              )}

              <button
                onClick={() => setPreviewSubmission(null)}
                className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
                title="Đóng trang"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* 2. Thanh Danh Sách Chương: Rộng rãi, đệm lề trên dưới đầy đủ để KHÔNG BỊ CẮT XÉN */}
          <div className="bg-pink-50/70 border-b border-pink-100 px-4 sm:px-8 py-3.5 flex items-center justify-between gap-4 flex-shrink-0">
            {/* Cụm các nút chương 1, chương 2, chương 3... RÕ RÀNG, ĐẸP MẮT */}
            <div className="flex items-center gap-2.5 overflow-x-auto py-1 px-1 scroll-smooth no-scrollbar flex-1">
              <span className="text-xs font-bold text-slate-600 whitespace-nowrap flex items-center gap-1 mr-1">
                <BookOpen className="w-3.5 h-3.5 text-pink-600" />
                <span>Các chương thẩm định:</span>
              </span>
              {(previewSubmission.chapters || []).map((ch: any, idx: number) => {
                const isSelected = previewChapterIndex === idx;
                const wordCount = ch.wordCount || (ch.content?.split(/\s+/).filter(Boolean)?.length || 0);
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setPreviewChapterIndex(idx)}
                    className={`px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer transition-all flex items-center gap-2 flex-shrink-0 shadow-2xs ${
                      isSelected
                        ? 'bg-pink-600 text-white shadow-md shadow-pink-500/25 ring-2 ring-pink-400'
                        : 'bg-white text-slate-700 hover:bg-pink-100/70 hover:text-pink-700 border border-slate-200'
                    }`}
                  >
                    <span>Chương {ch.number}</span>
                    <span className={`text-[10px] px-1.5 py-0.5 rounded-md font-semibold ${
                      isSelected ? 'bg-pink-700/70 text-white' : 'bg-slate-100 text-slate-500'
                    }`}>
                      {wordCount} từ
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Điều hướng nhanh chương trước / chương sau */}
            <div className="flex items-center gap-1.5 flex-shrink-0">
              <button
                type="button"
                disabled={previewChapterIndex === 0}
                onClick={() => setPreviewChapterIndex((prev) => Math.max(0, prev - 1))}
                className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-pink-50 text-slate-700 hover:text-pink-600 text-xs font-bold disabled:opacity-30 disabled:pointer-events-none transition flex items-center gap-1 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
                <span className="hidden md:inline">Chương trước</span>
              </button>
              <button
                type="button"
                disabled={previewChapterIndex >= (previewSubmission.chapters?.length || 1) - 1}
                onClick={() => setPreviewChapterIndex((prev) => Math.min((previewSubmission.chapters?.length || 1) - 1, prev + 1))}
                className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-pink-50 text-slate-700 hover:text-pink-600 text-xs font-bold disabled:opacity-30 disabled:pointer-events-none transition flex items-center gap-1 cursor-pointer"
              >
                <span className="hidden md:inline">Chương sau</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* 3. Nội Dung Trang Đọc Thẩm Định: Nền trắng, chữ đen, điểm xuyết hồng */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-8 bg-slate-100/70">
            <div className="max-w-4xl mx-auto bg-white rounded-3xl p-6 sm:p-12 border border-slate-200 shadow-sm space-y-6">
              
              {/* Thẻ thông tin tác phẩm */}
              <div className="p-4 sm:p-5 rounded-2xl bg-pink-50/50 border border-pink-100 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-pink-100/80 pb-2.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-bold text-slate-900">
                      Tác Phẩm: <span className="text-pink-600 font-extrabold">{previewSubmission.title}</span>
                    </span>
                    <span className="text-slate-300">•</span>
                    <span className="text-xs text-slate-700">
                      Tác giả: <strong className="text-pink-600 font-bold">{previewSubmission.author || 'Chưa cập nhật'}</strong>
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="px-2.5 py-0.5 rounded-lg bg-pink-100 text-pink-700 text-[11px] font-bold">
                      {previewSubmission.mainCategory === 'truyen-nam' ? 'Truyện Nam' : previewSubmission.mainCategory === 'truyen-nu' ? 'Truyện Nữ' : 'Đam Mỹ'}
                    </span>
                    {(previewSubmission.categories || []).map((cat, idx) => (
                      <span key={idx} className="px-2.5 py-0.5 rounded-lg bg-white border border-pink-200 text-pink-800 text-[11px] font-medium">
                        {cat}
                      </span>
                    ))}
                  </div>
                </div>

                <p className="text-xs sm:text-sm text-slate-700 leading-relaxed font-sans">
                  <strong className="text-pink-600 font-bold">Tóm tắt (Văn án): </strong>
                  {previewSubmission.description}
                </p>
              </div>

              {/* Tiêu đề chương đang xem */}
              <div className="border-b border-slate-100 pb-4">
                <div className="flex items-center justify-between text-xs text-slate-500 mb-1 font-sans">
                  <span>Chương {previewChapterIndex + 1} / {previewSubmission.chapters?.length || 1}</span>
                  <span className="text-pink-600 font-semibold">
                    ~{previewSubmission.chapters?.[previewChapterIndex]?.wordCount || previewSubmission.chapters?.[previewChapterIndex]?.content?.split(/\s+/).filter(Boolean)?.length || 0} từ
                  </span>
                </div>
                <h3 className="text-xl sm:text-2xl font-serif font-black text-pink-600 font-sans">
                  {previewSubmission.chapters?.[previewChapterIndex]?.title || `Chương ${previewChapterIndex + 1}`}
                </h3>
              </div>

              {/* Nội dung chương bản thảo - Nền trắng, chữ đen, font chữ trang nhã */}
              <div className="font-serif text-slate-900 text-base sm:text-lg leading-relaxed sm:leading-loose whitespace-pre-line tracking-wide select-text py-2">
                {previewSubmission.chapters?.[previewChapterIndex]?.content || 'Chưa có nội dung cho chương này.'}
              </div>

              {/* Phân trang dưới cuối bài đọc */}
              <div className="pt-8 border-t border-slate-100 flex items-center justify-between">
                <button
                  type="button"
                  disabled={previewChapterIndex === 0}
                  onClick={() => {
                    setPreviewChapterIndex((prev) => Math.max(0, prev - 1));
                  }}
                  className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold disabled:opacity-30 disabled:pointer-events-none transition flex items-center gap-1.5 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span>Chương trước</span>
                </button>

                <div className="text-xs text-slate-400 font-sans">
                  Đang xem chương {previewChapterIndex + 1} / {previewSubmission.chapters?.length || 1}
                </div>

                <button
                  type="button"
                  disabled={previewChapterIndex >= (previewSubmission.chapters?.length || 1) - 1}
                  onClick={() => {
                    setPreviewChapterIndex((prev) => Math.min((previewSubmission.chapters?.length || 1) - 1, prev + 1));
                  }}
                  className="px-4 py-2 rounded-xl bg-pink-600 hover:bg-pink-700 text-white text-xs font-bold disabled:opacity-30 disabled:pointer-events-none transition flex items-center gap-1.5 cursor-pointer shadow-xs"
                >
                  <span>Chương tiếp theo</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

            </div>
          </div>

          {/* 4. Thanh tác vụ cố định dưới đáy */}
          <div className="bg-white border-t border-slate-200 px-4 sm:px-8 py-3 flex items-center justify-between gap-4 shadow-lg z-10 flex-shrink-0">
            <button
              onClick={() => setPreviewSubmission(null)}
              className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer transition flex items-center gap-1.5"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Đóng trang thẩm định</span>
            </button>

            <div className="flex items-center gap-2">
              {previewSubmission.status === 'pending' && (
                <>
                  <button
                    onClick={() => {
                      onRejectNovelSubmission(previewSubmission.id);
                      setPreviewSubmission(null);
                    }}
                    className="px-4 py-2 rounded-xl border border-rose-200 hover:bg-rose-50 text-rose-600 text-xs font-bold flex items-center gap-1.5 cursor-pointer transition"
                  >
                    <XCircle className="w-4 h-4" />
                    <span>Từ Chối Bản Thảo</span>
                  </button>

                  <button
                    onClick={() => {
                      onApproveNovelSubmission(previewSubmission.id);
                      setPreviewSubmission(null);
                    }}
                    className="px-5 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-md shadow-emerald-600/20 cursor-pointer transition"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Duyệt Bản Thảo Này</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL ĐỐI SOÁT BILL CHUYỂN KHOẢN NGÂN HÀNG (TOÀN MÀN HÌNH TRÊN MOBILE)
         ========================================================================= */}
      {inspectingBillRequest && (
        <div
          className="fixed inset-0 z-80 bg-black/90 backdrop-blur-md flex items-center justify-center p-0 sm:p-5 animate-in fade-in duration-150"
          onClick={() => setInspectingBillRequest(null)}
        >
          <div
            className="w-full h-full sm:h-auto sm:max-w-5xl bg-white sm:rounded-3xl shadow-2xl border border-slate-200 overflow-hidden sm:max-h-[94vh] flex flex-col md:flex-row animate-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Cột trái: Hình ảnh bill chuyển khoản phóng to toàn màn hình */}
            <div className="flex-1 bg-slate-950 p-3 sm:p-6 flex flex-col items-center justify-center relative min-h-[42vh] md:min-h-[520px] overflow-auto">
              <div className="absolute top-3 left-3 bg-black/70 backdrop-blur-sm text-white text-[11px] font-bold px-3 py-1.5 rounded-full border border-white/20 flex items-center gap-1.5 z-10">
                <Camera className="w-3.5 h-3.5 text-pink-400" />
                <span>Ảnh Biên Lai Gốc</span>
              </div>

              <div className="absolute top-3 right-3 flex items-center gap-2 z-10">
                {inspectingBillRequest.billImageUrl && (
                  <button
                    type="button"
                    onClick={() => setIsBillZoomed((z) => !z)}
                    className="min-h-[44px] px-3 py-1.5 rounded-full bg-black/70 hover:bg-black/90 text-white border border-white/20 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    {isBillZoomed ? <ZoomOut className="w-4 h-4" /> : <ZoomIn className="w-4 h-4" />}
                    <span>{isBillZoomed ? 'Thu nhỏ' : 'Phóng to'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setInspectingBillRequest(null)}
                  className="md:hidden min-h-[44px] min-w-[44px] rounded-full bg-black/70 text-white border border-white/20 flex items-center justify-center cursor-pointer"
                  aria-label="Đóng xem bill"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {inspectingBillRequest.billImageUrl ? (
                <img
                  src={inspectingBillRequest.billImageUrl}
                  alt={`Biên lai của ${inspectingBillRequest.userEmail || inspectingBillRequest.userName}`}
                  onClick={() => setIsBillZoomed((z) => !z)}
                  className={`w-auto rounded-xl shadow-2xl border border-slate-800 cursor-zoom-in transition-transform duration-200 ${
                    isBillZoomed ? 'max-w-none scale-125 sm:scale-150 my-8' : 'max-h-[68vh] max-w-full object-contain'
                  }`}
                />
              ) : (
                <div className="text-center text-slate-400 p-8 space-y-2">
                  <AlertCircle className="w-12 h-12 text-amber-500 mx-auto" />
                  <p className="text-sm font-bold text-white">Độc giả chưa gửi ảnh biên lai</p>
                  <p className="text-xs text-slate-400">Vui lòng đối soát trực tiếp sao kê ngân hàng theo mã GD.</p>
                </div>
              )}
            </div>

            {/* Cột phải: Bảng thông tin đối soát chi tiết & Nút duyệt / từ chối */}
            <div className="w-full md:w-96 p-4 sm:p-6 bg-white flex flex-col justify-between border-t md:border-t-0 md:border-l border-slate-200 overflow-y-auto space-y-4">
              <div className="space-y-3.5">
                <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-xl bg-pink-50 border border-pink-200 flex items-center justify-center text-pink-600">
                      <ShieldCheck className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="font-extrabold text-sm sm:text-base text-slate-900">
                        Đối Soát Biên Lai
                      </h3>
                      <p className="text-[11px] text-slate-500">
                        Kiểm tra kỹ Gmail, số tiền &amp; mã GD
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setInspectingBillRequest(null)}
                    className="hidden md:flex min-h-[40px] min-w-[40px] items-center justify-center rounded-full hover:bg-slate-100 text-slate-400 hover:text-slate-800 transition cursor-pointer"
                    title="Đóng cửa sổ"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {/* Gmail nổi bật + Copy */}
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold text-slate-500 uppercase">Gmail người nạp</div>
                    <div className="text-xs sm:text-sm font-bold text-slate-900 break-all">
                      {inspectingBillRequest.userEmail || 'Chưa có Gmail'}
                    </div>
                  </div>
                  {inspectingBillRequest.userEmail && (
                    <button
                      type="button"
                      onClick={() => handleCopyEmail(inspectingBillRequest.id, inspectingBillRequest.userEmail)}
                      className="min-h-[38px] px-2.5 py-1.5 rounded-lg bg-white hover:bg-pink-50 text-pink-700 border border-pink-200 text-xs font-bold flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      {copiedEmailId === inspectingBillRequest.id ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>Copy</span>
                    </button>
                  )}
                </div>

                {/* Status Badge */}
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-slate-500 font-medium">Trạng thái:</span>
                  <div className="flex items-center gap-1.5">
                    {duplicateRequestIds.has(inspectingBillRequest.id) && (
                      <span className="text-[11px] font-extrabold px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-400">
                        Gửi trùng
                      </span>
                    )}
                    <span
                      className={`text-xs font-bold px-3 py-1 rounded-lg border ${
                        inspectingBillRequest.status === 'approved'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : inspectingBillRequest.status === 'rejected'
                          ? 'bg-rose-50 text-rose-700 border-rose-200'
                          : inspectingBillRequest.status === 'cancelled'
                          ? 'bg-slate-100 text-slate-600 border-slate-200'
                          : 'bg-amber-50 text-amber-800 border-amber-300'
                      }`}
                    >
                      {inspectingBillRequest.status === 'approved'
                        ? 'Đã duyệt'
                        : inspectingBillRequest.status === 'rejected'
                        ? 'Đã từ chối'
                        : inspectingBillRequest.status === 'cancelled'
                        ? 'Đã hủy'
                        : 'Chờ duyệt'}
                    </span>
                  </div>
                </div>

                {/* Thông tin đối chiếu */}
                <div className="p-3.5 rounded-2xl bg-pink-50/50 border border-pink-200 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-600 font-medium">Mã GD chuyển khoản:</span>
                    <div className="flex items-center gap-1.5">
                      <strong className="font-mono text-pink-700 bg-white border border-pink-200 px-2 py-0.5 rounded font-black">
                        {inspectingBillRequest.transferCode}
                      </strong>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(inspectingBillRequest.transferCode);
                          setCopiedCodeInModal(true);
                          setTimeout(() => setCopiedCodeInModal(false), 2000);
                        }}
                        className="p-1.5 rounded bg-white hover:bg-pink-100 text-pink-700 border border-pink-200 cursor-pointer transition"
                        title="Sao chép mã GD"
                      >
                        {copiedCodeInModal ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-slate-600 font-medium">Số tiền nạp:</span>
                    <strong className="text-emerald-700 font-extrabold text-sm tabular-nums">
                      {(inspectingBillRequest.amountVnd || 0).toLocaleString('vi-VN')} đ
                    </strong>
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-slate-600 font-medium">Xu được cộng:</span>
                    <strong className="text-pink-600 font-black text-sm tabular-nums">
                      +{(inspectingBillRequest.xuAmount || 0).toLocaleString('vi-VN')} Xu
                    </strong>
                  </div>

                  <div className="flex items-center justify-between pt-1.5 border-t border-pink-200/60">
                    <span className="text-slate-600 font-medium">Tên tài khoản:</span>
                    <span className="font-bold text-slate-900 truncate max-w-[180px]">
                      {inspectingBillRequest.userName}
                    </span>
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-slate-600 font-medium">Gửi lúc:</span>
                    <span className="text-xs font-semibold text-slate-700 tabular-nums">
                      {formatDateTimeDdMmYyyyHhMm(inspectingBillRequest.createdAt)}
                    </span>
                  </div>

                  {(inspectingBillRequest.processedAt || inspectingBillRequest.approvedAt || inspectingBillRequest.rejectedAt) && (
                    <div className="flex items-center justify-between">
                      <span className="text-slate-600 font-medium">Xử lý lúc:</span>
                      <span className="text-xs font-semibold text-slate-700 tabular-nums">
                        {formatDateTimeDdMmYyyyHhMm(
                          inspectingBillRequest.processedAt ||
                            inspectingBillRequest.approvedAt ||
                            inspectingBillRequest.rejectedAt
                        )}
                      </span>
                    </div>
                  )}

                  {inspectingBillRequest.processedBy && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-600 font-medium shrink-0">Admin xử lý:</span>
                      <span className="text-xs font-semibold text-slate-800 break-all text-right">
                        {inspectingBillRequest.processedBy}
                      </span>
                    </div>
                  )}

                  {(inspectingBillRequest.rejectReason || inspectingBillRequest.rejectionReason) && (
                    <div className="pt-1.5 border-t border-pink-200/60 text-rose-800">
                      <span className="font-bold">Lý do từ chối: </span>
                      <span>{inspectingBillRequest.rejectReason || inspectingBillRequest.rejectionReason}</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Action Buttons */}
              <div className="space-y-2.5 pt-3 border-t border-slate-100">
                {inspectingBillRequest.status === 'pending' && (
                  <>
                    <button
                      type="button"
                      disabled={!!processingRequestId}
                      onClick={() => {
                        const targetId = inspectingBillRequest.id;
                        setInspectingBillRequest(null);
                        handleApprove(targetId);
                      }}
                      className="w-full min-h-[44px] py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-md shadow-emerald-600/20 flex items-center justify-center gap-2 cursor-pointer transition active:scale-[0.98] disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Duyệt &amp; Cộng +{(inspectingBillRequest.xuAmount || 0).toLocaleString('vi-VN')} Xu</span>
                    </button>

                    <button
                      type="button"
                      disabled={!!processingRequestId}
                      onClick={() => {
                        const targetReq = inspectingBillRequest;
                        setInspectingBillRequest(null);
                        openRejectModal(targetReq);
                      }}
                      className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-xs border border-rose-200 flex items-center justify-center gap-1.5 cursor-pointer transition disabled:opacity-50"
                    >
                      <XCircle className="w-4 h-4" />
                      <span>Từ Chối Đơn Nạp Này</span>
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => setInspectingBillRequest(null)}
                  className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs border border-slate-200 cursor-pointer transition"
                >
                  Đóng Cửa Sổ
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal nhập lý do từ chối bill (không xóa dữ liệu, lưu vĩnh viễn lịch sử xử lý) */}
      {rejectingModalRequest && (
        <div
          className="fixed inset-0 z-[140] bg-black/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
          onClick={() => {
            if (!processingRequestId) setRejectingModalRequest(null);
          }}
        >
          <div
            className="w-full max-w-md bg-white rounded-2xl border border-rose-200 shadow-2xl overflow-hidden animate-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 sm:px-5 py-3.5 bg-rose-50 border-b border-rose-200 flex items-center justify-between">
              <div className="flex items-center gap-2 min-w-0">
                <XCircle className="w-5 h-5 text-rose-600 shrink-0" />
                <div className="min-w-0">
                  <h3 className="text-sm font-black text-slate-900 truncate">Từ chối đơn nạp xu</h3>
                  <p className="text-[11px] text-slate-600 truncate">
                    {rejectingModalRequest.userEmail || rejectingModalRequest.userName} •{' '}
                    {(rejectingModalRequest.amountVnd || 0).toLocaleString('vi-VN')}đ
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={!!processingRequestId}
                onClick={() => setRejectingModalRequest(null)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmReject} className="p-4 sm:p-5 space-y-3.5">
              <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-1">
                <div>
                  Mã GD: <strong className="font-mono text-pink-700">{rejectingModalRequest.transferCode}</strong>
                </div>
                <div>
                  Đơn này sẽ được lưu vĩnh viễn ở trạng thái <strong className="text-rose-700">Đã từ chối</strong> (không bị xóa).
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-800">Lý do từ chối (gửi tới độc giả)</label>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    'Chưa nhận được tiền trên sao kê MBBank',
                    'Sai nội dung / mã giao dịch',
                    'Số tiền chuyển không khớp',
                    'Ảnh bill bị mờ hoặc không hợp lệ',
                  ].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setRejectReasonInput(preset)}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-rose-50 text-slate-700 hover:text-rose-700 border border-slate-200 text-[11px] font-semibold cursor-pointer transition"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                <textarea
                  value={rejectReasonInput}
                  onChange={(e) => setRejectReasonInput(e.target.value)}
                  rows={3}
                  placeholder="Nhập lý do từ chối chi tiết..."
                  className="w-full p-3 rounded-xl border border-slate-300 bg-white text-xs text-slate-900 focus:outline-none focus:border-rose-500"
                />
              </div>

              <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={!!processingRequestId}
                  onClick={() => setRejectingModalRequest(null)}
                  className="w-full sm:w-auto min-h-[44px] px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={!!processingRequestId}
                  className="w-full sm:w-auto min-h-[44px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {processingRequestId === rejectingModalRequest.id ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Đang từ chối...</span>
                    </>
                  ) : (
                    <>
                      <XCircle className="w-4 h-4" />
                      <span>Xác nhận từ chối</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Tặng Xu (Donate Coins) dành cho Quản trị viên */}
      {donateTargetUser && (
        <div
          className="fixed inset-0 z-[10002] bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => {
            if (!isDonatingCoins) setDonateTargetUser(null);
          }}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-2xl border border-emerald-200 dark:border-emerald-900/70 shadow-2xl w-full max-w-sm overflow-hidden animate-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-gradient-to-r from-emerald-500 to-teal-600 text-white flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Gift className="w-5 h-5 shrink-0" />
                <h3 className="font-black text-sm">Tặng Xu Cho Thành Viên</h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!isDonatingCoins) setDonateTargetUser(null);
                }}
                disabled={isDonatingCoins}
                className="p-1 rounded-lg hover:bg-white/20 text-white transition cursor-pointer disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmDonateCoins} className="p-5 space-y-4">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-slate-900 dark:text-slate-100 truncate">
                    {donateTargetUser.displayName || 'Chưa đặt bút danh'}
                  </p>
                  <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                    {donateTargetUser.email || donateTargetUser.id}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <span className="block text-[10px] text-slate-400 font-bold uppercase">Hiện có</span>
                  <span className="text-xs font-black text-amber-600 dark:text-amber-400 tabular-nums">
                    {(donateTargetUser.xuBalance || 0).toLocaleString('vi-VN')} Xu
                  </span>
                </div>
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                  Số lượng Xu muốn tặng
                </label>
                <div className="relative">
                  <Coins className="w-4 h-4 text-amber-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="number"
                    min={1}
                    step={1}
                    required
                    value={donateAmountInput}
                    onChange={(e) => setDonateAmountInput(e.target.value)}
                    placeholder="Nhập số lượng Xu (VD: 500)"
                    disabled={isDonatingCoins}
                    className="w-full pl-9 pr-12 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-black text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-extrabold text-slate-400">
                    Xu
                  </span>
                </div>

                <div className="grid grid-cols-4 gap-1.5 pt-1">
                  {[100, 500, 1000, 5000].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      disabled={isDonatingCoins}
                      onClick={() => setDonateAmountInput(String(preset))}
                      className={`py-1.5 rounded-lg text-[11px] font-extrabold border transition cursor-pointer ${
                        donateAmountInput === String(preset)
                          ? 'bg-emerald-500 text-white border-emerald-600'
                          : 'bg-slate-100 hover:bg-emerald-50 dark:bg-slate-800 dark:hover:bg-emerald-950/40 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      +{preset.toLocaleString('vi-VN')}
                    </button>
                  ))}
                </div>
              </div>

              {donateModalError && (
                <div className="light-yellow-notice p-2.5 rounded-xl bg-amber-100 dark:bg-amber-100 border border-amber-300 text-amber-900 dark:text-amber-900 text-xs font-semibold">
                  {donateModalError}
                </div>
              )}

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={isDonatingCoins}
                  onClick={() => setDonateTargetUser(null)}
                  className="flex-1 py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-bold text-xs transition cursor-pointer disabled:opacity-50"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={isDonatingCoins}
                  className="flex-1 py-2.5 px-3 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-black text-xs shadow-md shadow-emerald-500/25 flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-50"
                >
                  {isDonatingCoins ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Đang tặng...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Xác nhận tặng</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Cấp Quyền Truyện (Đền bù) dành cho Quản trị viên - KHÔNG đụng chạm xuBalance */}
      {grantTargetUser && (
        <div
          className="fixed inset-0 z-[10002] bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => {
            if (!isGrantingStory) setGrantTargetUser(null);
          }}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-2xl border border-indigo-200 dark:border-indigo-900/70 shadow-2xl w-full max-w-md overflow-hidden animate-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-gradient-to-r from-indigo-600 to-violet-600 text-white flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <KeyRound className="w-5 h-5 shrink-0" />
                <h3 className="font-black text-sm">Cấp Quyền Truyện / Chương (Đền Bù)</h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!isGrantingStory) setGrantTargetUser(null);
                }}
                disabled={isGrantingStory}
                className="p-1 rounded-lg hover:bg-white/20 text-white transition cursor-pointer disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmGrantStory} className="p-5 space-y-4">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-slate-900 dark:text-slate-100 truncate">
                    {grantTargetUser.displayName || 'Chưa đặt bút danh'}
                  </p>
                  <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                    {grantTargetUser.email || grantTargetUser.id}
                  </p>
                </div>
                <span className="text-[10px] font-bold px-2 py-1 rounded-lg bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 shrink-0">
                  Giữ nguyên Xu
                </span>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                  ID Truyện (bắt buộc nếu cấp trọn bộ hoặc theo bộ truyện)
                </label>
                <input
                  type="text"
                  list="admin-grant-novel-ids"
                  value={grantNovelIdInput}
                  onChange={(e) => setGrantNovelIdInput(e.target.value)}
                  placeholder="Nhập ID Truyện (VD: novel-123)"
                  disabled={isGrantingStory}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <datalist id="admin-grant-novel-ids">
                  {(safeNovels || []).map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.title}
                    </option>
                  ))}
                </datalist>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                  ID Chương (tùy chọn — bỏ trống để cấp trọn bộ truyện)
                </label>
                <input
                  type="text"
                  value={grantChapterIdInput}
                  onChange={(e) => setGrantChapterIdInput(e.target.value)}
                  placeholder="VD: c5 hoặc ch-1, ch-2 (ngăn cách bằng dấu phẩy)"
                  disabled={isGrantingStory}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Hệ thống cập nhật trực tiếp danh sách chương đã mở khóa trên cơ sở dữ liệu và không ảnh hưởng tới số dư Xu.
                </p>
              </div>

              {grantModalError && (
                <div className="light-yellow-notice p-2.5 rounded-xl bg-amber-100 dark:bg-amber-100 border border-amber-300 text-amber-900 dark:text-amber-900 text-xs font-semibold">
                  {grantModalError}
                </div>
              )}

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={isGrantingStory}
                  onClick={() => setGrantTargetUser(null)}
                  className="flex-1 py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-bold text-xs transition cursor-pointer disabled:opacity-50"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={isGrantingStory}
                  className="flex-1 py-2.5 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-black text-xs shadow-md shadow-indigo-500/25 flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-50"
                >
                  {isGrantingStory ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Đang cấp quyền...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Xác nhận cấp quyền</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {mp3ManagingNovel && (
        <AdminNovelMp3DrawerModal
          novel={mp3ManagingNovel}
          onClose={() => setMp3ManagingNovel(null)}
          onChapterAudioUpdated={(novelId, updatedChapter) => {
            setMp3ManagingNovel((prev) => {
              if (!prev || prev.id !== novelId) return prev;
              const nextChaps = Array.isArray(prev.chapters)
                ? prev.chapters.map((c) =>
                    c.id === updatedChapter.id || Number(c.number) === Number(updatedChapter.number)
                      ? {
                          ...c,
                          audioUrl: updatedChapter.audioUrl,
                          audioUrlMale: updatedChapter.audioUrlMale,
                          audioUrlFemale: updatedChapter.audioUrlFemale,
                        }
                      : c
                  )
                : prev.chapters;
              return { ...prev, chapters: nextChaps };
            });
            invalidateMp3DownloadChaptersCache(novelId);
            onChapterAudioUpdated?.(novelId, updatedChapter);
          }}
          onBatchChaptersAudioUpdated={(novelId, updatedChapters) => {
            const byId = new Map<string, Chapter>();
            const byNumber = new Map<number, Chapter>();
            for (const ch of updatedChapters) {
              if (ch.id) byId.set(ch.id, ch);
              if (Number(ch.number) > 0) byNumber.set(Number(ch.number), ch);
            }
            setMp3ManagingNovel((prev) => {
              if (!prev || prev.id !== novelId) return prev;
              const nextChaps = Array.isArray(prev.chapters)
                ? prev.chapters.map((c) => {
                    const matched = byId.get(c.id) || byNumber.get(Number(c.number));
                    if (!matched) return c;
                    return {
                      ...c,
                      audioUrl: matched.audioUrl,
                      audioUrlMale: matched.audioUrlMale,
                      audioUrlFemale: matched.audioUrlFemale,
                    };
                  })
                : prev.chapters;
              return { ...prev, chapters: nextChaps };
            });
            invalidateMp3DownloadChaptersCache(novelId);
            onBatchChaptersAudioUpdated?.(novelId, updatedChapters);
          }}
          onNovelMp3CountsSynced={(novelId, counts) => {
            setMp3ManagingNovel((prev) => {
              if (!prev || prev.id !== novelId) return prev;
              return {
                ...prev,
                mp3NamMinhCount: counts.mp3NamMinhCount,
                mp3HangNgaCount: counts.mp3HangNgaCount,
                hasMaleAudio: counts.hasMaleAudio,
                hasFemaleAudio: counts.hasFemaleAudio,
                hasAudio: counts.hasAudio,
              };
            });
            onNovelMp3CountsSynced?.(novelId, counts);
          }}
        />
      )}

      {mp3DownloadingNovel && (
        <AdminMp3DownloadModal
          novel={mp3DownloadingNovel}
          onClose={() => setMp3DownloadingNovel(null)}
        />
      )}

      {txtDownloadingNovel && (
        <AdminTxtDownloadModal
          novel={txtDownloadingNovel}
          onClose={() => setTxtDownloadingNovel(null)}
        />
      )}

      {/* Modal quản lý Audio / Video YouTube & Khóa VIP cho Truyện Ngắn */}
      {youtubeManagingNovel && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center p-3 sm:p-4 bg-slate-950/60 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-rose-50/70">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-rose-600 text-white flex items-center justify-center shrink-0">
                  <Youtube className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-black text-slate-900 truncate">
                    Audio / Video YouTube (Truyện Ngắn)
                  </h3>
                  <p className="text-[11px] text-slate-600 truncate">
                    {youtubeManagingNovel.title}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setYoutubeManagingNovel(null)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                aria-label="Đóng"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveYoutubeSettings} className="p-4 sm:p-5 space-y-4">
              {youtubeFormError && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs font-semibold flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>{youtubeFormError}</span>
                </div>
              )}

              <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
                <div>
                  <span className="text-xs font-bold text-slate-900 block">
                    Phân loại là Truyện Ngắn
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Đánh dấu truyện ngắn / đoản văn (tùy chọn độc lập với danh sách tập YouTube)
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={youtubeIsShortStoryInput}
                  onChange={(e) => setYoutubeIsShortStoryInput(e.target.checked)}
                  className="w-5 h-5 accent-pink-600 rounded cursor-pointer shrink-0"
                />
              </label>

              <YouTubeEpisodesEditor
                episodes={youtubeEpisodesDraft}
                onChange={setYoutubeEpisodesDraft}
                isYoutubeVipLocked={youtubeVipLockedInput}
                onChangeVipLocked={setYoutubeVipLockedInput}
              />

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setYoutubeManagingNovel(null)}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={isSavingYoutubeSettings}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-pink-600 hover:bg-pink-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {isSavingYoutubeSettings ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Đang lưu...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Lưu cài đặt YouTube</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {publishNowConfirmNovel && (
        <div className="fixed inset-0 z-[140] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 sm:p-6 shadow-2xl border border-emerald-200 space-y-4">
            <h4 className="font-black text-slate-900 text-sm sm:text-base flex items-center gap-2">
              <Send className="w-5 h-5 text-emerald-600 flex-shrink-0" />
              Xác Nhận Đăng Ngay
            </h4>
            <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
              Đăng ngay bộ truyện <strong>&ldquo;{publishNowConfirmNovel.title}&rdquo;</strong> và gỡ lịch hẹn của toàn bộ{' '}
              <strong>
                {Math.max(
                  Array.isArray(publishNowConfirmNovel.chapters) ? publishNowConfirmNovel.chapters.length : 0,
                  Number(publishNowConfirmNovel.totalChapters || 0)
                )}{' '}
                chương
              </strong>{' '}
              để hiển thị lên Trang chủ?
            </p>
            <p className="text-[11px] text-slate-500">
              Nội dung chương, giá Xu/VIP và toàn bộ link MP3 (Nam Minh / Hằng Nga) sẽ được giữ nguyên 100%.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={Boolean(publishingNowNovelId)}
                onClick={() => setPublishNowConfirmNovel(null)}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer transition disabled:opacity-50"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={Boolean(publishingNowNovelId)}
                onClick={handleConfirmPublishNovelNow}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold cursor-pointer transition flex items-center gap-1.5 shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {publishingNowNovelId ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Đang xuất bản...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Xác nhận Đăng ngay</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};
