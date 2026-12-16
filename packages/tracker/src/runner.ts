import type { HintSource } from '@utest/shared';
import { BeaconQueue } from './modules/beacon-queue.js';
import { ClickTracker } from './modules/click-tracker.js';
import { ElementVisibilityWatcher } from './modules/element-watcher.js';
import { GuardrailEngine } from './modules/guardrail.js';
import { RouteWatcher } from './modules/route-watcher.js';
import { ReplayRecorder } from './modules/rrweb-recorder.js';
import type { RunnerConfigResponse, RunnerMission } from './modules/types.js';
import { MissionBarUI } from './ui/mission-bar.js';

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

  let currentIdx = config.currentMissionIndex;
  if (currentIdx >= config.missions.length) {
    window.location.href = config.returnUrl;
    return;
  }

  let activeMission: RunnerMission = config.missions[currentIdx];
  let missionStartMs = Date.now();
  let clickCount = 0;
  let wrongClickCount = 0;
  let offPathCount = 0;
  let rageClickCount = 0;
  let deadClickCount = 0;
  let usedHint = Boolean(config.usedHint);
  let hintSource: HintSource = config.hintSource || 'none';
  let hintUsedAtMs: number | null = null;
  let stateLocked = false;

  const beacon = new BeaconQueue(apiOrigin, sessionToken, config.isPreview);
  const visibilityWatcher = new ElementVisibilityWatcher();
  const replay = config.enableSessionReplay
    ? new ReplayRecorder(apiOrigin, sessionToken, config.isPreview)
    : null;

  const sendHintEvent = (source: HintSource, triggerDetail?: string) => {
    if (!usedHint) {
      usedHint = true;
      hintSource = source;
      hintUsedAtMs = Date.now();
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
      wrongClickCount += 1;
      ui.showToast(message);
      ui.openHint(true);
    },
    onAutoHint: (source, detail) => {
      sendHintEvent(source, detail);
      ui.openHint(true);
    },
    onOffPath: () => {
      offPathCount += 1;
      ui.showOffPath(true, true);
    },
    onBackOnPath: () => {
      ui.showOffPath(false, false);
    },
  });

  const completeMission = (status: 'success' | 'give_up') => {
    if (stateLocked) return;
    stateLocked = true;
    visibilityWatcher.stop();
    const durationMs = Math.max(0, Date.now() - missionStartMs);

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
              clickCount,
              wrongClickCount,
              offPathCount,
              rageClickCount,
              deadClickCount,
              usedHint,
              hintSource,
              hintUsedAtMs,
              seqScore,
              feedbackText,
            }),
          });
        } catch {
          // continue flow
        }
      }

      currentIdx += 1;
      if (currentIdx >= config.missions.length) {
        sessionStorage.removeItem('__utest_session');
        sessionStorage.removeItem('__utest_preview');
        replay?.stop();
        beacon.stop();
        ui.destroy();
        window.location.href = config.returnUrl;
        return;
      }

      activeMission = config.missions[currentIdx];
      missionStartMs = Date.now();
      clickCount = 0;
      wrongClickCount = 0;
      offPathCount = 0;
      rageClickCount = 0;
      deadClickCount = 0;
      usedHint = false;
      hintSource = 'none';
      hintUsedAtMs = null;
      stateLocked = false;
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
      window.history.pushState({}, '', target);
      window.dispatchEvent(new PopStateEvent('popstate'));
      ui.showOffPath(false, false);
    },
    onExitPreview: () => {
      sessionStorage.removeItem('__utest_session');
      sessionStorage.removeItem('__utest_preview');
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
    if (stateLocked) return;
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

  const setupMission = () => {
    ui.setMission(activeMission, config.missions.length);
    guardrail.setMission(activeMission);
    visibilityWatcher.stop();

    if (activeMission.successType === 'element_visible' && activeMission.successValue) {
      visibilityWatcher.start(activeMission.successValue, () => {
        completeMission('success');
      });
    }

    const currentUrl = window.location.pathname + window.location.search;
    guardrail.checkOffPath(currentUrl);
    checkUrlSuccess(currentUrl);
  };

  const routeWatcher = new RouteWatcher((nextUrl) => {
    if (stateLocked) return;
    guardrail.checkOffPath(nextUrl);
    checkUrlSuccess(nextUrl);
  });

  const clickTracker = new ClickTracker(
    beacon,
    guardrail,
    {
      getActiveMissionId: () => activeMission.id,
      onValidClick: ({ target, isWrong, isRage, isDead }) => {
        if (stateLocked) return;
        clickCount += 1;
        if (isRage) rageClickCount += 1;
        if (isDead) deadClickCount += 1;

        guardrail.checkSmartFriction({
          usedHint,
          isRageClick: isRage,
          deadClicks: deadClickCount,
          clickCount,
        });

        if (
          !isWrong &&
          activeMission.successType === 'element_click' &&
          activeMission.successValue
        ) {
          try {
            if (target.closest(activeMission.successValue)) {
              completeMission('success');
            }
          } catch {
            // invalid selector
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
