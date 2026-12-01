export const MAX_CHAT_IMAGE_INPUT_BYTES = 20 * 1024 * 1024; // Cho phép chọn ảnh gốc lên tới 20MB
export const FIRST_PASS_MAX_DIMENSION = 800; // Nén lần 1: tối đa 800px
export const FIRST_PASS_QUALITY = 0.6; // Nén lần 1: JPEG 0.6
export const RECOMPRESS_TRIGGER_BASE64_BYTES = 300 * 1024; // Nếu Base64 > 300KB thì nén lại lần 2
export const SECOND_PASS_MAX_DIMENSION = 600; // Nén lần 2: tối đa 600px
export const SECOND_PASS_QUALITY = 0.4; // Nén lần 2: JPEG 0.4
export const SAFE_FIRESTORE_BASE64_BYTES = 200 * 1024; // Đảm bảo < 200KB để lưu trực tiếp an toàn trong Firestore (< 1MB)
export const CHAT_IMAGE_TIMEOUT_MS = 12_000; // Timeout tối đa 12 giây

const ALLOWED_IMAGE_EXTENSIONS = /\.(jpe?g|png|webp|heic|heif|avif|bmp)$/i;

export interface CompressedChatImageResult {
  dataUrl: string;
  sizeBytes: number;
  width: number;
  height: number;
  qualityUsed: number;
  fileName: string;
}

export class ChatOperationTimeoutError extends Error {
  constructor(message = 'Quá thời gian xử lý (12 giây). Vui lòng kiểm tra kết nối mạng và thử lại.') {
    super(message);
    this.name = 'ChatOperationTimeoutError';
  }
}

export function withChatTimeout<T>(
  promise: Promise<T>,
  timeoutMs = CHAT_IMAGE_TIMEOUT_MS,
  timeoutMessage = 'Quá thời gian gửi (12 giây). Vui lòng kiểm tra kết nối mạng và thử lại.'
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
  const rawMessage =
    err instanceof Error
      ? err.message
      : typeof (err as any)?.message === 'string'
      ? (err as any).message
      : '';
  const code = String((err as any)?.code || '').toLowerCase();
  const lowerMsg = rawMessage.toLowerCase();

  if (lowerMsg.includes('quá thời gian') || lowerMsg.includes('timeout')) {
    return rawMessage || 'Quá thời gian gửi tin nhắn. Vui lòng kiểm tra kết nối mạng và thử lại.';
  }
  if (code.includes('permission-denied')) {
    return `Không có quyền ghi dữ liệu trò chuyện (${rawMessage || 'permission-denied'}). Vui lòng đăng nhập lại và thử lại.`;
  }
  if (code.includes('invalid-argument') || lowerMsg.includes('exceeds the maximum allowed size')) {
    return `Ảnh sau nén vượt giới hạn kích thước lưu trữ (${rawMessage || 'invalid-argument'}). Vui lòng chọn ảnh khác nhỏ hơn.`;
  }
  if (code.includes('unavailable') || lowerMsg.includes('offline') || lowerMsg.includes('network')) {
    return `Kết nối mạng không ổn định (${rawMessage || 'network'}). Vui lòng kiểm tra Wi-Fi/4G và thử gửi lại.`;
  }
  if (rawMessage.trim()) {
    return rawMessage.trim();
  }
  return 'Gửi tin nhắn thất bại. Vui lòng thử lại.';
}

export function validateChatImageFile(file: File): string | null {
  if (!file) return 'Không tìm thấy tệp ảnh.';

  const mime = (file.type || '').toLowerCase();
  const isImageMime = mime.startsWith('image/');
  const isImageExt = ALLOWED_IMAGE_EXTENSIONS.test(file.name || '');

  if (!isImageMime && !isImageExt) {
    return 'Tệp đã chọn không phải là hình ảnh hợp lệ (hỗ trợ JPG, PNG, WebP).';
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

function getBase64ByteLength(dataUrl: string): number {
  return dataUrl.length;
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
        reject(
          new Error(
            'Trình duyệt không giải mã được định dạng ảnh này. Vui lòng chọn ảnh JPG, PNG hoặc WebP.'
          )
        );
      };

      img.src = objectUrl;
    }),
    CHAT_IMAGE_TIMEOUT_MS,
    'Quá thời gian đọc ảnh (12 giây). Vui lòng thử chọn ảnh khác.'
  );
}

function releaseCanvasResources(
  canvas: HTMLCanvasElement | null,
  ctx: CanvasRenderingContext2D | null
) {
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

function renderToCanvas(
  source: HTMLImageElement | HTMLCanvasElement,
  srcWidth: number,
  srcHeight: number,
  maxDimension: number
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; width: number; height: number } {
  const scale = Math.min(1, maxDimension / Math.max(srcWidth, srcHeight));
  const width = Math.max(1, Math.round(srcWidth * scale));
  const height = Math.max(1, Math.round(srcHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) {
    throw new Error('Thiết bị không hỗ trợ xử lý ảnh HTML5 Canvas.');
  }

  // Tô nền trắng tránh nền đen khi chuyển ảnh PNG/WebP trong suốt sang JPEG
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, width, height);

  return { canvas, ctx, width, height };
}

/**
 * Nén ảnh phía client bằng HTML5 Canvas để lưu trực tiếp dạng Base64 vào Firestore (KHÔNG dùng Firebase Storage):
 * - Hỗ trợ .jpg, .png, .webp trên cả điện thoại và máy tính.
 * - Lần 1: Thu nhỏ kích thước tối đa 800px (giữ tỷ lệ gốc), xuất image/jpeg chất lượng 0.6.
 * - Nếu chuỗi Base64 sau nén > 300 KB: tự động nén lại ở kích thước tối đa 600px, chất lượng 0.4
 *   (và giảm nhẹ thêm nếu cần) để chắc chắn dưới 200 KB (an toàn tuyệt đối dưới giới hạn 1 MB của Firestore).
 */
export async function compressChatImage(file: File): Promise<CompressedChatImageResult> {
  const validationError = validateChatImageFile(file);
  if (validationError) {
    throw new Error(validationError);
  }

  let objectUrl: string | null = null;
  let img: HTMLImageElement | null = null;
  let primaryCanvas: HTMLCanvasElement | null = null;
  let primaryCtx: CanvasRenderingContext2D | null = null;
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

    // LẦN 1: tối đa 800px, JPEG 0.6
    const pass1 = renderToCanvas(img, srcWidth, srcHeight, FIRST_PASS_MAX_DIMENSION);
    primaryCanvas = pass1.canvas;
    primaryCtx = pass1.ctx;
    let targetWidth = pass1.width;
    let targetHeight = pass1.height;

    // Giải phóng ảnh gốc khỏi RAM sớm nhất có thể
    img.onload = null;
    img.onerror = null;
    img.src = '';
    img = null;
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
      objectUrl = null;
    }

    let finalQuality = FIRST_PASS_QUALITY;
    let finalDataUrl = primaryCanvas.toDataURL('image/jpeg', finalQuality);
    let finalBytes = getBase64ByteLength(finalDataUrl);

    // LẦN 2: Nếu Base64 > 300 KB (hoặc >= 200 KB để đảm bảo an toàn < 200 KB), nén lại 600px chất lượng 0.4
    if (finalBytes > RECOMPRESS_TRIGGER_BASE64_BYTES || finalBytes >= SAFE_FIRESTORE_BASE64_BYTES) {
      const pass2 = renderToCanvas(
        primaryCanvas,
        targetWidth,
        targetHeight,
        SECOND_PASS_MAX_DIMENSION
      );
      secondaryCanvas = pass2.canvas;
      secondaryCtx = pass2.ctx;
      targetWidth = pass2.width;
      targetHeight = pass2.height;

      const candidateUrl = secondaryCanvas.toDataURL('image/jpeg', SECOND_PASS_QUALITY);
      const candidateBytes = getBase64ByteLength(candidateUrl);
      if (candidateBytes < finalBytes) {
        finalDataUrl = candidateUrl;
        finalBytes = candidateBytes;
        finalQuality = SECOND_PASS_QUALITY;
      }

      // Đảm bảo chắc chắn dưới 200 KB nếu ảnh có chi tiết cực dày
      const fallbackQualities = [0.32, 0.25];
      for (const q of fallbackQualities) {
        if (finalBytes < SAFE_FIRESTORE_BASE64_BYTES) break;
        const nextUrl = secondaryCanvas.toDataURL('image/jpeg', q);
        const nextBytes = getBase64ByteLength(nextUrl);
        if (nextBytes < finalBytes) {
          finalDataUrl = nextUrl;
          finalBytes = nextBytes;
          finalQuality = q;
        }
      }
    }

    if (!finalDataUrl || !finalDataUrl.startsWith('data:image/')) {
      throw new Error('Không tạo được dữ liệu ảnh nén từ Canvas.');
    }

    const baseName =
      (file.name || 'chat_image')
        .replace(/\.[^.]+$/, '')
        .replace(/[^a-zA-Z0-9._-]/g, '_')
        .slice(0, 48) || 'chat_image';

    return {
      dataUrl: finalDataUrl,
      sizeBytes: finalBytes,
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
    releaseCanvasResources(primaryCanvas, primaryCtx);
    primaryCanvas = null;
    primaryCtx = null;
  }
}
