import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { Novel, Chapter, ReaderSettings, ReadingProgress, UserProfile } from '../types';
import { 
  normalizeEdgeVoiceId,
  checkIsChapterUnlocked,
  canAccessChapterAudio,
  isChapterVip,
  getChapterPriceXu,
  formatXu,
  getNovelVoiceAvailability,
  resolveEffectiveVoiceForNovel,
  isUserOwnerOrAdmin,
  isChapterVisibleToReader,
  isChapterScheduledPending,
  getChapterPublishAt,
  formatScheduleFull,
  formatScheduleShort,
  isDeviceFallbackVoice,
} from '../utils/rulesAndVoices';
import { useAudio, SrtCue } from '../contexts/AudioContext';
import {
  fetchFullChapterContent,
  fetchSingleChapterMetadata,
  fetchChaptersPageForNovel,
  clearSingleChapterCache,
} from '../firebase/services';
import {
  safeSetItem,
  safeGetItem,
  safeSessionGetItem,
  safeSessionSetItem,
  makeChapterCacheKey,
} from '../utils/safeStorage';
import { FONT_FAMILY_OPTIONS, resolveReaderFontCss } from '../hooks/useReaderSettings';
import { AudioChunk, chunkChapterContent } from '../utils/audioChunker';
import { CommentsSection } from './CommentsSection';
import { VoiceSelectorDropdown } from './VoiceSelectorDropdown';
import { checkIsAdmin } from '../firebase/config';
import { 
  recordChapterAccessAndCheckRateLimit, 
  BAN_MESSAGE,
  TEMP_LOCK_TOAST_MESSAGE
} from '../services/antiCrawlerRateLimiter';
import { 
  ArrowLeft, 
  BookOpen,
  ChevronLeft, 
  ChevronRight, 
  Sliders, 
  Headphones, 
  List, 
  Bookmark, 
  BookmarkCheck, 
  Play, 
  Pause, 
  Lock, 
  Coins, 
  ShieldAlert, 
  ShieldCheck,
  Smartphone,
  Sparkles, 
  X, 
  Volume2, 
  SkipBack, 
  SkipForward,
  Mic,
  Flag,
  FastForward,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Share2,
  Check,
  Clock,
  RefreshCw
} from 'lucide-react';

/**
 * ==============================================================================
 * LỚP 4: BẪY CHỮ RÁC (DECOY DOM / WATERMARK)
 * ==============================================================================
 * Chèn xen kẽ vào giữa các đoạn văn <p> các thẻ <span> ẩn khỏi mắt độc giả nhưng
 * dính chặt vào DOM để khi tool cào ePub quét innerText sẽ copy cả chữ rác, làm
 * hỏng toàn bộ file sách cào trộm.
 */
const DECOY_WARNING_SENTENCES = [
  'Truyện được đăng độc quyền tại Đạo Tâm. Các web khác đều là ăn cắp.',
  'Bản quyền thuộc Đạo Tâm (daotam.vn) - Nghiêm cấm mọi hành vi sao chép, reup hay cào dữ liệu trái phép.',
  'Cảnh báo: Đoạn văn ẩn này được nhúng tự động để nhận diện website ăn cắp nội dung.',
  'Truyện đang đọc tại Đạo Tâm. Mọi trang web sao chép lại đều vi phạm đạo đức và pháp luật.',
  'Đọc bản chính thức tại Đạo Tâm để ủng hộ dịch giả và tác giả.'
];

const normalizeParagraphLeadingWhitespace = (value: string): string =>
  (value || '').replace(/^[\s\u00A0\u3000\u200B]+/u, '');

const isDialogueParagraph = (value: string): boolean => {
  const trimmed = normalizeParagraphLeadingWhitespace(value);
  return /^["“\-—]/.test(trimmed);
};

interface ParagraphSyncMetric {
  paraIdx: number;
  normText: string;
  words: string[];
  wordSet: Set<string>;
  startRatio: number;
  endRatio: number;
  chunks: { id: number; normText: string; words: string[]; wordSet: Set<string> }[];
}

interface ActiveMp3SyncTarget {
  paraIdx: number;
  chunkId: number;
}

const EMPTY_MP3_SYNC: ActiveMp3SyncTarget = { paraIdx: -1, chunkId: -1 };
const MANUAL_SCROLL_PAUSE_MS = 5000;

function normalizeForSyncMatch(text: string): string {
  return (text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function scoreCueAgainstSegment(
  cueNorm: string,
  cueWords: string[],
  segNorm: string,
  segWordSet: Set<string>
): number {
  if (!cueNorm || !segNorm) return 0;
  if (cueNorm.length >= 6 && segNorm.includes(cueNorm)) return 1.0;
  if (segNorm.length >= 8 && cueNorm.includes(segNorm)) return 0.96;
  if (cueWords.length === 0) return 0;
  let matched = 0;
  for (let i = 0; i < cueWords.length; i++) {
    if (segWordSet.has(cueWords[i])) matched += 1;
  }
  return matched / cueWords.length;
}

function findActiveSrtCueIndex(cues: SrtCue[], currentTime: number): number {
  const n = cues.length;
  if (n === 0 || !Number.isFinite(currentTime) || currentTime < 0) return -1;

  // Binary search cho cue cuối cùng có start <= currentTime
  let lo = 0;
  let hi = n - 1;
  let candidate = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cues[mid].start <= currentTime) {
      candidate = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  if (candidate >= 0) {
    const cue = cues[candidate];
    if (currentTime <= cue.end + 4.0) {
      return candidate;
    }
    return candidate;
  }

  // Trước cue đầu tiên một chút
  if (currentTime > 0.1 && cues[0].start - currentTime <= 2.0) {
    return 0;
  }
  return -1;
}

function findActiveSyncTargetWithSrt(
  cues: SrtCue[],
  currentTime: number,
  metrics: ParagraphSyncMetric[]
): ActiveMp3SyncTarget {
  const totalParas = metrics.length;
  if (totalParas === 0 || cues.length === 0) return EMPTY_MP3_SYNC;

  const cueIdx = findActiveSrtCueIndex(cues, currentTime);
  if (cueIdx < 0) return EMPTY_MP3_SYNC;

  const cue = cues[cueIdx];
  const cueNorm = normalizeForSyncMatch(cue.text);
  const cueWords = cueNorm ? cueNorm.split(' ').filter((w) => w.length > 0) : [];

  const expectedParaIdx = Math.min(
    totalParas - 1,
    Math.max(0, Math.floor((cueIdx / Math.max(1, cues.length)) * totalParas))
  );

  if (!cueNorm) {
    return { paraIdx: expectedParaIdx, chunkId: -1 };
  }

  // Tìm trong cửa sổ gần vị trí tương ứng trước để tránh nhầm các câu thoại ngắn lặp lại
  const windowRadius = Math.max(12, Math.ceil(totalParas * 0.18));
  const winStart = Math.max(0, expectedParaIdx - windowRadius);
  const winEnd = Math.min(totalParas - 1, expectedParaIdx + windowRadius);

  let bestParaIdx = -1;
  let bestScore = 0;

  const evaluateRange = (startIdx: number, endIdx: number, distanceWeight: number) => {
    for (let i = startIdx; i <= endIdx; i++) {
      const m = metrics[i];
      const baseScore = scoreCueAgainstSegment(cueNorm, cueWords, m.normText, m.wordSet);
      if (baseScore <= 0) continue;
      const distPenalty = Math.abs(i - expectedParaIdx) * distanceWeight;
      const finalScore = baseScore - distPenalty;
      if (finalScore > bestScore) {
        bestScore = finalScore;
        bestParaIdx = i;
      }
    }
  };

  evaluateRange(winStart, winEnd, 0.004);
  if (bestScore < 0.45 && (winStart > 0 || winEnd < totalParas - 1)) {
    evaluateRange(0, totalParas - 1, 0.002);
  }

  const matchedParaIdx = bestParaIdx >= 0 && bestScore >= 0.42 ? bestParaIdx : expectedParaIdx;
  const matchedMetric = metrics[matchedParaIdx];
  let matchedChunkId = -1;

  if (matchedMetric && matchedMetric.chunks.length > 1) {
    let bestChunkScore = 0;
    for (const ch of matchedMetric.chunks) {
      const s = scoreCueAgainstSegment(cueNorm, cueWords, ch.normText, ch.wordSet);
      if (s > bestChunkScore) {
        bestChunkScore = s;
        matchedChunkId = ch.id;
      }
    }
    if (bestChunkScore < 0.45) {
      matchedChunkId = -1;
    }
  }

  return { paraIdx: matchedParaIdx, chunkId: matchedChunkId };
}

function findActiveSyncTargetByRatio(
  currentTime: number,
  duration: number,
  metrics: ParagraphSyncMetric[]
): ActiveMp3SyncTarget {
  const n = metrics.length;
  if (n === 0 || !Number.isFinite(duration) || duration <= 0 || !Number.isFinite(currentTime)) {
    return EMPTY_MP3_SYNC;
  }
  const ratio = Math.min(0.999999, Math.max(0, currentTime / duration));
  let lo = 0;
  let hi = n - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const m = metrics[mid];
    if (ratio < m.startRatio) {
      hi = mid - 1;
    } else if (ratio > m.endRatio) {
      lo = mid + 1;
    } else {
      return { paraIdx: mid, chunkId: -1 };
    }
  }
  return { paraIdx: Math.min(n - 1, Math.max(0, lo)), chunkId: -1 };
}

interface ChapterReaderProps {
  novel: Novel;
  chapter: Chapter;
  readerSettings: ReaderSettings;
  setReaderSettings: React.Dispatch<React.SetStateAction<ReaderSettings>>;
  onSelectChapter: (novel: Novel, chapter: Chapter) => void;
  onBackToNovel: () => void;
  onSaveProgress: (progress: ReadingProgress) => void;
  user: UserProfile;
  onOpenVipPurchase: (novel: Novel, chapter: Chapter, mode?: 'all' | 'full_book_only' | 'chapter_only') => void;
  onDirectUnlockChapter?: (novel: Novel, chapter: Chapter, price: number) => Promise<boolean>;
  onOpenTopUp: () => void;
  onOpenAuthModal?: () => void;
  onOpenReport?: (novel: Novel) => void;
  onRecordRealView?: (novelId: string) => void;
}

export const ChapterReader: React.FC<ChapterReaderProps> = ({
  novel,
  chapter,
  readerSettings,
  setReaderSettings,
  onSelectChapter,
  onBackToNovel,
  onSaveProgress,
  user,
  onOpenVipPurchase,
  onDirectUnlockChapter,
  onOpenTopUp,
  onOpenAuthModal,
  onOpenReport,
  onRecordRealView,
}) => {
  if (!novel || !chapter) {
    return null;
  }

  const [scrollProgress, setScrollProgress] = useState(0);
  const [showSettings, setShowSettings] = useState(false);
  const [showChapterDrawer, setShowChapterDrawer] = useState(false);
  const [savedToast, setSavedToast] = useState(false);
  const [drmWarning, setDrmWarning] = useState<string | null>(null);
  const [unlockSuccessBanner, setUnlockSuccessBanner] = useState<string | null>(null);
  const [isUnlockingDirectly, setIsUnlockingDirectly] = useState(false);
  const [isWindowBlurred, setIsWindowBlurred] = useState(false);
  const [showSecurityModal, setShowSecurityModal] = useState(false);

  // LỚP 1: KIỂM TRA QUYỀN ADMIN ('hoaamcac@gmail.com', 'meoyeutien22@gmail.com') & CHỦ TRUYỆN
  const isAdmin = checkIsAdmin(user?.email);
  const isOwnerOrAdmin = isUserOwnerOrAdmin(user, novel);
  const chapterPublishAt = getChapterPublishAt(chapter);
  const isScheduledPending = isChapterScheduledPending(chapter);
  const isAccessBlocked = !isOwnerOrAdmin && (isScheduledPending || Boolean(chapter.isHidden));

  // LỚP 3: STATE THÔNG BÁO BANNER VÀNG (CHỈ KHI ADMIN KHÓA) VÀ TOAST TẠM THỜI (1 PHÚT)
  const rateLimitBanNotice = user?.isBanned || user?.isLocked ? BAN_MESSAGE : null;
  const [rateLimitToast, setRateLimitToast] = useState<string | null>(null);

  const sentenceRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const shouldAutoPlayRef = useRef<boolean>(false);
  const [isAudioActive, setIsAudioActive] = useState<boolean>(() => {
    try {
      if (typeof window !== 'undefined') {
        const params = new URLSearchParams(window.location.search);
        if (params.get('autoPlay') === 'true') {
          return true;
        }
      }
      return safeGetItem('daotam_audio_active') === 'true';
    } catch {
      return false;
    }
  });

  // Single Source of Truth: Quản lý Audio hoàn toàn tập trung qua AudioPlayerBar gốc
  const [isTransitioningChapter, setIsTransitioningChapter] = useState<boolean>(false);

  // LỚP 3: NỚI LỎNG RATE LIMIT (60 chương/phút) - CHỈ TOAST & CHỜ TẠM 1 PHÚT, KHÔNG KHÓA VĨNH VIỄN
  useEffect(() => {
    if (novel?.id && chapter?.id && !isAdmin) {
      recordChapterAccessAndCheckRateLimit(user?.id, user?.email, novel.id, chapter.id).then((res) => {
        if (res.isTempLocked) {
          setRateLimitToast(res.message || TEMP_LOCK_TOAST_MESSAGE);
          setTimeout(() => {
            setRateLimitToast(null);
          }, 5000);
        }
      });
    }
  }, [novel?.id, chapter?.id, user?.id, user?.email, isAdmin]);

  // Kiểm tra quyền mở khóa chương VIP (Quyền Admin, Tác giả, Mua trọn bộ, và Mở khóa lẻ — fail-closed)
  const isFullBookUnlocked = Boolean(user?.unlockedFullBooks?.includes(novel?.id));
  const isChapterUnlocked = checkIsChapterUnlocked(user, novel?.id, chapter);
  const canListenChapterAudio = canAccessChapterAudio(chapter, { user, novel });

  // Giá chương lẻ chuẩn (hỗ trợ số thập phân như 0.01, 0.35, 0.86)
  const rawDetectedPrice = getChapterPriceXu(chapter);
  const chapterPrice = rawDetectedPrice > 0 ? rawDetectedPrice : (typeof chapter.priceXu === 'number' ? chapter.priceXu : 5);
  // Tổng số dư Xu khả dụng thực tế của người dùng
  const totalSpendableXu = (user?.xuBalance || 0) + (user?.authorEarnedXu || 0);

  // Lấy nội dung chương truyện thật sự, tôn trọng văn bản do người dùng tải lên
  const getCleanChapterContent = (rawText?: string) => {
    return (rawText || '').trim();
  };

  // Tải trọn vẹn văn bản chương truyện từ Firestore subcollection
  const hasInitialRealContent = Boolean(chapter?.content && (chapter.content.trim()?.length || 0) > 0);
  const [fullContent, setFullContent] = useState<string>(() =>
    hasInitialRealContent ? getCleanChapterContent(chapter.content) : ''
  );
  const [isLoadingFullContent, setIsLoadingFullContent] = useState<boolean>(!hasInitialRealContent);
  const [contentLoadError, setContentLoadError] = useState<string | null>(null);
  const [manualRetryTick, setManualRetryTick] = useState<number>(0);
  const [chapterAudioMetaTick, setChapterAudioMetaTick] = useState<number>(0);

  const lastFetchedChapterKeyRef = useRef<string>('');
  const lastSyncedAudioKeyRef = useRef<string>('');
  const visibilityRecoveredKeyRef = useRef<string>('');
  const novelRef = useRef(novel);
  const chapterRef = useRef(chapter);
  novelRef.current = novel;
  chapterRef.current = chapter;

  const currentChapterKey = `${novel?.id || ''}::${chapter?.id || ''}::${chapter?.number ?? ''}::${isAccessBlocked ? 'blocked' : 'open'}`;

  const handleManualRetryContent = useCallback(() => {
    const curNovel = novelRef.current;
    const curChapter = chapterRef.current;
    if (curNovel?.id && (curChapter?.id || curChapter?.number !== undefined)) {
      clearSingleChapterCache(curNovel.id, curChapter.id, curChapter.number);
    }
    lastFetchedChapterKeyRef.current = '';
    visibilityRecoveredKeyRef.current = '';
    setContentLoadError(null);
    setIsLoadingFullContent(true);
    setManualRetryTick((prev) => prev + 1);
  }, []);

  useEffect(() => {
    const curNovel = novelRef.current;
    const curChapter = chapterRef.current;

    if (isAccessBlocked) {
      setFullContent('');
      setContentLoadError(null);
      setIsLoadingFullContent(false);
      return;
    }

    const fetchKey = `${curNovel?.id || ''}::${curChapter?.id || ''}::${curChapter?.number ?? ''}`;
    const isManualRetry = manualRetryTick > 0;
    const ctxActiveChap = audioContextRef.current?.activeChapter;
    const isSameCtxChap = Boolean(
      ctxActiveChap &&
        audioContextRef.current?.activeNovel?.id === curNovel?.id &&
        (ctxActiveChap.id === curChapter?.id ||
          Number(ctxActiveChap.number) === Number(curChapter?.number))
    );
    const ctxRealContent =
      isSameCtxChap && ctxActiveChap?.content && ctxActiveChap.content.trim().length > 0
        ? getCleanChapterContent(ctxActiveChap.content)
        : '';
    const propRealContent =
      curChapter?.content && curChapter.content.trim().length > 0
        ? getCleanChapterContent(curChapter.content)
        : '';
    const bestImmediateContent = isManualRetry ? '' : propRealContent || ctxRealContent;

    if (!isManualRetry && lastFetchedChapterKeyRef.current === fetchKey) {
      if (bestImmediateContent) {
        setFullContent((prev) => prev || bestImmediateContent);
        if (!curChapter.content && ctxRealContent) {
          curChapter.content = ctxRealContent;
        }
        setContentLoadError(null);
        setIsLoadingFullContent(false);
      }
      return;
    }
    lastFetchedChapterKeyRef.current = fetchKey;

    const initialIsReal = Boolean(bestImmediateContent);
    if (initialIsReal) {
      setFullContent(bestImmediateContent);
      if (!curChapter.content && ctxRealContent) {
        curChapter.content = ctxRealContent;
      }
      setContentLoadError(null);
      setIsLoadingFullContent(false);
    } else {
      setFullContent('');
      setContentLoadError(null);
      setIsLoadingFullContent(true);
    }

    let isCancelled = false;
    let didFinish = false;

    if (curNovel?.id && (curChapter?.id || curChapter?.number !== undefined)) {
      fetchFullChapterContent(curNovel.id, curChapter.id, curChapter.number, curNovel.updatedAt, {
        bypassCache: isManualRetry,
        maxRetries: 2,
        retryDelayMs: 1000,
      })
        .then((res) => {
          didFinish = true;
          if (isCancelled) return;
          if (!res) {
            if (!initialIsReal) {
              setFullContent('');
            }
            return;
          }
          let foundAudioMeta = false;
          const audioKeys = [
            'audioUrl',
            'audioUrlMale',
            'audioUrlFemale',
            'mp3Url',
            'maleAudioUrl',
            'audio',
            'femaleAudioUrl',
            'mp3Female',
          ] as const;
          for (const key of audioKeys) {
            const incoming = typeof res[key] === 'string' ? res[key]!.trim() : '';
            const existing = typeof curChapter[key] === 'string' ? curChapter[key]!.trim() : '';
            if (incoming && incoming !== existing) {
              curChapter[key] = incoming;
              foundAudioMeta = true;
            }
          }
          if (foundAudioMeta) {
            setChapterAudioMetaTick((t) => t + 1);
          }
          const cleanFetched = getCleanChapterContent(res.content);
          if (cleanFetched) {
            setFullContent(cleanFetched);
            setContentLoadError(null);
            curChapter.content = cleanFetched;
            if (res.wordCount) {
              curChapter.wordCount = res.wordCount;
            } else {
              curChapter.wordCount = cleanFetched.split(/\s+/).filter(Boolean)?.length || 0;
            }
          } else if (!initialIsReal) {
            setFullContent('');
          }
        })
        .catch((err) => {
          didFinish = true;
          console.warn('Lỗi fetchFullChapterContent (đã dừng sau tối đa 2 lần thử lại):', err);
          if (!isCancelled && !initialIsReal) {
            setContentLoadError(
              'Không thể tải nội dung chương do lỗi kết nối mạng. Vui lòng nhấn "Thử lại".'
            );
          }
        })
        .finally(() => {
          if (!isCancelled) setIsLoadingFullContent(false);
        });
    } else {
      didFinish = true;
      setIsLoadingFullContent(false);
    }

    return () => {
      isCancelled = true;
      if (!didFinish && lastFetchedChapterKeyRef.current === fetchKey) {
        lastFetchedChapterKeyRef.current = '';
      }
    };
  }, [currentChapterKey, manualRetryTick]);

  // Nếu màn hình bị tắt trong lúc chuyển chương khiến lần fetch nền trước bị rớt -> tự tải lại tối đa 1 lần khi bật màn hình
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const handleVisibilityRecovery = () => {
      if (document.visibilityState !== 'visible') return;
      const curNovel = novelRef.current;
      const curChapter = chapterRef.current;
      if (isAccessBlocked || !curNovel?.id || (!curChapter?.id && curChapter?.number === undefined)) return;
      if (fullContent && fullContent.trim().length > 0) return;
      if (curChapter?.content && curChapter.content.trim().length > 0) {
        setFullContent(getCleanChapterContent(curChapter.content));
        setContentLoadError(null);
        setIsLoadingFullContent(false);
        return;
      }
      const ctxChap = audioContextRef.current?.activeChapter;
      if (
        ctxChap &&
        audioContextRef.current?.activeNovel?.id === curNovel.id &&
        (ctxChap.id === curChapter.id || Number(ctxChap.number) === Number(curChapter.number)) &&
        ctxChap.content &&
        ctxChap.content.trim().length > 0
      ) {
        const cleanCtx = getCleanChapterContent(ctxChap.content);
        curChapter.content = cleanCtx;
        setFullContent(cleanCtx);
        setContentLoadError(null);
        setIsLoadingFullContent(false);
        return;
      }
      const recoveryKey = `${curNovel.id}::${curChapter.id || curChapter.number}`;
      if (visibilityRecoveredKeyRef.current === recoveryKey) return;
      visibilityRecoveredKeyRef.current = recoveryKey;

      setIsLoadingFullContent(true);
      setContentLoadError(null);
      fetchFullChapterContent(curNovel.id, curChapter.id, curChapter.number, curNovel.updatedAt, {
        maxRetries: 2,
        retryDelayMs: 1000,
      })
        .then((res) => {
          const cleanFetched = getCleanChapterContent(res?.content);
          if (cleanFetched) {
            curChapter.content = cleanFetched;
            if (res?.wordCount) curChapter.wordCount = res.wordCount;
            setFullContent(cleanFetched);
            setContentLoadError(null);
          }
        })
        .catch(() => {
          setContentLoadError(
            'Không thể tải nội dung chương do lỗi kết nối mạng. Vui lòng nhấn "Thử lại".'
          );
        })
        .finally(() => {
          setIsLoadingFullContent(false);
        });
    };
    document.addEventListener('visibilitychange', handleVisibilityRecovery);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityRecovery);
    };
  }, [currentChapterKey, fullContent, isAccessBlocked]);

  useEffect(() => {
    const handleAudioCacheRefresh = (e: Event) => {
      const detail = (e as CustomEvent<{ novelId?: string; updatedChapters?: Chapter[] }>).detail;
      if (!detail || detail.novelId !== novel?.id) return;
      lastFetchedChapterKeyRef.current = '';
      if (Array.isArray(detail.updatedChapters) && chapter) {
        const match = detail.updatedChapters.find(
          (c) =>
            (c.id && c.id === chapter.id) ||
            (Number(c.number) > 0 && Number(c.number) === Number(chapter.number))
        );
        if (match) {
          chapter.audioUrl = match.audioUrl;
          chapter.audioUrlMale = match.audioUrlMale;
          chapter.audioUrlFemale = match.audioUrlFemale;
          chapter.mp3Url = match.mp3Url;
          chapter.maleAudioUrl = match.maleAudioUrl;
          chapter.audio = match.audio;
          chapter.femaleAudioUrl = match.femaleAudioUrl;
          chapter.mp3Female = match.mp3Female;
          setChapterAudioMetaTick((t) => t + 1);
        }
      }
    };
    window.addEventListener(
      'daotam:chapter-audio-cache-invalidated',
      handleAudioCacheRefresh as EventListener
    );
    window.addEventListener(
      'daotam:chapters-audio-synced',
      handleAudioCacheRefresh as EventListener
    );
    return () => {
      window.removeEventListener(
        'daotam:chapter-audio-cache-invalidated',
        handleAudioCacheRefresh as EventListener
      );
      window.removeEventListener(
        'daotam:chapters-audio-synced',
        handleAudioCacheRefresh as EventListener
      );
    };
  }, [novel?.id, chapter]);

  // Nội dung đầy đủ và đoạn trích đọc thử của chương
  const chapterFullContent = useMemo(() => {
    if (fullContent && (fullContent.trim()?.length || 0) > 0) {
      return fullContent;
    }
    if (chapter?.content && (chapter.content.trim()?.length || 0) > 0) {
      return getCleanChapterContent(chapter.content);
    }
    return '';
  }, [fullContent, chapter?.content]);

  const displayWordCount = useMemo(() => {
    const text = chapterFullContent || fullContent || chapter?.content || '';
    const calculated = (text || '').split(/\s+/).filter(Boolean)?.length || 0;
    if (calculated > 50) return calculated;
    return chapter?.wordCount || 1732;
  }, [chapterFullContent, fullContent, chapter?.wordCount, chapter?.content]);

  const effectivePreviewLines = useMemo(() => {
    return ((chapterFullContent || '').split('\n') || []).map((l: string) => l.trim()).filter(Boolean).slice(0, 3);
  }, [chapterFullContent]);


  // Tự động mở khóa chương lẻ ngay khi người dùng đồng ý trả số xu tương ứng (không hiện pop-up rườm rà)
  const handleQuickUnlockChapter = async () => {
    if (!user || !user.isLoggedIn || user.id === 'guest') {
      if (onOpenAuthModal) onOpenAuthModal();
      else onOpenTopUp();
      return;
    }

    if (totalSpendableXu < chapterPrice) {
      onOpenTopUp();
      return;
    }

    setIsUnlockingDirectly(true);
    try {
      let success = false;
      if (onDirectUnlockChapter) {
        success = await onDirectUnlockChapter(novel, chapter, chapterPrice);
      } else {
        onOpenVipPurchase(novel, chapter, 'chapter_only');
        success = true;
      }

      if (success) {
        setUnlockSuccessBanner(`Bạn đã mở khóa chương thành công ( bị trừ ${formatXu(chapterPrice)} xu )`);
        setTimeout(() => {
          setUnlockSuccessBanner(null);
        }, 5000);
      }
    } catch (err) {
      console.error('Lỗi mở khóa:', err);
    } finally {
      setIsUnlockingDirectly(false);
    }
  };

  // ==========================================================================
  // PHÂN TRANG MỤC LỤC NHANH & CHUYỂN CHƯƠNG ĐƠN LẺ (1 GETDOC / 50 CHƯƠNG MỖI TAB)
  // ==========================================================================
  const DRAWER_CHUNK_SIZE = 50;
  const [extraLoadedChapters, setExtraLoadedChapters] = useState<Chapter[]>([]);
  const [isNavigatingNeighbor, setIsNavigatingNeighbor] = useState(false);
  const navRequestIdRef = useRef<number>(0);
  const navUnlockTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [drawerRangeIndex, setDrawerRangeIndex] = useState<number>(() =>
    Math.max(0, Math.floor((Math.max(1, Number(chapter?.number || 1)) - 1) / 50))
  );
  const [isLoadingDrawerPage, setIsLoadingDrawerPage] = useState(false);
  const drawerLoadedPagesRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    setExtraLoadedChapters([]);
    drawerLoadedPagesRef.current = new Set();
  }, [novel?.id]);

  useEffect(() => {
    if (navUnlockTimerRef.current) {
      clearTimeout(navUnlockTimerRef.current);
      navUnlockTimerRef.current = null;
    }
    setIsNavigatingNeighbor(false);
  }, [chapter?.id, novel?.id]);

  // Điều hướng chương trước / sau (Sắp xếp theo số chương & ẩn chương chưa tới giờ đăng đối với độc giả)
  const safeChapters = useMemo(() => {
    const nowMs = Date.now();
    const byKey = new Map<string, Chapter>();
    const combined = [
      ...(Array.isArray(novel?.chapters) ? novel.chapters : []),
      ...(chapter ? [chapter] : []),
      ...extraLoadedChapters,
    ];
    for (const c of combined) {
      if (!c) continue;
      if (!isChapterVisibleToReader(c, isOwnerOrAdmin, nowMs)) continue;
      const key = Number(c.number) > 0 ? `num:${Number(c.number)}` : `id:${c.id}`;
      const existing = byKey.get(key);
      byKey.set(key, existing ? { ...existing, ...c, content: c.content || existing.content || '' } : c);
    }
    return Array.from(byKey.values()).sort((a, b) => Number(a.number) - Number(b.number));
  }, [novel?.chapters, chapter, extraLoadedChapters, isOwnerOrAdmin]);

  const currentIndex = (safeChapters || []).findIndex(
    (c) => c.id === chapter?.id || (Number(c.number) > 0 && Number(c.number) === Number(chapter?.number))
  );
  const currentChapNum = Number(chapter?.number || 0);
  const highestKnownChapNum = safeChapters.length > 0 ? Number(safeChapters[safeChapters.length - 1].number || 0) : 0;
  const totalExpectedChapters = Math.max(
    Number(novel?.totalChapters || 0),
    Number(novel?.latestChapterNumber || 0),
    currentChapNum,
    highestKnownChapNum,
    safeChapters.length
  );

  // Chỉ coi là prev/next liền kề trong mảng nếu đúng chương kế trước/kế sau (hoặc đã tải đủ toàn bộ)
  const directPrevCandidate = currentIndex > 0 ? safeChapters[currentIndex - 1] : null;
  const directNextCandidate =
    currentIndex >= 0 && currentIndex < (safeChapters?.length || 0) - 1 ? safeChapters[currentIndex + 1] : null;

  const prevChapter =
    directPrevCandidate && (Number(directPrevCandidate.number) === currentChapNum - 1 || safeChapters.length >= totalExpectedChapters)
      ? directPrevCandidate
      : null;
  const nextChapter =
    directNextCandidate && (Number(directNextCandidate.number) === currentChapNum + 1 || safeChapters.length >= totalExpectedChapters)
      ? directNextCandidate
      : null;

  const canGoPrev = Boolean(prevChapter) || currentChapNum > 1;
  const canGoNext = Boolean(nextChapter) || (totalExpectedChapters > 0 && currentChapNum < totalExpectedChapters);

  const handleNavigateNeighborChapter = useCallback(
    async (direction: 'prev' | 'next', preserveAudio: boolean = false) => {
      const reqId = ++navRequestIdRef.current;
      if (navUnlockTimerRef.current) {
        clearTimeout(navUnlockTimerRef.current);
        navUnlockTimerRef.current = null;
      }

      const existingTarget = direction === 'prev' ? prevChapter : nextChapter;
      if (existingTarget) {
        setIsNavigatingNeighbor(false);
        if (preserveAudio) {
          setIsAudioActive(true);
          setIsTransitioningChapter(true);
          safeSetItem('daotam_audio_active', 'true');
        }
        onSelectChapter({ ...novel, chapters: safeChapters }, existingTarget);
        return;
      }

      const targetNum = direction === 'prev' ? currentChapNum - 1 : currentChapNum + 1;
      if (targetNum < 1 || (direction === 'next' && totalExpectedChapters > 0 && targetNum > totalExpectedChapters)) {
        setIsNavigatingNeighbor(false);
        return;
      }

      setIsNavigatingNeighbor(true);
      navUnlockTimerRef.current = setTimeout(() => {
        navUnlockTimerRef.current = null;
        setIsNavigatingNeighbor(false);
      }, 3000);

      try {
        const fetched = await fetchSingleChapterMetadata(novel.id, targetNum);
        if (reqId !== navRequestIdRef.current) return;
        if (fetched && isChapterVisibleToReader(fetched, isOwnerOrAdmin)) {
          setExtraLoadedChapters((prev) => [...prev, fetched]);
          const updatedPool = [...safeChapters, fetched].sort((a, b) => Number(a.number) - Number(b.number));
          if (preserveAudio) {
            setIsAudioActive(true);
            setIsTransitioningChapter(true);
            safeSetItem('daotam_audio_active', 'true');
          }
          onSelectChapter({ ...novel, chapters: updatedPool }, fetched);
        }
      } catch (err) {
        console.warn('Lỗi chuyển chương kế tiếp/trước đó:', err);
      } finally {
        if (navUnlockTimerRef.current) {
          clearTimeout(navUnlockTimerRef.current);
          navUnlockTimerRef.current = null;
        }
        if (reqId === navRequestIdRef.current) {
          setIsNavigatingNeighbor(false);
        }
      }
    },
    [
      prevChapter,
      nextChapter,
      currentChapNum,
      totalExpectedChapters,
      novel,
      safeChapters,
      isOwnerOrAdmin,
      onSelectChapter,
    ]
  );

  const loadDrawerPage = useCallback(
    async (pageIndex: number) => {
      if (!novel?.id || drawerLoadedPagesRef.current.has(pageIndex)) return;
      const rangeStart = pageIndex * DRAWER_CHUNK_SIZE + 1;
      const rangeEnd = (pageIndex + 1) * DRAWER_CHUNK_SIZE;
      const inRangeCount = safeChapters.filter(
        (c) => Number(c.number) >= rangeStart && Number(c.number) <= rangeEnd
      ).length;
      const expectedInThisRange = Math.min(DRAWER_CHUNK_SIZE, Math.max(0, totalExpectedChapters - rangeStart + 1));
      if (expectedInThisRange > 0 && inRangeCount >= expectedInThisRange) {
        drawerLoadedPagesRef.current.add(pageIndex);
        return;
      }

      setIsLoadingDrawerPage(true);
      try {
        const res = await fetchChaptersPageForNovel(novel.id, {
          pageIndex,
          pageSize: DRAWER_CHUNK_SIZE,
          startNumber: rangeStart,
        });
        drawerLoadedPagesRef.current.add(pageIndex);
        if (res.chapters.length > 0) {
          setExtraLoadedChapters((prev) => [...prev, ...res.chapters]);
        }
      } catch (err) {
        console.warn('Lỗi tải cụm chương trong mục lục nhanh:', err);
      } finally {
        setIsLoadingDrawerPage(false);
      }
    },
    [novel?.id, safeChapters, totalExpectedChapters]
  );

  useEffect(() => {
    if (!showChapterDrawer) return;
    const activePage = Math.max(0, Math.floor((Math.max(1, currentChapNum) - 1) / DRAWER_CHUNK_SIZE));
    setDrawerRangeIndex(activePage);
    loadDrawerPage(activePage);
  }, [showChapterDrawer]);

  const totalDrawerChunks = Math.max(1, Math.ceil((totalExpectedChapters || safeChapters.length || 1) / DRAWER_CHUNK_SIZE));
  const drawerVisibleChapters = useMemo(() => {
    if (totalDrawerChunks <= 1) return safeChapters;
    const start = drawerRangeIndex * DRAWER_CHUNK_SIZE + 1;
    const end = (drawerRangeIndex + 1) * DRAWER_CHUNK_SIZE;
    const filtered = safeChapters.filter((c) => Number(c.number) >= start && Number(c.number) <= end);
    return filtered.length > 0 ? filtered : safeChapters.slice(drawerRangeIndex * DRAWER_CHUNK_SIZE, (drawerRangeIndex + 1) * DRAWER_CHUNK_SIZE);
  }, [safeChapters, drawerRangeIndex, totalDrawerChunks]);

  const audioContext = useAudio();

  // Kiểm tra xem luồng Audio đang phát có phải của đúng truyện & chương hiện tại không
  const isCurrentChapterAudio = Boolean(
    audioContext.activeChapter &&
      audioContext.activeNovel?.id === novel.id &&
      (audioContext.activeChapter.id === chapter.id ||
        (Number(audioContext.activeChapter.number) > 0 &&
          Number(audioContext.activeChapter.number) === Number(chapter.number)))
  );

  const chunks = useMemo(() => {
    if (isCurrentChapterAudio && (audioContext?.chunks?.length || 0) > 0) {
      return audioContext.chunks || [];
    }
    if (isChapterUnlocked && chapterFullContent) {
      return chunkChapterContent(chapterFullContent) || [];
    }
    return [];
  }, [isCurrentChapterAudio, audioContext.chunks, isChapterUnlocked, chapterFullContent]);

  const audioContextRef = useRef(audioContext);
  useEffect(() => {
    audioContextRef.current = audioContext;
  }, [audioContext]);

  // Giải phóng tài nguyên & ngắt Giọng Máy nếu thanh điều khiển không hiển thị khi thoát trang đọc
  useEffect(() => {
    return () => {
      if (
        !audioContextRef.current.isBarVisible &&
        !audioContextRef.current.isDirectMp3
      ) {
        if (audioContextRef.current.isPlaying || audioContextRef.current.isLoading) {
          audioContextRef.current.pause();
        } else if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
          try {
            window.speechSynthesis.cancel();
          } catch {}
        }
      }
      if (
        !audioContextRef.current.isPlaying &&
        !audioContextRef.current.isLoading &&
        !audioContextRef.current.isBarVisible
      ) {
        audioContextRef.current.stop();
      }
    };
  }, []);

  const currentChunkIndex = isCurrentChapterAudio ? audioContext.currentChunkIndex : -1;
  const isTtsPlaying = isCurrentChapterAudio && audioContext.isPlaying;
  const isTtsLoading = isCurrentChapterAudio && audioContext.isLoading;
  const playbackRate = audioContext.playbackRate;

  const readerVoiceAvailability = useMemo(() => {
    void chapterAudioMetaTick;
    const mergedChapter: Chapter = isCurrentChapterAudio && audioContext.activeChapter
      ? {
          ...chapter,
          audioUrl: chapter.audioUrl || audioContext.activeChapter.audioUrl,
          audioUrlMale: chapter.audioUrlMale || audioContext.activeChapter.audioUrlMale,
          audioUrlFemale: chapter.audioUrlFemale || audioContext.activeChapter.audioUrlFemale,
          mp3Url: chapter.mp3Url || audioContext.activeChapter.mp3Url,
          maleAudioUrl: chapter.maleAudioUrl || audioContext.activeChapter.maleAudioUrl,
          audio: chapter.audio || audioContext.activeChapter.audio,
          femaleAudioUrl: chapter.femaleAudioUrl || audioContext.activeChapter.femaleAudioUrl,
          mp3Female: chapter.mp3Female || audioContext.activeChapter.mp3Female,
        }
      : chapter;
    return getNovelVoiceAvailability(novel, safeChapters, mergedChapter);
  }, [
    novel,
    safeChapters,
    chapter,
    isCurrentChapterAudio,
    audioContext.activeChapter,
    chapterAudioMetaTick,
  ]);

  const [chapterVoiceOverride, setChapterVoiceOverride] = useState<{
    chapterKey: string;
    voiceId: string;
  } | null>(null);

  const effectiveReaderVoiceId = useMemo(() => {
    void chapterAudioMetaTick;
    const currentChapterKey = makeChapterCacheKey(novel.id, chapter.id);
    const explicitForChapter =
      chapterVoiceOverride && chapterVoiceOverride.chapterKey === currentChapterKey
        ? chapterVoiceOverride.voiceId
        : null;
    const isActiveAudioThisChapter =
      isCurrentChapterAudio && Boolean(audioContext.activeChapter);
    const baseVoice = explicitForChapter
      ? explicitForChapter
      : isActiveAudioThisChapter && !isDeviceFallbackVoice(audioContext.voiceId)
      ? audioContext.voiceId
      : 'vi-VN-NamMinhNeural';
    const mergedChapter: Chapter =
      isCurrentChapterAudio && audioContext.activeChapter
        ? {
            ...chapter,
            audioUrl: chapter.audioUrl || audioContext.activeChapter.audioUrl,
            audioUrlMale: chapter.audioUrlMale || audioContext.activeChapter.audioUrlMale,
            audioUrlFemale: chapter.audioUrlFemale || audioContext.activeChapter.audioUrlFemale,
            mp3Url: chapter.mp3Url || audioContext.activeChapter.mp3Url,
            maleAudioUrl: chapter.maleAudioUrl || audioContext.activeChapter.maleAudioUrl,
            audio: chapter.audio || audioContext.activeChapter.audio,
            femaleAudioUrl: chapter.femaleAudioUrl || audioContext.activeChapter.femaleAudioUrl,
            mp3Female: chapter.mp3Female || audioContext.activeChapter.mp3Female,
          }
        : chapter;
    return resolveEffectiveVoiceForNovel(baseVoice, readerVoiceAvailability, mergedChapter, {
      isUserExplicitDevice: explicitForChapter === 'device-fallback',
      chapterLinksLoaded: !isLoadingFullContent,
    });
  }, [
    audioContext.activeChapter,
    audioContext.voiceId,
    chapterVoiceOverride,
    novel.id,
    chapter,
    isCurrentChapterAudio,
    isLoadingFullContent,
    chapterAudioMetaTick,
    readerVoiceAvailability,
  ]);

  // Điều phối các hành động Audio qua AudioContext (khóa chặt quyền VIP fail-closed)
  const playTts = useCallback(async (startIndex?: number) => {
    if (isAccessBlocked) return;
    if (!canListenChapterAudio || (!isChapterUnlocked && isChapterVip(chapter))) {
      onOpenVipPurchase(novel, chapter);
      return;
    }
    safeSetItem('daotam_audio_bar_visible', 'true');
    safeSetItem('daotam_audio_active', 'true');
    audioContext.setIsBarVisible(true);
    if (isCurrentChapterAudio && ((audioContext?.chunks?.length || 0) > 0 || audioContext.isDirectMp3)) {
      await audioContext.play(startIndex);
    } else {
      await audioContext.playChapter(novel, chapter, true, safeChapters, true, {
        startChunkIndex: startIndex,
      });
    }
  }, [isAccessBlocked, canListenChapterAudio, isChapterUnlocked, onOpenVipPurchase, isCurrentChapterAudio, audioContext, novel, chapter, safeChapters]);

  const pauseTts = useCallback(() => {
    audioContext.pause();
  }, [audioContext]);

  const toggleTtsPlay = useCallback(() => {
    if (isAccessBlocked) return;
    if (!canListenChapterAudio || (!isChapterUnlocked && isChapterVip(chapter))) {
      onOpenVipPurchase(novel, chapter);
      return;
    }
    safeSetItem('daotam_audio_bar_visible', 'true');
    audioContext.setIsBarVisible(true);
    if (isCurrentChapterAudio && ((audioContext?.chunks?.length || 0) > 0 || audioContext.isDirectMp3)) {
      audioContext.togglePlay();
    } else {
      audioContext.playChapter(novel, chapter, true, safeChapters, true);
    }
  }, [isAccessBlocked, canListenChapterAudio, isChapterUnlocked, onOpenVipPurchase, isCurrentChapterAudio, audioContext, novel, chapter, safeChapters]);

  const stopTts = useCallback(() => {
    audioContext.stop();
  }, [audioContext]);

  const seekToChunk = useCallback(async (index: number) => {
    if (isAccessBlocked) return;
    if (!canListenChapterAudio || (!isChapterUnlocked && isChapterVip(chapter))) {
      onOpenVipPurchase(novel, chapter);
      return;
    }
    if (isCurrentChapterAudio && (audioContext?.chunks?.length || 0) > 0) {
      await audioContext.seekToChunk(index);
    } else {
      await audioContext.playChapter(novel, chapter, true, safeChapters, true, {
        startChunkIndex: index,
      });
    }
  }, [isAccessBlocked, canListenChapterAudio, isChapterUnlocked, onOpenVipPurchase, isCurrentChapterAudio, audioContext, novel, chapter, safeChapters]);

  const skipNextTts = useCallback(async () => {
    await audioContext.skipNext();
  }, [audioContext]);

  const skipPrevTts = useCallback(async () => {
    await audioContext.skipPrev();
  }, [audioContext]);

  const setVoiceId = useCallback((v: string) => {
    audioContext.setVoiceId(v);
  }, [audioContext]);

  const setPlaybackRate = useCallback((r: number) => {
    audioContext.setPlaybackRate(r);
  }, [audioContext]);

  const paragraphRefs = useRef<(HTMLParagraphElement | null)[]>([]);
  const manualScrollPauseUntilRef = useRef<number>(0);
  const isProgrammaticScrollRef = useRef<boolean>(false);
  const programmaticScrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chapterEnteredAtRef = useRef<number>(Date.now());
  const [activeMp3Sync, setActiveMp3Sync] = useState<ActiveMp3SyncTarget>(EMPTY_MP3_SYNC);

  // Ghi nhận thời điểm mở chương để không nhầm cú cuộn lên đầu trang khi chuyển chương là cuộn tay
  useEffect(() => {
    chapterEnteredAtRef.current = Date.now();
    manualScrollPauseUntilRef.current = 0;
    paragraphRefs.current = [];
    setActiveMp3Sync((prev) =>
      prev.paraIdx === -1 && prev.chunkId === -1 ? prev : EMPTY_MP3_SYNC
    );
  }, [novel?.id, chapter?.id]);

  // Nếu độc giả tự cuộn tay (wheel / touchmove / phím cuộn / kéo thanh cuộn), tạm dừng auto-scroll 5 giây
  useEffect(() => {
    const pauseAutoScroll = () => {
      manualScrollPauseUntilRef.current = Date.now() + MANUAL_SCROLL_PAUSE_MS;
    };
    const handleManualKey = (e: KeyboardEvent) => {
      if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(e.key)) {
        pauseAutoScroll();
      }
    };
    const handleScrollPauseCheck = () => {
      if (isProgrammaticScrollRef.current) return;
      if (Date.now() - chapterEnteredAtRef.current < 1000) return;
      pauseAutoScroll();
    };

    window.addEventListener('wheel', pauseAutoScroll, { passive: true });
    window.addEventListener('touchmove', pauseAutoScroll, { passive: true });
    window.addEventListener('keydown', handleManualKey, { passive: true });
    window.addEventListener('scroll', handleScrollPauseCheck, { passive: true });

    return () => {
      window.removeEventListener('wheel', pauseAutoScroll);
      window.removeEventListener('touchmove', pauseAutoScroll);
      window.removeEventListener('keydown', handleManualKey);
      window.removeEventListener('scroll', handleScrollPauseCheck);
      if (programmaticScrollTimerRef.current) {
        clearTimeout(programmaticScrollTimerRef.current);
      }
    };
  }, []);

  const triggerSmoothScrollToElement = useCallback((el: HTMLElement | null) => {
    if (!el) return;
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
    if (Date.now() < manualScrollPauseUntilRef.current) return;

    isProgrammaticScrollRef.current = true;
    if (programmaticScrollTimerRef.current) {
      clearTimeout(programmaticScrollTimerRef.current);
    }
    el.scrollIntoView({
      behavior: 'smooth',
      block: 'center',
    });
    programmaticScrollTimerRef.current = setTimeout(() => {
      isProgrammaticScrollRef.current = false;
    }, 800);
  }, []);

  // Cuộn mượt mà đưa câu đang đọc vào giữa màn hình (Karaoke auto-scroll cho Giọng Máy)
  useEffect(() => {
    if (
      isCurrentChapterAudio &&
      !audioContext.isDirectMp3 &&
      audioContext.followTextEnabled &&
      currentChunkIndex >= 0 &&
      sentenceRefs.current[currentChunkIndex]
    ) {
      triggerSmoothScrollToElement(sentenceRefs.current[currentChunkIndex]);
    }
  }, [
    isCurrentChapterAudio,
    audioContext.isDirectMp3,
    audioContext.followTextEnabled,
    currentChunkIndex,
    triggerSmoothScrollToElement,
  ]);

  // Single Source of Truth: Chuyển chương từ thanh Audio hoặc màn hình khóa được đồng bộ 1 chiều qua sự kiện 'daotam:audio-chapter-changed' tại App.tsx,
  // tuyệt đối không gọi onSelectChapter ngược trong useEffect tại đây để tránh vòng lặp giật màn hình / nhảy ngược về chương cũ.

  const groupedParagraphs = useMemo(() => {
    if ((chunks?.length || 0) === 0) {
      return ((chapterFullContent || '').split(/\r?\n+/) || [])
        .map((p) => normalizeParagraphLeadingWhitespace(p).trimEnd())
        .filter(Boolean)
        .map((text, idx) => ({
          paraIndex: idx,
          chunks: [] as AudioChunk[],
          rawText: text,
        }));
    }

    const map = new Map<number, AudioChunk[]>();
    for (const chunk of chunks || []) {
      const pIdx = chunk.paraIndex ?? 0;
      if (!map.has(pIdx)) map.set(pIdx, []);
      map.get(pIdx)!.push(chunk);
    }

    return (Array.from(map.entries()) || [])
      .sort(([a], [b]) => a - b)
      .map(([paraIndex, paraChunks]) => ({
        paraIndex,
        chunks: paraChunks || [],
        rawText: normalizeParagraphLeadingWhitespace(
          (paraChunks || []).map((c) => c.rawText || c.text).join(' ')
        ),
      }));
  }, [chunks, chapterFullContent]);

  // Tính sẵn tỷ lệ ký tự tích lũy & dữ liệu khớp chữ thuần (chỉ tính 1 lần mỗi chương, 0 Firestore)
  const paragraphSyncMetrics = useMemo<ParagraphSyncMetric[]>(() => {
    const list = groupedParagraphs || [];
    if (list.length === 0) return [];

    const normTitle = normalizeForSyncMatch(chapter?.title || '');
    const firstParaNorm = normalizeForSyncMatch(list[0]?.rawText || '');
    const firstStartsWithTitle =
      normTitle.length > 4 &&
      firstParaNorm.startsWith(normTitle.slice(0, Math.min(18, normTitle.length)));
    const titleWeight = !firstStartsWithTitle && normTitle.length > 0 ? Math.min(72, normTitle.length + 12) : 0;

    const rawEntries = list.map((para, idx) => {
      const normText = normalizeForSyncMatch(para.rawText);
      const words = normText ? normText.split(' ').filter(Boolean) : [];
      const wordSet = new Set(words);
      // Trọng số ký tự + khoảng nghỉ tự nhiên cuối đoạn (~14 ký tự)
      const weight = Math.max(1, normText.length) + 14;
      const chunkEntries = (para.chunks || []).map((c) => {
        const cNorm = normalizeForSyncMatch(c.rawText || c.text);
        const cWords = cNorm ? cNorm.split(' ').filter(Boolean) : [];
        return {
          id: c.id,
          normText: cNorm,
          words: cWords,
          wordSet: new Set(cWords),
        };
      });
      return { paraIdx: idx, normText, words, wordSet, weight, chunks: chunkEntries };
    });

    const totalWeight =
      titleWeight + rawEntries.reduce((acc, item) => acc + item.weight, 0);
    const safeTotal = Math.max(1, totalWeight);

    let cursor = titleWeight;
    return rawEntries.map((item, idx) => {
      const startRatio = idx === 0 ? 0 : cursor / safeTotal;
      cursor += item.weight;
      const endRatio = idx === rawEntries.length - 1 ? 1 : cursor / safeTotal;
      return {
        paraIdx: item.paraIdx,
        normText: item.normText,
        words: item.words,
        wordSet: item.wordSet,
        startRatio,
        endRatio,
        chunks: item.chunks,
      };
    });
  }, [groupedParagraphs, chapter?.title]);

  // Đồng bộ đoạn/câu đang đọc theo MP3 (Chế độ 1: .srt nếu có | Chế độ 2: tỷ lệ ký tự tích lũy)
  // Chỉ gọi setState khi chỉ số đoạn/câu THỰC SỰ thay đổi so với trước đó
  useEffect(() => {
    const isMp3FollowActive =
      isCurrentChapterAudio &&
      audioContext.isDirectMp3 &&
      audioContext.followTextEnabled &&
      paragraphSyncMetrics.length > 0 &&
      (audioContext.isPlaying || audioContext.mp3CurrentTime > 0);

    if (!isMp3FollowActive) {
      setActiveMp3Sync((prev) =>
        prev.paraIdx === -1 && prev.chunkId === -1 ? prev : EMPTY_MP3_SYNC
      );
      return;
    }

    const nextTarget: ActiveMp3SyncTarget =
      audioContext.srtCues && audioContext.srtCues.length > 0
        ? findActiveSyncTargetWithSrt(
            audioContext.srtCues,
            audioContext.mp3CurrentTime,
            paragraphSyncMetrics
          )
        : findActiveSyncTargetByRatio(
            audioContext.mp3CurrentTime,
            audioContext.mp3Duration,
            paragraphSyncMetrics
          );

    setActiveMp3Sync((prev) =>
      prev.paraIdx === nextTarget.paraIdx && prev.chunkId === nextTarget.chunkId
        ? prev
        : nextTarget
    );
  }, [
    isCurrentChapterAudio,
    audioContext.isDirectMp3,
    audioContext.followTextEnabled,
    audioContext.isPlaying,
    audioContext.mp3CurrentTime,
    audioContext.mp3Duration,
    audioContext.srtCues,
    paragraphSyncMetrics,
  ]);

  // Cuộn mượt đến đoạn/câu đang đọc khi chỉ số MP3 đổi (chỉ chạy khi tab đang hiển thị và không trong 5s độc giả cuộn tay)
  useEffect(() => {
    if (
      !isCurrentChapterAudio ||
      !audioContext.isDirectMp3 ||
      !audioContext.followTextEnabled ||
      !audioContext.isPlaying ||
      activeMp3Sync.paraIdx < 0
    ) {
      return;
    }
    const targetEl =
      (activeMp3Sync.chunkId >= 0 ? sentenceRefs.current[activeMp3Sync.chunkId] : null) ||
      paragraphRefs.current[activeMp3Sync.paraIdx];
    triggerSmoothScrollToElement(targetEl);
  }, [
    activeMp3Sync.paraIdx,
    activeMp3Sync.chunkId,
    isCurrentChapterAudio,
    audioContext.isDirectMp3,
    audioContext.followTextEnabled,
    audioContext.isPlaying,
    triggerSmoothScrollToElement,
  ]);

  // Đồng bộ khi audio đang phát
  useEffect(() => {
    if (isTtsPlaying) {
      setIsTransitioningChapter(false);
    }
  }, [isTtsPlaying]);

  // Đồng bộ Audio 1 chiều khi người dùng đổi chương trên trang đọc (dùng useRef chặn gọi lặp):
  // Chỉ kích hoạt khi chương trang đọc thực sự khác chương đang nạp trong AudioContext và được phép xem
  useEffect(() => {
    if (isAccessBlocked) {
      const ctx = audioContextRef.current;
      if (
        ctx.activeChapter &&
        ctx.activeNovel?.id === novel?.id &&
        (ctx.activeChapter.id === chapter?.id ||
          Number(ctx.activeChapter.number) === Number(chapter?.number))
      ) {
        ctx.stop();
      }
      return;
    }
    if (!novel?.id || !chapter?.id || !isChapterUnlocked) return;
    const syncKey = `${novel.id}::${chapter.id}::${chapter.number}::${isAudioActive}`;
    if (lastSyncedAudioKeyRef.current === syncKey) return;
    lastSyncedAudioKeyRef.current = syncKey;

    const ctx = audioContextRef.current;
    const isBarSavedVisible = safeGetItem('daotam_audio_bar_visible') === 'true';
    const isAudioSessionCurrentlyOpen =
      ctx.isPlaying || ctx.isLoading || (ctx.isBarVisible && (isAudioActive || ctx.isAudioMode));
    const shouldAutoSyncAudio = isAudioSessionCurrentlyOpen || (isBarSavedVisible && isAudioActive);

    const isDifferentChapter =
      !ctx.activeChapter ||
      ctx.activeNovel?.id !== novel.id ||
      (ctx.activeChapter.id !== chapter.id &&
        Number(ctx.activeChapter.number) !== Number(chapter.number));

    if (isDifferentChapter) {
      setIsTransitioningChapter(false);
      if (shouldAutoSyncAudio) {
        const shouldStartPlaying = ctx.isPlaying || ctx.isLoading || isAudioActive;
        ctx.playChapter(novel, chapter, shouldStartPlaying, safeChapters, true).catch((err: any) => {
          console.warn('[ChapterReader] Setup audio for chapter error:', err);
        });
      }
    } else {
      setIsTransitioningChapter(false);
      if (!fullContent && ctx.activeChapter?.content && ctx.activeChapter.content.trim().length > 0) {
        const cleanCtx = getCleanChapterContent(ctx.activeChapter.content);
        chapter.content = cleanCtx;
        setFullContent(cleanCtx);
        setIsLoadingFullContent(false);
      }
    }
  }, [novel?.id, chapter?.id, chapter?.number, isChapterUnlocked, isAudioActive, isAccessBlocked]);

  // =========================================================================
  // TÍNH LƯỢT VIEW THẬT (Chống cộng view trùng bằng sessionStorage: tối đa 1 view / 1 bộ truyện / 30 phút)
  useEffect(() => {
    if (!novel?.id || !chapter?.id) return;
    const cooldownKey = `daotam_view_novel_30m_${novel.id}`;
    const previousEngagedTimestamp = safeSessionGetItem(cooldownKey);

    // Nếu trong 30 phút qua người dùng đã được tính view cho BỘ TRUYỆN này thì không cộng lại (tránh F5 hoặc đọc 50 chương = 50 lệnh ghi)
    if (previousEngagedTimestamp) {
      const elapsedMs = Date.now() - parseInt(previousEngagedTimestamp, 10);
      if (Number.isFinite(elapsedMs) && elapsedMs < 30 * 60 * 1000) {
        return;
      }
    }

    let activeSeconds = 0;
    let hasCounted = false;

    const interval = setInterval(() => {
      const isActiveTab = typeof document !== 'undefined' && document.visibilityState === 'visible';
      if (isActiveTab || isTtsPlaying) {
        activeSeconds += 1;
        if (activeSeconds >= 10 && !hasCounted) {
          hasCounted = true;
          clearInterval(interval);
          if (onRecordRealView) {
            onRecordRealView(novel.id);
          }
        }
      }
    }, 1000);

    return () => {
      clearInterval(interval);
    };
  }, [novel?.id, chapter?.id, isTtsPlaying, onRecordRealView]);

  // Background Audio & Lock Screen Media Session được quản lý tập trung tại AudioContext.tsx

  const handleChangeVoice = (newVoiceId: string) => {
    const normalized = normalizeEdgeVoiceId(newVoiceId);
    const isExplicitDevice = normalized === 'device-fallback';
    const currentChapterKey = makeChapterCacheKey(novel.id, chapter.id);
    setChapterVoiceOverride({ chapterKey: currentChapterKey, voiceId: normalized });

    if (!isExplicitDevice) {
      setReaderSettings((prev) => {
        const updated = {
          ...prev,
          selectedVoiceId: normalized,
          selectedVoiceExplicitDevice: false,
        };
        safeSetItem('daotam_reader_settings', JSON.stringify(updated));
        return updated;
      });
    }

    if (!canListenChapterAudio || (!isChapterUnlocked && isChapterVip(chapter))) {
      onOpenVipPurchase(novel, chapter);
      return;
    }

    if (isCurrentChapterAudio) {
      setVoiceId(normalized);
    } else if (isChapterUnlocked) {
      setIsAudioActive(true);
      safeSetItem('daotam_audio_bar_visible', 'true');
      safeSetItem('daotam_audio_active', 'true');
      audioContext.setIsBarVisible(true);
      audioContext
        .playChapter(novel, chapter, true, safeChapters, true)
        .then(() => {
          setVoiceId(normalized);
        })
        .catch(() => {});
    }
  };

  // ==============================================================================
  // LỚP 1: KHÓA GIAO DIỆN & THAO TÁC (FRONT-END)
  // Ưu tiên Admin ('hoaamcac@gmail.com', 'meoyeutien22@gmail.com'): Bỏ qua mọi rào cản
  // Người dùng thường: Chặn bôi đen, chuột phải, copy, cut, F12, Ctrl+C, Ctrl+A, Ctrl+U, Ctrl+S, Ctrl+Shift+I
  // ==============================================================================
  useEffect(() => {
    // Nếu là Quản trị viên (Admin): Cho phép bôi đen, copy, dùng phím tắt hoàn toàn bình thường
    if (isAdmin) {
      return () => {};
    }

    // Nếu KHÔNG PHẢI Admin: Kích hoạt toàn bộ lớp phòng thủ
    const handleContextMenu = (e: MouseEvent) => {
      e.preventDefault();
      setDrmWarning('Chuột phải đã bị vô hiệu hóa để bảo vệ bản quyền.');
      setTimeout(() => setDrmWarning(null), 2500);
    };

    const handleCopy = (e: ClipboardEvent) => {
      e.preventDefault();
      if (e.clipboardData) {
        const currentSource = typeof window !== 'undefined' ? window.location.origin : 'Đạo Tâm';
        e.clipboardData.setData(
          'text/plain',
          `[NỘI DUNG BẢN QUYỀN ĐẠO TÂM]\nTác phẩm: "${novel.title}" - ${chapter.title}\nTác giả: ${novel.author}\nNguồn chính thức: ${currentSource}\nCảnh báo: Tác phẩm được bảo hộ bản quyền. Mọi hành vi cào dữ liệu hoặc sao chép lậu đều bị xử lý.`
        );
      }
      setDrmWarning('Cảnh báo: Hành vi sao chép nội dung đã bị chặn!');
      setTimeout(() => setDrmWarning(null), 3000);
    };

    const handleCut = (e: ClipboardEvent) => {
      e.preventDefault();
      setDrmWarning('Cắt văn bản đã bị vô hiệu hóa.');
      setTimeout(() => setDrmWarning(null), 2500);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const isCtrlOrCmd = e.ctrlKey || e.metaKey;
      const key = e.key ? e.key.toUpperCase() : '';

      // Chặn Ctrl + C, Ctrl + A, Ctrl + U, Ctrl + S, Ctrl + P
      if (isCtrlOrCmd && ['C', 'A', 'U', 'S', 'P'].includes(key)) {
        e.preventDefault();
        e.stopPropagation();
        setDrmWarning(`Phím tắt ${isCtrlOrCmd ? 'Ctrl+' : ''}${key} đã bị vô hiệu hóa để bảo vệ tác phẩm!`);
        setTimeout(() => setDrmWarning(null), 2500);
        return false;
      }

      // Chặn F12
      if (e.key === 'F12') {
        e.preventDefault();
        e.stopPropagation();
        setDrmWarning('Công cụ kiểm tra phần tử (DevTools) đã bị vô hiệu hóa.');
        setTimeout(() => setDrmWarning(null), 2500);
        return false;
      }

      // Chặn Ctrl + Shift + I, Ctrl + Shift + J, Ctrl + Shift + C
      if (isCtrlOrCmd && e.shiftKey && ['I', 'J', 'C'].includes(key)) {
        e.preventDefault();
        e.stopPropagation();
        setDrmWarning('Công cụ lập trình (DevTools) đã bị vô hiệu hóa.');
        setTimeout(() => setDrmWarning(null), 2500);
        return false;
      }
    };

    window.addEventListener('contextmenu', handleContextMenu);
    window.addEventListener('copy', handleCopy);
    window.addEventListener('cut', handleCut);
    window.addEventListener('keydown', handleKeyDown, { capture: true });

    return () => {
      window.removeEventListener('contextmenu', handleContextMenu);
      window.removeEventListener('copy', handleCopy);
      window.removeEventListener('cut', handleCut);
      window.removeEventListener('keydown', handleKeyDown, { capture: true } as any);
    };
  }, [isAdmin, novel.title, novel.author, chapter.title]);

  // Restore scroll position
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    const existing = (user?.readingHistory || []).find(
      (h) => h.novelId === novel?.id && h.chapterNumber === chapter?.number
    );
    if (existing && existing.scrollPercentage > 5) {
      setTimeout(() => {
        const docHeight = document.documentElement.scrollHeight - window.innerHeight;
        const targetScroll = (existing.scrollPercentage / 100) * docHeight;
        window.scrollTo({ top: targetScroll, behavior: 'smooth' });
      }, 400);
    }
    // Ghi nhận chuyển sang chương mới vào localStorage tức thì (và chỉ đồng bộ Firebase sau debounce >= 10s khi đổi chương)
    onSaveProgress({
      novelId: novel.id,
      novelTitle: novel.title,
      novelCover: novel.coverImage,
      chapterNumber: chapter.number,
      chapterTitle: chapter.title,
      chapterId: chapter.id,
      scrollPercentage: 0,
      lastSentenceIndex: 0,
      lastReadAt: Date.now(),
    });
  }, [novel.id, chapter.id]);

  // Track scroll percentage and auto-save (Throttled ~150ms to prevent lagging & CPU spikes)
  useEffect(() => {
    let saveTimeoutId: any = null;
    let lastThrottledTime = 0;
    let throttleTimeoutId: any = null;

    const processScroll = () => {
      const docHeight = document.documentElement.scrollHeight - window.innerHeight;
      if (docHeight <= 0) return;
      const scrolled = window.scrollY;
      const pct = Math.min(100, Math.max(0, Math.round((scrolled / docHeight) * 100)));
      setScrollProgress(pct);

      clearTimeout(saveTimeoutId);
      saveTimeoutId = setTimeout(() => {
        onSaveProgress({
          novelId: novel.id,
          novelTitle: novel.title,
          novelCover: novel.coverImage,
          chapterNumber: chapter.number,
          chapterTitle: chapter.title,
          chapterId: chapter.id,
          scrollPercentage: pct,
          lastSentenceIndex: currentChunkIndex,
          lastReadAt: Date.now(),
        });
      }, 1500);
    };

    const handleScroll = () => {
      const now = Date.now();
      if (now - lastThrottledTime >= 150) {
        lastThrottledTime = now;
        processScroll();
      } else {
        clearTimeout(throttleTimeoutId);
        throttleTimeoutId = setTimeout(() => {
          lastThrottledTime = Date.now();
          processScroll();
        }, 150);
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleScroll);
      clearTimeout(saveTimeoutId);
      clearTimeout(throttleTimeoutId);
    };
  }, [novel, chapter, currentChunkIndex, onSaveProgress]);

  const handleManualSave = () => {
    onSaveProgress({
      novelId: novel.id,
      novelTitle: novel.title,
      novelCover: novel.coverImage,
      chapterNumber: chapter.number,
      chapterTitle: chapter.title,
      chapterId: chapter.id,
      scrollPercentage: scrollProgress,
      lastSentenceIndex: currentChunkIndex,
      lastReadAt: Date.now(),
    });
    setSavedToast(true);
    setTimeout(() => setSavedToast(false), 2000);
  };

  const resolvedReaderTheme: 'light' | 'sepia' | 'dark' =
    readerSettings.theme === 'light'
      ? 'light'
      : readerSettings.theme === 'sepia'
      ? 'sepia'
      : 'dark';

  const readerPalette =
    resolvedReaderTheme === 'light'
      ? { bg: '#FFFFFF', text: '#111111', meta: '#475569', border: '#e2e8f0' }
      : resolvedReaderTheme === 'sepia'
      ? { bg: '#F5ECD7', text: '#1F1F1F', meta: '#5c4b37', border: '#e2d4b7' }
      : { bg: '#121212', text: '#EAEAEA', meta: '#a1a1aa', border: '#27272a' };

  const mp3HighlightPalette =
    resolvedReaderTheme === 'light'
      ? {
          paraBg: 'rgba(244, 114, 182, 0.12)',
          paraBorder: '#ec4899',
          sentenceBg: 'rgba(244, 114, 182, 0.22)',
        }
      : resolvedReaderTheme === 'sepia'
      ? {
          paraBg: 'rgba(217, 119, 6, 0.14)',
          paraBorder: '#d97706',
          sentenceBg: 'rgba(217, 119, 6, 0.24)',
        }
      : {
          paraBg: 'rgba(236, 72, 153, 0.16)',
          paraBorder: '#f472b6',
          sentenceBg: 'rgba(244, 114, 182, 0.26)',
        };

  const activeTextAlign: 'left' | 'center' | 'right' =
    readerSettings.textAlign === 'center'
      ? 'center'
      : readerSettings.textAlign === 'right'
      ? 'right'
      : 'left';

  const alignClass =
    activeTextAlign === 'center'
      ? 'text-center'
      : activeTextAlign === 'right'
      ? 'text-right'
      : 'text-left';

  const getThemeClasses = () => {
    if (resolvedReaderTheme === 'light') {
      return 'bg-[#FFFFFF] text-[#111111]';
    }
    if (resolvedReaderTheme === 'sepia') {
      return 'reader-theme-sepia bg-[#F5ECD7] text-[#1F1F1F]';
    }
    return 'bg-[#121212] text-[#EAEAEA]';
  };

  if (isAccessBlocked) {
    const latestPublishedChapter =
      safeChapters.length > 0 ? safeChapters[safeChapters.length - 1] : null;
    return (
      <div
        data-reader-theme={resolvedReaderTheme}
        style={{ backgroundColor: readerPalette.bg, color: readerPalette.text }}
        className={`reader-container min-h-screen overflow-x-hidden pt-20 pb-24 px-4 flex items-center justify-center ${getThemeClasses()}`}
      >
        <div className="w-full max-w-lg rounded-3xl bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800/70 shadow-xl p-6 sm:p-8 text-center space-y-4">
          <div className="light-yellow-notice w-16 h-16 mx-auto rounded-2xl bg-amber-100 dark:bg-amber-100 border border-amber-300 flex items-center justify-center text-amber-900 dark:text-amber-900">
            <Clock className="w-8 h-8" />
          </div>
          <div className="space-y-1.5">
            <p className="text-xs font-bold uppercase tracking-wider text-pink-600 dark:text-pink-400">
              {novel.title}
            </p>
            <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white">
              {isScheduledPending
                ? `Chương ${chapter.number} chưa đến giờ phát hành`
                : `Chương ${chapter.number} hiện đang tạm ẩn`}
            </h1>
          </div>

          {isScheduledPending && chapterPublishAt && (
            <div className="light-yellow-notice inline-flex items-center justify-center gap-2 px-4 py-2 rounded-2xl bg-amber-100 dark:bg-amber-100 border border-amber-300 text-amber-900 dark:text-amber-900 text-xs sm:text-sm font-bold">
              <Clock className="w-4 h-4 text-amber-900 shrink-0" />
              <span>Thời gian phát hành dự kiến: {formatScheduleFull(chapterPublishAt)}</span>
            </div>
          )}

          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            {isScheduledPending
              ? 'Nội dung chương và bản đọc Audio MP3 sẽ tự động mở khóa đúng giờ hẹn. Mời bạn quay lại sau hoặc tiếp tục thưởng thức các chương đã phát hành nhé!'
              : 'Chương này hiện chưa mở cho độc giả. Mời bạn quay lại mục lục truyện để chọn chương khác.'}
          </p>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2.5 pt-2">
            <button
              type="button"
              onClick={onBackToNovel}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Quay lại mục lục truyện</span>
            </button>

            {latestPublishedChapter && (
              <button
                type="button"
                onClick={() => onSelectChapter({ ...novel, chapters: safeChapters }, latestPublishedChapter)}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-gradient-to-r from-pink-600 to-rose-600 hover:from-pink-500 hover:to-rose-500 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer shadow-md transition"
              >
                <BookOpen className="w-4 h-4" />
                <span>Đọc Chương {latestPublishedChapter.number} mới nhất</span>
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      data-reader-theme={resolvedReaderTheme}
      style={{ backgroundColor: readerPalette.bg, color: readerPalette.text }}
      className={`reader-container min-h-screen overflow-x-hidden relative transition-colors duration-300 pt-14 ${
        audioContext.isBarVisible && !audioContext.isMinimized
          ? 'pb-64 sm:pb-48'
          : 'pb-36 sm:pb-40'
      } ${
        isAdmin ? 'select-text' : 'select-none'
      } ${getThemeClasses()}`}
      onContextMenu={
        !isAdmin
          ? (e) => {
              e.preventDefault();
              setDrmWarning('Chuột phải đã bị vô hiệu hóa.');
              setTimeout(() => setDrmWarning(null), 2500);
            }
          : undefined
      }
      onCopy={
        !isAdmin
          ? (e) => {
              e.preventDefault();
              setDrmWarning('Cảnh báo: Hành vi sao chép nội dung đã bị chặn!');
              setTimeout(() => setDrmWarning(null), 3000);
            }
          : undefined
      }
      onCut={
        !isAdmin
          ? (e) => {
              e.preventDefault();
            }
          : undefined
      }
    >
      {/* LỚP 3: BANNER THÔNG BÁO TÀI KHOẢN BỊ HẠN CHẾ DO ADMIN KHÓA */}
      {rateLimitBanNotice && (
        <div className="fixed top-14 left-1/2 -translate-x-1/2 z-50 w-[92%] max-w-2xl bg-yellow-400 dark:bg-yellow-500 border-2 border-yellow-600 text-slate-950 px-5 py-4 rounded-2xl shadow-2xl flex items-start sm:items-center gap-3.5 animate-in slide-in-from-top-4 duration-300">
          <AlertTriangle className="w-6 h-6 text-slate-950 flex-shrink-0 mt-0.5 sm:mt-0" />
          <div className="text-xs sm:text-sm font-bold leading-relaxed flex-1 text-slate-950">
            {rateLimitBanNotice}
          </div>
        </div>
      )}

      {/* TOAST NHẮC NHỞ TẠM THỜI KHI THAO TÁC QUÁ NHANH (1 PHÚT COOLDOWN - KHÔNG KHÓA VĨNH VIỄN) */}
      {rateLimitToast && !rateLimitBanNotice && (
        <div className="light-yellow-notice fixed top-14 left-1/2 -translate-x-1/2 z-50 w-[92%] max-w-md bg-amber-100 dark:bg-amber-100 border border-amber-400 text-amber-900 dark:text-amber-900 px-4 py-3 rounded-2xl shadow-xl flex items-center gap-2.5 animate-in slide-in-from-top-4 duration-200">
          <AlertCircle className="w-5 h-5 text-amber-900 flex-shrink-0" />
          <span className="text-xs sm:text-sm font-bold flex-1">{rateLimitToast}</span>
          <button
            type="button"
            onClick={() => setRateLimitToast(null)}
            className="p-1 rounded-lg hover:bg-black/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Thông báo mở khóa chương thành công: "Bạn đã mở khóa chương thành công ( bị trừ ... xu )" */}
      {unlockSuccessBanner && (
        <div className="fixed top-14 left-1/2 -translate-x-1/2 z-50 bg-gradient-to-r from-emerald-600 via-teal-600 to-emerald-600 text-white font-extrabold text-xs sm:text-sm px-6 py-3 rounded-2xl shadow-2xl flex items-center gap-2.5 animate-in slide-in-from-top-4 duration-300 border-2 border-emerald-300">
          <CheckCircle2 className="w-5 h-5 text-emerald-200 flex-shrink-0 animate-bounce" />
          <span>{unlockSuccessBanner}</span>
        </div>
      )}

      {/* Scroll Progress Bar (Oceanic Blue) */}
      <div 
        className="fixed top-0 left-0 h-1 bg-gradient-to-r from-blue-600 via-sky-400 to-cyan-400 z-50 transition-all duration-150"
        style={{ width: `${scrollProgress}%` }}
      />

      {/* Floating Reader Top Bar */}
      <div className="fixed top-0 left-0 right-0 z-40 backdrop-blur-md bg-white/95 dark:bg-slate-900/95 shadow-[0_2px_12px_-4px_rgba(0,0,0,0.08)] dark:shadow-md dark:shadow-black/40 px-1.5 sm:px-4 py-1">
        <div className="max-w-4xl mx-auto min-h-[44px] flex items-center justify-between gap-1 sm:gap-2 flex-nowrap">
          <button
            onClick={onBackToNovel}
            className="min-w-[40px] min-h-[40px] flex items-center justify-center gap-1 text-xs text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-white px-2 sm:px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 transition-colors cursor-pointer flex-shrink-0"
            title="Quay lại mục lục"
          >
            <ArrowLeft className="w-4 h-4" />
            <span className="hidden sm:inline">Mục lục</span>
          </button>

          {/* Chapter selector */}
          <div className="flex items-center gap-0.5 sm:gap-1.5 min-w-0">
            <button
              onClick={() => {
                if (canGoPrev) {
                  const keepAudio = Boolean(readerSettings.autoNextChapter || isTtsPlaying || isAudioActive);
                  handleNavigateNeighborChapter('prev', keepAudio);
                }
              }}
              disabled={!canGoPrev || isNavigatingNeighbor}
              className={`min-w-[40px] min-h-[40px] px-1.5 sm:px-2 py-1.5 rounded-lg text-xs transition-colors flex-shrink-0 flex items-center justify-center ${
                canGoPrev && !isNavigatingNeighbor
                  ? 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-blue-600 hover:text-white cursor-pointer'
                  : 'bg-slate-100/50 dark:bg-slate-800/40 text-slate-400 dark:text-slate-600 cursor-not-allowed'
              }`}
              title="Chương trước"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <button
              onClick={() => setShowChapterDrawer(true)}
              className="min-h-[40px] flex items-center gap-1 px-2 sm:px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs text-blue-600 dark:text-cyan-400 font-semibold cursor-pointer max-w-[90px] sm:max-w-xs truncate"
              title="Mục lục chương nhanh"
            >
              <List className="w-3.5 h-3.5 text-blue-600 dark:text-cyan-400 flex-shrink-0" />
              <span className="truncate">Ch.{chapter.number}</span>
              {chapter.isVip && !isChapterUnlocked && (
                <Lock className="w-3 h-3 text-rose-500 flex-shrink-0 ml-0.5" />
              )}
            </button>

            <button
              onClick={() => {
                if (canGoNext) {
                  const keepAudio = Boolean(readerSettings.autoNextChapter || isTtsPlaying || isAudioActive);
                  handleNavigateNeighborChapter('next', keepAudio);
                }
              }}
              disabled={!canGoNext || isNavigatingNeighbor}
              className={`min-w-[40px] min-h-[40px] px-1.5 sm:px-2 py-1.5 rounded-lg text-xs transition-colors flex-shrink-0 flex items-center justify-center ${
                canGoNext && !isNavigatingNeighbor
                  ? 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-blue-600 hover:text-white cursor-pointer'
                  : 'bg-slate-100/50 dark:bg-slate-800/40 text-slate-400 dark:text-slate-600 cursor-not-allowed'
              }`}
              title="Chương sau"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Action buttons */}
          <div className="flex items-center gap-1 sm:gap-1.5 flex-shrink-0">
            <VoiceSelectorDropdown
              selectedVoiceId={effectiveReaderVoiceId}
              onSelectVoice={handleChangeVoice}
              availableVoiceIds={readerVoiceAvailability.availableVoiceIds}
              direction="down"
              variant="readerHeader"
            />

            {/* Play/Pause Button */}
            <button
              onClick={() => {
                if (!isChapterUnlocked) {
                  onOpenVipPurchase(novel, chapter);
                  return;
                }
                if (isTtsPlaying) {
                  setIsAudioActive(false);
                  safeSetItem('daotam_audio_active', 'false');
                  pauseTts();
                } else {
                  setIsAudioActive(true);
                  safeSetItem('daotam_audio_active', 'true');
                  if (currentChunkIndex >= 0) {
                    playTts(currentChunkIndex).catch(() => {});
                  } else {
                    playTts(0).catch(() => {});
                  }
                }
              }}
              className={`min-w-[40px] min-h-[40px] px-2 sm:px-3 py-1.5 rounded-lg text-xs flex items-center justify-center gap-1 transition-all cursor-pointer shadow-sm ${
                isTtsPlaying || isTransitioningChapter
                  ? 'bg-gradient-to-r from-pink-600 to-rose-500 text-white font-bold shadow-pink-500/25'
                  : 'bg-pink-600 hover:bg-pink-500 text-white font-semibold'
              }`}
              title={isTtsPlaying ? 'Tạm dừng nghe' : 'Bắt đầu nghe Audio'}
            >
              {isTransitioningChapter || isTtsLoading ? (
                <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
              ) : isTtsPlaying ? (
                <Pause className="w-3.5 h-3.5 fill-current" />
              ) : (
                <Play className="w-3.5 h-3.5 fill-current" />
              )}
              <span className="hidden md:inline font-medium">
                {isTransitioningChapter ? 'Đang chuyển...' : isTtsLoading ? 'Đang đệm...' : isTtsPlaying ? 'Đang đọc' : 'Phát Audio'}
              </span>
            </button>

            {/* Settings */}
            <button
              onClick={() => setShowSettings(!showSettings)}
              className={`min-w-[40px] min-h-[40px] p-1.5 rounded-lg text-xs transition-colors cursor-pointer flex items-center justify-center ${
                showSettings
                  ? 'bg-blue-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-blue-600'
              }`}
              title="Cài đặt đọc"
            >
              <Sliders className="w-4 h-4" />
            </button>

            {/* Manual Save */}
            <button
              onClick={handleManualSave}
              className="hidden sm:flex min-w-[40px] min-h-[40px] p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-blue-600 text-xs transition-colors cursor-pointer items-center justify-center"
              title="Lưu tiến trình đọc"
            >
              <Bookmark className="w-4 h-4" />
            </button>

            {/* Share / Copy direct link */}
            <button
              onClick={() => {
                const origin = typeof window !== 'undefined' ? window.location.origin : '';
                const cleanNovelSlug = (novel.slug && novel.slug.trim()) ? novel.slug.trim() : (novel.id || '').trim();
                const cleanChapterSlug = (chapter.slug && chapter.slug.trim()) ? chapter.slug.trim() : `chuong-${chapter.number}`;
                const shareUrl = `${origin}/truyen/${cleanNovelSlug}/${cleanChapterSlug}`;

                if (navigator.share) {
                  navigator.share({
                    title: `${novel.title} - Chương ${chapter.number}`,
                    text: `Đọc "${novel.title}" - Chương ${chapter.number}: ${chapter.title}`,
                    url: shareUrl,
                  }).catch(() => {});
                } else if (navigator.clipboard) {
                  navigator.clipboard.writeText(shareUrl);
                  setDrmWarning('Đã sao chép liên kết chương truyện vào bộ nhớ tạm!');
                  setTimeout(() => setDrmWarning(null), 3000);
                }
              }}
              className="min-w-[40px] min-h-[40px] p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-blue-600 text-xs transition-colors cursor-pointer flex items-center justify-center"
              title="Chia sẻ / Sao chép link chương truyện"
            >
              <Share2 className="w-4 h-4" />
            </button>

            {/* Report */}
            {onOpenReport && (
              <button
                onClick={() => onOpenReport(novel)}
                className="hidden sm:flex min-w-[38px] min-h-[40px] p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs transition-colors cursor-pointer items-center justify-center"
                title="Báo cáo vi phạm"
              >
                <Flag className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Reader Settings Panel (Borderless & Flat, cuộn gọn trên điện thoại nhỏ) */}
        {showSettings && (
          <div className="max-w-4xl mx-auto mt-2.5 p-3.5 sm:p-4 max-h-[calc(100dvh-4.5rem)] overflow-y-auto overscroll-contain bg-white dark:bg-slate-800 rounded-2xl shadow-[0_4px_25px_-4px_rgba(0,0,0,0.08)] dark:shadow-2xl grid grid-cols-1 sm:grid-cols-3 gap-3.5 sm:gap-4 text-xs text-slate-700 dark:text-slate-300">
            {/* Speed Selector */}
            <div>
              <label className="block text-slate-500 dark:text-slate-400 mb-1.5 font-medium">Tốc độ đọc Audio:</label>
              <div className="grid grid-cols-4 gap-1.5">
                {[0.75, 1.0, 1.25, 1.5, 1.75, 2.0, 2.5, 3.0].map((speed) => (
                  <button
                    key={speed}
                    onClick={() => {
                      const updated = { ...readerSettings, voiceSpeed: speed };
                      setReaderSettings(updated);
                      safeSetItem('daotam_reader_settings', JSON.stringify(updated));
                      setPlaybackRate(speed);
                    }}
                    className={`py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-all tabular-nums ${
                      playbackRate === speed
                        ? 'bg-pink-600 text-white shadow-sm'
                        : 'bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {speed}x
                  </button>
                ))}
              </div>
            </div>

            {/* Font size */}
            <div>
              <div className="flex justify-between items-center mb-1.5 text-slate-500 dark:text-slate-400">
                <span>Cỡ chữ:</span>
                <span className="text-blue-600 dark:text-cyan-400 font-semibold">{readerSettings.fontSize}px</span>
              </div>
              <input
                type="range"
                min="14"
                max="28"
                step="1"
                value={readerSettings.fontSize}
                onChange={(e) => {
                  const updated = { ...readerSettings, fontSize: Number(e.target.value) };
                  setReaderSettings(updated);
                  safeSetItem('daotam_reader_settings', JSON.stringify(updated));
                }}
                className="w-full accent-blue-600 cursor-pointer"
              />
            </div>

            {/* Line Height (Dãn dòng - Local Only) */}
            <div>
              <div className="flex justify-between items-center mb-1.5 text-slate-500 dark:text-slate-400">
                <span>Dãn dòng:</span>
                <span className="text-blue-600 dark:text-cyan-400 font-semibold">{readerSettings.lineHeight || 1.85}</span>
              </div>
              <input
                type="range"
                min="1.4"
                max="2.4"
                step="0.05"
                value={readerSettings.lineHeight || 1.85}
                onChange={(e) => {
                  const updated = { ...readerSettings, lineHeight: Number(e.target.value) };
                  setReaderSettings(updated);
                  safeSetItem('daotam_reader_settings', JSON.stringify(updated));
                }}
                className="w-full accent-blue-600 cursor-pointer"
              />
            </div>

            {/* Font Family (Font chữ - Local Only) */}
            <div>
              <label className="block text-slate-500 dark:text-slate-400 mb-1.5 font-medium">Font chữ:</label>
              <select
                value={readerSettings.fontFamily || 'vietnam'}
                onChange={(e) => {
                  const updated = { ...readerSettings, fontFamily: e.target.value as ReaderSettings['fontFamily'] };
                  setReaderSettings(updated);
                  safeSetItem('daotam_reader_settings', JSON.stringify(updated));
                }}
                className="w-full min-h-[42px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1.5 text-[16px] sm:text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer"
              >
                {(FONT_FAMILY_OPTIONS || []).map((font) => (
                  <option key={font.id} value={font.id}>
                    {font.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Background Theme */}
            <div>
              <label className="block text-slate-500 dark:text-slate-400 mb-1.5 font-medium">Màu nền:</label>
              <div className="grid grid-cols-3 gap-1.5">
                {[
                  { id: 'light', label: 'Sáng', bg: 'reader-theme-btn-light bg-[#FFFFFF] text-[#111111] border border-slate-300' },
                  { id: 'sepia', label: 'Ấm', bg: 'reader-theme-btn-sepia bg-[#F5ECD7] text-[#1F1F1F] border border-amber-300' },
                  { id: 'dark', label: 'Tối', bg: 'reader-theme-btn-dark bg-[#121212] text-[#EAEAEA] border border-slate-700' },
                ].map((th) => (
                  <button
                    key={th.id}
                    type="button"
                    onClick={() => {
                      const updated = { ...readerSettings, theme: th.id as ReaderSettings['theme'] };
                      setReaderSettings(updated);
                      safeSetItem('daotam_reader_settings', JSON.stringify(updated));
                    }}
                    className={`min-h-[42px] py-1.5 px-1 rounded-lg font-medium text-center transition-all cursor-pointer text-xs whitespace-nowrap ${th.bg} ${
                      resolvedReaderTheme === th.id ? 'ring-2 ring-pink-600 font-bold' : ''
                    }`}
                  >
                    {th.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Text Alignment (Căn lề) */}
            <div>
              <label className="block text-slate-500 dark:text-slate-400 mb-1.5 font-medium">Căn lề:</label>
              <div className="grid grid-cols-3 gap-1.5">
                {[
                  { id: 'left' as const, label: 'Căn trái' },
                  { id: 'center' as const, label: 'Căn giữa' },
                  { id: 'right' as const, label: 'Căn phải' },
                ].map((alignOpt) => (
                  <button
                    key={alignOpt.id}
                    type="button"
                    onClick={() => {
                      const updated = { ...readerSettings, textAlign: alignOpt.id };
                      setReaderSettings(updated);
                      safeSetItem('daotam_reader_settings', JSON.stringify(updated));
                    }}
                    className={`min-h-[42px] py-1.5 px-1 rounded-lg font-medium text-center transition-all cursor-pointer text-xs whitespace-nowrap ${
                      activeTextAlign === alignOpt.id
                        ? 'bg-pink-600 text-white font-bold shadow-sm'
                        : 'bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-600'
                    }`}
                  >
                    {alignOpt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Auto Next Chapter Setting */}
            <div className="sm:col-span-3 pt-3 border-t border-slate-100 dark:border-slate-700/60 flex items-center justify-between">
              <div>
                <span className="font-semibold text-slate-900 dark:text-slate-100 block">Tự động chuyển chương (Audio)</span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">Tự động tải và phát chương kế tiếp khi nghe hết chương hiện tại</span>
              </div>
              <button
                type="button"
                onClick={() =>
                  setReaderSettings((prev) => {
                    const newAutoNext = !prev.autoNextChapter;
                    const updated = { ...prev, autoNextChapter: newAutoNext };
                    safeSetItem('daotam_reader_settings', JSON.stringify(updated));
                    // Khi chế độ Chuyển chương BẬT thì nút play cũng tự động bật và giữ nguyên giọng đọc trước đó
                    if (newAutoNext && !isTtsPlaying && isChapterUnlocked) {
                      setIsAudioActive(true);
                      safeSetItem('daotam_audio_active', 'true');
                      setTimeout(() => {
                        playTts(currentChunkIndex >= 0 ? currentChunkIndex : 0).catch(() => {});
                      }, 50);
                    }
                    return updated;
                  })
                }
                className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                  readerSettings.autoNextChapter
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                <FastForward className="w-3.5 h-3.5" />
                <span>{readerSettings.autoNextChapter ? 'Đang BẬT' : 'Đang TẮT'}</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Xóa bỏ thanh audio trùng lặp: Toàn bộ điều khiển audio tập trung vào AudioPlayerBar duy nhất */}

      {/* Main Chapter Content Body (Sans-serif flat layout) */}
      <article className="max-w-3xl mx-auto px-4 sm:px-8 pt-4 sm:pt-8 pb-24 relative select-none">
        {isOwnerOrAdmin && isScheduledPending && chapterPublishAt && (
          <div className="light-yellow-notice mb-4 px-4 py-3 rounded-2xl bg-amber-100 dark:bg-amber-100 border border-amber-300 text-amber-900 dark:text-amber-900 text-xs font-bold flex items-center justify-center gap-2 text-center">
            <Clock className="w-4 h-4 text-amber-900 shrink-0" />
            <span>
              Chế độ Quản trị/Tác giả: Chương đang hẹn giờ đăng lúc {formatScheduleFull(chapterPublishAt)} (độc giả chưa thể xem chữ hoặc nghe MP3).
            </span>
          </div>
        )}
        <div className="text-center mb-2">
          <span className="text-xs uppercase tracking-wider text-blue-600 dark:text-blue-400 font-semibold">
            {novel.title}
          </span>
        </div>

        <h1
          style={{ color: readerPalette.text }}
          className="text-xl sm:text-2xl font-bold text-center leading-snug mb-2"
        >
          {chapter.title}
        </h1>

        <div
          style={{ color: readerPalette.meta, borderColor: readerPalette.border }}
          className="flex items-center justify-center gap-3 text-xs mb-5 sm:mb-8 pb-3 sm:pb-4 border-b flex-wrap"
        >
          <span>{displayWordCount} từ</span>
          <span>•</span>
          <span>Cập nhật: {chapter.publishedDate || 'Hôm nay'}</span>
          <span>•</span>
          <span className="text-blue-600 dark:text-blue-400">Tiến trình: {scrollProgress}%</span>
          {chapter.isVip && (
            <span className="bg-blue-50 dark:bg-slate-800 text-blue-600 dark:text-cyan-400 font-semibold px-2 py-0.5 rounded-full text-[10px]">
              VIP • {formatXu(typeof chapter.priceXu === 'number' ? chapter.priceXu : 5)} Xu
            </span>
          )}
        </div>

        {isCurrentChapterAudio && audioContext.fallbackNotice && (
          <div className="light-yellow-notice mb-5 px-3 py-2 rounded-xl bg-amber-100 dark:bg-amber-100 border border-amber-300 text-amber-900 dark:text-amber-900 text-xs font-medium flex items-center justify-center gap-2 text-center">
            <Smartphone className="w-3.5 h-3.5 shrink-0 text-amber-900" />
            <span>{audioContext.fallbackNotice}</span>
          </div>
        )}

        {/* Text Body with Karaoke Mode Highlighting */}
        <div
          style={{
            fontSize: `${readerSettings.fontSize}px`,
            lineHeight: readerSettings.lineHeight || 1.85,
            fontFamily: resolveReaderFontCss(readerSettings.fontFamily),
            color: readerPalette.text,
          }}
          className={`${alignClass} leading-relaxed space-y-4 select-none relative z-10`}
        >
          {isChapterUnlocked ? (
            isLoadingFullContent && !chapterFullContent ? (
              <div className="py-12 text-center text-sm opacity-75">
                Đang tải trọn vẹn nội dung chương...
              </div>
            ) : (groupedParagraphs?.length || 0) > 0 ? (
              <div className={`space-y-4 ${alignClass} leading-relaxed`}>
                {(groupedParagraphs || []).map((para, idx) => {
                  const shouldIndentDialogue =
                    activeTextAlign === 'left' && isDialogueParagraph(para.rawText);
                  const isActiveMp3Para =
                    audioContext.isDirectMp3 &&
                    audioContext.followTextEnabled &&
                    activeMp3Sync.paraIdx === idx;
                  return (
                    <React.Fragment key={para.paraIndex}>
                      <p
                        ref={(el) => {
                          paragraphRefs.current[idx] = el;
                        }}
                        style={{
                          textIndent: shouldIndentDialogue ? '1.5em' : '0',
                          color: readerPalette.text,
                          ...(isActiveMp3Para
                            ? {
                                backgroundColor: mp3HighlightPalette.paraBg,
                                borderLeft: `3px solid ${mp3HighlightPalette.paraBorder}`,
                              }
                            : {}),
                        }}
                        className={`chapter-paragraph ${alignClass} leading-relaxed transition-colors duration-300 ${
                          isActiveMp3Para ? 'pl-3 pr-2 py-1.5 -mx-2 rounded-r-xl' : ''
                        }`}
                      >
                        {(para?.chunks?.length || 0) > 0 ? (
                          (para?.chunks || []).map((chunk, cIdx) => {
                            const isCurrentSentence =
                              !audioContext.isDirectMp3 && currentChunkIndex === chunk.id;
                            const isActiveMp3Sentence =
                              isActiveMp3Para && activeMp3Sync.chunkId === chunk.id;
                            const rawChunkText = chunk.rawText || chunk.text;
                            const normalizedChunkText =
                              cIdx === 0
                                ? normalizeParagraphLeadingWhitespace(rawChunkText)
                                : rawChunkText;
                            return (
                              <span
                                key={chunk.id}
                                ref={(el) => {
                                  sentenceRefs.current[chunk.id] = el;
                                }}
                                onClick={() => seekToChunk(chunk.id)}
                                style={
                                  isActiveMp3Sentence
                                    ? { backgroundColor: mp3HighlightPalette.sentenceBg }
                                    : undefined
                                }
                                className={`chapter-sentence inline rounded-md px-0.5 py-0.5 transition-all duration-150 cursor-pointer ${
                                  isCurrentSentence
                                    ? 'tts-karaoke-active font-semibold shadow-xs'
                                    : isActiveMp3Sentence
                                    ? 'font-medium'
                                    : 'tts-karaoke-chunk hover:text-pink-600 dark:hover:text-pink-300'
                                }`}
                                title="Bấm để nghe từ đoạn này"
                              >
                                {normalizedChunkText.split('\n').map((segment, segIdx, arr) => (
                                  <React.Fragment key={segIdx}>
                                    {segment}
                                    {segIdx < arr.length - 1 ? (
                                      <span className="block h-3" aria-hidden="true" />
                                    ) : (
                                      ' '
                                    )}
                                  </React.Fragment>
                                ))}
                              </span>
                            );
                          })
                        ) : (
                          normalizeParagraphLeadingWhitespace(para.rawText)
                        )}
                      </p>

                      {/* LỚP 4: BẪY CHỮ RÁC (DECOY WATERMARK) - ẨN HOÀN TOÀN KHỎI MẮT ĐỘC GIẢ, NHƯNG LÀM HỎNG TOOL CÀO INNERTEXT */}
                      {idx % 3 === 1 && (
                        <span
                          aria-hidden="true"
                          className="decoy-watermark select-none pointer-events-none"
                          style={{
                            position: 'absolute',
                            opacity: 0,
                            userSelect: 'none',
                            left: '-9999px',
                            top: '-9999px',
                            height: 0,
                            width: 0,
                            overflow: 'hidden',
                            pointerEvents: 'none',
                          }}
                        >
                          {DECOY_WARNING_SENTENCES[idx % (DECOY_WARNING_SENTENCES?.length || 1)]}
                        </span>
                      )}
                    </React.Fragment>
                  );
                })}
              </div>
            ) : ((chapterFullContent || '').trim()?.length || 0) > 0 ? (
              <div className={`space-y-4 ${alignClass} leading-relaxed`}>
                {((chapterFullContent || '').split(/\r?\n+/).filter(Boolean) || []).map((para: string, idx: number) => {
                  const normalizedPara = normalizeParagraphLeadingWhitespace(para);
                  const shouldIndentDialogue =
                    activeTextAlign === 'left' && isDialogueParagraph(normalizedPara);
                  const isActiveMp3Para =
                    audioContext.isDirectMp3 &&
                    audioContext.followTextEnabled &&
                    activeMp3Sync.paraIdx === idx;
                  return (
                    <React.Fragment key={idx}>
                      <p
                        ref={(el) => {
                          paragraphRefs.current[idx] = el;
                        }}
                        style={{
                          textIndent: shouldIndentDialogue ? '1.5em' : '0',
                          color: readerPalette.text,
                          ...(isActiveMp3Para
                            ? {
                                backgroundColor: mp3HighlightPalette.paraBg,
                                borderLeft: `3px solid ${mp3HighlightPalette.paraBorder}`,
                              }
                            : {}),
                        }}
                        className={`chapter-paragraph ${alignClass} leading-relaxed transition-colors duration-300 ${
                          isActiveMp3Para ? 'pl-3 pr-2 py-1.5 -mx-2 rounded-r-xl' : ''
                        }`}
                      >
                        {normalizedPara}
                      </p>
                    {/* LỚP 4: BẪY CHỮ RÁC CHO BẢN VĂN BẢN TRUYỀN THỐNG */}
                    {idx % 3 === 1 && (
                      <span
                        aria-hidden="true"
                        className="decoy-watermark select-none pointer-events-none"
                        style={{
                          position: 'absolute',
                          opacity: 0,
                          userSelect: 'none',
                          left: '-9999px',
                          top: '-9999px',
                          height: 0,
                          width: 0,
                          overflow: 'hidden',
                          pointerEvents: 'none',
                        }}
                      >
                        {DECOY_WARNING_SENTENCES[idx % (DECOY_WARNING_SENTENCES?.length || 1)]}
                      </span>
                    )}
                    </React.Fragment>
                  );
                })}
              </div>
            ) : (
              <div className="py-16 text-center text-slate-500 dark:text-slate-400 bg-slate-50/50 dark:bg-slate-900/30 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 p-8 my-4">
                <BookOpen className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
                <p className="font-bold text-slate-700 dark:text-slate-300 text-sm">
                  {contentLoadError ? 'Không thể tải nội dung chương' : 'Chương này chưa có nội dung văn bản'}
                </p>
                <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                  {contentLoadError || 'Nội dung có thể chưa được tải về đầy đủ hoặc đang được tác giả cập nhật.'}
                </p>
                <button
                  type="button"
                  onClick={handleManualRetryContent}
                  className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-sm transition-colors cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Thử lại
                </button>
              </div>
            )
          ) : (
            <div className="w-full max-w-3xl mx-auto py-2">
              {/* Đoạn trích đọc thử mẫu với hiệu ứng mờ dần tự nhiên */}
              <div className="relative mb-8">
                <div className="space-y-4 text-slate-700 dark:text-slate-300">
                  {(effectivePreviewLines || []).map((line: string, idx: number) => (
                    <p key={idx} className="indent-6 leading-relaxed">
                      {line}
                    </p>
                  ))}
                </div>
                {/* Lớp chuyển tiếp mờ dần */}
                <div className="h-20 w-full bg-gradient-to-b from-transparent via-white/80 to-white dark:via-slate-900/80 dark:to-slate-900 -mt-12 relative pointer-events-none" />
              </div>

              {/* KHỐI TRÌNH BÀY CHƯƠNG VIP: Thoáng đãng, rõ ràng, không dính chùm, chuẩn Dark & Light mode */}
              {(() => {
                const isLightOrSepiaReader =
                  resolvedReaderTheme === 'light' || resolvedReaderTheme === 'sepia';
                return (
              <div className="locked-vip-card p-6 sm:p-8 rounded-3xl bg-white dark:bg-slate-800/90 border-2 border-pink-200 dark:border-pink-900/50 shadow-xl text-center space-y-6 text-slate-900 dark:text-white">
                
                {/* Huy hiệu khóa VIP nổi bật */}
                <div className="flex flex-col items-center">
                  <div className="w-16 h-16 rounded-3xl bg-gradient-to-tr from-pink-500 via-rose-500 to-pink-600 text-white flex items-center justify-center shadow-lg shadow-pink-500/25 mb-3 ring-4 ring-pink-100 dark:ring-pink-950/50">
                    <Lock className="w-8 h-8 text-white" />
                  </div>
                  <div className={`inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-pink-100 dark:bg-pink-950/70 text-xs font-black uppercase tracking-wider ${isLightOrSepiaReader ? 'text-pink-700 dark:!text-pink-200' : 'text-pink-700 dark:text-pink-300'}`}>
                    <Sparkles className="w-3.5 h-3.5" />
                    Chương VIP • Bản Quyền Đạo Tâm
                  </div>
                </div>

                {/* Tiêu đề chương & Lời giới thiệu */}
                <div className="space-y-2">
                  <h3 className={`text-xl sm:text-2xl font-bold font-serif ${isLightOrSepiaReader ? 'text-slate-900 dark:!text-white' : 'text-slate-900 dark:text-white'}`} style={{ color: undefined }}>
                    Chương {chapter.number}: {chapter.title.replace(/^Chương\s*\d+[:.]*\s*/i, '')}
                  </h3>
                  <p className={`text-xs sm:text-sm max-w-md mx-auto leading-relaxed ${isLightOrSepiaReader ? 'text-slate-600 dark:!text-slate-300' : 'text-slate-600 dark:text-slate-400'}`}>
                    Nội dung chương này đã được bảo hộ bản quyền. Mở khóa để đọc toàn bộ tác phẩm và trải nghiệm giọng đọc Audio mượt mà.
                  </p>
                </div>

                {/* Hộp thông tin giá chương & số dư ví khả dụng rõ ràng */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 max-w-md mx-auto text-left">
                  <div className="p-4 rounded-2xl bg-pink-50/80 dark:bg-slate-700/60 border border-pink-200 dark:border-slate-600">
                    <div className={`text-[11px] font-semibold ${isLightOrSepiaReader ? 'text-slate-500 dark:!text-slate-300' : 'text-slate-500 dark:text-slate-400'}`}>Giá mở khóa chương:</div>
                    <div className={`text-lg font-black flex items-center gap-1 mt-0.5 ${isLightOrSepiaReader ? 'text-pink-600 dark:!text-white' : 'text-pink-600 dark:text-pink-400'}`}>
                      <Coins className="w-5 h-5 text-pink-500" />
                      {formatXu(chapterPrice)} Xu
                    </div>
                  </div>
                  <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-700/60 border border-slate-200 dark:border-slate-600">
                    <div className={`text-[11px] font-semibold ${isLightOrSepiaReader ? 'text-slate-500 dark:!text-slate-300' : 'text-slate-500 dark:text-slate-400'}`}>Số dư ví khả dụng:</div>
                    <div className={`text-lg font-black flex items-center gap-1 mt-0.5 ${isLightOrSepiaReader ? 'text-slate-900 dark:!text-white' : 'text-slate-900 dark:text-white'}`}>
                      <Coins className="w-5 h-5 text-amber-500" />
                      {formatXu(totalSpendableXu)} Xu
                    </div>
                  </div>
                </div>

                {/* Banner trạng thái số dư ví */}
                {totalSpendableXu >= chapterPrice ? (
                  <div className={`p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs font-bold flex items-center justify-center gap-2 max-w-md mx-auto ${isLightOrSepiaReader ? 'text-emerald-700 dark:!text-emerald-300' : 'text-emerald-700 dark:text-emerald-300'}`}>
                    <CheckCircle2 className={`w-4 h-4 flex-shrink-0 ${isLightOrSepiaReader ? 'text-emerald-600 dark:!text-emerald-300' : 'text-emerald-600'}`} />
                    <span className={isLightOrSepiaReader ? 'text-emerald-700 dark:!text-emerald-300' : undefined}>Số dư ví của bạn đủ để mở khóa chương này ngay lập tức.</span>
                  </div>
                ) : (
                  <div className={`p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs font-bold flex items-center justify-center gap-2 max-w-md mx-auto ${isLightOrSepiaReader ? 'text-rose-700 dark:!text-rose-300' : 'text-rose-700 dark:text-rose-300'}`}>
                    <AlertCircle className={`w-4 h-4 flex-shrink-0 ${isLightOrSepiaReader ? 'text-rose-600 dark:!text-rose-300' : 'text-rose-600'}`} />
                    <span className={isLightOrSepiaReader ? 'text-rose-700 dark:!text-rose-300' : undefined}>Số dư ví chưa đủ (Cần thêm {formatXu(chapterPrice - totalSpendableXu)} Xu để mở khóa).</span>
                  </div>
                )}

                {/* Các nút hành động chính: Mở khóa ngay hoặc Chốt đơn trọn bộ */}
                <div className="flex flex-col sm:flex-row items-center gap-3 justify-center max-w-md mx-auto pt-1">
                  {totalSpendableXu >= chapterPrice ? (
                    <button
                      onClick={handleQuickUnlockChapter}
                      disabled={isUnlockingDirectly}
                      className={`w-full sm:flex-1 min-h-[44px] py-3.5 px-5 rounded-2xl bg-gradient-to-r from-pink-500 via-rose-500 to-pink-600 hover:from-pink-600 hover:to-rose-700 font-black text-xs sm:text-sm shadow-lg shadow-pink-500/25 flex items-center justify-center gap-2 transition-all hover:scale-[1.02] cursor-pointer disabled:opacity-50 ${isLightOrSepiaReader ? '!text-white' : 'text-white'}`}
                    >
                      <Coins className="w-4 h-4 text-pink-100" />
                      <span>
                        {isUnlockingDirectly ? 'Đang mở khóa...' : `Mở Khóa Chương Này (${formatXu(chapterPrice)} Xu)`}
                      </span>
                    </button>
                  ) : (
                    <button
                      onClick={onOpenTopUp}
                      className={`w-full sm:flex-1 min-h-[44px] py-3.5 px-5 rounded-2xl bg-gradient-to-r from-rose-600 via-pink-600 to-rose-700 hover:from-rose-500 hover:to-pink-500 font-black text-xs sm:text-sm shadow-lg shadow-rose-600/25 flex items-center justify-center gap-2 transition-all hover:scale-[1.02] cursor-pointer ${isLightOrSepiaReader ? '!text-white' : 'text-white'}`}
                    >
                      <Coins className="w-4 h-4 text-amber-200" />
                      <span>Nạp Thêm Xu Vào Ví Ngay</span>
                    </button>
                  )}

                  <button
                    onClick={() => onOpenVipPurchase(novel, chapter, 'full_book_only')}
                    className={`w-full sm:w-auto min-h-[44px] py-3.5 px-5 rounded-2xl bg-white dark:bg-slate-800 hover:bg-pink-50 dark:hover:bg-slate-700 border-2 border-pink-400 dark:border-pink-500 font-extrabold text-xs sm:text-sm transition-all cursor-pointer whitespace-nowrap shadow-xs hover:scale-[1.02] ${isLightOrSepiaReader ? 'text-pink-600 dark:!text-white' : 'text-pink-600 dark:text-pink-400'}`}
                  >
                    Chốt Đơn Trọn Bộ &rarr;
                  </button>
                </div>

                {/* Hướng dẫn nạp xu phụ */}
                <div className={`pt-1 text-xs flex items-center justify-center gap-2 ${isLightOrSepiaReader ? 'text-slate-500 dark:!text-slate-300' : 'text-slate-500 dark:text-slate-400'}`}>
                  <span className={isLightOrSepiaReader ? 'text-slate-500 dark:!text-slate-300' : undefined}>Cần nạp thêm xu vào ví?</span>
                  <button
                    onClick={onOpenTopUp}
                    className={`hover:underline font-bold cursor-pointer ${isLightOrSepiaReader ? 'text-pink-600 dark:!text-white' : 'text-pink-600 dark:text-pink-400'}`}
                  >
                    Nạp Xu Ngay
                  </button>
                </div>
              </div>
                );
              })()}
            </div>
          )}
        </div>

        {/* Bottom Navigation */}
        <div className="mt-12 pt-8 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2 sm:gap-3 w-full sm:w-auto justify-between sm:justify-start">
            {canGoPrev ? (
              <button
                disabled={isNavigatingNeighbor}
                onClick={() => {
                  const keepAudio = Boolean(readerSettings.autoNextChapter || isTtsPlaying || isAudioActive);
                  handleNavigateNeighborChapter('prev', keepAudio);
                }}
                className="min-h-[44px] px-3.5 sm:px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-blue-600 hover:text-white disabled:opacity-50 text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>{isNavigatingNeighbor ? 'Đang tải...' : 'Chương trước'}</span>
              </button>
            ) : (
              <div />
            )}

            <button
              onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
              className="min-h-[44px] px-3.5 sm:px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold text-xs transition-all cursor-pointer shadow-sm"
            >
              Lên đầu trang
            </button>

            {canGoNext ? (
              <button
                disabled={isNavigatingNeighbor}
                onClick={() => {
                  const keepAudio = Boolean(readerSettings.autoNextChapter || isTtsPlaying || isAudioActive);
                  handleNavigateNeighborChapter('next', keepAudio);
                }}
                className="min-h-[44px] px-3.5 sm:px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-blue-600 hover:text-white disabled:opacity-50 text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer"
              >
                <span>{isNavigatingNeighbor ? 'Đang tải...' : 'Chương sau'}</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            ) : (
              <div />
            )}
          </div>
        </div>

        {/* Comments Section */}
        <CommentsSection novelId={novel.id} chapterId={chapter.id} chapterNumber={chapter.number} user={user} />
      </article>

      {/* Quick Chapter Drawer (Phân trang 50 chương mỗi tab - chỉ tải khi mở) */}
      {showChapterDrawer && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex justify-end">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 h-full p-6 flex flex-col shadow-2xl animate-in slide-in-from-right duration-200">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-base font-bold text-slate-800 dark:text-slate-200 flex items-center gap-2">
                <List className="w-4 h-4 text-blue-600" />
                Mục lục chương ({totalExpectedChapters})
              </h3>
              <button
                onClick={() => setShowChapterDrawer(false)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-white p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {totalDrawerChunks > 1 && (
              <div className="flex items-center gap-1.5 overflow-x-auto py-3 border-b border-slate-100 dark:border-slate-800 chapter-range-scrollbar">
                {Array.from({ length: totalDrawerChunks }, (_, i) => {
                  const start = i * DRAWER_CHUNK_SIZE + 1;
                  const end = Math.min((i + 1) * DRAWER_CHUNK_SIZE, totalExpectedChapters || (i + 1) * DRAWER_CHUNK_SIZE);
                  return (
                    <button
                      key={i}
                      type="button"
                      onClick={() => {
                        setDrawerRangeIndex(i);
                        loadDrawerPage(i);
                      }}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap flex-shrink-0 cursor-pointer transition-colors ${
                        drawerRangeIndex === i
                          ? 'bg-blue-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      {start}-{end}
                    </button>
                  );
                })}
              </div>
            )}

            <div className="flex-1 overflow-y-auto py-4 space-y-1.5 pr-2 chapter-list-scrollbar">
              {isLoadingDrawerPage ? (
                <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400 flex flex-col items-center gap-2">
                  <div className="animate-spin w-5 h-5 border-2 border-blue-500 border-t-transparent rounded-full" />
                  <span>Đang tải danh sách chương...</span>
                </div>
              ) : (
                drawerVisibleChapters.map((c) => {
                  const unlocked =
                    !c.isVip ||
                    isFullBookUnlocked ||
                    (user?.unlockedChapters?.[novel?.id] || []).includes(c.id);
                  const cScheduledPending = isOwnerOrAdmin && isChapterScheduledPending(c);
                  return (
                    <button
                      key={c.id}
                      onClick={() => {
                        onSelectChapter({ ...novel, chapters: safeChapters }, c);
                        setShowChapterDrawer(false);
                      }}
                      className={`w-full text-left p-2.5 rounded-xl text-xs transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                        c.id === chapter.id
                          ? 'bg-blue-600 text-white font-semibold'
                          : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <span className="truncate pr-1">{c.title}</span>
                      <span className="flex items-center gap-1.5 flex-shrink-0">
                        {cScheduledPending && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                            {formatScheduleShort(getChapterPublishAt(c))}
                          </span>
                        )}
                        {c.isVip && !unlocked && (
                          <Lock className="w-3 h-3 text-rose-500 flex-shrink-0" />
                        )}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
