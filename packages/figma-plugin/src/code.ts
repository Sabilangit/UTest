interface ExportedScreen {
  figmaNodeId: string;
  name: string;
  orderIndex: number;
  width: number;
  height: number;
  scrollDirection: 'none' | 'vertical';
  fixedTopPx: number;
  fixedBottomPx: number;
  mimeType: 'image/jpeg' | 'image/png';
  imageBase64: string;
}

interface ExportedHotspot {
  screenFigmaNodeId: string;
  figmaNodeId: string;
  label: string;
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  actionType: 'navigate' | 'overlay' | 'back' | 'close_overlay';
  targetFigmaNodeId: string | null;
  transitionType: 'instant' | 'dissolve' | 'slide_left' | 'slide_right' | 'slide_up' | 'slide_down';
  overlayPosition: 'center' | 'bottom' | 'top_left';
}

figma.showUI(__html__, { width: 380, height: 480, title: 'UTest Sync' });

function clampPct(val: number): number {
  if (!isFinite(val)) return 0;
  return Math.max(0, Math.min(100, Math.round(val * 1000) / 1000));
}

function mapTransition(type?: string, direction?: string): ExportedHotspot['transitionType'] {
  if (!type || type === 'INSTANT') return 'instant';
  if (type === 'DISSOLVE' || type === 'SMART_ANIMATE') return 'dissolve';
  if (type === 'MOVE_IN' || type === 'PUSH' || type === 'SLIDE_IN') {
    if (direction === 'RIGHT') return 'slide_right';
    if (direction === 'TOP') return 'slide_down';
    if (direction === 'BOTTOM') return 'slide_up';
    return 'slide_left';
  }
  return 'dissolve';
}

function resolveNavigationAction(
  action: PluginAction | null | undefined,
): {
  actionType: ExportedHotspot['actionType'];
  targetId: string | null;
  transitionType: ExportedHotspot['transitionType'];
} | null {
  if (!action) return null;

  let actionType: ExportedHotspot['actionType'] | null = null;
  let targetId: string | null = action.destinationId || null;

  if ((action.navigation === 'NAVIGATE' || action.navigation === 'SWAP') && targetId) {
    actionType = 'navigate';
  } else if (action.navigation === 'OVERLAY' && targetId) {
    actionType = 'overlay';
  } else if (action.navigation === 'BACK' || action.type === 'BACK') {
    actionType = 'back';
    targetId = null;
  } else if (action.navigation === 'CLOSE' || action.type === 'CLOSE') {
    actionType = 'close_overlay';
    targetId = null;
  } else if (
    action.type === 'NODE' &&
    targetId &&
    action.navigation !== 'SCROLL_TO' &&
    action.navigation !== 'CHANGE_TO'
  ) {
    actionType = 'navigate';
  }

  if (!actionType) return null;
  return {
    actionType,
    targetId,
    transitionType: mapTransition(
      action.transition ? action.transition.type : undefined,
      action.transition ? action.transition.direction : undefined,
    ),
  };
}

function collectPageFrames(
  nodes: readonly PluginSceneNode[],
  out: PluginSceneNode[] = [],
  depth = 0,
): PluginSceneNode[] {
  if (depth > 5) return out;
  for (let i = 0; i < nodes.length; i++) {
    const child = nodes[i];
    if (!child || !child.visible) continue;
    const box = child.absoluteBoundingBox;
    if (
      (child.type === 'FRAME' || child.type === 'COMPONENT') &&
      box &&
      box.width > 0 &&
      box.height > 0
    ) {
      out.push(child);
    } else if (child.type === 'SECTION' && child.children) {
      collectPageFrames(child.children, out, depth + 1);
    }
  }
  return out;
}

function collectHotspots(
  node: PluginSceneNode,
  screenId: string,
  frameBox: { x: number; y: number; width: number; height: number },
  out: ExportedHotspot[],
) {
  if (!node.visible) return;
  const box = node.absoluteBoundingBox;
  if (box && node.id !== screenId && box.width > 0 && box.height > 0 && node.reactions) {
    let added = false;
    for (let i = 0; i < node.reactions.length; i++) {
      const r = node.reactions[i];
      const trig = r.trigger ? r.trigger.type : undefined;
      if (trig && trig !== 'ON_CLICK' && trig !== 'ON_PRESS') continue;
      const actions =
        r.actions && r.actions.length > 0 ? r.actions : r.action ? [r.action] : [];

      for (let j = 0; j < actions.length; j++) {
        const resolved = resolveNavigationAction(actions[j]);
        if (!resolved) continue;

        const fw = Math.max(1, frameBox.width);
        const fh = Math.max(1, frameBox.height);
        const xPct = clampPct(((box.x - frameBox.x) / fw) * 100);
        const yPct = clampPct(((box.y - frameBox.y) / fh) * 100);
        const wPct = clampPct(Math.min(100 - xPct, Math.max(0.5, (box.width / fw) * 100)));
        const hPct = clampPct(Math.min(100 - yPct, Math.max(0.5, (box.height / fh) * 100)));

        out.push({
          screenFigmaNodeId: screenId,
          figmaNodeId: node.id,
          label: (node.name || 'Hotspot').slice(0, 160),
          xPct,
          yPct,
          wPct,
          hPct,
          actionType: resolved.actionType,
          targetFigmaNodeId: resolved.targetId,
          transitionType: resolved.transitionType,
          overlayPosition: 'center',
        });
        added = true;
        break;
      }
      if (added) break;
    }
  }

  if (node.children) {
    for (let i = 0; i < node.children.length; i++) {
      collectHotspots(node.children[i], screenId, frameBox, out);
    }
  }
}

async function extractCurrentPage() {
  const page = figma.currentPage;
  if (page.loadAsync) await page.loadAsync();

  const selectedFrames = collectPageFrames(page.selection);
  const rawFrames =
    selectedFrames.length > 0 ? selectedFrames : collectPageFrames(page.children);

  if (rawFrames.length === 0) {
    figma.ui.postMessage({
      type: 'ERROR',
      message: 'Tidak ada Frame pada halaman aktif atau seleksi.',
    });
    return;
  }

  const startIds = new Set(
    (page.flowStartingPoints || []).map((f) => f.nodeId),
  );

  const frames = rawFrames.sort((a, b) => {
    const aStart = startIds.has(a.id) ? 0 : 1;
    const bStart = startIds.has(b.id) ? 0 : 1;
    if (aStart !== bStart) return aStart - bStart;
    const ab = a.absoluteBoundingBox!;
    const bb = b.absoluteBoundingBox!;
    return Math.abs(ab.y - bb.y) < 120 ? ab.x - bb.x : ab.y - bb.y;
  });

  const screens: ExportedScreen[] = [];
  const hotspots: ExportedHotspot[] = [];
  const skippedFrames: { name: string; reason: string }[] = [];
  const MAX_SCREEN_BYTES = 2.9 * 1024 * 1024;
  const exportScales = [1.5, 1, 0.75, 0.5];

  for (let i = 0; i < frames.length; i++) {
    const frame = frames[i];
    const box = frame.absoluteBoundingBox!;
    figma.ui.postMessage({
      type: 'PROGRESS',
      current: i + 1,
      total: frames.length,
      label: `Mengekspor ${frame.name}...`,
    });

    if (!frame.exportAsync) {
      skippedFrames.push({ name: frame.name || `Screen ${i + 1}`, reason: 'tidak dapat diekspor' });
      continue;
    }

    let bytes: Uint8Array | null = null;
    try {
      for (let s = 0; s < exportScales.length; s++) {
        const candidate = await frame.exportAsync({
          format: 'JPG',
          constraint: { type: 'SCALE', value: exportScales[s] },
        });
        if (candidate.length > 0 && candidate.length <= MAX_SCREEN_BYTES) {
          bytes = candidate;
          break;
        }
        // Keep last candidate only if it fits server limit; otherwise keep downscaling
        if (s === 0 && candidate.length <= 1.5 * 1024 * 1024) {
          bytes = candidate;
          break;
        }
      }
    } catch {
      skippedFrames.push({ name: frame.name || `Screen ${i + 1}`, reason: 'gagal render di Figma' });
      continue;
    }

    if (!bytes || bytes.length === 0 || bytes.length > MAX_SCREEN_BYTES) {
      skippedFrames.push({ name: frame.name || `Screen ${i + 1}`, reason: 'ukuran > 3 MB' });
      continue;
    }

    const scrollDirection: 'none' | 'vertical' =
      frame.overflowDirection === 'VERTICAL' ||
      frame.overflowDirection === 'BOTH'
        ? 'vertical'
        : 'none';

    screens.push({
      figmaNodeId: frame.id,
      name: (frame.name || `Screen ${i + 1}`).slice(0, 200),
      orderIndex: screens.length + 1,
      width: Math.max(100, Math.round(box.width)),
      height: Math.max(100, Math.round(box.height)),
      scrollDirection,
      fixedTopPx: 0,
      fixedBottomPx: 0,
      mimeType: 'image/jpeg',
      imageBase64: figma.base64Encode(bytes),
    });

    collectHotspots(frame, frame.id, box, hotspots);
  }

  if (screens.length === 0) {
    figma.ui.postMessage({
      type: 'ERROR',
      message:
        skippedFrames.length > 0
          ? `Semua frame gagal diekspor (${skippedFrames.map((f) => `${f.name}: ${f.reason}`).slice(0, 3).join(', ')}).`
          : 'Tidak ada frame yang berhasil diekspor.',
    });
    return;
  }

  figma.ui.postMessage({
    type: 'EXTRACTED',
    bundle: {
      figmaFileKey: figma.fileKey || null,
      figmaFileName: `${figma.root.name} (${page.name})`,
      screens,
      hotspots,
    },
    skippedFrames,
  });
}

async function loadSavedPrefs() {
  if (!figma.clientStorage) return;
  try {
    const prefs = await figma.clientStorage.getAsync('utest_prefs');
    if (prefs && typeof prefs === 'object') {
      figma.ui.postMessage({ type: 'PREFS', prefs });
    }
  } catch {
    // Ignore storage errors
  }
}

figma.ui.onmessage = (msg) => {
  if (msg.type === 'LOAD_PREFS') {
    loadSavedPrefs().catch(() => {});
    return;
  }
  if (msg.type === 'SAVE_PREFS' && figma.clientStorage) {
    figma.clientStorage.setAsync('utest_prefs', {
      serverUrl: typeof msg.serverUrl === 'string' ? msg.serverUrl : '',
      syncMode: msg.syncMode === 'replace' ? 'replace' : 'merge',
    }).catch(() => {});
    return;
  }
  if (msg.type === 'EXTRACT') {
    extractCurrentPage().catch((err) => {
      figma.ui.postMessage({
        type: 'ERROR',
        message: err && err.message ? String(err.message) : 'Gagal mengekstrak frame.',
      });
    });
  }
};
