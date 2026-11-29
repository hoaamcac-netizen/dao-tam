const YOUTUBE_VIDEO_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;

export interface YouTubeExtractResult {
  videoId: string | null;
  error?: string;
}

/**
 * Trích xuất chính xác Video ID (11 ký tự) từ mọi định dạng link chia sẻ YouTube:
 * - https://youtu.be/VIDEO_ID
 * - https://www.youtube.com/watch?v=VIDEO_ID
 * - https://m.youtube.com/watch?v=VIDEO_ID
 * - https://youtube.com/shorts/VIDEO_ID
 * - https://www.youtube.com/embed/VIDEO_ID
 * - https://www.youtube-nocookie.com/embed/VIDEO_ID
 * - https://www.youtube.com/live/VIDEO_ID
 * Hoặc nhập trực tiếp Video ID 11 ký tự.
 */
export function extractYouTubeVideoId(rawInput?: string | null): YouTubeExtractResult {
  const trimmed = (rawInput || '').trim();
  if (!trimmed) {
    return { videoId: null };
  }

  if (YOUTUBE_VIDEO_ID_REGEX.test(trimmed)) {
    return { videoId: trimmed };
  }

  let candidateUrl = trimmed;
  if (!/^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(candidateUrl)) {
    if (/^(?:www\.|m\.|music\.)?(?:youtube\.com|youtube-nocookie\.com|youtu\.be)\//i.test(candidateUrl)) {
      candidateUrl = `https://${candidateUrl}`;
    } else {
      return {
        videoId: null,
        error:
          'Link YouTube không hợp lệ. Vui lòng dán đúng link dạng youtu.be/..., youtube.com/watch?v=..., youtube.com/shorts/... hoặc youtube.com/embed/...',
      };
    }
  }

  try {
    const url = new URL(candidateUrl);
    const hostname = url.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');

    if (hostname === 'youtu.be') {
      const seg = url.pathname.split('/').filter(Boolean)[0] || '';
      if (YOUTUBE_VIDEO_ID_REGEX.test(seg)) {
        return { videoId: seg };
      }
      return {
        videoId: null,
        error: 'Không tìm thấy Video ID hợp lệ trong link youtu.be/. Vui lòng kiểm tra lại.',
      };
    }

    if (
      hostname === 'youtube.com' ||
      hostname === 'music.youtube.com' ||
      hostname === 'youtube-nocookie.com'
    ) {
      const vParam = url.searchParams.get('v')?.trim() || '';
      if (YOUTUBE_VIDEO_ID_REGEX.test(vParam)) {
        return { videoId: vParam };
      }

      const pathSegments = url.pathname.split('/').filter(Boolean);
      const markerIndex = pathSegments.findIndex((seg) =>
        ['shorts', 'embed', 'live', 'v', 'e'].includes(seg.toLowerCase())
      );
      if (markerIndex >= 0 && pathSegments[markerIndex + 1]) {
        const candidateId = pathSegments[markerIndex + 1].trim();
        if (YOUTUBE_VIDEO_ID_REGEX.test(candidateId)) {
          return { videoId: candidateId };
        }
      }

      return {
        videoId: null,
        error:
          'Không trích xuất được Video ID từ link YouTube này. Hãy dùng link watch?v=..., youtu.be/..., shorts/... hoặc embed/...',
      };
    }

    return {
      videoId: null,
      error: 'Đường dẫn này không phải link YouTube hợp lệ.',
    };
  } catch {
    return {
      videoId: null,
      error:
        'Định dạng link YouTube không hợp lệ. Vui lòng dán lại link chia sẻ YouTube đầy đủ.',
    };
  }
}

export function buildYouTubeEmbedUrl(videoId: string): string {
  return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId.trim())}?rel=0&playsinline=1`;
}

export function buildYouTubeShareUrl(videoId: string): string {
  return `https://www.youtube.com/watch?v=${encodeURIComponent(videoId.trim())}`;
}

export interface YouTubeEpisodeItem {
  title: string;
  url: string;
}

export interface ResolvedYouTubeEpisode extends YouTubeEpisodeItem {
  videoId: string;
}

export interface YouTubeEpisodeDraft {
  id: string;
  title: string;
  url: string;
}

export function createEmptyYouTubeDraft(index: number): YouTubeEpisodeDraft {
  return {
    id: `yt-ep-${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${index}`,
    title: `Tập ${index}`,
    url: '',
  };
}

/**
 * Chuẩn hóa danh sách tập YouTube của truyện, giữ tương thích ngược 100% với truyện cũ
 * chỉ lưu 1 link đơn (`youtubeUrl`, `youtubeLink`, `youtubeVideoId`).
 */
export function resolveNovelYouTubeEpisodes(novel: {
  youtubeEpisodes?: Array<{ title?: string; url?: string }> | null;
  youtubeUrl?: string | null;
  youtubeLink?: string | null;
  youtubeVideoId?: string | null;
} | null | undefined): ResolvedYouTubeEpisode[] {
  if (!novel) return [];

  if (Array.isArray(novel.youtubeEpisodes) && novel.youtubeEpisodes.length > 0) {
    const resolved: ResolvedYouTubeEpisode[] = [];
    novel.youtubeEpisodes.forEach((ep) => {
      const rawUrl = typeof ep?.url === 'string' ? ep.url.trim() : '';
      if (!rawUrl) return;
      const parsed = extractYouTubeVideoId(rawUrl);
      if (!parsed.videoId) return;
      const cleanTitle =
        typeof ep?.title === 'string' && ep.title.trim()
          ? ep.title.trim()
          : `Tập ${resolved.length + 1}`;
      resolved.push({
        title: cleanTitle,
        url: /^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(rawUrl)
          ? rawUrl
          : buildYouTubeShareUrl(parsed.videoId),
        videoId: parsed.videoId,
      });
    });
    if (resolved.length > 0) return resolved;
  }

  // Tương thích ngược với truyện cũ lưu 1 link đơn lẻ (youtubeUrl / youtubeLink / youtubeVideoId)
  const legacyCandidates = [novel.youtubeUrl, novel.youtubeLink, novel.youtubeVideoId];
  for (const candidate of legacyCandidates) {
    if (typeof candidate === 'string' && candidate.trim()) {
      const raw = candidate.trim();
      const parsed = extractYouTubeVideoId(raw);
      if (parsed.videoId) {
        return [
          {
            title: 'Tập 1',
            url: /^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(raw)
              ? raw
              : buildYouTubeShareUrl(parsed.videoId),
            videoId: parsed.videoId,
          },
        ];
      }
    }
  }

  return [];
}

/**
 * Chuyển dữ liệu truyện sang danh sách dòng nhập liệu trong form Thêm / Chỉnh sửa truyện.
 */
export function novelToYouTubeEpisodeDrafts(novel: {
  youtubeEpisodes?: Array<{ title?: string; url?: string }> | null;
  youtubeUrl?: string | null;
  youtubeLink?: string | null;
  youtubeVideoId?: string | null;
} | null | undefined): YouTubeEpisodeDraft[] {
  const resolved = resolveNovelYouTubeEpisodes(novel);
  if (resolved.length > 0) {
    return resolved.map((ep, idx) => ({
      id: `yt-ep-init-${idx}-${ep.videoId}`,
      title: ep.title || `Tập ${idx + 1}`,
      url: ep.url,
    }));
  }
  return [];
}

/**
 * Tách nhiều dòng link YouTube dán nhanh thành các tập ("Tập 1", "Tập 2", ...).
 * Hỗ trợ mỗi dòng là 1 URL thuần hoặc dạng "Tên tập | URL".
 */
export function parseBatchYouTubeLinks(
  rawText: string,
  startingEpisodeNumber: number = 1
): {
  drafts: YouTubeEpisodeDraft[];
  invalidLines: string[];
} {
  const lines = (rawText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const drafts: YouTubeEpisodeDraft[] = [];
  const invalidLines: string[] = [];

  lines.forEach((line) => {
    let customTitle = '';
    let candidateUrl = line;

    const pipeIdx = line.indexOf('|');
    if (pipeIdx > 0) {
      const left = line.slice(0, pipeIdx).trim();
      const right = line.slice(pipeIdx + 1).trim();
      if (right) {
        customTitle = left;
        candidateUrl = right;
      }
    }

    const parsed = extractYouTubeVideoId(candidateUrl);
    if (!parsed.videoId) {
      invalidLines.push(line);
      return;
    }

    const epNumber = startingEpisodeNumber + drafts.length;
    drafts.push({
      id: `yt-batch-${Date.now()}-${epNumber}-${Math.random().toString(36).slice(2, 6)}`,
      title: customTitle || `Tập ${epNumber}`,
      url: /^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(candidateUrl)
        ? candidateUrl
        : buildYouTubeShareUrl(parsed.videoId),
    });
  });

  return { drafts, invalidLines };
}

/**
 * Kiểm tra hợp lệ và chuẩn hóa danh sách tập YouTube trước khi lưu vào Firestore.
 */
export function validateAndSerializeYouTubeEpisodes(drafts: YouTubeEpisodeDraft[]): {
  episodes: YouTubeEpisodeItem[];
  firstVideoId: string;
  error: string | null;
} {
  const episodes: YouTubeEpisodeItem[] = [];
  let firstVideoId = '';

  for (let i = 0; i < (drafts || []).length; i++) {
    const row = drafts[i];
    const rawUrl = (row?.url || '').trim();
    if (!rawUrl) continue;

    const parsed = extractYouTubeVideoId(rawUrl);
    if (!parsed.videoId) {
      const label = (row?.title || '').trim() || `Tập ${i + 1}`;
      return {
        episodes: [],
        firstVideoId: '',
        error: `${label}: ${parsed.error || 'Link YouTube không hợp lệ.'}`,
      };
    }

    if (!firstVideoId) {
      firstVideoId = parsed.videoId;
    }

    episodes.push({
      title: (row?.title || '').trim() || `Tập ${episodes.length + 1}`,
      url: /^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(rawUrl)
        ? rawUrl
        : buildYouTubeShareUrl(parsed.videoId),
    });
  }

  return { episodes, firstVideoId, error: null };
}

