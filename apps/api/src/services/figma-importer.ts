import crypto from 'node:crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import {
  FigmaDiagnosticAccumulator,
  clipHotspotBounds,
  figmaRgbaToCss,
  inferInitialVariablesFromActions,
  isAllowedFigmaImageUrl,
  mapFigmaOverlayPosition,
  mergeFigmaDiagnostics,
  normalizeFigmaExpression,
  parseFigmaUrl,
  sanitizeFigmaNodeId,
  type FigmaImportDiagnostic,
  type FigmaImportPlan,
  type FigmaPageFramesResult,
  type FigmaPlanFrame,
  type FigmaPlanHotspot,
  type FigmaPlanPage,
  type PrototypeActionPayload,
  type PrototypeActionStep,
  type PrototypeActionType,
  type PrototypeFixedLayerMeta,
  type PrototypeInteractiveInstanceMeta,
  type PrototypeNestedScrollLayerMeta,
  type PrototypeOverlayPosition,
  type PrototypeScreenMeta,
  type PrototypeScrollDirection,
  type PrototypeTransitionType,
  type PrototypeTriggerConfig,
  type PrototypeTriggerType,
  type PrototypeVariableBindingMeta,
  type PrototypeVariableModesMap,
  type PrototypeVariableValue,
} from '@utest/shared';
import { db } from '../db/index.js';
import { prototypeScreens, studies } from '../db/schema.js';
import type { ApiErrorCode } from '../utils/api-error.js';
import { compressScreenImage } from '../utils/compress-image.js';
import {
  collectUnresolvedTargetDiagnostics,
  relinkPrototypeHotspots,
  savePrototypeHotspots,
} from './prototype-sync.js';

export class FigmaImportError extends Error {
  code: ApiErrorCode;
  status: ContentfulStatusCode;

  constructor(status: ContentfulStatusCode, code: ApiErrorCode, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export interface FigmaBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FigmaRgba {
  r: number;
  g: number;
  b: number;
  a?: number;
}

export interface FigmaPaint {
  type?: string;
  visible?: boolean;
  opacity?: number;
  color?: FigmaRgba;
}

export interface FigmaTrigger {
  type?: string;
  timeout?: number;
  delay?: number;
  device?: string;
  keyCodes?: number[];
  mediaHitTime?: number;
}

export interface FigmaConditionalBlock {
  condition?: unknown;
  actions?: FigmaAction[];
}

export interface FigmaAction {
  type?: string;
  destinationId?: string | null;
  navigation?: string;
  url?: string;
  preserveScrollPosition?: boolean;
  resetScrollPosition?: boolean;
  resetInteractiveComponents?: boolean;
  overlayRelativePosition?: { x: number; y: number } | null;
  variableId?: string | null;
  variableValue?: unknown;
  variableCollectionId?: string | null;
  variableModeId?: string | null;
  conditionalBlocks?: FigmaConditionalBlock[];
  transition?: {
    type?: string;
    direction?: string;
    duration?: number;
  } | null;
}

export interface FigmaInteraction {
  trigger?: FigmaTrigger | null;
  actions?: FigmaAction[];
}

export interface FigmaNode {
  id: string;
  name?: string;
  type?: string;
  visible?: boolean;
  clipsContent?: boolean;
  componentId?: string;
  overlayPositionType?: string;
  overlayBackgroundInteraction?: string;
  overlayBackground?: {
    type?: string;
    color?: FigmaRgba;
  } | null;
  absoluteBoundingBox?: FigmaBox | null;
  overflowDirection?: string;
  scrollBehavior?: string;
  isFixed?: boolean;
  transitionNodeID?: string | null;
  transitionDuration?: number;
  characters?: string;
  fills?: FigmaPaint[];
  strokes?: FigmaPaint[];
  cornerRadius?: number;
  style?: {
    fontFamily?: string;
    fontSize?: number;
    fontWeight?: number;
    textAlignHorizontal?: string;
  };
  boundVariables?: {
    characters?: { type?: string; id?: string };
    visible?: { type?: string; id?: string };
    fills?: ({ type?: string; id?: string } | null)[];
    strokes?: ({ type?: string; id?: string } | null)[];
    width?: { type?: string; id?: string };
    height?: { type?: string; id?: string };
    size?: {
      x?: { type?: string; id?: string };
      y?: { type?: string; id?: string };
    };
  };
  children?: FigmaNode[];
  interactions?: FigmaInteraction[];
}

export interface FigmaPageNode extends FigmaNode {
  flowStartingPoints?: { nodeId: string; name?: string }[];
  prototypeStartNodeID?: string | null;
  prototypeDevice?: {
    type?: string;
    size?: { width?: number; height?: number };
    rotation?: string;
  } | null;
}

interface FigmaFileResponse {
  name?: string;
  document?: {
    children?: FigmaPageNode[];
  };
}

interface FigmaNodesResponse {
  name?: string;
  nodes?: Record<string, { document?: FigmaPageNode } | null>;
}

interface IndexedPageNode {
  node: FigmaNode;
  name: string;
  type: string;
  visible: boolean;
  isTopLevelScreen: boolean;
  pageId: string;
  pageName: string;
  sectionId?: string;
  overlayPositionType?: string;
  overlayCloseOutside?: boolean;
  overlayBackdropColor?: string | null;
}

interface FileInteractionIndex {
  nodeById: Map<string, IndexedPageNode>;
  topLevelFramesById: Map<
    string,
    {
      node: FigmaNode & { absoluteBoundingBox: FigmaBox };
      pageId: string;
      pageName: string;
      sectionId?: string;
      viewportHeight?: number;
    }
  >;
  sectionToFirstFrameId: Map<string, string>;
  componentById: Map<string, FigmaNode>;
  componentSetByComponentId: Map<string, FigmaNode>;
  masterNodeById: Map<string, { node: FigmaNode; ownerComponentId: string }>;
}

const LEGACY_FRAME_LIMIT = 40;
const MAX_CONTAINER_DEPTH = 12;
const TREE_CACHE_TTL_MS = 300_000;
const TREE_CACHE_MAX = 8;

const pageTreeCache = new Map<string, { expiresAt: number; doc: FigmaPageNode }>();
const fileTreeCache = new Map<string, { expiresAt: number; file: FigmaFileResponse }>();

function hashTokenForCache(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex').slice(0, 16);
}

function getCachedPageTree(key: string): FigmaPageNode | null {
  const entry = pageTreeCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    pageTreeCache.delete(key);
    return null;
  }
  return entry.doc;
}

function setCachedPageTree(key: string, doc: FigmaPageNode) {
  if (pageTreeCache.size >= TREE_CACHE_MAX) {
    const oldest = pageTreeCache.keys().next().value;
    if (oldest !== undefined) pageTreeCache.delete(oldest);
  }
  pageTreeCache.set(key, { expiresAt: Date.now() + TREE_CACHE_TTL_MS, doc });
}

function getCachedFileTree(key: string): FigmaFileResponse | null {
  const entry = fileTreeCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    fileTreeCache.delete(key);
    return null;
  }
  return entry.file;
}

function setCachedFileTree(key: string, file: FigmaFileResponse) {
  if (fileTreeCache.size >= TREE_CACHE_MAX) {
    const oldest = fileTreeCache.keys().next().value;
    if (oldest !== undefined) fileTreeCache.delete(oldest);
  }
  fileTreeCache.set(key, { expiresAt: Date.now() + TREE_CACHE_TTL_MS, file });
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
  if (overflowDirection === 'VERTICAL_SCROLLING' || overflowDirection === 'VERTICAL') {
    return 'vertical';
  }
  if (overflowDirection === 'HORIZONTAL_SCROLLING' || overflowDirection === 'HORIZONTAL') {
    return 'horizontal';
  }
  if (
    overflowDirection === 'HORIZONTAL_AND_VERTICAL_SCROLLING' ||
    overflowDirection === 'BOTH'
  ) {
    return 'both';
  }
  return 'none';
}

function normalizeDurationMs(raw: number | undefined, defaultMs = 0): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0) return defaultMs;
  if (raw === 0) return 0;
  // Figma REST API returns seconds (e.g. 0.3, 0.8, 2.5); values >= 30 are already ms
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

function inferDragDirectionFromActions(actions: FigmaAction[]): PrototypeTriggerConfig['dragDirection'] {
  for (const a of actions) {
    const dir = a.transition?.direction?.toUpperCase();
    if (dir === 'LEFT') return 'left';
    if (dir === 'RIGHT') return 'right';
    if (dir === 'TOP') return 'down';
    if (dir === 'BOTTOM') return 'up';
  }
  return 'any';
}

function extractOverlayMetaFromNode(node: FigmaNode): {
  overlayPositionType?: PrototypeOverlayPosition;
  overlayCloseOutside?: boolean;
  overlayBackdropColor?: string | null;
} {
  const pos = node.overlayPositionType
    ? mapFigmaOverlayPosition(node.overlayPositionType)
    : undefined;
  const closeOutside =
    node.overlayBackgroundInteraction !== undefined
      ? node.overlayBackgroundInteraction === 'CLOSE_ON_CLICK_OUTSIDE'
      : true;
  let backdropColor: string | null = null;
  if (node.overlayBackground?.type === 'SOLID_COLOR' && node.overlayBackground.color) {
    backdropColor = figmaRgbaToCss(node.overlayBackground.color);
  }
  return {
    ...(pos ? { overlayPositionType: pos } : {}),
    overlayCloseOutside: closeOutside,
    overlayBackdropColor: backdropColor,
  };
}

function hasPositiveBounds(n: FigmaNode): n is FigmaNode & { absoluteBoundingBox: FigmaBox } {
  return Boolean(
    n.visible !== false &&
      n.absoluteBoundingBox &&
      n.absoluteBoundingBox.width > 0 &&
      n.absoluteBoundingBox.height > 0,
  );
}

function getDeviceViewportHeight(page: FigmaPageNode): number | undefined {
  const size = page.prototypeDevice?.size;
  if (!size || typeof size.height !== 'number' || size.height <= 0) return undefined;
  const rotated = page.prototypeDevice?.rotation === 'CCW_90';
  const h = rotated ? (size.width ?? size.height) : size.height;
  return h > 0 ? Math.round(h) : undefined;
}

/**
 * Collects screen-level FRAME / COMPONENT / INSTANCE nodes on a page, recursing through
 * SECTION, GROUP, and extracting top-level COMPONENT_SET variants when used as screens.
 */
export function collectPageFrames(
  page: FigmaNode,
  diag?: FigmaDiagnosticAccumulator,
  depth = 0,
  currentSectionId?: string,
): (FigmaNode & { absoluteBoundingBox: FigmaBox; __sectionId?: string })[] {
  const out: (FigmaNode & { absoluteBoundingBox: FigmaBox; __sectionId?: string })[] = [];
  if (depth > MAX_CONTAINER_DEPTH) return out;
  for (const child of page.children ?? []) {
    if (child.visible === false) continue;
    if (
      (child.type === 'FRAME' || child.type === 'COMPONENT' || child.type === 'INSTANCE') &&
      hasPositiveBounds(child)
    ) {
      out.push(Object.assign(child, currentSectionId ? { __sectionId: currentSectionId } : {}));
    } else if (child.type === 'SECTION') {
      out.push(...collectPageFrames(child, diag, depth + 1, child.id));
    } else if (child.type === 'GROUP' && Array.isArray(child.children)) {
      const inner = collectPageFrames(child, diag, depth + 1, currentSectionId);
      out.push(...inner);
    } else if (child.type === 'COMPONENT_SET' && Array.isArray(child.children)) {
      // Only include COMPONENT_SET variants as top-level screens if they look like full screens
      // (width >= 260 && height >= 400) or have outgoing prototype flow links
      for (const variant of child.children) {
        if (variant.visible === false || variant.type !== 'COMPONENT' || !hasPositiveBounds(variant)) {
          continue;
        }
        const b = variant.absoluteBoundingBox;
        const looksLikeScreen = b.width >= 260 && b.height >= 400;
        if (looksLikeScreen) {
          out.push(
            Object.assign(variant, currentSectionId ? { __sectionId: currentSectionId } : {}),
          );
        }
      }
    }
  }
  return out;
}

function indexMasterComponentSubtree(
  node: FigmaNode,
  ownerComponentId: string,
  masterNodeById: Map<string, { node: FigmaNode; ownerComponentId: string }>,
) {
  masterNodeById.set(node.id, { node, ownerComponentId });
  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      indexMasterComponentSubtree(child, ownerComponentId, masterNodeById);
    }
  }
}

export function buildFileInteractionIndex(pages: FigmaPageNode[]): FileInteractionIndex {
  const nodeById = new Map<string, IndexedPageNode>();
  const topLevelFramesById = new Map<
    string,
    {
      node: FigmaNode & { absoluteBoundingBox: FigmaBox };
      pageId: string;
      pageName: string;
      sectionId?: string;
      viewportHeight?: number;
    }
  >();
  const sectionToFirstFrameId = new Map<string, string>();
  const componentById = new Map<string, FigmaNode>();
  const componentSetByComponentId = new Map<string, FigmaNode>();
  const masterNodeById = new Map<string, { node: FigmaNode; ownerComponentId: string }>();

  for (const page of pages) {
    const pageName = (page.name || 'Page').slice(0, 160);
    const viewportHeight = getDeviceViewportHeight(page);
    const pageFrames = collectPageFrames(page);
    const topIds = new Set<string>();

    for (const f of pageFrames) {
      topIds.add(f.id);
      const sectionId = (f as { __sectionId?: string }).__sectionId;
      topLevelFramesById.set(f.id, {
        node: f,
        pageId: page.id,
        pageName,
        sectionId,
        viewportHeight,
      });
      if (sectionId && !sectionToFirstFrameId.has(sectionId)) {
        sectionToFirstFrameId.set(sectionId, f.id);
      }
    }

    const walk = (node: FigmaNode, activeSectionId?: string, activeComponentSet?: FigmaNode) => {
      const overlayMeta = extractOverlayMetaFromNode(node);
      nodeById.set(node.id, {
        node,
        name: node.name || node.type || 'Layer',
        type: node.type || 'NODE',
        visible: node.visible !== false,
        isTopLevelScreen: topIds.has(node.id),
        pageId: page.id,
        pageName,
        sectionId: activeSectionId,
        ...overlayMeta,
      });

      if (node.type === 'COMPONENT') {
        componentById.set(node.id, node);
        if (activeComponentSet) {
          componentSetByComponentId.set(node.id, activeComponentSet);
        }
        indexMasterComponentSubtree(node, node.id, masterNodeById);
      }

      const nextSection = node.type === 'SECTION' ? node.id : activeSectionId;
      const nextSet = node.type === 'COMPONENT_SET' ? node : activeComponentSet;

      if (Array.isArray(node.children)) {
        for (const child of node.children) {
          walk(child, nextSection, nextSet);
        }
      }
    };

    walk(page);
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

/**
 * Resolves effective interactions on any node by merging:
 * 1) Node's own interactions
 * 2) Inherited interactions from master COMPONENT (if node is INSTANCE)
 * 3) Inherited interactions from master child node (if node is inside an INSTANCE, ID format `I1:2;3:4`)
 */
function resolveEffectiveInteractions(
  node: FigmaNode,
  index?: FileInteractionIndex,
): { interactions: FigmaInteraction[]; legacyTargetId: string | null } {
  const own = Array.isArray(node.interactions) ? node.interactions : [];
  const inherited: FigmaInteraction[] = [];
  let legacyTargetId: string | null = node.transitionNodeID || null;

  if (index) {
    // Check nested instance override inside parent master component first (more specific)
    if (node.id.includes(';')) {
      const segments = node.id.replace(/^I/, '').split(';');
      const candidates: string[] = [];
      if (segments.length >= 3) {
        candidates.push(`I${segments.slice(1).join(';')}`);
      }
      candidates.push(segments[segments.length - 1]);
      for (const cid of candidates) {
        const masterEntry = index.masterNodeById.get(cid);
        if (masterEntry) {
          if (Array.isArray(masterEntry.node.interactions)) {
            inherited.push(...masterEntry.node.interactions);
          }
          if (!legacyTargetId && masterEntry.node.transitionNodeID) {
            legacyTargetId = masterEntry.node.transitionNodeID;
          }
          break;
        }
      }
    }

    if (node.type === 'INSTANCE' && node.componentId) {
      const master = index.componentById.get(node.componentId);
      if (master) {
        if (Array.isArray(master.interactions)) {
          const seenInhTriggers = new Set(
            inherited.map((i) => (i.trigger?.type || 'ON_CLICK').toUpperCase()),
          );
          for (const mi of master.interactions) {
            const trig = (mi.trigger?.type || 'ON_CLICK').toUpperCase();
            if (!seenInhTriggers.has(trig)) inherited.push(mi);
          }
        }
        if (!legacyTargetId && master.transitionNodeID) legacyTargetId = master.transitionNodeID;
      }
    }
  }

  if (own.length === 0) return { interactions: inherited, legacyTargetId };
  if (inherited.length === 0) return { interactions: own, legacyTargetId };

  // Merge: keep all own interactions + inherited interactions whose trigger type wasn't overridden
  const ownTriggers = new Set(own.map((i) => (i.trigger?.type || 'ON_CLICK').toUpperCase()));
  const merged = [...own];
  for (const inh of inherited) {
    const trig = (inh.trigger?.type || 'ON_CLICK').toUpperCase();
    if (!ownTriggers.has(trig)) {
      merged.push(inh);
    }
  }
  return { interactions: merged, legacyTargetId };
}

interface InstanceChainEntry {
  instanceNodeId: string;
  componentId: string;
  box: FigmaBox;
  zIndex: number;
}

interface ExtractionContext {
  frameLabel: string;
  frameBox: FigmaBox;
  screenFigmaNodeId: string;
  diag?: FigmaDiagnosticAccumulator;
  index?: FileInteractionIndex;
  activeInstances: InstanceChainEntry[];
  activeClipRects: FigmaBox[];
  zCounter: { value: number };
  discoveredVariants: Map<string, FigmaNode & { absoluteBoundingBox: FigmaBox }>;
  interactiveInstances: Map<string, PrototypeInteractiveInstanceMeta>;
  nestedScrollLayers: PrototypeNestedScrollLayerMeta[];
  fixedLayers: PrototypeFixedLayerMeta[];
  variableBindings: PrototypeVariableBindingMeta[];
  auxiliaryLayerNodes: Map<string, FigmaNode & { absoluteBoundingBox: FigmaBox }>;
  crossPageTargetIds: Set<string>;
  collectedStepsForVars: PrototypeActionStep[];
  seedVariables: Record<string, PrototypeVariableValue>;
  isAuxiliarySubtree?: boolean;
  currentBgColor?: string;
  activeVisibilityVarId?: string;
}

function countRedactedRestStrings(raw: unknown, depth = 0): number {
  if (!raw || typeof raw !== 'object' || depth > 12) return 0;
  const obj = raw as Record<string, unknown>;
  if (obj.type === 'STRING' && (obj.value === null || obj.value === undefined)) {
    return 1;
  }
  let count = 0;
  if (obj.type === 'EXPRESSION' && obj.value) {
    count += countRedactedRestStrings(obj.value, depth + 1);
  }
  if (Array.isArray(obj.expressionArguments)) {
    for (const arg of obj.expressionArguments) {
      count += countRedactedRestStrings(arg, depth + 1);
    }
  }
  return count;
}

function findEnclosingInstanceForVariant(
  targetVariantId: string,
  ctx?: ExtractionContext,
): InstanceChainEntry | null {
  if (!ctx || ctx.activeInstances.length === 0) return null;
  const targetSet = ctx.index?.componentSetByComponentId.get(targetVariantId);
  if (targetSet) {
    for (let i = ctx.activeInstances.length - 1; i >= 0; i--) {
      const entry = ctx.activeInstances[i];
      const entrySet = ctx.index?.componentSetByComponentId.get(entry.componentId);
      if (entrySet && entrySet.id === targetSet.id) {
        return entry;
      }
    }
  }
  return ctx.activeInstances[ctx.activeInstances.length - 1] ?? null;
}

function convertFigmaActionToStep(
  action: FigmaAction,
  sourceBox: FigmaBox,
  ctx?: ExtractionContext,
  nodeLabel = 'Hotspot',
): PrototypeActionStep | null {
  if (!action) return null;
  const frameLabel = ctx?.frameLabel || 'Screen';
  const diag = ctx?.diag;
  const index = ctx?.index;
  const transType = mapTransition(action.transition?.type, action.transition?.direction);
  const transDur = normalizeDurationMs(action.transition?.duration, 0);

  if (action.type === 'BACK' || action.navigation === 'BACK') {
    return {
      type: 'back',
      transitionType: transType,
      ...(transDur > 0 ? { transitionDurationMs: transDur } : {}),
    };
  }

  if (action.type === 'CLOSE' || action.navigation === 'CLOSE') {
    return {
      type: 'close_overlay',
      transitionType: transType,
      ...(transDur > 0 ? { transitionDurationMs: transDur } : {}),
    };
  }

  if (action.type === 'URL') {
    const rawUrl = typeof action.url === 'string' ? action.url.trim() : '';
    if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) return null;
    return {
      type: 'open_url',
      url: rawUrl.slice(0, 1000),
    };
  }

  if (action.type === 'SET_VARIABLE' && action.variableId) {
    const redacted = countRedactedRestStrings(action.variableValue);
    if (redacted > 0) {
      diag?.add(
        'rest_api_string_vars_redacted',
        'warning',
        'Figma REST API mengosongkan (null) nilai teks pada aksi Set variable / Conditional (keterbatasan API publik Figma). Untuk prototype berbasis Variabel Teks & layer tersembunyi, impor menggunakan Plugin Figma UTest agar 100% variabel berjalan.',
        `${frameLabel}: ${nodeLabel}`,
        redacted,
      );
    }
    const expr = normalizeFigmaExpression(action.variableValue);
    return {
      type: 'set_variable',
      variableId: action.variableId,
      variableValue: expr,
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
    for (const blk of action.conditionalBlocks) {
      const redacted = blk.condition ? countRedactedRestStrings(blk.condition) : 0;
      if (redacted > 0) {
        diag?.add(
          'rest_api_string_vars_redacted',
          'warning',
          'Figma REST API mengosongkan (null) nilai teks pada aksi Set variable / Conditional (keterbatasan API publik Figma). Untuk prototype berbasis Variabel Teks & layer tersembunyi, impor menggunakan Plugin Figma UTest agar 100% variabel berjalan.',
          `${frameLabel}: ${nodeLabel}`,
          redacted,
        );
      }
      const cond = blk.condition ? normalizeFigmaExpression(blk.condition) : null;
      const subActions: PrototypeActionStep[] = [];
      for (const sub of blk.actions ?? []) {
        const converted = convertFigmaActionToStep(sub, sourceBox, ctx, nodeLabel);
        if (converted) subActions.push(converted);
      }
      if (subActions.length > 0) {
        blocks.push({ condition: cond, actions: subActions });
      }
    }
    if (blocks.length === 0) return null;
    diag?.add(
      'variables_approximated',
      'info',
      'Logika Conditional & Figma Variables diimpor dan dijalankan secara otomatis di UTest.',
      `${frameLabel}: ${nodeLabel}`,
    );
    return {
      type: 'conditional',
      conditionalBlocks: blocks,
    };
  }

  if (action.navigation === 'SCROLL_TO' && action.destinationId) {
    const targetNode = index?.nodeById.get(action.destinationId)?.node;
    const tBox = targetNode?.absoluteBoundingBox;
    const fBox = ctx?.frameBox;
    if (tBox && fBox && fBox.width > 0 && fBox.height > 0) {
      const scrollToXPct = Math.max(0, Math.min(100, ((tBox.x - fBox.x) / fBox.width) * 100));
      const scrollToYPct = Math.max(0, Math.min(100, ((tBox.y - fBox.y) / fBox.height) * 100));
      return {
        type: 'scroll_to',
        scrollToXPct: Math.round(scrollToXPct * 100) / 100,
        scrollToYPct: Math.round(scrollToYPct * 100) / 100,
        transitionType: transType,
        ...(transDur > 0 ? { transitionDurationMs: transDur } : {}),
      };
    }
    return null;
  }

  if (action.navigation === 'CHANGE_TO') {
    if (!action.destinationId) return null;
    const targetComp = index?.componentById.get(action.destinationId);
    const enclosingInst = findEnclosingInstanceForVariant(action.destinationId, ctx);
    const safeTargetVar = sanitizeFigmaNodeId(action.destinationId);

    if (targetComp && hasPositiveBounds(targetComp)) {
      ctx?.discoveredVariants.set(targetComp.id, targetComp);
    }

    if (enclosingInst && ctx && !ctx.isAuxiliarySubtree) {
      const safeInstId = sanitizeFigmaNodeId(enclosingInst.instanceNodeId);
      const instBounds = clipHotspotBounds(enclosingInst.box, ctx.frameBox);
      if (instBounds && !ctx.interactiveInstances.has(safeInstId)) {
        const initComp = index?.componentById.get(enclosingInst.componentId);
        if (initComp && hasPositiveBounds(initComp)) {
          ctx.discoveredVariants.set(initComp.id, initComp);
        }
        const compSet = index?.componentSetByComponentId.get(enclosingInst.componentId);
        ctx.interactiveInstances.set(safeInstId, {
          instanceNodeId: safeInstId,
          ...(compSet ? { componentSetId: sanitizeFigmaNodeId(compSet.id) } : {}),
          initialVariantFigmaNodeId: sanitizeFigmaNodeId(enclosingInst.componentId),
          ...instBounds,
          zIndex: enclosingInst.zIndex,
        });
      }
      diag?.add(
        'interactive_components_imported',
        'info',
        'Komponen interaktif (Change to / Variant) diimpor otomatis agar perubahan state/teks bekerja langsung di UTest.',
        `${frameLabel}: ${nodeLabel}`,
      );
      return {
        type: 'change_to',
        instanceNodeId: safeInstId,
        targetVariantFigmaNodeId: safeTargetVar,
        transitionType: transType,
        ...(transDur > 0 ? { transitionDurationMs: transDur } : {}),
      };
    }

    // Inside a variant subtree: instanceNodeId will be injected dynamically at runtime by the enclosing slot
    return {
      type: 'change_to',
      targetVariantFigmaNodeId: safeTargetVar,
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
      diag?.add(
        'broken_destination_in_figma',
        'warning',
        'Ada interaksi Navigate/Overlay di Figma yang tujuannya kosong atau terhapus. Perbaiki link di Figma atau atur ulang lewat Perbaiki Semua.',
        `${frameLabel}: ${nodeLabel}`,
      );
      return null;
    }

    const rawDestId = action.destinationId;
    const targetInfo = index?.nodeById.get(rawDestId);
    let resolvedDestId = rawDestId;
    let targetSectionFigmaNodeId: string | null = null;

    if (targetInfo?.type === 'SECTION') {
      const firstFrameId = index?.sectionToFirstFrameId.get(rawDestId);
      if (firstFrameId) {
        resolvedDestId = firstFrameId;
        targetSectionFigmaNodeId = sanitizeFigmaNodeId(rawDestId);
        diag?.add(
          'section_target_mapped',
          'info',
          'Navigasi menuju SECTION otomatis dipetakan ke screen aktif di dalam Section tersebut.',
          `${frameLabel}: ${nodeLabel} → ${targetInfo.name}`,
        );
      }
    } else if (targetInfo && !targetInfo.isTopLevelScreen && targetInfo.visible) {
      // If destination is a non-top-level frame/component (e.g. small modal component inside a COMPONENT_SET),
      // auto-promote it to an auxiliary screen so the link NEVER breaks!
      if (
        (targetInfo.type === 'FRAME' ||
          targetInfo.type === 'COMPONENT' ||
          targetInfo.type === 'INSTANCE') &&
        hasPositiveBounds(targetInfo.node)
      ) {
        ctx?.crossPageTargetIds.add(targetInfo.node.id);
      } else {
        diag?.add(
          'target_not_imported',
          'warning',
          'Target hotspot bukan frame screen top-level. Jadikan frame di Figma atau atur ulang di Kanvas.',
          `${frameLabel}: ${nodeLabel} → ${targetInfo.name}`,
        );
      }
    } else if (targetInfo && !targetInfo.visible) {
      diag?.add(
        'target_not_imported',
        'warning',
        'Target hotspot mengarah ke frame yang disembunyikan (hidden) di Figma.',
        `${frameLabel}: ${nodeLabel} → ${targetInfo.name}`,
      );
    }

    if (targetInfo?.isTopLevelScreen) {
      ctx?.crossPageTargetIds.add(resolvedDestId);
    }

    const stepType: PrototypeActionStep['type'] =
      action.navigation === 'OVERLAY'
        ? 'overlay'
        : action.navigation === 'SWAP'
          ? 'swap_overlay'
          : 'navigate';

    const overlayPosition: PrototypeOverlayPosition =
      stepType === 'overlay' || stepType === 'swap_overlay'
        ? mapFigmaOverlayPosition(targetInfo?.overlayPositionType)
        : 'center';

    const step: PrototypeActionStep = {
      type: stepType,
      targetFigmaNodeId: sanitizeFigmaNodeId(resolvedDestId),
      ...(targetSectionFigmaNodeId ? { targetSectionFigmaNodeId } : {}),
      transitionType: transType,
      ...(transDur > 0 ? { transitionDurationMs: transDur } : {}),
      ...(stepType === 'overlay' || stepType === 'swap_overlay'
        ? {
            overlayPosition,
            overlayCloseOutside: targetInfo?.overlayCloseOutside ?? true,
            overlayBackdropColor: targetInfo?.overlayBackdropColor ?? null,
          }
        : {}),
      ...(action.preserveScrollPosition ? { preserveScrollPosition: true } : {}),
      ...(action.resetScrollPosition ? { resetScrollPosition: true } : {}),
      ...(action.resetInteractiveComponents ? { resetInteractiveComponents: true } : {}),
    };

    if (
      (stepType === 'overlay' || stepType === 'swap_overlay') &&
      overlayPosition === 'manual' &&
      action.overlayRelativePosition &&
      ctx?.frameBox
    ) {
      // Figma overlayRelativePosition is an offset (px) from the triggering node's top-left
      const absX = sourceBox.x + (action.overlayRelativePosition.x ?? 0);
      const absY = sourceBox.y + (action.overlayRelativePosition.y ?? 0);
      step.overlayRelativeX =
        Math.round(((absX - ctx.frameBox.x) / Math.max(1, ctx.frameBox.width)) * 10000) / 100;
      step.overlayRelativeY =
        Math.round(((absY - ctx.frameBox.y) / Math.max(1, ctx.frameBox.height)) * 10000) / 100;
    }

    return step;
  }

  return null;
}

function summarizeStepIntoHotspotFields(steps: PrototypeActionStep[]): {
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
      targetFigmaNodeId: s.targetFigmaNodeId ?? null,
      transitionType: s.transitionType ?? 'instant',
      overlayPosition: s.overlayPosition ?? 'center',
      actionPayload: payload,
    };
  }

  // Multi-action chain: expose primary nav/overlay target on top-level column for flow health / path analysis
  const primaryNav = steps.find(
    (s) => s.type === 'navigate' || s.type === 'overlay' || s.type === 'swap_overlay',
  );
  return {
    actionType: 'multi_action',
    targetFigmaNodeId: primaryNav?.targetFigmaNodeId ?? null,
    transitionType: primaryNav?.transitionType ?? steps[0]?.transitionType ?? 'instant',
    overlayPosition: primaryNav?.overlayPosition ?? 'center',
    actionPayload: { actions: steps },
  };
}

function getSolidFillCss(fills?: FigmaPaint[]): string | undefined {
  if (!Array.isArray(fills)) return undefined;
  const solid = fills.find((f) => f.visible !== false && f.type === 'SOLID' && f.color);
  if (!solid?.color) return undefined;
  return figmaRgbaToCss(solid.color, solid.opacity ?? 1) ?? undefined;
}

function recordVariableBindingIfAny(node: FigmaNode, ctx: ExtractionContext) {
  const bv = node.boundVariables;
  if (!bv || !node.absoluteBoundingBox) return;
  const box = node.absoluteBoundingBox;
  if (box.width <= 0 || box.height <= 0) return;

  const bounds = clipHotspotBounds(box, ctx.frameBox, ctx.activeClipRects);
  if (!bounds) return;

  const fillColor = getSolidFillCss(node.fills);
  const alignRaw = node.style?.textAlignHorizontal?.toLowerCase();
  const textAlign: 'left' | 'center' | 'right' =
    alignRaw === 'center' ? 'center' : alignRaw === 'right' ? 'right' : 'left';
  const fontSizePx = node.style?.fontSize ?? 14;
  const fontWeight = node.style?.fontWeight ?? 400;
  const cornerRadiusPx =
    typeof node.cornerRadius === 'number' && node.cornerRadius > 0
      ? Math.round(node.cornerRadius)
      : undefined;
  const fillAlias = Array.isArray(bv.fills) ? bv.fills.find((f) => f && f.id) : undefined;
  const strokeAlias = Array.isArray(bv.strokes) ? bv.strokes.find((f) => f && f.id) : undefined;
  const widthVarId = bv.width?.id || bv.size?.x?.id || undefined;
  const heightVarId = bv.height?.id || bv.size?.y?.id || undefined;

  if (bv.characters?.id && node.type === 'TEXT') {
    const varId = bv.characters.id;
    const defaultText = node.characters ?? '';
    if (!Object.prototype.hasOwnProperty.call(ctx.seedVariables, varId)) {
      ctx.seedVariables[varId] = defaultText;
    }
    const multiline = defaultText.includes('\n') || box.height > fontSizePx * 1.9;
    ctx.variableBindings.push({
      nodeId: sanitizeFigmaNodeId(node.id),
      variableId: varId,
      kind: 'text',
      ...bounds,
      defaultText,
      fontSizePx,
      fontWeight,
      color: fillColor ?? '#111827',
      ...(fillAlias?.id ? { colorVariableId: fillAlias.id } : {}),
      ...(ctx.currentBgColor ? { bgColor: ctx.currentBgColor } : {}),
      ...(multiline ? { multiline: true } : {}),
      textAlign,
    });
  }

  if (bv.visible?.id && node.id !== ctx.screenFigmaNodeId) {
    const varId = bv.visible.id;
    const initialVisible = node.visible !== false;
    if (!Object.prototype.hasOwnProperty.call(ctx.seedVariables, varId)) {
      ctx.seedVariables[varId] = initialVisible;
    }
    if (node.type === 'TEXT') {
      const defaultText = node.characters ?? '';
      const multiline = defaultText.includes('\n') || box.height > fontSizePx * 1.9;
      ctx.variableBindings.push({
        nodeId: sanitizeFigmaNodeId(node.id),
        variableId: varId,
        kind: 'visible_text',
        ...bounds,
        defaultText,
        initialVisible,
        fontSizePx,
        fontWeight,
        color: fillColor ?? '#111827',
        ...(ctx.currentBgColor ? { bgColor: ctx.currentBgColor } : {}),
        ...(multiline ? { multiline: true } : {}),
        textAlign,
      });
    } else if (hasPositiveBounds(node)) {
      const safeLayerId = sanitizeFigmaNodeId(node.id);
      // Note: initially-visible layers hide via bgColor mask (0 extra PNGs);
      // Figma REST /v1/images returns null for visible:false nodes, so only Plugin can render hidden layers.
      ctx.variableBindings.push({
        nodeId: safeLayerId,
        variableId: varId,
        kind: 'visible_layer',
        ...bounds,
        initialVisible,
        ...(ctx.currentBgColor ? { bgColor: ctx.currentBgColor } : {}),
        ...(cornerRadiusPx ? { borderRadiusPx: cornerRadiusPx } : {}),
      });
    }
  }

  if (node.type !== 'TEXT' && fillAlias?.id) {
    if (!Object.prototype.hasOwnProperty.call(ctx.seedVariables, fillAlias.id) && fillColor) {
      ctx.seedVariables[fillAlias.id] = fillColor;
    }
    ctx.variableBindings.push({
      nodeId: sanitizeFigmaNodeId(node.id),
      variableId: fillAlias.id,
      kind: 'fill_color',
      ...bounds,
      ...(fillColor ? { defaultColor: fillColor } : {}),
      ...(cornerRadiusPx ? { borderRadiusPx: cornerRadiusPx } : {}),
    });
  }

  if (node.type !== 'TEXT' && strokeAlias?.id) {
    const strokeColor = getSolidFillCss(node.strokes);
    if (!Object.prototype.hasOwnProperty.call(ctx.seedVariables, strokeAlias.id) && strokeColor) {
      ctx.seedVariables[strokeAlias.id] = strokeColor;
    }
    ctx.variableBindings.push({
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
    if (!Object.prototype.hasOwnProperty.call(ctx.seedVariables, widthVarId)) {
      ctx.seedVariables[widthVarId] = defPx;
    }
    ctx.variableBindings.push({
      nodeId: sanitizeFigmaNodeId(node.id),
      variableId: widthVarId,
      kind: 'width_px',
      ...bounds,
      defaultPx: defPx,
      ...(fillColor ? { color: fillColor } : {}),
      ...(ctx.currentBgColor ? { bgColor: ctx.currentBgColor } : {}),
      ...(cornerRadiusPx ? { borderRadiusPx: cornerRadiusPx } : {}),
    });
  }

  if (heightVarId) {
    const defPx = Math.round(box.height * 100) / 100;
    if (!Object.prototype.hasOwnProperty.call(ctx.seedVariables, heightVarId)) {
      ctx.seedVariables[heightVarId] = defPx;
    }
    ctx.variableBindings.push({
      nodeId: sanitizeFigmaNodeId(node.id),
      variableId: heightVarId,
      kind: 'height_px',
      ...bounds,
      defaultPx: defPx,
      ...(fillColor ? { color: fillColor } : {}),
      ...(ctx.currentBgColor ? { bgColor: ctx.currentBgColor } : {}),
      ...(cornerRadiusPx ? { borderRadiusPx: cornerRadiusPx } : {}),
    });
  }
}

function getChildrenUnionBounds(children: FigmaNode[]): FigmaBox | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const c of children) {
    if (c.visible === false || !c.absoluteBoundingBox) continue;
    const b = c.absoluteBoundingBox;
    if (b.width <= 0 || b.height <= 0) continue;
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.width);
    maxY = Math.max(maxY, b.y + b.height);
  }
  if (!Number.isFinite(minX) || maxX <= minX || maxY <= minY) return null;
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

export function collectHotspotsFromNode(
  node: FigmaNode,
  screenFigmaNodeId: string,
  frameBox: FigmaBox,
  out: FigmaPlanHotspot[],
  ctx?: Partial<ExtractionContext>,
) {
  const fullCtx: ExtractionContext = {
    frameLabel: ctx?.frameLabel || node.name || 'Screen',
    frameBox,
    screenFigmaNodeId,
    diag: ctx?.diag,
    index: ctx?.index,
    activeInstances: ctx?.activeInstances ?? [],
    activeClipRects: ctx?.activeClipRects ?? [],
    zCounter: ctx?.zCounter ?? { value: 0 },
    discoveredVariants: ctx?.discoveredVariants ?? new Map(),
    interactiveInstances: ctx?.interactiveInstances ?? new Map(),
    nestedScrollLayers: ctx?.nestedScrollLayers ?? [],
    fixedLayers: ctx?.fixedLayers ?? [],
    variableBindings: ctx?.variableBindings ?? [],
    auxiliaryLayerNodes: ctx?.auxiliaryLayerNodes ?? new Map(),
    crossPageTargetIds: ctx?.crossPageTargetIds ?? new Set(),
    collectedStepsForVars: ctx?.collectedStepsForVars ?? [],
    seedVariables: ctx?.seedVariables ?? {},
    isAuxiliarySubtree: ctx?.isAuxiliarySubtree ?? false,
    currentBgColor: ctx?.currentBgColor,
    activeVisibilityVarId: ctx?.activeVisibilityVarId,
  };

  // Capture variable bindings BEFORE skipping hidden nodes (hidden text/layers shown via SET_VARIABLE!)
  if (node.boundVariables) {
    recordVariableBindingIfAny(node, fullCtx);
  }

  if (node.visible === false) return;

  const isRoot = node.id === screenFigmaNodeId;
  const box = node.absoluteBoundingBox;
  const nodeLabel = (node.name || 'Hotspot').slice(0, 160);
  const nodeFillColor = getSolidFillCss(node.fills);
  const nextBgColor = node.type !== 'TEXT' && nodeFillColor ? nodeFillColor : fullCtx.currentBgColor;
  const nextVisVarId =
    !isRoot && node.boundVariables?.visible?.id
      ? node.boundVariables.visible.id
      : fullCtx.activeVisibilityVarId;

  // Detect Fixed / Sticky bars on scrollable top-level screens (extract as separate pinned layer)
  if (
    !isRoot &&
    !fullCtx.isAuxiliarySubtree &&
    box &&
    box.width > 0 &&
    box.height > 0 &&
    (node.scrollBehavior === 'FIXED' || node.scrollBehavior === 'STICKY_SCROLLS' || node.isFixed === true)
  ) {
    const rootNode = fullCtx.index?.nodeById.get(screenFigmaNodeId)?.node;
    const rootScroll = mapScrollDirection(rootNode?.overflowDirection);
    if (rootScroll === 'vertical' || rootScroll === 'both') {
      const bounds = clipHotspotBounds(box, frameBox, fullCtx.activeClipRects);
      if (bounds) {
        const safeLayerId = sanitizeFigmaNodeId(node.id);
        const viewportH =
          fullCtx.index?.topLevelFramesById.get(screenFigmaNodeId)?.viewportHeight ||
          Math.min(frameBox.height, 844);
        const relTop = box.y - frameBox.y;
        const pin: PrototypeFixedLayerMeta['pin'] =
          relTop <= viewportH * 0.25
            ? 'top'
            : relTop >= viewportH * 0.55 || box.y + box.height >= frameBox.y + viewportH * 0.85
              ? 'bottom'
              : 'floating';
        fullCtx.auxiliaryLayerNodes.set(node.id, node as FigmaNode & { absoluteBoundingBox: FigmaBox });
        fullCtx.fixedLayers.push({
          layerNodeId: safeLayerId,
          layerFigmaNodeId: safeLayerId,
          pin,
          ...bounds,
          zIndex: fullCtx.zCounter.value++,
        });
        fullCtx.diag?.add(
          'fixed_layers_imported',
          'info',
          'Elemen Fixed/Sticky (header/bottom bar) diimpor sebagai lapisan menempel saat layar digulir.',
          `${fullCtx.frameLabel}: ${nodeLabel}`,
        );
        // Hotspots inside fixed layer are extracted onto the layer screen itself
        return;
      }
    }
  }

  // Detect Nested Scrollable Child Frames (horizontal carousel / inner vertical scroll panel)
  if (
    !isRoot &&
    !fullCtx.isAuxiliarySubtree &&
    box &&
    box.width > 0 &&
    box.height > 0 &&
    Array.isArray(node.children) &&
    node.children.length > 0
  ) {
    const childScroll = mapScrollDirection(node.overflowDirection);
    if (childScroll !== 'none') {
      const union = getChildrenUnionBounds(node.children);
      const overflowsX = union ? union.width > box.width + 8 : false;
      const overflowsY = union ? union.height > box.height + 8 : false;
      if (union && (overflowsX || overflowsY)) {
        // Prefer rendering a single inner wrapper child (Figma Auto-Layout carousel/list pattern)
        // because Figma /v1/images clips a parent frame with clipsContent=true
        const visibleChildren = node.children.filter(
          (c) => c.visible !== false && hasPositiveBounds(c),
        ) as (FigmaNode & { absoluteBoundingBox: FigmaBox })[];
        const contentNode =
          visibleChildren.length === 1 &&
          (visibleChildren[0].absoluteBoundingBox.width > box.width + 8 ||
            visibleChildren[0].absoluteBoundingBox.height > box.height + 8)
            ? visibleChildren[0]
            : null;
        const viewportBounds = clipHotspotBounds(box, frameBox, fullCtx.activeClipRects);
        if (contentNode && viewportBounds) {
          const safeLayerId = sanitizeFigmaNodeId(contentNode.id);
          fullCtx.auxiliaryLayerNodes.set(contentNode.id, contentNode);
          fullCtx.nestedScrollLayers.push({
            layerNodeId: sanitizeFigmaNodeId(node.id),
            layerFigmaNodeId: safeLayerId,
            ...viewportBounds,
            contentWidth: Math.round(contentNode.absoluteBoundingBox.width),
            contentHeight: Math.round(contentNode.absoluteBoundingBox.height),
            scrollDirection: childScroll,
            zIndex: fullCtx.zCounter.value++,
          });
          fullCtx.diag?.add(
            'nested_scroll_imported',
            'info',
            'Container scroll/carousel di dalam frame diimpor sebagai area scroll independen lengkap dengan hotspot-nya.',
            `${fullCtx.frameLabel}: ${nodeLabel}`,
          );
          return;
        }
      }
    }
  }

  const nextInstances =
    node.type === 'INSTANCE' && node.componentId && box && box.width > 0 && box.height > 0
      ? [
          ...fullCtx.activeInstances,
          {
            instanceNodeId: node.id,
            componentId: node.componentId,
            box,
            zIndex: fullCtx.zCounter.value,
          },
        ]
      : fullCtx.activeInstances;

  const nodeCtx: ExtractionContext = { ...fullCtx, activeInstances: nextInstances };

  const { interactions: effectiveInteractions, legacyTargetId } = resolveEffectiveInteractions(
    node,
    fullCtx.index,
  );

  if (box && box.width > 0 && box.height > 0) {
    let addedAnyFromModern = false;

    for (const inter of effectiveInteractions) {
      const trigType = normalizeTriggerType(inter.trigger?.type);
      if (!trigType) {
        fullCtx.diag?.add(
          'trigger_unsupported',
          'info',
          `Trigger ${inter.trigger?.type || 'khusus'} (mis. media) tidak didukung dan dilewati.`,
          `${fullCtx.frameLabel}: ${nodeLabel}`,
        );
        continue;
      }

      const rawActions = Array.isArray(inter.actions) ? inter.actions : [];
      const steps: PrototypeActionStep[] = [];
      for (const act of rawActions) {
        const converted = convertFigmaActionToStep(act, box, nodeCtx, nodeLabel);
        if (converted) {
          steps.push(converted);
          fullCtx.collectedStepsForVars.push(converted);
        }
      }

      if (steps.length === 0) continue;

      const bounds = isRoot
        ? { xPct: 0, yPct: 0, wPct: 100, hPct: 100 }
        : clipHotspotBounds(box, frameBox, fullCtx.activeClipRects);

      if (!bounds) {
        fullCtx.diag?.add(
          'off_frame_hotspot',
          'warning',
          'Ada hotspot yang berada di luar batas frame/clip container sehingga dilewati.',
          `${fullCtx.frameLabel}: ${nodeLabel}`,
        );
        continue;
      }

      const triggerConfig: PrototypeTriggerConfig = {};
      if (trigType === 'after_timeout') {
        triggerConfig.timeoutMs = normalizeDurationMs(inter.trigger?.timeout, 800);
      } else if (
        trigType === 'mouse_enter' ||
        trigType === 'mouse_leave' ||
        trigType === 'mouse_down' ||
        trigType === 'mouse_up' ||
        trigType === 'touch_down' ||
        trigType === 'touch_up'
      ) {
        const d = normalizeDurationMs(inter.trigger?.delay, 0);
        if (d > 0) triggerConfig.delayMs = d;
      } else if (trigType === 'on_key_down' && Array.isArray(inter.trigger?.keyCodes)) {
        triggerConfig.keyCodes = inter.trigger.keyCodes.filter(
          (k): k is number => typeof k === 'number' && Number.isFinite(k),
        );
      } else if (trigType === 'on_drag') {
        triggerConfig.dragDirection = inferDragDirectionFromActions(rawActions);
      }

      const summary = summarizeStepIntoHotspotFields(steps);
      const payloadWithVis = nextVisVarId
        ? { ...summary.actionPayload, visibilityVariableId: nextVisVarId }
        : summary.actionPayload;

      out.push({
        screenFigmaNodeId: sanitizeFigmaNodeId(screenFigmaNodeId),
        figmaNodeId: sanitizeFigmaNodeId(node.id),
        label: nodeLabel,
        ...bounds,
        zIndex: fullCtx.zCounter.value++,
        triggerType: trigType,
        triggerConfig,
        actionType: summary.actionType,
        actionPayload: payloadWithVis,
        targetFigmaNodeId: summary.targetFigmaNodeId,
        transitionType: summary.transitionType,
        overlayPosition: summary.overlayPosition,
      });
      addedAnyFromModern = true;

      if (isRoot && trigType === 'on_click') {
        fullCtx.diag?.add(
          'root_frame_hotspot',
          'info',
          'Interaksi klik pada root frame (mis. splash/intro tap-anywhere) diimpor sebagai hotspot layar penuh di belakang tombol anak.',
          fullCtx.frameLabel,
        );
      }
    }

    if (!addedAnyFromModern && effectiveInteractions.length === 0 && legacyTargetId) {
      const bounds = isRoot
        ? { xPct: 0, yPct: 0, wPct: 100, hPct: 100 }
        : clipHotspotBounds(box, frameBox, fullCtx.activeClipRects);
      if (bounds) {
        out.push({
          screenFigmaNodeId: sanitizeFigmaNodeId(screenFigmaNodeId),
          figmaNodeId: sanitizeFigmaNodeId(node.id),
          label: nodeLabel,
          ...bounds,
          zIndex: fullCtx.zCounter.value++,
          triggerType: 'on_click',
          triggerConfig: {},
          actionType: 'navigate',
          actionPayload: {},
          targetFigmaNodeId: sanitizeFigmaNodeId(legacyTargetId),
          transitionType: 'instant',
          overlayPosition: 'center',
        });
      }
    }
  }

  // Push ancestor clip rect if this non-root container clips its children
  const nextClips =
    !isRoot && node.clipsContent === true && box && box.width > 0 && box.height > 0
      ? [...fullCtx.activeClipRects, box]
      : fullCtx.activeClipRects;

  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      collectHotspotsFromNode(child, screenFigmaNodeId, frameBox, out, {
        ...nodeCtx,
        activeClipRects: nextClips,
        currentBgColor: nextBgColor,
        activeVisibilityVarId: nextVisVarId,
      });
    }
  }
}

async function fetchFigmaJson<T>(url: string, token: string, attempt = 0, timeoutMs = 28_000): Promise<T> {
  const res = await fetch(url, {
    headers: { 'X-Figma-Token': token },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (res.status === 429) {
    const tier = res.headers.get('X-Figma-Plan-Tier') || '';
    const retryAfterSec = Number(res.headers.get('Retry-After'));
    if (
      attempt === 0 &&
      tier.toLowerCase() !== 'starter' &&
      Number.isFinite(retryAfterSec) &&
      retryAfterSec >= 1 &&
      retryAfterSec <= 10
    ) {
      await new Promise((resolve) => setTimeout(resolve, retryAfterSec * 1000));
      return fetchFigmaJson<T>(url, token, 1, timeoutMs);
    }
    throw new FigmaImportError(
      429,
      'FIGMA_RATE_LIMIT',
      `Figma API membatasi permintaan (429${tier ? `, plan ${tier}` : ''}). Akun Starter dibatasi ~6 request/bulan; gunakan tab Plugin Figma yang gratis dan tanpa batas.`,
    );
  }
  if (res.status === 401 || res.status === 403) {
    throw new FigmaImportError(
      401,
      'UNAUTHORIZED',
      'Token Figma tidak valid atau tidak memiliki akses baca ke file ini.',
    );
  }
  if (res.status === 404) {
    throw new FigmaImportError(404, 'NOT_FOUND', 'File Figma tidak ditemukan.');
  }
  if (!res.ok) {
    throw new FigmaImportError(
      502,
      'INTERNAL_ERROR',
      `Figma API gagal merespons (${res.status}).`,
    );
  }
  return (await res.json()) as T;
}

function normalizeImageMimeType(contentType: string | null): string {
  const lower = (contentType || '').toLowerCase();
  if (lower.includes('image/jpeg') || lower.includes('image/jpg')) return 'image/jpeg';
  if (lower.includes('image/webp')) return 'image/webp';
  return 'image/png';
}

type ImageFetchResult =
  | { ok: true; buf: Buffer; mimeType: string }
  | { ok: false; reason: string; oversize?: boolean };

async function fetchAllowedFigmaImage(url: string): Promise<ImageFetchResult> {
  let currentUrl = url;
  for (let hop = 0; hop < 3; hop++) {
    if (!isAllowedFigmaImageUrl(currentUrl)) {
      throw new FigmaImportError(400, 'VALIDATION_ERROR', 'URL gambar Figma tidak diizinkan.');
    }
    let res: Response;
    try {
      res = await fetch(currentUrl, {
        redirect: 'manual',
        signal: AbortSignal.timeout(20_000),
      });
    } catch (err) {
      const msg = err instanceof Error && err.name === 'TimeoutError' ? 'timeout (>20 dtk)' : 'gagal jaringan';
      return { ok: false, reason: msg };
    }
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) return { ok: false, reason: 'redirect kosong' };
      currentUrl = new URL(location, currentUrl).toString();
      continue;
    }
    if (!res.ok) return { ok: false, reason: `HTTP ${res.status}` };
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length === 0) return { ok: false, reason: 'file kosong' };
    if (buf.length > 4 * 1024 * 1024) {
      return {
        ok: false,
        oversize: true,
        reason: `ukuran ${(buf.length / (1024 * 1024)).toFixed(1)} MB (> 4 MB)`,
      };
    }
    return {
      ok: true,
      buf,
      mimeType: normalizeImageMimeType(res.headers.get('content-type')),
    };
  }
  return { ok: false, reason: 'terlalu banyak redirect' };
}

function sortFrames(
  frames: (FigmaNode & { absoluteBoundingBox: FigmaBox })[],
  startIds: Set<string>,
  primaryStartId: string | null,
) {
  return frames.slice().sort((a, b) => {
    if (primaryStartId) {
      if (a.id === primaryStartId && b.id !== primaryStartId) return -1;
      if (b.id === primaryStartId && a.id !== primaryStartId) return 1;
    }
    const aStart = startIds.has(a.id) ? 0 : 1;
    const bStart = startIds.has(b.id) ? 0 : 1;
    if (aStart !== bStart) return aStart - bStart;
    const ax = a.absoluteBoundingBox.x;
    const bx = b.absoluteBoundingBox.x;
    const ay = a.absoluteBoundingBox.y;
    const by = b.absoluteBoundingBox.y;
    return Math.abs(ay - by) < 120 ? ax - bx : ay - by;
  });
}

function toPlanFrame(
  f: FigmaNode & { absoluteBoundingBox: FigmaBox },
  idx: number,
  opts?: {
    screenKind?: 'screen' | 'variant' | 'layer';
    pageId?: string;
    pageName?: string;
    sectionId?: string;
    viewportHeight?: number;
    diag?: FigmaDiagnosticAccumulator;
  },
): FigmaPlanFrame {
  const scrollDirection = mapScrollDirection(f.overflowDirection);
  const rawW = Math.round(f.absoluteBoundingBox.width);
  const rawH = Math.round(f.absoluteBoundingBox.height);
  const width = Math.max(1, Math.min(4096, rawW));
  const height = Math.max(1, Math.min(16000, rawH));
  if ((width !== rawW || height !== rawH) && opts?.diag) {
    opts.diag.add(
      'dimension_clamped',
      'info',
      'Dimensi frame melebihi batas (lebar 4096px / tinggi 16000px) dan disesuaikan otomatis.',
      `${f.name || `Screen ${idx + 1}`} (${rawW}×${rawH})`,
    );
  }
  const overlayMeta = extractOverlayMetaFromNode(f);
  const screenMeta: PrototypeScreenMeta = {
    ...(opts?.sectionId ? { sectionFigmaNodeId: sanitizeFigmaNodeId(opts.sectionId) } : {}),
    ...(opts?.viewportHeight ? { viewportHeight: opts.viewportHeight } : {}),
    ...overlayMeta,
  };
  return {
    figmaNodeId: sanitizeFigmaNodeId(f.id),
    name: (f.name || `Screen ${idx + 1}`).slice(0, 200),
    width,
    height,
    scrollDirection,
    screenKind: opts?.screenKind ?? 'screen',
    screenMeta,
    ...(opts?.pageId ? { pageId: opts.pageId } : {}),
    ...(opts?.pageName ? { pageName: opts.pageName } : {}),
  };
}

export function mapPageNodeToFrames(
  pageNode: FigmaPageNode,
  preferredNodeId: string | null,
): {
  frames: FigmaPlanFrame[];
  flowStartFigmaNodeIds: string[];
  diagnostics: FigmaImportDiagnostic[];
} {
  const diag = new FigmaDiagnosticAccumulator();
  const rawFrames = collectPageFrames(pageNode, diag);
  if (rawFrames.length === 0) {
    return { frames: [], flowStartFigmaNodeIds: [], diagnostics: diag.list() };
  }

  const flowStartIds = new Set<string>(
    (pageNode.flowStartingPoints ?? []).map((f) => f.nodeId).filter(Boolean),
  );
  if (pageNode.prototypeStartNodeID) flowStartIds.add(pageNode.prototypeStartNodeID);
  if (preferredNodeId && rawFrames.some((f) => f.id === preferredNodeId)) {
    flowStartIds.add(preferredNodeId);
  }

  const primaryStartId =
    (preferredNodeId && rawFrames.some((f) => f.id === preferredNodeId) ? preferredNodeId : null) ||
    pageNode.flowStartingPoints?.[0]?.nodeId ||
    pageNode.prototypeStartNodeID ||
    rawFrames[0].id;

  const viewportHeight = getDeviceViewportHeight(pageNode);
  const sortedFrames = sortFrames(rawFrames, flowStartIds, primaryStartId);
  const frames = sortedFrames.map((f, idx) =>
    toPlanFrame(f, idx, {
      screenKind: 'screen',
      pageId: pageNode.id,
      pageName: pageNode.name || 'Page',
      sectionId: (f as { __sectionId?: string }).__sectionId,
      viewportHeight,
      diag,
    }),
  );

  return {
    frames,
    flowStartFigmaNodeIds: Array.from(flowStartIds).map((id) => sanitizeFigmaNodeId(id)),
    diagnostics: diag.list(),
  };
}

export function resolvePageIdFromScopedDoc(
  pages: { id: string }[],
  scopedDoc: { children?: FigmaPageNode[] } | undefined,
  nodeId: string,
): string | null {
  const validIds = new Set(pages.map((p) => p.id));
  const canvases = scopedDoc?.children ?? [];
  const containsNode = (n: FigmaNode): boolean => {
    if (n.id === nodeId) return true;
    return Array.isArray(n.children) && n.children.some(containsNode);
  };
  for (const canvas of canvases) {
    if (validIds.has(canvas.id) && containsNode(canvas)) {
      return canvas.id;
    }
  }
  const nonEmpty = canvases.find(
    (c) => validIds.has(c.id) && Array.isArray(c.children) && c.children.length > 0,
  );
  return nonEmpty?.id ?? null;
}

export async function fetchFigmaPageFrames(params: {
  fileKey: string;
  accessToken: string;
  pageId: string;
  preferredNodeId?: string | null;
}): Promise<FigmaPageFramesResult> {
  const cacheKey = `${params.fileKey}:${params.pageId}:${hashTokenForCache(params.accessToken)}`;
  let pageNode = getCachedPageTree(cacheKey);
  if (!pageNode) {
    const res = await fetchFigmaJson<FigmaNodesResponse>(
      `https://api.figma.com/v1/files/${params.fileKey}/nodes?ids=${encodeURIComponent(params.pageId)}&depth=6`,
      params.accessToken,
    );
    pageNode =
      res.nodes?.[params.pageId]?.document ?? Object.values(res.nodes ?? {})[0]?.document ?? null;
  }
  if (!pageNode) {
    throw new FigmaImportError(404, 'NOT_FOUND', 'Halaman Figma tidak ditemukan.');
  }

  const mapped = mapPageNodeToFrames(pageNode, params.preferredNodeId ?? null);
  return {
    pageId: params.pageId,
    frames: mapped.frames,
    flowStartFigmaNodeIds: mapped.flowStartFigmaNodeIds,
    diagnostics: mapped.diagnostics,
  };
}

export async function buildFigmaImportPlan(params: {
  figmaUrl: string;
  accessToken: string;
}): Promise<FigmaImportPlan> {
  const parsedUrl = parseFigmaUrl(params.figmaUrl);
  if (!parsedUrl) {
    throw new FigmaImportError(
      400,
      'VALIDATION_ERROR',
      'URL Figma tidak valid. Gunakan link file/design/proto dari figma.com.',
    );
  }

  const preferredNodeId = parsedUrl.startingPointNodeId ?? parsedUrl.nodeId;

  // Phase 1: shallow depth=1 file fetch to index pages without downloading the full layer tree
  const fileData = await fetchFigmaJson<FigmaFileResponse>(
    `https://api.figma.com/v1/files/${parsedUrl.fileKey}?depth=1`,
    params.accessToken,
  );

  const rawPages = fileData.document?.children ?? [];
  if (rawPages.length === 0) {
    throw new FigmaImportError(400, 'VALIDATION_ERROR', 'File Figma tidak memiliki halaman.');
  }

  const pages: FigmaPlanPage[] = rawPages.map((p) => ({
    id: p.id,
    name: (p.name || 'Page').slice(0, 160),
  }));

  let defaultPageId = pages[0].id;
  if (parsedUrl.pageId && pages.some((p) => p.id === parsedUrl.pageId)) {
    defaultPageId = parsedUrl.pageId;
  } else if (preferredNodeId) {
    const directPage = pages.find((p) => p.id === preferredNodeId);
    if (directPage) {
      defaultPageId = directPage.id;
    } else {
      try {
        const scoped = await fetchFigmaJson<FigmaFileResponse>(
          `https://api.figma.com/v1/files/${parsedUrl.fileKey}?ids=${encodeURIComponent(preferredNodeId)}`,
          params.accessToken,
        );
        const ownerPageId = resolvePageIdFromScopedDoc(pages, scoped.document, preferredNodeId);
        if (ownerPageId) defaultPageId = ownerPageId;
      } catch {
        // Fallback to first page if scoped node lookup fails
      }
    }
  }

  const initialRes = await fetchFigmaPageFrames({
    fileKey: parsedUrl.fileKey,
    accessToken: params.accessToken,
    pageId: defaultPageId,
    preferredNodeId,
  });

  let initialPageFrames = initialRes.frames;
  let flowStartFigmaNodeIds = initialRes.flowStartFigmaNodeIds ?? [];
  let diagnostics = initialRes.diagnostics ?? [];

  if (initialPageFrames.length === 0 && !preferredNodeId && pages.length > 1) {
    const maxScan = Math.min(pages.length, 5);
    for (let i = 1; i < maxScan; i++) {
      const candidateRes = await fetchFigmaPageFrames({
        fileKey: parsedUrl.fileKey,
        accessToken: params.accessToken,
        pageId: pages[i].id,
        preferredNodeId: null,
      });
      if (candidateRes.frames.length > 0) {
        defaultPageId = pages[i].id;
        initialPageFrames = candidateRes.frames;
        flowStartFigmaNodeIds = candidateRes.flowStartFigmaNodeIds ?? [];
        diagnostics = candidateRes.diagnostics ?? [];
        break;
      }
    }
  }

  return {
    fileKey: parsedUrl.fileKey,
    fileName: fileData.name ?? null,
    defaultPageId,
    preferredStartNodeId: preferredNodeId ? sanitizeFigmaNodeId(preferredNodeId) : null,
    pages,
    initialPageFrames,
    flowStartFigmaNodeIds,
    diagnostics,
  };
}

/**
 * Fetches full file JSON (cached 5 min) so cross-page destinationIds are NEVER nulled
 * and master COMPONENT / COMPONENT_SET definitions on Design System pages are fully visible.
 * Falls back gracefully to single-page fetch if the full file exceeds timeout/size.
 */
async function loadDocumentPagesForExtraction(params: {
  fileKey: string;
  accessToken: string;
  pageId?: string;
}): Promise<FigmaPageNode[]> {
  const tokenHash = hashTokenForCache(params.accessToken);
  const fileCacheKey = `file:${params.fileKey}:${tokenHash}`;
  const cachedFile = getCachedFileTree(fileCacheKey);
  if (cachedFile?.document?.children && cachedFile.document.children.length > 0) {
    return cachedFile.document.children;
  }

  try {
    const fullFile = await fetchFigmaJson<FigmaFileResponse>(
      `https://api.figma.com/v1/files/${params.fileKey}`,
      params.accessToken,
      0,
      35_000,
    );
    const pages = fullFile.document?.children ?? [];
    if (pages.length > 0) {
      setCachedFileTree(fileCacheKey, fullFile);
      for (const p of pages) {
        setCachedPageTree(`${params.fileKey}:${p.id}:${tokenHash}`, p);
      }
      return pages;
    }
  } catch (err) {
    if (err instanceof FigmaImportError && (err.status === 401 || err.status === 404 || err.status === 429)) {
      throw err;
    }
    // Fall back to single-page fetch for gigantic files that time out
  }

  if (params.pageId) {
    const pageCacheKey = `${params.fileKey}:${params.pageId}:${tokenHash}`;
    let pageDoc = getCachedPageTree(pageCacheKey);
    if (!pageDoc) {
      const res = await fetchFigmaJson<FigmaNodesResponse>(
        `https://api.figma.com/v1/files/${params.fileKey}/nodes?ids=${encodeURIComponent(params.pageId)}`,
        params.accessToken,
      );
      pageDoc =
        res.nodes?.[params.pageId]?.document ?? Object.values(res.nodes ?? {})[0]?.document ?? null;
      if (pageDoc) setCachedPageTree(pageCacheKey, pageDoc);
    }
    return pageDoc ? [pageDoc] : [];
  }

  return [];
}

/**
 * Pure extraction engine operating on loaded Figma pages (directly testable in unit tests).
 */
export function extractPrototypeDataFromPages(params: {
  pages: FigmaPageNode[];
  selectedNodeIds: string[];
  activePageId?: string;
}): {
  hotspots: FigmaPlanHotspot[];
  overlayTargetIds: string[];
  flowStartFigmaNodeIds: string[];
  auxiliaryScreens: FigmaPlanFrame[];
  screenMetaUpdates: Record<string, PrototypeScreenMeta>;
  initialVariables: Record<string, PrototypeVariableValue>;
  diagnostics: FigmaImportDiagnostic[];
} {
  const diag = new FigmaDiagnosticAccumulator();
  const wantedSet = new Set(params.selectedNodeIds.map((id) => sanitizeFigmaNodeId(id)));
  const index = buildFileInteractionIndex(params.pages);

  const flowIds = new Set<string>();
  for (const p of params.pages) {
    if (params.activePageId && p.id !== params.activePageId) continue;
    for (const fs of p.flowStartingPoints ?? []) {
      if (fs.nodeId) flowIds.add(sanitizeFigmaNodeId(fs.nodeId));
    }
    if (p.prototypeStartNodeID) flowIds.add(sanitizeFigmaNodeId(p.prototypeStartNodeID));
  }

  const hotspots: FigmaPlanHotspot[] = [];
  const screenMetaUpdates: Record<string, PrototypeScreenMeta> = {};
  const discoveredVariants = new Map<string, FigmaNode & { absoluteBoundingBox: FigmaBox }>();
  const auxiliaryLayerNodes = new Map<string, FigmaNode & { absoluteBoundingBox: FigmaBox }>();
  const crossPageTargetIds = new Set<string>();
  const collectedStepsForVars: PrototypeActionStep[] = [];
  const seedVariables: Record<string, PrototypeVariableValue> = {};

  const processedFrameIds = new Set<string>();

  const extractSingleScreen = (
    frame: FigmaNode & { absoluteBoundingBox: FigmaBox },
    sectionId?: string,
    viewportHeight?: number,
  ) => {
    if (processedFrameIds.has(frame.id)) return;
    processedFrameIds.add(frame.id);

    const interactiveInstances = new Map<string, PrototypeInteractiveInstanceMeta>();
    const nestedScrollLayers: PrototypeNestedScrollLayerMeta[] = [];
    const fixedLayers: PrototypeFixedLayerMeta[] = [];
    const variableBindings: PrototypeVariableBindingMeta[] = [];

    collectHotspotsFromNode(frame, frame.id, frame.absoluteBoundingBox, hotspots, {
      frameLabel: frame.name || 'Screen',
      diag,
      index,
      activeInstances: [],
      activeClipRects: [],
      zCounter: { value: 0 },
      discoveredVariants,
      interactiveInstances,
      nestedScrollLayers,
      fixedLayers,
      variableBindings,
      auxiliaryLayerNodes,
      crossPageTargetIds,
      collectedStepsForVars,
      seedVariables,
    });

    const overlayMeta = extractOverlayMetaFromNode(frame);
    const safeScreenId = sanitizeFigmaNodeId(frame.id);
    screenMetaUpdates[safeScreenId] = {
      ...(sectionId ? { sectionFigmaNodeId: sanitizeFigmaNodeId(sectionId) } : {}),
      ...(viewportHeight ? { viewportHeight } : {}),
      ...overlayMeta,
      ...(interactiveInstances.size > 0
        ? { interactiveInstances: Array.from(interactiveInstances.values()) }
        : {}),
      ...(nestedScrollLayers.length > 0 ? { nestedScrollLayers } : {}),
      ...(fixedLayers.length > 0 ? { fixedLayers } : {}),
      ...(variableBindings.length > 0 ? { variableBindings } : {}),
    };
  };

  // Pass 1: extract selected frames
  for (const [, entry] of index.topLevelFramesById) {
    if (wantedSet.has(sanitizeFigmaNodeId(entry.node.id))) {
      extractSingleScreen(entry.node, entry.sectionId, entry.viewportHeight);
    }
  }

  // Pass 2: auto-pull referenced cross-page / unselected target screens (up to 2 hops, max 40 extra)
  const auxiliaryScreens: FigmaPlanFrame[] = [];
  const addedAuxIds = new Set<string>();

  let extraPulled = 0;
  for (let hop = 0; hop < 2; hop++) {
    const pendingTargets = Array.from(crossPageTargetIds).filter(
      (id) => !processedFrameIds.has(id) && !wantedSet.has(sanitizeFigmaNodeId(id)),
    );
    if (pendingTargets.length === 0) break;
    for (const targetId of pendingTargets) {
      if (extraPulled >= 40) break;
      const topEntry = index.topLevelFramesById.get(targetId);
      const fallbackInfo = index.nodeById.get(targetId);
      const targetNode =
        topEntry?.node ??
        (fallbackInfo && hasPositiveBounds(fallbackInfo.node) ? fallbackInfo.node : null);
      if (!targetNode) continue;

      extraPulled += 1;
      extractSingleScreen(targetNode, topEntry?.sectionId, topEntry?.viewportHeight);
      const safeId = sanitizeFigmaNodeId(targetNode.id);
      if (!addedAuxIds.has(safeId)) {
        addedAuxIds.add(safeId);
        const framePlan = toPlanFrame(targetNode, extraPulled, {
          screenKind: 'screen',
          pageId: topEntry?.pageId ?? fallbackInfo?.pageId,
          pageName: topEntry?.pageName ?? fallbackInfo?.pageName,
          sectionId: topEntry?.sectionId,
          viewportHeight: topEntry?.viewportHeight,
        });
        framePlan.screenMeta = screenMetaUpdates[safeId] ?? framePlan.screenMeta;
        auxiliaryScreens.push(framePlan);
        diag.add(
          'cross_page_pulled',
          'info',
          'Screen/overlay tujuan di halaman lain atau luar seleksi otomatis ikut ditarik agar semua tombol tetap terhubung.',
          `${targetNode.name || 'Screen'} (${topEntry?.pageName ?? fallbackInfo?.pageName ?? 'Page'})`,
        );
      }
    }
  }

  // Pass 3: BFS crawl all reachable CHANGE_TO variant components & extract their internal hotspots
  const processedVariants = new Set<string>();
  const variantQueue = Array.from(discoveredVariants.keys());
  let variantCount = 0;
  while (variantQueue.length > 0 && variantCount < 120) {
    const vid = variantQueue.shift()!;
    if (processedVariants.has(vid)) continue;
    processedVariants.add(vid);

    const compNode = index.componentById.get(vid);
    if (!compNode || !hasPositiveBounds(compNode)) continue;
    variantCount += 1;

    const safeVid = sanitizeFigmaNodeId(compNode.id);
    const beforeSize = discoveredVariants.size;

    collectHotspotsFromNode(compNode, compNode.id, compNode.absoluteBoundingBox, hotspots, {
      frameLabel: compNode.name || 'Variant',
      diag,
      index,
      activeInstances: [],
      activeClipRects: [],
      zCounter: { value: 0 },
      discoveredVariants,
      interactiveInstances: new Map(),
      nestedScrollLayers: [],
      fixedLayers: [],
      variableBindings: [],
      auxiliaryLayerNodes,
      crossPageTargetIds,
      collectedStepsForVars,
      seedVariables,
      isAuxiliarySubtree: true,
    });

    if (discoveredVariants.size > beforeSize) {
      for (const nextVid of discoveredVariants.keys()) {
        if (!processedVariants.has(nextVid)) variantQueue.push(nextVid);
      }
    }

    if (!addedAuxIds.has(safeVid) && !wantedSet.has(safeVid)) {
      addedAuxIds.add(safeVid);
      auxiliaryScreens.push(
        toPlanFrame(compNode, variantCount, {
          screenKind: 'variant',
        }),
      );
    }
  }

  // Pass 4: extract hotspots inside auxiliary layers (nested scroll containers & fixed bars)
  let layerIdx = 0;
  for (const [, layerNode] of auxiliaryLayerNodes) {
    if (layerIdx >= 80) break;
    layerIdx += 1;
    const safeLid = sanitizeFigmaNodeId(layerNode.id);
    collectHotspotsFromNode(layerNode, layerNode.id, layerNode.absoluteBoundingBox, hotspots, {
      frameLabel: layerNode.name || 'Layer',
      diag,
      index,
      activeInstances: [],
      activeClipRects: [],
      zCounter: { value: 0 },
      discoveredVariants,
      interactiveInstances: new Map(),
      nestedScrollLayers: [],
      fixedLayers: [],
      variableBindings: [],
      auxiliaryLayerNodes: new Map(),
      crossPageTargetIds,
      collectedStepsForVars,
      seedVariables,
      isAuxiliarySubtree: true,
    });

    if (!addedAuxIds.has(safeLid) && !wantedSet.has(safeLid)) {
      addedAuxIds.add(safeLid);
      auxiliaryScreens.push(
        toPlanFrame(layerNode, layerIdx, {
          screenKind: 'layer',
        }),
      );
    }
  }

  const overlaySet = new Set<string>();
  const markOverlaysInSteps = (steps?: PrototypeActionStep[]) => {
    if (!Array.isArray(steps)) return;
    for (const s of steps) {
      if ((s.type === 'overlay' || s.type === 'swap_overlay') && s.targetFigmaNodeId) {
        overlaySet.add(s.targetFigmaNodeId);
      }
      if (s.conditionalBlocks) {
        for (const blk of s.conditionalBlocks) markOverlaysInSteps(blk.actions);
      }
    }
  };
  for (const h of hotspots) {
    if ((h.actionType === 'overlay' || h.actionType === 'swap_overlay') && h.targetFigmaNodeId) {
      overlaySet.add(h.targetFigmaNodeId);
    }
    markOverlaysInSteps(h.actionPayload?.actions);
    if (h.actionPayload?.conditionalBlocks) {
      for (const blk of h.actionPayload.conditionalBlocks) markOverlaysInSteps(blk.actions);
    }
  }
  // Variants & layers always need transparent PNG rendering
  for (const aux of auxiliaryScreens) {
    if (aux.screenKind === 'variant' || aux.screenKind === 'layer') {
      overlaySet.add(aux.figmaNodeId);
    }
  }

  const initialVariables = inferInitialVariablesFromActions(collectedStepsForVars, seedVariables);

  return {
    hotspots,
    overlayTargetIds: Array.from(overlaySet),
    flowStartFigmaNodeIds: Array.from(flowIds),
    auxiliaryScreens,
    screenMetaUpdates,
    initialVariables,
    diagnostics: diag.list(),
  };
}

export async function extractFigmaHotspotsChunk(params: {
  fileKey: string;
  accessToken: string;
  pageId?: string;
  allPageIds?: string[];
  nodeIds: string[];
}): Promise<{
  hotspots: FigmaPlanHotspot[];
  overlayTargetIds: string[];
  flowStartFigmaNodeIds: string[];
  auxiliaryScreens: FigmaPlanFrame[];
  screenMetaUpdates: Record<string, PrototypeScreenMeta>;
  initialVariables: Record<string, PrototypeVariableValue>;
  diagnostics: FigmaImportDiagnostic[];
}> {
  const pages = await loadDocumentPagesForExtraction({
    fileKey: params.fileKey,
    accessToken: params.accessToken,
    pageId: params.pageId,
  });

  if (pages.length > 0) {
    return extractPrototypeDataFromPages({
      pages,
      selectedNodeIds: params.nodeIds,
      activePageId: params.pageId,
    });
  }

  // Fallback: direct /nodes?ids= fetch when pageId is absent and file fetch failed
  const diag = new FigmaDiagnosticAccumulator();
  const hotspots: FigmaPlanHotspot[] = [];
  const idsParam = params.nodeIds.map((id) => encodeURIComponent(id)).join(',');
  const res = await fetchFigmaJson<FigmaNodesResponse>(
    `https://api.figma.com/v1/files/${params.fileKey}/nodes?ids=${idsParam}`,
    params.accessToken,
  );
  for (const entry of Object.values(res.nodes ?? {})) {
    const doc = entry?.document;
    if (!doc || !hasPositiveBounds(doc)) continue;
    collectHotspotsFromNode(doc, doc.id, doc.absoluteBoundingBox, hotspots, {
      frameLabel: doc.name || 'Screen',
      diag,
    });
  }
  const overlaySet = new Set<string>();
  for (const h of hotspots) {
    if ((h.actionType === 'overlay' || h.actionType === 'swap_overlay') && h.targetFigmaNodeId) {
      overlaySet.add(h.targetFigmaNodeId);
    }
  }
  return {
    hotspots,
    overlayTargetIds: Array.from(overlaySet),
    flowStartFigmaNodeIds: [],
    auxiliaryScreens: [],
    screenMetaUpdates: {},
    initialVariables: {},
    diagnostics: diag.list(),
  };
}

export async function fetchFigmaRenderUrls(params: {
  fileKey: string;
  accessToken: string;
  nodeIds: string[];
  format: 'jpg' | 'png';
  scale: number;
}): Promise<{
  images: Record<string, string>;
  failedRenderIds: string[];
  diagnostics: FigmaImportDiagnostic[];
}> {
  const idsParam = params.nodeIds.map((id) => encodeURIComponent(id)).join(',');
  const imgRes = await fetchFigmaJson<{ images?: Record<string, string | null> }>(
    `https://api.figma.com/v1/images/${params.fileKey}?ids=${idsParam}&format=${params.format}&scale=${params.scale}`,
    params.accessToken,
  );

  const images: Record<string, string> = {};
  const failedRenderIds: string[] = [];
  const rawMap = imgRes.images ?? {};

  for (const nodeId of params.nodeIds) {
    const rawUrl = rawMap[nodeId];
    if (typeof rawUrl === 'string' && isAllowedFigmaImageUrl(rawUrl)) {
      images[nodeId] = rawUrl;
    } else {
      failedRenderIds.push(nodeId);
    }
  }

  const diagnostics: FigmaImportDiagnostic[] =
    failedRenderIds.length > 0
      ? [
          {
            code: 'render_null',
            severity: 'error',
            count: failedRenderIds.length,
            message:
              'Figma gagal merender sebagian frame (kemungkinan > 32 MP, vektor/font bermasalah, atau timeout di sisi Figma). Perkecil frame atau gunakan Plugin Figma.',
            frames: failedRenderIds.slice(0, 25),
          },
        ]
      : [];

  return { images, failedRenderIds, diagnostics };
}

export async function initFigmaImport(params: {
  studyId: string;
  replaceExisting: boolean;
  syncMode?: 'replace' | 'merge';
  figmaFileKey: string;
  figmaFileName: string | null;
  flowStartFigmaNodeIds?: string[];
  initialVariables?: Record<string, PrototypeVariableValue>;
  variableModes?: PrototypeVariableModesMap;
}) {
  if (params.syncMode !== 'merge' && params.replaceExisting) {
    await db.delete(prototypeScreens).where(eq(prototypeScreens.studyId, params.studyId));
  }

  const [currentStudy] = await db
    .select({ prototypeConfig: studies.prototypeConfig })
    .from(studies)
    .where(eq(studies.id, params.studyId));

  await db
    .update(studies)
    .set({
      prototypeConfig: {
        viewportPreset: currentStudy?.prototypeConfig?.viewportPreset ?? 'auto',
        figmaFileKey: params.figmaFileKey,
        figmaFileName: params.figmaFileName ?? currentStudy?.prototypeConfig?.figmaFileName ?? null,
        lastSyncedAt: currentStudy?.prototypeConfig?.lastSyncedAt ?? null,
        flowStartFigmaNodeIds:
          params.flowStartFigmaNodeIds ??
          currentStudy?.prototypeConfig?.flowStartFigmaNodeIds ??
          [],
        lastImportDiagnostics: currentStudy?.prototypeConfig?.lastImportDiagnostics ?? [],
        initialVariables:
          params.initialVariables ?? currentStudy?.prototypeConfig?.initialVariables ?? {},
        variableModes:
          params.variableModes ?? currentStudy?.prototypeConfig?.variableModes ?? {},
      },
      updatedAt: new Date(),
    })
    .where(eq(studies.id, params.studyId));
}

export async function importFigmaScreenBatch(params: {
  studyId: string;
  syncMode?: 'replace' | 'merge';
  frames: {
    figmaNodeId: string;
    name: string;
    orderIndex: number;
    width: number;
    height: number;
    scrollDirection: PrototypeScrollDirection;
    fixedTopPx?: number;
    fixedBottomPx?: number;
    screenKind?: 'screen' | 'variant' | 'layer';
    screenMeta?: PrototypeScreenMeta | Record<string, unknown>;
    imageUrl: string;
  }[];
}): Promise<{
  importedCount: number;
  failedNodeIds: string[];
  oversizeNodeIds: string[];
  failedFrameNames: string[];
  diagnostics: FigmaImportDiagnostic[];
}> {
  const downloaded = await Promise.all(
    params.frames.map(async (frame) => {
      try {
        const result = await fetchAllowedFigmaImage(frame.imageUrl);
        return { frame, result };
      } catch (err) {
        if (err instanceof FigmaImportError) throw err;
        return { frame, result: { ok: false as const, reason: 'gagal unduh' } };
      }
    }),
  );

  const okNodeIds = downloaded
    .filter((d) => d.result.ok)
    .map((d) => sanitizeFigmaNodeId(d.frame.figmaNodeId));

  const existingByNodeId = new Map<string, { id: string; orderIndex: number }>();
  if (okNodeIds.length > 0) {
    const existing = await db
      .select({
        id: prototypeScreens.id,
        figmaNodeId: prototypeScreens.figmaNodeId,
        orderIndex: prototypeScreens.orderIndex,
      })
      .from(prototypeScreens)
      .where(
        and(
          eq(prototypeScreens.studyId, params.studyId),
          inArray(prototypeScreens.figmaNodeId, okNodeIds),
        ),
      );
    for (const row of existing) {
      if (row.figmaNodeId && !existingByNodeId.has(row.figmaNodeId)) {
        existingByNodeId.set(row.figmaNodeId, { id: row.id, orderIndex: row.orderIndex });
      }
    }
  }

  let nextMergeOrder = 0;
  if (params.syncMode === 'merge') {
    const [maxRow] = await db
      .select({ maxOrder: sql<number>`COALESCE(MAX(${prototypeScreens.orderIndex}), 0)::int` })
      .from(prototypeScreens)
      .where(eq(prototypeScreens.studyId, params.studyId));
    nextMergeOrder = Number(maxRow?.maxOrder ?? 0);
  }

  const rows: (typeof prototypeScreens.$inferInsert)[] = [];
  const updates: {
    id: string;
    frame: (typeof params.frames)[number];
    buf: Buffer;
    mimeType: string;
    orderIndex: number;
  }[] = [];
  const failedNodeIds: string[] = [];
  const oversizeNodeIds: string[] = [];
  const failedFrameNames: string[] = [];
  const diag = new FigmaDiagnosticAccumulator();

  for (const item of downloaded) {
    const safeNodeId = sanitizeFigmaNodeId(item.frame.figmaNodeId);
    if (!item.result.ok) {
      failedNodeIds.push(safeNodeId);
      if (item.result.oversize) oversizeNodeIds.push(safeNodeId);
      failedFrameNames.push(item.frame.name);
      diag.add(
        'download_failed',
        'error',
        'Sebagian gambar frame gagal diunduh dari Figma (timeout, ukuran > 4 MB, atau error jaringan). Coba impor ulang atau gunakan Plugin Figma.',
        `${item.frame.name} (${item.result.reason})`,
      );
      continue;
    }

    const compressed = await compressScreenImage(item.result.buf, item.result.mimeType);
    const existing = existingByNodeId.get(safeNodeId);
    if (existing) {
      updates.push({
        id: existing.id,
        frame: { ...item.frame, figmaNodeId: safeNodeId },
        buf: compressed.buf,
        mimeType: compressed.mimeType,
        orderIndex: params.syncMode === 'merge' ? existing.orderIndex : item.frame.orderIndex,
      });
      continue;
    }

    const assignedOrder =
      params.syncMode === 'merge' ? ++nextMergeOrder : item.frame.orderIndex;
    rows.push({
      studyId: params.studyId,
      figmaNodeId: safeNodeId,
      name: item.frame.name.slice(0, 200),
      orderIndex: assignedOrder,
      width: Math.max(1, Math.min(4096, item.frame.width)),
      height: Math.max(1, Math.min(16000, item.frame.height)),
      scrollDirection: item.frame.scrollDirection,
      fixedTopPx: item.frame.fixedTopPx ?? 0,
      fixedBottomPx: item.frame.fixedBottomPx ?? 0,
      screenKind: item.frame.screenKind ?? 'screen',
      screenMeta: (item.frame.screenMeta ?? {}) as PrototypeScreenMeta,
      imageBytes: compressed.buf,
      mimeType: compressed.mimeType,
    });
  }

  if (updates.length > 0) {
    await Promise.all(
      updates.map((u) =>
        db
          .update(prototypeScreens)
          .set({
            name: u.frame.name.slice(0, 200),
            orderIndex: u.orderIndex,
            width: Math.max(1, Math.min(4096, u.frame.width)),
            height: Math.max(1, Math.min(16000, u.frame.height)),
            scrollDirection: u.frame.scrollDirection,
            fixedTopPx: u.frame.fixedTopPx ?? 0,
            fixedBottomPx: u.frame.fixedBottomPx ?? 0,
            screenKind: u.frame.screenKind ?? 'screen',
            screenMeta: (u.frame.screenMeta ?? {}) as PrototypeScreenMeta,
            imageBytes: u.buf,
            mimeType: u.mimeType,
            updatedAt: new Date(),
          })
          .where(eq(prototypeScreens.id, u.id)),
      ),
    );
  }

  if (rows.length > 0) {
    await db
      .insert(prototypeScreens)
      .values(rows)
      .returning({ id: prototypeScreens.id, figmaNodeId: prototypeScreens.figmaNodeId });
  }

  return {
    importedCount: rows.length + updates.length,
    failedNodeIds,
    oversizeNodeIds,
    failedFrameNames,
    diagnostics: diag.list(),
  };
}

export async function finalizeFigmaImport(params: {
  studyId: string;
  figmaFileKey: string;
  figmaFileName: string | null;
  syncMode?: 'replace' | 'merge';
  replaceHotspotScreenNodeIds?: string[];
  hotspots: FigmaPlanHotspot[];
  finish?: boolean;
  flowStartFigmaNodeIds?: string[];
  initialVariables?: Record<string, PrototypeVariableValue>;
  variableModes?: PrototypeVariableModesMap;
  diagnostics?: FigmaImportDiagnostic[];
  preloadedScreens?: {
    id: string;
    figmaNodeId: string;
    screenKind?: string;
    screenMeta?: PrototypeScreenMeta | null;
  }[];
}): Promise<{
  screenCount: number;
  hotspotCount: number;
  relinkedCount: number;
  diagnostics: FigmaImportDiagnostic[];
}> {
  const saved = await savePrototypeHotspots({
    studyId: params.studyId,
    syncMode: params.syncMode,
    replaceHotspotScreenNodeIds: params.replaceHotspotScreenNodeIds,
    hotspots: params.hotspots,
    preloadedScreens: params.preloadedScreens,
  });

  let relinkedCount = 0;
  let finalDiagnostics = params.diagnostics ?? [];

  if (params.finish !== false) {
    relinkedCount = await relinkPrototypeHotspots(params.studyId);
    const unresolvedDiagnostics = await collectUnresolvedTargetDiagnostics(params.studyId);
    const extra: FigmaImportDiagnostic[] = [];
    if (relinkedCount > 0) {
      extra.push({
        code: 'relinked_hotspots',
        severity: 'info',
        count: relinkedCount,
        message: `${relinkedCount} hotspot otomatis tersambung ke screen/varian tujuan.`,
      });
    }
    finalDiagnostics = mergeFigmaDiagnostics(params.diagnostics, unresolvedDiagnostics, extra);

    const now = new Date();
    const [currentStudy] = await db
      .select({ prototypeConfig: studies.prototypeConfig })
      .from(studies)
      .where(eq(studies.id, params.studyId));

    const mergedVars: Record<string, PrototypeVariableValue> = {
      ...(currentStudy?.prototypeConfig?.initialVariables ?? {}),
      ...(params.initialVariables ?? {}),
    };

    await db
      .update(studies)
      .set({
        verifiedAt: now,
        updatedAt: now,
        prototypeConfig: {
          viewportPreset: currentStudy?.prototypeConfig?.viewportPreset ?? 'auto',
          figmaFileKey: params.figmaFileKey,
          figmaFileName: params.figmaFileName ?? currentStudy?.prototypeConfig?.figmaFileName ?? null,
          lastSyncedAt: now.toISOString(),
          flowStartFigmaNodeIds:
            params.flowStartFigmaNodeIds ??
            currentStudy?.prototypeConfig?.flowStartFigmaNodeIds ??
            [],
          lastImportDiagnostics: finalDiagnostics.slice(0, 30),
          initialVariables: mergedVars,
          variableModes:
            params.variableModes ?? currentStudy?.prototypeConfig?.variableModes ?? {},
        },
      })
      .where(eq(studies.id, params.studyId));
  }

  return {
    screenCount: saved.screenCount,
    hotspotCount: saved.hotspotCount,
    relinkedCount,
    diagnostics: finalDiagnostics,
  };
}

/** Legacy single-request REST importer kept for backwards compatibility (capped at 40 frames). */
export async function importFromFigmaRestApi(params: {
  studyId: string;
  figmaUrl: string;
  accessToken: string;
}) {
  const plan = await buildFigmaImportPlan(params);
  const frames = plan.initialPageFrames.slice(0, LEGACY_FRAME_LIMIT);
  if (frames.length === 0) {
    throw new FigmaImportError(
      400,
      'VALIDATION_ERROR',
      'Tidak ada frame screen yang ditemukan pada halaman Figma yang dipilih.',
    );
  }

  const extracted = await extractFigmaHotspotsChunk({
    fileKey: plan.fileKey,
    accessToken: params.accessToken,
    pageId: plan.defaultPageId,
    nodeIds: frames.map((f) => f.figmaNodeId),
  });

  const allHotspots = extracted.hotspots;
  const overlaySet = new Set(extracted.overlayTargetIds);
  const allFramesToRender: FigmaPlanFrame[] = [
    ...frames.map((f) => ({
      ...f,
      screenMeta: extracted.screenMetaUpdates[f.figmaNodeId] ?? f.screenMeta ?? {},
    })),
    ...extracted.auxiliaryScreens,
  ];

  let combinedDiagnostics = mergeFigmaDiagnostics(plan.diagnostics, extracted.diagnostics);

  const imageUrls = new Map<string, string>();
  const buckets = [
    {
      format: 'png' as const,
      scale: 1,
      frames: allFramesToRender.filter((f) => overlaySet.has(f.figmaNodeId) && f.width >= 900),
    },
    {
      format: 'png' as const,
      scale: 1.5,
      frames: allFramesToRender.filter((f) => overlaySet.has(f.figmaNodeId) && f.width < 900),
    },
    {
      format: 'jpg' as const,
      scale: 1,
      frames: allFramesToRender.filter((f) => !overlaySet.has(f.figmaNodeId) && f.width >= 900),
    },
    {
      format: 'jpg' as const,
      scale: 1.5,
      frames: allFramesToRender.filter((f) => !overlaySet.has(f.figmaNodeId) && f.width < 900),
    },
  ];

  for (const bucket of buckets) {
    for (let i = 0; i < bucket.frames.length; i += 20) {
      const nodeIds = bucket.frames.slice(i, i + 20).map((f) => f.figmaNodeId);
      const { images, diagnostics: renderDiag } = await fetchFigmaRenderUrls({
        fileKey: plan.fileKey,
        accessToken: params.accessToken,
        nodeIds,
        format: bucket.format,
        scale: bucket.scale,
      });
      combinedDiagnostics = mergeFigmaDiagnostics(combinedDiagnostics, renderDiag);
      for (const [nodeId, url] of Object.entries(images)) {
        imageUrls.set(nodeId, url);
      }
    }
  }

  const renderable = allFramesToRender
    .map((f, idx) => ({ f, orderIndex: idx + 1, imageUrl: imageUrls.get(f.figmaNodeId) }))
    .filter((item): item is { f: FigmaPlanFrame; orderIndex: number; imageUrl: string } =>
      Boolean(item.imageUrl),
    );

  if (renderable.length === 0) {
    throw new FigmaImportError(
      502,
      'INTERNAL_ERROR',
      'Gagal mengunduh gambar frame dari Figma.',
    );
  }

  await initFigmaImport({
    studyId: params.studyId,
    replaceExisting: true,
    figmaFileKey: plan.fileKey,
    figmaFileName: plan.fileName,
    flowStartFigmaNodeIds: extracted.flowStartFigmaNodeIds,
    initialVariables: extracted.initialVariables,
  });

  let importedTotal = 0;
  for (let i = 0; i < renderable.length; i += 8) {
    const res = await importFigmaScreenBatch({
      studyId: params.studyId,
      frames: renderable.slice(i, i + 8).map(({ f, orderIndex, imageUrl }) => ({
        figmaNodeId: f.figmaNodeId,
        name: f.name,
        orderIndex,
        width: f.width,
        height: f.height,
        scrollDirection: f.scrollDirection,
        screenKind: f.screenKind ?? 'screen',
        screenMeta: f.screenMeta ?? {},
        imageUrl,
      })),
    });
    importedTotal += res.importedCount;
    combinedDiagnostics = mergeFigmaDiagnostics(combinedDiagnostics, res.diagnostics);
  }

  if (importedTotal === 0) {
    throw new FigmaImportError(
      502,
      'INTERNAL_ERROR',
      'Gagal mengunduh gambar frame dari Figma.',
    );
  }

  const preloadedScreens = await db
    .select({
      id: prototypeScreens.id,
      figmaNodeId: prototypeScreens.figmaNodeId,
      screenKind: prototypeScreens.screenKind,
      screenMeta: prototypeScreens.screenMeta,
    })
    .from(prototypeScreens)
    .where(eq(prototypeScreens.studyId, params.studyId));

  let hotspotCount = 0;
  let lastDiagnostics = combinedDiagnostics;
  for (let i = 0; i < allHotspots.length || (i === 0 && allHotspots.length === 0); i += 500) {
    const slice = allHotspots.slice(i, i + 500);
    const isLast = i + 500 >= allHotspots.length;
    const finalized = await finalizeFigmaImport({
      studyId: params.studyId,
      figmaFileKey: plan.fileKey,
      figmaFileName: plan.fileName,
      hotspots: slice,
      finish: isLast,
      flowStartFigmaNodeIds: extracted.flowStartFigmaNodeIds,
      initialVariables: extracted.initialVariables,
      diagnostics: isLast ? combinedDiagnostics : undefined,
      preloadedScreens,
    });
    hotspotCount += finalized.hotspotCount;
    if (isLast) lastDiagnostics = finalized.diagnostics;
    if (allHotspots.length === 0) break;
  }

  return {
    screenCount: importedTotal,
    hotspotCount,
    fileName: plan.fileName,
    diagnostics: lastDiagnostics,
  };
}
