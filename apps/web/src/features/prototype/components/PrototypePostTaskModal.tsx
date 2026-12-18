import { useId } from 'react';
import { RotateCcw, X } from 'lucide-react';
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
        <div className="fixed inset-0 z-50 bg-black/45 dark:bg-black/65 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4 ios-backdrop">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={postTitleId}
            className="bg-ios-elevated border border-ios-sep rounded-t-[24px] sm:rounded-[22px] w-full max-w-md p-5 space-y-4 shadow-[var(--ios-shadow-sheet)] ios-dialog-panel"
          >
            <div
              aria-hidden="true"
              className="sm:hidden w-9 h-1 rounded-full bg-ios-sep-strong mx-auto -mt-1 mb-1"
            />
            <h2 id={postTitleId} className="text-sm font-semibold text-ios-ink">
              {postModal.status === 'success' ? 'Task Selesai' : 'Task Dilewati'}
            </h2>

            {postSeqEnabled && (
              <div className="space-y-2">
                <p className="text-xs font-medium text-ios-secondary">{postSeqPrompt}</p>
                <div role="radiogroup" aria-label={postSeqPrompt} className="grid grid-cols-7 gap-1.5">
                  {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                    <button
                      key={n}
                      type="button"
                      role="radio"
                      aria-checked={seqScore === n}
                      onClick={() => onSelectSeqScore(n)}
                      className={`min-h-[44px] rounded-xl border text-xs font-semibold tabular-nums cursor-pointer transition-colors utest-pressable ${
                        seqScore === n
                          ? 'bg-ios-primary text-ios-primary-fg border-ios-primary'
                          : 'bg-ios-surface text-ios-ink border-ios-sep hover:bg-ios-fill'
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
                <div className="flex justify-between text-[11px] text-ios-secondary">
                  <span>Sangat Sulit</span>
                  <span>Sangat Mudah</span>
                </div>
              </div>
            )}

            {postTextEnabled && (
              <div className="space-y-2">
                <label
                  htmlFor={feedbackId}
                  className="block text-xs font-medium text-ios-secondary"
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
                            ? 'bg-ios-primary text-ios-primary-fg border-ios-primary'
                            : 'bg-ios-fill-secondary text-ios-ink border-ios-sep hover:bg-ios-fill'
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
        <div className="fixed inset-0 z-50 bg-black/45 dark:bg-black/65 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4 ios-backdrop">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={previewTitleId}
            className="bg-ios-elevated border border-ios-sep rounded-t-[24px] sm:rounded-[22px] w-full max-w-sm p-5 text-center space-y-3 shadow-[var(--ios-shadow-sheet)] ios-dialog-panel"
          >
            <div
              aria-hidden="true"
              className="sm:hidden w-9 h-1 rounded-full bg-ios-sep-strong mx-auto -mt-1 mb-1"
            />
            <h2 id={previewTitleId} className="text-sm font-semibold text-ios-ink">
              Uji Task Selesai
            </h2>
            <p className="text-xs text-ios-secondary">Mode preview tidak mencatat data ke laporan.</p>
            <div className="flex items-center justify-center gap-2 pt-1">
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
