import {
  normalizeGuardrailConfig,
  normalizeRouteUrl,
  parseCopyableTokens,
  type HintSource,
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
  onSubmitPostModal: (seqScore: number | null, feedbackText: string | null) => void;
}

const DOCK_STORAGE_KEY = '__utest_dock_corner';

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
  private dockCorner: 'bottom-right' | 'bottom-left' = 'bottom-right';
  private minimized = false;
  private hintOpen = false;
  private hintIsAuto = false;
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
  private selectedSeq: number | null = null;
  private dragOffset: { x: number; y: number } | null = null;
  private previewCpOpen = false;
  private dynamicSheet: CSSStyleSheet | null = null;
  private boundMobileOutsideTap: ((e: PointerEvent) => void) | null = null;
  private boundMobileInputFocus: ((e: FocusEvent) => void) | null = null;

  constructor(
    isPreview: boolean,
    demoAccount: RunnerDemoAccount,
    callbacks: MissionBarCallbacks,
  ) {
    this.isPreview = isPreview;
    this.demoAccount = demoAccount;
    this.callbacks = callbacks;

    const savedCorner = sessionStorage.getItem(DOCK_STORAGE_KEY);
    if (savedCorner === 'bottom-left' || savedCorner === 'bottom-right') {
      this.dockCorner = savedCorner;
    }

    this.host = document.createElement('div');
    this.host.id = 'utest-root';
    this.shadow = this.host.attachShadow({ mode: 'open' });
    this.injectStyles();
    this.spotlight = new SpotlightOverlay(this.shadow);
    this.topLayer = new TopLayerHostManager(this.host);
    this.topLayer.mount();

    this.boundMobileOutsideTap = (ev: PointerEvent) => {
      if (window.innerWidth >= 640) return;
      if (this.minimized || this.modalVisible || this.briefingPending || this.singlePreviewDone) {
        return;
      }
      const path = ev.composedPath?.() ?? [];
      if (path.some((n) => n instanceof Element && n.id === 'utest-root')) {
        return;
      }
      this.minimized = true;
      this.render();
    };
    nativeAddListener(window, 'pointerdown', this.boundMobileOutsideTap as EventListener, {
      capture: true,
      passive: true,
    });

    this.boundMobileInputFocus = (ev: FocusEvent) => {
      if (window.innerWidth >= 640) return;
      if (this.minimized || this.modalVisible || this.briefingPending || this.singlePreviewDone) {
        return;
      }
      const path = ev.composedPath?.() ?? [];
      if (path.some((n) => n instanceof Element && n.id === 'utest-root')) {
        return;
      }
      const target = ev.target as Element | null;
      if (!target) return;
      const isEditable =
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        (target as HTMLElement).isContentEditable ||
        (target instanceof HTMLInputElement &&
          !['button', 'submit', 'reset', 'checkbox', 'radio', 'hidden'].includes(target.type));
      if (isEditable) {
        this.minimized = true;
        this.render();
      }
    };
    nativeAddListener(window, 'focusin', this.boundMobileInputFocus as EventListener, {
      capture: true,
      passive: true,
    });
  }

  private injectStyles() {
    const css = `
      * { box-sizing: border-box; font-family: Inter, system-ui, -apple-system, sans-serif; }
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
        bottom: 20px;
        width: 350px;
        z-index: 2147483647;
        color: #18181B;
        pointer-events: auto;
      }
      .wrap.right { right: 20px; left: auto; }
      .wrap.left { left: 20px; right: auto; }
      .wrap.minimized { width: auto; }

      .spotlight-box {
        position: fixed;
        border: 2px solid #F59E0B;
        border-radius: 8px;
        pointer-events: none;
        z-index: 2147483646;
        box-shadow: 0 0 0 4px rgba(245, 158, 11, 0.22);
        animation: utest-pulse 1.3s ease-in-out infinite;
      }
      .spotlight-box.is-hidden { display: none; }
      .spotlight-label {
        position: absolute;
        top: -24px;
        left: 0;
        background: #18181B;
        color: #FFFFFF;
        font-size: 11px;
        font-weight: 600;
        padding: 2px 8px;
        border-radius: 5px;
        white-space: nowrap;
      }
      @keyframes utest-pulse {
        0%, 100% { box-shadow: 0 0 0 4px rgba(245, 158, 11, 0.22); }
        50% { box-shadow: 0 0 0 8px rgba(245, 158, 11, 0.08); }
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
      .toast.warning {
        background: #FFFBEB;
        color: #92400E;
        border-color: #FDE68A;
      }

      .card {
        background: #FFFFFF;
        border: 1px solid #E4E4E7;
        border-radius: 12px;
        box-shadow: 0 8px 24px rgba(0,0,0,0.08);
        overflow: hidden;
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
        user-select: none;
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
        white-space: pre-line;
      }

      .body { padding: 12px; }
      .instruction {
        font-size: 13.5px;
        line-height: 1.45;
        font-weight: 500;
        color: #18181B;
        margin: 0;
      }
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

      .pill {
        background: #18181B;
        color: #FFFFFF;
        border: none;
        border-radius: 999px;
        padding: 8px 14px;
        font-size: 12px;
        font-weight: 500;
        cursor: pointer;
        box-shadow: 0 8px 24px rgba(0,0,0,0.12);
        max-width: 100%;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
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
      .modal-actions { margin-top: 14px; display: flex; justify-content: flex-end; }
      .footer-left { display: flex; gap: 6px; align-items: center; }

      @media (max-width: 639px) {
        .wrap, .wrap.left, .wrap.right {
          left: 0 !important;
          right: 0 !important;
          bottom: 0 !important;
          top: auto !important;
          width: 100% !important;
        }
        .card {
          border-radius: 16px 16px 0 0;
          border-bottom: none;
        }
        .dock-toggle { display: none !important; }
        .wrap.minimized .pill {
          width: 100%;
          border-radius: 12px 12px 0 0;
          text-align: left;
          padding: 10px 14px;
        }
      }
    `;
    if ('adoptedStyleSheets' in this.shadow && typeof CSSStyleSheet !== 'undefined') {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(css);
      this.dynamicSheet = new CSSStyleSheet();
      this.shadow.adoptedStyleSheets = [sheet, this.dynamicSheet];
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
    this.hintOpen = Boolean(opts?.hintOpen);
    this.hintIsAuto = Boolean(opts?.hintIsAuto);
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
    this.spotlight.hide();
    this.render();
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

  triggerSpotlight(targetValue: string, mode: 'selector' | 'text'): boolean {
    const found = this.spotlight.show(targetValue, mode);
    this.spotlightError = found ? '' : 'Elemen belum tampil di halaman ini';
    this.render();
    return found;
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
    this.successFeedbackVisible = false;
    this.modalVisible = false;
    this.singlePreviewDone = true;
    this.minimized = false;
    this.render();
  }

  private applyDynamicStyles(progressPct: number, dragOffset: { x: number; y: number } | null) {
    if (!this.dynamicSheet) return;
    const dragRule =
      dragOffset && window.innerWidth >= 640
        ? `.wrap.dragged { left: ${dragOffset.x}px; top: ${dragOffset.y}px; right: auto; bottom: auto; }`
        : '';
    this.dynamicSheet.replaceSync(`.progress-fill { width: ${progressPct}%; } ${dragRule}`);
  }

  destroy() {
    this.spotlight.hide();
    if (this.boundMobileOutsideTap) {
      nativeRemoveListener(window, 'pointerdown', this.boundMobileOutsideTap as EventListener, true);
      this.boundMobileOutsideTap = null;
    }
    if (this.boundMobileInputFocus) {
      nativeRemoveListener(window, 'focusin', this.boundMobileInputFocus as EventListener, true);
      this.boundMobileInputFocus = null;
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

  private renderRichText(text: string, prefix: string): string {
    const tokens = parseCopyableTokens(text);
    return tokens
      .map((tok, i) => {
        if (tok.type === 'text') return this.escapeHtml(tok.value);
        const key = `${prefix}-${i}`;
        const isCopied = this.copiedKey === key;
        const safeVal = this.escapeHtml(tok.value);
        return `<button type="button" class="copy-chip ${isCopied ? 'copied' : ''}" data-copy-val="${safeVal}" data-copy-key="${key}">${
          isCopied ? `${ICONS.check} Tersalin` : `${safeVal} ${ICONS.copy}`
        }</button>`;
      })
      .join('');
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
        this.callbacks.onSubmitPostModal(this.selectedSeq, text || null);
      });
      return;
    }

    const wrap = document.createElement('div');
    const isDragged = Boolean(this.dragOffset && window.innerWidth >= 640);
    wrap.className = `wrap ${this.dockCorner === 'bottom-left' ? 'left' : 'right'} ${
      this.minimized ? 'minimized' : ''
    } ${isDragged ? 'dragged' : ''}`;
    if (isDragged && !this.dynamicSheet && this.dragOffset) {
      wrap.style.left = `${this.dragOffset.x}px`;
      wrap.style.top = `${this.dragOffset.y}px`;
      wrap.style.right = 'auto';
      wrap.style.bottom = 'auto';
    }

    if (this.minimized) {
      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = 'pill';
      const isMobile = window.innerWidth < 640;
      const shortInstr = this.mission.instruction.replace(/`/g, '').slice(0, 42);
      pill.innerHTML = isMobile
        ? `<span>Task ${this.mission.orderIndex}/${this.totalMissions} • ${this.escapeHtml(shortInstr)}</span> ${ICONS.chevronUp}`
        : `Task ${this.mission.orderIndex}/${this.totalMissions} • Buka`;
      pill.addEventListener('click', () => {
        this.minimized = false;
        this.render();
      });
      wrap.appendChild(pill);
      this.shadow.appendChild(wrap);
      return;
    }

    if (this.toastMessage) {
      const toastEl = document.createElement('div');
      toastEl.className = `toast ${this.toastVariant === 'warning' ? 'warning' : ''}`;
      toastEl.innerHTML = `${ICONS.alertTriangle} <span>${this.escapeHtml(this.toastMessage)}</span>`;
      wrap.appendChild(toastEl);
    }

    const card = document.createElement('div');
    card.className = `card ${this.shakeActive ? 'shake' : ''}`;

    if (this.successFeedbackVisible) {
      card.innerHTML = `<div class="success-flash">${ICONS.check} Task Selesai!</div>`;
      wrap.appendChild(card);
      this.shadow.appendChild(wrap);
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

    const m = this.mission;
    const cfg = normalizeGuardrailConfig(m.guardrailConfig);
    const hasCtx = m.contextText.trim().length > 0;
    const ctxOpen = hasCtx ? this.getContextOpen(m.id) : false;
    const hasHint = m.hintText.trim().length > 0 || this.hintOpen || cfg.visualHintEnabled;
    const showResetBtn =
      Boolean(m.startUrl.trim()) &&
      normalizeRouteUrl(window.location.pathname + window.location.hash) !==
        normalizeRouteUrl(m.startUrl);

    const completedCheckpoints = cfg.checkpoints.filter((cp) =>
      this.completedCheckpointIds.has(cp.id),
    );
    const canVisualHint =
      cfg.visualHintEnabled &&
      Boolean(
        cfg.visualHintSelector.trim() ||
          ((m.successType === 'element_click' ||
            m.successType === 'element_visible' ||
            m.successType === 'click_text' ||
            m.successType === 'text_visible') &&
            m.successValue.trim()),
      );

    const progressPct = Math.min(
      100,
      Math.max(0, Math.round((m.orderIndex / Math.max(1, this.totalMissions)) * 100)),
    );
    this.applyDynamicStyles(progressPct, this.dragOffset);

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
      <div class="header" id="utest-drag-handle">
        <div class="header-left">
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
          <button type="button" class="icon-btn dock-toggle" id="utest-dock-btn" title="Pindah sudut" aria-label="Pindah sudut">${
            this.dockCorner === 'bottom-right' ? ICONS.arrowDownLeft : ICONS.arrowDownRight
          }</button>
          <button type="button" class="icon-btn" id="utest-min-btn" title="Kecilkan" aria-label="Kecilkan panel">${ICONS.minus}</button>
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
        <p class="instruction">${this.renderRichText(m.instruction, 'instr')}</p>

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
                  ? `<div class="hint-spot-row"><button type="button" class="btn-spot" id="utest-spot-btn">${ICONS.crosshair} Tunjukkan Lokasi</button>${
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

    wrap.appendChild(card);
    this.shadow.appendChild(wrap);

    card.querySelector('#utest-exit-preview')?.addEventListener('click', () => {
      this.callbacks.onExitPreview();
    });

    card.querySelector('#utest-min-btn')?.addEventListener('click', () => {
      this.minimized = true;
      this.render();
    });

    card.querySelector('#utest-dock-btn')?.addEventListener('click', () => {
      this.dockCorner = this.dockCorner === 'bottom-right' ? 'bottom-left' : 'bottom-right';
      this.dragOffset = null;
      sessionStorage.setItem(DOCK_STORAGE_KEY, this.dockCorner);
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
      } else {
        this.hintOpen = false;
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

    // Pointer Events drag on header
    const dragHandle = card.querySelector<HTMLElement>('#utest-drag-handle');
    if (dragHandle) {
      dragHandle.addEventListener('pointerdown', (ev) => {
        if ((ev.target as HTMLElement).closest('button')) return;
        if (window.innerWidth < 640) return;
        const rect = wrap.getBoundingClientRect();
        const startX = ev.clientX - rect.left;
        const startY = ev.clientY - rect.top;
        this.topLayer.setPaused(true);

        const onMove = (moveEv: PointerEvent) => {
          this.dragOffset = {
            x: Math.max(8, Math.min(window.innerWidth - rect.width - 8, moveEv.clientX - startX)),
            y: Math.max(8, Math.min(window.innerHeight - rect.height - 8, moveEv.clientY - startY)),
          };
          wrap.classList.add('dragged');
          if (this.dynamicSheet) {
            this.applyDynamicStyles(progressPct, this.dragOffset);
          } else {
            wrap.style.left = `${this.dragOffset.x}px`;
            wrap.style.top = `${this.dragOffset.y}px`;
            wrap.style.right = 'auto';
            wrap.style.bottom = 'auto';
          }
        };

        const onUp = () => {
          this.topLayer.setPaused(false);
          nativeRemoveListener(window, 'pointermove', onMove as EventListener);
          nativeRemoveListener(window, 'pointerup', onUp);
          nativeRemoveListener(window, 'pointercancel', onUp);
        };

        nativeAddListener(window, 'pointermove', onMove as EventListener);
        nativeAddListener(window, 'pointerup', onUp);
        nativeAddListener(window, 'pointercancel', onUp);
      });
    }
  }

  private escapeHtml(str: string): string {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
}
