import { normalizeGuardrailConfig, normalizeUrl, type HintSource } from '@utest/shared';
import { BeaconQueue } from './modules/beacon-queue.js';
import { ClickTracker } from './modules/click-tracker.js';
import {
  ElementVisibilityWatcher,
  findElementByText,
  isElementVisible,
  isVisibleTextMatch,
  matchesClickText,
} from './modules/element-watcher.js';
import { GuardrailEngine } from './modules/guardrail.js';
import { RouteWatcher } from './modules/route-watcher.js';
import { ReplayRecorder } from './modules/rrweb-recorder.js';
import type { RunnerConfigResponse, RunnerMission } from './modules/types.js';
import { MissionBarUI } from './ui/mission-bar.js';

interface PersistedMissionState {
  startMs: number;
  clickCount: number;
  wrongClickCount: number;
  offPathCount: number;
  rageClickCount: number;
  deadClickCount: number;
  usedHint: boolean;
  hintSource: HintSource;
  hintUsedAtMs: number | null;
  completedCheckpoints: string[];
  briefingStarted: boolean;
}

(async () => {
  const scriptEl = document.currentScript as HTMLScriptElement | null;
  const apiOrigin = scriptEl?.getAttribute('data-api-origin') || '';
  const sessionToken = sessionStorage.getItem('__utest_session') || '';
  if (!apiOrigin || !sessionToken) return;

  let config: RunnerConfigResponse;
  try {
    const res = await fetch(
      `${apiOrigin}/api/public/runner/config?sessionToken=${encodeURIComponent(sessionToken)}`,
    );
    if (!res.ok) return;
    config = (await res.json()) as RunnerConfigResponse;
  } catch {
    return;
  }

  if (config.status !== 'in_progress' || config.missions.length === 0) {
    return;
  }

  const isSingleTaskPreview =
    config.isPreview && sessionStorage.getItem('__utest_single_task') === '1';

  let currentIdx = config.currentMissionIndex;
  if (config.isPreview) {
    const storedPreviewIdx = sessionStorage.getItem('__utest_preview_idx');
    if (storedPreviewIdx !== null) {
      const parsedIdx = Number(storedPreviewIdx);
      if (Number.isInteger(parsedIdx) && parsedIdx >= 0 && parsedIdx < config.missions.length) {
        currentIdx = parsedIdx;
      }
    }
  }

  if (currentIdx >= config.missions.length) {
    window.location.href = config.returnUrl;
    return;
  }

  const mStateKey = (missionId: string) => `__utest_mstate_${missionId}`;

  const loadMissionState = (mission: RunnerMission): PersistedMissionState => {
    const raw = sessionStorage.getItem(mStateKey(mission.id));
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as Partial<PersistedMissionState>;
        return {
          startMs: typeof parsed.startMs === 'number' ? parsed.startMs : Date.now(),
          clickCount: parsed.clickCount ?? 0,
          wrongClickCount: parsed.wrongClickCount ?? 0,
          offPathCount: parsed.offPathCount ?? 0,
          rageClickCount: parsed.rageClickCount ?? 0,
          deadClickCount: parsed.deadClickCount ?? 0,
          usedHint: Boolean(parsed.usedHint),
          hintSource: parsed.hintSource ?? 'none',
          hintUsedAtMs: parsed.hintUsedAtMs ?? null,
          completedCheckpoints: Array.isArray(parsed.completedCheckpoints)
            ? parsed.completedCheckpoints
            : [],
          briefingStarted: Boolean(parsed.briefingStarted),
        };
      } catch {
        // fallback below
      }
    }
    const cfg = normalizeGuardrailConfig(mission.guardrailConfig);
    return {
      startMs: Date.now(),
      clickCount: 0,
      wrongClickCount: 0,
      offPathCount: 0,
      rageClickCount: 0,
      deadClickCount: 0,
      usedHint: Boolean(config.usedHint),
      hintSource: config.hintSource || 'none',
      hintUsedAtMs: null,
      completedCheckpoints: [],
      briefingStarted: !cfg.showBriefingBeforeStart,
    };
  };

  let activeMission: RunnerMission = config.missions[currentIdx];
  let mState: PersistedMissionState = loadMissionState(activeMission);
  let stateLocked = false;
  let checkpointPollTimer: number | null = null;
  let previewDebugTimer: number | null = null;

  const saveMissionState = () => {
    try {
      sessionStorage.setItem(mStateKey(activeMission.id), JSON.stringify(mState));
    } catch {
      // ignore storage quota
    }
  };

  const clearMissionState = (missionId: string) => {
    sessionStorage.removeItem(mStateKey(missionId));
  };

  const resolveAppUrl = (rawTarget: string): string => {
    const base = config.baseUrl || window.location.origin;
    try {
      return new URL(rawTarget || '/', base).toString();
    } catch {
      return rawTarget || '/';
    }
  };

  const beacon = new BeaconQueue(apiOrigin, sessionToken, config.isPreview);
  const visibilityWatcher = new ElementVisibilityWatcher();
  const replay = config.enableSessionReplay
    ? new ReplayRecorder(apiOrigin, sessionToken, config.isPreview)
    : null;

  const sendHintEvent = (source: HintSource, triggerDetail?: string) => {
    if (!mState.usedHint) {
      mState.usedHint = true;
      mState.hintSource = source;
      mState.hintUsedAtMs = Date.now();
      saveMissionState();
    }
    if (config.isPreview) return;
    fetch(`${apiOrigin}/api/public/sessions/mission-hint`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionToken,
        missionId: activeMission.id,
        source,
        timestampMs: Date.now(),
        triggerDetail,
      }),
    }).catch(() => {});
  };

  let ui: MissionBarUI;

  const guardrail = new GuardrailEngine({
    onStrictGuardBlocked: (_el, message) => {
      mState.wrongClickCount += 1;
      saveMissionState();
      ui.showToast(message);
      ui.openHint(true);
    },
    onAutoHint: (source, detail) => {
      sendHintEvent(source, detail);
      ui.openHint(true);
    },
    onOffPath: () => {
      mState.offPathCount += 1;
      saveMissionState();
      ui.showOffPath(true, true);
    },
    onBackOnPath: () => {
      ui.showOffPath(false, false);
    },
    onIdleOffer: () => {
      ui.showIdleOffer();
    },
  });

  const stopWatchers = () => {
    visibilityWatcher.stop();
    guardrail.stopIdleWatch();
    if (checkpointPollTimer !== null) {
      window.clearInterval(checkpointPollTimer);
      checkpointPollTimer = null;
    }
    if (previewDebugTimer !== null) {
      window.clearInterval(previewDebugTimer);
      previewDebugTimer = null;
    }
  };

  const computePreviewDebug = (): string => {
    const val = activeMission.successValue.trim();
    switch (activeMission.successType) {
      case 'manual':
        return '○ Mode Selesai Manual';
      case 'url_exact':
        return normalizeUrl(window.location.pathname) === normalizeUrl(val)
          ? `✓ URL cocok (${val})`
          : `○ Menunggu URL = ${val}`;
      case 'url_contains':
        return (window.location.pathname + window.location.search).includes(val)
          ? `✓ URL mengandung "${val}"`
          : `○ Menunggu URL "${val}"`;
      case 'url_regex':
        try {
          return new RegExp(val).test(window.location.pathname + window.location.search)
            ? `✓ Regex cocok`
            : `○ Menunggu regex ${val}`;
        } catch {
          return '⚠ Regex tidak valid';
        }
      case 'element_click':
      case 'element_visible': {
        if (!val) return '⚠ Selector target kosong';
        try {
          const matches = Array.from(document.querySelectorAll(val)).filter(
            (el) => !el.closest('#utest-root, #utest-picker-root'),
          );
          const visibleCount = matches.filter((el) => isElementVisible(el)).length;
          return matches.length > 0
            ? `✓ Target ${val} (${visibleCount}/${matches.length} tampil)`
            : `○ Belum ada ${val} di halaman ini`;
        } catch {
          return '⚠ Selector tidak valid';
        }
      }
      case 'text_visible':
        return val && isVisibleTextMatch(val)
          ? `✓ Teks "${val}" ditemukan`
          : `○ Menunggu teks "${val}"`;
      case 'click_text':
        return val && findElementByText(val)
          ? `✓ Elemen bertuliskan "${val}" ada`
          : `○ Belum ada elemen "${val}"`;
      default:
        return '';
    }
  };

  const evaluateCheckpoints = (clickedTarget?: Element) => {
    const cfg = normalizeGuardrailConfig(activeMission.guardrailConfig);
    if (cfg.checkpoints.length === 0) return;
    const currentUrl = window.location.pathname + window.location.search;
    let changed = false;

    for (const cp of cfg.checkpoints) {
      if (mState.completedCheckpoints.includes(cp.id)) continue;
      let hit = false;
      if (cp.type === 'url_contains') {
        hit = Boolean(cp.value) && currentUrl.includes(cp.value);
      } else if (cp.type === 'element_visible') {
        try {
          const el = cp.value ? document.querySelector(cp.value) : null;
          hit = Boolean(el && isElementVisible(el));
        } catch {
          hit = false;
        }
      } else if (cp.type === 'text_visible') {
        hit = Boolean(cp.value) && isVisibleTextMatch(cp.value);
      } else if (cp.type === 'element_click' && clickedTarget) {
        try {
          hit = Boolean(cp.value && clickedTarget.closest(cp.value));
        } catch {
          hit = false;
        }
      }
      if (hit) {
        mState.completedCheckpoints.push(cp.id);
        changed = true;
      }
    }

    if (changed) {
      saveMissionState();
      ui.setCompletedCheckpoints(mState.completedCheckpoints);
    }
  };

  const completeMission = (status: 'success' | 'give_up') => {
    if (stateLocked) return;
    stateLocked = true;
    stopWatchers();
    const durationMs = Math.max(0, Date.now() - mState.startMs);
    clearMissionState(activeMission.id);

    const finalize = async (seqScore: number | null, feedbackText: string | null) => {
      beacon.flush(false);
      if (!config.isPreview) {
        try {
          await fetch(`${apiOrigin}/api/public/sessions/mission-state`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              sessionToken,
              missionId: activeMission.id,
              status,
              durationMs,
              clickCount: mState.clickCount,
              wrongClickCount: mState.wrongClickCount,
              offPathCount: mState.offPathCount,
              rageClickCount: mState.rageClickCount,
              deadClickCount: mState.deadClickCount,
              usedHint: mState.usedHint,
              hintSource: mState.hintSource,
              hintUsedAtMs: mState.hintUsedAtMs,
              seqScore,
              feedbackText,
            }),
          });
        } catch {
          // continue flow
        }
      }

      if (isSingleTaskPreview) {
        ui.showSinglePreviewComplete();
        return;
      }

      currentIdx += 1;
      if (config.isPreview) {
        sessionStorage.setItem('__utest_preview_idx', String(currentIdx));
      }

      if (currentIdx >= config.missions.length) {
        sessionStorage.removeItem('__utest_session');
        sessionStorage.removeItem('__utest_preview');
        sessionStorage.removeItem('__utest_preview_idx');
        sessionStorage.removeItem('__utest_single_task');
        replay?.stop();
        beacon.stop();
        ui.destroy();
        window.location.href = config.returnUrl;
        return;
      }

      activeMission = config.missions[currentIdx];
      mState = loadMissionState(activeMission);
      saveMissionState();
      stateLocked = false;

      const nextCfg = normalizeGuardrailConfig(activeMission.guardrailConfig);
      if (
        nextCfg.autoNavigateStartUrl &&
        activeMission.startUrl.trim() &&
        normalizeUrl(window.location.pathname) !== normalizeUrl(activeMission.startUrl)
      ) {
        window.location.assign(resolveAppUrl(activeMission.startUrl));
        return;
      }

      setupMission();
    };

    if (status === 'success') {
      ui.showSuccessFeedback();
      setTimeout(() => {
        if (activeMission.postSeqEnabled || activeMission.postTextEnabled) {
          ui.showPostMissionModal();
          pendingFinalize = finalize;
        } else {
          void finalize(null, null);
        }
      }, 500);
    } else {
      void finalize(null, null);
    }
  };

  let pendingFinalize:
    | ((seqScore: number | null, feedbackText: string | null) => Promise<void>)
    | null = null;

  ui = new MissionBarUI(config.isPreview, config.demoAccount, {
    onHintOpened: (source) => {
      sendHintEvent(source);
    },
    onManualComplete: () => completeMission('success'),
    onGiveUp: () => completeMission('give_up'),
    onReturnToPath: () => {
      const target = guardrail.getLastValidUrl() || activeMission.startUrl || '/';
      window.location.assign(resolveAppUrl(target));
    },
    onResetToStartUrl: () => {
      const target = activeMission.startUrl || '/';
      window.location.assign(resolveAppUrl(target));
    },
    onStartBriefing: () => {
      mState.briefingStarted = true;
      mState.startMs = Date.now();
      saveMissionState();
      activateMissionWatchers();
    },
    onAcceptIdleHint: () => {
      sendHintEvent('auto_friction', 'idle_timeout');
    },
    onTriggerVisualHint: () => {
      const cfg = normalizeGuardrailConfig(activeMission.guardrailConfig);
      const customSel = cfg.visualHintSelector.trim();
      if (customSel) {
        return ui.triggerSpotlight(customSel, 'selector');
      }
      if (
        (activeMission.successType === 'element_click' ||
          activeMission.successType === 'element_visible') &&
        activeMission.successValue.trim()
      ) {
        return ui.triggerSpotlight(activeMission.successValue, 'selector');
      }
      if (
        (activeMission.successType === 'click_text' ||
          activeMission.successType === 'text_visible') &&
        activeMission.successValue.trim()
      ) {
        return ui.triggerSpotlight(activeMission.successValue, 'text');
      }
      return false;
    },
    onRestartSinglePreview: () => {
      clearMissionState(activeMission.id);
      mState = loadMissionState(activeMission);
      stateLocked = false;
      const target = activeMission.startUrl || '/';
      if (normalizeUrl(window.location.pathname) !== normalizeUrl(target)) {
        window.location.assign(resolveAppUrl(target));
        return;
      }
      setupMission();
    },
    onExitPreview: () => {
      sessionStorage.removeItem('__utest_session');
      sessionStorage.removeItem('__utest_preview');
      sessionStorage.removeItem('__utest_preview_idx');
      sessionStorage.removeItem('__utest_single_task');
      clearMissionState(activeMission.id);
      ui.destroy();
      window.close();
    },
    onSubmitPostModal: (seq, text) => {
      if (pendingFinalize) {
        const fn = pendingFinalize;
        pendingFinalize = null;
        void fn(seq, text);
      }
    },
  });

  const checkUrlSuccess = (currentUrl: string) => {
    if (stateLocked || !mState.briefingStarted) return;
    const val = activeMission.successValue;
    if (!val) return;
    if (activeMission.successType === 'url_exact' && currentUrl.split('?')[0] === val) {
      completeMission('success');
    } else if (activeMission.successType === 'url_contains' && currentUrl.includes(val)) {
      completeMission('success');
    } else if (activeMission.successType === 'url_regex') {
      try {
        if (new RegExp(val).test(currentUrl)) {
          completeMission('success');
        }
      } catch {
        // invalid regex
      }
    }
  };

  const activateMissionWatchers = () => {
    stopWatchers();
    guardrail.startIdleWatch(() => mState.usedHint);

    if (activeMission.successType === 'element_visible' && activeMission.successValue) {
      visibilityWatcher.start(activeMission.successValue, () => {
        completeMission('success');
      });
    } else if (activeMission.successType === 'text_visible' && activeMission.successValue) {
      visibilityWatcher.startText(activeMission.successValue, () => {
        completeMission('success');
      });
    }

    const cfg = normalizeGuardrailConfig(activeMission.guardrailConfig);
    if (cfg.checkpoints.length > 0) {
      evaluateCheckpoints();
      checkpointPollTimer = window.setInterval(() => {
        if (!stateLocked) evaluateCheckpoints();
      }, 450);
    }

    if (config.isPreview) {
      ui.setPreviewDebugStatus(computePreviewDebug());
      previewDebugTimer = window.setInterval(() => {
        if (!stateLocked) ui.setPreviewDebugStatus(computePreviewDebug());
      }, 500);
    }

    const currentUrl = window.location.pathname + window.location.search;
    guardrail.checkOffPath(currentUrl);
    checkUrlSuccess(currentUrl);
  };

  const setupMission = () => {
    saveMissionState();
    ui.setMission(activeMission, config.missions.length, {
      hintOpen: mState.usedHint,
      hintIsAuto: mState.hintSource !== 'none' && mState.hintSource !== 'manual',
      briefingPending: !mState.briefingStarted,
      completedCheckpointIds: mState.completedCheckpoints,
    });
    guardrail.setMission(activeMission);

    if (!mState.briefingStarted) {
      stopWatchers();
      return;
    }

    activateMissionWatchers();
  };

  const routeWatcher = new RouteWatcher((nextUrl) => {
    if (stateLocked || !mState.briefingStarted) return;
    evaluateCheckpoints();
    guardrail.checkOffPath(nextUrl);
    checkUrlSuccess(nextUrl);
  });

  const clickTracker = new ClickTracker(
    beacon,
    guardrail,
    {
      getActiveMissionId: () => activeMission.id,
      onValidClick: ({ target, isWrong, isRage, isDead }) => {
        if (stateLocked || !mState.briefingStarted) return;
        mState.clickCount += 1;
        if (isRage) mState.rageClickCount += 1;
        if (isDead) mState.deadClickCount += 1;
        saveMissionState();

        guardrail.checkSmartFriction({
          usedHint: mState.usedHint,
          isRageClick: isRage,
          deadClicks: mState.deadClickCount,
          clickCount: mState.clickCount,
        });

        if (!isWrong) {
          evaluateCheckpoints(target);

          if (activeMission.successType === 'element_click' && activeMission.successValue) {
            try {
              if (target.closest(activeMission.successValue)) {
                completeMission('success');
              }
            } catch {
              // invalid selector
            }
          } else if (activeMission.successType === 'click_text' && activeMission.successValue) {
            if (matchesClickText(target, activeMission.successValue)) {
              completeMission('success');
            }
          }
        }
      },
    },
    config.enableClickTracking,
  );

  beacon.start();
  routeWatcher.start();
  clickTracker.start();
  replay?.start();
  setupMission();
})();
