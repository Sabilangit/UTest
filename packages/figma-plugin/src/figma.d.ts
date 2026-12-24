interface PluginRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface PluginRgba {
  r: number;
  g: number;
  b: number;
  a?: number;
}

interface PluginPaint {
  type?: string;
  visible?: boolean;
  opacity?: number;
  color?: PluginRgba;
}

interface PluginTrigger {
  type?: string;
  timeout?: number;
  delay?: number;
  device?: string;
  keyCodes?: number[];
}

interface PluginConditionalBlock {
  condition?: unknown;
  actions?: readonly PluginAction[];
}

interface PluginAction {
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
  conditionalBlocks?: readonly PluginConditionalBlock[];
  transition?: {
    type?: string;
    direction?: string;
    duration?: number;
  } | null;
}

interface PluginReaction {
  trigger?: PluginTrigger | null;
  actions?: readonly PluginAction[];
  action?: PluginAction | null;
}

interface PluginSceneNode {
  id: string;
  name: string;
  type: string;
  visible: boolean;
  clipsContent?: boolean;
  overlayPositionType?: string;
  overlayBackgroundInteraction?: string;
  overlayBackground?: {
    type?: string;
    color?: PluginRgba;
  } | null;
  absoluteBoundingBox?: PluginRect | null;
  overflowDirection?: string;
  scrollBehavior?: string;
  isFixed?: boolean;
  mainComponent?: PluginSceneNode | null;
  getMainComponentAsync?: () => Promise<PluginSceneNode | null>;
  characters?: string;
  fills?: readonly PluginPaint[] | symbol;
  strokes?: readonly PluginPaint[] | symbol;
  cornerRadius?: number | symbol;
  fontSize?: number | symbol;
  fontWeight?: number | symbol;
  textAlignHorizontal?: string;
  boundVariables?: {
    characters?: { type?: string; id?: string };
    visible?: { type?: string; id?: string };
    fills?: readonly ({ type?: string; id?: string } | null)[];
    strokes?: readonly ({ type?: string; id?: string } | null)[];
    width?: { type?: string; id?: string };
    height?: { type?: string; id?: string };
    size?: {
      x?: { type?: string; id?: string };
      y?: { type?: string; id?: string };
    };
  };
  parent?: (PluginSceneNode | { id: string; type: string; visible?: boolean; parent?: unknown }) | null;
  reactions?: readonly PluginReaction[];
  children?: readonly PluginSceneNode[];
  exportAsync?: (settings: {
    format: 'JPG' | 'PNG';
    contentsOnly?: boolean;
    useAbsoluteBounds?: boolean;
    constraint: { type: 'SCALE'; value: number };
  }) => Promise<Uint8Array>;
}

interface PluginPageNode {
  id: string;
  name: string;
  selection: readonly PluginSceneNode[];
  children: readonly PluginSceneNode[];
  flowStartingPoints?: readonly { nodeId: string; name: string }[];
  prototypeDevice?: {
    type?: string;
    size?: { width?: number; height?: number };
    rotation?: string;
  } | null;
  loadAsync?: () => Promise<void>;
}

interface PluginLocalVariable {
  id: string;
  name: string;
  resolvedType: 'BOOLEAN' | 'FLOAT' | 'STRING' | 'COLOR';
  variableCollectionId: string;
  valuesByMode: Record<string, unknown>;
}

interface PluginVariableCollection {
  id: string;
  name: string;
  defaultModeId: string;
  modes: readonly { modeId: string; name: string }[];
}

declare const figma: {
  fileKey?: string;
  root: {
    name: string;
    children?: readonly PluginPageNode[];
  };
  currentPage: PluginPageNode;
  loadAllPagesAsync?: () => Promise<void>;
  variables?: {
    getLocalVariablesAsync?: () => Promise<PluginLocalVariable[]>;
    getLocalVariableCollectionsAsync?: () => Promise<PluginVariableCollection[]>;
  };
  showUI: (html: string, options?: { width?: number; height?: number; title?: string }) => void;
  ui: {
    postMessage: (msg: unknown) => void;
    onmessage: ((msg: { type: string; [key: string]: unknown }) => void) | null;
  };
  base64Encode: (bytes: Uint8Array) => string;
  closePlugin: (message?: string) => void;
  clientStorage?: {
    getAsync: (key: string) => Promise<unknown>;
    setAsync: (key: string, value: unknown) => Promise<void>;
  };
};

declare const __html__: string;
