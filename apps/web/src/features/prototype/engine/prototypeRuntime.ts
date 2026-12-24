import {
  applyVariableAction,
  evaluateConditionalBlocks,
  type PrototypeActionStep,
  type PrototypeHotspotDto,
  type PrototypeOverlayPosition,
  type PrototypeScreenDto,
  type PrototypeTransitionType,
  type PrototypeVariableModesMap,
  type PrototypeVariableValue,
} from '@utest/shared';

export interface OverlayEntry {
  screenId: string;
  position: PrototypeOverlayPosition;
  relativeX?: number;
  relativeY?: number;
  closeOutside: boolean;
  backdropColor: string | null;
  transitionType: PrototypeTransitionType;
  transitionDurationMs?: number;
  transientSource?: { hotspotId: string; kind: 'hover' | 'press' };
}

export interface HistoryEntry {
  screenId: string;
  scrollTop: number;
  scrollLeft: number;
}

export interface PrototypeRuntimeState {
  currentScreenId: string | null;
  historyStack: HistoryEntry[];
  overlayStack: OverlayEntry[];
  /** Keyed by `${screenId}::${instanceNodeId}` -> active variant screen UUID */
  activeVariants: Record<string, string>;
  variables: Record<string, PrototypeVariableValue>;
  /** Keyed by sectionFigmaNodeId -> last visited screen UUID in that Figma SECTION */
  sectionLastScreen: Record<string, string>;
  lastTransition: {
    type: PrototypeTransitionType;
    durationMs?: number;
    seq: number;
  };
}

export type RuntimeEffect =
  | {
      type: 'screen_entered';
      screenId: string;
      isOverlay: boolean;
      preserveScroll?: boolean;
      resetScroll?: boolean;
    }
  | { type: 'scroll_to'; xPct: number; yPct: number }
  | { type: 'open_url'; url: string }
  | {
      type: 'variant_changed';
      screenId: string;
      instanceNodeId: string;
      variantScreenId: string;
    }
  | { type: 'restore_scroll'; scrollTop: number; scrollLeft: number };

export interface RuntimeContext {
  screensById: Map<string, PrototypeScreenDto>;
  screensByFigmaId: Map<string, PrototypeScreenDto>;
  sectionFirstScreenId: Map<string, string>;
  sourceScreenId: string;
  overrideInstanceNodeId?: string;
  currentScrollTop?: number;
  currentScrollLeft?: number;
  transientKind?: 'hover' | 'press';
  variableModes?: PrototypeVariableModesMap;
}

export function createInitialRuntimeState(
  startScreenId: string | null,
  initialVariables?: Record<string, PrototypeVariableValue>,
  screensById?: Map<string, PrototypeScreenDto>,
): PrototypeRuntimeState {
  const sectionLastScreen: Record<string, string> = {};
  if (startScreenId && screensById) {
    const sec = screensById.get(startScreenId)?.screenMeta?.sectionFigmaNodeId;
    if (sec) sectionLastScreen[sec] = startScreenId;
  }
  return {
    currentScreenId: startScreenId,
    historyStack: [],
    overlayStack: [],
    activeVariants: {},
    variables: { ...(initialVariables ?? {}) },
    sectionLastScreen,
    lastTransition: { type: 'instant', seq: 0 },
  };
}

export function buildScreenLookups(screens: PrototypeScreenDto[]) {
  const screensById = new Map<string, PrototypeScreenDto>();
  const screensByFigmaId = new Map<string, PrototypeScreenDto>();
  const sectionFirstScreenId = new Map<string, string>();

  for (const s of screens) {
    screensById.set(s.id, s);
    if (s.figmaNodeId) screensByFigmaId.set(s.figmaNodeId, s);
    const sec = s.screenMeta?.sectionFigmaNodeId;
    if (sec && (!s.screenKind || s.screenKind === 'screen') && !sectionFirstScreenId.has(sec)) {
      sectionFirstScreenId.set(sec, s.id);
    }
  }
  return { screensById, screensByFigmaId, sectionFirstScreenId };
}

export function hotspotToActionSteps(hs: PrototypeHotspotDto): PrototypeActionStep[] {
  const payload = hs.actionPayload ?? {};
  if (hs.actionType === 'multi_action' && Array.isArray(payload.actions) && payload.actions.length > 0) {
    return payload.actions;
  }

  return [
    {
      type: hs.actionType === 'multi_action' ? 'navigate' : hs.actionType,
      targetScreenId: hs.targetScreenId,
      targetFigmaNodeId: hs.targetFigmaNodeId || null,
      targetSectionFigmaNodeId: payload.targetSectionFigmaNodeId ?? null,
      transitionType: hs.transitionType,
      transitionDurationMs: payload.transitionDurationMs,
      overlayPosition: hs.overlayPosition,
      overlayRelativeX: payload.overlayRelativeX,
      overlayRelativeY: payload.overlayRelativeY,
      overlayCloseOutside: payload.overlayCloseOutside,
      overlayBackdropColor: payload.overlayBackdropColor,
      preserveScrollPosition: payload.preserveScrollPosition,
      resetScrollPosition: payload.resetScrollPosition,
      resetInteractiveComponents: payload.resetInteractiveComponents,
      scrollToXPct: payload.scrollToXPct,
      scrollToYPct: payload.scrollToYPct,
      url: payload.url,
      instanceNodeId: payload.instanceNodeId,
      targetVariantFigmaNodeId: payload.targetVariantFigmaNodeId ?? null,
      targetVariantScreenId: payload.targetVariantScreenId ?? null,
      variableId: payload.variableId,
      variableValue: payload.variableValue ?? null,
      variableCollectionId: payload.variableCollectionId,
      variableModeId: payload.variableModeId,
      conditionalBlocks: payload.conditionalBlocks,
    },
  ];
}

function resolveTargetScreenId(step: PrototypeActionStep, state: PrototypeRuntimeState, ctx: RuntimeContext): string | null {
  if (step.targetSectionFigmaNodeId) {
    const remembered = state.sectionLastScreen[step.targetSectionFigmaNodeId];
    if (remembered && ctx.screensById.has(remembered)) return remembered;
    const first = ctx.sectionFirstScreenId.get(step.targetSectionFigmaNodeId);
    if (first && ctx.screensById.has(first)) return first;
  }
  if (step.targetScreenId && ctx.screensById.has(step.targetScreenId)) {
    return step.targetScreenId;
  }
  if (step.targetFigmaNodeId) {
    const byFigma = ctx.screensByFigmaId.get(step.targetFigmaNodeId);
    if (byFigma) return byFigma.id;
    const bySec = ctx.sectionFirstScreenId.get(step.targetFigmaNodeId);
    if (bySec) return bySec;
  }
  return null;
}

function executeStepsRecursive(
  state: PrototypeRuntimeState,
  steps: PrototypeActionStep[],
  hotspotId: string,
  ctx: RuntimeContext,
  effects: RuntimeEffect[],
  depth = 0,
): PrototypeRuntimeState {
  if (depth > 8 || steps.length === 0) return state;

  let next = state;

  for (const step of steps) {
    if (step.type === 'set_variable') {
      next = {
        ...next,
        variables: applyVariableAction(step, next.variables),
      };
      continue;
    }

    if (step.type === 'set_variable_mode') {
      const modeValues =
        step.variableCollectionId && step.variableModeId
          ? ctx.variableModes?.[step.variableCollectionId]?.[step.variableModeId]
          : undefined;
      if (modeValues && Object.keys(modeValues).length > 0) {
        next = {
          ...next,
          variables: { ...next.variables, ...modeValues },
        };
      }
      continue;
    }

    if (step.type === 'conditional') {
      const branchActions = evaluateConditionalBlocks(step.conditionalBlocks, next.variables);
      if (branchActions.length > 0) {
        next = executeStepsRecursive(next, branchActions, hotspotId, ctx, effects, depth + 1);
      }
      continue;
    }

    if (step.type === 'change_to') {
      const instId = ctx.overrideInstanceNodeId || step.instanceNodeId;
      const targetVarId =
        (step.targetVariantScreenId && ctx.screensById.has(step.targetVariantScreenId)
          ? step.targetVariantScreenId
          : null) ??
        (step.targetVariantFigmaNodeId
          ? (ctx.screensByFigmaId.get(step.targetVariantFigmaNodeId)?.id ?? null)
          : null);

      if (instId && targetVarId) {
        const key = `${ctx.sourceScreenId}::${instId}`;
        next = {
          ...next,
          activeVariants: {
            ...next.activeVariants,
            [key]: targetVarId,
          },
        };
        effects.push({
          type: 'variant_changed',
          screenId: ctx.sourceScreenId,
          instanceNodeId: instId,
          variantScreenId: targetVarId,
        });
      }
      continue;
    }

    if (step.type === 'scroll_to') {
      effects.push({
        type: 'scroll_to',
        xPct: step.scrollToXPct ?? 0,
        yPct: step.scrollToYPct ?? 0,
      });
      continue;
    }

    if (step.type === 'open_url') {
      if (step.url && /^https?:\/\//i.test(step.url)) {
        effects.push({ type: 'open_url', url: step.url });
      }
      continue;
    }

    if (step.type === 'close_overlay') {
      if (next.overlayStack.length > 0) {
        next = {
          ...next,
          overlayStack: next.overlayStack.slice(0, -1),
        };
      }
      continue;
    }

    if (step.type === 'back') {
      if (next.overlayStack.length > 0) {
        next = {
          ...next,
          overlayStack: next.overlayStack.slice(0, -1),
        };
      } else if (next.historyStack.length > 0) {
        const prev = next.historyStack[next.historyStack.length - 1];
        const prevScreen = ctx.screensById.get(prev.screenId);
        const nextSections = { ...next.sectionLastScreen };
        if (prevScreen?.screenMeta?.sectionFigmaNodeId) {
          nextSections[prevScreen.screenMeta.sectionFigmaNodeId] = prev.screenId;
        }
        next = {
          ...next,
          currentScreenId: prev.screenId,
          historyStack: next.historyStack.slice(0, -1),
          sectionLastScreen: nextSections,
          lastTransition: {
            type: step.transitionType ?? 'instant',
            durationMs: step.transitionDurationMs,
            seq: next.lastTransition.seq + 1,
          },
        };
        effects.push({
          type: 'screen_entered',
          screenId: prev.screenId,
          isOverlay: false,
        });
        effects.push({
          type: 'restore_scroll',
          scrollTop: prev.scrollTop,
          scrollLeft: prev.scrollLeft,
        });
      }
      continue;
    }

    if (step.type === 'overlay' || step.type === 'swap_overlay') {
      const targetId = resolveTargetScreenId(step, next, ctx);
      if (!targetId) continue;
      const targetScreen = ctx.screensById.get(targetId);
      const targetMeta = targetScreen?.screenMeta ?? {};
      const entry: OverlayEntry = {
        screenId: targetId,
        position: step.overlayPosition || targetMeta.overlayPositionType || 'center',
        relativeX: step.overlayRelativeX,
        relativeY: step.overlayRelativeY,
        closeOutside:
          step.overlayCloseOutside !== undefined
            ? step.overlayCloseOutside
            : (targetMeta.overlayCloseOutside ?? true),
        backdropColor:
          step.overlayBackdropColor !== undefined
            ? step.overlayBackdropColor
            : (targetMeta.overlayBackdropColor ?? null),
        transitionType: step.transitionType ?? 'dissolve',
        transitionDurationMs: step.transitionDurationMs,
        ...(ctx.transientKind
          ? { transientSource: { hotspotId, kind: ctx.transientKind } }
          : {}),
      };

      if (step.type === 'swap_overlay') {
        if (next.overlayStack.length > 0) {
          next = {
            ...next,
            overlayStack: [...next.overlayStack.slice(0, -1), entry],
          };
          effects.push({ type: 'screen_entered', screenId: targetId, isOverlay: true });
        } else {
          // Figma SWAP outside an overlay replaces the current screen without pushing history
          const nextSections = { ...next.sectionLastScreen };
          if (targetMeta.sectionFigmaNodeId) {
            nextSections[targetMeta.sectionFigmaNodeId] = targetId;
          }
          next = {
            ...next,
            currentScreenId: targetId,
            sectionLastScreen: nextSections,
            lastTransition: {
              type: step.transitionType ?? 'instant',
              durationMs: step.transitionDurationMs,
              seq: next.lastTransition.seq + 1,
            },
          };
          effects.push({
            type: 'screen_entered',
            screenId: targetId,
            isOverlay: false,
            preserveScroll: step.preserveScrollPosition,
            resetScroll: step.resetScrollPosition,
          });
        }
      } else {
        // Avoid pushing duplicate identical top overlay
        const top = next.overlayStack[next.overlayStack.length - 1];
        if (top?.screenId === targetId) continue;
        next = {
          ...next,
          overlayStack: [...next.overlayStack, entry],
        };
        effects.push({ type: 'screen_entered', screenId: targetId, isOverlay: true });
      }
      continue;
    }

    if (step.type === 'navigate') {
      const targetId = resolveTargetScreenId(step, next, ctx);
      if (!targetId) continue;
      const targetScreen = ctx.screensById.get(targetId);
      const nextHistory =
        next.currentScreenId && next.currentScreenId !== targetId
          ? [
              ...next.historyStack,
              {
                screenId: next.currentScreenId,
                scrollTop: ctx.currentScrollTop ?? 0,
                scrollLeft: ctx.currentScrollLeft ?? 0,
              },
            ]
          : next.historyStack;

      const nextSections = { ...next.sectionLastScreen };
      if (targetScreen?.screenMeta?.sectionFigmaNodeId) {
        nextSections[targetScreen.screenMeta.sectionFigmaNodeId] = targetId;
      }

      let nextVariants = next.activeVariants;
      if (step.resetInteractiveComponents) {
        const prefix = `${targetId}::`;
        nextVariants = Object.fromEntries(
          Object.entries(next.activeVariants).filter(([k]) => !k.startsWith(prefix)),
        );
      }

      next = {
        ...next,
        currentScreenId: targetId,
        historyStack: nextHistory,
        overlayStack: [],
        activeVariants: nextVariants,
        sectionLastScreen: nextSections,
        lastTransition: {
          type: step.transitionType ?? 'instant',
          durationMs: step.transitionDurationMs,
          seq: next.lastTransition.seq + 1,
        },
      };
      effects.push({
        type: 'screen_entered',
        screenId: targetId,
        isOverlay: false,
        preserveScroll: step.preserveScrollPosition,
        resetScroll: step.resetScrollPosition,
      });
    }
  }

  return next;
}

export function executeHotspotInRuntime(
  state: PrototypeRuntimeState,
  hs: PrototypeHotspotDto,
  ctx: RuntimeContext,
): { nextState: PrototypeRuntimeState; effects: RuntimeEffect[] } {
  const steps = hotspotToActionSteps(hs);
  const effects: RuntimeEffect[] = [];
  const nextState = executeStepsRecursive(state, steps, hs.id, ctx, effects, 0);
  return { nextState, effects };
}

export function revertTransientState(
  state: PrototypeRuntimeState,
  hotspotId: string,
  prevVariantsSnapshot: Record<string, string> | null,
): PrototypeRuntimeState {
  const nextOverlayStack = state.overlayStack.filter(
    (ov) => ov.transientSource?.hotspotId !== hotspotId,
  );
  return {
    ...state,
    overlayStack: nextOverlayStack,
    ...(prevVariantsSnapshot ? { activeVariants: prevVariantsSnapshot } : {}),
  };
}

export function getTransitionClassName(type: PrototypeTransitionType): string {
  switch (type) {
    case 'dissolve':
      return 'utest-dissolve';
    case 'slide_left':
      return 'utest-slide-left';
    case 'slide_right':
      return 'utest-slide-right';
    case 'slide_up':
      return 'utest-slide-up';
    case 'slide_down':
      return 'utest-slide-down';
    default:
      return '';
  }
}
