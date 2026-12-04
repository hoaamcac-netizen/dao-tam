import React, { useState, useEffect, useLayoutEffect, useRef, useMemo } from 'react';
import {
  collection,
  query,
  orderBy,
  limit,
  startAfter,
  getDocs,
  doc,
  writeBatch,
  updateDoc,
  deleteDoc,
  increment,
  onSnapshot,
  type QueryDocumentSnapshot,
  type DocumentData,
} from 'firebase/firestore';
import { onAuthStateChanged, User } from 'firebase/auth';
import { db, auth, checkIsAdmin } from '../firebase/config';
import {
  MessageSquare,
  ShieldCheck,
  ArrowLeft,
  Send,
  Search,
  Trash2,
  AlertCircle,
  X,
  Loader2,
  Camera,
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

export interface SupportChatMessage {
  id: string;
  text: string;
  imageUrl?: string;
  createdAt: number;
  senderType: 'user' | 'admin';
  senderName: string;
}

export interface SupportChatSession {
  userId: string;
  userName: string;
  userEmail: string;
  userAvatar?: string;
  lastMessage: string;
  lastMessageTime: number;
  unreadCount: number;
  hasUnreadAdmin: boolean;
}

interface PendingCompressedImage extends CompressedChatImageResult {
  previewUrl: string;
}

interface AdminChatDashboardProps {
  currentUser?: UserProfile | null;
  onMarkSessionRead?: (userId: string) => void;
  onSessionsLoaded?: (unreadSessionsCount: number) => void;
}

const CHAT_PAGE_SIZE = 25;

function mapSnapshotDocToAdminMessage(
  docSnap: QueryDocumentSnapshot<DocumentData>
): SupportChatMessage {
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
      : String(data.senderName || data.displayName || 'Độc giả'),
  };
}

export const AdminChatDashboard: React.FC<AdminChatDashboardProps> = ({
  currentUser: propUser,
  onMarkSessionRead,
  onSessionsLoaded,
}) => {
  const [isMounted, setIsMounted] = useState(false);
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [isAuthLoading, setIsAuthLoading] = useState(true);
  const [sessions, setSessions] = useState<SupportChatSession[]>([]);
  const [selectedChatId, setSelectedChatId] = useState<string | null>(null);

  // Phân trang tối ưu Read: realtime chỉ giữ 25 tin gần nhất, tin cũ tải bằng getDocs khi bấm nút
  const [realtimeMessages, setRealtimeMessages] = useState<SupportChatMessage[]>([]);
  const [olderMessages, setOlderMessages] = useState<SupportChatMessage[]>([]);
  const [hasMoreOlder, setHasMoreOlder] = useState(false);
  const [hasLoadedOlderOnce, setHasLoadedOlderOnce] = useState(false);
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);

  const [replyText, setReplyText] = useState('');
  const [pendingImage, setPendingImage] = useState<PendingCompressedImage | null>(null);
  const [isCompressingImage, setIsCompressingImage] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);
  const [isPreviewZoomed, setIsPreviewZoomed] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const compressingRef = useRef(false);
  const sendingRef = useRef(false);
  const clearingUnreadChatRef = useRef<string | null>(null);
  const pendingImageRef = useRef<PendingCompressedImage | null>(null);

  const oldestRealtimeDocRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const olderCursorDocRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const realtimeMessagesRef = useRef<SupportChatMessage[]>([]);
  const hasLoadedOlderOnceRef = useRef(false);
  const preserveScrollRef = useRef<{ prevHeight: number; prevTop: number } | null>(null);
  const prevLastMsgIdRef = useRef<string | null>(null);
  const shouldScrollToBottomOnSelectRef = useRef(false);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const mobileViewport = useMobileVisualViewport(Boolean(selectedChatId));

  useEffect(() => {
    pendingImageRef.current = pendingImage;
  }, [pendingImage]);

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

  useEffect(() => {
    setIsMounted(true);
    const unsubscribe = onAuthStateChanged(auth, (usr) => {
      setAuthUser(usr);
      setIsAuthLoading(false);
    });
    return () => unsubscribe();
  }, []);

  const currentEmail = authUser?.email || propUser?.email || '';
  const isAuthorizedAdmin = checkIsAdmin(currentEmail);

  const [isRefreshingSessions, setIsRefreshingSessions] = useState(false);

  const onSessionsLoadedRef = useRef(onSessionsLoaded);
  onSessionsLoadedRef.current = onSessionsLoaded;
  const onMarkSessionReadRef = useRef(onMarkSessionRead);
  onMarkSessionReadRef.current = onMarkSessionRead;

  const loadSessionsOnce = React.useCallback(async () => {
    const currentAuthUser = auth.currentUser;
    if (!isMounted || !currentAuthUser || !isAuthorizedAdmin) return;
    setIsRefreshingSessions(true);
    try {
      const sessionsQuery = query(collection(db, 'support_chats'), limit(40));
      const snap = await getDocs(sessionsQuery);
      const list: SupportChatSession[] = (snap?.docs || []).map((d) => {
        const data = d.data() || {};
        const time = Number(data.lastMessageTime || data.updatedAt || 0);
        const unread =
          typeof data.unreadCount === 'number'
            ? data.unreadCount
            : data.unreadByAdmin || data.hasUnreadAdmin
            ? 1
            : 0;
        const hasUnreadAdmin =
          typeof data.hasUnreadAdmin === 'boolean'
            ? data.hasUnreadAdmin
            : unread > 0 || Boolean(data.unreadByAdmin);
        return {
          userId: d.id,
          userName: String(data.userName || data.displayName || 'Độc giả Đạo Tâm'),
          userEmail: String(data.userEmail || data.email || ''),
          userAvatar: data.userAvatar ? String(data.userAvatar) : undefined,
          lastMessage: String(data.lastMessage || ''),
          lastMessageTime: time,
          unreadCount: unread,
          hasUnreadAdmin,
        };
      });

      list.sort((a, b) => b.lastMessageTime - a.lastMessageTime);
      setSessions(Array.isArray(list) ? list : []);
      onSessionsLoadedRef.current?.(list.filter((s) => s.hasUnreadAdmin).length);
    } catch (err) {
      console.warn('[AdminChatDashboard] Lỗi tải danh sách support_chats:', err);
    } finally {
      setIsRefreshingSessions(false);
    }
  }, [isMounted, isAuthorizedAdmin]);

  // Đọc 1 lần bằng getDocs khi mở tab Hỗ trợ Admin (KHÔNG dùng onSnapshot liên tục)
  useEffect(() => {
    loadSessionsOnce();
  }, [loadSessionsOnce]);

  const activeSession =
    (sessions || []).find((s) => s.userId === selectedChatId) || null;

  const loadSelectedChatMessagesOnce = React.useCallback(
    async (chatId: string) => {
      const currentAuthUser = auth.currentUser;
      if (!isMounted || !currentAuthUser || !isAuthorizedAdmin || !chatId) return;
      setIsLoadingMessages(true);
      try {
        const msgQuery = query(
          collection(db, 'support_chats', chatId, 'messages'),
          orderBy('createdAt', 'desc'),
          limit(CHAT_PAGE_SIZE)
        );
        const snap = await getDocs(msgQuery);
        const docs = snap?.docs || [];
        oldestRealtimeDocRef.current = docs.length > 0 ? docs[docs.length - 1] : null;
        const loaded = docs.map(mapSnapshotDocToAdminMessage).reverse();

        if (!hasLoadedOlderOnceRef.current) {
          setHasMoreOlder(docs.length >= CHAT_PAGE_SIZE);
        }
        realtimeMessagesRef.current = loaded;
        setRealtimeMessages(loaded);
      } catch (err) {
        console.warn('[AdminChatDashboard] Lỗi tải tin nhắn support_chats:', err);
      } finally {
        setIsLoadingMessages(false);
      }
    },
    [isMounted, isAuthorizedAdmin]
  );

  // CHỈ bật onSnapshot khi Admin mở 1 phiên chat cụ thể, gọi unsubscribe() ngay khi đóng/chuyển phiên
  useEffect(() => {
    const currentAuthUser = auth.currentUser;
    if (!isMounted || !currentAuthUser || !isAuthorizedAdmin || !selectedChatId) {
      setRealtimeMessages([]);
      setOlderMessages([]);
      setHasMoreOlder(false);
      setHasLoadedOlderOnce(false);
      setIsLoadingMessages(false);
      return;
    }

    setPendingImage(null);
    setUploadError(null);
    setOlderMessages([]);
    setHasMoreOlder(false);
    setHasLoadedOlderOnce(false);
    hasLoadedOlderOnceRef.current = false;
    oldestRealtimeDocRef.current = null;
    olderCursorDocRef.current = null;
    realtimeMessagesRef.current = [];
    prevLastMsgIdRef.current = null;
    shouldScrollToBottomOnSelectRef.current = true;
    setIsLoadingMessages(true);

    const msgQuery = query(
      collection(db, 'support_chats', selectedChatId, 'messages'),
      orderBy('createdAt', 'desc'),
      limit(CHAT_PAGE_SIZE)
    );

    const unsubscribe = onSnapshot(
      msgQuery,
      (snap) => {
        const docs = snap?.docs || [];
        oldestRealtimeDocRef.current = docs.length > 0 ? docs[docs.length - 1] : null;
        const loaded = docs.map(mapSnapshotDocToAdminMessage).reverse();

        if (!hasLoadedOlderOnceRef.current) {
          setHasMoreOlder(docs.length >= CHAT_PAGE_SIZE);
        }
        realtimeMessagesRef.current = loaded;
        setRealtimeMessages(loaded);
        setIsLoadingMessages(false);
      },
      (err) => {
        console.warn('[AdminChatDashboard] Lỗi lắng nghe tin nhắn support_chats:', err);
        setIsLoadingMessages(false);
      }
    );

    return () => {
      unsubscribe();
    };
  }, [isMounted, isAuthorizedAdmin, selectedChatId]);

  const messages = useMemo(() => {
    if (olderMessages.length === 0) return realtimeMessages;
    const byId = new Map<string, SupportChatMessage>();
    for (const msg of olderMessages) {
      byId.set(msg.id, msg);
    }
    for (const msg of realtimeMessages) {
      byId.set(msg.id, msg);
    }
    return Array.from(byId.values()).sort((a, b) => a.createdAt - b.createdAt);
  }, [olderMessages, realtimeMessages]);

  // Khi Admin bấm mở 1 hội thoại đang có hasUnreadAdmin === true (hoặc unreadCount > 0):
  // gọi đúng 1 lệnh updateDoc đổi hasUnreadAdmin: false, lập tức trừ 1 trên giao diện và xóa cache đếm
  useEffect(() => {
    const currentAuthUser = auth.currentUser;
    const needsMarkRead = Boolean(
      activeSession && (activeSession.hasUnreadAdmin || activeSession.unreadCount > 0)
    );
    if (!currentAuthUser || !selectedChatId || !needsMarkRead) {
      if (!needsMarkRead) {
        clearingUnreadChatRef.current = null;
      }
      return;
    }

    if (clearingUnreadChatRef.current === selectedChatId) {
      return;
    }

    const targetId = selectedChatId;
    const wasHasUnreadAdmin = Boolean(activeSession?.hasUnreadAdmin);
    clearingUnreadChatRef.current = targetId;

    // Cập nhật ngay state nội bộ và gọi trừ 1 badge Admin + xóa cache (0 lượt đọc thêm)
    setSessions((prev) =>
      prev.map((s) =>
        s.userId === targetId ? { ...s, hasUnreadAdmin: false, unreadCount: 0 } : s
      )
    );
    if (wasHasUnreadAdmin) {
      onMarkSessionReadRef.current?.(targetId);
    }

    updateDoc(doc(db, 'support_chats', targetId), {
      hasUnreadAdmin: false,
      unreadCount: 0,
    }).catch((err) => {
      console.warn('[AdminChatDashboard] Lỗi cập nhật hasUnreadAdmin: false:', err);
      clearingUnreadChatRef.current = null;
    });
  }, [selectedChatId, activeSession?.hasUnreadAdmin, activeSession?.unreadCount]);

  useLayoutEffect(() => {
    const container = scrollContainerRef.current;
    if (preserveScrollRef.current && container) {
      const { prevHeight, prevTop } = preserveScrollRef.current;
      preserveScrollRef.current = null;
      const heightDiff = container.scrollHeight - prevHeight;
      container.scrollTop = Math.max(0, prevTop + heightDiff);
      return;
    }

    if (!selectedChatId) return;
    const lastMsgId = messages.length > 0 ? messages[messages.length - 1].id : null;

    if (shouldScrollToBottomOnSelectRef.current && !isLoadingMessages) {
      shouldScrollToBottomOnSelectRef.current = false;
      prevLastMsgIdRef.current = lastMsgId;
      messagesEndRef.current?.scrollIntoView({ behavior: 'auto' });
      return;
    }

    if (lastMsgId && lastMsgId !== prevLastMsgIdRef.current) {
      prevLastMsgIdRef.current = lastMsgId;
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, selectedChatId, isLoadingMessages]);

  // Tải thêm tối đa 25 tin nhắn cũ hơn qua getDocs
  const handleLoadOlderMessages = async () => {
    const currentAuthUser = auth.currentUser;
    if (!currentAuthUser || !selectedChatId || !isAuthorizedAdmin || isLoadingOlder || !hasMoreOlder) return;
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
        collection(db, 'support_chats', selectedChatId, 'messages'),
        orderBy('createdAt', 'desc'),
        startAfter(cursor),
        limit(CHAT_PAGE_SIZE)
      );

      const snap = await getDocs(olderQuery);
      const docs = snap?.docs || [];

      if (docs.length > 0) {
        olderCursorDocRef.current = docs[docs.length - 1];
        const loadedOlder = docs.map(mapSnapshotDocToAdminMessage).reverse();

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
      console.warn('[AdminChatDashboard] Lỗi tải thêm tin nhắn cũ:', err);
      setUploadError('Không thể tải thêm tin nhắn cũ. Vui lòng thử lại.');
    } finally {
      setIsLoadingOlder(false);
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
      !selectedChatId ||
      !isAuthorizedAdmin ||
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
      console.error('[AdminChatDashboard] Lỗi nén ảnh:', err);
      setUploadError(formatLiveChatSendError(err));
    } finally {
      compressingRef.current = false;
      setIsCompressingImage(false);
    }
  };

  // Bảo mật danh tính Admin: TUYỆT ĐỐI KHÔNG lưu email hay tên thật; lưu ảnh Base64 trực tiếp vào Firestore (KHÔNG dùng Storage)
  const handleSendReply = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const text = replyText.trim();
    const imageToSend = pendingImage;

    const currentAuthUser = auth.currentUser;
    if (
      !currentAuthUser ||
      (!text && !imageToSend) ||
      !selectedChatId ||
      !isAuthorizedAdmin ||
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

    let createdMsgId = `adm-${now}`;
    const finalImageUrl = imageToSend?.dataUrl || undefined;

    try {
      await withChatTimeout(
        (async () => {
          const batch = writeBatch(db);
          const chatDocRef = doc(db, 'support_chats', selectedChatId);
          const newMsgRef = doc(
            collection(db, 'support_chats', selectedChatId, 'messages')
          );
          createdMsgId = newMsgRef.id;

          batch.set(newMsgRef, {
            text,
            ...(finalImageUrl ? { imageUrl: finalImageUrl } : {}),
            createdAt: now,
            senderType: 'admin',
            senderName: 'Admin',
          });

          batch.set(
            chatDocRef,
            {
              lastMessage: text || '[Hình ảnh]',
              lastMessageTime: now,
              hasUnreadAdmin: false,
              unreadCount: 0,
              unreadAdminCount: increment(1),
            },
            { merge: true }
          );

          await batch.commit();
        })(),
        CHAT_IMAGE_TIMEOUT_MS,
        'Quá thời gian gửi phản hồi (12 giây). Vui lòng kiểm tra kết nối mạng và thử lại.'
      );

      // Cập nhật lạc quan vào local state ngay lập tức (0 lượt đọc Firestore phát sinh)
      const appendedMsg: SupportChatMessage = {
        id: createdMsgId,
        text,
        ...(finalImageUrl ? { imageUrl: finalImageUrl } : {}),
        createdAt: now,
        senderType: 'admin',
        senderName: 'Admin',
      };
      setRealtimeMessages((prev) => {
        const next = [...prev, appendedMsg];
        realtimeMessagesRef.current = next;
        return next;
      });
      setSessions((prev) =>
        prev
          .map((s) =>
            s.userId === selectedChatId
              ? {
                  ...s,
                  lastMessage: text || '[Hình ảnh]',
                  lastMessageTime: now,
                  hasUnreadAdmin: false,
                  unreadCount: 0,
                }
              : s
          )
          .sort((a, b) => b.lastMessageTime - a.lastMessageTime)
      );

      setPendingImage(null);
      setReplyText('');

      setTimeout(() => {
        inputRef.current?.focus();
      }, 50);
    } catch (err) {
      console.error('[AdminChatDashboard] Lỗi gửi phản hồi:', err);
      setUploadError(formatLiveChatSendError(err));
    } finally {
      sendingRef.current = false;
      setIsSending(false);
    }
  };

  const handleConfirmDelete = async (userId: string) => {
    if (!auth.currentUser) return;
    const targetSession = sessions.find((s) => s.userId === userId);
    try {
      await deleteDoc(doc(db, 'support_chats', userId));
      setSessions((prev) => prev.filter((s) => s.userId !== userId));
      if (targetSession?.hasUnreadAdmin) {
        onMarkSessionReadRef.current?.(userId);
      }
      setConfirmDeleteId(null);
      if (selectedChatId === userId) {
        setSelectedChatId(null);
      }
    } catch (err) {
      console.error('[AdminChatDashboard] Lỗi xóa phiên chat:', err);
    }
  };

  const filteredSessions = (sessions || []).filter((s) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      (s?.userName || '').toLowerCase().includes(q) ||
      (s?.userEmail || '').toLowerCase().includes(q) ||
      (s?.lastMessage || '').toLowerCase().includes(q)
    );
  });

  const isBusy = isCompressingImage || isSending;

  const mobileActiveChatStyle: React.CSSProperties | undefined =
    selectedChatId && mobileViewport.isMobile && mobileViewport.height
      ? {
          height: `${mobileViewport.height}px`,
          top: `${mobileViewport.offsetTop}px`,
        }
      : undefined;

  if (!isMounted) {
    return null;
  }

  if (isAuthLoading) {
    return (
      <div className="min-h-[50vh] flex flex-col items-center justify-center p-6 space-y-3">
        <Loader2 className="w-8 h-8 text-pink-600 animate-spin" />
        <p className="text-xs font-semibold text-slate-500">
          Đang kiểm tra phân quyền Quản trị viên...
        </p>
      </div>
    );
  }

  if (!isAuthorizedAdmin) {
    return (
      <div className="max-w-md mx-auto p-8 text-center space-y-4">
        <div className="w-16 h-16 rounded-full bg-rose-100 dark:bg-rose-950/50 text-rose-600 flex items-center justify-center mx-auto">
          <AlertCircle className="w-8 h-8" />
        </div>
        <h2 className="text-lg font-bold text-slate-900 dark:text-white">
          Quyền Truy Cập Bị Giới Hạn
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
          Khu vực Live Chat hỗ trợ chỉ dành riêng cho tài khoản Quản trị viên được cấp phép.
        </p>
      </div>
    );
  }

  return (
    <>
      <div className="w-full h-full min-h-[460px] flex flex-col bg-white dark:bg-slate-900 rounded-2xl border border-pink-100 dark:border-pink-950/70 shadow-sm overflow-hidden">
        <div className="flex-1 flex min-h-0 overflow-hidden">
          {/* CỘT TRÁI: Danh sách khách */}
          <div
            className={`w-full md:w-80 lg:w-96 flex flex-col min-h-0 border-r border-pink-100 dark:border-pink-950/60 bg-slate-50/50 dark:bg-slate-900 ${
              selectedChatId ? 'hidden md:flex' : 'flex'
            }`}
          >
            <div className="p-3.5 border-b border-pink-100 dark:border-pink-950/60 bg-white dark:bg-slate-900 space-y-2.5 shrink-0">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2 truncate">
                  <ShieldCheck className="w-4 h-4 text-pink-600 shrink-0" />
                  <span className="truncate">Hỗ Trợ Độc Giả ({sessions?.length || 0})</span>
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    loadSessionsOnce();
                    if (selectedChatId) {
                      loadSelectedChatMessagesOnce(selectedChatId);
                    }
                  }}
                  disabled={isRefreshingSessions || isLoadingMessages}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-pink-50 dark:bg-pink-950/50 text-pink-600 dark:text-pink-400 hover:bg-pink-100 text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 transition"
                  title="Tải lại tin nhắn mới"
                >
                  <RefreshCw className={`w-3 h-3 ${isRefreshingSessions || isLoadingMessages ? 'animate-spin' : ''}`} />
                  <span>Làm mới</span>
                </button>
              </div>

              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Tìm tên, email hoặc tin nhắn..."
                  className="w-full min-h-[40px] pl-9 pr-9 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-[16px] md:text-xs text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-pink-500"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Xóa tìm kiếm"
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/60">
              {(filteredSessions?.length || 0) === 0 ? (
                <div className="p-8 text-center text-slate-400 space-y-2">
                  <MessageSquare className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
                  <p className="text-xs">Chưa có độc giả nào gửi yêu cầu hỗ trợ.</p>
                </div>
              ) : (
                (filteredSessions || []).map((session) => {
                  const isSelected = selectedChatId === session.userId;

                  return (
                    <button
                      key={session.userId}
                      type="button"
                      onClick={() => {
                        setConfirmDeleteId(null);
                        setSelectedChatId(session.userId);
                      }}
                      className={`w-full text-left p-3.5 min-h-[64px] flex items-start gap-3 transition cursor-pointer ${
                        isSelected
                          ? 'bg-pink-50/90 dark:bg-pink-950/40 ring-1 ring-inset ring-pink-200 dark:ring-pink-900'
                          : 'hover:bg-slate-100/70 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      {session.userAvatar ? (
                        <img
                          src={session.userAvatar}
                          alt={session.userName}
                          className="w-9 h-9 rounded-full object-cover border border-pink-200 dark:border-slate-700 shrink-0"
                        />
                      ) : (
                        <div className="w-9 h-9 rounded-full bg-pink-600 text-white font-bold text-xs flex items-center justify-center shrink-0">
                          {session.userName.charAt(0).toUpperCase()}
                        </div>
                      )}

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                            {session.userName}
                          </h4>
                          <span className="text-[10px] text-slate-400 shrink-0 tabular-nums">
                            {session.lastMessageTime > 0
                              ? new Date(session.lastMessageTime).toLocaleTimeString('vi-VN', {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })
                              : ''}
                          </span>
                        </div>

                        {session.userEmail && (
                          <p className="text-[10px] text-slate-400 truncate mt-0.5">
                            {session.userEmail}
                          </p>
                        )}

                        <p
                          className={`text-xs truncate mt-1 ${
                            session.hasUnreadAdmin || session.unreadCount > 0
                              ? 'font-bold text-pink-700 dark:text-pink-300'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {session.lastMessage || 'Bắt đầu cuộc trò chuyện'}
                        </p>
                      </div>

                      {(session.hasUnreadAdmin || session.unreadCount > 0) && (
                        <span className="min-w-5 h-5 px-1.5 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center shrink-0 mt-1 tabular-nums">
                          {session.unreadCount > 0
                            ? session.unreadCount > 99
                              ? '99+'
                              : session.unreadCount
                            : 'Mới'}
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* CỘT PHẢI: Khung chat với khách */}
          <div
            style={mobileActiveChatStyle}
            className={`flex-1 flex flex-col min-h-0 overflow-x-hidden overscroll-contain bg-pink-50/20 dark:bg-slate-900 ${
              !selectedChatId
                ? 'hidden md:flex'
                : 'fixed left-0 right-0 top-0 h-[100dvh] z-[70] w-full max-w-[100vw] box-border md:static md:inset-auto md:top-auto md:h-auto flex bg-white dark:bg-slate-900'
            }`}
          >
            {activeSession ? (
              <>
                <div className="px-3 py-2.5 pt-[max(0.625rem,env(safe-area-inset-top))] md:pt-3 sm:px-3.5 sm:py-3 bg-white dark:bg-slate-900 border-b border-pink-100 dark:border-pink-950/60 flex items-center justify-between gap-2 shrink-0 shadow-2xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <button
                      type="button"
                      onClick={() => setSelectedChatId(null)}
                      aria-label="Quay lại danh sách"
                      className="md:hidden min-h-[44px] inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-pink-50 dark:bg-slate-800 text-pink-600 dark:text-pink-300 hover:bg-pink-100 text-xs font-bold transition cursor-pointer shrink-0"
                    >
                      <ArrowLeft className="w-4 h-4" />
                      <span>Quay lại</span>
                    </button>

                    {activeSession.userAvatar ? (
                      <img
                        src={activeSession.userAvatar}
                        alt={activeSession.userName}
                        className="w-8 h-8 rounded-full object-cover border border-pink-200 dark:border-slate-700 shrink-0"
                      />
                    ) : (
                      <div className="w-8 h-8 rounded-full bg-pink-600 text-white font-bold text-xs flex items-center justify-center shrink-0">
                        {activeSession.userName.charAt(0).toUpperCase()}
                      </div>
                    )}

                    <div className="min-w-0">
                      <h3 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white truncate">
                        {activeSession.userName}
                      </h3>
                      <p className="text-[10px] text-slate-400 truncate">
                        {activeSession.userEmail || `UID: ${activeSession.userId}`}
                      </p>
                    </div>
                  </div>

                  {confirmDeleteId === activeSession.userId ? (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleConfirmDelete(activeSession.userId)}
                        className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold transition cursor-pointer"
                      >
                        Xóa ngay
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[11px] font-semibold transition cursor-pointer"
                      >
                        Hủy
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(activeSession.userId)}
                      title="Xóa cuộc hội thoại"
                      aria-label="Xóa cuộc hội thoại"
                      className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>

                <div
                  ref={scrollContainerRef}
                  className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain p-3 sm:p-4 space-y-3 bg-pink-50/25 dark:bg-slate-950/40 text-xs"
                >
                  {/* Nút Tải thêm tin nhắn cũ ở đầu khung chat (1 lượt getDocs khi bấm) */}
                  {hasMoreOlder && (
                    <div className="flex justify-center pb-1">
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
                    const isFromAdmin = msg.senderType === 'admin';

                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${isFromAdmin ? 'items-end' : 'items-start'}`}
                      >
                        <div
                          className={`max-w-[85%] sm:max-w-[70%] px-3.5 py-2.5 rounded-2xl text-xs break-words [overflow-wrap:anywhere] shadow-xs space-y-1.5 ${
                            isFromAdmin
                              ? 'bg-pink-600 text-white rounded-br-xs'
                              : 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 rounded-bl-xs border border-pink-100 dark:border-slate-700'
                          }`}
                        >
                          <span
                            className={`block text-[10px] font-bold ${
                              isFromAdmin
                                ? 'text-pink-100'
                                : 'text-pink-600 dark:text-pink-400'
                            }`}
                          >
                            {isFromAdmin ? 'Admin' : activeSession.userName}
                          </span>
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
                                alt="Ảnh đính kèm"
                                loading="lazy"
                                className="w-full max-w-[min(230px,62vw)] sm:max-w-[240px] max-h-[260px] object-contain"
                              />
                            </button>
                          )}
                          {msg.text && <p className="whitespace-pre-wrap">{msg.text}</p>}
                        </div>
                        <span className="text-[10px] text-slate-400 mt-1 px-1 tabular-nums">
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

                {isCompressingImage && (
                  <div className="px-3 py-2 bg-pink-50 dark:bg-slate-800 border-t border-pink-100 dark:border-slate-700 flex items-center gap-2 shrink-0 text-xs font-semibold text-pink-700 dark:text-pink-300">
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    <span>Đang nén ảnh để gửi nhanh &amp; tiết kiệm dung lượng...</span>
                  </div>
                )}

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
                          Ảnh đã nén sẵn sàng gửi tới độc giả
                        </p>
                        <p className="text-[11px] text-slate-400 tabular-nums">
                          {formatImageSizeLabel(pendingImage.sizeBytes)} · {pendingImage.width}×{pendingImage.height}px
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                <form
                  onSubmit={handleSendReply}
                  className="shrink-0 w-full max-w-full px-2.5 sm:px-3 py-2.5 bg-white dark:bg-slate-900 border-t border-pink-100 dark:border-pink-950/60 flex items-center gap-2 pb-[max(0.625rem,env(safe-area-inset-bottom))]"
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
                    aria-label="Chọn hoặc chụp ảnh gửi độc giả"
                    title="Đính kèm ảnh (tự động nén nhẹ)"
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
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    disabled={isSending}
                    placeholder={`Trả lời ${activeSession.userName} với tư cách Admin...`}
                    className="flex-1 min-w-0 min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder-slate-400 text-[16px] md:text-xs focus:outline-none focus:ring-2 focus:ring-pink-500 border border-transparent dark:border-slate-700 disabled:opacity-60"
                  />

                  <button
                    type="submit"
                    disabled={isBusy || (!replyText.trim() && !pendingImage)}
                    className="min-h-[44px] px-3.5 sm:px-4 py-2 rounded-xl bg-pink-600 hover:bg-pink-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 whitespace-nowrap shadow-md shadow-pink-600/20 disabled:opacity-50 disabled:cursor-not-allowed transition cursor-pointer shrink-0"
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
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-slate-400 space-y-3">
                <div className="w-16 h-16 rounded-full bg-pink-50 dark:bg-slate-800 flex items-center justify-center text-pink-600">
                  <MessageSquare className="w-8 h-8" />
                </div>
                <h3 className="text-sm font-bold text-slate-700 dark:text-slate-300">
                  Chọn một độc giả để bắt đầu hỗ trợ
                </h3>
                <p className="text-xs text-slate-400 max-w-sm">
                  Mọi tin nhắn trả lời từ Admin đều ẩn danh tính thật và chỉ hiển thị tên người gửi là Admin.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Modal phóng to ảnh toàn màn hình dễ xem chi tiết bill */}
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

export default AdminChatDashboard;
