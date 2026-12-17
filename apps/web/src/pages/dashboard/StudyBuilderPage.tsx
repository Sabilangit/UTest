import { Fragment, useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  CopyPlus,
  Crosshair,
  Eye,
  Loader2,
  MessageSquare,
  Play,
  Plus,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import {
  DEFAULT_GUARDRAIL_CONFIG,
  SUS_QUESTIONS_ID,
  TASK_PRESETS,
  countWords,
  detectStartSuccessConflict,
  formatThankYouMessage,
  normalizeGuardrailConfig,
  parseThankYouMessage,
  validateMissionConfig,
  type CheckpointType,
  type MissionCheckpoint,
  type MissionSuccessType,
  type PickerPurpose,
  type PickerRichPayload,
  type ProfileFieldDef,
  type StudyStatus,
  type SurveyQuestionType,
  type TaskPresetDef,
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
import { ConfirmDialog } from '../../components/ConfirmDialog.js';
import { GuardrailEditor } from '../../components/GuardrailEditor.js';
import { MissionBarPreview } from '../../components/MissionBarPreview.js';
import { PreFlightModal } from '../../components/PreFlightModal.js';
import { RichInstructionToolbar } from '../../components/RichInstructionToolbar.js';
import { ShareKitModal } from '../../components/ShareKitModal.js';
import { BuilderSkeleton } from '../../components/Skeletons.js';
import { SnippetTabs } from '../../components/SnippetTabs.js';
import { StudyStatusBadge } from '../../components/StatusBadge.js';
import { useToast } from '../../components/ToastProvider.js';
import { TooltipIcon } from '../../components/TooltipIcon.js';

const SUCCESS_TYPE_LABELS: { value: MissionSuccessType; label: string }[] = [
  { value: 'url_contains', label: 'URL Mengandung' },
  { value: 'url_exact', label: 'URL Persis' },
  { value: 'url_regex', label: 'URL Regex' },
  { value: 'element_click', label: 'Klik Elemen' },
  { value: 'element_visible', label: 'Elemen Muncul' },
  { value: 'text_visible', label: 'Teks Muncul di Layar' },
  { value: 'click_text', label: 'Klik Tombol Berteks' },
  { value: 'manual', label: 'Tombol Selesai Manual' },
];

const CHECKPOINT_TYPE_LABELS: { value: CheckpointType; label: string }[] = [
  { value: 'url_contains', label: 'URL Mengandung' },
  { value: 'element_click', label: 'Klik Elemen' },
  { value: 'click_text', label: 'Klik Tombol Berteks' },
  { value: 'input_filled', label: 'Kolom Terisi' },
  { value: 'element_visible', label: 'Elemen Muncul' },
  { value: 'text_visible', label: 'Teks Muncul' },
];

export function StudyBuilderPage({ user }: { user: AuthUser }) {
  const { id: studyId = '' } = useParams();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [searchParams, setSearchParams] = useSearchParams();
  const rawStep = Number(searchParams.get('step'));
  const step: 1 | 2 | 3 | 4 = rawStep === 2 || rawStep === 3 || rawStep === 4 ? rawStep : 1;
  const setStep = (next: 1 | 2 | 3 | 4) => {
    setSearchParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        p.set('step', String(next));
        return p;
      },
      { replace: true },
    );
  };
  const [selectedMissionId, setSelectedMissionId] = useState<string | null>(null);
  const [mobilePreviewOpen, setMobilePreviewOpen] = useState(false);
  const [preFlightOpen, setPreFlightOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [presetMenuOpen, setPresetMenuOpen] = useState(false);
  const [confirmDeleteMissionOpen, setConfirmDeleteMissionOpen] = useState(false);
  const [step4Copied, setStep4Copied] = useState(false);
  const presetMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!presetMenuOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (presetMenuRef.current && !presetMenuRef.current.contains(e.target as Node)) {
        setPresetMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPresetMenuOpen(false);
    };
    window.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onKey);
    };
  }, [presetMenuOpen]);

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
    purpose: PickerPurpose;
    checkpointId?: string;
  } | null>(null);
  const pickerIntervalRef = useRef<number | null>(null);
  const instructionRef = useRef<HTMLTextAreaElement | null>(null);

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
        setMissionDraft({
          ...found,
          guardrailConfig: normalizeGuardrailConfig(found.guardrailConfig),
        });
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
          pageUrl?: string;
          payload?: PickerRichPayload;
        }>(`/api/studies/${studyId}/picker-session/${pickerState.token}`);
        if (res.status === 'picked') {
          const pickedSelector = res.selector || '';
          const payload = res.payload;
          const purpose = pickerState.purpose;

          if (purpose === 'start_url') {
            const nextUrl = res.pageUrl || pickedSelector || '/';
            setMissionDraft((prev) => (prev ? { ...prev, startUrl: nextUrl } : prev));
            setMissionDirty(true);
            toast(`URL Mulai dipilih: ${nextUrl}`);
          } else if (purpose === 'success_target') {
            setMissionDraft((prev) => {
              if (!prev) return prev;
              const nextType: MissionSuccessType =
                payload?.suggestedSuccessType ??
                (prev.successType === 'element_visible' ||
                prev.successType === 'element_click' ||
                prev.successType === 'click_text' ||
                prev.successType === 'text_visible'
                  ? prev.successType
                  : payload?.mode === 'url'
                    ? 'url_contains'
                    : 'element_click');
              return {
                ...prev,
                successType: nextType,
                successValue: pickedSelector,
              };
            });
            setMissionDirty(true);
            toast(`Target dipilih: ${pickedSelector}`);
          } else if (purpose === 'guardrail_selector') {
            const incoming =
              payload?.selectors && payload.selectors.length > 0
                ? payload.selectors
                : pickedSelector
                  ? [pickedSelector]
                  : [];
            setMissionDraft((prev) => {
              if (!prev) return prev;
              const cfg = normalizeGuardrailConfig(prev.guardrailConfig);
              const list =
                cfg.strictGuardMode === 'block_list'
                  ? [...new Set([...cfg.blockedSelectors, ...incoming])]
                  : [...new Set([...cfg.allowedSelectors, ...incoming])];
              return {
                ...prev,
                guardrailConfig:
                  cfg.strictGuardMode === 'block_list'
                    ? { ...cfg, blockedSelectors: list }
                    : { ...cfg, allowedSelectors: list },
              };
            });
            setMissionDirty(true);
            toast(`${incoming.length} selector Guardrail ditambahkan`);
          } else if (purpose === 'allowed_urls') {
            const incomingUrls =
              payload?.urls && payload.urls.length > 0
                ? payload.urls
                : res.pageUrl
                  ? [res.pageUrl]
                  : [];
            setMissionDraft((prev) => {
              if (!prev) return prev;
              const cfg = normalizeGuardrailConfig(prev.guardrailConfig);
              return {
                ...prev,
                guardrailConfig: {
                  ...cfg,
                  offPathGuardEnabled: true,
                  allowedUrlPatterns: [...new Set([...cfg.allowedUrlPatterns, ...incomingUrls])],
                },
              };
            });
            setMissionDirty(true);
            toast(`${incomingUrls.length} pola URL ditambahkan`);
          } else if (purpose === 'visual_hint_selector') {
            setMissionDraft((prev) => {
              if (!prev) return prev;
              const cfg = normalizeGuardrailConfig(prev.guardrailConfig);
              return {
                ...prev,
                guardrailConfig: {
                  ...cfg,
                  visualHintEnabled: true,
                  visualHintSelector: pickedSelector,
                },
              };
            });
            setMissionDirty(true);
            toast(`Selector sorotan dipilih: ${pickedSelector}`);
          } else if (purpose === 'checkpoint_target' && pickerState.checkpointId) {
            const cpId = pickerState.checkpointId;
            setMissionDraft((prev) => {
              if (!prev) return prev;
              const cfg = normalizeGuardrailConfig(prev.guardrailConfig);
              return {
                ...prev,
                guardrailConfig: {
                  ...cfg,
                  checkpoints: cfg.checkpoints.map((cp) =>
                    cp.id === cpId ? { ...cp, value: pickedSelector } : cp,
                  ),
                },
              };
            });
            setMissionDirty(true);
            toast(`Target checkpoint dipilih: ${pickedSelector}`);
          } else if (purpose === 'record_flow' && payload?.recordedFlow) {
            const flow = payload.recordedFlow;
            setMissionDraft((prev) => {
              if (!prev) return prev;
              const cfg = normalizeGuardrailConfig(prev.guardrailConfig);
              const mergedPatterns = [
                ...new Set([...cfg.allowedUrlPatterns, ...flow.allowedUrlPatterns]),
              ];
              return {
                ...prev,
                startUrl: flow.startUrl,
                successType: flow.successType,
                successValue: flow.successValue,
                guardrailConfig: {
                  ...cfg,
                  allowedUrlPatterns: mergedPatterns,
                  checkpoints:
                    Array.isArray(flow.checkpoints) && flow.checkpoints.length > 0
                      ? flow.checkpoints.slice(0, 10)
                      : cfg.checkpoints,
                  checkpointOrder: flow.checkpointOrder ?? cfg.checkpointOrder,
                  checkpointEnforce: true,
                },
              };
            });
            setMissionDirty(true);
            toast(
              flow.checkpoints && flow.checkpoints.length > 0
                ? `Alur + ${flow.checkpoints.length} langkah direkam ke editor!`
                : 'Alur task berhasil direkam ke editor!',
            );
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
    mutationFn: (preset?: TaskPresetDef) =>
      apiFetch<{ mission: MissionItem }>(`/api/studies/${studyId}/missions`, {
        method: 'POST',
        body: JSON.stringify(
          preset
            ? {
                title: preset.title,
                contextText: preset.contextText,
                instruction: preset.instruction,
                hintText: preset.hintText,
                guardrailConfig: preset.guardrailConfig,
                startUrl: preset.startUrl,
                successType: preset.successType,
                successValue: preset.successValue,
              }
            : {
                title: `Task ${(studyDraft?.missions.length ?? 0) + 1}`,
                contextText: '',
                instruction: 'Jelaskan langkah yang perlu dilakukan responden.',
                hintText: '',
                guardrailConfig: DEFAULT_GUARDRAIL_CONFIG,
                startUrl: '/',
                successType: 'url_contains',
                successValue: '/',
              },
        ),
      }),
    onSuccess: (res) => {
      setMissionDirty(false);
      setPresetMenuOpen(false);
      setSelectedMissionId(res.mission.id);
      setMissionDraft({
        ...res.mission,
        guardrailConfig: normalizeGuardrailConfig(res.mission.guardrailConfig),
      });
      queryClient.invalidateQueries({ queryKey: ['study', studyId] });
      toast('Task baru ditambahkan');
    },
  });

  const duplicateMissionMutation = useMutation({
    mutationFn: (missionId: string) =>
      apiFetch<{ mission: MissionItem }>(`/api/studies/${studyId}/missions/${missionId}/duplicate`, {
        method: 'POST',
      }),
    onSuccess: (res) => {
      setMissionDirty(false);
      setSelectedMissionId(res.mission.id);
      setMissionDraft({
        ...res.mission,
        guardrailConfig: normalizeGuardrailConfig(res.mission.guardrailConfig),
      });
      queryClient.invalidateQueries({ queryKey: ['study', studyId] });
      toast('Task berhasil diduplikasi');
    },
    onError: () => toast('Gagal menduplikasi task', 'error'),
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

  const startVisualPicker = async (
    purpose: PickerPurpose,
    checkpointId?: string,
  ) => {
    if (!missionDraft || !studyDraft) return;
    try {
      const targetUrl =
        purpose === 'start_url' || purpose === 'record_flow'
          ? studyDraft.baseUrl
          : missionDraft.startUrl || studyDraft.baseUrl;
      const res = await apiFetch<{ pickerToken: string; pickerUrl: string }>(
        `/api/studies/${studyId}/picker-session`,
        {
          method: 'POST',
          body: JSON.stringify({
            targetUrl,
            purpose,
          }),
        },
      );
      window.open(res.pickerUrl, '_blank', 'noopener');
      setPickerState({ token: res.pickerToken, purpose, checkpointId });
      toast(
        purpose === 'record_flow'
          ? 'Klik "Mulai Rekam" di tab web target untuk merekam alur'
          : 'Lanjutkan pemilihan di tab web target yang baru dibuka',
        'info',
      );
    } catch {
      toast('Gagal memulai Visual Picker', 'error');
    }
  };

  const handleTestSingleMission = async () => {
    if (!missionDraft) return;
    try {
      if (missionDirty) {
        await saveMissionMutation.mutateAsync(missionDraft);
      }
      const res = await apiFetch<{ welcomePreviewUrl: string; directTargetUrl?: string }>(
        `/api/studies/${studyId}/preview`,
        {
          method: 'POST',
          body: JSON.stringify({ missionId: missionDraft.id }),
        },
      );
      window.open(res.directTargetUrl || res.welcomePreviewUrl, '_blank', 'noopener');
    } catch {
      toast('Gagal membuka Uji Task Ini', 'error');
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
      if (found) {
        setMissionDraft({
          ...found,
          guardrailConfig: normalizeGuardrailConfig(found.guardrailConfig),
        });
      }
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

  const anyDirty = studyDirty || missionDirty || questionsDirty;

  useEffect(() => {
    if (!anyDirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [anyDirty]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        if (!anyDirty) return;
        e.preventDefault();
        if (!saveStudyMutation.isPending && !saveMissionMutation.isPending) {
          void handleSaveAll();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  if (isLoading || !studyDraft) {
    return (
      <div className="min-h-dvh bg-zinc-50">
        <AppHeader
          user={user}
          breadcrumb={[{ label: 'Studi', to: '/studies' }, { label: 'Editor' }]}
        />
        <BuilderSkeleton />
      </div>
    );
  }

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
    <div className="min-h-dvh bg-zinc-50 pb-20">
      <AppHeader
        user={user}
        breadcrumb={[{ label: 'Studi', to: '/studies' }, { label: studyDraft.title }]}
      />

      {/* Sticky Sub-Header */}
      <div className="sticky top-0 z-30 bg-white border-b border-zinc-200">
        <div className="max-w-6xl mx-auto px-4 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              to="/studies"
              aria-label="Kembali ke daftar studi"
              className="p-1.5 rounded-md border border-zinc-200 text-zinc-600 hover:bg-zinc-50"
              title="Kembali"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <h1 className="text-sm font-semibold text-zinc-900 truncate">{studyDraft.title}</h1>
            <StudyStatusBadge status={studyDraft.status} />
            {anyDirty ? (
              <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 hidden md:inline shrink-0">
                Belum disimpan
              </span>
            ) : (
              <span className="text-xs text-zinc-500 hidden md:inline shrink-0">Tersimpan</span>
            )}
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
        <nav
          aria-label="Langkah pembuatan studi"
          className="max-w-6xl mx-auto px-4 border-t border-zinc-100 flex items-center gap-1.5 overflow-x-auto py-2"
        >
          {[
            {
              num: 1 as const,
              label: 'Setup & Pasang',
              done: Boolean(studyDraft.verifiedAt),
            },
            {
              num: 2 as const,
              label: `Task (${studyDraft.missions.length})`,
              done: false,
            },
            {
              num: 3 as const,
              label: 'SUS',
              done: false,
            },
            {
              num: 4 as const,
              label: 'Sebar',
              done: studyDraft.status === 'active',
            },
          ].map((item, idx, arr) => {
            const active = step === item.num;
            return (
              <Fragment key={item.num}>
                <button
                  type="button"
                  aria-current={active ? 'step' : undefined}
                  onClick={() => setStep(item.num)}
                  className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? 'bg-zinc-900 text-white'
                      : 'bg-zinc-50 text-zinc-600 hover:bg-zinc-100 border border-zinc-200'
                  }`}
                >
                  <span
                    className={`w-4 h-4 rounded-full text-[10px] font-semibold tabular-nums inline-flex items-center justify-center ${
                      item.done
                        ? 'bg-emerald-500 text-white'
                        : active
                          ? 'bg-white text-zinc-900'
                          : 'bg-zinc-200 text-zinc-700'
                    }`}
                  >
                    {item.done ? <Check className="w-2.5 h-2.5" /> : item.num}
                  </span>
                  {item.label}
                </button>
                {idx < arr.length - 1 && (
                  <ChevronRight className="w-3.5 h-3.5 text-zinc-300 shrink-0" />
                )}
              </Fragment>
            );
          })}
        </nav>
      </div>

      <main id="main-content" className="max-w-6xl mx-auto px-4 py-6">
        {/* STEP 1: SETUP & PASANG */}
        {step === 1 && (
          <div className="max-w-3xl space-y-4">
            <div className="bg-white border border-zinc-200 rounded-lg p-5 space-y-4">
              <div>
                <label
                  htmlFor="builder-study-title"
                  className="block text-xs font-medium text-zinc-700 mb-1"
                >
                  Judul Studi
                </label>
                <input
                  id="builder-study-title"
                  type="text"
                  value={studyDraft.title}
                  onChange={(e) => updateStudyField('title', e.target.value)}
                  className="w-full px-3 py-2 text-base sm:text-sm border border-zinc-200 rounded-md focus:outline-none focus:border-zinc-900"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label
                    htmlFor="builder-study-url"
                    className="block text-xs font-medium text-zinc-700 mb-1"
                  >
                    URL Web Target
                  </label>
                  <input
                    id="builder-study-url"
                    type="url"
                    value={studyDraft.baseUrl}
                    onChange={(e) => updateStudyField('baseUrl', e.target.value)}
                    className="w-full px-3 py-2 text-base sm:text-sm font-mono border border-zinc-200 rounded-md focus:outline-none focus:border-zinc-900"
                  />
                </div>
                <div>
                  <label
                    htmlFor="builder-study-max"
                    className="block text-xs font-medium text-zinc-700 mb-1"
                  >
                    Batas Responden
                    <TooltipIcon text="Studi otomatis ditutup saat kuota responden selesai tercapai." />
                  </label>
                  <input
                    id="builder-study-max"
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
                    className="w-full px-3 py-2 text-base sm:text-sm tabular-nums border border-zinc-200 rounded-md focus:outline-none focus:border-zinc-900"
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
                      aria-label={`Hapus field ${field.label}`}
                      onClick={() => {
                        updateStudyField(
                          'profileFields',
                          studyDraft.profileFields.filter((_, i) => i !== idx),
                        );
                      }}
                      className="sm:col-span-1 p-1.5 text-zinc-500 hover:text-rose-700 cursor-pointer"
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
                  <div className="space-y-3">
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
                    <div>
                      <label className="block text-xs text-zinc-600 mb-1">
                        Catatan Akun Demo (Opsional)
                      </label>
                      <input
                        type="text"
                        value={studyDraft.demoAccountNote}
                        onChange={(e) => updateStudyField('demoAccountNote', e.target.value)}
                        placeholder="Gunakan akun ini untuk masuk pada Task 1."
                        className="w-full px-2.5 py-1.5 text-xs border border-zinc-200 rounded-md"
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
                {(() => {
                  const parsedTy = parseThankYouMessage(studyDraft.thankYouMessage);
                  return (
                    <>
                      <div>
                        <label className="block text-zinc-600 mb-1">Pesan Penutup</label>
                        <textarea
                          rows={2}
                          value={parsedTy.body}
                          onChange={(e) =>
                            updateStudyField(
                              'thankYouMessage',
                              formatThankYouMessage(
                                e.target.value,
                                parsedTy.ctaLabel ?? '',
                                parsedTy.ctaUrl ?? '',
                              ),
                            )
                          }
                          className="w-full px-2.5 py-1.5 border border-zinc-200 rounded-md"
                        />
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 border-t border-zinc-100">
                        <div>
                          <label className="block text-zinc-600 mb-1">
                            Tombol Penutup (Opsional)
                          </label>
                          <input
                            type="text"
                            value={parsedTy.ctaLabel ?? ''}
                            onChange={(e) =>
                              updateStudyField(
                                'thankYouMessage',
                                formatThankYouMessage(
                                  parsedTy.body,
                                  e.target.value,
                                  parsedTy.ctaUrl ?? '',
                                ),
                              )
                            }
                            placeholder="Contoh: Klaim Insentif"
                            className="w-full px-2.5 py-1.5 border border-zinc-200 rounded-md"
                          />
                        </div>
                        <div>
                          <label className="block text-zinc-600 mb-1">
                            URL Tujuan (https://...)
                          </label>
                          <input
                            type="url"
                            value={parsedTy.ctaUrl ?? ''}
                            onChange={(e) =>
                              updateStudyField(
                                'thankYouMessage',
                                formatThankYouMessage(
                                  parsedTy.body,
                                  parsedTy.ctaLabel ?? '',
                                  e.target.value,
                                ),
                              )
                            }
                            placeholder="https://form.contoh.com"
                            className="w-full px-2.5 py-1.5 font-mono border border-zinc-200 rounded-md"
                          />
                        </div>
                      </div>
                    </>
                  );
                })()}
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
                  startUrl={missionDraft.startUrl}
                  demoAccountEnabled={studyDraft.demoAccountEnabled}
                  demoAccountLabel={studyDraft.demoAccountLabel}
                  demoAccountEmail={studyDraft.demoAccountEmail}
                  demoAccountPassword={studyDraft.demoAccountPassword}
                  demoAccountNote={studyDraft.demoAccountNote}
                  guardrailConfig={missionDraft.guardrailConfig}
                  successType={missionDraft.successType}
                  onCopyDemo={(msg) => toast(msg)}
                />
              </div>
            )}

            {pickerState && (
              <div
                role="status"
                className="bg-zinc-900 text-white rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs utest-scale-in"
              >
                <div className="flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-zinc-300 shrink-0" aria-hidden="true" />
                  <span>
                    Menunggu pilihan dari tab web target ({pickerState.purpose === 'record_flow' ? 'Rekam Alur' : 'Visual Picker'})...
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setPickerState(null)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                  Batalkan
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Left 60% (7 cols) */}
              <div className="lg:col-span-7 space-y-4">
                {/* Task Selector Strip */}
                <div className="bg-white border border-zinc-200 rounded-lg p-3 flex flex-wrap items-center gap-2">
                  {studyDraft.missions.map((m, idx) => {
                    const active = m.id === missionDraft?.id;
                    const candidate = active && missionDraft ? missionDraft : m;
                    const issues = validateMissionConfig(candidate);
                    const hasError = issues.some((i) => i.severity === 'error');
                    const hasWarning = !hasError && issues.some((i) => i.severity === 'warning');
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
                            setMissionDraft({
                              ...m,
                              guardrailConfig: normalizeGuardrailConfig(m.guardrailConfig),
                            });
                            setMissionDirty(false);
                          }}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 font-medium cursor-pointer"
                        >
                          <span>Task {idx + 1}</span>
                          {hasError && (
                            <span
                              title="Task perlu diperbaiki"
                              aria-label="Perlu diperbaiki"
                              className="w-1.5 h-1.5 rounded-full bg-rose-500"
                            />
                          )}
                          {hasWarning && (
                            <span
                              title="Ada peringatan konfigurasi"
                              aria-label="Ada peringatan"
                              className="w-1.5 h-1.5 rounded-full bg-amber-400"
                            />
                          )}
                        </button>
                        {active && (
                          <span className="flex items-center pr-1 gap-0.5">
                            <button
                              type="button"
                              onClick={() => moveMission(idx, -1)}
                              disabled={idx === 0}
                              className="p-0.5 opacity-80 hover:opacity-100 disabled:opacity-30 cursor-pointer"
                              title="Geser naik"
                              aria-label="Geser task naik"
                            >
                              <ArrowUp className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => moveMission(idx, 1)}
                              disabled={idx === studyDraft.missions.length - 1}
                              className="p-0.5 opacity-80 hover:opacity-100 disabled:opacity-30 cursor-pointer"
                              title="Geser turun"
                              aria-label="Geser task turun"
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
                    onClick={() => addMissionMutation.mutate(undefined)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-dashed border-zinc-300 text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Tambah Task
                  </button>

                  <div ref={presetMenuRef} className="relative">
                    <button
                      type="button"
                      aria-expanded={presetMenuOpen}
                      onClick={() => setPresetMenuOpen((v) => !v)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                    >
                      Dari Template
                      <ChevronDown className="w-3 h-3" />
                    </button>
                    {presetMenuOpen && (
                      <div className="absolute left-0 mt-1 w-52 bg-white border border-zinc-200 rounded-md py-1 z-20 shadow-sm utest-scale-in">
                        {TASK_PRESETS.map((preset) => (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => addMissionMutation.mutate(preset)}
                            className="w-full text-left px-3 py-1.5 text-xs text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {missionDraft ? (
                  <>
                    {/* Card 1: Skenario & Instruksi */}
                    <div className="bg-white border border-zinc-200 rounded-lg p-5 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h2 className="text-sm font-semibold text-zinc-900">
                          Skenario Task {missionDraft.orderIndex}
                        </h2>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={handleTestSingleMission}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-zinc-200 bg-white text-violet-700 hover:bg-violet-50 cursor-pointer"
                          >
                            <Play className="w-3 h-3" />
                            Uji Task Ini
                          </button>
                          <button
                            type="button"
                            onClick={() => duplicateMissionMutation.mutate(missionDraft.id)}
                            disabled={duplicateMissionMutation.isPending}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                          >
                            <CopyPlus className="w-3 h-3" />
                            Duplikat
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteMissionOpen(true)}
                            className="inline-flex items-center gap-1 text-xs text-zinc-500 hover:text-rose-700 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Hapus
                          </button>
                        </div>
                      </div>

                      <div>
                        <label
                          htmlFor="mission-title"
                          className="block text-xs font-medium text-zinc-700 mb-1"
                        >
                          Judul Task
                        </label>
                        <input
                          id="mission-title"
                          type="text"
                          value={missionDraft.title}
                          onChange={(e) => updateMissionField('title', e.target.value)}
                          placeholder="Tambah Produk ke Keranjang"
                          className="w-full px-3 py-2 text-base sm:text-sm border border-zinc-200 rounded-md focus:outline-none focus:border-zinc-900"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="mission-context"
                          className="block text-xs font-medium text-zinc-700 mb-1"
                        >
                          Konteks Awal
                          <TooltipIcon text="Cerita situasi awal bagi responden. Tampil terbuka default di bagian atas Mission Bar." />
                        </label>
                        <textarea
                          id="mission-context"
                          rows={2}
                          value={missionDraft.contextText}
                          onChange={(e) => updateMissionField('contextText', e.target.value)}
                          placeholder="Anda adalah pembeli yang sedang melihat halaman katalog..."
                          className="w-full px-3 py-2 text-base sm:text-sm border border-zinc-200 rounded-md focus:outline-none focus:border-zinc-900"
                        />
                      </div>

                      <div>
                        {(() => {
                          const words = countWords(missionDraft.instruction);
                          return (
                            <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                              <label
                                htmlFor="mission-instruction"
                                className="block text-xs font-medium text-zinc-700"
                              >
                                Instruksi Tugas
                                <TooltipIcon text="Pakai bahasa singkat. Mendukung **tebal**, - poin, dan `salin` (1 klik salin)." />
                              </label>
                              <div className="flex items-center gap-2.5">
                                <RichInstructionToolbar
                                  textareaRef={instructionRef}
                                  value={missionDraft.instruction}
                                  onChange={(next) => updateMissionField('instruction', next)}
                                />
                                {words > 0 && (
                                  <span
                                    className={`text-[11px] tabular-nums ${
                                      words > 20
                                        ? 'text-amber-700 font-medium'
                                        : 'text-zinc-400'
                                    }`}
                                  >
                                    {words > 20
                                      ? `${words} kata • Ringkas agar mudah dibaca di HP`
                                      : `${words} kata`}
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })()}
                        <textarea
                          ref={instructionRef}
                          id="mission-instruction"
                          rows={2}
                          value={missionDraft.instruction}
                          onChange={(e) => updateMissionField('instruction', e.target.value)}
                          placeholder="Klik **Tambah Tugas** lalu ketik `Belanja`."
                          className="w-full px-3 py-2 text-base sm:text-sm border border-zinc-200 rounded-md focus:outline-none focus:border-zinc-900"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="mission-hint"
                          className="block text-xs font-medium text-zinc-700 mb-1"
                        >
                          Petunjuk (Opsional)
                        </label>
                        <input
                          id="mission-hint"
                          type="text"
                          value={missionDraft.hintText}
                          onChange={(e) => updateMissionField('hintText', e.target.value)}
                          placeholder="Klik tombol biru Tambah di kanan atas."
                          className="w-full px-3 py-2 text-base sm:text-sm border border-zinc-200 rounded-md focus:outline-none focus:border-zinc-900"
                        />
                      </div>

                      {(() => {
                        const cfg = normalizeGuardrailConfig(missionDraft.guardrailConfig);
                        const updateVisualHint = (patch: Partial<typeof cfg>) =>
                          updateMissionField('guardrailConfig', { ...cfg, ...patch });
                        return (
                          <div className="pt-1 border-t border-zinc-100 space-y-2 text-xs text-zinc-700">
                            <label className="flex items-center gap-2 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={cfg.visualHintEnabled}
                                onChange={(e) =>
                                  updateVisualHint({ visualHintEnabled: e.target.checked })
                                }
                                className="accent-zinc-900"
                              />
                              <span className="font-medium text-zinc-800">
                                Panah &amp; Sorotan Visual saat Petunjuk dibuka
                              </span>
                            </label>
                            {cfg.visualHintEnabled && (
                              <div className="flex items-center gap-2 pl-5">
                                <input
                                  type="text"
                                  value={cfg.visualHintSelector}
                                  onChange={(e) =>
                                    updateVisualHint({ visualHintSelector: e.target.value })
                                  }
                                  placeholder="Selector panah (kosong = ikuti Target Sukses)"
                                  className="flex-1 px-2.5 py-1.5 text-xs font-mono border border-zinc-200 rounded-md"
                                />
                                <button
                                  type="button"
                                  onClick={() => startVisualPicker('visual_hint_selector')}
                                  disabled={pickerState?.purpose === 'visual_hint_selector'}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-zinc-200 bg-white hover:bg-zinc-50 cursor-pointer shrink-0"
                                >
                                  <Crosshair className="w-3 h-3" />
                                  Pilih
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })()}
                    </div>

                    {/* Card 2: Alur & Target Sukses */}
                    <div className="bg-white border border-zinc-200 rounded-lg p-5 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-sm font-semibold text-zinc-900">
                          Alur & Target Sukses
                        </h3>
                        <button
                          type="button"
                          onClick={() => startVisualPicker('record_flow')}
                          disabled={pickerState?.purpose === 'record_flow'}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-zinc-900 text-white hover:bg-zinc-800 cursor-pointer disabled:opacity-50"
                        >
                          <span className="w-2 h-2 rounded-full bg-rose-500" />
                          {pickerState?.purpose === 'record_flow'
                            ? 'Merekam Alur...'
                            : 'Rekam Alur di Web'}
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-medium text-zinc-700 mb-1">
                            URL Mulai
                          </label>
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={missionDraft.startUrl}
                              onChange={(e) => updateMissionField('startUrl', e.target.value)}
                              placeholder="/products"
                              className="flex-1 px-3 py-2 text-xs font-mono border border-zinc-200 rounded-md focus:outline-none focus:border-zinc-900"
                            />
                            <button
                              type="button"
                              onClick={() => startVisualPicker('start_url')}
                              disabled={pickerState?.purpose === 'start_url'}
                              className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium rounded-md border border-zinc-200 bg-white hover:bg-zinc-50 cursor-pointer shrink-0"
                            >
                              <Crosshair className="w-3.5 h-3.5" />
                              {pickerState?.purpose === 'start_url' ? '...' : 'Pilih'}
                            </button>
                          </div>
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
                        <div className="space-y-1.5">
                          <label className="block text-xs font-medium text-zinc-700">
                            Target Sukses
                            <TooltipIcon text="Pisahkan beberapa alternatif target dengan | (mis. Simpan | Kirim), kecuali URL Regex." />
                          </label>
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={missionDraft.successValue}
                              onChange={(e) =>
                                updateMissionField('successValue', e.target.value)
                              }
                              placeholder={
                                missionDraft.successType === 'text_visible'
                                  ? 'Pesanan berhasil dibuat'
                                  : missionDraft.successType === 'click_text'
                                    ? 'Bayar Sekarang'
                                    : missionDraft.successType.startsWith('element_')
                                      ? '.toast-cart-success'
                                      : '/order-confirmed'
                              }
                              className="flex-1 px-3 py-2 text-xs font-mono border border-zinc-200 rounded-md focus:outline-none focus:border-zinc-900"
                            />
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
                          </div>
                          {(() => {
                            const conflict = detectStartSuccessConflict(
                              missionDraft.startUrl,
                              missionDraft.successType,
                              missionDraft.successValue,
                            );
                            if (!conflict) return null;
                            return (
                              <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-800">
                                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                <span>{conflict}</span>
                              </div>
                            );
                          })()}
                        </div>
                      )}
                    </div>

                    <GuardrailEditor
                      config={missionDraft.guardrailConfig}
                      onChange={(cfg) => updateMissionField('guardrailConfig', cfg)}
                      onPickSelector={() => startVisualPicker('guardrail_selector')}
                      onPickAllowedUrls={() => startVisualPicker('allowed_urls')}
                      pickingGuardrail={pickerState?.purpose === 'guardrail_selector'}
                      pickingUrls={pickerState?.purpose === 'allowed_urls'}
                    />

                    {(() => {
                      const cfg = normalizeGuardrailConfig(missionDraft.guardrailConfig);
                      const flowActive =
                        !cfg.autoNavigateStartUrl ||
                        cfg.showBriefingBeforeStart ||
                        cfg.checkpoints.length > 0;
                      const updateCfg = (patch: Partial<typeof cfg>) =>
                        updateMissionField('guardrailConfig', { ...cfg, ...patch });

                      return (
                        <CollapsibleSection
                          title="Alur & Pengalaman Task"
                          badge={flowActive ? 'Aktif' : 'Opsional'}
                          badgeVariant={flowActive ? 'active' : 'optional'}
                        >
                          <div className="space-y-3 text-xs text-zinc-700">
                            <label className="flex items-center gap-2 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={cfg.autoNavigateStartUrl}
                                onChange={(e) =>
                                  updateCfg({ autoNavigateStartUrl: e.target.checked })
                                }
                                className="accent-zinc-900"
                              />
                              Otomatis buka URL Mulai saat pindah task
                            </label>

                            <label className="flex items-center gap-2 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={cfg.showBriefingBeforeStart}
                                onChange={(e) =>
                                  updateCfg({ showBriefingBeforeStart: e.target.checked })
                                }
                                className="accent-zinc-900"
                              />
                              Kartu baca skenario sebelum timer berjalan
                            </label>

                            <div className="pt-2 border-t border-zinc-100 space-y-2.5">
                              <div className="flex items-center justify-between">
                                <span className="font-medium text-zinc-800">
                                  Checkpoint / Sub-Langkah ({cfg.checkpoints.length}/10)
                                  <TooltipIcon text="Langkah tengah sebelum target akhir. Target bisa memakai | untuk beberapa alternatif." />
                                </span>
                                {cfg.checkpoints.length < 10 && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const nextCp: MissionCheckpoint = {
                                        id: `cp_${Date.now()}`,
                                        label: `Langkah ${cfg.checkpoints.length + 1}`,
                                        type: 'url_contains',
                                        value: '',
                                        required: true,
                                      };
                                      updateCfg({ checkpoints: [...cfg.checkpoints, nextCp] });
                                    }}
                                    className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md border border-zinc-200 bg-white hover:bg-zinc-50 cursor-pointer"
                                  >
                                    <Plus className="w-3 h-3" />
                                    Tambah
                                  </button>
                                )}
                              </div>

                              <div className="flex flex-wrap items-center gap-3 bg-zinc-50 border border-zinc-200 rounded-md px-2.5 py-2">
                                <label className="flex items-center gap-1.5 text-xs text-zinc-700 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={cfg.checkpointEnforce}
                                    onChange={(e) =>
                                      updateCfg({ checkpointEnforce: e.target.checked })
                                    }
                                    className="accent-zinc-900"
                                  />
                                  Wajibkan langkah sebelum selesai
                                </label>
                                <select
                                  value={cfg.checkpointOrder}
                                  onChange={(e) =>
                                    updateCfg({
                                      checkpointOrder: e.target.value as 'any' | 'strict',
                                    })
                                  }
                                  aria-label="Urutan checkpoint"
                                  className="px-2 py-1 text-xs border border-zinc-200 rounded bg-white"
                                >
                                  <option value="any">Urutan Bebas</option>
                                  <option value="strict">Urutan Ketat</option>
                                </select>
                                <label className="flex items-center gap-1.5 text-xs text-zinc-700 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={cfg.showCheckpointsInBar}
                                    onChange={(e) =>
                                      updateCfg({ showCheckpointsInBar: e.target.checked })
                                    }
                                    className="accent-zinc-900"
                                  />
                                  Tampilkan langkah di Mission Bar
                                </label>
                              </div>

                              {cfg.checkpoints.map((cp, cpIdx) => (
                                <div
                                  key={cp.id}
                                  className="space-y-1.5 border border-zinc-200 rounded-md p-2"
                                >
                                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-1.5 items-center">
                                    <input
                                      type="text"
                                      value={cp.label}
                                      onChange={(e) => {
                                        const next = [...cfg.checkpoints];
                                        next[cpIdx] = { ...cp, label: e.target.value };
                                        updateCfg({ checkpoints: next });
                                      }}
                                      placeholder="Label langkah"
                                      className="sm:col-span-3 px-2 py-1 text-xs border border-zinc-200 rounded"
                                    />
                                    <select
                                      value={cp.type}
                                      onChange={(e) => {
                                        const next = [...cfg.checkpoints];
                                        next[cpIdx] = {
                                          ...cp,
                                          type: e.target.value as CheckpointType,
                                        };
                                        updateCfg({ checkpoints: next });
                                      }}
                                      className="sm:col-span-3 px-2 py-1 text-xs border border-zinc-200 rounded bg-white"
                                    >
                                      {CHECKPOINT_TYPE_LABELS.map((opt) => (
                                        <option key={opt.value} value={opt.value}>
                                          {opt.label}
                                        </option>
                                      ))}
                                    </select>
                                    <div className="sm:col-span-4 flex items-center gap-1">
                                      <input
                                        type="text"
                                        value={cp.value}
                                        onChange={(e) => {
                                          const next = [...cfg.checkpoints];
                                          next[cpIdx] = { ...cp, value: e.target.value };
                                          updateCfg({ checkpoints: next });
                                        }}
                                        placeholder={
                                          cp.type === 'click_text'
                                            ? 'Teks tombol'
                                            : cp.type === 'input_filled'
                                              ? 'Selector input'
                                              : 'Target'
                                        }
                                        className="flex-1 min-w-0 px-2 py-1 text-xs font-mono border border-zinc-200 rounded"
                                      />
                                      <button
                                        type="button"
                                        onClick={() => startVisualPicker('checkpoint_target', cp.id)}
                                        className="p-1 rounded border border-zinc-200 hover:bg-zinc-50 cursor-pointer shrink-0"
                                        title="Pilih di Web"
                                        aria-label={`Pilih target checkpoint ${cp.label}`}
                                      >
                                        <Crosshair className="w-3 h-3" />
                                      </button>
                                    </div>
                                    <div className="sm:col-span-2 flex items-center justify-end gap-1">
                                      <label
                                        className="inline-flex items-center gap-1 text-[11px] text-zinc-600 cursor-pointer mr-1"
                                        title="Wajib diselesaikan"
                                      >
                                        <input
                                          type="checkbox"
                                          checked={cp.required !== false}
                                          onChange={(e) => {
                                            const next = [...cfg.checkpoints];
                                            next[cpIdx] = { ...cp, required: e.target.checked };
                                            updateCfg({ checkpoints: next });
                                          }}
                                          className="accent-zinc-900"
                                        />
                                        Wajib
                                      </label>
                                      <button
                                        type="button"
                                        disabled={cpIdx === 0}
                                        onClick={() => {
                                          const next = [...cfg.checkpoints];
                                          [next[cpIdx - 1], next[cpIdx]] = [
                                            next[cpIdx],
                                            next[cpIdx - 1],
                                          ];
                                          updateCfg({ checkpoints: next });
                                        }}
                                        className="p-1 text-zinc-500 hover:text-zinc-900 disabled:opacity-30 cursor-pointer"
                                        title="Geser naik"
                                        aria-label={`Geser checkpoint ${cp.label} naik`}
                                      >
                                        <ArrowUp className="w-3 h-3" />
                                      </button>
                                      <button
                                        type="button"
                                        disabled={cpIdx === cfg.checkpoints.length - 1}
                                        onClick={() => {
                                          const next = [...cfg.checkpoints];
                                          [next[cpIdx], next[cpIdx + 1]] = [
                                            next[cpIdx + 1],
                                            next[cpIdx],
                                          ];
                                          updateCfg({ checkpoints: next });
                                        }}
                                        className="p-1 text-zinc-500 hover:text-zinc-900 disabled:opacity-30 cursor-pointer"
                                        title="Geser turun"
                                        aria-label={`Geser checkpoint ${cp.label} turun`}
                                      >
                                        <ArrowDown className="w-3 h-3" />
                                      </button>
                                      <button
                                        type="button"
                                        aria-label={`Hapus checkpoint ${cp.label}`}
                                        onClick={() =>
                                          updateCfg({
                                            checkpoints: cfg.checkpoints.filter(
                                              (_, i) => i !== cpIdx,
                                            ),
                                          })
                                        }
                                        className="p-1 text-zinc-500 hover:text-rose-700 cursor-pointer"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  </div>
                                  {cp.type === 'input_filled' && (
                                    <input
                                      type="text"
                                      value={cp.expectedText || ''}
                                      onChange={(e) => {
                                        const next = [...cfg.checkpoints];
                                        next[cpIdx] = { ...cp, expectedText: e.target.value };
                                        updateCfg({ checkpoints: next });
                                      }}
                                      placeholder="Harus berisi teks (opsional)"
                                      className="w-full px-2 py-1 text-xs border border-zinc-200 rounded bg-zinc-50"
                                    />
                                  )}
                                </div>
                              ))}
                              {(() => {
                                const issues = validateMissionConfig(missionDraft).filter(
                                  (i) => i.severity === 'error' || !i.message.startsWith('URL Mulai'),
                                );
                                if (issues.length === 0) return null;
                                return (
                                  <div className="space-y-1">
                                    {issues.map((issue) => (
                                      <div
                                        key={issue.message}
                                        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-xs ${
                                          issue.severity === 'error'
                                            ? 'bg-rose-50 border-rose-200 text-rose-700'
                                            : 'bg-amber-50 border-amber-200 text-amber-800'
                                        }`}
                                      >
                                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                        <span>{issue.message}</span>
                                      </div>
                                    ))}
                                  </div>
                                );
                              })()}
                            </div>
                          </div>
                        </CollapsibleSection>
                      );
                    })()}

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
                    startUrl={missionDraft.startUrl}
                    demoAccountEnabled={studyDraft.demoAccountEnabled}
                    demoAccountLabel={studyDraft.demoAccountLabel}
                    demoAccountEmail={studyDraft.demoAccountEmail}
                    demoAccountPassword={studyDraft.demoAccountPassword}
                    demoAccountNote={studyDraft.demoAccountNote}
                    guardrailConfig={missionDraft.guardrailConfig}
                    successType={missionDraft.successType}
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
                      <label className="inline-flex items-center gap-1.5 text-zinc-600 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={q.isRequired}
                          onChange={(e) => {
                            const next = [...questionsDraft];
                            next[idx] = { ...q, isRequired: e.target.checked };
                            setQuestionsDraft(next);
                            setQuestionsDirty(true);
                          }}
                          className="accent-zinc-900"
                        />
                        Wajib diisi
                      </label>
                      <button
                        type="button"
                        aria-label={`Hapus pertanyaan ${idx + 1}`}
                        onClick={() => {
                          setQuestionsDraft(questionsDraft.filter((_, i) => i !== idx));
                          setQuestionsDirty(true);
                        }}
                        className="ml-auto p-1 text-zinc-500 hover:text-rose-700 cursor-pointer"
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
                    {q.questionType === 'multiple_choice' && (
                      <input
                        type="text"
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
                          setQuestionsDraft(next);
                          setQuestionsDirty(true);
                        }}
                        placeholder="Pilihan (pisahkan dengan koma, mis. Mudah, Cukup, Sulit)"
                        className="w-full px-2.5 py-1.5 border border-zinc-200 rounded-md bg-zinc-50"
                      />
                    )}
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
        {step === 4 && (() => {
          const hasMissions = studyDraft.missions.length > 0;
          const missionsValid =
            hasMissions &&
            studyDraft.missions.every(
              (m) =>
                m.startUrl.trim() !== '' &&
                (m.successType === 'manual' || m.successValue.trim() !== ''),
            );
          const hasMissionErrors = studyDraft.missions.some((m) =>
            validateMissionConfig(m).some((i) => i.severity === 'error'),
          );
          const readinessChecks = [
            {
              label: `${studyDraft.missions.length} task tersedia & target terisi`,
              ok: hasMissions && missionsValid && !hasMissionErrors,
              required: true,
              jumpStep: 2 as const,
            },
            {
              label: 'Tracker terpasang & terverifikasi',
              ok: Boolean(studyDraft.verifiedAt),
              required: false,
              jumpStep: 1 as const,
            },
            {
              label: 'Mode Preview sudah dicoba',
              ok: Boolean(studyDraft.previewRunAt),
              required: false,
              jumpStep: null,
            },
          ];

          return (
            <div className="max-w-2xl space-y-4">
              <div className="bg-white border border-zinc-200 rounded-lg p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-semibold text-zinc-900">Kesiapan Studi</h2>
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

                <ul className="divide-y divide-zinc-100 border-t border-zinc-100 text-xs">
                  {readinessChecks.map((chk) => (
                    <li
                      key={chk.label}
                      className="py-2.5 flex items-center justify-between gap-3"
                    >
                      <span className="inline-flex items-center gap-2 text-zinc-700">
                        {chk.ok ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                        ) : (
                          <AlertTriangle
                            className={`w-4 h-4 shrink-0 ${
                              chk.required ? 'text-rose-700' : 'text-amber-600'
                            }`}
                          />
                        )}
                        <span>{chk.label}</span>
                      </span>
                      {!chk.ok && chk.jumpStep && (
                        <button
                          type="button"
                          onClick={() => setStep(chk.jumpStep)}
                          className="text-xs font-medium text-zinc-700 hover:text-zinc-900 underline cursor-pointer shrink-0"
                        >
                          Perbaiki
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>

              <div className="bg-white border border-zinc-200 rounded-lg p-5 space-y-3">
                <h3 className="text-sm font-semibold text-zinc-900">Tautan & Sebar Responden</h3>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    aria-label="Tautan responden"
                    value={studyDraft.shareUrl}
                    className="flex-1 min-w-[200px] px-3 py-2 text-xs font-mono bg-zinc-50 border border-zinc-200 rounded-md"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      await navigator.clipboard.writeText(studyDraft.shareUrl);
                      setStep4Copied(true);
                      window.setTimeout(() => setStep4Copied(false), 1800);
                      toast('Link studi disalin');
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border cursor-pointer transition-colors ${
                      step4Copied
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                        : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
                    }`}
                  >
                    {step4Copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {step4Copied ? 'Tersalin' : 'Salin'}
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={async () => {
                      const estMinutes = Math.max(3, studyDraft.missions.length * 2);
                      const msg = `Halo! Mohon bantuannya untuk mengikuti uji coba usability "${studyDraft.title}" (~${estMinutes} menit).\n\nSilakan buka tautan berikut:\n${studyDraft.shareUrl}\n\nTerima kasih!`;
                      await navigator.clipboard.writeText(msg);
                      toast('Undangan WhatsApp disalin');
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    Salin Undangan WA
                  </button>
                  <button
                    type="button"
                    onClick={() => setShareOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-zinc-900 text-white hover:bg-zinc-800 cursor-pointer"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    QR & Share Kit
                  </button>
                </div>
              </div>
            </div>
          );
        })()}

        {/* Bottom Step Navigation */}
        <div className="mt-8 pt-4 border-t border-zinc-200 flex items-center justify-between">
          <div>
            {step > 1 && (
              <button
                type="button"
                onClick={() => setStep((step - 1) as 1 | 2 | 3 | 4)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Sebelumnya
              </button>
            )}
          </div>
          <div>
            {step < 4 && (
              <button
                type="button"
                onClick={() => setStep((step + 1) as 1 | 2 | 3 | 4)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-zinc-900 text-white hover:bg-zinc-800 cursor-pointer"
              >
                Lanjut
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </main>

      {/* Unsaved Changes Floating Bar */}
      {anyDirty && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] sm:w-auto justify-between bg-zinc-900/95 backdrop-blur-sm border border-zinc-800 text-white rounded-lg px-4 py-2.5 flex items-center gap-4 text-xs shadow-lg utest-scale-in">
          <div className="flex items-center gap-2">
            <span>Ada perubahan belum disimpan</span>
            <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-[10px] font-mono bg-zinc-800 text-zinc-300 border border-zinc-700 rounded">
              Ctrl+S
            </kbd>
          </div>
          <div className="flex items-center gap-2 shrink-0">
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

      <ConfirmDialog
        open={confirmDeleteMissionOpen}
        title="Hapus Task"
        message={`Task "${missionDraft?.title ?? ''}" akan dihapus dari studi ini.`}
        loading={deleteMissionMutation.isPending}
        onCancel={() => setConfirmDeleteMissionOpen(false)}
        onConfirm={() => {
          if (missionDraft) {
            deleteMissionMutation.mutate(missionDraft.id);
            setConfirmDeleteMissionOpen(false);
          }
        }}
      />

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
