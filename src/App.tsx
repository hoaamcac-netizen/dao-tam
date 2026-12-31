import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { 
  Novel, 
  Chapter, 
  ReaderSettings, 
  ReadingProgress, 
  UserProfile, 
  TopUpRequest, 
  MainCategory, 
  NovelSubmission,
  SubmissionChapterDraft,
  GenreItem,
  UserRole,
  WithdrawalRequest,
  NovelReport,
  PurchaseHistoryItem,
  UserNotification,
  ChatTargetUser
} from './types';
import { FloatingChatWidget } from './components/FloatingChatWidget';
import { ClientLiveChat } from './components/ClientLiveChat';
import { AdminMessagesModal } from './components/AdminMessagesModal';
import { fetchUnreadMessageCount } from './services/chatService';
import { getStoredGenres, saveGenres, createGenreItem, INITIAL_HOT_GENRES } from './data/genres';
import {
  formatXu,
  calculateChapterVip,
  filterOutDummyChapters,
  isDummyChapter,
  removeVietnameseTones,
  normalizeStoryId,
  getChapterAudioUrl,
  getNovelLatestPublishAt,
  isChapterVisibleToReader,
  isChapterScheduledPending,
  computeNovelChapterScheduleSummary,
  isNovelPubliclyVisible,
  isNovelScheduledInFuture,
  getNovelEffectiveSortTime,
  isUserOwnerOrAdmin,
  getChapterPublishAt,
  computeChapterAudioCounts,
  doesNovelBelongToUser,
  getNovelUploaderName,
} from './utils/rulesAndVoices';
import { Header } from './components/Header';
import { NovelCard } from './components/NovelCard';
import { NovelDetail } from './components/NovelDetail';
import { ChapterReader } from './components/ChapterReader';
import { AccountModal } from './components/AccountModal';
import { TopUpModal } from './components/TopUpModal';
import { VipPurchaseModal } from './components/VipPurchaseModal';
import { AdminDashboardModal } from './components/AdminDashboardModal';
import { ArchitectureGuideModal } from './components/ArchitectureGuideModal';
import { SubmitNovelModal } from './components/SubmitNovelModal';
import { Top10HotSidebar } from './components/Top10HotSidebar';
import { DaoTamLogo } from './components/DaoTamLogo';
import { VipPolicyModal } from './components/VipPolicyModal';
import { ReaderGuideModal, type GuideTopicId } from './components/ReaderGuideModal';
import { EditNovelModal } from './components/EditNovelModal';
import { DailyRewardModal } from './components/DailyRewardModal';
import { NominateNovelModal } from './components/NominateNovelModal';
import { TopNominatedSection } from './components/TopNominatedSection';
import { GlobalBanner } from './components/GlobalBanner';
import { AuthorDashboardModal } from './components/AuthorDashboardModal';
import { EditProfileModal } from './components/EditProfileModal';
import { RegisterCreatorModal } from './components/RegisterCreatorModal';
import { ReportNovelModal } from './components/ReportNovelModal';
import { CreatorProfile, CreatorProfileData } from './components/CreatorProfile';
import { DonateModal } from './components/DonateModal';
import { AuthModal } from './components/AuthModal';
import { MyNovelsModal } from './components/MyNovelsModal';
import { AuthorStatsModal } from './components/AuthorStatsModal';
import { ChangePasswordModal } from './components/ChangePasswordModal';
import { InterestedNovelsModal } from './components/InterestedNovelsModal';
import { FollowingNovelsModal } from './components/FollowingNovelsModal';
import { ReadingHistoryModal } from './components/ReadingHistoryModal';
import { SavedNovelsModal } from './components/SavedNovelsModal';
import { UserInfoModal } from './components/UserInfoModal';
import { WithdrawModal } from './components/WithdrawModal';
import { BatchUploadChaptersPage } from './components/BatchUploadChaptersPage';
import { PublishChapterPage } from './components/PublishChapterPage';
import { PWAInstallPrompt } from './components/PWAInstallPrompt';
import { InAppBrowserBanner } from './components/InAppBrowserBanner';
import { SearchBar } from './components/SearchBar';
import { ContinueReadingBanner } from './components/ContinueReadingBanner';
import { EdgeTTSFloatingAudioBar } from './components/EdgeTTSFloatingAudioBar';
import { UserPurchasedNovelsPage } from './components/UserPurchasedNovelsPage';
import { AuthorChapterListPage } from './components/AuthorChapterListPage';
import { AuthorEditChapterPage } from './components/AuthorEditChapterPage';
import { NovelYouTubePage } from './components/NovelYouTubePage';
import { unlockVipItemOnServer } from './services/vipSecurityService';
import { 
  loginWithGoogle, 
  logoutUser, 
  syncUserProfile, 
  updateUserState, 
  fetchNovelsFromFirestore, 
  fetchNovelBySlugOrId,
  saveNovelToFirestore,
  fetchShortStoriesFromFirestore,
  saveNovelWithInitialChaptersBatch,
  saveBatchChaptersToFirestore,
  deleteNovelFromFirestore, 
  toggleHideNovelInFirestore,
  createTopUpRequestInFirestore,
  fetchTopUpRequestsFromFirestore,
  updateTopUpRequestStatusInFirestore,
  approveTopUpTransactionInFirestore,
  rejectTopUpTransactionInFirestore,
  updateTopUpBillImageInFirestore,
  submitNovelSubmissionToFirestore,
  fetchNovelSubmissionsFromFirestore,
  updateNovelSubmissionStatusInFirestore,
  deleteNovelSubmissionFromFirestore,
  submitApplicationToFirestore,
  fetchCreatorApplicationsFromFirestore,
  createWithdrawalRequestInFirestore,
  fetchWithdrawalRequestsFromFirestore,
  updateWithdrawalRequestStatusInFirestore,
  approveWithdrawalAndNotifyAuthor,
  notifyAdminsOfWithdrawalRequest,
  submitNovelReportToFirestore,
  fetchNovelReportsFromFirestore,
  updateNovelReportStatusInFirestore,
  fetchUserProfileById,
  fetchCreatorByDisplayName,
  followCreatorInFirestore,
  fetchCategoriesFromFirestore,
  fetchStoriesFromFirestore,
  creditUserXuAndNotify,
  notifyFollowersOfNewNovel,
  fetchChaptersForNovel,
  fetchSingleChapterMetadata,
  invalidateChapterPageCacheForNovel,
  fetchAdminPendingCountsFromServer,
  addSingleChapterToFirestore,
  updateNovelMetadataInFirestore,
  incrementNovelInteractionStatsInFirestore,
  upgradeAuthorAndSendNotification,
  rejectNovelSubmissionAndNotify,
  processDonationInFirestore,
  creditAuthorRoyaltyAndNotify,
  incrementNovelRealViewsInFirestore,
  scheduleReadingHistorySyncToFirestore,
  updateUserProfileInFirestore,
  markNotificationsCollectionAsRead,
  resetUserUnreadNotifCount,
  purchaseVipItemWithTransaction,
  createWithdrawalWithTransaction,
  refundRejectedWithdrawalWithTransaction,
  readLocalSavedNovelsFromStorage,
  saveLocalSavedStoryIds,
  invalidateUserOwnedNovelsCache,
  invalidateAllNovelAndChapterMemoryCaches
} from './firebase/services';
import { auth, db, checkIsAdmin } from './firebase/config';
import { doc, getDoc } from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import { 
  FileCode2, 
  Sparkles, 
  BookOpen, 
  CheckCircle2, 
  Clock, 
  Bookmark, 
  Flame, 
  Coins, 
  ShieldCheck, 
  Layers, 
  BookPlus, 
  UserCheck,
  Tag,
  AlertCircle,
  AlertTriangle,
  Search,
  ChevronLeft,
  ChevronRight,
  X
} from 'lucide-react';
import { AuthProvider, useAuth, GUEST_USER } from './contexts/AuthContext';
import { AudioProvider, useAudio } from './contexts/AudioContext';
import {
  safeSetItem,
  safeGetItem,
  safeRemoveItem,
  safeSessionGetItem,
  safeSessionSetItem,
  safeJsonParse,
  saveNovelsToStorage,
  getCachedNovelsIfFresh,
  isGenresCacheFresh,
  markGenresCacheFresh,
  syncChapterAudioInStorageCache,
  makeChapterCacheKey,
  makeChapterCacheTsKey,
  clearNovelsStorageCache,
  consumeReloadCacheReset,
  clearAdminPendingCountsCache,
  readFreshAdminPendingCountsCache,
  writeAdminPendingCountsCache,
} from './utils/safeStorage';
import { 
  checkHasActiveBanNotice, 
  clearLocalBanFlags, 
  BAN_MESSAGE 
} from './services/antiCrawlerRateLimiter';

function DaoTamApp() {
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      const saved = safeGetItem('daotam_theme');
      if (saved === 'dark' || saved === 'light') return saved;
    } catch (e) {}
    return 'light';
  });
  const location = useLocation();
  const navigate = useNavigate();
  const [isResolvingRoute, setIsResolvingRoute] = useState(() => {
    if (typeof window !== 'undefined') {
      const p = window.location.pathname;
      return p !== '/' && p !== '';
    }
    return false;
  });
  const [routeError, setRouteError] = useState<string | null>(null);

  const [currentTab, setCurrentTab] = useState<'home' | 'completed' | 'latest'>('latest');
  const [isShortStoryMode, setIsShortStoryMode] = useState<boolean>(false);
  const [selectedMainCategory, setSelectedMainCategory] = useState<'all' | MainCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const searchDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (searchDropdownRef.current && !searchDropdownRef.current.contains(e.target as Node)) {
        setIsSearchFocused(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const [selectedNovel, setSelectedNovel] = useState<Novel | null>(null);
  const [selectedChapter, setSelectedChapter] = useState<Chapter | null>(null);

  // Dynamic Hot Genres State (Persistent & extensible từ Firestore database)
  const [genres, setGenres] = useState<GenreItem[]>(() => getStoredGenres());
  const [selectedGenre, setSelectedGenre] = useState<string | null>(null);
  const [isCategoriesLoading, setIsCategoriesLoading] = useState(true);
  const [categoriesError, setCategoriesError] = useState<string | null>(null);

  // Dynamic Novels State: Xóa cache cũ nếu vừa bấm F5/kéo làm mới, chỉ khởi tạo từ cache còn hạn 2.5 phút (không theo userId)
  const [novels, setNovels] = useState<Novel[]>(() => {
    try {
      consumeReloadCacheReset();
      const fresh = getCachedNovelsIfFresh();
      if (Array.isArray(fresh) && fresh.length > 0) {
        const valid = fresh.filter(
          (n: any) =>
            n &&
            typeof n.id === 'string' &&
            n.id.trim().length > 0 &&
            typeof n.title === 'string' &&
            n.title.trim().length > 0 &&
            !n.isDummy &&
            !/^Bộ truyện #/i.test(n.title.trim())
        );
        if (valid.length > 0) return valid;
      }
    } catch {
      clearNovelsStorageCache();
    }
    return [];
  });
  const deletingNovelIdsRef = useRef<Set<string>>(new Set());
  const isFetchingNovelsRef = useRef<boolean>(false);
  const hasInitialNovelsFetchRef = useRef<boolean>(false);
  const [isNovelsLoading, setIsNovelsLoading] = useState(false);
  const [novelsError, setNovelsError] = useState<string | null>(null);
  // Phân trang danh sách truyện (25 bộ/trang trên desktop 5 cột, 24 bộ/trang trên mobile 2 cột)
  const [currentNovelPage, setCurrentNovelPage] = useState<number>(1);
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  const novelListTopRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleResize = () => {
      setIsMobileViewport(window.innerWidth < 768);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Novel Submissions Queue: Khởi tạo rỗng, đồng bộ Firestore thực
  const [novelSubmissions, setNovelSubmissions] = useState<NovelSubmission[]>([]);

  // Modals state
  const [isXmlModalOpen, setIsXmlModalOpen] = useState(false);
  const [isAccountModalOpen, setIsAccountModalOpen] = useState(false);
  const [isTopUpOpen, setIsTopUpOpen] = useState(false);
  const [isWithdrawOpen, setIsWithdrawOpen] = useState(false);
  const [isVipPurchaseOpen, setIsVipPurchaseOpen] = useState(false);
  const [isAdminOpen, setIsAdminOpen] = useState(false);
  const [isArchitectureOpen, setIsArchitectureOpen] = useState(false);
  const [isSubmitNovelOpen, setIsSubmitNovelOpen] = useState(false);
  const [isVipPolicyOpen, setIsVipPolicyOpen] = useState(false);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'register'>('login');

  // Khung Chat Nổi Trực Tiếp & Giám Sát Tàng Hình Admin
  const [isChatWidgetOpen, setIsChatWidgetOpen] = useState(false);
  const [chatInitialTarget, setChatInitialTarget] = useState<ChatTargetUser | null>(null);
  const [isAdminMessagesOpen, setIsAdminMessagesOpen] = useState(false);
  const [unreadChatCount, setUnreadChatCount] = useState<number>(0);
  const [liveChatOpenSignal, setLiveChatOpenSignal] = useState<number>(0);

  // Thông báo nổi toàn trang (Toast notification thay thế window.alert)
  const [globalBanner, setGlobalBanner] = useState<{
    id: string;
    type: 'success' | 'error' | 'info';
    message: string;
  } | null>(null);

  const showGlobalBanner = (message: string, type: 'success' | 'error' | 'info' = 'success', duration = 5000) => {
    const id = `gb-${Date.now()}`;
    setGlobalBanner({ id, type, message });
    setTimeout(() => {
      setGlobalBanner((curr) => (curr?.id === id ? null : curr));
    }, duration);
  };

  // Edit Novel Modal State (Admin)
  const [editingNovel, setEditingNovel] = useState<Novel | null>(null);
  const [isEditNovelOpen, setIsEditNovelOpen] = useState(false);

  // Daily Reward (5 flowers) & Story Nomination Modals
  const [isDailyRewardOpen, setIsDailyRewardOpen] = useState(false);
  const [isNominateOpen, setIsNominateOpen] = useState(false);
  const [nominatingNovel, setNominatingNovel] = useState<Novel | null>(null);

  // Novel Report Violations: Khởi tạo rỗng, đồng bộ Firestore thực (chỉ tải khi Admin bấm đúng Tab)
  const [isReportOpen, setIsReportOpen] = useState(false);
  const [reportingNovel, setReportingNovel] = useState<Novel | null>(null);
  const [novelReports, setNovelReports] = useState<NovelReport[]>([]);
  const [adminServerPendingCounts, setAdminServerPendingCounts] = useState<{
    topups: number;
    submissions: number;
    withdrawals: number;
    reports: number;
    chats: number;
    total: number;
  }>({ topups: 0, submissions: 0, withdrawals: 0, reports: 0, chats: 0, total: 0 });
  const adminLoadedTabsRef = useRef<Set<string>>(new Set());
  const hasLoadedUserTopUpsRef = useRef<string>('');
  const hasLoadedUserSubmissionsRef = useRef<string>('');
  const hasLoadedUserWithdrawalsRef = useRef<string>('');
  const prevChatWidgetOpenRef = useRef<boolean>(false);

  // Dedicated Reader Profile Editor & Creator Registration Modals
  const [isEditProfileOpen, setIsEditProfileOpen] = useState(false);
  const [isRegisterCreatorOpen, setIsRegisterCreatorOpen] = useState(false);

  // Dedicated Full Page Views State (Hình 3, 4, 5, 6, 7 & Đăng nhiều chương / Đăng chương mới / Admin toàn trang / Tủ truyện của bạn / Danh sách chương & Chỉnh sửa chương)
  const [activePageView, setActivePageView] = useState<'my-novels' | 'submit-novel' | 'reading-history' | 'saved-novels' | 'stats' | 'edit-novel' | 'batch-upload' | 'publish-chapter' | 'admin' | 'purchased-novels' | 'author-chapters' | 'author-edit-chapter' | 'youtube-player' | null>(null);
  const [batchUploadingNovel, setBatchUploadingNovel] = useState<Novel | null>(null);
  const [publishingChapterNovel, setPublishingChapterNovel] = useState<Novel | null>(null);
  const [managingChaptersNovel, setManagingChaptersNovel] = useState<Novel | null>(null);
  const [editingChapterTarget, setEditingChapterTarget] = useState<Chapter | null>(null);
  const [editingChapterPool, setEditingChapterPool] = useState<Chapter[]>([]);
  const [youtubePlayerNovel, setYoutubePlayerNovel] = useState<Novel | null>(null);
  const [batchProgress, setBatchProgress] = useState<{ active: boolean; novelTitle: string; saved: number; total: number } | null>(null);

  // 10 Exact Menu Items Modals State (Figures 1-11)
  const [isInterestedNovelsOpen, setIsInterestedNovelsOpen] = useState(false);
  const [isFollowingNovelsOpen, setIsFollowingNovelsOpen] = useState(false);
  const [isUserInfoOpen, setIsUserInfoOpen] = useState(false);
  const [isChangePasswordOpen, setIsChangePasswordOpen] = useState(false);

  // Author & Editor Multi-Novel Studio & 4 Stat Cards Showcase (Image 2)
  const [isAuthorShowcaseOpen, setIsAuthorShowcaseOpen] = useState(false);
  const [showcaseAuthorName, setShowcaseAuthorName] = useState<string>('');
  const [showcaseRole, setShowcaseRole] = useState<'author' | 'editor'>('author');

  const handleOpenAuthorShowcase = (name?: string, role: 'author' | 'editor' = 'author') => {
    if (name) {
      setShowcaseAuthorName(name);
      setShowcaseRole(role);
    }
    setIsAuthorShowcaseOpen(true);
  };

  // Dedicated Creator / Author Public Profile State (áp dụng chung Tác giả, Editor và Admin)
  const [selectedCreator, setSelectedCreator] = useState<CreatorProfileData | null>(null);
  const [donatingCreator, setDonatingCreator] = useState<CreatorProfileData | null>(null);
  const [donatingNovel, setDonatingNovel] = useState<Novel | null>(null);
  const [isDonateOpen, setIsDonateOpen] = useState(false);

  // Điều hướng mở Trang Cá Nhân Người Sáng Tác
  const handleSelectCreator = async (creatorNameOrId: string, directCreatorId?: string) => {
    const cleanName = creatorNameOrId.trim();
    if (!cleanName) return;

    if (location.pathname !== `/tac-gia/${encodeURIComponent(cleanName)}`) {
      navigate(`/tac-gia/${encodeURIComponent(cleanName)}`);
    }

    // Tìm trong danh sách truyện hiện tại
    const relatedNovel = (novels || []).find((n) => 
      n.author?.toLowerCase().trim() === cleanName.toLowerCase() ||
      n.editor?.toLowerCase().trim() === cleanName.toLowerCase() ||
      n.submittedBy?.userName?.toLowerCase().trim() === cleanName.toLowerCase() ||
      (directCreatorId && n.submittedBy?.userId === directCreatorId) ||
      (n.submittedBy && n.submittedBy.userId === cleanName)
    );

    let fetchedUser: UserProfile | null = null;
    const targetUserId = directCreatorId || (relatedNovel?.submittedBy?.userId);
    if (targetUserId) {
      fetchedUser = await fetchUserProfileById(targetUserId);
    }
    if (!fetchedUser) {
      fetchedUser = await fetchCreatorByDisplayName(cleanName);
    }

    const isViewingSelf = Boolean(
      user?.isLoggedIn &&
      user?.id !== 'guest' &&
      (
        (fetchedUser?.id && fetchedUser.id === user.id) ||
        (directCreatorId && directCreatorId === user.id) ||
        (fetchedUser?.email && user.email && fetchedUser.email.toLowerCase() === user.email.toLowerCase()) ||
        cleanName.toLowerCase() === user.displayName?.toLowerCase().trim()
      )
    );

    const rawRole = fetchedUser?.role || (relatedNovel?.editor?.toLowerCase() === cleanName.toLowerCase() ? 'editor' : 'author');
    const isTargetAdmin = rawRole === 'admin' || checkIsAdmin(fetchedUser?.email);
    const safePublicRole = isTargetAdmin
      ? (relatedNovel?.editor?.toLowerCase() === cleanName.toLowerCase() ? 'editor' : 'author')
      : rawRole;

    const creatorData: CreatorProfileData = {
      id: fetchedUser?.id || targetUserId || `creator-${cleanName}`,
      name: fetchedUser?.displayName || cleanName,
      avatarUrl: fetchedUser?.avatarUrl || (cleanName === user?.displayName ? user?.avatarUrl : (relatedNovel?.coverImage || undefined)),
      bio: fetchedUser?.bio || (cleanName === user?.displayName && user?.bio ? user.bio : `Tác giả / Editor tại Đạo Tâm. Cảm ơn quý độc giả đã yêu mến và ủng hộ các tác phẩm!`),
      role: safePublicRole,
      followers: fetchedUser?.followers || [],
      email: isViewingSelf ? (fetchedUser?.email || user?.email || '') : '',
    };

    setSelectedCreator(creatorData);
    setSelectedNovel(null);
    setSelectedChapter(null);
    setActivePageView(null);
    setRouteError(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Theo dõi / Hủy theo dõi Creator
  const handleFollowCreator = async (creatorKey: string, shouldFollow: boolean) => {
    if (!user || !user.isLoggedIn || user.id === 'guest') {
      setIsAccountModalOpen(true);
      return;
    }

    const currentFollowing = user.followingCreators || [];
    const nextFollowing = shouldFollow
      ? [...new Set([...currentFollowing, creatorKey])]
      : currentFollowing.filter((id) => id !== creatorKey);

    setUser((prev) => {
      if (!prev) return null;
      return {
        ...prev,
        followingCreators: nextFollowing,
      };
    });

    if (selectedCreator) {
      const currentFollowers = selectedCreator.followers || [];
      const nextFollowers = shouldFollow
        ? [...new Set([...currentFollowers, user.id])]
        : currentFollowers.filter((id) => id !== user.id);
      setSelectedCreator((prev) => (prev ? { ...prev, followers: nextFollowers } : null));
    }

    try {
      await followCreatorInFirestore(user.id, creatorKey, shouldFollow);
    } catch (err) {
      console.warn('Lỗi đồng bộ Firestore theo dõi tác giả:', err);
    }
  };

  // Mở modal tặng Xu ủng hộ người đăng truyện
  const handleOpenDonateNovel = (targetNovel: Novel) => {
    const uploaderId = targetNovel.uploaderId || targetNovel.submittedBy?.userId || (targetNovel as any).authorId || `author-${targetNovel.author}`;
    const uploaderName = getNovelUploaderName(targetNovel);
    const uploaderEmail = targetNovel.uploaderEmail || targetNovel.submittedBy?.userEmail || (targetNovel as any).authorEmail;

    setDonatingNovel(targetNovel);
    setDonatingCreator({
      id: uploaderId,
      name: uploaderName,
      email: uploaderEmail,
      role: targetNovel.editor ? 'editor' : 'author',
      avatarUrl: targetNovel.coverImage,
      bio: `Người đăng tải tác phẩm "${targetNovel.title}"`,
      followers: [],
    });
    setIsDonateOpen(true);
  };

  // Xử lý gửi tặng Xu / Donate cho tác giả / người đăng truyện
  const handleDonateXu = async (
    creator: CreatorProfileData, 
    amountXu: number, 
    donateMsg: string,
    targetNovel?: Novel | null
  ): Promise<boolean> => {
    if (!user || !user.isLoggedIn || user.id === 'guest') {
      setIsAccountModalOpen(true);
      return false;
    }
    if (!Number.isFinite(amountXu) || amountXu < 5000 || amountXu > 100000) {
      return false;
    }
    if ((user.xuBalance || 0) < amountXu) {
      setIsTopUpOpen(true);
      return false;
    }

    try {
      const activeNovel = targetNovel || donatingNovel;
      const result = await processDonationInFirestore({
        donorUserId: user.id,
        donorName: user.displayName || 'Độc giả',
        donorEmail: user.email,
        creatorId: creator.id || '',
        creatorName: creator.name,
        creatorEmail: creator.email,
        uploaderUserId: activeNovel?.submittedBy?.userId,
        uploaderEmail: activeNovel?.submittedBy?.userEmail,
        novelId: activeNovel?.id,
        novelTitle: activeNovel?.title,
        amountXu,
        message: donateMsg,
      });

      // Cập nhật state người dùng hiện tại (nếu chính là tác giả hoặc độc giả)
      setUser((prev) => {
        if (!prev) return null;
        const isSelf = prev.id === result.creatorUserId || 
          (prev.email && creator.email && prev.email.toLowerCase().trim() === creator.email.toLowerCase().trim()) ||
          (prev.displayName && creator.name && prev.displayName.toLowerCase().trim() === creator.name.toLowerCase().trim());
        
        const nextBalance = isSelf
          ? result.donorNextXu // Nếu tự tặng mình thì số dư trừ rồi cộng lại
          : result.donorNextXu;
        const nextEarned = isSelf ? result.creatorNextXu : (prev.authorEarnedXu || 0);
        const newNotifs = isSelf 
          ? [result.creatorNotif, result.donorNotif, ...(prev.notifications || [])]
          : [result.donorNotif, ...(prev.notifications || [])];

        return {
          ...prev,
          xuBalance: nextBalance,
          authorEarnedXu: nextEarned,
          notifications: newNotifs,
          unreadNotifCount: Math.max(0, Number(prev.unreadNotifCount ?? 0)) + (isSelf ? 2 : 1),
        };
      });

      // Nếu đang xem trang cá nhân của Creator này, cập nhật số dư hiển thị
      if (selectedCreator && (selectedCreator.name === creator.name || selectedCreator.id === creator.id)) {
        setSelectedCreator((prev) => prev ? {
          ...prev,
          xuBalance: (prev.xuBalance || 0) + amountXu,
          authorEarnedXu: (prev.authorEarnedXu || 0) + amountXu,
        } : null);
      }

      // Cập nhật coinCount cục bộ cho truyện mà TUYỆT ĐỐI KHÔNG chạm vào updatedAt hay lastChapterUpdatedAt
      if (activeNovel?.id) {
        setNovels((prev) => {
          const updated = prev.map((n) =>
            n.id === activeNovel.id ? { ...n, coinCount: (n.coinCount || 0) + amountXu } : n
          );
          saveNovelsToStorage(updated);
          return updated;
        });
        setSelectedNovel((prev) =>
          prev && prev.id === activeNovel.id ? { ...prev, coinCount: (prev.coinCount || 0) + amountXu } : prev
        );
      }

      // Đồng bộ lại số dư thực tế từ Firestore (1 lần getDoc thủ công)
      refreshUserData().catch(() => {});

      return true;
    } catch (err: any) {
      console.error('Lỗi lưu giao dịch donate lên Firestore:', err);
      const errMsg = String(err?.message || '');
      if (errMsg.includes('Số dư') || errMsg.includes('không đủ')) {
        setIsTopUpOpen(true);
      }
      showGlobalBanner(errMsg || 'Không thể thực hiện tặng Xu lúc này. Vui lòng thử lại!', 'error', 5000);
      return false;
    }
  };

  // Đăng xuất tài khoản
  const handleLogout = async () => {
    try {
      await logoutUser();
      setUser(null);
      setSelectedCreator(null);
      setActivePageView(null);
      setIsAccountModalOpen(false);
    } catch (err) {
      console.error('Logout error:', err);
    }
  };

  // Purchasing targets
  const [purchasingTarget, setPurchasingTarget] = useState<{ novel: Novel; chapter: Chapter } | null>(null);

  // Top-Up Requests Queue: Khởi tạo rỗng, đồng bộ Firestore thực
  const [topUpRequests, setTopUpRequests] = useState<TopUpRequest[]>([]);
  // Modal Trung Tâm Hướng Dẫn & Thông Tin Độc Giả (Static, 0 Firestore reads)
  const [readerGuideTopic, setReaderGuideTopic] = useState<GuideTopicId | null>(null);

  // User Profile từ AuthContext (Mặc định user = null, không dùng dữ liệu giả)
  const { user, setUser, loading: isAuthLoading, refreshUserData, refreshNotifications, openNotificationBell } = useAuth();
  const activeUser = user || GUEST_USER;
  const [localSavedIds, setLocalSavedIds] = useState<string[]>(() =>
    readLocalSavedNovelsFromStorage().map((e) => e.storyId)
  );
  const pendingTopUpIdsRef = useRef<Set<string>>(new Set());

  // 1. ĐỒNG BỘ TRẠNG THÁI KHÓA USER TỪ DUY NHẤT 1 SNAPSHOT TRONG AUTHCONTEXT (0 READS PHỤ)
  const isAccountBanned = Boolean(activeUser?.isBanned || activeUser?.isLocked);

  // Author Withdrawal Requests: Khởi tạo rỗng, đồng bộ Firestore thực
  const [withdrawalRequests, setWithdrawalRequests] = useState<WithdrawalRequest[]>([]);

  // Payout revenue share settings (configured by Admin)
  // Quy chuẩn: Tác giả sáng tác 95%, Editor đăng độc quyền 90%, Editor không độc quyền 70%
  const [royaltyConfig, setRoyaltyConfig] = useState({
    authorRate: 95,
    editorRate: 70,
    exclusiveRate: 90,
  });

  // Reader Settings with Vietnamese voice and 100% Vietnamese font (Persistent & giữ nguyên giọng đọc)
  const [readerSettings, setReaderSettings] = useState<ReaderSettings>(() => {
    try {
      const saved = safeGetItem('daotam_reader_settings');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object') {
          return {
            fontSize: parsed.fontSize || 19,
            lineHeight: parsed.lineHeight || 1.85,
            fontFamily: parsed.fontFamily || 'vietnam',
            theme: parsed.theme || 'dark',
            autoScroll: Boolean(parsed.autoScroll),
            autoNextChapter: parsed.autoNextChapter !== undefined ? Boolean(parsed.autoNextChapter) : true,
            voiceSpeed: parsed.voiceSpeed || 1.0,
            selectedVoiceId: parsed.selectedVoiceId || 'vi-VN-NamMinhNeural',
            autoHighlight: parsed.autoHighlight !== undefined ? Boolean(parsed.autoHighlight) : true,
            audioEngine: parsed.audioEngine || 'native',
            textAlign:
              parsed.textAlign === 'center' || parsed.textAlign === 'right'
                ? parsed.textAlign
                : 'left',
          };
        }
      }
    } catch {}
    return {
      fontSize: 19,
      lineHeight: 1.85,
      fontFamily: 'vietnam',
      theme: 'dark',
      autoScroll: false,
      autoNextChapter: true,
      voiceSpeed: 1.0,
      selectedVoiceId: 'vi-VN-NamMinhNeural',
      autoHighlight: true,
      audioEngine: 'native',
      textAlign: 'left',
    };
  });


  // Lắng nghe biến động số dư Xu Realtime từ đúng 1 User Doc trong AuthContext
  const prevXuBalanceRef = useRef<number | null>(null);
  const prevAuthorEarnedXuRef = useRef<number | null>(null);
  const prevBalanceUserIdRef = useRef<string | null>(null);
  const [topUpSuccessToast, setTopUpSuccessToast] = useState<{
    text: string;
    amount: number;
  } | null>(null);

  useEffect(() => {
    if (!activeUser) return;
    const currentEarned = typeof activeUser.authorEarnedXu === 'number' ? activeUser.authorEarnedXu : 0;
    if (prevBalanceUserIdRef.current !== activeUser.id) {
      prevBalanceUserIdRef.current = activeUser.id;
      prevXuBalanceRef.current = typeof activeUser.xuBalance === 'number' ? activeUser.xuBalance : null;
      prevAuthorEarnedXuRef.current = currentEarned;
      return;
    }

    const earnedIncreased =
      prevAuthorEarnedXuRef.current !== null && currentEarned > prevAuthorEarnedXuRef.current;

    if (typeof activeUser.xuBalance === 'number') {
      if (
        !earnedIncreased &&
        prevXuBalanceRef.current !== null &&
        activeUser.xuBalance > prevXuBalanceRef.current &&
        activeUser.id !== 'guest'
      ) {
        const addedXu = activeUser.xuBalance - prevXuBalanceRef.current;
        setTopUpSuccessToast({
          text: `🎉 Nạp Xu thành công! Tài khoản của bạn vừa được cộng +${addedXu.toLocaleString('vi-VN')} Xu vào ví.`,
          amount: addedXu
        });
        setTimeout(() => setTopUpSuccessToast(null), 6000);
      }
      prevXuBalanceRef.current = activeUser.xuBalance;
    }
    prevAuthorEarnedXuRef.current = currentEarned;
  }, [activeUser?.xuBalance, activeUser?.authorEarnedXu, activeUser?.id]);

  // Kiểm tra 1 lần (getDocs + cache sessionStorage 5 phút) số lượng tin nhắn chưa đọc, không gọi lặp khi reload trang
  useEffect(() => {
    const justClosedChat = prevChatWidgetOpenRef.current && !isChatWidgetOpen;
    prevChatWidgetOpenRef.current = isChatWidgetOpen;

    if (!activeUser?.id || activeUser.id === 'guest' || !activeUser.isLoggedIn) {
      setUnreadChatCount(0);
      return;
    }

    const cacheKey = `daotam_unread_chat_v1_${activeUser.id}`;
    if (!justClosedChat && !isChatWidgetOpen) {
      const cachedRaw = safeSessionGetItem(cacheKey);
      if (cachedRaw) {
        try {
          const parsed = JSON.parse(cachedRaw) as { count: number; ts: number };
          if (parsed && typeof parsed.count === 'number' && Date.now() - parsed.ts < 5 * 60 * 1000) {
            setUnreadChatCount(parsed.count);
            return;
          }
        } catch {
          // fallback
        }
      }
    }

    const currentUser = auth.currentUser;
    if (!currentUser || isChatWidgetOpen) return;

    let isActive = true;
    fetchUnreadMessageCount(activeUser.id)
      .then((count) => {
        if (isActive) {
          setUnreadChatCount(count);
          safeSessionSetItem(cacheKey, JSON.stringify({ count, ts: Date.now() }));
        }
      })
      .catch(() => {
        if (isActive) setUnreadChatCount(0);
      });
    return () => {
      isActive = false;
    };
  }, [activeUser?.id, activeUser?.isLoggedIn, isChatWidgetOpen]);

  // Hàm đọc danh sách truyện (cùng 1 truy vấn + cùng 1 cache 2.5 phút cho mọi người dùng, có cờ khóa chống gọi đúp/lặp vô hạn)
  const reloadNovels = useCallback(async (forceRefresh: boolean = false) => {
    if (isFetchingNovelsRef.current) {
      return;
    }

    if (forceRefresh) {
      invalidateAllNovelAndChapterMemoryCaches();
      clearNovelsStorageCache();
    } else {
      consumeReloadCacheReset();
      const cachedFresh = getCachedNovelsIfFresh();
      if (Array.isArray(cachedFresh) && cachedFresh.length > 0) {
        const filteredCached = cachedFresh.filter(
          (n) =>
            n &&
            n.id &&
            n.title &&
            !(n as any).isDummy &&
            !deletingNovelIdsRef.current.has(n.id) &&
            (!n.slug || !deletingNovelIdsRef.current.has(n.slug))
        );
        if (filteredCached.length > 0) {
          setNovels(filteredCached);
          setIsNovelsLoading(false);
          setNovelsError(null);
          return;
        }
      }
    }

    isFetchingNovelsRef.current = true;
    setIsNovelsLoading(true);
    setNovelsError(null);
    try {
      const liveNovels = await fetchNovelsFromFirestore();
      const filteredLive = (Array.isArray(liveNovels) ? liveNovels : []).filter(
        (n) =>
          n &&
          n.id &&
          n.title &&
          !(n as any).isDummy &&
          !deletingNovelIdsRef.current.has(n.id) &&
          (!n.slug || !deletingNovelIdsRef.current.has(n.slug))
      );

      if (filteredLive.length > 0) {
        saveNovelsToStorage(filteredLive);
        setNovels(filteredLive);

        setSelectedNovel((curr) => {
          if (!curr) return null;
          const match = filteredLive.find((x) => x.id === curr.id || x.slug === curr.slug);
          if (!match) {
            setSelectedChapter(null);
            return null;
          }
          return {
            ...curr,
            ...match,
            status: match.status || 'Đang ra',
            totalChapters: match.totalChapters,
            latestChapterTitle: match.latestChapterTitle,
            latestChapterNumber: match.latestChapterNumber,
            chapters: (Array.isArray(match.chapters) && match.chapters.length > 0)
              ? match.chapters
              : (Array.isArray(curr.chapters) ? curr.chapters : []),
          };
        });
      } else {
        clearNovelsStorageCache();
        setNovels([]);
      }
    } catch (err: any) {
      console.warn('Lỗi tải danh sách truyện:', err);
      setNovels((curr) => {
        if (!Array.isArray(curr) || curr.length === 0) {
          clearNovelsStorageCache();
        }
        return curr;
      });
      setNovelsError('Không thể tải danh sách truyện lúc này, vui lòng thử lại');
    } finally {
      isFetchingNovelsRef.current = false;
      setIsNovelsLoading(false);
    }
  }, []);

  // Fetch novels & categories đúng 1 lần khi mở trang (chống tuyệt đối vòng lặp, KHÔNG dùng onSnapshot toàn cục)
  useEffect(() => {
    if (hasInitialNovelsFetchRef.current) return;
    hasInitialNovelsFetchRef.current = true;

    let isMounted = true;

    reloadNovels(false);

    async function loadCategories() {
      if (isGenresCacheFresh() && getStoredGenres().length > 0) {
        setIsCategoriesLoading(false);
        return;
      }

      setIsCategoriesLoading(true);
      setCategoriesError(null);
      try {
        const remoteCategories = await fetchCategoriesFromFirestore();
        if (isMounted) {
          const map = new Map<string, GenreItem>();
          // Luôn giữ đầy đủ toàn bộ 64 thể loại chuẩn phong phú của hệ thống
          for (const item of INITIAL_HOT_GENRES) {
            map.set(item.name.toLowerCase().trim(), item);
          }
          // Bổ sung thêm bất kỳ thể loại nào được thêm mới
          if (Array.isArray(remoteCategories) && remoteCategories.length > 0) {
            for (const c of remoteCategories) {
              const key = c.name.toLowerCase().trim();
              if (!map.has(key)) {
                map.set(key, {
                  id: c.id,
                  name: c.name,
                  description: c.description,
                });
              }
            }
          }
          const mergedList = Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, 'vi'));
          setGenres(mergedList);
          saveGenres(mergedList);
          markGenresCacheFresh();
        }
      } catch (err: any) {
        console.warn('Lưu ý đồng bộ categories (sử dụng 64 thể loại mặc định):', err);
        if (isMounted) {
          setCategoriesError(null);
        }
      } finally {
        if (isMounted) {
          setIsCategoriesLoading(false);
        }
      }
    }

    loadCategories();

    return () => {
      isMounted = false;
    };
  }, [reloadNovels]);

  // ==========================================================================
  // PHÂN QUYỀN TRUY XUẤT DỮ LIỆU THEO NHU CẦU (LAZY LOAD THEO TỪNG TAB ADMIN)
  // ==========================================================================
  // Helper: Cập nhật tức thì số thông báo chưa duyệt trong state thanh Admin và XÓA NGAY cache (0 Reads Firestore)
  const adjustAdminPendingCount = useCallback(
    (category: 'topups' | 'submissions' | 'withdrawals' | 'reports' | 'chats', delta: number) => {
      // Xóa sạch cache ở cả sessionStorage & localStorage để F5 trên điện thoại/PC luôn đọc đúng số mới
      clearAdminPendingCountsCache(user?.id);
      setAdminServerPendingCounts((prev) => {
        const nextVal = Math.max(0, (prev[category] || 0) + delta);
        const next = {
          ...prev,
          [category]: nextVal,
        };
        next.total =
          (next.topups || 0) +
          (next.submissions || 0) +
          (next.withdrawals || 0) +
          (next.reports || 0) +
          (next.chats || 0);
        return next;
      });
    },
    [user?.id]
  );

  const syncAdminPendingCategoryExact = useCallback(
    (category: 'topups' | 'submissions' | 'withdrawals' | 'reports' | 'chats', exactCount: number) => {
      const safeCount = Math.max(0, Number(exactCount) || 0);
      setAdminServerPendingCounts((prev) => {
        const next = {
          ...prev,
          [category]: safeCount,
        };
        next.total =
          (next.topups || 0) +
          (next.submissions || 0) +
          (next.withdrawals || 0) +
          (next.reports || 0) +
          (next.chats || 0);
        if (user?.id) {
          writeAdminPendingCountsCache(user.id, next);
        }
        return next;
      });
    },
    [user?.id]
  );

  // 1. Reset state khi đổi tài khoản / đăng xuất & chỉ đếm nhẹ số đơn chờ cho Admin (~1 read/collection, cache ngắn tối đa 30 giây)
  useEffect(() => {
    if (isAuthLoading) return;

    adminLoadedTabsRef.current = new Set();
    hasLoadedUserTopUpsRef.current = '';
    hasLoadedUserSubmissionsRef.current = '';
    hasLoadedUserWithdrawalsRef.current = '';
    setTopUpRequests([]);
    setNovelSubmissions([]);
    setWithdrawalRequests([]);
    setNovelReports([]);
    setAdminServerPendingCounts({ topups: 0, submissions: 0, withdrawals: 0, reports: 0, chats: 0, total: 0 });

    let isMounted = true;
    const currentUser = auth.currentUser;
    const isUserAdmin = (checkIsAdmin(user?.email) || user?.role === 'admin') && Boolean(currentUser);

    if (isUserAdmin && user?.id) {
      const freshCached = readFreshAdminPendingCountsCache(user.id);
      if (freshCached) {
        setAdminServerPendingCounts({
          topups: freshCached.topups,
          submissions: freshCached.submissions,
          withdrawals: freshCached.withdrawals,
          reports: freshCached.reports,
          chats: freshCached.chats,
          total: freshCached.total,
        });
        return () => {
          isMounted = false;
        };
      }

      fetchAdminPendingCountsFromServer()
        .then((counts) => {
          if (isMounted) {
            const topups = Math.max(0, counts.topUp || 0);
            const submissions = Math.max(0, counts.submissions || 0);
            const withdrawals = Math.max(0, counts.withdrawals || 0);
            const reports = Math.max(0, counts.reports || 0);
            const chats = Math.max(0, counts.chats || 0);
            const normalized = {
              topups,
              submissions,
              withdrawals,
              reports,
              chats,
              total: topups + submissions + withdrawals + reports + chats,
            };
            setAdminServerPendingCounts(normalized);
            writeAdminPendingCountsCache(user.id, normalized);
          }
        })
        .catch(() => {});
    }

    return () => {
      isMounted = false;
    };
  }, [user?.role, user?.id, user?.email, isAuthLoading]);

  // 2. LAZY LOAD THEO ĐÚNG TAB ADMIN ĐANG BẤM XEM (0 đọc thừa cho các tab chưa mở!)
  const handleAdminTabLazyLoad = useCallback(
    (tab: string) => {
      if (isAuthLoading || !auth.currentUser || !checkIsAdmin(user?.email)) return;
      if (adminLoadedTabsRef.current.has(tab)) return;

      if (tab === 'submissions') {
        adminLoadedTabsRef.current.add('submissions');
        fetchNovelSubmissionsFromFirestore()
          .then((subs) => {
            const safeList = Array.isArray(subs) ? subs : [];
            setNovelSubmissions(safeList);
            syncAdminPendingCategoryExact(
              'submissions',
              safeList.filter((s) => s.status === 'pending').length
            );
          })
          .catch((err) => {
            adminLoadedTabsRef.current.delete('submissions');
            console.warn('Lỗi tải tab Kiểm Duyệt Tác Giả:', err);
          });
      } else if (tab === 'reports') {
        adminLoadedTabsRef.current.add('reports');
        fetchNovelReportsFromFirestore()
          .then((reports) => {
            const safeList = Array.isArray(reports) ? reports : [];
            setNovelReports(safeList);
            syncAdminPendingCategoryExact(
              'reports',
              safeList.filter((r) => r.status === 'pending').length
            );
          })
          .catch((err) => {
            adminLoadedTabsRef.current.delete('reports');
            console.warn('Lỗi tải tab Báo Cáo Vi Phạm:', err);
          });
      }
      // Lưu ý: Tab 'requests' và 'payouts' tự tải đúng 1 tháng đang chọn trong AdminDashboardModal;
      // các tab 'comments', 'users', 'global_banner', 'support_chat' cũng tự lazy-load khi bấm mở tab.
    },
    [isAuthLoading, user?.email, syncAdminPendingCategoryExact]
  );

  // 3. Độc giả / Tác giả: chỉ tải lịch sử nạp/đơn đăng ký/rút xu khi THỰC SỰ mở modal tương ứng (0 Reads trên trang chủ)
  useEffect(() => {
    if (isAuthLoading || !user?.id || user.id === 'guest' || !auth.currentUser) return;
    if (checkIsAdmin(user?.email) || user?.role === 'admin') return;

    let isMounted = true;
    const uid = user.id;

    if (isAccountModalOpen && hasLoadedUserTopUpsRef.current !== uid) {
      hasLoadedUserTopUpsRef.current = uid;
      fetchTopUpRequestsFromFirestore(uid)
        .then((list) => {
          if (isMounted) setTopUpRequests(Array.isArray(list) ? list : []);
        })
        .catch(() => {
          hasLoadedUserTopUpsRef.current = '';
        });
    }

    if (
      (isAccountModalOpen || isRegisterCreatorOpen || activePageView === 'submit-novel') &&
      hasLoadedUserSubmissionsRef.current !== uid
    ) {
      hasLoadedUserSubmissionsRef.current = uid;
      fetchNovelSubmissionsFromFirestore(uid)
        .then((list) => {
          if (isMounted) setNovelSubmissions(Array.isArray(list) ? list : []);
        })
        .catch(() => {
          hasLoadedUserSubmissionsRef.current = '';
        });
    }

    if ((isWithdrawOpen || isAuthorShowcaseOpen) && hasLoadedUserWithdrawalsRef.current !== uid) {
      hasLoadedUserWithdrawalsRef.current = uid;
      fetchWithdrawalRequestsFromFirestore(uid)
        .then((list) => {
          if (isMounted) setWithdrawalRequests(Array.isArray(list) ? list : []);
        })
        .catch(() => {
          hasLoadedUserWithdrawalsRef.current = '';
        });
    }

    return () => {
      isMounted = false;
    };
  }, [
    isAuthLoading,
    user?.id,
    user?.role,
    user?.email,
    isAccountModalOpen,
    isRegisterCreatorOpen,
    isWithdrawOpen,
    isAuthorShowcaseOpen,
    activePageView,
  ]);

  // Lưu ý: KHÔNG gọi saveNovelsToStorage(novels) trong useEffect([novels]) để không làm mới TTL cache ngoài ý muốn hoặc gây vòng lặp

  // Persist dynamic genres
  useEffect(() => {
    saveGenres(genres);
  }, [genres]);

  // Handle adding custom genre on the fly
  const handleAddNewGenre = (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const existing = (genres || []).find((g) => g.name.toLowerCase() === trimmed.toLowerCase());
    if (existing) {
      setSelectedGenre(existing.name);
      return;
    }
    const newGenre = createGenreItem(trimmed);
    const updated = [newGenre, ...(genres || [])];
    setGenres(updated);
    saveGenres(updated);
    setSelectedGenre(newGenre.name);
  };

  // Admin xóa thể loại truyện khỏi hệ thống
  const handleDeleteGenre = (name: string) => {
    const trimmed = name.trim().toLowerCase();
    const updated = (genres || []).filter((g) => g.name.toLowerCase().trim() !== trimmed);
    setGenres(updated);
    saveGenres(updated);
    if (selectedGenre && selectedGenre.toLowerCase().trim() === trimmed) {
      setSelectedGenre(null);
    }
  };

  // Sync theme: Ban Đêm (Dark) và Ban Ngày (Light) đồng bộ trên cả <html> lẫn <body> và lưu vào localStorage
  useEffect(() => {
    const isDark = theme === 'dark';
    document.documentElement.classList.toggle('dark', isDark);
    document.documentElement.classList.toggle('light', !isDark);
    if (document.body) {
      document.body.classList.toggle('dark', isDark);
      document.body.classList.toggle('light', !isDark);
    }
    try {
      window.localStorage.setItem('daotam_theme', theme);
    } catch {}
    safeSetItem('daotam_theme', theme);
  }, [theme]);

  // DAILY REWARD (5 FLOWERS) - Người đọc tự bấm vào điểm danh, không tự động hiện popup ép điểm danh
  const REWARD_COOLDOWN_MS = 24 * 60 * 60 * 1000;
  const isGmailLoggedIn = Boolean(user?.isLoggedIn && user?.email && user?.id !== 'guest');
  const lastRewardTime = user?.lastDailyRewardTimestamp || 0;
  const canClaimDailyReward = isGmailLoggedIn && (!lastRewardTime || Date.now() - lastRewardTime >= REWARD_COOLDOWN_MS);

  // Xử lý điểm danh nhận 5 hoa
  const handleClaimDailyFlowers = () => {
    if (!isGmailLoggedIn) {
      alert('Vui lòng đăng nhập tài khoản Gmail để điểm danh nhận hoa!');
      return;
    }
    const now = Date.now();
    if (user?.lastDailyRewardTimestamp && now - user.lastDailyRewardTimestamp < REWARD_COOLDOWN_MS) {
      alert('Bạn vừa mới điểm danh! Vui lòng quay lại sau 24 giờ kể từ lần trước.');
      return;
    }

    setUser((prev) => {
      if (!prev) return null;
      const updated: UserProfile = {
        ...prev,
        flowerBalance: (prev.flowerBalance || 0) + 5,
        lastDailyRewardTimestamp: now,
        lastDailyRewardDate: new Date(now).toISOString(),
      };
      if (prev.isLoggedIn && prev.id && prev.id !== 'guest') {
        updateUserState(prev.id, {
          flowerBalance: updated.flowerBalance,
          lastDailyRewardTimestamp: now,
          lastDailyRewardDate: updated.lastDailyRewardDate,
        })
          .then(() => refreshUserData().catch(() => {}))
          .catch(() => {});
      }
      return updated;
    });
  };

  // Handle nominating flowers to a novel (Admin has unlimited flowers)
  const handleNominateNovel = (novelId: string, flowerAmount: number) => {
    const isAdmin = user?.role === 'admin';

    // Deduct flowers if not admin
    if (!isAdmin) {
      if ((user?.flowerBalance || 0) < flowerAmount) return;
      setUser((prev) => {
        if (!prev) return null;
        const updated: UserProfile = {
          ...prev,
          flowerBalance: Math.max(0, (prev.flowerBalance || 0) - flowerAmount),
        };
        if (prev.isLoggedIn && prev.id && prev.id !== 'guest') {
          updateUserState(prev.id, { flowerBalance: updated.flowerBalance }).catch(() => {});
        }
        return updated;
      });
    }

    // Add flowers to the novel (Chỉ cập nhật flowerCount bằng increment(), KHÔNG CHẠM updatedAt)
    setNovels((prev) => {
      const updatedNovels = prev.map((n) => {
        if (n.id === novelId) {
          const nextFlowers = (n.flowerCount || 0) + flowerAmount;
          const updated = {
            ...n,
            flowerCount: nextFlowers,
          };
          incrementNovelInteractionStatsInFirestore(novelId, { flowerCount: flowerAmount }).catch((err) =>
            console.warn('Could not sync flower count to Firestore:', err)
          );
          return updated;
        }
        return n;
      });
      saveNovelsToStorage(updatedNovels);
      return updatedNovels;
    });

    // Update selected novel if viewing
    if (selectedNovel && selectedNovel.id === novelId) {
      setSelectedNovel((prev) =>
        prev ? { ...prev, flowerCount: (prev.flowerCount || 0) + flowerAmount } : null
      );
    }
  };

  // Toggle Role: Chỉ tài khoản có email trong ADMIN_EMAILS mới được chọn admin
  const handleToggleRole = () => {
    setUser((prev) => {
      if (!prev) return null;
      const isAdminAllowed = checkIsAdmin(prev.email);
      let nextRole: UserRole;
      if (prev.role === 'admin') {
        nextRole = 'author';
      } else if (prev.role === 'author') {
        nextRole = 'reader';
      } else {
        nextRole = isAdminAllowed ? 'admin' : 'author';
      }
      return {
        ...prev,
        role: nextRole,
      };
    });
  };

  const handleSelectRole = (role: UserRole) => {
    setUser((prev) => {
      if (!prev) return null;
      if (role === 'admin' && !checkIsAdmin(prev.email)) {
        alert('Tài khoản này không có quyền Admin. Chỉ có 2 email được chỉ định mới có quyền Quản Trị Viên.');
        return prev;
      }
      return {
        ...prev,
        role,
      };
    });
  };

  // Profile update handler (avatar, display name, bio, and mandatory creator info: facebook, phone, bank info)
  const handleUpdateProfile = (
    name: string, 
    avatarUrl: string,
    extra?: {
      bio?: string;
      facebookUrl?: string;
      phoneNumber?: string;
      bankInfo?: {
        bankName: string;
        accountNumber: string;
        accountHolder: string;
      };
    }
  ) => {
    const base = user || activeUser;
    const targetUserId = base.id && base.id !== 'guest' ? base.id : `usr-${(base.email || 'user').replace(/[^a-zA-Z0-9]/g, '_')}`;

    const updatedUser: UserProfile = {
      ...base,
      id: targetUserId,
      displayName: name,
      avatarUrl,
      isLoggedIn: true,
      bio: extra?.bio !== undefined ? extra.bio : base.bio,
      facebookUrl: extra?.facebookUrl !== undefined ? extra.facebookUrl : base.facebookUrl,
      phoneNumber: extra?.phoneNumber !== undefined ? extra.phoneNumber : base.phoneNumber,
      bankInfo: extra?.bankInfo !== undefined ? extra.bankInfo : base.bankInfo,
    };

    setUser(updatedUser);

    // Lưu vào Firestore
    updateUserState(targetUserId, {
      displayName: name,
      avatarUrl,
      bio: updatedUser.bio || '',
      facebookUrl: updatedUser.facebookUrl || '',
      phoneNumber: updatedUser.phoneNumber || '',
      bankInfo: updatedUser.bankInfo,
    }).catch((err) => console.warn('Could not sync user profile to Firestore:', err));

    updateUserProfileInFirestore(targetUserId, {
      displayName: name,
      avatarUrl,
      bio: updatedUser.bio || ''
    }).catch((err) => console.warn('Could not update users collection in Firestore:', err));

    // Cập nhật bút danh và ảnh mới cho toàn bộ tác phẩm của tác giả này
    setNovels((prev) => {
      const updatedNovels = prev.map((n) => {
        const isAuthor = doesNovelBelongToUser(n, { ...base, id: targetUserId }, auth.currentUser?.uid, auth.currentUser?.email);
        
        if (isAuthor) {
          const nextAuthor = n.author === base.displayName ? name : n.author;
          const nextSubmittedBy = {
            ...(n.submittedBy || { userId: targetUserId, userEmail: base.email || '' }),
            userName: name,
          };
          const updatedNovel: Novel = {
            ...n,
            author: nextAuthor,
            uploaderName: n.uploaderName === base.displayName ? name : (n.uploaderName || name),
            creatorName: n.creatorName === base.displayName ? name : (n.creatorName || name),
            submittedBy: nextSubmittedBy,
          };
          updateNovelMetadataInFirestore(n.id, {
            author: nextAuthor,
            uploaderName: updatedNovel.uploaderName,
            creatorName: updatedNovel.creatorName,
            submittedBy: nextSubmittedBy,
          }).catch(() => {});
          return updatedNovel;
        }
        return n;
      });
      saveNovelsToStorage(updatedNovels);
      return updatedNovels;
    });

    // Cập nhật ngay lập tức giao diện Trang cá nhân (hình 4)
    setSelectedCreator((prev) => {
      if (!prev) return null;
      return {
        ...prev,
        name,
        avatarUrl,
        bio: extra?.bio !== undefined ? extra.bio : prev.bio,
      };
    });
  };

  // Cập nhật các cờ trạng thái truyện (nhạy cảm, sáng tác, hoàn thành) - đúng 1 Write cho trường thay đổi
  const handleUpdateNovelFlags = async (novelId: string, flags: {
    isSensitive?: boolean;
    isOriginal?: boolean;
    isCompleted?: boolean;
  }) => {
    const partialFlags: Partial<Novel> = {
      ...(flags.isSensitive !== undefined && { isSensitive: flags.isSensitive }),
      ...(flags.isOriginal !== undefined && { isOriginal: flags.isOriginal }),
      ...(flags.isCompleted !== undefined && { status: flags.isCompleted ? 'Hoàn thành' : 'Đang ra' }),
    };
    if (Object.keys(partialFlags).length === 0) return;

    setNovels((prev) => {
      const updated = prev.map((n) => (n.id === novelId ? { ...n, ...partialFlags } : n));
      saveNovelsToStorage(updated);
      return updated;
    });
    await updateNovelMetadataInFirestore(novelId, partialFlags)
      .then(() => {
        clearNovelsStorageCache();
      })
      .catch((err) =>
        console.warn('Lỗi lưu cờ truyện vào Firestore:', err)
      );
  };

  // Reading Progress auto-save: Lưu tức thì vào localStorage; CHỈ đồng bộ lên Firebase với debounce 12s khi đổi sang CHƯƠNG MỚI (0 Firestore writes khi cuộn trang)
  const handleSaveProgress = (progress: ReadingProgress) => {
    try {
      const raw = safeGetItem('daotam_reading_history');
      const parsed = safeJsonParse<any[]>(raw, []);
      const existing: any[] = Array.isArray(parsed) ? parsed : [];
      const matchedNovel = novels.find((n) => n.id === progress.novelId);
      const novelSlug = matchedNovel?.slug || '';
      const matchedChap = matchedNovel?.chapters?.find(
        (c) => c.id === progress.chapterId || c.number === progress.chapterNumber
      );
      const chapterSlug = matchedChap?.slug || '';
      const entry = {
        ...progress,
        novelSlug,
        chapterSlug,
        url: `/truyen/${encodeURIComponent(novelSlug || progress.novelId)}/chuong/${encodeURIComponent(chapterSlug || progress.chapterId || `chuong-${progress.chapterNumber || 1}`)}`,
      };
      const nextLocal = [entry, ...existing.filter((item) => item?.novelId !== progress.novelId)].slice(0, 20);
      safeSetItem('daotam_reading_history', JSON.stringify(nextLocal));
    } catch {}

    setUser((prev) => {
      if (!prev) return null;
      const filtered = (prev.readingHistory || []).filter((item) => item.novelId !== progress.novelId);
      const nextHistory = [progress, ...filtered].slice(0, 50);
      if (prev.isLoggedIn && prev.id && prev.id !== 'guest') {
        scheduleReadingHistorySyncToFirestore(
          prev.id,
          nextHistory,
          `${progress.novelId}::${progress.chapterNumber}`,
          12000
        );
      }
      return {
        ...prev,
        readingHistory: nextHistory,
      };
    });
  };

  // Real View Tracker: Chống cộng view trùng bằng sessionStorage (tối đa 1 lượt xem / 1 bộ truyện / 30 phút)
  const handleRecordRealView = async (novelId: string) => {
    try {
      const didIncrement = await incrementNovelRealViewsInFirestore(novelId);
      if (!didIncrement) return;
      setNovels((prev) =>
        prev.map((n) => {
          if (n.id === novelId) {
            return {
              ...n,
              views: (n.views || 0) + 1,
              dailyViews: (n.dailyViews || 0) + 1,
            };
          }
          return n;
        })
      );
      setSelectedNovel((curr) => {
        if (!curr || curr.id !== novelId) return curr;
        return {
          ...curr,
          views: (curr.views || 0) + 1,
          dailyViews: (curr.dailyViews || 0) + 1,
        };
      });
    } catch (err) {
      console.warn('Lỗi ghi nhận lượt xem thật:', err);
    }
  };

  const handleToggleBookmark = (novelId: string) => {
    const targetNorm = normalizeStoryId(novelId);
    const baseBookmarks = Array.from(
      new Set(
        [
          ...(Array.isArray(activeUser?.bookmarks) ? activeUser.bookmarks : []),
          ...localSavedIds,
        ]
          .map((id) => normalizeStoryId(String(id || '')))
          .filter(Boolean)
      )
    );
    const exists = baseBookmarks.some((id) => id === targetNorm || id === novelId);
    const nextBookmarks = exists
      ? baseBookmarks.filter((id) => id !== targetNorm && id !== novelId)
      : [...baseBookmarks, targetNorm || novelId];

    setLocalSavedIds(nextBookmarks);
    saveLocalSavedStoryIds(nextBookmarks);

    setUser((prev) => {
      if (!prev) return null;
      const updated = {
        ...prev,
        bookmarks: nextBookmarks,
      };
      if (prev.isLoggedIn && prev.id && prev.id !== 'guest') {
        updateUserState(prev.id, { bookmarks: nextBookmarks }).catch(() => {});
      }
      return updated;
    });
  };

  const handleRemoveBookmark = (novelId: string) => {
    const targetNorm = normalizeStoryId(novelId);
    const baseBookmarks = Array.from(
      new Set(
        [
          ...(Array.isArray(activeUser?.bookmarks) ? activeUser.bookmarks : []),
          ...localSavedIds,
        ]
          .map((id) => normalizeStoryId(String(id || '')))
          .filter(Boolean)
      )
    );
    const nextBookmarks = baseBookmarks.filter((id) => id !== targetNorm && id !== novelId);

    setLocalSavedIds(nextBookmarks);
    saveLocalSavedStoryIds(nextBookmarks);

    setUser((prev) => {
      if (!prev) return null;
      const updated = {
        ...prev,
        bookmarks: nextBookmarks,
      };
      if (prev.isLoggedIn && prev.id && prev.id !== 'guest') {
        updateUserState(prev.id, { bookmarks: nextBookmarks }).catch(() => {});
      }
      return updated;
    });
  };

  const handleToggleInterest = (novelId: string) => {
    setUser((prev) => {
      if (!prev) return null;
      const current = prev.interestedNovels || [];
      const exists = current.includes(novelId);
      const nextInterested = exists
        ? current.filter((id) => id !== novelId)
        : [...current, novelId];
      const updated = {
        ...prev,
        interestedNovels: nextInterested,
      };
      if (prev.isLoggedIn && prev.id && prev.id !== 'guest') {
        updateUserState(prev.id, { interestedNovels: nextInterested }).catch(() => {});
      }
      return updated;
    });
  };

  const handleClearReadingHistory = () => {
    safeRemoveItem('daotam_reading_history');
    setUser((prev) => {
      if (!prev) return null;
      return {
        ...prev,
        readingHistory: [],
      };
    });
  };

  const handleUpdateUserInfo = async (data: Partial<UserProfile>) => {
    const base = user || activeUser;
    const targetUserId = base.id && base.id !== 'guest' ? base.id : `usr-${(base.email || 'user').replace(/[^a-zA-Z0-9]/g, '_')}`;
    const updated = { ...base, id: targetUserId, ...data, isLoggedIn: true };
    setUser(updated);
    updateUserState(targetUserId, data, true).catch((err) => console.warn('Could not sync user info to Firestore:', err));
    updateUserProfileInFirestore(targetUserId, data).catch((err) => console.warn('Could not update users collection in Firestore:', err));
  };

  // Top-Up Request Handler: Lưu thẳng vào collection topup_requests
  const handleSubmitTopUp = async (reqData: Omit<TopUpRequest, 'id' | 'createdAt' | 'status'>) => {
    try {
      const created = await createTopUpRequestInFirestore(reqData);
      if (created) {
        setTopUpRequests((prev) => [created, ...prev.filter((r) => r.id !== created.id)]);
        if (checkIsAdmin(user?.email) || user?.role === 'admin') {
          adjustAdminPendingCount('topups', 1);
        } else {
          clearAdminPendingCountsCache();
        }
      }

      // Thông báo cho độc giả đã gửi yêu cầu nạp tiền
      const submitNotif = {
        id: `topup-sent-${Date.now()}`,
        title: `⏳ Đã tạo yêu cầu nạp ${formatXu(reqData.xuAmount)} Xu`,
        message: `Bạn vừa gửi yêu cầu nạp ${formatXu(reqData.amountVnd)}đ (+${formatXu(reqData.xuAmount)} Xu) với mã GD "${reqData.transferCode}". Admin sẽ duyệt và cộng Xu sau khi đối soát sao kê.`,
        type: 'topup' as const,
        createdAt: Date.now(),
        isRead: false,
      };

      const targetUserId = reqData.userId || reqData.uid;
      if (user && user.isLoggedIn && (user.id === targetUserId)) {
        setUser((prev) => prev ? {
          ...prev,
          notifications: [submitNotif, ...(prev.notifications || [])],
        } : null);
      }

      return created;
    } catch (err) {
      console.error('Lỗi gửi yêu cầu nạp tiền lên Firestore:', err);
      throw err;
    }
  };

  // Admin Approval Handler: Duyệt trên Firestore và cộng Xu chính thức vào tài khoản với transaction nguyên tử
  const handleApproveTopUp = async (
    requestId: string,
    options?: {
      alreadyProcessedInFirestore?: boolean;
      approvedRequest?: TopUpRequest;
      nextXu?: number;
    }
  ) => {
    const req = topUpRequests.find((r) => r.id === requestId) || options?.approvedRequest;
    if (!req) return;
    if (!options?.alreadyProcessedInFirestore && req.status !== 'pending') {
      console.warn(`Lệnh nạp ${requestId} không ở trạng thái pending.`);
      return;
    }

    try {
      const result = options?.alreadyProcessedInFirestore
        ? {
            userId: req.userId,
            nextXu: options.nextXu ?? req.xuAmount,
            processedAt: options?.approvedRequest?.processedAt || options?.approvedRequest?.approvedAt || Date.now(),
            processedBy: options?.approvedRequest?.processedBy || activeUser?.email || 'admin@daotam.vn',
          }
        : await approveTopUpTransactionInFirestore(requestId, activeUser?.email);

      const approvedAtMs = result.processedAt || Date.now();
      const processedByEmail = result.processedBy || activeUser?.email || 'admin@daotam.vn';

      setTopUpRequests((prev) => {
        const exists = prev.some((r) => r.id === requestId);
        if (exists) {
          return prev.map((r) =>
            r.id === requestId
              ? {
                  ...r,
                  status: 'approved',
                  approvedAt: approvedAtMs,
                  processedAt: approvedAtMs,
                  processedBy: processedByEmail,
                }
              : r
          );
        }
        return [
          {
            ...req,
            status: 'approved',
            approvedAt: approvedAtMs,
            processedAt: approvedAtMs,
            processedBy: processedByEmail,
          },
          ...prev,
        ];
      });

      // Trừ ngay 1 trên thanh quản trị & xóa sạch cache đếm thông báo (F5 không hiện số cũ)
      adjustAdminPendingCount('topups', -1);

      // Nếu chính là tài khoản đang đăng nhập trên máy này
      if (user?.id === result.userId || user?.id === req.userId) {
        setUser((u) => {
          if (!u) return null;
          return {
            ...u,
            xuBalance: result.nextXu,
            notifications: [
              {
                id: `notif-${Date.now()}`,
                title: `Bạn đã nạp ${formatXu(req.xuAmount)} Xu thành công`,
                message: `Yêu cầu nạp ${formatXu(req.amountVnd)}đ (+${formatXu(req.xuAmount)} Xu) với mã GD "${req.transferCode}" đã được Admin phê duyệt thành công! Số dư ví hiện tại là ${formatXu(result.nextXu)} Xu.`,
                type: 'topup',
                createdAt: Date.now(),
                isRead: false,
              },
              ...(u.notifications || []),
            ],
            unreadNotifCount: Math.max(0, Number(u.unreadNotifCount ?? 0)) + 1,
          };
        });
        await refreshUserData().catch(() => {});
      }
    } catch (err) {
      console.error('Lỗi duyệt nạp tiền trên Firestore:', err);
      throw err;
    }
  };

  const handleRejectTopUp = async (
    requestId: string,
    reason?: string,
    options?: {
      alreadyProcessedInFirestore?: boolean;
      rejectedRequest?: TopUpRequest;
    }
  ) => {
    const req = topUpRequests.find((r) => r.id === requestId) || options?.rejectedRequest;
    if (!options?.alreadyProcessedInFirestore && req && req.status !== 'pending') {
      console.warn(`Lệnh nạp ${requestId} không ở trạng thái pending.`);
      return;
    }

    try {
      const result = options?.alreadyProcessedInFirestore
        ? {
            processedAt:
              options?.rejectedRequest?.processedAt ||
              options?.rejectedRequest?.rejectedAt ||
              Date.now(),
            processedBy:
              options?.rejectedRequest?.processedBy || activeUser?.email || 'admin@daotam.vn',
            rejectReason:
              options?.rejectedRequest?.rejectReason ||
              reason?.trim() ||
              'Từ chối bởi Quản trị viên',
          }
        : await rejectTopUpTransactionInFirestore(requestId, reason, activeUser?.email);

      const rejectedAtMs = result.processedAt || Date.now();
      const processedByEmail = result.processedBy || activeUser?.email || 'admin@daotam.vn';
      const finalReason = result.rejectReason || reason?.trim() || 'Từ chối bởi Quản trị viên';

      setTopUpRequests((prev) => {
        const exists = prev.some((r) => r.id === requestId);
        if (exists) {
          return prev.map((r) =>
            r.id === requestId
              ? {
                  ...r,
                  status: 'rejected',
                  rejectedAt: rejectedAtMs,
                  processedAt: rejectedAtMs,
                  processedBy: processedByEmail,
                  rejectReason: finalReason,
                  rejectionReason: finalReason,
                }
              : r
          );
        }
        return req
          ? [
              {
                ...req,
                status: 'rejected',
                rejectedAt: rejectedAtMs,
                processedAt: rejectedAtMs,
                processedBy: processedByEmail,
                rejectReason: finalReason,
                rejectionReason: finalReason,
              },
              ...prev,
            ]
          : prev;
      });

      // Trừ ngay 1 trên thanh quản trị & xóa sạch cache đếm thông báo (F5 không hiện số cũ)
      adjustAdminPendingCount('topups', -1);
    } catch (err) {
      console.error('Lỗi từ chối nạp tiền trên Firestore:', err);
      throw err;
    }
  };

  const handleCancelTopUp = async (requestId: string) => {
    const targetReq = topUpRequests.find((r) => r.id === requestId);
    const wasPending = !targetReq || targetReq.status === 'pending';
    try {
      await updateTopUpRequestStatusInFirestore(requestId, 'cancelled');
      setTopUpRequests((prev) =>
        prev.map((r) => (r.id === requestId ? { ...r, status: 'cancelled' } : r))
      );
      if (wasPending) {
        adjustAdminPendingCount('topups', -1);
      }
    } catch (err) {
      console.error('Lỗi hủy nạp tiền trên Firestore:', err);
      setTopUpRequests((prev) =>
        prev.map((r) => (r.id === requestId ? { ...r, status: 'cancelled' } : r))
      );
      if (wasPending) {
        adjustAdminPendingCount('topups', -1);
      }
    }
  };

  // Độc giả gửi hoặc cập nhật ảnh biên lai/bill cho đơn nạp tiền (ghi đè billImageUrl lên đơn pending hiện tại)
  const handleUpdateTopUpBillImage = async (requestId: string, billImageUrl: string) => {
    try {
      await updateTopUpBillImageInFirestore(requestId, billImageUrl);
      setTopUpRequests((prev) =>
        prev.map((r) => (r.id === requestId ? { ...r, billImageUrl, updatedAt: Date.now() } : r))
      );
    } catch (err) {
      console.error('Lỗi cập nhật ảnh bill nạp tiền trên Firestore:', err);
      throw err;
    }
  };

  const handleCreateWithdrawal = async (data: {
    amountXu: number;
    amountVnd: number;
    bankName: string;
    accountNumber: string;
    accountHolder: string;
    note?: string;
  }) => {
    if (!user) return;

    // QUY ĐỊNH: Số lần rút xu không được thực hiện nhiều lần, chỉ khi nào đơn rút xu trước đó được duyệt thì người rút mới có thể yêu cầu rút tiếp
    const hasPending = withdrawalRequests.some(
      (r) =>
        (r.authorId === user.id ||
          (user.email && r.authorEmail?.toLowerCase().trim() === user.email.toLowerCase().trim())) &&
        r.status === 'pending'
    );
    if (hasPending) {
      alert('Bạn đang có đơn rút xu đang chờ Admin duyệt. Theo quy định, chỉ khi nào đơn rút xu trước đó được duyệt thì bạn mới có thể yêu cầu rút xu tiếp.');
      return;
    }

    if (!user.isLoggedIn || !user.id || user.id === 'guest') {
      setIsAccountModalOpen(true);
      return;
    }

    if (!Number.isFinite(data.amountXu) || data.amountXu < 100000) {
      setGlobalBanner({
        id: `banner-${Date.now()}`,
        type: 'error',
        message: 'Số xu rút tối thiểu là 100.000 Xu.',
      });
      setTimeout(() => setGlobalBanner(null), 5000);
      return;
    }

    try {
      const bankInfo = {
        bankName: data.bankName,
        accountNumber: data.accountNumber,
        accountHolder: data.accountHolder,
      };

      // Khấu trừ an toàn bằng runTransaction trên Server (tuyệt đối không trừ ở client)
      const txBalances = await createWithdrawalWithTransaction({
        userId: user.id,
        amountXu: data.amountXu,
        bankInfo,
      });

      const generatedCode = `WR${Math.floor(10000000 + Math.random() * 90000000)}`;
      const created = await createWithdrawalRequestInFirestore({
        code: generatedCode,
        authorId: user.id,
        authorName: user.displayName || 'Tác giả',
        authorEmail: user.email || '',
        amountXu: data.amountXu,
        amountVnd: data.amountVnd,
        remainingXu: txBalances.newAuthorEarnedXu + txBalances.newXuBalance,
        bankName: data.bankName,
        accountNumber: data.accountNumber,
        accountHolder: data.accountHolder,
        note: data.note,
      });

      if (created) {
        setWithdrawalRequests((prev) => [created, ...prev.filter((w) => w.id !== created.id)]);
        notifyAdminsOfWithdrawalRequest(created).catch((e) => console.warn('Lỗi notify admin withdrawal:', e));

        // Nếu tài khoản hiện tại là Admin, cập nhật thông báo ngay trong thanh Header
        if (user.role === 'admin' || checkIsAdmin(user.email)) {
          adjustAdminPendingCount('withdrawals', 1);
          const adminNotice: UserNotification = {
            id: `admin-withdraw-notice-${created.id}-${Date.now()}`,
            title: '🔔 Yêu Cầu Rút Xu Mới Cần Duyệt',
            message: `Tài khoản ${created.authorName} vừa gửi yêu cầu rút ${created.amountXu.toLocaleString('vi-VN')} Xu (${created.amountVnd.toLocaleString('vi-VN')} VNĐ) về ngân hàng ${created.bankName} - STK: ${created.accountNumber}.`,
            type: 'payout',
            createdAt: Date.now(),
            isRead: false,
          };
          setUser((prev) => prev ? {
            ...prev,
            notifications: [adminNotice, ...(prev.notifications || [])],
          } : null);
        }
      }

      setUser((prev) => {
        if (!prev) return null;
        return {
          ...prev,
          authorEarnedXu: txBalances.newAuthorEarnedXu,
          xuBalance: txBalances.newXuBalance,
          bankInfo,
        };
      });
      refreshUserData().catch(() => {});
    } catch (err: any) {
      console.error('Lỗi tạo yêu cầu rút tiền:', err);
      setGlobalBanner({
        id: `banner-${Date.now()}`,
        type: 'error',
        message: err?.message || 'Không thể gửi yêu cầu rút tiền lên máy chủ. Vui lòng thử lại!',
      });
      setTimeout(() => setGlobalBanner(null), 5000);
    }
  };

  const processingWithdrawalRef = useRef<Set<string>>(new Set());

  // Admin approves withdrawal payout and records in Firestore (chống bấm đúp, hỗ trợ cả danh sách lọc theo tháng)
  const handleApproveWithdrawal = async (
    requestId: string,
    requestOverride?: WithdrawalRequest
  ): Promise<boolean> => {
    if (processingWithdrawalRef.current.has(requestId)) return false;
    const req = requestOverride || withdrawalRequests.find((r) => r.id === requestId);
    if (!req || req.status !== 'pending') return false;

    processingWithdrawalRef.current.add(requestId);
    try {
      const now = Date.now();
      const sentNotif = await approveWithdrawalAndNotifyAuthor(requestId, req);

      setWithdrawalRequests((prev) => {
        const exists = prev.some((r) => r.id === requestId);
        if (exists) {
          return prev.map((r) =>
            r.id === requestId
              ? { ...r, status: 'approved', approvedAt: now, processedAt: now }
              : r
          );
        }
        return [
          { ...req, status: 'approved', approvedAt: now, processedAt: now },
          ...prev,
        ];
      });

      // Trừ ngay 1 trên thanh quản trị & xóa sạch cache đếm thông báo
      adjustAdminPendingCount('withdrawals', -1);

      if (req.authorId === user?.id || (user?.email && req.authorEmail?.toLowerCase() === user.email.toLowerCase())) {
        setUser((prev) => {
          if (!prev) return null;
          return {
            ...prev,
            notifications: [
              sentNotif,
              ...(prev.notifications || []).filter((n) => n.id !== sentNotif.id),
            ],
            unreadNotifCount: Math.max(0, Number(prev.unreadNotifCount ?? 0)) + 1,
          };
        });
      }

      setGlobalBanner({
        id: `banner-${Date.now()}`,
        type: 'success',
        message: `Đã duyệt thành công lệnh rút ${req.amountXu.toLocaleString('vi-VN')} xu (${req.amountVnd.toLocaleString('vi-VN')} VNĐ) cho ${req.authorName}. Thông báo đã được gửi tới người rút!`,
      });
      setTimeout(() => setGlobalBanner(null), 5000);
      return true;
    } catch (err) {
      console.error('Lỗi duyệt rút tiền:', err);
      setGlobalBanner({
        id: `banner-${Date.now()}`,
        type: 'error',
        message: 'Không thể duyệt yêu cầu rút tiền do lỗi kết nối. Vui lòng thử lại!',
      });
      setTimeout(() => setGlobalBanner(null), 5000);
      return false;
    } finally {
      processingWithdrawalRef.current.delete(requestId);
    }
  };

  // Admin rejects withdrawal payout and refunds Xu in Firestore using increment() (chống bấm đúp, hỗ trợ cả danh sách lọc theo tháng)
  const handleRejectWithdrawal = async (
    requestId: string,
    reason?: string,
    requestOverride?: WithdrawalRequest
  ): Promise<boolean> => {
    if (processingWithdrawalRef.current.has(requestId)) return false;
    const req = requestOverride || withdrawalRequests.find((r) => r.id === requestId);
    if (!req || req.status !== 'pending') return false;

    processingWithdrawalRef.current.add(requestId);
    try {
      const now = Date.now();
      await updateWithdrawalRequestStatusInFirestore(requestId, 'rejected', reason);
      setWithdrawalRequests((prev) => {
        const exists = prev.some((r) => r.id === requestId);
        if (exists) {
          return prev.map((r) =>
            r.id === requestId
              ? { ...r, status: 'rejected', rejectionReason: reason || '', processedAt: now }
              : r
          );
        }
        return [
          { ...req, status: 'rejected', rejectionReason: reason || '', processedAt: now },
          ...prev,
        ];
      });

      // Trừ ngay 1 trên thanh quản trị & xóa sạch cache đếm thông báo
      adjustAdminPendingCount('withdrawals', -1);

      const refundNotif: UserNotification = {
        id: `notif-reject-withdraw-${requestId}-${Date.now()}`,
        title: '❌ Yêu Cầu Rút Nhuận Bút Bị Từ Chối',
        message: `Yêu cầu rút ${formatXu(req.amountXu)} xu bị từ chối.${reason ? ` Lý do: ${reason}` : ''} Toàn bộ ${formatXu(req.amountXu)} xu đã được hoàn trả lại vào ví của bạn.`,
        type: 'payout',
        createdAt: Date.now(),
        isRead: false,
      };

      if (req.authorId) {
        await refundRejectedWithdrawalWithTransaction({
          userId: req.authorId,
          amountXu: req.amountXu,
          notifItem: refundNotif,
        });
      }

      if (req.authorId === user?.id) {
        setUser((prev) => {
          if (!prev) return null;
          return {
            ...prev,
            authorEarnedXu: (prev.authorEarnedXu || 0) + req.amountXu,
            notifications: [refundNotif, ...(prev.notifications || [])],
            unreadNotifCount: Math.max(0, Number(prev.unreadNotifCount ?? 0)) + 1,
          };
        });
        refreshUserData().catch(() => {});
      }
      return true;
    } catch (err) {
      console.error('Lỗi từ chối rút tiền:', err);
      return false;
    } finally {
      processingWithdrawalRef.current.delete(requestId);
    }
  };

  // Tạo đối tượng Novel dự phòng chuẩn kiểu dữ liệu
  const createFallbackNovel = (id: string, authorName: string): Novel => ({
    id,
    title: 'Truyện',
    author: authorName,
    description: '',
    coverImage: '',
    mainCategory: 'truyen-sang-tac',
    status: 'Đang ra',
    rating: 5,
    views: 1,
    dailyViews: 1,
    slug: `truyen-${id}`,
    fullBookPriceXu: 0,
    hasAudio: true,
    updatedAt: Date.now(),
    lastChapterUpdatedAt: Date.now(),
    lastUpdated: 'Vừa xong',
    totalChapters: 0,
    categories: ['all'],
    chapters: [],
  });

  // Author chapter editor & scheduler save handler
  const handleSaveChapterFromAuthor = async (novelId: string, chapterData: {
    title: string;
    number: number;
    content: string;
    isVip: boolean;
    priceXu: number;
    publishAt?: number;
    scheduledPublishAt?: number;
    status: 'draft' | 'pending' | 'published';
  }) => {
    const effectivePublishAt = chapterData.publishAt ?? chapterData.scheduledPublishAt;
    const newChapter: Chapter = {
      id: `${novelId}-c${chapterData.number}-${Date.now()}`,
      number: chapterData.number,
      title: chapterData.title,
      slug: `chuong-${chapterData.number}`,
      wordCount: (chapterData.content || '').split(/\s+/).filter(Boolean)?.length || 0,
      publishedDate: new Date().toISOString().split('T')[0],
      isVip: chapterData.isVip,
      priceXu: chapterData.isVip ? chapterData.priceXu : 0,
      content: chapterData.content,
      publishAt: effectivePublishAt,
      scheduledPublishAt: effectivePublishAt,
    };

    const currentNovel = (novels || []).find((n) => n.id === novelId) || (selectedNovel && selectedNovel.id === novelId ? selectedNovel : null);
    const existingChapters = Array.isArray(currentNovel?.chapters) ? currentNovel.chapters : [];
    const exists = existingChapters.some((c) => Number(c.number) === Number(chapterData.number));
    const chapters = exists
      ? (existingChapters || []).map((c) => (Number(c.number) === Number(chapterData.number) ? { ...c, ...newChapter } : c))
      : [...existingChapters, newChapter].sort((a, b) => Number(a.number) - Number(b.number));
    const nowTs = Date.now();
    const visibleChaps = chapters.filter((c) => isChapterVisibleToReader(c, false, nowTs));
    const scheduleSummary = computeNovelChapterScheduleSummary(chapters, nowTs);
    const isThisChapPublicNow = !newChapter.isHidden && !isChapterScheduledPending(newChapter, nowTs);
    const latestChap =
      visibleChaps.length > 0
        ? visibleChaps[visibleChaps.length - 1]
        : (chapters?.length || 0) > 0
        ? chapters[(chapters?.length || 0) - 1]
        : undefined;
    const latestPublishAt = getNovelLatestPublishAt(currentNovel, chapters) || undefined;

    const fallback = createFallbackNovel(novelId, user?.displayName || 'Tác giả');
    const prevUpdatedAt = currentNovel?.updatedAt || currentNovel?.createdAt || nowTs;
    const updatedNovelTarget: Novel = {
      ...(currentNovel || fallback),
      chapters,
      totalChapters: Math.max(currentNovel?.totalChapters || 0, chapters?.length || 0),
      latestChapterTitle:
        scheduleSummary.publicChapterCount > 0 && latestChap?.title
          ? (latestChap.title.startsWith('Chương') ? latestChap.title : `Chương ${latestChap.number}: ${latestChap.title}`)
          : scheduleSummary.publicChapterCount === 0
          ? 'Chưa có chương'
          : currentNovel?.latestChapterTitle,
      latestChapterNumber:
        scheduleSummary.publicChapterCount > 0
          ? (latestChap?.number ?? currentNovel?.latestChapterNumber)
          : 0,
      latestPublishAt,
      scheduledPublishAt: scheduleSummary.earliestFuturePublishAt ?? null,
      publicChapterCount: scheduleSummary.publicChapterCount,
      updatedAt: isThisChapPublicNow ? nowTs : prevUpdatedAt,
      lastChapterUpdatedAt: isThisChapPublicNow ? nowTs : (currentNovel?.lastChapterUpdatedAt || prevUpdatedAt),
      latestPublicUpdate: isThisChapPublicNow ? nowTs : currentNovel?.latestPublicUpdate,
      lastUpdated: isThisChapPublicNow ? 'Vừa xong' : (currentNovel?.lastUpdated || 'Đang hẹn giờ'),
    };

    setNovels((prev) => {
      const idx = prev.findIndex((n) => n.id === novelId);
      const updated = idx >= 0 ? prev.map((n) => (n.id === novelId ? updatedNovelTarget : n)) : [updatedNovelTarget, ...prev];
      saveNovelsToStorage(updated);
      return updated;
    });

    setSelectedNovel((curr) => (curr && curr.id === novelId ? updatedNovelTarget : curr));

    try {
      if (newChapter.content) {
        const chapPayload = JSON.stringify({
          content: newChapter.content,
          wordCount: newChapter.wordCount,
          audioUrl: newChapter.audioUrl || '',
          audioUrlMale: newChapter.audioUrlMale || '',
          audioUrlFemale: newChapter.audioUrlFemale || '',
        });
        const tsStr = String(Date.now());
        safeSetItem(makeChapterCacheKey(novelId, newChapter.number), chapPayload);
        safeSetItem(makeChapterCacheTsKey(novelId, newChapter.number), tsStr);
        safeSetItem(makeChapterCacheKey(novelId, newChapter.id), chapPayload);
        safeSetItem(makeChapterCacheTsKey(novelId, newChapter.id), tsStr);
      }
      // Gom thao tác ghi 1 chương và cập nhật metadata của truyện vào DUY NHẤT 1 WriteBatch
      await addSingleChapterToFirestore(novelId, newChapter, updatedNovelTarget);
    } catch (err) {
      console.warn('Could not sync chapter to Firestore:', err);
    }

    setUser((prev) => {
      if (!prev) return null;
      return {
        ...prev,
        notifications: [
          {
            id: `notif-${Date.now()}`,
            title: '📝 Đã Lưu Chương Truyện Mới',
            message: `Chương ${chapterData.number}: "${chapterData.title}" (${chapterData.isVip ? `VIP ${formatXu(chapterData.priceXu)} Xu` : 'Miễn phí'}${chapterData.scheduledPublishAt ? ' • Có hẹn giờ' : ''}) đã được lưu thành công!`,
            type: 'system',
            createdAt: Date.now(),
            isRead: false,
          },
          ...(prev.notifications || []),
        ],
      };
    });
  };

  // Cập nhật danh sách chương truyện khi NovelDetail tải trực tiếp từ Firestore
  const handleUpdateNovelChapters = (novelId: string, chapters: Chapter[]) => {
    const safeChaps = Array.isArray(chapters) ? chapters : [];
    setNovels((prev) => {
      const updated = (prev || []).map((n) => {
        if (n.id === novelId) {
          return {
            ...n,
            chapters: safeChaps,
            totalChapters: Math.max(n.totalChapters || 0, safeChaps?.length || 0),
          };
        }
        return n;
      });
      saveNovelsToStorage(updated);
      return updated;
    });

    if (selectedNovel && selectedNovel.id === novelId) {
      setSelectedNovel((curr) => (curr ? { ...curr, chapters: safeChaps, totalChapters: Math.max(curr.totalChapters || 0, safeChaps?.length || 0) } : null));
    }
  };

  // Batch chapter publishing handler (Đồng bộ Firestore thực & localStorage)
  const handleAddBatchChapters = async (
    novelId: string, 
    newChapters: Chapter[], 
    isCompleted?: boolean,
    onProgress?: (savedCount: number, totalCount: number) => void
  ) => {
    const safeNewChapters = Array.isArray(newChapters) ? newChapters : [];
    invalidateChapterPageCacheForNovel(novelId);
    const currentNovel = (novels || []).find((n) => n.id === novelId) || (selectedNovel && selectedNovel.id === novelId ? selectedNovel : null) || (batchUploadingNovel && batchUploadingNovel.id === novelId ? batchUploadingNovel : null);
    const existingChapters = (Array.isArray(currentNovel?.chapters) ? currentNovel.chapters : []).map((c) => ({
      ...c,
      content: '',
    }));

    const chapterMap = new Map<number, Chapter>();
    existingChapters.forEach((c) => chapterMap.set(Number(c.number), { ...c, content: '' }));
    safeNewChapters.forEach((c) => chapterMap.set(Number(c.number), {
      ...c,
      content: '', // Không chứa nội dung chữ trong state tổng để tối ưu bộ nhớ trình duyệt
    }));
    const combined = Array.from(chapterMap.values()).sort((a, b) => Number(a.number) - Number(b.number));
    const maxChapNum = combined.reduce((acc, c) => Math.max(acc, Number(c.number) || 0), 0);
    const nowTs = Date.now();
    const visibleCombined = combined.filter((c) => isChapterVisibleToReader(c, false, nowTs));
    const batchScheduleSummary = computeNovelChapterScheduleSummary(combined, nowTs);
    const hasAnyPublicNewChap = safeNewChapters.some(
      (c) => !c.isHidden && !isChapterScheduledPending(c, nowTs)
    );
    const latestChap =
      visibleCombined.length > 0
        ? visibleCombined[visibleCombined.length - 1]
        : combined[(combined?.length || 0) - 1];
    const latestPublishAt = getNovelLatestPublishAt(currentNovel, combined) || undefined;

    const fallback = createFallbackNovel(novelId, user?.displayName || 'Tác giả');
    const finalStatus = isCompleted !== undefined
      ? (isCompleted ? 'Hoàn thành' : 'Đang ra')
      : (currentNovel?.status || 'Đang ra');

    const totalCount = Math.max(currentNovel?.totalChapters || 0, combined?.length || 0, maxChapNum);
    const prevUpdatedAt = currentNovel?.updatedAt || currentNovel?.createdAt || nowTs;

    const updatedNovelTarget: Novel = {
      ...(currentNovel || fallback),
      status: finalStatus,
      chapters: combined,
      totalChapters: totalCount,
      latestChapterTitle:
        batchScheduleSummary.publicChapterCount > 0 && latestChap?.title
          ? (latestChap.title.startsWith('Chương') ? latestChap.title : `Chương ${latestChap.number}: ${latestChap.title}`)
          : batchScheduleSummary.publicChapterCount === 0
          ? 'Chưa có chương'
          : currentNovel?.latestChapterTitle || `Chương ${totalCount}`,
      latestChapterNumber:
        batchScheduleSummary.publicChapterCount > 0
          ? (latestChap?.number || currentNovel?.latestChapterNumber || totalCount)
          : 0,
      latestPublishAt,
      scheduledPublishAt: batchScheduleSummary.earliestFuturePublishAt ?? null,
      publicChapterCount: batchScheduleSummary.publicChapterCount,
      updatedAt: hasAnyPublicNewChap ? nowTs : prevUpdatedAt,
      lastChapterUpdatedAt: hasAnyPublicNewChap ? nowTs : (currentNovel?.lastChapterUpdatedAt || prevUpdatedAt),
      latestPublicUpdate: hasAnyPublicNewChap ? nowTs : currentNovel?.latestPublicUpdate,
      lastUpdated: hasAnyPublicNewChap ? 'Vừa xong' : (currentNovel?.lastUpdated || 'Đang hẹn giờ'),
    };

    setNovels((prev) => {
      const idx = prev.findIndex((n) => n.id === novelId);
      const updated = idx >= 0 ? prev.map((n) => (n.id === novelId ? updatedNovelTarget : n)) : [updatedNovelTarget, ...prev];
      saveNovelsToStorage(updated);
      return updated;
    });

    setSelectedNovel((curr) => (curr && curr.id === novelId ? updatedNovelTarget : curr));
    setBatchUploadingNovel(updatedNovelTarget);
    setBatchProgress({ active: true, novelTitle: updatedNovelTarget.title, saved: 1, total: safeNewChapters?.length || 0 });

    try {
      await saveBatchChaptersToFirestore(updatedNovelTarget, safeNewChapters, (saved, total) => {
        setBatchProgress((prev) => (prev ? { ...prev, saved, total } : null));
        if (onProgress) onProgress(saved, total);
      });
      clearNovelsStorageCache();
      setBatchProgress(null);
      showGlobalBanner(`🎉 Đã tải lên và lưu thành công ${safeNewChapters?.length || 0} chương mới vào "${updatedNovelTarget.title}"!`, 'success');
    } catch (err: any) {
      setBatchProgress(null);
      console.error('Lỗi đồng bộ hàng loạt chương lên Firestore:', err);
      showGlobalBanner(`Lưu ý kết nối: ${err?.message || 'Đường truyền mạng bị chậm'}. Dữ liệu các chương đã lưu an toàn trên máy của bạn, bạn có thể bấm lưu lại ngay mà không cần phải chờ!`, 'error');
      throw err;
    }
  };

  // Novel Submission from reader/author handler: Ghi thẳng lên Firestore collection "novel_submissions"
  // và nếu là đơn đăng ký Editor/Tác giả thì ghi thẳng lên "creator_applications"
  const handleSubmitNovelForApproval = async (subData: any) => {
    const submissionPayload = {
      ...subData,
      submittedBy: {
        userId: user?.id || 'usr-guest',
        userName: user?.displayName || subData.author || 'Tác giả',
        userEmail: user?.email || '',
      },
    };

    try {
      const createdSub = await submitNovelSubmissionToFirestore(submissionPayload);

      // Khi user gửi form đăng ký Editor/Tác giả, gọi hàm ghi thẳng dữ liệu lên collection creator_applications
      if (subData.isCreatorApplication) {
        await submitApplicationToFirestore({
          userId: user?.id || 'usr-guest',
          userName: user?.displayName || subData.author || 'Tác giả',
          userEmail: user?.email || '',
          roleType: Array.isArray(subData.publisherRoles) && subData.publisherRoles.includes('both') ? 'both' : ((Array.isArray(subData.publisherRoles) && subData.publisherRoles[0]) || 'author'),
          penName: subData.author || user?.displayName || 'Tác giả',
          bankInfo: subData.bankInfo || {
            bankName: '',
            accountNumber: '',
            accountHolder: '',
          },
          sampleNovel: {
            title: subData.title || '',
            mainCategory: subData.mainCategory || 'truyen-nam',
            categories: Array.isArray(subData.categories) ? subData.categories : ['Tổng Hợp'],
            description: subData.description || '',
            coverImage: subData.coverImage || '',
            chapters: Array.isArray(subData.chapters) ? subData.chapters : [],
          },
        }).catch((appErr) => {
          console.warn('Lỗi lưu đơn creator_applications vào Firestore:', appErr);
        });
      }

      if (createdSub) {
        setNovelSubmissions((prev) => [createdSub, ...prev.filter((s) => s.id !== createdSub.id)]);
        if (checkIsAdmin(user?.email) || user?.role === 'admin') {
          adjustAdminPendingCount('submissions', 1);
        } else {
          clearAdminPendingCountsCache();
        }
      }

      // Thông báo chúc mừng gửi bản thảo thành công vào hòm thư
      setUser((prev) => {
        if (!prev) return null;
        return {
          ...prev,
          notifications: [
            {
              id: `notif-${Date.now()}`,
              title: '📤 Đã Gửi Bản Thảo Duyệt',
              message: `Tác phẩm "${subData.title}" đã được gửi lên Ban Quản Trị Đạo Tâm để kiểm duyệt. Kết quả sẽ được cập nhật sớm nhất!`,
              type: 'system',
              createdAt: Date.now(),
              isRead: false,
            },
            ...(prev.notifications || []),
          ],
        };
      });
    } catch (err) {
      console.error('Lỗi gửi bản thảo / đơn đăng ký lên Firestore:', err);
      throw err;
    }
  };

  // Direct Publish novel by Author / Admin handler: Ghi thẳng vào collection novels bằng WriteBatch
  const handleDirectPublishNovel = async (newNovel: Novel) => {
    const resolvedUid =
      newNovel.uploaderId ||
      newNovel.authorId ||
      newNovel.submittedBy?.userId ||
      (auth.currentUser?.uid && auth.currentUser.uid !== 'guest' ? auth.currentUser.uid : '') ||
      activeUser.id;
    const resolvedEmail =
      newNovel.uploaderEmail ||
      newNovel.authorEmail ||
      newNovel.submittedBy?.userEmail ||
      auth.currentUser?.email ||
      activeUser.email ||
      '';
    const accountDisplayName =
      (activeUser?.displayName && activeUser.displayName !== 'Khách Độc Truyện'
        ? activeUser.displayName.trim()
        : '') ||
      (auth.currentUser?.displayName ? auth.currentUser.displayName.trim() : '');
    const resolvedName =
      newNovel.uploaderName ||
      accountDisplayName ||
      (getNovelUploaderName(newNovel) !== 'Người đăng truyện'
        ? getNovelUploaderName(newNovel)
        : '') ||
      newNovel.author ||
      'Người đăng truyện';

    newNovel.uploaderId = resolvedUid;
    newNovel.uploaderName = resolvedName;
    newNovel.uploaderEmail = resolvedEmail;
    newNovel.creatorId = newNovel.creatorId || resolvedUid;
    newNovel.creatorName = newNovel.creatorName || resolvedName;
    newNovel.creatorEmail = newNovel.creatorEmail || resolvedEmail;
    newNovel.createdBy = newNovel.createdBy || resolvedUid;
    newNovel.userId = newNovel.userId || resolvedUid;
    newNovel.authorId = newNovel.authorId || resolvedUid;
    newNovel.authorEmail = newNovel.authorEmail || resolvedEmail;

    setNovels((prev) => [newNovel, ...prev.filter((n) => n.id !== newNovel.id)]);
    try {
      if (Array.isArray(newNovel.chapters) && (newNovel.chapters?.length || 0) > 0) {
        await saveNovelWithInitialChaptersBatch(newNovel, newNovel.chapters);
      } else {
        await saveNovelToFirestore(newNovel, { syncChapters: false });
      }
      invalidateUserOwnedNovelsCache();
      clearNovelsStorageCache();
      // CHỈ bắn thông báo cho độc giả nếu truyện không ở trạng thái tạm ẩn và đã công khai
      if (!newNovel.isHidden && isNovelPubliclyVisible(newNovel)) {
        notifyFollowersOfNewNovel(newNovel.author, newNovel.title, newNovel.id, {
          creatorId: resolvedUid,
          creatorEmail: resolvedEmail,
          editorName: newNovel.editor,
          submittedByUserName: newNovel.submittedBy?.userName,
          displayLabel: resolvedName,
        }).catch((err) => {
          console.error('Lỗi gửi thông báo cho follower:', err);
        });
      }
    } catch (err) {
      console.warn('Could not save novel to Firestore:', err);
    }
  };

  const handleMarkAllNotificationsRead = async () => {
    if (!user || !user.id || user.id === 'guest') return;
    const updated = (user.notifications || []).map((n) => ({ ...n, isRead: true }));
    setUser((prev) => (prev ? { ...prev, notifications: updated, unreadNotifCount: 0 } : null));
    const targetUid = auth.currentUser?.uid || user.id;
    const alternateDocId = user.id !== targetUid ? user.id : undefined;
    try {
      await Promise.all([
        updateUserState(user.id, { notifications: updated, unreadNotifCount: 0 }),
        markNotificationsCollectionAsRead(targetUid, alternateDocId),
        resetUserUnreadNotifCount(user.id, auth.currentUser?.uid, user.email),
      ]);
    } catch (err) {
      console.error('Lỗi cập nhật đã đọc thông báo lên Firestore:', err);
    }
  };

  // Admin approves a novel submission -> converts to a live Novel and updates Firestore
  const handleApproveNovelSubmission = async (submissionId: string) => {
    let sub = novelSubmissions.find((s) => s.id === submissionId);
    if (!sub) {
      try {
        const subSnap = await getDoc(doc(db, 'novel_submissions', submissionId));
        if (subSnap.exists()) {
          sub = { ...(subSnap.data() as NovelSubmission), id: subSnap.id };
        }
      } catch (err) {
        console.warn('Không thể tải bản thảo từ Firestore khi duyệt:', err);
      }
    }
    if (!sub) return;

    try {
      setNovelSubmissions((prev) =>
        prev.map((s) => (s.id === submissionId ? { ...s, status: 'approved' } : s))
      );
      // Trừ ngay 1 trên thanh quản trị & xóa sạch cache đếm thông báo (cả duyệt truyện & duyệt tác giả)
      adjustAdminPendingCount('submissions', -1);

      const slug = sub.title
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^\w\s-]/g, '')
        .replace(/\s+/g, '-');

      const novelId = `novel-${Date.now()}`;
      const draftChaptersList: SubmissionChapterDraft[] = filterOutDummyChapters(
        Array.isArray(sub?.chapters) ? sub.chapters : []
      );

      const approvedChapters: Chapter[] = (draftChaptersList || []).map((dc) => {
        const { isVip, priceXu } = calculateChapterVip(dc.number, draftChaptersList?.length || 0);
        return {
          id: `${novelId}-c${dc.number}`,
          number: dc.number,
          title: dc.title,
          slug: `chuong-${dc.number}`,
          wordCount: dc.wordCount || (dc.content ? dc.content.split(/\s+/).filter(Boolean)?.length || 0 : 0),
          publishedDate: new Date().toISOString().split('T')[0],
          isVip,
          priceXu,
          content: dc.content,
        };
      });

      const uploaderUid = sub.uploaderId || sub.submittedBy?.userId || '';
      const uploaderEmailVal = sub.uploaderEmail || sub.submittedBy?.userEmail || '';
      const uploaderDisplayName =
        sub.uploaderName || sub.submittedBy?.userName || sub.editor || sub.author || 'Người đăng truyện';
      const approvedYoutubeEpisodes = Array.isArray(sub.youtubeEpisodes)
        ? sub.youtubeEpisodes
            .filter((ep) => ep && typeof ep.url === 'string' && ep.url.trim())
            .map((ep, idx) => ({
              title: typeof ep.title === 'string' && ep.title.trim() ? ep.title.trim() : `Tập ${idx + 1}`,
              url: ep.url.trim(),
            }))
        : [];
      const hasAnyApprovedYoutube =
        approvedYoutubeEpisodes.length > 0 ||
        Boolean(typeof sub.youtubeVideoId === 'string' && sub.youtubeVideoId.trim()) ||
        Boolean(typeof sub.youtubeUrl === 'string' && sub.youtubeUrl.trim());

      const approvedNovel: Novel = {
        id: novelId,
        title: sub.title,
        slug: `${slug}-${novelId}`,
        author: sub.author,
        editor: sub.editor,
        publisherRoles: sub.publisherRoles,
        isExclusive: sub.isExclusive,
        royaltyRate: sub.royaltyRate || (sub.publisherRoles?.includes('author') ? 0.98 : 0.90),
        coverImage: sub.coverImage,
        mainCategory: sub.mainCategory,
        isOriginal: sub.mainCategory === 'truyen-sang-tac',
        isShortStory: Boolean(sub.isShortStory),
        youtubeEpisodes: approvedYoutubeEpisodes,
        youtubeVideoId:
          typeof sub.youtubeVideoId === 'string' ? sub.youtubeVideoId.trim() : '',
        youtubeUrl:
          approvedYoutubeEpisodes[0]?.url ||
          (typeof sub.youtubeUrl === 'string' ? sub.youtubeUrl.trim() : ''),
        isYoutubeVipLocked: Boolean(hasAnyApprovedYoutube && sub.isYoutubeVipLocked),
        status: 'Đang ra',
        isHidden: Boolean(sub.isHidden),
        publishStatus: sub.isHidden ? 'hidden' : 'published',
        isHot: true,
        totalChapters: approvedChapters?.length || 0,
        ...(() => {
          const summary = computeNovelChapterScheduleSummary(approvedChapters);
          return {
            publicChapterCount: summary.publicChapterCount,
            scheduledPublishAt: summary.earliestFuturePublishAt ?? null,
            latestPublicUpdate: summary.latestPublicChapterPublishAt,
          };
        })(),
        views: 0,
        dailyViews: 0,
        rating: 5.0,
        categories: sub.categories,
        description: sub.description,
        translator: sub.editor || sub.submittedBy?.userName,
        updatedAt: Date.now(),
        lastChapterUpdatedAt: Date.now(),
        lastUpdated: 'Vừa duyệt xong',
        hasAudio: true,
        fullBookPriceXu: 120,
        fullBookDiscountPriceXu: 85,
        chapters: approvedChapters,
        submittedBy: sub.submittedBy,
        uploaderId: uploaderUid,
        uploaderName: uploaderDisplayName,
        uploaderEmail: uploaderEmailVal,
        creatorId: uploaderUid,
        creatorName: uploaderDisplayName,
        creatorEmail: uploaderEmailVal,
        createdBy: uploaderUid,
        userId: uploaderUid,
        authorId: uploaderUid,
        authorEmail: uploaderEmailVal,
      };

      setNovels((prev) => [approvedNovel, ...prev.filter((n) => n.id !== approvedNovel.id)]);

      // Batch Write cho luật 5 chương: gom 1 thao tác ghi truyện, 5 thao tác ghi chương và cập nhật submission vào chung 1 luồng WriteBatch
      await saveNovelWithInitialChaptersBatch(approvedNovel, approvedChapters, submissionId);
      invalidateUserOwnedNovelsCache();
      clearNovelsStorageCache();

      // Gửi thông báo cho tất cả độc giả đang theo dõi tác giả / nhà đăng truyện (chỉ khi truyện công khai)
      if (!approvedNovel.isHidden && isNovelPubliclyVisible(approvedNovel)) {
        notifyFollowersOfNewNovel(sub.author, sub.title, approvedNovel.id, {
          creatorId: sub.submittedBy?.userId,
          creatorEmail: sub.submittedBy?.userEmail,
          editorName: sub.editor,
          submittedByUserName: sub.submittedBy?.userName,
          displayLabel: sub.editor || sub.submittedBy?.userName || sub.author,
        }).catch((err) => {
          console.error('Lỗi gửi thông báo cho follower:', err);
        });
      }

      // Nâng cấp quyền tác giả & gửi thông báo phê duyệt vào tài khoản người nộp trong Firestore
      if (sub.submittedBy?.userId || sub.submittedBy?.userEmail) {
        await upgradeAuthorAndSendNotification(
          sub.submittedBy?.userId || '',
          sub.submittedBy?.userEmail || '',
          sub.title,
          approvedNovel.id,
          sub.bankInfo
        ).catch((err) => console.error('Lỗi upgradeAuthorAndSendNotification:', err));
      }

      // Nếu người đăng nhập hiện tại chính là tác giả (hoặc cùng email hoặc cùng tên), cập nhật state tức thì
      const isCurrentUser = 
        (user?.id && user.id === sub.submittedBy?.userId) ||
        (user?.email && sub.submittedBy?.userEmail && user.email.toLowerCase().trim() === sub.submittedBy.userEmail.toLowerCase().trim()) ||
        (activeUser?.id && activeUser.id === sub.submittedBy?.userId) ||
        (activeUser?.email && sub.submittedBy?.userEmail && activeUser.email.toLowerCase().trim() === sub.submittedBy.userEmail.toLowerCase().trim()) ||
        (activeUser?.displayName && sub.author && activeUser.displayName.toLowerCase().trim() === sub.author.toLowerCase().trim());

      if (isCurrentUser) {
        setUser((prev) => {
          if (!prev) return null;
          const isEmailAdmin = checkIsAdmin(prev.email);
          const nextRole = isEmailAdmin ? 'admin' : 'author';
          const updated: UserProfile = {
            ...prev,
            role: nextRole,
            bankInfo: sub.bankInfo || prev.bankInfo,
            notifications: [
              {
                id: `approved-${Date.now()}`,
                title: '🎉 Bản thảo truyện đã được Admin phê duyệt',
                message: `Chúc mừng bạn! Bản thảo tác phẩm "${sub.title}" đã được Admin phê duyệt và xuất bản chính thức trên Đạo Tâm! Tài khoản của bạn đã được nâng cấp quyền Tác Giả / Editor.`,
                type: 'novel_approved',
                createdAt: Date.now(),
                isRead: false,
                novelId: approvedNovel.id,
              },
              ...(prev.notifications || []),
            ],
            unreadNotifCount: Math.max(0, Number(prev.unreadNotifCount ?? 0)) + 1,
          };
          return updated;
        });
      }
    } catch (err) {
      console.error('Lỗi duyệt bản thảo:', err);
    }
  };

  const handleRejectNovelSubmission = async (submissionId: string, reason?: string) => {
    const sub = novelSubmissions.find((s) => s.id === submissionId);
    try {
      if (sub && (sub.submittedBy?.userId || sub.submittedBy?.userEmail)) {
        await rejectNovelSubmissionAndNotify(
          submissionId,
          sub.submittedBy.userId || '',
          sub.submittedBy.userEmail || '',
          sub.title,
          reason
        );
      } else {
        await updateNovelSubmissionStatusInFirestore(submissionId, 'rejected', reason);
      }
      setNovelSubmissions((prev) =>
        prev.map((s) => (s.id === submissionId ? { ...s, status: 'rejected', rejectionReason: reason } : s))
      );
      // Trừ ngay 1 trên thanh quản trị & xóa sạch cache đếm thông báo (cả từ chối truyện & đơn tác giả)
      adjustAdminPendingCount('submissions', -1);

      // Nếu tài khoản hiện tại chính là người bị từ chối, cập nhật thông báo và giữ nguyên quyền reader
      const isCurrentUser =
        (user?.id && user.id === sub?.submittedBy?.userId) ||
        (user?.email && sub?.submittedBy?.userEmail && user.email.toLowerCase().trim() === sub.submittedBy.userEmail.toLowerCase().trim());
      if (isCurrentUser) {
        setUser((prev) => {
          if (!prev) return null;
          return {
            ...prev,
            role: prev.role === 'admin' ? 'admin' : 'reader',
            notifications: [
              {
                id: `rejected-${Date.now()}`,
                title: 'Thông báo xét duyệt truyện',
                message: `Truyện của bạn đã bị từ chối với lý do: ${reason || 'Chưa đạt tiêu chuẩn kiểm duyệt nội dung của Đạo Tâm'}`,
                type: 'system',
                createdAt: Date.now(),
                isRead: false,
              },
              ...(prev.notifications || []),
            ],
            unreadNotifCount: Math.max(0, Number(prev.unreadNotifCount ?? 0)) + 1,
          };
        });
      }
    } catch (err) {
      console.error('Lỗi từ chối bản thảo:', err);
    }
  };

  const handleHideNovelSubmission = async (submissionId: string) => {
    await updateNovelSubmissionStatusInFirestore(submissionId, 'hidden', 'BQT đã ẩn khỏi hàng đợi');
    setNovelSubmissions((prev) =>
      prev.map((s) => (s.id === submissionId ? { ...s, status: 'hidden' as any } : s))
    );
    adjustAdminPendingCount('submissions', -1);
  };

  const handleDeleteNovelSubmission = async (submissionId: string) => {
    await deleteNovelSubmissionFromFirestore(submissionId);
    setNovelSubmissions((prev) => prev.filter((s) => s.id !== submissionId));
    adjustAdminPendingCount('submissions', -1);
  };

  // Chống bấm đúp khi ẩn/hiện truyện (1 lần bấm = đúng 1 updateDoc, 0 lượt đọc tải lại)
  const togglingHideNovelIdsRef = useRef<Set<string>>(new Set());
  const [togglingHideNovelIds, setTogglingHideNovelIds] = useState<Set<string>>(new Set());

  // Ẩn hoặc Hiện truyện (Dành cho Quản Trị Viên & Chủ truyện)
  const handleToggleHideNovel = async (novelId: string) => {
    if (!novelId || togglingHideNovelIdsRef.current.has(novelId)) return;

    const targetNovel = novels.find((n) => n.id === novelId) || (selectedNovel?.id === novelId ? selectedNovel : null);
    const prevHiddenState = Boolean(targetNovel?.isHidden);
    const nextHiddenState = !prevHiddenState;
    const novelTitle = targetNovel?.title || novelId;

    togglingHideNovelIdsRef.current.add(novelId);
    setTogglingHideNovelIds(new Set(togglingHideNovelIdsRef.current));

    const applyHiddenState = (hiddenVal: boolean) => {
      setNovels((prev) => {
        const next = prev.map((n) => {
          if (n.id === novelId) {
            return {
              ...n,
              isHidden: hiddenVal,
              publishStatus: (hiddenVal ? 'hidden' : 'published') as 'hidden' | 'published',
            };
          }
          return n;
        });
        saveNovelsToStorage(next);
        return next;
      });

      setSelectedNovel((prev) =>
        prev && prev.id === novelId
          ? {
              ...prev,
              isHidden: hiddenVal,
              publishStatus: hiddenVal ? 'hidden' : 'published',
            }
          : prev
      );
    };

    applyHiddenState(nextHiddenState);

    try {
      await toggleHideNovelInFirestore(novelId, nextHiddenState);
      showGlobalBanner(
        nextHiddenState 
          ? `Đã ẩn truyện "${novelTitle}" khỏi độc giả thành công!` 
          : `Đã hiển thị lại truyện "${novelTitle}" công khai!`,
        'success'
      );
    } catch (err: any) {
      // Hoàn tác state nếu Firestore cập nhật thất bại
      applyHiddenState(prevHiddenState);
      console.warn('Could not toggle hide novel in Firestore:', err);
      showGlobalBanner(`Lỗi khi cập nhật trạng thái ẩn/hiện: ${err?.message || 'Thất bại'}`, 'error');
    } finally {
      togglingHideNovelIdsRef.current.delete(novelId);
      setTogglingHideNovelIds(new Set(togglingHideNovelIdsRef.current));
    }
  };

  // Xóa vĩnh viễn truyện khỏi hệ thống (Dành cho Quản Trị Viên & Tác giả)
  const handleDeleteNovel = async (novelId: string) => {
    const targetNovel = novels.find((n) => n.id === novelId) || (selectedNovel?.id === novelId ? selectedNovel : null);
    const novelTitle = targetNovel?.title || 'bộ truyện';
    deletingNovelIdsRef.current.add(novelId);
    if (targetNovel?.slug) deletingNovelIdsRef.current.add(targetNovel.slug);

    setNovels((prev) => {
      const next = prev.filter((n) => n.id !== novelId && (!targetNovel?.slug || n.slug !== targetNovel.slug));
      saveNovelsToStorage(next);
      return next;
    });
    if (selectedNovel && selectedNovel.id === novelId) {
      setSelectedNovel(null);
      setSelectedChapter(null);
      navigate('/');
    }
    try {
      await deleteNovelFromFirestore(novelId, {
        slug: targetNovel?.slug,
        title: targetNovel?.title,
        totalChapters: targetNovel?.totalChapters,
      });
      invalidateUserOwnedNovelsCache();
      clearNovelsStorageCache();
      showGlobalBanner(`Đã xóa vĩnh viễn "${novelTitle}" và toàn bộ dữ liệu chương thành công!`, 'success');
      setTimeout(() => {
        deletingNovelIdsRef.current.delete(novelId);
        if (targetNovel?.slug) deletingNovelIdsRef.current.delete(targetNovel.slug);
      }, 10000);
    } catch (err: any) {
      console.warn('Could not delete novel from Firestore:', err);
      showGlobalBanner(`Có lỗi khi xóa bộ truyện: ${err?.message || 'Thất bại'}`, 'error');
      deletingNovelIdsRef.current.delete(novelId);
      if (targetNovel?.slug) deletingNovelIdsRef.current.delete(targetNovel.slug);
    }
  };

  // Chuyển sang TRANG Chỉnh sửa Truyện & Chương trong web (nền trắng, chữ đen/hồng, không phải popup)
  const handleOpenEditNovel = (novel: Novel) => {
    setEditingNovel(novel);
    setIsEditNovelOpen(false);
    setIsAdminOpen(false);
    setSelectedNovel(null);
    setSelectedChapter(null);
    setSelectedCreator(null);
    setActivePageView('edit-novel');
    navigate(`/truyen/${novel.slug || novel.id}/chinh-sua`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Chuyển sang TRANG Đăng Nhiều Chương trong web (cấu trúc dán nhanh, set 0 xu hoặc set VIP từ chương X, set lẻ từng chương)
  const handleOpenBatchUpload = (novel: Novel) => {
    setBatchUploadingNovel(novel);
    setPublishingChapterNovel(null);
    setEditingNovel(null);
    setIsEditNovelOpen(false);
    setIsAdminOpen(false);
    setSelectedNovel(null);
    setSelectedChapter(null);
    setSelectedCreator(null);
    setActivePageView('batch-upload');
    navigate(`/truyen/${novel.slug || novel.id}/dang-nhieu-chuong`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Chuyển sang TRANG Đăng Chương Mới (Tự động tính số thứ tự chương tiếp theo, hiện form soạn chương mới)
  const handleOpenPublishChapter = (novel: Novel) => {
    setPublishingChapterNovel(novel);
    setBatchUploadingNovel(null);
    setEditingNovel(null);
    setManagingChaptersNovel(null);
    setEditingChapterTarget(null);
    setIsEditNovelOpen(false);
    setIsAdminOpen(false);
    setSelectedNovel(null);
    setSelectedChapter(null);
    setSelectedCreator(null);
    setActivePageView('publish-chapter');
    navigate(`/truyen/${novel.slug || novel.id}/dang-chuong`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Chuyển sang TRANG 1: Danh sách chương của tác phẩm (TUYỆT ĐỐI KHÔNG nhảy sang trang đọc truyện hay mở modal)
  const handleOpenAuthorChapterList = (novel: Novel) => {
    setManagingChaptersNovel(novel);
    setEditingChapterTarget(null);
    setBatchUploadingNovel(null);
    setPublishingChapterNovel(null);
    setEditingNovel(null);
    setIsEditNovelOpen(false);
    setIsAdminOpen(false);
    setSelectedNovel(null);
    setSelectedChapter(null);
    setSelectedCreator(null);
    setActivePageView('author-chapters');
    navigate(`/truyen/${novel.slug || novel.id}/danh-sach-chuong`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Chuyển sang TRANG 2: Chỉnh sửa chương (TUYỆT ĐỐI KHÔNG dùng modal)
  const handleOpenAuthorEditChapter = (
    novel: Novel,
    chapter: Chapter,
    allChapters?: Chapter[]
  ) => {
    setManagingChaptersNovel(novel);
    setEditingChapterTarget(chapter);
    if (Array.isArray(allChapters) && allChapters.length > 0) {
      setEditingChapterPool(allChapters);
    } else if (Array.isArray(novel.chapters) && novel.chapters.length > 0) {
      setEditingChapterPool(novel.chapters);
    }
    setBatchUploadingNovel(null);
    setPublishingChapterNovel(null);
    setEditingNovel(null);
    setIsEditNovelOpen(false);
    setIsAdminOpen(false);
    setSelectedNovel(null);
    setSelectedChapter(null);
    setSelectedCreator(null);
    setActivePageView('author-edit-chapter');
    navigate(`/truyen/${novel.slug || novel.id}/chuong/${chapter.number}/chinh-sua`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Chuyển sang TRANG RIÊNG phát Audio/Video YouTube (/truyen/:id/youtube) - tái sử dụng dữ liệu sẵn có (0 lượt đọc Firebase thêm)
  const handleOpenYouTubePage = (novel: Novel) => {
    const slugOrId = (novel.slug && novel.slug.trim()) || normalizeStoryId(novel.id) || novel.id;
    setYoutubePlayerNovel(novel);
    setSelectedNovel(null);
    setSelectedChapter(null);
    setSelectedCreator(null);
    setIsResolvingRoute(false);
    setRouteError(null);
    setActivePageView('youtube-player');
    navigate(`/truyen/${slugOrId}/youtube`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Đồng bộ state cục bộ & cache sau khi chỉnh sửa/xóa chương tại 2 trang Quản lý chương
  const handleSyncAuthorNovelChapters = (
    novelId: string,
    updatedChapters: Chapter[],
    savedChapter?: Chapter
  ) => {
    const sorted = [...(updatedChapters || [])].sort((a, b) => Number(a.number) - Number(b.number));
    const latestChap = sorted[sorted.length - 1];
    const nextLatestTitle = latestChap
      ? latestChap.title?.startsWith('Chương')
        ? latestChap.title
        : `Chương ${latestChap.number}: ${latestChap.title}`
      : 'Chưa có chương';

    setEditingChapterPool(sorted);
    if (savedChapter) {
      setEditingChapterTarget(savedChapter);
      if (typeof savedChapter.content === 'string' && savedChapter.content.trim().length > 0) {
        const chapPayload = JSON.stringify({
          content: savedChapter.content,
          wordCount: savedChapter.wordCount || 0,
          audioUrl: savedChapter.audioUrl || '',
          audioUrlMale: savedChapter.audioUrlMale || '',
          audioUrlFemale: savedChapter.audioUrlFemale || '',
        });
        const tsStr = String(Date.now());
        safeSetItem(makeChapterCacheKey(novelId, savedChapter.number), chapPayload);
        safeSetItem(makeChapterCacheTsKey(novelId, savedChapter.number), tsStr);
        safeSetItem(makeChapterCacheKey(novelId, savedChapter.id), chapPayload);
        safeSetItem(makeChapterCacheTsKey(novelId, savedChapter.id), tsStr);
      }
    }

    const nowMs = Date.now();
    const scheduleSummary = computeNovelChapterScheduleSummary(sorted, nowMs);
    const savedIsFutureScheduled = Boolean(
      savedChapter &&
      typeof savedChapter.publishAt === 'number' &&
      savedChapter.publishAt > nowMs
    );

    const patchNovel = (n: Novel): Novel => ({
      ...n,
      chapters: sorted,
      totalChapters: sorted.length,
      publicChapterCount: scheduleSummary.publicChapterCount,
      scheduledPublishAt: scheduleSummary.earliestFuturePublishAt ?? null,
      latestPublicUpdate:
        scheduleSummary.latestPublicChapterPublishAt ?? n.latestPublicUpdate,
      latestChapterNumber: latestChap ? Number(latestChap.number) : 0,
      latestChapterTitle: nextLatestTitle,
      updatedAt:
        savedIsFutureScheduled || scheduleSummary.publicChapterCount === 0
          ? n.updatedAt || nowMs
          : nowMs,
    });

    setNovels((prev) => {
      const next = (prev || []).map((n) => (n.id === novelId ? patchNovel(n) : n));
      saveNovelsToStorage(next);
      return next;
    });
    setManagingChaptersNovel((prev) => (prev && prev.id === novelId ? patchNovel(prev) : prev));
    setSelectedNovel((prev) => (prev && prev.id === novelId ? patchNovel(prev) : prev));
  };

  // Xuất bản chương mới cho bộ truyện (Đồng bộ vào State, localStorage và máy chủ)
  const handlePublishNewChapter = async (novelId: string, chapterData: {
    title: string;
    number: number;
    content: string;
    isVip: boolean;
    priceXu: number;
    authorNote?: string;
    publishAt?: number;
    scheduledPublishAt?: number;
  }, isCompleted?: boolean) => {
    const effectivePublishAt = chapterData.publishAt ?? chapterData.scheduledPublishAt;
    const newChapter: Chapter = {
      id: `${novelId}-c${chapterData.number}`,
      number: chapterData.number,
      title: chapterData.title,
      slug: `chuong-${chapterData.number}`,
      wordCount: chapterData.content.split(/\s+/).filter(Boolean).length,
      publishedDate: new Date().toISOString().split('T')[0],
      isVip: chapterData.isVip,
      priceXu: chapterData.isVip ? chapterData.priceXu : 0,
      content: chapterData.content,
      authorNote: chapterData.authorNote,
      publishAt: effectivePublishAt,
      scheduledPublishAt: effectivePublishAt,
    };

    invalidateChapterPageCacheForNovel(novelId);
    const currentNovel = (novels || []).find((n) => n.id === novelId) 
      || (selectedNovel && selectedNovel.id === novelId ? selectedNovel : null) 
      || (publishingChapterNovel && publishingChapterNovel.id === novelId ? publishingChapterNovel : null);

    let existingChapters = Array.isArray(currentNovel?.chapters) ? currentNovel.chapters : [];
    if ((existingChapters?.length || 0) < (currentNovel?.totalChapters || 0)) {
      try {
        const fetched = await fetchChaptersForNovel(novelId);
        if (Array.isArray(fetched) && fetched.length > (existingChapters?.length || 0)) {
          existingChapters = fetched;
        }
      } catch (e) {}
    }

    const exists = (existingChapters || []).some((c) => Number(c.number) === Number(chapterData.number));
    const mergedChapters = exists
      ? (existingChapters || []).map((c) => (Number(c.number) === Number(chapterData.number) ? { ...c, ...newChapter } : c))
      : [...(existingChapters || []), newChapter].sort((a, b) => Number(a.number) - Number(b.number));

    const nowTs = Date.now();
    const visibleMerged = mergedChapters.filter((c) => isChapterVisibleToReader(c, false, nowTs));
    const singleScheduleSummary = computeNovelChapterScheduleSummary(mergedChapters, nowTs);
    const isNewChapPublicNow = !newChapter.isHidden && !isChapterScheduledPending(newChapter, nowTs);
    const latestChap =
      visibleMerged.length > 0
        ? visibleMerged[visibleMerged.length - 1]
        : mergedChapters[(mergedChapters?.length || 0) - 1];
    const latestPublishAt = getNovelLatestPublishAt(currentNovel, mergedChapters) || undefined;

    const finalStatus = isCompleted !== undefined
      ? (isCompleted ? 'Hoàn thành' : 'Đang ra')
      : (currentNovel?.status || 'Đang ra');

    const totalCount = Math.max(currentNovel?.totalChapters || 0, mergedChapters?.length || 0, chapterData.number);
    const prevUpdatedAt = currentNovel?.updatedAt || currentNovel?.createdAt || nowTs;

    const fallback = createFallbackNovel(novelId, user?.displayName || 'Tác giả');
    const updatedNovelTarget: Novel = {
      ...(currentNovel || fallback),
      status: finalStatus,
      chapters: mergedChapters,
      totalChapters: totalCount,
      latestChapterTitle:
        singleScheduleSummary.publicChapterCount > 0 && latestChap?.title
          ? (latestChap.title.startsWith('Chương') ? latestChap.title : `Chương ${latestChap.number}: ${latestChap.title}`)
          : singleScheduleSummary.publicChapterCount === 0
          ? 'Chưa có chương'
          : currentNovel?.latestChapterTitle || `Chương ${chapterData.number}: ${chapterData.title}`,
      latestChapterNumber:
        singleScheduleSummary.publicChapterCount > 0
          ? (latestChap?.number || currentNovel?.latestChapterNumber || chapterData.number)
          : 0,
      latestPublishAt,
      scheduledPublishAt: singleScheduleSummary.earliestFuturePublishAt ?? null,
      publicChapterCount: singleScheduleSummary.publicChapterCount,
      updatedAt: isNewChapPublicNow ? nowTs : prevUpdatedAt,
      lastChapterUpdatedAt: isNewChapPublicNow ? nowTs : (currentNovel?.lastChapterUpdatedAt || prevUpdatedAt),
      latestPublicUpdate: isNewChapPublicNow ? nowTs : currentNovel?.latestPublicUpdate,
      lastUpdated: isNewChapPublicNow ? 'Vừa xong' : (currentNovel?.lastUpdated || 'Đang hẹn giờ'),
    };

    // 1. Cập nhật state novels và localStorage
    setNovels((prev) => {
      const idx = prev.findIndex((n) => n.id === novelId);
      const updated = idx >= 0 ? prev.map((n) => (n.id === novelId ? updatedNovelTarget : n)) : [updatedNovelTarget, ...prev];
      saveNovelsToStorage(updated);
      return updated;
    });

    // 2. Cập nhật selectedNovel nếu đang xem truyện này
    setSelectedNovel((curr) => (curr && curr.id === novelId ? updatedNovelTarget : curr));

    // 3. Cập nhật lại state của novel đang soạn
    setPublishingChapterNovel(updatedNovelTarget);

    // 4. Đồng bộ trực tiếp lên hệ thống trong 1 lần ghi nguyên tử (kèm latestPublishAt & publishAt)
    try {
      if (newChapter.content) {
        const chapPayload = JSON.stringify({
          content: newChapter.content,
          wordCount: newChapter.wordCount,
          audioUrl: newChapter.audioUrl || '',
          audioUrlMale: newChapter.audioUrlMale || '',
          audioUrlFemale: newChapter.audioUrlFemale || '',
        });
        const tsStr = String(Date.now());
        safeSetItem(makeChapterCacheKey(novelId, newChapter.number), chapPayload);
        safeSetItem(makeChapterCacheTsKey(novelId, newChapter.number), tsStr);
        safeSetItem(makeChapterCacheKey(novelId, newChapter.id), chapPayload);
        safeSetItem(makeChapterCacheTsKey(novelId, newChapter.id), tsStr);
      }
      await addSingleChapterToFirestore(novelId, newChapter, updatedNovelTarget);
      clearNovelsStorageCache();
    } catch (err) {
      console.warn('Could not sync novel and new chapter:', err);
    }

    // Thông báo cho tác giả
    setUser((prev) => {
      if (!prev) return null;
      return {
        ...prev,
        notifications: [
          {
            id: `notif-${Date.now()}`,
            title: '📖 Đã Xuất Bản Chương Mới Thành Công',
            message: `Chương ${chapterData.number}: "${chapterData.title}" (${chapterData.isVip ? `VIP ${formatXu(chapterData.priceXu)} Xu` : 'Miễn phí'}) của truyện "${updatedNovelTarget?.title || ''}" đã được đăng thành công!`,
            type: 'system',
            createdAt: Date.now(),
            isRead: false,
          },
          ...(prev.notifications || []),
        ],
      };
    });
  };

  // QUAY VỀ MÀN HÌNH CHÍNH (Đồng bộ triệt để mọi trạng thái: Trang chủ, đóng hết trang con/modal/bộ lọc/chương đang đọc)
  const handleReturnToHome = () => {
    navigate('/');
    setActivePageView(null);
    setSelectedNovel(null);
    setSelectedChapter(null);
    setSelectedCreator(null);
    setSelectedGenre(null);
    setSelectedMainCategory('all');
    setIsShortStoryMode(false);
    setCurrentTab('latest');
    setSearchQuery('');
    setRouteError(null);
    setIsResolvingRoute(false);
    setEditingNovel(null);
    setBatchUploadingNovel(null);
    setPublishingChapterNovel(null);
    setYoutubePlayerNovel(null);
    setIsEditNovelOpen(false);
    setIsAdminOpen(false);
    setIsSubmitNovelOpen(false);
    setIsAccountModalOpen(false);
    setIsTopUpOpen(false);
    setIsVipPurchaseOpen(false);
    setIsArchitectureOpen(false);
    setIsDailyRewardOpen(false);
    setIsNominateOpen(false);
    setIsReportOpen(false);
    setIsEditProfileOpen(false);
    setIsRegisterCreatorOpen(false);
    setIsInterestedNovelsOpen(false);
    setIsFollowingNovelsOpen(false);
    setIsUserInfoOpen(false);
    setIsChangePasswordOpen(false);
    setIsAuthorShowcaseOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Điều hướng mở chi tiết bộ truyện với URL riêng biệt (/truyen/:id-hoac-slug)
  const handleSelectNovel = (n: Novel) => {
    const slugOrId = (n.slug && n.slug.trim()) || normalizeStoryId(n.id) || n.id;
    navigate(`/truyen/${slugOrId}`);
    setSelectedNovel(n);
    setSelectedChapter(null);
    setSelectedCreator(null);
    setYoutubePlayerNovel(null);
    setActivePageView(null);
    setRouteError(null);
    setIsResolvingRoute(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Điều hướng mở chương đọc truyện với URL riêng biệt (/truyen/:id/chuong-:so)
  // Hỗ trợ tham số ?autoPlay=true khi người dùng nhấn nút 'Nghe Audio'
  const handleSelectChapter = (novelWithChapters: Novel, chapter: Chapter, autoPlay?: boolean) => {
    const canPlayChapter = isChapterVisibleToReader(
      chapter,
      isUserOwnerOrAdmin(user, novelWithChapters)
    );
    const effectiveAutoPlay = Boolean(autoPlay && canPlayChapter);
    const slugOrId = (novelWithChapters.slug && novelWithChapters.slug.trim()) || normalizeStoryId(novelWithChapters.id) || novelWithChapters.id;
    const searchParam = effectiveAutoPlay ? '?autoPlay=true' : '';
    navigate(`/truyen/${slugOrId}/chuong-${chapter.number}${searchParam}`);
    setSelectedNovel(novelWithChapters);
    setSelectedChapter(chapter);
    setSelectedCreator(null);
    setActivePageView(null);
    setRouteError(null);
    setIsResolvingRoute(false);
    if (effectiveAutoPlay) {
      safeSetItem('daotam_audio_active', 'true');
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const selectedNovelRef = useRef<Novel | null>(selectedNovel);
  const selectedChapterRef = useRef<Chapter | null>(selectedChapter);
  const currentUserRef = useRef<UserProfile | null>(user);
  useEffect(() => {
    selectedNovelRef.current = selectedNovel;
    selectedChapterRef.current = selectedChapter;
    currentUserRef.current = user;
  }, [selectedNovel, selectedChapter, user]);

  useEffect(() => {
    const handleSilentAudioChapterChanged = (event: Event) => {
      const detail = (event as CustomEvent<{ novel?: Novel; chapter?: Chapter }>).detail;
      if (!detail?.novel || !detail?.chapter) return;
      const curNovel = selectedNovelRef.current;
      const curChap = selectedChapterRef.current;
      if (curNovel && curNovel.id === detail.novel.id && curChap) {
        const isDifferent =
          curChap.id !== detail.chapter.id ||
          Number(curChap.number) !== Number(detail.chapter.number);
        const curHasContent = Boolean(curChap.content && curChap.content.trim().length > 0);
        const incomingHasContent = Boolean(
          detail.chapter.content && detail.chapter.content.trim().length > 0
        );
        if (isDifferent || (!curHasContent && incomingHasContent)) {
          const matchedFullChapter =
            (curNovel.chapters || []).find(
              (c) =>
                c.id === detail.chapter!.id ||
                Number(c.number) === Number(detail.chapter!.number)
            ) || detail.chapter;
          const resolvedContent =
            (detail.chapter.content && detail.chapter.content.trim()
              ? detail.chapter.content
              : matchedFullChapter.content && matchedFullChapter.content.trim()
              ? matchedFullChapter.content
              : !isDifferent && curChap.content
              ? curChap.content
              : '') || '';
          const mergedChapter: Chapter = {
            ...matchedFullChapter,
            title: detail.chapter.title || matchedFullChapter.title,
            ...(detail.chapter.wordCount || matchedFullChapter.wordCount
              ? { wordCount: detail.chapter.wordCount || matchedFullChapter.wordCount }
              : {}),
            ...(detail.chapter.audioUrl ? { audioUrl: detail.chapter.audioUrl } : {}),
            ...(detail.chapter.audioUrlMale ? { audioUrlMale: detail.chapter.audioUrlMale } : {}),
            ...(detail.chapter.audioUrlFemale ? { audioUrlFemale: detail.chapter.audioUrlFemale } : {}),
            ...(detail.chapter.mp3Url ? { mp3Url: detail.chapter.mp3Url } : {}),
            ...(detail.chapter.maleAudioUrl ? { maleAudioUrl: detail.chapter.maleAudioUrl } : {}),
            ...(detail.chapter.audio ? { audio: detail.chapter.audio } : {}),
            ...(detail.chapter.femaleAudioUrl ? { femaleAudioUrl: detail.chapter.femaleAudioUrl } : {}),
            ...(detail.chapter.mp3Female ? { mp3Female: detail.chapter.mp3Female } : {}),
            ...(resolvedContent ? { content: resolvedContent } : {}),
          };
          const canAccessAudioChapter = isChapterVisibleToReader(
            mergedChapter,
            isUserOwnerOrAdmin(currentUserRef.current, curNovel)
          );
          if (!canAccessAudioChapter) return;
          selectedChapterRef.current = mergedChapter;
          setSelectedChapter(mergedChapter);

          const existingChapters = Array.isArray(curNovel.chapters) ? curNovel.chapters : [];
          const existingIdx = existingChapters.findIndex(
            (c) =>
              c.id === mergedChapter.id || Number(c.number) === Number(mergedChapter.number)
          );
          const nextChapters =
            existingIdx >= 0
              ? existingChapters.map((c, idx) => (idx === existingIdx ? { ...c, ...mergedChapter } : c))
              : [...existingChapters, mergedChapter].sort(
                  (a, b) => (Number(a.number) || 0) - (Number(b.number) || 0)
                );
          const updatedNovel: Novel = {
            ...curNovel,
            chapters: nextChapters,
          };
          selectedNovelRef.current = updatedNovel;
          setSelectedNovel(updatedNovel);

          if (isDifferent) {
            const slugOrId =
              (curNovel.slug && curNovel.slug.trim()) || normalizeStoryId(curNovel.id) || curNovel.id;
            const targetPath = `/truyen/${encodeURIComponent(slugOrId)}/chuong-${mergedChapter.number}`;
            if (window.location.pathname !== targetPath) {
              navigate(targetPath, { replace: true });
            }
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }
        }
      }
    };
    window.addEventListener(
      'daotam:audio-chapter-changed',
      handleSilentAudioChapterChanged as EventListener
    );
    return () => {
      window.removeEventListener(
        'daotam:audio-chapter-changed',
        handleSilentAudioChapterChanged as EventListener
      );
    };
  }, [navigate]);

  // Đồng bộ thẻ tiêu đề, canonical và OpenGraph trên trình duyệt (chỉ cập nhật DOM từ state sẵn có, 0 setState, 0 lượt đọc Firestore)
  useEffect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    const origin = window.location.origin;
    const cleanPath = location.pathname === '/' ? '/' : location.pathname.replace(/\/+$/, '');
    const pageUrl = `${origin}${cleanPath}`;
    const defaultTitle = 'Đạo Tâm - Nền Tảng Đọc Truyện Chữ & Audio';
    const defaultDesc =
      'Đạo Tâm - Nền tảng đọc truyện chữ và audio tự động với Dark/Light mode, mục lục chi tiết, quy chuẩn VIP tự động và đồng bộ tiến trình đọc theo tài khoản.';
    const defaultImg = `${origin}/logo.png`;

    const resolveAbsImg = (raw?: string) => {
      const trimmed = (raw || '').trim();
      if (!trimmed) return defaultImg;
      if (/^https?:\/\//i.test(trimmed)) return trimmed;
      if (trimmed.startsWith('//')) return `https:${trimmed}`;
      if (trimmed.startsWith('/')) return `${origin}${trimmed}`;
      return defaultImg;
    };

    const cleanSummary = (raw?: string, maxLen = 165) => {
      const plain = String(raw || '')
        .replace(/<[^>]*>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (!plain) return '';
      return plain.length <= maxLen ? plain : `${plain.slice(0, maxLen - 1).trimEnd()}…`;
    };

    let nextTitle = defaultTitle;
    let nextDesc = defaultDesc;
    let nextImg = defaultImg;
    let nextType = 'website';

    if (selectedNovel && selectedChapter) {
      const rawChapTitle = (selectedChapter.title || '').trim();
      const chapLabel = rawChapTitle
        ? /^chương\s+\d+/i.test(rawChapTitle)
          ? rawChapTitle
          : `Chương ${selectedChapter.number}: ${rawChapTitle}`
        : `Chương ${selectedChapter.number}`;
      nextTitle = `${chapLabel} - ${selectedNovel.title} | Đạo Tâm`;
      const novelSummary = cleanSummary(selectedNovel.description, 120);
      nextDesc = novelSummary
        ? `Đọc ${chapLabel} bộ truyện "${selectedNovel.title}" tại Đạo Tâm. ${novelSummary}`
        : `Đọc ${chapLabel} của bộ truyện "${selectedNovel.title}" tại Đạo Tâm.`;
      nextImg = resolveAbsImg(selectedNovel.coverImage);
      nextType = 'article';
    } else if (selectedNovel) {
      nextTitle = `${selectedNovel.title} | Đạo Tâm`;
      const novelSummary = cleanSummary(selectedNovel.description, 155);
      const authorLabel = selectedNovel.author || selectedNovel.editor || '';
      nextDesc = novelSummary
        ? `${authorLabel ? `Tác giả: ${authorLabel}. ` : ''}${novelSummary}`
        : `Đọc truyện chữ & nghe Audio "${selectedNovel.title}"${authorLabel ? ` của ${authorLabel}` : ''} tại Đạo Tâm.`;
      nextImg = resolveAbsImg(selectedNovel.coverImage);
      nextType = 'article';
    }

    document.title = nextTitle;

    const upsertMeta = (attr: 'name' | 'property', key: string, content: string) => {
      let el = document.head.querySelector(`meta[${attr}="${key}"]`) as HTMLMetaElement | null;
      if (!el) {
        el = document.createElement('meta');
        el.setAttribute(attr, key);
        document.head.appendChild(el);
      }
      if (el.getAttribute('content') !== content) {
        el.setAttribute('content', content);
      }
    };

    upsertMeta('name', 'description', nextDesc);
    upsertMeta('property', 'og:type', nextType);
    upsertMeta('property', 'og:url', pageUrl);
    upsertMeta('property', 'og:title', nextTitle);
    upsertMeta('property', 'og:description', nextDesc);
    upsertMeta('property', 'og:image', nextImg);
    upsertMeta('name', 'twitter:url', pageUrl);
    upsertMeta('name', 'twitter:title', nextTitle);
    upsertMeta('name', 'twitter:description', nextDesc);
    upsertMeta('name', 'twitter:image', nextImg);

    let canonicalEl = document.head.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
    if (!canonicalEl) {
      canonicalEl = document.createElement('link');
      canonicalEl.setAttribute('rel', 'canonical');
      document.head.appendChild(canonicalEl);
    }
    if (canonicalEl.getAttribute('href') !== pageUrl) {
      canonicalEl.setAttribute('href', pageUrl);
    }
  }, [
    location.pathname,
    selectedNovel?.id,
    selectedNovel?.title,
    selectedNovel?.author,
    selectedNovel?.editor,
    selectedNovel?.coverImage,
    selectedNovel?.description,
    selectedChapter?.id,
    selectedChapter?.number,
    selectedChapter?.title,
  ]);

  // =========================================================================
  // BỘ ĐỒNG BỘ ĐỊA CHỈ URL (REACT ROUTER) - ĐẢM BẢO F5 / COPY LINK KHÔNG VĂNG TRANG CHỦ
  // Hỗ trợ: /truyen/:novelId, /truyen/:novelId/chuong-:chapterNum, /tac-gia/:name,
  // /tu-truyen, /dang-truyen, /lich-su-doc, /truyen-da-luu, /thong-ke
  // =========================================================================
  useEffect(() => {
    const pathname = location.pathname;

    // 1. Trang chủ (Root /)
    if (pathname === '/' || pathname === '') {
      setIsResolvingRoute(false);
      setRouteError(null);
      if (isShortStoryMode && !location.search.includes('format=short')) {
        setIsShortStoryMode(false);
      }
      if (selectedNovel) setSelectedNovel(null);
      if (selectedChapter) setSelectedChapter(null);
      if (selectedCreator) setSelectedCreator(null);
      if (activePageView) setActivePageView(null);
      return;
    }

    // 1.1. Trang danh sách Truyện Ngắn: /truyen-ngan hoặc /danh-sach?format=short
    if (pathname === '/truyen-ngan' || (pathname === '/danh-sach' && location.search.includes('format=short'))) {
      setIsResolvingRoute(false);
      setRouteError(null);
      setIsShortStoryMode(true);
      if (selectedNovel) setSelectedNovel(null);
      if (selectedChapter) setSelectedChapter(null);
      if (selectedCreator) setSelectedCreator(null);
      if (activePageView) setActivePageView(null);

      // Query trực tiếp từ Firestore với điều kiện where('isShortStory', '==', true)
      fetchShortStoriesFromFirestore(50).then((stories) => {
        if ((stories?.length || 0) > 0) {
          setNovels((prev) => {
            const mergedMap = new Map<string, Novel>();
            stories.forEach((st) => mergedMap.set(st.id, st));
            prev.forEach((p) => {
              if (!mergedMap.has(p.id)) mergedMap.set(p.id, p);
            });
            return Array.from(mergedMap.values());
          });
        }
      }).catch((err) => console.warn('Lỗi tải truyện ngắn Firestore:', err));
      return;
    }

    // 2. Các trang tính năng độc lập
    if (pathname === '/login') {
      setIsResolvingRoute(false);
      setRouteError(null);
      setAuthModalMode('login');
      setIsAuthModalOpen(true);
      return;
    }
    if (pathname === '/admin/messages') {
      setIsResolvingRoute(false);
      setRouteError(null);
      setIsAdminMessagesOpen(true);
      return;
    }
    // Route Tủ truyện của bạn: BẮT BUỘC là Trang (Page) riêng biệt, không dùng Modal/Popup
    if (pathname === '/tu-truyen-cua-ban') {
      setIsResolvingRoute(false);
      setRouteError(null);
      if (activePageView !== 'purchased-novels') setActivePageView('purchased-novels');
      if (selectedNovel) setSelectedNovel(null);
      if (selectedChapter) setSelectedChapter(null);
      if (selectedCreator) setSelectedCreator(null);
      return;
    }
    if (pathname === '/tu-truyen') {
      setIsResolvingRoute(false);
      setRouteError(null);
      if (activePageView !== 'my-novels') setActivePageView('my-novels');
      if (selectedNovel) setSelectedNovel(null);
      if (selectedChapter) setSelectedChapter(null);
      if (selectedCreator) setSelectedCreator(null);
      return;
    }
    if (pathname === '/dang-truyen') {
      setIsResolvingRoute(false);
      setRouteError(null);
      if (activePageView !== 'submit-novel') setActivePageView('submit-novel');
      if (selectedNovel) setSelectedNovel(null);
      if (selectedChapter) setSelectedChapter(null);
      if (selectedCreator) setSelectedCreator(null);
      return;
    }
    if (pathname === '/lich-su-doc') {
      setIsResolvingRoute(false);
      setRouteError(null);
      if (activePageView !== 'reading-history') setActivePageView('reading-history');
      if (selectedNovel) setSelectedNovel(null);
      if (selectedChapter) setSelectedChapter(null);
      if (selectedCreator) setSelectedCreator(null);
      return;
    }
    if (pathname === '/truyen-da-luu') {
      setIsResolvingRoute(false);
      setRouteError(null);
      if (activePageView !== 'saved-novels') setActivePageView('saved-novels');
      if (selectedNovel) setSelectedNovel(null);
      if (selectedChapter) setSelectedChapter(null);
      if (selectedCreator) setSelectedCreator(null);
      return;
    }
    if (pathname === '/thong-ke') {
      setIsResolvingRoute(false);
      setRouteError(null);
      if (activePageView !== 'stats') setActivePageView('stats');
      if (selectedNovel) setSelectedNovel(null);
      if (selectedChapter) setSelectedChapter(null);
      if (selectedCreator) setSelectedCreator(null);
      return;
    }

    // 3. Trang cá nhân Tác giả / Editor: /tac-gia/:creatorName
    const creatorMatch = pathname.match(/^\/tac-gia\/([^/]+)$/);
    if (creatorMatch) {
      setIsResolvingRoute(false);
      setRouteError(null);
      const creatorName = decodeURIComponent(creatorMatch[1]);
      if (activePageView) setActivePageView(null);
      if (selectedNovel) setSelectedNovel(null);
      if (selectedChapter) setSelectedChapter(null);
      if (!selectedCreator || selectedCreator.name.toLowerCase() !== creatorName.toLowerCase()) {
        handleSelectCreator(creatorName);
      }
      return;
    }

    // 4. Các URL theo bộ truyện: /truyen/:novelId/...
    const authorChaptersMatch = pathname.match(/^\/truyen\/([^/]+)\/danh-sach-chuong$/);
    const authorEditChapterMatch = pathname.match(/^\/truyen\/([^/]+)\/chuong\/([^/]+)\/chinh-sua$/);
    const batchMatch = pathname.match(/^\/truyen\/([^/]+)\/dang-nhieu-chuong$/);
    const publishMatch = pathname.match(/^\/truyen\/([^/]+)\/dang-chuong$/);
    const editMatch = pathname.match(/^\/truyen\/([^/]+)\/chinh-sua$/);
    const youtubeMatch = pathname.match(/^\/truyen\/([^/]+)\/youtube$/);
    const chapterMatch =
      !authorChaptersMatch && !authorEditChapterMatch && !batchMatch && !publishMatch && !editMatch && !youtubeMatch
        ? pathname.match(/^\/truyen\/([^/]+)\/chuong\/([^/]+)$/) ||
          pathname.match(/^\/truyen\/([^/]+)\/([^/]+)$/)
        : null;
    const novelMatch =
      !authorChaptersMatch &&
      !authorEditChapterMatch &&
      !batchMatch &&
      !publishMatch &&
      !editMatch &&
      !youtubeMatch &&
      !chapterMatch
        ? pathname.match(/^\/truyen\/([^/]+)$/)
        : null;

    if (
      authorChaptersMatch ||
      authorEditChapterMatch ||
      batchMatch ||
      publishMatch ||
      editMatch ||
      youtubeMatch ||
      chapterMatch ||
      novelMatch
    ) {
      const rawId = decodeURIComponent(
        authorChaptersMatch ? authorChaptersMatch[1] :
        authorEditChapterMatch ? authorEditChapterMatch[1] :
        batchMatch ? batchMatch[1] :
        publishMatch ? publishMatch[1] :
        editMatch ? editMatch[1] :
        youtubeMatch ? youtubeMatch[1] :
        chapterMatch ? chapterMatch[1] :
        novelMatch![1]
      );

      const target = rawId.trim().toLowerCase();
      const normalizedTarget = normalizeStoryId(rawId).toLowerCase();

      const findInList = (list: Novel[]) =>
        list.find((n) => {
          const idLow = (n.id || '').toLowerCase();
          const normIdLow = normalizeStoryId(n.id || '').toLowerCase();
          const slugLow = (n.slug || '').toLowerCase();
          const normSlugLow = normalizeStoryId(n.slug || '').toLowerCase();
          const titleLow = (n.title || '').toLowerCase();
          return (
            idLow === target ||
            idLow === normalizedTarget ||
            normIdLow === target ||
            normIdLow === normalizedTarget ||
            (slugLow && (slugLow === target || slugLow === normalizedTarget)) ||
            (normSlugLow && (normSlugLow === target || normSlugLow === normalizedTarget)) ||
            titleLow === target
          );
        });

      let foundNovel =
        findInList(novels) ||
        (selectedNovelRef.current ? findInList([selectedNovelRef.current]) : undefined);

      const applyResolvedNovel = async (novelItem: Novel) => {
        if (authorChaptersMatch) {
          setManagingChaptersNovel(novelItem);
          setEditingChapterTarget(null);
          setActivePageView('author-chapters');
          setSelectedNovel(null);
          setSelectedChapter(null);
          setSelectedCreator(null);
          setIsResolvingRoute(false);
          setRouteError(null);
          return;
        }
        if (authorEditChapterMatch) {
          let pool = Array.isArray(novelItem.chapters) ? novelItem.chapters : [];
          if (pool.length === 0) {
            try {
              const fetchedChaps = await fetchChaptersForNovel(novelItem.id);
              if (Array.isArray(fetchedChaps) && fetchedChaps.length > 0) {
                pool = fetchedChaps;
              }
            } catch {}
          }
          const targetNum = parseInt(decodeURIComponent(authorEditChapterMatch[2]).replace(/[^0-9]/g, ''), 10);
          const matchedChap =
            pool.find((c) => Number(c.number) === targetNum) ||
            pool[0] || {
              id: `${novelItem.id}-c${targetNum || 1}`,
              number: targetNum || 1,
              title: `Chương ${targetNum || 1}`,
              slug: `chuong-${targetNum || 1}`,
              content: '',
            };
          setManagingChaptersNovel(pool !== novelItem.chapters ? { ...novelItem, chapters: pool } : novelItem);
          setEditingChapterPool(pool);
          setEditingChapterTarget(matchedChap);
          setActivePageView('author-edit-chapter');
          setSelectedNovel(null);
          setSelectedChapter(null);
          setSelectedCreator(null);
          setIsResolvingRoute(false);
          setRouteError(null);
          return;
        }
        if (editMatch) {
          setEditingNovel(novelItem);
          setActivePageView('edit-novel');
          setSelectedNovel(null);
          setSelectedChapter(null);
          setIsResolvingRoute(false);
          setRouteError(null);
          return;
        }
        if (batchMatch) {
          setBatchUploadingNovel(novelItem);
          setActivePageView('batch-upload');
          setSelectedNovel(null);
          setSelectedChapter(null);
          setIsResolvingRoute(false);
          setRouteError(null);
          return;
        }
        if (publishMatch) {
          setPublishingChapterNovel(novelItem);
          setActivePageView('publish-chapter');
          setSelectedNovel(null);
          setSelectedChapter(null);
          setIsResolvingRoute(false);
          setRouteError(null);
          return;
        }
        if (youtubeMatch) {
          setYoutubePlayerNovel((curr) =>
            curr && curr.id === novelItem.id
              ? { ...novelItem, chapters: Array.isArray(curr.chapters) && curr.chapters.length > 0 ? curr.chapters : novelItem.chapters }
              : novelItem
          );
          setActivePageView('youtube-player');
          setSelectedNovel(null);
          setSelectedChapter(null);
          setSelectedCreator(null);
          setIsResolvingRoute(false);
          setRouteError(null);
          return;
        }

        // KHÔNG tải toàn bộ 300-500 chương cùng lúc:
        // - Trang chi tiết truyện (/truyen/:slug): để NovelDetail tự tải phân trang 50 chương đầu (limit(50)).
        // - Trang đọc chương (/truyen/:slug/chuong-:num): chỉ gọi fetchSingleChapterMetadata (1 getDoc) nếu chương chưa có trong RAM.
        let fullNovel: Novel = {
          ...novelItem,
          chapters: Array.isArray(novelItem.chapters) ? novelItem.chapters : [],
        };

        if (novelMatch) {
          setSelectedNovel(fullNovel);
          setActivePageView(null);
          setSelectedCreator(null);
          setSelectedChapter(null);
        } else if (chapterMatch) {
          const rawChapParam = decodeURIComponent(chapterMatch[2]);
          const chapNum = parseInt(rawChapParam.replace(/[^0-9]/g, ''), 10);
          const ownerOrAdmin = isUserOwnerOrAdmin(currentUserRef.current, fullNovel);

          const curSelectedNovel = selectedNovelRef.current;
          const curSelectedChap = selectedChapterRef.current;
          const selectedNovelPool =
            curSelectedNovel &&
            curSelectedNovel.id === fullNovel.id &&
            Array.isArray(curSelectedNovel.chapters)
              ? curSelectedNovel.chapters
              : [];

          if (selectedNovelPool.length > 0) {
            const mergedMap = new Map<string, Chapter>();
            for (const c of fullNovel.chapters) {
              const k = Number(c.number) > 0 ? `num:${Number(c.number)}` : `id:${c.id}`;
              mergedMap.set(k, c);
            }
            for (const c of selectedNovelPool) {
              const k = Number(c.number) > 0 ? `num:${Number(c.number)}` : `id:${c.id}`;
              const existing = mergedMap.get(k);
              mergedMap.set(
                k,
                existing
                  ? {
                      ...existing,
                      ...c,
                      content:
                        c.content && c.content.trim() ? c.content : existing.content || '',
                    }
                  : c
              );
            }
            fullNovel = {
              ...fullNovel,
              chapters: Array.from(mergedMap.values()).sort(
                (a, b) => (Number(a.number) || 0) - (Number(b.number) || 0)
              ),
            };
          }

          let matchedChap =
            fullNovel.chapters.find(
              (c) =>
                (chapNum > 0 && Number(c.number) === chapNum) ||
                c.slug === rawChapParam ||
                c.id === rawChapParam ||
                c.slug === `chuong-${chapNum}` ||
                c.id === `c-${chapNum}`
            ) || null;

          if (!matchedChap && (chapNum > 0 || rawChapParam)) {
            try {
              const singleChap = await fetchSingleChapterMetadata(
                fullNovel.id,
                chapNum > 0 ? chapNum : 1,
                rawChapParam
              );
              if (singleChap) {
                matchedChap = singleChap;
                const mergedPool = [...fullNovel.chapters, singleChap].sort(
                  (a, b) => (Number(a.number) || 0) - (Number(b.number) || 0)
                );
                fullNovel = {
                  ...fullNovel,
                  chapters: mergedPool,
                  totalChapters: Math.max(fullNovel.totalChapters || 0, singleChap.number || 0, mergedPool.length),
                };
              }
            } catch (e) {
              console.warn('Lỗi tải metadata 1 chương trực tiếp:', e);
            }
          }

          if (!matchedChap) {
            matchedChap =
              fullNovel.chapters.find((c) => isChapterVisibleToReader(c, ownerOrAdmin)) ||
              fullNovel.chapters[0] ||
              null;
          }

          if (
            matchedChap &&
            curSelectedNovel?.id === fullNovel.id &&
            curSelectedChap &&
            (curSelectedChap.id === matchedChap.id ||
              Number(curSelectedChap.number) === Number(matchedChap.number))
          ) {
            matchedChap = {
              ...matchedChap,
              ...(curSelectedChap.content &&
              curSelectedChap.content.trim() &&
              !(matchedChap.content && matchedChap.content.trim())
                ? { content: curSelectedChap.content }
                : {}),
              ...(curSelectedChap.wordCount && !matchedChap.wordCount
                ? { wordCount: curSelectedChap.wordCount }
                : {}),
              ...(curSelectedChap.audioUrl && !matchedChap.audioUrl
                ? { audioUrl: curSelectedChap.audioUrl }
                : {}),
              ...(curSelectedChap.audioUrlMale && !matchedChap.audioUrlMale
                ? { audioUrlMale: curSelectedChap.audioUrlMale }
                : {}),
              ...(curSelectedChap.audioUrlFemale && !matchedChap.audioUrlFemale
                ? { audioUrlFemale: curSelectedChap.audioUrlFemale }
                : {}),
              ...(curSelectedChap.mp3Url && !matchedChap.mp3Url
                ? { mp3Url: curSelectedChap.mp3Url }
                : {}),
              ...(curSelectedChap.maleAudioUrl && !matchedChap.maleAudioUrl
                ? { maleAudioUrl: curSelectedChap.maleAudioUrl }
                : {}),
              ...(curSelectedChap.audio && !matchedChap.audio ? { audio: curSelectedChap.audio } : {}),
              ...(curSelectedChap.femaleAudioUrl && !matchedChap.femaleAudioUrl
                ? { femaleAudioUrl: curSelectedChap.femaleAudioUrl }
                : {}),
              ...(curSelectedChap.mp3Female && !matchedChap.mp3Female
                ? { mp3Female: curSelectedChap.mp3Female }
                : {}),
            };
          }

          setSelectedNovel(fullNovel);
          setActivePageView(null);
          setSelectedCreator(null);
          setSelectedChapter(matchedChap);

          // 3. ĐÓN LUỒNG AUTO-PLAY: Chỉ kích hoạt nếu chương đã đến giờ phát hành với độc giả
          const searchParams = new URLSearchParams(location.search);
          if (
            searchParams.get('autoPlay') === 'true' &&
            matchedChap &&
            isChapterVisibleToReader(matchedChap, ownerOrAdmin)
          ) {
            safeSetItem('daotam_audio_active', 'true');
          }

          // Cuộn tới #comments nếu đường dẫn chứa hash #comments
          if (location.hash === '#comments') {
            setTimeout(() => {
              const el = document.getElementById('comments');
              if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }, 300);
          }
        }

        setIsResolvingRoute(false);
        setRouteError(null);
      };

      if (foundNovel) {
        // Tránh giật màn hình nếu đã hiển thị đúng novel/chapter/youtube page
        if (youtubeMatch && activePageView === 'youtube-player' && youtubePlayerNovel?.id === foundNovel.id) {
          setIsResolvingRoute(false);
          return;
        }
        if (novelMatch && selectedNovel?.id === foundNovel.id && selectedChapter === null) {
          setIsResolvingRoute(false);
          return;
        }
        if (chapterMatch && selectedNovel?.id === foundNovel.id && selectedChapter) {
          const rawChapParam = decodeURIComponent(chapterMatch[2]);
          const chapNum = parseInt(rawChapParam.replace(/[^0-9]/g, ''), 10);
          if (selectedChapter.number === chapNum || selectedChapter.slug === rawChapParam) {
            setIsResolvingRoute(false);
            return;
          }
        }

        applyResolvedNovel(foundNovel);
      } else {
        // Chưa có trong local -> tải trực tiếp từ Firestore database qua fetchNovelBySlugOrId
        setIsResolvingRoute(true);
        fetchNovelBySlugOrId(rawId).then((singleNovel) => {
          if (singleNovel) {
            setNovels((prev) => {
              const exists = prev.some((n) => n.id === singleNovel.id);
              const updated = exists ? prev.map((n) => (n.id === singleNovel.id ? singleNovel : n)) : [singleNovel, ...prev];
              saveNovelsToStorage(updated);
              return updated;
            });
            applyResolvedNovel(singleNovel);
          } else {
            // Fallback: Kiểm tra thêm danh sách mới nhất từ máy chủ
            fetchNovelsFromFirestore().then((remoteNovels) => {
              const safeRemoteNovels = Array.isArray(remoteNovels) ? remoteNovels : [];
              const remoteFound = findInList(safeRemoteNovels);
              if (remoteFound) {
                if (safeRemoteNovels.length > 0) {
                  saveNovelsToStorage(safeRemoteNovels);
                }
                setNovels(safeRemoteNovels);
                applyResolvedNovel(remoteFound);
              } else {
                setIsResolvingRoute(false);
                setRouteError(`Không tìm thấy bộ truyện "${rawId}". Bộ truyện này có thể đã bị xóa hoặc chưa xuất bản.`);
              }
            }).catch(() => {
              setIsResolvingRoute(false);
              setRouteError(`Không tìm thấy bộ truyện "${rawId}". Bộ truyện này có thể đã bị xóa hoặc chưa xuất bản.`);
            });
          }
        }).catch(() => {
          setIsResolvingRoute(false);
          setRouteError('Không thể tải nội dung truyện lúc này, vui lòng thử lại.');
        });
      }
      return;
    }

    // Không khớp bất kỳ định dạng nào -> trang chủ
    setIsResolvingRoute(false);
  }, [location.pathname]);

  // Lưu thông tin & danh sách chương sau khi Admin / Tác giả chỉnh sửa
  const handleSaveEditedNovel = async (updatedNovel: Novel) => {
    const fbUid = auth.currentUser?.uid;
    const fbEmail = auth.currentUser?.email;
    const fbName = auth.currentUser?.displayName;
    const currentAccountUid =
      (fbUid && fbUid !== 'guest' ? fbUid.trim() : '') ||
      (activeUser?.id && activeUser.id !== 'guest' ? activeUser.id.trim() : '');
    const currentAccountEmail = (fbEmail || activeUser?.email || '').trim();
    const currentAccountName =
      (activeUser?.displayName && activeUser.displayName !== 'Khách Độc Truyện'
        ? activeUser.displayName.trim()
        : '') ||
      (fbName ? fbName.trim() : '') ||
      updatedNovel.uploaderName ||
      updatedNovel.editor ||
      updatedNovel.author ||
      'Người đăng truyện';

    const isAdminActor =
      activeUser?.role === 'admin' || checkIsAdmin(activeUser?.email) || checkIsAdmin(fbEmail);
    const isCurrentOwner = doesNovelBelongToUser(
      updatedNovel,
      activeUser,
      fbUid,
      fbEmail,
      [fbName]
    );

    const existingOwnerUid =
      updatedNovel.uploaderId ||
      updatedNovel.creatorId ||
      updatedNovel.userId ||
      updatedNovel.authorId ||
      updatedNovel.createdBy ||
      updatedNovel.submittedBy?.userId ||
      '';
    const existingOwnerEmail =
      updatedNovel.uploaderEmail ||
      updatedNovel.creatorEmail ||
      updatedNovel.authorEmail ||
      updatedNovel.submittedBy?.userEmail ||
      updatedNovel.email ||
      '';
    const existingOwnerName =
      updatedNovel.uploaderName ||
      updatedNovel.posterName ||
      updatedNovel.creatorName ||
      updatedNovel.teamName ||
      updatedNovel.submittedBy?.userName ||
      updatedNovel.editor ||
      updatedNovel.author ||
      '';

    const shouldSyncWithCurrentAccount =
      !isAdminActor || isCurrentOwner || (!existingOwnerUid && !existingOwnerEmail);

    const finalUploaderId = shouldSyncWithCurrentAccount
      ? currentAccountUid || existingOwnerUid
      : existingOwnerUid || currentAccountUid;
    const finalUploaderEmail = shouldSyncWithCurrentAccount
      ? currentAccountEmail || existingOwnerEmail
      : existingOwnerEmail || currentAccountEmail;
    const finalUploaderName = shouldSyncWithCurrentAccount
      ? currentAccountName
      : existingOwnerName || currentAccountName;

    const existingNovelInState = (novels || []).find((n) => n.id === updatedNovel.id);
    const canPersistYoutubeFields = Boolean(isAdminActor && updatedNovel.isShortStory);
    const preservedYoutubeFields = !canPersistYoutubeFields && existingNovelInState
      ? {
          youtubeEpisodes: existingNovelInState.youtubeEpisodes,
          youtubeVideoId: existingNovelInState.youtubeVideoId,
          youtubeUrl: existingNovelInState.youtubeUrl,
          youtubeLink: existingNovelInState.youtubeLink,
          isYoutubeVipLocked: existingNovelInState.isYoutubeVipLocked,
        }
      : {};

    const sanitizedNovel: Novel = {
      ...updatedNovel,
      ...preservedYoutubeFields,
      uploaderId: finalUploaderId,
      uploaderEmail: finalUploaderEmail,
      uploaderName: finalUploaderName,
      chapters: Array.isArray(updatedNovel.chapters)
        ? (updatedNovel.chapters || []).map((c) => ({ ...c, content: '' }))
        : (updatedNovel.chapters || []),
    };
    setNovels((prev) => {
      const next = prev.map((n) => (n.id === sanitizedNovel.id ? sanitizedNovel : n));
      saveNovelsToStorage(next);
      return next;
    });
    if (selectedNovel && selectedNovel.id === sanitizedNovel.id) {
      setSelectedNovel(sanitizedNovel);
    }
    try {
      await saveNovelToFirestore(sanitizedNovel, {
        syncChapters: false,
        preserveYoutubeFields: !canPersistYoutubeFields,
      });
      invalidateUserOwnedNovelsCache();
      clearNovelsStorageCache();
      showGlobalBanner(`Đã lưu thay đổi cho bộ truyện "${sanitizedNovel.title}" thành công!`, 'success');
    } catch (err: any) {
      console.error('Could not save edited novel to Firestore:', err);
      showGlobalBanner(`Lỗi khi lưu thay đổi lên máy chủ: ${err?.message || 'Thất bại'}`, 'error');
      throw err;
    }
  };

  // Cập nhật ngay lập tức state & cache localStorage sau khi Admin bấm "Đăng ngay"
  const handleNovelPublishedNow = (novelId: string, novelPatch: Partial<Novel>) => {
    invalidateChapterPageCacheForNovel(novelId);
    setNovels((prev) => {
      const next = (prev || []).map((n) => (n.id === novelId ? { ...n, ...novelPatch } : n));
      saveNovelsToStorage(next);
      return next;
    });
    setSelectedNovel((prev) => (prev && prev.id === novelId ? { ...prev, ...novelPatch } : prev));
    setEditingNovel((prev) => (prev && prev.id === novelId ? { ...prev, ...novelPatch } : prev));
    showGlobalBanner('Đã đăng ngay bộ truyện và hiển thị lên đầu Trang chủ!', 'success');
  };

  // Đồng bộ tức thì tất cả các trường link MP3 + cờ hasMaleAudio / hasFemaleAudio của 1 chương vào state của App
  const handleChapterAudioUpdated = (novelId: string, updatedChapter: Chapter) => {
    const cleanOpt = (v?: string) =>
      typeof v === 'string' && v.trim().length > 0 ? v.trim() : undefined;

    const cleanUpdatedChapter: Chapter = {
      ...updatedChapter,
      audioUrl: cleanOpt(updatedChapter.audioUrl),
      audioUrlMale: cleanOpt(updatedChapter.audioUrlMale),
      audioUrlFemale: cleanOpt(updatedChapter.audioUrlFemale),
      mp3Url: cleanOpt(updatedChapter.mp3Url),
      maleAudioUrl: cleanOpt(updatedChapter.maleAudioUrl),
      audio: cleanOpt(updatedChapter.audio),
      femaleAudioUrl: cleanOpt(updatedChapter.femaleAudioUrl),
      mp3Female: cleanOpt(updatedChapter.mp3Female),
    };

    syncChapterAudioInStorageCache(novelId, [
      {
        id: cleanUpdatedChapter.id,
        number: cleanUpdatedChapter.number,
        updateMale: true,
        updateFemale: true,
        audioUrl: cleanUpdatedChapter.audioUrl || cleanUpdatedChapter.audioUrlMale || null,
        audioUrlMale: cleanUpdatedChapter.audioUrlMale || cleanUpdatedChapter.audioUrl || null,
        audioUrlFemale: cleanUpdatedChapter.audioUrlFemale || null,
      },
    ]);

    const mergeAudioFields = (c: Chapter): Chapter => ({
      ...c,
      audioUrl: cleanUpdatedChapter.audioUrl,
      audioUrlMale: cleanUpdatedChapter.audioUrlMale,
      audioUrlFemale: cleanUpdatedChapter.audioUrlFemale,
      mp3Url: cleanUpdatedChapter.mp3Url,
      maleAudioUrl: cleanUpdatedChapter.maleAudioUrl,
      audio: cleanUpdatedChapter.audio,
      femaleAudioUrl: cleanUpdatedChapter.femaleAudioUrl,
      mp3Female: cleanUpdatedChapter.mp3Female,
    });

    const patchChaptersList = (chaps?: Chapter[]) => {
      if (!Array.isArray(chaps)) return chaps;
      return chaps.map((c) =>
        (cleanUpdatedChapter.id && c.id === cleanUpdatedChapter.id) ||
        (Number(c.number) > 0 && Number(c.number) === Number(cleanUpdatedChapter.number))
          ? mergeAudioFields(c)
          : c
      );
    };

    const hasUpdatedMale = Boolean(getChapterAudioUrl(cleanUpdatedChapter, 'male'));
    const hasUpdatedFemale = Boolean(getChapterAudioUrl(cleanUpdatedChapter, 'female'));

    const deriveVoiceFlags = (chaps: Chapter[], prevNovel: Novel) => {
      if (chaps.length > 0) {
        const counts = computeChapterAudioCounts(chaps);
        return {
          hasMaleAudio: Boolean(counts.hasMaleAudio || hasUpdatedMale),
          hasFemaleAudio: Boolean(counts.hasFemaleAudio || hasUpdatedFemale),
          hasAudio: Boolean(counts.hasAudio || hasUpdatedMale || hasUpdatedFemale),
          mp3NamMinhCount: counts.mp3NamMinhCount,
          mp3HangNgaCount: counts.mp3HangNgaCount,
        };
      }
      const hasMaleAudio = Boolean(prevNovel.hasMaleAudio || hasUpdatedMale);
      const hasFemaleAudio = Boolean(prevNovel.hasFemaleAudio || hasUpdatedFemale);
      return {
        hasMaleAudio,
        hasFemaleAudio,
        hasAudio: Boolean(hasMaleAudio || hasFemaleAudio || prevNovel.hasAudio),
      };
    };

    setNovels((prev) => {
      const next = (prev || []).map((n) => {
        if (n.id !== novelId) return n;
        const patched = patchChaptersList(n.chapters) || [];
        const flags = deriveVoiceFlags(patched, n);
        // CHỈ cập nhật audio — KHÔNG ghi đè updatedAt / lịch hẹn giờ / trạng thái công khai
        return { ...n, ...flags, chapters: patched };
      });
      saveNovelsToStorage(next);
      return next;
    });

    setSelectedNovel((prev) => {
      if (!prev || prev.id !== novelId) return prev;
      const patched = patchChaptersList(prev.chapters) || [];
      const flags = deriveVoiceFlags(patched, prev);
      return { ...prev, ...flags, chapters: patched };
    });
    setEditingNovel((prev) => {
      if (!prev || prev.id !== novelId) return prev;
      const patched = patchChaptersList(prev.chapters) || [];
      const flags = deriveVoiceFlags(patched, prev);
      return { ...prev, ...flags, chapters: patched };
    });
    setSelectedChapter((prev) =>
      prev &&
      ((cleanUpdatedChapter.id && prev.id === cleanUpdatedChapter.id) ||
        (Number(prev.number) > 0 && Number(prev.number) === Number(cleanUpdatedChapter.number)))
        ? mergeAudioFields(prev)
        : prev
    );

    try {
      window.dispatchEvent(
        new CustomEvent('daotam:chapters-audio-synced', {
          detail: { novelId, updatedChapters: [cleanUpdatedChapter] },
        })
      );
    } catch {}
  };

  const handleBatchChaptersAudioUpdated = (novelId: string, updatedChapters: Chapter[]) => {
    if (!Array.isArray(updatedChapters) || updatedChapters.length === 0) return;

    const cleanOpt = (v?: string) =>
      typeof v === 'string' && v.trim().length > 0 ? v.trim() : undefined;

    const cleanedChapters: Chapter[] = updatedChapters.map((ch) => ({
      ...ch,
      audioUrl: cleanOpt(ch.audioUrl),
      audioUrlMale: cleanOpt(ch.audioUrlMale),
      audioUrlFemale: cleanOpt(ch.audioUrlFemale),
      mp3Url: cleanOpt(ch.mp3Url),
      maleAudioUrl: cleanOpt(ch.maleAudioUrl),
      audio: cleanOpt(ch.audio),
      femaleAudioUrl: cleanOpt(ch.femaleAudioUrl),
      mp3Female: cleanOpt(ch.mp3Female),
    }));

    syncChapterAudioInStorageCache(
      novelId,
      cleanedChapters.map((c) => ({
        id: c.id,
        number: c.number,
        updateMale: true,
        updateFemale: true,
        audioUrl: c.audioUrl || c.audioUrlMale || null,
        audioUrlMale: c.audioUrlMale || c.audioUrl || null,
        audioUrlFemale: c.audioUrlFemale || null,
      }))
    );

    const byId = new Map<string, Chapter>();
    const byNumber = new Map<number, Chapter>();
    let batchHasMale = false;
    let batchHasFemale = false;
    for (const ch of cleanedChapters) {
      if (ch.id) byId.set(ch.id, ch);
      if (Number(ch.number) > 0) byNumber.set(Number(ch.number), ch);
      if (getChapterAudioUrl(ch, 'male')) {
        batchHasMale = true;
      }
      if (getChapterAudioUrl(ch, 'female')) {
        batchHasFemale = true;
      }
    }

    const patchChaptersList = (chaps?: Chapter[]) => {
      if (!Array.isArray(chaps)) return chaps;
      return chaps.map((c) => {
        const matched = byId.get(c.id) || byNumber.get(Number(c.number));
        if (!matched) return c;
        return {
          ...c,
          audioUrl: matched.audioUrl,
          audioUrlMale: matched.audioUrlMale,
          audioUrlFemale: matched.audioUrlFemale,
          mp3Url: matched.mp3Url,
          maleAudioUrl: matched.maleAudioUrl,
          audio: matched.audio,
          femaleAudioUrl: matched.femaleAudioUrl,
          mp3Female: matched.mp3Female,
        };
      });
    };

    const deriveBatchFlags = (chaps: Chapter[], prevNovel: Novel) => {
      if (chaps.length > 0) {
        const counts = computeChapterAudioCounts(chaps);
        return {
          hasMaleAudio: Boolean(counts.hasMaleAudio || batchHasMale),
          hasFemaleAudio: Boolean(counts.hasFemaleAudio || batchHasFemale),
          hasAudio: Boolean(counts.hasAudio || batchHasMale || batchHasFemale),
          mp3NamMinhCount: counts.mp3NamMinhCount,
          mp3HangNgaCount: counts.mp3HangNgaCount,
        };
      }
      const hasMaleAudio = Boolean(prevNovel.hasMaleAudio || batchHasMale);
      const hasFemaleAudio = Boolean(prevNovel.hasFemaleAudio || batchHasFemale);
      return {
        hasMaleAudio,
        hasFemaleAudio,
        hasAudio: Boolean(hasMaleAudio || hasFemaleAudio || prevNovel.hasAudio),
      };
    };

    setNovels((prev) => {
      const next = (prev || []).map((n) => {
        if (n.id !== novelId) return n;
        const patched = patchChaptersList(n.chapters) || [];
        const flags = deriveBatchFlags(patched, n);
        // CHỈ cập nhật audio — KHÔNG ghi đè updatedAt / lịch hẹn giờ / trạng thái công khai
        return { ...n, ...flags, chapters: patched };
      });
      saveNovelsToStorage(next);
      return next;
    });

    setSelectedNovel((prev) => {
      if (!prev || prev.id !== novelId) return prev;
      const patched = patchChaptersList(prev.chapters) || [];
      const flags = deriveBatchFlags(patched, prev);
      return { ...prev, ...flags, chapters: patched };
    });
    setEditingNovel((prev) => {
      if (!prev || prev.id !== novelId) return prev;
      const patched = patchChaptersList(prev.chapters) || [];
      const flags = deriveBatchFlags(patched, prev);
      return { ...prev, ...flags, chapters: patched };
    });
    setSelectedChapter((prev) => {
      if (!prev) return prev;
      const matched = byId.get(prev.id) || byNumber.get(Number(prev.number));
      if (!matched) return prev;
      return {
        ...prev,
        audioUrl: matched.audioUrl,
        audioUrlMale: matched.audioUrlMale,
        audioUrlFemale: matched.audioUrlFemale,
        mp3Url: matched.mp3Url,
        maleAudioUrl: matched.maleAudioUrl,
        audio: matched.audio,
        femaleAudioUrl: matched.femaleAudioUrl,
        mp3Female: matched.mp3Female,
      };
    });

    try {
      window.dispatchEvent(
        new CustomEvent('daotam:chapters-audio-synced', {
          detail: { novelId, updatedChapters: cleanedChapters },
        })
      );
    } catch {}
  };

  // Đồng bộ ngay cấu hình YouTube nhiều tập khi Admin cập nhật (0 Reads phát sinh)
  const handleUpdateNovelYoutubeSettings = (
    novelId: string,
    payload: {
      isShortStory: boolean;
      youtubeVideoId: string;
      youtubeUrl?: string;
      youtubeEpisodes: Array<{ title: string; url: string }>;
      isYoutubeVipLocked: boolean;
    }
  ) => {
    const patch = {
      isShortStory: payload.isShortStory,
      youtubeVideoId: payload.youtubeVideoId,
      youtubeUrl: payload.youtubeUrl || '',
      youtubeLink: payload.youtubeUrl || '',
      youtubeEpisodes: payload.youtubeEpisodes || [],
      isYoutubeVipLocked: payload.isYoutubeVipLocked,
    };
    setNovels((prev) => {
      const next = (prev || []).map((n) => (n.id === novelId ? { ...n, ...patch } : n));
      saveNovelsToStorage(next);
      return next;
    });
    clearNovelsStorageCache();
    setSelectedNovel((prev) => (prev && prev.id === novelId ? { ...prev, ...patch } : prev));
    setEditingNovel((prev) => (prev && prev.id === novelId ? { ...prev, ...patch } : prev));
    setYoutubePlayerNovel((prev) => (prev && prev.id === novelId ? { ...prev, ...patch } : prev));
  };

  // Cập nhật ngay 2 trường đếm mp3NamMinhCount & mp3HangNgaCount trên state danh sách (0 Reads phát sinh)
  const handleNovelMp3CountsSynced = (
    novelId: string,
    counts: {
      mp3NamMinhCount: number;
      mp3HangNgaCount: number;
      hasMaleAudio: boolean;
      hasFemaleAudio: boolean;
      hasAudio: boolean;
    }
  ) => {
    setNovels((prev) => {
      const next = (prev || []).map((n) =>
        n.id === novelId
          ? {
              ...n,
              mp3NamMinhCount: counts.mp3NamMinhCount,
              mp3HangNgaCount: counts.mp3HangNgaCount,
              hasMaleAudio: counts.hasMaleAudio,
              hasFemaleAudio: counts.hasFemaleAudio,
              hasAudio: counts.hasAudio,
            }
          : n
      );
      saveNovelsToStorage(next);
      return next;
    });
    setSelectedNovel((prev) =>
      prev && prev.id === novelId
        ? {
            ...prev,
            mp3NamMinhCount: counts.mp3NamMinhCount,
            mp3HangNgaCount: counts.mp3HangNgaCount,
            hasMaleAudio: counts.hasMaleAudio,
            hasFemaleAudio: counts.hasFemaleAudio,
            hasAudio: counts.hasAudio,
          }
        : prev
    );
    setEditingNovel((prev) =>
      prev && prev.id === novelId
        ? {
            ...prev,
            mp3NamMinhCount: counts.mp3NamMinhCount,
            mp3HangNgaCount: counts.mp3HangNgaCount,
            hasMaleAudio: counts.hasMaleAudio,
            hasFemaleAudio: counts.hasFemaleAudio,
            hasAudio: counts.hasAudio,
          }
        : prev
    );
  };

  // Mở modal Báo Cáo Vi Phạm Truyện
  const handleOpenReport = (novel: Novel) => {
    setReportingNovel(novel);
    setIsReportOpen(true);
  };

  // Người dùng gửi báo cáo vi phạm tác phẩm: Lưu thẳng lên Firestore collection "novel_reports"
  const handleSubmitReport = async (report: NovelReport) => {
    try {
      const created = await submitNovelReportToFirestore(report);
      if (created && user?.role === 'admin') {
        setNovelReports((prev) => [created, ...prev.filter((r) => r.id !== created.id)]);
      }
      setUser((prev) => {
        if (!prev) return null;
        return {
          ...prev,
          notifications: [
            {
              id: `notif-${Date.now()}`,
              title: '🚩 Đã Gửi Báo Cáo Vi Phạm',
              message: `Cảm ơn bạn đã báo cáo tác phẩm "${report.novelTitle}". Ban Quản Trị sẽ xác minh và xử lý nghiêm theo quy chế.`,
              type: 'system',
              createdAt: Date.now(),
              isRead: false,
            },
            ...(prev.notifications || []),
          ],
        };
      });
    } catch (err) {
      console.error('Lỗi gửi báo cáo lên Firestore:', err);
    }
  };

  // Admin xử lý báo cáo vi phạm: Cập nhật Firestore
  const handleResolveReport = async (
    reportId: string, 
    action: 'dismiss' | 'hide_novel' | 'delete_novel' | 'ban_author', 
    novelId: string
  ) => {
    const report = novelReports.find((r) => r.id === reportId);
    if (!report) return;

    try {
      await updateNovelReportStatusInFirestore(reportId, 'resolved', action);
      setNovelReports((prev) =>
        prev.map((r) =>
          r.id === reportId
            ? {
                ...r,
                status: 'resolved',
                adminNotes: action,
              }
            : r
        )
      );
      if (report.status === 'pending') {
        adjustAdminPendingCount('reports', -1);
      }

      if (action === 'hide_novel') {
        handleToggleHideNovel(novelId);
      } else if (action === 'delete_novel') {
        handleDeleteNovel(novelId);
      } else if (action === 'ban_author') {
        // Ẩn hoặc xóa tác phẩm vi phạm
        handleToggleHideNovel(novelId);
        // Hủy và từ chối toàn bộ lệnh rút tiền chưa giải ngân của tác giả này
        setWithdrawalRequests((prev) =>
          prev.map((req) => {
            if (req.authorName === report.author || req.authorEmail === user?.email) {
              return {
                ...req,
                status: 'rejected',
                rejectionReason: 'Vi phạm bản quyền / 18+ / chính sách - Tịch thu toàn bộ doanh thu tháng & cấm tài khoản vĩnh viễn',
              };
            }
            return req;
          })
        );
        // Nếu chính tài khoản đang đăng nhập là tác giả bị phạt
        if (user?.displayName === report.author) {
          setUser((prev) => {
            if (!prev) return null;
            return {
              ...prev,
              isBanned: true,
              authorEarnedXu: 0,
              notifications: [
                {
                  id: `notif-${Date.now()}`,
                  title: '🚫 TÀI KHOẢN BỊ KHÓA VĨNH VIỄN DO VI PHẠM',
                  message: 'Tài khoản của bạn đã bị cấm vĩnh viễn và mất toàn bộ doanh thu tháng do vi phạm chính sách tác quyền/nội dung theo quyết định của Ban Quản Trị.',
                  type: 'system',
                  createdAt: Date.now(),
                  isRead: false,
                },
                ...(prev.notifications || []),
              ],
            };
          });
        }
      }
    } catch (err) {
      console.error('Lỗi xử lý báo cáo trên Firestore:', err);
    }
  };

  // VIP Purchase & Unlock (Bảo vệ bằng Firestore runTransaction - tuyệt đối không trừ tiền ở client)
  const executeUnlockPurchase = async (
    type: 'chapter' | 'full_book',
    price: number,
    targetNovel?: Novel | null,
    targetChapter?: Chapter | null
  ): Promise<boolean> => {
    const novel = targetNovel || purchasingTarget?.novel || selectedNovel;
    const chapter = targetChapter || purchasingTarget?.chapter || selectedChapter;
    const targetUser = user || activeUser;

    if (!targetUser || !targetUser.isLoggedIn || targetUser.id === 'guest') {
      setAuthModalMode('login');
      setIsAuthModalOpen(true);
      return false;
    }

    if (!novel) {
      showGlobalBanner('Không tìm thấy thông tin tác phẩm để mở khóa.', 'error');
      return false;
    }

    let txResult;
    try {
      txResult = await purchaseVipItemWithTransaction({
        userId: targetUser.id,
        novelId: novel.id,
        novelTitle: novel.title,
        type,
        price,
        chapterId: chapter?.id,
        chapterNumber: chapter?.number,
        chapterSlug: chapter?.slug,
        chapterIdentifiers: [],
      });
    } catch (err: any) {
      const errMsg = String(err?.message || 'Giao dịch mở khóa thất bại. Vui lòng thử lại!');
      if (errMsg.includes('Số dư') || errMsg.includes('không đủ')) {
        setIsTopUpOpen(true);
      }
      showGlobalBanner(errMsg, 'error', 6000);
      return false;
    }

    // Nếu chương/truyện đã mở khóa trước đó trên Server -> đồng bộ lại state & thoát không trừ tiền
    if (txResult.alreadyUnlocked) {
      setUser((prev) =>
        prev
          ? {
              ...prev,
              xuBalance: txResult.newXuBalance,
              authorEarnedXu: txResult.newAuthorEarnedXu,
              purchasedChapters: txResult.purchasedChapters,
              unlockedChapters: txResult.unlockedChapters,
              unlockedFullBooks: txResult.unlockedFullBooks,
            }
          : null
      );
      if (type === 'full_book') {
        setIsVipPurchaseOpen(false);
        setPurchasingTarget(null);
      }
      showGlobalBanner('Nội dung này đã được mở khóa trong tài khoản của bạn.', 'success', 4000);
      await refreshUserData().catch(() => {});
      return true;
    }

    const totalRemaining = parseFloat((txResult.newXuBalance + txResult.newAuthorEarnedXu).toFixed(2));

    // Cập nhật Global State từ kết quả chính xác của Firestore Transaction
    setUser((prev) => {
      if (!prev) return null;
      return {
        ...prev,
        xuBalance: txResult.newXuBalance,
        authorEarnedXu: txResult.newAuthorEarnedXu,
        purchasedChapters: txResult.purchasedChapters,
        unlockedFullBooks: txResult.unlockedFullBooks,
        unlockedChapters: txResult.unlockedChapters,
        purchases: (txResult.purchaseRecord
          ? [txResult.purchaseRecord, ...(prev.purchases || [])]
          : (prev.purchases || [])
        ).slice(0, 80),
        notifications: [txResult.notification, ...(prev.notifications || [])].slice(0, 30),
        unreadNotifCount: Math.max(0, Number(prev.unreadNotifCount ?? 0)) + 1,
      };
    });

    refreshUserData().catch(() => {});

    // Thông báo thành công và đóng modal
    if (type === 'full_book') {
      setIsVipPurchaseOpen(false);
      setPurchasingTarget(null);
      showGlobalBanner(`🎉 Chúc mừng! Bạn đã chốt đơn mua TRỌN BỘ "${novel.title}" thành công! Trừ -${formatXu(price)} Xu. Tất cả các chương đã mở khóa vĩnh viễn.`, 'success', 6000);
    } else {
      showGlobalBanner(`💎 Mở khóa thành công chương ${chapter?.number || ''}! Đã trừ -${formatXu(price)} Xu. Số dư ví còn lại: ${formatXu(totalRemaining)} Xu.`, 'success', 5000);
    }

    // Chia nhuận bút và gửi thông báo cho Tác giả / Editor bằng increment() an toàn
    const isEditorWork = Boolean(novel.editor && (!novel.isOriginal || novel.publisherRoles?.includes('editor')));
    let royaltyRate = 0.95;
    if (isEditorWork) {
      royaltyRate = novel.isExclusive ? 0.90 : 0.70;
    }
    const earnedXu = price > 0 ? Math.max(0.01, parseFloat((price * royaltyRate).toFixed(2))) : 0;
    const rawNovel = novel as any;
    const uploaderUid = String(
      rawNovel?.authorId ||
        rawNovel?.uploaderId ||
        rawNovel?.userId ||
        rawNovel?.createdBy ||
        rawNovel?.creatorId ||
        novel.submittedBy?.userId ||
        ''
    ).trim();
    const authorTargetIdOrName = uploaderUid || novel.editor || novel.author || 'creator';
    const authorTargetEmail = String(
      rawNovel?.authorEmail ||
        rawNovel?.uploaderEmail ||
        rawNovel?.creatorEmail ||
        novel.submittedBy?.userEmail ||
        rawNovel?.email ||
        ''
    ).trim();
    const uploaderDisplayName = String(
      rawNovel?.uploaderName ||
        rawNovel?.creatorName ||
        novel.submittedBy?.userName ||
        rawNovel?.posterName ||
        rawNovel?.teamName ||
        ''
    ).trim();

    if (earnedXu > 0) {
      try {
        await creditAuthorRoyaltyAndNotify({
          authorIdOrName: authorTargetIdOrName,
          uploaderUid,
          authorEmail: authorTargetEmail,
          editorName: novel.editor,
          uploaderName: uploaderDisplayName,
          novelId: novel.id,
          novelTitle: novel.title,
          type,
          chapterNumber: chapter?.number,
          pricePaid: price,
          earnedXu,
          buyerName: targetUser.displayName || targetUser.email || 'Độc giả',
          buyerEmail: targetUser.email || '',
          buyerUid: targetUser.id,
          buyerAuthUid: auth.currentUser?.uid || '',
        });
      } catch (err) {
        console.error('LOI_CONG_XU_TAC_GIA:', err);
      }
    }

    // Đồng bộ server background
    unlockVipItemOnServer({
      userId: targetUser.id,
      userEmail: targetUser.email,
      userName: targetUser.displayName,
      novelId: novel.id,
      chapterId: chapter?.id,
      chapterNumber: chapter?.number,
      type,
      novelTitle: novel.title,
      authorName: novel.author,
      editorName: novel.editor,
      isExclusive: novel.isExclusive,
      isEditor: isEditorWork,
      isOriginal: novel.isOriginal,
      clientBalance: totalRemaining,
      price,
    }).catch(() => {});

    return true;
  };

  const handleConfirmPurchase = async (type: 'chapter' | 'full_book', price: number) => {
    const targetNovel = purchasingTarget?.novel || selectedNovel;
    const targetChapter = purchasingTarget?.chapter || selectedChapter;
    await executeUnlockPurchase(type, price, targetNovel, targetChapter);
  };

  const [vipPurchaseMode, setVipPurchaseMode] = useState<'all' | 'full_book_only' | 'chapter_only'>('all');

  const handleOpenVipPurchase = (
    novel: Novel, 
    chapter: Chapter, 
    mode: 'all' | 'full_book_only' | 'chapter_only' = 'all'
  ) => {
    setPurchasingTarget({ novel, chapter });
    setVipPurchaseMode(mode);
    setIsVipPurchaseOpen(true);
  };

  // Mở khóa trực tiếp chương lẻ không cần qua pop-up rườm rà (yêu cầu hình 3)
  const handleDirectUnlockChapter = async (novel: Novel, chapter: Chapter, price: number): Promise<boolean> => {
    return await executeUnlockPurchase('chapter', price, novel, chapter);
  };



  // Lấy mốc thời gian hiện tại 1 lần khi mở trang/đổi tab/đổi mục (không chạy vòng lặp setInterval)
  const publicFilterNowMs = useMemo(
    () => Date.now(),
    [currentTab, currentNovelPage, selectedMainCategory, selectedGenre, isShortStoryMode]
  );

  // STRICT 4 MAIN CATEGORIES FILTERING (Truyện Nam, Truyện Nữ, Đam Mỹ, Truyện Sáng Tác) & SORTING
  const filteredAndSortedNovels = useMemo(() => {
    let list = Array.isArray(novels) ? [...novels] : [];

    // 0. Lọc trực tiếp ở client (0 Reads): loại bỏ tuyệt đối truyện isHidden === true HOẶC chưa tới giờ hẹn đăng
    const nowMs = publicFilterNowMs;
    list = list.filter(
      (n) => n && n.isHidden !== true && !isNovelScheduledInFuture(n, nowMs) && isNovelPubliclyVisible(n, nowMs)
    );

    // 1. Khi đang có từ khóa tìm kiếm: CHỈ khớp đúng Tên truyện hoặc Tác giả (có dấu / không dấu)
    if (searchQuery.trim()) {
      const rawQ = searchQuery.toLowerCase().trim();
      const normQ = removeVietnameseTones(searchQuery);
      const keywords = normQ.split(/\s+/).filter(Boolean);

      const searchMatches = list.filter((novel) => {
        const titleRaw = (novel.title || '').toLowerCase();
        const authorRaw = (novel.author || '').toLowerCase();

        const titleNorm = removeVietnameseTones(novel.title || '');
        const authorNorm = removeVietnameseTones(novel.author || '');

        if (
          titleRaw.includes(rawQ) ||
          titleNorm.includes(normQ) ||
          authorRaw.includes(rawQ) ||
          authorNorm.includes(normQ)
        ) {
          return true;
        }

        if (
          keywords.length > 0 &&
          (keywords.every((kw) => titleNorm.includes(kw)) ||
            keywords.every((kw) => authorNorm.includes(kw)))
        ) {
          return true;
        }

        return false;
      });

      return searchMatches.sort(
        (a, b) =>
          (b.updatedAt || b.createdAt || b.lastChapterUpdatedAt || 0) -
          (a.updatedAt || a.createdAt || a.lastChapterUpdatedAt || 0)
      );
    }

    // 2. Phân mục chính: Chọn mục thể loại chính nào thì CHỈ hiện đúng thể loại chính đó! (Khóa chặt, không lẫn Đam Mỹ hay thể loại khác)
    if (selectedMainCategory !== 'all') {
      list = list.filter((n) => {
        if (selectedMainCategory === 'truyen-sang-tac') {
          return n.mainCategory === 'truyen-sang-tac' || n.isOriginal === true;
        }
        return n.mainCategory === selectedMainCategory;
      });
    }

    // 3. Lọc theo Thể Loại Phụ được chọn (đi kèm chung với thể loại chính)
    if (selectedGenre) {
      const q = selectedGenre.toLowerCase().trim();
      list = list.filter((novel) =>
        (Array.isArray(novel.categories) ? novel.categories : []).some((c) => String(c || '').toLowerCase().includes(q) || q.includes(String(c || '').toLowerCase()))
      );
    }

    // 3.5. Lọc theo định dạng Truyện Ngắn (Format bổ sung không ảnh hưởng 3 phân mục chính)
    if (isShortStoryMode) {
      list = list.filter((novel) => novel.isShortStory === true);
    }

    // 4. Quy tắc sắp xếp ĐỒNG NHẤT cho mọi tài khoản (Admin, thành viên, khách) theo mốc công khai thực tế:
    const getSortTime = (n: Novel) => getNovelEffectiveSortTime(n, nowMs);
    const compareByLatestUpdated = (a: Novel, b: Novel) => {
      const timeDiff = getSortTime(b) - getSortTime(a);
      if (timeDiff !== 0) return timeDiff;
      const chapDiff = Number(b.lastChapterUpdatedAt || b.createdAt || 0) - Number(a.lastChapterUpdatedAt || a.createdAt || 0);
      if (chapDiff !== 0) return chapDiff;
      return String(a.id || '').localeCompare(String(b.id || ''));
    };

    if (currentTab === 'completed') {
      list = list
        .filter((n) => n.status === 'Hoàn thành' || n.status === 'Full')
        .sort(compareByLatestUpdated);
    } else if (currentTab === 'latest') {
      list = list.sort(compareByLatestUpdated);
    } else if (currentTab === 'home') {
      list = list.sort((a, b) => {
        const viewDiff = Number(b.views || 0) - Number(a.views || 0);
        if (viewDiff !== 0) return viewDiff;
        return compareByLatestUpdated(a, b);
      });
    }

    return list;
  }, [novels, selectedMainCategory, selectedGenre, searchQuery, currentTab, isShortStoryMode, publicFilterNowMs]);

  // Phân trang tự động theo màn hình: Desktop 5 cột -> 25 truyện/trang; Mobile 2 cột -> 24 truyện/trang
  const NOVELS_PER_PAGE = isMobileViewport ? 24 : 25;
  const totalNovelPages = Math.max(1, Math.ceil((filteredAndSortedNovels?.length || 0) / NOVELS_PER_PAGE));
  const safeCurrentNovelPage = Math.min(currentNovelPage, totalNovelPages);
  const paginatedNovels = useMemo(() => {
    const start = (safeCurrentNovelPage - 1) * NOVELS_PER_PAGE;
    return (filteredAndSortedNovels || []).slice(start, start + NOVELS_PER_PAGE);
  }, [filteredAndSortedNovels, safeCurrentNovelPage, NOVELS_PER_PAGE]);

  const paginationDisplayPages = useMemo<(number | 'ellipsis-left' | 'ellipsis-right')[]>(() => {
    if (totalNovelPages <= 7) {
      return Array.from({ length: totalNovelPages }, (_, i) => i + 1);
    }
    const items: (number | 'ellipsis-left' | 'ellipsis-right')[] = [1];
    const start = Math.max(2, safeCurrentNovelPage - 1);
    const end = Math.min(totalNovelPages - 1, safeCurrentNovelPage + 1);
    if (start > 2) items.push('ellipsis-left');
    for (let i = start; i <= end; i++) {
      items.push(i);
    }
    if (end < totalNovelPages - 1) items.push('ellipsis-right');
    items.push(totalNovelPages);
    return items;
  }, [totalNovelPages, safeCurrentNovelPage]);

  const handleChangeNovelPage = useCallback((nextPage: number) => {
    const clamped = Math.max(1, Math.min(totalNovelPages, nextPage));
    setCurrentNovelPage(clamped);
    if (novelListTopRef.current) {
      novelListTopRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else {
      window.scrollTo({ top: 380, behavior: 'smooth' });
    }
  }, [totalNovelPages]);

  useEffect(() => {
    if (currentNovelPage > totalNovelPages) {
      setCurrentNovelPage(totalNovelPages);
    }
  }, [currentNovelPage, totalNovelPages]);

  // Reset trang về 1 khi chuyển tab hoặc bộ lọc
  useEffect(() => {
    setCurrentNovelPage(1);
  }, [currentTab, selectedMainCategory, selectedGenre, searchQuery, isShortStoryMode]);

  // Kích hoạt tìm kiếm: Xóa các modal/trang con để mở danh sách kết quả tìm kiếm trên trang chủ
  const handlePerformSearch = (query: string) => {
    setSearchQuery(query);
    if (query.trim()) {
      setSelectedNovel(null);
      setSelectedChapter(null);
      setSelectedCreator(null);
      setActivePageView(null);
      setSelectedGenre(null);
      navigate('/');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleResumeReading = (novel: Novel, progress: ReadingProgress) => {
    const chapter = novel.chapters?.find((c) => c.number === progress.chapterNumber) || novel.chapters?.[0];
    const chapNum = chapter ? chapter.number : (progress.chapterNumber || 1);
    const slugOrId = novel.slug || novel.id;
    navigate(`/truyen/${slugOrId}/chuong-${chapNum}`);
    setSelectedNovel(novel);
    if (chapter) setSelectedChapter(chapter);
    setSelectedCreator(null);
    setActivePageView(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const pendingSubmissionsCount = adminLoadedTabsRef.current.has('submissions')
    ? (novelSubmissions || []).filter((s) => s.status === 'pending')?.length || 0
    : adminServerPendingCounts.submissions;
  const pendingReportsCount = adminLoadedTabsRef.current.has('reports')
    ? (novelReports || []).filter((r) => r.status === 'pending')?.length || 0
    : adminServerPendingCounts.reports;
  const pendingWithdrawalCount = Math.max(0, adminServerPendingCounts.withdrawals || 0);
  const effectiveTopUpPendingCount = Math.max(0, adminServerPendingCounts.topups || 0);
  const pendingChatsCount = Math.max(0, adminServerPendingCounts.chats || 0);
  const totalPendingAdminCount =
    effectiveTopUpPendingCount +
    pendingSubmissionsCount +
    pendingReportsCount +
    pendingWithdrawalCount +
    pendingChatsCount;

  // Người đăng truyện: Tác giả, Editor, Admin, hoặc đã có truyện sáng tác/đăng tải
  const isStoryPublisher = Boolean(
    activeUser &&
    activeUser.isLoggedIn &&
    activeUser.id !== 'guest' &&
    (
      activeUser.role === 'author' ||
      (activeUser.role as string) === 'editor' ||
      activeUser.role === 'admin' ||
      (activeUser.authorEarnedXu && activeUser.authorEarnedXu > 0) ||
      Boolean((activeUser as any).isCreator) ||
      (novels || []).some((n) => doesNovelBelongToUser(n, activeUser, auth.currentUser?.uid, auth.currentUser?.email))
    )
  );

  // Ẩn Header chung của Web khi đang ở trang đọc chương để tránh chồng chéo 2 thanh tiêu đề trên Mobile
  const isInChapterReader = Boolean(!isResolvingRoute && !routeError && selectedChapter && selectedNovel);

  return (
    <div className={`min-h-screen w-full overflow-x-hidden ${theme === 'light' ? 'bg-slate-50 text-slate-800' : 'bg-slate-900 text-slate-200'} font-sans selection:bg-blue-500/20 selection:text-blue-600 transition-colors duration-300`}>
      {/* Top Header with Role Switcher & 3 Main Categories Bar (Ẩn khi đang trong trang đọc chương) */}
      {!isInChapterReader && (
      <Header
        currentTab={currentTab}
        setCurrentTab={setCurrentTab}
        selectedMainCategory={selectedMainCategory}
        setSelectedMainCategory={(cat) => {
          setSelectedMainCategory(cat);
          setIsShortStoryMode(false);
          setSelectedGenre(null);
          setActivePageView(null);
          setSelectedNovel(null);
          setSelectedChapter(null);
          setSelectedCreator(null);
          setCurrentTab('latest');
          navigate('/');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        isShortStoryActive={isShortStoryMode}
        onSelectShortStory={() => {
          setIsShortStoryMode(true);
          setSelectedMainCategory('all');
          setSelectedGenre(null);
          setActivePageView(null);
          setSelectedNovel(null);
          setSelectedChapter(null);
          setSelectedCreator(null);
          setCurrentTab('latest');
          navigate('/truyen-ngan');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        searchQuery={searchQuery}
        setSearchQuery={handlePerformSearch}
        allNovels={novels}
        onSelectNovel={handleSelectNovel}
        onPerformSearch={handlePerformSearch}
        theme={theme}
        setTheme={setTheme}
        genres={genres}
        selectedGenre={selectedGenre}
        onSelectGenre={setSelectedGenre}
        onMarkNotificationsRead={handleMarkAllNotificationsRead}
        onRefreshNotifications={refreshNotifications}
        onOpenNotificationsBell={openNotificationBell}
        onOpenAccount={() => setIsAccountModalOpen(true)}
        onOpenXmlModal={() => setIsXmlModalOpen(true)}
        onOpenTopUp={() => setIsTopUpOpen(true)}
        onOpenWithdraw={() => setIsWithdrawOpen(true)}
        isStoryPublisher={isStoryPublisher}
        onOpenAdmin={() => setIsAdminOpen(true)}
        onOpenArchitecture={() => setIsArchitectureOpen(true)}
        onOpenVipPolicy={() => setIsVipPolicyOpen(true)}
        onToggleRole={handleToggleRole}
        onSelectRole={handleSelectRole}
        user={activeUser}
        hasPendingApplication={(novelSubmissions || []).some(
          (s) => (s.submittedBy?.userId === activeUser.id || (activeUser.email && s.submittedBy?.userEmail && s.submittedBy.userEmail.toLowerCase() === activeUser.email.toLowerCase())) && s.status === 'pending'
        )}
        pendingCount={totalPendingAdminCount}
        onOpenDailyReward={() => setIsDailyRewardOpen(true)}
        hasClaimedToday={!canClaimDailyReward}
        onOpenAuthorShowcase={() => handleOpenAuthorShowcase()}
        onOpenRegisterCreator={() => {
          setIsRegisterCreatorOpen(true);
        }}
        onOpenProfile={() => handleSelectCreator(activeUser.displayName, activeUser.id)}
        onOpenPurchasedNovels={() => {
          setSelectedNovel(null);
          setSelectedChapter(null);
          setSelectedCreator(null);
          setActivePageView('purchased-novels');
          navigate('/tu-truyen-cua-ban');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onOpenInterestedNovels={() => {
          setSelectedNovel(null);
          setSelectedChapter(null);
          setSelectedCreator(null);
          setActivePageView('purchased-novels');
          navigate('/tu-truyen-cua-ban');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onOpenFollowingCreators={() => setIsFollowingNovelsOpen(true)}
        onOpenMyNovels={() => {
          setSelectedNovel(null);
          setSelectedChapter(null);
          setSelectedCreator(null);
          setActivePageView('my-novels');
          navigate('/tu-truyen');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onOpenSubmitNovel={() => {
          // Lần đầu độc giả đăng ký đăng truyện: Mở khung Đăng Ký Người Sáng Tác & Editor (Chuẩn Ảnh 2 & Ảnh 3)
          if (activeUser.role === 'reader' || (!activeUser.role && activeUser.id !== 'admin')) {
            setIsRegisterCreatorOpen(true);
          } else {
            // Tác giả / Editor / Admin đã được duyệt: Mở trang Thêm truyện mới (Chuẩn Ảnh 1)
            setSelectedNovel(null);
            setSelectedChapter(null);
            setSelectedCreator(null);
            setActivePageView('submit-novel');
            navigate('/dang-truyen');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }
        }}
        onOpenReadingHistory={() => {
          setSelectedNovel(null);
          setSelectedChapter(null);
          setSelectedCreator(null);
          setActivePageView('reading-history');
          navigate('/lich-su-doc');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onOpenBookmarks={() => {
          setSelectedNovel(null);
          setSelectedChapter(null);
          setSelectedCreator(null);
          setActivePageView('saved-novels');
          navigate('/truyen-da-luu');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onOpenStats={() => {
          setSelectedNovel(null);
          setSelectedChapter(null);
          setSelectedCreator(null);
          setActivePageView('stats');
          navigate('/thong-ke');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onOpenInfo={() => setIsUserInfoOpen(true)}
        onOpenChangePassword={() => setIsChangePasswordOpen(true)}
        onLogout={handleLogout}
        onLogin={() => {
          setAuthModalMode('login');
          setIsAuthModalOpen(true);
        }}
        onOpenLogin={() => {
          setAuthModalMode('login');
          setIsAuthModalOpen(true);
        }}
        onOpenRegister={() => {
          setAuthModalMode('register');
          setIsAuthModalOpen(true);
        }}
        onHomeClick={handleReturnToHome}
        onOpenChat={() => {
          setIsChatWidgetOpen(true);
        }}
        unreadChatCount={unreadChatCount}
      />
      )}

      {/* Toast Real-time thông báo nạp tiền thành công khi Admin vừa duyệt (Không cần F5) */}
      {topUpSuccessToast && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 bg-gradient-to-r from-emerald-600 via-teal-600 to-emerald-600 text-white font-extrabold text-xs sm:text-sm px-5 py-3 rounded-2xl shadow-2xl flex items-center gap-2.5 animate-in slide-in-from-top-4 duration-300 border-2 border-emerald-300">
          <CheckCircle2 className="w-5 h-5 text-emerald-200 flex-shrink-0 animate-bounce" />
          <span>{topUpSuccessToast.text}</span>
          <button
            onClick={() => setTopUpSuccessToast(null)}
            className="ml-2 p-1 hover:bg-white/20 rounded-lg transition-colors cursor-pointer"
            title="Đóng thông báo"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* LỚP 3: BANNER THÔNG BÁO TÀI KHOẢN BỊ HẠN CHẾ (NỀN VÀNG BẮT BUỘC bg-yellow-400 / bg-yellow-500, TEXT MÀU TỐI, TUYỆT ĐỐI KHÔNG DÙNG ĐỎ) */}
      {isAccountBanned && (
        <div className="w-full bg-yellow-400 dark:bg-yellow-500 border-b-2 border-yellow-600 text-slate-950 px-4 py-3.5 shadow-sm">
          <div className="max-w-6xl mx-auto flex items-center justify-center gap-3 text-xs sm:text-sm font-bold text-center text-slate-950">
            <AlertTriangle className="w-5 h-5 text-slate-950 flex-shrink-0" />
            <span>{BAN_MESSAGE}</span>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <main className={isInChapterReader ? 'overflow-x-hidden' : 'pb-24 overflow-x-hidden'}>
        {isResolvingRoute ? (
          <div className="max-w-4xl mx-auto px-4 py-24 text-center">
            <div className="inline-block p-4 rounded-2xl bg-pink-500/10 text-pink-600 dark:text-pink-400 mb-4 animate-pulse">
              <BookOpen className="w-12 h-12 animate-bounce mx-auto" />
            </div>
            <h2 className="text-xl font-extrabold text-slate-800 dark:text-white mb-2">Đang tải truyện...</h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">Hệ thống đang kết nối dữ liệu truyện theo thời gian thực tại Đạo Tâm.</p>
          </div>
        ) : routeError ? (
          <div className="max-w-xl mx-auto px-4 py-24 text-center">
            <div className="inline-block p-4 rounded-2xl bg-rose-500/10 text-rose-600 dark:text-rose-400 mb-4">
              <AlertCircle className="w-12 h-12 mx-auto" />
            </div>
            <h2 className="text-xl font-extrabold text-slate-800 dark:text-white mb-2">Không tìm thấy nội dung</h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 mb-6">{routeError}</p>
            <button
              onClick={handleReturnToHome}
              className="px-6 py-2.5 min-h-[44px] rounded-xl bg-pink-600 hover:bg-pink-700 text-white font-bold text-sm shadow-lg shadow-pink-600/30 transition-all cursor-pointer"
            >
              Quay về trang chủ
            </button>
          </div>
        ) : selectedChapter && selectedNovel ? (
          /* CHAPTER READER SCREEN (KARAOKE TTS + MULTI-VOICE + AUTO NEXT CHAPTER + DRM ANTI-THEFT + VIP LOCK) */
          <ChapterReader
            novel={selectedNovel}
            chapter={selectedChapter}
            readerSettings={readerSettings}
            setReaderSettings={setReaderSettings}
            onSelectChapter={(novel, chapter) => handleSelectChapter(novel, chapter)}
            onBackToNovel={() => {
              navigate(`/truyen/${(selectedNovel.slug && selectedNovel.slug.trim()) || normalizeStoryId(selectedNovel.id) || selectedNovel.id}`);
              setSelectedChapter(null);
            }}
            onSaveProgress={handleSaveProgress}
            user={activeUser}
            onOpenVipPurchase={handleOpenVipPurchase}
            onDirectUnlockChapter={handleDirectUnlockChapter}
            onOpenAuthModal={() => {
              setAuthModalMode('login');
              setIsAuthModalOpen(true);
            }}
            onOpenTopUp={() => setIsTopUpOpen(true)}
            onOpenReport={handleOpenReport}
            onRecordRealView={handleRecordRealView}
          />
        ) : selectedNovel ? (
          /* NOVEL DETAIL & DETAILED TOC (COMMENTS & ZERO RECOMMENDATIONS) */
          <NovelDetail
            novel={selectedNovel}
            savedProgress={(activeUser?.readingHistory || []).find((h) => h.novelId === selectedNovel.id)}
            isBookmarked={
              (activeUser?.bookmarks || []).some(
                (bid) => bid === selectedNovel.id || normalizeStoryId(bid) === normalizeStoryId(selectedNovel.id)
              ) ||
              localSavedIds.some(
                (bid) => bid === selectedNovel.id || normalizeStoryId(bid) === normalizeStoryId(selectedNovel.id)
              )
            }
            onToggleBookmark={handleToggleBookmark}
            onSelectChapter={(novelWithChapters, chapter, autoPlay) => {
              handleSelectChapter(novelWithChapters, chapter, autoPlay);
            }}
            onOpenYouTubePage={handleOpenYouTubePage}
            onBack={() => {
              navigate('/');
              setSelectedNovel(null);
              setSelectedChapter(null);
            }}
            user={activeUser}
            onOpenVipPurchase={handleOpenVipPurchase}
            onOpenDonateNovel={handleOpenDonateNovel}
            onToggleHideNovel={handleToggleHideNovel}
            isTogglingHide={togglingHideNovelIds.has(selectedNovel.id)}
            onDeleteNovel={handleDeleteNovel}
            onOpenEditNovel={handleOpenEditNovel}
            onOpenBatchUpload={handleOpenBatchUpload}
            onOpenNominate={(novel) => {
              setNominatingNovel(novel);
              setIsNominateOpen(true);
            }}
            onOpenAuthorShowcase={(authorName) => {
              const isUploaderMatch = Boolean(
                selectedNovel?.submittedBy?.userId &&
                (authorName.trim().toLowerCase() === (selectedNovel.editor || '').trim().toLowerCase() ||
                  authorName.trim().toLowerCase() === (selectedNovel.submittedBy?.userName || '').trim().toLowerCase())
              );
              handleSelectCreator(
                authorName,
                isUploaderMatch ? selectedNovel?.submittedBy?.userId : undefined
              );
            }}
            onOpenReport={handleOpenReport}
            allNovels={novels}
            onSelectNovel={(n) => {
              handleSelectNovel(n);
            }}
            onHomeClick={handleReturnToHome}
            onUpdateNovelChapters={handleUpdateNovelChapters}
          />
        ) : selectedCreator ? (
          /* TRANG CÁ NHÂN NGƯỜI SÁNG TÁC (ÁP DỤNG CHUNG TÁC GIẢ, EDITOR VÀ ADMIN) */
          <CreatorProfile
            creator={selectedCreator}
            allNovels={novels}
            currentUser={activeUser}
            onBack={() => {
              navigate('/');
              setSelectedCreator(null);
            }}
            onSelectNovel={(n) => {
              setSelectedCreator(null);
              handleSelectNovel(n);
            }}
            onFollowToggle={handleFollowCreator}
            onOpenDonateModal={(creatorData) => {
              setDonatingCreator(creatorData);
              setIsDonateOpen(true);
            }}
            onSelectCreator={handleSelectCreator}
            onOpenEditProfile={() => setIsEditProfileOpen(true)}
            onOpenSubmitNovel={() => {
              setSelectedCreator(null);
              setActivePageView('submit-novel');
              navigate('/dang-truyen');
            }}
            onOpenRegisterCreator={() => setIsRegisterCreatorOpen(true)}
            onOpenDirectChat={(target) => {
              setChatInitialTarget(target);
              setIsChatWidgetOpen(true);
            }}
            onOpenPurchasedNovels={() => {
              setSelectedCreator(null);
              navigate('/tu-truyen-cua-ban');
            }}
          />
        ) : activePageView === 'my-novels' ? (
          /* TRANG TỦ TRUYỆN > TRUYỆN CỦA BẠN (HÌNH 3 - DẠNG TRANG) */
          <MyNovelsModal
            isOpen={true}
            isPageView={true}
            onClose={() => {
              navigate('/');
              setActivePageView(null);
            }}
            user={activeUser}
            novels={novels}
            onOpenSubmitNovel={() => {
              setActivePageView('submit-novel');
              navigate('/dang-truyen');
            }}
            onEditNovel={handleOpenEditNovel}
            onViewNovel={(novel) => {
              handleSelectNovel(novel);
            }}
            onViewChapterList={(novel) => {
              handleOpenAuthorChapterList(novel);
            }}
            onBatchUploadChapters={handleOpenBatchUpload}
            onAddNewChapter={handleOpenPublishChapter}
            onManageComments={(novel) => {
              handleSelectNovel(novel);
            }}
            onToggleHideNovel={handleToggleHideNovel}
            togglingHideNovelIds={togglingHideNovelIds}
            onDeleteNovel={handleDeleteNovel}
            onUpdateNovelFlags={handleUpdateNovelFlags}
          />
        ) : activePageView === 'author-chapters' && managingChaptersNovel ? (
          /* TRANG 1: DANH SÁCH CHƯƠNG CỦA TÁC PHẨM (DẠNG TRANG RIÊNG, KHÔNG POPUP/MODAL) */
          <AuthorChapterListPage
            novel={managingChaptersNovel}
            onHomeClick={handleReturnToHome}
            onBackToMyNovels={() => {
              setManagingChaptersNovel(null);
              setEditingChapterTarget(null);
              setActivePageView('my-novels');
              navigate('/tu-truyen');
            }}
            onAddChapter={handleOpenPublishChapter}
            onEditChapter={handleOpenAuthorEditChapter}
            onViewChapter={(novelItem, ch) => {
              handleSelectChapter(novelItem, ch);
            }}
            onNovelChaptersSynced={(novelId, syncedChaps) =>
              handleSyncAuthorNovelChapters(novelId, syncedChaps)
            }
          />
        ) : activePageView === 'author-edit-chapter' && managingChaptersNovel && editingChapterTarget ? (
          /* TRANG 2: CHỈNH SỬA CHƯƠNG (DẠNG TRANG RIÊNG, KHÔNG POPUP/MODAL) */
          <AuthorEditChapterPage
            novel={managingChaptersNovel}
            chapter={editingChapterTarget}
            chaptersList={editingChapterPool}
            onBackToList={() => {
              handleOpenAuthorChapterList(managingChaptersNovel);
            }}
            onSelectChapterToEdit={handleOpenAuthorEditChapter}
            onChapterSaved={(novelId, savedChap, allChaps) =>
              handleSyncAuthorNovelChapters(novelId, allChaps, savedChap)
            }
          />
        ) : activePageView === 'publish-chapter' && publishingChapterNovel ? (
          /* TRANG ĐĂNG CHƯƠNG MỚI (TÍNH TOÁN CHƯƠNG KẾ TIẾP CỦA CHƯƠNG MỚI NHẤT, SOẠN THẢO VÀ PHÁT HÀNH) */
          <PublishChapterPage
            novel={publishingChapterNovel}
            onClose={() => {
              if (publishingChapterNovel) {
                handleOpenAuthorChapterList(publishingChapterNovel);
              } else {
                navigate('/tu-truyen');
                setActivePageView('my-novels');
              }
              setPublishingChapterNovel(null);
            }}
            onSaveChapter={handlePublishNewChapter}
            onViewChapterList={(novel) => {
              handleOpenAuthorChapterList(novel);
            }}
            onHomeClick={handleReturnToHome}
          />
        ) : activePageView === 'edit-novel' && editingNovel ? (
          /* TRANG CHỈNH SỬA TRUYỆN TRONG WEB (NỀN TRẮNG, CHỮ ĐEN/HỒNG, KHÔNG PHẢI POPUP) */
          <EditNovelModal
            isOpen={true}
            isPageView={true}
            isAdmin={activeUser?.role === 'admin' || checkIsAdmin(activeUser?.email)}
            onClose={() => {
              if (editingNovel) {
                navigate(`/truyen/${editingNovel.slug || editingNovel.id}`);
              } else {
                navigate('/tu-truyen');
                setActivePageView('my-novels');
              }
              setEditingNovel(null);
            }}
            novel={editingNovel}
            onSaveNovel={handleSaveEditedNovel}
            onChapterAudioUpdated={handleChapterAudioUpdated}
            onNovelPublishedNow={handleNovelPublishedNow}
            genres={genres}
            onAddNewGenre={handleAddNewGenre}
            onHomeClick={handleReturnToHome}
          />
        ) : activePageView === 'batch-upload' && batchUploadingNovel ? (
          /* TRANG ĐĂNG NHIỀU CHƯƠNG TRONG WEB (CẤU TRÚC DÁN NHANH, SET 0 XU HOẶC SET VIP TỪ CHƯƠNG X, SET LẺ TỪNG CHƯƠNG) */
          <BatchUploadChaptersPage
            novel={batchUploadingNovel}
            onClose={() => {
              if (batchUploadingNovel) {
                navigate(`/truyen/${batchUploadingNovel.slug || batchUploadingNovel.id}`);
              } else {
                navigate('/tu-truyen');
                setActivePageView('my-novels');
              }
              setBatchUploadingNovel(null);
            }}
            onSaveBatchChapters={handleAddBatchChapters}
            onHomeClick={handleReturnToHome}
          />
        ) : activePageView === 'youtube-player' && youtubePlayerNovel ? (
          /* TRANG RIÊNG PHÁT VIDEO & LIỆT KÊ FULL TẬP YOUTUBE (/truyen/:id/youtube) */
          <NovelYouTubePage
            novel={youtubePlayerNovel}
            user={activeUser}
            onBackToNovel={() => handleSelectNovel(youtubePlayerNovel)}
            onHomeClick={handleReturnToHome}
            onOpenVipPurchase={handleOpenVipPurchase}
          />
        ) : activePageView === 'submit-novel' ? (
          /* TRANG ĐĂNG TRUYỆN / ĐĂNG KÝ SÁNG TÁC (HÌNH 4 - DẠNG TRANG) */
          <SubmitNovelModal
            isOpen={true}
            isPageView={true}
            onClose={() => {
              navigate('/');
              setActivePageView(null);
            }}
            user={activeUser}
            genres={genres}
            onAddNewGenre={handleAddNewGenre}
            onDeleteGenre={handleDeleteGenre}
            onSubmitForApproval={handleSubmitNovelForApproval}
            onDirectPublishByAdmin={handleDirectPublishNovel}
          />
        ) : activePageView === 'reading-history' ? (
          /* TRANG TRUYỆN ĐÃ ĐỌC / LỊCH SỬ ĐỌC (HÌNH 5 - DẠNG TRANG) */
          <ReadingHistoryModal
            isOpen={true}
            isPageView={true}
            onClose={() => {
              navigate('/');
              setActivePageView(null);
            }}
            user={activeUser}
            novels={novels}
            onResumeReading={(novelId, chapterId) => {
              const novel = (novels || []).find((n) => n.id === novelId);
              if (novel) {
                const safeChaps = Array.isArray(novel.chapters) ? novel.chapters : [];
                const chapter = safeChaps.find((c) => c.id === chapterId) || safeChaps[0];
                if (chapter) handleSelectChapter(novel, chapter);
              }
            }}
            onClearHistory={handleClearReadingHistory}
          />
        ) : activePageView === 'saved-novels' ? (
          /* TRANG TRUYỆN ĐÃ LƯU / TỦ SÁCH (HÌNH 6 - DẠNG TRANG) */
          <SavedNovelsModal
            isOpen={true}
            isPageView={true}
            onClose={() => {
              navigate('/');
              setActivePageView(null);
            }}
            user={activeUser}
            novels={novels}
            onSelectNovel={(novel) => {
              handleSelectNovel(novel);
            }}
            onRemoveBookmark={handleRemoveBookmark}
            onOpenLogin={() => {
              setAuthModalMode('login');
              setIsAuthModalOpen(true);
            }}
          />
        ) : activePageView === 'stats' ? (
          /* TRANG THỐNG KÊ SÁNG TÁC & LƯỢT ĐỌC (HÌNH 7 - DẠNG TRANG) */
          <AuthorStatsModal
            isOpen={true}
            isPageView={true}
            onClose={() => {
              navigate('/');
              setActivePageView(null);
            }}
            user={activeUser}
            novels={novels}
            onSelectNovel={(novel) => {
              handleSelectNovel(novel);
            }}
          />
        ) : activePageView === 'purchased-novels' ? (
          /* TRANG TỦ TRUYỆN CỦA BẠN (ROUTE: /tu-truyen-cua-ban) - TUYỆT ĐỐI KHÔNG DÙNG POPUP/MODAL */
          <UserPurchasedNovelsPage
            user={activeUser}
            novels={novels}
            onSelectNovel={(novel) => {
              handleSelectNovel(novel);
            }}
            onRemoveBookmark={handleRemoveBookmark}
            onBackToHome={handleReturnToHome}
            onOpenTopUp={() => setIsTopUpOpen(true)}
            onOpenLogin={() => {
              setAuthModalMode('login');
              setIsAuthModalOpen(true);
            }}
          />
        ) : (
          /* HOME CATALOG SCREEN WITH CONTINUE READING BANNER & TOP 10 HOT TRONG NGÀY RIGHT SIDEBAR */
          <>
            <ContinueReadingBanner onNavigateChapter={(url) => navigate(url)} />
            <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 pt-6 sm:pt-8 overflow-x-hidden">


            {/* THÔNG BÁO TOÀN TRANG (GLOBAL BANNER - CHỈ ĐỌC 1 LẦN KHI LOAD TRANG CHỦ) */}
            <GlobalBanner />

            {/* THANH TÌM KIẾM TRUYỆN NỔI BẬT DỄ NHÌN (SPARK QUOTA-SAFE FIRESTORE COMPONENT) */}
            <div className="mb-8">
              <SearchBar novels={novels} onSelectNovel={(novel) => handleSelectNovel(novel)} />
            </div>

            {/* BẢNG VÀNG ĐỀ CỬ: TOP 12 TRUYỆN ĐƯỢC ĐỀ CỬ NHIỀU NHẤT */}
            <TopNominatedSection
              novels={novels}
              onSelectNovel={(n) => handleSelectNovel(n)}
              onOpenNominate={(n) => {
                setNominatingNovel(n);
                setIsNominateOpen(true);
              }}
              onOpenDailyReward={() => setIsDailyRewardOpen(true)}
              user={activeUser}
              onSelectCreator={handleSelectCreator}
            />


            {/* TWO-COLUMN LAYOUT: MAIN CATALOG + TOP 10 HOT TRONG NGÀY RIGHT SIDEBAR */}
            <div className="flex flex-col lg:flex-row items-start gap-8">
              {/* Left Column: Novels Catalog */}
              <div ref={novelListTopRef} className="flex-1 min-w-0 w-full scroll-mt-20">
                {/* Catalog Section Header */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 mb-6 border-b border-slate-200 dark:border-slate-800">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-pink-600/10 text-pink-600 flex items-center justify-center">
                      {searchQuery.trim() ? <Search className="w-4 h-4 text-pink-600" /> : <Flame className="w-4 h-4" />}
                    </div>
                    <div>
                      <h2 className="text-xl sm:text-2xl font-black text-[#91C9FF] title-ice-blue tracking-tight flex items-center gap-2 flex-wrap">
                        {searchQuery.trim() ? (
                          <>
                            <span>Kết quả tìm kiếm: &ldquo;{searchQuery}&rdquo;</span>
                            <button
                              type="button"
                              onClick={() => setSearchQuery('')}
                              className="text-xs font-semibold px-2 py-0.5 rounded-lg bg-pink-100 hover:bg-pink-200 dark:bg-pink-950/60 dark:hover:bg-pink-900/60 text-pink-700 dark:text-pink-300 transition cursor-pointer"
                              title="Xóa tìm kiếm"
                            >
                              ✕ Xóa tìm kiếm
                            </button>
                          </>
                        ) : (
                          <>
                            {currentTab === 'completed'
                              ? 'Truyện Hoàn Thành'
                              : currentTab === 'latest'
                              ? 'Truyện Mới Cập Nhật'
                              : 'Truyện Hot'}
                            {selectedMainCategory === 'dam-my' && ' • Đam Mỹ'}
                            {selectedMainCategory === 'truyen-nam' && ' • Truyện Nam'}
                            {selectedMainCategory === 'truyen-nu' && ' • Truyện Nữ'}
                            {selectedMainCategory === 'truyen-sang-tac' && ' • Truyện Sáng Tác'}
                            {isShortStoryMode && (
                              <span className="inline-flex items-center gap-1.5 ml-2 text-sm font-semibold text-pink-600 dark:text-pink-400 bg-pink-100/80 dark:bg-pink-950/60 px-2.5 py-0.5 rounded-lg border border-pink-200 dark:border-pink-800">
                                📖 Truyện Ngắn
                                <button
                                  onClick={() => {
                                    setIsShortStoryMode(false);
                                    navigate('/');
                                  }}
                                  className="text-xs hover:text-red-500 cursor-pointer px-1 rounded hover:bg-pink-200 dark:hover:bg-pink-900"
                                  title="Xem tất cả truyện"
                                >
                                  ✕
                                </button>
                              </span>
                            )}
                            {selectedGenre && (
                              <span className="inline-flex items-center gap-1.5 ml-2 text-sm font-semibold text-blue-600 dark:text-cyan-400">
                                • {selectedGenre}
                                <button
                                  onClick={() => setSelectedGenre(null)}
                                  className="text-xs hover:text-red-500 cursor-pointer px-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700"
                                  title="Bỏ lọc thể loại"
                                >
                                  ✕
                                </button>
                              </span>
                            )}
                          </>
                        )}
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Hiển thị {paginatedNovels?.length || 0} / {filteredAndSortedNovels?.length || 0} bộ truyện • Trang {safeCurrentNovelPage}/{totalNovelPages}
                      </p>
                    </div>
                  </div>

                  {/* Filter Tabs */}
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <button
                      onClick={() => {
                        setCurrentTab('latest');
                        setCurrentNovelPage(1);
                      }}
                      className={`px-3 py-1.5 rounded-lg font-semibold transition-all cursor-pointer whitespace-nowrap flex items-center gap-1 ${
                        currentTab === 'latest'
                          ? 'bg-blue-600 text-white shadow-sm'
                          : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-blue-600'
                      }`}
                    >
                      <Clock className="w-3.5 h-3.5" />
                      Mới cập nhật
                    </button>
                    <button
                      onClick={() => {
                        setCurrentTab('home');
                        setCurrentNovelPage(1);
                      }}
                      className={`px-3 py-1.5 rounded-lg font-semibold transition-all cursor-pointer whitespace-nowrap flex items-center gap-1 ${
                        currentTab === 'home'
                          ? 'bg-blue-600 text-white shadow-sm'
                          : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-blue-600'
                      }`}
                    >
                      <Flame className="w-3.5 h-3.5" />
                      Truyện Hot
                    </button>
                    <button
                      onClick={() => {
                        setCurrentTab('completed');
                        setCurrentNovelPage(1);
                      }}
                      className={`px-3 py-1.5 rounded-lg font-semibold transition-all cursor-pointer whitespace-nowrap flex items-center gap-1 ${
                        currentTab === 'completed'
                          ? 'bg-blue-600 text-white shadow-sm'
                          : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-blue-600'
                      }`}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Truyện Full
                    </button>
                  </div>
                </div>

                {/* Novel Grid */}
                {isNovelsLoading ? (
                  <div className="flex flex-col items-center justify-center py-20 text-slate-500">
                    <div className="animate-spin w-8 h-8 border-3 border-rose-500 border-t-transparent rounded-full mb-3" />
                    <span className="text-xs font-semibold text-rose-500">Đang tải danh sách truyện...</span>
                  </div>
                ) : novelsError && (novels?.length || 0) === 0 ? (
                  <div className="text-center py-16 bg-white dark:bg-[#13141c] rounded-2xl border border-rose-200 dark:border-neutral-800 p-6 sm:p-8 shadow-xs">
                    <AlertCircle className="w-10 h-10 text-rose-500 mx-auto mb-3" />
                    <h3 className="text-slate-800 dark:text-neutral-200 font-bold text-sm">
                      Không thể tải danh sách truyện lúc này, vui lòng thử lại
                    </h3>
                    <button
                      type="button"
                      onClick={() => reloadNovels(true)}
                      className="mt-4 px-5 py-2.5 min-h-[44px] rounded-xl bg-gradient-to-r from-pink-600 to-rose-500 hover:from-pink-500 hover:to-rose-600 text-white font-bold text-xs cursor-pointer shadow-md transition"
                    >
                      Tải lại
                    </button>
                  </div>
                ) : (filteredAndSortedNovels?.length || 0) === 0 ? (
                  <div className="text-center py-16 bg-white dark:bg-[#13141c] rounded-2xl border border-slate-200 dark:border-neutral-800 p-6 sm:p-8 shadow-xs">
                    {searchQuery.trim() ? (
                      <>
                        <Search className="w-10 h-10 text-slate-400 dark:text-neutral-500 mx-auto mb-3" />
                        <h3 className="text-slate-800 dark:text-neutral-200 font-bold text-sm">
                          Không tìm thấy kết quả
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-neutral-400 mt-1 mb-4">
                          Không có tác phẩm nào khớp tên truyện hoặc tác giả với &ldquo;{searchQuery}&rdquo;.
                        </p>
                        <button
                          onClick={() => setSearchQuery('')}
                          className="px-4 py-2 min-h-[40px] rounded-xl bg-pink-600 hover:bg-pink-500 text-white font-bold text-xs cursor-pointer shadow-md"
                        >
                          Xem toàn bộ kho truyện
                        </button>
                      </>
                    ) : (
                      <>
                        <BookOpen className="w-10 h-10 text-slate-400 dark:text-neutral-600 mx-auto mb-3" />
                        <h3 className="text-slate-700 dark:text-neutral-300 font-bold text-sm">Hiện chưa có truyện nào thuộc mục này</h3>
                        <p className="text-xs text-slate-500 dark:text-neutral-500 mt-1 mb-4">
                          {activeUser.role !== 'reader'
                            ? 'Bạn có thể là người đầu tiên đăng truyện mới vào danh mục này!'
                            : 'Vui lòng quay lại sau khi ban biên tập cập nhật thêm tác phẩm mới.'}
                        </p>
                        {activeUser.role !== 'reader' && (
                          <button
                            onClick={() => {
                              setSelectedNovel(null);
                              setSelectedChapter(null);
                              setSelectedCreator(null);
                              setActivePageView('submit-novel');
                            }}
                            className="px-4 py-2 min-h-[40px] rounded-xl bg-rose-500 hover:bg-rose-600 text-white font-bold text-xs cursor-pointer shadow-md"
                          >
                            + Đăng Truyện Ngay
                          </button>
                        )}
                      </>
                    )}
                  </div>
                ) : (
                  <>
                    {/* Lưới truyện khít màn hình: Mobile 3 cột, Tablet 4 cột, Desktop 5 cột */}
                    <div className="grid grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2 sm:gap-3 md:gap-4">
                      {(paginatedNovels || []).map((novel) => (
                        <NovelCard
                          key={novel.id}
                          novel={novel}
                          progress={(activeUser?.readingHistory || []).find((h) => h.novelId === novel.id)}
                          onSelect={(n) => handleSelectNovel(n)}
                          onResumeReading={handleResumeReading}
                          onSelectCreator={handleSelectCreator}
                        />
                      ))}
                    </div>

                    {/* Thanh phân trang thân thiện điện thoại & hiển thị tổng số truyện */}
                    <div className="pt-6 pb-2 border-t border-pink-100 dark:border-pink-950/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 font-medium text-center sm:text-left">
                        Đang hiển thị <strong className="text-pink-600 dark:text-pink-400 font-bold">{paginatedNovels?.length || 0}</strong> / Tổng <strong className="text-pink-600 dark:text-pink-400 font-bold">{filteredAndSortedNovels?.length || 0}</strong> truyện • Trang <strong className="text-pink-600 dark:text-pink-400">{safeCurrentNovelPage}</strong>/{totalNovelPages}
                      </div>

                      {totalNovelPages > 1 && (
                        <nav aria-label="Điều hướng phân trang" className="flex items-center justify-center sm:justify-end gap-1.5 flex-wrap">
                          <button
                            type="button"
                            onClick={() => handleChangeNovelPage(safeCurrentNovelPage - 1)}
                            disabled={safeCurrentNovelPage <= 1}
                            className="min-h-[40px] px-3 sm:px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all border flex items-center gap-1 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed bg-white dark:bg-slate-900 border-pink-200 dark:border-pink-900 text-pink-700 dark:text-pink-300 hover:bg-pink-50 dark:hover:bg-pink-950/40 shadow-xs"
                          >
                            <ChevronLeft className="w-4 h-4" />
                            <span>Trang trước</span>
                          </button>

                          {paginationDisplayPages.map((item) => {
                            if (typeof item !== 'number') {
                              return (
                                <span
                                  key={item}
                                  className="px-1.5 text-slate-400 dark:text-slate-500 font-bold select-none"
                                >
                                  ...
                                </span>
                              );
                            }
                            const isActive = item === safeCurrentNovelPage;
                            return (
                              <button
                                key={item}
                                type="button"
                                onClick={() => handleChangeNovelPage(item)}
                                className={`min-w-[40px] min-h-[40px] px-3 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer border ${
                                  isActive
                                    ? 'bg-pink-600 border-pink-600 text-white shadow-md shadow-pink-600/30 scale-105'
                                    : 'bg-white dark:bg-slate-900 border-pink-200 dark:border-pink-900 text-slate-700 dark:text-slate-300 hover:border-pink-400 hover:bg-pink-50 dark:hover:bg-pink-950/40'
                                }`}
                              >
                                {item}
                              </button>
                            );
                          })}

                          <button
                            type="button"
                            onClick={() => handleChangeNovelPage(safeCurrentNovelPage + 1)}
                            disabled={safeCurrentNovelPage >= totalNovelPages}
                            className="min-h-[40px] px-3 sm:px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all border flex items-center gap-1 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed bg-white dark:bg-slate-900 border-pink-200 dark:border-pink-900 text-pink-700 dark:text-pink-300 hover:bg-pink-50 dark:hover:bg-pink-950/40 shadow-xs"
                          >
                            <span>Trang sau</span>
                            <ChevronRight className="w-4 h-4" />
                          </button>
                        </nav>
                      )}
                    </div>
                  </>
                )}
              </div>

              {/* Right Column: TOP 10 TRUYỆN HOT TRONG NGÀY */}
              <Top10HotSidebar
                novels={(novels || []).filter(
                  (n) => n && n.isHidden !== true && !isNovelScheduledInFuture(n, publicFilterNowMs) && isNovelPubliclyVisible(n, publicFilterNowMs)
                )}
                onSelectNovel={(n) => handleSelectNovel(n)}
                onSelectCreator={handleSelectCreator}
              />
            </div>

            {/* TUYỆT ĐỐI KHÔNG CHỨA PHẦN ĐỀ XUẤT TRUYỆN Ở ĐÂY HOẶC BẤT CỨ ĐÂU */}
          </div>
          </>
        )}
      </main>




      {/* TopUp Modal (Chuẩn Hình 3, 4, 5: MBBank, 1 xu = 1đ, Mua Xu to ở giữa) */}
      <TopUpModal
        isOpen={isTopUpOpen}
        onClose={() => setIsTopUpOpen(false)}
        user={activeUser}
        topUpRequests={topUpRequests}
        onSubmitTopUp={handleSubmitTopUp}
        onCancelTopUp={handleCancelTopUp}
        onUpdateBillImage={handleUpdateTopUpBillImage}
        onOpenWithdraw={() => {
          setIsTopUpOpen(false);
          setIsWithdrawOpen(true);
        }}
        isStoryPublisher={isStoryPublisher}
      />

      {/* Withdraw Modal (Rút Xu cho Người Đăng Truyện, Tối thiểu 1000 xu, bắt buộc điền đủ thông tin ngân hàng) */}
      <WithdrawModal
        isOpen={isWithdrawOpen}
        onClose={() => setIsWithdrawOpen(false)}
        user={activeUser}
        withdrawalRequests={withdrawalRequests}
        onSubmitWithdrawal={handleCreateWithdrawal}
      />

      {/* VIP Purchase Modal */}
      {purchasingTarget && (
        <VipPurchaseModal
          isOpen={isVipPurchaseOpen}
          onClose={() => {
            setIsVipPurchaseOpen(false);
            setPurchasingTarget(null);
          }}
          novel={
            selectedNovel?.id === purchasingTarget.novel.id &&
            (selectedNovel.chapters?.length || 0) > (purchasingTarget.novel.chapters?.length || 0)
              ? { ...purchasingTarget.novel, chapters: selectedNovel.chapters }
              : purchasingTarget.novel
          }
          chapter={purchasingTarget.chapter}
          user={activeUser}
          purchaseMode={vipPurchaseMode}
          onConfirmPurchase={async (type, price) => {
            await executeUnlockPurchase(type, price, purchasingTarget.novel, purchasingTarget.chapter);
          }}
          onOpenTopUp={() => setIsTopUpOpen(true)}
        />
      )}

      {/* Admin Dashboard Modal (Duyệt Đơn Tác Giả 5 Chương + STK, Đối Soát Nhuận Bút, Quản Trị - Dạng Trang) */}
      <AdminDashboardModal
        isOpen={(isAdminOpen || activePageView === 'admin') && checkIsAdmin(activeUser.email)}
        onClose={() => {
          setIsAdminOpen(false);
          if (activePageView === 'admin') setActivePageView(null);
        }}
        topUpRequests={topUpRequests}
        onApproveRequest={handleApproveTopUp}
        onRejectRequest={handleRejectTopUp}
        user={activeUser}
        novels={novels}
        onAddBatchChapters={handleAddBatchChapters}
        novelSubmissions={novelSubmissions}
        onApproveNovelSubmission={handleApproveNovelSubmission}
        onRejectNovelSubmission={handleRejectNovelSubmission}
        onHideNovelSubmission={handleHideNovelSubmission}
        onDeleteNovelSubmission={handleDeleteNovelSubmission}
        onToggleHideNovel={handleToggleHideNovel}
        togglingHideNovelIds={togglingHideNovelIds}
        onDeleteNovel={handleDeleteNovel}
        onOpenEditNovel={handleOpenEditNovel}
        withdrawalRequests={withdrawalRequests}
        onApproveWithdrawal={handleApproveWithdrawal}
        onRejectWithdrawal={handleRejectWithdrawal}
        royaltyConfig={royaltyConfig}
        onUpdateRoyaltyConfig={setRoyaltyConfig}
        onOpenXmlModal={() => setIsXmlModalOpen(true)}
        onOpenArchitecture={() => setIsArchitectureOpen(true)}
        novelReports={novelReports}
        onResolveReport={handleResolveReport}
        onOpenAdminMessages={() => {
          setIsAdminOpen(false);
          setIsAdminMessagesOpen(true);
        }}
        onDonateCoinsSuccess={(targetUserId, amount) => {
          if (user && user.id === targetUserId) {
            setUser((prev) => (prev ? { ...prev, xuBalance: (prev.xuBalance || 0) + amount } : null));
            refreshUserData().catch(() => {});
          }
        }}
        onReloadNovels={() => reloadNovels(true)}
        onChapterAudioUpdated={handleChapterAudioUpdated}
        onBatchChaptersAudioUpdated={handleBatchChaptersAudioUpdated}
        onNovelMp3CountsSynced={handleNovelMp3CountsSynced}
        onUpdateNovelYoutubeSettings={handleUpdateNovelYoutubeSettings}
        onTabChange={handleAdminTabLazyLoad}
        serverPendingCounts={adminServerPendingCounts}
        onSupportChatRead={() => adjustAdminPendingCount('chats', -1)}
        onSupportChatsSynced={(unreadCount) => syncAdminPendingCategoryExact('chats', unreadCount)}
        onNovelPublishedNow={handleNovelPublishedNow}
      />

      {/* Edit Novel & Chapters (Page View is primary in-web flow) */}
      {editingNovel && activePageView !== 'edit-novel' && isEditNovelOpen && (
        <EditNovelModal
          isOpen={isEditNovelOpen}
          isPageView={false}
          isAdmin={activeUser?.role === 'admin' || checkIsAdmin(activeUser?.email)}
          onClose={() => {
            setIsEditNovelOpen(false);
            setEditingNovel(null);
          }}
          novel={editingNovel}
          onSaveNovel={handleSaveEditedNovel}
          onChapterAudioUpdated={handleChapterAudioUpdated}
          onNovelPublishedNow={handleNovelPublishedNow}
          genres={genres}
          onAddNewGenre={handleAddNewGenre}
          onHomeClick={handleReturnToHome}
        />
      )}

      {/* Architecture & Deployment Guide Modal */}
      <ArchitectureGuideModal
        isOpen={isArchitectureOpen}
        onClose={() => setIsArchitectureOpen(false)}
      />

      {/* Account Profile Modal */}
      <AccountModal
        isOpen={isAccountModalOpen}
        onClose={() => setIsAccountModalOpen(false)}
        user={activeUser}
        onLogin={() => {
          setIsAccountModalOpen(false);
          setIsAuthModalOpen(true);
        }}
        onLogout={handleLogout}
        onClearHistory={() => {
          setUser((prev) => (prev ? {
            ...prev,
            readingHistory: [],
          } : null));
        }}
        onResumeReading={(novelId, chapterId) => {
          setIsAccountModalOpen(false);
          const novel = (novels || []).find((n) => n.id === novelId);
          if (novel) {
            const safeChaps = Array.isArray(novel.chapters) ? novel.chapters : [];
            const chapter = safeChaps.find((c) => c.id === chapterId) || safeChaps[0];
            if (chapter) handleSelectChapter(novel, chapter);
          }
        }}
        onUpdateProfile={handleUpdateProfile}
        onOpenTopUp={() => {
          setIsAccountModalOpen(false);
          setIsTopUpOpen(true);
        }}
        onOpenAuthorShowcase={() => {
          setIsAccountModalOpen(false);
          handleOpenAuthorShowcase(activeUser.displayName);
        }}
        onOpenSubmitNovel={() => {
          setIsAccountModalOpen(false);
          setSelectedNovel(null);
          setSelectedChapter(null);
          setSelectedCreator(null);
          setActivePageView('submit-novel');
          navigate('/dang-truyen');
        }}
        onOpenRegisterCreator={() => {
          setIsAccountModalOpen(false);
          setIsRegisterCreatorOpen(true);
        }}
        topUpRequests={topUpRequests}
        userSubmissions={novelSubmissions}
      />

      {/* Auth Modal (Bảng Đăng Ký & Đăng Nhập Chuẩn Hình 2 & 3) */}
      <AuthModal
        isOpen={isAuthModalOpen}
        initialMode={authModalMode}
        onClose={() => setIsAuthModalOpen(false)}
        onSuccessLogin={(loggedInUser) => {
          setUser(loggedInUser);
          refreshUserData().catch(() => {});
          setIsAuthModalOpen(false);
          // Khi đăng nhập thì sẽ hiện như hình 4 nhưng mọi thứ đều trống
          setSelectedCreator({
            id: loggedInUser.id,
            name: loggedInUser.displayName,
            avatarUrl: loggedInUser.avatarUrl,
            bio: loggedInUser.bio,
            role: loggedInUser.role,
            email: loggedInUser.email,
            followers: loggedInUser.followers || [],
            xuBalance: loggedInUser.xuBalance || 0,
          });
          setSelectedNovel(null);
          setSelectedChapter(null);
        }}
      />

      {/* Edit Profile Modal (Change Display Name & Avatar with Upload, Presets & URL) */}
      <EditProfileModal
        isOpen={isEditProfileOpen}
        onClose={() => setIsEditProfileOpen(false)}
        user={activeUser}
        onSaveProfile={handleUpdateProfile}
      />

      {/* Register Creator Modal (Author & Editor Registration with 5-chapter draft & Bank Info) */}
      <RegisterCreatorModal
        isOpen={isRegisterCreatorOpen}
        onClose={() => setIsRegisterCreatorOpen(false)}
        user={activeUser}
        genres={genres}
        isCategoriesLoading={isCategoriesLoading}
        categoriesError={categoriesError}
        onAddNewGenre={handleAddNewGenre}
        onSubmitApplication={handleSubmitNovelForApproval}
        existingSubmission={(novelSubmissions || []).find((s) => s.submittedBy?.userId === activeUser.id || s.submittedBy?.userEmail === activeUser.email)}
      />

      {/* Mục 2: Truyện được quan tâm (Hình 3) */}
      <InterestedNovelsModal
        isOpen={isInterestedNovelsOpen}
        onClose={() => setIsInterestedNovelsOpen(false)}
        user={activeUser}
        novels={novels}
        onSelectNovel={(novel) => {
          handleSelectNovel(novel);
        }}
        onToggleInterest={handleToggleInterest}
      />

      {/* Mục 3: Đang theo dõi (Hình 4) */}
      <FollowingNovelsModal
        isOpen={isFollowingNovelsOpen}
        onClose={() => setIsFollowingNovelsOpen(false)}
        user={activeUser}
        novels={novels}
        onSelectNovel={(novel) => {
          handleSelectNovel(novel);
        }}
        onSelectCreator={(creatorName) => handleSelectCreator(creatorName)}
        onUnfollowCreator={(creatorName) => handleFollowCreator(creatorName, false)}
      />


      {/* Mục 9: Thông tin tài khoản & tác giả (Hình 10) */}
      <UserInfoModal
        isOpen={isUserInfoOpen}
        onClose={() => setIsUserInfoOpen(false)}
        user={activeUser}
        onUpdateProfile={handleUpdateUserInfo}
      />

      {/* Mục 10: Đổi mật khẩu (Hình 11) */}
      <ChangePasswordModal
        isOpen={isChangePasswordOpen}
        onClose={() => setIsChangePasswordOpen(false)}
        user={activeUser}
      />

      {/* Footer */}
      <footer className="site-footer bg-[#06080e] border-t border-rose-500/20 py-10 mt-16 text-xs text-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-8 mb-8">
            <div className="md:col-span-2 space-y-3">
              <DaoTamLogo size="sm" />
              <p className="text-white text-xs leading-relaxed max-w-md">
                Nền tảng đọc truyện chữ trực tuyến phong phú. Không gian đọc tĩnh tâm, bảo vệ thị lực, tự động lưu và đồng bộ tiến trình đọc theo tài khoản.
              </p>
            </div>

            <div>
              <h4 className="font-bold text-white uppercase tracking-wider mb-3">Thông Tin &amp; Hỗ Trợ</h4>
              <ul className="space-y-2 text-white">
                <li>
                  <button
                    type="button"
                    onClick={() => setReaderGuideTopic('terms')}
                    className="text-left text-slate-200 hover:text-pink-400 hover:underline transition-colors cursor-pointer"
                  >
                    • Điều khoản sử dụng
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => setReaderGuideTopic('privacy')}
                    className="text-left text-slate-200 hover:text-pink-400 hover:underline transition-colors cursor-pointer"
                  >
                    • Chính sách bảo mật độc giả
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => setReaderGuideTopic('topup')}
                    className="text-left text-slate-200 hover:text-pink-400 hover:underline transition-colors cursor-pointer"
                  >
                    • Hướng dẫn sử dụng &amp; Giải đáp thắc mắc
                  </button>
                </li>
              </ul>
            </div>

            <div>
              <h4 className="font-bold text-white uppercase tracking-wider mb-3">Cam Kết Trải Nghiệm</h4>
              <p className="text-white text-xs leading-relaxed">
                Đạo Tâm tôn trọng trải nghiệm đọc sách thuần khiết của bạn, cam kết tốc độ tải trang nhanh chóng, không quảng cáo chen ngang gây khó chịu.
              </p>
            </div>
          </div>

          <div className="pt-6 border-t border-slate-800/70 flex flex-col sm:flex-row items-center justify-between gap-4 text-[11px] text-white">
            <div>
              &copy; 2026 Đạo Tâm. Hệ thống đọc truyện trực tuyến chuẩn mực.
            </div>
            <div className="flex items-center gap-2 text-white">
              <span className="font-semibold text-white">Fanpage:</span>
              <a 
                href="https://www.facebook.com/docvanghedaotam" 
                target="_blank" 
                rel="noopener noreferrer"
                className="text-[#91C9FF] hover:underline font-medium transition-colors"
              >
                https://www.facebook.com/docvanghedaotam
              </a>
            </div>
          </div>
        </div>
      </footer>

      {/* VIP Policy Modal */}
      <VipPolicyModal
        isOpen={isVipPolicyOpen}
        onClose={() => setIsVipPolicyOpen(false)}
      />

      {/* Trung Tâm Hướng Dẫn & Thông Tin Độc Giả (Static, 0 Firestore Reads) */}
      <ReaderGuideModal
        isOpen={readerGuideTopic !== null}
        initialTopic={readerGuideTopic || 'topup'}
        onClose={() => setReaderGuideTopic(null)}
      />

      {/* Daily Login Reward Modal (5 Flowers, yêu cầu đăng nhập Gmail, 24h cooldown) */}
      <DailyRewardModal
        isOpen={isDailyRewardOpen}
        onClose={() => setIsDailyRewardOpen(false)}
        user={activeUser}
        onClaim={handleClaimDailyFlowers}
        onLogin={() => {
          setIsDailyRewardOpen(false);
          setIsAuthModalOpen(true);
        }}
      />

      {/* Novel Nomination / Flower Gift Modal */}
      {nominatingNovel && (
        <NominateNovelModal
          isOpen={isNominateOpen}
          onClose={() => {
            setIsNominateOpen(false);
            setNominatingNovel(null);
          }}
          novel={nominatingNovel}
          user={activeUser}
          onNominate={handleNominateNovel}
          onOpenDailyReward={() => setIsDailyRewardOpen(true)}
        />
      )}

      {/* Author & Editor Workspace Modal (Quản Lý Tác Phẩm, Soạn & Hẹn Giờ Chương VIP, Doanh Thu & Rút Nhuận Bút >= 100 Xu) */}
      <AuthorDashboardModal
        isOpen={isAuthorShowcaseOpen}
        onClose={() => setIsAuthorShowcaseOpen(false)}
        user={activeUser}
        novels={novels}
        withdrawalRequests={withdrawalRequests}
        onSubmitWithdrawal={handleCreateWithdrawal}
        onSaveChapter={handleSaveChapterFromAuthor}
        onOpenCreateNovel={() => {
          setIsAuthorShowcaseOpen(false);
          setSelectedNovel(null);
          setSelectedChapter(null);
          setSelectedCreator(null);
          setActivePageView('submit-novel');
        }}
        onOpenEditNovel={handleOpenEditNovel}
        onViewChapterList={handleOpenAuthorChapterList}
      />

      {/* Report Novel Modal (Báo Cáo Vi Phạm: Bản Quyền, 18+, Reup, Bôi Nhọ VN, Khác) */}
      {reportingNovel && (
        <ReportNovelModal
          isOpen={isReportOpen}
          onClose={() => {
            setIsReportOpen(false);
            setReportingNovel(null);
          }}
          novel={reportingNovel}
          user={activeUser}
          onSubmitReport={handleSubmitReport}
        />
      )}

      {/* Donate Creator Modal ($ Donate cho Tác Giả / Editor / Admin) */}
      <DonateModal
        isOpen={isDonateOpen}
        onClose={() => {
          setIsDonateOpen(false);
          setDonatingCreator(null);
          setDonatingNovel(null);
        }}
        creator={donatingCreator}
        novel={donatingNovel}
        user={activeUser}
        onDonateXu={handleDonateXu}
        onOpenTopUp={() => {
          setIsDonateOpen(false);
          setIsTopUpOpen(true);
        }}
      />

      {/* Floating Yellow / Amber Loading Progress Card khi xử lý dữ liệu lớn (đăng nhiều chương) */}
      {batchProgress && batchProgress.active && (
        <div className="fixed bottom-6 right-6 z-[9998] max-w-sm w-[90vw] p-4 rounded-2xl bg-gradient-to-r from-amber-50 via-yellow-50 to-amber-100 border-2 border-amber-400 shadow-2xl shadow-amber-500/25 text-amber-950 animate-in slide-in-from-bottom-5 duration-200">
          <div className="flex items-center justify-between gap-2 mb-2">
            <div className="flex items-center gap-2 truncate">
              <div className="w-4 h-4 border-2 border-amber-600 border-t-transparent rounded-full animate-spin flex-shrink-0" />
              <span className="font-extrabold text-xs truncate">⚡ Đang gộp lưu: {batchProgress.novelTitle}</span>
            </div>
            <span className="px-2 py-0.5 rounded-full bg-amber-400 text-amber-950 font-black text-[11px] shadow-xs flex-shrink-0">
              {Math.min(100, Math.max(5, Math.round((batchProgress.saved / batchProgress.total) * 100)))}%
            </span>
          </div>
          <div className="w-full h-2.5 bg-amber-200/80 rounded-full overflow-hidden p-0.5 border border-amber-300">
            <div 
              className="h-full bg-gradient-to-r from-amber-500 via-yellow-400 to-amber-500 rounded-full transition-all duration-300 ease-out"
              style={{ width: `${Math.min(100, Math.max(5, Math.round((batchProgress.saved / batchProgress.total) * 100)))}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] text-amber-900 font-semibold mt-1.5">
            <span>Đã ghi: {batchProgress.saved}/{batchProgress.total} chương</span>
            <span className="text-[10px] text-amber-700">Đang lưu từng lô an toàn</span>
          </div>
        </div>
      )}

      {/* Global Toast Notification Banner */}
      {globalBanner && (
        <div
          className={`fixed top-6 left-1/2 -translate-x-1/2 z-[9999] max-w-lg w-[92vw] px-4 py-3.5 rounded-2xl shadow-2xl flex items-center gap-3 backdrop-blur-md animate-in fade-in slide-in-from-top-4 duration-300 border ${
            globalBanner.type === 'success'
              ? 'light-green-notice bg-green-50/95 dark:bg-green-100/95 border-green-300 dark:border-green-400 !text-[#166534]'
              : 'border-pink-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 text-slate-900 dark:text-white'
          }`}
        >
          <div className={`w-8 h-8 rounded-xl flex items-center justify-center flex-shrink-0 ${
            globalBanner.type === 'success' ? 'bg-green-100 dark:bg-green-200 !text-[#166534]' :
            globalBanner.type === 'error' ? 'bg-rose-100 text-rose-600' : 'bg-pink-100 text-pink-600'
          }`}>
            {globalBanner.type === 'success' ? <CheckCircle2 className="w-5 h-5 !text-[#166534]" /> :
             globalBanner.type === 'error' ? <AlertCircle className="w-5 h-5 text-rose-600" /> : <Sparkles className="w-5 h-5 text-pink-600" />}
          </div>
          <div className={`flex-1 text-xs sm:text-sm font-bold leading-relaxed ${
            globalBanner.type === 'success' ? '!text-[#166534]' : ''
          }`}>
            {globalBanner.message}
          </div>
          <button
            onClick={() => setGlobalBanner(null)}
            className={`p-1 rounded-lg cursor-pointer ${
              globalBanner.type === 'success'
                ? '!text-[#166534] hover:bg-green-200/70'
                : 'text-slate-400 hover:text-slate-700 dark:hover:text-white'
            }`}
          >
            ✕
          </button>
        </div>
      )}

      {/* PWA Mobile Install Prompt & Yellow Alert Banner */}
      <PWAInstallPrompt />
      <InAppBrowserBanner />

      {/* THANH NỔI AUDIO MICROSOFT EDGE TTS (CHUẨN HÌNH 1, HỖ TRỢ NGHE KHI TẮT MÀN HÌNH & MEDIA SESSION LOCKSCREEN) */}
      <EdgeTTSFloatingAudioBar
        onOpenReader={(novel, chapter) => {
          handleSelectChapter(novel, chapter, false);
        }}
      />

      {/* KHUNG CHAT NỔI RESPONSIVE (CHUẨN MESSENGER TRÊN DESKTOP, BOTTOM SHEET TRÊN MOBILE) */}
      <FloatingChatWidget
        isOpen={isChatWidgetOpen}
        onClose={() => {
          setIsChatWidgetOpen(false);
          setChatInitialTarget(null);
        }}
        currentUser={activeUser}
        initialTargetUser={chatInitialTarget}
        onClearInitialTarget={() => setChatInitialTarget(null)}
        onOpenLogin={() => {
          setAuthModalMode('login');
          setIsAuthModalOpen(true);
        }}
        onOpenAdminSupport={() => {
          setIsChatWidgetOpen(false);
          setLiveChatOpenSignal((s) => s + 1);
        }}
      />

      {/* KHUNG LIVE CHAT HỖ TRỢ TRỰC TUYẾN THỜI GIAN THỰC */}
      {!isChatWidgetOpen && (
        <ClientLiveChat
          currentUser={activeUser}
          openSignal={liveChatOpenSignal}
          onOpenLogin={() => {
            setAuthModalMode('login');
            setIsAuthModalOpen(true);
          }}
        />
      )}

      {/* MODAL GIÁM SÁT TIN NHẮN TÀNG HÌNH DÀNH CHO 2 ADMIN CHÍNH THỨC (STEALTH MODE) */}
      <AdminMessagesModal
        isOpen={isAdminMessagesOpen}
        onClose={() => {
          setIsAdminMessagesOpen(false);
          if (location.pathname === '/admin/messages') {
            navigate('/');
          }
        }}
        currentUser={activeUser}
      />
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AudioProvider>
        <DaoTamApp />
      </AudioProvider>
    </AuthProvider>
  );
}
