import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  Clock,
  Coins,
  FileText,
  Gift,
  Headphones,
  HelpCircle,
  LockOpen,
  PenTool,
  Play,
  QrCode,
  ShieldCheck,
  Sparkles,
  Upload,
  Volume2,
  Wallet,
  X,
} from 'lucide-react';

export type GuideTopicId =
  | 'topup'
  | 'unlock'
  | 'audio'
  | 'donate'
  | 'creator'
  | 'faq'
  | 'terms'
  | 'privacy';

interface ReaderGuideModalProps {
  isOpen: boolean;
  initialTopic?: GuideTopicId;
  onClose: () => void;
}

interface TopicMeta {
  id: GuideTopicId;
  index: string;
  label: string;
  shortLabel: string;
  subtitle: string;
  icon: React.FC<{ className?: string }>;
}

const GUIDE_TOPICS: TopicMeta[] = [
  {
    id: 'topup',
    index: '01',
    label: 'Nạp Xu & Gửi duyệt bill',
    shortLabel: 'Nạp Xu',
    subtitle: 'Tỷ giá 1 Xu = 1đ · VietQR MBBank · Duyệt nhanh',
    icon: Coins,
  },
  {
    id: 'unlock',
    index: '02',
    label: 'Mở khóa chương & Mua trọn bộ',
    shortLabel: 'Mở khóa VIP',
    subtitle: 'Mở lẻ, nhiều chương hoặc Trọn bộ giảm 10%',
    icon: LockOpen,
  },
  {
    id: 'audio',
    index: '03',
    label: 'Nghe Audio & Giọng đọc',
    shortLabel: 'Nghe Audio',
    subtitle: 'Nam Minh, Hằng Nga & tự động chuyển chương',
    icon: Headphones,
  },
  {
    id: 'donate',
    index: '04',
    label: 'Tặng Xu (Donate 5.000–100.000 Xu)',
    shortLabel: 'Tặng Xu',
    subtitle: 'Ủng hộ trực tiếp người đăng & tác giả yêu thích',
    icon: Gift,
  },
  {
    id: 'creator',
    index: '05',
    label: 'Đăng truyện & Rút nhuận bút',
    shortLabel: 'Đăng truyện',
    subtitle: 'Chia sẻ tác phẩm & rút tiền từ 100.000 Xu',
    icon: PenTool,
  },
  {
    id: 'faq',
    index: '06',
    label: 'Câu hỏi thường gặp (FAQ)',
    shortLabel: 'FAQ',
    subtitle: 'Giải đáp nhanh các tình huống thường gặp',
    icon: HelpCircle,
  },
  {
    id: 'terms',
    index: '07',
    label: 'Điều khoản sử dụng',
    shortLabel: 'Điều khoản',
    subtitle: 'Quy định tài khoản, giao dịch Xu & ứng xử',
    icon: FileText,
  },
  {
    id: 'privacy',
    index: '08',
    label: 'Chính sách bảo mật độc giả',
    shortLabel: 'Bảo mật',
    subtitle: 'Cam kết an toàn dữ liệu & biên lai cá nhân',
    icon: ShieldCheck,
  },
];

const FAQ_ITEMS: Array<{ q: string; a: string }> = [
  {
    q: 'Sau khi chuyển khoản nạp Xu thì bao lâu Admin duyệt xong?',
    a: 'Trong giờ hành chính Admin duyệt khoảng 1 tiếng, sau giờ hành chính khoảng 2 tiếng. Ban đêm Admin nghỉ ngơi và sẽ duyệt toàn bộ đơn tồn vào sáng hôm sau. Khi duyệt xong, số dư ví Xu tự động cập nhật và chuông thông báo sẽ hiện số đỏ.',
  },
  {
    q: 'Tôi gửi nhầm ảnh bill hoặc chọn sai ảnh thì có cần tạo đơn mới không?',
    a: 'Không cần tạo đơn mới. Ngay trong hộp thoại Nạp Xu, bạn bấm nút "Gửi lại / Đổi ảnh bill cho đơn đang chờ" để tải ảnh biên lai đúng ghi đè lên đơn đang chờ duyệt.',
  },
  {
    q: 'Vì sao hệ thống báo ảnh bill bị trùng khi tôi tải lên?',
    a: 'Để tránh gửi lặp cùng một giao dịch nhiều lần, hệ thống đối chiếu mã băm SHA-256 ảnh bill với các đơn đang chờ duyệt hoặc đã duyệt thành công. Nếu đơn trước của bạn bị từ chối hoặc đã hủy do nhập nhầm số tiền, bạn vẫn có thể dùng lại chính ảnh bill đó để gửi lại đơn mới đúng số tiền.',
  },
  {
    q: 'Tôi đã mua lẻ một vài chương VIP rồi, sau đó muốn mua Trọn Bộ thì có bị tính tiền lại các chương cũ không?',
    a: 'Không. Hệ thống tự động khấu trừ toàn bộ số chương bạn đã mở khóa trước đó và chỉ tính tiền phần chương còn lại, đồng thời vẫn áp dụng ưu đãi giảm 10% gói trọn bộ.',
  },
  {
    q: 'Làm sao để nghe Audio tự động chuyển chương khi tắt màn hình điện thoại?',
    a: 'Mở chương bất kỳ, bấm biểu tượng Nghe Audio trên thanh công cụ, chọn giọng Nam Minh hoặc Hằng Nga (MP3) và bật nút "Tự động chuyển chương". Khi hết chương hiện tại, trình phát sẽ tự chuyển sang chương tiếp theo mà không cần mở sáng màn hình.',
  },
  {
    q: 'Đổi điện thoại hoặc đăng nhập trên máy tính khác có bị mất chương đã mua không?',
    a: 'Toàn bộ ví Xu, danh sách chương/bộ truyện đã mở khóa và tiến trình đọc đều gắn liền với tài khoản đăng nhập của bạn. Chỉ cần đăng nhập đúng email cũ trên thiết bị mới là sử dụng tiếp bình thường.',
  },
  {
    q: 'Người đăng truyện cần tối thiểu bao nhiêu Xu nhuận bút để rút tiền?',
    a: 'Mức rút nhuận bút tối thiểu là 100.000 Xu (tương đương 100.000đ). Khi gửi yêu cầu rút, bạn chỉ cần nhập đúng thông tin ngân hàng chính chủ và chờ BQT chuyển khoản đối soát.',
  },
];

const StepFlowHeader: React.FC<{ steps: [string, string, string] }> = ({ steps }) => (
  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
    {steps.map((title, idx) => (
      <div
        key={title}
        className="flex items-center gap-2.5 rounded-xl bg-[#131929] border border-slate-700/70 px-3 py-2.5"
      >
        <span className="w-6 h-6 rounded-lg bg-gradient-to-br from-rose-500 to-pink-600 text-white text-xs font-black flex items-center justify-center shrink-0 tabular-nums">
          {idx + 1}
        </span>
        <span className="text-xs font-bold text-slate-100 leading-snug">{title}</span>
      </div>
    ))}
  </div>
);

const TopUpMockup: React.FC = () => (
  <div className="space-y-4">
    <StepFlowHeader
      steps={[
        'Bước 1 · Chọn gói Xu cần nạp',
        'Bước 2 · Quét VietQR & ghi đúng mã',
        'Bước 3 · Tải ảnh bill & chờ duyệt',
      ]}
    />

    <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
      {/* Mockup Bước 1 */}
      <div className="rounded-2xl bg-[#131929] border border-slate-700/70 p-4 flex flex-col justify-between gap-3">
        <div className="space-y-2">
          <div className="flex items-center justify-between text-[11px] font-bold">
            <span className="text-pink-400">Bước 1 · Chọn số tiền</span>
            <div className="text-slate-400 status-keep tabular-nums">1 Xu = 1đ</div>
          </div>
          <div className="rounded-xl bg-[#1a2236] border border-pink-500/35 px-3 py-2 text-right font-black text-base text-white tabular-nums">
            50.000 đ
          </div>
          <div className="grid grid-cols-3 gap-1.5 text-[10px] font-bold tabular-nums">
            <div className="py-1.5 rounded-lg bg-[#1a2236] text-slate-200 keep-white text-center border border-slate-700/70">
              10.000đ
            </div>
            <div className="py-1.5 rounded-lg bg-gradient-to-r from-rose-500 to-pink-600 text-white text-center">
              50.000đ
            </div>
            <div className="py-1.5 rounded-lg bg-[#1a2236] text-slate-200 keep-white text-center border border-slate-700/70">
              100.000đ
            </div>
          </div>
        </div>
        <div className="py-2 rounded-xl bg-gradient-to-r from-rose-500 to-pink-600 text-white text-xs font-bold text-center">
          Xác nhận mua
        </div>
      </div>

      {/* Mockup Bước 2 */}
      <div className="rounded-2xl bg-[#131929] border border-slate-700/70 p-4 flex flex-col justify-between gap-3">
        <div className="space-y-2">
          <div className="flex items-center justify-between text-[11px] font-bold">
            <span className="text-pink-400">Bước 2 · Chuyển khoản QR</span>
            <div className="text-slate-400 status-keep">MBBank</div>
          </div>
          <div className="flex items-center gap-3">
            <div className="w-16 h-16 rounded-xl bg-[#1a2236] text-white flex flex-col items-center justify-center shrink-0 border border-pink-500/40">
              <QrCode className="w-9 h-9 text-pink-300" />
              <span className="text-[8px] font-black text-pink-400">VIETQR</span>
            </div>
            <div className="space-y-1 text-[11px] min-w-0">
              <div className="text-slate-300 keep-white truncate">
                STK: <strong className="text-white font-mono">0703765892</strong>
              </div>
              <div className="text-slate-300 keep-white truncate">
                Chủ TK: <strong className="text-white">PHAM KIM CHI</strong>
              </div>
              <div className="rounded-md bg-pink-500/20 border border-pink-500/40 px-2 py-0.5 text-pink-300 font-mono font-bold text-[10px] truncate">
                ND: DTXU8K42
              </div>
            </div>
          </div>
        </div>
        <div className="text-[11px] text-amber-300 font-medium">
          Chuyển đúng số tiền và giữ nguyên mã nội dung.
        </div>
      </div>

      {/* Mockup Bước 3 */}
      <div className="rounded-2xl bg-[#131929] border border-slate-700/70 p-4 flex flex-col justify-between gap-3">
        <div className="space-y-2">
          <div className="flex items-center justify-between text-[11px] font-bold">
            <span className="text-pink-400">Bước 3 · Đính kèm ảnh bill</span>
            <span className="text-emerald-400">SHA-256</span>
          </div>
          <div className="rounded-xl border border-dashed border-pink-500/45 bg-[#1a2236] p-2.5 flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-pink-500/20 text-pink-300 flex items-center justify-center shrink-0">
              <Upload className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-bold text-white truncate">bill_mbbank_50k.jpg</div>
              <div className="text-[10px] text-emerald-400 font-semibold">Đã kiểm tra hợp lệ</div>
            </div>
          </div>
        </div>
        <div className="rounded-xl bg-amber-500/15 border border-amber-400/35 px-2.5 py-2 text-[10px] text-amber-200 font-semibold leading-relaxed">
          Chờ Admin duyệt: ~1h giờ hành chính · ~2h ngoài giờ · Ban đêm duyệt sáng hôm sau.
        </div>
      </div>
    </div>
  </div>
);

const UnlockMockup: React.FC = () => (
  <div className="space-y-4">
    <StepFlowHeader
      steps={[
        'Bước 1 · Chọn chương VIP bị khóa',
        'Bước 2 · Chọn gói mở lẻ hoặc Trọn Bộ',
        'Bước 3 · Tự trừ chương đã mua & đọc ngay',
      ]}
    />

    <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
      {/* Bước 1 */}
      <div className="rounded-2xl bg-[#131929] border border-slate-700/70 p-4 space-y-2.5">
        <div className="text-[11px] font-bold text-pink-400">Bước 1 · Danh sách chương</div>
        <div className="space-y-1.5 text-xs">
          <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#1a2236] border border-slate-700/70 text-slate-200 keep-white">
            <span>Chương 20 · Khởi đầu</span>
            <span className="text-[10px] text-emerald-400 font-bold">Miễn phí</span>
          </div>
          <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-pink-500/20 border border-pink-500/45 text-white font-bold">
            <span>Chương 21 · Chương VIP</span>
            <span className="text-[10px] text-pink-300 tabular-nums">300 Xu</span>
          </div>
        </div>
      </div>

      {/* Bước 2 */}
      <div className="rounded-2xl bg-[#131929] border border-slate-700/70 p-4 space-y-2.5">
        <div className="text-[11px] font-bold text-pink-400">Bước 2 · Bảng chọn gói mở khóa</div>
        <div className="space-y-1.5 text-[11px]">
          <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#1a2236] border border-slate-700/70 text-slate-200 keep-white">
            <span>Mở 1 chương này</span>
            <strong className="text-white tabular-nums">300 Xu</strong>
          </div>
          <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-gradient-to-r from-rose-500/25 to-pink-600/25 border border-pink-500/50 text-white">
            <span className="font-bold">Mua Trọn Bộ (-10%)</span>
            <strong className="text-pink-300 tabular-nums">21.600 Xu</strong>
          </div>
        </div>
      </div>

      {/* Bước 3 */}
      <div className="rounded-2xl bg-[#131929] border border-slate-700/70 p-4 flex flex-col justify-between gap-2.5">
        <div className="text-[11px] font-bold text-pink-400">Bước 3 · Đọc vĩnh viễn</div>
        <div className="rounded-xl bg-emerald-500/15 border border-emerald-500/35 p-3 space-y-1">
          <div className="flex items-center gap-1.5 text-emerald-400 text-xs font-bold">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>Đã mở khóa thành công</span>
          </div>
          <p className="text-[11px] text-slate-200 keep-white leading-relaxed">
            Các chương bạn đã mua lẻ trước đó luôn được khấu trừ tự động, không bao giờ tính trùng.
          </p>
        </div>
      </div>
    </div>
  </div>
);

const AudioMockup: React.FC = () => (
  <div className="space-y-4">
    <StepFlowHeader
      steps={[
        'Bước 1 · Bấm Nghe Audio ở thanh đọc',
        'Bước 2 · Chọn Nam Minh / Hằng Nga',
        'Bước 3 · Bật tự chuyển chương nền',
      ]}
    />

    <div className="rounded-2xl bg-[#131929] border border-slate-700/70 p-4 sm:p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-rose-500 to-pink-600 text-white flex items-center justify-center shrink-0">
            <Play className="w-5 h-5 fill-current" />
          </div>
          <div>
            <div className="text-xs font-bold text-white">Chương 21 · Đang phát Audio MP3</div>
            <div className="text-[11px] text-slate-400 status-keep">
              Giọng đọc truyền cảm · Hỗ trợ tắt màn hình
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 p-1 rounded-xl bg-[#1a2236] border border-slate-700/70">
          <span className="px-2.5 py-1 rounded-lg bg-pink-600 text-white text-[11px] font-bold">
            Nam Minh
          </span>
          <span className="px-2.5 py-1 rounded-lg text-slate-200 keep-white text-[11px] font-semibold">
            Hằng Nga
          </span>
          <span className="px-2.5 py-1 rounded-lg text-slate-300 keep-white text-[11px] font-semibold">
            Giọng máy
          </span>
        </div>
      </div>

      {/* Thanh tiến trình giả lập */}
      <div className="space-y-1.5">
        <div className="w-full h-2 rounded-full bg-[#222c46] overflow-hidden">
          <div className="w-2/3 h-full bg-gradient-to-r from-rose-500 to-pink-500 rounded-full" />
        </div>
        <div className="flex items-center justify-between text-[11px] tabular-nums">
          <div className="text-slate-400 status-keep">04:12</div>
          <div className="flex items-center gap-3 font-semibold">
            <span className="flex items-center gap-1 text-pink-300">
              <Volume2 className="w-3.5 h-3.5" /> 1.0x
            </span>
            <span className="text-emerald-400">Tự chuyển chương: Bật</span>
          </div>
          <div className="text-slate-400 status-keep">06:28</div>
        </div>
      </div>
    </div>
  </div>
);

const DonateMockup: React.FC = () => (
  <div className="space-y-4">
    <StepFlowHeader
      steps={[
        'Bước 1 · Mở trang truyện & bấm Tặng Xu',
        'Bước 2 · Chọn mức 5.000 – 100.000 Xu',
        'Bước 3 · Gửi lời nhắn & tặng ngay',
      ]}
    />

    <div className="rounded-2xl bg-[#131929] border border-slate-700/70 p-4 sm:p-5 space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-bold text-white">
          <Gift className="w-4 h-4 text-pink-400" />
          <span>Ủng Hộ Người Đăng &amp; Sáng Tác</span>
        </div>
        <div className="text-[11px] text-slate-400 status-keep tabular-nums">
          Hạn mức: 5.000 – 100.000 Xu
        </div>
      </div>

      <div className="grid grid-cols-3 sm:grid-cols-5 gap-2 text-xs font-bold tabular-nums">
        <div className="py-2 rounded-xl bg-gradient-to-r from-rose-500 to-pink-600 text-white text-center">
          5.000 Xu
        </div>
        <div className="py-2 rounded-xl bg-[#1a2236] border border-slate-700/70 text-slate-200 keep-white text-center">
          10.000 Xu
        </div>
        <div className="py-2 rounded-xl bg-[#1a2236] border border-slate-700/70 text-slate-200 keep-white text-center">
          20.000 Xu
        </div>
        <div className="py-2 rounded-xl bg-[#1a2236] border border-slate-700/70 text-slate-200 keep-white text-center">
          50.000 Xu
        </div>
        <div className="py-2 rounded-xl bg-[#1a2236] border border-slate-700/70 text-slate-200 keep-white text-center">
          100.000 Xu
        </div>
      </div>

      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
        <div className="flex-1 rounded-xl bg-[#1a2236] border border-slate-700/70 px-3 py-2 text-xs text-slate-200 keep-white">
          “Truyện hay quá, ủng hộ dịch giả ra chương đều tay nhé!”
        </div>
        <div className="px-4 py-2 rounded-xl bg-gradient-to-r from-rose-500 to-pink-600 text-white text-xs font-bold text-center shrink-0">
          Xác nhận tặng 5.000 Xu
        </div>
      </div>
    </div>
  </div>
);

const CreatorMockup: React.FC = () => (
  <div className="space-y-4">
    <StepFlowHeader
      steps={[
        'Bước 1 · Đăng ký & gửi duyệt 5 chương',
        'Bước 2 · Tích lũy nhuận bút tự động',
        'Bước 3 · Rút tiền từ 100.000 Xu',
      ]}
    />

    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
      <div className="rounded-2xl bg-[#131929] border border-slate-700/70 p-4 space-y-2.5">
        <div className="flex items-center justify-between text-xs font-bold">
          <span className="flex items-center gap-1.5 text-pink-400">
            <Wallet className="w-4 h-4" /> Ví Nhuận Bút Người Đăng
          </span>
          <span className="text-[11px] text-emerald-400">Tự động cộng</span>
        </div>
        <div className="text-2xl font-black text-white tabular-nums">128.500 Xu</div>
        <div className="text-[11px] text-slate-300 keep-white leading-relaxed">
          Gồm doanh thu độc giả mở khóa chương VIP, mua trọn bộ và tiền Donate ủng hộ.
        </div>
      </div>

      <div className="rounded-2xl bg-[#131929] border border-slate-700/70 p-4 flex flex-col justify-between gap-2.5">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs font-bold text-white">
            <span>Điều kiện rút tiền</span>
            <span className="text-pink-400 tabular-nums">Tối thiểu 100.000 Xu</span>
          </div>
          <div className="w-full h-2 rounded-full bg-[#222c46] overflow-hidden">
            <div className="w-full h-full bg-gradient-to-r from-emerald-500 to-teal-400 rounded-full" />
          </div>
          <div className="text-[11px] text-emerald-400 font-semibold">
            Đủ điều kiện tạo lệnh rút về tài khoản ngân hàng chính chủ.
          </div>
        </div>
        <div className="py-2 rounded-xl bg-gradient-to-r from-rose-500 to-pink-600 text-white text-xs font-bold text-center">
          Gửi yêu cầu rút nhuận bút
        </div>
      </div>
    </div>
  </div>
);

export const ReaderGuideModal: React.FC<ReaderGuideModalProps> = ({
  isOpen,
  initialTopic = 'topup',
  onClose,
}) => {
  const [activeTopic, setActiveTopic] = useState<GuideTopicId>(initialTopic);
  const [openFaqIndex, setOpenFaqIndex] = useState<number>(0);

  // Đồng bộ tab khi người dùng bấm trực tiếp từ các link khác nhau dưới Footer
  useEffect(() => {
    if (isOpen) {
      setActiveTopic(initialTopic);
    }
  }, [isOpen, initialTopic]);

  // Hỗ trợ bấm phím Escape để đóng modal
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const currentMeta = GUIDE_TOPICS.find((t) => t.id === activeTopic) || GUIDE_TOPICS[0];
  const CurrentIcon = currentMeta.icon;

  return (
    <div
      className="fixed inset-0 z-[130] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4 animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="reader-guide-modal-title"
        className="w-full h-full sm:h-[88vh] sm:max-h-[860px] sm:max-w-5xl bg-[#0d111d] text-slate-100 rounded-none sm:rounded-2xl border border-slate-700/70 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header cố định phía trên (khóa cứng nền tối chữ sáng) */}
        <div className="px-4 py-3.5 sm:px-6 sm:py-4 border-b border-slate-700/70 bg-[#111728] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-rose-500 to-pink-600 text-white flex items-center justify-center shrink-0">
              <BookOpen className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="reader-guide-modal-title"
                className="text-sm sm:text-lg font-extrabold text-white keep-white truncate"
              >
                Trung Tâm Hướng Dẫn &amp; Thông Tin Độc Giả
              </h2>
              <p className="text-xs text-slate-400 keep-white status-keep truncate">
                Đạo Tâm · Cẩm nang sử dụng chi tiết &amp; chính sách minh bạch
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng trung tâm hướng dẫn"
            className="min-h-[44px] min-w-[44px] rounded-xl bg-[#1b2338] hover:bg-[#26314d] border border-slate-700/70 text-white flex items-center justify-center transition cursor-pointer shrink-0"
          >
            <X className="w-5 h-5 text-white" />
          </button>
        </div>

        {/* Thanh chọn nhanh cho màn hình nhỏ (Mobile) */}
        <div className="md:hidden border-b border-slate-700/70 bg-[#101626] px-3 py-2.5 overflow-x-auto shrink-0">
          <div className="flex items-center gap-2 min-w-max">
            {GUIDE_TOPICS.map((topic) => {
              const Icon = topic.icon;
              const active = topic.id === activeTopic;
              return (
                <button
                  key={topic.id}
                  type="button"
                  onClick={() => setActiveTopic(topic.id)}
                  className={`min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition border ${
                    active
                      ? 'bg-gradient-to-r from-rose-500 to-pink-600 text-white border-pink-400/50'
                      : 'bg-[#131929] text-slate-100 border-slate-700/70 hover:border-pink-500/40 hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0 text-white" />
                  <span className="text-white">{topic.shortLabel}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Thân Modal 2 cột */}
        <div className="flex-1 min-h-0 flex overflow-hidden bg-[#0d111d]">
          {/* Cột trái: 8 mục chủ đề (Desktop) */}
          <aside className="hidden md:flex md:w-72 lg:w-80 flex-col border-r border-slate-700/70 bg-[#101626] overflow-y-auto p-3.5 space-y-1.5 shrink-0">
            {GUIDE_TOPICS.map((topic) => {
              const Icon = topic.icon;
              const active = topic.id === activeTopic;
              return (
                <button
                  key={topic.id}
                  type="button"
                  onClick={() => setActiveTopic(topic.id)}
                  className={`w-full text-left px-3.5 py-3 rounded-xl border transition cursor-pointer flex items-start gap-3 ${
                    active
                      ? 'bg-gradient-to-r from-rose-500/20 to-pink-600/15 border-pink-500/50 text-white'
                      : 'bg-transparent border-transparent hover:bg-[#161e33] text-slate-100 hover:text-white'
                  }`}
                >
                  <div
                    className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                      active
                        ? 'bg-gradient-to-br from-rose-500 to-pink-600 text-white'
                        : 'bg-[#1b2338] text-slate-200 keep-white'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold leading-snug text-white">
                      <span className="text-pink-400 tabular-nums mr-1.5">{topic.index}.</span>
                      <span className="text-white">{topic.label}</span>
                    </div>
                    <div className="text-[11px] text-slate-400 status-keep truncate mt-0.5">
                      {topic.subtitle}
                    </div>
                  </div>
                </button>
              );
            })}
          </aside>

          {/* Cột phải: Nội dung chi tiết + UI Mockup trực quan */}
          <main className="flex-1 min-w-0 overflow-y-auto overscroll-contain p-5 sm:p-7 space-y-6 bg-[#0d111d] text-slate-100">
            {/* Tiêu đề chủ đề đang xem */}
            <div className="pb-4 border-b border-slate-700/70 flex items-start gap-3.5">
              <div className="w-11 h-11 rounded-2xl bg-pink-500/15 border border-pink-500/35 text-pink-400 flex items-center justify-center shrink-0">
                <CurrentIcon className="w-5 h-5" />
              </div>
              <div className="space-y-1 min-w-0">
                <div className="text-xs font-bold text-pink-400 tabular-nums">
                  Mục {currentMeta.index} / 08
                </div>
                <h3 className="text-lg sm:text-xl font-extrabold text-white keep-white">
                  {currentMeta.label}
                </h3>
                <p className="text-xs sm:text-sm text-slate-400 keep-white status-keep">
                  {currentMeta.subtitle}
                </p>
              </div>
            </div>

            {/* MỤC 1: Nạp Xu & Gửi duyệt bill */}
            {activeTopic === 'topup' && (
              <div className="space-y-6">
                <TopUpMockup />

                <div className="space-y-3 text-sm text-slate-300 keep-white leading-relaxed">
                  <h4 className="text-sm font-bold text-white keep-white">
                    Lưu ý quan trọng khi nạp Xu
                  </h4>
                  <ul className="space-y-2.5 text-xs sm:text-sm text-slate-300 keep-white">
                    <li className="flex items-start gap-2.5">
                      <CheckCircle2 className="w-4 h-4 text-pink-400 shrink-0 mt-0.5" />
                      <span className="text-slate-300 keep-white">
                        <strong className="text-white">Tỷ giá minh bạch:</strong>{' '}
                        <span className="tabular-nums text-slate-200 keep-white">1 Xu = 1đ</span>{' '}
                        (nạp <span className="tabular-nums text-slate-200 keep-white">10.000đ</span>{' '}
                        nhận đúng{' '}
                        <span className="tabular-nums text-slate-200 keep-white">10.000 Xu</span>,
                        đơn tối thiểu{' '}
                        <span className="tabular-nums text-slate-200 keep-white">10.000đ</span>, tối
                        đa{' '}
                        <span className="tabular-nums text-slate-200 keep-white">2.000.000đ</span>).
                      </span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <Clock className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                      <span className="text-slate-300 keep-white">
                        <strong className="text-white">Thời gian duyệt đơn:</strong> Trong giờ hành
                        chính tầm 1 tiếng, sau giờ hành chính tầm 2 tiếng. Ban đêm Admin nghỉ ngơi,
                        sáng hôm sau sẽ duyệt đầy đủ.
                      </span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <Upload className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                      <span className="text-slate-300 keep-white">
                        <strong className="text-white">
                          Sửa sai ảnh bill không cần tạo đơn mới:
                        </strong>{' '}
                        Nếu gửi nhầm ảnh biên lai cho đơn đang chờ duyệt, bấm nút{' '}
                        <strong className="text-white">
                          "Gửi lại / Đổi ảnh bill cho đơn đang chờ"
                        </strong>{' '}
                        để cập nhật trực tiếp lên đơn cũ.
                      </span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <ShieldCheck className="w-4 h-4 text-pink-400 shrink-0 mt-0.5" />
                      <span className="text-slate-300 keep-white">
                        <strong className="text-white">Chống trùng biên lai thông minh:</strong> Hệ
                        thống kiểm tra mã băm ảnh bill để tránh gửi trùng đơn đang chờ hoặc đã duyệt.
                        Nếu đơn cũ bị từ chối hoặc đã hủy do nhầm số tiền, bạn vẫn gửi lại được chính
                        ảnh bill đó.
                      </span>
                    </li>
                  </ul>
                </div>
              </div>
            )}

            {/* MỤC 2: Mở khóa chương & Mua trọn bộ */}
            {activeTopic === 'unlock' && (
              <div className="space-y-6">
                <UnlockMockup />

                <div className="space-y-3 text-xs sm:text-sm text-slate-300 keep-white leading-relaxed">
                  <h4 className="text-sm font-bold text-white keep-white">
                    Quyền lợi khi mở khóa VIP
                  </h4>
                  <ul className="space-y-2.5">
                    <li className="flex items-start gap-2.5">
                      <CheckCircle2 className="w-4 h-4 text-pink-400 shrink-0 mt-0.5" />
                      <span className="text-slate-300 keep-white">
                        <strong className="text-white">Sở hữu vĩnh viễn theo tài khoản:</strong> Đọc
                        lại chương đã mở bất kỳ lúc nào trên điện thoại, máy tính bảng và máy tính.
                      </span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <Sparkles className="w-4 h-4 text-pink-400 shrink-0 mt-0.5" />
                      <span className="text-slate-300 keep-white">
                        <strong className="text-white">Mua Trọn Bộ tiết kiệm 10%:</strong> Tự động
                        tính đúng số chương VIP bạn chưa mua và áp dụng giảm giá 10% trên phần còn
                        lại, không tính trùng chương đã mở lẻ.
                      </span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <ArrowRight className="w-4 h-4 text-pink-400 shrink-0 mt-0.5" />
                      <span className="text-slate-300 keep-white">
                        <strong className="text-white">Nút mua nhanh ở đầu truyện:</strong> Tại trang
                        chi tiết truyện, bạn có thể bấm trực tiếp nút Mua Trọn Bộ để mở khóa toàn bộ
                        các chương VIP chỉ với một thao tác.
                      </span>
                    </li>
                  </ul>
                </div>
              </div>
            )}

            {/* MỤC 3: Nghe Audio & Giọng đọc */}
            {activeTopic === 'audio' && (
              <div className="space-y-6">
                <AudioMockup />

                <div className="space-y-3 text-xs sm:text-sm text-slate-300 keep-white leading-relaxed">
                  <h4 className="text-sm font-bold text-white keep-white">
                    Mẹo nghe Audio mượt mà mọi thiết bị
                  </h4>
                  <ul className="space-y-2.5">
                    <li className="flex items-start gap-2.5">
                      <Headphones className="w-4 h-4 text-pink-400 shrink-0 mt-0.5" />
                      <span className="text-slate-300 keep-white">
                        <strong className="text-white">Hai giọng MP3 chuyên biệt:</strong> Chọn giọng{' '}
                        <strong className="text-white">Nam Minh</strong> trầm ấm hoặc{' '}
                        <strong className="text-white">Hằng Nga</strong> dịu dàng ở những bộ truyện
                        đã cập nhật file âm thanh.
                      </span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <Volume2 className="w-4 h-4 text-pink-400 shrink-0 mt-0.5" />
                      <span className="text-slate-300 keep-white">
                        <strong className="text-white">Giọng đọc máy dự phòng:</strong> Với chương
                        chưa có MP3, hệ thống hỗ trợ đọc văn bản tự động ngay trên trình duyệt kèm
                        tùy chỉnh tốc độ đọc.
                      </span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                      <span className="text-slate-300 keep-white">
                        <strong className="text-white">
                          Tự động chuyển chương khi tắt màn hình:
                        </strong>{' '}
                        Bật chế độ tự động chuyển chương để hệ thống phát liên tục sang chương kế
                        tiếp ngay cả khi khóa màn hình điện thoại (hỗ trợ cả iPhone Safari và
                        Android).
                      </span>
                    </li>
                  </ul>
                </div>
              </div>
            )}

            {/* MỤC 4: Tặng Xu (Donate 5.000–100.000 Xu) */}
            {activeTopic === 'donate' && (
              <div className="space-y-6">
                <DonateMockup />

                <div className="space-y-3 text-xs sm:text-sm text-slate-300 keep-white leading-relaxed">
                  <h4 className="text-sm font-bold text-white keep-white">
                    Cách thức Tặng Xu (Donate)
                  </h4>
                  <ul className="space-y-2.5">
                    <li className="flex items-start gap-2.5">
                      <Gift className="w-4 h-4 text-pink-400 shrink-0 mt-0.5" />
                      <span className="text-slate-300 keep-white">
                        <strong className="text-white">Mức ủng hộ linh hoạt:</strong> Chọn nhanh các
                        mức{' '}
                        <span className="tabular-nums text-white font-semibold">
                          5.000 · 10.000 · 20.000 · 50.000 · 100.000 Xu
                        </span>{' '}
                        hoặc nhập số Xu tùy chọn trong khoảng từ{' '}
                        <span className="tabular-nums text-slate-200 keep-white">5.000 Xu</span> đến{' '}
                        <span className="tabular-nums text-slate-200 keep-white">100.000 Xu</span>{' '}
                        mỗi lần tặng.
                      </span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                      <span className="text-slate-300 keep-white">
                        <strong className="text-white">Cộng trực tiếp vào ví nhuận bút:</strong> Ngay
                        khi bấm xác nhận, số Xu ủng hộ cùng lời nhắn động viên sẽ được ghi nhận ngay
                        cho người đăng / tác giả bộ truyện đó.
                      </span>
                    </li>
                  </ul>
                </div>
              </div>
            )}

            {/* MỤC 5: Đăng truyện & Rút nhuận bút (tối thiểu 100.000 Xu) */}
            {activeTopic === 'creator' && (
              <div className="space-y-6">
                <CreatorMockup />

                <div className="space-y-3 text-xs sm:text-sm text-slate-300 keep-white leading-relaxed">
                  <h4 className="text-sm font-bold text-white keep-white">
                    Quy trình dành cho Người đăng truyện
                  </h4>
                  <ul className="space-y-2.5">
                    <li className="flex items-start gap-2.5">
                      <PenTool className="w-4 h-4 text-pink-400 shrink-0 mt-0.5" />
                      <span className="text-slate-300 keep-white">
                        <strong className="text-white">Gửi duyệt bản thảo:</strong> Chuẩn bị đầy đủ
                        tên truyện, ảnh bìa, văn án và tối thiểu 5 chương đầu tiên để BQT duyệt hiển
                        thị trên Đạo Tâm.
                      </span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <Coins className="w-4 h-4 text-pink-400 shrink-0 mt-0.5" />
                      <span className="text-slate-300 keep-white">
                        <strong className="text-white">Theo dõi nhuận bút tức thì:</strong> Mỗi khi
                        độc giả mở khóa chương VIP, mua trọn bộ hoặc tặng Xu, số dư ví nhuận bút và
                        chuông thông báo sẽ tự động cập nhật.
                      </span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <Wallet className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                      <span className="text-slate-300 keep-white">
                        <strong className="text-white">Điều kiện rút nhuận bút:</strong> Số dư khả
                        dụng đạt tối thiểu{' '}
                        <strong className="text-white tabular-nums">100.000 Xu</strong> (tương đương{' '}
                        <span className="tabular-nums text-slate-200 keep-white">100.000đ</span>).
                        Mỗi lần chỉ tạo 1 lệnh rút; sau khi Admin duyệt chuyển khoản xong có thể tạo
                        lệnh tiếp theo.
                      </span>
                    </li>
                  </ul>
                </div>
              </div>
            )}

            {/* MỤC 6: Câu hỏi thường gặp (FAQ) */}
            {activeTopic === 'faq' && (
              <div className="space-y-2.5">
                {FAQ_ITEMS.map((item, idx) => {
                  const isOpenItem = openFaqIndex === idx;
                  return (
                    <div
                      key={item.q}
                      className="rounded-2xl bg-[#131929] border border-slate-700/70 overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() => setOpenFaqIndex(isOpenItem ? -1 : idx)}
                        className="w-full px-4 py-3.5 text-left flex items-center justify-between gap-3 hover:bg-[#192238] transition cursor-pointer"
                      >
                        <span className="text-xs sm:text-sm font-bold text-white leading-snug">
                          {item.q}
                        </span>
                        <ChevronDown
                          className={`w-4 h-4 text-pink-400 shrink-0 transition-transform duration-150 ${
                            isOpenItem ? 'rotate-180' : ''
                          }`}
                        />
                      </button>
                      {isOpenItem && (
                        <div className="px-4 pb-4 pt-2.5 text-xs sm:text-sm text-slate-300 keep-white leading-relaxed border-t border-slate-700/70">
                          {item.a}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* MỤC 7: Điều khoản sử dụng (Tuyệt đối không có mục bản quyền) */}
            {activeTopic === 'terms' && (
              <div className="space-y-4 text-xs sm:text-sm text-slate-300 keep-white leading-relaxed">
                <div className="rounded-2xl bg-[#131929] border border-slate-700/70 p-4 sm:p-5 space-y-2">
                  <h4 className="text-sm font-bold text-white keep-white">
                    1. Tài khoản &amp; Trách nhiệm sử dụng
                  </h4>
                  <p className="text-slate-300 keep-white">
                    Người dùng tự chịu trách nhiệm bảo vệ thông tin đăng nhập của tài khoản cá nhân
                    tại Đạo Tâm. Mọi giao dịch mở khóa chương, tặng Xu và bình luận phát sinh từ tài
                    khoản đã đăng nhập được xem là thao tác hợp lệ của chủ tài khoản.
                  </p>
                </div>

                <div className="rounded-2xl bg-[#131929] border border-slate-700/70 p-4 sm:p-5 space-y-2">
                  <h4 className="text-sm font-bold text-white keep-white">
                    2. Quy định về Xu &amp; Giao dịch VIP
                  </h4>
                  <p className="text-slate-300 keep-white">
                    Xu là đơn vị sử dụng nội bộ trên nền tảng Đạo Tâm để mở khóa chương VIP, mua trọn
                    bộ hoặc tặng ủng hộ người đăng truyện. Các giao dịch đã mở khóa chương thành công
                    hoặc tặng Xu đã xác nhận sẽ không hỗ trợ hoàn tác. Vui lòng kiểm tra kỹ số tiền
                    và nội dung chuyển khoản trước khi gửi đơn nạp.
                  </p>
                </div>

                <div className="rounded-2xl bg-[#131929] border border-slate-700/70 p-4 sm:p-5 space-y-2">
                  <h4 className="text-sm font-bold text-white keep-white">
                    3. Chuẩn mực cộng đồng &amp; Bình luận
                  </h4>
                  <p className="text-slate-300 keep-white">
                    Độc giả giao lưu văn minh, tôn trọng nhau và tôn trọng người đăng truyện. Nghiêm
                    cấm hành vi spam, đăng tải nội dung kích động, xúc phạm cá nhân, chèn đường dẫn
                    lừa đảo hoặc quảng cáo trái phép trong khu vực bình luận.
                  </p>
                </div>

                <div className="rounded-2xl bg-[#131929] border border-slate-700/70 p-4 sm:p-5 space-y-2">
                  <h4 className="text-sm font-bold text-white keep-white">
                    4. Xử lý vi phạm &amp; Cập nhật điều khoản
                  </h4>
                  <p className="text-slate-300 keep-white">
                    Ban Quản Trị Đạo Tâm có quyền tạm khóa hoặc hạn chế tính năng đối với các tài
                    khoản cố tình gian lận ảnh biên lai nạp Xu, lợi dụng lỗ hổng hệ thống hoặc vi
                    phạm quy tắc cộng đồng. Điều khoản sử dụng có thể được điều chỉnh theo thực tế
                    vận hành và hiển thị công khai ngay tại mục này.
                  </p>
                </div>
              </div>
            )}

            {/* MỤC 8: Chính sách bảo mật độc giả */}
            {activeTopic === 'privacy' && (
              <div className="space-y-4 text-xs sm:text-sm text-slate-300 keep-white leading-relaxed">
                <div className="rounded-2xl bg-[#131929] border border-slate-700/70 p-4 sm:p-5 space-y-2">
                  <h4 className="text-sm font-bold text-white keep-white">
                    1. Dữ liệu tối thiểu được lưu trữ
                  </h4>
                  <p className="text-slate-300 keep-white">
                    Đạo Tâm chỉ lưu trữ các thông tin cần thiết để phục vụ trải nghiệm đọc truyện
                    của bạn: địa chỉ email đăng nhập, tên hiển thị, số dư Xu, lịch sử mở khóa chương,
                    tủ truyện yêu thích và vị trí chương đang đọc để đồng bộ giữa các thiết bị.
                  </p>
                </div>

                <div className="rounded-2xl bg-[#131929] border border-slate-700/70 p-4 sm:p-5 space-y-2">
                  <h4 className="text-sm font-bold text-white keep-white">
                    2. Bảo mật ảnh biên lai &amp; thông tin ngân hàng
                  </h4>
                  <p className="text-slate-300 keep-white">
                    Ảnh biên lai (bill) chuyển khoản nạp Xu và thông tin tài khoản ngân hàng rút
                    nhuận bút chỉ được sử dụng duy nhất cho mục đích đối soát giao dịch bởi Quản trị
                    viên Đạo Tâm. Độc giả khác hoàn toàn không thể xem biên lai hay thông tin tài
                    chính cá nhân của bạn.
                  </p>
                </div>

                <div className="rounded-2xl bg-[#131929] border border-slate-700/70 p-4 sm:p-5 space-y-2">
                  <h4 className="text-sm font-bold text-white keep-white">
                    3. Cam kết không chia sẻ cho bên thứ ba
                  </h4>
                  <p className="text-slate-300 keep-white">
                    Chúng tôi cam kết không mua bán, trao đổi hoặc tiết lộ thông tin cá nhân của độc
                    giả cho bất kỳ đơn vị quảng cáo hay bên thứ ba nào ngoài phạm vi vận hành kỹ
                    thuật của hệ thống.
                  </p>
                </div>

                <div className="rounded-2xl bg-[#131929] border border-slate-700/70 p-4 sm:p-5 space-y-2">
                  <h4 className="text-sm font-bold text-white keep-white">
                    4. Quyền kiểm soát của độc giả
                  </h4>
                  <p className="text-slate-300 keep-white">
                    Bạn có toàn quyền cập nhật tên hiển thị, ảnh đại diện hoặc liên hệ Fanpage hỗ
                    trợ chính thức của Đạo Tâm khi cần tra cứu lịch sử giao dịch hoặc yêu cầu hỗ trợ
                    tài khoản.
                  </p>
                </div>
              </div>
            )}
          </main>
        </div>
      </div>
    </div>
  );
};
