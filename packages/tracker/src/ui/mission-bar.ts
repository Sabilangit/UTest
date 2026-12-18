import {
  DEFAULT_POST_TASK_FEEDBACK_TAGS,
  FLOATING_CORNER_MARGIN,
  FLOATING_DRAG_THRESHOLD_PX,
  FLOATING_MARGIN,
  clampFloatingPoint,
  formatCompactInstruction,
  fromNormalizedPosition,
  getNextDockCorner,
  normalizeGuardrailConfig,
  normalizeRouteUrl,
  parseDockCorner,
  parseMobileDockEdge,
  parsePersistedPosition,
  parseRichInstruction,
  reanchorOnResize,
  snapFloatingPointToEdges,
  toNormalizedPosition,
  type DockCorner,
  type FloatingPoint,
  type FloatingRect,
  type HintSource,
  type MissionGuardrailConfig,
  type MobileDockEdge,
  type PersistedFloatingPosition,
  type RichInlineToken,
} from '@utest/shared';
import { nativeAddListener, nativeRemoveListener } from '../modules/native-dom.js';
import type { RunnerDemoAccount, RunnerMission } from '../modules/types.js';
import { ICONS } from './icons.js';
import { SpotlightOverlay } from './spotlight.js';
import { TopLayerHostManager } from './top-layer.js';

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
  onSubmitPostModal: (
    seqScore: number | null,
    feedbackText: string | null,
    feedbackTags: string[],
  ) => void;
}

const DOCK_STORAGE_KEY = '__utest_dock_corner';
const POS_STORAGE_KEY = '__utest_panel_pos';
const MOBILE_DOCK_STORAGE_KEY = '__utest_mobile_dock';
const COACHMARK_STORAGE_KEY = '__utest_coachmark_seen';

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
  private mobileDock: MobileDockEdge = 'top';
  private mobileCompactY: number | null = null;
  private minimized = false;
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

  constructor(
    isPreview: boolean,
    demoAccount: RunnerDemoAccount,
    callbacks: MissionBarCallbacks,
  ) {
    this.isPreview = isPreview;
    this.demoAccount = demoAccount;
    this.callbacks = callbacks;

    this.dockCorner = parseDockCorner(sessionStorage.getItem(DOCK_STORAGE_KEY));
    this.mobileDock = parseMobileDockEdge(sessionStorage.getItem(MOBILE_DOCK_STORAGE_KEY));
    this.persistedNormPos = parsePersistedPosition(sessionStorage.getItem(POS_STORAGE_KEY));

    this.host = document.createElement('div');
    this.host.id = 'utest-root';
    this.shadow = this.host.attachShadow({ mode: 'open' });
    this.injectStyles();
    this.spotlight = new SpotlightOverlay(this.shadow);
    this.topLayer = new TopLayerHostManager(this.host);
    this.topLayer.mount();

    this.boundWindowResize = () => {
      const isMobile = window.innerWidth < 640;
      if (isMobile !== this.lastIsMobile) {
        this.lastIsMobile = isMobile;
        this.render();
        return;
      }
      const wrap = this.shadow.querySelector<HTMLElement>('.wrap');
      if (!wrap || this.isDragging) return;
      const rect = wrap.getBoundingClientRect();
      const viewport = { width: window.innerWidth, height: window.innerHeight };

      if (!isMobile) {
        if (this.persistedNormPos) {
          this.dragPos = fromNormalizedPosition(
            this.persistedNormPos,
            { width: rect.width, height: rect.height },
            viewport,
          );
          wrap.classList.add('dragged');
          this.applyDynamicStyles(this.getProgressPct(), this.dragPos, null);
        } else if (this.dragPos) {
          this.dragPos = clampFloatingPoint(
            this.dragPos,
            { width: rect.width, height: rect.height },
            viewport,
          );
          this.applyDynamicStyles(this.getProgressPct(), this.dragPos, null);
        }
      } else if (this.minimized && this.mobileCompactY !== null) {
        const clamped = clampFloatingPoint(
          { x: FLOATING_MARGIN, y: this.mobileCompactY },
          { width: rect.width, height: rect.height },
          viewport,
        );
        this.mobileCompactY = clamped.y;
        this.applyDynamicStyles(this.getProgressPct(), null, this.mobileCompactY);
      }
    };
    nativeAddListener(window, 'resize', this.boundWindowResize);
  }

  private injectStyles() {
    const css = `
      * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", system-ui, sans-serif; }
      button {
        transition: background-color 120ms ease, border-color 120ms ease, transform 100ms ease;
      }
      button:not(:disabled):active { transform: scale(0.97); }
      button:focus-visible, textarea:focus-visible {
        outline: 2px solid #18181B;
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
        position: fixed;
        width: 350px;
        z-index: 2147483647;
        color: #18181B;
        pointer-events: auto;
      }
      .wrap.bottom-right { right: ${FLOATING_CORNER_MARGIN}px; bottom: ${FLOATING_CORNER_MARGIN}px; left: auto; top: auto; }
      .wrap.bottom-left { left: ${FLOATING_CORNER_MARGIN}px; bottom: ${FLOATING_CORNER_MARGIN}px; right: auto; top: auto; }
      .wrap.top-left { left: ${FLOATING_CORNER_MARGIN}px; top: ${FLOATING_CORNER_MARGIN}px; right: auto; bottom: auto; }
      .wrap.top-right { right: ${FLOATING_CORNER_MARGIN}px; top: ${FLOATING_CORNER_MARGIN}px; left: auto; bottom: auto; }
      .wrap.minimized { width: auto; max-width: min(410px, calc(100vw - 24px)); }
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
        box-shadow: 0 14px 32px rgba(0,0,0,0.16);
        border-color: #A1A1AA;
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
        background: rgba(255, 255, 255, 0.94);
        backdrop-filter: blur(18px) saturate(160%);
        -webkit-backdrop-filter: blur(18px) saturate(160%);
        border: 1px solid rgba(60, 60, 67, 0.14);
        border-radius: 20px;
        box-shadow: 0 16px 40px rgba(0, 0, 0, 0.12), 0 2px 6px rgba(0, 0, 0, 0.05);
        overflow: hidden;
      }
      @media (prefers-reduced-transparency: reduce) {
        .card {
          background: #FFFFFF;
          backdrop-filter: none;
          -webkit-backdrop-filter: none;
        }
      }
      .progress-track {
        height: 3px;
        width: 100%;
        background: #F4F4F5;
      }
      .progress-fill {
        height: 100%;
        background: #18181B;
        transition: width 200ms ease;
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
        border-bottom: 1px solid #E4E4E7;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        cursor: grab;
        touch-action: none;
        user-select: none;
      }
      .wrap.dragging .header,
      .wrap.dragging .compact-bar {
        cursor: grabbing;
      }
      .drag-grip {
        display: inline-flex;
        align-items: center;
        color: #A1A1AA;
        flex-shrink: 0;
        transition: color 120ms ease;
      }
      .header:hover .drag-grip,
      .compact-bar:hover .drag-grip {
        color: #52525B;
      }
      .header-left { display: flex; align-items: center; gap: 6px; min-width: 0; }
      .badge {
        background: #F4F4F5;
        color: #3F3F46;
        font-size: 11px;
        font-weight: 600;
        padding: 2px 7px;
        border-radius: 5px;
        font-variant-numeric: tabular-nums;
        flex-shrink: 0;
      }
      .title {
        font-size: 12.5px;
        font-weight: 600;
        color: #18181B;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .header-actions { display: flex; align-items: center; gap: 4px; flex-shrink: 0; }
      .icon-btn {
        background: #FFFFFF;
        border: 1px solid #E4E4E7;
        border-radius: 6px;
        padding: 3px 6px;
        font-size: 11.5px;
        color: #52525B;
        cursor: pointer;
      }
      .icon-btn:hover { background: #F4F4F5; color: #18181B; }

      .ctx-box {
        background: #F8FAFC;
        border-bottom: 1px solid #E4E4E7;
        border-left: 3px solid #D4D4D8;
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
        color: #52525B;
      }
      .ctx-toggle {
        background: none;
        border: none;
        font-size: 11px;
        color: #52525B;
        cursor: pointer;
        padding: 0;
      }
      .ctx-toggle:hover { color: #18181B; }
      .ctx-body {
        margin-top: 4px;
        font-size: 12px;
        line-height: 1.45;
        color: #52525B;
      }

      .body { padding: 12px; }
      .instruction {
        font-size: 13.5px;
        line-height: 1.45;
        font-weight: 500;
        color: #18181B;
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
      .rich-line strong, .rich-list strong { font-weight: 700; color: #18181B; }
      .copy-chip {
        display: inline-flex;
        align-items: center;
        gap: 3px;
        background: #F4F4F5;
        border: 1px solid #D4D4D8;
        border-radius: 5px;
        padding: 1px 6px;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 11.5px;
        color: #18181B;
        cursor: pointer;
        vertical-align: baseline;
      }
      .copy-chip:hover { background: #E4E4E7; }
      .copy-chip.copied {
        background: #ECFDF5;
        border-color: #A7F3D0;
        color: #047857;
      }

      .checkpoints {
        margin-top: 8px;
        padding: 6px 8px;
        background: #FAFAFA;
        border: 1px solid #E4E4E7;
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
        color: #52525B;
      }
      .cp-item.done { color: #047857; text-decoration: line-through; }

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
        background: #18181B;
        color: #FFFFFF;
        border: none;
        border-radius: 6px;
        padding: 6px 12px;
        font-size: 12px;
        font-weight: 500;
        cursor: pointer;
      }
      .btn-secondary {
        background: #FFFFFF;
        color: #3F3F46;
        border: 1px solid #E4E4E7;
        border-radius: 6px;
        padding: 5px 10px;
        font-size: 12px;
        font-weight: 500;
        cursor: pointer;
      }
      .btn-link {
        background: none;
        border: none;
        color: #52525B;
        font-size: 12px;
        cursor: pointer;
        padding: 4px;
      }
      .btn-link:hover { color: #18181B; }
      .btn-link.danger { color: #BE123C; font-weight: 500; }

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
        background: #FFFFFF;
        color: #18181B;
        border: 1px solid #D4D4D8;
        border-radius: 999px;
        padding: 5px 7px 5px 9px;
        box-shadow: 0 8px 24px rgba(0,0,0,0.12);
        display: flex;
        align-items: center;
        gap: 6px;
        min-height: 40px;
        max-width: 100%;
        cursor: grab;
        touch-action: none;
        user-select: none;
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
        background: #18181B;
        color: #FFFFFF;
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
        color: #18181B;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        min-width: 0;
        flex: 1;
      }
      .compact-actions {
        display: flex;
        align-items: center;
        gap: 4px;
        flex-shrink: 0;
      }
      .compact-icon-btn {
        background: #FFFFFF;
        border: 1px solid #E4E4E7;
        border-radius: 999px;
        width: 28px;
        height: 28px;
        padding: 0;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        color: #52525B;
        cursor: pointer;
      }
      .compact-icon-btn:hover { background: #F4F4F5; color: #18181B; }
      .compact-icon-btn.hint-active {
        background: #FEFCE8;
        border-color: #FDE047;
        color: #92400E;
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
        border: 1px solid #E4E4E7;
        border-radius: 12px;
        width: 100%;
        max-width: 400px;
        padding: 20px;
        box-shadow: 0 12px 32px rgba(0,0,0,0.14);
      }
      .seq-grid {
        display: grid;
        grid-template-columns: repeat(7, 1fr);
        gap: 6px;
        margin: 10px 0 4px;
      }
      .seq-btn {
        height: 40px;
        border: 1px solid #E4E4E7;
        border-radius: 6px;
        background: #FFFFFF;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
      }
      .seq-btn.selected {
        background: #18181B;
        color: #FFFFFF;
        border-color: #18181B;
      }
      .seq-labels {
        display: flex;
        justify-content: space-between;
        font-size: 11px;
        color: #71717A;
        margin-bottom: 12px;
      }
      .textarea {
        width: 100%;
        border: 1px solid #E4E4E7;
        border-radius: 8px;
        padding: 8px 10px;
        font-size: 13px;
        resize: vertical;
        margin-top: 6px;
      }
      .modal-title { font-size: 15px; font-weight: 600; margin-bottom: 4px; }
      .modal-prompt { font-size: 13px; color: #3F3F46; margin-top: 10px; }
      .modal-prompt-text { font-size: 13px; color: #3F3F46; margin-top: 8px; }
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
        border: 1px solid #E4E4E7;
        background: #FAFAFA;
        color: #3F3F46;
        font-size: 11px;
        font-weight: 500;
        cursor: pointer;
        transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease;
      }
      .feedback-chip:hover {
        background: #F4F4F5;
        border-color: #D4D4D8;
      }
      .feedback-chip.selected {
        background: #18181B;
        color: #FFFFFF;
        border-color: #18181B;
      }
      .modal-actions { margin-top: 14px; display: flex; justify-content: flex-end; }
      .footer-left { display: flex; gap: 6px; align-items: center; }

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
        .wrap.mobile-bottom {
          bottom: 0 !important;
          top: auto !important;
        }
        .wrap.mobile-top {
          top: 0 !important;
          bottom: auto !important;
        }
        .wrap.mobile-bottom .card {
          border-radius: 16px 16px 0 0;
          border-bottom: none;
          padding-bottom: env(safe-area-inset-bottom, 0px);
        }
        .wrap.mobile-top .card {
          border-radius: 0 0 16px 16px;
          border-top: none;
          padding-top: env(safe-area-inset-top, 0px);
          box-shadow: 0 6px 20px rgba(0,0,0,0.10);
        }
        .card {
          max-height: 40dvh;
          overflow-y: auto;
          overscroll-behavior: contain;
        }
        .header { padding: 7px 10px; }
        .ctx-box { padding: 6px 10px; }
        .body { padding: 8px 10px; }
        .footer { margin-top: 8px; }
        .dock-toggle { display: none !important; }
        .wrap.minimized {
          left: 12px !important;
          right: 12px !important;
          width: calc(100vw - 24px) !important;
          max-width: none !important;
        }
        .wrap.minimized.mobile-bottom {
          bottom: calc(12px + env(safe-area-inset-bottom, 0px)) !important;
          top: auto !important;
        }
        .wrap.minimized.mobile-top {
          top: calc(12px + env(safe-area-inset-top, 0px)) !important;
          bottom: auto !important;
        }
        .wrap.minimized .compact-bar {
          width: 100%;
          max-width: none;
        }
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
    this.minimized = false;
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
    this.spotlight.hide();
    if (!this.minimized && !sessionStorage.getItem(COACHMARK_STORAGE_KEY)) {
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
    this.idleOfferVisible = true;
    this.minimized = false;
    this.render();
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
    this.toastMessage = message;
    this.toastVariant = variant;
    this.minimized = false;
    this.render();
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toastMessage = '';
      this.render();
    }, 3000);
  }

  openHint(isAuto: boolean) {
    this.minimized = false;
    this.hintOpen = true;
    this.hintIsAuto = isAuto;
    this.idleOfferVisible = false;
    this.spotlightError = '';
    this.render();
    this.tryAutoSpotlight();
  }

  showOffPath(visible: boolean, shake = false) {
    this.offPathVisible = visible;
    if (visible) this.minimized = false;
    if (shake) {
      this.shakeActive = true;
      setTimeout(() => {
        this.shakeActive = false;
        this.render();
      }, 400);
    }
    this.render();
  }

  showSuccessFeedback() {
    this.spotlight.hide();
    this.spotlightTriggered = false;
    this.successFeedbackVisible = true;
    this.minimized = false;
    this.render();
  }

  showPostMissionModal() {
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
    this.minimized = false;
    this.render();
  }

  private getProgressPct(): number {
    if (!this.mission) return 0;
    return Math.min(
      100,
      Math.max(0, Math.round((this.mission.orderIndex / Math.max(1, this.totalMissions)) * 100)),
    );
  }

  private applyDynamicStyles(
    progressPct: number,
    dragPos: FloatingPoint | null,
    mobileCompactY: number | null,
  ) {
    if (!this.dynamicSheet) return;
    const rules: string[] = [`.progress-fill { width: ${progressPct}%; }`];
    if (dragPos) {
      rules.push(
        `@media (min-width: 640px) { .wrap.dragged { left: ${dragPos.x}px; top: ${dragPos.y}px; right: auto; bottom: auto; } }`,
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
      if (this.minimized && this.mobileCompactY !== null) {
        return this.mobileCompactY < window.innerHeight / 2;
      }
      return this.mobileDock === 'top';
    }
    if (this.dragPos) {
      const h = this.lastWrapSize?.height ?? 160;
      return this.dragPos.y + h / 2 < window.innerHeight / 2;
    }
    return this.dockCorner === 'top-left' || this.dockCorner === 'top-right';
  }

  destroy() {
    this.spotlight.hide();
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
    this.setDragTransform(null, null);
    if (this.boundWindowResize) {
      nativeRemoveListener(window, 'resize', this.boundWindowResize);
      this.boundWindowResize = null;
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

    const existing = this.shadow.querySelectorAll('.wrap, .modal-backdrop');
    existing.forEach((el) => el.remove());
    this.spotlight.ensureMounted();

    if (!this.mission) return;

    if (this.modalVisible) {
      const backdrop = document.createElement('div');
      backdrop.className = 'modal-backdrop';
      const m = this.mission;
      backdrop.innerHTML = `
        <div class="modal-card">
          <div class="modal-title">Task ${m.orderIndex} Selesai</div>
          ${
            m.postSeqEnabled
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
            m.postTextEnabled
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
              this.modalSubmitting ? 'Menyimpan...' : 'Lanjut'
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
    const isDragged = !isMobile && Boolean(this.dragPos || this.persistedNormPos);
    const mobileCustomClass =
      isMobile && this.minimized && this.mobileCompactY !== null ? 'mobile-compact-custom' : '';
    wrap.className = `wrap ${this.dockCorner} mobile-${this.mobileDock} ${
      this.minimized ? 'minimized' : ''
    } ${isDragged ? 'dragged' : ''} ${mobileCustomClass}`.trim();

    const m = this.mission;
    const cfg = normalizeGuardrailConfig(m.guardrailConfig);
    const hasHint = m.hintText.trim().length > 0 || this.hintOpen || cfg.visualHintEnabled;
    const progressPct = this.getProgressPct();

    const syncWrapPositionAfterMount = (isCompactRender: boolean) => {
      const nextRect = wrap.getBoundingClientRect();
      const nextSize: FloatingRect = { width: nextRect.width, height: nextRect.height };
      const viewport = { width: window.innerWidth, height: window.innerHeight };

      if (!isMobile) {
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
          this.applyDynamicStyles(progressPct, this.dragPos, null);
          if (!this.dynamicSheet) {
            wrap.style.left = `${this.dragPos.x}px`;
            wrap.style.top = `${this.dragPos.y}px`;
            wrap.style.right = 'auto';
            wrap.style.bottom = 'auto';
          }
          this.persistDesktopPosition(this.dragPos, nextSize);
        } else {
          this.applyDynamicStyles(progressPct, null, null);
        }
      } else if (isCompactRender && this.mobileCompactY !== null) {
        const clamped = clampFloatingPoint(
          { x: FLOATING_MARGIN, y: this.mobileCompactY },
          nextSize,
          viewport,
        );
        this.mobileCompactY = clamped.y;
        this.applyDynamicStyles(progressPct, null, this.mobileCompactY);
        if (!this.dynamicSheet) {
          wrap.style.top = `${this.mobileCompactY}px`;
          wrap.style.bottom = 'auto';
        }
      } else {
        this.applyDynamicStyles(progressPct, this.dragPos, null);
      }

      this.lastWrapSize = nextSize;
    };

    if (this.minimized) {
      const compactInstr = formatCompactInstruction(m.instruction) || m.title;
      const nearTop = this.isPanelNearTop();
      const compactBar = document.createElement('div');
      compactBar.className = 'compact-bar';
      compactBar.id = 'utest-compact-bar';
      compactBar.innerHTML = `
        <span class="drag-grip" aria-hidden="true" title="Geser posisi">${ICONS.gripVertical}</span>
        <button type="button" class="compact-open-btn" id="utest-compact-open" title="${this.escapeHtml(compactInstr)}">
          <span class="badge-dark">Task ${m.orderIndex}/${this.totalMissions}</span>
          <span class="compact-instr">${this.escapeHtml(compactInstr)}</span>
        </button>
        <div class="compact-actions">
          ${
            hasHint
              ? `<button type="button" class="compact-icon-btn ${this.hintOpen ? 'hint-active' : ''}" id="utest-compact-hint-btn" title="Petunjuk" aria-label="Buka petunjuk">${ICONS.lightbulb}</button>`
              : ''
          }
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
      syncWrapPositionAfterMount(true);

      compactBar.querySelector('#utest-compact-open')?.addEventListener('click', () => {
        if (this.suppressNextCompactClick) {
          this.suppressNextCompactClick = false;
          return;
        }
        this.minimized = false;
        this.render();
      });

      compactBar.querySelector('#utest-expand-btn')?.addEventListener('click', () => {
        this.minimized = false;
        this.render();
      });

      compactBar.querySelector('#utest-compact-hint-btn')?.addEventListener('click', () => {
        this.minimized = false;
        if (!this.hintOpen) {
          this.hintOpen = true;
          this.hintIsAuto = false;
          this.idleOfferVisible = false;
          this.callbacks.onHintOpened('manual');
        }
        this.render();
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
    card.className = `card ${this.shakeActive ? 'shake' : ''}`;

    if (this.successFeedbackVisible) {
      card.innerHTML = `<div class="success-flash">${ICONS.check} Task Selesai!</div>`;
      wrap.appendChild(card);
      this.shadow.appendChild(wrap);
      syncWrapPositionAfterMount(false);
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
      syncWrapPositionAfterMount(false);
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

    const completedCheckpoints = cfg.checkpoints.filter((cp) =>
      this.completedCheckpointIds.has(cp.id),
    );
    const canVisualHint = this.canShowVisualHint(m, cfg);

    const nextCorner = getNextDockCorner(this.dockCorner);
    const nextCornerUi = getCornerLabelAndIcon(nextCorner);

    card.innerHTML = `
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
      <div class="header" id="utest-drag-handle" title="Geser panel (klik 2x untuk reset posisi)">
        <div class="header-left">
          <span class="drag-grip" aria-hidden="true">${ICONS.gripVertical}</span>
          <span class="badge">Task ${m.orderIndex}/${this.totalMissions}</span>
          <span class="title">${this.escapeHtml(m.title)}</span>
        </div>
        <div class="header-actions">
          ${
            showResetBtn
              ? `<button type="button" class="icon-btn" id="utest-reset-btn" title="Kembali ke Awal Task" aria-label="Kembali ke Awal Task">${ICONS.rotateCcw}</button>`
              : ''
          }
          ${
            this.demoAccount.enabled
              ? `<button type="button" class="icon-btn" id="utest-demo-btn" title="Akun Demo" aria-label="Akun Demo">${ICONS.key}</button>`
              : ''
          }
          <button type="button" class="icon-btn dock-toggle" id="utest-dock-btn" title="${nextCornerUi.label}" aria-label="${nextCornerUi.label}">${nextCornerUi.icon}</button>
          <button type="button" class="icon-btn mobile-dock-toggle" id="utest-mobile-dock-btn" title="${
            this.mobileDock === 'bottom' ? 'Pindah ke atas' : 'Pindah ke bawah'
          }" aria-label="${
            this.mobileDock === 'bottom' ? 'Pindah ke atas' : 'Pindah ke bawah'
          }">${this.mobileDock === 'bottom' ? ICONS.arrowUp : ICONS.arrowDown}</button>
          <button type="button" class="icon-btn" id="utest-min-btn" title="Ringkaskan" aria-label="Ringkaskan panel">${ICONS.minus}</button>
        </div>
      </div>

      ${
        hasCtx
          ? `
        <div class="ctx-box">
          <div class="ctx-head">
            <span class="ctx-label">Konteks Awal</span>
            <button type="button" class="ctx-toggle" id="utest-ctx-toggle">${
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
          this.briefingPending
            ? `
          <div class="footer">
            <span class="briefing-note">Baca skenario dulu, lalu mulai.</span>
            <button type="button" class="btn-primary" id="utest-start-briefing">Mulai Task</button>
          </div>
        `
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
            this.demoOpen && this.demoAccount.enabled
              ? `
            <div class="demo-box">
              ${this.demoAccount.note ? `<div class="demo-note">${this.escapeHtml(this.demoAccount.note)}</div>` : ''}
              <div class="demo-row"><span>Email</span><button type="button" class="demo-copy ${this.copiedKey === 'demo-email' ? 'copied' : ''}" id="utest-copy-email">${this.copiedKey === 'demo-email' ? `${ICONS.check} Tersalin` : this.escapeHtml(this.demoAccount.email)}</button></div>
              <div class="demo-row"><span>Password</span><button type="button" class="demo-copy ${this.copiedKey === 'demo-pass' ? 'copied' : ''}" id="utest-copy-pass">${this.copiedKey === 'demo-pass' ? `${ICONS.check} Tersalin` : this.escapeHtml(this.demoAccount.password)}</button></div>
              <div class="demo-row demo-row-actions">
                <span class="demo-note">${this.escapeHtml(this.autoFillStatus)}</span>
                <button type="button" class="btn-secondary btn-autofill" id="utest-autofill-btn">Isi Otomatis</button>
              </div>
            </div>
          `
              : ''
          }

          <div class="footer">
            <div class="footer-left">
              ${
                m.successType === 'manual'
                  ? `<button type="button" class="btn-primary" id="utest-done-btn">Selesai</button>`
                  : ''
              }
              ${
                hasHint
                  ? `<button type="button" class="btn-secondary" id="utest-hint-btn">${ICONS.lightbulb} Petunjuk</button>`
                  : ''
              }
            </div>
            <button type="button" class="btn-link ${this.skipConfirm ? 'danger' : ''}" id="utest-skip-btn">
              ${this.skipConfirm ? 'Yakin lewati?' : 'Lewati'}
            </button>
          </div>
        `
        }
      </div>
    `;

    const toastBelow = this.isPanelNearTop();
    const coachmarkEl =
      this.coachmarkVisible && !this.toastMessage && !this.briefingPending
        ? document.createElement('button')
        : null;
    if (coachmarkEl) {
      coachmarkEl.type = 'button';
      coachmarkEl.className = `coachmark-pill ${toastBelow ? 'coachmark-below' : ''}`.trim();
      coachmarkEl.setAttribute('aria-label', 'Tutup tips geser panel');
      coachmarkEl.innerHTML = `<span>Geser atau ringkaskan panel jika menutupi layar</span><span class="coachmark-dismiss" aria-hidden="true">×</span>`;
      coachmarkEl.addEventListener('click', () => this.dismissCoachmark(true));
    }

    if (toastEl && !toastBelow) wrap.appendChild(toastEl);
    if (coachmarkEl && !toastBelow) wrap.appendChild(coachmarkEl);
    wrap.appendChild(card);
    if (toastEl && toastBelow) wrap.appendChild(toastEl);
    if (coachmarkEl && toastBelow) wrap.appendChild(coachmarkEl);
    this.shadow.appendChild(wrap);
    syncWrapPositionAfterMount(false);

    card.querySelector('#utest-exit-preview')?.addEventListener('click', () => {
      this.callbacks.onExitPreview();
    });

    card.querySelector('#utest-min-btn')?.addEventListener('click', () => {
      this.dismissCoachmark(false);
      this.minimized = true;
      this.render();
    });

    card.querySelector('#utest-dock-btn')?.addEventListener('click', () => {
      this.dismissCoachmark(false);
      this.dockCorner = getNextDockCorner(this.dockCorner);
      this.dragPos = null;
      this.persistedNormPos = null;
      sessionStorage.setItem(DOCK_STORAGE_KEY, this.dockCorner);
      sessionStorage.removeItem(POS_STORAGE_KEY);
      this.render();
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
      this.briefingPending = false;
      this.render();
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
    if (dragHandle) {
      dragHandle.addEventListener('dblclick', (ev) => {
        if ((ev.target as HTMLElement).closest('.header-actions button')) return;
        if (window.innerWidth < 640) return;
        this.dockCorner = 'bottom-right';
        this.dragPos = null;
        this.persistedNormPos = null;
        sessionStorage.setItem(DOCK_STORAGE_KEY, this.dockCorner);
        sessionStorage.removeItem(POS_STORAGE_KEY);
        this.render();
      });
      this.attachDragBehavior(dragHandle, wrap, {
        ignoreSelector: '.header-actions button',
        isCompact: false,
      });
    }
  }

  private attachDragBehavior(
    handleEl: HTMLElement,
    wrap: HTMLElement,
    opts: { ignoreSelector: string; isCompact: boolean },
  ) {
    handleEl.addEventListener('pointerdown', (ev) => {
      if (ev.pointerType === 'mouse' && ev.button !== 0) return;
      if ((ev.target as HTMLElement).closest(opts.ignoreSelector)) return;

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

      const onMove = (moveEv: PointerEvent) => {
        const rawDx = moveEv.clientX - downX;
        const rawDy = moveEv.clientY - downY;
        if (!didDrag) {
          if (Math.hypot(rawDx, rawDy) < FLOATING_DRAG_THRESHOLD_PX) return;
          didDrag = true;
          this.dismissCoachmark(false);
          const pill = this.shadow.querySelector('.coachmark-pill');
          pill?.remove();
          this.isDragging = true;
          this.topLayer.setPaused(true);
          wrap.classList.remove('snapping');
          wrap.classList.add('dragging');
          try {
            handleEl.setPointerCapture?.(ev.pointerId);
          } catch {
            // ignore capture rejection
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
          if (this.dragRafId !== null) cancelAnimationFrame(this.dragRafId);
          this.dragRafId = requestAnimationFrame(() => {
            this.dragRafId = null;
            this.setDragTransform(0, dy, wrap);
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

        this.setDragTransform(null, null, wrap);
        wrap.classList.remove('dragging');
        this.isDragging = false;
        this.topLayer.setPaused(false);

        if (opts.isCompact) {
          this.suppressNextCompactClick = true;
          window.setTimeout(() => {
            this.suppressNextCompactClick = false;
          }, 80);
        }

        const viewport = { width: window.innerWidth, height: window.innerHeight };
        if (isMobile) {
          const snapped = snapFloatingPointToEdges(latestTarget, size, viewport);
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

        const snapped = snapFloatingPointToEdges(latestTarget, size, viewport);
        const didSnap = snapped.x !== latestTarget.x || snapped.y !== latestTarget.y;
        this.dragPos = snapped;
        wrap.classList.add('dragged');
        this.applyDynamicStyles(this.getProgressPct(), this.dragPos, null);
        if (!this.dynamicSheet) {
          wrap.style.left = `${this.dragPos.x}px`;
          wrap.style.top = `${this.dragPos.y}px`;
          wrap.style.right = 'auto';
          wrap.style.bottom = 'auto';
        }
        this.persistDesktopPosition(this.dragPos, size);
        if (didSnap) {
          this.triggerSnapAnimation(wrap, latestTarget, snapped);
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
