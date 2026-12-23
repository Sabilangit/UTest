import { useId } from 'react';
import { CheckCircle2, RotateCcw, SkipForward, X } from 'lucide-react';
import { DEFAULT_POST_TASK_FEEDBACK_TAGS } from '@utest/shared';
import { Button, Textarea } from '../../../components/ui/index.js';

interface PrototypePostTaskModalProps {
  postModal: { status: 'success' | 'give_up' } | null;
  postSeqEnabled: boolean;
  postSeqPrompt: string;
  postTextEnabled: boolean;
  postTextPrompt: string;
  seqScore: number | null;
  onSelectSeqScore: (n: number) => void;
  feedbackText: string;
  onChangeFeedbackText: (val: string) => void;
  selectedFeedbackTags: string[];
  onToggleFeedbackTag: (tag: string) => void;
  submittingState: boolean;
  onSubmitPostModal: () => void;
  singlePreviewDone: boolean;
  onRestartSinglePreview: () => void;
  onCloseTab: () => void;
}

export function PrototypePostTaskModal({
  postModal,
  postSeqEnabled,
  postSeqPrompt,
  postTextEnabled,
  postTextPrompt,
  seqScore,
  onSelectSeqScore,
  feedbackText,
  onChangeFeedbackText,
  selectedFeedbackTags,
  onToggleFeedbackTag,
  submittingState,
  onSubmitPostModal,
  singlePreviewDone,
  onRestartSinglePreview,
  onCloseTab,
}: PrototypePostTaskModalProps) {
  const postTitleId = useId();
  const feedbackId = useId();
  const previewTitleId = useId();

  return (
    <>
      {postModal && (
        <div className="mz-workspace fixed inset-0 z-50 bg-slate-950/45 dark:bg-black/70 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4 ios-backdrop">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={postTitleId}
            className="bg-mz-surface border border-mz-border rounded-t-[24px] sm:rounded-2xl w-full max-w-md p-6 space-y-5 shadow-[var(--ios-shadow-sheet)] ios-dialog-panel"
          >
            <div
              aria-hidden="true"
              className="sm:hidden w-9 h-1 rounded-full bg-mz-border-strong mx-auto -mt-2 mb-1"
            />
            <div className="flex items-center gap-2.5">
              {postModal.status === 'success' ? (
                <span className="w-8 h-8 rounded-full bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/60 flex items-center justify-center text-emerald-600 dark:text-emerald-400 shrink-0">
                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                </span>
              ) : (
                <span className="w-8 h-8 rounded-full bg-mz-tile border border-mz-border flex items-center justify-center text-mz-muted shrink-0">
                  <SkipForward className="w-4 h-4" aria-hidden="true" />
                </span>
              )}
              <div>
                <h2 id={postTitleId} className="text-[15px] font-semibold text-mz-ink">
                  {postModal.status === 'success' ? 'Task Selesai' : 'Task Dilewati'}
                </h2>
                <p className="text-[11.5px] text-mz-muted">
                  Bantu kami menilai pengalaman task ini.
                </p>
              </div>
            </div>

            {postSeqEnabled && (
              <div className="space-y-2">
                <p className="text-xs font-medium text-mz-ink">{postSeqPrompt}</p>
                <div role="radiogroup" aria-label={postSeqPrompt} className="grid grid-cols-7 gap-1.5">
                  {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                    <button
                      key={n}
                      type="button"
                      role="radio"
                      aria-checked={seqScore === n}
                      onClick={() => onSelectSeqScore(n)}
                      className={`min-h-[44px] rounded-xl border text-xs font-semibold tabular-nums cursor-pointer transition-all utest-pressable ${
                        seqScore === n
                          ? 'bg-mz-accent text-white border-mz-accent shadow-xs'
                          : 'bg-mz-surface text-mz-ink border-mz-border hover:border-mz-accent/50 hover:bg-mz-accent-soft/45'
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
                <div className="flex justify-between text-[11px] text-mz-muted">
                  <span>Sangat Sulit</span>
                  <span>Sangat Mudah</span>
                </div>
              </div>
            )}

            {postTextEnabled && (
              <div className="space-y-2">
                <label
                  htmlFor={feedbackId}
                  className="block text-xs font-medium text-mz-ink"
                >
                  {postTextPrompt}
                </label>
                <div
                  className="flex flex-wrap gap-1.5"
                  role="group"
                  aria-label="Pilih kendala atau kesan cepat"
                >
                  {DEFAULT_POST_TASK_FEEDBACK_TAGS.map((tag) => {
                    const active = selectedFeedbackTags.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onToggleFeedbackTag(tag)}
                        className={`min-h-[34px] px-2.5 py-1 rounded-full border text-[11px] font-medium cursor-pointer transition-colors utest-pressable ${
                          active
                            ? 'bg-mz-accent text-white border-mz-accent'
                            : 'bg-mz-tile text-mz-ink border-mz-border hover:border-mz-accent/45 hover:bg-mz-accent-soft/40'
                        }`}
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>
                <Textarea
                  id={feedbackId}
                  rows={2}
                  controlSize="md"
                  value={feedbackText}
                  onChange={(e) => onChangeFeedbackText(e.target.value)}
                  placeholder="Opsional..."
                />
              </div>
            )}

            <Button
              variant="primary"
              size="md"
              loading={submittingState}
              disabled={submittingState || (postSeqEnabled && seqScore === null)}
              onClick={onSubmitPostModal}
              className="w-full py-2.5"
            >
              {submittingState ? 'Menyimpan...' : 'Lanjut'}
            </Button>
          </div>
        </div>
      )}

      {singlePreviewDone && (
        <div className="mz-workspace fixed inset-0 z-50 bg-slate-950/45 dark:bg-black/70 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4 ios-backdrop">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={previewTitleId}
            className="bg-mz-surface border border-mz-border rounded-t-[24px] sm:rounded-2xl w-full max-w-sm p-6 text-center space-y-3 shadow-[var(--ios-shadow-sheet)] ios-dialog-panel"
          >
            <div
              aria-hidden="true"
              className="sm:hidden w-9 h-1 rounded-full bg-mz-border-strong mx-auto -mt-2 mb-1"
            />
            <div className="w-10 h-10 rounded-full bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/60 flex items-center justify-center text-emerald-600 dark:text-emerald-400 mx-auto">
              <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
            </div>
            <h2 id={previewTitleId} className="text-[15px] font-semibold text-mz-ink">
              Uji Task Selesai
            </h2>
            <p className="text-xs text-mz-muted">Mode preview tidak mencatat data ke laporan.</p>
            <div className="flex items-center justify-center gap-2 pt-2">
              <Button variant="secondary" size="sm" onClick={onRestartSinglePreview}>
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                Ulangi
              </Button>
              <Button variant="primary" size="sm" onClick={onCloseTab}>
                <X className="w-3.5 h-3.5" aria-hidden="true" />
                Tutup Tab
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
