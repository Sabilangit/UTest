import { useId } from 'react';
import { RotateCcw, X } from 'lucide-react';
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
        <div className="fixed inset-0 z-50 bg-zinc-950/45 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4 utest-fade-in">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={postTitleId}
            className="bg-white border border-zinc-200 rounded-t-2xl sm:rounded-xl w-full max-w-md p-5 space-y-4 shadow-lg utest-sheet-in sm:utest-scale-in"
          >
            <div
              aria-hidden="true"
              className="sm:hidden w-9 h-1 rounded-full bg-zinc-200 mx-auto -mt-1 mb-1"
            />
            <h2 id={postTitleId} className="text-sm font-semibold text-zinc-900">
              {postModal.status === 'success' ? 'Task Selesai' : 'Task Dilewati'}
            </h2>

            {postSeqEnabled && (
              <div className="space-y-2">
                <p className="text-xs font-medium text-zinc-700">{postSeqPrompt}</p>
                <div role="radiogroup" aria-label={postSeqPrompt} className="grid grid-cols-7 gap-1.5">
                  {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                    <button
                      key={n}
                      type="button"
                      role="radio"
                      aria-checked={seqScore === n}
                      onClick={() => onSelectSeqScore(n)}
                      className={`min-h-[44px] rounded-md border text-xs font-semibold tabular-nums cursor-pointer transition-colors ${
                        seqScore === n
                          ? 'bg-zinc-900 text-white border-zinc-900'
                          : 'bg-white text-zinc-800 border-zinc-200 hover:bg-zinc-50'
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
                <div className="flex justify-between text-[11px] text-zinc-500">
                  <span>Sangat Sulit</span>
                  <span>Sangat Mudah</span>
                </div>
              </div>
            )}

            {postTextEnabled && (
              <div>
                <label
                  htmlFor={feedbackId}
                  className="block text-xs font-medium text-zinc-700 mb-1"
                >
                  {postTextPrompt}
                </label>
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
        <div className="fixed inset-0 z-50 bg-zinc-950/45 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4 utest-fade-in">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={previewTitleId}
            className="bg-white border border-zinc-200 rounded-t-2xl sm:rounded-xl w-full max-w-sm p-5 text-center space-y-3 shadow-lg utest-sheet-in sm:utest-scale-in"
          >
            <h2 id={previewTitleId} className="text-sm font-semibold text-zinc-900">
              Uji Task Selesai
            </h2>
            <p className="text-xs text-zinc-600">Mode preview tidak mencatat data ke laporan.</p>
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
