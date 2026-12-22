import React, { useState, useMemo } from 'react';
import { Novel, Chapter, UserProfile } from '../types';
import { calculateFullBookPricing, formatXu } from '../utils/rulesAndVoices';
import { checkIsAdmin } from '../firebase/config';
import { getDisplayAuthor } from '../utils/displayAuthor';
import {
  X,
  Lock,
  Coins,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  ShoppingBag,
} from 'lucide-react';

interface VipPurchaseModalProps {
  isOpen: boolean;
  onClose: () => void;
  novel: Novel;
  chapter: Chapter;
  user: UserProfile;
  onConfirmPurchase: (type: 'chapter' | 'full_book', price: number) => void | Promise<void>;
  onOpenTopUp: () => void;
  purchaseMode?: 'all' | 'full_book_only' | 'chapter_only';
}

export const VipPurchaseModal: React.FC<VipPurchaseModalProps> = ({
  isOpen,
  onClose,
  novel,
  chapter,
  user,
  onConfirmPurchase,
  onOpenTopUp,
  purchaseMode = 'all',
}) => {
  const isFullBookOnly = purchaseMode === 'full_book_only';
  const isChapterOnly = purchaseMode === 'chapter_only';

  const [selectedOption, setSelectedOption] = useState<'chapter' | 'full_book'>(() =>
    isFullBookOnly ? 'full_book' : isChapterOnly ? 'chapter' : 'chapter'
  );
  const [submittingType, setSubmittingType] = useState<'chapter' | 'full_book' | null>(null);

  // Tính giá trọn bộ / phần còn lại bằng hàm thuần trong useMemo (0 Firestore reads, 0 useEffect)
  const fullBookPricing = useMemo(
    () => calculateFullBookPricing(novel, user),
    [novel, user]
  );

  if (!isOpen) return null;

  const purchaseType: 'chapter' | 'full_book' = isFullBookOnly
    ? 'full_book'
    : isChapterOnly
    ? 'chapter'
    : selectedOption;

  const chapterPrice =
    typeof chapter.priceXu === 'number' && Number.isFinite(chapter.priceXu) && chapter.priceXu >= 0
      ? chapter.priceXu
      : 5;

  const fullBookFinalPrice = fullBookPricing.finalPrice;
  const displayTotalVipCount =
    fullBookPricing.totalVipChapters > 0
      ? fullBookPricing.totalVipChapters
      : Math.max(0, Number(novel.totalChapters || 0));

  const showQuickFullBookOption =
    !isFullBookOnly &&
    !fullBookPricing.hasFullBookAccess &&
    (fullBookPricing.hasPurchasedAnySingleChapter
      ? fullBookPricing.remainingVipChaptersCount > 0
      : fullBookFinalPrice > 0);

  const quickFullBookLabel = fullBookPricing.hasPurchasedAnySingleChapter
    ? `Mua trọn bộ phần còn lại (còn ${fullBookPricing.remainingVipChaptersCount} chương chưa mua) - ${formatXu(fullBookFinalPrice)} Xu`
    : `Mua trọn bộ (tất cả ${displayTotalVipCount} chương VIP) - ${formatXu(fullBookFinalPrice)} Xu`;

  const selectedPrice = purchaseType === 'chapter' ? chapterPrice : fullBookFinalPrice;
  const totalSpendableXu = parseFloat(((user.xuBalance || 0) + (user.authorEarnedXu || 0)).toFixed(2));
  const hasEnoughBalance = totalSpendableXu >= selectedPrice;
  const hasEnoughForFullBook = totalSpendableXu >= fullBookFinalPrice;
  const isSubmitting = submittingType !== null;

  const executePurchaseByType = async (targetType: 'chapter' | 'full_book', targetPrice: number) => {
    if (isSubmitting) return;
    if (totalSpendableXu < targetPrice) {
      onClose();
      onOpenTopUp();
      return;
    }
    setSubmittingType(targetType);
    try {
      await onConfirmPurchase(targetType, targetPrice);
      onClose();
    } catch (err) {
      console.error('Lỗi thanh toán VIP:', err);
    } finally {
      setSubmittingType(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 animate-in fade-in duration-150">
      <div
        className="w-full max-w-lg max-h-[92vh] overflow-y-auto bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-pink-100 dark:border-slate-700 p-5 sm:p-6 relative animate-in zoom-in-95 duration-200 text-slate-900 dark:text-white"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Header */}
        <div className="flex items-center justify-between pb-4 border-b border-pink-100 dark:border-slate-700">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-pink-100 dark:bg-pink-950/70 text-pink-600 dark:text-pink-300 flex items-center justify-center shadow-xs">
              {isFullBookOnly ? (
                <ShoppingBag className="w-5 h-5 text-pink-600 dark:text-pink-300" />
              ) : (
                <Lock className="w-5 h-5 text-pink-600 dark:text-pink-300" />
              )}
            </div>
            <div>
              <h3 className="font-serif text-lg font-black text-slate-900 dark:text-white">
                {isFullBookOnly
                  ? fullBookPricing.hasPurchasedAnySingleChapter
                    ? 'Mua Trọn Bộ Phần Còn Lại'
                    : 'Chốt Đơn Mua Trọn Bộ'
                  : 'Mở Khóa Tác Phẩm VIP'}
              </h3>
              <p className="text-xs text-pink-600 dark:text-pink-400 font-semibold flex items-center gap-1">
                <Sparkles className="w-3 h-3" />
                Hệ Thống Bản Quyền Đạo Tâm
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="p-2 text-slate-400 hover:text-slate-800 dark:hover:text-white rounded-full hover:bg-pink-50 dark:hover:bg-slate-700 transition-colors cursor-pointer disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Novel Information Card */}
        <div className="my-4 p-3.5 rounded-2xl bg-pink-50/60 dark:bg-slate-800/80 border border-pink-200 dark:border-slate-700 flex items-center gap-3.5">
          <img
            src={
              novel.coverImage ||
              'https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?auto=format&fit=crop&w=200&q=80'
            }
            alt={novel.title}
            className="w-13 h-18 rounded-xl object-cover flex-shrink-0 shadow-md border border-pink-200 dark:border-slate-700"
          />
          <div className="min-w-0 flex-1">
            <h4 className="font-bold text-sm text-slate-900 dark:text-white truncate">
              {novel.title}
            </h4>
            <div className="text-xs text-pink-700 dark:text-pink-300 font-bold mt-0.5">
              Tác giả: {getDisplayAuthor(novel.author, checkIsAdmin(user?.email))}
              {novel.editor ? ` • Editor: ${novel.editor}` : ''}
            </div>
            <div className="text-[11px] text-slate-600 dark:text-slate-300 font-medium mt-1 flex items-center gap-2 flex-wrap">
              <span>{novel.totalChapters} chương</span>
              <span>•</span>
              <span className="text-emerald-700 dark:text-emerald-400 font-bold flex items-center gap-1">
                <CheckCircle2 className="w-3 h-3 text-emerald-600 dark:text-emerald-400 inline" /> Đọc &amp; Nghe Audio vĩnh viễn
              </span>
            </div>
          </div>
        </div>

        {/* Purchase Options Selector */}
        <div className="space-y-3">
          {/* Option 1: Mua lẻ chương này */}
          {!isFullBookOnly && (
            <div
              onClick={() => {
                if (!isChapterOnly) setSelectedOption('chapter');
              }}
              className={`p-4 rounded-2xl border transition-all flex items-center justify-between gap-3 ${
                !isChapterOnly ? 'cursor-pointer' : ''
              } ${
                purchaseType === 'chapter'
                  ? 'bg-pink-50/90 dark:bg-slate-800 border-pink-500 shadow-sm ring-2 ring-pink-400'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 hover:border-pink-300'
              }`}
            >
              <div>
                <div className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2 flex-wrap">
                  <span>Chỉ Mua Chương {chapter.number}</span>
                  <span className="bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-[10px] px-2 py-0.5 rounded-full font-bold">
                    Chương lẻ
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                  Mở khóa vĩnh viễn nội dung chữ &amp; Audio của riêng chương này.
                </p>
              </div>
              <div className="text-right flex-shrink-0">
                <div className="font-extrabold text-base text-pink-600 dark:text-pink-400 flex items-center gap-1 justify-end">
                  <Coins className="w-4 h-4 text-pink-500 dark:text-pink-400" />
                  {formatXu(chapterPrice)} Xu
                </div>
              </div>
            </div>
          )}

          {/* Option 2: Mua trọn bộ / Phần còn lại (hiển thị dạng thẻ chi tiết ở chế độ all & full_book_only) */}
          {!isChapterOnly && (
            <div
              onClick={() => {
                if (!isFullBookOnly) setSelectedOption('full_book');
              }}
              className={`p-4 rounded-2xl border transition-all relative overflow-hidden ${
                isFullBookOnly
                  ? 'bg-pink-50/70 dark:bg-slate-800 border-pink-500 shadow-md ring-2 ring-pink-400'
                  : purchaseType === 'full_book'
                  ? 'bg-pink-50/70 dark:bg-slate-800 border-pink-500 shadow-sm ring-2 ring-pink-400 cursor-pointer'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 hover:border-pink-300 cursor-pointer'
              }`}
            >
              {!fullBookPricing.hasPurchasedAnySingleChapter && (
                <div className="absolute top-0 right-0 bg-gradient-to-r from-pink-600 to-rose-600 text-white font-extrabold text-[10px] px-3 py-1 rounded-bl-xl uppercase tracking-wider shadow-xs">
                  Ưu Đãi Trọn Bộ • Tiết Kiệm Nhất
                </div>
              )}

              <div className={fullBookPricing.hasPurchasedAnySingleChapter ? '' : 'pt-2'}>
                <div className="font-extrabold text-sm sm:text-base text-slate-900 dark:text-white flex items-center gap-2 flex-wrap">
                  <span>
                    {fullBookPricing.hasPurchasedAnySingleChapter
                      ? `Mua Trọn Bộ Phần Còn Lại (còn ${fullBookPricing.remainingVipChaptersCount} chương chưa mua)`
                      : `Mua Trọn Bộ (tất cả ${displayTotalVipCount} chương VIP)`}
                  </span>
                  {!fullBookPricing.hasPurchasedAnySingleChapter &&
                    fullBookPricing.initialDiscountPercent > 0 && (
                      <span className="bg-gradient-to-r from-rose-600 to-pink-600 text-white text-[10px] font-black px-2 py-0.5 rounded-full shadow-xs flex items-center gap-0.5">
                        Tiết kiệm {fullBookPricing.initialDiscountPercent}%
                      </span>
                    )}
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                  {fullBookPricing.hasPurchasedAnySingleChapter
                    ? 'Mở khóa toàn bộ các chương VIP chưa mua còn lại và các chương mới cập nhật trong tương lai.'
                    : `Mở khóa tất cả ${novel.totalChapters} chương hiện tại & toàn bộ các chương mới cập nhật trong tương lai.`}
                </p>

                {/* Pricing Breakdown */}
                <div className="mt-3 p-3 rounded-xl bg-white dark:bg-slate-900/90 border border-pink-200 dark:border-slate-700 text-xs space-y-1.5 shadow-xs">
                  {fullBookPricing.hasPurchasedAnySingleChapter ? (
                    <>
                      <div className="flex justify-between text-slate-600 dark:text-slate-300 font-medium">
                        <span>Chương VIP lẻ đã mua trước đó:</span>
                        <span className="font-bold text-slate-800 dark:text-slate-100">
                          {fullBookPricing.purchasedVipChaptersCount} / {displayTotalVipCount} chương
                        </span>
                      </div>
                      <div className="flex justify-between text-slate-600 dark:text-slate-300 font-medium">
                        <span>Số chương VIP chưa mua còn lại:</span>
                        <span className="font-bold text-pink-600 dark:text-pink-400">
                          {fullBookPricing.remainingVipChaptersCount} chương
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                        Vì bạn đã mua chương lẻ trước đó, giá thanh toán được tính bằng tổng giá của toàn bộ các chương VIP chưa mua còn lại (không áp dụng gói ưu đãi trọn bộ ban đầu).
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="flex justify-between text-slate-600 dark:text-slate-300 font-medium">
                        <span>Giá gói trọn bộ ưu đãi:</span>
                        {fullBookPricing.initialDiscountPercent > 0 ? (
                          <span>
                            <span className="line-through text-slate-400 mr-1.5">
                              {formatXu(fullBookPricing.baseFullBookPrice)} Xu
                            </span>
                            <span className="text-pink-600 dark:text-pink-400 font-bold">
                              {formatXu(fullBookPricing.initialPromoFullBookPrice)} Xu
                            </span>
                          </span>
                        ) : (
                          <span className="text-pink-600 dark:text-pink-400 font-bold">
                            {formatXu(fullBookPricing.initialPromoFullBookPrice)} Xu
                          </span>
                        )}
                      </div>
                      <div className="text-slate-500 dark:text-slate-400 italic text-[11px]">
                        (Áp dụng giá gói ưu đãi trọn bộ cho độc giả chưa mua chương lẻ nào)
                      </div>
                    </>
                  )}

                  <div className="flex justify-between text-slate-900 dark:text-white font-black pt-2 border-t border-pink-100 dark:border-slate-700 text-sm">
                    <span>Thực tế chốt đơn thanh toán:</span>
                    <span className="text-pink-600 dark:text-pink-400 text-base font-black flex items-center gap-1">
                      <Coins className="w-4 h-4 text-pink-500 dark:text-pink-400 inline" />
                      {formatXu(fullBookFinalPrice)} Xu
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Action Button & Balance Check */}
        <div className="mt-5 pt-4 border-t border-pink-100 dark:border-slate-700 space-y-3">
          {/* Wallet Balance Display */}
          <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-between text-xs sm:text-sm">
            <span className="text-slate-600 dark:text-slate-300 font-semibold">
              Số dư ví khả dụng của bạn:
            </span>
            <span className="font-black text-slate-900 dark:text-white flex items-center gap-1.5 text-sm sm:text-base">
              <Coins className="w-4 h-4 text-pink-500" />
              {formatXu(totalSpendableXu)} Xu
            </span>
          </div>

          {hasEnoughBalance ? (
            <button
              type="button"
              onClick={() => executePurchaseByType(purchaseType, selectedPrice)}
              disabled={isSubmitting}
              className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-pink-500 via-rose-500 to-pink-600 hover:from-pink-600 hover:to-rose-700 text-white font-extrabold text-sm sm:text-base shadow-lg shadow-pink-500/25 flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-60"
            >
              {submittingType === purchaseType ? (
                <>
                  <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  <span>Đang xử lý giao dịch...</span>
                </>
              ) : (
                <>
                  <ShoppingBag className="w-5 h-5 shrink-0" />
                  <span>
                    {purchaseType === 'full_book'
                      ? fullBookPricing.hasPurchasedAnySingleChapter
                        ? `Mua Trọn Bộ Phần Còn Lại (${formatXu(selectedPrice)} Xu)`
                        : `Chốt Đơn Mua Trọn Bộ (${formatXu(selectedPrice)} Xu)`
                      : `Mở Khóa Chương ${chapter.number} (${formatXu(selectedPrice)} Xu)`}
                  </span>
                </>
              )}
            </button>
          ) : (
            <div className="space-y-2.5">
              <div className="text-center text-xs text-rose-600 font-bold flex items-center justify-center gap-1.5 p-2.5 bg-rose-50 rounded-xl border border-rose-200">
                <AlertCircle className="w-4 h-4 text-rose-600 flex-shrink-0" />
                Số dư Xu không đủ (Cần {formatXu(selectedPrice)} Xu, hiện có {formatXu(totalSpendableXu)} Xu)
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenTopUp();
                }}
                className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-rose-600 to-pink-600 hover:from-rose-500 hover:to-pink-500 text-white font-extrabold text-sm shadow-lg shadow-rose-600/25 flex items-center justify-center gap-2 transition-all cursor-pointer"
              >
                <Coins className="w-4 h-4" />
                Nạp Thêm Xu Vào Ví Ngay
              </button>
            </div>
          )}

          {/* Nút mua nhanh Trọn Bộ / Phần còn lại ngay bên dưới nút Mua chương lẻ */}
          {showQuickFullBookOption && purchaseType === 'chapter' && (
            <div className="pt-1 space-y-1.5">
              <button
                type="button"
                onClick={() => executePurchaseByType('full_book', fullBookFinalPrice)}
                disabled={isSubmitting}
                className="w-full py-3 px-4 rounded-2xl border-2 border-pink-400 dark:border-pink-600 bg-pink-50/80 dark:bg-pink-950/35 hover:bg-pink-100/90 dark:hover:bg-pink-950/55 text-pink-700 dark:text-pink-200 font-extrabold text-xs sm:text-sm flex items-center justify-center gap-2 text-center transition-all cursor-pointer disabled:opacity-60"
              >
                {submittingType === 'full_book' ? (
                  <>
                    <div className="w-4 h-4 border-2 border-pink-600 dark:border-pink-300 border-t-transparent rounded-full animate-spin shrink-0" />
                    <span>Đang xử lý mua trọn bộ...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4 shrink-0 text-pink-600 dark:text-pink-300" />
                    <span>{quickFullBookLabel}</span>
                  </>
                )}
              </button>
              {!hasEnoughForFullBook && (
                <p className="text-[11px] text-center text-slate-500 dark:text-slate-400">
                  Cần thêm {formatXu(parseFloat((fullBookFinalPrice - totalSpendableXu).toFixed(2)))} Xu để mua trọn bộ (bấm để nạp Xu)
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
