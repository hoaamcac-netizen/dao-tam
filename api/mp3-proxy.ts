/**
 * Serverless MP3 Range Streaming Proxy (/api/mp3-proxy)
 * Supports GET, HEAD, OPTIONS with HTTP 206 Partial Content & Content-Type: audio/mpeg
 * for reliable playback on iPhone/iPad Safari (AVFoundation) and all browsers.
 */
import { Readable } from 'node:stream';

function isAllowedProxyMp3Host(rawHostname: string): boolean {
  const host = rawHostname.trim().toLowerCase().replace(/\.$/, '');
  if (!host) return false;
  if (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    /^\d{1,3}(\.\d{1,3}){3}$/.test(host) ||
    host.includes(':')
  ) {
    return false;
  }
  if (host === 'github.com' || host === 'www.github.com') return true;
  if (host === 'githubusercontent.com' || host.endsWith('.githubusercontent.com')) return true;
  if (host === 'cdn.jsdelivr.net' || host === 'fastly.jsdelivr.net' || host === 'gcore.jsdelivr.net') return true;
  if (host === 'files.catbox.moe' || host === 'litter.catbox.moe') return true;
  if (host === 'firebasestorage.googleapis.com' || host === 'storage.googleapis.com') return true;
  if (host.endsWith('.r2.dev') && host.length > '.r2.dev'.length) return true;
  if (host.endsWith('.backblazeb2.com') && host.length > '.backblazeb2.com'.length) return true;
  if (host.endsWith('.b-cdn.net') && host.length > '.b-cdn.net'.length) return true;
  return false;
}

function parseAllowedProxyMp3Url(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (parsed.username || parsed.password) return null;
    if (parsed.port && parsed.port !== '443' && parsed.port !== '80') return null;
    if (!isAllowedProxyMp3Host(parsed.hostname)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function normalizeGitHubBlobToRaw(parsed: URL): URL {
  const host = parsed.hostname.toLowerCase();
  if (host === 'github.com' || host === 'www.github.com') {
    const m = parsed.pathname.match(/^\/([^/]+)\/([^/]+)\/blob\/(.+)$/);
    if (m) {
      const converted = parseAllowedProxyMp3Url(
        `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3]}`
      );
      if (converted) return converted;
    }
  }
  return parsed;
}

function buildJsDelivrFallbackRawUrl(parsed: URL): URL | null {
  const host = parsed.hostname.toLowerCase();
  if (host !== 'cdn.jsdelivr.net' && host !== 'fastly.jsdelivr.net' && host !== 'gcore.jsdelivr.net') {
    return null;
  }
  const m = parsed.pathname.match(/^\/gh\/([^/]+)\/([^/@]+)@([^/]+)\/(.+)$/);
  if (!m) return null;
  return parseAllowedProxyMp3Url(
    `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3]}/${m[4]}`
  );
}

function sanitizeByteRangeHeader(rawRange: unknown): string | null {
  if (typeof rawRange !== 'string') return null;
  const trimmed = rawRange.trim();
  const match = trimmed.match(/^bytes=(\d*)-(\d*)$/i);
  if (!match) return null;
  if (!match[1] && !match[2]) return null;
  return `bytes=${match[1]}-${match[2]}`;
}

function parseSingleByteRange(
  rangeHeader: string,
  totalLength: number
): { start: number; end: number } | null {
  const match = rangeHeader.match(/^bytes=(\d*)-(\d*)$/i);
  if (!match || totalLength <= 0) return null;
  const startRaw = match[1];
  const endRaw = match[2];
  let start = 0;
  let end = totalLength - 1;
  if (!startRaw && endRaw) {
    const suffixLen = parseInt(endRaw, 10);
    if (!Number.isFinite(suffixLen) || suffixLen <= 0) return null;
    start = Math.max(0, totalLength - suffixLen);
    end = totalLength - 1;
  } else {
    start = parseInt(startRaw, 10);
    end = endRaw ? parseInt(endRaw, 10) : totalLength - 1;
    if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
    if (start < 0 || start >= totalLength) return null;
    end = Math.min(end, totalLength - 1);
    if (end < start) return null;
  }
  return { start, end };
}

function resolveAudioContentType(upstreamTypeRaw: string | null): string {
  const clean = (upstreamTypeRaw || '').split(';')[0].trim().toLowerCase();
  if (
    clean === 'audio/mpeg' ||
    clean === 'audio/mp4' ||
    clean === 'audio/m4a' ||
    clean === 'audio/aac' ||
    clean === 'audio/ogg' ||
    clean === 'audio/wav' ||
    clean === 'audio/webm'
  ) {
    return clean;
  }
  return 'audio/mpeg';
}

async function fetchUpstreamWithRedirects(
  initialUrl: URL,
  method: 'GET' | 'HEAD',
  rangeHeader: string | null,
  signal: AbortSignal
): Promise<{ response: globalThis.Response | null; errorStatus?: number; errorMessage?: string }> {
  let currentUrl = initialUrl;
  const headers: Record<string, string> = {
    'User-Agent': 'DaoTam-Audio-Streamer/2.0',
    Accept: 'audio/mpeg, audio/*, application/octet-stream, */*',
    'Accept-Encoding': 'identity',
  };
  if (rangeHeader) {
    headers.Range = rangeHeader;
  }

  let upstreamRes: globalThis.Response | null = null;
  for (let hop = 0; hop <= 5; hop++) {
    upstreamRes = await fetch(currentUrl.toString(), {
      method,
      redirect: 'manual',
      signal,
      headers,
    });

    if ([301, 302, 303, 307, 308].includes(upstreamRes.status)) {
      const loc = upstreamRes.headers.get('location');
      try {
        await upstreamRes.body?.cancel();
      } catch {}
      if (!loc || hop === 5) {
        return { response: null, errorStatus: 502, errorMessage: 'Quá số lần chuyển hướng hoặc thiếu Location.' };
      }
      const nextParsed = parseAllowedProxyMp3Url(new URL(loc, currentUrl).toString());
      if (!nextParsed) {
        return { response: null, errorStatus: 403, errorMessage: 'Chuyển hướng tới tên miền không được phép.' };
      }
      currentUrl = nextParsed;
      continue;
    }
    break;
  }

  return { response: upstreamRes };
}

export default async function handler(req: any, res: any) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges, Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return res.status(405).json({ success: false, error: 'Phương thức không được hỗ trợ.' });
  }

  const rawQueryUrl = Array.isArray(req.query?.url) ? req.query.url[0] : req.query?.url;
  const targetParam = typeof rawQueryUrl === 'string' ? rawQueryUrl.trim() : '';
  if (!targetParam) {
    return res.status(400).json({ success: false, error: 'Thiếu tham số url.' });
  }

  const parsedInitial = parseAllowedProxyMp3Url(targetParam);
  if (!parsedInitial) {
    return res.status(403).json({
      success: false,
      error: 'URL không hợp lệ hoặc tên miền không nằm trong danh sách cho phép.',
    });
  }

  const primaryUrl = normalizeGitHubBlobToRaw(parsedInitial);
  const method: 'GET' | 'HEAD' = req.method === 'HEAD' ? 'HEAD' : 'GET';
  const sanitizedRange = sanitizeByteRangeHeader(req.headers?.range);

  const controller = new AbortController();
  let connectTimeout: ReturnType<typeof setTimeout> | null = setTimeout(() => controller.abort(), 20000);
  const clearConnectTimeout = () => {
    if (connectTimeout) {
      clearTimeout(connectTimeout);
      connectTimeout = null;
    }
  };

  try {
    let fetchResult = await fetchUpstreamWithRedirects(primaryUrl, method, sanitizedRange, controller.signal);

    const fallbackRawUrl = buildJsDelivrFallbackRawUrl(primaryUrl);
    if (
      fallbackRawUrl &&
      (!fetchResult.response ||
        (fetchResult.response.status !== 200 &&
          fetchResult.response.status !== 206 &&
          fetchResult.response.status !== 416))
    ) {
      try {
        await fetchResult.response?.body?.cancel();
      } catch {}
      fetchResult = await fetchUpstreamWithRedirects(fallbackRawUrl, method, sanitizedRange, controller.signal);
    }

    clearConnectTimeout();

    if (fetchResult.errorStatus) {
      return res.status(fetchResult.errorStatus).json({
        success: false,
        error: fetchResult.errorMessage || 'Lỗi chuyển hướng nguồn MP3.',
      });
    }

    const upstreamRes = fetchResult.response;
    if (!upstreamRes) {
      return res.status(502).json({ success: false, error: 'Không nhận được phản hồi từ nguồn MP3.' });
    }

    if (upstreamRes.status === 416) {
      const cr = upstreamRes.headers.get('content-range');
      if (cr) res.setHeader('Content-Range', cr);
      res.setHeader('Accept-Ranges', 'bytes');
      return res.status(416).end();
    }

    if (!upstreamRes.ok && upstreamRes.status !== 206) {
      try {
        await upstreamRes.body?.cancel();
      } catch {}
      return res.status(upstreamRes.status >= 400 ? upstreamRes.status : 502).json({
        success: false,
        error: `Không thể tải file MP3 từ nguồn gốc (HTTP ${upstreamRes.status}).`,
      });
    }

    const upstreamType = (upstreamRes.headers.get('content-type') || '').toLowerCase();
    if (upstreamType.includes('text/html')) {
      try {
        await upstreamRes.body?.cancel();
      } catch {}
      return res.status(502).json({ success: false, error: 'Nguồn trả về HTML thay vì file MP3.' });
    }

    const finalContentType = resolveAudioContentType(upstreamType);
    const upstreamContentLength = upstreamRes.headers.get('content-length');
    const upstreamContentRange = upstreamRes.headers.get('content-range');
    const upstreamEtag = upstreamRes.headers.get('etag');

    res.setHeader('Content-Type', finalContentType);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=3600');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (upstreamEtag) {
      res.setHeader('ETag', upstreamEtag);
    }

    if (method === 'HEAD') {
      if (upstreamContentLength) res.setHeader('Content-Length', upstreamContentLength);
      if (upstreamContentRange) res.setHeader('Content-Range', upstreamContentRange);
      try {
        await upstreamRes.body?.cancel();
      } catch {}
      return res.status(upstreamRes.status === 206 ? 206 : 200).end();
    }

    if (sanitizedRange && upstreamRes.status === 200) {
      const declaredLen = upstreamContentLength ? parseInt(upstreamContentLength, 10) : 0;
      if (!declaredLen || declaredLen <= 55 * 1024 * 1024) {
        const fullBuf = Buffer.from(await upstreamRes.arrayBuffer());
        const parsedRange = parseSingleByteRange(sanitizedRange, fullBuf.length);
        if (!parsedRange) {
          res.setHeader('Content-Range', `bytes */${fullBuf.length}`);
          return res.status(416).end();
        }
        const sliced = fullBuf.subarray(parsedRange.start, parsedRange.end + 1);
        res.setHeader('Content-Range', `bytes ${parsedRange.start}-${parsedRange.end}/${fullBuf.length}`);
        res.setHeader('Content-Length', String(sliced.length));
        return res.status(206).end(sliced);
      }
    }

    if (upstreamRes.status === 206) {
      res.status(206);
      if (upstreamContentRange) res.setHeader('Content-Range', upstreamContentRange);
      if (upstreamContentLength) res.setHeader('Content-Length', upstreamContentLength);
    } else {
      res.status(200);
      if (upstreamContentLength) res.setHeader('Content-Length', upstreamContentLength);
    }

    if (!upstreamRes.body) {
      const buf = Buffer.from(await upstreamRes.arrayBuffer());
      if (!upstreamContentLength) res.setHeader('Content-Length', String(buf.length));
      return res.end(buf);
    }

    await new Promise<void>((resolve) => {
      const nodeStream = Readable.fromWeb(upstreamRes.body as any);
      const finish = () => resolve();
      nodeStream.on('end', finish);
      nodeStream.on('error', () => {
        if (!res.headersSent) {
          res.status(502).end();
        } else {
          try {
            res.end();
          } catch {}
        }
        resolve();
      });
      res.on('close', () => {
        try {
          nodeStream.destroy();
        } catch {}
        resolve();
      });
      nodeStream.pipe(res);
    });
  } catch (err: any) {
    clearConnectTimeout();
    const isAbort = err?.name === 'AbortError';
    if (!res.headersSent) {
      return res.status(isAbort ? 504 : 502).json({
        success: false,
        error: isAbort ? 'Quá thời gian hoặc đã hủy tải file MP3.' : 'Lỗi kết nối khi tải file MP3 qua proxy.',
      });
    }
  } finally {
    clearConnectTimeout();
  }
}
