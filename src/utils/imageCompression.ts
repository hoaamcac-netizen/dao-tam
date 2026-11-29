export const MAX_CHAT_IMAGE_INPUT_BYTES = 20 * 1024 * 1024; // Cho phép chọn ảnh gốc lên tới 20MB
export const TARGET_COMPRESSED_IMAGE_BYTES = 120 * 1024; // Mục tiêu sau nén < 120KB
export const MAX_CHAT_IMAGE_DIMENSION = 800; // maxWidth / maxHeight <= 800px
export const CHAT_IMAGE_TIMEOUT_MS = 10_000; // Timeout tối đa 10 giây

const ALLOWED_IMAGE_EXTENSIONS = /\.(jpe?g|png|webp|heic|heif|avif|bmp)$/i;
const COMPRESSION_QUALITIES = [0.6, 0.4] as const;

export interface CompressedChatImageResult {
  blob: Blob;
  sizeBytes: number;
  width: number;
  height: number;
  qualityUsed: number;
  fileName: string;
}

export class ChatOperationTimeoutError extends Error {
  constructor(message = 'Quá thời gian xử lý (10 giây). Vui lòng kiểm tra kết nối mạng và thử lại.') {
    super(message);
    this.name = 'ChatOperationTimeoutError';
  }
}

export function withChatTimeout<T>(
  promise: Promise<T>,
  timeoutMs = CHAT_IMAGE_TIMEOUT_MS,
  timeoutMessage = 'Quá thời gian gửi (10 giây). Vui lòng kiểm tra kết nối mạng và thử lại.'
): Promise<T> {
  let timerId: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timerId = setTimeout(() => {
      reject(new ChatOperationTimeoutError(timeoutMessage));
    }, timeoutMs);
  });

  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
  });
}

export function formatLiveChatSendError(err: unknown): string {
  if (err instanceof ChatOperationTimeoutError) {
    return err.message;
  }
  const code = String((err as any)?.code || '').toLowerCase();
  const message = String((err as any)?.message || '').toLowerCase();

  if (message.includes('quá thời gian') || message.includes('timeout')) {
    return (err as any)?.message || 'Quá thời gian gửi (10 giây). Vui lòng kiểm tra kết nối mạng và thử lại.';
  }
  if (code.includes('storage/unauthorized') || code.includes('permission-denied')) {
    return 'Không có quyền tải ảnh lên máy chủ. Vui lòng đăng nhập lại hoặc báo Admin kiểm tra quyền Storage.';
  }
  if (code.includes('storage/retry-limit-exceeded') || code.includes('storage/canceled')) {
    return 'Kết nối tải ảnh bị gián đoạn hoặc quá thời gian chờ (10 giây). Vui lòng thử lại.';
  }
  if (code.includes('storage/')) {
    return `Lỗi tải ảnh lên máy chủ (${(err as any)?.code || 'Storage'}). Vui lòng thử lại.`;
  }
  if (code.includes('unavailable') || message.includes('offline') || message.includes('network')) {
    return 'Không có kết nối mạng ổn định. Vui lòng kiểm tra Wi-Fi/4G và thử gửi lại.';
  }
  if ((err as any)?.message && typeof (err as any).message === 'string') {
    return (err as any).message;
  }
  return 'Gửi tin nhắn thất bại. Vui lòng thử lại.';
}

export function validateChatImageFile(file: File): string | null {
  if (!file) return 'Không tìm thấy tệp ảnh.';

  const mime = (file.type || '').toLowerCase();
  const isImageMime = mime.startsWith('image/');
  const isImageExt = ALLOWED_IMAGE_EXTENSIONS.test(file.name || '');

  if (!isImageMime && !isImageExt) {
    return 'Tệp đã chọn không phải là hình ảnh hợp lệ (chỉ hỗ trợ JPG, PNG, WebP, ảnh chụp điện thoại).';
  }

  if (file.size > MAX_CHAT_IMAGE_INPUT_BYTES) {
    return 'Ảnh gốc vượt quá 20MB. Vui lòng chọn ảnh có dung lượng nhỏ hơn 20MB.';
  }

  return null;
}

export function formatImageSizeLabel(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function canvasToJpegBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return withChatTimeout(
    new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          if (blob) {
            resolve(blob);
          } else {
            reject(new Error('Không thể xuất dữ liệu ảnh JPEG từ Canvas.'));
          }
        },
        'image/jpeg',
        quality
      );
    }),
    CHAT_IMAGE_TIMEOUT_MS,
    'Quá thời gian nén ảnh (10 giây). Vui lòng chọn ảnh nhỏ hơn hoặc thử lại.'
  );
}

function loadImageFromObjectUrl(objectUrl: string): Promise<HTMLImageElement> {
  return withChatTimeout(
    new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.decoding = 'async';

      img.onload = async () => {
        try {
          if (typeof img.decode === 'function') {
            await img.decode().catch(() => {});
          }
        } catch {
          // Bỏ qua nếu trình duyệt không hỗ trợ decode() sau onload
        }
        resolve(img);
      };

      img.onerror = () => {
        reject(new Error('Trình duyệt không giải mã được định dạng ảnh này. Vui lòng chọn ảnh JPG/PNG/WebP.'));
      };

      img.src = objectUrl;
    }),
    CHAT_IMAGE_TIMEOUT_MS,
    'Quá thời gian đọc ảnh (10 giây). Vui lòng thử chọn ảnh khác.'
  );
}

function releaseCanvasResources(canvas: HTMLCanvasElement | null, ctx: CanvasRenderingContext2D | null) {
  if (ctx && canvas) {
    try {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    } catch {}
  }
  if (canvas) {
    canvas.width = 0;
    canvas.height = 0;
  }
}

/**
 * Nén ảnh phía client bằng HTML5 Canvas (hỗ trợ cả iPhone Safari & Android Chrome):
 * - Thu nhỏ kích thước tối đa 800px, giữ đúng tỷ lệ gốc.
 * - Nén sang JPEG chất lượng 0.6 -> tự giảm xuống 0.4 nếu vẫn > 120KB (và hạ nhẹ kích thước nếu vẫn vượt).
 * - Giải phóng triệt để objectUrl và canvas tạm sau khi nén xong để tránh lag máy.
 */
export async function compressChatImage(file: File): Promise<CompressedChatImageResult> {
  const validationError = validateChatImageFile(file);
  if (validationError) {
    throw new Error(validationError);
  }

  let objectUrl: string | null = null;
  let img: HTMLImageElement | null = null;
  let canvas: HTMLCanvasElement | null = null;
  let ctx: CanvasRenderingContext2D | null = null;
  let secondaryCanvas: HTMLCanvasElement | null = null;
  let secondaryCtx: CanvasRenderingContext2D | null = null;

  try {
    objectUrl = URL.createObjectURL(file);
    img = await loadImageFromObjectUrl(objectUrl);

    const srcWidth = img.naturalWidth || img.width;
    const srcHeight = img.naturalHeight || img.height;

    if (!srcWidth || !srcHeight) {
      throw new Error('Không đọc được kích thước ảnh. Vui lòng chọn lại ảnh khác.');
    }

    const scale = Math.min(1, MAX_CHAT_IMAGE_DIMENSION / Math.max(srcWidth, srcHeight));
    let targetWidth = Math.max(1, Math.round(srcWidth * scale));
    let targetHeight = Math.max(1, Math.round(srcHeight * scale));

    canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;

    ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) {
      throw new Error('Thiết bị không hỗ trợ xử lý ảnh Canvas.');
    }

    // Tô nền trắng tránh nền đen khi chuyển ảnh PNG/WebP trong suốt sang JPEG
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

    // Giải phóng ngay ảnh nguồn khỏi bộ nhớ sau khi vẽ lên canvas
    img.onload = null;
    img.onerror = null;
    img.src = '';
    img = null;
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
      objectUrl = null;
    }

    let finalBlob: Blob | null = null;
    let finalQuality: number = COMPRESSION_QUALITIES[0];

    for (const quality of COMPRESSION_QUALITIES) {
      const candidateBlob = await canvasToJpegBlob(canvas, quality);
      finalBlob = candidateBlob;
      finalQuality = quality;
      if (candidateBlob.size < TARGET_COMPRESSED_IMAGE_BYTES) {
        break;
      }
    }

    // Nếu ảnh chi tiết phức tạp vẫn >= 120KB ở 0.4, giảm nhẹ thêm độ phân giải (<= 600px) để đảm bảo < 120KB
    if (finalBlob && finalBlob.size >= TARGET_COMPRESSED_IMAGE_BYTES) {
      const reducedMax = 600;
      const reducedScale = Math.min(1, reducedMax / Math.max(targetWidth, targetHeight));
      if (reducedScale < 1) {
        const w2 = Math.max(1, Math.round(targetWidth * reducedScale));
        const h2 = Math.max(1, Math.round(targetHeight * reducedScale));
        secondaryCanvas = document.createElement('canvas');
        secondaryCanvas.width = w2;
        secondaryCanvas.height = h2;
        secondaryCtx = secondaryCanvas.getContext('2d', { alpha: false });
        if (secondaryCtx) {
          secondaryCtx.fillStyle = '#ffffff';
          secondaryCtx.fillRect(0, 0, w2, h2);
          secondaryCtx.imageSmoothingEnabled = true;
          secondaryCtx.imageSmoothingQuality = 'high';
          secondaryCtx.drawImage(canvas, 0, 0, w2, h2);
          const candidateReduced = await canvasToJpegBlob(secondaryCanvas, 0.4);
          if (candidateReduced.size < finalBlob.size) {
            finalBlob = candidateReduced;
            finalQuality = 0.4;
            targetWidth = w2;
            targetHeight = h2;
          }
          if (candidateReduced.size >= TARGET_COMPRESSED_IMAGE_BYTES) {
            const candidateLowerQ = await canvasToJpegBlob(secondaryCanvas, 0.3);
            if (candidateLowerQ.size < finalBlob.size) {
              finalBlob = candidateLowerQ;
              finalQuality = 0.3;
            }
          }
        }
      } else {
        const candidateLowerQ = await canvasToJpegBlob(canvas, 0.3);
        if (candidateLowerQ.size < finalBlob.size) {
          finalBlob = candidateLowerQ;
          finalQuality = 0.3;
        }
      }
    }

    if (!finalBlob) {
      throw new Error('Không tạo được tệp ảnh nén.');
    }

    const baseName =
      (file.name || 'chat_image')
        .replace(/\.[^.]+$/, '')
        .replace(/[^a-zA-Z0-9._-]/g, '_')
        .slice(0, 48) || 'chat_image';

    return {
      blob: finalBlob,
      sizeBytes: finalBlob.size,
      width: targetWidth,
      height: targetHeight,
      qualityUsed: finalQuality,
      fileName: `${baseName}.jpg`,
    };
  } finally {
    if (img) {
      img.onload = null;
      img.onerror = null;
      img.src = '';
      img = null;
    }
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
      objectUrl = null;
    }
    releaseCanvasResources(secondaryCanvas, secondaryCtx);
    secondaryCanvas = null;
    secondaryCtx = null;
    releaseCanvasResources(canvas, ctx);
    canvas = null;
    ctx = null;
  }
}
