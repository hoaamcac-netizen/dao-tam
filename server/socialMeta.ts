/**
 * Server-side Social Preview & SEO Metadata Resolver (OpenGraph / Zalo / Facebook / Messenger / Twitter)
 * - Trả đúng ảnh bìa, tiêu đề, mô tả và URL chuẩn cho:
 *   1. Trang chủ (/)
 *   2. Trang bộ truyện (/truyen/:slugOrId)
 *   3. Trang chương truyện (/truyen/:slugOrId/chuong-:num hoặc /truyen/:slugOrId/chuong/:chap)
 * - Có RAM TTL cache (10 phút) + negative cache (2 phút) + in-flight deduplication để tránh lặp vô hạn
 *   và giảm tối đa lượt đọc Firestore khi Facebook/Zalo/Messenger crawl liên tục.
 * - Tất cả chuỗi động đều được escape HTML attribute & JSON-LD an toàn, kiểm tra chặt giao thức URL ảnh.
 */

import {
  Firestore,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  where,
} from 'firebase/firestore';

export interface SocialMetaPayload {
  title: string;
  description: string;
  image: string;
  imageAlt: string;
  url: string;
  type: 'website' | 'article';
  siteName: string;
  schemaType: 'WebSite' | 'Book' | 'Article';
  authorName?: string;
}

interface CachedNovelMeta {
  id: string;
  slug: string;
  title: string;
  author: string;
  editor: string;
  description: string;
  coverImage: string;
  status: string;
  totalChapters: number;
  isHidden: boolean;
  chapterTitleByNum: Map<number, string>;
  chapterTitleBySlug: Map<string, { number: number; title: string }>;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const SITE_NAME = 'Đạo Tâm';
const DEFAULT_TITLE = 'Đạo Tâm - Nền Tảng Đọc Truyện Chữ & Audio';
const DEFAULT_DESCRIPTION =
  'Đạo Tâm - Nền tảng đọc truyện chữ và audio tự động với Dark/Light mode, mục lục chi tiết, quy chuẩn VIP tự động và đồng bộ tiến trình đọc theo tài khoản.';

const POSITIVE_TTL_MS = 10 * 60 * 1000; // 10 phút
const NEGATIVE_TTL_MS = 2 * 60 * 1000; // 2 phút
const MAX_NOVEL_CACHE = 200;
const MAX_CHAPTER_CACHE = 500;
const FIRESTORE_META_TIMEOUT_MS = 3500;

const novelMetaCache = new Map<string, CacheEntry<CachedNovelMeta | null>>();
const chapterMetaCache = new Map<string, CacheEntry<string | null>>();
const inFlightNovelLookups = new Map<string, Promise<CachedNovelMeta | null>>();
const inFlightChapterLookups = new Map<string, Promise<string | null>>();

function setBoundedCache<T>(
  cache: Map<string, CacheEntry<T>>,
  key: string,
  value: T,
  ttlMs: number,
  maxSize: number
) {
  if (cache.has(key)) {
    cache.delete(key);
  }
  cache.set(key, { value, expiresAt: Date.now() + ttlMs });
  while (cache.size > maxSize) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) {
      cache.delete(oldestKey);
    } else {
      break;
    }
  }
}

function getBoundedCache<T>(cache: Map<string, CacheEntry<T>>, key: string): { hit: boolean; value: T | null } {
  const entry = cache.get(key);
  if (!entry) return { hit: false, value: null };
  if (Date.now() > entry.expiresAt) {
    cache.delete(key);
    return { hit: false, value: null };
  }
  return { hit: true, value: entry.value };
}

export function escapeHtmlAttr(raw: string): string {
  return String(raw || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .trim();
}

function safeJsonLdStringify(obj: Record<string, unknown>): string {
  return JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function stripHtmlAndTruncate(raw: string, maxLen = 170): string {
  const clean = String(raw || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;|&gt;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return '';
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1).trimEnd()}…`;
}

export function resolveRequestOrigin(headers: Record<string, string | string[] | undefined>): string {
  const rawProto = Array.isArray(headers['x-forwarded-proto'])
    ? headers['x-forwarded-proto'][0]
    : headers['x-forwarded-proto'];
  const rawHost = Array.isArray(headers['x-forwarded-host'])
    ? headers['x-forwarded-host'][0]
    : headers['x-forwarded-host'] ||
      (Array.isArray(headers.host) ? headers.host[0] : headers.host);

  const proto = String(rawProto || 'https').split(',')[0].trim().toLowerCase() === 'http' ? 'http' : 'https';
  const host = String(rawHost || '').split(',')[0].trim();

  if (host && /^[a-z0-9.-]+(:\d{1,5})?$/i.test(host)) {
    const isLocal = host.startsWith('localhost') || host.startsWith('127.0.0.1');
    return `${isLocal ? proto : 'https'}://${host}`;
  }

  const envUrl = String(process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (envUrl && /^https?:\/\/[a-z0-9.-]+(:\d{1,5})?$/i.test(envUrl)) {
    return envUrl;
  }

  return 'https://daotam.vn';
}

function resolveSafeAbsoluteImageUrl(rawImage: string | undefined, origin: string): string {
  const fallback = `${origin}/logo.png`;
  const trimmed = String(rawImage || '').trim();
  if (!trimmed) return fallback;

  if (trimmed.startsWith('//')) {
    return resolveSafeAbsoluteImageUrl(`https:${trimmed}`, origin);
  }
  if (trimmed.startsWith('/')) {
    if (/[\r\n"<>]/.test(trimmed)) return fallback;
    return `${origin}${trimmed}`;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return fallback;
    }
    return parsed.toString();
  } catch {
    return fallback;
  }
}

function normalizeRoutePathname(rawPath: string): string {
  const withoutQuery = String(rawPath || '/').split('?')[0].split('#')[0];
  if (!withoutQuery || withoutQuery === '/') return '/';
  const cleaned = withoutQuery.replace(/[\r\n]/g, '').replace(/\/+$/, '');
  return cleaned.startsWith('/') ? cleaned : `/${cleaned}`;
}

function safeDecodeSegment(seg: string): string {
  try {
    return decodeURIComponent(seg).trim();
  } catch {
    return String(seg || '').trim();
  }
}

function normalizeStoryIdSimple(rawId: string): string {
  return String(rawId || '').trim().replace(/^story-/i, '');
}

type ParsedShareRoute =
  | { kind: 'home' }
  | { kind: 'novel'; slugOrId: string }
  | { kind: 'chapter'; slugOrId: string; chapParam: string };

const MANAGEMENT_SUBPATHS = new Set([
  'danh-sach-chuong',
  'dang-nhieu-chuong',
  'dang-chuong',
  'chinh-sua',
]);

function parseShareRoute(pathname: string): ParsedShareRoute {
  if (!pathname || pathname === '/') {
    return { kind: 'home' };
  }

  // Bỏ qua các trang quản trị/chỉnh sửa nội bộ của tác giả
  if (
    /^\/truyen\/[^/]+\/(danh-sach-chuong|dang-nhieu-chuong|dang-chuong|chinh-sua)$/i.test(pathname) ||
    /^\/truyen\/[^/]+\/chuong\/[^/]+\/chinh-sua$/i.test(pathname)
  ) {
    return { kind: 'home' };
  }

  // Trang nghe YouTube của bộ truyện: /truyen/:slugOrId/youtube -> hiện bìa & thông tin bộ truyện
  const ytMatch = pathname.match(/^\/truyen\/([^/]+)\/youtube$/i);
  if (ytMatch) {
    return { kind: 'novel', slugOrId: safeDecodeSegment(ytMatch[1]) };
  }

  // Trang đọc chương: /truyen/:slugOrId/chuong/:chapParam
  const chapSlashMatch = pathname.match(/^\/truyen\/([^/]+)\/chuong\/([^/]+)$/i);
  if (chapSlashMatch) {
    return {
      kind: 'chapter',
      slugOrId: safeDecodeSegment(chapSlashMatch[1]),
      chapParam: safeDecodeSegment(chapSlashMatch[2]),
    };
  }

  // Trang đọc chương: /truyen/:slugOrId/chuong-:num hoặc /truyen/:slugOrId/:chapSlug
  const chapDirectMatch = pathname.match(/^\/truyen\/([^/]+)\/([^/]+)$/i);
  if (chapDirectMatch) {
    const sub = safeDecodeSegment(chapDirectMatch[2]);
    if (!MANAGEMENT_SUBPATHS.has(sub.toLowerCase())) {
      return {
        kind: 'chapter',
        slugOrId: safeDecodeSegment(chapDirectMatch[1]),
        chapParam: sub,
      };
    }
  }

  // Trang chi tiết bộ truyện: /truyen/:slugOrId
  const novelMatch = pathname.match(/^\/truyen\/([^/]+)$/i);
  if (novelMatch) {
    return { kind: 'novel', slugOrId: safeDecodeSegment(novelMatch[1]) };
  }

  return { kind: 'home' };
}

function mapDocToCachedNovelMeta(docId: string, data: Record<string, any>): CachedNovelMeta {
  const chapterTitleByNum = new Map<number, string>();
  const chapterTitleBySlug = new Map<string, { number: number; title: string }>();

  const rawChapters = Array.isArray(data.chapters) ? data.chapters : [];
  for (const ch of rawChapters) {
    if (!ch || typeof ch !== 'object') continue;
    if (ch.isHidden === true) continue;
    const num = Number(ch.number);
    const title = typeof ch.title === 'string' ? ch.title.trim() : '';
    const slug = typeof ch.slug === 'string' ? ch.slug.trim().toLowerCase() : '';
    const id = typeof ch.id === 'string' ? ch.id.trim().toLowerCase() : '';
    if (Number.isFinite(num) && num > 0) {
      chapterTitleByNum.set(num, title || `Chương ${num}`);
    }
    if (slug) {
      chapterTitleBySlug.set(slug, { number: Number.isFinite(num) ? num : 0, title });
    }
    if (id) {
      chapterTitleBySlug.set(id, { number: Number.isFinite(num) ? num : 0, title });
    }
  }

  const isHidden = Boolean(data.isHidden === true || data.publishStatus === 'hidden');

  return {
    id: docId,
    slug: typeof data.slug === 'string' && data.slug.trim() ? data.slug.trim() : docId,
    title: typeof data.title === 'string' ? data.title.trim() : '',
    author: typeof data.author === 'string' ? data.author.trim() : '',
    editor: typeof data.editor === 'string' ? data.editor.trim() : '',
    description: typeof data.description === 'string' ? data.description.trim() : '',
    coverImage: typeof data.coverImage === 'string' ? data.coverImage.trim() : '',
    status: typeof data.status === 'string' ? data.status.trim() : '',
    totalChapters: Number(data.totalChapters || rawChapters.length || 0),
    isHidden,
    chapterTitleByNum,
    chapterTitleBySlug,
  };
}

function withTimeout<T>(promise: Promise<T>, ms: number, fallbackValue: T): Promise<T> {
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(fallbackValue);
      }
    }, ms);
    promise
      .then((val) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(val);
        }
      })
      .catch(() => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(fallbackValue);
        }
      });
  });
}

async function fetchNovelMetaCached(db: Firestore, slugOrId: string): Promise<CachedNovelMeta | null> {
  const cleanKey = String(slugOrId || '').trim();
  if (!cleanKey) return null;

  const stripped = normalizeStoryIdSimple(cleanKey);
  const candidates = Array.from(
    new Set([cleanKey, cleanKey.toLowerCase(), stripped, stripped.toLowerCase()].filter(Boolean))
  );

  for (const key of candidates) {
    const cached = getBoundedCache(novelMetaCache, key);
    if (cached.hit) return cached.value;
  }

  const dedupeKey = cleanKey.toLowerCase();
  const existingFlight = inFlightNovelLookups.get(dedupeKey);
  if (existingFlight) {
    return existingFlight;
  }

  const lookupPromise = (async (): Promise<CachedNovelMeta | null> => {
    try {
      const novelsCol = collection(db, 'novels');
      const tryByDocIdFirst = /^story-/i.test(cleanKey) || /^[a-z0-9_-]{18,}$/i.test(cleanKey);

      const lookupBySlug = async (): Promise<CachedNovelMeta | null> => {
        for (const cand of candidates.slice(0, 2)) {
          const snap = await getDocs(query(novelsCol, where('slug', '==', cand), limit(1)));
          if (!snap.empty) {
            const d = snap.docs[0];
            return mapDocToCachedNovelMeta(d.id, d.data() as Record<string, any>);
          }
        }
        return null;
      };

      const lookupById = async (): Promise<CachedNovelMeta | null> => {
        for (const cand of candidates.slice(0, 2)) {
          const d = await getDoc(doc(db, 'novels', cand));
          if (d.exists()) {
            return mapDocToCachedNovelMeta(d.id, d.data() as Record<string, any>);
          }
        }
        return null;
      };

      let found: CachedNovelMeta | null = tryByDocIdFirst
        ? (await lookupById()) || (await lookupBySlug())
        : (await lookupBySlug()) || (await lookupById());

      if (!found) {
        // Fallback tối giản trên collection stories nếu là truyện cũ
        const storiesCol = collection(db, 'stories');
        const snapStory = await getDocs(query(storiesCol, where('slug', '==', candidates[0]), limit(1)));
        if (!snapStory.empty) {
          const d = snapStory.docs[0];
          found = mapDocToCachedNovelMeta(d.id, d.data() as Record<string, any>);
        } else {
          const dStory = await getDoc(doc(db, 'stories', candidates[0]));
          if (dStory.exists()) {
            found = mapDocToCachedNovelMeta(dStory.id, dStory.data() as Record<string, any>);
          }
        }
      }

      if (found) {
        const allKeys = Array.from(
          new Set([
            ...candidates,
            found.id,
            found.id.toLowerCase(),
            found.slug,
            found.slug.toLowerCase(),
          ].filter(Boolean))
        );
        for (const k of allKeys) {
          setBoundedCache(novelMetaCache, k, found, POSITIVE_TTL_MS, MAX_NOVEL_CACHE);
        }
      } else {
        setBoundedCache(novelMetaCache, dedupeKey, null, NEGATIVE_TTL_MS, MAX_NOVEL_CACHE);
      }

      return found;
    } catch {
      return null;
    } finally {
      inFlightNovelLookups.delete(dedupeKey);
    }
  })();

  inFlightNovelLookups.set(dedupeKey, lookupPromise);
  return withTimeout(lookupPromise, FIRESTORE_META_TIMEOUT_MS, null);
}

async function fetchChapterTitleCached(
  db: Firestore,
  novel: CachedNovelMeta,
  chapParam: string
): Promise<{ chapNum: number; chapTitle: string }> {
  const cleanParam = String(chapParam || '').trim();
  const cleanLower = cleanParam.toLowerCase();
  const numMatch = cleanParam.match(/(\d+)/);
  const parsedNum = numMatch ? parseInt(numMatch[1], 10) : 0;

  // 1. Ưu tiên đọc từ mục lục đã có sẵn trong novel doc (0 lượt đọc Firestore thêm!)
  const bySlug = novel.chapterTitleBySlug.get(cleanLower);
  if (bySlug) {
    return { chapNum: bySlug.number || parsedNum, chapTitle: bySlug.title };
  }
  if (parsedNum > 0 && novel.chapterTitleByNum.has(parsedNum)) {
    return { chapNum: parsedNum, chapTitle: novel.chapterTitleByNum.get(parsedNum) || '' };
  }

  if (parsedNum <= 0) {
    return { chapNum: 0, chapTitle: '' };
  }

  // 2. Fallback: 1 getDoc duy nhất vào novels/{novelId}/chapters/{chapNum} (có RAM cache 10 phút)
  const cacheKey = `${novel.id}::${parsedNum}`;
  const cached = getBoundedCache(chapterMetaCache, cacheKey);
  if (cached.hit) {
    return { chapNum: parsedNum, chapTitle: cached.value || '' };
  }

  const existingFlight = inFlightChapterLookups.get(cacheKey);
  if (existingFlight) {
    const title = await existingFlight;
    return { chapNum: parsedNum, chapTitle: title || '' };
  }

  const chapPromise = (async (): Promise<string | null> => {
    try {
      const chapSnap = await getDoc(doc(db, 'novels', novel.id, 'chapters', String(parsedNum)));
      if (!chapSnap.exists()) {
        setBoundedCache(chapterMetaCache, cacheKey, null, NEGATIVE_TTL_MS, MAX_CHAPTER_CACHE);
        return null;
      }
      const d = chapSnap.data() as Record<string, any>;
      if (d?.isHidden === true) {
        setBoundedCache(chapterMetaCache, cacheKey, null, NEGATIVE_TTL_MS, MAX_CHAPTER_CACHE);
        return null;
      }
      const title = typeof d?.title === 'string' ? d.title.trim() : '';
      setBoundedCache(chapterMetaCache, cacheKey, title || null, POSITIVE_TTL_MS, MAX_CHAPTER_CACHE);
      return title || null;
    } catch {
      return null;
    } finally {
      inFlightChapterLookups.delete(cacheKey);
    }
  })();

  inFlightChapterLookups.set(cacheKey, chapPromise);
  const resolvedTitle = await withTimeout(chapPromise, FIRESTORE_META_TIMEOUT_MS, null);
  return { chapNum: parsedNum, chapTitle: resolvedTitle || '' };
}

function formatChapterDisplayTitle(chapNum: number, chapTitle: string): string {
  const cleanTitle = String(chapTitle || '').trim();
  if (cleanTitle) {
    if (/^chương\s+\d+/i.test(cleanTitle)) {
      return cleanTitle;
    }
    return chapNum > 0 ? `Chương ${chapNum}: ${cleanTitle}` : cleanTitle;
  }
  return chapNum > 0 ? `Chương ${chapNum}` : 'Đọc Chương';
}

export async function resolveSocialMetaForRequest(
  db: Firestore,
  rawPathname: string,
  origin: string
): Promise<SocialMetaPayload> {
  const cleanPath = normalizeRoutePathname(rawPathname);
  const fullUrl = cleanPath === '/' ? `${origin}/` : `${origin}${cleanPath}`;
  const defaultMeta: SocialMetaPayload = {
    title: DEFAULT_TITLE,
    description: DEFAULT_DESCRIPTION,
    image: `${origin}/logo.png`,
    imageAlt: 'Logo Đạo Tâm',
    url: fullUrl,
    type: 'website',
    siteName: SITE_NAME,
    schemaType: 'WebSite',
  };

  const route = parseShareRoute(cleanPath);
  if (route.kind === 'home') {
    return defaultMeta;
  }

  const novel = await fetchNovelMetaCached(db, route.slugOrId);
  if (!novel || !novel.title || novel.isHidden) {
    return defaultMeta;
  }

  const coverUrl = resolveSafeAbsoluteImageUrl(novel.coverImage, origin);
  const shortDesc = stripHtmlAndTruncate(novel.description, 155);
  const authorLabel = novel.author || novel.editor || '';

  if (route.kind === 'novel') {
    const novelDescParts: string[] = [];
    if (authorLabel) novelDescParts.push(`Tác giả: ${authorLabel}`);
    if (novel.status) novelDescParts.push(novel.status);
    if (novel.totalChapters > 0) novelDescParts.push(`${novel.totalChapters} chương`);
    const metaPrefix = novelDescParts.length > 0 ? `${novelDescParts.join(' • ')}. ` : '';
    const description =
      shortDesc
        ? stripHtmlAndTruncate(`${metaPrefix}${shortDesc}`, 180)
        : `Đọc truyện chữ & nghe Audio "${novel.title}"${authorLabel ? ` của ${authorLabel}` : ''} tại Đạo Tâm.`;

    return {
      title: `${novel.title} | ${SITE_NAME}`,
      description,
      image: coverUrl,
      imageAlt: `Ảnh bìa truyện ${novel.title}`,
      url: fullUrl,
      type: 'article',
      siteName: SITE_NAME,
      schemaType: 'Book',
      authorName: authorLabel || undefined,
    };
  }

  // route.kind === 'chapter'
  const { chapNum, chapTitle } = await fetchChapterTitleCached(db, novel, route.chapParam);
  const chapterLabel = formatChapterDisplayTitle(chapNum, chapTitle);
  const chapterTitle = `${chapterLabel} - ${novel.title} | ${SITE_NAME}`;
  const chapterDescription = shortDesc
    ? stripHtmlAndTruncate(
        `Đọc ${chapterLabel} bộ truyện "${novel.title}"${authorLabel ? ` (${authorLabel})` : ''} tại Đạo Tâm. ${shortDesc}`,
        180
      )
    : `Đọc ${chapterLabel} của bộ truyện "${novel.title}"${authorLabel ? ` (${authorLabel})` : ''} tại Đạo Tâm.`;

  return {
    title: chapterTitle,
    description: chapterDescription,
    image: coverUrl,
    imageAlt: `${chapterLabel} - ${novel.title}`,
    url: fullUrl,
    type: 'article',
    siteName: SITE_NAME,
    schemaType: 'Article',
    authorName: authorLabel || undefined,
  };
}

export function buildSocialMetaBlockHtml(meta: SocialMetaPayload): string {
  const safeTitle = escapeHtmlAttr(meta.title);
  const safeDesc = escapeHtmlAttr(meta.description);
  const safeImage = escapeHtmlAttr(meta.image);
  const safeImageAlt = escapeHtmlAttr(meta.imageAlt);
  const safeUrl = escapeHtmlAttr(meta.url);
  const safeSiteName = escapeHtmlAttr(meta.siteName);
  const safeType = meta.type === 'article' ? 'article' : 'website';
  const isHttpsImage = /^https:\/\//i.test(meta.image);

  const jsonLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': meta.schemaType,
    name: meta.title,
    url: meta.url,
    image: meta.image,
    description: meta.description,
  };
  if (meta.authorName) {
    jsonLd.author = { '@type': 'Person', name: meta.authorName };
  }
  if (meta.schemaType === 'WebSite') {
    jsonLd.alternateName = DEFAULT_TITLE;
  }

  const lines = [
    `<title>${safeTitle}</title>`,
    `<meta name="description" content="${safeDesc}" />`,
    `<link rel="canonical" href="${safeUrl}" />`,
    `<link rel="image_src" href="${safeImage}" />`,
    `<meta property="og:site_name" content="${safeSiteName}" />`,
    `<meta property="og:locale" content="vi_VN" />`,
    `<meta property="og:type" content="${safeType}" />`,
    `<meta property="og:url" content="${safeUrl}" />`,
    `<meta property="og:title" content="${safeTitle}" />`,
    `<meta property="og:description" content="${safeDesc}" />`,
    `<meta property="og:image" content="${safeImage}" />`,
    ...(isHttpsImage ? [`<meta property="og:image:secure_url" content="${safeImage}" />`] : []),
    `<meta property="og:image:alt" content="${safeImageAlt}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:url" content="${safeUrl}" />`,
    `<meta name="twitter:title" content="${safeTitle}" />`,
    `<meta name="twitter:description" content="${safeDesc}" />`,
    `<meta name="twitter:image" content="${safeImage}" />`,
    `<script type="application/ld+json">${safeJsonLdStringify(jsonLd)}</script>`,
  ];

  return `<!-- DAOTAM_SEO_META_START -->\n    ${lines.join('\n    ')}\n    <!-- DAOTAM_SEO_META_END -->`;
}

export function injectSocialMetaIntoHtml(templateHtml: string, meta: SocialMetaPayload): string {
  const replacementBlock = buildSocialMetaBlockHtml(meta);
  const markerRegex = /<!--\s*DAOTAM_SEO_META_START\s*-->[\s\S]*?<!--\s*DAOTAM_SEO_META_END\s*-->/i;
  if (markerRegex.test(templateHtml)) {
    return templateHtml.replace(markerRegex, () => replacementBlock);
  }
  // Fallback nếu template không có marker
  let html = templateHtml.replace(/<title>[\s\S]*?<\/title>/i, '');
  return html.replace(/<\/head>/i, () => `    ${replacementBlock}\n  </head>`);
}

export function buildCrawlerPreviewHtml(meta: SocialMetaPayload): string {
  const safeTitle = escapeHtmlAttr(meta.title);
  const safeDesc = escapeHtmlAttr(meta.description);
  const safeUrl = escapeHtmlAttr(meta.url);
  return `<!doctype html>
<html lang="vi">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    ${buildSocialMetaBlockHtml(meta)}
  </head>
  <body>
    <main>
      <h1>${safeTitle}</h1>
      <p>${safeDesc}</p>
      <a href="${safeUrl}">${safeUrl}</a>
    </main>
  </body>
</html>`;
}
