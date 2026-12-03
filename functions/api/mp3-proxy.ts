/**
 * Cloudflare Pages Function: Secure MP3 CORS Proxy
 * Endpoint: /api/mp3-proxy?url=<encoded_mp3_url>
 * Allowlisted domains only: github.com, *.githubusercontent.com, files.catbox.moe
 */

const MAX_REDIRECTS = 5;
const UPSTREAM_TIMEOUT_MS = 25000;

function isAllowedMp3Hostname(rawHostname: string): boolean {
  const host = rawHostname.trim().toLowerCase().replace(/\.$/, '');
  if (!host) return false;
  if (
    host === 'localhost' ||
    /^\d{1,3}(\.\d{1,3}){3}$/.test(host) ||
    host.includes(':')
  ) {
    return false;
  }
  if (host === 'github.com' || host === 'www.github.com') return true;
  if (host === 'githubusercontent.com' || host.endsWith('.githubusercontent.com')) return true;
  if (host === 'files.catbox.moe') return true;
  return false;
}

function validateAllowedMp3Url(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    if (parsed.username || parsed.password) {
      return null;
    }
    if (parsed.port && parsed.port !== '443' && parsed.port !== '80') {
      return null;
    }
    if (!isAllowedMp3Hostname(parsed.hostname)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function buildCorsHeaders(extra?: Record<string, string>): Headers {
  const headers = new Headers({
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Range',
    'X-Content-Type-Options': 'nosniff',
  });
  if (extra) {
    for (const [k, v] of Object.entries(extra)) {
      headers.set(k, v);
    }
  }
  return headers;
}

export async function onRequestOptions(): Promise<Response> {
  return new Response(null, {
    status: 204,
    headers: buildCorsHeaders(),
  });
}

export async function onRequestGet(context: { request: Request }): Promise<Response> {
  const reqUrl = new URL(context.request.url);
  const targetParam = reqUrl.searchParams.get('url')?.trim() || '';

  if (!targetParam) {
    return new Response(
      JSON.stringify({ success: false, error: 'Thiếu tham số url.' }),
      {
        status: 400,
        headers: buildCorsHeaders({ 'Content-Type': 'application/json; charset=utf-8' }),
      }
    );
  }

  let currentUrl = validateAllowedMp3Url(targetParam);
  if (!currentUrl) {
    return new Response(
      JSON.stringify({
        success: false,
        error: 'URL không hợp lệ hoặc tên miền không nằm trong danh sách cho phép (github.com, githubusercontent.com, files.catbox.moe).',
      }),
      {
        status: 403,
        headers: buildCorsHeaders({ 'Content-Type': 'application/json; charset=utf-8' }),
      }
    );
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

  const onClientAbort = () => controller.abort();
  context.request.signal?.addEventListener?.('abort', onClientAbort, { once: true });

  try {
    let upstreamRes: Response | null = null;

    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      upstreamRes = await fetch(currentUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'DaoTam-Audio-Fetcher/1.0',
          Accept: 'audio/mpeg, audio/*, application/octet-stream, */*',
        },
      });

      if (
        upstreamRes.status === 301 ||
        upstreamRes.status === 302 ||
        upstreamRes.status === 303 ||
        upstreamRes.status === 307 ||
        upstreamRes.status === 308
      ) {
        const location = upstreamRes.headers.get('location');
        if (!location || hop === MAX_REDIRECTS) {
          return new Response(
            JSON.stringify({ success: false, error: 'Quá số lần chuyển hướng hoặc thiếu Location.' }),
            {
              status: 502,
              headers: buildCorsHeaders({ 'Content-Type': 'application/json; charset=utf-8' }),
            }
          );
        }
        const resolvedNext = new URL(location, currentUrl).toString();
        const validatedNext = validateAllowedMp3Url(resolvedNext);
        if (!validatedNext) {
          return new Response(
            JSON.stringify({ success: false, error: 'Chuyển hướng tới tên miền không được phép.' }),
            {
              status: 403,
              headers: buildCorsHeaders({ 'Content-Type': 'application/json; charset=utf-8' }),
            }
          );
        }
        currentUrl = validatedNext;
        continue;
      }
      break;
    }

    if (!upstreamRes || !upstreamRes.ok || !upstreamRes.body) {
      return new Response(
        JSON.stringify({
          success: false,
          error: `Không thể tải file MP3 từ nguồn gốc (HTTP ${upstreamRes?.status || 502}).`,
        }),
        {
          status: upstreamRes?.status && upstreamRes.status >= 400 ? upstreamRes.status : 502,
          headers: buildCorsHeaders({ 'Content-Type': 'application/json; charset=utf-8' }),
        }
      );
    }

    const upstreamType = (upstreamRes.headers.get('content-type') || '').toLowerCase();
    if (upstreamType.includes('text/html')) {
      return new Response(
        JSON.stringify({ success: false, error: 'Nguồn trả về trang HTML thay vì file MP3.' }),
        {
          status: 502,
          headers: buildCorsHeaders({ 'Content-Type': 'application/json; charset=utf-8' }),
        }
      );
    }

    const responseHeaders = buildCorsHeaders({
      'Content-Type': upstreamType && !upstreamType.includes('text/plain') ? upstreamType : 'audio/mpeg',
      'Cache-Control': 'public, max-age=3600',
    });

    const contentLength = upstreamRes.headers.get('content-length');
    if (contentLength && /^\d+$/.test(contentLength)) {
      responseHeaders.set('Content-Length', contentLength);
    }

    return new Response(upstreamRes.body, {
      status: 200,
      headers: responseHeaders,
    });
  } catch (err: any) {
    const isAbort = err?.name === 'AbortError';
    return new Response(
      JSON.stringify({
        success: false,
        error: isAbort ? 'Quá thời gian hoặc đã hủy tải file MP3.' : 'Lỗi kết nối khi tải file MP3 qua proxy.',
      }),
      {
        status: isAbort ? 504 : 502,
        headers: buildCorsHeaders({ 'Content-Type': 'application/json; charset=utf-8' }),
      }
    );
  } finally {
    clearTimeout(timeoutId);
    context.request.signal?.removeEventListener?.('abort', onClientAbort);
  }
}
