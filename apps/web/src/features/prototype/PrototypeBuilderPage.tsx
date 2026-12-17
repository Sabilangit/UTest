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
  ChevronRight,
  Copy,
  CopyPlus,
  Crosshair,
  Eye,
  MessageSquare,
  Play,
  Plus,
  Share2,
  Trash2,
} from 'lucide-react';
import {
  DEFAULT_GUARDRAIL_CONFIG,
  SUS_QUESTIONS_ID,
  analyzePrototypeFlow,
  countWords,
  detectStartSuccessConflict,
  formatThankYouMessage,
  normalizeGuardrailConfig,
  parseThankYouMessage,
  type MissionSuccessType,
  type ProfileFieldDef,
  type PrototypeActionType,
  type PrototypeConfig,
  type PrototypeHotspotDto,
  type PrototypeScreenDto,
  type PrototypeViewportPreset,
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
import { ConfirmDialog } from '../../components/ConfirmDialog.js';
import { MissionBarPreview } from '../../components/MissionBarPreview.js';
import { PreFlightModal } from '../../components/PreFlightModal.js';
import { RichInstructionToolbar } from '../../components/RichInstructionToolbar.js';
import { ShareKitModal } from '../../components/ShareKitModal.js';
import { BuilderSkeleton } from '../../components/Skeletons.js';
import { StudyStatusBadge } from '../../components/StatusBadge.js';
import { useToast } from '../../components/ToastProvider.js';
import { TooltipIcon } from '../../components/TooltipIcon.js';
import {
  PrototypeCanvasEditor,
  type CanvasPickMode,
} from './components/PrototypeCanvasEditor.js';
import { PrototypeImportPanel } from './components/PrototypeImportPanel.js';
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
  const [rightPanelTab, setRightPanelTab] = useState<'canvas' | 'preview'>('canvas');
  const [preFlightOpen, setPreFlightOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [confirmDeleteMissionOpen, setConfirmDeleteMissionOpen] = useState(false);
  const [deleteScreenTarget, setDeleteScreenTarget] = useState<PrototypeScreenDto | null>(null);
  const [deletingScreen, setDeletingScreen] = useState(false);
  const [step4Copied, setStep4Copied] = useState(false);
  const instructionRef = useRef<HTMLTextAreaElement | null>(null);

  const [studyDraft, setStudyDraft] = useState<StudyDetail | null>(null);
  const [missionDraft, setMissionDraft] = useState<MissionItem | null>(null);
  const [questionsDraft, setQuestionsDraft] = useState<
    Omit<SurveyQuestionItem, 'id' | 'studyId' | 'orderIndex'>[]
  >([]);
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

  const refreshPrototype = () => {
    queryClient.invalidateQueries({ queryKey: ['prototype-data', studyId] });
    queryClient.invalidateQueries({ queryKey: ['study', studyId] });
  };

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
    mutationFn: () => {
      const startScreenId = screens[0]?.id ?? '';
      const targetScreenId = screens[1]?.id ?? startScreenId;
      return apiFetch<{ mission: MissionItem }>(`/api/studies/${studyId}/missions`, {
        method: 'POST',
        body: JSON.stringify({
          title: `Task ${(studyDraft?.missions.length ?? 0) + 1}`,
          contextText: '',
          instruction: 'Selesaikan alur pada prototype sesuai instruksi.',
          hintText: '',
          guardrailConfig: DEFAULT_GUARDRAIL_CONFIG,
          startUrl: startScreenId || 'screen-1',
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
      toast(err instanceof ApiError ? err.message : 'Gagal menambahkan task', 'error');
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
    mutationFn: (orderedIds: string[]) =>
      apiFetch(`/api/studies/${studyId}/missions/reorder`, {
        method: 'PUT',
        body: JSON.stringify({ orderedIds }),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['study', studyId] }),
    onError: (err) => {
      toast(err instanceof ApiError ? err.message : 'Gagal mengubah urutan task', 'error');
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

  if (studyQuery.isLoading || !studyDraft) {
    return (
      <div className="min-h-dvh bg-zinc-50">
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

  const screenNameById = new Map(screens.map((s) => [s.id, `${s.orderIndex}. ${s.name}`]));
  const hotspotById = new Map(hotspots.map((h) => [h.id, h]));

  const moveScreen = async (idx: number, dir: -1 | 1) => {
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= screens.length) return;
    const next = [...screens];
    [next[idx], next[targetIdx]] = [next[targetIdx], next[idx]];
    try {
      await apiFetch(`/api/studies/${studyId}/prototype/screens/reorder`, {
        method: 'PUT',
        body: JSON.stringify({ orderedIds: next.map((s) => s.id) }),
      });
      refreshPrototype();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Gagal mengurutkan screen', 'error');
    }
  };

  const moveMission = (idx: number, dir: -1 | 1) => {
    const list = [...studyDraft.missions];
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= list.length) return;
    [list[idx], list[targetIdx]] = [list[targetIdx], list[idx]];
    setStudyDraft({ ...studyDraft, missions: list });
    reorderMissionsMutation.mutate(list.map((m) => m.id));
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
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <h1 className="text-sm font-semibold text-zinc-900 truncate">{studyDraft.title}</h1>
            <span className="text-[10.5px] font-medium px-2 py-0.5 rounded bg-zinc-100 text-zinc-700 border border-zinc-200 shrink-0">
              Figma
            </span>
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
                if (studyDraft.missions.length === 0) {
                  toast('Tambahkan minimal 1 task sebelum membuka Preview', 'error');
                  return;
                }
                try {
                  if (anyDirty) await handleSaveAll();
                  const res = await apiFetch<{ welcomePreviewUrl: string }>(
                    `/api/studies/${studyId}/preview`,
                    { method: 'POST' },
                  );
                  window.open(res.welcomePreviewUrl, '_blank', 'noopener');
                } catch (err) {
                  toast(
                    err instanceof ApiError ? err.message : 'Gagal memulai Mode Preview',
                    'error',
                  );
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
          aria-label="Langkah pembuatan studi prototype"
          className="max-w-6xl mx-auto px-4 border-t border-zinc-100 flex items-center gap-1.5 overflow-x-auto py-2"
        >
          {[
            { num: 1 as const, label: `Setup & Screen (${screens.length})`, done: screens.length > 0 },
            { num: 2 as const, label: `Task (${studyDraft.missions.length})`, done: false },
            { num: 3 as const, label: 'SUS', done: false },
            { num: 4 as const, label: 'Sebar', done: studyDraft.status === 'active' },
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
        {/* STEP 1: SETUP & SCREEN */}
        {step === 1 && (
          <div className="max-w-4xl space-y-4">
            <div className="bg-white border border-zinc-200 rounded-lg p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div className="sm:col-span-2">
                  <label
                    htmlFor="proto-study-title"
                    className="block text-xs font-medium text-zinc-700 mb-1"
                  >
                    Judul Studi
                  </label>
                  <input
                    id="proto-study-title"
                    type="text"
                    value={studyDraft.title}
                    onChange={(e) => updateStudyField('title', e.target.value)}
                    className="w-full px-3 py-2 text-base sm:text-sm border border-zinc-200 rounded-md"
                  />
                </div>
                <div>
                  <label
                    htmlFor="proto-viewport-preset"
                    className="block text-xs font-medium text-zinc-700 mb-1"
                  >
                    Preset Layar
                  </label>
                  <select
                    id="proto-viewport-preset"
                    value={prototypeConfig.viewportPreset}
                    onChange={async (e) => {
                      try {
                        await apiFetch(`/api/studies/${studyId}/prototype/config`, {
                          method: 'PATCH',
                          body: JSON.stringify({
                            viewportPreset: e.target.value as PrototypeViewportPreset,
                          }),
                        });
                        refreshPrototype();
                        toast('Preset layar diperbarui');
                      } catch (err) {
                        toast(
                          err instanceof ApiError ? err.message : 'Gagal memperbarui preset layar',
                          'error',
                        );
                      }
                    }}
                    className="w-full px-3 py-2 text-base sm:text-sm border border-zinc-200 rounded-md bg-white"
                  >
                    <option value="auto">Otomatis</option>
                    <option value="mobile">Mobile</option>
                    <option value="desktop">Desktop</option>
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="proto-study-max"
                    className="block text-xs font-medium text-zinc-700 mb-1"
                  >
                    Batas Responden
                  </label>
                  <input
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
                    className="w-full px-3 py-2 text-base sm:text-sm tabular-nums border border-zinc-200 rounded-md"
                  />
                </div>
              </div>
            </div>

            <PrototypeImportPanel studyId={studyId} onImported={refreshPrototype} />

            {/* Screen Gallery */}
            {screens.length > 0 && (
              <div className="bg-white border border-zinc-200 rounded-lg p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-medium text-zinc-900">
                    Daftar Screen ({screens.length})
                  </h3>
                  <span className="text-xs text-zinc-500 tabular-nums">
                    {hotspots.length} hotspot terdeteksi
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {screens.map((scr, idx) => (
                    <div
                      key={scr.id}
                      className="border border-zinc-200 rounded-lg p-2.5 flex items-start gap-3 bg-zinc-50/40"
                    >
                      <QueuedScreenImage
                        src={scr.imageUrl}
                        alt={scr.name}
                        className="w-14 h-20 rounded border border-zinc-200 bg-white shrink-0"
                      />
                      <div className="flex-1 min-w-0 space-y-1.5">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs font-semibold text-zinc-900 truncate tabular-nums">
                            {scr.orderIndex}. {scr.name}
                          </span>
                        </div>
                        <div className="text-[11px] text-zinc-500 tabular-nums">
                          {scr.width}×{scr.height} •{' '}
                          {hotspots.filter((h) => h.screenId === scr.id).length} hotspot
                        </div>
                        <div className="flex items-center gap-1 pt-0.5">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => void moveScreen(idx, -1)}
                            className="p-1 rounded border border-zinc-200 bg-white text-zinc-600 disabled:opacity-30 cursor-pointer"
                            title="Geser naik"
                            aria-label={`Geser ${scr.name} naik`}
                          >
                            <ArrowUp className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === screens.length - 1}
                            onClick={() => void moveScreen(idx, 1)}
                            className="p-1 rounded border border-zinc-200 bg-white text-zinc-600 disabled:opacity-30 cursor-pointer"
                            title="Geser turun"
                            aria-label={`Geser ${scr.name} turun`}
                          >
                            <ArrowDown className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              const nextScroll = scr.scrollDirection === 'vertical' ? 'none' : 'vertical';
                              try {
                                await apiFetch(`/api/studies/${studyId}/prototype/screens/${scr.id}`, {
                                  method: 'PATCH',
                                  body: JSON.stringify({ scrollDirection: nextScroll }),
                                });
                                refreshPrototype();
                              } catch (err) {
                                toast(
                                  err instanceof ApiError ? err.message : 'Gagal mengubah mode scroll',
                                  'error',
                                );
                              }
                            }}
                            className={`px-2 py-0.5 text-[10.5px] rounded border cursor-pointer ${
                              scr.scrollDirection === 'vertical'
                                ? 'bg-zinc-900 text-white border-zinc-900'
                                : 'bg-white text-zinc-600 border-zinc-200'
                            }`}
                          >
                            Scroll
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteScreenTarget(scr)}
                            className="ml-auto p-1 rounded border border-zinc-200 bg-white text-zinc-500 hover:text-rose-700 cursor-pointer"
                            aria-label={`Hapus screen ${scr.name}`}
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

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
                      onClick={() =>
                        updateStudyField(
                          'profileFields',
                          studyDraft.profileFields.filter((_, i) => i !== idx),
                        )
                      }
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

        {/* STEP 2: TASK + VISUAL CANVAS */}
        {step === 2 && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left 60% */}
            <div className="lg:col-span-7 space-y-4">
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
                  onClick={() => addMissionMutation.mutate()}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-dashed border-zinc-300 text-zinc-700 hover:bg-zinc-50 disabled:opacity-50 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {addMissionMutation.isPending ? 'Menambahkan...' : 'Tambah Task'}
                </button>
              </div>

              {missionDraft ? (
                <>
                  <div className="bg-white border border-zinc-200 rounded-lg p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="text-sm font-semibold text-zinc-900">
                        Skenario Task {missionDraft.orderIndex}
                      </h2>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              if (missionDirty) await saveMissionMutation.mutateAsync(missionDraft);
                              const res = await apiFetch<{ directTargetUrl?: string; welcomePreviewUrl: string }>(
                                `/api/studies/${studyId}/preview`,
                                { method: 'POST', body: JSON.stringify({ missionId: missionDraft.id }) },
                              );
                              window.open(res.directTargetUrl || res.welcomePreviewUrl, '_blank', 'noopener');
                            } catch (err) {
                              toast(
                                err instanceof ApiError ? err.message : 'Gagal membuka Uji Task',
                                'error',
                              );
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-zinc-200 bg-white text-violet-700 hover:bg-violet-50 cursor-pointer"
                        >
                          <Play className="w-3 h-3" />
                          Uji Task Ini
                        </button>
                        <button
                          type="button"
                          onClick={() => duplicateMissionMutation.mutate(missionDraft.id)}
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
                      <label className="block text-xs font-medium text-zinc-700 mb-1">
                        Judul Task
                      </label>
                      <input
                        type="text"
                        value={missionDraft.title}
                        onChange={(e) => updateMissionField('title', e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-zinc-200 rounded-md"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-zinc-700 mb-1">
                        Konteks Awal
                        <TooltipIcon text="Cerita situasi awal bagi responden. Terbuka default di Mission Bar." />
                      </label>
                      <textarea
                        rows={2}
                        value={missionDraft.contextText}
                        onChange={(e) => updateMissionField('contextText', e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-zinc-200 rounded-md"
                      />
                    </div>
                    <div>
                      {(() => {
                        const words = countWords(missionDraft.instruction);
                        return (
                          <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                            <label className="block text-xs font-medium text-zinc-700">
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
                                    words > 20 ? 'text-amber-700 font-medium' : 'text-zinc-400'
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
                        className="w-full px-3 py-2 text-sm border border-zinc-200 rounded-md"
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
                        className="w-full px-3 py-2 text-sm border border-zinc-200 rounded-md"
                      />
                    </div>
                  </div>

                  {/* Screen & Success Target Card */}
                  <div className="bg-white border border-zinc-200 rounded-lg p-5 space-y-4">
                    <h3 className="text-sm font-semibold text-zinc-900">Screen & Target Sukses</h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-zinc-700 mb-1">
                          Screen Mulai
                        </label>
                        <select
                          value={missionDraft.startUrl}
                          onChange={(e) => {
                            updateMissionField('startUrl', e.target.value);
                            setActiveScreenId(e.target.value);
                          }}
                          className="w-full px-3 py-2 text-xs border border-zinc-200 rounded-md bg-white"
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
                        <label className="block text-xs font-medium text-zinc-700 mb-1">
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
                          className="w-full px-3 py-2 text-xs border border-zinc-200 rounded-md bg-white"
                        >
                          <option value="screen_reached">Sampai di Screen</option>
                          <option value="hotspot_click">Klik Hotspot Tertentu</option>
                          <option value="manual">Tombol Selesai Manual</option>
                        </select>
                      </div>
                    </div>

                    {missionDraft.successType === 'screen_reached' && (
                      <div>
                        <label className="block text-xs font-medium text-zinc-700 mb-1">
                          Screen Tujuan
                        </label>
                        <select
                          value={missionDraft.successValue}
                          onChange={(e) => updateMissionField('successValue', e.target.value)}
                          className="w-full px-3 py-2 text-xs border border-zinc-200 rounded-md bg-white"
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
                        <label className="block text-xs font-medium text-zinc-700 mb-1">
                          Hotspot Target
                        </label>
                        <div className="flex items-center gap-2">
                          <div className="flex-1 px-3 py-2 text-xs border border-zinc-200 rounded-md bg-zinc-50 truncate">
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
                            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-zinc-200 bg-white hover:bg-zinc-50 cursor-pointer shrink-0"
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
                      if (!conflict) return null;
                      return (
                        <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-800">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span>{conflict}</span>
                        </div>
                      );
                    })()}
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
                      <div className="border border-zinc-200 rounded-md p-3 space-y-2">
                        <label className="flex items-center justify-between cursor-pointer font-medium text-zinc-900">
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
                            className="accent-zinc-900"
                          />
                        </label>
                        {cfg.strictGuardEnabled && (
                          <div className="space-y-2 pt-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-zinc-600">
                                {cfg.blockedSelectors.length} hotspot diblokir
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setRightPanelTab('canvas');
                                  setPickMode({ type: 'guardrail_hotspot' });
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-zinc-200 bg-white hover:bg-zinc-50 cursor-pointer"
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
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 cursor-pointer"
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

                      <div className="border border-zinc-200 rounded-md p-3 space-y-2">
                        <label className="flex items-center justify-between cursor-pointer font-medium text-zinc-900">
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
                            className="accent-zinc-900"
                          />
                        </label>
                        {cfg.smartFrictionEnabled && (
                          <div className="grid grid-cols-2 gap-2 pt-1">
                            <div>
                              <label className="block text-zinc-600 mb-1">Batas Missclick</label>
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
                                className="w-full px-2 py-1 border border-zinc-200 rounded tabular-nums"
                              />
                            </div>
                            <div>
                              <label className="block text-zinc-600 mb-1">Idle Hint (dtk)</label>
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
                                className="w-full px-2 py-1 border border-zinc-200 rounded tabular-nums"
                              />
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="border border-zinc-200 rounded-md p-3 space-y-2">
                        <label className="flex items-center justify-between cursor-pointer font-medium text-zinc-900">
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
                            className="accent-zinc-900"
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
                                  className={`px-2 py-1 rounded border cursor-pointer ${
                                    allowed
                                      ? 'bg-zinc-900 text-white border-zinc-900'
                                      : 'bg-white text-zinc-600 border-zinc-200'
                                  }`}
                                >
                                  {s.orderIndex}. {s.name}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center justify-between border border-zinc-200 rounded-md p-3">
                        <label className="flex items-center gap-2 cursor-pointer font-medium text-zinc-900">
                          <input
                            type="checkbox"
                            checked={cfg.visualHintEnabled}
                            onChange={(e) =>
                              updateMissionField('guardrailConfig', {
                                ...cfg,
                                visualHintEnabled: e.target.checked,
                              })
                            }
                            className="accent-zinc-900"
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
                            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-zinc-200 bg-white hover:bg-zinc-50 cursor-pointer"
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
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={missionDraft.postSeqEnabled}
                          onChange={(e) => updateMissionField('postSeqEnabled', e.target.checked)}
                          className="accent-zinc-900"
                        />
                        Tanyakan skor kemudahan (SEQ 1–7)
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={missionDraft.postTextEnabled}
                          onChange={(e) => updateMissionField('postTextEnabled', e.target.checked)}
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

            {/* Right 40% — Sticky Visual Canvas & Mission Bar Preview */}
            <div className="lg:col-span-5 sticky top-28 space-y-3">
              <div className="inline-flex rounded-md border border-zinc-200 p-0.5 bg-white">
                <button
                  type="button"
                  onClick={() => setRightPanelTab('canvas')}
                  className={`px-3 py-1 text-xs font-medium rounded cursor-pointer ${
                    rightPanelTab === 'canvas' ? 'bg-zinc-900 text-white' : 'text-zinc-600'
                  }`}
                >
                  Kanvas & Hotspot
                </button>
                <button
                  type="button"
                  onClick={() => setRightPanelTab('preview')}
                  className={`inline-flex items-center gap-1 px-3 py-1 text-xs font-medium rounded cursor-pointer ${
                    rightPanelTab === 'preview' ? 'bg-zinc-900 text-white' : 'text-zinc-600'
                  }`}
                >
                  <Eye className="w-3 h-3" />
                  Preview Bar
                </button>
              </div>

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
                  flowHealth={analyzePrototypeFlow(screens, hotspots, studyDraft.missions)}
                  onCreateHotspot={async (input) => {
                    try {
                      await apiFetch(`/api/studies/${studyId}/prototype/hotspots`, {
                        method: 'POST',
                        body: JSON.stringify(input),
                      });
                      refreshPrototype();
                      toast('Hotspot ditambahkan');
                    } catch (err) {
                      toast(
                        err instanceof ApiError ? err.message : 'Gagal menambahkan hotspot',
                        'error',
                      );
                    }
                  }}
                  onUpdateHotspot={async (hotspotId, patch) => {
                    try {
                      await apiFetch(`/api/studies/${studyId}/prototype/hotspots/${hotspotId}`, {
                        method: 'PATCH',
                        body: JSON.stringify(patch),
                      });
                      refreshPrototype();
                    } catch (err) {
                      toast(
                        err instanceof ApiError ? err.message : 'Gagal memperbarui hotspot',
                        'error',
                      );
                    }
                  }}
                  onDeleteHotspot={async (hotspotId) => {
                    try {
                      await apiFetch(`/api/studies/${studyId}/prototype/hotspots/${hotspotId}`, {
                        method: 'DELETE',
                      });
                      refreshPrototype();
                      toast('Hotspot dihapus');
                    } catch (err) {
                      toast(
                        err instanceof ApiError ? err.message : 'Gagal menghapus hotspot',
                        'error',
                      );
                    }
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
                  <div key={idx} className="border border-zinc-200 rounded-md p-3 space-y-2 text-xs">
                    <div className="flex items-center gap-2">
                      <select
                        value={q.questionType}
                        onChange={(e) => {
                          const next = [...questionsDraft];
                          next[idx] = { ...q, questionType: e.target.value as SurveyQuestionType };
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
        {step === 4 && (
          <div className="max-w-2xl space-y-4">
            <div className="bg-white border border-zinc-200 rounded-lg p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-zinc-900">Kesiapan Studi Prototype</h2>
                  <p className="text-xs text-zinc-500 mt-0.5 tabular-nums">
                    {screens.length} screen • {studyDraft.missions.length} task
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
                <li className="py-2.5 flex items-center justify-between">
                  <span className="inline-flex items-center gap-2 text-zinc-700">
                    {screens.length > 0 ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-rose-700" />
                    )}
                    Minimal 1 screen prototype tersedia
                  </span>
                  {screens.length === 0 && (
                    <button
                      type="button"
                      onClick={() => setStep(1)}
                      className="underline font-medium cursor-pointer"
                    >
                      Impor
                    </button>
                  )}
                </li>
                <li className="py-2.5 flex items-center justify-between">
                  <span className="inline-flex items-center gap-2 text-zinc-700">
                    {studyDraft.missions.length > 0 ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-rose-700" />
                    )}
                    Minimal 1 task tersedia
                  </span>
                  {studyDraft.missions.length === 0 && (
                    <button
                      type="button"
                      onClick={() => setStep(2)}
                      className="underline font-medium cursor-pointer"
                    >
                      Buat Task
                    </button>
                  )}
                </li>
              </ul>
            </div>

            <div className="bg-white border border-zinc-200 rounded-lg p-5 space-y-3">
              <h3 className="text-sm font-semibold text-zinc-900">Tautan & Sebar Responden</h3>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  readOnly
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
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                >
                  {step4Copied ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                  {step4Copied ? 'Tersalin' : 'Salin'}
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={async () => {
                    const estMinutes = Math.max(3, studyDraft.missions.length * 2);
                    const msg = `Halo! Mohon bantuannya untuk mengikuti uji coba prototype "${studyDraft.title}" (~${estMinutes} menit).\n\nSilakan buka tautan berikut:\n${studyDraft.shareUrl}\n\nTerima kasih!`;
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
        )}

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

      {anyDirty && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] sm:w-auto justify-between bg-zinc-900/95 backdrop-blur-sm border border-zinc-800 text-white rounded-lg px-4 py-2.5 flex items-center gap-4 text-xs shadow-lg utest-scale-in">
          <span>Ada perubahan belum disimpan</span>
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

      <ConfirmDialog
        open={Boolean(deleteScreenTarget)}
        title="Hapus Screen"
        message={`Screen "${deleteScreenTarget?.name ?? ''}" beserta hotspot di dalamnya akan dihapus permanen.`}
        loading={deletingScreen}
        onCancel={() => setDeleteScreenTarget(null)}
        onConfirm={async () => {
          if (!deleteScreenTarget) return;
          setDeletingScreen(true);
          try {
            await apiFetch(`/api/studies/${studyId}/prototype/screens/${deleteScreenTarget.id}`, {
              method: 'DELETE',
            });
            refreshPrototype();
            setDeleteScreenTarget(null);
            toast('Screen dihapus');
          } catch (err) {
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
