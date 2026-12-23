import { useId } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { SUS_QUESTIONS_ID, type SurveyQuestionType } from '@utest/shared';
import type { SurveyQuestionItem } from '../../api/client.js';
import { CollapsibleSection } from '../CollapsibleSection.js';
import { Button, Card, Input, Select, Switch } from '../ui/index.js';

export type SurveyQuestionDraft = Omit<SurveyQuestionItem, 'id' | 'studyId' | 'orderIndex'>;

interface SurveyStepSectionProps {
  enableSus: boolean;
  onToggleSus: (val: boolean) => void;
  questionsDraft: SurveyQuestionDraft[];
  onChangeQuestions: (next: SurveyQuestionDraft[]) => void;
  compact?: boolean;
}

export function SurveyStepSection({
  enableSus,
  onToggleSus,
  questionsDraft,
  onChangeQuestions,
  compact = false,
}: SurveyStepSectionProps) {
  const susSwitchId = useId();

  return (
    <div className={compact ? 'space-y-4' : 'max-w-3xl space-y-4'}>
      <Card className="p-5 flex items-center justify-between gap-4">
        <div>
          <label htmlFor={susSwitchId} className="text-sm font-semibold text-ios-ink cursor-pointer">
            Kuesioner SUS (10 Butir Baku)
          </label>
          <p className="text-xs text-ios-secondary mt-0.5">
            Otomatis menghitung skor 0-100, Grade, dan Acceptability.
          </p>
        </div>
        <Switch id={susSwitchId} checked={enableSus} onCheckedChange={onToggleSus} />
      </Card>

      <CollapsibleSection title="Daftar 10 Pernyataan SUS" badge="Standar Brooke">
        <ol className="space-y-2 text-xs text-ios-ink list-decimal list-inside">
          {SUS_QUESTIONS_ID.map((q) => (
            <li key={q.code}>
              <span className="font-medium">{q.code}:</span> {q.text}
            </li>
          ))}
        </ol>
      </CollapsibleSection>

      <CollapsibleSection
        title="Pertanyaan Tambahan"
        badge={questionsDraft.length > 0 ? 'Aktif' : 'Opsional'}
        badgeVariant={questionsDraft.length > 0 ? 'active' : 'optional'}
      >
        <div className="space-y-3">
          {questionsDraft.map((q, idx) => (
            <div
              key={idx}
              className="border border-ios-sep bg-ios-fill-secondary rounded-xl p-3 space-y-2 text-xs"
            >
              <div className="flex items-center gap-2">
                <Select
                  controlSize="sm"
                  aria-label={`Tipe pertanyaan ${idx + 1}`}
                  value={q.questionType}
                  onChange={(e) => {
                    const next = [...questionsDraft];
                    next[idx] = {
                      ...q,
                      questionType: e.target.value as SurveyQuestionType,
                    };
                    onChangeQuestions(next);
                  }}
                >
                  <option value="open_text">Esai Singkat</option>
                  <option value="scale_5">Skala 1-5</option>
                  <option value="multiple_choice">Pilihan Ganda</option>
                </Select>
                <label className="inline-flex items-center gap-1.5 text-ios-ink cursor-pointer">
                  <input
                    type="checkbox"
                    checked={q.isRequired}
                    onChange={(e) => {
                      const next = [...questionsDraft];
                      next[idx] = { ...q, isRequired: e.target.checked };
                      onChangeQuestions(next);
                    }}
                  />
                  Wajib diisi
                </label>
                <button
                  type="button"
                  aria-label={`Hapus pertanyaan ${idx + 1}`}
                  onClick={() => onChangeQuestions(questionsDraft.filter((_, i) => i !== idx))}
                  className="ml-auto p-1 text-ios-secondary hover:text-rose-700 dark:hover:text-rose-300 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
              <Input
                type="text"
                controlSize="sm"
                aria-label={`Teks pertanyaan ${idx + 1}`}
                value={q.prompt}
                onChange={(e) => {
                  const next = [...questionsDraft];
                  next[idx] = { ...q, prompt: e.target.value };
                  onChangeQuestions(next);
                }}
                placeholder="Tulis pertanyaan..."
              />
              {q.questionType === 'multiple_choice' && (
                <Input
                  type="text"
                  controlSize="sm"
                  aria-label={`Pilihan jawaban pertanyaan ${idx + 1}`}
                  value={(q.options ?? []).join(', ')}
                  onChange={(e) => {
                    const next = [...questionsDraft];
                    next[idx] = {
                      ...q,
                      options: e.target.value
                        .split(',')
                        .map((s) => s.trim())
                        .filter(Boolean),
                    };
                    onChangeQuestions(next);
                  }}
                  placeholder="Pilihan (pisahkan dengan koma, mis. Mudah, Cukup, Sulit)"
                />
              )}
            </div>
          ))}

          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              onChangeQuestions([
                ...questionsDraft,
                { questionType: 'open_text', prompt: '', options: [], isRequired: true },
              ])
            }
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            Tambah Pertanyaan
          </Button>
        </div>
      </CollapsibleSection>
    </div>
  );
}
