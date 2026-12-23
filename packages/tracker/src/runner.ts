import {
  normalizeGuardrailConfig,
  normalizeRouteUrl,
  splitTargetAlternatives,
  type HintSource,
  type MissionCheckpoint,
} from '@utest/shared';
import { MissionTraceReporter } from './modules/mission-trace.js';
import { clearPendingMissionResult, readPendingMissionResult, storePendingMissionResult } from './modules/pending-mission-result.js';
import { BeaconQueue } from './modules/beacon-queue.js';
import { ClickTracker } from './modules/click-tracker.js';
import {
  ElementVisibilityWatcher,
  findClickableElementByText,
  findElementByText,
  findNavElementForUrl,
  isElementVisible,
  isVisibleTextMatch,
  matchesClickText,
} from './modules/element-watcher.js';
import { GuardrailEngine } from './modules/guardrail.js';
import { nativeAddListener, nativeFetch, nativeRemoveListener } from './modules/native-dom.js';
import { RouteWatcher } from './modules/route-watcher.js';
import { ReplayRecorder } from './modules/rrweb-recorder.js';
import type { RunnerConfigResponse, RunnerMission } from './modules/types.js';
import { MissionBarUI } from './ui/mission-bar.js';

interface PersistedMissionState {
  startMs: number;
  accumulatedMs: number;
  resumedAtMs: number;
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

async function fetchWithRetry(
  url: string,
  init?: RequestInit,
  maxAttempts = 3,
  baseDelayMs = 400,
): Promise<Response> {
  let lastErr: unknown = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const res = await nativeFetch(url, init);
      if (res.status < 500 || attempt === maxAttempts) {
        return res;
      }
      lastErr = new Error(`HTTP ${res.status}`);
    } catch (err) {
      lastErr = err;
      if (attempt === maxAttempts) throw err;
    }
    await new Promise((r) => setTimeout(r, baseDelayMs * attempt));
  }
  throw lastErr instanceof Error ? lastErr : new Error('Request failed');
}

(async () => {
  const scriptEl = document.currentScript as HTMLScriptElement | null;
  const apiOrigin = scriptEl?.getAttribute('data-api-origin') || '';
  const sessionToken = sessionStorage.getItem('__utest_session') || '';
  if (!apiOrigin || !sessionToken) return;

  const pendingKey = `__utest_pending_result_${sessionToken}`;
  const runnerConfigCacheKey = `__utest_rcfg_${sessionToken.slice(0, 16)}`;
  const RUNNER_CONFIG_CACHE_TTL_MS = 5 * 60 * 1000;

  const saveRunnerConfigCache = (cfg: RunnerConfigResponse) => {
    try {
      sessionStorage.setItem(
        runnerConfigCacheKey,
        JSON.stringify({ savedAt: Date.now(), config: cfg }),
      );
    } catch {
      // ignore storage quota errors
    }
  };

  const clearRunnerConfigCache = () => {
    try {
      sessionStorage.removeItem(runnerConfigCacheKey);
    } catch {
      // ignore
    }
  };

  const readRunnerConfigCache = (): RunnerConfigResponse | null => {
    try {
      const raw = sessionStorage.getItem(runnerConfigCacheKey);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as { savedAt?: number; config?: RunnerConfigResponse };
      if (
        !parsed.config ||
        typeof parsed.savedAt !== 'number' ||
        Date.now() - parsed.savedAt > RUNNER_CONFIG_CACHE_TTL_MS
      ) {
        return null;
      }
      if (parsed.config.status !== 'in_progress' || parsed.config.sessionToken !== sessionToken) {
        return null;
      }
      return parsed.config;
    } catch {
      return null;
    }
  };

  const pending = readPendingMissionResult(sessionStorage, pendingKey);
  const cachedConfig = !pending ? readRunnerConfigCache() : null;

  let config: RunnerConfigResponse;
  if (cachedConfig) {
    // Instant MPA boot: mount Mission Bar immediately from sessionStorage cache
    // and revalidate server session status in the background.
    config = cachedConfig;
    void fetchWithRetry(
      `${apiOrigin}/api/public/runner/config?sessionToken=${encodeURIComponent(sessionToken)}`,
    )
      .then((res) => (res.ok ? (res.json() as Promise<RunnerConfigResponse>) : null))
      .then((fresh) => {
        if (!fresh) return;
        if (fresh.status === 'completed') {
          clearRunnerConfigCache();
          window.location.href = fresh.returnUrl;
          return;
        }
        if (fresh.status === 'in_progress') {
          saveRunnerConfigCache(fresh);
        }
      })
      .catch(() => {});
  } else {
    try {
      const res = await fetchWithRetry(
        `${apiOrigin}/api/public/runner/config?sessionToken=${encodeURIComponent(sessionToken)}`,
      );
      if (!res.ok) return;
      config = (await res.json()) as RunnerConfigResponse;
      if (config.status === 'in_progress') {
        saveRunnerConfigCache(config);
      }
    } catch {
      return;
    }
  }

  if (pending && (config.status !== 'in_progress' || config.currentMissionIndex > pending.missionIndex)) {
    clearPendingMissionResult(sessionStorage, pendingKey);
  } else if (pending && config.currentMissionIndex === pending.missionIndex &&
      config.missions[pending.missionIndex]?.id === pending.missionId) {
    try {
      const response = await fetchWithRetry(`${apiOrigin}/api/public/sessions/mission-state`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: pending.body, keepalive: true,
      });
      if (response.ok) {
        clearPendingMissionResult(sessionStorage, pendingKey);
        clearRunnerConfigCache();
        window.location.reload();
      }
    } catch {
      // Keep the payload for the next page load.
    }
    return;
  }

  if (config.status === 'completed') {
    window.location.href = config.returnUrl;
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
  const mStateLsPrefix = `__utest_mstate_${sessionToken.slice(0, 12)}_`;
  const mStateLsKey = (missionId: string) => `${mStateLsPrefix}${missionId}`;

  const loadMissionState = (mission: RunnerMission): PersistedMissionState => {
    let raw = sessionStorage.getItem(mStateKey(mission.id));
    if (!raw) {
      try {
        raw = localStorage.getItem(mStateLsKey(mission.id));
      } catch {
        raw = null;
      }
    }
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as Partial<PersistedMissionState>;
        const startMs = typeof parsed.startMs === 'number' ? parsed.startMs : Date.now();
        const briefingStarted = Boolean(parsed.briefingStarted);
        return {
          startMs,
          accumulatedMs: briefingStarted && typeof parsed.accumulatedMs === 'number' ? parsed.accumulatedMs : 0,
          resumedAtMs: !briefingStarted
            ? 0
            : typeof parsed.resumedAtMs === 'number'
              ? parsed.resumedAtMs
              : document.visibilityState === 'hidden'
                ? 0
                : Date.now(),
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
          briefingStarted,
        };
      } catch {
        // fallback below
      }
    }
    const now = Date.now();
    return {
      startMs: now,
      accumulatedMs: 0,
      resumedAtMs: 0,
      clickCount: 0,
      wrongClickCount: 0,
      offPathCount: 0,
      rageClickCount: 0,
      deadClickCount: 0,
      usedHint: Boolean(config.usedHint),
      hintSource: config.hintSource || 'none',
      hintUsedAtMs: null,
      completedCheckpoints: [],
      briefingStarted: false,
    };
  };

  let activeMission: RunnerMission = config.missions[currentIdx];
  let mState: PersistedMissionState = loadMissionState(activeMission);
  let stateLocked = false;
  let checkpointPollTimer: number | null = null;
  let previewDebugTimer: number | null = null;

  const saveMissionState = () => {
    const serialized = JSON.stringify(mState);
    try {
      sessionStorage.setItem(mStateKey(activeMission.id), serialized);
    } catch {
      // ignore storage quota
    }
    if (!config.isPreview) {
      try {
        localStorage.setItem(mStateLsKey(activeMission.id), serialized);
      } catch {
        // ignore storage quota
      }
    }
  };

  const clearMissionState = (missionId: string) => {
    sessionStorage.removeItem(mStateKey(missionId));
    try {
      localStorage.removeItem(mStateLsKey(missionId));
    } catch {
      // ignore
    }
  };

  const clearActiveSessionStorage = () => {
    sessionStorage.removeItem('__utest_session');
    sessionStorage.removeItem('__utest_preview');
    sessionStorage.removeItem('__utest_preview_idx');
    sessionStorage.removeItem('__utest_single_task');
    try {
      localStorage.removeItem('__utest_active_session');
      for (const m of config.missions) {
        localStorage.removeItem(mStateLsKey(m.id));
      }
    } catch {
      // ignore
    }
  };

  const getActiveDurationMs = (): number => {
    const liveDelta =
      mState.briefingStarted && mState.resumedAtMs > 0
        ? Math.max(0, Date.now() - mState.resumedAtMs)
        : 0;
    return Math.max(0, mState.accumulatedMs + liveDelta);
  };

  const onVisibilityChange = () => {
    if (!mState.briefingStarted || stateLocked) return;
    if (document.visibilityState === 'hidden') {
      if (mState.resumedAtMs > 0) {
        mState.accumulatedMs += Math.max(0, Date.now() - mState.resumedAtMs);
        mState.resumedAtMs = 0;
        saveMissionState();
      }
    } else if (mState.resumedAtMs === 0) {
      mState.resumedAtMs = Date.now();
      saveMissionState();
    }
  };
  nativeAddListener(document, 'visibilitychange', onVisibilityChange);

  const getCurrentFullUrl = () =>
    window.location.pathname + window.location.search + window.location.hash;

  const getCurrentRouteUrl = () =>
    normalizeRouteUrl(window.location.pathname + window.location.hash);

  const resolveAppUrl = (rawTarget: string): string => {
    const base = config.baseUrl || window.location.origin;
    try {
      return new URL(rawTarget || '/', base).toString();
    } catch {
      return rawTarget || '/';
    }
  };

  let lastCheckpointToastAt = 0;

  let traceReporter: MissionTraceReporter | undefined;
  let traceMissionId: string | undefined;
  nativeAddListener(window, 'pagehide', () => void traceReporter?.flush(true));
  nativeAddListener(window, 'online', () => void traceReporter?.flush());

  const beacon = new BeaconQueue(apiOrigin, sessionToken, config.isPreview);
  const visibilityWatcher = new ElementVisibilityWatcher();
  const replay = config.enableSessionReplay
    ? new ReplayRecorder(
        apiOrigin,
        sessionToken,
        config.isPreview,
        config.nextReplayChunkIndex ?? 0,
      )
    : null;

  const sendHintEvent = (source: HintSource, triggerDetail?: string) => {
    if (!mState.usedHint) {
      mState.usedHint = true;
      mState.hintSource = source;
      mState.hintUsedAtMs = Date.now();
      saveMissionState();
    }
    if (config.isPreview) return;
    nativeFetch(`${apiOrigin}/api/public/sessions/mission-hint`, {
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
    const fullUrl = getCurrentFullUrl();
    const routeUrl = getCurrentRouteUrl();
    let targetStatus = '';
    switch (activeMission.successType) {
      case 'manual':
        targetStatus = '○ Mode Selesai Manual';
        break;
      case 'url_exact': {
        const alts = splitTargetAlternatives(val);
        targetStatus = alts.some((a) => routeUrl === normalizeRouteUrl(a))
          ? `✓ URL cocok (${val})`
          : `○ Menunggu URL = ${val}`;
        break;
      }
      case 'url_contains': {
        const alts = splitTargetAlternatives(val);
        targetStatus = alts.some((a) => fullUrl.includes(a) || routeUrl.includes(a))
          ? `✓ URL mengandung "${val}"`
          : `○ Menunggu URL "${val}"`;
        break;
      }
      case 'url_regex':
        try {
          targetStatus = new RegExp(val).test(fullUrl)
            ? `✓ Regex cocok`
            : `○ Menunggu regex ${val}`;
        } catch {
          targetStatus = '⚠ Regex tidak valid';
        }
        break;
      case 'element_click':
      case 'element_visible': {
        const alts = splitTargetAlternatives(val);
        if (alts.length === 0) {
          targetStatus = '⚠ Selector target kosong';
          break;
        }
        try {
          let totalMatches = 0;
          let visibleCount = 0;
          for (const sel of alts) {
            const matches = Array.from(document.querySelectorAll(sel)).filter(
              (el) => !el.closest('#utest-root, #utest-picker-root'),
            );
            totalMatches += matches.length;
            visibleCount += matches.filter((el) => isElementVisible(el)).length;
          }
          targetStatus =
            totalMatches > 0
              ? `✓ Target ${val} (${visibleCount}/${totalMatches} tampil)`
              : `○ Belum ada ${val} di halaman ini`;
        } catch {
          targetStatus = '⚠ Selector tidak valid';
        }
        break;
      }
      case 'text_visible':
        targetStatus =
          val && isVisibleTextMatch(val)
            ? `✓ Teks "${val}" ditemukan`
            : `○ Menunggu teks "${val}"`;
        break;
      case 'click_text':
        targetStatus =
          val && findElementByText(val)
            ? `✓ Elemen bertuliskan "${val}" ada`
            : `○ Belum ada elemen "${val}"`;
        break;
      default:
        targetStatus = '';
    }

    const cfg = normalizeGuardrailConfig(activeMission.guardrailConfig);
    if (cfg.checkpoints.length > 0) {
      const doneCount = cfg.checkpoints.filter((cp) =>
        mState.completedCheckpoints.includes(cp.id),
      ).length;
      const nextCp = cfg.checkpoints.find((cp) => !mState.completedCheckpoints.includes(cp.id));
      const cpPrefix = nextCp
        ? `Langkah ${doneCount}/${cfg.checkpoints.length} • Menunggu: ${nextCp.label}`
        : `✓ Langkah ${doneCount}/${cfg.checkpoints.length}`;
      return targetStatus ? `${cpPrefix} | ${targetStatus}` : cpPrefix;
    }

    return targetStatus;
  };

  const isInputCheckpointFilled = (cp: MissionCheckpoint, changedInput?: Element): boolean => {
    const alts = splitTargetAlternatives(cp.value);
    if (alts.length === 0) return false;
    const candidates: Element[] = [];
    for (const sel of alts) {
      try {
        document.querySelectorAll(sel).forEach((el) => {
          if (!el.closest('#utest-root, #utest-picker-root') && !candidates.includes(el)) {
            candidates.push(el);
          }
        });
      } catch {
        // invalid selector alt
      }
      if (changedInput && !changedInput.closest('#utest-root, #utest-picker-root')) {
        try {
          if (changedInput.matches(sel) && !candidates.includes(changedInput)) {
            candidates.push(changedInput);
          }
        } catch {
          // ignore
        }
      }
    }

    const expected = cp.expectedText?.trim().toLowerCase() || '';
    return candidates.some((el) => {
      if (el instanceof HTMLInputElement) {
        if (el.type === 'checkbox' || el.type === 'radio') {
          return el.checked;
        }
        const v = el.value.trim();
        if (!v) return false;
        return expected ? v.toLowerCase().includes(expected) : true;
      }
      if (el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
        const v = el.value.trim();
        if (!v) return false;
        return expected ? v.toLowerCase().includes(expected) : true;
      }
      return false;
    });
  };

  const isCheckpointMatched = (
    cp: MissionCheckpoint,
    currentFullUrl: string,
    currentRouteUrl: string,
    clickedTarget?: Element,
    changedInput?: Element,
  ): boolean => {
    const val = cp.value.trim();
    if (!val) return false;
    if (cp.type === 'url_contains') {
      const alts = splitTargetAlternatives(val);
      return alts.some((a) => currentFullUrl.includes(a) || currentRouteUrl.includes(a));
    }
    if (cp.type === 'element_visible') {
      const alts = splitTargetAlternatives(val);
      return alts.some((sel) => {
        try {
          const matches = document.querySelectorAll(sel);
          return Array.from(matches).some((el) => isElementVisible(el));
        } catch {
          return false;
        }
      });
    }
    if (cp.type === 'text_visible') {
      return isVisibleTextMatch(val);
    }
    if (cp.type === 'element_click' && clickedTarget) {
      const alts = splitTargetAlternatives(val);
      return alts.some((sel) => {
        try {
          return Boolean(clickedTarget.closest(sel));
        } catch {
          return false;
        }
      });
    }
    if (cp.type === 'click_text' && clickedTarget) {
      return matchesClickText(clickedTarget, val);
    }
    if (cp.type === 'input_filled') {
      return isInputCheckpointFilled(cp, changedInput);
    }
    return false;
  };

  const evaluateCheckpoints = (clickedTarget?: Element, changedInput?: Element): boolean => {
    const cfg = normalizeGuardrailConfig(activeMission.guardrailConfig);
    if (cfg.checkpoints.length === 0) return false;
    const currentFullUrl = getCurrentFullUrl();
    const currentRouteUrl = getCurrentRouteUrl();
    const newlyCompleted: MissionCheckpoint[] = [];

    if (cfg.checkpointOrder === 'strict') {
      const nextCp = cfg.checkpoints.find((cp) => !mState.completedCheckpoints.includes(cp.id));
      if (
        nextCp &&
        isCheckpointMatched(nextCp, currentFullUrl, currentRouteUrl, clickedTarget, changedInput)
      ) {
        mState.completedCheckpoints.push(nextCp.id);
        newlyCompleted.push(nextCp);
      }
    } else {
      for (const cp of cfg.checkpoints) {
        if (mState.completedCheckpoints.includes(cp.id)) continue;
        if (isCheckpointMatched(cp, currentFullUrl, currentRouteUrl, clickedTarget, changedInput)) {
          mState.completedCheckpoints.push(cp.id);
          newlyCompleted.push(cp);
        }
      }
    }

    if (newlyCompleted.length > 0) {
      traceReporter?.reached(newlyCompleted.map(step => step.id));
      saveMissionState();
      ui.setCompletedCheckpoints(mState.completedCheckpoints);
      const doneCount = cfg.checkpoints.filter((cp) =>
        mState.completedCheckpoints.includes(cp.id),
      ).length;
      const lastCp = newlyCompleted[newlyCompleted.length - 1];
      ui.pulseActivity(
        `Langkah ${doneCount}/${cfg.checkpoints.length}: ${lastCp.label}`,
        'success',
      );
      return true;
    }
    return false;
  };

  const areRequiredCheckpointsDone = (): boolean => {
    const cfg = normalizeGuardrailConfig(activeMission.guardrailConfig);
    if (!cfg.checkpointEnforce || cfg.checkpoints.length === 0) return true;
    const requiredCps = cfg.checkpoints.filter((cp) => cp.required !== false);
    if (requiredCps.length === 0) return true;
    return requiredCps.every((cp) => mState.completedCheckpoints.includes(cp.id));
  };

  const tryCompleteMission = (): boolean => {
    if (stateLocked || !mState.briefingStarted) return false;
    const cfg = normalizeGuardrailConfig(activeMission.guardrailConfig);
    const requiredCps = cfg.checkpoints.filter((cp) => cp.required !== false);
    if (cfg.checkpointEnforce && requiredCps.length > 0) {
      const doneCount = requiredCps.filter((cp) =>
        mState.completedCheckpoints.includes(cp.id),
      ).length;
      if (doneCount < requiredCps.length) {
        const now = Date.now();
        if (now - lastCheckpointToastAt > 2500) {
          lastCheckpointToastAt = now;
          ui.showToast(
            `Langkah belum lengkap (${doneCount}/${requiredCps.length}). Selesaikan seluruh langkah tugas dulu.`,
            'warning',
          );
        }
        return false;
      }
    }
    completeMission('success');
    return true;
  };

  const normalizePathOnly = (p: string): string => {
    const clean = p || '/';
    return clean.length > 1 && clean.endsWith('/') ? clean.slice(0, -1) : clean;
  };

  const navigateOrSetup = (rawTarget: string): boolean => {
    const trimmed = rawTarget.trim();
    if (trimmed) {
      try {
        const targetUrl = new URL(resolveAppUrl(trimmed));
        const sameOrigin = targetUrl.origin === window.location.origin;
        const samePath =
          normalizePathOnly(targetUrl.pathname) === normalizePathOnly(window.location.pathname);
        const sameSearch = targetUrl.search === window.location.search;
        if (!sameOrigin || !samePath || !sameSearch) {
          window.location.assign(targetUrl.toString());
          return true;
        }
        if (targetUrl.hash !== window.location.hash) {
          window.location.hash = targetUrl.hash;
        }
      } catch {
        window.location.assign(resolveAppUrl(trimmed));
        return true;
      }
    }
    stateLocked = false;
    setupMission();
    return false;
  };

  const completeMission = (status: 'success' | 'give_up') => {
    if (stateLocked) return;
    stateLocked = true;
    stopWatchers();
    const durationMs = getActiveDurationMs();
    mState.resumedAtMs = 0;
    const trace = traceReporter?.complete(status);

    const hasPostModal =
      status === 'success' && (activeMission.postSeqEnabled || activeMission.postTextEnabled);

    const finalize = async (
      seqScore: number | null,
      feedbackText: string | null,
      feedbackTags: string[] = [],
    ) => {
      beacon.flush(false);
      if (!config.isPreview) {
        const payloadBody = JSON.stringify({
          sessionToken,
          missionId: activeMission.id,
          trace,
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
          feedbackTags,
        });
        const canRetryAfterReload = storePendingMissionResult(sessionStorage, pendingKey, {
          missionId: activeMission.id, missionIndex: currentIdx, body: payloadBody,
        });
        let savedOk = false;
        try {
          const res = await fetchWithRetry(`${apiOrigin}/api/public/sessions/mission-state`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: payloadBody,
            keepalive: true,
          });
          savedOk = res.ok;
          if (savedOk && canRetryAfterReload) clearPendingMissionResult(sessionStorage, pendingKey);
        } catch {
          savedOk = false;
        }

        if (!savedOk) {
          pendingFinalize = finalize;
          if (!hasPostModal) ui.showPostMissionModal(true);
          ui.setModalSubmitting(false, 'Hasil belum tersimpan. Coba lagi saat koneksi tersedia.');
          return;
        }
      }

      ui.setModalSubmitting(false);
      clearMissionState(activeMission.id);

      if (isSingleTaskPreview) {
        ui.showSinglePreviewComplete();
        return;
      }

      currentIdx += 1;
      if (config.isPreview) {
        sessionStorage.setItem('__utest_preview_idx', String(currentIdx));
      } else {
        saveRunnerConfigCache({ ...config, currentMissionIndex: currentIdx });
      }

      if (currentIdx >= config.missions.length) {
        clearRunnerConfigCache();
        clearActiveSessionStorage();
        nativeRemoveListener(document, 'visibilitychange', onVisibilityChange);
        nativeRemoveListener(window, 'input', onInputOrChange, true);
        nativeRemoveListener(window, 'change', onInputOrChange, true);
        routeWatcher.stop();
        clickTracker.stop();
        replay?.stop();
        beacon.stop();
        ui.destroy();
        window.location.href = config.returnUrl;
        return;
      }

      activeMission = config.missions[currentIdx];
      mState = loadMissionState(activeMission);
      saveMissionState();

      const nextCfg = normalizeGuardrailConfig(activeMission.guardrailConfig);
      if (nextCfg.autoNavigateStartUrl && activeMission.startUrl.trim()) {
        navigateOrSetup(activeMission.startUrl);
        return;
      }

      stateLocked = false;
      setupMission();
    };

    if (status === 'success') {
      ui.showSuccessFeedback();
      setTimeout(() => {
        if (hasPostModal) {
          ui.showPostMissionModal();
          pendingFinalize = finalize;
        } else {
          void finalize(null, null, []);
        }
      }, 500);
    } else {
      void finalize(null, null, []);
    }
  };

  let pendingFinalize:
    | ((
        seqScore: number | null,
        feedbackText: string | null,
        feedbackTags: string[],
      ) => Promise<void>)
    | null = null;

  const collectElementsBySelectors = (raw: string, out: Element[]) => {
    for (const sel of splitTargetAlternatives(raw)) {
      try {
        document.querySelectorAll(sel).forEach((el) => {
          if (
            !el.closest('#utest-root, #utest-picker-root') &&
            isElementVisible(el) &&
            !out.includes(el)
          ) {
            out.push(el);
          }
        });
      } catch {
        // ignore invalid selector
      }
    }
  };

  const getActiveTargetElements = (): Element[] => {
    const out: Element[] = [];
    const cfg = normalizeGuardrailConfig(activeMission.guardrailConfig);
    const nextCp = cfg.checkpoints.find(
      (cp) => !mState.completedCheckpoints.includes(cp.id) && cp.value.trim(),
    );
    if (nextCp) {
      if (
        nextCp.type === 'element_click' ||
        nextCp.type === 'element_visible' ||
        nextCp.type === 'input_filled'
      ) {
        collectElementsBySelectors(nextCp.value, out);
      } else if (nextCp.type === 'click_text') {
        const el = findClickableElementByText(nextCp.value.trim());
        if (el) out.push(el);
      } else if (nextCp.type === 'url_contains') {
        const el = findNavElementForUrl(nextCp.value.trim());
        if (el) out.push(el);
      }
    }

    const val = activeMission.successValue.trim();
    if (val) {
      if (
        activeMission.successType === 'element_click' ||
        activeMission.successType === 'element_visible'
      ) {
        collectElementsBySelectors(val, out);
      } else if (activeMission.successType === 'click_text') {
        const el = findClickableElementByText(val);
        if (el && !out.includes(el)) out.push(el);
      } else if (
        activeMission.successType === 'url_contains' ||
        activeMission.successType === 'url_exact'
      ) {
        const el = findNavElementForUrl(val);
        if (el && !out.includes(el)) out.push(el);
      }
    }
    return out;
  };

  ui = new MissionBarUI(config.isPreview, config.demoAccount, {
    getTargetElements: getActiveTargetElements,
    onPinMoment: ({ note, chip, timestampMs }) => {
      if (config.isPreview) return;
      const body = JSON.stringify({
        sessionToken,
        missionId: activeMission.id,
        note,
        chip,
        pageUrl: getCurrentRouteUrl(),
        timestampMs,
      });
      nativeFetch(`${apiOrigin}/api/public/sessions/pin-note`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        keepalive: true,
      }).catch(() => {
        if (typeof navigator.sendBeacon === 'function') {
          navigator.sendBeacon(
            `${apiOrigin}/api/public/sessions/pin-note`,
            new Blob([body], { type: 'text/plain' }),
          );
        }
      });
    },
    onHintOpened: (source) => {
      sendHintEvent(source);
    },
    onManualComplete: () => {
      tryCompleteMission();
    },
    onGiveUp: () => completeMission('give_up'),
    onReturnToPath: () => {
      const target = guardrail.getLastValidUrl() || activeMission.startUrl || '/';
      window.location.assign(resolveAppUrl(target));
    },
    onResetToStartUrl: () => {
      const target = activeMission.startUrl || '/';
      try {
        const targetUrl = new URL(resolveAppUrl(target));
        if (
          targetUrl.origin === window.location.origin &&
          targetUrl.pathname === window.location.pathname &&
          targetUrl.search === window.location.search
        ) {
          window.location.hash = targetUrl.hash;
          return;
        }
      } catch {
        // fallback below
      }
      window.location.assign(resolveAppUrl(target));
    },
    onStartBriefing: () => {
      const now = Date.now();
      mState.briefingStarted = true;
      mState.startMs = now;
      mState.accumulatedMs = 0;
      mState.resumedAtMs = document.visibilityState === 'hidden' ? 0 : now;
      saveMissionState();
      activateMissionWatchers();
    },
    onAcceptIdleHint: () => {
      sendHintEvent('auto_friction', 'idle_timeout');
    },
    onTriggerVisualHint: () => {
      const cfg = normalizeGuardrailConfig(activeMission.guardrailConfig);
      const fallbackLabel = activeMission.hintText || activeMission.title;

      const nextCp = cfg.checkpoints.find(
        (cp) => !mState.completedCheckpoints.includes(cp.id) && cp.value.trim(),
      );
      if (nextCp) {
        const cpLabel = nextCp.label || fallbackLabel;
        if (
          nextCp.type === 'element_click' ||
          nextCp.type === 'element_visible' ||
          nextCp.type === 'input_filled'
        ) {
          if (ui.triggerSpotlight(nextCp.value, 'selector', cpLabel, true)) return true;
        } else if (nextCp.type === 'click_text') {
          if (ui.triggerSpotlight(nextCp.value, 'click_text', cpLabel, true)) return true;
        } else if (nextCp.type === 'url_contains') {
          if (ui.triggerSpotlight(nextCp.value, 'url', cpLabel, true)) return true;
        }
      }

      const customSel = cfg.visualHintSelector.trim();
      if (customSel && ui.triggerSpotlight(customSel, 'selector', fallbackLabel, true)) {
        return true;
      }

      const successVal = activeMission.successValue.trim();
      if (successVal) {
        if (
          activeMission.successType === 'element_click' ||
          activeMission.successType === 'element_visible'
        ) {
          if (ui.triggerSpotlight(successVal, 'selector', fallbackLabel, true)) return true;
        } else if (activeMission.successType === 'click_text') {
          if (ui.triggerSpotlight(successVal, 'click_text', fallbackLabel, true)) return true;
        } else if (
          activeMission.successType === 'url_contains' ||
          activeMission.successType === 'url_exact'
        ) {
          if (ui.triggerSpotlight(successVal, 'url', fallbackLabel, true)) return true;
        }
      }

      ui.reportSpotlightMiss();
      return false;
    },
    onRestartSinglePreview: () => {
      traceReporter?.reset();
      clearMissionState(activeMission.id);
      mState = loadMissionState(activeMission);
      navigateOrSetup(activeMission.startUrl || '/');
    },
    onExitPreview: () => {
      clearRunnerConfigCache();
      clearActiveSessionStorage();
      clearMissionState(activeMission.id);
      nativeRemoveListener(document, 'visibilitychange', onVisibilityChange);
      nativeRemoveListener(window, 'input', onInputOrChange, true);
      nativeRemoveListener(window, 'change', onInputOrChange, true);
      routeWatcher.stop();
      clickTracker.stop();
      ui.destroy();
      window.close();
    },
    onResetCheckpoints: () => {
      mState.completedCheckpoints = [];
      traceReporter?.reset();
      saveMissionState();
      ui.setCompletedCheckpoints([]);
      evaluateCheckpoints();
      if (config.isPreview) {
        ui.setPreviewDebugStatus(computePreviewDebug());
      }
    },
    onSubmitPostModal: (seq, text, tags) => {
      if (pendingFinalize) {
        const fn = pendingFinalize;
        pendingFinalize = null;
        void fn(seq, text, tags);
      }
    },
  });

  const checkUrlSuccess = (currentUrl: string) => {
    if (stateLocked || !mState.briefingStarted) return;
    const val = activeMission.successValue.trim();
    if (!val) return;
    const routeUrl = normalizeRouteUrl(currentUrl);
    if (activeMission.successType === 'url_exact') {
      const alts = splitTargetAlternatives(val);
      if (alts.some((a) => routeUrl === normalizeRouteUrl(a))) {
        tryCompleteMission();
      }
    } else if (activeMission.successType === 'url_contains') {
      const alts = splitTargetAlternatives(val);
      if (alts.some((a) => currentUrl.includes(a) || routeUrl.includes(a))) {
        tryCompleteMission();
      }
    } else if (activeMission.successType === 'url_regex') {
      try {
        if (new RegExp(val).test(currentUrl) || new RegExp(val).test(routeUrl)) {
          tryCompleteMission();
        }
      } catch {
        // invalid regex
      }
    }
  };

  const checkPassiveSuccess = () => {
    if (stateLocked || !mState.briefingStarted) return;
    const val = activeMission.successValue.trim();
    if (
      activeMission.successType === 'url_exact' ||
      activeMission.successType === 'url_contains' ||
      activeMission.successType === 'url_regex'
    ) {
      checkUrlSuccess(getCurrentFullUrl());
      return;
    }
    if (activeMission.successType === 'element_visible' && val) {
      const alts = splitTargetAlternatives(val);
      const visible = alts.some((sel) => {
        try {
          const matches = document.querySelectorAll(sel);
          return Array.from(matches).some((el) => isElementVisible(el));
        } catch {
          return false;
        }
      });
      if (visible) {
        tryCompleteMission();
      }
    } else if (activeMission.successType === 'text_visible' && val) {
      if (isVisibleTextMatch(val)) {
        tryCompleteMission();
      }
    }
  };

  const activateMissionWatchers = () => {
    stopWatchers();
    guardrail.startIdleWatch(() => mState.usedHint);

    if (activeMission.successType === 'element_visible' && activeMission.successValue) {
      visibilityWatcher.start(activeMission.successValue, () => {
        return tryCompleteMission();
      });
    } else if (activeMission.successType === 'text_visible' && activeMission.successValue) {
      visibilityWatcher.startText(activeMission.successValue, () => {
        return tryCompleteMission();
      });
    }

    const cfg = normalizeGuardrailConfig(activeMission.guardrailConfig);
    if (cfg.checkpoints.length > 0) {
      evaluateCheckpoints();
      checkpointPollTimer = window.setInterval(() => {
        if (!stateLocked && evaluateCheckpoints() && areRequiredCheckpointsDone()) {
          checkPassiveSuccess();
        }
      }, 450);
    }

    if (config.isPreview) {
      ui.setPreviewDebugStatus(computePreviewDebug());
      previewDebugTimer = window.setInterval(() => {
        if (!stateLocked) ui.setPreviewDebugStatus(computePreviewDebug());
      }, 500);
    }

    const currentUrl = getCurrentFullUrl();
    guardrail.checkOffPath(currentUrl);
    checkUrlSuccess(currentUrl);
  };

  const setupMission = () => {
    if (traceMissionId !== activeMission.id) {
      traceMissionId = activeMission.id;
      traceReporter = activeMission.configVersion && (config.isPreview ||
        normalizeGuardrailConfig(activeMission.guardrailConfig).checkpoints.length > 0)
        ? new MissionTraceReporter(sessionToken, apiOrigin, activeMission, fetchWithRetry, config.isPreview)
        : undefined;
      traceReporter?.ready();
    }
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
    if (!stateLocked) traceReporter?.ready();
    if (stateLocked || !mState.briefingStarted) return;
    clickTracker.ensureStarted();
    const cpAdvanced = evaluateCheckpoints();
    guardrail.checkOffPath(nextUrl);
    checkUrlSuccess(nextUrl);
    if (cpAdvanced && areRequiredCheckpointsDone()) {
      checkPassiveSuccess();
    }
  });

  const onInputOrChange = (ev: Event) => {
    if (stateLocked || !mState.briefingStarted) return;
    const path = ev.composedPath?.() ?? [];
    if (
      path.some(
        (n) => n instanceof Element && (n.id === 'utest-root' || n.id === 'utest-picker-root'),
      )
    ) {
      return;
    }
    const target = ev.target as Element | null;
    if (!target) return;
    if (evaluateCheckpoints(undefined, target) && areRequiredCheckpointsDone()) {
      checkPassiveSuccess();
    }
  };
  nativeAddListener(window, 'input', onInputOrChange, true);
  nativeAddListener(window, 'change', onInputOrChange, true);

  const clickTracker = new ClickTracker(
    beacon,
    guardrail,
    {
      getActiveMissionId: () => activeMission.id,
      isTrackingActive: () => !stateLocked && mState.briefingStarted,
      getRailOffsetPx: () => ui.getRailOffsetPx(),
      getTopOffsetPx: () => ui.getTopOffsetPx(),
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
          const cpAdvanced = evaluateCheckpoints(target);

          if (activeMission.successType === 'element_click' && activeMission.successValue) {
            const alts = splitTargetAlternatives(activeMission.successValue);
            const hit = alts.some((sel) => {
              try {
                return Boolean(target.closest(sel));
              } catch {
                return false;
              }
            });
            if (hit) {
              tryCompleteMission();
              return;
            }
          } else if (activeMission.successType === 'click_text' && activeMission.successValue) {
            if (matchesClickText(target, activeMission.successValue)) {
              tryCompleteMission();
              return;
            }
          }

          if (cpAdvanced && areRequiredCheckpointsDone()) {
            checkPassiveSuccess();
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
