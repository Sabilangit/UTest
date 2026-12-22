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

type DiagnosticSeverity = 'error' | 'warning' | 'info';

interface ImportDiagnostic {
  code: string;
  severity: DiagnosticSeverity;
  count: number;
  message: string;
  frames?: string[];
}

interface IndexedNode {
  name: string;
  type: string;
  visible: boolean;
  isTopLevelScreen: boolean;
  overlayPositionType?: string;
}

interface CandidateAction {
  priority: number;
  actionType: ExportedHotspot['actionType'];
  targetId: string | null;
  transitionType: ExportedHotspot['transitionType'];
  wasSwap: boolean;
}

figma.showUI(__html__, { width: 400, height: 540, title: 'UTest Sync' });

class DiagnosticAccumulator {
  private map: Record<
    string,
    { severity: DiagnosticSeverity; count: number; message: string; frames: string[]; seen: Record<string, boolean> }
  > = {};

  add(code: string, severity: DiagnosticSeverity, message: string, frameLabel?: string, inc = 1) {
    let entry = this.map[code];
    if (!entry) {
      entry = { severity, count: 0, message, frames: [], seen: {} };
      this.map[code] = entry;
    }
    entry.count += inc;
    if (frameLabel) {
      const trimmed = frameLabel.slice(0, 240);
      if (!entry.seen[trimmed] && entry.frames.length < 25) {
        entry.seen[trimmed] = true;
        entry.frames.push(trimmed);
      }
    }
  }

  list(): ImportDiagnostic[] {
    const order: Record<DiagnosticSeverity, number> = { error: 0, warning: 1, info: 2 };
    const out: ImportDiagnostic[] = [];
    const keys = Object.keys(this.map);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      const e = this.map[k];
      const item: ImportDiagnostic = {
        code: k,
        severity: e.severity,
        count: e.count,
        message: e.message,
      };
      if (e.frames.length > 0) item.frames = e.frames;
      out.push(item);
    }
    return out.sort((a, b) => order[a.severity] - order[b.severity] || b.count - a.count);
  }
}

function clampPct(val: number): number {
  if (!isFinite(val)) return 0;
  return Math.max(0, Math.min(100, Math.round(val * 1000) / 1000));
}

function sanitizeFigmaNodeId(rawId: string, maxLen = 120): string {
  const id = String(rawId || '');
  if (id.length <= maxLen) return id;
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < id.length; i++) {
    const ch = id.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const hex1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const hex2 = (h2 >>> 0).toString(16).padStart(8, '0');
  const suffix = `#${hex1}${hex2}`;
  return id.slice(0, Math.max(0, maxLen - suffix.length)) + suffix;
}

function mapOverlayPosition(positionType?: string): ExportedHotspot['overlayPosition'] {
  const upper = (positionType || '').toUpperCase();
  if (upper === 'BOTTOM_LEFT' || upper === 'BOTTOM_CENTER' || upper === 'BOTTOM_RIGHT') {
    return 'bottom';
  }
  if (upper === 'TOP_LEFT' || upper === 'TOP_CENTER' || upper === 'TOP_RIGHT') {
    return 'top_left';
  }
  return 'center';
}

function clipHotspotBounds(
  box: PluginRect,
  frameBox: PluginRect,
): { xPct: number; yPct: number; wPct: number; hPct: number } | null {
  const fw = Math.max(1, frameBox.width);
  const fh = Math.max(1, frameBox.height);
  const left = Math.max(frameBox.x, box.x);
  const top = Math.max(frameBox.y, box.y);
  const right = Math.min(frameBox.x + fw, box.x + box.width);
  const bottom = Math.min(frameBox.y + fh, box.y + box.height);
  if (right <= left || bottom <= top) return null;

  const minDim = 0.5;
  const wPct = clampPct(Math.max(minDim, Math.min(100, ((right - left) / fw) * 100)));
  const hPct = clampPct(Math.max(minDim, Math.min(100, ((bottom - top) / fh) * 100)));
  let xPct = clampPct(((left - frameBox.x) / fw) * 100);
  let yPct = clampPct(((top - frameBox.y) / fh) * 100);
  if (xPct + wPct > 100) xPct = clampPct(100 - wPct);
  if (yPct + hPct > 100) yPct = clampPct(100 - hPct);
  return { xPct, yPct, wPct, hPct };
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

function pickBestActionFromReactions(
  reactions: readonly PluginReaction[],
  frameLabel: string,
  nodeLabel: string,
  diag: DiagnosticAccumulator,
): CandidateAction | null {
  const candidates: CandidateAction[] = [];
  let sawUnsupportedTrigger = false;
  let unsupportedTriggerName = '';

  for (let i = 0; i < reactions.length; i++) {
    const r = reactions[i];
    const trig = r.trigger ? r.trigger.type : undefined;
    if (trig && trig !== 'ON_CLICK' && trig !== 'ON_PRESS') {
      sawUnsupportedTrigger = true;
      unsupportedTriggerName = trig;
      continue;
    }
    const actions =
      r.actions && r.actions.length > 0 ? r.actions : r.action ? [r.action] : [];

    for (let j = 0; j < actions.length; j++) {
      const action = actions[j];
      if (!action) continue;

      if (action.type === 'CONDITIONAL') {
        diag.add(
          'conditional_action',
          'warning',
          'Beberapa tombol memakai Conditional (Figma Variables) yang tidak dapat dijalankan di UTest. Buat aksi langsung Navigate to / Open overlay atau atur target di Kanvas.',
          `${frameLabel}: ${nodeLabel}`,
        );
        continue;
      }

      if (action.navigation === 'NAVIGATE') {
        if (!action.destinationId) {
          diag.add(
            'broken_destination_in_figma',
            'warning',
            'Ada interaksi Navigate/Overlay di Figma yang tujuannya kosong atau terhapus. Perbaiki link di Figma atau atur ulang lewat Perbaiki Semua.',
            `${frameLabel}: ${nodeLabel}`,
          );
          continue;
        }
        candidates.push({
          priority: 5,
          actionType: 'navigate',
          targetId: action.destinationId,
          transitionType: mapTransition(
            action.transition ? action.transition.type : undefined,
            action.transition ? action.transition.direction : undefined,
          ),
          wasSwap: false,
        });
      } else if (action.navigation === 'OVERLAY') {
        if (!action.destinationId) {
          diag.add(
            'broken_destination_in_figma',
            'warning',
            'Ada interaksi Navigate/Overlay di Figma yang tujuannya kosong atau terhapus. Perbaiki link di Figma atau atur ulang lewat Perbaiki Semua.',
            `${frameLabel}: ${nodeLabel}`,
          );
          continue;
        }
        candidates.push({
          priority: 4,
          actionType: 'overlay',
          targetId: action.destinationId,
          transitionType: mapTransition(
            action.transition ? action.transition.type : undefined,
            action.transition ? action.transition.direction : undefined,
          ),
          wasSwap: false,
        });
      } else if (action.navigation === 'SWAP') {
        if (!action.destinationId) {
          diag.add(
            'broken_destination_in_figma',
            'warning',
            'Ada interaksi Navigate/Overlay di Figma yang tujuannya kosong atau terhapus. Perbaiki link di Figma atau atur ulang lewat Perbaiki Semua.',
            `${frameLabel}: ${nodeLabel}`,
          );
          continue;
        }
        candidates.push({
          priority: 3,
          actionType: 'overlay',
          targetId: action.destinationId,
          transitionType: mapTransition(
            action.transition ? action.transition.type : undefined,
            action.transition ? action.transition.direction : undefined,
          ),
          wasSwap: true,
        });
      } else if (action.navigation === 'BACK' || action.type === 'BACK') {
        candidates.push({
          priority: 2,
          actionType: 'back',
          targetId: null,
          transitionType: mapTransition(
            action.transition ? action.transition.type : undefined,
            action.transition ? action.transition.direction : undefined,
          ),
          wasSwap: false,
        });
      } else if (action.navigation === 'CLOSE' || action.type === 'CLOSE') {
        candidates.push({
          priority: 1,
          actionType: 'close_overlay',
          targetId: null,
          transitionType: mapTransition(
            action.transition ? action.transition.type : undefined,
            action.transition ? action.transition.direction : undefined,
          ),
          wasSwap: false,
        });
      } else if (
        action.type === 'NODE' &&
        action.destinationId &&
        action.navigation !== 'SCROLL_TO' &&
        action.navigation !== 'CHANGE_TO'
      ) {
        candidates.push({
          priority: 5,
          actionType: 'navigate',
          targetId: action.destinationId,
          transitionType: mapTransition(
            action.transition ? action.transition.type : undefined,
            action.transition ? action.transition.direction : undefined,
          ),
          wasSwap: false,
        });
      }
    }
  }

  if (candidates.length === 0) {
    if (sawUnsupportedTrigger) {
      diag.add(
        'trigger_unsupported',
        'warning',
        `Interaksi non-klik (mis. ${unsupportedTriggerName}) dilewati karena UTest berbasis klik. Ubah trigger ke On click di Figma atau gambar hotspot manual di Kanvas.`,
        `${frameLabel}: ${nodeLabel}`,
      );
    } else {
      let hasLocalOnly = false;
      for (let i = 0; i < reactions.length; i++) {
        const r = reactions[i];
        const trig = r.trigger ? r.trigger.type : undefined;
        if (trig && trig !== 'ON_CLICK' && trig !== 'ON_PRESS') continue;
        const actions =
          r.actions && r.actions.length > 0 ? r.actions : r.action ? [r.action] : [];
        for (let j = 0; j < actions.length; j++) {
          const a = actions[j];
          if (
            a &&
            (a.type === 'URL' || a.navigation === 'SCROLL_TO' || a.navigation === 'CHANGE_TO')
          ) {
            hasLocalOnly = true;
          }
        }
      }
      if (hasLocalOnly) {
        diag.add(
          'action_unsupported',
          'info',
          'Aksi lokal (Change to / Scroll to / Open link) tidak dikonversi jadi perpindahan screen.',
          `${frameLabel}: ${nodeLabel}`,
        );
      }
    }
    return null;
  }

  candidates.sort((a, b) => b.priority - a.priority);
  const best = candidates[0];
  if (candidates.length > 1) {
    diag.add(
      'multi_action_prioritized',
      'info',
      'Beberapa tombol memiliki lebih dari 1 aksi navigasi (mis. Close + Navigate); UTest memprioritaskan Navigate/Overlay.',
      `${frameLabel}: ${nodeLabel}`,
    );
  }
  if (best.wasSwap) {
    diag.add(
      'swap_overlay_mapped',
      'info',
      'Aksi Swap overlay dipetakan sebagai Overlay agar menimpa layar dasar dengan benar. Verifikasi di tab Uji Live.',
      `${frameLabel}: ${nodeLabel}`,
    );
  }
  return best;
}

function collectPageFrames(
  nodes: readonly PluginSceneNode[],
  diag?: DiagnosticAccumulator,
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
      collectPageFrames(child.children, diag, out, depth + 1);
    } else if (child.type === 'GROUP' && child.children && diag) {
      let hasInnerFrames = false;
      for (let j = 0; j < child.children.length; j++) {
        const inner = child.children[j];
        if (inner && inner.visible && (inner.type === 'FRAME' || inner.type === 'COMPONENT')) {
          hasInnerFrames = true;
          break;
        }
      }
      if (hasInnerFrames) {
        diag.add(
          'nested_container_skipped',
          'info',
          'Ada frame di dalam GROUP tingkat halaman yang tidak ikut diimpor. Keluarkan frame dari GROUP (atau pakai SECTION) jika itu adalah screen prototype.',
          child.name || 'GROUP',
        );
      }
    }
  }
  return out;
}

function indexTree(
  nodes: readonly PluginSceneNode[],
  topLevelMap: Record<string, boolean>,
  nodeIndex: Record<string, IndexedNode>,
) {
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    if (!node) continue;
    nodeIndex[node.id] = {
      name: node.name || node.type || 'Layer',
      type: node.type,
      visible: node.visible,
      isTopLevelScreen: Boolean(topLevelMap[node.id]),
      overlayPositionType: node.overlayPositionType,
    };
    if (node.children) {
      indexTree(node.children, topLevelMap, nodeIndex);
    }
  }
}

function collectHotspots(
  node: PluginSceneNode,
  screenId: string,
  frameLabel: string,
  frameBox: PluginRect,
  out: ExportedHotspot[],
  diag: DiagnosticAccumulator,
  nodeIndex: Record<string, IndexedNode>,
  selectedSet: Record<string, boolean>,
) {
  if (!node.visible) return;
  const isRoot = node.id === screenId;
  const box = node.absoluteBoundingBox;
  const nodeLabel = (node.name || 'Hotspot').slice(0, 160);

  if (box && box.width > 0 && box.height > 0 && node.reactions && node.reactions.length > 0) {
    const best = pickBestActionFromReactions(node.reactions, frameLabel, nodeLabel, diag);
    if (best) {
      const bounds = isRoot
        ? { xPct: 0, yPct: 0, wPct: 100, hPct: 100 }
        : clipHotspotBounds(box, frameBox);
      if (!bounds) {
        diag.add(
          'off_frame_hotspot',
          'warning',
          'Ada hotspot yang berada di luar batas frame (mis. carousel horizontal atau layer ter-clip) sehingga dilewati agar impor tidak gagal.',
          `${frameLabel}: ${nodeLabel}`,
        );
      } else {
        const targetInfo = best.targetId ? nodeIndex[best.targetId] : undefined;
        if (best.targetId && targetInfo && !targetInfo.isTopLevelScreen) {
          diag.add(
            'target_not_imported',
            'warning',
            targetInfo.visible
              ? 'Target hotspot bukan frame screen top-level (mis. sub-frame, GROUP, atau varian COMPONENT_SET). Jadikan frame top-level di Figma agar dapat dituju.'
              : 'Target hotspot mengarah ke frame yang disembunyikan (hidden) di Figma sehingga tidak ikut diimpor.',
            `${frameLabel}: ${nodeLabel} → ${targetInfo.name}`,
          );
        } else if (best.targetId && targetInfo && !selectedSet[best.targetId]) {
          diag.add(
            'target_not_imported',
            'warning',
            'Target hotspot berada di luar seleksi frame saat ini sehingga tidak ikut diekspor.',
            `${frameLabel}: ${nodeLabel} → ${targetInfo.name}`,
          );
        }

        const overlayPosition: ExportedHotspot['overlayPosition'] =
          best.actionType === 'overlay'
            ? mapOverlayPosition(targetInfo ? targetInfo.overlayPositionType : undefined)
            : 'center';

        out.push({
          screenFigmaNodeId: sanitizeFigmaNodeId(screenId),
          figmaNodeId: sanitizeFigmaNodeId(node.id),
          label: nodeLabel,
          xPct: bounds.xPct,
          yPct: bounds.yPct,
          wPct: bounds.wPct,
          hPct: bounds.hPct,
          actionType: best.actionType,
          targetFigmaNodeId: best.targetId ? sanitizeFigmaNodeId(best.targetId) : null,
          transitionType: best.transitionType,
          overlayPosition,
        });

        if (isRoot) {
          diag.add(
            'root_frame_hotspot',
            'info',
            'Interaksi klik pada root frame (mis. splash/intro tap-anywhere) diimpor sebagai hotspot layar penuh di belakang tombol anak.',
            frameLabel,
          );
        }
      }
    }
  }

  // Recurse AFTER pushing parent/root hotspot so child buttons render above it
  if (node.children) {
    for (let i = 0; i < node.children.length; i++) {
      collectHotspots(
        node.children[i],
        screenId,
        frameLabel,
        frameBox,
        out,
        diag,
        nodeIndex,
        selectedSet,
      );
    }
  }
}

async function extractCurrentPage() {
  const page = figma.currentPage;
  if (page.loadAsync) await page.loadAsync();

  const diag = new DiagnosticAccumulator();
  const allPageFrames = collectPageFrames(page.children, diag);
  const selectedFrames = collectPageFrames(page.selection);
  const usingSelection = selectedFrames.length > 0;
  const rawFrames = usingSelection ? selectedFrames : allPageFrames;

  if (rawFrames.length === 0) {
    figma.ui.postMessage({
      type: 'ERROR',
      message: 'Tidak ada Frame pada halaman aktif atau seleksi.',
    });
    return;
  }

  if (usingSelection && allPageFrames.length > selectedFrames.length) {
    diag.add(
      'partial_selection',
      'warning',
      `Hanya ${selectedFrames.length} dari ${allPageFrames.length} frame halaman yang diseleksi. Jika ini tidak disengaja, tekan Esc di Figma lalu jalankan ulang untuk seluruh halaman.`,
    );
  }

  // Warn if user accidentally selected nested inner frames (e.g. an Auto-Layout button)
  if (usingSelection) {
    for (let i = 0; i < selectedFrames.length; i++) {
      const f = selectedFrames[i];
      if (f.parent && f.parent.type !== 'PAGE' && f.parent.type !== 'SECTION') {
        diag.add(
          'partial_selection',
          'warning',
          'Frame yang diseleksi tampak berada di dalam frame lain (bukan screen top-level). Batalkan seleksi (Esc) untuk mengekspor screen utama.',
          f.name || 'Frame',
        );
      }
    }
  }

  const startIds: Record<string, boolean> = {};
  const flowStartFigmaNodeIds: string[] = [];
  const rawStarts = page.flowStartingPoints || [];
  for (let i = 0; i < rawStarts.length; i++) {
    if (rawStarts[i].nodeId) {
      startIds[rawStarts[i].nodeId] = true;
      flowStartFigmaNodeIds.push(sanitizeFigmaNodeId(rawStarts[i].nodeId));
    }
  }

  const frames = rawFrames.slice().sort((a, b) => {
    const aStart = startIds[a.id] ? 0 : 1;
    const bStart = startIds[b.id] ? 0 : 1;
    if (aStart !== bStart) return aStart - bStart;
    const ab = a.absoluteBoundingBox!;
    const bb = b.absoluteBoundingBox!;
    return Math.abs(ab.y - bb.y) < 120 ? ab.x - bb.x : ab.y - bb.y;
  });

  const topLevelMap: Record<string, boolean> = {};
  for (let i = 0; i < allPageFrames.length; i++) topLevelMap[allPageFrames[i].id] = true;
  const selectedSet: Record<string, boolean> = {};
  for (let i = 0; i < frames.length; i++) selectedSet[frames[i].id] = true;

  const nodeIndex: Record<string, IndexedNode> = {};
  indexTree(page.children, topLevelMap, nodeIndex);

  // Phase 1: extract hotspots first so overlay targets can be exported as transparent PNG
  const hotspots: ExportedHotspot[] = [];
  for (let i = 0; i < frames.length; i++) {
    const frame = frames[i];
    collectHotspots(
      frame,
      frame.id,
      frame.name || `Screen ${i + 1}`,
      frame.absoluteBoundingBox!,
      hotspots,
      diag,
      nodeIndex,
      selectedSet,
    );
  }

  const overlayTargetMap: Record<string, boolean> = {};
  for (let i = 0; i < hotspots.length; i++) {
    if (hotspots[i].actionType === 'overlay' && hotspots[i].targetFigmaNodeId) {
      overlayTargetMap[hotspots[i].targetFigmaNodeId!] = true;
    }
  }

  // Phase 2: export frame images (PNG for overlays, JPG for regular frames)
  const screens: ExportedScreen[] = [];
  const skippedFrames: { name: string; reason: string }[] = [];
  // Keep raw bytes <= 2.5 MB so base64 JSON stays safely under serverless 4.5 MB request caps
  const MAX_SCREEN_BYTES = 2.5 * 1024 * 1024;
  const exportScales = [1.5, 1, 0.75, 0.5];

  for (let i = 0; i < frames.length; i++) {
    const frame = frames[i];
    const box = frame.absoluteBoundingBox!;
    const safeId = sanitizeFigmaNodeId(frame.id);
    const isOverlay = Boolean(overlayTargetMap[safeId]);
    const exportFormat: 'PNG' | 'JPG' = isOverlay ? 'PNG' : 'JPG';
    const mimeType: 'image/png' | 'image/jpeg' = isOverlay ? 'image/png' : 'image/jpeg';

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
          format: exportFormat,
          constraint: { type: 'SCALE', value: exportScales[s] },
        });
        if (candidate.length > 0 && candidate.length <= MAX_SCREEN_BYTES) {
          bytes = candidate;
          break;
        }
      }
      // Fallback PNG -> JPG only if overlay PNG exceeds 2.5 MB even at 0.5x
      if (!bytes && exportFormat === 'PNG') {
        for (let s = 1; s < exportScales.length; s++) {
          const candidate = await frame.exportAsync({
            format: 'JPG',
            constraint: { type: 'SCALE', value: exportScales[s] },
          });
          if (candidate.length > 0 && candidate.length <= MAX_SCREEN_BYTES) {
            bytes = candidate;
            break;
          }
        }
      }
    } catch {
      skippedFrames.push({ name: frame.name || `Screen ${i + 1}`, reason: 'gagal render di Figma' });
      continue;
    }

    if (!bytes || bytes.length === 0 || bytes.length > MAX_SCREEN_BYTES) {
      skippedFrames.push({
        name: frame.name || `Screen ${i + 1}`,
        reason: 'ukuran > 2.5 MB (perkecil frame / gambar raster)',
      });
      continue;
    }

    const rawW = Math.round(box.width);
    const rawH = Math.round(box.height);
    const width = Math.max(1, Math.min(4096, rawW));
    const height = Math.max(1, Math.min(16000, rawH));
    if (width !== rawW || height !== rawH) {
      diag.add(
        'dimension_clamped',
        'info',
        'Dimensi frame melebihi batas (lebar 4096px / tinggi 16000px) dan disesuaikan otomatis.',
        `${frame.name || `Screen ${i + 1}`} (${rawW}×${rawH})`,
      );
    }

    const scrollDirection: 'none' | 'vertical' =
      frame.overflowDirection === 'VERTICAL' ||
      frame.overflowDirection === 'BOTH'
        ? 'vertical'
        : 'none';

    const actualMime: 'image/png' | 'image/jpeg' =
      bytes[0] === 0x89 && bytes[1] === 0x50 ? 'image/png' : mimeType === 'image/png' ? 'image/jpeg' : mimeType;

    screens.push({
      figmaNodeId: safeId,
      name: (frame.name || `Screen ${i + 1}`).slice(0, 200),
      orderIndex: screens.length + 1,
      width,
      height,
      scrollDirection,
      fixedTopPx: 0,
      fixedBottomPx: 0,
      mimeType: actualMime,
      imageBase64: figma.base64Encode(bytes),
    });
  }

  if (skippedFrames.length > 0) {
    diag.add(
      'oversize_frame',
      'error',
      'Sebagian frame gagal diekspor dari Figma sehingga dilewati. Kecilkan ukuran frame atau kurangi gambar raster berat.',
      undefined,
      skippedFrames.length,
    );
    for (let i = 0; i < skippedFrames.length; i++) {
      diag.add(
        'oversize_frame',
        'error',
        'Sebagian frame gagal diekspor dari Figma sehingga dilewati. Kecilkan ukuran frame atau kurangi gambar raster berat.',
        `${skippedFrames[i].name} (${skippedFrames[i].reason})`,
        0,
      );
    }
  }

  if (screens.length === 0) {
    figma.ui.postMessage({
      type: 'ERROR',
      message:
        skippedFrames.length > 0
          ? `Semua frame gagal diekspor (${skippedFrames.map((f) => `${f.name}: ${f.reason}`).join(', ')}).`
          : 'Tidak ada frame yang berhasil diekspor.',
    });
    return;
  }

  const exportedScreenMap: Record<string, boolean> = {};
  for (let i = 0; i < screens.length; i++) exportedScreenMap[screens[i].figmaNodeId] = true;
  const exportedHotspots = hotspots.filter((h) => exportedScreenMap[h.screenFigmaNodeId]);

  figma.ui.postMessage({
    type: 'EXTRACTED',
    bundle: {
      figmaFileKey: figma.fileKey || null,
      figmaFileName: `${figma.root.name} (${page.name})`,
      flowStartFigmaNodeIds,
      diagnostics: diag.list(),
      screens,
      hotspots: exportedHotspots,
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
