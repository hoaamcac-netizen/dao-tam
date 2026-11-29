import { useEffect, useState } from 'react';

interface MobileVisualViewportState {
  isMobile: boolean;
  height: number | null;
  offsetTop: number;
}

/**
 * Theo dõi kích thước visualViewport khi khung chat mở trên điện thoại (Safari iOS & Chrome Android)
 * để thanh nhập tin nhắn luôn bám ngay trên bàn phím ảo và không bị đẩy/cắt giao diện.
 */
export function useMobileVisualViewport(isActive: boolean): MobileVisualViewportState {
  const [state, setState] = useState<MobileVisualViewportState>(() => {
    if (typeof window === 'undefined') {
      return { isMobile: false, height: null, offsetTop: 0 };
    }
    const isMobile = window.innerWidth < 768;
    const vv = window.visualViewport;
    return {
      isMobile,
      height: isMobile ? Math.round(vv?.height || window.innerHeight) : null,
      offsetTop: isMobile ? Math.max(0, Math.round(vv?.offsetTop || 0)) : 0,
    };
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const updateViewport = () => {
      const isMobile = window.innerWidth < 768;
      if (!isMobile) {
        setState((prev) =>
          prev.isMobile || prev.height !== null || prev.offsetTop !== 0
            ? { isMobile: false, height: null, offsetTop: 0 }
            : prev
        );
        return;
      }

      const vv = window.visualViewport;
      const nextHeight = Math.round(vv?.height || window.innerHeight);
      const nextOffsetTop = Math.max(0, Math.round(vv?.offsetTop || 0));

      setState((prev) =>
        prev.isMobile === true &&
        prev.height === nextHeight &&
        prev.offsetTop === nextOffsetTop
          ? prev
          : {
              isMobile: true,
              height: nextHeight,
              offsetTop: nextOffsetTop,
            }
      );
    };

    updateViewport();

    if (!isActive) return;

    const vv = window.visualViewport;
    window.addEventListener('resize', updateViewport);
    window.addEventListener('orientationchange', updateViewport);
    vv?.addEventListener('resize', updateViewport);
    vv?.addEventListener('scroll', updateViewport);

    return () => {
      window.removeEventListener('resize', updateViewport);
      window.removeEventListener('orientationchange', updateViewport);
      vv?.removeEventListener('resize', updateViewport);
      vv?.removeEventListener('scroll', updateViewport);
    };
  }, [isActive]);

  return state;
}
