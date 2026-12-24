import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  CopyPlus,
  Crosshair,
  Eye,
  Figma,
  GitBranch,
  HelpCircle,
  LayoutGrid,
  MoreHorizontal,
  MousePointerClick,
  Play,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import {
  DEFAULT_GUARDRAIL_CONFIG,
  analyzePrototypeFlow,
  countWords,
  detectStartSuccessConflict,
  findShortestScreenPath,
  normalizeGuardrailConfig,
  type MissionSuccessType,
  type ProfileFieldDef,
  type PrototypeConfig,
  type PrototypeHotspotDto,
  type PrototypeScreenDto,
  type PrototypeViewportPreset,
  type StudyStatus,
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
import { MissionBarPreview } from '../../components/MissionBarPreview.js';
import { PreFlightModal, PrototypeTaskPreFlight } from '../../components/PreFlightModal.js';
import { finalizePreviewTab, openPendingPreviewTab } from '../../utils/open-preview.js';
import { RichInstructionToolbar } from '../../components/RichInstructionToolbar.js';
import { ShareKitModal } from '../../components/ShareKitModal.js';
import { BuilderSkeleton } from '../../components/Skeletons.js';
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
  MazeRadioCard,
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
import { Button, DropdownMenu, ErrorState, Input, Select } from '../../components/ui/index.js';
import {
  PrototypeCanvasEditor,
  type CanvasPickMode,
} from './components/PrototypeCanvasEditor.js';
import { BrokenHotspotsModal } from './components/BrokenHotspotsModal.js';
import { PrototypeImportPanel } from './components/PrototypeImportPanel.js';
import { PrototypeLiveWalk } from './components/PrototypeLiveWalk.js';
import {
  PROTO_ONBOARDING_STORAGE_KEY,
  PrototypeOnboardingModal,
} from './components/PrototypeOnboardingModal.js';
import { QueuedScreenImage } from './components/QueuedScreenImage.js';

interface PrototypeStudyResponse {
  prototypeConfig: PrototypeConfig;
  screens: PrototypeScreenDto[];
  hotspots: PrototypeHotspotDto[];
}

export function PrototypeBuilderPage({ user }: { user: AuthUser }) {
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
  const [activeScreenId, setActiveScreenId] = useState<string | null>(null);
  const [pickMode, setPickMode] = useState<CanvasPickMode>(null);
  const [rightPanelTab, setRightPanelTab] = useState<'canvas' | 'live' | 'preview' | 'flow'>('canvas');
  const [mobileStageOpen, setMobileStageOpen] = useState(false);

  useEffect(() => {
    if (step === 3) {
      setActiveBlock('survey');
    }
  }, [step]);
  const [autoStartRecordSignal, setAutoStartRecordSignal] = useState(0);
  const [bulkFixOpen, setBulkFixOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [quickstartDismissed, setQuickstartDismissed] = useState(false);
  const [preFlightOpen, setPreFlightOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [confirmDeleteMissionOpen, setConfirmDeleteMissionOpen] = useState(false);
  const [deleteScreenTarget, setDeleteScreenTarget] = useState<PrototypeScreenDto | null>(null);
  const [deletingScreen, setDeletingScreen] = useState(false);
  const instructionRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    try {
      if (!localStorage.getItem(PROTO_ONBOARDING_STORAGE_KEY)) {
        setGuideOpen(true);
      }
    } catch {
      // Ignore storage access errors (private browsing / restricted context)
    }
  }, []);

  const [studyDraft, setStudyDraft] = useState<StudyDetail | null>(null);
  const [missionDraft, setMissionDraft] = useState<MissionItem | null>(null);
  const [questionsDraft, setQuestionsDraft] = useState<SurveyQuestionDraft[]>([]);
  const [studyDirty, setStudyDirty] = useState(false);
  const [missionDirty, setMissionDirty] = useState(false);
  const [questionsDirty, setQuestionsDirty] = useState(false);

  const studyQuery = useQuery({
    queryKey: ['study', studyId],
    queryFn: () => apiFetch<{ study: StudyDetail }>(`/api/studies/${studyId}`),
    enabled: Boolean(studyId),
  });

  const protoQuery = useQuery({
    queryKey: ['prototype-data', studyId],
    queryFn: () => apiFetch<PrototypeStudyResponse>(`/api/studies/${studyId}/prototype`),
    enabled: Boolean(studyId),
  });

  const allScreens = protoQuery.data?.screens ?? [];
  const screens = useMemo(
    () => allScreens.filter((s) => !s.screenKind || s.screenKind === 'screen'),
    [allScreens],
  );
  const hotspots = protoQuery.data?.hotspots ?? [];
  const prototypeConfig = protoQuery.data?.prototypeConfig ?? {
    viewportPreset: 'auto' as PrototypeViewportPreset,
    figmaFileKey: null,
    figmaFileName: null,
    lastSyncedAt: null,
  };

  const flowHealth = useMemo(() => {
    const startNodeSet = new Set(prototypeConfig.flowStartFigmaNodeIds ?? []);
    const flowStartScreenIds =
      startNodeSet.size > 0
        ? screens.filter((s) => s.figmaNodeId && startNodeSet.has(s.figmaNodeId)).map((s) => s.id)
        : [];
    return analyzePrototypeFlow(screens, hotspots, studyDraft?.missions ?? [], {
      flowStartScreenIds,
    });
  }, [screens, hotspots, studyDraft?.missions, prototypeConfig.flowStartFigmaNodeIds]);

  useEffect(() => {
    if (screens.length > 0 && (!activeScreenId || !screens.some((s) => s.id === activeScreenId))) {
      setActiveScreenId(screens[0].id);
    }
  }, [screens, activeScreenId]);

  useEffect(() => {
    if (!studyQuery.data?.study) return;
    if (!studyDirty) {
      setStudyDraft(studyQuery.data.study);
    }
    if (!questionsDirty) {
      setQuestionsDraft(
        studyQuery.data.study.surveyQuestions.map((q) => ({
          questionType: q.questionType,
          prompt: q.prompt,
          options: q.options,
          isRequired: q.isRequired,
        })),
      );
    }
    const missions = studyQuery.data.study.missions;
    if (missions.length > 0) {
      const targetId =
        selectedMissionId && missions.some((m) => m.id === selectedMissionId)
          ? selectedMissionId
          : missions[0].id;
      if (targetId !== selectedMissionId) setSelectedMissionId(targetId);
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
  }, [studyQuery.data, studyDirty, missionDirty, questionsDirty, selectedMissionId]);

  const refreshPrototype = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['prototype-data', studyId] }),
      queryClient.invalidateQueries({ queryKey: ['study', studyId] }),
    ]);

  const saveStudyMutation = useMutation({
    mutationFn: (draft: StudyDetail) =>
      apiFetch(`/api/studies/${studyId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          title: draft.title,
          description: draft.description,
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
    mutationFn: () => {
      const startScreenId = screens[0]?.id ?? '';
      if (!startScreenId) {
        throw new Error('Impor atau unggah minimal 1 screen terlebih dahulu.');
      }
      const targetScreenId = screens[1]?.id ?? startScreenId;
      return apiFetch<{ mission: MissionItem }>(`/api/studies/${studyId}/missions`, {
        method: 'POST',
        body: JSON.stringify({
          title: `Task ${(studyDraft?.missions.length ?? 0) + 1}`,
          contextText: '',
          instruction: 'Selesaikan alur pada prototype sesuai instruksi.',
          hintText: '',
          guardrailConfig: DEFAULT_GUARDRAIL_CONFIG,
          startUrl: startScreenId,
          successType: targetScreenId ? 'screen_reached' : 'manual',
          successValue: targetScreenId || '',
        }),
      });
    },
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
    onError: (err) => {
      toast(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Gagal menambahkan task',
        'error',
      );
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
    onError: (err) => {
      toast(err instanceof ApiError ? err.message : 'Gagal menduplikasi task', 'error');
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
    onError: (err) => {
      toast(err instanceof ApiError ? err.message : 'Gagal menghapus task', 'error');
    },
  });

  const reorderMissionsMutation = useMutation({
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
    onError: (err, vars, ctx) => {
      if (ctx?.prevStudy) {
        queryClient.setQueryData(['study', studyId], ctx.prevStudy);
      }
      setStudyDraft((prev) => (prev ? { ...prev, missions: vars.previousMissions } : prev));
      toast(err instanceof ApiError ? err.message : 'Gagal mengubah urutan task', 'error');
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['study', studyId] }),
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

  const anyDirty = studyDirty || missionDirty || questionsDirty;

  const handleSaveAll = async () => {
    if (studyDirty && studyDraft) await saveStudyMutation.mutateAsync(studyDraft);
    if (missionDirty && missionDraft) await saveMissionMutation.mutateAsync(missionDraft);
    if (questionsDirty) await saveQuestionsMutation.mutateAsync(questionsDraft);
  };

  const handleDiscardAll = () => {
    if (studyQuery.data?.study) {
      setStudyDraft(studyQuery.data.study);
      const found = studyQuery.data.study.missions.find((m) => m.id === selectedMissionId);
      if (found) {
        setMissionDraft({
          ...found,
          guardrailConfig: normalizeGuardrailConfig(found.guardrailConfig),
        });
      }
      setQuestionsDraft(
        studyQuery.data.study.surveyQuestions.map((q) => ({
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

  if (studyQuery.isError || protoQuery.isError) {
    return (
      <div className="min-h-dvh bg-ios-bg">
        <AppHeader
          user={user}
          breadcrumb={[{ label: 'Studi', to: '/studies' }, { label: 'Prototype Editor' }]}
        />
        <main id="main-content" className="max-w-xl mx-auto px-4 py-12">
          <ErrorState
            title="Gagal memuat editor prototype"
            message="Tidak dapat mengambil data studi atau screen prototype."
            onRetry={() => {
              void studyQuery.refetch();
              void protoQuery.refetch();
            }}
          />
        </main>
      </div>
    );
  }

  if (studyQuery.isLoading || !studyDraft) {
    return (
      <div className="min-h-dvh bg-ios-bg">
        <AppHeader
          user={user}
          breadcrumb={[{ label: 'Studi', to: '/studies' }, { label: 'Prototype Editor' }]}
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

  const handleOpenLiveWalk = (missionId: string) => {
    const target = studyDraft.missions.find((m) => m.id === missionId);
    if (!target) return;
    if (missionDirty && missionDraft) {
      saveMissionMutation.mutate(missionDraft);
    }
    setSelectedMissionId(target.id);
    setMissionDraft({
      ...target,
      guardrailConfig: normalizeGuardrailConfig(target.guardrailConfig),
    });
    setMissionDirty(false);
    if (screens.some((s) => s.id === target.startUrl)) {
      setActiveScreenId(target.startUrl);
    }
    setPreFlightOpen(false);
    setActiveBlock('mission');
    setStep(2);
    setRightPanelTab('live');
  };

  const handleTestSingleMission = async (missionId = missionDraft?.id) => {
    if (!missionId) return;
    if (screens.length === 0) {
      toast('Impor atau unggah minimal 1 screen terlebih dahulu', 'error');
      return;
    }
    const win = openPendingPreviewTab();
    try {
      if (studyDirty && studyDraft) await saveStudyMutation.mutateAsync(studyDraft);
      if (missionDirty && missionDraft) await saveMissionMutation.mutateAsync(missionDraft);
      const res = await apiFetch<{ directTargetUrl?: string; welcomePreviewUrl: string }>(
        `/api/studies/${studyId}/preview`,
        { method: 'POST', body: JSON.stringify({ missionId }) },
      );
      finalizePreviewTab(win, res.directTargetUrl || res.welcomePreviewUrl, {
        sameApp: true,
        onBlocked: () =>
          toast('Pop-up diblokir browser — link Uji Task disalin ke clipboard', 'error'),
      });
    } catch (err) {
      win?.close();
      toast(err instanceof ApiError ? err.message : 'Gagal membuka Uji Task', 'error');
    }
  };

  const screenNameById = new Map(screens.map((s) => [s.id, `${s.orderIndex}. ${s.name}`]));
  const hotspotById = new Map(hotspots.map((h) => [h.id, h]));

  const moveScreen = async (idx: number, dir: -1 | 1) => {
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= screens.length) return;
    await queryClient.cancelQueries({ queryKey: ['prototype-data', studyId] });
    const prevProto = queryClient.getQueryData<PrototypeStudyResponse>(['prototype-data', studyId]);
    const next = [...screens];
    [next[idx], next[targetIdx]] = [next[targetIdx], next[idx]];
    const reindexed = next.map((s, i) => ({ ...s, orderIndex: i + 1 }));
    if (prevProto) {
      queryClient.setQueryData<PrototypeStudyResponse>(['prototype-data', studyId], {
        ...prevProto,
        screens: reindexed,
      });
    }
    try {
      await apiFetch(`/api/studies/${studyId}/prototype/screens/reorder`, {
        method: 'PUT',
        body: JSON.stringify({ orderedIds: next.map((s) => s.id) }),
      });
      refreshPrototype();
    } catch (err) {
      if (prevProto) {
        queryClient.setQueryData(['prototype-data', studyId], prevProto);
      }
      toast(err instanceof ApiError ? err.message : 'Gagal mengurutkan screen', 'error');
    }
  };

  const moveMission = (idx: number, dir: -1 | 1) => {
    const previousMissions = studyDraft.missions;
    const list = [...studyDraft.missions];
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= list.length) return;
    [list[idx], list[targetIdx]] = [list[targetIdx], list[idx]];
    setStudyDraft({ ...studyDraft, missions: list });
    reorderMissionsMutation.mutate({
      orderedIds: list.map((m) => m.id),
      previousMissions,
    });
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

  const cfg = missionDraft
    ? normalizeGuardrailConfig(missionDraft.guardrailConfig)
    : DEFAULT_GUARDRAIL_CONFIG;

  const highlightedHotspotIds = missionDraft
    ? [
        ...(missionDraft.successType === 'hotspot_click' && missionDraft.successValue
          ? [missionDraft.successValue]
          : []),
        ...cfg.blockedSelectors,
        ...(cfg.visualHintSelector ? [cfg.visualHintSelector] : []),
      ]
    : [];

  const handleCanvasHotspotPick = (hs: PrototypeHotspotDto) => {
    if (!missionDraft || !pickMode) return;
    if (pickMode.type === 'target_hotspot') {
      setMissionDraft({
        ...missionDraft,
        successType: 'hotspot_click',
        successValue: hs.id,
      });
      setMissionDirty(true);
      toast(`Target hotspot dipilih: ${hs.label || 'Hotspot'}`);
    } else if (pickMode.type === 'guardrail_hotspot') {
      const nextBlocked = [...new Set([...cfg.blockedSelectors, hs.id])];
      updateMissionField('guardrailConfig', {
        ...cfg,
        strictGuardEnabled: true,
        strictGuardMode: 'block_list',
        blockedSelectors: nextBlocked,
      });
      toast(`Hotspot jebakan ditambahkan: ${hs.label || 'Hotspot'}`);
    } else if (pickMode.type === 'visual_hint') {
      updateMissionField('guardrailConfig', {
        ...cfg,
        visualHintEnabled: true,
        visualHintSelector: hs.id,
      });
      toast(`Sorotan petunjuk dipilih: ${hs.label || 'Hotspot'}`);
    }
    setPickMode(null);
  };

  const handleUpdateHotspot = async (
    hotspotId: string,
    patch: Partial<
      Pick<
        PrototypeHotspotDto,
        | 'label'
        | 'actionType'
        | 'targetScreenId'
        | 'transitionType'
        | 'overlayPosition'
        | 'xPct'
        | 'yPct'
        | 'wPct'
        | 'hPct'
      >
    >,
  ) => {
    await queryClient.cancelQueries({ queryKey: ['prototype-data', studyId] });
    const prevProto = queryClient.getQueryData<PrototypeStudyResponse>(['prototype-data', studyId]);
    if (prevProto) {
      queryClient.setQueryData<PrototypeStudyResponse>(['prototype-data', studyId], {
        ...prevProto,
        hotspots: prevProto.hotspots.map((h) => (h.id === hotspotId ? { ...h, ...patch } : h)),
      });
    }
    try {
      await apiFetch(`/api/studies/${studyId}/prototype/hotspots/${hotspotId}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      refreshPrototype();
    } catch (err) {
      if (prevProto) {
        queryClient.setQueryData(['prototype-data', studyId], prevProto);
      }
      toast(err instanceof ApiError ? err.message : 'Gagal memperbarui hotspot', 'error');
    }
  };

  const handleDeleteHotspot = async (hotspotId: string) => {
    await queryClient.cancelQueries({ queryKey: ['prototype-data', studyId] });
    const prevProto = queryClient.getQueryData<PrototypeStudyResponse>(['prototype-data', studyId]);
    if (prevProto) {
      queryClient.setQueryData<PrototypeStudyResponse>(['prototype-data', studyId], {
        ...prevProto,
        hotspots: prevProto.hotspots.filter((h) => h.id !== hotspotId),
      });
    }
    try {
      await apiFetch(`/api/studies/${studyId}/prototype/hotspots/${hotspotId}`, {
        method: 'DELETE',
      });
      refreshPrototype();
      toast('Hotspot dihapus');
    } catch (err) {
      if (prevProto) {
        queryClient.setQueryData(['prototype-data', studyId], prevProto);
      }
      toast(err instanceof ApiError ? err.message : 'Gagal menghapus hotspot', 'error');
    }
  };

  const isSaving =
    saveStudyMutation.isPending ||
    saveMissionMutation.isPending ||
    saveQuestionsMutation.isPending;

  const activeSection: 'setup' | 'build' | 'share' =
    step === 1 ? 'setup' : step === 4 ? 'share' : 'build';

  const screenById = new Map(screens.map((s) => [s.id, s]));

  const getMissionErrorCount = (m: MissionItem): number => {
    let errors = 0;
    if (screens.length === 0 || !m.startUrl || !screenById.has(m.startUrl)) errors += 1;
    if (m.successType === 'screen_reached') {
      if (!m.successValue || !screenById.has(m.successValue)) errors += 1;
      else if (m.startUrl === m.successValue) errors += 1;
    } else if (m.successType === 'hotspot_click') {
      if (!m.successValue || !hotspotById.has(m.successValue)) errors += 1;
    }
    return errors;
  };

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
    if (screens.some((s) => s.id === m.startUrl)) {
      setActiveScreenId(m.startUrl);
    }
    if (step !== 2) setStep(2);
  };

  const handlePreviewPrototypeStudy = async () => {
    if (studyDraft.missions.length === 0) {
      toast('Tambahkan minimal 1 task sebelum membuka Preview', 'error');
      return;
    }
    if (screens.length === 0) {
      toast('Impor atau unggah minimal 1 screen terlebih dahulu', 'error');
      return;
    }
    const win = openPendingPreviewTab();
    try {
      if (anyDirty) await handleSaveAll();
      const res = await apiFetch<{ welcomePreviewUrl: string }>(
        `/api/studies/${studyId}/preview`,
        { method: 'POST' },
      );
      finalizePreviewTab(win, res.welcomePreviewUrl, {
        sameApp: true,
        onBlocked: () =>
          toast('Pop-up diblokir browser — link Preview disalin ke clipboard', 'error'),
      });
    } catch (err) {
      win?.close();
      toast(
        err instanceof ApiError ? err.message : 'Gagal memulai Mode Preview',
        'error',
      );
    }
  };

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
      const errCount = getMissionErrorCount(candidate);
      const goalSummary =
        candidate.successType === 'manual'
          ? 'Manual'
          : candidate.successValue
            ? '1 Goal'
            : 'Belum ada goal';
      return {
        id: m.id,
        orderLabel: String(idx + 2),
        title: candidate.title || `Task ${idx + 1}`,
        subtitle: `Figma Prototype · ${goalSummary}`,
        icon: 'prototype_task' as const,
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

  const lastSyncedLabel = prototypeConfig.lastSyncedAt
    ? new Date(prototypeConfig.lastSyncedAt).toLocaleString('id-ID', {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      })
    : null;

  const startScreenObj = missionDraft ? screenById.get(missionDraft.startUrl) : undefined;

  const renderPrototypeStageContent = () => {
    if (rightPanelTab === 'flow') {
      return (
        <StudyFlowMap
          nodes={flowNodes}
          emptyHint="Tambahkan task atau impor screen Figma di tab Setup"
        />
      );
    }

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

    if (screens.length === 0) {
      return (
        <div className="h-full min-h-[380px] flex flex-col items-center justify-center p-8 text-center space-y-4">
          <div className="inline-flex items-center gap-2.5">
            <span className="w-11 h-11 rounded-xl bg-[#111827] text-white flex items-center justify-center shadow-xs">
              <Figma className="w-5 h-5" aria-hidden="true" />
            </span>
            <RefreshCw className="w-4 h-4 text-mz-muted" aria-hidden="true" />
            <span className="w-11 h-11 rounded-xl bg-mz-accent text-white flex items-center justify-center shadow-xs">
              <LayoutGrid className="w-5 h-5" aria-hidden="true" />
            </span>
          </div>
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-mz-ink">Belum ada screen prototype</h3>
            <p className="text-xs text-mz-muted max-w-xs">
              Impor tautan Figma atau unggah screen terlebih dahulu untuk membuat misi uji coba.
            </p>
          </div>
          <Button variant="primary" size="md" onClick={() => setStep(1)}>
            <Plus className="w-4 h-4" aria-hidden="true" />
            Impor Prototype
          </Button>
        </div>
      );
    }

    if (rightPanelTab === 'canvas') {
      return (
        <div className="p-4">
          <PrototypeCanvasEditor
            screens={screens}
            hotspots={hotspots}
            activeScreenId={activeScreenId}
            onSelectScreen={setActiveScreenId}
            pickMode={pickMode}
            onPickHotspot={handleCanvasHotspotPick}
            onCancelPick={() => setPickMode(null)}
            highlightedHotspotIds={highlightedHotspotIds}
            flowHealth={flowHealth}
            onOpenBulkFix={() => setBulkFixOpen(true)}
            onCreateHotspot={async (input) => {
              await queryClient.cancelQueries({ queryKey: ['prototype-data', studyId] });
              const prevProto = queryClient.getQueryData<PrototypeStudyResponse>([
                'prototype-data',
                studyId,
              ]);
              const tempId = `temp-${Date.now()}`;
              if (prevProto) {
                queryClient.setQueryData<PrototypeStudyResponse>(
                  ['prototype-data', studyId],
                  {
                    ...prevProto,
                    hotspots: [
                      ...prevProto.hotspots,
                      {
                        id: tempId,
                        studyId,
                        screenId: input.screenId,
                        figmaNodeId: '',
                        label: input.label ?? '',
                        xPct: input.xPct,
                        yPct: input.yPct,
                        wPct: input.wPct,
                        hPct: input.hPct,
                        zIndex: prevProto.hotspots.length,
                        triggerType: 'on_click',
                        triggerConfig: {},
                        actionType: input.actionType ?? 'navigate',
                        actionPayload: {},
                        targetScreenId: input.targetScreenId ?? null,
                        transitionType: 'instant',
                        overlayPosition: 'center',
                      },
                    ],
                  },
                );
              }
              try {
                const res = await apiFetch<{ hotspot: PrototypeHotspotDto }>(
                  `/api/studies/${studyId}/prototype/hotspots`,
                  {
                    method: 'POST',
                    body: JSON.stringify(input),
                  },
                );
                queryClient.setQueryData<PrototypeStudyResponse>(
                  ['prototype-data', studyId],
                  (cur) =>
                    cur
                      ? {
                          ...cur,
                          hotspots: cur.hotspots.map((h) =>
                            h.id === tempId ? res.hotspot : h,
                          ),
                        }
                      : cur,
                );
                refreshPrototype();
                toast('Hotspot ditambahkan');
              } catch (err) {
                if (prevProto) {
                  queryClient.setQueryData(['prototype-data', studyId], prevProto);
                }
                toast(
                  err instanceof ApiError ? err.message : 'Gagal menambahkan hotspot',
                  'error',
                );
              }
            }}
            onUpdateHotspot={handleUpdateHotspot}
            onDeleteHotspot={handleDeleteHotspot}
          />
        </div>
      );
    }

    if (rightPanelTab === 'live') {
      return (
        <div className="p-4">
          <PrototypeLiveWalk
            screens={screens}
            allScreens={allScreens}
            hotspots={hotspots}
            initialVariables={prototypeConfig.initialVariables}
            variableModes={prototypeConfig.variableModes}
            activeScreenId={activeScreenId}
            missionStartScreenId={missionDraft?.startUrl ?? ''}
            missionSuccessType={missionDraft?.successType ?? 'screen_reached'}
            missionSuccessValue={missionDraft?.successValue ?? ''}
            autoStartSignal={autoStartRecordSignal}
            onSelectScreen={setActiveScreenId}
            onSetStartScreen={(screenId) => {
              if (!missionDraft) return;
              updateMissionField('startUrl', screenId);
              toast('Screen Mulai diperbarui');
            }}
            onSetGoalScreen={(screenId) => {
              if (!missionDraft) return;
              setMissionDraft({
                ...missionDraft,
                successType: 'screen_reached',
                successValue: screenId,
              });
              setMissionDirty(true);
              toast('Screen Tujuan diperbarui');
            }}
            onSetGoalHotspot={(hs) => {
              if (!missionDraft) return;
              setMissionDraft({
                ...missionDraft,
                successType: 'hotspot_click',
                successValue: hs.id,
              });
              setMissionDirty(true);
              toast(`Target hotspot diset: ${hs.label || 'Hotspot'}`);
            }}
            onApplyRecordedPath={({
              startScreenId,
              goalScreenId,
              allowedScreenIds,
              checkpoints,
            }) => {
              if (!missionDraft) return;
              setMissionDraft({
                ...missionDraft,
                startUrl: startScreenId,
                successType: 'screen_reached',
                successValue: goalScreenId,
                guardrailConfig: {
                  ...cfg,
                  offPathGuardEnabled: true,
                  allowedUrlPatterns: allowedScreenIds,
                  checkpoints,
                  checkpointEnforce: checkpoints.length > 0,
                  showCheckpointsInBar: checkpoints.length > 0,
                },
              });
              setMissionDirty(true);
              toast(`Alur + ${checkpoints.length} langkah diterapkan!`);
            }}
          />
        </div>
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
            startUrl={screenNameById.get(missionDraft.startUrl) ?? 'Screen 1'}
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

    return null;
  };

  return (
    <div className="mz-workspace min-h-dvh bg-mz-canvas text-mz-ink flex flex-col">
      <StudyWorkspaceHeader
        user={user}
        studyId={studyId}
        studyTitle={studyDraft.title}
        targetBadge="Figma"
        activeSection={activeSection}
        saveState={isSaving ? 'saving' : anyDirty ? 'dirty' : 'saved'}
        onQuickSave={() => void handleSaveAll()}
        onSelectEditSection={(section) => {
          if (section === 'setup') setStep(1);
          else if (section === 'share') setStep(4);
          else setStep(2);
        }}
        extraUtility={
          <button
            type="button"
            onClick={() => setGuideOpen(true)}
            aria-label="Buka panduan studi prototype"
            title="Panduan Prototype"
            className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-mz-border bg-mz-surface text-mz-muted hover:text-mz-ink hover:bg-mz-tile transition-colors cursor-pointer"
          >
            <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        }
        rightActions={
          <>
            {screens.length > 0 && (
              <button
                type="button"
                onClick={() => setStep(1)}
                title={
                  prototypeConfig.figmaFileName
                    ? `Terhubung: ${prototypeConfig.figmaFileName} (${screens.length} screen)`
                    : `${screens.length} screen prototype`
                }
                className="hidden xl:inline-flex items-center justify-center w-8 h-8 rounded-lg bg-[#111827] text-white hover:opacity-90 cursor-pointer"
              >
                <Figma className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
            <Button variant="secondary" size="sm" onClick={() => void handlePreviewPrototypeStudy()}>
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

      {/* SECTION 1: SETUP & SCREEN */}
      {activeSection === 'setup' && (
        <main id="main-content" className="max-w-4xl w-full mx-auto px-4 sm:px-6 py-7 pb-24 space-y-5">
          <StudyOverviewMetadataCard
            studyDraft={studyDraft}
            user={user}
            extraRequirementLabel={`${screens.length} screen · ${hotspots.length} hotspot`}
          />

          {!quickstartDismissed && (screens.length === 0 || studyDraft.missions.length === 0) && (
            <div className="bg-mz-surface border border-mz-border rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-2 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-mz-ink">Mulai Cepat</span>
                  <span className="text-[11px] font-medium text-mz-muted tabular-nums">
                    {(screens.length > 0 ? 1 : 0) +
                      (studyDraft.missions.length > 0 ? 1 : 0) +
                      (studyDraft.status === 'active' ? 1 : 0)}
                    /3
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
                  <span
                    className={`inline-flex items-center gap-1.5 ${
                      screens.length > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-mz-ink'
                    }`}
                  >
                    <CheckCircle2
                      className={`w-3.5 h-3.5 shrink-0 ${
                        screens.length > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-mz-muted'
                      }`}
                      aria-hidden="true"
                    />
                    1. Impor screen Figma
                  </span>
                  <button
                    type="button"
                    onClick={() => setStep(2)}
                    className={`inline-flex items-center gap-1.5 cursor-pointer hover:underline ${
                      studyDraft.missions.length > 0
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-mz-ink'
                    }`}
                  >
                    <CheckCircle2
                      className={`w-3.5 h-3.5 shrink-0 ${
                        studyDraft.missions.length > 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-mz-muted'
                      }`}
                      aria-hidden="true"
                    />
                    2. Buat minimal 1 Task
                  </button>
                  <button
                    type="button"
                    onClick={() => setStep(4)}
                    className={`inline-flex items-center gap-1.5 cursor-pointer hover:underline ${
                      studyDraft.status === 'active'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-mz-muted'
                    }`}
                  >
                    <CheckCircle2
                      className={`w-3.5 h-3.5 shrink-0 ${
                        studyDraft.status === 'active'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-mz-muted'
                      }`}
                      aria-hidden="true"
                    />
                    3. Coba Preview & Publish
                  </button>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <Button variant="secondary" size="sm" onClick={() => setGuideOpen(true)}>
                  <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
                  Panduan
                </Button>
                <button
                  type="button"
                  onClick={() => setQuickstartDismissed(true)}
                  aria-label="Tutup Mulai Cepat"
                  title="Tutup"
                  className="p-1.5 rounded-lg text-mz-muted hover:text-mz-ink hover:bg-mz-tile cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          <div className="bg-mz-surface border border-mz-border rounded-xl p-5 space-y-4">
            <h2 className="text-sm font-semibold text-mz-ink">Konfigurasi Dasar</h2>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div className="sm:col-span-2">
                <label
                  htmlFor="proto-study-title"
                  className="block text-xs font-medium text-mz-ink mb-1.5"
                >
                  Judul Studi
                </label>
                <Input
                  id="proto-study-title"
                  type="text"
                  value={studyDraft.title}
                  onChange={(e) => updateStudyField('title', e.target.value)}
                />
              </div>
              <div>
                <label
                  htmlFor="proto-viewport-preset"
                  className="block text-xs font-medium text-mz-ink mb-1.5"
                >
                  Preset Layar
                </label>
                <Select
                  id="proto-viewport-preset"
                  controlSize="md"
                  className="w-full"
                  value={prototypeConfig.viewportPreset}
                  onChange={async (e) => {
                    const nextPreset = e.target.value as PrototypeViewportPreset;
                    await queryClient.cancelQueries({ queryKey: ['prototype-data', studyId] });
                    const prevProto = queryClient.getQueryData<PrototypeStudyResponse>([
                      'prototype-data',
                      studyId,
                    ]);
                    if (prevProto) {
                      queryClient.setQueryData<PrototypeStudyResponse>(
                        ['prototype-data', studyId],
                        {
                          ...prevProto,
                          prototypeConfig: {
                            ...prevProto.prototypeConfig,
                            viewportPreset: nextPreset,
                          },
                        },
                      );
                    }
                    try {
                      await apiFetch(`/api/studies/${studyId}/prototype/config`, {
                        method: 'PATCH',
                        body: JSON.stringify({ viewportPreset: nextPreset }),
                      });
                      refreshPrototype();
                      toast('Preset layar diperbarui');
                    } catch (err) {
                      if (prevProto) {
                        queryClient.setQueryData(['prototype-data', studyId], prevProto);
                      }
                      toast(
                        err instanceof ApiError ? err.message : 'Gagal memperbarui preset layar',
                        'error',
                      );
                    }
                  }}
                >
                  <option value="auto">Otomatis</option>
                  <option value="mobile">Mobile</option>
                  <option value="desktop">Desktop</option>
                </Select>
              </div>
              <div>
                <label
                  htmlFor="proto-study-max"
                  className="block text-xs font-medium text-mz-ink mb-1.5"
                >
                  Batas Responden
                </label>
                <Input
                  id="proto-study-max"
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

          <PrototypeImportPanel
            studyId={studyId}
            existingTaskCount={studyDraft.missions.length}
            lastDiagnostics={prototypeConfig.lastImportDiagnostics ?? []}
            onImported={refreshPrototype}
          />

          {/* Screen Gallery */}
          {screens.length > 0 && (
            <div className="bg-mz-surface border border-mz-border rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-mz-ink">
                  Daftar Screen ({screens.length})
                </h3>
                <span className="text-xs text-mz-muted tabular-nums">
                  {hotspots.length} hotspot terdeteksi
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {screens.map((scr, idx) => (
                  <div
                    key={scr.id}
                    className="border border-mz-border rounded-xl p-2.5 flex items-start gap-3 bg-mz-tile/60"
                  >
                    <QueuedScreenImage
                      src={scr.imageUrl}
                      alt={scr.name}
                      className="w-14 h-20 rounded-lg border border-mz-border bg-mz-surface shrink-0"
                    />
                    <div className="flex-1 min-w-0 space-y-1.5">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-semibold text-mz-ink truncate tabular-nums">
                          {scr.orderIndex}. {scr.name}
                        </span>
                      </div>
                      <div className="text-[11px] text-mz-muted tabular-nums">
                        {scr.width}×{scr.height} •{' '}
                        {hotspots.filter((h) => h.screenId === scr.id).length} hotspot
                      </div>
                      <div className="flex items-center gap-1 pt-0.5">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => void moveScreen(idx, -1)}
                          className="p-1 rounded-lg border border-mz-border bg-mz-surface text-mz-muted hover:text-mz-ink disabled:opacity-30 cursor-pointer"
                          title="Geser naik"
                          aria-label={`Geser ${scr.name} naik`}
                        >
                          <ArrowUp className="w-3 h-3" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === screens.length - 1}
                          onClick={() => void moveScreen(idx, 1)}
                          className="p-1 rounded-lg border border-mz-border bg-mz-surface text-mz-muted hover:text-mz-ink disabled:opacity-30 cursor-pointer"
                          title="Geser turun"
                          aria-label={`Geser ${scr.name} turun`}
                        >
                          <ArrowDown className="w-3 h-3" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const nextScroll = scr.scrollDirection === 'vertical' ? 'none' : 'vertical';
                            await queryClient.cancelQueries({ queryKey: ['prototype-data', studyId] });
                            const prevProto = queryClient.getQueryData<PrototypeStudyResponse>([
                              'prototype-data',
                              studyId,
                            ]);
                            if (prevProto) {
                              queryClient.setQueryData<PrototypeStudyResponse>(
                                ['prototype-data', studyId],
                                {
                                  ...prevProto,
                                  screens: prevProto.screens.map((s) =>
                                    s.id === scr.id ? { ...s, scrollDirection: nextScroll } : s,
                                  ),
                                },
                              );
                            }
                            try {
                              await apiFetch(`/api/studies/${studyId}/prototype/screens/${scr.id}`, {
                                method: 'PATCH',
                                body: JSON.stringify({ scrollDirection: nextScroll }),
                              });
                              refreshPrototype();
                            } catch (err) {
                              if (prevProto) {
                                queryClient.setQueryData(['prototype-data', studyId], prevProto);
                              }
                              toast(
                                err instanceof ApiError ? err.message : 'Gagal mengubah mode scroll',
                                'error',
                              );
                            }
                          }}
                          className={`px-2 py-0.5 text-[11px] rounded-lg border cursor-pointer ${
                            scr.scrollDirection === 'vertical'
                              ? 'bg-mz-accent text-white border-mz-accent'
                              : 'bg-mz-surface text-mz-muted border-mz-border'
                          }`}
                        >
                          Scroll
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteScreenTarget(scr)}
                          className="ml-auto p-1 rounded-lg border border-mz-border bg-mz-surface text-mz-muted hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                          aria-label={`Hapus screen ${scr.name}`}
                        >
                          <Trash2 className="w-3 h-3" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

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
          className="flex-1 lg:h-[calc(100dvh-56px)] lg:overflow-hidden grid grid-cols-1 lg:grid-cols-[288px_minmax(380px,450px)_1fr] bg-mz-surface"
        >
          {/* COLUMN 1: LEFT BLOCK RAIL */}
          <aside
            aria-label="Alur block studi prototype"
            className="border-b lg:border-b-0 lg:border-r border-mz-border bg-mz-surface flex flex-col lg:h-full lg:overflow-hidden"
          >
            <div className="px-3 py-2.5 border-b border-mz-border flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-mz-border bg-mz-surface hover:bg-mz-tile text-xs font-medium text-mz-ink transition-colors cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-mz-muted" aria-hidden="true" />
                <span>Pengaturan & Screen</span>
              </button>
              <button
                type="button"
                onClick={() => setStep(1)}
                className={`ml-auto inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-medium tabular-nums cursor-pointer ${
                  screens.length > 0
                    ? 'border-mz-border bg-mz-tile text-mz-ink'
                    : 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300'
                }`}
              >
                {screens.length > 0 ? `${screens.length} scr` : 'Impor'}
              </button>
            </div>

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
                const errCount = getMissionErrorCount(candidate);
                const goalLabel =
                  candidate.successType === 'manual'
                    ? 'Manual'
                    : candidate.successValue
                      ? '1 Goal'
                      : 'Belum ada goal';

                return (
                  <MazeBlockCard
                    key={m.id}
                    icon="prototype_task"
                    title={candidate.title || `Task ${idx + 1}`}
                    subtitle={`${idx + 2}. Figma Prototype · ${goalLabel}`}
                    active={isSelected}
                    errorCount={errCount}
                    onClick={() => selectMissionBlock(m)}
                    actions={
                      isSelected && studyDraft.missions.length > 1 ? (
                        <div className="flex flex-col gap-0.5">
                          <button
                            type="button"
                            onClick={() => moveMission(idx, -1)}
                            disabled={idx === 0}
                            className="p-0.5 rounded text-mz-muted hover:text-mz-ink hover:bg-mz-surface/80 disabled:opacity-25 cursor-pointer"
                            aria-label="Geser task naik"
                          >
                            <ArrowUp className="w-3 h-3" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveMission(idx, 1)}
                            disabled={idx === studyDraft.missions.length - 1}
                            className="p-0.5 rounded text-mz-muted hover:text-mz-ink hover:bg-mz-surface/80 disabled:opacity-25 cursor-pointer"
                            aria-label="Geser task turun"
                          >
                            <ArrowDown className="w-3 h-3" aria-hidden="true" />
                          </button>
                        </div>
                      ) : undefined
                    }
                  />
                );
              })}

              <button
                type="button"
                disabled={addMissionMutation.isPending}
                onClick={async () => {
                  if (screens.length === 0) {
                    toast('Impor atau unggah minimal 1 screen terlebih dahulu', 'error');
                    setStep(1);
                    return;
                  }
                  if (missionDirty && missionDraft) {
                    await saveMissionMutation.mutateAsync(missionDraft);
                  }
                  addMissionMutation.mutate();
                }}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl border border-mz-border bg-mz-surface hover:border-mz-accent/60 hover:bg-mz-accent-soft/40 text-xs font-semibold text-mz-accent transition-colors cursor-pointer disabled:opacity-50 utest-pressable"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{addMissionMutation.isPending ? 'Menambahkan...' : 'Tambah Task'}</span>
              </button>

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
            aria-label="Inspector konfigurasi block prototype"
            className="border-b lg:border-b-0 lg:border-r border-mz-border bg-mz-surface flex flex-col lg:h-full lg:overflow-hidden"
          >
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
                          ? `Figma Prototype · Task ${missionDraft.orderIndex}`
                          : 'Figma Prototype'}
                </h2>
                <TooltipIcon
                  text={
                    activeBlock === 'mission'
                      ? 'Atur skenario, screen mulai, kriteria sukses, dan guardrail untuk task prototype ini.'
                      : 'Konfigurasi konten block pada alur studi.'
                  }
                />
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setMobileStageOpen((v) => !v)}
                  className="lg:hidden inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border border-mz-border bg-mz-surface text-mz-ink cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                  {mobileStageOpen ? 'Tutup' : 'Kanvas'}
                </button>

                {activeBlock === 'mission' && missionDraft && (
                  <>
                    <Button
                      variant="secondary"
                      size="xs"
                      onClick={() => void handleTestSingleMission(missionDraft.id)}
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
                          id: 'duplicate-proto-task',
                          label: 'Duplikat Task',
                          icon: CopyPlus,
                          onSelect: async () => {
                            if (missionDirty && missionDraft) {
                              await saveMissionMutation.mutateAsync(missionDraft);
                            }
                            duplicateMissionMutation.mutate(missionDraft.id);
                          },
                        },
                        {
                          id: 'delete-proto-task',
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

            {mobileStageOpen && (
              <div className="lg:hidden border-b border-mz-border bg-mz-canvas">
                <div className="px-4 h-10 bg-mz-surface border-b border-mz-border flex items-center gap-4 overflow-x-auto">
                  {(
                    [
                      { id: 'canvas', label: 'Kanvas', Icon: LayoutGrid },
                      { id: 'live', label: 'Uji Live', Icon: Play },
                      { id: 'preview', label: 'Preview', Icon: Eye },
                      { id: 'flow', label: 'Flow map', Icon: GitBranch },
                    ] as const
                  ).map(({ id, label, Icon }) => {
                    const active = rightPanelTab === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setRightPanelTab(id)}
                        className={`h-full inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap border-b-2 cursor-pointer ${
                          active
                            ? 'border-mz-accent text-mz-accent font-semibold'
                            : 'border-transparent text-mz-muted'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </div>
                {renderPrototypeStageContent()}
              </div>
            )}

            <div className="flex-1 overflow-y-auto px-5 py-4 pb-24 space-y-5">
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
                    {/* Group 1: Scenario */}
                    <div className="space-y-3.5">
                      <div>
                        <label className="block text-xs font-medium text-mz-ink mb-1.5">
                          Judul Task
                        </label>
                        <input
                          type="text"
                          value={missionDraft.title}
                          onChange={(e) => updateMissionField('title', e.target.value)}
                          placeholder="Selesaikan pemesanan"
                          className="w-full px-3 py-2 text-sm bg-mz-surface border border-mz-border text-mz-ink rounded-lg focus:outline-none focus:border-mz-accent"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-mz-ink mb-1.5">
                          Konteks Awal
                          <TooltipIcon text="Cerita situasi awal bagi responden. Terbuka default di Mission Bar." />
                        </label>
                        <textarea
                          rows={2}
                          value={missionDraft.contextText}
                          onChange={(e) => updateMissionField('contextText', e.target.value)}
                          placeholder="Ceritakan situasi awal responden sebelum menjalankan tugas..."
                          className="w-full px-3 py-2 text-sm bg-mz-surface border border-mz-border text-mz-ink rounded-lg focus:outline-none focus:border-mz-accent"
                        />
                      </div>

                      <div>
                        {(() => {
                          const words = countWords(missionDraft.instruction);
                          return (
                            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                              <label className="block text-xs font-medium text-mz-ink">
                                Instruksi Tugas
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
                                        ? 'text-amber-600 dark:text-amber-400 font-medium'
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
                          rows={2}
                          value={missionDraft.instruction}
                          onChange={(e) => updateMissionField('instruction', e.target.value)}
                          placeholder="Berikan instruksi singkat untuk menyelesaikan task..."
                          className="w-full px-3 py-2 text-sm bg-mz-surface border border-mz-border text-mz-ink rounded-lg focus:outline-none focus:border-mz-accent"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-mz-ink mb-1.5">
                          Petunjuk (Opsional)
                        </label>
                        <input
                          type="text"
                          value={missionDraft.hintText}
                          onChange={(e) => updateMissionField('hintText', e.target.value)}
                          placeholder="Petunjuk singkat jika responden kesulitan..."
                          className="w-full px-3 py-2 text-sm bg-mz-surface border border-mz-border text-mz-ink rounded-lg focus:outline-none focus:border-mz-accent"
                        />
                      </div>
                    </div>

                    {/* Group 2: Start Screen & Maze Radio Success Criteria */}
                    <div className="pt-4 border-t border-mz-border space-y-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-mz-muted">
                          Screen & Kriteria Sukses
                        </h3>
                        <button
                          type="button"
                          disabled={screens.length === 0}
                          onClick={() => {
                            setRightPanelTab('live');
                            setAutoStartRecordSignal((n) => n + 1);
                          }}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-mz-accent/40 bg-mz-accent-soft/60 text-mz-accent hover:bg-mz-accent-soft cursor-pointer disabled:opacity-50 utest-pressable"
                        >
                          <span aria-hidden="true" className="w-2 h-2 rounded-full bg-rose-500" />
                          Rekam Alur
                        </button>
                      </div>

                      {/* Start Screen Card (Maze 15.png style) */}
                      <div className="space-y-1.5">
                        <label className="block text-xs font-medium text-mz-ink">
                          Screen Mulai <span className="text-rose-500">*</span>
                        </label>
                        {screens.length === 0 ? (
                          <button
                            type="button"
                            onClick={() => setStep(1)}
                            className="w-full py-2.5 px-3 rounded-xl border border-mz-border bg-mz-surface hover:border-mz-accent/60 hover:bg-mz-accent-soft/30 text-xs font-semibold text-mz-accent flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                            Impor Prototype Figma
                          </button>
                        ) : (
                          <div className="rounded-xl border border-mz-border bg-mz-surface p-2.5 flex items-center gap-3">
                            {startScreenObj && (
                              <QueuedScreenImage
                                src={startScreenObj.imageUrl}
                                alt={startScreenObj.name}
                                className="w-10 h-12 rounded-lg border border-mz-border bg-mz-tile shrink-0"
                              />
                            )}
                            <select
                              aria-label="Screen Mulai"
                              value={missionDraft.startUrl}
                              onChange={(e) => {
                                updateMissionField('startUrl', e.target.value);
                                setActiveScreenId(e.target.value);
                              }}
                              className="utest-select flex-1 min-w-0 px-2.5 py-2 text-xs border border-mz-border rounded-lg bg-mz-surface text-mz-ink"
                            >
                              {screens.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.orderIndex}. {s.name}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}
                      </div>

                      {/* Success Criteria Radio Cards (Maze 13.png style) */}
                      <div role="radiogroup" aria-label="Kriteria sukses" className="space-y-2">
                        <div className="text-xs font-medium text-mz-ink">Kriteria Sukses</div>

                        <MazeRadioCard
                          selected={missionDraft.successType === 'screen_reached'}
                          icon={Target}
                          title="Sampai di Screen Tujuan"
                          description="Task selesai otomatis saat responden mencapai screen target."
                          onSelect={() => {
                            updateMissionField('successType', 'screen_reached');
                            if (!screens.some((s) => s.id === missionDraft.successValue)) {
                              updateMissionField('successValue', screens[1]?.id ?? screens[0]?.id ?? '');
                            }
                          }}
                        >
                          <div className="space-y-2 pt-1">
                            <select
                              aria-label="Screen Tujuan"
                              value={missionDraft.successValue}
                              onChange={(e) => updateMissionField('successValue', e.target.value)}
                              className="utest-select w-full px-3 py-2 text-xs border border-mz-border rounded-lg bg-mz-surface text-mz-ink"
                            >
                              <option value="">Pilih screen tujuan...</option>
                              {screens.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.orderIndex}. {s.name}
                                </option>
                              ))}
                            </select>
                            {!missionDraft.successValue && (
                              <div className="flex items-center gap-1.5 text-[11px] text-rose-600 dark:text-rose-400 font-medium">
                                <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                <span>Task memerlukan screen tujuan (goal).</span>
                              </div>
                            )}
                          </div>
                        </MazeRadioCard>

                        <MazeRadioCard
                          selected={missionDraft.successType === 'hotspot_click'}
                          icon={MousePointerClick}
                          title="Klik Hotspot Tertentu"
                          description="Task selesai saat hotspot spesifik di klik pada kanvas."
                          onSelect={() => updateMissionField('successType', 'hotspot_click')}
                        >
                          <div className="flex items-center gap-2 pt-1">
                            <div className="flex-1 min-w-0 px-2.5 py-2 text-xs border border-mz-border rounded-lg bg-mz-tile text-mz-ink truncate">
                              {hotspotById.get(missionDraft.successValue)
                                ? `${hotspotById.get(missionDraft.successValue)!.label || 'Hotspot'} (${screenNameById.get(hotspotById.get(missionDraft.successValue)!.screenId) ?? ''})`
                                : 'Belum dipilih — klik Pilih di Kanvas'}
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setRightPanelTab('canvas');
                                setPickMode({ type: 'target_hotspot' });
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium rounded-lg border border-mz-border bg-mz-surface text-mz-accent hover:bg-mz-accent-soft/40 cursor-pointer shrink-0"
                            >
                              <Crosshair className="w-3.5 h-3.5" aria-hidden="true" />
                              Pilih
                            </button>
                          </div>
                        </MazeRadioCard>

                        <MazeRadioCard
                          selected={missionDraft.successType === 'manual'}
                          icon={CheckCircle2}
                          title="Tombol Selesai Manual"
                          description="Eksplorasi bebas; responden klik tombol Selesai sendiri."
                          onSelect={() => {
                            updateMissionField('successType', 'manual');
                            updateMissionField('successValue', '');
                          }}
                        />
                      </div>

                      {/* Path Validation Banner */}
                      {(() => {
                        const conflict = detectStartSuccessConflict(
                          missionDraft.startUrl,
                          missionDraft.successType,
                          missionDraft.successValue,
                        );
                        if (conflict) {
                          return (
                            <div className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-800 dark:text-amber-200">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              <span>{conflict}</span>
                            </div>
                          );
                        }
                        if (
                          missionDraft.successType === 'screen_reached' &&
                          missionDraft.startUrl &&
                          missionDraft.successValue &&
                          screens.some((s) => s.id === missionDraft.startUrl) &&
                          screens.some((s) => s.id === missionDraft.successValue)
                        ) {
                          const shortestPath = findShortestScreenPath(
                            screens,
                            hotspots,
                            missionDraft.startUrl,
                            missionDraft.successValue,
                          );
                          if (!shortestPath) {
                            return (
                              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-800 dark:text-amber-200">
                                <span className="inline-flex items-center gap-1.5">
                                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                  Screen tujuan tidak dapat dicapai dari Screen Mulai
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setActiveScreenId(missionDraft.startUrl);
                                    setRightPanelTab('canvas');
                                  }}
                                  className="px-2 py-0.5 rounded-md bg-white dark:bg-zinc-900 border border-amber-300 dark:border-amber-700 font-medium cursor-pointer"
                                >
                                  Cek Kanvas
                                </button>
                              </div>
                            );
                          }
                          return (
                            <div className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 text-xs text-emerald-800 dark:text-emerald-200 tabular-nums">
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              <span>
                                Jalur terpendek: {Math.max(0, shortestPath.length - 1)} klik
                              </span>
                            </div>
                          );
                        }
                        return null;
                      })()}

                      {cfg.checkpoints.length > 0 && (
                        <div className="border-t border-mz-border pt-3 space-y-2 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-medium text-mz-ink tabular-nums">
                              Langkah Alur ({cfg.checkpoints.length})
                            </span>
                            <div className="flex items-center gap-2">
                              <label className="inline-flex items-center gap-1 text-[11px] text-mz-muted cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={cfg.checkpointEnforce}
                                  onChange={(e) =>
                                    updateMissionField('guardrailConfig', {
                                      ...cfg,
                                      checkpointEnforce: e.target.checked,
                                    })
                                  }
                                />
                                Wajib lewati
                              </label>
                              <select
                                aria-label="Urutan langkah"
                                value={cfg.checkpointOrder}
                                onChange={(e) =>
                                  updateMissionField('guardrailConfig', {
                                    ...cfg,
                                    checkpointOrder:
                                      e.target.value === 'strict' ? 'strict' : 'any',
                                  })
                                }
                                className="px-2 py-0.5 text-[11px] border border-mz-border rounded-lg bg-mz-surface text-mz-ink"
                              >
                                <option value="any">Urutan bebas</option>
                                <option value="strict">Harus berurutan</option>
                              </select>
                              <button
                                type="button"
                                onClick={() =>
                                  updateMissionField('guardrailConfig', {
                                    ...cfg,
                                    checkpoints: [],
                                    checkpointEnforce: false,
                                  })
                                }
                                className="text-[11px] text-mz-muted hover:text-rose-600 cursor-pointer"
                              >
                                Hapus
                              </button>
                            </div>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {cfg.checkpoints.map((cp, idx) => (
                              <button
                                key={cp.id}
                                type="button"
                                title="Klik untuk menghapus langkah ini"
                                onClick={() => {
                                  const next = cfg.checkpoints.filter((item) => item.id !== cp.id);
                                  updateMissionField('guardrailConfig', {
                                    ...cfg,
                                    checkpoints: next,
                                    checkpointEnforce: next.length > 0 ? cfg.checkpointEnforce : false,
                                  });
                                }}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-mz-tile border border-mz-border text-mz-ink hover:border-rose-300 cursor-pointer tabular-nums"
                              >
                                <span className="text-mz-muted">{idx + 1}.</span>
                                <span className="max-w-[160px] truncate">{cp.label}</span>
                                <span className="text-mz-muted">×</span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Group 3: Progressive Disclosure Accordions */}
                    <div className="pt-2 space-y-3">
                      <CollapsibleSection
                        title="Guardrail & Auto-Hint Prototype"
                        badge={
                          cfg.strictGuardEnabled || cfg.smartFrictionEnabled || cfg.offPathGuardEnabled
                            ? 'Aktif'
                            : 'Opsional'
                        }
                        badgeVariant={
                          cfg.strictGuardEnabled || cfg.smartFrictionEnabled || cfg.offPathGuardEnabled
                            ? 'active'
                            : 'optional'
                        }
                      >
                        <div>
                          <MazeToggleRow
                            title="Strict Guard (Cegat Hotspot Jebakan)"
                            description="Cegat klik hotspot tertentu dan tampilkan auto-hint."
                            checked={cfg.strictGuardEnabled}
                            onCheckedChange={(checked) =>
                              updateMissionField('guardrailConfig', {
                                ...cfg,
                                strictGuardEnabled: checked,
                              })
                            }
                          >
                            <div className="space-y-2 text-xs">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-mz-muted">
                                  {cfg.blockedSelectors.length} hotspot diblokir
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRightPanelTab('canvas');
                                    setPickMode({ type: 'guardrail_hotspot' });
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-mz-border bg-mz-surface text-mz-accent hover:bg-mz-accent-soft/40 cursor-pointer"
                                >
                                  <Crosshair className="w-3 h-3" aria-hidden="true" />
                                  Tambah dari Kanvas
                                </button>
                              </div>
                              {cfg.blockedSelectors.length > 0 && (
                                <div className="flex flex-wrap gap-1.5">
                                  {cfg.blockedSelectors.map((id) => {
                                    const hs = hotspotById.get(id);
                                    return (
                                      <button
                                        key={id}
                                        type="button"
                                        onClick={() =>
                                          updateMissionField('guardrailConfig', {
                                            ...cfg,
                                            blockedSelectors: cfg.blockedSelectors.filter((x) => x !== id),
                                          })
                                        }
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800/60 cursor-pointer"
                                      >
                                        {hs?.label || 'Hotspot'} ×
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          </MazeToggleRow>

                          <MazeToggleRow
                            title="Smart Friction Auto-Hint"
                            description="Tampilkan petunjuk otomatis saat missclick atau idle."
                            checked={cfg.smartFrictionEnabled}
                            onCheckedChange={(checked) =>
                              updateMissionField('guardrailConfig', {
                                ...cfg,
                                smartFrictionEnabled: checked,
                              })
                            }
                          >
                            <div className="grid grid-cols-2 gap-2 text-xs">
                              <div>
                                <label className="block text-mz-muted mb-1">Batas Missclick</label>
                                <input
                                  type="number"
                                  min={1}
                                  max={20}
                                  value={cfg.deadClickThreshold}
                                  onChange={(e) =>
                                    updateMissionField('guardrailConfig', {
                                      ...cfg,
                                      deadClickThreshold: Math.max(1, Number(e.target.value) || 2),
                                    })
                                  }
                                  className="w-full px-2.5 py-1.5 border border-mz-border bg-mz-surface text-mz-ink rounded-lg tabular-nums"
                                />
                              </div>
                              <div>
                                <label className="block text-mz-muted mb-1">Idle Hint (dtk)</label>
                                <input
                                  type="number"
                                  min={0}
                                  max={600}
                                  value={cfg.idleHintSeconds}
                                  onChange={(e) =>
                                    updateMissionField('guardrailConfig', {
                                      ...cfg,
                                      idleHintSeconds: Math.max(0, Number(e.target.value) || 0),
                                    })
                                  }
                                  className="w-full px-2.5 py-1.5 border border-mz-border bg-mz-surface text-mz-ink rounded-lg tabular-nums"
                                />
                              </div>
                            </div>
                          </MazeToggleRow>

                          <MazeToggleRow
                            title="Off-Path Guard (Screen Diizinkan)"
                            description="Deteksi otomatis jika responden menyimpang dari daftar screen."
                            checked={cfg.offPathGuardEnabled}
                            onCheckedChange={(checked) =>
                              updateMissionField('guardrailConfig', {
                                ...cfg,
                                offPathGuardEnabled: checked,
                              })
                            }
                          >
                            <div className="flex flex-wrap gap-1.5 text-xs">
                              {screens.map((s) => {
                                const allowed = cfg.allowedUrlPatterns.includes(s.id);
                                return (
                                  <button
                                    key={s.id}
                                    type="button"
                                    onClick={() =>
                                      updateMissionField('guardrailConfig', {
                                        ...cfg,
                                        allowedUrlPatterns: allowed
                                          ? cfg.allowedUrlPatterns.filter((x) => x !== s.id)
                                          : [...cfg.allowedUrlPatterns, s.id],
                                      })
                                    }
                                    className={`px-2 py-1 rounded-lg border cursor-pointer ${
                                      allowed
                                        ? 'bg-mz-accent text-white border-mz-accent'
                                        : 'bg-mz-surface text-mz-muted border-mz-border'
                                    }`}
                                  >
                                    {s.orderIndex}. {s.name}
                                  </button>
                                );
                              })}
                            </div>
                          </MazeToggleRow>

                          <MazeToggleRow
                            title="Visual Spotlight Hint"
                            description="Sorot hotspot target saat petunjuk dibuka."
                            checked={cfg.visualHintEnabled}
                            onCheckedChange={(checked) =>
                              updateMissionField('guardrailConfig', {
                                ...cfg,
                                visualHintEnabled: checked,
                              })
                            }
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setRightPanelTab('canvas');
                                setPickMode({ type: 'visual_hint' });
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-lg border border-mz-border bg-mz-surface text-mz-accent hover:bg-mz-accent-soft/40 cursor-pointer"
                            >
                              <Crosshair className="w-3 h-3" aria-hidden="true" />
                              Sorot Hotspot di Kanvas
                            </button>
                          </MazeToggleRow>
                        </div>
                      </CollapsibleSection>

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
                            description="Tanyakan tingkat kemudahan setelah task selesai."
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
                      Belum ada task pada studi prototype ini.
                    </p>
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => {
                        if (screens.length === 0) {
                          setStep(1);
                          return;
                        }
                        addMissionMutation.mutate();
                      }}
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      {screens.length === 0 ? 'Impor Screen Dulu' : 'Tambah Task Pertama'}
                    </Button>
                  </div>
                ))}
            </div>
          </section>

          {/* COLUMN 3: RIGHT INTERACTIVE STAGE */}
          <section
            aria-label="Kanvas, Uji Live, Preview, dan Flow map"
            className="hidden lg:flex flex-col bg-mz-canvas h-full overflow-hidden"
          >
            <div className="px-4 h-12 bg-mz-surface border-b border-mz-border flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-4 h-full overflow-x-auto">
                {(
                  [
                    { id: 'canvas', label: 'Kanvas', Icon: LayoutGrid },
                    { id: 'live', label: 'Uji Live', Icon: Play },
                    { id: 'preview', label: 'Preview', Icon: Eye },
                    { id: 'flow', label: 'Flow map', Icon: GitBranch },
                  ] as const
                ).map(({ id, label, Icon }) => {
                  const active = rightPanelTab === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setRightPanelTab(id)}
                      className={`h-full inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap border-b-2 transition-colors cursor-pointer ${
                        active
                          ? 'border-mz-accent text-mz-accent font-semibold'
                          : 'border-transparent text-mz-muted hover:text-mz-ink'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>

              {screens.length > 0 && (
                <div className="flex items-center gap-2 shrink-0">
                  {lastSyncedLabel && (
                    <span className="hidden xl:inline text-[11px] text-mz-muted tabular-nums">
                      Sync: {lastSyncedLabel}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => setStep(1)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-mz-accent/40 bg-mz-surface hover:bg-mz-accent-soft/40 text-[11px] font-medium text-mz-accent cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" aria-hidden="true" />
                    <span>Kelola Screen</span>
                  </button>
                </div>
              )}
            </div>

            <div className="flex-1 overflow-y-auto">{renderPrototypeStageContent()}</div>
          </section>
        </main>
      )}

      {/* SECTION 3: SEBAR & PUBLIKASI */}
      {activeSection === 'share' && (
        <main id="main-content" className="max-w-3xl w-full mx-auto px-4 sm:px-6 py-7 pb-24 space-y-5">
          <SharePublishStepSection
            heading="Kesiapan Studi Prototype"
            subtitle={`${screens.length} screen • ${studyDraft.missions.length} task`}
            status={studyDraft.status}
            statusPending={statusMutation.isPending}
            shareUrl={studyDraft.shareUrl}
            studyTitle={studyDraft.title}
            missionCount={studyDraft.missions.length}
            waTargetLabel="prototype"
            onPause={() => statusMutation.mutate('paused')}
            onOpenPreFlight={() => setPreFlightOpen(true)}
            onOpenShare={() => setShareOpen(true)}
            onToast={(msg) => toast(msg)}
            checks={[
              {
                label: 'Minimal 1 screen prototype tersedia',
                ok: screens.length > 0,
                required: true,
                actionLabel: 'Impor',
                onAction: () => setStep(1),
              },
              {
                label: 'Minimal 1 task tersedia',
                ok: studyDraft.missions.length > 0,
                required: true,
                actionLabel: 'Buat Task',
                onAction: () => setStep(2),
              },
            ]}
          />
          {studyDraft.missions.length > 0 && (
            <div className="bg-mz-surface border border-mz-border rounded-xl p-5 space-y-2">
              <h3 className="text-sm font-semibold text-mz-ink">Uji Live per Task</h3>
              <PrototypeTaskPreFlight
                study={studyDraft}
                screens={screens}
                hotspots={hotspots}
                onOpenLiveWalk={handleOpenLiveWalk}
                onTestTask={(id) => void handleTestSingleMission(id)}
              />
            </div>
          )}
        </main>
      )}

      <BuilderFooterAndDirtyBar
        step={step}
        onSelectStep={setStep}
        anyDirty={anyDirty}
        saving={isSaving}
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

      <ConfirmDialog
        open={Boolean(deleteScreenTarget)}
        title="Hapus Screen"
        message={`Screen "${deleteScreenTarget?.name ?? ''}" beserta hotspot di dalamnya akan dihapus permanen.`}
        loading={deletingScreen}
        onCancel={() => setDeleteScreenTarget(null)}
        onConfirm={async () => {
          if (!deleteScreenTarget) return;
          const target = deleteScreenTarget;
          setDeletingScreen(true);
          setDeleteScreenTarget(null);
          await queryClient.cancelQueries({ queryKey: ['prototype-data', studyId] });
          const prevProto = queryClient.getQueryData<PrototypeStudyResponse>([
            'prototype-data',
            studyId,
          ]);
          if (prevProto) {
            queryClient.setQueryData<PrototypeStudyResponse>(['prototype-data', studyId], {
              ...prevProto,
              screens: prevProto.screens
                .filter((s) => s.id !== target.id)
                .map((s, i) => ({ ...s, orderIndex: i + 1 })),
              hotspots: prevProto.hotspots
                .filter((h) => h.screenId !== target.id)
                .map((h) =>
                  h.targetScreenId === target.id ? { ...h, targetScreenId: null } : h,
                ),
            });
          }
          try {
            await apiFetch(`/api/studies/${studyId}/prototype/screens/${target.id}`, {
              method: 'DELETE',
            });
            refreshPrototype();
            toast('Screen dihapus');
          } catch (err) {
            if (prevProto) {
              queryClient.setQueryData(['prototype-data', studyId], prevProto);
            }
            toast(
              err instanceof ApiError ? err.message : 'Gagal menghapus screen',
              'error',
            );
          } finally {
            setDeletingScreen(false);
          }
        }}
      />

      <PreFlightModal
        open={preFlightOpen}
        study={studyDraft}
        publishing={statusMutation.isPending}
        prototypeScreenCount={screens.length}
        prototypeScreens={screens}
        prototypeHotspots={hotspots}
        onClose={() => setPreFlightOpen(false)}
        onPublish={() => statusMutation.mutate('active')}
        onOpenLiveWalk={handleOpenLiveWalk}
        onTestTask={(id) => void handleTestSingleMission(id)}
      />

      <ShareKitModal
        open={shareOpen}
        studyTitle={studyDraft.title}
        shareUrl={studyDraft.shareUrl}
        missionCount={studyDraft.missions.length}
        onClose={() => setShareOpen(false)}
      />

      <BrokenHotspotsModal
        open={bulkFixOpen}
        onClose={() => setBulkFixOpen(false)}
        screens={screens}
        hotspots={hotspots}
        onJumpToScreen={(screenId) => {
          setActiveScreenId(screenId);
          setRightPanelTab('canvas');
        }}
        onUpdateHotspot={handleUpdateHotspot}
        onDeleteHotspot={handleDeleteHotspot}
      />

      <PrototypeOnboardingModal
        open={guideOpen}
        onClose={(dontShowAgain) => {
          setGuideOpen(false);
          if (dontShowAgain) {
            try {
              localStorage.setItem(PROTO_ONBOARDING_STORAGE_KEY, '1');
            } catch {
              // Ignore storage access errors
            }
          }
        }}
        onJumpToStep={(target) => setStep(target)}
      />
    </div>
  );
}
