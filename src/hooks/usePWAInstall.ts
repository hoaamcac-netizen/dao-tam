import { useState, useEffect, useCallback, useRef } from 'react';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export const APP_BUILD_VERSION = '2026-12-31-vip-patch-v4';
const SW_RELOAD_FLAG = `daotam_reloaded_for_${APP_BUILD_VERSION}`;
const VERSION_CHECK_THROTTLE_MS = 5 * 60 * 1000;

// Đảm bảo chỉ đăng ký & gắn listener SW 1 lần duy nhất toàn ứng dụng kể cả khi nhiều component dùng hook này
let swLifecycleRegistered = false;
let activeSwRegistration: ServiceWorkerRegistration | null = null;
let sharedUpdateListeners = new Set<(version: string) => void>();
let lastGlobalVersionCheckAt = 0;
let pendingUpdateVersion: string | null = null;

function isPreviewOrLocalEnvironment(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    if (window.self !== window.top) return true;
  } catch {
    // Cross-origin iframe
    return true;
  }
  const host = (window.location.hostname || '').toLowerCase();
  return host === 'localhost' || host === '127.0.0.1' || host === '::1';
}

async function clearAllBrowserCaches(): Promise<void> {
  if (typeof window === 'undefined' || !('caches' in window)) return;
  try {
    const keys = await window.caches.keys();
    await Promise.all(keys.map((key) => window.caches.delete(key).catch(() => false)));
  } catch {}
}

function trySafeSingleReloadForVersion(version: string): boolean {
  if (isPreviewOrLocalEnvironment()) return false;
  const flagKey = `daotam_reloaded_for_${version}`;
  try {
    if (window.sessionStorage.getItem(flagKey)) return false;
    window.sessionStorage.setItem(flagKey, '1');
    window.location.reload();
    return true;
  } catch {
    // Trình duyệt chặn sessionStorage -> tuyệt đối không tự reload lặp, chuyển sang nút cập nhật thủ công
    return false;
  }
}

function notifyUpdateListeners(version: string): void {
  pendingUpdateVersion = version;
  sharedUpdateListeners.forEach((cb) => {
    try {
      cb(version);
    } catch {}
  });
}

async function checkRemoteAppVersion(force = false): Promise<void> {
  if (typeof window === 'undefined') return;
  if (isPreviewOrLocalEnvironment() || !import.meta.env.PROD) return;

  const now = Date.now();
  if (!force && lastGlobalVersionCheckAt > 0 && now - lastGlobalVersionCheckAt < VERSION_CHECK_THROTTLE_MS) {
    return;
  }
  lastGlobalVersionCheckAt = now;

  try {
    if (activeSwRegistration) {
      activeSwRegistration.update().catch(() => {});
    }
    const res = await fetch('/version.json', { cache: 'no-store' });
    if (!res.ok) return;
    const data = await res.json();
    const remoteVersion = typeof data?.version === 'string' ? data.version.trim() : '';
    if (!remoteVersion || remoteVersion === APP_BUILD_VERSION) return;

    await clearAllBrowserCaches();
    if (activeSwRegistration) {
      await activeSwRegistration.update().catch(() => {});
    }

    const reloaded = trySafeSingleReloadForVersion(remoteVersion);
    if (!reloaded) {
      notifyUpdateListeners(remoteVersion);
    }
  } catch {
    // Không retry lặp khi mất mạng hoặc lỗi tải version.json
  }
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [installError, setInstallError] = useState<string | null>(null);
  const [updateAvailableVersion, setUpdateAvailableVersion] = useState<string | null>(
    () => pendingUpdateVersion
  );
  const swInitAttemptedRef = useRef(false);
  const lastVisibilityCheckRef = useRef(0);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    // 1. Kiểm tra nếu app đã được cài đặt và đang chạy ở chế độ standalone
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true ||
      document.referrer.includes('android-app://');
    setIsInstalled(Boolean(isStandalone));

    // 2. Nhận diện thiết bị di động & iOS
    const ua = window.navigator.userAgent.toLowerCase();
    const isIOSDevice = /iphone|ipad|ipod/.test(ua) && !(window as any).MSStream;
    setIsIOS(isIOSDevice);

    const isMobileDevice =
      /android|iphone|ipad|ipod|mobile|blackberry|iemobile|opera mini/i.test(ua) ||
      window.innerWidth < 768;
    setIsMobile(isMobileDevice);

    // Lắng nghe thông báo có bản cập nhật mới từ global version check
    const onUpdateDetected = (version: string) => {
      setUpdateAvailableVersion(version);
    };
    sharedUpdateListeners.add(onUpdateDetected);

    // 3. Đăng ký & kiểm tra cập nhật Service Worker đúng 1 lần, an toàn chống vòng lặp reload
    let handleControllerChange: (() => void) | null = null;
    let handleVisibilityChange: (() => void) | null = null;

    if ('serviceWorker' in navigator && !swInitAttemptedRef.current && !swLifecycleRegistered) {
      swInitAttemptedRef.current = true;
      swLifecycleRegistered = true;

      const isRestrictedEnv = isPreviewOrLocalEnvironment();
      const hadController = Boolean(navigator.serviceWorker.controller);

      if (!isRestrictedEnv) {
        handleControllerChange = () => {
          if (!hadController) return;
          try {
            if (window.sessionStorage.getItem(SW_RELOAD_FLAG)) {
              notifyUpdateListeners(APP_BUILD_VERSION);
              return;
            }
            window.sessionStorage.setItem(SW_RELOAD_FLAG, '1');
            window.location.reload();
          } catch {
            notifyUpdateListeners(APP_BUILD_VERSION);
          }
        };
        navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);

        handleVisibilityChange = () => {
          if (document.visibilityState !== 'visible') return;
          const now = Date.now();
          if (now - lastVisibilityCheckRef.current < VERSION_CHECK_THROTTLE_MS) return;
          lastVisibilityCheckRef.current = now;
          checkRemoteAppVersion(false).catch(() => {});
        };
        document.addEventListener('visibilitychange', handleVisibilityChange);
      }

      navigator.serviceWorker
        .register('/sw.js', { updateViaCache: 'none' })
        .then((reg) => {
          activeSwRegistration = reg;
          if (!isRestrictedEnv && import.meta.env.PROD) {
            reg.update().catch(() => {});
            checkRemoteAppVersion(true).catch(() => {});
          }
        })
        .catch((err) => {
          console.warn('[PWA] Lỗi đăng ký Service Worker:', err);
        });
    }

    // 4. Lắng nghe sự kiện cài đặt PWA trực tiếp của trình duyệt (Chrome, Edge, Samsung Internet, Android)
    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      setInstallError(null);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
      setInstallError(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      sharedUpdateListeners.delete(onUpdateDetected);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
      if (handleControllerChange && 'serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange);
      }
      if (handleVisibilityChange) {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
    };
  }, []);

  const applyUpdateNow = useCallback(async () => {
    await clearAllBrowserCaches();
    if (activeSwRegistration) {
      await activeSwRegistration.update().catch(() => {});
    }
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  }, []);

  // Hàm kích hoạt quá trình cài đặt
  const promptInstall = useCallback(async (): Promise<boolean> => {
    setInstallError(null);

    if (isInstalled) {
      return true;
    }

    if (deferredPrompt) {
      try {
        await deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        if (choice.outcome === 'accepted') {
          setIsInstalled(true);
          setDeferredPrompt(null);
          return true;
        } else {
          setInstallError(
            'Bạn đã hủy thao tác cài đặt ứng dụng. Bạn có thể bấm lại nút "Cài đặt App" bất cứ lúc nào khi muốn tải về màn hình chính.'
          );
          return false;
        }
      } catch (err: any) {
        setInstallError(
          `Quá trình cài đặt gặp sự cố: ${err?.message || 'Không thể mở hộp thoại cài đặt của trình duyệt.'}. Vui lòng thử lại hoặc chọn 'Thêm vào màn hình chính' từ menu trình duyệt.`
        );
        return false;
      }
    }

    if (isIOS) {
      return false;
    }

    setInstallError(
      'Trình duyệt hoặc môi trường hiện tại không hỗ trợ cài đặt tự động 1 chạm. Vui lòng mở trang web trên trình duyệt Google Chrome (Android) hoặc Safari (iOS), sau đó nhấn vào menu [⋮] hoặc [📤] và chọn "Cài đặt ứng dụng" / "Thêm vào màn hình chính".'
    );
    return false;
  }, [deferredPrompt, isInstalled, isIOS]);

  const clearError = useCallback(() => {
    setInstallError(null);
  }, []);

  return {
    isInstallable: Boolean(deferredPrompt) || isIOS,
    hasNativePrompt: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    isMobile,
    installError,
    updateAvailable: Boolean(updateAvailableVersion),
    updateAvailableVersion,
    applyUpdateNow,
    promptInstall,
    clearError,
  };
}
