import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  Crosshair,
  Eye,
  Play,
  Plus,
  Share2,
  Trash2,
} from 'lucide-react';
import {
  DEFAULT_GUARDRAIL_CONFIG,
  SUS_QUESTIONS_ID,
  type MissionSuccessType,
  type ProfileFieldDef,
  type StudyStatus,
  type SurveyQuestionType,
} from '@utest/shared';
import {
  apiFetch,
  ApiError,
  type AuthUser,
  type MissionItem,
  type StudyDetail,
  type SurveyQuestionItem,
} from '../../api/client.js';
import { AppHeader } from '../../components/AppHeader.js';
import { CollapsibleSection } from '../../components/CollapsibleSection.js';
import { GuardrailEditor } from '../../components/GuardrailEditor.js';
import { MissionBarPreview } from '../../components/MissionBarPreview.js';
import { PreFlightModal } from '../../components/PreFlightModal.js';
import { ShareKitModal } from '../../components/ShareKitModal.js';
import { BuilderSkeleton } from '../../components/Skeletons.js';
import { SnippetTabs } from '../../components/SnippetTabs.js';
import { useToast } from '../../components/ToastProvider.js';
import { TooltipIcon } from '../../components/TooltipIcon.js';

const STATUS_BADGE: Record<StudyStatus, { label: string; cls: string }> = {
  draft: { label: 'Draft', cls: 'bg-zinc-100 text-zinc-700 border-zinc-200' },
  active: { label: 'Aktif', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  paused: { label: 'Dijeda', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
  closed: { label: 'Ditutup', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
};

const SUCCESS_TYPE_LABELS: { value: MissionSuccessType; label: string }[] = [
  { value: 'url_contains', label: 'URL Mengandung' },
  { value: 'url_exact', label: 'URL Persis' },
  { value: 'url_regex', label: 'URL Regex' },
  { value: 'element_click', label: 'Klik Elemen' },
  { value: 'element_visible', label: 'Elemen Muncul' },
  { value: 'manual', label: 'Tombol Selesai Manual' },
];

export function StudyBuilderPage({ user }: { user: AuthUser }) {
  const { id: studyId = '' } = useParams();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [selectedMissionId, setSelectedMissionId] = useState<string | null>(null);
  const [mobilePreviewOpen, setMobilePreviewOpen] = useState(false);
  const [preFlightOpen, setPreFlightOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);

  // Local editable drafts
  const [studyDraft, setStudyDraft] = useState<StudyDetail | null>(null);
  const [missionDraft, setMissionDraft] = useState<MissionItem | null>(null);
  const [questionsDraft, setQuestionsDraft] = useState<
    Omit<SurveyQuestionItem, 'id' | 'studyId' | 'orderIndex'>[]
  >([]);
  const [studyDirty, setStudyDirty] = useState(false);
  const [missionDirty, setMissionDirty] = useState(false);
  const [questionsDirty, setQuestionsDirty] = useState(false);

  // Visual Picker polling
  const [pickerState, setPickerState] = useState<{
    token: string;
    purpose: 'success_target' | 'guardrail_selector';
  } | null>(null);
  const pickerIntervalRef = useRef<number | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['study', studyId],
    queryFn: () => apiFetch<{ study: StudyDetail }>(`/api/studies/${studyId}`),
    enabled: Boolean(studyId),
  });

  useEffect(() => {
    if (!data?.study) return;
    if (!studyDirty) {
      setStudyDraft(data.study);
    }
    if (!questionsDirty) {
      setQuestionsDraft(
        data.study.surveyQuestions.map((q) => ({
          questionType: q.questionType,
          prompt: q.prompt,
          options: q.options,
          isRequired: q.isRequired,
        })),
      );
    }
    const missions = data.study.missions;
    if (missions.length > 0) {
      const targetId =
        selectedMissionId && missions.some((m) => m.id === selectedMissionId)
          ? selectedMissionId
          : missions[0].id;
      if (targetId !== selectedMissionId) {
        setSelectedMissionId(targetId);
      }
      if (!missionDirty) {
        const found = missions.find((m) => m.id === targetId) ?? missions[0];
        setMissionDraft(found);
      }
    } else {
      setSelectedMissionId(null);
      setMissionDraft(null);
    }
  }, [data, studyDirty, missionDirty, questionsDirty, selectedMissionId]);

  useEffect(() => {
    if (!pickerState) return;
    pickerIntervalRef.current = window.setInterval(async () => {
      try {
        const res = await apiFetch<{
          status: 'pending' | 'picked';
          selector?: string;
        }>(`/api/studies/${studyId}/picker-session/${pickerState.token}`);
        if (res.status === 'picked' && res.selector) {
          const pickedSelector = res.selector;
          if (pickerState.purpose === 'success_target') {
            setMissionDraft((prev) =>
              prev
                ? {
                    ...prev,
                    successType:
                      prev.successType === 'element_visible' ||
                      prev.successType === 'element_click'
                        ? prev.successType
                        : 'element_click',
                    successValue: pickedSelector,
                  }
                : prev,
            );
            setMissionDirty(true);
            toast(`Target dipilih: ${pickedSelector}`);
          } else {
            setMissionDraft((prev) => {
              if (!prev) return prev;
              const cfg = prev.guardrailConfig;
              const list =
                cfg.strictGuardMode === 'block_list'
                  ? [...new Set([...cfg.blockedSelectors, pickedSelector])]
                  : [...new Set([...cfg.allowedSelectors, pickedSelector])];
              return {
                ...prev,
                guardrailConfig:
                  cfg.strictGuardMode === 'block_list'
                    ? { ...cfg, blockedSelectors: list }
                    : { ...cfg, allowedSelectors: list },
              };
            });
            setMissionDirty(true);
            toast(`Selector Guardrail ditambahkan: ${pickedSelector}`);
          }
          setPickerState(null);
        }
      } catch {
        setPickerState(null);
      }
    }, 1500);

    return () => {
      if (pickerIntervalRef.current) {
        window.clearInterval(pickerIntervalRef.current);
      }
    };
  }, [pickerState, studyId, toast]);

  const saveStudyMutation = useMutation({
    mutationFn: (draft: StudyDetail) =>
      apiFetch<{ study: StudyDetail }>(`/api/studies/${studyId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          title: draft.title,
          description: draft.description,
          baseUrl: draft.baseUrl,
          maxRespondents: draft.maxRespondents,
          welcomeTitle: draft.welcomeTitle,
          welcomeMessage: draft.welcomeMessage,
          collectParticipantName: draft.collectParticipantName,
          profileFields: draft.profileFields,
          thankYouTitle: draft.thankYouTitle,
          thankYouMessage: draft.thankYouMessage,
          demoAccountEnabled: draft.demoAccountEnabled,
          demoAccountLabel: draft.demoAccountLabel,
          demoAccountEmail: draft.demoAccountEmail,
          demoAccountPassword: draft.demoAccountPassword,
          demoAccountNote: draft.demoAccountNote,
          enableClickTracking: draft.enableClickTracking,
          enableSessionReplay: draft.enableSessionReplay,
          enableSus: draft.enableSus,
        }),
      }),
    onSuccess: () => {
      setStudyDirty(false);
      queryClient.invalidateQueries({ queryKey: ['study', studyId] });
      toast('Perubahan studi disimpan');
    },
    onError: (err) => {
      toast(err instanceof ApiError ? err.message : 'Gagal menyimpan studi', 'error');
    },
  });

  const saveMissionMutation = useMutation({
    mutationFn: (m: MissionItem) =>
      apiFetch(`/api/studies/${studyId}/missions/${m.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          title: m.title,
          contextText: m.contextText,
          instruction: m.instruction,
          hintText: m.hintText,
          guardrailConfig: m.guardrailConfig,
          startUrl: m.startUrl,
          successType: m.successType,
          successValue: m.successValue,
          postSeqEnabled: m.postSeqEnabled,
          postSeqPrompt: m.postSeqPrompt,
          postTextEnabled: m.postTextEnabled,
          postTextPrompt: m.postTextPrompt,
        }),
      }),
    onSuccess: () => {
      setMissionDirty(false);
      queryClient.invalidateQueries({ queryKey: ['study', studyId] });
      toast('Task disimpan');
    },
    onError: (err) => {
      toast(err instanceof ApiError ? err.message : 'Gagal menyimpan task', 'error');
    },
  });

  const saveQuestionsMutation = useMutation({
    mutationFn: (questions: typeof questionsDraft) =>
      apiFetch(`/api/studies/${studyId}/survey-questions`, {
        method: 'PUT',
        body: JSON.stringify({ questions }),
      }),
    onSuccess: () => {
      setQuestionsDirty(false);
      queryClient.invalidateQueries({ queryKey: ['study', studyId] });
      toast('Pertanyaan survei disimpan');
    },
    onError: () => toast('Gagal menyimpan pertanyaan', 'error'),
  });

  const addMissionMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ mission: MissionItem }>(`/api/studies/${studyId}/missions`, {
        method: 'POST',
        body: JSON.stringify({
          title: `Task ${(studyDraft?.missions.length ?? 0) + 1}`,
          contextText: '',
          instruction: 'Jelaskan langkah yang perlu dilakukan responden.',
          hintText: '',
          guardrailConfig: DEFAULT_GUARDRAIL_CONFIG,
          startUrl: '/',
          successType: 'url_contains',
          successValue: '/',
        }),
      }),
    onSuccess: (res) => {
      setMissionDirty(false);
      setSelectedMissionId(res.mission.id);
      setMissionDraft(res.mission);
      queryClient.invalidateQueries({ queryKey: ['study', studyId] });
      toast('Task baru ditambahkan');
    },
  });

  const deleteMissionMutation = useMutation({
    mutationFn: (missionId: string) =>
      apiFetch(`/api/studies/${studyId}/missions/${missionId}`, { method: 'DELETE' }),
    onSuccess: () => {
      setMissionDirty(false);
      setSelectedMissionId(null);
      queryClient.invalidateQueries({ queryKey: ['study', studyId] });
      toast('Task dihapus');
    },
  });

  const reorderMutation = useMutation({
    mutationFn: (orderedIds: string[]) =>
      apiFetch(`/api/studies/${studyId}/missions/reorder`, {
        method: 'PUT',
        body: JSON.stringify({ orderedIds }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['study', studyId] });
    },
  });

  const statusMutation = useMutation({
    mutationFn: (status: StudyStatus) =>
      apiFetch(`/api/studies/${studyId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    onSuccess: (_, status) => {
      setPreFlightOpen(false);
      queryClient.invalidateQueries({ queryKey: ['study', studyId] });
      toast(status === 'active' ? 'Studi dipublikasikan' : 'Status studi diperbarui');
    },
    onError: (err) => {
      toast(err instanceof ApiError ? err.message : 'Gagal mengubah status', 'error');
    },
  });

  const startVisualPicker = async (purpose: 'success_target' | 'guardrail_selector') => {
    if (!missionDraft || !studyDraft) return;
    try {
      const res = await apiFetch<{ pickerToken: string; pickerUrl: string }>(
        `/api/studies/${studyId}/picker-session`,
        {
          method: 'POST',
          body: JSON.stringify({
            targetUrl: missionDraft.startUrl || studyDraft.baseUrl,
            purpose,
          }),
        },
      );
      window.open(res.pickerUrl, '_blank', 'noopener');
      setPickerState({ token: res.pickerToken, purpose });
      toast('Klik elemen target di tab web target yang baru dibuka', 'info');
    } catch {
      toast('Gagal memulai Visual Picker', 'error');
    }
  };

  const handleSaveAll = async () => {
    if (studyDirty && studyDraft) {
      await saveStudyMutation.mutateAsync(studyDraft);
    }
    if (missionDirty && missionDraft) {
      await saveMissionMutation.mutateAsync(missionDraft);
    }
    if (questionsDirty) {
      await saveQuestionsMutation.mutateAsync(questionsDraft);
    }
  };

  const handleDiscardAll = () => {
    if (data?.study) {
      setStudyDraft(data.study);
      const found = data.study.missions.find((m) => m.id === selectedMissionId);
      if (found) setMissionDraft(found);
      setQuestionsDraft(
        data.study.surveyQuestions.map((q) => ({
          questionType: q.questionType,
          prompt: q.prompt,
          options: q.options,
          isRequired: q.isRequired,
        })),
      );
    }
    setStudyDirty(false);
    setMissionDirty(false);
    setQuestionsDirty(false);
  };

  const moveMission = (idx: number, dir: -1 | 1) => {
    if (!studyDraft) return;
    const list = [...studyDraft.missions];
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= list.length) return;
    [list[idx], list[targetIdx]] = [list[targetIdx], list[idx]];
    setStudyDraft({ ...studyDraft, missions: list });
    reorderMutation.mutate(list.map((m) => m.id));
  };

  if (isLoading || !studyDraft) {
    return (
      <div className="min-h-screen bg-zinc-50">
        <AppHeader user={user} />
        <BuilderSkeleton />
      </div>
    );
  }

  const anyDirty = studyDirty || missionDirty || questionsDirty;
  const badge = STATUS_BADGE[studyDraft.status];

  const updateStudyField = <K extends keyof StudyDetail>(key: K, val: StudyDetail[K]) => {
    setStudyDraft((prev) => (prev ? { ...prev, [key]: val } : prev));
    setStudyDirty(true);
  };

  const updateMissionField = <K extends keyof MissionItem>(key: K, val: MissionItem[K]) => {
    setMissionDraft((prev) => (prev ? { ...prev, [key]: val } : prev));
    setMissionDirty(true);
  };

  const addProfileField = () => {
    if (studyDraft.profileFields.length >= 5) return;
    const next: ProfileFieldDef = {
      id: `field_${Date.now()}`,
      label: 'Pertanyaan Profil',
      fieldType: 'text',
      required: true,
    };
    updateStudyField('profileFields', [...studyDraft.profileFields, next]);
  };

  return (
    <div className="min-h-screen bg-zinc-50 pb-20">
      <AppHeader user={user} />

      {/* Sticky Sub-Header */}
      <div className="sticky top-0 z-30 bg-white border-b border-zinc-200">
        <div className="max-w-6xl mx-auto px-4 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              to="/studies"
              className="p-1.5 rounded-md border border-zinc-200 text-zinc-600 hover:bg-zinc-50"
              title="Kembali"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <h1 className="text-sm font-semibold text-zinc-900 truncate">{studyDraft.title}</h1>
            <span
              className={`text-[11px] font-medium px-2 py-0.5 rounded-full border shrink-0 ${badge.cls}`}
            >
              {badge.label}
            </span>
            <span className="text-xs text-zinc-400 hidden md:inline shrink-0">
              {anyDirty ? 'Belum disimpan' : 'Tersimpan'}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={async () => {
                try {
                  const res = await apiFetch<{ welcomePreviewUrl: string }>(
                    `/api/studies/${studyId}/preview`,
                    { method: 'POST' },
                  );
                  window.open(res.welcomePreviewUrl, '_blank', 'noopener');
                } catch {
                  toast('Gagal memulai Mode Preview', 'error');
                }
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-zinc-200 bg-white text-violet-700 hover:bg-violet-50 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              Preview
            </button>
            <button
              type="button"
              onClick={() => setShareOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" />
              Bagikan
            </button>
            {studyDraft.status === 'active' ? (
              <button
                type="button"
                onClick={() => statusMutation.mutate('paused')}
                className="px-3.5 py-1.5 text-xs font-medium rounded-md border border-zinc-200 bg-white text-zinc-800 hover:bg-zinc-50 cursor-pointer"
              >
                Pause
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setPreFlightOpen(true)}
                className="px-3.5 py-1.5 text-xs font-medium rounded-md bg-zinc-900 text-white hover:bg-zinc-800 cursor-pointer"
              >
                Publish
              </button>
            )}
          </div>
        </div>

        {/* Stepper Bar */}
        <div className="max-w-6xl mx-auto px-4 border-t border-zinc-100 flex items-center gap-2 overflow-x-auto py-2">
          {[
            {
              num: 1 as const,
              label: '1. Setup & Pasang',
              done: Boolean(studyDraft.verifiedAt),
            },
            {
              num: 2 as const,
              label: `2. Task (${studyDraft.missions.length})`,
              done: false,
            },
            {
              num: 3 as const,
              label: '3. SUS',
              done: false,
            },
            {
              num: 4 as const,
              label: '4. Sebar',
              done: studyDraft.status === 'active',
            },
          ].map((item) => (
            <button
              key={item.num}
              type="button"
              onClick={() => setStep(item.num)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                step === item.num
                  ? 'bg-zinc-900 text-white'
                  : 'bg-zinc-50 text-zinc-600 hover:bg-zinc-100 border border-zinc-200'
              }`}
            >
              {item.done && <Check className="w-3.5 h-3.5 text-emerald-500" />}
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <main className="max-w-6xl mx-auto px-4 py-6">
        {/* STEP 1: SETUP & PASANG */}
        {step === 1 && (
          <div className="max-w-3xl space-y-4">
            <div className="bg-white border border-zinc-200 rounded-lg p-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1">Judul Studi</label>
                <input
                  type="text"
                  value={studyDraft.title}
                  onChange={(e) => updateStudyField('title', e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-zinc-200 rounded-md focus:outline-none focus:border-zinc-900"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-zinc-700 mb-1">
                    URL Web Target
                  </label>
                  <input
                    type="url"
                    value={studyDraft.baseUrl}
                    onChange={(e) => updateStudyField('baseUrl', e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-zinc-200 rounded-md focus:outline-none focus:border-zinc-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">
                    Batas Responden
                    <TooltipIcon text="Studi otomatis ditutup saat kuota responden selesai tercapai." />
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={10000}
                    value={studyDraft.maxRespondents ?? ''}
                    onChange={(e) =>
                      updateStudyField(
                        'maxRespondents',
                        e.target.value ? Number(e.target.value) : null,
                      )
                    }
                    placeholder="Tanpa batas"
                    className="w-full px-3 py-2 text-sm tabular-nums border border-zinc-200 rounded-md focus:outline-none focus:border-zinc-900"
                  />
                </div>
              </div>
            </div>

            <SnippetTabs
              studyId={studyDraft.id}
              baseUrl={studyDraft.baseUrl}
              verifiedAt={studyDraft.verifiedAt}
              snippets={studyDraft.snippets}
              onVerified={(ts) => {
                setStudyDraft((prev) => (prev ? { ...prev, verifiedAt: ts } : prev));
              }}
            />

            <CollapsibleSection
              title="Profil Responden"
              badge={studyDraft.profileFields.length > 0 ? 'Aktif' : 'Opsional'}
              badgeVariant={studyDraft.profileFields.length > 0 ? 'active' : 'optional'}
            >
              <div className="space-y-3">
                {studyDraft.profileFields.map((field, idx) => (
                  <div
                    key={field.id}
                    className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center border border-zinc-200 rounded-md p-2.5"
                  >
                    <input
                      type="text"
                      value={field.label}
                      onChange={(e) => {
                        const next = [...studyDraft.profileFields];
                        next[idx] = { ...field, label: e.target.value };
                        updateStudyField('profileFields', next);
                      }}
                      placeholder="Label field"
                      className="sm:col-span-5 px-2.5 py-1.5 text-xs border border-zinc-200 rounded-md"
                    />
                    <select
                      value={field.fieldType}
                      onChange={(e) => {
                        const next = [...studyDraft.profileFields];
                        next[idx] = {
                          ...field,
                          fieldType: e.target.value as ProfileFieldDef['fieldType'],
                        };
                        updateStudyField('profileFields', next);
                      }}
                      className="sm:col-span-3 px-2 py-1.5 text-xs border border-zinc-200 rounded-md bg-white"
                    >
                      <option value="text">Teks</option>
                      <option value="select">Pilihan</option>
                      <option value="number">Angka</option>
                    </select>
                    <input
                      type="text"
                      disabled={field.fieldType !== 'select'}
                      value={(field.options ?? []).join(', ')}
                      onChange={(e) => {
                        const next = [...studyDraft.profileFields];
                        next[idx] = {
                          ...field,
                          options: e.target.value
                            .split(',')
                            .map((s) => s.trim())
                            .filter(Boolean),
                        };
                        updateStudyField('profileFields', next);
                      }}
                      placeholder="Opsi1, Opsi2"
                      className="sm:col-span-3 px-2.5 py-1.5 text-xs border border-zinc-200 rounded-md disabled:bg-zinc-50"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        updateStudyField(
                          'profileFields',
                          studyDraft.profileFields.filter((_, i) => i !== idx),
                        );
                      }}
                      className="sm:col-span-1 p-1.5 text-zinc-400 hover:text-rose-700 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
                {studyDraft.profileFields.length < 5 && (
                  <button
                    type="button"
                    onClick={addProfileField}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Tambah Field
                  </button>
                )}
              </div>
            </CollapsibleSection>

            <CollapsibleSection
              title="Akun Demo"
              badge={studyDraft.demoAccountEnabled ? 'Aktif' : 'Opsional'}
              badgeVariant={studyDraft.demoAccountEnabled ? 'active' : 'optional'}
            >
              <div className="space-y-3 text-sm">
                <label className="flex items-center gap-2 text-xs font-medium text-zinc-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={studyDraft.demoAccountEnabled}
                    onChange={(e) => updateStudyField('demoAccountEnabled', e.target.checked)}
                    className="accent-zinc-900"
                  />
                  Tampilkan Akun Demo di Mission Bar
                </label>
                {studyDraft.demoAccountEnabled && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-zinc-600 mb-1">Email Demo</label>
                      <input
                        type="text"
                        value={studyDraft.demoAccountEmail}
                        onChange={(e) => updateStudyField('demoAccountEmail', e.target.value)}
                        placeholder="user@demo.local"
                        className="w-full px-2.5 py-1.5 text-xs font-mono border border-zinc-200 rounded-md"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-zinc-600 mb-1">Password Demo</label>
                      <input
                        type="text"
                        value={studyDraft.demoAccountPassword}
                        onChange={(e) => updateStudyField('demoAccountPassword', e.target.value)}
                        placeholder="Demo123!"
                        className="w-full px-2.5 py-1.5 text-xs font-mono border border-zinc-200 rounded-md"
                      />
                    </div>
                  </div>
                )}
              </div>
            </CollapsibleSection>

            <CollapsibleSection title="Teks Welcome & Penutup" badge="Opsional">
              <div className="space-y-3 text-xs">
                <div>
                  <label className="block text-zinc-600 mb-1">Judul Welcome</label>
                  <input
                    type="text"
                    value={studyDraft.welcomeTitle}
                    onChange={(e) => updateStudyField('welcomeTitle', e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-zinc-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-zinc-600 mb-1">Pesan Welcome</label>
                  <textarea
                    rows={2}
                    value={studyDraft.welcomeMessage}
                    onChange={(e) => updateStudyField('welcomeMessage', e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-zinc-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-zinc-600 mb-1">Judul Penutup</label>
                  <input
                    type="text"
                    value={studyDraft.thankYouTitle}
                    onChange={(e) => updateStudyField('thankYouTitle', e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-zinc-200 rounded-md"
                  />
                </div>
              </div>
            </CollapsibleSection>

            <CollapsibleSection title="Opsi Rekaman" badge="Aktif" badgeVariant="active">
              <div className="flex flex-wrap gap-4 text-xs text-zinc-700">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={studyDraft.enableClickTracking}
                    onChange={(e) => updateStudyField('enableClickTracking', e.target.checked)}
                    className="accent-zinc-900"
                  />
                  Rekam Klik & Heatmap
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={studyDraft.enableSessionReplay}
                    onChange={(e) => updateStudyField('enableSessionReplay', e.target.checked)}
                    className="accent-zinc-900"
                  />
                  Rekam Session Replay
                </label>
              </div>
            </CollapsibleSection>
          </div>
        )}

        {/* STEP 2: TASK (SPLIT-SCREEN 60:40) */}
        {step === 2 && (
          <div className="space-y-4">
            <div className="flex items-center justify-between lg:hidden">
              <span className="text-xs font-medium text-zinc-600">Editor Task</span>
              <button
                type="button"
                onClick={() => setMobilePreviewOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-zinc-200 bg-white text-zinc-700 cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5" />
                {mobilePreviewOpen ? 'Tutup Preview' : 'Lihat Preview'}
              </button>
            </div>

            {mobilePreviewOpen && missionDraft && (
              <div className="lg:hidden">
                <MissionBarPreview
                  orderIndex={missionDraft.orderIndex}
                  totalMissions={studyDraft.missions.length}
                  title={missionDraft.title}
                  contextText={missionDraft.contextText}
                  instruction={missionDraft.instruction}
                  hintText={missionDraft.hintText}
                  demoAccountEnabled={studyDraft.demoAccountEnabled}
                  demoAccountLabel={studyDraft.demoAccountLabel}
                  demoAccountEmail={studyDraft.demoAccountEmail}
                  demoAccountPassword={studyDraft.demoAccountPassword}
                  onCopyDemo={(msg) => toast(msg)}
                />
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Left 60% (7 cols) */}
              <div className="lg:col-span-7 space-y-4">
                {/* Task Selector Strip */}
                <div className="bg-white border border-zinc-200 rounded-lg p-3 flex flex-wrap items-center gap-2">
                  {studyDraft.missions.map((m, idx) => {
                    const active = m.id === missionDraft?.id;
                    return (
                      <div
                        key={m.id}
                        className={`inline-flex items-center rounded-md border text-xs ${
                          active
                            ? 'border-zinc-900 bg-zinc-900 text-white'
                            : 'border-zinc-200 bg-zinc-50 text-zinc-700'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            if (missionDirty && missionDraft) {
                              saveMissionMutation.mutate(missionDraft);
                            }
                            setSelectedMissionId(m.id);
                            setMissionDraft(m);
                            setMissionDirty(false);
                          }}
                          className="px-2.5 py-1.5 font-medium cursor-pointer"
                        >
                          Task {idx + 1}
                        </button>
                        {active && (
                          <span className="flex items-center pr-1 gap-0.5">
                            <button
                              type="button"
                              onClick={() => moveMission(idx, -1)}
                              disabled={idx === 0}
                              className="p-0.5 opacity-70 hover:opacity-100 disabled:opacity-30 cursor-pointer"
                              title="Geser naik"
                            >
                              <ArrowUp className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => moveMission(idx, 1)}
                              disabled={idx === studyDraft.missions.length - 1}
                              className="p-0.5 opacity-70 hover:opacity-100 disabled:opacity-30 cursor-pointer"
                              title="Geser turun"
                            >
                              <ArrowDown className="w-3 h-3" />
                            </button>
                          </span>
                        )}
                      </div>
                    );
                  })}

                  <button
                    type="button"
                    onClick={() => addMissionMutation.mutate()}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-dashed border-zinc-300 text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Tambah Task
                  </button>
                </div>

                {missionDraft ? (
                  <>
                    <div className="bg-white border border-zinc-200 rounded-lg p-5 space-y-4">
                      <div className="flex items-center justify-between">
                        <h2 className="text-sm font-semibold text-zinc-900">
                          Detail Task {missionDraft.orderIndex}
                        </h2>
                        <button
                          type="button"
                          onClick={() => {
                            if (window.confirm(`Hapus "${missionDraft.title}"?`)) {
                              deleteMissionMutation.mutate(missionDraft.id);
                            }
                          }}
                          className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-rose-700 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Hapus
                        </button>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-zinc-700 mb-1">
                          Judul Task
                        </label>
                        <input
                          type="text"
                          value={missionDraft.title}
                          onChange={(e) => updateMissionField('title', e.target.value)}
                          placeholder="Tambah Produk ke Keranjang"
                          className="w-full px-3 py-2 text-sm border border-zinc-200 rounded-md focus:outline-none focus:border-zinc-900"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-zinc-700 mb-1">
                          Konteks Awal
                          <TooltipIcon text="Cerita situasi awal bagi responden. Tampil terbuka default di bagian atas Mission Bar." />
                        </label>
                        <textarea
                          rows={2}
                          value={missionDraft.contextText}
                          onChange={(e) => updateMissionField('contextText', e.target.value)}
                          placeholder="Anda adalah pembeli yang sedang melihat halaman katalog..."
                          className="w-full px-3 py-2 text-sm border border-zinc-200 rounded-md focus:outline-none focus:border-zinc-900"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-zinc-700 mb-1">
                          Instruksi Tugas
                        </label>
                        <textarea
                          rows={2}
                          value={missionDraft.instruction}
                          onChange={(e) => updateMissionField('instruction', e.target.value)}
                          placeholder="Tambahkan satu produk ke keranjang belanja."
                          className="w-full px-3 py-2 text-sm border border-zinc-200 rounded-md focus:outline-none focus:border-zinc-900"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-zinc-700 mb-1">
                          Petunjuk (Opsional)
                        </label>
                        <input
                          type="text"
                          value={missionDraft.hintText}
                          onChange={(e) => updateMissionField('hintText', e.target.value)}
                          placeholder="Klik tombol Tambah ke Keranjang di kartu produk."
                          className="w-full px-3 py-2 text-sm border border-zinc-200 rounded-md focus:outline-none focus:border-zinc-900"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-medium text-zinc-700 mb-1">
                            URL Mulai
                          </label>
                          <input
                            type="text"
                            value={missionDraft.startUrl}
                            onChange={(e) => updateMissionField('startUrl', e.target.value)}
                            placeholder="/products"
                            className="w-full px-3 py-2 text-xs font-mono border border-zinc-200 rounded-md focus:outline-none focus:border-zinc-900"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-zinc-700 mb-1">
                            Kondisi Sukses
                          </label>
                          <select
                            value={missionDraft.successType}
                            onChange={(e) =>
                              updateMissionField(
                                'successType',
                                e.target.value as MissionSuccessType,
                              )
                            }
                            className="w-full px-3 py-2 text-xs border border-zinc-200 rounded-md bg-white"
                          >
                            {SUCCESS_TYPE_LABELS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      {missionDraft.successType !== 'manual' && (
                        <div>
                          <label className="block text-xs font-medium text-zinc-700 mb-1">
                            Target Sukses
                          </label>
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={missionDraft.successValue}
                              onChange={(e) =>
                                updateMissionField('successValue', e.target.value)
                              }
                              placeholder={
                                missionDraft.successType.startsWith('element_')
                                  ? '.toast-cart-success'
                                  : '/order-confirmed'
                              }
                              className="flex-1 px-3 py-2 text-xs font-mono border border-zinc-200 rounded-md focus:outline-none focus:border-zinc-900"
                            />
                            {(missionDraft.successType === 'element_click' ||
                              missionDraft.successType === 'element_visible') && (
                              <button
                                type="button"
                                onClick={() => startVisualPicker('success_target')}
                                disabled={pickerState?.purpose === 'success_target'}
                                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-zinc-200 bg-white hover:bg-zinc-50 cursor-pointer shrink-0"
                              >
                                <Crosshair className="w-3.5 h-3.5" />
                                {pickerState?.purpose === 'success_target'
                                  ? 'Menunggu...'
                                  : 'Pilih di Web'}
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>

                    <GuardrailEditor
                      config={missionDraft.guardrailConfig}
                      onChange={(cfg) => updateMissionField('guardrailConfig', cfg)}
                      onPickSelector={() => startVisualPicker('guardrail_selector')}
                      pickingGuardrail={pickerState?.purpose === 'guardrail_selector'}
                    />

                    <CollapsibleSection
                      title="Pasca-Task (SEQ & Feedback)"
                      badge={
                        missionDraft.postSeqEnabled || missionDraft.postTextEnabled
                          ? 'Aktif'
                          : 'Opsional'
                      }
                      badgeVariant={
                        missionDraft.postSeqEnabled || missionDraft.postTextEnabled
                          ? 'active'
                          : 'optional'
                      }
                    >
                      <div className="space-y-3 text-xs">
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={missionDraft.postSeqEnabled}
                            onChange={(e) =>
                              updateMissionField('postSeqEnabled', e.target.checked)
                            }
                            className="accent-zinc-900"
                          />
                          Tanyakan skor kemudahan (SEQ 1–7)
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={missionDraft.postTextEnabled}
                            onChange={(e) =>
                              updateMissionField('postTextEnabled', e.target.checked)
                            }
                            className="accent-zinc-900"
                          />
                          Tanyakan kendala / feedback teks
                        </label>
                      </div>
                    </CollapsibleSection>
                  </>
                ) : (
                  <div className="bg-white border border-zinc-200 rounded-lg p-8 text-center text-sm text-zinc-500">
                    Klik "Tambah Task" di atas untuk membuat task pertama.
                  </div>
                )}
              </div>

              {/* Right 40% (5 cols) — Sticky Live Preview */}
              <div className="hidden lg:block lg:col-span-5 sticky top-28">
                {missionDraft && (
                  <MissionBarPreview
                    orderIndex={missionDraft.orderIndex}
                    totalMissions={studyDraft.missions.length}
                    title={missionDraft.title}
                    contextText={missionDraft.contextText}
                    instruction={missionDraft.instruction}
                    hintText={missionDraft.hintText}
                    demoAccountEnabled={studyDraft.demoAccountEnabled}
                    demoAccountLabel={studyDraft.demoAccountLabel}
                    demoAccountEmail={studyDraft.demoAccountEmail}
                    demoAccountPassword={studyDraft.demoAccountPassword}
                    onCopyDemo={(msg) => toast(msg)}
                  />
                )}
              </div>
            </div>
          </div>
        )}

        {/* STEP 3: SUS & SURVEI */}
        {step === 3 && (
          <div className="max-w-3xl space-y-4">
            <div className="bg-white border border-zinc-200 rounded-lg p-5 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-zinc-900">
                  Kuesioner SUS (10 Butir Baku)
                </h2>
                <p className="text-xs text-zinc-500 mt-0.5">
                  Otomatis menghitung skor 0–100, Grade, dan Acceptability.
                </p>
              </div>
              <input
                type="checkbox"
                checked={studyDraft.enableSus}
                onChange={(e) => updateStudyField('enableSus', e.target.checked)}
                className="h-4 w-4 accent-zinc-900 cursor-pointer"
              />
            </div>

            <CollapsibleSection title="Daftar 10 Pernyataan SUS" badge="Standar Brooke">
              <ol className="space-y-2 text-xs text-zinc-700 list-decimal list-inside">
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
                    className="border border-zinc-200 rounded-md p-3 space-y-2 text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <select
                        value={q.questionType}
                        onChange={(e) => {
                          const next = [...questionsDraft];
                          next[idx] = {
                            ...q,
                            questionType: e.target.value as SurveyQuestionType,
                          };
                          setQuestionsDraft(next);
                          setQuestionsDirty(true);
                        }}
                        className="px-2 py-1 border border-zinc-200 rounded-md bg-white"
                      >
                        <option value="open_text">Esai Singkat</option>
                        <option value="scale_5">Skala 1–5</option>
                        <option value="multiple_choice">Pilihan Ganda</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => {
                          setQuestionsDraft(questionsDraft.filter((_, i) => i !== idx));
                          setQuestionsDirty(true);
                        }}
                        className="ml-auto text-zinc-400 hover:text-rose-700 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <input
                      type="text"
                      value={q.prompt}
                      onChange={(e) => {
                        const next = [...questionsDraft];
                        next[idx] = { ...q, prompt: e.target.value };
                        setQuestionsDraft(next);
                        setQuestionsDirty(true);
                      }}
                      placeholder="Tulis pertanyaan..."
                      className="w-full px-2.5 py-1.5 border border-zinc-200 rounded-md"
                    />
                  </div>
                ))}

                <button
                  type="button"
                  onClick={() => {
                    setQuestionsDraft([
                      ...questionsDraft,
                      { questionType: 'open_text', prompt: '', options: [], isRequired: true },
                    ]);
                    setQuestionsDirty(true);
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Tambah Pertanyaan
                </button>
              </div>
            </CollapsibleSection>
          </div>
        )}

        {/* STEP 4: SEBAR & PUBLIKASI */}
        {step === 4 && (
          <div className="max-w-xl bg-white border border-zinc-200 rounded-lg p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-zinc-900">Publikasi & Sebar Studi</h2>
                <p className="text-xs text-zinc-500 mt-0.5 tabular-nums">
                  {studyDraft.missions.length} task •{' '}
                  {studyDraft.verifiedAt ? 'Tracker terverifikasi' : 'Tracker belum diverifikasi'}
                </p>
              </div>
              {studyDraft.status === 'active' ? (
                <button
                  type="button"
                  onClick={() => statusMutation.mutate('paused')}
                  className="px-3.5 py-2 text-xs font-medium rounded-md border border-zinc-200 bg-white text-zinc-800 hover:bg-zinc-50 cursor-pointer"
                >
                  Pause
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setPreFlightOpen(true)}
                  className="px-4 py-2 text-xs font-medium rounded-md bg-zinc-900 text-white hover:bg-zinc-800 cursor-pointer"
                >
                  Publish
                </button>
              )}
            </div>

            <div className="pt-2 border-t border-zinc-100 flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={studyDraft.shareUrl}
                className="flex-1 px-3 py-2 text-xs font-mono bg-zinc-50 border border-zinc-200 rounded-md"
              />
              <button
                type="button"
                onClick={() => setShareOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-zinc-900 text-white hover:bg-zinc-800 cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5" />
                Buka Share Kit
              </button>
            </div>
          </div>
        )}
      </main>

      {/* Unsaved Changes Floating Bar */}
      {anyDirty && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 bg-zinc-900 text-white rounded-lg px-4 py-2.5 flex items-center gap-4 text-xs shadow-sm">
          <span>Ada perubahan belum disimpan</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDiscardAll}
              className="px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={handleSaveAll}
              disabled={saveStudyMutation.isPending || saveMissionMutation.isPending}
              className="px-3 py-1 rounded bg-white text-zinc-900 font-medium hover:bg-zinc-100 cursor-pointer"
            >
              Simpan
            </button>
          </div>
        </div>
      )}

      <PreFlightModal
        open={preFlightOpen}
        study={studyDraft}
        publishing={statusMutation.isPending}
        onClose={() => setPreFlightOpen(false)}
        onPublish={() => statusMutation.mutate('active')}
      />

      <ShareKitModal
        open={shareOpen}
        studyTitle={studyDraft.title}
        shareUrl={studyDraft.shareUrl}
        missionCount={studyDraft.missions.length}
        onClose={() => setShareOpen(false)}
      />
    </div>
  );
}
