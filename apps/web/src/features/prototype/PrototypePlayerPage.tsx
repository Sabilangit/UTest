import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  ChevronDown,
  ChevronUp,
  CornerUpLeft,
  HelpCircle,
  KeyRound,
  Lightbulb,
  Monitor,
  Pin,
  RotateCcw,
  ShieldAlert,
  Smartphone,
  X,
} from 'lucide-react';
import {
  PARTICIPANT_PIN_CHIPS,
  formatCompactInstruction,
  getViewportBucket,
  normalizeGuardrailConfig,
  parseRichInstruction,
  screenPageUrl,
  type HintSource,
  type MissionGuardrailConfig,
  type MissionSuccessType,
  type PrototypeConfig,
  type PrototypeHotspotDto,
  type PrototypeScreenDto,
  type RichInlineToken,
} from '@utest/shared';
import { apiFetch } from '../../api/client.js';
import { EmptyState } from '../../components/EmptyState.js';
import {
  PrototypePanelTourCard,
  buildParticipantButtonGuideItems,
  hasSeenProtoTour,
  markProtoTourSeen,
  type GuideButtonKey,
} from '../../components/participant/ParticipantButtonGuide.js';
import { PrototypePostTaskModal } from './components/PrototypePostTaskModal.js';
import {
  getEffectiveScrollDirection,
  PrototypeInteractiveStage,
  type HotspotTriggerMeta,
  type MissClickMeta,
} from './components/PrototypeInteractiveStage.js';
import {
  buildScreenLookups,
  createInitialRuntimeState,
  executeHotspotInRuntime,
  revertTransientState,
  type PrototypeRuntimeState,
} from './engine/prototypeRuntime.js';
import {
  clearParticipantResumeSession,
  saveParticipantResumeSession,
} from '../../utils/participant-session.js';
import { preloadPostTaskFlow } from '../../utils/routePreload.js';

interface PlayerMission {
  id: string;
  orderIndex: number;
  title: string;
  contextText: string;
  instruction: string;
  hintText: string;
  guardrailConfig: MissionGuardrailConfig;
  configVersion?: string;
  startUrl: string;
  successType: MissionSuccessType;
  successValue: string;
  postSeqEnabled: boolean;
  postSeqPrompt: string;
  postTextEnabled: boolean;
  postTextPrompt: string;
}

interface PrototypePlayerConfigResponse {
  isPreview: boolean;
  sessionToken: string;
  status: string;
  currentMissionIndex: number;
  nextReplayChunkIndex?: number;
  studyTitle: string;
  prototypeConfig: PrototypeConfig;
  enableClickTracking: boolean;
  enableSessionReplay: boolean;
  enableSus: boolean;
  demoAccount: {
    enabled: boolean;
    label: string;
    email: string;
    password: string;
    note: string;
  };
  missions: PlayerMission[];
  screens: PrototypeScreenDto[];
  hotspots: PrototypeHotspotDto[];
  usedHint: boolean;
  hintSource: HintSource;
  returnUrl: string;
}

interface PendingClickEvent {
  missionId: string | null;
  pageUrl: string;
  viewportBucket: 'desktop' | 'tablet' | 'mobile';
  xPct: number;
  yPct: number;
  pageX: number;
  pageY: number;
  docW: number;
  docH: number;
  isWrongClick: boolean;
  isRageClick: boolean;
  isDeadClick: boolean;
  cssSelector: string;
  elementTag: string;
  elementText: string;
  timestampMs: number;
}

function uint8ToBase64(bytes: Uint8Array): string {
  const CHUNK = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += CHUNK) {
    parts.push(String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + CHUNK))));
  }
  return btoa(parts.join(''));
}

function sendBeaconJson(url: string, body: unknown) {
  const payload = JSON.stringify(body);
  if (navigator.sendBeacon) {
    const ok = navigator.sendBeacon(url, new Blob([payload], { type: 'application/json' }));
    if (ok) return;
  }
  fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: payload,
    keepalive: true,
  }).catch(() => {});
}

function renderProtoInlineTokens(tokens: RichInlineToken[], keyPrefix: string) {
  return tokens.map((tok, i) => {
    if (tok.type === 'text') return <span key={`${keyPrefix}-${i}`}>{tok.value}</span>;
    if (tok.type === 'bold') {
      return (
        <strong key={`${keyPrefix}-${i}`} className="font-semibold text-ios-ink">
          {tok.value}
        </strong>
      );
    }
    return (
      <code
        key={`${keyPrefix}-${i}`}
        className="px-1.5 py-0.5 mx-0.5 rounded bg-ios-fill border border-ios-sep font-mono text-[12px] text-ios-ink"
      >
        {tok.value}
      </code>
    );
  });
}

function RichProtoText({ text, keyPrefix }: { text: string; keyPrefix: string }) {
  const blocks = parseRichInstruction(text);
  if (blocks.length === 0) return null;
  const nodes: React.ReactNode[] = [];
  let i = 0;
  while (i < blocks.length) {
    const b = blocks[i];
    if (b.kind === 'paragraph') {
      nodes.push(
        <div key={`${keyPrefix}-p-${i}`} className={nodes.length > 0 ? 'mt-2' : undefined}>
          {renderProtoInlineTokens(b.tokens, `${keyPrefix}-p${i}`)}
        </div>,
      );
      i += 1;
      continue;
    }
    const isOrdered = Boolean(b.marker);
    const items: React.ReactNode[] = [];
    while (
      i < blocks.length &&
      blocks[i].kind === 'bullet' &&
      Boolean(blocks[i].marker) === isOrdered
    ) {
      items.push(
        <li key={`${keyPrefix}-li-${i}`}>
          {renderProtoInlineTokens(blocks[i].tokens, `${keyPrefix}-b${i}`)}
        </li>,
      );
      i += 1;
    }
    nodes.push(
      isOrdered ? (
        <ol key={`${keyPrefix}-ol-${i}`} className="list-decimal pl-5 mt-2 space-y-1">
          {items}
        </ol>
      ) : (
        <ul key={`${keyPrefix}-ul-${i}`} className="list-disc pl-5 mt-2 space-y-1">
          {items}
        </ul>
      ),
    );
  }
  return <>{nodes}</>;
}

export function PrototypePlayerPage() {
  const { shortCode = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();
  const sessionToken = searchParams.get('sessionToken') || '';
  const singleTaskMode = searchParams.get('singleTask') === '1';

  const { data: config, isLoading, isError } = useQuery({
    queryKey: ['prototype-player-config', sessionToken],
    queryFn: () =>
      apiFetch<PrototypePlayerConfigResponse>(
        `/api/public/prototype/config?sessionToken=${encodeURIComponent(sessionToken)}`,
      ),
    enabled: Boolean(sessionToken),
    staleTime: 5 * 60_000,
  });

  const [missionIdx, setMissionIdx] = useState(0);
  const [taskStarted, setTaskStarted] = useState(false);
  const [runtime, setRuntime] = useState<PrototypeRuntimeState>(() =>
    createInitialRuntimeState(null),
  );
  const transientSnapshotsRef = useRef<Map<string, Record<string, string>>>(new Map());

  const currentScreenId = runtime.currentScreenId;
  const overlayScreenId =
    runtime.overlayStack[runtime.overlayStack.length - 1]?.screenId ?? null;

  // Mobile drawer state (desktop uses always-visible Maze split-screen left pane)
  const [mobileSheetExpanded, setMobileSheetExpanded] = useState(false);

  // Task panel UI state
  const [livePulse, setLivePulse] = useState<{ text: string; tone: 'success' | 'info' } | null>(
    null,
  );
  const [pinOpen, setPinOpen] = useState(false);
  const [pinCapturedAtMs, setPinCapturedAtMs] = useState(0);
  const [pinChip, setPinChip] = useState('');
  const [pinNoteDraft, setPinNoteDraft] = useState('');
  const [pinCount, setPinCount] = useState(0);
  const [reachedCheckpointCount, setReachedCheckpointCount] = useState(0);
  const [ctxOpen, setCtxOpen] = useState(true);
  const [hintOpen, setHintOpen] = useState(false);
  const [demoOpen, setDemoOpen] = useState(false);
  const [spotlightHotspotId, setSpotlightHotspotId] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState('');
  const [offPathVisible, setOffPathVisible] = useState(false);
  const [lastValidScreenId, setLastValidScreenId] = useState<string | null>(null);
  const [successBanner, setSuccessBanner] = useState(false);
  const [postModal, setPostModal] = useState<{ status: 'success' | 'give_up' } | null>(null);
  const [seqScore, setSeqScore] = useState<number | null>(null);
  const [feedbackText, setFeedbackText] = useState('');
  const [feedbackTags, setFeedbackTags] = useState<string[]>([]);
  const [submittingState, setSubmittingState] = useState(false);
  const [singlePreviewDone, setSinglePreviewDone] = useState(false);
  const [missRipple, setMissRipple] = useState<{ x: number; y: number; key: number } | null>(null);
  const [hotspotFlash, setHotspotFlash] = useState(false);
  const [showDeviceFrame, setShowDeviceFrame] = useState(true);
  const [skipConfirm, setSkipConfirm] = useState(false);
  const [copiedDemoField, setCopiedDemoField] = useState<'email' | 'pass' | null>(null);
  const [tourOpen, setTourOpen] = useState(false);
  const [tourStepIdx, setTourStepIdx] = useState(0);

  const skipTimerRef = useRef<number | null>(null);
  const livePulseTimerRef = useRef<number | null>(null);
  const hotspotFlashTimerRef = useRef<number | null>(null);
  const preloadedUrlsRef = useRef<Set<string>>(new Set());
  const decodedUrlsRef = useRef<Set<string>>(new Set());

  // Telemetry refs
  const missionStartMsRef = useRef<number>(Date.now());
  const missionEndedMsRef = useRef<number | null>(null);
  const reachedCheckpointsRef = useRef<Map<string, number>>(new Map());
  const checkpointRevisionRef = useRef(0);
  const clickCountRef = useRef(0);
  const wrongClickCountRef = useRef(0);
  const offPathCountRef = useRef(0);
  const rageClickCountRef = useRef(0);
  const deadClickCountRef = useRef(0);
  const usedHintRef = useRef(false);
  const hintSourceRef = useRef<HintSource>('none');
  const hintUsedAtRef = useRef<number | null>(null);
  const recentMissClicksRef = useRef<{ x: number; y: number; ts: number }[]>([]);
  const clickQueueRef = useRef<PendingClickEvent[]>([]);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const idleTimerRef = useRef<number | null>(null);
  const replayStopRef = useRef<(() => void) | null>(null);
  const replayFlushRef = useRef<((sync?: boolean) => void) | null>(null);

  const lookups = useMemo(() => buildScreenLookups(config?.screens ?? []), [config?.screens]);
  const { screensById, screensByFigmaId, sectionFirstScreenId } = lookups;
  const primaryScreens = useMemo(
    () => (config?.screens ?? []).filter((s) => !s.screenKind || s.screenKind === 'screen'),
    [config?.screens],
  );
  const hotspotsByScreen = useMemo(() => {
    const map = new Map<string, PrototypeHotspotDto[]>();
    for (const h of config?.hotspots ?? []) {
      const list = map.get(h.screenId) ?? [];
      list.push(h);
      map.set(h.screenId, list);
    }
    return map;
  }, [config?.hotspots]);

  const activeMission = config?.missions[missionIdx] ?? null;
  const activeCfg = activeMission
    ? normalizeGuardrailConfig(activeMission.guardrailConfig)
    : null;

  const flushClicks = useCallback(() => {
    if (!config || config.isPreview || clickQueueRef.current.length === 0) {
      clickQueueRef.current = [];
      return;
    }
    const batch = clickQueueRef.current.splice(0, 100);
    sendBeaconJson('/api/public/ingest/clicks', {
      sessionToken: config.sessionToken,
      events: batch,
    });
  }, [config]);

  const initMission = useCallback((idx: number, cfgData: PrototypePlayerConfigResponse) => {
    const m = cfgData.missions[idx];
    if (!m) return;
    const primaryList = cfgData.screens.filter((s) => !s.screenKind || s.screenKind === 'screen');
    const startId =
      primaryList.find((s) => s.id === m.startUrl)?.id ?? primaryList[0]?.id ?? cfgData.screens[0]?.id ?? null;
    const screenMap = new Map(cfgData.screens.map((s) => [s.id, s]));

    setMissionIdx(idx);
    setTaskStarted(false);
    setRuntime(
      createInitialRuntimeState(startId, cfgData.prototypeConfig?.initialVariables, screenMap),
    );
    transientSnapshotsRef.current.clear();
    setMobileSheetExpanded(false);
    setPinOpen(false);
    setPinChip('');
    setPinNoteDraft('');
    setPinCount(0);
    setLivePulse(null);
    setCtxOpen(true);
    setHintOpen(false);
    setDemoOpen(false);
    setSpotlightHotspotId(null);
    setToastMsg('');
    setOffPathVisible(false);
    setLastValidScreenId(startId);
    setSuccessBanner(false);
    setPostModal(null);
    setSeqScore(null);
    setFeedbackText('');
    setFeedbackTags([]);
    setSinglePreviewDone(false);
    setSkipConfirm(false);
    setTourOpen(idx === 0 && !hasSeenProtoTour());
    setTourStepIdx(0);
    setHotspotFlash(false);
    if (hotspotFlashTimerRef.current !== null) {
      window.clearTimeout(hotspotFlashTimerRef.current);
      hotspotFlashTimerRef.current = null;
    }

    missionStartMsRef.current = Date.now();
    missionEndedMsRef.current = null;
    reachedCheckpointsRef.current = new Map();
    checkpointRevisionRef.current = 0;
    setReachedCheckpointCount(0);
    clickCountRef.current = 0;
    wrongClickCountRef.current = 0;
    offPathCountRef.current = 0;
    rageClickCountRef.current = 0;
    deadClickCountRef.current = 0;
    usedHintRef.current = false;
    hintSourceRef.current = 'none';
    hintUsedAtRef.current = null;
    recentMissClicksRef.current = [];
  }, []);

  const handleStartTask = () => {
    if (tourOpen) {
      setTourOpen(false);
      markProtoTourSeen();
    }
    missionStartMsRef.current = Date.now();
    missionEndedMsRef.current = null;
    setTaskStarted(true);
    setMobileSheetExpanded(false);
  };

  // Initial setup when config arrives
  useEffect(() => {
    if (!config) return;
    if (!config.isPreview && shortCode && config.sessionToken) {
      saveParticipantResumeSession(shortCode, {
        sessionToken: config.sessionToken,
        participantName: '',
      });
    }
    initMission(
      Math.min(config.currentMissionIndex, Math.max(0, config.missions.length - 1)),
      config,
    );
    return () => {
      if (skipTimerRef.current !== null) window.clearTimeout(skipTimerRef.current);
      if (livePulseTimerRef.current !== null) window.clearTimeout(livePulseTimerRef.current);
    };
  }, [config, shortCode, initMission]);

  // Prioritized screen image preloader + GPU decode queue (1-hop -> 2-hop -> next task)
  useEffect(() => {
    if (!config || !currentScreenId) return;
    const orderedUrls: string[] = [];
    const seen = new Set<string>();
    const enqueueUrl = (url?: string) => {
      if (!url || seen.has(url) || preloadedUrlsRef.current.has(url)) return;
      seen.add(url);
      orderedUrls.push(url);
    };

    const oneHopIds: string[] = [];
    const curHotspots = hotspotsByScreen.get(currentScreenId) ?? [];
    for (const hs of curHotspots) {
      if (hs.targetScreenId) {
        oneHopIds.push(hs.targetScreenId);
        enqueueUrl(screensById.get(hs.targetScreenId)?.imageUrl);
      }
      if (hs.actionPayload?.targetVariantScreenId) {
        enqueueUrl(screensById.get(hs.actionPayload.targetVariantScreenId)?.imageUrl);
      }
      for (const step of hs.actionPayload?.actions ?? []) {
        if (step.targetScreenId) {
          oneHopIds.push(step.targetScreenId);
          enqueueUrl(screensById.get(step.targetScreenId)?.imageUrl);
        }
        if (step.targetVariantScreenId) {
          enqueueUrl(screensById.get(step.targetVariantScreenId)?.imageUrl);
        }
      }
    }
    // Preload all interactive variant sprites & scroll/fixed layers for instant 0ms swaps
    for (const s of config.screens) {
      if (s.screenKind === 'variant' || s.screenKind === 'layer') {
        enqueueUrl(s.imageUrl);
      }
    }
    for (const nextId of oneHopIds) {
      const twoHopHotspots = hotspotsByScreen.get(nextId) ?? [];
      for (const hs of twoHopHotspots) {
        if (hs.targetScreenId) {
          enqueueUrl(screensById.get(hs.targetScreenId)?.imageUrl);
        }
      }
    }
    const nextMission = config.missions[missionIdx + 1];
    if (nextMission?.startUrl) {
      enqueueUrl(screensById.get(nextMission.startUrl)?.imageUrl);
    }

    if (orderedUrls.length === 0) return;

    let cancelled = false;
    let cursor = 0;
    const CONCURRENCY = 3;

    const loadNext = () => {
      if (cancelled || cursor >= orderedUrls.length) return;
      const url = orderedUrls[cursor++];
      preloadedUrlsRef.current.add(url);
      const img = new Image();
      img.decoding = 'async';
      img.src = url;
      const finish = () => {
        if (!cancelled) loadNext();
      };
      if (typeof img.decode === 'function') {
        img
          .decode()
          .then(() => {
            decodedUrlsRef.current.add(url);
          })
          .catch(() => {})
          .finally(finish);
      } else {
        img.onload = () => {
          decodedUrlsRef.current.add(url);
          finish();
        };
        img.onerror = finish;
      }
    };

    for (let i = 0; i < Math.min(CONCURRENCY, orderedUrls.length); i += 1) {
      loadNext();
    }

    return () => {
      cancelled = true;
    };
  }, [config, currentScreenId, hotspotsByScreen, screensById, missionIdx]);

  // Preload PostSurvey / ThankYou page chunk and study survey data during the final task
  useEffect(() => {
    if (!config || config.missions.length === 0) return;
    if (missionIdx < config.missions.length - 1) return;
    const needsSurvey = config.returnUrl.includes('/survey');
    return preloadPostTaskFlow(queryClient, shortCode, needsSurvey);
  }, [config, missionIdx, queryClient, shortCode]);

  // Periodic click flush
  useEffect(() => {
    const timer = window.setInterval(() => flushClicks(), 4000);
    const onHide = () => {
      if (document.visibilityState === 'hidden') {
        flushClicks();
        replayFlushRef.current?.(true);
      }
    };
    window.addEventListener('visibilitychange', onHide);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('visibilitychange', onHide);
      flushClicks();
    };
  }, [flushClicks]);

  // Lazy rrweb session replay for prototype stage (sampled + non-blocking async gzip)
  useEffect(() => {
    if (!config || config.isPreview || !config.enableSessionReplay) return;
    let cancelled = false;
    let events: unknown[] = [];
    let chunkIndex = Math.max(0, config.nextReplayChunkIndex ?? 0);
    let flushTimer: number | null = null;

    (async () => {
      try {
        const [{ record }, { gzip, gzipSync }] = await Promise.all([
          import('rrweb'),
          import('fflate'),
        ]);
        if (cancelled) return;

        const dispatchChunk = (
          gz: Uint8Array,
          seqIdx: number,
          eventCount: number,
          hasFullSnapshot: boolean,
          firstTimestampMs: number,
          lastTimestampMs: number,
        ) => {
          sendBeaconJson('/api/public/ingest/replay', {
            sessionToken: config.sessionToken,
            chunkIndex: seqIdx,
            payloadGzipBase64: uint8ToBase64(gz),
            eventCount,
            hasFullSnapshot,
            firstTimestampMs,
            lastTimestampMs,
          });
        };

        const flushReplay = (sync = false) => {
          if (events.length === 0) return;
          const batch = events;
          events = [];
          const seqIdx = chunkIndex++;
          const firstTs = (batch[0] as { timestamp?: number }).timestamp ?? Date.now();
          const lastTs = (batch[batch.length - 1] as { timestamp?: number }).timestamp ?? firstTs;
          const hasFullSnapshot = batch.some((e) => (e as { type?: number }).type === 2);
          const jsonBytes = new TextEncoder().encode(JSON.stringify(batch));

          if (sync) {
            const gz = gzipSync(jsonBytes, { level: 6 });
            dispatchChunk(gz, seqIdx, batch.length, hasFullSnapshot, firstTs, lastTs);
          } else {
            gzip(jsonBytes, { level: 6 }, (err, gz) => {
              if (err || !gz) return;
              dispatchChunk(gz, seqIdx, batch.length, hasFullSnapshot, firstTs, lastTs);
            });
          }
        };

        replayFlushRef.current = flushReplay;
        const stop = record({
          emit(ev) {
            events.push(ev);
            if (events.length >= 60) flushReplay(false);
          },
          blockSelector: '#utest-proto-mission-bar, #utest-proto-mission-bar-mobile, #utest-proto-mission-drawer-mobile',
          maskAllInputs: true,
          sampling: {
            mousemove: 120,
            mouseInteraction: {
              MouseUp: false,
              MouseDown: false,
              ContextMenu: true,
              Focus: false,
              Blur: false,
              TouchStart: false,
              TouchEnd: false,
              Click: true,
              DblClick: true,
            },
            scroll: 250,
            media: 1000,
            input: 'last',
          },
          slimDOMOptions: {
            script: true,
            comment: true,
            headFavicon: true,
            headWhitespace: true,
            headMetaDescKeywords: true,
            headMetaSocial: true,
            headMetaRobots: true,
            headMetaHttpEquiv: true,
            headMetaAuthorship: true,
            headMetaVerification: true,
          },
        });
        replayStopRef.current = stop ?? null;
        flushTimer = window.setInterval(() => flushReplay(false), 6000);
      } catch {
        // Ignore replay init errors so participant flow never blocks
      }
    })();

    return () => {
      cancelled = true;
      if (flushTimer) window.clearInterval(flushTimer);
      replayFlushRef.current?.(true);
      replayStopRef.current?.();
    };
  }, [config]);

  const recordHintOpened = useCallback(
    (source: HintSource) => {
      setHintOpen(true);
      setMobileSheetExpanded(true);
      if (!usedHintRef.current) {
        usedHintRef.current = true;
        hintSourceRef.current = source;
        hintUsedAtRef.current = Date.now();
        if (config && !config.isPreview && activeMission) {
          sendBeaconJson('/api/public/sessions/mission-hint', {
            sessionToken: config.sessionToken,
            missionId: activeMission.id,
            source,
            timestampMs: hintUsedAtRef.current,
          });
        }
      }
      if (activeCfg?.visualHintEnabled) {
        const targetId =
          activeCfg.visualHintSelector ||
          (activeMission?.successType === 'hotspot_click' ? activeMission.successValue : '');
        if (targetId) setSpotlightHotspotId(targetId);
      }
    },
    [config, activeMission, activeCfg],
  );

  // Idle timer for Smart Friction (paused while reading briefing before clicking Mulai Task)
  const resetIdleTimer = useCallback(() => {
    if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    if (!taskStarted || !activeCfg?.smartFrictionEnabled || !activeCfg.idleHintSeconds || postModal) {
      return;
    }
    idleTimerRef.current = window.setTimeout(() => {
      recordHintOpened('auto_friction');
      setToastMsg('Butuh bantuan? Petunjuk dibuka otomatis.');
    }, activeCfg.idleHintSeconds * 1000);
  }, [taskStarted, activeCfg, postModal, recordHintOpened]);

  useEffect(() => {
    resetIdleTimer();
    return () => {
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    };
  }, [resetIdleTimer, currentScreenId]);

  const triggerTaskFinish = useCallback(
    (status: 'success' | 'give_up') => {
      if (postModal || successBanner || singlePreviewDone || !activeMission) return;
      // Freeze exact completion timestamp before the 500ms banner & SEQ (1-7) modal
      missionEndedMsRef.current = Date.now();
      if (status === 'success') {
        setPinOpen(false);
        setSuccessBanner(true);
        window.setTimeout(() => {
          setSuccessBanner(false);
          if (activeMission.postSeqEnabled || activeMission.postTextEnabled) {
            setPostModal({ status: 'success' });
          } else {
            void submitMissionAndAdvance('success', null, null, []);
          }
        }, 500);
      } else {
        if (activeMission.postSeqEnabled || activeMission.postTextEnabled) {
          setPostModal({ status: 'give_up' });
        } else {
          void submitMissionAndAdvance('give_up', null, null, []);
        }
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [postModal, successBanner, singlePreviewDone, activeMission],
  );

  const submitMissionAndAdvance = async (
    status: 'success' | 'give_up',
    seq: number | null,
    feedback: string | null,
    tags: string[] = [],
  ) => {
    if (!config || !activeMission) return;
    setSubmittingState(true);
    flushClicks();
    replayFlushRef.current?.();

    const endedAtMs = Math.max(
      missionStartMsRef.current,
      missionEndedMsRef.current ?? Date.now(),
    );
    const durationMs = taskStarted ? Math.max(0, endedAtMs - missionStartMsRef.current) : 0;
    const startedAtMs = taskStarted ? missionStartMsRef.current : undefined;
    const tracePayload =
      !config.isPreview &&
      activeMission.configVersion &&
      activeCfg &&
      activeCfg.checkpoints.length > 0
        ? {
            missionId: activeMission.id,
            configVersion: activeMission.configVersion,
            revision: Math.max(1, checkpointRevisionRef.current + 1),
            runnerReadyAtMs: missionStartMsRef.current,
            reached: Array.from(reachedCheckpointsRef.current.entries())
              .map(([checkpointId, timestampMs]) => ({
                checkpointId,
                timestampMs: Math.min(endedAtMs, Math.max(missionStartMsRef.current, timestampMs)),
              }))
              .slice(0, 10),
            outcome: status,
            endedAtMs,
          }
        : undefined;

    if (!config.isPreview) {
      let saved = false;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          await apiFetch('/api/public/sessions/mission-state', {
            method: 'POST',
            body: JSON.stringify({
              sessionToken: config.sessionToken,
              missionId: activeMission.id,
              status,
              startedAtMs,
              durationMs,
              clickCount: clickCountRef.current,
              wrongClickCount: wrongClickCountRef.current,
              offPathCount: offPathCountRef.current,
              rageClickCount: rageClickCountRef.current,
              deadClickCount: deadClickCountRef.current,
              usedHint: usedHintRef.current,
              hintSource: hintSourceRef.current,
              hintUsedAtMs: hintUsedAtRef.current,
              seqScore: seq,
              feedbackText: feedback,
              feedbackTags: tags,
              ...(tracePayload ? { trace: tracePayload } : {}),
            }),
          });
          saved = true;
          break;
        } catch {
          if (attempt < 2) {
            await new Promise((resolve) => window.setTimeout(resolve, 600 * (attempt + 1)));
          }
        }
      }
      if (!saved) {
        setSubmittingState(false);
        showToast('Gagal menyimpan hasil task. Periksa koneksi lalu coba kirim lagi.');
        return;
      }
    }

    setSubmittingState(false);
    setPostModal(null);

    if (config.isPreview && singleTaskMode) {
      setSinglePreviewDone(true);
      return;
    }

    const nextIdx = missionIdx + 1;
    if (nextIdx < config.missions.length) {
      initMission(nextIdx, config);
    } else {
      replayFlushRef.current?.(true);
      if (!config.isPreview && shortCode) {
        clearParticipantResumeSession(shortCode);
      }
      try {
        const ret = new URL(config.returnUrl, window.location.origin);
        if (ret.origin === window.location.origin && ret.pathname.startsWith('/t/')) {
          navigate(`${ret.pathname}${ret.search}${ret.hash}`, { replace: true });
          return;
        }
      } catch {
        // Fallback below
      }
      window.location.href = config.returnUrl;
    }
  };

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setMobileSheetExpanded(true);
    window.setTimeout(() => setToastMsg((prev) => (prev === msg ? '' : prev)), 3200);
  };

  const pulseProtoActivity = useCallback((text: string, tone: 'success' | 'info' = 'success') => {
    setLivePulse({ text, tone });
    if (livePulseTimerRef.current !== null) window.clearTimeout(livePulseTimerRef.current);
    livePulseTimerRef.current = window.setTimeout(() => {
      setLivePulse(null);
      livePulseTimerRef.current = null;
    }, 2200);
  }, []);

  const handlePinSubmit = () => {
    if (!config || !activeMission) return;
    const chip = pinChip.trim();
    const rawNote = pinNoteDraft.trim();
    const note = rawNote || chip;
    if (!note) return;

    const screenName = currentScreenId ? screensById.get(currentScreenId)?.name : '';
    if (!config.isPreview) {
      sendBeaconJson('/api/public/sessions/pin-note', {
        sessionToken: config.sessionToken,
        missionId: activeMission.id,
        note,
        chip,
        pageUrl: screenName ? `Screen: ${screenName}` : '',
        timestampMs: pinCapturedAtMs || Date.now(),
      });
    }
    setPinCount((c) => c + 1);
    setPinOpen(false);
    setPinChip('');
    setPinNoteDraft('');
    pulseProtoActivity('Momen ditandai ke replay', 'success');
  };

  const recordScreenCheckpoint = (screenId: string): boolean => {
    if (!activeCfg || activeCfg.checkpoints.length === 0) return true;
    const cps = activeCfg.checkpoints;
    const reached = reachedCheckpointsRef.current;
    const nowTs = Math.max(missionStartMsRef.current, Date.now());
    let updated = false;

    for (let i = 0; i < cps.length; i++) {
      const cp = cps[i];
      if (reached.has(cp.id)) continue;
      if (activeCfg.checkpointOrder === 'strict') {
        const prevUnfinished = cps
          .slice(0, i)
          .some((prev) => prev.required !== false && !reached.has(prev.id));
        if (prevUnfinished) continue;
      }
      if (
        cp.type === 'url_contains' &&
        (cp.value === screenId || cp.value === screenPageUrl(screenId))
      ) {
        reached.set(cp.id, nowTs);
        updated = true;
      }
    }

    if (updated) {
      checkpointRevisionRef.current += 1;
      setReachedCheckpointCount(reached.size);
    }

    if (!activeCfg.checkpointEnforce) return true;
    return cps.every((cp) => cp.required === false || reached.has(cp.id));
  };

  const handleScreenEnteredEffects = (targetScreenId: string, isOverlay: boolean) => {
    if (!isOverlay && activeCfg?.offPathGuardEnabled && activeCfg.allowedUrlPatterns.length > 0) {
      const isAllowed = activeCfg.allowedUrlPatterns.includes(targetScreenId);
      if (!isAllowed) {
        offPathCountRef.current++;
        setOffPathVisible(true);
        recordHintOpened('auto_off_path');
      } else {
        setOffPathVisible(false);
        setLastValidScreenId(targetScreenId);
      }
    }

    const checkpointsSatisfied = recordScreenCheckpoint(targetScreenId);

    if (
      activeMission?.successType === 'screen_reached' &&
      activeMission.successValue === targetScreenId
    ) {
      if (checkpointsSatisfied) {
        triggerTaskFinish('success');
      } else {
        showToast('Selesaikan langkah sebelumnya terlebih dahulu.');
      }
    }
  };

  const logStageClick = (
    screenId: string,
    clientX: number,
    clientY: number,
    surfaceRect: DOMRect | null | undefined,
    flags: { isWrongClick: boolean; isRageClick: boolean; isDeadClick: boolean },
    hotspot?: PrototypeHotspotDto,
  ) => {
    if (!config || !config.enableClickTracking || !screenId) return;
    const screen = screensById.get(screenId);
    const rect = surfaceRect ?? stageRef.current?.getBoundingClientRect();
    if (!rect || !screen || rect.width === 0 || rect.height === 0) return;

    const xPct = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
    const yPct = Math.max(0, Math.min(100, ((clientY - rect.top) / rect.height) * 100));

    clickQueueRef.current.push({
      missionId: activeMission?.id ?? null,
      pageUrl: screenPageUrl(screenId),
      viewportBucket: getViewportBucket(window.innerWidth),
      xPct,
      yPct,
      pageX: Math.round(clientX),
      pageY: Math.round(clientY),
      docW: screen.width,
      docH: screen.height,
      ...flags,
      cssSelector: hotspot ? `hotspot:${hotspot.id}` : '',
      elementTag: hotspot ? 'hotspot' : 'screen',
      elementText: hotspot?.label ?? '',
      timestampMs: Date.now(),
    });
  };

  const handleTriggerHotspot = (hs: PrototypeHotspotDto, meta: HotspotTriggerMeta) => {
    if (!taskStarted || postModal || successBanner || singlePreviewDone || !activeMission || !activeCfg) {
      return;
    }

    const trig = hs.triggerType || 'on_click';
    const isPassiveTrigger =
      trig === 'after_timeout' ||
      trig === 'on_hover' ||
      trig === 'mouse_enter' ||
      trig === 'mouse_leave';

    if (!isPassiveTrigger) {
      resetIdleTimer();
      clickCountRef.current++;

      // Strict Guard check
      if (activeCfg.strictGuardEnabled) {
        const isSuccessTarget =
          activeMission.successType === 'hotspot_click' && activeMission.successValue === hs.id;
        const blocked =
          !isSuccessTarget &&
          (activeCfg.strictGuardMode === 'block_list'
            ? activeCfg.blockedSelectors.includes(hs.id)
            : activeCfg.allowedSelectors.length > 0 && !activeCfg.allowedSelectors.includes(hs.id));

        if (blocked) {
          wrongClickCountRef.current++;
          logStageClick(
            meta.sourceScreenId,
            meta.clientX,
            meta.clientY,
            meta.surfaceRect,
            { isWrongClick: true, isRageClick: false, isDeadClick: false },
            hs,
          );
          showToast(activeCfg.strictGuardMessage || 'Ups, bukan tombol ini.');
          recordHintOpened('auto_strict_guard');
          return;
        }
      }

      logStageClick(
        meta.sourceScreenId,
        meta.clientX,
        meta.clientY,
        meta.surfaceRect,
        { isWrongClick: false, isRageClick: false, isDeadClick: false },
        hs,
      );
    }

    // Snapshot variants before transient hover/press so release can revert cleanly
    if (meta.transientKind) {
      transientSnapshotsRef.current.set(hs.id, { ...runtime.activeVariants });
    }

    const { nextState, effects } = executeHotspotInRuntime(runtime, hs, {
      screensById,
      screensByFigmaId,
      sectionFirstScreenId,
      sourceScreenId: meta.sourceScreenId,
      overrideInstanceNodeId: meta.overrideInstanceNodeId,
      currentScrollTop: stageRef.current?.scrollTop ?? 0,
      currentScrollLeft: stageRef.current?.scrollLeft ?? 0,
      transientKind: meta.transientKind,
      variableModes: config?.prototypeConfig?.variableModes,
    });
    setRuntime(nextState);

    if (
      !isPassiveTrigger &&
      activeMission.successType === 'hotspot_click' &&
      activeMission.successValue === hs.id
    ) {
      triggerTaskFinish('success');
      return;
    }

    for (const eff of effects) {
      if (eff.type === 'screen_entered') {
        handleScreenEnteredEffects(eff.screenId, eff.isOverlay);
        if (!eff.isOverlay && !eff.preserveScroll && stageRef.current) {
          stageRef.current.scrollTo({ top: 0, left: 0 });
        }
      } else if (eff.type === 'scroll_to' && stageRef.current) {
        const el = stageRef.current;
        el.scrollTo({
          left: (eff.xPct / 100) * el.scrollWidth,
          top: (eff.yPct / 100) * el.scrollHeight,
          behavior: 'smooth',
        });
      } else if (eff.type === 'restore_scroll' && stageRef.current) {
        stageRef.current.scrollTo({ top: eff.scrollTop, left: eff.scrollLeft });
      } else if (eff.type === 'open_url') {
        window.open(eff.url, '_blank', 'noopener,noreferrer');
        pulseProtoActivity('Tautan dibuka di tab baru', 'info');
      }
    }
  };

  const handleRevertTransient = (hotspotId: string) => {
    const snap = transientSnapshotsRef.current.get(hotspotId) ?? null;
    transientSnapshotsRef.current.delete(hotspotId);
    setRuntime((prev) => revertTransientState(prev, hotspotId, snap));
  };

  const handleStageMissClick = (meta: MissClickMeta) => {
    if (!taskStarted || postModal || successBanner || singlePreviewDone || !activeMission || !activeCfg) {
      return;
    }
    resetIdleTimer();
    clickCountRef.current++;
    deadClickCountRef.current++;

    const now = Date.now();
    recentMissClicksRef.current = recentMissClicksRef.current.filter((c) => now - c.ts <= 1000);
    recentMissClicksRef.current.push({ x: meta.clientX, y: meta.clientY, ts: now });

    const closeClicks = recentMissClicksRef.current.filter(
      (c) => Math.hypot(c.x - meta.clientX, c.y - meta.clientY) <= 40,
    );
    const isRage = closeClicks.length >= 3;
    if (isRage) {
      rageClickCountRef.current++;
      recentMissClicksRef.current = [];
    }

    const rect = meta.surfaceRect ?? stageRef.current?.getBoundingClientRect();
    if (rect && rect.width > 0 && rect.height > 0 && meta.screenId === currentScreenId) {
      setMissRipple({
        x: ((meta.clientX - rect.left) / rect.width) * 100,
        y: ((meta.clientY - rect.top) / rect.height) * 100,
        key: now,
      });
      window.setTimeout(() => setMissRipple((prev) => (prev?.key === now ? null : prev)), 450);
    }

    // Subtle Maze-style hotspot hint pulse on non-hotspot miss click (telemetry unchanged)
    setHotspotFlash(true);
    if (hotspotFlashTimerRef.current !== null) {
      window.clearTimeout(hotspotFlashTimerRef.current);
    }
    hotspotFlashTimerRef.current = window.setTimeout(() => {
      setHotspotFlash(false);
      hotspotFlashTimerRef.current = null;
    }, 650);

    logStageClick(meta.screenId, meta.clientX, meta.clientY, meta.surfaceRect, {
      isWrongClick: false,
      isRageClick: isRage,
      isDeadClick: true,
    });

    if (activeCfg.smartFrictionEnabled) {
      if (
        (isRage && activeCfg.triggerOnRageClick) ||
        deadClickCountRef.current >= activeCfg.deadClickThreshold ||
        (activeCfg.maxClicksBeforeHint > 0 && clickCountRef.current >= activeCfg.maxClicksBeforeHint)
      ) {
        recordHintOpened('auto_friction');
      }
    }
  };

  const startScreenId =
    (activeMission && primaryScreens.find((s) => s.id === activeMission.startUrl)?.id) ??
    primaryScreens[0]?.id ??
    config?.screens[0]?.id ??
    null;

  const hasHint = Boolean(
    activeMission &&
      (activeMission.hintText.trim() !== '' || Boolean(activeCfg?.visualHintEnabled)),
  );

  // Clean up ephemeral timers on unmount
  useEffect(() => {
    return () => {
      if (hotspotFlashTimerRef.current !== null) window.clearTimeout(hotspotFlashTimerRef.current);
      if (skipTimerRef.current !== null) window.clearTimeout(skipTimerRef.current);
      if (livePulseTimerRef.current !== null) window.clearTimeout(livePulseTimerRef.current);
    };
  }, []);

  // Keyboard shortcuts: R (restart screen), H (toggle hint), Esc (close overlay/drawer/pin)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!activeMission || postModal || singlePreviewDone || successBanner) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const target = e.target as HTMLElement | null;
      const isTyping =
        target != null &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (e.key === 'Escape') {
        if (tourOpen) {
          e.preventDefault();
          setTourOpen(false);
          markProtoTourSeen();
        } else if (overlayScreenId) {
          e.preventDefault();
          setRuntime((prev) => ({ ...prev, overlayStack: prev.overlayStack.slice(0, -1) }));
        } else if (pinOpen) {
          e.preventDefault();
          setPinOpen(false);
        } else if (mobileSheetExpanded) {
          e.preventDefault();
          setMobileSheetExpanded(false);
        }
        return;
      }

      if (isTyping || !taskStarted) return;

      const key = e.key.toLowerCase();
      if (key === 'r' && startScreenId) {
        e.preventDefault();
        setRuntime(
          createInitialRuntimeState(
            startScreenId,
            config?.prototypeConfig?.initialVariables,
            screensById,
          ),
        );
        setOffPathVisible(false);
        pulseProtoActivity('Kembali ke layar awal', 'info');
      } else if (key === 'h' && hasHint) {
        e.preventDefault();
        if (!hintOpen) {
          recordHintOpened('manual');
        } else {
          setHintOpen(false);
          setSpotlightHotspotId(null);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeMission,
    postModal,
    singlePreviewDone,
    successBanner,
    overlayScreenId,
    pinOpen,
    tourOpen,
    mobileSheetExpanded,
    taskStarted,
    startScreenId,
    hasHint,
    hintOpen,
    recordHintOpened,
    pulseProtoActivity,
    config?.prototypeConfig?.initialVariables,
    screensById,
  ]);

  const protoTourItems = useMemo(
    () =>
      buildParticipantButtonGuideItems({
        targetType: 'prototype',
        demoAccountEnabled: Boolean(config?.demoAccount?.enabled),
        hasAnyHint: hasHint,
        hasManualMission: activeMission?.successType === 'manual',
        hasContextText: Boolean(activeMission?.contextText.trim()),
      }),
    [config?.demoAccount?.enabled, hasHint, activeMission?.successType, activeMission?.contextText],
  );

  if (!sessionToken || isError) {
    return (
      <main className="mz-workspace min-h-dvh bg-mz-canvas flex items-center justify-center p-4">
        <div className="max-w-md w-full">
          <EmptyState
            icon={ShieldAlert}
            message="Sesi prototype tidak ditemukan atau sudah berakhir."
          />
        </div>
      </main>
    );
  }

  if (isLoading || !config) {
    return (
      <div className="mz-workspace min-h-dvh bg-mz-canvas grid grid-cols-1 md:grid-cols-[minmax(380px,42%)_1fr]">
        <div className="bg-mz-surface border-r border-mz-border p-10 space-y-4">
          <div className="h-1 w-full bg-mz-tile rounded-full" />
          <div className="h-7 w-2/3 bg-mz-tile animate-pulse rounded-lg" />
          <div className="h-4 w-full bg-mz-tile animate-pulse rounded" />
          <div className="h-4 w-4/5 bg-mz-tile animate-pulse rounded" />
        </div>
        <div className="hidden md:flex items-center justify-center bg-mz-canvas mz-dot-grid p-10">
          <div className="w-72 h-[540px] rounded-[40px] bg-mz-tile border border-mz-border animate-pulse" />
        </div>
      </div>
    );
  }

  const activeScreen = currentScreenId ? screensById.get(currentScreenId) ?? null : null;
  const isDesktopFrame =
    config.prototypeConfig.viewportPreset === 'desktop' ||
    (activeScreen ? activeScreen.width > activeScreen.height : false);
  const isRootScrollable = activeScreen ? getEffectiveScrollDirection(activeScreen) !== 'none' : false;
  const usePortraitFit = Boolean(activeScreen && !isDesktopFrame && !isRootScrollable);
  const portraitAspect =
    activeScreen && activeScreen.height > 0 ? activeScreen.width / activeScreen.height : 390 / 844;
  const portraitMaxWidthPx = activeScreen ? Math.max(360, Math.min(620, activeScreen.width)) : 390;
  const progressPct = Math.round(
    ((missionIdx + 1) / Math.max(1, config.missions.length)) * 100,
  );
  const compactInstr = activeMission
    ? formatCompactInstruction(activeMission.instruction) || activeMission.title
    : '';

  const previewStrip = config.isPreview ? (
    <div className="bg-violet-50 dark:bg-violet-950/50 border-b border-violet-200 dark:border-violet-800/60 px-6 md:px-10 py-1.5 flex items-center justify-between text-[11px] font-semibold text-violet-700 dark:text-violet-300 shrink-0">
      <span>MODE PREVIEW</span>
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => initMission(missionIdx, config)}
          className="inline-flex items-center gap-1 hover:underline cursor-pointer"
        >
          <RotateCcw className="w-3 h-3" aria-hidden="true" />
          Ulang
        </button>
        <button
          type="button"
          onClick={() => window.close()}
          className="hover:underline cursor-pointer"
        >
          Tutup
        </button>
      </div>
    </div>
  ) : null;

  const progressBar = (
    <div className="h-[3px] w-full bg-mz-border shrink-0">
      <div
        className="h-full bg-mz-accent transition-[width] duration-300"
        style={{ width: `${progressPct}%` }}
      />
    </div>
  );

  const isHotspotBlockedByGuard = (hs: PrototypeHotspotDto): boolean => {
    if (!activeCfg?.strictGuardEnabled || !activeMission) return false;
    const isSuccessTarget =
      activeMission.successType === 'hotspot_click' && activeMission.successValue === hs.id;
    if (isSuccessTarget) return false;
    return activeCfg.strictGuardMode === 'block_list'
      ? activeCfg.blockedSelectors.includes(hs.id)
      : activeCfg.allowedSelectors.length > 0 && !activeCfg.allowedSelectors.includes(hs.id);
  };

  const activeProtoTourItem = tourOpen
    ? (protoTourItems[Math.min(tourStepIdx, Math.max(0, protoTourItems.length - 1))] ?? null)
    : null;
  const tourHighlightCls = (key: GuideButtonKey) =>
    activeProtoTourItem?.id === key
      ? 'ring-2 ring-mz-accent ring-offset-2 ring-offset-mz-surface border-mz-accent'
      : '';
  const closeProtoTour = () => {
    setTourOpen(false);
    setTourStepIdx(0);
    markProtoTourSeen();
  };

  const renderContextBlock = (keyPrefix: string) =>
    activeMission && activeMission.contextText.trim() !== '' ? (
      <div
        className={`bg-[#F8FAFC] dark:bg-zinc-900/70 border border-mz-border border-l-[3px] border-l-mz-accent rounded-r-xl px-3.5 py-2.5 transition-shadow ${tourHighlightCls('context')}`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-mz-muted">
            Konteks Awal
          </span>
          <button
            type="button"
            onClick={() => setCtxOpen((v) => !v)}
            className="inline-flex items-center gap-0.5 text-[11px] text-mz-muted hover:text-mz-ink cursor-pointer"
          >
            {ctxOpen ? (
              <>
                Tutup <ChevronUp className="w-3 h-3" aria-hidden="true" />
              </>
            ) : (
              <>
                Buka <ChevronDown className="w-3 h-3" aria-hidden="true" />
              </>
            )}
          </button>
        </div>
        {ctxOpen && (
          <div className="mt-1.5 text-[13px] text-mz-muted leading-relaxed">
            <RichProtoText text={activeMission.contextText} keyPrefix={keyPrefix} />
          </div>
        )}
      </div>
    ) : null;

  const renderDemoPanel = () =>
    demoOpen && config.demoAccount.enabled ? (
      <div className="bg-ios-fill-secondary border border-ios-sep rounded-xl px-3.5 py-2.5 text-xs space-y-2">
        {config.demoAccount.note && (
          <div className="text-[11.5px] text-ios-secondary">{config.demoAccount.note}</div>
        )}
        <div className="flex items-center justify-between gap-2">
          <span className="text-ios-secondary">Email</span>
          <button
            type="button"
            onClick={async () => {
              await navigator.clipboard?.writeText(config.demoAccount.email);
              setCopiedDemoField('email');
              window.setTimeout(() => setCopiedDemoField(null), 1500);
            }}
            className={`px-2 py-0.5 rounded-lg border font-mono text-[11px] cursor-pointer ${
              copiedDemoField === 'email'
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                : 'bg-ios-surface border-ios-sep text-ios-ink hover:bg-ios-fill'
            }`}
          >
            {copiedDemoField === 'email' ? '✓ Tersalin' : config.demoAccount.email}
          </button>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-ios-secondary">Password</span>
          <button
            type="button"
            onClick={async () => {
              await navigator.clipboard?.writeText(config.demoAccount.password);
              setCopiedDemoField('pass');
              window.setTimeout(() => setCopiedDemoField(null), 1500);
            }}
            className={`px-2 py-0.5 rounded-lg border font-mono text-[11px] cursor-pointer ${
              copiedDemoField === 'pass'
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                : 'bg-ios-surface border-ios-sep text-ios-ink hover:bg-ios-fill'
            }`}
          >
            {copiedDemoField === 'pass' ? '✓ Tersalin' : config.demoAccount.password}
          </button>
        </div>
      </div>
    ) : null;

  const renderPinPanel = () =>
    pinOpen ? (
      <div className="bg-ios-fill-secondary border border-ios-sep rounded-xl p-3 space-y-2">
        <div className="flex items-center justify-between gap-2 text-xs font-semibold text-ios-ink">
          <span>Tandai kendala di momen ini</span>
          <button
            type="button"
            aria-label="Tutup penanda"
            onClick={() => setPinOpen(false)}
            className="text-ios-secondary hover:text-ios-ink cursor-pointer p-0.5"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {PARTICIPANT_PIN_CHIPS.map((chip) => {
            const selected = pinChip === chip;
            return (
              <button
                key={chip}
                type="button"
                onClick={() => {
                  if (selected && !pinNoteDraft.trim()) {
                    handlePinSubmit();
                    return;
                  }
                  setPinChip(selected ? '' : chip);
                }}
                className={`px-2.5 py-1 rounded-full border text-[11px] font-medium cursor-pointer ${
                  selected
                    ? 'bg-ios-primary text-ios-primary-fg border-ios-primary'
                    : 'bg-ios-surface text-ios-secondary border-ios-sep hover:text-ios-ink'
                }`}
              >
                {chip}
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            maxLength={200}
            value={pinNoteDraft}
            onChange={(e) => setPinNoteDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handlePinSubmit();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setPinOpen(false);
              }
            }}
            placeholder="Catatan singkat (opsional)..."
            className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-ios-sep bg-ios-surface text-xs text-ios-ink placeholder:text-ios-secondary/70"
          />
          <button
            type="button"
            onClick={handlePinSubmit}
            className="px-3 py-1.5 rounded-lg bg-ios-primary text-ios-primary-fg text-xs font-medium cursor-pointer shrink-0"
          >
            Simpan
          </button>
        </div>
      </div>
    ) : null;

  const renderTaskActions = () =>
    activeMission ? (
      <div className="flex flex-wrap items-center gap-2 w-full">
        {activeMission.successType === 'manual' && (
          <button
            type="button"
            onClick={() => triggerTaskFinish('success')}
            className={`min-h-[38px] md:min-h-[34px] px-4 py-1.5 rounded-lg text-xs font-semibold bg-mz-accent text-white hover:bg-mz-accent-hover cursor-pointer utest-pressable ${tourHighlightCls('done')}`}
          >
            Selesai
          </button>
        )}

        {hasHint && (
          <button
            type="button"
            onClick={() => {
              if (!hintOpen) recordHintOpened('manual');
              else {
                setHintOpen(false);
                setSpotlightHotspotId(null);
              }
            }}
            className={`min-h-[38px] md:min-h-[34px] inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border cursor-pointer utest-pressable ${
              hintOpen
                ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-200 border-amber-200 dark:border-amber-700'
                : 'bg-ios-surface text-ios-ink border-ios-sep hover:bg-ios-fill'
            } ${tourHighlightCls('hint')}`}
          >
            <Lightbulb className="w-3.5 h-3.5" aria-hidden="true" />
            Petunjuk
          </button>
        )}

        {config.demoAccount.enabled && (
          <button
            type="button"
            onClick={() => setDemoOpen((v) => !v)}
            className={`min-h-[38px] md:min-h-[34px] inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-ios-sep bg-ios-surface text-ios-ink hover:bg-ios-fill cursor-pointer utest-pressable ${tourHighlightCls('demo')}`}
          >
            <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
            {config.demoAccount.label || 'Akun Demo'}
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            setPinOpen((prev) => {
              const next = !prev;
              if (next) setPinCapturedAtMs(Date.now());
              return next;
            });
            setMobileSheetExpanded(true);
          }}
          title="Tandai momen membingungkan"
          className={`min-h-[38px] md:min-h-[34px] inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border cursor-pointer utest-pressable ${
            pinOpen
              ? 'bg-violet-50 dark:bg-violet-950/50 text-violet-700 dark:text-violet-300 border-violet-300 dark:border-violet-700'
              : 'bg-ios-surface text-ios-ink border-ios-sep hover:bg-ios-fill'
          } ${tourHighlightCls('pin')}`}
        >
          <Pin className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Tandai</span>
          {pinCount > 0 && (
            <span className="px-1.5 py-0.2 rounded-full bg-ios-primary text-ios-primary-fg text-[10px] font-semibold tabular-nums">
              {pinCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            if (!skipConfirm) {
              setSkipConfirm(true);
              if (skipTimerRef.current !== null) window.clearTimeout(skipTimerRef.current);
              skipTimerRef.current = window.setTimeout(() => {
                setSkipConfirm(false);
                skipTimerRef.current = null;
              }, 3000);
            } else {
              setSkipConfirm(false);
              triggerTaskFinish('give_up');
            }
          }}
          className={`ml-auto min-h-[38px] md:min-h-[34px] px-2 rounded-lg text-xs cursor-pointer ${
            skipConfirm
              ? 'text-rose-600 dark:text-rose-400 font-semibold'
              : 'text-ios-secondary hover:text-ios-ink'
          } ${tourHighlightCls('skip')}`}
        >
          {skipConfirm ? 'Yakin lewati?' : 'Lewati'}
        </button>
      </div>
    ) : null;

  const renderFeedbackBanners = () => (
    <>
      {successBanner && (
        <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 text-emerald-700 dark:text-emerald-300 text-xs font-semibold">
          <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Task selesai!</span>
        </div>
      )}

      {toastMsg && (
        <div
          role="alert"
          className="bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200 border border-rose-200 dark:border-rose-800/60 rounded-xl px-3.5 py-2.5 text-xs font-medium flex items-center gap-2"
        >
          <ShieldAlert className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{toastMsg}</span>
        </div>
      )}

      {offPathVisible && lastValidScreenId && (
        <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-xl px-3 py-2.5 flex items-center justify-between gap-2 text-xs text-amber-900 dark:text-amber-200">
          <span>Anda keluar dari jalur utama.</span>
          <button
            type="button"
            onClick={() => {
              setRuntime((prev) => ({
                ...prev,
                currentScreenId: lastValidScreenId,
                overlayStack: [],
              }));
              setOffPathVisible(false);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-900 text-white text-[11px] font-medium cursor-pointer shrink-0 utest-pressable"
          >
            <CornerUpLeft className="w-3 h-3" aria-hidden="true" />
            Kembali
          </button>
        </div>
      )}

      {livePulse && (
        <div
          className={`px-3 py-2 rounded-xl border text-xs font-medium flex items-center gap-1.5 ${
            livePulse.tone === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/60 text-emerald-700 dark:text-emerald-300'
              : 'bg-ios-fill-secondary border-ios-sep text-ios-ink'
          }`}
        >
          <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{livePulse.text}</span>
        </div>
      )}

      {hintOpen && activeMission && (
        <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-xl px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
          <span className="font-semibold">Petunjuk: </span>
          {activeMission.hintText || 'Perhatikan tombol utama pada layar ini.'}
        </div>
      )}
    </>
  );

  return (
    <div
      className={`mz-workspace min-h-dvh bg-mz-canvas md:grid md:grid-cols-[minmax(380px,42%)_1fr] lg:grid-cols-[minmax(420px,40%)_1fr] ${
        taskStarted ? 'max-md:flex max-md:flex-col max-md:h-dvh max-md:overflow-hidden' : ''
      }`}
    >
      {/* Left Pane — Maze Studio Split-Screen Task Panel (Excluded from rrweb) */}
      {activeMission && (
        <aside
          id="utest-proto-mission-bar"
          aria-label="Panduan tugas prototype"
          className={`${
            taskStarted ? 'hidden md:flex' : 'flex min-h-dvh'
          } flex-col bg-mz-surface border-r border-mz-border md:h-dvh md:sticky md:top-0 shadow-xs md:shadow-[1px_0_24px_rgba(15,23,42,0.04)] z-30`}
        >
          {previewStrip}
          {progressBar}

          <div className="flex-1 overflow-y-auto px-6 md:px-10 lg:px-12 py-8 lg:py-10 space-y-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-mz-accent-soft border border-mz-accent-border text-mz-accent tabular-nums shrink-0">
                  Task {missionIdx + 1}/{config.missions.length}
                </span>
                {config.missions.length > 1 && (
                  <div
                    className="hidden sm:flex items-center gap-1"
                    aria-label={`Progres task ${missionIdx + 1} dari ${config.missions.length}`}
                  >
                    {config.missions.map((m, idx) => (
                      <span
                        key={m.id}
                        className={`h-1.5 rounded-full transition-all ${
                          idx < missionIdx
                            ? 'w-2 bg-emerald-500'
                            : idx === missionIdx
                              ? 'w-5 bg-mz-accent'
                              : 'w-2 bg-mz-border-strong'
                        }`}
                      />
                    ))}
                  </div>
                )}
                {taskStarted &&
                  activeCfg &&
                  activeCfg.showCheckpointsInBar &&
                  activeCfg.checkpoints.length > 0 && (
                    <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-mz-tile border border-mz-border text-mz-muted tabular-nums shrink-0">
                      {reachedCheckpointCount}/{activeCfg.checkpoints.length} langkah
                    </span>
                  )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    if (tourOpen) {
                      closeProtoTour();
                    } else {
                      setTourStepIdx(0);
                      setTourOpen(true);
                    }
                  }}
                  title="Panduan fungsi tombol"
                  aria-label="Panduan fungsi tombol"
                  aria-expanded={tourOpen}
                  className={`inline-flex items-center justify-center w-7 h-7 rounded-lg border text-xs cursor-pointer utest-pressable ${
                    tourOpen
                      ? 'bg-mz-accent-soft border-mz-accent-border text-mz-accent'
                      : 'border-mz-border text-mz-muted hover:bg-mz-tile hover:text-mz-ink'
                  }`}
                >
                  <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
                {((taskStarted && startScreenId && activeScreen && activeScreen.id !== startScreenId) ||
                  (!taskStarted && tourOpen)) && (
                  <button
                    type="button"
                    disabled={!taskStarted}
                    onClick={() => {
                      if (!startScreenId) return;
                      setRuntime(
                        createInitialRuntimeState(
                          startScreenId,
                          config.prototypeConfig?.initialVariables,
                          screensById,
                        ),
                      );
                      setOffPathVisible(false);
                    }}
                    title="Kembali ke Screen Awal (R)"
                    aria-label="Kembali ke Screen Awal"
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-mz-border text-[11px] font-medium text-mz-muted hover:bg-mz-tile hover:text-mz-ink cursor-pointer utest-pressable shrink-0 disabled:opacity-75 disabled:cursor-default ${tourHighlightCls('reset')}`}
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                    Ulang layar
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-4">
              <h1 className="text-xl lg:text-2xl font-semibold text-mz-ink tracking-[-0.02em] leading-snug">
                {activeMission.title}
              </h1>

              {renderContextBlock('desktop-ctx')}

              <div className="text-[14.5px] lg:text-[15px] text-zinc-700 dark:text-zinc-300 leading-relaxed">
                <RichProtoText text={activeMission.instruction} keyPrefix="desktop-instr" />
              </div>
            </div>

            {taskStarted && (
              <div className="space-y-2.5 pt-1">
                {renderFeedbackBanners()}
                {renderDemoPanel()}
                {renderPinPanel()}
              </div>
            )}

            {!taskStarted && config.demoAccount.enabled && (
              <div className="pt-1 space-y-2">
                <button
                  type="button"
                  onClick={() => setDemoOpen((v) => !v)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-mz-border bg-mz-surface text-mz-ink hover:bg-mz-tile cursor-pointer ${tourHighlightCls('demo')}`}
                >
                  <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                  {config.demoAccount.label || 'Akun Demo'}
                </button>
                {renderDemoPanel()}
              </div>
            )}

            {tourOpen && (
              <div className="pt-1">
                <PrototypePanelTourCard
                  items={protoTourItems}
                  stepIndex={tourStepIdx}
                  onStepChange={setTourStepIdx}
                  onClose={closeProtoTour}
                />
              </div>
            )}
          </div>

          <div className="sticky bottom-0 border-t border-mz-border bg-mz-surface px-6 md:px-10 lg:px-12 py-4 shrink-0 space-y-2.5">
            {!taskStarted ? (
              <div className="space-y-3">
                {tourOpen && (
                  <div
                    aria-hidden="true"
                    className="rounded-xl border border-dashed border-mz-border bg-mz-canvas/70 px-3 py-2.5 space-y-2"
                  >
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-mz-muted">
                      Pratinjau tombol saat tugas berjalan
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 pointer-events-none">
                      {activeMission.successType === 'manual' && (
                        <span
                          className={`inline-flex items-center px-3 py-1 rounded-lg bg-mz-accent text-white text-[11px] font-semibold ${tourHighlightCls('done')}`}
                        >
                          Selesai
                        </span>
                      )}
                      {hasHint && (
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-mz-border bg-mz-surface text-[11px] font-medium text-mz-ink ${tourHighlightCls('hint')}`}
                        >
                          <Lightbulb className="w-3 h-3" aria-hidden="true" />
                          Petunjuk
                        </span>
                      )}
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-mz-border bg-mz-surface text-[11px] font-medium text-mz-ink ${tourHighlightCls('pin')}`}
                      >
                        <Pin className="w-3 h-3" aria-hidden="true" />
                        Tandai
                      </span>
                      <span
                        className={`ml-auto px-2 py-1 rounded-lg text-[11px] text-mz-muted ${tourHighlightCls('skip')}`}
                      >
                        Lewati
                      </span>
                    </div>
                  </div>
                )}
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleStartTask}
                    className="w-full md:w-auto px-6 py-2.5 rounded-xl bg-mz-accent hover:bg-mz-accent-hover text-white text-sm font-semibold shadow-xs cursor-pointer utest-pressable"
                  >
                    Mulai Task
                  </button>
                </div>
              </div>
            ) : (
              <>
                {renderTaskActions()}
                <div className="hidden lg:flex items-center gap-3 pt-1 text-[11px] text-mz-muted">
                  <span className="inline-flex items-center gap-1">
                    <kbd className="px-1.5 py-0.5 rounded bg-mz-tile border border-mz-border font-mono text-[10px] text-mz-ink">
                      R
                    </kbd>
                    Ulang layar
                  </span>
                  {hasHint && (
                    <span className="inline-flex items-center gap-1">
                      <kbd className="px-1.5 py-0.5 rounded bg-mz-tile border border-mz-border font-mono text-[10px] text-mz-ink">
                        H
                      </kbd>
                      Petunjuk
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1">
                    <kbd className="px-1.5 py-0.5 rounded bg-mz-tile border border-mz-border font-mono text-[10px] text-mz-ink">
                      Esc
                    </kbd>
                    Tutup overlay
                  </span>
                </div>
              </>
            )}
          </div>
        </aside>
      )}

      {/* Static Mobile Top Bar (pushes prototype down via flex-col — zero overlap, zero drag) */}
      {activeMission && taskStarted && (
        <header
          id="utest-proto-mission-bar-mobile"
          onClick={(e) => e.stopPropagation()}
          className={`md:hidden shrink-0 w-full z-40 text-white pt-[env(safe-area-inset-top,0px)] transition-colors ${
            successBanner ? 'bg-emerald-600' : 'bg-mz-accent'
          }`}
        >
          <div className="h-[2px] w-full bg-white/20">
            <div
              className="h-full bg-white transition-[width] duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <div className="px-3 min-h-[44px] flex items-center gap-2">
            <button
              type="button"
              onClick={() => setMobileSheetExpanded(true)}
              className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer py-1.5"
            >
              <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded bg-white/20 text-white tabular-nums shrink-0">
                T{missionIdx + 1}/{config.missions.length}
              </span>
              <span className="text-xs font-medium text-white truncate">
                {successBanner
                  ? 'Task selesai!'
                  : livePulse
                    ? livePulse.text
                    : compactInstr}
              </span>
            </button>
            <button
              type="button"
              aria-label="Lihat detail tugas"
              onClick={() => setMobileSheetExpanded(true)}
              className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white/20 hover:bg-white/30 text-[11px] font-semibold text-white cursor-pointer"
            >
              Detail
            </button>
          </div>
        </header>
      )}

      {/* Right Pane — Maze Studio Dot-Grid Prototype Stage with Optional Device Frame Bezel */}
      <div
        className={`${
          !taskStarted ? 'hidden md:flex' : 'flex'
        } relative md:min-h-dvh max-md:flex-1 max-md:min-h-0 bg-mz-canvas mz-dot-grid flex-col items-center p-3 sm:p-6 lg:p-10 overflow-auto ${
          !isDesktopFrame
            ? usePortraitFit
              ? 'utest-proto-mobile-fit-host max-md:bg-zinc-100 dark:max-md:bg-zinc-950 max-md:bg-none max-md:p-0 max-md:justify-center max-md:overflow-hidden'
              : 'max-md:bg-white max-md:bg-none max-md:p-0 max-md:overflow-hidden'
            : ''
        }`}
      >
        {/* Subtle Desktop-only Device Frame Toggle */}
        {activeScreen && taskStarted && (
          <div className="hidden md:flex items-center gap-1.5 absolute top-4 right-4 z-10">
            <button
              type="button"
              onClick={() => setShowDeviceFrame((v) => !v)}
              aria-pressed={showDeviceFrame}
              title={showDeviceFrame ? 'Sembunyikan bingkai perangkat' : 'Tampilkan bingkai perangkat'}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-medium backdrop-blur-sm cursor-pointer transition-colors ${
                showDeviceFrame
                  ? 'bg-mz-surface/95 border-mz-border text-mz-ink shadow-xs hover:bg-mz-tile'
                  : 'bg-mz-surface/75 border-mz-border text-mz-muted hover:text-mz-ink'
              }`}
            >
              {isDesktopFrame ? (
                <Monitor className="w-3.5 h-3.5 text-mz-accent" aria-hidden="true" />
              ) : (
                <Smartphone className="w-3.5 h-3.5 text-mz-accent" aria-hidden="true" />
              )}
              <span>Bingkai</span>
            </button>
          </div>
        )}

        {activeScreen ? (
          <div
            className={
              showDeviceFrame
                ? isDesktopFrame
                  ? 'md:my-auto w-full max-w-4xl flex flex-col md:rounded-2xl md:bg-mz-surface md:border md:border-mz-border-strong md:shadow-[0_22px_54px_rgba(15,23,42,0.14)] md:overflow-hidden'
                  : usePortraitFit
                    ? 'relative md:my-auto flex flex-col items-center justify-center max-md:w-full max-md:h-full md:w-fit md:max-w-full md:rounded-[44px] md:bg-zinc-900 dark:md:bg-zinc-950 md:p-3 md:pt-8 md:pb-5 md:shadow-[0_26px_64px_rgba(15,23,42,0.24)] md:ring-1 md:ring-black/20'
                    : 'relative md:my-auto flex flex-col max-md:w-full max-md:flex-1 max-md:min-h-0 md:w-full md:max-w-[416px] md:rounded-[44px] md:bg-zinc-900 dark:md:bg-zinc-950 md:p-3 md:pt-8 md:pb-5 md:shadow-[0_26px_64px_rgba(15,23,42,0.24)] md:ring-1 md:ring-black/20'
                : isDesktopFrame
                  ? 'md:my-auto w-full max-w-4xl flex flex-col'
                  : usePortraitFit
                    ? 'md:my-auto flex flex-col items-center justify-center max-md:w-full max-md:h-full md:w-fit md:max-w-full'
                    : 'md:my-auto flex flex-col w-full max-w-[390px] max-md:max-w-none max-md:flex-1 max-md:min-h-0'
            }
          >
            {/* Mobile Device Notch / Speaker Island (desktop viewports only) */}
            {showDeviceFrame && !isDesktopFrame && (
              <div
                aria-hidden="true"
                className="hidden md:flex items-center justify-center absolute top-2.5 inset-x-0 pointer-events-none"
              >
                <div className="w-20 h-3.5 rounded-full bg-zinc-800 ring-1 ring-white/5 flex items-center justify-end pr-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-zinc-700" />
                </div>
              </div>
            )}

            {/* Desktop Browser Window Chrome (desktop viewports only) */}
            {showDeviceFrame && isDesktopFrame && (
              <div className="hidden md:flex items-center justify-between gap-3 px-3.5 py-2 bg-mz-tile border-b border-mz-border select-none">
                <div className="flex items-center gap-1.5 shrink-0" aria-hidden="true">
                  <span className="w-2.5 h-2.5 rounded-full bg-zinc-300 dark:bg-zinc-700" />
                  <span className="w-2.5 h-2.5 rounded-full bg-zinc-300 dark:bg-zinc-700" />
                  <span className="w-2.5 h-2.5 rounded-full bg-zinc-300 dark:bg-zinc-700" />
                </div>
                <div className="px-3 py-0.5 rounded-md bg-mz-surface border border-mz-border text-[11px] font-medium text-mz-muted truncate max-w-xs">
                  {activeScreen.name}
                </div>
                <div className="w-10 shrink-0" aria-hidden="true" />
              </div>
            )}

            <PrototypeInteractiveStage
              screen={activeScreen}
              runtime={runtime}
              screensById={screensById}
              hotspotsByScreen={hotspotsByScreen}
              interactiveEnabled={
                taskStarted && !postModal && !successBanner && !singlePreviewDone
              }
              mode="player"
              hotspotFlash={hotspotFlash}
              hintOpen={hintOpen}
              hintText={activeMission?.hintText ?? ''}
              spotlightHotspotId={spotlightHotspotId}
              isHotspotBlocked={isHotspotBlockedByGuard}
              missRipple={missRipple}
              stageRef={stageRef}
              decodedUrls={decodedUrlsRef.current}
              stageStyle={
                usePortraitFit
                  ? ({
                      '--proto-aspect': String(portraitAspect),
                      '--proto-max-w': `${portraitMaxWidthPx}px`,
                    } as React.CSSProperties)
                  : undefined
              }
              scrollContainerClassName={`${
                isRootScrollable
                  ? isDesktopFrame
                    ? 'max-h-[82dvh] max-md:max-h-full'
                    : 'max-h-[min(82dvh,780px)] max-md:flex-1 max-md:min-h-0 max-md:max-h-full'
                  : usePortraitFit
                    ? 'utest-proto-fit-box'
                    : ''
              } ${
                isDesktopFrame
                  ? showDeviceFrame
                    ? 'w-full md:rounded-none md:border-0 border border-mz-border rounded-lg shadow-xs md:shadow-none overflow-hidden'
                    : 'w-full rounded-xl border border-mz-border shadow-sm overflow-hidden'
                  : showDeviceFrame
                    ? `${usePortraitFit ? '' : 'w-full'} md:rounded-[30px] md:border md:border-black/15 max-md:rounded-none max-md:border-0 max-md:shadow-none overflow-hidden`
                    : `${usePortraitFit ? '' : 'w-full'} rounded-2xl border border-mz-border shadow-sm max-md:rounded-none max-md:border-0 max-md:shadow-none overflow-hidden`
              }`}
              onTriggerHotspot={handleTriggerHotspot}
              onRevertTransient={handleRevertTransient}
              onMissClick={handleStageMissClick}
              onCloseTopOverlay={() =>
                setRuntime((prev) => ({
                  ...prev,
                  overlayStack: prev.overlayStack.slice(0, -1),
                }))
              }
            />

            {/* Mobile Device Bottom Home Indicator (desktop viewports only) */}
            {showDeviceFrame && !isDesktopFrame && (
              <div
                aria-hidden="true"
                className="hidden md:block w-28 h-1 rounded-full bg-zinc-700/90 mx-auto mt-3 pointer-events-none"
              />
            )}
          </div>
        ) : (
          <EmptyState
            icon={ShieldAlert}
            message="Prototype ini belum memiliki screen yang dapat ditampilkan."
          />
        )}

        {/* Dimmed lock overlay on right pane during Maze-style briefing phase */}
        {!taskStarted && activeMission && (
          <div
            aria-hidden="true"
            className="hidden md:block absolute inset-0 bg-slate-950/35 z-20 transition-opacity"
          />
        )}
      </div>

      {/* Mobile 1-Tap Full Detail Drawer (only on < 768px when Detail tapped) */}
      {activeMission && taskStarted && mobileSheetExpanded && (
        <div
          id="utest-proto-mission-drawer-mobile"
          role="dialog"
          aria-modal="true"
          aria-label="Detail tugas prototype"
          onClick={() => setMobileSheetExpanded(false)}
          className="md:hidden fixed inset-0 z-50 bg-slate-950/50 flex items-end"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-h-[82dvh] bg-mz-surface rounded-t-2xl border-t border-mz-border flex flex-col overflow-hidden pb-[env(safe-area-inset-bottom,0px)]"
          >
            {previewStrip}
            <div className="px-4 py-3 border-b border-mz-border flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-mz-accent text-white tabular-nums shrink-0">
                  Task {missionIdx + 1}/{config.missions.length}
                </span>
                <span className="text-sm font-semibold text-mz-ink truncate">
                  {activeMission.title}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  aria-label="Panduan fungsi tombol"
                  aria-expanded={tourOpen}
                  onClick={() => {
                    if (tourOpen) {
                      closeProtoTour();
                    } else {
                      setTourStepIdx(0);
                      setTourOpen(true);
                    }
                  }}
                  className={`inline-flex items-center justify-center w-7 h-7 rounded-lg border text-xs cursor-pointer ${
                    tourOpen
                      ? 'bg-mz-accent-soft border-mz-accent-border text-mz-accent'
                      : 'border-mz-border text-mz-muted hover:bg-mz-tile hover:text-mz-ink'
                  }`}
                >
                  <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label="Tutup detail tugas"
                  onClick={() => setMobileSheetExpanded(false)}
                  className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-mz-border text-xs font-medium text-mz-ink hover:bg-mz-tile cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                  Tutup
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto px-4 py-3.5 space-y-3">
              {startScreenId && activeScreen && activeScreen.id !== startScreenId && (
                <button
                  type="button"
                  onClick={() => {
                    setRuntime(
                      createInitialRuntimeState(
                        startScreenId,
                        config.prototypeConfig?.initialVariables,
                        screensById,
                      ),
                    );
                    setOffPathVisible(false);
                    setMobileSheetExpanded(false);
                  }}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-mz-border text-xs text-mz-muted hover:bg-mz-tile hover:text-mz-ink cursor-pointer ${tourHighlightCls('reset')}`}
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  Kembali ke layar awal
                </button>
              )}
              {renderContextBlock('mobile-ctx')}
              <div className="text-[13.5px] text-zinc-700 dark:text-zinc-300 leading-relaxed">
                <RichProtoText text={activeMission.instruction} keyPrefix="mobile-instr" />
              </div>
              {renderFeedbackBanners()}
              {renderDemoPanel()}
              {renderPinPanel()}
              {tourOpen && (
                <PrototypePanelTourCard
                  items={protoTourItems}
                  stepIndex={tourStepIdx}
                  onStepChange={setTourStepIdx}
                  onClose={closeProtoTour}
                />
              )}
            </div>
            <div className="px-4 py-3 border-t border-mz-border bg-mz-surface shrink-0">
              {renderTaskActions()}
            </div>
          </div>
        </div>
      )}

      {activeMission && (
        <PrototypePostTaskModal
          postModal={postModal}
          postSeqEnabled={activeMission.postSeqEnabled}
          postSeqPrompt={activeMission.postSeqPrompt}
          postTextEnabled={activeMission.postTextEnabled}
          postTextPrompt={activeMission.postTextPrompt}
          seqScore={seqScore}
          onSelectSeqScore={setSeqScore}
          feedbackText={feedbackText}
          onChangeFeedbackText={setFeedbackText}
          selectedFeedbackTags={feedbackTags}
          onToggleFeedbackTag={(tag) =>
            setFeedbackTags((prev) =>
              prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag],
            )
          }
          submittingState={submittingState}
          onSubmitPostModal={() => {
            if (!postModal) return;
            void submitMissionAndAdvance(
              postModal.status,
              seqScore,
              feedbackText.trim() || null,
              feedbackTags,
            );
          }}
          singlePreviewDone={singlePreviewDone}
          onRestartSinglePreview={() => initMission(missionIdx, config)}
          onCloseTab={() => window.close()}
        />
      )}
    </div>
  );
}
