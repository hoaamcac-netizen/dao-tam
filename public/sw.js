/**
 * ==============================================================================
 * SERVICE WORKER AN TOÀN CHO ĐẠO TÂM PWA (Cloudflare Pages / Vite React)
 * ==============================================================================
 * 1. Tăng CACHE_NAME mỗi khi cập nhật chiến lược để xóa sạch cache cũ trên mobile.
 * 2. skipWaiting() ở install + clients.claim() & xóa mọi cache khác CACHE_NAME ở activate.
 * 3. NETWORK FIRST cho navigation, index.html, file .js/.mjs/.css để không bao giờ kẹt giao diện cũ.
 * 4. TUYỆT ĐỐI KHÔNG CACHE mọi request API, Firestore, Firebase Auth, googleapis.com, firebaseio.com.
 * 5. Bỏ qua mọi method không phải GET.
 * ==============================================================================
 */

const CACHE_NAME = 'daotam-vip-patch-v4';

// Chỉ precache các icon/manifest nhẹ (KHÔNG precache index.html hay JS/CSS cũ)
const PRECACHE_ASSETS = [
  '/favicon.ico',
  '/favicon.png',
  '/logo.png',
  '/apple-touch-icon.png',
  '/manifest-icon-192.png',
  '/manifest-icon-512.png',
];

// Domain và đường dẫn TUYỆT ĐỐI KHÔNG ĐƯỢC CACHE (Network Only)
const NETWORK_ONLY_PATTERNS = [
  'firestore.googleapis.com',
  'firebaseio.com',
  'googleapis.com',
  'identitytoolkit.googleapis.com',
  'securetoken.googleapis.com',
  'firebase.googleapis.com',
  'firebaseinstallations.googleapis.com',
  'firebaseappcheck.googleapis.com',
  'firebasestorage.googleapis.com',
  'google.firestore',
  'channel?VER=',
  '/api/',
  '/api/mp3-proxy',
  'github.com',
  'githubusercontent.com',
  '/releases/',
  'catbox.moe',
  'r2.dev',
  'backblazeb2.com',
  'b-cdn.net',
  '/tu-truyen-cua-ban',
  '/tu-truyen',
  '/profile',
  '/admin',
  '/topup',
  '/vip',
  '/wallet',
  'xuBalance',
  '_rsc=',
  'chrome-extension',
];

// 1. Cài đặt Service Worker & kích hoạt ngay không chờ đóng tab cũ
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => {
        return cache.addAll(PRECACHE_ASSETS).catch((err) => {
          console.warn('[PWA SW] Precache assets warning:', err);
        });
      })
      .then(() => self.skipWaiting())
  );
});

// 2. Kích hoạt, chiếm quyền kiểm soát ngay & xóa toàn bộ cache phiên bản cũ
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((cacheNames) => {
        return Promise.all(
          cacheNames.map((name) => {
            if (name !== CACHE_NAME) {
              console.log('[PWA SW] Xóa cache cũ:', name);
              return caches.delete(name);
            }
          })
        );
      })
      .then(() => self.clients.claim())
  );
});

// 3. Intercept Fetch: Network-First cho HTML / JS / CSS; Bypass tuyệt đối API, Firestore & MP3/Audio
self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = req.url;

  if (req.method !== 'GET') {
    return;
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(url);
  } catch {
    return;
  }

  const pathname = parsedUrl.pathname || '';

  // Tuyệt đối không cache request âm thanh / MP3
  const isAudioRequest =
    req.destination === 'audio' ||
    /\.(mp3|m4a|wav|ogg|aac)(\?|$)/i.test(pathname);
  if (isAudioRequest) {
    return;
  }

  // Tuyệt đối không cache các request API / Firestore / Firebase / googleapis.com / host lưu audio
  const isExcluded = NETWORK_ONLY_PATTERNS.some((pattern) => url.includes(pattern));
  if (isExcluded) {
    return;
  }

  // Luôn bỏ qua SW cache cho chính sw.js, version.json và các file manifest
  if (
    pathname === '/sw.js' ||
    pathname === '/version.json' ||
    pathname === '/manifest.json' ||
    pathname === '/site.webmanifest' ||
    pathname === '/manifest.webmanifest'
  ) {
    event.respondWith(fetch(req, { cache: 'no-store' }));
    return;
  }

  // Network First cho request điều hướng (navigate) và index.html
  const isHtmlRequest =
    req.mode === 'navigate' ||
    pathname === '/' ||
    pathname === '/index.html';

  if (isHtmlRequest) {
    event.respondWith(
      fetch(req, { cache: 'no-store' })
        .then((networkResponse) => {
          if (networkResponse && networkResponse.ok && parsedUrl.origin === self.location.origin) {
            const copy = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('/index.html', copy)).catch(() => {});
          }
          return networkResponse;
        })
        .catch(() => {
          return caches.match('/index.html') || caches.match('/');
        })
    );
    return;
  }

  // Network First cho toàn bộ file JS / CSS (cập nhật giao diện mới ngay khi online, fallback cache khi mất mạng)
  const isCodeOrStyleAsset = /\.(js|mjs|css)$/i.test(pathname);
  if (isCodeOrStyleAsset) {
    event.respondWith(
      fetch(req, { cache: 'no-store' })
        .then((networkResponse) => {
          if (
            networkResponse &&
            networkResponse.status === 200 &&
            parsedUrl.origin === self.location.origin
          ) {
            const copy = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
          }
          return networkResponse;
        })
        .catch(() => caches.match(req))
    );
    return;
  }

  // Cache-First chỉ cho ảnh/icon/font tĩnh nhị phân cùng origin
  const isStaticMediaAsset =
    parsedUrl.origin === self.location.origin &&
    /\.(png|jpg|jpeg|svg|webp|ico|woff|woff2|ttf|eot)$/i.test(pathname);

  if (isStaticMediaAsset) {
    event.respondWith(
      caches.match(req).then((cachedResponse) => {
        if (cachedResponse) {
          return cachedResponse;
        }
        return fetch(req).then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const copy = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
          }
          return networkResponse;
        });
      })
    );
  }
});

// 4. Xử lý khi người dùng bấm vào thông báo trên điện thoại -> mở & focus đúng tab Đạo Tâm
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl =
    (event.notification && event.notification.data && event.notification.data.url) || '/';

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if (client.url && client.url.startsWith(self.location.origin) && 'focus' in client) {
            return client.focus();
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
      })
      .catch(() => {})
  );
});
