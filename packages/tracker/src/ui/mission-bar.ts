import type { HintSource } from '@utest/shared';
import type { RunnerDemoAccount, RunnerMission } from '../modules/types.js';

export interface MissionBarCallbacks {
  onHintOpened: (source: HintSource) => void;
  onManualComplete: () => void;
  onGiveUp: () => void;
  onReturnToPath: () => void;
  onExitPreview: () => void;
  onSubmitPostModal: (seqScore: number | null, feedbackText: string | null) => void;
}

const DOCK_STORAGE_KEY = '__utest_dock_corner';

export class MissionBarUI {
  private host: HTMLDivElement;
  private shadow: ShadowRoot;
  private callbacks: MissionBarCallbacks;
  private isPreview: boolean;
  private demoAccount: RunnerDemoAccount;

  private mission: RunnerMission | null = null;
  private totalMissions = 1;
  private dockCorner: 'bottom-right' | 'bottom-left' = 'bottom-right';
  private minimized = false;
  private hintOpen = false;
  private hintIsAuto = false;
  private demoOpen = false;
  private offPathVisible = false;
  private skipConfirm = false;
  private toastMessage = '';
  private toastTimer: number | null = null;
  private shakeActive = false;
  private successFeedbackVisible = false;
  private modalVisible = false;
  private selectedSeq: number | null = null;
  private dragOffset: { x: number; y: number } | null = null;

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
    document.documentElement.appendChild(this.host);
  }

  private injectStyles() {
    const css = `
      * { box-sizing: border-box; font-family: Inter, system-ui, -apple-system, sans-serif; }
      .wrap {
        position: fixed;
        bottom: 20px;
        width: 350px;
        z-index: 2147483647;
        color: #18181B;
      }
      .wrap.right { right: 20px; left: auto; }
      .wrap.left { left: 20px; right: auto; }
      .wrap.minimized { width: auto; }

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
      }

      .card {
        background: #FFFFFF;
        border: 1px solid #E4E4E7;
        border-radius: 12px;
        box-shadow: 0 8px 24px rgba(0,0,0,0.08);
        overflow: hidden;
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

      .offpath {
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

      .demo-box {
        margin-top: 10px;
        background: #FAFAFA;
        border: 1px solid #E4E4E7;
        border-radius: 8px;
        padding: 8px 10px;
        font-size: 11.5px;
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
      .demo-row { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
      .demo-copy {
        background: #FFFFFF;
        border: 1px solid #E4E4E7;
        border-radius: 4px;
        padding: 2px 6px;
        font-family: ui-monospace, monospace;
        font-size: 11px;
        cursor: pointer;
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
        color: #71717A;
        font-size: 12px;
        cursor: pointer;
        padding: 4px;
      }
      .btn-link.danger { color: #BE123C; font-weight: 500; }

      .success-flash {
        background: #ECFDF5;
        color: #059669;
        padding: 22px 16px;
        text-align: center;
        font-size: 14px;
        font-weight: 600;
      }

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
          text-align: center;
        }
      }
    `;
    if ('adoptedStyleSheets' in this.shadow && typeof CSSStyleSheet !== 'undefined') {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(css);
      this.shadow.adoptedStyleSheets = [sheet];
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

  setMission(mission: RunnerMission, totalMissions: number) {
    this.mission = mission;
    this.totalMissions = totalMissions;
    this.hintOpen = false;
    this.hintIsAuto = false;
    this.offPathVisible = false;
    this.skipConfirm = false;
    this.successFeedbackVisible = false;
    this.modalVisible = false;
    this.selectedSeq = null;
    this.render();
  }

  showToast(message: string) {
    if (!message) return;
    this.toastMessage = message;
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
    this.successFeedbackVisible = true;
    this.minimized = false;
    this.render();
  }

  showPostMissionModal() {
    this.successFeedbackVisible = false;
    this.modalVisible = true;
    this.selectedSeq = null;
    this.render();
  }

  destroy() {
    this.host.remove();
  }

  render() {
    const existing = this.shadow.querySelectorAll('.wrap, .modal-backdrop');
    existing.forEach((el) => el.remove());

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
            <div class="modal-prompt">${m.postSeqPrompt}</div>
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
            <div class="modal-prompt-text">${m.postTextPrompt}</div>
            <textarea class="textarea" rows="3" id="utest-feedback-input" placeholder="Tulis singkat (opsional)..."></textarea>
          `
              : ''
          }
          <div class="modal-actions">
            <button type="button" class="btn-primary" id="utest-modal-submit">Lanjut</button>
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

      backdrop.querySelector('#utest-modal-submit')?.addEventListener('click', () => {
        const input = backdrop.querySelector<HTMLTextAreaElement>('#utest-feedback-input');
        const text = input ? input.value.trim() : null;
        this.modalVisible = false;
        this.render();
        this.callbacks.onSubmitPostModal(this.selectedSeq, text || null);
      });
      return;
    }

    const wrap = document.createElement('div');
    wrap.className = `wrap ${this.dockCorner === 'bottom-left' ? 'left' : 'right'} ${
      this.minimized ? 'minimized' : ''
    }`;
    if (this.dragOffset) {
      wrap.style.left = `${this.dragOffset.x}px`;
      wrap.style.top = `${this.dragOffset.y}px`;
      wrap.style.right = 'auto';
      wrap.style.bottom = 'auto';
    }

    if (this.minimized) {
      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = 'pill';
      pill.textContent = `Task ${this.mission.orderIndex}/${this.totalMissions} • Buka`;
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
      toastEl.className = 'toast';
      toastEl.textContent = `⚠ ${this.toastMessage}`;
      wrap.appendChild(toastEl);
    }

    const card = document.createElement('div');
    card.className = `card ${this.shakeActive ? 'shake' : ''}`;

    if (this.successFeedbackVisible) {
      card.innerHTML = `<div class="success-flash">✓ Task Selesai!</div>`;
      wrap.appendChild(card);
      this.shadow.appendChild(wrap);
      return;
    }

    const m = this.mission;
    const hasCtx = m.contextText.trim().length > 0;
    const ctxOpen = hasCtx ? this.getContextOpen(m.id) : false;
    const hasHint = m.hintText.trim().length > 0 || this.hintOpen;

    card.innerHTML = `
      ${
        this.isPreview
          ? `<div class="preview-banner"><span>MODE PREVIEW</span><button type="button" class="preview-exit" id="utest-exit-preview">Keluar</button></div>`
          : ''
      }
      <div class="header" id="utest-drag-handle">
        <div class="header-left">
          <span class="badge">Task ${m.orderIndex}/${this.totalMissions}</span>
          <span class="title">${this.escapeHtml(m.title)}</span>
        </div>
        <div class="header-actions">
          ${
            this.demoAccount.enabled
              ? `<button type="button" class="icon-btn" id="utest-demo-btn" title="Akun Demo">🔑</button>`
              : ''
          }
          <button type="button" class="icon-btn dock-toggle" id="utest-dock-btn" title="Pindah sudut">${
            this.dockCorner === 'bottom-right' ? '↙' : '↘'
          }</button>
          <button type="button" class="icon-btn" id="utest-min-btn" title="Kecilkan">—</button>
        </div>
      </div>

      ${
        hasCtx
          ? `
        <div class="ctx-box">
          <div class="ctx-head">
            <span class="ctx-label">Konteks Awal</span>
            <button type="button" class="ctx-toggle" id="utest-ctx-toggle">${
              ctxOpen ? 'Tutup ▲' : 'Buka ▼'
            }</button>
          </div>
          ${ctxOpen ? `<div class="ctx-body">${this.escapeHtml(m.contextText)}</div>` : ''}
        </div>
      `
          : ''
      }

      <div class="body">
        <p class="instruction">${this.escapeHtml(m.instruction)}</p>

        ${
          this.offPathVisible
            ? `
          <div class="offpath">
            <span>Di luar halaman tugas</span>
            <button type="button" class="btn-return" id="utest-return-btn">↩ Kembali</button>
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
          </div>
        `
            : ''
        }

        ${
          this.demoOpen && this.demoAccount.enabled
            ? `
          <div class="demo-box">
            <div class="demo-row"><span>Email</span><button type="button" class="demo-copy" id="utest-copy-email">${this.escapeHtml(this.demoAccount.email)}</button></div>
            <div class="demo-row"><span>Password</span><button type="button" class="demo-copy" id="utest-copy-pass">${this.escapeHtml(this.demoAccount.password)}</button></div>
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
                ? `<button type="button" class="btn-secondary" id="utest-hint-btn">💡 Petunjuk</button>`
                : ''
            }
          </div>
          <button type="button" class="btn-link ${this.skipConfirm ? 'danger' : ''}" id="utest-skip-btn">
            ${this.skipConfirm ? 'Yakin lewati?' : 'Lewati'}
          </button>
        </div>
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

    card.querySelector('#utest-ctx-toggle')?.addEventListener('click', () => {
      this.toggleContextOpen(m.id);
    });

    card.querySelector('#utest-demo-btn')?.addEventListener('click', () => {
      this.demoOpen = !this.demoOpen;
      this.render();
    });

    card.querySelector('#utest-copy-email')?.addEventListener('click', () => {
      navigator.clipboard?.writeText(this.demoAccount.email);
    });
    card.querySelector('#utest-copy-pass')?.addEventListener('click', () => {
      navigator.clipboard?.writeText(this.demoAccount.password);
    });

    card.querySelector('#utest-hint-btn')?.addEventListener('click', () => {
      if (!this.hintOpen) {
        this.hintOpen = true;
        this.hintIsAuto = false;
        this.callbacks.onHintOpened('manual');
        this.render();
      } else {
        this.hintOpen = false;
        this.render();
      }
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
        const rect = wrap.getBoundingClientRect();
        const startX = ev.clientX - rect.left;
        const startY = ev.clientY - rect.top;

        const onMove = (moveEv: PointerEvent) => {
          this.dragOffset = {
            x: Math.max(8, Math.min(window.innerWidth - rect.width - 8, moveEv.clientX - startX)),
            y: Math.max(8, Math.min(window.innerHeight - rect.height - 8, moveEv.clientY - startY)),
          };
          wrap.style.left = `${this.dragOffset.x}px`;
          wrap.style.top = `${this.dragOffset.y}px`;
          wrap.style.right = 'auto';
          wrap.style.bottom = 'auto';
        };

        const onUp = () => {
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
        };

        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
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
