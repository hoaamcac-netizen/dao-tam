/**
 * backgroundAudio.ts
 * Hỗ trợ phát Audio đọc truyện kể cả khi người dùng TẮT MÀN HÌNH ĐIỆN THOẠI hoặc chuyển tab.
 * - Tuyệt đối KHÔNG khởi tạo thêm bất kỳ thẻ new Audio() phụ nào để tuân thủ kiến trúc
 *   tái sử dụng DUY NHẤT 1 thẻ <audio> cố định (bảo toàn playbackRate 2x & iOS/Android MediaSession).
 * - Tích hợp đầy đủ MediaSession API (Metadata, Play/Pause/Next/Prev, PositionState) và WakeLock.
 */

interface BackgroundMediaOptions {
  title: string;
  artist: string;
  album?: string;
  coverImage?: string;
  mode?: 'mp3' | 'tts';
  onPlay?: () => void;
  onPause?: () => void;
  onNext?: () => void;
  onPrev?: () => void;
  onSeekTo?: (seekTime: number) => void;
  onSeekForward?: () => void;
  onSeekBackward?: () => void;
}

function isIosWebKitDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/iPad|iPhone|iPod/i.test(ua)) return true;
  if (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1) return true;
  return false;
}

class BackgroundAudioManager {
  private audioCtx: AudioContext | null = null;
  private keepAliveSource: AudioBufferSourceNode | null = null;
  private keepAliveGain: GainNode | null = null;
  private keepAliveAudio: HTMLAudioElement | null = null;
  private silentWavBlobUrl: string | null = null;
  private wakeLock: any = null;
  private lastMetadataKey = '';
  private handlersRegistered = false;
  private visibilityListenerAttached = false;
  private isSessionActive = false;
  private playbackMode: 'mp3' | 'tts' = 'mp3';
  private callbacks: {
    onPlay?: () => void;
    onPause?: () => void;
    onNext?: () => void;
    onPrev?: () => void;
    onSeekTo?: (seekTime: number) => void;
    onSeekForward?: () => void;
    onSeekBackward?: () => void;
  } = {};

  /**
   * Tạo tệp WAV PCM 16-bit mono im lặng hoàn toàn (1 giây, 8kHz, toàn byte 0x00) trong RAM (0 request mạng).
   * Dùng làm kênh giữ phiên âm thanh nền thật cho iOS Safari / Android Chrome / Tablet / PC khi tắt màn hình,
   * đảm bảo MediaSession, Giọng Máy (speechSynthesis) và bước chuyển chương MP3 không bao giờ bị OS đóng băng.
   */
  private getOrCreateSilentWavUrl(): string | null {
    if (this.silentWavBlobUrl) return this.silentWavBlobUrl;
    if (typeof window === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') {
      return null;
    }
    try {
      const sampleRate = 8000;
      const numChannels = 1;
      const bitsPerSample = 16;
      const numSamples = sampleRate; // 1 giây im lặng tuyệt đối
      const dataSize = numSamples * numChannels * (bitsPerSample / 8);
      const buffer = new ArrayBuffer(44 + dataSize);
      const view = new DataView(buffer);

      const writeStr = (offset: number, str: string) => {
        for (let i = 0; i < str.length; i += 1) {
          view.setUint8(offset + i, str.charCodeAt(i));
        }
      };

      writeStr(0, 'RIFF');
      view.setUint32(4, 36 + dataSize, true);
      writeStr(8, 'WAVE');
      writeStr(12, 'fmt ');
      view.setUint32(16, 16, true); // PCM chunk size
      view.setUint16(20, 1, true); // PCM format
      view.setUint16(22, numChannels, true);
      view.setUint32(24, sampleRate, true);
      view.setUint32(28, sampleRate * numChannels * (bitsPerSample / 8), true);
      view.setUint16(32, numChannels * (bitsPerSample / 8), true);
      view.setUint16(34, bitsPerSample, true);
      writeStr(36, 'data');
      view.setUint32(40, dataSize, true);
      // Toàn bộ data bytes mặc định là 0x00 -> 16-bit signed PCM im lặng tuyệt đối (không rè, không lách tách)

      const blob = new Blob([buffer], { type: 'audio/wav' });
      this.silentWavBlobUrl = URL.createObjectURL(blob);
      return this.silentWavBlobUrl;
    } catch {
      return null;
    }
  }

  private ensureSilentAudioKeepAlive(shouldPlay: boolean) {
    if (typeof document === 'undefined') return;
    try {
      if (!this.keepAliveAudio) {
        const wavUrl = this.getOrCreateSilentWavUrl();
        if (!wavUrl) return;
        const el = document.createElement('audio');
        el.src = wavUrl;
        el.loop = true;
        el.preload = 'auto';
        el.volume = 0.01; // Không dùng muted=true vì iOS Safari không giữ background session với audio muted
        el.setAttribute('playsinline', 'true');
        (el as any).playsInline = true;
        el.setAttribute('aria-hidden', 'true');
        el.style.position = 'fixed';
        el.style.left = '-9999px';
        el.style.top = '0';
        el.style.width = '1px';
        el.style.height = '1px';
        el.style.opacity = '0';
        el.style.pointerEvents = 'none';
        document.body?.appendChild(el);
        this.keepAliveAudio = el;
      }

      if (shouldPlay && this.keepAliveAudio) {
        this.keepAliveAudio.loop = true;
        if (this.keepAliveAudio.paused) {
          const p = this.keepAliveAudio.play();
          if (p && typeof p.catch === 'function') {
            p.catch(() => {});
          }
        }
      }
    } catch {}
  }

  private stopSilentAudioKeepAlive() {
    if (this.keepAliveAudio) {
      try {
        this.keepAliveAudio.pause();
        this.keepAliveAudio.currentTime = 0;
      } catch {}
    }
  }

  public getSilentWavBlobUrl(): string | null {
    return this.getOrCreateSilentWavUrl();
  }

  private shouldUseAuxiliaryKeepAlive(): boolean {
    // Trên iPhone/iPad (iOS WebKit), chỉ cho phép 1 thẻ <audio> chiếm phiên âm thanh nền mượt mà tại 1 thời điểm:
    // - Khi đang phát MP3 trực tiếp: thẻ <audio> chính tự giữ phiên AVAudioSession, TUYỆT ĐỐI không bật thẻ <audio> ẩn phụ kẻo Safari cắt tiếng/lỗi phát!
    // - Khi đang đọc Giọng Máy (speechSynthesis) hoặc trên Android/Desktop: bật keep-alive bình thường.
    if (isIosWebKitDevice() && this.playbackMode === 'mp3') {
      return false;
    }
    return true;
  }

  public ensureKeepAliveRunning() {
    if (!this.isSessionActive) return;
    if (!this.shouldUseAuxiliaryKeepAlive()) {
      this.stopSilentAudioKeepAlive();
      return;
    }
    this.ensureSilentAudioKeepAlive(true);
    this.ensureAudioContextAlive(true);
  }

  private ensureAudioContextAlive(startKeepAliveLoop: boolean) {
    try {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioContextClass && !this.audioCtx) {
        this.audioCtx = new AudioContextClass();
      }
      if (!this.audioCtx) return;

      if (this.audioCtx.state === 'suspended') {
        this.audioCtx.resume().catch(() => {});
      }

      if (!this.audioCtx.onstatechange) {
        this.audioCtx.onstatechange = () => {
          if (this.isSessionActive && this.audioCtx && this.audioCtx.state === 'suspended') {
            this.audioCtx.resume().catch(() => {});
          }
        };
      }

      if (startKeepAliveLoop && !this.keepAliveSource) {
        const sampleRate = this.audioCtx.sampleRate || 22050;
        const buffer = this.audioCtx.createBuffer(1, sampleRate, sampleRate);
        const channel = buffer.getChannelData(0);
        // Giá trị cực nhỏ (không nghe thấy) để trình duyệt di động giữ audio session hoạt động liên tục qua các khoảng chuyển đoạn/chương khi khóa màn hình
        channel[0] = 0.00001;

        const source = this.audioCtx.createBufferSource();
        source.buffer = buffer;
        source.loop = true;

        const gain = this.audioCtx.createGain();
        gain.gain.value = 0.0001;

        source.connect(gain);
        gain.connect(this.audioCtx.destination);
        source.start(0);

        this.keepAliveSource = source;
        this.keepAliveGain = gain;
      }
    } catch {}
  }

  private stopKeepAliveLoop() {
    this.stopSilentAudioKeepAlive();
    if (this.keepAliveSource) {
      try {
        this.keepAliveSource.stop();
        this.keepAliveSource.disconnect();
      } catch {}
      this.keepAliveSource = null;
    }
    if (this.keepAliveGain) {
      try {
        this.keepAliveGain.disconnect();
      } catch {}
      this.keepAliveGain = null;
    }
  }

  private attachVisibilityListenerOnce() {
    if (this.visibilityListenerAttached || typeof document === 'undefined') return;
    this.visibilityListenerAttached = true;

    document.addEventListener('visibilitychange', () => {
      if (!this.isSessionActive) return;
      if (this.shouldUseAuxiliaryKeepAlive()) {
        this.ensureSilentAudioKeepAlive(true);
        this.ensureAudioContextAlive(true);
      } else {
        this.stopSilentAudioKeepAlive();
      }
      this.setPlaybackState('playing');
      this.registerMediaSessionHandlers();
      if (!document.hidden && !this.wakeLock && typeof navigator !== 'undefined' && (navigator as any).wakeLock?.request) {
        (navigator as any).wakeLock
          .request('screen')
          .then((lock: any) => {
            this.wakeLock = lock;
          })
          .catch(() => {});
      }
    });
  }

  public registerMediaSessionHandlers() {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) {
      return;
    }
    const safeSetHandler = (
      action: MediaSessionAction,
      handler: MediaSessionActionHandler | null
    ) => {
      try {
        navigator.mediaSession.setActionHandler(action, handler);
      } catch {}
    };

    // CHỈ đăng ký đúng 4 hành động trên MediaSession: play, pause, previoustrack (Chương trước), nexttrack (Chương sau)
    safeSetHandler('play', () => {
      this.callbacks.onPlay?.();
    });
    safeSetHandler('pause', () => {
      this.callbacks.onPause?.();
    });
    safeSetHandler('previoustrack', () => {
      this.callbacks.onPrev?.();
    });
    safeSetHandler('nexttrack', () => {
      this.callbacks.onNext?.();
    });

    // BẮT BUỘC đặt seekbackward và seekforward = null để Android/iOS LUÔN hiện nút Chuyển Chương thay vì tua 15s
    safeSetHandler('seekbackward', null);
    safeSetHandler('seekforward', null);
    safeSetHandler('seekto', null);
    safeSetHandler('stop', null);
    this.handlersRegistered = true;
  }

  public updateActionCallbacks(callbacks: {
    onPlay?: () => void;
    onPause?: () => void;
    onNext?: () => void;
    onPrev?: () => void;
  }) {
    this.callbacks = {
      ...this.callbacks,
      ...callbacks,
    };
    this.registerMediaSessionHandlers();
  }

  /**
   * Bắt đầu / cập nhật phiên phát âm thanh nền và Lockscreen Controls
   */
  public async startBackgroundPlayback(options: BackgroundMediaOptions) {
    this.isSessionActive = true;
    this.playbackMode = options.mode || 'mp3';
    this.attachVisibilityListenerOnce();
    if (this.shouldUseAuxiliaryKeepAlive()) {
      this.ensureSilentAudioKeepAlive(true);
      this.ensureAudioContextAlive(true);
    } else {
      // Dừng thẻ keep-alive phụ trên iOS trước khi thẻ MP3 chính phát để tránh xung đột AVAudioSession
      this.stopKeepAliveLoop();
    }

    this.callbacks = {
      onPlay: options.onPlay,
      onPause: options.onPause,
      onNext: options.onNext,
      onPrev: options.onPrev,
    };

    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      try {
        this.updateMetadata(options.title, options.artist, options.coverImage, options.album);
        navigator.mediaSession.playbackState = 'playing';
        this.registerMediaSessionHandlers();
      } catch (e) {
        console.warn('MediaSession error:', e);
      }
    }

    if (!this.wakeLock && typeof navigator !== 'undefined' && 'wakeLock' in navigator && (navigator as any).wakeLock?.request) {
      try {
        this.wakeLock = await (navigator as any).wakeLock.request('screen');
      } catch {}
    }
  }

  /**
   * Đồng bộ trạng thái playbackState ('playing' | 'paused' | 'none') cho MediaSession trên iOS/Android
   */
  public setPlaybackState(state: MediaSessionPlaybackState) {
    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      try {
        navigator.mediaSession.playbackState = state;
      } catch {}
    }
  }

  /**
   * Tạm dừng phiên audio nền (vẫn giữ metadata & nút Next/Prev trên màn hình khóa)
   */
  public pauseBackgroundPlayback() {
    this.isSessionActive = false;
    this.stopKeepAliveLoop();
    this.setPlaybackState('paused');

    if (this.wakeLock) {
      this.wakeLock.release().catch(() => {});
      this.wakeLock = null;
    }
  }

  /**
   * Chỉ tắt hẳn MediaSession khi độc giả chủ động bấm Đóng trình phát
   */
  public stopBackgroundPlayback() {
    this.isSessionActive = false;
    this.stopKeepAliveLoop();
    this.lastMetadataKey = '';
    this.setPlaybackState('none');

    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      const safeClear = (action: MediaSessionAction) => {
        try {
          navigator.mediaSession.setActionHandler(action, null);
        } catch {}
      };
      safeClear('play');
      safeClear('pause');
      safeClear('previoustrack');
      safeClear('nexttrack');
      try {
        navigator.mediaSession.metadata = null;
      } catch {}
    }

    if (this.wakeLock) {
      this.wakeLock.release().catch(() => {});
      this.wakeLock = null;
    }
  }

  private inferImageMimeType(url: string): string {
    const clean = (url || '').split('?')[0].split('#')[0].toLowerCase();
    if (clean.endsWith('.png')) return 'image/png';
    if (clean.endsWith('.webp')) return 'image/webp';
    if (clean.endsWith('.gif')) return 'image/gif';
    if (clean.endsWith('.avif')) return 'image/avif';
    if (clean.endsWith('.svg')) return 'image/svg+xml';
    return 'image/jpeg';
  }

  private resolveAbsoluteHttpsUrl(pathOrUrl?: string): string {
    const raw = (pathOrUrl || '').trim();
    if (!raw) return '';
    if (/^https:\/\//i.test(raw)) return raw;
    if (/^http:\/\//i.test(raw)) {
      if (typeof window !== 'undefined' && window.location?.protocol === 'https:') {
        return raw.replace(/^http:\/\//i, 'https://');
      }
      return raw;
    }
    if (raw.startsWith('//')) {
      return `https:${raw}`;
    }
    if (typeof window !== 'undefined' && window.location?.origin) {
      try {
        return new URL(raw, window.location.origin).href;
      } catch {
        const normalizedPath = raw.startsWith('/') ? raw : `/${raw}`;
        return `${window.location.origin}${normalizedPath}`;
      }
    }
    return '';
  }

  /**
   * Cập nhật thông tin truyện / chương trên thanh nổi & màn hình khóa điện thoại:
   * - title: Tên chương hiện tại
   * - artist: Tên truyện (kèm tên giọng đọc)
   * - artwork: BẮT BUỘC dùng URL tuyệt đối của ảnh bìa truyện hiện tại với đủ sizes 96/128/256/512 & đúng MIME type;
   *   chỉ dùng logo web nếu truyện thực sự không có ảnh bìa.
   */
  public updateMetadata(
    title: string,
    artist: string,
    coverImage?: string,
    album = 'Đạo Tâm'
  ) {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;

    const validCover = this.resolveAbsoluteHttpsUrl(coverImage);
    const fallbackLogo = this.resolveAbsoluteHttpsUrl('/logo.png') || this.resolveAbsoluteHttpsUrl('/manifest-icon-512.png');
    const artworkSrc = validCover || fallbackLogo;
    const artworkType = validCover ? this.inferImageMimeType(validCover) : 'image/png';

    const key = `${title}:::${artist}:::${artworkSrc}:::${album}`;
    if (this.lastMetadataKey === key) return;
    this.lastMetadataKey = key;

    const artwork: MediaImage[] = artworkSrc
      ? [
          { src: artworkSrc, sizes: '96x96', type: artworkType },
          { src: artworkSrc, sizes: '128x128', type: artworkType },
          { src: artworkSrc, sizes: '256x256', type: artworkType },
          { src: artworkSrc, sizes: '512x512', type: artworkType },
        ]
      : [];

    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: title || 'Đang phát Audio',
        artist: artist || 'Đạo Tâm',
        album: album || 'Đạo Tâm',
        artwork,
      });
    } catch (err) {
      console.warn('[MediaSession] Không thể cập nhật metadata:', err);
    }
  }

  public updatePositionState(duration: number, position: number, playbackRate: number) {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession as any;
    if (typeof ms.setPositionState !== 'function') return;
    if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(position)) return;
    try {
      ms.setPositionState({
        duration,
        playbackRate: Math.max(0.5, Math.min(3.5, playbackRate || 1.0)),
        position: Math.max(0, Math.min(duration, position)),
      });
    } catch {}
  }
}

export const backgroundAudioManager = new BackgroundAudioManager();

