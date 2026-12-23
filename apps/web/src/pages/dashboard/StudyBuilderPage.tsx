import { useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  CopyPlus,
  Crosshair,
  Eye,
  GitBranch,
  Loader2,
  MoreHorizontal,
  Play,
  Plus,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import {
  DEFAULT_GUARDRAIL_CONFIG,
  TASK_PRESETS,
  countWords,
  detectStartSuccessConflict,
  normalizeGuardrailConfig,
  validateMissionConfig,
  type CheckpointType,
  type MissionCheckpoint,
  type MissionSuccessType,
  type PickerPurpose,
  type PickerRichPayload,
  type ProfileFieldDef,
  type StudyStatus,
  type TaskPresetDef,
} from '@utest/shared';
import {
  apiFetch,
  ApiError,
  type AuthUser,
  type MissionItem,
  type StudyDetail,
  type StudyListItem,
} from '../../api/client.js';
import { AppHeader } from '../../components/AppHeader.js';
import { CollapsibleSection } from '../../components/CollapsibleSection.js';
import { ConfirmDialog } from '../../components/ConfirmDialog.js';
import { finalizePreviewTab, openPendingPreviewTab } from '../../utils/open-preview.js';
import { GuardrailEditor } from '../../components/GuardrailEditor.js';
import { MissionBarPreview } from '../../components/MissionBarPreview.js';
import { PreFlightModal, TaskPreFlight } from '../../components/PreFlightModal.js';
import { RichInstructionToolbar } from '../../components/RichInstructionToolbar.js';
import { ShareKitModal } from '../../components/ShareKitModal.js';
import { BuilderSkeleton } from '../../components/Skeletons.js';
import { SnippetTabs } from '../../components/SnippetTabs.js';
import { useToast } from '../../components/ToastProvider.js';
import { TooltipIcon } from '../../components/TooltipIcon.js';
import {
  BuilderFooterAndDirtyBar,
  SharePublishStepSection,
  StudyOptionalSettings,
  SurveyStepSection,
  type SurveyQuestionDraft,
} from '../../components/builder/index.js';
import {
  MazeBlockCard,
  MazeToggleRow,
  StudyFlowMap,
  StudyOverviewMetadataCard,
  StudyWorkspaceHeader,
  SurveyScreenPreview,
  ThankYouBlockInspector,
  ThankYouScreenPreview,
  WelcomeBlockInspector,
  WelcomeScreenPreview,
  type FlowMapNode,
} from '../../components/maze/index.js';
import { Button, DropdownMenu, ErrorState, Input } from '../../components/ui/index.js';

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
  const step: 1 | 2 | 3 | 4 =
    rawStep === 1 || rawStep === 2 || rawStep === 3 || rawStep === 4 ? rawStep : 2;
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
  const [activeBlock, setActiveBlock] = useState<'welcome' | 'mission' | 'survey' | 'thank_you'>(
    () => (rawStep === 3 ? 'survey' : 'mission'),
  );
  const [stageTab, setStageTab] = useState<'preview' | 'flow'>('preview');
  const [mobilePreviewOpen, setMobilePreviewOpen] = useState(false);
  const [preFlightOpen, setPreFlightOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [confirmDeleteMissionOpen, setConfirmDeleteMissionOpen] = useState(false);

  useEffect(() => {
    if (step === 3) {
      setActiveBlock('survey');
    }
  }, [step]);

  // Local editable drafts
  const [studyDraft, setStudyDraft] = useState<StudyDetail | null>(null);
  const [missionDraft, setMissionDraft] = useState<MissionItem | null>(null);
  const [questionsDraft, setQuestionsDraft] = useState<SurveyQuestionDraft[]>([]);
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

  const { data, isLoading, isError, refetch } = useQuery({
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
          screeningRules: draft.screeningRules,
          segmentQuota: draft.segmentQuota,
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
          enableWarmup: Boolean(draft.enableWarmup),
          consentEnabled: draft.consentEnabled,
          consentText: draft.consentText,
          devicePolicy: draft.devicePolicy,
          oneResponsePerDevice: Boolean(draft.oneResponsePerDevice),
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
      setSelectedMissionId(res.mission.id);
      setActiveBlock('mission');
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
      setActiveBlock('mission');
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
    mutationFn: (vars: { orderedIds: string[]; previousMissions: MissionItem[] }) =>
      apiFetch(`/api/studies/${studyId}/missions/reorder`, {
        method: 'PUT',
        body: JSON.stringify({ orderedIds: vars.orderedIds }),
      }),
    onMutate: async (vars) => {
      await queryClient.cancelQueries({ queryKey: ['study', studyId] });
      const prevStudy = queryClient.getQueryData<{ study: StudyDetail }>(['study', studyId]);
      if (prevStudy) {
        const map = new Map(prevStudy.study.missions.map((m) => [m.id, m]));
        const nextMissions = vars.orderedIds
          .map((id, idx) => {
            const m = map.get(id);
            return m ? { ...m, orderIndex: idx + 1 } : null;
          })
          .filter((m): m is MissionItem => m !== null);
        if (nextMissions.length === prevStudy.study.missions.length) {
          queryClient.setQueryData<{ study: StudyDetail }>(['study', studyId], {
            ...prevStudy,
            study: { ...prevStudy.study, missions: nextMissions },
          });
        }
      }
      return { prevStudy };
    },
    onError: (_err, vars, ctx) => {
      if (ctx?.prevStudy) {
        queryClient.setQueryData(['study', studyId], ctx.prevStudy);
      }
      setStudyDraft((prev) => (prev ? { ...prev, missions: vars.previousMissions } : prev));
      toast('Gagal mengubah urutan task', 'error');
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['study', studyId] });
    },
  });

  const statusMutation = useMutation({
    mutationFn: (status: StudyStatus) =>
      apiFetch(`/api/studies/${studyId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    onMutate: async (status) => {
      await queryClient.cancelQueries({ queryKey: ['study', studyId] });
      await queryClient.cancelQueries({ queryKey: ['studies'] });
      const prevStudy = queryClient.getQueryData<{ study: StudyDetail }>(['study', studyId]);
      const prevStudies = queryClient.getQueryData<{ studies: StudyListItem[] }>(['studies']);
      const prevDraftStatus = studyDraft?.status;

      setStudyDraft((prev) => (prev ? { ...prev, status } : prev));
      if (prevStudy) {
        queryClient.setQueryData(['study', studyId], {
          study: { ...prevStudy.study, status },
        });
      }
      if (prevStudies) {
        queryClient.setQueryData(['studies'], {
          studies: prevStudies.studies.map((s) => (s.id === studyId ? { ...s, status } : s)),
        });
      }
      setPreFlightOpen(false);
      return { prevStudy, prevStudies, prevDraftStatus };
    },
    onSuccess: (_, status) => {
      toast(status === 'active' ? 'Studi dipublikasikan' : 'Status studi diperbarui');
    },
    onError: (err, _status, ctx) => {
      if (ctx?.prevDraftStatus) {
        setStudyDraft((prev) => (prev ? { ...prev, status: ctx.prevDraftStatus! } : prev));
      }
      if (ctx?.prevStudy) queryClient.setQueryData(['study', studyId], ctx.prevStudy);
      if (ctx?.prevStudies) queryClient.setQueryData(['studies'], ctx.prevStudies);
      toast(err instanceof ApiError ? err.message : 'Gagal mengubah status', 'error');
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['study', studyId] });
      queryClient.invalidateQueries({ queryKey: ['studies'] });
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

  const handleTestSingleMission = async (missionId = missionDraft?.id) => {
    if (!missionId) return;
    const win = openPendingPreviewTab();
    try {
      if (studyDirty && studyDraft) await saveStudyMutation.mutateAsync(studyDraft);
      if (missionDirty && missionDraft) {
        await saveMissionMutation.mutateAsync(missionDraft);
      }
      const res = await apiFetch<{ welcomePreviewUrl: string; directTargetUrl?: string }>(
        `/api/studies/${studyId}/preview`,
        {
          method: 'POST',
          body: JSON.stringify({ missionId }),
        },
      );
      const targetUrl = res.directTargetUrl || res.welcomePreviewUrl;
      finalizePreviewTab(win, targetUrl, {
        sameApp: !res.directTargetUrl,
        onBlocked: () =>
          toast('Pop-up diblokir browser — link Uji Task disalin ke clipboard', 'error'),
      });
    } catch {
      win?.close();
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
    const previousMissions = studyDraft.missions;
    const list = [...studyDraft.missions];
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= list.length) return;
    [list[idx], list[targetIdx]] = [list[targetIdx], list[idx]];
    setStudyDraft({ ...studyDraft, missions: list });
    reorderMutation.mutate({
      orderedIds: list.map((m) => m.id),
      previousMissions,
    });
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

  if (isError) {
    return (
      <div className="min-h-dvh bg-ios-bg">
        <AppHeader
          user={user}
          breadcrumb={[{ label: 'Studi', to: '/studies' }, { label: 'Editor' }]}
        />
        <main id="main-content" className="max-w-xl mx-auto px-4 py-12">
          <ErrorState
            title="Gagal memuat editor studi"
            message="Tidak dapat mengambil detail studi dari server."
            onRetry={() => void refetch()}
          />
        </main>
      </div>
    );
  }

  if (isLoading || !studyDraft) {
    return (
      <div className="min-h-dvh bg-ios-bg">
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

  const isSaving =
    saveStudyMutation.isPending ||
    saveMissionMutation.isPending ||
    saveQuestionsMutation.isPending;

  const activeSection: 'setup' | 'build' | 'share' =
    step === 1 ? 'setup' : step === 4 ? 'share' : 'build';

  const selectMissionBlock = (m: MissionItem) => {
    if (missionDirty && missionDraft && missionDraft.id !== m.id) {
      saveMissionMutation.mutate(missionDraft);
    }
    setSelectedMissionId(m.id);
    setMissionDraft({
      ...m,
      guardrailConfig: normalizeGuardrailConfig(m.guardrailConfig),
    });
    setMissionDirty(false);
    setActiveBlock('mission');
    if (step !== 2) setStep(2);
  };

  const handlePreviewStudy = async () => {
    const win = openPendingPreviewTab();
    try {
      const res = await apiFetch<{ welcomePreviewUrl: string }>(
        `/api/studies/${studyId}/preview`,
        { method: 'POST' },
      );
      finalizePreviewTab(win, res.welcomePreviewUrl, {
        sameApp: true,
        onBlocked: () =>
          toast('Pop-up diblokir browser — link Preview disalin ke clipboard', 'error'),
      });
    } catch {
      win?.close();
      toast('Gagal memulai Mode Preview', 'error');
    }
  };

  const successLabelMap = new Map(SUCCESS_TYPE_LABELS.map((s) => [s.value, s.label]));

  const flowNodes: FlowMapNode[] = [
    {
      id: 'welcome',
      orderLabel: '1',
      title: studyDraft.welcomeTitle || 'Welcome',
      subtitle: 'Welcome Screen',
      icon: 'welcome',
      active: activeBlock === 'welcome',
      onSelect: () => setActiveBlock('welcome'),
    },
    ...studyDraft.missions.map((m, idx) => {
      const candidate = m.id === missionDraft?.id && missionDraft ? missionDraft : m;
      const issues = validateMissionConfig(candidate);
      const errCount = issues.filter((i) => i.severity === 'error').length;
      return {
        id: m.id,
        orderLabel: String(idx + 2),
        title: candidate.title || `Task ${idx + 1}`,
        subtitle: `Web Task · ${successLabelMap.get(candidate.successType) ?? candidate.successType}`,
        icon: 'web_task' as const,
        active: activeBlock === 'mission' && missionDraft?.id === m.id,
        errorCount: errCount,
        onSelect: () => selectMissionBlock(m),
      };
    }),
    ...(studyDraft.enableSus || questionsDraft.length > 0
      ? [
          {
            id: 'survey',
            orderLabel: String(studyDraft.missions.length + 2),
            title: 'SUS & Survei',
            subtitle: studyDraft.enableSus
              ? `10 butir SUS${questionsDraft.length ? ` · +${questionsDraft.length} tanya` : ''}`
              : `${questionsDraft.length} pertanyaan`,
            icon: 'survey' as const,
            active: activeBlock === 'survey',
            onSelect: () => setActiveBlock('survey'),
          },
        ]
      : []),
    {
      id: 'thank_you',
      orderLabel: String(
        studyDraft.missions.length + (studyDraft.enableSus || questionsDraft.length > 0 ? 3 : 2),
      ),
      title: studyDraft.thankYouTitle || 'Thank you',
      subtitle: 'Thank You Screen',
      icon: 'thank_you',
      active: activeBlock === 'thank_you',
      onSelect: () => setActiveBlock('thank_you'),
    },
  ];

  const renderStagePreview = () => {
    if (activeBlock === 'welcome') {
      return (
        <WelcomeScreenPreview
          title={studyDraft.welcomeTitle}
          message={studyDraft.welcomeMessage}
          collectParticipantName={studyDraft.collectParticipantName}
          profileFields={studyDraft.profileFields}
          consentEnabled={Boolean(studyDraft.consentEnabled)}
        />
      );
    }
    if (activeBlock === 'survey') {
      return (
        <SurveyScreenPreview
          enableSus={studyDraft.enableSus}
          questions={questionsDraft}
        />
      );
    }
    if (activeBlock === 'thank_you') {
      return (
        <ThankYouScreenPreview
          title={studyDraft.thankYouTitle}
          rawMessage={studyDraft.thankYouMessage}
        />
      );
    }
    if (missionDraft) {
      return (
        <div className="p-5 max-w-2xl mx-auto">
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
      );
    }
    return (
      <div className="h-full flex flex-col items-center justify-center p-8 text-center space-y-3">
        <div className="text-sm font-semibold text-mz-ink">Belum ada task dipilih</div>
        <p className="text-xs text-mz-muted max-w-xs">
          Tambahkan task pertama di panel kiri untuk melihat simulasi live Mission Bar.
        </p>
        <Button variant="primary" size="sm" onClick={() => addMissionMutation.mutate(undefined)}>
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          Tambah Task
        </Button>
      </div>
    );
  };

  return (
    <div className="mz-workspace min-h-dvh bg-mz-canvas text-mz-ink flex flex-col">
      <StudyWorkspaceHeader
        user={user}
        studyId={studyId}
        studyTitle={studyDraft.title}
        targetBadge="Web"
        activeSection={activeSection}
        saveState={isSaving ? 'saving' : anyDirty ? 'dirty' : 'saved'}
        onQuickSave={() => void handleSaveAll()}
        onSelectEditSection={(section) => {
          if (section === 'setup') setStep(1);
          else if (section === 'share') setStep(4);
          else setStep(2);
        }}
        rightActions={
          <>
            <Button variant="secondary" size="sm" onClick={() => void handlePreviewStudy()}>
              <Play className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden xs:inline sm:inline">Preview</span>
            </Button>
            {studyDraft.status === 'active' ? (
              <Button
                variant="secondary"
                size="sm"
                loading={statusMutation.isPending}
                onClick={() => statusMutation.mutate('paused')}
              >
                Pause
              </Button>
            ) : (
              <Button variant="primary" size="sm" onClick={() => setPreFlightOpen(true)}>
                Publish
              </Button>
            )}
          </>
        }
      />

      {/* SECTION 1: SETUP & PASANG */}
      {activeSection === 'setup' && (
        <main id="main-content" className="max-w-3xl w-full mx-auto px-4 sm:px-6 py-7 pb-24 space-y-5">
          <StudyOverviewMetadataCard
            studyDraft={studyDraft}
            user={user}
            extraRequirementLabel={
              studyDraft.verifiedAt ? 'Tracker terverifikasi' : 'Tracker belum diverifikasi'
            }
          />

          <div className="bg-mz-surface border border-mz-border rounded-xl p-5 space-y-4">
            <h2 className="text-sm font-semibold text-mz-ink">Konfigurasi Dasar</h2>
            <div>
              <label
                htmlFor="builder-study-title"
                className="block text-xs font-medium text-mz-ink mb-1.5"
              >
                Judul Studi
              </label>
              <Input
                id="builder-study-title"
                type="text"
                value={studyDraft.title}
                onChange={(e) => updateStudyField('title', e.target.value)}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label
                  htmlFor="builder-study-url"
                  className="block text-xs font-medium text-mz-ink mb-1.5"
                >
                  URL Web Target
                </label>
                <Input
                  id="builder-study-url"
                  type="url"
                  mono
                  value={studyDraft.baseUrl}
                  onChange={(e) => updateStudyField('baseUrl', e.target.value)}
                />
              </div>
              <div>
                <label
                  htmlFor="builder-study-max"
                  className="block text-xs font-medium text-mz-ink mb-1.5"
                >
                  Batas Responden
                  <TooltipIcon text="Studi otomatis ditutup saat kuota responden selesai tercapai." />
                </label>
                <Input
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
                  className="tabular-nums"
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

          <StudyOptionalSettings
            studyDraft={studyDraft}
            onUpdateField={updateStudyField}
            onAddProfileField={addProfileField}
          />
        </main>
      )}

      {/* SECTION 2: BUILD (MAZE 3-COLUMN STUDIO) */}
      {activeSection === 'build' && (
        <main
          id="main-content"
          className="flex-1 lg:h-[calc(100dvh-56px)] lg:overflow-hidden grid grid-cols-1 lg:grid-cols-[288px_minmax(380px,460px)_1fr] bg-mz-surface"
        >
          {/* COLUMN 1: LEFT BLOCK RAIL */}
          <aside
            aria-label="Alur block studi"
            className="border-b lg:border-b-0 lg:border-r border-mz-border bg-mz-surface flex flex-col lg:h-full lg:overflow-hidden"
          >
            {/* Study Requirements Toolbar */}
            <div className="px-3 py-2.5 border-b border-mz-border flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-mz-border bg-mz-surface hover:bg-mz-tile text-xs font-medium text-mz-ink transition-colors cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-mz-muted" aria-hidden="true" />
                <span>Pengaturan Studi</span>
              </button>
              <button
                type="button"
                onClick={() => setStep(1)}
                title={
                  studyDraft.verifiedAt
                    ? 'Tracker terverifikasi'
                    : 'Tracker belum diverifikasi — klik untuk pasang'
                }
                className={`ml-auto inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-medium cursor-pointer ${
                  studyDraft.verifiedAt
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300'
                    : 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300'
                }`}
              >
                <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                <span>{studyDraft.verifiedAt ? 'Tracker OK' : 'Pasang'}</span>
              </button>
            </div>

            {/* Scrollable Blocks */}
            <div className="flex-1 overflow-y-auto p-3 space-y-2">
              <MazeBlockCard
                icon="welcome"
                title={studyDraft.welcomeTitle || 'Welcome'}
                subtitle="1. Welcome Screen"
                active={activeBlock === 'welcome'}
                onClick={() => setActiveBlock('welcome')}
              />

              {studyDraft.missions.map((m, idx) => {
                const isSelected = activeBlock === 'mission' && m.id === missionDraft?.id;
                const candidate = isSelected && missionDraft ? missionDraft : m;
                const issues = validateMissionConfig(candidate);
                const errCount = issues.filter((i) => i.severity === 'error').length;
                const warnCount = issues.filter((i) => i.severity === 'warning').length;

                return (
                  <MazeBlockCard
                    key={m.id}
                    icon="web_task"
                    title={candidate.title || `Task ${idx + 1}`}
                    subtitle={`${idx + 2}. Web Task · ${successLabelMap.get(candidate.successType) ?? candidate.successType}`}
                    active={isSelected}
                    errorCount={errCount}
                    warningCount={warnCount}
                    onClick={() => selectMissionBlock(m)}
                    actions={
                      isSelected && studyDraft.missions.length > 1 ? (
                        <div className="flex flex-col gap-0.5">
                          <button
                            type="button"
                            onClick={() => moveMission(idx, -1)}
                            disabled={idx === 0}
                            className="p-0.5 rounded text-mz-muted hover:text-mz-ink hover:bg-mz-surface/80 disabled:opacity-25 cursor-pointer"
                            title="Geser naik"
                            aria-label={`Geser Task ${idx + 1} naik`}
                          >
                            <ArrowUp className="w-3 h-3" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveMission(idx, 1)}
                            disabled={idx === studyDraft.missions.length - 1}
                            className="p-0.5 rounded text-mz-muted hover:text-mz-ink hover:bg-mz-surface/80 disabled:opacity-25 cursor-pointer"
                            title="Geser turun"
                            aria-label={`Geser Task ${idx + 1} turun`}
                          >
                            <ArrowDown className="w-3 h-3" aria-hidden="true" />
                          </button>
                        </div>
                      ) : undefined
                    }
                  />
                );
              })}

              {/* Add Block & Preset Row */}
              <div className="flex items-center gap-1.5 pt-1">
                <button
                  type="button"
                  disabled={addMissionMutation.isPending}
                  onClick={() => addMissionMutation.mutate(undefined)}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl border border-mz-border bg-mz-surface hover:border-mz-accent/60 hover:bg-mz-accent-soft/40 text-xs font-semibold text-mz-accent transition-colors cursor-pointer disabled:opacity-50 utest-pressable"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{addMissionMutation.isPending ? 'Menambah...' : 'Tambah Task'}</span>
                </button>
                <DropdownMenu
                  variant="secondary"
                  size="sm"
                  align="right"
                  menuWidthClass="w-52"
                  triggerAriaLabel="Tambah task dari template"
                  triggerClassName="py-2.5 rounded-xl border-mz-border"
                  label={
                    <>
                      <span>Template</span>
                      <ChevronDown className="w-3 h-3" aria-hidden="true" />
                    </>
                  }
                  items={TASK_PRESETS.map((preset) => ({
                    id: preset.id,
                    label: preset.label,
                    onSelect: () => addMissionMutation.mutate(preset),
                  }))}
                />
              </div>

              <div className="pt-2">
                <MazeBlockCard
                  icon="survey"
                  title="SUS & Survei"
                  subtitle={
                    studyDraft.enableSus
                      ? `SUS 10 Butir${questionsDraft.length > 0 ? ` · +${questionsDraft.length} tanya` : ''}`
                      : questionsDraft.length > 0
                        ? `${questionsDraft.length} pertanyaan kustom`
                        : 'Nonaktif (Opsional)'
                  }
                  active={activeBlock === 'survey'}
                  onClick={() => setActiveBlock('survey')}
                />
              </div>
            </div>

            {/* Pinned Thank You Block */}
            <div className="p-3 border-t border-mz-border bg-mz-surface shrink-0">
              <MazeBlockCard
                icon="thank_you"
                title={studyDraft.thankYouTitle || 'Thank you'}
                subtitle={`${studyDraft.missions.length + 3}. Thank You Screen`}
                active={activeBlock === 'thank_you'}
                onClick={() => setActiveBlock('thank_you')}
              />
            </div>
          </aside>

          {/* COLUMN 2: MIDDLE CONFIGURATION INSPECTOR */}
          <section
            aria-label="Inspector konfigurasi block"
            className="border-b lg:border-b-0 lg:border-r border-mz-border bg-mz-surface flex flex-col lg:h-full lg:overflow-hidden"
          >
            {/* Inspector Sticky Header */}
            <div className="px-5 h-12 border-b border-mz-border flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <h2 className="text-sm font-semibold text-mz-ink truncate">
                  {activeBlock === 'welcome'
                    ? 'Welcome Screen'
                    : activeBlock === 'survey'
                      ? 'SUS & Survei'
                      : activeBlock === 'thank_you'
                        ? 'Thank You Screen'
                        : missionDraft
                          ? `Web Task ${missionDraft.orderIndex}`
                          : 'Web Task'}
                </h2>
                <TooltipIcon
                  text={
                    activeBlock === 'welcome'
                      ? 'Tampil pertama kali saat responden membuka tautan studi.'
                      : activeBlock === 'survey'
                        ? 'Kuesioner SUS 10 butir dan pertanyaan tambahan setelah seluruh task selesai.'
                        : activeBlock === 'thank_you'
                          ? 'Halaman penutup setelah seluruh jawaban terekam.'
                          : 'Konfigurasi skenario, target sukses, dan guardrail untuk task ini.'
                  }
                />
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setMobilePreviewOpen((v) => !v)}
                  className="lg:hidden inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border border-mz-border bg-mz-surface text-mz-ink cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                  {mobilePreviewOpen ? 'Tutup' : 'Preview'}
                </button>

                {activeBlock === 'mission' && missionDraft && (
                  <>
                    <Button
                      variant="secondary"
                      size="xs"
                      onClick={() => void handleTestSingleMission()}
                      title="Uji coba task ini saja"
                    >
                      <Play className="w-3 h-3 text-mz-accent" aria-hidden="true" />
                      <span>Uji Task</span>
                    </Button>
                    <DropdownMenu
                      variant="secondary"
                      size="icon"
                      menuWidthClass="w-44"
                      triggerAriaLabel="Opsi task lainnya"
                      triggerClassName="w-7 h-7 p-0 rounded-lg"
                      label={<MoreHorizontal className="w-3.5 h-3.5" aria-hidden="true" />}
                      items={[
                        {
                          id: 'duplicate-task',
                          label: 'Duplikat Task',
                          icon: CopyPlus,
                          disabled: duplicateMissionMutation.isPending,
                          onSelect: () => duplicateMissionMutation.mutate(missionDraft.id),
                        },
                        {
                          id: 'delete-task',
                          label: 'Hapus Task',
                          icon: Trash2,
                          destructive: true,
                          onSelect: () => setConfirmDeleteMissionOpen(true),
                        },
                      ]}
                    />
                  </>
                )}
              </div>
            </div>

            {/* Mobile Preview & Flow Map Drawer */}
            {mobilePreviewOpen && (
              <div className="lg:hidden border-b border-mz-border bg-mz-canvas">
                <div className="px-4 h-10 bg-mz-surface border-b border-mz-border flex items-center gap-4">
                  <button
                    type="button"
                    onClick={() => setStageTab('preview')}
                    className={`h-full inline-flex items-center gap-1.5 text-xs font-medium border-b-2 cursor-pointer ${
                      stageTab === 'preview'
                        ? 'border-mz-accent text-mz-accent font-semibold'
                        : 'border-transparent text-mz-muted'
                    }`}
                  >
                    <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                    Preview
                  </button>
                  <button
                    type="button"
                    onClick={() => setStageTab('flow')}
                    className={`h-full inline-flex items-center gap-1.5 text-xs font-medium border-b-2 cursor-pointer ${
                      stageTab === 'flow'
                        ? 'border-mz-accent text-mz-accent font-semibold'
                        : 'border-transparent text-mz-muted'
                    }`}
                  >
                    <GitBranch className="w-3.5 h-3.5" aria-hidden="true" />
                    Flow map
                  </button>
                </div>
                <div className="p-3">
                  {stageTab === 'flow' ? (
                    <StudyFlowMap
                      nodes={flowNodes}
                      emptyHint="Klik + Tambah Task di kiri untuk menambahkan skenario"
                    />
                  ) : (
                    renderStagePreview()
                  )}
                </div>
              </div>
            )}

            {/* Inspector Scrollable Body */}
            <div className="flex-1 overflow-y-auto px-5 py-4 pb-24 space-y-5">
              {pickerState && (
                <div
                  role="status"
                  className="bg-mz-accent text-white rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                    <span className="truncate">
                      Menunggu pilihan dari web target ({pickerState.purpose === 'record_flow' ? 'Rekam Alur' : 'Visual Picker'})...
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPickerState(null)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/15 hover:bg-white/25 cursor-pointer shrink-0"
                  >
                    <X className="w-3 h-3" aria-hidden="true" />
                    Batal
                  </button>
                </div>
              )}

              {activeBlock === 'welcome' && (
                <WelcomeBlockInspector
                  studyDraft={studyDraft}
                  onUpdateField={updateStudyField}
                  onOpenSetup={() => setStep(1)}
                />
              )}

              {activeBlock === 'survey' && (
                <SurveyStepSection
                  compact
                  enableSus={studyDraft.enableSus}
                  onToggleSus={(val) => updateStudyField('enableSus', val)}
                  questionsDraft={questionsDraft}
                  onChangeQuestions={(next) => {
                    setQuestionsDraft(next);
                    setQuestionsDirty(true);
                  }}
                />
              )}

              {activeBlock === 'thank_you' && (
                <ThankYouBlockInspector
                  studyDraft={studyDraft}
                  onUpdateField={updateStudyField}
                />
              )}

              {activeBlock === 'mission' &&
                (missionDraft ? (
                  <div className="space-y-5">
                    {/* Group 1: Scenario & Instructions */}
                    <div className="space-y-3.5">
                      <div>
                        <label
                          htmlFor="mission-title"
                          className="block text-xs font-medium text-mz-ink mb-1.5"
                        >
                          Judul Task
                        </label>
                        <input
                          id="mission-title"
                          type="text"
                          value={missionDraft.title}
                          onChange={(e) => updateMissionField('title', e.target.value)}
                          placeholder="Tambah Produk ke Keranjang"
                          className="w-full px-3 py-2 text-sm bg-mz-surface text-mz-ink placeholder:text-mz-muted/70 border border-mz-border rounded-lg focus:outline-none focus:border-mz-accent"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="mission-context"
                          className="block text-xs font-medium text-mz-ink mb-1.5"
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
                          className="w-full px-3 py-2 text-sm bg-mz-surface text-mz-ink placeholder:text-mz-muted/70 border border-mz-border rounded-lg focus:outline-none focus:border-mz-accent"
                        />
                      </div>

                      <div>
                        {(() => {
                          const words = countWords(missionDraft.instruction);
                          return (
                            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                              <label
                                htmlFor="mission-instruction"
                                className="block text-xs font-medium text-mz-ink"
                              >
                                Instruksi Tugas
                                <TooltipIcon text="Pakai bahasa singkat. Mendukung **tebal**, - poin, dan `salin` (1 klik salin)." />
                              </label>
                              <div className="flex items-center gap-2">
                                <RichInstructionToolbar
                                  textareaRef={instructionRef}
                                  value={missionDraft.instruction}
                                  onChange={(next) => updateMissionField('instruction', next)}
                                />
                                {words > 0 && (
                                  <span
                                    className={`text-[11px] tabular-nums ${
                                      words > 20
                                        ? 'text-amber-700 dark:text-amber-300 font-medium'
                                        : 'text-mz-muted'
                                    }`}
                                  >
                                    {words} kata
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
                          className="w-full px-3 py-2 text-sm bg-mz-surface text-mz-ink placeholder:text-mz-muted/70 border border-mz-border rounded-lg focus:outline-none focus:border-mz-accent"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="mission-hint"
                          className="block text-xs font-medium text-mz-ink mb-1.5"
                        >
                          Petunjuk (Opsional)
                        </label>
                        <input
                          id="mission-hint"
                          type="text"
                          value={missionDraft.hintText}
                          onChange={(e) => updateMissionField('hintText', e.target.value)}
                          placeholder="Klik tombol Tambah di kanan atas."
                          className="w-full px-3 py-2 text-sm bg-mz-surface text-mz-ink placeholder:text-mz-muted/70 border border-mz-border rounded-lg focus:outline-none focus:border-mz-accent"
                        />
                      </div>

                      {(() => {
                        const cfg = normalizeGuardrailConfig(missionDraft.guardrailConfig);
                        const updateVisualHint = (patch: Partial<typeof cfg>) =>
                          updateMissionField('guardrailConfig', { ...cfg, ...patch });
                        return (
                          <MazeToggleRow
                            title="Panah & Sorotan Visual"
                            description="Sorot elemen target secara visual saat responden membuka petunjuk."
                            checked={cfg.visualHintEnabled}
                            onCheckedChange={(checked) =>
                              updateVisualHint({ visualHintEnabled: checked })
                            }
                          >
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                value={cfg.visualHintSelector}
                                onChange={(e) =>
                                  updateVisualHint({ visualHintSelector: e.target.value })
                                }
                                placeholder="Selector panah (kosong = ikuti Target Sukses)"
                                className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-mono bg-mz-surface text-mz-ink border border-mz-border rounded-lg"
                              />
                              <button
                                type="button"
                                onClick={() => startVisualPicker('visual_hint_selector')}
                                disabled={pickerState?.purpose === 'visual_hint_selector'}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-mz-border bg-mz-surface text-mz-ink hover:bg-mz-tile cursor-pointer shrink-0"
                              >
                                <Crosshair className="w-3 h-3" aria-hidden="true" />
                                Pilih
                              </button>
                            </div>
                          </MazeToggleRow>
                        );
                      })()}
                    </div>

                    {/* Group 2: Flow & Success Target */}
                    <div className="pt-4 border-t border-mz-border space-y-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-mz-muted">
                          Alur & Target Sukses
                        </h3>
                        <button
                          type="button"
                          onClick={() => startVisualPicker('record_flow')}
                          disabled={pickerState?.purpose === 'record_flow'}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-mz-accent/40 bg-mz-accent-soft/60 text-mz-accent hover:bg-mz-accent-soft cursor-pointer disabled:opacity-50 utest-pressable"
                        >
                          <span aria-hidden="true" className="w-2 h-2 rounded-full bg-rose-500" />
                          {pickerState?.purpose === 'record_flow'
                            ? 'Merekam Alur...'
                            : 'Rekam Alur di Web'}
                        </button>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-mz-ink mb-1.5">
                          URL Mulai
                        </label>
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={missionDraft.startUrl}
                            onChange={(e) => updateMissionField('startUrl', e.target.value)}
                            placeholder="/products"
                            className="flex-1 min-w-0 px-3 py-2 text-xs font-mono bg-mz-surface text-mz-ink border border-mz-border rounded-lg focus:outline-none focus:border-mz-accent"
                          />
                          <button
                            type="button"
                            onClick={() => startVisualPicker('start_url')}
                            disabled={pickerState?.purpose === 'start_url'}
                            className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium rounded-lg border border-mz-border bg-mz-surface text-mz-ink hover:bg-mz-tile cursor-pointer shrink-0"
                          >
                            <Crosshair className="w-3.5 h-3.5" aria-hidden="true" />
                            {pickerState?.purpose === 'start_url' ? '...' : 'Pilih'}
                          </button>
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-mz-ink mb-1.5">
                          Kriteria Sukses
                        </label>
                        <select
                          value={missionDraft.successType}
                          onChange={(e) =>
                            updateMissionField(
                              'successType',
                              e.target.value as MissionSuccessType,
                            )
                          }
                          className="utest-select w-full px-3 py-2 text-xs border border-mz-border rounded-lg bg-mz-surface text-mz-ink"
                        >
                          {SUCCESS_TYPE_LABELS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      {missionDraft.successType !== 'manual' && (
                        <div className="space-y-1.5">
                          <label className="block text-xs font-medium text-mz-ink">
                            Target Sukses
                            <TooltipIcon text="Pisahkan beberapa alternatif target dengan | (mis. Simpan | Kirim), kecuali URL Regex." />
                          </label>
                          <div className="flex items-center gap-1.5">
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
                              className="flex-1 min-w-0 px-3 py-2 text-xs font-mono bg-mz-surface text-mz-ink border border-mz-border rounded-lg focus:outline-none focus:border-mz-accent"
                            />
                            <button
                              type="button"
                              onClick={() => startVisualPicker('success_target')}
                              disabled={pickerState?.purpose === 'success_target'}
                              className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium rounded-lg border border-mz-border bg-mz-surface text-mz-ink hover:bg-mz-tile cursor-pointer shrink-0"
                            >
                              <Crosshair className="w-3.5 h-3.5" aria-hidden="true" />
                              {pickerState?.purpose === 'success_target' ? '...' : 'Pilih'}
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
                              <div className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 dark:bg-amber-500/15 dark:border-amber-500/30 text-xs text-amber-800 dark:text-amber-300">
                                <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                <span>{conflict}</span>
                              </div>
                            );
                          })()}
                        </div>
                      )}
                    </div>

                    {/* Group 3: Progressive Disclosure Accordions */}
                    <div className="pt-2 space-y-3">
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
                          !cfg.autoNavigateStartUrl || cfg.checkpoints.length > 0;
                        const updateCfg = (patch: Partial<typeof cfg>) =>
                          updateMissionField('guardrailConfig', { ...cfg, ...patch });

                        return (
                          <CollapsibleSection
                            title="Alur & Checkpoint"
                            badge={flowActive ? 'Aktif' : 'Opsional'}
                            badgeVariant={flowActive ? 'active' : 'optional'}
                          >
                            <div className="space-y-3 text-xs text-mz-ink">
                              <MazeToggleRow
                                title="Buka URL Mulai otomatis"
                                description="Arahkan responden ke URL Mulai saat berpindah ke task ini."
                                checked={cfg.autoNavigateStartUrl}
                                onCheckedChange={(checked) =>
                                  updateCfg({ autoNavigateStartUrl: checked })
                                }
                              />

                              <div className="pt-2 border-t border-mz-border space-y-2.5">
                                <div className="flex items-center justify-between">
                                  <span className="font-medium text-mz-ink">
                                    Checkpoint ({cfg.checkpoints.length}/10)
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
                                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border border-mz-border bg-mz-surface text-mz-accent hover:bg-mz-accent-soft/40 cursor-pointer"
                                    >
                                      <Plus className="w-3 h-3" aria-hidden="true" />
                                      Tambah
                                    </button>
                                  )}
                                </div>

                                <div className="flex flex-wrap items-center gap-2.5 bg-mz-tile border border-mz-border rounded-lg px-3 py-2">
                                  <label className="flex items-center gap-1.5 text-xs text-mz-ink cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={cfg.checkpointEnforce}
                                      onChange={(e) =>
                                        updateCfg({ checkpointEnforce: e.target.checked })
                                      }
                                    />
                                    Wajib lewati
                                  </label>
                                  <select
                                    value={cfg.checkpointOrder}
                                    onChange={(e) =>
                                      updateCfg({
                                        checkpointOrder: e.target.value as 'any' | 'strict',
                                      })
                                    }
                                    aria-label="Urutan checkpoint"
                                    className="utest-select px-2 py-1 text-xs border border-mz-border rounded-lg bg-mz-surface text-mz-ink"
                                  >
                                    <option value="any">Urutan Bebas</option>
                                    <option value="strict">Urutan Ketat</option>
                                  </select>
                                  <label className="flex items-center gap-1.5 text-xs text-mz-ink cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={cfg.showCheckpointsInBar}
                                      onChange={(e) =>
                                        updateCfg({ showCheckpointsInBar: e.target.checked })
                                      }
                                    />
                                    Tampil di Bar
                                  </label>
                                </div>

                                {cfg.checkpoints.map((cp, cpIdx) => (
                                  <div
                                    key={cp.id}
                                    className="space-y-1.5 border border-mz-border bg-mz-tile/60 rounded-lg p-2.5"
                                  >
                                    <div className="flex items-center gap-1.5">
                                      <input
                                        type="text"
                                        value={cp.label}
                                        onChange={(e) => {
                                          const next = [...cfg.checkpoints];
                                          next[cpIdx] = { ...cp, label: e.target.value };
                                          updateCfg({ checkpoints: next });
                                        }}
                                        placeholder="Label langkah"
                                        className="flex-1 min-w-0 px-2 py-1 text-xs bg-mz-surface text-mz-ink border border-mz-border rounded-md"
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
                                        className="utest-select px-2 py-1 text-xs border border-mz-border rounded-md bg-mz-surface text-mz-ink"
                                      >
                                        {CHECKPOINT_TYPE_LABELS.map((opt) => (
                                          <option key={opt.value} value={opt.value}>
                                            {opt.label}
                                          </option>
                                        ))}
                                      </select>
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
                                        className="p-1 text-mz-muted hover:text-rose-600 cursor-pointer"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                      </button>
                                    </div>
                                    <div className="flex items-center gap-1.5">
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
                                        className="flex-1 min-w-0 px-2 py-1 text-xs font-mono bg-mz-surface text-mz-ink border border-mz-border rounded-md"
                                      />
                                      <button
                                        type="button"
                                        onClick={() => startVisualPicker('checkpoint_target', cp.id)}
                                        className="p-1.5 rounded-md border border-mz-border bg-mz-surface text-mz-ink hover:bg-mz-tile cursor-pointer shrink-0"
                                        title="Pilih di Web"
                                        aria-label={`Pilih target checkpoint ${cp.label}`}
                                      >
                                        <Crosshair className="w-3 h-3" aria-hidden="true" />
                                      </button>
                                      <label className="inline-flex items-center gap-1 text-[11px] text-mz-muted cursor-pointer shrink-0">
                                        <input
                                          type="checkbox"
                                          checked={cp.required !== false}
                                          onChange={(e) => {
                                            const next = [...cfg.checkpoints];
                                            next[cpIdx] = { ...cp, required: e.target.checked };
                                            updateCfg({ checkpoints: next });
                                          }}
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
                                        className="p-0.5 text-mz-muted hover:text-mz-ink disabled:opacity-30 cursor-pointer"
                                        title="Geser naik"
                                        aria-label={`Geser checkpoint ${cp.label} naik`}
                                      >
                                        <ArrowUp className="w-3 h-3" aria-hidden="true" />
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
                                        className="p-0.5 text-mz-muted hover:text-mz-ink disabled:opacity-30 cursor-pointer"
                                        title="Geser turun"
                                        aria-label={`Geser checkpoint ${cp.label} turun`}
                                      >
                                        <ArrowDown className="w-3 h-3" aria-hidden="true" />
                                      </button>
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
                                        className="w-full px-2 py-1 text-xs border border-mz-border rounded-md bg-mz-surface text-mz-ink"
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
                                          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs ${
                                            issue.severity === 'error'
                                              ? 'bg-rose-50 border-rose-200 text-rose-700 dark:bg-rose-500/15 dark:border-rose-500/30 dark:text-rose-300'
                                              : 'bg-amber-50 border-amber-200 text-amber-800 dark:bg-amber-500/15 dark:border-amber-500/30 dark:text-amber-300'
                                          }`}
                                        >
                                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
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
                        <div>
                          <MazeToggleRow
                            title="Skor Kemudahan (SEQ 1–7)"
                            description="Tanyakan seberapa mudah task ini setelah selesai."
                            checked={missionDraft.postSeqEnabled}
                            onCheckedChange={(checked) =>
                              updateMissionField('postSeqEnabled', checked)
                            }
                          />
                          <MazeToggleRow
                            title="Feedback Teks Kendala"
                            description="Minta responden menuliskan kendala yang dialami."
                            checked={missionDraft.postTextEnabled}
                            onCheckedChange={(checked) =>
                              updateMissionField('postTextEnabled', checked)
                            }
                          />
                        </div>
                      </CollapsibleSection>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl border border-dashed border-mz-border-strong p-8 text-center space-y-3">
                    <p className="text-xs text-mz-muted">
                      Belum ada task pada studi ini.
                    </p>
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => addMissionMutation.mutate(undefined)}
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      Tambah Task Pertama
                    </Button>
                  </div>
                ))}
            </div>
          </section>

          {/* COLUMN 3: RIGHT INTERACTIVE STAGE */}
          <section
            aria-label="Preview dan Flow map"
            className="hidden lg:flex flex-col bg-mz-canvas h-full overflow-hidden"
          >
            <div className="px-4 h-12 bg-mz-surface border-b border-mz-border flex items-center gap-5 shrink-0">
              <button
                type="button"
                onClick={() => setStageTab('preview')}
                className={`h-full inline-flex items-center gap-1.5 text-xs font-medium border-b-2 transition-colors cursor-pointer ${
                  stageTab === 'preview'
                    ? 'border-mz-accent text-mz-accent font-semibold'
                    : 'border-transparent text-mz-muted hover:text-mz-ink'
                }`}
              >
                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Preview</span>
              </button>
              <button
                type="button"
                onClick={() => setStageTab('flow')}
                className={`h-full inline-flex items-center gap-1.5 text-xs font-medium border-b-2 transition-colors cursor-pointer ${
                  stageTab === 'flow'
                    ? 'border-mz-accent text-mz-accent font-semibold'
                    : 'border-transparent text-mz-muted hover:text-mz-ink'
                }`}
              >
                <GitBranch className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Flow map</span>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto">
              {stageTab === 'flow' ? (
                <StudyFlowMap
                  nodes={flowNodes}
                  emptyHint="Klik + Tambah Task di kiri untuk menambahkan skenario"
                />
              ) : (
                renderStagePreview()
              )}
            </div>
          </section>
        </main>
      )}

      {/* SECTION 3: SEBAR & PUBLIKASI */}
      {activeSection === 'share' &&
        (() => {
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

          return (
            <main id="main-content" className="max-w-3xl w-full mx-auto px-4 sm:px-6 py-7 pb-24 space-y-5">
              <SharePublishStepSection
                heading="Kesiapan Studi"
                subtitle={`${studyDraft.missions.length} task • ${
                  studyDraft.verifiedAt ? 'Tracker terverifikasi' : 'Tracker belum diverifikasi'
                }`}
                status={studyDraft.status}
                statusPending={statusMutation.isPending}
                shareUrl={studyDraft.shareUrl}
                studyTitle={studyDraft.title}
                missionCount={studyDraft.missions.length}
                waTargetLabel="usability"
                onPause={() => statusMutation.mutate('paused')}
                onOpenPreFlight={() => setPreFlightOpen(true)}
                onOpenShare={() => setShareOpen(true)}
                onToast={(msg) => toast(msg)}
                checks={[
                  {
                    label: `${studyDraft.missions.length} task tersedia & target terisi`,
                    ok: hasMissions && missionsValid && !hasMissionErrors,
                    required: true,
                    actionLabel: 'Perbaiki',
                    onAction: () => setStep(2),
                  },
                  {
                    label: 'Tracker terpasang & terverifikasi',
                    ok: Boolean(studyDraft.verifiedAt),
                    required: false,
                    actionLabel: 'Perbaiki',
                    onAction: () => setStep(1),
                  },
                ]}
              />
              <TaskPreFlight
                study={studyDraft}
                enabled
                onTestTask={(id) => void handleTestSingleMission(id)}
              />
            </main>
          );
        })()}

      <BuilderFooterAndDirtyBar
        step={step}
        onSelectStep={setStep}
        anyDirty={anyDirty}
        saving={isSaving}
        showShortcutHint
        hideStepNav
        onDiscard={handleDiscardAll}
        onSave={() => void handleSaveAll()}
      />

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
        onTestTask={(id) => void handleTestSingleMission(id)}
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
