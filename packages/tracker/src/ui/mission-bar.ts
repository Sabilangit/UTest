import {
  DEFAULT_POST_TASK_FEEDBACK_TAGS,
  FLOATING_CORNER_MARGIN,
  FLOATING_DRAG_THRESHOLD_PX,
  FLOATING_MARGIN,
  PARTICIPANT_PIN_CHIPS,
  clampFloatingPoint,
  computeDodgePosition,
  detectEdgePeekIntent,
  formatCompactInstruction,
  fromNormalizedPosition,
  getNextDockCorner,
  normalizeGuardrailConfig,
  normalizeRouteUrl,
  parseDockCorner,
  parseEdgeTabState,
  parseMobileDockEdge,
  parsePersistedPosition,
  parseRichInstruction,
  projectMomentum,
  reanchorOnResize,
  rectsOverlap,
  rubberbandOffset,
  snapFloatingPointToEdges,
  toNormalizedPosition,
  type DockCorner,
  type FloatingDisplayMode,
  type FloatingPoint,
  type FloatingRect,
  type HintSource,
  type MissionGuardrailConfig,
  type MobileDockEdge,
  type PersistedEdgeTabState,
  type PersistedFloatingPosition,
  type RectBox,
  type RichInlineToken,
  type SideTabEdge,
} from '@utest/shared';
import { nativeAddListener, nativeRemoveListener } from '../modules/native-dom.js';
import type { RunnerDemoAccount, RunnerMission } from '../modules/types.js';
import { AdaptiveThemeWatcher, type SurfaceTone } from './adaptive-theme.js';
import { AutoDodgeController } from './auto-dodge.js';
import { ICONS } from './icons.js';
import { SplitOverlayWatcher } from './split-overlay-watcher.js';
import { SpotlightOverlay } from './spotlight.js';
import { TopLayerHostManager } from './top-layer.js';
import {
  buildWebTourSteps,
  hasSeenWebTour,
  markWebTourSeen,
} from './tutorial-tour.js';

export interface MissionBarCallbacks {
  onHintOpened: (source: HintSource) => void;
  onManualComplete: () => void;
  onGiveUp: () => void;
  onReturnToPath: () => void;
  onResetToStartUrl: () => void;
  onStartBriefing: () => void;
  onAcceptIdleHint: () => void;
  onTriggerVisualHint: () => boolean;
  onRestartSinglePreview: () => void;
  onExitPreview: () => void;
  onResetCheckpoints: () => void;
  onPinMoment: (payload: { note: string; chip: string; timestampMs: number }) => void;
  getTargetElements?: () => Element[];
  onSubmitPostModal: (
    seqScore: number | null,
    feedbackText: string | null,
    feedbackTags: string[],
  ) => void;
}

const DOCK_STORAGE_KEY = '__utest_dock_corner';
const POS_STORAGE_KEY = '__utest_panel_pos';
const MOBILE_DOCK_STORAGE_KEY = '__utest_mobile_dock';
const EDGE_TAB_STORAGE_KEY = '__utest_edge_tab';
const COACHMARK_STORAGE_KEY = '__utest_coachmark_seen';
const LAYOUT_STORAGE_KEY = '__utest_layout_mode';
const SPLIT_MIN_VIEWPORT_PX = 1180;
const MOBILE_STATIC_BAR_HEIGHT_PX = 46;

type BarLayoutPref = 'split' | 'floating';
type PageOffsetMode = 'none' | 'left' | 'top' | 'bottom';

function getCornerLabelAndIcon(corner: DockCorner): { label: string; icon: string } {
  switch (corner) {
    case 'bottom-left':
      return { label: 'Pindah ke kiri bawah', icon: ICONS.arrowDownLeft };
    case 'top-left':
      return { label: 'Pindah ke kiri atas', icon: ICONS.arrowUpLeft };
    case 'top-right':
      return { label: 'Pindah ke kanan atas', icon: ICONS.arrowUpRight };
    case 'bottom-right':
    default:
      return { label: 'Pindah ke kanan bawah', icon: ICONS.arrowDownRight };
  }
}

export class MissionBarUI {
  private host: HTMLDivElement;
  private shadow: ShadowRoot;
  private topLayer: TopLayerHostManager;
  private spotlight: SpotlightOverlay;
  private callbacks: MissionBarCallbacks;
  private isPreview: boolean;
  private demoAccount: RunnerDemoAccount;

  private mission: RunnerMission | null = null;
  private totalMissions = 1;
  private dockCorner: DockCorner = 'bottom-right';
  private layoutPref: BarLayoutPref = 'split';
  private autoFloatActive = false;
  private autoFloatCorner: DockCorner | null = null;
  private autoFloatPos: FloatingPoint | null = null;
  private pendingAutoReturn = false;
  private tourOpen = false;
  private tourStepIndex = 0;
  private appliedOffsetMode: PageOffsetMode = 'none';
  private appliedOffsetPx = 0;
  private savedHtmlStyles: {
    marginLeft: [string, string];
    marginTop: [string, string];
    marginBottom: [string, string];
    width: [string, string];
    maxWidth: [string, string];
  } | null = null;
  private lastSplitEligible = false;
  private mobileDock: MobileDockEdge = 'top';
  private mobileCompactY: number | null = null;
  private displayMode: FloatingDisplayMode = 'card';
  private edgeTab: PersistedEdgeTabState | null = null;
  private surfaceTone: SurfaceTone = 'light';
  private ghosted = false;
  private lastManualMoveAt = 0;
  private activeMorphAnim: Animation | null = null;
  private livePulse: { text: string; tone: 'success' | 'info' | 'warning' } | null = null;
  private livePulseTimer: number | null = null;
  private pinOpen = false;
  private pinCapturedAtMs = 0;
  private pinChip = '';
  private pinNoteDraft = '';
  private pinCount = 0;
  private edgeDockPreview: SideTabEdge | null = null;
  private edgeGuideEl: HTMLDivElement | null = null;
  private hintOpen = false;
  private hintIsAuto = false;
  private spotlightTriggered = false;
  private spotlightError = '';
  private demoOpen = false;
  private copiedKey: string | null = null;
  private copiedTimer: number | null = null;
  private autoFillStatus = '';
  private offPathVisible = false;
  private idleOfferVisible = false;
  private briefingPending = false;
  private singlePreviewDone = false;
  private previewDebugStatus = '';
  private completedCheckpointIds = new Set<string>();
  private skipConfirm = false;
  private toastMessage = '';
  private toastVariant: 'danger' | 'warning' = 'danger';
  private toastTimer: number | null = null;
  private shakeActive = false;
  private successFeedbackVisible = false;
  private modalVisible = false;
  private modalSubmitting = false;
  private modalError = '';
  private retryOnly = false;
  private feedbackDraft = '';
  private selectedFeedbackTags = new Set<string>();
  private selectedSeq: number | null = null;
  private dragPos: FloatingPoint | null = null;
  private persistedNormPos: PersistedFloatingPosition | null = null;
  private lastWrapSize: FloatingRect | null = null;
  private isDragging = false;
  private pendingRenderAfterDrag = false;
  private dragRafId: number | null = null;
  private snapAnimTimer: number | null = null;
  private suppressNextCompactClick = false;
  private lastIsMobile = typeof window !== 'undefined' ? window.innerWidth < 640 : false;
  private previewCpOpen = false;
  private coachmarkVisible = false;
  private coachmarkTimer: number | null = null;
  private dynamicSheet: CSSStyleSheet | null = null;
  private dragSheet: CSSStyleSheet | null = null;
  private boundWindowResize: (() => void) | null = null;
  private boundKeyDown: ((e: KeyboardEvent) => void) | null = null;
  private adaptiveTheme: AdaptiveThemeWatcher;
  private autoDodge: AutoDodgeController;
  private splitOverlayWatcher: SplitOverlayWatcher;

  constructor(
    isPreview: boolean,
    demoAccount: RunnerDemoAccount,
    callbacks: MissionBarCallbacks,
  ) {
    this.isPreview = isPreview;
    this.demoAccount = demoAccount;
    this.callbacks = callbacks;

    this.dockCorner = parseDockCorner(sessionStorage.getItem(DOCK_STORAGE_KEY));
    this.layoutPref =
      sessionStorage.getItem(LAYOUT_STORAGE_KEY) === 'floating' ? 'floating' : 'split';
    this.lastSplitEligible = this.isSplitEligible();
    this.mobileDock = parseMobileDockEdge(sessionStorage.getItem(MOBILE_DOCK_STORAGE_KEY));
    this.persistedNormPos = parsePersistedPosition(sessionStorage.getItem(POS_STORAGE_KEY));
    this.edgeTab = parseEdgeTabState(sessionStorage.getItem(EDGE_TAB_STORAGE_KEY));

    this.host = document.createElement('div');
    this.host.id = 'utest-root';
    this.shadow = this.host.attachShadow({ mode: 'open' });
    this.injectStyles();
    this.spotlight = new SpotlightOverlay(this.shadow, () => this.getRailOffsetPx());
    this.topLayer = new TopLayerHostManager(this.host);
    this.topLayer.mount();

    this.edgeGuideEl = document.createElement('div');
    this.edgeGuideEl.className = 'edge-dock-guide';
    this.shadow.appendChild(this.edgeGuideEl);

    this.adaptiveTheme = new AdaptiveThemeWatcher();
    this.adaptiveTheme.start((tone) => {
      this.surfaceTone = tone;
      const wrap = this.shadow.querySelector<HTMLElement>('.wrap');
      if (wrap) {
        wrap.classList.toggle('theme-dark', tone === 'dark');
      }
    });
    this.surfaceTone = this.adaptiveTheme.getTone();

    this.autoDodge = new AutoDodgeController({
      getPanelRect: () => this.getWrapRectBox(),
      isEligible: () =>
        window.innerWidth >= 640 &&
        !this.isSplitActive() &&
        !this.autoFloatActive &&
        !this.isDragging &&
        this.displayMode !== 'edge-tab' &&
        !this.modalVisible &&
        !this.pinOpen &&
        !this.tourOpen &&
        !this.briefingPending &&
        !this.successFeedbackVisible &&
        Date.now() - this.lastManualMoveAt > 10000,
      getTargetElements: () => this.callbacks.getTargetElements?.() ?? [],
      onDodgePoint: (point, corner) => {
        const fromRect = this.captureWrapRect();
        this.dockCorner = corner;
        this.dragPos = point;
        sessionStorage.setItem(DOCK_STORAGE_KEY, corner);
        if (this.lastWrapSize) {
          this.persistDesktopPosition(point, this.lastWrapSize);
        }
        this.render();
        this.animateMorphFromCapture(fromRect);
        this.pulseActivity('Menghindar agar area tetap terlihat', 'info', 2000);
      },
      onDodgeCollapse: () => {
        if (this.displayMode === 'card') {
          const fromRect = this.captureWrapRect();
          this.displayMode = 'pill';
          this.render();
          this.animateMorphFromCapture(fromRect);
          this.pulseActivity('Diringkaskan agar tidak menghalangi', 'info', 2000);
        }
      },
      onGhostChange: (ghosted) => {
        this.ghosted = ghosted;
        const wrap = this.shadow.querySelector<HTMLElement>('.wrap');
        if (wrap) {
          wrap.classList.toggle('is-ghosted', ghosted);
        }
      },
    });
    this.autoDodge.start();

    this.splitOverlayWatcher = new SplitOverlayWatcher({
      isEnabled: () =>
        this.mission !== null &&
        this.layoutPref === 'split' &&
        this.isSplitEligible() &&
        !this.modalVisible &&
        !this.briefingPending &&
        !this.successFeedbackVisible &&
        !this.singlePreviewDone &&
        !this.isDragging,
      isAutoFloated: () => this.autoFloatActive,
      getVirtualRailWidthPx: () => this.getSplitRailWidthPx(),
      onCollisionChange: (colliding, obstacleRect) => {
        if (colliding) {
          this.enterAutoFloat(obstacleRect);
        } else {
          this.exitAutoFloat();
        }
      },
    });
    this.splitOverlayWatcher.start();

    this.boundKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape' && this.tourOpen) {
        ev.preventDefault();
        this.closeTour(true);
        return;
      }
      if (!ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey) return;
      if (ev.key.toLowerCase() !== 'm') return;
      const active = (this.shadow.activeElement || document.activeElement) as HTMLElement | null;
      const tag = active?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || active?.isContentEditable) {
        return;
      }
      if (this.modalVisible || this.briefingPending || this.successFeedbackVisible) return;
      if (this.isSplitActive()) return;
      ev.preventDefault();
      this.dismissCoachmark(false);
      this.displayMode = this.displayMode === 'card' ? 'pill' : 'card';
      this.render();
    };
    nativeAddListener(window, 'keydown', this.boundKeyDown as EventListener);

    this.boundWindowResize = () => {
      const isMobile = window.innerWidth < 640;
      const splitEligible = this.isSplitEligible();
      if (splitEligible !== this.lastSplitEligible) {
        this.lastSplitEligible = splitEligible;
        if (!splitEligible && this.autoFloatActive) {
          this.autoFloatActive = false;
          this.autoFloatCorner = null;
          this.autoFloatPos = null;
          this.pendingAutoReturn = false;
        }
        this.syncPageOffset();
        this.render();
        return;
      }
      if (this.isSplitActive()) {
        this.syncPageOffset();
        this.applyDynamicStyles(this.getProgressPct(), null, null, null);
        return;
      }
      if (isMobile !== this.lastIsMobile) {
        this.lastIsMobile = isMobile;
        if (isMobile) {
          this.displayMode =
            this.briefingPending || this.hintOpen || this.offPathVisible ? 'card' : 'pill';
        } else if (this.displayMode === 'edge-tab') {
          this.displayMode = 'pill';
        }
        this.syncPageOffset();
        this.render();
        return;
      }
      const wrap = this.shadow.querySelector<HTMLElement>('.wrap');
      if (!wrap || this.isDragging) return;
      const rect = wrap.getBoundingClientRect();
      const viewport = { width: window.innerWidth, height: window.innerHeight };

      if (!isMobile) {
        if (this.displayMode === 'edge-tab') {
          this.applyDynamicStyles(this.getProgressPct(), null, null, this.getEdgeTabTopPx(rect.height));
          return;
        }
        if (this.autoFloatActive) {
          if (this.autoFloatPos) {
            this.autoFloatPos = clampFloatingPoint(
              this.autoFloatPos,
              { width: rect.width, height: rect.height },
              viewport,
            );
            this.applyDynamicStyles(this.getProgressPct(), this.autoFloatPos, null, null);
          }
          return;
        }
        if (this.persistedNormPos) {
          this.dragPos = fromNormalizedPosition(
            this.persistedNormPos,
            { width: rect.width, height: rect.height },
            viewport,
          );
          wrap.classList.add('dragged');
          this.applyDynamicStyles(this.getProgressPct(), this.dragPos, null, null);
        } else if (this.dragPos) {
          this.dragPos = clampFloatingPoint(
            this.dragPos,
            { width: rect.width, height: rect.height },
            viewport,
          );
          this.applyDynamicStyles(this.getProgressPct(), this.dragPos, null, null);
        }
      } else if (this.displayMode === 'pill' && this.mobileCompactY !== null) {
        const clamped = clampFloatingPoint(
          { x: FLOATING_MARGIN, y: this.mobileCompactY },
          { width: rect.width, height: rect.height },
          viewport,
        );
        this.mobileCompactY = clamped.y;
        this.applyDynamicStyles(this.getProgressPct(), null, this.mobileCompactY, null);
      }
    };
    nativeAddListener(window, 'resize', this.boundWindowResize);
  }

  private injectStyles() {
    const css = `
      * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", system-ui, sans-serif; }
      button {
        transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease, transform 100ms ease;
      }
      button:not(:disabled):active { transform: scale(0.97); }
      button:focus-visible, textarea:focus-visible, input:focus-visible {
        outline: 2px solid var(--ut-btn-primary, #0068FF);
        outline-offset: 2px;
      }
      @media (prefers-reduced-motion: reduce) {
        *, *::before, *::after {
          animation-duration: 0.01ms !important;
          animation-iteration-count: 1 !important;
          transition-duration: 0.01ms !important;
        }
      }
      .wrap {
        --ut-bg: rgba(255, 255, 255, 0.94);
        --ut-bg-solid: #FFFFFF;
        --ut-border: rgba(15, 23, 42, 0.12);
        --ut-border-strong: rgba(15, 23, 42, 0.22);
        --ut-specular: rgba(255, 255, 255, 0.85);
        --ut-ink: #111827;
        --ut-muted: #526071;
        --ut-subtle: #F4F6FA;
        --ut-divider: #E6EAF0;
        --ut-ctx-bg: #F8FAFC;
        --ut-ctx-accent: #0068FF;
        --ut-badge-bg: #EBF3FF;
        --ut-badge-border: #BFDBFE;
        --ut-badge-fg: #0068FF;
        --ut-btn-bg: #FFFFFF;
        --ut-btn-hover: #F4F6FA;
        --ut-btn-primary: #0068FF;
        --ut-btn-primary-hover: #0055D4;
        --ut-btn-primary-fg: #FFFFFF;
        --ut-shadow: 0 18px 42px rgba(15, 23, 42, 0.12), 0 2px 6px rgba(15, 23, 42, 0.05);
        position: fixed;
        width: 350px;
        z-index: 2147483647;
        color: var(--ut-ink);
        pointer-events: auto;
      }
      .wrap.theme-dark {
        --ut-bg: rgba(17, 19, 24, 0.93);
        --ut-bg-solid: #111318;
        --ut-border: rgba(255, 255, 255, 0.14);
        --ut-border-strong: rgba(255, 255, 255, 0.26);
        --ut-specular: rgba(255, 255, 255, 0.1);
        --ut-ink: #F8FAFC;
        --ut-muted: #9CA9BC;
        --ut-subtle: rgba(255, 255, 255, 0.08);
        --ut-divider: #242934;
        --ut-ctx-bg: rgba(23, 26, 33, 0.88);
        --ut-ctx-accent: #3B82F6;
        --ut-badge-bg: rgba(59, 130, 246, 0.18);
        --ut-badge-border: rgba(59, 130, 246, 0.42);
        --ut-badge-fg: #93C5FD;
        --ut-btn-bg: rgba(23, 26, 33, 0.9);
        --ut-btn-hover: rgba(36, 41, 52, 0.95);
        --ut-btn-primary: #3B82F6;
        --ut-btn-primary-hover: #2563EB;
        --ut-btn-primary-fg: #FFFFFF;
        --ut-shadow: 0 20px 44px rgba(0, 0, 0, 0.48), 0 2px 8px rgba(0, 0, 0, 0.3);
      }
      .wrap.bottom-right { right: ${FLOATING_CORNER_MARGIN}px; bottom: ${FLOATING_CORNER_MARGIN}px; left: auto; top: auto; }
      .wrap.bottom-left { left: ${FLOATING_CORNER_MARGIN}px; bottom: ${FLOATING_CORNER_MARGIN}px; right: auto; top: auto; }
      .wrap.top-left { left: ${FLOATING_CORNER_MARGIN}px; top: ${FLOATING_CORNER_MARGIN}px; right: auto; bottom: auto; }
      .wrap.top-right { right: ${FLOATING_CORNER_MARGIN}px; top: ${FLOATING_CORNER_MARGIN}px; left: auto; bottom: auto; }
      .wrap.minimized { width: auto; max-width: min(440px, calc(100vw - 24px)); }
      .wrap.edge-tab-mode { width: auto; top: 45%; bottom: auto; }
      .wrap.edge-tab-mode.edge-left { left: 0; right: auto; }
      .wrap.edge-tab-mode.edge-right { right: 0; left: auto; }
      .wrap.is-ghosted .card,
      .wrap.is-ghosted .compact-bar {
        opacity: 0.72;
      }
      .wrap.is-ghosted:hover .card,
      .wrap.is-ghosted:hover .compact-bar,
      .wrap.is-ghosted:focus-within .card,
      .wrap.is-ghosted:focus-within .compact-bar {
        opacity: 1;
      }
      .wrap.snap-prep {
        transition: none !important;
        will-change: transform;
      }
      .wrap.snapping {
        transition: transform 220ms cubic-bezier(0.23, 1, 0.32, 1);
        will-change: transform;
      }
      .wrap.dragging {
        transition: none !important;
        will-change: transform;
      }
      .wrap.dragging .card,
      .wrap.dragging .compact-bar {
        box-shadow: 0 18px 36px rgba(0, 0, 0, 0.22);
        border-color: var(--ut-border-strong);
      }

      .edge-dock-guide {
        position: fixed;
        top: 18vh;
        bottom: 18vh;
        width: 5px;
        border-radius: 999px;
        background: #10B981;
        box-shadow: 0 0 16px rgba(16, 185, 129, 0.5);
        pointer-events: none;
        z-index: 2147483645;
        opacity: 0;
        transform: scaleY(0.85);
        transition: opacity 150ms cubic-bezier(0.23, 1, 0.32, 1), transform 180ms cubic-bezier(0.23, 1, 0.32, 1);
        display: none;
      }
      .edge-dock-guide.edge-left { left: 6px; right: auto; display: block; }
      .edge-dock-guide.edge-right { right: 6px; left: auto; display: block; }
      .edge-dock-guide.is-visible {
        opacity: 1;
        transform: scaleY(1);
      }

      .spotlight-box {
        position: fixed;
        border: 2.5px solid #F59E0B;
        border-radius: 10px;
        pointer-events: none;
        z-index: 2147483646;
        box-shadow: 0 0 0 4px rgba(245, 158, 11, 0.24);
        animation: utest-pulse 700ms cubic-bezier(0.77, 0, 0.175, 1) 3;
      }
      .spotlight-box.is-hidden { display: none; }
      .spotlight-callout {
        position: absolute;
        bottom: calc(100% + 10px);
        left: 0;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 3px;
        width: max-content;
        max-width: min(240px, calc(100vw - 24px));
        pointer-events: none;
      }
      .spotlight-box.callout-below .spotlight-callout {
        top: calc(100% + 10px);
        bottom: auto;
        flex-direction: column-reverse;
      }
      .spotlight-text {
        background: #18181B;
        color: #FFFFFF;
        font-size: 11.5px;
        font-weight: 600;
        line-height: 1.35;
        padding: 5px 9px;
        border-radius: 7px;
        box-shadow: 0 6px 18px rgba(0, 0, 0, 0.22);
        text-align: center;
        word-break: break-word;
      }
      .spotlight-arrow {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        color: #F59E0B;
        filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.35));
        animation: utest-arrow-bounce 650ms cubic-bezier(0.77, 0, 0.175, 1) 3;
      }
      .spotlight-box.callout-below .spotlight-arrow {
        transform: rotate(180deg);
        animation-name: utest-arrow-bounce-up;
      }
      @keyframes utest-pulse {
        0%, 100% { box-shadow: 0 0 0 4px rgba(245, 158, 11, 0.24); }
        50% { box-shadow: 0 0 0 8px rgba(245, 158, 11, 0.08); }
      }
      @keyframes utest-arrow-bounce {
        0%, 100% { transform: translateY(0); }
        50% { transform: translateY(4px); }
      }
      @keyframes utest-arrow-bounce-up {
        0%, 100% { transform: rotate(180deg) translateY(0); }
        50% { transform: rotate(180deg) translateY(4px); }
      }

      .toast {
        margin-bottom: 8px;
        background: #FFF1F2;
        color: #BE123C;
        border: 1px solid #FECDD3;
        border-radius: 8px;
        padding: 8px 12px;
        font-size: 12px;
        font-weight: 500;
        box-shadow: 0 4px 12px rgba(0,0,0,0.08);
        display: flex;
        align-items: center;
        gap: 6px;
      }
      .toast.toast-below {
        margin-bottom: 0;
        margin-top: 8px;
      }
      .toast.warning {
        background: #FFFBEB;
        color: #92400E;
        border-color: #FDE68A;
      }

      .card {
        background: var(--ut-bg);
        backdrop-filter: blur(20px) saturate(165%);
        -webkit-backdrop-filter: blur(20px) saturate(165%);
        border: 1px solid var(--ut-border);
        border-radius: 20px;
        box-shadow: var(--ut-shadow), inset 0 1px 0 var(--ut-specular);
        overflow: hidden;
        transition: opacity 200ms cubic-bezier(0.23, 1, 0.32, 1), border-color 150ms ease;
      }
      @media (prefers-reduced-transparency: reduce) {
        .card {
          background: var(--ut-bg-solid);
          backdrop-filter: none;
          -webkit-backdrop-filter: none;
        }
      }
      .progress-track {
        height: 3px;
        width: 100%;
        background: var(--ut-subtle);
      }
      .progress-fill {
        height: 100%;
        background: var(--ut-btn-primary);
        transition: width 220ms cubic-bezier(0.23, 1, 0.32, 1);
      }

      .card.shake {
        animation: utest-shake 0.35s ease;
      }

      @keyframes utest-shake {
        0%, 100% { transform: translateX(0); }
        25% { transform: translateX(-6px); }
        75% { transform: translateX(6px); }
      }

      .preview-banner {
        background: #F5F3FF;
        color: #6D28D9;
        border-bottom: 1px solid #DDD6FE;
        padding: 5px 12px;
        font-size: 11px;
        font-weight: 600;
        display: flex;
        align-items: center;
        justify-content: space-between;
      }
      .preview-debug {
        background: #FAFAFA;
        color: #52525B;
        border-bottom: 1px solid #E4E4E7;
        padding: 4px 12px;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 10.5px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .preview-debug.ok { color: #047857; background: #ECFDF5; }
      .preview-cp-summary {
        background: #FAFAFA;
        border-bottom: 1px solid #E4E4E7;
        padding: 4px 12px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      .preview-cp-toggle {
        background: none;
        border: none;
        padding: 0;
        font-size: 10.5px;
        font-weight: 500;
        color: #3F3F46;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 4px;
      }
      .preview-cp-toggle:hover { color: #18181B; }
      .preview-cp-list {
        background: #FAFAFA;
        border-bottom: 1px solid #E4E4E7;
        padding: 5px 12px;
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px 8px;
        font-size: 10.5px;
        color: #52525B;
      }
      .preview-cp-item { display: inline-flex; align-items: center; gap: 3px; }
      .preview-cp-item.done { color: #047857; text-decoration: line-through; }
      .preview-cp-reset {
        margin-left: auto;
        background: #FFFFFF;
        border: 1px solid #E4E4E7;
        border-radius: 4px;
        padding: 1px 6px;
        font-size: 10px;
        color: #3F3F46;
        cursor: pointer;
      }
      .preview-cp-reset:hover { background: #F4F4F5; }
      .briefing-note { font-size: 11.5px; color: #52525B; }
      .inline-actions { display: flex; gap: 4px; }
      .btn-xs { padding: 4px 7px; font-size: 11px; }
      .btn-autofill { padding: 3px 8px; font-size: 11px; }
      .demo-row-actions { margin-top: 2px; }
      .modal-err {
        margin-top: 8px;
        background: #FFF1F2;
        color: #BE123C;
        border: 1px solid #FECDD3;
        border-radius: 6px;
        padding: 6px 8px;
        font-size: 11.5px;
      }
      .btn-primary:disabled { opacity: 0.55; cursor: not-allowed; }
      .preview-exit {
        background: transparent;
        border: none;
        color: #6D28D9;
        font-size: 11px;
        font-weight: 600;
        cursor: pointer;
        text-decoration: underline;
      }

      .header {
        padding: 10px 12px;
        border-bottom: 1px solid var(--ut-divider);
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        cursor: grab;
        touch-action: none;
        user-select: none;
      }
      .wrap.dragging .header,
      .wrap.dragging .compact-bar,
      .wrap.dragging .edge-tab {
        cursor: grabbing;
      }
      .drag-grip {
        display: inline-flex;
        align-items: center;
        color: var(--ut-muted);
        opacity: 0.7;
        flex-shrink: 0;
        transition: color 120ms ease, opacity 120ms ease;
      }
      @media (hover: hover) and (pointer: fine) {
        .header:hover .drag-grip,
        .compact-bar:hover .drag-grip {
          color: var(--ut-ink);
          opacity: 1;
        }
      }
      .header-left { display: flex; align-items: center; gap: 6px; min-width: 0; }
      .badge {
        background: var(--ut-badge-bg);
        color: var(--ut-badge-fg);
        border: 1px solid var(--ut-badge-border);
        font-size: 11px;
        font-weight: 600;
        padding: 2px 8px;
        border-radius: 999px;
        font-variant-numeric: tabular-nums;
        flex-shrink: 0;
      }
      .title {
        font-size: 12.5px;
        font-weight: 600;
        color: var(--ut-ink);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .header-actions { display: flex; align-items: center; gap: 4px; flex-shrink: 0; }
      .icon-btn {
        background: var(--ut-btn-bg);
        border: 1px solid var(--ut-divider);
        border-radius: 7px;
        padding: 3px 6px;
        font-size: 11.5px;
        color: var(--ut-muted);
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }
      @media (hover: hover) and (pointer: fine) {
        .icon-btn:hover { background: var(--ut-btn-hover); color: var(--ut-ink); }
      }

      .ctx-box {
        background: var(--ut-ctx-bg);
        border-bottom: 1px solid var(--ut-divider);
        border-left: 3px solid var(--ut-ctx-accent);
        padding: 8px 10px;
      }
      .ctx-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
      }
      .ctx-label {
        font-size: 11px;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: var(--ut-muted);
      }
      .ctx-toggle {
        background: none;
        border: none;
        font-size: 11px;
        color: var(--ut-muted);
        cursor: pointer;
        padding: 0;
      }
      @media (hover: hover) and (pointer: fine) {
        .ctx-toggle:hover { color: var(--ut-ink); }
      }
      .ctx-body {
        margin-top: 4px;
        font-size: 12px;
        line-height: 1.45;
        color: var(--ut-muted);
      }

      .body { padding: 12px; }
      .instruction {
        font-size: 13.5px;
        line-height: 1.45;
        font-weight: 500;
        color: var(--ut-ink);
        margin: 0;
      }
      .rich-line + .rich-line { margin-top: 4px; }
      .rich-list {
        margin: 4px 0 0;
        padding-left: 16px;
        display: flex;
        flex-direction: column;
        gap: 3px;
      }
      .rich-line strong, .rich-list strong { font-weight: 700; color: var(--ut-ink); }
      .copy-chip {
        display: inline-flex;
        align-items: center;
        gap: 3px;
        background: var(--ut-subtle);
        border: 1px solid var(--ut-divider);
        border-radius: 5px;
        padding: 1px 6px;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 11.5px;
        color: var(--ut-ink);
        cursor: pointer;
        vertical-align: baseline;
      }
      @media (hover: hover) and (pointer: fine) {
        .copy-chip:hover { background: var(--ut-btn-hover); }
      }
      .copy-chip.copied {
        background: #ECFDF5;
        border-color: #A7F3D0;
        color: #047857;
      }

      .checkpoints {
        margin-top: 8px;
        padding: 6px 8px;
        background: var(--ut-subtle);
        border: 1px solid var(--ut-divider);
        border-radius: 8px;
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
      .cp-item {
        display: flex;
        align-items: center;
        gap: 6px;
        font-size: 11.5px;
        color: var(--ut-muted);
      }
      .cp-item.done { color: #10B981; text-decoration: line-through; }

      .offpath, .idle-offer {
        margin-top: 10px;
        background: #FFFBEB;
        border: 1px solid #FDE68A;
        border-radius: 8px;
        padding: 8px 10px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        font-size: 12px;
        color: #92400E;
      }
      .btn-return {
        background: #18181B;
        color: #FFFFFF;
        border: none;
        border-radius: 6px;
        padding: 4px 8px;
        font-size: 11.5px;
        font-weight: 500;
        cursor: pointer;
        flex-shrink: 0;
      }

      .hint-box {
        margin-top: 10px;
        background: #FEFCE8;
        border: 1px solid #FEF08A;
        border-radius: 8px;
        padding: 8px 10px;
        font-size: 12px;
        color: #713F12;
      }
      .hint-auto {
        display: inline-block;
        font-size: 10px;
        font-weight: 600;
        background: #FEF08A;
        color: #854D0E;
        padding: 1px 5px;
        border-radius: 4px;
        margin-right: 6px;
      }
      .hint-spot-row {
        margin-top: 6px;
        display: flex;
        align-items: center;
        gap: 8px;
      }
      .btn-spot {
        background: #FFFFFF;
        color: #713F12;
        border: 1px solid #FDE047;
        border-radius: 5px;
        padding: 3px 8px;
        font-size: 11px;
        font-weight: 600;
        cursor: pointer;
      }
      .btn-spot:hover { background: #FEF9C3; }
      .spot-err { font-size: 11px; color: #92400E; }

      .demo-box {
        margin-top: 10px;
        background: #FAFAFA;
        border: 1px solid #E4E4E7;
        border-radius: 8px;
        padding: 8px 10px;
        font-size: 11.5px;
        display: flex;
        flex-direction: column;
        gap: 5px;
      }
      .demo-row { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
      .demo-note { font-size: 11px; color: #52525B; }
      .demo-copy {
        background: #FFFFFF;
        border: 1px solid #E4E4E7;
        border-radius: 4px;
        padding: 2px 6px;
        font-family: ui-monospace, monospace;
        font-size: 11px;
        cursor: pointer;
      }
      .demo-copy.copied {
        background: #ECFDF5;
        border-color: #A7F3D0;
        color: #047857;
      }

      .footer {
        margin-top: 12px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      .btn-primary {
        background: var(--ut-btn-primary);
        color: var(--ut-btn-primary-fg);
        border: none;
        border-radius: 9px;
        padding: 6px 13px;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
      }
      @media (hover: hover) and (pointer: fine) {
        .btn-primary:hover:not(:disabled) { background: var(--ut-btn-primary-hover); }
      }
      .btn-secondary {
        background: var(--ut-btn-bg);
        color: var(--ut-ink);
        border: 1px solid var(--ut-divider);
        border-radius: 8px;
        padding: 5px 10px;
        font-size: 12px;
        font-weight: 500;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 4px;
      }
      @media (hover: hover) and (pointer: fine) {
        .btn-secondary:hover { background: var(--ut-btn-hover); }
      }
      .btn-secondary.active-pin {
        background: #F5F3FF;
        border-color: #C4B5FD;
        color: #6D28D9;
      }
      .wrap.theme-dark .btn-secondary.active-pin {
        background: rgba(139, 92, 246, 0.22);
        border-color: rgba(167, 139, 250, 0.45);
        color: #DDD6FE;
      }
      .pin-count-badge {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-width: 15px;
        height: 15px;
        padding: 0 4px;
        border-radius: 999px;
        background: var(--ut-btn-primary);
        color: var(--ut-btn-primary-fg);
        font-size: 10px;
        font-weight: 600;
        font-variant-numeric: tabular-nums;
      }
      .btn-link {
        background: none;
        border: none;
        color: var(--ut-muted);
        font-size: 12px;
        cursor: pointer;
        padding: 4px;
      }
      @media (hover: hover) and (pointer: fine) {
        .btn-link:hover { color: var(--ut-ink); }
      }
      .btn-link.danger { color: #BE123C; font-weight: 500; }
      .wrap.theme-dark .btn-link.danger { color: #FDA4AF; }

      .live-pulse {
        margin-top: 8px;
        padding: 6px 10px;
        border-radius: 10px;
        font-size: 11.5px;
        font-weight: 500;
        display: flex;
        align-items: center;
        gap: 6px;
        border: 1px solid var(--ut-divider);
        background: var(--ut-subtle);
        color: var(--ut-ink);
        animation: utest-coachmark-in 180ms cubic-bezier(0.23, 1, 0.32, 1);
      }
      .live-pulse.success {
        background: rgba(16, 185, 129, 0.14);
        border-color: rgba(16, 185, 129, 0.32);
        color: #047857;
      }
      .wrap.theme-dark .live-pulse.success {
        color: #6EE7B7;
      }
      .live-pulse.warning {
        background: rgba(245, 158, 11, 0.14);
        border-color: rgba(245, 158, 11, 0.35);
        color: #92400E;
      }
      .wrap.theme-dark .live-pulse.warning {
        color: #FCD34D;
      }

      .pin-drawer {
        margin-top: 10px;
        padding: 10px;
        border-radius: 12px;
        background: var(--ut-subtle);
        border: 1px solid var(--ut-divider);
        display: flex;
        flex-direction: column;
        gap: 8px;
        animation: utest-coachmark-in 160ms cubic-bezier(0.23, 1, 0.32, 1);
      }
      .pin-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        font-size: 11.5px;
        font-weight: 600;
        color: var(--ut-ink);
      }
      .pin-close {
        background: none;
        border: none;
        color: var(--ut-muted);
        cursor: pointer;
        padding: 2px;
        display: inline-flex;
        align-items: center;
      }
      .pin-chips {
        display: flex;
        flex-wrap: wrap;
        gap: 5px;
      }
      .pin-chip {
        background: var(--ut-btn-bg);
        border: 1px solid var(--ut-divider);
        color: var(--ut-muted);
        border-radius: 999px;
        padding: 4px 9px;
        font-size: 11px;
        font-weight: 500;
        cursor: pointer;
      }
      .pin-chip.selected {
        background: var(--ut-btn-primary);
        border-color: var(--ut-btn-primary);
        color: var(--ut-btn-primary-fg);
      }
      .pin-input-row {
        display: flex;
        align-items: center;
        gap: 6px;
      }
      .pin-input {
        flex: 1;
        min-width: 0;
        background: var(--ut-btn-bg);
        color: var(--ut-ink);
        border: 1px solid var(--ut-divider);
        border-radius: 8px;
        padding: 5px 8px;
        font-size: 12px;
      }
      .pin-input::placeholder { color: var(--ut-muted); opacity: 0.75; }

      .success-flash {
        background: #ECFDF5;
        color: #059669;
        padding: 22px 16px;
        text-align: center;
        font-size: 14px;
        font-weight: 600;
      }
      .single-done {
        padding: 16px;
        text-align: center;
        display: flex;
        flex-direction: column;
        gap: 10px;
      }
      .single-done-title { font-size: 14px; font-weight: 600; color: #059669; }
      .single-done-actions { display: flex; justify-content: center; gap: 8px; }

      @keyframes utest-coachmark-in {
        from { opacity: 0; transform: translateY(4px); }
        to { opacity: 1; transform: translateY(0); }
      }
      .coachmark-pill {
        background: #18181B;
        color: #FFFFFF;
        font-size: 11px;
        font-weight: 500;
        line-height: 1.35;
        padding: 6px 10px;
        border-radius: 8px;
        margin-bottom: 8px;
        box-shadow: 0 6px 16px rgba(0,0,0,0.16);
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        cursor: pointer;
        border: 1px solid #27272A;
        animation: utest-coachmark-in 180ms ease-out;
      }
      .coachmark-pill.coachmark-below {
        margin-bottom: 0;
        margin-top: 8px;
      }
      .coachmark-dismiss {
        color: #A1A1AA;
        font-size: 12px;
        line-height: 1;
        flex-shrink: 0;
      }

      .compact-bar {
        background: var(--ut-bg);
        backdrop-filter: blur(20px) saturate(165%);
        -webkit-backdrop-filter: blur(20px) saturate(165%);
        color: var(--ut-ink);
        border: 1px solid var(--ut-border);
        border-radius: 999px;
        padding: 5px 7px 5px 9px;
        box-shadow: var(--ut-shadow), inset 0 1px 0 var(--ut-specular);
        display: flex;
        align-items: center;
        gap: 6px;
        min-height: 40px;
        max-width: 100%;
        cursor: grab;
        touch-action: none;
        user-select: none;
        transition: opacity 200ms cubic-bezier(0.23, 1, 0.32, 1), border-color 150ms ease;
      }
      @media (prefers-reduced-transparency: reduce) {
        .compact-bar {
          background: var(--ut-bg-solid);
          backdrop-filter: none;
          -webkit-backdrop-filter: none;
        }
      }
      .compact-open-btn {
        background: none;
        border: none;
        padding: 0;
        margin: 0;
        display: flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
        flex: 1;
        min-height: 30px;
        text-align: left;
        cursor: inherit;
        color: inherit;
      }
      .compact-open-btn:focus-visible {
        border-radius: 6px;
      }
      .badge-dark {
        background: var(--ut-btn-primary);
        color: var(--ut-btn-primary-fg);
        font-size: 11px;
        font-weight: 600;
        padding: 2px 7px;
        border-radius: 999px;
        font-variant-numeric: tabular-nums;
        flex-shrink: 0;
      }
      .compact-instr {
        font-size: 12.5px;
        font-weight: 500;
        color: var(--ut-ink);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        min-width: 0;
        flex: 1;
      }
      .compact-pulse {
        font-size: 11.5px;
        font-weight: 600;
        color: #10B981;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        min-width: 0;
        flex: 1;
      }
      .pill-cp-dots {
        display: inline-flex;
        align-items: center;
        gap: 3px;
        flex-shrink: 0;
      }
      .pill-cp-dot {
        width: 5px;
        height: 5px;
        border-radius: 999px;
        background: var(--ut-divider);
      }
      .pill-cp-dot.done {
        background: #10B981;
      }
      .compact-actions {
        display: flex;
        align-items: center;
        gap: 4px;
        flex-shrink: 0;
      }
      .compact-icon-btn {
        background: var(--ut-btn-bg);
        border: 1px solid var(--ut-divider);
        border-radius: 999px;
        width: 28px;
        height: 28px;
        padding: 0;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        color: var(--ut-muted);
        cursor: pointer;
      }
      @media (hover: hover) and (pointer: fine) {
        .compact-icon-btn:hover { background: var(--ut-btn-hover); color: var(--ut-ink); }
      }
      .compact-icon-btn.hint-active {
        background: #FEFCE8;
        border-color: #FDE047;
        color: #92400E;
      }

      .edge-tab {
        background: var(--ut-bg);
        backdrop-filter: blur(20px) saturate(165%);
        -webkit-backdrop-filter: blur(20px) saturate(165%);
        color: var(--ut-ink);
        border: 1px solid var(--ut-border);
        box-shadow: var(--ut-shadow), inset 0 1px 0 var(--ut-specular);
        width: 42px;
        padding: 10px 6px;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 8px;
        cursor: grab;
        touch-action: none;
        user-select: none;
        transition: transform 180ms cubic-bezier(0.23, 1, 0.32, 1), background-color 150ms ease;
      }
      .wrap.edge-left .edge-tab {
        border-left: none;
        border-radius: 0 16px 16px 0;
      }
      .wrap.edge-right .edge-tab {
        border-right: none;
        border-radius: 16px 0 0 16px;
      }
      @media (hover: hover) and (pointer: fine) {
        .wrap.edge-left .edge-tab:hover { transform: translateX(4px); }
        .wrap.edge-right .edge-tab:hover { transform: translateX(-4px); }
      }
      .edge-tab-btn {
        background: none;
        border: none;
        padding: 0;
        color: inherit;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 6px;
        cursor: pointer;
        width: 100%;
      }
      .edge-dot {
        width: 7px;
        height: 7px;
        border-radius: 999px;
        background: #10B981;
        box-shadow: 0 0 0 3px rgba(16, 185, 129, 0.22);
      }
      .edge-code {
        font-size: 10.5px;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
        letter-spacing: -0.02em;
        color: var(--ut-ink);
      }
      .edge-cp-stack {
        display: flex;
        flex-direction: column;
        gap: 3px;
        align-items: center;
      }
      .edge-pin-dot {
        font-size: 9.5px;
        font-weight: 700;
        padding: 1px 4px;
        border-radius: 999px;
        background: #8B5CF6;
        color: #FFFFFF;
        font-variant-numeric: tabular-nums;
      }
      @media (max-width: 639px) {
        .edge-tab-btn-desktop { display: none !important; }
      }

      .briefing-backdrop {
        position: fixed;
        inset: 0;
        background: rgba(9, 9, 11, 0.35);
        z-index: 2147483645;
        pointer-events: auto;
      }

      .modal-backdrop {
        position: fixed;
        inset: 0;
        background: rgba(0,0,0,0.45);
        z-index: 2147483647;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 16px;
        pointer-events: auto;
      }
      .modal-card {
        background: #FFFFFF;
        border: 1px solid #E6EAF0;
        border-radius: 16px;
        width: 100%;
        max-width: 400px;
        padding: 22px;
        box-shadow: 0 20px 44px rgba(15, 23, 42, 0.16);
      }
      .seq-grid {
        display: grid;
        grid-template-columns: repeat(7, 1fr);
        gap: 6px;
        margin: 10px 0 4px;
      }
      .seq-btn {
        height: 42px;
        border: 1px solid #E6EAF0;
        border-radius: 10px;
        background: #FFFFFF;
        color: #111827;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
      }
      @media (hover: hover) and (pointer: fine) {
        .seq-btn:hover {
          border-color: #93C5FD;
          background: #EBF3FF;
        }
      }
      .seq-btn.selected {
        background: #0068FF;
        color: #FFFFFF;
        border-color: #0068FF;
      }
      .seq-labels {
        display: flex;
        justify-content: space-between;
        font-size: 11px;
        color: #526071;
        margin-bottom: 12px;
      }
      .textarea {
        width: 100%;
        border: 1px solid #E6EAF0;
        border-radius: 10px;
        padding: 8px 10px;
        font-size: 13px;
        resize: vertical;
        margin-top: 6px;
      }
      .modal-title { font-size: 15px; font-weight: 600; color: #111827; margin-bottom: 4px; }
      .modal-prompt { font-size: 13px; color: #111827; font-weight: 500; margin-top: 10px; }
      .modal-prompt-text { font-size: 13px; color: #111827; font-weight: 500; margin-top: 8px; }
      .feedback-chips {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        margin-top: 8px;
      }
      .feedback-chip {
        min-height: 34px;
        padding: 5px 10px;
        border-radius: 999px;
        border: 1px solid #E6EAF0;
        background: #F4F6FA;
        color: #111827;
        font-size: 11px;
        font-weight: 500;
        cursor: pointer;
        transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease;
      }
      .feedback-chip:hover {
        background: #EBF3FF;
        border-color: #BFDBFE;
      }
      .feedback-chip.selected {
        background: #0068FF;
        color: #FFFFFF;
        border-color: #0068FF;
      }
      .modal-actions { margin-top: 14px; display: flex; justify-content: flex-end; }
      .footer-left { display: flex; gap: 6px; align-items: center; }

      .split-scroll { display: contents; }
      .split-task-title { display: none; }
      .mobile-grab-handle { display: none; }
      .footer-dock { padding: 0 12px 12px; flex-shrink: 0; }
      .footer-dock .footer { margin-top: 0; }
      .footer-dock .briefing-footer { justify-content: flex-end; gap: 10px; }
      .btn-detach {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        height: 26px;
        padding: 0 8px;
        border-radius: 7px;
        border: 1px solid var(--ut-divider);
        background: var(--ut-btn-bg);
        color: var(--ut-muted);
        font-size: 11px;
        font-weight: 500;
        cursor: pointer;
        flex-shrink: 0;
      }
      .btn-detach:hover { background: var(--ut-btn-hover); color: var(--ut-ink); }
      .icon-btn.help-active {
        background: var(--ut-badge-bg);
        border-color: var(--ut-badge-border);
        color: var(--ut-badge-fg);
      }

      .compact-bar.is-auto-floated {
        border-color: var(--ut-badge-border);
        box-shadow: 0 12px 32px rgba(0, 104, 255, 0.14), 0 2px 6px rgba(15, 23, 42, 0.08);
      }
      .auto-float-dot {
        width: 6px;
        height: 6px;
        border-radius: 999px;
        background: var(--ut-btn-primary);
        flex-shrink: 0;
        box-shadow: 0 0 0 3px var(--ut-badge-bg);
      }

      @keyframes utest-tour-pulse {
        0%, 100% { box-shadow: 0 0 0 2px var(--ut-btn-primary), 0 0 0 5px var(--ut-badge-bg); }
        50% { box-shadow: 0 0 0 2px var(--ut-btn-primary), 0 0 0 8px var(--ut-badge-bg); }
      }
      .ut-tour-target {
        position: relative;
        z-index: 2;
        border-color: var(--ut-btn-primary) !important;
        animation: utest-tour-pulse 1.5s ease-in-out infinite;
      }
      .tour-card {
        margin: 8px 12px 10px;
        padding: 11px 12px;
        border-radius: 12px;
        background: var(--ut-ctx-bg);
        border: 1px solid var(--ut-badge-border);
        box-shadow: 0 6px 18px rgba(15, 23, 42, 0.08);
        display: flex;
        flex-direction: column;
        gap: 6px;
        flex-shrink: 0;
        animation: utest-coachmark-in 180ms cubic-bezier(0.23, 1, 0.32, 1);
      }
      .wrap.split-side .tour-card {
        margin: 0 24px 12px;
      }
      .tour-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      .tour-step-badge {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        font-size: 10.5px;
        font-weight: 700;
        letter-spacing: 0.02em;
        color: var(--ut-badge-fg);
        background: var(--ut-badge-bg);
        border: 1px solid var(--ut-badge-border);
        padding: 2px 8px;
        border-radius: 999px;
        font-variant-numeric: tabular-nums;
      }
      .tour-skip-btn {
        background: none;
        border: none;
        padding: 2px 4px;
        font-size: 11px;
        font-weight: 500;
        color: var(--ut-muted);
        cursor: pointer;
      }
      .tour-skip-btn:hover { color: var(--ut-ink); }
      .tour-title {
        font-size: 13px;
        font-weight: 600;
        color: var(--ut-ink);
        line-height: 1.3;
      }
      .tour-desc {
        font-size: 12px;
        color: var(--ut-muted);
        line-height: 1.48;
      }
      .tour-foot {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        margin-top: 2px;
      }
      .tour-dots {
        display: inline-flex;
        align-items: center;
        gap: 4px;
      }
      .tour-dot {
        width: 5px;
        height: 5px;
        border-radius: 999px;
        background: var(--ut-divider);
        transition: width 160ms ease, background-color 160ms ease;
      }
      .tour-dot.active {
        width: 14px;
        background: var(--ut-btn-primary);
      }
      .tour-nav {
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }
      .tour-nav .btn-secondary,
      .tour-nav .btn-primary {
        padding: 4px 10px;
        font-size: 11.5px;
        min-height: 28px;
      }
      .tour-action-preview {
        margin-bottom: 10px;
        padding: 8px 10px;
        border-radius: 10px;
        border: 1px dashed var(--ut-divider);
        background: var(--ut-subtle);
      }
      .tour-action-preview-label {
        font-size: 10px;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: var(--ut-muted);
        margin-bottom: 7px;
      }
      .tour-action-preview-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        flex-wrap: wrap;
      }
      .tour-action-preview-row button {
        pointer-events: none;
        opacity: 0.92;
      }

      @media (max-width: 1179px) {
        .split-toggle-btn { display: none !important; }
      }

      @media (min-width: 1180px) {
        .briefing-backdrop.split-side {
          left: var(--ut-rail-w, 340px);
        }
        .wrap.split-side,
        .wrap.split-side.bottom-right,
        .wrap.split-side.bottom-left,
        .wrap.split-side.top-left,
        .wrap.split-side.top-right {
          left: 0 !important;
          top: 0 !important;
          bottom: 0 !important;
          right: auto !important;
          width: var(--ut-rail-w, 340px) !important;
          max-width: var(--ut-rail-w, 340px) !important;
          height: 100dvh !important;
        }
        .wrap.split-side .card {
          display: flex;
          flex-direction: column;
          height: 100%;
          border: none;
          border-right: 1px solid var(--ut-divider);
          border-radius: 0;
          background: var(--ut-bg-solid);
          backdrop-filter: none;
          -webkit-backdrop-filter: none;
          box-shadow: 1px 0 24px rgba(0, 0, 0, 0.04);
        }
        .wrap.split-side .header {
          padding: 14px 20px 8px;
          border-bottom: none;
          cursor: default;
        }
        .wrap.split-side .header .drag-grip,
        .wrap.split-side .header .title,
        .wrap.split-side .header .dock-toggle,
        .wrap.split-side .header .edge-tab-btn-desktop,
        .wrap.split-side .header #utest-min-btn {
          display: none !important;
        }
        .wrap.split-side .split-scroll {
          display: block;
          flex: 1 1 auto;
          overflow-y: auto;
          overscroll-behavior: contain;
          padding: 8px 24px 24px;
        }
        .wrap.split-side .split-task-title {
          display: block;
          font-size: 20px;
          font-weight: 600;
          letter-spacing: -0.02em;
          line-height: 1.3;
          color: var(--ut-ink);
          margin: 0 0 14px;
        }
        .wrap.split-side .ctx-box {
          margin: 0 0 14px;
          border: 1px solid var(--ut-divider);
          border-left: 3px solid var(--ut-ctx-accent);
          border-radius: 0 8px 8px 0;
          padding: 10px 12px;
        }
        .wrap.split-side .body {
          padding: 0;
        }
        .wrap.split-side .instruction {
          font-size: 14.5px;
          line-height: 1.6;
          font-weight: 400;
          color: var(--ut-muted);
        }
        .wrap.split-side .toast {
          margin: 0 24px 12px;
          box-shadow: none;
          flex-shrink: 0;
        }
        .wrap.split-side .footer-dock {
          padding: 14px 24px;
          border-top: 1px solid var(--ut-divider);
          background: var(--ut-bg-solid);
        }
        .wrap.split-side .footer-dock .btn-primary,
        .wrap.split-side .footer-dock .btn-secondary {
          min-height: 34px;
          padding: 6px 12px;
        }
        .wrap.split-side .footer-dock .briefing-footer {
          justify-content: space-between;
        }
        .wrap.split-side .footer-dock .briefing-footer .btn-primary {
          padding: 8px 18px;
          font-size: 13px;
        }
        .wrap.split-side .success-flash {
          flex: 1 1 auto;
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 16px;
        }
        .wrap.split-side .single-done {
          flex: 1 1 auto;
          display: flex;
          flex-direction: column;
          justify-content: center;
          padding: 24px;
        }
      }

      @media (min-width: 640px) {
        .mobile-dock-toggle { display: none !important; }
      }

      @media (max-width: 639px) {
        .wrap,
        .wrap.bottom-right,
        .wrap.bottom-left,
        .wrap.top-left,
        .wrap.top-right {
          left: 0 !important;
          right: 0 !important;
          width: 100% !important;
          max-width: 100% !important;
        }
        .wrap.mobile-static-bar {
          left: 0 !important;
          right: 0 !important;
          width: 100% !important;
          max-width: 100% !important;
        }
        .wrap.mobile-static-bar.mobile-top {
          top: 0 !important;
          bottom: auto !important;
        }
        .wrap.mobile-static-bar.mobile-bottom {
          bottom: 0 !important;
          top: auto !important;
        }
        .mobile-top-bar {
          width: 100%;
          background: #18181B;
          color: #FFFFFF;
          border: none;
          border-radius: 0;
          overflow: hidden;
        }
        .mobile-top-bar.is-success {
          background: #059669;
        }
        .wrap.mobile-top .mobile-top-bar {
          padding-top: env(safe-area-inset-top, 0px);
          border-bottom: 1px solid rgba(255, 255, 255, 0.12);
        }
        .wrap.mobile-bottom .mobile-top-bar {
          padding-bottom: env(safe-area-inset-bottom, 0px);
          border-top: 1px solid rgba(255, 255, 255, 0.12);
        }
        .mobile-top-progress {
          height: 2px;
          width: 100%;
          background: rgba(255, 255, 255, 0.16);
        }
        .mobile-top-progress-fill {
          height: 100%;
          background: #FFFFFF;
          transition: width 220ms ease;
        }
        .mobile-top-row {
          min-height: 44px;
          padding: 0 10px 0 12px;
          display: flex;
          align-items: center;
          gap: 6px;
        }
        .mobile-bar-open {
          flex: 1 1 auto;
          min-width: 0;
          display: flex;
          align-items: center;
          gap: 8px;
          background: transparent;
          border: none;
          color: #FFFFFF;
          padding: 6px 0;
          text-align: left;
          cursor: pointer;
        }
        .mobile-bar-badge {
          font-size: 11px;
          font-weight: 600;
          padding: 2px 6px;
          border-radius: 5px;
          background: rgba(255, 255, 255, 0.16);
          color: #FFFFFF;
          font-variant-numeric: tabular-nums;
          flex-shrink: 0;
        }
        .mobile-bar-text {
          font-size: 12px;
          font-weight: 500;
          color: #FFFFFF;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          flex: 1 1 auto;
          min-width: 0;
        }
        .mobile-bar-btn {
          height: 28px;
          min-width: 28px;
          padding: 0 7px;
          border-radius: 6px;
          border: none;
          background: rgba(255, 255, 255, 0.14);
          color: #FFFFFF;
          font-size: 11px;
          font-weight: 600;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 4px;
          cursor: pointer;
          flex-shrink: 0;
        }
        .mobile-bar-btn.is-alert {
          background: #F59E0B;
          color: #18181B;
        }
        .wrap.mobile-drawer {
          inset: 0 !important;
          width: 100% !important;
          height: 100dvh !important;
          background: rgba(9, 9, 11, 0.48);
          display: flex;
          flex-direction: column;
          justify-content: flex-end;
          pointer-events: auto;
        }
        .wrap.mobile-drawer .toast {
          margin: 0 12px 8px;
          box-shadow: 0 6px 18px rgba(0, 0, 0, 0.18);
          flex-shrink: 0;
        }
        .wrap.mobile-drawer .card {
          border-radius: 16px 16px 0 0;
          border-left: none;
          border-right: none;
          border-bottom: none;
          background: var(--ut-bg-solid);
          backdrop-filter: none;
          -webkit-backdrop-filter: none;
          padding-bottom: env(safe-area-inset-bottom, 0px);
          max-height: 82dvh;
          display: flex;
          flex-direction: column;
          overflow: hidden;
        }
        .wrap.mobile-drawer .card.is-briefing {
          max-height: 90dvh;
        }
        .wrap.mobile-drawer .header {
          padding: 12px 14px;
          cursor: default;
          flex-shrink: 0;
        }
        .wrap.mobile-drawer .header .drag-grip,
        .wrap.mobile-drawer .dock-toggle,
        .wrap.mobile-drawer .mobile-dock-toggle {
          display: none !important;
        }
        .split-scroll {
          display: block;
          flex: 1 1 auto;
          overflow-y: auto;
          overscroll-behavior: contain;
        }
        .ctx-box { padding: 8px 14px; }
        .body { padding: 12px 14px; }
        .footer-dock {
          padding: 10px 14px;
          border-top: 1px solid var(--ut-divider);
          background: var(--ut-bg-solid);
        }
        .dock-toggle { display: none !important; }
      }
    `;
    if ('adoptedStyleSheets' in this.shadow && typeof CSSStyleSheet !== 'undefined') {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(css);
      this.dynamicSheet = new CSSStyleSheet();
      this.dragSheet = new CSSStyleSheet();
      this.shadow.adoptedStyleSheets = [sheet, this.dynamicSheet, this.dragSheet];
    } else {
      const style = document.createElement('style');
      style.textContent = css;
      this.shadow.appendChild(style);
    }
  }

  private isSplitEligible(): boolean {
    return typeof window !== 'undefined' && window.innerWidth >= SPLIT_MIN_VIEWPORT_PX;
  }

  private isSplitActive(): boolean {
    return this.layoutPref === 'split' && this.isSplitEligible() && !this.autoFloatActive;
  }

  recheckOverlays(delayMs = 200) {
    this.splitOverlayWatcher.triggerCheck(delayMs);
  }

  private pickAutoFloatCorner(obstacleRect: RectBox | null): DockCorner {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const pillEst = { width: Math.min(390, viewport.width - 32), height: 48 };
    const rightBottomRect: RectBox = {
      left: viewport.width - pillEst.width - FLOATING_CORNER_MARGIN,
      top: viewport.height - pillEst.height - FLOATING_CORNER_MARGIN,
      right: viewport.width - FLOATING_CORNER_MARGIN,
      bottom: viewport.height - FLOATING_CORNER_MARGIN,
      width: pillEst.width,
      height: pillEst.height,
    };

    if (!obstacleRect || !rectsOverlap(rightBottomRect, obstacleRect, 8)) {
      return 'bottom-right';
    }

    const rightTopRect: RectBox = {
      left: viewport.width - pillEst.width - FLOATING_CORNER_MARGIN,
      top: FLOATING_CORNER_MARGIN,
      right: viewport.width - FLOATING_CORNER_MARGIN,
      bottom: FLOATING_CORNER_MARGIN + pillEst.height,
      width: pillEst.width,
      height: pillEst.height,
    };
    if (!rectsOverlap(rightTopRect, obstacleRect, 8)) {
      return 'top-right';
    }

    const dodged = computeDodgePosition(rightBottomRect, obstacleRect, viewport);
    return dodged?.corner ?? 'bottom-right';
  }

  private enterAutoFloat(obstacleRect: RectBox | null) {
    if (
      this.layoutPref !== 'split' ||
      !this.isSplitEligible() ||
      this.autoFloatActive ||
      this.modalVisible ||
      this.briefingPending ||
      this.successFeedbackVisible ||
      this.singlePreviewDone ||
      this.isDragging
    ) {
      return;
    }

    const fromRect = this.getWrapRectBox();
    this.autoFloatActive = true;
    this.pendingAutoReturn = false;
    this.autoFloatCorner = this.pickAutoFloatCorner(obstacleRect);
    this.autoFloatPos = null;
    this.displayMode = 'pill';
    this.pinOpen = false;
    this.tourOpen = false;
    this.dismissCoachmark(false);
    this.syncPageOffset();

    this.livePulse = {
      text: 'Auto-ringkas · kembali saat pop-up tutup',
      tone: 'info',
    };
    if (this.livePulseTimer !== null) window.clearTimeout(this.livePulseTimer);
    this.livePulseTimer = window.setTimeout(() => {
      this.livePulse = null;
      this.livePulseTimer = null;
      this.render();
    }, 2600);

    this.render();
    this.animateMorphFromCapture(fromRect);
    this.adaptiveTheme.refresh(this.getWrapRectBox());
  }

  private exitAutoFloat() {
    if (!this.autoFloatActive) return;
    if (this.isDragging || this.pinOpen || this.tourOpen) {
      this.pendingAutoReturn = true;
      return;
    }

    const fromRect = this.getWrapRectBox();
    this.autoFloatActive = false;
    this.autoFloatCorner = null;
    this.autoFloatPos = null;
    this.pendingAutoReturn = false;
    this.displayMode = 'card';
    this.syncPageOffset();

    this.livePulse = {
      text: 'Panel kembali ke sisi kiri',
      tone: 'info',
    };
    if (this.livePulseTimer !== null) window.clearTimeout(this.livePulseTimer);
    this.livePulseTimer = window.setTimeout(() => {
      this.livePulse = null;
      this.livePulseTimer = null;
      this.render();
    }, 1800);

    this.render();
    this.animateMorphFromCapture(fromRect);
  }

  private flushPendingAutoReturn() {
    if (!this.pendingAutoReturn || !this.autoFloatActive) return;
    if (this.isDragging || this.pinOpen || this.tourOpen) return;
    this.exitAutoFloat();
  }

  private openTour() {
    this.dismissCoachmark(false);
    this.pinOpen = false;
    this.displayMode = 'card';
    this.tourOpen = true;
    this.tourStepIndex = 0;
    this.render();
  }

  private closeTour(markSeen: boolean) {
    if (!this.tourOpen) return;
    this.tourOpen = false;
    this.tourStepIndex = 0;
    if (markSeen) {
      markWebTourSeen();
    }
    if (this.pendingAutoReturn && this.autoFloatActive) {
      this.exitAutoFloat();
      return;
    }
    this.render();
  }

  private getSplitRailWidthPx(): number {
    return Math.round(Math.min(380, Math.max(300, window.innerWidth * 0.26)));
  }

  getRailOffsetPx(): number {
    return this.appliedOffsetMode === 'left' ? this.appliedOffsetPx : 0;
  }

  getTopOffsetPx(): number {
    return this.appliedOffsetMode === 'top' ? this.appliedOffsetPx : 0;
  }

  private syncPageOffset() {
    if (typeof document === 'undefined') return;
    let nextMode: PageOffsetMode = 'none';
    let nextPx = 0;

    if (this.mission) {
      if (this.isSplitActive()) {
        nextMode = 'left';
        nextPx = this.getSplitRailWidthPx();
      } else if (
        window.innerWidth < 640 &&
        !this.briefingPending &&
        !this.successFeedbackVisible &&
        !this.singlePreviewDone
      ) {
        nextMode = this.mobileDock === 'bottom' ? 'bottom' : 'top';
        nextPx = MOBILE_STATIC_BAR_HEIGHT_PX;
      }
    }

    if (nextMode === this.appliedOffsetMode && nextPx === this.appliedOffsetPx) return;
    this.restorePageOffset();
    if (nextMode === 'none' || nextPx <= 0) return;

    const root = document.documentElement;
    this.savedHtmlStyles = {
      marginLeft: [
        root.style.getPropertyValue('margin-left'),
        root.style.getPropertyPriority('margin-left'),
      ],
      marginTop: [
        root.style.getPropertyValue('margin-top'),
        root.style.getPropertyPriority('margin-top'),
      ],
      marginBottom: [
        root.style.getPropertyValue('margin-bottom'),
        root.style.getPropertyPriority('margin-bottom'),
      ],
      width: [root.style.getPropertyValue('width'), root.style.getPropertyPriority('width')],
      maxWidth: [
        root.style.getPropertyValue('max-width'),
        root.style.getPropertyPriority('max-width'),
      ],
    };

    if (nextMode === 'left') {
      root.style.setProperty('margin-left', `${nextPx}px`, 'important');
      root.style.setProperty('width', `calc(100% - ${nextPx}px)`, 'important');
      root.style.setProperty('max-width', `calc(100% - ${nextPx}px)`, 'important');
    } else if (nextMode === 'top') {
      root.style.setProperty(
        'margin-top',
        `calc(${nextPx}px + env(safe-area-inset-top, 0px))`,
        'important',
      );
    } else if (nextMode === 'bottom') {
      root.style.setProperty(
        'margin-bottom',
        `calc(${nextPx}px + env(safe-area-inset-bottom, 0px))`,
        'important',
      );
    }

    this.appliedOffsetMode = nextMode;
    this.appliedOffsetPx = nextPx;
  }

  private restorePageOffset() {
    if (typeof document === 'undefined' || this.appliedOffsetMode === 'none') return;
    const root = document.documentElement;
    if (this.savedHtmlStyles) {
      const restore = (prop: string, [val, prio]: [string, string]) => {
        if (val) root.style.setProperty(prop, val, prio);
        else root.style.removeProperty(prop);
      };
      restore('margin-left', this.savedHtmlStyles.marginLeft);
      restore('margin-top', this.savedHtmlStyles.marginTop);
      restore('margin-bottom', this.savedHtmlStyles.marginBottom);
      restore('width', this.savedHtmlStyles.width);
      restore('max-width', this.savedHtmlStyles.maxWidth);
      this.savedHtmlStyles = null;
    } else {
      root.style.removeProperty('margin-left');
      root.style.removeProperty('margin-top');
      root.style.removeProperty('margin-bottom');
      root.style.removeProperty('width');
      root.style.removeProperty('max-width');
    }
    this.appliedOffsetMode = 'none';
    this.appliedOffsetPx = 0;
  }

  private toggleSplitLayout() {
    this.dismissCoachmark(false);
    if (this.autoFloatActive) {
      // User explicitly requested returning to split-screen left while an overlay is open
      const fromRect = this.getWrapRectBox();
      this.splitOverlayWatcher.ignoreCurrentOverlays();
      this.autoFloatActive = false;
      this.autoFloatCorner = null;
      this.autoFloatPos = null;
      this.pendingAutoReturn = false;
      this.layoutPref = 'split';
      this.displayMode = 'card';
      this.lastManualMoveAt = Date.now();
      this.syncPageOffset();
      this.render();
      this.animateMorphFromCapture(fromRect);
      return;
    }
    this.layoutPref = this.layoutPref === 'split' ? 'floating' : 'split';
    try {
      sessionStorage.setItem(LAYOUT_STORAGE_KEY, this.layoutPref);
    } catch {
      // ignore storage quota
    }
    this.displayMode = 'card';
    this.lastManualMoveAt = Date.now();
    this.syncPageOffset();
    this.render();
    this.adaptiveTheme.refresh(this.getWrapRectBox());
    this.autoDodge.checkTargets(250);
    if (this.layoutPref === 'split') {
      this.splitOverlayWatcher.triggerCheck(140);
    }
  }

  private getContextOpen(missionId: string): boolean {
    const key = `__utest_ctx_open_${missionId}`;
    const stored = sessionStorage.getItem(key);
    return stored === null ? true : stored === 'true';
  }

  private toggleContextOpen(missionId: string) {
    const next = !this.getContextOpen(missionId);
    sessionStorage.setItem(`__utest_ctx_open_${missionId}`, String(next));
    this.render();
  }

  setMission(
    mission: RunnerMission,
    totalMissions: number,
    opts?: {
      hintOpen?: boolean;
      hintIsAuto?: boolean;
      briefingPending?: boolean;
      completedCheckpointIds?: string[];
    },
  ) {
    this.mission = {
      ...mission,
      guardrailConfig: normalizeGuardrailConfig(mission.guardrailConfig),
    };
    this.totalMissions = totalMissions;
    const isMobileViewport = typeof window !== 'undefined' && window.innerWidth < 640;
    this.displayMode =
      isMobileViewport && !opts?.briefingPending && !opts?.hintOpen ? 'pill' : 'card';
    this.hintOpen = Boolean(opts?.hintOpen);
    this.hintIsAuto = Boolean(opts?.hintIsAuto);
    this.spotlightTriggered = false;
    this.spotlightError = '';
    this.offPathVisible = false;
    this.idleOfferVisible = false;
    this.briefingPending = Boolean(opts?.briefingPending);
    this.singlePreviewDone = false;
    this.completedCheckpointIds = new Set(opts?.completedCheckpointIds ?? []);
    this.skipConfirm = false;
    this.successFeedbackVisible = false;
    this.modalVisible = false;
    this.selectedSeq = null;
    this.selectedFeedbackTags.clear();
    this.pinOpen = false;
    this.pinChip = '';
    this.pinNoteDraft = '';
    this.pinCount = 0;
    this.autoFloatActive = false;
    this.autoFloatCorner = null;
    this.autoFloatPos = null;
    this.pendingAutoReturn = false;
    this.tourOpen = Boolean(
      this.briefingPending && mission.orderIndex === 1 && !hasSeenWebTour(),
    );
    this.tourStepIndex = 0;
    this.livePulse = null;
    if (this.livePulseTimer !== null) {
      window.clearTimeout(this.livePulseTimer);
      this.livePulseTimer = null;
    }
    this.spotlight.hide();
    this.autoDodge.resetMemory();
    this.splitOverlayWatcher.reset();
    this.syncPageOffset();
    if (
      !this.isSplitActive() &&
      window.innerWidth >= 640 &&
      !sessionStorage.getItem(COACHMARK_STORAGE_KEY)
    ) {
      this.coachmarkVisible = true;
      try {
        sessionStorage.setItem(COACHMARK_STORAGE_KEY, '1');
      } catch {
        // ignore
      }
      if (this.coachmarkTimer !== null) window.clearTimeout(this.coachmarkTimer);
      this.coachmarkTimer = window.setTimeout(() => {
        this.coachmarkVisible = false;
        this.coachmarkTimer = null;
        this.render();
      }, 4500);
    }
    this.render();
    this.adaptiveTheme.refresh(this.getWrapRectBox());
    this.autoDodge.checkTargets(350);
  }

  pulseActivity(text: string, tone: 'success' | 'info' | 'warning' = 'success', durationMs = 2200) {
    if (!text) return;
    this.livePulse = { text, tone };
    if (this.livePulseTimer !== null) window.clearTimeout(this.livePulseTimer);
    this.livePulseTimer = window.setTimeout(() => {
      this.livePulse = null;
      this.livePulseTimer = null;
      this.render();
    }, durationMs);
    this.render();
  }

  private dismissCoachmark(rerender = true) {
    if (!this.coachmarkVisible && this.coachmarkTimer === null) return;
    this.coachmarkVisible = false;
    if (this.coachmarkTimer !== null) {
      window.clearTimeout(this.coachmarkTimer);
      this.coachmarkTimer = null;
    }
    if (rerender) this.render();
  }

  setBriefingPending(pending: boolean) {
    this.briefingPending = pending;
    this.render();
  }

  setCompletedCheckpoints(ids: string[]) {
    this.completedCheckpointIds = new Set(ids);
    this.render();
  }

  setPreviewDebugStatus(status: string) {
    if (this.previewDebugStatus === status) return;
    this.previewDebugStatus = status;
    this.render();
  }

  showIdleOffer() {
    if (this.hintOpen || this.briefingPending || this.modalVisible) return;
    const fromRect = this.captureWrapRect();
    this.idleOfferVisible = true;
    this.displayMode = 'card';
    this.render();
    this.animateMorphFromCapture(fromRect);
  }

  triggerSpotlight(
    targetValue: string,
    mode: 'selector' | 'text' | 'click_text' | 'url',
    labelText?: string,
    silentOnMiss = false,
  ): boolean {
    const found = this.spotlight.show(targetValue, mode, labelText);
    if (!found && silentOnMiss) return false;
    this.spotlightTriggered = found;
    this.spotlightError = found ? '' : 'Elemen belum tampil di halaman ini';
    this.render();
    return found;
  }

  reportSpotlightMiss() {
    this.spotlightTriggered = false;
    this.spotlightError = 'Elemen belum tampil di halaman ini';
    this.render();
  }

  private canShowVisualHint(m: RunnerMission, cfg: MissionGuardrailConfig): boolean {
    if (!cfg.visualHintEnabled) return false;
    if (cfg.visualHintSelector.trim()) return true;
    if (
      (m.successType === 'element_click' ||
        m.successType === 'element_visible' ||
        m.successType === 'click_text' ||
        m.successType === 'text_visible' ||
        m.successType === 'url_contains' ||
        m.successType === 'url_exact') &&
      m.successValue.trim()
    ) {
      return true;
    }
    return cfg.checkpoints.some(
      (cp) =>
        !this.completedCheckpointIds.has(cp.id) &&
        cp.value.trim().length > 0 &&
        (cp.type === 'element_click' ||
          cp.type === 'element_visible' ||
          cp.type === 'input_filled' ||
          cp.type === 'click_text' ||
          cp.type === 'text_visible' ||
          cp.type === 'url_contains'),
    );
  }

  private tryAutoSpotlight() {
    if (!this.mission) return;
    const cfg = normalizeGuardrailConfig(this.mission.guardrailConfig);
    if (!this.canShowVisualHint(this.mission, cfg)) return;
    this.callbacks.onTriggerVisualHint();
  }

  showToast(message: string, variant: 'danger' | 'warning' = 'danger') {
    if (!message) return;
    const fromRect = this.captureWrapRect();
    this.toastMessage = message;
    this.toastVariant = variant;
    this.displayMode = 'card';
    this.render();
    this.animateMorphFromCapture(fromRect);
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toastMessage = '';
      this.render();
    }, 3000);
  }

  openHint(isAuto: boolean) {
    const fromRect = this.captureWrapRect();
    this.displayMode = 'card';
    this.hintOpen = true;
    this.hintIsAuto = isAuto;
    this.idleOfferVisible = false;
    this.spotlightError = '';
    this.render();
    this.animateMorphFromCapture(fromRect);
    this.tryAutoSpotlight();
  }

  showOffPath(visible: boolean, shake = false) {
    const fromRect = visible ? this.captureWrapRect() : null;
    this.offPathVisible = visible;
    if (visible) this.displayMode = 'card';
    if (shake) {
      this.shakeActive = true;
      setTimeout(() => {
        this.shakeActive = false;
        this.render();
      }, 400);
    }
    this.render();
    if (visible) this.animateMorphFromCapture(fromRect);
  }

  showSuccessFeedback() {
    const fromRect = this.captureWrapRect();
    this.spotlight.hide();
    this.spotlightTriggered = false;
    this.autoFloatActive = false;
    this.autoFloatCorner = null;
    this.autoFloatPos = null;
    this.pendingAutoReturn = false;
    this.tourOpen = false;
    this.successFeedbackVisible = true;
    this.displayMode = 'card';
    this.pinOpen = false;
    this.render();
    this.animateMorphFromCapture(fromRect);
  }

  showPostMissionModal(retryOnly = false) {
    this.retryOnly = retryOnly;
    this.autoFloatActive = false;
    this.autoFloatCorner = null;
    this.autoFloatPos = null;
    this.pendingAutoReturn = false;
    this.tourOpen = false;
    this.successFeedbackVisible = false;
    this.modalVisible = true;
    this.modalSubmitting = false;
    this.modalError = '';
    this.feedbackDraft = '';
    this.selectedFeedbackTags.clear();
    this.selectedSeq = null;
    this.render();
  }

  setModalSubmitting(submitting: boolean, errorMsg = '') {
    this.modalSubmitting = submitting;
    this.modalError = errorMsg;
    if (!submitting && !errorMsg) {
      this.modalVisible = false;
    }
    this.render();
  }

  showSinglePreviewComplete() {
    this.spotlight.hide();
    this.spotlightTriggered = false;
    this.successFeedbackVisible = false;
    this.modalVisible = false;
    this.singlePreviewDone = true;
    this.displayMode = 'card';
    this.render();
  }

  private getProgressPct(): number {
    if (!this.mission) return 0;
    return Math.min(
      100,
      Math.max(0, Math.round((this.mission.orderIndex / Math.max(1, this.totalMissions)) * 100)),
    );
  }

  private getEdgeTabTopPx(panelHeight: number): number {
    const ry = this.edgeTab?.ry ?? 0.45;
    const minY = FLOATING_MARGIN;
    const maxY = Math.max(minY, window.innerHeight - panelHeight - FLOATING_MARGIN);
    return Math.round(minY + ry * (maxY - minY));
  }

  private getWrapRectBox(): RectBox | null {
    const wrap = this.shadow.querySelector<HTMLElement>('.wrap');
    if (!wrap) return null;
    const r = wrap.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return null;
    return {
      left: r.left,
      top: r.top,
      right: r.right,
      bottom: r.bottom,
      width: r.width,
      height: r.height,
    };
  }

  private captureWrapRect(): RectBox | null {
    return this.isSplitActive() ? null : this.getWrapRectBox();
  }

  private animateMorphFromCapture(fromRect: RectBox | null) {
    if (!fromRect || this.isSplitActive()) return;
    const wrap = this.shadow.querySelector<HTMLElement>('.wrap');
    if (!wrap || typeof wrap.animate !== 'function') return;

    this.activeMorphAnim?.cancel();
    this.activeMorphAnim = null;

    const toRect = wrap.getBoundingClientRect();
    if (toRect.width <= 0 || toRect.height <= 0) return;

    const reducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) {
      this.activeMorphAnim = wrap.animate([{ opacity: 0.85 }, { opacity: 1 }], {
        duration: 140,
        easing: 'ease-out',
      });
      this.activeMorphAnim.onfinish = () => {
        this.activeMorphAnim = null;
      };
      return;
    }

    const dx = fromRect.left + fromRect.width / 2 - (toRect.left + toRect.width / 2);
    const dy = fromRect.top + fromRect.height / 2 - (toRect.top + toRect.height / 2);
    const sx = Math.max(0.75, Math.min(1.3, fromRect.width / toRect.width));
    const sy = Math.max(0.75, Math.min(1.3, fromRect.height / toRect.height));
    const originX = toRect.left + toRect.width / 2 > window.innerWidth / 2 ? 'right' : 'left';
    const originY = toRect.top + toRect.height / 2 > window.innerHeight / 2 ? 'bottom' : 'top';

    this.activeMorphAnim = wrap.animate(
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
      {
        duration: 240,
        easing: 'cubic-bezier(0.23, 1, 0.32, 1)',
      },
    );
    this.activeMorphAnim.onfinish = () => {
      this.activeMorphAnim = null;
    };
  }

  private setEdgeDockGuide(edge: SideTabEdge | null) {
    if (this.edgeDockPreview === edge) return;
    this.edgeDockPreview = edge;
    if (!this.edgeGuideEl) return;
    this.edgeGuideEl.classList.remove('edge-left', 'edge-right', 'is-visible');
    if (edge === 'left') {
      this.edgeGuideEl.classList.add('edge-left', 'is-visible');
    } else if (edge === 'right') {
      this.edgeGuideEl.classList.add('edge-right', 'is-visible');
    }
  }

  private applyDynamicStyles(
    progressPct: number,
    dragPos: FloatingPoint | null,
    mobileCompactY: number | null,
    edgeTopPx: number | null,
  ) {
    if (!this.dynamicSheet) return;
    const rules: string[] = [`.progress-fill { width: ${progressPct}%; }`];
    if (this.isSplitActive()) {
      const railW = this.getSplitRailWidthPx();
      rules.push(
        `@media (min-width: ${SPLIT_MIN_VIEWPORT_PX}px) { .wrap.split-side { --ut-rail-w: ${railW}px; width: ${railW}px; } .briefing-backdrop.split-side { left: ${railW}px; } }`,
      );
      this.dynamicSheet.replaceSync(rules.join(' '));
      return;
    }
    if (dragPos) {
      rules.push(
        `@media (min-width: 640px) { .wrap.dragged { left: ${dragPos.x}px; top: ${dragPos.y}px; right: auto; bottom: auto; } }`,
      );
    }
    if (edgeTopPx !== null) {
      rules.push(
        `@media (min-width: 640px) { .wrap.edge-tab-mode { top: ${edgeTopPx}px; bottom: auto; } }`,
      );
    }
    if (mobileCompactY !== null) {
      rules.push(
        `@media (max-width: 639px) { .wrap.minimized.mobile-compact-custom { top: ${mobileCompactY}px !important; bottom: auto !important; } }`,
      );
    }
    this.dynamicSheet.replaceSync(rules.join(' '));
  }

  private setDragTransform(dx: number | null, dy: number | null, wrap?: HTMLElement) {
    if (this.dragSheet) {
      if (dx === null || dy === null) {
        this.dragSheet.replaceSync('');
      } else {
        this.dragSheet.replaceSync(
          `.wrap.dragging, .wrap.snap-prep, .wrap.snapping { transform: translate3d(${dx}px, ${dy}px, 0); }`,
        );
      }
    } else if (wrap) {
      wrap.style.transform =
        dx === null || dy === null ? '' : `translate3d(${dx}px, ${dy}px, 0)`;
    }
  }

  private triggerSnapAnimation(wrap: HTMLElement, fromPos?: FloatingPoint, toPos?: FloatingPoint) {
    if (this.snapAnimTimer !== null) window.clearTimeout(this.snapAnimTimer);
    if (fromPos && toPos) {
      const dx = fromPos.x - toPos.x;
      const dy = fromPos.y - toPos.y;
      if (dx !== 0 || dy !== 0) {
        wrap.classList.add('snap-prep');
        this.setDragTransform(dx, dy, wrap);
        void wrap.offsetWidth;
        wrap.classList.remove('snap-prep');
        wrap.classList.add('snapping');
        requestAnimationFrame(() => {
          this.setDragTransform(0, 0, wrap);
        });
        this.snapAnimTimer = window.setTimeout(() => {
          wrap.classList.remove('snapping');
          this.setDragTransform(null, null, wrap);
          this.snapAnimTimer = null;
        }, 230);
        return;
      }
    }
    wrap.classList.add('snapping');
    this.snapAnimTimer = window.setTimeout(() => {
      wrap.classList.remove('snapping');
      this.snapAnimTimer = null;
    }, 230);
  }

  private persistDesktopPosition(pos: FloatingPoint, size: FloatingRect) {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    this.persistedNormPos = toNormalizedPosition(pos, size, viewport);
    try {
      sessionStorage.setItem(POS_STORAGE_KEY, JSON.stringify(this.persistedNormPos));
    } catch {
      // ignore storage quota
    }
  }

  private isPanelNearTop(): boolean {
    if (window.innerWidth < 640) {
      if (this.displayMode === 'pill' && this.mobileCompactY !== null) {
        return this.mobileCompactY < window.innerHeight / 2;
      }
      return this.mobileDock === 'top';
    }
    if (this.displayMode === 'edge-tab' && this.edgeTab) {
      return this.edgeTab.ry < 0.5;
    }
    if (this.dragPos) {
      const h = this.lastWrapSize?.height ?? 160;
      return this.dragPos.y + h / 2 < window.innerHeight / 2;
    }
    return this.dockCorner === 'top-left' || this.dockCorner === 'top-right';
  }

  destroy() {
    this.spotlight.hide();
    this.adaptiveTheme.stop();
    this.autoDodge.stop();
    this.splitOverlayWatcher.stop();
    this.activeMorphAnim?.cancel();
    this.activeMorphAnim = null;
    if (this.dragRafId !== null) {
      cancelAnimationFrame(this.dragRafId);
      this.dragRafId = null;
    }
    if (this.snapAnimTimer !== null) {
      window.clearTimeout(this.snapAnimTimer);
      this.snapAnimTimer = null;
    }
    if (this.coachmarkTimer !== null) {
      window.clearTimeout(this.coachmarkTimer);
      this.coachmarkTimer = null;
    }
    if (this.livePulseTimer !== null) {
      window.clearTimeout(this.livePulseTimer);
      this.livePulseTimer = null;
    }
    this.setDragTransform(null, null);
    this.restorePageOffset();
    if (this.boundWindowResize) {
      nativeRemoveListener(window, 'resize', this.boundWindowResize);
      this.boundWindowResize = null;
    }
    if (this.boundKeyDown) {
      nativeRemoveListener(window, 'keydown', this.boundKeyDown as EventListener);
      this.boundKeyDown = null;
    }
    this.topLayer.destroy();
  }

  private markCopied(key: string) {
    this.copiedKey = key;
    if (this.copiedTimer !== null) window.clearTimeout(this.copiedTimer);
    this.copiedTimer = window.setTimeout(() => {
      this.copiedKey = null;
      this.render();
    }, 1500);
    this.render();
  }

  private renderInlineTokens(tokens: RichInlineToken[], prefix: string): string {
    return tokens
      .map((tok, i) => {
        if (tok.type === 'text') return this.escapeHtml(tok.value);
        if (tok.type === 'bold') return `<strong>${this.escapeHtml(tok.value)}</strong>`;
        const key = `${prefix}-${i}`;
        const isCopied = this.copiedKey === key;
        const safeVal = this.escapeHtml(tok.value);
        return `<button type="button" class="copy-chip ${isCopied ? 'copied' : ''}" data-copy-val="${safeVal}" data-copy-key="${key}">${
          isCopied ? `${ICONS.check} Tersalin` : `${safeVal} ${ICONS.copy}`
        }</button>`;
      })
      .join('');
  }

  private renderRichText(text: string, prefix: string): string {
    const blocks = parseRichInstruction(text);
    if (blocks.length === 0) return '';
    const out: string[] = [];
    let i = 0;
    while (i < blocks.length) {
      const block = blocks[i];
      if (block.kind === 'paragraph') {
        out.push(
          `<div class="rich-line">${this.renderInlineTokens(block.tokens, `${prefix}-p${i}`)}</div>`,
        );
        i += 1;
        continue;
      }
      const isOrdered = Boolean(block.marker);
      const tag = isOrdered ? 'ol' : 'ul';
      const items: string[] = [];
      while (
        i < blocks.length &&
        blocks[i].kind === 'bullet' &&
        Boolean(blocks[i].marker) === isOrdered
      ) {
        items.push(`<li>${this.renderInlineTokens(blocks[i].tokens, `${prefix}-b${i}`)}</li>`);
        i += 1;
      }
      out.push(`<${tag} class="rich-list">${items.join('')}</${tag}>`);
    }
    return out.join('');
  }

  private autoFillDemoAccount(): boolean {
    const setNativeValue = (input: HTMLInputElement, val: string) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      if (setter) {
        setter.call(input, val);
      } else {
        input.value = val;
      }
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    };

    const inputs = Array.from(document.querySelectorAll<HTMLInputElement>('input')).filter((el) => {
      if (el.closest('#utest-root, #utest-picker-root')) return false;
      if (el.disabled || el.readOnly) return false;
      const st = window.getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    });

    const passInput = inputs.find((el) => el.type === 'password');
    const userInput = inputs.find((el) => {
      if (el.type === 'password' || el.type === 'hidden' || el.type === 'checkbox' || el.type === 'radio') {
        return false;
      }
      if (el.type === 'email') return true;
      const hint = `${el.name} ${el.id} ${el.placeholder} ${el.getAttribute('autocomplete') || ''}`.toLowerCase();
      return /email|user|login|akun|nama/.test(hint) || el.type === 'text';
    });

    let filled = false;
    if (userInput && this.demoAccount.email) {
      setNativeValue(userInput, this.demoAccount.email);
      filled = true;
    }
    if (passInput && this.demoAccount.password) {
      setNativeValue(passInput, this.demoAccount.password);
      filled = true;
    }
    return filled;
  }

  render() {
    if (this.isDragging) {
      this.pendingRenderAfterDrag = true;
      return;
    }

    const oldWrap = this.shadow.querySelector<HTMLElement>('.wrap');
    const prevSize: FloatingRect | null = oldWrap
      ? { width: oldWrap.getBoundingClientRect().width, height: oldWrap.getBoundingClientRect().height }
      : this.lastWrapSize;

    const existing = this.shadow.querySelectorAll('.wrap, .modal-backdrop, .briefing-backdrop');
    existing.forEach((el) => el.remove());
    this.spotlight.ensureMounted();

    if (!this.mission) {
      this.syncPageOffset();
      return;
    }

    const splitActive = this.isSplitActive();
    this.syncPageOffset();

    if (this.modalVisible) {
      const backdrop = document.createElement('div');
      backdrop.className = 'modal-backdrop';
      const m = this.mission;
      backdrop.innerHTML = `
        <div class="modal-card">
          <div class="modal-title">${this.retryOnly ? 'Simpan hasil' : `Task ${m.orderIndex} Selesai`}</div>
          ${
            !this.retryOnly && m.postSeqEnabled
              ? `
            <div class="modal-prompt">${this.escapeHtml(m.postSeqPrompt)}</div>
            <div class="seq-grid">
              ${[1, 2, 3, 4, 5, 6, 7]
                .map(
                  (n) =>
                    `<button type="button" class="seq-btn ${this.selectedSeq === n ? 'selected' : ''}" data-seq="${n}">${n}</button>`,
                )
                .join('')}
            </div>
            <div class="seq-labels"><span>Sangat Sulit</span><span>Sangat Mudah</span></div>
          `
              : ''
          }
          ${
            !this.retryOnly && m.postTextEnabled
              ? `
            <div class="modal-prompt-text">${this.escapeHtml(m.postTextPrompt)}</div>
            <div class="feedback-chips" role="group" aria-label="Pilih kendala atau kesan cepat">
              ${DEFAULT_POST_TASK_FEEDBACK_TAGS.map(
                (tag) =>
                  `<button type="button" class="feedback-chip ${
                    this.selectedFeedbackTags.has(tag) ? 'selected' : ''
                  }" data-ftag="${this.escapeHtml(tag)}" aria-pressed="${
                    this.selectedFeedbackTags.has(tag) ? 'true' : 'false'
                  }">${this.escapeHtml(tag)}</button>`,
              ).join('')}
            </div>
            <textarea class="textarea" rows="3" id="utest-feedback-input" placeholder="Tulis singkat (opsional)...">${this.escapeHtml(this.feedbackDraft)}</textarea>
          `
              : ''
          }
          ${this.modalError ? `<div class="modal-err">${this.escapeHtml(this.modalError)}</div>` : ''}
          <div class="modal-actions">
            <button type="button" class="btn-primary" id="utest-modal-submit" ${this.modalSubmitting ? 'disabled' : ''}>${
              this.modalSubmitting ? 'Menyimpan...' : this.retryOnly ? 'Coba lagi' : 'Lanjut'
            }</button>
          </div>
        </div>
      `;
      this.shadow.appendChild(backdrop);

      backdrop.querySelectorAll<HTMLButtonElement>('[data-seq]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.selectedSeq = Number(btn.dataset.seq);
          backdrop.querySelectorAll('.seq-btn').forEach((b) => b.classList.remove('selected'));
          btn.classList.add('selected');
        });
      });

      backdrop.querySelectorAll<HTMLButtonElement>('[data-ftag]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const tag = btn.dataset.ftag || '';
          if (!tag) return;
          if (this.selectedFeedbackTags.has(tag)) {
            this.selectedFeedbackTags.delete(tag);
            btn.classList.remove('selected');
            btn.setAttribute('aria-pressed', 'false');
          } else {
            this.selectedFeedbackTags.add(tag);
            btn.classList.add('selected');
            btn.setAttribute('aria-pressed', 'true');
          }
        });
      });

      const feedbackInput = backdrop.querySelector<HTMLTextAreaElement>('#utest-feedback-input');
      feedbackInput?.addEventListener('input', () => {
        this.feedbackDraft = feedbackInput.value;
      });

      backdrop.querySelector('#utest-modal-submit')?.addEventListener('click', () => {
        if (this.modalSubmitting) return;
        const text = feedbackInput ? feedbackInput.value.trim() : null;
        this.feedbackDraft = feedbackInput ? feedbackInput.value : '';
        this.modalSubmitting = true;
        this.modalError = '';
        this.render();
        this.callbacks.onSubmitPostModal(
          this.selectedSeq,
          text || null,
          Array.from(this.selectedFeedbackTags),
        );
      });
      return;
    }

    const wrap = document.createElement('div');
    const isMobile = window.innerWidth < 640;
    const effectiveMode: FloatingDisplayMode =
      splitActive || this.briefingPending
        ? 'card'
        : isMobile && this.displayMode === 'edge-tab'
          ? 'pill'
          : this.displayMode;
    const activeCorner =
      this.autoFloatActive && this.autoFloatCorner ? this.autoFloatCorner : this.dockCorner;
    const activeDragPos = this.autoFloatActive ? this.autoFloatPos : this.dragPos;
    const activePersistedNormPos = this.autoFloatActive ? null : this.persistedNormPos;

    const isDragged =
      !splitActive &&
      !isMobile &&
      effectiveMode !== 'edge-tab' &&
      Boolean(activeDragPos || activePersistedNormPos);
    const mobileCustomClass =
      !splitActive && isMobile && effectiveMode === 'pill' && this.mobileCompactY !== null
        ? 'mobile-compact-custom'
        : '';
    const edgeClass =
      !splitActive && effectiveMode === 'edge-tab'
        ? `edge-tab-mode edge-${this.edgeTab?.edge ?? 'right'}`
        : '';
    const mobileStaticActive =
      isMobile &&
      effectiveMode === 'pill' &&
      !this.briefingPending &&
      !this.successFeedbackVisible &&
      !this.singlePreviewDone;
    const mobileDrawerActive = isMobile && !mobileStaticActive;
    const splitClass = splitActive ? 'split-side' : '';
    const mobileModeClass = mobileStaticActive
      ? 'mobile-static-bar'
      : mobileDrawerActive
        ? 'mobile-drawer'
        : '';
    const themeClass = !splitActive && !isMobile && this.surfaceTone === 'dark' ? 'theme-dark' : '';
    const ghostClass = !splitActive && !isMobile && this.ghosted ? 'is-ghosted' : '';
    wrap.className = `wrap ${activeCorner} mobile-${this.mobileDock} ${
      !isMobile && effectiveMode === 'pill' ? 'minimized' : ''
    } ${edgeClass} ${splitClass} ${mobileModeClass} ${isDragged ? 'dragged' : ''} ${mobileCustomClass} ${themeClass} ${ghostClass}`
      .replace(/\s+/g, ' ')
      .trim();

    wrap.addEventListener('pointerenter', () => {
      if (this.ghosted) {
        this.ghosted = false;
        wrap.classList.remove('is-ghosted');
      }
    });

    const m = this.mission;
    const cfg = normalizeGuardrailConfig(m.guardrailConfig);
    const hasHint = m.hintText.trim().length > 0 || this.hintOpen || cfg.visualHintEnabled;
    const progressPct = this.getProgressPct();
    const completedCheckpoints = cfg.checkpoints.filter((cp) =>
      this.completedCheckpointIds.has(cp.id),
    );

    const syncWrapPositionAfterMount = (mode: FloatingDisplayMode) => {
      const nextRect = wrap.getBoundingClientRect();
      const nextSize: FloatingRect = { width: nextRect.width, height: nextRect.height };
      const viewport = { width: window.innerWidth, height: window.innerHeight };

      if (splitActive) {
        this.applyDynamicStyles(progressPct, null, null, null);
        this.lastWrapSize = nextSize;
        return;
      }

      if (!isMobile) {
        if (mode === 'edge-tab') {
          const edgeTop = this.getEdgeTabTopPx(nextSize.height);
          this.applyDynamicStyles(progressPct, null, null, edgeTop);
          if (!this.dynamicSheet) {
            wrap.style.top = `${edgeTop}px`;
            wrap.style.bottom = 'auto';
          }
          this.lastWrapSize = nextSize;
          return;
        }

        if (this.autoFloatActive) {
          if (this.autoFloatPos !== null) {
            this.autoFloatPos = clampFloatingPoint(this.autoFloatPos, nextSize, viewport);
            wrap.classList.add('dragged');
            this.applyDynamicStyles(progressPct, this.autoFloatPos, null, null);
            if (!this.dynamicSheet) {
              wrap.style.left = `${this.autoFloatPos.x}px`;
              wrap.style.top = `${this.autoFloatPos.y}px`;
              wrap.style.right = 'auto';
              wrap.style.bottom = 'auto';
            }
          } else {
            this.applyDynamicStyles(progressPct, null, null, null);
          }
          this.lastWrapSize = nextSize;
          return;
        }

        if (this.dragPos === null && this.persistedNormPos !== null) {
          this.dragPos = fromNormalizedPosition(this.persistedNormPos, nextSize, viewport);
        } else if (this.dragPos !== null) {
          if (
            prevSize &&
            (Math.abs(prevSize.width - nextSize.width) > 2 ||
              Math.abs(prevSize.height - nextSize.height) > 2)
          ) {
            this.dragPos = reanchorOnResize(this.dragPos, prevSize, nextSize, viewport);
          } else {
            this.dragPos = clampFloatingPoint(this.dragPos, nextSize, viewport);
          }
        }

        if (this.dragPos !== null) {
          wrap.classList.add('dragged');
          this.applyDynamicStyles(progressPct, this.dragPos, null, null);
          if (!this.dynamicSheet) {
            wrap.style.left = `${this.dragPos.x}px`;
            wrap.style.top = `${this.dragPos.y}px`;
            wrap.style.right = 'auto';
            wrap.style.bottom = 'auto';
          }
          this.persistDesktopPosition(this.dragPos, nextSize);
        } else {
          this.applyDynamicStyles(progressPct, null, null, null);
        }
      } else if (mode === 'pill' && this.mobileCompactY !== null) {
        const clamped = clampFloatingPoint(
          { x: FLOATING_MARGIN, y: this.mobileCompactY },
          nextSize,
          viewport,
        );
        this.mobileCompactY = clamped.y;
        this.applyDynamicStyles(progressPct, null, this.mobileCompactY, null);
        if (!this.dynamicSheet) {
          wrap.style.top = `${this.mobileCompactY}px`;
          wrap.style.bottom = 'auto';
        }
      } else {
        this.applyDynamicStyles(progressPct, this.dragPos, null, null);
      }

      this.lastWrapSize = nextSize;
    };

    if (effectiveMode === 'edge-tab') {
      const edge = this.edgeTab?.edge ?? 'right';
      const edgePanel = document.createElement('div');
      edgePanel.className = 'edge-tab';
      edgePanel.id = 'utest-edge-tab';
      edgePanel.innerHTML = `
        <span class="drag-grip" aria-hidden="true" title="Geser vertikal atau tarik ke tengah">${ICONS.gripVertical}</span>
        <button type="button" class="edge-tab-btn" id="utest-edge-expand-btn" title="${this.escapeHtml(m.title)}" aria-label="Buka panel tugas">
          <span class="edge-dot" aria-hidden="true"></span>
          <span class="edge-code">T${m.orderIndex}/${this.totalMissions}</span>
          ${
            cfg.checkpoints.length > 0
              ? `<span class="edge-cp-stack" aria-hidden="true">${cfg.checkpoints
                  .map(
                    (cp) =>
                      `<span class="pill-cp-dot ${this.completedCheckpointIds.has(cp.id) ? 'done' : ''}"></span>`,
                  )
                  .join('')}</span>`
              : ''
          }
          ${this.pinCount > 0 ? `<span class="edge-pin-dot">${this.pinCount}</span>` : ''}
          <span>${edge === 'left' ? ICONS.chevronRight : ICONS.chevronLeft}</span>
        </button>
      `;
      wrap.appendChild(edgePanel);
      this.shadow.appendChild(wrap);
      syncWrapPositionAfterMount('edge-tab');

      edgePanel.querySelector('#utest-edge-expand-btn')?.addEventListener('click', () => {
        if (this.suppressNextCompactClick) {
          this.suppressNextCompactClick = false;
          return;
        }
        const fromRect = this.captureWrapRect();
        this.displayMode = 'card';
        this.lastManualMoveAt = Date.now();
        this.render();
        this.animateMorphFromCapture(fromRect);
      });

      this.attachDragBehavior(edgePanel, wrap, {
        ignoreSelector: '',
        isCompact: true,
        isEdgeTab: true,
      });
      return;
    }

    if (mobileStaticActive) {
      const compactInstr = formatCompactInstruction(m.instruction) || m.title;
      const hasAlert = this.offPathVisible || Boolean(this.toastMessage);
      const topBar = document.createElement('div');
      topBar.className = `mobile-top-bar ${this.successFeedbackVisible ? 'is-success' : ''}`.trim();
      topBar.id = 'utest-mobile-static-bar';
      topBar.innerHTML = `
        <div class="mobile-top-progress" aria-hidden="true">
          <div class="mobile-top-progress-fill" style="width: ${progressPct}%;"></div>
        </div>
        <div class="mobile-top-row">
          <button type="button" class="mobile-bar-open" id="utest-mobile-open-btn" title="${this.escapeHtml(compactInstr)}">
            <span class="mobile-bar-badge">T${m.orderIndex}/${this.totalMissions}</span>
            <span class="mobile-bar-text">${this.escapeHtml(
              this.livePulse ? this.livePulse.text : compactInstr,
            )}</span>
          </button>
          <button type="button" class="mobile-bar-btn" id="utest-mobile-flip-btn" title="${
            this.mobileDock === 'bottom' ? 'Pindah ke atas' : 'Pindah ke bawah'
          }" aria-label="${
            this.mobileDock === 'bottom' ? 'Pindah ke atas' : 'Pindah ke bawah'
          }">${this.mobileDock === 'bottom' ? ICONS.arrowUp : ICONS.arrowDown}</button>
          <button type="button" class="mobile-bar-btn ${hasAlert ? 'is-alert' : ''}" id="utest-mobile-detail-btn" aria-label="Lihat detail tugas">Detail</button>
        </div>
      `;
      wrap.appendChild(topBar);
      this.shadow.appendChild(wrap);
      this.applyDynamicStyles(progressPct, null, null, null);
      this.lastWrapSize = {
        width: wrap.getBoundingClientRect().width,
        height: wrap.getBoundingClientRect().height,
      };

      const openDrawer = () => {
        this.displayMode = 'card';
        this.render();
      };
      topBar.querySelector('#utest-mobile-open-btn')?.addEventListener('click', openDrawer);
      topBar.querySelector('#utest-mobile-detail-btn')?.addEventListener('click', openDrawer);
      topBar.querySelector('#utest-mobile-flip-btn')?.addEventListener('click', () => {
        this.mobileDock = this.mobileDock === 'bottom' ? 'top' : 'bottom';
        this.mobileCompactY = null;
        sessionStorage.setItem(MOBILE_DOCK_STORAGE_KEY, this.mobileDock);
        this.syncPageOffset();
        this.render();
      });
      return;
    }

    if (effectiveMode === 'pill') {
      const compactInstr = formatCompactInstruction(m.instruction) || m.title;
      const nearTop = this.isPanelNearTop();
      const compactBar = document.createElement('div');
      compactBar.className = `compact-bar ${this.autoFloatActive ? 'is-auto-floated' : ''}`.trim();
      compactBar.id = 'utest-compact-bar';
      compactBar.innerHTML = `
        <span class="drag-grip" aria-hidden="true" title="Geser posisi">${ICONS.gripVertical}</span>
        ${this.autoFloatActive ? '<span class="auto-float-dot" aria-hidden="true" title="Menyingkir otomatis sementara"></span>' : ''}
        <button type="button" class="compact-open-btn" id="utest-compact-open" title="${this.escapeHtml(compactInstr)}">
          <span class="badge-dark">Task ${m.orderIndex}/${this.totalMissions}</span>
          ${
            this.livePulse
              ? `<span class="compact-pulse">${this.escapeHtml(this.livePulse.text)}</span>`
              : `<span class="compact-instr">${this.escapeHtml(compactInstr)}</span>`
          }
        </button>
        ${
          cfg.checkpoints.length > 0 && !this.livePulse
            ? `<div class="pill-cp-dots" aria-hidden="true">${cfg.checkpoints
                .map(
                  (cp) =>
                    `<span class="pill-cp-dot ${this.completedCheckpointIds.has(cp.id) ? 'done' : ''}"></span>`,
                )
                .join('')}</div>`
            : ''
        }
        <div class="compact-actions">
          <button type="button" class="compact-icon-btn" id="utest-compact-pin-btn" title="Tandai kendala di momen ini" aria-label="Tandai kendala">${ICONS.pin}</button>
          ${
            hasHint
              ? `<button type="button" class="compact-icon-btn ${this.hintOpen ? 'hint-active' : ''}" id="utest-compact-hint-btn" title="Petunjuk" aria-label="Buka petunjuk">${ICONS.lightbulb}</button>`
              : ''
          }
          <button type="button" class="compact-icon-btn split-toggle-btn" id="utest-compact-split-btn" title="${
            this.autoFloatActive ? 'Kembali ke panel kiri sekarang' : 'Sematkan ke split-screen kiri'
          }" aria-label="${
            this.autoFloatActive ? 'Kembali ke panel kiri sekarang' : 'Sematkan ke split-screen kiri'
          }">${ICONS.panelLeft}</button>
          <button type="button" class="compact-icon-btn edge-tab-btn-desktop" id="utest-compact-edge-btn" title="Sematkan ke tepi layar" aria-label="Sematkan ke tepi layar">${
            this.dockCorner.endsWith('left') ? ICONS.panelLeft : ICONS.panelRight
          }</button>
          <button type="button" class="compact-icon-btn mobile-dock-toggle" id="utest-compact-mobile-dock-btn" title="${
            this.mobileDock === 'bottom' ? 'Pindah ke atas' : 'Pindah ke bawah'
          }" aria-label="${
            this.mobileDock === 'bottom' ? 'Pindah ke atas' : 'Pindah ke bawah'
          }">${this.mobileDock === 'bottom' ? ICONS.arrowUp : ICONS.arrowDown}</button>
          <button type="button" class="compact-icon-btn" id="utest-expand-btn" title="Buka detail tugas" aria-label="Buka detail tugas">${
            nearTop ? ICONS.chevronDown : ICONS.chevronUp
          }</button>
        </div>
      `;

      wrap.appendChild(compactBar);
      this.shadow.appendChild(wrap);
      syncWrapPositionAfterMount('pill');

      compactBar.querySelector('#utest-compact-open')?.addEventListener('click', () => {
        if (this.suppressNextCompactClick) {
          this.suppressNextCompactClick = false;
          return;
        }
        const fromRect = this.captureWrapRect();
        this.displayMode = 'card';
        this.lastManualMoveAt = Date.now();
        this.render();
        this.animateMorphFromCapture(fromRect);
      });

      compactBar.querySelector('#utest-expand-btn')?.addEventListener('click', () => {
        const fromRect = this.captureWrapRect();
        this.displayMode = 'card';
        this.lastManualMoveAt = Date.now();
        this.render();
        this.animateMorphFromCapture(fromRect);
      });

      compactBar.querySelector('#utest-compact-pin-btn')?.addEventListener('click', () => {
        const fromRect = this.captureWrapRect();
        this.displayMode = 'card';
        this.pinOpen = true;
        this.pinCapturedAtMs = Date.now();
        this.render();
        this.animateMorphFromCapture(fromRect);
      });

      compactBar.querySelector('#utest-compact-split-btn')?.addEventListener('click', () => {
        this.toggleSplitLayout();
      });

      compactBar.querySelector('#utest-compact-edge-btn')?.addEventListener('click', () => {
        const fromRect = this.captureWrapRect();
        const edge: SideTabEdge = this.dockCorner.endsWith('left') ? 'left' : 'right';
        this.edgeTab = { edge, ry: this.edgeTab?.ry ?? 0.45 };
        sessionStorage.setItem(EDGE_TAB_STORAGE_KEY, JSON.stringify(this.edgeTab));
        this.displayMode = 'edge-tab';
        this.lastManualMoveAt = Date.now();
        this.render();
        this.animateMorphFromCapture(fromRect);
      });

      compactBar.querySelector('#utest-compact-hint-btn')?.addEventListener('click', () => {
        const fromRect = this.captureWrapRect();
        this.displayMode = 'card';
        if (!this.hintOpen) {
          this.hintOpen = true;
          this.hintIsAuto = false;
          this.idleOfferVisible = false;
          this.callbacks.onHintOpened('manual');
        }
        this.render();
        this.animateMorphFromCapture(fromRect);
        this.tryAutoSpotlight();
      });

      compactBar.querySelector('#utest-compact-mobile-dock-btn')?.addEventListener('click', () => {
        this.mobileDock = this.mobileDock === 'bottom' ? 'top' : 'bottom';
        this.mobileCompactY = null;
        sessionStorage.setItem(MOBILE_DOCK_STORAGE_KEY, this.mobileDock);
        this.render();
      });

      this.attachDragBehavior(compactBar, wrap, {
        ignoreSelector: '.compact-actions button',
        isCompact: true,
        isEdgeTab: false,
      });
      return;
    }

    const toastEl = this.toastMessage ? document.createElement('div') : null;
    if (toastEl) {
      toastEl.className = `toast ${this.toastVariant === 'warning' ? 'warning' : ''} ${
        this.isPanelNearTop() ? 'toast-below' : ''
      }`.trim();
      toastEl.innerHTML = `${ICONS.alertTriangle} <span>${this.escapeHtml(this.toastMessage)}</span>`;
    }

    const card = document.createElement('div');
    card.className = `card ${this.shakeActive ? 'shake' : ''} ${
      this.briefingPending ? 'is-briefing' : ''
    }`.trim();

    if (this.successFeedbackVisible) {
      card.innerHTML = `<div class="success-flash">${ICONS.check} Task Selesai!</div>`;
      wrap.appendChild(card);
      this.shadow.appendChild(wrap);
      syncWrapPositionAfterMount('card');
      return;
    }

    if (this.singlePreviewDone) {
      card.innerHTML = `
        <div class="preview-banner"><span>MODE PREVIEW</span><button type="button" class="preview-exit" id="utest-exit-preview">Tutup</button></div>
        <div class="single-done">
          <div class="single-done-title">${ICONS.check} Uji Task Selesai</div>
          <div class="single-done-actions">
            <button type="button" class="btn-secondary" id="utest-restart-preview">Ulangi</button>
            <button type="button" class="btn-primary" id="utest-close-single">Tutup</button>
          </div>
        </div>
      `;
      wrap.appendChild(card);
      this.shadow.appendChild(wrap);
      syncWrapPositionAfterMount('card');
      card.querySelector('#utest-restart-preview')?.addEventListener('click', () => {
        this.callbacks.onRestartSinglePreview();
      });
      card.querySelector('#utest-exit-preview')?.addEventListener('click', () => {
        this.callbacks.onExitPreview();
      });
      card.querySelector('#utest-close-single')?.addEventListener('click', () => {
        this.callbacks.onExitPreview();
      });
      return;
    }

    const hasCtx = m.contextText.trim().length > 0;
    const ctxOpen = hasCtx ? this.getContextOpen(m.id) : false;
    const showResetBtn =
      Boolean(m.startUrl.trim()) &&
      normalizeRouteUrl(window.location.pathname + window.location.hash) !==
        normalizeRouteUrl(m.startUrl);

    const canVisualHint = this.canShowVisualHint(m, cfg);

    const nextCorner = getNextDockCorner(activeCorner);
    const nextCornerUi = getCornerLabelAndIcon(nextCorner);
    const preferredEdge: SideTabEdge = activeCorner.endsWith('left') ? 'left' : 'right';

    const tourSteps = this.tourOpen
      ? buildWebTourSteps({
          isSplitActive: splitActive,
          isMobile,
          hasContext: hasCtx,
          hasHint,
          demoAccountEnabled: this.demoAccount.enabled,
          isManualSuccess: m.successType === 'manual',
        })
      : [];
    if (tourSteps.length > 0 && this.tourStepIndex >= tourSteps.length) {
      this.tourStepIndex = tourSteps.length - 1;
    }
    const activeTourStep = tourSteps.length > 0 ? tourSteps[this.tourStepIndex] : null;

    card.innerHTML = `
      <div class="mobile-grab-handle" aria-hidden="true"></div>
      <div class="progress-track" aria-hidden="true"><div class="progress-fill"></div></div>
      ${
        this.isPreview
          ? `<div class="preview-banner"><span>MODE PREVIEW</span><button type="button" class="preview-exit" id="utest-exit-preview">Keluar</button></div>${
              this.previewDebugStatus
                ? `<div class="preview-debug ${this.previewDebugStatus.startsWith('✓') ? 'ok' : ''}">${this.escapeHtml(this.previewDebugStatus)}</div>`
                : ''
            }${
              cfg.checkpoints.length > 0
                ? `<div class="preview-cp-summary"><button type="button" class="preview-cp-toggle" id="utest-preview-cp-toggle">Checklist ${completedCheckpoints.length}/${cfg.checkpoints.length} ${this.previewCpOpen ? '▴' : '▾'}</button><button type="button" class="preview-cp-reset" id="utest-reset-cp-btn">Reset Langkah</button></div>${
                    this.previewCpOpen
                      ? `<div class="preview-cp-list">${cfg.checkpoints
                          .map((cp) => {
                            const done = completedCheckpoints.some((c) => c.id === cp.id);
                            return `<span class="preview-cp-item ${done ? 'done' : ''}">${done ? ICONS.check : '○'} ${this.escapeHtml(cp.label)}</span>`;
                          })
                          .join('')}</div>`
                      : ''
                  }`
                : ''
            }`
          : ''
      }
      <div class="header" id="utest-drag-handle" data-tour-id="${
        isMobile && this.briefingPending ? 'mobile-min' : 'drag'
      }" title="${
        splitActive ? 'Panel tugas tersemat di kiri' : 'Geser panel (klik 2x untuk reset posisi)'
      }">
        <div class="header-left">
          <span class="drag-grip" aria-hidden="true">${ICONS.gripVertical}</span>
          <span class="badge">Task ${m.orderIndex}/${this.totalMissions}</span>
          <span class="title">${this.escapeHtml(m.title)}</span>
        </div>
        <div class="header-actions">
          ${
            showResetBtn && !this.briefingPending
              ? `<button type="button" class="icon-btn" id="utest-reset-btn" title="Kembali ke Awal Task" aria-label="Kembali ke Awal Task">${ICONS.rotateCcw}</button>`
              : ''
          }
          ${
            this.demoAccount.enabled
              ? `<button type="button" class="icon-btn" id="utest-demo-btn" data-tour-id="demo" title="Akun Demo" aria-label="Akun Demo">${ICONS.key}</button>`
              : ''
          }
          <button type="button" class="icon-btn ${this.tourOpen ? 'help-active' : ''}" id="utest-help-btn" title="Panduan fungsi tombol" aria-label="Panduan fungsi tombol" aria-expanded="${
            this.tourOpen ? 'true' : 'false'
          }">${ICONS.helpCircle}</button>
          ${
            splitActive
              ? `<button type="button" class="btn-detach split-toggle-btn" id="utest-split-toggle-btn" data-tour-id="split" title="Lepas ke panel mengambang" aria-label="Lepas ke panel mengambang">${ICONS.floatCard} Mengambang</button>`
              : `<button type="button" class="icon-btn split-toggle-btn" id="utest-split-toggle-btn" data-tour-id="split" title="${
                  this.autoFloatActive ? 'Kembali ke panel kiri sekarang' : 'Sematkan ke split-screen kiri'
                }" aria-label="${
                  this.autoFloatActive ? 'Kembali ke panel kiri sekarang' : 'Sematkan ke split-screen kiri'
                }">${ICONS.panelLeft}</button>`
          }
          <button type="button" class="icon-btn dock-toggle" id="utest-dock-btn" title="${nextCornerUi.label}" aria-label="${nextCornerUi.label}">${nextCornerUi.icon}</button>
          ${
            !this.briefingPending
              ? `<button type="button" class="icon-btn edge-tab-btn-desktop" id="utest-edge-btn" title="Sematkan ke tepi layar" aria-label="Sematkan ke tepi layar">${
                  preferredEdge === 'left' ? ICONS.panelLeft : ICONS.panelRight
                }</button>`
              : ''
          }
          <button type="button" class="icon-btn mobile-dock-toggle" id="utest-mobile-dock-btn" title="${
            this.mobileDock === 'bottom' ? 'Pindah ke atas' : 'Pindah ke bawah'
          }" aria-label="${
            this.mobileDock === 'bottom' ? 'Pindah ke atas' : 'Pindah ke bawah'
          }">${this.mobileDock === 'bottom' ? ICONS.arrowUp : ICONS.arrowDown}</button>
          ${
            !this.briefingPending
              ? `<button type="button" class="icon-btn" id="utest-min-btn" data-tour-id="mobile-min" title="${
                  isMobile ? 'Tutup detail' : 'Ringkaskan (Alt+M)'
                }" aria-label="${isMobile ? 'Tutup detail tugas' : 'Ringkaskan panel'}">${
                  isMobile ? ICONS.x : ICONS.minus
                }</button>`
              : ''
          }
        </div>
      </div>

      <div class="split-scroll">
        <div class="split-task-title">${this.escapeHtml(m.title)}</div>
      ${
        hasCtx
          ? `
        <div class="ctx-box">
          <div class="ctx-head">
            <span class="ctx-label">Konteks Awal</span>
            <button type="button" class="ctx-toggle" id="utest-ctx-toggle" data-tour-id="ctx">${
              ctxOpen ? `Tutup ${ICONS.chevronUp}` : `Buka ${ICONS.chevronDown}`
            }</button>
          </div>
          ${ctxOpen ? `<div class="ctx-body">${this.renderRichText(m.contextText, 'ctx')}</div>` : ''}
        </div>
      `
          : ''
      }

      <div class="body">
        <div class="instruction">${this.renderRichText(m.instruction, 'instr')}</div>

        ${
          this.demoOpen && this.demoAccount.enabled
            ? `
          <div class="demo-box">
            ${this.demoAccount.note ? `<div class="demo-note">${this.escapeHtml(this.demoAccount.note)}</div>` : ''}
            <div class="demo-row"><span>Email</span><button type="button" class="demo-copy ${this.copiedKey === 'demo-email' ? 'copied' : ''}" id="utest-copy-email">${this.copiedKey === 'demo-email' ? `${ICONS.check} Tersalin` : this.escapeHtml(this.demoAccount.email)}</button></div>
            <div class="demo-row"><span>Password</span><button type="button" class="demo-copy ${this.copiedKey === 'demo-pass' ? 'copied' : ''}" id="utest-copy-pass">${this.copiedKey === 'demo-pass' ? `${ICONS.check} Tersalin` : this.escapeHtml(this.demoAccount.password)}</button></div>
            ${
              !this.briefingPending
                ? `<div class="demo-row demo-row-actions">
              <span class="demo-note">${this.escapeHtml(this.autoFillStatus)}</span>
              <button type="button" class="btn-secondary btn-autofill" id="utest-autofill-btn">Isi Otomatis</button>
            </div>`
                : ''
            }
          </div>
        `
            : ''
        }

        ${
          this.briefingPending
            ? ''
            : `
          ${
            cfg.checkpoints.length > 0 && cfg.showCheckpointsInBar
              ? `
            <div class="checkpoints">
              ${cfg.checkpoints
                .map((cp) => {
                  const done = completedCheckpoints.some((c) => c.id === cp.id);
                  return `<div class="cp-item ${done ? 'done' : ''}"><span>${done ? ICONS.check : '○'}</span><span>${this.escapeHtml(cp.label)}</span></div>`;
                })
                .join('')}
            </div>
          `
              : ''
          }

          ${
            this.offPathVisible
              ? `
            <div class="offpath">
              <span>Di luar halaman tugas</span>
              <div class="inline-actions">
                ${m.startUrl.trim() ? `<button type="button" class="btn-secondary btn-xs" id="utest-offpath-reset-btn">Mulai Ulang</button>` : ''}
                <button type="button" class="btn-return" id="utest-return-btn">${ICONS.cornerUpLeft} Kembali</button>
              </div>
            </div>
          `
              : ''
          }

          ${
            this.idleOfferVisible && !this.hintOpen
              ? `
            <div class="idle-offer">
              <span>Butuh petunjuk?</span>
              <div class="inline-actions">
                ${m.startUrl.trim() ? `<button type="button" class="btn-secondary btn-xs" id="utest-idle-reset-btn">Mulai Ulang</button>` : ''}
                <button type="button" class="btn-return" id="utest-idle-hint-btn">${ICONS.lightbulb} Lihat Petunjuk</button>
              </div>
            </div>
          `
              : ''
          }

          ${
            this.hintOpen
              ? `
            <div class="hint-box">
              ${this.hintIsAuto ? '<span class="hint-auto">Otomatis</span>' : ''}
              <span>${this.escapeHtml(m.hintText || 'Perhatikan tombol atau menu utama di halaman ini.')}</span>
              ${
                canVisualHint
                  ? `<div class="hint-spot-row"><button type="button" class="btn-spot" id="utest-spot-btn">${ICONS.crosshair} ${
                      this.spotlightTriggered ? 'Sorot Ulang' : 'Tunjukkan Lokasi'
                    }</button>${
                      this.spotlightError
                        ? `<span class="spot-err">${this.escapeHtml(this.spotlightError)}</span>`
                        : ''
                    }</div>`
                  : ''
              }
            </div>
          `
              : ''
          }

          ${
            this.livePulse
              ? `<div class="live-pulse ${this.livePulse.tone}">${
                  this.livePulse.tone === 'success' ? ICONS.check : ICONS.dodge
                }<span>${this.escapeHtml(this.livePulse.text)}</span></div>`
              : ''
          }

          ${
            this.pinOpen
              ? `
            <div class="pin-drawer" id="utest-pin-drawer">
              <div class="pin-head">
                <span>Tandai kendala di momen ini</span>
                <button type="button" class="pin-close" id="utest-pin-close" aria-label="Tutup penanda">${ICONS.x}</button>
              </div>
              <div class="pin-chips" role="group" aria-label="Pilih jenis kendala">
                ${PARTICIPANT_PIN_CHIPS.map(
                  (chip) =>
                    `<button type="button" class="pin-chip ${this.pinChip === chip ? 'selected' : ''}" data-pin-chip="${this.escapeHtml(chip)}">${this.escapeHtml(chip)}</button>`,
                ).join('')}
              </div>
              <div class="pin-input-row">
                <input type="text" class="pin-input" id="utest-pin-input" maxlength="200" placeholder="Catatan singkat (opsional)..." value="${this.escapeHtml(this.pinNoteDraft)}" />
                <button type="button" class="btn-primary" id="utest-pin-submit">Simpan</button>
              </div>
            </div>
          `
              : ''
          }

        `
        }
      </div>
      </div>

      ${
        activeTourStep
          ? `
        <div class="tour-card" id="utest-tour-card" role="dialog" aria-label="Panduan fungsi tombol">
          <div class="tour-head">
            <span class="tour-step-badge">${ICONS.helpCircle} Panduan ${this.tourStepIndex + 1}/${tourSteps.length}</span>
            <button type="button" class="tour-skip-btn" id="utest-tour-skip">Tutup</button>
          </div>
          <div class="tour-title">${this.escapeHtml(activeTourStep.title)}</div>
          <div class="tour-desc">${this.escapeHtml(activeTourStep.description)}</div>
          <div class="tour-foot">
            <div class="tour-dots" aria-hidden="true">
              ${tourSteps
                .map(
                  (_s, idx) =>
                    `<span class="tour-dot ${idx === this.tourStepIndex ? 'active' : ''}"></span>`,
                )
                .join('')}
            </div>
            <div class="tour-nav">
              ${
                this.tourStepIndex > 0
                  ? `<button type="button" class="btn-secondary" id="utest-tour-prev">Sebelumnya</button>`
                  : ''
              }
              <button type="button" class="btn-primary" id="utest-tour-next">${
                this.tourStepIndex === tourSteps.length - 1 ? 'Mengerti' : 'Lanjut'
              }</button>
            </div>
          </div>
        </div>
      `
          : ''
      }

      <div class="footer-dock">
        ${
          this.briefingPending
            ? `
          ${
            activeTourStep
              ? `
            <div class="tour-action-preview" aria-hidden="true">
              <div class="tour-action-preview-label">Pratinjau tombol saat tugas berjalan</div>
              <div class="tour-action-preview-row">
                <div class="footer-left">
                  ${
                    m.successType === 'manual'
                      ? `<button type="button" class="btn-primary" tabindex="-1" data-tour-id="done">Selesai</button>`
                      : ''
                  }
                  ${
                    hasHint
                      ? `<button type="button" class="btn-secondary" tabindex="-1" data-tour-id="hint">${ICONS.lightbulb} Petunjuk</button>`
                      : ''
                  }
                  <button type="button" class="btn-secondary" tabindex="-1" data-tour-id="pin">${ICONS.pin}<span>Tandai</span></button>
                </div>
                <button type="button" class="btn-link" tabindex="-1" data-tour-id="skip">Lewati</button>
              </div>
            </div>
          `
              : ''
          }
          <div class="footer briefing-footer">
            <span class="briefing-note">Baca skenario dulu, lalu mulai.</span>
            <button type="button" class="btn-primary" id="utest-start-briefing">Mulai Task</button>
          </div>
        `
            : `
          <div class="footer">
            <div class="footer-left">
              ${
                m.successType === 'manual'
                  ? `<button type="button" class="btn-primary" id="utest-done-btn" data-tour-id="done">Selesai</button>`
                  : ''
              }
              ${
                hasHint
                  ? `<button type="button" class="btn-secondary" id="utest-hint-btn" data-tour-id="hint">${ICONS.lightbulb} Petunjuk</button>`
                  : ''
              }
              <button type="button" class="btn-secondary ${this.pinOpen ? 'active-pin' : ''}" id="utest-pin-btn" data-tour-id="pin" title="Tandai momen membingungkan">
                ${ICONS.pin}<span>Tandai</span>${this.pinCount > 0 ? `<span class="pin-count-badge">${this.pinCount}</span>` : ''}
              </button>
            </div>
            <button type="button" class="btn-link ${this.skipConfirm ? 'danger' : ''}" id="utest-skip-btn" data-tour-id="skip">
              ${this.skipConfirm ? 'Yakin lewati?' : 'Lewati'}
            </button>
          </div>
        `
        }
      </div>
    `;

    const toastBelow = this.isPanelNearTop();
    const coachmarkEl =
      !splitActive &&
      !isMobile &&
      !this.tourOpen &&
      !this.autoFloatActive &&
      this.coachmarkVisible &&
      !this.toastMessage &&
      !this.briefingPending
        ? document.createElement('button')
        : null;
    if (coachmarkEl) {
      coachmarkEl.type = 'button';
      coachmarkEl.className = `coachmark-pill ${toastBelow ? 'coachmark-below' : ''}`.trim();
      coachmarkEl.setAttribute('aria-label', 'Tutup tips geser panel');
      coachmarkEl.innerHTML = `<span>Geser atau ringkaskan panel jika menutupi layar</span><span class="coachmark-dismiss" aria-hidden="true">×</span>`;
      coachmarkEl.addEventListener('click', () => this.dismissCoachmark(true));
    }

    if ((splitActive || mobileDrawerActive) && toastEl) {
      const footerDock = card.querySelector('.footer-dock');
      card.insertBefore(toastEl, footerDock);
      wrap.appendChild(card);
    } else {
      if (toastEl && !toastBelow) wrap.appendChild(toastEl);
      if (coachmarkEl && !toastBelow) wrap.appendChild(coachmarkEl);
      wrap.appendChild(card);
      if (toastEl && toastBelow) wrap.appendChild(toastEl);
      if (coachmarkEl && toastBelow) wrap.appendChild(coachmarkEl);
    }
    if (
      this.briefingPending &&
      !this.successFeedbackVisible &&
      !this.singlePreviewDone &&
      !isMobile
    ) {
      const briefingBackdrop = document.createElement('div');
      briefingBackdrop.className = `briefing-backdrop ${splitClass}`.trim();
      briefingBackdrop.setAttribute('aria-hidden', 'true');
      briefingBackdrop.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        card.classList.remove('shake');
        void card.offsetWidth;
        card.classList.add('shake');
        card.querySelector<HTMLButtonElement>('#utest-start-briefing')?.focus();
      });
      this.shadow.appendChild(briefingBackdrop);
    }
    this.shadow.appendChild(wrap);
    syncWrapPositionAfterMount('card');

    if (activeTourStep) {
      const targetEl = card.querySelector<HTMLElement>(
        `[data-tour-id="${activeTourStep.tourTargetId}"]`,
      );
      if (targetEl) {
        targetEl.classList.add('ut-tour-target');
        try {
          targetEl.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        } catch {
          // ignore
        }
      }
    }

    card.querySelector('#utest-help-btn')?.addEventListener('click', () => {
      if (this.tourOpen) {
        this.closeTour(true);
      } else {
        this.openTour();
      }
    });

    card.querySelector('#utest-tour-skip')?.addEventListener('click', () => {
      this.closeTour(true);
    });

    card.querySelector('#utest-tour-prev')?.addEventListener('click', () => {
      if (this.tourStepIndex > 0) {
        this.tourStepIndex -= 1;
        this.render();
      }
    });

    card.querySelector('#utest-tour-next')?.addEventListener('click', () => {
      if (this.tourStepIndex + 1 < tourSteps.length) {
        this.tourStepIndex += 1;
        this.render();
      } else {
        this.closeTour(true);
      }
    });

    if (
      mobileDrawerActive &&
      !this.briefingPending &&
      !this.successFeedbackVisible &&
      !this.singlePreviewDone
    ) {
      wrap.addEventListener('click', (ev) => {
        if (ev.target === wrap) {
          this.displayMode = 'pill';
          this.pinOpen = false;
          this.render();
        }
      });
    }

    card.querySelector('#utest-split-toggle-btn')?.addEventListener('click', () => {
      this.toggleSplitLayout();
    });

    card.querySelector('#utest-exit-preview')?.addEventListener('click', () => {
      this.callbacks.onExitPreview();
    });

    card.querySelector('#utest-min-btn')?.addEventListener('click', () => {
      this.dismissCoachmark(false);
      const fromRect = this.captureWrapRect();
      this.displayMode = 'pill';
      this.pinOpen = false;
      this.lastManualMoveAt = Date.now();
      this.render();
      this.animateMorphFromCapture(fromRect);
    });

    card.querySelector('#utest-edge-btn')?.addEventListener('click', () => {
      this.dismissCoachmark(false);
      const fromRect = this.captureWrapRect();
      const edge: SideTabEdge = this.dockCorner.endsWith('left') ? 'left' : 'right';
      const viewport = { width: window.innerWidth, height: window.innerHeight };
      const curTop = fromRect?.top ?? viewport.height * 0.45;
      const ry = Math.min(1, Math.max(0, curTop / Math.max(1, viewport.height - 120)));
      this.edgeTab = { edge, ry };
      sessionStorage.setItem(EDGE_TAB_STORAGE_KEY, JSON.stringify(this.edgeTab));
      this.displayMode = 'edge-tab';
      this.pinOpen = false;
      this.lastManualMoveAt = Date.now();
      this.render();
      this.animateMorphFromCapture(fromRect);
    });

    card.querySelector('#utest-dock-btn')?.addEventListener('click', () => {
      this.dismissCoachmark(false);
      const fromRect = this.captureWrapRect();
      if (this.autoFloatActive) {
        this.autoFloatCorner = getNextDockCorner(this.autoFloatCorner ?? 'bottom-right');
        this.autoFloatPos = null;
      } else {
        this.dockCorner = getNextDockCorner(this.dockCorner);
        this.dragPos = null;
        this.persistedNormPos = null;
        this.lastManualMoveAt = Date.now();
        sessionStorage.setItem(DOCK_STORAGE_KEY, this.dockCorner);
        sessionStorage.removeItem(POS_STORAGE_KEY);
      }
      this.render();
      this.animateMorphFromCapture(fromRect);
    });

    card.querySelector('#utest-mobile-dock-btn')?.addEventListener('click', () => {
      this.dismissCoachmark(false);
      this.mobileDock = this.mobileDock === 'bottom' ? 'top' : 'bottom';
      this.mobileCompactY = null;
      sessionStorage.setItem(MOBILE_DOCK_STORAGE_KEY, this.mobileDock);
      this.render();
    });

    card.querySelector('#utest-reset-btn')?.addEventListener('click', () => {
      this.callbacks.onResetToStartUrl();
    });
    card.querySelector('#utest-preview-cp-toggle')?.addEventListener('click', () => {
      this.previewCpOpen = !this.previewCpOpen;
      this.render();
    });
    card.querySelector('#utest-reset-cp-btn')?.addEventListener('click', () => {
      this.callbacks.onResetCheckpoints();
    });
    card.querySelector('#utest-offpath-reset-btn')?.addEventListener('click', () => {
      this.callbacks.onResetToStartUrl();
    });
    card.querySelector('#utest-idle-reset-btn')?.addEventListener('click', () => {
      this.callbacks.onResetToStartUrl();
    });

    card.querySelector('#utest-ctx-toggle')?.addEventListener('click', () => {
      this.toggleContextOpen(m.id);
    });

    card.querySelector('#utest-start-briefing')?.addEventListener('click', () => {
      if (this.tourOpen) {
        this.tourOpen = false;
        markWebTourSeen();
      }
      this.briefingPending = false;
      if (window.innerWidth < 640) {
        this.displayMode = 'pill';
      }
      this.syncPageOffset();
      this.render();
      this.splitOverlayWatcher.triggerCheck(160);
      this.callbacks.onStartBriefing();
    });

    card.querySelectorAll<HTMLButtonElement>('[data-copy-val]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = btn.dataset.copyVal || '';
        const key = btn.dataset.copyKey || '';
        navigator.clipboard?.writeText(val);
        this.markCopied(key);
      });
    });

    card.querySelector('#utest-demo-btn')?.addEventListener('click', () => {
      this.demoOpen = !this.demoOpen;
      this.autoFillStatus = '';
      this.render();
    });

    card.querySelector('#utest-copy-email')?.addEventListener('click', () => {
      navigator.clipboard?.writeText(this.demoAccount.email);
      this.markCopied('demo-email');
    });
    card.querySelector('#utest-copy-pass')?.addEventListener('click', () => {
      navigator.clipboard?.writeText(this.demoAccount.password);
      this.markCopied('demo-pass');
    });
    card.querySelector('#utest-autofill-btn')?.addEventListener('click', () => {
      const ok = this.autoFillDemoAccount();
      this.autoFillStatus = ok ? '✓ Terisi' : 'Form login tidak ditemukan';
      this.render();
    });

    card.querySelector('#utest-hint-btn')?.addEventListener('click', () => {
      if (!this.hintOpen) {
        this.hintOpen = true;
        this.hintIsAuto = false;
        this.idleOfferVisible = false;
        this.callbacks.onHintOpened('manual');
        this.render();
        this.tryAutoSpotlight();
      } else {
        this.hintOpen = false;
        this.spotlightTriggered = false;
        this.spotlight.hide();
        this.render();
      }
    });

    card.querySelector('#utest-idle-hint-btn')?.addEventListener('click', () => {
      this.idleOfferVisible = false;
      this.hintOpen = true;
      this.hintIsAuto = true;
      this.callbacks.onAcceptIdleHint();
      this.render();
      this.tryAutoSpotlight();
    });

    card.querySelector('#utest-spot-btn')?.addEventListener('click', () => {
      this.callbacks.onTriggerVisualHint();
    });

    card.querySelector('#utest-return-btn')?.addEventListener('click', () => {
      this.callbacks.onReturnToPath();
    });

    const submitPin = () => {
      const chip = this.pinChip.trim();
      const rawNote = this.pinNoteDraft.trim();
      const note = rawNote || chip;
      if (!note) return;
      this.callbacks.onPinMoment({
        note,
        chip,
        timestampMs: this.pinCapturedAtMs || Date.now(),
      });
      this.pinCount += 1;
      this.pinOpen = false;
      this.pinChip = '';
      this.pinNoteDraft = '';
      if (this.pendingAutoReturn && this.autoFloatActive) {
        this.exitAutoFloat();
        return;
      }
      this.pulseActivity('Momen ditandai ke replay', 'success');
    };

    card.querySelector('#utest-pin-btn')?.addEventListener('click', () => {
      this.pinOpen = !this.pinOpen;
      if (this.pinOpen) {
        this.pinCapturedAtMs = Date.now();
      } else if (this.pendingAutoReturn && this.autoFloatActive) {
        this.exitAutoFloat();
        return;
      }
      this.render();
      if (this.pinOpen) {
        const inp = this.shadow.querySelector<HTMLInputElement>('#utest-pin-input');
        inp?.focus();
      }
    });

    card.querySelector('#utest-pin-close')?.addEventListener('click', () => {
      this.pinOpen = false;
      if (this.pendingAutoReturn && this.autoFloatActive) {
        this.exitAutoFloat();
        return;
      }
      this.render();
    });

    card.querySelectorAll<HTMLButtonElement>('[data-pin-chip]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const chip = btn.dataset.pinChip || '';
        if (!chip) return;
        if (this.pinChip === chip && !this.pinNoteDraft.trim()) {
          submitPin();
          return;
        }
        this.pinChip = this.pinChip === chip ? '' : chip;
        this.render();
      });
    });

    const pinInput = card.querySelector<HTMLInputElement>('#utest-pin-input');
    pinInput?.addEventListener('input', () => {
      this.pinNoteDraft = pinInput.value;
    });
    pinInput?.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        submitPin();
      } else if (ev.key === 'Escape') {
        ev.preventDefault();
        this.pinOpen = false;
        this.render();
      }
    });
    card.querySelector('#utest-pin-submit')?.addEventListener('click', () => {
      submitPin();
    });

    card.querySelector('#utest-done-btn')?.addEventListener('click', () => {
      this.callbacks.onManualComplete();
    });

    card.querySelector('#utest-skip-btn')?.addEventListener('click', () => {
      if (!this.skipConfirm) {
        this.skipConfirm = true;
        this.render();
        setTimeout(() => {
          this.skipConfirm = false;
          this.render();
        }, 3000);
      } else {
        this.callbacks.onGiveUp();
      }
    });

    const dragHandle = card.querySelector<HTMLElement>('#utest-drag-handle');
    if (dragHandle && !splitActive && !isMobile) {
      dragHandle.addEventListener('dblclick', (ev) => {
        if ((ev.target as HTMLElement).closest('.header-actions button')) return;
        if (window.innerWidth < 640) return;
        const fromRect = this.captureWrapRect();
        this.dockCorner = 'bottom-right';
        this.dragPos = null;
        this.persistedNormPos = null;
        this.lastManualMoveAt = Date.now();
        sessionStorage.setItem(DOCK_STORAGE_KEY, this.dockCorner);
        sessionStorage.removeItem(POS_STORAGE_KEY);
        this.render();
        this.animateMorphFromCapture(fromRect);
      });
      this.attachDragBehavior(dragHandle, wrap, {
        ignoreSelector: '.header-actions button',
        isCompact: false,
        isEdgeTab: false,
      });
    }
  }

  private attachDragBehavior(
    handleEl: HTMLElement,
    wrap: HTMLElement,
    opts: { ignoreSelector: string; isCompact: boolean; isEdgeTab?: boolean },
  ) {
    handleEl.addEventListener('pointerdown', (ev) => {
      if (ev.pointerType === 'mouse' && ev.button !== 0) return;
      if (!opts.isEdgeTab && opts.ignoreSelector && (ev.target as HTMLElement).closest(opts.ignoreSelector)) {
        return;
      }

      const isMobile = window.innerWidth < 640;
      if (isMobile && !opts.isCompact) {
        // Mobile expanded header supports vertical swipe to toggle bottom/top dock
        const downY = ev.clientY;
        const onMobileUp = (upEv: PointerEvent) => {
          nativeRemoveListener(window, 'pointerup', onMobileUp as EventListener);
          nativeRemoveListener(window, 'pointercancel', onMobileUp as EventListener);
          const dy = upEv.clientY - downY;
          if (dy < -48 && this.mobileDock === 'bottom') {
            this.mobileDock = 'top';
            this.mobileCompactY = null;
            sessionStorage.setItem(MOBILE_DOCK_STORAGE_KEY, 'top');
            this.render();
          } else if (dy > 48 && this.mobileDock === 'top') {
            this.mobileDock = 'bottom';
            this.mobileCompactY = null;
            sessionStorage.setItem(MOBILE_DOCK_STORAGE_KEY, 'bottom');
            this.render();
          }
        };
        nativeAddListener(window, 'pointerup', onMobileUp as EventListener);
        nativeAddListener(window, 'pointercancel', onMobileUp as EventListener);
        return;
      }

      const originRect = wrap.getBoundingClientRect();
      const size: FloatingRect = { width: originRect.width, height: originRect.height };
      const downX = ev.clientX;
      const downY = ev.clientY;
      let didDrag = false;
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
          this.dismissCoachmark(false);
          const pill = this.shadow.querySelector('.coachmark-pill');
          pill?.remove();
          this.isDragging = true;
          this.topLayer.setPaused(true);
          this.splitOverlayWatcher.setPaused(true);
          wrap.classList.remove('snapping');
          wrap.classList.add('dragging');
          try {
            handleEl.setPointerCapture?.(ev.pointerId);
          } catch {
            // ignore capture rejection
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
          if (this.dragRafId !== null) cancelAnimationFrame(this.dragRafId);
          this.dragRafId = requestAnimationFrame(() => {
            this.dragRafId = null;
            this.setDragTransform(edgeDx, dy, wrap);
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
          this.setEdgeDockGuide(detectEdgePeekIntent(rawX, 0, size, viewport));

          const dx = visualX - originRect.left;
          const dy = visualY - originRect.top;
          if (this.dragRafId !== null) cancelAnimationFrame(this.dragRafId);
          this.dragRafId = requestAnimationFrame(() => {
            this.dragRafId = null;
            this.setDragTransform(dx, dy, wrap);
          });
        }
      };

      const finish = () => {
        nativeRemoveListener(window, 'pointermove', onMove as EventListener);
        nativeRemoveListener(window, 'pointerup', finish);
        nativeRemoveListener(window, 'pointercancel', finish);

        this.setEdgeDockGuide(null);
        if (!didDrag) return;

        if (this.dragRafId !== null) {
          cancelAnimationFrame(this.dragRafId);
          this.dragRafId = null;
        }
        try {
          if (handleEl.hasPointerCapture?.(ev.pointerId)) {
            handleEl.releasePointerCapture(ev.pointerId);
          }
        } catch {
          // ignore
        }

        const fromRect = wrap.getBoundingClientRect();
        this.setDragTransform(null, null, wrap);
        wrap.classList.remove('dragging');
        this.isDragging = false;
        this.topLayer.setPaused(false);
        this.splitOverlayWatcher.setPaused(false);
        this.lastManualMoveAt = Date.now();

        if (opts.isCompact) {
          this.suppressNextCompactClick = true;
          window.setTimeout(() => {
            this.suppressNextCompactClick = false;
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
          if (snapped.y <= FLOATING_MARGIN) {
            this.mobileDock = 'top';
            this.mobileCompactY = null;
          } else if (snapped.y >= maxY) {
            this.mobileDock = 'bottom';
            this.mobileCompactY = null;
          } else {
            this.mobileDock = snapped.y + size.height / 2 < viewport.height / 2 ? 'top' : 'bottom';
            this.mobileCompactY = snapped.y;
          }
          sessionStorage.setItem(MOBILE_DOCK_STORAGE_KEY, this.mobileDock);
          this.pendingRenderAfterDrag = false;
          this.render();
          return;
        }

        if (opts.isEdgeTab) {
          const edge = this.edgeTab?.edge ?? 'right';
          const pulledOut =
            (edge === 'left' && lastRawDx > 56) || (edge === 'right' && lastRawDx < -56);
          if (pulledOut) {
            this.displayMode = 'card';
            this.dockCorner = edge === 'left' ? 'top-left' : 'top-right';
            this.dragPos = null;
            this.persistedNormPos = null;
            sessionStorage.setItem(DOCK_STORAGE_KEY, this.dockCorner);
            sessionStorage.removeItem(POS_STORAGE_KEY);
            this.pendingRenderAfterDrag = false;
            this.render();
            this.animateMorphFromCapture({
              left: fromRect.left,
              top: fromRect.top,
              right: fromRect.right,
              bottom: fromRect.bottom,
              width: fromRect.width,
              height: fromRect.height,
            });
            return;
          }

          const minY = FLOATING_MARGIN;
          const maxY = Math.max(minY, viewport.height - size.height - FLOATING_MARGIN);
          const ry = maxY > minY ? Math.min(1, Math.max(0, (latestTarget.y - minY) / (maxY - minY))) : 0.45;
          this.edgeTab = { edge, ry };
          sessionStorage.setItem(EDGE_TAB_STORAGE_KEY, JSON.stringify(this.edgeTab));
          this.pendingRenderAfterDrag = false;
          this.render();
          return;
        }

        const edgeIntent = detectEdgePeekIntent(lastRawX, vx, size, viewport);
        if (edgeIntent) {
          const minY = FLOATING_MARGIN;
          const maxY = Math.max(minY, viewport.height - 120 - FLOATING_MARGIN);
          const ry = maxY > minY ? Math.min(1, Math.max(0, (latestTarget.y - minY) / (maxY - minY))) : 0.45;
          this.edgeTab = { edge: edgeIntent, ry };
          sessionStorage.setItem(EDGE_TAB_STORAGE_KEY, JSON.stringify(this.edgeTab));
          this.displayMode = 'edge-tab';
          this.pendingRenderAfterDrag = false;
          this.render();
          this.animateMorphFromCapture({
            left: fromRect.left,
            top: fromRect.top,
            right: fromRect.right,
            bottom: fromRect.bottom,
            width: fromRect.width,
            height: fromRect.height,
          });
          return;
        }

        const projected: FloatingPoint = {
          x: latestTarget.x + projectMomentum(vx),
          y: latestTarget.y + projectMomentum(vy),
        };
        const snapped = snapFloatingPointToEdges(projected, size, viewport);
        const didSnap = snapped.x !== latestTarget.x || snapped.y !== latestTarget.y;
        if (this.autoFloatActive) {
          this.autoFloatPos = snapped;
          wrap.classList.add('dragged');
          this.applyDynamicStyles(this.getProgressPct(), this.autoFloatPos, null, null);
          if (!this.dynamicSheet) {
            wrap.style.left = `${this.autoFloatPos.x}px`;
            wrap.style.top = `${this.autoFloatPos.y}px`;
            wrap.style.right = 'auto';
            wrap.style.bottom = 'auto';
          }
        } else {
          this.dragPos = snapped;
          wrap.classList.add('dragged');
          this.applyDynamicStyles(this.getProgressPct(), this.dragPos, null, null);
          if (!this.dynamicSheet) {
            wrap.style.left = `${this.dragPos.x}px`;
            wrap.style.top = `${this.dragPos.y}px`;
            wrap.style.right = 'auto';
            wrap.style.bottom = 'auto';
          }
          this.persistDesktopPosition(this.dragPos, size);
        }
        this.adaptiveTheme.refresh(this.getWrapRectBox());
        if (didSnap) {
          this.triggerSnapAnimation(wrap, latestTarget, snapped);
        }
        if (this.pendingAutoReturn && this.autoFloatActive) {
          this.flushPendingAutoReturn();
          return;
        }
        if (this.pendingRenderAfterDrag) {
          this.pendingRenderAfterDrag = false;
          this.render();
        }
      };

      nativeAddListener(window, 'pointermove', onMove as EventListener);
      nativeAddListener(window, 'pointerup', finish);
      nativeAddListener(window, 'pointercancel', finish);
    });
  }

  private escapeHtml(str: string): string {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
}
