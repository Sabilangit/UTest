import { CheckCircle2, ClipboardCheck, MessageSquare, Trophy } from 'lucide-react';
import { parseThankYouMessage, type ProfileFieldDef } from '@utest/shared';
import type { SurveyQuestionDraft } from '../builder/SurveyStepSection.js';

export function WelcomeScreenPreview({
  title,
  message,
  collectParticipantName,
  profileFields,
  consentEnabled,
}: {
  title: string;
  message: string;
  collectParticipantName: boolean;
  profileFields: ProfileFieldDef[];
  consentEnabled: boolean;
}) {
  return (
    <div className="h-full w-full flex items-center justify-center p-6">
      <div className="w-full max-w-[340px] bg-mz-surface border border-mz-border rounded-2xl shadow-[0_12px_32px_rgba(15,23,42,0.06)] overflow-hidden flex flex-col">
        <div className="p-6 space-y-4">
          <div className="w-11 h-11 rounded-xl bg-mz-accent-soft text-mz-accent flex items-center justify-center">
            <MessageSquare className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="space-y-2">
            <h3 className="text-lg font-bold text-mz-ink tracking-tight">
              {title.trim() || 'Selamat datang'}
            </h3>
            <p className="text-xs text-mz-muted leading-relaxed whitespace-pre-line">
              {message.trim() ||
                'Anda telah diundang untuk mengikuti aktivitas uji coba. Tidak ada jawaban yang benar atau salah, cukup jalankan secara alami.'}
            </p>
          </div>

          {(collectParticipantName || profileFields.length > 0) && (
            <div className="space-y-2 pt-2 border-t border-mz-border">
              {collectParticipantName && (
                <div className="space-y-1">
                  <div className="text-[11px] font-medium text-mz-muted">Nama Anda</div>
                  <div className="h-8 rounded-lg border border-mz-border bg-mz-tile/60 px-2.5 flex items-center text-[11px] text-mz-muted/70">
                    Nama singkat...
                  </div>
                </div>
              )}
              {profileFields.slice(0, 2).map((f) => (
                <div key={f.id} className="space-y-1">
                  <div className="text-[11px] font-medium text-mz-muted">
                    {f.label}
                    {f.required && <span className="text-rose-500 ml-0.5">*</span>}
                  </div>
                  <div className="h-8 rounded-lg border border-mz-border bg-mz-tile/60 px-2.5 flex items-center text-[11px] text-mz-muted/70">
                    {f.fieldType === 'select' ? 'Pilih opsi...' : 'Isi jawaban...'}
                  </div>
                </div>
              ))}
              {profileFields.length > 2 && (
                <div className="text-[11px] text-mz-muted">
                  +{profileFields.length - 2} field profil lainnya
                </div>
              )}
            </div>
          )}

          {consentEnabled && (
            <div className="flex items-start gap-2 pt-1 text-[11px] text-mz-muted">
              <span className="mt-0.5 w-3.5 h-3.5 rounded border border-mz-border-strong shrink-0" />
              <span>Saya menyetujui partisipasi dan perekaman sesi uji coba ini.</span>
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-mz-border bg-mz-surface">
          <div className="w-full py-2.5 rounded-lg bg-mz-accent text-white text-center text-xs font-semibold">
            Mulai Tes
          </div>
        </div>
      </div>
    </div>
  );
}

export function SurveyScreenPreview({
  enableSus,
  questions,
}: {
  enableSus: boolean;
  questions: SurveyQuestionDraft[];
}) {
  return (
    <div className="h-full w-full flex items-center justify-center p-6">
      <div className="w-full max-w-[360px] bg-mz-surface border border-mz-border rounded-2xl shadow-[0_12px_32px_rgba(15,23,42,0.06)] overflow-hidden">
        <div className="p-5 space-y-4">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-lg bg-[#0D9488] text-white flex items-center justify-center shrink-0">
              <ClipboardCheck className="w-4 h-4" aria-hidden="true" />
            </span>
            <div>
              <div className="text-sm font-semibold text-mz-ink">Survei Pasca-Uji</div>
              <div className="text-[11px] text-mz-muted tabular-nums">
                {enableSus ? '10 butir SUS' : 'SUS nonaktif'} · {questions.length} pertanyaan kustom
              </div>
            </div>
          </div>

          {enableSus ? (
            <div className="rounded-xl border border-mz-border bg-mz-tile/50 p-3.5 space-y-2.5">
              <div className="text-xs font-medium text-mz-ink">
                1. Saya berpikir akan sering menggunakan sistem ini.
              </div>
              <div className="grid grid-cols-5 gap-1.5">
                {[1, 2, 3, 4, 5].map((n) => (
                  <div
                    key={n}
                    className={`h-8 rounded-lg border text-xs font-semibold tabular-nums flex items-center justify-center ${
                      n === 4
                        ? 'border-mz-accent bg-mz-accent-soft text-mz-accent'
                        : 'border-mz-border bg-mz-surface text-mz-muted'
                    }`}
                  >
                    {n}
                  </div>
                ))}
              </div>
              <div className="flex justify-between text-[10px] text-mz-muted">
                <span>Sangat Tidak Setuju</span>
                <span>Sangat Setuju</span>
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-mz-border-strong p-3 text-xs text-mz-muted text-center">
              Kuesioner SUS dimatikan.
            </div>
          )}

          {questions.length > 0 && (
            <div className="space-y-1.5 pt-2 border-t border-mz-border">
              <div className="text-[11px] font-medium text-mz-muted">
                Pertanyaan Tambahan ({questions.length})
              </div>
              {questions.slice(0, 2).map((q, idx) => (
                <div
                  key={idx}
                  className="text-xs text-mz-ink bg-mz-tile/60 rounded-lg px-2.5 py-2 truncate"
                >
                  {q.prompt.trim() || `Pertanyaan #${idx + 1}`}
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="px-5 py-3.5 border-t border-mz-border">
          <div className="w-full py-2 rounded-lg bg-mz-accent text-white text-center text-xs font-semibold">
            Kirim Jawaban
          </div>
        </div>
      </div>
    </div>
  );
}

export function ThankYouScreenPreview({
  title,
  rawMessage,
}: {
  title: string;
  rawMessage: string;
}) {
  const parsed = parseThankYouMessage(rawMessage);
  return (
    <div className="h-full w-full flex items-center justify-center p-6">
      <div className="w-full max-w-[340px] bg-mz-surface border border-mz-border rounded-2xl shadow-[0_12px_32px_rgba(15,23,42,0.06)] p-6 text-center space-y-4">
        <div className="w-12 h-12 mx-auto rounded-2xl bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
          <Trophy className="w-6 h-6" aria-hidden="true" />
        </div>
        <div className="space-y-1.5">
          <h3 className="text-lg font-bold text-mz-ink tracking-tight">
            {title.trim() || 'Terima kasih!'}
          </h3>
          <p className="text-xs text-mz-muted leading-relaxed whitespace-pre-line">
            {parsed.body.trim() ||
              'Partisipasi dan masukan Anda sangat berharga untuk meningkatkan pengalaman produk ini.'}
          </p>
        </div>
        {parsed.ctaLabel && parsed.ctaUrl && (
          <div className="pt-1">
            <span className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-mz-accent text-white text-xs font-semibold">
              {parsed.ctaLabel}
            </span>
          </div>
        )}
        <div className="pt-2 flex items-center justify-center gap-1.5 text-[11px] text-emerald-700 dark:text-emerald-400 font-medium">
          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Jawaban Anda telah direkam</span>
        </div>
      </div>
    </div>
  );
}
