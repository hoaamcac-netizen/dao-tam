import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import { onAuthStateChanged, User as FirebaseUser } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db, checkIsAdmin } from '../firebase/config';
import {
  syncUserProfile,
  extractXuBalances,
  extractPurchasedChaptersMap,
  extractPurchasedChaptersList,
  mergePurchasedChaptersMaps,
  recoverLegacyUserDataByEmail,
  mergeNotificationsLists,
  fetchUserNotificationsFromCollection,
  parseNumericValue,
} from '../firebase/services';
import { UserProfile, UserNotification } from '../types';
import { DaoTamLogo } from '../components/DaoTamLogo';
import {
  safeRemoveItem,
  safeGetItem,
  safeJsonParse,
  safeSessionGetItem,
  safeSessionSetItem,
  safeSessionRemoveItem,
} from '../utils/safeStorage';
import { clearLocalBanFlags } from '../services/antiCrawlerRateLimiter';

const USER_SESSION_CACHE_PREFIX = 'daotam_user_session_v1_';
const USER_SESSION_TTL_MS = 10 * 60 * 1000; // 10 phút trong sessionStorage

interface CachedSessionUser {
  profile: UserProfile;
  cachedAt: number;
}

function readSessionCachedProfile(uid: string): UserProfile | null {
  if (!uid) return null;
  const raw = safeSessionGetItem(`${USER_SESSION_CACHE_PREFIX}${uid}`);
  if (!raw) return null;
  const parsed = safeJsonParse<CachedSessionUser | null>(raw, null);
  if (!parsed || !parsed.profile || !parsed.profile.id) return null;
  if (!parsed.cachedAt || Date.now() - parsed.cachedAt > USER_SESSION_TTL_MS) {
    safeSessionRemoveItem(`${USER_SESSION_CACHE_PREFIX}${uid}`);
    return null;
  }
  return parsed.profile;
}

function writeSessionCachedProfile(uid: string, profile: UserProfile): void {
  if (!uid || !profile?.id) return;
  const payload: CachedSessionUser = {
    profile,
    cachedAt: Date.now(),
  };
  safeSessionSetItem(`${USER_SESSION_CACHE_PREFIX}${uid}`, JSON.stringify(payload));
}

function clearSessionCachedProfile(uid?: string): void {
  if (uid) {
    safeSessionRemoveItem(`${USER_SESSION_CACHE_PREFIX}${uid}`);
    return;
  }
  if (typeof window === 'undefined') return;
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.sessionStorage.length; i++) {
      const k = window.sessionStorage.key(i);
      if (k && k.startsWith(USER_SESSION_CACHE_PREFIX)) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach((k) => safeSessionRemoveItem(k));
  } catch {}
}

export const GUEST_USER: UserProfile = {
  id: 'guest',
  email: '',
  displayName: 'Khách Độc Truyện',
  avatarUrl:
    'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=200&q=80',
  isLoggedIn: false,
  role: 'reader',
  xuBalance: 0,
  authorEarnedXu: 0,
  flowerBalance: 0,
  lastDailyRewardDate: '',
  lastDailyRewardTimestamp: 0,
  bankInfo: {
    bankName: '',
    accountNumber: '',
    accountHolder: '',
  },
  notifications: [],
  readingHistory: [],
  bookmarks: [],
  purchasedChapters: [],
  purchasedStories: [],
  unlockedChapters: {},
  unlockedFullBooks: [],
  purchases: [],
};

interface AuthContextType {
  user: UserProfile | null;
  userData: UserProfile | null;
  loading: boolean;
  isMounted: boolean;
  setUser: React.Dispatch<React.SetStateAction<UserProfile | null>>;
  setUserData: React.Dispatch<React.SetStateAction<UserProfile | null>>;
  refreshUserData: () => Promise<UserProfile | null>;
  refreshProfile: () => Promise<UserProfile | null>;
  refreshNotifications: () => Promise<UserNotification[]>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  userData: null,
  loading: true,
  isMounted: false,
  setUser: () => {},
  setUserData: () => {},
  refreshUserData: async () => null,
  refreshProfile: async () => null,
  refreshNotifications: async () => [],
});

function mergeDocDataIntoProfile(
  base: UserProfile,
  fbUser: FirebaseUser,
  docId: string,
  liveData: Record<string, any>
): UserProfile {
  const balances = extractXuBalances(liveData);
  const liveBanned = Boolean(
    liveData.isBanned === true ||
      liveData.isLocked === true ||
      liveData.status === 'banned' ||
      liveData.status === 'Bị khóa'
  );
  const liveEmail = String(liveData.email || fbUser?.email || base.email || '');
  const liveIsAdmin = checkIsAdmin(liveEmail);
  const liveRole = liveIsAdmin
    ? 'admin'
    : liveData.role === 'admin'
    ? 'reader'
    : liveData.role || base.role || 'reader';

  const docNotifs = Array.isArray(liveData.notifications) ? liveData.notifications : [];
  const mergedNotifs = mergeNotificationsLists(base.notifications || [], docNotifs);
  const liveUnlocked = extractPurchasedChaptersMap(liveData);
  const livePurchasedList = extractPurchasedChaptersList(liveData);

  return {
    ...base,
    id: docId,
    email: liveEmail || base.email,
    displayName: String(liveData.displayName || base.displayName || 'Độc Giả'),
    avatarUrl: String(
      (liveData.avatarUrl && String(liveData.avatarUrl).trim()) ||
        liveData.photoURL ||
        base.avatarUrl ||
        ''
    ),
    bio: liveData.bio !== undefined ? liveData.bio : base.bio,
    role: liveRole,
    isBanned: liveBanned,
    isLocked: liveBanned,
    xuBalance: balances.xuBalance,
    authorEarnedXu: balances.authorEarnedXu,
    flowerBalance: Math.max(base.flowerBalance || 0, balances.flowerBalance),
    lastDailyRewardDate: liveData.lastDailyRewardDate ?? base.lastDailyRewardDate,
    lastDailyRewardTimestamp: liveData.lastDailyRewardTimestamp
      ? parseNumericValue(liveData.lastDailyRewardTimestamp)
      : base.lastDailyRewardTimestamp,
    bankInfo: liveData.bankInfo || base.bankInfo,
    notifications: mergedNotifs,
    readingHistory: Array.isArray(liveData.readingHistory)
      ? liveData.readingHistory
      : base.readingHistory,
    bookmarks: Array.isArray(liveData.bookmarks) ? liveData.bookmarks : base.bookmarks,
    purchasedChapters:
      livePurchasedList.length > 0 ? livePurchasedList : base.purchasedChapters,
    purchasedStories: Array.isArray(liveData.purchasedStories)
      ? liveData.purchasedStories
      : base.purchasedStories || [],
    unlockedChapters: mergePurchasedChaptersMaps(base.unlockedChapters, liveUnlocked),
    unlockedFullBooks: Array.isArray(liveData.unlockedFullBooks)
      ? liveData.unlockedFullBooks
      : base.unlockedFullBooks,
    purchases: Array.isArray(liveData.purchases) ? liveData.purchases : base.purchases,
    followers: Array.isArray(liveData.followers) ? liveData.followers : base.followers,
    followingCreators: Array.isArray(liveData.followingCreators)
      ? liveData.followingCreators
      : base.followingCreators,
  };
}

async function applyLegacyRecoveryIfZeroBalance(
  fbUser: FirebaseUser,
  profile: UserProfile
): Promise<UserProfile> {
  if (profile.xuBalance > 0 || (profile.authorEarnedXu || 0) > 0 || !fbUser.email) {
    return profile;
  }
  const legacyRecovered = await recoverLegacyUserDataByEmail(fbUser.email, fbUser.uid);
  if (!legacyRecovered) return profile;

  const lb = extractXuBalances(legacyRecovered);
  const mergedChapters = mergePurchasedChaptersMaps(
    profile.unlockedChapters,
    extractPurchasedChaptersMap(legacyRecovered)
  );
  const mergedFullBooks = Array.isArray(legacyRecovered.unlockedFullBooks)
    ? Array.from(
        new Set([...(profile?.unlockedFullBooks || []), ...legacyRecovered.unlockedFullBooks])
      )
    : profile?.unlockedFullBooks || [];

  const mergedPurchasedList = Array.from(
    new Set([
      ...(Array.isArray(profile.purchasedChapters) ? profile.purchasedChapters : []),
      ...extractPurchasedChaptersList(legacyRecovered),
    ])
  );

  return {
    ...profile,
    xuBalance: lb.xuBalance > 0 ? lb.xuBalance : profile.xuBalance,
    authorEarnedXu: lb.authorEarnedXu > 0 ? lb.authorEarnedXu : profile.authorEarnedXu,
    flowerBalance: Math.max(profile.flowerBalance || 0, lb.flowerBalance),
    purchasedChapters: mergedPurchasedList,
    purchasedStories: Array.isArray(legacyRecovered.purchasedStories)
      ? Array.from(
          new Set([...(profile?.purchasedStories || []), ...legacyRecovered.purchasedStories])
        )
      : profile?.purchasedStories || [],
    unlockedChapters: mergedChapters || {},
    unlockedFullBooks: mergedFullBooks || [],
    readingHistory: Array.isArray(profile?.readingHistory) ? profile.readingHistory : [],
    bookmarks: Array.isArray(profile?.bookmarks) ? profile.bookmarks : [],
    notifications: Array.isArray(profile?.notifications) ? profile.notifications : [],
    purchases:
      profile?.purchases && profile.purchases?.length > 0
        ? profile.purchases
        : Array.isArray(legacyRecovered.purchases)
        ? legacyRecovered.purchases
        : [],
  };
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Single Source of Truth trong Global Context State + sessionStorage (KHÔNG dùng onSnapshot liên tục)
  const [user, setUserState] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [isMounted, setIsMounted] = useState(false);
  const userRef = useRef<UserProfile | null>(null);

  const setUser: React.Dispatch<React.SetStateAction<UserProfile | null>> = useCallback(
    (action) => {
      setUserState((prev) => {
        const next = typeof action === 'function' ? action(prev) : action;
        userRef.current = next;
        const fbUid = auth.currentUser?.uid;
        if (next && next.isLoggedIn && fbUid) {
          writeSessionCachedProfile(fbUid, next);
        } else if (!next) {
          clearSessionCachedProfile();
        }
        return next;
      });
    },
    []
  );

  // Tải lại danh sách thông báo mới nhất từ collection 'notifications' bằng getDocs (không cache cũ, không onSnapshot)
  const refreshNotifications = useCallback(async (): Promise<UserNotification[]> => {
    const currentUser = auth.currentUser;
    const targetUid = currentUser?.uid || (userRef.current?.id && userRef.current.id !== 'guest' ? userRef.current.id : '');
    if (!targetUid) return [];
    try {
      const freshCollectionNotifs = await fetchUserNotificationsFromCollection(targetUid);
      let mergedResult: UserNotification[] = freshCollectionNotifs;
      setUser((prev) => {
        if (!prev || !prev.isLoggedIn) return prev;
        mergedResult = mergeNotificationsLists(prev.notifications || [], freshCollectionNotifs);
        return {
          ...prev,
          notifications: mergedResult,
        };
      });
      return mergedResult;
    } catch (err) {
      console.error('Lỗi refreshNotifications từ Firestore:', err);
      return userRef.current?.notifications || [];
    }
  }, [setUser]);

  // Đồng bộ dữ liệu mới nhất bằng ĐÚNG 1 lượt getDoc + 1 lượt getDocs notifications
  const refreshUserData = useCallback(async (): Promise<UserProfile | null> => {
    const currentUser = auth.currentUser;
    if (!currentUser) return null;
    try {
      const knownProfile = userRef.current;
      const targetDocId = knownProfile?.id && knownProfile.id !== 'guest'
        ? knownProfile.id
        : currentUser.uid;

      if (knownProfile && knownProfile.isLoggedIn && targetDocId) {
        const [snap, freshCollectionNotifs] = await Promise.all([
          getDoc(doc(db, 'users', targetDocId)),
          fetchUserNotificationsFromCollection(currentUser.uid),
        ]);
        if (snap.exists()) {
          const updated = mergeDocDataIntoProfile(
            knownProfile,
            currentUser,
            snap.id,
            (snap.data() || {}) as Record<string, any>
          );
          updated.notifications = mergeNotificationsLists(
            updated.notifications || [],
            freshCollectionNotifs
          );
          setUser(updated);
          return updated;
        }
      }

      let profile = await syncUserProfile(currentUser);
      profile = await applyLegacyRecoveryIfZeroBalance(currentUser, profile);
      const isAdmin = checkIsAdmin(profile.email);
      profile.role = isAdmin ? 'admin' : profile.role === 'admin' ? 'reader' : profile.role;
      setUser(profile);
      return profile;
    } catch (err) {
      console.error('Lỗi refreshUserData từ Firestore:', err);
      return null;
    }
  }, [setUser]);

  useEffect(() => {
    setIsMounted(true);
    let isActive = true;

    // Xóa triệt để các key localStorage cũ chứa số dư Xu / truyện đã mua nếu còn tồn đọng
    safeRemoveItem('daotam_direct_user');
    safeRemoveItem('daotam_user_profile');

    // Tải profile đúng 1 lần khi đăng nhập và lưu vào state + sessionStorage (KHÔNG dùng onSnapshot)
    const unsubscribeAuth = onAuthStateChanged(auth, async (fbUser) => {
      if (!isActive) return;

      const effectiveFbUser = fbUser || auth.currentUser;

      if (!effectiveFbUser) {
        clearSessionCachedProfile();
        userRef.current = null;
        setUserState(null);
        setLoading(false);
        return;
      }

      // Ưu tiên dùng cache trong sessionStorage nếu còn hạn 10 phút, NHƯNG luôn gọi getDocs tải thông báo mới nhất khi tải lại trang
      const sessionCached = readSessionCachedProfile(effectiveFbUser.uid);
      if (sessionCached) {
        const isAdmin = checkIsAdmin(sessionCached.email || effectiveFbUser.email);
        const normalizedCached: UserProfile = {
          ...sessionCached,
          role: isAdmin
            ? 'admin'
            : sessionCached.role === 'admin'
            ? 'reader'
            : sessionCached.role,
        };
        if (!normalizedCached.isBanned) {
          clearLocalBanFlags();
        }
        userRef.current = normalizedCached;
        setUserState(normalizedCached);
        setLoading(false);

        fetchUserNotificationsFromCollection(effectiveFbUser.uid)
          .then((freshNotifs) => {
            if (!isActive) return;
            setUser((prev) => {
              if (!prev || !prev.isLoggedIn) return prev;
              const merged = mergeNotificationsLists(prev.notifications || [], freshNotifs);
              return {
                ...prev,
                notifications: merged,
              };
            });
          })
          .catch((err) => {
            console.error('Lỗi làm mới thông báo khi tải lại trang:', err);
          });
        return;
      }

      try {
        let profile = await syncUserProfile(effectiveFbUser);
        if (!isActive) return;

        profile = await applyLegacyRecoveryIfZeroBalance(effectiveFbUser, profile);
        if (!isActive) return;

        const isAdmin = checkIsAdmin(profile.email);
        profile.role = isAdmin ? 'admin' : profile.role === 'admin' ? 'reader' : profile.role;

        if (!profile.isBanned) {
          clearLocalBanFlags();
          effectiveFbUser.getIdToken(true).catch(() => {});
        }

        if (!profile.readingHistory || profile.readingHistory.length === 0) {
          const localHist = safeJsonParse<any[]>(safeGetItem('daotam_reading_history'), []);
          if (Array.isArray(localHist) && localHist.length > 0) {
            profile.readingHistory = localHist;
          }
        }

        writeSessionCachedProfile(effectiveFbUser.uid, profile);
        userRef.current = profile;
        setUserState(profile);
      } catch (err) {
        console.error('Lỗi lấy profile từ Firestore trong onAuthStateChanged:', err);
        if (isActive) {
          userRef.current = null;
          setUserState(null);
        }
      } finally {
        if (isActive) setLoading(false);
      }
    });

    return () => {
      isActive = false;
      unsubscribeAuth();
    };
  }, []);

  if (loading) {
    return (
      <div className="min-h-screen bg-white dark:bg-slate-900 flex flex-col items-center justify-center p-4">
        <div className="flex flex-col items-center gap-4 text-center">
          <DaoTamLogo size="lg" />
          <div className="flex items-center gap-2.5 text-rose-500 font-semibold text-sm">
            <svg className="animate-spin h-5 w-5 text-rose-500" viewBox="0 0 24 24">
              <circle
                className="opacity-25"
                cx="12"
                cy="12"
                r="10"
                stroke="currentColor"
                strokeWidth="4"
                fill="none"
              />
              <path
                className="opacity-75"
                fill="currentColor"
                d="M4 12a8 8 0 018-8v8H4z"
              />
            </svg>
            <span>Đang tải...</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        userData: user,
        loading,
        isMounted,
        setUser,
        setUserData: setUser,
        refreshUserData,
        refreshProfile: refreshUserData,
        refreshNotifications,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
