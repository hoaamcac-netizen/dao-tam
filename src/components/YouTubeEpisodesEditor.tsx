import React, { useState } from 'react';
import {
  Youtube,
  Plus,
  Trash2,
  CheckCircle2,
  AlertCircle,
  ClipboardPaste,
  Wand2,
  X,
} from 'lucide-react';
import {
  YouTubeEpisodeDraft,
  createEmptyYouTubeDraft,
  extractYouTubeVideoId,
  parseBatchYouTubeLinks,
} from '../utils/youtube';

interface YouTubeEpisodesEditorProps {
  episodes: YouTubeEpisodeDraft[];
  onChange: (nextEpisodes: YouTubeEpisodeDraft[]) => void;
  isYoutubeVipLocked: boolean;
  onChangeVipLocked: (locked: boolean) => void;
  titleLabel?: string;
  helperText?: string;
}

export const YouTubeEpisodesEditor: React.FC<YouTubeEpisodesEditorProps> = ({
  episodes,
  onChange,
  isYoutubeVipLocked,
  onChangeVipLocked,
  titleLabel = 'Audio / Video YouTube (Hỗ trợ nhiều tập)',
  helperText = 'Dán 1 hoặc nhiều tập YouTube (youtu.be/..., watch?v=..., shorts/..., embed/...). Nếu để trống tất cả sẽ không hiển thị trình phát YouTube.',
}) => {
  const [showBatchPaste, setShowBatchPaste] = useState(false);
  const [batchText, setBatchText] = useState('');
  const [batchFeedback, setBatchFeedback] = useState<{
    type: 'success' | 'warning';
    text: string;
  } | null>(null);

  const safeEpisodes = Array.isArray(episodes) ? episodes : [];

  const handleAddRow = () => {
    const nextIndex = safeEpisodes.length + 1;
    onChange([...safeEpisodes, createEmptyYouTubeDraft(nextIndex)]);
  };

  const handleUpdateRow = (id: string, patch: Partial<YouTubeEpisodeDraft>) => {
    onChange(safeEpisodes.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  };

  const handleDeleteRow = (id: string) => {
    onChange(safeEpisodes.filter((row) => row.id !== id));
  };

  const handleParseBatchLinks = () => {
    const nonEmptyExisting = safeEpisodes.filter((ep) => ep.url.trim().length > 0);
    const startEp = nonEmptyExisting.length + 1;
    const { drafts, invalidLines } = parseBatchYouTubeLinks(batchText, startEp);

    if (drafts.length === 0) {
      setBatchFeedback({
        type: 'warning',
        text:
          invalidLines.length > 0
            ? `Không tìm thấy link YouTube hợp lệ nào (${invalidLines.length} dòng không đúng định dạng YouTube).`
            : 'Vui lòng dán ít nhất 1 link YouTube (mỗi dòng 1 link).',
      });
      return;
    }

    onChange([...nonEmptyExisting, ...drafts]);
    if (invalidLines.length > 0) {
      setBatchFeedback({
        type: 'warning',
        text: `Đã tách thành công ${drafts.length} tập. Có ${invalidLines.length} dòng không hợp lệ đã bị bỏ qua.`,
      });
    } else {
      setBatchFeedback({
        type: 'success',
        text: `Đã tách tự động ${drafts.length} tập YouTube thành công!`,
      });
      setBatchText('');
      setShowBatchPaste(false);
    }
  };

  return (
    <div className="p-3.5 sm:p-4 rounded-2xl bg-rose-50/70 dark:bg-slate-800/80 border border-rose-200 dark:border-rose-900/60 space-y-3.5">
      {/* Header + Quick Paste Toggle */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-start sm:items-center gap-2 min-w-0">
          <Youtube className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5 sm:mt-0" />
          <div className="min-w-0">
            <span className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white block leading-snug">
              {titleLabel}
            </span>
            <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">
              {helperText}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setShowBatchPaste((v) => !v);
            setBatchFeedback(null);
          }}
          className="min-h-[40px] px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 hover:bg-pink-50 dark:hover:bg-slate-700 text-pink-700 dark:text-pink-300 border border-pink-300 dark:border-pink-700/70 text-xs font-bold inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer transition"
        >
          <ClipboardPaste className="w-3.5 h-3.5 shrink-0" />
          <span>{showBatchPaste ? 'Đóng dán nhanh' : 'Dán nhanh nhiều link'}</span>
        </button>
      </div>

      {/* Batch Quick Paste Panel */}
      {showBatchPaste && (
        <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-pink-200 dark:border-slate-700 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-bold text-slate-800 dark:text-slate-100">
              Dán nhiều link YouTube (mỗi dòng 1 link)
            </label>
            <button
              type="button"
              onClick={() => setShowBatchPaste(false)}
              className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              aria-label="Đóng khung dán nhanh"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <textarea
            rows={4}
            value={batchText}
            onChange={(e) => {
              setBatchText(e.target.value);
              if (batchFeedback) setBatchFeedback(null);
            }}
            placeholder={
              'https://youtu.be/...\nhttps://www.youtube.com/watch?v=...\nhttps://www.youtube.com/watch?v=...'
            }
            className="w-full p-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-pink-500 resize-y"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Mẹo: Có thể dán thuần link hoặc dạng &ldquo;Tên tập | Link YouTube&rdquo;.
            </span>
            <button
              type="button"
              onClick={handleParseBatchLinks}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-pink-600 hover:bg-pink-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-xs transition"
            >
              <Wand2 className="w-3.5 h-3.5 shrink-0" />
              <span>Tự động tách tập</span>
            </button>
          </div>
        </div>
      )}

      {batchFeedback && (
        <div
          className={`p-2.5 rounded-xl text-xs font-semibold flex items-start gap-2 border ${
            batchFeedback.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              : 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200'
          }`}
        >
          {batchFeedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
          )}
          <span>{batchFeedback.text}</span>
        </div>
      )}

      {/* Episode Rows List */}
      {safeEpisodes.length > 0 && (
        <div className="space-y-2.5">
          {safeEpisodes.map((row, idx) => {
            const trimmedUrl = row.url.trim();
            const validation = trimmedUrl ? extractYouTubeVideoId(trimmedUrl) : null;
            return (
              <div
                key={row.id}
                className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-1.5"
              >
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <input
                    type="text"
                    value={row.title}
                    onChange={(e) => handleUpdateRow(row.id, { title: e.target.value })}
                    placeholder={`Tập ${idx + 1}`}
                    aria-label={`Tên tập ${idx + 1}`}
                    className="w-full sm:w-32 min-h-[42px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs sm:text-sm font-bold text-slate-900 dark:text-white focus:outline-none focus:border-pink-500 shrink-0"
                  />
                  <div className="flex items-center gap-2 flex-1 min-w-0">
                    <input
                      type="text"
                      value={row.url}
                      onChange={(e) => handleUpdateRow(row.id, { url: e.target.value })}
                      placeholder="https://youtu.be/... hoặc https://www.youtube.com/watch?v=..."
                      aria-label={`Link YouTube ${row.title || `Tập ${idx + 1}`}`}
                      className="w-full min-w-0 flex-1 min-h-[42px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs sm:text-sm font-medium text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-pink-500"
                    />
                    <button
                      type="button"
                      onClick={() => handleDeleteRow(row.id)}
                      title="Xóa tập này"
                      aria-label={`Xóa ${row.title || `Tập ${idx + 1}`}`}
                      className="min-h-[42px] min-w-[42px] px-2.5 rounded-lg bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 dark:hover:bg-rose-900/60 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-800/70 flex items-center justify-center shrink-0 cursor-pointer transition"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {validation?.videoId && (
                  <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-400 pl-0.5">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span>Hợp lệ · Video ID: {validation.videoId}</span>
                  </div>
                )}
                {validation && !validation.videoId && (
                  <div className="flex items-start gap-1.5 text-[11px] font-semibold text-rose-600 dark:text-rose-400 pl-0.5">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{validation.error || 'Link YouTube không hợp lệ.'}</span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* + Thêm tập YouTube Button (Dark Pink, High-Contrast White Text) */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <button
          type="button"
          onClick={handleAddRow}
          className="min-h-[44px] px-4 py-2 rounded-xl bg-pink-600 hover:bg-pink-700 active:bg-pink-800 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 shadow-sm cursor-pointer transition"
        >
          <span>+ Thêm tập YouTube</span>
        </button>

        {safeEpisodes.length > 0 && (
          <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
            Hiện có {safeEpisodes.filter((e) => e.url.trim()).length} / {safeEpisodes.length} tập có link
          </span>
        )}
      </div>

      {/* VIP Lock Toggle */}
      <div className="flex items-center justify-between gap-3 pt-2.5 border-t border-rose-200/70 dark:border-slate-700">
        <div className="min-w-0">
          <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white block">
            Khóa VIP Audio YouTube
          </span>
          <p className="text-[11px] text-slate-600 dark:text-slate-300">
            Mặc định TẮT (miễn phí cho mọi người nghe vì có quảng cáo YouTube; Admin/Tác giả có thể bật khóa VIP)
          </p>
        </div>
        <label className="relative inline-flex items-center cursor-pointer shrink-0">
          <input
            type="checkbox"
            checked={isYoutubeVipLocked}
            onChange={(e) => onChangeVipLocked(e.target.checked)}
            className="sr-only peer"
          />
          <div className="w-11 h-6 bg-slate-200 dark:bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-rose-600"></div>
        </label>
      </div>
    </div>
  );
};
