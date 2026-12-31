import React, { createContext, useContext, useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { Chapter, Novel, ReadingProgress, UserProfile } from '../types';
import {
  AudioChunk,
  DEFAULT_CHUNK_MAX_LENGTH,
  DEFAULT_CHUNK_MIN_LENGTH,
  DEFAULT_FIRST_CHUNK_MAX_LENGTH,
  DEFAULT_FIRST_CHUNK_MIN_LENGTH,
  chunkChapterContent,
  cleanTextForTTS,
  splitTextForDeviceSpeech,
} from '../utils/audioChunker';
import { backgroundAudioManager } from '../utils/backgroundAudio';
import {
  normalizeEdgeVoiceId,
  isDeviceFallbackVoice,
  getMatchingBrowserVoice,
  subscribeBrowserVoicesChanged,
  getNovelVoiceAvailability,
  resolveEffectiveVoiceForNovel,
  getChapterAudioUrl,
  isUserOwnerOrAdmin,
  isChapterVisibleToReader,
  formatScheduleFull,
  getChapterPublishAt,
  canAccessChapterAudio,
  isChapterVip,
  VIP_AUDIO_BLOCKED_MESSAGE,
  VIP_AUDIO_CURRENT_LOCKED_MESSAGE,
} from '../utils/rulesAndVoices';
import { safeGetItem, safeSetItem, safeJsonParse } from '../utils/safeStorage';
import {
  fetchFullChapterContent,
  fetchSingleChapterMetadata,
  scheduleReadingHistorySyncToFirestore,
} from '../firebase/services';
import { useAuth } from './AuthContext';

const CHUNK_MIN_LEN = DEFAULT_CHUNK_MIN_LENGTH;
const CHUNK_MAX_LEN = DEFAULT_CHUNK_MAX_LENGTH;
const LISTENING_PROGRESS_STORAGE_KEY = 'daotam_listening_progress';
const LISTENING_CHUNK_MAP_STORAGE_KEY = 'daotam_listening_chunk_map';
const AUDIO_PLAYBACK_RATE_STORAGE_KEY = 'daotam_audio_playback_rate';
const MP3_RESUME_POSITIONS_STORAGE_KEY = 'daotam_mp3_positions';
const MP3_POSITION_SAVE_THROTTLE_MS = 5000;
const MP3_POSITION_MAX_ENTRIES = 150;
const NETWORK_RECOVERY_RETRY_DELAYS_MS = [1200, 2500, 4000, 6000];
const NETWORK_RECOVERY_MAX_RETRIES = NETWORK_RECOVERY_RETRY_DELAYS_MS.length;
const MAX_SPEECH_SEGMENT_RETRIES = 2;
const PREFETCH_CHAPTER_SESSION_PREFIX = 'daotam_prefetch_ch_v1_';
const AUDIO_FOLLOW_TEXT_STORAGE_KEY = 'daotam_audio_follow_text';
const SRT_FETCH_TIMEOUT_MS = 3000;

export interface SrtCue {
  start: number;
  end: number;
  text: string;
}

// Cache kết quả tải file .srt trong RAM (bao gồm cả null khi 404/CORS/lỗi mạng) để mỗi URL MP3 chỉ fetch tối đa 1 lần duy nhất
const srtCueCache = new Map<string, SrtCue[] | null>();

function deriveSrtUrlFromMp3Url(rawMp3Url: string): string | null {
  const trimmed = (rawMp3Url || '').trim();
  if (!trimmed || trimmed.startsWith('blob:') || trimmed.startsWith('data:')) {
    return null;
  }
  try {
    const baseOrigin =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : 'https://daotam.vn';
    let parsed = new URL(trimmed, baseOrigin);
    if (parsed.pathname === '/api/mp3-proxy') {
      const inner = (parsed.searchParams.get('url') || '').trim();
      if (!inner) return null;
      parsed = new URL(inner, baseOrigin);
    }
    parsed.search = '';
    parsed.hash = '';
    if (!/\.mp3$/i.test(parsed.pathname)) {
      return null;
    }
    parsed.pathname = parsed.pathname.replace(/\.mp3$/i, '.srt');
    return parsed.toString();
  } catch {
    return null;
  }
}

function parseSrtTimestampToSeconds(
  hoursStr: string | undefined,
  minutesStr: string,
  secondsStr: string,
  msStr: string
): number {
  const hours = hoursStr ? parseInt(hoursStr, 10) : 0;
  const minutes = parseInt(minutesStr, 10);
  const seconds = parseInt(secondsStr, 10);
  const millis = parseInt(msStr.padEnd(3, '0').slice(0, 3), 10);
  if (
    !Number.isFinite(hours) ||
    !Number.isFinite(minutes) ||
    !Number.isFinite(seconds) ||
    !Number.isFinite(millis)
  ) {
    return NaN;
  }
  return hours * 3600 + minutes * 60 + seconds + millis / 1000;
}

function parseSrtContent(raw: string): SrtCue[] {
  if (!raw || !raw.includes('-->')) return [];
  const normalized = raw
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim();
  if (!normalized) return [];

  const blocks = normalized.split(/\n{2,}/);
  const timecodeRegex =
    /(?:(\d{1,2}):)?(\d{1,2}):(\d{2})[,.](\d{1,3})\s*-->\s*(?:(\d{1,2}):)?(\d{1,2}):(\d{2})[,.](\d{1,3})/;
  const cues: SrtCue[] = [];

  for (const block of blocks) {
    const lines = block
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    if (lines.length < 2) continue;

    let timeLineIdx = -1;
    let match: RegExpMatchArray | null = null;
    for (let i = 0; i < Math.min(lines.length, 3); i++) {
      const m = lines[i].match(timecodeRegex);
      if (m) {
        timeLineIdx = i;
        match = m;
        break;
      }
    }
    if (!match || timeLineIdx < 0) continue;

    const start = parseSrtTimestampToSeconds(match[1], match[2], match[3], match[4]);
    const end = parseSrtTimestampToSeconds(match[5], match[6], match[7], match[8]);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) continue;

    const text = lines
      .slice(timeLineIdx + 1)
      .join(' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!text) continue;

    cues.push({ start, end, text });
  }

  cues.sort((a, b) => a.start - b.start);
  return cues;
}

interface PrefetchedNextChapter {
  novelId: string;
  chapter: Chapter;
  resolvedVoice: string;
  mp3Url: string;
  chunks: QueuedAudioChunk[];
}

function readPrefetchedChapterFromSession(novelId: string, chapterId: string): Partial<Chapter> | null {
  if (typeof window === 'undefined' || !novelId || !chapterId) return null;
  try {
    const raw = window.sessionStorage.getItem(`${PREFETCH_CHAPTER_SESSION_PREFIX}${novelId}::${chapterId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      const content = typeof (parsed as Partial<Chapter>).content === 'string' ? (parsed as Partial<Chapter>).content!.trim() : '';
      if (!content) {
        try {
          window.sessionStorage.removeItem(`${PREFETCH_CHAPTER_SESSION_PREFIX}${novelId}::${chapterId}`);
        } catch {}
        return null;
      }
      return parsed as Partial<Chapter>;
    }
  } catch {}
  return null;
}

function clearAllPrefetchedChaptersFromSession(): void {
  if (typeof window === 'undefined') return;
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.sessionStorage.length; i++) {
      const k = window.sessionStorage.key(i);
      if (k && k.startsWith(PREFETCH_CHAPTER_SESSION_PREFIX)) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach((k) => {
      try {
        window.sessionStorage.removeItem(k);
      } catch {}
    });
  } catch {}
}

function writePrefetchedChapterToSession(novelId: string, chapter: Chapter): void {
  if (typeof window === 'undefined' || !novelId || !chapter?.id) return;
  if (typeof chapter.content !== 'string' || chapter.content.trim().length === 0) return;
  // Tuyệt đối không lưu link MP3 của chương VIP vào sessionStorage để tránh rò rỉ URL qua tài khoản khác
  const skipAudioUrls = isChapterVip(chapter);
  try {
    const key = `${PREFETCH_CHAPTER_SESSION_PREFIX}${novelId}::${chapter.id}`;
    const payload: Partial<Chapter> = {
      id: chapter.id,
      number: chapter.number,
      title: chapter.title,
      slug: chapter.slug,
      content: chapter.content,
      wordCount: chapter.wordCount,
      ...(skipAudioUrls
        ? {}
        : {
            audioUrl: chapter.audioUrl,
            audioUrlMale: chapter.audioUrlMale,
            audioUrlFemale: chapter.audioUrlFemale,
            mp3Url: chapter.mp3Url,
            maleAudioUrl: chapter.maleAudioUrl,
            audio: chapter.audio,
            femaleAudioUrl: chapter.femaleAudioUrl,
            mp3Female: chapter.mp3Female,
          }),
    };
    window.sessionStorage.setItem(key, JSON.stringify(payload));
  } catch {}
}

export type SleepTimerMode = 'off' | '15' | '30' | '60' | 'end_of_chapter';

interface StoredMp3PositionEntry {
  time: number;
  updatedAt: number;
}

function readMp3PositionsMap(): Record<string, StoredMp3PositionEntry> {
  try {
    const raw = safeGetItem(MP3_RESUME_POSITIONS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      return parsed as Record<string, StoredMp3PositionEntry>;
    }
  } catch {}
  return {};
}

function makeMp3ResumeKey(chapterId: string, mp3Url?: string | null): string {
  const cleanUrl = (mp3Url || '').trim();
  return cleanUrl ? `${chapterId}:::${cleanUrl}` : chapterId;
}

function readMp3SavedPosition(chapterId?: string | null, mp3Url?: string | null): number {
  if (!chapterId) return 0;
  const map = readMp3PositionsMap();
  const specificKey = makeMp3ResumeKey(chapterId, mp3Url);
  const entry = map[specificKey] || map[chapterId];
  const sec = typeof entry === 'number' ? entry : Number(entry?.time || 0);
  return Number.isFinite(sec) && sec > 0 ? sec : 0;
}

function saveMp3Position(
  chapterId: string | null | undefined,
  seconds: number,
  mp3Url?: string | null
): void {
  if (!chapterId || !Number.isFinite(seconds) || seconds <= 1) return;
  try {
    const map = readMp3PositionsMap();
    const key = makeMp3ResumeKey(chapterId, mp3Url);
    map[key] = { time: Math.floor(seconds), updatedAt: Date.now() };
    const entries = Object.entries(map);
    if (entries.length > MP3_POSITION_MAX_ENTRIES) {
      entries.sort((a, b) => (b[1]?.updatedAt || 0) - (a[1]?.updatedAt || 0));
      const trimmed: Record<string, StoredMp3PositionEntry> = {};
      for (const [k, v] of entries.slice(0, MP3_POSITION_MAX_ENTRIES)) {
        trimmed[k] = v;
      }
      safeSetItem(MP3_RESUME_POSITIONS_STORAGE_KEY, JSON.stringify(trimmed));
      return;
    }
    safeSetItem(MP3_RESUME_POSITIONS_STORAGE_KEY, JSON.stringify(map));
  } catch {}
}

function clearMp3SavedPosition(chapterId?: string | null, mp3Url?: string | null): void {
  if (!chapterId) return;
  try {
    const map = readMp3PositionsMap();
    let changed = false;
    const specificKey = makeMp3ResumeKey(chapterId, mp3Url);
    if (Object.prototype.hasOwnProperty.call(map, specificKey)) {
      delete map[specificKey];
      changed = true;
    }
    if (Object.prototype.hasOwnProperty.call(map, chapterId)) {
      delete map[chapterId];
      changed = true;
    }
    if (changed) {
      safeSetItem(MP3_RESUME_POSITIONS_STORAGE_KEY, JSON.stringify(map));
    }
  } catch {}
}

function isAbortLikeError(err: any): boolean {
  if (!err) return false;
  const name = String(err?.name || '');
  const msg = String(err?.message || '');
  return name === 'AbortError' || /AbortError|interrupted/i.test(msg);
}

function isValidAudioUrl(raw?: string | null): string {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('/') || trimmed.startsWith('blob:')) {
    return trimmed;
  }
  return '';
}

export function resolveChapterVoiceAudioUrl(
  chapter?: Chapter | null,
  voiceId?: string
): string {
  if (!chapter) return '';
  const normalized = normalizeEdgeVoiceId(voiceId);
  if (isDeviceFallbackVoice(normalized)) {
    return '';
  }
  const voiceKey: 'male' | 'female' =
    normalized === 'vi-VN-HoaiMyNeural' ? 'female' : 'male';
  return isValidAudioUrl(getChapterAudioUrl(chapter, voiceKey));
}

function isIosOrSafariBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/iPad|iPhone|iPod/i.test(ua)) return true;
  if (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1) return true;
  if (/^((?!chrome|android|crios|fxios|edg).)*safari/i.test(ua)) return true;
  return false;
}

function isProxySupportedMp3Url(rawUrl: string): boolean {
  const clean = (rawUrl || '').trim();
  if (!clean || clean.startsWith('blob:') || clean.startsWith('/api/mp3-proxy')) return false;
  try {
    const parsed = new URL(clean);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.trim().toLowerCase().replace(/\.$/, '');
    if (!host) return false;
    if (host === 'github.com' || host === 'www.github.com') return true;
    if (host === 'githubusercontent.com' || host.endsWith('.githubusercontent.com')) return true;
    if (host === 'cdn.jsdelivr.net' || host === 'fastly.jsdelivr.net' || host === 'gcore.jsdelivr.net') return true;
    if (host === 'files.catbox.moe' || host === 'litter.catbox.moe') return true;
    if (host === 'firebasestorage.googleapis.com' || host === 'storage.googleapis.com') return true;
    if (host.endsWith('.r2.dev') && host.length > '.r2.dev'.length) return true;
    if (host.endsWith('.backblazeb2.com') && host.length > '.backblazeb2.com'.length) return true;
    if (host.endsWith('.b-cdn.net') && host.length > '.b-cdn.net'.length) return true;
    return false;
  } catch {
    return false;
  }
}

function buildMp3ProxyPlaybackUrl(rawUrl: string): string | null {
  if (!isProxySupportedMp3Url(rawUrl)) return null;
  return `/api/mp3-proxy?url=${encodeURIComponent(rawUrl.trim())}`;
}

function appendSafeMp3RetryParam(url: string, attempt: number): string {
  const clean = (url || '').trim();
  if (!clean || attempt < 2) return clean;
  // Không gắn thêm query param lên presigned URL (S3/R2/GCS) kẻo làm sai chữ ký
  if (/X-Amz-Signature|Signature=|GoogleAccessId/i.test(clean) || clean.startsWith('blob:')) {
    return clean;
  }
  const sep = clean.includes('?') ? '&' : '?';
  return `${clean}${sep}_ar=${attempt}_${Date.now()}`;
}

/**
 * Chọn URL phát MP3 tối ưu theo nền tảng và lần thử:
 * - iPhone / iPad / Safari: ưu tiên phát qua /api/mp3-proxy ngay từ lần đầu (chuẩn Content-Type: audio/mpeg + HTTP 206 Partial Content),
 *   và luân phiên fallback về link trực tiếp ở các lần retry chẵn nếu môi trường không có backend proxy.
 * - Android / Chrome / PC: ưu tiên phát trực tiếp để tối ưu tốc độ, và tự chuyển sang /api/mp3-proxy ở lần retry lẻ nếu link gốc lỗi header/CDN >20MB.
 */
function resolveEffectiveMp3LoadUrl(
  rawUrl: string,
  retryAttempt: number,
  forceReload: boolean
): string {
  const clean = (rawUrl || '').trim();
  if (!clean) return '';

  const proxyUrl = buildMp3ProxyPlaybackUrl(clean);
  const preferProxy = isIosOrSafariBrowser();
  let chosen = clean;

  if (proxyUrl) {
    if (preferProxy) {
      // iOS/Safari: attempt 0, 1, 3 dùng proxy chuẩn 206 + audio/mpeg; attempt 2, 4 dự phòng link trực tiếp
      const useDirectFallback = retryAttempt > 0 && retryAttempt % 2 === 0;
      chosen = useDirectFallback ? clean : proxyUrl;
    } else {
      // Android/PC: attempt 0, 2, 4 dùng trực tiếp; attempt 1, 3 dự phòng qua proxy (tránh lỗi file >20MB hoặc CORS)
      const useProxyFallback = retryAttempt % 2 === 1;
      chosen = useProxyFallback ? proxyUrl : clean;
    }
  }

  return forceReload ? appendSafeMp3RetryParam(chosen, retryAttempt) : chosen;
}

function clearNextMp3PreloadLink(): void {
  if (typeof document === 'undefined') return;
  try {
    const existing = document.getElementById('daotam-next-mp3-preload');
    if (existing && existing.parentNode) {
      existing.parentNode.removeChild(existing);
    }
  } catch {}
}

function preloadNextMp3LinkHint(mp3Url: string): void {
  const cleanUrl = resolveEffectiveMp3LoadUrl((mp3Url || '').trim(), 0, false);
  if (typeof document === 'undefined' || !cleanUrl) return;
  try {
    const existingId = 'daotam-next-mp3-preload';
    let link = document.getElementById(existingId) as HTMLLinkElement | null;
    if (!link) {
      link = document.createElement('link');
      link.id = existingId;
      link.rel = 'preload';
      link.as = 'audio';
      link.removeAttribute('crossorigin');
      document.head.appendChild(link);
    }
    link.removeAttribute('crossorigin');
    if (link.href !== cleanUrl) {
      link.href = cleanUrl;
    }
  } catch {}
}

interface QueuedAudioChunk extends AudioChunk {
  novelId: string;
  chapterId: string;
  chapterNumber: number;
  chapterTitle: string;
  chapterSlug?: string;
  chapterChunkIndex: number;
  chapterTotalChunks: number;
}

function formatChapterTitleForTTS(chapter: { number: number; title?: string }): string {
  const raw = (chapter.title || '').trim();
  if (!raw) return `Chương ${chapter.number}`;
  if (/^chương\s+\d+/i.test(raw)) return raw;
  return `Chương ${chapter.number}: ${raw}`;
}

function buildChapterQueuedChunks(
  novelId: string,
  chapter: Chapter,
  chapterContent: string
): QueuedAudioChunk[] {
  if (!chapterContent || !chapterContent.trim()) return [];
  const rawTitle = cleanTextForTTS(formatChapterTitleForTTS(chapter)).replace(/[.?!…]+$/, '');
  const chapterTitle = rawTitle || `Chương ${chapter.number}`;
  const fullTextToRead = chapterTitle + '.\n\n' + chapterContent;
  const parsed = chunkChapterContent(
    fullTextToRead,
    CHUNK_MIN_LEN,
    CHUNK_MAX_LEN,
    DEFAULT_FIRST_CHUNK_MIN_LENGTH,
    DEFAULT_FIRST_CHUNK_MAX_LENGTH
  );
  const total = parsed?.length || 0;
  return (parsed || []).map((c, idx) => ({
    ...c,
    id: idx,
    novelId,
    chapterId: chapter.id,
    chapterNumber: chapter.number,
    chapterTitle: chapter.title || chapterTitle,
    chapterSlug: chapter.slug,
    chapterChunkIndex: idx,
    chapterTotalChunks: total,
  }));
}

export interface AudioContextType {
  activeNovel: Novel | null;
  activeChapter: Chapter | null;
  isAudioMode: boolean;
  isDirectMp3: boolean;
  activeMp3Url: string | null;
  srtCues: SrtCue[] | null;
  followTextEnabled: boolean;
  mp3CurrentTime: number;
  mp3Duration: number;
  isPlaying: boolean;
  isLoading: boolean;
  audioError: string | null;
  fallbackNotice: string | null;
  currentChunkIndex: number;
  totalChunks: number;
  chunks: AudioChunk[];
  currentChunk: AudioChunk | null;
  currentChunkText: string;
  voiceId: string;
  availableVoiceIds: string[];
  playbackRate: number;
  progress: number;
  autoNext: boolean;
  sleepTimerMode: SleepTimerMode;
  sleepTimerRemainingSec: number | null;
  networkStatusMessage: string | null;
  isBarVisible: boolean;
  isMinimized: boolean;
  registerProgressBarRef: (el: HTMLDivElement | null) => void;
  playChapter: (
    novel: Novel,
    chapter: Chapter,
    autoStart?: boolean,
    chapterList?: Chapter[],
    userExplicitAction?: boolean,
    options?: { isAutoAdvance?: boolean; startChunkIndex?: number; startFromBeginning?: boolean }
  ) => Promise<void>;
  setAudioMode: (enabled: boolean) => void;
  togglePlay: () => void;
  play: (startIndex?: number) => Promise<void>;
  pause: () => void;
  resume: () => Promise<void>;
  retryCurrentChunk: () => Promise<void>;
  stop: () => void;
  skipNext: () => Promise<void>;
  skipPrev: () => Promise<void>;
  seekToChunk: (index: number) => Promise<void>;
  seekToTime: (seconds: number) => void;
  setVoiceId: (voice: string) => void;
  setPlaybackRate: (rate: number) => void;
  setAutoNext: (auto: boolean) => void;
  setFollowTextEnabled: (enabled: boolean) => void;
  setSleepTimer: (mode: SleepTimerMode) => void;
  setIsBarVisible: (visible: boolean) => void;
  setIsMinimized: (minimized: boolean) => void;
  clearAudioError: () => void;
  clearFallbackNotice: () => void;
  vipBlockedTarget: { novel: Novel; chapter: Chapter; isNextChapter: boolean } | null;
  clearVipBlockedTarget: () => void;
  closeBar: () => void;
  playNextChapter: () => Promise<void>;
  playPrevChapter: () => Promise<void>;
}

const AudioContext = createContext<AudioContextType | null>(null);

export const AudioProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, setUser, loading: authLoading } = useAuth();
  const userRef = useRef<UserProfile | null>(user);
  const authLoadingRef = useRef<boolean>(authLoading);
  const prevAuthUidRef = useRef<string | null>(null);
  const isStoppingForVipRef = useRef<boolean>(false);
  const [vipBlockedTarget, setVipBlockedTarget] = useState<{
    novel: Novel;
    chapter: Chapter;
    isNextChapter: boolean;
  } | null>(null);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  useEffect(() => {
    authLoadingRef.current = authLoading;
  }, [authLoading]);

  const currentAuthUid =
    user && user.isLoggedIn && user.id && user.id !== 'guest' ? String(user.id) : '';
  const lastSyncedDbSignatureRef = useRef<string>('');
  const lastSyncedFirestoreChapterRef = useRef<string>('');

  const [isMounted, setIsMounted] = useState<boolean>(false);
  const [activeNovel, setActiveNovel] = useState<Novel | null>(null);
  const [activeChapter, setActiveChapter] = useState<Chapter | null>(null);
  const [chaptersList, setChaptersList] = useState<Chapter[]>([]);
  const [chunks, setChunks] = useState<QueuedAudioChunk[]>([]);
  const [currentChunkIndex, setCurrentChunkIndex] = useState<number>(-1);
  const [isAudioMode, setIsAudioMode] = useState<boolean>(false);
  const [isDirectMp3, setIsDirectMp3] = useState<boolean>(false);
  const [activeMp3Url, setActiveMp3Url] = useState<string | null>(null);
  const [srtCues, setSrtCues] = useState<SrtCue[] | null>(null);
  const [followTextEnabled, setFollowTextEnabledState] = useState<boolean>(() => {
    const saved = safeGetItem(AUDIO_FOLLOW_TEXT_STORAGE_KEY);
    return saved !== 'false';
  });
  const [mp3CurrentTime, setMp3CurrentTime] = useState<number>(0);
  const [mp3Duration, setMp3Duration] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);
  const [voiceId, setVoiceIdState] = useState<string>('vi-VN-NamMinhNeural');
  const [playbackRate, setPlaybackRateState] = useState<number>(1.0);
  const [autoNext, setAutoNextState] = useState<boolean>(true);
  const [sleepTimerMode, setSleepTimerModeState] = useState<SleepTimerMode>('off');
  const [sleepTimerRemainingSec, setSleepTimerRemainingSec] = useState<number | null>(null);
  const [networkStatusMessage, setNetworkStatusMessage] = useState<string | null>(null);
  const [isBarVisible, setIsBarVisibleState] = useState<boolean>(false);
  const [isMinimized, setIsMinimized] = useState<boolean>(false);

  const setFollowTextEnabled = useCallback((enabled: boolean) => {
    setFollowTextEnabledState(enabled);
    safeSetItem(AUDIO_FOLLOW_TEXT_STORAGE_KEY, enabled ? 'true' : 'false');
  }, []);

  // Tự động kiểm tra file phụ đề .srt cùng tên với link MP3 (ĐÚNG 1 LẦN / URL MP3, timeout 3s, lưu cache RAM kể cả khi 404/CORS)
  useEffect(() => {
    if (!activeMp3Url) {
      setSrtCues((prev) => (prev === null ? prev : null));
      return;
    }

    const srtUrl = deriveSrtUrlFromMp3Url(activeMp3Url);
    if (!srtUrl) {
      setSrtCues((prev) => (prev === null ? prev : null));
      return;
    }

    if (srtCueCache.has(srtUrl)) {
      const cached = srtCueCache.get(srtUrl) ?? null;
      setSrtCues((prev) => (prev === cached ? prev : cached));
      return;
    }

    let isCancelled = false;
    let didTimeout = false;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => {
      didTimeout = true;
      try {
        controller.abort();
      } catch {}
    }, SRT_FETCH_TIMEOUT_MS);

    setSrtCues((prev) => (prev === null ? prev : null));

    fetch(srtUrl, { method: 'GET', signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) {
          srtCueCache.set(srtUrl, null);
          if (!isCancelled) {
            setSrtCues(null);
          }
          return;
        }
        const rawText = await res.text();
        const parsed = parseSrtContent(rawText);
        const result = parsed.length > 0 ? parsed : null;
        srtCueCache.set(srtUrl, result);
        if (!isCancelled) {
          setSrtCues(result);
        }
      })
      .catch(() => {
        if (!isCancelled || didTimeout) {
          srtCueCache.set(srtUrl, null);
        }
        if (!isCancelled) {
          setSrtCues(null);
        }
      })
      .finally(() => {
        clearTimeout(timeoutId);
      });

    return () => {
      isCancelled = true;
      clearTimeout(timeoutId);
      try {
        controller.abort();
      } catch {}
    };
  }, [activeMp3Url]);

  const setIsBarVisible = useCallback((visible: boolean) => {
    setIsBarVisibleState(visible);
    safeSetItem('daotam_audio_bar_visible', visible ? 'true' : 'false');
    if (!visible) {
      safeSetItem('daotam_audio_active', 'false');
    }
  }, []);

  const hasRestoredSettingsRef = useRef<boolean>(false);
  const hasInitializedAudioRef = useRef<boolean>(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const activeChunkTokenRef = useRef<string>('');
  const prefetchAbortRef = useRef<AbortController | null>(null);

  const queueChunksRef = useRef<QueuedAudioChunk[]>([]);
  const activeQueueIndexRef = useRef<number>(-1);

  const progressBarElRef = useRef<HTMLDivElement | null>(null);
  const rafIdRef = useRef<number | null>(null);

  const isAudioModeRef = useRef<boolean>(false);
  const isDirectMp3Ref = useRef<boolean>(false);
  const lastMp3TimeUiUpdateRef = useRef<number>(0);
  const isPlaybackActiveRef = useRef<boolean>(false);
  const currentChunkIndexRef = useRef<number>(-1);
  const chunksRef = useRef<QueuedAudioChunk[]>([]);
  const voiceIdRef = useRef<string>('vi-VN-NamMinhNeural');
  const selectedVoiceRef = useRef<string>('vi-VN-NamMinhNeural');
  const preferredVoiceIdRef = useRef<string>('vi-VN-NamMinhNeural');
  const isUserExplicitDeviceVoiceRef = useRef<boolean>(false);
  const explicitChapterVoiceRef = useRef<{ chapterKey: string; voiceId: string } | null>(null);
  const playbackRateRef = useRef<number>(1.0);
  const autoNextRef = useRef<boolean>(true);
  const activeNovelRef = useRef<Novel | null>(null);
  const activeChapterRef = useRef<Chapter | null>(null);
  const currentChapterRef = useRef<Chapter | null>(null);
  const chaptersListRef = useRef<Chapter[]>([]);
  const isBarVisibleRef = useRef<boolean>(false);
  const audioErrorRef = useRef<string | null>(null);
  const playbackSessionIdRef = useRef<number>(0);
  const isAdvancingChapterRef = useRef<boolean>(false);
  const isAdvancingRef = useRef<boolean>(false);
  const isLoadingRef = useRef<boolean>(false);
  const advanceLockTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const advanceErrorRetryCountRef = useRef<number>(0);
  const lastAutoAdvancedRef = useRef<{ key: string; at: number } | null>(null);

  useEffect(() => {
    isLoadingRef.current = isLoading;
  }, [isLoading]);

  const activeUtteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const selectedBrowserVoiceRef = useRef<SpeechSynthesisVoice | null>(null);
  const speechKeepAliveRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const speechResumeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const speechVoiceWaitUnsubRef = useRef<(() => void) | null>(null);

  const preparedChaptersRef = useRef<Map<string, QueuedAudioChunk[]>>(new Map());
  const preloadPromisesRef = useRef<Map<string, Promise<QueuedAudioChunk[]>>>(new Map());
  const nextChapterRef = useRef<PrefetchedNextChapter | null>(null);
  const nextAudioUrlRef = useRef<string>('');
  const prefetchedIdRef = useRef<string>('');
  const prefetchedIdsRef = useRef<Set<string>>(new Set());
  const directMp3PreloadedForRef = useRef<Set<string>>(new Set());
  const warmedMp3UrlsRef = useRef<Set<string>>(new Set());
  const missingChapterLookupRef = useRef<Set<string>>(new Set());
  const inFlightChapterLoadKeyRef = useRef<string | null>(null);

  const activeAudioChapterIdRef = useRef<string | null>(null);
  const activeAudioSrcRef = useRef<string | null>(null);

  const lastMp3PosSavedAtRef = useRef<number>(0);
  const lastKnownMp3TimeRef = useRef<number>(0);
  const networkLostTimeRef = useRef<number>(0);
  const networkRetryCountRef = useRef<number>(0);
  const networkRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mp3StallDebounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const waitingForOnlineRef = useRef<boolean>(false);
  const mp3RetryHandlerRef = useRef<(() => void) | null>(null);
  const pendingVisibilityRecoveryRef = useRef<{
    novelId: string;
    chapterId: string;
    voiceId: string;
    resumeAtSeconds: number;
    mode?: 'mp3' | 'device-tts';
    queueIndex?: number;
  } | null>(null);
  const isVisibilityRecoveringRef = useRef<boolean>(false);

  const sleepTimerModeRef = useRef<SleepTimerMode>('off');
  const sleepTimerEndAtRef = useRef<number | null>(null);
  const sleepTimerIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const playChunkRef = useRef<(queueIndex: number) => Promise<void>>(async () => {});
  const playDirectMp3UrlRef = useRef<
    (
      novel: Novel,
      chapter: Chapter,
      mp3Url: string,
      sessionNonce: number,
      options?: {
        isAutoAdvance?: boolean;
        forceReload?: boolean;
        resumeAtSeconds?: number;
        alreadyStartedSync?: boolean;
        syncPlayPromise?: Promise<void>;
        startFromBeginning?: boolean;
      }
    ) => Promise<void>
  >(async () => {});
  const playNextChapterRef = useRef<() => Promise<void>>(async () => {});
  const playPrevChapterRef = useRef<() => Promise<void>>(async () => {});
  const autoAdvanceNextChapterRef = useRef<() => Promise<void>>(async () => {});
  const handleNextRef = useRef<() => Promise<void>>(async () => {});
  const handlePrevRef = useRef<() => Promise<void>>(async () => {});
  const skipNextRef = useRef<() => Promise<void>>(async () => {});
  const skipPrevRef = useRef<() => Promise<void>>(async () => {});
  const seekToTimeRef = useRef<(seconds: number) => void>(() => {});
  const pauseRef = useRef<() => void>(() => {});
  const resumeRef = useRef<() => Promise<void>>(async () => {});
  const preloadNextChapterRef = useRef<() => void>(() => {});
  const isChapterPlayableNowRef = useRef<(novel: Novel | null, chapter: Chapter | null) => boolean>(
    () => false
  );
  const getLockedSelectedVoiceRef = useRef<() => string>(() => 'vi-VN-NamMinhNeural');
  const ensureChapterMp3HydratedRef = useRef<
    (
      novel: Novel,
      chapter: Chapter,
      requestedVoice?: string,
      options?: { forceFetch?: boolean }
    ) => Promise<{ chapter: Chapter; mp3Url: string; resolvedVoice: string }>
  >(async (_novel, chapter) => ({
    chapter,
    mp3Url: '',
    resolvedVoice: 'vi-VN-NamMinhNeural',
  }));
  const playChapterRef = useRef<
    (
      novel: Novel,
      chapter: Chapter,
      autoStart?: boolean,
      chapterList?: Chapter[],
      userExplicitAction?: boolean,
      options?: { isAutoAdvance?: boolean; startChunkIndex?: number; startFromBeginning?: boolean }
    ) => Promise<void>
  >(async () => {});

  const releaseAdvanceLock = useCallback(() => {
    if (advanceLockTimerRef.current) {
      clearTimeout(advanceLockTimerRef.current);
      advanceLockTimerRef.current = null;
    }
    isAdvancingRef.current = false;
    isAdvancingChapterRef.current = false;
  }, []);

  const acquireAdvanceLock = useCallback(() => {
    if (advanceLockTimerRef.current) {
      clearTimeout(advanceLockTimerRef.current);
    }
    isAdvancingRef.current = true;
    isAdvancingChapterRef.current = true;
    // Cơ chế tự mở khóa sau 3 giây để tuyệt đối không bao giờ bị kẹt nút chuyển chương
    advanceLockTimerRef.current = setTimeout(() => {
      advanceLockTimerRef.current = null;
      isAdvancingRef.current = false;
      isAdvancingChapterRef.current = false;
    }, 3000);
  }, []);

  const saveListeningProgressLocal = useCallback(
    (novel: Novel | null, chapter: Chapter | null, chunkIdx: number) => {
      if (!novel || !chapter || chunkIdx < 0) return;
      const audio = audioRef.current;
      const liveCurrentTime =
        audio && Number.isFinite(audio.currentTime) ? Math.floor(audio.currentTime) : 0;
      const payload = {
        novelId: novel.id,
        novelTitle: novel.title,
        chapterId: chapter.id,
        chapterNumber: chapter.number,
        chapterTitle: chapter.title,
        chunkIndex: chunkIdx,
        currentTime: liveCurrentTime,
        updatedAt: Date.now(),
      };
      try {
        safeSetItem(LISTENING_PROGRESS_STORAGE_KEY, JSON.stringify(payload));
        const rawMap = safeGetItem(LISTENING_CHUNK_MAP_STORAGE_KEY);
        const parsedMap: Record<string, { chunkIndex: number; updatedAt: number }> = rawMap
          ? JSON.parse(rawMap)
          : {};
        const entryKey = `${novel.id}:::${chapter.id}`;
        delete parsedMap[entryKey];
        parsedMap[entryKey] = { chunkIndex: chunkIdx, updatedAt: Date.now() };
        const keys = Object.keys(parsedMap);
        while (keys.length > 30) {
          const oldest = keys.shift();
          if (oldest) delete parsedMap[oldest];
        }
        safeSetItem(LISTENING_CHUNK_MAP_STORAGE_KEY, JSON.stringify(parsedMap));
      } catch {}
    },
    []
  );

  const syncListeningProgressToDatabase = useCallback(
    (novel: Novel | null, chapter: Chapter | null, chunkIdx: number) => {
      if (!novel || !chapter) return;
      const safeChunkIdx = Math.max(0, chunkIdx);
      saveListeningProgressLocal(novel, chapter, safeChunkIdx);

      const currentUser = userRef.current;
      if (!currentUser || !currentUser.isLoggedIn || !currentUser.id || currentUser.id === 'guest') {
        return;
      }

      const syncSig = `${currentUser.id}:::${novel.id}:::${chapter.id}:::${safeChunkIdx}`;
      if (lastSyncedDbSignatureRef.current === syncSig) {
        return;
      }
      lastSyncedDbSignatureRef.current = syncSig;

      const total =
        (chunksRef.current || []).length ||
        (queueChunksRef.current || []).filter(
          (c) => c.chapterId === chapter.id && Number(c.chapterNumber) === Number(chapter.number)
        ).length ||
        1;
      const scrollPercentage = Math.min(
        100,
        Math.max(0, Math.round(((safeChunkIdx + 1) / Math.max(1, total)) * 100))
      );

      const progressEntry: ReadingProgress = {
        novelId: novel.id,
        novelTitle: novel.title,
        novelCover: novel.coverImage || '',
        chapterNumber: chapter.number,
        chapterTitle: chapter.title,
        chapterId: chapter.id,
        scrollPercentage,
        lastSentenceIndex: safeChunkIdx,
        lastReadAt: Date.now(),
      };

      try {
        const rawLocal = safeGetItem('daotam_reading_history');
        const parsedLocal = safeJsonParse<any[]>(rawLocal, []);
        const existingLocal: any[] = Array.isArray(parsedLocal) ? parsedLocal : [];
        const novelSlug = (novel.slug && novel.slug.trim()) || novel.id;
        const chapterSlug = chapter.slug || `chuong-${chapter.number}`;
        const localEntry = {
          ...progressEntry,
          novelSlug,
          chapterSlug,
          url: `/truyen/${encodeURIComponent(novelSlug)}/chuong/${encodeURIComponent(chapterSlug)}`,
        };
        const nextLocal = [
          localEntry,
          ...existingLocal.filter((item) => item?.novelId !== novel.id),
        ].slice(0, 20);
        safeSetItem('daotam_reading_history', JSON.stringify(nextLocal));
      } catch {}

      const chapterFirestoreKey = `${currentUser.id}:::${novel.id}:::${chapter.id}`;
      const shouldSyncToFirestore = lastSyncedFirestoreChapterRef.current !== chapterFirestoreKey;
      if (shouldSyncToFirestore) {
        lastSyncedFirestoreChapterRef.current = chapterFirestoreKey;
      }

      setUser((prev) => {
        if (!prev) return prev;
        const prevFiltered = (prev.readingHistory || []).filter(
          (item) => item.novelId !== novel.id
        );
        const nextHistory = [progressEntry, ...prevFiltered].slice(0, 50);
        // Tiến trình thời gian chỉ lưu localStorage; chỉ ghi Firestore đúng 1 lần duy nhất khi thực sự chuyển chương
        if (shouldSyncToFirestore && prev.isLoggedIn && prev.id && prev.id !== 'guest') {
          scheduleReadingHistorySyncToFirestore(
            prev.id,
            nextHistory,
            `${novel.id}::${chapter.number}`,
            4000
          );
        }
        return {
          ...prev,
          readingHistory: nextHistory,
        };
      });
    },
    [saveListeningProgressLocal, setUser]
  );

  const applyPlaybackRateLock = useCallback((audio: HTMLAudioElement | null, rate: number) => {
    if (!audio) return;
    const clamped = Math.max(0.5, Math.min(3.0, rate || 1.0));
    try {
      const anyAudio = audio as any;
      if ('preservesPitch' in audio) audio.preservesPitch = true;
      if ('mozPreservesPitch' in anyAudio) anyAudio.mozPreservesPitch = true;
      if ('webkitPreservesPitch' in anyAudio) anyAudio.webkitPreservesPitch = true;
      audio.defaultPlaybackRate = clamped;
      audio.playbackRate = clamped;
    } catch {}
  }, []);

  const updateProgressBarDomNow = useCallback((explicitPct?: number) => {
    const el = progressBarElRef.current;
    if (!el) return;
    if (typeof explicitPct === 'number') {
      el.style.width = `${Math.min(100, Math.max(0, explicitPct)).toFixed(2)}%`;
      return;
    }
    const activeAudio = audioRef.current;
    if (isDirectMp3Ref.current) {
      if (activeAudio && Number.isFinite(activeAudio.duration) && activeAudio.duration > 0) {
        const mp3Pct = Math.min(
          100,
          Math.max(0, (activeAudio.currentTime / activeAudio.duration) * 100)
        );
        el.style.width = `${mp3Pct.toFixed(2)}%`;
      } else {
        el.style.width = '0%';
      }
      return;
    }
    const queueIdx = activeQueueIndexRef.current;
    const activeChunk = (queueChunksRef.current || [])[queueIdx];
    const total = activeChunk?.chapterTotalChunks || chunksRef.current?.length || 0;
    const idx = activeChunk ? activeChunk.chapterChunkIndex : currentChunkIndexRef.current;
    if (total <= 0 || idx < 0) {
      el.style.width = '0%';
      return;
    }
    const pct = Math.min(100, Math.max(0, ((idx + 1) / total) * 100));
    el.style.width = `${pct.toFixed(2)}%`;
  }, []);

  const registerProgressBarRef = useCallback(
    (el: HTMLDivElement | null) => {
      progressBarElRef.current = el;
      updateProgressBarDomNow();
    },
    [updateProgressBarDomNow]
  );

  useEffect(() => {
    if (!isPlaying) {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      updateProgressBarDomNow();
      return;
    }

    let isRunning = true;
    const tick = () => {
      if (!isRunning) return;
      updateProgressBarDomNow();
      rafIdRef.current = requestAnimationFrame(tick);
    };
    rafIdRef.current = requestAnimationFrame(tick);

    return () => {
      isRunning = false;
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, [isPlaying, updateProgressBarDomNow]);

  const resetPrefetchAbortController = useCallback(() => {
    if (prefetchAbortRef.current) {
      try {
        prefetchAbortRef.current.abort();
      } catch {}
    }
    prefetchAbortRef.current = new AbortController();
    return prefetchAbortRef.current.signal;
  }, []);

  const clearNetworkRecoveryTimer = useCallback(() => {
    if (networkRetryTimerRef.current) {
      clearTimeout(networkRetryTimerRef.current);
      networkRetryTimerRef.current = null;
    }
    if (mp3StallDebounceTimerRef.current) {
      clearTimeout(mp3StallDebounceTimerRef.current);
      mp3StallDebounceTimerRef.current = null;
    }
    waitingForOnlineRef.current = false;
  }, []);

  const clearSleepTimer = useCallback(() => {
    if (sleepTimerIntervalRef.current) {
      clearInterval(sleepTimerIntervalRef.current);
      sleepTimerIntervalRef.current = null;
    }
    sleepTimerEndAtRef.current = null;
    sleepTimerModeRef.current = 'off';
    setSleepTimerModeState('off');
    setSleepTimerRemainingSec(null);
  }, []);

  const setSleepTimer = useCallback(
    (mode: SleepTimerMode) => {
      if (sleepTimerIntervalRef.current) {
        clearInterval(sleepTimerIntervalRef.current);
        sleepTimerIntervalRef.current = null;
      }

      if (mode === 'off') {
        sleepTimerEndAtRef.current = null;
        sleepTimerModeRef.current = 'off';
        setSleepTimerModeState('off');
        setSleepTimerRemainingSec(null);
        return;
      }

      if (mode === 'end_of_chapter') {
        sleepTimerEndAtRef.current = null;
        sleepTimerModeRef.current = 'end_of_chapter';
        setSleepTimerModeState('end_of_chapter');
        setSleepTimerRemainingSec(null);
        return;
      }

      const minutes = Number(mode);
      if (!Number.isFinite(minutes) || minutes <= 0) {
        clearSleepTimer();
        return;
      }

      const endAt = Date.now() + minutes * 60 * 1000;
      sleepTimerEndAtRef.current = endAt;
      sleepTimerModeRef.current = mode;
      setSleepTimerModeState(mode);
      setSleepTimerRemainingSec(minutes * 60);

      sleepTimerIntervalRef.current = setInterval(() => {
        const targetEnd = sleepTimerEndAtRef.current;
        if (!targetEnd) {
          clearSleepTimer();
          return;
        }
        const remaining = Math.max(0, Math.ceil((targetEnd - Date.now()) / 1000));
        if (remaining <= 0) {
          clearSleepTimer();
          if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
            try {
              window.speechSynthesis.cancel();
            } catch {}
          }
          pauseRef.current();
        } else {
          setSleepTimerRemainingSec(remaining);
        }
      }, 1000);
    },
    [clearSleepTimer]
  );

  const broadcastAudioChapterChange = useCallback((novel: Novel, chapter: Chapter) => {
    if (typeof window === 'undefined') return;
    document.title = `${formatChapterTitleForTTS(chapter)} - ${novel.title} | Đạo Tâm`;
    window.dispatchEvent(
      new CustomEvent('daotam:audio-chapter-changed', {
        detail: { novel, chapter },
      })
    );
  }, []);

  useEffect(() => {
    if (hasRestoredSettingsRef.current) return;
    hasRestoredSettingsRef.current = true;
    setIsMounted(true);

    try {
      const savedDirectRateRaw = safeGetItem(AUDIO_PLAYBACK_RATE_STORAGE_KEY);
      const savedDirectRate = savedDirectRateRaw ? Number(savedDirectRateRaw) : NaN;
      let resolvedSpeed =
        Number.isFinite(savedDirectRate) && savedDirectRate >= 0.5 && savedDirectRate <= 3.0
          ? savedDirectRate
          : NaN;

      const stored = safeGetItem('daotam_reader_settings');
      if (stored) {
        const parsed = JSON.parse(stored);
        // Tuyệt đối không giữ trạng thái 'Giọng máy' từ phiên/truyện trước đè lên MP3 của chương mới
        const rawVoice = normalizeEdgeVoiceId(
          parsed.selectedVoiceId || 'vi-VN-NamMinhNeural'
        );
        const resolvedVoice = isDeviceFallbackVoice(rawVoice)
          ? 'vi-VN-NamMinhNeural'
          : rawVoice;
        if (!Number.isFinite(resolvedSpeed)) {
          const parsedSpeed = Number(parsed.voiceSpeed);
          resolvedSpeed =
            Number.isFinite(parsedSpeed) && parsedSpeed >= 0.5 && parsedSpeed <= 3.0
              ? parsedSpeed
              : 1.0;
        }
        const resolvedAutoNext =
          parsed.autoNextChapter !== undefined ? Boolean(parsed.autoNextChapter) : true;
        isUserExplicitDeviceVoiceRef.current = false;
        explicitChapterVoiceRef.current = null;
        setVoiceIdState(resolvedVoice);
        voiceIdRef.current = resolvedVoice;
        selectedVoiceRef.current = resolvedVoice;
        preferredVoiceIdRef.current = resolvedVoice;
        setAutoNextState(resolvedAutoNext);
        autoNextRef.current = resolvedAutoNext;
        if (parsed.selectedVoiceExplicitDevice || isDeviceFallbackVoice(parsed.selectedVoiceId)) {
          try {
            safeSetItem(
              'daotam_reader_settings',
              JSON.stringify({
                ...parsed,
                selectedVoiceId: resolvedVoice,
                selectedVoiceExplicitDevice: false,
              })
            );
          } catch {}
        }
      }

      const finalSpeed = Number.isFinite(resolvedSpeed) ? resolvedSpeed : 1.0;
      setPlaybackRateState(finalSpeed);
      playbackRateRef.current = finalSpeed;

      if (safeGetItem('daotam_audio_bar_visible') === 'true') {
        setIsBarVisibleState(true);
      }
    } catch {}

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.getVoices();
      } catch {}
      return subscribeBrowserVoicesChanged(() => {
        const best = getMatchingBrowserVoice();
        if (best) selectedBrowserVoiceRef.current = best;
      });
    }
  }, []);

  useEffect(() => {
    voiceIdRef.current = voiceId;
    if (!isDeviceFallbackVoice(voiceId) || isUserExplicitDeviceVoiceRef.current) {
      selectedVoiceRef.current = voiceId;
    }
  }, [voiceId]);

  useEffect(() => {
    playbackRateRef.current = playbackRate;
    applyPlaybackRateLock(audioRef.current, playbackRate);
  }, [playbackRate, applyPlaybackRateLock]);

  useEffect(() => {
    autoNextRef.current = autoNext;
  }, [autoNext]);

  useEffect(() => {
    currentChunkIndexRef.current = currentChunkIndex;
    updateProgressBarDomNow();
  }, [currentChunkIndex, updateProgressBarDomNow]);

  useEffect(() => {
    chunksRef.current = chunks;
  }, [chunks]);

  useEffect(() => {
    activeNovelRef.current = activeNovel;
  }, [activeNovel]);

  useEffect(() => {
    activeChapterRef.current = activeChapter;
    currentChapterRef.current = activeChapter;
  }, [activeChapter]);

  useEffect(() => {
    chaptersListRef.current = chaptersList;
  }, [chaptersList]);

  useEffect(() => {
    isAudioModeRef.current = isAudioMode;
  }, [isAudioMode]);

  useEffect(() => {
    isBarVisibleRef.current = isBarVisible;
  }, [isBarVisible]);

  useEffect(() => {
    audioErrorRef.current = audioError;
  }, [audioError]);

  useEffect(() => {
    const singleAudio = audioRef.current;
    if (!singleAudio || hasInitializedAudioRef.current) return;
    hasInitializedAudioRef.current = true;

    singleAudio.removeAttribute('crossorigin');
    singleAudio.preload = 'auto';
    singleAudio.setAttribute('playsinline', 'true');
    singleAudio.setAttribute('webkit-playsinline', 'true');
    (singleAudio as any).playsInline = true;
    applyPlaybackRateLock(singleAudio, playbackRateRef.current);

    selectedBrowserVoiceRef.current = getMatchingBrowserVoice();
    const unsubscribeVoicesChanged = subscribeBrowserVoicesChanged(() => {
      selectedBrowserVoiceRef.current = getMatchingBrowserVoice();
    });

    const handleBeforeUnload = () => {
      playbackSessionIdRef.current += 1;
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {}
      }
    };

    const handlePageHide = () => {
      if (isDirectMp3Ref.current && activeChapterRef.current) {
        const curTime =
          Number.isFinite(singleAudio.currentTime) && singleAudio.currentTime > 1
            ? singleAudio.currentTime
            : lastKnownMp3TimeRef.current;
        if (curTime > 1) {
          saveMp3Position(activeChapterRef.current.id, curTime, activeAudioSrcRef.current);
        }
      }
      saveListeningProgressLocal(
        activeNovelRef.current,
        activeChapterRef.current,
        currentChunkIndexRef.current
      );
    };

    const handleOffline = () => {
      if (!isPlaybackActiveRef.current || !isDirectMp3Ref.current) return;
      const curT =
        Number.isFinite(singleAudio.currentTime) && singleAudio.currentTime > 0
          ? singleAudio.currentTime
          : lastKnownMp3TimeRef.current;
      networkLostTimeRef.current = curT;
      if (activeChapterRef.current && curT > 1) {
        saveMp3Position(activeChapterRef.current.id, curT, activeAudioSrcRef.current);
      }
      if (networkRetryTimerRef.current) {
        clearTimeout(networkRetryTimerRef.current);
        networkRetryTimerRef.current = null;
      }
      waitingForOnlineRef.current = true;
      setIsLoading(true);
      setNetworkStatusMessage('Mất kết nối, đang chờ mạng...');
    };

    const triggerForegroundAudioRecovery = (resumeOverride?: number) => {
      if (isVisibilityRecoveringRef.current) return;
      const curNovel = activeNovelRef.current;
      const curChap = activeChapterRef.current;
      if (!curNovel || !curChap) return;
      if (!isChapterPlayableNowRef.current(curNovel, curChap)) return;

      const pending = pendingVisibilityRecoveryRef.current;
      pendingVisibilityRecoveryRef.current = null;
      isVisibilityRecoveringRef.current = true;
      waitingForOnlineRef.current = false;
      networkRetryCountRef.current = 0;
      clearNetworkRecoveryTimer();
      setAudioError(null);
      setFallbackNotice(null);

      // Trường hợp đang nghe Giọng Máy (Google nữ) và bị OS ngắt khi tắt màn hình -> phát tiếp đúng câu đang nghe
      if (pending?.mode === 'device-tts' || (!isDirectMp3Ref.current && isUserExplicitDeviceVoiceRef.current)) {
        const targetQueueIdx =
          typeof pending?.queueIndex === 'number' && pending.queueIndex >= 0
            ? pending.queueIndex
            : activeQueueIndexRef.current >= 0
            ? activeQueueIndexRef.current
            : Math.max(0, currentChunkIndexRef.current);
        setNetworkStatusMessage(null);
        isPlaybackActiveRef.current = true;
        setIsPlaying(true);
        void (async () => {
          try {
            if ((queueChunksRef.current?.length || 0) > 0) {
              await playChunkRef.current(targetQueueIdx);
            } else {
              await playChapterRef.current(
                curNovel,
                curChap,
                true,
                chaptersListRef.current,
                false,
                { isAutoAdvance: false }
              );
            }
          } catch {
            // Không lặp vô hạn
          } finally {
            isVisibilityRecoveringRef.current = false;
          }
        })();
        return;
      }

      setNetworkStatusMessage('Đang tải lại audio cho chương hiện tại...');

      const lockedVoice =
        pending?.voiceId && !isDeviceFallbackVoice(pending.voiceId)
          ? pending.voiceId
          : getLockedSelectedVoiceRef.current();
      const resumeAt =
        typeof resumeOverride === 'number' && resumeOverride > 1
          ? resumeOverride
          : pending?.resumeAtSeconds && pending.resumeAtSeconds > 1
          ? pending.resumeAtSeconds
          : networkLostTimeRef.current > 1
          ? networkLostTimeRef.current
          : lastKnownMp3TimeRef.current > 1
          ? lastKnownMp3TimeRef.current
          : 0;

      void (async () => {
        try {
          const hydrated = await ensureChapterMp3HydratedRef.current(curNovel, curChap, lockedVoice);
          if (!isAudioModeRef.current && !isBarVisibleRef.current) return;
          if (hydrated.mp3Url) {
            voiceIdRef.current = hydrated.resolvedVoice;
            if (!isDeviceFallbackVoice(hydrated.resolvedVoice)) {
              selectedVoiceRef.current = hydrated.resolvedVoice;
              preferredVoiceIdRef.current = hydrated.resolvedVoice;
            }
            setVoiceIdState(hydrated.resolvedVoice);
            await playDirectMp3UrlRef.current(
              curNovel,
              hydrated.chapter,
              hydrated.mp3Url,
              ++playbackSessionIdRef.current,
              {
                isAutoAdvance: false,
                forceReload: true,
                resumeAtSeconds: resumeAt > 1 ? resumeAt : undefined,
              }
            );
          } else {
            await playChapterRef.current(
              curNovel,
              hydrated.chapter,
              true,
              chaptersListRef.current,
              false,
              { isAutoAdvance: false }
            );
          }
        } catch {
          // Không lặp vô hạn nếu mạng vẫn chưa sẵn sàng
        } finally {
          isVisibilityRecoveringRef.current = false;
        }
      })();
    };

    const handleOnline = () => {
      const hasPendingRecovery = Boolean(pendingVisibilityRecoveryRef.current);
      if (
        (!waitingForOnlineRef.current && !hasPendingRecovery) ||
        (!isPlaybackActiveRef.current && !hasPendingRecovery)
      ) {
        return;
      }
      waitingForOnlineRef.current = false;
      networkRetryCountRef.current = 0;
      setNetworkStatusMessage('Đã có mạng lại, đang tiếp tục phát...');
      if (hasPendingRecovery) {
        triggerForegroundAudioRecovery();
        return;
      }
      if (isDirectMp3Ref.current && mp3RetryHandlerRef.current) {
        mp3RetryHandlerRef.current();
      }
    };

    const handleVisibilityChange = () => {
      const isVisibleNow =
        typeof document !== 'undefined' && document.visibilityState === 'visible';

      if (isVisibleNow) {
        const pendingRecovery = pendingVisibilityRecoveryRef.current;
        const hasCurrentMp3Error = Boolean(
          isAudioModeRef.current &&
            activeNovelRef.current &&
            activeChapterRef.current &&
            (Boolean(audioErrorRef.current) ||
              (isDirectMp3Ref.current && Boolean(singleAudio.error)))
        );
        if (pendingRecovery || hasCurrentMp3Error) {
          triggerForegroundAudioRecovery();
          return;
        }
      }

      if (!isPlaybackActiveRef.current) return;
      backgroundAudioManager.ensureKeepAliveRunning();
      applyPlaybackRateLock(singleAudio, playbackRateRef.current);
      if (isDirectMp3Ref.current) {
        if (
          singleAudio.ended &&
          autoNextRef.current &&
          !isAdvancingRef.current &&
          Number.isFinite(singleAudio.currentTime) &&
          singleAudio.currentTime > 0.5
        ) {
          acquireAdvanceLock();
          void autoAdvanceNextChapterRef.current().finally(() => {
            releaseAdvanceLock();
          });
          return;
        }
        if (
          singleAudio.paused &&
          !singleAudio.ended &&
          singleAudio.readyState >= 2 &&
          Boolean(singleAudio.currentSrc || singleAudio.src)
        ) {
          singleAudio.play().catch(() => {
            if (isVisibleNow) {
              triggerForegroundAudioRecovery();
            }
          });
        } else if (
          isVisibleNow &&
          singleAudio.paused &&
          !singleAudio.ended &&
          (singleAudio.readyState < 2 || Boolean(singleAudio.error)) &&
          !isLoadingRef.current
        ) {
          triggerForegroundAudioRecovery();
          return;
        }
        backgroundAudioManager.setPlaybackState('playing');
      } else if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          if (window.speechSynthesis.paused) {
            window.speechSynthesis.resume();
          } else if (
            !window.speechSynthesis.speaking &&
            !window.speechSynthesis.pending &&
            activeQueueIndexRef.current >= 0
          ) {
            playChunkRef.current(activeQueueIndexRef.current);
          }
        } catch {}
        backgroundAudioManager.setPlaybackState('playing');
      }
      backgroundAudioManager.registerMediaSessionHandlers();
    };

    const handleRateChange = () => {
      if (!isPlaybackActiveRef.current || !isDirectMp3Ref.current) return;
      const target = Math.max(0.5, Math.min(3.0, playbackRateRef.current || 1.0));
      if (Math.abs(singleAudio.playbackRate - target) > 0.01) {
        applyPlaybackRateLock(singleAudio, target);
      }
    };

    singleAudio.addEventListener('ratechange', handleRateChange);
    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      singleAudio.removeEventListener('ratechange', handleRateChange);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      clearNetworkRecoveryTimer();
      clearSleepTimer();
      if (advanceLockTimerRef.current) {
        clearTimeout(advanceLockTimerRef.current);
        advanceLockTimerRef.current = null;
      }
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      if (prefetchAbortRef.current) {
        try {
          prefetchAbortRef.current.abort();
        } catch {}
      }
      if (isDirectMp3Ref.current && activeChapterRef.current) {
        const curTime =
          Number.isFinite(singleAudio.currentTime) && singleAudio.currentTime > 1
            ? singleAudio.currentTime
            : lastKnownMp3TimeRef.current;
        if (curTime > 1) {
          saveMp3Position(activeChapterRef.current.id, curTime, activeAudioSrcRef.current);
        }
      }
      saveListeningProgressLocal(
        activeNovelRef.current,
        activeChapterRef.current,
        currentChunkIndexRef.current
      );

      singleAudio.onended = null;
      singleAudio.onerror = null;
      singleAudio.onstalled = null;
      singleAudio.onwaiting = null;
      singleAudio.onplaying = null;
      singleAudio.ontimeupdate = null;
      singleAudio.onloadedmetadata = null;
      singleAudio.pause();
      singleAudio.removeAttribute('src');
      singleAudio.load();

      queueChunksRef.current = [];
      if (speechKeepAliveRef.current) {
        clearInterval(speechKeepAliveRef.current);
        speechKeepAliveRef.current = null;
      }
      if (speechResumeTimerRef.current) {
        clearTimeout(speechResumeTimerRef.current);
        speechResumeTimerRef.current = null;
      }
      if (activeUtteranceRef.current) {
        activeUtteranceRef.current.onstart = null;
        activeUtteranceRef.current.onend = null;
        activeUtteranceRef.current.onerror = null;
        activeUtteranceRef.current = null;
      }
      if (speechVoiceWaitUnsubRef.current) {
        try {
          speechVoiceWaitUnsubRef.current();
        } catch {}
        speechVoiceWaitUnsubRef.current = null;
      }
      if (typeof unsubscribeVoicesChanged === 'function') {
        unsubscribeVoicesChanged();
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {}
      }
      backgroundAudioManager.pauseBackgroundPlayback();
      preparedChaptersRef.current.clear();
      preloadPromisesRef.current.clear();
      hasInitializedAudioRef.current = false;
    };
  }, [applyPlaybackRateLock, clearNetworkRecoveryTimer, clearSleepTimer, saveListeningProgressLocal]);

  const makeChapterCacheKey = (novelId: string, chapterId: string) => `${novelId}:::${chapterId}`;

  useEffect(() => {
    const handleCacheInvalidated = (e: Event) => {
      const detail = (e as CustomEvent<{ novelId?: string }>).detail;
      const targetNovelId = detail?.novelId;
      if (!targetNovelId) return;

      for (const k of Array.from(preparedChaptersRef.current.keys())) {
        if (k.startsWith(`${targetNovelId}:::`)) {
          preparedChaptersRef.current.delete(k);
        }
      }
      for (const k of Array.from(preloadPromisesRef.current.keys())) {
        if (k.startsWith(`${targetNovelId}:::`)) {
          preloadPromisesRef.current.delete(k);
        }
      }
      directMp3PreloadedForRef.current.clear();
      nextChapterRef.current = null;
      nextAudioUrlRef.current = '';
      prefetchedIdRef.current = '';
    };

    const handleChaptersAudioSynced = (e: Event) => {
      const detail = (e as CustomEvent<{ novelId?: string; updatedChapters?: Chapter[] }>).detail;
      if (!detail?.novelId || !Array.isArray(detail.updatedChapters)) return;
      const { novelId: syncedNovelId, updatedChapters } = detail;

      const byId = new Map<string, Chapter>();
      const byNum = new Map<number, Chapter>();
      for (const ch of updatedChapters) {
        if (ch.id) byId.set(ch.id, ch);
        if (Number(ch.number) > 0) byNum.set(Number(ch.number), ch);
      }

      if (activeNovelRef.current?.id === syncedNovelId) {
        const patchList = (list: Chapter[]) =>
          list.map((c) => {
            const match = (c.id ? byId.get(c.id) : undefined) || byNum.get(Number(c.number));
            if (!match) return c;
            return {
              ...c,
              audioUrl: match.audioUrl,
              audioUrlMale: match.audioUrlMale,
              audioUrlFemale: match.audioUrlFemale,
              mp3Url: match.mp3Url,
              maleAudioUrl: match.maleAudioUrl,
              audio: match.audio,
              femaleAudioUrl: match.femaleAudioUrl,
              mp3Female: match.mp3Female,
            };
          });

        const nextList = patchList(chaptersListRef.current || []);
        chaptersListRef.current = nextList;
        setChaptersList(nextList);

        const curChap = activeChapterRef.current;
        if (curChap) {
          const curMatch =
            (curChap.id ? byId.get(curChap.id) : undefined) || byNum.get(Number(curChap.number));
          if (curMatch) {
            const nextChap: Chapter = {
              ...curChap,
              audioUrl: curMatch.audioUrl,
              audioUrlMale: curMatch.audioUrlMale,
              audioUrlFemale: curMatch.audioUrlFemale,
              mp3Url: curMatch.mp3Url,
              maleAudioUrl: curMatch.maleAudioUrl,
              audio: curMatch.audio,
              femaleAudioUrl: curMatch.femaleAudioUrl,
              mp3Female: curMatch.mp3Female,
            };
            activeChapterRef.current = nextChap;
            setActiveChapter(nextChap);
            activeAudioSrcRef.current = null;
            const syncedUrl = resolveChapterVoiceAudioUrl(nextChap, voiceIdRef.current);
            if (syncedUrl) {
              isDirectMp3Ref.current = true;
              setIsDirectMp3(true);
              queueChunksRef.current = [];
              setChunks([]);
              chunksRef.current = [];
            } else if (isDirectMp3Ref.current) {
              isDirectMp3Ref.current = false;
              setIsDirectMp3(false);
              setActiveMp3Url(null);
            }
          }
        }

        const hasMaleInNext = nextList.some((c) => Boolean(getChapterAudioUrl(c, 'male')));
        const hasFemaleInNext = nextList.some((c) => Boolean(getChapterAudioUrl(c, 'female')));
        const nextNovel: Novel = {
          ...activeNovelRef.current,
          chapters: nextList,
          hasMaleAudio: nextList.length > 0 ? hasMaleInNext : activeNovelRef.current.hasMaleAudio,
          hasFemaleAudio:
            nextList.length > 0 ? hasFemaleInNext : activeNovelRef.current.hasFemaleAudio,
          hasAudio:
            nextList.length > 0
              ? hasMaleInNext || hasFemaleInNext
              : activeNovelRef.current.hasAudio,
          updatedAt: Date.now(),
        };
        activeNovelRef.current = nextNovel;
        setActiveNovel(nextNovel);
      }
    };

    window.addEventListener(
      'daotam:chapter-audio-cache-invalidated',
      handleCacheInvalidated as EventListener
    );
    window.addEventListener(
      'daotam:chapters-audio-synced',
      handleChaptersAudioSynced as EventListener
    );
    return () => {
      window.removeEventListener(
        'daotam:chapter-audio-cache-invalidated',
        handleCacheInvalidated as EventListener
      );
      window.removeEventListener(
        'daotam:chapters-audio-synced',
        handleChaptersAudioSynced as EventListener
      );
    };
  }, []);

  const getChapterAccessDenialReason = useCallback(
    (novel: Novel | null, chapter: Chapter | null): 'schedule' | 'vip' | null => {
      if (!chapter) return 'schedule';
      const isOwnerOrAdmin = isUserOwnerOrAdmin(userRef.current, novel);
      if (!isChapterVisibleToReader(chapter, isOwnerOrAdmin, Date.now())) {
        return 'schedule';
      }
      const allowed = canAccessChapterAudio(chapter, {
        user: userRef.current,
        novel,
        isLoadingPermissions: authLoadingRef.current,
      });
      if (!allowed) {
        return 'vip';
      }
      return null;
    },
    []
  );

  const isChapterPlayableNow = useCallback(
    (novel: Novel | null, chapter: Chapter | null): boolean => {
      return getChapterAccessDenialReason(novel, chapter) === null;
    },
    [getChapterAccessDenialReason]
  );

  useEffect(() => {
    isChapterPlayableNowRef.current = isChapterPlayableNow;
  }, [isChapterPlayableNow]);

  const getLockedSelectedVoice = useCallback((): string => {
    if (isUserExplicitDeviceVoiceRef.current) {
      return 'device-fallback';
    }
    const candidate = normalizeEdgeVoiceId(
      selectedVoiceRef.current ||
        preferredVoiceIdRef.current ||
        voiceIdRef.current ||
        'vi-VN-NamMinhNeural'
    );
    return isDeviceFallbackVoice(candidate) ? 'vi-VN-NamMinhNeural' : candidate;
  }, []);

  useEffect(() => {
    getLockedSelectedVoiceRef.current = getLockedSelectedVoice;
  }, [getLockedSelectedVoice]);

  const ensureChapterMp3Hydrated = useCallback(
    async (
      novel: Novel,
      chapter: Chapter,
      requestedVoice?: string,
      options?: { forceFetch?: boolean }
    ): Promise<{ chapter: Chapter; mp3Url: string; resolvedVoice: string }> => {
      const targetVoice = normalizeEdgeVoiceId(requestedVoice || getLockedSelectedVoice());
      const matchedListChapter = chaptersListRef.current.find(
        (c) => c.id === chapter.id || Number(c.number) === Number(chapter.number)
      );
      const sessionCached = readPrefetchedChapterFromSession(novel.id, chapter.id);

      const merged: Chapter = {
        ...chapter,
        title: chapter.title || matchedListChapter?.title || sessionCached?.title || `Chương ${chapter.number}`,
        slug: chapter.slug || matchedListChapter?.slug || sessionCached?.slug || `chuong-${chapter.number}`,
        wordCount: chapter.wordCount || matchedListChapter?.wordCount || sessionCached?.wordCount,
        content:
          (chapter.content && chapter.content.trim()
            ? chapter.content
            : matchedListChapter?.content && matchedListChapter.content.trim()
            ? matchedListChapter.content
            : sessionCached?.content) || '',
        audioUrl:
          (chapter.audioUrl || matchedListChapter?.audioUrl || sessionCached?.audioUrl || '').trim() ||
          undefined,
        audioUrlMale:
          (
            chapter.audioUrlMale ||
            matchedListChapter?.audioUrlMale ||
            sessionCached?.audioUrlMale ||
            ''
          ).trim() || undefined,
        audioUrlFemale:
          (
            chapter.audioUrlFemale ||
            matchedListChapter?.audioUrlFemale ||
            sessionCached?.audioUrlFemale ||
            ''
          ).trim() || undefined,
        mp3Url:
          (chapter.mp3Url || matchedListChapter?.mp3Url || sessionCached?.mp3Url || '').trim() ||
          undefined,
        maleAudioUrl:
          (
            chapter.maleAudioUrl ||
            matchedListChapter?.maleAudioUrl ||
            sessionCached?.maleAudioUrl ||
            ''
          ).trim() || undefined,
        audio:
          (chapter.audio || matchedListChapter?.audio || sessionCached?.audio || '').trim() ||
          undefined,
        femaleAudioUrl:
          (
            chapter.femaleAudioUrl ||
            matchedListChapter?.femaleAudioUrl ||
            sessionCached?.femaleAudioUrl ||
            ''
          ).trim() || undefined,
        mp3Female:
          (chapter.mp3Female || matchedListChapter?.mp3Female || sessionCached?.mp3Female || '').trim() ||
          undefined,
      };

      if (isDeviceFallbackVoice(targetVoice) && isUserExplicitDeviceVoiceRef.current) {
        return { chapter: merged, mp3Url: '', resolvedVoice: 'device-fallback' };
      }

      const mergeFetchedAudioFields = (src: Partial<Chapter> | null | undefined) => {
        if (!src) return;
        const audioKeys: Array<
          keyof Pick<
            Chapter,
            | 'audioUrl'
            | 'audioUrlMale'
            | 'audioUrlFemale'
            | 'mp3Url'
            | 'maleAudioUrl'
            | 'audio'
            | 'femaleAudioUrl'
            | 'mp3Female'
          >
        > = [
          'audioUrl',
          'audioUrlMale',
          'audioUrlFemale',
          'mp3Url',
          'maleAudioUrl',
          'audio',
          'femaleAudioUrl',
          'mp3Female',
        ];
        for (const k of audioKeys) {
          const incoming = typeof src[k] === 'string' ? src[k]!.trim() : '';
          if (incoming) {
            merged[k] = incoming;
            chapter[k] = incoming;
          }
        }
        if (typeof src.content === 'string' && src.content.trim() && !(merged.content && merged.content.trim())) {
          merged.content = src.content;
          chapter.content = src.content;
        }
        if (src.wordCount && !merged.wordCount) {
          merged.wordCount = src.wordCount;
          chapter.wordCount = src.wordCount;
        }
      };

      let preferredUrl = resolveChapterVoiceAudioUrl(merged, targetVoice);

      // Bắt buộc tải đầy đủ nội dung / metadata chương nếu chưa có URL MP3 đúng giọng đang chọn
      if (!preferredUrl || options?.forceFetch) {
        try {
          const fetchedFull = await fetchFullChapterContent(
            novel.id,
            merged.id,
            merged.number,
            novel.updatedAt,
            { maxRetries: 2, retryDelayMs: 1000 }
          );
          mergeFetchedAudioFields(fetchedFull);
        } catch {}

        preferredUrl = resolveChapterVoiceAudioUrl(merged, targetVoice);

        if (!preferredUrl && Number(merged.number) > 0) {
          try {
            const fetchedMeta = await fetchSingleChapterMetadata(novel.id, Number(merged.number));
            mergeFetchedAudioFields(fetchedMeta);
          } catch {}
          preferredUrl = resolveChapterVoiceAudioUrl(merged, targetVoice);
        }

        if (merged.content && merged.content.trim()) {
          writePrefetchedChapterToSession(novel.id, merged);
        }
        if (Array.isArray(chaptersListRef.current) && chaptersListRef.current.length > 0) {
          const idx = chaptersListRef.current.findIndex(
            (c) => c.id === merged.id || Number(c.number) === Number(merged.number)
          );
          if (idx >= 0) {
            chaptersListRef.current[idx] = { ...chaptersListRef.current[idx], ...merged };
          }
        }
        if (activeChapterRef.current?.id === merged.id) {
          const cloned = { ...activeChapterRef.current, ...merged };
          activeChapterRef.current = cloned;
          currentChapterRef.current = cloned;
          setActiveChapter(cloned);
        }
      }

      if (preferredUrl) {
        return { chapter: merged, mp3Url: preferredUrl, resolvedVoice: targetVoice };
      }

      const maleUrl = resolveChapterVoiceAudioUrl(merged, 'vi-VN-NamMinhNeural');
      if (maleUrl) {
        return { chapter: merged, mp3Url: maleUrl, resolvedVoice: 'vi-VN-NamMinhNeural' };
      }
      const femaleUrl = resolveChapterVoiceAudioUrl(merged, 'vi-VN-HoaiMyNeural');
      if (femaleUrl) {
        return { chapter: merged, mp3Url: femaleUrl, resolvedVoice: 'vi-VN-HoaiMyNeural' };
      }

      return { chapter: merged, mp3Url: '', resolvedVoice: 'device-fallback' };
    },
    [getLockedSelectedVoice]
  );

  useEffect(() => {
    ensureChapterMp3HydratedRef.current = ensureChapterMp3Hydrated;
  }, [ensureChapterMp3Hydrated]);

  const filterPlayableChapters = useCallback((novel: Novel | null, list?: Chapter[] | null): Chapter[] => {
    if (!Array.isArray(list) || list.length === 0) return [];
    const isOwnerOrAdmin = isUserOwnerOrAdmin(userRef.current, novel);
    const nowMs = Date.now();
    return list.filter((c) => isChapterVisibleToReader(c, isOwnerOrAdmin, nowMs));
  }, []);

  const findNextChapterFor = useCallback(
    (chapter: Chapter): Chapter | null => {
      const curNovel = activeNovelRef.current;
      const list = filterPlayableChapters(curNovel, chaptersListRef.current);
      if ((list?.length || 0) === 0) return null;
      const curIdx = list.findIndex(
        (c) => c.id === chapter.id || Number(c.number) === Number(chapter.number)
      );
      if (curIdx >= 0 && curIdx < (list?.length || 0) - 1) {
        return list[curIdx + 1];
      }
      return null;
    },
    [filterPlayableChapters]
  );

  const resolveNeighborChapter = useCallback(
    async (
      novel: Novel,
      chapter: Chapter,
      direction: 'prev' | 'next'
    ): Promise<{ target: Chapter | null; updatedList: Chapter[] }> => {
      const list = filterPlayableChapters(novel, chaptersListRef.current);
      const curIdx = list.findIndex(
        (c) => c.id === chapter.id || Number(c.number) === Number(chapter.number)
      );

      if (direction === 'next' && curIdx >= 0 && curIdx < list.length - 1) {
        return { target: list[curIdx + 1], updatedList: list };
      }
      if (direction === 'prev' && curIdx > 0) {
        return { target: list[curIdx - 1], updatedList: list };
      }

      const curNum = Number(chapter.number || 0);
      const targetNum = direction === 'next' ? curNum + 1 : curNum - 1;
      if (targetNum < 1) {
        return { target: null, updatedList: list };
      }

      const maxExpected = Math.max(
        Number(novel.totalChapters || 0),
        Number(novel.latestChapterNumber || 0),
        list.length > 0 ? Number(list[list.length - 1].number || 0) : 0
      );
      if (direction === 'next' && maxExpected > 0 && targetNum > maxExpected) {
        return { target: null, updatedList: list };
      }

      const lookupKey = `${novel.id}:::${targetNum}`;
      if (missingChapterLookupRef.current.has(lookupKey)) {
        return { target: null, updatedList: list };
      }

      try {
        const fetched = await fetchSingleChapterMetadata(novel.id, targetNum);
        if (fetched && isChapterPlayableNow(novel, fetched)) {
          const mergedMap = new Map<string, Chapter>();
          for (const item of [...chaptersListRef.current, fetched]) {
            if (!item) continue;
            const k = Number(item.number) > 0 ? `num:${Number(item.number)}` : `id:${item.id}`;
            const prevItem = mergedMap.get(k);
            mergedMap.set(k, prevItem ? { ...prevItem, ...item } : item);
          }
          const sortedMerged = filterPlayableChapters(
            novel,
            Array.from(mergedMap.values()).sort((a, b) => Number(a.number) - Number(b.number))
          );
          chaptersListRef.current = sortedMerged;
          setChaptersList(sortedMerged);
          return { target: fetched, updatedList: sortedMerged };
        }
        missingChapterLookupRef.current.add(lookupKey);
      } catch {}

      return { target: null, updatedList: list };
    },
    [filterPlayableChapters, isChapterPlayableNow]
  );

  const preloadChapterForAudio = useCallback(
    (novel: Novel, chapter: Chapter): Promise<QueuedAudioChunk[]> => {
      if (!isAudioModeRef.current) return Promise.resolve([]);
      // Tuyệt đối không nạp trước nội dung / link MP3 hoặc gắn <link rel="preload"> cho chương bị khóa/VIP chưa mua
      if (!isChapterPlayableNow(novel, chapter)) {
        clearNextMp3PreloadLink();
        if (nextChapterRef.current?.chapter.id === chapter.id) {
          nextChapterRef.current = null;
          nextAudioUrlRef.current = '';
          prefetchedIdRef.current = '';
        }
        return Promise.resolve([]);
      }

      const targetVoicePref = isUserExplicitDeviceVoiceRef.current
        ? 'device-fallback'
        : getLockedSelectedVoice();
      const prefetchKey = `${novel.id}:::${chapter.id}:::${targetVoicePref}`;
      const prefetchChapterKey = `${novel.id}::${chapter.id}`;
      const key = makeChapterCacheKey(novel.id, chapter.id);

      const resolveVoiceAndMp3 = (ch: Chapter): { voice: string; url: string } => {
        if (isDeviceFallbackVoice(targetVoicePref)) {
          return { voice: 'device-fallback', url: '' };
        }
        const directPref = resolveChapterVoiceAudioUrl(ch, targetVoicePref);
        if (directPref) return { voice: targetVoicePref, url: directPref };
        const maleUrl = resolveChapterVoiceAudioUrl(ch, 'vi-VN-NamMinhNeural');
        if (maleUrl) return { voice: 'vi-VN-NamMinhNeural', url: maleUrl };
        const femaleUrl = resolveChapterVoiceAudioUrl(ch, 'vi-VN-HoaiMyNeural');
        if (femaleUrl) return { voice: 'vi-VN-HoaiMyNeural', url: femaleUrl };
        return { voice: 'device-fallback', url: '' };
      };

      // Đã có sẵn trong nextChapterRef -> đồng bộ lại URL theo đúng giọng trong selectedVoiceRef nếu user vừa đổi giọng
      if (
        nextChapterRef.current &&
        nextChapterRef.current.novelId === novel.id &&
        nextChapterRef.current.chapter.id === chapter.id &&
        Boolean(nextChapterRef.current.chapter.content && nextChapterRef.current.chapter.content.trim())
      ) {
        const refreshedVoice = resolveVoiceAndMp3(nextChapterRef.current.chapter);
        nextChapterRef.current = {
          ...nextChapterRef.current,
          resolvedVoice: refreshedVoice.voice,
          mp3Url: refreshedVoice.url,
        };
        nextAudioUrlRef.current = refreshedVoice.url;
        if (refreshedVoice.url) {
          preloadNextMp3LinkHint(refreshedVoice.url);
        }
        return Promise.resolve(nextChapterRef.current.chunks);
      }

      const existingPromise = preloadPromisesRef.current.get(key);
      if (existingPromise) {
        return existingPromise;
      }

      // Đọc cache sessionStorage trước
      const sessionCached = readPrefetchedChapterFromSession(novel.id, chapter.id);
      const mergedChapter: Chapter = {
        ...chapter,
        title: chapter.title || sessionCached?.title || `Chương ${chapter.number}`,
        slug: chapter.slug || sessionCached?.slug || `chuong-${chapter.number}`,
        wordCount: chapter.wordCount || sessionCached?.wordCount,
        content: (chapter.content && chapter.content.trim() ? chapter.content : sessionCached?.content) || '',
        audioUrl: (chapter.audioUrl || sessionCached?.audioUrl || '').trim() || undefined,
        audioUrlMale:
          (chapter.audioUrlMale || sessionCached?.audioUrlMale || '').trim() || undefined,
        audioUrlFemale:
          (chapter.audioUrlFemale || sessionCached?.audioUrlFemale || '').trim() || undefined,
        mp3Url: (chapter.mp3Url || sessionCached?.mp3Url || '').trim() || undefined,
        maleAudioUrl:
          (chapter.maleAudioUrl || sessionCached?.maleAudioUrl || '').trim() || undefined,
        audio: (chapter.audio || sessionCached?.audio || '').trim() || undefined,
        femaleAudioUrl:
          (chapter.femaleAudioUrl || sessionCached?.femaleAudioUrl || '').trim() || undefined,
        mp3Female: (chapter.mp3Female || sessionCached?.mp3Female || '').trim() || undefined,
      };

      let resolved = resolveVoiceAndMp3(mergedChapter);
      let textContent = mergedChapter.content || '';
      const cachedChunks = preparedChaptersRef.current.get(key);

      // Nếu chapterId kế tiếp đã được đánh dấu trong prefetchedIdsRef hoặc đã có sẵn đủ cache -> bỏ qua gọi Firestore ngay
      const alreadyPrefetchedOnce = prefetchedIdsRef.current.has(prefetchChapterKey);
      const hasValidLocalCache =
        Boolean(textContent.trim()) &&
        (Boolean(resolved.url) || Boolean(cachedChunks && cachedChunks.length > 0) || isDeviceFallbackVoice(targetVoicePref));

      if (alreadyPrefetchedOnce || hasValidLocalCache) {
        prefetchedIdsRef.current.add(prefetchChapterKey);
        prefetchedIdRef.current = prefetchKey;
        let parsed: QueuedAudioChunk[] = cachedChunks || [];
        if (!resolved.url && parsed.length === 0 && textContent.trim()) {
          parsed = buildChapterQueuedChunks(novel.id, mergedChapter, textContent);
          if (parsed.length > 0) {
            if (preparedChaptersRef.current.size >= 4) {
              const oldest = preparedChaptersRef.current.keys().next().value;
              if (oldest) preparedChaptersRef.current.delete(oldest);
            }
            preparedChaptersRef.current.set(key, parsed);
          }
        }
        if (textContent.trim() || resolved.url) {
          nextChapterRef.current = {
            novelId: novel.id,
            chapter: mergedChapter,
            resolvedVoice: resolved.voice,
            mp3Url: resolved.url,
            chunks: parsed,
          };
          nextAudioUrlRef.current = resolved.url;
          if (resolved.url) {
            preloadNextMp3LinkHint(resolved.url);
          }
        }
        return Promise.resolve(parsed);
      }

      // Đánh dấu ngay vào prefetchedIdsRef để mỗi chapterId kế tiếp chỉ gọi pre-fetch DUY NHẤT 1 LẦN
      prefetchedIdsRef.current.add(prefetchChapterKey);
      prefetchedIdRef.current = prefetchKey;

      if (!prefetchAbortRef.current || prefetchAbortRef.current.signal.aborted) {
        prefetchAbortRef.current = new AbortController();
      }
      const signal = prefetchAbortRef.current.signal;

      const task = (async () => {
        try {
          const fetched = await fetchFullChapterContent(
            novel.id,
            mergedChapter.id,
            mergedChapter.number,
            novel.updatedAt,
            { maxRetries: 2, retryDelayMs: 1000 }
          );
          if (!isAudioModeRef.current || signal?.aborted) return [];
          if (fetched) {
            if (fetched.wordCount && !mergedChapter.wordCount) mergedChapter.wordCount = fetched.wordCount;
            if (fetched.audioUrl && !mergedChapter.audioUrl) mergedChapter.audioUrl = fetched.audioUrl;
            if (fetched.audioUrlMale && !mergedChapter.audioUrlMale) mergedChapter.audioUrlMale = fetched.audioUrlMale;
            if (fetched.audioUrlFemale && !mergedChapter.audioUrlFemale) mergedChapter.audioUrlFemale = fetched.audioUrlFemale;
            if (fetched.mp3Url && !mergedChapter.mp3Url) mergedChapter.mp3Url = fetched.mp3Url;
            if (fetched.maleAudioUrl && !mergedChapter.maleAudioUrl) mergedChapter.maleAudioUrl = fetched.maleAudioUrl;
            if (fetched.audio && !mergedChapter.audio) mergedChapter.audio = fetched.audio;
            if (fetched.femaleAudioUrl && !mergedChapter.femaleAudioUrl) mergedChapter.femaleAudioUrl = fetched.femaleAudioUrl;
            if (fetched.mp3Female && !mergedChapter.mp3Female) mergedChapter.mp3Female = fetched.mp3Female;
            if (fetched.content && fetched.content.trim() && !textContent.trim()) {
              textContent = fetched.content;
              mergedChapter.content = fetched.content;
            }
          }
          resolved = resolveVoiceAndMp3(mergedChapter);

          if (!isAudioModeRef.current || signal?.aborted) return [];

          // Chỉ lưu vào sessionStorage khi có content hợp lệ
          if (textContent.trim()) {
            writePrefetchedChapterToSession(novel.id, mergedChapter);
          }
          if (mergedChapter.audioUrl && !chapter.audioUrl) chapter.audioUrl = mergedChapter.audioUrl;
          if (mergedChapter.audioUrlMale && !chapter.audioUrlMale) chapter.audioUrlMale = mergedChapter.audioUrlMale;
          if (mergedChapter.audioUrlFemale && !chapter.audioUrlFemale) chapter.audioUrlFemale = mergedChapter.audioUrlFemale;
          if (mergedChapter.mp3Url && !chapter.mp3Url) chapter.mp3Url = mergedChapter.mp3Url;
          if (mergedChapter.maleAudioUrl && !chapter.maleAudioUrl) chapter.maleAudioUrl = mergedChapter.maleAudioUrl;
          if (mergedChapter.audio && !chapter.audio) chapter.audio = mergedChapter.audio;
          if (mergedChapter.femaleAudioUrl && !chapter.femaleAudioUrl) chapter.femaleAudioUrl = mergedChapter.femaleAudioUrl;
          if (mergedChapter.mp3Female && !chapter.mp3Female) chapter.mp3Female = mergedChapter.mp3Female;
          if (mergedChapter.wordCount && !chapter.wordCount) chapter.wordCount = mergedChapter.wordCount;
          if (textContent.trim() && !chapter.content) chapter.content = textContent;

          if (Array.isArray(chaptersListRef.current) && chaptersListRef.current.length > 0) {
            const idxInList = chaptersListRef.current.findIndex(
              (c) => c.id === mergedChapter.id || Number(c.number) === Number(mergedChapter.number)
            );
            if (idxInList >= 0) {
              chaptersListRef.current[idxInList] = {
                ...chaptersListRef.current[idxInList],
                ...mergedChapter,
              };
            }
          }

          let parsed: QueuedAudioChunk[] = cachedChunks || [];
          if (!resolved.url && parsed.length === 0 && textContent.trim()) {
            parsed = buildChapterQueuedChunks(novel.id, mergedChapter, textContent);
            if (parsed.length > 0) {
              if (preparedChaptersRef.current.size >= 4) {
                const oldest = preparedChaptersRef.current.keys().next().value;
                if (oldest) preparedChaptersRef.current.delete(oldest);
              }
              preparedChaptersRef.current.set(key, parsed);
            }
          }

          nextChapterRef.current = {
            novelId: novel.id,
            chapter: mergedChapter,
            resolvedVoice: resolved.voice,
            mp3Url: resolved.url,
            chunks: parsed,
          };
          nextAudioUrlRef.current = resolved.url;

          if (resolved.url) {
            preloadNextMp3LinkHint(resolved.url);
          }
          return parsed;
        } catch {
          // Không xóa khỏi prefetchedIdsRef để tránh vòng lặp prefetch liên tục khi mạng lỗi
          return [];
        } finally {
          preloadPromisesRef.current.delete(key);
        }
      })();

      preloadPromisesRef.current.set(key, task);
      return task;
    },
    [getLockedSelectedVoice, isChapterPlayableNow]
  );

  const preloadNextChapter = useCallback(() => {
    if (!autoNextRef.current || !isAudioModeRef.current) return;
    const curNovel = activeNovelRef.current;
    const curChap = activeChapterRef.current;
    if (!curNovel || !curChap) return;
    const nextChap = findNextChapterFor(curChap);
    if (nextChap) {
      if (!isChapterPlayableNow(curNovel, nextChap)) {
        clearNextMp3PreloadLink();
        nextChapterRef.current = null;
        nextAudioUrlRef.current = '';
        prefetchedIdRef.current = '';
        return;
      }
      preloadChapterForAudio(curNovel, nextChap).catch(() => {});
      return;
    }
    resolveNeighborChapter(curNovel, curChap, 'next')
      .then(({ target }) => {
        if (!target) return;
        if (!isChapterPlayableNow(curNovel, target)) {
          clearNextMp3PreloadLink();
          nextChapterRef.current = null;
          nextAudioUrlRef.current = '';
          prefetchedIdRef.current = '';
          return;
        }
        if (autoNextRef.current && isAudioModeRef.current) {
          preloadChapterForAudio(curNovel, target).catch(() => {});
        }
      })
      .catch(() => {});
  }, [findNextChapterFor, isChapterPlayableNow, preloadChapterForAudio, resolveNeighborChapter]);

  useEffect(() => {
    preloadNextChapterRef.current = preloadNextChapter;
  }, [preloadNextChapter]);

  const stopDeviceSpeechSynthesis = useCallback(() => {
    if (speechKeepAliveRef.current) {
      clearInterval(speechKeepAliveRef.current);
      speechKeepAliveRef.current = null;
    }
    if (speechResumeTimerRef.current) {
      clearTimeout(speechResumeTimerRef.current);
      speechResumeTimerRef.current = null;
    }
    if (speechVoiceWaitUnsubRef.current) {
      try {
        speechVoiceWaitUnsubRef.current();
      } catch {}
      speechVoiceWaitUnsubRef.current = null;
    }
    if (activeUtteranceRef.current) {
      activeUtteranceRef.current.onstart = null;
      activeUtteranceRef.current.onend = null;
      activeUtteranceRef.current.onerror = null;
      activeUtteranceRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }
  }, []);

  const stopSingleAudioElement = useCallback((clearSource: boolean) => {
    activeChunkTokenRef.current = '';
    const audio = audioRef.current;
    if (!audio) return;
    audio.loop = false;
    audio.onended = null;
    audio.onerror = null;
    audio.onstalled = null;
    audio.onwaiting = null;
    audio.onplaying = null;
    audio.ontimeupdate = null;
    audio.onloadedmetadata = null;
    audio.pause();
    audio.currentTime = 0;
    if (clearSource) {
      audio.removeAttribute('src');
      audio.load();
    }
  }, []);

  const stopAllAudioOutputs = useCallback(
    (clearSource: boolean) => {
      stopSingleAudioElement(clearSource);
      stopDeviceSpeechSynthesis();
    },
    [stopDeviceSpeechSynthesis, stopSingleAudioElement]
  );

  const formatVoiceArtistLabel = useCallback((voice: string) => {
    const normalized = normalizeEdgeVoiceId(voice);
    if (isDeviceFallbackVoice(normalized)) return 'Giọng Máy';
    return normalized === 'vi-VN-HoaiMyNeural' ? 'Hằng Nga (Nữ)' : 'Nam Minh (Nam)';
  }, []);

  const stop = useCallback(() => {
    playbackSessionIdRef.current += 1;
    activeChunkTokenRef.current = '';
    activeAudioChapterIdRef.current = null;
    activeAudioSrcRef.current = null;
    clearNetworkRecoveryTimer();
    clearSleepTimer();
    pendingVisibilityRecoveryRef.current = null;
    isVisibilityRecoveringRef.current = false;
    mp3RetryHandlerRef.current = null;
    networkRetryCountRef.current = 0;
    setNetworkStatusMessage(null);
    setFallbackNotice(null);
    isAudioModeRef.current = false;
    setIsAudioMode(false);
    isDirectMp3Ref.current = false;
    setIsDirectMp3(false);
    setActiveMp3Url(null);
    setMp3CurrentTime(0);
    setMp3Duration(0);
    isPlaybackActiveRef.current = false;
    releaseAdvanceLock();
    advanceErrorRetryCountRef.current = 0;

    if (prefetchAbortRef.current) {
      try {
        prefetchAbortRef.current.abort();
      } catch {}
      prefetchAbortRef.current = null;
    }

    syncListeningProgressToDatabase(
      activeNovelRef.current,
      activeChapterRef.current,
      currentChunkIndexRef.current
    );

    setIsPlaying(false);
    setIsLoading(false);
    setCurrentChunkIndex(-1);
    currentChunkIndexRef.current = -1;
    activeQueueIndexRef.current = -1;
    queueChunksRef.current = [];
    updateProgressBarDomNow(0);
    stopAllAudioOutputs(true);
    backgroundAudioManager.pauseBackgroundPlayback();

    preparedChaptersRef.current.clear();
    preloadPromisesRef.current.clear();
    directMp3PreloadedForRef.current.clear();
    warmedMp3UrlsRef.current.clear();
    missingChapterLookupRef.current.clear();
    nextChapterRef.current = null;
    nextAudioUrlRef.current = '';
    prefetchedIdRef.current = '';
    clearNextMp3PreloadLink();
    setVipBlockedTarget(null);
  }, [
    clearNetworkRecoveryTimer,
    clearSleepTimer,
    releaseAdvanceLock,
    stopAllAudioOutputs,
    syncListeningProgressToDatabase,
    updateProgressBarDomNow,
  ]);

  const enforceStopForVipLock = useCallback(
    (novel: Novel, chapter: Chapter, isNextChapter: boolean) => {
      if (isStoppingForVipRef.current) return;
      isStoppingForVipRef.current = true;
      try {
        playbackSessionIdRef.current += 1;
        activeChunkTokenRef.current = '';
        activeAudioChapterIdRef.current = null;
        activeAudioSrcRef.current = null;
        clearNetworkRecoveryTimer();
        clearSleepTimer();
        pendingVisibilityRecoveryRef.current = null;
        isVisibilityRecoveringRef.current = false;
        mp3RetryHandlerRef.current = null;
        networkRetryCountRef.current = 0;
        isPlaybackActiveRef.current = false;
        isDirectMp3Ref.current = false;
        isLoadingRef.current = false;
        inFlightChapterLoadKeyRef.current = null;
        releaseAdvanceLock();
        advanceErrorRetryCountRef.current = 0;

        if (prefetchAbortRef.current) {
          try {
            prefetchAbortRef.current.abort();
          } catch {}
          prefetchAbortRef.current = null;
        }

        stopAllAudioOutputs(true);
        backgroundAudioManager.pauseBackgroundPlayback();
        clearNextMp3PreloadLink();
        nextChapterRef.current = null;
        nextAudioUrlRef.current = '';
        prefetchedIdRef.current = '';
        directMp3PreloadedForRef.current.clear();

        setIsDirectMp3(false);
        setActiveMp3Url(null);
        setMp3CurrentTime(0);
        setMp3Duration(0);
        setIsPlaying(false);
        setIsLoading(false);
        setNetworkStatusMessage(null);
        setFallbackNotice(null);
        setVipBlockedTarget({ novel, chapter, isNextChapter });
        setAudioError(
          isNextChapter ? VIP_AUDIO_BLOCKED_MESSAGE : VIP_AUDIO_CURRENT_LOCKED_MESSAGE
        );
        setIsBarVisible(true);

        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('daotam:vip-audio-blocked', {
              detail: { novel, chapter, isNextChapter },
            })
          );
        }
      } finally {
        isStoppingForVipRef.current = false;
      }
    },
    [clearNetworkRecoveryTimer, clearSleepTimer, releaseAdvanceLock, setIsBarVisible, stopAllAudioOutputs]
  );

  // Khi đăng xuất hoặc đổi sang tài khoản khác -> dừng phát ngay, xóa sạch src/preload/cache quyền & URL MP3 cũ
  useEffect(() => {
    const prevUid = prevAuthUidRef.current;
    prevAuthUidRef.current = currentAuthUid;
    if (prevUid === null || prevUid === currentAuthUid) return;

    playbackSessionIdRef.current += 1;
    activeChunkTokenRef.current = '';
    activeAudioChapterIdRef.current = null;
    activeAudioSrcRef.current = null;
    inFlightChapterLoadKeyRef.current = null;
    clearNetworkRecoveryTimer();
    clearSleepTimer();
    pendingVisibilityRecoveryRef.current = null;
    isVisibilityRecoveringRef.current = false;
    mp3RetryHandlerRef.current = null;
    networkRetryCountRef.current = 0;
    isPlaybackActiveRef.current = false;
    isAudioModeRef.current = false;
    isDirectMp3Ref.current = false;
    isLoadingRef.current = false;
    releaseAdvanceLock();
    advanceErrorRetryCountRef.current = 0;

    if (prefetchAbortRef.current) {
      try {
        prefetchAbortRef.current.abort();
      } catch {}
      prefetchAbortRef.current = null;
    }

    stopAllAudioOutputs(true);
    backgroundAudioManager.stopBackgroundPlayback();
    clearNextMp3PreloadLink();
    clearAllPrefetchedChaptersFromSession();

    preparedChaptersRef.current.clear();
    preloadPromisesRef.current.clear();
    directMp3PreloadedForRef.current.clear();
    warmedMp3UrlsRef.current.clear();
    missingChapterLookupRef.current.clear();
    prefetchedIdsRef.current.clear();
    nextChapterRef.current = null;
    nextAudioUrlRef.current = '';
    prefetchedIdRef.current = '';
    queueChunksRef.current = [];
    chunksRef.current = [];
    activeNovelRef.current = null;
    activeChapterRef.current = null;
    currentChapterRef.current = null;
    currentChunkIndexRef.current = -1;
    activeQueueIndexRef.current = -1;
    lastAutoAdvancedRef.current = null;

    setActiveNovel(null);
    setActiveChapter(null);
    setChunks([]);
    setCurrentChunkIndex(-1);
    setIsAudioMode(false);
    setIsDirectMp3(false);
    setActiveMp3Url(null);
    setSrtCues(null);
    setMp3CurrentTime(0);
    setMp3Duration(0);
    setIsPlaying(false);
    setIsLoading(false);
    setNetworkStatusMessage(null);
    setFallbackNotice(null);
    setAudioError(null);
    setVipBlockedTarget(null);
    updateProgressBarDomNow(0);
  }, [
    currentAuthUid,
    clearNetworkRecoveryTimer,
    clearSleepTimer,
    releaseAdvanceLock,
    stopAllAudioOutputs,
    updateProgressBarDomNow,
  ]);

  const clearAudioError = useCallback(() => {
    setAudioError(null);
  }, []);

  const clearFallbackNotice = useCallback(() => {
    setFallbackNotice(null);
  }, []);

  const clearVipBlockedTarget = useCallback(() => {
    setVipBlockedTarget(null);
  }, []);

  const playChunk = useCallback(
    async (queueIndex: number) => {
      if (queueIndex < 0) return;

      const curQueue = queueChunksRef.current || [];
      if ((curQueue?.length || 0) === 0) {
        setIsPlaying(false);
        setIsLoading(false);
        isPlaybackActiveRef.current = false;
        return;
      }

      if (queueIndex >= (curQueue?.length || 0)) {
        if (isAdvancingChapterRef.current || isAdvancingRef.current) return;
        setCurrentChunkIndex(-1);
        currentChunkIndexRef.current = -1;
        activeQueueIndexRef.current = -1;
        updateProgressBarDomNow(100);

        if (sleepTimerModeRef.current === 'end_of_chapter') {
          playbackSessionIdRef.current += 1;
          clearSleepTimer();
          stopDeviceSpeechSynthesis();
          setIsPlaying(false);
          setIsLoading(false);
          isPlaybackActiveRef.current = false;
          backgroundAudioManager.pauseBackgroundPlayback();
          return;
        }

        if (autoNextRef.current && isAudioModeRef.current) {
          const curNovelNow = activeNovelRef.current;
          const curChapNow = activeChapterRef.current;
          const prefetched = nextChapterRef.current;
          const nextChap = curChapNow
            ? findNextChapterFor(curChapNow) ||
              (prefetched && prefetched.novelId === curNovelNow?.id ? prefetched.chapter : null)
            : null;

          // Chặn cứng auto-next ngay tại chương kế cận nếu là chương VIP chưa mua (tuyệt đối không nhảy cóc)
          if (curNovelNow && nextChap) {
            const nextDenial = getChapterAccessDenialReason(curNovelNow, nextChap);
            if (nextDenial === 'vip') {
              enforceStopForVipLock(curNovelNow, nextChap, true);
              return;
            }
          }

          // Chuyển chương ĐỒNG BỘ ngay trong luồng kết thúc đoạn cuối (không chờ await gọi mạng)
          if (curNovelNow && nextChap && isChapterPlayableNow(curNovelNow, nextChap)) {
            const hasMatchingPrefetch = Boolean(
              prefetched &&
                prefetched.novelId === curNovelNow.id &&
                prefetched.chapter.id === nextChap.id
            );
            const lockedVoice = getLockedSelectedVoice();
            const targetChap = hasMatchingPrefetch && prefetched ? prefetched.chapter : nextChap;
            const prefetchedVoiceMatches = Boolean(
              hasMatchingPrefetch &&
                prefetched?.resolvedVoice === lockedVoice &&
                (nextAudioUrlRef.current || prefetched?.mp3Url)
            );
            const prefetchedMp3 = (
              resolveChapterVoiceAudioUrl(targetChap, lockedVoice) ||
              (prefetchedVoiceMatches ? nextAudioUrlRef.current || prefetched?.mp3Url : '') ||
              ''
            ).trim();

            if (prefetchedMp3 && !isUserExplicitDeviceVoiceRef.current) {
              acquireAdvanceLock();
              try {
                backgroundAudioManager.ensureKeepAliveRunning();
                const nextVoice = lockedVoice || 'vi-VN-NamMinhNeural';
                resetPrefetchAbortController();
                directMp3PreloadedForRef.current.clear();
                nextChapterRef.current = null;
                nextAudioUrlRef.current = '';
                prefetchedIdRef.current = '';

                lastAutoAdvancedRef.current = {
                  key: makeChapterCacheKey(curNovelNow.id, targetChap.id),
                  at: Date.now(),
                };
                const nextNonce = playbackSessionIdRef.current + 1;
                playbackSessionIdRef.current = nextNonce;
                activeNovelRef.current = curNovelNow;
                activeChapterRef.current = targetChap;
                currentChapterRef.current = targetChap;
                voiceIdRef.current = nextVoice;

                // Gọi playDirectMp3Url trực tiếp: gắn toàn bộ listener (onended/onerror/onplaying) trước rồi mới gán audio.src & play() ĐỒNG BỘ
                void playDirectMp3UrlRef
                  .current(curNovelNow, targetChap, prefetchedMp3, nextNonce, {
                    isAutoAdvance: true,
                    startFromBeginning: true,
                  })
                  .finally(() => {
                    releaseAdvanceLock();
                  });

                setVoiceIdState(nextVoice);
                setActiveChapter(targetChap);
                setAudioError(null);
                setFallbackNotice(null);
                broadcastAudioChapterChange(curNovelNow, targetChap);
                syncListeningProgressToDatabase(curNovelNow, targetChap, 0);
              } catch {
                releaseAdvanceLock();
              }
              return;
            }

            // Chuyển chương ĐỒNG BỘ cho Giọng Máy (Google nữ): ưu tiên chunks đã prefetch, hoặc dựng ngay từ văn bản/sessionStorage đã có
            let syncDeviceChunks: QueuedAudioChunk[] = [];
            if (hasMatchingPrefetch && prefetched && prefetched.chunks.length > 0 && (!prefetched.mp3Url || isUserExplicitDeviceVoiceRef.current)) {
              syncDeviceChunks = [...prefetched.chunks];
            } else if (isUserExplicitDeviceVoiceRef.current || !prefetchedMp3) {
              const targetKey = makeChapterCacheKey(curNovelNow.id, targetChap.id);
              const cachedPrepared = preparedChaptersRef.current.get(targetKey);
              if (cachedPrepared && cachedPrepared.length > 0) {
                syncDeviceChunks = [...cachedPrepared];
              } else {
                const sessionChap = readPrefetchedChapterFromSession(curNovelNow.id, targetChap.id);
                const localText =
                  (targetChap.content && targetChap.content.trim()
                    ? targetChap.content
                    : sessionChap?.content) || '';
                if (localText.trim()) {
                  targetChap.content = localText;
                  syncDeviceChunks = buildChapterQueuedChunks(curNovelNow.id, targetChap, localText);
                  if (syncDeviceChunks.length > 0) {
                    preparedChaptersRef.current.set(targetKey, syncDeviceChunks);
                  }
                }
              }
            }

            if (syncDeviceChunks.length > 0 && (isUserExplicitDeviceVoiceRef.current || !prefetchedMp3)) {
              acquireAdvanceLock();
              try {
                backgroundAudioManager.ensureKeepAliveRunning();
                resetPrefetchAbortController();
                directMp3PreloadedForRef.current.clear();
                nextChapterRef.current = null;
                nextAudioUrlRef.current = '';
                prefetchedIdRef.current = '';

                lastAutoAdvancedRef.current = {
                  key: makeChapterCacheKey(curNovelNow.id, targetChap.id),
                  at: Date.now(),
                };
                playbackSessionIdRef.current += 1;
                activeNovelRef.current = curNovelNow;
                activeChapterRef.current = targetChap;
                currentChapterRef.current = targetChap;
                isDirectMp3Ref.current = false;
                voiceIdRef.current = 'device-fallback';
                queueChunksRef.current = syncDeviceChunks;
                chunksRef.current = syncDeviceChunks;
                currentChunkIndexRef.current = 0;
                activeQueueIndexRef.current = 0;
                isPlaybackActiveRef.current = true;

                setIsDirectMp3(false);
                setActiveChapter(targetChap);
                setVoiceIdState('device-fallback');
                setChunks(syncDeviceChunks);
                setCurrentChunkIndex(0);
                setIsPlaying(true);
                setAudioError(null);
                setFallbackNotice(null);

                backgroundAudioManager.startBackgroundPlayback({
                  title: formatChapterTitleForTTS(targetChap),
                  artist: `${curNovelNow.title} • Giọng Máy`,
                  album: 'Đạo Tâm',
                  coverImage: curNovelNow.coverImage,
                  mode: 'tts',
                  onPlay: () => {
                    resumeRef.current();
                  },
                  onPause: () => {
                    pauseRef.current();
                  },
                  onNext: () => {
                    handleNextRef.current();
                  },
                  onPrev: () => {
                    handlePrevRef.current();
                  },
                });

                broadcastAudioChapterChange(curNovelNow, targetChap);
                syncListeningProgressToDatabase(curNovelNow, targetChap, 0);
                void playChunkRef.current(0).finally(() => {
                  releaseAdvanceLock();
                });
              } catch {
                releaseAdvanceLock();
              }
              return;
            }
          }

          acquireAdvanceLock();
          try {
            await autoAdvanceNextChapterRef.current();
          } finally {
            releaseAdvanceLock();
          }
        } else {
          playbackSessionIdRef.current += 1;
          stopDeviceSpeechSynthesis();
          setIsPlaying(false);
          setIsLoading(false);
          isPlaybackActiveRef.current = false;
          backgroundAudioManager.pauseBackgroundPlayback();
        }
        return;
      }

      if (isDirectMp3Ref.current) {
        return;
      }

      if (!isAudioModeRef.current) {
        isAudioModeRef.current = true;
        setIsAudioMode(true);
      }

      const sessionNonce = playbackSessionIdRef.current;
      const chunkToken = `${sessionNonce}:::${queueIndex}:::${Date.now()}`;
      activeChunkTokenRef.current = chunkToken;

      const chunk = curQueue[queueIndex];
      const voiceAtSpeechStart = voiceIdRef.current;

      activeQueueIndexRef.current = queueIndex;
      currentChunkIndexRef.current = chunk.chapterChunkIndex;
      setCurrentChunkIndex(chunk.chapterChunkIndex);
      setAudioError(null);

      const curNovel = activeNovelRef.current;
      const curChap = activeChapterRef.current;

      // Prefetch duy nhất 1 lần cho chương kế tiếp khi bắt đầu phát hoặc gần cuối chương nếu chưa kịp prefetch (được khóa chặt bởi prefetchedIdsRef)
      if (
        autoNextRef.current &&
        (queueIndex === 0 || (queueIndex >= curQueue.length - 2 && !nextChapterRef.current))
      ) {
        preloadNextChapterRef.current();
      }

      // Chỉ dừng thẻ <audio> nếu thực sự đang có nguồn MP3 đang phát/tải (tránh reset <audio> liên tục ở từng đoạn Giọng Máy)
      if (audioRef.current && (audioRef.current.getAttribute('src') || !audioRef.current.paused)) {
        stopSingleAudioElement(true);
      }

      const wasSynthesisBusy =
        typeof window !== 'undefined' &&
        'speechSynthesis' in window &&
        (window.speechSynthesis.speaking ||
          window.speechSynthesis.pending ||
          window.speechSynthesis.paused);
      if (wasSynthesisBusy) {
        stopDeviceSpeechSynthesis();
      } else {
        if (speechKeepAliveRef.current) {
          clearInterval(speechKeepAliveRef.current);
          speechKeepAliveRef.current = null;
        }
        if (speechResumeTimerRef.current) {
          clearTimeout(speechResumeTimerRef.current);
          speechResumeTimerRef.current = null;
        }
        if (activeUtteranceRef.current) {
          activeUtteranceRef.current.onstart = null;
          activeUtteranceRef.current.onend = null;
          activeUtteranceRef.current.onerror = null;
          activeUtteranceRef.current = null;
        }
      }
      activeChunkTokenRef.current = chunkToken;
      setIsLoading(false);

      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        setIsPlaying(false);
        isPlaybackActiveRef.current = false;
        backgroundAudioManager.pauseBackgroundPlayback();
        setAudioError('Trình duyệt trên thiết bị này không hỗ trợ Giọng Máy.');
        return;
      }

      const speechSegments = splitTextForDeviceSpeech(chunk.text, 200);
      if (speechSegments.length === 0) {
        await playChunkRef.current(queueIndex + 1);
        return;
      }

      const isCurrentSpeechValid = () =>
        !isDirectMp3Ref.current &&
        sessionNonce === playbackSessionIdRef.current &&
        activeChunkTokenRef.current === chunkToken &&
        isPlaybackActiveRef.current &&
        isAudioModeRef.current &&
        activeQueueIndexRef.current === queueIndex &&
        voiceIdRef.current === voiceAtSpeechStart;

      if (curNovel && curChap) {
        saveListeningProgressLocal(curNovel, curChap, chunk.chapterChunkIndex);
        backgroundAudioManager.startBackgroundPlayback({
          title: formatChapterTitleForTTS(curChap),
          artist: `${curNovel.title} • Giọng Máy`,
          album: 'Đạo Tâm',
          coverImage: curNovel.coverImage,
          mode: 'tts',
          onPlay: () => {
            resumeRef.current();
          },
          onPause: () => {
            pauseRef.current();
          },
          onNext: () => {
            handleNextRef.current();
          },
          onPrev: () => {
            handlePrevRef.current();
          },
        });
      }
      updateProgressBarDomNow();

      const clearSpeechTimers = () => {
        if (speechKeepAliveRef.current) {
          clearInterval(speechKeepAliveRef.current);
          speechKeepAliveRef.current = null;
        }
        if (speechResumeTimerRef.current) {
          clearTimeout(speechResumeTimerRef.current);
          speechResumeTimerRef.current = null;
        }
      };

      const finishChunkAndAdvance = () => {
        clearSpeechTimers();
        if (!isCurrentSpeechValid()) return;
        playChunkRef.current(queueIndex + 1);
      };

      let currentSegIdx = 0;
      let silentWatchdogTicks = 0;
      let unstartedWatchdogTicks = 0;
      let segmentRetryCount = 0;
      let hasCurrentUtteranceStarted = false;

      const speakSegmentAt = (segIdx: number, isRetry = false) => {
        if (!isCurrentSpeechValid()) return;
        if (segIdx >= speechSegments.length) {
          finishChunkAndAdvance();
          return;
        }

        backgroundAudioManager.ensureKeepAliveRunning();
        currentSegIdx = segIdx;
        silentWatchdogTicks = 0;
        unstartedWatchdogTicks = 0;
        if (!isRetry) {
          segmentRetryCount = 0;
        }
        hasCurrentUtteranceStarted = false;

        const segText = speechSegments[segIdx];
        const utterance = new SpeechSynthesisUtterance(segText);
        utterance.lang = 'vi-VN';
        utterance.rate = Math.max(0.5, Math.min(3.0, playbackRateRef.current || 1.0));
        utterance.pitch = 1.0;

        const matchedVoice = getMatchingBrowserVoice();
        if (matchedVoice) {
          selectedBrowserVoiceRef.current = matchedVoice;
          utterance.voice = matchedVoice;
        } else {
          selectedBrowserVoiceRef.current = null;
        }

        activeUtteranceRef.current = utterance;

        utterance.onstart = () => {
          if (!isCurrentSpeechValid()) return;
          hasCurrentUtteranceStarted = true;
          silentWatchdogTicks = 0;
          unstartedWatchdogTicks = 0;
          segmentRetryCount = 0;
          pendingVisibilityRecoveryRef.current = null;
          advanceErrorRetryCountRef.current = 0;
          releaseAdvanceLock();
          backgroundAudioManager.setPlaybackState('playing');
          setIsPlaying(true);
          setIsLoading(false);
        };

        utterance.onend = () => {
          if (activeUtteranceRef.current === utterance) {
            activeUtteranceRef.current = null;
          }
          if (!isCurrentSpeechValid()) return;
          speakSegmentAt(segIdx + 1, false);
        };

        utterance.onerror = (event: SpeechSynthesisErrorEvent) => {
          if (activeUtteranceRef.current === utterance) {
            activeUtteranceRef.current = null;
          }
          if (event?.error === 'canceled') {
            return;
          }
          if (!isCurrentSpeechValid()) return;

          // Khi tắt màn hình hoặc OS ngắt thoáng qua ('interrupted'/'network'/'audio-busy'/'synthesis-failed'),
          // thử phát lại đúng câu hiện tại tối đa 2 lần (tuyệt đối không nhảy cóc chương hay lặp vô hạn)
          if (segmentRetryCount < MAX_SPEECH_SEGMENT_RETRIES) {
            segmentRetryCount += 1;
            if (speechResumeTimerRef.current) {
              clearTimeout(speechResumeTimerRef.current);
            }
            speechResumeTimerRef.current = setTimeout(() => {
              speechResumeTimerRef.current = null;
              if (!isCurrentSpeechValid()) return;
              try {
                window.speechSynthesis.cancel();
              } catch {}
              speakSegmentAt(segIdx, true);
            }, 800);
            return;
          }

          clearSpeechTimers();
          if (curNovel && curChap) {
            pendingVisibilityRecoveryRef.current = {
              novelId: curNovel.id,
              chapterId: curChap.id,
              voiceId: 'device-fallback',
              resumeAtSeconds: 0,
              mode: 'device-tts',
              queueIndex,
            };
          }
          setIsLoading(false);
          isLoadingRef.current = false;
          setIsPlaying(false);
          isPlaybackActiveRef.current = false;
          backgroundAudioManager.pauseBackgroundPlayback();
        };

        if (!isCurrentSpeechValid()) return;
        setIsPlaying(true);
        window.speechSynthesis.speak(utterance);
      };

      const startSpeakingSegments = () => {
        if (!isCurrentSpeechValid()) return;
        const beginPlayback = () => {
          if (!isCurrentSpeechValid()) return;
          speakSegmentAt(0, false);

          const isMobileUa =
            typeof navigator !== 'undefined' &&
            /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');

          let tickCounter = 0;
          speechKeepAliveRef.current = setInterval(() => {
            if (!isCurrentSpeechValid()) {
              if (speechKeepAliveRef.current) {
                clearInterval(speechKeepAliveRef.current);
                speechKeepAliveRef.current = null;
              }
              return;
            }
            tickCounter += 1;
            backgroundAudioManager.ensureKeepAliveRunning();
            try {
              if (window.speechSynthesis.paused) {
                window.speechSynthesis.resume();
                silentWatchdogTicks = 0;
                unstartedWatchdogTicks = 0;
                return;
              }
              // Chống lỗi Chrome Desktop tự im sau 15 giây nói liên tục
              if (!isMobileUa && tickCounter % 3 === 0 && window.speechSynthesis.speaking) {
                window.speechSynthesis.pause();
                window.speechSynthesis.resume();
              }
              const isSilentNow =
                !window.speechSynthesis.speaking &&
                !window.speechSynthesis.pending &&
                !window.speechSynthesis.paused;

              if (hasCurrentUtteranceStarted && isSilentNow) {
                // Utterance đã đọc xong nhưng trình duyệt nền bỏ sót sự kiện onend -> nối câu kế tiếp
                silentWatchdogTicks += 1;
                if (silentWatchdogTicks >= 2) {
                  silentWatchdogTicks = 0;
                  speakSegmentAt(currentSegIdx + 1, false);
                }
              } else if (!hasCurrentUtteranceStarted && isSilentNow) {
                // Utterance bị kẹt hàng đợi chưa kịp bắt đầu -> thử gọi lại tối đa 2 lần, không lặp vô hạn
                unstartedWatchdogTicks += 1;
                if (unstartedWatchdogTicks >= 2) {
                  unstartedWatchdogTicks = 0;
                  if (segmentRetryCount < MAX_SPEECH_SEGMENT_RETRIES) {
                    segmentRetryCount += 1;
                    try {
                      window.speechSynthesis.cancel();
                    } catch {}
                    speakSegmentAt(currentSegIdx, true);
                  } else {
                    clearSpeechTimers();
                    if (curNovel && curChap) {
                      pendingVisibilityRecoveryRef.current = {
                        novelId: curNovel.id,
                        chapterId: curChap.id,
                        voiceId: 'device-fallback',
                        resumeAtSeconds: 0,
                        mode: 'device-tts',
                        queueIndex,
                      };
                    }
                    setIsPlaying(false);
                    isPlaybackActiveRef.current = false;
                    backgroundAudioManager.pauseBackgroundPlayback();
                  }
                }
              } else {
                silentWatchdogTicks = 0;
                unstartedWatchdogTicks = 0;
              }
            } catch {}
          }, 2500);
        };

        const loadedVoices = window.speechSynthesis.getVoices() || [];
        if (loadedVoices.length === 0) {
          let settled = false;
          const finishWait = () => {
            if (settled) return;
            settled = true;
            if (speechVoiceWaitUnsubRef.current) {
              try {
                speechVoiceWaitUnsubRef.current();
              } catch {}
              speechVoiceWaitUnsubRef.current = null;
            }
            if (speechResumeTimerRef.current) {
              clearTimeout(speechResumeTimerRef.current);
              speechResumeTimerRef.current = null;
            }
            selectedBrowserVoiceRef.current = getMatchingBrowserVoice();
            beginPlayback();
          };
          const unsub = subscribeBrowserVoicesChanged(() => {
            if ((window.speechSynthesis.getVoices() || []).length > 0) {
              finishWait();
            }
          });
          speechVoiceWaitUnsubRef.current = unsub;
          speechResumeTimerRef.current = setTimeout(finishWait, 350);
          return;
        }

        beginPlayback();
      };

      // Chạy trực tiếp (hoặc qua microtask nếu vừa cancel) để tránh setTimeout bị trình duyệt bóp khi tắt màn hình > 5 phút
      if (wasSynthesisBusy) {
        queueMicrotask(startSpeakingSegments);
      } else {
        startSpeakingSegments();
      }
    },
    [
      acquireAdvanceLock,
      applyPlaybackRateLock,
      broadcastAudioChapterChange,
      clearSleepTimer,
      enforceStopForVipLock,
      findNextChapterFor,
      getChapterAccessDenialReason,
      getLockedSelectedVoice,
      isChapterPlayableNow,
      releaseAdvanceLock,
      saveListeningProgressLocal,
      stopDeviceSpeechSynthesis,
      stopSingleAudioElement,
      syncListeningProgressToDatabase,
      updateProgressBarDomNow,
    ]
  );

  useEffect(() => {
    playChunkRef.current = playChunk;
  }, [playChunk]);

  const resolveQueueIndexForChapterChunk = useCallback((localIndex: number): number => {
    const activeChap = activeChapterRef.current;
    const found = queueChunksRef.current.findIndex(
      (c) =>
        (!activeChap ||
          (c.chapterId === activeChap.id &&
            Number(c.chapterNumber) === Number(activeChap.number))) &&
        c.chapterChunkIndex === localIndex
    );
    if (found >= 0) return found;
    return Math.max(0, Math.min(localIndex, Math.max(0, (queueChunksRef.current?.length || 0) - 1)));
  }, []);

  const seekToTime = useCallback(
    (seconds: number) => {
      if (!isDirectMp3Ref.current) return;
      const audio = audioRef.current;
      if (!audio) return;
      const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
      const clamped = dur > 0 ? Math.max(0, Math.min(dur, seconds)) : Math.max(0, seconds);
      try {
        audio.currentTime = clamped;
        setMp3CurrentTime(clamped);
        updateProgressBarDomNow();
        backgroundAudioManager.updatePositionState(dur, clamped, playbackRateRef.current);
      } catch {}
    },
    [updateProgressBarDomNow]
  );

  useEffect(() => {
    seekToTimeRef.current = seekToTime;
  }, [seekToTime]);

  const playDirectMp3Url = useCallback(
    async (
      novel: Novel,
      chapter: Chapter,
      mp3Url: string,
      sessionNonce: number,
      options?: {
        isAutoAdvance?: boolean;
        forceReload?: boolean;
        resumeAtSeconds?: number;
        alreadyStartedSync?: boolean;
        syncPlayPromise?: Promise<void>;
        startFromBeginning?: boolean;
      }
    ) => {
      const audio = audioRef.current;
      if (!audio) {
        releaseAdvanceLock();
        return;
      }

      const directDenial = getChapterAccessDenialReason(novel, chapter);
      if (directDenial === 'vip') {
        enforceStopForVipLock(novel, chapter, Boolean(options?.isAutoAdvance));
        return;
      }
      if (directDenial === 'schedule') {
        const pubAt = getChapterPublishAt(chapter);
        setAudioError(
          pubAt
            ? `Chương ${chapter.number} chưa đến giờ phát hành (${formatScheduleFull(pubAt)}).`
            : `Chương ${chapter.number} hiện chưa mở phát hành.`
        );
        stopSingleAudioElement(true);
        releaseAdvanceLock();
        setIsPlaying(false);
        setIsLoading(false);
        return;
      }

      const cleanMp3Url = (mp3Url || '').trim();
      clearNetworkRecoveryTimer();
      stopDeviceSpeechSynthesis();

      const fallbackToDeviceTtsForChapter = async () => {
        if (sessionNonce !== playbackSessionIdRef.current || !isAudioModeRef.current) return;
        if (getChapterAccessDenialReason(novel, chapter) === 'vip') {
          enforceStopForVipLock(novel, chapter, Boolean(options?.isAutoAdvance));
          return;
        }
        clearNetworkRecoveryTimer();
        setNetworkStatusMessage(null);
        setAudioError(null);

        stopSingleAudioElement(true);
        activeAudioChapterIdRef.current = null;
        activeAudioSrcRef.current = null;
        isDirectMp3Ref.current = false;
        setIsDirectMp3(false);
        setActiveMp3Url(null);
        setMp3CurrentTime(0);
        setMp3Duration(0);

        setFallbackNotice(
          `Chương ${chapter.number} không phát được MP3 — tự động chuyển sang Giọng Máy`
        );

        const fallbackKey = makeChapterCacheKey(novel.id, chapter.id);
        let parsedChunks = preparedChaptersRef.current.get(fallbackKey);

        if (!parsedChunks || parsedChunks.length === 0) {
          let textContent = chapter.content || '';
          if (!textContent.trim()) {
            setIsLoading(true);
            try {
              const fetched = await fetchFullChapterContent(
                novel.id,
                chapter.id,
                chapter.number,
                novel.updatedAt
              );
              if (sessionNonce !== playbackSessionIdRef.current || !isAudioModeRef.current) {
                return;
              }
              if (fetched?.content) {
                textContent = fetched.content;
                chapter.content = fetched.content;
              }
            } catch {}
          }
          if (textContent.trim()) {
            parsedChunks = buildChapterQueuedChunks(novel.id, chapter, textContent);
            if (parsedChunks.length > 0) {
              preparedChaptersRef.current.set(fallbackKey, parsedChunks);
            }
          }
        }

        if (sessionNonce !== playbackSessionIdRef.current || !isAudioModeRef.current) {
          return;
        }

        const finalChunks = parsedChunks || [];
        if (finalChunks.length === 0) {
          isLoadingRef.current = false;
          setIsLoading(false);
          setIsPlaying(false);
          isPlaybackActiveRef.current = false;
          releaseAdvanceLock();
          backgroundAudioManager.pauseBackgroundPlayback();
          setIsMinimized(false);
          setAudioError(
            'Không thể phát tệp MP3 và chương này chưa có nội dung văn bản để đọc bằng Giọng Máy.'
          );
          return;
        }

        queueChunksRef.current = [...finalChunks];
        setChunks(finalChunks);
        chunksRef.current = finalChunks;
        setCurrentChunkIndex(0);
        currentChunkIndexRef.current = 0;
        activeQueueIndexRef.current = 0;
        isPlaybackActiveRef.current = true;
        releaseAdvanceLock();
        setIsPlaying(true);
        setIsLoading(false);

        backgroundAudioManager.updateMetadata(
          formatChapterTitleForTTS(chapter),
          `${novel.title} • Giọng Máy`,
          novel.coverImage,
          'Đạo Tâm'
        );

        await playChunkRef.current(0);
      };

      if (!cleanMp3Url) {
        await fallbackToDeviceTtsForChapter();
        return;
      }

      const currentAudioSrc = audio.currentSrc || audio.src || '';
      const isMatchingUrl =
        Boolean(cleanMp3Url) &&
        (activeAudioSrcRef.current === cleanMp3Url || currentAudioSrc === cleanMp3Url);
      const isSameLoadedSource =
        Boolean(options?.alreadyStartedSync) ||
        (!options?.forceReload &&
          !options?.isAutoAdvance &&
          !options?.startFromBeginning &&
          activeAudioChapterIdRef.current === chapter.id &&
          isMatchingUrl &&
          Boolean(currentAudioSrc) &&
          audio.readyState >= 1 &&
          !audio.error &&
          !audio.ended);

      audio.onended = null;
      audio.onerror = null;
      audio.onstalled = null;
      audio.onwaiting = null;
      audio.onplaying = null;
      audio.ontimeupdate = null;
      audio.onloadedmetadata = null;

      if (!isSameLoadedSource && !options?.isAutoAdvance && !options?.alreadyStartedSync) {
        try {
          audio.pause();
        } catch {}
      }

      isDirectMp3Ref.current = true;
      setIsDirectMp3(true);
      isAudioModeRef.current = true;
      setIsAudioMode(true);
      isPlaybackActiveRef.current = true;
      if (!options?.alreadyStartedSync && !options?.isAutoAdvance) {
        releaseAdvanceLock();
      }
      setAudioError(null);
      setFallbackNotice(null);
      if (!options?.forceReload) {
        networkRetryCountRef.current = 0;
        pendingVisibilityRecoveryRef.current = null;
        setNetworkStatusMessage(null);
      }
      isLoadingRef.current = !options?.alreadyStartedSync;
      setIsLoading(!options?.alreadyStartedSync);

      const token = `${sessionNonce}:::mp3:::${chapter.id}:::${cleanMp3Url}:::${Date.now()}`;
      activeChunkTokenRef.current = token;
      const preloadMarkerKey = `${sessionNonce}:::${chapter.id}:::${cleanMp3Url}`;

      const isMp3SessionValid = () =>
        isDirectMp3Ref.current &&
        sessionNonce === playbackSessionIdRef.current &&
        activeChunkTokenRef.current === token &&
        isAudioModeRef.current;

      const pendingResumeTime = options?.startFromBeginning
        ? 0
        : typeof options?.resumeAtSeconds === 'number' && options.resumeAtSeconds > 0
        ? options.resumeAtSeconds
        : options?.isAutoAdvance
        ? 0
        : readMp3SavedPosition(chapter.id, cleanMp3Url);
      if ((options?.isAutoAdvance || options?.startFromBeginning) && !options?.resumeAtSeconds) {
        clearMp3SavedPosition(chapter.id, cleanMp3Url);
      }
      let hasAppliedResume = Boolean(isSameLoadedSource && !options?.alreadyStartedSync);

      if (!isSameLoadedSource) {
        setMp3CurrentTime(pendingResumeTime > 1 ? pendingResumeTime : 0);
        setMp3Duration(0);
        lastKnownMp3TimeRef.current = pendingResumeTime > 1 ? pendingResumeTime : 0;
      }
      lastMp3TimeUiUpdateRef.current = 0;
      lastMp3PosSavedAtRef.current = Date.now();

      let hasPlayedThisSession = false;
      let hasTriggeredEnded = false;

      const warmNextMp3Connection = (nextUrl: string) => {
        const cleanNext = resolveEffectiveMp3LoadUrl((nextUrl || '').trim(), 0, false);
        if (!cleanNext || warmedMp3UrlsRef.current.has(cleanNext)) return;
        if (typeof fetch !== 'function') return;
        warmedMp3UrlsRef.current.add(cleanNext);
        if (warmedMp3UrlsRef.current.size > 30) {
          const oldest = warmedMp3UrlsRef.current.values().next().value;
          if (oldest) warmedMp3UrlsRef.current.delete(oldest);
        }
        // Đánh thức kết nối mạng / TLS của host MP3 ~25s trước khi hết chương (tối đa 1 lần/URL, tự ngắt sau 2.5s để không tốn băng thông)
        try {
          const ctrl = new AbortController();
          const abortTimer = setTimeout(() => {
            try {
              ctrl.abort();
            } catch {}
          }, 2500);
          const isSameOriginProxy = cleanNext.startsWith('/api/mp3-proxy');
          fetch(
            cleanNext,
            isSameOriginProxy
              ? {
                  method: 'GET',
                  headers: { Range: 'bytes=0-1' },
                  signal: ctrl.signal,
                }
              : {
                  method: 'GET',
                  mode: 'no-cors',
                  credentials: 'omit',
                  signal: ctrl.signal,
                }
          )
            .catch(() => {})
            .finally(() => {
              clearTimeout(abortTimer);
            });
        } catch {}
      };

      mp3RetryHandlerRef.current = () => {
        if (!isDirectMp3Ref.current || !isAudioModeRef.current) return;
        backgroundAudioManager.ensureKeepAliveRunning();
        const lockedVoice = getLockedSelectedVoice();
        const latestChapter =
          activeChapterRef.current && activeChapterRef.current.id === chapter.id
            ? activeChapterRef.current
            : chapter;
        const resumeAt =
          networkLostTimeRef.current > 0
            ? networkLostTimeRef.current
            : lastKnownMp3TimeRef.current;
        const directLockedUrl = resolveChapterVoiceAudioUrl(latestChapter, lockedVoice) || cleanMp3Url;

        const retryNonce = ++playbackSessionIdRef.current;
        const runRetry = async () => {
          let finalChapter = latestChapter;
          let finalUrl = directLockedUrl;
          // Chỉ gọi Firestore khi URL thực sự bị trống (0 lượt đọc thêm khi retry lỗi mạng lúc tắt màn hình)
          if (!finalUrl) {
            try {
              const hydrated = await ensureChapterMp3Hydrated(novel, latestChapter, lockedVoice);
              if (retryNonce !== playbackSessionIdRef.current || !isAudioModeRef.current) return;
              finalChapter = hydrated.chapter;
              if (hydrated.mp3Url) {
                finalUrl = hydrated.mp3Url;
                voiceIdRef.current = hydrated.resolvedVoice;
                setVoiceIdState(hydrated.resolvedVoice);
              }
            } catch {}
          }
          if (retryNonce !== playbackSessionIdRef.current || !isAudioModeRef.current) return;
          await playDirectMp3Url(novel, finalChapter, finalUrl || cleanMp3Url, retryNonce, {
            isAutoAdvance: false,
            forceReload: true,
            resumeAtSeconds: resumeAt,
          });
        };
        void runRetry();
      };

      const scheduleNetworkRecovery = (reason: 'stalled' | 'error') => {
        if (!isMp3SessionValid()) return;
        backgroundAudioManager.ensureKeepAliveRunning();
        const lockedVoice = getLockedSelectedVoice();
        const curT =
          Number.isFinite(audio.currentTime) && audio.currentTime > 0
            ? audio.currentTime
            : lastKnownMp3TimeRef.current;
        networkLostTimeRef.current = curT;
        if (curT > 1) {
          saveMp3Position(chapter.id, curT, cleanMp3Url);
        }

        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          waitingForOnlineRef.current = true;
          pendingVisibilityRecoveryRef.current = {
            novelId: novel.id,
            chapterId: chapter.id,
            voiceId: lockedVoice,
            resumeAtSeconds: curT,
            mode: 'mp3',
          };
          setIsLoading(true);
          setNetworkStatusMessage('Mất kết nối, đang chờ mạng...');
          return;
        }

        // Auto-retry có giới hạn lũy tiến (tối đa 4 lần: 1.2s -> 2.5s -> 4.0s -> 6.0s),
        // không báo lỗi MP3 sớm và không tạo vòng lặp vô hạn
        if (networkRetryCountRef.current < NETWORK_RECOVERY_MAX_RETRIES) {
          if (networkRetryTimerRef.current) return;
          const attemptIdx = networkRetryCountRef.current;
          const delayMs =
            NETWORK_RECOVERY_RETRY_DELAYS_MS[attemptIdx] ||
            NETWORK_RECOVERY_RETRY_DELAYS_MS[NETWORK_RECOVERY_RETRY_DELAYS_MS.length - 1];
          networkRetryCountRef.current += 1;
          setAudioError(null);
          setIsLoading(true);
          setNetworkStatusMessage(
            reason === 'stalled'
              ? `Mạng chậm, đang tải lại file MP3 (${networkRetryCountRef.current}/${NETWORK_RECOVERY_MAX_RETRIES})...`
              : `Đang thử tải lại file MP3 (${networkRetryCountRef.current}/${NETWORK_RECOVERY_MAX_RETRIES})...`
          );
          networkRetryTimerRef.current = setTimeout(() => {
            networkRetryTimerRef.current = null;
            if (!isMp3SessionValid()) return;
            mp3RetryHandlerRef.current?.();
          }, delayMs);
          return;
        }

        // Đánh dấu cần tự động phục hồi khi mở sáng màn hình lại hoặc có mạng trở lại (giữ nguyên giọng đang chọn trong selectedVoiceRef)
        pendingVisibilityRecoveryRef.current = {
          novelId: novel.id,
          chapterId: chapter.id,
          voiceId: lockedVoice,
          resumeAtSeconds: curT,
          mode: 'mp3',
        };

        const isScreenHidden =
          typeof document !== 'undefined' && document.visibilityState === 'hidden';
        if (isScreenHidden) {
          // Khi đang tắt màn hình và hết 4 lần retry (ví dụ rớt mạng): dừng gọn (không lặp vô hạn),
          // không báo lỗi "không tải được file mp3", chờ online/visibilitychange tự phát lại đúng giọng
          isLoadingRef.current = false;
          setIsLoading(false);
          setIsPlaying(false);
          isPlaybackActiveRef.current = false;
          releaseAdvanceLock();
          setAudioError(null);
          setNetworkStatusMessage('Tạm dừng do kết nối nền gián đoạn — sẽ tự phát lại khi có mạng hoặc mở màn hình.');
          backgroundAudioManager.pauseBackgroundPlayback();
          return;
        }

        fallbackToDeviceTtsForChapter().catch(() => {});
      };

      const preloadNextAfterMp3 = async () => {
        if (!autoNextRef.current || !isMp3SessionValid()) return;
        const alreadyHasNext =
          nextChapterRef.current &&
          nextChapterRef.current.novelId === novel.id &&
          nextChapterRef.current.chapter.id !== chapter.id &&
          Boolean(
            nextChapterRef.current.chapter.content &&
              nextChapterRef.current.chapter.content.trim()
          );
        if (directMp3PreloadedForRef.current.has(preloadMarkerKey) && alreadyHasNext) return;
        let nextChap = findNextChapterFor(chapter);
        if (!nextChap) {
          const resolved = await resolveNeighborChapter(novel, chapter, 'next');
          nextChap = resolved.target;
        }
        if (!nextChap || !isChapterPlayableNow(novel, nextChap)) {
          clearNextMp3PreloadLink();
          nextChapterRef.current = null;
          nextAudioUrlRef.current = '';
          prefetchedIdRef.current = '';
          return;
        }
        try {
          await preloadChapterForAudio(novel, nextChap);
          if (
            nextChapterRef.current &&
            nextChapterRef.current.novelId === novel.id &&
            nextChapterRef.current.chapter.id === nextChap.id
          ) {
            directMp3PreloadedForRef.current.add(preloadMarkerKey);
          }
        } catch {}
      };

      // Bổ sung nạp văn bản chương hiện tại nếu thiếu (từ RAM/cache/1 getDoc) để màn hình đọc không bị trắng chữ khi tự chuyển chương
      if (!(chapter.content && chapter.content.trim())) {
        fetchFullChapterContent(novel.id, chapter.id, chapter.number, novel.updatedAt)
          .then((fetched) => {
            if (!fetched?.content || !isMp3SessionValid()) return;
            const hydratedChap: Chapter = {
              ...(activeChapterRef.current?.id === chapter.id ? activeChapterRef.current : chapter),
              content: fetched.content,
              wordCount:
                fetched.wordCount ||
                chapter.wordCount ||
                fetched.content.split(/\s+/).filter(Boolean).length,
            };
            chapter.content = fetched.content;
            if (hydratedChap.wordCount) chapter.wordCount = hydratedChap.wordCount;
            activeChapterRef.current = hydratedChap;
            currentChapterRef.current = hydratedChap;
            setActiveChapter(hydratedChap);
            writePrefetchedChapterToSession(novel.id, hydratedChap);
            if (Array.isArray(chaptersListRef.current)) {
              const idx = chaptersListRef.current.findIndex(
                (c) => c.id === hydratedChap.id || Number(c.number) === Number(hydratedChap.number)
              );
              if (idx >= 0) {
                chaptersListRef.current[idx] = { ...chaptersListRef.current[idx], ...hydratedChap };
              }
            }
            broadcastAudioChapterChange(novel, hydratedChap);
          })
          .catch(() => {});
      }

      audio.onloadedmetadata = () => {
        if (!isMp3SessionValid()) return;
        applyPlaybackRateLock(audio, playbackRateRef.current);
        const dur = Number.isFinite(audio.duration) ? audio.duration : 0;
        if (!hasAppliedResume && pendingResumeTime > 1 && dur > 0 && dur - pendingResumeTime > 5) {
          hasAppliedResume = true;
          try {
            audio.currentTime = pendingResumeTime;
            lastKnownMp3TimeRef.current = pendingResumeTime;
            setMp3CurrentTime(pendingResumeTime);
          } catch {}
        }
        setMp3Duration(dur);
        updateProgressBarDomNow();
        backgroundAudioManager.updatePositionState(
          dur,
          audio.currentTime,
          playbackRateRef.current
        );
      };

      audio.onplaying = () => {
        if (!isMp3SessionValid()) return;
        hasPlayedThisSession = true;
        if (mp3StallDebounceTimerRef.current) {
          clearTimeout(mp3StallDebounceTimerRef.current);
          mp3StallDebounceTimerRef.current = null;
        }
        if (networkRetryTimerRef.current) {
          clearTimeout(networkRetryTimerRef.current);
          networkRetryTimerRef.current = null;
        }
        networkRetryCountRef.current = 0;
        advanceErrorRetryCountRef.current = 0;
        pendingVisibilityRecoveryRef.current = null;
        isVisibilityRecoveringRef.current = false;
        releaseAdvanceLock();
        waitingForOnlineRef.current = false;
        setAudioError(null);
        setNetworkStatusMessage(null);
        isLoadingRef.current = false;
        setIsLoading(false);
        setIsPlaying(true);
        applyPlaybackRateLock(audio, playbackRateRef.current);
        backgroundAudioManager.ensureKeepAliveRunning();
        backgroundAudioManager.setPlaybackState('playing');
        const dur = Number.isFinite(audio.duration) ? audio.duration : 0;
        if (dur > 0) setMp3Duration(dur);
        backgroundAudioManager.updatePositionState(
          dur,
          audio.currentTime,
          playbackRateRef.current
        );
        // Pre-fetch 1 lần duy nhất cho chương + 1 (khóa chặt bởi prefetchedIdsRef)
        if (autoNextRef.current) {
          preloadNextAfterMp3().catch(() => {});
        }
      };

      audio.ontimeupdate = () => {
        if (!isMp3SessionValid()) return;
        const cur = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
        const dur = Number.isFinite(audio.duration) ? audio.duration : 0;
        if (cur > 0.5) {
          hasPlayedThisSession = true;
        }
        if (cur > 0) {
          lastKnownMp3TimeRef.current = cur;
        }
        // ~25 giây trước khi hết chương: đánh thức kết nối host MP3 của chương kế tiếp 1 lần duy nhất (chống rớt socket khi tắt màn hình)
        if (
          autoNextRef.current &&
          dur > 15 &&
          dur - cur <= 25 &&
          nextAudioUrlRef.current
        ) {
          warmNextMp3Connection(nextAudioUrlRef.current);
        }
        const now = Date.now();
        // Chỉ lưu tiến trình currentTime vào localStorage, TUYỆT ĐỐI KHÔNG ghi Firestore hay gọi prefetch trong timeupdate
        if (cur > 1 && now - lastMp3PosSavedAtRef.current >= MP3_POSITION_SAVE_THROTTLE_MS) {
          lastMp3PosSavedAtRef.current = now;
          saveMp3Position(chapter.id, cur, cleanMp3Url);
        }
        if (now - lastMp3TimeUiUpdateRef.current >= 250) {
          lastMp3TimeUiUpdateRef.current = now;
          setMp3CurrentTime(cur);
          if (dur > 0) {
            setMp3Duration(dur);
          }
          backgroundAudioManager.updatePositionState(dur, cur, playbackRateRef.current);
        }
      };

      audio.onwaiting = () => {
        if (!isMp3SessionValid()) return;
        isLoadingRef.current = true;
        setIsLoading(true);
      };

      audio.onstalled = () => {
        if (!isMp3SessionValid()) return;
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          scheduleNetworkRecovery('stalled');
          return;
        }
        if (mp3StallDebounceTimerRef.current) {
          clearTimeout(mp3StallDebounceTimerRef.current);
        }
        const stalledAtTime = audio.currentTime;
        mp3StallDebounceTimerRef.current = setTimeout(() => {
          mp3StallDebounceTimerRef.current = null;
          if (!isMp3SessionValid()) return;
          if (audio.paused || audio.ended) return;
          if (Math.abs(audio.currentTime - stalledAtTime) < 0.1 && audio.readyState < 3) {
            scheduleNetworkRecovery('stalled');
          }
        }, 4000);
      };

      audio.onended = () => {
        if (!isMp3SessionValid()) return;
        // KHÔNG chặn theo isLoadingRef.current vì sự kiện onwaiting sát cuối file MP3 thường bật isLoading=true ngay trước onended!
        if (hasTriggeredEnded || isAdvancingRef.current) return;
        // Chỉ chặn sự kiện ended giả ở giây 0 trước khi file thực sự phát; cho phép sai số VBR MP3 ở cuối chương
        const endedDuration = audio.duration;
        const endedCurrentTime = audio.currentTime;
        if (!hasPlayedThisSession && (!Number.isFinite(endedCurrentTime) || endedCurrentTime < 0.5)) {
          return;
        }
        if (
          Number.isFinite(endedDuration) &&
          endedDuration > 10 &&
          Number.isFinite(endedCurrentTime) &&
          endedCurrentTime < Math.min(endedDuration * 0.5, endedDuration - 15)
        ) {
          return;
        }
        hasTriggeredEnded = true;
        isLoadingRef.current = false;
        backgroundAudioManager.ensureKeepAliveRunning();
        clearNetworkRecoveryTimer();
        clearMp3SavedPosition(chapter.id, cleanMp3Url);
        lastKnownMp3TimeRef.current = 0;
        updateProgressBarDomNow(100);

        if (sleepTimerModeRef.current === 'end_of_chapter') {
          playbackSessionIdRef.current += 1;
          clearSleepTimer();
          stopDeviceSpeechSynthesis();
          releaseAdvanceLock();
          setIsPlaying(false);
          isLoadingRef.current = false;
          setIsLoading(false);
          isPlaybackActiveRef.current = false;
          backgroundAudioManager.pauseBackgroundPlayback();
          return;
        }

        if (!autoNextRef.current) {
          playbackSessionIdRef.current += 1;
          stopDeviceSpeechSynthesis();
          releaseAdvanceLock();
          setIsPlaying(false);
          isLoadingRef.current = false;
          setIsLoading(false);
          isPlaybackActiveRef.current = false;
          backgroundAudioManager.pauseBackgroundPlayback();
          return;
        }

        const curNovel = activeNovelRef.current || novel;
        const curChap = currentChapterRef.current || activeChapterRef.current || chapter;
        const prefetched = nextChapterRef.current;
        const nextChapFromList = findNextChapterFor(curChap);
        const prefetchedMatchesNextNum =
          prefetched &&
          prefetched.novelId === curNovel.id &&
          Number(prefetched.chapter.number) === Number(curChap.number) + 1
            ? prefetched.chapter
            : null;
        const nextChap = nextChapFromList || prefetchedMatchesNextNum;

        if (!nextChap) {
          const maxExpected = Math.max(
            Number(curNovel.totalChapters || 0),
            Number(curNovel.latestChapterNumber || 0),
            0
          );
          if (maxExpected === 0 || Number(curChap.number || 0) < maxExpected) {
            acquireAdvanceLock();
            void autoAdvanceNextChapterRef.current().finally(() => {
              releaseAdvanceLock();
            });
            return;
          }
          playbackSessionIdRef.current += 1;
          stopDeviceSpeechSynthesis();
          releaseAdvanceLock();
          setIsPlaying(false);
          isLoadingRef.current = false;
          setIsLoading(false);
          isPlaybackActiveRef.current = false;
          backgroundAudioManager.pauseBackgroundPlayback();
          return;
        }

        const nextDenial = getChapterAccessDenialReason(curNovel, nextChap);
        if (nextDenial === 'vip') {
          enforceStopForVipLock(curNovel, nextChap, true);
          return;
        }
        if (nextDenial === 'schedule') {
          playbackSessionIdRef.current += 1;
          stopSingleAudioElement(true);
          stopDeviceSpeechSynthesis();
          clearNextMp3PreloadLink();
          nextChapterRef.current = null;
          nextAudioUrlRef.current = '';
          prefetchedIdRef.current = '';
          releaseAdvanceLock();
          setIsPlaying(false);
          isLoadingRef.current = false;
          setIsLoading(false);
          isPlaybackActiveRef.current = false;
          backgroundAudioManager.pauseBackgroundPlayback();
          return;
        }

        const isPrefetchedMatch = Boolean(
          prefetched &&
            prefetched.novelId === curNovel.id &&
            prefetched.chapter.id === nextChap.id
        );
        const candidateChap = isPrefetchedMatch && prefetched ? prefetched.chapter : nextChap;
        const lockedVoice = getLockedSelectedVoice();

        // 1. LUỒNG CHUYỂN CHƯƠNG ĐỒNG BỘ (SYNCHRONOUS) NGAY TRÊN CÙNG THẺ <audio> CỐ ĐỊNH (GIỮ PHIÊN PHÁT NỀN KHI TẮT MÀN HÌNH)
        // Luôn ưu tiên lấy đúng URL MP3 theo giọng đang chọn trong selectedVoiceRef.current.
        // Nếu chưa có URL cho giọng đang chọn và chương kế tiếp chưa được nạp đầy đủ (isPrefetchedMatch === false),
        // đi xuống bước 3 để await fetchFullChapterContent lấy đủ URL MP3 trước khi gán audio.src.
        const directLockedVoiceUrl = resolveChapterVoiceAudioUrl(candidateChap, lockedVoice);
        const prefetchedMatchesLockedVoice = Boolean(
          isPrefetchedMatch &&
            prefetched?.resolvedVoice === lockedVoice &&
            (nextAudioUrlRef.current || prefetched?.mp3Url)
        );
        const fallbackHydratedMp3Url = isPrefetchedMatch
          ? (
              resolveChapterVoiceAudioUrl(candidateChap, 'vi-VN-NamMinhNeural') ||
              resolveChapterVoiceAudioUrl(candidateChap, 'vi-VN-HoaiMyNeural') ||
              ''
            ).trim()
          : '';
        const syncNextMp3Url = (
          directLockedVoiceUrl ||
          (prefetchedMatchesLockedVoice ? nextAudioUrlRef.current || prefetched?.mp3Url : '') ||
          fallbackHydratedMp3Url ||
          ''
        ).trim();

        if (syncNextMp3Url && !isUserExplicitDeviceVoiceRef.current) {
          acquireAdvanceLock();
          try {
            backgroundAudioManager.ensureKeepAliveRunning();
            const targetVoice = directLockedVoiceUrl
              ? lockedVoice
              : prefetchedMatchesLockedVoice && prefetched?.resolvedVoice
              ? prefetched.resolvedVoice
              : resolveChapterVoiceAudioUrl(candidateChap, 'vi-VN-NamMinhNeural')
              ? 'vi-VN-NamMinhNeural'
              : 'vi-VN-HoaiMyNeural';

            resetPrefetchAbortController();
            directMp3PreloadedForRef.current.clear();
            nextChapterRef.current = null;
            nextAudioUrlRef.current = '';
            prefetchedIdRef.current = '';

            lastAutoAdvancedRef.current = {
              key: makeChapterCacheKey(curNovel.id, candidateChap.id),
              at: Date.now(),
            };
            const nextNonce = ++playbackSessionIdRef.current;
            activeNovelRef.current = curNovel;
            activeChapterRef.current = candidateChap;
            currentChapterRef.current = candidateChap;
            voiceIdRef.current = targetVoice;

            // Gọi playDirectMp3Url trực tiếp: hàm gắn toàn bộ listener (onerror/onended/onplaying)
            // TRƯỚC rồi mới gán audio.src và gọi audio.play() ĐỒNG BỘ ngay trong cùng tick sự kiện onended!
            void playDirectMp3Url(curNovel, candidateChap, syncNextMp3Url, nextNonce, {
              isAutoAdvance: true,
              startFromBeginning: true,
            }).finally(() => {
              releaseAdvanceLock();
            });

            setActiveChapter(candidateChap);
            setVoiceIdState(targetVoice);
            broadcastAudioChapterChange(curNovel, candidateChap);
            syncListeningProgressToDatabase(curNovel, candidateChap, 0);
          } catch {
            releaseAdvanceLock();
          }
          return;
        }

        // 2. Nếu chương kế tiếp không có MP3 nhưng đã tải sẵn văn bản Giọng Máy trong nextChapterRef -> nối tiếng ngay lập tức
        if (isPrefetchedMatch && prefetched && prefetched.chunks.length > 0) {
          acquireAdvanceLock();
          try {
            const nextChunks = [...prefetched.chunks];
            resetPrefetchAbortController();
            directMp3PreloadedForRef.current.clear();
            nextChapterRef.current = null;
            nextAudioUrlRef.current = '';
            prefetchedIdRef.current = '';

            lastAutoAdvancedRef.current = {
              key: makeChapterCacheKey(curNovel.id, candidateChap.id),
              at: Date.now(),
            };
            playbackSessionIdRef.current += 1;
            activeNovelRef.current = curNovel;
            activeChapterRef.current = candidateChap;
            currentChapterRef.current = candidateChap;
            isDirectMp3Ref.current = false;
            voiceIdRef.current = 'device-fallback';
            queueChunksRef.current = nextChunks;
            chunksRef.current = nextChunks;
            currentChunkIndexRef.current = 0;
            activeQueueIndexRef.current = 0;
            isPlaybackActiveRef.current = true;

            setIsDirectMp3(false);
            setActiveChapter(candidateChap);
            setVoiceIdState('device-fallback');
            setChunks(nextChunks);
            setCurrentChunkIndex(0);
            setIsPlaying(true);
            setAudioError(null);
            setFallbackNotice(null);

            backgroundAudioManager.startBackgroundPlayback({
              title: formatChapterTitleForTTS(candidateChap),
              artist: `${curNovel.title} • Giọng Máy`,
              album: 'Đạo Tâm',
              coverImage: curNovel.coverImage,
              mode: 'tts',
              onPlay: () => {
                resumeRef.current();
              },
              onPause: () => {
                pauseRef.current();
              },
              onNext: () => {
                handleNextRef.current();
              },
              onPrev: () => {
                handlePrevRef.current();
              },
            });

            broadcastAudioChapterChange(curNovel, candidateChap);
            syncListeningProgressToDatabase(curNovel, candidateChap, 0);
            void playChunkRef.current(0).finally(() => {
              releaseAdvanceLock();
            });
          } catch {
            releaseAdvanceLock();
          }
          return;
        }

        // 3. Dự phòng nếu người dùng tua sát cuối chương trước khi prefetch xong
        acquireAdvanceLock();
        void autoAdvanceNextChapterRef.current().finally(() => {
          releaseAdvanceLock();
        });
      };

      audio.loop = false;
      audio.removeAttribute('crossorigin');
      audio.setAttribute('playsinline', 'true');
      audio.setAttribute('webkit-playsinline', 'true');
      (audio as any).playsInline = true;
      if (!isSameLoadedSource) {
        const effectiveLoadUrl = resolveEffectiveMp3LoadUrl(
          cleanMp3Url,
          networkRetryCountRef.current,
          Boolean(options?.forceReload)
        );
        if (options?.forceReload) {
          // Xả sạch pipeline giải mã cũ TRƯỚC KHI gắn onerror để tránh Chrome/Safari kẹt lỗi cache range hoặc bắn onerror rỗng
          audio.onerror = null;
          try {
            audio.pause();
            audio.removeAttribute('src');
            audio.load();
          } catch {}
        }
        activeAudioChapterIdRef.current = chapter.id;
        activeAudioSrcRef.current = cleanMp3Url;
        setActiveMp3Url((prev) => (prev === cleanMp3Url ? prev : cleanMp3Url));
        audio.onerror = () => {
          if (!isMp3SessionValid()) return;
          if (!(audio.currentSrc || audio.src)) return;
          scheduleNetworkRecovery('error');
        };
        audio.src = effectiveLoadUrl;
        if (isIosOrSafariBrowser()) {
          try {
            audio.load();
          } catch {}
        }
      } else {
        activeAudioChapterIdRef.current = chapter.id;
        activeAudioSrcRef.current = cleanMp3Url;
        setActiveMp3Url((prev) => (prev === cleanMp3Url ? prev : cleanMp3Url));
        audio.onerror = () => {
          if (!isMp3SessionValid()) return;
          if (!(audio.currentSrc || audio.src)) return;
          scheduleNetworkRecovery('error');
        };
      }
      applyPlaybackRateLock(audio, playbackRateRef.current);

      backgroundAudioManager.startBackgroundPlayback({
        title: formatChapterTitleForTTS(chapter),
        artist: `${novel.title} • ${formatVoiceArtistLabel(voiceIdRef.current)}`,
        album: 'Đạo Tâm',
        coverImage: novel.coverImage,
        mode: 'mp3',
        onPlay: () => {
          resumeRef.current();
        },
        onPause: () => {
          pauseRef.current();
        },
        onNext: () => {
          handleNextRef.current();
        },
        onPrev: () => {
          handlePrevRef.current();
        },
      });

      const attemptPlay = async (allowAbortRetry: boolean): Promise<void> => {
        try {
          applyPlaybackRateLock(audio, playbackRateRef.current);
          if (allowAbortRetry && options?.alreadyStartedSync && options?.syncPlayPromise) {
            await options.syncPlayPromise;
          } else {
            await audio.play();
          }
          if (!isMp3SessionValid()) return;
          applyPlaybackRateLock(audio, playbackRateRef.current);
          backgroundAudioManager.setPlaybackState('playing');
          releaseAdvanceLock();
          advanceErrorRetryCountRef.current = 0;
          isLoadingRef.current = false;
          setIsLoading(false);
          setIsPlaying(true);
          // Pre-fetch duy nhất 1 lần cho chương kế tiếp (được khóa chặt bởi prefetchedIdsRef)
          if (autoNextRef.current) {
            preloadNextAfterMp3().catch(() => {});
          }
        } catch (err: any) {
          if (!isMp3SessionValid()) return;
          if (isAbortLikeError(err)) {
            if (allowAbortRetry) {
              await new Promise((r) => setTimeout(r, 80));
              if (!isMp3SessionValid()) return;
              await attemptPlay(false);
              return;
            }
            releaseAdvanceLock();
            isLoadingRef.current = false;
            setIsLoading(false);
            return;
          }
          if (err?.name === 'NotAllowedError') {
            if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
              pendingVisibilityRecoveryRef.current = {
                novelId: novel.id,
                chapterId: chapter.id,
                voiceId: getLockedSelectedVoice(),
                resumeAtSeconds: lastKnownMp3TimeRef.current || 0,
              };
            }
            isLoadingRef.current = false;
            setIsLoading(false);
            setIsPlaying(false);
            isPlaybackActiveRef.current = false;
            releaseAdvanceLock();
            backgroundAudioManager.pauseBackgroundPlayback();
            return;
          }
          releaseAdvanceLock();
          scheduleNetworkRecovery('error');
        }
      };

      await attemptPlay(true);
    },
    [
      acquireAdvanceLock,
      applyPlaybackRateLock,
      broadcastAudioChapterChange,
      clearNetworkRecoveryTimer,
      clearSleepTimer,
      enforceStopForVipLock,
      ensureChapterMp3Hydrated,
      findNextChapterFor,
      formatVoiceArtistLabel,
      getChapterAccessDenialReason,
      getLockedSelectedVoice,
      isChapterPlayableNow,
      preloadChapterForAudio,
      releaseAdvanceLock,
      resetPrefetchAbortController,
      resolveNeighborChapter,
      stopDeviceSpeechSynthesis,
      stopSingleAudioElement,
      syncListeningProgressToDatabase,
      updateProgressBarDomNow,
    ]
  );

  useEffect(() => {
    playDirectMp3UrlRef.current = playDirectMp3Url;
  }, [playDirectMp3Url]);

  const play = useCallback(
    async (startIndex?: number) => {
      setAudioError(null);
      isAudioModeRef.current = true;
      setIsAudioMode(true);
      setIsBarVisible(true);

      if (activeNovelRef.current && activeChapterRef.current) {
        const denial = getChapterAccessDenialReason(
          activeNovelRef.current,
          activeChapterRef.current
        );
        if (denial === 'vip') {
          enforceStopForVipLock(activeNovelRef.current, activeChapterRef.current, false);
          return;
        }
        if (denial === 'schedule') {
          stopAllAudioOutputs(true);
          setIsPlaying(false);
          setIsLoading(false);
          return;
        }
      }

      if (isDirectMp3Ref.current && activeNovelRef.current && activeChapterRef.current) {
        const directUrl = resolveChapterVoiceAudioUrl(
          activeChapterRef.current,
          voiceIdRef.current
        );
        if (directUrl) {
          const audio = audioRef.current;
          if (
            audio &&
            activeAudioChapterIdRef.current === activeChapterRef.current.id &&
            activeAudioSrcRef.current === directUrl &&
            Boolean(audio.currentSrc || audio.src) &&
            audio.readyState >= 1 &&
            !audio.ended &&
            !audio.error
          ) {
            isPlaybackActiveRef.current = true;
            try {
              audio.loop = false;
              audio.removeAttribute('crossorigin');
              applyPlaybackRateLock(audio, playbackRateRef.current);
              await audio.play();
              applyPlaybackRateLock(audio, playbackRateRef.current);
              setIsPlaying(true);
              setIsLoading(false);
              backgroundAudioManager.startBackgroundPlayback({
                title: formatChapterTitleForTTS(activeChapterRef.current),
                artist: `${activeNovelRef.current.title} • ${formatVoiceArtistLabel(voiceIdRef.current)}`,
                album: 'Đạo Tâm',
                coverImage: activeNovelRef.current.coverImage,
                mode: 'mp3',
                onPlay: () => resumeRef.current(),
                onPause: () => pauseRef.current(),
                onNext: () => handleNextRef.current(),
                onPrev: () => handlePrevRef.current(),
              });
              return;
            } catch (err: any) {
              if (isAbortLikeError(err)) {
                setIsLoading(false);
                return;
              }
              if (err?.name === 'NotAllowedError') {
                setIsLoading(false);
                setIsPlaying(false);
                isPlaybackActiveRef.current = false;
                backgroundAudioManager.pauseBackgroundPlayback();
                return;
              }
            }
          }
          await playDirectMp3Url(
            activeNovelRef.current,
            activeChapterRef.current,
            directUrl,
            ++playbackSessionIdRef.current
          );
          return;
        }
      }

      if (!prefetchAbortRef.current || prefetchAbortRef.current.signal.aborted) {
        prefetchAbortRef.current = new AbortController();
      }
      isPlaybackActiveRef.current = true;
      releaseAdvanceLock();
      setIsPlaying(true);
      const targetQueueIdx =
        startIndex !== undefined
          ? resolveQueueIndexForChapterChunk(startIndex)
          : activeQueueIndexRef.current >= 0
          ? activeQueueIndexRef.current
          : 0;
      await playChunkRef.current(targetQueueIdx);
    },
    [
      applyPlaybackRateLock,
      enforceStopForVipLock,
      formatVoiceArtistLabel,
      getChapterAccessDenialReason,
      playDirectMp3Url,
      releaseAdvanceLock,
      resolveQueueIndexForChapterChunk,
      setIsBarVisible,
      stopAllAudioOutputs,
    ]
  );

  const pause = useCallback(() => {
    playbackSessionIdRef.current += 1;
    isPlaybackActiveRef.current = false;
    pendingVisibilityRecoveryRef.current = null;
    clearNetworkRecoveryTimer();
    setNetworkStatusMessage(null);
    if (isDirectMp3Ref.current && activeChapterRef.current && audioRef.current) {
      const curTime =
        Number.isFinite(audioRef.current.currentTime) && audioRef.current.currentTime > 1
          ? audioRef.current.currentTime
          : lastKnownMp3TimeRef.current;
      if (curTime > 1) {
        saveMp3Position(activeChapterRef.current.id, curTime, activeAudioSrcRef.current);
      }
    }
    setIsPlaying(false);
    setIsLoading(false);
    audioRef.current?.pause();
    stopDeviceSpeechSynthesis();
    backgroundAudioManager.pauseBackgroundPlayback();
    syncListeningProgressToDatabase(
      activeNovelRef.current,
      activeChapterRef.current,
      currentChunkIndexRef.current
    );
  }, [clearNetworkRecoveryTimer, stopDeviceSpeechSynthesis, syncListeningProgressToDatabase]);

  const resume = useCallback(async () => {
    setAudioError(null);
    pendingVisibilityRecoveryRef.current = null;
    isAudioModeRef.current = true;
    setIsAudioMode(true);
    setIsBarVisible(true);

    if (activeNovelRef.current && activeChapterRef.current) {
      const denial = getChapterAccessDenialReason(
        activeNovelRef.current,
        activeChapterRef.current
      );
      if (denial === 'vip') {
        enforceStopForVipLock(activeNovelRef.current, activeChapterRef.current, false);
        return;
      }
      if (denial === 'schedule') {
        stopAllAudioOutputs(true);
        setIsPlaying(false);
        setIsLoading(false);
        return;
      }
    }

    if (isDirectMp3Ref.current && activeNovelRef.current && activeChapterRef.current) {
      const audio = audioRef.current;
      const lockedVoice = getLockedSelectedVoice();
      let directUrl =
        resolveChapterVoiceAudioUrl(activeChapterRef.current, lockedVoice) ||
        resolveChapterVoiceAudioUrl(activeChapterRef.current, voiceIdRef.current);
      if (!directUrl) {
        const hydrated = await ensureChapterMp3Hydrated(
          activeNovelRef.current,
          activeChapterRef.current,
          lockedVoice
        );
        directUrl = hydrated.mp3Url;
        if (directUrl) {
          voiceIdRef.current = hydrated.resolvedVoice;
          setVoiceIdState(hydrated.resolvedVoice);
        }
      }
      if (
        audio &&
        activeAudioChapterIdRef.current === activeChapterRef.current.id &&
        activeAudioSrcRef.current === directUrl &&
        Boolean(audio.currentSrc || audio.src) &&
        audio.readyState >= 1 &&
        !audio.ended &&
        !audio.error
      ) {
        isPlaybackActiveRef.current = true;
        try {
          audio.loop = false;
          audio.removeAttribute('crossorigin');
          applyPlaybackRateLock(audio, playbackRateRef.current);
          await audio.play();
          applyPlaybackRateLock(audio, playbackRateRef.current);
          setIsPlaying(true);
          setIsLoading(false);
          backgroundAudioManager.startBackgroundPlayback({
            title: formatChapterTitleForTTS(activeChapterRef.current),
            artist: `${activeNovelRef.current.title} • ${formatVoiceArtistLabel(voiceIdRef.current)}`,
            album: 'Đạo Tâm',
            coverImage: activeNovelRef.current.coverImage,
            mode: 'mp3',
            onPlay: () => resumeRef.current(),
            onPause: () => pauseRef.current(),
            onNext: () => handleNextRef.current(),
            onPrev: () => handlePrevRef.current(),
          });
          return;
        } catch (err: any) {
          if (isAbortLikeError(err)) {
            setIsLoading(false);
            return;
          }
          if (err?.name === 'NotAllowedError') {
            setIsLoading(false);
            setIsPlaying(false);
            isPlaybackActiveRef.current = false;
            backgroundAudioManager.pauseBackgroundPlayback();
            return;
          }
        }
      }
      if (directUrl) {
        await playDirectMp3Url(
          activeNovelRef.current,
          activeChapterRef.current,
          directUrl,
          ++playbackSessionIdRef.current
        );
        return;
      }
    }

    if (!prefetchAbortRef.current || prefetchAbortRef.current.signal.aborted) {
      prefetchAbortRef.current = new AbortController();
    }
    if (activeQueueIndexRef.current < 0) {
      await play(0);
      return;
    }

    isPlaybackActiveRef.current = true;
    setIsPlaying(true);
    await playChunkRef.current(activeQueueIndexRef.current);
  }, [
    applyPlaybackRateLock,
      enforceStopForVipLock,
      ensureChapterMp3Hydrated,
      formatVoiceArtistLabel,
      getChapterAccessDenialReason,
      getLockedSelectedVoice,
      play,
      playDirectMp3Url,
      setIsBarVisible,
      stopAllAudioOutputs,
    ]
  );

  const retryCurrentChunk = useCallback(async () => {
    setAudioError(null);
    setNetworkStatusMessage(null);
    pendingVisibilityRecoveryRef.current = null;
    networkRetryCountRef.current = 0;
    isAudioModeRef.current = true;
    setIsAudioMode(true);
    setIsBarVisible(true);

    if (activeNovelRef.current && activeChapterRef.current) {
      const denial = getChapterAccessDenialReason(
        activeNovelRef.current,
        activeChapterRef.current
      );
      if (denial === 'vip') {
        enforceStopForVipLock(activeNovelRef.current, activeChapterRef.current, false);
        return;
      }
      if (denial === 'schedule') {
        stopAllAudioOutputs(true);
        setIsPlaying(false);
        setIsLoading(false);
        return;
      }
    }

    if (isDirectMp3Ref.current && activeNovelRef.current && activeChapterRef.current) {
      const lockedVoice = getLockedSelectedVoice();
      const hydrated = await ensureChapterMp3Hydrated(
        activeNovelRef.current,
        activeChapterRef.current,
        lockedVoice
      );
      if (hydrated.mp3Url) {
        voiceIdRef.current = hydrated.resolvedVoice;
        setVoiceIdState(hydrated.resolvedVoice);
        await playDirectMp3Url(
          activeNovelRef.current,
          hydrated.chapter,
          hydrated.mp3Url,
          ++playbackSessionIdRef.current,
          {
            forceReload: true,
            resumeAtSeconds:
              networkLostTimeRef.current > 0
                ? networkLostTimeRef.current
                : lastKnownMp3TimeRef.current,
          }
        );
        return;
      }
    }

    if (!prefetchAbortRef.current || prefetchAbortRef.current.signal.aborted) {
      prefetchAbortRef.current = new AbortController();
    }

    const targetQueueIdx =
      activeQueueIndexRef.current >= 0
        ? activeQueueIndexRef.current
        : Math.max(0, currentChunkIndexRef.current);

    isPlaybackActiveRef.current = true;
    releaseAdvanceLock();
    setIsPlaying(true);
    await playChunkRef.current(targetQueueIdx);
  }, [
    enforceStopForVipLock,
    ensureChapterMp3Hydrated,
    getChapterAccessDenialReason,
    getLockedSelectedVoice,
    playDirectMp3Url,
    releaseAdvanceLock,
    setIsBarVisible,
    stopAllAudioOutputs,
  ]);

  const togglePlay = useCallback(() => {
    if (isPlaying) {
      pause();
    } else {
      resume();
    }
  }, [isPlaying, pause, resume]);

  const seekToChunk = useCallback(
    async (index: number) => {
      if (activeNovelRef.current && activeChapterRef.current) {
        const denial = getChapterAccessDenialReason(
          activeNovelRef.current,
          activeChapterRef.current
        );
        if (denial === 'vip') {
          enforceStopForVipLock(activeNovelRef.current, activeChapterRef.current, false);
          return;
        }
      }
      if (isDirectMp3Ref.current) return;
      if (index < 0 || index >= (chunksRef.current?.length || 0)) return;
      setAudioError(null);
      isAudioModeRef.current = true;
      setIsAudioMode(true);
      if (!prefetchAbortRef.current || prefetchAbortRef.current.signal.aborted) {
        prefetchAbortRef.current = new AbortController();
      }
      isPlaybackActiveRef.current = true;
      releaseAdvanceLock();
      const targetQueueIdx = resolveQueueIndexForChapterChunk(index);
      await playChunkRef.current(targetQueueIdx);
    },
    [releaseAdvanceLock, resolveQueueIndexForChapterChunk]
  );

  const handleSkipNext = useCallback(async () => {
    if (isDirectMp3Ref.current) {
      const a = audioRef.current;
      if (a) {
        seekToTime((a.currentTime || 0) + 15);
      }
      return;
    }
    const nextQueueIdx = activeQueueIndexRef.current + 1;
    if (nextQueueIdx < (queueChunksRef.current?.length || 0)) {
      setAudioError(null);
      isAudioModeRef.current = true;
      setIsAudioMode(true);
      isPlaybackActiveRef.current = true;
      releaseAdvanceLock();
      await playChunkRef.current(nextQueueIdx);
    } else if (autoNextRef.current) {
      await handleNextRef.current();
    }
  }, [releaseAdvanceLock, seekToTime]);

  const handleSkipPrev = useCallback(async () => {
    if (isDirectMp3Ref.current) {
      const a = audioRef.current;
      if (a) {
        seekToTime((a.currentTime || 0) - 15);
      }
      return;
    }
    const prevQueueIdx = Math.max(0, activeQueueIndexRef.current - 1);
    setAudioError(null);
    isAudioModeRef.current = true;
    setIsAudioMode(true);
    isPlaybackActiveRef.current = true;
    releaseAdvanceLock();
    await playChunkRef.current(prevQueueIdx);
  }, [releaseAdvanceLock, seekToTime]);

  useEffect(() => {
    skipNextRef.current = handleSkipNext;
    skipPrevRef.current = handleSkipPrev;
    pauseRef.current = pause;
    resumeRef.current = resume;
  }, [handleSkipNext, handleSkipPrev, pause, resume]);

  const setVoiceId = useCallback(
    (newVoice: string) => {
      const normalized = normalizeEdgeVoiceId(newVoice);
      const isExplicitDevice = isDeviceFallbackVoice(normalized);
      const curNovel = activeNovelRef.current;
      const curChap = activeChapterRef.current;
      const curChapterKey = curNovel && curChap ? makeChapterCacheKey(curNovel.id, curChap.id) : '';

      isUserExplicitDeviceVoiceRef.current = isExplicitDevice;
      explicitChapterVoiceRef.current = curChapterKey
        ? { chapterKey: curChapterKey, voiceId: normalized }
        : null;
      preferredVoiceIdRef.current = normalized;
      selectedVoiceRef.current = normalized;
      pendingVisibilityRecoveryRef.current = null;
      isVisibilityRecoveringRef.current = false;
      setVoiceIdState(normalized);
      voiceIdRef.current = normalized;
      setAudioError(null);
      setFallbackNotice(null);
      setNetworkStatusMessage(null);

      // Không lưu 'device-fallback' sang localStorage để không làm kẹt các chương/truyện có MP3 sau đó
      if (!isExplicitDevice) {
        try {
          const stored = safeGetItem('daotam_reader_settings');
          const parsed = stored ? JSON.parse(stored) : {};
          safeSetItem(
            'daotam_reader_settings',
            JSON.stringify({
              ...parsed,
              selectedVoiceId: normalized,
              selectedVoiceExplicitDevice: false,
            })
          );
        } catch {}
      }

      if (!curNovel || !curChap) {
        return;
      }

      // Kiểm tra lại quyền nghe khi đổi giọng (Nam Minh <-> Hằng Nga)
      const voiceDenial = getChapterAccessDenialReason(curNovel, curChap);
      if (voiceDenial === 'vip') {
        enforceStopForVipLock(curNovel, curChap, false);
        return;
      }

      const wasActive =
        isPlaybackActiveRef.current || isBarVisibleRef.current || Boolean(audioErrorRef.current);
      const shouldAutoPlay = isPlaybackActiveRef.current || Boolean(audioErrorRef.current);

      playbackSessionIdRef.current += 1;
      stopAllAudioOutputs(true);
      activeAudioChapterIdRef.current = null;
      activeAudioSrcRef.current = null;
      nextChapterRef.current = null;
      nextAudioUrlRef.current = '';
      prefetchedIdRef.current = '';
      clearNextMp3PreloadLink();
      releaseAdvanceLock();
      advanceErrorRetryCountRef.current = 0;

      if (wasActive) {
        playChapterRef.current(
          curNovel,
          curChap,
          shouldAutoPlay,
          chaptersListRef.current,
          shouldAutoPlay
        );
      }
    },
    [enforceStopForVipLock, getChapterAccessDenialReason, releaseAdvanceLock, stopAllAudioOutputs]
  );

  const setPlaybackRate = useCallback(
    (rate: number) => {
      const clampedRate = Math.max(0.5, Math.min(3.0, Number(rate) || 1.0));
      setPlaybackRateState(clampedRate);
      playbackRateRef.current = clampedRate;
      applyPlaybackRateLock(audioRef.current, clampedRate);
      if (isDirectMp3Ref.current && audioRef.current) {
        backgroundAudioManager.updatePositionState(
          audioRef.current.duration,
          audioRef.current.currentTime,
          clampedRate
        );
      }
      safeSetItem(AUDIO_PLAYBACK_RATE_STORAGE_KEY, String(clampedRate));
      try {
        const stored = safeGetItem('daotam_reader_settings');
        const parsed = stored ? JSON.parse(stored) : {};
        safeSetItem('daotam_reader_settings', JSON.stringify({ ...parsed, voiceSpeed: clampedRate }));
      } catch {}

      if (!isDirectMp3Ref.current && isPlaybackActiveRef.current && activeQueueIndexRef.current >= 0) {
        playbackSessionIdRef.current += 1;
        stopDeviceSpeechSynthesis();
        playChunkRef.current(activeQueueIndexRef.current);
      }
    },
    [applyPlaybackRateLock, stopDeviceSpeechSynthesis]
  );

  const setAutoNext = useCallback((auto: boolean) => {
    setAutoNextState(auto);
    autoNextRef.current = auto;
    try {
      const stored = safeGetItem('daotam_reader_settings');
      const parsed = stored ? JSON.parse(stored) : {};
      safeSetItem('daotam_reader_settings', JSON.stringify({ ...parsed, autoNextChapter: auto }));
    } catch {}
    if (auto && isAudioModeRef.current) {
      preloadNextChapterRef.current();
    }
  }, []);

  const playChapter = useCallback(
    async (
      novel: Novel,
      chapter: Chapter,
      autoStart = true,
      chapterList?: Chapter[],
      userExplicitAction = false,
      options?: { isAutoAdvance?: boolean; startChunkIndex?: number; startFromBeginning?: boolean }
    ) => {
      const chapterRequestKey = makeChapterCacheKey(novel.id, chapter.id);

      // Chặn gọi đè phát lại <audio> từ ChapterReader useEffect ngay sau khi AudioContext vừa tự chuyển chương thành công,
      // nhưng VẪN đảm bảo kích hoạt prefetch N+2 và bổ sung văn bản nếu thiếu (tuyệt đối không chạm vào <audio>).
      if (
        !userExplicitAction &&
        !options?.isAutoAdvance &&
        options?.startChunkIndex === undefined &&
        lastAutoAdvancedRef.current?.key === chapterRequestKey &&
        Date.now() - lastAutoAdvancedRef.current.at < 3000 &&
        (isPlaybackActiveRef.current || isAdvancingRef.current)
      ) {
        const curActive = activeChapterRef.current;
        if (curActive && curActive.id === chapter.id && !(curActive.content && curActive.content.trim())) {
          if (chapter.content && chapter.content.trim()) {
            const hydrated = { ...curActive, content: chapter.content };
            activeChapterRef.current = hydrated;
            currentChapterRef.current = hydrated;
            setActiveChapter(hydrated);
            broadcastAudioChapterChange(novel, hydrated);
          } else {
            fetchFullChapterContent(novel.id, chapter.id, chapter.number, novel.updatedAt)
              .then((fetched) => {
                if (!fetched?.content || activeChapterRef.current?.id !== chapter.id) return;
                const hydrated: Chapter = {
                  ...activeChapterRef.current,
                  content: fetched.content,
                  wordCount: fetched.wordCount || activeChapterRef.current.wordCount,
                };
                activeChapterRef.current = hydrated;
                currentChapterRef.current = hydrated;
                setActiveChapter(hydrated);
                writePrefetchedChapterToSession(novel.id, hydrated);
                broadcastAudioChapterChange(novel, hydrated);
              })
              .catch(() => {});
          }
        }
        if (autoNextRef.current && !nextChapterRef.current) {
          preloadNextChapterRef.current();
        }
        return;
      }

      // Chặn tuyệt đối phát MP3 / đọc trước đối với chương VIP chưa mua HOẶC chương chưa đến giờ phát hành / đang ẩn
      const chapterDenial = getChapterAccessDenialReason(novel, chapter);
      if (chapterDenial === 'vip') {
        enforceStopForVipLock(novel, chapter, Boolean(options?.isAutoAdvance));
        return;
      }
      if (chapterDenial === 'schedule') {
        inFlightChapterLoadKeyRef.current = null;
        releaseAdvanceLock();
        stopAllAudioOutputs(true);
        const pubAt = getChapterPublishAt(chapter);
        setAudioError(
          pubAt
            ? `Chương ${chapter.number} chưa đến giờ phát hành (${formatScheduleFull(pubAt)}).`
            : `Chương ${chapter.number} hiện chưa mở phát hành.`
        );
        setIsPlaying(false);
        setIsLoading(false);
        return;
      }
      setVipBlockedTarget(null);

      if (userExplicitAction) {
        releaseAdvanceLock();
        inFlightChapterLoadKeyRef.current = null;
      } else if (!options?.isAutoAdvance && inFlightChapterLoadKeyRef.current === chapterRequestKey) {
        return;
      }
      inFlightChapterLoadKeyRef.current = chapterRequestKey;

      const currentNonce = ++playbackSessionIdRef.current;
      const isAutoAdvance = Boolean(options?.isAutoAdvance);
      if (!isAutoAdvance) {
        releaseAdvanceLock();
      }
      directMp3PreloadedForRef.current.clear();
      if (!isAutoAdvance) {
        advanceErrorRetryCountRef.current = 0;
        nextChapterRef.current = null;
        nextAudioUrlRef.current = '';
        prefetchedIdRef.current = '';
      }

      const isSavedDisabled = safeGetItem('daotam_audio_bar_visible') === 'false';
      const willActivateAudio = autoStart && (!isSavedDisabled || userExplicitAction);

      const existingAudio = audioRef.current;
      const isAudioAlreadyPlayingTarget = Boolean(
        !options?.startChunkIndex &&
          !options?.startFromBeginning &&
          existingAudio &&
          activeAudioChapterIdRef.current === chapter.id &&
          activeAudioSrcRef.current &&
          (existingAudio.currentSrc === activeAudioSrcRef.current ||
            existingAudio.src === activeAudioSrcRef.current) &&
          !existingAudio.error &&
          !existingAudio.ended
      );

      clearNetworkRecoveryTimer();
      setNetworkStatusMessage(null);
      resetPrefetchAbortController();
      if (!isAutoAdvance && !isAudioAlreadyPlayingTarget) {
        stopAllAudioOutputs(false);
      } else {
        stopDeviceSpeechSynthesis();
      }
      queueChunksRef.current = [];
      setChunks([]);
      chunksRef.current = [];
      setCurrentChunkIndex(-1);
      currentChunkIndexRef.current = -1;
      activeQueueIndexRef.current = -1;

      if (willActivateAudio || userExplicitAction) {
        isAudioModeRef.current = true;
        setIsAudioMode(true);
        if (!prefetchAbortRef.current || prefetchAbortRef.current.signal.aborted) {
          prefetchAbortRef.current = new AbortController();
        }
      }

      const prevNovel = activeNovelRef.current;
      const prevChapter = activeChapterRef.current;
      const isSwitchingToAnotherChapter =
        Boolean(prevNovel && prevChapter) &&
        (prevNovel?.id !== novel.id ||
          prevChapter?.id !== chapter.id ||
          Number(prevChapter?.number) !== Number(chapter.number));

      if (isSwitchingToAnotherChapter && prevNovel && prevChapter) {
        if (
          isDirectMp3Ref.current &&
          audioRef.current &&
          audioRef.current.currentTime > 1 &&
          !audioRef.current.ended
        ) {
          saveMp3Position(prevChapter.id, audioRef.current.currentTime, activeAudioSrcRef.current);
        }
        if (currentChunkIndexRef.current >= 0) {
          syncListeningProgressToDatabase(prevNovel, prevChapter, currentChunkIndexRef.current);
        }
      }

      if (Array.isArray(chapterList) && (chapterList?.length || 0) > 0) {
        const sorted = filterPlayableChapters(novel, chapterList).sort(
          (a, b) => Number(a.number) - Number(b.number)
        );
        setChaptersList(sorted);
        chaptersListRef.current = sorted;
      } else if (Array.isArray(novel.chapters) && (novel.chapters?.length || 0) > 0) {
        const sorted = filterPlayableChapters(novel, novel.chapters).sort(
          (a, b) => Number(a.number) - Number(b.number)
        );
        setChaptersList(sorted);
        chaptersListRef.current = sorted;
      }

      const matchedListChapter = chaptersListRef.current.find(
        (c) => c.id === chapter.id || Number(c.number) === Number(chapter.number)
      );
      const sessionCachedChap = readPrefetchedChapterFromSession(novel.id, chapter.id);
      const effectiveChapter: Chapter = {
        ...chapter,
        title: chapter.title || matchedListChapter?.title || sessionCachedChap?.title || `Chương ${chapter.number}`,
        wordCount: chapter.wordCount || matchedListChapter?.wordCount || sessionCachedChap?.wordCount,
        content:
          (chapter.content && chapter.content.trim()
            ? chapter.content
            : matchedListChapter?.content && matchedListChapter.content.trim()
            ? matchedListChapter.content
            : sessionCachedChap?.content) || '',
        audioUrl:
          (chapter.audioUrl || matchedListChapter?.audioUrl || sessionCachedChap?.audioUrl || '').trim() ||
          undefined,
        audioUrlMale:
          (
            chapter.audioUrlMale ||
            matchedListChapter?.audioUrlMale ||
            sessionCachedChap?.audioUrlMale ||
            ''
          ).trim() || undefined,
        audioUrlFemale:
          (
            chapter.audioUrlFemale ||
            matchedListChapter?.audioUrlFemale ||
            sessionCachedChap?.audioUrlFemale ||
            ''
          ).trim() || undefined,
        mp3Url:
          (chapter.mp3Url || matchedListChapter?.mp3Url || sessionCachedChap?.mp3Url || '').trim() ||
          undefined,
        maleAudioUrl:
          (
            chapter.maleAudioUrl ||
            matchedListChapter?.maleAudioUrl ||
            sessionCachedChap?.maleAudioUrl ||
            ''
          ).trim() || undefined,
        audio:
          (chapter.audio || matchedListChapter?.audio || sessionCachedChap?.audio || '').trim() ||
          undefined,
        femaleAudioUrl:
          (
            chapter.femaleAudioUrl ||
            matchedListChapter?.femaleAudioUrl ||
            sessionCachedChap?.femaleAudioUrl ||
            ''
          ).trim() || undefined,
        mp3Female:
          (chapter.mp3Female || matchedListChapter?.mp3Female || sessionCachedChap?.mp3Female || '').trim() ||
          undefined,
      };

      setAudioError(null);
      setFallbackNotice(null);
      setActiveNovel(novel);
      setActiveChapter(effectiveChapter);
      activeNovelRef.current = novel;
      activeChapterRef.current = effectiveChapter;
      currentChapterRef.current = effectiveChapter;

      if (!isSavedDisabled || userExplicitAction) {
        setIsBarVisible(true);
        if (userExplicitAction) {
          setIsMinimized(false);
        }
      }

      // Khi đang tự chuyển chương (hoặc đổi chương trong CÙNG bộ truyện), GIỮ NGUYÊN lựa chọn giọng hiện tại:
      // - Nếu độc giả chọn Nam Minh / Hằng Nga -> khóa theo selectedVoiceRef.current
      // - Nếu độc giả chủ động chọn Giọng Máy (Google nữ) trong cùng bộ truyện -> giữ nguyên Giọng Máy để tự chuyển chương liên tục!
      const isSameNovelSession = Boolean(prevNovel && prevNovel.id === novel.id);
      const explicitForThisChapter =
        explicitChapterVoiceRef.current?.chapterKey === chapterRequestKey
          ? explicitChapterVoiceRef.current
          : null;
      const keepExplicitDeviceVoice = Boolean(
        (explicitForThisChapter && isDeviceFallbackVoice(explicitForThisChapter.voiceId)) ||
          (isUserExplicitDeviceVoiceRef.current && (isAutoAdvance || isSameNovelSession))
      );
      const isExplicitDeviceForThisChapter = keepExplicitDeviceVoice;
      if (keepExplicitDeviceVoice) {
        isUserExplicitDeviceVoiceRef.current = true;
        preferredVoiceIdRef.current = 'device-fallback';
        selectedVoiceRef.current = 'device-fallback';
      } else if (!explicitForThisChapter) {
        isUserExplicitDeviceVoiceRef.current = false;
        explicitChapterVoiceRef.current = null;
        const lockedSelected = getLockedSelectedVoice();
        preferredVoiceIdRef.current = lockedSelected;
      } else {
        isUserExplicitDeviceVoiceRef.current = false;
        preferredVoiceIdRef.current = explicitForThisChapter.voiceId;
        selectedVoiceRef.current = explicitForThisChapter.voiceId;
      }

      const initialAvailability = getNovelVoiceAvailability(
        novel,
        chaptersListRef.current,
        effectiveChapter
      );
      let resolvedVoice = resolveEffectiveVoiceForNovel(
        preferredVoiceIdRef.current,
        initialAvailability,
        effectiveChapter,
        { isUserExplicitDevice: isExplicitDeviceForThisChapter, chapterLinksLoaded: false }
      );
      let directAudioUrl = resolveChapterVoiceAudioUrl(effectiveChapter, preferredVoiceIdRef.current);
      const preferredMissingOnChapter =
        !isExplicitDeviceForThisChapter && !directAudioUrl;
      if (directAudioUrl) {
        resolvedVoice = preferredVoiceIdRef.current;
      } else {
        directAudioUrl = resolveChapterVoiceAudioUrl(effectiveChapter, resolvedVoice);
      }
      if (!preferredMissingOnChapter && voiceIdRef.current !== resolvedVoice) {
        voiceIdRef.current = resolvedVoice;
        setVoiceIdState(resolvedVoice);
      }
      let effectiveNovel: Novel = novel;

      try {
        if (!directAudioUrl || preferredMissingOnChapter || !(effectiveChapter.content && effectiveChapter.content.trim())) {
          // Trên iPhone/iPad Safari: nếu phải chờ (await) tải link MP3 từ Firestore trước khi phát,
          // mở khóa đồng bộ chính thẻ <audio> ngay trong cú chạm tay đầu tiên bằng 1s WAV im lặng trong RAM
          // để sau khi await xong audio.play() không bị Safari chặn (NotAllowedError / hết hiệu lực User Gesture).
          if (
            (userExplicitAction || willActivateAudio) &&
            !isExplicitDeviceForThisChapter &&
            isIosOrSafariBrowser() &&
            audioRef.current &&
            audioRef.current.paused
          ) {
            try {
              const primeAudio = audioRef.current;
              const silentWavUrl = backgroundAudioManager.getSilentWavBlobUrl();
              if (silentWavUrl && !activeAudioSrcRef.current) {
                primeAudio.onerror = null;
                primeAudio.onended = null;
                primeAudio.setAttribute('playsinline', 'true');
                primeAudio.setAttribute('webkit-playsinline', 'true');
                (primeAudio as any).playsInline = true;
                primeAudio.src = silentWavUrl;
                const unlockPromise = primeAudio.play();
                if (unlockPromise && typeof unlockPromise.then === 'function') {
                  unlockPromise
                    .then(() => {
                      if (primeAudio.src === silentWavUrl && !activeAudioSrcRef.current) {
                        try {
                          primeAudio.pause();
                        } catch {}
                      }
                    })
                    .catch(() => {});
                }
              }
            } catch {}
          }
          try {
            let fetched = await fetchFullChapterContent(
              novel.id,
              effectiveChapter.id,
              effectiveChapter.number,
              novel.updatedAt,
              { maxRetries: 2, retryDelayMs: 1000 }
            );
            if (currentNonce !== playbackSessionIdRef.current) return;

            const audioKeys: Array<keyof Pick<
              Chapter,
              | 'audioUrl'
              | 'audioUrlMale'
              | 'audioUrlFemale'
              | 'mp3Url'
              | 'maleAudioUrl'
              | 'audio'
              | 'femaleAudioUrl'
              | 'mp3Female'
            >> = [
              'audioUrl',
              'audioUrlMale',
              'audioUrlFemale',
              'mp3Url',
              'maleAudioUrl',
              'audio',
              'femaleAudioUrl',
              'mp3Female',
            ];

            let updatedContent = false;
            let updatedLinks = false;
            const applyFetchedData = (src: Partial<Chapter> | null | undefined) => {
              if (!src) return;
              if (src.content && !(effectiveChapter.content && effectiveChapter.content.trim())) {
                effectiveChapter.content = src.content;
                updatedContent = true;
              }
              if (src.wordCount && !effectiveChapter.wordCount) {
                effectiveChapter.wordCount = src.wordCount;
              }
              for (const k of audioKeys) {
                const incoming = typeof src[k] === 'string' ? src[k]!.trim() : '';
                if (incoming && !effectiveChapter[k]) {
                  effectiveChapter[k] = incoming;
                  updatedLinks = true;
                }
              }
            };

            applyFetchedData(fetched);

            // Dự phòng: nếu vẫn chưa có URL MP3 cho giọng đang chọn, gọi thêm fetchSingleChapterMetadata
            if (
              !isExplicitDeviceForThisChapter &&
              !resolveChapterVoiceAudioUrl(effectiveChapter, preferredVoiceIdRef.current) &&
              Number(effectiveChapter.number) > 0
            ) {
              try {
                const fetchedMeta = await fetchSingleChapterMetadata(
                  novel.id,
                  Number(effectiveChapter.number)
                );
                if (currentNonce !== playbackSessionIdRef.current) return;
                applyFetchedData(fetchedMeta);
              } catch {}
            }

            const refreshedAvailability = getNovelVoiceAvailability(
              novel,
              chaptersListRef.current,
              effectiveChapter
            );
            resolvedVoice = resolveEffectiveVoiceForNovel(
              preferredVoiceIdRef.current,
              refreshedAvailability,
              effectiveChapter,
              { isUserExplicitDevice: isUserExplicitDeviceVoiceRef.current, chapterLinksLoaded: true }
            );
            if (voiceIdRef.current !== resolvedVoice) {
              voiceIdRef.current = resolvedVoice;
              setVoiceIdState(resolvedVoice);
            }
            directAudioUrl = resolveChapterVoiceAudioUrl(effectiveChapter, resolvedVoice);

            if (updatedLinks || updatedContent) {
              if (
                updatedLinks &&
                ((refreshedAvailability.hasMaleMp3 && !novel.hasMaleAudio) ||
                  (refreshedAvailability.hasFemaleMp3 && !novel.hasFemaleAudio))
              ) {
                effectiveNovel = {
                  ...novel,
                  hasMaleAudio: Boolean(novel.hasMaleAudio || refreshedAvailability.hasMaleMp3),
                  hasFemaleAudio: Boolean(
                    novel.hasFemaleAudio || refreshedAvailability.hasFemaleMp3
                  ),
                  hasAudio: Boolean(
                    novel.hasAudio ||
                      refreshedAvailability.hasMaleMp3 ||
                      refreshedAvailability.hasFemaleMp3
                  ),
                };
                activeNovelRef.current = effectiveNovel;
                setActiveNovel(effectiveNovel);
              }

              const clonedChap = { ...effectiveChapter };
              setActiveChapter(clonedChap);
              activeChapterRef.current = clonedChap;
              currentChapterRef.current = clonedChap;
              writePrefetchedChapterToSession(effectiveNovel.id, clonedChap);
              if (Array.isArray(chaptersListRef.current)) {
                const idx = chaptersListRef.current.findIndex(
                  (c) => c.id === clonedChap.id || Number(c.number) === Number(clonedChap.number)
                );
                if (idx >= 0) {
                  chaptersListRef.current[idx] = { ...chaptersListRef.current[idx], ...clonedChap };
                }
              }
              if (updatedContent) {
                broadcastAudioChapterChange(effectiveNovel, clonedChap);
              }
            }
          } catch {}
        }

        if (!directAudioUrl && !isExplicitDeviceForThisChapter) {
          const maleUrl = resolveChapterVoiceAudioUrl(effectiveChapter, 'vi-VN-NamMinhNeural');
          const femaleUrl = resolveChapterVoiceAudioUrl(effectiveChapter, 'vi-VN-HoaiMyNeural');
          if (maleUrl) {
            resolvedVoice = 'vi-VN-NamMinhNeural';
            directAudioUrl = maleUrl;
          } else if (femaleUrl) {
            resolvedVoice = 'vi-VN-HoaiMyNeural';
            directAudioUrl = femaleUrl;
          }
          if (voiceIdRef.current !== resolvedVoice) {
            voiceIdRef.current = resolvedVoice;
            setVoiceIdState(resolvedVoice);
          }
        }

        if (directAudioUrl) {
          setFallbackNotice(null);
          if (isSwitchingToAnotherChapter) {
            syncListeningProgressToDatabase(effectiveNovel, effectiveChapter, 0);
          }
          if (willActivateAudio) {
            safeSetItem('daotam_audio_active', 'true');
            await playDirectMp3Url(effectiveNovel, effectiveChapter, directAudioUrl, currentNonce, {
              isAutoAdvance,
              startFromBeginning: options?.startFromBeginning,
            });
          } else {
            isDirectMp3Ref.current = true;
            setIsDirectMp3(true);
            isPlaybackActiveRef.current = false;
            setIsPlaying(false);
            setIsLoading(false);
            stopAllAudioOutputs(false);
            backgroundAudioManager.pauseBackgroundPlayback();
          }
          return;
        }

        stopSingleAudioElement(true);
        activeAudioChapterIdRef.current = null;
        activeAudioSrcRef.current = null;
        isDirectMp3Ref.current = false;
        setIsDirectMp3(false);
        setActiveMp3Url(null);
        setMp3CurrentTime(0);
        setMp3Duration(0);

        // Chương này chưa có cả MP3 Nam Minh lẫn Hằng Nga -> chuyển sang Giọng Máy
        if (!isDeviceFallbackVoice(resolvedVoice)) {
          resolvedVoice = 'device-fallback';
          voiceIdRef.current = 'device-fallback';
          setVoiceIdState('device-fallback');
        }
        setFallbackNotice(null);

        let parsedChunks = preparedChaptersRef.current.get(chapterRequestKey);

        if (!parsedChunks || (parsedChunks?.length || 0) === 0) {
          let textContent = effectiveChapter.content || '';
          if (!textContent || textContent.trim().length === 0) {
            const pendingPreload = preloadPromisesRef.current.get(chapterRequestKey);
            if (pendingPreload) {
              parsedChunks = await pendingPreload;
            } else {
              setIsLoading(true);
              try {
                const fetched = await fetchFullChapterContent(
                  novel.id,
                  effectiveChapter.id,
                  effectiveChapter.number,
                  novel.updatedAt
                );
                if (currentNonce !== playbackSessionIdRef.current) return;
                if (fetched) {
                  if (fetched.content) {
                    textContent = fetched.content;
                    effectiveChapter.content = fetched.content;
                  }
                  const fetchedAny = fetched as Record<string, any>;
                  if (fetchedAny.isVip === true) effectiveChapter.isVip = true;
                  const fetchedPriceRaw = fetchedAny.price ?? fetchedAny.priceXu ?? fetchedAny.xuPrice;
                  const fetchedPriceNum = Number(fetchedPriceRaw);
                  if (
                    Number.isFinite(fetchedPriceNum) &&
                    fetchedPriceNum > 0 &&
                    !(Number(effectiveChapter.priceXu ?? 0) > 0)
                  ) {
                    effectiveChapter.priceXu = fetchedPriceNum;
                  }
                  if (getChapterAccessDenialReason(effectiveNovel, effectiveChapter) === 'vip') {
                    enforceStopForVipLock(effectiveNovel, effectiveChapter, isAutoAdvance);
                    return;
                  }
                  let updatedLinks = false;
                  const audioKeys: Array<keyof Pick<
                    Chapter,
                    | 'audioUrl'
                    | 'audioUrlMale'
                    | 'audioUrlFemale'
                    | 'mp3Url'
                    | 'maleAudioUrl'
                    | 'audio'
                    | 'femaleAudioUrl'
                    | 'mp3Female'
                  >> = [
                    'audioUrl',
                    'audioUrlMale',
                    'audioUrlFemale',
                    'mp3Url',
                    'maleAudioUrl',
                    'audio',
                    'femaleAudioUrl',
                    'mp3Female',
                  ];
                  for (const k of audioKeys) {
                    const incoming = typeof fetched[k] === 'string' ? fetched[k]!.trim() : '';
                    if (incoming && !effectiveChapter[k]) {
                      effectiveChapter[k] = incoming;
                      updatedLinks = true;
                    }
                  }
                  if (updatedLinks) {
                    const refreshedAvailability = getNovelVoiceAvailability(
                      effectiveNovel,
                      chaptersListRef.current,
                      effectiveChapter
                    );
                    const refreshedVoice = resolveEffectiveVoiceForNovel(
                      preferredVoiceIdRef.current,
                      refreshedAvailability,
                      effectiveChapter,
                      { isUserExplicitDevice: isUserExplicitDeviceVoiceRef.current, chapterLinksLoaded: true }
                    );
                    if (voiceIdRef.current !== refreshedVoice) {
                      voiceIdRef.current = refreshedVoice;
                      setVoiceIdState(refreshedVoice);
                    }
                    const resolvedAfterFetch = resolveChapterVoiceAudioUrl(
                      effectiveChapter,
                      refreshedVoice
                    );
                    if (resolvedAfterFetch) {
                      setFallbackNotice(null);
                      setActiveChapter({ ...effectiveChapter });
                      activeChapterRef.current = effectiveChapter;
                      if (willActivateAudio) {
                        safeSetItem('daotam_audio_active', 'true');
                        await playDirectMp3Url(
                          effectiveNovel,
                          effectiveChapter,
                          resolvedAfterFetch,
                          currentNonce,
                          { isAutoAdvance, startFromBeginning: options?.startFromBeginning }
                        );
                      } else {
                        isDirectMp3Ref.current = true;
                        setIsDirectMp3(true);
                      }
                      return;
                    }
                  }
                }
              } catch (e) {
                console.warn('Lỗi nạp văn bản chương cho Audio:', e);
              }
            }
          }

          if ((!parsedChunks || (parsedChunks?.length || 0) === 0) && textContent.trim().length > 0) {
            parsedChunks = buildChapterQueuedChunks(novel.id, effectiveChapter, textContent);
            if ((parsedChunks?.length || 0) > 0) {
              preparedChaptersRef.current.set(chapterRequestKey, parsedChunks);
            }
          }
        }

        if (currentNonce !== playbackSessionIdRef.current) return;

        const finalChunks = parsedChunks || [];
        const manualStart = options?.startChunkIndex;
        const resumeChunkIdx =
          !isAutoAdvance &&
          !options?.startFromBeginning &&
          typeof manualStart === 'number' &&
          Number.isInteger(manualStart) &&
          manualStart >= 0 &&
          manualStart < finalChunks.length
            ? manualStart
            : 0;

        queueChunksRef.current = [...finalChunks];
        setChunks(finalChunks);
        chunksRef.current = finalChunks;
        setCurrentChunkIndex(resumeChunkIdx);
        currentChunkIndexRef.current = resumeChunkIdx;
        activeQueueIndexRef.current = resumeChunkIdx;

        if (isSwitchingToAnotherChapter) {
          syncListeningProgressToDatabase(novel, effectiveChapter, resumeChunkIdx);
        }

        if (willActivateAudio && (finalChunks?.length || 0) > 0) {
          isPlaybackActiveRef.current = true;
          advanceErrorRetryCountRef.current = 0;
          setIsPlaying(true);
          safeSetItem('daotam_audio_active', 'true');
          backgroundAudioManager.updateMetadata(
            formatChapterTitleForTTS(effectiveChapter),
            `${novel.title} • Giọng Máy`,
            novel.coverImage,
            'Đạo Tâm'
          );
          await playChunkRef.current(resumeChunkIdx);
        } else {
          isPlaybackActiveRef.current = false;
          releaseAdvanceLock();
          setIsPlaying(false);
          isLoadingRef.current = false;
          setIsLoading(false);
          stopAllAudioOutputs(false);
          backgroundAudioManager.pauseBackgroundPlayback();
          if (willActivateAudio && (finalChunks?.length || 0) === 0) {
            setAudioError('Chương này chưa có nội dung văn bản hoặc liên kết MP3 để phát.');
          }
        }
      } finally {
        if (currentNonce === playbackSessionIdRef.current) {
          releaseAdvanceLock();
        }
        if (inFlightChapterLoadKeyRef.current === chapterRequestKey) {
          inFlightChapterLoadKeyRef.current = null;
        }
      }
    },
    [
      acquireAdvanceLock,
      broadcastAudioChapterChange,
      clearNetworkRecoveryTimer,
      enforceStopForVipLock,
      filterPlayableChapters,
      getChapterAccessDenialReason,
      getLockedSelectedVoice,
      isChapterPlayableNow,
      playDirectMp3Url,
      releaseAdvanceLock,
      resetPrefetchAbortController,
      saveListeningProgressLocal,
      setIsBarVisible,
      stopAllAudioOutputs,
      stopDeviceSpeechSynthesis,
      stopSingleAudioElement,
      syncListeningProgressToDatabase,
    ]
  );

  useEffect(() => {
    playChapterRef.current = playChapter;
  }, [playChapter]);

  const handleAutoAdvanceNextChapter = useCallback(async () => {
    if (!isAudioModeRef.current || !autoNextRef.current) {
      releaseAdvanceLock();
      pause();
      return;
    }

    const curChapter = currentChapterRef.current || activeChapterRef.current;
    const curNovel = activeNovelRef.current;
    if (!curChapter || !curNovel) {
      releaseAdvanceLock();
      stop();
      return;
    }

    acquireAdvanceLock();
    try {
      const { target: rawNextChap, updatedList } = await resolveNeighborChapter(
        curNovel,
        curChapter,
        'next'
      );
      if (!rawNextChap) {
        releaseAdvanceLock();
        stop();
        return;
      }
      const nextDenial = getChapterAccessDenialReason(curNovel, rawNextChap);
      if (nextDenial === 'vip') {
        enforceStopForVipLock(curNovel, rawNextChap, true);
        return;
      }
      if (nextDenial === 'schedule') {
        releaseAdvanceLock();
        stop();
        return;
      }

      const prefetched = nextChapterRef.current;
      const isPrefetchedMatch = Boolean(
        prefetched &&
          prefetched.novelId === curNovel.id &&
          prefetched.chapter.id === rawNextChap.id
      );
      let nextChap = isPrefetchedMatch && prefetched ? prefetched.chapter : rawNextChap;
      nextChapterRef.current = null;
      nextAudioUrlRef.current = '';
      prefetchedIdRef.current = '';

      // Bắt buộc đảm bảo URL MP3 của chương kế tiếp theo đúng selectedVoiceRef.current đã được nạp đầy đủ trước khi gán audio.src
      const lockedVoice = getLockedSelectedVoice();
      if (
        !isUserExplicitDeviceVoiceRef.current &&
        !resolveChapterVoiceAudioUrl(nextChap, lockedVoice)
      ) {
        const hydrated = await ensureChapterMp3Hydrated(curNovel, nextChap, lockedVoice);
        nextChap = hydrated.chapter;
      }

      lastAutoAdvancedRef.current = {
        key: makeChapterCacheKey(curNovel.id, nextChap.id),
        at: Date.now(),
      };
      activeChapterRef.current = nextChap;
      currentChapterRef.current = nextChap;
      setActiveChapter(nextChap);
      broadcastAudioChapterChange(curNovel, nextChap);

      await playChapter(curNovel, nextChap, true, updatedList, false, {
        isAutoAdvance: true,
        startFromBeginning: true,
      });
    } catch {
      // Lỗi đã được xử lý an toàn trong finally
    } finally {
      releaseAdvanceLock();
    }
  }, [
    acquireAdvanceLock,
    broadcastAudioChapterChange,
    enforceStopForVipLock,
    ensureChapterMp3Hydrated,
    getChapterAccessDenialReason,
    getLockedSelectedVoice,
    isChapterPlayableNow,
    pause,
    playChapter,
    releaseAdvanceLock,
    resolveNeighborChapter,
    stop,
  ]);

  const handlePlayNextChapter = useCallback(async () => {
    // Nút bấm Chương sau của người dùng (web & màn hình khóa): chủ động mở khóa & hủy phiên cũ, không bao giờ bị kẹt
    releaseAdvanceLock();
    inFlightChapterLoadKeyRef.current = null;
    advanceErrorRetryCountRef.current = 0;

    const curChapter = currentChapterRef.current || activeChapterRef.current;
    const curNovel = activeNovelRef.current;
    if (!curChapter || !curNovel) return;

    const clickNonce = ++playbackSessionIdRef.current;
    stopDeviceSpeechSynthesis();
    isAudioModeRef.current = true;
    setIsAudioMode(true);
    setIsBarVisible(true);
    setAudioError(null);

    try {
      const { target: rawNextChap, updatedList } = await resolveNeighborChapter(
        curNovel,
        curChapter,
        'next'
      );
      if (clickNonce !== playbackSessionIdRef.current) return;
      if (!rawNextChap) {
        return;
      }
      const nextDenial = getChapterAccessDenialReason(curNovel, rawNextChap);
      if (nextDenial === 'vip') {
        enforceStopForVipLock(curNovel, rawNextChap, true);
        return;
      }
      if (nextDenial === 'schedule') {
        return;
      }

      const prefetched = nextChapterRef.current;
      const isPrefetchedMatch = Boolean(
        prefetched &&
          prefetched.novelId === curNovel.id &&
          prefetched.chapter.id === rawNextChap.id
      );
      let nextChap = isPrefetchedMatch && prefetched ? prefetched.chapter : rawNextChap;
      nextChapterRef.current = null;
      nextAudioUrlRef.current = '';
      prefetchedIdRef.current = '';

      const lockedVoice = getLockedSelectedVoice();
      if (
        !isUserExplicitDeviceVoiceRef.current &&
        !resolveChapterVoiceAudioUrl(nextChap, lockedVoice)
      ) {
        const hydrated = await ensureChapterMp3Hydrated(curNovel, nextChap, lockedVoice);
        if (clickNonce !== playbackSessionIdRef.current) return;
        nextChap = hydrated.chapter;
      }

      lastAutoAdvancedRef.current = {
        key: makeChapterCacheKey(curNovel.id, nextChap.id),
        at: Date.now(),
      };
      activeChapterRef.current = nextChap;
      currentChapterRef.current = nextChap;
      setActiveChapter(nextChap);
      broadcastAudioChapterChange(curNovel, nextChap);

      await playChapter(curNovel, nextChap, true, updatedList, true, {
        startFromBeginning: true,
      });
    } finally {
      releaseAdvanceLock();
    }
  }, [
    broadcastAudioChapterChange,
    enforceStopForVipLock,
    ensureChapterMp3Hydrated,
    getChapterAccessDenialReason,
    getLockedSelectedVoice,
    isChapterPlayableNow,
    playChapter,
    releaseAdvanceLock,
    resolveNeighborChapter,
    setIsBarVisible,
    stopDeviceSpeechSynthesis,
  ]);

  const handlePlayPrevChapter = useCallback(async () => {
    // Nút bấm Chương trước của người dùng (web & màn hình khóa): chủ động mở khóa & hủy phiên cũ, không bao giờ bị kẹt
    releaseAdvanceLock();
    inFlightChapterLoadKeyRef.current = null;
    advanceErrorRetryCountRef.current = 0;

    const curChapter = currentChapterRef.current || activeChapterRef.current;
    const curNovel = activeNovelRef.current;
    if (!curChapter || !curNovel) return;

    const clickNonce = ++playbackSessionIdRef.current;
    stopDeviceSpeechSynthesis();
    isAudioModeRef.current = true;
    setIsAudioMode(true);
    setIsBarVisible(true);
    setAudioError(null);

    try {
      const { target: rawPrevChap, updatedList } = await resolveNeighborChapter(
        curNovel,
        curChapter,
        'prev'
      );
      if (clickNonce !== playbackSessionIdRef.current) return;
      if (!rawPrevChap) {
        return;
      }
      const prevDenial = getChapterAccessDenialReason(curNovel, rawPrevChap);
      if (prevDenial === 'vip') {
        enforceStopForVipLock(curNovel, rawPrevChap, false);
        return;
      }
      if (prevDenial === 'schedule') {
        return;
      }

      let prevChap = rawPrevChap;
      const lockedVoice = getLockedSelectedVoice();
      if (
        !isUserExplicitDeviceVoiceRef.current &&
        !resolveChapterVoiceAudioUrl(prevChap, lockedVoice)
      ) {
        const hydrated = await ensureChapterMp3Hydrated(curNovel, prevChap, lockedVoice);
        if (clickNonce !== playbackSessionIdRef.current) return;
        prevChap = hydrated.chapter;
      }

      nextChapterRef.current = null;
      nextAudioUrlRef.current = '';
      prefetchedIdRef.current = '';
      lastAutoAdvancedRef.current = {
        key: makeChapterCacheKey(curNovel.id, prevChap.id),
        at: Date.now(),
      };
      activeChapterRef.current = prevChap;
      currentChapterRef.current = prevChap;
      setActiveChapter(prevChap);
      broadcastAudioChapterChange(curNovel, prevChap);

      await playChapter(curNovel, prevChap, true, updatedList, true, {
        startFromBeginning: true,
      });
    } finally {
      releaseAdvanceLock();
    }
  }, [
    broadcastAudioChapterChange,
    enforceStopForVipLock,
    ensureChapterMp3Hydrated,
    getChapterAccessDenialReason,
    getLockedSelectedVoice,
    isChapterPlayableNow,
    playChapter,
    releaseAdvanceLock,
    resolveNeighborChapter,
    setIsBarVisible,
    stopDeviceSpeechSynthesis,
  ]);

  useEffect(() => {
    autoAdvanceNextChapterRef.current = handleAutoAdvanceNextChapter;
    playNextChapterRef.current = handlePlayNextChapter;
    playPrevChapterRef.current = handlePlayPrevChapter;
    handleNextRef.current = handlePlayNextChapter;
    handlePrevRef.current = handlePlayPrevChapter;
  }, [handleAutoAdvanceNextChapter, handlePlayNextChapter, handlePlayPrevChapter]);

  const currentChapterId = activeChapter?.id || '';

  // Chỉ phụ thuộc đúng vào [currentChapterId]: tải trước chương + 1 duy nhất 1 lần (được khóa bởi prefetchedIdsRef)
  useEffect(() => {
    if (!currentChapterId) return;
    if (!isAudioModeRef.current || !autoNextRef.current) return;
    preloadNextChapterRef.current();
  }, [currentChapterId]);

  // Cập nhật navigator.mediaSession.metadata và các nút điều khiển (play, pause, nexttrack, previoustrack) mỗi khi chuyển chương
  useEffect(() => {
    if (!currentChapterId) return;
    const curNovel = activeNovelRef.current;
    const curChap = activeChapterRef.current;
    if (curNovel && curChap) {
      backgroundAudioManager.updateMetadata(
        formatChapterTitleForTTS(curChap),
        `${curNovel.title} • ${formatVoiceArtistLabel(voiceIdRef.current)}`,
        curNovel.coverImage,
        'Đạo Tâm'
      );
    }
    backgroundAudioManager.updateActionCallbacks({
      onPlay: () => {
        resumeRef.current();
      },
      onPause: () => {
        pauseRef.current();
      },
      onNext: () => {
        handleNextRef.current();
      },
      onPrev: () => {
        handlePrevRef.current();
      },
    });
    backgroundAudioManager.registerMediaSessionHandlers();
  }, [currentChapterId, formatVoiceArtistLabel]);

  const closeBar = useCallback(() => {
    stop();
    backgroundAudioManager.stopBackgroundPlayback();
    setAudioError(null);
    setFallbackNotice(null);
    setIsBarVisible(false);
    setIsMinimized(false);
    safeSetItem('daotam_audio_bar_visible', 'false');
    safeSetItem('daotam_audio_active', 'false');
  }, [stop, setIsBarVisible]);

  const setAudioMode = useCallback(
    (enabled: boolean) => {
      if (enabled) {
        isAudioModeRef.current = true;
        setIsAudioMode(true);
        if (!prefetchAbortRef.current || prefetchAbortRef.current.signal.aborted) {
          prefetchAbortRef.current = new AbortController();
        }
        setIsBarVisible(true);
      } else {
        closeBar();
      }
    },
    [closeBar, setIsBarVisible]
  );

  const progress = isDirectMp3
    ? mp3Duration > 0
      ? Math.min(100, Math.max(0, Math.round((mp3CurrentTime / mp3Duration) * 100)))
      : 0
    : (chunks?.length || 0) > 0 && currentChunkIndex >= 0
    ? Math.round(((currentChunkIndex + 1) / (chunks?.length || 1)) * 100)
    : 0;

  const currentChunk =
    currentChunkIndex >= 0 && currentChunkIndex < (chunks?.length || 0)
      ? chunks[currentChunkIndex]
      : null;

  const currentChunkText = currentChunk?.text || '';

  const availableVoiceIds = useMemo(() => {
    return getNovelVoiceAvailability(activeNovel, chaptersList, activeChapter).availableVoiceIds;
  }, [activeNovel, chaptersList, activeChapter]);

  return (
    <AudioContext.Provider
      value={{
        activeNovel: isMounted ? activeNovel : null,
        activeChapter: isMounted ? activeChapter : null,
        isAudioMode,
        isDirectMp3,
        activeMp3Url,
        srtCues,
        followTextEnabled,
        mp3CurrentTime,
        mp3Duration,
        isPlaying,
        isLoading,
        audioError,
        fallbackNotice,
        currentChunkIndex,
        totalChunks: chunks?.length || 0,
        chunks,
        currentChunk,
        currentChunkText,
        voiceId,
        availableVoiceIds,
        playbackRate,
        progress,
        autoNext,
        sleepTimerMode,
        sleepTimerRemainingSec,
        networkStatusMessage,
        isBarVisible: isMounted ? isBarVisible : false,
        isMinimized,
        registerProgressBarRef,
        playChapter,
        setAudioMode,
        togglePlay,
        play,
        pause,
        resume,
        retryCurrentChunk,
        stop,
        skipNext: handleSkipNext,
        skipPrev: handleSkipPrev,
        seekToChunk,
        seekToTime,
        setVoiceId,
        setPlaybackRate,
        setAutoNext,
        setFollowTextEnabled,
        setSleepTimer,
        setIsBarVisible,
        setIsMinimized,
        clearAudioError,
        clearFallbackNotice,
        vipBlockedTarget,
        clearVipBlockedTarget,
        closeBar,
        playNextChapter: handlePlayNextChapter,
        playPrevChapter: handlePlayPrevChapter,
      }}
    >
      <audio
        ref={audioRef}
        playsInline
        preload="auto"
        aria-hidden="true"
        className="fixed -left-[9999px] top-0 w-px h-px opacity-0 pointer-events-none"
      />
      {children}
    </AudioContext.Provider>
  );
};

export const useAudio = (): AudioContextType => {
  const context = useContext(AudioContext);
  if (!context) throw new Error('useAudio must be used within AudioProvider');
  return context;
};
