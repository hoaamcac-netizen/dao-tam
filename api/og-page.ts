/**
 * Serverless Social Preview HTML Renderer (/api/og-page)
 * Phục vụ thẻ OpenGraph / Twitter / Zalo / Facebook / Messenger / Telegram
 * chuẩn xác cho trang chủ, trang bộ truyện (/truyen/:slug) và trang chương (/truyen/:slug/chuong-:num)
 * khi triển khai trên Vercel mà không làm chậm người dùng thường và không gây lặp vô hạn.
 */
import { initializeApp, getApps, getApp } from 'firebase/app';
import { getFirestore } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import {
  buildCrawlerPreviewHtml,
  resolveRequestOrigin,
  resolveSocialMetaForRequest,
} from '../server/socialMeta';

const ogApp = getApps().some((a) => a.name === 'vercelOgMetaApp')
  ? getApp('vercelOgMetaApp')
  : initializeApp(firebaseConfig, 'vercelOgMetaApp');
const ogDb = getFirestore(ogApp, firebaseConfig.firestoreDatabaseId);

export default async function handler(req: any, res: any) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return res.status(405).end('Method Not Allowed');
  }

  try {
    const rawPathParam = Array.isArray(req.query?.path) ? req.query.path[0] : req.query?.path;
    const requestedPath =
      typeof rawPathParam === 'string' && rawPathParam.trim()
        ? rawPathParam.trim().startsWith('/')
          ? rawPathParam.trim()
          : `/${rawPathParam.trim()}`
        : '/';

    const origin = resolveRequestOrigin(req.headers || {});
    const meta = await resolveSocialMetaForRequest(ogDb, requestedPath, origin);
    const html = buildCrawlerPreviewHtml(meta);

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (req.method === 'HEAD') {
      return res.status(200).end();
    }
    return res.status(200).send(html);
  } catch {
    const origin = resolveRequestOrigin(req.headers || {});
    const fallbackHtml = buildCrawlerPreviewHtml({
      title: 'Đạo Tâm - Nền Tảng Đọc Truyện Chữ & Audio',
      description:
        'Đạo Tâm - Nền tảng đọc truyện chữ và audio tự động với Dark/Light mode, mục lục chi tiết, quy chuẩn VIP tự động và đồng bộ tiến trình đọc theo tài khoản.',
      image: `${origin}/logo.png`,
      imageAlt: 'Logo Đạo Tâm',
      url: `${origin}/`,
      type: 'website',
      siteName: 'Đạo Tâm',
      schemaType: 'WebSite',
    });
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, s-maxage=60');
    return res.status(200).send(fallbackHtml);
  }
}
