import { compressJpeg800WithTargetKb } from './imageCompressor';

export const MAX_CHAT_IMAGE_INPUT_BYTES = 20 * 1024 * 1024; // Cho phép chọn ảnh gốc lên tới 20MB
export const FIRST_PASS_MAX_DIMENSION = 800; // Nén lần 1: chiều rộng tối đa 800px
export const FIRST_PASS_QUALITY = 0.6; // Nén lần 1: JPEG 0.6
export const RECOMPRESS_TRIGGER_BASE64_BYTES = 70 * 1024; // Nếu > 70KB thì hạ chất lượng xuống 0.45
export const SECOND_PASS_MAX_DIMENSION = 600; // Lưới an toàn phụ nếu vẫn vượt ngưỡng lớn
export const SECOND_PASS_QUALITY = 0.45; // Nén lần 2: JPEG 0.45
export const SAFE_FIRESTORE_BASE64_BYTES = 190 * 1024; // Đảm bảo an toàn tuyệt đối dưới 1MB Firestore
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

/**
 * Nén ảnh phía client bằng HTML5 Canvas để lưu trực tiếp dạng Base64 vào Firestore (KHÔNG dùng Firebase Storage):
 * - Thu nhỏ chiều rộng tối đa 800px (giữ tỷ lệ gốc), xuất image/jpeg chất lượng 0.6.
 * - Nếu > 70 KB: tự động hạ chất lượng xuống 0.45 (và có lưới an toàn nếu vẫn quá lớn).
 */
export async function compressChatImage(file: File): Promise<CompressedChatImageResult> {
  const validationError = validateChatImageFile(file);
  if (validationError) {
    throw new Error(validationError);
  }

  const compressed = await compressJpeg800WithTargetKb(file);

  const baseName =
    (file.name || 'chat_image')
      .replace(/\.[^.]+$/, '')
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .slice(0, 48) || 'chat_image';

  return {
    dataUrl: compressed.dataUrl,
    sizeBytes: compressed.sizeBytes,
    width: compressed.width,
    height: compressed.height,
    qualityUsed: compressed.qualityUsed,
    fileName: `${baseName}.jpg`,
  };
}
