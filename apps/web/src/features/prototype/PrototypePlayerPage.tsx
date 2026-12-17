import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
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
  ChevronUp,
  CornerUpLeft,
  GripVertical,
  KeyRound,
  Lightbulb,
  Minus,
  RotateCcw,
  ShieldAlert,
  X,
} from 'lucide-react';
import {
  FLOATING_DRAG_THRESHOLD_PX,
  FLOATING_MARGIN,
  clampFloatingPoint,
  formatCompactInstruction,
  fromNormalizedPosition,
  getNextDockCorner,
  getViewportBucket,
  normalizeGuardrailConfig,
  parseDockCorner,
  parseMobileDockEdge,
  parsePersistedPosition,
  parseRichInstruction,
  reanchorOnResize,
  screenPageUrl,
  snapFloatingPointToEdges,
  toNormalizedPosition,
  type DockCorner,
  type FloatingPoint,
  type FloatingRect,
  type HintSource,
  type MissionGuardrailConfig,
  type MissionSuccessType,
  type MobileDockEdge,
  type PersistedFloatingPosition,
  type PrototypeConfig,
  type PrototypeHotspotDto,
  type PrototypeScreenDto,
  type RichInlineToken,
} from '@utest/shared';
import { apiFetch } from '../../api/client.js';
import { EmptyState } from '../../components/EmptyState.js';

interface PlayerMission {
  id: string;
  orderIndex: number;
  title: string;
  contextText: string;
  instruction: string;
  hintText: string;
  guardrailConfig: MissionGuardrailConfig;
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
  });

  const [missionIdx, setMissionIdx] = useState(0);
  const [currentScreenId, setCurrentScreenId] = useState<string | null>(null);
  const [overlayScreenId, setOverlayScreenId] = useState<string | null>(null);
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
  const [minimized, setMinimized] = useState(false);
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
  const [submittingState, setSubmittingState] = useState(false);
  const [singlePreviewDone, setSinglePreviewDone] = useState(false);
  const [missRipple, setMissRipple] = useState<{ x: number; y: number; key: number } | null>(null);
  const [screenImgRetry, setScreenImgRetry] = useState(0);
  const [overlayImgRetry, setOverlayImgRetry] = useState(0);
  const [skipConfirm, setSkipConfirm] = useState(false);
  const [copiedDemoField, setCopiedDemoField] = useState<'email' | 'pass' | null>(null);
  const [coachmarkVisible, setCoachmarkVisible] = useState(false);
  const coachmarkTimerRef = useRef<number | null>(null);
  const skipTimerRef = useRef<number | null>(null);
  const preloadedUrlsRef = useRef<Set<string>>(new Set());

  // Floating bar positioning refs
  const asideRef = useRef<HTMLElement | null>(null);
  const prevSizeRef = useRef<FloatingRect | null>(null);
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
      setMinimized(false);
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
    initMission(Math.min(config.currentMissionIndex, Math.max(0, config.missions.length - 1)), config);
    return () => {
      if (coachmarkTimerRef.current !== null) window.clearTimeout(coachmarkTimerRef.current);
      if (skipTimerRef.current !== null) window.clearTimeout(skipTimerRef.current);
    };
  }, [config, initMission]);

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
    let chunkIndex = 0;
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

  const recordHintOpened = useCallback(
    (source: HintSource) => {
      setMinimized(false);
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
    [config, activeMission, activeCfg],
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
  }, [currentScreenId]);

  useEffect(() => {
    setOverlayImgRetry(0);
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
        setMinimized(false);
        setSuccessBanner(true);
        window.setTimeout(() => {
          setSuccessBanner(false);
          if (activeMission.postSeqEnabled || activeMission.postTextEnabled) {
            setPostModal({ status: 'success' });
          } else {
            void submitMissionAndAdvance('success', null, null);
          }
        }, 500);
      } else {
        if (activeMission.postSeqEnabled || activeMission.postTextEnabled) {
          setPostModal({ status: 'give_up' });
        } else {
          void submitMissionAndAdvance('give_up', null, null);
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
  ) => {
    if (!config || !activeMission) return;
    setSubmittingState(true);
    flushClicks();
    replayFlushRef.current?.();

    const durationMs = Math.max(0, Date.now() - missionStartMsRef.current);
    if (!config.isPreview) {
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
        }),
      }).catch(() => {});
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
      window.location.href = config.returnUrl;
    }
  };

  const showToast = (msg: string) => {
    setMinimized(false);
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg((prev) => (prev === msg ? '' : prev)), 3200);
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

    if (!isMobile) {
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
    } else if (minimized && mobileCompactY !== null) {
      const clamped = clampFloatingPoint(
        { x: FLOATING_MARGIN, y: mobileCompactY },
        nextSize,
        viewport,
      );
      if (clamped.y !== mobileCompactY) {
        setMobileCompactY(clamped.y);
      }
    }

    prevSizeRef.current = nextSize;
  }, [
    minimized,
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
    };
  }, [dragPos, minimized, mobileCompactY]);

  const startFloatingDrag = (
    e: React.PointerEvent<HTMLElement>,
    opts: { isCompact: boolean },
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

    const onMove = (moveEv: PointerEvent) => {
      const rawDx = moveEv.clientX - downX;
      const rawDy = moveEv.clientY - downY;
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

      const viewport = { width: window.innerWidth, height: window.innerHeight };
      if (isMobile) {
        const clamped = clampFloatingPoint(
          { x: originRect.left, y: originRect.top + rawDy },
          size,
          viewport,
        );
        latestTarget = clamped;
        const dy = clamped.y - originRect.top;
        if (rafId !== null) cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(() => {
          rafId = null;
          if (asideRef.current) {
            asideRef.current.style.transform = `translate3d(0px, ${dy}px, 0)`;
          }
        });
      } else {
        const clamped = clampFloatingPoint(
          { x: originRect.left + rawDx, y: originRect.top + rawDy },
          size,
          viewport,
        );
        latestTarget = clamped;
        const dx = clamped.x - originRect.left;
        const dy = clamped.y - originRect.top;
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

      if (opts.isCompact) {
        suppressCompactClickRef.current = true;
        window.setTimeout(() => {
          suppressCompactClickRef.current = false;
        }, 80);
      }

      const viewport = { width: window.innerWidth, height: window.innerHeight };
      if (isMobile) {
        const snapped = snapFloatingPointToEdges(latestTarget, size, viewport);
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

      const snapped = snapFloatingPointToEdges(latestTarget, size, viewport);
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

    if (transitionType === 'dissolve') setTransitionClass('utest-fade-in');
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

    // Check screen_reached success
    if (
      activeMission?.successType === 'screen_reached' &&
      activeMission.successValue === targetScreenId
    ) {
      triggerTaskFinish('success');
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
      setOverlayScreenId(hs.targetScreenId);
      if (
        activeMission.successType === 'screen_reached' &&
        activeMission.successValue === hs.targetScreenId
      ) {
        triggerTaskFinish('success');
      }
    } else if (hs.actionType === 'back') {
      if (overlayScreenId) {
        setOverlayScreenId(null);
      } else if (historyStack.length > 0) {
        const prevId = historyStack[historyStack.length - 1];
        setHistoryStack((st) => st.slice(0, -1));
        setCurrentScreenId(prevId);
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
      <div className="min-h-dvh bg-zinc-50 flex items-center justify-center p-4">
        <div className="w-72 h-[520px] rounded-2xl bg-zinc-200/70 animate-pulse" />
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
            <img
              src={
                screenImgRetry > 0
                  ? `${activeScreen.imageUrl}?r=${screenImgRetry}`
                  : activeScreen.imageUrl
              }
              alt={activeScreen.name}
              draggable={false}
              onError={() => {
                if (screenImgRetry < 1) {
                  window.setTimeout(() => setScreenImgRetry((r) => r + 1), 800);
                }
              }}
              className="w-full h-full object-fill block select-none"
            />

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
                        ? 'ring-4 ring-amber-400/80 bg-amber-300/20 rounded animate-pulse'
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
                          className="w-4 h-4 text-amber-500 drop-shadow animate-bounce"
                          aria-hidden="true"
                        />
                      ) : (
                        <ArrowDown
                          className="w-4 h-4 text-amber-500 drop-shadow animate-bounce"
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
                className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 w-8 h-8 rounded-full border-2 border-zinc-900/40 animate-ping"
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
                activeHotspots.find((h) => h.targetScreenId === overlayScreen.id)?.overlayPosition ===
                'bottom'
                  ? 'items-end justify-center'
                  : 'items-center justify-center'
              }`}
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="relative bg-white rounded-xl overflow-hidden shadow-lg max-w-full"
                style={{
                  width: `${Math.min(100, Math.round((overlayScreen.width / activeScreen.width) * 100))}%`,
                  aspectRatio: `${overlayScreen.width} / ${overlayScreen.height}`,
                }}
              >
                <img
                  src={
                    overlayImgRetry > 0
                      ? `${overlayScreen.imageUrl}?r=${overlayImgRetry}`
                      : overlayScreen.imageUrl
                  }
                  alt={overlayScreen.name}
                  draggable={false}
                  onError={() => {
                    if (overlayImgRetry < 1) {
                      window.setTimeout(() => setOverlayImgRetry((r) => r + 1), 800);
                    }
                  }}
                  className="w-full h-full object-fill block select-none"
                />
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

      {/* Floating Mission Bar (Excluded from rrweb) */}
      {activeMission && (() => {
        const isMobileViewport = typeof window !== 'undefined' && window.innerWidth < 640;
        const nearTop = isMobileViewport
          ? minimized && mobileCompactY !== null
            ? mobileCompactY < window.innerHeight / 2
            : mobileDock === 'top'
          : dragPos
            ? dragPos.y + (prevSizeRef.current?.height ?? 160) / 2 < window.innerHeight / 2
            : corner === 'top-left' || corner === 'top-right';

        const hasHint =
          activeMission.hintText.trim() !== '' || Boolean(activeCfg?.visualHintEnabled);
        const compactInstr =
          formatCompactInstruction(activeMission.instruction) || activeMission.title;
        const nextCorner = getNextDockCorner(corner);
        const { label: nextCornerLabel, Icon: NextCornerIcon } = getProtoCornerMeta(nextCorner);

        const desktopPosClass = dragPos
          ? 'sm:right-auto sm:bottom-auto'
          : corner === 'bottom-right'
            ? 'sm:bottom-5 sm:right-5 sm:left-auto sm:top-auto'
            : corner === 'bottom-left'
              ? 'sm:bottom-5 sm:left-5 sm:right-auto sm:top-auto'
              : corner === 'top-left'
                ? 'sm:top-5 sm:left-5 sm:right-auto sm:bottom-auto'
                : 'sm:top-5 sm:right-5 sm:left-auto sm:bottom-auto';

        const mobilePosClass = minimized
          ? `max-sm:left-3 max-sm:right-3 max-sm:w-[calc(100vw-24px)] ${
              mobileCompactY === null
                ? mobileDock === 'top'
                  ? 'max-sm:top-3 max-sm:bottom-auto'
                  : 'max-sm:bottom-3 max-sm:top-auto'
                : 'max-sm:bottom-auto'
            }`
          : `max-sm:left-0 max-sm:right-0 ${
              mobileDock === 'top' ? 'max-sm:top-0 max-sm:bottom-auto' : 'max-sm:bottom-0 max-sm:top-auto'
            }`;

        const asideStyle: React.CSSProperties | undefined = isMobileViewport
          ? minimized && mobileCompactY !== null
            ? { top: mobileCompactY, bottom: 'auto' }
            : undefined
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
              minimized
                ? `sm:w-auto sm:max-w-[410px] ${desktopPosClass} ${mobilePosClass}`
                : `sm:w-[350px] ${desktopPosClass} ${mobilePosClass}`
            }`}
          >
            {!nearTop && toastBanner}
            {!nearTop && coachmarkVisible && !toastMsg && !minimized && (
              <button
                type="button"
                onClick={() => setCoachmarkVisible(false)}
                className="mb-2 mx-3 sm:mx-0 w-[calc(100%-24px)] sm:w-full bg-zinc-900 text-white text-[11px] font-medium px-3 py-1.5 rounded-lg shadow-md flex items-center justify-between gap-2 cursor-pointer utest-fade-in"
              >
                <span>Geser atau ringkaskan panel jika menutupi layar</span>
                <span aria-hidden="true" className="text-zinc-400">×</span>
              </button>
            )}

            {minimized ? (
              <div
                onPointerDown={(e) => startFloatingDrag(e, { isCompact: true })}
                className={`bg-white text-zinc-900 border rounded-full pl-2.5 pr-1.5 py-1.5 flex items-center gap-1.5 min-h-[40px] touch-none select-none ${
                  isDragging
                    ? 'cursor-grabbing border-zinc-400 shadow-2xl'
                    : 'cursor-grab border-zinc-300 shadow-lg'
                }`}
              >
                <GripVertical className="w-3.5 h-3.5 text-zinc-400 shrink-0" aria-hidden="true" />
                <button
                  type="button"
                  title={compactInstr}
                  onClick={() => {
                    if (suppressCompactClickRef.current) {
                      suppressCompactClickRef.current = false;
                      return;
                    }
                    setMinimized(false);
                  }}
                  className="flex items-center gap-1.5 min-w-0 flex-1 min-h-[28px] text-left cursor-inherit"
                >
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-zinc-900 text-white tabular-nums shrink-0">
                    Task {missionIdx + 1}/{config.missions.length}
                  </span>
                  <span className="text-xs font-medium text-zinc-900 truncate">
                    {compactInstr}
                  </span>
                </button>
                <div data-compact-action className="flex items-center gap-1 shrink-0">
                  {hasHint && (
                    <button
                      type="button"
                      title="Petunjuk"
                      aria-label="Buka petunjuk"
                      onClick={() => {
                        setMinimized(false);
                        if (!hintOpen) recordHintOpened('manual');
                      }}
                      className={`w-7 h-7 rounded-full border flex items-center justify-center cursor-pointer transition-colors ${
                        hintOpen
                          ? 'bg-amber-50 border-amber-300 text-amber-800'
                          : 'bg-white border-zinc-200 text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900'
                      }`}
                    >
                      <Lightbulb className="w-3.5 h-3.5" />
                    </button>
                  )}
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
                    className="sm:hidden w-7 h-7 rounded-full border border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900 flex items-center justify-center cursor-pointer"
                  >
                    {mobileDock === 'bottom' ? (
                      <ArrowUp className="w-3.5 h-3.5" />
                    ) : (
                      <ArrowDown className="w-3.5 h-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    title="Buka detail tugas"
                    aria-label="Buka detail tugas"
                    onClick={() => setMinimized(false)}
                    className="w-7 h-7 rounded-full border border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900 flex items-center justify-center cursor-pointer"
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
                className={`bg-white border overflow-hidden max-sm:max-h-[40dvh] max-sm:overflow-y-auto ${
                  mobileDock === 'top'
                    ? 'max-sm:rounded-b-xl max-sm:border-t-0'
                    : 'max-sm:rounded-t-xl max-sm:border-b-0'
                } sm:rounded-xl ${
                  isDragging
                    ? 'border-zinc-400 shadow-2xl'
                    : 'border-zinc-200 shadow-lg'
                }`}
              >
                {config.isPreview && (
                  <div className="bg-violet-50 border-b border-violet-200 px-3 py-1.5 flex items-center justify-between text-[11px] font-semibold text-violet-700">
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

                <div className="h-[3px] bg-zinc-100">
                  <div
                    className="h-full bg-zinc-900 transition-all"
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
                  className={`px-3 py-2.5 border-b border-zinc-200 flex items-center justify-between gap-2 touch-none select-none ${
                    isDragging ? 'cursor-grabbing' : 'cursor-grab'
                  }`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <GripVertical className="w-3.5 h-3.5 text-zinc-400 shrink-0" aria-hidden="true" />
                    <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded bg-zinc-900 text-white tabular-nums shrink-0">
                      Task {missionIdx + 1}/{config.missions.length}
                    </span>
                    <span className="text-xs font-semibold text-zinc-900 truncate">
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
                        className="p-1 rounded border border-zinc-200 text-zinc-500 hover:bg-zinc-50 hover:text-zinc-900 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setCoachmarkVisible(false);
                        const next = getNextDockCorner(corner);
                        setCorner(next);
                        setDragPos(null);
                        persistedNormPosRef.current = null;
                        sessionStorage.setItem(PROTO_DOCK_STORAGE_KEY, next);
                        sessionStorage.removeItem(PROTO_POS_STORAGE_KEY);
                      }}
                      title={nextCornerLabel}
                      aria-label={nextCornerLabel}
                      className="hidden sm:inline-flex p-1 rounded border border-zinc-200 text-zinc-500 hover:bg-zinc-50 hover:text-zinc-900 cursor-pointer"
                    >
                      <NextCornerIcon className="w-3.5 h-3.5" />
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
                      className="sm:hidden p-1 rounded border border-zinc-200 text-zinc-500 hover:bg-zinc-50 cursor-pointer"
                    >
                      {mobileDock === 'bottom' ? (
                        <ArrowUp className="w-3.5 h-3.5" />
                      ) : (
                        <ArrowDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCoachmarkVisible(false);
                        setMinimized(true);
                      }}
                      title="Ringkaskan"
                      aria-label="Ringkaskan panel"
                      className="p-1 rounded border border-zinc-200 text-zinc-500 hover:bg-zinc-50 hover:text-zinc-900 cursor-pointer"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Konteks Awal (Default Terbuka) */}
                {activeMission.contextText.trim() !== '' && (
                  <div className="bg-[#F8FAFC] border-b border-zinc-200 border-l-[3px] border-l-zinc-400 px-3 py-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[10.5px] font-semibold uppercase tracking-wider text-zinc-500">
                        Konteks Awal
                      </span>
                      <button
                        type="button"
                        onClick={() => setCtxOpen((v) => !v)}
                        className="inline-flex items-center gap-0.5 text-[11px] text-zinc-500 hover:text-zinc-900 cursor-pointer"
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
                      <div className="mt-1 text-xs text-zinc-600 leading-relaxed">
                        <RichProtoText text={activeMission.contextText} keyPrefix="proto-ctx" />
                      </div>
                    )}
                  </div>
                )}

                <div className="p-3 space-y-2.5">
                  {successBanner ? (
                    <div className="flex items-center gap-2 px-3 py-2 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-semibold">
                      <Check className="w-4 h-4 shrink-0" />
                      <span>Task selesai!</span>
                    </div>
                  ) : (
                    <div className="text-[13px] font-medium text-zinc-900 leading-snug">
                      <RichProtoText text={activeMission.instruction} keyPrefix="proto-instr" />
                    </div>
                  )}

                  {offPathVisible && lastValidScreenId && (
                    <div className="bg-amber-50 border border-amber-200 rounded-md px-2.5 py-2 flex items-center justify-between gap-2 text-xs text-amber-900">
                      <span>Anda keluar dari jalur utama.</span>
                      <button
                        type="button"
                        onClick={() => {
                          setCurrentScreenId(lastValidScreenId);
                          setOffPathVisible(false);
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-zinc-900 text-white text-[11px] font-medium cursor-pointer shrink-0"
                      >
                        <CornerUpLeft className="w-3 h-3" />
                        Kembali
                      </button>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2">
                    {activeMission.successType === 'manual' && (
                      <button
                        type="button"
                        onClick={() => triggerTaskFinish('success')}
                        className="px-3 py-1.5 rounded-md text-xs font-medium bg-zinc-900 text-white hover:bg-zinc-800 cursor-pointer"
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
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium border cursor-pointer ${
                          hintOpen
                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                            : 'bg-white text-zinc-700 border-zinc-200 hover:bg-zinc-50'
                        }`}
                      >
                        <Lightbulb className="w-3.5 h-3.5" />
                        Petunjuk
                      </button>
                    )}

                    {config.demoAccount.enabled && (
                      <button
                        type="button"
                        onClick={() => setDemoOpen((v) => !v)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        {config.demoAccount.label || 'Akun Demo'}
                      </button>
                    )}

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
                      className={`ml-auto text-xs cursor-pointer ${
                        skipConfirm
                          ? 'text-rose-700 font-semibold'
                          : 'text-zinc-500 hover:text-zinc-900'
                      }`}
                    >
                      {skipConfirm ? 'Yakin lewati?' : 'Lewati'}
                    </button>
                  </div>

                  {hintOpen && (
                    <div className="bg-amber-50 border border-amber-200 rounded-md px-3 py-2 text-xs text-amber-900">
                      {activeMission.hintText || 'Perhatikan tombol utama pada layar ini.'}
                    </div>
                  )}

                  {demoOpen && config.demoAccount.enabled && (
                    <div className="bg-zinc-50 border border-zinc-200 rounded-md px-3 py-2 text-xs space-y-1.5">
                      {config.demoAccount.note && (
                        <div className="text-[11px] text-zinc-500">{config.demoAccount.note}</div>
                      )}
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-zinc-500">Email</span>
                        <button
                          type="button"
                          onClick={async () => {
                            await navigator.clipboard?.writeText(config.demoAccount.email);
                            setCopiedDemoField('email');
                            window.setTimeout(() => setCopiedDemoField(null), 1500);
                          }}
                          className={`px-2 py-0.5 rounded border font-mono text-[11px] cursor-pointer ${
                            copiedDemoField === 'email'
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                              : 'bg-white border-zinc-200 text-zinc-800 hover:bg-zinc-100'
                          }`}
                        >
                          {copiedDemoField === 'email' ? '✓ Tersalin' : config.demoAccount.email}
                        </button>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-zinc-500">Password</span>
                        <button
                          type="button"
                          onClick={async () => {
                            await navigator.clipboard?.writeText(config.demoAccount.password);
                            setCopiedDemoField('pass');
                            window.setTimeout(() => setCopiedDemoField(null), 1500);
                          }}
                          className={`px-2 py-0.5 rounded border font-mono text-[11px] cursor-pointer ${
                            copiedDemoField === 'pass'
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                              : 'bg-white border-zinc-200 text-zinc-800 hover:bg-zinc-100'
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
            {nearTop && coachmarkVisible && !toastMsg && !minimized && (
              <button
                type="button"
                onClick={() => setCoachmarkVisible(false)}
                className="mt-2 mx-3 sm:mx-0 w-[calc(100%-24px)] sm:w-full bg-zinc-900 text-white text-[11px] font-medium px-3 py-1.5 rounded-lg shadow-md flex items-center justify-between gap-2 cursor-pointer utest-fade-in"
              >
                <span>Geser atau ringkaskan panel jika menutupi layar</span>
                <span aria-hidden="true" className="text-zinc-400">×</span>
              </button>
            )}
          </aside>
        );
      })()}

      {/* Post-Task SEQ & Feedback Modal */}
      {postModal && activeMission && (
        <div className="fixed inset-0 z-50 bg-zinc-950/45 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white border border-zinc-200 rounded-xl w-full max-w-md p-5 space-y-4 shadow-lg utest-scale-in">
            <h2 className="text-sm font-semibold text-zinc-900">
              {postModal.status === 'success' ? 'Task Selesai' : 'Task Dilewati'}
            </h2>

            {activeMission.postSeqEnabled && (
              <div className="space-y-2">
                <p className="text-xs font-medium text-zinc-700">{activeMission.postSeqPrompt}</p>
                <div className="grid grid-cols-7 gap-1.5">
                  {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setSeqScore(n)}
                      className={`min-h-[40px] rounded-md border text-xs font-semibold tabular-nums cursor-pointer ${
                        seqScore === n
                          ? 'bg-zinc-900 text-white border-zinc-900'
                          : 'bg-white text-zinc-800 border-zinc-200 hover:bg-zinc-50'
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
                <div className="flex justify-between text-[11px] text-zinc-500">
                  <span>Sangat Sulit</span>
                  <span>Sangat Mudah</span>
                </div>
              </div>
            )}

            {activeMission.postTextEnabled && (
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1">
                  {activeMission.postTextPrompt}
                </label>
                <textarea
                  rows={2}
                  value={feedbackText}
                  onChange={(e) => setFeedbackText(e.target.value)}
                  placeholder="Opsional..."
                  className="w-full px-3 py-2 text-sm border border-zinc-200 rounded-md"
                />
              </div>
            )}

            <button
              type="button"
              disabled={submittingState || (activeMission.postSeqEnabled && seqScore === null)}
              onClick={() =>
                void submitMissionAndAdvance(
                  postModal.status,
                  seqScore,
                  feedbackText.trim() || null,
                )
              }
              className="w-full py-2.5 text-sm font-medium rounded-md bg-zinc-900 text-white hover:bg-zinc-800 disabled:opacity-50 cursor-pointer"
            >
              {submittingState ? 'Menyimpan...' : 'Lanjut'}
            </button>
          </div>
        </div>
      )}

      {/* Single-task preview completion */}
      {singlePreviewDone && (
        <div className="fixed inset-0 z-50 bg-zinc-950/45 flex items-center justify-center p-4">
          <div className="bg-white border border-zinc-200 rounded-xl w-full max-w-sm p-5 text-center space-y-3 shadow-lg">
            <h2 className="text-sm font-semibold text-zinc-900">Uji Task Selesai</h2>
            <p className="text-xs text-zinc-600">Mode preview tidak mencatat data ke laporan.</p>
            <div className="flex items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => initMission(missionIdx, config)}
                className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium rounded-md border border-zinc-200 bg-white hover:bg-zinc-50 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Ulangi
              </button>
              <button
                type="button"
                onClick={() => window.close()}
                className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium rounded-md bg-zinc-900 text-white hover:bg-zinc-800 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                Tutup Tab
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
