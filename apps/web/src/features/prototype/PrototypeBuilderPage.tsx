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
  HelpCircle,
  Play,
  Plus,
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
  type PrototypeActionType,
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
  BuilderHeader,
  SharePublishStepSection,
  StudyOptionalSettings,
  SurveyStepSection,
  type SurveyQuestionDraft,
} from '../../components/builder/index.js';
import { Button, ErrorState, Input, Select, TabList } from '../../components/ui/index.js';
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
  const [activeScreenId, setActiveScreenId] = useState<string | null>(null);
  const [pickMode, setPickMode] = useState<CanvasPickMode>(null);
  const [rightPanelTab, setRightPanelTab] = useState<'canvas' | 'live' | 'preview'>('canvas');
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

  const screens = protoQuery.data?.screens ?? [];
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
          consentEnabled: draft.consentEnabled,
          consentText: draft.consentText,
          devicePolicy: draft.devicePolicy,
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

  return (
    <div className="min-h-dvh bg-ios-bg text-ios-ink pb-20">
      <AppHeader
        user={user}
        breadcrumb={[{ label: 'Studi', to: '/studies' }, { label: studyDraft.title }]}
      />

      <BuilderHeader
        title={studyDraft.title}
        badgeLabel="Figma"
        status={studyDraft.status}
        anyDirty={anyDirty}
        step={step}
        stepperAriaLabel="Langkah pembuatan studi prototype"
        statusPending={statusMutation.isPending}
        steps={[
          { num: 1, label: `Setup & Screen (${screens.length})`, done: screens.length > 0 },
          { num: 2, label: `Task (${studyDraft.missions.length})`, done: false },
          { num: 3, label: 'SUS', done: false },
          { num: 4, label: 'Sebar', done: studyDraft.status === 'active' },
        ]}
        onSelectStep={setStep}
        onOpenGuide={() => setGuideOpen(true)}
        onPreview={async () => {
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
        }}
        onOpenShare={() => setShareOpen(true)}
        onPause={() => statusMutation.mutate('paused')}
        onOpenPreFlight={() => setPreFlightOpen(true)}
      />

      <main id="main-content" className="max-w-6xl mx-auto px-4 py-6">
        {/* STEP 1: SETUP & SCREEN */}
        {step === 1 && (
          <div className="max-w-4xl space-y-4">
            {!quickstartDismissed && (screens.length === 0 || studyDraft.missions.length === 0) && (
              <div className="bg-ios-surface border border-ios-sep rounded-2xl p-4 shadow-[var(--ios-shadow-card)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-2 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-ios-ink">Mulai Cepat</span>
                    <span className="text-[11px] font-medium text-ios-secondary tabular-nums">
                      {(screens.length > 0 ? 1 : 0) +
                        (studyDraft.missions.length > 0 ? 1 : 0) +
                        (studyDraft.status === 'active' ? 1 : 0)}
                      /3
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
                    <span
                      className={`inline-flex items-center gap-1.5 ${
                        screens.length > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-ios-ink'
                      }`}
                    >
                      <CheckCircle2
                        className={`w-3.5 h-3.5 shrink-0 ${
                          screens.length > 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-ios-tertiary'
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
                          : 'text-ios-ink'
                      }`}
                    >
                      <CheckCircle2
                        className={`w-3.5 h-3.5 shrink-0 ${
                          studyDraft.missions.length > 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-ios-tertiary'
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
                          : 'text-ios-secondary'
                      }`}
                    >
                      <CheckCircle2
                        className={`w-3.5 h-3.5 shrink-0 ${
                          studyDraft.status === 'active'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-ios-tertiary'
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
                    Lihat Panduan
                  </Button>
                  <button
                    type="button"
                    onClick={() => setQuickstartDismissed(true)}
                    aria-label="Tutup Mulai Cepat"
                    title="Tutup"
                    className="ios-touch-target p-1.5 rounded-md text-ios-secondary hover:text-ios-ink hover:bg-ios-fill-secondary cursor-pointer transition-colors"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}

            <div className="bg-ios-surface border border-ios-sep rounded-2xl p-5 space-y-4 shadow-[var(--ios-shadow-card)]">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div className="sm:col-span-2">
                  <label
                    htmlFor="proto-study-title"
                    className="block text-xs font-medium text-ios-secondary mb-1"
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
                    className="block text-xs font-medium text-ios-secondary mb-1"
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
                    className="block text-xs font-medium text-zinc-700 mb-1"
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
              <div className="bg-ios-surface border border-ios-sep rounded-2xl p-4 sm:p-5 space-y-3 shadow-[var(--ios-shadow-card)]">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-medium text-ios-ink">
                    Daftar Screen ({screens.length})
                  </h3>
                  <span className="text-xs text-ios-secondary tabular-nums">
                    {hotspots.length} hotspot terdeteksi
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {screens.map((scr, idx) => (
                    <div
                      key={scr.id}
                      className="border border-ios-sep rounded-xl p-2.5 flex items-start gap-3 bg-ios-fill-secondary"
                    >
                      <QueuedScreenImage
                        src={scr.imageUrl}
                        alt={scr.name}
                        className="w-14 h-20 rounded-lg border border-ios-sep bg-ios-surface shrink-0"
                      />
                      <div className="flex-1 min-w-0 space-y-1.5">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs font-semibold text-ios-ink truncate tabular-nums">
                            {scr.orderIndex}. {scr.name}
                          </span>
                        </div>
                        <div className="text-[11px] text-ios-secondary tabular-nums">
                          {scr.width}×{scr.height} •{' '}
                          {hotspots.filter((h) => h.screenId === scr.id).length} hotspot
                        </div>
                        <div className="flex items-center gap-1 pt-0.5">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => void moveScreen(idx, -1)}
                            className="p-1 rounded-lg border border-ios-sep bg-ios-surface text-ios-secondary hover:text-ios-ink disabled:opacity-30 cursor-pointer"
                            title="Geser naik"
                            aria-label={`Geser ${scr.name} naik`}
                          >
                            <ArrowUp className="w-3 h-3" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === screens.length - 1}
                            onClick={() => void moveScreen(idx, 1)}
                            className="p-1 rounded-lg border border-ios-sep bg-ios-surface text-ios-secondary hover:text-ios-ink disabled:opacity-30 cursor-pointer"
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
                                ? 'bg-ios-primary text-ios-primary-fg border-ios-primary'
                                : 'bg-ios-surface text-ios-secondary border-ios-sep'
                            }`}
                          >
                            Scroll
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteScreenTarget(scr)}
                            className="ml-auto p-1 rounded-lg border border-ios-sep bg-ios-surface text-ios-secondary hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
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
          </div>
        )}

        {/* STEP 2: TASK + VISUAL CANVAS */}
        {step === 2 && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left 60% */}
            <div className="lg:col-span-7 space-y-4">
              <div className="bg-ios-surface border border-ios-sep rounded-2xl p-3 flex flex-wrap items-center gap-2 shadow-[var(--ios-shadow-card)]">
                {studyDraft.missions.map((m, idx) => {
                  const active = m.id === missionDraft?.id;
                  return (
                    <div
                      key={m.id}
                      className={`inline-flex items-center rounded-xl border text-xs ${
                        active
                          ? 'border-ios-primary bg-ios-primary text-ios-primary-fg'
                          : 'border-ios-sep bg-ios-fill-secondary text-ios-secondary hover:text-ios-ink'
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
                          if (screens.some((s) => s.id === m.startUrl)) {
                            setActiveScreenId(m.startUrl);
                          }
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
                            className="p-0.5 opacity-80 hover:opacity-100 disabled:opacity-30 cursor-pointer"
                            aria-label="Geser task naik"
                          >
                            <ArrowUp className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveMission(idx, 1)}
                            disabled={idx === studyDraft.missions.length - 1}
                            className="p-0.5 opacity-80 hover:opacity-100 disabled:opacity-30 cursor-pointer"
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
                  disabled={addMissionMutation.isPending}
                  onClick={async () => {
                    if (screens.length === 0) {
                      toast('Impor atau unggah minimal 1 screen terlebih dahulu', 'error');
                      return;
                    }
                    if (missionDirty && missionDraft) {
                      await saveMissionMutation.mutateAsync(missionDraft);
                    }
                    addMissionMutation.mutate();
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-xl border border-dashed border-ios-sep-strong text-ios-secondary hover:bg-ios-fill-secondary hover:text-ios-ink disabled:opacity-50 cursor-pointer utest-pressable"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {addMissionMutation.isPending ? 'Menambahkan...' : 'Tambah Task'}
                </button>
              </div>

              {missionDraft ? (
                <>
                  <div className="bg-ios-surface border border-ios-sep rounded-2xl p-5 space-y-4 shadow-[var(--ios-shadow-card)]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="text-sm font-semibold text-ios-ink">
                        Skenario Task {missionDraft.orderIndex}
                      </h2>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleTestSingleMission(missionDraft.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border border-violet-200 dark:border-violet-800/60 bg-violet-50/70 dark:bg-violet-950/40 text-violet-700 dark:text-violet-300 hover:bg-violet-100/70 dark:hover:bg-violet-950/60 cursor-pointer utest-pressable"
                        >
                          <Play className="w-3 h-3" />
                          Uji Task Ini
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            if (missionDirty && missionDraft) {
                              await saveMissionMutation.mutateAsync(missionDraft);
                            }
                            duplicateMissionMutation.mutate(missionDraft.id);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border border-ios-sep bg-ios-surface text-ios-ink hover:bg-ios-fill cursor-pointer utest-pressable"
                        >
                          <CopyPlus className="w-3 h-3" />
                          Duplikat
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteMissionOpen(true)}
                          className="inline-flex items-center gap-1 text-xs text-ios-secondary hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Hapus
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-ios-secondary mb-1">
                        Judul Task
                      </label>
                      <input
                        type="text"
                        value={missionDraft.title}
                        onChange={(e) => updateMissionField('title', e.target.value)}
                        className="w-full px-3 py-2 text-sm bg-ios-surface border border-ios-sep text-ios-ink rounded-xl"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-ios-secondary mb-1">
                        Konteks Awal
                        <TooltipIcon text="Cerita situasi awal bagi responden. Terbuka default di Mission Bar." />
                      </label>
                      <textarea
                        rows={2}
                        value={missionDraft.contextText}
                        onChange={(e) => updateMissionField('contextText', e.target.value)}
                        className="w-full px-3 py-2 text-sm bg-ios-surface border border-ios-sep text-ios-ink rounded-xl"
                      />
                    </div>
                    <div>
                      {(() => {
                        const words = countWords(missionDraft.instruction);
                        return (
                          <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                            <label className="block text-xs font-medium text-ios-secondary">
                              Instruksi Tugas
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
                                    words > 20 ? 'text-amber-600 dark:text-amber-400 font-medium' : 'text-ios-secondary'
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
                        className="w-full px-3 py-2 text-sm bg-ios-surface border border-ios-sep text-ios-ink rounded-xl"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-ios-secondary mb-1">
                        Petunjuk (Opsional)
                      </label>
                      <input
                        type="text"
                        value={missionDraft.hintText}
                        onChange={(e) => updateMissionField('hintText', e.target.value)}
                        className="w-full px-3 py-2 text-sm bg-ios-surface border border-ios-sep text-ios-ink rounded-xl"
                      />
                    </div>
                  </div>

                  {/* Screen & Success Target Card */}
                  <div className="bg-ios-surface border border-ios-sep rounded-2xl p-5 space-y-4 shadow-[var(--ios-shadow-card)]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-ios-ink">Screen & Target Sukses</h3>
                      <button
                        type="button"
                        disabled={screens.length === 0}
                        onClick={() => {
                          setRightPanelTab('live');
                          setAutoStartRecordSignal((n) => n + 1);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-xl bg-ios-primary text-ios-primary-fg hover:bg-ios-primary-hover cursor-pointer disabled:opacity-50 utest-pressable"
                      >
                        <span aria-hidden="true" className="w-2 h-2 rounded-full bg-rose-500" />
                        Rekam Alur di Prototype
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-ios-secondary mb-1">
                          Screen Mulai
                        </label>
                        <select
                          value={missionDraft.startUrl}
                          onChange={(e) => {
                            updateMissionField('startUrl', e.target.value);
                            setActiveScreenId(e.target.value);
                          }}
                          className="w-full px-3 py-2 text-xs border border-ios-sep rounded-xl bg-ios-surface text-ios-ink"
                        >
                          {screens.length === 0 && <option value="">Belum ada screen</option>}
                          {screens.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.orderIndex}. {s.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-ios-secondary mb-1">
                          Kondisi Sukses
                        </label>
                        <select
                          value={missionDraft.successType}
                          onChange={(e) => {
                            const nextType = e.target.value as MissionSuccessType;
                            updateMissionField('successType', nextType);
                            if (nextType === 'manual') {
                              updateMissionField('successValue', '');
                            } else if (nextType === 'screen_reached' && !screens.some((s) => s.id === missionDraft.successValue)) {
                              updateMissionField('successValue', screens[1]?.id ?? screens[0]?.id ?? '');
                            }
                          }}
                          className="w-full px-3 py-2 text-xs border border-ios-sep rounded-xl bg-ios-surface text-ios-ink"
                        >
                          <option value="screen_reached">Sampai di Screen</option>
                          <option value="hotspot_click">Klik Hotspot Tertentu</option>
                          <option value="manual">Tombol Selesai Manual</option>
                        </select>
                      </div>
                    </div>

                    {missionDraft.successType === 'screen_reached' && (
                      <div>
                        <label className="block text-xs font-medium text-ios-secondary mb-1">
                          Screen Tujuan
                        </label>
                        <select
                          value={missionDraft.successValue}
                          onChange={(e) => updateMissionField('successValue', e.target.value)}
                          className="w-full px-3 py-2 text-xs border border-ios-sep rounded-xl bg-ios-surface text-ios-ink"
                        >
                          <option value="">Pilih screen tujuan...</option>
                          {screens.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.orderIndex}. {s.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {missionDraft.successType === 'hotspot_click' && (
                      <div>
                        <label className="block text-xs font-medium text-ios-secondary mb-1">
                          Hotspot Target
                        </label>
                        <div className="flex items-center gap-2">
                          <div className="flex-1 px-3 py-2 text-xs border border-ios-sep rounded-xl bg-ios-fill-secondary text-ios-ink truncate">
                            {hotspotById.get(missionDraft.successValue)
                              ? `${hotspotById.get(missionDraft.successValue)!.label || 'Hotspot'} (${screenNameById.get(hotspotById.get(missionDraft.successValue)!.screenId) ?? ''})`
                              : 'Belum dipilih, klik Pilih di Kanvas'}
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setRightPanelTab('canvas');
                              setPickMode({ type: 'target_hotspot' });
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-xl border border-ios-sep bg-ios-surface text-ios-ink hover:bg-ios-fill cursor-pointer shrink-0 utest-pressable"
                          >
                            <Crosshair className="w-3.5 h-3.5" />
                            Pilih di Kanvas
                          </button>
                        </div>
                      </div>
                    )}

                    {(() => {
                      const conflict = detectStartSuccessConflict(
                        missionDraft.startUrl,
                        missionDraft.successType,
                        missionDraft.successValue,
                      );
                      if (conflict) {
                        return (
                          <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-800 dark:text-amber-200">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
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
                            <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-800 dark:text-amber-200">
                              <span className="inline-flex items-center gap-1.5">
                                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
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
                          <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 text-xs text-emerald-800 dark:text-emerald-200 tabular-nums">
                            <span>
                              Jalur terpendek: {Math.max(0, shortestPath.length - 1)} klik
                            </span>
                          </div>
                        );
                      }
                      return null;
                    })()}

                    {cfg.checkpoints.length > 0 && (
                      <div className="border-t border-ios-sep pt-3 space-y-2 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-medium text-ios-ink tabular-nums">
                            Langkah Alur ({cfg.checkpoints.length})
                          </span>
                          <div className="flex items-center gap-2.5">
                            <label className="inline-flex items-center gap-1 text-[11px] text-ios-secondary cursor-pointer">
                              <input
                                type="checkbox"
                                checked={cfg.checkpointEnforce}
                                onChange={(e) =>
                                  updateMissionField('guardrailConfig', {
                                    ...cfg,
                                    checkpointEnforce: e.target.checked,
                                  })
                                }
                                className="accent-zinc-900 dark:accent-zinc-100"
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
                              className="px-2 py-0.5 text-[11px] border border-ios-sep rounded-lg bg-ios-surface text-ios-ink"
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
                              className="text-[11px] text-ios-secondary hover:text-rose-600 cursor-pointer"
                            >
                              Hapus Semua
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
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-ios-fill-secondary border border-ios-sep text-ios-ink hover:border-rose-300 cursor-pointer tabular-nums"
                            >
                              <span className="text-ios-secondary">{idx + 1}.</span>
                              <span className="max-w-[160px] truncate">{cp.label}</span>
                              <span className="text-ios-secondary">×</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Prototype Guardrail Collapsible */}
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
                    <div className="space-y-3 text-xs">
                      <div className="border border-ios-sep rounded-xl p-3 space-y-2">
                        <label className="flex items-center justify-between cursor-pointer font-medium text-ios-ink">
                          <span>Strict Guard (Cegat Hotspot Jebakan)</span>
                          <input
                            type="checkbox"
                            checked={cfg.strictGuardEnabled}
                            onChange={(e) =>
                              updateMissionField('guardrailConfig', {
                                ...cfg,
                                strictGuardEnabled: e.target.checked,
                              })
                            }
                            className="accent-zinc-900 dark:accent-zinc-100"
                          />
                        </label>
                        {cfg.strictGuardEnabled && (
                          <div className="space-y-2 pt-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-ios-secondary">
                                {cfg.blockedSelectors.length} hotspot diblokir
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setRightPanelTab('canvas');
                                  setPickMode({ type: 'guardrail_hotspot' });
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-ios-sep bg-ios-surface text-ios-ink hover:bg-ios-fill cursor-pointer"
                              >
                                <Crosshair className="w-3 h-3" />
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
                        )}
                      </div>

                      <div className="border border-ios-sep rounded-xl p-3 space-y-2">
                        <label className="flex items-center justify-between cursor-pointer font-medium text-ios-ink">
                          <span>Smart Friction Auto-Hint</span>
                          <input
                            type="checkbox"
                            checked={cfg.smartFrictionEnabled}
                            onChange={(e) =>
                              updateMissionField('guardrailConfig', {
                                ...cfg,
                                smartFrictionEnabled: e.target.checked,
                              })
                            }
                            className="accent-zinc-900 dark:accent-zinc-100"
                          />
                        </label>
                        {cfg.smartFrictionEnabled && (
                          <div className="grid grid-cols-2 gap-2 pt-1">
                            <div>
                              <label className="block text-ios-secondary mb-1">Batas Missclick</label>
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
                                className="w-full px-2 py-1 border border-ios-sep bg-ios-surface text-ios-ink rounded-lg tabular-nums"
                              />
                            </div>
                            <div>
                              <label className="block text-ios-secondary mb-1">Idle Hint (dtk)</label>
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
                                className="w-full px-2 py-1 border border-ios-sep bg-ios-surface text-ios-ink rounded-lg tabular-nums"
                              />
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="border border-ios-sep rounded-xl p-3 space-y-2">
                        <label className="flex items-center justify-between cursor-pointer font-medium text-ios-ink">
                          <span>Off-Path Guard (Screen Diizinkan)</span>
                          <input
                            type="checkbox"
                            checked={cfg.offPathGuardEnabled}
                            onChange={(e) =>
                              updateMissionField('guardrailConfig', {
                                ...cfg,
                                offPathGuardEnabled: e.target.checked,
                              })
                            }
                            className="accent-zinc-900 dark:accent-zinc-100"
                          />
                        </label>
                        {cfg.offPathGuardEnabled && (
                          <div className="flex flex-wrap gap-1.5 pt-1">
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
                                      ? 'bg-ios-primary text-ios-primary-fg border-ios-primary'
                                      : 'bg-ios-surface text-ios-secondary border-ios-sep'
                                  }`}
                                >
                                  {s.orderIndex}. {s.name}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center justify-between border border-ios-sep rounded-xl p-3">
                        <label className="flex items-center gap-2 cursor-pointer font-medium text-ios-ink">
                          <input
                            type="checkbox"
                            checked={cfg.visualHintEnabled}
                            onChange={(e) =>
                              updateMissionField('guardrailConfig', {
                                ...cfg,
                                visualHintEnabled: e.target.checked,
                              })
                            }
                            className="accent-zinc-900 dark:accent-zinc-100"
                          />
                          Visual Spotlight Hint
                        </label>
                        {cfg.visualHintEnabled && (
                          <button
                            type="button"
                            onClick={() => {
                              setRightPanelTab('canvas');
                              setPickMode({ type: 'visual_hint' });
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-ios-sep bg-ios-surface text-ios-ink hover:bg-ios-fill cursor-pointer"
                          >
                            <Crosshair className="w-3 h-3" />
                            Sorot Hotspot
                          </button>
                        )}
                      </div>
                    </div>
                  </CollapsibleSection>

                  <CollapsibleSection
                    title="Pasca-Task (SEQ & Feedback)"
                    badge={missionDraft.postSeqEnabled || missionDraft.postTextEnabled ? 'Aktif' : 'Opsional'}
                    badgeVariant={missionDraft.postSeqEnabled || missionDraft.postTextEnabled ? 'active' : 'optional'}
                  >
                    <div className="space-y-3 text-xs">
                      <label className="flex items-center gap-2 cursor-pointer text-ios-ink">
                        <input
                          type="checkbox"
                          checked={missionDraft.postSeqEnabled}
                          onChange={(e) => updateMissionField('postSeqEnabled', e.target.checked)}
                          className="accent-zinc-900 dark:accent-zinc-100"
                        />
                        Tanyakan skor kemudahan (SEQ 1–7)
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer text-ios-ink">
                        <input
                          type="checkbox"
                          checked={missionDraft.postTextEnabled}
                          onChange={(e) => updateMissionField('postTextEnabled', e.target.checked)}
                          className="accent-zinc-900 dark:accent-zinc-100"
                        />
                        Tanyakan kendala / feedback teks
                      </label>
                    </div>
                  </CollapsibleSection>
                </>
              ) : (
                <div className="bg-ios-surface border border-ios-sep rounded-2xl p-8 text-center text-sm text-ios-secondary shadow-[var(--ios-shadow-card)]">
                  Klik "Tambah Task" di atas untuk membuat task pertama.
                </div>
              )}
            </div>

            {/* Right 40% - Sticky Visual Canvas & Mission Bar Preview */}
            <div className="lg:col-span-5 sticky top-28 space-y-3">
              <TabList
                variant="segmented"
                idPrefix="proto-right"
                ariaLabel="Panel visual kanan"
                value={rightPanelTab}
                onChange={setRightPanelTab}
                items={[
                  { id: 'canvas', label: 'Kanvas & Hotspot' },
                  {
                    id: 'live',
                    label: (
                      <span className="inline-flex items-center gap-1">
                        <Play className="w-3 h-3" aria-hidden="true" />
                        Uji Live
                      </span>
                    ),
                  },
                  {
                    id: 'preview',
                    label: (
                      <span className="inline-flex items-center gap-1">
                        <Eye className="w-3 h-3" aria-hidden="true" />
                        Preview Bar
                      </span>
                    ),
                  },
                ]}
              />

              {rightPanelTab === 'canvas' ? (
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
                              actionType: input.actionType ?? 'navigate',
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
              ) : rightPanelTab === 'live' ? (
                <PrototypeLiveWalk
                  screens={screens}
                  hotspots={hotspots}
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
              ) : (
                missionDraft && (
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
                )
              )}
            </div>
          </div>
        )}

        {/* STEP 3: SUS & SURVEI */}
        {step === 3 && (
          <SurveyStepSection
            enableSus={studyDraft.enableSus}
            onToggleSus={(val) => updateStudyField('enableSus', val)}
            questionsDraft={questionsDraft}
            onChangeQuestions={(next) => {
              setQuestionsDraft(next);
              setQuestionsDirty(true);
            }}
          />
        )}

        {/* STEP 4: SEBAR & PUBLIKASI */}
        {step === 4 && (
          <div className="space-y-4">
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
              <div className="max-w-2xl bg-ios-surface border border-ios-sep rounded-2xl p-5 space-y-2 shadow-[var(--ios-shadow-card)]">
                <h3 className="text-sm font-semibold text-ios-ink">Uji Live per Task</h3>
                <PrototypeTaskPreFlight
                  study={studyDraft}
                  screens={screens}
                  hotspots={hotspots}
                  onOpenLiveWalk={handleOpenLiveWalk}
                  onTestTask={(id) => void handleTestSingleMission(id)}
                />
              </div>
            )}
          </div>
        )}

        <BuilderFooterAndDirtyBar
          step={step}
          onSelectStep={setStep}
          anyDirty={anyDirty}
          saving={saveStudyMutation.isPending || saveMissionMutation.isPending}
          onDiscard={handleDiscardAll}
          onSave={() => void handleSaveAll()}
        />
      </main>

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
