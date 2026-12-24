import {
  FigmaDiagnosticAccumulator,
  clipHotspotBounds,
  figmaRgbaToCss,
  mapFigmaOverlayPosition,
  sanitizeFigmaNodeId,
} from '../../shared/src/utils/prototype.js';
import {
  inferInitialVariablesFromActions,
  normalizeFigmaExpression,
} from '../../shared/src/utils/prototype-variables.js';
import type {
  FigmaImportDiagnostic,
  PrototypeActionPayload,
  PrototypeActionStep,
  PrototypeActionType,
  PrototypeFixedLayerMeta,
  PrototypeInteractiveInstanceMeta,
  PrototypeNestedScrollLayerMeta,
  PrototypeOverlayPosition,
  PrototypeScreenKind,
  PrototypeScreenMeta,
  PrototypeScrollDirection,
  PrototypeTransitionType,
  PrototypeTriggerConfig,
  PrototypeTriggerType,
  PrototypeVariableBindingMeta,
  PrototypeVariableModesMap,
  PrototypeVariableValue,
} from '../../shared/src/types/index.js';

interface ExportedScreen {
  figmaNodeId: string;
  name: string;
  orderIndex: number;
  width: number;
  height: number;
  scrollDirection: PrototypeScrollDirection;
  fixedTopPx: number;
  fixedBottomPx: number;
  screenKind: PrototypeScreenKind;
  screenMeta: PrototypeScreenMeta;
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
  zIndex: number;
  triggerType: PrototypeTriggerType;
  triggerConfig: PrototypeTriggerConfig;
  actionType: PrototypeActionType;
  actionPayload: PrototypeActionPayload;
  targetFigmaNodeId: string | null;
  transitionType: PrototypeTransitionType;
  overlayPosition: PrototypeOverlayPosition;
}

interface IndexedNode {
  node: PluginSceneNode;
  name: string;
  type: string;
  visible: boolean;
  isTopLevelScreen: boolean;
  pageId: string;
  pageName: string;
  sectionId?: string;
  overlayPositionType?: PrototypeOverlayPosition;
  overlayCloseOutside?: boolean;
  overlayBackdropColor?: string | null;
}

interface PluginIndex {
  nodeById: Map<string, IndexedNode>;
  topLevelFramesById: Map<
    string,
    { node: PluginSceneNode; pageId: string; pageName: string; sectionId?: string; viewportHeight?: number }
  >;
  sectionToFirstFrameId: Map<string, string>;
  componentById: Map<string, PluginSceneNode>;
  componentSetByComponentId: Map<string, PluginSceneNode>;
  masterNodeById: Map<string, { node: PluginSceneNode; ownerComponentId: string }>;
}

interface InstanceChainEntry {
  instanceNodeId: string;
  componentId: string;
  box: PluginRect;
  zIndex: number;
}

figma.showUI(__html__, { width: 400, height: 540, title: 'UTest Sync' });

function hasPositiveBounds(node: PluginSceneNode | null | undefined): node is PluginSceneNode & { absoluteBoundingBox: PluginRect } {
  return Boolean(
    node &&
      node.visible &&
      node.absoluteBoundingBox &&
      node.absoluteBoundingBox.width > 0 &&
      node.absoluteBoundingBox.height > 0,
  );
}

function mapTransition(type?: string, direction?: string): PrototypeTransitionType {
  if (!type || type === 'INSTANT') return 'instant';
  if (type === 'DISSOLVE' || type === 'SMART_ANIMATE') return 'dissolve';
  if (type === 'MOVE_IN' || type === 'PUSH' || type === 'SLIDE_IN' || type === 'MOVE_OUT' || type === 'SLIDE_OUT') {
    if (direction === 'RIGHT') return 'slide_right';
    if (direction === 'TOP') return 'slide_down';
    if (direction === 'BOTTOM') return 'slide_up';
    return 'slide_left';
  }
  return 'dissolve';
}

function mapScrollDirection(overflowDirection?: string): PrototypeScrollDirection {
  if (overflowDirection === 'VERTICAL' || overflowDirection === 'VERTICAL_SCROLLING') return 'vertical';
  if (overflowDirection === 'HORIZONTAL' || overflowDirection === 'HORIZONTAL_SCROLLING') return 'horizontal';
  if (overflowDirection === 'BOTH' || overflowDirection === 'HORIZONTAL_AND_VERTICAL_SCROLLING') return 'both';
  return 'none';
}

function normalizeDurationMs(raw: number | undefined, defaultMs = 0): number {
  if (typeof raw !== 'number' || !isFinite(raw) || raw < 0) return defaultMs;
  if (raw === 0) return 0;
  return raw < 30 ? Math.round(raw * 1000) : Math.round(raw);
}

function normalizeTriggerType(raw?: string): PrototypeTriggerType | null {
  switch ((raw || 'ON_CLICK').toUpperCase()) {
    case 'ON_CLICK':
      return 'on_click';
    case 'ON_PRESS':
      return 'on_press';
    case 'ON_HOVER':
      return 'on_hover';
    case 'MOUSE_ENTER':
      return 'mouse_enter';
    case 'MOUSE_LEAVE':
      return 'mouse_leave';
    case 'MOUSE_DOWN':
      return 'mouse_down';
    case 'MOUSE_UP':
      return 'mouse_up';
    case 'TOUCH_DOWN':
      return 'touch_down';
    case 'TOUCH_UP':
      return 'touch_up';
    case 'AFTER_TIMEOUT':
      return 'after_timeout';
    case 'ON_DRAG':
      return 'on_drag';
    case 'ON_KEY_DOWN':
      return 'on_key_down';
    default:
      return null;
  }
}

function extractOverlayMeta(node: PluginSceneNode): {
  overlayPositionType?: PrototypeOverlayPosition;
  overlayCloseOutside?: boolean;
  overlayBackdropColor?: string | null;
} {
  const pos = node.overlayPositionType ? mapFigmaOverlayPosition(node.overlayPositionType) : undefined;
  const closeOutside =
    node.overlayBackgroundInteraction !== undefined
      ? node.overlayBackgroundInteraction === 'CLOSE_ON_CLICK_OUTSIDE'
      : true;
  let backdropColor: string | null = null;
  if (node.overlayBackground && node.overlayBackground.type === 'SOLID_COLOR' && node.overlayBackground.color) {
    backdropColor = figmaRgbaToCss(node.overlayBackground.color);
  }
  return {
    ...(pos ? { overlayPositionType: pos } : {}),
    overlayCloseOutside: closeOutside,
    overlayBackdropColor: backdropColor,
  };
}

interface CollectedFrame {
  node: PluginSceneNode;
  sectionId?: string;
}

function collectPageFrames(
  nodes: readonly PluginSceneNode[],
  out: CollectedFrame[] = [],
  depth = 0,
  sectionId?: string,
): CollectedFrame[] {
  if (depth > 12) return out;
  for (let i = 0; i < nodes.length; i++) {
    const child = nodes[i];
    if (!child || !child.visible) continue;
    if (
      (child.type === 'FRAME' || child.type === 'COMPONENT' || child.type === 'INSTANCE') &&
      hasPositiveBounds(child)
    ) {
      out.push(sectionId ? { node: child, sectionId } : { node: child });
    } else if (child.type === 'SECTION' && child.children) {
      collectPageFrames(child.children, out, depth + 1, child.id);
    } else if (child.type === 'GROUP' && child.children) {
      collectPageFrames(child.children, out, depth + 1, sectionId);
    } else if (child.type === 'COMPONENT_SET' && child.children) {
      for (let j = 0; j < child.children.length; j++) {
        const v = child.children[j];
        if (v && v.visible && v.type === 'COMPONENT' && hasPositiveBounds(v)) {
          if (v.absoluteBoundingBox.width >= 260 && v.absoluteBoundingBox.height >= 400) {
            out.push(sectionId ? { node: v, sectionId } : { node: v });
          }
        }
      }
    }
  }
  return out;
}

function indexMasterSubtree(
  node: PluginSceneNode,
  ownerComponentId: string,
  masterNodeById: Map<string, { node: PluginSceneNode; ownerComponentId: string }>,
) {
  masterNodeById.set(node.id, { node, ownerComponentId });
  if (node.children) {
    for (let i = 0; i < node.children.length; i++) {
      indexMasterSubtree(node.children[i], ownerComponentId, masterNodeById);
    }
  }
}

function buildPluginIndex(pages: readonly PluginPageNode[]): PluginIndex {
  const nodeById = new Map<string, IndexedNode>();
  const topLevelFramesById = new Map<
    string,
    { node: PluginSceneNode; pageId: string; pageName: string; sectionId?: string; viewportHeight?: number }
  >();
  const sectionToFirstFrameId = new Map<string, string>();
  const componentById = new Map<string, PluginSceneNode>();
  const componentSetByComponentId = new Map<string, PluginSceneNode>();
  const masterNodeById = new Map<string, { node: PluginSceneNode; ownerComponentId: string }>();

  for (let pIdx = 0; pIdx < pages.length; pIdx++) {
    const page = pages[pIdx];
    const pageFrames = collectPageFrames(page.children);
    const topSet = new Set<string>();
    const devSize = page.prototypeDevice && page.prototypeDevice.size;
    const viewportHeight =
      devSize && typeof devSize.height === 'number' && devSize.height > 0
        ? Math.round(page.prototypeDevice!.rotation === 'CCW_90' ? (devSize.width || devSize.height) : devSize.height)
        : undefined;

    for (let i = 0; i < pageFrames.length; i++) {
      const { node: f, sectionId: fSectionId } = pageFrames[i];
      topSet.add(f.id);
      topLevelFramesById.set(f.id, {
        node: f,
        pageId: page.id,
        pageName: page.name || 'Page',
        sectionId: fSectionId,
        viewportHeight,
      });
      if (fSectionId && !sectionToFirstFrameId.has(fSectionId)) {
        sectionToFirstFrameId.set(fSectionId, f.id);
      }
    }

    const walk = (nodes: readonly PluginSceneNode[], secId?: string, compSet?: PluginSceneNode) => {
      for (let i = 0; i < nodes.length; i++) {
        const node = nodes[i];
        if (!node) continue;
        const ovMeta = extractOverlayMeta(node);
        nodeById.set(node.id, {
          node,
          name: node.name || node.type || 'Layer',
          type: node.type,
          visible: node.visible,
          isTopLevelScreen: topSet.has(node.id),
          pageId: page.id,
          pageName: page.name || 'Page',
          sectionId: secId,
          ...ovMeta,
        });
        if (node.type === 'COMPONENT') {
          componentById.set(node.id, node);
          if (compSet) componentSetByComponentId.set(node.id, compSet);
          indexMasterSubtree(node, node.id, masterNodeById);
        }
        if (node.children) {
          walk(
            node.children,
            node.type === 'SECTION' ? node.id : secId,
            node.type === 'COMPONENT_SET' ? node : compSet,
          );
        }
      }
    };
    walk(page.children);
  }

  return {
    nodeById,
    topLevelFramesById,
    sectionToFirstFrameId,
    componentById,
    componentSetByComponentId,
    masterNodeById,
  };
}

function getSolidFillCss(fills?: readonly PluginPaint[] | symbol): string | undefined {
  if (!Array.isArray(fills)) return undefined;
  for (let i = 0; i < fills.length; i++) {
    const f = fills[i];
    if (f && f.visible !== false && f.type === 'SOLID' && f.color) {
      return figmaRgbaToCss(f.color, f.opacity !== undefined ? f.opacity : 1) || undefined;
    }
  }
  return undefined;
}

function getChildrenUnionBounds(children: readonly PluginSceneNode[]): PluginRect | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < children.length; i++) {
    const c = children[i];
    if (!c || !c.visible || !c.absoluteBoundingBox) continue;
    const b = c.absoluteBoundingBox;
    if (b.width <= 0 || b.height <= 0) continue;
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.width);
    maxY = Math.max(maxY, b.y + b.height);
  }
  if (!isFinite(minX) || maxX <= minX || maxY <= minY) return null;
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

function summarizeSteps(steps: PrototypeActionStep[]): {
  actionType: PrototypeActionType;
  targetFigmaNodeId: string | null;
  transitionType: PrototypeTransitionType;
  overlayPosition: PrototypeOverlayPosition;
  actionPayload: PrototypeActionPayload;
} {
  if (steps.length === 1) {
    const s = steps[0];
    const payload: PrototypeActionPayload = {
      ...(s.url ? { url: s.url } : {}),
      ...(s.scrollToXPct !== undefined ? { scrollToXPct: s.scrollToXPct } : {}),
      ...(s.scrollToYPct !== undefined ? { scrollToYPct: s.scrollToYPct } : {}),
      ...(s.preserveScrollPosition ? { preserveScrollPosition: true } : {}),
      ...(s.resetScrollPosition ? { resetScrollPosition: true } : {}),
      ...(s.resetInteractiveComponents ? { resetInteractiveComponents: true } : {}),
      ...(s.transitionDurationMs ? { transitionDurationMs: s.transitionDurationMs } : {}),
      ...(s.overlayRelativeX !== undefined ? { overlayRelativeX: s.overlayRelativeX } : {}),
      ...(s.overlayRelativeY !== undefined ? { overlayRelativeY: s.overlayRelativeY } : {}),
      ...(s.overlayCloseOutside !== undefined ? { overlayCloseOutside: s.overlayCloseOutside } : {}),
      ...(s.overlayBackdropColor !== undefined ? { overlayBackdropColor: s.overlayBackdropColor } : {}),
      ...(s.targetSectionFigmaNodeId ? { targetSectionFigmaNodeId: s.targetSectionFigmaNodeId } : {}),
      ...(s.instanceNodeId ? { instanceNodeId: s.instanceNodeId } : {}),
      ...(s.targetVariantFigmaNodeId ? { targetVariantFigmaNodeId: s.targetVariantFigmaNodeId } : {}),
      ...(s.variableId ? { variableId: s.variableId } : {}),
      ...(s.variableValue !== undefined ? { variableValue: s.variableValue } : {}),
      ...(s.variableCollectionId ? { variableCollectionId: s.variableCollectionId } : {}),
      ...(s.variableModeId ? { variableModeId: s.variableModeId } : {}),
      ...(s.conditionalBlocks ? { conditionalBlocks: s.conditionalBlocks } : {}),
    };
    return {
      actionType: s.type,
      targetFigmaNodeId: s.targetFigmaNodeId || null,
      transitionType: s.transitionType || 'instant',
      overlayPosition: s.overlayPosition || 'center',
      actionPayload: payload,
    };
  }
  const primaryNav = steps.find(
    (s) => s.type === 'navigate' || s.type === 'overlay' || s.type === 'swap_overlay',
  );
  return {
    actionType: 'multi_action',
    targetFigmaNodeId: (primaryNav && primaryNav.targetFigmaNodeId) || null,
    transitionType: (primaryNav && primaryNav.transitionType) || steps[0].transitionType || 'instant',
    overlayPosition: (primaryNav && primaryNav.overlayPosition) || 'center',
    actionPayload: { actions: steps },
  };
}

async function resolveMainComponentId(node: PluginSceneNode): Promise<string | null> {
  if (node.type !== 'INSTANCE') return null;
  try {
    if (node.getMainComponentAsync) {
      const comp = await node.getMainComponentAsync();
      return comp ? comp.id : null;
    }
    return node.mainComponent ? node.mainComponent.id : null;
  } catch {
    return null;
  }
}

let activeRunId = 0;
let pendingAck: { runId: number; resolve: (ok: boolean) => void } | null = null;

function resolvePendingAck(runId: number, ok: boolean) {
  if (pendingAck && (runId === 0 || pendingAck.runId === runId)) {
    const fn = pendingAck.resolve;
    pendingAck = null;
    fn(ok);
  }
}

function waitForUiAck(runId: number, timeoutMs = 90000): Promise<boolean> {
  if (runId !== activeRunId) return Promise.resolve(false);
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const done = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (pendingAck && pendingAck.runId === runId) pendingAck = null;
      resolve(ok);
    };
    const timer = setTimeout(() => done(false), timeoutMs);
    pendingAck = { runId, resolve: done };
  });
}

async function extractCurrentPage(runId: number) {
  const page = figma.currentPage;
  figma.ui.postMessage({
    type: 'PROGRESS',
    runId,
    current: 0,
    total: 0,
    label: 'Memuat halaman Figma...',
  });

  let loadedAllPages = false;
  if (figma.loadAllPagesAsync) {
    try {
      await figma.loadAllPagesAsync();
      loadedAllPages = true;
    } catch {
      if (page.loadAsync) await page.loadAsync();
    }
  } else if (page.loadAsync) {
    await page.loadAsync();
  }
  if (runId !== activeRunId) return;

  figma.ui.postMessage({
    type: 'PROGRESS',
    runId,
    current: 0,
    total: 0,
    label: 'Menganalisis frame & interaksi...',
  });

  const allPages =
    loadedAllPages && figma.root.children && figma.root.children.length > 0
      ? figma.root.children
      : [page];
  const diag = new FigmaDiagnosticAccumulator();
  const allPageFrames = collectPageFrames(page.children);
  const selectedFrames = collectPageFrames(page.selection);
  const usingSelection = selectedFrames.length > 0;
  const rawFrames = (usingSelection ? selectedFrames : allPageFrames).map((entry) => entry.node);

  if (rawFrames.length === 0) {
    figma.ui.postMessage({
      type: 'ERROR',
      runId,
      message: 'Tidak ada Frame pada halaman aktif atau seleksi.',
    });
    return;
  }

  if (usingSelection && allPageFrames.length > selectedFrames.length) {
    diag.add(
      'partial_selection',
      'warning',
      `Hanya ${selectedFrames.length} dari ${allPageFrames.length} frame halaman yang diseleksi. Tekan Esc di Figma jika ingin mengekspor seluruh halaman.`,
    );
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

  const primaryFrames = rawFrames.slice().sort((a, b) => {
    const aStart = startIds[a.id] ? 0 : 1;
    const bStart = startIds[b.id] ? 0 : 1;
    if (aStart !== bStart) return aStart - bStart;
    const ab = a.absoluteBoundingBox!;
    const bb = b.absoluteBoundingBox!;
    return Math.abs(ab.y - bb.y) < 120 ? ab.x - bb.x : ab.y - bb.y;
  });

  const index = buildPluginIndex(allPages);

  // Pre-resolve mainComponent IDs for instances inside frames
  const instanceCompIdMap = new Map<string, string>();
  const resolveInstancesInSubtree = async (node: PluginSceneNode) => {
    if (!node || !node.visible) return;
    if (node.type === 'INSTANCE') {
      const cid = await resolveMainComponentId(node);
      if (cid) instanceCompIdMap.set(node.id, cid);
    }
    if (node.children) {
      for (let i = 0; i < node.children.length; i++) {
        await resolveInstancesInSubtree(node.children[i]);
      }
    }
  };

  for (let i = 0; i < primaryFrames.length; i++) {
    await resolveInstancesInSubtree(primaryFrames[i]);
  }

  const hotspots: ExportedHotspot[] = [];
  const screenMetaByNodeId = new Map<string, PrototypeScreenMeta>();
  const discoveredVariants = new Map<string, PluginSceneNode>();
  const auxiliaryLayers = new Map<string, PluginSceneNode>();
  const nestedScrollContentIds = new Set<string>();
  const hiddenAuxiliaryLayers = new Map<string, { node: PluginSceneNode; variableId: string }>();
  const crossPageTargetIds = new Set<string>();
  const collectedStepsForVars: PrototypeActionStep[] = [];
  const seedVariables: Record<string, PrototypeVariableValue> = {};
  const variableModes: PrototypeVariableModesMap = {};

  // Read ALL real local variables & collection modes directly from Figma Plugin API (no Enterprise required!)
  if (figma.variables && figma.variables.getLocalVariablesAsync) {
    try {
      const localVars = await figma.variables.getLocalVariablesAsync();
      const localCols = figma.variables.getLocalVariableCollectionsAsync
        ? await figma.variables.getLocalVariableCollectionsAsync()
        : [];
      const colById = new Map<string, PluginVariableCollection>();
      for (let i = 0; i < localCols.length; i++) colById.set(localCols[i].id, localCols[i]);
      const varById = new Map<string, PluginLocalVariable>();
      for (let i = 0; i < localVars.length; i++) varById.set(localVars[i].id, localVars[i]);

      const resolveVarVal = (rawVal: unknown, depth = 0): PrototypeVariableValue | null => {
        if (rawVal === null || rawVal === undefined || depth > 8) return null;
        if (typeof rawVal === 'string' || typeof rawVal === 'number' || typeof rawVal === 'boolean') {
          return rawVal;
        }
        if (typeof rawVal === 'object') {
          const obj = rawVal as Record<string, unknown>;
          if (obj.type === 'VARIABLE_ALIAS' && typeof obj.id === 'string') {
            const targetVar = varById.get(obj.id);
            if (!targetVar) return null;
            const targetCol = colById.get(targetVar.variableCollectionId);
            const tMode =
              (targetCol && targetCol.defaultModeId) || Object.keys(targetVar.valuesByMode || {})[0];
            if (!tMode) return null;
            return resolveVarVal(targetVar.valuesByMode[tMode], depth + 1);
          }
          if (typeof obj.r === 'number' && typeof obj.g === 'number' && typeof obj.b === 'number') {
            return figmaRgbaToCss(
              {
                r: obj.r,
                g: obj.g,
                b: obj.b,
                a: typeof obj.a === 'number' ? obj.a : 1,
              },
              1,
            );
          }
        }
        return null;
      };

      for (let i = 0; i < localVars.length; i++) {
        const lv = localVars[i];
        const col = colById.get(lv.variableCollectionId);
        const modeIds = Object.keys(lv.valuesByMode || {});
        const defaultModeId = (col && col.defaultModeId) || modeIds[0];
        if (defaultModeId) {
          const resolved = resolveVarVal(lv.valuesByMode[defaultModeId]);
          if (resolved !== null) {
            seedVariables[lv.id] = resolved;
          }
        }
        if (col && col.modes && col.modes.length >= 2) {
          if (!variableModes[col.id]) variableModes[col.id] = {};
          for (let m = 0; m < col.modes.length; m++) {
            const mid = col.modes[m].modeId;
            const resolved = resolveVarVal(lv.valuesByMode[mid]);
            if (resolved !== null) {
              if (!variableModes[col.id][mid]) variableModes[col.id][mid] = {};
              variableModes[col.id][mid][lv.id] = resolved;
            }
          }
        }
      }
    } catch {
      // Fall back to binding/action inference if Figma denies variables API
    }
  }

  const getEffectiveReactions = (node: PluginSceneNode): readonly PluginReaction[] => {
    const own = node.reactions ? Array.from(node.reactions) : [];
    const inherited: PluginReaction[] = [];
    if (node.type === 'INSTANCE') {
      const cid = instanceCompIdMap.get(node.id);
      const master = cid ? index.componentById.get(cid) : undefined;
      if (master && master.reactions) inherited.push(...master.reactions);
    }
    if (node.id.indexOf(';') !== -1) {
      const segs = node.id.replace(/^I/, '').split(';');
      const entry = index.masterNodeById.get(segs[segs.length - 1]);
      if (entry && entry.node.reactions) inherited.push(...entry.node.reactions);
    }
    if (own.length === 0) return inherited;
    if (inherited.length === 0) return own;
    const ownTriggers = new Set(
      own.map((r) => (r.trigger && r.trigger.type ? r.trigger.type.toUpperCase() : 'ON_CLICK')),
    );
    const merged = own.slice();
    for (let i = 0; i < inherited.length; i++) {
      const inhTrig = inherited[i].trigger;
      const trig = inhTrig && inhTrig.type ? inhTrig.type.toUpperCase() : 'ON_CLICK';
      if (!ownTriggers.has(trig)) merged.push(inherited[i]);
    }
    return merged;
  };

  const extractSubtree = (
    rootNode: PluginSceneNode,
    isAuxSubtree: boolean,
    sectionId?: string,
    viewportHeight?: number,
  ) => {
    const frameBox = rootNode.absoluteBoundingBox!;
    const frameLabel = rootNode.name || 'Screen';
    const interactiveInstances = new Map<string, PrototypeInteractiveInstanceMeta>();
    const nestedScrollLayers: PrototypeNestedScrollLayerMeta[] = [];
    const fixedLayers: PrototypeFixedLayerMeta[] = [];
    const variableBindings: PrototypeVariableBindingMeta[] = [];
    const zCounter = { value: 0 };

    const findEnclosingInst = (
      targetVariantId: string,
      chain: InstanceChainEntry[],
    ): InstanceChainEntry | null => {
      if (chain.length === 0) return null;
      const targetSet = index.componentSetByComponentId.get(targetVariantId);
      if (targetSet) {
        for (let i = chain.length - 1; i >= 0; i--) {
          const s = index.componentSetByComponentId.get(chain[i].componentId);
          if (s && s.id === targetSet.id) return chain[i];
        }
      }
      return chain[chain.length - 1];
    };

    const convertAction = (
      action: PluginAction,
      sourceBox: PluginRect,
      nodeLabel: string,
      instChain: InstanceChainEntry[],
    ): PrototypeActionStep | null => {
      if (!action) return null;
      const transType = mapTransition(
        action.transition ? action.transition.type : undefined,
        action.transition ? action.transition.direction : undefined,
      );
      const transDur = normalizeDurationMs(action.transition ? action.transition.duration : undefined, 0);

      if (action.type === 'BACK' || action.navigation === 'BACK') {
        return { type: 'back', transitionType: transType, ...(transDur > 0 ? { transitionDurationMs: transDur } : {}) };
      }
      if (action.type === 'CLOSE' || action.navigation === 'CLOSE') {
        return { type: 'close_overlay', transitionType: transType, ...(transDur > 0 ? { transitionDurationMs: transDur } : {}) };
      }
      if (action.type === 'URL') {
        const u = typeof action.url === 'string' ? action.url.trim() : '';
        if (!u || !/^https?:\/\//i.test(u)) return null;
        return { type: 'open_url', url: u.slice(0, 1000) };
      }
      if (action.type === 'SET_VARIABLE' && action.variableId) {
        return {
          type: 'set_variable',
          variableId: action.variableId,
          variableValue: normalizeFigmaExpression(action.variableValue),
        };
      }
      if (action.type === 'SET_VARIABLE_MODE' && action.variableCollectionId && action.variableModeId) {
        return {
          type: 'set_variable_mode',
          variableCollectionId: action.variableCollectionId,
          variableModeId: action.variableModeId,
        };
      }
      if (action.type === 'CONDITIONAL' && Array.isArray(action.conditionalBlocks)) {
        const blocks: { condition?: ReturnType<typeof normalizeFigmaExpression>; actions: PrototypeActionStep[] }[] = [];
        for (let i = 0; i < action.conditionalBlocks.length; i++) {
          const blk = action.conditionalBlocks[i];
          const cond = blk.condition ? normalizeFigmaExpression(blk.condition) : null;
          const subs: PrototypeActionStep[] = [];
          const rawSubs = blk.actions || [];
          for (let j = 0; j < rawSubs.length; j++) {
            const c = convertAction(rawSubs[j], sourceBox, nodeLabel, instChain);
            if (c) subs.push(c);
          }
          if (subs.length > 0) blocks.push({ condition: cond, actions: subs });
        }
        if (blocks.length === 0) return null;
        diag.add(
          'variables_approximated',
          'info',
          'Logika Conditional & Figma Variables diimpor dan dijalankan secara otomatis di UTest.',
          `${frameLabel}: ${nodeLabel}`,
        );
        return { type: 'conditional', conditionalBlocks: blocks };
      }
      if (action.navigation === 'SCROLL_TO' && action.destinationId) {
        const targetInfo = index.nodeById.get(action.destinationId);
        const tBox = targetInfo && targetInfo.node.absoluteBoundingBox;
        if (tBox) {
          return {
            type: 'scroll_to',
            scrollToXPct: Math.round(Math.max(0, Math.min(100, ((tBox.x - frameBox.x) / Math.max(1, frameBox.width)) * 100)) * 100) / 100,
            scrollToYPct: Math.round(Math.max(0, Math.min(100, ((tBox.y - frameBox.y) / Math.max(1, frameBox.height)) * 100)) * 100) / 100,
            transitionType: transType,
          };
        }
        return null;
      }
      if (action.navigation === 'CHANGE_TO' && action.destinationId) {
        const targetComp = index.componentById.get(action.destinationId);
        if (targetComp && hasPositiveBounds(targetComp)) {
          discoveredVariants.set(targetComp.id, targetComp);
        }
        const safeVar = sanitizeFigmaNodeId(action.destinationId);
        const enc = findEnclosingInst(action.destinationId, instChain);
        if (enc && !isAuxSubtree) {
          const safeInst = sanitizeFigmaNodeId(enc.instanceNodeId);
          const instBounds = clipHotspotBounds(enc.box, frameBox);
          if (instBounds && !interactiveInstances.has(safeInst)) {
            const initComp = index.componentById.get(enc.componentId);
            if (initComp && hasPositiveBounds(initComp)) discoveredVariants.set(initComp.id, initComp);
            const cSet = index.componentSetByComponentId.get(enc.componentId);
            interactiveInstances.set(safeInst, {
              instanceNodeId: safeInst,
              ...(cSet ? { componentSetId: sanitizeFigmaNodeId(cSet.id) } : {}),
              initialVariantFigmaNodeId: sanitizeFigmaNodeId(enc.componentId),
              ...instBounds,
              zIndex: enc.zIndex,
            });
          }
          diag.add(
            'interactive_components_imported',
            'info',
            'Komponen interaktif (Change to / Variant) diimpor otomatis agar perubahan state/teks bekerja langsung di UTest.',
            `${frameLabel}: ${nodeLabel}`,
          );
          return {
            type: 'change_to',
            instanceNodeId: safeInst,
            targetVariantFigmaNodeId: safeVar,
            transitionType: transType,
            ...(transDur > 0 ? { transitionDurationMs: transDur } : {}),
          };
        }
        return {
          type: 'change_to',
          targetVariantFigmaNodeId: safeVar,
          transitionType: transType,
          ...(transDur > 0 ? { transitionDurationMs: transDur } : {}),
        };
      }
      if (
        action.navigation === 'NAVIGATE' ||
        action.navigation === 'OVERLAY' ||
        action.navigation === 'SWAP' ||
        (action.type === 'NODE' && action.destinationId)
      ) {
        if (!action.destinationId) {
          diag.add(
            'broken_destination_in_figma',
            'warning',
            'Ada interaksi Navigate/Overlay di Figma yang tujuannya kosong atau terhapus.',
            `${frameLabel}: ${nodeLabel}`,
          );
          return null;
        }
        const rawDest = action.destinationId;
        const targetInfo = index.nodeById.get(rawDest);
        let resolvedDest = rawDest;
        let targetSectionId: string | null = null;
        if (targetInfo && targetInfo.type === 'SECTION') {
          const firstF = index.sectionToFirstFrameId.get(rawDest);
          if (firstF) {
            resolvedDest = firstF;
            targetSectionId = sanitizeFigmaNodeId(rawDest);
          }
        }
        if (targetInfo && targetInfo.visible && hasPositiveBounds(targetInfo.node)) {
          crossPageTargetIds.add(resolvedDest);
        }
        const stepType: PrototypeActionStep['type'] =
          action.navigation === 'OVERLAY'
            ? 'overlay'
            : action.navigation === 'SWAP'
              ? 'swap_overlay'
              : 'navigate';
        const ovPos: PrototypeOverlayPosition =
          stepType === 'overlay' || stepType === 'swap_overlay'
            ? (targetInfo && targetInfo.overlayPositionType) || 'center'
            : 'center';

        const step: PrototypeActionStep = {
          type: stepType,
          targetFigmaNodeId: sanitizeFigmaNodeId(resolvedDest),
          ...(targetSectionId ? { targetSectionFigmaNodeId: targetSectionId } : {}),
          transitionType: transType,
          ...(transDur > 0 ? { transitionDurationMs: transDur } : {}),
          ...(stepType === 'overlay' || stepType === 'swap_overlay'
            ? {
                overlayPosition: ovPos,
                overlayCloseOutside: targetInfo ? targetInfo.overlayCloseOutside !== false : true,
                overlayBackdropColor: targetInfo ? (targetInfo.overlayBackdropColor ?? null) : null,
              }
            : {}),
          ...(action.preserveScrollPosition ? { preserveScrollPosition: true } : {}),
          ...(action.resetScrollPosition ? { resetScrollPosition: true } : {}),
          ...(action.resetInteractiveComponents ? { resetInteractiveComponents: true } : {}),
        };

        if (
          (stepType === 'overlay' || stepType === 'swap_overlay') &&
          ovPos === 'manual' &&
          action.overlayRelativePosition
        ) {
          const absX = sourceBox.x + (action.overlayRelativePosition.x || 0);
          const absY = sourceBox.y + (action.overlayRelativePosition.y || 0);
          step.overlayRelativeX = Math.round(((absX - frameBox.x) / Math.max(1, frameBox.width)) * 10000) / 100;
          step.overlayRelativeY = Math.round(((absY - frameBox.y) / Math.max(1, frameBox.height)) * 10000) / 100;
        }
        return step;
      }
      return null;
    };

    const walkNode = (
      node: PluginSceneNode,
      instChain: InstanceChainEntry[],
      clipRects: PluginRect[],
      currentBgColor?: string,
      activeVisibilityVarId?: string,
    ) => {
      if (!node) return;
      const box = node.absoluteBoundingBox;
      const isRoot = node.id === rootNode.id;
      const nodeFillColor = getSolidFillCss(node.fills);
      const nextBgColor = node.type !== 'TEXT' && nodeFillColor ? nodeFillColor : currentBgColor;
      const cornerRadiusPx =
        typeof node.cornerRadius === 'number' && node.cornerRadius > 0
          ? Math.round(node.cornerRadius)
          : undefined;

      // Capture variable bindings even if node is initially hidden
      if (node.boundVariables && box && box.width > 0 && box.height > 0) {
        const bounds = clipHotspotBounds(box, frameBox, clipRects);
        if (bounds) {
          const color = nodeFillColor;
          const alignRaw = (node.textAlignHorizontal || '').toLowerCase();
          const textAlign: 'left' | 'center' | 'right' =
            alignRaw === 'center' ? 'center' : alignRaw === 'right' ? 'right' : 'left';
          const fontSizePx = typeof node.fontSize === 'number' ? node.fontSize : 14;
          const fontWeight = typeof node.fontWeight === 'number' ? node.fontWeight : 400;
          const fillAlias = Array.isArray(node.boundVariables.fills)
            ? node.boundVariables.fills.find((f) => f && f.id)
            : undefined;
          const strokeAlias = Array.isArray(node.boundVariables.strokes)
            ? node.boundVariables.strokes.find((f) => f && f.id)
            : undefined;
          const widthVarId =
            (node.boundVariables.width && node.boundVariables.width.id) ||
            (node.boundVariables.size && node.boundVariables.size.x && node.boundVariables.size.x.id) ||
            undefined;
          const heightVarId =
            (node.boundVariables.height && node.boundVariables.height.id) ||
            (node.boundVariables.size && node.boundVariables.size.y && node.boundVariables.size.y.id) ||
            undefined;

          if (node.boundVariables.characters && node.boundVariables.characters.id && node.type === 'TEXT') {
            const vid = node.boundVariables.characters.id;
            const defaultText = node.characters || '';
            if (!Object.prototype.hasOwnProperty.call(seedVariables, vid)) seedVariables[vid] = defaultText;
            const multiline = defaultText.indexOf('\n') !== -1 || box.height > fontSizePx * 1.9;
            variableBindings.push({
              nodeId: sanitizeFigmaNodeId(node.id),
              variableId: vid,
              kind: 'text',
              ...bounds,
              defaultText,
              fontSizePx,
              fontWeight,
              color: color || '#111827',
              ...(fillAlias && fillAlias.id ? { colorVariableId: fillAlias.id } : {}),
              ...(currentBgColor ? { bgColor: currentBgColor } : {}),
              ...(multiline ? { multiline: true } : {}),
              textAlign,
            });
          }
          if (node.boundVariables.visible && node.boundVariables.visible.id && !isRoot) {
            const vid = node.boundVariables.visible.id;
            const initialVisible = Boolean(node.visible);
            if (!Object.prototype.hasOwnProperty.call(seedVariables, vid)) seedVariables[vid] = initialVisible;
            if (node.type === 'TEXT') {
              const defaultText = node.characters || '';
              const multiline = defaultText.indexOf('\n') !== -1 || box.height > fontSizePx * 1.9;
              variableBindings.push({
                nodeId: sanitizeFigmaNodeId(node.id),
                variableId: vid,
                kind: 'visible_text',
                ...bounds,
                defaultText,
                initialVisible,
                fontSizePx,
                fontWeight,
                color: color || '#111827',
                ...(currentBgColor ? { bgColor: currentBgColor } : {}),
                ...(multiline ? { multiline: true } : {}),
                textAlign,
              });
            } else if (hasPositiveBounds(node)) {
              const safeLid = sanitizeFigmaNodeId(node.id);
              // Only initially-hidden layers need a separate PNG sprite; initially-visible layers hide via bgColor mask!
              if (!initialVisible && !isAuxSubtree) {
                hiddenAuxiliaryLayers.set(node.id, { node, variableId: vid });
              }
              variableBindings.push({
                nodeId: safeLid,
                variableId: vid,
                kind: 'visible_layer',
                ...bounds,
                initialVisible,
                ...(!initialVisible ? { layerFigmaNodeId: safeLid } : {}),
                ...(currentBgColor ? { bgColor: currentBgColor } : {}),
                ...(cornerRadiusPx ? { borderRadiusPx: cornerRadiusPx } : {}),
              });
            }
          }
          if (node.type !== 'TEXT' && fillAlias && fillAlias.id) {
            if (!Object.prototype.hasOwnProperty.call(seedVariables, fillAlias.id) && color) {
              seedVariables[fillAlias.id] = color;
            }
            variableBindings.push({
              nodeId: sanitizeFigmaNodeId(node.id),
              variableId: fillAlias.id,
              kind: 'fill_color',
              ...bounds,
              ...(color ? { defaultColor: color } : {}),
              ...(cornerRadiusPx ? { borderRadiusPx: cornerRadiusPx } : {}),
            });
          }
          if (node.type !== 'TEXT' && strokeAlias && strokeAlias.id) {
            const strokeColor = getSolidFillCss(node.strokes);
            if (!Object.prototype.hasOwnProperty.call(seedVariables, strokeAlias.id) && strokeColor) {
              seedVariables[strokeAlias.id] = strokeColor;
            }
            variableBindings.push({
              nodeId: sanitizeFigmaNodeId(node.id),
              variableId: strokeAlias.id,
              kind: 'stroke_color',
              ...bounds,
              ...(strokeColor ? { defaultColor: strokeColor } : {}),
              ...(cornerRadiusPx ? { borderRadiusPx: cornerRadiusPx } : {}),
            });
          }
          if (widthVarId) {
            const defPx = Math.round(box.width * 100) / 100;
            if (!Object.prototype.hasOwnProperty.call(seedVariables, widthVarId)) {
              seedVariables[widthVarId] = defPx;
            }
            variableBindings.push({
              nodeId: sanitizeFigmaNodeId(node.id),
              variableId: widthVarId,
              kind: 'width_px',
              ...bounds,
              defaultPx: defPx,
              ...(color ? { color } : {}),
              ...(currentBgColor ? { bgColor: currentBgColor } : {}),
              ...(cornerRadiusPx ? { borderRadiusPx: cornerRadiusPx } : {}),
            });
          }
          if (heightVarId) {
            const defPx = Math.round(box.height * 100) / 100;
            if (!Object.prototype.hasOwnProperty.call(seedVariables, heightVarId)) {
              seedVariables[heightVarId] = defPx;
            }
            variableBindings.push({
              nodeId: sanitizeFigmaNodeId(node.id),
              variableId: heightVarId,
              kind: 'height_px',
              ...bounds,
              defaultPx: defPx,
              ...(color ? { color } : {}),
              ...(currentBgColor ? { bgColor: currentBgColor } : {}),
              ...(cornerRadiusPx ? { borderRadiusPx: cornerRadiusPx } : {}),
            });
          }
        }
      }

      // Allow walking into an auxiliary layer root even if its own node.visible is false
      if (!node.visible && !(isAuxSubtree && isRoot)) return;
      const nextVisVarId =
        !isRoot && node.boundVariables && node.boundVariables.visible && node.boundVariables.visible.id && node.visible
          ? node.boundVariables.visible.id
          : activeVisibilityVarId;
      const nodeLabel = (node.name || 'Hotspot').slice(0, 160);

      // Fixed/Sticky bar detection on scrollable screens
      if (
        !isRoot &&
        !isAuxSubtree &&
        box &&
        box.width > 0 &&
        box.height > 0 &&
        (node.scrollBehavior === 'FIXED' || node.scrollBehavior === 'STICKY_SCROLLS' || node.isFixed === true)
      ) {
        const rootScroll = mapScrollDirection(rootNode.overflowDirection);
        if (rootScroll === 'vertical' || rootScroll === 'both') {
          const bounds = clipHotspotBounds(box, frameBox, clipRects);
          if (bounds) {
            const safeLid = sanitizeFigmaNodeId(node.id);
            const vh = viewportHeight || Math.min(frameBox.height, 844);
            const relTop = box.y - frameBox.y;
            const pin: PrototypeFixedLayerMeta['pin'] =
              relTop <= vh * 0.25 ? 'top' : relTop >= vh * 0.55 ? 'bottom' : 'floating';
            auxiliaryLayers.set(node.id, node);
            fixedLayers.push({
              layerNodeId: safeLid,
              layerFigmaNodeId: safeLid,
              pin,
              ...bounds,
              zIndex: zCounter.value++,
            });
            return;
          }
        }
      }

      // Nested scroll container detection
      if (
        !isRoot &&
        !isAuxSubtree &&
        box &&
        box.width > 0 &&
        box.height > 0 &&
        node.children &&
        node.children.length > 0
      ) {
        const childScroll = mapScrollDirection(node.overflowDirection);
        if (childScroll !== 'none') {
          const union = getChildrenUnionBounds(node.children);
          if (union && (union.width > box.width + 8 || union.height > box.height + 8)) {
            const visKids = node.children.filter((c) => hasPositiveBounds(c));
            const contentNode =
              visKids.length === 1 &&
              (visKids[0].absoluteBoundingBox!.width > box.width + 8 ||
                visKids[0].absoluteBoundingBox!.height > box.height + 8)
                ? visKids[0]
                : null;
            const vpBounds = clipHotspotBounds(box, frameBox, clipRects);
            if (contentNode && vpBounds) {
              const safeLid = sanitizeFigmaNodeId(contentNode.id);
              auxiliaryLayers.set(contentNode.id, contentNode);
              nestedScrollContentIds.add(contentNode.id);
              nestedScrollLayers.push({
                layerNodeId: sanitizeFigmaNodeId(node.id),
                layerFigmaNodeId: safeLid,
                ...vpBounds,
                contentWidth: Math.round(contentNode.absoluteBoundingBox!.width),
                contentHeight: Math.round(contentNode.absoluteBoundingBox!.height),
                scrollDirection: childScroll,
                ...(nextBgColor ? { bgColor: nextBgColor } : {}),
                zIndex: zCounter.value++,
              });
              return;
            }
          }
        }
      }

      const compId = node.type === 'INSTANCE' ? instanceCompIdMap.get(node.id) : undefined;
      const nextChain =
        compId && box && box.width > 0 && box.height > 0
          ? [...instChain, { instanceNodeId: node.id, componentId: compId, box, zIndex: zCounter.value }]
          : instChain;

      const reactions = getEffectiveReactions(node);
      if (box && box.width > 0 && box.height > 0 && reactions.length > 0) {
        for (let i = 0; i < reactions.length; i++) {
          const r = reactions[i];
          const trigType = normalizeTriggerType(r.trigger ? r.trigger.type : undefined);
          if (!trigType) continue;
          const rawActs = r.actions && r.actions.length > 0 ? r.actions : r.action ? [r.action] : [];
          const steps: PrototypeActionStep[] = [];
          for (let j = 0; j < rawActs.length; j++) {
            const s = convertAction(rawActs[j], box, nodeLabel, nextChain);
            if (s) {
              steps.push(s);
              collectedStepsForVars.push(s);
            }
          }
          if (steps.length === 0) continue;

          const bounds = isRoot
            ? { xPct: 0, yPct: 0, wPct: 100, hPct: 100 }
            : clipHotspotBounds(box, frameBox, clipRects);
          if (!bounds) continue;

          const triggerConfig: PrototypeTriggerConfig = {};
          if (trigType === 'after_timeout') {
            triggerConfig.timeoutMs = normalizeDurationMs(r.trigger ? r.trigger.timeout : undefined, 800);
          } else if (
            trigType === 'mouse_enter' ||
            trigType === 'mouse_leave' ||
            trigType === 'mouse_down' ||
            trigType === 'mouse_up' ||
            trigType === 'touch_down' ||
            trigType === 'touch_up'
          ) {
            const d = normalizeDurationMs(r.trigger ? r.trigger.delay : undefined, 0);
            if (d > 0) triggerConfig.delayMs = d;
          } else if (trigType === 'on_key_down' && r.trigger && Array.isArray(r.trigger.keyCodes)) {
            triggerConfig.keyCodes = r.trigger.keyCodes.slice();
          } else if (trigType === 'on_drag') {
            triggerConfig.dragDirection = 'any';
          }

          const summary = summarizeSteps(steps);
          const payloadWithVis = nextVisVarId
            ? { ...summary.actionPayload, visibilityVariableId: nextVisVarId }
            : summary.actionPayload;
          hotspots.push({
            screenFigmaNodeId: sanitizeFigmaNodeId(rootNode.id),
            figmaNodeId: sanitizeFigmaNodeId(node.id),
            label: nodeLabel,
            xPct: bounds.xPct,
            yPct: bounds.yPct,
            wPct: bounds.wPct,
            hPct: bounds.hPct,
            zIndex: zCounter.value++,
            triggerType: trigType,
            triggerConfig,
            actionType: summary.actionType,
            actionPayload: payloadWithVis,
            targetFigmaNodeId: summary.targetFigmaNodeId,
            transitionType: summary.transitionType,
            overlayPosition: summary.overlayPosition,
          });
        }
      }

      const nextClips =
        !isRoot && node.clipsContent === true && box && box.width > 0 && box.height > 0
          ? [...clipRects, box]
          : clipRects;

      if (node.children) {
        for (let i = 0; i < node.children.length; i++) {
          walkNode(node.children[i], nextChain, nextClips, nextBgColor, nextVisVarId);
        }
      }
    };

    walkNode(rootNode, [], [], getSolidFillCss(rootNode.fills), undefined);

    const ovMeta = extractOverlayMeta(rootNode);
    screenMetaByNodeId.set(sanitizeFigmaNodeId(rootNode.id), {
      ...(sectionId ? { sectionFigmaNodeId: sanitizeFigmaNodeId(sectionId) } : {}),
      ...(viewportHeight ? { viewportHeight } : {}),
      ...ovMeta,
      ...(interactiveInstances.size > 0
        ? { interactiveInstances: Array.from(interactiveInstances.values()) }
        : {}),
      ...(nestedScrollLayers.length > 0 ? { nestedScrollLayers } : {}),
      ...(fixedLayers.length > 0 ? { fixedLayers } : {}),
      ...(variableBindings.length > 0 ? { variableBindings } : {}),
    });
  };

  // Pass 1: primary frames
  const processedPrimary = new Set<string>();
  const allExportTargets: { node: PluginSceneNode; kind: PrototypeScreenKind }[] = [];

  for (let i = 0; i < primaryFrames.length; i++) {
    const f = primaryFrames[i];
    processedPrimary.add(f.id);
    const metaInfo = index.topLevelFramesById.get(f.id);
    extractSubtree(f, false, metaInfo ? metaInfo.sectionId : undefined, metaInfo ? metaInfo.viewportHeight : undefined);
    allExportTargets.push({ node: f, kind: 'screen' });
  }

  // Pass 2: cross-page / unselected targets (up to 40)
  let extraCount = 0;
  for (let hop = 0; hop < 2; hop++) {
    const pending = Array.from(crossPageTargetIds).filter((id) => !processedPrimary.has(id));
    if (pending.length === 0) break;
    for (let i = 0; i < pending.length && extraCount < 40; i++) {
      const tid = pending[i];
      const info = index.nodeById.get(tid);
      if (!info || !hasPositiveBounds(info.node)) continue;
      processedPrimary.add(tid);
      extraCount++;
      await resolveInstancesInSubtree(info.node);
      const topMeta = index.topLevelFramesById.get(tid);
      extractSubtree(
        info.node,
        false,
        topMeta ? topMeta.sectionId : undefined,
        topMeta ? topMeta.viewportHeight : undefined,
      );
      allExportTargets.push({ node: info.node, kind: 'screen' });
    }
  }

  // Pass 3: BFS reachable CHANGE_TO variants
  const processedVariants = new Set<string>();
  const varQueue = Array.from(discoveredVariants.keys());
  let varCount = 0;
  while (varQueue.length > 0 && varCount < 120) {
    const vid = varQueue.shift()!;
    if (processedVariants.has(vid)) continue;
    processedVariants.add(vid);
    const comp = index.componentById.get(vid);
    if (!comp || !hasPositiveBounds(comp)) continue;
    varCount++;
    const before = discoveredVariants.size;
    extractSubtree(comp, true);
    if (discoveredVariants.size > before) {
      for (const nextId of discoveredVariants.keys()) {
        if (!processedVariants.has(nextId)) varQueue.push(nextId);
      }
    }
    if (!processedPrimary.has(comp.id)) {
      allExportTargets.push({ node: comp, kind: 'variant' });
    }
  }

  // Pass 4: auxiliary layers (nested scroll & fixed bars FIRST, then initially-hidden visible_layer sprites)
  let layerCount = 0;
  for (const [, layerNode] of auxiliaryLayers) {
    if (layerCount >= 80) break;
    layerCount++;
    extractSubtree(layerNode, true);
    if (!processedPrimary.has(layerNode.id)) {
      allExportTargets.push({ node: layerNode, kind: 'layer' });
    }
  }

  // Prioritize hidden layers whose visibility variable is actively mutated by SET_VARIABLE
  const mutatedVarIds = new Set<string>();
  const collectMutated = (steps: PrototypeActionStep[]) => {
    for (let i = 0; i < steps.length; i++) {
      const s = steps[i];
      if (s.type === 'set_variable' && s.variableId) mutatedVarIds.add(s.variableId);
      if (s.type === 'conditional' && Array.isArray(s.conditionalBlocks)) {
        for (let b = 0; b < s.conditionalBlocks.length; b++) {
          collectMutated(s.conditionalBlocks[b].actions || []);
        }
      }
    }
  };
  collectMutated(collectedStepsForVars);

  const hiddenEntries = Array.from(hiddenAuxiliaryLayers.values()).sort((a, b) => {
    const aActive = mutatedVarIds.has(a.variableId) ? 0 : 1;
    const bActive = mutatedVarIds.has(b.variableId) ? 0 : 1;
    return aActive - bActive;
  });

  let hiddenLayerCount = 0;
  for (let i = 0; i < hiddenEntries.length && hiddenLayerCount < 300; i++) {
    const { node: layerNode } = hiddenEntries[i];
    if (auxiliaryLayers.has(layerNode.id) || processedPrimary.has(layerNode.id)) continue;
    hiddenLayerCount++;
    extractSubtree(layerNode, true);
    allExportTargets.push({ node: layerNode, kind: 'layer' });
  }

  const overlayTargetMap: Record<string, boolean> = {};
  for (let i = 0; i < hotspots.length; i++) {
    if (
      (hotspots[i].actionType === 'overlay' || hotspots[i].actionType === 'swap_overlay') &&
      hotspots[i].targetFigmaNodeId
    ) {
      overlayTargetMap[hotspots[i].targetFigmaNodeId!] = true;
    }
  }

  // Stream screens 1-by-1 with UI ack to avoid huge single postMessage IPC crashes / OOM in Figma Desktop
  const skippedFrames: { name: string; reason: string }[] = [];
  const exportedScreenMap: Record<string, boolean> = {};
  const MAX_SCREEN_BYTES = 2 * 1024 * 1024;
  const initialVariables = inferInitialVariablesFromActions(collectedStepsForVars, seedVariables);

  if (runId !== activeRunId) return;
  figma.ui.postMessage({
    type: 'EXTRACT_START',
    runId,
    totalScreens: allExportTargets.length,
    meta: {
      figmaFileKey: figma.fileKey || null,
      figmaFileName: `${figma.root.name} (${page.name})`,
      flowStartFigmaNodeIds,
      initialVariables,
      ...(Object.keys(variableModes).length > 0 ? { variableModes } : {}),
    },
  });

  const startAckOk = await waitForUiAck(runId);
  if (!startAckOk || runId !== activeRunId) return;

  let exportedCount = 0;

  for (let i = 0; i < allExportTargets.length; i++) {
    if (runId !== activeRunId) return;
    const { node: frame, kind } = allExportTargets[i];
    const box = frame.absoluteBoundingBox!;
    const safeId = sanitizeFigmaNodeId(frame.id);
    const isPng = kind === 'variant' || kind === 'layer' || Boolean(overlayTargetMap[safeId]);
    const exportFormat: 'PNG' | 'JPG' = isPng ? 'PNG' : 'JPG';
    const mimeType: 'image/png' | 'image/jpeg' = isPng ? 'image/png' : 'image/jpeg';
    const pixelArea = box.width * box.height;
    const exportScales = pixelArea > 2_500_000 ? [1, 0.75, 0.5] : [1.5, 1, 0.75, 0.5];

    figma.ui.postMessage({
      type: 'PROGRESS',
      runId,
      current: i + 1,
      total: allExportTargets.length,
      label: `Mengekspor ${frame.name}...`,
    });

    if (!frame.exportAsync) {
      skippedFrames.push({ name: frame.name || `Screen ${i + 1}`, reason: 'tidak dapat diekspor' });
      continue;
    }

    let bytes: Uint8Array | null = null;
    const isNestedScrollContent = kind === 'layer' && nestedScrollContentIds.has(frame.id);
    // Temporarily reveal hidden layer (and unclip nested scroll containers) during exportAsync, then restore!
    const temporarilyRevealed: { visible: boolean }[] = [];
    const temporarilyUnclipped: { clipsContent: boolean }[] = [];
    if (kind === 'layer') {
      try {
        let cur: unknown = frame;
        let guard = 0;
        while (cur && typeof cur === 'object' && guard < 20) {
          guard++;
          const nodeLike = cur as {
            type?: string;
            visible?: boolean;
            clipsContent?: boolean;
            parent?: unknown;
          };
          if (nodeLike.type === 'PAGE' || nodeLike.type === 'DOCUMENT') break;
          if (nodeLike.visible === false) {
            nodeLike.visible = true;
            temporarilyRevealed.push(nodeLike as { visible: boolean });
          }
          if (isNestedScrollContent && nodeLike.clipsContent === true) {
            nodeLike.clipsContent = false;
            temporarilyUnclipped.push(nodeLike as { clipsContent: boolean });
          }
          cur = nodeLike.parent;
        }
      } catch {
        // Read-only / Dev Mode: skip toggling visibility/clipping
      }
    }

    try {
      for (let s = 0; s < exportScales.length; s++) {
        const candidate = await frame.exportAsync({
          format: exportFormat,
          ...(isNestedScrollContent ? { contentsOnly: true, useAbsoluteBounds: true } : {}),
          constraint: { type: 'SCALE', value: exportScales[s] },
        });
        if (candidate.length > 0 && candidate.length <= MAX_SCREEN_BYTES) {
          bytes = candidate;
          break;
        }
      }
      if (!bytes && exportFormat === 'PNG') {
        for (let s = 0; s < exportScales.length; s++) {
          const candidate = await frame.exportAsync({
            format: 'JPG',
            ...(isNestedScrollContent ? { contentsOnly: true, useAbsoluteBounds: true } : {}),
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
    } finally {
      for (let r = temporarilyUnclipped.length - 1; r >= 0; r--) {
        try {
          temporarilyUnclipped[r].clipsContent = true;
        } catch {
          // Ignore restore failure
        }
      }
      for (let r = temporarilyRevealed.length - 1; r >= 0; r--) {
        try {
          temporarilyRevealed[r].visible = false;
        } catch {
          // Ignore restore failure
        }
      }
    }

    if (runId !== activeRunId) return;

    if (!bytes || bytes.length === 0 || bytes.length > MAX_SCREEN_BYTES) {
      skippedFrames.push({
        name: frame.name || `Screen ${i + 1}`,
        reason: 'ukuran > 2 MB',
      });
      continue;
    }

    const width = Math.max(1, Math.min(4096, Math.round(box.width)));
    const height = Math.max(1, Math.min(16000, Math.round(box.height)));
    const actualMime: 'image/png' | 'image/jpeg' =
      bytes[0] === 0x89 && bytes[1] === 0x50 ? 'image/png' : mimeType === 'image/png' ? 'image/jpeg' : mimeType;

    exportedCount++;
    exportedScreenMap[safeId] = true;

    const screen: ExportedScreen = {
      figmaNodeId: safeId,
      name: (frame.name || `Screen ${i + 1}`).slice(0, 200),
      orderIndex: exportedCount,
      width,
      height,
      scrollDirection: mapScrollDirection(frame.overflowDirection),
      fixedTopPx: 0,
      fixedBottomPx: 0,
      screenKind: kind,
      screenMeta: screenMetaByNodeId.get(safeId) || {},
      mimeType: actualMime,
      imageBase64: figma.base64Encode(bytes),
    };

    figma.ui.postMessage({
      type: 'EXTRACT_SCREEN',
      runId,
      current: i + 1,
      total: allExportTargets.length,
      screen,
    });

    const screenAckOk = await waitForUiAck(runId);
    if (!screenAckOk || runId !== activeRunId) return;
  }

  if (runId !== activeRunId) return;

  if (exportedCount === 0) {
    figma.ui.postMessage({
      type: 'ERROR',
      runId,
      message: 'Tidak ada frame yang berhasil diekspor.',
    });
    return;
  }

  const exportedHotspots = hotspots.filter((h) => exportedScreenMap[h.screenFigmaNodeId]);

  figma.ui.postMessage({
    type: 'EXTRACT_END',
    runId,
    exportedCount,
    hotspots: exportedHotspots,
    diagnostics: diag.list() as FigmaImportDiagnostic[],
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
    figma.clientStorage
      .setAsync('utest_prefs', {
        serverUrl: typeof msg.serverUrl === 'string' ? msg.serverUrl : '',
        syncMode: msg.syncMode === 'replace' ? 'replace' : 'merge',
      })
      .catch(() => {});
    return;
  }
  if (msg.type === 'EXTRACT_ACK') {
    const rid = typeof msg.runId === 'number' ? msg.runId : activeRunId;
    resolvePendingAck(rid, msg.ok !== false);
    return;
  }
  if (msg.type === 'CANCEL') {
    const rid = typeof msg.runId === 'number' ? msg.runId : activeRunId;
    if (rid === activeRunId) activeRunId++;
    resolvePendingAck(0, false);
    return;
  }
  if (msg.type === 'EXTRACT') {
    const runId = typeof msg.runId === 'number' && msg.runId > 0 ? msg.runId : activeRunId + 1;
    resolvePendingAck(0, false);
    activeRunId = runId;
    extractCurrentPage(runId).catch((err) => {
      if (runId !== activeRunId) return;
      figma.ui.postMessage({
        type: 'ERROR',
        runId,
        message: err && err.message ? String(err.message) : 'Gagal mengekstrak frame.',
      });
    });
  }
};
