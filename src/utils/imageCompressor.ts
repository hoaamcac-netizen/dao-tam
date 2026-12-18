export const IMAGE_COMPRESSION_TIMEOUT_MS = 12_000;
export const MAX_IMAGE_INPUT_BYTES = 20 * 1024 * 1024;
export const CHAT_AND_BILL_MAX_WIDTH = 800;
export const CHAT_AND_BILL_PRIMARY_QUALITY = 0.6;
export const CHAT_AND_BILL_FALLBACK_QUALITY = 0.45;
export const CHAT_AND_BILL_TARGET_MAX_BYTES = 70 * 1024; // ~70 KB
export const SAFETY_FIRESTORE_MAX_BYTES = 190 * 1024;

export const COVER_MAX_WIDTH = 320;
export const COVER_QUALITY = 0.65;

const ALLOWED_IMAGE_EXTENSIONS = /\.(jpe?g|png|webp|heic|heif|avif|bmp)$/i;

export interface CompressedImageMeta {
  dataUrl: string;
  sizeBytes: number;
  width: number;
  height: number;
  qualityUsed: number;
  mimeType: string;
}

export function validateImageFileInput(file: File): string | null {
  if (!file) return 'Không tìm thấy tệp ảnh.';
  const mime = (file.type || '').toLowerCase();
  const isImageMime = mime.startsWith('image/');
  const isImageExt = ALLOWED_IMAGE_EXTENSIONS.test(file.name || '');
  if (!isImageMime && !isImageExt) {
    return 'Tệp đã chọn không phải là hình ảnh hợp lệ (hỗ trợ JPG, PNG, WebP).';
  }
  if (file.size > MAX_IMAGE_INPUT_BYTES) {
    return 'Ảnh gốc vượt quá 20MB. Vui lòng chọn ảnh có dung lượng nhỏ hơn 20MB.';
  }
  return null;
}

export function estimateDataUrlBinaryBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return dataUrl.length;
  const base64 = dataUrl.slice(commaIdx + 1);
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((base64.length * 3) / 4) - padding);
}

function loadImageWithTimeout(objectUrl: string): Promise<HTMLImageElement> {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    let settled = false;
    const img = new Image();
    img.decoding = 'async';

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      img.onload = null;
      img.onerror = null;
      reject(new Error('Quá thời gian đọc ảnh (12 giây). Vui lòng thử chọn ảnh khác.'));
    }, IMAGE_COMPRESSION_TIMEOUT_MS);

    img.onload = async () => {
      if (settled) return;
      try {
        if (typeof img.decode === 'function') {
          await img.decode().catch(() => {});
        }
      } catch {
        // Bỏ qua nếu trình duyệt không hỗ trợ decode() sau onload
      }
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(img);
    };

    img.onerror = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(
        new Error(
          'Trình duyệt không giải mã được định dạng ảnh này. Vui lòng chọn ảnh JPG, PNG hoặc WebP.'
        )
      );
    };

    img.src = objectUrl;
  });
}

function releaseCanvas(canvas: HTMLCanvasElement | null, ctx: CanvasRenderingContext2D | null) {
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

function drawResizedCanvas(
  source: HTMLImageElement | HTMLCanvasElement,
  srcWidth: number,
  srcHeight: number,
  maxWidth: number,
  fillWhiteBackground: boolean
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; width: number; height: number } {
  const scale = srcWidth > maxWidth ? maxWidth / srcWidth : 1;
  const width = Math.max(1, Math.round(srcWidth * scale));
  const height = Math.max(1, Math.round(srcHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d', { alpha: !fillWhiteBackground });
  if (!ctx) {
    throw new Error('Thiết bị không hỗ trợ xử lý ảnh HTML5 Canvas.');
  }

  if (fillWhiteBackground) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, width, height);

  return { canvas, ctx, width, height };
}

/**
 * Nén ảnh bìa truyện khi upload từ máy:
 * - Chiều rộng tối đa 320px (giữ đúng tỷ lệ gốc)
 * - Xuất image/webp chất lượng 0.65 (tự fallback sang image/jpeg 0.65 nếu trình duyệt không hỗ trợ WebP)
 * - Dung lượng đầu ra ~15-25 KB
 */
export async function compressCoverImageFile(file: File): Promise<string> {
  const validationError = validateImageFileInput(file);
  if (validationError) {
    throw new Error(validationError);
  }

  let objectUrl: string | null = null;
  let img: HTMLImageElement | null = null;
  let webpCanvas: HTMLCanvasElement | null = null;
  let webpCtx: CanvasRenderingContext2D | null = null;
  let jpegCanvas: HTMLCanvasElement | null = null;
  let jpegCtx: CanvasRenderingContext2D | null = null;

  try {
    objectUrl = URL.createObjectURL(file);
    img = await loadImageWithTimeout(objectUrl);

    const srcWidth = img.naturalWidth || img.width;
    const srcHeight = img.naturalHeight || img.height;
    if (!srcWidth || !srcHeight) {
      throw new Error('Không đọc được kích thước ảnh bìa. Vui lòng chọn ảnh khác.');
    }

    const rendered = drawResizedCanvas(img, srcWidth, srcHeight, COVER_MAX_WIDTH, false);
    webpCanvas = rendered.canvas;
    webpCtx = rendered.ctx;

    const webpUrl = webpCanvas.toDataURL('image/webp', COVER_QUALITY);
    if (webpUrl && webpUrl.startsWith('data:image/webp')) {
      return webpUrl;
    }

    // Fallback sang image/jpeg 0.65 có nền trắng nếu trình duyệt không hỗ trợ xuất WebP
    const jpegRendered = drawResizedCanvas(webpCanvas, rendered.width, rendered.height, COVER_MAX_WIDTH, true);
    jpegCanvas = jpegRendered.canvas;
    jpegCtx = jpegRendered.ctx;
    const jpegUrl = jpegCanvas.toDataURL('image/jpeg', COVER_QUALITY);
    if (!jpegUrl || !jpegUrl.startsWith('data:image/')) {
      throw new Error('Không tạo được dữ liệu ảnh bìa nén từ Canvas.');
    }
    return jpegUrl;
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
    releaseCanvas(jpegCanvas, jpegCtx);
    releaseCanvas(webpCanvas, webpCtx);
  }
}

/**
 * Nén ảnh chuẩn JPEG dùng cho Live Chat & Ảnh Bill chuyển khoản:
 * - Chiều rộng tối đa 800px (giữ đúng tỷ lệ gốc)
 * - Xuất image/jpeg chất lượng 0.6
 * - Nếu kích thước > 70 KB: tự động hạ chất lượng xuống 0.45 (và giảm thêm kích thước nếu vẫn quá lớn để đảm bảo an toàn Firestore)
 */
export async function compressJpeg800WithTargetKb(file: File): Promise<CompressedImageMeta> {
  const validationError = validateImageFileInput(file);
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
    img = await loadImageWithTimeout(objectUrl);

    const srcWidth = img.naturalWidth || img.width;
    const srcHeight = img.naturalHeight || img.height;
    if (!srcWidth || !srcHeight) {
      throw new Error('Không đọc được kích thước ảnh. Vui lòng chọn lại ảnh khác.');
    }

    const pass1 = drawResizedCanvas(img, srcWidth, srcHeight, CHAT_AND_BILL_MAX_WIDTH, true);
    primaryCanvas = pass1.canvas;
    primaryCtx = pass1.ctx;
    let targetWidth = pass1.width;
    let targetHeight = pass1.height;

    img.onload = null;
    img.onerror = null;
    img.src = '';
    img = null;
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
      objectUrl = null;
    }

    let finalQuality = CHAT_AND_BILL_PRIMARY_QUALITY;
    let finalDataUrl = primaryCanvas.toDataURL('image/jpeg', finalQuality);
    let finalBytes = finalDataUrl.length;

    // Nếu chuỗi lưu Firestore > 70 KB thì hạ tiếp chất lượng xuống 0.45
    if (finalBytes > CHAT_AND_BILL_TARGET_MAX_BYTES) {
      const loweredUrl = primaryCanvas.toDataURL('image/jpeg', CHAT_AND_BILL_FALLBACK_QUALITY);
      if (loweredUrl && loweredUrl.length < finalBytes) {
        finalDataUrl = loweredUrl;
        finalBytes = loweredUrl.length;
        finalQuality = CHAT_AND_BILL_FALLBACK_QUALITY;
      }
    }

    // Lưới an toàn phụ nếu ảnh quá dài/chi tiết vượt ngưỡng 190 KB
    if (finalBytes > SAFETY_FIRESTORE_MAX_BYTES) {
      const pass2 = drawResizedCanvas(primaryCanvas, targetWidth, targetHeight, 600, true);
      secondaryCanvas = pass2.canvas;
      secondaryCtx = pass2.ctx;
      targetWidth = pass2.width;
      targetHeight = pass2.height;

      for (const q of [0.45, 0.35, 0.25]) {
        const candidate = secondaryCanvas.toDataURL('image/jpeg', q);
        if (candidate && candidate.length < finalBytes) {
          finalDataUrl = candidate;
          finalBytes = candidate.length;
          finalQuality = q;
        }
        if (finalBytes <= SAFETY_FIRESTORE_MAX_BYTES) break;
      }
    }

    if (!finalDataUrl || !finalDataUrl.startsWith('data:image/')) {
      throw new Error('Không tạo được dữ liệu ảnh nén từ Canvas.');
    }

    return {
      dataUrl: finalDataUrl,
      sizeBytes: finalBytes,
      width: targetWidth,
      height: targetHeight,
      qualityUsed: finalQuality,
      mimeType: 'image/jpeg',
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
    releaseCanvas(secondaryCanvas, secondaryCtx);
    releaseCanvas(primaryCanvas, primaryCtx);
  }
}

export async function compressBillImageFile(file: File): Promise<string> {
  const res = await compressJpeg800WithTargetKb(file);
  return res.dataUrl;
}
