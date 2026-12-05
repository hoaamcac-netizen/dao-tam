import React, { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  orderBy,
  limit,
  startAfter,
  updateDoc,
  writeBatch,
  increment,
  onSnapshot,
  type QueryDocumentSnapshot,
  type DocumentData,
} from 'firebase/firestore';
import { onAuthStateChanged, User } from 'firebase/auth';
import { db, auth, checkIsAdmin } from '../firebase/config';
import {
  MessageSquare,
  X,
  Send,
  ShieldCheck,
  Loader2,
  LogIn,
  Camera,
  AlertCircle,
  ChevronUp,
  ZoomIn,
  ZoomOut,
  RefreshCw,
} from 'lucide-react';
import { UserProfile } from '../types';
import {
  compressChatImage,
  formatImageSizeLabel,
  formatLiveChatSendError,
  withChatTimeout,
  CHAT_IMAGE_TIMEOUT_MS,
  type CompressedChatImageResult,
} from '../utils/imageCompression';
import { useMobileVisualViewport } from '../utils/useMobileVisualViewport';

export interface LiveChatMessage {
  id: string;
  text: string;
  imageUrl?: string;
  createdAt: number;
  senderType: 'user' | 'admin';
  senderName: string;
  uid?: string;
}

interface PendingCompressedImage extends CompressedChatImageResult {
  previewUrl: string;
}

interface ClientLiveChatProps {
  currentUser?: UserProfile | null;
  onOpenLogin?: () => void;
  loginHref?: string;
  openSignal?: number;
}

const CHAT_PAGE_SIZE = 25;
const ADMIN_ONLINE_NOTICE =
  'Thời gian ad online: 8-11h30h sáng, 13h30 - 16h30 chiều, còn lại là thời gian nghỉ, lâu lâu sẽ vào check tin nhắn và trả lời, off hẳn vào lúc 22h đêm. Các bạn cứ để lại lời nhắn, ad online sẽ đọc và xử lý.';

function mapSnapshotDocToMessage(docSnap: QueryDocumentSnapshot<DocumentData>): LiveChatMessage {
  const data = docSnap.data() || {};
  const isAdminSender = data.senderType === 'admin' || Boolean(data.isAdmin);
  return {
    id: docSnap.id,
    text: String(data.text || ''),
    imageUrl: data.imageUrl ? String(data.imageUrl) : undefined,
    createdAt: Number(data.createdAt || Date.now()),
    senderType: isAdminSender ? ('admin' as const) : ('user' as const),
    senderName: isAdminSender
      ? 'Admin'
      : String(data.senderName || data.displayName || 'Bạn'),
    uid: data.uid ? String(data.uid) : undefined,
  };
}

export const ClientLiveChat: React.FC<ClientLiveChatProps> = ({
  currentUser,
  onOpenLogin,
  loginHref = '/login',
  openSignal = 0,
}) => {
  const navigate = useNavigate();
  const [isMounted, setIsMounted] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [isAuthReady, setIsAuthReady] = useState(false);

  // Phân trang tối ưu Read: realtime chỉ giữ 25 tin gần nhất, tin cũ hơn tải theo nhu cầu qua getDocs
  const [realtimeMessages, setRealtimeMessages] = useState<LiveChatMessage[]>([]);
  const [olderMessages, setOlderMessages] = useState<LiveChatMessage[]>([]);
  const [hasMoreOlder, setHasMoreOlder] = useState(false);
  const [hasLoadedOlderOnce, setHasLoadedOlderOnce] = useState(false);
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);

  const [unreadAdminCount, setUnreadAdminCount] = useState(0);
  const [inputText, setInputText] = useState('');
  const [pendingImage, setPendingImage] = useState<PendingCompressedImage | null>(null);
  const [isCompressingImage, setIsCompressingImage] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);
  const [isPreviewZoomed, setIsPreviewZoomed] = useState(false);

  const compressingRef = useRef(false);
  const sendingRef = useRef(false);
  const resettingUnreadRef = useRef(false);
  const pendingImageRef = useRef<PendingCompressedImage | null>(null);

  const oldestRealtimeDocRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const olderCursorDocRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const realtimeMessagesRef = useRef<LiveChatMessage[]>([]);
  const hasLoadedOlderOnceRef = useRef(false);
  const preserveScrollRef = useRef<{ prevHeight: number; prevTop: number } | null>(null);
  const prevLastMsgIdRef = useRef<string | null>(null);
  const shouldScrollToBottomOnOpenRef = useRef(false);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const mobileViewport = useMobileVisualViewport(isOpen);

  useEffect(() => {
    pendingImageRef.current = pendingImage;
  }, [pendingImage]);

  useEffect(() => {
    if (openSignal > 0) {
      shouldScrollToBottomOnOpenRef.current = true;
      setIsOpen(true);
    }
  }, [openSignal]);

  // Đóng lightbox bằng phím Escape
  useEffect(() => {
    if (!previewImageUrl) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setPreviewImageUrl(null);
        setIsPreviewZoomed(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [previewImageUrl]);

  // 1. Chống Hydration Mismatch & theo dõi Firebase Auth
  useEffect(() => {
    setIsMounted(true);
    const unsubscribe = onAuthStateChanged(auth, (usr) => {
      setAuthUser(usr);
      setIsAuthReady(true);
    });
    return () => unsubscribe();
  }, []);

  const userEmail = authUser?.email || currentUser?.email || '';
  const isAdminUser = checkIsAdmin(userEmail);

  const loggedInUid = authUser?.uid || auth.currentUser?.uid || null;
  const isLoggedIn = Boolean(loggedInUid);

  const userDisplayName =
    authUser?.displayName ||
    currentUser?.displayName ||
    userEmail.split('@')[0] ||
    'Độc giả Đạo Tâm';
  const userAvatar = authUser?.photoURL || currentUser?.avatarUrl || '';

  // 2A. Tối ưu Reads: chỉ đọc 1 lần getDoc (cache theo phiên sessionStorage) để lấy unreadAdminCount, KHÔNG mở onSnapshot thứ 2
  useEffect(() => {
    const currentAuthUser = auth.currentUser;
    if (!isMounted || !currentAuthUser || !loggedInUid || isAdminUser) {
      setUnreadAdminCount(0);
      resettingUnreadRef.current = false;
      return;
    }

    const sessionKey = `daotam_livechat_unread_${loggedInUid}`;
    if (isOpen) {
      // Khi người dùng mở khung chat, nếu đang có tin chưa đọc thì reset xuống 0
      try {
        window.sessionStorage.setItem(sessionKey, '0');
      } catch {}
      return;
    }

    try {
      const cached = window.sessionStorage.getItem(sessionKey);
      if (cached !== null) {
        const parsed = Number(cached);
        setUnreadAdminCount(Number.isFinite(parsed) && parsed > 0 ? parsed : 0);
        return;
      }
    } catch {}

    let isActive = true;
    const metaDocRef = doc(db, 'support_chats', loggedInUid);
    getDoc(metaDocRef)
      .then((snap) => {
        if (!isActive) return;
        const nextUnread = snap.exists() ? Math.max(0, Number(snap.data()?.unreadAdminCount || 0)) : 0;
        setUnreadAdminCount(nextUnread);
        try {
          window.sessionStorage.setItem(sessionKey, String(nextUnread));
        } catch {}
        if (nextUnread <= 0) {
          resettingUnreadRef.current = false;
        }
      })
      .catch((error) => {
        console.warn('[ClientLiveChat] Lỗi đọc metadata unreadAdminCount:', error);
      });

    return () => {
      isActive = false;
    };
  }, [isMounted, isOpen, loggedInUid, isAdminUser]);

  // 2B. CHỈ gọi updateDoc đưa unreadAdminCount về 0 KHI unreadAdminCount > 0
  const clearUnreadAdminCountIfNeeded = useCallback(
    async (currentUnread: number) => {
      const currentAuthUser = auth.currentUser;
      if (
        !currentAuthUser ||
        !loggedInUid ||
        isAdminUser ||
        currentUnread <= 0 ||
        resettingUnreadRef.current
      ) {
        return;
      }

      resettingUnreadRef.current = true;
      try {
        await updateDoc(doc(db, 'support_chats', loggedInUid), {
          unreadAdminCount: 0,
        });
      } catch (error) {
        resettingUnreadRef.current = false;
        console.warn('[ClientLiveChat] Lỗi reset unreadAdminCount:', error);
      }
    },
    [loggedInUid, isAdminUser]
  );

  useEffect(() => {
    if (!isMounted || !isOpen || !loggedInUid || isAdminUser || unreadAdminCount <= 0) {
      return;
    }
    const timer = setTimeout(() => {
      clearUnreadAdminCountIfNeeded(unreadAdminCount);
    }, 350);
    return () => clearTimeout(timer);
  }, [
    isMounted,
    isOpen,
    loggedInUid,
    isAdminUser,
    unreadAdminCount,
    clearUnreadAdminCountIfNeeded,
  ]);

  // 3. CHỈ bật onSnapshot khi mở khung Live Chat, và gọi unsubscribe() ngay lập tức khi đóng khung chat
  const loadLatestMessagesOnce = useCallback(async () => {
    const currentAuthUser = auth.currentUser;
    if (!isMounted || !currentAuthUser || !loggedInUid || isAdminUser) return;
    const chatUid = currentAuthUser.uid;
    setIsLoadingMessages(true);
    setUploadError(null);
    try {
      const messagesQuery = query(
        collection(db, 'support_chats', chatUid, 'messages'),
        orderBy('createdAt', 'desc'),
        limit(CHAT_PAGE_SIZE)
      );
      const snapshot = await getDocs(messagesQuery);
      const docs = snapshot?.docs || [];
      oldestRealtimeDocRef.current = docs.length > 0 ? docs[docs.length - 1] : null;
      const fetched = docs.map(mapSnapshotDocToMessage).reverse();

      if (!hasLoadedOlderOnceRef.current) {
        setHasMoreOlder(docs.length >= CHAT_PAGE_SIZE);
      }
      realtimeMessagesRef.current = fetched;
      setRealtimeMessages(fetched);
    } catch (error) {
      console.warn('[ClientLiveChat] Lỗi tải tin nhắn:', error);
      setUploadError(formatLiveChatSendError(error));
    } finally {
      setIsLoadingMessages(false);
    }
  }, [isMounted, loggedInUid, isAdminUser]);

  useEffect(() => {
    const currentAuthUser = auth.currentUser;
    if (!isMounted || !isOpen || !currentAuthUser || !loggedInUid || isAdminUser) {
      setIsLoadingMessages(false);
      return;
    }

    const chatUid = currentAuthUser.uid;
    setOlderMessages([]);
    setHasMoreOlder(false);
    setHasLoadedOlderOnce(false);
    hasLoadedOlderOnceRef.current = false;
    oldestRealtimeDocRef.current = null;
    olderCursorDocRef.current = null;
    realtimeMessagesRef.current = [];
    prevLastMsgIdRef.current = null;
    shouldScrollToBottomOnOpenRef.current = true;
    setIsLoadingMessages(true);
    setUploadError(null);

    const messagesQuery = query(
      collection(db, 'support_chats', chatUid, 'messages'),
      orderBy('createdAt', 'desc'),
      limit(CHAT_PAGE_SIZE)
    );

    const unsubscribe = onSnapshot(
      messagesQuery,
      (snapshot) => {
        const docs = snapshot?.docs || [];
        oldestRealtimeDocRef.current = docs.length > 0 ? docs[docs.length - 1] : null;
        const fetched = docs.map(mapSnapshotDocToMessage).reverse();

        if (!hasLoadedOlderOnceRef.current) {
          setHasMoreOlder(docs.length >= CHAT_PAGE_SIZE);
        }
        realtimeMessagesRef.current = fetched;
        setRealtimeMessages(fetched);
        setIsLoadingMessages(false);
      },
      (error) => {
        console.warn('[ClientLiveChat] Lỗi lắng nghe tin nhắn realtime:', error);
        setUploadError(formatLiveChatSendError(error));
        setIsLoadingMessages(false);
      }
    );

    return () => {
      unsubscribe();
    };
  }, [isMounted, isOpen, loggedInUid, isAdminUser]);

  // Hợp nhất olderMessages + realtimeMessages (chống trùng ID, giữ nguyên lịch sử cũ)
  const messages = useMemo(() => {
    if (olderMessages.length === 0) return realtimeMessages;
    const byId = new Map<string, LiveChatMessage>();
    for (const msg of olderMessages) {
      byId.set(msg.id, msg);
    }
    for (const msg of realtimeMessages) {
      byId.set(msg.id, msg);
    }
    return Array.from(byId.values()).sort((a, b) => a.createdAt - b.createdAt);
  }, [olderMessages, realtimeMessages]);

  // Reset state khi đăng xuất
  useEffect(() => {
    if (!loggedInUid) {
      setRealtimeMessages([]);
      setOlderMessages([]);
      setHasMoreOlder(false);
      setHasLoadedOlderOnce(false);
      setUnreadAdminCount(0);
      setUploadError(null);
      resettingUnreadRef.current = false;
      setPendingImage(null);
    }
  }, [loggedInUid]);

  // Giữ đúng vị trí cuộn khi bấm "Tải thêm tin nhắn cũ"; cuộn xuống cuối khi mới mở hoặc có tin nhắn mới
  useLayoutEffect(() => {
    const container = scrollContainerRef.current;
    if (preserveScrollRef.current && container) {
      const { prevHeight, prevTop } = preserveScrollRef.current;
      preserveScrollRef.current = null;
      const heightDiff = container.scrollHeight - prevHeight;
      container.scrollTop = Math.max(0, prevTop + heightDiff);
      return;
    }

    if (!isOpen || !isLoggedIn) return;
    const lastMsgId = messages.length > 0 ? messages[messages.length - 1].id : null;

    if (shouldScrollToBottomOnOpenRef.current && !isLoadingMessages) {
      shouldScrollToBottomOnOpenRef.current = false;
      prevLastMsgIdRef.current = lastMsgId;
      messagesEndRef.current?.scrollIntoView({ behavior: 'auto' });
      return;
    }

    if (lastMsgId && lastMsgId !== prevLastMsgIdRef.current) {
      prevLastMsgIdRef.current = lastMsgId;
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isOpen, isLoggedIn, isLoadingMessages]);

  // Tải thêm tối đa 25 tin nhắn cũ hơn (chỉ 1 lượt getDocs khi người dùng chủ động bấm)
  const handleLoadOlderMessages = async () => {
    const currentAuthUser = auth.currentUser;
    if (!currentAuthUser || !loggedInUid || isLoadingOlder || !hasMoreOlder) return;
    const cursor = olderCursorDocRef.current || oldestRealtimeDocRef.current;
    if (!cursor) {
      setHasMoreOlder(false);
      return;
    }

    const container = scrollContainerRef.current;
    if (container) {
      preserveScrollRef.current = {
        prevHeight: container.scrollHeight,
        prevTop: container.scrollTop,
      };
    }

    setIsLoadingOlder(true);
    setUploadError(null);

    try {
      const olderQuery = query(
        collection(db, 'support_chats', loggedInUid, 'messages'),
        orderBy('createdAt', 'desc'),
        startAfter(cursor),
        limit(CHAT_PAGE_SIZE)
      );

      const snap = await getDocs(olderQuery);
      const docs = snap?.docs || [];

      if (docs.length > 0) {
        olderCursorDocRef.current = docs[docs.length - 1];
        const loadedOlder = docs.map(mapSnapshotDocToMessage).reverse();

        setOlderMessages((prev) => {
          const existingIds = new Set(prev.map((m) => m.id));
          const realtimeIds = new Set(realtimeMessagesRef.current.map((m) => m.id));
          const uniqueOlder = loadedOlder.filter(
            (m) => !existingIds.has(m.id) && !realtimeIds.has(m.id)
          );
          return [...uniqueOlder, ...prev].sort((a, b) => a.createdAt - b.createdAt);
        });
      }

      hasLoadedOlderOnceRef.current = true;
      setHasLoadedOlderOnce(true);
      setHasMoreOlder(docs.length >= CHAT_PAGE_SIZE);
    } catch (err) {
      preserveScrollRef.current = null;
      console.warn('[ClientLiveChat] Lỗi tải thêm tin nhắn cũ:', err);
      setUploadError('Không thể tải thêm tin nhắn cũ. Vui lòng thử lại.');
    } finally {
      setIsLoadingOlder(false);
    }
  };

  const handleOpenChat = () => {
    shouldScrollToBottomOnOpenRef.current = true;
    setIsOpen(true);
    if (unreadAdminCount > 0) {
      clearUnreadAdminCountIfNeeded(unreadAdminCount);
    }
    if (isLoggedIn) {
      setTimeout(() => {
        inputRef.current?.focus();
      }, 120);
    }
  };

  const handleLoginClick = () => {
    setIsOpen(false);
    if (onOpenLogin) {
      onOpenLogin();
    } else {
      navigate(loginHref);
    }
  };

  const handleClearPendingImage = () => {
    if (isSending || isCompressingImage) return;
    setPendingImage(null);
  };

  // Tự động nén ảnh sang Base64 JPEG (< 200KB) bằng HTML5 Canvas ngay trên trình duyệt
  const handleImageSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (
      !file ||
      !loggedInUid ||
      compressingRef.current ||
      isCompressingImage ||
      sendingRef.current ||
      isSending
    ) {
      return;
    }

    setUploadError(null);
    compressingRef.current = true;
    setIsCompressingImage(true);

    try {
      const compressed = await withChatTimeout(
        compressChatImage(file),
        CHAT_IMAGE_TIMEOUT_MS,
        'Quá thời gian nén ảnh (12 giây). Vui lòng thử chọn ảnh nhỏ hơn.'
      );

      setPendingImage({
        ...compressed,
        previewUrl: compressed.dataUrl,
      });

      setTimeout(() => {
        inputRef.current?.focus();
      }, 60);
    } catch (err: unknown) {
      console.error('[ClientLiveChat] Lỗi nén ảnh:', err);
      setUploadError(formatLiveChatSendError(err));
    } finally {
      compressingRef.current = false;
      setIsCompressingImage(false);
    }
  };

  // Lưu trực tiếp ảnh Base64 đã nén vào Firestore (KHÔNG dùng Firebase Storage) + cập nhật hasUnreadAdmin: true trong cùng 1 batch
  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const text = inputText.trim();
    const imageToSend = pendingImage;

    const currentAuthUser = auth.currentUser;
    if (
      !currentAuthUser ||
      (!text && !imageToSend) ||
      !loggedInUid ||
      compressingRef.current ||
      isCompressingImage ||
      sendingRef.current ||
      isSending
    ) {
      return;
    }

    sendingRef.current = true;
    setIsSending(true);
    setUploadError(null);
    const now = Date.now();
    let createdMsgId = `usr-${now}`;
    const base64ImageUrl = imageToSend?.dataUrl || undefined;

    try {
      await withChatTimeout(
        (async () => {
          const batch = writeBatch(db);
          const chatDocRef = doc(db, 'support_chats', loggedInUid);
          const newMsgRef = doc(collection(db, 'support_chats', loggedInUid, 'messages'));
          createdMsgId = newMsgRef.id;

          batch.set(newMsgRef, {
            uid: loggedInUid,
            text,
            ...(base64ImageUrl ? { imageUrl: base64ImageUrl } : {}),
            createdAt: now,
            senderType: 'user',
            senderName: userDisplayName,
          });

          batch.set(
            chatDocRef,
            {
              lastMessage: text || '[Hình ảnh]',
              lastMessageTime: now,
              userName: userDisplayName,
              userEmail,
              hasUnreadAdmin: true,
              unreadCount: increment(1),
              ...(userAvatar ? { userAvatar } : {}),
            },
            { merge: true }
          );

          await batch.commit();
        })(),
        CHAT_IMAGE_TIMEOUT_MS,
        'Quá thời gian gửi tin nhắn (12 giây). Vui lòng kiểm tra kết nối mạng và thử gửi lại.'
      );

      // Cập nhật lạc quan ngay vào danh sách tin nhắn đang hiển thị (0 lượt đọc Firestore)
      const appendedMsg: LiveChatMessage = {
        id: createdMsgId,
        text,
        ...(base64ImageUrl ? { imageUrl: base64ImageUrl } : {}),
        createdAt: now,
        senderType: 'user',
        senderName: userDisplayName,
        uid: loggedInUid,
      };
      setRealtimeMessages((prev) => {
        const next = [...prev, appendedMsg];
        realtimeMessagesRef.current = next;
        return next;
      });

      setPendingImage(null);
      setInputText('');

      setTimeout(() => {
        inputRef.current?.focus();
      }, 50);
    } catch (error) {
      console.error('[ClientLiveChat] Lỗi gửi tin nhắn:', error);
      setUploadError(formatLiveChatSendError(error));
    } finally {
      sendingRef.current = false;
      setIsSending(false);
    }
  };

  const isBusy = isCompressingImage || isSending;

  // Ẩn hoàn toàn khi chưa mount, auth chưa sẵn sàng, hoặc là 1 trong 2 Admin
  if (!isMounted || !isAuthReady || isAdminUser) {
    return null;
  }

  const mobileContainerStyle: React.CSSProperties | undefined =
    mobileViewport.isMobile && mobileViewport.height
      ? {
          height: `${mobileViewport.height}px`,
          top: `${mobileViewport.offsetTop}px`,
        }
      : undefined;

  return (
    <>
      {!isOpen && (
        <button
          type="button"
          onClick={handleOpenChat}
          aria-label="Mở khung chat hỗ trợ Admin"
          title="Hỗ trợ trực tuyến"
          className="fixed bottom-4 right-4 sm:bottom-6 sm:right-6 z-[45] w-12 h-12 p-0 sm:w-auto sm:h-auto sm:min-h-[44px] bg-pink-600 hover:bg-pink-700 text-white sm:px-4 sm:py-2.5 rounded-full shadow-xl shadow-pink-600/35 flex items-center justify-center gap-2 transition-all duration-200 hover:scale-105 active:scale-95 cursor-pointer border border-pink-400/40"
        >
          <span className="relative flex items-center justify-center">
            <MessageSquare className="w-5 h-5 fill-current" />
            <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-pink-600" />
          </span>
          <span className="hidden sm:inline text-xs font-bold whitespace-nowrap">
            Hỗ trợ trực tuyến
          </span>
          {unreadAdminCount > 0 && (
            <span className="absolute -top-1.5 -right-1.5 min-w-[20px] h-5 px-1.5 rounded-full bg-rose-500 text-white text-[10px] font-black flex items-center justify-center leading-none ring-2 ring-white dark:ring-slate-950 shadow-md tabular-nums">
              {unreadAdminCount > 99 ? '99+' : unreadAdminCount}
            </span>
          )}
        </button>
      )}

      {isOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Hỗ trợ trực tuyến Đạo Tâm"
          style={mobileContainerStyle}
          className="fixed left-0 right-0 top-0 h-[100dvh] z-[70] w-full max-w-[100vw] md:inset-auto md:top-auto md:bottom-6 md:right-6 md:w-80 lg:w-96 md:h-[540px] flex flex-col bg-white dark:bg-slate-900 md:rounded-2xl shadow-2xl border border-pink-100 dark:border-pink-950/80 overflow-hidden overscroll-contain box-border"
        >
          {/* Header gọn nhẹ, hỗ trợ safe-area iOS */}
          <div className="bg-pink-600 text-white px-3.5 py-2.5 pt-[max(0.625rem,env(safe-area-inset-top))] md:pt-3 sm:px-4 sm:py-3 flex items-center justify-between shrink-0 shadow-xs">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-full bg-white/20 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5 text-white" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-white truncate">
                  Hỗ Trợ Trực Tuyến
                </h3>
                <p className="text-[11px] text-pink-100 truncate">
                  Admin Đạo Tâm · Hỗ trợ 1-1
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {isLoggedIn && (
                <button
                  type="button"
                  onClick={() => void loadLatestMessagesOnce()}
                  disabled={isLoadingMessages}
                  aria-label="Làm mới tin nhắn"
                  title="Tải tin nhắn mới nhất"
                  className="min-w-[40px] min-h-[40px] rounded-xl bg-white/15 hover:bg-white/25 active:scale-95 text-white flex items-center justify-center transition cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`w-4 h-4 ${isLoadingMessages ? 'animate-spin' : ''}`} />
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Đóng khung chat"
                className="min-w-[44px] min-h-[44px] -mr-1.5 rounded-xl bg-white/20 hover:bg-white/30 active:scale-95 text-white flex items-center justify-center transition cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {!isLoggedIn ? (
            <div className="flex-1 flex flex-col items-center justify-center p-6 text-center bg-pink-50/40 dark:bg-slate-900/95 space-y-5 overflow-y-auto">
              <div className="w-16 h-16 rounded-2xl bg-pink-100 dark:bg-pink-950/60 text-pink-600 dark:text-pink-400 flex items-center justify-center shadow-sm">
                <LogIn className="w-8 h-8" />
              </div>
              <div className="space-y-2 max-w-xs">
                <p className="text-base font-bold text-slate-900 dark:text-white">
                  Vui lòng đăng nhập
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Bạn cần đăng nhập tài khoản để nhắn tin 1-1 và gửi ảnh hỗ trợ trực tiếp cho Admin.
                </p>
              </div>

              <button
                type="button"
                onClick={handleLoginClick}
                className="w-full max-w-xs min-h-[44px] py-3 px-5 rounded-xl bg-pink-600 hover:bg-pink-700 active:scale-[0.99] text-white text-sm font-bold shadow-lg shadow-pink-600/25 flex items-center justify-center gap-2 transition cursor-pointer"
              >
                <LogIn className="w-5 h-5" />
                <span>Đăng nhập ngay</span>
              </button>
            </div>
          ) : (
            <>
              {/* Vùng tin nhắn cuộn độc lập */}
              <div
                ref={scrollContainerRef}
                className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain p-3 sm:p-3.5 space-y-3 bg-pink-50/30 dark:bg-slate-900/95 text-xs"
              >
                {/* Lời chào & lịch trực Admin đặt ở đầu luồng chat để không chiếm chỗ bàn phím trên Mobile */}
                <div className="space-y-2">
                  <div className="px-3 py-2 rounded-xl bg-white/90 dark:bg-slate-800/80 border border-pink-100 dark:border-slate-700 text-[11px] italic leading-relaxed text-slate-500 dark:text-slate-400">
                    {ADMIN_ONLINE_NOTICE}
                  </div>

                  <div className="flex items-start gap-2 max-w-[92%]">
                    <div className="w-7 h-7 rounded-full bg-pink-600 text-white flex items-center justify-center font-bold text-[10px] shrink-0">
                      AD
                    </div>
                    <div className="bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 rounded-2xl rounded-tl-xs px-3.5 py-2.5 shadow-xs border border-pink-100 dark:border-slate-700 leading-relaxed min-w-0">
                      <span className="block font-bold text-[10px] text-pink-600 dark:text-pink-400 mb-0.5">
                        Admin
                      </span>
                      Xin chào <strong>{userDisplayName}</strong>! Bạn cần hỗ trợ vấn đề gì? Hãy gửi tin nhắn hoặc ảnh chụp bên dưới nhé.
                    </div>
                  </div>
                </div>

                {/* Nút Tải thêm tin nhắn cũ (chỉ tốn 1 lượt getDocs khi bấm) */}
                {hasMoreOlder && (
                  <div className="flex justify-center pt-1">
                    <button
                      type="button"
                      onClick={handleLoadOlderMessages}
                      disabled={isLoadingOlder}
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-white dark:bg-slate-800 hover:bg-pink-50 dark:hover:bg-slate-700 text-pink-600 dark:text-pink-400 border border-pink-200 dark:border-slate-700 text-xs font-bold flex items-center justify-center gap-1.5 shadow-2xs transition cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                    >
                      {isLoadingOlder ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Đang tải tin nhắn cũ...</span>
                        </>
                      ) : (
                        <>
                          <ChevronUp className="w-4 h-4" />
                          <span>Tải thêm tin nhắn cũ</span>
                        </>
                      )}
                    </button>
                  </div>
                )}

                {hasLoadedOlderOnce && !hasMoreOlder && messages.length > 0 && (
                  <p className="text-center text-[11px] text-slate-400 dark:text-slate-500 py-1">
                    Đã hiển thị toàn bộ lịch sử tin nhắn
                  </p>
                )}

                {isLoadingMessages && messages.length === 0 && (
                  <div className="flex items-center justify-center py-6 text-slate-400 gap-2 text-xs">
                    <Loader2 className="w-4 h-4 animate-spin text-pink-500" />
                    <span>Đang tải tin nhắn gần nhất...</span>
                  </div>
                )}

                {messages.map((msg) => {
                  const isAdminMsg = msg.senderType === 'admin';
                  const isMe = !isAdminMsg;

                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}
                    >
                      <div
                        className={`max-w-[85%] px-3.5 py-2.5 rounded-2xl leading-relaxed text-xs break-words [overflow-wrap:anywhere] shadow-xs space-y-1.5 ${
                          isMe
                            ? 'bg-pink-600 text-white rounded-br-xs'
                            : 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 rounded-bl-xs border border-pink-100 dark:border-slate-700'
                        }`}
                      >
                        {isAdminMsg && (
                          <span className="flex items-center gap-1 font-bold text-[10px] text-pink-600 dark:text-pink-400">
                            <ShieldCheck className="w-3 h-3" />
                            <span>Admin</span>
                          </span>
                        )}
                        {msg.imageUrl && (
                          <button
                            type="button"
                            onClick={() => {
                              setIsPreviewZoomed(false);
                              setPreviewImageUrl(msg.imageUrl!);
                            }}
                            className="block max-w-full rounded-xl overflow-hidden border border-black/10 dark:border-white/10 focus:outline-none focus:ring-2 focus:ring-pink-400 cursor-zoom-in bg-black/5 dark:bg-black/20"
                            title="Nhấn để phóng to toàn màn hình"
                          >
                            <img
                              src={msg.imageUrl}
                              alt="Ảnh đính kèm hỗ trợ"
                              loading="lazy"
                              className="w-full max-w-[min(220px,62vw)] sm:max-w-[240px] max-h-[260px] object-contain"
                            />
                          </button>
                        )}
                        {msg.text && <p className="whitespace-pre-wrap">{msg.text}</p>}
                      </div>
                      <span className="text-[10px] text-slate-400 dark:text-slate-500 mt-1 px-1 tabular-nums">
                        {new Date(msg.createdAt).toLocaleTimeString('vi-VN', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                  );
                })}
                <div ref={messagesEndRef} />
              </div>

              {uploadError && (
                <div
                  role="alert"
                  className="mx-3 mt-2 px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/70 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-medium flex items-center justify-between gap-2 shrink-0"
                >
                  <span className="flex items-center gap-1.5 min-w-0">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span className="break-words">{uploadError}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setUploadError(null)}
                    aria-label="Đóng thông báo lỗi"
                    className="min-w-[32px] min-h-[32px] flex items-center justify-center text-rose-500 hover:text-rose-700 cursor-pointer shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Trạng thái đang nén ảnh ngay phía trên thanh nhập */}
              {isCompressingImage && (
                <div className="px-3 py-2 bg-pink-50 dark:bg-slate-800 border-t border-pink-100 dark:border-slate-700 flex items-center gap-2 shrink-0 text-xs font-semibold text-pink-700 dark:text-pink-300">
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  <span>Đang nén ảnh để gửi nhanh &amp; tiết kiệm dung lượng...</span>
                </div>
              )}

              {/* Xem trước ảnh đã nén gọn nhẹ trước khi gửi */}
              {pendingImage && !isCompressingImage && (
                <div className="px-3 py-2 bg-white dark:bg-slate-900 border-t border-pink-100/80 dark:border-slate-800 flex items-center justify-between gap-2.5 shrink-0">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="relative shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setIsPreviewZoomed(false);
                          setPreviewImageUrl(pendingImage.previewUrl);
                        }}
                        className="block rounded-xl overflow-hidden border border-pink-200 dark:border-pink-800 cursor-zoom-in"
                        title="Xem trước toàn màn hình"
                      >
                        <img
                          src={pendingImage.previewUrl}
                          alt="Ảnh đã nén sắp gửi"
                          className="w-12 h-12 object-cover"
                        />
                      </button>
                      <button
                        type="button"
                        onClick={handleClearPendingImage}
                        disabled={isBusy}
                        aria-label="Xóa ảnh đính kèm"
                        className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-rose-600 text-white flex items-center justify-center shadow-sm hover:bg-rose-700 cursor-pointer disabled:opacity-50"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-700 dark:text-slate-200 truncate">
                        Ảnh đã nén sẵn sàng gửi
                      </p>
                      <p className="text-[11px] text-slate-400 dark:text-slate-400 tabular-nums">
                        {formatImageSizeLabel(pendingImage.sizeBytes)} · {pendingImage.width}×{pendingImage.height}px
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Thanh nhập tin nhắn cố định đáy, tối ưu Mobile (text 16px chặn zoom iOS, >=44px touch target) */}
              <form
                onSubmit={handleSendMessage}
                className="shrink-0 w-full max-w-full px-2.5 sm:px-3 py-2.5 bg-white dark:bg-slate-900 border-t border-pink-100 dark:border-slate-800 flex items-center gap-2 pb-[max(0.625rem,env(safe-area-inset-bottom))]"
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleImageSelect}
                  disabled={isBusy}
                  className="hidden"
                />

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isBusy}
                  aria-label="Chọn hoặc chụp ảnh gửi hỗ trợ"
                  title="Chọn ảnh từ thư viện hoặc máy ảnh"
                  className="min-w-[44px] min-h-[44px] rounded-xl bg-pink-50 dark:bg-slate-800 text-pink-600 dark:text-pink-400 hover:bg-pink-100 dark:hover:bg-slate-700 border border-pink-200/80 dark:border-slate-700 disabled:opacity-50 disabled:cursor-not-allowed transition cursor-pointer flex items-center justify-center shrink-0"
                >
                  {isCompressingImage ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : (
                    <Camera className="w-5 h-5" />
                  )}
                </button>

                <input
                  ref={inputRef}
                  type="text"
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  disabled={isSending}
                  placeholder="Nhập tin nhắn gửi Admin..."
                  className="flex-1 min-w-0 min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder-slate-400 text-[16px] md:text-xs focus:outline-none focus:ring-2 focus:ring-pink-500 border border-transparent dark:border-slate-700 disabled:opacity-60"
                />

                <button
                  type="submit"
                  disabled={isBusy || (!inputText.trim() && !pendingImage)}
                  aria-label="Gửi tin nhắn"
                  className="min-h-[44px] px-3.5 sm:px-4 py-2 rounded-xl bg-pink-600 hover:bg-pink-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 shadow-md shadow-pink-600/20 disabled:opacity-50 disabled:cursor-not-allowed transition cursor-pointer"
                >
                  {isCompressingImage ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                      <span>Đang nén ảnh...</span>
                    </>
                  ) : isSending ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                      <span>Đang gửi...</span>
                    </>
                  ) : (
                    <>
                      <Send className="w-4 h-4 shrink-0" />
                      <span>Gửi</span>
                    </>
                  )}
                </button>
              </form>
            </>
          )}
        </div>
      )}

      {/* Modal phóng to ảnh toàn màn hình dễ xem chi tiết bill trên điện thoại */}
      {previewImageUrl && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Xem ảnh toàn màn hình"
          onClick={() => {
            setPreviewImageUrl(null);
            setIsPreviewZoomed(false);
          }}
          className="fixed inset-0 z-[120] bg-black/95 flex flex-col"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex items-center justify-between px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top))] shrink-0"
          >
            <button
              type="button"
              onClick={() => setIsPreviewZoomed((z) => !z)}
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold flex items-center gap-1.5 border border-white/20 cursor-pointer transition"
            >
              {isPreviewZoomed ? (
                <>
                  <ZoomOut className="w-4 h-4" />
                  <span>Thu vừa</span>
                </>
              ) : (
                <>
                  <ZoomIn className="w-4 h-4" />
                  <span>Phóng to</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setPreviewImageUrl(null);
                setIsPreviewZoomed(false);
              }}
              aria-label="Đóng xem ảnh"
              className="min-w-[44px] min-h-[44px] px-3.5 py-2 rounded-xl bg-white/20 hover:bg-white/30 text-white text-xs font-bold flex items-center justify-center gap-1.5 border border-white/25 cursor-pointer transition"
            >
              <X className="w-5 h-5" />
              <span>Đóng</span>
            </button>
          </div>

          <div className="flex-1 min-h-0 overflow-auto flex items-center justify-center p-3 sm:p-6">
            <img
              src={previewImageUrl}
              alt="Xem ảnh phóng to"
              onClick={(e) => {
                e.stopPropagation();
                setIsPreviewZoomed((z) => !z);
              }}
              className={
                isPreviewZoomed
                  ? 'max-w-none w-auto h-auto rounded-lg shadow-2xl cursor-zoom-out'
                  : 'max-w-full max-h-full rounded-xl object-contain shadow-2xl cursor-zoom-in'
              }
            />
          </div>
        </div>
      )}
    </>
  );
};

export default ClientLiveChat;
