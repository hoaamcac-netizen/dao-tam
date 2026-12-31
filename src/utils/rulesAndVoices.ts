import { Chapter, VoiceOption, Novel } from '../types';
import { checkIsAdmin } from '../firebase/config';

/**
 * QUY TẮC THIẾT LẬP VIP TỰ ĐỘNG:
 * - Truyện dài trên 200 chương: Set VIP từ chương thứ 51 trở về sau (50c đầu miễn phí).
 * - Truyện ngắn dưới 200 chương: Set VIP từ chương thứ 31 trở về sau (30c đầu miễn phí).
 */
export function calculateChapterVip(chapterNumber: number, totalChapters: number): { isVip: boolean; priceXu: number } {
  const isVip = totalChapters >= 200 ? chapterNumber >= 51 : chapterNumber >= 31;
  return {
    isVip,
    priceXu: isVip ? 5 : 0,
  };
}

/**
 * Chuẩn hóa chuỗi tiếng Việt sang chuẩn Unicode Canonical Composition (NFC).
 * Loại bỏ hoàn toàn lỗi hiển thị dấu rời rạc, dấu huyền/sắc bị tách thành backtick hay khoảng cách.
 */
export function normalizeViText(text?: string | null): string {
  if (!text) return '';
  return text.normalize('NFC');
}

/**
 * Định dạng số Xu theo chuẩn tiền tệ Việt Nam (dùng dấu chấm '.' ngăn cách hàng nghìn, ví dụ: 14.000 xu).
 */
export function formatXu(amount?: number | null): string {
  const num = Number(amount) || 0;
  return num.toLocaleString('vi-VN', { maximumFractionDigits: 2 });
}

/**
 * TỶ LỆ NHUẬN BÚT / CHIA SẺ DOANH THU VIP:
 * - Tác giả sáng tác (Author): Hưởng 95% (Nền tảng giữ 5%)
 * - Editor độc quyền tại Đạo Tâm: Hưởng 90% (Nền tảng giữ 10%)
 * - Editor không độc quyền: Hưởng 70% (Nền tảng giữ 30%)
 */
export const ROYALTY_RATES = {
  author: 95,
  editorExclusive: 90,
  editorNonExclusive: 70,
  platformShare: {
    author: 5,
    editorExclusive: 10,
    editorNonExclusive: 30,
  },
} as const;

export function getStoryRoyaltyRate(isExclusive?: boolean, isEditorOnly?: boolean): {
  rate: number;
  label: string;
  platformShare: number;
} {
  if (isEditorOnly) {
    if (isExclusive) {
      return {
        rate: 90,
        label: 'Editor Độc Quyền (90% Doanh Thu)',
        platformShare: 10,
      };
    }
    return {
      rate: 70,
      label: 'Editor Không Độc Quyền (70% Doanh Thu)',
      platformShare: 30,
    };
  }
  return {
    rate: 95,
    label: 'Tác Giả Sáng Tác (95% Doanh Thu)',
    platformShare: 5,
  };
}

/**
 * DANH SÁCH GIỌNG ĐỌC MP3 CHÍNH THỨC TRÊN ĐẠO TÂM:
 * 1. vi-VN-NamMinhNeural: Giọng Nam Minh (audioUrlMale || audioUrl)
 * 2. vi-VN-HoaiMyNeural: Giọng Hằng Nga (audioUrlFemale)
 */
export const EDGE_TTS_VOICES: VoiceOption[] = [
  {
    id: 'vi-VN-NamMinhNeural',
    shortName: 'vi-VN-NamMinhNeural',
    name: 'Nam Minh',
    tag: 'Giọng Nam • MP3 trực tiếp',
    gender: 'male',
    region: 'Bắc',
    locale: 'vi-VN',
    pitch: 1.0,
    rateMultiplier: 1.0,
    sampleText: 'Tôi là Nam Minh. Mời quý bạn đọc cùng thưởng thức câu chuyện hấp dẫn này.',
    description: 'Giọng đọc nam trầm ấm, đĩnh đạc (phát từ liên kết MP3 trực tiếp).',
    audioSampleUrl: '/assets/audio/nam-minh.wav',
  },
  {
    id: 'vi-VN-HoaiMyNeural',
    shortName: 'vi-VN-HoaiMyNeural',
    name: 'Hằng Nga',
    tag: 'Giọng Nữ • MP3 trực tiếp',
    gender: 'female',
    region: 'Nam',
    locale: 'vi-VN',
    pitch: 1.0,
    rateMultiplier: 1.0,
    sampleText: 'Chào bạn, mình là Hằng Nga. Chúc bạn có những phút giây nghe truyện thư giãn và thú vị.',
    description: 'Giọng đọc nữ truyền cảm, dịu dàng (phát từ liên kết MP3 trực tiếp).',
    audioSampleUrl: '/assets/audio/hoai-my.wav',
  },
];

// Alias for existing references
export const VOICE_OPTIONS: VoiceOption[] = EDGE_TTS_VOICES;

export const DEVICE_FALLBACK_VOICE_ID = 'device-fallback';

export interface VoiceSelectorOption {
  id: string;
  label: string;
  shortLabel: string;
  subtitle: string;
}

export const DEVICE_FALLBACK_VOICE_META: VoiceSelectorOption = {
  id: DEVICE_FALLBACK_VOICE_ID,
  label: 'Giọng Máy',
  shortLabel: 'Giọng Máy',
  subtitle: 'Giọng đọc trực tiếp trên thiết bị (tiếng Việt)',
};

export const VOICE_SELECTOR_OPTIONS: VoiceSelectorOption[] = [
  {
    id: 'vi-VN-NamMinhNeural',
    label: 'Nam Minh',
    shortLabel: 'Nam Minh',
    subtitle: 'Giọng Nam • MP3 trực tiếp',
  },
  {
    id: 'vi-VN-HoaiMyNeural',
    label: 'Hằng Nga',
    shortLabel: 'Hằng Nga',
    subtitle: 'Giọng Nữ • MP3 trực tiếp',
  },
  DEVICE_FALLBACK_VOICE_META,
];

export function isDeviceFallbackVoice(voiceId?: string | null): boolean {
  if (!voiceId) return false;
  const lower = voiceId.trim().toLowerCase();
  return (
    lower === DEVICE_FALLBACK_VOICE_ID ||
    lower === 'browser-speech' ||
    lower === 'device' ||
    lower === 'speechsynthesis' ||
    lower === 'google-device'
  );
}

export function getVoiceDisplayMeta(voiceId?: string | null): VoiceSelectorOption {
  const normalized = normalizeEdgeVoiceId(voiceId || undefined);
  if (isDeviceFallbackVoice(normalized)) {
    return DEVICE_FALLBACK_VOICE_META;
  }
  return (
    VOICE_SELECTOR_OPTIONS.find((opt) => opt.id === normalized) ||
    VOICE_SELECTOR_OPTIONS[0]
  );
}

export interface NovelAudioVoiceAvailability {
  hasMaleMp3: boolean;
  hasFemaleMp3: boolean;
  availableVoiceIds: string[];
}

/**
 * Chuẩn hóa ID truyện: cắt bỏ tiền tố thừa `story-` (vd: story-novel-123 -> novel-123)
 */
export function normalizeStoryId(rawId?: string | null): string {
  const trimmed = String(rawId || '').trim();
  if (!trimmed) return '';
  return trimmed.replace(/^(story-)+/i, '');
}

function isValidVoiceMp3Url(raw?: string | null): string {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('/') || trimmed.startsWith('blob:')) {
    return trimmed;
  }
  return '';
}

/**
 * Helper dùng chung DUY NHẤT cho cả Admin & Trang Đọc để lấy link MP3 theo giọng.
 * - Nam Minh: audioUrlMale -> audioUrl -> mp3Url -> maleAudioUrl -> audio
 * - Hằng Nga: audioUrlFemale -> femaleAudioUrl -> mp3Female
 */
export function getChapterAudioUrl(
  chapter?: Partial<Chapter> | null,
  voice?: string | null
): string {
  if (!chapter) return '';
  const rawVoice = String(voice || '').trim();
  if (rawVoice && isDeviceFallbackVoice(rawVoice)) {
    return '';
  }

  const isFemale =
    rawVoice.toLowerCase() === 'female' ||
    normalizeEdgeVoiceId(rawVoice || undefined) === 'vi-VN-HoaiMyNeural';

  if (isFemale) {
    return (
      isValidVoiceMp3Url(chapter.audioUrlFemale) ||
      isValidVoiceMp3Url(chapter.femaleAudioUrl) ||
      isValidVoiceMp3Url(chapter.mp3Female) ||
      ''
    );
  }

  return (
    isValidVoiceMp3Url(chapter.audioUrlMale) ||
    isValidVoiceMp3Url(chapter.audioUrl) ||
    isValidVoiceMp3Url(chapter.mp3Url) ||
    isValidVoiceMp3Url(chapter.maleAudioUrl) ||
    isValidVoiceMp3Url(chapter.audio) ||
    ''
  );
}

/**
 * Kiểm tra xem bộ truyện (hoặc chương hiện tại) đã có link MP3 cho giọng nào.
 * Giọng nào chưa có bất kỳ link MP3 nào sẽ bị ẩn khỏi menu chọn giọng của người đọc.
 * Giọng Máy luôn khả dụng.
 */
export function getNovelVoiceAvailability(
  novel?: Novel | null,
  extraChapters?: Chapter[] | null,
  currentChapter?: Chapter | null
): NovelAudioVoiceAvailability {
  let hasMaleMp3 = Boolean(novel?.hasMaleAudio);
  let hasFemaleMp3 = Boolean(novel?.hasFemaleAudio);

  if (!hasMaleMp3 || !hasFemaleMp3) {
    const chaptersToScan: Chapter[] = [];
    if (currentChapter) chaptersToScan.push(currentChapter);
    if (Array.isArray(extraChapters)) chaptersToScan.push(...extraChapters);
    if (Array.isArray(novel?.chapters)) chaptersToScan.push(...novel.chapters);

    for (const ch of chaptersToScan) {
      if (!ch) continue;
      if (!hasMaleMp3 && getChapterAudioUrl(ch, 'male')) {
        hasMaleMp3 = true;
      }
      if (!hasFemaleMp3 && getChapterAudioUrl(ch, 'female')) {
        hasFemaleMp3 = true;
      }
      if (hasMaleMp3 && hasFemaleMp3) break;
    }
  }

  const availableVoiceIds: string[] = [];
  if (hasMaleMp3) availableVoiceIds.push('vi-VN-NamMinhNeural');
  if (hasFemaleMp3) availableVoiceIds.push('vi-VN-HoaiMyNeural');
  availableVoiceIds.push(DEVICE_FALLBACK_VOICE_ID);

  return { hasMaleMp3, hasFemaleMp3, availableVoiceIds };
}

/**
 * Chọn giọng phù hợp với dữ liệu MP3 hiện có của bộ truyện / chương:
 * 1) Nếu người đọc chủ động chọn Giọng Máy NGAY TẠI CHƯƠNG NÀY -> giữ nguyên Giọng Máy.
 * 2) Nếu chương có file MP3 Nam Minh -> BẮT BUỘC ưu tiên chọn và phát MP3 Nam Minh trước.
 * 3) Nếu chương không có Nam Minh mà có MP3 Hằng Nga -> BẮT BUỘC chọn và phát MP3 Hằng Nga.
 * 4) Nếu chương chưa có cả MP3 Nam Minh lẫn Hằng Nga -> sử dụng Giọng Máy (chỉ dùng giọng nữ).
 */
export function resolveEffectiveVoiceForNovel(
  preferredVoiceId: string | null | undefined,
  availability: NovelAudioVoiceAvailability,
  currentChapter?: Partial<Chapter> | null,
  options?: {
    isUserExplicitDevice?: boolean;
    chapterLinksLoaded?: boolean;
  }
): string {
  const normalized = normalizeEdgeVoiceId(preferredVoiceId || undefined);
  const isExplicitDevice = Boolean(options?.isUserExplicitDevice);
  const chapterLinksLoaded = Boolean(options?.chapterLinksLoaded);

  if (isExplicitDevice && isDeviceFallbackVoice(normalized)) {
    return DEVICE_FALLBACK_VOICE_ID;
  }

  const chapMaleUrl = currentChapter ? getChapterAudioUrl(currentChapter, 'male') : '';
  const chapFemaleUrl = currentChapter ? getChapterAudioUrl(currentChapter, 'female') : '';

  if (normalized === 'vi-VN-HoaiMyNeural') {
    if (chapFemaleUrl) return 'vi-VN-HoaiMyNeural';
    if (chapMaleUrl) return 'vi-VN-NamMinhNeural';
    if (currentChapter && chapterLinksLoaded) return DEVICE_FALLBACK_VOICE_ID;
    if (availability.hasFemaleMp3) return 'vi-VN-HoaiMyNeural';
    if (availability.hasMaleMp3) return 'vi-VN-NamMinhNeural';
    return DEVICE_FALLBACK_VOICE_ID;
  }

  if (chapMaleUrl) return 'vi-VN-NamMinhNeural';
  if (chapFemaleUrl) return 'vi-VN-HoaiMyNeural';
  if (currentChapter && chapterLinksLoaded) return DEVICE_FALLBACK_VOICE_ID;
  if (availability.hasMaleMp3) return 'vi-VN-NamMinhNeural';
  if (availability.hasFemaleMp3) return 'vi-VN-HoaiMyNeural';
  return DEVICE_FALLBACK_VOICE_ID;
}

/**
 * Chuẩn hóa mã giọng đọc (mặc định Nam Minh để tương thích liên kết MP3 cũ & mới)
 */
export function normalizeEdgeVoiceId(voiceId?: string): string {
  if (!voiceId) return 'vi-VN-NamMinhNeural';
  if (isDeviceFallbackVoice(voiceId)) {
    return DEVICE_FALLBACK_VOICE_ID;
  }
  const lower = voiceId.toLowerCase();
  if (
    lower.includes('hoaimy') ||
    lower.includes('hoài my') ||
    lower.includes('hang-nga') ||
    lower.includes('hangnga') ||
    lower.includes('hằng nga') ||
    lower === 'female'
  ) {
    return 'vi-VN-HoaiMyNeural';
  }
  return 'vi-VN-NamMinhNeural';
}

const dynamicEdgeVoices: VoiceOption[] = [...EDGE_TTS_VOICES];

export async function fetchAvailableEdgeVoices(): Promise<VoiceOption[]> {
  return [...dynamicEdgeVoices];
}

export function getLoadedEdgeVoices(): VoiceOption[] {
  return dynamicEdgeVoices;
}

/**
 * Tìm kiếm giọng đọc tiếng Việt NỮ tốt nhất trong Web Speech API của thiết bị
 * (Ưu tiên 1: Google Tiếng Việt / Google Vietnamese; Ưu tiên 2: HoaiMy, Linh, Female, Nữ, gft, vie;
 * Loại trừ giọng nam: An, NamMinh, Male, Nam, vid trừ khi không còn giọng nào khác).
 */
let cachedVoices: SpeechSynthesisVoice[] = [];
const browserVoiceChangeListeners = new Set<() => void>();

function notifyBrowserVoiceChangeListeners() {
  if (typeof window !== 'undefined' && window.speechSynthesis) {
    const latest = window.speechSynthesis.getVoices() || [];
    if (latest.length > 0) {
      cachedVoices = latest;
    }
  }
  browserVoiceChangeListeners.forEach((cb) => {
    try {
      cb();
    } catch {}
  });
}

if (typeof window !== 'undefined' && window.speechSynthesis) {
  cachedVoices = window.speechSynthesis.getVoices() || [];
  try {
    if (typeof window.speechSynthesis.addEventListener === 'function') {
      window.speechSynthesis.addEventListener('voiceschanged', notifyBrowserVoiceChangeListeners);
    } else {
      window.speechSynthesis.onvoiceschanged = notifyBrowserVoiceChangeListeners;
    }
  } catch {
    window.speechSynthesis.onvoiceschanged = notifyBrowserVoiceChangeListeners;
  }
}

export function subscribeBrowserVoicesChanged(listener: () => void): () => void {
  browserVoiceChangeListeners.add(listener);
  if (typeof window !== 'undefined' && window.speechSynthesis) {
    try {
      window.speechSynthesis.onvoiceschanged = notifyBrowserVoiceChangeListeners;
    } catch {}
  }
  return () => {
    browserVoiceChangeListeners.delete(listener);
  };
}

function tokenizeBrowserVoiceText(text: string): string[] {
  return (text || '')
    .normalize('NFC')
    .toLowerCase()
    .split(/[^a-z0-9àáảãạăắằẳẵặâấầẩẫậđèéẻẽẹêếềểễệìíỉĩịòóỏõọôốồổỗộơớờởỡợùúủũụưứừửữựỳýỷỹỵ]+/i)
    .filter(Boolean);
}

function isMaleVietnameseBrowserVoice(v: SpeechSynthesisVoice): boolean {
  const rawName = (v.name || '').normalize('NFC').toLowerCase();
  const rawUri = (v.voiceURI || '').normalize('NFC').toLowerCase();
  if (
    rawName.includes('namminh') ||
    rawName.includes('nam minh') ||
    rawUri.includes('namminh') ||
    rawUri.includes('nam minh') ||
    rawName.includes('giọng nam') ||
    rawName.includes('giong nam')
  ) {
    return true;
  }
  // Loại bỏ cụm "việt nam" / "viet nam" trước khi tách token để không nhận nhầm tên quốc gia thành giọng nam
  const strippedName = rawName.replace(/vi[eệ]t\s+nam/gi, 'vietnam');
  const strippedUri = rawUri.replace(/vi[eệ]t\s+nam/gi, 'vietnam');
  const allTokens = new Set([
    ...tokenizeBrowserVoiceText(strippedName),
    ...tokenizeBrowserVoiceText(strippedUri),
  ]);
  return (
    allTokens.has('an') ||
    allTokens.has('namminh') ||
    allTokens.has('male') ||
    allTokens.has('nam') ||
    allTokens.has('vid') ||
    allTokens.has('man') ||
    allTokens.has('boy') ||
    allTokens.has('hung') ||
    allTokens.has('hùng') ||
    allTokens.has('tuan') ||
    allTokens.has('tuấn')
  );
}

export function getMatchingBrowserVoice(_voiceId?: string): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !window.speechSynthesis) return null;
  const freshVoices = window.speechSynthesis.getVoices() || [];
  const voices = freshVoices.length > 0 ? freshVoices : cachedVoices;
  if ((voices?.length || 0) === 0) return null;
  if (freshVoices.length > 0) cachedVoices = freshVoices;

  const viVoices = voices.filter((v) => {
    const lang = (v.lang || '').toLowerCase();
    const name = (v.name || '').normalize('NFC').toLowerCase();
    return (
      lang.includes('vi') ||
      lang.includes('vn') ||
      name.includes('vietnam') ||
      name.includes('việt') ||
      name.includes('tiếng việt')
    );
  });

  if (viVoices.length === 0) return null;

  // BẮT BUỘC loại bỏ toàn bộ giọng nam ('Nam', 'NamMinh', 'An', 'Male'); TUYỆT ĐỐI KHÔNG fallback về giọng nam
  const nonMaleViVoices = viVoices.filter((v) => !isMaleVietnameseBrowserVoice(v));
  if (nonMaleViVoices.length === 0) return null;

  const scoreFemaleVoice = (v: SpeechSynthesisVoice): number => {
    const lang = (v.lang || '').toLowerCase();
    const name = (v.name || '').normalize('NFC').toLowerCase();
    const uri = (v.voiceURI || '').normalize('NFC').toLowerCase();
    const tokens = new Set([
      ...tokenizeBrowserVoiceText(name),
      ...tokenizeBrowserVoiceText(uri),
    ]);
    let score = 0;

    const isGoogleVoice = name.includes('google') || uri.includes('google');
    const isViLang = lang.startsWith('vi') || lang.includes('vi-vn') || lang.includes('vi_vn') || lang.includes('vi');

    // Ưu tiên 1: Giọng có tên chứa "Google" + lang "vi" (ví dụ: "Google Tiếng Việt")
    if (isGoogleVoice && isViLang) {
      score += 1000;
      if (
        name.includes('google tiếng việt') ||
        name.includes('google vietnamese') ||
        uri.includes('google tiếng việt') ||
        uri.includes('google vietnamese')
      ) {
        score += 200;
      }
    }

    // Ưu tiên 2: Các giọng nữ tiếng Việt khác ('Hoài My', 'HoaiMy', 'Linh', 'Female', 'Nữ')
    if (
      name.includes('hoaimy') ||
      name.includes('hoài my') ||
      uri.includes('hoaimy') ||
      tokens.has('hoaimy') ||
      tokens.has('linh') ||
      tokens.has('female') ||
      tokens.has('nữ') ||
      tokens.has('gft') ||
      tokens.has('vie')
    ) {
      score += 400;
    }

    if (lang === 'vi-vn' || lang === 'vi_vn') score += 60;
    else if (lang.includes('vi')) score += 30;

    if (name.includes('natural') || name.includes('neural') || name.includes('online')) score += 25;
    if (name.includes('microsoft')) score += 10;
    if (v.localService) score += 5;
    if (v.default) score += 5;

    return score;
  };

  return [...nonMaleViVoices].sort((a, b) => scoreFemaleVoice(b) - scoreFemaleVoice(a))[0] || null;
}

let activeAudioSample: HTMLAudioElement | null = null;

export function stopVoiceSample() {
  if (activeAudioSample) {
    activeAudioSample.pause();
    activeAudioSample.currentTime = 0;
    activeAudioSample = null;
  }
  if (typeof window !== 'undefined' && window.speechSynthesis) {
    window.speechSynthesis.cancel();
  }
}

function playBrowserSpeechSample(sampleText: string, voiceId: string) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    const utterance = new SpeechSynthesisUtterance(sampleText);
    utterance.lang = 'vi-VN';
    const matched = getMatchingBrowserVoice(voiceId);
    if (matched) utterance.voice = matched;
    window.speechSynthesis.speak(utterance);
  } catch {}
}

/**
 * Phát thử giọng đọc (ưu tiên file mẫu cục bộ, dự phòng qua giọng đọc thiết bị)
 */
export function playVoiceSample(voiceId: string) {
  if (typeof window === 'undefined') return;
  stopVoiceSample();

  const normalizedVoiceId = normalizeEdgeVoiceId(voiceId);
  if (isDeviceFallbackVoice(normalizedVoiceId)) {
    playBrowserSpeechSample(
      'Xin chào, đây là giọng đọc trực tiếp trên thiết bị của bạn.',
      normalizedVoiceId
    );
    return;
  }

  const voice =
    dynamicEdgeVoices.find((v) => v.id === normalizedVoiceId) ||
    dynamicEdgeVoices[0] ||
    EDGE_TTS_VOICES[0];

  if (voice.audioSampleUrl) {
    try {
      const localAudio = new Audio(voice.audioSampleUrl);
      localAudio.volume = 1.0;
      activeAudioSample = localAudio;
      localAudio
        .play()
        .then(() => {
          localAudio.onended = () => {
            if (activeAudioSample === localAudio) activeAudioSample = null;
          };
        })
        .catch(() => {
          playBrowserSpeechSample(voice.sampleText, normalizedVoiceId);
        });
      return;
    } catch {
      playBrowserSpeechSample(voice.sampleText, normalizedVoiceId);
      return;
    }
  }

  playBrowserSpeechSample(voice.sampleText, normalizedVoiceId);
}

/**
 * BÓC TÁCH VÀ TẠO CHƯƠNG HÀNG LOẠT (Batch Chapter Parser)
 */
export function parseBatchChapters(
  rawText: string,
  totalExistingChapters: number,
  expectedTotalChapters: number
): Chapter[] {
  if (!rawText.trim()) return [];

  const chapterRegex = /(?:===|\b)(?:Chương|Hồi)\s+(\d+)[:\s.-]*(.*?)(?:===|\n)([\s\S]*?)(?=(?:===|\b)(?:Chương|Hồi)\s+\d+|$)/gi;
  const parsedChapters: Chapter[] = [];
  let match;

  while ((match = chapterRegex.exec(rawText)) !== null) {
    const chapterNum = parseInt(match[1], 10);
    const chapterTitle = match[2]?.trim() || `Diễn biến hồi mục ${chapterNum}`;
    const chapterContent = match[3]?.trim() || 'Nội dung chương đang được cập nhật...';

    const { isVip, priceXu } = calculateChapterVip(chapterNum, expectedTotalChapters);

    parsedChapters.push({
      id: `batch-${chapterNum}-${Date.now()}`,
      number: chapterNum,
      title: `Chương ${chapterNum}: ${chapterTitle}`,
      slug: `chuong-${chapterNum}`,
      content: chapterContent,
      wordCount: chapterContent.split(/\s+/)?.length || 0,
      publishedDate: new Date().toISOString().split('T')[0],
      isVip,
      priceXu,
    });
  }

  if ((parsedChapters?.length || 0) === 0 && (rawText.trim()?.length || 0) > 0) {
    const chapterNum = totalExistingChapters + 1;
    const { isVip, priceXu } = calculateChapterVip(chapterNum, expectedTotalChapters);
    parsedChapters.push({
      id: `batch-${chapterNum}-${Date.now()}`,
      number: chapterNum,
      title: `Chương ${chapterNum}`,
      slug: `chuong-${chapterNum}`,
      content: rawText.trim(),
      wordCount: rawText.trim().split(/\s+/)?.length || 0,
      publishedDate: new Date().toISOString().split('T')[0],
      isVip,
      priceXu,
    });
  }

  return parsedChapters;
}

/**
 * Kiểm tra xem một chương có phải là chương mẫu tự động tạo hay không
 * (Chương 1-5 với tiêu đề mẫu như 'Khởi đầu định mệnh', 'Làn sóng ngầm', 'Cuộc chạm trán', 'Thăm dò và manh mối', 'Quyết định trọng đại')
 */
export function isDummyChapter(ch?: { title?: string; content?: string } | null): boolean {
  if (!ch) return false;
  const t = (ch.title || '').toLowerCase().normalize('NFC');
  const c = (ch.content || '').toLowerCase().normalize('NFC');

  const dummyTitlePatterns = [
    'khởi đầu định mệnh',
    'làn sóng ngầm',
    'cuộc chạm trán bất ngờ',
    'thăm dò và manh mối',
    'thăm dò lẫn nhau',
    'quyết định trọng đại',
    'bước ngoặt nguy nan',
    'bản thảo trích xuất từ tệp',
    'trích đoạn bản thảo',
  ];

  const dummyContentPatterns = [
    'gió thu rít qua khe cửa sổ',
    'tiểu nha hoàn hốt hoảng chạy vào',
    'dưới tàng hoa quế thơm ngát',
    'ngươi thật sự không nhớ gì sao',
    'bức mật thư giấu kín trong hộp gỗ',
  ];

  const hasDummyTitle = dummyTitlePatterns.some((p) => t.includes(p));
  const hasDummyContent = dummyContentPatterns.some((p) => c.includes(p));

  return hasDummyTitle || hasDummyContent;
}

/**
 * Lọc bỏ toàn bộ các chương mẫu tự tạo khỏi danh sách chương
 */
export function filterOutDummyChapters<T extends { title?: string; content?: string }>(chapters: T[]): T[] {
  if (!Array.isArray(chapters)) return [];
  return chapters.filter((c) => !isDummyChapter(c));
}

export const VIP_AUDIO_BLOCKED_MESSAGE =
  'Chương tiếp theo là chương VIP. Vui lòng mua lẻ chương này hoặc mua combo để nghe tiếp.';

export const VIP_AUDIO_CURRENT_LOCKED_MESSAGE =
  'Đây là chương VIP. Vui lòng mua lẻ chương này hoặc mua combo để nghe.';

/**
 * Lấy giá Xu chính xác của chương (hỗ trợ số thập phân như 0.01, 0.35, 0.86 — tuyệt đối không parseInt/Math.floor)
 */
export function getChapterPriceXu(chapter?: {
  price?: unknown;
  priceXu?: unknown;
  xuPrice?: unknown;
} | null): number {
  if (!chapter) return 0;
  const raw = chapter.price ?? chapter.priceXu ?? chapter.xuPrice ?? 0;
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return num;
}

/**
 * Xác định chương VIP theo đúng quy tắc bảo mật doanh thu:
 * VIP nếu isVip === true HOẶC giá Xu (price / priceXu / xuPrice) > 0
 */
export function isChapterVip(chapter?: {
  isVip?: boolean;
  price?: unknown;
  priceXu?: unknown;
  xuPrice?: unknown;
} | null): boolean {
  if (!chapter) return false;
  return chapter.isVip === true || getChapterPriceXu(chapter) > 0;
}

export interface AudioAccessContext {
  user: any | null;
  novel?: any | null;
  novelId?: string;
  isLoadingPermissions?: boolean;
  permissionError?: boolean;
}

/**
 * Hàm kiểm tra quyền nghe Audio duy nhất (FAIL-CLOSED — mặc định chặn)
 */
export function canAccessChapterAudio(
  chapter?: {
    id?: string;
    number?: number;
    isVip?: boolean;
    slug?: string;
    price?: unknown;
    priceXu?: unknown;
    xuPrice?: unknown;
  } | null,
  accessContext?: AudioAccessContext | null
): boolean {
  if (!chapter) return false;

  // Chương miễn phí (không gắn VIP và giá <= 0) -> luôn cho phép nghe
  if (!isChapterVip(chapter)) return true;

  // Chương VIP -> fail-closed khi thiếu context, đang tải quyền hoặc lỗi kiểm tra quyền
  if (!accessContext || accessContext.isLoadingPermissions || accessContext.permissionError) {
    return false;
  }

  const user = accessContext.user;
  if (!user || user.isLoggedIn !== true || !user.id || user.id === 'guest') {
    return false;
  }

  // (a) Admin toàn quyền
  if (user.role === 'admin' || checkIsAdmin(user.email)) {
    return true;
  }

  // (b) Tác giả / chủ sở hữu đúng bộ truyện này
  if (accessContext.novel && isUserOwnerOrAdmin(user, accessContext.novel)) {
    return true;
  }

  const targetNovelId = String(accessContext.novelId || accessContext.novel?.id || '').trim();
  if (!targetNovelId) {
    return false;
  }

  // (c) Combo / trọn bộ hoặc (d) mua lẻ đúng chapter.id của đúng novelId
  return checkIsChapterUnlocked(user, targetNovelId, chapter);
}

/**
 * Kiểm tra xem độc giả đã mở khóa chương này chưa
 * Hỗ trợ so khớp đa tầng: Cờ VIP/giá Xu, Quyền Admin, Mua trọn bộ, chapter.id, chapter.number, chapter.slug
 */
export function checkIsChapterUnlocked(
  user: any,
  novelId: string,
  chapter?: {
    id?: string;
    number?: number;
    isVip?: boolean;
    slug?: string;
    price?: unknown;
    priceXu?: unknown;
    xuPrice?: unknown;
  } | null
): boolean {
  if (!chapter) return false;
  if (!isChapterVip(chapter)) return true;
  if (!user || user.isLoggedIn === false || user.id === 'guest') return false;

  // 0. Quản trị viên (Admin) có toàn quyền đọc truyện và tự động mở khóa toàn bộ chương VIP
  if (user.role === 'admin' || checkIsAdmin(user.email)) return true;

  const targetNovelId = (novelId || '').trim();
  if (!targetNovelId) return false;

  // 1. Kiểm tra mua trọn bộ qua unlockedFullBooks (so khớp chính xác ID)
  if (Array.isArray(user.unlockedFullBooks)) {
    const isFullUnlocked = user.unlockedFullBooks.some((fb: string) => {
      if (!fb || typeof fb !== 'string') return false;
      const cleanFb = fb.trim().toLowerCase();
      const cleanId = targetNovelId.toLowerCase();
      return cleanFb === cleanId || 
             cleanFb === `story-${cleanId}` || 
             (cleanId.startsWith('story-') && cleanFb === cleanId.replace(/^story-/, ''));
    });
    if (isFullUnlocked) return true;
  }

  // 1b. Kiểm tra mảng purchasedChapters (từ arrayUnion cấp quyền hoặc mua chương/truyện)
  const cleanTargetNovelLower = targetNovelId.toLowerCase();
  const bareTargetNovelLower = cleanTargetNovelLower.replace(/^story-/, '');
  const matchesNovelId = (val: string) => {
    const cleanVal = val.trim().toLowerCase();
    return (
      cleanVal === cleanTargetNovelLower ||
      cleanVal === `story-${bareTargetNovelLower}` ||
      cleanVal === bareTargetNovelLower
    );
  };

  if (Array.isArray(user.purchasedChapters)) {
    const chapIdLower = chapter.id ? chapter.id.toLowerCase() : '';
    const chapSlugLower = chapter.slug ? chapter.slug.toLowerCase() : '';
    const chapNumStr = chapter.number !== undefined ? String(chapter.number) : '';

    const matchedInArray = user.purchasedChapters.some((entry: unknown) => {
      if (typeof entry !== 'string' && typeof entry !== 'number') return false;
      const raw = String(entry).trim();
      if (!raw) return false;
      const lower = raw.toLowerCase();

      // Admin cấp nguyên ID truyện (hoặc novelId:all / novelId:*)
      if (matchesNovelId(lower)) return true;

      const sepMatch = raw.match(/^([^:/|]+)[:/|](.+)$/);
      if (sepMatch) {
        const [, nPart, cPart] = sepMatch;
        if (!matchesNovelId(nPart)) return false;
        const cLower = cPart.trim().toLowerCase();
        if (cLower === 'all' || cLower === '*' || cLower === 'c-all') return true;
        if (chapIdLower && cLower === chapIdLower) return true;
        if (chapSlugLower && cLower === chapSlugLower) return true;
        if (
          chapNumStr &&
          (cLower === chapNumStr ||
            cLower === `c${chapNumStr}` ||
            cLower === `c-${chapNumStr}` ||
            cLower === `chuong-${chapNumStr}`)
        ) {
          return true;
        }
        return false;
      }

      // Admin cấp riêng chapterId hoặc slug (chỉ so khớp chính xác, tuyệt đối không lan sang chương kế cận)
      if (chapIdLower && lower === chapIdLower) return true;
      if (chapSlugLower && lower === chapSlugLower) return true;
      return false;
    });

    if (matchedInArray) return true;
  }

  // Kiểm tra __legacy__ trong unlockedChapters (khi chuỗi trong purchasedChapters không có dấu phân cách)
  const legacyEntries = user.unlockedChapters?.['__legacy__'];
  if (Array.isArray(legacyEntries) && legacyEntries.length > 0) {
    const chapIdLower = chapter.id ? chapter.id.toLowerCase() : '';
    const chapSlugLower = chapter.slug ? chapter.slug.toLowerCase() : '';
    const matchedLegacy = legacyEntries.some((entry: string) => {
      if (!entry || typeof entry !== 'string') return false;
      const lower = entry.trim().toLowerCase();
      if (matchesNovelId(lower)) return true;
      if (chapIdLower && lower === chapIdLower) return true;
      if (chapSlugLower && lower === chapSlugLower) return true;
      return false;
    });
    if (matchedLegacy) return true;
  }

  // 2. Kiểm tra qua lịch sử mua hàng purchases (chống mất quyền truy cập)
  if (Array.isArray(user.purchases)) {
    const hasFullBookPurchase = user.purchases.some((p: any) => {
      if (!p || p.type !== 'full_book' || !p.novelId) return false;
      const cleanPNovel = String(p.novelId).trim().toLowerCase();
      const cleanId = targetNovelId.toLowerCase();
      return cleanPNovel === cleanId || 
             cleanPNovel === `story-${cleanId}` || 
             (cleanId.startsWith('story-') && cleanPNovel === cleanId.replace(/^story-/, ''));
    });
    if (hasFullBookPurchase) return true;

    if (chapter) {
      const hasChapterPurchase = user.purchases.some((p: any) => {
        if (!p || p.type !== 'chapter' || !p.novelId) return false;
        const cleanPNovel = String(p.novelId).trim().toLowerCase();
        const cleanId = targetNovelId.toLowerCase();
        const sameNovel = cleanPNovel === cleanId || 
                          cleanPNovel === `story-${cleanId}` || 
                          (cleanId.startsWith('story-') && cleanPNovel === cleanId.replace(/^story-/, ''));
        if (!sameNovel) return false;
        if (p.chapterId && chapter.id && String(p.chapterId).trim().toLowerCase() === String(chapter.id).trim().toLowerCase()) return true;
        if (p.chapterNumber !== undefined && chapter.number !== undefined && Number(p.chapterNumber) === Number(chapter.number)) return true;
        return false;
      });
      if (hasChapterPurchase) return true;
    }
  }

  // 3. Kiểm tra danh sách chương mở khóa theo novelId (so khớp chính xác ID/số chương/slug)
  const chapsForNovel = user.unlockedChapters?.[targetNovelId] || 
    user.unlockedChapters?.[`story-${targetNovelId}`] ||
    user.unlockedChapters?.[targetNovelId.replace(/^story-/, '')];
    
  if (!Array.isArray(chapsForNovel) || chapsForNovel.length === 0) return false;

  const chapId = chapter.id;
  const chapNum = chapter.number;
  const chapNumStr = chapNum !== undefined ? String(chapNum) : '';
  const chapSlug = chapter.slug || '';

  return chapsForNovel.some((id: string) => {
    if (!id || typeof id !== 'string') return false;
    const cleanId = id.trim().toLowerCase();
    if (cleanId === 'all' || cleanId === '*' || cleanId === 'c-all') return true;
    if (chapId && cleanId === chapId.toLowerCase()) return true;
    if (chapNumStr && (
      cleanId === chapNumStr || 
      cleanId === `c${chapNumStr}` || 
      cleanId === `c-${chapNumStr}` || 
      cleanId === `chuong-${chapNumStr}`
    )) return true;
    if (chapSlug && cleanId === chapSlug.toLowerCase()) return true;
    if (chapNumStr && (
      cleanId.endsWith(`-c${chapNumStr}`) || 
      cleanId.endsWith(`_c${chapNumStr}`) || 
      cleanId.endsWith(`-chuong-${chapNumStr}`)
    )) return true;
    return false;
  });
}

export interface FullBookPricingSummary {
  baseFullBookPrice: number;
  initialPromoFullBookPrice: number;
  initialDiscountPercent: number;
  totalVipChapters: number;
  purchasedVipChaptersCount: number;
  remainingVipChaptersCount: number;
  remainingVipChaptersTotalPrice: number;
  hasPurchasedAnySingleChapter: boolean;
  hasFullBookAccess: boolean;
  finalPrice: number;
}

/**
 * Hàm tính toán thuần (0 Firestore reads, 0 side-effects) cho giá Mua Trọn Bộ / Phần Còn Lại:
 * - Nếu độc giả CHƯA mua chương VIP lẻ nào của truyện này: giữ nguyên giá gói Mua Trọn Bộ ưu đãi lúc đầu.
 * - Nếu độc giả ĐÃ mua ít nhất 1 chương VIP lẻ của truyện này: KHÔNG dùng giá gói trọn bộ lúc đầu nữa;
 *   tính tổng priceXu của tất cả các chương VIP chưa mua còn lại của truyện đó.
 */
export function calculateFullBookPricing(
  novel?: Partial<Novel> | null,
  user?: any,
  chaptersOverride?: Array<{ id?: string; number?: number; isVip?: boolean; slug?: string; priceXu?: number }> | null
): FullBookPricingSummary {
  const roundXu = (val: number) => Math.max(0, Math.round((Number(val) || 0) * 100) / 100);
  const safeChapters = Array.isArray(chaptersOverride) && chaptersOverride.length > 0
    ? chaptersOverride
    : Array.isArray(novel?.chapters)
    ? novel!.chapters
    : [];
  const vipChapters = safeChapters.filter((c) => Boolean(c && c.isVip));
  const getVipChapterPrice = (ch: { priceXu?: number }) =>
    typeof ch?.priceXu === 'number' && Number.isFinite(ch.priceXu) && ch.priceXu >= 0 ? ch.priceXu : 5;

  const realVipSum = roundXu(vipChapters.reduce((sum, ch) => sum + getVipChapterPrice(ch), 0));
  const rawListed = Number(novel?.fullBookPriceXu || 0);
  const baseFullBookPrice = rawListed > 0 ? roundXu(rawListed) : (realVipSum > 0 ? realVipSum : 85);
  const rawDiscount = Number(novel?.fullBookDiscountPriceXu || 0);
  const initialPromoFullBookPrice =
    rawDiscount > 0 && rawDiscount < baseFullBookPrice
      ? roundXu(rawDiscount)
      : rawDiscount > 0
      ? roundXu(rawDiscount)
      : baseFullBookPrice;
  const initialDiscountPercent =
    baseFullBookPrice > 0 && initialPromoFullBookPrice < baseFullBookPrice
      ? Math.round(((baseFullBookPrice - initialPromoFullBookPrice) / baseFullBookPrice) * 100)
      : 0;

  const targetNovelId = String(novel?.id || '').trim();
  const cleanIdLower = targetNovelId.toLowerCase();
  const bareIdLower = cleanIdLower.replace(/^story-/, '');
  const matchesNovel = (val: unknown): boolean => {
    const clean = String(val || '').trim().toLowerCase();
    if (!clean || !cleanIdLower) return false;
    return clean === cleanIdLower || clean === bareIdLower || clean === `story-${bareIdLower}`;
  };

  // Kiểm tra quyền trọn bộ thực tế dựa trên dữ liệu đã mua (không dùng quyền Admin bypass để tính giá chính xác)
  let hasFullBookAccess = false;
  if (user && targetNovelId) {
    if (Array.isArray(user.unlockedFullBooks) && user.unlockedFullBooks.some((fb: unknown) => matchesNovel(fb))) {
      hasFullBookAccess = true;
    }
    if (!hasFullBookAccess && Array.isArray(user.purchasedChapters)) {
      hasFullBookAccess = user.purchasedChapters.some((entry: unknown) => {
        const raw = String(entry || '').trim();
        if (!raw) return false;
        if (matchesNovel(raw)) return true;
        const sep = raw.match(/^([^:/|]+)[:/|](.+)$/);
        if (sep && matchesNovel(sep[1])) {
          const cPart = sep[2].trim().toLowerCase();
          return cPart === 'all' || cPart === '*' || cPart === 'c-all';
        }
        return false;
      });
    }
    if (!hasFullBookAccess && Array.isArray(user.purchases)) {
      hasFullBookAccess = user.purchases.some(
        (p: any) => p && (p.type === 'full_book' || p.isFullStoryBought === true) && matchesNovel(p.novelId)
      );
    }
    if (!hasFullBookAccess && user.unlockedChapters) {
      const chapsForNovel =
        user.unlockedChapters[targetNovelId] ||
        user.unlockedChapters[`story-${bareIdLower}`] ||
        user.unlockedChapters[bareIdLower];
      if (
        Array.isArray(chapsForNovel) &&
        chapsForNovel.some((id: unknown) => {
          const c = String(id || '').trim().toLowerCase();
          return c === 'all' || c === '*' || c === 'c-all';
        })
      ) {
        hasFullBookAccess = true;
      }
    }
  }

  // Tạo bản sao hồ sơ chỉ giữ dữ liệu mua hàng (tắt cờ admin) để kiểm tra chính xác từng chương VIP lẻ đã mua
  const purchaseOnlyUser = user
    ? {
        unlockedFullBooks: [],
        unlockedChapters: user.unlockedChapters,
        purchasedChapters: user.purchasedChapters,
        purchases: user.purchases,
      }
    : null;

  let purchasedVipChaptersCount = 0;
  let remainingVipChaptersCount = 0;
  let remainingVipChaptersTotalPrice = 0;

  if (hasFullBookAccess) {
    purchasedVipChaptersCount = vipChapters.length;
    remainingVipChaptersCount = 0;
    remainingVipChaptersTotalPrice = 0;
  } else {
    for (const ch of vipChapters) {
      const isOwnedSingle =
        Boolean(purchaseOnlyUser && targetNovelId) &&
        checkIsChapterUnlocked(purchaseOnlyUser, targetNovelId, ch);
      if (isOwnedSingle) {
        purchasedVipChaptersCount += 1;
      } else {
        remainingVipChaptersCount += 1;
        remainingVipChaptersTotalPrice += getVipChapterPrice(ch);
      }
    }
    remainingVipChaptersTotalPrice = roundXu(remainingVipChaptersTotalPrice);
  }

  const hasPurchasedAnySingleChapter = !hasFullBookAccess && purchasedVipChaptersCount > 0;
  const finalPrice = hasFullBookAccess
    ? 0
    : hasPurchasedAnySingleChapter
    ? remainingVipChaptersTotalPrice
    : initialPromoFullBookPrice;

  return {
    baseFullBookPrice,
    initialPromoFullBookPrice,
    initialDiscountPercent,
    totalVipChapters: vipChapters.length,
    purchasedVipChaptersCount,
    remainingVipChaptersCount,
    remainingVipChaptersTotalPrice,
    hasPurchasedAnySingleChapter,
    hasFullBookAccess,
    finalPrice,
  };
}

/**
 * TÍNH TOÁN CHUẨN XÁC CHƯƠNG MỚI NHẤT & TRẠNG THÁI CHO MỌI BỘ TRUYỆN:
 * Áp dụng thống nhất cho toàn bộ hệ thống (Trang chủ, Thẻ truyện, Bảng vàng đề cử, Chi tiết, Sidebar).
 * Không phụ thuộc vào việc mảng chapters trong RAM có bị giới hạn (paging/cache) hay không.
 */
export function getNovelChapterStats(novel?: Partial<Novel> | null): {
  effectiveTotal: number;
  latestChapterTitle: string;
  latestChapterNumber: number;
  isCompleted: boolean;
} {
  if (!novel) {
    return {
      effectiveTotal: 0,
      latestChapterTitle: 'Chương 1',
      latestChapterNumber: 1,
      isCompleted: false,
    };
  }

  const chaptersList = Array.isArray(novel.chapters) ? novel.chapters : [];
  const publicChaptersList = chaptersList.filter(
    (c) => !c?.isHidden && !isChapterScheduledPending(c)
  );
  const hasLoadedChapters = chaptersList.length > 0;
  const maxNumberInPublic = publicChaptersList.reduce(
    (max, c) => Math.max(max, Number(c?.number) || 0),
    0
  );

  const effectiveTotal = hasLoadedChapters
    ? Math.max(publicChaptersList.length, maxNumberInPublic)
    : novel.totalChapters !== undefined && Number(novel.totalChapters) > 0
    ? Number(novel.totalChapters)
    : Math.max(Number((novel as any)?.latestChapterNumber) || 0, 0);

  const statusRaw = String(novel.status || '').trim().toLowerCase();
  const isCompleted = statusRaw === 'hoàn thành' || statusRaw === 'full' || statusRaw === 'completed';

  // Tìm chương cao nhất ĐÃ PHÁT HÀNH trong mảng chapters nạp sẵn
  const topChapterInList =
    publicChaptersList.find((c) => Number(c?.number) === effectiveTotal) ||
    (publicChaptersList.length > 0 ? publicChaptersList[publicChaptersList.length - 1] : null);

  let latestTitle = '';

  const rawLatest = (novel.latestChapterTitle || '').trim();
  const latestTitleNumMatch = rawLatest.match(/^(?:chương|hồi|chapter)\s+(\d+)/i);
  const latestTitleNum = latestTitleNumMatch ? parseInt(latestTitleNumMatch[1], 10) : null;
  const isLatestTitleStale =
    latestTitleNum !== null && effectiveTotal > 0 && latestTitleNum < effectiveTotal;
  const isLatestTitleAheadOfPublic =
    hasLoadedChapters &&
    latestTitleNum !== null &&
    (publicChaptersList.length === 0 || latestTitleNum > maxNumberInPublic);

  // 1. Nếu đã nạp danh sách chương, ưu tiên chương mới nhất đã phát hành thực tế
  if (hasLoadedChapters && topChapterInList && topChapterInList.title) {
    latestTitle = topChapterInList.title;
  }
  // 2. Ưu tiên tiêu đề chương mới nhất đã lưu trên novel nếu không bị cũ hoặc vượt quá chương đã phát hành
  else if (rawLatest !== '' && !isLatestTitleStale && !isLatestTitleAheadOfPublic) {
    latestTitle = rawLatest;
  }
  // 3. Mặc định format theo số chương thực tế
  else {
    latestTitle = effectiveTotal > 0 ? `Chương ${effectiveTotal}` : 'Chưa có chương';
  }

  // Đảm bảo tiêu đề luôn có tiền tố Chương nếu chỉ có tên phụ
  if (
    latestTitle &&
    latestTitle !== 'Chưa có chương' &&
    !latestTitle.toLowerCase().startsWith('chương ') &&
    !latestTitle.toLowerCase().startsWith('hồi ')
  ) {
    latestTitle = `Chương ${topChapterInList?.number || effectiveTotal || 1}: ${latestTitle}`;
  }

  return {
    effectiveTotal,
    latestChapterTitle: latestTitle,
    latestChapterNumber: hasLoadedChapters
      ? Number(topChapterInList?.number || effectiveTotal || 0)
      : Math.max(Number((novel as any)?.latestChapterNumber) || 0, effectiveTotal),
    isCompleted,
  };
}

/**
 * Chuẩn hóa chuỗi tiếng Việt để tìm kiếm không dấu / có dấu / viết hoa / viết thường
 * Hỗ trợ chuyển đ/Đ thành d/D và khử toàn bộ dấu thanh/dấu mũ (Unicode NFD).
 */
export function removeVietnameseTones(str: string): string {
  if (!str) return '';
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

/**
 * Chuyển đổi an toàn mọi định dạng mốc thời gian hẹn giờ (Firestore Timestamp, {seconds}, Date, number ms, numeric/ISO string) về epoch ms.
 */
export function parseScheduleTimestampMs(val: any): number | undefined {
  if (val === null || val === undefined || val === '') return undefined;
  if (typeof val === 'number') {
    return Number.isFinite(val) && val > 0 ? val : undefined;
  }
  if (val instanceof Date) {
    const ms = val.getTime();
    return Number.isFinite(ms) && ms > 0 ? ms : undefined;
  }
  if (typeof val?.toMillis === 'function') {
    try {
      const ms = val.toMillis();
      return typeof ms === 'number' && Number.isFinite(ms) && ms > 0 ? ms : undefined;
    } catch {
      return undefined;
    }
  }
  if (typeof val?.seconds === 'number' && Number.isFinite(val.seconds)) {
    const nanos = typeof val?.nanoseconds === 'number' && Number.isFinite(val.nanoseconds) ? val.nanoseconds : 0;
    const ms = val.seconds * 1000 + Math.floor(nanos / 1_000_000);
    return ms > 0 ? ms : undefined;
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return undefined;
    if (/^\d+$/.test(trimmed)) {
      const num = Number(trimmed);
      return Number.isFinite(num) && num > 0 ? num : undefined;
    }
    const parsed = Date.parse(trimmed);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
  }
  return undefined;
}

/**
 * Lấy mốc thời gian hẹn giờ phát hành cấp truyện (epoch ms), hỗ trợ scheduledPublishAt, scheduledAt, publishAt, releaseAt.
 */
export function getNovelScheduledAtMs(novel?: Partial<Novel> | Record<string, any> | null): number | undefined {
  if (!novel) return undefined;
  const candidates = [
    (novel as any).scheduledAt,
    (novel as any).publishAt,
    (novel as any).releaseAt,
    (novel as any).scheduledPublishAt,
  ];
  for (const c of candidates) {
    const ms = parseScheduleTimestampMs(c);
    if (ms !== undefined) return ms;
  }
  return undefined;
}

/**
 * Lấy mốc hẹn giờ tường minh cấp truyện KHÔNG bao gồm scheduledPublishAt (vốn có thể được tự suy ra từ chương kế tiếp của truyện đang ra).
 */
function getExplicitNovelLevelScheduleMs(novel?: Partial<Novel> | Record<string, any> | null): number | undefined {
  if (!novel) return undefined;
  const candidates = [
    (novel as any).scheduledAt,
    (novel as any).publishAt,
    (novel as any).releaseAt,
  ];
  for (const c of candidates) {
    const ms = parseScheduleTimestampMs(c);
    if (ms !== undefined) return ms;
  }
  return undefined;
}

/**
 * Trả về mốc thời gian hẹn giờ xuất bản (epoch ms) của chương nếu có (hỗ trợ cả publishAt, scheduledPublishAt, scheduledAt, releaseAt, publishedAt).
 */
export function getChapterPublishAt(chapter?: Partial<Chapter> | null): number | undefined {
  if (!chapter) return undefined;
  const raw =
    chapter.publishAt ??
    chapter.scheduledPublishAt ??
    (chapter as any).scheduledAt ??
    (chapter as any).releaseAt ??
    (chapter as any).publishedAt;
  return parseScheduleTimestampMs(raw);
}

/**
 * Kiểm tra xem chương có đang ở trạng thái chờ hẹn giờ xuất bản hay không.
 */
export function isChapterScheduledPending(
  chapter?: Partial<Chapter> | null,
  nowMs: number = Date.now()
): boolean {
  const pubAt = getChapterPublishAt(chapter);
  return typeof pubAt === 'number' && pubAt > nowMs;
}

/**
 * Kiểm tra xem chương có được phép hiển thị cho độc giả thường hay không:
 * - Tác giả / Editor sở hữu truyện hoặc Admin luôn thấy mọi chương.
 * - Độc giả thường: ẩn chương có isHidden === true hoặc publishAt > Date.now().
 */
export function isChapterVisibleToReader(
  chapter?: Partial<Chapter> | null,
  isOwnerOrAdmin: boolean = false,
  nowMs: number = Date.now()
): boolean {
  if (!chapter) return false;
  if (isOwnerOrAdmin) return true;
  if (chapter.isHidden) return false;
  return !isChapterScheduledPending(chapter, nowMs);
}

/**
 * Tính toán tóm tắt trạng thái công khai & hẹn giờ từ mảng chương (tính thuần, 0 lượt đọc Firebase).
 */
export function computeNovelChapterScheduleSummary(
  chapters?: Partial<Chapter>[] | null,
  nowMs: number = Date.now()
): {
  publicChapterCount: number;
  futureScheduledCount: number;
  earliestFuturePublishAt?: number;
  latestPublicChapterPublishAt?: number;
} {
  const safeChapters = Array.isArray(chapters) ? chapters : [];
  let publicChapterCount = 0;
  let futureScheduledCount = 0;
  let earliestFuturePublishAt: number | undefined = undefined;
  let latestPublicChapterPublishAt: number | undefined = undefined;

  for (const ch of safeChapters) {
    if (!ch || ch.isHidden) continue;
    const pubAt = getChapterPublishAt(ch);
    if (typeof pubAt === 'number' && pubAt > nowMs) {
      futureScheduledCount += 1;
      if (earliestFuturePublishAt === undefined || pubAt < earliestFuturePublishAt) {
        earliestFuturePublishAt = pubAt;
      }
    } else {
      publicChapterCount += 1;
      if (typeof pubAt === 'number' && pubAt > 0 && pubAt <= nowMs) {
        if (latestPublicChapterPublishAt === undefined || pubAt > latestPublicChapterPublishAt) {
          latestPublicChapterPublishAt = pubAt;
        }
      }
    }
  }

  return {
    publicChapterCount,
    futureScheduledCount,
    earliestFuturePublishAt,
    latestPublicChapterPublishAt,
  };
}

/**
 * Hàm thuần dùng chung kiểm tra truyện có đang hẹn giờ phát hành ở tương lai hay không.
 * Hỗ trợ mọi kiểu dữ liệu thời gian (Timestamp, number ms, string) và mọi tên trường (scheduledAt, publishAt, releaseAt, scheduledPublishAt).
 * Không ẩn nhầm truyện ĐÃ công khai chỉ vì có chương kế tiếp đang hẹn giờ (khi scheduledPublishAt trùng với earliestFuturePublishAt của chương tương lai và truyện đã có chương công khai).
 */
export function isNovelScheduledInFuture(
  novel?: Partial<Novel> | Record<string, any> | null,
  nowMs: number = Date.now()
): boolean {
  if (!novel) return false;

  const explicitLevelMs = getExplicitNovelLevelScheduleMs(novel);
  if (explicitLevelMs !== undefined && explicitLevelMs > nowMs) {
    return true;
  }

  const rawScheduledPublishAt = parseScheduleTimestampMs((novel as any).scheduledPublishAt);
  const chaptersList = Array.isArray((novel as any).chapters) ? (novel as any).chapters : [];
  const docPublicCount =
    typeof (novel as any).publicChapterCount === 'number' && Number.isFinite((novel as any).publicChapterCount)
      ? Number((novel as any).publicChapterCount)
      : undefined;

  if (chaptersList.length > 0) {
    const summary = computeNovelChapterScheduleSummary(chaptersList, nowMs);

    // Trường hợp toàn bộ chương đang hẹn giờ tương lai (chưa có chương công khai)
    if (summary.publicChapterCount === 0) {
      if (summary.earliestFuturePublishAt !== undefined && summary.earliestFuturePublishAt > nowMs) {
        return true;
      }
      if (rawScheduledPublishAt !== undefined && rawScheduledPublishAt > nowMs) {
        return true;
      }
      return false;
    }

    // Có chương không mang publishAt tương lai: phân biệt truyện ĐANG RA (scheduledPublishAt = chương kế tiếp)
    // với truyện ĐÃ LÊN LỊCH CẤP TRUYỆN (scheduledPublishAt > nowMs nhưng KHÔNG khớp chương tương lai nào)
    if (rawScheduledPublishAt !== undefined && rawScheduledPublishAt > nowMs) {
      const matchesFutureChapter =
        summary.earliestFuturePublishAt !== undefined &&
        Math.abs(summary.earliestFuturePublishAt - rawScheduledPublishAt) <= 60_000;
      const hasAnyExplicitChapterSchedule = chaptersList.some((c: any) => {
        const p = getChapterPublishAt(c);
        return p !== undefined && p === rawScheduledPublishAt;
      });
      if (!matchesFutureChapter && !hasAnyExplicitChapterSchedule) {
        return true;
      }
      if (docPublicCount === 0) {
        return true;
      }
    }
    return false;
  }

  // Khi không có mảng chapters trong bộ nhớ (bản metadata gọn)
  if (rawScheduledPublishAt !== undefined && rawScheduledPublishAt > nowMs) {
    if (docPublicCount === 0 || docPublicCount === undefined) {
      return true;
    }
    if (String((novel as any).lastUpdated || '').trim().toLowerCase() === 'đang hẹn giờ') {
      return true;
    }
  }

  return false;
}

/**
 * Đánh giá trạng thái hiển thị công khai của một bộ truyện ở phía client (0 Reads, không polling):
 * - Ẩn hoàn toàn với độc giả nếu isHidden === true (hoặc publishStatus === 'hidden').
 * - Ẩn hoàn toàn với độc giả nếu truyện đang hẹn giờ ở tương lai (isNovelScheduledInFuture).
 * - Ẩn hoàn toàn với độc giả nếu truyện chưa có chương công khai nào (0 chương, hoặc toàn bộ chương đều hẹn giờ tương lai).
 * - Tương thích ngược 100% với các bộ truyện cũ đã công khai trước đây (chưa có trường isHidden / publicChapterCount / scheduledPublishAt).
 */
export function getNovelPublicVisibilityInfo(
  novel?: Partial<Novel> | null,
  nowMs: number = Date.now()
): {
  isManuallyHidden: boolean;
  hasPublicChapter: boolean;
  isScheduledPending: boolean;
  nextScheduledAt?: number;
  isPubliclyVisible: boolean;
  effectivePublicSortTime: number;
} {
  if (!novel) {
    return {
      isManuallyHidden: true,
      hasPublicChapter: false,
      isScheduledPending: false,
      nextScheduledAt: undefined,
      isPubliclyVisible: false,
      effectivePublicSortTime: 0,
    };
  }

  const isManuallyHidden = Boolean(novel.isHidden === true || novel.publishStatus === 'hidden');
  const rawScheduledAt = getNovelScheduledAtMs(novel);
  const scheduledFuture = isNovelScheduledInFuture(novel, nowMs);

  const chaptersList = Array.isArray(novel.chapters) ? novel.chapters : [];
  let hasPublicChapter = false;
  let isScheduledPending = scheduledFuture;
  let nextScheduledAt: number | undefined = scheduledFuture ? rawScheduledAt : undefined;
  let latestPublicChapterPublishAt: number | undefined = undefined;

  if (scheduledFuture) {
    if (chaptersList.length > 0) {
      const summary = computeNovelChapterScheduleSummary(chaptersList, nowMs);
      nextScheduledAt =
        getExplicitNovelLevelScheduleMs(novel) ??
        rawScheduledAt ??
        summary.earliestFuturePublishAt;
    } else {
      nextScheduledAt = rawScheduledAt;
    }
    hasPublicChapter = false;
  } else if (chaptersList.length > 0) {
    const summary = computeNovelChapterScheduleSummary(chaptersList, nowMs);
    hasPublicChapter = summary.publicChapterCount > 0;
    latestPublicChapterPublishAt = summary.latestPublicChapterPublishAt;
    if (!hasPublicChapter) {
      if (summary.earliestFuturePublishAt !== undefined) {
        isScheduledPending = true;
        nextScheduledAt = summary.earliestFuturePublishAt;
      } else if (rawScheduledAt !== undefined && rawScheduledAt > nowMs) {
        isScheduledPending = true;
        nextScheduledAt = rawScheduledAt;
      }
    } else if (summary.earliestFuturePublishAt !== undefined) {
      nextScheduledAt = summary.earliestFuturePublishAt;
    }
  } else if (typeof novel.publicChapterCount === 'number' && Number.isFinite(novel.publicChapterCount)) {
    if (novel.publicChapterCount > 0) {
      hasPublicChapter = true;
      if (rawScheduledAt !== undefined && rawScheduledAt > nowMs) {
        nextScheduledAt = rawScheduledAt;
      }
    } else {
      // Trường hợp truyện trước đó lưu publicChapterCount = 0 nhưng nay đã qua giờ hẹn công khai
      if (rawScheduledAt !== undefined && rawScheduledAt <= nowMs) {
        hasPublicChapter = true;
      } else {
        hasPublicChapter = false;
        if (rawScheduledAt !== undefined && rawScheduledAt > nowMs) {
          isScheduledPending = true;
          nextScheduledAt = rawScheduledAt;
        }
      }
    }
  } else {
    // Tương thích ngược với truyện cũ chưa có trường publicChapterCount (hoặc bản cache gọn không lưu mảng chapters)
    const totalChaps = Number(novel.totalChapters || 0);
    const latestNum = Number((novel as any).latestChapterNumber || 0);
    const rawLatestTitle = String(novel.latestChapterTitle || '').trim().toLowerCase();
    const isExplicitlyEmpty =
      totalChaps <= 0 &&
      latestNum <= 0 &&
      (rawLatestTitle === '' || rawLatestTitle === 'chưa có chương');

    if (rawScheduledAt !== undefined && rawScheduledAt > nowMs) {
      hasPublicChapter = false;
      isScheduledPending = true;
      nextScheduledAt = rawScheduledAt;
    } else if (rawScheduledAt !== undefined && rawScheduledAt <= nowMs && isExplicitlyEmpty) {
      hasPublicChapter = true;
    } else {
      hasPublicChapter = !isExplicitlyEmpty && (totalChaps > 0 || latestNum > 0);
      if (!hasPublicChapter && rawScheduledAt !== undefined && rawScheduledAt > nowMs) {
        isScheduledPending = true;
        nextScheduledAt = rawScheduledAt;
      }
    }
  }

  const baseSortTime = Number(
    novel.latestPublicUpdate || novel.updatedAt || novel.lastChapterUpdatedAt || novel.createdAt || 0
  );
  let effectivePublicSortTime = Number.isFinite(baseSortTime) ? baseSortTime : 0;

  if (
    typeof latestPublicChapterPublishAt === 'number' &&
    latestPublicChapterPublishAt <= nowMs &&
    latestPublicChapterPublishAt > effectivePublicSortTime
  ) {
    effectivePublicSortTime = latestPublicChapterPublishAt;
  }
  if (
    typeof rawScheduledAt === 'number' &&
    rawScheduledAt <= nowMs &&
    rawScheduledAt > effectivePublicSortTime
  ) {
    effectivePublicSortTime = rawScheduledAt;
  }
  const latestPubAt =
    typeof novel.latestPublishAt === 'number' && Number.isFinite(novel.latestPublishAt)
      ? novel.latestPublishAt
      : 0;
  if (latestPubAt > 0 && latestPubAt <= nowMs && latestPubAt > effectivePublicSortTime) {
    effectivePublicSortTime = latestPubAt;
  }

  return {
    isManuallyHidden,
    hasPublicChapter,
    isScheduledPending,
    nextScheduledAt,
    isPubliclyVisible: !isManuallyHidden && !isScheduledPending && hasPublicChapter,
    effectivePublicSortTime,
  };
}

/**
 * Chỉ hiển thị cho độc giả khi truyện KHÔNG bị ẩn thủ công, KHÔNG đang hẹn giờ tương lai, VÀ đã có ít nhất 1 chương công khai.
 */
export function isNovelPubliclyVisible(
  novel?: Partial<Novel> | null,
  nowMs: number = Date.now()
): boolean {
  if (!novel) return false;
  if (novel.isHidden === true || novel.publishStatus === 'hidden') return false;
  if (isNovelScheduledInFuture(novel, nowMs)) return false;
  return getNovelPublicVisibilityInfo(novel, nowMs).isPubliclyVisible;
}

/**
 * Mốc thời gian sắp xếp "Truyện Mới Cập Nhật" theo thời điểm công khai thực tế.
 */
export function getNovelEffectiveSortTime(
  novel?: Partial<Novel> | null,
  nowMs: number = Date.now()
): number {
  return getNovelPublicVisibilityInfo(novel, nowMs).effectivePublicSortTime;
}

const PLACEHOLDER_UPLOADER_NAMES = new Set([
  'đạo tâm team',
  'dao tam team',
  'daotamteam',
  'khách độc truyện',
  'độc giả',
  'admin',
]);

/**
 * Lấy tên người đăng / dịch giả thực tế của bộ truyện (tuyệt đối không gán cứng "Đạo Tâm Team").
 */
export function getNovelUploaderName(novel?: Partial<Novel> | any | null): string {
  if (!novel) return 'Người đăng truyện';
  const candidates = [
    novel.uploaderName,
    novel.posterName,
    novel.creatorName,
    novel.editor,
    novel.submittedBy?.userName,
    novel.translator,
    novel.authorName,
    novel.author,
  ];
  for (const val of candidates) {
    if (typeof val === 'string') {
      const trimmed = val.trim();
      if (trimmed && !PLACEHOLDER_UPLOADER_NAMES.has(trimmed.toLowerCase())) {
        return trimmed;
      }
    }
  }
  return 'Người đăng truyện';
}

/**
 * Kiểm tra bộ truyện có thuộc về tài khoản đang đăng nhập hay không.
 * Khớp tất cả các trường lưu ID và Email người đăng trong Firestore (không lọc cứng theo 1 trường).
 */
export function doesNovelBelongToUser(
  novel: Partial<Novel> | any | null | undefined,
  user: any,
  firebaseUid?: string | null,
  firebaseEmail?: string | null,
  extraNames?: Array<string | null | undefined>
): boolean {
  if (!novel || !user) return false;

  const uidCandidates = new Set<string>();
  const addUidCandidate = (rawVal: unknown) => {
    if (typeof rawVal !== 'string') return;
    const clean = rawVal.trim();
    if (clean && clean.toLowerCase() !== 'guest') {
      uidCandidates.add(clean.toLowerCase());
    }
  };
  addUidCandidate(user.id);
  addUidCandidate(user.uid);
  addUidCandidate(firebaseUid);

  if (uidCandidates.size > 0) {
    const novelIdFields = [
      novel.uploaderId,
      novel.userId,
      novel.authorId,
      novel.creatorId,
      novel.createdBy,
      novel.submittedBy?.userId,
    ];
    for (const fieldVal of novelIdFields) {
      if (typeof fieldVal === 'string') {
        const clean = fieldVal.trim().toLowerCase();
        if (clean && uidCandidates.has(clean)) {
          return true;
        }
      }
    }
  }

  const emailCandidates = new Set<string>();
  if (typeof user.email === 'string' && user.email.trim()) {
    emailCandidates.add(user.email.trim().toLowerCase());
  }
  if (typeof firebaseEmail === 'string' && firebaseEmail.trim()) {
    emailCandidates.add(firebaseEmail.trim().toLowerCase());
  }

  if (emailCandidates.size > 0) {
    const novelEmailFields = [
      novel.uploaderEmail,
      novel.creatorEmail,
      novel.authorEmail,
      novel.submittedBy?.userEmail,
      novel.email,
    ];
    for (const fieldVal of novelEmailFields) {
      if (typeof fieldVal === 'string') {
        const clean = fieldVal.trim().toLowerCase();
        if (clean && emailCandidates.has(clean)) {
          return true;
        }
      }
    }
  }

  const nameCandidates = new Set<string>();
  const addNameCandidate = (rawVal: unknown) => {
    if (typeof rawVal !== 'string') return;
    const clean = rawVal.trim().toLowerCase();
    if (clean && !PLACEHOLDER_UPLOADER_NAMES.has(clean)) {
      nameCandidates.add(clean);
    }
  };
  addNameCandidate(user.displayName);
  addNameCandidate(user.name);
  addNameCandidate(user.penName);
  addNameCandidate(user.teamName);
  if (Array.isArray(extraNames)) {
    extraNames.forEach(addNameCandidate);
  }

  const novelNameFields = [
    novel.uploaderName,
    novel.posterName,
    novel.creatorName,
    novel.teamName,
    novel.authorName,
    novel.author,
    novel.editor,
    novel.translator,
    novel.submittedBy?.userName,
  ];

  if (nameCandidates.size > 0) {
    for (const fieldVal of novelNameFields) {
      if (typeof fieldVal === 'string') {
        const clean = fieldVal.trim().toLowerCase();
        if (clean && nameCandidates.has(clean)) {
          return true;
        }
      }
    }
  }

  for (const em of emailCandidates) {
    const prefix = em.split('@')[0]?.trim().toLowerCase();
    if (prefix && prefix.length >= 3) {
      for (const fieldVal of novelNameFields) {
        if (typeof fieldVal === 'string' && fieldVal.trim().toLowerCase() === prefix) {
          return true;
        }
      }
    }
  }

  return false;
}

/**
 * Kiểm tra quyền Admin hoặc Chủ sở hữu (Tác giả / Editor / Người gửi truyện).
 */
export function isUserOwnerOrAdmin(user: any, novel?: Partial<Novel> | null): boolean {
  if (!user) return false;
  if (user.role === 'admin' || checkIsAdmin(user.email)) return true;
  if (!novel) return false;
  return doesNovelBelongToUser(novel, user);
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

const VIETNAM_TZ_OFFSET_MS = 7 * 60 * 60 * 1000;

/**
 * Định dạng ngắn theo giờ Việt Nam (UTC+7): DD/MM HH:mm
 */
export function formatScheduleShort(ms?: number | null): string {
  const safeMs = parseScheduleTimestampMs(ms);
  if (safeMs === undefined) return '';
  const vn = new Date(safeMs + VIETNAM_TZ_OFFSET_MS);
  if (Number.isNaN(vn.getTime())) return '';
  return `${pad2(vn.getUTCDate())}/${pad2(vn.getUTCMonth() + 1)} ${pad2(vn.getUTCHours())}:${pad2(vn.getUTCMinutes())}`;
}

/**
 * Định dạng đầy đủ theo giờ Việt Nam (UTC+7): DD/MM/YYYY HH:mm
 */
export function formatScheduleFull(ms?: number | null): string {
  const safeMs = parseScheduleTimestampMs(ms);
  if (safeMs === undefined) return '';
  const vn = new Date(safeMs + VIETNAM_TZ_OFFSET_MS);
  if (Number.isNaN(vn.getTime())) return '';
  return `${pad2(vn.getUTCDate())}/${pad2(vn.getUTCMonth() + 1)}/${vn.getUTCFullYear()} ${pad2(vn.getUTCHours())}:${pad2(vn.getUTCMinutes())}`;
}

/**
 * Chuyển timestamp ms (hoặc Timestamp/string) sang chuỗi YYYY-MM-DDTHH:mm theo giờ Việt Nam (UTC+7) cho input datetime-local.
 */
export function toDatetimeLocalInput(ms?: any): string {
  const safeMs = parseScheduleTimestampMs(ms);
  if (safeMs === undefined) return '';
  const vn = new Date(safeMs + VIETNAM_TZ_OFFSET_MS);
  if (Number.isNaN(vn.getTime())) return '';
  return `${vn.getUTCFullYear()}-${pad2(vn.getUTCMonth() + 1)}-${pad2(vn.getUTCDate())}T${pad2(vn.getUTCHours())}:${pad2(vn.getUTCMinutes())}`;
}

/**
 * Chuyển chuỗi YYYY-MM-DDTHH:mm (theo giờ Việt Nam UTC+7) từ input datetime-local sang timestamp ms.
 */
export function fromDatetimeLocalInput(val?: string | null): number | undefined {
  if (!val || typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  if (!trimmed) return undefined;
  const match = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/);
  if (match) {
    const [, y, m, d, hh, mm, ss] = match;
    const utcMs = Date.UTC(
      Number(y),
      Number(m) - 1,
      Number(d),
      Number(hh),
      Number(mm),
      Number(ss || 0)
    );
    const epochMs = utcMs - VIETNAM_TZ_OFFSET_MS;
    return Number.isFinite(epochMs) && epochMs > 0 ? epochMs : undefined;
  }
  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

/**
 * Đếm số chương đã gắn MP3 theo từng giọng từ mảng chapters trong RAM (0 Firestore Reads).
 */
export function computeChapterAudioCounts(
  chapters?: Array<Partial<Chapter>> | null
): {
  mp3NamMinhCount: number;
  mp3HangNgaCount: number;
  hasMaleAudio: boolean;
  hasFemaleAudio: boolean;
  hasAudio: boolean;
} {
  let mp3NamMinhCount = 0;
  let mp3HangNgaCount = 0;
  if (Array.isArray(chapters)) {
    for (const ch of chapters) {
      if (!ch) continue;
      if (getChapterAudioUrl(ch, 'male')) mp3NamMinhCount += 1;
      if (getChapterAudioUrl(ch, 'female')) mp3HangNgaCount += 1;
    }
  }
  const hasMaleAudio = mp3NamMinhCount > 0;
  const hasFemaleAudio = mp3HangNgaCount > 0;
  return {
    mp3NamMinhCount,
    mp3HangNgaCount,
    hasMaleAudio,
    hasFemaleAudio,
    hasAudio: hasMaleAudio || hasFemaleAudio,
  };
}

/**
 * Lấy mốc latestPublishAt cao nhất của bộ truyện (ưu tiên từ root doc hoặc quét chapters sẵn có, 0 Reads).
 */
export function getNovelLatestPublishAt(
  novel?: Partial<Novel> | null,
  extraChapters?: Array<Partial<Chapter>> | null
): number {
  let maxTs =
    typeof novel?.latestPublishAt === 'number' && Number.isFinite(novel.latestPublishAt)
      ? novel.latestPublishAt
      : 0;
  const scan = (list?: Array<Partial<Chapter>> | null) => {
    if (!Array.isArray(list)) return;
    for (const ch of list) {
      const pubAt = getChapterPublishAt(ch);
      if (typeof pubAt === 'number' && pubAt > maxTs) {
        maxTs = pubAt;
      }
    }
  };
  scan(novel?.chapters);
  scan(extraChapters);
  return maxTs;
}

/**
 * Lấy thống kê trạng thái MP3 của 1 truyện từ root metadata (0 Firestore Reads).
 */
export function getNovelMp3Counts(novel?: Partial<Novel> | null): {
  totalChapters: number;
  namMinhCount: number;
  hangNgaCount: number;
} {
  const chaps = Array.isArray(novel?.chapters) ? novel.chapters : [];
  const totalChapters = Math.max(Number(novel?.totalChapters || 0), chaps.length);

  let namMinhCount = 0;
  if (typeof novel?.mp3NamMinhCount === 'number' && Number.isFinite(novel.mp3NamMinhCount)) {
    namMinhCount = Math.max(0, novel.mp3NamMinhCount);
  } else if (chaps.length > 0) {
    namMinhCount = computeChapterAudioCounts(chaps).mp3NamMinhCount;
  }

  let hangNgaCount = 0;
  if (typeof novel?.mp3HangNgaCount === 'number' && Number.isFinite(novel.mp3HangNgaCount)) {
    hangNgaCount = Math.max(0, novel.mp3HangNgaCount);
  } else if (chaps.length > 0) {
    hangNgaCount = computeChapterAudioCounts(chaps).mp3HangNgaCount;
  }

  return {
    totalChapters,
    namMinhCount,
    hangNgaCount,
  };
}
