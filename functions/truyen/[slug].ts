import firebaseConfig from '../../firebase-applet-config.json';

interface CfRequestInit extends RequestInit {
  cf?: {
    cacheTtl?: number;
    cacheEverything?: boolean;
  };
}

interface PagesFunctionContext {
  request: Request;
  params: Record<string, string | string[]>;
  next: (input?: Request | string, init?: RequestInit) => Promise<Response>;
}

interface HtmlRewriterElement {
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  setInnerContent(content: string, options?: { html?: boolean }): void;
  append(content: string, options?: { html?: boolean }): void;
  remove(): void;
}

interface HtmlRewriterInstance {
  on(
    selector: string,
    handlers: {
      element?: (element: HtmlRewriterElement) => void | Promise<void>;
    }
  ): HtmlRewriterInstance;
  transform(response: Response): Response;
}

type HtmlRewriterConstructor = new () => HtmlRewriterInstance;

interface FirestoreStringValue {
  stringValue?: string;
}

interface FirestoreRestDocument {
  name?: string;
  fields?: Record<string, FirestoreStringValue | undefined>;
}

interface NovelMeta {
  title: string;
  description: string;
  coverImage: string;
  author: string;
}

const SOCIAL_BOT_UA_REGEX =
  /facebookexternalhit|facebot|zalo|telegrambot|twitterbot|discordbot|whatsapp|pinterest|slackbot/i;

const FIRESTORE_TIMEOUT_MS = 3500;
const MAX_DESCRIPTION_LENGTH = 150;

function extractNovelIdFromSlug(rawSlug: string): { novelId: string; decodedSlug: string } {
  let decodedSlug = rawSlug;
  try {
    decodedSlug = decodeURIComponent(rawSlug);
  } catch {
    decodedSlug = rawSlug;
  }
  const cleaned = decodedSlug.trim().replace(/\/+$/, '');
  if (!cleaned) {
    return { novelId: '', decodedSlug: '' };
  }

  // Khớp chuẩn slug dạng "<ten-truyen>-novel-<timestamp>" hoặc "novel-<timestamp>"
  const novelIdMatch = cleaned.match(/(?:^|-)(novel-[a-zA-Z0-9_-]+)$/i);
  if (novelIdMatch && novelIdMatch[1]) {
    return { novelId: novelIdMatch[1], decodedSlug: cleaned };
  }

  // Fallback nếu slug có tiền tố story- cũ hoặc chính là ID document
  const withoutStoryPrefix = cleaned.replace(/^(story-)+/i, '');
  return { novelId: withoutStoryPrefix || cleaned, decodedSlug: cleaned };
}

function getStringField(
  fields: Record<string, FirestoreStringValue | undefined> | undefined,
  keys: string[]
): string {
  if (!fields) return '';
  for (const key of keys) {
    const val = fields[key]?.stringValue;
    if (typeof val === 'string' && val.trim()) {
      return val.trim();
    }
  }
  return '';
}

function cleanAndTruncateDescription(rawDesc: string, title: string, author: string): string {
  const plain = rawDesc
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();

  const source =
    plain ||
    `Đọc truyện ${title}${author ? ` - Tác giả: ${author}` : ''} bản chữ & audio tại Đạo Tâm.`;

  if (source.length <= MAX_DESCRIPTION_LENGTH) {
    return source;
  }

  const sliced = source.slice(0, MAX_DESCRIPTION_LENGTH - 3).trimEnd();
  const lastSpace = sliced.lastIndexOf(' ');
  const cleanCut = lastSpace > Math.floor((MAX_DESCRIPTION_LENGTH - 3) * 0.6)
    ? sliced.slice(0, lastSpace).trimEnd()
    : sliced;

  return `${cleanCut}...`;
}

function resolveCoverImageUrl(rawCover: string, origin: string): string {
  const trimmed = rawCover.trim();
  if (!trimmed || /^data:/i.test(trimmed)) {
    return `${origin}/logo.png`;
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  if (trimmed.startsWith('//')) {
    return `https:${trimmed}`;
  }
  if (trimmed.startsWith('/')) {
    return `${origin}${trimmed}`;
  }
  return `${origin}/${trimmed}`;
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

async function fetchFirestoreDocumentRest(
  collectionName: 'novels' | 'stories',
  docId: string
): Promise<FirestoreRestDocument | null> {
  const projectId = String((firebaseConfig as { projectId?: string }).projectId || '').trim();
  const rawDbId = String(
    (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId || ''
  ).trim();
  const databaseId = rawDbId && rawDbId !== '(default)' ? rawDbId : '(default)';

  if (!projectId || !docId) return null;

  const maskParams = [
    'mask.fieldPaths=title',
    'mask.fieldPaths=name',
    'mask.fieldPaths=description',
    'mask.fieldPaths=coverImage',
    'mask.fieldPaths=thumbnail',
    'mask.fieldPaths=image',
    'mask.fieldPaths=author',
  ].join('&');

  const endpoint = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(databaseId)}/documents/${collectionName}/${encodeURIComponent(
    docId
  )}?${maskParams}`;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), FIRESTORE_TIMEOUT_MS);

  try {
    const requestInit: CfRequestInit = {
      method: 'GET',
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
      },
      cf: {
        cacheTtl: 3600,
        cacheEverything: true,
      },
    };

    const res = await fetch(endpoint, requestInit);
    if (!res.ok) {
      return null;
    }

    const json = (await res.json()) as FirestoreRestDocument;
    if (!json || !json.fields) {
      return null;
    }
    return json;
  } catch {
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
}

async function fetchNovelMetaForBot(rawSlug: string, origin: string): Promise<NovelMeta | null> {
  const { novelId, decodedSlug } = extractNovelIdFromSlug(rawSlug);
  if (!novelId) return null;

  let doc = await fetchFirestoreDocumentRest('novels', novelId);
  if (!doc) {
    doc = await fetchFirestoreDocumentRest('stories', novelId);
  }
  if (!doc && decodedSlug && decodedSlug !== novelId) {
    doc = await fetchFirestoreDocumentRest('novels', decodedSlug);
  }

  if (!doc?.fields) return null;

  const title = getStringField(doc.fields, ['title', 'name']);
  if (!title) return null;

  const author = getStringField(doc.fields, ['author']);
  const rawDescription = getStringField(doc.fields, ['description']);
  const rawCover = getStringField(doc.fields, ['coverImage', 'thumbnail', 'image']);

  return {
    title,
    author,
    description: cleanAndTruncateDescription(rawDescription, title, author),
    coverImage: resolveCoverImageUrl(rawCover, origin),
  };
}

export async function onRequestGet(context: PagesFunctionContext): Promise<Response> {
  const userAgent = context.request.headers.get('user-agent') || '';
  // Độc giả bình thường: trả về SPA gốc ngay lập tức (0 lượt đọc Firestore)
  if (!SOCIAL_BOT_UA_REGEX.test(userAgent)) {
    return context.next();
  }

  const rawSlugParam = context.params?.slug;
  const rawSlug = Array.isArray(rawSlugParam) ? rawSlugParam[0] || '' : rawSlugParam || '';
  if (!rawSlug) {
    return context.next();
  }

  let baseResponse: Response | null = null;

  try {
    const reqUrl = new URL(context.request.url);
    const novelMeta = await fetchNovelMetaForBot(rawSlug, reqUrl.origin);
    if (!novelMeta) {
      return context.next();
    }

    baseResponse = await context.next();
    const contentType = (baseResponse.headers.get('content-type') || '').toLowerCase();
    if (!baseResponse.ok || !contentType.includes('text/html')) {
      return baseResponse;
    }

    const RewriterCtor = (
      globalThis as unknown as { HTMLRewriter?: HtmlRewriterConstructor }
    ).HTMLRewriter;

    if (!RewriterCtor) {
      return baseResponse;
    }

    const pageTitle = `${novelMeta.title} - Đạo Tâm`;

    const rewritten = new RewriterCtor()
      .on('title', {
        element(el) {
          el.setInnerContent(pageTitle);
        },
      })
      .on('meta[name="description"]', {
        element(el) {
          el.setAttribute('content', novelMeta.description);
        },
      })
      .on('meta[property="og:title"]', {
        element(el) {
          el.setAttribute('content', novelMeta.title);
        },
      })
      .on('meta[property="og:description"]', {
        element(el) {
          el.setAttribute('content', novelMeta.description);
        },
      })
      .on('meta[property="og:image"]', {
        element(el) {
          el.setAttribute('content', novelMeta.coverImage);
        },
      })
      .on('meta[property="og:image:alt"]', {
        element(el) {
          el.setAttribute('content', novelMeta.title);
        },
      })
      .on('meta[property="og:url"]', {
        element(el) {
          el.remove();
        },
      })
      .on('meta[name="twitter:title"]', {
        element(el) {
          el.setAttribute('content', novelMeta.title);
        },
      })
      .on('meta[name="twitter:description"]', {
        element(el) {
          el.setAttribute('content', novelMeta.description);
        },
      })
      .on('meta[name="twitter:image"]', {
        element(el) {
          el.setAttribute('content', novelMeta.coverImage);
        },
      })
      .on('head', {
        element(el) {
          el.append(`<meta property="og:url" content="${escapeHtmlAttr(reqUrl.href)}" />`, {
            html: true,
          });
        },
      })
      .transform(baseResponse);

    const headers = new Headers(rewritten.headers);
    headers.set('Vary', 'User-Agent');
    headers.set('Cache-Control', 'no-store');

    return new Response(rewritten.body, {
      status: rewritten.status,
      statusText: rewritten.statusText,
      headers,
    });
  } catch {
    return baseResponse ?? context.next();
  }
}
