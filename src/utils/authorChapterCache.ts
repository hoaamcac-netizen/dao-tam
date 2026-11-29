import { Chapter } from '../types';
import { filterOutDummyChapters } from './rulesAndVoices';
import { safeGetItem, safeSetItem } from './safeStorage';

const AUTHOR_CHAPTER_CACHE_PREFIX = 'daotam_author_chapters_cache_v1_';
const AUTHOR_CHAPTER_CACHE_TTL_MS = 15 * 60 * 1000; // 15 phút

interface AuthorChaptersCacheEntry {
  chapters: Chapter[];
  cachedAt: number;
}

const memoryAuthorChaptersCache = new Map<string, AuthorChaptersCacheEntry>();

function stripForCache(chapters: Chapter[]): Chapter[] {
  return filterOutDummyChapters(Array.isArray(chapters) ? chapters : [])
    .map((ch) => ({
      ...ch,
      number: Number(ch.number) || 0,
      content: '', // Không lưu nội dung văn bản lớn vào cache danh sách
    }))
    .sort((a, b) => Number(a.number) - Number(b.number));
}

export function readAuthorChaptersCache(novelId: string): Chapter[] | null {
  if (!novelId) return null;
  const now = Date.now();

  const mem = memoryAuthorChaptersCache.get(novelId);
  if (mem && now - mem.cachedAt <= AUTHOR_CHAPTER_CACHE_TTL_MS && mem.chapters.length > 0) {
    return mem.chapters;
  }

  try {
    const raw = safeGetItem(`${AUTHOR_CHAPTER_CACHE_PREFIX}${novelId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthorChaptersCacheEntry;
    if (
      parsed &&
      Array.isArray(parsed.chapters) &&
      parsed.chapters.length > 0 &&
      typeof parsed.cachedAt === 'number' &&
      now - parsed.cachedAt <= AUTHOR_CHAPTER_CACHE_TTL_MS
    ) {
      const cleaned = stripForCache(parsed.chapters);
      memoryAuthorChaptersCache.set(novelId, { chapters: cleaned, cachedAt: parsed.cachedAt });
      return cleaned;
    }
  } catch {
    // Bỏ qua lỗi parse cache
  }

  return null;
}

export function writeAuthorChaptersCache(novelId: string, chapters: Chapter[]): void {
  if (!novelId) return;
  const cleaned = stripForCache(chapters);
  const entry: AuthorChaptersCacheEntry = {
    chapters: cleaned,
    cachedAt: Date.now(),
  };
  memoryAuthorChaptersCache.set(novelId, entry);
  try {
    safeSetItem(`${AUTHOR_CHAPTER_CACHE_PREFIX}${novelId}`, JSON.stringify(entry));
  } catch {
    // Bỏ qua nếu đầy localStorage
  }
}
