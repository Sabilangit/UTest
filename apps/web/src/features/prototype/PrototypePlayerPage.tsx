import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowDownLeft,
  ArrowDownRight,
  ArrowUp,
  ArrowUpLeft,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CornerUpLeft,
  GripVertical,
  KeyRound,
  Lightbulb,
  Minus,
  PanelLeft,
  PanelRight,
  Pin,
  RotateCcw,
  ShieldAlert,
  X,
} from 'lucide-react';
import {
  FLOATING_DRAG_THRESHOLD_PX,
  FLOATING_MARGIN,
  PARTICIPANT_PIN_CHIPS,
  clampFloatingPoint,
  computeDodgePosition,
  detectEdgePeekIntent,
  formatCompactInstruction,
  fromNormalizedPosition,
  getNextDockCorner,
  getViewportBucket,
  normalizeGuardrailConfig,
  parseDockCorner,
  parseEdgeTabState,
  parseMobileDockEdge,
  parsePersistedPosition,
  parseRichInstruction,
  projectMomentum,
  reanchorOnResize,
  rectsOverlap,
  rubberbandOffset,
  screenPageUrl,
  snapFloatingPointToEdges,
  toNormalizedPosition,
  type DockCorner,
  type FloatingDisplayMode,
  type FloatingPoint,
  type FloatingRect,
  type HintSource,
  type MissionGuardrailConfig,
  type MissionSuccessType,
  type MobileDockEdge,
  type PersistedEdgeTabState,
  type PersistedFloatingPosition,
  type PrototypeConfig,
  type PrototypeHotspotDto,
  type PrototypeScreenDto,
  type RectBox,
  type RichInlineToken,
  type SideTabEdge,
} from '@utest/shared';
import { apiFetch } from '../../api/client.js';
import { EmptyState } from '../../components/EmptyState.js';
import { PrototypePostTaskModal } from './components/PrototypePostTaskModal.js';
import {
  clearParticipantResumeSession,
  saveParticipantResumeSession,
} from '../../utils/participant-session.js';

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

const PROTO_DOCK_STORAGE_KEY = '__utest_proto_dock_corner';
const PROTO_POS_STORAGE_KEY = '__utest_proto_panel_pos';
const PROTO_MOBILE_DOCK_STORAGE_KEY = '__utest_proto_mobile_dock';
const PROTO_EDGE_TAB_STORAGE_KEY = '__utest_proto_edge_tab';
const PROTO_COACHMARK_STORAGE_KEY = '__utest_proto_coachmark_seen';

function getProtoCornerMeta(corner: DockCorner): {
  label: string;
  Icon: typeof ArrowDownLeft;
} {
  switch (corner) {
    case 'bottom-left':
      return { label: 'Pindah ke kiri bawah', Icon: ArrowDownLeft };
    case 'top-left':
      return { label: 'Pindah ke kiri atas', Icon: ArrowUpLeft };
    case 'top-right':
      return { label: 'Pindah ke kanan atas', Icon: ArrowUpRight };
    case 'bottom-right':
    default:
      return { label: 'Pindah ke kanan bawah', Icon: ArrowDownRight };
  }
}

function renderProtoInlineTokens(tokens: RichInlineToken[], keyPrefix: string) {
  return tokens.map((tok, i) => {
    if (tok.type === 'text') return <span key={`${keyPrefix}-${i}`}>{tok.value}</span>;
    if (tok.type === 'bold') {
      return (
        <strong key={`${keyPrefix}-${i}`} className="font-semibold text-zinc-950">
          {tok.value}
        </strong>
      );
    }
    return (
      <code
        key={`${keyPrefix}-${i}`}
        className="px-1.5 py-0.5 mx-0.5 rounded bg-zinc-100 border border-zinc-300 font-mono text-[11px]"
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
        <div key={`${keyPrefix}-p-${i}`} className={nodes.length > 0 ? 'mt-1' : undefined}>
          {renderProtoInlineTokens(b.tokens, `${keyPrefix}-p${i}`)}
        </div>,
      );
      i += 1;
      continue;
    }
    const isOrdered = Boolean(b.marker);
    const items: React.ReactNode[] = [];
    while (i < blocks.length && blocks[i].kind === 'bullet' && Boolean(blocks[i].marker) === isOrdered) {
      items.push(
        <li key={`${keyPrefix}-li-${i}`}>
          {renderProtoInlineTokens(blocks[i].tokens, `${keyPrefix}-b${i}`)}
        </li>,
      );
      i += 1;
    }
    nodes.push(
      isOrdered ? (
        <ol key={`${keyPrefix}-ol-${i}`} className="list-decimal pl-4 mt-1 space-y-0.5">
          {items}
        </ol>
      ) : (
        <ul key={`${keyPrefix}-ul-${i}`} className="list-disc pl-4 mt-1 space-y-0.5">
          {items}
        </ul>
      ),
    );
  }
  return <>{nodes}</>;
}

export function PrototypePlayerPage() {
  const { shortCode = '' } = useParams();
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
  const [currentScreenId, setCurrentScreenId] = useState<string | null>(null);
  const [overlayScreenId, setOverlayScreenId] = useState<string | null>(null);
  const [overlayPos, setOverlayPos] = useState<'center' | 'bottom' | 'top_left'>('center');
  const [historyStack, setHistoryStack] = useState<string[]>([]);
  const [transitionClass, setTransitionClass] = useState('');

  // Mission bar UI state
  const [corner, setCorner] = useState<DockCorner>(() =>
    parseDockCorner(sessionStorage.getItem(PROTO_DOCK_STORAGE_KEY)),
  );
  const [mobileDock, setMobileDock] = useState<MobileDockEdge>(() =>
    parseMobileDockEdge(sessionStorage.getItem(PROTO_MOBILE_DOCK_STORAGE_KEY)),
  );
  const [dragPos, setDragPos] = useState<FloatingPoint | null>(null);
  const [mobileCompactY, setMobileCompactY] = useState<number | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isSnapping, setIsSnapping] = useState(false);
  const [displayMode, setDisplayMode] = useState<FloatingDisplayMode>('card');
  const [edgeTab, setEdgeTab] = useState<PersistedEdgeTabState | null>(() =>
    parseEdgeTabState(sessionStorage.getItem(PROTO_EDGE_TAB_STORAGE_KEY)),
  );
  const [edgeDockPreview, setEdgeDockPreview] = useState<SideTabEdge | null>(null);
  const [livePulse, setLivePulse] = useState<{ text: string; tone: 'success' | 'info' } | null>(
    null,
  );
  const [pinOpen, setPinOpen] = useState(false);
  const [pinCapturedAtMs, setPinCapturedAtMs] = useState(0);
  const [pinChip, setPinChip] = useState('');
  const [pinNoteDraft, setPinNoteDraft] = useState('');
  const [pinCount, setPinCount] = useState(0);
  const [reachedCheckpointCount, setReachedCheckpointCount] = useState(0);
  const minimized = displayMode === 'pill';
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
  const [screenImgRetry, setScreenImgRetry] = useState(0);
  const [screenImgFailed, setScreenImgFailed] = useState(false);
  const [overlayImgRetry, setOverlayImgRetry] = useState(0);
  const [overlayImgFailed, setOverlayImgFailed] = useState(false);
  const [skipConfirm, setSkipConfirm] = useState(false);
  const [copiedDemoField, setCopiedDemoField] = useState<'email' | 'pass' | null>(null);
  const [coachmarkVisible, setCoachmarkVisible] = useState(false);
  const coachmarkTimerRef = useRef<number | null>(null);
  const skipTimerRef = useRef<number | null>(null);
  const livePulseTimerRef = useRef<number | null>(null);
  const preloadedUrlsRef = useRef<Set<string>>(new Set());

  // Floating bar positioning refs
  const asideRef = useRef<HTMLElement | null>(null);
  const prevSizeRef = useRef<FloatingRect | null>(null);
  const morphFromRectRef = useRef<RectBox | null>(null);
  const morphAnimRef = useRef<Animation | null>(null);
  const lastManualMoveAtRef = useRef(0);
  const persistedNormPosRef = useRef<PersistedFloatingPosition | null>(
    parsePersistedPosition(sessionStorage.getItem(PROTO_POS_STORAGE_KEY)),
  );
  const suppressCompactClickRef = useRef(false);
  const isDraggingRef = useRef(false);
  const snapTimerRef = useRef<number | null>(null);
  const lastIsMobileRef = useRef(
    typeof window !== 'undefined' ? window.innerWidth < 640 : false,
  );

  // Telemetry refs
  const missionStartMsRef = useRef<number>(Date.now());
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
  const replayFlushRef = useRef<(() => void) | null>(null);

  const screensById = useMemo(
    () => new Map((config?.screens ?? []).map((s) => [s.id, s])),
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

  const initMission = useCallback(
    (idx: number, cfgData: PrototypePlayerConfigResponse) => {
      const m = cfgData.missions[idx];
      if (!m) return;
      const startId =
        cfgData.screens.find((s) => s.id === m.startUrl)?.id ?? cfgData.screens[0]?.id ?? null;

      setMissionIdx(idx);
      setCurrentScreenId(startId);
      setOverlayScreenId(null);
      setHistoryStack([]);
      setDisplayMode('card');
      setPinOpen(false);
      setPinChip('');
      setPinNoteDraft('');
      setPinCount(0);
      setLivePulse(null);
      setCtxOpen(true);
      setHintOpen(false);
      setDemoOpen(false);
      setSpotlightHotspotId(null);
      setOffPathVisible(false);
      setLastValidScreenId(startId);
      setSuccessBanner(false);
      setPostModal(null);
      setSeqScore(null);
      setFeedbackText('');
      setFeedbackTags([]);
      setSinglePreviewDone(false);
      setSkipConfirm(false);

      if (!sessionStorage.getItem(PROTO_COACHMARK_STORAGE_KEY)) {
        setCoachmarkVisible(true);
        try {
          sessionStorage.setItem(PROTO_COACHMARK_STORAGE_KEY, '1');
        } catch {
          // ignore
        }
        if (coachmarkTimerRef.current !== null) window.clearTimeout(coachmarkTimerRef.current);
        coachmarkTimerRef.current = window.setTimeout(() => {
          setCoachmarkVisible(false);
          coachmarkTimerRef.current = null;
        }, 4500);
      }

      missionStartMsRef.current = Date.now();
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
    },
    [],
  );

  // Initial setup when config arrives
  useEffect(() => {
    if (!config) return;
    if (!config.isPreview && shortCode && config.sessionToken) {
      saveParticipantResumeSession(shortCode, {
        sessionToken: config.sessionToken,
        participantName: '',
      });
    }
    initMission(Math.min(config.currentMissionIndex, Math.max(0, config.missions.length - 1)), config);
    return () => {
      if (coachmarkTimerRef.current !== null) window.clearTimeout(coachmarkTimerRef.current);
      if (skipTimerRef.current !== null) window.clearTimeout(skipTimerRef.current);
    };
  }, [config, shortCode, initMission]);

  // Preload adjacent screens linked from active screen hotspots + next mission start screen
  useEffect(() => {
    if (!config || !currentScreenId) return;
    const urls = new Set<string>();
    const curHotspots = hotspotsByScreen.get(currentScreenId) ?? [];
    for (const hs of curHotspots) {
      if (hs.targetScreenId) {
        const scr = screensById.get(hs.targetScreenId);
        if (scr?.imageUrl) urls.add(scr.imageUrl);
      }
    }
    const nextMission = config.missions[missionIdx + 1];
    if (nextMission?.startUrl) {
      const nextScr = screensById.get(nextMission.startUrl);
      if (nextScr?.imageUrl) urls.add(nextScr.imageUrl);
    }
    for (const url of urls) {
      if (preloadedUrlsRef.current.has(url)) continue;
      preloadedUrlsRef.current.add(url);
      const img = new Image();
      img.src = url;
    }
  }, [config, currentScreenId, hotspotsByScreen, screensById, missionIdx]);

  // Periodic click flush
  useEffect(() => {
    const timer = window.setInterval(() => flushClicks(), 4000);
    const onHide = () => {
      if (document.visibilityState === 'hidden') {
        flushClicks();
        replayFlushRef.current?.();
      }
    };
    window.addEventListener('visibilitychange', onHide);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('visibilitychange', onHide);
      flushClicks();
    };
  }, [flushClicks]);

  // Lazy rrweb session replay for prototype stage
  useEffect(() => {
    if (!config || config.isPreview || !config.enableSessionReplay) return;
    let cancelled = false;
    let events: unknown[] = [];
    let chunkIndex = Math.max(0, config.nextReplayChunkIndex ?? 0);
    let flushTimer: number | null = null;

    (async () => {
      try {
        const [{ record }, { gzipSync }] = await Promise.all([
          import('rrweb'),
          import('fflate'),
        ]);
        if (cancelled) return;

        const flushReplay = () => {
          if (events.length === 0) return;
          const batch = events;
          events = [];
          const jsonBytes = new TextEncoder().encode(JSON.stringify(batch));
          const gz = gzipSync(jsonBytes);
          let binary = '';
          for (let i = 0; i < gz.length; i++) binary += String.fromCharCode(gz[i]);
          const payloadGzipBase64 = btoa(binary);
          const firstTs = (batch[0] as { timestamp?: number }).timestamp ?? Date.now();
          const lastTs = (batch[batch.length - 1] as { timestamp?: number }).timestamp ?? firstTs;
          const hasFullSnapshot = batch.some((e) => (e as { type?: number }).type === 2);

          sendBeaconJson('/api/public/ingest/replay', {
            sessionToken: config.sessionToken,
            chunkIndex: chunkIndex++,
            payloadGzipBase64,
            eventCount: batch.length,
            hasFullSnapshot,
            firstTimestampMs: firstTs,
            lastTimestampMs: lastTs,
          });
        };

        replayFlushRef.current = flushReplay;
        const stop = record({
          emit(ev) {
            events.push(ev);
            if (events.length >= 40) flushReplay();
          },
          blockSelector: '#utest-proto-mission-bar',
          maskAllInputs: true,
        });
        replayStopRef.current = stop ?? null;
        flushTimer = window.setInterval(flushReplay, 5000);
      } catch {
        // Ignore replay init errors so participant flow never blocks
      }
    })();

    return () => {
      cancelled = true;
      if (flushTimer) window.clearInterval(flushTimer);
      replayFlushRef.current?.();
      replayStopRef.current?.();
    };
  }, [config]);

  const captureMorphOrigin = useCallback(() => {
    const el = asideRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return;
    morphFromRectRef.current = {
      left: r.left,
      top: r.top,
      right: r.right,
      bottom: r.bottom,
      width: r.width,
      height: r.height,
    };
  }, []);

  const recordHintOpened = useCallback(
    (source: HintSource) => {
      captureMorphOrigin();
      setDisplayMode('card');
      setHintOpen(true);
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
    [config, activeMission, activeCfg, captureMorphOrigin],
  );

  // Idle timer for Smart Friction
  const resetIdleTimer = useCallback(() => {
    if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    if (!activeCfg?.smartFrictionEnabled || !activeCfg.idleHintSeconds || postModal) return;
    idleTimerRef.current = window.setTimeout(() => {
      recordHintOpened('auto_friction');
      setToastMsg('Butuh bantuan? Petunjuk dibuka otomatis.');
    }, activeCfg.idleHintSeconds * 1000);
  }, [activeCfg, postModal, recordHintOpened]);

  useEffect(() => {
    setScreenImgRetry(0);
    setScreenImgFailed(false);
  }, [currentScreenId]);

  useEffect(() => {
    setOverlayImgRetry(0);
    setOverlayImgFailed(false);
  }, [overlayScreenId]);

  useEffect(() => {
    resetIdleTimer();
    return () => {
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    };
  }, [resetIdleTimer, currentScreenId]);

  const triggerTaskFinish = useCallback(
    (status: 'success' | 'give_up') => {
      if (postModal || successBanner || singlePreviewDone || !activeMission) return;
      if (status === 'success') {
        captureMorphOrigin();
        setDisplayMode('card');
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

    const endedAtMs = Math.max(missionStartMsRef.current, Date.now());
    const durationMs = Math.max(0, endedAtMs - missionStartMsRef.current);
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
      if (!config.isPreview && shortCode) {
        clearParticipantResumeSession(shortCode);
      }
      window.location.href = config.returnUrl;
    }
  };

  const showToast = (msg: string) => {
    setDisplayMode('card');
    setToastMsg(msg);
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

  const triggerSnapAnimation = useCallback(() => {
    if (snapTimerRef.current) window.clearTimeout(snapTimerRef.current);
    setIsSnapping(true);
    snapTimerRef.current = window.setTimeout(() => {
      setIsSnapping(false);
      snapTimerRef.current = null;
    }, 210);
  }, []);

  useLayoutEffect(() => {
    const el = asideRef.current;
    if (!el || !activeMission || isDraggingRef.current) return;
    const rect = el.getBoundingClientRect();
    const nextSize: FloatingRect = { width: rect.width, height: rect.height };
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const isMobile = viewport.width < 640;

    if (!isMobile && displayMode !== 'edge-tab') {
      if (dragPos === null && persistedNormPosRef.current !== null) {
        const restored = fromNormalizedPosition(persistedNormPosRef.current, nextSize, viewport);
        setDragPos(restored);
      } else if (dragPos !== null) {
        const prevSize = prevSizeRef.current;
        const nextPos =
          prevSize &&
          (Math.abs(prevSize.width - nextSize.width) > 2 ||
            Math.abs(prevSize.height - nextSize.height) > 2)
            ? reanchorOnResize(dragPos, prevSize, nextSize, viewport)
            : clampFloatingPoint(dragPos, nextSize, viewport);

        if (nextPos.x !== dragPos.x || nextPos.y !== dragPos.y) {
          setDragPos(nextPos);
          const norm = toNormalizedPosition(nextPos, nextSize, viewport);
          persistedNormPosRef.current = norm;
          try {
            sessionStorage.setItem(PROTO_POS_STORAGE_KEY, JSON.stringify(norm));
          } catch {
            // ignore
          }
        }
      }
    } else if (isMobile && minimized && mobileCompactY !== null) {
      const clamped = clampFloatingPoint(
        { x: FLOATING_MARGIN, y: mobileCompactY },
        nextSize,
        viewport,
      );
      if (clamped.y !== mobileCompactY) {
        setMobileCompactY(clamped.y);
      }
    }

    const fromRect = morphFromRectRef.current;
    if (fromRect && typeof el.animate === 'function') {
      morphFromRectRef.current = null;
      morphAnimRef.current?.cancel();
      morphAnimRef.current = null;
      const reduced =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (reduced) {
        morphAnimRef.current = el.animate([{ opacity: 0.85 }, { opacity: 1 }], {
          duration: 140,
          easing: 'ease-out',
        });
      } else {
        const dx = fromRect.left + fromRect.width / 2 - (rect.left + rect.width / 2);
        const dy = fromRect.top + fromRect.height / 2 - (rect.top + rect.height / 2);
        const sx = Math.max(0.75, Math.min(1.3, fromRect.width / Math.max(1, rect.width)));
        const sy = Math.max(0.75, Math.min(1.3, fromRect.height / Math.max(1, rect.height)));
        const originX = rect.left + rect.width / 2 > viewport.width / 2 ? 'right' : 'left';
        const originY = rect.top + rect.height / 2 > viewport.height / 2 ? 'bottom' : 'top';
        morphAnimRef.current = el.animate(
          [
            {
              transform: `translate3d(${Math.round(dx)}px, ${Math.round(dy)}px, 0) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`,
              opacity: 0.92,
              transformOrigin: `${originX} ${originY}`,
            },
            {
              transform: 'translate3d(0, 0, 0) scale(1, 1)',
              opacity: 1,
              transformOrigin: `${originX} ${originY}`,
            },
          ],
          { duration: 240, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' },
        );
      }
    }

    prevSizeRef.current = nextSize;
  }, [
    displayMode,
    minimized,
    edgeTab,
    pinOpen,
    hintOpen,
    demoOpen,
    ctxOpen,
    offPathVisible,
    successBanner,
    activeMission,
    dragPos,
    mobileCompactY,
    corner,
    mobileDock,
  ]);

  useEffect(() => {
    const onResize = () => {
      const isMobile = window.innerWidth < 640;
      const el = asideRef.current;
      if (!el || isDraggingRef.current) return;
      const rect = el.getBoundingClientRect();
      const size: FloatingRect = { width: rect.width, height: rect.height };
      const viewport = { width: window.innerWidth, height: window.innerHeight };

      if (isMobile !== lastIsMobileRef.current) {
        lastIsMobileRef.current = isMobile;
        if (!isMobile && persistedNormPosRef.current) {
          setDragPos(fromNormalizedPosition(persistedNormPosRef.current, size, viewport));
        }
        return;
      }

      if (!isMobile) {
        if (persistedNormPosRef.current) {
          setDragPos(fromNormalizedPosition(persistedNormPosRef.current, size, viewport));
        } else if (dragPos) {
          setDragPos(clampFloatingPoint(dragPos, size, viewport));
        }
      } else if (minimized && mobileCompactY !== null) {
        const clamped = clampFloatingPoint(
          { x: FLOATING_MARGIN, y: mobileCompactY },
          size,
          viewport,
        );
        setMobileCompactY(clamped.y);
      }
    };

    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      if (snapTimerRef.current) window.clearTimeout(snapTimerRef.current);
      if (livePulseTimerRef.current) window.clearTimeout(livePulseTimerRef.current);
      morphAnimRef.current?.cancel();
    };
  }, [dragPos, minimized, mobileCompactY]);

  // Smart Auto-Dodge when floating bar overlaps the active mission's target hotspot
  useEffect(() => {
    if (!activeMission || !currentScreenId) return;
    if (window.innerWidth < 640) return;
    if (isDraggingRef.current || displayMode === 'edge-tab' || postModal || pinOpen) return;
    if (Date.now() - lastManualMoveAtRef.current <= 10000) return;

    const timer = window.setTimeout(() => {
      const aside = asideRef.current;
      const stage = stageRef.current;
      if (!aside || !stage || isDraggingRef.current) return;
      const curHotspots = hotspotsByScreen.get(currentScreenId) ?? [];
      const targetHs =
        activeMission.successType === 'hotspot_click'
          ? curHotspots.find((h) => h.id === activeMission.successValue)
          : activeMission.successType === 'screen_reached'
            ? curHotspots.find((h) => h.targetScreenId === activeMission.successValue)
            : undefined;
      if (!targetHs) return;

      const stageRect = stage.getBoundingClientRect();
      if (stageRect.width <= 0 || stageRect.height <= 0) return;
      const obLeft = stageRect.left + (targetHs.xPct / 100) * stageRect.width;
      const obTop = stageRect.top + (targetHs.yPct / 100) * stageRect.height;
      const obW = (targetHs.wPct / 100) * stageRect.width;
      const obH = (targetHs.hPct / 100) * stageRect.height;
      const obRect: RectBox = {
        left: obLeft,
        top: obTop,
        right: obLeft + obW,
        bottom: obTop + obH,
        width: obW,
        height: obH,
      };

      const pRect = aside.getBoundingClientRect();
      const panelRect: RectBox = {
        left: pRect.left,
        top: pRect.top,
        right: pRect.right,
        bottom: pRect.bottom,
        width: pRect.width,
        height: pRect.height,
      };

      if (!rectsOverlap(panelRect, obRect, 10)) return;
      const viewport = { width: window.innerWidth, height: window.innerHeight };
      const dodge = computeDodgePosition(panelRect, obRect, viewport);
      captureMorphOrigin();
      if (dodge) {
        setCorner(dodge.corner);
        setDragPos(dodge.point);
        sessionStorage.setItem(PROTO_DOCK_STORAGE_KEY, dodge.corner);
        const norm = toNormalizedPosition(
          dodge.point,
          { width: panelRect.width, height: panelRect.height },
          viewport,
        );
        persistedNormPosRef.current = norm;
        try {
          sessionStorage.setItem(PROTO_POS_STORAGE_KEY, JSON.stringify(norm));
        } catch {
          // ignore
        }
        pulseProtoActivity('Menghindar agar target terlihat', 'info');
      } else if (displayMode === 'card') {
        setDisplayMode('pill');
        pulseProtoActivity('Diringkaskan agar target terlihat', 'info');
      }
    }, 350);

    return () => window.clearTimeout(timer);
  }, [
    activeMission,
    currentScreenId,
    displayMode,
    hotspotsByScreen,
    postModal,
    pinOpen,
    captureMorphOrigin,
    pulseProtoActivity,
  ]);

  const startFloatingDrag = (
    e: React.PointerEvent<HTMLElement>,
    opts: { isCompact: boolean; isEdgeTab?: boolean },
  ) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (opts.isCompact) {
      if (target.closest('[data-compact-action]')) return;
    } else if (target.closest('button')) {
      return;
    }

    const aside = asideRef.current;
    if (!aside) return;
    const isMobile = window.innerWidth < 640;

    if (isMobile && !opts.isCompact) {
      const downY = e.clientY;
      const onMobileUp = (upEv: PointerEvent) => {
        window.removeEventListener('pointerup', onMobileUp);
        window.removeEventListener('pointercancel', onMobileUp);
        const dy = upEv.clientY - downY;
        if (dy < -48 && mobileDock === 'bottom') {
          setMobileDock('top');
          setMobileCompactY(null);
          sessionStorage.setItem(PROTO_MOBILE_DOCK_STORAGE_KEY, 'top');
        } else if (dy > 48 && mobileDock === 'top') {
          setMobileDock('bottom');
          setMobileCompactY(null);
          sessionStorage.setItem(PROTO_MOBILE_DOCK_STORAGE_KEY, 'bottom');
        }
      };
      window.addEventListener('pointerup', onMobileUp);
      window.addEventListener('pointercancel', onMobileUp);
      return;
    }

    const handleEl = e.currentTarget;
    const originRect = aside.getBoundingClientRect();
    const size: FloatingRect = { width: originRect.width, height: originRect.height };
    const downX = e.clientX;
    const downY = e.clientY;
    const pointerId = e.pointerId;
    let didDrag = false;
    let rafId: number | null = null;
    let latestTarget: FloatingPoint = { x: originRect.left, y: originRect.top };
    let lastRawX = originRect.left;
    let lastRawDx = 0;
    const samples: { x: number; y: number; t: number }[] = [
      { x: downX, y: downY, t: performance.now() },
    ];

    const onMove = (moveEv: PointerEvent) => {
      const rawDx = moveEv.clientX - downX;
      const rawDy = moveEv.clientY - downY;
      lastRawDx = rawDx;
      if (!didDrag) {
        if (Math.hypot(rawDx, rawDy) < FLOATING_DRAG_THRESHOLD_PX) return;
        didDrag = true;
        setCoachmarkVisible(false);
        isDraggingRef.current = true;
        setIsDragging(true);
        setIsSnapping(false);
        try {
          handleEl.setPointerCapture?.(pointerId);
        } catch {
          // ignore
        }
      }

      const now = performance.now();
      samples.push({ x: moveEv.clientX, y: moveEv.clientY, t: now });
      while (samples.length > 5 || (samples.length > 2 && now - samples[0].t > 110)) {
        samples.shift();
      }

      const viewport = { width: window.innerWidth, height: window.innerHeight };
      if (isMobile || opts.isEdgeTab) {
        const rawY = originRect.top + rawDy;
        const minY = FLOATING_MARGIN;
        const maxY = Math.max(minY, viewport.height - size.height - FLOATING_MARGIN);
        let visualY = rawY;
        if (rawY < minY) visualY = minY + rubberbandOffset(rawY - minY);
        else if (rawY > maxY) visualY = maxY + rubberbandOffset(rawY - maxY);

        latestTarget = clampFloatingPoint(
          { x: originRect.left, y: rawY },
          size,
          viewport,
        );
        const dy = visualY - originRect.top;
        const edgeDx = opts.isEdgeTab ? rubberbandOffset(rawDx, 80, 0.45) : 0;
        if (rafId !== null) cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(() => {
          rafId = null;
          if (asideRef.current) {
            asideRef.current.style.transform = `translate3d(${edgeDx}px, ${dy}px, 0)`;
          }
        });
      } else {
        const rawX = originRect.left + rawDx;
        const rawY = originRect.top + rawDy;
        lastRawX = rawX;

        const minX = FLOATING_MARGIN;
        const maxX = Math.max(minX, viewport.width - size.width - FLOATING_MARGIN);
        const minY = FLOATING_MARGIN;
        const maxY = Math.max(minY, viewport.height - size.height - FLOATING_MARGIN);

        let visualX = rawX;
        if (rawX < minX) visualX = minX + rubberbandOffset(rawX - minX);
        else if (rawX > maxX) visualX = maxX + rubberbandOffset(rawX - maxX);

        let visualY = rawY;
        if (rawY < minY) visualY = minY + rubberbandOffset(rawY - minY);
        else if (rawY > maxY) visualY = maxY + rubberbandOffset(rawY - maxY);

        latestTarget = clampFloatingPoint({ x: rawX, y: rawY }, size, viewport);
        setEdgeDockPreview(detectEdgePeekIntent(rawX, 0, size, viewport));

        const dx = visualX - originRect.left;
        const dy = visualY - originRect.top;
        if (rafId !== null) cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(() => {
          rafId = null;
          if (asideRef.current) {
            asideRef.current.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
          }
        });
      }
    };

    const finish = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);

      setEdgeDockPreview(null);
      if (!didDrag) return;
      if (rafId !== null) cancelAnimationFrame(rafId);
      try {
        if (handleEl.hasPointerCapture?.(pointerId)) {
          handleEl.releasePointerCapture(pointerId);
        }
      } catch {
        // ignore
      }
      if (asideRef.current) {
        asideRef.current.style.transform = '';
      }
      isDraggingRef.current = false;
      setIsDragging(false);
      lastManualMoveAtRef.current = Date.now();

      if (opts.isCompact) {
        suppressCompactClickRef.current = true;
        window.setTimeout(() => {
          suppressCompactClickRef.current = false;
        }, 80);
      }

      let vx = 0;
      let vy = 0;
      if (samples.length >= 2) {
        const first = samples[0];
        const last = samples[samples.length - 1];
        const dtSec = Math.max(0.016, (last.t - first.t) / 1000);
        vx = (last.x - first.x) / dtSec;
        vy = (last.y - first.y) / dtSec;
      }

      const viewport = { width: window.innerWidth, height: window.innerHeight };
      if (isMobile) {
        const projectedY = latestTarget.y + projectMomentum(vy, 0.99, 140);
        const snapped = snapFloatingPointToEdges(
          { x: latestTarget.x, y: projectedY },
          size,
          viewport,
        );
        const maxY = Math.max(FLOATING_MARGIN, viewport.height - size.height - FLOATING_MARGIN);
        let nextEdge: MobileDockEdge;
        if (snapped.y <= FLOATING_MARGIN) {
          nextEdge = 'top';
          setMobileCompactY(null);
        } else if (snapped.y >= maxY) {
          nextEdge = 'bottom';
          setMobileCompactY(null);
        } else {
          nextEdge = snapped.y + size.height / 2 < viewport.height / 2 ? 'top' : 'bottom';
          setMobileCompactY(snapped.y);
        }
        setMobileDock(nextEdge);
        sessionStorage.setItem(PROTO_MOBILE_DOCK_STORAGE_KEY, nextEdge);
        return;
      }

      if (opts.isEdgeTab) {
        const edge = edgeTab?.edge ?? 'right';
        const pulledOut =
          (edge === 'left' && lastRawDx > 56) || (edge === 'right' && lastRawDx < -56);
        if (pulledOut) {
          captureMorphOrigin();
          const nextCorner: DockCorner = edge === 'left' ? 'top-left' : 'top-right';
          setCorner(nextCorner);
          setDragPos(null);
          persistedNormPosRef.current = null;
          sessionStorage.setItem(PROTO_DOCK_STORAGE_KEY, nextCorner);
          sessionStorage.removeItem(PROTO_POS_STORAGE_KEY);
          setDisplayMode('card');
          return;
        }
        const minY = FLOATING_MARGIN;
        const maxY = Math.max(minY, viewport.height - size.height - FLOATING_MARGIN);
        const ry = maxY > minY ? Math.min(1, Math.max(0, (latestTarget.y - minY) / (maxY - minY))) : 0.45;
        const nextTab: PersistedEdgeTabState = { edge, ry };
        setEdgeTab(nextTab);
        sessionStorage.setItem(PROTO_EDGE_TAB_STORAGE_KEY, JSON.stringify(nextTab));
        return;
      }

      const edgeIntent = detectEdgePeekIntent(lastRawX, vx, size, viewport);
      if (edgeIntent) {
        captureMorphOrigin();
        const minY = FLOATING_MARGIN;
        const maxY = Math.max(minY, viewport.height - 120 - FLOATING_MARGIN);
        const ry = maxY > minY ? Math.min(1, Math.max(0, (latestTarget.y - minY) / (maxY - minY))) : 0.45;
        const nextTab: PersistedEdgeTabState = { edge: edgeIntent, ry };
        setEdgeTab(nextTab);
        sessionStorage.setItem(PROTO_EDGE_TAB_STORAGE_KEY, JSON.stringify(nextTab));
        setDisplayMode('edge-tab');
        return;
      }

      const projected: FloatingPoint = {
        x: latestTarget.x + projectMomentum(vx),
        y: latestTarget.y + projectMomentum(vy),
      };
      const snapped = snapFloatingPointToEdges(projected, size, viewport);
      const didSnap = snapped.x !== latestTarget.x || snapped.y !== latestTarget.y;
      setDragPos(snapped);
      const norm = toNormalizedPosition(snapped, size, viewport);
      persistedNormPosRef.current = norm;
      try {
        sessionStorage.setItem(PROTO_POS_STORAGE_KEY, JSON.stringify(norm));
      } catch {
        // ignore
      }
      if (didSnap) {
        triggerSnapAnimation();
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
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
        const prevUnfinished = cps.slice(0, i).some((prev) => prev.required !== false && !reached.has(prev.id));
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

  const navigateToScreen = (
    targetScreenId: string,
    transitionType: PrototypeHotspotDto['transitionType'],
  ) => {
    if (!screensById.has(targetScreenId)) return;
    if (currentScreenId) {
      setHistoryStack((prev) => [...prev, currentScreenId]);
    }
    setOverlayScreenId(null);
    setCurrentScreenId(targetScreenId);

    if (transitionType === 'dissolve') setTransitionClass('utest-dissolve');
    else setTransitionClass('');

    // Check Off-Path Screen Guard
    if (activeCfg?.offPathGuardEnabled && activeCfg.allowedUrlPatterns.length > 0) {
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

    // Check screen_reached success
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
    clientX: number,
    clientY: number,
    flags: { isWrongClick: boolean; isRageClick: boolean; isDeadClick: boolean },
    hotspot?: PrototypeHotspotDto,
  ) => {
    if (!config || !config.enableClickTracking || !currentScreenId) return;
    const screen = screensById.get(currentScreenId);
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect || !screen) return;

    const xPct = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
    const yPct = Math.max(0, Math.min(100, ((clientY - rect.top) / rect.height) * 100));

    clickQueueRef.current.push({
      missionId: activeMission?.id ?? null,
      pageUrl: screenPageUrl(currentScreenId),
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

  const handleHotspotClick = (e: React.MouseEvent, hs: PrototypeHotspotDto) => {
    e.stopPropagation();
    if (postModal || successBanner || singlePreviewDone || !activeMission || !activeCfg) return;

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
          e.clientX,
          e.clientY,
          { isWrongClick: true, isRageClick: false, isDeadClick: false },
          hs,
        );
        showToast(activeCfg.strictGuardMessage || 'Ups, bukan tombol ini.');
        recordHintOpened('auto_strict_guard');
        return;
      }
    }

    logStageClick(
      e.clientX,
      e.clientY,
      { isWrongClick: false, isRageClick: false, isDeadClick: false },
      hs,
    );

    if (activeMission.successType === 'hotspot_click' && activeMission.successValue === hs.id) {
      if (hs.actionType === 'navigate' && hs.targetScreenId && screensById.has(hs.targetScreenId)) {
        setCurrentScreenId(hs.targetScreenId);
      }
      triggerTaskFinish('success');
      return;
    }

    if (hs.actionType === 'navigate' && hs.targetScreenId) {
      navigateToScreen(hs.targetScreenId, hs.transitionType);
    } else if (hs.actionType === 'overlay' && hs.targetScreenId && screensById.has(hs.targetScreenId)) {
      setOverlayPos(hs.overlayPosition || 'center');
      setOverlayScreenId(hs.targetScreenId);
      const checkpointsSatisfied = recordScreenCheckpoint(hs.targetScreenId);
      if (
        activeMission.successType === 'screen_reached' &&
        activeMission.successValue === hs.targetScreenId
      ) {
        if (checkpointsSatisfied) triggerTaskFinish('success');
        else showToast('Selesaikan langkah sebelumnya terlebih dahulu.');
      }
    } else if (hs.actionType === 'back') {
      if (overlayScreenId) {
        setOverlayScreenId(null);
      } else if (historyStack.length > 0) {
        const prevId = historyStack[historyStack.length - 1];
        setHistoryStack((st) => st.slice(0, -1));
        setCurrentScreenId(prevId);
        const checkpointsSatisfied = recordScreenCheckpoint(prevId);
        if (
          activeMission.successType === 'screen_reached' &&
          activeMission.successValue === prevId
        ) {
          if (checkpointsSatisfied) triggerTaskFinish('success');
          else showToast('Selesaikan langkah sebelumnya terlebih dahulu.');
        }
      }
    } else if (hs.actionType === 'close_overlay') {
      setOverlayScreenId(null);
    }
  };

  const handleStageMissClick = (e: React.MouseEvent) => {
    if (postModal || successBanner || singlePreviewDone || !activeMission || !activeCfg) return;
    resetIdleTimer();
    clickCountRef.current++;
    deadClickCountRef.current++;

    const now = Date.now();
    recentMissClicksRef.current = recentMissClicksRef.current.filter((c) => now - c.ts <= 1000);
    recentMissClicksRef.current.push({ x: e.clientX, y: e.clientY, ts: now });

    const closeClicks = recentMissClicksRef.current.filter(
      (c) => Math.hypot(c.x - e.clientX, c.y - e.clientY) <= 40,
    );
    const isRage = closeClicks.length >= 3;
    if (isRage) {
      rageClickCountRef.current++;
      recentMissClicksRef.current = [];
    }

    const rect = stageRef.current?.getBoundingClientRect();
    if (rect) {
      setMissRipple({
        x: ((e.clientX - rect.left) / rect.width) * 100,
        y: ((e.clientY - rect.top) / rect.height) * 100,
        key: now,
      });
      window.setTimeout(() => setMissRipple((prev) => (prev?.key === now ? null : prev)), 450);
    }

    logStageClick(e.clientX, e.clientY, {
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

  if (!sessionToken || isError) {
    return (
      <main className="min-h-dvh bg-zinc-50 flex items-center justify-center p-4">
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
      <div className="min-h-dvh bg-ios-bg flex items-center justify-center p-4">
        <div className="w-72 h-[520px] rounded-2xl bg-ios-fill animate-pulse" />
      </div>
    );
  }

  const activeScreen = currentScreenId ? screensById.get(currentScreenId) ?? null : null;
  const overlayScreen = overlayScreenId ? screensById.get(overlayScreenId) ?? null : null;
  const activeHotspots = activeScreen ? hotspotsByScreen.get(activeScreen.id) ?? [] : [];
  const overlayHotspots = overlayScreen ? hotspotsByScreen.get(overlayScreen.id) ?? [] : [];
  const isDesktopFrame =
    config.prototypeConfig.viewportPreset === 'desktop' ||
    (activeScreen ? activeScreen.width > activeScreen.height : false);
  const startScreenId =
    (activeMission && config.screens.find((s) => s.id === activeMission.startUrl)?.id) ??
    config.screens[0]?.id ??
    null;

  return (
    <div
      className={`min-h-dvh utest-dot-grid flex flex-col items-center justify-center p-3 sm:p-6 ${
        !isDesktopFrame ? 'max-sm:bg-white max-sm:p-0' : ''
      }`}
    >
      {/* Prototype Stage */}
      {activeScreen ? (
        <div
          id="utest-proto-stage"
          ref={stageRef}
          onClick={handleStageMissClick}
          className={`relative bg-white border border-zinc-200 shadow-sm overflow-x-hidden ${
            activeScreen.scrollDirection === 'vertical' ? 'overflow-y-auto max-h-[88dvh]' : 'overflow-y-hidden'
          } ${
            isDesktopFrame
              ? 'w-full max-w-5xl rounded-lg'
              : 'w-full max-w-[390px] rounded-2xl max-sm:max-w-none max-sm:rounded-none max-sm:border-0 max-sm:shadow-none max-sm:min-h-dvh'
          } ${transitionClass}`}
          style={{
            aspectRatio:
              activeScreen.scrollDirection === 'vertical'
                ? undefined
                : `${activeScreen.width} / ${activeScreen.height}`,
          }}
        >
          <div
            className="relative w-full"
            style={{ aspectRatio: `${activeScreen.width} / ${activeScreen.height}` }}
          >
            {screenImgFailed ? (
              <div className="w-full h-full flex flex-col items-center justify-center gap-2 bg-zinc-50 text-zinc-600 p-4 text-center">
                <ShieldAlert className="w-6 h-6 text-amber-500" aria-hidden="true" />
                <p className="text-xs font-medium">Gambar screen gagal dimuat</p>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setScreenImgFailed(false);
                    setScreenImgRetry((r) => r + 1);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 text-white text-xs font-medium cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  Muat Ulang
                </button>
              </div>
            ) : (
              <img
                src={
                  screenImgRetry > 0
                    ? `${activeScreen.imageUrl}${activeScreen.imageUrl.includes('?') ? '&' : '?'}r=${screenImgRetry}`
                    : activeScreen.imageUrl
                }
                alt={activeScreen.name}
                width={activeScreen.width}
                height={activeScreen.height}
                fetchPriority="high"
                decoding="async"
                draggable={false}
                onError={() => {
                  if (screenImgRetry < 1) {
                    window.setTimeout(() => setScreenImgRetry((r) => r + 1), 800);
                  } else {
                    setScreenImgFailed(true);
                  }
                }}
                className="w-full h-full object-fill block select-none"
              />
            )}

            {activeHotspots.map((hs) => {
              const isSpotlit = spotlightHotspotId === hs.id;
              const calloutBelow = hs.yPct < 22;
              const spotLabel = (
                activeMission?.hintText ||
                hs.label ||
                'Klik di sini'
              ).slice(0, 90);
              return (
                <div
                  key={hs.id}
                  className="absolute"
                  style={{
                    left: `${hs.xPct}%`,
                    top: `${hs.yPct}%`,
                    width: `${hs.wPct}%`,
                    height: `${hs.hPct}%`,
                  }}
                >
                  <button
                    type="button"
                    aria-label={hs.label || 'Area interaktif'}
                    onClick={(e) => handleHotspotClick(e, hs)}
                    className={`w-full h-full cursor-pointer bg-transparent focus-visible:outline-2 focus-visible:outline-zinc-900 ${
                      isSpotlit
                        ? 'ring-4 ring-amber-400/80 bg-amber-300/20 rounded utest-ring-notice'
                        : ''
                    }`}
                  />
                  {isSpotlit && (
                    <div
                      className={`pointer-events-none absolute left-1/2 -translate-x-1/2 z-30 flex items-center gap-1 w-max max-w-[220px] ${
                        calloutBelow
                          ? 'top-[calc(100%+8px)] flex-col-reverse'
                          : 'bottom-[calc(100%+8px)] flex-col'
                      }`}
                    >
                      <span className="bg-zinc-900 text-white text-[11px] font-semibold leading-snug px-2.5 py-1 rounded-md shadow-md text-center">
                        {spotLabel}
                      </span>
                      {calloutBelow ? (
                        <ArrowUp
                          className="w-4 h-4 text-amber-500 drop-shadow utest-nudge-down"
                          aria-hidden="true"
                        />
                      ) : (
                        <ArrowDown
                          className="w-4 h-4 text-amber-500 drop-shadow utest-nudge-up"
                          aria-hidden="true"
                        />
                      )}
                    </div>
                  )}
                </div>
              );
            })}

            {missRipple && (
              <span
                key={missRipple.key}
                aria-hidden="true"
                className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 w-8 h-8 rounded-full border-2 border-zinc-900/40 utest-ripple-once"
                style={{ left: `${missRipple.x}%`, top: `${missRipple.y}%` }}
              />
            )}
          </div>

          {/* Overlay Screen Layer */}
          {overlayScreen && (
            <div
              onClick={(e) => {
                e.stopPropagation();
                setOverlayScreenId(null);
              }}
              className={`absolute inset-0 z-20 bg-zinc-950/45 flex p-3 ${
                overlayPos === 'bottom'
                  ? 'items-end justify-center'
                  : overlayPos === 'top_left'
                    ? 'items-start justify-start'
                    : 'items-center justify-center'
              }`}
            >
              <div
                onClick={(e) => {
                  e.stopPropagation();
                  handleStageMissClick(e);
                }}
                className="relative bg-white rounded-xl overflow-hidden shadow-lg max-w-full"
                style={{
                  width: `${Math.min(100, Math.round((overlayScreen.width / activeScreen.width) * 100))}%`,
                  aspectRatio: `${overlayScreen.width} / ${overlayScreen.height}`,
                }}
              >
                {overlayImgFailed ? (
                  <div className="w-full h-full flex flex-col items-center justify-center gap-2 bg-zinc-50 text-zinc-600 p-4 text-center">
                    <ShieldAlert className="w-5 h-5 text-amber-500" aria-hidden="true" />
                    <p className="text-xs font-medium">Overlay gagal dimuat</p>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setOverlayImgFailed(false);
                        setOverlayImgRetry((r) => r + 1);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-900 text-white text-xs font-medium cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" aria-hidden="true" />
                      Muat Ulang
                    </button>
                  </div>
                ) : (
                  <img
                    src={
                      overlayImgRetry > 0
                        ? `${overlayScreen.imageUrl}${overlayScreen.imageUrl.includes('?') ? '&' : '?'}r=${overlayImgRetry}`
                        : overlayScreen.imageUrl
                    }
                    alt={overlayScreen.name}
                    width={overlayScreen.width}
                    height={overlayScreen.height}
                    loading="lazy"
                    decoding="async"
                    draggable={false}
                    onError={() => {
                      if (overlayImgRetry < 1) {
                        window.setTimeout(() => setOverlayImgRetry((r) => r + 1), 800);
                      } else {
                        setOverlayImgFailed(true);
                      }
                    }}
                    className="w-full h-full object-fill block select-none"
                  />
                )}
                {overlayHotspots.map((hs) => (
                  <button
                    key={hs.id}
                    type="button"
                    aria-label={hs.label || 'Area interaktif overlay'}
                    onClick={(e) => handleHotspotClick(e, hs)}
                    className="absolute cursor-pointer bg-transparent"
                    style={{
                      left: `${hs.xPct}%`,
                      top: `${hs.yPct}%`,
                      width: `${hs.wPct}%`,
                      height: `${hs.hPct}%`,
                    }}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <EmptyState
          icon={ShieldAlert}
          message="Prototype ini belum memiliki screen yang dapat ditampilkan."
        />
      )}

      {/* Magnetic Edge-Dock Guide */}
      {edgeDockPreview && (
        <div
          aria-hidden="true"
          className={`hidden sm:block fixed top-[18vh] bottom-[18vh] w-1.5 rounded-full bg-emerald-500 shadow-[0_0_16px_rgba(16,185,129,0.5)] pointer-events-none z-30 transition-opacity duration-150 ${
            edgeDockPreview === 'left' ? 'left-1.5' : 'right-1.5'
          }`}
        />
      )}

      {/* Floating Mission Bar (Excluded from rrweb) */}
      {activeMission && (() => {
        const isMobileViewport = typeof window !== 'undefined' && window.innerWidth < 640;
        const effectiveMode: FloatingDisplayMode =
          isMobileViewport && displayMode === 'edge-tab' ? 'pill' : displayMode;
        const activeEdge = edgeTab?.edge ?? 'right';
        const nearTop = isMobileViewport
          ? effectiveMode === 'pill' && mobileCompactY !== null
            ? mobileCompactY < window.innerHeight / 2
            : mobileDock === 'top'
          : effectiveMode === 'edge-tab' && edgeTab
            ? edgeTab.ry < 0.5
            : dragPos
              ? dragPos.y + (prevSizeRef.current?.height ?? 160) / 2 < window.innerHeight / 2
              : corner === 'top-left' || corner === 'top-right';

        const hasHint =
          activeMission.hintText.trim() !== '' || Boolean(activeCfg?.visualHintEnabled);
        const compactInstr =
          formatCompactInstruction(activeMission.instruction) || activeMission.title;
        const nextCorner = getNextDockCorner(corner);
        const { label: nextCornerLabel, Icon: NextCornerIcon } = getProtoCornerMeta(nextCorner);
        const preferredEdge: SideTabEdge = corner.endsWith('left') ? 'left' : 'right';

        const desktopPosClass =
          effectiveMode === 'edge-tab'
            ? activeEdge === 'left'
              ? 'sm:left-0 sm:right-auto sm:bottom-auto'
              : 'sm:right-0 sm:left-auto sm:bottom-auto'
            : dragPos
              ? 'sm:right-auto sm:bottom-auto'
              : corner === 'bottom-right'
                ? 'sm:bottom-5 sm:right-5 sm:left-auto sm:top-auto'
                : corner === 'bottom-left'
                  ? 'sm:bottom-5 sm:left-5 sm:right-auto sm:top-auto'
                  : corner === 'top-left'
                    ? 'sm:top-5 sm:left-5 sm:right-auto sm:bottom-auto'
                    : 'sm:top-5 sm:right-5 sm:left-auto sm:bottom-auto';

        const mobilePosClass =
          effectiveMode === 'pill'
            ? `max-sm:left-3 max-sm:right-3 max-sm:w-[calc(100vw-24px)] ${
                mobileCompactY === null
                  ? mobileDock === 'top'
                    ? 'max-sm:top-3 max-sm:bottom-auto'
                    : 'max-sm:bottom-3 max-sm:top-auto'
                  : 'max-sm:bottom-auto'
              }`
            : `max-sm:left-0 max-sm:right-0 ${
                mobileDock === 'top'
                  ? 'max-sm:top-0 max-sm:bottom-auto'
                  : 'max-sm:bottom-0 max-sm:top-auto'
              }`;

        const edgeTopPx =
          typeof window !== 'undefined'
            ? Math.round(
                FLOATING_MARGIN +
                  (edgeTab?.ry ?? 0.45) *
                    Math.max(0, window.innerHeight - 130 - FLOATING_MARGIN * 2),
              )
            : 240;

        const asideStyle: React.CSSProperties | undefined = isMobileViewport
          ? effectiveMode === 'pill' && mobileCompactY !== null
            ? { top: mobileCompactY, bottom: 'auto' }
            : undefined
          : effectiveMode === 'edge-tab'
            ? { top: edgeTopPx, bottom: 'auto' }
            : dragPos
              ? { left: dragPos.x, top: dragPos.y }
              : undefined;

        const toastBanner = toastMsg ? (
          <div
            role="alert"
            className={`${
              nearTop ? 'mt-2' : 'mb-2'
            } mx-3 sm:mx-0 bg-rose-50 text-rose-800 border border-rose-200 rounded-lg px-3 py-2 text-xs font-medium shadow-sm flex items-center gap-2`}
          >
            <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
            <span>{toastMsg}</span>
          </div>
        ) : null;

        return (
          <aside
            ref={asideRef}
            id="utest-proto-mission-bar"
            aria-label="Panduan tugas prototype"
            onClick={(e) => e.stopPropagation()}
            style={asideStyle}
            className={`fixed z-40 ${
              isDragging
                ? 'transition-none will-change-transform'
                : isSnapping
                  ? 'transition-[left,top] duration-200 ease-out motion-reduce:transition-none'
                  : ''
            } ${
              effectiveMode === 'edge-tab'
                ? `sm:w-auto ${desktopPosClass}`
                : effectiveMode === 'pill'
                  ? `sm:w-auto sm:max-w-[440px] ${desktopPosClass} ${mobilePosClass}`
                  : `sm:w-[350px] ${desktopPosClass} ${mobilePosClass}`
            }`}
          >
            {!nearTop && toastBanner}
            {!nearTop && coachmarkVisible && !toastMsg && effectiveMode === 'card' && (
              <button
                type="button"
                onClick={() => setCoachmarkVisible(false)}
                className="mb-2 mx-3 sm:mx-0 w-[calc(100%-24px)] sm:w-full bg-ios-primary text-ios-primary-fg text-[11px] font-medium px-3 py-1.5 rounded-xl shadow-[var(--ios-shadow-sheet)] flex items-center justify-between gap-2 cursor-pointer utest-pressable"
              >
                <span>Geser atau sematkan ke tepi jika menutupi layar</span>
                <span aria-hidden="true" className="opacity-70">×</span>
              </button>
            )}

            {effectiveMode === 'edge-tab' ? (
              <div
                onPointerDown={(e) => startFloatingDrag(e, { isCompact: true, isEdgeTab: true })}
                className={`bg-ios-surface/95 backdrop-blur-md text-ios-ink border shadow-[var(--ios-shadow-sheet)] w-[42px] py-2.5 px-1.5 flex flex-col items-center gap-2 touch-none select-none transition-transform duration-150 ${
                  activeEdge === 'left'
                    ? 'border-l-0 rounded-r-2xl hover:translate-x-1'
                    : 'border-r-0 rounded-l-2xl hover:-translate-x-1'
                } ${isDragging ? 'cursor-grabbing border-ios-sep-strong shadow-2xl' : 'cursor-grab border-ios-sep'}`}
              >
                <GripVertical className="w-3 h-3 text-ios-secondary shrink-0" aria-hidden="true" />
                <button
                  type="button"
                  title={activeMission.title}
                  aria-label="Buka panel tugas"
                  onClick={() => {
                    if (suppressCompactClickRef.current) {
                      suppressCompactClickRef.current = false;
                      return;
                    }
                    captureMorphOrigin();
                    lastManualMoveAtRef.current = Date.now();
                    setDisplayMode('card');
                  }}
                  className="flex flex-col items-center gap-1.5 w-full cursor-pointer"
                >
                  <span className="w-2 h-2 rounded-full bg-emerald-500 ring-4 ring-emerald-500/20" />
                  <span className="text-[10.5px] font-bold tabular-nums text-ios-ink">
                    T{missionIdx + 1}/{config.missions.length}
                  </span>
                  {pinCount > 0 && (
                    <span className="px-1.5 py-0.2 rounded-full bg-violet-600 text-white text-[9.5px] font-bold tabular-nums">
                      {pinCount}
                    </span>
                  )}
                  {activeEdge === 'left' ? (
                    <ChevronRight className="w-3.5 h-3.5 text-ios-secondary" />
                  ) : (
                    <ChevronLeft className="w-3.5 h-3.5 text-ios-secondary" />
                  )}
                </button>
              </div>
            ) : effectiveMode === 'pill' ? (
              <div
                onPointerDown={(e) => startFloatingDrag(e, { isCompact: true, isEdgeTab: false })}
                className={`bg-ios-surface/95 backdrop-blur-md text-ios-ink border rounded-full pl-2.5 pr-1.5 py-1.5 flex items-center gap-1.5 min-h-[40px] touch-none select-none ${
                  isDragging
                    ? 'cursor-grabbing border-ios-sep-strong shadow-2xl'
                    : 'cursor-grab border-ios-sep shadow-[var(--ios-shadow-sheet)]'
                }`}
              >
                <GripVertical className="w-3.5 h-3.5 text-ios-secondary shrink-0" aria-hidden="true" />
                <button
                  type="button"
                  title={compactInstr}
                  onClick={() => {
                    if (suppressCompactClickRef.current) {
                      suppressCompactClickRef.current = false;
                      return;
                    }
                    captureMorphOrigin();
                    lastManualMoveAtRef.current = Date.now();
                    setDisplayMode('card');
                  }}
                  className="flex items-center gap-1.5 min-w-0 flex-1 min-h-[28px] text-left cursor-inherit"
                >
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-ios-primary text-ios-primary-fg tabular-nums shrink-0">
                    Task {missionIdx + 1}/{config.missions.length}
                  </span>
                  {livePulse ? (
                    <span className="text-[11.5px] font-semibold text-emerald-600 dark:text-emerald-400 truncate">
                      {livePulse.text}
                    </span>
                  ) : (
                    <span className="text-xs font-medium text-ios-ink truncate">
                      {compactInstr}
                    </span>
                  )}
                </button>
                <div data-compact-action className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    title="Tandai kendala di momen ini"
                    aria-label="Tandai kendala"
                    onClick={() => {
                      captureMorphOrigin();
                      setDisplayMode('card');
                      setPinOpen(true);
                      setPinCapturedAtMs(Date.now());
                    }}
                    className="w-9 h-9 sm:w-7 sm:h-7 rounded-full border border-ios-sep bg-ios-surface text-ios-secondary hover:bg-ios-fill hover:text-ios-ink flex items-center justify-center cursor-pointer utest-pressable"
                  >
                    <Pin className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  {hasHint && (
                    <button
                      type="button"
                      title="Petunjuk"
                      aria-label="Buka petunjuk"
                      onClick={() => {
                        captureMorphOrigin();
                        setDisplayMode('card');
                        if (!hintOpen) recordHintOpened('manual');
                      }}
                      className={`w-9 h-9 sm:w-7 sm:h-7 rounded-full border flex items-center justify-center cursor-pointer transition-colors utest-pressable ${
                        hintOpen
                          ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-200'
                          : 'bg-ios-surface border-ios-sep text-ios-secondary hover:bg-ios-fill hover:text-ios-ink'
                      }`}
                    >
                      <Lightbulb className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                  <button
                    type="button"
                    title="Sematkan ke tepi layar"
                    aria-label="Sematkan ke tepi layar"
                    onClick={() => {
                      captureMorphOrigin();
                      const nextTab: PersistedEdgeTabState = {
                        edge: preferredEdge,
                        ry: edgeTab?.ry ?? 0.45,
                      };
                      setEdgeTab(nextTab);
                      sessionStorage.setItem(PROTO_EDGE_TAB_STORAGE_KEY, JSON.stringify(nextTab));
                      lastManualMoveAtRef.current = Date.now();
                      setDisplayMode('edge-tab');
                    }}
                    className="hidden sm:flex w-7 h-7 rounded-full border border-ios-sep bg-ios-surface text-ios-secondary hover:bg-ios-fill hover:text-ios-ink items-center justify-center cursor-pointer utest-pressable"
                  >
                    {preferredEdge === 'left' ? (
                      <PanelLeft className="w-3.5 h-3.5" aria-hidden="true" />
                    ) : (
                      <PanelRight className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                  </button>
                  <button
                    type="button"
                    title={mobileDock === 'bottom' ? 'Pindah ke atas' : 'Pindah ke bawah'}
                    aria-label={mobileDock === 'bottom' ? 'Pindah ke atas' : 'Pindah ke bawah'}
                    onClick={() => {
                      const next = mobileDock === 'bottom' ? 'top' : 'bottom';
                      setMobileDock(next);
                      setMobileCompactY(null);
                      sessionStorage.setItem(PROTO_MOBILE_DOCK_STORAGE_KEY, next);
                    }}
                    className="sm:hidden w-9 h-9 rounded-full border border-ios-sep bg-ios-surface text-ios-secondary hover:bg-ios-fill hover:text-ios-ink flex items-center justify-center cursor-pointer utest-pressable"
                  >
                    {mobileDock === 'bottom' ? (
                      <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                    ) : (
                      <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                  </button>
                  <button
                    type="button"
                    title="Buka detail tugas"
                    aria-label="Buka detail tugas"
                    onClick={() => {
                      captureMorphOrigin();
                      lastManualMoveAtRef.current = Date.now();
                      setDisplayMode('card');
                    }}
                    className="w-9 h-9 sm:w-7 sm:h-7 rounded-full border border-ios-sep bg-ios-surface text-ios-secondary hover:bg-ios-fill hover:text-ios-ink flex items-center justify-center cursor-pointer utest-pressable"
                  >
                    {nearTop ? (
                      <ChevronDown className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronUp className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>
            ) : (
              <div
                className={`bg-ios-surface/95 backdrop-blur-md text-ios-ink border overflow-hidden max-sm:max-h-[40dvh] max-sm:overflow-y-auto ${
                  mobileDock === 'top'
                    ? 'max-sm:rounded-b-[20px] max-sm:border-t-0'
                    : 'max-sm:rounded-t-[20px] max-sm:border-b-0'
                } sm:rounded-[20px] ${
                  isDragging
                    ? 'border-ios-sep-strong shadow-2xl'
                    : 'border-ios-sep shadow-[var(--ios-shadow-sheet)]'
                }`}
              >
                {config.isPreview && (
                  <div className="bg-violet-50 dark:bg-violet-950/50 border-b border-violet-200 dark:border-violet-800/60 px-3 py-1.5 flex items-center justify-between text-[11px] font-semibold text-violet-700 dark:text-violet-300">
                    <span>MODE PREVIEW</span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => initMission(missionIdx, config)}
                        className="inline-flex items-center gap-1 hover:underline cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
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
                )}

                <div className="h-[3px] bg-ios-fill">
                  <div
                    className="h-full bg-ios-primary transition-[width] duration-200"
                    style={{
                      width: `${((missionIdx + 1) / Math.max(1, config.missions.length)) * 100}%`,
                    }}
                  />
                </div>

                <div
                  title="Geser panel (klik 2x untuk reset posisi)"
                  onPointerDown={(e) => startFloatingDrag(e, { isCompact: false })}
                  onDoubleClick={(e) => {
                    if ((e.target as HTMLElement).closest('button')) return;
                    if (window.innerWidth < 640) return;
                    setCorner('bottom-right');
                    setDragPos(null);
                    persistedNormPosRef.current = null;
                    sessionStorage.setItem(PROTO_DOCK_STORAGE_KEY, 'bottom-right');
                    sessionStorage.removeItem(PROTO_POS_STORAGE_KEY);
                  }}
                  className={`px-3 py-2.5 border-b border-ios-sep flex items-center justify-between gap-2 touch-none select-none ${
                    isDragging ? 'cursor-grabbing' : 'cursor-grab'
                  }`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <GripVertical className="w-3.5 h-3.5 text-ios-secondary shrink-0" aria-hidden="true" />
                    <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded-md bg-ios-primary text-ios-primary-fg tabular-nums shrink-0">
                      Task {missionIdx + 1}/{config.missions.length}
                    </span>
                    {activeCfg && activeCfg.showCheckpointsInBar && activeCfg.checkpoints.length > 0 && (
                      <span className="text-[11px] font-medium px-1.5 py-0.5 rounded-md bg-ios-fill border border-ios-sep text-ios-secondary tabular-nums shrink-0">
                        {reachedCheckpointCount}/{activeCfg.checkpoints.length} langkah
                      </span>
                    )}
                    <span className="text-xs font-semibold text-ios-ink truncate">
                      {activeMission.title}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {startScreenId && activeScreen && activeScreen.id !== startScreenId && (
                      <button
                        type="button"
                        onClick={() => {
                          setCurrentScreenId(startScreenId);
                          setOverlayScreenId(null);
                          setHistoryStack([]);
                          setOffPathVisible(false);
                        }}
                        title="Kembali ke Screen Awal"
                        aria-label="Kembali ke Screen Awal"
                        className="min-w-[36px] min-h-[36px] sm:min-w-[28px] sm:min-h-[28px] inline-flex items-center justify-center rounded-lg border border-ios-sep text-ios-secondary hover:bg-ios-fill hover:text-ios-ink cursor-pointer utest-pressable"
                      >
                        <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setCoachmarkVisible(false);
                        captureMorphOrigin();
                        lastManualMoveAtRef.current = Date.now();
                        const next = getNextDockCorner(corner);
                        setCorner(next);
                        setDragPos(null);
                        persistedNormPosRef.current = null;
                        sessionStorage.setItem(PROTO_DOCK_STORAGE_KEY, next);
                        sessionStorage.removeItem(PROTO_POS_STORAGE_KEY);
                      }}
                      title={nextCornerLabel}
                      aria-label={nextCornerLabel}
                      className="hidden sm:inline-flex min-w-[28px] min-h-[28px] items-center justify-center rounded-lg border border-ios-sep text-ios-secondary hover:bg-ios-fill hover:text-ios-ink cursor-pointer utest-pressable"
                    >
                      <NextCornerIcon className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCoachmarkVisible(false);
                        captureMorphOrigin();
                        const viewportH = window.innerHeight;
                        const curTop = asideRef.current?.getBoundingClientRect().top ?? viewportH * 0.45;
                        const ry = Math.min(1, Math.max(0, curTop / Math.max(1, viewportH - 120)));
                        const nextTab: PersistedEdgeTabState = { edge: preferredEdge, ry };
                        setEdgeTab(nextTab);
                        sessionStorage.setItem(PROTO_EDGE_TAB_STORAGE_KEY, JSON.stringify(nextTab));
                        lastManualMoveAtRef.current = Date.now();
                        setPinOpen(false);
                        setDisplayMode('edge-tab');
                      }}
                      title="Sematkan ke tepi layar"
                      aria-label="Sematkan ke tepi layar"
                      className="hidden sm:inline-flex min-w-[28px] min-h-[28px] items-center justify-center rounded-lg border border-ios-sep text-ios-secondary hover:bg-ios-fill hover:text-ios-ink cursor-pointer utest-pressable"
                    >
                      {preferredEdge === 'left' ? (
                        <PanelLeft className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <PanelRight className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCoachmarkVisible(false);
                        const next = mobileDock === 'bottom' ? 'top' : 'bottom';
                        setMobileDock(next);
                        setMobileCompactY(null);
                        sessionStorage.setItem(PROTO_MOBILE_DOCK_STORAGE_KEY, next);
                      }}
                      title={mobileDock === 'bottom' ? 'Pindah ke atas' : 'Pindah ke bawah'}
                      aria-label={mobileDock === 'bottom' ? 'Pindah ke atas' : 'Pindah ke bawah'}
                      className="sm:hidden min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg border border-ios-sep text-ios-secondary hover:bg-ios-fill hover:text-ios-ink cursor-pointer utest-pressable"
                    >
                      {mobileDock === 'bottom' ? (
                        <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCoachmarkVisible(false);
                        captureMorphOrigin();
                        lastManualMoveAtRef.current = Date.now();
                        setPinOpen(false);
                        setDisplayMode('pill');
                      }}
                      title="Ringkaskan"
                      aria-label="Ringkaskan panel"
                      className="min-w-[36px] min-h-[36px] sm:min-w-[28px] sm:min-h-[28px] inline-flex items-center justify-center rounded-lg border border-ios-sep text-ios-secondary hover:bg-ios-fill hover:text-ios-ink cursor-pointer utest-pressable"
                    >
                      <Minus className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {/* Konteks Awal (Default Terbuka) */}
                {activeMission.contextText.trim() !== '' && (
                  <div className="bg-[#F8FAFC] dark:bg-zinc-900/70 border-b border-ios-sep border-l-[3px] border-l-zinc-400 dark:border-l-zinc-500 px-3 py-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-ios-secondary">
                        Konteks Awal
                      </span>
                      <button
                        type="button"
                        onClick={() => setCtxOpen((v) => !v)}
                        className="inline-flex items-center gap-0.5 text-[11px] text-ios-secondary hover:text-ios-ink cursor-pointer"
                      >
                        {ctxOpen ? (
                          <>
                            Tutup <ChevronUp className="w-3 h-3" />
                          </>
                        ) : (
                          <>
                            Buka <ChevronDown className="w-3 h-3" />
                          </>
                        )}
                      </button>
                    </div>
                    {ctxOpen && (
                      <div className="mt-1 text-xs text-ios-secondary leading-relaxed">
                        <RichProtoText text={activeMission.contextText} keyPrefix="proto-ctx" />
                      </div>
                    )}
                  </div>
                )}

                <div className="p-3 space-y-2.5">
                  {successBanner ? (
                    <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 text-emerald-700 dark:text-emerald-300 text-xs font-semibold">
                      <Check className="w-4 h-4 shrink-0" />
                      <span>Task selesai!</span>
                    </div>
                  ) : (
                    <div className="text-[13px] font-medium text-ios-ink leading-snug">
                      <RichProtoText text={activeMission.instruction} keyPrefix="proto-instr" />
                    </div>
                  )}

                  {offPathVisible && lastValidScreenId && (
                    <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-xl px-2.5 py-2 flex items-center justify-between gap-2 text-xs text-amber-900 dark:text-amber-200">
                      <span>Anda keluar dari jalur utama.</span>
                      <button
                        type="button"
                        onClick={() => {
                          setCurrentScreenId(lastValidScreenId);
                          setOffPathVisible(false);
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-ios-primary text-ios-primary-fg text-[11px] font-medium cursor-pointer shrink-0 utest-pressable"
                      >
                        <CornerUpLeft className="w-3 h-3" />
                        Kembali
                      </button>
                    </div>
                  )}

                  {livePulse && (
                    <div
                      className={`px-2.5 py-1.5 rounded-xl border text-[11.5px] font-medium flex items-center gap-1.5 ${
                        livePulse.tone === 'success'
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/60 text-emerald-700 dark:text-emerald-300'
                          : 'bg-ios-fill-secondary border-ios-sep text-ios-ink'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5 shrink-0" />
                      <span>{livePulse.text}</span>
                    </div>
                  )}

                  {pinOpen && (
                    <div className="bg-ios-fill-secondary border border-ios-sep rounded-xl p-2.5 space-y-2">
                      <div className="flex items-center justify-between gap-2 text-[11.5px] font-semibold text-ios-ink">
                        <span>Tandai kendala di momen ini</span>
                        <button
                          type="button"
                          aria-label="Tutup penanda"
                          onClick={() => setPinOpen(false)}
                          className="text-ios-secondary hover:text-ios-ink cursor-pointer p-0.5"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-1">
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
                          className="flex-1 min-w-0 px-2.5 py-1 rounded-lg border border-ios-sep bg-ios-surface text-xs text-ios-ink placeholder:text-ios-secondary/70"
                        />
                        <button
                          type="button"
                          onClick={handlePinSubmit}
                          className="px-2.5 py-1 rounded-lg bg-ios-primary text-ios-primary-fg text-xs font-medium cursor-pointer shrink-0"
                        >
                          Simpan
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2">
                    {activeMission.successType === 'manual' && (
                      <button
                        type="button"
                        onClick={() => triggerTaskFinish('success')}
                        className="min-h-[38px] sm:min-h-0 px-3 py-1.5 rounded-xl text-xs font-medium bg-ios-primary text-ios-primary-fg hover:bg-ios-primary-hover cursor-pointer utest-pressable"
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
                        className={`min-h-[38px] sm:min-h-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-medium border cursor-pointer utest-pressable ${
                          hintOpen
                            ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-200 border-amber-200 dark:border-amber-700'
                            : 'bg-ios-surface text-ios-ink border-ios-sep hover:bg-ios-fill'
                        }`}
                      >
                        <Lightbulb className="w-3.5 h-3.5" aria-hidden="true" />
                        Petunjuk
                      </button>
                    )}

                    {config.demoAccount.enabled && (
                      <button
                        type="button"
                        onClick={() => setDemoOpen((v) => !v)}
                        className="min-h-[38px] sm:min-h-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-medium border border-ios-sep bg-ios-surface text-ios-ink hover:bg-ios-fill cursor-pointer utest-pressable"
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
                      }}
                      title="Tandai momen membingungkan"
                      className={`min-h-[38px] sm:min-h-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-medium border cursor-pointer utest-pressable ${
                        pinOpen
                          ? 'bg-violet-50 dark:bg-violet-950/50 text-violet-700 dark:text-violet-300 border-violet-300 dark:border-violet-700'
                          : 'bg-ios-surface text-ios-ink border-ios-sep hover:bg-ios-fill'
                      }`}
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
                      className={`ml-auto min-h-[38px] sm:min-h-0 px-1.5 text-xs cursor-pointer ${
                        skipConfirm
                          ? 'text-rose-600 dark:text-rose-400 font-semibold'
                          : 'text-ios-secondary hover:text-ios-ink'
                      }`}
                    >
                      {skipConfirm ? 'Yakin lewati?' : 'Lewati'}
                    </button>
                  </div>

                  {hintOpen && (
                    <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-xl px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
                      {activeMission.hintText || 'Perhatikan tombol utama pada layar ini.'}
                    </div>
                  )}

                  {demoOpen && config.demoAccount.enabled && (
                    <div className="bg-ios-fill-secondary border border-ios-sep rounded-xl px-3 py-2 text-xs space-y-1.5">
                      {config.demoAccount.note && (
                        <div className="text-[11px] text-ios-secondary">{config.demoAccount.note}</div>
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
                  )}
                </div>
              </div>
            )}

            {nearTop && toastBanner}
            {nearTop && coachmarkVisible && !toastMsg && effectiveMode === 'card' && (
              <button
                type="button"
                onClick={() => setCoachmarkVisible(false)}
                className="mt-2 mx-3 sm:mx-0 w-[calc(100%-24px)] sm:w-full bg-ios-primary text-ios-primary-fg text-[11px] font-medium px-3 py-1.5 rounded-xl shadow-[var(--ios-shadow-sheet)] flex items-center justify-between gap-2 cursor-pointer utest-pressable"
              >
                <span>Geser atau sematkan ke tepi jika menutupi layar</span>
                <span aria-hidden="true" className="opacity-70">×</span>
              </button>
            )}
          </aside>
        );
      })()}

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
