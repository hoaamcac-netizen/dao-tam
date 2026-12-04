import React, { useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { safeSessionGetItem, safeSessionSetItem } from '../utils/safeStorage';

const IN_APP_BROWSER_REGEX = /FBAN|FBAV|FB_IAB|Zalo/i;
const DISMISSED_STORAGE_KEY = 'daotam_inapp_browser_banner_dismissed';

export const InAppBrowserBanner: React.FC = () => {
  const [isVisible, setIsVisible] = useState<boolean>(() => {
    if (typeof navigator === 'undefined') return false;
    const ua = navigator.userAgent || '';
    if (!IN_APP_BROWSER_REGEX.test(ua)) return false;
    return safeSessionGetItem(DISMISSED_STORAGE_KEY) !== 'true';
  });

  if (!isVisible) {
    return null;
  }

  const handleDismiss = () => {
    safeSessionSetItem(DISMISSED_STORAGE_KEY, 'true');
    setIsVisible(false);
  };

  return (
    <div
      role="region"
      aria-label="Cảnh báo trình duyệt Facebook hoặc Zalo"
      className="fixed top-[max(0.625rem,env(safe-area-inset-top))] inset-x-2.5 sm:inset-x-4 z-[9990] pointer-events-none"
    >
      <div className="pointer-events-auto mx-auto max-w-xl light-yellow-notice bg-amber-100 dark:bg-amber-100 border-2 border-amber-400 rounded-2xl px-3.5 py-2.5 sm:px-4 sm:py-3 shadow-xl shadow-amber-900/15 flex items-start gap-2.5 sm:gap-3 animate-in fade-in slide-in-from-top-3 duration-200">
        <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-amber-300/80 text-amber-950 flex items-center justify-center shrink-0 mt-0.5">
          <AlertTriangle className="w-4 h-4 sm:w-[18px] sm:h-[18px]" aria-hidden="true" />
        </div>
        <p className="flex-1 min-w-0 text-[12px] sm:text-[13px] font-semibold leading-relaxed text-amber-950 break-words">
          {"Bạn đang mở web bằng trình duyệt Facebook/Zalo nên có thể bị lỗi tải MP3 hoặc ngắt tiếng khi tắt màn hình. Hãy bấm dấu 3 chấm (⋯) ở góc trên và chọn 'Mở bằng trình duyệt ngoài (Chrome/Safari)' để nghe mượt nhất."}
        </p>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Đóng cảnh báo"
          title="Đóng cảnh báo"
          className="min-w-[44px] min-h-[44px] -mr-2 -mt-1.5 flex items-center justify-center rounded-xl text-amber-900 hover:bg-amber-200/80 active:bg-amber-300/70 transition-colors shrink-0 cursor-pointer"
        >
          <X className="w-4 h-4 sm:w-[18px] sm:h-[18px]" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
};
