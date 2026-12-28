import { useState, useEffect, useCallback, useRef } from 'react';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const SW_RELOAD_FLAG = 'daotam_sw_reloaded_v3';

// Đảm bảo chỉ đăng ký & gắn controllerchange 1 lần duy nhất toàn ứng dụng kể cả khi nhiều component dùng hook này
let swLifecycleRegistered = false;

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

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [installError, setInstallError] = useState<string | null>(null);
  const swInitAttemptedRef = useRef(false);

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

    // 3. Đăng ký & kiểm tra cập nhật Service Worker đúng 1 lần, an toàn chống vòng lặp reload
    let handleControllerChange: (() => void) | null = null;
    if ('serviceWorker' in navigator && !swInitAttemptedRef.current && !swLifecycleRegistered) {
      swInitAttemptedRef.current = true;
      swLifecycleRegistered = true;

      const isRestrictedEnv = isPreviewOrLocalEnvironment();
      const hadController = Boolean(navigator.serviceWorker.controller);

      if (!isRestrictedEnv) {
        handleControllerChange = () => {
          if (!hadController) return;
          try {
            if (window.sessionStorage.getItem(SW_RELOAD_FLAG)) return;
            window.sessionStorage.setItem(SW_RELOAD_FLAG, '1');
            window.location.reload();
          } catch {
            // Bỏ qua nếu trình duyệt chặn sessionStorage để tuyệt đối không lặp reload
          }
        };
        navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);
      }

      navigator.serviceWorker
        .register('/sw.js', { updateViaCache: 'none' })
        .then((reg) => {
          console.log('[PWA] Service Worker đã đăng ký thành công:', reg.scope);
          // Chỉ gọi update() đúng 1 lần khi chạy production (không setInterval lặp)
          if (!isRestrictedEnv && import.meta.env.PROD) {
            reg.update().catch(() => {});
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
      console.log('[PWA] Ứng dụng Đạo Tâm đã được cài đặt thành công!');
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
      if (handleControllerChange && 'serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange);
      }
    };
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
    promptInstall,
    clearError,
  };
}
